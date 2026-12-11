// #225 SORTEOS (réplica del #271 → #271d de BUFFALOGIROX): ejecuta el bloque de server.js (entre '// ===== #271 SORTEOS' y
// '// ===== fin #271 SORTEOS =====') con modelos, Config y la fachada `plat` simulados, moviendo el reloj. Cubre lo del origen:
// interruptor APAGADO (rutas 404 FEATURE_OFF, GET off:true, motor y aviso quietos), interruptor de adentro, motor (tickets
// correlativos e idempotentes), celular VERIFICADO, inscripción, config ilegible ⇒ no se guarda, sorteos sin "adelantar", semilla
// oculta antes de revelar, ganador uniforme sobre la lista CONGELADA, mes que cerró, SORTEO EXTRA con huella, multicuenta por banco,
// explicación de Soporte, caché, activación y su reinicio.
// PROPIO de esta app (dos plataformas, sin reference que deduplique en la JUGAYGANA vieja):
//   · lo apostado por plataforma (jugaygana.io por lote, la vieja de a uno) y la huella del 1° premio EN ESPERA hasta leer a todos;
//   · PAGO por `plat.creditUserBalance` en las DOS plataformas (reference fija, "REGALO — Premio del sorteo…", rolloverFlow 'sorteo',
//     monto del premio aunque el regalo se unifique con un bono) y en pasos (payTry → credited → Transaction → paid);
//   · falla clara (reintento), `code:'migrating'` (no se movió nada), `ambiguous` / excepción / intento huérfano ⇒ FRENADO +
//     `_alertMoneyAmbiguous`, sin reintento, y resolución del admin general "no entró" (destraba) / "ya entró" (marca sin acreditar);
//   · aviso semanal como lote SIN regalo (`giftType:'none'`, link al sorteo), una vez por día por cliente, sin historias.
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const R = require('../src/services/sorteos');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('// ===== #271 SORTEOS'); const b = src.indexOf('// ===== fin #271 SORTEOS =====');
if (a < 0 || b < 0) throw new Error('bloque no encontrado'); const block = src.slice(a, b);
// --- mocks
function q(data) { const o = { select: () => o, sort: () => o, limit: () => o, skip: () => o, lean: () => o, catch: () => o, then: (res, rej) => Promise.resolve().then(() => (typeof data === 'function' ? data() : data)).then(res, rej) }; return o; }
const store = { entries: [], scores: [], tickets: [], counters: {}, config: {}, pushes: [], notes: [], msgs: [], txs: [], credits: [], batches: [], bank: [], alerts: [], spins: [] };
const flags = { sorteos: false, stories: false }; let cfgReadFails = false; let txFail = 0;
// u1 juega en jugaygana.io (mudado); u2 y u3 siguen en la JUGAYGANA vieja
const users = [{ id: 'u1', username: 'lalodj', role: 'user', platform: 'partner', jugayganaUserId: 111, phone: '', fcmToken: 't', fcmTokenContext: 'standalone', fcmTokens: [] }, { id: 'u2', username: 'juanperez22', role: 'user', platform: 'jugaygana', jugayganaUserId: 222, phone: '+5491155551234', fcmToken: null, fcmTokens: [] }, { id: 'u3', username: 'nuevito', role: 'user', jugayganaUserId: 333, fcmTokens: [] }];
const DEPS = [{ _id: 'u1', n: 4, total: 150000, first: new Date('2026-12-10T15:00:00Z'), username: 'lalodj' }, { _id: 'u2', n: 1, total: 20000, first: new Date('2026-12-12T15:00:00Z'), username: 'juanperez22' }];
const DAYS = [{ _id: { u: 'u1', d: '2026-12-10' }, total: 50000 }, { _id: { u: 'u1', d: '2026-12-11' }, total: 50000 }, { _id: { u: 'u1', d: '2026-12-12' }, total: 50000 }, { _id: { u: 'u2', d: '2026-12-12' }, total: 20000 }];
const Transaction = { aggregate: async (pipe) => { const j = JSON.stringify(pipe); return j.includes('"gifts"') ? [] : j.includes('$dateToString') ? DAYS : DEPS; },
  findOne: (f) => q(() => f.id ? (store.txs.find((t) => t.id === f.id) || null) : f.$or ? (store.txs.find((t) => f.$or.some((o) => (o.id && t.id === o.id) || (o['metadata.sorteoRef'] && t.metadata.sorteoRef === o['metadata.sorteoRef']))) || null) : f['metadata.sorteoRef'] ? (store.txs.find((t) => t.metadata.sorteoRef === f['metadata.sorteoRef']) || null) : (DEPS.some((d) => d._id === f.userId) ? { _id: 1 } : null)),
  create: async (d) => { if (txFail > 0) { txFail--; throw new Error('base caída'); } if (store.txs.some((t) => t.id === d.id)) throw Object.assign(new Error('E11000 id'), { code: 11000 }); store.txs.push(d); return d; }, distinct: async () => ['u1', 'u2', 'u3'] };
const User = { findOne: (f) => q(() => users.find((u) => u.id === f.id) || null),
  find: (f) => q(() => { store.lastUserFind = f; return users.filter((u) => (!f.id || !f.id.$in || f.id.$in.includes(u.id)) && (f.$or ? (u.isBlocked === true || (Array.isArray(u.fraudFlags) && u.fraudFlags.length > 0) || (u.role && u.role !== 'user')) : (u.role === 'user' && !u.isBlocked && !(f.notificationPlan && f.notificationPlan.$ne && u.notificationPlan === f.notificationPlan.$ne)))); }) };
const cmp = (x, y) => (x instanceof Date || y instanceof Date ? new Date(x).getTime() - new Date(y).getTime() : (x < y ? -1 : x > y ? 1 : 0));
const flat = (s, f) => { let o = s; for (const k of Object.keys(f)) if (k.includes('.') && !(k in o)) { if (o === s) o = Object.assign({}, s); o[k] = k.split('.').reduce((x, y) => (x == null ? undefined : x[y]), s); } return o; };
const match = (s0, f) => { const s = flat(s0, f); return Object.keys(f).every((k) => { const v = f[k]; if (k === '$or') return v.some((o) => match(s, o)); if (v && typeof v === 'object' && !(v instanceof Date) && !(v instanceof RegExp)) { if ('$gt' in v && !(s[k] != null && cmp(s[k], v.$gt) > 0)) return false; if ('$gte' in v && !(s[k] != null && cmp(s[k], v.$gte) >= 0)) return false; if ('$lt' in v && !(s[k] != null && cmp(s[k], v.$lt) < 0)) return false; if ('$lte' in v && !(s[k] != null && cmp(s[k], v.$lte) <= 0)) return false; if ('$ne' in v && s[k] === v.$ne) return false; if ('$in' in v && !v.$in.includes(s[k])) return false; if ('$nin' in v && v.$nin.includes(s[k])) return false; return true; } if (v instanceof RegExp) return v.test(String(s[k] || '')); return s[k] === v; }); };
const SorteoEntry = { find: (f) => q(() => store.entries.filter((e) => match(e, f))), countDocuments: async (f) => store.entries.filter((e) => match(e, f)).length, distinct: async (fld, f) => store.entries.filter((e) => match(e, f)).map((e) => e[fld]),
  findOneAndUpdate: (f, u) => q(() => { let e = store.entries.find((x) => x.userId === f.userId && x.key === f.key); if (!e) { e = Object.assign({}, f, u.$setOnInsert); store.entries.push(e); } Object.assign(e, u.$set); return e; }) };
const SorteoScore = { find: (f) => q(() => store.scores.filter((s) => match(s, f)).sort((x, y) => y.points - x.points)), findOne: (f) => q(() => store.scores.find((s) => match(s, f)) || null), countDocuments: async (f) => store.scores.filter((s) => match(s, f)).length,
  updateMany: (f) => q(() => { for (const s of store.scores) if (match(s, f)) { s.joined = true; s.eligible = s.deposits >= 1; } return {}; }),
  aggregate: async (pipe) => { const m = pipe[0].$match; const rows = store.scores.filter((s) => match(s, m)); const g = {}; for (const s of rows) { const k = String(!!s.joined); g[k] = g[k] || { _id: !!s.joined, n: 0, days: 0, deps: 0, total: 0, weeks: 0, tickets: 0 }; const o = g[k]; o.n++; o.days += s.depositDays || 0; o.deps += s.deposits || 0; o.total += s.depositTotal || 0; o.weeks += s.activeWeeks || 0; o.tickets += s.tickets || 0; } return Object.values(g).map((o) => Object.assign(o, { days: o.days / o.n, deps: o.deps / o.n, total: o.total / o.n, weeks: o.weeks / o.n, tickets: o.tickets / o.n })); },
  bulkWrite: async (ops) => { for (const op of ops) { const u = op.updateOne; let s = store.scores.find((x) => match(x, u.filter)); if (!s) { s = Object.assign({}, u.filter); store.scores.push(s); } Object.assign(s, u.update.$set); } } };
const SorteoTicket = { countDocuments: async (f) => store.tickets.filter((t) => match(t, f)).length, find: (f) => q(() => store.tickets.filter((t) => match(t, f)).sort((x, y) => x.n - y.n)), findOne: (f) => q(() => store.tickets.find((t) => match(t, f)) || null),
  insertMany: async (docs) => { for (const d of docs) { if (store.tickets.some((t) => t.key === d.key && t.periodKey === d.periodKey && (t.n === d.n || (t.userId === d.userId && t.seq === d.seq)))) throw Object.assign(new Error('E11000 dup ticket'), { code: 11000 }); store.tickets.push(Object.assign({}, d)); } },
  aggregate: async (pipe) => { const m = pipe[0].$match; const byUser = typeof pipe[1].$group._id === 'object'; const g = {}; for (const t of store.tickets.filter((t) => match(t, m))) { const k = byUser ? t.userId + '|' + t.reason : t.reason; g[k] = (g[k] || 0) + 1; } return Object.keys(g).map((k) => (byUser ? { _id: { u: k.split('|')[0], r: k.split('|')[1] }, n: g[k] } : { _id: k, n: g[k] })); } };
const SorteoCounter = { findOneAndUpdate: (f, u) => q(() => { const k = f.key + ':' + f.periodKey; store.counters[k] = (store.counters[k] || 0) + u.$inc.next; return { key: f.key, periodKey: f.periodKey, next: store.counters[k] }; }) };
const dedupe = (rows) => [...new Map(rows.map((r) => [JSON.stringify(r), r])).values()];
const BankMovement = { aggregate: async (pipe) => { const m = pipe[0].$match; const rows = store.bank.filter((x) => (m.matchedUserId && m.matchedUserId.$in ? m.matchedUserId.$in.includes(x.matchedUserId) : !!x.matchedUserId) && (!m.$or || m.$or.some((o) => (o.fromKey && o.fromKey.$in.includes(x.fromKey)) || (o.fromCUIT && o.fromCUIT.$in.includes(x.fromCUIT))))); return dedupe(rows.map((x) => ({ _id: { u: x.matchedUserId, k: x.fromKey || null, c: x.fromCUIT || null } }))); } };
// Fachada de plataforma simulada. `plat.queue` = respuestas forzadas para las próximas acreditaciones ('throw' = excepción a mitad de la llamada).
const plat = { calls: 0, queue: [], last: null, partnerFail: false, oldFail: new Set(), oldCalls: [], partnerCalls: 0,
  getPartnerPlayStats: async (names) => { plat.partnerCalls++; if (plat.partnerFail) return { success: false, error: 'rate limit' }; return { success: true, players: Object.fromEntries(names.map((n) => [n, { wagered: n === 'lalodj' ? 1200000 : 50000, bonusGranted: n === 'lalodj' ? 50000 : 0 }])) }; },
  oldValue: {}, oldHook: null, migrates: new Set(),
  getOldWagered: async (username, jgId, from, to) => { plat.oldCalls.push(username + ':' + jgId); if (plat.oldHook) { const x = plat.oldHook(username, to); if (x) return x; } if (plat.oldFail.has(username)) return { success: false, kind: 'net', error: { message: 'Cloudflare HTML' } }; return { success: true, wagered: username in plat.oldValue ? plat.oldValue[username] : 50000 }; },
  readsOldPlay: () => false, oldDayEnd: (d) => new Date(d + 'T23:59:59-03:00'), wouldMigrate: async (u) => plat.migrates.has(u.username),
  creditUserBalance: async (username, amount, jgId, opts) => {
    plat.calls++; plat.last = { username, amount, jgId, opts }; if (plat.gate) await plat.gate; /* `gate` = la plataforma tarda en contestar */ const u = users.find((x) => x.username === username); const platform = u && u.platform === 'partner' ? 'partner' : 'jugaygana';
    if (plat.queue.length) { const r = plat.queue.shift(); if (r === 'throw') throw new Error('socket hang up'); return r; }
    store.credits.push({ username, amount, ref: opts.reference, opts, jgId, platform });
    // jugaygana.io: el regalo entra con el rollover del flujo y UNIFICADO con un bono anterior de $30.000 (mergedTotal = bono entero, NO es el premio)
    return platform === 'partner' ? { success: true, platform, creditedAs: 'wager', rolloverApplied: 3, mergedOld: 30000, mergedTotal: amount + 30000, data: { transfer_id: 'tr-' + store.credits.length } } : { success: true, platform, data: {} };
  } };
