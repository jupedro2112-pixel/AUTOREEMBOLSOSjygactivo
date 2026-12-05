/**
 * #237 — 📽️ Historias + 📖 Cronograma historias (réplica adaptada del #117 de VIPCARGASANTINOagostonuevo), detrás de la
 * llave `stories` (apagada de fábrica).
 *
 * Test en frío (sin DB ni red): recorta de server.js el bloque REAL (`// ===== #237 HISTORIAS` … `// ===== fin #237 HISTORIAS =====`)
 * y lo ejecuta con dobles en memoria.
 *   · llave apagada ⇒ toda ruta 404 FEATURE_OFF antes de mirar sesión o base; los motores no consultan nada
 *   · permisos: panel solo admin general; métricas y reclamo solo clientes, con el usuario del token
 *   · archivos: solo png / jpeg / webp / gif reales (primeros bytes), ≤ 4 MB; nunca SVG ni HTML; links solo https o app:<sección>
 *   · métricas: una vista / toque / reacción por cliente
 *   · bono: tope 30%, un PromoBonus por (historia, cliente), no pisa un bono mejor ni un regalo, pausar / borrar / apagar lo cortan
 *   · el bloque NO acredita plata ni toca los flujos de carga
 *   · CONTROL DE MUTACIÓN: se rompe cada defensa en una copia del código y el mismo escenario tiene que dar distinto.
 * Uso: node scripts/test-stories.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const { matches } = require('./_mini-mongo');
let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };

const srv = read('server.js');
const A = '// ===== #237 HISTORIAS', Z = '// ===== fin #237 HISTORIAS =====';
const BLOCK = srv.slice(srv.indexOf(A), srv.indexOf(Z));
t('server: bloque #237 encontrado', srv.indexOf(A) > 0 && srv.indexOf(Z) > srv.indexOf(A) && BLOCK.length > 20000);
t('server: el bloque va DESPUÉS de authMiddleware (TDZ)', srv.indexOf(A) > srv.indexOf('const authMiddleware'));

// ---------- colección en memoria (solo lo que usa el bloque; un operador desconocido TIRA) ----------
function mkCol(uniq) {
  const docs = [];
  const m = (q) => docs.filter((d) => matches(d, norm(q)));
  function norm(q) { // $regex / $nor / RegExp directo → formas que entiende mini-mongo
    const o = {};
    for (const k of Object.keys(q || {})) {
      const v = q[k];
      if (k === '$nor') { o.$and = (o.$and || []).concat(v.map((s) => ({ $not_: norm(s) }))); continue; }
      if (k === '$or') { o.$or = v.map(norm); continue; }
      if (v && typeof v === 'object' && !(v instanceof Date) && !(v instanceof RegExp) && '$regex' in v) { o[k] = v.$regex instanceof RegExp ? v.$regex : new RegExp(v.$regex); continue; }
      o[k] = v;
    }
    return o;
  }
  const mm = (q) => { const n = norm(q); const nots = (n.$and || []).filter((x) => x.$not_); if (nots.length) { const rest = Object.assign({}, n); rest.$and = (n.$and || []).filter((x) => !x.$not_); if (!rest.$and.length) delete rest.$and; return docs.filter((d) => matches(d, rest) && nots.every((x) => !matches(d, x.$not_))); } return m(q); };
  const chain = (arr, one) => { let a = arr.slice(); const c = { sort: (s) => { const k = Object.keys(s)[0]; a.sort((x, y) => (new Date(x[k]) - new Date(y[k])) * s[k]); return c; }, limit: (n) => { a = a.slice(0, n); return c; }, select: () => c, lean: async () => (one ? (a[0] ? Object.assign({}, a[0]) : null) : a.map((x) => Object.assign({}, x))), then: (f, r) => c.lean().then(f, r) }; return c; };
  const apply = (d, u) => { for (const k of Object.keys(u)) { if (k === '$set') Object.assign(d, u.$set); else if (k === '$inc') for (const f of Object.keys(u.$inc)) { const ps = f.split('.'); let o = d; for (let i = 0; i < ps.length - 1; i++) o = o[ps[i]] = o[ps[i]] || {}; o[ps[ps.length - 1]] = (Number(o[ps[ps.length - 1]]) || 0) + u.$inc[f]; } else if (k !== '$setOnInsert') throw new Error('doble: operador ' + k); } };
  const dup = (d) => (uniq || []).some((k) => d[k] != null && docs.some((x) => x !== d && x[k] === d[k]));
  const C = {
    docs, calls: 0,
    find: (q) => { C.calls++; return chain(mm(q)); },
    findOne: (q) => { C.calls++; return chain(mm(q), true); },
    exists: async (q) => { C.calls++; return mm(q)[0] ? { _id: 1 } : null; },
    countDocuments: async (q) => { C.calls++; return mm(q).length; },
    create: async (d) => { C.calls++; if (C.failCreate) throw new Error('db caída'); const n = Object.assign({}, d); if (dup(n)) { const e = new Error('E11000'); e.code = 11000; throw e; } docs.push(n); return Object.assign({ toObject: () => Object.assign({}, n) }, n); },
    updateOne: async (q, u, o) => { C.calls++; const d = mm(q)[0]; if (d) { const b = JSON.stringify(d); apply(d, u); return { matchedCount: 1, modifiedCount: JSON.stringify(d) !== b ? 1 : 0, upsertedCount: 0 }; }
      if (o && o.upsert) { const n = Object.assign({}, u.$setOnInsert || {}); if (dup(n)) { const e = new Error('E11000'); e.code = 11000; throw e; } docs.push(n); return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 }; } return { matchedCount: 0, modifiedCount: 0, upsertedCount: 0 }; },
    updateMany: (q, u) => { C.calls++; let n = 0; for (const d of mm(q)) { const b = JSON.stringify(d); apply(d, u); if (JSON.stringify(d) !== b) n++; } const p = Promise.resolve({ modifiedCount: n }); return p; },
    findOneAndUpdate: (q, u) => { C.calls++; const d = mm(q)[0]; if (d) apply(d, u); return chain(d ? [d] : [], true); },
    deleteOne: async (q) => { C.calls++; const d = mm(q)[0]; if (d) docs.splice(docs.indexOf(d), 1); return { deletedCount: d ? 1 : 0 }; },
    deleteMany: async (q) => { C.calls++; const ds = mm(q); for (const d of ds) docs.splice(docs.indexOf(d), 1); return { deletedCount: ds.length }; },
    aggregate: () => { C.calls++; return { option: async () => [] }; }
  };
  return C;
}

function build(src, over) {
  const W = Object.assign({ flag: true, flagThrows: false, cfg: {}, logs: [], notes: [], pushes: [], hooks: [], timers: 0, plat: 0 }, over || {});
  W.Story = mkCol(['id', 'autoKey']); W.StoryMedia = mkCol(['storyId']); W.StoryView = mkCol(['key']); W.PromoBonus = mkCol(['id']); W.User = mkCol(['id']);
  const routes = {};
  const reg = (m) => (p, ...h) => { routes[m + ' ' + p] = h.flat(); };
  const app = { get: reg('GET'), post: reg('POST'), patch: reg('PATCH'), delete: reg('DELETE') };
  const requireD = (p) => {
    if (/models\/Story$/.test(p)) return W.Story; if (/models\/StoryMedia$/.test(p)) return W.StoryMedia; if (/models\/StoryView$/.test(p)) return W.StoryView;
    if (/storyAutopilot$/.test(p)) return require(path.join(root, 'src/services/storyAutopilot.js')); if (/storyImage$/.test(p)) return require(path.join(root, 'src/services/storyImage.js'));
    throw new Error('require inesperado: ' + p);
  };
  const authMiddleware = (req, res, next) => { if (!req.user) return res.status(401).json({ error: 'sin sesión' }); next(); };
  const adminMiddleware = (req, res, next) => { if (!['admin', 'depositor', 'withdrawer'].includes(req.user.role)) return res.status(403).json({ error: 'no' }); next(); };
  const rateLimit = (o) => { const hits = {}; return (req, res, next) => { const k = o.keyGenerator(req); hits[k] = (hits[k] || 0) + 1; if (hits[k] > o.max) return o.handler(req, res); next(); }; };
  let n = 0;
  const env = {
    app, require: requireD, authMiddleware, adminMiddleware, rateLimit, uuidv4: () => 'aaaaaaaa-0000-4000-8000-' + String(++n).padStart(12, '0'),
    featureFlags: { isOn: async (k) => { if (W.flagThrows) throw new Error('db'); return k === 'stories' && W.flag; } },
    _isGeneralAdminReq: (req) => !!(req.user && req.user.role === 'admin'),
    getConfig: async (k, d) => (k in W.cfg ? W.cfg[k] : d), setConfig: async (k, v) => { if (W.cfgFail) return false; W.cfg[k] = v; return true; },
    logger: { info: (m) => W.logs.push(String(m)), warn: (m) => W.logs.push('WARN ' + m), error: (m) => W.logs.push('ERR ' + m) },
    renderSystemCommand: async (name, fb, vars) => String(fb).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : '')),
    sendNotificationToAllUsers: async (U, title, body, data, filter) => { W.pushes.push({ title, body, data, filter }); return { success: true, successCount: 1, failureCount: 0, totalUsers: 1 }; },
    onFeaturesChanged: (fn) => W.hooks.push(fn), _schedArtKey: (d) => new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10),
    PromoBonus: W.PromoBonus, User: W.User,
    setTimeout: (fn, ms) => { W.timers++; if (ms <= 300) return setTimeout(fn, 0); return 0; }, setInterval: () => { W.timers++; return 0; },
    // nada de esto puede aparecer en el bloque: si lo usa, el test lo ve
    plat: new Proxy({}, { get: () => () => { W.plat++; throw new Error('el bloque de historias NO mueve plata'); } }), Transaction: new Proxy({}, { get: () => () => { W.plat++; throw new Error('el bloque no escribe Transaction'); } })
  };
  const names = Object.keys(env);
  const expose = "\nreturn { _storyLinkOk, _storyMediaUrlOk, _storyDecodeImage, _storyText, _storyInt, _storyBonusLive, _storyBonusId, _storyAutoTick, _storiesRepeatTick, _storyBonusCancel, _storyPublic, STORY_BONUS_MAX_PCT, STORY_APP_LINKS };";
  const X = new Function(...names, src + expose)(...names.map((k) => env[k]));
  const call = async (key, req) => {
    const hs = routes[key]; if (!hs) throw new Error('ruta no registrada: ' + key);
    const res = { code: 200, body: undefined, headers: {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; this.done = true; return this; }, send(b) { this.body = b; this.done = true; return this; }, end() { this.done = true; return this; }, set(k, v) { this.headers[k] = v; return this; } };
    const r = Object.assign({ params: {}, body: {}, query: {} }, req);
    for (const h of hs) { let nx = false; await h(r, res, () => { nx = true; }); if (!nx) break; }
    return res;
  };
  return { W, X, routes, call };
}
const ADMIN = { userId: 'adm', username: 'jefe', role: 'admin' }, CAJA = { userId: 'caj', username: 'caja', role: 'depositor' }, RET = { userId: 'ret', username: 'ret', role: 'withdrawer' };
const cli = (n) => ({ userId: 'u' + n, username: 'cli' + n, role: 'user' });
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40, 1)]);
const dataUrl = (mime, buf) => 'data:' + mime + ';base64,' + Buffer.from(buf).toString('base64');
const SID = 'aaaaaaaa-0000-4000-8000-000000000001';

(async () => {
  // ================= 1) llave apagada =================
  {
    const B = build(BLOCK, { flag: false });
    const keys = Object.keys(B.routes);
    t('rutas registradas: 17', keys.length === 17);
    let all404 = true, dbCalls = 0;
    for (const k of keys) { const r = await B.call(k, { user: ADMIN, params: { id: SID }, body: { text: 'x', on: true, reaction: 'fire' } }); if (!(r.code === 404 && r.body && r.body.code === 'FEATURE_OFF')) all404 = false; }
    for (const c of [B.W.Story, B.W.StoryMedia, B.W.StoryView, B.W.PromoBonus, B.W.User]) dbCalls += c.calls;
    t('llave apagada: las 17 rutas contestan 404 FEATURE_OFF', all404);
    t('llave apagada: ninguna ruta tocó la base ni guardó config', dbCalls === 0 && Object.keys(B.W.cfg).length === 0);
    let anonOk = true; for (const k of keys) { const r = await B.call(k, { params: { id: SID } }); if (r.code !== (/\/api\/admin\//.test(k) ? 401 : 404)) anonOk = false; }
    t('llave apagada, sin sesión: las rutas de la app 404 (el interruptor va ANTES de la sesión); las del panel 401', anonOk);
    const a = await B.X._storyAutoTick(), b = await B.X._storyAutoTick({ force: true }); await B.X._storiesRepeatTick();
    t('llave apagada: los dos motores salen sin consultar nada', a.skipped === 'off' && b.skipped === 'off' && B.W.Story.calls === 0);
    const Bt = build(BLOCK, { flagThrows: true });
    const r = await Bt.call('GET /api/stories/public', {});
    t('si no se puede leer la llave: la ruta no pasa (500), no queda abierta', r.code === 500 && Bt.W.Story.calls === 0);
    // el interruptor es el PRIMER middleware de cada ruta pública y va antes de _storiesAdminOnly en el panel
    const lines = BLOCK.split('\n').filter((l) => /^app\.(get|post|patch|delete)\(/.test(l));
    t('toda ruta del bloque lleva el interruptor (primero, o el paquete del panel)', lines.length === 17 && lines.every((l) => /^app\.\w+\('[^']+', (_storiesGate|_storiesAdminMw),/.test(l)));
    t('el paquete del panel: sesión → rol de panel → interruptor → solo admin general', /const _storiesAdminMw = \[authMiddleware, adminMiddleware, _storiesGate, _storiesAdminOnly\];/.test(BLOCK));
  }

  // ================= 2) permisos =================
  {
    const B = build(BLOCK);
    const panel = Object.keys(B.routes).filter((k) => /\/api\/admin\//.test(k));
    t('rutas del panel: 9', panel.length === 9);
    let ok403 = true, ok401 = true;
    for (const k of panel) { for (const u of [CAJA, RET, cli(1)]) { const r = await B.call(k, { user: u, params: { id: SID }, body: { text: 'x', on: true } }); if (r.code !== 403) ok403 = false; } const r = await B.call(k, { params: { id: SID } }); if (r.code !== 401) ok401 = false; }
    t('panel: cajero / retiros / cliente 403, sin sesión 401', ok403 && ok401);
    t('panel: los intentos sin permiso no escribieron nada', B.W.Story.docs.length === 0 && Object.keys(B.W.cfg).length === 0);
    const m = BLOCK.replace('const _storiesAdminMw = [authMiddleware, adminMiddleware, _storiesGate, _storiesAdminOnly];', 'const _storiesAdminMw = [authMiddleware, adminMiddleware, _storiesGate];');
    const Bm = build(m); const r = await Bm.call('POST /api/admin/stories', { user: CAJA, body: { text: 'hola' } });
    t('MUTACIÓN (sin lista de permitidos): el cajero publica ⇒ el test lo ve', r.code === 200 && Bm.W.Story.docs.length === 1);
  }

  // ================= 3) validadores =================
  {
    const { X } = build(BLOCK);
    t('link: vacío, https y app:<sección conocida> pasan', X._storyLinkOk('') && X._storyLinkOk('https://ejemplo.com/a?b=1') && X.STORY_APP_LINKS.every((k) => X._storyLinkOk('app:' + k)));
    t('link: javascript:, data:, http:, //, ruta relativa, app desconocida, con comillas: NO', ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'http://a.com', '//a.com', '/admin', 'app:admin', 'app:cargar/../x', 'https://a.com/"onmouseover="x', 'https://a.com/<script>', ' https://a.com', 'vbscript:x'].every((u) => !X._storyLinkOk(u)));
    t('imagen por URL: https o /img|/icons del sitio', X._storyMediaUrlOk('https://cdn.ejemplo.com/f.jpg') && X._storyMediaUrlOk('/icons/icon-96x96.png') && X._storyMediaUrlOk('/img/a_b-1.webp'));
    t('imagen por URL: http, interna, javascript, data, svg propio, con .., fuera de /img: NO', ['http://a.com/a.png', 'http://127.0.0.1/a.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA', '/img/a.svg', '/img/../api/x.png', '/api/admin/x.png', '/img//x.png', 'file:///etc/passwd', 'ftp://a/a.png'].every((u) => !X._storyMediaUrlOk(u)));
    const good = X._storyDecodeImage(dataUrl('image/png', PNG));
    t('imagen subida: png real pasa y el tipo sale de los bytes', good.mime === 'image/png' && good.buf.equals(PNG));
    t('imagen subida: jpeg / gif / webp reales pasan', X._storyDecodeImage(dataUrl('image/png', Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(20)]))).mime === 'image/jpeg' && X._storyDecodeImage(dataUrl('image/gif', Buffer.from('GIF89a' + 'x'.repeat(20)))).mime === 'image/gif' && X._storyDecodeImage(dataUrl('image/webp', Buffer.from('RIFF0000WEBPVP8 ' + 'x'.repeat(10)))).mime === 'image/webp');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>';
    t('imagen subida: SVG (declarado o disfrazado de png), HTML, vacío, no-base64, objeto: NO', [dataUrl('image/svg+xml', svg), dataUrl('image/png', svg), dataUrl('image/png', '<html><script>1</script>'), dataUrl('text/html', '<b>'), 'data:image/png;base64,', 'data:image/png;base64,@@@@', 'https://a.com/a.png', { a: 1 }, null, 123].every((d) => !!X._storyDecodeImage(d).error));
    t('imagen subida: más de 4 MB NO', !!X._storyDecodeImage(dataUrl('image/png', Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]))).error);
    t('texto: recorta, saca caracteres de control, conserva saltos y devuelve "<" (toda salida escapa)', X._storyText('  a\u0000b\nc &lt;b&gt; ', 300) === 'a b\nc <b&gt;' && X._storyText('x'.repeat(500), 60).length === 60 && X._storyText({ a: 1 }, 10) === '' && X._storyText(null, 10) === '');
    t('enteros: solo número o texto numérico dentro del rango', X._storyInt('20', 1, 30) === 20 && X._storyInt(30, 1, 30) === 30 && [31, 0, -5, 'abc', '', ' ', null, undefined, { $gt: 0 }, [5], true, NaN, Infinity].every((v) => X._storyInt(v, 1, 30) === null));
    const now = Date.now(), live = { bonusPct: 20, isActive: true, bonusUntil: new Date(now + 1e6), expiresAt: new Date(now + 2e6), publishedAt: new Date(now - 1e6) };
    t('bono vigente: historia activa, publicada, sin vencer y dentro de su ventana', X._storyBonusLive(live) && [{ bonusPct: 0 }, { isActive: false }, { bonusUntil: new Date(now - 1) }, { bonusUntil: null }, { expiresAt: new Date(now - 1) }, { publishedAt: new Date(now + 5e5) }].every((o) => !X._storyBonusLive(Object.assign({}, live, o))) && !X._storyBonusLive(null));
    const pub = X._storyPublic(Object.assign({ id: 'x', views: 9, clicks: 3, bonusClaims: 4, createdBy: 'jefe', autoImg: { a: 1 }, pushStats: {}, autoKey: 'k' }, live));
    t('lo que ve la app: sin métricas ni datos internos', ['views', 'clicks', 'bonusClaims', 'createdBy', 'autoImg', 'pushStats', 'autoKey', 'hours'].every((k) => !(k in pub)) && pub.bonusPct === 20 && pub.bonusActive === true);
  }

  // ================= 4) alta desde el panel =================
  const publish = (B, body) => B.call('POST /api/admin/stories', { user: ADMIN, body });
  {
    const B = build(BLOCK);
    const bads = [{ title: 'x' }, { text: 'a', linkUrl: 'javascript:alert(1)' }, { text: 'a', linkUrl: 'http://a.com' }, { text: 'a', bonusPct: 31 }, { text: 'a', bonusPct: 200 }, { text: 'a', bonusPct: -1 }, { text: 'a', bonusPct: 'abc' }, { text: 'a', bonusPct: { $gt: 0 } },
      { text: 'a', bonusPct: 10, bonusHours: 73 }, { text: 'a', bonusPct: 10, repeatWeekly: true }, { text: 'a', hours: 0 }, { text: 'a', hours: 721 }, { text: 'a', durationSec: 1 }, { mediaDataUrl: dataUrl('image/svg+xml', '<svg/>') }, { mediaDataUrl: dataUrl('image/png', '<html>') }, { mediaUrl: 'http://a.com/a.png' }, { mediaUrl: 'javascript:alert(1)' }];
    let all400 = true; for (const b of bads) { const r = await publish(B, b); if (r.code !== 400) { all400 = false; console.log('   no rechazó: ' + JSON.stringify(b).slice(0, 80) + ' → ' + r.code); } }
    t('alta inválida: ' + bads.length + ' casos, todos 400 y nada guardado', all400 && B.W.Story.docs.length === 0 && B.W.StoryMedia.docs.length === 0);
    let r = await publish(B, { title: '&lt;img src=x onerror=alert(1)>', text: 'hola', linkUrl: 'https://a.com/x', hours: 5 });
    t('alta de texto: 200, sin aviso, sin bono', r.code === 200 && B.W.Story.docs.length === 1 && B.W.Story.docs[0].title === '<img src=x onerror=alert(1)>' && B.W.Story.docs[0].bonusPct === 0 && B.W.Story.docs[0].bonusUntil === null && B.W.pushes.length === 0);
    r = await publish(B, { text: 'foto', mediaDataUrl: dataUrl('image/jpeg', PNG) });
    const d = B.W.Story.docs[1];
    t('alta con imagen: los bytes van a StoryMedia (tipo real: png aunque declare jpeg) y la historia guarda solo la ruta', r.code === 200 && B.W.StoryMedia.docs.length === 1 && B.W.StoryMedia.docs[0].mime === 'image/png' && B.W.StoryMedia.docs[0].storyId === d.id && /^\/api\/stories\/[a-z0-9-]+\/media\?v=\d+$/.test(d.mediaUrl) && !('mediaData' in d));
    const g = await B.call('GET /api/stories/:id/media', { params: { id: d.id } });
    t('servir la imagen: tipo de la lista cerrada + CSP cerrada', g.code === 200 && g.headers['Content-Type'] === 'image/png' && /default-src 'none'/.test(g.headers['Content-Security-Policy']) && Buffer.isBuffer(g.body));
    B.W.StoryMedia.docs.push({ storyId: 'bbbbbbbb-mala', mime: 'image/svg+xml', data: Buffer.from('<svg/>') });
    t('servir: un tipo fuera de la lista (svg metido a mano en la base) NO se sirve', (await B.call('GET /api/stories/:id/media', { params: { id: 'bbbbbbbb-mala' } })).code === 404 && (await B.call('GET /api/stories/:id/media', { params: { id: '../../x' } })).code === 404);
    r = await publish(B, { title: 'B', bonusPct: 30, bonusHours: 72, hours: 2, autoImage: true });
    const sb = B.W.Story.docs[2];
    t('alta con bono 30% en 1 toque: foto del server; el bono nunca vive más que la historia', r.code === 200 && sb.bonusPct === 30 && /auto\.svg/.test(sb.mediaUrl) && sb.autoImg && new Date(sb.bonusUntil).getTime() === new Date(sb.expiresAt).getTime());
    const sv = await B.call('GET /api/stories/:id/auto.svg', { params: { id: sb.id } });
    t('foto del bono: SVG sin script, con CSP cerrada', sv.code === 200 && /<svg/.test(sv.body) && !/<script|onload=|javascript:/i.test(sv.body) && /default-src 'none'/.test(sv.headers['Content-Security-Policy']) && /sandbox/.test(sv.headers['Content-Security-Policy']));
    r = await publish(B, { title: 'Av', text: 'con aviso', notifyAll: true }); await new Promise((x) => setTimeout(x, 30));
    t('aviso a todos: solo con el tilde, solo a clientes no bloqueados, con la dirección de la historia', r.code === 200 && B.W.pushes.length === 1 && B.W.pushes[0].filter.role === 'user' && B.W.pushes[0].data.url === '/?story=' + B.W.Story.docs[3].id);
    t('el alta no mueve plata ni escribe Transaction', B.W.plat === 0);
    const m = BLOCK.replace("bonusPct = _storyInt(b.bonusPct, 1, STORY_BONUS_MAX_PCT);", 'bonusPct = Math.round(Number(b.bonusPct));');
    const Bm = build(m); r = await publish(Bm, { text: 'a', bonusPct: 100 });
    t('MUTACIÓN (sin tope del %): se publica un bono de 100% ⇒ el test lo ve', r.code === 200 && Bm.W.Story.docs[0].bonusPct === 100);
    const m2 = BLOCK.replace("if (!mime) return { error: 'El archivo no es una imagen válida (png, jpg, webp o gif).' };", "if (!mime) mime = 'image/png';");
    const Bm2 = build(m2); r = await publish(Bm2, { mediaDataUrl: dataUrl('image/png', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>') });
    t('MUTACIÓN (sin mirar los primeros bytes): entra un SVG disfrazado ⇒ el test lo ve', r.code === 200 && Bm2.W.StoryMedia.docs.length === 1);
  }

  // ================= 5) métricas =================
  {
    const B = build(BLOCK); await publish(B, { text: 'm' }); const id = B.W.Story.docs[0].id;
    const T = (k, u, body) => B.call('POST /api/stories/:id/' + k, { user: u, params: { id }, body: body || {} });
    for (let i = 0; i < 5; i++) await T('view', cli(1)); await T('view', cli(2)); await T('click', cli(2)); await T('click', cli(2));
    await T('react', cli(1), { reaction: 'fire' }); const again = await T('react', cli(1), { reaction: 'heart' }); await T('react', cli(3), { reaction: 'like' });
    const s = B.W.Story.docs[0];
    t('vistas: una por cliente (5+1+… ⇒ 3), toques 1, reacciones una por cliente', s.views === 3 && s.clicks === 1 && s.reactions.fire === 1 && !s.reactions.heart && s.reactions.like === 1 && again.body.counted === false && B.W.StoryView.docs.length === 3);
    t('la fila la arma el server con el usuario del token', B.W.StoryView.docs.every((d) => d.key === id + ':' + d.userId) && (await T('view', cli(1), { userId: 'u9', key: id + ':u9' })) && !B.W.StoryView.docs.some((d) => d.userId === 'u9'));
    const st = await T('view', ADMIN), st2 = await T('click', CAJA);
    t('el equipo no suma', st.body.counted === false && st2.body.counted === false && s.views === 3 && s.clicks === 1);
    t('reacción inválida 400 · id inválido 400 · historia inexistente 404 · sin sesión 401', (await T('react', cli(4), { reaction: 'x' })).code === 400 && (await T('react', cli(4), { reaction: { $ne: 1 } })).code === 400 && (await B.call('POST /api/stories/:id/view', { user: cli(4), params: { id: 'a$b' } })).code === 400 && (await B.call('POST /api/stories/:id/view', { user: cli(4), params: { id: 'no-existe-123' } })).code === 404 && (await B.call('POST /api/stories/:id/view', { params: { id } })).code === 401 && B.W.StoryView.docs.length === 3);
    let lim = 0; for (let i = 0; i < 120; i++) { const r = await T('view', cli(7)); if (r.code === 429) lim++; }
    t('límite propio por cliente (90 por minuto): el resto 429', lim === 30 && s.views === 4);
    const m = BLOCK.replace('if (await _storyViewRow(id, uid)) inc.views = 1;', 'await _storyViewRow(id, uid); inc.views = 1;');
    const Bm = build(m); await publish(Bm, { text: 'm' }); const idm = Bm.W.Story.docs[0].id;
    for (let i = 0; i < 5; i++) await Bm.call('POST /api/stories/:id/view', { user: cli(1), params: { id: idm } });
    t('MUTACIÓN (contar sin mirar si la fila es nueva): 5 vistas del mismo cliente ⇒ el test lo ve', Bm.W.Story.docs[0].views === 5);
  }

  // ================= 6) bono =================
  {
    const mk = async (src) => { const B = build(src || BLOCK); await publish(B, { title: 'Bono', bonusPct: 20, bonusHours: 2, text: 'b' }); for (let i = 1; i <= 9; i++) B.W.User.docs.push({ id: 'u' + i, username: 'Cli' + i, role: 'user' }); B.W.User.docs.push({ id: 'ub', username: 'bloq', role: 'user', isBlocked: true }); return B; };
    const B = await mk(); const id = B.W.Story.docs[0].id;
    const claim = (BB, u, sid) => BB.call('POST /api/stories/:id/claim-bonus', { user: u, params: { id: sid || id } });
    let r = await claim(B, cli(1)); const pb = B.W.PromoBonus.docs[0];
    t('reclamar: UN PromoBonus historia, automático, una sola carga, % de la historia, vence con el bono', r.code === 200 && r.body.pct === 20 && B.W.PromoBonus.docs.length === 1 && pb.id === 'st-' + id + '-u1' && pb.username === 'cli1' && pb.percent === 20 && pb.montoFijoARS === 0 && pb.autoApply === true && pb.applyScope === 'first' && pb.sourceRuleCode === 'historia' && pb.sourceRuleId === id && pb.status === 'active' && new Date(pb.expiresAt).getTime() === new Date(B.W.Story.docs[0].bonusUntil).getTime());
    t('reclamar NO mueve plata ni escribe Transaction', B.W.plat === 0);
    r = await claim(B, cli(1)); t('reclamar dos veces: el mismo bono (already), sin duplicar', r.code === 200 && r.body.already === true && B.W.PromoBonus.docs.length === 1 && B.W.Story.docs[0].bonusClaims === 1);
    pb.status = 'used'; r = await claim(B, cli(1)); t('después de usarlo: 409 USED (una vez por cliente por historia)', r.code === 409 && r.body.code === 'USED' && B.W.PromoBonus.docs.length === 1);
    t('equipo 403 · bloqueado 403 · sin sesión 401 · historia sin bono / inexistente 400', (await claim(B, ADMIN)).code === 403 && (await claim(B, CAJA)).code === 403 && (await claim(B, { userId: 'ub', username: 'bloq', role: 'user' })).code === 403 && (await B.call('POST /api/stories/:id/claim-bonus', { params: { id } })).code === 401 && (await claim(B, cli(2), 'no-existe-123')).code === 400 && B.W.PromoBonus.docs.length === 1);
    // no pisa lo mejor
    const lote = (u, o) => B.W.PromoBonus.docs.push(Object.assign({ id: 'l-' + u, username: 'cli' + u, percent: 50, montoFijoARS: 0, status: 'active', expiresAt: new Date(Date.now() + 1e7), applyScope: 'first', sourceRuleCode: 'lote' }, o));
    lote(3, {}); r = await claim(B, cli(3)); t('con un % mayor activo: 409 HAS_BONUS, su bono intacto', r.code === 409 && r.body.code === 'HAS_BONUS' && B.W.PromoBonus.docs.filter((d) => d.username === 'cli3').length === 1 && B.W.PromoBonus.docs.find((d) => d.id === 'l-3').status === 'active');
    lote(4, { percent: 20 }); r = await claim(B, cli(4)); t('con un % igual: 409 (no se cambia uno por otro)', r.code === 409);
    lote(5, { percent: 0, montoFijoARS: 1500 }); r = await claim(B, cli(5)); t('con un regalo de fichas pendiente: 409 HAS_GIFT, regalo intacto', r.code === 409 && r.body.code === 'HAS_GIFT' && B.W.PromoBonus.docs.find((d) => d.id === 'l-5').status === 'active');
    lote(6, { percent: 5, applyScope: 'all' }); r = await claim(B, cli(6)); t('con un bono "todas las cargas" (aunque menor): 409, no se lo pisa', r.code === 409 && B.W.PromoBonus.docs.find((d) => d.id === 'l-6').status === 'active');
    lote(7, { percent: 10 }); r = await claim(B, cli(7)); const c7 = B.W.PromoBonus.docs.filter((d) => d.username === 'cli7');
    t('con un % menor de una carga: entra y lo REEMPLAZA ⇒ un solo bono activo (nunca dos a la vez)', r.code === 200 && c7.filter((d) => d.status === 'active').length === 1 && c7.find((d) => d.status === 'active').percent === 20 && B.W.PromoBonus.docs.find((d) => d.id === 'l-7').status === 'expired');
    lote(8, { percent: 50, expiresAt: new Date(Date.now() - 1000) }); r = await claim(B, cli(8)); t('un bono mayor pero VENCIDO no bloquea', r.code === 200);
    // fallo al guardar: no se pisa nada
    lote(9, { percent: 10 }); B.W.PromoBonus.failCreate = true; r = await claim(B, cli(9)); B.W.PromoBonus.failCreate = false;
    t('si falla el guardado del bono nuevo: 500 y el bono menor que tenía sigue activo (no queda sin nada)', r.code === 500 && B.W.PromoBonus.docs.find((d) => d.id === 'l-9').status === 'active');
    // cortes
    const active = () => B.W.PromoBonus.docs.filter((d) => d.sourceRuleCode === 'historia' && d.status === 'active').length;
    t('(antes de pausar hay bonos de historia sin usar)', active() === 2);
    r = await B.call('PATCH /api/admin/stories/:id', { user: ADMIN, params: { id }, body: { isActive: false } });
    t('pausar la historia: bonos sin usar dados de baja; el usado y los lotes comunes no cambian', r.code === 200 && r.body.bonusCancelled === 2 && active() === 0 && pb.status === 'used' && B.W.PromoBonus.docs.find((d) => d.id === 'l-3').status === 'active');
    t('historia pausada: no se puede reclamar', (await claim(B, cli(2))).code === 400);
    const B2 = await mk(); const id2 = B2.W.Story.docs[0].id; await claim(B2, cli(1)); await claim(B2, cli(2)); B2.W.PromoBonus.docs[1].status = 'used'; B2.W.PromoBonus.docs[1].usesCount = 1;
    B2.W.StoryView.docs.push({ key: id2 + ':u1', storyId: id2 }, { key: 'otra:u1', storyId: 'otra' });
    r = await B2.call('DELETE /api/admin/stories/:id', { user: ADMIN, params: { id: id2 } });
    t('borrar: baja del bono sin usar (el usado queda), se van la historia y SUS vistas (no las de otra)', r.code === 200 && r.body.bonusCancelled === 1 && B2.W.PromoBonus.docs[0].status === 'expired' && B2.W.PromoBonus.docs[1].status === 'used' && B2.W.Story.docs.length === 0 && B2.W.StoryView.docs.length === 1 && B2.W.StoryView.docs[0].key === 'otra:u1');
    const B3 = await mk(); await claim(B3, cli(1)); B3.W.PromoBonus.docs.push({ id: 'l-x', username: 'x', percent: 10, status: 'active', sourceRuleCode: 'lote', usesCount: 0 });
    t('hay un aviso de cambio de llave registrado', B3.W.hooks.length === 1);
    await B3.W.hooks[0]({ changed: ['sorteos'], after: { stories: true } }); const still = B3.W.PromoBonus.docs[0].status;
    await B3.W.hooks[0]({ changed: ['stories'], after: { stories: false } });
    t('apagar la llave: bonos de historia sin usar dados de baja; otra llave no toca nada; los lotes comunes tampoco', still === 'active' && B3.W.PromoBonus.docs[0].status === 'expired' && B3.W.PromoBonus.docs[1].status === 'active');
    // mutaciones
    let Bm = await mk(BLOCK.replace("const keep = others.filter((o) => Number(o.percent) >= pct || o.applyScope === 'all');", 'const keep = [];')); Bm.W.PromoBonus.docs.push({ id: 'l-3', username: 'cli3', percent: 50, montoFijoARS: 0, status: 'active', expiresAt: new Date(Date.now() + 1e7), applyScope: 'first' });
    r = await claim(Bm, cli(3), Bm.W.Story.docs[0].id); t('MUTACIÓN (sin mirar el bono mejor): pisa un 50% con un 20% ⇒ el test lo ve', r.code === 200 && Bm.W.PromoBonus.docs.find((d) => d.id === 'l-3').status === 'expired');
    Bm = await mk(BLOCK.replace("function _storyBonusId(storyId, userId) { return 'st-' + storyId + '-' + userId; }", "let _n = 0; function _storyBonusId(storyId, userId) { return 'st-' + storyId + '-' + userId + '-' + (++_n); }"));
    await claim(Bm, cli(1), Bm.W.Story.docs[0].id); Bm.W.PromoBonus.docs[0].status = 'used'; r = await claim(Bm, cli(1), Bm.W.Story.docs[0].id);
    t('MUTACIÓN (id del bono no fijo): se reclama otra vez después de usarlo ⇒ el test lo ve', r.code === 200 && Bm.W.PromoBonus.docs.length === 2);
    Bm = await mk(BLOCK.replace("if (set.isActive === false && Number(doc.bonusPct) > 0) bonusCancelled = await _storyBonusCancel(doc.id);", '')); await claim(Bm, cli(1), Bm.W.Story.docs[0].id);
    await Bm.call('PATCH /api/admin/stories/:id', { user: ADMIN, params: { id: Bm.W.Story.docs[0].id }, body: { isActive: false } });
    t('MUTACIÓN (pausar sin cortar bonos): el bono sigue activo ⇒ el test lo ve', Bm.W.PromoBonus.docs[0].status === 'active');
    Bm = await mk(BLOCK.replace("if (!_storyBonusLive(s)) return res.status(400).json({ error: 'Este bono ya no está vigente.', code: 'NOT_ACTIVE' });", '')); Bm.W.Story.docs[0].bonusUntil = new Date(Date.now() - 1000);
    r = await claim(Bm, cli(1), Bm.W.Story.docs[0].id); t('MUTACIÓN (sin mirar la vigencia): se reclama un bono vencido ⇒ el test lo ve', r.code === 200);
    const Bv = await mk(); Bv.W.Story.docs[0].bonusUntil = new Date(Date.now() - 1000); t('bono vencido: 400, nada creado', (await claim(Bv, cli(1), Bv.W.Story.docs[0].id)).code === 400 && Bv.W.PromoBonus.docs.length === 0);
  }

  // ================= 7) historias automáticas =================
  {
    const B = build(BLOCK);
    let r = await B.X._storyAutoTick({ force: true });
    t('motor: con la llave PROPIA apagada no publica ni consulta historias', r.skipped === 'auto_off' && B.W.Story.calls === 0);
    r = await B.call('POST /api/admin/stories-autopilot/republish-today', { user: ADMIN }); t('republicar con la llave propia apagada: 409', r.code === 409 && B.W.Story.docs.length === 0);
    t('llave propia: dato inválido 400', (await B.call('POST /api/admin/stories-autopilot/enabled', { user: ADMIN, body: { on: 'si' } })).code === 400);
    B.W.cfg.storyAuto = { enabled: true };
    r = await B.X._storyAutoTick({ force: true }); const r2 = await B.X._storyAutoTick({ force: true });
    const autos = B.W.Story.docs;
    t('motor: 5 por día, una sola vez (autoKey único), sin bono, sin aviso, link solo a secciones de la app', r.published === 5 && r2.published === 0 && autos.length === 5 && new Set(autos.map((a) => a.autoKey)).size === 5 && autos.every((a) => a.bonusPct === 0 && a.notifyAll === false && /^(|app:[a-z]+)$/.test(a.linkUrl) && a.createdBy === 'automático') && B.W.pushes.length === 0 && B.W.plat === 0);
    await publish(B, { text: 'manual' });
    r = await B.call('GET /api/admin/stories', { user: ADMIN }); t('📽️ Historias no mezcla las automáticas', r.body.items.length === 1 && r.body.limits.bonusMaxPct === 30);
    t('una automática no se edita ni se borra desde 📽️ Historias', (await B.call('DELETE /api/admin/stories/:id', { user: ADMIN, params: { id: autos[0].id } })).code === 404 && (await B.call('PATCH /api/admin/stories/:id', { user: ADMIN, params: { id: autos[0].id }, body: { isActive: false } })).code === 404);
    const day = autos[0].autoKey.slice(3, 13);
    t('borrar: día pasado / horario inexistente / datos raros 400', (await B.call('POST /api/admin/stories-autopilot/remove', { user: ADMIN, body: { day: '2020-01-01', slot: 0 } })).code === 400 && (await B.call('POST /api/admin/stories-autopilot/remove', { user: ADMIN, body: { day, slot: 7 } })).code === 400 && (await B.call('POST /api/admin/stories-autopilot/remove', { user: ADMIN, body: { day: { $ne: 1 }, slot: 0 } })).code === 400);
    r = await B.call('POST /api/admin/stories-autopilot/remove', { user: ADMIN, body: { day, slot: 0 } }); t('borrar una publicada: sale de la app', r.code === 200 && autos.find((a) => a.autoKey === 'sa-' + day + '-0').isActive === false);
    r = await B.call('POST /api/admin/stories-autopilot/enabled', { user: ADMIN, body: { on: false } });
    t('apagar la llave propia: las automáticas salen; la manual sigue', r.code === 200 && r.body.off === 4 && B.W.Story.docs.filter((d) => d.isActive).length === 1 && B.W.cfg.storyAuto.enabled === false);
    const ap = require(path.join(root, 'src/services/storyAutopilot.js'));
    let rep = 0; for (let i = 0; i < 60; i++) { const d0 = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10), d1 = new Date(Date.UTC(2026, 11, 2 + i)).toISOString().slice(0, 10); const a = ap.planDay(d0).map((x) => x.theme), b = ap.planDay(d1).map((x) => x.theme); if (a.length !== 5 || new Set(a).size !== 5 || a.slice(1).some((k) => b.slice(1).includes(k))) rep++; }
    t('plan: 5 temas distintos por día y los que rotan no se repiten de un día al siguiente (60 días)', rep === 0 && ap.planDay('basura').length === 0);
    const txt = JSON.stringify([ap.THEMES, ap.ALTS]);
    t('plan: los textos no prometen plata ni bonos con números, ni hablan de deportes / partidos', !/\+\s?\d+\s?%|\d+\s?% (extra|de bono)|gratis|garantiz|partido|fútbol|apuesta deportiva/i.test(txt));
    const img = require(path.join(root, 'src/services/storyImage.js'));
    const sv = img.renderSvg({ accent: '"/><script>', kicker: '</text><script>alert(1)</script>', icon: '__proto__', h1: '<img onerror=x>', h2: '&"\'<>', bullets: [['<s', '<script>x</script>', '"><img onerror=x>']] });
    t('foto: textos hostiles quedan escapados (sin script ni etiquetas nuevas)', !/<script|<img|onerror=x>/i.test(sv) && /&lt;/.test(sv));
    const srcI = read('src/services/storyImage.js'), srcA = read('src/services/storyAutopilot.js');
    t('servicios: no salen a internet ni escriben en disco', !/fetch\(|https?\.(get|request)|axios|writeFile|createWriteStream/.test(srcI + srcA));
  }

  // ================= 8) el bloque no toca plata ni cargas; estático =================
  {
    const code = BLOCK.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    t('el bloque no llama a la plataforma ni escribe Transaction / saldo', !/\bplat\.|jugaygana\.|girox\.|Transaction\.|creditUserBalance|depositToUser|makeBonus|BankMovement\./.test(code));
    t('el bloque no escribe en disco ni baja URLs', !/\bfs\.|writeFile|multer|fetch\(|axios|https?\.get/.test(code));
    const main = srv.slice(0, srv.indexOf(A)) + srv.slice(srv.indexOf(Z));
    t('fuera del bloque, server.js no menciona historias salvo la llave pública en /api/config/access', !/\b_stor(y|ies)[A-Z]|\bStory(Media|View)?\.|\bSTORY_|storyAuto\b|storyImage\b/.test(main) && /out\.features\.stories = await featureFlags\.isOn\('stories'\)/.test(main));
    t('los flujos de carga no conocen el bono de historia (lo aplica el camino de los lotes)', !/'historia'|[Ss]tory/.test(srv.slice(srv.indexOf("app.post('/api/admin/deposit'"), srv.indexOf("app.post('/api/admin/deposit'") + 30000).replace(/\/\/.*$/gm, '')) && (srv.match(/claimAutoPromoPercent\(/g) || []).length === 3);
    t('tope de lectura: un bono con código distinto de lote / ruleta se lee como máximo a 30%', /if \(!\['lote', 'ruleta'\]\.includes\(b\.sourceRuleCode\) && Number\(b\.percent\) > 30\) b\.percent = 30;/.test(srv));
    const ff = read('src/services/featureFlags.js');
    t('llave stories: existe, APAGADA de fábrica y con texto', /stories: false/.test(ff) && /stories: '/.test(ff));
    const mS = read('src/models/Story.js'), mV = read('src/models/StoryView.js'), mM = read('src/models/StoryMedia.js');
    t('modelo Story: bono con tope 30 y sin datos de imagen dentro del documento', /bonusPct:[^\n]*max: 30/.test(mS) && !/mediaData/.test(mS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
    t('modelo StoryView: key única + TTL en createdAt y createdAt SIN index:true', /key: \{ type: String, required: true, unique: true \}/.test(mV) && /storyViewSchema\.index\(\{ createdAt: 1 \}, \{ expireAfterSeconds: STORY_VIEW_TTL_SECONDS \}\)/.test(mV) && !/createdAt:[^\n]*index:\s*true/.test(mV) && /45 \* 24 \* 3600/.test(mV));
    t('modelo StoryMedia: tipos de la lista cerrada (sin svg)', /enum: \[[^\]]*'image\/png'[^\]]*\]/.test(mM) && !/svg/.test(mM.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
    // PWA
    const js = read('public/js/stories.js'), html = read('public/index.html'), sw = read('public/firebase-messaging-sw.js'), ui = read('public/js/ui.js'), au = read('public/js/auth.js');
    const jsCode = js.replace(/\/\/.*$/gm, '');
    t('PWA: nada de innerHTML / insertAdjacentHTML / document.write / eval', !/innerHTML|insertAdjacentHTML|outerHTML|document\.write|\beval\(|new Function/.test(jsCode));
    t('PWA: el link externo solo se pone si es https y con rel noopener', /function _safeHttps\(u\) \{ u = String\(u \|\| ''\); return \/\^https:/.test(js) && /link\.setAttribute\('href', https\); link\.setAttribute\('target', '_blank'\); link\.setAttribute\('rel', 'noopener noreferrer'\)/.test(js) && (jsCode.match(/setAttribute\('href'/g) || []).length === 2);
    t('PWA: la imagen solo de rutas propias o https', /function _safeImg\(u\)/.test(js) && /im\.src = img;/.test(js) && (jsCode.match(/\.src = /g) || []).length === 1);
    t('PWA: cada pedido pasa por la llave (features.stories === true)', /c\.features\.stories === true/.test(js) && /if \(!_enabled\(\) \|\| !_token\(\)\) \{ _showButton\(false\); return; \}/.test(js) && /if \(!_enabled\(\) \|\| _logged\) \{ ring\.style\.display = 'none'; return; \}/.test(js) && /var tok = _token\(\); if \(!tok \|\| !_enabled\(\)\) return Promise\.resolve\(null\);/.test(js) && (jsCode.match(/fetch\(/g) || []).length === 3);
    t('PWA: botón, anillo y visor nacen ocultos; ids únicos', /id="navHistorias"[^>]*style="display:none;"/.test(html) && /id="lgStoriesRing"[^>]*style="display:none;"/.test(html) && ['navHistorias', 'lgStoriesRing', 'storyViewer', 'storyBars', 'storyMedia', 'storyTap', 'storyCaption', 'storyReact', 'storyLink', 'storyClose', 'storiesBadge', 'lgStoriesCount', 'storyWhen'].every((i) => (html.match(new RegExp('id="' + i + '"', 'g')) || []).length === 1));
    t('PWA: versión v85 en index.html (todos los ?v) y en el SW', !/\?v=84/.test(html) && /stories\.js\?v=85/.test(html) && /stories\.css\?v=85/.test(html) && /CACHE_VERSION = 'v85'/.test(sw));
    t('PWA: ui.js / auth.js avisan a historias (entrar, config pública, salir)', /VIP\.stories\.init\(\)/.test(ui) && /VIP\.stories\.onAccess\(\)/.test(au) && /VIP\.stories\.reset\(\)/.test(au));
    t('PWA: las secciones del botón existen en el server', /cargar: function/.test(js) && require('vm') && ['cargar', 'retirar', 'ruleta', 'reembolso', 'referidos', 'verificar', 'soporte', 'instalar', 'casino', 'sorteos'].every((k) => new RegExp('\\b' + k + ': function').test(js) && BLOCK.includes("'" + k + "'")));
    // panel
    const adm = read('public/adminprivado2026/admin.js'), ah = read('public/adminprivado2026/index.html'), asw = read('public/admin-sw.js');
    const P0 = adm.indexOf('// ====== #237 HISTORIAS'), P1 = adm.indexOf('// ====== fin #237 HISTORIAS ======'); const pj = adm.slice(P0, P1);
    t('panel: bloque #237 encontrado', P0 > 0 && P1 > P0);
    const interps = (pj.match(/innerHTML = [\s\S]*?;\n/g) || []).join('');
    t('panel: todo dato del server va con escapeHtml (ningún `+ s.x +` suelto dentro de innerHTML)', !/\+ (s|it|d|j)\.[A-Za-z.]+ \+/.test(interps.replace(/escapeHtml\([^)]*\)/g, 'E').replace(/\(s\.[A-Za-z]+ \? '[^']*' : '[^']*'\)/g, 'T').replace(/\(Number\(s\.bonusPct\) > 0 \? '1' : '0'\)/g, 'T').replace(/\(s\.isActive \? '[^']*' : '[^']*'\)/g, 'T')));
    t('panel: sin ids dentro de onclick (data-* + un solo listener)', !/onclick="[^"]*'\s*\+/.test(pj) && /data-st-act=/.test(pj) && /closest\('\[data-st-act\],\[data-sa-day\]'\)/.test(pj));
    t('panel: menú con la llave y solo admin general; secciones presentes', /data-section="stories" data-feature="stories" data-admin-only="1" style="display:none"/.test(ah) && /data-section="cronohist" data-feature="stories" data-admin-only="1" style="display:none"/.test(ah) && /id="storiesSection"/.test(ah) && /id="cronohistSection"/.test(ah));
    t('panel: entrar a la sección exige admin general + llave prendida', /if \(section === 'stories' \|\| section === 'cronohist'\) \{\n\s+if \(currentAdmin\?\.role !== 'admin'\)[^\n]+\n\s+if \(!_featureOnOrToast\('stories', 'Historias'\)\) return;/.test(adm));
    t('panel: el campo del bono no deja pasar de 30', /id="stBonusPct"[^>]*max="30"/.test(ah));
    t('panel: versión del SW del panel v103', /CACHE_VERSION = 'v103'/.test(asw));
    const dups = (s) => { const m = s.match(/^(async )?function [A-Za-z0-9_$]+/gm) || []; const c = {}; m.forEach((x) => { const n = x.split(' ').pop(); c[n] = (c[n] || 0) + 1; }); return Object.keys(c).filter((k) => c[k] > 1); };
    t('sin funciones duplicadas en server.js ni en admin.js', dups(srv).length === 0 && dups(adm).length === 0);
  }

  // ================= 9) PWA: stories.js ejecutado con un DOM de mentira =================
  {
    const js = read('public/js/stories.js');
    const mkWorld = (features, items, opts) => {
      const els = {}, fetches = [], store = {}, toasts = [], opened = []; let cur = (opts && opts.late) ? undefined : features;
      const mkEl = (id) => { const e = { id, style: {}, children: [], attrs: {}, _txt: '', className: '', dataset: {}, listeners: {},
        classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { if (on) this._s.add(c); else this._s.delete(c); }, contains(c) { return this._s.has(c); } },
        appendChild(c) { this.children.push(c); return c; }, setAttribute(k, v) { this.attrs[k] = String(v); }, removeAttribute(k) { delete this.attrs[k]; }, getAttribute(k) { return this.attrs[k]; },
        addEventListener(ev, fn) { this.listeners[ev] = fn; }, focus() { opened.push('focus:' + id); }, getBoundingClientRect() { return { left: 0 }; }, clientWidth: 300, offsetWidth: 1, setPointerCapture() {} };
        Object.defineProperty(e, 'textContent', { get() { return this._txt; }, set(v) { this._txt = String(v); this.children = []; } });
        Object.defineProperty(e, 'innerHTML', { set() { throw new Error('innerHTML usado'); }, get() { return ''; } });
        return e; };
      ['navHistorias', 'storiesBadge', 'lgStoriesRing', 'lgStoriesCount', 'storyViewer', 'storyBars', 'storyMedia', 'storyTap', 'storyCaption', 'storyReact', 'storyLink', 'storyClose', 'storyWhen', 'messageInput'].forEach((i) => { els[i] = mkEl(i); });
      els.navHistorias.style.display = 'none'; els.lgStoriesRing.style.display = 'none';
      const document = { getElementById: (i) => els[i] || null, createElement: (tag) => { const e = mkEl('new-' + tag); e.tag = tag; return e; }, createTextNode: (x) => ({ text: String(x) }), querySelector: () => null, addEventListener() {}, body: mkEl('body'), hidden: false };
      const VIP = { config: { API_URL: '' }, state: { currentToken: opts && opts.token === false ? null : 'tok' }, auth: { getAccessConfig: () => (cur === undefined ? null : { features: cur }) },
        ui: { showToast: (m, k) => toasts.push([k, m]), loadAndShowCBU: () => opened.push('cbu'), showModal: (m) => opened.push('modal:' + m), openReferralModal: () => opened.push('ref'), openPlatformModal: () => opened.push('casino'), showInstallInstructions: () => opened.push('inst') },
        withdraw: { openWithdrawModal: () => opened.push('retiro') }, roulette: { open: () => opened.push('ruleta') }, refunds: { showRefundModal: () => opened.push('reembolso') }, sorteos: { open: () => opened.push('sorteos') }, appTest: { doInstall: () => opened.push('instalar') }, promoBonus: { load: () => opened.push('promo') } };
      const fetchD = async (url, o) => { fetches.push([(o && o.method) || 'GET', url]);
        if (/\/claim-bonus$/.test(url)) return { ok: true, status: 200, json: async () => ({ success: true, pct: 20, message: 'ok bono' }) };
        if (/\/api\/stories\/(active|public)$/.test(url)) return { ok: true, status: 200, json: async () => ({ items, claimed: [] }) };
        return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
      const win = { VIP }; const timers = [];
      const ctx = { window: win, document, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }, navigator: {}, location: { search: (opts && opts.search) || '', pathname: '/' }, history: { replaceState() {} },
        fetch: fetchD, setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, getComputedStyle: () => ({ width: '10px' }), console: { warn() {} } };
      new Function(...Object.keys(ctx), js)(...Object.values(ctx));
      return { VIP, els, fetches, toasts, opened, timers, store, arrive: () => { cur = features; VIP.stories.onAccess(); } };
    };
    const now = Date.now();
    const HOSTIL = '<img src=x onerror=alert(1)>';
    const ITEMS = [
      { id: 'aaaaaaaa-1', title: HOSTIL, text: HOSTIL, mediaType: 'none', mediaUrl: '', bgColor: 'red;background:url(x)', linkUrl: 'javascript:alert(1)', linkLabel: 'x', durationSec: 5, publishedAt: new Date(now - 6e4), bonusPct: 0, bonusActive: false, reactions: {} },
      { id: 'aaaaaaaa-2', title: 'img', text: 'pie', mediaType: 'image', mediaUrl: 'javascript:alert(1)', bgColor: '#101010', linkUrl: 'https://ejemplo.com/a', linkLabel: HOSTIL, durationSec: 5, publishedAt: new Date(now - 6e4), bonusPct: 0, bonusActive: false, reactions: { fire: 2 } },
      { id: 'aaaaaaaa-3', title: 'ok', text: 'pie', mediaType: 'image', mediaUrl: '/api/stories/aaaaaaaa-3/media?v=1', linkUrl: 'app:cargar', linkLabel: 'Cargar', durationSec: 5, publishedAt: new Date(now - 6e4), bonusPct: 0, bonusActive: false, reactions: {} },
      { id: 'aaaaaaaa-4', title: 'bono', text: '', mediaType: 'image', mediaUrl: 'https://cdn.ejemplo.com/b.png', linkUrl: '', durationSec: 5, publishedAt: new Date(now - 6e4), bonusPct: 20, bonusActive: true, reactions: {} }
    ];
    const tick = () => new Promise((r) => setTimeout(r, 5));
    // apagada / sin respuesta
    for (const f of [undefined, {}, { stories: false }, { stories: 'true' }, { stories: 1 }]) {
      const w = mkWorld(f, ITEMS); w.VIP.stories.onAccess(); w.VIP.stories.init(); await w.VIP.stories.load(); await w.VIP.stories.loadPublic(); w.VIP.stories.open(); w.VIP.stories.openById('aaaaaaaa-1'); await w.VIP.stories.claimBonus('aaaaaaaa-4', 20); await tick();
      t('PWA apagada (' + JSON.stringify(f) + '): cero pedidos, botón y anillo ocultos, visor cerrado', w.fetches.length === 0 && w.els.navHistorias.style.display === 'none' && w.els.lgStoriesRing.style.display === 'none' && !w.els.storyViewer.classList.contains('open'));
    }
    // prendida, sin sesión
    let w = mkWorld({ stories: true }, ITEMS, { token: false }); await tick(); // la config ya había llegado: el archivo arranca solo
    t('PWA prendida sin sesión: UN pedido a /public, anillo visible con la cantidad, botón del header oculto', w.fetches.length === 1 && w.fetches[0][1] === '/api/stories/public' && w.els.lgStoriesRing.style.display === '' && w.els.lgStoriesCount.textContent === '4' && w.els.navHistorias.style.display === 'none');
    w.VIP.stories.open(3);
    t('PWA sin sesión: la historia con bono invita a ingresar; no manda vistas ni reclamos', /Ingresá para reclamar/.test(w.els.storyLink.textContent) && w.fetches.length === 1);
    // prendida, con sesión
    w = mkWorld({ stories: true }, ITEMS, { late: true }); w.VIP.stories.init(); await tick();
    t('PWA con sesión, la config todavía no llegó: cero pedidos y botón oculto', w.fetches.length === 0 && w.els.navHistorias.style.display === 'none');
    w.arrive(); await tick();
    t('PWA con sesión: al llegar la config pide /active y muestra el botón con 4 sin ver', w.fetches.length === 1 && w.fetches[0][1] === '/api/stories/active' && w.els.navHistorias.style.display === '' && w.els.storiesBadge.textContent === '4' && w.els.lgStoriesRing.style.display === 'none');
    w.els.navHistorias.listeners.click(); await tick();
    const media = () => w.els.storyMedia.children[0];
    t('PWA: abre la primera; el texto hostil va como TEXTO, el color raro se descarta, el link javascript: no se muestra', w.els.storyViewer.classList.contains('open') && media().tag === 'div' && media().textContent === HOSTIL && w.els.storyMedia.style.background === '#06070d' && w.els.storyLink.style.display === 'none' && w.els.storyLink.attrs.href === '#');
    t('PWA: avisa la vista una vez', w.fetches.filter((f) => /aaaaaaaa-1\/view$/.test(f[1])).length === 1 && w.els.storyBars.children.length === 4);
    w.VIP.stories.next();
    t('PWA: imagen con dirección javascript: NO se carga (queda el texto); link https con rel noopener y etiqueta como texto', media().tag === 'div' && w.els.storyLink.attrs.href === 'https://ejemplo.com/a' && w.els.storyLink.attrs.target === '_blank' && w.els.storyLink.attrs.rel === 'noopener noreferrer' && w.els.storyLink.textContent === HOSTIL);
    t('PWA: reacciones pintadas (4 botones, el contador de 🔥 en 2)', w.els.storyReact.children.length === 4 && w.els.storyReact.children[0].children[1].textContent === '2');
    w.els.storyReact.children[0].onclick({ stopPropagation() {}, preventDefault() {} }); await tick(); w.els.storyReact.children[1] && w.els.storyReact.children[1].onclick({ stopPropagation() {}, preventDefault() {} }); await tick();
    t('PWA: reaccionar manda UN pedido aunque toque otra', w.fetches.filter((f) => /\/react$/.test(f[1])).length === 1);
    w.VIP.stories.next();
    t('PWA: imagen propia se carga con <img>; botón de sección de la app', media().tag === 'img' && media().src === '/api/stories/aaaaaaaa-3/media?v=1' && w.els.storyLink.textContent === 'Cargar' && w.els.storyCaption.textContent === 'pie');
    w.els.storyLink.onclick({ preventDefault() {} }); w.timers.slice(-1)[0](); await tick();
    t('PWA: el botón "cargar" cierra el visor, cuenta el toque y abre el pedido de CBU de esta app', !w.els.storyViewer.classList.contains('open') && w.opened.includes('cbu') && w.fetches.filter((f) => /aaaaaaaa-3\/click$/.test(f[1])).length === 1);
    w.VIP.stories.open(3);
    t('PWA: historia con bono vigente muestra "Reclamar +20%"', /Reclamar \+20%/.test(w.els.storyLink.textContent) && w.els.storyLink.classList.contains('st-bonus') && media().src === 'https://cdn.ejemplo.com/b.png');
    w.els.storyLink.onclick({ preventDefault() {} }); await tick(); await tick();
    t('PWA: reclamar manda UN pedido, avisa y cierra; al reabrir dice "reclamado"', w.fetches.filter((f) => /aaaaaaaa-4\/claim-bonus$/.test(f[1])).length === 1 && w.toasts.some((x) => x[0] === 'success' && x[1] === 'ok bono') && !w.els.storyViewer.classList.contains('open') && (w.VIP.stories.open(3), /Bono reclamado/.test(w.els.storyLink.textContent)));
    w.VIP.stories.close(); w.VIP.stories.reset(); await tick();
    t('PWA: al cerrar sesión se esconde el botón', w.els.navHistorias.style.display === 'none');
    // llegada por notificación
    w = mkWorld({ stories: true }, ITEMS, { search: '?story=aaaaaaaa-3', late: true }); w.VIP.stories.init(); w.arrive(); await tick(); await tick(); w.timers.forEach((f) => { try { f(); } catch (_) {} }); await tick();
    t('PWA: llegar por la notificación (/?story=<id>) abre ESA historia', w.els.storyViewer.classList.contains('open') && w.els.storyMedia.children[0] && w.els.storyMedia.children[0].src === '/api/stories/aaaaaaaa-3/media?v=1');
  }

  console.log(bad ? `\n${bad} FALLARON (${ok} OK)` : `HISTORIAS (#237) OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
