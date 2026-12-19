/**
 * #231 (réplica del #115 de VIPCARGASANTINOagostonuevo) — registro SÓLO CON INVITACIÓN + llave `legacyNotifs`.
 * Regla que se prueba primero: DESPLEGAR NO CAMBIA NADA (registro abierto y notificaciones automáticas prendidas de fábrica).
 *
 * Test en frío (sin DB ni red): recorta de server.js / notificationRoutes.js los bloques reales y los EJECUTA con dobles;
 * carga public/js/auth.js con un DOM mínimo para la parte de la app.
 * Uso: node scripts/test-registration-mode.js
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };
const srv = read('server.js');
const between = (a, b, from) => { const i = srv.indexOf(a, from || 0); if (i < 0) return ''; const j = srv.indexOf(b, i + a.length); return j > i ? srv.slice(i, j) : ''; };
const cutFn = (text, head) => { const i = text.indexOf(head); if (i < 0) return ''; const j = text.indexOf('\n}\n', i); return j > i ? text.slice(i, j + 3) : ''; };
const cutRoute = (head) => { const i = srv.indexOf(head); if (i < 0) return ''; const j = srv.indexOf('\n});\n', i); return j > i ? srv.slice(i, j + 5) : ''; };
function run(src, deps, exportsList) {
  const names = Object.keys(deps);
  // eslint-disable-next-line no-new-func
  return new Function(...names, src + '\nreturn { ' + (exportsList || []).join(', ') + ' };')(...names.map((n) => deps[n]));
}
const mkRes = () => ({ code: 200, body: null, headers: {}, set(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
const quietLogger = { info() {}, warn() {}, error() {}, debug() {} };

(async () => {
  // ===================================================================================================================
  // 1) featureFlags: `legacyNotifs` nace PRENDIDO; `sorteos` sigue naciendo apagado
  // ===================================================================================================================
  const cfgPath = require.resolve(path.join(root, 'src', 'models', 'Config.js'));
  const db = {}; let down = false;
  require.cache[cfgPath] = { id: cfgPath, filename: cfgPath, loaded: true, exports: { get: async (k, d) => { if (down) throw new Error('sin base'); return k in db ? db[k] : d; }, set: async (k, v) => { db[k] = JSON.parse(JSON.stringify(v)); } } };
  const F = require(path.join(root, 'src', 'services', 'featureFlags'));
  t('flags: legacyNotifs existe y nace PRENDIDO', F.DEFAULTS.legacyNotifs === true && typeof F.LABELS.legacyNotifs === 'string' && F.LABELS.legacyNotifs.length > 20);
  t('flags: sorteos sigue naciendo APAGADO', F.DEFAULTS.sorteos === false);
  t('flags: solo las llaves de funciones que existen en esta app, y legacyNotifs es la ÚNICA que nace prendida (#232/#233 sumaron fraudRadar y datosIa, apagadas)', JSON.stringify(Object.keys(F.DEFAULTS)) === JSON.stringify(['sorteos', 'legacyNotifs', 'fraudRadar', 'datosIa', 'accessLinkStaff', 'stories', 'notifCenter', 'autopilot', 'dniCbu', 'pepepay', 'sharedLedger', 'knownSender', 'supportBot', 'receiptAsk']) && Object.keys(F.DEFAULTS).filter((k) => F.DEFAULTS[k] === true).join() === 'legacyNotifs');
  t('flags: base sin nada guardado ⇒ legacyNotifs prendido (desplegar no cambia nada)', (await F.isOn('legacyNotifs')) === true && (await F.isOn('sorteos')) === false);
  db.features = { sorteos: true }; F.invalidate();
  t('flags: base con lo guardado ANTES de este cambio ({sorteos:true}) ⇒ legacyNotifs prendido y sorteos como estaba', (await F.isOn('legacyNotifs')) === true && (await F.isOn('sorteos')) === true);
  let r = await F.set({ legacyNotifs: false }, 'admin');
  t('flags: apagar legacyNotifs se guarda y no toca sorteos', JSON.stringify(r.changed) === '["legacyNotifs"]' && db.features.legacyNotifs === false && db.features.sorteos === true && (await F.isOn('legacyNotifs')) === false);
  r = await F.set({ sorteos: false }, 'admin');
  t('flags: tocar sorteos no vuelve a prender legacyNotifs', db.features.legacyNotifs === false && db.features.sorteos === false);
  F.invalidate(); down = true;
  t('flags: sin base ⇒ valores de fábrica (legacyNotifs prendido como antes de existir la llave, sorteos apagado)', (await F.isOn('legacyNotifs')) === true && (await F.isOn('sorteos')) === false);
  let threw = false; try { await F.set({ legacyNotifs: true }, 'admin'); } catch (_) { threw = true; }
  t('flags: guardar sin base tira y no pisa nada', threw && db.features.legacyNotifs === false);
  down = false; F.invalidate();

  // ===================================================================================================================
  // 2) Motores del sistema de siempre: corren con la llave prendida, no hacen nada con la llave apagada
  // ===================================================================================================================
  for (const [fnName, spyDeps] of [
    ['_runNotifRulesEvaluator', (calls) => ({ notificationRulesService: { evaluateAllRules: async () => { calls.n++; return { firedCount: 0, suggestedCount: 0 }; } }, _notifRulesModels: {}, _notifRulesSendFn: () => {} })],
    ['_runEncuestaTick', (calls) => ({ mergeEncuestaConfig: (x) => x || {}, getConfig: async () => ({}), encuestaService: { tick: async () => { calls.n++; return { fired: 0 }; } }, User: {}, EncuestaFire: {}, PromoBonus: {}, sendNotificationToAllUsers: () => {} })]
  ]) {
    const src = cutFn(srv, 'async function ' + fnName + '() {');
    t(fnName + ': se encontró en server.js', src.length > 100);
    for (const on of [true, false]) {
      const calls = { n: 0 };
      const deps = Object.assign({ featureFlags: { isOn: async (k) => (k === 'legacyNotifs' ? on : false) }, logger: quietLogger }, spyDeps(calls));
      const mod = run(src, deps, [fnName]);
      await mod[fnName]();
      t(fnName + (on ? ': con la llave PRENDIDA corre (como siempre)' : ': con la llave APAGADA no hace nada'), calls.n === (on ? 1 : 0));
    }
  }
  {
    const nr = read('src/routes/notificationRoutes.js');
    const src = cutFn(nr, 'async function _runDueSchedules() {');
    t('_runDueSchedules: se encontró en notificationRoutes.js', src.length > 100);
    for (const on of [true, false]) {
      let finds = 0;
      const deps = {
        require: (m) => { if (/featureFlags$/.test(m)) return { isOn: async (k) => (k === 'legacyNotifs' ? on : false) }; throw new Error('require inesperado: ' + m); },
        _argParts: () => ({ hhmm: '10:00', ymd: '2026-12-05', dow: 6 }),
        ScheduledNotif: { find: () => { finds++; return { lean: async () => [] }; }, updateOne: async () => ({}) },
        NOTIF_TEMPLATE_DEFAULTS: {}, _runStrategyLaunch: async () => ({ success: true }), console: { log() {}, error() {} }
      };
      const mod = run(src, deps, ['_runDueSchedules']);
      await mod._runDueSchedules();
      t('_runDueSchedules' + (on ? ': con la llave PRENDIDA mira las programaciones (como siempre)' : ': con la llave APAGADA ni las mira'), finds === (on ? 1 : 0));
    }
  }

  // ===================================================================================================================
  // 3) Modo de registro: bloque real de server.js
  // ===================================================================================================================
  const BLOCK = between('// ===== #231 REGISTRO POR INVITACIÓN', '// ===== fin #231 REGISTRO POR INVITACIÓN =====');
  t('server: bloque #231 REGISTRO POR INVITACIÓN presente', BLOCK.length > 1500);
  function world() {
    const w = {
      cfg: {}, dbDown: false, reads: 0, saveFails: false, cmd: undefined, userExists: [], campExists: [],
      users: new Set(['VIP3X7']), camps: { PAUTA1: true, VIEJA: false }, routes: {}
    };
    const app = { get: (p, ...h) => { w.routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { w.routes['POST ' + p] = h[h.length - 1]; } };
    const deps = {
      app, authMiddleware: () => {}, adminMiddleware: () => {}, logger: quietLogger,
      Config: { findOne: (q) => ({ lean: async () => { w.reads++; if (w.dbDown) throw new Error('sin base'); return q.key in w.cfg ? { key: q.key, value: w.cfg[q.key] } : null; } }) },
      setConfig: async (k, v) => { if (w.saveFails) return false; w.cfg[k] = v; return true; },
      User: { exists: async (q) => { w.userExists.push(q); return (typeof q.referralCode === 'string' && w.users.has(q.referralCode)) ? { _id: 1 } : null; } },
      Campaign: { exists: async (q) => { w.campExists.push(q); return (typeof q.code === 'string' && w.camps[q.code] === true && q.isActive === true) ? { _id: 1 } : null; } },
      renderSystemCommand: async (name, fallback) => (w.cmd === undefined ? fallback : w.cmd),
      _isGeneralAdminReq: (req) => !!(req && req.user && req.user.role === 'admin')
    };
    w.api = run(BLOCK, deps, ['getRegistrationMode', '_inviteOnlyBlocks', '_registerInviteText', 'REGISTER_INVITE_DEFAULT']);
    return w;
  }

  // 3a) DE FÁBRICA: abierto
  let w = world();
  t('fábrica: sin nada guardado el modo es open', (await w.api.getRegistrationMode()) === 'open');
  t('fábrica: nadie queda frenado (sin códigos)', (await w.api._inviteOnlyBlocks(undefined, undefined)) === null && w.userExists.length === 0 && w.campExists.length === 0);
  w.cfg.registrationMode = 'cualquier-cosa';
  t('valor raro guardado ⇒ open', (await w.api.getRegistrationMode(true)) === 'open');

  // 3b) sólo con invitación
  w = world(); w.cfg.registrationMode = 'invite';
  t('invite: se lee invite', (await w.api.getRegistrationMode()) === 'invite');
  let b = await w.api._inviteOnlyBlocks(undefined, undefined);
  t('invite: sin invitación ⇒ frena con el aviso', typeof b === 'string' && b === w.api.REGISTER_INVITE_DEFAULT);
  t('invite: código de referido de un cliente real ⇒ pasa', (await w.api._inviteOnlyBlocks('vip3x7 ', null)) === null);
  t('invite: código de referido inexistente ⇒ frena', typeof (await w.api._inviteOnlyBlocks('NOEXISTE', null)) === 'string');
  t('invite: campaña activa ⇒ pasa', (await w.api._inviteOnlyBlocks(null, 'pauta1')) === null);
  t('invite: campaña inactiva ⇒ frena', typeof (await w.api._inviteOnlyBlocks(null, 'VIEJA')) === 'string');
  t('invite: campaña inexistente ⇒ frena', typeof (await w.api._inviteOnlyBlocks(null, 'NADA99')) === 'string');
  w.userExists = []; w.campExists = [];
  b = await w.api._inviteOnlyBlocks({ $ne: null }, { $ne: null });
  t('invite: un objeto en lugar del código (inyección) ⇒ frena sin consultar la base', typeof b === 'string' && w.userExists.length === 0 && w.campExists.length === 0);
  b = await w.api._inviteOnlyBlocks('<script>', 'a b');
  t('invite: códigos con formato inválido ⇒ frena sin consultar la base', typeof b === 'string' && w.userExists.length === 0 && w.campExists.length === 0);
  w.cmd = null;
  t('invite: aviso VACIADO en COMANDOS ⇒ igual frena, con el texto de fábrica', (await w.api._inviteOnlyBlocks(null, null)) === w.api.REGISTER_INVITE_DEFAULT);
  w.cmd = '   ';
  t('invite: aviso en blanco ⇒ texto de fábrica', (await w.api._registerInviteText()) === w.api.REGISTER_INVITE_DEFAULT);
  w.cmd = 'Solo invitados.';
  t('invite: aviso editado en COMANDOS ⇒ se usa ese', (await w.api._inviteOnlyBlocks(null, null)) === 'Solo invitados.');

  // 3c) cache y base caída
  w = world(); w.cfg.registrationMode = 'invite';
  await w.api.getRegistrationMode(); const reads1 = w.reads;
  await w.api.getRegistrationMode(); await w.api._inviteOnlyBlocks(null, null);
  t('cache: dentro de los 30 s no vuelve a leer la base', w.reads === reads1 && reads1 === 1);
  w.dbDown = true;
  t('base caída: se conserva el último modo leído (no se abre el registro)', (await w.api.getRegistrationMode(true)) === 'invite');
  w = world(); w.dbDown = true;
  t('base caída sin lectura previa: open (el valor de fábrica)', (await w.api.getRegistrationMode()) === 'open');
  w = world(); w.cfg.registrationMode = 'invite';
  const W = w; W.api2 = null;
  {
    // la base falla al validar la invitación ⇒ tira (la ruta responde error): ni pasa ni dice "sin invitación"
    const src = BLOCK;
    const deps = {
      app: { get() {}, post() {} }, authMiddleware() {}, adminMiddleware() {}, logger: quietLogger,
      Config: { findOne: () => ({ lean: async () => ({ value: 'invite' }) }) }, setConfig: async () => true,
      User: { exists: async () => { throw new Error('sin base'); } }, Campaign: { exists: async () => null },
      renderSystemCommand: async (n, f) => f, _isGeneralAdminReq: () => true
    };
    const api = run(src, deps, ['_inviteOnlyBlocks']);
    let th = false; try { await api._inviteOnlyBlocks('VIP3X7', null); } catch (_) { th = true; }
    t('invite: si la base falla al validar el código, tira (no deja pasar)', th);
  }

  // 3d) rutas del panel
  w = world();
  const GET = w.routes['GET /api/admin/registration-mode'], POST = w.routes['POST /api/admin/registration-mode'];
  t('panel: existen GET y POST /api/admin/registration-mode', typeof GET === 'function' && typeof POST === 'function');
  let res = mkRes(); await GET({ user: { role: 'admin', username: 'jefe' } }, res);
  t('panel GET (admin general): open y canEdit', res.body.mode === 'open' && res.body.canEdit === true);
  res = mkRes(); await GET({ user: { role: 'depositor', username: 'caja' } }, res);
  t('panel GET (otro rol): canEdit false', res.body.canEdit === false);
  res = mkRes(); await POST({ user: { role: 'depositor', username: 'caja' }, body: { mode: 'invite' } }, res);
  t('panel POST (otro rol): 403 y no guarda', res.code === 403 && !('registrationMode' in w.cfg));
  res = mkRes(); await POST({ user: { role: 'admin', username: 'jefe' }, body: { mode: 'cerrado' } }, res);
  t('panel POST modo inválido: 400 y no guarda', res.code === 400 && !('registrationMode' in w.cfg));
  res = mkRes(); await POST({ user: { role: 'admin', username: 'jefe' }, body: {} }, res);
  t('panel POST sin modo: 400 (no cae a ningún valor por descarte)', res.code === 400 && !('registrationMode' in w.cfg));
  w.saveFails = true; res = mkRes(); await POST({ user: { role: 'admin', username: 'jefe' }, body: { mode: 'invite' } }, res);
  t('panel POST con la base sin guardar: 500 y el modo sigue open', res.code === 500 && (await w.api.getRegistrationMode()) === 'open');
  w.saveFails = false; res = mkRes(); await POST({ user: { role: 'admin', username: 'jefe' }, body: { mode: 'invite' } }, res);
  t('panel POST invite: guarda y toma al instante en esta instancia', res.code === 200 && res.body.mode === 'invite' && w.cfg.registrationMode === 'invite' && (await w.api.getRegistrationMode()) === 'invite' && typeof (await w.api._inviteOnlyBlocks(null, null)) === 'string');
  res = mkRes(); await POST({ user: { role: 'admin', username: 'jefe' }, body: { mode: 'open' } }, res);
  t('panel POST open: vuelve a abierto al instante', res.code === 200 && w.cfg.registrationMode === 'open' && (await w.api._inviteOnlyBlocks(null, null)) === null);

  // ===================================================================================================================
  // 4) Las rutas del registro, ejecutadas con el bloque real
  // ===================================================================================================================
  const SRC_OTP = cutRoute("app.post('/api/auth/send-register-otp'");
  const SRC_REG = cutRoute("app.post('/api/auth/register', authLimiter");
  t('server: rutas send-register-otp y register encontradas', SRC_OTP.length > 500 && SRC_REG.length > 2000);
  async function sendOtp(wld, body) {
    const sent = [];
    let handler = null;
    run(SRC_OTP, {
      app: { post: (...a) => { handler = a[a.length - 1]; } }, sensitiveLimiter() {}, smsIpLimiter() {}, logger: quietLogger,
      validateInternationalPhone: (p) => /^\+\d{11,15}$/.test(p), findUserByUsernameCI: async () => null,
      User: { findOne: () => ({ lean: async () => null }) }, normalizePhoneKey: (p) => String(p).replace(/\D/g, '').slice(-10),
      generateAndSendOTP: async (p) => { sent.push(p); return { success: true }; }, metaCapi: { track() {} },
      _referralTeamFor: async () => null, _referralTeamUsername: (u) => u, plat: { isValidPartnerUsername: () => true }, _inviteOnlyBlocks: wld.api._inviteOnlyBlocks
    }, []);
    const rs = mkRes(); await handler({ body }, rs);
    return { res: rs, sent };
  }
  w = world();
  let o = await sendOtp(w, { phone: '+5491122334455', username: 'pepe' });
  t('send-register-otp ABIERTO (fábrica): manda el SMS sin pedir invitación (como siempre)', o.res.code === 200 && o.sent.length === 1 && o.res.body.success === true);
  w.cfg.registrationMode = 'invite'; await w.api.getRegistrationMode(true);
  o = await sendOtp(w, { phone: '+5491122334455', username: 'pepe' });
  t('send-register-otp INVITE sin invitación: 403 INVITE_ONLY y NO manda el SMS', o.res.code === 403 && o.res.body.code === 'INVITE_ONLY' && typeof o.res.body.error === 'string' && o.sent.length === 0);
  o = await sendOtp(w, { phone: '+5491122334455', username: 'pepe', referralCode: 'VIP3X7' });
  t('send-register-otp INVITE con referido real: manda el SMS', o.res.code === 200 && o.sent.length === 1);
  o = await sendOtp(w, { phone: '+5491122334455', username: 'pepe', campaignCode: 'PAUTA1' });
  t('send-register-otp INVITE con campaña activa: manda el SMS', o.res.code === 200 && o.sent.length === 1);
  o = await sendOtp(w, { phone: 'malo', referralCode: 'VIP3X7' });
  t('send-register-otp: el teléfono inválido se sigue rechazando igual', o.res.code === 400 && o.sent.length === 0);

  async function register(wld, body) {
    const otp = [];
    let handler = null;
    run(SRC_REG, {
      app: { post: (...a) => { handler = a[a.length - 1]; } }, authLimiter() {}, registerIpLimiter() {}, logger: quietLogger,
      validateUsername: (u) => /^[A-Za-z0-9._-]{3,30}$/.test(u),
      validateInternationalPhone: (p) => /^\+\d{11,15}$/.test(p),
      verifyOTP: async (p, c) => { otp.push({ p, c }); return { valid: false, error: 'Código incorrecto' }; },
      _referralTeamFor: async () => null, _referralTeamUsername: (u) => u, plat: { isValidPartnerUsername: () => true }, _inviteOnlyBlocks: wld.api._inviteOnlyBlocks
    }, []);
    const rs = mkRes(); await handler({ body }, rs);
    return { res: rs, otp };
  }
  w = world();
  let g = await register(w, { username: 'pepe', password: 'clave123' });
  t('register ABIERTO (fábrica): no frena por invitación y el SMS sigue siendo obligatorio (#166)', g.res.code === 400 && g.res.body.code === 'PHONE_REQUIRED');
  g = await register(w, { username: 'pepe', password: 'clave123', phone: '+5491122334455' });
  t('register ABIERTO: sin código SMS ⇒ OTP_REQUIRED (#166 intacto)', g.res.code === 400 && g.res.body.code === 'OTP_REQUIRED');
  w.cfg.registrationMode = 'invite'; await w.api.getRegistrationMode(true);
  g = await register(w, { username: 'pepe', password: 'clave123', phone: '+5491122334455', otpCode: '123456' });
  t('register INVITE sin invitación: 403 INVITE_ONLY y NO gasta el código SMS', g.res.code === 403 && g.res.body.code === 'INVITE_ONLY' && g.otp.length === 0);
  g = await register(w, { username: 'pepe', password: 'clave123', phone: '+5491122334455', otpCode: '123456', referralCode: 'VIP3X7' });
  t('register INVITE con referido real: sigue al SMS (que se verifica igual: #166 no se afloja)', g.res.code === 400 && g.otp.length === 1 && g.res.body.error === 'Código incorrecto');
  g = await register(w, { username: 'pepe', password: 'clave123', referralCode: 'VIP3X7' });
  t('register INVITE con referido pero sin celular: PHONE_REQUIRED (la invitación no reemplaza al SMS)', g.res.code === 400 && g.res.body.code === 'PHONE_REQUIRED');
  t('register-quick sigue cerrado (410)', /app\.post\('\/api\/auth\/register-quick'[\s\S]{0,700}res\.status\(410\)/.test(srv));

  // ===================================================================================================================
  // 5) /api/config/access y el aviso de cambios de llaves
  // ===================================================================================================================
  const SRC_FEAT = between('const _featureHooks = [];', '\n// ===== #232 ALERTAS DE ESTAFA'); // #232/#233: entre este bloque y Sorteos ahora están Alertas de estafa y Datos IA (sus tests: test-fraud-radar.js / test-datos-ia.js)
  t('server: bloque de interruptores + /api/config/access encontrado', SRC_FEAT.length > 800 && /app\.get\('\/api\/config\/access'/.test(SRC_FEAT));
  function featWorld(wld, flags) {
    const routes = {}; const state = Object.assign({ sorteos: false, legacyNotifs: true }, flags || {});
    const api = run(SRC_FEAT, {
      app: { get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { routes['POST ' + p] = h[h.length - 1]; } },
      authMiddleware() {}, adminMiddleware() {}, logger: quietLogger,
      _isGeneralAdminReq: (req) => !!(req && req.user && req.user.role === 'admin'),
      featureFlags: {
        DEFAULTS: { sorteos: false, legacyNotifs: true }, LABELS: {},
        getAll: async () => Object.assign({}, state), isOn: async (k) => state[k] === true,
        set: async (patch) => { const before = Object.assign({}, state); const changed = []; for (const k of Object.keys(state)) if (typeof patch[k] === 'boolean' && patch[k] !== state[k]) { state[k] = patch[k]; changed.push(k); } return { before, after: Object.assign({}, state), changed }; }
      },
      getRegistrationMode: wld.api.getRegistrationMode, _registerInviteText: wld.api._registerInviteText
    }, ['onFeaturesChanged']);
    return { routes, api, state };
  }
  w = world(); let fw = featWorld(w);
  res = mkRes(); await fw.routes['GET /api/config/access']({}, res);
  t('/api/config/access de fábrica: registro open, sin aviso, sorteos apagado, sin caché', res.body.registrationMode === 'open' && res.body.registerInviteText === null && res.body.features.sorteos === false && res.body.features.activity === false && res.headers['Cache-Control'] === 'no-store');
  t('/api/config/access no publica llaves internas (legacyNotifs)', !('legacyNotifs' in res.body.features));
  w.cfg.registrationMode = 'invite'; await w.api.getRegistrationMode(true);
  res = mkRes(); await fw.routes['GET /api/config/access']({}, res);
  t('/api/config/access con invite: modo + aviso', res.body.registrationMode === 'invite' && res.body.registerInviteText === w.api.REGISTER_INVITE_DEFAULT);

  const seen = [];
  fw.api.onFeaturesChanged(async () => { throw new Error('hook roto'); });
  fw.api.onFeaturesChanged(async (info, by) => { seen.push({ changed: info.changed.slice(), by, after: info.after.legacyNotifs }); });
  fw.api.onFeaturesChanged('no es función');
  res = mkRes(); await fw.routes['POST /api/admin/features']({ user: { role: 'admin', username: 'jefe' }, body: { features: { legacyNotifs: false } } }, res);
  t('llaves: al cambiar una se avisa a los hooks (y un hook roto no frena el guardado)', res.code === 200 && res.body.features.legacyNotifs === false && seen.length === 1 && seen[0].by === 'jefe' && seen[0].changed[0] === 'legacyNotifs' && seen[0].after === false);
  res = mkRes(); await fw.routes['POST /api/admin/features']({ user: { role: 'admin', username: 'jefe' }, body: { features: { legacyNotifs: false } } }, res);
  t('llaves: guardar sin cambios no avisa', res.code === 200 && seen.length === 1);
  res = mkRes(); await fw.routes['POST /api/admin/features']({ user: { role: 'withdrawer', username: 'pagos' }, body: { features: { legacyNotifs: true } } }, res);
  t('llaves: solo el admin general las cambia', res.code === 403 && fw.state.legacyNotifs === false && seen.length === 1);

  // ===================================================================================================================
  // 6) Texto: comando sembrado, orden de los filtros, panel
  // ===================================================================================================================
  t('server: /sys_register_invite sembrado con el texto de fábrica', /name: '\/sys_register_invite',[\s\S]{0,500}response: REGISTER_INVITE_DEFAULT/.test(srv));
  t('server: en register el filtro va ANTES de verificar el SMS', SRC_REG.indexOf('_inviteOnlyBlocks(referralCode, campaignCode)') > 0 && SRC_REG.indexOf('_inviteOnlyBlocks(referralCode, campaignCode)') < SRC_REG.indexOf('verifyOTP('));
  t('server: en send-register-otp el filtro va ANTES de mandar el SMS', SRC_OTP.indexOf('_inviteOnlyBlocks(') > 0 && SRC_OTP.indexOf('_inviteOnlyBlocks(') < SRC_OTP.indexOf('generateAndSendOTP('));
  const iAuth = srv.indexOf('const authMiddleware = '), iBlock = srv.indexOf('// ===== #231 REGISTRO POR INVITACIÓN');
  t('server: las rutas nuevas quedan DESPUÉS de authMiddleware (TDZ)', iAuth > 0 && iBlock > iAuth);
  const adminHtml = read('public/adminprivado2026/index.html'), adminJs = read('public/adminprivado2026/admin.js');
  t('panel: card "Registro de clientes" oculta de fábrica (la muestra el JS solo al admin general)', /id="registrationModeHeader"/.test(adminHtml) && /class="cbu-form" id="registrationModeForm" style="display:none;"/.test(adminHtml) && /id="regInviteChk"/.test(adminHtml) && /onclick="saveRegistrationMode\(\)"/.test(adminHtml));
  t('panel: handlers en window y carga al entrar a COMANDOS', /window\.saveRegistrationMode = saveRegistrationMode/.test(adminJs) && /\n    loadRegistrationMode\(\);/.test(adminJs));
  t('panel: una sola declaración de cada función', adminJs.split('async function loadRegistrationMode(').length === 2 && adminJs.split('async function saveRegistrationMode(').length === 2);

  // ===================================================================================================================
  // 7) PWA: auth.js con un DOM mínimo
  // ===================================================================================================================
  function El(id) {
    this.id = id; this.value = ''; this.checked = false; this.textContent = ''; this.innerHTML = ''; this.disabled = false;
    this.style = {}; this.attrs = {}; this._classes = new Set();
    const self = this;
    this.classList = { add: (c) => self._classes.add(c), remove: (c) => self._classes.delete(c), contains: (c) => self._classes.has(c), toggle: (c, on) => { if (on) self._classes.add(c); else self._classes.delete(c); } };
  }
  El.prototype.setAttribute = function (k, v) { this.attrs[k] = v; };
  El.prototype.removeAttribute = function (k) { delete this.attrs[k]; };
  El.prototype.hasAttribute = function (k) { return k in this.attrs; };
  El.prototype.addEventListener = function () {};
  El.prototype.focus = function () {};
  El.prototype.closest = function () { return null; };
  const authSrc = read('public/js/auth.js');
  async function loadPwa({ access, accessStatus = 200, ref = null, savedRef = null, campaign = null, search = '' } = {}) {
    const els = {}; const el = (id) => (els[id] = els[id] || new El(id));
    const body = new El('body');
    const document = { getElementById: (id) => el(id), querySelector: () => null, querySelectorAll: () => [], createElement: () => new El(''), addEventListener() {}, dispatchEvent() {}, body };
    const fetchCalls = []; const timers = []; const st = { next: null };
    const ctx = {
      document, console, Date, Math, Number, String, JSON, Object, Array, RegExp, Promise, Set, Map, URLSearchParams, encodeURIComponent, decodeURIComponent,
      CustomEvent: function () {},
      setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
      localStorage: { getItem: (k) => (k === 'vip_ref' && savedRef ? JSON.stringify(savedRef) : null), setItem() {}, removeItem() {} },
      location: { search, pathname: '/', href: 'http://x/', reload() {} }, history: { replaceState() {} }, navigator: { userAgent: 'test' },
      fetch: async (url, opts) => {
        const bodyJ = opts && opts.body ? JSON.parse(opts.body) : null;
        fetchCalls.push({ url, method: (opts && opts.method) || 'GET', body: bodyJ });
        if (/\/api\/config\/access$/.test(url)) return { ok: accessStatus === 200, status: accessStatus, json: async () => access };
        const rr = st.next ? st.next(url, bodyJ) : { status: 200, json: {} };
        return { ok: rr.status >= 200 && rr.status < 300, status: rr.status, json: async () => rr.json };
      }
    };
    ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
    if (ref) ctx._vipRefLocked = ref;
    ctx.VIP = {
      state: { currentToken: null, currentUser: null }, config: { API_URL: 'http://x' },
      ui: { showToast() {}, hideModal() {}, showModal() {} },
      campaign: campaign ? { getActive: () => campaign, getFbc: () => null, getFbp: () => null, getLandingUrl: () => null } : { getActive: () => null, getFbc: () => null, getFbp: () => null, getLandingUrl: () => null }
    };
    vm.createContext(ctx);
    vm.runInContext(authSrc, ctx, { filename: 'auth.js' });
    for (let i = 0; i < 4; i++) await new Promise((rs) => setImmediate(rs));
    return { ctx, el, body, fetchCalls, timers, st, A: ctx.VIP.auth };
  }
  const INV = { registrationMode: 'invite', registerInviteText: 'Solo con invitación.', features: { sorteos: false } };
  const OPEN = { registrationMode: 'open', registerInviteText: null, features: { sorteos: false } };

  let pw = await loadPwa({ access: OPEN });
  t('PWA: pide /api/config/access al arrancar', pw.fetchCalls.some((c) => /\/api\/config\/access$/.test(c.url)));
  t('PWA abierto (fábrica): "Registrarse" a la vista y sin aviso', !pw.body.classList.contains('reg-invite') && pw.el('lgInviteNote').style.display === 'none' && pw.el('lgInviteNote').textContent === '' && pw.A.getRegistrationMode() === 'open');
  pw = await loadPwa({ access: null, accessStatus: 500 });
  t('PWA: si /api/config/access falla, todo queda como siempre', !pw.body.classList.contains('reg-invite') && pw.A.getRegistrationMode() === 'open');
  pw = await loadPwa({ access: { features: { sorteos: true } } });
  t('PWA: respuesta de un server viejo (sin registrationMode) ⇒ abierto', !pw.body.classList.contains('reg-invite') && pw.A.getRegistrationMode() === 'open');

  pw = await loadPwa({ access: INV });
  t('PWA invite sin invitación: esconde "Registrarse" y muestra el aviso del panel', pw.body.classList.contains('reg-invite') && pw.el('lgInviteNote').style.display === '' && pw.el('lgInviteNote').textContent === 'Solo con invitación.' && pw.A.getRegistrationMode() === 'invite');
  pw = await loadPwa({ access: INV, ref: 'VIP3X7' });
  t('PWA invite con link de referido: el registro se ve', !pw.body.classList.contains('reg-invite') && pw.el('lgInviteNote').style.display === 'none');
  pw = await loadPwa({ access: INV, search: '?ref=VIP3X7' });
  t('PWA invite con ?ref= en la URL: el registro se ve', !pw.body.classList.contains('reg-invite'));
  pw = await loadPwa({ access: INV, savedRef: { code: 'VIP3X7', at: Date.now() - 86400000 } });
  t('PWA invite con link de referido guardado (menos de 30 días): el registro se ve', !pw.body.classList.contains('reg-invite'));
  pw = await loadPwa({ access: INV, savedRef: { code: 'VIP3X7', at: Date.now() - 40 * 86400000 } });
  t('PWA invite con link de referido vencido: se esconde', pw.body.classList.contains('reg-invite'));
  pw = await loadPwa({ access: INV, campaign: { code: 'PAUTA1', utm: {} } });
  t('PWA invite con atribución de publicidad: el registro se ve', !pw.body.classList.contains('reg-invite'));
  // la invitación aparece un instante después de cargar (app.js / campaign.js): el repaso la toma
  pw = await loadPwa({ access: INV });
  pw.ctx._vipRefLocked = 'VIP3X7';
  t('PWA invite: quedan repasos programados', pw.timers.length >= 1);
  pw.timers.forEach((x) => x.f());
  t('PWA invite: si la invitación aparece después, el repaso vuelve a mostrar el registro', !pw.body.classList.contains('reg-invite') && pw.el('lgInviteNote').style.display === 'none');

  // el pedido del SMS lleva la invitación
  async function fillAndSend(p) {
    p.el('registerUsername').value = 'pepe'; p.el('registerPassword').value = 'clave123'; p.el('registerPasswordConfirm').value = 'clave123';
    p.el('registerPhonePrefix').value = '+54'; p.el('registerPhone').value = '1122334455';
    await p.A.handleRegisterDirect();
    return p.fetchCalls.filter((c) => /send-register-otp$/.test(c.url));
  }
  pw = await loadPwa({ access: INV, ref: 'VIP3X7' });
  pw.st.next = () => ({ status: 200, json: { success: true, phone: '+54****4455' } });
  let so = await fillAndSend(pw);
  t('PWA: el pedido del SMS lleva el código de referido', so.length === 1 && so[0].body.referralCode === 'VIP3X7' && !('campaignCode' in so[0].body) && so[0].body.phone === '+541122334455' && so[0].body.username === 'pepe');
  pw = await loadPwa({ access: INV, campaign: { code: 'PAUTA1', utm: {} } });
  pw.st.next = () => ({ status: 200, json: { success: true } });
  so = await fillAndSend(pw);
  t('PWA: el pedido del SMS lleva la campaña de publicidad', so.length === 1 && so[0].body.campaignCode === 'PAUTA1' && !('referralCode' in so[0].body));
  pw = await loadPwa({ access: OPEN });
  pw.st.next = () => ({ status: 200, json: { success: true } });
  so = await fillAndSend(pw);
  t('PWA abierto sin invitación: el pedido del SMS sale igual que siempre', so.length === 1 && !('referralCode' in so[0].body) && !('campaignCode' in so[0].body) && pw.el('registerStep2').style.display === '');
  pw = await loadPwa({ access: INV });
  pw.st.next = () => ({ status: 403, json: { error: 'Solo con invitación.', code: 'INVITE_ONLY' } });
  so = await fillAndSend(pw);
  t('PWA: si el server frena por invitación, muestra el aviso y no pasa al paso del código', pw.el('registerError').textContent === 'Solo con invitación.' && pw.el('registerError').classList.contains('show') && pw.el('registerStep2').style.display !== '');

  const html = read('public/index.html'), sw = read('public/firebase-messaging-sw.js');
  t('index.html: aviso oculto de fábrica, envoltorio del botón y regla CSS', /<p id="lgInviteNote" style="display:none;/.test(html) && /<div id="registerBtnWrap"/.test(html) && /body\.reg-invite #registerBtnWrap, body\.reg-invite #adServiceRegisterBtn \{ display: none !important; \}/.test(html));
  t('index.html: "Registrarse" sigue dentro de su envoltorio (lo usa el welcome de publicistas)', /<div id="registerBtnWrap"[^>]*>\s*<span[^>]*>¿No tienes cuenta\?<\/span>\s*<button id="registerBtn"/.test(html));
  const vs = [...new Set((html.match(/\?v=\d+/g) || []))];
  const swv = (/const CACHE_VERSION = 'v(\d+)'/.exec(sw) || [])[1];
  t('versiones: todos los ?v de index.html iguales y = CACHE_VERSION del SW', vs.length === 1 && swv && vs[0] === '?v=' + swv);

  console.log(bad ? `\n${bad} FALLARON (${ok} OK)` : `REGISTRO POR INVITACIÓN + llave legacyNotifs (#231) OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('❌', e && e.stack || e); process.exit(1); });
