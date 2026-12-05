/**
 * fraudRadar — 🚨 ALERTAS DE ESTAFA (#232; réplica del #116 de VIPCARGASANTINOagostonuevo, que viene de PICA ROJA #873/#877/#952).
 *
 * REGLAS que cruzan los datos que ya guardamos (multicuenta por banco, celular y número de teléfono, cargas desde cuentas de
 * terceros, retiro a nombre de otra persona, abuso de regalos, ciclos de carga y retiro, cuentas nuevas con retiros grandes,
 * referidos propios) y suman un PUNTAJE por cliente. Cada regla deja la EVIDENCIA concreta para que una persona revise el caso.
 *
 * SOLO LECTURA: este archivo no escribe nada, no llama a ninguna plataforma ni a ningún servicio externo, no bloquea a nadie y no
 * toca cargas, retiros ni bonos. Bloquear es una decisión de una persona (el panel usa /api/admin/users/:id/block de siempre).
 *
 * Diferencias con el archivo de VIPCARGAS (a propósito):
 *  - La multicuenta por BANCO usa la misma identidad que el anti-multicuenta #152 de esta app (CUIT > CBU > `fromKey` = nombre del
 *    titular normalizado) y los mismos estados (`deps.bankStates`): allá era solo el CBU, que hgcash casi nunca manda.
 *  - El teléfono se cruza por `phoneKey` (indexado), no bajando todos los usuarios con teléfono.
 *  - Las cargas / regalos se leen por `Transaction.timestamp` (indexado) y sin las fallidas / canceladas.
 *  - Los premios en plata de la ruleta se leen de `DailyRouletteSpin`; su Transaction (`daily_roulette`, #235) se excluye para no contar doble.
 *  - No existe `fraudFlags` (allá nadie lo escribía): no hay regla "ya marcado".
 *  - `evaluate()` es pura (sin base) para poder probar las reglas en frío.
 */
'use strict';

// Regalos (lo que la casa regala; las comisiones de referidos NO son bono).
const GIFT_TX = ['bonus', 'fire_reward', 'refund'];
// Cargas que NO son plata del cliente.
const DEP_EXCLUDE = ['install_bonus', 'welcome_gift', 'welcome_code', 'payout_refund'];
const BAD_TX_STATUS = ['failed', 'cancelled'];
const PAYOUT_NOT_ASKED = ['cancelled', 'rejected'];
const PAYOUT_PENDING = ['pending_review', 'paying', 'failed'];
const MAX_CANDIDATES = 5000;
const DAY = 86400000;
// Tope de tiempo por consulta (lo corta la base): un escaneo no puede dejar una agregación corriendo sin fin.
const MAX_MS = 60000;
function _t(q) { try { if (q && typeof q.maxTimeMS === 'function') return q.maxTimeMS(MAX_MS); if (q && typeof q.option === 'function') return q.option({ maxTimeMS: MAX_MS }); } catch (_) {} return q; }
function timed(M) { if (!M) return M; const o = {}; for (const k of ['aggregate', 'find', 'findOne', 'distinct', 'countDocuments']) o[k] = (...a) => _t(M[k](...a)); return o; }
// Quién es el dueño de una Transaction: los reembolsos y el botón Bonus se guardan SOLO con `username` (sin `userId`).
const NO_UID = [null, ''];
const ownedBy = (ids, names) => ({ $or: [{ userId: { $in: ids } }, { userId: { $in: NO_UID }, username: { $in: names } }] });

const digits = (s) => String(s || '').replace(/\D/g, '');
const tail = (s, n = 10) => digits(s).slice(-n);
const normName = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
// Dos nombres "son la misma persona" si comparten al menos dos palabras de 3+ letras (nombre + apellido), o uno contiene al otro.
// Un nombre vacío no prueba nada ⇒ se toma como "la misma" (no alerta).
function sameName(a, b) {
  const A = normName(a), B = normName(b);
  if (!A || !B) return true;
  if (A === B || A.includes(B) || B.includes(A)) return true;
  const wa = new Set(A.split(' ').filter((w) => w.length >= 3));
  let n = 0;
  for (const w of B.split(' ')) if (w.length >= 3 && wa.has(w)) n++;
  return n >= 2;
}

