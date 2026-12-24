// #251 Registro compartido entre apps + #252 Carga sin comprobante. Corre el código REAL de server.js (bloques, hgcashAutoCarga y la
// ruta de carga manual) y el servicio REAL, con DOS apps simuladas sobre una misma base común de mentira.
// Uso: node scripts/test-shared-ledger.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const srv = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
let ok = 0, fail = 0;
const t = (n, c, extra) => { if (c) { ok++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); } };
const cut = (a, b, inc) => { const i = srv.indexOf(a), j = srv.indexOf(b, i); if (i < 0 || j < 0) throw new Error('no encontré ' + a); return srv.slice(i, j) + (inc ? b : ''); };
const fnSrc = (head) => cut(head, '\n}\n', true);

// ── mini Mongo ──
const V = (x) => (x instanceof Date ? x.getTime() : x);
const get = (d, k) => k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), d);
const hit = (d, q) => Object.keys(q || {}).every((k) => {
  if (k === '$or') return q.$or.some((s) => hit(d, s));
  const c = q[k], v = get(d, k);
  if (c === null) return v == null;
  if (typeof c !== 'object' || c instanceof Date) return V(v) === V(c);
  return Object.keys(c).every((o) => { const x = c[o];
    if (o === '$in') return x.some((y) => (y === null ? v == null : V(y) === V(v)) || (Array.isArray(v) && v.includes(y)));
    if (o === '$nin') return !x.some((y) => (y === null ? v == null : V(y) === V(v)));
    if (o === '$ne') return x === null ? v != null : V(v) !== V(x);
    if (o === '$exists') return (v !== undefined) === x;
    if (v == null) return false;
    if (o === '$gte') return V(v) >= V(x); if (o === '$gt') return V(v) > V(x); if (o === '$lte') return V(v) <= V(x); if (o === '$lt') return V(v) < V(x);
    throw new Error('operador ' + o); });
});
const setp = (d, k, v) => { const p = k.split('.'); let o = d; while (p.length > 1) { const a = p.shift(); o = o[a] = o[a] || {}; } o[p[0]] = v; };
const apply = (d, u, ins) => { for (const k in (u.$set || {})) setp(d, k, u.$set[k]); for (const k in (u.$unset || {})) delete d[k]; for (const k in (u.$inc || {})) d[k] = (d[k] || 0) + u.$inc[k]; if (ins) for (const k in (u.$setOnInsert || {})) setp(d, k, u.$setOnInsert[k]); };
const dupErr = () => Object.assign(new Error('E11000'), { code: 11000 });
const cursor = (get0) => { const s = { sort(o) { s.o = o; return s; }, limit(n) { s.n = n; return s; }, select() { return s; }, lean() { return s; }, toArray: () => Promise.resolve(s.run()),
  run() { let r = get0(); if (Array.isArray(r)) { if (s.o) { const [k, dir] = Object.entries(s.o)[0]; r = r.slice().sort((a, b) => dir * ((V(a[k]) || 0) - (V(b[k]) || 0))); } if (s.n) r = r.slice(0, s.n); return r.map((x) => ({ ...x })); } return r ? { ...r } : null; },
  then(a, b) { return Promise.resolve().then(() => s.run()).then(a, b); } }; return s; };
function coll(uniq, rows) {
  rows = rows || [];
  const upd = (q, u, o) => { const d = rows.find((r) => hit(r, q)); if (d) { apply(d, u); return { d, modifiedCount: 1, matchedCount: 1 }; }
    if (o && o.upsert) { if (q[uniq] != null && rows.some((r) => r[uniq] === q[uniq])) throw dupErr(); const n = {}; for (const k in q) if (typeof q[k] !== 'object') n[k] = q[k]; apply(n, u, true); rows.push(n); return { d: n, modifiedCount: 0, matchedCount: 0 }; } return { d: null, modifiedCount: 0, matchedCount: 0 }; };
  const c = { rows, find: (q) => cursor(() => rows.filter((r) => hit(r, q))), findOne: (q) => cursor(() => rows.find((r) => hit(r, q)) || null),
    insertOne: async (d) => { if (uniq && d[uniq] != null && rows.some((r) => r[uniq] === d[uniq])) throw dupErr(); rows.push({ ...d }); return {}; }, create: async (d) => { await c.insertOne(d); return d; },
    updateOne: async (q, u, o) => upd(q, u, o), updateMany: async (q, u) => { let n = 0; for (const r of rows) if (hit(r, q)) { apply(r, u); n++; } return { modifiedCount: n, matchedCount: n }; }, findOneAndUpdate: (q, u, o) => { const b = rows.find((r) => hit(r, q)), prev = b && { ...b }; const r = upd(q, u, o); const out = o && o.new === false ? prev : (r.d && { ...r.d }); const p = Promise.resolve(out || null); p.lean = () => p; return p; },
    deleteOne: async (q) => { const i = rows.findIndex((r) => hit(r, q)); if (i >= 0) rows.splice(i, 1); return { deletedCount: i >= 0 ? 1 : 0 }; },
    deleteMany: async (q) => { let n = 0; for (let i = rows.length - 1; i >= 0; i--) if (hit(rows[i], q)) { rows.splice(i, 1); n++; } return { deletedCount: n }; },
    countDocuments: async (q) => rows.filter((r) => hit(r, q)).length, bulkWrite: async (ops) => { for (const o of ops) upd(o.updateOne.filter, o.updateOne.update, { upsert: o.updateOne.upsert }); }, createIndex: async () => {} };
  return c;
}
let shared, sharedDown = false;
const freshShared = () => { const cs = {}; shared = { cs, collection: (n) => { if (sharedDown) throw new Error('mongodb+srv://u:CLAVE@x/y caída'); return cs[n] || (cs[n] = coll('_id')); } }; };

