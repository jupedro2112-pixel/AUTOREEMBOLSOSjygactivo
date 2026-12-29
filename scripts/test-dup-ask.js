// #267 MULTICUENTA: PREGUNTA AL CLIENTE — corre el bloque real de server.js con un mundo falso. Uso: node scripts/test-dup-ask.js
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('// ===== #267 MULTICUENTA: PREGUNTA AL CLIENTE ====='), b = src.indexOf('// ===== fin #267 MULTICUENTA: PREGUNTA AL CLIENTE =====');
const Module = require('module'); const _ol = Module._load;
Module._load = function (request, ...rest) { if (request === 'axios') return { post: async () => ({ data: {} }) }; if (/logger$/.test(request)) return { info() {}, warn() {}, error() {}, debug() {} }; return _ol.call(Module, request, ...rest); };
const sb = require('../src/services/supportBot');
Module._load = _ol;
let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log('  ✗ ' + n); } };
let S;
const match = (d, q) => Object.keys(q).every((k) => {
  const v = q[k];
  if (k === '$or') return v.some((x) => match(d, x));
  if (k === '$nor') return true;
  if (v && typeof v === 'object' && !(v instanceof Date)) { if ('$ne' in v) return d[k] !== v.$ne; if ('$lt' in v) return d[k] != null && d[k] < v.$lt; if ('$in' in v) return v.$in.includes(d[k]); if ('$gte' in v) return d[k] >= v.$gte; return true; }
  return v === null ? d[k] == null : d[k] === v;
});
const lean = (v) => ({ select: () => ({ lean: async () => v }), sort: () => ({ select: () => ({ lean: async () => v }) }) });
const world = {
  uuidv4: () => 'id' + Math.random(), logger: { warn: () => {}, info: () => {} }, supportBot: Object.assign({}, sb, { judgeDupAnswer: async () => S.judge }),
  io: { to: () => ({ emit: () => {} }) }, notifyAdmins: () => {}, BANK_DUP_ACTIVE_DAYS: 7,
  featureFlags: { isOnFresh: async (k) => S.flag && k === 'dupAsk', isOn: async () => S.sbOn },
  _bankDupOthersOfMovement: async () => S.others, _emitAdminOnlyChatNote: async (id, un, c) => { S.notes.push({ id, c }); },
  _sbCost: () => {}, _sbStat: () => {},
  Message: { create: async (d) => { S.msgs.push(d); }, findOne: (q) => lean(S.last && S.last.content === q.content ? { timestamp: new Date() } : null), exists: async () => S.human },
  BANK_IDENTITY_STATES: ['x'], _sbHumanQuery: () => ({}), Transaction: { exists: async () => S.recentDep },
  User: { findOne: (q) => lean(S.users.find((u) => match(u, q)) || null), updateOne: async (q, u) => { const d = S.users.find((x) => match(x, q)); if (!d) return { modifiedCount: 0 }; Object.assign(d, u.$set || {}); for (const k of Object.keys(u.$inc || {})) d[k] = (d[k] || 0) + u.$inc[k]; return { modifiedCount: 1 }; } },
  PendingPayout: { exists: async () => S.payout }, Comprobante: { exists: async () => S.comp }, BankMovement: { exists: async (q) => { if (q.$nor) return S.foreign; if (q.$or && q.matchedUserId === 'u2' && S.linkGone) return false; if (q.matchStatus === 'claiming') return S.claiming; return S.strong; } },
  plat: { getUserBalanceWithRetry: async () => S.bal }
};
const api = new Function(...Object.keys(world), src.slice(a, b) + '\nreturn { _dupAskMaybe, _dupAskAnswer };')(...Object.values(world));
const reset = (o) => { S = Object.assign({ flag: true, sbOn: true, others: ['u2'], msgs: [], notes: [], judge: { ok: true, answer: 'retire' }, payout: false, comp: false, claiming: false, strong: true, foreign: false, recentDep: false, human: false, mov: { fromCUIT: '20-12345678-9', fromCBU: '' }, bal: { success: true, balance: 10 },
  users: [{ id: 'u1', username: 'ana', role: 'user' }, { id: 'u2', username: 'anavieja', role: 'user', tokenVersion: 1 }] }, o || {}); };
