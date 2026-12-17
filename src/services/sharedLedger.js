/**
 * #251 REGISTRO COMPARTIDO de transferencias entre las apps del mismo dueño.
 *
 * Una base de Mongo CHICA y APARTE (`BANK_SHARED_URI`, en los secrets) donde cada app anota qué transferencia está cargando o ya
 * cargó. Solo decide ENTRE apps: dentro de una app siguen mandando sus propios candados (BankMovement, HgcashCharge).
 *
 * Claves de una transferencia: `c:<COELSA>` (la identifica en toda la red) y `m:<banco>:<movementId>` (el mismo aviso reenviado a
 * dos apps trae el mismo id). Se reclaman TODAS; si una es de otra app, no se consigue ninguna.
 *
 * Contrato: ninguna función tira. Sin base, sin configurar o con timeout contestan `{ unavailable:true }` y decide el llamador.
 * Privacidad: titulares, CUIT y CBU van SOLO como sha256; ni nombres ni documentos en claro.
 */
const crypto = require('crypto');

const OP_TIMEOUT_MS = 3000, CONNECT_TIMEOUT_MS = 4000, COOLDOWN_MS = 30 * 1000;
const DAY = 24 * 3600 * 1000;

let _slowUntil = 0; // la base conectada pero sin contestar: pausa, para no demorar cada carga
let _db = null, _connecting = null, _failedAt = 0, _lastError = null, _uriUsed = null, _conn = null;

async function _defaultConnector(uri) {
  const mongoose = require('mongoose');
  const conn = await mongoose.createConnection(uri, {
    maxPoolSize: 3, serverSelectionTimeoutMS: CONNECT_TIMEOUT_MS, connectTimeoutMS: CONNECT_TIMEOUT_MS, socketTimeoutMS: 10000, w: 'majority'
  }).asPromise();
  conn.on('error', (e) => { _lastError = _clean(e); });
  _conn = conn;
  return conn.db;
}
let _connector = _defaultConnector;

// Nunca se muestra ni se loguea la dirección de la base (lleva la clave adentro).
function _clean(e) { return String((e && e.message) || e || 'error').replace(/mongodb(\+srv)?:\/\/\S+/gi, '(dirección oculta)').slice(0, 160); }
function _timeout(p, ms) {
  let t; const lim = new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error('la base compartida no contestó a tiempo'), { slow: true })), ms); });
  return Promise.race([p, lim]).finally(() => clearTimeout(t));
}
const uri = () => String(process.env.BANK_SHARED_URI || '').trim();
const configured = () => !!uri();

async function _ensureIndexes(db) {
  const ix = (c, k, o) => db.collection(c).createIndex(k, o || {}).catch((e) => { _lastError = 'índices: ' + _clean(e); });
  await Promise.all([
    ix('transfers', { at: 1 }, { expireAfterSeconds: 180 * 86400 }), ix('transfers', { holder: 1, at: -1 }),
    ix('receipts', { at: 1 }, { expireAfterSeconds: 180 * 86400 }),
    ix('unlinked', { at: 1 }, { expireAfterSeconds: 3 * 86400 }), ix('unlinked', { holders: 1, at: -1 }),
    ix('events', { at: 1 }, { expireAfterSeconds: 60 * 86400 }), ix('repeats', { at: 1 }, { expireAfterSeconds: 180 * 86400 })
  ]);
}
async function _get() {
  const u = uri();
  if (!u) throw new Error('falta BANK_SHARED_URI');
  if (_db && _uriUsed === u) return _db;
  if (Date.now() - _failedAt < COOLDOWN_MS) throw new Error(_lastError || 'sin conexión con la base compartida');
  if (!_connecting) {
    _connecting = _timeout(Promise.resolve().then(() => _connector(u)), CONNECT_TIMEOUT_MS + 2000)
      .then((db) => { _db = db; _uriUsed = u; _lastError = null; _ensureIndexes(db).catch(() => {}); return db; })
      .catch((e) => { _failedAt = Date.now(); _lastError = _clean(e); throw new Error(_lastError); })
      .finally(() => { _connecting = null; });
  }
  return _connecting;
}
// o.always: se intenta aunque esté en pausa (soltar un reclamo). o.pause: si no contesta, pausa 30 s — SOLO los reclamos: una tarea de
// fondo lenta no puede mandar las cargas a revisión. o.ms: espera propia.
async function _run(fn, o = {}) {
  try {
    if (!o.always && Date.now() < _slowUntil) throw new Error('la base compartida no contesta (en pausa)');
    const db = await _get(); return await _timeout(fn(db), o.ms || OP_TIMEOUT_MS);
  } catch (e) { if (e && e.slow && o.pause) _slowUntil = Date.now() + COOLDOWN_MS; _lastError = _clean(e); return { unavailable: true, error: _lastError }; }
}
const _dup = (e) => !!(e && e.code === 11000);

