/**
 * #235 — Ruleta diaria: lo que faltaba del #113 de VIPCARGASANTINOagostonuevo, adaptado.
 *   · el premio EN PLATA deja UNA Transaction (`type:'bonus'`, `metadata.source:'daily_roulette'`, id fijo `rlt-<giro>`)
 *   · nada la toma por carga y nadie la cuenta dos veces (Sorteos / Datos IA / Alertas siguen contando desde los giros)
 *   · excepción al acreditar: solo `platformNotSent` es fallo limpio; cualquier otra = VERIFICAR + alerta (regla #226)
 *   · reintento del panel: uno a la vez, `won` / VERIFICAR exigen force
 *   · interruptor de la ruleta + "exigir app" (nacen prendidos) y reset por usuario (no borra un giro que ya pagó)
 * Test en frío (sin DB ni red): recorta de server.js las rutas REALES y las ejecuta con dobles en memoria.
 * Incluye CONTROL DE MUTACIÓN: se rompe cada defensa en una copia del código y el mismo escenario tiene que dar distinto.
 * Uso: node scripts/test-roulette-prize-tx.js
 */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };

const srv = read('server.js');
function cut(startMarker, endMarker) {
  const end = endMarker || '\n});\n';
  const i0 = srv.indexOf(startMarker); if (i0 < 0) return '';
  const i1 = srv.indexOf(end, i0); if (i1 < 0) return '';
  return srv.slice(i0, i1 + end.length);
}
const F_TX = cut('async function _rouletteRecordPrizeTx(o) {', '\n}\n');
const F_GIFT = cut('function _giftMetaFields(r) {', '\n}\n');
const F_NORM = cut('function _rouletteNormalizeGate(raw) {', '\n}\n');
const C_DEF = (/const ROULETTE_GATE_DEFAULTS = [^\n]+/.exec(srv) || [''])[0];
const C_LOCK = (/const ROULETTE_RETRY_LOCK_MS = [^\n]+/.exec(srv) || [''])[0];
const R_STATUS = cut("app.get('/api/roulette/status', authMiddleware");
const R_SPIN = cut("app.post('/api/roulette/spin', authMiddleware");
const R_RETRY = cut("app.post('/api/admin/roulette/:id/retry-credit', authMiddleware");
const R_RESET = cut("app.post('/api/admin/roulette/reset-user', authMiddleware");
const R_GATE = cut("app.put('/api/admin/roulette/gate', authMiddleware");
const F_MARK = cut('async function _rouletteMarkCredited(o) {', '\n}\n');
const R_DAILY = cut("app.post('/api/admin/roulette/reset-daily', authMiddleware");
const F_SORT = cut('async function _sorteoLocalGifts(ids, start, until) {', '\n}\n');
const C_SRT = (/const SORTEO_GIFT_SOURCES = [^\n]+/.exec(srv) || [''])[0] + '\n' + (/const SORTEO_GIFT_TYPES = [^\n]+/.exec(srv) || [''])[0];
for (const [n, s] of Object.entries({ F_TX, F_GIFT, F_NORM, C_DEF, C_LOCK, R_STATUS, R_SPIN, R_RETRY, R_RESET, R_GATE, F_SORT, C_SRT, F_MARK, R_DAILY })) t('server: se encontró ' + n, s.length > 30);

// ---------- mini Mongo en memoria (lo justo para estas rutas) ----------
const get = (o, k) => k.split('.').reduce((a, p) => (a == null ? undefined : a[p]), o);
function matches(doc, f) {
  return Object.keys(f || {}).every((k) => {
    const c = f[k];
    if (k === '$or') return c.some((x) => matches(doc, x));
    if (k === '$nor') return !c.some((x) => matches(doc, x));
    const v = get(doc, k);
    if (c instanceof RegExp) return c.test(String(v == null ? '' : v));
    if (c && typeof c === 'object' && !(c instanceof Date)) {
      return Object.keys(c).every((op) => {
        const a = c[op];
        if (op === '$in') return a.some((x) => (x === null ? v == null : x === v));
        if (op === '$nin') return !a.some((x) => (x === null ? v == null : x === v));
        if (op === '$ne') return a === null ? v != null : v !== a;
        if (op === '$gt') return v != null && v > a;
        if (op === '$gte') return v != null && v >= a;
        if (op === '$lt') return v != null && v < a;
        if (op === '$lte') return v != null && v <= a;
        if (op === '$exists') return (v !== undefined) === a;
        if (op === '$regex') return new RegExp(a).test(String(v == null ? '' : v));
        if (op === '$not') return !(a instanceof RegExp ? a.test(String(v == null ? '' : v)) : matches(doc, { [k]: a }));
        throw new Error('operador no soportado en el doble: ' + op);
      });
    }
    return c === null ? v == null : v === c;
  });
}
function coll(rows, opt) {
  opt = opt || {};
  const q = (fn) => { const p = Promise.resolve().then(fn); p.lean = () => p; p.select = () => p; p.sort = () => p; return p; };
  const apply = (d, u) => { for (const k of Object.keys(u.$set || {})) d[k] = u.$set[k]; for (const k of Object.keys(u.$inc || {})) d[k] = (d[k] || 0) + u.$inc[k]; };
  return {
    rows,
    findOne: (f) => q(() => { if (opt.failFind && opt.failFind()) throw new Error('base caída (lectura)'); const d = rows.find((x) => matches(x, f)); return d ? Object.assign({}, d) : null; }),
    deleteMany: async (f) => { let n = 0; for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], f)) { rows.splice(i, 1); n++; } return { deletedCount: n }; },
    countDocuments: (f) => q(() => rows.filter((x) => matches(x, f)).length),
    find: (f) => q(() => rows.filter((x) => matches(x, f)).map((x) => Object.assign({}, x))),
    create: async (d) => { if (opt.failCreate) throw new Error(opt.failCreate); if (opt.unique && rows.some((x) => opt.unique.every((k) => x[k] === d[k]))) { const e = new Error('E11000 duplicate key'); e.code = 11000; throw e; } if (rows.some((x) => x.id === d.id)) { const e = new Error('E11000 duplicate key error collection: id'); e.code = 11000; throw e; } rows.push(Object.assign({}, d)); return d; },
    updateOne: (f, u) => q(() => { if (opt.failUpdate && opt.failUpdate(f, u)) throw new Error('base caída (escritura)'); const d = rows.find((x) => matches(x, f)); if (!d) return { matchedCount: 0, modifiedCount: 0 }; apply(d, u); return { matchedCount: 1, modifiedCount: 1 }; }),
    updateMany: (f, u) => q(() => { const ds = rows.filter((x) => matches(x, f)); ds.forEach((d) => apply(d, u)); return { modifiedCount: ds.length }; }),
    findOneAndUpdate: (f, u) => q(() => { const d = rows.find((x) => matches(x, f)); if (!d) return null; apply(d, u); return Object.assign({}, d); }),
    deleteOne: async (f) => { const i = rows.findIndex((x) => matches(x, f)); if (i < 0) return { deletedCount: 0 }; rows.splice(i, 1); return { deletedCount: 1 }; },
    aggregate: async (pipe) => { // $match + $group por un campo con sumas simples
      let ds = rows.filter((x) => matches(x, pipe[0].$match)); const g = pipe[1] && pipe[1].$group; if (!g) return ds;
      const out = new Map();
      for (const d of ds) { const key = g._id == null ? null : get(d, String(g._id).slice(1)); if (!out.has(key)) out.set(key, { _id: key }); const o = out.get(key);
        for (const k of Object.keys(g)) { if (k === '_id') continue; const e = g[k].$sum; let v;
          if (typeof e === 'string') v = Number(get(d, e.slice(1))) || 0; else if (e && e.$ifNull) v = Number(get(d, e.$ifNull[0].slice(1)) ?? e.$ifNull[1]) || 0; else v = Number(e) || 0;
          o[k] = (o[k] || 0) + v; } }
      return [...out.values()];
    }
  };
}

