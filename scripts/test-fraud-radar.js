/**
 * #232 🚨 ALERTAS DE ESTAFA (réplica del #116 de VIPCARGASANTINOagostonuevo, adaptada).
 * Regla que se prueba primero: DESPLEGAR NO CAMBIA NADA (llave apagada de fábrica ⇒ 404 y ninguna consulta) y la función es de
 * SOLO LECTURA (no bloquea, no mueve plata).
 *
 * Test en frío (sin DB ni red): reglas puras de src/services/fraudRadar.js + el bloque real de server.js ejecutado con dobles +
 * chequeos del panel. Las agregaciones de Mongo se prueban en el e2e (mongod local), no acá.
 * Uso: node scripts/test-fraud-radar.js
 */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };
const srv = read('server.js');
const between = (text, a, b) => { const i = text.indexOf(a); if (i < 0) return ''; const j = text.indexOf(b, i + a.length); return j > i ? text.slice(i, j) : ''; };
const mkRes = () => ({ code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
const quiet = { info() {}, warn() {}, error() {} };
const FR = require(path.join(root, 'src', 'services', 'fraudRadar'));
const MM = require('./_mini-mongo');
const DAY = 86400000, NOW = Date.parse('2026-12-05T15:00:00Z');
const ago = (d) => new Date(NOW - d * DAY);
const keys = (a) => a.reasons.map((r) => r.key).sort().join(',');
const M = (o) => new Map(Object.entries(o || {}));
const X = (o) => Object.assign({ bankCuit: new Map(), bankCbu: new Map(), bankKey: new Map(), wdCbu: new Map(), token: new Map(), deviceId: new Map(), phone: new Map() }, o || {});
const U = (o) => Object.assign({ id: 'u1', username: 'ana', createdAt: ago(100), phoneVerified: true, phoneKey: '1122334455' }, o || {});
const ev = (u, d, x) => FR.evaluate(u, d || {}, x || X(), { days: 30, now: NOW });

(async () => {
  // ============ 1) llaves ============
  const cfgPath = require.resolve(path.join(root, 'src', 'models', 'Config.js')); // sin node_modules: Config simulado (vacío = valores de fábrica)
  require.cache[cfgPath] = { id: cfgPath, filename: cfgPath, loaded: true, exports: { get: async (k, d) => d, set: async () => {} } };
  const F = require(path.join(root, 'src', 'services', 'featureFlags'));
  t('llave fraudRadar existe, nace APAGADA y tiene texto', F.DEFAULTS.fraudRadar === false && (await F.isOn('fraudRadar')) === false && typeof F.LABELS.fraudRadar === 'string' && /no bloquea/i.test(F.LABELS.fraudRadar));

  // ============ 2) reglas puras ============
  t('cliente normal (carga y retira lo suyo, mismo titular): sin alertas', ev(U(), { dep: { total: 50000, n: 3 }, pays: [{ status: 'paid', amount: 60000, createdAt: ago(2), cbu: '0000003100012345678901', titular: 'Ana Perez' }], bankIn: [{ fromName: 'PEREZ ANA MARIA', fromKey: 'PEREZ ANA MARIA', amount: 50000, createdAt: ago(5) }] }).score === 0);
  let a = ev(U(), { bankIn: [{ fromName: 'JUAN GOMEZ', fromKey: 'JUAN GOMEZ', amount: 1000, createdAt: ago(3) }] }, X({ bankKey: M({ 'JUAN GOMEZ': ['ana', 'beto', 'caro'] }) }));
  t('mismo titular bancario (por nombre, identidad #152) que otras cuentas: +30 y nombra a las otras, no a sí mismo', keys(a) === 'bank_dep_shared' && a.score === 30 && /beto, caro/.test(a.reasons[0].evidence) && !/ana,/.test(a.reasons[0].evidence) && /nombre del titular/.test(a.reasons[0].evidence));
  a = ev(U(), { bankIn: [{ fromName: 'X', fromCUIT: '20-12345678-9', amount: 1, createdAt: ago(3) }] }, X({ bankCuit: M({ '20-12345678-9': ['ana', 'zeta'] }) }));
  t('mismo titular por CUIT', keys(a) === 'bank_dep_shared' && /CUIT/.test(a.reasons[0].evidence));
  t('titular que solo le cargó a él: sin alerta', ev(U(), { bankIn: [{ fromName: 'JUAN GOMEZ', fromKey: 'JUAN GOMEZ' }] }, X({ bankKey: M({ 'JUAN GOMEZ': ['ana'] }) })).score === 0);
  a = ev(U(), { pays: [{ status: 'paid', amount: 100, createdAt: ago(1), resolvedCbu: '0000003100099999999999' }] }, X({ wdCbu: M({ '9999999999': ['ana', 'otro'] }) }));
  t('retira al mismo CBU que otra cuenta: +35', keys(a) === 'cbu_wd_shared' && a.score === 35 && /otro/.test(a.reasons[0].evidence));
  a = ev(U(), { pays: [{ status: 'paid', amount: 100, createdAt: ago(2), cbu: '0000003100011111111111' }, { status: 'paid', amount: 100, createdAt: ago(1), resolvedCbu: '0000003100099999999999' }] }, X({ wdCbu: M({ '9999999999': ['ana', 'otro'] }) }));
  t('la evidencia muestra el CBU COMPARTIDO (…999999), no el primero que usó (…111111)', /…999999/.test(a.reasons[0].evidence) && !/111111/.test(a.reasons[0].evidence) && a.linked.join() === 'otro');
  a = ev(U({ fcmTokens: [{ token: 'tk1' }] }), {}, X({ token: M({ tk1: ['ana', 'clon'] }) }));
  t('mismo celular por token: +40, alerta sola = medio', keys(a) === 'device_shared' && a.score === 40 && a.level === 'medio' && /token de notificaciones/.test(a.reasons[0].evidence));
  a = ev(U({ deviceIds: ['dev-abcdef123456'], lastDevice: { model: 'SM-A12', os: 'android' } }), {}, X({ deviceId: M({ 'dev-abcdef123456': ['clon2', 'ana'] }) }));
  t('mismo celular por ID propio: +40 con el modelo', keys(a) === 'device_shared' && /SM-A12/.test(a.reasons[0].evidence) && /ID del celular/.test(a.reasons[0].evidence));
  a = ev(U({ phoneVerified: false, phoneKey: null, phone: '+54 9 11 2233-4455' }), {}, X({ phone: M({ '1122334455': ['ana', 'dup'] }) }));
  t('mismo teléfono (sin phoneKey se usa los últimos 10 dígitos) + sin verificar: 35 + 5', keys(a) === 'no_phone,phone_shared' && a.score === 40);
  t('sin teléfono verificado SOLO no alerta (necesita otra regla)', ev(U({ phoneVerified: false })).score === 0);
  a = ev(U(), { bankIn: [{ fromName: 'UNO UNO', fromCUIT: '20111111111' }, { fromName: 'DOS DOS', fromCUIT: '20222222222' }, { fromName: 'TRES TRES', fromCUIT: '20333333333' }] });
  t('3 titulares distintos le cargan: +20', keys(a) === 'third_party_payers' && a.score === 20);
  t('2 titulares distintos: no alcanza', ev(U(), { bankIn: [{ fromName: 'UNO UNO' }, { fromName: 'DOS DOS' }] }).score === 0);
  a = ev(U(), { bankIn: [{ fromName: 'ANA PEREZ' }], pays: [{ status: 'pending_review', amount: 100, createdAt: ago(1), titular: 'Ana Perez', lookupName: 'LOPEZ CARLOS ALBERTO' }] });
  t('retira a nombre de otra persona (según el BANCO, aunque haya escrito su propio nombre): +30', keys(a) === 'wd_other_person' && a.score === 30 && /LOPEZ CARLOS/.test(a.reasons[0].evidence));
  t('M4 sin el nombre que devuelve el banco la regla NO aplica (el titular escrito a mano no prueba nada)', ev(U(), { bankIn: [{ fromName: 'ANA PEREZ' }], pays: [{ status: 'pending_review', amount: 100, createdAt: ago(1), titular: 'mi mama Carla Lopez' }] }).score === 0);
  t('M4 banco dice que el CBU es del mismo titular: sin alerta aunque haya escrito otro nombre', ev(U(), { bankIn: [{ fromName: 'ANA PEREZ' }], pays: [{ status: 'paid', amount: 100, createdAt: ago(1), titular: 'Carlos Lopez', lookupName: 'PEREZ ANA MARIA' }] }).score === 0);
  t('mismo nombre en otro orden / con segundo nombre: NO es otra persona', FR.sameName('PEREZ ANA MARIA', 'Ana Pérez') === true && FR.sameName('ANA PEREZ', 'CARLOS LOPEZ') === false && FR.sameName('', 'X') === true);
  a = ev(U(), { dep: { total: 10000, n: 1 }, gift: { total: 9000, n: 4 }, pays: [{ status: 'pending_review', amount: 15000, createdAt: ago(1) }] });
  t('abuso de regalos (regalos ≥ 80% de lo cargado y pide retirar): +25', keys(a) === 'bonus_abuse' && a.score === 25);
  t('regalos chicos: sin alerta', ev(U(), { dep: { total: 10000, n: 1 }, gift: { total: 3000, n: 1 }, pays: [{ status: 'paid', amount: 15000, createdAt: ago(1) }] }).score === 0);
  t('abuso de regalos NO se dispara si jugó mucho (cuando hay datos de juego)', ev(U(), { dep: { total: 10000, n: 1 }, gift: { total: 9000, n: 4 }, pays: [{ status: 'paid', amount: 15000, createdAt: ago(1) }], play: { wagered: 200000, netwin: 0 } }).score === 0);
  a = ev(U({ createdAt: ago(2) }), { pays: [{ status: 'pending_review', amount: 80000, createdAt: ago(1) }] });
  t('cuenta nueva con retiro grande: +10 (sola no llega a alerta)', keys(a) === 'new_big_wd' && a.score === 10);
  a = ev(U(), { bankIn: [{ fromName: 'ANA PEREZ', amount: 20000, date: new Date(NOW - 3600000) }], pays: [{ status: 'cancelled', amount: 19500, createdAt: new Date(NOW - 600000), titular: 'Ana Perez' }] });
  t('carga y pide retirar un monto parecido en menos de 2 h: +15 (cuenta aunque el retiro se haya rechazado)', keys(a) === 'fast_cycle' && a.score === 15 && a.withdrawals.asked === 0);
  t('retiro 5 h después de la carga: no es ciclo rápido', ev(U(), { bankIn: [{ fromName: 'ANA PEREZ', amount: 20000, date: new Date(NOW - 5 * 3600000) }], pays: [{ status: 'paid', amount: 19500, createdAt: new Date(NOW), titular: 'Ana Perez' }] }).score === 0);
  t('"retira casi sin jugar" NO corre sin datos de juego', !/no_play_withdraw/.test(keys(ev(U(), { dep: { total: 10000, n: 1 }, pays: [{ status: 'paid', amount: 50000, createdAt: ago(1) }] }))));
  t('"retira casi sin jugar" corre con datos de juego', /no_play_withdraw/.test(keys(ev(U(), { dep: { total: 10000, n: 1 }, pays: [{ status: 'paid', amount: 50000, createdAt: ago(1) }], play: { wagered: 100, netwin: 0 } }))));
  a = ev(U({ fcmToken: 'tkA' }), { refs: [{ username: 'ref1', fcmTokens: [{ token: 'tkA' }] }, { username: 'ref2', fcmToken: 'otro' }] });
  t('referido desde su mismo celular: +30 y solo nombra al que coincide', keys(a) === 'referral_farm' && /ref1/.test(a.reasons[0].evidence) && !/ref2/.test(a.reasons[0].evidence));
  a = ev(U({ fcmToken: 't' }), { bankIn: [{ fromName: 'JUAN GOMEZ', fromKey: 'JUAN GOMEZ' }] }, X({ token: M({ t: ['ana', 'b'] }), bankKey: M({ 'JUAN GOMEZ': ['ana', 'b'] }) }));
  t('dos reglas fuertes suman y pasan a riesgo ALTO (60+)', a.score === 70 && a.level === 'alto');
  a = ev(U({ isBlocked: true, blockReason: 'x', fraudReview: { status: 'watch', by: 'adm' }, platform: 'partner' }), { pays: [{ status: 'paying', amount: 5 }, { status: 'failed', amount: 5 }, { status: 'paid', amount: 7 }, { status: 'cancelled', amount: 9 }] });
  t('resumen: bloqueado, en observación, plataforma, pedidos (sin los cancelados) y sin terminar (paying + failed)', a.isBlocked === true && a.review.status === 'watch' && a.platform === 'partner' && a.withdrawals.asked === 3 && a.withdrawals.askedTotal === 17 && a.withdrawals.pending === 2 && a.withdrawals.paidTotal === 7);
  t('revisión borrada (status null) no figura como revisión', ev(U({ fraudReview: { status: null, by: 'adm' } })).review === null);
  t('la identidad bancaria es la del #152: CUIT 11+ dígitos, CBU 6+, fromKey', JSON.stringify(FR.bankIdOf({ fromCUIT: '123', fromCBU: '12345', fromKey: null })) === JSON.stringify({ cuit: null, cbu: null, key: null }) && FR.bankIdOf({ fromCUIT: '20-12345678-9', fromCBU: '123456', fromKey: 'K' }).cuit === '20-12345678-9');
  const svc = read('src/services/fraudRadar.js');
  t('el servicio NO escribe ni llama a plataformas: sin updateOne/save/create/deleteOne, sin plat./jugaygana/girox/fetch', !/\.(updateOne|updateMany|save|create|insertMany|deleteOne|deleteMany|findOneAndUpdate)\(/.test(svc) && !/\b(plat\.|jugaygana\.|girox\.|fetch\(|axios)/.test(svc));

  // ============ 3) scan con dobles: tope, legítimos fuera, orden ============
  {
    const calls = [];
    const q = (rows) => ({ select() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => rows });
    const users = [U({ id: 'u1', username: 'ana', fcmToken: 't' }), U({ id: 'u2', username: 'legit', fcmToken: 't', fraudReview: { status: 'legit' } }), U({ id: 'u3', username: 'blk', fcmToken: 't', isBlocked: true })];
    const deps = {
      User: { find: (f) => { calls.push(['User.find', f]); return q(f.referredByUserId ? [] : users); }, aggregate: async (p) => { calls.push(['User.aggregate', p]); return JSON.stringify(p).includes('fcmTokens') ? [{ _id: 't', users: ['ana', 'legit', 'blk'] }] : []; } },
      Transaction: { distinct: async (f, c) => { calls.push(['Tx.distinct', c]); return ['u1', 'u2']; }, aggregate: async (p) => { calls.push(['Tx.aggregate', p]); return []; } },
      PendingPayout: { distinct: async () => ['u3', null], find: () => q([]), aggregate: async () => [] },
      BankMovement: { find: (f) => { calls.push(['Bank.find', f]); return q([]); }, aggregate: async () => [] },
      bankStates: ['auto_charged', 'manual_charged']
    };
    const r = await FR.scan(deps, { days: 7 });
    t('scan: revisa a los 3, saca al marcado legítimo (va aparte) y deja al bloqueado al final', r.scanned === 3 && r.truncated === false && r.alerts.map((x) => x.username).join() === 'ana,blk' && r.legit.map((x) => x.username).join() === 'legit' && r.days === 7);
    t('scan: los candidatos se buscan por Transaction.timestamp (indexado) y solo role user', calls.find((c) => c[0] === 'Tx.distinct')[1].timestamp && calls.find((c) => c[0] === 'User.find')[1].role === 'user');
    t('scan: las transferencias del banco se filtran por los estados del #152', JSON.stringify(calls.find((c) => c[0] === 'Bank.find')[1].matchStatus) === JSON.stringify({ $in: ['auto_charged', 'manual_charged'] }));
    t('scan: los regalos no cuentan dos veces la ruleta (excluye source daily_roulette) ni las fallidas', calls.filter((c) => c[0] === 'Tx.aggregate').some((c) => /daily_roulette/.test(JSON.stringify(c[1])) && /failed/.test(JSON.stringify(c[1]))));
    const empty = await FR.scan(Object.assign({}, deps, { Transaction: { distinct: async () => [] }, PendingPayout: { distinct: async () => [] } }), {});
    t('scan sin movimiento: 0 revisados, sin más consultas', empty.scanned === 0 && empty.alerts.length === 0);
  }

  // ============ 3b) scan REAL sobre una base en memoria: regalos sin userId, "legítimo" con evidencia nueva, topes ============
  {
    const log = [];
    const when = new Date(Date.now() - 2 * DAY);
    const mkU = (n, extra) => Object.assign({ id: 'u-' + n, username: n, role: 'user', createdAt: new Date(Date.now() - 60 * DAY), phoneVerified: true, phoneKey: 'tel-' + n }, extra || {});
    const users = [mkU('gina'), mkU('hugo'), mkU('leo', { fcmToken: 'tk-leo' }), mkU('mara', { fcmToken: 'tk-leo' }), mkU('nora', { fcmToken: 'tk-leo' })];
    let n = 0; const tx = (u, type, amount, extra) => Object.assign({ id: 't' + (++n), userId: 'u-' + u, username: u, type, amount, status: 'completed', timestamp: when, metadata: null }, extra || {});
    const TX = [
      tx('gina', 'deposit', 10000), Object.assign(tx('gina', 'refund', 9000), { userId: null }),     // regalo SIN userId (reembolso)
      tx('hugo', 'deposit', 10000), tx('hugo', 'bonus', 9000),                                       // el mismo caso CON userId
      Object.assign(tx('gina', 'bonus', 7777), { userId: null, status: 'failed' }),                  // fallido: no cuenta
      Object.assign(tx('otraGina', 'refund', 5000), { userId: null, username: 'ginA' }),             // otro usuario (otro nombre): no se mezcla
      tx('gina', 'deposit', 4000, { metadata: { source: 'payout_refund', payoutId: 'x' } }),         // devolución de un retiro: NO es carga
      tx('leo', 'deposit', 1000), tx('mara', 'deposit', 1000), tx('nora', 'deposit', 1000)
    ];
    const pays = ['gina', 'hugo'].map((u) => ({ id: 'pp-' + u, userId: 'u-' + u, username: u, amount: 9000, status: 'pending_review', cbu: '0000003100011111111111', createdAt: when })); // los dos retiran al mismo CBU (para pasar los 30 puntos)
    const deps = () => ({ User: MM.collection('users', users, log), Transaction: MM.collection('transactions', TX, log), PendingPayout: MM.collection('pendingpayouts', pays, log), BankMovement: MM.collection('bankmovements', [{ id: 'bm1', matchedUserId: 'u-nora', matchedUsername: 'nora', direction: 'Inbound', matchStatus: 'auto_charged', fromCUIT: '20111111112', fromCBU: '0000003100033333333333', fromKey: 'cuit:20111111112', fromName: 'NORA N', amount: 1000, createdAt: when }], log) /* una carga del banco: así corren también los 3 cruces por titular */, DailyRouletteSpin: MM.collection('spins', [], log), bankStates: ['auto_charged'] });
    let r = await FR.scan(deps(), { days: 30 });
    const by = (u) => r.alerts.find((x) => x.username === u) || r.legit.find((x) => x.username === u);
    t('A2 hugo (bono CON userId): abuso de regalos, regalos 9.000 sobre cargas 10.000', !!by('hugo') && keys(by('hugo')) === 'bonus_abuse,cbu_wd_shared' && by('hugo').gifts.total === 9000 && by('hugo').deposits.total === 10000);
    t('A2 gina (el mismo caso, pero el regalo es un REEMBOLSO guardado SIN userId): también abuso de regalos, 9.000', !!by('gina') && keys(by('gina')) === 'bonus_abuse,cbu_wd_shared' && by('gina').gifts.total === 9000 && by('gina').gifts.n === 1);
    t('M1 la devolución de un retiro rechazado NO cuenta como carga (gina: 1 carga de 10.000)', by('gina').deposits.n === 1 && by('gina').deposits.total === 10000);
    t('M2 las ' + log.length + ' consultas del escaneo llevan tope de tiempo (60 s)', log.length >= 8 && log.filter((x) => x.coll === 'bankmovements' && x.kind === 'aggregate').length >= 3 && log.every((x) => x.maxTimeMS === FR.MAX_MS) && FR.MAX_MS === 60000);
    const wd = log.find((x) => x.coll === 'pendingpayouts' && x.kind === 'aggregate' && /resolvedCbu/.test(JSON.stringify(x.detail)));
    t('M2 el cruce de CBU de retiro va acotado por fecha (createdAt tiene índice), no recorre toda la colección', !!wd && !!wd.detail[0].$match.createdAt && !!wd.detail[0].$match.createdAt.$gte);
    // --- "legítimo": sale de la lista, queda en `legit`, y vuelve con evidencia nueva
    t('leo, mara y nora comparten celular: los tres alertan', ['leo', 'mara', 'nora'].every((u) => r.alerts.some((x) => x.username === u)) && by('leo').linked.sort().join() === 'mara,nora');
    users[2].fraudReview = { status: 'legit', by: 'jefe', seenKeys: ['device_shared'], seenLinked: ['mara', 'nora'] };
    r = await FR.scan(deps(), { days: 30 });
    t('marcado legítimo y SIN novedades: fuera de la lista, pero visible en `legit`', !r.alerts.some((x) => x.username === 'leo') && r.legit.length === 1 && r.legit[0].username === 'leo' && r.legit[0].review.status === 'legit');
    users.push(mkU('otto', { fcmToken: 'tk-leo' })); TX.push(tx('otto', 'deposit', 1000));
    r = await FR.scan(deps(), { days: 30 });
    let leo = r.alerts.find((x) => x.username === 'leo');
    t('legítimo + una cuenta vinculada NUEVA: vuelve a la lista marcado `wasLegit` y dice cuál', !!leo && leo.wasLegit === true && leo.newEvidence.accounts.join() === 'otto' && leo.newEvidence.rules.length === 0 && r.legit.length === 0);
    users.pop(); TX.pop(); pays.push({ id: 'pp-leo', userId: 'u-leo', username: 'leo', amount: 100, status: 'paid', cbu: '0000003100011111111111', createdAt: when });
    r = await FR.scan(deps(), { days: 30 }); leo = r.alerts.find((x) => x.username === 'leo');
    t('legítimo + una REGLA nueva (ahora retira al mismo CBU que gina y hugo): vuelve con la regla nueva', !!leo && leo.wasLegit === true && leo.newEvidence.rules.join() === 'cbu_wd_shared' && leo.newEvidence.accounts.sort().join() === 'gina,hugo');
    pays.pop();
    users[2].fraudReview = { status: 'legit', by: 'jefe' }; users.push(mkU('otto', { fcmToken: 'tk-leo' })); TX.push(tx('otto', 'deposit', 1000));
    r = await FR.scan(deps(), { days: 30 });
    t('una marca legítima VIEJA (sin lo que se vio) no vuelve sola: queda en `legit`', !r.alerts.some((x) => x.username === 'leo') && r.legit.some((x) => x.username === 'leo'));
    t('freshEvidence: `no_phone` no cuenta como regla nueva', FR.freshEvidence({ reasons: [{ key: 'device_shared' }, { key: 'no_phone' }], linked: ['a'] }, { seenKeys: ['device_shared'], seenLinked: ['a'] }) === null);
  }

  // ============ 4) bloque REAL de server.js con dobles ============
  const SRC = between(srv, '// ===== #232 ALERTAS DE ESTAFA', '// ===== fin #232 ALERTAS DE ESTAFA =====');
  t('server: bloque #232 encontrado', SRC.length > 1500);
  t('server: el bloque no mueve plata, no bloquea y no manda mensajes', !/\b(plat\.|jugaygana\.|girox\.|isBlocked\s*[:=]|tokenVersion|renderSystemCommand|sendPush|telegramAlert|setInterval|setTimeout)/.test(SRC.replace(/\/\/[^\n]*/g, ''))); // sin los comentarios
  t('server: las 3 rutas llevan login + panel + compuerta', (SRC.match(/authMiddleware, adminMiddleware, _fraudGate/g) || []).length === 3 && (SRC.match(/app\.(get|post|use)\(/g) || []).length === 3);
  function world(opt) {
    const o = Object.assign({ on: false, role: 'admin' }, opt || {});
    const routes = {}; const hooks = []; const st = { scans: 0, cases: 0, updates: [], flagReads: 0 };
    const app = { get: (p, ...h) => { routes['GET ' + p] = h; }, post: (p, ...h) => { routes['POST ' + p] = h; } };
    const fake = { scan: async (deps, op) => { st.scans++; st.deps = deps; if (o.slow) await new Promise((r) => setTimeout(r, 30)); if (o.timeout) { const e = new Error('operation exceeded time limit'); e.code = 50; throw e; } if (o.fail) throw new Error('boom'); return { days: op.days, scanned: 1, alerts: [] }; }, caseFile: async (deps, id) => { st.cases++; return id === 'no' ? null : { user: { id } }; }, RULES: FR.RULES };
    // eslint-disable-next-line no-new-func
    new Function('app', 'require', 'featureFlags', '_isGeneralAdminReq', 'authMiddleware', 'adminMiddleware', 'User', 'Transaction', 'PendingPayout', 'BankMovement', 'DailyRouletteSpin', 'BANK_IDENTITY_STATES', '_bankMultiAccountForUser', 'logger', 'onFeaturesChanged', SRC)(
      app, () => fake, { isOn: async (k) => { st.flagReads++; return k === 'fraudRadar' && o.on; } }, (req) => req.user.role === 'admin', 'AUTH', 'ADMIN',
      { updateOne: async (f, u) => { st.updates.push([f, u]); return { matchedCount: f.id === 'no' ? 0 : 1 }; },
        findOne: (f) => ({ select: () => ({ lean: async () => (f.id === 'no' ? null : (st.prev || null)) }) }) }, {}, {}, {}, {}, ['auto_charged'], async () => null, quiet, (fn) => hooks.push(fn));
    const call = async (key, req) => { const h = routes[key]; const res = mkRes(); const r = Object.assign({ user: { role: o.role, username: 'jefe', userId: 'a1' }, query: {}, params: {}, body: {} }, req || {}); let passed = false; await h[2](r, res, () => { passed = true; }); if (passed) await h[3](r, res); return res; };
    return { routes, call, st, hooks, o };
  }
  let w = world({ on: false });
  t('server: rutas registradas con authMiddleware y adminMiddleware primero', Object.keys(w.routes).sort().join('|') === 'GET /api/admin/fraud/alerts|GET /api/admin/fraud/case/:id|POST /api/admin/fraud/review/:id' && Object.values(w.routes).every((h) => h[0] === 'AUTH' && h[1] === 'ADMIN'));
  let r1 = await w.call('GET /api/admin/fraud/alerts'), r2 = await w.call('GET /api/admin/fraud/case/:id', { params: { id: 'u1' } }), r3 = await w.call('POST /api/admin/fraud/review/:id', { params: { id: 'u1' }, body: { status: 'legit' } });
  t('APAGADA (fábrica): las 3 rutas 404 FEATURE_OFF y no corre ningún escaneo ni escritura', [r1, r2, r3].every((r) => r.code === 404 && r.body.code === 'FEATURE_OFF') && w.st.scans === 0 && w.st.cases === 0 && w.st.updates.length === 0);
  for (const role of ['depositor', 'withdrawer', 'comunidad']) {
    w = world({ on: true, role }); r1 = await w.call('GET /api/admin/fraud/alerts'); r3 = await w.call('POST /api/admin/fraud/review/:id', { params: { id: 'u1' }, body: { status: 'legit' } });
    t('PRENDIDA, rol ' + role + ': 403 y nada corre', r1.code === 403 && r3.code === 403 && w.st.scans === 0 && w.st.updates.length === 0);
  }
  w = world({ on: true, slow: true });
  const [pa, pb] = await Promise.all([w.call('GET /api/admin/fraud/alerts', { query: { days: '7' } }), w.call('GET /api/admin/fraud/alerts', { query: { days: '7' } })]);
  t('PRENDIDA: dos pedidos a la vez comparten UN escaneo', pa.code === 200 && pb.code === 200 && w.st.scans === 1 && pa.body.days === 7 && !!pa.body.rules && !!pa.body.generatedAt);
  r1 = await w.call('GET /api/admin/fraud/alerts', { query: { days: '7' } });
  t('PRENDIDA: el segundo pedido sale de la memoria (cached) sin volver a escanear', r1.body.cached === true && w.st.scans === 1);
  r1 = await w.call('GET /api/admin/fraud/alerts', { query: { days: '7', fresh: '1' } });
  t('"fresh" no fuerza más de un escaneo por minuto', w.st.scans === 1);
  r1 = await w.call('GET /api/admin/fraud/alerts', { query: { days: '99999' } });
  t('otro período = otro escaneo, con el tope de 180 días', w.st.scans === 2 && r1.body.days === 180);
  t('el escaneo usa la identidad bancaria del #152 (estados + _bankMultiAccountForUser)', JSON.stringify(w.st.deps.bankStates) === '["auto_charged"]' && typeof w.st.deps.bankMulti === 'function' && w.st.deps.stats === undefined);
  r1 = await w.call('POST /api/admin/fraud/review/:id', { params: { id: 'u1' }, body: { status: 'watch', note: ' mirar retiros ' } });
  let up = w.st.updates[0];
  t('revisión "watch": anota SOLO fraudReview + fraudNotes de un role user', r1.code === 200 && up[0].id === 'u1' && up[0].role === 'user' && Object.keys(up[1]).sort().join() === '$push,$set' && Object.keys(up[1].$set).join() === 'fraudReview' && up[1].$set.fraudReview.status === 'watch' && up[1].$set.fraudReview.by === 'jefe' && up[1].$set.fraudReview.note === 'mirar retiros' && up[1].$push.fraudNotes.$slice === -50 && /\[jefe\] en observación — mirar retiros/.test(up[1].$push.fraudNotes.$each[0].note));
  r1 = await w.call('GET /api/admin/fraud/alerts', { query: { days: '180' } });
  t('una revisión vacía la memoria (el próximo pedido vuelve a escanear)', w.st.scans === 3);
  r1 = await w.call('POST /api/admin/fraud/review/:id', { params: { id: 'u1' }, body: { status: 'clear', note: { $gt: '' } } });
  t('revisión "clear": status null; una nota que no es texto se ignora', r1.code === 200 && w.st.updates[1][1].$set.fraudReview.status === null && w.st.updates[1][1].$set.fraudReview.note === '');
  r1 = await w.call('POST /api/admin/fraud/review/:id', { params: { id: 'u1' }, body: { status: 'legit', seenKeys: ['device_shared', 'inventada', { $gt: '' }, 'device_shared'], seenLinked: ['beto', { a: 1 }, '', 'x'.repeat(61), 'beto'] } });
  up = w.st.updates[w.st.updates.length - 1];
  t('revisión "legit": guarda lo que se vio (solo reglas que existen y nombres de texto, sin repetir)', r1.code === 200 && up[1].$set.fraudReview.status === 'legit' && JSON.stringify(up[1].$set.fraudReview.seenKeys) === '["device_shared"]' && JSON.stringify(up[1].$set.fraudReview.seenLinked) === '["beto"]');
  r1 = await w.call('POST /api/admin/fraud/review/:id', { params: { id: 'u1' }, body: { status: 'watch', seenKeys: ['device_shared'] } });
  t('revisión "watch": no guarda lo visto', !('seenKeys' in w.st.updates[w.st.updates.length - 1][1].$set.fraudReview));
  w.st.updates.length = 2;
  r1 = await w.call('POST /api/admin/fraud/review/:id', { params: { id: 'u1' }, body: { status: 'block' } });
  t('estado inválido: 400 y no escribe', r1.code === 400 && w.st.updates.length === 2);
  r1 = await w.call('POST /api/admin/fraud/review/:id', { params: { id: 'no' }, body: { status: 'legit' } });
  r2 = await w.call('GET /api/admin/fraud/case/:id', { params: { id: 'no' } });
  t('cliente inexistente: 404 en revisión y en caso', r1.code === 404 && r2.code === 404);
  w.st.prev = { fraudReview: { status: 'legit', seenKeys: ['device_shared'], seenLinked: ['beto'] } };
  r1 = await w.call('POST /api/admin/fraud/review/:id', { params: { id: 'u1' }, body: { status: 'legit', note: 'otra vez' } });
  up = w.st.updates[w.st.updates.length - 1];
  t('re-marcar "legit" SIN lo visto (filtro "Marcados legítimos") conserva lo visto de la marca anterior', r1.code === 200 && JSON.stringify(up[1].$set.fraudReview.seenKeys) === '["device_shared"]' && JSON.stringify(up[1].$set.fraudReview.seenLinked) === '["beto"]' && up[1].$set.fraudReview.note === 'otra vez');
  w.st.prev = { fraudReview: { status: 'watch' } };
  r1 = await w.call('POST /api/admin/fraud/review/:id', { params: { id: 'u1' }, body: { status: 'legit' } });
  up = w.st.updates[w.st.updates.length - 1];
  t('"legit" sin lo visto y sin marca legítima anterior: no inventa lo visto', r1.code === 200 && up[1].$set.fraudReview.seenKeys === undefined);
  w.st.prev = null;
  w = world({ on: true, fail: true }); r1 = await w.call('GET /api/admin/fraud/alerts'); r2 = await w.call('GET /api/admin/fraud/alerts');
  t('si el escaneo falla: 500 y el siguiente pedido vuelve a intentar (no queda trabado)', r1.code === 500 && r2.code === 500 && w.st.scans === 2);
  w = world({ on: true, timeout: true }); r1 = await w.call('GET /api/admin/fraud/alerts');
  t('M2 escaneo cortado por el tope de tiempo: 503 QUERY_TIMEOUT (no un 500 crudo)', r1.code === 503 && r1.body.code === 'QUERY_TIMEOUT');
  t('al apagar la llave se suelta la memoria (hook registrado)', w.hooks.length === 1 && (() => { try { w.hooks[0]({ changed: ['fraudRadar'], after: { fraudRadar: false } }); w.hooks[0]({ changed: ['sorteos'], after: {} }); return true; } catch (_) { return false; } })());

  // ============ 5) modelo y panel ============
  const um = read('src/models/User.js');
  t('User: los campos nuevos nacen AUSENTES (default undefined) y deviceIds con índice sparse', /lastDevice: \{ type: mongoose\.Schema\.Types\.Mixed, default: undefined \}/.test(um) && /deviceIds: \{ type: \[String\], default: undefined \}/.test(um) && /fraudReview: \{ type: mongoose\.Schema\.Types\.Mixed, default: undefined \}/.test(um) && /fraudNotes: \{[^\n]*default: undefined \}/.test(um) && /userSchema\.index\(\{ deviceIds: 1 \}, \{ sparse: true \}\)/.test(um) && !/fraudFlags/.test(um));
  const adm = read('public/adminprivado2026/admin.js'), html = read('public/adminprivado2026/index.html');
  const FB = between(adm, '// ====== #232 🚨 ALERTAS DE ESTAFA', 'window.loadFraud = loadFraud;');
  t('panel: bloque de Alertas de estafa encontrado', FB.length > 3000);
  t('panel: ningún onclick armado con datos (los botones van por data-fr-*)', !/onclick=/.test(FB) && /data-fr-act=/.test(FB) && /data-fr-uid="' \+ escapeHtml\(userId\)/.test(FB) && /addEventListener\('click', _frOnClick\)/.test(FB));
  t('panel: ítem del menú oculto de fábrica, con llave y solo admin general', /data-section="fraud" data-feature="fraudRadar" data-admin-only="1" style="display:none"/.test(html) && /el\.dataset\.adminOnly === '1' && currentAdmin\?\.role !== 'admin'\) on = false/.test(adm));
  t('panel: entrar a la sección exige admin general y llave prendida ANTES de cargar nada', /if \(section === 'fraud' \|\| section === 'datosIa'\) \{\s*if \(currentAdmin\?\.role !== 'admin'\)[^\n]*return; \}\s*if \(!_featureOnOrToast\(/.test(adm));
  t('panel: filtro "Marcados legítimos" y aviso de evidencia nueva', /<option value="legit">Marcados legítimos<\/option>/.test(html) && /lv === 'legit'\) list = \(_frData\.legit \|\| \[\]\)/.test(FB) && /a\.wasLegit \?/.test(FB) && /body\.seenKeys = \(al\.reasons \|\| \[\]\)\.map/.test(FB));
  t('panel: sección, lista, resumen y modal del caso con ids únicos', ['fraudSection', 'frList', 'frSummary', 'frDays', 'frLevel', 'frCaseModal', 'frCaseBody'].every((id) => (html.match(new RegExp('id="' + id + '"', 'g')) || []).length === 1));
  // el render real, con un nombre de usuario malicioso
  {
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const els = { frList: { innerHTML: '', addEventListener() {} }, frSummary: { innerHTML: '' }, frLevel: { value: '' } };
    // eslint-disable-next-line no-new-func
    const mod = new Function('document', 'escapeHtml', 'window', 'authFetch', 'showToast', FB + '\nreturn { renderFraud, set: (d) => { _frData = d; } };')({ getElementById: (id) => els[id] || null, readyState: 'complete' }, esc, {}, async () => ({}), () => {});
    const evil = '\'");alert(1)//<img src=x onerror=alert(2)>';
    mod.set({ scanned: 1, alerts: [{ userId: evil, username: evil, score: 70, level: 'alto', reasons: [{ pts: 40, label: evil, evidence: evil }], deposits: { n: 1, total: 5 }, gifts: {}, withdrawals: {}, campaign: evil, review: { status: 'watch', by: evil } }] });
    mod.renderFraud();
    const out = els.frList.innerHTML;
    t('panel: un usuario / evidencia con comillas y HTML sale escapado y fuera de cualquier onclick', out.length > 300 && !/<img/.test(out) && !/onclick/.test(out) && !/onerror=alert\(2\)>/.test(out.replace(/&lt;img src=x onerror=alert\(2\)&gt;/g, '')) && out.includes('&lt;img') && out.includes('RIESGO ALTO'));
  }

  console.log(bad ? `❌ ALERTAS DE ESTAFA: ${bad} con error (${ok} OK)` : `ALERTAS DE ESTAFA (#232) OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('❌', e); process.exit(1); });
