// #250 Pedir solo el comprobante completo. Ejecuta el bloque REAL de server.js y el servicio REAL de IA con dobles de prueba.
// Uso: node scripts/test-receipt-ask.js
const fs = require('fs'), path = require('path'), Module = require('module');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const srv = read('server.js');
let ok = 0, fail = 0;
const t = (n, c) => { if (c) { ok++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n); } };
const cut = (a, b) => { const i = srv.indexOf(a), j = srv.indexOf(b, i); if (i < 0 || j < 0) throw new Error('no encontré ' + a); return srv.slice(i, j); };
const block = cut('// ===== #250 PEDIR COMPROBANTE COMPLETO', '// ===== fin #250');
const normName = cut('function _normName(s) {', '\n}\n') + '\n}\n';
const V = (x) => (x instanceof Date ? x.getTime() : x);
const hit = (d, q) => Object.keys(q).every((k) => { if (k === '$or') return q[k].some((s) => hit(d, s)); const c = q[k], v = d[k];
  if (c === null) return v == null;
  if (typeof c !== 'object' || c instanceof Date) return V(v) === V(c);
  return Object.keys(c).every((o) => o === '$in' ? c[o].includes(v) : o === '$ne' ? v !== c[o] : o === '$gte' ? v != null && V(v) >= V(c[o]) : o === '$gt' ? v != null && V(v) > V(c[o]) : (() => { throw new Error('op ' + o); })()); });
