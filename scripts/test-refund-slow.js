#!/usr/bin/env node
/**
 * test-refund-slow.js — #247 REEMBOLSO-LENTO (réplica #278 de BUFFALOGIROX): la pantalla de reembolsos muestra la última lectura
 * buena si la plataforma se corta (no $0) y el reclamo (que paga) NUNCA usa esa lectura vieja; al cobrar, UN intento acotado.
 * Tres partes, sin node_modules ni red:
 *   A) giroxService real (axios / uuid / logger simulados): staleOk, lectura larga de fondo, timeoutMs / retryable / cola.
 *   B) platform.js real (fachada) sobre clientes falsos: opts hasta jugaygana.io, última lectura buena de la vieja, partes en
 *      paralelo, corte #204 intacto.
 *   C) server.js (texto): pantalla con staleOk; reclamos con `_refundClaimReadOpts` (sin staleOk) y el mes del rango en paralelo.
 * Uso: node scripts/test-refund-slow.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const root = path.join(__dirname, '..');

process.env.GIROX_API_URL = 'https://partner.example.test';
process.env.GIROX_API_KEY = 'master-key-test';
process.env.GIROX_STATS_CACHE_MS = '1'; // que el cache corto no tape la prueba

let ok = 0, bad = 0;
async function t(name, fn) {
  try { await fn(); ok++; console.log('✓ ' + name); } catch (e) { bad++; console.log('✗ ' + name + ' — ' + e.message); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const silent = { info() {}, warn() {}, error() {}, debug() {} };
const _origLoad = Module._load, _origResolve = Module._resolveFilename;

(async () => {
  // ============================ A) giroxService real ============================
  let mode = 'ok';
  const calls = [];
  function fakeAxios(cfg) {
    calls.push(cfg);
    if (mode === 'timeout') {
      const e = new Error('timeout of ' + cfg.timeout + 'ms exceeded'); e.code = 'ECONNABORTED';
      return Promise.reject(e);
    }
    return Promise.resolve({ status: 200, data: {
      player: { id: 7, username: 'grande1' }, from: 'x', to: 'y',
      totals: { wagered: 900000, netwin: 120000, payout: 780000, bets_count: 5000 },
      categories: { casino: { wagered: 900000, netwin: 120000, payout: 780000, bets_count: 5000 } },
      bonus: { granted: 0, still_locked: 0 }
    } });
  }
  Module._load = function (request) {
    if (request === 'axios') return fakeAxios;
    if (request === 'uuid') return { v4: () => 'uuid-test' };
    if (/utils\/logger$/.test(request)) return silent;
    return _origLoad.apply(this, arguments);
  };
  const girox = require('../src/services/giroxService');
  Module._load = _origLoad;

  const from = new Date('2026-11-01T03:00:00Z'), to = new Date('2026-12-01T02:59:59Z');

  await t('A1 lectura buena: se devuelve normal (sin `stale`)', async () => {
    mode = 'ok';
    const r = await girox.getPlayerStats('grande1', from, to, 'refund-monthly', { staleOk: true });
    assert.strictEqual(r.success, true); assert.ok(!r.stale); assert.strictEqual(r.casinoNetwin, 120000);
  });
  await sleep(5);
  await t('A2 pantalla con lectura guardada: contesta AL INSTANTE, sin llamar a la plataforma', async () => {
    mode = 'timeout'; calls.length = 0;
    const t0 = Date.now();
    const r = await girox.getPlayerStats('grande1', from, to, 'refund-monthly', { staleOk: true });
    assert.strictEqual(r.success, true); assert.strictEqual(r.casinoNetwin, 120000);
    assert.strictEqual(calls.length, 0, 'no llamó'); assert.ok(Date.now() - t0 < 1000);
  });
  await t('A3 pantalla SIN lectura guardada: UNA lectura larga de fondo (50 s, sin reintentos); dos aperturas no duplican', async () => {
    mode = 'timeout'; calls.length = 0;
    const [r1, r2] = await Promise.all([
      girox.getPlayerStats('nuevo5', from, to, 'refund-monthly', { staleOk: true }),
      girox.getPlayerStats('nuevo5', from, to, 'refund-monthly', { staleOk: true })
    ]);
    assert.strictEqual(r1.success, false); assert.strictEqual(r2.success, false);
    assert.strictEqual(calls.length, 1, 'una sola lectura'); assert.strictEqual(calls[0].timeout, 50000);
  });
  await t('A4 pantalla: la lectura larga que termina deja guardado el valor para la próxima apertura', async () => {
    mode = 'ok'; calls.length = 0;
    const r1 = await girox.getPlayerStats('nuevo6', from, to, 'refund-monthly', { staleOk: true });
    assert.strictEqual(r1.success, true);
    mode = 'timeout'; calls.length = 0;
    const r2 = await girox.getPlayerStats('nuevo6', from, to, 'refund-monthly', { staleOk: true });
    assert.strictEqual(r2.success, true); assert.strictEqual(calls.length, 0);
  });
  await t('A5 reclamo: espera corta en la cola (maxQueueWaitMs llega a la llamada sin romperla) y timeout 35 s', async () => {
    mode = 'ok'; calls.length = 0;
    const r = await girox.getPlayerStats('grande1', from, to, 'refund-monthly', { fresh: true, retryable: false, timeoutMs: 35000, maxQueueWaitMs: 5000 });
    assert.strictEqual(r.success, true); assert.strictEqual(calls[0].timeout, 35000);
  });
  await t('A6 reclamo con retryable:false: UN solo intento', async () => {
    mode = 'timeout'; calls.length = 0;
    const r = await girox.getPlayerStats('grande1', from, to, 'refund-monthly', { fresh: true, retryable: false, timeoutMs: 35000 });
    assert.strictEqual(r.success, false); assert.strictEqual(calls.length, 1);
  });
  await t('A7 se corta + fresh (aunque venga staleOk): NUNCA la lectura vieja → fallo', async () => {
    mode = 'timeout';
    const r = await girox.getPlayerStats('grande1', from, to, 'refund-monthly', { fresh: true, staleOk: true, retryable: false });
    assert.strictEqual(r.success, false);
  });
  await t('A8 se corta sin staleOk: fallo como siempre', async () => {
    mode = 'timeout';
    const r = await girox.getPlayerStats('grande1', from, to, 'refund-monthly', { retryable: false });
    assert.strictEqual(r.success, false);
  });
  await t('A9 timeoutMs llega a la llamada; sin él, la espera de siempre (20 s)', async () => {
    mode = 'ok'; calls.length = 0;
    await girox.getPlayerStats('grande1', from, to, 'refund-monthly', { fresh: true, timeoutMs: 45000 });
    assert.strictEqual(calls[0].timeout, 45000);
    calls.length = 0;
    await girox.getPlayerStats('grande1', from, to, 'refund-monthly', { fresh: true });
    assert.strictEqual(calls[0].timeout, Number(process.env.GIROX_TIMEOUT_MS || 20000));
  });

  // ============================ B) fachada platform.js ============================
  const users = {
    viejo: { username: 'viejo', platform: 'jugaygana', jugayganaUserId: 11 },
    mudado: { username: 'mudado', platform: 'partner', jugayganaUserId: 22, platformMigratedAt: new Date('2026-11-15T03:00:00Z') },
    nacido: { username: 'nacido', platform: 'partner', jugayganaUserId: null }
  };
  const userModel = { findOne: (f) => ({ select: () => ({ lean: async () => users[f.username] || null }) }) };
  const model = () => ({ findOne: () => ({ select: () => ({ lean: async () => null }), lean: async () => null }), find: () => ({ select: () => ({ lean: async () => [] }) }), updateOne: async () => ({}), countDocuments: async () => 0 });
  let oldMode = 'ok'; const oldCalls = []; let oldDelay = 0;
  let statsMode = 'ok'; const statsCalls = []; let statsDelay = 0;
  const stubs = {
    uuid: { v4: () => 'u' + Math.random().toString(36).slice(2) },
    [path.resolve(root, 'src/utils/logger.js')]: silent,
    [path.resolve(root, 'jugaygana.js')]: { errToString: (e) => (e && typeof e === 'object' ? String(e.message || JSON.stringify(e)) : String(e || '')) },
    [path.resolve(root, 'jugaygana-movements.js')]: {},
    [path.resolve(root, 'src/services/jugayganaService.js')]: {},
    [path.resolve(root, 'src/services/referralRevenueService.js')]: {
      getDateFormat: () => 'epoch_s',
      getUserNetwinForDateRange: async (...a) => {
        oldCalls.push(a); if (oldDelay) await sleep(oldDelay);
        return oldMode === 'ok' ? { success: true, totalGgr: 700, totalBets: 1000, totalWins: 300 } : { success: false, error: 'timeout of 30000ms exceeded', totalGgr: 0 };
      }
    },
    [path.resolve(root, 'src/services/giroxService.js')]: {
      setKeyResolver() {}, isEnabled: () => true, errToString: (e) => String((e && e.message) || e || ''),
      getPlayerStats: async (...a) => {
        statsCalls.push(a); if (statsDelay) await sleep(statsDelay);
        if (statsMode === 'stale') return { success: true, netwin: 200, casinoNetwin: 200, wagered: 500, payout: 300, stale: true };
        return statsMode === 'ok' ? { success: true, netwin: 200, casinoNetwin: 200, wagered: 500, payout: 300 } : { success: false, error: 'timeout', code: 'timeout' };
      }
    },
    [path.resolve(root, 'src/models/User.js')]: userModel, [path.resolve(root, 'src/models/Config.js')]: model(), [path.resolve(root, 'src/models/PlatformMigration.js')]: model()
  };
  Module._load = function (request, parent, ...rest) {
    if (stubs[request]) return stubs[request];
    let resolved = null; try { resolved = _origResolve.call(Module, request, parent, ...rest); } catch (_) {}
    if (resolved && stubs[resolved]) return stubs[resolved];
    return _origLoad.call(Module, request, parent, ...rest);
  };
  const plat = require('../src/services/platform');
  Module._load = _origLoad;
  const F = new Date('2026-11-01T03:00:00Z'), T = new Date('2026-12-01T02:59:59Z');
  const realNow = Date.now;
  Date.now = () => Date.parse('2026-12-16T15:00:00Z'); // antes del corte #204

  await t('B1 sin opts = lo de siempre: jugaygana.io con {fresh:true} y nada más', async () => {
    statsCalls.length = 0; statsMode = 'ok';
    const r = await plat.getUserNetwinForDateRange('nacido', null, F, T, 'refund-monthly');
    assert.ok(r.success && r.totalGgr === 200);
    assert.deepStrictEqual(statsCalls[0][4], { fresh: true });
  });
  await t('B2 reclamo: retryable/timeoutMs/maxQueueWaitMs viajan a jugaygana.io, SIEMPRE con fresh y sin staleOk', async () => {
    statsCalls.length = 0;
    await plat.getUserNetwinForDateRange('nacido', null, F, T, 'refund-monthly', { retryable: false, timeoutMs: 35000, maxQueueWaitMs: 5000 });
    assert.deepStrictEqual(statsCalls[0][4], { fresh: true, retryable: false, timeoutMs: 35000, maxQueueWaitMs: 5000 });
  });
  await t('B3 pantalla: staleOk viaja como {staleOk:true}; un dato viejo sale marcado `stale`', async () => {
    statsCalls.length = 0; statsMode = 'stale';
    const r = await plat.getUserNetwinForDateRange('nacido', null, F, T, 'refund-monthly', { staleOk: true });
    assert.deepStrictEqual(statsCalls[0][4], { staleOk: true }); assert.ok(r.success && r.stale === true);
    statsMode = 'ok';
  });
  await t('B4 staleOk + fresh = lectura de reclamo (nunca staleOk hacia jugaygana.io)', async () => {
    statsCalls.length = 0;
    await plat.getUserNetwinForDateRange('nacido', null, F, T, 'x', { staleOk: true, fresh: true });
    assert.ok(!statsCalls[0][4].staleOk && statsCalls[0][4].fresh === true);
  });
  await t('B5 mudado: las dos partes EN PARALELO (no una detrás de la otra) y suman', async () => {
    statsDelay = 60; oldDelay = 60; oldCalls.length = 0;
    const t0 = realNow();
    const r = await plat.getUserNetwinForDateRange('mudado', 22, F, T, 'refund-monthly', { retryable: false, timeoutMs: 35000 });
    const dt = realNow() - t0;
    assert.ok(r.success && r.totalGgr === 900 && r.platformParts.old === 700, JSON.stringify(r));
    assert.ok(dt < 110, 'tardó ' + dt + ' ms (en serie serían ≥ 120)');
    statsDelay = 0; oldDelay = 0;
  });
  await t('B6 mudado: si la vieja falla, falla todo (no se paga con la mitad de los datos)', async () => {
    oldMode = 'fail';
    const r = await plat.getUserNetwinForDateRange('mudado', 22, F, T, 'refund-monthly', { retryable: false });
    assert.ok(!r.success && /tramo anterior/.test(r.error));
    oldMode = 'ok';
  });
  await t('B7 corte #204: desde el 1-ene-2027 la vieja ni se consulta para un mudado', async () => {
    Date.now = () => Date.parse('2027-01-02T15:00:00Z'); oldCalls.length = 0;
    const r = await plat.getUserNetwinForDateRange('mudado', 22, F, T, 'refund-monthly');
    assert.ok(r.success && r.totalGgr === 200 && oldCalls.length === 0 && r.platformParts.old === null);
    Date.now = () => Date.parse('2026-12-16T15:00:00Z');
  });
  await t('B8 vieja, pantalla: falla la lectura ⇒ última lectura buena marcada `stale` (no $0)', async () => {
    oldMode = 'ok';
    const F2 = new Date('2026-10-01T03:00:00Z'), T2 = new Date('2026-11-01T02:59:59Z');
    const r1 = await plat.getUserNetwinForDateRange('viejo', 11, F2, T2, 'refund-monthly'); // lectura buena (de cualquier caller) queda guardada
    assert.ok(r1.success && !r1.stale);
    Date.now = () => Date.parse('2026-12-16T15:30:00Z'); // 30 min después: ya no se contesta sin llamar
    oldMode = 'fail'; oldCalls.length = 0;
    const r2 = await plat.getUserNetwinForDateRange('viejo', 11, F2, T2, 'refund-monthly', { staleOk: true });
    assert.ok(r2.success && r2.stale === true && r2.totalGgr === 700 && oldCalls.length === 1, JSON.stringify(r2));
  });
  await t('B9 vieja, RECLAMO: falla ⇒ fallo (nunca la lectura vieja)', async () => {
    oldMode = 'fail';
    const F2 = new Date('2026-10-01T03:00:00Z'), T2 = new Date('2026-11-01T02:59:59Z');
    const r = await plat.getUserNetwinForDateRange('viejo', 11, F2, T2, 'refund-monthly', { retryable: false, timeoutMs: 35000 });
    assert.ok(!r.success && !r.stale);
    const r2 = await plat.getUserNetwinForDateRange('viejo', 11, F2, T2, 'refund-monthly', { staleOk: true, fresh: true });
    assert.ok(!r2.success, 'staleOk + fresh no usa lo guardado');
  });
  await t('B10 vieja, pantalla: lectura buena de < 10 min ⇒ se contesta sin llamar', async () => {
    oldMode = 'ok';
    const F3 = new Date('2026-09-01T03:00:00Z'), T3 = new Date('2026-10-01T02:59:59Z');
    await plat.getUserNetwinForDateRange('viejo', 11, F3, T3, 'refund-monthly');
    oldCalls.length = 0; oldMode = 'fail';
    const r = await plat.getUserNetwinForDateRange('viejo', 11, F3, T3, 'refund-monthly', { staleOk: true });
    assert.ok(r.success && r.totalGgr === 700 && oldCalls.length === 0);
    oldMode = 'ok';
  });
  Date.now = realNow;

  // ============================ C) server.js ============================
  const srv = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  await t('C1 la pantalla usa _refundScreenReadOpts (staleOk) en las 4 lecturas, y no guarda un status con lecturas fallidas', async () => {
    for (const k of ['daily', 'weekly', 'monthly', 'tier']) assert.ok(new RegExp(`'refund-${k}', _refundScreenReadOpts\\)`).test(srv), k);
    assert.ok(/const _refundScreenReadOpts = Object\.freeze\(\{ staleOk: true \}\)/.test(srv));
    assert.ok(/partial: !!_rsReadFailed \}\);/.test(srv) && /_cachedStatus\.partial \? 45000 : REFUNDS_STATUS_CACHE_MS/.test(srv) && /_rsReadFailed = !\(dN\.success && wN\.success && mN\.success && curN\.success\)/.test(srv));
  });
  await t('C2 los reclamos leen con _refundClaimReadOpts (sin staleOk) y el diario/semanal leen el mes del rango en paralelo', async () => {
    assert.ok(/const _refundClaimReadOpts = Object\.freeze\(\{ retryable: false, timeoutMs: _REFUND_CLAIM_STATS_TIMEOUT_MS, maxQueueWaitMs: 5000 \}\)/.test(srv));
    assert.ok(/t >= 5000 && t <= 40000 \? t : 35000/.test(srv), 'tope 40 s, default 35 s');
    for (const k of ['daily', 'weekly', 'monthly']) assert.ok(new RegExp(`'refund-${k}', _refundClaimReadOpts\\)`).test(srv), k);
    assert.strictEqual((srv.match(/'refund-tier', _refundClaimReadOpts\n?\s*\)/g) || []).length, 2, 'tier del diario y del semanal');
    assert.strictEqual((srv.match(/const tierRes = await _tierP;/g) || []).length, 2);
    // ninguna otra lectura de netwin de reembolsos queda sin opts (volvería a los reintentos de ~100 s)
    assert.ok(!/getUserNetwinForDateRange\([^)]*'refund-(daily|weekly|monthly|tier)'\s*\)/.test(srv), 'lectura de reembolso sin opts');
    assert.ok(!/getUserNetwinForDateRange\([^)]*_refundClaimReadOpts[^)]*staleOk/.test(srv), 'ningún reclamo pasa staleOk');
  });

  console.log(`\n${ok} OK · ${bad} fallas`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