function makeWorld(over) {
  const W = Object.assign({
    users: [{ id: 'u1', username: 'Pepe', role: 'user', fcmTokenContext: 'standalone' }, { id: 'u2', username: 'sinapp', role: 'user' }],
    spins: [], txs: [], promos: [], notes: [], alerts: [], logs: [], creditCalls: [],
    gate: { enabled: false, minDeposits: 1, days: 1 }, gateSaved: null,
    prize: { kind: 'money', value: 500, weight: 1, emoji: '💰', label: '$500' },
    credit: async () => ({ success: true, data: {}, transferId: 'T-1' }),
    budget: { enabled: true, dailyBudgetARS: 1e9 }, txFail: null, n: 0
  }, over || {});
  return W;
}
function build(W, src) {
  src = src || {};
  const routes = {};
  const reg = (m) => (p, ...h) => { routes[m + ' ' + p] = h[h.length - 1]; };
  const app = { get: reg('GET'), post: reg('POST'), put: reg('PUT') };
  const log = (m) => W.logs.push(String(m));
  const Spin = coll(W.spins, { unique: ['userId', 'dateKey'], failUpdate: (f, u) => !!(W.spinUpdFail && W.spinUpdFail(f, u)) });
  const deps = {
    app, authMiddleware: () => {}, adminMiddleware: () => {},
    User: coll(W.users), DailyRouletteSpin: Spin, Transaction: coll(W.txs, { failCreate: W.txFail, failFind: () => !!W.txFindFail }), PromoBonus: coll(W.promos),
    logger: { info: log, warn: log, error: log }, uuidv4: () => 'id-' + (++W.n),
    jugaygana: { errToString: (e) => (e && typeof e === 'object' ? (e.message || JSON.stringify(e)) : String(e)) },
    plat: { creditUserBalance: async (username, amount, id, opts) => { W.creditCalls.push({ username, amount, opts }); return W.credit(username, amount, opts); } },
    _alertMoneyAmbiguous: async (...a) => { W.alerts.push(a); },
    _emitAdminOnlyChatNote: async (...a) => { W.notes.push(a); },
    sendNotificationToAllUsers: async () => ({ successCount: 0 }),
    _activateRoulettePromoBonus: async (user, pct, days, spinId) => { const pb = { id: 'pb-' + (++W.n), username: String(user.username).toLowerCase(), percent: pct, sourceRuleCode: 'ruleta', sourceRuleId: spinId, status: 'active', usesCount: 0 }; W.promos.push(pb); return pb; },
    _rouletteDateKeyART: () => '2026-12-05',
    _rouletteHasAppInstalled: (u) => !!(u && u.fcmTokenContext === 'standalone'),
    _rouletteWeightedPick: () => W.prize, _rouletteNoPrize: () => ({ kind: 'none', value: 0, weight: 1, emoji: '😔', label: 'SIN PREMIO' }),
    getRoulettePrizesConfig: async () => ({ prizes: [W.prize], bonusDays: 7 }),
    getConfig: async (k) => (k === 'rouletteBudget' ? W.budget : (k === 'rouletteGate' ? W.gate : null)),
    setConfig: async (k, v) => { if (k === 'rouletteGate') { W.gate = v; W.gateSaved = v; } },
    _isGeneralAdminReq: (req) => !!(req && req.user && req.user.role === 'admin'),
    findUserByUsernameCI: async (name) => W.users.find((u) => u.username.toLowerCase() === String(name).toLowerCase()) || null
  };
  const pre = C_DEF + '\n' + (src.lock || C_LOCK) + '\n' + (src.mark || F_MARK) + '\nlet _rouletteGateCache = { at: 0, cfg: null };\n' + F_NORM + '\n' + F_GIFT + '\n' + (src.tx || F_TX) + `
async function getRouletteGateConfig() { return _rouletteNormalizeGate(await getConfig('rouletteGate', null)); }
async function _rouletteIsActiveClient() { const cfg = await getRouletteGateConfig(); return { active: true, count: null, cfg }; }
`;
  const names = Object.keys(deps);
  // eslint-disable-next-line no-new-func
  const api = new Function(...names, pre + (src.status || R_STATUS) + '\n' + (src.spin || R_SPIN) + '\n' + (src.retry || R_RETRY) + '\n' + (src.reset || R_RESET) + '\n' + (src.gate || R_GATE) + '\n' + (src.daily || R_DAILY) + '\nreturn { _rouletteRecordPrizeTx, _rouletteNormalizeGate };')(...names.map((n) => deps[n]));
  const call = async (key, user, o) => {
    o = o || {}; const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await routes[key]({ user, params: o.params || {}, body: o.body || {}, headers: {}, ip: '1.1.1.1', query: {} }, res); return res;
  };
  const U = (id) => { const u = W.users.find((x) => x.id === id); return { userId: u.id, username: u.username, role: u.role }; };
  const ADMIN = { userId: 'a1', username: 'jefe', role: 'admin' }, CAJA = { userId: 'c1', username: 'caja', role: 'depositor' };
  return Object.assign(api, {
    status: (id) => call('GET /api/roulette/status', U(id)), spin: (id) => call('POST /api/roulette/spin', U(id)),
    retry: (spinId, force, who) => call('POST /api/admin/roulette/:id/retry-credit', who || ADMIN, { params: { id: spinId }, body: force ? { force: true } : {} }),
    reset: (body, who) => call('POST /api/admin/roulette/reset-user', who || ADMIN, { body }),
    daily: (who) => call('POST /api/admin/roulette/reset-daily', who || ADMIN, { body: {} }),
    gatePut: (body, who) => call('PUT /api/admin/roulette/gate', who || ADMIN, { body }), ADMIN, CAJA
  });
}
const rltTx = (W) => W.txs.filter((x) => x.metadata && x.metadata.source === 'daily_roulette');

