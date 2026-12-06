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
const S = { bal: 0, valid: new Set(), n: 0, logins: 0, plan: [], calls: [], hung: [], breakLookup: false, extraDelta: 0 };
function reset(o) {
  S.bal = 1000; S.plan = (o.plan || []).slice(); S.calls = []; S.logins = 0;
  S.breakLookup = !!o.breakLookup; S.extraDelta = Number(o.extraDelta) || 0;
}
function send(res, code, body, ct) {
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
    if (f.action === 'LOGIN') { const t = 'tok' + (++S.n); S.valid.add(t); S.logins++; return send(res, 200, { token: t, user: { user_id: 1 } }); }
    if (f.action === 'ShowUsers') {
      if (S.breakLookup && S.calls.length) return send(res, 200, HTML); // el saldo deja de poder leerse después del envío
      if (!S.valid.has(f.token)) return send(res, 200, SESSION_REJECT);
      return send(res, 200, { users: [{ user_id: 77, user_name: 'cli', user_balance: Math.round(S.bal * 100) }] });
    }
    if (f.action === 'DepositMoney') {
      const amt = Number(f.amount) / 100;
      const mode = S.plan.length ? S.plan.shift() : 'ok';
      const call = { mode, amt, token: f.token, type: f.deposit_type, applied: false };
      S.calls.push(call);
      const base = mode.replace(/\+$/, '');
      if (base === 'sessjson' || base === 'sess401') S.valid.clear(); // la sesión se venció: este envío se rechaza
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
  { name: 'timeout sin procesar → reenvía tras ver el saldo', plan: ['timeout'], want: { sends: 2, applied: 1, res: 'ok' } },
  { name: 'conexión cortada con el depósito procesado', plan: ['drop+'], want: { sends: 1, applied: 1, res: 'verif' } },
  { name: 'noRetryAfterAmbiguous: HTML sin procesar → AMBIGUO, no reenvía', plan: ['html200'], opts: { noRetryAfterAmbiguous: true }, want: { sends: 1, applied: 0, res: 'amb' } },
  { name: 'noRetryAfterAmbiguous: HTML procesado → confirmado por saldo', plan: ['html200+'], opts: { noRetryAfterAmbiguous: true }, want: { sends: 1, applied: 1, res: 'verif' } }
];

const out = console.log.bind(console);
const quiet = (on) => { if (on) { console.log = console.warn = console.error = () => {}; } else { console.log = out; console.warn = out; console.error = out; } };

async function runCase(jg, fnName, c) {
  reset(c);
  const args = ['cli', 500, 77];
  if (c.opts) args.push(c.opts);
  quiet(true);
  let r;
  try { r = await jg[fnName](...args); } finally { quiet(false); }
  const applied = S.calls.filter((x) => x.applied).length;
  const res = r && r.success ? (r.verifiedByBalance ? 'verif' : 'ok') : (r && r.ambiguous ? 'amb' : 'fail');
  return { r, res, sends: S.calls.length, applied, calls: S.calls.slice(), logins: S.logins, bal: S.bal };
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
      assert.strictEqual(g.sends, c.want.sends, 'cantidad de DepositMoney: ' + where);
      assert.strictEqual(g.applied, c.want.applied, 'depósitos aplicados: ' + where);
      assert.strictEqual(g.res, c.want.res, 'resultado: ' + where);
      assert(g.calls.every((x) => x.type === 'individual_bonus' && x.amt === 500), 'tipo / monto del envío: ' + where);
      assert.strictEqual(g.bal, 1000 + g.applied * (500 + (Number(c.extraDelta) || 0)), 'saldo final: ' + where);
      if (c.want.newToken) assert.notStrictEqual(g.calls[1].token, g.calls[0].token, 'el reintento tiene que salir con la sesión NUEVA: ' + where);
      if (c.want.logins != null) assert.strictEqual(g.logins, c.want.logins, 'logins: ' + where);
      if (c.want.errHas) assert(String(jg.errToString(g.r.error)).includes(c.want.errHas), 'el error tiene que traer el motivo de la plataforma: ' + where);
      if (g.res === 'amb') assert(/VERIFICAR/.test(String(g.r.error)), 'el ambiguo dice VERIFICAR: ' + where);
      n++; out('  ✓ ' + c.name + '  [' + g.sends + ' envío(s), ' + g.applied + ' aplicado(s), ' + g.res + ']');
    }
  }

  // makeBonus (fueguito, bonos) pasa por la misma función: no tiene un DepositMoney propio.
  const mov = fs.readFileSync(path.join(__dirname, '..', 'jugaygana-movements.js'), 'utf8');
  const mb = mov.slice(mov.indexOf('async function makeBonus('), mov.indexOf('module.exports'));
  assert(/jugaygana\.creditUserBalance\(/.test(mb) && !/DepositMoney/.test(mb), 'jugaygana-movements.makeBonus tiene que delegar en jugaygana.creditUserBalance');
  n++; out('  ✓ jugaygana-movements.makeBonus delega en jugaygana.creditUserBalance');

  // ---------- control de mutación ----------
  out('· control de mutación (cada copia con el defecto repuesto TIENE que pagar doble)');
  const SEND = "      const resp = await client.post('', buildBody(), { headers: buildHeaders() });\n      const data = parsePossiblyWrappedJson(resp.data);\n";
  const OLD_ORDER = "      let resp = await client.post('', buildBody(), { headers: buildHeaders() });\n      let data = parsePossiblyWrappedJson(resp.data);\n" +
    "      if (isSessionError(data, resp.status)) {\n        invalidateSession();\n        const renewed = await ensureSession();\n        if (!renewed) return { success: false, error: 'No se pudo renovar la sesión' };\n" +
    "        resp = await client.post('', buildBody(), { headers: buildHeaders() });\n        data = parsePossiblyWrappedJson(resp.data);\n      }\n";
  const MUTANTS = [
    { name: 'orden viejo: "sesión inválida" (incluye HTML) antes que HTML → renovar y reenviar', src: () => mutate(JG_SRC, SEND, OLD_ORDER, 'orden viejo'), mustDouble: ['html200+'] },
    { name: 'respuesta sin formato reconocible tratada como rechazo', src: () => mutate(JG_SRC, '} else if (!isRejection) {', '} else if (false) {', 'sin formato'), mustDouble: ['empty+', 'text+'] },
    { name: 'timeout / excepción tratado como rechazo', src: () => mutate(JG_SRC, "lastError = err.message;\n      outcome = 'ambiguous';", "lastError = err.message;\n      outcome = 'fail';", 'timeout'), mustDouble: ['timeout+'] }
  ];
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
  .catch((e) => { quiet(false); console.error('\nFALLÓ: ' + (e && e.message)); process.exit(1); });