const RULES = {
  bank_dep_shared: { pts: 30, label: 'Le carga el MISMO titular bancario que a OTRAS cuentas' },
  cbu_wd_shared: { pts: 35, label: 'Retira a una cuenta bancaria que usan OTROS clientes' },
  device_shared: { pts: 40, label: 'Mismo celular que otras cuentas' },
  phone_shared: { pts: 35, label: 'Mismo número de celular que otras cuentas' },
  third_party_payers: { pts: 20, label: 'Carga desde cuentas de varias personas distintas' },
  wd_other_person: { pts: 30, label: 'Retira a nombre de otra persona (distinta de la que carga)' },
  bonus_abuse: { pts: 25, label: 'Abuso de regalos: recibió mucho en regalos y pide retirar' },
  no_play_withdraw: { pts: 35, label: 'Retira casi sin haber jugado (pasa la plata)' },
  new_big_wd: { pts: 10, label: 'Cuenta nueva pidiendo un retiro grande' },
  fast_cycle: { pts: 15, label: 'Carga y pide retirar enseguida un monto parecido' },
  referral_farm: { pts: 30, label: 'Trajo referidos desde su MISMO celular (cuentas propias)' },
  no_phone: { pts: 5, label: 'Sin teléfono verificado' }
};
const money = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const tokensOf = (u) => [u && u.fcmToken, ...((u && u.fcmTokens) || []).map((t) => t && t.token)].filter(Boolean);
const phoneKeyOf = (u) => { const k = (u && u.phoneKey) ? String(u.phoneKey) : tail(u && u.phone); return k.length === 10 ? k : ''; };
// Identidad bancaria de un movimiento, igual que `_bankIdentityOr` de server.js (#152): CUIT (11+ dígitos), CBU (6+ dígitos) y
// `fromKey` (nombre normalizado, lo deja el webhook; los movimientos viejos lo tienen por el backfill del arranque).
function bankIdOf(m) {
  return {
    cuit: digits(m && m.fromCUIT).length >= 11 ? String(m.fromCUIT) : null,
    cbu: digits(m && m.fromCBU).length >= 6 ? String(m.fromCBU) : null,
    key: (m && m.fromKey) ? String(m.fromKey) : null
  };
}
const addTo = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v); };
const others = (set, list, me) => { for (const o of list || []) if (o && o !== me) set.add(o); };

/**
 * Reglas de UN cliente (PURA: no toca la base). `d` = lo suyo; `x` = los cruces con las demás cuentas.
 *  d: { dep:{total,n}, gift:{total,n}, pays:[PendingPayout], bankIn:[BankMovement], refs:[User referido], play:{wagered,netwin}|null }
 *  x: { bankCuit, bankCbu, bankKey, wdCbu, token, deviceId, phone } → Map(clave → [usernames])
 * Devuelve { score, level, reasons, ... } (sin filtrar por puntaje mínimo).
 */
