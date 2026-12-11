/**
 * #238 🧭 Centro de avisos + 📏 Revisión semanal (llave `notifCenter`) y #239 🤖 Piloto automático (llave `autopilot`),
 * réplica RECORTADA del #118 de VIPCARGASANTINOagostonuevo. Las dos llaves nacen APAGADAS.
 *
 * Test en frío (sin DB ni red): recorta de server.js el bloque REAL (`// ===== #238 CENTRO DE AVISOS` … `// ===== fin #238`)
 * y lo ejecuta con dobles en memoria y un RELOJ propio (para probar los horarios sin esperar a las 19).
 *   · llaves apagadas ⇒ rutas 404 FEATURE_OFF, motores sin una sola consulta, cero lotes
 *   · NADA con regalo: el único punto que crea lotes manda `giftType:'none'` aunque le pasen otra cosa
 *   · topes (1 por día, tope del mes, tope del día del motor), horario argentino, grupo que rota, solo con app
 *   · dos instancias no mandan dos veces (fila única); freno de mano (llave leída sin memoria, corte en la base)
 *   · si una lectura falla, no se manda
 *   · CONTROL DE MUTACIÓN: se rompe cada defensa en una copia del código y el mismo escenario tiene que dar distinto.
 * Uso: node scripts/test-auto-notices.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const { matches, runPipeline } = require('./_mini-mongo');
const apPlan = require('../src/services/autopilotPlan');
const journey = require('../src/services/retentionJourney');
const weekly = require('../src/services/weeklyReview');
const arCal = require('../src/utils/arCalendar');
let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };

const srv = read('server.js');
const A = '// ===== #238 CENTRO DE AVISOS', Z = '// ===== fin #238 CENTRO DE AVISOS + #239 PILOTO AUTOMÁTICO =====';
const BLOCK = srv.slice(srv.indexOf(A), srv.indexOf(Z));
t('server: bloque #238/#239 encontrado', srv.indexOf(A) > 0 && srv.indexOf(Z) > srv.indexOf(A) && BLOCK.length > 15000);
t('server: el bloque va DESPUÉS de authMiddleware (TDZ)', srv.indexOf(A) > srv.indexOf('const authMiddleware'));
const CH = srv.slice(srv.indexOf('function _notifChannelOf'), srv.indexOf('const NOTIF_BATCH_USER_SELECT'));
const _notifChannelOf = new Function(CH + '\nreturn _notifChannelOf;')();

// ---------- reloj ----------
function mkClock(iso) {
  const C = { t: new Date(iso).getTime() };
  C.Date = class extends Date { constructor(...a) { if (a.length === 0) super(C.t); else super(...a); } static now() { return C.t; } };
  C.set = (v) => { C.t = new Date(v).getTime(); };
  return C;
}
// ---------- colección en memoria (un operador desconocido TIRA; cada lectura anota si llevó tope de tiempo) ----------
function mkCol(name, W, uniq) {
  const rows = [];
  const mq = (d, q) => Object.keys(q || {}).every((k) => {
    const v = q[k];
    if (k === '$or') return v.some((s) => mq(d, s));
    if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) && '$elemMatch' in v) return (d[k] || []).some((el) => mq(el, v.$elemMatch));
    return matches(d, { [k]: v });
  });
  const query = (kind, run) => {
    const e = { coll: name, kind, maxTimeMS: null }; W.qlog.push(e);
    const q = { collation: () => { q._ci = true; return q; }, select: () => q, sort: (s) => { q._s = s; return q; }, limit: (n) => { q._l = n; return q; }, lean: () => q, maxTimeMS: (ms) => { e.maxTimeMS = ms; return q; }, option: (o) => { if (o && o.maxTimeMS) e.maxTimeMS = o.maxTimeMS; return q; },
      then: (res, rej) => new Promise((r) => r(run(q))).then(res, rej), catch: (rej) => q.then(undefined, rej) };
    return q;
  };
  const fin = (arr, q) => { let o = arr; if (q._s) o = runPipeline(o, [{ $sort: q._s }]); if (q._l) o = o.slice(0, q._l); return o.map((x) => JSON.parse(JSON.stringify(x), (k, v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? new Date(v) : v))); };
  const boom = (k) => { if (W.fail[name + '.' + k]) throw new Error('db caída (' + name + '.' + k + ')'); };
  const setPath = (d, p, v) => { const ps = p.split('.'); let o = d; for (let i = 0; i < ps.length - 1; i++) o = o[ps[i]] = o[ps[i]] || {}; o[ps[ps.length - 1]] = v; };
  const apply = (d, u, opts) => {
    for (const op of Object.keys(u)) {
      if (op === '$set') for (const p of Object.keys(u.$set)) {
        const m = /^(\w+)\.\$\[(\w+)\]\.(\w+)$/.exec(p);
        if (m) { const f = ((opts && opts.arrayFilters) || []).find((x) => Object.keys(x)[0].startsWith(m[2] + '.')); const elq = {}; for (const k of Object.keys(f)) elq[k.slice(m[2].length + 1)] = f[k]; W._af = W._af || new Map(); const hit = W._af.get(u) || new Set((d[m[1]] || []).filter((el) => mq(el, elq))); W._af.set(u, hit); for (const el of hit) el[m[3]] = u.$set[p]; }
        else setPath(d, p, u.$set[p]);
      }
      else if (op === '$push') for (const p of Object.keys(u.$push)) (d[p] = d[p] || []).push(u.$push[p]);
      else if (op === '$inc') for (const p of Object.keys(u.$inc)) d[p] = (Number(d[p]) || 0) + u.$inc[p];
      else throw new Error('doble: operador de escritura no soportado ' + op);
    }
  };
  const C = {
    rows, writes: 0,
    find: (f) => query('find', (q) => { boom('find'); if (q._ci && f.username && f.username.$in) { const lo = new Set(f.username.$in.map((x) => String(x).toLowerCase())); const f2 = Object.assign({}, f); delete f2.username; return fin(rows.filter((d) => lo.has(String(d.username).toLowerCase()) && mq(d, f2)), q); } return fin(rows.filter((d) => mq(d, f || {})), q); }),
    findOne: (f) => query('findOne', (q) => { boom('find'); return fin(rows.filter((d) => mq(d, f || {})), q)[0] || null; }),
    distinct: (field, f) => query('distinct', () => [...new Set(rows.filter((d) => mq(d, f || {})).map((d) => d[field]))]),
    countDocuments: (f) => query('count', () => rows.filter((d) => mq(d, f || {})).length),
    aggregate: (pl) => query('aggregate', () => { boom('aggregate'); return runPipeline(rows, pl); }),
    create: async (d) => { boom('create'); C.writes++; if ((uniq || []).some((k) => rows.some((x) => x[k] === d[k]))) { const e = new Error('E11000'); e.code = 11000; throw e; } rows.push(Object.assign({ batchIds: [], recipients: 0 }, d)); return d; },
    updateOne: async (q, u, o) => { boom('update'); C.writes++; if (W.cutFails && o && o.arrayFilters) { W.cutTries = (W.cutTries || 0) + 1; if (W.cutTries <= W.cutFails) throw new Error('operation exceeded time limit'); } const d = rows.find((x) => mq(x, q)); if (d) apply(d, u, o); return { matchedCount: d ? 1 : 0, modifiedCount: d ? 1 : 0 }; },
    updateMany: async (q, u, o) => { boom('update'); C.writes++; const ds = rows.filter((x) => mq(x, q)); for (const d of ds) apply(d, u, o); return { modifiedCount: ds.length }; },
    deleteOne: async (q) => { C.writes++; const i = rows.findIndex((x) => mq(x, q)); if (i >= 0) rows.splice(i, 1); return { deletedCount: i >= 0 ? 1 : 0 }; }
  };
  return C;
}
// ---------- mundo compartido (base, llaves, reloj) + instancias ----------
function mkWorld(iso, over) {
  const W = Object.assign({ clock: mkClock(iso || '2026-12-10T22:05:00Z'), flags: { autopilot: false, notifCenter: false, legacyNotifs: true }, cached: {}, cfg: {}, cfgWrites: [], fail: {}, qlog: [], logs: [], created: [], gifts: 0, seq: 0, fresh: 0, flagReads: 0, maxRecipients: 20000 }, over || {});
  W.AutoNoticeLog = mkCol('AutoNoticeLog', W, ['key']); W.NotifBatch = mkCol('NotifBatch', W); W.ScheduledCampaign = mkCol('ScheduledCampaign', W);
  W.User = mkCol('User', W); W.Transaction = mkCol('Transaction', W); W.RefundClaim = mkCol('RefundClaim', W); W.DailyRouletteSpin = mkCol('DailyRouletteSpin', W);
  W.createBatch = async (body, user) => {
    W.created.push({ body: JSON.parse(JSON.stringify(body)), user });
    if (body.giftType !== 'none' || body.amount !== 0) W.gifts++;
    if (W.createFail) return { http: 400, body: { error: 'no se pudo' } };
    const names = new Set(body.usernames); const us = W.User.rows.filter((u) => names.has(u.username) && u.role === 'user' && !u.isBlocked);
    const id = 'b' + (++W.seq);
    W.NotifBatch.rows.push({ id, name: body.name, giftType: body.giftType, amount: body.amount, sentBy: user.username, sentAt: new W.clock.Date(), isPublic: false, sendDone: false, recipients: us.map((u) => ({ userId: u.id, username: u.username, delivery: null })) });
    if (W.afterCreate) W.afterCreate(id);
    if (W.afterCreateAsync) await W.afterCreateAsync(id);
    return { http: 200, body: { success: true, id, totals: { recipients: us.length } } };
  };
  W.user = (i, o) => { const u = Object.assign({ _id: String(W.User.rows.length).padStart(8, '0'), id: 'u' + i, username: 'cli' + i, role: 'user', isBlocked: false, isActive: true, fcmToken: 'tok', fcmTokenContext: 'standalone', fcmTokens: [], notifPermission: 'granted', createdAt: new Date(W.clock.t - 400 * 86400000) }, o || {}); W.User.rows.push(u); return u; };
  return W;
}
const EXPOSE = '\nreturn { _anSend, _anCut, _anCutIfOff, _anCutIfTildeOff, _anSlotTake, _anSlotHold, _anSlotFree, _anEnd, _anClaim, _anScanUsers, _anListSafe, _ncPreviewGet, AN_SCAN_MAX, _anFlagWatch, _apTick, _ncJourneyTick, _wrTick, _ncScan, _anLoteCounts, _apAudience, _apHumanToday, _wrMetrics, AN_SENDER, AN_MAX_PER_DAY, AN_CHUNK };';
function boot(W, src) {
  const I = { hooks: [], intervals: [], later: [], routeWaits: [], routes: {} };
  const reg = (m) => (p, ...h) => { I.routes[m + ' ' + p] = h.flat(); };
  const requireD = (p) => {
    if (/models\/AutoNoticeLog$/.test(p)) return W.AutoNoticeLog;
    if (/services\/autopilotPlan$/.test(p)) return apPlan; if (/services\/retentionJourney$/.test(p)) return journey; if (/services\/weeklyReview$/.test(p)) return weekly;
    throw new Error('require inesperado: ' + p);
  };
  const env = {
    app: { get: reg('GET'), post: reg('POST'), put: reg('PUT'), delete: reg('DELETE') }, require: requireD, Date: W.clock.Date,
    authMiddleware: (req, res, next) => { if (!req.user) return res.status(401).json({ error: 'sin sesión' }); next(); },
    adminMiddleware: (req, res, next) => { if (!['admin', 'depositor', 'withdrawer', 'comunidad'].includes(req.user.role)) return res.status(403).json({ error: 'no' }); next(); },
    featureFlags: { isOn: async (k) => { W.flagReads++; return (W.cached[k] != null ? W.cached[k] : W.flags[k]) === true; }, isOnFresh: async (k) => { W.fresh++; if (W.freshThrows) throw new Error('db'); if (W.onFresh) W.onFresh(k); return W.flags[k] === true; } },
    _isGeneralAdminReq: (req) => !!(req && req.user && req.user.role === 'admin'),
    Config: { get: async (k, d) => { if (W.cfgDown) throw new Error('sin base'); return k in W.cfg ? W.cfg[k] : d; }, set: async (k, v) => { if (W.cfgDown) throw new Error('sin base'); W.cfgWrites.push(k); W.cfg[k] = JSON.parse(JSON.stringify(v)); } },
    getConfig: async (k, d) => (k in W.cfg ? W.cfg[k] : d),
    logger: { info: (m) => W.logs.push(String(m)), warn: (m) => W.logs.push('WARN ' + m), error: (m) => W.logs.push('ERR ' + m) },
    onFeaturesChanged: (fn) => I.hooks.push(fn), _schedArtKey: (d) => new Date(new Date(d).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10),
    NotifBatch: W.NotifBatch, ScheduledCampaign: W.ScheduledCampaign, User: W.User, Transaction: W.Transaction, RefundClaim: W.RefundClaim, DailyRouletteSpin: W.DailyRouletteSpin, SORTEO_GIFT_TYPES: ['bonus', 'refund', 'fire_reward'], SORTEO_GIFT_SOURCES: ['install_bonus', 'welcome_gift', 'welcome_code', 'notif_batch', 'notif_batch_auto', 'auto_hgcash_bonus'],
    _createNotifBatchFromBody: W.createBatch, _notifChannelOf, NOTIF_BATCH_USER_SELECT: 'id username', NOTIF_BATCH_MAX_RECIPIENTS: W.maxRecipients,
    SCHED_ADAPTER: { realDepositMatch: () => ({ type: 'deposit', status: 'completed', 'metadata.source': { $nin: ['install_bonus', 'welcome_gift', 'payout_refund', 'notif_batch', 'notif_batch_auto', 'auto_hgcash_bonus'] } }) },
    // 3000 = espera del goteo (el "motor de lotes" termina el lote, salvo W.noFinish; el reloj avanza 3 s); 8000 = espera de la ruta (no se dispara)
    setTimeout: (fn, ms) => { if (ms === 3000) { W.drips = (W.drips || 0) + 1; W.clock.t += 3000; if (!W.noFinish) W.NotifBatch.rows.forEach((b) => { b.sendDone = true; }); Promise.resolve(W.onDrip && W.onDrip()).then(() => { if (W.onDripEnd) W.onDripEnd(); setImmediate(fn); }); return 0; } if (ms === 8000) { I.routeWaits.push(fn); return 0; } I.later.push({ fn, ms }); return 0; }, setInterval: (fn, ms) => { I.intervals.push({ fn, ms }); return 0; },
    // nada de esto puede aparecer en el bloque: si lo usa, el test lo ve
    plat: new Proxy({}, { get: () => () => { W.gifts++; throw new Error('el bloque NO mueve plata'); } }), PromoBonus: new Proxy({}, { get: () => () => { W.gifts++; throw new Error('el bloque NO crea bonos'); } })
  };
  const names = Object.keys(env);
  I.X = new Function(...names, (src || BLOCK) + EXPOSE)(...names.map((k) => env[k]));
  I.call = async (key, req) => {
    const hs = I.routes[key]; if (!hs) throw new Error('ruta no registrada: ' + key);
    const res = { code: 200, body: undefined, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, set() { return this; } };
    const r = Object.assign({ params: {}, body: {}, query: {} }, req);
    for (const h of hs) { let nx = false; await h(r, res, () => { nx = true; }); if (!nx) break; }
    return res;
  };
  return I;
}
const ADMIN = { userId: 'adm', username: 'jefe', role: 'admin' }, CAJA = { userId: 'caj', username: 'caja', role: 'depositor' }, RET = { userId: 'ret', username: 'ret', role: 'withdrawer' }, COM = { userId: 'com', username: 'com', role: 'comunidad' };
const ROUTES = ['GET /api/admin/cronograma-autopilot', 'POST /api/admin/cronograma-autopilot/skip', 'POST /api/admin/cronograma-autopilot/run-today', 'GET /api/admin/notif-center', 'GET /api/admin/notif-center/step-users', 'PUT /api/admin/notif-center', 'POST /api/admin/notif-center/run', 'GET /api/admin/weekly-review', 'POST /api/admin/weekly-review/run'];
const DAY = '2026-12-10'; // jueves; diciembre con tope 8 ⇒ 4 grupos; el día 10 le toca al grupo (10−1) % 4 = 1
const inGroup = (id) => apPlan.rotGroupOf(id, 4) === 1;
// llama a _anSend como lo hace un motor: con su fila del día tomada y el turno de envío
const sendRaw = async (P, body, users, okNow, cap) => { await P.W.AutoNoticeLog.create({ key: 'k', kind: 'send', feature: 'autopilot', dayKey: DAY, status: 'claimed' }); await P.I1.X._anSlotTake('h', 'autopilot', DAY); return P.I1.X._anSend('autopilot', 'k', 'h', body, users, okNow || (async () => true), cap || 8); };
const pend = (W) => W.NotifBatch.rows.reduce((n, b) => n + b.recipients.filter((r) => r.delivery == null).length, 0);
const recips = (W) => W.NotifBatch.rows.reduce((n, b) => n + b.recipients.length, 0);
const mut = (a, b) => { if (!BLOCK.includes(a)) throw new Error('mutación sin blanco: ' + a.slice(0, 60)); return BLOCK.replace(a, b); };

(async () => {
  // ================= 1. Estructura y texto del bloque =================
  {
    const ff = read('src/services/featureFlags.js');
    t('llaves notifCenter y autopilot: existen, APAGADAS de fábrica y con texto', /notifCenter: false/.test(ff) && /autopilot: false/.test(ff) && /notifCenter: '/.test(ff) && /autopilot: '/.test(ff));
    const I = boot(mkWorld());
    t('rutas: exactamente las 9 del bloque', JSON.stringify(Object.keys(I.routes).sort()) === JSON.stringify(ROUTES.slice().sort()));
    t('rutas: todas con sesión + panel + llave (3 pasos antes del handler)', ROUTES.every((k) => I.routes[k].length === 4));
    t('rutas: las que mandan o guardan leen la llave SIN memoria', (BLOCK.match(/_anGate\('(autopilot|notifCenter)', true\)/g) || []).length === 5);
    t('un único punto crea lotes', (BLOCK.match(/_createNotifBatchFromBody\(/g) || []).length === 1);
    t('ese punto fija giftType none / amount 0 DESPUÉS del body', /Object\.assign\(\{\}, \{ name: body\.name, title: body\.title, message: body\.message \}, \{ audienceType: 'list', usernames: [^}]+mode: 'window', giftType: 'none', amount: 0, validHours: 24 \}\)/.test(BLOCK));
    const code = BLOCK.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    t('el bloque no toca plata, bonos ni campañas', !/\bplat\.|PromoBonus|ScheduledCampaign\.(create|update|findOneAndUpdate|delete)|Transaction\.(create|update)|creditUserBalance|makeBonus|giftType: '(percent|fixed)'/.test(code));
    t('el bloque no escribe usuarios', !/User\.(update|bulkWrite|findOneAndUpdate|create|delete)/.test(code));
    t('toda agregación lleva tope de tiempo', (code.match(/\.aggregate\(/g) || []).length === (code.match(/\]\)\.option\((opt|\{ maxTimeMS: AN_QUERY_MS, allowDiskUse: true \})\)/g) || []).length);
    t('4 temporizadores y ninguno al arrancar', I.intervals.length === 4 && I.later.length === 0 && I.intervals.map((x) => x.ms).sort((a, b) => a - b).join() === '20000,60000,300000,1800000');
    const model = read('src/models/AutoNoticeLog.js');
    t('modelo: key única, TTL una sola vez (sin index:true duplicado)', /key: \{ type: String, required: true, unique: true \}/.test(model) && (model.match(/expireAfterSeconds/g) || []).length === 1 && !/at: \{[^}]*index: true/.test(model));
  }
  // ================= 2. Reglas puras =================
  {
    let fine = true, noGift = true, capOk = true, ideaOk = true;
    for (const m of ['2026-12', '2027-01', '2027-02', '2027-07', '2028-02']) {
      for (const cap of [2, 5, 8, 31]) {
        const items = apPlan.monthItems(m, { cap }); const per = {};
        for (const it of items) {
          per[it.group] = (per[it.group] || 0) + 1;
          if (!(it.title.length >= 3 && it.title.length <= 100 && it.message.length >= 5 && it.message.length <= 500 && it.name.length <= 60 && it.group >= 0 && it.group < it.groups)) fine = false;
          if (/[%$]|\bbono\b|regal|gratis|premio/i.test((it.title + ' ' + it.message).replace(/tus premios|Tu premio, en tu banco/gi, ''))) noGift = false; // "tus premios" = lo que el cliente ganó y retira, no un premio prometido
          if (it.idea && !(it.idea.pct >= 1 && it.idea.pct <= 30)) ideaOk = false;
        }
        if (Object.values(per).some((n) => n > cap)) capOk = false;
      }
    }
    t('plan: títulos y mensajes válidos para un lote todos los días', fine);
    t('plan: ningún aviso promete %, $, bono, regalo ni premio', noGift);
    t('plan: ningún grupo recibe más avisos por mes que el tope', capOk);
    t('plan: las ideas de regalo nunca pasan de 30%', ideaOk && arCal.IDEA_MAX_PCT === 30 && [...arCal.specialDays(2027).values()].every((s) => s.ideaPct <= 30));
    t('plan: determinístico y con el feriado del día', JSON.stringify(apPlan.dayItem('2026-12-25', { cap: 8 })) === JSON.stringify(apPlan.dayItem('2026-12-25', { cap: 8 })) && apPlan.dayItem('2026-12-25', { cap: 8 }).special === 'Navidad' && /Navidad/.test(apPlan.dayItem('2026-12-25', {}).title));
    t('plan: día inválido ⇒ null; tope fuera de rango ⇒ el de fábrica', apPlan.dayItem('2026-02-30', {}) === null && apPlan.dayItem('x', {}) === null && apPlan.clampCap(1) === 8 && apPlan.clampCap(99) === 8 && apPlan.clampCap('5') === 5 && apPlan.clampCap(null) === 8);
    const counts = [0, 0, 0, 0]; for (let i = 0; i < 4000; i++) counts[apPlan.rotGroupOf('user-' + i, 4)]++;
    t('grupos: reparto parejo y estable', counts.every((n) => n > 850 && n < 1150) && apPlan.rotGroupOf('abc', 4) === apPlan.rotGroupOf('abc', 4));
    const at = (h, mi) => new Date(`2026-12-10T${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}:00-03:00`);
    t('horario: el motor solo de 19:00 a 20:59 (hora argentina)', !apPlan.inSendWindow(at(18, 59)) && apPlan.inSendWindow(at(19, 0)) && apPlan.inSendWindow(at(20, 59)) && !apPlan.inSendWindow(at(21, 0)) && !apPlan.inSendWindow(at(3, 0)));
    t('horario: a mano solo de 10:00 a 20:59', !apPlan.inSendWindow(at(9, 59), true) && apPlan.inSendWindow(at(10, 0), true) && apPlan.inSendWindow(at(20, 59), true) && !apPlan.inSendWindow(at(21, 0), true) && !apPlan.inSendWindow(at(0, 30), true));
    t('horario: el día es el ARGENTINO', apPlan.artParts(new Date('2026-12-11T02:30:00Z')).dayKey === '2026-12-10' && apPlan.artParts(new Date('2026-12-11T02:30:00Z')).hour === 23);
    // recorrido
    const now = new Date('2026-12-10T20:00:00Z'); const ago = (d) => new Date(now.getTime() - d * 86400000);
    const seg = (st) => journey.classify(st, now).segment;
    t('recorrido: segmentos por días desde la última carga', seg({ createdAt: ago(3), deposits: 0 }) === 'nuevo' && seg({ createdAt: ago(300), deposits: 0 }) === 'olvidado' && seg({ createdAt: ago(50), deposits: 2, lastDepositAt: ago(3) }) === 'activo' && seg({ createdAt: ago(50), deposits: 2, lastDepositAt: ago(9) }) === 'enfriando' && seg({ createdAt: ago(50), deposits: 2, lastDepositAt: ago(20) }) === 'inactivo' && seg({ createdAt: ago(200), deposits: 2, lastDepositAt: ago(40) }) === 'perdido' && seg({ createdAt: ago(300), deposits: 2, lastDepositAt: ago(100) }) === 'lejano');
    const autos = journey.STEPS.filter((s) => s.auto);
    t('recorrido: solo 2 pasos pueden salir solos y ninguno tiene regalo', autos.length === 2 && autos.every((s) => s.gift.type === 'none' && s.segment === 'nuevo'));
    t('recorrido: ningún texto promete % ni $', journey.STEPS.every((s) => !/[%$]/.test(s.title + s.text)));
    let thr = 0; for (const s of journey.STEPS.filter((x) => !x.auto)) { try { journey.batchBody(s, ['a']); } catch (_) { thr++; } }
    t('recorrido: batchBody se NIEGA a armar un paso con regalo', thr === journey.STEPS.length - 2 && journey.batchBody(autos[0], ['a']).giftType === 'none' && journey.batchBody(autos[0], ['a']).amount === 0);
    t('recorrido: toda sugerencia de % queda en 30 o menos', journey.STEPS.every((s) => { const p = journey.pickStep({ createdAt: ago(400), deposits: s.segment === 'nuevo' ? 0 : 3, lastDepositAt: ago(s.day), avgDeposit: 20000 }, now); return s.segment === 'nuevo' || (p && p.step.id === s.id && (p.giftType !== 'percent' || p.amount <= 30)); }));
    t('recorrido: el paso se ofrece 3 días y después no', !!journey.pickStep({ createdAt: ago(400), deposits: 1, lastDepositAt: ago(9) }, now) && !journey.pickStep({ createdAt: ago(400), deposits: 1, lastDepositAt: ago(10) }, now) && !journey.pickStep({ createdAt: ago(400), deposits: 1, lastDepositAt: ago(3) }, now));
    // revisión
    const M = (o) => Object.assign({ week: { from: 'a', to: 'b' }, deposits: { users: 100, count: 200, amount: 1000000, prevUsers: 90 }, repeatRate: 0.5, prevRepeatRate: 0.5, giftRatio: 0.1, gifts: { regalos: 1, depositos: 10 }, journey: { targets: 0, converted: 0, steps: {} }, campaigns: { targets: 0, converted: 0 }, refunds: {}, app: { depositors30: 10, withApp: 9, appPct: 0.9 }, newRegs: 5, firstDeposits: 3, totalUsers: 1000 }, o);
    t('revisión: frenar / impulsar / mantener', weekly.review(M({ giftRatio: 0.25 })).verdict === 'frenar' && weekly.review(M({ repeatRate: 0.4, prevRepeatRate: 0.5 })).verdict === 'impulsar' && weekly.review(M({})).verdict === 'mantener' && weekly.review(M({ giftRatio: 0.18, repeatRate: 0.4 })).verdict === 'mantener');
    t('revisión: el informe dice que no cambia nada sola', /no cambia nada sola/.test(weekly.reportText({ at: 'x', metrics: M({}), review: weekly.review(M({})) })) && weekly.reportText(null) === 'Todavía no hay revisión semanal.');
  }
  // ================= 3. Llaves APAGADAS =================
  {
    const W = mkWorld(); for (let i = 0; i < 40; i++) W.user(i);
    const I = boot(W);
    let all404 = true, all403 = true, all401 = true;
    for (const k of ROUTES) {
      const r = await I.call(k, { user: ADMIN, body: { dayKey: DAY, monthlyCap: 5, journeyAuto: true }, query: { step: 'new-1' } }); if (!(r.code === 404 && r.body.code === 'FEATURE_OFF')) all404 = false;
      for (const u of [CAJA, RET, COM]) { const r2 = await I.call(k, { user: u }); if (r2.code !== 403) all403 = false; }
      const r3 = await I.call(k, {}); if (r3.code !== 401) all401 = false;
    }
    t('apagadas: las 9 rutas dan 404 FEATURE_OFF al admin general', all404);
    t('apagadas: el resto del panel recibe 403 (lista de permitidos) y sin sesión 401', all403 && all401);
    const q0 = W.qlog.length;
    const r1 = await I.X._apTick(), r2 = await I.X._ncJourneyTick(), r3 = await I.X._wrTick(); await I.X._anFlagWatch();
    const r4 = await I.X._apTick({ force: true, by: 'jefe' });
    t('apagadas: los motores salen sin hacer nada', r1.skipped === 'off' && r2.skipped === 'off' && r3.skipped === 'off' && r4.skipped === 'off');
    t('apagadas: ni una consulta, ni una escritura, ni un lote', W.qlog.length === q0 && W.created.length === 0 && W.cfgWrites.length === 0 && [W.AutoNoticeLog, W.NotifBatch, W.User, W.ScheduledCampaign].every((c) => c.writes === 0) && W.fresh === ROUTES.filter((k) => /skip|run|PUT/.test(k)).length);
  }
  // ================= 4. PILOTO prendido =================
  const pilot = async (src, setup) => {
    const W = mkWorld('2026-12-10T22:05:00Z'); W.flags.autopilot = true;
    for (let i = 0; i < 400; i++) W.user(i);
    if (setup) await setup(W);
    const I1 = boot(W, src), I2 = boot(W, src);
    return { W, I1, I2 };
  };
  {
    const { W, I1, I2 } = await pilot(null, (w) => {
      w.User.rows[0].fcmTokenContext = 'browser'; w.User.rows[1].notifPermission = 'denied'; w.User.rows[2].isBlocked = true; w.User.rows[3].fcmToken = null; w.User.rows[4].isActive = false;
      // u5..u7: ya recibieron un lote HOY (a mano); u8..u9: llegaron al tope del mes (8 lotes este mes)
      w.NotifBatch.rows.push({ id: 'm1', sentBy: 'jefe', sentAt: new Date('2026-12-10T15:00:00Z'), isPublic: false, sendDone: true, recipients: [5, 6, 7].map((i) => ({ userId: 'u' + i, delivery: 'push' })) });
      for (let k = 1; k <= 8; k++) w.NotifBatch.rows.push({ id: 'c' + k, sentBy: 'jefe', sentAt: new Date(`2026-12-0${k}T15:00:00Z`), isPublic: false, sendDone: true, recipients: [8, 9].map((i) => ({ userId: 'u' + i, delivery: 'push' })) });
      w.NotifBatch.rows.push({ id: 'old', sentBy: 'jefe', sentAt: new Date('2026-11-20T15:00:00Z'), isPublic: false, sendDone: true, recipients: w.User.rows.map((u) => ({ userId: u.id, delivery: 'push' })) }); // el mes pasado no cuenta
    });
    const exp = W.User.rows.filter((u) => inGroup(u.id) && ![0, 1, 2, 3, 4, 5, 6, 7, 8, 9].includes(Number(u.id.slice(1)))).map((u) => u.username).sort();
    const [a, b] = await Promise.all([I1.X._apTick(), I2.X._apTick()]);
    const st = [a, b].map((x) => x.status || x.skipped).sort().join();
    t('piloto: dos instancias a la vez ⇒ UNA manda y la otra sale', /^(busy|claimed),sent$/.test(st) && W.created.length === 1);
    const body = W.created[0].body, log = W.AutoNoticeLog.rows[0];
    t('piloto: el lote es SIN regalo, por lista, y lo firma el piloto', body.giftType === 'none' && body.amount === 0 && body.mode === 'window' && body.audienceType === 'list' && W.created[0].user.username === 'sistema:piloto' && W.created[0].user.role === 'admin' && W.gifts === 0);
    t('piloto: destinatarios = su grupo, con app, sin lote hoy y bajo el tope del mes', JSON.stringify(body.usernames.slice().sort()) === JSON.stringify(exp) && exp.length > 50);
    t('piloto: el texto es el del plan del día', body.title === apPlan.dayItem(DAY, { cap: 8 }).title && body.message === apPlan.dayItem(DAY, { cap: 8 }).message && /^Piloto · 10\/12/.test(body.name));
    const c = log.detail.counts;
    t('piloto: el registro dice qué decidió y por qué (cuentas de cada filtro)', log.key === 'ap-' + DAY && log.status === 'sent' && log.recipients === exp.length && log.batchIds.length === 1 && c.scanned === 398 && c.group === W.User.rows.filter((u) => inGroup(u.id) && !u.isBlocked && u.isActive).length && c.noApp + c.monthCapped + c.dayCapped + c.recipients === c.group && c.recipients === exp.length);
    W.clock.set('2026-12-10T22:30:00Z');
    const again = [await I1.X._apTick(), await I2.X._apTick(), await I1.X._apTick({ force: true, by: 'jefe' })];
    t('piloto: el mismo día no vuelve a salir (ni a mano)', /^done,(done|claimed),claimed$/.test(again.map((x) => x.skipped).join()) && W.created.length === 1);
    const rr = await I2.call('POST /api/admin/cronograma-autopilot/run-today', { user: ADMIN });
    t('piloto: "mandar ahora" con el día ya decidido ⇒ 409', rr.code === 409 && W.created.length === 1);
    t('piloto: todas las lecturas llevaron tope de tiempo', W.qlog.length >= 3 && W.qlog.every((e) => e.maxTimeMS > 0));
    const g = await I1.call('GET /api/admin/cronograma-autopilot', { user: ADMIN });
    t('piloto: el panel ve el plan (2 meses), los topes y el registro', g.code === 200 && g.body.months.length === 2 && g.body.months[0].items.length === 31 && g.body.config.cap === 8 && g.body.config.dailyCap === 1 && g.body.log[0].status === 'sent' && g.body.legacyNotifs === true && !JSON.stringify(g.body).includes('batchIds'));
  }
  {
    // horarios
    const hours = async (iso, force) => { const { W, I1 } = await pilot(); W.clock.set(iso); const r = await I1.X._apTick(force ? { force: true, by: 'jefe' } : undefined); return { r, n: W.created.length, q: W.qlog.length, W, I1 }; };
    const h1 = await hours('2026-12-10T21:59:00Z'), h2 = await hours('2026-12-11T00:00:00Z'), h3 = await hours('2026-12-10T06:00:00Z'), h4 = await hours('2026-12-10T12:59:00Z', true), h5 = await hours('2026-12-10T13:00:00Z', true), h6 = await hours('2026-12-11T00:00:00Z', true);
    t('piloto: fuera de 19–21 h no manda ni consulta', [h1, h2, h3].every((x) => x.r.skipped === 'hours' && x.n === 0 && x.q === 0));
    t('piloto: a mano solo de 10 a 21 h', h4.r.skipped === 'hours' && h4.n === 0 && h5.r.status === 'sent' && h5.n === 1 && h6.r.skipped === 'hours' && h6.n === 0);
    const { W, I1 } = await pilot(); W.clock.set('2026-12-10T12:00:00Z');
    const rr = await I1.call('POST /api/admin/cronograma-autopilot/run-today', { user: ADMIN });
    t('piloto: la ruta "mandar ahora" fuera de horario ⇒ 409 sin tocar nada', rr.code === 409 && W.created.length === 0 && W.AutoNoticeLog.rows.length === 0);
    // el horario se termina a mitad de un envío de varios lotes
    const big = mkWorld('2026-12-10T23:59:30Z'); big.flags.autopilot = true; for (let i = 0; i < 40000; i++) big.user(i);
    big.afterCreate = () => { big.clock.set('2026-12-11T00:00:05Z'); };
    const Ib = boot(big); const rb = await Ib.X._apTick();
    t('piloto: si dan las 21 a mitad del envío, no sale el lote siguiente', big.created.length === 1 && rb.status === 'sent' && /salió una parte/.test(rb.reason) && big.created[0].body.usernames.length === 1000);
  }
  {
    // una persona ya mandó / programó algo hoy
    const day = (h) => new Date(`2026-12-10T${h}:00-03:00`);
    const human = async (camp) => { const { W, I1 } = await pilot(null, (w) => { w.ScheduledCampaign.rows.push(camp); }); const r = await I1.X._apTick(); return { r, W }; };
    const a = await human({ id: 'c1', kind: 'lote', name: 'Promo finde', cancelled: false, payload: { audienceType: 'all' }, parts: [{ runAt: day('20:30'), status: 'scheduled' }] });
    const b = await human({ id: 'c2', kind: 'push', name: 'Aviso', cancelled: false, payload: { segment: 'all' }, parts: [{ runAt: day('11:00'), status: 'sent' }] });
    const c = await human({ id: 'c3', kind: 'push', name: 'A uno', cancelled: false, payload: { segment: 'specific' }, parts: [{ runAt: day('11:00'), status: 'sent' }] });
    const d = await human({ id: 'c4', kind: 'lote', name: 'Cancelada', cancelled: true, payload: { audienceType: 'all' }, parts: [{ runAt: day('20:30'), status: 'scheduled' }] });
    const e = await human({ id: 'c5', kind: 'lote', name: 'Ayer', cancelled: false, payload: { audienceType: 'all' }, parts: [{ runAt: new Date('2026-12-09T20:30:00-03:00'), status: 'sent' }] });
    const f = await human({ id: 'c6', kind: 'lote', name: 'Lista chica', cancelled: false, payload: { audienceType: 'list' }, parts: [{ runAt: day('12:00'), status: 'sent' }] });
    t('piloto: si una persona mandó o programó algo MASIVO hoy, no manda (y lo anota)', a.r.status === 'skipped' && /Promo finde/.test(a.r.reason) && a.W.created.length === 0 && b.r.status === 'skipped' && b.W.created.length === 0 && a.W.AutoNoticeLog.rows[0].status === 'skipped');
    t('piloto: envíos a usuarios puntuales, canceladas o de otro día no lo frenan', [c, d, e, f].every((x) => x.r.status === 'sent' && x.W.created.length === 1));
  }
  {
    // saltear un día a mano
    const { W, I1, I2 } = await pilot(); W.clock.set('2026-12-10T15:00:00Z');
    const bad1 = await I1.call('POST /api/admin/cronograma-autopilot/skip', { user: ADMIN, body: { dayKey: '2026-12-09' } }), bad2 = await I1.call('POST /api/admin/cronograma-autopilot/skip', { user: ADMIN, body: { dayKey: '2027-03-01' } }), bad3 = await I1.call('POST /api/admin/cronograma-autopilot/skip', { user: ADMIN, body: { dayKey: '2026-12-10; x' } });
    const s1 = await I1.call('POST /api/admin/cronograma-autopilot/skip', { user: ADMIN, body: { dayKey: DAY } }), s2 = await I2.call('POST /api/admin/cronograma-autopilot/skip', { user: ADMIN, body: { dayKey: DAY } });
    W.clock.set('2026-12-10T22:05:00Z'); const r1 = await I1.X._apTick(), r2 = await I2.X._apTick();
    t('piloto: saltear valida el día y es una sola fila', bad1.code === 400 && bad2.code === 400 && bad3.code === 400 && s1.code === 200 && s2.code === 409 && W.AutoNoticeLog.rows.length === 1 && W.AutoNoticeLog.rows[0].manual === true && W.AutoNoticeLog.rows[0].by === 'jefe');
    t('piloto: un día salteado no sale por ninguna instancia', r1.skipped === 'claimed' && r2.skipped === 'claimed' && W.created.length === 0);
    const u1 = await I1.call('POST /api/admin/cronograma-autopilot/skip', { user: ADMIN, body: { dayKey: DAY, skip: false } }); const r3 = await I1.X._apTick();
    const u2 = await I1.call('POST /api/admin/cronograma-autopilot/skip', { user: ADMIN, body: { dayKey: DAY, skip: false } });
    t('piloto: "volver a permitir" lo libera; un día ya enviado no se puede liberar', u1.code === 200 && r3.status === 'sent' && W.created.length === 1 && u2.code === 409 && W.AutoNoticeLog.rows.length === 1);
  }
  {
    // FRENO DE MANO
    const a = await pilot(); a.W.cached.autopilot = true; a.W.flags.autopilot = false; // otra instancia la apagó hace menos de 30 s
    const ra = await a.I1.X._apTick();
    t('freno: llave apagada (memoria todavía prendida) ⇒ no manda nada', ra.status === 'cut' && a.W.created.length === 0 && a.W.AutoNoticeLog.rows[0].status === 'cut');
    const b = await pilot(); b.W.freshThrows = true; const rb = await b.I1.X._apTick();
    t('freno: si la llave no se puede leer, no manda', rb.status === 'error' && b.W.created.length === 0);
    // se apaga a mitad de un envío de 3 lotes
    const mk = async (src) => { const W = mkWorld('2026-12-10T22:05:00Z'); W.flags.autopilot = true; for (let i = 0; i < 50000; i++) W.user(i); const I1 = boot(W, src), I2 = boot(W, src); W.afterCreate = () => { if (W.created.length === 1) W.flags.autopilot = false; }; const r = await I1.X._apTick(); return { W, I1, I2, r }; };
    const c = await mk();
    t('freno: apagada a mitad del envío ⇒ no sale el lote siguiente', c.W.created.length === 1 && c.r.status === 'cut' && c.W.AutoNoticeLog.rows[0].status === 'cut');
    // GOTEO: el lote siguiente no se crea hasta que el anterior terminó de salir
    { const mkD = async (src) => { const W = mkWorld('2026-12-10T22:05:00Z'); W.flags.autopilot = true; W.noFinish = true; for (let i = 0; i < 50000; i++) W.user(i); const r = await boot(W, src).X._apTick(); return { W, r }; };
      const dr = await mkD();
      t('goteo: si el lote anterior no termina de salir (15 min), NO se crea el siguiente y queda anotado', dr.W.created.length === 1 && dr.r.status === 'sent' && /no terminó de salir/.test(dr.r.reason) && dr.W.drips >= 300 && dr.W.AutoNoticeLog.rows[0].recipients === 1000);
      const dm = await mkD(mut("if (out.batchIds.length && !(await _anWaitBatchDone(out.batchIds[out.batchIds.length - 1], holder))) { out.error = 'el lote anterior no terminó de salir: no se siguió'; break; }", ""));
      t('MUTACIÓN sin el goteo ⇒ se crean todos los lotes juntos (13) sin esperar', dm.W.created.length === 13); }
    // la instancia que recibe el apagado corta lo pendiente en la base
    const d = await pilot(); await d.I1.X._apTick(); d.W.NotifBatch.rows.push({ id: 'manual', sentBy: 'jefe', sentAt: new Date(), isPublic: false, sendDone: false, recipients: [{ userId: 'u1', delivery: null }, { userId: 'u2', delivery: null }] });
    d.W.NotifBatch.rows.find((x) => x.sentBy === 'sistema:piloto').recipients[0].delivery = 'push';
    // #238c (N1): 12 días FUTUROS salteados a mano no pueden tapar la fila de hoy (antes ocupaban el cupo y el corte no tocaba nada)
    const apRow = d.W.AutoNoticeLog.rows[0]; for (let i = 1; i <= 12; i++) d.W.AutoNoticeLog.rows.unshift({ key: 'ap-fut' + i, feature: 'autopilot', kind: 'send', status: 'skipped', dayKey: new Date(Date.now() + i * 86400000 - 3 * 3600000).toISOString().slice(0, 10), batchIds: [] });
    const before = pend(d.W); d.W.flags.autopilot = false;
    await d.I2.hooks[0]({ changed: ['autopilot'], after: { autopilot: false } }, 'jefe');
    const pb = d.W.NotifBatch.rows.find((x) => x.sentBy === 'sistema:piloto');
    t('freno: apagar la llave CORTA en la base los destinatarios pendientes del piloto (los entregados y los lotes a mano no se tocan)', before > 50 && pend(d.W) === 2 && pb.recipients[0].delivery === 'push' && pb.recipients.slice(1).every((r) => r.delivery === 'cut') && apRow.key && d.W.AutoNoticeLog.rows.find((x) => x.key === apRow.key).status === 'cut' && /jefe/.test(d.W.AutoNoticeLog.rows.find((x) => x.key === apRow.key).reason));
    { const k = await pilot(); await k.I1.X._apTick(); k.W.flags.autopilot = false; k.W.cutFails = 2; const n = await k.I1.X._anCut('autopilot', 'prueba');
      t('freno: un intento de corte que se cuelga se abandona y se reintenta (con tope de tiempo por intento)', n === 1 && pend(k.W) === 0 && k.W.cutTries === 4 && /maxTimeMS: AN_CUT_TRY_MS/.test(BLOCK));
      const k2 = await pilot(); await k2.I1.X._apTick(); k2.W.cutFails = 99; const n2 = await k2.I1.X._anCut('autopilot', 'prueba');
      t('freno: si el corte no entra tras 4 intentos, queda en el log como error y devuelve 0 (lo repiten los barridos)', n2 === 0 && pend(k2.W) > 50 && k2.W.cutTries === 4 && k2.W.logs.some((l) => /^ERR .*NO se pudo cortar/.test(l))); }
    t('freno: el barrido se repite a los ~35 s y ~70 s', d.I2.later.map((x) => x.ms).join() === '35000,70000,180000');
    // el barrido diferido NO corta si la volvieron a prender
    const e = await pilot(); await e.I1.X._apTick(); e.W.flags.autopilot = false; await e.I1.hooks[0]({ changed: ['autopilot'], after: { autopilot: false } }, 'jefe');
    e.W.flags.autopilot = true; e.W.NotifBatch.rows.push({ id: 'nuevo', sentBy: 'sistema:piloto', sentAt: new Date(), isPublic: false, sendDone: false, recipients: [{ userId: 'u1', delivery: null }] });
    for (const l of e.I1.later) await l.fn(); await new Promise((r) => setTimeout(r, 5));
    t('freno: el barrido diferido no corta si la llave se volvió a prender', pend(e.W) === 1);
    // cada instancia corta sola cuando VE pasar la llave de prendida a apagada
    const f = await pilot(); await f.I1.X._apTick(); await f.I2.X._anFlagWatch(); const p0 = pend(f.W); f.W.flags.autopilot = false; await f.I2.X._anFlagWatch();
    t('freno: otra instancia que ve apagarse la llave corta por su cuenta', p0 > 50 && pend(f.W) === 0);
    const g = await pilot(); g.W.flags.autopilot = false; g.W.NotifBatch.rows.push({ id: 'x', sentBy: 'sistema:piloto', sentAt: new Date(), isPublic: false, sendDone: false, recipients: [{ userId: 'u1', delivery: null }] }); const w0 = g.W.NotifBatch.writes; await g.I1.X._anFlagWatch(); await g.I1.X._anFlagWatch();
    t('freno: apagada desde el arranque, el vigía no hace nada', g.W.NotifBatch.writes === w0 && g.W.qlog.length === 0);
    const h = await pilot(); await h.I1.X._apTick(); h.W.flags.autopilot = false; await h.I1.hooks[0]({ changed: ['notifCenter'], after: { notifCenter: false } }, 'jefe');
    t('freno: apagar la OTRA llave no corta al piloto', pend(h.W) > 50);
    // MUTACIONES
    const m1 = await mk(mut("if (!on) { out.cut = 'la llave se apagó durante el envío'; break; }", "if (!on) { /* mutación */ }"));
    t('MUTACIÓN sin releer la llave antes de cada lote ⇒ siguen saliendo lotes con la llave apagada', m1.W.created.length === 13);
    const m2 = await pilot(mut("{ $set: { 'recipients.$[p].delivery': 'cut', 'recipients.$[p].deliveryAt': now } }", "{ $set: { 'x.$[p].delivery': 'cut' } }")); await m2.I1.X._apTick(); m2.W.flags.autopilot = false; await m2.I1.hooks[0]({ changed: ['autopilot'], after: { autopilot: false } }, 'jefe');
    t('MUTACIÓN sin el corte en la base ⇒ los pendientes siguen en la cola', pend(m2.W) > 50);
  }
  {
    // fallas de lectura ⇒ no se manda
    const a = await pilot(null, (w) => { w.fail['NotifBatch.aggregate'] = true; }); const ra = await a.I1.X._apTick();
    const b = await pilot(null, (w) => { w.cfgDown = true; }); const rb = await b.I1.X._apTick();
    const c = await pilot(null, (w) => { w.fail['ScheduledCampaign.find'] = true; }); const rc = await c.I1.X._apTick();
    const d = await pilot(null, (w) => { w.createFail = true; }); const rd = await d.I1.X._apTick();
    t('fallas: sin las cuentas de lotes, sin configuración o sin el Cronograma ⇒ no manda y lo anota', [a, b, c].every((x) => x.W.created.length === 0 && x.W.AutoNoticeLog.rows[0].status === 'error') && ra.status === 'error' && rb.status === 'error' && rc.status === 'error');
    t('fallas: si el lote no se puede crear queda como error, y ese día no se reintenta', rd.status === 'error' && d.W.created.length === 1 && (await d.I2.X._apTick()).skipped === 'claimed' && d.W.created.length === 1);
    const e = await pilot(null, (w) => { w.fail['AutoNoticeLog.create'] = true; }); const re = await e.I1.X._apTick();
    t('fallas: sin el candado no se manda', !!re.error && e.W.created.length === 0);
    // topes
    const f = await pilot(null, (w) => { w.cfg.notifcenter = { monthlyCap: 3 }; for (let k = 1; k <= 3; k++) w.NotifBatch.rows.push({ id: 'k' + k, sentBy: 'jefe', sentAt: new Date(`2026-12-0${k}T15:00:00Z`), isPublic: false, sendDone: true, recipients: w.User.rows.slice(0, 200).map((u) => ({ userId: u.id, delivery: 'push' })) }); }); await f.I1.X._apTick();
    const fItem = apPlan.dayItem(DAY, { cap: 3 });
    t('topes: con tope 3 por mes, quien ya recibió 3 lotes queda afuera', f.W.created.length === 1 && f.W.AutoNoticeLog.rows[0].detail.counts.monthCapped > 5 && f.W.AutoNoticeLog.rows[0].detail.dropped === 0 && f.W.created[0].body.usernames.every((n) => Number(n.slice(3)) >= 200) && f.W.created[0].body.usernames.every((n) => apPlan.rotGroupOf('u' + n.slice(3), fItem.groups) === fItem.group));
    const g = mkWorld('2026-12-10T22:05:00Z', { maxRecipients: 7000 }); g.flags.autopilot = true; for (let i = 0; i < 60000; i++) g.user(i); const Ig = boot(g); await Ig.X._apTick();
    t('topes: el motor no pasa del máximo de destinatarios por día (en lotes de 1000, de a uno)', g.created.length === 7 && g.created.every((c) => c.body.usernames.length === 1000) && g.drips === 6 && g.AutoNoticeLog.rows[0].detail.counts.overMax > 0 && recips(g) === 7000);
    const h = await pilot(null, (w) => { w.User.rows.forEach((u) => { u.fcmTokenContext = 'browser'; }); }); const rh = await h.I1.X._apTick();
    t('topes: si no queda nadie, no crea ningún lote y lo anota', rh.status === 'skipped' && h.W.created.length === 0);
    // MUTACIONES
    const mClaim = await pilot(mut("catch (e) { if (e && e.code === 11000) return false; throw e; }", "catch (e) { return true; }")); await Promise.all([mClaim.I1.X._apTick(), mClaim.I2.X._apTick()]);
    const okC = await pilot(); const cc = [await okC.I1.X._anClaim('zz', 'autopilot', DAY, 'a'), await okC.I2.X._anClaim('zz', 'autopilot', DAY, 'b')], mc = [await mClaim.I1.X._anClaim('zz', 'autopilot', DAY, 'a'), await mClaim.I2.X._anClaim('zz', 'autopilot', DAY, 'b')];
    t('candado del día: el segundo que lo pide no lo consigue; MUTACIÓN (E11000 = sigue) ⇒ lo consiguen los dos', cc.join() === 'true,false' && mc.join() === 'true,true' && mClaim.W.created.length === 1);
    const mHours = await pilot(mut("if (!apPlan.inSendWindow(now, force)) return { skipped: 'hours' };\n  if (!force && _apDoneDay === today)", "if (!force && _apDoneDay === today)")); mHours.W.clock.set('2026-12-10T06:00:00Z'); const rmh = await mHours.I1.X._apTick();
    t('MUTACIÓN sin el horario del motor ⇒ a las 3 de la mañana llega hasta el envío (lo frena el segundo control)', rmh.skipped !== 'hours' && mHours.W.created.length === 0 && mHours.W.AutoNoticeLog.rows.length === 1);
    const mDay = await pilot(mut("users = users.filter((u) => ((counts.get(u.id) || {}).d || 0) < apPlan.DAILY_CAP);", ""), (w) => { w.NotifBatch.rows.push({ id: 'm1', sentBy: 'jefe', sentAt: new Date('2026-12-10T15:00:00Z'), isPublic: false, sendDone: true, recipients: w.User.rows.map((u) => ({ userId: u.id, delivery: 'push' })) }); }); await mDay.I1.X._apTick();
    const okDay = await pilot(null, (w) => { w.NotifBatch.rows.push({ id: 'm1', sentBy: 'jefe', sentAt: new Date('2026-12-10T15:00:00Z'), isPublic: false, sendDone: true, recipients: w.User.rows.map((u) => ({ userId: u.id, delivery: 'push' })) }); }); await okDay.I1.X._apTick();
    t('tope de 1 por día: no manda; MUTACIÓN sin el filtro inicial ⇒ lo frena igual el recuento de antes de cada lote (y el registro lo muestra)', okDay.W.created.length === 0 && okDay.W.AutoNoticeLog.rows[0].detail.counts.dayCapped > 50 && mDay.W.created.length === 0 && mDay.W.AutoNoticeLog.rows[0].detail.counts.dayCapped === 0 && mDay.W.AutoNoticeLog.rows[0].detail.dropped > 50);
    const mGift = await pilot(mut("{ audienceType: 'list', usernames: part.map((u) => u.username), mode: 'window', giftType: 'none', amount: 0, validHours: 24 }", "{ audienceType: 'list', usernames: part.map((u) => u.username), mode: 'window', validHours: 24 }, body"));
    await sendRaw(mGift, { name: 'n', title: 't', message: 'mensaje', giftType: 'percent', amount: 100 }, [{ id: 'u1', username: 'cli1' }]);
    const okGift = await pilot(); await sendRaw(okGift, { name: 'n', title: 't', message: 'mensaje', giftType: 'percent', amount: 100, applyMode: 'auto', mode: 'code', audienceType: 'all' }, [{ id: 'u1', username: 'cli1' }]);
    const gb = okGift.W.created[0].body;
    t('regalo: aunque le pasen un body con regalo, el lote sale SIN regalo y por lista', okGift.W.gifts === 0 && gb.giftType === 'none' && gb.amount === 0 && gb.mode === 'window' && gb.audienceType === 'list' && !('applyMode' in gb));
    t('MUTACIÓN dejando pasar el body ⇒ se crearía un lote con regalo', mGift.W.gifts === 1);
    const mRole = boot(Object.assign(mkWorld(), { flags: { autopilot: true, notifCenter: true } }), mut("if (!_isGeneralAdminReq(req)) return res.status(403).json({ error: 'Solo el administrador general.' });\n  let on;", "let on;"));
    t('MUTACIÓN sin el control de rol ⇒ un cajero entra a las rutas', (await mRole.call('GET /api/admin/cronograma-autopilot', { user: CAJA })).code === 200 && (await boot(Object.assign(mkWorld(), { flags: { autopilot: true } })).call('GET /api/admin/cronograma-autopilot', { user: CAJA })).code === 403);
  }
  // ================= 5. CENTRO DE AVISOS =================
  const centro = async (src, setup) => {
    const W = mkWorld('2026-12-10T20:30:00Z'); W.flags.notifCenter = true; // 17:30 hora argentina
    const now = W.clock.t; const ago = (d) => new Date(now - d * 86400000);
    const dep = (uid, d, amt) => W.Transaction.rows.push({ userId: uid, type: 'deposit', status: 'completed', amount: amt || 10000, timestamp: ago(d) });
    for (let i = 0; i < 30; i++) W.user('n' + i, { createdAt: ago(1) });                          // nuevos, día 1
    for (let i = 0; i < 10; i++) W.user('t' + i, { createdAt: ago(10) });                         // nuevos, día 10
    for (let i = 0; i < 5; i++) W.user('x' + i, { createdAt: ago(5) });                           // nuevos sin paso hoy
    for (let i = 0; i < 20; i++) { W.user('c' + i, { createdAt: ago(100) }); dep('uc' + i, 7); }  // enfriando día 7 (con regalo sugerido)
    for (let i = 0; i < 6; i++) { W.user('f' + i, { createdAt: ago(100) }); dep('uf' + i, 21, i < 3 ? 5000 : 80000); } // inactivo 21: fichas por valor
    for (let i = 0; i < 8; i++) { W.user('a' + i, { createdAt: ago(100) }); dep('ua' + i, 2); }   // activos
    W.User.rows.find((u) => u.id === 'un0').fcmToken = null; W.User.rows.find((u) => u.id === 'un0').fcmTokenContext = null; // sin avisos
    W.User.rows.find((u) => u.id === 'un1').notifPermission = 'denied';
    W.NotifBatch.rows.push({ id: 'r1', sentBy: 'jefe', sentAt: ago(1), isPublic: false, sendDone: true, recipients: ['un2', 'uc0', 'uc1'].map((id) => ({ userId: id, delivery: 'push' })) }); // lote reciente
    if (setup) await setup(W);
    return { W, I1: boot(W, src), I2: boot(W, src) };
  };
  {
    const { W, I1, I2 } = await centro();
    const g = await I1.call('GET /api/admin/notif-center', { user: ADMIN });
    const td = Object.fromEntries(g.body.preview.today.map((x) => [x.id, x]));
    t('centro: segmentos de hoy', g.code === 200 && g.body.preview.segments.nuevo === 45 && g.body.preview.segments.enfriando === 20 && g.body.preview.segments.inactivo === 6 && g.body.preview.segments.activo === 8 && g.body.preview.total === 79);
    t('centro: lo que toca hoy, con quién queda afuera y por qué', td['new-1'].n === 27 && td['new-1'].auto === true && td['new-1'].excluded.recent === 1 && td['new-1'].excluded.noChannel === 2 && td['new-10'].n === 10 && td['cool-7'].n === 18 && td['cool-7'].auto === false && td['cool-7'].excluded.recent === 2 && td['inact-21'].n === 6);
    t('centro: de fábrica el tilde está APAGADO y el tope es 8', g.body.config.journeyAuto === false && g.body.config.monthlyCap === 8 && g.body.config.dailyCap === 1);
    const q1 = W.qlog.length; await I1.call('GET /api/admin/notif-center', { user: ADMIN }); const q2 = W.qlog.length; await I1.call('GET /api/admin/notif-center', { user: ADMIN, query: { refresh: '1' } });
    t('centro: la foto se guarda 10 minutos (abrir de nuevo no recalcula; "refrescar" a lo sumo una vez por minuto)', q2 - q1 === 1 && W.qlog.length - q2 === 1);
    const su = await I1.call('GET /api/admin/notif-center/step-users', { user: ADMIN, query: { step: 'cool-7' } }), sf = await I1.call('GET /api/admin/notif-center/step-users', { user: ADMIN, query: { step: 'inact-21' } }), sx = await I1.call('GET /api/admin/notif-center/step-users', { user: ADMIN, query: { step: 'nope' } });
    t('centro: la lista de un paso con regalo es SOLO una lista (no crea nada)', su.code === 200 && su.body.count === 18 && su.body.usernames.length === 18 && /30%/.test(su.body.step.suggest) && su.body.suggestName === 'Recorrido · Te extrañamos · 7 días' && sx.code === 400 && W.created.length === 0 && W.NotifBatch.rows.length === 1);
    t('centro: fichas sugeridas según el valor del cliente', sf.body.byAmount && sf.body.byAmount['2000'].length === 3 && sf.body.byAmount['10000'].length === 3);
    // tilde apagado ⇒ el motor no manda
    const r0 = await I1.X._ncJourneyTick(); const rr0 = await I1.call('POST /api/admin/notif-center/run', { user: ADMIN });
    t('centro: con el tilde apagado no sale nada (ni a mano) y no queda tomada la fila del día', r0.skipped === 'auto_off' && rr0.code === 409 && W.created.length === 0 && W.AutoNoticeLog.rows.length === 0);
    // PUT
    const p1 = await I1.call('PUT /api/admin/notif-center', { user: ADMIN, body: { monthlyCap: 1 } }), p2 = await I1.call('PUT /api/admin/notif-center', { user: ADMIN, body: { monthlyCap: 40 } }), p3 = await I1.call('PUT /api/admin/notif-center', { user: ADMIN, body: { journeyAuto: 'si' } });
    const p4 = await I1.call('PUT /api/admin/notif-center', { user: ADMIN, body: { monthlyCap: 6, journeyAuto: true } });
    t('centro: guardar valida el tope (2 a 31) y el tilde', p1.code === 400 && p2.code === 400 && p3.code === 400 && p4.code === 200 && W.cfg.notifcenter.monthlyCap === 6 && W.cfg.notifcenter.journeyAuto === true && W.cfg.notifcenter.updatedBy === 'jefe');
    // tilde prendido ⇒ sale UNA vez, solo los pasos sin regalo
    const [a, b] = await Promise.all([I1.X._ncJourneyTick(), I2.X._ncJourneyTick()]);
    const names = W.created.map((c) => c.body.name).sort();
    t('centro: dos instancias ⇒ los avisos sin regalo salen UNA vez', /^(busy|claimed),sent$/.test([a, b].map((x) => x.status || x.skipped).sort().join()) && W.created.length === 2 && names.join() === 'Recorrido · Bienvenida día 1,Recorrido · Recordatorio día 10');
    t('centro: NUNCA sale solo un paso con regalo', W.created.every((c) => c.body.giftType === 'none' && c.body.amount === 0 && c.user.username === 'sistema:centro-avisos') && W.gifts === 0 && !W.created.some((c) => c.body.usernames.some((n) => /^cli[cf]/.test(n))));
    const b1 = W.created.find((c) => /día 1$/.test(c.body.name)).body;
    t('centro: a los nuevos del día 1, menos los sin avisos y los que ya recibieron un lote', b1.usernames.length === 27 && !b1.usernames.includes('clin0') && !b1.usernames.includes('clin1') && !b1.usernames.includes('clin2'));
    const lg = W.AutoNoticeLog.rows.find((l) => l.key === 'nc-' + DAY);
    t('centro: queda registrado paso por paso', lg.status === 'sent' && lg.recipients === 37 && lg.detail.steps.length === 2 && lg.detail.steps.every((s) => s.sent === s.candidates));
    W.clock.set('2026-12-10T21:00:00Z'); const again = await I2.X._ncJourneyTick(); const again2 = await I1.call('POST /api/admin/notif-center/run', { user: ADMIN });
    t('centro: el mismo día no vuelve a salir', (again.skipped === 'done' || again.skipped === 'claimed') && again2.code === 409 && W.created.length === 2);
    // apagar el tilde corta lo pendiente
    const p0 = pend(W); const off = await I1.call('PUT /api/admin/notif-center', { user: ADMIN, body: { journeyAuto: false } });
    t('centro: apagar el tilde corta lo que estaba saliendo', p0 === 37 && off.code === 200 && off.body.cut === 2 && pend(W) === 0);
    t('centro: todas las lecturas llevaron tope de tiempo', W.qlog.every((e) => e.maxTimeMS > 0));
  }
  {
    const hh = async (iso, force) => { const { W, I1 } = await centro(null, (w) => { w.cfg.notifcenter = { journeyAuto: true }; }); W.clock.set(iso); const r = await I1.X._ncJourneyTick(force ? { force: true, by: 'jefe' } : undefined); return { r, n: W.created.length }; };
    const a = await hh('2026-12-10T19:59:00Z'), b = await hh('2026-12-10T22:00:00Z'), c = await hh('2026-12-10T23:40:00Z', true), d = await hh('2026-12-11T01:00:00Z', true);
    t('centro: el motor solo de 17 a 19 h; a mano de 10 a 21 h', a.r.skipped === 'hours' && a.n === 0 && b.r.skipped === 'hours' && b.n === 0 && c.r.status === 'sent' && c.n === 2 && d.r.skipped === 'hours' && d.n === 0);
    const e = await centro(null, (w) => { w.cfg.notifcenter = { journeyAuto: true }; w.cached.notifCenter = true; w.flags.notifCenter = false; }); const re = await e.I1.X._ncJourneyTick();
    const f = await centro(null, (w) => { w.cfg.notifcenter = { journeyAuto: true }; w.cfgDown = true; }); const rf = await f.I1.X._ncJourneyTick();
    const g = await centro(null, (w) => { w.cfg.notifcenter = { journeyAuto: true }; w.fail['Transaction.aggregate'] = true; }); const rg = await g.I1.X._ncJourneyTick();
    t('centro: llave apagada, configuración ilegible o consulta caída ⇒ no manda', re.status === 'cut' && e.W.created.length === 0 && !!rf.error && f.W.created.length === 0 && rg.status === 'error' && g.W.created.length === 0);
    const h = await centro(null, (w) => { w.cfg.notifcenter = { journeyAuto: true }; w.afterCreate = () => { w.cfg.notifcenter = { journeyAuto: false }; }; }); await h.I1.X._ncJourneyTick();
    t('centro: si apagan el tilde a mitad, no sale el paso siguiente', h.W.created.length === 1);
    const m = await centro(mut("if (!g.step.auto) continue; // un paso con regalo NUNCA sale solo", ""), (w) => { w.cfg.notifcenter = { journeyAuto: true }; }); const rm = await m.I1.X._ncJourneyTick();
    t('MUTACIÓN sin el filtro de pasos sin regalo ⇒ el segundo cinturón (batchBody) igual lo frena con error', rm.status === 'error' && m.W.gifts === 0 && m.W.created.every((c) => c.body.giftType === 'none'));
    const m2 = await centro(mut("if (!cfg.journeyAuto) return { skipped: 'auto_off' };", "")); const rm2 = await m2.I1.X._ncJourneyTick();
    t('MUTACIÓN sin mirar el tilde ⇒ el motor toma el día aunque esté apagado', rm2.skipped !== 'auto_off' && m2.W.AutoNoticeLog.rows.length === 1);
  }
  // ================= 6. REVISIÓN SEMANAL =================
  {
    const W = mkWorld('2026-12-07T14:00:00Z'); W.flags.notifCenter = true; // lunes 11:00 hora argentina
    const now = W.clock.t; const ago = (d) => new Date(now - d * 86400000);
    const dep = (uid, d, amt) => W.Transaction.rows.push({ userId: uid, type: 'deposit', status: 'completed', amount: amt || 10000, timestamp: ago(d) });
    for (let i = 0; i < 10; i++) { W.user(i); dep('u' + i, 3); }            // cargaron esta semana
    for (let i = 0; i < 6; i++) dep('u' + i, 10);                           // 6 de ellos también la anterior
    for (let i = 10; i < 14; i++) { W.user(i); dep('u' + i, 10); }          // cargaron solo la anterior
    W.Transaction.rows.push({ userId: 'u1', type: 'bonus', status: 'completed', amount: 30000, timestamp: ago(2) }, { userId: 'u1', type: 'refund', status: 'failed', amount: 99999, timestamp: ago(2) }, { userId: 'u1', type: 'bonus', status: 'completed', amount: 5000, timestamp: ago(9) });
    W.NotifBatch.rows.push({ id: 'j1', name: 'Recorrido · Bienvenida día 1', sentAt: ago(10.5), isPublic: false, recipients: [0, 1, 2, 3, 20, 21].map((i) => ({ userId: 'u' + i })) });
    // H7: regalo = lo que Sorteos llama regalo; ruleta una sola vez (desde los giros); semana por día calendario; goteo = UN lote
    W.Transaction.rows.push({ userId: 'u1', type: 'deposit', status: 'completed', amount: 4000, metadata: { source: 'notif_batch' }, timestamp: ago(3) }, { userId: 'u2', type: 'bonus', status: 'completed', amount: 7000, metadata: { source: 'daily_roulette' }, timestamp: ago(2) },
      { type: 'refund', status: 'completed', amount: 1500, timestamp: ago(4) } /* sin userId */, { userId: 'u1', type: 'bonus', status: 'completed', amount: 88888, timestamp: new Date(now - 3600000) } /* hoy: no entra */, { userId: 'u0', type: 'deposit', status: 'completed', amount: 77777, timestamp: new Date(now - 3600000) });
    W.DailyRouletteSpin.rows.push({ userId: 'u2', status: 'credited', prizeARS: 2500, spunAt: ago(2) }, { userId: 'u3', status: 'won', prizeARS: 999, spunAt: ago(2) }, { userId: 'u3', status: 'credited', prizeARS: 5555, spunAt: ago(9) });
    for (const [n, ids] of [[1, [10, 11]], [2, [12]], [3, [13, 30]]]) W.NotifBatch.rows.push({ id: 'g' + n, name: 'Piloto · 27/11 · Aviso', sentAt: new Date(ago(10.4).getTime() + n * 60000), isPublic: false, recipients: ids.map((i) => ({ userId: 'u' + i })) });
    W.RefundClaim.rows.push({ type: 'daily', amount: 500, claimedAt: ago(1) }, { type: 'daily', amount: 700, claimedAt: ago(2) }, { type: 'weekly', amount: 900, claimedAt: ago(20) });
    const I1 = boot(W), I2 = boot(W);
    const [a, b] = await Promise.all([I1.X._wrTick(), I2.X._wrTick()]);
    const rep = W.cfg.weeklyreview, m = rep && rep.metrics;
    t('revisión: lunes a la mañana, UNA instancia la arma', [a, b].filter((x) => x.report).length === 1 && [a, b].filter((x) => x.skipped === 'claimed').length === 1 && W.cfgWrites.join() === 'weeklyreview');
    t('revisión: métricas de la semana', m.deposits.users === 10 && m.deposits.count === 10 && m.deposits.prevUsers === 10 && Math.abs(m.repeatRate - 0.6) < 1e-9 && m.gifts.regalos === 38000 && m.gifts.ruleta === 2500 && m.gifts.depositos === 100000 && Math.abs(m.giftRatio - 0.38) < 1e-9 && m.campaigns.targets === 5 && m.campaigns.converted === 4 && m.batchesAnalyzed === 2 && m.week.to === '2026-12-06' && m.firstDeposits === 4 && m.journey.targets === 6 && m.journey.converted === 4 && m.refunds.daily.n === 2 && m.refunds.daily.amount === 1200 && !m.refunds.weekly && m.week.from === '2026-11-30');
    t('revisión: recomienda, no aplica nada (solo guarda el informe)', rep.review.verdict === 'frenar' && !('notifcenter' in W.cfg) && W.created.length === 0 && W.User.writes === 0 && W.NotifBatch.writes === 0 && W.AutoNoticeLog.rows[0].key === 'wr-2026-12-07' && W.AutoNoticeLog.rows[0].status === 'done');
    t('revisión: todas las lecturas con tope de tiempo', W.qlog.every((e) => e.maxTimeMS > 0));
    const again = await I2.X._wrTick(); t('revisión: no se repite en la semana', again.skipped === 'done' || again.skipped === 'claimed');
    const f1 = await I1.call('POST /api/admin/weekly-review/run', { user: ADMIN });
    W.clock.set('2026-12-07T14:06:00Z'); const f2 = await I1.call('POST /api/admin/weekly-review/run', { user: ADMIN }); const f3 = await I1.call('POST /api/admin/weekly-review/run', { user: ADMIN });
    t('revisión: a mano, a lo sumo una cada 5 minutos', f1.code === 409 && f2.code === 200 && f2.body.report.forced === true && f3.code === 409);
    const g = await I1.call('GET /api/admin/weekly-review', { user: ADMIN });
    t('revisión: el panel recibe el informe y el texto', g.code === 200 && g.body.report.weekKey === '2026-12-07' && /RECOMENDACIÓN: FRENAR/.test(g.body.text));
    const hh = async (iso) => { const w = mkWorld(iso); w.flags.notifCenter = true; const r = await boot(w).X._wrTick(); return { r, q: w.qlog.length }; };
    const h1 = await hh('2026-12-08T14:00:00Z'), h2 = await hh('2026-12-07T12:59:00Z'), h3 = await hh('2026-12-07T17:00:00Z');
    t('revisión: fuera del lunes 10–14 h no corre ni consulta', [h1, h2, h3].every((x) => x.r.skipped === 'hours' && x.q === 0));
    const e = mkWorld('2026-12-07T14:00:00Z'); e.flags.notifCenter = true; e.fail['Transaction.aggregate'] = true; const re = await boot(e).X._wrTick();
    t('revisión: si una consulta falla no guarda un informe a medias', !!re.error && !e.cfg.weeklyreview && e.AutoNoticeLog.rows[0].status === 'error');
  }
  // ================= 6b. RONDA DE AUDITORÍA (#238b / #239b): H1–H10, (i), (ii) =================
  {
    const big = async (src, n) => { const W = mkWorld('2026-12-10T22:05:00Z'); W.flags.autopilot = true; for (let i = 0; i < (n || 50000); i++) W.user(i); const I1 = boot(W, src), I2 = boot(W, src); return { W, I1, I2 }; };
    const RECOUNT = "part = part.filter((u) => { const c = counts.get(u.id) || {}; return (c.d || 0) < apPlan.DAILY_CAP && (c.m || 0) < cap; });";
    const ROWLIVE = "if (!live) { out.cut = 'cortado: el envío de hoy no se reanuda'; break; }";
    // ---- H1: el tope de 1 por día se vuelve a mirar antes de CADA lote ----
    const h1 = async (src) => { const P = await big(src); P.W.afterCreate = () => { if (P.W.created.length === 1) P.W.NotifBatch.rows.push({ id: 'amano', name: 'a mano', sentBy: 'jefe', sentAt: new P.W.clock.Date(), isPublic: false, sendDone: true, recipients: P.W.User.rows.map((u) => ({ userId: u.id, delivery: 'push' })) }); }; P.r = await P.I1.X._apTick(); return P; };
    const a = await h1();
    t('H1: un lote hecho a mano mientras el piloto gotea ⇒ los lotes siguientes NO les mandan a esos clientes (y queda anotado cuántos se sacaron)', a.W.created.length === 1 && a.r.status === 'sent' && a.W.AutoNoticeLog.rows[0].detail.dropped === 11500 + (a.W.AutoNoticeLog.rows[0].planned - 12500) && a.W.AutoNoticeLog.rows[0].planned > 12000 && a.W.AutoNoticeLog.rows[0].recipients === 1000);
    t('MUTACIÓN sin recontar antes de cada lote ⇒ les manda igual (dos lotes el mismo día)', (await h1(mut(RECOUNT, ''))).W.created.length > 10);
    const h1m = async (src) => { const P = await big(src); P.W.afterCreate = () => { if (P.W.created.length === 1) for (let k = 1; k <= 8; k++) P.W.NotifBatch.rows.push({ id: 'mes' + k, name: 'a mano', sentBy: 'jefe', sentAt: new Date(`2026-12-0${k}T15:00:00Z`), isPublic: false, sendDone: true, recipients: P.W.User.rows.map((u) => ({ userId: u.id, delivery: 'push' })) }); }; P.r = await P.I1.X._apTick(); return P; };
    t('H1: el tope del MES también se vuelve a mirar antes de cada lote; MUTACIÓN sin esa parte ⇒ sigue mandando', (await h1m()).W.created.length === 1 && (await h1m(mut('&& (c.m || 0) < cap; });', '; });'))).W.created.length > 10);
    const mBoth = await pilot(mut(RECOUNT, '').replace("users = users.filter((u) => ((counts.get(u.id) || {}).d || 0) < apPlan.DAILY_CAP);", ''), (w) => { w.NotifBatch.rows.push({ id: 'm1', sentBy: 'jefe', sentAt: new Date('2026-12-10T15:00:00Z'), isPublic: false, sendDone: true, recipients: w.User.rows.map((u) => ({ userId: u.id, delivery: 'push' })) }); }); await mBoth.I1.X._apTick();
    t('MUTACIÓN sin ninguno de los dos controles del tope diario ⇒ le manda a quien ya recibió un lote hoy', mBoth.W.created.length === 1);
    // turno único de envío entre las dos funciones
    const two = async (src) => { const W = mkWorld('2026-12-10T15:00:00Z'); W.flags.autopilot = true; W.flags.notifCenter = true; W.cfg.notifcenter = { journeyAuto: true }; for (let i = 0; i < 400; i++) W.user(i, { createdAt: new Date(W.clock.t - 86400000 - 3600000) }); return { W, I1: boot(W, src), I2: boot(W, src) }; };
    const b = await two(); await b.I1.X._anSlotTake('ap-otro#x', 'autopilot', DAY); // el piloto está mandando en otra instancia
    const rb = await b.I2.X._ncJourneyTick({ force: true, by: 'jefe' }); const rb2 = await b.I2.call('POST /api/admin/notif-center/run', { user: ADMIN }); const rb3 = await b.I1.call('POST /api/admin/cronograma-autopilot/run-today', { user: ADMIN });
    t('H1: con un envío automático en curso, la otra función NO arranca (ni a mano: 409), no toma su día y no manda', rb.skipped === 'busy' && rb2.code === 409 && /otro envío automático/.test(rb2.body.error) && rb3.code === 409 && b.W.created.length === 0 && b.W.AutoNoticeLog.rows.filter((r) => r.kind !== 'lock').length === 0);
    await b.I1.X._anSlotFree('ap-otro#x'); const rb4 = await b.I2.X._ncJourneyTick({ force: true, by: 'jefe' });
    t('H1: cuando el turno se libera, arranca en su próximo pase y lo devuelve al terminar', rb4.status === 'sent' && b.W.created.length === 1 && !b.W.AutoNoticeLog.rows.some((r) => r.key === 'slot-send'));
    const SLOT = "if (!slot) return { skipped: 'busy' };";
    const mb = await two(BLOCK.split(SLOT).join('')); await mb.I1.X._anSlotTake('ap-otro#x', 'autopilot', DAY); await mb.I2.X._ncJourneyTick({ force: true, by: 'jefe' });
    const HOLD = "if (!(await _anSlotHold(holder))) { out.error = 'se perdió el turno de envío; se frenó'; break; }";
    const mb2 = await two(mut(HOLD, '').split(SLOT).join('')); await mb2.I1.X._anSlotTake('ap-otro#x', 'autopilot', DAY); await mb2.I2.X._ncJourneyTick({ force: true, by: 'jefe' });
    t('MUTACIÓN sin pedir el turno ⇒ quema su día, pero el segundo control (sostener el turno antes de cada lote) no lo deja mandar; sin los dos ⇒ manda', BLOCK.split(SLOT).length === 3 && mb.W.created.length === 0 && mb.W.AutoNoticeLog.rows.some((r) => r.key === 'nc-' + DAY) && mb2.W.created.length === 1);
    // las dos a la vez, en instancias distintas
    const c = await two(); const [c1, c2] = await Promise.all([c.I1.X._apTick({ force: true, by: 'a' }), c.I2.X._ncJourneyTick({ force: true, by: 'b' })]);
    const c3 = c1.skipped === 'busy' ? await c.I1.X._apTick({ force: true, by: 'a' }) : await c.I2.X._ncJourneyTick({ force: true, by: 'b' });
    const seenU = {}; for (const bt of c.W.NotifBatch.rows) for (const x of bt.recipients) seenU[x.userId] = (seenU[x.userId] || 0) + 1;
    t('H1: las dos funciones arrancan en el mismo instante ⇒ una manda y la otra sale (no se esperan); al reintentar, nadie recibe dos lotes', [c1, c2].filter((x) => x.skipped === 'busy').length === 1 && [c1, c2].filter((x) => x.status === 'sent').length === 1 && !!c3 && Object.keys(seenU).length === 400 && Object.values(seenU).every((n) => n === 1));
    // turno vencido / robado
    const d = await big(null, 400); await d.I1.X._anSlotTake('viejo#1', 'autopilot', DAY);
    const fresh = await d.I2.X._anSlotTake('nuevo#2', 'autopilot', DAY); d.W.clock.t += 5 * 60000 + 1000; const stale = await d.I2.X._anSlotTake('nuevo#2', 'autopilot', DAY);
    t('turno: uno con latido reciente no se toma; uno sin latido hace 5 min (instancia caída) sí, y el anterior deja de poder mandar', fresh === false && stale === true && (await d.I1.X._anSlotHold('viejo#1')) === false && (await d.I2.X._anSlotHold('nuevo#2')) === true);
    const e = await big(); e.W.afterCreate = () => { if (e.W.created.length === 1) e.W.AutoNoticeLog.rows.find((r) => r.key === 'slot-send').by = 'otro#9'; }; const re = await e.I1.X._apTick();
    t('turno: si el envío pierde el turno a mitad, no crea el lote siguiente', e.W.created.length === 1 && /perdió el turno/.test(re.reason));
    // ---- H2: apagar y volver a prender NO reanuda ----
    const h2 = async (src) => { const P = await big(src); P.W.onDrip = async () => { if (P.W.created.length !== 1 || P.W.done2) return; P.W.done2 = true; P.W.flags.autopilot = false; await P.I2.hooks[0]({ changed: ['autopilot'], after: { autopilot: false } }, 'jefe'); P.W.flags.autopilot = true; }; P.W.noFinish = true; P.W.onDripEnd = () => { P.W.NotifBatch.rows.forEach((x) => { if (!x.recipients.some((r) => r.delivery == null)) x.sendDone = true; }); }; P.r = await P.I1.X._apTick(); return P; };
    const f = await h2(); const fr = f.W.AutoNoticeLog.rows.find((r) => r.key === 'ap-' + DAY);
    t('H2: apagar y volver a prender la llave a mitad del goteo ⇒ el envío de hoy NO se reanuda', f.W.created.length === 1 && f.r.status === 'cut' && fr.status === 'cut' && /jefe/.test(fr.reason) && pend(f.W) === 0);
    t('H2: el registro dice la verdad del corte (previstos, cortados, los que no llegaron a un lote)', fr.planned === 12500 + (fr.planned - 12500) && fr.cut && fr.cut.cut === 1000 && fr.cut.done === 0 && fr.cut.notCreated === fr.planned - 1000 && fr.recipients === 1000);
    const again = [await f.I1.X._apTick(), await f.I2.X._apTick(), await f.I2.X._apTick({ force: true, by: 'jefe' })];
    t('H2: prendida de nuevo, ese día no vuelve a salir por ningún camino', again.every((x) => x.skipped === 'done' || x.skipped === 'claimed') && f.W.created.length === 1);
    t('MUTACIÓN sin releer la fila antes de cada lote ⇒ al volver a prender se crea otro lote', (await h2(mut(ROWLIVE, ''))).W.created.length === 2); // sale UN lote de más (lo corta el chequeo de después de crearlo)
    // corte que llega mientras se está creando un lote (su id todavía no está anotado)
    const g = await big(); g.W.afterCreateAsync = async () => { if (g.W.created.length !== 1) return; g.W.flags.autopilot = false; await g.I2.hooks[0]({ changed: ['autopilot'], after: { autopilot: false } }, 'jefe'); g.W.flags.autopilot = true; }; const rg = await g.I1.X._apTick();
    t('H2: el corte llega justo mientras se crea un lote ⇒ ese lote también se corta y no sale otro', g.W.created.length === 1 && rg.status === 'cut' && pend(g.W) === 0);
    // _anEnd no pisa un corte
    const h = await pilot(); await h.I1.X._anClaim('x1', 'autopilot', DAY, 'motor'); await h.I1.X._anCut('autopilot', 'prueba'); const eh = await h.I1.X._anEnd('x1', 'sent', 'todo bien');
    t('un corte anotado no se pisa: cerrar la fila como "enviado" la deja "cortado" y devuelve lo que la fila dice', h.W.AutoNoticeLog.rows.find((r) => r.key === 'x1').status === 'cut' && eh.status === 'cut' && eh.reason === 'prueba' && /updateOne\(\{ key, status: 'claimed' \}/.test(BLOCK));
    const hm = await pilot(mut("AutoNoticeLog.updateOne({ key, status: 'claimed' }, { $set: Object.assign({ status,", "AutoNoticeLog.updateOne({ key }, { $set: Object.assign({ status,")); await hm.I1.X._anClaim('x1', 'autopilot', DAY, 'motor'); await hm.I1.X._anCut('autopilot', 'prueba'); await hm.I1.X._anEnd('x1', 'sent', 'todo bien');
    t('MUTACIÓN _anEnd sin condición ⇒ pisa el corte', hm.W.AutoNoticeLog.rows.find((r) => r.key === 'x1').status === 'sent');
    // ---- H4: el tilde del recorrido ----
    const tilde = async (src) => { const W = mkWorld('2026-12-10T20:30:00Z'); W.flags.notifCenter = true; W.cfg.notifcenter = { journeyAuto: true }; for (let i = 0; i < 2500; i++) W.user(i, { createdAt: new Date(W.clock.t - 86400000 - 3600000) }); const I1 = boot(W, src), I2 = boot(W, src);
      W.onDrip = async () => { if (W.created.length !== 1 || W.done2) return; W.done2 = true; W.put1 = await I2.call('PUT /api/admin/notif-center', { user: ADMIN, body: { journeyAuto: false } }); W.put2 = await I2.call('PUT /api/admin/notif-center', { user: ADMIN, body: { journeyAuto: true } }); };
      W.noFinish = true; W.onDripEnd = () => { W.NotifBatch.rows.forEach((x) => { if (!x.recipients.some((r) => r.delivery == null)) x.sendDone = true; }); }; const r = await I1.X._ncJourneyTick(); return { W, I1, I2, r }; };
    const k = await tilde(); const kr = k.W.AutoNoticeLog.rows.find((r) => r.key === 'nc-' + DAY);
    t('H2/H4: apagar y volver a prender el TILDE a mitad ⇒ tampoco se reanuda; el PUT repite el corte como la llave', k.W.created.length === 1 && k.r.status === 'cut' && kr.status === 'cut' && /tilde/.test(kr.reason) && k.W.put1.body.cut === 1 && pend(k.W) === 0 && k.I2.later.map((x) => x.ms).join() === '35000,70000,180000' && kr.cut.notCreated === 1500);
    k.W.NotifBatch.rows.push({ id: 'tarde', sentBy: 'sistema:centro-avisos', sentAt: new Date(), isPublic: false, sendDone: false, recipients: [{ userId: 'u1', delivery: null }] }); kr.batchIds.push('tarde');
    for (const l of k.I2.later) await l.fn(); await new Promise((r) => setTimeout(r, 5)); const p1 = pend(k.W);
    k.W.cfg.notifcenter = { journeyAuto: false }; for (const l of k.I2.later) await l.fn(); await new Promise((r) => setTimeout(r, 5));
    t('H4: la repetición del corte del tilde solo corta si el tilde SIGUE apagado', p1 === 1 && pend(k.W) === 0);
    const k2 = await tilde(); k2.W; const t2 = mkWorld('2026-12-10T20:30:00Z'); t2.flags.notifCenter = true; t2.cfg.notifcenter = { journeyAuto: true }; for (let i = 0; i < 2500; i++) t2.user(i, { createdAt: new Date(t2.clock.t - 86400000 - 3600000) }); t2.afterCreate = () => { t2.cfg.notifcenter = { journeyAuto: false }; }; const rt2 = await boot(t2).X._ncJourneyTick();
    t('H4: el tilde se apaga en la base mientras se crea un lote (sin pasar por el PUT) ⇒ el chequeo de después del lote lo corta', t2.created.length === 1 && rt2.status === 'cut' && /tilde/.test(rt2.reason) && pend(t2) === 0);
    // ---- H5 / base caída en el goteo ----
    const h5 = async (src, onDrip) => { const P = await big(src); P.W.onDrip = () => onDrip(P.W); P.r = await P.I1.X._apTick(); return P; };
    const m5 = await h5(null, (w) => { w.freshThrows = true; });
    t('H5: si la llave no se puede LEER a mitad del goteo, frena y lo dice con su texto (no "la llave se apagó")', m5.W.created.length === 1 && m5.r.status === 'sent' && /no se pudo leer la llave; se frenó/.test(m5.r.reason) && !/apag/.test(m5.r.reason));
    t('MUTACIÓN llave ilegible ⇒ seguir', (await h5(mut("catch (_) { out.error = 'no se pudo leer la llave; se frenó'; break; }", 'catch (_) { on = true; }'), (w) => { w.freshThrows = true; })).W.created.length > 10);
    const m6 = await h5(null, (w) => { w.fail['NotifBatch.aggregate'] = true; });
    t('base caída a mitad del goteo (no se pueden leer los lotes de hoy) ⇒ frena', m6.W.created.length === 1 && /no se pudieron leer los lotes/.test(m6.r.reason));
    t('MUTACIÓN base caída ⇒ seguir', (await h5(mut("catch (_) { out.error = 'no se pudieron leer los lotes de hoy; se frenó'; break; }", 'catch (_) { }'), (w) => { w.fail['NotifBatch.aggregate'] = true; })).W.created.length > 10);
    const m7 = await h5(null, (w) => { w.fail['AutoNoticeLog.find'] = true; });
    t('base caída a mitad del goteo (no se puede leer el registro ni sostener el turno) ⇒ frena', m7.W.created.length === 1);
    // ---- H3: avisos que quedaron a medias (instancia caída) + (i) lotes con la firma del sistema que no son del sistema ----
    const o = await pilot(); await o.I1.X._apTick(); const ob = o.W.NotifBatch.rows.find((x) => x.sentBy === 'sistema:piloto'); const nowT = o.W.clock.t;
    ob.recipients[0].delivery = 'sending'; ob.recipients[0].deliveryAt = new Date(nowT - 3 * 60000); ob.recipients[1].delivery = 'sending'; ob.recipients[1].deliveryAt = new Date(nowT - 10000); ob.recipients[2].delivery = 'push';
    o.W.NotifBatch.rows.push({ id: 'impostor', sentBy: 'sistema:piloto', sentAt: new Date(), isPublic: false, sendDone: false, recipients: [{ userId: 'u1', delivery: null }, { userId: 'u2', delivery: null }] });
    o.W.NotifBatch.rows.push({ id: 'ajeno', sentBy: 'jefe', sentAt: new Date(), isPublic: false, sendDone: false, recipients: [{ userId: 'u3', delivery: null }] }); o.W.AutoNoticeLog.rows.find((r) => r.key === 'ap-' + DAY).batchIds.push('ajeno');
    await o.I1.X._anCut('autopilot', 'prueba'); const orow = o.W.AutoNoticeLog.rows.find((r) => r.key === 'ap-' + DAY);
    t('H3: los avisos que estaban "saliendo" también se cortan (uno a medias por una instancia caída ya no se reenvía; uno realmente en vuelo lo pisa el motor al terminar); uno entregado no se toca', ob.recipients[0].delivery === 'cut' && ob.recipients[1].delivery === 'cut' && ob.recipients[2].delivery === 'push' && /arrayFilters: \[\{ 'o\.delivery': 'sending' \}\]/.test(BLOCK) && ob.recipients.slice(3).every((x) => x.delivery === 'cut'));
    t('(i) un lote firmado como el sistema pero que NO está en su registro no se corta; uno del registro firmado por otra persona, tampoco', o.W.NotifBatch.rows.find((x) => x.id === 'impostor').recipients.every((x) => x.delivery == null) && o.W.NotifBatch.rows.find((x) => x.id === 'ajeno').recipients[0].delivery == null);
    t('(i) el corte filtra por firma en la búsqueda Y en cada escritura (los dos filtros, por separado)', BLOCK.includes("const q = { id: { $in: rowIds }, sentBy, sendDone: { $ne: true },") && (BLOCK.match(/NotifBatch\.updateOne\(\{ id, sentBy \}, \{ \$set: \{ 'recipients\.\$\[[po]\]\.delivery': 'cut'/g) || []).length === 2 && !/NotifBatch\.updateOne\(\{ id \}/.test(BLOCK) && !/NotifBatch\.updateMany/.test(BLOCK));
    t('un día que figuraba "enviado" con su último lote todavía saliendo queda "cortado", con las cuentas', orow.status === 'cut' && orow.cut.done === 1 && orow.cut.inFlight === 1 && orow.cut.cut === orow.recipients - 1);
    const om = await pilot(mut("const q = { id: { $in: rowIds }, sentBy, sendDone", "const q = { sentBy, sendDone")); await om.I1.X._apTick(); om.W.NotifBatch.rows.push({ id: 'impostor', sentBy: 'sistema:piloto', sentAt: new Date(), isPublic: false, sendDone: false, recipients: [{ userId: 'u1', delivery: null }] }); await om.I1.X._anCut('autopilot', 'prueba');
    t('MUTACIÓN corte solo por firma ⇒ corta un lote que no es del registro', om.W.NotifBatch.rows.find((x) => x.id === 'impostor').recipients[0].delivery === 'cut');
    // ---- (ii) usernames que solo difieren en mayúsculas ----
    const tw = await pilot(null, (w) => { w.User.rows.push({ id: 'gemelo', username: 'CLI1', role: 'user', isBlocked: false, isActive: true, fcmToken: 't', fcmTokenContext: 'standalone', fcmTokens: [] }); });
    const rtw = await sendRaw(tw, { name: 'n', title: 't', message: 'mensaje' }, [{ id: 'u1', username: 'cli1' }, { id: 'u2', username: 'cli2' }]);
    t('(ii) si existe otro usuario cuyo nombre solo difiere en mayúsculas, ninguno de los dos entra al lote (la lista no distingue mayúsculas)', tw.W.created.length === 1 && JSON.stringify(tw.W.created[0].body.usernames) === '["cli2"]' && rtw.dropped === 1);
    const twm = await pilot(mut('part = await _anListSafe(part);', ''), (w) => { w.User.rows.push({ id: 'gemelo', username: 'CLI1', role: 'user', isBlocked: false, isActive: true }); }); await sendRaw(twm, { name: 'n', title: 't', message: 'mensaje' }, [{ id: 'u1', username: 'cli1' }, { id: 'u2', username: 'cli2' }]);
    t('MUTACIÓN sin ese control ⇒ el username ambiguo entra a la lista', twm.W.created[0].body.usernames.includes('cli1'));
    // ---- M11: avisos bloqueados por el cliente ----
    const den = async (src) => { const P = await pilot(src, (w) => { w.User.rows.filter((u) => inGroup(u.id)).slice(0, 5).forEach((u) => { u.notifPermission = 'denied'; }); }); await P.I1.X._apTick(); return P.W.created[0].body.usernames.filter((n) => P.W.User.rows.find((u) => u.username === n).notifPermission === 'denied').length; };
    t('piloto: a quien bloqueó los avisos no le manda (aunque tenga la app)', (await den()) === 0);
    t('MUTACIÓN sin ese filtro ⇒ les manda', (await den(mut("users = users.filter((u) => _notifChannelOf(u) === 'app' && u.notifPermission !== 'denied');", "users = users.filter((u) => _notifChannelOf(u) === 'app');"))) === 5);
    // ---- H6: más clientes de los que se miran de una vez ----
    const sc = mkWorld('2026-12-10T22:05:00Z'); sc.flags.autopilot = true; for (let i = 0; i < 60010; i++) sc.user(i); const Is = boot(sc);
    const s1 = await Is.X._anScanUsers('autopilot', null, 'id'); await Is.X._apTick(); const srow = sc.AutoNoticeLog.rows.find((r) => r.key === 'ap-' + DAY);
    const s2 = await Is.X._anScanUsers('autopilot', null, 'id');
    t('H6: orden estable y, si hay más de 60.000, la pasada siguiente arranca donde terminó la anterior y da la vuelta', s1.rows.length === 60000 && s1.truncated && s1.rows[0].id === 'u0' && s1.scanLast === sc.User.rows[59999]._id && srow.scanLast === s1.scanLast && srow.detail.counts.scanTruncated === true && s2.rows.length === 60000 && s2.rows[0].id === 'u60000' && s2.rows[9].id === 'u60009' && s2.rows[10].id === 'u0' && s2.truncated && /\.sort\(\{ _id: 1 \}\)\.limit\(n\)/.test(BLOCK));
    // ---- H9 / H10 ----
    const nc = mkWorld('2026-12-10T20:30:00Z'); nc.flags.notifCenter = true; for (let i = 0; i < 50; i++) nc.user(i, { createdAt: new Date(nc.clock.t - 86400000 - 3600000) }); const In = boot(nc);
    await In.X._anClaim('wr-2026-12-07', 'notifCenter', '2026-12-07', 'motor', 'review'); await In.X._anSlotTake('x#1', 'notifCenter', DAY); await In.X._anClaim('nc-2026-12-09', 'notifCenter', '2026-12-09', 'motor');
    const q0 = nc.qlog.filter((x) => x.coll === 'Transaction').length; const [g1, g2] = await Promise.all([In.call('GET /api/admin/notif-center', { user: ADMIN }), In.call('GET /api/admin/notif-center', { user: ADMIN })]);
    t('H9: dos pedidos a la vez con la foto vencida ⇒ UNA sola lectura', g1.code === 200 && g2.code === 200 && nc.qlog.filter((x) => x.coll === 'Transaction').length - q0 === 1);
    t('H10: el registro del Centro no muestra las filas de la revisión semanal ni el turno de envío', g1.body.log.length === 1 && g1.body.log[0].key === 'nc-2026-12-09' && nc.AutoNoticeLog.rows.find((r) => r.key === 'wr-2026-12-07').kind === 'review');
    const cutWr = await In.X._anCut('notifCenter', 'prueba');
    t('H10: cortar el Centro no toca la fila de la revisión semanal ni el turno', nc.AutoNoticeLog.rows.find((r) => r.key === 'wr-2026-12-07').status === 'claimed' && nc.AutoNoticeLog.rows.find((r) => r.key === 'slot-send').status === 'claimed' && nc.AutoNoticeLog.rows.find((r) => r.key === 'nc-2026-12-09').status === 'cut' && cutWr === 0);
    t('H8: el recorrido no dice excluir a los marcados por Alertas de estafa (no lo hace)', !/flagged/.test(read('src/services/retentionJourney.js')) && !/flagged/.test(BLOCK));
    t('H7: la revisión a mano contesta sin esperar al informe (la ruta no queda colgada)', /const r = await _anRouteWait\(_wrTick\(\{ force: true, by: req\.user\.username \}\)\);\s*if \(r && r\.started\) return res\.json\(\{ success: true, started: true \}\);/.test(BLOCK) && /SORTEO_GIFT_TYPES/.test(BLOCK) && /SORTEO_GIFT_SOURCES/.test(BLOCK) && !/WR_GIFT_TX_TYPES/.test(BLOCK));
  }
  // ================= 7. Panel y docs =================
  {
    const html = read('public/adminprivado2026/index.html'), js = read('public/adminprivado2026/admin.js'), asw = read('public/admin-sw.js');
    t('panel: secciones nuevas escondidas de fábrica y solo del admin general', /data-section="notifCenter" data-feature="notifCenter" data-admin-only="1" style="display:none"/.test(html) && /data-section="weeklyReview" data-feature="notifCenter" data-admin-only="1" style="display:none"/.test(html) && /id="apCard" class="card" style="display:none/.test(html));
    const ids = ['notifCenterSection', 'weeklyReviewSection', 'apCard', 'apBody', 'apRunBtn', 'ncWarn', 'ncCap', 'ncAuto', 'ncSaveBtn', 'ncRunBtn', 'ncState', 'ncSegments', 'ncToday', 'ncStepOut', 'ncSteps', 'ncLog', 'wrRunBtn', 'wrBody'];
    t('panel: ids únicos', ids.every((id) => (html.match(new RegExp('id="' + id + '"', 'g')) || []).length === 1));
    const fns = ['loadNotifCenter', 'ncSave', 'ncRunNow', 'loadWeeklyReview', 'wrRunNow', 'wrCopy', 'loadAutopilotCard', 'apRunToday'];
    t('panel: los handlers del HTML existen UNA vez y están en window', fns.every((f) => (js.match(new RegExp('^(async )?function ' + f + '\\(', 'gm')) || []).length === 1 && new RegExp('window\\.' + f + ' = ' + f).test(js)) && ['loadNotifCenter(true)', 'ncSave()', 'ncRunNow()', 'wrRunNow()', 'wrCopy()', 'apRunToday()', 'loadAutopilotCard()'].every((c) => html.includes('onclick="' + c + '"')));
    const jb = js.slice(js.indexOf('// ====== #238 CENTRO DE AVISOS'), js.indexOf('// ====== fin #238/#239 ======'));
    t('panel: ningún dato del server dentro de un onclick; botones por data-*', jb.length > 5000 && !/onclick=/.test(jb) && /data-nc-step="' \+ escapeHtml\(g\.id\)/.test(jb) && /data-ap-skip="' \+ escapeHtml\(i\.dayKey\)/.test(jb));
    t('panel: la tarjeta del piloto no pide nada con la llave apagada o sin ser admin general', /const on = !!\(_featuresCache && _featuresCache\.autopilot === true\) && currentAdmin\?\.role === 'admin';\s*card\.style\.display = on \? '' : 'none';\s*if \(!on\) return;/.test(jb));
    t('panel: entrar a las secciones exige admin general + llave', /if \(section === 'notifCenter' \|\| section === 'weeklyReview'\) \{\s*if \(currentAdmin\?\.role !== 'admin'\)[^}]+\}\s*if \(!_featureOnOrToast\('notifCenter', 'Centro de avisos'\)\) return;/.test(js));
    t('panel: el detalle del lote muestra "cortado"', /u\.delivery === 'cut' \?/.test(js));
    t('panel: versión del SW del panel v110 o más', (Number((/CACHE_VERSION = 'v(\d+)'/.exec(asw) || [])[1]) >= 110));
    t('PWA: no se tocó (sigue en v86)', /CACHE_VERSION = 'v86'/.test(read('public/firebase-messaging-sw.js')));
    const dup = (src) => { const n = {}; (src.match(/^(async )?function [A-Za-z0-9_$]+/gm) || []).forEach((x) => { const k = x.split(' ').pop(); n[k] = (n[k] || 0) + 1; }); return Object.keys(n).filter((k) => n[k] > 1); };
    t('sin funciones duplicadas en server.js ni en admin.js', dup(srv).length === 0 && dup(js).length === 0);
    t('docs: WORKLOG #238 / #239 y ARCHITECTURE', /### 239\./.test(read('WORKLOG.md')) && /### 238\./.test(read('WORKLOG.md')) && /Centro de avisos y Piloto automático \(#238 \/ #239,/.test(read('docs/ARCHITECTURE.md')));
  }
  console.log(bad ? `${bad} FALLARON (${ok} OK)` : `CENTRO DE AVISOS + PILOTO AUTOMÁTICO (#238/#239) OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
