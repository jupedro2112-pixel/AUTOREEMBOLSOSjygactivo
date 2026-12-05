/**
 * M1 — el cambio de contraseña VOLUNTARIO exige SIEMPRE la contraseña actual (también con teléfono nuevo + SMS y también en la
 * "entrada temporal" `/api/auth/change-password/pending`), y la entrada temporal no toca un teléfono YA verificado.
 * Escenario que cierra: con un token robado alcanzaba para cambiar la clave (y el teléfono) y dejar afuera al dueño.
 * El cambio OBLIGATORIO (`mustChangePassword`) sigue igual: sin contraseña actual.
 *
 * Test en frío (sin DB ni red): (1) recorta de server.js las dos rutas y las EJECUTA con dobles de User / bcrypt / OTP;
 * (2) carga public/js/auth.js con un DOM mínimo y recorre el formulario, el paso del código y la entrada temporal.
 * Uso: node scripts/test-change-password-guard.js
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };

// =====================================================================================================================
// 1) SERVER: las rutas reales, ejecutadas con dobles
// =====================================================================================================================
const srv = read('server.js');
function cutRoute(startMarker) {
  const i0 = srv.indexOf(startMarker);
  if (i0 < 0) return '';
  const i1 = srv.indexOf('\n});\n', i0);
  return i1 > i0 ? srv.slice(i0, i1 + 5) : '';
}
const SRC_MAIN = cutRoute("app.post('/api/auth/change-password', authMiddleware");
const SRC_PEND = cutRoute("app.post('/api/auth/change-password/pending', authMiddleware");
t('server: se encontró la ruta /api/auth/change-password', SRC_MAIN.length > 500);
t('server: se encontró la ruta /api/auth/change-password/pending', SRC_PEND.length > 500);

const HASH = (plain) => 'H:' + plain;
function makeUser(over) {
  const u = Object.assign({
    id: 'u1', username: 'pepe', role: 'user', password: HASH('vieja123'), mustChangePassword: false,
    phone: null, phoneKey: null, phoneVerified: false, phoneVerificationPending: false, whatsapp: null,
    pendingAccessCode: null, tokenVersion: 3, smsConsent: false
  }, over || {});
  u._saves = 0;
  u.save = async function () { this._saves++; };
  return u;
}
function build(src, user, world) {
  let handler = null;
  const app = { post: (...args) => { handler = args[args.length - 1]; } };
  const User = {
    findOne: (q) => {
      const isOther = q && Object.prototype.hasOwnProperty.call(q, 'phoneKey');
      const p = Promise.resolve(isOther ? null : user);
      p.lean = async () => (isOther ? (world.otherUser || null) : user);
      return p;
    },
    findById: async () => null
  };
  const deps = {
    app, User,
    authMiddleware: () => {}, authLimiter: () => {},
    bcrypt: { compare: async (plain, hash) => { world.compares++; return hash === HASH(plain); } },
    crypto: require('crypto'),
    jwt: { sign: (payload) => 'tok:' + JSON.stringify(payload) },
    JWT_SECRET: 's',
    logger: { error: (m) => { world.errors.push(m); }, info() {}, warn() {}, debug() {} },
    validateInternationalPhone: (p) => /^\+\d{11,15}$/.test(p),
    normalizePhoneKey: (p) => String(p).replace(/\D/g, '').slice(-10),
    verifyOTP: async (phone, code) => { world.otpChecks.push({ phone, code }); return { valid: code === '123456' }; },
    syncPasswordToJugaygana: async (u, pw) => { world.synced.push(pw); }
  };
  const names = Object.keys(deps);
  // eslint-disable-next-line no-new-func
  new Function(...names, src)(...names.map((n) => deps[n]));
  return handler;
}
async function call(src, user, body) {
  const world = { compares: 0, otpChecks: [], synced: [], errors: [] };
  const handler = build(src, user, world);
  const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ body, user: { userId: user.id, username: user.username } }, res);
  return { res, world, user };
}

(async () => {
  // ---------- /pending ----------
  // 1) VOLUNTARIO sin contraseña actual (el caso del token robado)
  let r = await call(SRC_PEND, makeUser(), { newPassword: 'nueva123', phone: '+5491122334455' });
  t('/pending voluntario SIN contraseña actual: 401 BAD_CURRENT_PASSWORD', r.res.code === 401 && r.res.body.code === 'BAD_CURRENT_PASSWORD');
  t('/pending voluntario SIN contraseña actual: no cambia ni guarda nada', r.user._saves === 0 && r.user.password === HASH('vieja123') && r.user.phone === null && r.user.pendingAccessCode === null && r.world.synced.length === 0);

  r = await call(SRC_PEND, makeUser(), { newPassword: 'nueva123', phone: '+5491122334455', currentPassword: 'otra' });
  t('/pending voluntario con contraseña actual INCORRECTA: 401 y nada guardado', r.res.code === 401 && r.res.body.code === 'BAD_CURRENT_PASSWORD' && r.user._saves === 0 && r.user.password === HASH('vieja123'));

  // 2) VOLUNTARIO con la contraseña actual, sin teléfono verificado → modo temporal como siempre
  r = await call(SRC_PEND, makeUser(), { newPassword: 'nueva123', phone: '+5491122334455', currentPassword: 'vieja123' });
  t('/pending voluntario con contraseña actual: 200 en modo temporal', r.res.code === 200 && r.res.body.temporaryAccess === true && r.res.body.phoneVerificationPending === true && /^\d{6}$/.test(String(r.res.body.pendingAccessCode)));
  t('/pending voluntario con contraseña actual: guarda clave, teléfono NO verificado y código', r.user._saves === 1 && r.user.password === 'nueva123' && r.user.phone === '+5491122334455' && r.user.whatsapp === '+5491122334455' && r.user.phoneVerified === false && r.user.phoneVerificationPending === true && r.user.pendingAccessCode === r.res.body.pendingAccessCode && r.world.synced[0] === 'nueva123');
  t('/pending sin teléfono verificado: phoneKept false', r.res.body.phoneKept === false);

  // 3) OBLIGATORIO: igual que siempre, sin contraseña actual
  r = await call(SRC_PEND, makeUser({ mustChangePassword: true }), { newPassword: 'nueva123', phone: '+5491122334455' });
  t('/pending OBLIGATORIO sin contraseña actual: 200 en modo temporal (igual que antes)', r.res.code === 200 && r.res.body.temporaryAccess === true && /^\d{6}$/.test(String(r.res.body.pendingAccessCode)) && r.res.body.phoneVerificationPending === true);
  t('/pending OBLIGATORIO: levanta mustChangePassword, guarda el teléfono sin verificar y no compara claves', r.user.mustChangePassword === false && r.user.password === 'nueva123' && r.user.phone === '+5491122334455' && r.user.phoneVerified === false && r.user.phoneVerificationPending === true && r.user._saves === 1 && r.world.compares === 0);
  r = await call(SRC_PEND, makeUser({ mustChangePassword: true }), { newPassword: 'nueva123' });
  t('/pending OBLIGATORIO sin teléfono: 200, no inventa teléfono', r.res.code === 200 && r.user.phone === null && r.user.phoneVerificationPending === true);

  // 4) Teléfono YA verificado: no se toca
  const verified = { phone: '+5491100001111', phoneKey: '1100001111', phoneVerified: true, whatsapp: '+5491100001111' };
  r = await call(SRC_PEND, makeUser(verified), { newPassword: 'nueva123', phone: '+5491199998888', currentPassword: 'vieja123' });
  t('/pending con teléfono verificado: 200, phoneKept y SIN modo temporal ni código', r.res.code === 200 && r.res.body.phoneKept === true && r.res.body.temporaryAccess === false && r.res.body.pendingAccessCode === null && r.res.body.phoneVerificationPending === false);
  t('/pending con teléfono verificado: phone / phoneKey / phoneVerified / whatsapp intactos', r.user.phone === '+5491100001111' && r.user.phoneKey === '1100001111' && r.user.phoneVerified === true && r.user.whatsapp === '+5491100001111' && r.user.phoneVerificationPending === false && r.user.pendingAccessCode === null);
  t('/pending con teléfono verificado: la clave sí cambia', r.user.password === 'nueva123' && r.user._saves === 1 && r.res.body.phone === '+5491100001111' && r.res.body.phoneVerified === true);
  r = await call(SRC_PEND, makeUser(verified), { newPassword: 'nueva123', phone: '+5491199998888' });
  t('/pending con teléfono verificado y SIN contraseña actual: 401, nada cambia', r.res.code === 401 && r.user._saves === 0 && r.user.phoneVerified === true && r.user.phone === '+5491100001111');
  r = await call(SRC_PEND, makeUser(Object.assign({ mustChangePassword: true }, verified)), { newPassword: 'nueva123', phone: '+5491199998888' });
  t('/pending OBLIGATORIO con teléfono verificado: cambia la clave y NO le saca el teléfono', r.res.code === 200 && r.res.body.phoneKept === true && r.user.phoneVerified === true && r.user.phone === '+5491100001111' && r.user.phoneKey === '1100001111' && r.user.mustChangePassword === false);

  // 5) Validaciones y cierre de sesiones
  r = await call(SRC_PEND, makeUser(), { newPassword: '123', currentPassword: 'vieja123' });
  t('/pending clave corta: 400', r.res.code === 400 && r.user._saves === 0);
  r = await call(SRC_PEND, makeUser(), { newPassword: 'nueva123', phone: '12345', currentPassword: 'vieja123' });
  t('/pending teléfono inválido: 400', r.res.code === 400 && r.user._saves === 0);
  r = await call(SRC_PEND, makeUser(), { newPassword: 'nueva123', phone: '+5491122334455', currentPassword: 'vieja123', closeAllSessions: true });
  t('/pending cerrar sesiones: sube tokenVersion y devuelve token nuevo', r.res.code === 200 && r.user.tokenVersion === 4 && /"tokenVersion":4/.test(String(r.res.body.token)) && r.res.body.sessionsClosed === true);
  r = await call(SRC_PEND, makeUser(), { newPassword: 'nueva123', phone: '+5491122334455', currentPassword: 'vieja123' });
  t('/pending sin cerrar sesiones: token null', r.res.body.token === null && r.user.tokenVersion === 3);

  // ---------- /change-password ----------
  r = await call(SRC_MAIN, makeUser(), { newPassword: 'nueva123', phone: '+5491122334455', otpCode: '123456' });
  t('/change-password voluntario con teléfono nuevo + SMS pero SIN contraseña actual: 401', r.res.code === 401 && r.res.body.code === 'BAD_CURRENT_PASSWORD');
  t('/change-password ídem: no gasta el código SMS ni guarda nada', r.world.otpChecks.length === 0 && r.user._saves === 0 && r.user.password === HASH('vieja123') && r.user.phone === null);
  r = await call(SRC_MAIN, makeUser(verified), { newPassword: 'nueva123', phone: '+5491199998888', otpCode: '123456' });
  t('/change-password token robado + teléfono del atacante sobre cuenta verificada: 401, teléfono intacto', r.res.code === 401 && r.world.otpChecks.length === 0 && r.user.phone === '+5491100001111' && r.user.phoneKey === '1100001111' && r.user._saves === 0);

  r = await call(SRC_MAIN, makeUser(), { newPassword: 'nueva123', phone: '+5491122334455', otpCode: '123456', currentPassword: 'vieja123' });
  t('/change-password voluntario con teléfono nuevo + SMS + contraseña actual: 200 y teléfono verificado con su phoneKey', r.res.code === 200 && r.user.phoneVerified === true && r.user.phone === '+5491122334455' && r.user.phoneKey === '1122334455' && r.user.password === 'nueva123' && r.world.otpChecks.length === 1);
  r = await call(SRC_MAIN, makeUser(), { newPassword: 'nueva123', phone: '+5491122334455', otpCode: '000000', currentPassword: 'vieja123' });
  t('/change-password código SMS incorrecto: 400, nada guardado', r.res.code === 400 && r.user._saves === 0);

  r = await call(SRC_MAIN, makeUser(), { newPassword: 'nueva123', currentPassword: 'vieja123' });
  t('/change-password voluntario sin teléfono con contraseña actual: 200', r.res.code === 200 && r.user.password === 'nueva123' && r.user.phoneVerified === false);
  r = await call(SRC_MAIN, makeUser(), { newPassword: 'nueva123', currentPassword: 'mala' });
  t('/change-password voluntario sin teléfono con contraseña actual incorrecta: 401', r.res.code === 401 && r.user._saves === 0);
  r = await call(SRC_MAIN, makeUser(), { newPassword: 'nueva123' });
  t('/change-password voluntario sin nada: 401', r.res.code === 401 && r.user._saves === 0);

  r = await call(SRC_MAIN, makeUser({ mustChangePassword: true }), { newPassword: 'nueva123' });
  t('/change-password OBLIGATORIO sin teléfono ni contraseña actual: 200 (igual que antes)', r.res.code === 200 && r.user.mustChangePassword === false && r.user.password === 'nueva123' && r.world.compares === 0);
  r = await call(SRC_MAIN, makeUser({ mustChangePassword: true }), { newPassword: 'nueva123', phone: '+5491122334455', otpCode: '123456' });
  t('/change-password OBLIGATORIO con teléfono nuevo + SMS, sin contraseña actual: 200 (igual que antes)', r.res.code === 200 && r.user.phoneVerified === true && r.user.phoneKey === '1122334455' && r.world.compares === 0);
  r = await call(SRC_MAIN, makeUser({ mustChangePassword: true }), { newPassword: 'nueva123', phone: '+5491122334455' });
  t('/change-password OBLIGATORIO con teléfono nuevo SIN código: 400 (igual que antes)', r.res.code === 400 && r.user._saves === 0);

  // =====================================================================================================================
  // 2) PWA: auth.js con un DOM mínimo
  // =====================================================================================================================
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
  let els = {};
  const el = (id) => (els[id] = els[id] || new El(id));
  const document = { getElementById: (id) => el(id), querySelector: () => null, querySelectorAll: () => [], createElement: () => new El(''), addEventListener() {}, dispatchEvent() {}, body: new El('body') };

  let fetchCalls = [], toasts = [], hidden = [], timers = [], lsSet = {};
  let nextResponse = null;
  const ctx = {
    document, console, Date, Math, Number, String, JSON, Object, Array, RegExp, Promise, Set, Map, URLSearchParams, encodeURIComponent, decodeURIComponent,
    CustomEvent: function () {},
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
    localStorage: { getItem: () => null, setItem: (k, v) => { lsSet[k] = v; }, removeItem: (k) => { delete lsSet[k]; lsSet['__removed_' + k] = true; } },
    location: { search: '', pathname: '/', href: 'http://x/', reload() { lsSet.__reloaded = true; } }, history: { replaceState() {} }, navigator: { userAgent: 'test' },
    fetch: async (url, opts) => {
      const body = opts && opts.body ? JSON.parse(opts.body) : null;
      fetchCalls.push({ url, method: (opts && opts.method) || 'GET', body });
      const rr = nextResponse ? nextResponse(url, body) : { status: 200, json: {} };
      return { ok: rr.status >= 200 && rr.status < 300, status: rr.status, json: async () => rr.json, clone() { return this; }, headers: { get: () => null } };
    }
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  ctx.VIP = {
    state: { currentToken: 'tok-viejo', currentUser: null, passwordChangePending: false },
    config: { API_URL: 'http://x' },
    ui: { showToast: (m, type) => toasts.push({ m, type }), hideModal: (id) => hidden.push(id), showModal() {} }
  };
  vm.createContext(ctx);
  vm.runInContext(read('public/js/auth.js'), ctx, { filename: 'auth.js' });
  await new Promise((res) => setImmediate(res)); await new Promise((res) => setImmediate(res)); // pedidos del arranque del módulo
  const A = ctx.VIP.auth;

  function reset({ verified = false, pending = false, phone = '', newPw = 'clave123', current = '', closeAll = false } = {}) {
    els = {}; fetchCalls = []; toasts = []; hidden = []; timers = []; lsSet = {}; nextResponse = null;
    ctx.VIP.state.currentToken = 'tok-viejo';
    ctx.VIP.state.passwordChangePending = pending;
    ctx.VIP.state.currentUser = verified ? { id: 'u1', phone: '+5491111111111', phoneVerified: true } : { id: 'u1', phone: null, phoneVerified: false };
    el('changePasswordWhatsAppPrefix').value = '+54';
    A.prepareChangePasswordModal();
    el('newPasswordInput').value = newPw;
    el('confirmPasswordInput').value = newPw;
    el('changePasswordWhatsApp').value = phone;
    el('currentPasswordInput').value = current;
    el('closeAllSessions').checked = closeAll;
  }
  const posts = (suffix) => fetchCalls.filter((c) => c.url.endsWith(suffix));
  const errText = () => el('passwordError').textContent;
  const otpErrText = () => el('changePasswordOtpError').textContent;
  const submit = () => A.handleChangePassword({ preventDefault() {} });

  // a) voluntario + teléfono nuevo SIN contraseña actual → frena antes de pedir el SMS
  reset({ phone: '1122334455', current: '' });
  await submit();
  t('PWA voluntario con teléfono nuevo y sin contraseña actual: frena y no pide el SMS', errText() === 'Ingresá tu contraseña actual' && fetchCalls.length === 0);

  // b) voluntario + teléfono nuevo + contraseña actual → SMS; el paso del código manda la contraseña actual
  reset({ phone: '1122334455', current: 'vieja123' });
  nextResponse = () => ({ status: 200, json: { success: true, phone: '+54****4455' } });
  await submit();
  t('PWA voluntario con teléfono nuevo y contraseña actual: pide el SMS y pasa al paso del código', posts('/api/auth/change-password/send-otp').length === 1 && el('changePasswordOtpStep').style.display === '' && el('changePasswordForm').style.display === 'none');
  el('changePasswordOtpCode').value = '123456';
  nextResponse = () => ({ status: 200, json: { message: 'ok', phoneVerified: true, phone: '+541122334455', token: null } });
  await A.handleChangePasswordOtpVerify();
  const pv = posts('/api/auth/change-password');
  t('PWA paso del código: manda contraseña actual + teléfono + código', pv.length === 1 && pv[0].body.currentPassword === 'vieja123' && pv[0].body.phone === '+541122334455' && pv[0].body.otpCode === '123456' && pv[0].body.newPassword === 'clave123');

  // c) voluntario → entrada temporal: manda la contraseña actual
  reset({ phone: '1122334455', current: 'vieja123' });
  nextResponse = () => ({ status: 429, json: { error: 'No pudimos enviar el SMS.' } });
  await submit();
  nextResponse = () => ({ status: 200, json: { temporaryAccess: true, pendingAccessCode: '654321', phoneVerificationPending: true, phoneKept: false, token: null } });
  await A.handleChangePasswordTemporalEntry();
  const pt = posts('/api/auth/change-password/pending');
  t('PWA entrada temporal voluntaria: manda la contraseña actual', pt.length === 1 && pt[0].body.currentPassword === 'vieja123' && pt[0].body.newPassword === 'clave123' && pt[0].body.phone === '+541122334455');
  t('PWA entrada temporal voluntaria: muestra el código y deja el teléfono pendiente', el('changePasswordTemporalCode').textContent === '654321' && el('changePasswordTemporalResult').style.display === '' && ctx.VIP.state.currentUser.phoneVerificationPending === true && ctx.VIP.state.currentUser.phoneVerified === false);

  // d) el server rechaza la contraseña actual en la entrada temporal
  reset({ phone: '1122334455', current: 'mala' });
  nextResponse = () => ({ status: 200, json: { success: true } });
  await submit();
  nextResponse = () => ({ status: 401, json: { error: 'La contraseña actual es incorrecta', code: 'BAD_CURRENT_PASSWORD' } });
  await A.handleChangePasswordTemporalEntry();
  t('PWA entrada temporal con contraseña actual incorrecta: muestra el error y no entra', otpErrText() === 'La contraseña actual es incorrecta' && el('changePasswordTemporalResult').style.display !== '' && !hidden.includes('changePasswordModal') && ctx.VIP.state.currentUser.phoneVerificationPending !== true);

  // e) OBLIGATORIO: igual que antes (sin contraseña actual en ningún pedido)
  reset({ pending: true, phone: '1122334455' });
  nextResponse = () => ({ status: 200, json: { success: true } });
  await submit();
  t('PWA obligatorio con teléfono: pide el SMS sin contraseña actual', posts('/api/auth/change-password/send-otp').length === 1 && errText() === '');
  nextResponse = () => ({ status: 200, json: { temporaryAccess: true, pendingAccessCode: '111222', phoneVerificationPending: true, token: null } });
  await A.handleChangePasswordTemporalEntry();
  const po = posts('/api/auth/change-password/pending');
  t('PWA obligatorio → entrada temporal: sin currentPassword y con el panel del código', po.length === 1 && !('currentPassword' in po[0].body) && el('changePasswordTemporalCode').textContent === '111222' && ctx.VIP.state.passwordChangePending === false);

  // f) el server conservó el teléfono verificado (phoneKept) → cierra como un cambio común
  reset({ phone: '1122334455', current: 'vieja123', closeAll: true });
  nextResponse = () => ({ status: 200, json: { success: true } });
  await submit();
  nextResponse = () => ({ status: 200, json: { temporaryAccess: false, pendingAccessCode: null, phoneVerificationPending: false, phoneKept: true, phoneVerified: true, phone: '+5491100001111', token: 'tok-nuevo' } });
  await A.handleChangePasswordTemporalEntry();
  t('PWA phoneKept: cierra el modal, sin panel de código temporal', hidden.includes('changePasswordModal') && el('changePasswordTemporalResult').style.display !== '' && toasts.some((x) => /Contraseña guardada/.test(x.m)));
  t('PWA phoneKept: el teléfono queda como verificado y sin pendiente', ctx.VIP.state.currentUser.phoneVerified === true && ctx.VIP.state.currentUser.phone === '+5491100001111' && ctx.VIP.state.currentUser.phoneVerificationPending === false);
  timers.forEach((x) => { try { x.f(); } catch (_) {} });
  t('PWA phoneKept + cerrar sesiones: guarda el token nuevo y no recarga', ctx.VIP.state.currentToken === 'tok-nuevo' && lsSet.userToken === 'tok-nuevo' && !lsSet.__reloaded && !lsSet.__removed_userToken);

  // g) con teléfono verificado sigue igual
  reset({ verified: true, current: '' });
  await submit();
  t('PWA con teléfono verificado y sin contraseña actual: frena', errText() === 'Ingresá tu contraseña actual' && fetchCalls.length === 0);

  // ---------- celular YA verificado: no se reemplaza desde verify-phone (sesión robada + SMS al número nuevo) ----------
  {
    const srv = read('server.js');
    const cut = (from) => { const i = srv.indexOf(from); const j = srv.indexOf("\napp.", i + 10); return i > 0 && j > i ? srv.slice(i, j) : ''; };
    const rSend = cut("app.post('/api/auth/verify-phone/send-otp'"), rConf = cut("app.post('/api/auth/verify-phone/confirm'");
    const guard = /phoneVerified === true && \w+\.phone\) \{\s*return res\.status\(403\)\.json\(\{[^}]*code: 'PHONE_ALREADY_VERIFIED'/;
    t('verify-phone/send-otp: cuenta con celular verificado ⇒ 403 PHONE_ALREADY_VERIFIED antes de mandar el SMS', guard.test(rSend) && rSend.search(guard) < rSend.search(/sendOTP|generateOTP|createOTP|requestOTP/i));
    t('verify-phone/confirm: cuenta con celular verificado ⇒ 403 PHONE_ALREADY_VERIFIED antes de consumir el código', guard.test(rConf) && rConf.search(guard) < rConf.indexOf("verifyOTP(normalizedPhone, otpCode, 'verify-phone')"));
  }

  // ---------- versiones de la PWA alineadas ----------
  const html = read('public/index.html'), sw = read('public/firebase-messaging-sw.js');
  const vs = [...new Set((html.match(/\?v=\d+/g) || []))];
  const swv = (/const CACHE_VERSION = 'v(\d+)'/.exec(sw) || [])[1];
  t('versiones: todos los ?v de index.html iguales y = CACHE_VERSION del SW', vs.length === 1 && swv && vs[0] === '?v=' + swv);

  console.log(bad ? `\n${bad} FALLARON (${ok} OK)` : `CAMBIO DE CONTRASEÑA — contraseña actual obligatoria (M1) OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('❌', e && e.stack || e); process.exit(1); });