function evaluate(u, d, x, opts = {}) {
  const now = opts.now || Date.now();
  const days = Math.max(1, Math.min(180, Number(opts.days) || 30));
  const R = [];
  const add = (key, evidence) => R.push({ key, pts: RULES[key].pts, label: RULES[key].label, evidence });
  const dep = d.dep || { total: 0, n: 0 }, gift = d.gift || { total: 0, n: 0 };
  const myPays = d.pays || [], myIn = d.bankIn || [];
  const paid = myPays.filter((p) => p.status === 'paid');
  const asked = myPays.filter((p) => !PAYOUT_NOT_ASKED.includes(p.status));
  const wdTotal = asked.reduce((a, p) => a + (Number(p.amount) || 0), 0);
  const ageDays = u.createdAt ? (now - new Date(u.createdAt).getTime()) / DAY : 999;
  const M = (name) => (x && x[name]) || new Map();

  // Multicuenta por BANCO (carga): el mismo titular de origen fondeó a otras cuentas. Identidad del #152.
  const bankO = new Set(); let bankHow = '', bankWho = '';
  for (const b of myIn) {
    const id = bankIdOf(b);
    for (const [val, map, how] of [[id.cuit, M('bankCuit'), 'CUIT'], [id.cbu, M('bankCbu'), 'CBU'], [id.key, M('bankKey'), 'nombre del titular']]) {
      if (!val) continue;
      const before = bankO.size;
      others(bankO, map.get(val), u.username);
      if (bankO.size > before && !bankHow) { bankHow = how; bankWho = b.fromName || b.fromCUIT || b.fromCBU || ''; }
    }
  }
  if (bankO.size) add('bank_dep_shared', `El mismo titular${bankWho ? ' (' + bankWho + ')' : ''} — coincide por ${bankHow} — también cargó a: ${[...bankO].slice(0, 8).join(', ')}`);

  // Multicuenta por banco (retiro)
  const cbuWdO = new Set(), sharedCbus = new Set();
  for (const p of myPays) { const c = tail(p.resolvedCbu || p.cbu); if (c.length < 10) continue; const before = cbuWdO.size; others(cbuWdO, M('wdCbu').get(c), u.username); if (cbuWdO.size > before) sharedCbus.add(c); }
  if (cbuWdO.size) add('cbu_wd_shared', `Retiran al mismo CBU (${[...sharedCbus].slice(0, 3).map((c) => '…' + c.slice(-6)).join(', ')}): ${[...cbuWdO].slice(0, 8).join(', ')}`);

  // Mismo celular (token de notificaciones o ID propio del celular)
  const devO = new Set(), devIdO = new Set(), myTok = tokensOf(u);
  for (const t of myTok) others(devO, M('token').get(t), u.username);
  for (const id of u.deviceIds || []) others(devIdO, M('deviceId').get(id), u.username);
  for (const o of devIdO) devO.add(o);
  if (devO.size) {
    const ld = u.lastDevice || {};
    add('device_shared', `Mismo celular${ld.model ? ' (' + ld.model + (ld.os ? ' · ' + ld.os : '') + ')' : ''}${devIdO.size ? ' · ID del celular …' + String((u.deviceIds || []).slice(-1)[0] || '').slice(-6) : ' · token de notificaciones'} que: ${[...devO].slice(0, 8).join(', ')}`);
  }

  // Mismo número de teléfono
  const myTel = phoneKeyOf(u), telO = new Set();
  if (myTel) others(telO, M('phone').get(myTel), u.username);
  if (telO.size) add('phone_shared', `Mismo número (…${myTel.slice(-4)}) que: ${[...telO].slice(0, 8).join(', ')}`);

  // Cuentas de terceros (varias personas distintas le cargan)
  const payers = new Map();
  for (const b of myIn) { const k = tail(b.fromCUIT, 11) || normName(b.fromName); if (k) payers.set(k, b.fromName || b.fromCUIT); }
  if (payers.size >= 3) add('third_party_payers', `${payers.size} titulares distintos le cargaron: ${[...payers.values()].slice(0, 6).join(' · ')}`);

  // Retira a nombre de otra persona
  const depNames = [...new Set(myIn.map((b) => b.fromName).filter(Boolean))];
  // Solo el nombre que devolvió el BANCO para ese CBU (`lookupName`). El `titular` lo escribe el cliente a mano (apodos, errores de
  // tipeo, "mi mamá"): no prueba nada y daba alertas falsas. Sin `lookupName` la regla no aplica.
  const wdNames = [...new Set(myPays.map((p) => p.lookupName).filter(Boolean))];
  if (depNames.length && wdNames.length) {
    const other = wdNames.filter((w) => !depNames.some((n) => sameName(n, w)));
    if (other.length) add('wd_other_person', `Carga: ${depNames.slice(0, 3).join(' · ')} — Retira a (titular según el banco): ${other.slice(0, 3).join(' · ')}`);
  }

  // JUEGO: retirar más de lo cargado NO es alerta si apostó. Sin datos de juego (`play` null) las reglas que dependen de "jugó poco"
  // se evalúan solo con la plata (no se inventa nada) y "retira casi sin jugar" directamente no corre.
  const st = d.play || null;
  const wag = st ? Math.round(Number(st.wagered) || 0) : null, nw = st ? Math.round(Number(st.netwin) || 0) : null;
  const lowPlay = wag != null && wag < Math.max(5000, (dep.total + gift.total) * 1.0);
  if (wag != null && lowPlay && wdTotal >= Math.max(10000, dep.total * 0.8)) add('no_play_withdraw', `Pidió retirar ${money(wdTotal)} · cargó ${money(dep.total)} · apostó sólo ${money(wag)} en ${Math.min(days, 90)} días`);
  if (gift.total >= 5000 && dep.total > 0 && gift.total >= dep.total * 0.8 && wdTotal >= dep.total * 0.8 && (wag == null || wag < (dep.total + gift.total) * 2)) {
    add('bonus_abuse', `Regalos ${money(gift.total)} (${gift.n}) vs cargas ${money(dep.total)} · pidió retirar ${money(wdTotal)}${wag != null ? ' · apostó ' + money(wag) : ''}`);
  }
  const bigNew = u.createdAt ? asked.find((p) => (Number(p.amount) || 0) >= 50000 && (new Date(p.createdAt) - new Date(u.createdAt)) / DAY <= 3) : null;
  if (bigNew && (wag == null || lowPlay)) add('new_big_wd', `Retiro de ${money(bigNew.amount)} a las ${Math.max(0, Math.round((new Date(bigNew.createdAt) - new Date(u.createdAt)) / 3600000))} h de crear la cuenta${wag != null ? ' · apostó ' + money(wag) : ''}`);
  const cyc = myPays.find((p) => myIn.some((b) => {
    const t = new Date(b.date || b.createdAt).getTime(), w = new Date(p.createdAt).getTime();
    return w > t && w - t <= 2 * 3600000 && Math.abs((Number(p.amount) || 0) - (Number(b.amount) || 0)) <= Math.max(2000, (Number(b.amount) || 0) * 0.15);
  }));
  if (cyc && (wag == null || lowPlay)) add('fast_cycle', `Retiro de ${money(cyc.amount)} menos de 2 h después de una carga parecida`);

  // Granja de referidos: SOLO por el mismo celular (la IP se repite muchísimo: wifi de la casa, datos del celular).
  const farm = (d.refs || []).filter((r) => tokensOf(r).some((t) => myTok.includes(t)) || (r.deviceIds || []).some((id) => (u.deviceIds || []).includes(id)));
  if (farm.length >= 1) add('referral_farm', `${farm.length} referido(s) desde su mismo celular: ${farm.slice(0, 8).map((r) => r.username).join(', ')}`);
  if (!u.phoneVerified && R.length) add('no_phone', 'No verificó su celular por SMS');

  const score = R.reduce((a, r) => a + r.pts, 0);
  const linked = [...new Set([...bankO, ...cbuWdO, ...devO, ...telO, ...farm.map((r) => r.username)].filter(Boolean))].slice(0, 60);
  return {
    userId: u.id, username: u.username, score, level: score >= 60 ? 'alto' : 'medio', reasons: R, linked,
    isBlocked: !!u.isBlocked, blockReason: u.blockReason || null, review: (u.fraudReview && u.fraudReview.status) ? u.fraudReview : null, ageDays: Math.round(ageDays),
    phoneVerified: !!u.phoneVerified, source: u.acquisitionSource || null, campaign: u.acquisitionCampaign || null, platform: u.platform || 'jugaygana',
    deposits: { n: dep.n, total: Math.round(dep.total) }, gifts: { n: gift.n, total: Math.round(gift.total) }, play: st ? { wagered: wag, netwin: nw } : null,
    withdrawals: { asked: asked.length, askedTotal: Math.round(wdTotal), paid: paid.length, paidTotal: Math.round(paid.reduce((a, p) => a + (Number(p.amount) || 0), 0)), pending: myPays.filter((p) => PAYOUT_PENDING.includes(p.status)).length }
  };
}