const asked = () => { Object.assign(S.users[0], { dupAskAt: new Date(), dupAskOtherId: 'u2', dupAskOther: 'anavieja', dupAskState: 'asked', dupAskLink: [{ fromCUIT: '20-12345678-9' }] }); S.last = { content: sb.dupAskTemplate('anavieja') }; };
const msg = { timestamp: new Date() }, cfg = { model: 'x' };
(async () => {
  t('el bloque existe', a > 0 && b > a);
  reset(); await api._dupAskMaybe(S.users[0], S.mov);
  t('pregunta: le escribe al cliente con el usuario de la otra cuenta, deja nota interna y el estado', S.msgs.length === 1 && /anavieja/.test(S.msgs[0].content) && S.msgs[0].receiverId === 'u1' && S.notes.length === 1 && S.users[0].dupAskState === 'asked');
  await api._dupAskMaybe(S.users[0], S.mov);
  t('…una sola vez por semana', S.msgs.length === 1);
  reset({ flag: false }); await api._dupAskMaybe(S.users[0], S.mov); t('llave apagada: no pregunta', !S.msgs.length);
  reset({ sbOn: false }); await api._dupAskMaybe(S.users[0], S.mov); t('sin Soporte con IA: no pregunta', !S.msgs.length);
  reset({ others: ['u2', 'u3'] }); await api._dupAskMaybe(S.users[0], S.mov); t('varias cuentas: no pregunta (persona)', !S.msgs.length);
  reset(); S.users[1].isBlocked = true; await api._dupAskMaybe(S.users[0], S.mov); t('la otra ya bloqueada: no pregunta', !S.msgs.length);

  reset({ mov: { fromName: 'JUAN CARLOS GOMEZ' } }); await api._dupAskMaybe(S.users[0], S.mov); t('#267b vínculo solo por nombre (homónimos): no pregunta', !S.msgs.length);
  reset({ strong: false }); await api._dupAskMaybe(S.users[0], S.mov); t('#267b la otra cuenta no comparte CUIT / CBU: no pregunta', !S.msgs.length);
  reset(); Object.assign(S.users[0], { dupAskAt: new Date(Date.now() - 30 * 24 * 3600 * 1000), dupAskOtherId: 'u2', dupAskState: 'keep' }); await api._dupAskMaybe(S.users[0], S.mov); t('#267b ya dijo que esa cuenta se usa: no se le vuelve a preguntar', !S.msgs.length);
  reset({ human: true }); asked(); t('#267b después de la pregunta le escribió una persona: no se interpreta', (await api._dupAskAnswer('u1', 'ana', 'dala de baja', cfg, msg)) === '' && !S.users[1].isBlocked);
  reset(); asked(); world.PendingPayout.exists = async () => { throw new Error('x'); }; { const rr = await api._dupAskAnswer('u1', 'ana', 'dala de baja', cfg, msg); world.PendingPayout.exists = async () => S.payout; t('#267b una lectura falla a mitad ⇒ no bloquea, queda para una persona con nota (no colgado)', /persona/.test(rr) && !S.users[1].isBlocked && S.users[0].dupAskState === 'human' && S.notes.length === 1); }
  reset(); asked(); let r = await api._dupAskAnswer('u1', 'ana', 'si dala de baja', cfg, msg);
  t('pide la baja y la otra no tiene nada ⇒ se bloquea, marcada como baja a pedido, y se le avisa', /se dio de baja/.test(r) && S.users[1].isBlocked === true && !!S.users[1].dupRetiredAt && S.users[1].dupRetiredFor === 'u1' && S.users[1].tokenVersion === 2 && S.users[1].blockedBy === 'sistema (multicuenta)' && !/ana\b/.test(S.users[1].blockReason) && S.users[0].dupAskState === 'retired' && /dimos de baja la cuenta anavieja/.test(S.msgs[0].content) && S.notes.length === 2);
  for (const [n, o] of [['saldo', { bal: { success: true, balance: 5000 } }], ['saldo ilegible', { bal: { success: false } }], ['cuenta mudándose', { bal: { success: true, balance: 0, migrating: true } }], ['retiro abierto', { payout: true }], ['comprobante esperando', { comp: true }], ['carga en curso', { claiming: true }], ['cargas de otro titular', { foreign: true }], ['carga en las últimas 48 h', { recentDep: true }]]) {
    reset(o); asked(); r = await api._dupAskAnswer('u1', 'ana', 'dala de baja', cfg, msg);
    t(`pide la baja pero ${n} ⇒ NO se bloquea, persona`, /persona/.test(r) && !S.users[1].isBlocked && S.users[0].dupAskState === 'human' && S.msgs[0].content === sb.DUP_HUMAN_TEXT && /PIDIÓ LA BAJA/.test(S.notes[0].c));
  }
  reset({ linkGone: true }); asked(); t('#267c el vínculo ya no existe al contestar ⇒ no bloquea, persona', /persona/.test(await api._dupAskAnswer('u1', 'ana', 'dala de baja', cfg, msg)) && !S.users[1].isBlocked);
  reset({ judge: { ok: true, answer: 'keep' } }); asked(); r = await api._dupAskAnswer('u1', 'ana', 'es de mi hermano', cfg, msg);
  t('la usa otra persona ⇒ no se toca nada', /se sigue usando/.test(r) && !S.users[1].isBlocked && S.users[0].dupAskState === 'keep' && S.msgs[0].content === sb.DUP_KEEP_TEXT);
  for (const j of [{ ok: true, answer: 'unclear' }, { ok: false, answer: 'unclear' }]) {
    reset({ judge: j }); asked(); r = await api._dupAskAnswer('u1', 'ana', 'si', cfg, msg);
    t('respuesta dudosa / IA caída ⇒ nada al cliente, nota al agente, sigue el flujo normal', r === '' && !S.msgs.length && !S.users[1].isBlocked && S.users[0].dupAskState === 'human' && S.notes.length === 1);
  }
  reset(); asked(); S.last = { content: 'Hola, soy Juan del equipo' }; r = await api._dupAskAnswer('u1', 'ana', 'dala de baja', cfg, msg);
  t('si lo último que se le escribió no es la pregunta, no se interpreta nada', r === '' && !S.users[1].isBlocked && S.users[0].dupAskState === 'asked');
  reset(); asked(); S.users[0].dupAskAt = new Date(Date.now() - 25 * 3600 * 1000); r = await api._dupAskAnswer('u1', 'ana', 'dala de baja', cfg, msg);
  t('pasadas 24 h la pregunta venció', r === '' && !S.users[1].isBlocked);
  reset({ flag: false }); asked(); r = await api._dupAskAnswer('u1', 'ana', 'dala de baja', cfg, msg); t('llave apagada: no hace nada', r === '' && !S.users[1].isBlocked);
  reset(); asked(); await api._dupAskAnswer('u1', 'ana', 'dala de baja', cfg, msg); const n1 = S.msgs.length; r = await api._dupAskAnswer('u1', 'ana', 'dala de baja', cfg, msg);
  t('una respuesta se procesa una sola vez', r === '' && S.msgs.length === n1);
  t('servidor: se dispara tras la carga automática con multicuenta (no la asignada a mano) y el bot lo consulta primero', /if \(!assign && _dupBank\) \{ const _t267 = setTimeout\(\(\) => \{ _dupAskMaybe\(user, movement\); \}, 4000\)/.test(src) && /const _da = await _dupAskAnswer\(userId, username, text, cfg, msg\); if \(_da\) \{ await SupportBotLog\.updateOne/.test(src));
  t('servidor: una cuenta dada de baja a pedido no cuenta como bloqueada por abuso en la regla de 7 días', /const _ret = \(u\) => !!\(u\.isBlocked && u\.dupRetiredAt && u\.blockedBy === DUP_RETIRED_BY\)/.test(src) && /if \(!us\.length\) return true;/.test(src));
  t('textos sin link / teléfono', [sb.dupAskTemplate('ana1'), sb.dupRetiredTemplate('ana1'), sb.DUP_KEEP_TEXT, sb.DUP_HUMAN_TEXT].every((x) => sb.textIsSafe(x)));
  console.log(`${ok} OK · ${bad} fallas`); process.exit(bad ? 1 : 0);
})();
