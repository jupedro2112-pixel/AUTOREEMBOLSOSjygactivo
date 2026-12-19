// #260 SOPORTE CON IA — pruebas sin base ni red: el módulo (src/services/supportBot.js) y el bloque de server.js con dobles.
// Correr: node scripts/test-support-bot.js
const fs = require('fs'), path = require('path'), Module = require('module');
const root = path.join(__dirname, '..');
let okN = 0, bad = 0;
const t = (name, cond, extra) => { if (cond) { okN++; console.log('  ✓ ' + name); } else { bad++; console.log('  ✗ ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); } };

// axios y logger falsos para cargar el módulo real
const ax = { calls: [], next: null };
const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (request === 'axios') return { post: async (url, body, opts) => { ax.calls.push({ url, body, opts }); if (ax.next instanceof Error) throw ax.next; return ax.next; } };
  if (/utils\/logger$/.test(request)) return { info() {}, warn() {}, error() {}, debug() {} };
  return origLoad.call(Module, request, parent, ...rest);
};
const sb = require(path.join(root, 'src/services/supportBot.js'));
Module._load = origLoad;
const aiResp = (o, extra) => ({ data: Object.assign({ stop_reason: 'end_turn', model: 'claude-haiku-5-5', usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: 'text', text: JSON.stringify(Object.assign({ reply: '', handoff: false, handoff_reason: '', ignore: false, learn_question: '', learn_answer: '' }, o)) }] }, extra || {}) });