// Evidencia NUEVA respecto de lo que se vio al marcar "legítimo". Sin registro de lo visto (marcas viejas) no se puede saber ⇒ null.
// `no_phone` no cuenta como regla nueva (solo acompaña a otra).
function freshEvidence(a, review) {
  if (!review || !Array.isArray(review.seenKeys)) return null;
  const seenK = review.seenKeys, seenL = Array.isArray(review.seenLinked) ? review.seenLinked : [];
  const rules = (a.reasons || []).map((r) => r.key).filter((k) => k !== 'no_phone' && !seenK.includes(k));
  const accounts = (a.linked || []).filter((n) => !seenL.includes(n));
  return (rules.length || accounts.length) ? { rules, accounts: accounts.slice(0, 20) } : null;
}

// Agrupa en Mongo "valor del campo → cuentas distintas" y devuelve solo los valores compartidos por 2+ cuentas.
async function _sharedBy(Model, match, field, userField) {
  const rows = await timed(Model).aggregate([
    { $match: match },
    { $group: { _id: '$' + field, users: { $addToSet: '$' + userField } } },
    { $match: { 'users.1': { $exists: true } } }
  ]);
  return new Map(rows.map((r) => [String(r._id), (r.users || []).filter(Boolean)]));
}

/**
 * Escanea a los clientes con movimiento en los últimos `days` días y devuelve las alertas ordenadas por puntaje.
 * deps: { User, Transaction, PendingPayout, BankMovement, DailyRouletteSpin?, bankStates?: [matchStatus…], stats?: fn }
 */
