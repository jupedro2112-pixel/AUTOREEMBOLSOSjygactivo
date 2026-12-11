/**
 * #233 🧠 DATOS IA + medidor de uso (réplica del #116 de VIPCARGASANTINOagostonuevo, adaptada).
 * Regla que se prueba primero: DESPLEGAR NO CAMBIA NADA (llave apagada ⇒ rutas 404, el medidor no escribe y la app ni llama) y
 * la función NO usa inteligencia artificial ni mueve plata.
 *
 * Test en frío (sin DB ni red): el bloque real de server.js ejecutado con dobles + el archivo real de la PWA con un navegador
 * simulado + chequeos del panel. Las agregaciones de Mongo (analyze / dailyRetained) se prueban en el e2e, no acá.
 * Uso: node scripts/test-datos-ia.js
 */
const fs = require('fs'), path = require('path'), nodeCrypto = require('crypto');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };
const srv = read('server.js');
const between = (text, a, b) => { const i = text.indexOf(a); if (i < 0) return ''; const j = text.indexOf(b, i + a.length); return j > i ? text.slice(i, j) : ''; };
const mkRes = () => ({ code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
const quiet = { info() {}, warn() {}, error() {} };
const MM = require('./_mini-mongo');

(async () => {
  // ============ 1) llaves ============
  const cfgPath = require.resolve(path.join(root, 'src', 'models', 'Config.js')); // sin node_modules: Config simulado (vacío = valores de fábrica)
  require.cache[cfgPath] = { id: cfgPath, filename: cfgPath, loaded: true, exports: { get: async (k, d) => d, set: async () => {} } };
  const F = require(path.join(root, 'src', 'services', 'featureFlags'));
  t('llave datosIa existe, nace APAGADA y su texto aclara que no usa IA', F.DEFAULTS.datosIa === false && (await F.isOn('datosIa')) === false && /no usa inteligencia artificial/i.test(F.LABELS.datosIa));

  // ============ 2) servicio: sin IA, sin escrituras, sin red ============
  const svcSrc = read('src/services/datosIaService.js');
  const S = require(path.join(root, 'src', 'services', 'datosIaService'));
  t('servicio: no requiere nada (ni IA, ni red, ni modelos propios)', !/require\(/.test(svcSrc) && !/\b(fetch\(|axios|anthropic|openai|aiconfig|apiKey)/i.test(svcSrc));
  t('servicio: solo lee (sin updateOne/save/create/delete) y no toca plataformas', !/\.(updateOne|updateMany|save|create|insertMany|deleteOne|deleteMany|findOneAndUpdate)\(/.test(svcSrc) && !/\b(plat\.|jugaygana\.|girox\.)/.test(svcSrc));
  t('servicio: día ARGENTINO (UTC−3)', S.dateKeyART(new Date('2026-12-05T02:30:00Z')) === '2026-12-04' && S.dateKeyART(new Date('2026-12-05T03:00:00Z')) === '2026-12-05');
  t('servicio: la ruleta en plata se cuenta desde los giros, no desde Transaction (no se duplica cuando llegue el #113)', /const PROMO_TX = \{ type: \{ \$in: PROMO_TYPES \}, 'metadata\.source': \{ \$nin: \['daily_roulette'\] \} \}/.test(svcSrc) && /const SPIN_MONEY = \{ status: 'credited', prizeARS: \{ \$gt: 0 \} \}/.test(svcSrc));
  t('servicio: exporta lo que usa server.js', ['analyze', 'compare', 'project', 'review', 'dailyRetained', 'dateKeyART'].every((k) => typeof S[k] === 'function') && Array.isArray(S.GIFT_SOURCES));

  // ============ 3) bloque REAL de server.js con dobles ============
  const SRC = between(srv, '// ===== #233 DATOS IA', '// ===== fin #233 DATOS IA =====');
  const CODE = SRC.replace(/\/\/[^\n]*/g, (m) => (/https?:$/.test(m) ? m : '')); // sin comentarios (no hay // dentro de textos salvo la URL, que se chequea aparte)
  t('server: bloque #233 encontrado', SRC.length > 15000);
  t('server: el bloque no mueve plata, no bloquea, no manda mensajes y no arranca motores', !/\b(plat\.|jugaygana\.|girox\.|isBlocked|tokenVersion|renderSystemCommand|sendPush|telegramAlert|setInterval|aiconfig|anthropic)/i.test(SRC.replace(/\/\/[^\n]*/g, '')));
  t('server: no usa getConfig/setConfig (se tragan los errores): lecturas y escrituras estrictas', !/\b(getConfig|setConfig)\(/.test(SRC.replace(/\/\/[^\n]*/g, '')) && /async function _diaGet\(/.test(SRC) && /async function _diaSet\(/.test(SRC));
  t('server: la única salida a internet es la cotización y solo con fetch=1', (SRC.match(/\bfetch\(/g) || []).length === 1 && /_diaUsdt\(req\.query\.fetch === '1'\)/.test(SRC) && /if \(!fetchNow\) return cur;/.test(SRC));
  t('server: el bloque va DESPUÉS de authMiddleware y antes de Sorteos', srv.indexOf('// ===== #233 DATOS IA') > srv.indexOf('const authMiddleware') && srv.indexOf('// ===== fin #233 DATOS IA =====') < srv.indexOf('// ===== #271 SORTEOS'));
  void CODE;

  function world(opt) {
    const o = Object.assign({ datosIa: false, fraudRadar: false, role: 'admin', cfg: {}, dbDown: false, real: null }, opt || {});
    const routes = {}; const uses = {}; const st = { cfg: Object.assign({}, o.cfg), cfgWrites: [], userUpdates: [], fails: [], authCalls: 0, sessions: [], sessUpdates: [], analyze: 0, daily: 0, snaps: [], fetches: 0, dbReads: 0 };
    const app = { get: (p, ...h) => { routes['GET ' + p] = h; }, post: (p, ...h) => { routes['POST ' + p] = h; }, use: (p, ...h) => { uses[p] = h; } };
    const q = (v) => ({ select() { return this; }, sort() { return this; }, limit() { return this; }, maxTimeMS() { return this; }, lean: async () => { st.dbReads++; if (o.dbDown) throw new Error('sin base'); return typeof v === 'function' ? v() : v; } });
    const Config = { findOne: (f) => q(() => (f.key in st.cfg ? { value: st.cfg[f.key] } : null)), findOneAndUpdate: async (f, u) => { if (o.dbDown) throw new Error('sin base'); st.cfg[f.key] = u.value; st.cfgWrites.push([f.key, u.value]); } };
    // AppSession con índice único de `id` (como el real): un `create` repetido tira 11000.
    const AppSession = {
      updateOne: async (f, u) => { const hit = st.sessions.find((x) => (f.id ? x.id === f.id : (x.userId === f.userId && x.lastPingAt >= f.lastPingAt.$gte))); st.sessUpdates.push([f, u, !!hit]); if (hit) { hit.lastPingAt = u.$set.lastPingAt; hit.pings += u.$inc.pings; } return { matchedCount: hit ? 1 : 0 }; },
      create: async (d) => { if (o.raceCreate) await new Promise((r0) => setTimeout(r0, 5)); if (st.sessions.some((x) => x.id === d.id)) { const e = new Error('E11000 duplicate key'); e.code = 11000; throw e; } st.sessions.push(Object.assign({}, d)); return d; }
    };
    const Snap = { findOne: () => q(null), find: () => q([]), create: async (d) => { st.snaps.push(d); return d; }, updateOne: async () => ({ matchedCount: 0 }) };
    const totals = { registros: 1, primerasCargas: 1, cargas: 1, montoCargas: 1, netwin: 1, dias: 1 };
    S._resetCache();
    const svc = o.real ? S : Object.assign({}, S, { analyze: async (m, p) => { st.analyze++; st.lastAnalyze = p; return { from: '2026-11-01', to: '2026-11-30', granularity: 'day', campaign: null, totals, retention: {}, repeat: {}, growth: {}, informe: { veredicto: { nivel: 'ok' } } }; }, dailyRetained: async () => { st.daily++; return { dia: '2026-12-04', hoy: {}, lectura: {} }; } });
    const req0 = (id) => (/AppSession$/.test(id) ? (o.real ? Object.assign({}, o.real.AppSession, AppSession) : AppSession) : (/DatosIaSnapshot$/.test(id) ? Snap : svc));
    // express-rate-limit simulado: cuenta por clave (sin ventana: cada mundo es "un minuto").
    const rateLimit = (cfg) => { const hits = new Map(); const mw = (req, res, next) => { const k = cfg.keyGenerator ? cfg.keyGenerator(req) : 'ip:' + (req.ip || 'x'); const n = (hits.get(k) || 0) + 1; hits.set(k, n); if (n > cfg.max) return cfg.handler(req, res); next(); }; mw._cfg = cfg; return mw; };
    const _queryFail = (res, e, tag) => { st.fails.push([tag, e && e.message]); if (e && e.code === 50) return res.status(503).json({ error: 'tardó', code: 'QUERY_TIMEOUT' }); return res.status(500).json({ error: 'Error del servidor' }); };
    const R = o.real || {};
    const bcrypt = { hash: async (p) => '$2fake$' + p, compare: async (p, h) => h === '$2fake$' + p };
    const names = ['app', 'require', 'featureFlags', '_isGeneralAdminReq', 'authMiddleware', 'adminMiddleware', 'Transaction', 'User', 'RefundClaim', 'DailyRouletteSpin', 'Message', 'BankMovement', 'PendingPayout', 'Config',
      'getRefundTiers', 'getHgcashAppBonusConfig', 'HGCASH_APP_BONUS_20_UNTIL', 'getGeneralDepositBonusConfig', 'getRoulettePrizesConfig', 'crypto', 'bcrypt', 'logger', 'uuidv4', 'fetch', 'rateLimit', '_queryFail'];
    let n = 0;
    // eslint-disable-next-line no-new-func
    const api = new Function(...names, SRC + '\nreturn { _diaPromoConfig, _diaSpendByDay, _diaYmd, _diaStr, _diaGet, _diaSet };')(
      app, req0, { isOn: async (k) => o[k] === true }, (req) => req.user.role === 'admin', 'AUTH', 'ADMIN',
      R.Transaction || { findOne: () => q(null), distinct: () => ({ maxTimeMS: async () => ['a', 'b'] }) }, Object.assign({}, R.User || {}, { updateOne: async (f, u) => { st.userUpdates.push([f, u]); return { matchedCount: 1 }; } }), R.RefundClaim || {}, R.DailyRouletteSpin || {}, R.Message || {}, R.BankMovement || {}, R.PendingPayout || {}, Config,
      async () => (o.tiers || { bronce: { daily: 5, weekly: 3, monthly: 2 }, plata: { daily: 8, weekly: 4, monthly: 2 }, oro: { daily: 10, weekly: 6, monthly: 4 } }),
      async () => (o.hb || { firstEnabled: true, firstPct: 100, firstCapARS: 5000, firstExcessPct: 20, allEnabled: true, allPct: 20 }), o.until || new Date(Date.now() + 86400000),
      async () => (o.general || { active: false }), async () => (o.roulette || { prizes: [{ kind: 'money', value: 500, weight: 1 }, { kind: 'bonus_pct', value: 10, weight: 2 }, { kind: 'none', weight: 1 }] }),
      nodeCrypto, bcrypt, quiet, () => 'id-' + (++n), async () => { st.fetches++; throw new Error('sin red'); }, rateLimit, _queryFail);
    const mkReq = (r) => { const headers = (r && r.headers) || {}; return Object.assign({ user: { role: o.role, username: 'jefe', userId: (r && r.uid) || 'a1' }, query: {}, params: {}, body: {}, get: (h) => headers[h.toLowerCase()] }, r || {}); };
    const gate = async (r) => { const res = mkRes(); let passed = false; await uses['/api/admin/datos-ia'][2](mkReq(r), res, () => { passed = true; }); return { res, passed }; };
    // una ruta de /api/admin/datos-ia/* pasa SIEMPRE por la compuerta del app.use
    const call = async (key, r) => { const h = routes[key]; const req = mkReq(r); if (key.includes('/api/admin/datos-ia/')) { const g = await gate(r); if (!g.passed) return g.res; const res = mkRes(); await h[0](req, res); return res; } const res = mkRes();
      if (key === 'POST /api/activity/ping') { // la cadena REAL de la ruta, en orden: apagado → límite por IP → login → límite por usuario → ruta
        for (let i = 0; i < h.length; i++) { const mwI = h[i]; if (mwI === 'AUTH') { st.authCalls++; if (r && r.anon) { res.status(401).json({ error: 'sin login' }); return res; } continue; } if (i === h.length - 1) { await mwI(req, res); return res; } let nx = false; await mwI(req, res, () => { nx = true; }); if (!nx) return res; }
      }
      await h[h.length - 1](req, res); return res; };
    return { routes, uses, st, api, call, gate, o };
  }

  let w = world();
  const diaRoutes = Object.keys(w.routes).filter((k) => k.includes('/api/admin/datos-ia/'));
  t('server: la compuerta de /api/admin/datos-ia lleva login + panel antes que nada', w.uses['/api/admin/datos-ia'] && w.uses['/api/admin/datos-ia'][0] === 'AUTH' && w.uses['/api/admin/datos-ia'][1] === 'ADMIN' && w.uses['/api/admin/datos-ia'].length === 3);
  t('server: 17 rutas bajo la compuerta, sin middlewares propios que la salteen', diaRoutes.length === 17 && diaRoutes.every((k) => w.routes[k].length === 1));
  t('server: la ruta de la clave y el medidor llevan su propio login', w.routes['GET /api/admin/datos-ia-pin'][0] === 'AUTH' && w.routes['GET /api/admin/datos-ia-pin'][1] === 'ADMIN' && w.routes['POST /api/admin/datos-ia-pin'][0] === 'AUTH' && w.routes['POST /api/admin/datos-ia-pin'][1] === 'ADMIN' && w.routes['POST /api/activity/ping'].indexOf('AUTH') === 2 && w.routes['POST /api/activity/ping'].length === 5);

  // ---- APAGADA (fábrica) ----
  let g = await w.gate();
  t('APAGADA: compuerta 404 FEATURE_OFF sin leer la base', g.passed === false && g.res.code === 404 && g.res.body.code === 'FEATURE_OFF' && w.st.dbReads === 0);
  let r = await w.call('GET /api/admin/datos-ia/analysis'); let r2 = await w.call('GET /api/admin/datos-ia/usdt', { query: { fetch: '1' } });
  t('APAGADA: análisis y cotización no corren (ni consultas ni salida a internet)', r.code === 404 && r2.code === 404 && w.st.analyze === 0 && w.st.fetches === 0);
  r = await w.call('GET /api/admin/datos-ia-pin'); r2 = await w.call('POST /api/admin/datos-ia-pin', { body: { pin: 'abcd' } });
  t('APAGADA: la clave figura sin activar y no se puede cargar', r.body.enabled === false && r.body.featureOn === false && r2.code === 404 && w.st.cfgWrites.length === 0 && w.st.dbReads === 0);
  w.o.role = 'user'; r = await w.call('POST /api/activity/ping', { body: { installed: true, device: { id: 'abcdefgh1234', model: 'X' } } });
  t('APAGADAS las dos: el medidor responde off ANTES del login y NO toca la base', r.code === 200 && r.body.ok === false && r.body.off === true && w.st.userUpdates.length === 0 && w.st.sessions.length === 0 && w.st.dbReads === 0 && w.st.authCalls === 0);

  // ---- PRENDIDA: permisos ----
  for (const role of ['depositor', 'withdrawer', 'comunidad']) {
    w = world({ datosIa: true, role }); g = await w.gate(); r = await w.call('POST /api/admin/datos-ia-pin', { body: { pin: 'abcd' } });
    t('PRENDIDA, rol ' + role + ': 403 en la sección y en la clave', g.passed === false && g.res.code === 403 && r.code === 403 && w.st.cfgWrites.length === 0);
  }
  w = world({ datosIa: true }); g = await w.gate();
  t('PRENDIDA, admin general, sin clave cargada: pasa', g.passed === true);

  // ---- clave ----
  r = await w.call('POST /api/admin/datos-ia-pin', { body: { pin: 'abc' } }); r2 = await w.call('POST /api/admin/datos-ia-pin', { body: { pin: 'con espacio' } });
  t('clave: menos de 4 caracteres o con espacios = 400', r.code === 400 && r2.code === 400 && w.st.cfgWrites.length === 0);
  r = await w.call('POST /api/admin/datos-ia-pin', { body: { pin: 'secreta1' } });
  t('clave: se guarda SOLO la huella (bcrypt), nunca el texto', r.code === 200 && r.body.enabled === true && w.st.cfg.datosiapin === '$2fake$secreta1' && w.st.cfgWrites.length === 1 && w.st.cfgWrites[0][0] === 'datosiapin');
  g = await w.gate();
  t('con clave y sin mandarla: 423 PIN_REQUIRED', g.passed === false && g.res.code === 423 && g.res.body.code === 'PIN_REQUIRED');
  g = await w.gate({ headers: { 'x-datos-pin': 'secreta1' } });
  t('con la clave correcta: pasa', g.passed === true);
  r = await w.call('POST /api/admin/datos-ia-pin', { body: { pin: 'otra1234' } }); r2 = await w.call('POST /api/admin/datos-ia-pin', { body: { pin: '', current: 'mala' } });
  t('cambiar o quitar la clave sin la ACTUAL (o con una mala): 423 y no se toca', r.code === 423 && r2.code === 423 && w.st.cfg.datosiapin === '$2fake$secreta1');
  r = await w.call('POST /api/admin/datos-ia-pin', { body: { pin: 'otra1234', current: 'secreta1' } });
  g = await w.gate({ headers: { 'x-datos-pin': 'secreta1' } }); const g2 = await w.gate({ headers: { 'x-datos-pin': 'otra1234' } });
  t('cambio con la actual: la vieja deja de servir al instante y la nueva entra', r.code === 200 && g.passed === false && g.res.code === 423 && g2.passed === true);
  r = await w.call('POST /api/admin/datos-ia-pin', { body: { pin: '', current: 'otra1234' } }); g = await w.gate();
  t('quitar la clave con la actual: la sección vuelve a abrir sin clave', r.code === 200 && r.body.enabled === false && w.st.cfg.datosiapin === '' && g.passed === true);
  w = world({ datosIa: true, cfg: { datosiapin: '$2fake$secreta1' } });
  for (let i = 0; i < 6; i++) g = await w.gate({ headers: { 'x-datos-pin': 'mala' + i } });
  t('6 claves malas: la sexta todavía contesta 423', g.res.code === 423);
  g = await w.gate({ headers: { 'x-datos-pin': 'secreta1' } }); r = await w.call('POST /api/admin/datos-ia-pin', { body: { pin: '', current: 'secreta1' } });
  t('…y después queda bloqueado 15 min aunque mande la correcta (429), también para cambiarla', g.passed === false && g.res.code === 429 && g.res.body.code === 'PIN_LOCKED' && r.code === 429);
  g = await w.gate({ uid: 'otroAdmin', headers: { 'x-datos-pin': 'secreta1' } });
  t('el bloqueo es por usuario del panel: otro admin general entra', g.passed === true);
  w = world({ datosIa: true, cfg: { datosiapin: '$2fake$secreta1' } }); g = await w.gate();
  t('pedir sin clave no cuenta como intento fallido', await (async () => { for (let i = 0; i < 10; i++) await w.gate(); return (await w.gate({ headers: { 'x-datos-pin': 'secreta1' } })).passed === true; })());
  w = world({ datosIa: true, dbDown: true }); g = await w.gate(); r = await w.call('GET /api/admin/datos-ia-pin');
  t('con la base caída la compuerta da ERROR (500), nunca "sin clave"', g.passed === false && g.res.code === 500 && r.code === 500);

  // ---- rutas con la llave prendida ----
  w = world({ datosIa: true });
  r = await w.call('GET /api/admin/datos-ia/analysis', { query: { from: '2026-11-01', to: '2026-11-30' } });
  t('análisis: corre, guarda una foto en el historial y pasa los bonos vigentes', r.code === 200 && r.body.success === true && w.st.analyze === 1 && w.st.snaps.length === 1 && w.st.snaps[0].kind === 'analysis' && w.st.lastAnalyze.promoConfig.firstDepositBonusPct === 100);
  r = await w.call('GET /api/admin/datos-ia/analysis', { query: { from: '2026-11-30', to: '2026-11-01' } }); r2 = await w.call('GET /api/admin/datos-ia/analysis', { query: { from: '2024-01-01', to: '2026-11-01' } });
  let r3 = await w.call('GET /api/admin/datos-ia/analysis', { query: { from: { $gt: '' }, to: 'x' } });
  t('análisis: fechas al revés, más de 400 días o que no son texto = 400 sin consultar', r.code === 400 && r2.code === 400 && r3.code === 400 && w.st.analyze === 1);
  r = await w.call('GET /api/admin/datos-ia/usdt');
  t('cotización sin fetch=1: no sale a internet', r.code === 200 && r.body.rate === 0 && w.st.fetches === 0);
  r = await w.call('GET /api/admin/datos-ia/usdt', { query: { fetch: '1' } });
  t('cotización con fetch=1 y sin red: contesta igual, con el error, y no guarda nada', r.code === 200 && w.st.fetches === 1 && !!r.body.fetchError && !('usdtrate' in w.st.cfg));
  r = await w.call('POST /api/admin/datos-ia/usdt', { body: { rate: 1500 } }); r2 = await w.call('POST /api/admin/datos-ia/usdt', { body: { rate: -3 } });
  t('cotización a mano: se guarda (clave en minúsculas); una inválida = 400', r.code === 200 && w.st.cfg.usdtrate.rate === 1500 && /manual \(jefe\)/.test(w.st.cfg.usdtrate.source) && r2.code === 400);
  r = await w.call('POST /api/admin/datos-ia/spend', { body: { from: '2026-11-01', to: '2026-11-10', amount: 100000, campaign: 'pub1', note: 'x' } });
  r2 = await w.call('POST /api/admin/datos-ia/spend', { body: { from: '2026-11-10', to: '2026-11-01', amount: 5 } }); r3 = await w.call('POST /api/admin/datos-ia/spend', { body: { from: { $gt: '' }, to: '2026-13-45', amount: 5 } });
  t('gasto: se guarda validado; fechas al revés / inválidas = 400', r.code === 200 && w.st.cfg.adspend.length === 1 && w.st.cfg.adspend[0].campaign === 'PUB1' && w.st.cfg.adspend[0].amount === 100000 && r2.code === 400 && r3.code === 400);
  let sb = await w.api._diaSpendByDay(new Date('2026-11-05T12:00:00Z'), new Date('2026-11-06T12:00:00Z'), '');
  t('gasto: se reparte por día y solo cuenta lo que cae en el período', sb.total === 20000 && Object.keys(sb.byDay).length === 2);
  r = await w.call('POST /api/admin/datos-ia/compare', { body: { other: { label: 'x', from: '2026-11-01', to: '2026-11-02', firstDeposits: 9 } } });
  t('comparativa: no acepta números sueltos en el pedido (solo una entrada guardada)', r.code === 400 && w.st.analyze === 1);
  r = await w.call('POST /api/admin/datos-ia/other', { body: { label: '<b>otra</b>', from: '2026-11-01', to: '2026-11-07', firstDeposits: '12', usersEntered: 'abc' } });
  t('otra página: números validados (texto raro = null)', r.code === 200 && w.st.cfg.otherpagestats[0].firstDeposits === 12 && w.st.cfg.otherpagestats[0].usersEntered === null);
  r = await w.call('POST /api/admin/datos-ia/calibration', { body: { factor: 99 } });
  t('calibración manual: acotada entre 0,2 y 3', r.code === 200 && r.body.factor === 3 && w.st.cfg.projectioncalibration.factor === 3);
  r = await w.call('POST /api/admin/datos-ia/history/:id/note', { params: { id: 'nohay' }, body: { note: 'x' } }); r2 = await w.call('GET /api/admin/datos-ia/history/:id', { params: { id: 'nohay' } });
  t('historial: nota / detalle de algo que no existe = 404', r.code === 404 && r2.code === 404);
  w = world({ datosIa: true, cfg: { adspend: [{ id: 'e1', from: '2026-11-01', to: '2026-11-02', amount: 10 }] } }); w.o.dbDown = true;
  r = await w.call('POST /api/admin/datos-ia/spend', { body: { from: '2026-11-01', to: '2026-11-02', amount: 5 } });
  t('gasto con la base caída: ERROR y la lista buena no se pisa con una vacía', w.st.cfgWrites.length === 0 && w.st.cfg.adspend.length === 1 && r.code !== 200);

  // ---- bonos vigentes (solo lectura de configs) ----
  let pc = await world().api._diaPromoConfig();
  t('bonos vigentes: 1ª carga, por carga, tope, reembolsos (el % más alto) y ruleta ponderada', pc.firstDepositBonusPct === 100 && pc.autoLoadBonusPct === 20 && pc.capArs === 5000 && pc.restPct === 20 && pc.dailyRefundPct === 10 && pc.weeklyRefundPct === 6 && pc.monthlyRefundPct === 4 && pc.roulettePct === 5);
  pc = await world({ until: new Date(Date.now() - 1000) }).api._diaPromoConfig();
  t('bonos vigentes: el 20% por carga vencido no se cuenta', pc.autoLoadBonusPct === 0 && pc.firstDepositBonusPct === 100);
  pc = await world({ general: { active: true, pct: 50, capArs: 0, excessPct: 0 } }).api._diaPromoConfig();
  t('bono general activo (#224): "va el mayor, nunca se suman"', pc.autoLoadBonusPct === 50 && pc.firstDepositBonusPct === 100 && pc.generalBonusPct === 50);
  pc = await world({ general: { active: true, pct: 150, capArs: 9000, excessPct: 10 } }).api._diaPromoConfig();
  t('bono general mayor que el de 1ª carga: lo reemplaza con SU tope', pc.firstDepositBonusPct === 150 && pc.capArs === 9000 && pc.restPct === 10 && pc.autoLoadBonusPct === 150);
  { const wx = world(); const src = between(SRC, 'async function _diaPromoConfig()', '\n}\n'); t('bonos vigentes: una config ilegible deja ese dato en 0 (cada bloque en su try)', (src.match(/try \{/g) || []).length >= 4 && (src.match(/catch \(_\)/g) || []).length >= 4); void wx; }

  // ---- medidor ----
  w = world({ datosIa: true, role: 'admin' }); r = await w.call('POST /api/activity/ping', { body: { device: { id: 'abcdefgh1234' } } });
  t('medidor: un usuario del panel no se mide', r.body.off === true && w.st.userUpdates.length === 0 && w.st.sessions.length === 0);
  w = world({ datosIa: true, role: 'user' }); r = await w.call('POST /api/activity/ping', { anon: true, body: {} });
  t('medidor prendido y sin login: 401', r.code === 401 && w.st.userUpdates.length === 0);
  w = world({ datosIa: true, role: 'user' });
  r = await w.call('POST /api/activity/ping', { body: { installed: true, device: { id: 'abcdefgh-1234', model: 'SM-A12', os: 'android', w: 360, h: 800, dpr: 2.625, app: true } } });
  let uu = w.st.userUpdates[0] || [{}, [{}]]; let setU = (uu[1][0] || {}).$set || {};
  t('medidor (datosIa): UNA sola escritura en el usuario, con el teléfono como dato ($literal) y el ID del celular (últimos 6, sin repetir)', r.body.ok === true && w.st.userUpdates.length === 1 && Array.isArray(uu[1]) && setU.lastDevice.$literal.model === 'SM-A12' && setU.lastDevice.$literal.dpr === 2.63 && setU.lastDevice.$literal.w === 360 &&
    JSON.stringify(setU.deviceIds.$cond[2].$slice[1]) === '-6' && setU.deviceIds.$cond[0].$in[0] === 'abcdefgh-1234' && uu[0].id === 'a1' && uu[0].$or.some((c) => c.deviceIds && c.deviceIds.$ne === 'abcdefgh-1234'));
  t('medidor (datosIa): abre UNA sesión con id por tramo de 3 min', w.st.sessions.length === 1 && w.st.sessions[0].userId === 'a1' && /^s-a1-\d+$/.test(w.st.sessions[0].id) && w.st.sessions[0].installed === true && /^\d{4}-\d{2}-\d{2}$/.test(w.st.sessions[0].dateKey));
  r = await w.call('POST /api/activity/ping', { body: {} });
  t('medidor: otro aviso dentro de los 3 min alarga la MISMA sesión', w.st.sessions.length === 1 && w.st.sessions[0].pings === 2);
  w.st.sessions[0].lastPingAt = new Date(Date.now() - 4 * 60000); w.st.sessions[0].id = 's-a1-vieja'; r = await w.call('POST /api/activity/ping', { body: {} });
  t('medidor: una pausa de más de 3 min abre otra sesión', w.st.sessions.length === 2);
  r = await w.call('POST /api/activity/ping', { body: {} }); const r5 = await w.call('POST /api/activity/ping', { body: {} });
  t('medidor: 4 avisos por minuto por USUARIO; el quinto = 429 sin tocar la base', r.code === 200 && r5.code === 429 && r5.body.limited === true && w.st.sessions.reduce((a, x) => a + x.pings, 0) === 4);
  r = await w.call('POST /api/activity/ping', { uid: 'otro', body: {} });
  t('medidor: el límite es por usuario (otro cliente de la misma IP sigue pasando)', r.code === 200 && r.body.ok === true);
  { const lim = w.routes['POST /api/activity/ping']; t('medidor: límite propio por IP holgado + por usuario 4/min, y fuera del límite general', lim[1]._cfg.max >= 300 && !lim[1]._cfg.keyGenerator && lim[3]._cfg.max === 4 && lim[3]._cfg.keyGenerator({ user: { userId: 'x' } }) === 'ping:x' && /skip: \(req\) => req\.method === 'POST' && String\(req\.originalUrl \|\| ''\)\.split\('\?'\)\[0\] === '\/api\/activity\/ping'/.test(between(srv, 'const generalLimiter = rateLimit({', '});'))); }
  // dos avisos SIMULTÁNEOS que abren sesión: el segundo choca con el índice único y solo suma
  w = world({ datosIa: true, role: 'user', raceCreate: true });
  await Promise.all([w.call('POST /api/activity/ping', { body: {} }), w.call('POST /api/activity/ping', { body: {} }), w.call('POST /api/activity/ping', { body: {} })]);
  t('medidor: 3 avisos simultáneos = UNA sesión con 3 pings (no se duplica)', w.st.sessions.length === 1 && w.st.sessions[0].pings === 3);
  w = world({ datosIa: true, role: 'user' });
  r = await w.call('POST /api/activity/ping', { body: { device: { id: { $gt: '' }, model: { $ne: 1 }, os: ['x'], w: '1e999', h: {}, dpr: 'x' } } });
  setU = ((w.st.userUpdates[0] || [{}, [{}]])[1][0] || {}).$set || {};
  t('medidor: datos del teléfono que no son texto / número válido no entran a la base (ni objetos ni Infinity)', r.body.ok === true && w.st.userUpdates.length === 1 && setU.lastDevice.$literal.id === null && setU.lastDevice.$literal.model === '' && setU.lastDevice.$literal.os === '' && setU.lastDevice.$literal.w === 0 && setU.lastDevice.$literal.h === 0 && setU.lastDevice.$literal.dpr === 0 && !('deviceIds' in setU));
  r = await w.call('POST /api/activity/ping', { body: { device: { id: 'corto', model: '$password' } } });
  setU = ((w.st.userUpdates[1] || [{}, [{}]])[1][0] || {}).$set || {};
  t('medidor: un ID con formato raro no se guarda, y un modelo que empieza con "$" viaja como texto', !('deviceIds' in setU) && setU.lastDevice.$literal.model === '$password');
  w = world({ fraudRadar: true, role: 'user' }); r = await w.call('POST /api/activity/ping', { body: { device: { id: 'abcdefgh1234' } } });
  t('medidor con SOLO Alertas de estafa: guarda el celular pero NO arma sesiones', r.body.ok === true && w.st.userUpdates.length === 1 && w.st.sessions.length === 0);

  // ============ 3b) NÚMEROS REALES: el servicio REAL + la ruta REAL sobre una base en memoria (sin dobles de analyze) ============
  // Las fechas se mandan como las manda el PANEL ('YYYY-MM-DD'). Cuentas a mano en los comentarios.
  {
    const log = [];
    const at = (key, hhmm) => new Date(key + 'T' + hhmm + ':00.000-03:00'); // hora ARGENTINA
    const D = '2026-11-10', PREV = '2026-11-09', NEXT = '2026-11-11';
    let n = 0;
    const tx = (u, type, amount, when, extra) => Object.assign({ id: 'tx' + (++n), userId: 'u-' + u, username: u, type, amount, status: 'completed', timestamp: when, metadata: null }, extra || {});
    const noUid = (u, type, amount, when, extra) => { const x = tx(u, type, amount, when, extra); x.userId = null; return x; };
    const TX = [
      tx('nico', 'deposit', 10000, at(D, '23:30')),                       // 23:30 ART del día D (en UTC ya es D+1): ES del día D
      tx('nico', 'deposit', 5000, at(NEXT, '10:00')),
      tx('nico', 'withdrawal', 4000, at(NEXT, '11:00'), { metadata: { source: 'self_service', payoutId: 'pp-nico' } }),   // rechazado…
      tx('nico', 'deposit', 4000, at(NEXT, '11:30'), { metadata: { source: 'payout_refund', refundKind: 'chips', payoutId: 'pp-nico' } }), // …y devuelto
      tx('olga', 'deposit', 20000, at('2026-11-01', '12:00')),             // cliente de antes
      tx('olga', 'deposit', 7000, at(D, '00:10')),                        // 00:10 ART del día D: ES del día D
      tx('olga', 'deposit', 600, at(PREV, '23:59')),                      // 23:59 del día anterior: NO es del día D
      tx('olga', 'withdrawal', 3000, at(D, '15:00'), { metadata: { source: 'self_service', payoutId: 'pp-olga' } }),
      noUid('olga', 'refund', 1500, at(D, '16:00')),                      // reembolso: se guarda SIN userId
      noUid('olga', 'bonus', 500, at(D, '16:10')),                        // botón Bonus: SIN userId
      tx('olga', 'fire_reward', 300, at(D, '16:20')),
      tx('olga', 'deposit', 999, at(D, '12:00'), { status: 'failed' }),
      tx('olga', 'deposit', 1000, at(D, '12:00'), { metadata: { source: 'install_bonus' } }),
      tx('gina', 'deposit', 10000, at(D, '09:00')),
      noUid('gina', 'refund', 9000, at(D, '10:00'))
    ];
    const users = ['nico', 'olga', 'gina'].map((u) => ({ id: 'u-' + u, username: u, role: 'user', createdAt: at('2026-10-01', '12:00'), acquisitionCampaign: u === 'nico' ? null : 'PUB1' }));
    const spins = [{ id: 's1', userId: 'u-olga', username: 'olga', status: 'credited', prizeARS: 2000, spunAt: at(D, '18:00') }, { id: 's2', userId: 'u-gina', username: 'gina', status: 'credit_failed', prizeARS: 5000, spunAt: at(D, '18:00') }];
    const mk = () => ({ Transaction: MM.collection('transactions', TX, log), User: MM.collection('users', users, log), RefundClaim: MM.collection('refundclaims', [], log), DailyRouletteSpin: MM.collection('spins', spins, log), Message: MM.collection('messages', [], log), AppSession: MM.collection('appsessions', [], log), BankMovement: {}, PendingPayout: {} });
    let wr = world({ datosIa: true, real: mk() });
    // --- A1: UN día, pedido como lo manda el panel
    r = await wr.call('GET /api/admin/datos-ia/analysis', { query: { from: D, to: D, granularity: 'day', nosave: '1' } });
    let T = (r.body && r.body.totals) || {};
    t('A1 análisis de UN día (YYYY-MM-DD): responde ESE día, no el anterior', r.code === 200 && r.body.from === D && r.body.to === D && T.dias === 1 && r.body.rows.length === 1 && r.body.rows[0].bucket === D);
    // cargas del día D: nico 10.000 (23:30) + olga 7.000 (00:10) + gina 10.000 = 27.000 en 3 cargas (fuera: 600 de las 23:59 de ayer, fallida, regalo de instalación, las de mañana)
    t('A1 cargas del día = 3 por $27.000 (bordes 23:30 y 00:10 adentro; 23:59 de ayer afuera)', T.cargas === 3 && T.montoCargas === 27000 && T.cargadores === 3);
    t('A1 retiros del día = 1 por $3.000 · netwin 24.000', T.retiros === 1 && T.montoRetiros === 3000 && T.netwin === 24000);
    // primeras cargas del día: nico y gina (olga ya cargaba)
    t('A1 primeras cargas del día = 2 (nico y gina)', T.primerasCargas === 2);
    // regalos del día: reembolsos 1.500 + 9.000 (sin userId) + bono 500 (sin userId) + fueguito 300 + ruleta 2.000 = 13.300
    t('A2 regalos del día = $13.300 (incluye los guardados SIN userId y la ruleta acreditada, no la fallida)', T.promosTotal === 13300 && T.promos.refund.amt === 10500 && T.promos.bonus.amt === 500 && T.promos.roulette.amt === 2000 && T.premiosRuleta === 2000);
    t('A2 regalos de NUEVOS = 9.000 (gina, por nombre) · de recurrentes = 4.300', T.promosNuevos === 9000 && T.promosRecurrentes === 4300);
    // --- A1: rango de dos días + día siguiente (retiro devuelto)
    r = await wr.call('GET /api/admin/datos-ia/analysis', { query: { from: PREV, to: D, granularity: 'day', nosave: '1' } });
    t('A1 rango de dos días: from/to exactos y 27.600', r.body.from === PREV && r.body.to === D && r.body.totals.montoCargas === 27600 && r.body.rows.map((x) => x.bucket).join() === PREV + ',' + D && r.body.rows[0].montoCargas === 600 && r.body.rows[1].montoCargas === 27000);
    r = await wr.call('GET /api/admin/datos-ia/analysis', { query: { from: NEXT, to: NEXT, nosave: '1' } }); T = r.body.totals;
    t('M1 día siguiente: el retiro de $4.000 se DEVOLVIÓ ⇒ retiros 0, cargas 5.000 (la devolución no es carga), netwin 5.000', r.body.from === NEXT && T.cargas === 1 && T.montoCargas === 5000 && T.retiros === 0 && T.montoRetiros === 0 && T.netwin === 5000 && T.primerasCargas === 0);
    r = await wr.call('GET /api/admin/datos-ia/analysis', { query: { from: D, to: NEXT, nosave: '1' } });
    t('M1 el retiro NO devuelto del mismo rango sigue contando (solo se excluye ESE payoutId)', r.body.totals.retiros === 1 && r.body.totals.montoRetiros === 3000);
    // --- una fecha con hora explícita sigue funcionando igual
    r = await wr.call('GET /api/admin/datos-ia/analysis', { query: { from: D + 'T23:50:00-03:00', to: D + 'T23:50:00-03:00', nosave: '1' } });
    t('A1 fecha con hora argentina explícita (23:50): mismo día y mismos montos', r.body.from === D && r.body.totals.montoCargas === 27000);
    // --- A2 con campaña (alcance PUB1 = olga y gina): regalos sin userId entran por nombre
    r = await wr.call('GET /api/admin/datos-ia/analysis', { query: { from: D, to: D, campaign: 'pub1', nosave: '1' } }); T = r.body.totals;
    t('A2 análisis por campaña: cargas 17.000 (olga + gina) y regalos 13.300 (los sin userId entran por nombre)', T.montoCargas === 17000 && T.promosTotal === 13300 && T.promos.refund.amt === 10500);
    // --- cierre diario
    r = await wr.call('GET /api/admin/datos-ia/daily', { query: { day: D, nosave: '1' } });
    t('A1 cierre diario day=D: responde ESE día', r.code === 200 && r.body.dia === D && r.body.hoy.dia === D);
    // retenidos del día: olga (7.000 − 3.000 = 4.000 de venta; regalos 1.500 + 500 + 300 + 2.000 = 4.300). Nuevos: nico y gina (20.000; regalos 9.000)
    t('cierre del día: 1 retenido (venta 4.000, regalos 4.300) y 2 nuevos (20.000, regalos 9.000)', r.body.hoy.retenidos === 1 && r.body.hoy.nuevos === 2 && r.body.hoy.ventaRetenidos === 4000 && r.body.hoy.regalosRetenidos === 4300 && r.body.hoy.depositosNuevos === 20000 && r.body.hoy.regalosNuevos === 9000);
    // historia de olga hasta D: cargó 20.000 + 600 + 7.000 = 27.600; retiró 3.000; regalos de toda la vida 4.300
    t('A2 "lo que costó antes": olga cargó 27.600, retiró 3.000 y recibió 4.300 en regalos de toda la vida (con los sin userId)', r.body.historico.clientes === 1 && r.body.historico.depositos === 27600 && r.body.historico.retiros === 3000 && r.body.historico.regalos === 4300 && r.body.historico.neto === 20300);
    r = await wr.call('GET /api/admin/datos-ia/daily', { query: { day: NEXT, nosave: '1' } });
    t('M1 cierre del día siguiente: nico retenido con retiro devuelto ⇒ retiros 0, venta 5.000', r.body.dia === NEXT && r.body.hoy.retenidos === 1 && r.body.hoy.retirosRetenidos === 0 && r.body.hoy.ventaRetenidos === 5000 && r.body.historico.retiros === 0 && r.body.historico.depositos === 15000);
    r = await wr.call('GET /api/admin/datos-ia/daily', { query: { nosave: '1' } });
    t('cierre sin fecha = AYER en Argentina', r.body.dia === S.dateKeyART(new Date(Date.now() - 86400000)));
    // --- comparativa y panorama: sus fechas también
    wr.st.cfg.otherpagestats = [{ id: 'o1', label: 'Otra', from: D, to: D, firstDeposits: 5, usersEntered: 10, deposits: 9, depositsSum: 1000 }];
    r = await wr.call('POST /api/admin/datos-ia/compare', { body: { otherId: 'o1' } });
    t('A1 comparativa (fechas de la entrada guardada): compara ESE día', r.code === 200 && r.body.ours.from === D && r.body.ours.to === D && r.body.ours.totals.montoCargas === 27000);
    r = await wr.call('POST /api/admin/datos-ia/compare', { body: { otherId: 'o1', day: NEXT } });
    t('A1 comparativa de un día elegido: ese día', r.body.ours.from === NEXT && r.body.day === NEXT);
    wr.st.cfg.adspendtotal = { amount: 90000, since: D };
    r = await wr.call('GET /api/admin/datos-ia/projection', { query: { spend: '100000', days: '30', nosave: '1' } });
    t('A1 panorama "desde el inicio" con fecha guardada: la base arranca ESE día (no el anterior)', r.code === 200 && r.body.base.from === D && r.body.base.totals.montoCargas >= 32000);
    // --- helper
    t('A1 helper único: YYYY-MM-DD = mediodía argentino; con hora se respeta; basura = inválida', S.parseDay('2026-12-02').toISOString() === '2026-12-02T15:00:00.000Z' && S.dateKeyART('2026-12-02') === '2026-12-02' && S.dateKeyART(S.parseDay('2026-12-02')) === '2026-12-02' && S.dateKeyART(new Date('2026-12-02T02:30:00Z')) === '2026-12-01' && isNaN(S.parseDay('')) && isNaN(S.parseDay({ $gt: '' })) && isNaN(S.parseDay('2026-13-45')));
    t('A1 server: ninguna fecha de afuera pasa por `new Date(...)` directo en el bloque', !/new Date\((_diaStr\(|q\.|b\.|day \|\||st\.since|req\.)/.test(SRC) && (SRC.match(/_diaDay\(/g) || []).length === 5);
    // --- M2: todas las consultas con tope de tiempo
    const noCap = log.filter((x) => x.maxTimeMS !== S.MAX_MS);
    t('M2 las ' + log.length + ' consultas de Datos IA llevan tope de tiempo (60 s)', log.length > 60 && noCap.length === 0 && S.MAX_MS === 60000);
    // --- M2: un solo cálculo a la vez y la moneda no recalcula
    wr = world({ datosIa: true, real: mk() }); log.length = 0;
    const [x1, x2] = await Promise.all([wr.call('GET /api/admin/datos-ia/analysis', { query: { from: D, to: D, nosave: '1' } }), wr.call('GET /api/admin/datos-ia/analysis', { query: { from: D, to: D, nosave: '1' } })]);
    const one = log.length;
    t('M2 dos pedidos iguales a la vez comparten UN cálculo', x1.code === 200 && x2.code === 200 && one > 0 && x1.body.totals.montoCargas === 27000 && x2.body.totals.montoCargas === 27000 && log.filter((x) => x.coll === 'transactions' && x.kind === 'distinct').length === 1);
    r = await wr.call('GET /api/admin/datos-ia/analysis', { query: { from: D, to: D, nosave: '1', cur: 'usd', usdRate: '1000' } });
    t('M2 cambiar la moneda NO vuelve a consultar la base: mismos números, textos en USDT', log.length === one && r.body.moneda.cur === 'usd' && r.body.totals.montoCargas === 27000 && /US\$ 27/.test(JSON.stringify(r.body.informe)) && !/US\$/.test(JSON.stringify(x1.body.informe)));
    const dq = log.length; await wr.call('GET /api/admin/datos-ia/daily', { query: { day: D, nosave: '1' } }); const dq1 = log.length; r = await wr.call('GET /api/admin/datos-ia/daily', { query: { day: D, nosave: '1', cur: 'usd', usdRate: '1000' } });
    t('M2 cierre diario: la segunda vez (y en otra moneda) sale de la memoria', dq1 > dq && log.length === dq1 && /US\$/.test(r.body.lectura.join(' ')));
    // --- M2: una consulta que pasa el tope ⇒ aviso claro (503), no 500 crudo
    const slow = mk(); slow.Transaction.aggregate = () => { const e = new Error('operation exceeded time limit'); e.code = 50; const q = { option: () => q, maxTimeMS: () => q, allowDiskUse: () => q, then: (a, b) => Promise.reject(e).then(a, b) }; return q; };
    wr = world({ datosIa: true, real: slow });
    r = await wr.call('GET /api/admin/datos-ia/analysis', { query: { from: D, to: D } }); r2 = await wr.call('GET /api/admin/datos-ia/daily', { query: { day: D } });
    t('M2 consulta cortada por tiempo: 503 QUERY_TIMEOUT en análisis y cierre, y no queda guardada como buena', r.code === 503 && r.body.code === 'QUERY_TIMEOUT' && r2.code === 503 && wr.st.snaps.length === 0);
    r = await wr.call('GET /api/admin/datos-ia/analysis', { query: { from: D, to: D } });
    t('M2 después de un corte se puede volver a pedir (no queda la promesa fallida en memoria)', r.code === 503 && wr.st.fails.length === 3);
    const QF = between(srv, 'function _queryFail(res, e, tag) {', '\n}');
    t('server: _queryFail real contesta 503 QUERY_TIMEOUT al código 50 de Mongo y 500 al resto', /_isMaxTime\(e\)/.test(QF) && /status\(503\)/.test(QF) && /QUERY_TIMEOUT/.test(QF) && /status\(500\)/.test(QF) && /e\.code === 50/.test(between(srv, 'function _isMaxTime(e) {', '}')) && (SRC.match(/_queryFail\(res, e, /g) || []).length === 6);
  }

  // ---- /api/config/access ----
  const ACC = between(srv, "app.get('/api/config/access'", '\n});');
  t('/api/config/access: publica `activity` = datosIa O fraudRadar y nace en false', /features: \{ sorteos: false, activity: false, stories: false \}/.test(ACC) && /isOn\('datosIa'\)/.test(ACC) && /isOn\('fraudRadar'\)/.test(ACC));

  // ============ A3: los índices TTL se crean (el campo NO lleva además `index: true`) ============
  { const ms = read('src/models/AppSession.js'), md = read('src/models/DatosIaSnapshot.js');
    t('A3 AppSession: `startedAt` sin index:true y con su TTL de 180 días', !/startedAt: \{[^}]*index: true/.test(ms) && /schema\.index\(\{ startedAt: 1 \}, \{ expireAfterSeconds: 180 \* 24 \* 3600 \}\)/.test(ms));
    t('A3 DatosIaSnapshot: `createdAt` sin index:true y con su TTL de 2 años', !/createdAt: \{[^}]*index: true/.test(md) && /schema\.index\(\{ createdAt: 1 \}, \{ expireAfterSeconds: 730 \* 24 \* 3600 \}\)/.test(md)); }

  // ============ 4) PWA: activity.js real con un navegador simulado ============
  const ACT = read('public/js/activity.js');
  function pwa(opt) {
    const o = Object.assign({ access: null, token: 'tok', hidden: false, reply: { ok: true } }, opt || {});
    const calls = []; const timers = []; const ls = {}; const listeners = {};
    const window = { VIP: { auth: { getAccessConfig: () => o.access }, state: { currentToken: o.token }, config: { API_URL: '' } }, matchMedia: () => ({ matches: true }), devicePixelRatio: 2, crypto: { randomUUID: () => 'uuid-1234-5678' } };
    const document = { hidden: o.hidden, addEventListener: (e, fn) => { listeners[e] = fn; } };
    const env = { window, document, navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-A125M) AppleWebKit', maxTouchPoints: 5 }, screen: { width: 360, height: 800 },
      localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); } }, crypto: window.crypto,
      fetch: (url, init) => { calls.push({ url, init }); return Promise.resolve({ json: async () => o.reply }); },
      setInterval: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearInterval: () => { timers.length = 0; }, setTimeout: (fn) => { fn(); return 0; } };
    // eslint-disable-next-line no-new-func
    new Function(...Object.keys(env), ACT)(...Object.values(env));
    return { calls, timers, ls, listeners, window, document, o };
  }
  let p = pwa({ access: null }); p.listeners.DOMContentLoaded(); p.window.VIP.activity.ping(true); p.listeners.visibilitychange();
  t('PWA: sin respuesta de /api/config/access no manda NADA', p.calls.length === 0 && !('vip_device_id' in p.ls));
  p = pwa({ access: { features: { sorteos: true, activity: false } } }); p.listeners.DOMContentLoaded(); p.window.VIP.activity.ping(true);
  t('PWA: con activity:false (fábrica) no manda nada ni genera el ID del celular', p.calls.length === 0 && !('vip_device_id' in p.ls));
  p = pwa({ access: { features: { activity: 'true' } } }); p.window.VIP.activity.ping(true);
  t('PWA: solo vale activity === true (no un texto)', p.calls.length === 0);
  p = pwa({ access: { features: { activity: true } }, token: null }); p.window.VIP.activity.ping(true);
  t('PWA: sin sesión iniciada no manda nada', p.calls.length === 0);
  p = pwa({ access: { features: { activity: true } }, hidden: true }); p.window.VIP.activity.ping(true);
  t('PWA: con la app en segundo plano no manda nada', p.calls.length === 0);
  p = pwa({ access: { features: { activity: true } } }); p.listeners.DOMContentLoaded();
  const body = p.calls[0] ? JSON.parse(p.calls[0].init.body) : {};
  t('PWA: prendida, manda UN aviso con el celular y su ID propio', p.calls.length === 1 && p.calls[0].url === '/api/activity/ping' && p.calls[0].init.headers.Authorization === 'Bearer tok' && body.installed === true && body.device.os === 'android' && body.device.model === 'SM-A125M' && body.device.id === 'uuid-1234-5678' && p.ls.vip_device_id === 'uuid-1234-5678' && p.timers.length === 1 && p.timers[0].ms === 60000);
  p.window.VIP.activity.ping(false); p.timers[0].fn();
  t('PWA: no manda más de un aviso cada 50 s', p.calls.length === 1);
  p = pwa({ access: { features: { activity: true } }, reply: { ok: false, off: true } }); p.listeners.DOMContentLoaded(); await new Promise((r0) => setImmediate(r0)); await new Promise((r0) => setImmediate(r0)); p.window.VIP.activity.ping(true);
  t('PWA: si el server contesta off, deja de avisar en esa sesión', p.calls.length === 1 && p.timers.length === 0);
  const idx = read('public/index.html'), sw = read('public/firebase-messaging-sw.js');
  const vs = [...new Set((idx.match(/\?v=(\d+)/g) || []))];
  t('PWA: activity.js cargado una vez, todos los ?v iguales y = CACHE_VERSION del SW', (idx.match(/\/js\/activity\.js\?v=/g) || []).length === 1 && vs.length === 1 && new RegExp("CACHE_VERSION = 'v" + vs[0].slice(3) + "'").test(sw));
  t('PWA: index.html no ganó ningún script en línea para esto', !/vip_device_id|__vipDevice/.test(idx));

  // ============ 5) panel ============
  const adm = read('public/adminprivado2026/admin.js'), html = read('public/adminprivado2026/index.html'), css = read('public/adminprivado2026/admin.css');
  t('panel: ítem del menú oculto de fábrica, con llave y solo admin general', /data-section="datosIa" data-feature="datosIa" data-admin-only="1" style="display:none"/.test(html));
  t('panel: la clave viaja solo a /api/admin/datos-ia/ y sale de sessionStorage', /if \(\/\^\\\/api\\\/admin\\\/datos-ia\\\/\/\.test\(String\(url\)\)\) \{ try \{ const pin = sessionStorage\.getItem\('datos_pin'\)/.test(adm));
  t('panel: la sección abre recién si pasa la clave (si no, vuelve a Comandos)', /if \(section === 'datosIa'\) \{ datosIaGate\('Datos IA'\)\.then\(function \(ok\) \{ if \(ok\) diaInit\(\); else switchSection\('commands'\); \}\); \}/.test(adm));
  t('panel: tarjeta de la clave oculta de fábrica, con campo de clave actual', /id="datosPinHeader"/.test(html) && /id="datosPinForm" style="display:none;"/.test(html) && /id="dpCur"/.test(html) && /JSON\.stringify\(\{ pin, current \}\)/.test(adm));
  t('panel: _diaKpi tiene UNA sola definición (la comparten Sorteos y Datos IA)', (adm.match(/^function _diaKpi\(/gm) || []).length === 1 && /function _diaKpi\(label, val, sub, delta\)/.test(adm));
  const DIA = between(adm, '// #233 🧠 DATOS IA (réplica del #116', '// ====== #232 🚨 ALERTAS DE ESTAFA');
  const onclicks = (DIA.match(/onclick="[^"]*"/g) || []);
  t('panel: bloque Datos IA encontrado; sus onclick armados solo llevan ids escapados', DIA.length > 20000 && onclicks.length > 0 && onclicks.filter((x) => /\+/.test(x)).every((x) => /^onclick="dia[A-Za-z]+\(\\'' \+ escapeHtml\((e|h)\.id\) \+ '\\'\)"$/.test(x)) && (DIA.match(/onclick="dia[A-Za-z]+\(\\'' \+ escapeHtml\((e|h)\.id\) \+ '\\'\)"/g) || []).length >= 3 && !/onclick="[a-zA-Z]+\(\\'' \+ (?!escapeHtml\()/.test(DIA));
  t('panel: fechas del bloque en hora argentina', /const _DIA_TZ = \{ timeZone: 'America\/Argentina\/Buenos_Aires'/.test(DIA) && !/toLocaleString\('es-AR', \{ day/.test(DIA));
  const ids = (html.match(/id="[^"]+"/g) || []); const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  t('panel: sin ids repetidos en el HTML', dup.length === 0);
  const secHtml = between(html, '<section id="datosIaSection"', '<section id="datosSection"');
  const need = [...new Set((DIA.match(/getElementById\('([A-Za-z0-9_-]+)'\)/g) || []).map((x) => x.slice(16, -2)))].filter((id) => !html.includes('id="' + id + '"'));
  // `diaHistReport` lo arma el propio bloque; `prBaseDaysL` tampoco existe en el origen (está protegido con `if (l)`).
  t('panel: todo id que busca el bloque existe en el HTML (salvo los 2 conocidos)', secHtml.length > 5000 && need.sort().join() === 'diaHistReport,prBaseDaysL' && DIA.includes('<div id="diaHistReport"') && /getElementById\('prBaseDaysL'\); if \(l\)/.test(DIA));
  const hs = [...new Set((secHtml.match(/on(?:click|change)="([a-zA-Z_$][\w$]*)\(/g) || []).map((x) => x.replace(/^on(?:click|change)="/, '').slice(0, -1)))];
  t('panel: todos los handlers de la sección están en window', hs.length > 10 && hs.every((f) => new RegExp('window\\.' + f + '\\s*=').test(adm)));
  t('panel: estilos de Datos IA bajo .dia (no pisan los de Sorteos)', /\.dia \{ --p-bg/.test(css) && /\.srt-adm \.dia-kpi/.test(css));
  t('panel: al abrir Datos IA se calcula UNA cosa (el panorama); llenar las fechas ya no dispara un análisis', /if \(!_diaInited\) \{\n\s*diaPreset\(30, 'day'\);[^\n]*\n\s*_diaInited = true;/.test(adm) && /if \(_diaProjBusy === qs && auto\) return;/.test(adm));
  const asw = read('public/admin-sw.js');
  t('panel: versión del SW del panel subida', (Number((/CACHE_VERSION = 'v(\d+)'/.exec(asw) || [])[1]) >= 110));

  console.log(bad ? `❌ DATOS IA: ${bad} con error (${ok} OK)` : `DATOS IA + medidor (#233) OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('❌', e); process.exit(1); });