// ── claves ──
const hash = (kind, v) => { const s = String(v || '').trim(); return s ? crypto.createHash('sha256').update(kind + '|' + s).digest('hex') : null; };
function normCoelsa(v) { const c = String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, ''); return (c.length >= 18 && c.length <= 30 && /[A-Z]/.test(c)) ? c : null; }
function transferKeys(m) {
  const out = [], c = normCoelsa(m && m.coelsaCode);
  if (c) out.push('c:' + c);
  if (m && m.movementId) out.push(`m:${m.provider || 'hgcash'}:${m.movementId}`);
  return out;
}

/**
 * Reclama una transferencia para `app`. { ok:true, token } | { taken:{ app, state, username, at } } | { unavailable, error }.
 * Lo que ya era de la MISMA app se vuelve a conseguir SIN cambiarle la ficha: este intento suelta solo lo que insertó él (un reclamo
 * anterior puede ser de una carga dudosa). Si se agota la espera, lo que se inserte tarde se borra solo (`st.dead`).
 */
async function claim(app, keys, meta) {
  if (!app || !keys || !keys.length) return { unavailable: true, error: 'transferencia sin identificar' };
  const token = crypto.randomBytes(8).toString('hex'), st = { dead: false };
  const r = await _run(async (db) => {
    const col = db.collection('transfers');
    for (const k of keys) {
      let done = false;
      for (let i = 0; i < 3 && !done; i++) {
        try {
          await col.insertOne(Object.assign({}, meta, { _id: k, app, token, state: 'claimed', at: new Date() }));
          done = true;
          if (st.dead) { await col.deleteMany({ _id: { $in: keys }, app, token, state: 'claimed' }); return { unavailable: true }; }
        } catch (e) {
          if (!_dup(e)) throw e;
          const cur = await col.findOne({ _id: k });
          if (!cur) continue; // la soltaron recién: otra vuelta
          if (cur.app !== app) return { taken: { app: cur.app, state: cur.state, username: cur.username || null, at: cur.at } };
          await col.updateOne({ _id: k, app, state: 'claimed' }, { $set: { at: new Date() } }); // sigue en uso: "Soltar" no lo toca
          done = true;
        }
      }
      if (!done) throw new Error('no se pudo reclamar la transferencia');
    }
    return { ok: true, token };
  }, { pause: true });
  if (!r.ok) { st.dead = true; const p = release(app, keys, token); if (r.taken) await p; }
  return r;
}
/** Suelta un reclamo propio que NO terminó en carga. Nunca borra algo ya cargado ni de otra app. */
function release(app, keys, token) {
  return _run(async (db) => { await db.collection('transfers').deleteMany({ _id: { $in: keys }, app, token, state: 'claimed' }); return { ok: true }; }, { always: true });
}
/** Anota una carga HECHA (si otra app solo la tenía tomada, pasa a nombre de quien la cargó). { ok } | { conflict:{ app, … } } si la transferencia ya era de otra app (posible carga doble). */
function markCharged(app, keys, meta) {
  return _run(async (db) => {
    const col = db.collection('transfers'); let conflict = null;
    for (const k of keys) for (let i = 0; i < 2; i++) {
      try { await col.updateOne({ _id: k, app }, { $set: Object.assign({}, meta, { state: 'charged' }), $setOnInsert: { at: new Date() } }, { upsert: true }); break; }
      catch (e) {
        if (!_dup(e)) throw e;
        const cur = await col.findOne({ _id: k });
        if (!cur) continue; // la soltaron recién: otra vuelta
        const tk = cur.app !== app && cur.state === 'claimed' && await col.updateOne({ _id: k, app: cur.app, state: 'claimed' }, { $set: Object.assign({}, meta, { app, state: 'charged', token: null, takenFrom: cur.app }) });
        if (cur.app !== app) conflict = { app: cur.app, state: cur.state, username: cur.username || null, at: cur.at };
        if (!tk || tk.matchedCount) break; // si cambió en el medio, otra vuelta
      }
    }
    return conflict ? { conflict } : { ok: true };
  });
}
/** Transferencias de OTRAS apps para estas claves: { rows:[{ _id, app, state, username }] }. */
function lookup(app, keys) {
  return _run(async (db) => ({ rows: keys.length ? await db.collection('transfers').find({ _id: { $in: keys }, app: { $ne: app } }).toArray() : [] }));
}
/** Cargas de otras apps del mismo titular (hash) y monto, desde `since`. */
function sameHolder(app, holders, amount, since) {
  return _run(async (db) => ({ rows: holders.length ? await db.collection('transfers').find({ holder: { $in: holders }, amount: Number(amount), app: { $ne: app }, at: { $gte: since } }).limit(5).toArray() : [] }));
}