// ── una app: server.js de verdad con todo lo demás de mentira ──
const CODE = [
  fnSrc('function _normName(s) {'), fnSrc('function _nameMatch(a, b) {'), cut('const BANK_IDENTITY_STATES', '\n', true), cut('const BANK_IDENTITY_MIN_NAME', '\n', true),
  fnSrc('function _bankFromKey(fromName) {'), fnSrc('function _bankIdentityOr(mov) {'), fnSrc('async function _bankReleaseClaim('),
  cut('// ===== #251 REGISTRO COMPARTIDO =====', '// ===== fin #251'), cut('// ===== #252 CARGA SIN COMPROBANTE =====', '// ===== fin #252'),
  fnSrc('async function hgcashAutoCarga({'), fnSrc('async function _hgManualCandidate('), fnSrc('async function _hgManualMarkCharged('), fnSrc('async function hgcashConsumeOnManualDeposit('), fnSrc('async function _hgManualPreClaim('),
].join('\n');
const DEP = cut("app.post('/api/admin/deposit'", "\n});\n", true);
const A = '20301112223', mk = (id, o) => Object.assign({ movementId: id, provider: 'hgcash', direction: 'Inbound', matchStatus: 'pending', status: 'done', amount: 5000, fromName: 'JUAN PEREZ', fromKey: 'JUAN PEREZ', coelsaCode: 'XJ8G7V957G41YMXDNEMPYR', createdAt: new Date(Date.now() - 2 * 60000) }, o);
function mkApp(name, over) {
  delete require.cache[require.resolve('../src/services/sharedLedger')];
  const ledger = require('../src/services/sharedLedger'); ledger._reset(async () => { if (sharedDown) throw new Error('mongodb+srv://u:CLAVE@x/y caída'); return shared; });
  const W = { name, cfg: {}, flags: { sharedLedger: true, knownSender: true }, notes: [], paid: [], tg: [], routes: {}, ledger, hg: { enabled: true, mode: 'auto', ownCbus: [] }, plat: async () => ({ success: true, data: {} }),
    mov: coll('movementId'), comp: coll('id'), tx: coll('id'), charge: coll('chargeKey'), user: coll('id', [{ id: 'u1', username: 'juan1', role: 'user', isActive: true }, { id: 'u2', username: 'otro2', role: 'user', isActive: true }]) };
  Object.assign(W, over);
  const stub = () => { const f = function () { return Promise.resolve(null); }; return f; };
  const env = { process: { env: { BANK_SHARED_APP: name } }, console: { log() {}, error() {}, warn() {} }, Date, Math, Number, String, Boolean, Object, Array, Set, Map, Promise, JSON, Error, isNaN, parseInt, parseFloat, RegExp, undefined,
    sharedLedger: ledger, BankMovement: W.mov, Comprobante: W.comp, Transaction: W.tx, HgcashCharge: W.charge, User: W.user, Command: coll('name'), Message: coll('id'),
    featureFlags: { isOn: async (k) => !!W.flags[k], isOnFresh: async (k) => !!W.flags[k] }, getConfig: async (k, d) => (k in W.cfg ? W.cfg[k] : d), _diaGet: async (k, d) => { if (W.cfgDown) throw new Error('base'); return k in W.cfg ? W.cfg[k] : d; }, onFeaturesChanged: (f) => { W.onFlags = f; }, setConfig: async (k, v) => { W.cfg[k] = v; return true; },
    _emitAdminOnlyChatNote: async (id, u, c) => { W.notes.push(c); }, logger: { info() {}, warn(m) { W.warn = (W.warn || []).concat(m); }, error() {} }, telegramAlert: { isEnabled: () => true, esc: (x) => x, send: async (m) => { W.tg.push(m); } },
    _projectLabel: () => 'proyecto', _digits: (s) => String(s || '').replace(/\D/g, ''), _amountsEqual: (a, b) => Math.abs(Number(a) - Number(b)) < 0.01, _emitHgcashUpdate() {}, _bankLabel: () => 'hgcash',
    getHgcashConfig: async () => W.hg, _bankCfgForMovement: async () => W.hg, _statusAccredited: (s) => s === 'done', _hgMovementAutoOff: () => W.autoOff || null,
    _comprobanteMatchesMovement: (c, m) => c.amount === m.amount && env._nameMatch0(c.originHolder, m.fromName), _nameMatch0: (a, b) => String(a || '').toUpperCase() === String(b || '').toUpperCase(),
    plat: { depositToUser: async (u, a) => { const r = await W.plat(u, a); if (r && r.success) W.paid.push([u, a]); return r; }, getUserBalanceWithRetry: async () => ({ success: false }) },
    hgcashHandleChargeFailure: async (m) => { W.retry = (W.retry || 0) + 1; await W.mov.updateOne({ movementId: m.movementId }, { $set: { matchStatus: 'pending' } }); }, hgcashHandleMigratingWait: async () => false,
    uuidv4: () => 'tx' + Math.random(), jugaygana: { errToString: (e) => String(e) }, setInterval() {}, setTimeout: () => ({ unref() {} }), io: { to: () => ({ emit() {} }) }, connectedUsers: new Map(), fbAdsWebhook: { notify: async () => {} }, metaCapi: { track: async () => {}, valueCategory: () => null }, resolveSysContent: () => null,
    getGeneralDepositBonusConfig: async () => ({ active: false }), _rouletteHasAppInstalled: () => false, HGCASH_APP_BONUS_20_UNTIL: new Date(0), getHgcashAppBonusConfig: async () => ({}), claimAutoPromoPercent: async () => ({}), getBankShown: async () => 'manual',
    _isGeneralAdminReq: (r) => r.user.role === 'admin', adminMiddleware: 0, authMiddleware: 0, depositorMiddleware: 0, _bankMultiAccountForUser: async () => null, _findBankMultiAccount: async () => null, _hgcashApplyAppBonus: async () => ({ applied: false }),
    _dniCbuLearnFromMovement: async () => { W.learned = true; }, _alertMoneyAmbiguous: async () => { W.amb = (W.amb || 0) + 1; },
    app: { get: (p, ...h) => { W.routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { W.routes['POST ' + p] = h[h.length - 1]; } } };
  const scope = new Proxy(env, { has: (o, k) => k !== 'arguments' && typeof k === 'string', get: (o, k) => (k === Symbol.unscopables ? undefined : (k in o ? o[k] : (o[k] = stub()))) });
  W.F = new Function('S', 'with (S) { ' + CODE + '\n' + DEP + '\nreturn { _sharedClaim, _sharedSyncTick, _sharedReceiptCheck, _knownTick, _knownDecide, _knownLateReceipt, _knownStats, _knownOnReceipt, _hgManualCandidate, hgcashAutoCarga }; }')(scope); W.env = env;
  W.call = async (route, body, role) => { const out = { code: 200 }; const res = { headersSent: false, status(c) { out.code = c; return res; }, json(j) { out.j = j; res.headersSent = true; return res; } }; await W.routes[route]({ body: body || {}, query: {}, params: {}, user: { role: role || 'admin', username: 'cajero', userId: 'a' } }, res); return out; };
  W.load = (m, comp) => { if (!W.mov.rows.some((x) => x.movementId === m.movementId)) W.mov.rows.push({ ...m }); return W.F.hgcashAutoCarga({ movement: m, comprobante: comp || null, mode: 'auto', assign: comp ? null : { user: W.user.rows[0], agent: 'cajero' } }); };
  W.m = (id) => W.mov.rows.find((x) => x.movementId === id);
  return W;
}
const pair = (mode) => { sharedDown = false; freshShared(); const a = mkApp('a.com'), b = mkApp('b.com'); if (mode) { a.cfg.sharedLedger = { mode }; b.cfg.sharedLedger = { mode }; } return [a, b]; };
const tick = () => new Promise((r) => setTimeout(r, 15));

(async () => {
  process.env.BANK_SHARED_URI = 'mongodb+srv://u:CLAVE@x/y';
  let a, b, r;
  // ── servicio ──
  [a, b] = pair('block'); const L = a.ledger;
  t('claves: COELSA normalizado + id del aviso', JSON.stringify(L.transferKeys(mk('m1', { coelsaCode: ' xj8g7v957g41ymxdnempyr ' }))) === '["c:XJ8G7V957G41YMXDNEMPYR","m:hgcash:m1"]');
  t('un "COELSA" numérico o corto no sirve de clave', L.normCoelsa('123456789012345678901234') === null && L.normCoelsa('ABC123') === null);
  r = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).ledger.claim(i % 2 ? 'a.com' : 'b.com', ['c:K'], {})));
  t('20 reclamos a la vez ⇒ una sola app', r.filter((x) => x.ok).length === 10 && r.filter((x) => x.taken).length === 10 && new Set(r.map((x, i) => (x.ok ? i % 2 : null)).filter((x) => x !== null)).size === 1);
  await L.claim('a.com', ['c:Z'], {}); r = await b.ledger.claim('b.com', ['m:nuevo', 'c:Z'], {});
  t('si una clave es de otra app no queda ninguna tomada', r.taken && r.taken.app === 'a.com' && !shared.cs.transfers.rows.some((x) => x._id === 'm:nuevo'));
  await L.markCharged('a.com', ['c:Z'], {}); await L.release('a.com', ['c:Z'], 'x'); r = await L.forceRelease('c:Z');
  t('lo cargado no se suelta nunca', r.released === 0 && shared.cs.transfers.rows.some((x) => x._id === 'c:Z' && x.state === 'charged'));

  // ── carga automática en dos apps ──
  const comp = { id: 'c1', userId: 'u1', amount: 5000, originHolder: 'Juan Perez', isComprobante: true, createdAt: new Date(), bankMatchStatus: 'none' };
  [a, b] = pair('block'); a.comp.rows.push({ ...comp }); b.comp.rows.push({ ...comp });
  let rs = await Promise.all([a.load(mk('m1'), comp), b.load(mk('m1'), comp)]);
  t('FRENAR: la misma transferencia en dos apps a la vez ⇒ se paga UNA', a.paid.length + b.paid.length === 1, [a.paid, b.paid, rs]);
  [a, b] = pair('block'); await a.load(mk('m1'), null); await a.F._sharedSyncTick(); r = await b.load(mk('otro-id'), null);
  t('FRENAR: mismo COELSA con otro id ⇒ tampoco', r.reason === 'shared_taken' && b.paid.length === 0 && b.m('otro-id').matchStatus === 'duplicate' && b.m('otro-id').sharedTakenBy === 'a.com');
  t('FRENAR: deja nota con la app y el usuario, y suelta su candado local', /YA SE CARGÓ.*a\.com \(@juan1\)/.test(b.notes.join()) && b.charge.rows.length === 0);
  [a, b] = pair(); await a.load(mk('m1'), null); await a.F._sharedSyncTick(); r = await b.load(mk('m1'), null);
  t('MODO AVISO (de fábrica): carga igual y avisa', r.ok && b.paid.length === 1 && /MODO AVISO/.test(b.notes.join()));
  await b.F._sharedSyncTick(); await b.F._sharedSyncTick();
  t('…y la carga doble se alerta UNA vez (chat + Telegram)', b.notes.filter((n) => /POSIBLE CARGA DOBLE/.test(n)).length === 1 && b.tg.length === 1 && b.m('m1').sharedSync === 'conflict');
  [a, b] = pair(); a.flags.sharedLedger = false; await a.load(mk('m1'), null); await a.F._sharedSyncTick();
  t('apagado: no toca la base común', a.paid.length === 1 && !shared.cs.transfers);

  // ── sin base común ──
  [a] = pair('block'); sharedDown = true; a.comp.rows.push({ ...comp }); r = await a.load(mk('m1'), comp);
  t('FRENAR + base caída: la automática va a revisión', r.reason === 'shared_unavailable' && a.paid.length === 0 && a.m('m1').matchStatus === 'needs_review');
  r = await a.F.hgcashAutoCarga({ movement: a.m('m1'), comprobante: null, mode: 'auto', assign: { user: a.user.rows[0], agent: 'x', force: true } });
  t('…y una persona la puede forzar, con nota', r.ok && a.paid.length === 1 && /SIN poder consultar/.test(a.notes.join()));
  t('la dirección de la base (con la clave) nunca sale en un log', !/CLAVE/.test(JSON.stringify(a.warn) + JSON.stringify(a.ledger.status())), a.warn);
  [a] = pair(); sharedDown = true; r = await a.load(mk('m1'), null); t('MODO AVISO + base caída: carga normal', r.ok);

  // ── resultado de la plataforma ──
  [a, b] = pair('block'); a.plat = async () => ({ success: false, error: 'no' }); await a.load(mk('m1'), null); await tick(); r = await b.load(mk('m1'), null);
  t('la plataforma rechazó ⇒ se suelta y la otra app puede', r.ok);
  [a, b] = pair('block'); a.plat = async () => ({ success: false, ambiguous: true }); await a.load(mk('m1'), null); await tick(); r = await b.load(mk('m1'), null);
  t('resultado dudoso ⇒ queda tomada: la otra NO carga (a revisión, no "duplicada")', r.reason === 'shared_taken' && b.m('m1').matchStatus === 'needs_review');
  [a, b] = pair('block'); a.plat = async () => { throw new Error('corte'); }; await a.load(mk('m1'), null); await tick(); r = await b.load(mk('m1'), null); t('excepción ambigua ⇒ queda tomada', r.reason === 'shared_taken');
  [a, b] = pair('block'); a.plat = async () => { throw Object.assign(new Error('x'), { platformNotSent: true }); }; await a.load(mk('m1'), null); await tick(); r = await b.load(mk('m1'), null); t('excepción ANTES de enviar ⇒ se suelta', r.ok);
  await a.ledger.claim('a.com', ['c:VIEJA'], {}); shared.cs.transfers.rows.find((x) => x._id === 'c:VIEJA').at = new Date(Date.now() - 3600000);
  t('salida de emergencia: un reclamo viejo sin cargar se puede soltar', (await b.ledger.forceRelease('c:VIEJA')).released === 1);

  // ── #253: excepción en medio de la carga ──
  const one = async (prep) => { [a, b] = pair(); a.flags.sharedLedger = false; a.comp.rows.push({ ...comp }); prep(a); return a.load(mk('m1'), comp); };
  r = await one((x) => { x.plat = async () => { throw new Error('corte'); }; });
  t('#253: se corta después de llamar a la plataforma ⇒ revisión con aviso, candado puesto, SIN reintento', r.reason === 'ambiguous' && a.m('m1').matchStatus === 'needs_review' && a.amb === 1 && !a.retry && a.charge.rows.length === 1 && a.comp.rows[0].bankMatchStatus === 'needs_review', [r, a.m('m1')]);
  a.plat = async () => ({ success: true, data: {} }); r = await a.load(a.m('m1'), comp); t('#253: …y un reenvío del aviso no la carga otra vez', a.paid.length === 0);
  r = await one((x) => { x.plat = async () => { throw Object.assign(new Error('x'), { platformNotSent: true }); }; }); t('#253: seguro no salió ⇒ se suelta y reintenta como siempre', r.reason === 'exception' && a.retry === 1 && a.charge.rows.length === 0 && !a.amb);
  r = await one((x) => { x.env._findBankMultiAccount = async () => { throw new Error('base'); }; }); t('#253: falla ANTES de la plataforma ⇒ reintenta', r.reason === 'exception' && a.retry === 1 && a.paid.length === 0 && a.charge.rows.length === 0);
  r = await one((x) => { const u = x.mov.updateOne; let n = 0; x.mov.updateOne = async (q, z) => { if (x.paid.length && !n++) throw new Error('base'); return u(q, z); }; });
  t('#253: la plataforma confirmó y falló al anotarla ⇒ queda CARGADA, sin reintento y con nota', r.ok && a.paid.length === 1 && a.m('m1').matchStatus === 'auto_charged' && !a.retry && a.charge.rows.length === 1 && /se ACREDITÓ/.test(a.notes.join()), [r, a.m('m1')]);

  await one((x) => { x.plat = async () => { throw new Error('corte'); }; }); a.plat = async () => ({ success: true, data: {} });
  const asg = (force) => a.F.hgcashAutoCarga({ movement: { ...a.m('m1') }, comprobante: null, mode: 'auto', assign: { user: a.user.rows[0], agent: 'x', force } });
  r = await asg(false); t('H1: asignar una carga en duda ⇒ pide confirmar, sigue en revisión y NO dice "ya acreditada"', r.reason === 'doubt' && a.paid.length === 0 && a.m('m1').matchStatus === 'needs_review' && /AMBIGUO/.test(a.m('m1').chargeError), [r, a.m('m1')]);
  a.m('m1').chargeError = null; r = await asg(false); t('H1: …también si se perdió el texto (el candado es propio)', r.reason === 'doubt' && a.paid.length === 0);
  r = await asg(true); t('H1: …confirmada ⇒ carga una vez y queda con candado', r.ok && a.paid.length === 1 && a.m('m1').matchStatus === 'manual_charged' && a.charge.rows.length === 1, r);
  r = await a.load(mk('reenvio', { matchStatus: 'pending' }), null); t('la misma transferencia con otro id sigue siendo duplicada', r.reason === 'duplicate' && a.paid.length === 1);
  await one((x) => { x.plat = async () => { throw new Error('corte'); }; }); a.m('m1').coelsaCode = null; a.charge.rows.length = 0; r = await asg(false); t('E2: en duda y sin COELSA (sin candado) ⇒ también pide confirmar', r.reason === 'doubt');
  r = await one((x) => { x.plat = async () => ({ success: false, error: 'no' }); const d = x.charge.deleteOne; let n = 0; x.env.hgcashHandleChargeFailure = async () => { x.retry = (x.retry || 0) + 1; if (!n++) throw new Error('base'); }; });
  t('H3: rechazo limpio y después falla la base ⇒ reintenta, no queda en duda', r.reason === 'exception' && !a.amb && a.charge.rows.length === 0);
  r = await one((x) => { const c = x.tx.create; let n = 0; x.tx.create = async (d) => { if (!n++) throw new Error('base'); return c(d); }; });
  t('E1/H4: entró y falló el historial ⇒ se anota en el segundo intento, con aviso', r.ok && a.paid.length === 1 && a.tx.rows.length === 1 && a.m('m1').transactionId === a.tx.rows[0].id && /se ACREDITÓ/.test(a.notes.join()) && a.tg.length === 1, [r, a.notes]);

  // ── sincronización ──
  [a, b] = pair('block'); await a.load(mk('m1'), null); await a.F._sharedSyncTick(); b.mov.rows.push(mk('m1'), mk('m9', { coelsaCode: 'AAAAAAAAAAAAAAAAAAAAA9', matchStatus: 'needs_review', chargeError: 'AMBIGUO: verificar en JUGAYGANA' }));
  await a.ledger.markCharged('a.com', ['m:hgcash:m9'], {}); await b.F._sharedSyncTick();
  t('lo pendiente que ya cargó otra app sale de la bandeja', b.m('m1').matchStatus === 'duplicate' && /ya cargada en a\.com/.test(b.m('m1').chargeError));
  t('una carga propia en duda NO se cierra sola', b.m('m9').matchStatus === 'needs_review' && b.m('m9').sharedTakenBy === 'a.com');
  t('la base común no guarda nombres en claro', !/JUAN PEREZ/i.test(JSON.stringify(shared.cs.transfers.rows.concat(shared.cs.people.rows))));
  a.comp.rows.push({ id: 'x' }); await a.F._sharedReceiptCheck({ imageHash: 'h1', userId: 'u1', username: 'juan1' }); await b.F._sharedReceiptCheck({ imageHash: 'h1', userId: 'u2', username: 'otro2' });
  t('el mismo comprobante en otra app ⇒ aviso', /MISMO comprobante.*a\.com/.test(b.notes.join()));

  // ── carga manual ──
  const D = 'POST /api/admin/deposit';
  [a, b] = pair('block'); await a.load(mk('m1'), null); await a.F._sharedSyncTick(); b.comp.rows.push({ ...comp, coelsaCode: 'XJ8G7V957G41YMXDNEMPYR' });
  r = await b.call(D, { userId: 'u1', amount: 5000 }); t('manual sin transferencia: el COELSA del comprobante ya está en otra app ⇒ 409, se puede forzar', r.code === 409 && r.j.canForce === true && b.paid.length === 0, r);
  r = await b.call(D, { userId: 'u1', amount: 5000, sharedForce: true }); t('…forzada ⇒ carga', b.paid.length === 1, r);
  b.paid.length = 0; b.mov.rows.push(mk('m1')); r = await b.call(D, { userId: 'u1', amount: 5000, movementId: 'm1', sharedForce: true });
  t('manual eligiendo la transferencia que ya cargó otra app ⇒ nunca, ni forzando', r.code === 409 && r.j.canForce === false && b.paid.length === 0 && b.m('m1').matchStatus === 'duplicate', r);
  [a] = pair('block'); sharedDown = true; a.mov.rows.push(mk('m1')); r = await a.call(D, { userId: 'u1', amount: 5000, movementId: 'm1' }); t('manual con la base caída ⇒ carga con advertencia', a.paid.length === 1 && /SIN poder consultar/.test(a.notes.join()), r);
  [a, b] = pair('block'); a.plat = async () => ({ success: false, error: 'no' }); a.mov.rows.push(mk('m1')); await a.call(D, { userId: 'u1', amount: 5000, movementId: 'm1' }); await tick(); t('manual rechazada ⇒ se suelta', shared.cs.transfers.rows.length === 0 && a.m('m1').matchStatus === 'pending');

  // ── #252 ──
  const old = (id, o) => mk(id, Object.assign({ matchStatus: 'auto_charged', chargeSource: 'auto', matchedUserId: 'u1', matchedUsername: 'juan1', coelsaCode: null, sharedSync: 'ok', chargedAt: new Date(Date.now() - 5 * 86400000), createdAt: new Date(Date.now() - 5 * 86400000), fromCUIT: A }, o));
  const N = mk('n1', { fromCUIT: A });
  const K = async (rows, nuevo, cfg, prep) => { const [x, y] = pair('block'); x.mov.rows.push(...rows, { ...(nuevo || N) }); x.cfg.knownSender = cfg || { mode: 'auto', maxAmount: 50000 }; x.cfg.sharedledgerpeople = { done: true }; y.cfg.sharedledgerpeople = { done: true }; await x.F._sharedSyncTick(); await y.F._sharedSyncTick(); if (prep) await prep(x, y); await x.F._knownTick(); x.n = x.m((nuevo || N).movementId); x.y = y; return x; };
  let w = await K([old('o1')]);
  t('cliente conocido por CUIT ⇒ se carga sola una vez', w.paid.length === 1 && w.paid[0][0] === 'juan1' && w.n.matchStatus === 'auto_charged' && w.n.chargeSource === 'auto_known', [w.n, w.notes]);
  t('…no enseña DNI y la nota lo dice', !w.learned && /SIN COMPROBANTE \(cliente conocido: mismo CUIT/.test(w.notes.join()));
  await w.F._knownTick(); t('…y no se repite', w.paid.length === 1);
  w.comp.rows.push({ ...comp, id: 'tarde' }); r = await w.F._knownLateReceipt(w.comp.rows[0], w.hg);
  t('el comprobante que llega después se ata, no se vuelve a cargar', r === true && w.comp.rows[0].autoCharged === true && w.n.matchStatus === 'auto_charged');
  w = await K([old('o1')]); w.comp.rows.push({ ...comp, id: 'ajeno', userId: 'u2', username: 'otro2' }); await w.F._knownLateReceipt(w.comp.rows[0], w.hg);
  t('el comprobante lo manda OTRO cliente ⇒ alerta', /ya se le cargó SOLA a @juan1/.test(w.notes.join()) && w.tg.length === 1);
  w = await K([old('o1')], null, {}); t('MODO AVISO (de fábrica): no carga, solo anota a quién', w.paid.length === 0 && w.n.matchStatus === 'pending' && w.n.noReceipt.userId === 'u1' && /MODO AVISO/.test(w.notes.join()));
  Object.assign(w.m('n1'), { matchStatus: 'manual_charged', matchedUserId: 'u1' }); let s = await w.F._knownStats(); w.m('n1').matchedUserId = 'u2'; const s2 = await w.F._knownStats();
  t('estadística: acierto / error según a quién se le cargó', s.bien === 1 && s.mal === 0 && s2.mal === 1);
  const no = async (n, rows, nuevo, cfg, prep) => { const z = await K(rows, nuevo, cfg, prep); t('NO carga: ' + n, z.paid.length === 0 && z.n.matchStatus === 'pending', [z.n.noReceipt, z.paid]); return z; };
  await no('titular desconocido', []);
  await no('el titular cargó en dos usuarios', [old('o1'), old('o2', { matchedUserId: 'u2' })]);
  await no('el vínculo se hizo a mano', [old('o1', { matchStatus: 'manual_charged', chargeSource: 'assigned' })]);
  await no('el único antecedente fue otra carga sin comprobante', [old('o1', { chargeSource: 'auto_known' })]);
  await no('CUIT de empresa y una sola carga', [old('o1', { fromCUIT: '30712345678' })], mk('n1', { fromCUIT: '30712345678' }));
  await no('mismo CUIT, otro nombre', [old('o1', { fromName: 'MARIA LOPEZ', fromKey: 'MARIA LOPEZ' })]);
  const nm = { fromCUIT: null }; await no('solo por nombre, sin permitirlo', [old('o1', nm), old('o2', nm)], mk('n1'));
  w = await K([old('o1', nm), old('o2', nm)], mk('n1'), { mode: 'auto', maxAmount: 50000, allowName: true }); t('solo por nombre, permitido y con 2 cargas ⇒ carga', w.paid.length === 1);
  await no('solo por nombre con 1 carga', [old('o1', nm)], mk('n1'), { mode: 'auto', maxAmount: 50000, allowName: true });
  await no('supera el tope', [old('o1')], mk('n1', { fromCUIT: A, amount: 60000 }));
  await no('antecedente de más de 6 meses', [old('o1', { chargedAt: new Date(Date.now() - 200 * 86400000) })]);
  await no('usuario bloqueado', [old('o1')], null, null, (x) => { x.user.rows[0].isBlocked = true; });
  await no('ya hay un comprobante que coincide', [old('o1')], null, null, (x) => { x.comp.rows.push({ ...comp }); });
  await no('carga a mano reciente del mismo monto', [old('o1')], null, null, (x) => { x.tx.rows.push({ id: 't', userId: 'u1', type: 'deposit', amount: 5000, timestamp: new Date(), metadata: {} }); });
  await no('esa persona también carga en otra app', [old('o1')], null, null, async (x, y) => { y.mov.rows.push(old('y1', { sharedSync: null, chargedAt: new Date() })); await y.F._sharedSyncTick(); });
  await no('el registro compartido solo avisa', [old('o1')], null, null, (x) => { x.cfg.sharedLedger = { mode: 'warn' }; });
  await no('la base común no contesta', [old('o1')], null, null, () => { sharedDown = true; }); sharedDown = false;
  await no('ninguna otra app conectada', [old('o1')], null, null, () => { shared.cs.apps.rows.splice(0, 9, ...shared.cs.apps.rows.filter((x) => x._id === 'a.com')); });
  await no('otra app todavía leyendo su historial', [old('o1')], null, null, () => { shared.cs.apps.rows.find((x) => x._id === 'b.com').ready = false; });
  await no('cuenta pausada', [old('o1')], null, null, (x) => { x.autoOff = 'pausada'; });
  await no('llegó hace segundos (espera el comprobante)', [old('o1')], mk('n1', { fromCUIT: A, createdAt: new Date() }));
  await no('función apagada', [old('o1')], null, null, (x) => { x.flags.knownSender = false; });
  w = await no('el banco todavía no la acreditó', [old('o1')], mk('n1', { fromCUIT: A, status: 'pending' })); w.n.status = 'done'; await w.F._knownTick(); t('…y al acreditarse, carga', w.paid.length === 1);
  w = await K([old('o1')], null, { mode: 'auto', maxAmount: 50000, soleApp: true }, (x) => { x.flags.sharedLedger = false; }); t('"ninguna otra app usa estas cuentas" ⇒ no exige el registro', w.paid.length === 1);

  // ── auditoría 2026-12-16 ──
  const CBU = '0000003100012345678901';
  await no('A1: recaudadora con CUIT de empresa y el mismo CBU', [old('o1', { fromCUIT: '30712345678', fromCBU: CBU })], mk('n1', { fromCUIT: '30712345678', fromCBU: CBU }));
  const co = { fromCUIT: null, fromCBU: CBU, fromName: 'COBROS DIGITALES S.A.', fromKey: 'COBROS DIGITALES S A' }; await no('A1: empresa sin CUIT informado', [old('o1', co)], mk('n1', co));
  w = await K([old('o1', { fromCUIT: null, fromCBU: CBU })], mk('n1', { fromCUIT: A, fromCBU: CBU })); t('…una persona (con CUIT) por su CBU sí', w.paid.length === 1);
  const lemon = { fromCUIT: null, fromCBU: CBU, fromName: 'LEMON CASH', fromKey: 'LEMON CASH' }; await no('N1: billetera sin CUIT y fuera de la lista', [old('o1', lemon), old('o2', lemon)], mk('n1', lemon));
  await no('N1: el antecedente es de una empresa y el aviso vino sin CUIT', [old('o1', { ...lemon, fromCUIT: '30712345678' }), old('o2', lemon)], mk('n1', lemon), { mode: 'auto', maxAmount: 50000, allowName: true });
  const rosa = { fromName: 'ROSA MERCADO', fromKey: 'ROSA MERCADO' }; w = await K([old('o1', rosa)], mk('n1', { ...rosa, fromCUIT: A })); t('N7: un apellido como MERCADO no es una empresa', w.paid.length === 1);
  await no('N2: carga a mano hace 3,5 h y el banco avisa 4 h tarde', [old('o1')], mk('n1', { fromCUIT: A, date: new Date(Date.now() - 4 * 3600000) }), null, (x) => { x.tx.rows.push({ id: 't', userId: 'u1', type: 'deposit', amount: 5000, timestamp: new Date(Date.now() - 3.5 * 3600000), metadata: {} }); });
  w = await K([old('o1')], null, null, (x) => { const f = x.F, g = x.mov.findOneAndUpdate; x.mov.findOneAndUpdate = (...z) => { Object.assign(x.user.rows[0], { manualChargeAt: new Date(), manualChargeAmount: 5000 }); return g(...z); }; });
  t('N6: el cajero arranca justo después de la decisión ⇒ no se carga sola', w.paid.length === 0 && w.n.matchStatus === 'pending' && w.charge.rows.length === 0, w.n);
  await no('A2: el cajero ya la había asignado a otro usuario', [old('o1')], mk('n1', { fromCUIT: A, matchedUserId: 'u2' }));
  await no('A3: el banco la avisó 3 días tarde', [old('o1')], mk('n1', { fromCUIT: A, date: new Date(Date.now() - 3 * 86400000) }));
  w = await K([old('o1')], mk('n1', { fromCUIT: A, date: new Date(Date.now() - 3 * 3600000) })); t('…la fecha corrida 3 h de hgcash no la frena', w.paid.length === 1);
  w = await K([old('o1')]); await w.F._knownLateReceipt({ ...comp, id: 'aj', userId: 'u2', username: 'otro2' }, w.hg); w.mov.rows.push(mk('n2', { fromCUIT: A, amount: 7000, coelsaCode: null })); await w.F._knownTick();
  t('A4: con una carga sola en duda, ese titular no se carga más solo', w.paid.length === 1 && /en duda/.test(w.m('n2').noReceipt.why), w.m('n2').noReceipt);
  await no('A5: la otra app no da señales', [old('o1')], null, null, () => { shared.cs.apps.rows.find((x) => x._id === 'b.com').at = new Date(Date.now() - 3600000); });
  await no('A5: la otra app solo avisa', [old('o1')], null, null, () => { shared.cs.apps.rows.find((x) => x._id === 'b.com').mode = 'warn'; });
  await no('M7: mismo nombre con otro CUIT', [old('o1', { fromCUIT: '27222222229' }), old('o2', { fromCUIT: '27222222229' })], null, { mode: 'auto', maxAmount: 50000, allowName: true });
  await no('M8: un cajero la está cargando a mano', [old('o1')], null, null, (x) => { Object.assign(x.user.rows[0], { manualChargeAt: new Date(), manualChargeAmount: 5000 }); });
  await no('M9: el comprobante lo mandaron en otra app', [old('o1')], null, null, async (x, y) => { await y.F._sharedReceiptCheck({ coelsaCode: N.coelsaCode, userId: 'u2', username: 'otro2' }); });
  w = await K([old('o1')]); r = await w.F._knownLateReceipt({ ...comp, id: 'c9', coelsaCode: 'ZZZZZZZZZZZZZZZZZZZZZ1' }, w.hg); t('B4: comprobante con otro COELSA ⇒ no se ata, se avisa', r === false && !w.n.matchedComprobanteId && /otro código/.test(w.notes.join()));
  // ── #252b modo "esperar el comprobante" ──
  const RC = { mode: 'receipt', maxAmount: 50000 };
  const foto = (o) => Object.assign({ id: 'f' + Math.random(), userId: 'u1', username: 'juan1', messageId: 'msg1', createdAt: new Date(), knownUsedFor: null }, o);
  const ilegible = (o) => foto(Object.assign({ isComprobante: false, status: 'not_comprobante', looksReceipt: true }, o));
  w = await K([old('o1')], null, RC);
  t('#252b esperar comprobante: la transferencia reconocida NO se carga sola; queda esperando con una nota', w.paid.length === 0 && w.n.matchStatus === 'pending' && w.n.noReceipt.mode === 'espera' && /apenas mande el comprobante/.test(w.notes.join()), [w.n, w.notes]);
  await w.F._knownTick(); t('#252b …y sigue esperando en los ciclos siguientes', w.paid.length === 0 && w.n.noReceipt.mode === 'espera');
  w.comp.rows.push(foto({ isComprobante: false, status: 'not_comprobante', looksReceipt: false, messageId: 'selfie' })); await w.F._knownOnReceipt('u1', 'juan1', 'selfie');
  t('#252b una foto cualquiera (no parece un comprobante) NO la carga', w.paid.length === 0);
  w.comp.rows.push(ilegible({ userId: 'u2', username: 'otro2', messageId: 'ajena' })); await w.F._knownOnReceipt('u2', 'otro2', 'ajena');
  t('#252b la foto de OTRO cliente no la carga', w.paid.length === 0);
  w.comp.rows.push(ilegible({ messageId: 'mal' })); await w.F._knownOnReceipt('u1', 'juan1', 'mal');
  t('#252b manda un comprobante que no se puede leer ⇒ se le carga (una vez), como cliente conocido', w.paid.length === 1 && w.paid[0][0] === 'juan1' && w.n.matchStatus === 'auto_charged' && w.n.chargeSource === 'auto_known' && w.n.noReceipt.via === 'comprobante' && /mandó un comprobante que no se pudo leer/.test(w.notes.join()), [w.n, w.notes]);
  await w.F._knownOnReceipt('u1', 'juan1', 'mal'); await w.F._knownTick(); t('#252b …y la misma foto no carga dos veces', w.paid.length === 1);
  w = await K([old('o1')], null, RC); w.comp.rows.push(foto({ isComprobante: true, status: 'duplicate', duplicateOfUserId: 'u1', amount: 9999, originHolder: 'Juan Perez', messageId: 'viejo' })); await w.F._knownOnReceipt('u1', 'juan1', 'viejo');
  t('#252b manda un comprobante VIEJO suyo (repetido) ⇒ se le carga la transferencia nueva', w.paid.length === 1 && w.n.matchStatus === 'auto_charged');
  w = await K([old('o1')], null, RC); w.comp.rows.push(foto({ isComprobante: true, status: 'duplicate', duplicateOfUserId: 'u2', messageId: 'deotro' })); await w.F._knownOnReceipt('u1', 'juan1', 'deotro');
  t('#252b un comprobante repetido que era de OTRO cliente no dispara nada', w.paid.length === 0);
  w = await K([old('o1')], null, RC); w.comp.rows.push(foto({ isComprobante: true, status: 'unique', bankMatchStatus: 'none', amount: 123, originHolder: 'Otro Nombre', messageId: 'malleido' })); await w.F._knownOnReceipt('u1', 'juan1', 'malleido');
  t('#252b un comprobante mal leído (monto / nombre que no coinciden) ⇒ se le carga igual', w.paid.length === 1);
  w = await K([old('o1')], null, RC, (x) => { x.comp.rows.push(ilegible({ messageId: 'antes', createdAt: new Date(Date.now() - 3 * 60000) })); });
  t('#252b mandó la foto ANTES de que entrara la transferencia ⇒ se carga en el primer ciclo', w.paid.length === 1 && w.n.matchStatus === 'auto_charged', [w.n]);
  w = await K([old('o1')], null, RC, (x) => { x.comp.rows.push(ilegible({ messageId: 'ayer', createdAt: new Date(Date.now() - 5 * 3600000) })); });
  t('#252b una foto de hace horas no sirve', w.paid.length === 0 && w.n.noReceipt.mode === 'espera');
  w = await K([old('o1')], null, RC); w.mov.rows.push(mk('n2', { fromCUIT: A, amount: 7000, coelsaCode: null })); await w.F._knownTick();
  w.comp.rows.push(ilegible({ messageId: 'una' })); await w.F._knownOnReceipt('u1', 'juan1', 'una');
  t('#252b dos transferencias esperando y UNA foto ⇒ carga una sola (la más vieja)', w.paid.length === 1 && w.m('n1').matchStatus === 'auto_charged' && w.m('n2').matchStatus === 'pending', [w.m('n1'), w.m('n2')]);
  w = await K([old('o1')], null, RC); w.flags.knownSender = false; w.comp.rows.push(ilegible({ messageId: 'off' })); await w.F._knownOnReceipt('u1', 'juan1', 'off');
  t('#252b con la función apagada la foto no carga nada', w.paid.length === 0);
  w = await K([old('o1')], null, RC); w.cfg.knownSender = { mode: 'shadow', maxAmount: 50000 }; w.comp.rows.push(ilegible({ messageId: 'sh' })); await w.F._knownOnReceipt('u1', 'juan1', 'sh');
  t('#252b si se volvió a modo aviso, la foto no carga nada', w.paid.length === 0);
  w = await K([old('o1')], null, RC); Object.assign(w.user.rows[0], { manualChargeAt: new Date(), manualChargeAmount: 5000 }); w.comp.rows.push(ilegible({ messageId: 'caj' })); await w.F._knownOnReceipt('u1', 'juan1', 'caj');
  t('#252b al llegar la foto se revisa todo de nuevo: si un cajero la está cargando a mano, no carga', w.paid.length === 0 && w.n.matchStatus === 'pending', [w.n]);
  w = await K([old('o1')], null, RC); w.plat = async () => ({ success: false, error: 'no' }); w.comp.rows.push(ilegible({ messageId: 'falla' })); await w.F._knownOnReceipt('u1', 'juan1', 'falla');
  const f1 = w.paid.length === 0 && w.n.matchStatus === 'pending';
  w.plat = async () => ({ success: true, data: {} }); await w.F._knownTick(); await w.F._knownTick(); r = await w.F._hgManualCandidate('u1', 5000);
  t('#252e si la plataforma RECHAZA la carga, NO se reintenta sola (al cajero se le pide carga manual): queda en la bandeja y esa carga manual la encuentra', f1 && w.paid.length === 0 && w.n.matchStatus === 'pending' && !!r && JSON.stringify(r).includes('"n1"'), [f1, w.n, r]);
  // auditoría del #252b
  w = await K([old('o1')], null, RC); w.comp.rows.push(ilegible({ messageId: 'a1' })); const dec = w.env._bankCfgForMovement; let boom = true; w.env._bankCfgForMovement = async (...x) => { if (boom) { boom = false; throw new Error('base caída'); } return dec(...x); };
  await w.F._knownOnReceipt('u1', 'juan1', 'a1').catch(() => {});
  const colg = w.n.noReceipt.mode;
  await w.F._knownTick();
  t('auditoría: si algo falla al evaluar la foto, la transferencia NO queda colgada: vuelve a esperar y el ciclo siguiente la carga', colg === 'espera' && w.paid.length === 1 && w.n.matchStatus === 'auto_charged', [colg, w.n]);
  w = await K([old('o1')], null, RC); Object.assign(w.n.noReceipt, { mode: 'evaluando', at: new Date(Date.now() - 10 * 60000) }); w.comp.rows.push(ilegible({ messageId: 'a2' })); await w.F._knownTick();
  t('auditoría: una "evaluando" colgada hace más de 5 min (cayó la instancia) se retoma sola', w.paid.length === 1, [w.n]);
  w = await K([old('o1')], null, RC); w.comp.rows.push(foto({ isComprobante: true, status: 'unique', bankMatchStatus: 'pending', amount: 5000, originHolder: 'Juan Perez', messageId: 'a3' })); await w.F._knownOnReceipt('u1', 'juan1', 'a3'); await w.F._knownTick();
  t('auditoría: un comprobante que el camino normal ya está reintentando (pending) NO lo dispara de nuevo como "conocido"', w.paid.length === 0 && w.n.noReceipt.mode === 'espera');
  w = await K([old('o1')], null, RC, (x) => { x.comp.rows.push(ilegible({ messageId: 'a4', createdAt: new Date(Date.now() - 8 * 60000) })); x.tx.rows.push({ id: 't9', userId: 'u1', type: 'deposit', amount: 3000, timestamp: new Date(Date.now() - 5 * 60000) }); });
  t('auditoría: una foto ANTERIOR a su última carga acreditada no dispara sola la transferencia nueva', w.paid.length === 0 && w.n.noReceipt.mode === 'espera', [w.n]);
  w = await K([old('o1')], null, RC); w.comp.rows.push({ id: 'orig', userId: 'u1', isComprobante: true, status: 'unique', bankMatchStatus: 'other_cbu', createdAt: new Date(Date.now() - 3600000) }, foto({ isComprobante: true, status: 'duplicate', duplicateOfUserId: 'u1', duplicateOfComprobanteId: 'orig', messageId: 'a5' })); await w.F._knownOnReceipt('u1', 'juan1', 'a5');
  t('auditoría: reenviar un comprobante que iba a OTRA cuenta no dispara nada', w.paid.length === 0);
  w = await K([old('o1')], null, RC); w.mov.rows.push(mk('n2', { fromCUIT: A, amount: 7000, coelsaCode: null })); await w.F._knownTick();
  w.comp.rows.push(ilegible({ messageId: 'a6' })); await w.F._knownOnReceipt('u1', 'juan1', 'a6'); await w.F._knownTick(); await w.F._knownTick();
  t('auditoría: una foto = UNA transferencia, también después de varios ciclos', w.paid.length === 1 && w.m('n2').matchStatus === 'pending', [w.m('n2')]);
  w = await K([old('o1')], null, RC); w.comp.rows.push(ilegible({ messageId: 'a7' }));
  w.plat = async () => { const e = new Error('timeout'); throw e; }; await w.F._knownOnReceipt('u1', 'juan1', 'a7').catch(() => {}); const st7 = w.n.matchStatus; w.plat = async () => ({ success: true, data: {} }); await w.F._knownTick(); await w.F._knownTick();
  t('auditoría: un resultado DUDOSO de la plataforma (excepción después de enviar) no se reintenta solo (queda para revisión)', st7 !== 'pending' && w.paid.length === 0, [st7, w.n]);
  // segunda auditoría (#252c → #252d)
  w = await K([old('o1')], null, RC); w.mov.rows.push(mk('n2', { fromCUIT: A, amount: 7000, coelsaCode: null })); await w.F._knownTick();
  w.plat = async () => ({ success: false, ambiguous: true, error: 'sin respuesta' }); w.comp.rows.push(ilegible({ messageId: 'd1' })); await w.F._knownOnReceipt('u1', 'juan1', 'd1').catch(() => {});
  const d1 = [w.n.matchStatus, w.m('n2').matchStatus]; w.plat = async () => ({ success: true, data: {} }); await w.F._knownTick(); await w.F._knownTick();
  t('#252d una carga DUDOSA deja la foto gastada: no dispara la OTRA transferencia que esperaba', d1.filter((x) => x === 'pending').length === 1 && w.paid.length === 0 && [w.n.matchStatus, w.m('n2').matchStatus].filter((x) => x === 'pending').length === 1, [d1, w.n.matchStatus, w.m('n2').matchStatus]);
  w = await K([old('o1')], null, RC, (x) => { x.comp.rows.push(ilegible({ messageId: 'd2', createdAt: new Date(Date.now() - 8 * 60000) })); x.tx.rows.push({ id: 't8', userId: 'u1', type: 'deposit', amount: 3000, metadata: { source: 'payout_refund' }, timestamp: new Date(Date.now() - 5 * 60000) }); });
  t('#252d una DEVOLUCIÓN de retiro posterior a la foto no la invalida (no es una carga)', w.paid.length === 1, [w.n]);
  w = await K([old('o1')], null, RC); w.comp.rows.push(Object.assign(ilegible({ messageId: 'd3' }), { knownUsedFor: 'n1' })); await w.F._knownTick();
  t('#252d una foto que ESTA transferencia ya había tomado (cayó la instancia a mitad) se retoma', w.paid.length === 1 && w.n.matchStatus === 'auto_charged', [w.n]);
  w = await K([old('o1')], null, RC); r = await w.F._hgManualCandidate('u1', 5000); const r2 = await w.F._hgManualCandidate('u1', 6000);
  w.flags.knownSender = false; const r3 = await w.F._hgManualCandidate('u1', 5000);
  t('#252d la carga MANUAL del mismo monto encuentra la transferencia que esperaba el comprobante (otro monto no; con la función apagada tampoco)', !!r && JSON.stringify(r).includes('"n1"') && !(r2 && JSON.stringify(r2).includes('"n1"')) && !(r3 && JSON.stringify(r3).includes('"n1"')), [r, r2, r3]);
  w = await K([old('o1')], null, RC); Object.assign(w.n, { createdAt: new Date(Date.now() - 30 * 3600 * 1000) }); r = await w.F._hgManualCandidate('u1', 5000);
  t('#252d …y una que espera hace más de un día ya no es candidata de una carga manual', !(r && JSON.stringify(r).includes('"n1"')), r);
  w = await K([old('o1')], mk('n1', { fromCUIT: A, amount: 90000 }), RC); t('#252b supera el tope ⇒ ni espera ni carga: aviso', w.paid.length === 0 && w.n.noReceipt.mode === 'aviso');
  r = await w.call('POST /api/admin/known-sender', { mode: 'receipt', maxAmount: 50000 }); t('#252b el modo nuevo se puede guardar', r.code === 200 && r.j.config.mode === 'receipt', r);

  // M3: la base contesta después de agotada la espera
  [a, b] = pair('block'); shared.collection('transfers'); const col = shared.cs.transfers, ins = col.insertOne; col.insertOne = async (d) => { await new Promise((z) => setTimeout(z, 3300)); return ins(d); };
  r = await a.ledger.claim('a.com', ['c:L1', 'm:L1'], {}); col.insertOne = ins; await new Promise((z) => setTimeout(z, 600)); t('M3: un reclamo que se inserta tarde no queda colgado', r.unavailable && col.rows.length === 0, col.rows);
  const t0 = Date.now(); r = await a.ledger.claim('a.com', ['c:L2'], {}); t('N5: tras una espera agotada hay pausa: la carga siguiente no demora', r.unavailable && Date.now() - t0 < 200);
  [a, b] = pair('block'); shared.collection('people').bulkWrite = () => new Promise(() => {}); a.ledger.touchPeople('a.com', ['h']); shared.collection('events').insertOne = () => new Promise(() => {}); await a.ledger.event('a.com', 'x', {}); r = await a.ledger.claim('a.com', ['c:H5'], {});
  t('H5: una tarea de fondo lenta no frena las cargas', r.ok === true, r);
  [a, b] = pair('block'); for (let z = 0; z < 450; z++) a.mov.rows.push(mk('h' + z, { matchStatus: 'auto_charged', sharedSync: 'ok', fromName: 'PERSONA NUMERO ' + z, createdAt: new Date(Date.now() - 90 * 86400000 + z) })); await a.F._sharedSyncTick();
  t('H5: el historial se lee entero, de a tandas', a.cfg.sharedledgerpeople.done === true && shared.cs.people.rows.length === 450, shared.cs.people.rows.length);
  [a, b] = pair('block'); a.plat = async () => ({ success: false, error: 'no' }); shared.collection('transfers'); const del = shared.cs.transfers.deleteMany; shared.cs.transfers.deleteMany = async (q) => { await new Promise((z) => setTimeout(z, 200)); return del(q); };
  a.mov.rows.push(mk('m1')); await a.call(D, { userId: 'u1', amount: 5000, movementId: 'm1' }); a.plat = async () => ({ success: true, data: {} }); await a.call(D, { userId: 'u1', amount: 5000, movementId: 'm1' }); await new Promise((z) => setTimeout(z, 300)); r = await b.load(mk('m1'), null);
  t('N3: reintento inmediato con la base lenta ⇒ sigue registrada y la otra app no carga', a.paid.length === 1 && b.paid.length === 0 && r.reason === 'shared_taken', [a.paid, b.paid]);
  [a, b] = pair('block'); await a.ledger.claim('a.com', ['c:AMB'], {}); r = await a.ledger.claim('a.com', ['c:AMB'], {}); await a.ledger.release('a.com', ['c:AMB'], r.token);
  t('M4: un segundo intento no suelta el reclamo de una carga dudosa', r.ok && shared.cs.transfers.rows.length === 1);
  [a, b] = pair('block'); await a.ledger.claim('a.com', a.ledger.transferKeys(mk('m1')), {}); b.mov.rows.push(mk('m1', { matchedUserId: 'u1' }));
  r = await b.call(D, { userId: 'u1', amount: 5000 }); const r5 = await b.call(D, { userId: 'u1', amount: 5000, sharedForce: true });
  t('M5: forzada ⇒ carga pero NO consume la transferencia que tiene la otra app', r.code === 409 && r.j.canForce && b.paid.length === 1 && b.m('m1').matchStatus === 'pending', [r, r5, b.m('m1')]);
  t('B8: queda a la vista para poder soltarla', /^tomada \(sin terminar\)/.test(b.m('m1').chargeError));
  [a, b] = pair(); await a.ledger.claim('a.com', a.ledger.transferKeys(mk('m1')), {}); await b.load(mk('m1'), null); await b.F._sharedSyncTick();
  t('M6: la carga hecha queda a nombre de quien la cargó, con alerta', shared.cs.transfers.rows.every((x) => x.app === 'b.com' && x.state === 'charged') && b.m('m1').sharedSync === 'conflict' && b.tg.length === 1);
  [a, b] = pair('block'); await a.F._sharedClaim(mk('x1'), a.user.rows[0], 'x'); a.cfgDown = true; b.F._sharedSyncTick && await b.ledger.markCharged('b.com', ['m:hgcash:x2'], {}); r = await a.F._sharedClaim(mk('x2', { coelsaCode: null }), a.user.rows[0], 'x');
  t('B5: si falla la lectura del modo, "frenar" no baja a "aviso"', r.go === false && r.mode === 'block');
  a.cfgDown = false; a.cfg.sharedledgerpeople = { done: true }; await a.onFlags({ changed: ['sharedLedger'], after: { sharedLedger: true } }); t('B2: al volver a prenderla relee el historial', !a.cfg.sharedledgerpeople.done);
  shared.collection('apps').rows.push({ _id: 'vieja.com', at: new Date(0) }, { _id: 'viva.com', at: new Date() }); t('solo se saca una app sin señal', (await a.ledger.removeApp('viva.com')).removed === 0 && (await a.ledger.removeApp('vieja.com')).removed === 1);

  // ── #251d (auditoría de las réplicas) ──
  const two = (over) => [mk('m1', { matchedUserId: 'u1', coelsaCode: 'A'.repeat(20) + '1', createdAt: new Date() }), mk('m2', { matchedUserId: 'u1', coelsaCode: 'A'.repeat(20) + '2', createdAt: new Date(Date.now() - 60000), ...over })];
  [a, b] = pair('block'); await a.ledger.claim('a.com', a.ledger.transferKeys(two()[0]), {}); b.mov.rows.push(...two()); await b.call(D, { userId: 'u1', amount: 5000, sharedForce: true }); await tick();
  t('#251d forzada con otra transferencia igual LIBRE ⇒ usa la segunda y la reclama', b.paid.length === 1 && b.m('m1').matchStatus === 'pending' && b.m('m2').matchStatus === 'manual_charged' && shared.cs.transfers.rows.filter((x) => x.app === 'b.com').length === 2, [b.mov.rows, shared.cs.transfers.rows]);
  [a, b] = pair('block'); for (const m of two()) await a.ledger.markCharged('a.com', a.ledger.transferKeys(m), {}); b.mov.rows.push(...two()); await b.call(D, { userId: 'u1', amount: 5000, sharedForce: true }); await tick();
  t('#251d forzada con las DOS en otra app ⇒ no consume ninguna y deja nota de las dos', b.paid.length === 1 && ['m1', 'm2'].every((x) => b.m(x).matchStatus === 'duplicate') && b.notes.filter((n) => /YA SE CARGÓ/.test(n)).length === 2, b.mov.rows);
  const cz = 'XJ8G7V957G41YMXDNEMPYR';
  [a, b] = pair('block'); a.comp.rows.push({ ...comp, coelsaCode: cz }); const ra = await a.call(D, { userId: 'u1', amount: 5000 }); t('la carga a mano termina bien hasta el final (200)', ra.code === 200, ra); await tick(); r = await b.load(mk('m1'), null);
  t('#251d a mano ANTES del aviso del banco ⇒ la otra app ya no la carga', a.paid.length === 1 && b.paid.length === 0 && r.reason === 'shared_taken', [a.notes, r]);
  r = await a.load(mk('m1'), null); t('#251d …y en la misma app el registro no la frena (deciden sus candados)', r.reason !== 'shared_taken', r);
  [a, b] = pair('block'); a.comp.rows.push({ ...comp, coelsaCode: cz }); await a.call(D, { userId: 'u1', amount: 5000, sharedForce: true }); await tick();
  t('#251d forzada ("es otra") ⇒ no anota la del comprobante', a.paid.length === 1 && !((shared.cs.transfers || {}).rows || []).length);
  [a, b] = pair('block'); a.comp.rows.push({ ...comp, coelsaCode: cz }, { ...comp, id: 'c2', coelsaCode: 'B' + cz.slice(1) }); await a.call(D, { userId: 'u1', amount: 5000 }); await tick();
  t('#251d con dos comprobantes iguales no adivina', a.paid.length === 1 && !((shared.cs.transfers || {}).rows || []).length);
  [a, b] = pair('block'); a.mov.rows.push(mk('m1', { matchedUserId: 'u1', matchStatus: 'shadow_matched', createdAt: new Date() })); await a.call(D, { userId: 'u1', amount: 5000 }); await tick(); r = await b.load(mk('m1'), null);
  t('#251d banco en sombra: la carga a mano queda registrada', a.m('m1').matchStatus === 'manual_charged' && r.reason === 'shared_taken' && b.paid.length === 0, a.mov.rows);
  [a, b] = pair('block'); a.flags.sharedLedger = false; a.mov.rows.push(mk('m1', { matchedUserId: 'u1', matchStatus: 'shadow_matched', createdAt: new Date() })); await a.call(D, { userId: 'u1', amount: 5000 }); await tick();
  t('#251d …con el registro apagado, como siempre (no la toca)', a.paid.length === 1 && a.m('m1').matchStatus === 'shadow_matched');
  [a, b] = pair('block'); for (let z = 0; z < 250; z++) a.mov.rows.push(mk('v' + z, { coelsaCode: null, matchStatus: 'auto_charged', createdAt: new Date(Date.now() - 7200000), chargedAt: new Date(Date.now() - 7200000) })); a.mov.rows.push(mk('nueva', { coelsaCode: null, matchStatus: 'auto_charged', createdAt: new Date(), chargedAt: new Date() })); await a.F._sharedSyncTick();
  t('#251d con atraso se anota primero lo más nuevo', a.m('nueva').sharedSync === 'ok');

  // ── #251e ──
  const REL = 'POST /api/admin/shared-ledger/release', AMB = 'AMBIGUO: verificar en jugaygana.io si la carga entró', dud = (w) => w.notes.filter((n) => /POSIBLE CARGA DOBLE.*EN DUDA/.test(n)).length;
  [a, b] = pair('block'); a.comp.rows.push({ ...comp, coelsaCode: cz }, { ...comp, id: 'c2', coelsaCode: cz }); await a.call(D, { userId: 'u1', amount: 5000 }); await tick();
  t('#251e el MISMO comprobante dos veces cuenta como uno y se anota', shared.cs.transfers && shared.cs.transfers.rows.length === 1 && shared.cs.transfers.rows[0].state === 'charged');
  [a, b] = pair('block'); await a.ledger.markCharged('a.com', a.ledger.transferKeys(mk('m1')), {}); b.mov.rows.push(mk('m1', { matchedUserId: 'u1', matchedUsername: 'juan1', matchStatus: 'needs_review', chargeError: AMB })); r = await b.call(D, { userId: 'u1', amount: 5000 });
  t('#251e a mano sobre una duda propia que cargó otra app ⇒ 409, en revisión, conserva la duda y alerta', r.code === 409 && b.m('m1').matchStatus === 'needs_review' && /^ya cargada en a\.com.*AMBIGUO/.test(b.m('m1').chargeError) && dud(b) === 1, [r, b.m('m1'), b.notes]);
  await b.call(D, { userId: 'u1', amount: 5000, sharedForce: true }); await tick();
  t('#251e …forzada ⇒ carga, la cierra con la duda escrita y no repite la alerta', b.paid.length === 1 && b.m('m1').matchStatus === 'duplicate' && /AMBIGUO/.test(b.m('m1').chargeError) && dud(b) === 1, b.m('m1'));
  for (const mode of ['block', null]) { [a, b] = pair(mode); await a.ledger.markCharged('a.com', a.ledger.transferKeys(mk('m1')), {}); b.mov.rows.push(mk('m1', { matchedUserId: 'u1', matchedUsername: 'juan1', matchStatus: 'needs_review', chargeError: AMB })); await b.F._sharedSyncTick(); await b.F._sharedSyncTick();
    t(`#251e el ciclo (${mode || 'warn'}) no cierra la duda propia y alerta UNA vez`, b.m('m1').matchStatus === 'needs_review' && /^ya cargada en a\.com.*AMBIGUO/.test(b.m('m1').chargeError) && dud(b) === 1, [b.m('m1'), b.notes]); }
  [a, b] = pair('block'); await a.ledger.claim('a.com', a.ledger.transferKeys(mk('m1')), {}); b.mov.rows.push(mk('m1', { matchedUserId: 'u1', matchStatus: 'needs_review', chargeError: AMB })); await b.call(D, { userId: 'u1', amount: 5000 });
  t('#251e tomada por otra app ⇒ el cartel no pisa la duda', /^tomada \(sin terminar\).*AMBIGUO/.test(b.m('m1').chargeError), b.m('m1'));
  r = await b.call(REL, { movementId: 'm1' }); t('#251e Soltar un reclamo reciente ⇒ no, y sin decir que está cargada', r.j.released === 0 && r.j.free === false && r.j.charged === false);
  shared.cs.transfers.rows.length = 0; r = await b.call(REL, { movementId: 'm1' }); t('#251e Soltar cuando ya no la tiene nadie ⇒ limpia el cartel y deja la duda', r.j.free === true && b.m('m1').chargeError === AMB, [r, b.m('m1')]);
  [a] = pair('block'); await a.ledger.claim('a.com', a.ledger.transferKeys(mk('m1')), {}); shared.cs.transfers.rows.forEach((x) => { x.at = new Date(0); }); a.mov.rows.push(mk('m1')); r = await a.call(REL, { movementId: 'm1' });
  t('#251e Soltar no borra un reclamo de esta misma app', r.j.released === 0 && shared.cs.transfers.rows.length === 2, r);

  // ── panel ──
  r = await w.call('POST /api/admin/shared-ledger', { mode: 'block' }, 'depositor'); t('solo el admin general cambia el modo', r.code === 403);
  w.flags.sharedLedger = false; r = await w.call('POST /api/admin/known-sender', { mode: 'auto', maxAmount: 50000 }); t('cargar de verdad exige el registro frenando', r.code === 400);
  [a] = pair(); sharedDown = true; r = await a.call('POST /api/admin/shared-ledger', { mode: 'block' }); t('no deja pasar a FRENAR sin conexión', r.code === 400 && !/CLAVE/.test(r.j.error)); sharedDown = false;
  { // 👥 lista de quiénes repiten comprobante (solo lectura)
    const [x, y] = pair('block'), hoy = (u, i, c) => ({ imageHash: i, userId: u, username: u, amount: c }), rep = async (z) => { const q = await z.call('GET /api/admin/shared-ledger/repeats'); return q.j || q.body || q.json; };
    let l = await rep(x); t('lista de repetidos: vacía si no hay', l && l.total === 0, l);
    await x.F._sharedReceiptCheck(hoy('ana', 'r1', 1000)); await x.F._sharedReceiptCheck(hoy('leo', 'r3', 50)); await y.F._sharedReceiptCheck(hoy('anab', 'r1', 1000)); await x.F._sharedReceiptCheck(hoy('ana', 'r2', 500)); await y.F._sharedReceiptCheck(hoy('anab', 'r2', 500)); await y.F._sharedReceiptCheck(hoy('otro', 'r9', 9));
    await new Promise((r) => setTimeout(r, 20)); l = await rep(y); const g = l.people[0];
    t('lista de repetidos: una persona, 2 cuentas, 2 veces, $1.500; quien no repitió no aparece', l.total === 1 && g.accounts.length === 2 && g.times === 2 && g.amount === 1500 && g.cases.every((c) => c.first.username === 'ana' && c.then.username === 'anab'), l);
    const [m, n] = pair('block'), cz8 = 'JMQKYZ9QGRLPG61VNV50P3', cc = (u) => ({ ...hoy(u, 'q' + u, 1000), coelsaCode: cz8, coelsaId: cz8 }), w20 = () => new Promise((r) => setTimeout(r, 20));
    await m.ledger.receipt('c.com', ['c:' + cz8], { username: 'ana' }); await Promise.all([m.F._sharedReceiptCheck(cc('anam')), m.F._sharedReceiptCheck(cc('anam'))]); await n.F._sharedReceiptCheck(cc('anan')); await w20(); l = await rep(m);
    t('lista de repetidos: el mismo comprobante en 3 apps y leído dos veces cuenta UNO, $1.000, 2 casos', l.total === 1 && l.people[0].accounts.length === 3 && l.people[0].times === 1 && l.people[0].amount === 1000 && l.people[0].cases.length === 2 && l.people[0].cases.every((c) => c.sent), l);
    for (const [via, total] of [['manual', 1], ['devolución', 0]]) { const [k, q] = pair('block'); await k.ledger.markCharged('a.com', ['c:' + cz8], { username: 'ana', via }); await q.F._sharedReceiptCheck(cc('otro')); await w20(); l = await rep(q);
      t(`lista de repetidos: allá solo está la transferencia (${via}) ⇒ ${total ? 'no dice que lo mandaron dos veces' : 'no aparece'}`, l.total === total && (!total || l.people[0].cases[0].sent === false), l); }
    x.flags ? (x.flags.sharedLedger = false) : (x.cfg.features.sharedLedger = false); t('lista de repetidos: apagado ⇒ 404', (await x.call('GET /api/admin/shared-ledger/repeats')).code === 404);
  }
  for (const [st, re] of [['charged', /YA SE CARGÓ en a\.com \(@ana\)/], ['claimed', /está tomada \(sin terminar\) en a\.com/]]) { // el comprobante llegó a la otra app ANTES de prender el registro: allá no quedó anotado, la transferencia sí
    const [x, y] = pair('block'), cz9 = 'D4RO172VPXOW8MKD2KJ3QE'; if (st === 'charged') await x.ledger.markCharged('a.com', ['c:' + cz9], { username: 'ana' }); else await x.ledger.claim('a.com', ['c:' + cz9], { username: 'ana' });
    await y.F._sharedReceiptCheck({ imageHash: 'zz', coelsaCode: cz9, userId: 'u2', username: 'otro2', amount: 7700 }); t(`comprobante de una transferencia que otra app tiene (${st}) ⇒ avisa al llegar`, y.notes.filter((n) => re.test(n)).length === 1 && y.notes.length === 1, y.notes); }
  { // #262 aviso interno al cajero: carga automática EN CURSO del mismo cliente y monto
    const dep = srv.slice(srv.indexOf("app.post('/api/admin/deposit'")), iMark = dep.indexOf("$set: { manualChargeAt: _mk, manualChargeAmount"), iChk = dep.indexOf("code: 'AUTO_IN_FLIGHT'"), iPlat = dep.indexOf('const result = await plat.depositToUser(');
    const blk = dep.slice(iMark, iPlat);
    t('#262 la carga manual mira si hay una carga automática EN CURSO (claiming) de ese cliente y monto: después de la marca y ANTES de la plataforma; 409 con forzar; solo responde al panel (no le escribe al cliente)', iMark > 0 && iChk > iMark && iPlat > iChk && /matchStatus: 'claiming', matchedUserId: user\.id/.test(blk) && /_amountsEqual\(x\.amount, parseFloat\(amount\)\)/.test(blk) && /req\.body\.autoForce === true/.test(blk) && /if \(!_bankMovementId && !\(req\.body && req\.body\.autoForce === true\)\)/.test(blk) && /await _preRelease\(\); _preClaim = null;/.test(blk) && /await _mkClear\(\); \/\/ solo la marca propia/.test(blk) && /manualChargeAt: _mk \}, \{ \$unset/.test(dep) && /res\.status\(409\)/.test(blk) && !/_sbSend|sendSystemMessage|io\.to\(`user_/.test(blk) && dep.indexOf('_platSent = true;') > iChk);
  }
  { // #262c los dos casos que faltaban
    const dep = srv.slice(srv.indexOf("app.post('/api/admin/deposit'")), iPlat = dep.indexOf('const result = await plat.depositToUser(');
    const pre = dep.slice(0, iPlat);
    t('#262c la marca de "carga manual en curso" se escribe SIEMPRE (sin depender de la carga a conocidos) y antes de la plataforma; se borra solo la propia y solo si la carga no salió', /_mk = new Date\(\); _mkUid = user\.id;\s*await User\.updateOne\(\{ id: user\.id \}, \{ \$set: \{ manualChargeAt: _mk/.test(pre) && !/isOn\('knownSender'\)[^\n]*manualChargeAt: _mk/.test(pre) && /if \(_notSent\) await _mkClear\(\);/.test(dep) && /await _mkClear\(\); \/\/ #262c: rechazo limpio/.test(dep));
    t('#262c la carga manual avisa también si la automática YA TERMINÓ hace instantes (auto_charged del mismo monto en 10 min), con forzar', /matchStatus: 'auto_charged', matchedUserId: user\.id, chargedAt: \{ \$gte: new Date\(Date\.now\(\) - 10 \* 60 \* 1000\) \}/.test(pre) && /YA le cargó SOLO/.test(pre));
    const au = srv.slice(srv.indexOf('async function hgcashAutoCarga('), srv.indexOf("_sh = await _sharedClaim(movement, user, assign ? 'asignada'"));
    const iMu = au.indexOf("select('manualChargeAt manualChargeAmount')");
    t('#262c TODA carga automática (no la asignada por un cajero) relee la marca pegada a la plataforma: con una manual en curso del mismo monto NO carga, queda para revisión vinculada al cliente, con nota interna', iMu > 0 && /if \(!assign\) \{\s*const mu = await User\.findOne/.test(au) && /\(known \? 10 : 3\) \* 60 \* 1000/.test(au) && /matchStatus: 'needs_review', claimingAt: null, matchedUserId: user\.id/.test(au.slice(iMu)) && /_emitAdminOnlyChatNote/.test(au.slice(iMu)) && /chargeError: `AMBIGUO: un cajero estaba cargando a mano/.test(au.slice(iMu)));
    t('#262d la marca se borra cuando la carga manual quedó VINCULADA a su transferencia (elegida o encontrada): otra transferencia real del mismo monto se carga sola', /if \(_bankClaimed\) await _mkClear\(\);/.test(dep) && /if \(_cm && _cm\.movementId\) \{\s*if \(_preWasClean\) await _mkClear\(\);/.test(dep) && /_preClaim\.target\.matchStatus === 'pending' && !_preClaim\.target\.chargeError\s*&& _preClaim\.target\.createdAt && Date\.now\(\) - new Date\(_preClaim\.target\.createdAt\)\.getTime\(\) < 60 \* 60 \* 1000/.test(dep) && /_mAge < 10 \* 60 \* 1000 && _amountsEqual\(mu\.manualChargeAmount, amount\)/.test(au) && /const _dn1 = _preClean\(\) \? null :/.test(dep));
  }
  console.log(`\n${ok} OK, ${fail} fallas`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