async function scan(deps, opts = {}) {
  const User = timed(deps.User), Transaction = timed(deps.Transaction), PendingPayout = timed(deps.PendingPayout), BankMovement = timed(deps.BankMovement), DailyRouletteSpin = timed(deps.DailyRouletteSpin);
  const days = Math.max(1, Math.min(180, Number(opts.days) || 30));
  const now = Date.now();
  const since = new Date(now - days * DAY), long = new Date(now - 180 * DAY);
  const bankState = Array.isArray(deps.bankStates) && deps.bankStates.length ? { matchStatus: { $in: deps.bankStates } } : {};

  // 1) Candidatos: cargaron o pidieron retirar en el período.
  const [depUsers, wdUsers] = await Promise.all([
    Transaction.distinct('userId', { type: 'deposit', timestamp: { $gte: since } }),
    PendingPayout.distinct('userId', { createdAt: { $gte: since } })
  ]);
  const all = [...new Set([...depUsers, ...wdUsers].filter(Boolean))];
  const ids = all.slice(0, MAX_CANDIDATES);
  if (!ids.length) return { days, scanned: 0, truncated: false, alerts: [] };

  const users = await User.find({ id: { $in: ids }, role: 'user' })
    .select('id username createdAt phone phoneKey phoneVerified isBlocked blockReason fcmToken fcmTokens deviceIds lastDevice fraudReview acquisitionSource acquisitionCampaign platform').lean();

  const names = [...new Set(users.map((u) => u.username).filter(Boolean))];
  const idByName = new Map(users.map((u) => [u.username, u.id]));
  // 2) Plata por cliente (180 d): cargas reales, regalos, retiros pedidos y transferencias del banco que lo fondearon.
  const [depAgg, giftAgg, spinAgg, pays, bankIn] = await Promise.all([
    Transaction.aggregate([{ $match: { userId: { $in: ids }, type: 'deposit', status: { $nin: BAD_TX_STATUS }, timestamp: { $gte: long }, 'metadata.source': { $nin: DEP_EXCLUDE } } },
      { $group: { _id: '$userId', total: { $sum: '$amount' }, n: { $sum: 1 } } }]),
    // Regalos: por `userId` O, si la Transaction no lo trae (reembolsos, botón Bonus), por `username`.
    Transaction.aggregate([{ $match: { ...ownedBy(ids, names), type: { $in: GIFT_TX }, status: { $nin: BAD_TX_STATUS }, timestamp: { $gte: long }, 'metadata.source': { $nin: ['daily_roulette'] } } },
      { $group: { _id: { u: '$userId', un: '$username' }, total: { $sum: '$amount' }, n: { $sum: 1 } } }]),
    DailyRouletteSpin ? DailyRouletteSpin.aggregate([{ $match: { userId: { $in: ids }, status: 'credited', prizeARS: { $gt: 0 }, spunAt: { $gte: long } } },
      { $group: { _id: '$userId', total: { $sum: '$prizeARS' }, n: { $sum: 1 } } }]) : [],
    PendingPayout.find({ userId: { $in: ids }, createdAt: { $gte: long } }).select('userId username amount status cbu resolvedCbu titular lookupName createdAt paidAt').lean(),
    BankMovement.find({ matchedUserId: { $in: ids }, direction: { $ne: 'Outbound' }, createdAt: { $gte: long }, ...bankState }).select('matchedUserId fromCBU fromName fromCUIT fromKey amount date createdAt').lean()
  ]);
  const depBy = new Map(depAgg.map((r) => [r._id, { total: r.total, n: r.n }]));
  const giftBy = new Map();
  for (const r of giftAgg) { const k = (r._id && r._id.u) || idByName.get(r._id && r._id.un); if (!k) continue; const g = giftBy.get(k) || { total: 0, n: 0 }; giftBy.set(k, { total: g.total + r.total, n: g.n + r.n }); }
  for (const s of spinAgg) { const g = giftBy.get(s._id) || { total: 0, n: 0 }; giftBy.set(s._id, { total: g.total + s.total, n: g.n + s.n }); }
  const payBy = new Map(); for (const p of pays) addTo(payBy, p.userId, p);
  const inBy = new Map(); for (const b of bankIn) addTo(inBy, b.matchedUserId, b);

  // 3) Cruces con las demás cuentas (agrupados en Mongo; solo vuelven los valores compartidos por 2+ cuentas).
  const uniq = (arr) => [...new Set(arr.filter(Boolean))];
  const idsOfIn = bankIn.map(bankIdOf);
  const cuits = uniq(idsOfIn.map((i) => i.cuit)), cbus = uniq(idsOfIn.map((i) => i.cbu)), keys = uniq(idsOfIn.map((i) => i.key));
  const funded = { matchedUserId: { $ne: null }, direction: { $ne: 'Outbound' }, ...bankState };
  const wdRaw = uniq(pays.flatMap((p) => [p.cbu, p.resolvedCbu]).filter((c) => tail(c).length >= 10));
  const tokens = uniq(users.flatMap(tokensOf));
  const devIds = uniq(users.flatMap((u) => u.deviceIds || []));
  const tels = uniq(users.map(phoneKeyOf));
  const [bankCuit, bankCbu, bankKey, wdRows, tokRows, devRows, telRows, refs] = await Promise.all([
    cuits.length ? _sharedBy(BankMovement, { ...funded, fromCUIT: { $in: cuits } }, 'fromCUIT', 'matchedUsername') : new Map(),
    cbus.length ? _sharedBy(BankMovement, { ...funded, fromCBU: { $in: cbus } }, 'fromCBU', 'matchedUsername') : new Map(),
    keys.length ? _sharedBy(BankMovement, { ...funded, fromKey: { $in: keys } }, 'fromKey', 'matchedUsername') : new Map(),
    wdRaw.length ? PendingPayout.aggregate([{ $match: { createdAt: { $gte: long }, $or: [{ cbu: { $in: wdRaw } }, { resolvedCbu: { $in: wdRaw } }] } },
      { $project: { username: 1, k: { $ifNull: ['$resolvedCbu', '$cbu'] } } }, { $group: { _id: '$k', users: { $addToSet: '$username' } } }]) : [],
    tokens.length ? User.aggregate([{ $match: { $or: [{ fcmToken: { $in: tokens } }, { 'fcmTokens.token': { $in: tokens } }] } },
      { $project: { username: 1, t: { $concatArrays: [{ $cond: [{ $ifNull: ['$fcmToken', false] }, ['$fcmToken'], []] }, { $map: { input: { $ifNull: ['$fcmTokens', []] }, as: 'x', in: '$$x.token' } }] } } },
      { $unwind: '$t' }, { $match: { t: { $in: tokens } } }, { $group: { _id: '$t', users: { $addToSet: '$username' } } }, { $match: { 'users.1': { $exists: true } } }]) : [],
    devIds.length ? User.aggregate([{ $match: { deviceIds: { $in: devIds } } }, { $unwind: '$deviceIds' }, { $match: { deviceIds: { $in: devIds } } },
      { $group: { _id: '$deviceIds', users: { $addToSet: '$username' } } }, { $match: { 'users.1': { $exists: true } } }]) : [],
    tels.length ? User.aggregate([{ $match: { role: 'user', phoneKey: { $in: tels } } }, { $group: { _id: '$phoneKey', users: { $addToSet: '$username' } } }, { $match: { 'users.1': { $exists: true } } }]) : [],
    User.find({ referredByUserId: { $in: ids } }).select('username referredByUserId fcmToken fcmTokens deviceIds').lean()
  ]);
  // El CBU de retiro se compara por sus últimos 10 dígitos (el mismo CBU puede venir con y sin espacios / guiones).
  const wdCbu = new Map();
  for (const r of wdRows) { const k = tail(r._id); if (k.length < 10) continue; const cur = wdCbu.get(k) || []; for (const un of r.users || []) if (un && !cur.includes(un)) cur.push(un); wdCbu.set(k, cur); }
  const toMap = (rows) => new Map(rows.map((r) => [String(r._id), (r.users || []).filter(Boolean)]));
  const x = { bankCuit, bankCbu, bankKey, wdCbu, token: toMap(tokRows), deviceId: toMap(devRows), phone: toMap(telRows) };
  const refsBy = new Map(); for (const r of refs) addTo(refsBy, r.referredByUserId, r);

  // 3b) Juego (opcional): solo si quien llama inyecta `deps.stats` (hoy nadie: ver ARCHITECTURE §13).
  let play = new Map();
  if (typeof deps.stats === 'function') {
    const withWd = users.filter((u) => (payBy.get(u.id) || []).some((p) => !PAYOUT_NOT_ASKED.includes(p.status))).map((u) => u.username).slice(0, 100);
    if (withWd.length) { try { play = (await deps.stats(withWd, new Date(now - Math.min(days, 90) * DAY), new Date(now))) || new Map(); } catch (_) { play = new Map(); } }
  }

  // 4) Reglas por cliente.
  const minScore = Number(opts.minScore) > 0 ? Number(opts.minScore) : 30;
  // Un cliente marcado "legítimo" sale de la lista… salvo que aparezca evidencia NUEVA respecto de lo que se vio al marcarlo
  // (`fraudReview.seenKeys` / `seenLinked`, que guarda la revisión): una regla que antes no tenía o una cuenta vinculada nueva.
  // Entonces vuelve con `wasLegit:true`. Los que siguen igual van aparte en `legit` (filtro "marcados legítimos" del panel).
  const alerts = [], legit = [];
  for (const u of users) {
    const a = evaluate(u, { dep: depBy.get(u.id), gift: giftBy.get(u.id), pays: payBy.get(u.id), bankIn: inBy.get(u.id), refs: refsBy.get(u.id), play: play.get(u.username) || null }, x, { days, now });
    if (a.score < minScore) continue;
    if (u.fraudReview && u.fraudReview.status === 'legit') {
      const fresh = freshEvidence(a, u.fraudReview);
      if (!fresh) { legit.push(a); continue; }
      a.wasLegit = true; a.newEvidence = fresh;
    }
    alerts.push(a);
  }
  const order = (a, b) => (b.isBlocked === a.isBlocked ? 0 : (a.isBlocked ? 1 : -1)) || b.score - a.score;
  alerts.sort(order); legit.sort(order);
  return { days, scanned: users.length, truncated: all.length > ids.length, alerts: alerts.slice(0, 300), legit: legit.slice(0, 300) };
}