(async () => {
  console.log('1) Módulo');
  t('reclamo detectado', sb.isComplaint('no me llegó la carga') && sb.isComplaint('hace 2 horas que espero el retiro') && sb.isComplaint('son unos estafadores') && sb.isComplaint('Todavía no me acreditaron'));
  t('pregunta común no es reclamo', !sb.isComplaint('hola como hago para cargar') && !sb.isComplaint('cual es el minimo de retiro'));
  t('texto con CBU / link / teléfono / @ no es seguro', !sb.textIsSafe('transferí al 0000003100012345678901') && !sb.textIsSafe('entrá a https://algo') && !sb.textIsSafe('escribime al 11 5555 4444 22') && !sb.textIsSafe('hablale a @pepe') && sb.textIsSafe('El mínimo de retiro es $4.999'));
  const learned = [{ id: 'a', question: 'como hago para cargar saldo', variants: ['como cargo fichas'], answer: 'Tocá CBU y mandá el comprobante.' }];
  t('aprendida: pregunta parecida la encuentra', (sb.bestLearned('hola, como hago para cargar saldo?', learned) || {}).entry === learned[0]);
  t('aprendida: variante', !!sb.bestLearned('como cargo fichas', learned));
  t('aprendida: otra pregunta no', sb.bestLearned('cuanto tarda un retiro en llegar', learned) === null);
  t('aprendida: un reclamo nunca', sb.bestLearned('como hago para cargar saldo si no me llego la carga', learned) === null);
  t('aprendida: un saludo solo no trae nada', sb.bestLearned('hola buenas', learned) === null);
  const corta = [{ id: 'c', question: 'como hago para cargar', variants: [], answer: 'x' }];
  t('aprendida (A1): "ya cargué y nada", "cargame", "me cargas?" NO reciben la respuesta de "cómo cargar"', !sb.bestLearned('ya cargué y nada', corta) && !sb.bestLearned('cargame', corta) && !sb.bestLearned('me cargas?', corta) && !!sb.bestLearned('como hago para cargar?', corta));
  t('reclamos nuevos: no me deja, dónde está, cuándo me pagan, ya transferí, hablar con alguien, ??', ['no me deja retirar', 'donde está mi plata', 'cuando me pagan', 'ya transferí', 'pagame', 'me falta plata', 'error al retirar', 'quiero hablar con alguien', 'hola??'].every((x) => sb.isComplaint(x)));
  t('un saludo no es un reclamo', !sb.isComplaint('hola') && !sb.isComplaint('buenas tardes') && !sb.isComplaint('gracias!'));
  t('alias y links cortos no son seguros', !sb.textIsSafe('alias sala.vip.mp') && !sb.textIsSafe('bit.ly/abc') && !sb.textIsSafe('jugaygana44 punto bet') && sb.textIsSafe('Listo. Tocá el botón CBU del chat y mandá el comprobante.'));
  t('demora: entre el mínimo y el máximo, más larga si el texto es largo', sb.typingSeconds('hola', 5, 10, 0) === 5 && sb.typingSeconds('hola', 5, 10, 1) === 10 && sb.typingSeconds('x'.repeat(300), 5, 10, 0) > 5 && sb.typingSeconds('x'.repeat(5000), 5, 10, 1) === 25);
  t('costo: Haiku 1.000 de entrada + 100 de salida', sb.costMicro('claude-haiku-5-5', { input_tokens: 1000, output_tokens: 100 }) === 150);
  t('costo: modelo desconocido = el más caro', sb.costMicro('otro', { input_tokens: 1000 }) === 4000);
  t('no llama al cliente con el nombre del bot', sb.stripAgentVocative('¡De nada, Sofi!', 'Sofi') === '¡De nada!' && sb.stripAgentVocative('Soy Sofi, del equipo', 'Sofi') === 'Soy Sofi, del equipo');
  t('el pedido no trae el CBU ni dice que niegue ser un bot', !/\d{10,}/.test(sb.stablePrompt()) && /no lo niegues/.test(sb.stablePrompt()) && /handoff/.test(sb.stablePrompt()));

  console.log('2) Llamada a la IA');
  sb.applyConfig({ apiKey: '' }); const envKey = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
  let r = await sb.generateReply({ history: [{ role: 'user', text: 'hola' }] });
  t('sin clave ⇒ no disponible, sin llamar', !r.ok && r.unavailable === true && ax.calls.length === 0);
  sb.applyConfig({ apiKey: 'k-test' });
  ax.next = aiResp({ reply: 'Tocá el botón CBU y mandame el comprobante 🙌', learn_question: 'como cargar', learn_answer: 'Tocá el botón CBU y mandá el comprobante.' });
  r = await sb.generateReply({ agentName: 'Sofi', model: 'claude-haiku-5-5', facts: { brand: 'x' }, user: { username: 'u' }, history: [{ role: 'assistant', text: 'viejo' }, { role: 'user', text: '[cliente] hola' }, { role: 'user', text: '[cliente] como cargo' }] });
  const call = ax.calls[ax.calls.length - 1];
  t('respuesta normal', r.ok && !r.handoff && /CBU/.test(r.reply) && r.learnQuestion === 'como cargar');
  t('pedido: clave en el header, modelo, esquema, charla que arranca con el cliente y turnos juntados', call.opts.headers['x-api-key'] === 'k-test' && call.body.model === 'claude-haiku-5-5' && call.body.output_config.format.type === 'json_schema' && call.body.messages.length === 1 && call.body.messages[0].role === 'user' && /como cargo/.test(call.body.messages[0].content));
  t('Haiku: sin respaldo del servidor (da 400)', call.body.fallbacks === undefined && !call.opts.headers['anthropic-beta']);
  await sb.generateReply({ model: 'claude-opus-5-5', history: [{ role: 'user', text: 'hola' }] });
  t('Opus: con respaldo', ax.calls[ax.calls.length - 1].body.fallbacks === 'default');
  ax.next = aiResp({ approve: true, answer: 'Tocá el botón CBU, transferí y mandá el comprobante completo.', reason: 'general' });
  let j = await sb.judgeLearned({ question: 'como hago para cargar saldo', answer: 'toca cbu transferi y manda el comprobante', facts: {} });
  t('revisión automática: una respuesta general se aprueba con el texto corregido', j.ok && j.approve === true && j.answer.startsWith('Tocá el botón CBU'));
  t('revisión automática: no manda el pedido del respaldo ni la beta', !ax.calls[ax.calls.length - 1].body.fallbacks && !ax.calls[ax.calls.length - 1].opts.headers['anthropic-beta']);
  ax.next = aiResp({ approve: true, answer: 'Transferí al alias sala.vip.mp', reason: 'x' });
  j = await sb.judgeLearned({ question: 'como hago para cargar saldo', answer: 'x', facts: {} });
  t('revisión automática: aunque la IA apruebe, nada con alias / link / CBU', j.ok && j.approve === false && j.answer === '');
  ax.next = aiResp({ approve: true, answer: 'Ya te lo reviso', reason: 'x' });
  j = await sb.judgeLearned({ question: 'no me llegó la carga', answer: 'x', facts: {} });
  t('revisión automática: un reclamo nunca se aprueba solo', j.ok && j.approve === false);
  ax.next = aiResp({ approve: false, answer: '', reason: 'habla de un caso puntual' });
  j = await sb.judgeLearned({ question: 'cuanto tarda el retiro', answer: 'ya te lo pasé', facts: {} });
  t('revisión automática: rechazo de la IA ⇒ no aprobada', j.ok && j.approve === false && /puntual/.test(j.reason));
  ax.next = aiResp({ reply: 'Transferí al 0000003100012345678901' });
  r = await sb.generateReply({ history: [{ role: 'user', text: 'cbu?' }] });
  t('una respuesta con un CBU no sale: pasa a una persona', r.ok && r.handoff === true && r.reply === '');
  ax.next = aiResp({ reply: 'ok', handoff: true, handoff_reason: 'carga', ignore: true, learn_question: 'q', learn_answer: 'a' });
  r = await sb.generateReply({ history: [{ role: 'user', text: 'x' }] });
  t('handoff gana sobre ignore y no aprende', r.handoff && !r.ignore && r.learnQuestion === '');
  ax.next = aiResp({}, { stop_reason: 'refusal' });
  r = await sb.generateReply({ history: [{ role: 'user', text: 'x' }] });
  t('la IA se niega ⇒ pasa a una persona', !r.ok && r.handoff === true);
  ax.next = Object.assign(new Error('x'), { response: { status: 401, data: { error: { message: 'invalid x-api-key' } } } });
  r = await sb.generateReply({ history: [{ role: 'user', text: 'x' }] });
  t('clave rechazada ⇒ no disponible', !r.ok && r.unavailable === true);
  ax.next = Object.assign(new Error('timeout'), {});
  r = await sb.generateReply({ history: [{ role: 'user', text: 'x' }] });
  t('corte de red ⇒ error común (no "sin saldo")', !r.ok && !r.unavailable);
  if (envKey) process.env.ANTHROPIC_API_KEY = envKey;

  console.log('3) Bloque de server.js');
  const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const a = src.indexOf('// ===== #260 SOPORTE CON IA'), g = src.indexOf('async function _sbGate', a), z = src.indexOf('// ===== fin #260 SOPORTE CON IA =====', a);
  t('el bloque existe y está marcado', a > 0 && g > a && z > g);
  t('las rutas van después de authMiddleware (TDZ)', a > src.indexOf('const authMiddleware'));
  const routes = src.slice(g, z).match(/app\.(get|post)\('[^']+'[^\n]*/g) || [];
  t('todas las rutas pasan por sesión, rol y la llave', routes.length === 7 && routes.every((l) => /authMiddleware, adminMiddleware, _sbGate/.test(l)), routes.length);
  t('la llave nace APAGADA', /supportBot: false/.test(fs.readFileSync(path.join(root, 'src/services/featureFlags.js'), 'utf8')));
  t('los dos caminos del mensaje del cliente y los dos del agente llaman al bot', (src.match(/_sbOnUserMessage\(/g) || []).length === 3 && (src.match(/_sbOnAgentMessage\(/g) || []).length === 3);
  const fnSrc = src.slice(a, g);
  t('el bloque no toca plata ni comprobantes', !/plat\.|depositToUser|creditUserBalance|withdrawFromUser|Comprobante\.(update|create)|PendingPayout\.(update|create)|Transaction\.(update|create)/.test(fnSrc));

  // ── mundo falso ──
  let S;
  const chain = (val) => { const c = { select: () => c, sort: () => c, limit: () => c, lean: async () => (typeof val === 'function' ? val() : val), then: (res, rej) => Promise.resolve(typeof val === 'function' ? val() : val).then(res, rej) }; return c; };
  const reset = (o) => { S = Object.assign({ flag: true, cfg: { mode: 'reply', waitMin: 2, waitMax: 2 }, msg: { id: 'm1', senderId: 'u1', type: 'text', content: 'hola, como hago para cargar?', timestamp: new Date(Date.now() - 1000) }, newer: false, human: false, humanAfter: false, cs: { userId: 'u1', status: 'open' }, user: { id: 'u1', username: 'ana', createdAt: new Date(Date.now() - 5 * 864e5), phoneVerified: true }, recentImage: false, botReplies: 0, learned: [], learnedAll: [], ai: { ok: true, reply: 'Tocá CBU y mandá el comprobante 🙌', handoff: false, ignore: false, learnQuestion: '', learnAnswer: '', usage: { input_tokens: 10, output_tokens: 10 }, model: 'claude-haiku-5-5' }, aiCalls: 0, sent: [], notes: [], logs: {}, stats: {}, emits: [], closed: 0, created: [], newerCalls: 0, dupLog: false }, o || {}); };
  const world = {
    supportBot: Object.assign({}, sb, { isAvailable: () => S.aiKey !== false, generateReply: async (p) => { S.aiCalls++; S.aiArgs = p; return typeof S.ai === 'function' ? S.ai(p) : S.ai; }, judgeLearned: async (p) => { S.judgeCalls = (S.judgeCalls || 0) + 1; S.judgeArgs = p; return S.judge || { ok: true, approve: false, answer: '', reason: 'no' }; } }),
    featureFlags: { isOn: async () => S.flag, isOnFresh: async () => (S.flagFresh === undefined ? S.flag : S.flagFresh) },
    getConfig: async () => S.cfg, setConfig: async () => {},
    ADMIN_ROLES: ['admin', 'depositor', 'withdrawer', 'publisher_admin', 'comunidad'],
    _artDateKey: () => '2026-12-19', _projectLabel: () => 'sala.test',
    getRefundTiers: async () => ({ bronce: { upTo: 30000, daily: 3, weekly: 3, monthly: 3 }, plata: { upTo: 100000, daily: 5, weekly: 5, monthly: 5 }, oro: { daily: 10, weekly: 10, monthly: 10 } }),
    REFUND_TIER_META: { bronce: { label: 'Bronce' }, plata: { label: 'Plata' }, oro: { label: 'Oro' } },
    getRouletteGateConfig: async () => ({ enabled: true, minDeposits: 10, days: 30 }),
    _isAutoClientMessage: (c) => /^🎁/.test(String(c)),
    uuidv4: () => 'id' + Math.random().toString(36).slice(2),
    logger: { info() {}, warn(m) { S.warn = m; }, error() {} },
    renderSystemCommand: async (n, fb) => (S.handoffText === undefined ? fb : S.handoffText),
    _emitAdminOnlyChatNote: async (u, n, c) => { S.notes.push(c); },
    notifyAdmins: (ev, d) => { S.emits.push(['admins', ev]); },
    sendPushIfOffline: async () => {}, delayClockResolve: async () => { S.clock = (S.clock || 0) + 1; },
    io: { to: (room) => ({ emit: (ev, d) => S.emits.push([room, ev, d]) }) },
    Message: {
      findOne: (q) => chain(() => (q.id ? S.msg : (q.type === 'image' ? S.lastImage : S.lastHuman)) || null),
      exists: async (q) => { if (q.type === 'image') return S.recentImage; if (q.senderRole === 'user') { S.newerCalls++; return typeof S.newer === 'function' ? S.newer(S.newerCalls) : S.newer; } return (q.timestamp.$gt.getTime() === new Date(S.msg.timestamp).getTime()) ? S.humanAfter : S.human; },
      find: () => chain(() => [{ senderId: 'u1', senderRole: 'user', content: S.msg.content, type: 'text' }]),
      countDocuments: async () => S.botReplies,
      create: async (d) => { S.sent.push(d); return d; }
    },
    ChatStatus: {
      findOne: () => chain(() => S.cs),
      updateOne: async (q, u) => { if (q.status === 'open' && u.$set.status === 'closed') { if (S.cs.status === 'open') { S.cs.status = 'closed'; S.closed++; return { modifiedCount: 1 }; } return { modifiedCount: 0 }; } Object.assign(S.cs, u.$set); return { modifiedCount: 1 }; },
      findOneAndUpdate: (q, u) => chain(() => { const lim = q.$or[2].sbHandoffAt.$lt; if (S.cs.sbHandoffAt && S.cs.sbHandoffAt >= lim) return null; Object.assign(S.cs, u.$set); return S.cs; })
    },
    User: { findOne: () => chain(() => S.user) },
    Transaction: { countDocuments: async () => 0, findOne: () => chain(() => null), exists: async () => !!S.depAfter },
    Comprobante: { countDocuments: async () => S.pendingReceipts || 0 },
    PendingPayout: { findOne: () => chain(() => S.payout || null) },
    Command: { find: () => chain(() => [{ name: '/hola', response: 'Hola! Para cargar tocá el botón CBU del chat.' }, { name: '/cbu', response: 'CBU 0000003100012345678901 alias sala.mp' }, { name: '/sys_x', response: 'Mensaje automático del sistema, largo.' }]) },
    SupportBotLog: {
      create: async (d) => { if (S.dupLog) { const e = new Error('dup'); e.code = 11000; throw e; } S.logs[d.messageId] = Object.assign({ agentAnswer: '' }, d); return d; },
      updateOne: async (q, u) => { Object.assign(S.logs[q.messageId] || (S.logs[q.messageId] = {}), u.$set); return {}; },
      findOneAndUpdate: (q, u) => chain(() => { const l = Object.values(S.logs).find((x) => x.userId === q.userId && x.agentAnswer === ''); if (!l) return null; const before = Object.assign({}, l); Object.assign(l, u.$set); return before; })
    },
    SupportBotStat: { findOne: () => chain(() => ({ aiCalls: S.dayCalls || 0 })), updateOne: async (q, u) => { for (const k of Object.keys(u.$inc)) S.stats[k] = (S.stats[k] || 0) + u.$inc[k]; return {}; } },
    SupportBotLearned: {
      find: (q) => chain(() => (q && q.status === 'approved' ? S.learned : S.learnedAll)),
      updateOne: async (q, u) => { S.learnUpd = { q, u }; return {}; }, countDocuments: async () => S.pendingCount || 0,
      create: async (d) => { S.created.push(d); return d; }, deleteMany: async (q) => { S.deleted = q; return {}; },
      findOneAndUpdate: (q, u) => chain(() => { S.autoQ = q; const it = S.autoItem; if (!it || it.status !== 'pending' || q.source !== 'agent' || it.source !== 'agent' || it.autoChecked || (it.count || 0) < q.count.$gte) return null; it.autoChecked = true; return Object.assign({}, it); })
    },
    setTimeout: (fn) => { const h = setTimeout(fn, 0); return h; }, clearTimeout
  };
  const names = Object.keys(world);
  const api = new Function(...names, fnSrc + '\nreturn { _sbAutoReview, _sbRun, _sbOnUserMessage, _sbOnAgentMessage, _sbNormCfg, _sbFacts, _sbCfg, _sbLearnSave, reset: () => { _sbCfgCache = { at: 0, v: null }; _sbFactsCache = { at: 0, v: null }; _sbLearnedCache = { at: 0, v: null }; _sbAiDownUntil = 0; _sbDayCalls = { at: 0, day: \'\', n: 0 }; _sbUserCalls.clear(); }, _sbPublicMsg, _sbAiBudget };')(...names.map((n) => world[n]));
  const run = async (o) => { reset(o); api.reset(); const res = await api._sbRun('u1', 'ana', 'm1'); await new Promise((r) => setTimeout(r, 5)); return res; };
  const toClient = () => S.sent.filter((m) => m.receiverId === 'u1');

  let res = await run({ flag: false });
  t('llave apagada ⇒ no hace nada', res === 'apagado' && !S.sent.length && !Object.keys(S.logs).length && S.aiCalls === 0);

  res = await run({ cfg: {} });
  t('de fábrica = APRENDIZAJE: llama a la IA, anota el borrador y NO le escribe al cliente', res === 'ai' && S.aiCalls === 1 && !S.sent.length && S.logs.m1.draft && S.logs.m1.sent === false && !S.emits.length && S.cs.status === 'open', { res, sent: S.sent.length });
  res = await run({ cfg: { mode: 'learn' }, msg: { id: 'm1', senderId: 'u1', type: 'text', content: 'no me llegó la carga', timestamp: new Date() } });
  t('aprendizaje + reclamo ⇒ anotado, sin IA, sin escribir, sin nota', res === 'complaint' && S.aiCalls === 0 && !S.sent.length && !S.notes.length);
  res = await run({ cfg: { mode: 'learn' }, human: true, humanAfter: true, recentImage: true });
  t('aprendizaje: aunque atienda una persona igual anota el borrador (para comparar)', res === 'ai' && !S.sent.length);

  res = await run();
  const m = toClient()[0] || {};
  t('responder: sale UN mensaje, firmado con el nombre, marcado como bot, con "escribiendo…"', res === 'ai' && toClient().length === 1 && m.senderId === 'support-bot' && m.senderRole === 'admin' && m.type === 'text' && m.senderUsername === 'Soporte' && m.metadata.bot === true && S.emits.some((e) => e[1] === 'admin_typing') && S.emits.some((e) => e[1] === 'admin_stop_typing'), { res, m });
  t('al CLIENTE el mensaje le llega sin la marca del bot; al panel, con la marca', (() => { const c = S.emits.find((e) => e[0] === 'user_u1' && e[1] === 'new_message'), p = S.emits.find((e) => e[0] === 'chat_u1' && e[1] === 'new_message'); return c && p && c[2].senderId === 'admin' && c[2].metadata === undefined && p[2].senderId === 'support-bot' && p[2].metadata.bot === true; })());
  t('responder: el chat resuelto sale de Abiertos y frena el reloj de demora', S.cs.status === 'closed' && S.closed === 1 && S.clock === 1 && S.logs.m1.sent === true && S.stats.sent === 1);
  t('la IA recibe la charla marcada y los datos sin CBU', S.aiArgs.history[0].text.startsWith('[cliente] ') && !/\d{10,}/.test(JSON.stringify(S.aiArgs.facts)) && S.aiArgs.facts.officialTexts.length === 1 && S.aiArgs.facts.withdrawMin === 4999, S.aiArgs.facts.officialTexts);
  res = await run({ cfg: { mode: 'reply', closeOnReply: false, waitMin: 2, waitMax: 2 } });
  t('responder sin "cerrar el chat": contesta, queda abierto y frena igual el reloj de demora', toClient().length === 1 && S.cs.status === 'open' && S.clock === 1);
  res = await run({ pendingReceipts: 1 });
  t('tiene un comprobante esperando ⇒ no se mete ni cierra', res === 'skipped' && !S.sent.length && S.aiCalls === 0 && S.cs.status === 'open');
  res = await run({ payout: { status: 'pending_review', amount: 9000 } });
  t('tiene un retiro sin terminar ⇒ no se mete', res === 'skipped' && !S.sent.length && S.cs.status === 'open');
  res = await run({ payout: { status: 'paid', amount: 9000 } });
  t('retiro ya pagado ⇒ contesta normal', res === 'ai' && toClient().length === 1);
  res = await run({ lastImage: { timestamp: new Date(Date.now() - 3 * 3600e3) } });
  t('imagen de hace 3 h que nadie atendió y sin carga después ⇒ no se mete', res === 'skipped' && !S.sent.length && /imagen/.test(S.logs.m1.reason));
  res = await run({ lastImage: { timestamp: new Date(Date.now() - 3 * 3600e3) }, depAfter: true });
  t('imagen de hace 3 h con la carga ya acreditada ⇒ contesta', res === 'ai' && toClient().length === 1);
  res = await run({ cs: { userId: 'u1', status: 'open', sbHandoffAt: new Date(Date.now() - 2 * 3600e3) } });
  t('pasó a una persona hace 2 h y nadie lo atendió ⇒ el bot no lo contesta ni lo cierra', res === 'skipped' && !S.sent.length && /nadie/.test(S.logs.m1.reason));
  res = await run({ cs: { userId: 'u1', status: 'open', sbHandoffAt: new Date(Date.now() - 5 * 3600e3) }, lastHuman: { timestamp: new Date(Date.now() - 4 * 3600e3) } });
  t('pase viejo que una persona ya atendió ⇒ contesta normal', res === 'ai' && toClient().length === 1);
  res = await run({ dayCalls: 3000 });
  t('tope de llamadas a la IA del día ⇒ no llama', res === 'skipped' && S.aiCalls === 0 && /tope/.test(S.logs.m1.reason));
  reset(); api.reset(); for (let i = 0; i < 15; i++) await api._sbAiBudget('u9', { dailyAiMax: 3000 });
  t('tope por cliente por hora', (await api._sbAiBudget('u9', { dailyAiMax: 3000 })) !== '' && (await api._sbAiBudget('otro', { dailyAiMax: 3000 })) === '');

  res = await run({ newer: true });
  t('hay un mensaje más nuevo del cliente ⇒ no contesta este (ni lo anota)', res === 'hay uno más nuevo' && !S.sent.length && !S.logs.m1);
  res = await run({ dupLog: true });
  t('otra instancia tomó el mensaje ⇒ sale', res === 'lo tomó otra instancia' && S.aiCalls === 0 && !S.sent.length);
  res = await run({ human: true });
  t('una persona escribió hace poco ⇒ el bot no se mete', res === 'skipped' && S.aiCalls === 0 && !S.sent.length && /persona/.test(S.logs.m1.reason));
  res = await run({ cs: { userId: 'u1', status: 'payments' } });
  t('chat en Pagos ⇒ no se mete', res === 'skipped' && !S.sent.length);
  res = await run({ cs: { userId: 'u1', status: 'open', sbMuteUntil: new Date(Date.now() + 3600e3) } });
  t('silenciado ⇒ no contesta', res === 'skipped' && S.aiCalls === 0);
  res = await run({ cs: { userId: 'u1', status: 'open', sbHandoffAt: new Date(Date.now() - 60e3) } });
  t('ya pasó a una persona hace un minuto ⇒ no contesta', res === 'skipped' && S.aiCalls === 0 && !S.sent.length);
  res = await run({ recentImage: true });
  t('mandó una imagen hace poco (comprobante) ⇒ no se mete', res === 'skipped' && S.aiCalls === 0 && !S.sent.length);

  res = await run({ msg: { id: 'm1', senderId: 'u1', type: 'text', content: 'hace 2 horas que espero el retiro', timestamp: new Date(Date.now() - 1000) } });
  t('reclamo ⇒ sin IA, nota 🤖➡️👤 al equipo, UNA frase de espera y el chat queda ABIERTO', res === 'complaint' && S.aiCalls === 0 && S.notes.length === 1 && /🤖➡️👤/.test(S.notes[0]) && toClient().length === 1 && /reviso/.test(toClient()[0].content) && S.cs.status === 'open' && !!S.cs.sbHandoffAt && !S.clock, { res, notes: S.notes, sent: S.sent.length });
  res = await run({ handoffText: '', msg: { id: 'm1', senderId: 'u1', type: 'text', content: 'no me llegó la carga', timestamp: new Date(Date.now() - 1000) } });
  t('frase de espera vaciada en COMANDOS ⇒ solo avisa al equipo', S.notes.length === 1 && !toClient().length);
  res = await run({ user: { id: 'u1', username: 'ana', createdAt: new Date(), isBlocked: true } });
  t('cuenta bloqueada ⇒ a una persona, sin IA', res === 'complaint' && S.aiCalls === 0 && S.notes.length === 1);
  res = await run({ botReplies: 6 });
  t('tope de respuestas por charla ⇒ a una persona', res === 'handoff' && S.aiCalls === 0 && S.notes.length === 1);
  res = await run({ ai: { ok: true, reply: 'Dame un segundo que lo miro', handoff: true, handoffReason: 'pregunta por un bono', usage: null } });
  t('la IA pide pasar ⇒ nota con el motivo, su frase al cliente, chat abierto', res === 'handoff' && /bono/.test(S.notes[0]) && toClient().length === 1 && S.cs.status === 'open');
  res = await run({ ai: { ok: false, error: 'IA 500' } });
  t('la IA falla ⇒ no escribe nada y el chat queda abierto para el equipo', res === 'error' && !S.sent.length && S.cs.status === 'open' && S.stats.errors === 1);
  res = await run({ aiKey: false });
  t('IA sin clave ⇒ no interviene', res === 'skipped' && S.aiCalls === 0 && !S.sent.length);
  res = await run({ ai: { ok: true, reply: 'Por acá te ayudo con tu cuenta 🙌', ignore: true, handoff: false } });
  t('fuera de tema ⇒ frase de cierre, silencio por unas horas, nota al equipo, chat abierto', res === 'ignore' && toClient().length === 1 && S.cs.sbMuteUntil > new Date() && S.notes.length === 1 && S.cs.status === 'open');

  res = await run({ learned: [{ id: 'L1', question: 'como hago para cargar', variants: [], answer: 'Tocá CBU, transferí y mandá el comprobante.' }] });
  t('respuesta aprendida y aprobada ⇒ contesta SIN IA y cuenta el uso', res === 'learned' && S.aiCalls === 0 && toClient()[0].content.startsWith('Tocá CBU') && S.learnUpd.u.$inc.uses === 1 && S.stats.learned === 1);
  res = await run({ learned: [{ id: 'L1', question: 'como hago para cargar', variants: [], answer: 'Mandá al 0000003100012345678901' }] });
  t('una aprendida con un CBU no sale (cinturón del envío)', !S.sent.length);

  res = await run({ humanAfter: true });
  t('una persona contestó mientras "escribía" ⇒ no manda nada', res === 'ai' && !S.sent.length && S.logs.m1.sent === false && S.cs.status === 'open');
  res = await run({ newer: (n) => n >= 2 });
  t('el cliente escribió de nuevo mientras "escribía" ⇒ no manda (contesta el nuevo)', !S.sent.length);
  res = await run({ flagFresh: false });
  t('llave apagada mientras "escribía" ⇒ no manda', !S.sent.length);

  // aprender de un agente
  reset({ cfg: { mode: 'learn' } }); api.reset(); await api._sbRun('u1', 'ana', 'm1');
  await api._sbOnAgentMessage('u1', 'Admi1', 'Tocá el botón CBU, transferí y mandame el comprobante completo', 'text');
  t('respuesta del agente ⇒ queda en la comparación y como candidata PARA APROBAR', S.logs.m1.agentAnswer.startsWith('Tocá') && S.logs.m1.agentName === 'Admi1' && S.created.length === 1 && S.created[0].status === 'pending' && S.created[0].source === 'agent', S.created);
  reset({ cfg: { mode: 'learn' } }); api.reset(); await api._sbRun('u1', 'ana', 'm1');
  await api._sbOnAgentMessage('u1', 'Admi1', 'Transferí al 0000003100012345678901 alias sala.mp', 'text');
  t('respuesta del agente con un CBU ⇒ no se guarda para aprender', S.created.length === 0 && !!S.logs.m1.agentAnswer);
  reset({ cfg: { mode: 'learn' } }); api.reset(); await api._sbRun('u1', 'ana', 'm1');
  await api._sbOnAgentMessage('u1', 'Admi1', 'Hola, buenas', 'text');
  t('el saludo del agente no se toma como la respuesta', !S.created.length && !S.logs.m1.agentAnswer);
  reset({ cfg: { mode: 'learn' }, pendingCount: 500 }); api.reset(); await api._sbRun('u1', 'ana', 'm1');
  await api._sbOnAgentMessage('u1', 'Admi1', 'Tocá el botón CBU, transferí y mandame el comprobante completo', 'text');
  t('cola para aprobar llena ⇒ no crea más candidatas', !S.created.length);
  await api._sbOnAgentMessage('u1', 'Admi1', '/cbu', 'text');
  reset({ flag: false }); await api._sbOnAgentMessage('u1', 'Admi1', 'hola que tal como estas', 'text');
  t('llave apagada ⇒ no aprende', !S.created.length);
  reset(); S.learnedAll = [{ id: 'X', question: 'como hago para cargar saldo', variants: [] }];
  await api._sbLearnSave({ question: 'como hago para cargar saldo?', answer: 'otra respuesta distinta', source: 'agent' });
  t('pregunta ya conocida ⇒ solo suma (no pisa la respuesta ni el estado)', !S.created.length && S.learnUpd.u.$inc.count === 1 && !S.learnUpd.u.$set);
  reset(); S.learnedAll = [{ id: 'X', status: 'approved', question: 'como hago para cargar saldo', variants: [] }];
  await api._sbLearnSave({ question: 'como hago yo para cargar saldo ahora', answer: 'otra respuesta distinta', source: 'ai' });
  t('a una APROBADA no se le agregan formas de preguntar solas', S.learnUpd && !S.learnUpd.u.$push, S.learnUpd);
  reset(); S.learnedAll = [{ id: 'X', status: 'pending', question: 'como hago para cargar saldo', variants: [] }];
  await api._sbLearnSave({ question: 'como hago yo para cargar saldo ahora', answer: 'otra respuesta distinta', source: 'ai' });
  t('a una pendiente sí', S.learnUpd && !!S.learnUpd.u.$push, S.learnUpd);
  // #260c aprobación automática
  const item = () => ({ id: 'L1', status: 'pending', source: 'agent', count: 2, question: 'como hago para cargar saldo', answer: 'toca cbu y manda el comprobante' });
  const okJ = { ok: true, approve: true, answer: 'Tocá el botón CBU y mandá el comprobante.', reason: 'general', usage: null };
  reset({ cfg: { mode: 'learn' }, autoItem: item(), judge: okJ }); api.reset();
  t('aprobar solo: de fábrica APAGADO ⇒ no revisa nada', (await api._sbAutoReview('L1')) === false && !S.judgeCalls && !S.learnUpd);
  reset({ cfg: { mode: 'learn', autoApprove: true }, autoItem: item(), judge: okJ }); api.reset();
  let ar = await api._sbAutoReview('L1');
  t('aprobar solo prendido: la IA la da por buena ⇒ queda aprobada con el texto revisado', S.judgeCalls === 1 && S.learnUpd.q.status === 'pending' && S.learnUpd.u.$set.status === 'approved' && S.learnUpd.u.$set.answer.startsWith('Tocá el botón') && /automática/.test(S.learnUpd.u.$set.reviewedBy), S.learnUpd);
  t('aprobar solo: la misma no se revisa dos veces', (await api._sbAutoReview('L1')) === false && S.judgeCalls === 1);
  reset({ cfg: { mode: 'learn', autoApprove: true }, autoItem: Object.assign(item(), { count: 1 }), judge: okJ }); api.reset();
  t('aprobar solo: una pregunta que apareció UNA sola vez no se revisa', (await api._sbAutoReview('L1')) === false && !S.judgeCalls);
  reset({ cfg: { mode: 'learn', autoApprove: true }, autoItem: item(), judge: { ok: true, approve: false, answer: '', reason: 'caso puntual' } }); api.reset();
  ar = await api._sbAutoReview('L1');
  t('aprobar solo: la IA dice que no ⇒ sigue pendiente, con el motivo anotado', ar === false && !S.learnUpd.u.$set.status && /No aprobada/.test(S.learnUpd.u.$set.autoNote));
  reset({ cfg: { mode: 'learn', autoApprove: true }, autoItem: item(), judge: { ok: false, error: 'IA 500' } }); api.reset();
  ar = await api._sbAutoReview('L1');
  t('aprobar solo: la IA falló ⇒ sigue pendiente y se puede volver a revisar', ar === false && S.learnUpd.u.$set.autoChecked === false && !S.learnUpd.u.$set.status);
  reset({ flag: false, cfg: { mode: 'learn', autoApprove: true }, autoItem: item(), judge: okJ }); api.reset();
  reset({ cfg: { mode: 'learn', autoApprove: true }, autoItem: Object.assign(item(), { source: 'ai' }), judge: okJ }); api.reset();
  t('aprobar solo: lo que propuso la IA (no un agente) NO se aprueba solo', (await api._sbAutoReview('L1')) === false && !S.judgeCalls);
  reset({ cfg: { mode: 'learn', autoApprove: true } }); api.reset(); S.learnedAll = [{ id: 'X', status: 'pending', source: 'ai', count: 1, question: 'como hago para cargar saldo', variants: [] }];
  await api._sbLearnSave({ question: 'como hago para cargar saldo', answer: 'toca el boton cbu y manda el comprobante', source: 'agent', agent: 'Admi1' });
  t('la respuesta del AGENTE reemplaza a la candidata pendiente que había escrito la IA', S.learnUpd.u.$set && S.learnUpd.u.$set.source === 'agent' && S.learnUpd.u.$set.answer.startsWith('toca el boton') && S.learnUpd.q.status === 'pending');
  reset({ cfg: { mode: 'learn', autoApprove: true } }); api.reset(); S.learnedAll = [{ id: 'X', status: 'approved', source: 'agent', count: 3, question: 'como hago para cargar saldo', variants: [] }];
  await api._sbLearnSave({ question: 'como hago para cargar saldo', answer: 'otra cosa distinta del agente', source: 'agent', agent: 'Admi1' });
  t('una APROBADA no se pisa con otra respuesta', !S.learnUpd.u.$set);
  reset({ cfg: { mode: 'learn', autoApprove: true }, pendingCount: 500 }); api.reset();
  await api._sbLearnSave({ question: 'a que hora abren la sala mañana', answer: 'estamos las 24 horas todos los dias', source: 'agent', agent: 'Admi1' });
  t('cola llena con aprobación automática: se van las pendientes más viejas y sigue juntando', S.created.length === 1);
  t('aprobar solo: con la llave apagada no hace nada', (await api._sbAutoReview('L1')) === false && !S.judgeCalls);
  t('aprobar solo: la tilde solo vale con true exacto', api._sbNormCfg({ autoApprove: 'si' }).autoApprove === false && api._sbNormCfg({}).autoApprove === false && api._sbNormCfg({ autoApprove: true }).autoApprove === true);

  // enganche: el mensaje del cliente
  reset(); api.reset(); let ran = 0; const realRun = api._sbRun;
  api._sbOnUserMessage('u1', 'ana', '/cbu', 'text', 'm1'); api._sbOnUserMessage('u1', 'ana', 'x', 'image', 'm1'); api._sbOnUserMessage('u1', 'ana', '🎁 Reembolso reclamado', 'text', 'm1');
  await new Promise((r) => setTimeout(r, 10));
  t('comandos, imágenes y avisos automáticos del cliente no disparan el bot', !Object.keys(S.logs).length && !S.sent.length);
  const n = api._sbNormCfg({ mode: 'x', waitMin: 500, waitMax: 1, agentName: '<b>Sofi</b>', model: 'gpt', extraInfo: 'a'.repeat(9000) });
  t('configuración inválida ⇒ valores de fábrica (aprendizaje), nombre limpio, texto recortado', n.mode === 'learn' && n.waitMin === 5 && n.waitMax >= n.waitMin && n.agentName === 'bSofib' && n.model === sb.DEFAULT_MODEL && n.extraInfo.length === 4000, n);

  console.log(`\n${okN} OK · ${bad} fallas`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
