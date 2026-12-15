#!/usr/bin/env node
/**
 * Test en frío de PEPEPAY (#243, etapa 1): cliente (token, headers, errores, historial), firma V2 del webhook,
 * parseo de los payloads de la doc v1.16.0 y los puntos de `server.js` donde un banco se decide (que PEPEPAY no
 * caiga en la rama de hgcash). No toca la red ni la base:
 *   node scripts/test-pepepay.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const _origLoad = Module._load;
const noop = () => {};
// axios falso: responde según `ROUTES[método + ' ' + path]` y anota cada pedido.
const CALLS = [];
let ROUTES = {};
function fakeAxios(cfg) {
  CALLS.push(cfg);
  const u = new URL(cfg.url);
  const k = String(cfg.method).toUpperCase() + ' ' + u.pathname;
  const h = ROUTES[k];
  if (!h) return Promise.resolve({ status: 404, data: { code: 404, message: { es: 'no', en: 'E_NOT_FOUND' } } });
  return Promise.resolve(typeof h === 'function' ? h(cfg, u) : h);
}
Module._load = function (request) {
  if (request === '../utils/logger') return { info: noop, warn: noop, error: noop, debug: noop };
  if (request === 'axios') return fakeAxios;
  return _origLoad.apply(this, arguments);
};
const pp = require('../src/services/pepepayService');

let n = 0;
async function t(name, fn) { await fn(); n++; console.log('  ✓ ' + name); }
const CTX = { key: 'p1', clientId: 'cid-123', clientSecret: 'csecret-456', baseUrl: '' };
const CVU_OURS = '0000158800000000000011';
const CVU_PAYER = '0000003100000000000022';

(async () => {
  console.log('Cliente:');
  await t('login con client_credentials y token cacheado', async () => {
    let logins = 0;
    ROUTES = {
      'POST /api/auth/login': (cfg) => { logins++; assert.deepStrictEqual(cfg.data, { client_id: 'cid-123', client_secret: 'csecret-456', grant_type: 'client_credentials' }); return { status: 200, data: { success: true, data: { access_token: 'tok-' + logins, expires_in: 3600 } } }; },
      'GET /api/users/balance': { status: 200, data: { success: true, data: { balance: 1234.5 } } }
    };
    pp.invalidateTokens();
    const a = await pp.getBalance(CTX); const b = await pp.getBalance(CTX);
    assert.strictEqual(a.balance, 1234.5); assert.strictEqual(b.ok, true); assert.strictEqual(logins, 1);
    const last = CALLS[CALLS.length - 1];
    assert.strictEqual(last.url, 'https://api.pepepay.com.ar/api/users/balance');
    assert.strictEqual(last.headers.Authorization, 'Bearer tok-1');
    assert.strictEqual(last.headers['x-client-id'], 'cid-123');
    assert.strictEqual(last.headers['x-client-secret'], 'csecret-456');
    assert.strictEqual(last.maxRedirects, 0);
  });
  await t('un 401 renueva el token y reintenta UNA sola vez', async () => {
    let logins = 0, calls = 0;
    ROUTES = {
      'POST /api/auth/login': () => { logins++; return { status: 200, data: { success: true, data: { access_token: 't' + logins, expires_in: 3600 } } }; },
      'GET /api/users/balance': () => { calls++; return { status: 401, data: { code: 401, message: { es: 'no autorizado', en: 'E_UNAUTHORIZED' } } }; }
    };
    pp.invalidateTokens();
    const r = await pp.getBalance(CTX);
    assert.strictEqual(r.ok, false); assert.strictEqual(calls, 2); assert.strictEqual(logins, 2);
    assert.strictEqual(r.code, 'E_UNAUTHORIZED');
  });
  await t('E_API_IP_NOT_ALLOWED se explica (lista blanca de IPs)', async () => {
    ROUTES = { 'POST /api/auth/login': { status: 403, data: { code: 'E_API_IP_NOT_ALLOWED', notify: true, message: { es: 'IP no permitida', en: 'IP not allowed' } } } };
    pp.invalidateTokens();
    const r = await pp.getToken(CTX, { force: true });
    assert.strictEqual(r.ok, false); assert.strictEqual(r.code, 'E_API_IP_NOT_ALLOWED');
    assert.ok(/LISTA BLANCA/.test(r.error), r.error);
  });
  await t('red caída: no tira, devuelve network', async () => {
    ROUTES = { 'POST /api/auth/login': () => { throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }); } };
    pp.invalidateTokens();
    let r;
    try { r = await pp.getToken(CTX, { force: true }); } catch (e) { assert.fail('tiró: ' + e.message); }
    assert.strictEqual(r.ok, false); assert.strictEqual(r.network, true);
  });
  await t('whoami: CVU, alias, titular, estado; records = CUIT solo si son 11 dígitos', async () => {
    ROUTES = {
      'POST /api/auth/login': { status: 200, data: { success: true, data: { access_token: 'tk', expires_in: 3600 } } },
      'GET /api/users/whoami': { status: 200, data: { success: true, data: { email: 'a@b.c', name: 'Juan', lastname: 'Pérez', records: '20-12345678-3', status: 'ACTIVATED', parent_user_id: null, cvu: CVU_OURS, alias: 'juan.pepe' } } }
    };
    pp.invalidateTokens();
    const r = await pp.whoami(CTX);
    assert.strictEqual(r.ok, true); assert.strictEqual(r.cvu, CVU_OURS); assert.strictEqual(r.alias, 'juan.pepe');
    assert.strictEqual(r.holder, 'Juan Pérez'); assert.strictEqual(r.status, 'ACTIVATED'); assert.strictEqual(r.cuit, '20123456783'); assert.strictEqual(r.isSubaccount, false);
  });
  await t('historial: type[] en la query, txid y normalización de filas', async () => {
    let seen = null;
    ROUTES = {
      'POST /api/auth/login': { status: 200, data: { success: true, data: { access_token: 'tk', expires_in: 3600 } } },
      'GET /api/users/historical': (cfg) => { seen = cfg.url; return { status: 200, data: { success: true, data: [{ id: 'u1', coelsa_id: 'A1B2C3D4E5F6G7H8I9J0K1', type: 'INCOME', sign: '+', amount: '1500.00', cbu: CVU_PAYER, name: 'ANA', cuit: '27111111114', status: 'APPROVED' }], total: 1, page: 1, lastPage: 1 } }; }
    };
    const r = await pp.historical(CTX, { txid: 'A1B2C3D4E5F6G7H8I9J0K1', types: ['INCOME', 'OUTCOME', 'nada'] });
    assert.ok(/type\[\]=INCOME&type\[\]=OUTCOME/.test(seen), seen);
    assert.ok(/txid=A1B2C3D4E5F6G7H8I9J0K1/.test(seen));
    assert.strictEqual(r.rows[0].amount, 1500); assert.strictEqual(r.rows[0].coelsaId, 'A1B2C3D4E5F6G7H8I9J0K1'); assert.strictEqual(r.rows[0].cuit, '27111111114');
  });
  await t('URL base: solo https y sin usuario/clave', async () => {
    assert.strictEqual(pp.validBaseUrl(''), '');
    assert.strictEqual(pp.validBaseUrl('https://sandbox.pepepay.com.ar/'), 'https://sandbox.pepepay.com.ar');
    assert.strictEqual(pp.validBaseUrl('http://api.pepepay.com.ar'), null);
    assert.strictEqual(pp.validBaseUrl('https://u:p@api.pepepay.com.ar'), null);
  });
  await t('montos: "1500.00" y número; formato AR / miles ambiguos = null (nunca ×1000)', async () => {
    assert.strictEqual(pp.parseAmount('1500.00'), 1500); assert.strictEqual(pp.parseAmount(250.5), 250.5);
    assert.strictEqual(pp.parseAmount('1.500,50'), null); assert.strictEqual(pp.parseAmount('150.000'), null); assert.strictEqual(pp.parseAmount('abc'), null);
    assert.strictEqual(pp.parseAmount('0'), null); assert.strictEqual(pp.parseAmount('-10'), null);
  });

  console.log('Firma V2 del webhook:');
  const S1 = 'frase-secreta-cuenta-1', S2 = 'frase-secreta-cuenta-2';
  const entries = [{ key: 'p1', secret: S1 }, { key: 'p2', secret: S2 }];
  const body = JSON.stringify({ id: 'evt-1', type: 'TRANSFER', timestamp: '2026-12-11T10:00:00Z', data: { id: 'mov-1', transaction_id: 'Z6OLMDN3VYMYJQ0W2E7RQ5', sign: '+', amount: '15000.00', cvu: CVU_PAYER, fullname: 'ANA GOMEZ', cuit: '27111111114', status: 'APPROVED', from: { cvu: CVU_PAYER, fullname: 'ANA GOMEZ', cuit: '27111111114' } } });
  await t('la cuenta sale del secreto que firmó', async () => {
    const s = pp.signWebhookV2(body, S2);
    const r = pp.verifyWebhookSignature({ rawBody: Buffer.from(body), timestamp: s.timestamp, signatureV2: s.signature, entries });
    assert.deepStrictEqual([r.ok, r.key], [true, 'p2']);
  });
  await t('rechazos: sin secreto, sin firma, timestamp viejo, cuerpo alterado', async () => {
    const s = pp.signWebhookV2(body, S1);
    assert.strictEqual(pp.verifyWebhookSignature({ rawBody: body, timestamp: s.timestamp, signatureV2: s.signature, entries: [] }).reason, 'sin_secreto');
    assert.strictEqual(pp.verifyWebhookSignature({ rawBody: body, timestamp: s.timestamp, signatureV2: '', entries }).reason, 'sin_firma');
    const old = pp.signWebhookV2(body, S1, Date.now() - 10 * 60 * 1000);
    assert.strictEqual(pp.verifyWebhookSignature({ rawBody: body, timestamp: old.timestamp, signatureV2: old.signature, entries }).reason, 'timestamp_vencido');
    assert.strictEqual(pp.verifyWebhookSignature({ rawBody: body + ' ', timestamp: s.timestamp, signatureV2: s.signature, entries }).reason, 'firma_invalida');
    assert.strictEqual(pp.verifyWebhookSignature({ rawBody: body, timestamp: 'abc', signatureV2: s.signature, entries }).reason, 'timestamp_invalido');
  });
  await t('la firma V1 (sin timestamp) NO alcanza', async () => {
    const v1 = require('crypto').createHmac('sha256', S1).update(body).digest('hex');
    const r = pp.verifyWebhookSignature({ rawBody: body, timestamp: String(Date.now()), signatureV2: v1, entries });
    assert.strictEqual(r.ok, false);
  });
  await t('dos cuentas con el mismo secreto = cuenta ambigua (sin key)', async () => {
    const s = pp.signWebhookV2(body, S1);
    const r = pp.verifyWebhookSignature({ rawBody: body, timestamp: s.timestamp, signatureV2: s.signature, entries: [{ key: 'p1', secret: S1 }, { key: 'p3', secret: S1 }] });
    assert.deepStrictEqual([r.ok, r.key, r.ambiguousKey], [true, null, true]);
  });

  console.log('Payloads:');
  await t('TRANSFER entrante: pagador = from, COELSA, monto string', async () => {
    const x = pp.parseWebhook(JSON.parse(body));
    assert.strictEqual(x.type, 'TRANSFER'); assert.strictEqual(x.direction, 'in'); assert.strictEqual(x.amount, 15000);
    assert.strictEqual(x.coelsaId, 'Z6OLMDN3VYMYJQ0W2E7RQ5'); assert.strictEqual(x.status, 'APPROVED');
    assert.deepStrictEqual(x.payer, { cvu: CVU_PAYER, name: 'ANA GOMEZ', cuit: '27111111114' });
  });
  await t('TRANSFER sin from: SIN pagador (los datos de primer nivel pueden ser nuestra cuenta)', async () => {
    const x = pp.parseWebhook({ id: 'e', type: 'TRANSFER', data: { id: 'm', sign: '+', amount: '10', cvu: CVU_PAYER, fullname: 'B', cuit: '20999999990', status: 'APPROVED' } });
    assert.strictEqual(x.payer, null);
  });
  await t('saliente: sin pagador; subcuenta marcada; transaction_id no-COELSA = null', async () => {
    const x = pp.parseWebhook({ id: 'e', type: 'transfer', subaccount: { id: 'sub-9' }, data: { id: 'm', transaction_id: '12345', sign: '-', amount: 5, cvu: CVU_PAYER, status: 'APPROVED' } });
    assert.strictEqual(x.type, 'TRANSFER'); assert.strictEqual(x.direction, 'out'); assert.strictEqual(x.payer, null);
    assert.strictEqual(x.subaccountId, 'sub-9'); assert.strictEqual(x.coelsaId, null); assert.strictEqual(x.transactionId, '12345');
  });

  console.log('server.js:');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const block = (a, b) => { const i = src.indexOf(a); const j = src.indexOf(b, i); assert.ok(i > 0 && j > i, 'falta el bloque ' + a); return src.slice(i, j); };
  const core = block('// ===== #243 PEPEPAY — núcleo', '// ===== fin #243 PEPEPAY — núcleo =====');
  const wh = block('// ===== #243 PEPEPAY — webhook', '// ===== fin #243 PEPEPAY — webhook =====');
  const adm = block('// ===== #243 PEPEPAY — endpoints del panel', '// ===== fin #243 PEPEPAY — endpoints del panel =====');
  await t('llave apagada: config sin enabled, webhook 503 antes de escribir, rutas del panel con _ppGate', async () => {
    assert.ok(/merged\.enabled = on && merged\.enabled === true/.test(core));
    const iOff = wh.indexOf("_ppFlagOn()"), iWrite = wh.indexOf('_pepepayIngest');
    assert.ok(iOff > 0 && iOff < iWrite);
    const routes = adm.match(/app\.(get|post|delete)\('\/api\/admin\/pepepay[^\n]+/g) || [];
    assert.ok(routes.length >= 9, 'rutas: ' + routes.length);
    for (const r of routes) assert.ok(/_ppGate/.test(r), 'sin _ppGate: ' + r);
  });
  await t('el webhook exige firma y registra ANTES de contestar 200 a una entrante', async () => {
    assert.ok(wh.indexOf('verifyWebhookSignature') < wh.indexOf('_pepepayIngestIncoming'));
    const inc = wh.slice(wh.indexOf("if (n.direction === 'in')"));
    const iIng = inc.indexOf('const ing = await _pepepayIngestIncoming('), iOk = inc.indexOf('ok();\n      const toMatch');
    assert.ok(iIng > 0 && iOk > iIng, 'registro antes del 200');
    assert.ok(/status !== 'APPROVED'/.test(wh));
  });
  await t('credenciales y config: solo admin general; ver/pausar/poner en uso: _bankCanView', async () => {
    for (const r of ["'/api/admin/pepepay/accounts', authMiddleware", "'/api/admin/pepepay/accounts/:key', authMiddleware", "'/api/admin/pepepay/config', authMiddleware, adminMiddleware, _ppGate, async (req, res) => {\n  try {\n    if (!_ppAdminOnly"]) assert.ok(adm.includes(r), r);
    assert.ok(/'\/api\/admin\/pepepay\/diag'[\s\S]{0,200}_ppAdminOnly/.test(adm));
    assert.ok(/'\/api\/admin\/pepepay\/lookup'[\s\S]{0,200}_ppAdminOnly/.test(adm));
  });
  await t('ningún secreto sale en el payload público ni en el log', async () => {
    const pub = core.slice(core.indexOf('function _ppAccountPublic'), core.indexOf('function _ppAccountsPayload'));
    assert.ok(!/clientSecret:|webhookSecret:|clientId:/.test(pub), pub);
    assert.ok(!/\$\{(idNew|secNew|whNew|clientSecret)\}/.test(adm));
  });
  await t('puntos de decisión del banco: PEPEPAY tiene su rama', async () => {
    assert.ok(/provider === 'pepepay' \? 'PEPEPAY'/.test(src), '_bankLabel');
    assert.ok(/movement\.provider === 'pepepay'\) return _ppCfgMerge/.test(src), '_bankCfgForMovement');
    assert.ok(/m\.provider === 'pepepay' \? _ppCfgMerge\(cfg, ppCfg\)/.test(src), '_cfgOf del matcheo por comprobante');
    assert.ok(/m\.provider === 'pepepay'\) return _ppMovementAutoOff\(m\)/.test(src), '_hgMovementAutoOff');
    assert.ok(/!\(await getPepepayConfig\(\)\)\.enabled\) return (false|null)/.test(src), 'consumo en carga manual');
    assert.ok(/for \(const a of _ppAccounts\) \{ if \(a\.cvu\) own\.push/.test(src), 'CBUs propios');
    assert.ok(/movement\.provider === 'pepepay'\) \{\n      const acct = _ppAccountOfMovement/.test(src), '_destConsistentOk');
    assert.ok(/m\.provider === 'pepepay' \? _ppAccountLabelFor\(m\)/.test(src), 'bandeja');
    assert.ok(/_dniCbuDep\('cuentas PEPEPAY/.test(src), 'documentos propios #242');
    assert.ok(/const isPp = m\.provider === 'pepepay'/.test(src), '_alertUnknownOutbound');
  });
  await t('PENDING se guarda y el APPROVED lo pasa a acreditado con escritura condicional (matchea una sola vez)', async () => {
    assert.ok(/status: 'pending' \}, \{ \$set: set \}/.test(core));
    assert.ok(/const toMatch = ing\.status === 'done' && \(ing\.isNew \|\| ing\.upgraded\)/.test(wh));
  });
  await t('sin cuenta identificada: 503 (reintento), nada se registra', async () => {
    assert.ok(/if \(!acct \|\| sig\.ambiguousKey\) \{[\s\S]{0,700}res\.status\(503\)/.test(wh));
  });
  await t('saliente con id propio (no choca con la entrante del mismo movimiento)', async () => {
    assert.ok(/'pp:' \+ n\.id \+ \(dir === 'Outbound' \? ':out' : ''\)/.test(core));
  });
  await t('la clave reusada no gana al CVU del movimiento', async () => {
    assert.ok(/byKey\.cvu === ourCvu/.test(core));
  });
  await t('sin la cuenta identificada, un movimiento de PEPEPAY no carga solo', async () => {
    assert.ok(/if \(!a\) return 'Sin carga automática: no se sabe a qué cuenta PEPEPAY/.test(core));
  });
  await t('el DNI (#242) no se aprende de PEPEPAY (sin rama en dniCbu)', async () => {
    const d = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'dniCbu.js'), 'utf8');
    assert.ok(!/'pepepay'/.test(d));
  });

  console.log(`\nOK — ${n} pruebas de PEPEPAY.`);
})().catch((e) => { console.error('✗ FALLÓ:', e && e.stack || e); process.exit(1); });