// Config: documentos { key → value } con updates por campo (`value.a.b`), condiciones ($exists / null / igualdad, también dentro de arrays) como Mongo.
const vals = (o, path) => path.split('.').reduce((acc, p) => acc.flatMap((v) => (v == null ? [undefined] : Array.isArray(v) ? v.map((x) => (x == null ? undefined : x[p])) : [v[p]])), [o]);
const setPath = (o, path, val) => { const ps = path.split('.'); let cur = o; for (let i = 0; i < ps.length - 1; i++) { if (cur[ps[i]] == null || typeof cur[ps[i]] !== 'object') cur[ps[i]] = {}; cur = cur[ps[i]]; } cur[ps[ps.length - 1]] = val; };
const unsetPath = (o, path) => { const ps = path.split('.'); const last = ps.pop(); const p = ps.reduce((v, x) => (v == null ? undefined : v[x]), o); if (p) delete p[last]; };
const condOk = (doc, filter) => Object.keys(filter).filter((k) => k !== 'key').every((k) => { const vs = vals({ value: doc }, k).filter((v) => v !== undefined); const c = filter[k]; if (c && typeof c === 'object' && '$exists' in c) return c.$exists ? vs.length > 0 : vs.length === 0; if (c === null) return vs.length === 0 || vs.every((v) => v === null); return vs.includes(c); });
const clone = (v) => JSON.parse(JSON.stringify(v));
const Config = {
  set: async (k, v) => { store.config[k] = clone(v); },
  create: async (d) => { if (d.key in store.config) throw Object.assign(new Error('dup'), { code: 11000 }); store.config[d.key] = clone(d.value); return d; },
  findOne: (f) => q(() => { if (cfgReadFails) throw new Error('db caída'); return f.key in store.config ? { key: f.key, value: clone(store.config[f.key]) } : null; }),
  findOneAndUpdate: (f, u) => q(() => { if (!(f.key in store.config)) return null; const cur = store.config[f.key] || {}; const doneOk = (f.$or || []).some((o) => 'value.done' in o) && cur.done === true; if (!(cur.until == null || cur.until < Date.now() || doneOk)) return null; store.config[f.key] = clone(u.$set.value); return { key: f.key }; }),
  deleteOne: async (f) => { const d = store.config[f.key]; if (d && (!f['value.owner'] || d.owner === f['value.owner'])) delete store.config[f.key]; return {}; },
  updateOne: async (f, u) => { const doc = store.config[f.key]; if (!doc) return { matchedCount: 0 }; if (f['value.owner'] && doc.owner !== f['value.owner']) return { matchedCount: 0 }; for (const [k, v] of Object.entries(u.$set || {})) setPath(store.config, f.key + '.' + k.slice(6), v); return { matchedCount: 1 }; },
  collection: { updateOne: async (filter, update, opts) => {
    const exists = filter.key in store.config; const doc = store.config[filter.key];
    if (exists && !condOk(doc, filter)) { if (opts && opts.upsert) throw Object.assign(new Error('E11000'), { code: 11000 }); return { matchedCount: 0, upsertedCount: 0 }; }
    if (!exists && !(opts && opts.upsert)) return { matchedCount: 0, upsertedCount: 0 };
    if (!exists) store.config[filter.key] = update.$setOnInsert && update.$setOnInsert.value ? clone(update.$setOnInsert.value) : {};
    for (const [k, v] of Object.entries(update.$set || {})) if (k.startsWith('value.')) setPath(store.config[filter.key], k.slice(6), clone(v));
    for (const k of Object.keys(update.$unset || {})) if (k.startsWith('value.')) unsetPath(store.config[filter.key], k.slice(6));
    for (const [k, v] of Object.entries(update.$push || {})) if (k.startsWith('value.')) { const cur = k.slice(6).split('.').reduce((x, y) => (x == null ? undefined : x[y]), store.config[filter.key]); setPath(store.config[filter.key], k.slice(6), (Array.isArray(cur) ? cur : []).concat([clone(v)])); }
    return { matchedCount: exists ? 1 : 0, upsertedCount: exists ? 0 : 1 };
  } } };
const beats = []; // latidos (setInterval) que el bloque dejó armados: el del lock del pago
const routes = {}; const reg = (m) => (p, ...h) => { routes[m + ' ' + p] = h.filter((x) => typeof x === 'function'); };
const app = { get: reg('GET'), post: reg('POST'), put: reg('PUT') };
const ctx = { require: (p) => { if (p.endsWith('SorteoEntry')) return SorteoEntry; if (p.endsWith('SorteoScore')) return SorteoScore; if (p.endsWith('SorteoTicket')) return SorteoTicket; if (p.endsWith('SorteoCounter')) return SorteoCounter; if (p.endsWith('SorteoImage')) return { findOne: () => q(null), create: async () => ({}), deleteOne: () => q(null) }; if (p.endsWith('/sorteos')) return R; return require(p); },
  app, authMiddleware: (req, res, next) => next(), adminMiddleware: (req, res, next) => next(), getConfig: async (k, d) => (k in store.config ? clone(store.config[k]) : d), Config,
  featureFlags: { isOn: async (n) => flags[n] === true }, _isGeneralAdminReq: (req) => req.user.role === 'admin',
  getTeamsConfig: async () => ({ teams: [{ prefix: 'lalo', telegram: 'https://t.me/equipo-lalo' }], general: { telegram: 'https://t.me/general' } }), resolveTeamForUsername: (u, tc) => tc.teams.find((t) => String(u).startsWith(t.prefix)) || null,
  renderSystemCommand: async (name, fb, vars) => String(fb).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m)),
  Message: { create: async (d) => { store.msgs.push({ to: d.receiverId, content: d.content, o: { metadata: d.metadata } }); return d; } }, io: { to: () => ({ emit() {} }) }, notifyAdmins() {}, sendPushIfOffline: async () => ({}),
  plat, jugaygana: { errToString: (e) => (e && typeof e === 'object' ? String(e.message || e.error || JSON.stringify(e)) : String(e)) },
  _alertMoneyAmbiguous: async (c, userId, username, amount, err) => { store.alerts.push({ c, userId, username, amount, err }); },
  getGiftRollover: async () => ({ flows: [{ key: 'sorteo', effective: 3 }] }),
  _rollNote: (c) => { const r = Math.round(Number(c && c.rolloverApplied) || 0); if (r > 0 && c.mergedTotal) return ' Se sumó al bono que ya tenías: ahora tenés un solo bono de $' + Math.round(Number(c.mergedTotal)).toLocaleString('es-AR') + ' con rollover x' + r + '.'; return r > 0 ? ' Entra como bono con rollover x' + r + '.' : ''; },
  _giftMeta: (r) => (r && r.success && r.platform === 'partner' && r.mergedOld ? { metadata: { creditedAs: 'bonus', mergedBonus: Number(r.mergedOld) } } : {}),
  BankMovement, BANK_IDENTITY_STATES: ['auto_charged'], DailyRouletteSpin: { aggregate: async (pipe) => { const m = pipe[0].$match; const g = {}; for (const x of store.spins) if (m.userId.$in.includes(x.userId) && x.status === m.status && x.prizeARS > 0) g[x.userId] = (g[x.userId] || 0) + x.prizeARS; return Object.keys(g).map((k) => ({ _id: k, gifts: g[k] })); } },
  _hgAccounts: [{ key: 'a1', titular: 'NUESTRA SALA SA', accountName: '' }], _fpAccounts: [], _ppAccounts: [], _ppHolderOf: (a) => (a && (a.titular || a.holder)) || null, _fpEnvAccount: () => ({ key: null, titular: 'FINPRO PROPIA SRL', cuit: '30-71234567-8' }), _fpHolderOf: (a) => a.titular || null, _fpCuitOf: (a) => a.cuit || null, getHgcashConfig: async () => ({ accountName: 'NUESTRA SALA' }),
  _nameMatch: (a, b) => { const n = (x) => String(x || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); const x = n(a), y = n(b); if (!x || !y) return false; if (x === y) return true; const sh = x.length <= y.length ? x : y, lg = x.length <= y.length ? y : x; return sh.length >= 5 && lg.includes(sh); },
  _createNotifBatchFromBody: async (body, by) => { store.batches.push({ body, by }); return { http: 200, body: { success: true, totals: { recipients: body.usernames.length } } }; },
  logger: { info() {}, warn(m) { store.warn = m; }, error(m) { store.err = m; } },
  Transaction, User, uuidv4: () => 'id-' + Math.random().toString(16).slice(2), crypto: require('crypto'), setTimeout: (f, ms) => { if (ms <= 5000) Promise.resolve().then(f); return 0; }, setInterval: (f, ms) => { beats.push(f); return beats.length; }, clearInterval: (id) => { if (id) beats[id - 1] = null; }, clearTimeout: () => {}, console, Date, Math, Object, Array, JSON, Number, String, Boolean, Promise, Map, Set, RegExp, BigInt, Error, Buffer, isNaN, parseInt, parseFloat, process: { env: {} },
  sendNotificationToUsernames: async (U, names, title, body, data) => { store.pushes.push({ names, title, body, data }); return { success: true, successCount: names.length }; }, _emitAdminOnlyChatNote: async (id, u, t) => { store.notes.push(t); } };
