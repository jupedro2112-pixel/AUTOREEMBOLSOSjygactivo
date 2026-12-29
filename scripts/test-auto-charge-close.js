// #263 — el chat se cierra solo a los 3 s de una carga automática. Corre sin node_modules: recorta el bloque de server.js.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('// ===== #263 CIERRE TRAS CARGA AUTOMÁTICA ====='), b = src.indexOf('// ===== fin #263 CIERRE TRAS CARGA AUTOMÁTICA =====');
let ok = 0, bad = 0; const t = (n, c, x) => { if (c) ok++; else { bad++; console.log('  ✗ ' + n + (x ? ' :: ' + JSON.stringify(x) : '')); } };
t('el bloque existe', a > 0 && b > a);
function world(o) {
  const S = Object.assign({ status: 'open', after: false, afterLate: false, payout: false, pend: '', closed: 0, notified: 0, n: 0 }, o);
  const ChatStatus = { findOne: () => ({ select: () => ({ lean: async () => (S.status ? { status: S.status, pendingSince: S.waiting || null } : null) }) }),
    updateOne: async (q, u) => { if (q.status === 'open') { if (S.status !== 'open') return { modifiedCount: 0 }; S.status = 'closed'; S.closedBy = u.$set.closedBy; S.closed++; return { modifiedCount: 1 }; } S.status = 'open'; S.reopened = true; return { modifiedCount: 1 }; } };
  const Message = { exists: async () => { S.n++; return S.n === 1 ? S.after : S.afterLate; } };
  const PendingPayout = { exists: async () => S.payout }, Comprobante = { exists: async () => !!S.receipt };
  const fn = new Function('Comprobante', '_emitAdminOnlyChatNote', 'ChatStatus', 'Message', 'PendingPayout', '_sbPendingForHuman', 'notifyAdmins', 'logger', src.slice(a, b) + '\nreturn { _autoChargeCloseChat, _autoChargeCloseSoon, AUTO_CHARGE_CLOSE_MS };');
  return Object.assign(fn(Comprobante, async () => { S.note = (S.note || 0) + 1; }, ChatStatus, Message, PendingPayout, async () => S.pend, (ev, d) => { S.notified++; S.ev = ev; S.d = d; }, { warn() {} }), { S });
}
(async () => {
  let w = world({}); let r = await w._autoChargeCloseChat('u1', new Date());
  t('chat abierto y sin nada pendiente ⇒ se cierra y avisa al panel', r === true && w.S.status === 'closed' && w.S.notified === 1 && w.S.ev === 'chat_closed' && /carga automática/.test(w.S.closedBy) && w.AUTO_CHARGE_CLOSE_MS === 3000);
  w = world({ status: 'closed' }); r = await w._autoChargeCloseChat('u1', new Date()); t('ya cerrado por un agente ⇒ no hace nada', r === false && !w.S.closed && !w.S.notified);
  w = world({ after: true }); r = await w._autoChargeCloseChat('u1', new Date()); t('el cliente escribió después de la carga ⇒ queda abierto', r === false && w.S.status === 'open');
  w = world({ payout: true }); r = await w._autoChargeCloseChat('u1', new Date()); t('retiro sin terminar ⇒ queda abierto', r === false && w.S.status === 'open');
  w = world({ pend: 'pasó a una persona' }); r = await w._autoChargeCloseChat('u1', new Date()); t('pase a una persona sin atender ⇒ queda abierto', r === false && w.S.status === 'open');
  w = world({ afterLate: true }); r = await w._autoChargeCloseChat('u1', new Date()); t('escribió justo mientras se cerraba ⇒ vuelve a Abiertos, sin aviso de cierre', r === false && w.S.status === 'open' && w.S.reopened && !w.S.notified);
  w = world({ waiting: new Date() }); r = await w._autoChargeCloseChat('u1', new Date()); t('(auditoría) el reloj de demora volvió a correr (escribió tras ver "acreditado") ⇒ queda abierto', r === false && w.S.status === 'open');
  w = world({ receipt: true }); r = await w._autoChargeCloseChat('u1', new Date()); t('(auditoría) otro comprobante suyo sin resolver ⇒ queda abierto', r === false && w.S.status === 'open');
  w = world({}); await w._autoChargeCloseChat('u1', new Date()); t('al cerrar deja una nota interna', w.S.note === 1);
  t('solo la carga AUTOMÁTICA lo dispara (no la asignada a mano desde la bandeja), después de acreditar', /_emitHgcashUpdate\('cargado', movement\.movementId\);\n    if \(!assign\) _autoChargeCloseSoon\(user\.id\);/.test(src));
  t('no toca plata ni escribe comprobantes', !/plat\.|Comprobante\.(update|find(One)?AndUpdate|create|delete)|Transaction|BankMovement/.test(src.slice(a, b).replace(/\/\/.*$/gm, '')));
  console.log(`${ok} OK · ${bad} fallas`); process.exit(bad ? 1 : 0);
})();