/** Comprobante recibido: lo anota y devuelve en qué otra app estaba: { others:[{ app, username, at }] }. */
function receipt(app, ids, meta) {
  return _run(async (db) => {
    const col = db.collection('receipts'), others = [];
    for (const id of ids) {
      try { await col.insertOne(Object.assign({}, meta, { _id: id, app, at: new Date() })); }
      catch (e) {
        if (!_dup(e)) throw e;
        const cur = await col.findOne({ _id: id });
        if (cur && cur.app !== app) {
          await col.updateOne({ _id: id }, { $set: { ['also.' + _slug(app)]: true } });
          if (!others.some((o) => o.app === cur.app)) others.push({ app: cur.app, username: cur.username || null, at: cur.at });
        }
      }
    }
    return { others };
  });
}

/** ¿Ese comprobante (clave `c:<COELSA>`) lo mandaron en OTRA app? { elsewhere }. */
function receiptElsewhere(app, id) {
  return _run(async (db) => { const r = await db.collection('receipts').findOne({ _id: id }); return { elsewhere: !!r && (r.app !== app || Object.keys(r.also || {}).some((a) => a !== _slug(app))) }; });
}

/** Carga a mano SIN transferencia identificada (dura 3 días). */
function addUnlinked(app, meta) {
  return _run(async (db) => { await db.collection('unlinked').insertOne(Object.assign({}, meta, { app, at: new Date() })); return { ok: true }; });
}
function findUnlinked(app, holders, amount, since) {
  return _run(async (db) => ({ rows: holders.length ? await db.collection('unlinked').find({ holders: { $in: holders }, amount: Number(amount), app: { $ne: app }, at: { $gte: since } }).limit(5).toArray() : [] }));
}

// ── personas (hash): en qué apps cargó cada titular ──
const _slug = (app) => String(app).replace(/[^a-zA-Z0-9_-]/g, '_');
function touchPeople(app, hashes) {
  const list = [...new Set((hashes || []).filter(Boolean))];
  if (!list.length) return Promise.resolve({ ok: true });
  return _run(async (db) => {
    await db.collection('people').bulkWrite(list.map((h) => ({ updateOne: { filter: { _id: h }, update: { $set: { ['apps.' + _slug(app)]: new Date() } }, upsert: true } })), { ordered: false });
    return { ok: true };
  }, { ms: 15000 });
}
/** ¿Alguno de estos titulares cargó en OTRA app? { apps:[...] }. */
function peopleElsewhere(app, hashes) {
  const list = [...new Set((hashes || []).filter(Boolean))], me = _slug(app);
  return _run(async (db) => {
    const rows = list.length ? await db.collection('people').find({ _id: { $in: list } }).toArray() : [];
    return { apps: [...new Set(rows.flatMap((r) => Object.keys(r.apps || {})))].filter((a) => a !== me) };
  });
}

// Mismo comprobante en dos apps: además del aviso (60 días) queda 180 días en `repeats`, para la lista del panel.
const REPEAT_KINDS = ['comprobante repetido', 'comprobante ya cargado en otra app'];
function event(app, kind, data) {
  const doc = Object.assign({}, data, { _id: crypto.randomBytes(12).toString('hex'), app, kind, at: new Date() });
  return _run(async (db) => { await db.collection('events').insertOne({ ...doc }); if (REPEAT_KINDS.includes(kind)) await db.collection('repeats').insertOne({ ...doc }); return { ok: true }; });
}
/** Quiénes mandaron el MISMO comprobante en dos apps (solo lectura): { people:[{ accounts, times, amount, last, cases }], total, capped }. */
function repeats() {
  return _run(async (db) => {
    const q = { kind: { $in: REPEAT_KINDS } }, get = (c) => db.collection(c).find(q).sort({ at: -1 }).limit(3000).toArray();
    const [a, b] = await Promise.all([get('repeats'), get('events')]); // `events` trae los de antes de que existiera `repeats`
    const people = groupRepeats([...new Map([...a, ...b].map((r) => [String(r._id), r])).values()]);
    return { people: people.slice(0, 300), total: people.length, capped: a.length >= 3000 || b.length >= 3000 };
  }, { ms: 10000 });
}
/** Junta las cuentas unidas por un comprobante en común (A con B y B con C ⇒ los tres). Sin usuario no se une con nadie. `times` y
 * `amount` cuentan COMPROBANTES (`ref`), no avisos: el mismo en tres apps, o leído dos veces, es uno. */