vm.createContext(ctx); vm.runInContext(block, ctx);
const call = async (key, req) => {
  const hs = routes[key]; if (!hs) throw new Error('ruta ' + key); let out = null, status = 200; const res = { json: (j) => { out = j; return res; }, status: (s) => { status = s; return res; }, set: () => res, setHeader() {}, end() {} };
  const rq = Object.assign({ params: {}, body: {}, query: {}, user: { userId: 'u1', username: 'lalodj', role: 'admin' } }, req || {});
  for (const h of hs) { let nxt = false; await h(rq, res, () => { nxt = true; }); if (!nxt) break; }
  return { status, out };
};
const DEP = { userId: 'd', username: 'dep', role: 'depositor' }; const tick = () => new Promise((r) => setImmediate(r));
// #225b: "Recalcular" larga la pasada en segundo plano y contesta enseguida; acá se espera a que termine.
const recalc = async () => { const r = await call('POST /api/admin/sorteos/recalc'); await ctx._sorteoKickWait(); return r; };
(async () => {
  const RealDate = Date; let fixed = new RealDate('2026-12-15T15:00:00Z'); /* martes 12:00 ART: los dos sorteos en curso, día del 1er quincenal */
  ctx.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed.getTime(); } };
  const at = (iso) => { fixed = new RealDate(iso); }; const later = (min) => { fixed = new RealDate(fixed.getTime() + min * 60000); };
  // --- INTERRUPTOR APAGADO (de fábrica): nada responde, nada corre
  let r = await call('GET /api/sorteos'); assert.ok(r.out.off === true && r.out.enabled === false && !r.out.sorteos.length, 'GET off');
  for (const [k, rq] of [['POST /api/sorteos/:key/join', { params: { key: 'mensual' } }], ['GET /api/admin/sorteos'], ['PUT /api/admin/sorteos'], ['POST /api/admin/sorteos/recalc'], ['POST /api/admin/sorteos/:key/pay', { params: { key: 'mensual' } }], ['POST /api/admin/sorteos/:key/pay-resolve', { params: { key: 'mensual' } }], ['POST /api/admin/sorteos/:key/draw-extra', { params: { key: 'mensual' } }], ['POST /api/admin/sorteos/explain'], ['GET /api/admin/sorteos/stats'], ['POST /api/admin/sorteos/nudge/run'], ['GET /api/sorteos/img/:id', { params: { id: 'abcdefgh-1234' } }]]) {
    r = await call(k, rq); assert.strictEqual(r.status, 404, k); assert.strictEqual(r.out.code, 'FEATURE_OFF', k);
  }
  assert.strictEqual((await ctx._sorteoTick()).off, true); assert.strictEqual(await ctx._sorteoNudgeTick(false), null);
  assert.ok(!store.tickets.length && !store.scores.length && !store.pushes.length && !store.credits.length && plat.calls === 0 && plat.partnerCalls === 0 && !plat.oldCalls.length, 'apagado: ni tickets, ni puntos, ni pushes, ni plata, ni consultas a las plataformas');
  console.log('✔ función APAGADA: 10 rutas 404 FEATURE_OFF · GET off:true · motor y aviso quietos');
  flags.sorteos = true;
  r = await call('GET /api/sorteos'); assert.ok(r.out.enabled === false && !r.out.off, 'interruptor de adentro apagado de fábrica');
  // item 2: "Recalcular" respeta el interruptor de adentro y es sólo del admin general
  r = await recalc(); assert.strictEqual(r.status, 400); assert.ok(!store.scores.length && !store.tickets.length); assert.strictEqual((await ctx._sorteoTick({ manual: true })).disabled, true);
  assert.ok(store.config.srtlock_tick.until === 0 && !store.config.srtlock_tick.done, '#271d-8: pasada sin hacer nada ⇒ el lock no queda descansando'); assert.ok(!(await ctx._sorteoTick()).busy);
  r = await call('POST /api/admin/sorteos/recalc', { user: DEP }); assert.strictEqual(r.status, 403);
  // item 5: config ilegible ⇒ no se guarda nada (ni config ni foto)
  cfgReadFails = true; r = await call('PUT /api/admin/sorteos', { body: { config: { enabled: true } } }); assert.strictEqual(r.status, 503);
  r = await call('POST /api/admin/sorteos/prize-image', { body: { key: 'mensual', pos: 1, dataUrl: 'data:image/png;base64,AAAA' } }); assert.strictEqual(r.status, 503); cfgReadFails = false; assert.ok(!('sorteos' in store.config));
  r = await call('PUT /api/admin/sorteos', { body: { config: { mensual: { publishHour: 25 } } } }); assert.strictEqual(r.status, 400, 'B6: hora 0–23');
  r = await call('PUT /api/admin/sorteos', { body: { config: { enabled: true } } }); assert.ok(r.out.success && r.out.config.enabled && r.out.config.gran.comingSoon === true);
  await ctx._sorteoKickWait(); assert.ok(store.config.sorteoactivated && store.config.sorteoactivated.mensual && store.config.srtlock_tick.done === true, '#271d-8: prender "visibles" dispara una pasada');
  // B4: 1ª pasada con todo prendido = ACTIVACIÓN. El mes anterior (nov, cerró antes) no se toca; el Gran Sorteo en PRÓXIMAMENTE tampoco.
  await recalc();
  assert.ok(/antes de activar/.test(store.config.sorteodiag.runs['mensual:prev'].skipped), JSON.stringify(store.config.sorteodiag.runs));
  assert.ok(/PRÓXIMAMENTE/.test(store.config.sorteodiag.runs.gran.skipped)); assert.ok(!store.tickets.some((t) => t.key === 'gran' || t.periodKey === '2026-11') && !store.scores.some((x) => x.key === 'gran'));
  assert.ok(!Object.keys((store.config.sorteodraws || {})).some((k) => k.includes('2026-11')), 'nada de noviembre');
  assert.ok(store.config.sorteoactivated.mensual && !store.config.sorteoactivated.gran);
  // B3: el lock del motor queda "descansando": la pasada automática de otra instancia no corre; "Recalcular" sí
  assert.strictEqual((await ctx._sorteoTick()).busy, true, 'B3: pasada automática dentro de los 50 min');
  r = await call('PUT /api/admin/sorteos', { body: { config: { gran: { comingSoon: false } } } }); assert.ok(r.out.success && !r.out.config.gran.comingSoon);
  console.log('✔ recalc apagado/403 · config ilegible ⇒ 503 · hora 0–23 · activación: nov y PRÓXIMAMENTE afuera · lock que descansa');
  // --- inscripción (antes del motor): item 4 celular VERIFICADO
  users[0].phone = '+54 9 11 5555-0000'; r = await call('POST /api/sorteos/:key/join', { params: { key: 'mensual' } }); assert.strictEqual(r.status, 400); assert.ok(/celular/.test(r.out.error), r.out.error);
  users[0].phoneVerified = true; r = await call('POST /api/sorteos/:key/join', { params: { key: 'mensual' } }); assert.ok(r.out.success, JSON.stringify(r.out));
  r = await call('POST /api/sorteos/:key/join', { params: { key: 'gran' } }); assert.ok(r.out.success, JSON.stringify(r.out));
  console.log('✔ join: 400 sin celular verificado · ok mensual y gran');
  // --- motor
  await recalc(); const diag = store.config.sorteodiag; if (!diag || diag.lastError) throw new Error('tick: ' + JSON.stringify(diag));
  { const e = await call('GET /api/admin/sorteos/engine'); assert.ok(e.out.engine && e.out.engine.running === false && e.out.diag && e.out.diag.runs && !e.out.config && !e.out.sorteos, '#225c: estado liviano del motor'); }
  const sc = (u, k, pk) => store.scores.find((s) => s.userId === u && s.key === k && (!pk || s.periodKey === pk));
  const lalo = sc('u1', 'mensual'); const juan = sc('u2', 'mensual'); const cfg = R.normalize({ enabled: true });
  const exp = R.computePoints(cfg.mensual, { days: { '2026-12-10': { wag: 0, dep: 50000 }, '2026-12-11': { wag: 0, dep: 50000 }, '2026-12-12': { wag: 0, dep: 50000 }, '2026-12-15': { wag: 1200000, dep: 0 } }, depositTotal: 150000, bonusGranted: 50000, deposits: 4 });
  assert.strictEqual(lalo.points, exp.points); assert.strictEqual(lalo.basePts, 225); assert.strictEqual(lalo.weekPts, 50); assert.strictEqual(lalo.tickets, exp.tickets.total); assert.strictEqual(lalo.ticketsPlay, 4); assert.strictEqual(lalo.ticketsDays, 3);
  assert.ok(lalo.joined && !juan.joined, 'anotado');
  const tm = () => store.tickets.filter((t) => t.key === 'mensual' && t.periodKey === '2026-12'); const nTm = tm().length;
  assert.strictEqual(nTm, lalo.tickets + juan.tickets); assert.deepStrictEqual(tm().map((t) => t.n).sort((x, y) => x - y), tm().map((_, i) => i + 1), 'numeración correlativa');
  assert.deepStrictEqual(tm().filter((t) => t.userId === 'u1').map((t) => t.seq).sort((x, y) => x - y), Array.from({ length: lalo.tickets }, (_, i) => i + 1), 'seq del cliente 1..N');
  const gran = sc('u1', 'gran'); assert.ok(gran.missionPts === 0 && gran.ticketsMilestones === 1);
  console.log('✔ tick:', lalo.points, 'pts /', lalo.tickets, 'tickets · juan', juan.points, '/', juan.tickets, '· total mensual', nTm);
  // item 1: emisión idempotente — aunque se pierdan los puntajes (corte antes de guardarlos) no se duplican tickets; repetir la emisión choca
  const nAll = store.tickets.length; store.scores = []; await recalc(); assert.strictEqual(store.tickets.length, nAll, 'sin puntajes guardados no se re-emite'); assert.strictEqual(sc('u1', 'mensual').tickets, lalo.tickets);
  await assert.rejects(ctx._sorteoIssueTickets('mensual', '2026-12', 'u1', 'lalodj', ['juego'], new Date(), 1), /E11000/, 'misma seq ⇒ índice único');
  await recalc(); assert.strictEqual(tm().length, nTm, 'después del choque la próxima pasada no suma de más');
  // lock con dueño: otro no lo suelta
  const own = await ctx._sorteoLock('x', 60000); assert.ok(own); assert.strictEqual(await ctx._sorteoLock('x', 60000), null); await ctx._sorteoUnlock('x', 'otro'); assert.strictEqual(await ctx._sorteoLock('x', 60000), null); await ctx._sorteoUnlock('x', own); assert.ok(await ctx._sorteoLock('x', 60000));
  // M2: el 2°/3° se buscan ENTRE los anotados (antes: top 30 por puntos y después el filtro ⇒ podían quedar vacíos)
  for (let k = 0; k < 40; k++) store.scores.push({ key: 'mensual', periodKey: 'm2test', userId: 'x' + k, username: 'nojoin' + k, points: 10000 - k, wagered: 1, deposits: 3 });
  for (const [id, pts] of [['u1', 50], ['u2', 40], ['u3', 30]]) store.scores.push({ key: 'mensual', periodKey: 'm2test', userId: id, username: id, points: pts, wagered: 1, deposits: 1 });
  store.entries.push({ key: 'mensual', userId: 'u3', joinedAt: new Date('2026-12-01T00:00:00Z') });
  const rt = await ctx._sorteoRankTop('mensual', 'm2test', new Date('2027-01-01T00:00:00Z')); assert.deepStrictEqual(rt.map((x) => x.userId).join(), 'u1,u3', 'M2: ' + JSON.stringify(rt));
  store.scores = store.scores.filter((x) => x.periodKey !== 'm2test'); store.entries = store.entries.filter((e) => !(e.userId === 'u3' && e.key === 'mensual'));
  console.log('✔ tickets idempotentes (puntajes perdidos, seq duplicada) · lock con dueño · M2 ranking entre anotados');
  // --- quincenal del Gran Sorteo (15/12): huella sola al empezar el día; la semilla no antes de 12 h ni antes de las 20 h; panel sin semilla
  const midK = 'gran:2026-12-01_2027-01-31:mid:2026-12-15'; let mid = store.config.sorteodraws[midK]; assert.ok(mid && mid.seedHash && !mid.revealedAt && mid.count === store.tickets.filter((t) => t.key === 'gran' && t.userId === 'u1').length, 'lista congelada = tickets de anotados (sin u2)');
  r = await call('GET /api/admin/sorteos'); assert.ok(r.out.sorteos.gran.midDraws[0].draw.seedHash && !('seed' in r.out.sorteos.gran.midDraws[0].draw), 'M1: el panel no ve la semilla antes de revelar');
  r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'gran', step: 'reveal' }, body: { kind: 'mid', date: '2026-12-15', early: true } }); assert.strictEqual(r.status, 400); assert.ok(/12 h/.test(r.out.error), r.out.error);
  at('2026-12-15T23:30:00Z'); r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'gran', step: 'reveal' }, body: { kind: 'mid', date: '2026-12-15' } }); assert.strictEqual(r.status, 400, 'a las 20:30 todavía no pasaron 12 h');
  // B5: volver a publicar devuelve LO GUARDADO; si el acta no se pudo escribir, tira (nunca un `d` sin guardar)
  const cfgNow = R.normalize(store.config.sorteos); const pGran = R.periodOf(cfgNow.gran, new Date());
  assert.strictEqual((await ctx._sorteoDrawCommit(cfgNow, 'gran', pGran, 'mid', '2026-12-15', 'x')).seedHash, mid.seedHash);
  const realUpd0 = Config.collection.updateOne; Config.collection.updateOne = async (f, u, o) => (f.key === 'sorteodraws' && u.$set && Object.keys(u.$set).some((k) => k.includes('mid:2026-12-31')) ? { matchedCount: 0 } : realUpd0(f, u, o));
  await assert.rejects(ctx._sorteoDrawCommit(cfgNow, 'gran', pGran, 'mid', '2026-12-31', 'x'), /no se pudo guardar/); Config.collection.updateOne = realUpd0;
  // #271d-7: si el doc del registro se borró, se recrea y se reintenta una vez
  const bkDraws = store.config.sorteodraws; delete store.config.sorteodraws; assert.strictEqual(await ctx._sorteoDrawSaveIf('test:x', { a: 1 }, {}), true); assert.ok(store.config.sorteodraws['test:x']); store.config.sorteodraws = bkDraws;
  // B2: el monto del quincenal queda fijo al publicar la huella
  assert.strictEqual(mid.amount, 200000); store.config.sorteos.gran.midDraws.amount = 999;
  at('2026-12-16T04:00:00Z'); r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'gran', step: 'reveal' }, body: { kind: 'mid', date: '2026-12-15' } }); mid = r.out.draw; store.config.sorteos.gran.midDraws.amount = 200000;
  const midList = await ctx._sorteoFrozenGet(mid.frozenKey); assert.ok(store.config[mid.frozenKey].chunks === 1 && Array.isArray(store.config[mid.frozenKey + ':0'].items), 'B8: lista en partes'); assert.strictEqual(R.listHash(midList), mid.eligHash); const mi = R.drawIndex(mid.seed, midK, midList.length); assert.ok(mid.winner && mid.winner.n === midList[mi] && mid.winner.userId === 'u1' && mid.amount === 200000, 'M3 + B2: ganador = lista[índice], monto el de la huella');
  // M3: lista pública (números de ticket) con su huella
  r = await call('GET /api/sorteos/:key/frozen', { params: { key: 'gran' }, query: { kind: 'mid', periodKey: '2026-12-01_2027-01-31', date: '2026-12-15' } }); assert.ok(r.out.items.length === midList.length && R.listHash(r.out.items) === r.out.eligHash && r.out.pages === 1, JSON.stringify(r.out).slice(0, 200));
  assert.ok(!Object.keys(store.config).some((k) => k.startsWith('srtlock_reveal')), 'lock de revelado borrado');
  console.log('✔ quincenal: huella sola · 400 antes de 12 h · revelado → ticket #' + mid.winner.n + ' (posición ' + mi + ' de ' + midList.length + ')');
  // --- 1° premio del mensual: sin "adelantar" (A1)
  r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'mensual', step: 'commit' }, body: { early: true } }); assert.strictEqual(r.status, 400); assert.ok(/no cerró/.test(r.out.error));
  r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'mensual', step: 'reveal' }, body: { early: true } }); assert.strictEqual(r.status, 400);
  // M6: fechas del Gran Sorteo con tickets emitidos
  r = await call('PUT /api/admin/sorteos', { body: { config: { gran: { end: '2027-02-28' } } } }); assert.strictEqual(r.status, 400); assert.ok(/tickets emitidos/.test(r.out.error), r.out.error);
  // --- A2: cierra diciembre. u2 se anota TARDE (1/1) y no entra a la lista ni al ranking de diciembre (M2)
  at('2027-01-01T12:00:00Z'); Object.assign(users[1], { phoneVerified: true, fcmToken: 't2', fcmTokenContext: 'standalone' });
  r = await call('POST /api/sorteos/:key/join', { params: { key: 'mensual' }, user: { userId: 'u2', username: 'juanperez22', role: 'user' } }); assert.ok(r.out.success, JSON.stringify(r.out));
  // #225: la JUGAYGANA vieja no contesta por u2 ⇒ falta su lectura hasta el cierre ⇒ la huella del 1° premio ESPERA (sola y desde el panel)
  const dk = 'mensual:2026-12:main'; plat.oldFail.add('juanperez22'); await recalc();
  assert.ok(!store.config.sorteodraws[dk], 'huella en espera: falta leer a u2'); assert.strictEqual(sc('u2', 'mensual', '2026-12').stat.final, false); assert.strictEqual(sc('u1', 'mensual', '2026-12').stat.final, true);
  assert.ok(store.config.sorteodiag.runs['mensual:prev'].stats.oldFail >= 1 && /Cloudflare/.test(store.config.sorteodiag.runs['mensual:prev'].stats.oldErr), JSON.stringify(store.config.sorteodiag.runs['mensual:prev']));
  r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'mensual', step: 'commit' }, body: { periodKey: '2026-12' } }); assert.strictEqual(r.status, 400); assert.ok(/falta leer/.test(r.out.error), r.out.error);
  r = await call('GET /api/admin/sorteos'); assert.strictEqual(r.out.sorteos.mensual.pendingFinal.prev, 1); assert.strictEqual(r.out.prizeRollover, 3);
  // la falla manda a u2 al fondo con espera (30 min): una pasada enseguida NO lo vuelve a intentar; pasada la espera sí
  plat.oldFail.clear(); { const n0 = plat.oldCalls.length; await recalc(); assert.strictEqual(plat.oldCalls.length, n0, 'backoff: no se reintenta enseguida'); assert.strictEqual(store.config.sorteodiag.runs['mensual:prev'].stats.oldBackoff, 1); }
  at('2027-01-01T12:40:00Z'); await recalc(); assert.strictEqual(sc('u2', 'mensual', '2026-12').stat.final, true); assert.strictEqual(sc('u2', 'mensual', '2026-12').stat.oldFails, 0);
  { const n0 = plat.oldCalls.filter((c) => c === 'juanperez22:222').length; assert.ok(n0 >= 1, 'la vieja se consulta con el id de JUGAYGANA'); }
  let dm = store.config.sorteodraws[dk];
  assert.ok(dm && dm.seedHash && !dm.revealedAt, 'A2: huella automática del mes que cerró');
  const decList = await ctx._sorteoFrozenGet(dm.frozenKey); assert.ok(dm.revealAt === R.periodOfKey(cfgNow.mensual, '2026-12').revealAt.toISOString(), 'B6: hora de revelado fija en el acta'); assert.ok(decList.length === store.tickets.filter((t) => t.key === 'mensual' && t.periodKey === '2026-12' && t.userId === 'u1').length && dm.total > decList.length, 'u2 anotado tarde: sus tickets no entran');
  assert.ok(dm.rankTop.length === 1 && dm.rankTop[0].userId === 'u1', 'M5: candidatos al 2°/3° congelados (sin u2): ' + JSON.stringify(dm.rankTop));
  assert.ok(sc('u2', 'mensual', '2026-12').joined === false, 'el puntaje de diciembre no lo marca anotado');
  assert.ok(store.config.sorteodiag.runs['mensual:prev'], 'el motor corrió el mes anterior');
  r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'mensual', step: 'commit' }, body: { periodKey: '2026-12' } }); assert.ok(r.out.success && r.out.draw.seedHash === dm.seedHash && !('seed' in r.out.draw), 'A1: el panel opera sobre el mes cerrado, sin semilla');
  r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'mensual', step: 'commit' }, body: { periodKey: '2027-01' } }); assert.strictEqual(r.status, 400, 'enero no cerró');
  r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'mensual', step: 'commit' }, body: { periodKey: '2026-11' } }); assert.strictEqual(r.status, 400, 'B4: noviembre cerró antes de activar');
  r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'mensual', step: 'commit' }, body: { periodKey: '2026-10' } }); assert.strictEqual(r.status, 400, 'B8: antes del mes de inicio');
  // B8: si no se puede leer el registro de sorteos, la pasada se saltea (no re-puntúa)
  const snapA = JSON.stringify(store.scores); cfgReadFails = true; await recalc(); cfgReadFails = false; assert.strictEqual(JSON.stringify(store.scores), snapA); assert.ok(store.config.sorteodiag.lastError);
  r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'mensual', step: 'reveal' }, body: { periodKey: '2026-12' } }); assert.strictEqual(r.status, 400); assert.ok(/se revela/.test(r.out.error), r.out.error);
  r = await call('GET /api/admin/sorteos'); assert.ok(r.out.sorteos.mensual.period.prevKey === '2026-12' && r.out.sorteos.mensual.prevMainDraw && !('seed' in r.out.sorteos.mensual.prevMainDraw));
  // semilla automática 48 h después de la publicación
  at('2027-01-03T16:00:00Z'); await recalc(); dm = store.config.sorteodraws[dk];
  assert.ok(dm.revealedAt && dm.winner && dm.winner.n === decList[R.drawIndex(dm.seed, dk, decList.length)] && Array.isArray(dm.rank), 'revelado automático uniforme');
  assert.ok(store.pushes.some((p) => p.names[0] === 'lalodj' && /GANASTE/.test(p.title)) && store.notes.some((t) => /GANÓ/.test(t)));
  r = await call('GET /api/sorteos'); const ms = r.out.sorteos.find((s) => s.key === 'mensual'); assert.ok(ms.draws.prevMain && ms.draws.prevMain.seed && ms.draws.prevMain.winner.me, 'la app ve el sorteo del mes pasado');
  console.log('✔ A2: diciembre puntuado, huella a +6 h, semilla a +48 h, ganador #' + dm.winner.n + ' · anotado tarde afuera · 2°/3° congelados');
  // --- M2: después del cierre del Gran Sorteo no se anota nadie
  at('2027-02-02T12:00:00Z'); r = await call('POST /api/sorteos/:key/join', { params: { key: 'gran' }, user: { userId: 'u2', username: 'juanperez22', role: 'user' } }); assert.strictEqual(r.status, 400); assert.ok(/cerró/.test(r.out.error), r.out.error);
  at('2027-01-03T16:00:00Z');
  // --- M4: SORTEO EXTRA con huella, sin repetir
  Object.assign(store.config.sorteos.mensual.extra, { minDeposits: 1, winners: 1, amount: 50000 });
  r = await call('POST /api/admin/sorteos/:key/draw-extra', { params: { key: 'mensual' }, body: { periodKey: '2027-01' } }); assert.strictEqual(r.status, 400, 'enero no cerró');
  // #271d-4: huella del EXTRA publicada con un método viejo ⇒ se puede DESCARTAR (sin revelar ni pagar) y volver a publicar
  r = await call('POST /api/admin/sorteos/:key/draw-extra', { params: { key: 'mensual' }, body: { periodKey: '2026-12', step: 'discard' } }); assert.strictEqual(r.status, 404);
  r = await call('POST /api/admin/sorteos/:key/draw-extra', { params: { key: 'mensual' }, body: { periodKey: '2026-12', step: 'commit' } }); assert.ok(r.out.success);
  r = await call('POST /api/admin/sorteos/:key/draw-extra', { params: { key: 'mensual' }, body: { periodKey: '2026-12', step: 'discard' } }); assert.strictEqual(r.status, 400, 'método actual: no se descarta');
  store.config.sorteodraws['mensual:2026-12'].method = 'sha256-shuffle-v2: viejo';
  r = await call('POST /api/admin/sorteos/:key/draw-extra', { params: { key: 'mensual' }, body: { periodKey: '2026-12', step: 'discard' } }); assert.ok(r.out.discarded && !store.config.sorteodraws['mensual:2026-12'], JSON.stringify(r.out));
  store.bank.push({ fromKey: 'TITULAR X', matchedUserId: 'u2' }, { fromKey: 'TITULAR X', matchedUserId: 'u3' }); // B7: u2 multicuenta por banco
  r = await call('POST /api/admin/sorteos/:key/draw-extra', { params: { key: 'mensual' }, body: { periodKey: '2026-12', step: 'commit' } }); assert.ok(r.out.success && r.out.draw.seedHash && !('seed' in r.out.draw) && r.out.draw.count === 1, JSON.stringify(r.out));
  assert.ok(r.out.draw.excludedCount === 1 && r.out.draw.excluded[0].userId === 'u2' && r.out.draw.excluded[0].why === 'multicuenta por banco', 'B7: excluidos en el acta'); store.bank = [];
  // M3: la app ve la huella, la cantidad y la huella de la lista del EXTRA desde que se publica; "ver lista" sin userId ni usuario
  r = await call('GET /api/sorteos'); const xd = r.out.sorteos.find((x) => x.key === 'mensual').extraDraw; assert.ok(xd && xd.seedHash && xd.count === 1 && xd.eligHash && !xd.seed && !xd.revealedAt, JSON.stringify(xd));
  r = await call('GET /api/sorteos/:key/frozen', { params: { key: 'mensual' }, query: { kind: 'extra', periodKey: '2026-12' }, user: { userId: 'u3', username: 'nuevito', role: 'user' } });
  assert.ok(r.out.items.length === 1 && R.listHash(r.out.items.map((x) => x.id)) === r.out.eligHash && !JSON.stringify(r.out.items).includes('u1') && !JSON.stringify(r.out.items).includes('lalodj') && !('u' in r.out.items[0]), JSON.stringify(r.out.items));
  r = await call('GET /api/sorteos/:key/frozen', { params: { key: 'mensual' }, query: { kind: 'extra', periodKey: '2026-12' } }); assert.ok(r.out.items[0].me === true && r.out.items[0].name === 'lalodj');
  assert.notStrictEqual(r.out.items[0].id, R.idHash('u1'), '#271d-10: id con sal (no sale de un userId conocido)');
  r = await call('GET /api/sorteos/:key/frozen', { params: { key: 'mensual' }, query: { kind: 'extra', periodKey: '2026-12', page: '3' } }); assert.strictEqual(r.status, 404, '#271d-6: página fuera de rango');
  store.config.sorteos.mensual.enabled = false; r = await call('GET /api/sorteos/:key/frozen', { params: { key: 'mensual' }, query: { kind: 'extra', periodKey: '2026-12' } }); assert.strictEqual(r.status, 404, '#271d-6: sorteo apagado'); store.config.sorteos.mensual.enabled = true;
  store.config.sorteos.enabled = false; r = await call('GET /api/sorteos/:key/frozen', { params: { key: 'mensual' }, query: { kind: 'extra', periodKey: '2026-12' } }); assert.strictEqual(r.status, 404, '#271d-6: sorteos no visibles'); store.config.sorteos.enabled = true;
  assert.ok(!store.pushes.some((p) => /Saliste sorteado/.test(p.title)), 'la huella no avisa a nadie');
  r = await call('POST /api/admin/sorteos/:key/draw-extra', { params: { key: 'mensual' }, body: { periodKey: '2026-12', step: 'commit', redo: true } }); assert.strictEqual(r.status, 400, 'no se repite');
  r = await call('POST /api/admin/sorteos/:key/draw-extra', { params: { key: 'mensual' }, body: { periodKey: '2026-12', step: 'reveal' } }); assert.strictEqual(r.status, 400, 'semilla < 12 h');
  r = await call('POST /api/admin/sorteos/:key/pay', { params: { key: 'mensual' }, body: { kind: 'extra', periodKey: '2026-12', userId: 'u1' } }); assert.strictEqual(r.status, 404, 'sin revelar no se paga');
  at('2027-01-04T05:00:00Z'); const mOk = store.config.sorteodraws['mensual:2026-12'].method; store.config.sorteodraws['mensual:2026-12'].method = 'viejo';
  r = await call('POST /api/admin/sorteos/:key/draw-extra', { params: { key: 'mensual' }, body: { periodKey: '2026-12', step: 'reveal' } }); assert.ok(r.status === 409 && r.out.code === 'OLD_METHOD', '#271d-4: 409 claro'); store.config.sorteodraws['mensual:2026-12'].method = mOk;
  r = await call('POST /api/admin/sorteos/:key/draw-extra', { params: { key: 'mensual' }, body: { periodKey: '2026-12', step: 'reveal' } }); assert.ok(r.out.success && r.out.draw.winners.length === 1, JSON.stringify(r.out));
  const w = r.out.draw.winners[0]; const ek = 'mensual:2026-12';
  // M1: los ganadores salen de sha256(semilla|sorteo|shuffle), no de sha256(semilla) (= la huella pública)
  const exList = await ctx._sorteoFrozenGet(r.out.draw.frozenKey); assert.deepStrictEqual(r.out.draw.winners.map((x) => x.userId), R.extraShuffle(exList, r.out.draw.seed, ek).slice(0, r.out.draw.nWinners).map((x) => x[0])); assert.strictEqual(r.out.draw.method, R.EXTRA_METHOD);
  console.log('✔ M4: SORTEO EXTRA huella → (12 h) → ganadores · sin repetir · no se paga sin revelar');
  // --- PAGO (#225): por `plat.creditUserBalance`, en pasos, y FRENADO ante un resultado dudoso
  const payReq = { params: { key: 'mensual' }, body: { kind: 'extra', periodKey: '2026-12', userId: w.userId } }; const resReq = (entered, extra) => Object.assign({}, payReq, { body: Object.assign({}, payReq.body, { entered }) }, extra || {});
  const D = () => store.config.sorteodraws[ek]; assert.strictEqual(w.userId, 'u1'); assert.strictEqual(users[0].platform, 'partner');
  r = await call('POST /api/admin/sorteos/:key/pay', { params: { key: 'mensual' }, body: { kind: 'extra', periodKey: '2026-12', userId: 'nadie' } }); assert.strictEqual(r.status, 400);
  r = await call('POST /api/admin/sorteos/:key/pay', { params: { key: 'mensual' }, body: { kind: 'extra', periodKey: '2026-12', userId: 'u1.paid' } }); assert.strictEqual(r.status, 400, 'userId con punto no arma rutas de campo');
  // (a) falla CLARA (error como objeto): 502, se puede reintentar, sin intento colgado, sin alerta
  plat.queue.push({ success: false, error: { message: 'saldo del cajero insuficiente' } }); r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.strictEqual(r.status, 502); const ref = r.out.ref;
  assert.ok(/^vip-srt-mensual-2026-12-x-/.test(ref)); assert.ok(/saldo del cajero/.test(r.out.error) && !/object Object/.test(r.out.error), r.out.error);
  assert.ok(D().payErr[w.userId] && !(D().payTry && D().payTry[w.userId]) && !D().payHold && !D().credited && store.credits.length === 0 && store.alerts.length === 0, 'falla clara: nada colgado');
  // (b) la fachada dice `migrating` (cuenta mudándose): no se movió nada ⇒ falla común "reintentá en un minuto", sin frenar
  plat.queue.push({ success: false, code: 'migrating', error: 'cuenta en mudanza' }); r = await call('POST /api/admin/sorteos/:key/pay', payReq);
  assert.ok(r.status === 502 && r.out.code === 'migrating' && /minuto/.test(r.out.error), JSON.stringify(r.out)); assert.ok(!D().payHold && !(D().payTry && D().payTry[w.userId]) && store.alerts.length === 0);
  { const c0 = plat.calls; users[0].platformMigrating = true; r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.status === 502 && r.out.code === 'migrating' && plat.calls === c0, 'candado de mudanza: ni se llama a la plataforma'); users[0].platformMigrating = false; }
  // (c) AMBIGUO: no se sabe si entró ⇒ FRENADO + alerta, sin marcar acreditado; otro click NO vuelve a llamar a la plataforma
  plat.queue.push({ success: false, ambiguous: true, error: { message: 'timeout sin poder verificar' } }); r = await call('POST /api/admin/sorteos/:key/pay', payReq);
  assert.ok(r.status === 409 && r.out.code === 'PAY_HOLD', JSON.stringify(r.out)); assert.ok(D().payHold[w.userId] && D().payHold[w.userId].platform === 'partner' && /^VERIFICAR/.test(D().payErr[w.userId].error) && !D().credited && !D().paid);
  assert.ok(store.alerts.length === 1 && store.alerts[0].amount === 50000 && store.alerts[0].username === 'lalodj' && /Premio de sorteo/.test(store.alerts[0].c), '_alertMoneyAmbiguous');
  { const c0 = plat.calls; r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.status === 409 && r.out.code === 'PAY_HOLD' && plat.calls === c0 && store.alerts.length === 1, 'frenado: no reintenta'); }
  r = await call('GET /api/admin/sorteos'); assert.ok(r.out.sorteos.mensual.extra.prev.draw.payHold[w.userId], 'el panel ve el premio frenado');
  // resolución: sólo admin general, con respuesta explícita
  r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false, { user: DEP })); assert.strictEqual(r.status, 403);
  r = await call('POST /api/admin/sorteos/:key/pay-resolve', payReq); assert.strictEqual(r.status, 400, 'sin "entró / no entró" no hace nada');
  // #225b (A1): "no entró" es lo único que libera ⇒ NO se acepta mientras el intento es joven (puede seguir en vuelo en la plataforma)
  r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.status === 409 && r.out.code === 'PAY_SETTLING' && r.out.waitMin === 30 && /esperá 30 minutos/.test(r.out.error), JSON.stringify(r.out)); assert.ok(D().payHold[w.userId], 'sigue frenado');
  later(29); r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.status === 409 && r.out.waitMin === 1); later(2);
  r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.out.success && r.out.entered === false, JSON.stringify(r.out)); assert.ok(!D().payHold[w.userId] && !D().payErr[w.userId] && D().payResolvedLog[w.userId].length === 1 && D().payResolvedLog[w.userId][0].entered === false && !D().credited && !D().paid, '"no entró": destrabado (queda en el historial)');
  r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(true)); assert.strictEqual(r.status, 400, 'sin nada en verificación no hay qué resolver');
  // (d) excepción a mitad de la llamada = tampoco se sabe ⇒ frenado; "no entró" otra vez
  plat.queue.push('throw'); r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.status === 409 && r.out.code === 'PAY_HOLD' && store.alerts.length === 2); assert.ok(/jugaygana\.io \(plataforma NUEVA\)/.test(store.alerts[1].c), 'M5: el aviso dice en qué plataforma fue el intento: ' + store.alerts[1].c);
  later(31); r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.out.success); assert.strictEqual(D().payResolvedLog[w.userId].length, 2, 'historial de resoluciones');
  // (e) se acredita en jugaygana.io pero la Transaction falla ⇒ 502 sin marcar pagado; el reintento NO vuelve a acreditar
  txFail = 1; r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.strictEqual(r.status, 502, JSON.stringify(r.out)); assert.ok(!D().paid && store.txs.length === 0 && store.credits.length === 1);
  assert.ok(D().credited[w.userId] && D().credited[w.userId].amount === 50000 && D().credited[w.userId].platform === 'partner' && !(D().payTry && D().payTry[w.userId]), '"acreditado" anotado antes de la Transaction; el intento se borra');
  assert.deepStrictEqual([plat.last.username, plat.last.amount, plat.last.jgId], ['lalodj', 50000, 111]);
  assert.ok(plat.last.opts.reference === ref && plat.last.opts.rolloverFlow === 'sorteo' && /^REGALO — Premio del sorteo — /.test(plat.last.opts.description) && !('ignoreGlobalRollover' in plat.last.opts) && !('rolloverX' in plat.last.opts), 'opts de la fachada: ' + JSON.stringify(plat.last.opts));
  r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.strictEqual(r.status, 400, 'ya acreditado: no hay verificación que destrabar');
  const callsB = plat.calls; const msgsB = store.msgs.length;
  r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.out.success && !r.out.alreadyPaid && r.out.paid.duplicate === true && r.out.paid.platform === 'partner' && r.out.paid.amount === 50000 && r.out.paid.rolloverApplied === 3, JSON.stringify(r.out));
  assert.strictEqual(plat.calls, callsB, 'el reintento NO vuelve a llamar a la plataforma');
  { const m = store.msgs[store.msgs.length - 1]; assert.ok(store.msgs.length === msgsB + 1 && /Te acreditamos \$\s?50\.000/.test(m.content) && /rollover x3/.test(m.content) && /80\.000/.test(m.content), 'aviso con el premio ($50.000) y la nota REAL (unificado en un bono de $80.000 x3): ' + m.content); }
  assert.strictEqual(store.txs[0].id, 'srt-' + ref, 'id fijo'); assert.ok(store.txs[0].amount === 50000 && store.txs[0].type === 'bonus' && store.txs[0].metadata.source === 'sorteo_prize' && store.txs[0].metadata.sorteoRef === ref && store.txs[0].metadata.platform === 'partner', 'la Transaction lleva el PREMIO, nunca mergedTotal');
  assert.ok(store.txs[0].metadata.creditedAs === 'bonus' && store.txs[0].metadata.mergedBonus === 30000, '_giftMeta guardado');
  const fo = Transaction.findOne; Transaction.findOne = () => q(null); assert.strictEqual((await ctx._sorteoPrizeTx({ ref, user: { id: 'u1', username: 'lalodj' }, amount: 1, label: 'x', admin: {} })).id, 'srt-' + ref, 'E11000 = ya existe'); Transaction.findOne = fo; assert.strictEqual(store.txs.length, 1);
  assert.ok(!Object.keys(store.config).some((k) => k.startsWith('srtlock_pay')), 'lock del pago borrado');
  assert.ok(store.credits.length === 1 && store.credits[0].ref === ref && store.credits[0].amount === 50000 && store.credits[0].platform === 'partner');
  assert.ok(!D().payErr[w.userId], 'falla limpiada');
  r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.out.alreadyPaid); assert.strictEqual(store.credits.length, 1);
  delete D().paid; r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.out.success && r.out.paid.duplicate === true); assert.strictEqual(store.credits.length, 1); assert.strictEqual(store.txs.length, 1); assert.strictEqual(plat.calls, callsB);
  store.txs = []; r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.out.alreadyPaid && !r.out.txMissing && store.txs.length === 1, 'ya pagado sin Transaction ⇒ se crea');
  // la marca sólo se escribe si sigue siendo el ganador registrado
  delete D().paid; const saveW = D().winners;
  const realUpd = Config.collection.updateOne; Config.collection.updateOne = async (f, u, o) => { if (u.$set && Object.keys(u.$set).some((k) => k.includes('.paid.'))) D().winners = []; return realUpd(f, u, o); };
  r = await call('POST /api/admin/sorteos/:key/pay', payReq); Config.collection.updateOne = realUpd; assert.strictEqual(r.status, 409, 'cambió el registro ⇒ no marca'); assert.ok(!D().paid); assert.strictEqual(plat.calls, callsB);
  D().winners = saveW; r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.out.success);
  r = await call('POST /api/admin/sorteos/:key/pay', { params: { key: 'mensual' }, body: payReq.body, user: DEP }); assert.strictEqual(r.status, 403);
  console.log('✔ pago jugaygana.io: falla clara / migrating (reintento) · ambiguo y excepción ⇒ FRENADO + alerta · "no entró" destraba · en pasos · 1 sola acreditación · premio ≠ mergedTotal');
  // --- el QUINCENAL, con el ganador en la JUGAYGANA VIEJA (la reference no deduplica ahí: todo depende del pago en pasos)
  assert.ok(mid.winner && mid.winner.userId === 'u1'); Object.assign(users[0], { platform: 'jugaygana' });
  const midReq = { params: { key: 'gran' }, body: { kind: 'mid', periodKey: '2026-12-01_2027-01-31', date: '2026-12-15', userId: 'u1' } }; const M = () => store.config.sorteodraws[midK];
  plat.queue.push({ success: false, ambiguous: true, error: 'HTML de Cloudflare' }); r = await call('POST /api/admin/sorteos/:key/pay', midReq); assert.ok(r.status === 409 && r.out.code === 'PAY_HOLD' && M().payHold.u1.platform === 'jugaygana' && store.alerts.length === 3);
  assert.ok(/la JUGAYGANA vieja/.test(store.alerts[store.alerts.length - 1].c));
  // M5: el cliente se muda DESPUÉS del intento ⇒ el panel recibe la plataforma actual para avisar "mirá el historial de la vieja"
  users[0].platform = 'partner'; r = await call('GET /api/admin/sorteos'); assert.strictEqual(JSON.stringify(r.out.holdUsers.u1), JSON.stringify({ platform: 'partner', migrating: false })); assert.strictEqual(r.out.sorteos.gran.midDraws[0].draw.payHold.u1.platform, 'jugaygana'); assert.strictEqual(r.out.paySettleMin, 30); users[0].platform = 'jugaygana';
  later(31); r = await call('POST /api/admin/sorteos/:key/pay-resolve', Object.assign({}, midReq, { body: Object.assign({}, midReq.body, { entered: false }) })); assert.ok(r.out.success);
  { const c0 = plat.calls, m0 = store.msgs.length; r = await call('POST /api/admin/sorteos/:key/pay', midReq);
    assert.ok(r.out.success && r.out.paid.platform === 'jugaygana' && r.out.paid.amount === 200000 && r.out.paid.rolloverApplied === 0 && plat.calls === c0 + 1, JSON.stringify(r.out));
    assert.ok(store.credits.length === 2 && store.credits[1].amount === 200000 && store.credits[1].platform === 'jugaygana' && store.credits[1].jgId === 111 && /-m2026-12-15-/.test(store.credits[1].ref) && store.credits[1].opts.rolloverFlow === 'sorteo');
    const m = store.msgs[store.msgs.length - 1]; assert.ok(store.msgs.length === m0 + 1 && /200\.000/.test(m.content) && !/rollover/i.test(m.content), 'JUGAYGANA vieja: sin rollover ⇒ el aviso no lo menciona: ' + m.content);
    r = await call('POST /api/admin/sorteos/:key/pay', midReq); assert.ok(r.out.alreadyPaid && plat.calls === c0 + 1, 'doble click: no paga de nuevo'); }
  // intento HUÉRFANO (el proceso murió entre anotar el intento y la respuesta): jamás se reenvía a ciegas ⇒ frenado; "ya entró" lo registra SIN acreditar
  { const txMid = store.txs.find((t) => t.id === 'srt-' + M().paid.u1.ref); store.txs = store.txs.filter((t) => t !== txMid); const refM = M().paid.u1.ref; delete M().paid; delete M().credited; M().payTry = { u1: { at: '2027-01-04T04:00:00.000Z', by: 'otroadmin', ref: refM, amount: 200000, platform: 'jugaygana', rollAsk: 0 } };
    const c0 = plat.calls, cr0 = store.credits.length; r = await call('POST /api/admin/sorteos/:key/pay', midReq); assert.ok(r.status === 409 && r.out.code === 'PAY_HOLD' && plat.calls === c0 && store.alerts.length === 4, 'huérfano ⇒ frenado sin llamar a la plataforma');
    r = await call('POST /api/admin/sorteos/:key/pay-resolve', Object.assign({}, midReq, { body: Object.assign({}, midReq.body, { entered: true }) }));
    assert.ok(r.out.success && r.out.entered === true && r.out.paid.manualConfirm === true && r.out.paid.amount === 200000 && plat.calls === c0 && store.credits.length === cr0, '"ya entró": pagado sin mandar plata: ' + JSON.stringify(r.out));
    assert.ok(M().paid.u1 && M().credited.u1.manual === true && !(M().payHold && M().payHold.u1) && !(M().payTry && M().payTry.u1) && M().payResolvedLog.u1[M().payResolvedLog.u1.length - 1].entered === true && M().payResolvedLog.u1[M().payResolvedLog.u1.length - 1].by === 'lalodj');
    const t = store.txs.find((x) => x.id === 'srt-' + refM); assert.ok(t && t.amount === 200000 && t.metadata.manualConfirm === true, 'Transaction del premio confirmado a mano');
    r = await call('POST /api/admin/sorteos/:key/pay', midReq); assert.ok(r.out.alreadyPaid && plat.calls === c0); }
  Object.assign(users[0], { platform: 'partner' });
  assert.ok(store.notes.some((t) => /NO había entrado/.test(t)) && store.notes.some((t) => /YA había entrado/.test(t)), 'la resolución queda en el chat del cliente (nota interna)');
  console.log('✔ pago JUGAYGANA vieja: ambiguo ⇒ frenado ⇒ "no entró" ⇒ 1 acreditación sin rollover · intento huérfano ⇒ frenado ⇒ "ya entró" sin mandar plata');
  // Bases honestas: el rollover que se muestra es el del flujo `sorteo` SÓLO para quien juega en jugaygana.io
  { ctx._sorteoPubCache && ctx._sorteoPubCache.clear && ctx._sorteoPubCache.clear(); const cfgP = await ctx._sorteoCfgForUser(R.normalize(store.config.sorteos), users[0]); const cfgO = await ctx._sorteoCfgForUser(R.normalize(store.config.sorteos), users[1]); assert.strictEqual(cfgP.payout.rolloverX, 3); assert.strictEqual(cfgO.payout.rolloverX, 0);
    r = await call('PUT /api/admin/sorteos', { body: { config: { payout: { rolloverX: 9 } } } }); assert.ok(r.out.success && r.out.config.payout.rolloverX === 0, 'el rollover no se guarda en la config de sorteos (sale de COMANDOS)'); }
  assert.strictEqual(await ctx._sorteoCommunityUrl('lalodj'), 'https://t.me/equipo-lalo'); assert.strictEqual(await ctx._sorteoCommunityUrl('otro'), 'https://t.me/general');
  // ===== #225b: lo que encontró la auditoría =====
  { // A1: DOS pagos a la vez + lock que se renueva mientras la plataforma no contesta + "No entró" rechazado con el intento en vuelo
    const resetPrize = () => { for (const f of ['paid', 'credited', 'payHold', 'payTry', 'payErr', 'payDouble']) delete D()[f]; store.txs = store.txs.filter((t) => t.id !== 'srt-' + ref); };
    resetPrize(); const c0 = plat.calls, cr0 = store.credits.length; let open; plat.gate = new Promise((res) => { open = res; });
    const p1 = call('POST /api/admin/sorteos/:key/pay', payReq); for (let i = 0; i < 30; i++) await tick();
    assert.strictEqual(plat.calls, c0 + 1, 'el 1er pago ya llamó a la plataforma'); assert.ok(D().payTry[w.userId] && D().payTry[w.userId].tryId, 'intento anotado ANTES de llamar');
    const lockKey = Object.keys(store.config).find((k) => k.startsWith('srtlock_pay')); assert.ok(lockKey && store.config[lockKey].until - fixed.getTime() === 30 * 60000, 'lock de 30 min');
    const beat = beats.filter(Boolean); assert.strictEqual(beat.length, 1, 'latido armado mientras la llamada está en vuelo');
    r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.status === 409 && /acreditando ahora/.test(r.out.error) && plat.calls === c0 + 1, '2º pago a la vez: rechazado por el lock');
    // pasan 25 min, late el corazón; a los 40 min del arranque (lock original vencido) sigue tomado: ni pagar ni resolver
    later(25); beat[0](); for (let i = 0; i < 5; i++) await tick(); later(15);
    r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.status === 409 && plat.calls === c0 + 1, 'a los 40 min el lock sigue siendo del 1er intento (renovado)');
    r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.status === 409 && D().payTry[w.userId], '"No entró" no pasa con el intento en vuelo');
    r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(true)); assert.ok(r.status === 409 && !D().credited, '"Ya entró" tampoco: está en curso');
    open(); plat.gate = null; r = await p1; assert.ok(r.out.success && r.out.paid.amount === 50000 && store.credits.length === cr0 + 1 && plat.calls === c0 + 1, JSON.stringify(r.out));
    assert.strictEqual(beats.filter(Boolean).length, 0, 'latido apagado al terminar'); assert.ok(!Object.keys(store.config).some((k) => k.startsWith('srtlock_pay')), 'lock soltado');
    // el proceso MUERE con la llamada en vuelo (queda el intento, sin lock): pagar ⇒ frenado; "No entró" recién a los 30 min del intento
    resetPrize(); D().payTry = { [w.userId]: { at: fixed.toISOString(), by: 'lalodj', ref, amount: 50000, platform: 'partner', tryId: 'muerto', rollAsk: 3 } };
    const a0 = store.alerts.length; r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.status === 409 && r.out.code === 'PAY_HOLD' && plat.calls === c0 + 1 && store.alerts.length === a0 + 1 && D().payTry[w.userId], 'intento huérfano: sólo traba, nunca libera');
    r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.status === 409 && r.out.code === 'PAY_SETTLING');
    // "No entró" también se rechaza si el movimiento del premio YA está registrado en la app
    later(31); store.txs.push({ id: 'srt-' + ref, metadata: { sorteoRef: ref } }); r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.status === 409 && /movimiento registrado/.test(r.out.error) && D().payHold[w.userId], r.out.error);
    store.txs = store.txs.filter((t) => t.id !== 'srt-' + ref); r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.out.success);
    // POSIBLE PAGO DOBLE: mientras la plataforma tarda, OTRO intento deja anotado "acreditado" ⇒ este es una segunda acreditación: alerta + acta
    let open2; plat.gate = new Promise((res) => { open2 = res; }); const a1 = store.alerts.length;
    const p2 = call('POST /api/admin/sorteos/:key/pay', payReq); for (let i = 0; i < 30; i++) await tick();
    D().credited = { [w.userId]: { at: '2027-01-04T06:00:00.000Z', amount: 50000, ref, platform: 'partner', tryId: 'otro-intento', rolloverApplied: 3 } }; delete D().payTry;
    open2(); plat.gate = null; r = await p2;
    assert.ok(r.status === 409 && r.out.code === 'PAY_DOUBLE', JSON.stringify(r.out)); assert.ok(store.alerts.length === a1 + 1 && /POSIBLE PAGO DOBLE/.test(store.alerts[a1].c), 'alerta de pago doble');
    assert.ok(D().payDouble[w.userId].length === 1 && D().payDouble[w.userId][0].firstAt === '2027-01-04T06:00:00.000Z' && D().credited[w.userId].tryId === 'otro-intento', 'queda en el acta; la 1ª marca no se pisa');
    assert.ok(D().paid[w.userId] && store.txs.filter((t) => t.id === 'srt-' + ref).length === 1, 'el premio queda registrado UNA vez');
    // M4: la plataforma dice que ENTRÓ pero no se puede anotar ⇒ mensaje y alerta verdaderos; sólo "Ya entró" lo resuelve
    resetPrize(); const realU = Config.collection.updateOne; let blocked = 0;
    Config.collection.updateOne = async (f, u, o) => { if (u.$set && Object.keys(u.$set).some((k) => k.includes('.credited.'))) { blocked++; throw new Error('base caída'); } return realU(f, u, o); };
    let c1 = plat.calls; const a2 = store.alerts.length; r = await call('POST /api/admin/sorteos/:key/pay', payReq); Config.collection.updateOne = realU;
    assert.ok(r.status === 502 && r.out.code === 'CREDITED_UNSAVED' && /ENTRÓ/.test(r.out.error) && /Ya entró/.test(r.out.error) && !/ya quedó anotado/.test(r.out.error), JSON.stringify(r.out));
    assert.ok(blocked >= 20 && plat.calls === c1 + 1 && !D().credited && !D().paid && D().payTry[w.userId] && D().payHold[w.userId].entered === true, 'reintenta anotar 4 veces; queda trabado con el intento');
    assert.ok(store.alerts.length === a2 + 1 && /ENTRÓ \(confirmado por la plataforma/.test(store.alerts[a2].c), store.alerts[a2].c);
    r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.status === 409 && r.out.code === 'PAY_HOLD' && plat.calls === c1 + 1);
    later(31); r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.status === 409 && /CONFIRMÓ/.test(r.out.error), 'confirmado por la plataforma: "No entró" nunca');
    r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(true)); assert.ok(r.out.success && r.out.paid.manualConfirm === false && D().credited[w.userId].platformConfirmed === true && plat.calls === c1 + 1, JSON.stringify(r.out));
    { // P1: la plataforma CONFIRMA y la base se cae (failover): no se puede anotar ni `credited` ni la traba ⇒ el premio igual queda como ENTRÓ
      const downActa = async (f, u, o) => { if (u.$set && Object.keys(u.$set).some((k) => /\.(credited|payHold|payErr)\./.test(k))) throw new Error('failover'); return realU(f, u, o); };
      const mkKey = 'srtentered_' + ref.toLowerCase().replace(/[^a-z0-9_-]/g, '_'); const forget = () => vm.runInContext('_sorteoEnteredMem.clear()', ctx); // "otra instancia": sin la memoria de esta
      // (a) el acta no acepta nada, pero el doc aparte sí
      delete D().paid; delete D().credited; delete D().payHold; delete D().payResolvedLog; store.txs = store.txs.filter((t) => t.id !== 'srt-' + ref);
      Config.collection.updateOne = downActa; let c2 = plat.calls, a3 = store.alerts.length; r = await call('POST /api/admin/sorteos/:key/pay', payReq); Config.collection.updateOne = realU;
      assert.ok(r.status === 502 && r.out.code === 'CREDITED_UNSAVED' && plat.calls === c2 + 1 && store.alerts.length === a3 + 1, JSON.stringify(r.out));
      assert.ok(D().payTry[w.userId] && !(D().payHold || {})[w.userId] && !D().credited, 'en el acta sólo quedó el intento'); assert.ok(store.config[mkKey] && store.config[mkKey].entered === true, 'la marca "entró" quedó en su doc aparte');
      forget(); a3 = store.alerts.length; r = await call('POST /api/admin/sorteos/:key/pay', payReq);
      assert.ok(r.status === 409 && r.out.code === 'PAY_HOLD' && r.out.hold.entered === true && /ENTRÓ/.test(r.out.error) && plat.calls === c2 + 1 && store.alerts.length === a3 + 1 && /ENTRÓ \(confirmado por la plataforma/.test(JSON.stringify(store.alerts[a3])), 'P1: el intento huérfano sabe que ENTRÓ: ' + JSON.stringify(r.out));
      assert.strictEqual(D().payHold[w.userId].entered, true); later(45);
      r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.status === 409 && /CONFIRMÓ/.test(r.out.error), '"No entró" nunca');
      // (b) la traba genérica ya estaba anotada por otra instancia antes de que llegara la marca ⇒ igual manda la marca
      D().payHold[w.userId] = { at: fixed.toISOString(), tryAt: fixed.toISOString(), by: 'x', ref, amount: 50000, platform: 'partner', error: 'genérico' }; later(45); forget();
      r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.status === 409 && /CONFIRMÓ/.test(r.out.error), 'traba genérica + marca aparte: "No entró" rechazado');
      r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.status === 409 && r.out.hold.entered === true && D().payHold[w.userId].entered === true && plat.calls === c2 + 1, 'la traba se pasa a ENTRÓ');
      r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(true)); assert.ok(r.out.success && D().credited[w.userId].platformConfirmed === true && D().credited[w.userId].manual === false && D().paid[w.userId] && plat.calls === c2 + 1, JSON.stringify(r.out));
      // (c) la base ENTERA caída (tampoco el doc aparte): queda en la memoria de esta instancia + aviso; el huérfano igual sabe
      delete D().paid; delete D().credited; delete D().payHold; delete store.config[mkKey]; store.txs = store.txs.filter((t) => t.id !== 'srt-' + ref); forget();
      const realSet = Config.set; let setTries = 0; Config.set = async () => { setTries++; throw new Error('failover'); }; Config.collection.updateOne = downActa; a3 = store.alerts.length;
      r = await call('POST /api/admin/sorteos/:key/pay', payReq); Config.collection.updateOne = realU; Config.set = realSet;
      assert.ok(r.status === 502 && r.out.code === 'CREDITED_UNSAVED' && plat.calls === c2 + 2 && store.alerts.length === a3 + 1 && setTries >= 20 && !store.config[mkKey], 'todo caído: el aviso sale igual y se insistió con la marca');
      later(45); r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); assert.ok(r.status === 409 && /CONFIRMÓ/.test(r.out.error) && D().payTry[w.userId], 'misma instancia: "No entró" rechazado por la marca en memoria');
      r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.status === 409 && r.out.hold.entered === true && plat.calls === c2 + 2);
      r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(true)); assert.ok(r.out.success && D().paid[w.userId] && plat.calls === c2 + 2); forget();
      // si no se puede LEER la marca, nada se libera
      delete D().paid; delete D().credited; store.txs = store.txs.filter((t) => t.id !== 'srt-' + ref); D().payTry = { [w.userId]: { at: '2027-01-01T00:00:00.000Z', by: 'x', ref, amount: 50000, platform: 'partner', tryId: 'z' } };
      const realF = Config.findOne; Config.findOne = (f) => (String(f.key).startsWith('srtentered_') ? { lean: async () => { throw new Error('db caída'); } } : realF(f));
      r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(false)); Config.findOne = realF; assert.ok(r.status === 500 && D().payTry[w.userId], 'sin poder leer la marca no se destraba');
      r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(true)); assert.ok(r.out.success); c1 = plat.calls - 1; // (el bloque que sigue compara contra c1 + 1)
    }
    // M3: `credited` + `payHold` a la vez NO es un callejón: pagar termina el registro y limpia la traba
    delete D().paid; store.txs = store.txs.filter((t) => t.id !== 'srt-' + ref); D().payHold = { [w.userId]: { at: fixed.toISOString(), by: 'x', ref, amount: 50000, platform: 'partner', error: 'viejo' } };
    r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.ok(r.out.success && D().paid[w.userId] && !D().payHold[w.userId] && plat.calls === c1 + 1, 'M3: ' + JSON.stringify(r.out));
    console.log('✔ #225b pago: 2 a la vez (lock 30 min + latido) · "No entró" rechazado joven / con movimiento / confirmado · huérfano sólo traba · POSIBLE PAGO DOBLE · ENTRÓ sin anotar · credited+hold');
  }
  { // A2 / A3 / M1 / M7: el lector de la JUGAYGANA vieja, directo sobre `_sorteoStats`
    const P = { start: new RealDate('2027-01-01T03:00:00Z'), end: new RealDate('2027-02-01T02:59:59Z') }; at('2027-01-10T15:00:00Z'); const until = new RealDate(fixed);
    const mk = (n, pre) => Array.from({ length: n }, (_, i) => ({ id: pre + i, username: pre + i, role: 'user', platform: 'jugaygana', jugayganaUserId: 9000 + i }));
    const bad = mk(8, 'roto'), good = mk(4, 'bien'); const base = users.length; users.push(...bad, ...good);
    const cands = bad.concat(good).map((u) => ({ _id: u.id, username: u.username })); const iso = (h) => new RealDate(fixed.getTime() - h * 3600000).toISOString();
    let prevM = new Map(cands.map((c) => [c._id, { stat: { plat: 'old', oldWag: 1000, oldAt: iso(c._id.startsWith('roto') ? 20 : 8), oldDay: '2027-01-09' } }]));
    const run = async () => { const x = await ctx._sorteoStats(cands, P, until, prevM, 'nadie', new Set()); prevM = new Map([...x.rows].map(([k, v]) => [k, { stat: v.st }])); return x; };
    plat.oldHook = (u) => (u.startsWith('roto') ? { success: false, kind: 'net', error: 'HTTP 502' } : null);
    let x = await run(); assert.ok(x.info.oldOk <= 1 && x.info.oldNet === 8 && x.info.oldLeft >= 3, 'pasada 1: los 8 rotos (los más viejos) cortan la pasada: ' + JSON.stringify(x.info));
    assert.ok(x.rows.get('roto0').st.oldFails === 1 && x.rows.get('roto0').st.oldTryAt && x.rows.get('roto0').st.oldWag === 1000, 'la falla se anota (intento + contador) y no pisa lo guardado');
    x = await run(); assert.ok(x.info.oldOk >= 3 && x.info.oldOk === x.info.oldDue && x.info.oldBackoff === 8 && x.info.oldNet === 0, 'A2 — pasada 2: los rotos esperan (backoff) y los buenos SE LEEN: ' + JSON.stringify(x.info)); assert.ok(good.every((u) => x.rows.get(u.id).st.oldWag === 50000), 'los 4 buenos leídos entre las dos pasadas');
    later(45); x = await run(); assert.ok(x.info.oldDue === 8 && x.info.oldNet === 8, 'pasados 30 min los rotos se reintentan'); assert.strictEqual(x.rows.get('roto0').st.oldFails, 2);
    later(45); x = await run(); assert.ok(x.info.oldBackoff === 8 && x.info.oldDue === 0, 'la espera crece (2ª falla = 60 min)');
    // fallas PROPIAS del jugador (422): no cuentan como caída ⇒ no cortan la pasada aunque sean más de 8
    const many = mk(10, 'raro'); users.push(...many); const cands2 = many.concat(good).map((u) => ({ _id: u.id, username: u.username }));
    plat.oldHook = (u) => (u.startsWith('raro') ? { success: false, kind: 'player', error: 'HTTP 422' } : null); at('2027-01-11T15:00:00Z');
    let y = await ctx._sorteoStats(cands2, P, new RealDate(fixed), new Map(), 'nadie', new Set()); assert.ok(y.info.oldFail === 10 && y.info.oldNet === 0 && y.info.oldOk === 4 && y.info.oldLeft === 0, 'fallas del jugador no frenan a los demás: ' + JSON.stringify(y.info));
    // A3: respuesta SIN totales o con un valor MENOR ⇒ no pisa lo guardado ni cuenta como lectura final
    const one = [{ _id: 'bien0', username: 'bien0' }]; const endU = new RealDate(P.end); at('2027-02-01T10:00:00Z');
    const st0 = { plat: 'old', oldWag: 70000, oldAt: '2027-01-31T10:00:00.000Z', oldDay: '2027-01-31' };
    plat.oldHook = () => ({ success: false, kind: 'player', code: 'empty', error: 'respuesta sin totales' });
    y = await ctx._sorteoStats(one, P, endU, new Map([['bien0', { stat: st0 }]]), 'nadie', new Set()); let b0 = y.rows.get('bien0');
    assert.ok(b0.wagered === 70000 && b0.st.oldFinal === false && b0.st.final === false && b0.st.oldFails === 1 && y.info.pendingFinal === 1, 'A3 vacío con valor previo = lectura fallida: ' + JSON.stringify(b0.st));
    plat.oldHook = () => ({ success: true, wagered: 0 }); y = await ctx._sorteoStats(one, P, endU, new Map([['bien0', { stat: st0 }]]), 'nadie', new Set()); b0 = y.rows.get('bien0');
    assert.ok(b0.wagered === 70000 && !b0.st.final && b0.st.oldFails === 1 && /no puede bajar/.test(y.info.oldErr), 'A3: un 0 (o menos) con valor previo no se guarda: ' + y.info.oldErr);
    plat.oldHook = () => ({ success: true, wagered: 90000 }); y = await ctx._sorteoStats(one, P, endU, new Map([['bien0', { stat: st0 }]]), 'nadie', new Set()); assert.ok(y.rows.get('bien0').wagered === 90000 && y.rows.get('bien0').st.final === true);
    // sin nada apostado antes: "vacío" = 0 probable ⇒ lectura final recién a la 2ª vez (pasadas distintas)
    plat.oldHook = () => ({ success: false, kind: 'player', code: 'empty', error: 'respuesta sin totales' });
    y = await ctx._sorteoStats(one, P, endU, new Map(), 'nadie', new Set()); assert.ok(y.rows.get('bien0').st.final === false && y.rows.get('bien0').st.oldEmptyC === 1 && y.info.oldEmpty === 1 && y.info.oldFail === 0);
    y = await ctx._sorteoStats(one, P, endU, new Map([['bien0', { stat: y.rows.get('bien0').st }]]), 'nadie', new Set()); assert.ok(y.rows.get('bien0').st.final === true && y.rows.get('bien0').wagered === 0, 'vacío 2 veces con el período cerrado ⇒ 0 final');
    // mudado: la lectura ÚNICA de la vieja no se da por hecha con una lectura fallida
    const mud = { id: 'mud1', username: 'mud1', role: 'user', platform: 'partner', jugayganaUserId: 77 }; users.push(mud); const keepR = plat.readsOldPlay; plat.readsOldPlay = () => true;
    y = await ctx._sorteoStats([{ _id: 'mud1', username: 'mud1' }], P, endU, new Map([['mud1', { stat: { plat: 'old', oldWag: 40000, oldAt: '2027-01-20T10:00:00.000Z' } }]]), 'nadie', new Set());
    assert.ok(y.rows.get('mud1').st.oldFinal === false && y.rows.get('mud1').st.oldWag === 40000 && y.rows.get('mud1').wagered === 40000 + 50000, 'mudado + lectura vacía: queda lo anterior y NO es su lectura única');
    plat.oldHook = () => ({ success: true, wagered: 45000 }); later(40); y = await ctx._sorteoStats([{ _id: 'mud1', username: 'mud1' }], P, endU, new Map([['mud1', { stat: y.rows.get('mud1').st }]]), 'nadie', new Set());
    assert.ok(y.rows.get('mud1').st.oldFinal === true && y.rows.get('mud1').wagered === 95000); plat.readsOldPlay = keepR;
    { // P5: la lectura ÚNICA de un mudado no queda en 0 por dos vacíos seguidos: tienen que estar separados por 24 h
      const kr = plat.readsOldPlay; plat.readsOldPlay = () => true; plat.oldHook = () => ({ success: false, kind: 'player', code: 'empty', error: 'respuesta sin totales' });
      const mc = [{ _id: 'mud1', username: 'mud1' }]; const go = async (st) => (await ctx._sorteoStats(mc, P, new RealDate(Math.min(fixed.getTime(), P.end.getTime())), new Map(st ? [['mud1', { stat: st }]] : []), 'nadie', new Set())).rows.get('mud1').st;
      at('2027-01-20T12:00:00Z'); let ms1 = await go(null); assert.ok(ms1.oldFinal === false && ms1.oldEmptyC === 1 && ms1.oldEmptyAt);
      later(60); ms1 = await go(ms1); assert.ok(ms1.oldFinal === false && ms1.oldEmptyC === 1, 'P5: 2º vacío una hora después NO lo fija en 0');
      later(22 * 60); ms1 = await go(ms1); assert.strictEqual(ms1.oldFinal, false, 'a las 23 h tampoco');
      later(90); ms1 = await go(ms1); assert.ok(ms1.oldFinal === true && ms1.oldWag === 0, 'vacío de nuevo pasadas 24 h del primero ⇒ recién ahí 0 definitivo');
      // y un dato real en el medio corta la cuenta
      at('2027-01-20T12:00:00Z'); ms1 = await go(null); plat.oldHook = () => ({ success: true, wagered: 30000 }); later(60); ms1 = await go(ms1); assert.ok(ms1.oldFinal === true && ms1.oldWag === 30000 && ms1.oldEmptyC === 0 && ms1.oldEmptyAt === null);
      plat.readsOldPlay = kr; plat.oldHook = null;
    }
    { // #226 (B7): la lectura UNICA de un mudado no se pide hasta 3 h despues de la mudanza (lo ultimo jugado tarda en figurar)
      const kr = plat.readsOldPlay; plat.readsOldPlay = () => true; let asks = 0; plat.oldHook = () => { asks++; return { success: true, wagered: 60000 }; };
      const mv = { id: 'mud7', username: 'mud7', role: 'user', platform: 'partner', jugayganaUserId: 78, platformMigratedAt: new RealDate('2027-01-20T12:00:00Z') }; users.push(mv);
      const mc = [{ _id: 'mud7', username: 'mud7' }]; const prev0 = { plat: 'old', oldWag: 40000, oldAt: '2027-01-20T10:00:00.000Z' };
      const go = async (st, untilD) => (await ctx._sorteoStats(mc, P, untilD || new RealDate(Math.min(fixed.getTime(), P.end.getTime())), new Map([['mud7', { stat: st }]]), 'nadie', new Set()));
      at('2027-01-20T13:00:00Z'); let z = await go(prev0); assert.ok(asks === 0 && z.rows.get('mud7').st.oldFinal === false && z.rows.get('mud7').st.oldWag === 40000 && z.info.oldBackoff === 1, 'B7: 1 h despues de mudarse NO se pide la lectura unica: ' + JSON.stringify(z.info));
      at('2027-01-20T14:59:00Z'); z = await go(z.rows.get('mud7').st); assert.ok(asks === 0 && z.rows.get('mud7').st.oldFinal === false, 'B7: a las 2 h 59 tampoco');
      at('2027-01-20T15:01:00Z'); z = await go(z.rows.get('mud7').st); assert.ok(asks >= 1 && z.rows.get('mud7').st.oldFinal === true && z.rows.get('mud7').st.oldWag === 60000, 'B7: pasadas las 3 h se lee y queda final');
      // mudado DESPUES del cierre: la espera tiene tope total (6 h desde el cierre), no 3 h desde cada mudanza tardia
      const endMs = P.end.getTime(); mv.platformMigratedAt = new RealDate(endMs + 5 * 3600000); asks = 0;
      at(new RealDate(endMs + 5.5 * 3600000).toISOString()); z = await go(prev0, new RealDate(P.end)); assert.ok(asks === 0 && z.rows.get('mud7').st.oldFinal === false, 'B7: mudado 5 h despues del cierre, a las 5 h 30 todavia espera');
      at(new RealDate(endMs + 6 * 3600000 + 60000).toISOString()); z = await go(prev0, new RealDate(P.end)); assert.ok(asks >= 1 && z.rows.get('mud7').st.oldFinal === true, 'B7: a las 6 h del cierre se lee (tope total), sin esperar 3 h desde la mudanza');
      plat.readsOldPlay = kr; plat.oldHook = null;
    }
    // M1: un ANOTADO que pasó días sin leerse ⇒ se pide el acumulado al fin de cada día faltante y va día por día (`cumFill`)
    at('2027-01-15T15:00:00Z'); const byDay = { '2027-01-11': 120000, '2027-01-12': 200000, '2027-01-13': 200000, '2027-01-14': 310000 }; const asked = [];
    // #225c (C1): el doble responde por INSTANTE (apuestas con hora argentina). La de las 22:30 del día 11 es del día 11: con el
    // "fin de día" en UTC (20:59 ART) caía en el 12.
    const bets = [['2027-01-10T12:00:00-03:00', 100000], ['2027-01-11T22:30:00-03:00', 20000], ['2027-01-12T21:30:00-03:00', 80000], ['2027-01-14T23:00:00-03:00', 110000], ['2027-01-15T10:00:00-03:00', 90000]].map(([t, v]) => [new RealDate(t).getTime(), v]);
    const upTo = (to) => bets.filter((b) => b[0] <= new RealDate(to).getTime()).reduce((a, b) => a + b[1], 0);
    plat.oldHook = (u, to) => { asked.push(new RealDate(to).toISOString()); return { success: true, wagered: upTo(to) }; };
    const stJ = { plat: 'old', oldWag: 100000, oldAt: '2027-01-11T12:00:00.000Z', oldDay: '2027-01-11' };
    y = await ctx._sorteoStats(one, P, new RealDate(fixed), new Map([['bien0', { stat: stJ }]]), 'nadie', new Set(['bien0'])); b0 = y.rows.get('bien0');
    assert.strictEqual(JSON.stringify(b0.cumFill), JSON.stringify(byDay)); assert.ok(b0.wagered === 400000 && b0.st.oldDay === '2027-01-15' && asked.length === 5, 'M1: 4 días + la lectura normal'); assert.strictEqual(asked.filter((x) => x.endsWith('T02:59:59.000Z')).length, 4, 'C1: cada día se pide hasta las 23:59:59 de ARGENTINA: ' + asked.join());
    asked.length = 0; y = await ctx._sorteoStats(one, P, new RealDate(fixed), new Map([['bien0', { stat: stJ }]]), 'nadie', new Set()); assert.ok(y.rows.get('bien0').cumFill === null && asked.length === 1, 'no anotado: una sola consulta (queda junto)');
    // P3: el "día por día" es todo o nada, pero con salida: a la 2ª falla se guarda la lectura buena SIN repartir
    plat.oldHook = (u, to) => (new RealDate(to).toISOString().startsWith('2027-01-13') ? { success: false, kind: 'net', error: 'HTTP 503' } : { success: true, wagered: 400000 });
    y = await ctx._sorteoStats(one, P, new RealDate(fixed), new Map([['bien0', { stat: stJ }]]), 'nadie', new Set(['bien0'])); b0 = y.rows.get('bien0');
    assert.ok(b0.st.oldWag === 100000 && b0.st.oldDay === '2027-01-11' && b0.st.oldFails === 1 && b0.st.oldFillFails === 1 && b0.cumFill === null, '1ª falla de un día: no se guarda nada (se reintenta entero)');
    later(40); y = await ctx._sorteoStats(one, P, new RealDate(fixed), new Map([['bien0', { stat: b0.st }]]), 'nadie', new Set(['bien0'])); b0 = y.rows.get('bien0');
    assert.ok(b0.st.oldWag === 400000 && b0.st.oldDay === '2027-01-15' && b0.cumFill === null && b0.st.oldFillFails === 0 && b0.st.oldFails === 0 && y.info.oldLumped === 1 && y.info.oldOk === 1, 'P3: 2ª falla ⇒ se guarda sin repartir y se reinicia: ' + JSON.stringify(b0.st));
    at('2027-01-15T15:00:00Z');
    // el motor reparte esos días: con techo diario, lo recuperado día por día suma más que todo junto en un día
    const cfgM = R.normalize({ enabled: true }).mensual; const days = (cum) => { const o = {}; let last = 0; for (const k of Object.keys(cum).sort()) { o[k] = { wag: Math.max(0, cum[k] - last), dep: 0 }; last = Math.max(last, cum[k]); } return o; };
    const spread = R.computePoints(cfgM, { days: days(Object.assign({ '2027-01-10': 0 }, byDay, { '2027-01-15': 400000 })), depositTotal: 500000, bonusGranted: 0, deposits: 3 }); const lump = R.computePoints(cfgM, { days: days({ '2027-01-10': 0, '2027-01-15': 400000 }), depositTotal: 500000, bonusGranted: 0, deposits: 3 });
    assert.ok(spread.wageredCounted >= lump.wageredCounted, 'repartido nunca cuenta menos que junto');
    // M7 + UNIFICAR: regalos locales (con ruleta) y bono de la API sin lo contado de más
    plat.oldHook = null; store.spins.push({ userId: 'u1', status: 'credited', prizeARS: 10000 }, { userId: 'u1', status: 'credit_failed', prizeARS: 99999 }, { userId: 'u1', status: 'credited', prizeARS: 0 });
    const g = await ctx._sorteoLocalGifts(['u1'], P.start, new RealDate(fixed)); assert.strictEqual(g.get('u1').gifts, 10000, 'M7: sólo la ruleta ACREDITADA cuenta como regalo');
    const aggKeep = Transaction.aggregate; Transaction.aggregate = async (pipe) => (JSON.stringify(pipe).includes('"gifts"') ? [{ _id: 'u1', gifts: 15000, merged: 30000 }] : aggKeep(pipe));
    y = await ctx._sorteoStats([{ _id: 'u1', username: 'lalodj' }], P, new RealDate(fixed), new Map(), 'nadie', new Set()); Transaction.aggregate = aggKeep; store.spins = [];
    assert.strictEqual(y.rows.get('u1').bonusGranted, 25000, 'bono = máx(API 50.000 − 30.000 unificados, regalos 15.000 + ruleta 10.000)');
    users.length = base; plat.oldHook = null; at('2027-01-04T07:30:00Z');
    console.log('✔ #225b lector de la vieja: cola por último intento + backoff · fallas del jugador no cortan · sin totales / valor menor no pisan · día por día · ruleta y bono unificado');
  }
  { // multicuenta por banco con CUIT + titulares propios (ante la duda no se excluye)
    const bad = async (rows, ids) => { store.bank = rows; later(2); const o = [...(await ctx._sorteoBankMulti(ids))].sort().join(); store.bank = []; return o; };
    assert.strictEqual(await bad([{ fromKey: 'JUAN PEREZ', fromCUIT: '20-11111111-1', matchedUserId: 'u1' }, { fromKey: 'JUAN A PEREZ', fromCUIT: '20111111111', matchedUserId: 'u2' }], ['u1', 'u2']), 'u1,u2', 'mismo CUIT (con y sin guiones), nombre distinto ⇒ misma persona');
    assert.strictEqual(await bad([{ fromKey: 'JUAN PEREZ', fromCUIT: '20111111111', matchedUserId: 'u1' }, { fromKey: 'JUAN PEREZ', fromCUIT: '20222222222', matchedUserId: 'u2' }], ['u1', 'u2']), '', 'homónimos con CUIT distinto ⇒ NO se excluye');
    assert.strictEqual(await bad([{ fromKey: 'JUAN PEREZ', fromCUIT: '20111111111', matchedUserId: 'u1' }, { fromKey: 'JUAN PEREZ', matchedUserId: 'u2' }], ['u1', 'u2']), '', 'P6: mismo nombre, uno con CUIT y el otro sin ⇒ duda ⇒ NO se excluye');
    assert.strictEqual(await bad([{ fromKey: 'JUAN PEREZ', matchedUserId: 'u1' }, { fromKey: 'JUAN PEREZ', matchedUserId: 'u2' }], ['u1', 'u2']), 'u1,u2', 'P6: mismo nombre y NINGUNO con CUIT ⇒ cuenta (como antes de tener CUIT)');
    assert.strictEqual(await bad([{ fromKey: 'A', fromCUIT: '20-11111111-1', matchedUserId: 'u1' }, { fromKey: 'B', fromCUIT: '20111111111', matchedUserId: 'u2' }], ['u1']), 'u1', 'P6: el CUIT se compara sólo por dígitos aunque la otra cuenta no esté en la lista');
    assert.strictEqual(await bad([{ fromKey: 'A', fromCUIT: '20111111111', matchedUserId: 'u1' }, { fromKey: 'B', fromCUIT: '20-11111111-1', matchedUserId: 'u2' }], ['u1']), 'u1', 'ídem al revés (guardado con guiones)');
    assert.strictEqual(await bad([{ fromKey: 'JUAN PEREZ', fromCUIT: '20111111111', matchedUserId: 'u1' }, { fromKey: 'JUAN PEREZ', matchedUserId: 'u1' }, { fromKey: 'JUAN PEREZ', matchedUserId: 'u2' }], ['u1', 'u2']), 'u1,u2', 'los dos tienen un movimiento sin CUIT con ese nombre');
    assert.strictEqual(await bad([{ fromKey: 'NUESTRA SALA SA', matchedUserId: 'u1' }, { fromKey: 'NUESTRA SALA SA', matchedUserId: 'u3' }, { fromKey: 'NUESTRA SALA', matchedUserId: 'u2' }], ['u1', 'u2', 'u3']), '', 'titular propio (cuenta hgcash, parecido) ⇒ no es multicuenta');
    assert.strictEqual(await bad([{ fromKey: 'X', fromCUIT: '30712345678', matchedUserId: 'u1' }, { fromKey: 'Y', fromCUIT: '30-71234567-8', matchedUserId: 'u2' }], ['u1', 'u2']), '', 'CUIT propio (cuenta Finpro de SSM) ⇒ no cuenta');
    store.config.ourHolders = ['Caja Chica SRL', '27-33333333-3']; assert.strictEqual(await bad([{ fromKey: 'CAJA CHICA SRL', matchedUserId: 'u1' }, { fromKey: 'CAJA CHICA SRL', matchedUserId: 'u2' }, { fromKey: 'Z', fromCUIT: '27333333333', matchedUserId: 'u1' }, { fromKey: 'W', fromCUIT: '27333333333', matchedUserId: 'u3' }], ['u1', 'u2', 'u3']), '', "Config['ourHolders'] (nombre y CUIT a mano)"); delete store.config.ourHolders; later(2);
    console.log('✔ #225b multicuenta por banco: CUIT como identidad · homónimos no · titulares propios (hgcash, Finpro SSM, ourHolders) no');
  }
  { // M6: Bases en condicional para quien sigue en la vieja pero se va a mudar
    plat.migrates.add('juanperez22'); const base = R.normalize(store.config.sorteos);
    const cO = await ctx._sorteoCfgForUser(base, users[1]); assert.ok(cO.payout.rolloverX === 0 && cO.payout.rolloverIf === 3);
    const cN = await ctx._sorteoCfgForUser(base, users[2]); assert.ok(cN.payout.rolloverX === 0 && cN.payout.rolloverIf === 0, 'no le toca mudarse: texto simple'); plat.migrates.clear();
    assert.ok(/si al momento de cobrarlo tu cuenta ya pasó a la plataforma nueva/.test(R.prizeRolloverText(0, 3)) && /ROLLOVER x3/.test(R.prizeRolloverText(0, 3)) && /sin rollover \(se pueden retirar\)/.test(R.prizeRolloverText(0, 0)) && !/plataforma nueva/.test(R.prizeRolloverText(3, 3)));
  }
  // --- multicuenta por banco (item 4): no puede ganar
  store.bank.push({ fromKey: 'JUAN PEREZ', matchedUserId: 'u1' }, { fromKey: 'JUAN PEREZ', matchedUserId: 'u2' }, { fromKey: 'OTRO TITULAR', matchedUserId: 'u3' });
  assert.deepStrictEqual([...(await ctx._sorteoBadUsers(['u1', 'u3']))].sort(), ['u1'], 'mismo titular en dos cuentas ⇒ afuera'); store.bank = [];
  // --- explicación de Soporte + caché de la pantalla (item 6)
  r = await call('POST /api/admin/sorteos/explain', { body: { userId: 'u2' } }); assert.ok(r.out.success); const ex = store.msgs[store.msgs.length - 1]; assert.ok(ex.o.metadata.action === 'sorteos' && !/\{\w+\}|undefined|NaN/.test(ex.content));
  r = await call('GET /api/sorteos'); const top1 = r.out.sorteos.find((s) => s.key === 'mensual').top.length; store.scores.push({ key: 'mensual', periodKey: '2027-01', userId: 'zz', username: 'zzzz99', points: 99999, wagered: 1 });
  r = await call('GET /api/sorteos'); assert.strictEqual(r.out.sorteos.find((s) => s.key === 'mensual').top.length, top1, 'top cacheado'); store.scores.pop();
  // --- aviso semanal (lunes 4/1 12 h ART) como LOTE con tope: sólo a quien cargó y no se anotó (u3)
  // #225b: quien eligió "sólo reembolsos" en la encuesta de notificaciones no recibe el aviso
  at('2027-01-04T15:00:00Z'); users.push({ id: 'u9', username: 'solorefund', role: 'user', notificationPlan: 'solo_reembolsos' }); const dist0 = Transaction.distinct; Transaction.distinct = async () => ['u1', 'u2', 'u3', 'u9'];
  const nr = await ctx._sorteoNudgeTick(false); Transaction.distinct = dist0; users.pop(); assert.strictEqual(store.lastUserFind.notificationPlan.$ne, 'solo_reembolsos');
  assert.ok(nr && nr.candidates === 1 && store.batches.length === 1, JSON.stringify(nr)); const bb = store.batches[0].body;
  assert.ok(bb.usernames.join() === 'nuevito' && bb.giftType === 'none' && bb.amount === 0 && bb.mode === 'window' && bb.link === '/?open=sorteos' && bb.audienceType === 'list' && !('story' in bb), JSON.stringify(bb));
  assert.strictEqual(await ctx._sorteoNudgeTick(false), null, 'misma franja: no repite');
  // tanda de las 19 h del mismo lunes: quien ya recibió el aviso hoy no lo recibe de nuevo (una vez por día por cliente)
  at('2027-01-04T22:10:00Z'); { const nr2 = await ctx._sorteoNudgeTick(false); assert.ok(nr2 && nr2.sent === 0 && store.batches.length === 1 && store.config.sorteonudgesent.users.join() === 'nuevito', JSON.stringify(nr2)); }
  console.log('✔ multicuenta por banco · explicación · caché · aviso semanal como lote sin regalo (una vez por día)');
  // --- batch caído ⇒ puntajes intactos; apagar de nuevo
  const snap = JSON.stringify(store.scores); plat.partnerFail = true; await recalc(); assert.strictEqual(JSON.stringify(store.scores), snap); assert.ok(store.config.sorteodiag.lastError);
  // #271d-5: reiniciar activación — botón (sólo admin general) y automático si el motor no corrió un período entero
  r = await call('POST /api/admin/sorteos/:key/reactivate', { params: { key: 'gran' }, user: DEP }); assert.strictEqual(r.status, 403);
  r = await call('POST /api/admin/sorteos/:key/reactivate', { params: { key: 'gran' } }); assert.ok(r.out.success && store.config.sorteoactivated.gran === new Date(fixed).toISOString() && /panel/.test(store.config.sorteoactivated.by.gran));
  store.config.sorteoactivated.lastOk.mensual = '2026-11-20T00:00:00.000Z'; delete store.config.srtlock_tick; await recalc();
  assert.ok(store.config.sorteoactivated.mensual === new Date(fixed).toISOString() && /automático/.test(store.config.sorteoactivated.by.mensual), JSON.stringify(store.config.sorteoactivated));
  assert.ok(/antes de activar/.test(store.config.sorteodiag.runs['mensual:prev'].skipped), 'diciembre ya no se toca');
  r = await call('POST /api/admin/sorteos/:key/draw/:step', { params: { key: 'mensual', step: 'commit' }, body: { periodKey: '2026-12' } }); assert.strictEqual(r.status, 400, 'ni desde el panel');
  console.log('✔ #271d: reiniciar activación (botón 403/ok, automático tras un período sin correr)');
  { const c0 = plat.calls; flags.sorteos = false; r = await call('GET /api/sorteos'); assert.ok(r.out.off); r = await call('POST /api/admin/sorteos/:key/pay', payReq); assert.strictEqual(r.status, 404); r = await call('POST /api/admin/sorteos/:key/pay-resolve', resReq(true)); assert.ok(r.status === 404 && r.out.code === 'FEATURE_OFF' && plat.calls === c0); }
  console.log('✔ batch caído: puntajes intactos · apagar de nuevo: off');
  console.log('SERVER OK');
})().catch((e) => { console.error('❌', e.stack || e.message); process.exit(1); });
