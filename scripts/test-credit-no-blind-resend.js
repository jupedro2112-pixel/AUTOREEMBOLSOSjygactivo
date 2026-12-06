#!/usr/bin/env node
/**
 * Test en frío: un REGALO (`DepositMoney` individual_bonus) NUNCA se reenvía a ciegas en la JUGAYGANA vieja.
 * (#240 de AUTOREEMBOLSOSjygactivo / #129k de VIPCARGAS — pago doble de regalos.)
 *
 * Levanta una JUGAYGANA FALSA en 127.0.0.1 (puerto libre) que CUENTA cuántos `DepositMoney` llegan y cuántos aplica al
 * saldo, y carga el `jugaygana.js` REAL contra ella. No hay `node_modules` en el repo: `axios` se reemplaza por un cliente
 * mínimo hecho con `http` de Node (mismas reglas que importan acá: JSON se parsea, lo demás queda como texto, un status
 * fuera de 2xx TIRA con `err.response`, timeout TIRA con ECONNABORTED). Para correrlo con el axios de verdad:
 *   JG_TEST_NODE_MODULES=/ruta/a/node_modules node scripts/test-credit-no-blind-resend.js
 * Las esperas del cliente (verificación por saldo, backoff) se aceleran ×50: no cambia el orden de nada.
 *
 * CONTROL DE MUTACIÓN: el mismo test se corre contra copias del archivo con el defecto repuesto (orden viejo "sesión antes
 * que HTML", "respuesta sin formato = rechazo", "timeout = rechazo"). Cada copia TIENE que producir un pago doble; si no lo
 * produce, el test no está mirando lo que dice mirar y falla.
 *
 * 2ª ronda (#240b / #129l): PRESUPUESTO de tiempo del regalo (~45 s de punta a punta; agotado con un intento dudoso ⇒ ambiguo),
 * ENFRIAMIENTO del login (tras 3 logins fallidos no se insiste por 30 s; se recupera solo) y tolerancia de montos chicos. Los
 * segundos que se comparan son VIRTUALES (reales × 50) con margen ancho; sus mutaciones (sin presupuesto, sin enfriamiento, sin
 * invalidar la sesión ante un HTML) también tienen que ser detectadas.
 *
 *   node scripts/test-credit-no-blind-resend.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const Module = require('module');

const SPEED = 50;
const REAL_NM = process.env.JG_TEST_NODE_MODULES || '';
const JG_PATH = path.join(__dirname, '..', 'jugaygana.js');
// JG_TEST_FILE=<otra copia de jugaygana.js> corre el mismo test contra esa copia (p. ej. la versión anterior al arreglo: tiene que fallar).
const JG_SRC = fs.readFileSync(process.env.JG_TEST_FILE || JG_PATH, 'utf8');

// ---------- esperas aceleradas (solo los setTimeout del código bajo prueba y del cliente falso) ----------
const realSetTimeout = global.setTimeout;
global.setTimeout = function (fn, ms, ...rest) { return realSetTimeout(fn, Math.max(1, Math.round((Number(ms) || 0) / SPEED)), ...rest); };

// ---------- JUGAYGANA falsa ----------
const HTML = '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body>cf</body></html>';
const S = { bal: 0, valid: new Set(), n: 0, logins: 0, plan: [], calls: [], hung: [], breakLookup: false, extraDelta: 0, cloudflare: false, htmlBadToken: false };
function reset(o) {
  S.bal = 1000; S.plan = (o.plan || []).slice(); S.calls = []; S.logins = 0;
  S.breakLookup = !!o.breakLookup; S.extraDelta = Number(o.extraDelta) || 0;
  S.cloudflare = !!o.cloudflare;     // después del primer envío TODO contesta HTML (login incluido)
  S.htmlBadToken = !!o.htmlBadToken; // una sesión vencida contesta HTML (pantalla de login) también en ShowUsers
  S.emptyLookup = !!o.emptyLookup;   // después del envío ShowUsers contesta al instante una lista vacía (saldo ilegible sin demoras)
}
function send(res, code, body, ct) {
  if (res._delay) { const d = res._delay; res._delay = 0; setTimeout(() => send(res, code, body, ct), d); return; }
  const b = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': ct || (typeof body === 'string' ? 'text/html' : 'application/json') });
  res.end(b);
}
const SESSION_REJECT = { success: false, error: { code: 12, message: 'Your token is not valid' } };
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(raw));
    const blocked = S.cloudflare && S.calls.length > 0;
    if (f.action === 'LOGIN') { if (blocked) { S.logins++; return send(res, 200, HTML); } const t = 'tok' + (++S.n); S.valid.add(t); S.logins++; return send(res, 200, { token: t, user: { user_id: 1 } }); }
    if (f.action === 'ShowUsers') {
      if ((S.breakLookup && S.calls.length) || blocked) return send(res, 200, HTML); // el saldo deja de poder leerse después del envío
      if (S.emptyLookup && S.calls.length) return send(res, 200, { users: [] });
      if (!S.valid.has(f.token)) return send(res, 200, S.htmlBadToken ? HTML : SESSION_REJECT);
      return send(res, 200, { users: [{ user_id: 77, user_name: 'cli', user_balance: Math.round(S.bal * 100) }] });
    }
    if (f.action === 'DepositMoney') {
      const amt = Number(f.amount) / 100;
      let mode = S.plan.length ? S.plan.shift() : 'ok';
      const dm = mode.match(/^d(\d+):(.*)$/); if (dm) { res._delay = Number(dm[1]) * 1000; mode = dm[2]; } // "d15:reject" = contesta a los 15 s
      const call = { mode, amt, token: f.token, type: f.deposit_type, applied: false };
      S.calls.push(call);
      const base = mode.replace(/\+$/, '');
      if (base === 'sessjson' || base === 'sess401' || base === 'sesshtml') S.valid.clear(); // la sesión se venció: este envío se rechaza
      if (base === 'sesshtml') return send(res, 200, '<html><body><form>login</form></body></html>');
      if (blocked) return send(res, 200, HTML);
      const tokenOk = S.valid.has(f.token);
      const apply = () => { S.bal += amt + S.extraDelta; call.applied = true; };
      if (base === 'sessjson') return send(res, 200, SESSION_REJECT);
      if (base === 'sess401') return send(res, 401, { success: false, error: 'unauthorized' });
      if (!tokenOk) return send(res, 200, SESSION_REJECT); // token viejo: rechazo limpio
      if (mode.endsWith('+')) apply(); // PROCESADO… y después contesta cualquier cosa
      if (base === 'ok') { apply(); return send(res, 200, { success: true, transfer_id: 1000 + S.calls.length }); }
      if (base === 'html200') return send(res, 200, HTML);
      if (base === 'html403') return send(res, 403, HTML);
      if (base === 'html503') return send(res, 503, HTML);
      if (base === 'empty') return send(res, 200, '', 'text/plain');
      if (base === 'text') return send(res, 200, 'error code: 1015', 'text/plain');
      if (base === 'objraw') return send(res, 200, { transfer_id: 55 }); // JSON sin `success` ni `error`
      if (base === 'reject') return send(res, 200, { success: false, error: 'Insufficient funds' });
      if (base === 'drop') return req.socket.destroy();
      if (base === 'timeout') { S.hung.push(res); return; } // nunca contesta
      return send(res, 500, { success: false, error: 'modo de prueba desconocido ' + mode });
    }
    send(res, 200, { success: false, error: 'unknown action' });
  });
});

// ---------- axios mínimo (solo si no hay uno de verdad) ----------
function axiosShim() {
  const doPost = (defaults, url, body, opts) => new Promise((resolve, reject) => {
    const o = opts || {};
    const u = new URL((defaults.baseURL || '') + (url || ''));
    const headers = Object.assign({}, defaults.headers || {}, o.headers || {}, { 'Content-Length': Buffer.byteLength(body || '') });
    const validate = o.validateStatus || ((s) => s >= 200 && s < 300);
    const ms = o.timeout != null ? o.timeout : (defaults.timeout || 0);
    let done = false, timer = null;
    const fin = (fn, v) => { if (done) return; done = true; if (timer) clearTimeout(timer); fn(v); };
    const rq = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: 'POST', headers, agent: false }, (rs) => {
      let txt = '';
      rs.setEncoding('utf8');
      rs.on('data', (c) => { txt += c; });
      rs.on('end', () => {
        let data = txt;
        try { data = JSON.parse(txt); } catch (_) { /* como axios: lo que no es JSON queda como texto */ }
        const response = { status: rs.statusCode, data, headers: rs.headers };
        if (validate(rs.statusCode)) return fin(resolve, response);
        const e = new Error('Request failed with status code ' + rs.statusCode); e.response = response; e.code = 'ERR_BAD_RESPONSE';
        fin(reject, e);
      });
      rs.on('error', (e) => fin(reject, e));
    });
    rq.on('error', (e) => fin(reject, e));
    if (ms > 0) timer = setTimeout(() => { const e = new Error('timeout of ' + ms + 'ms exceeded'); e.code = 'ECONNABORTED'; rq.destroy(); fin(reject, e); }, ms);
    rq.end(body || '');
  });
  return { create: (defaults) => ({ post: (url, body, opts) => doPost(defaults || {}, url, body, opts) }), post: (url, body, opts) => doPost({}, url, body, opts) };
}
const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (request === 'axios' || request === 'https-proxy-agent' || request === 'form-data') {
    if (REAL_NM) return origLoad.call(this, path.join(REAL_NM, request), parent, ...rest);
    if (request === 'axios') return axiosShim();
    if (request === 'https-proxy-agent') return { HttpsProxyAgent: function () {} };
    return function FormData() {};
  }
  return origLoad.call(this, request, parent, ...rest);
};