const chain = (v) => { const o = { select: () => o, sort: () => o, limit: () => o, lean: async () => v, then: (a, b) => Promise.resolve(v).then(a, b) }; return o; };
function world(over) {
  const T = Date.now();
  const W = Object.assign({ on: true, msgs: [{ id: 'm1', senderId: 'u', senderRole: 'user', type: 'image', timestamp: new Date(T - 30000) }], comps: [{ id: 'c1', messageId: 'm1', isComprobante: true }],
    txs: [], cs: { userId: 'u', status: 'open' }, sent: [], notes: [], cmd: {}, pushes: 0 }, over);
  const model = (arr) => ({ findOne: (q) => chain(arr().find((d) => hit(d, q)) || null), find: (q) => chain(arr().filter((d) => hit(d, q))), exists: async (q) => (arr().some((d) => hit(d, q)) ? { _id: 1 } : null) });
  const deps = {
    featureFlags: { isOn: async () => W.on }, _dniCbuActive: async () => W.dc || null, dniCbu: { decide: () => 'rango' }, ADMIN_ROLES: ['admin', 'depositor', 'withdrawer', 'publisher_admin', 'comunidad'],
    Message: Object.assign(model(() => W.msgs), { create: async (d) => { W.sent.push(d); W.msgs.push(d); } }),
    Comprobante: model(() => W.comps), Transaction: model(() => W.txs), User: model(() => [{ id: 'u' }]),
    ChatStatus: { findOne: () => chain(W.cs ? { ...W.cs } : null), findOneAndUpdate: (q, u) => { if (W.beforeClaim) W.beforeClaim(W); if (!hit(W.cs, q)) return chain(null); Object.assign(W.cs, u.$set || {}); for (const k in (u.$inc || {})) W.cs[k] = (W.cs[k] || 0) + u.$inc[k]; return chain({ ...W.cs }); } },
    renderSystemCommand: async (n, f, v) => { if (n in W.cmd) return W.cmd[n]; W.lastCmd = n; return f.replace('{faltan}', v.faltan); },
    uuidv4: () => 'id' + W.sent.length, io: { to: () => ({ emit() {} }) }, notifyAdmins() {}, sendPushIfOffline: async () => { W.pushes++; },
    _emitAdminOnlyChatNote: async (a, b, c) => { W.notes.push(c); }, logger: { info() {}, warn(m) { W.warn = m; } }, setTimeout: (f) => { f(); }
  };
  const F = new Function(...Object.keys(deps), normName + block + '\nreturn { _receiptMissing, _receiptAskMaybe, RECEIPT_ASK_MAX };')(...Object.values(deps));
  W.ask = (o) => F._receiptAskMaybe(Object.assign({ userId: 'u', username: 'juan', messageId: 'm1', compId: 'c1', missing: ['el monto'] }, o)); W.F = F; W.T = T; return W;
}
(async () => {
  const M = world().F._receiptMissing;
  t('completo: monto + titular ⇒ no falta nada', M({ amount: 1000, originHolder: 'Juan Pérez' }).length === 0);
  t('completo: monto + COELSA ⇒ no falta nada', M({ amount: 1000, coelsaCode: 'XJ8G7V957G41YMXDNEMPYR' }).length === 0);
  t('sin monto ⇒ falta el monto', M({ originHolder: 'Juan Pérez' }).join() === 'el monto');
  t('solo N° de operación ⇒ falta quién envía o el código', M({ amount: 1000, operationNumber: '12345678' }).length === 1);
  t('vacío ⇒ faltan los dos', M(null).length === 2);

  let W = world(); let r = await W.ask();
  t('incompleto ⇒ un pedido al cliente, firmado Soporte, type system', r === 'pedido' && W.sent.length === 1 && W.sent[0].senderUsername === 'Soporte' && W.sent[0].type === 'system' && /el monto/.test(W.sent[0].content) && W.notes.length === 1 && W.pushes === 1);
  t('otra foto enseguida ⇒ no repite', (await W.ask()) === 'recién pedido' && W.sent.length === 1);
  W.cs.receiptAskAt = new Date(Date.now() - 5 * 60000); r = await W.ask();
  t('segundo pedido ⇒ el otro texto', r === 'pedido' && W.lastCmd === '/sys_receipt_incomplete_2' && W.sent.length === 2);
  W.cs.receiptAskAt = new Date(Date.now() - 5 * 60000); r = await W.ask(); const n1 = W.notes.length;
  t('tercero ⇒ no se le escribe más, avisa al equipo', r === 'tope' && W.sent.length === 2 && /atendelo vos/.test(W.notes[n1 - 1]));
  W.cs.receiptAskAt = new Date(Date.now() - 5 * 60000); await W.ask();
  t('cuarto ⇒ ni siquiera repite la nota', W.sent.length === 2 && W.notes.length === n1);
  W.cs.receiptAskAt = new Date(Date.now() - 4 * 3600000); r = await W.ask();
  t('pasadas 3 h ⇒ arranca de cero', r === 'pedido' && W.cs.receiptAskCount === 1);
  W = world({ cs: { userId: 'u', status: 'open', receiptAskAt: new Date(Date.now() - 20 * 60000), receiptAskCount: 2 }, txs: [{ userId: 'u', type: 'deposit', timestamp: new Date(Date.now() - 15 * 60000) }] });
  t('una carga acreditada después del último pedido ⇒ arranca de cero', (await W.ask()) === 'pedido' && W.cs.receiptAskCount === 1);

  const no = async (n, over, o) => { const w = world(over); const x = await w.ask(o); t(n + ' ⇒ no escribe (' + x + ')', w.sent.length === 0 && x !== 'error'); };
  await no('completo', {}, { missing: [] });
  await no('llave apagada', { on: false });
  await no('ya entró la carga automática', { comps: [{ id: 'c1', autoCharged: true, bankMatchStatus: 'auto_charged' }] });
  await no('destino de otro CBU', { comps: [{ id: 'c1', bankMatchStatus: 'other_cbu' }] });
  await no('el cajero ya cargó', { txs: [{ userId: 'u', type: 'deposit', timestamp: new Date() }] });
  await no('chat en Pagos', { cs: { userId: 'u', status: 'payments' } });
  const img = { id: 'm1', senderId: 'u', senderRole: 'user', type: 'image', timestamp: new Date(Date.now() - 30000) };
  await no('un agente ya contestó', { msgs: [img, { id: 'a', receiverId: 'u', senderRole: 'depositor', type: 'text', timestamp: new Date() }] });
  const img2 = { id: 'm2', senderId: 'u', senderRole: 'user', type: 'image', timestamp: new Date() };
  await no('mandó otra imagen que todavía se lee', { msgs: [img, img2] });
  await no('mandó otra imagen completa', { msgs: [img, img2], comps: [{ id: 'c1', messageId: 'm1', isComprobante: true }, { id: 'c2', messageId: 'm2', isComprobante: true, amount: 5, originHolder: 'Juan Perez' }] });
  await no('comando vaciado', { cmd: { '/sys_receipt_incomplete': null } });
  const at = (m) => new Date(Date.now() - m * 60000);
  await no('M1: antes mandó uno completo', { msgs: [img, { ...img, id: 'm0', timestamp: at(3) }], comps: [{ id: 'c1', messageId: 'm1', isComprobante: true }, { id: 'c0', messageId: 'm0', isComprobante: true, amount: 5, originHolder: 'Juan Perez' }] });
  await no('M2: la carga entró justo antes de la foto', { txs: [{ userId: 'u', type: 'deposit', timestamp: at(3) }] });
  await no('M2: reenvío de una imagen cuya carga ya se hizo', { txs: [{ userId: 'u', type: 'deposit', timestamp: at(50) }] }, { depositSince: at(60) });
  await no('M3: el agente contestó con un comando rápido', { msgs: [img, { id: 'q', receiverId: 'u', senderId: 'system', senderRole: 'system', senderUsername: 'Sistema', type: 'system', timestamp: new Date() }] });
  await no('B1: una persona cerró el chat', { cs: { userId: 'u', status: 'closed' } });
  await no('CBU especial (#242)', { dc: { active: true } });
  W = world({ txs: [{ userId: 'u', type: 'deposit', timestamp: at(50) }] });
  t('una carga vieja de otra transferencia no calla el pedido', (await W.ask()) === 'pedido');
  W = world({ msgs: [img, { id: 'b', receiverId: 'u', senderId: 'system', senderRole: 'admin', senderUsername: 'Sistema', type: 'text', timestamp: new Date() }] });
  t('B2: el mensaje automático del CBU no cuenta como agente', (await W.ask()) === 'pedido');
  W = world({ cmd: { '/sys_receipt_incomplete': null } }); await W.ask();
  t('B3: primer texto vacío ⇒ no gasta el pedido ni sale el segundo', W.cs.receiptAskCount === undefined && W.sent.length === 0);
  W = world(); await W.ask({ soft: true }); W.cs.receiptAskAt = at(5); r = await W.ask({ soft: true });
  t('B7: con monto y N° de operación se pide una sola vez', r === 'tope' && W.sent.length === 1 && /una vez/.test(W.notes[W.notes.length - 1]));
  await no('otra instancia ganó el turno', { beforeClaim: (w) => { w.cs.receiptAskAt = new Date(); } });
  W = world({ msgs: [img, { id: 's', receiverId: 'u', senderRole: 'admin', type: 'system', timestamp: new Date() }] });
  t('un mensaje automático del sistema NO cuenta como agente', (await W.ask()) === 'pedido');
  W = world({ msgs: [img, { id: 'n', receiverId: 'u', senderRole: 'admin', type: 'text', adminOnly: true, timestamp: new Date() }] });
  t('una nota interna NO cuenta como respuesta', (await W.ask()) === 'pedido');

  // Enganches en el análisis
  const ana = cut('async function analyzeComprobanteFromMessage(', '\n// BANCO AUTOMÁTICO');
  t('sin la llave no se llama en ningún lado', (ana.match(/_receiptAskMaybe\(/g) || []).length === 3 && (ana.match(/if \(_askOn[^\n]*_receiptAskMaybe\(/g) || []).length === 3);
  t('otra imagen (no comprobante) solo se contesta si la IA dice que PARECE uno', /if \(_askOn && result\.looksReceipt\) _receiptAskMaybe/.test(ana));
  t('CBU especial ⇒ sale antes de pedir', ana.indexOf('if (_dcSpecial) return;') < ana.indexOf('if (_askOn) _receiptAskMaybe('));
  t('nunca se espera el pedido (no demora la carga)', !/await _receiptAskMaybe/.test(ana));
  t('B4: el pedido automático no tapa la alerta de "sin respuesta"', /x\.senderRole !== 'user' && !\(x\.type === 'system' && x\.senderUsername === 'Soporte'\)/.test(srv));
  t('el bloque no mueve plata', !/plat\.|jugaygana|girox|hgcashAutoCarga/.test(block));

  // IA: con y sin la opción
  const posts = []; let answer = {};
  const orig = Module._load; Module._load = function (n, ...a) { if (n === 'axios') return { post: async (u, b) => { posts.push(b); return { data: { content: [{ type: 'text', text: JSON.stringify(answer) }] } }; } }; if (/utils\/logger$/.test(n)) return { info() {}, warn() {}, error() {} }; return orig.call(this, n, ...a); };
  const ai = require(path.join(root, 'src/services/comprobanteAiService')); ai.applyConfig({ apiKey: 'x' });
  const px = 'data:image/png;base64,AAAA';
  answer = { es_comprobante: false, confianza: 0.3, parece_comprobante: true };
  let a = await ai.analyzeComprobante(px); const base = JSON.stringify(posts[0]);
  t('IA sin la opción: pedido de siempre y sin looksReceipt', !/parece_comprobante/.test(base) && !('looksReceipt' in a));
  await ai.analyzeComprobante(px, { payerDoc: false, looksReceipt: false });
  t('IA con las opciones en false: byte a byte igual', JSON.stringify(posts[1]) === base);
  a = await ai.analyzeComprobante(px, { looksReceipt: true });
  t('IA con la opción: pide el campo y lo devuelve', a.looksReceipt === true && posts[2].output_config.format.schema.required.includes('parece_comprobante') && /parece_comprobante/.test(JSON.stringify(posts[2].messages)));
  a = await ai.analyzeComprobante(px, { payerDoc: true, looksReceipt: true });
  t('IA con documentos + la opción: van los dos', a.payerDocs && a.looksReceipt === true && posts[3].output_config.format.schema.required.includes('documento_origen') && posts[3].output_config.format.schema.required.includes('parece_comprobante'));
  a = await ai.analyzeComprobante(px, { payerDoc: true });
  t('el esquema de documentos no quedó modificado', !posts[4].output_config.format.schema.required.includes('parece_comprobante'));
  Module._load = orig;
  const ff = read('src/services/featureFlags.js');
  t('llave apagada de fábrica, en COMANDOS (no en Bancos)', /receiptAsk: false/.test(ff) && /BANK_KEYS = Object\.freeze\(\['dniCbu', 'pepepay', 'sharedLedger'\]\)/.test(ff));
  t('los dos textos se editan en COMANDOS', /name: '\/sys_receipt_incomplete',/.test(srv) && /name: '\/sys_receipt_incomplete_2',/.test(srv));
  console.log(`${ok} OK · ${fail} fallas`); process.exit(fail ? 1 : 0);
})();