let finished = false;
process.on('exit', (c) => { if (!finished && c === 0) { console.log('✗ el test terminó ANTES del final (una promesa quedó colgada)'); process.exitCode = 1; } });
(async () => {
  // ================= la Transaction del premio =================
  let W = makeWorld(), S = build(W);
  let r = await S.spin('u1'); let sp = W.spins[0], tx = rltTx(W)[0];
  t('acreditado: 200 credited, UN crédito', r.code === 200 && r.body.prize.status === 'credited' && W.creditCalls.length === 1 && sp.status === 'credited');
  t('pago por la fachada con reference estable, rolloverFlow roulette y descripción que empieza por el TIPO', W.creditCalls[0].opts.reference === 'vip-roulette-' + sp.id && W.creditCalls[0].opts.rolloverFlow === 'roulette' && /^REGALO — /.test(W.creditCalls[0].opts.description));
  t('UNA Transaction: bonus, completed por defecto, id fijo rlt-<giro>, monto del premio', rltTx(W).length === 1 && tx.id === 'rlt-' + sp.id && tx.type === 'bonus' && tx.amount === 500 && tx.status === undefined);
  t('la Transaction lleva source daily_roulette + spinId + userId + nombre real + id de la plataforma', tx.metadata.source === 'daily_roulette' && tx.metadata.spinId === sp.id && tx.userId === 'u1' && tx.username === 'Pepe' && tx.transactionId === 'T-1' && tx.adminUsername === 'auto-roulette' && tx.adminRole === 'system');
  t('la descripción dice qué es', /^Ruleta diaria — premio en saldo \(\$500\)$/.test(tx.description));
  t('NO es una carga: ni type deposit ni campo bonus', tx.type !== 'deposit' && tx.bonus === undefined);
  r = await S.spin('u1'); t('segundo giro del día: 409 sin crédito ni Transaction extra', r.code === 409 && W.creditCalls.length === 1 && rltTx(W).length === 1);
  // jugaygana.io: _giftMeta
  W = makeWorld({ credit: async () => ({ success: true, platform: 'partner', creditedAs: 'deposit', fallbackReason: 'bono activo', transactionId: 'L-9' }) }); S = build(W); await S.spin('u1');
  t('mudado: la Transaction guarda por qué vía salió el regalo (_giftMetaFields) y la plataforma', rltTx(W)[0].metadata.creditedAs === 'deposit' && rltTx(W)[0].metadata.giftFallback === 'bono activo' && rltTx(W)[0].metadata.platform === 'partner' && rltTx(W)[0].transactionId === 'L-9');
  W = makeWorld({ credit: async () => ({ success: true, platform: 'partner', mergedOld: 700, mergedTotal: 1200 }) }); S = build(W); await S.spin('u1');
  t('mudado con bono unificado: mergedBonus anotado y el monto es el PREMIO, nunca mergedTotal', rltTx(W)[0].metadata.mergedBonus === 700 && rltTx(W)[0].amount === 500);
  // sin premio / bono %
  W = makeWorld({ prize: { kind: 'none', value: 0, weight: 1, label: 'SIN PREMIO' } }); S = build(W); r = await S.spin('u1');
  t('sin premio: ni crédito ni Transaction', r.code === 200 && W.creditCalls.length === 0 && W.txs.length === 0 && W.spins[0].status === 'no_prize');
  W = makeWorld({ prize: { kind: 'bonus_pct', value: 20, weight: 1, label: '+20%' } }); S = build(W); r = await S.spin('u1');
  t('premio en bono %: PromoBonus, sin crédito ni Transaction del premio (como siempre)', r.code === 200 && W.creditCalls.length === 0 && W.txs.length === 0 && W.promos.length === 1 && W.spins[0].promoBonusId === W.promos[0].id);

  // ================= fallos al pagar =================
  W = makeWorld({ credit: async () => ({ success: false, ambiguous: true, error: 'JUGAYGANA no confirmó' }) }); S = build(W); r = await S.spin('u1');
  t('ambiguo: 503, VERIFICAR, alerta, sin Transaction, sin reintento', r.code === 503 && W.spins[0].status === 'credit_failed' && /^VERIFICAR: /.test(W.spins[0].creditError) && W.alerts.length === 1 && W.txs.length === 0 && W.creditCalls.length === 1);
  r = await S.retry(W.spins[0].id); t('ambiguo: el reintento sin force se frena (409 needsForce), nada enviado', r.code === 409 && r.body.needsForce === true && W.creditCalls.length === 1);
  W = makeWorld({ credit: async () => ({ success: false, error: { code: 9, message: 'rechazo' } }) }); S = build(W); r = await S.spin('u1');
  t('rechazado: credit_failed SIN VERIFICAR, sin alerta, sin Transaction; el error objeto se guarda legible', r.code === 503 && W.spins[0].creditError === 'rechazo' && W.alerts.length === 0 && W.txs.length === 0);
  W = makeWorld({ credit: async () => { const e = new Error('base caída'); e.platformNotSent = true; throw e; } }); S = build(W); r = await S.spin('u1');
  t('excepción ANTES de enviar (platformNotSent): fallo limpio, sin VERIFICAR ni alerta', r.code === 503 && W.spins[0].status === 'credit_failed' && !/^VERIFICAR/.test(W.spins[0].creditError) && W.alerts.length === 0 && W.txs.length === 0);
  W.credit = async () => ({ success: true }); r = await S.retry(W.spins[0].id);
  t('…y se reintenta sin force', r.code === 200 && W.spins[0].status === 'credited' && rltTx(W).length === 1);
  W = makeWorld({ credit: async () => { throw new Error('socket hang up'); } }); S = build(W); r = await S.spin('u1');
  t('excepción SIN marca (pudo haberse enviado): AMBIGUA ⇒ VERIFICAR + alerta, sin Transaction', r.code === 503 && /^VERIFICAR: /.test(W.spins[0].creditError) && W.alerts.length === 1 && W.txs.length === 0);
  // la Transaction no se puede guardar
  W = makeWorld({ txFail: 'mongo caído' }); S = build(W); r = await S.spin('u1');
  t('si la Transaction no se puede guardar, el premio queda acreditado igual (no cambia el resultado del pago) y se avisa en el log', r.code === 200 && r.body.prize.status === 'credited' && W.spins[0].status === 'credited' && W.txs.length === 0 && W.logs.some((l) => /SE ACREDITÓ pero no se pudo guardar su Transaction/.test(l)));
  W = makeWorld(); S = build(W);
  const one = { spinId: 's9', userId: 'u1', username: 'Pepe', amount: 500, label: '$500', credit: { success: true }, txId: null };
  t('_rouletteRecordPrizeTx: dos llamadas para el mismo giro = UNA Transaction, las dos devuelven true', (await S._rouletteRecordPrizeTx(one)) === true && (await S._rouletteRecordPrizeTx(one)) === true && W.txs.length === 1);

  // ================= reintento del panel =================
  W = makeWorld({ credit: async () => ({ success: false, error: 'rechazo' }) }); S = build(W); await S.spin('u1'); const sid = W.spins[0].id;
  let slow; W.credit = () => new Promise((res) => { slow = () => res({ success: true, transferId: 'T-2' }); });
  const p1 = S.retry(sid); await new Promise((x) => setTimeout(x, 20)); const r2 = await S.retry(sid); slow(); const r1 = await p1;
  t('dos reintentos a la vez: UNO llega a la plataforma, el otro 409 "en curso"', r1.code === 200 && r2.code === 409 && r2.body.retryInProgress === true && W.creditCalls.length === 2);
  tx = rltTx(W)[0];
  t('el reintento deja la Transaction con quién la hizo y la marca retry', rltTx(W).length === 1 && tx.metadata.retry === true && tx.adminUsername === 'jefe' && tx.adminRole === 'admin' && tx.username === 'Pepe' && / · reintento$/.test(tx.description) && tx.id === 'rlt-' + sid);
  t('la reference del reintento es la MISMA del giro', W.creditCalls[1].opts.reference === 'vip-roulette-' + sid && W.spins[0].retryLockAt === null);
  r = await S.retry(sid); t('reintentar un acreditado: alreadyCredited, nada más', r.code === 200 && r.body.alreadyCredited === true && W.creditCalls.length === 2 && rltTx(W).length === 1);
  W = makeWorld({ credit: async () => ({ success: false, error: 'rechazo' }) }); S = build(W); await S.spin('u1');
  r = await S.retry(W.spins[0].id); const r3 = await S.retry(W.spins[0].id);
  t('reintento con fallo LIMPIO: suelta la reserva (se puede reintentar enseguida)', r.code === 503 && r.body.ambiguous === false && r3.code === 503 && W.spins[0].retryLockAt === null && W.creditCalls.length === 3);
  W.credit = async () => ({ success: false, ambiguous: true, error: 'no confirmó' }); r = await S.retry(W.spins[0].id); const r4 = await S.retry(W.spins[0].id);
  t('reintento AMBIGUO: queda VERIFICAR + alerta y el siguiente exige force', r.code === 503 && r.body.ambiguous === true && /^VERIFICAR/.test(W.spins[0].creditError) && W.alerts.length === 1 && r4.code === 409 && r4.body.needsForce === true);
  W = makeWorld(); S = build(W); W.spins.push({ id: 'sw', userId: 'u1', username: 'pepe', dateKey: '2026-12-05', prizeARS: 500, prizeKind: 'money', status: 'won', creditError: null });
  r = await S.retry('sw'); t('giro en "won" (sin resultado anotado): el reintento exige force', r.code === 409 && r.body.needsForce === true && W.creditCalls.length === 0);
  r = await S.retry('sw', true); t('…con force acredita y deja la Transaction', r.code === 200 && W.spins[0].status === 'credited' && rltTx(W).length === 1);

  // ================= interruptor + exigir app =================
  W = makeWorld({ gate: null }); S = build(W);
  const n0 = S._rouletteNormalizeGate(null), n1 = S._rouletteNormalizeGate({ enabled: true, minDeposits: 5, days: 7 }), n2 = S._rouletteNormalizeGate({ on: false, requireApp: false });
  t('de fábrica y con una config vieja (sin los campos): ruleta prendida y exige app', n0.on === true && n0.requireApp === true && n1.on === true && n1.requireApp === true && n1.minDeposits === 5);
  t('solo un false explícito apaga', n2.on === false && n2.requireApp === false && S._rouletteNormalizeGate({ on: 0, requireApp: null }).on === true);
  W = makeWorld(); S = build(W);
  r = await S.status('u2'); const rs = await S.spin('u2');
  t('como siempre: sin app no es elegible y el giro da 403 needsAppNotifs', r.body.eligible === false && r.body.needsAppNotifs === true && r.body.rouletteOn === true && rs.code === 403 && rs.body.needsAppNotifs === true && W.spins.length === 0);
  r = await S.status('u1'); t('como siempre: con app es elegible', r.body.eligible === true && r.body.needsAppNotifs === false && r.body.needsActive === false);
  r = await S.gatePut({ enabled: false, minDeposits: 1, days: 1, on: false }, S.CAJA); t('el interruptor solo lo toca el admin general', r.code === 403 && W.gateSaved === null);
  r = await S.gatePut({ enabled: false, minDeposits: 1, days: 1, on: false }); t('apagar la ruleta', r.code === 200 && W.gate.on === false && W.gate.requireApp === true);
  r = await S.status('u1'); const rsOff = await S.spin('u1');
  t('APAGADA: no elegible, sin "te falta algo" (la app esconde la tarjeta), giro 403 rouletteOff y CERO escrituras', r.body.eligible === false && r.body.rouletteOn === false && r.body.needsAppNotifs === false && r.body.needsActive === false && rsOff.code === 403 && rsOff.body.rouletteOff === true && W.spins.length === 0 && W.creditCalls.length === 0);
  r = await S.gatePut({ enabled: true, minDeposits: 3, days: 9 }); t('un guardado SIN on / requireApp (panel viejo) conserva lo guardado', r.code === 200 && W.gate.on === false && W.gate.requireApp === true && W.gate.minDeposits === 3);
  r = await S.gatePut({ enabled: false, minDeposits: 1, days: 1, on: true, requireApp: false }); W.prize = { kind: 'none', value: 0, weight: 1, label: 'SIN PREMIO' };
  r = await S.status('u2'); const rsNo = await S.spin('u2');
  t('"exigir app" apagado: quien no tiene la app es elegible y gira', r.body.eligible === true && r.body.requireApp === false && r.body.needsAppNotifs === false && rsNo.code === 200 && W.spins.length === 1);

  // ================= reset por usuario =================
  W = makeWorld({ prize: { kind: 'none', value: 0, weight: 1, label: 'SIN PREMIO' } }); S = build(W); await S.spin('u1');
  r = await S.reset({ username: 'pepe' }, S.CAJA); t('reset-user: solo admin general', r.code === 403 && W.spins.length === 1);
  r = await S.reset({ username: 'nadie' }); t('reset-user: usuario inexistente 404', r.code === 404);
  r = await S.reset({ username: 'PEPE' }); t('reset-user (sin premio): borra el giro de hoy y deja una nota interna', r.code === 200 && r.body.deleted === 1 && W.spins.length === 0 && W.notes.length === 1);
  r = await S.reset({ userId: 'u1' }); t('reset-user sin giro: deleted 0', r.code === 200 && r.body.deleted === 0);
  W = makeWorld({ prize: { kind: 'bonus_pct', value: 20, weight: 1, label: '+20%' } }); S = build(W); await S.spin('u1');
  r = await S.reset({ username: 'pepe' }); t('reset-user (bono % sin usar): borra el giro y da de baja SU PromoBonus', r.code === 200 && r.body.bonusCancelled === 1 && W.promos[0].status === 'expired' && W.spins.length === 0);
  W = makeWorld({ prize: { kind: 'bonus_pct', value: 20, weight: 1, label: '+20%' } }); S = build(W); await S.spin('u1'); W.promos[0].status = 'used'; W.promos[0].usesCount = 1;
  r = await S.reset({ username: 'pepe' }); t('reset-user (bono % YA usado): no toca el bono', r.code === 200 && r.body.bonusCancelled === 0 && W.promos[0].status === 'used');
  W = makeWorld(); S = build(W); await S.spin('u1'); const nTx = W.txs.length;
  r = await S.reset({ username: 'pepe' }); t('reset-user de un giro que YA PAGÓ plata: 409 SPIN_PAID, giro y Transaction intactos', r.code === 409 && r.body.code === 'SPIN_PAID' && W.spins.length === 1 && W.txs.length === nTx);
  W = makeWorld({ credit: async () => ({ success: false, ambiguous: true, error: 'x' }) }); S = build(W); await S.spin('u1');
  r = await S.reset({ username: 'pepe' }); t('reset-user de un premio para VERIFICAR: 409 SPIN_VERIFY', r.code === 409 && r.body.code === 'SPIN_VERIFY' && W.spins.length === 1);
  W.spins[0].status = 'won'; r = await S.reset({ username: 'pepe' }); t('reset-user de un giro en curso (won): 409 SPIN_IN_FLIGHT', r.code === 409 && r.body.code === 'SPIN_IN_FLIGHT' && W.spins.length === 1);
  W = makeWorld({ credit: async () => ({ success: false, error: 'rechazo' }) }); S = build(W); await S.spin('u1');
  r = await S.reset({ username: 'pepe' }); t('reset-user de un premio rechazado limpio: se borra (no entró nada)', r.code === 200 && r.body.deleted === 1 && W.spins.length === 0);
  W = makeWorld({ credit: async () => ({ success: false, error: 'rechazo' }) }); S = build(W); await S.spin('u1'); W.spins[0].retryLockAt = new Date();
  r = await S.reset({ username: 'pepe' }); t('reset-user con un reintento en curso: 409, no se borra', r.code === 409 && r.body.code === 'SPIN_CHANGED' && W.spins.length === 1);
  W.spins[0].retryLockAt = new Date(Date.now() - 20 * 60 * 1000); r = await S.reset({ username: 'pepe' }); t('reset-user: una reserva de hace 20 min todavía frena (30 min)', r.code === 409 && W.spins.length === 1);
  t('reset-user nunca llama a la plataforma', W.creditCalls.length === 1);

  // ================= Sorteos: no contar dos veces =================
  const sorteo = async (fnSrc, txs, spins) => {
    // eslint-disable-next-line no-new-func
    const f = new Function('Transaction', 'DailyRouletteSpin', C_SRT + '\n' + fnSrc + '\nreturn _sorteoLocalGifts;')(coll(txs), coll(spins));
    const m = await f(['u1'], new Date(0), new Date(Date.now() + 1000)); return m.get('u1') || { gifts: 0, merged: 0 };
  };
  const now = new Date();
  const TXS = [{ userId: 'u1', type: 'bonus', amount: 300, status: 'completed', timestamp: now, metadata: {} }, { userId: 'u1', type: 'deposit', amount: 9000, status: 'completed', timestamp: now, metadata: null },
    { userId: 'u1', type: 'deposit', amount: 100, status: 'completed', timestamp: now, metadata: { source: 'welcome_gift' } },
    { userId: 'u1', type: 'bonus', amount: 500, status: 'completed', timestamp: now, metadata: { source: 'daily_roulette', spinId: 's-new', mergedBonus: 40 } }];
  const SPINS = [{ userId: 'u1', status: 'credited', prizeARS: 500, spunAt: now }, { userId: 'u1', status: 'credited', prizeARS: 2000, spunAt: now }, { userId: 'u1', status: 'credit_failed', prizeARS: 999, spunAt: now }];
  let g = await sorteo(F_SORT, TXS, SPINS);
  t('Sorteos: regalos = bono 300 + regalo-carga 100 + premio nuevo 500 (UNA vez) + premio viejo sin Transaction 2000', g.gifts === 2900);
  const gMain = await sorteo(F_SORT.replace(" 'metadata.source': { $ne: 'daily_roulette' },", ''), TXS.filter((x) => !(x.metadata && x.metadata.source === 'daily_roulette')), SPINS);
  t('Sorteos: mismo total que daba main con los mismos premios (sin la Transaction nueva)', gMain.gifts === g.gifts && gMain.merged === g.merged);

  // ================= CONTROL DE MUTACIÓN =================
  const mS = F_SORT.replace(" 'metadata.source': { $ne: 'daily_roulette' },", ''); t('mutación S aplicada', mS !== F_SORT);
  g = await sorteo(mS, TXS, SPINS); t('mutación detectada — sin la exclusión, Sorteos cuenta el premio DOS veces (3400)', g.gifts === 3400);
  const mut = async (label, src, over, fn) => { const Wm = makeWorld(over); const Sm = build(Wm, src); t('mutación detectada — ' + label, await fn(Sm, Wm)); };
  const mA = R_SPIN.replace('(e && e.platformNotSent === true)', '(true)'); t('mutación A aplicada', mA !== R_SPIN);
  await mut('si toda excepción fuera "limpia", un envío dudoso quedaría reintentable sin force', { spin: mA }, { credit: async () => { throw new Error('socket hang up'); } }, async (Sm, Wm) => { await Sm.spin('u1'); return !/^VERIFICAR/.test(Wm.spins[0].creditError) && Wm.alerts.length === 0; });
  const mB = R_RETRY.replace("{ id: spin.id, status: { $ne: 'credited' }, $or: [{ retryLockAt: null }, { retryLockAt: { $lt: new Date(_rMine.getTime() - ROULETTE_RETRY_LOCK_MS) } }] }", '{ id: spin.id }'); t('mutación B aplicada', mB !== R_RETRY);
  await mut('sin la reserva, dos reintentos a la vez mandan DOS créditos', { retry: mB }, { credit: async () => ({ success: false, error: 'rechazo' }) }, async (Sm, Wm) => {
    await Sm.spin('u1'); const pend = []; Wm.credit = () => new Promise((res) => { pend.push(() => res({ success: true })); });
    const a = Sm.retry(Wm.spins[0].id); await new Promise((x) => setTimeout(x, 20)); const b = Sm.retry(Wm.spins[0].id); await new Promise((x) => setTimeout(x, 20)); pend.forEach((f) => f()); await Promise.all([a, b]); return Wm.creditCalls.length === 3; });
  const mC = F_TX.replace("const id = 'rlt-' + o.spinId;", "const id = 'rlt-' + o.spinId + '-' + Math.random();"); t('mutación C aplicada', mC !== F_TX);
  await mut('sin el id fijo, el mismo giro deja DOS Transactions', { tx: mC }, {}, async (Sm, Wm) => { await Sm._rouletteRecordPrizeTx(one); await Sm._rouletteRecordPrizeTx(one); return Wm.txs.length === 2; });
  const mD = R_RESET.replace("if (money && spin.status === 'credited') {", "if (false) {"); t('mutación D aplicada', mD !== R_RESET);
  await mut('sin el freno, reset-user borraría un giro que ya pagó', { reset: mD }, {}, async (Sm, Wm) => { await Sm.spin('u1'); await Sm.reset({ username: 'pepe' }); return Wm.spins.length === 0; });
  const mE = R_SPIN.replace("if (_rGate.on === false) {", "if (false) {"); t('mutación E aplicada', mE !== R_SPIN);
  await mut('sin el interruptor en el giro, la ruleta apagada pagaría igual', { spin: mE }, { gate: { enabled: false, minDeposits: 1, days: 1, on: false } }, async (Sm, Wm) => { await Sm.spin('u1'); return Wm.creditCalls.length === 1; });
  const mF = R_SPIN.replace("    await _rouletteRecordPrizeTx({ spinId: spinDoc.id, userId, username, amount: prizeARS, label: pick.label, credit, txId });\n", ''); t('mutación F aplicada', mF !== R_SPIN);
  await mut('sin la llamada, el premio no deja Transaction', { spin: mF }, {}, async (Sm, Wm) => { await Sm.spin('u1'); return Wm.txs.length === 0; });

  // ================= #235b (auditoría) — M1: reserva de 30 min, se suelta solo la propia =================
  const failedSpin = async (over) => { const Wx = makeWorld(Object.assign({ credit: async () => ({ success: false, error: 'rechazo' }) }, over || {})); const Sx = build(Wx); await Sx.spin('u1'); return [Wx, Sx]; };
  t('M1: la reserva dura 30 minutos', /const ROULETTE_RETRY_LOCK_MS = 30 \* 60 \* 1000;/.test(C_LOCK));
  [W, S] = await failedSpin(); W.credit = async () => ({ success: true, transferId: 'T-5' });
  W.spins[0].retryLockAt = new Date(Date.now() - 3 * 60 * 1000); r = await S.retry(W.spins[0].id);
  t('M1: una reserva de hace 3 minutos (crédito lento a la vieja) sigue valiendo: 409 y NADA enviado', r.code === 409 && r.body.retryInProgress === true && W.creditCalls.length === 1);
  W.spins[0].retryLockAt = new Date(Date.now() - 29 * 60 * 1000); r = await S.retry(W.spins[0].id); t('M1: a los 29 minutos todavía vale', r.code === 409 && W.creditCalls.length === 1);
  W.spins[0].retryLockAt = new Date(Date.now() - 31 * 60 * 1000); r = await S.retry(W.spins[0].id);
  t('#235c: reserva vencida que quedó puesta (un reintento envió y no anotó) ⇒ 409 needsForce, nada enviado', r.code === 409 && r.body.needsForce === true && W.creditCalls.length === 1);
  r = await S.retry(W.spins[0].id, true); t('M1: vencida (31 min) se puede reintentar con force', r.code === 200 && W.creditCalls.length === 2);
  // A falla limpio DESPUÉS de que otro pedido (B) tomó la reserva: A no puede soltar la de B
  [W, S] = await failedSpin(); let goA; W.credit = () => new Promise((res) => { goA = () => res({ success: false, error: 'rechazo' }); });
  let pA = S.retry(W.spins[0].id); await new Promise((x) => setTimeout(x, 20)); const lockB = new Date(Date.now() + 5000); W.spins[0].retryLockAt = lockB; goA(); r = await pA;
  t('M1: un fallo limpio NO suelta la reserva de OTRO pedido', r.code === 503 && r.body.ambiguous === false && W.spins[0].retryLockAt === lockB);
  [W, S] = await failedSpin(); W.credit = async () => ({ success: false, ambiguous: true, error: 'no confirmó', platform: 'partner' }); r = await S.retry(W.spins[0].id);
  t('M1: resultado AMBIGUO ⇒ VERIFICAR y la reserva NO se suelta (vence sola)', r.code === 503 && r.body.ambiguous === true && /^VERIFICAR/.test(W.spins[0].creditError) && W.spins[0].retryLockAt instanceof Date);
  t('M2: la alerta de la ruleta nombra la plataforma (6º parámetro)', W.alerts.length === 1 && W.alerts[0][5] === 'partner');
  W.credit = async () => ({ success: true }); r = await S.retry(W.spins[0].id, true); t('M1: …y ni con force se reenvía mientras la reserva del ambiguo está viva', r.code === 409 && r.body.retryInProgress === true && W.creditCalls.length === 2);
  [W, S] = await failedSpin(); W.credit = async () => { throw new Error('socket hang up'); }; r = await S.retry(W.spins[0].id);
  t('M1: excepción sin marca en el reintento ⇒ ambigua: VERIFICAR, alerta y reserva puesta', r.code === 503 && /^VERIFICAR/.test(W.spins[0].creditError) && W.alerts.length === 1 && W.spins[0].retryLockAt instanceof Date);
  [W, S] = await failedSpin(); W.credit = async () => { const e = new Error('ruteo'); e.platformNotSent = true; throw e; }; r = await S.retry(W.spins[0].id);
  t('M1: platformNotSent en el reintento ⇒ fallo limpio: reserva suelta, sin VERIFICAR ni alerta', r.code === 503 && W.spins[0].retryLockAt === null && !/^VERIFICAR/.test(W.spins[0].creditError) && W.alerts.length === 0);
  [W, S] = await failedSpin(); W.txFindFail = true; r = await S.retry(W.spins[0].id);
  t('M1: la base no contesta al mirar la Transaction ⇒ 500, nada enviado, sin reserva colgada', r.code === 500 && W.creditCalls.length === 1 && W.spins[0].retryLockAt == null);
  [W, S] = await failedSpin(); let nFind = 0; Object.defineProperty(W, 'txFindFail', { get: () => (++nFind) >= 2 }); r = await S.retry(W.spins[0].id);
  t('M1: excepción con la reserva YA tomada pero ANTES de enviar ⇒ 500, nada enviado y la reserva propia se suelta', r.code === 500 && nFind === 2 && W.creditCalls.length === 1 && W.spins[0].retryLockAt === null);
  [W, S] = await failedSpin({ credit: async () => ({ success: true, platform: 'partner' }) });

  // ================= #235b — M2: premio acreditado que no se pudo anotar =================
  // (a) la Transaction del premio existe ⇒ el reintento anota y NO paga
  [W, S] = await failedSpin(); W.txs.push({ id: 'rlt-' + W.spins[0].id, type: 'bonus', amount: 500, transactionId: 'T-OLD', metadata: { source: 'daily_roulette', spinId: W.spins[0].id } });
  W.credit = async () => ({ success: true }); r = await S.retry(W.spins[0].id);
  t('M2a: si existe la Transaction rlt-<giro>, el reintento marca credited y NO paga de nuevo', r.code === 200 && r.body.alreadyCredited === true && r.body.recovered === true && W.creditCalls.length === 1 && W.spins[0].status === 'credited' && W.spins[0].creditTxId === 'T-OLD' && rltTx(W).length === 1);
  W = makeWorld(); S = build(W); W.spins.push({ id: 'sw2', userId: 'u1', username: 'pepe', dateKey: '2026-12-05', prizeARS: 500, prizeKind: 'money', status: 'won', creditError: null });
  W.txs.push({ id: 'rlt-sw2', type: 'bonus', amount: 500, metadata: { source: 'daily_roulette' } }); r = await S.retry('sw2', true);
  t('M2a: lo mismo con force sobre un giro en "won": no paga', r.code === 200 && r.body.recovered === true && W.creditCalls.length === 0 && W.spins[0].status === 'credited');
  // (b) el giro original acredita pero no puede anotar `credited`
  const failCredited = (f, u) => !!(u && u.$set && u.$set.status === 'credited');
  W = makeWorld({ credit: async () => ({ success: true, transferId: 'T-7', platform: 'partner' }) }); W.spinUpdFail = failCredited; S = build(W); r = await S.spin('u1');
  t('M2b giro: acreditó y no pudo anotar ⇒ VERIFICAR (nunca fallado-reintentable) + alerta con la plataforma', W.creditCalls.length === 1 && W.spins[0].status === 'credit_failed' && /^VERIFICAR: el premio SE ACREDITÓ/.test(W.spins[0].creditError) && W.alerts.length === 1 && W.alerts[0][5] === 'partner' && /no repetir/.test(W.alerts[0][0]));
  t('M2b giro: al cliente se le dice que ganó (la plata entró) y la Transaction queda', r.code === 200 && r.body.prize.status === 'credited' && rltTx(W).length === 1);
  r = await S.retry(W.spins[0].id); t('M2b giro: el reintento sin force se frena', r.code === 409 && r.body.needsForce === true && W.creditCalls.length === 1);
  W.spinUpdFail = null; r = await S.retry(W.spins[0].id, true);
  t('M2b giro: y con force NO paga de nuevo (encuentra la Transaction) — queda credited', r.code === 200 && r.body.recovered === true && W.creditCalls.length === 1 && W.spins[0].status === 'credited' && W.spins[0].creditError === null);
  // (b) lo mismo en el reintento
  [W, S] = await failedSpin(); W.credit = async () => ({ success: true, transferId: 'T-8' }); W.spinUpdFail = failCredited; r = await S.retry(W.spins[0].id);
  t('M2b reintento: acreditó y no pudo anotar ⇒ VERIFICAR + alerta, Transaction guardada', r.code === 200 && W.creditCalls.length === 2 && W.spins[0].status === 'credit_failed' && /^VERIFICAR: el premio SE ACREDITÓ/.test(W.spins[0].creditError) && W.alerts.length === 1 && rltTx(W).length === 1);
  W.spinUpdFail = null; r = await S.retry(W.spins[0].id); const r5 = await S.retry(W.spins[0].id, true);
  t('M2b reintento: los siguientes no pagan (sin force 409; con force recupera)', r.code === 409 && r5.code === 200 && r5.body.recovered === true && W.creditCalls.length === 2 && W.spins[0].status === 'credited');
  // (b) ni la Transaction ni el giro se pueden escribir (base caída del todo): al menos la alerta
  W = makeWorld({ txFail: 'mongo caído' }); W.spinUpdFail = () => true; S = build(W); r = await S.spin('u1');
  t('M2b: base caída del todo tras acreditar ⇒ igual sale la alerta "acreditado sin anotar"', W.creditCalls.length === 1 && W.alerts.length === 1 && /ACREDITADO pero sin anotar/.test(W.alerts[0][0]));

  // mutaciones M1 / M2
  const mG = C_LOCK.replace('30 * 60 * 1000', '2 * 60 * 1000'); t('mutación G aplicada', mG !== C_LOCK);
  await mut('con la reserva de 2 minutos, un clic a los 3 minutos reenvía un crédito que sigue en curso', { lock: mG }, { credit: async () => ({ success: false, error: 'rechazo' }) }, async (Sm, Wm) => { await Sm.spin('u1'); Wm.credit = async () => ({ success: true }); Wm.spins[0].retryLockAt = new Date(Date.now() - 3 * 60 * 1000); await Sm.retry(Wm.spins[0].id, true); return Wm.creditCalls.length === 2; });
  const mH = R_RETRY.replace('updateOne({ id: spin.id, retryLockAt: _rMine }, { $set: { creditError: _errTxt, retryLockAt: null }', 'updateOne({ id: spin.id }, { $set: { creditError: _errTxt, retryLockAt: null }'); t('mutación H aplicada', mH !== R_RETRY);
  await mut('si el fallo limpio soltara sin condición, pisaría la reserva de otro pedido', { retry: mH }, { credit: async () => ({ success: false, error: 'rechazo' }) }, async (Sm, Wm) => { await Sm.spin('u1'); let go; Wm.credit = () => new Promise((res) => { go = () => res({ success: false, error: 'rechazo' }); });
    const a = Sm.retry(Wm.spins[0].id); await new Promise((x) => setTimeout(x, 20)); Wm.spins[0].retryLockAt = new Date(Date.now() + 5000); go(); await a; return Wm.spins[0].retryLockAt === null; });
  const mI = R_RETRY.replace('      if (!_rTx) return false;', '      if (true) return false;'); t('mutación I aplicada', mI !== R_RETRY);
  await mut('sin mirar la Transaction, el reintento paga DOS veces un premio que ya entró', { retry: mI }, { credit: async () => ({ success: false, error: 'rechazo' }) }, async (Sm, Wm) => { await Sm.spin('u1'); Wm.txs.push({ id: 'rlt-' + Wm.spins[0].id, type: 'bonus', amount: 500, metadata: { source: 'daily_roulette' } }); Wm.credit = async () => ({ success: true }); await Sm.retry(Wm.spins[0].id); return Wm.creditCalls.length === 2; });
  const mJ = F_MARK.replace("creditError: ('VERIFICAR: ' + why)", 'creditError: (why)'); t('mutación J aplicada', mJ !== F_MARK);
  await mut('sin el VERIFICAR, un premio acreditado-sin-anotar quedaría reintentable sin force', { mark: mJ }, { credit: async () => ({ success: true }) }, async (Sm, Wm) => { Wm.spinUpdFail = failCredited; await Sm.spin('u1'); return !/^VERIFICAR/.test(Wm.spins[0].creditError || ''); });
  const mK = R_SPIN.replace("    await _rouletteMarkCredited({ spinId: spinDoc.id, userId, username, amount: prizeARS, txId, platform: credit.platform, ctx: 'Premio ruleta diaria' });", "    await DailyRouletteSpin.updateOne({ id: spinDoc.id }, { $set: { status: 'credited' } }).catch(() => {});"); t('mutación K aplicada', mK !== R_SPIN);
  await mut('con el `.catch(() => {})` de antes, el giro acreditado quedaba en "won" sin aviso', { spin: mK }, { credit: async () => ({ success: true }) }, async (Sm, Wm) => { Wm.spinUpdFail = failCredited; await Sm.spin('u1'); return Wm.spins[0].status === 'won' && Wm.alerts.length === 0; });

  // ================= #235b — reset-daily: solo admin general y sin borrar giros pagados / en curso / verificar =================
  const dayWorld = () => { const Wd = makeWorld(); const mk = (id, o) => Wd.spins.push(Object.assign({ id, userId: id, username: id, dateKey: '2026-12-05', prizeARS: 0, prizeKind: 'none', status: 'no_prize', creditError: null, retryLockAt: null }, o));
    mk('nada'); mk('bono', { prizeKind: 'bonus_pct', prizePct: 20, status: 'credited' }); mk('rech', { prizeARS: 500, prizeKind: 'money', status: 'credit_failed', creditError: 'rechazo' });
    mk('pagado', { prizeARS: 500, prizeKind: 'money', status: 'credited' }); mk('curso', { prizeARS: 500, prizeKind: 'money', status: 'won' }); mk('verif', { prizeARS: 500, prizeKind: 'money', status: 'credit_failed', creditError: 'VERIFICAR: x' });
    mk('reint', { prizeARS: 500, prizeKind: 'money', status: 'credit_failed', creditError: 'rechazo', retryLockAt: new Date() }); mk('ayer', { dateKey: '2026-12-04' }); return Wd; };
  W = dayWorld(); S = build(W); r = await S.daily(S.CAJA); const left = W.spins.map((x) => x.id).sort().join(',');
  t('reset-daily: lo sigue pudiendo usar cualquier rol del panel; borra sin-premio / bono % / rechazado limpio / PAGADO (todos vuelven a girar) y CONSERVA en curso, verificar, con reintento reservado (y otros días)', r.code === 200 && r.body.deleted === 4 && r.body.kept === 3 && left === 'ayer,curso,reint,verif');
  const mL = R_DAILY.replace(/, status: \{ \$ne: 'won' \},\s*\n\s*\$nor: \[[^\n]*\] \}\);/, ' });'); t('mutación L aplicada', mL !== R_DAILY);
  await mut('sin el filtro, reset-daily borra los giros para VERIFICAR / en curso', { daily: mL }, {}, async (Sm, Wm) => { const Wd = dayWorld(); Wm.spins.push(...Wd.spins); await Sm.daily(); return !Wm.spins.some((x) => x.id === 'verif'); });
  t('panel: reset-daily avisa cuántos giros se conservaron', /d\.kept \? ' Se conservaron '/.test(read('public/adminprivado2026/admin.js')));

  // ================= lectores de Transaction (texto) =================
  const fr = read('src/services/fraudRadar.js'), dia = read('src/services/datosIaService.js');
  t('Alertas de estafa: los regalos-Transaction excluyen daily_roulette y el premio se lee de los giros', /type: \{ \$in: GIFT_TX \}[^\n]*'metadata\.source': \{ \$nin: \['daily_roulette'\] \}/.test(fr) && /DailyRouletteSpin\.aggregate\(\[\{ \$match: \{ userId: \{ \$in: ids \}, status: 'credited', prizeARS: \{ \$gt: 0 \}/.test(fr));
  t('Datos IA: PROMO_TX excluye daily_roulette y el premio se lee de los giros', /const PROMO_TX = \{ type: \{ \$in: PROMO_TYPES \}, 'metadata\.source': \{ \$nin: \['daily_roulette'\] \} \};/.test(dia) && /SPIN_MONEY/.test(dia));
  t('Sorteos: la exclusión está en el $match de regalos y los giros se siguen sumando', /'metadata\.source': \{ \$ne: 'daily_roulette' \}, \$or: \[\{ type: \{ \$in: SORTEO_GIFT_TYPES \} \}/.test(F_SORT) && /DailyRouletteSpin\.aggregate/.test(F_SORT));
  t('devolución de retiro rechazado: el último crédito ignora el premio de ruleta (reparte igual que antes)', /type: \{ \$in: \['deposit', 'bonus'\] \},\s*\n[^\n]*\n\s*'metadata\.source': \{ \$nin: \['payout_refund', 'daily_roulette'\] \}/.test(srv));
  // Todo lector de Transaction que mire `bonus` está en esta lista REVISADA. Uno nuevo hace fallar el test: hay que decidir si cuenta doble.
  const REVIEWED = ['getRefundNonDepositCredits', 'transactions-panel', 'payout-refund-lastCredit', 'referral-milestone', 'notif-batch', 'sorteo-gifts', 'sorteo-prize-tx', 'bank-close-totals'];
  const tag = (ctx) => (/createdAt: \{ \$gte: fromDate/.test(ctx) ? 'getRefundNonDepositCredits' : /'metadata\.source': 'referral_milestone'/.test(ctx) ? 'referral-milestone' : /'metadata\.source': 'notif_batch'/.test(ctx) ? 'notif-batch' : /payout_refund', 'daily_roulette'/.test(ctx) ? 'payout-refund-lastCredit'
    : /'metadata\.sorteoRef'/.test(ctx) ? 'sorteo-prize-tx' : /'referral_commission', 'withdrawal'\] \} \} \}/.test(ctx) ? 'bank-close-totals' : null);
  const found = [];
  for (const [file, text] of [['server.js', srv], ['src/services/bankCloseService.js', read('src/services/bankCloseService.js')], ['src/controllers/referralController.js', read('src/controllers/referralController.js')], ['src/services/publisherAnalyticsService.js', read('src/services/publisherAnalyticsService.js')], ['src/services/referralTierService.js', read('src/services/referralTierService.js')], ['src/services/inactividadService.js', read('src/services/inactividadService.js')]]) {
    const re = /Transaction\.(find|findOne|aggregate|countDocuments|distinct)\(/g; let m;
    while ((m = re.exec(text))) { const ctx = text.slice(m.index, m.index + 420); const head = ctx.slice(0, ctx.search(/\n\s*\n|\]\);|\}\)\./) > 0 ? ctx.search(/\n\s*\n|\]\);|\}\)\./) : 420); if (/'bonus'/.test(head)) found.push({ file, tag: tag(head), head: head.slice(0, 120).replace(/\s+/g, ' ') }); }
  }
  t('lectores de Transaction que nombran `bonus` (fuera de Sorteos-regalos / Datos IA / Alertas): todos revisados', found.length >= 5 && found.every((f) => f.tag && REVIEWED.includes(f.tag)));
  if (!found.every((f) => f.tag)) console.log('   sin revisar:', JSON.stringify(found.filter((f) => !f.tag), null, 1));
  t('getRefundNonDepositCredits (suma bonus por username) sigue sin usarse en ningún cálculo', (srv.match(/getRefundNonDepositCredits/g) || []).length === 1);

  // ================= estructura =================
  const iAuth = srv.indexOf('const authMiddleware = async');
  t('TDZ: reset-user va después de authMiddleware', srv.indexOf(R_RESET) > iAuth && iAuth > 0);
  t('modelo: retryLockAt declarado (strict)', /retryLockAt: \{ type: Date, default: null \}/.test(read('src/models/DailyRouletteSpin.js')));
  t('Transaction: bonus es un type válido del modelo', /enum: \[[^\]]*'bonus'[^\]]*\]/.test(read('src/models/Transaction.js')));
  t('la ruleta no llama a la plataforma por fuera de la fachada', !/jugaygana\.creditUserBalance\(/.test(R_SPIN + R_RETRY) && !/girox\./.test(R_SPIN + R_RETRY) && (R_SPIN + R_RETRY).split('plat.creditUserBalance(').length === 3);
  t('no hay reintento automático en el giro (un solo envío por giro)', R_SPIN.split('plat.creditUserBalance(').length === 2 && !/setTimeout|setInterval/.test(R_SPIN));
  const adm = read('public/adminprivado2026/admin.js'), html = read('public/adminprivado2026/index.html');
  t('panel: interruptor, exigir app y reset por usuario, con ids únicos', ['rouletteOnChk', 'rouletteRequireAppChk', 'rouletteResetUserName', 'rouletteResetUserStatus'].every((id) => html.split('id="' + id + '"').length === 2));
  t('panel: el handler nuevo está en window y nada del usuario va dentro de un onclick', /window\.resetRouletteUser = resetRouletteUser;/.test(adm) && /onclick="resetRouletteUser\(\)"/.test(html));
  t('panel: GUARDAR no manda on / requireApp si la config no se leyó (no apaga la ruleta por un fallo de carga)', /if \(_rouletteGateLoaded && onChk && appChk\) \{/.test(adm) && /_rouletteGateLoaded = true;/.test(adm));
  t('panel: sin funciones duplicadas nuevas', (adm.match(/^async function resetRouletteUser\(/gm) || []).length === 1);
  t('#235b: _rouletteMarkCredited existe UNA vez y las dos rutas de pago la usan', (srv.match(/^async function _rouletteMarkCredited\(/gm) || []).length === 1 && /_rouletteMarkCredited\(/.test(R_SPIN) && R_RETRY.split('_rouletteMarkCredited(').length === 3 && !/\.catch\(\(\) => \{\}\);\s*\n\s*\/\/ #235: el premio en plata/.test(R_SPIN));

  finished = true;
  console.log(bad ? `\n${bad} FALLARON (${ok} OK)` : `RULETA: Transaction del premio + interruptor + reset por usuario (#235) OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