function loadClient(src, tag) {
  const m = new Module(JG_PATH + '#' + tag, null);
  m.filename = JG_PATH; m.paths = Module._nodeModulePaths(path.dirname(JG_PATH));
  m._compile(src, JG_PATH);
  return m.exports;
}
function mutate(src, from, to, name) {
  assert.strictEqual(src.split(from).length - 1, 1, 'control de mutación "' + name + '": no encontré (una sola vez) el texto a mutar en jugaygana.js — actualizar el test');
  return src.replace(from, () => to);
}

// ---------- casos ----------
// plan = lo que contesta la plataforma a cada DepositMoney, en orden ("+" = lo PROCESÓ antes de contestar). Sin plan = "ok".
// want: sends = DepositMoney recibidos · applied = aplicados al saldo · res = ok | verif | amb | fail
const CASES = [
  { name: 'respuesta normal', plan: [], want: { sends: 1, applied: 1, res: 'ok' } },
  { name: 'HTML 200 con el depósito PROCESADO → uno solo, confirmado por saldo', plan: ['html200+'], want: { sends: 1, applied: 1, res: 'verif' }, core: true },
  { name: 'HTML 200 procesado y saldo ilegible después → AMBIGUO, sin reenvío', plan: ['html200+'], breakLookup: true, want: { sends: 1, applied: 1, res: 'amb' } },
  { name: 'HTML 200 procesado y el saldo se movió distinto (cliente jugando) → AMBIGUO', plan: ['html200+'], extraDelta: -137, want: { sends: 1, applied: 1, res: 'amb' } },
  { name: 'HTML 200 SIN procesar → saldo sin cambios → recién ahí reenvía', plan: ['html200'], want: { sends: 2, applied: 1, res: 'ok' } },
  { name: 'HTML 200 sin procesar, tres veces → fallo limpio, nada aplicado', plan: ['html200', 'html200', 'html200'], want: { sends: 3, applied: 0, res: 'fail' } },
  { name: 'HTML 403 (Cloudflare) con el depósito procesado', plan: ['html403+'], want: { sends: 1, applied: 1, res: 'verif' } },
  { name: 'HTML 503 con el depósito procesado', plan: ['html503+'], want: { sends: 1, applied: 1, res: 'verif' } },
  { name: 'cuerpo VACÍO con el depósito procesado', plan: ['empty+'], want: { sends: 1, applied: 1, res: 'verif' }, core: true },
  { name: 'cuerpo vacío sin procesar → reenvía tras ver el saldo', plan: ['empty'], want: { sends: 2, applied: 1, res: 'ok' } },
  { name: 'TEXTO PLANO de un proxy con el depósito procesado', plan: ['text+'], want: { sends: 1, applied: 1, res: 'verif' }, core: true },
  { name: 'JSON sin success ni error, procesado', plan: ['objraw+'], want: { sends: 1, applied: 1, res: 'verif' } },
  { name: 'JSON "token inválido" (rechazo) → renueva la sesión y reintenta', plan: ['sessjson'], want: { sends: 2, applied: 1, res: 'ok', newToken: true, logins: 1 } },
  { name: 'HTTP 401 → se verifica por saldo, renueva la sesión y reintenta', plan: ['sess401'], want: { sends: 2, applied: 1, res: 'ok', newToken: true, logins: 1 } },
  { name: 'rechazo JSON normal → fallo limpio (no ambiguo), nada aplicado', plan: ['reject', 'reject', 'reject'], want: { sends: 3, applied: 0, res: 'fail', errHas: 'Insufficient funds' } },
  { name: 'TIMEOUT con el depósito procesado', plan: ['timeout+'], want: { sends: 1, applied: 1, res: 'verif' }, core: true },
  // En VIPCARGAS tras un timeout se piden 4 lecturas iguales (~18,5 s): con los 20 s del timeout ya no queda tiempo para reenviar ⇒ AMBIGUO.
  { name: 'timeout sin procesar → reenvía tras ver el saldo', plan: ['timeout'], want: { sends: 2, applied: 1, res: 'ok' },
    strictName: 'timeout sin procesar → 4 lecturas iguales y ya no hay tiempo para reenviar ⇒ AMBIGUO', wantStrict: { sends: 1, applied: 0, res: 'amb' } },
  { name: 'conexión cortada con el depósito procesado', plan: ['drop+'], want: { sends: 1, applied: 1, res: 'verif' } },
  { name: 'noRetryAfterAmbiguous: HTML sin procesar → AMBIGUO, no reenvía', plan: ['html200'], opts: { noRetryAfterAmbiguous: true }, want: { sends: 1, applied: 0, res: 'amb' } },
  { name: 'noRetryAfterAmbiguous: HTML procesado → confirmado por saldo', plan: ['html200+'], opts: { noRetryAfterAmbiguous: true }, want: { sends: 1, applied: 1, res: 'verif' } },
  // --- 2ª ronda ---
  { name: 'sesión vencida que contesta HTML en todo → se renueva la sesión, se ve el saldo sin cambios y recién ahí reenvía', plan: ['sesshtml'], htmlBadToken: true, want: { sends: 2, applied: 1, res: 'ok', newToken: true, logins: 1 }, m1: true },
  { name: 'regalo de $1, HTML sin procesar: un saldo sin cambios NO es "confirmado"', plan: ['html200'], amount: 1, want: { sends: 2, applied: 1, res: 'ok' } },
  { name: 'PRESUPUESTO: HTML procesado + saldo ilegible ⇒ AMBIGUO antes de ~45 s', plan: ['html200+'], breakLookup: true, want: { sends: 1, applied: 1, res: 'amb', maxSec: 60 }, budget: true },
  { name: 'PRESUPUESTO: tres envíos sin respuesta no entran en el tiempo ⇒ AMBIGUO (nunca fallo limpio), sin 3er envío a destiempo', plan: ['timeout', 'timeout', 'timeout'], want: { maxSends: 2, applied: 0, res: 'amb', maxSec: 60 }, budget: true },
  // 3ª ronda: los tres huecos que marcó el auditor.
  { name: 'PRESUPUESTO: dos rechazos JSON lentos y un tercer envío colgado ⇒ AMBIGUO (el envío en vuelo cuenta como dudoso)', plan: ['d10:reject', 'd10:reject', 'timeout'], want: { sends: 3, applied: 0, res: 'amb', maxSec: 60 }, inflight: true },
  { name: 'PRESUPUESTO: pasados 30 s NO se empieza otro envío (dos rechazos lentos ⇒ fallo limpio con 2 envíos)', plan: ['d15:reject', 'd15:reject'], want: { sends: 2, applied: 0, res: 'fail', errHas: 'Insufficient funds' }, nosend: true },
  { name: 'PRESUPUESTO: la ESPERA de la verificación también se corta a los 45 s', plan: ['d14:html200+'], emptyLookup: true, want: { sends: 1, applied: 1, res: 'amb', maxSec: 50 }, vwait: true },
  // (los dos que siguen van al final y en este orden: dejan el login en enfriamiento)
  { name: 'Cloudflare sostenido tras el envío (login incluido) ⇒ AMBIGUO rápido y con 3 logins, no 54', plan: ['html200'], cloudflare: true, want: { sends: 1, applied: 0, res: 'amb', logins: 3, maxSec: 30 }, storm: true },
  { name: 'ENFRIAMIENTO: el regalo siguiente falla ANTES de enviar y sin tocar el login', plan: [], want: { sends: 0, applied: 0, res: 'fail', logins: 0, errHas: 'No hay sesión válida' }, cooling: true },
  { name: 'pasado el enfriamiento el login se recupera solo', plan: [], waitBefore: 31000, want: { sends: 1, applied: 1, res: 'ok', logins: 1 }, cooling: true }
];