/**
 * Caso completo de un cliente: movimientos, quién le cargó, a quién retira, celulares, IP, cuentas vinculadas.
 * deps: los de scan + `bankMulti(userId)` opcional (el `_bankMultiAccountForUser` del #152) para "mismo titular bancario".
 */
async function caseFile(deps, userId) {
  const User = timed(deps.User), Transaction = timed(deps.Transaction), PendingPayout = timed(deps.PendingPayout), BankMovement = timed(deps.BankMovement);
  const uid = String(userId || '');
  const long = new Date(Date.now() - 180 * DAY);
  const u = await User.findOne({ id: uid, role: 'user' }).select('id username createdAt lastLogin phoneVerified phone phoneKey isBlocked blockReason blockedAt blockedBy registrationIp registrationUserAgent fcmToken fcmTokens fraudNotes fraudReview referralCode acquisitionSource acquisitionCampaign withdrawalAccount lastDevice deviceIds platform').lean();
  if (!u) return null;
  const bankState = Array.isArray(deps.bankStates) && deps.bankStates.length ? { matchStatus: { $in: deps.bankStates } } : {};
  const [txs, pays, ins, refs] = await Promise.all([
    Transaction.find({ $or: [{ userId: uid }, { username: u.username }] }).sort({ timestamp: -1 }).limit(80).select('type amount bonus description timestamp status metadata.source').lean(),
    PendingPayout.find({ userId: uid }).sort({ createdAt: -1 }).limit(40).select('amount status titular lookupName cbu resolvedCbu alias createdAt paidAt paidBy error').lean(),
    BankMovement.find({ matchedUserId: uid, direction: { $ne: 'Outbound' }, ...bankState }).sort({ createdAt: -1 }).limit(60).select('amount fromName fromCUIT fromCBU date createdAt matchStatus provider').lean(),
    User.find({ referredByUserId: uid }).select('username createdAt isBlocked').limit(50).lean()
  ]);
  const devices = [...new Set(tokensOf(u))];
  const myDevIds = (u.deviceIds || []).filter(Boolean);
  const devOr = [];
  if (devices.length) devOr.push({ fcmToken: { $in: devices } }, { 'fcmTokens.token': { $in: devices } });
  if (myDevIds.length) devOr.push({ deviceIds: { $in: myDevIds } });
  const pk = phoneKeyOf(u);
  const wdCbus = [...new Set(pays.flatMap((p) => [p.cbu, p.resolvedCbu]).filter((c) => tail(c).length >= 10))];
  const [sameDevice, sameIp, samePhone, bank, sameWd] = await Promise.all([
    devOr.length ? User.find({ id: { $ne: uid }, $or: devOr }).select('username isBlocked createdAt').limit(30).lean() : [],
    u.registrationIp ? User.find({ id: { $ne: uid }, registrationIp: u.registrationIp }).select('username isBlocked createdAt').limit(30).lean() : [],
    pk ? User.find({ id: { $ne: uid }, role: 'user', phoneKey: pk }).select('username isBlocked createdAt').limit(30).lean() : [],
    typeof deps.bankMulti === 'function' ? deps.bankMulti(uid) : null,
    wdCbus.length ? PendingPayout.find({ createdAt: { $gte: long }, userId: { $ne: uid }, $or: [{ cbu: { $in: wdCbus } }, { resolvedCbu: { $in: wdCbus } }] }).select('username').limit(60).lean() : []
  ]);
  const mask = (c) => { const dd = digits(c); return dd.length > 6 ? '…' + dd.slice(-6) : (c || ''); };
  return {
    user: {
      id: u.id, username: u.username, createdAt: u.createdAt, lastLogin: u.lastLogin, phoneVerified: !!u.phoneVerified,
      phone: u.phone ? (digits(u.phone).length > 4 ? '•••' + digits(u.phone).slice(-4) : '•••') : null,
      isBlocked: !!u.isBlocked, blockReason: u.blockReason, blockedAt: u.blockedAt, blockedBy: u.blockedBy, registrationIp: u.registrationIp, registrationUserAgent: String(u.registrationUserAgent || '').slice(0, 160),
      devices: devices.length, lastDevice: u.lastDevice || null, fraudNotes: (u.fraudNotes || []).slice(-10), review: (u.fraudReview && u.fraudReview.status) ? u.fraudReview : null,
      source: u.acquisitionSource, campaign: u.acquisitionCampaign, referralCode: u.referralCode, platform: u.platform || 'jugaygana',
      savedAccount: u.withdrawalAccount ? { titular: u.withdrawalAccount.titular, cbu: mask(u.withdrawalAccount.cbu) } : null
    },
    deposits: ins.map((b) => ({ at: b.date || b.createdAt, amount: b.amount, payer: b.fromName, cuit: b.fromCUIT, cbu: mask(b.fromCBU), status: b.matchStatus, provider: b.provider || 'hgcash' })),
    withdrawals: pays.map((p) => ({ at: p.createdAt, amount: p.amount, status: p.status, titular: p.titular, realHolder: p.lookupName, cbu: mask(p.resolvedCbu || p.cbu), alias: p.alias, paidAt: p.paidAt, paidBy: p.paidBy, error: p.error ? String(p.error).slice(0, 160) : null })),
    transactions: txs.map((t) => ({ at: t.timestamp, type: t.type, amount: t.amount, bonus: t.bonus || 0, status: t.status, source: t.metadata && t.metadata.source, description: String(t.description || '').slice(0, 120) })),
    linked: {
      sameDevice, sameIp, samePhone,
      sameBank: bank && Array.isArray(bank.accounts) ? bank.accounts.map((a) => ({ username: a.username, isBlocked: !!a.isBlocked })) : [],
      bankHolders: bank && Array.isArray(bank.holders) ? bank.holders.slice(0, 6) : [],
      sameWithdrawCbu: [...new Set(sameWd.map((p) => p.username).filter((n) => n && n !== u.username))].map((username) => ({ username })),
      referrals: refs
    }
  };
}

module.exports = { scan, caseFile, evaluate, freshEvidence, sameName, normName, bankIdOf, RULES, MAX_CANDIDATES, MAX_MS };
