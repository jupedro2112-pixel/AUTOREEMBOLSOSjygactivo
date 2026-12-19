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
 *   · bono: tope CONFIGURABLE (#241: de fábrica 30, de 1 a 100, solo admin general; manda siempre al aplicar), un PromoBonus por (historia, cliente), no pisa un bono mejor ni un regalo, pausar / borrar / apagar lo cortan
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
  const W = Object.assign({ flag: true, flagThrows: false, cfg: {}, logs: [], notes: [], pushes: [], hooks: [], timers: 0, plat: 0, later: [], intervals: [] }, over || {});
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
    featureFlags: { isOn: async (k) => { if (W.flagThrows) throw new Error('db'); return k === 'stories' && (W.flagCached != null ? W.flagCached : W.flag); }, isOnFresh: async (k) => { W.fresh = (W.fresh || 0) + 1; if (W.flagThrows) throw new Error('db'); return k === 'stories' && W.flag; } },
    _isGeneralAdminReq: (req) => !!(req.user && req.user.role === 'admin'),
    getConfig: async (k, d) => { W.cfgReads = (W.cfgReads || 0) + 1; if (W.cfgThrows) throw new Error('db caída'); return (k in W.cfg ? W.cfg[k] : d); },
    getHgcashAppBonusConfig: async () => (W.appCfg || { firstCapARS: 5000, firstExcessPct: 20 }), _hgcashAppBonusCfgCache: { firstCapARS: 5000, firstExcessPct: 20 }, setConfig: async (k, v) => { if (W.cfgFail) return false; W.cfg[k] = v; return true; },
    logger: { info: (m) => W.logs.push(String(m)), warn: (m) => W.logs.push('WARN ' + m), error: (m) => W.logs.push('ERR ' + m) },
    renderSystemCommand: async (name, fb, vars) => String(fb).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : '')),
    sendNotificationToAllUsers: async (U, title, body, data, filter) => { W.pushes.push({ title, body, data, filter }); return { success: true, successCount: 1, failureCount: 0, totalUsers: 1 }; },
    onFeaturesChanged: (fn) => W.hooks.push(fn), _schedArtKey: (d) => new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10),
    PromoBonus: W.PromoBonus, User: W.User,
    setTimeout: (fn, ms) => { W.timers++; if (ms <= 300) return setTimeout(fn, 0); W.later.push({ fn, ms }); return 0; }, setInterval: (fn, ms) => { W.timers++; W.intervals.push({ fn, ms }); return 0; },
    // nada de esto puede aparecer en el bloque: si lo usa, el test lo ve
    plat: new Proxy({}, { get: () => () => { W.plat++; throw new Error('el bloque de historias NO mueve plata'); } }), Transaction: new Proxy({}, { get: () => () => { W.plat++; throw new Error('el bloque no escribe Transaction'); } })
  };
  const names = Object.keys(env);
  const expose = "\nreturn { _storyBonusUsable, _storyBonusBlocker, _storyBonusReconcile, _storiesFlagWatch, _storyBonusSweep, _storyLinkOk, _storyMediaUrlOk, _storyDecodeImage, _storyText, _storyInt, _storyBonusLive, _storyBonusId, _storyAutoTick, _storiesRepeatTick, _storyBonusCancel, _storyPublic, _storyAdminView, getStoryBonusCap, _storyBonusCapParse, _storyBonusEffPct, STORY_BONUS_CAP_DEFAULT, STORY_BONUS_CAP_MAX, STORY_APP_LINKS" + (W.xp || '') + " };";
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
    t('rutas registradas: 19', keys.length === 19);
    let all404 = true, dbCalls = 0;
    for (const k of keys) { const r = await B.call(k, { user: ADMIN, params: { id: SID }, body: { text: 'x', on: true, reaction: 'fire' } }); if (!(r.code === 404 && r.body && r.body.code === 'FEATURE_OFF')) all404 = false; }
    for (const c of [B.W.Story, B.W.StoryMedia, B.W.StoryView, B.W.PromoBonus, B.W.User]) dbCalls += c.calls;
    t('llave apagada: las 19 rutas contestan 404 FEATURE_OFF', all404);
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
    t('toda ruta del bloque lleva el interruptor (primero, o el paquete del panel)', lines.length === 19 && lines.every((l) => /^app\.\w+\('[^']+', (_storiesGate|_storiesAdminMw),/.test(l)));
    t('el paquete del panel: sesión → rol de panel → interruptor → solo admin general', /const _storiesAdminMw = \[authMiddleware, adminMiddleware, _storiesGate, _storiesAdminOnly\];/.test(BLOCK));
  }

  // ================= 2) permisos =================
  {
    const B = build(BLOCK);
    const panel = Object.keys(B.routes).filter((k) => /\/api\/admin\//.test(k));
    t('rutas del panel: 11 (con leer / cambiar el tope del bono, #241)', panel.length === 11 && panel.includes('GET /api/admin/stories/bonus-cap') && panel.includes('POST /api/admin/stories/bonus-cap'));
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
    const m = BLOCK.replace("bonusPct = _storyInt(b.bonusPct, 1, capNow);", 'bonusPct = Math.round(Number(b.bonusPct));'); t('(la mutación del tope del alta se aplicó)', m !== BLOCK);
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
    const lote = (u, o) => B.W.PromoBonus.docs.push(Object.assign({ id: 'l-' + u, username: 'cli' + u, percent: 50, montoFijoARS: 0, status: 'active', expiresAt: new Date(Date.now() + 1e7), applyScope: 'first', autoApply: true, usesCount: 0, sourceRuleCode: 'lote' }, o));
    lote(3, {}); r = await claim(B, cli(3)); t('con un % mayor activo: 409 HAS_BONUS, su bono intacto', r.code === 409 && r.body.code === 'HAS_BONUS' && B.W.PromoBonus.docs.filter((d) => d.username === 'cli3').length === 1 && B.W.PromoBonus.docs.find((d) => d.id === 'l-3').status === 'active');
    lote(4, { percent: 20 }); r = await claim(B, cli(4)); t('con un % igual: 409 (no se cambia uno por otro)', r.code === 409);
    lote(5, { percent: 0, montoFijoARS: 1500 }); r = await claim(B, cli(5)); t('con un regalo de fichas pendiente: 409 HAS_GIFT, regalo intacto', r.code === 409 && r.body.code === 'HAS_GIFT' && B.W.PromoBonus.docs.find((d) => d.id === 'l-5').status === 'active');
    lote(6, { percent: 5, applyScope: 'all' }); r = await claim(B, cli(6)); t('con un bono "todas las cargas" (aunque menor): 409, no se lo pisa', r.code === 409 && B.W.PromoBonus.docs.find((d) => d.id === 'l-6').status === 'active');
    lote(7, { percent: 10 }); r = await claim(B, cli(7)); const c7 = B.W.PromoBonus.docs.filter((d) => d.username === 'cli7');
    t('con un % AUTOMÁTICO menor, de una carga y sin tope propio: entra y lo REEMPLAZA ⇒ un solo bono activo (nunca dos a la vez)', r.code === 200 && c7.filter((d) => d.status === 'active').length === 1 && c7.find((d) => d.status === 'active').percent === 20 && B.W.PromoBonus.docs.find((d) => d.id === 'l-7').status === 'expired');
    lote(8, { percent: 50, expiresAt: new Date(Date.now() - 1000) }); r = await claim(B, cli(8)); t('un bono mayor pero VENCIDO no bloquea', r.code === 200);
    // fallo al guardar: no se pisa nada
    lote(9, { percent: 10 }); B.W.PromoBonus.failCreate = true; r = await claim(B, cli(9)); B.W.PromoBonus.failCreate = false;
    t('si falla el guardado del bono nuevo: 500 y el bono menor que tenía sigue activo (no queda sin nada)', r.code === 500 && B.W.PromoBonus.docs.find((d) => d.id === 'l-9').status === 'active');
    B.W.PromoBonus.docs.find((d) => d.id === 'l-9').status = 'expired'; // (no interviene en lo que sigue)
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
    B3.W.flag = false; await B3.W.hooks[0]({ changed: ['stories'], after: { stories: false } });
    t('apagar la llave: bonos de historia sin usar dados de baja; otra llave no toca nada; los lotes comunes tampoco', still === 'active' && B3.W.PromoBonus.docs[0].status === 'expired' && B3.W.PromoBonus.docs[1].status === 'active');
    // mutaciones
    let Bm = await mk(BLOCK.replace("const why = others.map((o) => _storyBonusBlocker(o, pct));", 'const why = [];')); Bm.W.PromoBonus.docs.push({ id: 'l-3', username: 'cli3', percent: 50, montoFijoARS: 0, status: 'active', expiresAt: new Date(Date.now() + 1e7), applyScope: 'first', autoApply: true, usesCount: 0 });
    r = await claim(Bm, cli(3), Bm.W.Story.docs[0].id); t('MUTACIÓN (sin mirar el bono mejor al entrar): el reclamo NO se rechaza de entrada ⇒ el test lo ve (la reconciliación igual lo retira)', r.code === 409 && Bm.W.PromoBonus.docs.find((d) => d.id === 'l-3').status === 'active' && Bm.W.PromoBonus.docs.length === 1);
    Bm = await mk(BLOCK.replace("function _storyBonusId(storyId, userId) { return 'st-' + storyId + '-' + userId; }", "let _n = 0; function _storyBonusId(storyId, userId) { return 'st-' + storyId + '-' + userId + '-' + (++_n); }"));
    await claim(Bm, cli(1), Bm.W.Story.docs[0].id); Bm.W.PromoBonus.docs[0].status = 'used'; r = await claim(Bm, cli(1), Bm.W.Story.docs[0].id);
    t('MUTACIÓN (id del bono no fijo): se reclama otra vez después de usarlo ⇒ el test lo ve', r.code === 200 && Bm.W.PromoBonus.docs.length === 2);
    Bm = await mk(BLOCK.replace("if (pausing && Number(doc.bonusPct) > 0) bonusCancelled = await _storyBonusSweep(doc.id, 'pausa ' + doc.id);", '')); await claim(Bm, cli(1), Bm.W.Story.docs[0].id);
    await Bm.call('PATCH /api/admin/stories/:id', { user: ADMIN, params: { id: Bm.W.Story.docs[0].id }, body: { isActive: false } });
    t('MUTACIÓN (pausar sin cortar bonos): el bono sigue activo ⇒ el test lo ve', Bm.W.PromoBonus.docs[0].status === 'active');
    Bm = await mk(BLOCK.replace("if (!_storyBonusLive(s)) return res.status(400).json({ error: 'Este bono ya no está vigente.', code: 'NOT_ACTIVE' });", '')); Bm.W.Story.docs[0].bonusUntil = new Date(Date.now() - 1000);
    r = await claim(Bm, cli(1), Bm.W.Story.docs[0].id); t('MUTACIÓN (sin mirar la vigencia): se llega a guardar un bono ya vencido ⇒ el test lo ve (igual no queda activo)', Bm.W.PromoBonus.docs.length === 1 && r.code !== 200);
    const Bv = await mk(); Bv.W.Story.docs[0].bonusUntil = new Date(Date.now() - 1000); t('bono vencido: 400, nada creado', (await claim(Bv, cli(1), Bv.W.Story.docs[0].id)).code === 400 && Bv.W.PromoBonus.docs.length === 0);
  }


  // ================= 6b) #237b: correcciones de la auditoría (H1, H2, H3, H4, H5) =================
  {
    const mk2 = async (src, over) => { const B = build(src || BLOCK, over); await publish(B, { title: 'B10', bonusPct: 10, bonusHours: 2, text: 'a' }); await publish(B, { title: 'B20', bonusPct: 20, bonusHours: 2, text: 'b' }); await publish(B, { title: 'B20b', bonusPct: 20, bonusHours: 2, text: 'c' }); for (let i = 1; i <= 40; i++) B.W.User.docs.push({ id: 'u' + i, username: 'Cli' + i, role: 'user' }); return B; };
    const claim = (BB, u, sid) => BB.call('POST /api/stories/:id/claim-bonus', { user: u, params: { id: sid } });
    const act = (BB, n) => BB.W.PromoBonus.docs.filter((d) => d.username === 'cli' + n && d.status === 'active');
    // --- H1: dos reclamos a la vez de dos historias
    const race = async (src) => { const B = await mk2(src); const [s10, s20, s20b] = B.W.Story.docs.map((d) => d.id); let two = 0, bad = 0, wrong = 0;
      for (let i = 1; i <= 12; i++) { const rs = await Promise.all(i % 2 ? [claim(B, cli(i), s10), claim(B, cli(i), s20)] : [claim(B, cli(i), s20), claim(B, cli(i), s10)]); const a = act(B, i); if (a.length === 2) two++; if (a.length !== 1) bad++; else if (a[0].percent !== 20) wrong++; if (!rs.some((r) => r.code === 200)) wrong++; }
      for (let i = 13; i <= 20; i++) { await Promise.all([claim(B, cli(i), s20), claim(B, cli(i), s20b)]); const a = act(B, i); if (a.length !== 1) bad++; else if (a[0].id !== [B.X._storyBonusId(s20, 'u' + i), B.X._storyBonusId(s20b, 'u' + i)].sort()[0]) wrong++; }
      return { two, bad, wrong, B, s10, s20 }; };
    let R = await race();
    t('H1: 20 pares de reclamos SIMULTÁNEOS de dos historias ⇒ siempre UN solo bono activo, el de mayor % (empate: menor id)', R.bad === 0 && R.wrong === 0);
    t('H1: el perdedor de la carrera no deja rastro que le impida reclamar después', R.B.W.PromoBonus.docs.filter((d) => d.username === 'cli1').length <= 2 && (await claim(R.B, cli(1), R.s20)).body.already === true);
    R = await race(BLOCK.replace("try { rec = await _storyBonusReconcile(uname, pbId); }", "try { rec = { alive: true, bestPct: pct }; }"));
    t('MUTACIÓN H1 (sin reconciliar después de crear): quedan DOS bonos activos ⇒ el test lo ve', R.two > 0);
    { const B = await mk2(); const D = B.W.PromoBonus.docs; const base = { username: 'cli1', percent: 10, montoFijoARS: 0, sourceRuleCode: 'historia', autoApply: true, applyScope: 'first', usesCount: 0, expiresAt: new Date(Date.now() + 1e7) };
      D.push(Object.assign({}, base, { id: 'st-a-u1', status: 'expired' }), Object.assign({}, base, { id: 'st-b-u1', percent: 20, status: 'active' }));
      const r1 = await B.X._storyBonusReconcile('cli1', 'st-a-u1');
      t('H1: el perdedor que el ganador ya dio de baja retira su fila y contesta "ya tenés +20%" (no "ya lo usaste")', r1.alive === false && r1.removed === true && !r1.usedMeanwhile && r1.bestPct === 20 && D.length === 1 && D[0].id === 'st-b-u1' && D[0].status === 'active');
      D.push(Object.assign({}, base, { id: 'st-z-u1', status: 'expired' })); const rz = await B.X._storyBonusReconcile('cli1', 'st-z-u1', true); const kept = D.some((d) => d.id === 'st-z-u1'); D.splice(D.findIndex((d) => d.id === 'st-z-u1'), 1);
      t('H1: la pasada diferida NO borra un bono que un barrido (pausa / llave apagada) dio de baja', rz.alive === false && rz.removed === false && kept);
      D.push(Object.assign({}, base, { id: 'st-c-u1', status: 'used', usesCount: 1 }));
      const r2 = await B.X._storyBonusReconcile('cli1', 'st-c-u1');
      t('H1: si una carga reservó el bono en ese instante, queda como usado y no se toca nada más', r2.alive === false && r2.usedMeanwhile === true && D.length === 2 && D[0].status === 'active' && D[1].status === 'used'); }
    // reconciliar con error ⇒ no queda el bono nuevo
    { const B = await mk2(); const s20 = B.W.Story.docs[1].id; const of = B.W.PromoBonus.find; let n = 0; B.W.PromoBonus.find = (q) => { if (++n === 2) throw new Error('db caída'); return of(q); };
      const r = await claim(B, cli(1), s20); B.W.PromoBonus.find = of;
      t('H1: si la reconciliación falla, el bono recién creado se retira (500, nada activo)', r.code === 500 && B.W.PromoBonus.docs.length === 0); }
    // carrera con un lote creado en el medio: la pasada diferida lo resuelve
    { const B = await mk2(); const s20 = B.W.Story.docs[1].id; const r = await claim(B, cli(1), s20);
      B.W.PromoBonus.docs.push({ id: 'l-mid', username: 'cli1', percent: 50, montoFijoARS: 0, status: 'active', expiresAt: new Date(Date.now() + 1e7), applyScope: 'first', autoApply: true, usesCount: 0, sourceRuleCode: 'lote' });
      const late = B.W.later.find((x) => x.ms === 4000); await late.fn(); await new Promise((x) => setTimeout(x, 5));
      t('H1: un lote MEJOR creado justo después del reclamo ⇒ la segunda pasada (4 s) retira el de historia y deja el lote', r.code === 200 && !!late && act(B, 1).length === 1 && act(B, 1)[0].id === 'l-mid'); }
    // --- H5
    { const B = await mk2(); const s20 = B.W.Story.docs[1].id; const L = (n, o) => B.W.PromoBonus.docs.push(Object.assign({ id: 'l-' + n, username: 'cli' + n, percent: 15, montoFijoARS: 0, status: 'active', expiresAt: new Date(Date.now() + 1e7), applyScope: 'first', autoApply: true, usesCount: 0, sourceRuleCode: 'lote' }, o));
      L(1, { autoApply: false }); L(2, { capARS: 1000000 }); L(3, { capExcessPct: 19 }); L(4, { percent: 19, capARS: 0 }); L(5, {});
      const rs = []; for (let i = 1; i <= 5; i++) rs.push(await claim(B, cli(i), s20));
      t('H5: NO reemplaza un cartel que aplica el cajero ni un bono con tope propio (aunque el % sea menor): 409 HAS_BONUS y quedan intactos', rs.slice(0, 4).every((r) => r.code === 409 && r.body.code === 'HAS_BONUS') && [1, 2, 3, 4].every((n) => act(B, n).length === 1 && act(B, n)[0].id === 'l-' + n));
      t('H5: SÍ reemplaza un % automático menor, de una carga y sin tope propio', rs[4].code === 200 && act(B, 5).length === 1 && act(B, 5)[0].percent === 20);
      t('H5: regla pura', B.X._storyBonusBlocker({ montoFijoARS: 5 }, 20) === 'gift' && B.X._storyBonusBlocker({ percent: 5, autoApply: true, applyScope: 'first' }, 20) === '' && ['bonus'].includes(B.X._storyBonusBlocker({ percent: 5, applyScope: 'first' }, 20)) && B.X._storyBonusBlocker({ percent: 20, autoApply: true }, 20) === 'bonus' && B.X._storyBonusBlocker({ percent: 5, autoApply: true, applyScope: 'all' }, 20) === 'bonus' && B.X._storyBonusBlocker({ percent: 0, autoApply: true }, 20) === 'bonus');
      const Bm = await mk2(BLOCK.replace("if (o.autoApply !== true) return 'bonus';", '').replace("if (o.capARS != null || o.capExcessPct != null) return 'bonus';", ''));
      Bm.W.PromoBonus.docs.push({ id: 'l-1', username: 'cli1', percent: 15, montoFijoARS: 0, status: 'active', expiresAt: new Date(Date.now() + 1e7), applyScope: 'first', autoApply: false, usesCount: 0 }, { id: 'l-2', username: 'cli2', percent: 19, capARS: 1000000, montoFijoARS: 0, status: 'active', expiresAt: new Date(Date.now() + 1e7), applyScope: 'first', autoApply: true, usesCount: 0 });
      await claim(Bm, cli(1), Bm.W.Story.docs[1].id); await claim(Bm, cli(2), Bm.W.Story.docs[1].id);
      t('MUTACIÓN H5 (sin mirar cartel manual / tope propio): los pisa ⇒ el test lo ve', Bm.W.PromoBonus.docs.find((d) => d.id === 'l-1').status === 'expired' && Bm.W.PromoBonus.docs.find((d) => d.id === 'l-2').status === 'expired'); }
    // --- H2
    { const B = await mk2(null, {}); const s20 = B.W.Story.docs[1].id;
      B.W.flagCached = true; B.W.flag = false; // OTRA instancia apagó la llave: la memoria de esta todavía dice "prendida"
      const r = await claim(B, cli(1), s20);
      t('H2: llave apagada en otra instancia (memoria de esta todavía prendida) ⇒ el reclamo NO pasa: 404 FEATURE_OFF, nada creado', r.code === 404 && r.body.code === 'FEATURE_OFF' && B.W.PromoBonus.docs.length === 0 && B.W.fresh >= 1);
      const Bm = await mk2(BLOCK.replace("if (!(await featureFlags.isOnFresh('stories'))) return res.status(404).json({ error: 'Historias está apagado (COMANDOS → 🧩 Funciones nuevas).', code: 'FEATURE_OFF' });", '')); Bm.W.flagCached = true; Bm.W.flag = false;
      t('MUTACIÓN H2 (reclamo con la llave en memoria): el bono se crea con la llave apagada ⇒ el test lo ve', (await claim(Bm, cli(1), Bm.W.Story.docs[1].id)).code === 200 && Bm.W.PromoBonus.docs.length === 1);
      t('H2: si no se puede leer la llave sin memoria, el reclamo no pasa', (await (async () => { const b2 = build(BLOCK); await publish(b2, { bonusPct: 20, text: 'x' }); b2.W.User.docs.push({ id: 'u1', username: 'cli1', role: 'user' }); b2.W.flagCached = true; const orig = b2.W; let r; const sid = b2.W.Story.docs[0].id; Object.defineProperty(orig, 'flag', { get() { throw new Error('db'); } }); r = await claim(b2, cli(1), sid); return r.code === 500 && b2.W.PromoBonus.docs.length === 0; })()));
      // cinturón: la carga no aplica un bono de historia con la llave apagada / historia pausada / borrada
      const Bu = await mk2(); const sid = Bu.W.Story.docs[1].id; await claim(Bu, cli(1), sid); const pb = Bu.W.PromoBonus.docs[0];
      t('H2 cinturón: llave prendida + historia viva ⇒ el bono se puede aplicar; un bono que no es de historia no se mira', (await Bu.X._storyBonusUsable(pb)) === true && (await Bu.X._storyBonusUsable({ id: 'l', sourceRuleCode: 'lote' })) === true && pb.status === 'active');
      Bu.W.flag = false; Bu.W.flagCached = true;
      t('H2 cinturón: llave apagada (aunque la memoria diga prendida) ⇒ NO se aplica y queda dado de baja', (await Bu.X._storyBonusUsable(pb)) === false && pb.status === 'expired');
      Bu.W.flag = true; pb.status = 'active'; Bu.W.Story.docs[1].isActive = false;
      t('H4 cinturón: historia pausada ⇒ un bono que volvió a "active" NO se aplica', (await Bu.X._storyBonusUsable(pb)) === false && pb.status === 'expired');
      pb.status = 'active'; Bu.W.Story.docs.splice(1, 1);
      t('H4 cinturón: historia borrada ⇒ tampoco', (await Bu.X._storyBonusUsable(pb)) === false && pb.status === 'expired');
      pb.status = 'active'; Bu.W.flagThrows = true;
      t('cinturón: si no puede leer la llave ⇒ no se aplica (y no lo da de baja a ciegas)', (await Bu.X._storyBonusUsable(pb)) === false && pb.status === 'active');
      const g1 = /if \(_storyBonusIsStory\(pb\) && !\(await _storyBonusUsable\(pb\)\)\) return \{ pct: 0, claimed: false \};/.test(srv.slice(srv.indexOf('async function claimAutoPromoPercent'), srv.indexOf('async function revertAutoPromoPercent')));
      const pk = srv.slice(srv.indexOf('async function _peekLoteBonusAmount'), srv.indexOf('function _generalBonusOthersManual'));
      t('cinturón enganchado en claimAutoPromoPercent (antes de reservar) y en _peekLoteBonusAmount, solo para bonos de historia', g1 && /if \(_storyBonusIsStory\(pb\) && !\(await _storyBonusUsable\(pb\)\)\) return 0;/.test(pk) && srv.indexOf("if (_storyBonusIsStory(pb) && !(await _storyBonusUsable(pb))) return { pct: 0, claimed: false };") < srv.indexOf("upd = await PromoBonus.updateOne(\n        { id: pb.id, status: 'active' },"));
      // barridos repetidos y vigía por instancia
      const Bs = await mk2(); const s2 = Bs.W.Story.docs[1].id; await claim(Bs, cli(1), s2); Bs.W.later.length = 0;
      Bs.W.flag = false; await Bs.W.hooks[0]({ changed: ['stories'], after: { stories: false } });
      const delays = Bs.W.later.map((x) => x.ms).sort((a, b) => a - b);
      t('H2: al apagar se barre ya y se programan dos barridos más (~35 s y ~70 s)', Bs.W.PromoBonus.docs[0].status === 'expired' && delays.join() === '35000,70000');
      Bs.W.PromoBonus.docs[0].status = 'active'; // una carga rechazada lo devolvió a active, u otra instancia dejó pasar un reclamo
      await Bs.W.later[0].fn(); await new Promise((x) => setTimeout(x, 5));
      t('H2/H4: el barrido diferido da de baja el que revivió después del primero', Bs.W.PromoBonus.docs[0].status === 'expired');
      // #237c (N1): si la llave se volvió a PRENDER antes del barrido diferido, ese barrido global NO toca los bonos nuevos
      Bs.W.PromoBonus.docs[0].status = 'active'; Bs.W.flag = true;
      await Bs.W.later[1].fn(); await new Promise((x) => setTimeout(x, 5));
      t('N1: llave re-prendida ⇒ el barrido diferido global no da de baja un bono legítimo', Bs.W.PromoBonus.docs[0].status === 'active');
      Bs.W.flagThrows = true; await Bs.W.later[1].fn(); await new Promise((x) => setTimeout(x, 5)); Bs.W.flagThrows = false;
      t('N1: si no se puede leer la llave, el barrido global no corre', Bs.W.PromoBonus.docs[0].status === 'active');
      const Bw = await mk2(); const s3 = Bw.W.Story.docs[1].id; await claim(Bw, cli(1), s3);
      t('H2: hay un vigía de la llave cada 20 s en cada instancia', Bw.W.intervals.some((x) => x.ms === 20000));
      await Bw.X._storiesFlagWatch(); const st1 = Bw.W.PromoBonus.docs[0].status; Bw.W.flag = false; await Bw.X._storiesFlagWatch(); const st2 = Bw.W.PromoBonus.docs[0].status;
      Bw.W.PromoBonus.docs[0].status = 'active'; const c0 = Bw.W.PromoBonus.calls; await Bw.X._storiesFlagWatch();
      t('H2: la instancia que VE pasar la llave de prendida a apagada barre sola; con la llave quieta no hace nada', st1 === 'active' && st2 === 'expired' && Bw.W.PromoBonus.calls === c0 && Bw.W.PromoBonus.docs[0].status === 'active');
      const Bo = build(BLOCK, { flag: false }); await Bo.X._storiesFlagWatch(); await Bo.X._storiesFlagWatch();
      t('H2: apagada desde el arranque ⇒ el vigía no consulta nada', Bo.W.PromoBonus.calls === 0 && Bo.W.Story.calls === 0);
      const Bm2 = await mk2(BLOCK.replace("if (was === true && on === false) {", 'if (false) {')); await claim(Bm2, cli(1), Bm2.W.Story.docs[1].id); await Bm2.X._storiesFlagWatch(); Bm2.W.flag = false; await Bm2.X._storiesFlagWatch();
      t('MUTACIÓN H2 (vigía que no barre): el bono sigue activo ⇒ el test lo ve', Bm2.W.PromoBonus.docs[0].status === 'active');
      // el barrido no puede tocar nada que no sea de historias
      const Bc = await mk2(); Bc.W.PromoBonus.docs.push({ id: 'uuid-lote', sourceRuleCode: 'historia', status: 'active', usesCount: 0 }, { id: 'st-x', sourceRuleCode: 'lote', status: 'active', usesCount: 0 }, { id: 'st-ok', sourceRuleCode: 'historia', status: 'active', usesCount: 0 }, { id: 'st-used', sourceRuleCode: 'historia', status: 'active', usesCount: 1 });
      const n = await Bc.X._storyBonusCancel(null);
      t('H7: el barrido exige las DOS marcas (código historia + id st-) y sin usos', n === 1 && Bc.W.PromoBonus.docs.filter((d) => d.status === 'active').length === 3); }
    // --- H3
    { const B = await mk2(); const s20 = B.W.Story.docs[1].id; await claim(B, cli(1), s20);
      let r = await B.call('PATCH /api/admin/stories/:id', { user: ADMIN, params: { id: s20 }, body: { isActive: false } });
      const closed = new Date(B.W.Story.docs[1].bonusUntil).getTime() <= Date.now();
      r = await B.call('PATCH /api/admin/stories/:id', { user: ADMIN, params: { id: s20 }, body: { isActive: true } }); const afterResume = r.body.story.bonusActive;
      const c2 = await claim(B, cli(2), s20);
      r = await B.call('PATCH /api/admin/stories/:id', { user: ADMIN, params: { id: s20 }, body: { hours: 5 } }); const c3 = await claim(B, cli(3), s20);
      t('H3: pausar una historia con bono CIERRA el bono (bonusUntil = ahora); reanudar o extender NO lo reabre', closed && afterResume === false && c2.code === 400 && r.body.story.isActive === true && r.body.story.bonusActive === false && c3.code === 400 && B.W.PromoBonus.docs.filter((d) => d.status === 'active').length === 0);
      t('H4: pausar programa los barridos diferidos de ESA historia', B.W.later.filter((x) => x.ms === 35000 || x.ms === 70000).length >= 2);
      const s10 = B.W.Story.docs[0].id; const bu = B.W.Story.docs[0].bonusUntil; await B.call('PATCH /api/admin/stories/:id', { user: ADMIN, params: { id: s10 }, body: { text: 'otro texto' } });
      t('H3: editar el texto (sin pausar) no toca el bono', new Date(B.W.Story.docs[0].bonusUntil).getTime() === new Date(bu).getTime());
      const Bm = await mk2(BLOCK.replace("if (pausing) await Story.updateOne({ id, autoKey: { $exists: false }, bonusPct: { $gt: 0 }, bonusUntil: { $gt: new Date() } }, { $set: { bonusUntil: new Date() } });", '')); const sm = Bm.W.Story.docs[1].id;
      await Bm.call('PATCH /api/admin/stories/:id', { user: ADMIN, params: { id: sm }, body: { isActive: false } }); await Bm.call('PATCH /api/admin/stories/:id', { user: ADMIN, params: { id: sm }, body: { isActive: true } });
      t('MUTACIÓN H3 (pausar sin cerrar la ventana): al reanudar se vuelve a reclamar ⇒ el test lo ve', (await claim(Bm, cli(2), sm)).code === 200); }
    // --- H7: limpieza de imágenes viejas
    { const B = build(BLOCK); await publish(B, { text: 'vieja', mediaDataUrl: dataUrl('image/png', PNG) }); await publish(B, { text: 'nueva', mediaDataUrl: dataUrl('image/png', PNG) });
      B.W.Story.docs[0].expiresAt = new Date(Date.now() - 31 * 86400000); await B.X._storiesRepeatTick();
      t('H7: la imagen subida de una historia vencida hace más de 30 días se borra de la base; la reciente queda', B.W.StoryMedia.docs.length === 1 && B.W.StoryMedia.docs[0].storyId === B.W.Story.docs[1].id && B.W.Story.docs[0].mediaType === 'none' && B.W.Story.docs[0].mediaUrl === ''); }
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
    r = await B.call('GET /api/admin/stories', { user: ADMIN }); t('📽️ Historias no mezcla las automáticas', r.body.items.length === 1 && r.body.limits.bonusMaxPct === 30 && r.body.bonusCap.pct === 30 && r.body.bonusCap.isDefault === true);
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
    t('fuera del bloque, server.js solo conoce historias por la llave pública de /api/config/access, por el cinturón del bono (2 llamadas) y por el % que rinde un bono de historia (#241: 3 lectores)', !/\b_stor(y|ies)[A-Z]|\bStory(Media|View)?\.|\bSTORY_|storyAuto\b|storyImage\b/.test(main.replace(/_storyBonusIsStory\(pb\) && !\(await _storyBonusUsable\(pb\)\)/g, '').replace(/await _storyBonusEffPct\((pb|b)\)/g, '').replace('if (_storyBonusIsStory(b)) b.percent = ;', '').replace(/\/\/.*$/gm, '')) && (main.match(/_storyBonusEffPct\(/g) || []).length === 3 && (main.match(/_storyBonusUsable\(pb\)/g) || []).length === 2 && /out\.features\.stories = await featureFlags\.isOn\('stories'\)/.test(main));
    t('los flujos de carga no conocen el bono de historia (lo aplica el camino de los lotes)', !/'historia'|[Ss]tory/.test(srv.slice(srv.indexOf("app.post('/api/admin/deposit'"), srv.indexOf("app.post('/api/admin/deposit'") + 30000).replace(/\/\/.*$/gm, '')) && (srv.match(/claimAutoPromoPercent\(/g) || []).length === 3);
    t('tope de lectura: un bono con código distinto de lote / ruleta (y que no es de historia) se lee como máximo a 30%; el de historia, a SU tope vigente', /if \(_storyBonusIsStory\(b\)\) b\.percent = await _storyBonusEffPct\(b\);\n  else if \(!\['lote', 'ruleta'\]\.includes\(b\.sourceRuleCode\) && Number\(b\.percent\) > 30\) b\.percent = 30;/.test(srv));
    const ff = read('src/services/featureFlags.js');
    t('llave stories: existe, APAGADA de fábrica y con texto', /stories: false/.test(ff) && /stories: '/.test(ff));
    const mS = read('src/models/Story.js'), mV = read('src/models/StoryView.js'), mM = read('src/models/StoryMedia.js');
    t('modelo Story: bono con máximo absoluto 100 (el tope vigente lo pone el server) y sin datos de imagen dentro del documento', /bonusPct:[^\n]*max: 100 \}/.test(mS) && !/mediaData/.test(mS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
    t('modelo StoryView: key única + TTL en createdAt y createdAt SIN index:true', /key: \{ type: String, required: true, unique: true \}/.test(mV) && /storyViewSchema\.index\(\{ createdAt: 1 \}, \{ expireAfterSeconds: STORY_VIEW_TTL_SECONDS \}\)/.test(mV) && !/createdAt:[^\n]*index:\s*true/.test(mV) && /45 \* 24 \* 3600/.test(mV));
    t('modelo StoryMedia: tipos de la lista cerrada (sin svg)', /enum: \[[^\]]*'image\/png'[^\]]*\]/.test(mM) && !/svg/.test(mM.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
    // PWA
    const js = read('public/js/stories.js'), html = read('public/index.html'), sw = read('public/firebase-messaging-sw.js'), ui = read('public/js/ui.js'), au = read('public/js/auth.js');
    const jsCode = js.replace(/\/\/.*$/gm, '');
    t('PWA: nada de innerHTML / insertAdjacentHTML / document.write / eval', !/innerHTML|insertAdjacentHTML|outerHTML|document\.write|\beval\(|new Function/.test(jsCode));
    t('PWA: el link externo solo se pone si es https y con rel noopener', /function _safeHttps\(u\) \{ u = String\(u \|\| ''\); return \/\^https:/.test(js) && /link\.setAttribute\('href', https\); link\.setAttribute\('target', '_blank'\); link\.setAttribute\('rel', 'noopener noreferrer'\)/.test(js) && (jsCode.match(/setAttribute\('href'/g) || []).length === 2);
    t('PWA: la imagen solo de rutas propias o https', /function _safeImg\(u\)/.test(js) && /im\.src = img;/.test(js) && (jsCode.match(/\.src = /g) || []).length === 1);
    t('PWA: cada pedido pasa por la llave (features.stories === true)', /c\.features\.stories === true/.test(js) && /if \(!_enabled\(\) \|\| !_token\(\)\) \{ _showButton\(false\); return; \}/.test(js) && /if \(!_enabled\(\) \|\| _logged\) \{ ring\.style\.display = 'none'; return; \}/.test(js) && /var tok = _token\(\); if \(!tok \|\| !_enabled\(\)\) return Promise\.resolve\(null\);/.test(js) && (jsCode.match(/fetch\(/g) || []).length === 3);
    t('PWA: botón, anillo y visor nacen ocultos; ids únicos', /id="navHistorias"[^>]*style="display:none;"/.test(html) && /id="lgStoriesRing"[^>]*style="display:none;"/.test(html) && ['navHistorias', 'lgStoriesRing', 'storyViewer', 'storyBars', 'storyMedia', 'storyTap', 'storyCaption', 'storyReact', 'storyLink', 'storyClose', 'storiesBadge', 'lgStoriesCount', 'storyWhen', 'storyMsg'].every((i) => (html.match(new RegExp('id="' + i + '"', 'g')) || []).length === 1));
    t('PWA: versión v87 en index.html (todos los ?v) y en el SW', !/\?v=8[456]"/.test(html) && /stories\.js\?v=87/.test(html) && /stories\.css\?v=87/.test(html) && /CACHE_VERSION = 'v87'/.test(sw));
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
    t('panel: el campo del bono nace con máximo 30 (lo sube solo el tope que manda el server)', /id="stBonusPct"[^>]*max="30"/.test(ah) && /pctInp\.max = String\(cap\)/.test(pj));
    t('panel #241: campo del tope (1 a 100), texto de fábrica 30 / supera a los demás / qué pasa al bajarlo, y confirm al pasar de 30', /id="stCapPct"[^>]*min="1" max="100"/.test(ah) && /Tope del bono de historia \(%\)/.test(ah) && /De fábrica 30/.test(ah) && /supera el tope de los demás bonos automáticos/.test(ah) && /se aplican recortados al tope nuevo/.test(ah) && /if \(pct > 30\) \{\n\s+if \(!confirm\(/.test(pj) && /body\.confirmOver30 = true;/.test(pj) && /window\.saveStoryBonusCap = saveStoryBonusCap/.test(pj));
    t('panel #241: el alta valida contra el tope vigente antes de pedir nada', /const cap = _stBonusCapNow\(\);\n\s+if \(pct && !\(\/\^\[0-9\]\{1,3\}\$\/\.test\(pct\) && Number\(pct\) >= 1 && Number\(pct\) <= cap\)\)/.test(pj) && /function _stBonusCapNow\(\) \{ const n = Number\(_stBonusCap\); return \(Number\.isInteger\(n\) && n >= 1 && n <= 100\) \? n : 30; \}/.test(pj));
    t('panel: versión del SW del panel v110 o más', (Number((/CACHE_VERSION = 'v(\d+)'/.exec(asw) || [])[1]) >= 110));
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
      ['navHistorias', 'storiesBadge', 'lgStoriesRing', 'lgStoriesCount', 'storyViewer', 'storyBars', 'storyMedia', 'storyTap', 'storyCaption', 'storyReact', 'storyLink', 'storyClose', 'storyWhen', 'storyMsg', 'messageInput'].forEach((i) => { els[i] = mkEl(i); });
      els.navHistorias.style.display = 'none'; els.lgStoriesRing.style.display = 'none';
      const document = { getElementById: (i) => els[i] || null, createElement: (tag) => { const e = mkEl('new-' + tag); e.tag = tag; return e; }, createTextNode: (x) => ({ text: String(x) }), querySelector: () => null, addEventListener() {}, body: mkEl('body'), hidden: false };
      const VIP = { config: { API_URL: '' }, state: { currentToken: opts && opts.token === false ? null : 'tok' }, auth: { getAccessConfig: () => (cur === undefined ? null : { features: cur }) },
        ui: { showToast: (m, k) => toasts.push([k, m]), loadAndShowCBU: () => opened.push('cbu'), showModal: (m) => opened.push('modal:' + m), openReferralModal: () => opened.push('ref'), openPlatformModal: () => opened.push('casino'), showInstallInstructions: () => opened.push('inst') },
        withdraw: { openWithdrawModal: () => opened.push('retiro') }, roulette: { open: () => opened.push('ruleta') }, refunds: { showRefundModal: () => opened.push('reembolso') }, sorteos: { open: () => opened.push('sorteos') }, appTest: { doInstall: () => opened.push('instalar') }, promoBonus: { load: () => opened.push('promo') } };
      const fetchD = async (url, o) => { fetches.push([(o && o.method) || 'GET', url]);
        if (/\/claim-bonus$/.test(url)) return (opts && opts.claimFails) ? { ok: false, status: 409, json: async () => ({ error: 'Ya tenés un bono de +50% activo', code: 'HAS_BONUS' }) } : { ok: true, status: 200, json: async () => ({ success: true, pct: 20, message: 'ok bono' }) };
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
    // #237b H6 / H7
    w = mkWorld({ stories: true }, ITEMS, { late: true, claimFails: true }); w.VIP.stories.init(); w.arrive(); await tick();
    t('H7: el visor nace con display:none en línea y stories.js lo abre / cierra por estilo (no depende del CSS)', /id="storyViewer" class="story-viewer" aria-hidden="true" style="display:none;"/.test(read('public/index.html')) && (w.VIP.stories.open(3), w.els.storyViewer.style.display === 'flex') && (w.VIP.stories.close(), w.els.storyViewer.style.display === 'none'));
    w.VIP.stories.open(3); w.els.storyLink.onclick({ preventDefault() {} }); await tick(); await tick();
    t('H6: el error del reclamo se muestra DENTRO del visor (como texto), no en el cartel tapado', w.els.storyViewer.classList.contains('open') && /Ya tenés un bono de \+50%/.test(w.els.storyMsg.textContent) && w.els.storyMsg.style.display === '' && /err/.test(w.els.storyMsg.className) && w.toasts.length === 0);
    w.VIP.stories.close(); t('H6: al cerrar el visor el mensaje se limpia', w.els.storyMsg.style.display === 'none' && w.els.storyMsg.textContent === '');
    // llegada por notificación
    w = mkWorld({ stories: true }, ITEMS, { search: '?story=aaaaaaaa-3', late: true }); w.VIP.stories.init(); w.arrive(); await tick(); await tick(); w.timers.forEach((f) => { try { f(); } catch (_) {} }); await tick();
    t('PWA: llegar por la notificación (/?story=<id>) abre ESA historia', w.els.storyViewer.classList.contains('open') && w.els.storyMedia.children[0] && w.els.storyMedia.children[0].src === '/api/stories/aaaaaaaa-3/media?v=1');
  }

  // ================= 10) #241: tope del bono de historia CONFIGURABLE (de fábrica 30, de 1 a 100) =================
  {
    // Los tres lectores de FUERA del bloque (los que aplican el bono en la carga y lo muestran) se ejecutan de verdad, pegados al bloque.
    const fn = (name) => { const i = srv.search(new RegExp('^(async )?function ' + name + '\\(', 'm')); const j = srv.indexOf('\n}\n', i); if (i < 0 || j < 0) throw new Error('no encontré ' + name); return srv.slice(i, j + 3); };
    const EXTRA = ['_argMinuteOfDay', '_inDailyWindow', '_fmtMinOfDay', '_loteBonusAmount', '_loteCfgFor', '_peekLoteBonusAmount', 'claimAutoPromoPercent', '_getActivePromoBonus'].map(fn).join('\n');
    const XP = ', claimAutoPromoPercent, _peekLoteBonusAmount, _getActivePromoBonus, _loteBonusAmount, _loteCfgFor';
    const mkL = (src, extra, over) => { const B = build((src || BLOCK) + '\n' + (extra || EXTRA), Object.assign({ xp: XP }, over || {})); for (let i = 1; i <= 12; i++) B.W.User.docs.push({ id: 'u' + i, username: 'Cli' + i, role: 'user' }); return B; };
    const setCap = (B, body, user) => B.call('POST /api/admin/stories/bonus-cap', { user: user || ADMIN, body });
    const claim = (B, u, sid) => B.call('POST /api/stories/:id/claim-bonus', { user: u, params: { id: sid } });
    const U = (n) => ({ id: 'u' + n, username: 'Cli' + n });
    const far = () => new Date(Date.now() + 1e7);
    const pbRow = (o) => Object.assign({ montoFijoARS: 0, status: 'active', expiresAt: far(), activatedAt: new Date(), applyScope: 'first', autoApply: true, usesCount: 0, applyFromMin: null, applyToMin: null }, o);
    const amt = (B, c, a) => B.X._loteBonusAmount(a, c.pct, B.X._loteCfgFor(c, { firstCapARS: 5000, firstExcessPct: 20 }));

    // --- de fábrica
    let B = mkL();
    let r = await B.call('GET /api/admin/stories/bonus-cap', { user: ADMIN });
    t('#241 de fábrica: tope 30 (sin nada guardado), rango 1 a 100', r.code === 200 && r.body.bonusCap.pct === 30 && r.body.bonusCap.isDefault === true && r.body.bonusCap.defaultPct === 30 && r.body.bonusCap.minPct === 1 && r.body.bonusCap.maxPct === 100 && (await B.X.getStoryBonusCap()) === 30 && B.X.STORY_BONUS_CAP_DEFAULT === 30 && B.X.STORY_BONUS_CAP_MAX === 100 && !('storyBonusCap' in B.W.cfg));
    // --- tope ilegible ⇒ 30
    const junk = [{ pct: '50' }, { pct: 50.5 }, { pct: 0 }, { pct: -5 }, { pct: 101 }, { pct: 1000 }, { pct: NaN }, { pct: Infinity }, { pct: null }, { pct: true }, { pct: [50] }, { pct: { $gt: 0 } }, 50, '50', null, [50], [{ pct: 50 }], true, {}, { percent: 50 }];
    let junkOk = true; for (const j of junk) { B.W.cfg.storyBonusCap = j; if ((await B.X.getStoryBonusCap()) !== 30) { junkOk = false; console.log('   tope ilegible no dio 30: ' + JSON.stringify(j)); } }
    t('#241 tope guardado ilegible (' + junk.length + ' formas: texto, decimal, 0, 101, NaN, objeto, lista…) ⇒ 30', junkOk);
    B.W.cfg.storyBonusCap = { pct: 80 }; B.W.cfgThrows = true; const thr = await B.X.getStoryBonusCap(); B.W.cfgThrows = false;
    t('#241 la base no contesta al leer el tope ⇒ 30 (nunca el máximo ni el último valor)', thr === 30 && (await B.X.getStoryBonusCap()) === 80);
    delete B.W.cfg.storyBonusCap;
    // --- guardar: validación estricta
    const badCaps = [0, 101, 1000, -1, 30.5, 99.999, '30.5', 'abc', '', ' 50', '50 ', '5e1', '0x20', '+50', '1000', null, undefined, {}, [50], [], true, false, NaN, Infinity, -Infinity, { $gt: 1 }, '１０', '50%'];
    let allBad = true; for (const v of badCaps) { const x = await setCap(B, { pct: v, confirmOver30: true }); if (!(x.code === 400 && x.body.code === 'BONUS_CAP')) { allBad = false; console.log('   tope inválido aceptado: ' + String(JSON.stringify(v)) + ' → ' + x.code); } }
    t('#241 guardar: ' + badCaps.length + ' valores inválidos (0, 101, decimales, textos raros, objetos, NaN…) ⇒ 400 y nada guardado', allBad && !('storyBonusCap' in B.W.cfg));
    t('#241 guardar: cuerpo que no es un objeto ⇒ 400', (await setCap(B, [50])).code === 400 && (await setCap(B, 'x')).code === 400 && (await setCap(B, null)).code === 400);
    r = await setCap(B, { pct: 31 }); const r31s = await setCap(B, { pct: 31, confirmOver30: 'true' }); const r31n = await setCap(B, { pct: 31, confirmOver30: 1 });
    t('#241 guardar más de 30 SIN la confirmación expresa (o con una que no es true) ⇒ 400 CONFIRM_OVER_30, nada guardado', [r, r31s, r31n].every((x) => x.code === 400 && x.body.code === 'CONFIRM_OVER_30') && !('storyBonusCap' in B.W.cfg));
    t('#241 guardar: solo el admin general (cajero / retiros / cliente 403, sin sesión 401) y con la llave prendida', (await setCap(B, { pct: 20 }, CAJA)).code === 403 && (await setCap(B, { pct: 20 }, RET)).code === 403 && (await setCap(B, { pct: 20 }, cli(1))).code === 403 && (await B.call('POST /api/admin/stories/bonus-cap', { body: { pct: 20 } })).code === 401 && (await B.call('GET /api/admin/stories/bonus-cap', { user: CAJA })).code === 403 && !('storyBonusCap' in B.W.cfg));
    r = await setCap(B, { pct: 20 }); t('#241 guardar 20 (≤ 30, no pide confirmación): queda 20 con quién y cuándo', r.code === 200 && r.body.bonusCap.pct === 20 && r.body.before === 30 && r.body.bonusCap.isDefault === false && B.W.cfg.storyBonusCap.pct === 20 && B.W.cfg.storyBonusCap.updatedBy === 'jefe' && typeof B.W.cfg.storyBonusCap.updatedAt === 'string');
    r = await setCap(B, { pct: '50', confirmOver30: true }); t('#241 guardar "50" (texto de dígitos) con confirmación: queda el NÚMERO 50', r.code === 200 && B.W.cfg.storyBonusCap.pct === 50 && r.body.before === 20);
    r = await setCap(B, { pct: 100, confirmOver30: true }); t('#241 guardar 100 (el máximo) con confirmación: 200', r.code === 200 && (await B.X.getStoryBonusCap()) === 100);
    r = await setCap(B, { pct: 1 }); t('#241 guardar 1 (el mínimo): 200', r.code === 200 && (await B.X.getStoryBonusCap()) === 1);
    B.W.cfgFail = true; r = await setCap(B, { pct: 40, confirmOver30: true }); B.W.cfgFail = false; t('#241 si no se puede guardar: 500 y sigue el anterior', r.code === 500 && (await B.X.getStoryBonusCap()) === 1);
    { const Bo = mkL(null, null, { flag: false }); t('#241 llave apagada: leer / cambiar el tope 404 FEATURE_OFF, nada guardado', (await setCap(Bo, { pct: 50, confirmOver30: true })).code === 404 && (await Bo.call('GET /api/admin/stories/bonus-cap', { user: ADMIN })).code === 404 && !('storyBonusCap' in Bo.W.cfg)); }

    // --- publicar contra el tope vigente
    B = mkL();
    t('#241 alta con tope 30: 31 rechazado, 30 aceptado', (await publish(B, { text: 'a', bonusPct: 31 })).code === 400 && (await publish(B, { text: 'a', bonusPct: 30 })).code === 200);
    await setCap(B, { pct: 50, confirmOver30: true });
    const p31 = await publish(B, { text: 'a', bonusPct: 31 }), p50 = await publish(B, { title: 'B50', text: 'a', bonusPct: 50, bonusHours: 2 }), p51 = await publish(B, { text: 'a', bonusPct: 51 });
    t('#241 alta con tope 50: 31 y 50 aceptados, 51 rechazado; el panel recibe el tope vigente', p31.code === 200 && p50.code === 200 && p51.code === 400 && /de 1% a 50%/.test(p51.body.error) && (await B.call('GET /api/admin/stories', { user: ADMIN })).body.limits.bonusMaxPct === 50);
    await setCap(B, { pct: 100, confirmOver30: true });
    t('#241 alta con tope 100: 100 aceptado; 101 / 150 / 200 rechazados SIEMPRE', (await publish(B, { text: 'a', bonusPct: 100 })).code === 200 && (await publish(B, { text: 'a', bonusPct: 101 })).code === 400 && (await publish(B, { text: 'a', bonusPct: 150 })).code === 400 && (await publish(B, { text: 'a', bonusPct: 200 })).code === 400);
    B.W.cfg.storyBonusCap = { pct: 5000 }; t('#241 un tope guardado a mano por encima de 100 no abre nada: vale 30 (101 y 31 rechazados)', (await publish(B, { text: 'a', bonusPct: 101 })).code === 400 && (await publish(B, { text: 'a', bonusPct: 31 })).code === 400);

    // --- aplicar: bono de historia de 50 con tope 50; un lote común NO cambia; los demás automáticos siguen en 30
    B = mkL(); await setCap(B, { pct: 50, confirmOver30: true }); await publish(B, { title: 'B50', text: 'a', bonusPct: 50, bonusHours: 2 }); const s50 = B.W.Story.docs[0].id;
    r = await claim(B, cli(1), s50); const pb1 = B.W.PromoBonus.docs[0];
    t('#241 reclamo con tope 50: el PromoBonus nace al 50%', r.code === 200 && r.body.pct === 50 && pb1.percent === 50 && pb1.sourceRuleCode === 'historia' && pb1.capARS === undefined);
    let pk = await B.X._peekLoteBonusAmount(U(1), 1000), pkBig = await B.X._peekLoteBonusAmount(U(1), 10000), act1 = await B.X._getActivePromoBonus('cli1');
    t('#241 previa (peek) del bono de historia de 50 con tope 50: 50% de la carga; con el tope en pesos de siempre (50% hasta $5.000, resto al 20%)', pk === 500 && pkBig === 3500 && act1.percent === 50);
    let c = await B.X.claimAutoPromoPercent(U(1), 'caja');
    t('#241 reserva (claim) del bono de historia de 50 con tope 50: se aplica al 50 — y da lo mismo que la previa', c.claimed === true && c.pct === 50 && amt(B, c, 1000) === pk && amt(B, c, 10000) === pkBig && /^50% Historia/.test(c.label) && pb1.status === 'used' && c.rolloverX === null && c.capARS === null);
    // lote / ruleta / encuesta de 50
    B.W.PromoBonus.docs.push(pbRow({ id: 'l-2', username: 'cli2', percent: 50, sourceRuleCode: 'lote', sourceRuleName: 'lote' }), pbRow({ id: 'e-3', username: 'cli3', percent: 50, sourceRuleCode: 'encuesta', autoApply: false }), pbRow({ id: 'r-4', username: 'cli4', percent: 50, sourceRuleCode: 'ruleta' }), pbRow({ id: 'x-5', username: 'cli5', percent: 80, sourceRuleCode: 'historia' }), pbRow({ id: 'st-falso-u6', username: 'cli6', percent: 80, sourceRuleCode: 'lote' }));
    const reads0 = B.W.cfgReads; const pkL = await B.X._peekLoteBonusAmount(U(2), 1000); const cL = await B.X.claimAutoPromoPercent(U(2), 'caja');
    t('#241 un LOTE común de 50 queda EXACTAMENTE como estaba (los lotes no tienen el tope de 30: los arma una persona) y no lee el tope de historias', pkL === 500 && cL.claimed && cL.pct === 50 && cL.label === '50% lote' && B.W.cfgReads === reads0);
    t('#241 tope de LECTURA: otro automático (encuesta) de 50 sigue recortado a 30; ruleta de 50 igual que antes (50)', (await B.X._getActivePromoBonus('cli3')).percent === 30 && (await B.X._getActivePromoBonus('cli4')).percent === 50);
    t('#241 el tope propio vale SOLO para un bono de historia de verdad (código + id st-…): con una sola marca rige lo de siempre', (await B.X._getActivePromoBonus('cli5')).percent === 30 && (await B.X._getActivePromoBonus('cli6')).percent === 80 && (await B.X._storyBonusEffPct({ id: 'x', sourceRuleCode: 'lote', percent: 77 })) === 77);

    // --- bajar el tope recorta AL APLICAR (lo ya reclamado y lo ya publicado)
    r = await claim(B, cli(7), s50); r = await claim(B, cli(8), s50); const pb7 = B.W.PromoBonus.docs.find((d) => d.username === 'cli7');
    r = await setCap(B, { pct: 20 });
    t('#241 bajar el tope a 20: avisa cuántas historias publicadas quedaron por encima; no toca los bonos guardados', r.code === 200 && r.body.overCap === 1 && pb7.percent === 50 && pb7.status === 'active');
    pk = await B.X._peekLoteBonusAmount(U(7), 1000); act1 = await B.X._getActivePromoBonus('cli7');
    c = await B.X.claimAutoPromoPercent(U(7), 'caja');
    t('#241 bono ya reclamado al 50, tope bajado a 20 ⇒ la previa, el cartel y la reserva dicen 20 (y coinciden)', pk === 200 && act1.percent === 20 && c.claimed && c.pct === 20 && amt(B, c, 1000) === pk && /^20% Historia/.test(c.label) && /reclamado al 50%, recortado por el tope de historias/.test(c.label));
    r = await claim(B, cli(8), s50); t('#241 "ya lo tenés" contesta el % que rinde hoy (20), no el guardado', r.code === 200 && r.body.already === true && r.body.pct === 20);
    r = await claim(B, cli(9), s50); t('#241 historia publicada al 50 con el tope en 20: se reclama recortada (PromoBonus al 20)', r.code === 200 && r.body.pct === 20 && B.W.PromoBonus.docs.find((d) => d.username === 'cli9').percent === 20);
    const pubV = B.X._storyPublic(B.W.Story.docs[0], 20), admV = B.X._storyAdminView(B.W.Story.docs[0], null, 20);
    t('#241 la app muestra el % recortado; el panel, el publicado y lo que rinde hoy', pubV.bonusPct === 20 && admV.bonusPct === 50 && admV.bonusPctNow === 20 && B.X._storyPublic(B.W.Story.docs[0]).bonusPct === 30 && B.X._storyPublic(B.W.Story.docs[0], 'x').bonusPct === 30 && (await B.call('GET /api/stories/active', { user: cli(10) })).body.items[0].bonusPct === 20 && (await B.call('GET /api/stories/public', {})).body.items[0].bonusPct === 20);
    await setCap(B, { pct: 50, confirmOver30: true }); t('#241 volver a subir el tope: el bono guardado al 50 vuelve a rendir 50 (el tope manda en cada lectura)', (await B.X._peekLoteBonusAmount(U(8), 1000)) === 500);
    B.W.cfgThrows = true; pk = await B.X._peekLoteBonusAmount(U(8), 1000); c = await B.X.claimAutoPromoPercent(U(8), 'caja'); B.W.cfgThrows = false;
    t('#241 la base no contesta el tope en plena carga ⇒ el bono de historia rinde 30 (previa y reserva iguales)', pk === 300 && c.claimed && c.pct === 30);

    // --- "va el mayor" con % > 30: reglas de reemplazo coherentes
    B = mkL(); await setCap(B, { pct: 50, confirmOver30: true }); await publish(B, { title: 'B50', text: 'a', bonusPct: 50, bonusHours: 2 }); const sA = B.W.Story.docs[0].id;
    B.W.PromoBonus.docs.push(pbRow({ id: 'l-1', username: 'cli1', percent: 40, sourceRuleCode: 'lote' }), pbRow({ id: 'l-2', username: 'cli2', percent: 60, sourceRuleCode: 'lote' }), pbRow({ id: 'l-3', username: 'cli3', percent: 40, sourceRuleCode: 'lote' }));
    const a1 = await claim(B, cli(1), sA), a2 = await claim(B, cli(2), sA);
    t('#241 historia 50 (tope 50): reemplaza un lote automático de 40 de una carga; NO pisa uno de 60', a1.code === 200 && B.W.PromoBonus.docs.find((d) => d.id === 'l-1').status === 'expired' && a2.code === 409 && a2.body.code === 'HAS_BONUS' && B.W.PromoBonus.docs.find((d) => d.id === 'l-2').status === 'active');
    await setCap(B, { pct: 30 }); const a3 = await claim(B, cli(3), sA);
    t('#241 historia publicada al 50 con el tope bajado a 30: NO pisa un lote de 40 (rendiría menos)', a3.code === 409 && a3.body.code === 'HAS_BONUS' && B.W.PromoBonus.docs.find((d) => d.id === 'l-3').status === 'active' && !B.W.PromoBonus.docs.some((d) => d.username === 'cli3' && d.sourceRuleCode === 'historia'));
    // pasada diferida: el propio guardado al 50 hoy rinde 30 ⇒ un lote de 40 creado en el medio gana
    B.W.PromoBonus.docs.push(pbRow({ id: 'st-' + sA + '-u4', username: 'cli4', percent: 50, sourceRuleCode: 'historia', sourceRuleId: sA }), pbRow({ id: 'l-4', username: 'cli4', percent: 40, sourceRuleCode: 'lote' }));
    const rc = await B.X._storyBonusReconcile('cli4', 'st-' + sA + '-u4', true);
    t('#241 reconciliación: contra un lote compara lo que el bono de historia RINDE hoy (30 < 40 ⇒ se retira el de historia, queda el lote)', rc.alive === false && rc.removed === true && B.W.PromoBonus.docs.filter((d) => d.username === 'cli4' && d.status === 'active').map((d) => d.id).join() === 'l-4');
    // dos historias a la vez con % > 30
    { const B2 = mkL(); await setCap(B2, { pct: 100, confirmOver30: true }); await publish(B2, { title: 'A', text: 'a', bonusPct: 40, bonusHours: 2 }); await publish(B2, { title: 'B', text: 'b', bonusPct: 90, bonusHours: 2 }); const [x40, x90] = B2.W.Story.docs.map((d) => d.id); let badN = 0;
      for (let i = 1; i <= 10; i++) { await Promise.all(i % 2 ? [claim(B2, cli(i), x40), claim(B2, cli(i), x90)] : [claim(B2, cli(i), x90), claim(B2, cli(i), x40)]); const a = B2.W.PromoBonus.docs.filter((d) => d.username === 'cli' + i && d.status === 'active'); if (a.length !== 1 || a[0].percent !== 90) badN++; }
      t('#241 dos historias a la vez (40 y 90, tope 100): siempre UN solo bono activo, el de 90', badN === 0); }
    // automáticas: sin bono aunque el tope sea 100
    { const B3 = mkL(); await setCap(B3, { pct: 100, confirmOver30: true }); B3.W.cfg.storyAuto = { enabled: true }; const tk = await B3.X._storyAutoTick({ force: true });
      t('#241 las historias AUTOMÁTICAS siguen sin bono con el tope en 100', tk.published === 5 && B3.W.Story.docs.length === 5 && B3.W.Story.docs.every((d) => d.bonusPct === 0 && d.bonusUntil === null)); }
    // llave apagada: un bono de historia no se aplica (como antes) y los demás no leen nada nuevo
    { const B4 = mkL(); await setCap(B4, { pct: 50, confirmOver30: true }); await publish(B4, { title: 'B50', text: 'a', bonusPct: 50, bonusHours: 2 }); await claim(B4, cli(1), B4.W.Story.docs[0].id);
      B4.W.PromoBonus.docs.push(pbRow({ id: 'l-2', username: 'cli2', percent: 50, sourceRuleCode: 'lote', sourceRuleName: 'lote' })); B4.W.flag = false; const n0 = B4.W.cfgReads;
      const pkS = await B4.X._peekLoteBonusAmount(U(1), 1000), cS = await B4.X.claimAutoPromoPercent(U(1), 'caja'), cLo = await B4.X.claimAutoPromoPercent(U(2), 'caja');
      t('#241 llave apagada: el bono de historia no se aplica (0, dado de baja) y el lote va igual que siempre, sin leer el tope', pkS === 0 && cS.claimed === false && B4.W.PromoBonus.docs[0].status === 'expired' && cLo.claimed && cLo.pct === 50 && B4.W.cfgReads === n0); }

    // --- CONTROL DE MUTACIÓN
    const mut = (a, b, extraToo) => { const m = BLOCK.replace(a, b), e = extraToo ? EXTRA.replace(a, b) : EXTRA; if (m === BLOCK && e === EXTRA) throw new Error('mutación no aplicada: ' + a.slice(0, 60)); return mkL(m, e); };
    const lowered = async (Bm) => { await setCap(Bm, { pct: 50, confirmOver30: true }); await publish(Bm, { title: 'B50', text: 'a', bonusPct: 50, bonusHours: 2 }); const sid = Bm.W.Story.docs[0].id; await claim(Bm, cli(1), sid); await setCap(Bm, { pct: 20 }); return sid; };
    let Bm = mut('const _effPct = await _storyBonusEffPct(pb);', 'const _effPct = Number(pb.percent);', true); await lowered(Bm);
    pk = await Bm.X._peekLoteBonusAmount(U(1), 1000); c = await Bm.X.claimAutoPromoPercent(U(1), 'caja');
    t('MUTACIÓN #241 (la reserva no mira el tope): la previa dice 20% y la reserva aplica 50% ⇒ el test lo ve', pk === 200 && c.pct === 50 && amt(Bm, c, 1000) !== pk);
    Bm = mut('const _pkPct = await _storyBonusEffPct(pb);', 'const _pkPct = Number(pb.percent);', true); await lowered(Bm);
    pk = await Bm.X._peekLoteBonusAmount(U(1), 1000); c = await Bm.X.claimAutoPromoPercent(U(1), 'caja');
    t('MUTACIÓN #241 (la previa no mira el tope): previa 50% y reserva 20% ⇒ el test lo ve', pk === 500 && c.pct === 20);
    Bm = mut('if (_storyBonusIsStory(b)) b.percent = await _storyBonusEffPct(b);\n  else if', 'if', true); await lowered(Bm);
    t('MUTACIÓN #241 (el cartel sin el tope de historias): un bono guardado al 50 con tope 20 se lee a 30 ⇒ el test lo ve', (await Bm.X._getActivePromoBonus('cli1')).percent === 30);
    Bm = mut('const pct = Math.min(capNow, Math.round(Number(s.bonusPct) || 0));', 'const pct = Math.round(Number(s.bonusPct) || 0);'); { const sid = await lowered(Bm); await claim(Bm, cli(2), sid); }
    t('MUTACIÓN #241 (el reclamo no recorta): con el tope en 20 nace un PromoBonus al 50 ⇒ el test lo ve', Bm.W.PromoBonus.docs.find((d) => d.username === 'cli2').percent === 50);
    Bm = mut("if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > STORY_BONUS_CAP_MAX) return null;", '');
    r = await setCap(Bm, { pct: 101, confirmOver30: true }); const rD = await setCap(Bm, { pct: 30.5, confirmOver30: true });
    t('MUTACIÓN #241 (sin validación estricta): se guardan 101 y 30.5 ⇒ el test lo ve', r.code === 200 && rD.code === 200);
    Bm = mut('return { pct: ok ? c.pct : STORY_BONUS_CAP_DEFAULT,', 'return { pct: ok ? c.pct : STORY_BONUS_CAP_MAX,');
    t('MUTACIÓN #241 (ante la duda, el máximo): sin nada guardado el tope da 100 ⇒ el test lo ve', (await Bm.X.getStoryBonusCap()) === 100);
    Bm = mut("if (pct > STORY_BONUS_CAP_DEFAULT && b.confirmOver30 !== true) return", "if (false) return");
    t('MUTACIÓN #241 (sin confirmación para pasar de 30): 31 se guarda sin confirmar ⇒ el test lo ve', (await setCap(Bm, { pct: 31 })).code === 200);
    Bm = mut('const pctEff = Math.min(pct, await getStoryBonusCap());', 'const pctEff = pct;'); await setCap(Bm, { pct: 30 });
    Bm.W.PromoBonus.docs.push(pbRow({ id: 'st-zz-u4', username: 'cli4', percent: 50, sourceRuleCode: 'historia', sourceRuleId: 'zz' }), pbRow({ id: 'l-4', username: 'cli4', percent: 40, sourceRuleCode: 'lote' }));
    const rm = await Bm.X._storyBonusReconcile('cli4', 'st-zz-u4', true);
    t('MUTACIÓN #241 (reconciliar con el % guardado): da de baja un lote de 40 por un bono de historia que hoy rinde 30 ⇒ el test lo ve', rm.alive === true && Bm.W.PromoBonus.docs.find((d) => d.id === 'l-4').status === 'expired');

    // --- estático
    t('#241 estático: los dos caminos de carga siguen sin conocer historias y la reserva / previa usan el mismo cálculo', (srv.match(/_storyBonusEffPct\(pb\)/g) || []).length === 2 && /return \{ pct: _effPct, claimed: true,/.test(srv) && /_loteBonusAmount\(Number\(amount\), _pkPct,/.test(srv));
    t('#241 estático: el tope no tiene memoria (se lee de la base cada vez) y el bloque no guarda el tope en otra parte', /async function getStoryBonusCap\(\) \{ try \{ return \(await _storyBonusCapRead\(\)\)\.pct; \} catch \(_\) \{ return STORY_BONUS_CAP_DEFAULT; \} \}/.test(BLOCK) && (BLOCK.match(/setConfig\(STORY_BONUS_CAP_KEY,/g) || []).length === 1 && !/STORY_BONUS_MAX_PCT/.test(srv));
  }

  console.log(bad ? `\n${bad} FALLARON (${ok} OK)` : `HISTORIAS (#237) OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