const STRICT_TIMEOUT = /minStable = 4;/.test(JG_SRC);
for (const c of CASES) if (STRICT_TIMEOUT && c.wantStrict) { c.want = c.wantStrict; c.name = c.strictName; }
const out = console.log.bind(console);
// El cliente loguea mucho (y sigue logueando lecturas abandonadas por el presupuesto): se calla y no se vuelve a prender; el test escribe con `out`.
const quiet = (on) => { if (on) console.log = console.warn = console.error = () => {}; };

async function runCase(jg, fnName, c) {
  if (c.waitBefore) await new Promise((r) => setTimeout(r, c.waitBefore));
  reset(c);
  const t0 = Date.now();
  const args = ['cli', c.amount || 500, 77];
  if (c.opts) args.push(c.opts);
  quiet(true);
  let r;
  try { r = await jg[fnName](...args); } finally { quiet(false); }
  const applied = S.calls.filter((x) => x.applied).length;
  const res = r && r.success ? (r.verifiedByBalance ? 'verif' : 'ok') : (r && r.ambiguous ? 'amb' : 'fail');
  return { r, res, sends: S.calls.length, applied, calls: S.calls.slice(), logins: S.logins, bal: S.bal, sec: Math.round((Date.now() - t0) * SPEED / 100) / 10 };
}
// Lo que NUNCA puede pasar, sea cual sea el caso.
function invariants(g) {
  const bad = [];
  if (g.applied > 1) bad.push('PAGO DOBLE: ' + g.applied + ' depósitos aplicados');
  if (g.applied === 1 && g.res === 'fail') bad.push('aplicado pero informado como fallo limpio');
  if (g.applied === 0 && (g.res === 'ok' || g.res === 'verif')) bad.push('informado como éxito sin haberse aplicado');
  return bad;
}