function groupRepeats(rows) {
  const up = new Map(), info = new Map();
  const root = (k) => { while (up.get(k) !== k) { up.set(k, up.get(up.get(k))); k = up.get(k); } return k; };
  const add = (app, username) => { if (!app || !username) return null; const k = app + '|' + String(username).toLowerCase(); if (!up.has(k)) { up.set(k, k); info.set(k, { app, username }); } return k; };
  const links = rows.map((r) => { const a = add(r.app, r.username), b = add(r.other, r.otherUser); if (a && b && root(a) !== root(b)) up.set(root(a), root(b)); return [r, a || b]; });
  const out = new Map();
  for (const [r, k] of links) {
    if (!k) continue;
    const g = out.get(root(k)) || { accounts: [], times: 0, amount: 0, last: r.at, cases: [], seen: new Set() }; out.set(root(k), g);
    const one = r.ref ? [r.ref, r.app, String(r.username).toLowerCase()].join('|') : null;
    if (one && g.seen.has(one)) continue;
    if (!r.ref || !g.seen.has(r.ref)) { g.times++; g.amount += Number(r.amount) || 0; }
    if (one) g.seen.add(one).add(r.ref);
    if (r.at > g.last) g.last = r.at;
    g.cases.push({ sent: r.kind === REPEAT_KINDS[0], at: r.at, amount: r.amount || null, first: { app: r.other || null, username: r.otherUser || null }, then: { app: r.app, username: r.username || null } });
  }
  for (const [k, v] of info) out.get(root(k)).accounts.push(v);
  for (const g of out.values()) { delete g.seen; g.cases = g.cases.sort((x, y) => y.at - x.at).slice(0, 50); }
  return [...out.values()].sort((x, y) => y.times - x.times || y.last - x.last);
}
function events(limit) { return _run(async (db) => ({ rows: await db.collection('events').find({}).sort({ at: -1 }).limit(limit || 20).toArray() })); }
function heartbeat(app, meta) { return _run(async (db) => { await db.collection('apps').updateOne({ _id: app }, { $set: Object.assign({}, meta, { at: new Date() }) }, { upsert: true }); return { ok: true }; }); }
/** Saca del registro una app que ya no se usa (sin latido hace más de 1 h). Sus cargas anotadas quedan. */
function removeApp(name) { return _run(async (db) => { const r = await db.collection('apps').deleteOne({ _id: name, at: { $lt: new Date(Date.now() - 3600 * 1000) } }); return { ok: true, removed: (r && r.deletedCount) || 0 }; }); }
function apps() { return _run(async (db) => ({ rows: await db.collection('apps').find({}).toArray() })); }
/** Salida de emergencia (admin general): suelta un reclamo SIN cargar de cualquier app con más de 30 min. Lo cargado no se toca. */
function forceRelease(key) {
  return _run(async (db) => { const r = await db.collection('transfers').deleteOne({ _id: key, state: 'claimed', at: { $lt: new Date(Date.now() - 30 * 60 * 1000) } }); return { ok: true, released: (r && r.deletedCount) || 0 }; });
}

function status() { return { configured: configured(), connected: !!_db && _uriUsed === uri(), error: configured() ? _lastError : null }; }
function _reset(connector) { try { if (_conn) _conn.close().catch(() => {}); } catch (_) {} _db = null; _conn = null; _connecting = null; _failedAt = 0; _lastError = null; _uriUsed = null; _slowUntil = 0; _connector = connector || _defaultConnector; }

module.exports = { DAY, configured, status, hash, normCoelsa, transferKeys, claim, release, markCharged, lookup, sameHolder, receipt, receiptElsewhere, removeApp, addUnlinked, findUnlinked, touchPeople, peopleElsewhere, event, events, repeats, heartbeat, apps, forceRelease, _reset };