async function main() {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const port = server.address().port;
  process.env.JUGAYGANA_API_URL = 'http://127.0.0.1:' + port + '/api/admin/';
  process.env.PLATFORM_USER = 'agente-prueba'; process.env.PLATFORM_PASS = 'x'; process.env.PROXY_URL = '';

  quiet(true);
  const jg = loadClient(JG_SRC, 'real');
  quiet(false);
  const fns = ['creditUserBalance'].concat(typeof jg.creditUserBalanceVerified === 'function' ? ['creditUserBalanceVerified'] : []);
  let n = 0;
  for (const fn of fns) {
    out('· jugaygana.' + fn);
    for (const c of CASES) {
      const g = await runCase(jg, fn, c);
      const where = fn + ' — ' + c.name + ' → ' + JSON.stringify({ res: g.res, sends: g.sends, applied: g.applied, error: g.r && g.r.error });
      assert.deepStrictEqual(invariants(g), [], where);
      if (c.want.sends != null) assert.strictEqual(g.sends, c.want.sends, 'cantidad de DepositMoney: ' + where);
      if (c.want.maxSends != null) assert(g.sends <= c.want.maxSends, 'cantidad de DepositMoney (máx ' + c.want.maxSends + '): ' + where);
      if (c.want.maxSec != null) assert(g.sec <= c.want.maxSec, 'tardó ' + g.sec + ' s virtuales (máx ' + c.want.maxSec + '): ' + where);
      assert.strictEqual(g.applied, c.want.applied, 'depósitos aplicados: ' + where);
      assert.strictEqual(g.res, c.want.res, 'resultado: ' + where);
      assert(g.calls.every((x) => x.type === 'individual_bonus' && x.amt === (c.amount || 500)), 'tipo / monto del envío: ' + where);
      assert.strictEqual(g.bal, 1000 + g.applied * ((c.amount || 500) + (Number(c.extraDelta) || 0)), 'saldo final: ' + where);
      if (c.want.newToken) assert.notStrictEqual(g.calls[1].token, g.calls[0].token, 'el reintento tiene que salir con la sesión NUEVA: ' + where);
      if (c.want.logins != null) assert.strictEqual(g.logins, c.want.logins, 'logins: ' + where);
      if (c.want.errHas) assert(String(jg.errToString(g.r.error)).includes(c.want.errHas), 'el error tiene que traer el motivo de la plataforma: ' + where);
      if (g.res === 'amb') assert(/VERIFICAR/.test(String(g.r.error)), 'el ambiguo dice VERIFICAR: ' + where);
      n++; out('  ✓ ' + c.name + '  [' + g.sends + ' envío(s), ' + g.applied + ' aplicado(s), ' + g.res + (c.want.maxSec != null ? ', ' + g.sec + ' s' : '') + (c.want.logins != null ? ', ' + g.logins + ' login(s)' : '') + ']');
    }
    await new Promise((r) => setTimeout(r, 31000)); // que ningún enfriamiento pase a lo que sigue
  }

  // makeBonus (fueguito, bonos) pasa por la misma función: no tiene un DepositMoney propio.
  const mov = fs.readFileSync(path.join(__dirname, '..', 'jugaygana-movements.js'), 'utf8');
  const mb = mov.slice(mov.indexOf('async function makeBonus('), mov.indexOf('module.exports'));
  assert(/jugaygana\.creditUserBalance\(/.test(mb) && !/DepositMoney/.test(mb), 'jugaygana-movements.makeBonus tiene que delegar en jugaygana.creditUserBalance');
  n++; out('  ✓ jugaygana-movements.makeBonus delega en jugaygana.creditUserBalance');

  // ---------- control de mutación ----------
  out('· control de mutación (cada copia con un defecto repuesto TIENE que ser detectada)');
  const SEND = "      const data = parsePossiblyWrappedJson(resp.data);\n      // Solo un OBJETO JSON";
  const OLD_ORDER = "      let data = parsePossiblyWrappedJson(resp.data);\n" +
    "      if (isSessionError(data, resp.status)) {\n        invalidateSession();\n        const renewed = await ensureSession();\n        if (!renewed) return { success: false, error: 'No se pudo renovar la sesión' };\n" +
    "        const resp2 = await client.post('', buildBody(), { headers: buildHeaders() });\n        data = parsePossiblyWrappedJson(resp2.data);\n      }\n      // Solo un OBJETO JSON";
  const MUTANTS = [
    { name: 'orden viejo: "sesión inválida" (incluye HTML) antes que HTML → renovar y reenviar', src: () => mutate(JG_SRC, SEND, OLD_ORDER, 'orden viejo'), mustDouble: ['html200+'] },
    { name: 'respuesta sin formato reconocible tratada como rechazo', src: () => mutate(JG_SRC, '} else if (!isRejection) {', '} else if (false) {', 'sin formato'), mustDouble: ['empty+', 'text+'] },
    { name: 'timeout / excepción tratado como rechazo', src: () => mutate(JG_SRC, "lastError = err.message;\n      outcome = 'ambiguous';", "lastError = err.message;\n      outcome = 'fail';", 'timeout'), mustDouble: ['timeout+'] }
  ];
  // Mutaciones de la 2ª ronda: no pagan doble; rompen otra garantía. `fails(g, c)` = el caso deja de cumplir lo que pide.
  const broke = (g, c) => (c.want.res !== g.res) || (c.want.sends != null && g.sends !== c.want.sends) || (c.want.maxSends != null && g.sends > c.want.maxSends) ||
    (c.want.maxSec != null && g.sec > c.want.maxSec) || (c.want.logins != null && g.logins !== c.want.logins) || invariants(g).length > 0;
  const MUTANTS2 = [
    { name: 'sin invalidar la sesión ante un HTML (sesión vencida que contesta HTML queda ambigua para siempre)', pick: (c) => c.m1,
      src: () => JG_SRC.replace(/(lastError = 'JUGAYGANA respondió HTML\/Cloudflare';\n\s*outcome = 'ambiguous';\n(?:\s*\/\/[^\n]*\n)*)\s*invalidateSession\(\);\n/, (m, a) => { MUTANTS2.hit = true; return a; }) },
    { name: 'sin presupuesto de tiempo', pick: (c) => c.budget,
      src: () => mutate(mutate(JG_SRC, 'const CREDIT_BUDGET_MS = 45000;', 'const CREDIT_BUDGET_MS = 45000000;', 'presupuesto'), 'const CREDIT_NO_RESEND_MS = 30000;', 'const CREDIT_NO_RESEND_MS = 30000000;', 'presupuesto 2') },
    { name: 'sin el corte "pasados 30 s no se envía de nuevo"', pick: (c) => c.nosend,
      src: () => mutate(JG_SRC, 'if (budget.over || (attempt > 1 && budget.noSend)) return _budgetOut();', 'if (budget.over) return _budgetOut();', 'corte de reenvío') },
    { name: 'un envío en vuelo al agotarse el presupuesto NO se marca dudoso (saldría como fallo limpio)', pick: (c) => c.inflight,
      src: () => JG_SRC.replace(/(dubious|hadAmbiguous) = true; lastError = 'sin respuesta de JUGAYGANA dentro del tiempo de la operación';/, "lastError = 'x';") },
    { name: 'la espera de la verificación ignora el presupuesto', pick: (c) => c.vwait,
      src: () => mutate(JG_SRC, "if (await _within(budget, new Promise(r => setTimeout(r, waits[i]))) === _BUDGET_OVER) return 'unknown';", 'await new Promise(r => setTimeout(r, waits[i]));', 'espera de la verificación') },
    { name: 'sin enfriamiento del login (tormenta de logins)', pick: (c) => c.storm || c.cooling,
      src: () => mutate(JG_SRC, 'LOGIN_COOLING = true;', 'LOGIN_COOLING = false;', 'enfriamiento') },
    { name: 'tolerancia vieja max($1, 1%) (un regalo de $1 se da por confirmado con el saldo igual)', pick: (c) => c.amount === 1,
      src: () => mutate(JG_SRC, "Math.min(Math.max(1, Math.abs(expectedDelta) * 0.01), Math.abs(expectedDelta) / 2)", "Math.max(1, Math.abs(expectedDelta) * 0.01)", 'tolerancia') }
  ];
  for (const mt of MUTANTS2) {
    MUTANTS2.hit = false;
    const src = mt.src();
    assert(src !== JG_SRC, 'control de mutación "' + mt.name + '": no encontré el texto a mutar en jugaygana.js — actualizar el test');
    quiet(true);
    let bad;
    try { bad = loadClient(src, 'mut2'); } finally { quiet(false); }
    const failed = [];
    for (const c of CASES.filter(mt.pick)) {
      const g = await runCase(bad, fns[fns.length - 1], c);
      assert(g.applied <= 1, 'la mutación "' + mt.name + '" no debería pagar doble');
      if (broke(g, c)) failed.push(c.name.slice(0, 40) + '… [' + g.res + ', ' + g.sends + ' envío(s), ' + g.logins + ' login(s), ' + g.sec + ' s]');
    }
    await new Promise((r) => setTimeout(r, 31000));
    assert(failed.length > 0, 'la mutación "' + mt.name + '" NO fue detectada por ningún caso: el test no cubre esa garantía');
    n++; out('  ✓ ' + mt.name + ' ⇒ detectada: ' + failed[0]);
  }

  const core = CASES.filter((c) => c.core);
  for (const mt of MUTANTS) {
    quiet(true);
    let bad;
    try { bad = loadClient(mt.src(), 'mut'); } finally { quiet(false); }
    const doubled = [];
    for (const c of core) {
      const g = await runCase(bad, 'creditUserBalance', c);
      if (g.applied > 1) doubled.push(c.plan[0]);
    }
    for (const must of mt.mustDouble) assert(doubled.includes(must), 'la mutación "' + mt.name + '" NO produjo el pago doble en ' + must + ' (dobles: ' + JSON.stringify(doubled) + '): el test no detectaría ese defecto');
    n++; out('  ✓ ' + mt.name + ' ⇒ pago doble detectado en ' + doubled.join(', '));
  }

  out('\nOK — ' + n + ' comprobaciones (' + (REAL_NM ? 'axios real' : 'cliente HTTP mínimo') + ', JUGAYGANA falsa en 127.0.0.1:' + port + ')');
}

main().then(() => { S.hung.forEach((r) => { try { r.destroy(); } catch (_) {} }); server.close(); process.exit(0); })
  .catch((e) => { out('\nFALLÓ: ' + (e && e.message)); process.exit(1); });
