/**
 * #229 (réplica #114 de VIPCARGAS) — celular OPCIONAL en el cambio de contraseña (también en el voluntario) + "Omitir por ahora".
 * Test en frío (sin DB ni red): carga public/js/auth.js con un DOM mínimo simulado y recorre los casos del formulario; además
 * verifica en texto que el server exige la contraseña actual en todo cambio voluntario (#230), que el retiro sigue exigiendo el
 * celular verificado, y que el HTML / app.js / versiones del SW quedaron alineados.
 * Uso: node scripts/test-change-password-phone.js
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };

// ---------- DOM mínimo ----------
function El(id) {
  this.id = id; this.value = ''; this.checked = false; this.textContent = ''; this.innerHTML = ''; this.disabled = false;
  this.style = {}; this.attrs = {}; this._classes = new Set();
  const self = this;
  this.classList = { add: (c) => self._classes.add(c), remove: (c) => self._classes.delete(c), contains: (c) => self._classes.has(c) };
}
El.prototype.setAttribute = function (k, v) { this.attrs[k] = v; };
El.prototype.removeAttribute = function (k) { delete this.attrs[k]; };
El.prototype.hasAttribute = function (k) { return k in this.attrs; };
El.prototype.addEventListener = function () {};
El.prototype.focus = function () {};
El.prototype.closest = function () { return null; };
let els = {};
const el = (id) => (els[id] = els[id] || new El(id));
const document = { getElementById: (id) => el(id), querySelector: () => null, querySelectorAll: () => [], createElement: () => new El(''), addEventListener() {}, body: new El('body') };

let fetchCalls = [], toasts = [], hidden = [], timers = [], lsSet = {};
let nextResponse = null;
const ctx = {
  document, console, Date, Math, Number, String, JSON, Object, Array, RegExp, Promise, Set, Map, URLSearchParams, encodeURIComponent, decodeURIComponent,
  setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
  localStorage: { getItem: () => null, setItem: (k, v) => { lsSet[k] = v; }, removeItem: (k) => { delete lsSet[k]; lsSet['__removed_' + k] = true; } },
  location: { search: '', pathname: '/', href: 'http://x/', reload() { lsSet.__reloaded = true; } }, history: { replaceState() {} }, navigator: { userAgent: 'test' },
  fetch: async (url, opts) => {
    const body = opts && opts.body ? JSON.parse(opts.body) : null;
    fetchCalls.push({ url, method: (opts && opts.method) || 'GET', body });
    const r = nextResponse ? nextResponse(url, body) : { status: 200, json: {} };
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.json, clone() { return this; }, headers: { get: () => null } };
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
const A = ctx.VIP.auth;

function reset({ verified = false, pending = false, phone = '', newPw = 'clave123', confirm = null, current = '', closeAll = false } = {}) {
  els = {}; fetchCalls = []; toasts = []; hidden = []; timers = []; lsSet = {}; nextResponse = null;
  ctx.VIP.state.currentToken = 'tok-viejo';
  ctx.VIP.state.passwordChangePending = pending;
  ctx.VIP.state.currentUser = verified ? { id: 'u1', phone: '+5491111111111', phoneVerified: true } : { id: 'u1', phone: null, phoneVerified: false };
  // HTML de fábrica del formulario (lo que importa para el caso)
  el('changePasswordSkipPhoneBtn').style.display = 'none';
  el('currentPasswordGroup').style.display = 'none';
  el('changePasswordWhatsAppPrefix').value = '+54';
  A.prepareChangePasswordModal();
  el('newPasswordInput').value = newPw;
  el('confirmPasswordInput').value = confirm === null ? newPw : confirm;
  el('changePasswordWhatsApp').value = phone;
  el('currentPasswordInput').value = current;
  el('closeAllSessions').checked = closeAll;
}
const posts = (suffix) => fetchCalls.filter((c) => c.url.endsWith(suffix));
const errText = () => el('passwordError').textContent;

(async () => {
  // ---------- 1) Cómo queda el formulario al abrirlo ----------
  reset({ verified: false, pending: false });
  t('voluntario sin celular verificado: el campo del celular se ve', el('changePasswordWhatsAppGroup').style.display === '');
  t('voluntario sin celular verificado: el celular NO es required', !el('changePasswordWhatsApp').hasAttribute('required'));
  t('voluntario sin celular verificado: la etiqueta dice (opcional)', el('changePasswordWhatsAppLabel').textContent === 'Número de WhatsApp (opcional)');
  t('voluntario sin celular verificado: la ayuda avisa que el retiro lo pide', /RETIRAR/.test(el('changePasswordWhatsAppHint').innerHTML));
  t('voluntario sin celular verificado: botón Omitir visible', el('changePasswordSkipPhoneBtn').style.display === '');
  t('voluntario sin celular verificado: se muestra "contraseña actual"', el('currentPasswordGroup').style.display === '');
  t('voluntario sin celular verificado: "contraseña actual" sin required nativo (la exige el submit)', !el('currentPasswordInput').hasAttribute('required'));

  reset({ verified: true, pending: false });
  t('voluntario con celular verificado: el campo del celular NO se ve', el('changePasswordWhatsAppGroup').style.display === 'none');
  t('voluntario con celular verificado: botón Omitir oculto', el('changePasswordSkipPhoneBtn').style.display === 'none');
  t('voluntario con celular verificado: "contraseña actual" visible y required (igual que antes)', el('currentPasswordGroup').style.display === '' && el('currentPasswordInput').hasAttribute('required'));

  reset({ verified: false, pending: true });
  t('obligatorio: NO se pide "contraseña actual" (igual que antes)', el('currentPasswordGroup').style.display === 'none' && !el('currentPasswordInput').hasAttribute('required'));
  t('obligatorio sin celular verificado: botón Omitir visible', el('changePasswordSkipPhoneBtn').style.display === '');
  t('obligatorio: el celular sigue sin required (igual que antes)', !el('changePasswordWhatsApp').hasAttribute('required'));

  // ---------- 2) Voluntario, sin celular verificado, SIN celular ----------
  reset({ current: '' });
  await A.handleChangePassword({ preventDefault() {} });
  t('voluntario sin celular y sin contraseña actual: frena en el formulario', errText() === 'Ingresá tu contraseña actual' && fetchCalls.length === 0);

  reset({ current: 'vieja123' });
  nextResponse = () => ({ status: 200, json: { message: 'ok', sessionsClosed: false, token: null, phoneVerified: false, phone: null } });
  const r2 = await A.handleChangePassword({ preventDefault() {} });
  const p2 = posts('/api/auth/change-password');
  t('voluntario sin celular: UN pedido a /change-password', p2.length === 1 && fetchCalls.length === 1);
  t('voluntario sin celular: manda la contraseña actual y NINGÚN teléfono', p2[0] && p2[0].body.currentPassword === 'vieja123' && p2[0].body.newPassword === 'clave123' && !('phone' in p2[0].body) && !('whatsapp' in p2[0].body) && !('otpCode' in p2[0].body));
  t('voluntario sin celular: no pide SMS', posts('/send-otp').length === 0);
  t('voluntario sin celular: devuelve true, cierra el modal y avisa "guardada"', r2 === true && hidden.includes('changePasswordModal') && toasts.some((x) => /Contraseña guardada/.test(x.m)));
  t('voluntario sin celular: el recordatorio del retiro queda programado DESPUÉS del aviso', timers.length === 1 && timers[0].ms >= 3000 && !toasts.some((x) => /RETIRAR/.test(x.m)));
  timers[0] && timers[0].f();
  t('voluntario sin celular: recordatorio "para RETIRAR…"', toasts.some((x) => /RETIRAR/.test(x.m)));
  t('voluntario sin celular: el celular sigue SIN verificar en la app', ctx.VIP.state.currentUser.phoneVerified === false);

  // el server rechaza la contraseña actual → se muestra el error y no se cierra nada
  reset({ current: 'mala' });
  nextResponse = () => ({ status: 401, json: { error: 'La contraseña actual es incorrecta', code: 'BAD_CURRENT_PASSWORD' } });
  const r2b = await A.handleChangePassword({ preventDefault() {} });
  t('contraseña actual incorrecta: muestra el error del server, no cierra ni recuerda nada', r2b === false && errText() === 'La contraseña actual es incorrecta' && !hidden.includes('changePasswordModal') && timers.length === 0);

  // con "cerrar todas las sesiones": se queda con el token nuevo, no se desloguea
  reset({ current: 'vieja123', closeAll: true });
  nextResponse = () => ({ status: 200, json: { message: 'ok', sessionsClosed: true, token: 'tok-nuevo', phoneVerified: false, phone: null } });
  await A.handleChangePassword({ preventDefault() {} });
  t('sin celular + cerrar sesiones: guarda el token nuevo y no recarga', ctx.VIP.state.currentToken === 'tok-nuevo' && lsSet.userToken === 'tok-nuevo' && !lsSet.__reloaded && posts('/api/auth/change-password')[0].body.closeAllSessions === true);

  // ---------- 3) Voluntario, sin celular verificado, CON celular → SMS como siempre ----------
  // #230 (M1): también con celular nuevo se exige la contraseña actual (antes no).
  reset({ phone: '1122334455', current: '' });
  await A.handleChangePassword({ preventDefault() {} });
  t('voluntario con celular nuevo y sin contraseña actual: frena sin pedir el SMS (#230)', errText() === 'Ingresá tu contraseña actual' && fetchCalls.length === 0);
  reset({ phone: '1122334455', current: 'vieja123' });
  nextResponse = () => ({ status: 200, json: { success: true, phone: '+54****4455' } });
  await A.handleChangePassword({ preventDefault() {} });
  const p3 = posts('/api/auth/change-password/send-otp');
  t('voluntario con celular nuevo: pide el SMS', p3.length === 1 && p3[0].body.phone === '+541122334455' && posts('/api/auth/change-password').length === 0);
  t('voluntario con celular nuevo: pasa al paso del código', el('changePasswordOtpStep').style.display === '' && el('changePasswordForm').style.display === 'none');

  reset({ phone: '12345', current: 'vieja123' });
  await A.handleChangePassword({ preventDefault() {} });
  t('celular corto: error claro y sin pedidos', /más de 10 dígitos/.test(errText()) && /vacío/.test(errText()) && fetchCalls.length === 0);

  // ---------- 4) Voluntario con celular verificado: igual que antes ----------
  reset({ verified: true, current: '' });
  await A.handleChangePassword({ preventDefault() {} });
  t('verificado sin contraseña actual: frena', errText() === 'Ingresá tu contraseña actual' && fetchCalls.length === 0);
  reset({ verified: true, current: 'vieja123' });
  nextResponse = () => ({ status: 200, json: { message: 'ok', phoneVerified: true, phone: '+5491111111111' } });
  await A.handleChangePassword({ preventDefault() {} });
  t('verificado: cambia sin SMS y SIN recordatorio de retiro', posts('/api/auth/change-password').length === 1 && posts('/send-otp').length === 0 && timers.length === 0);

  // ---------- 5) Obligatorio sin celular: igual que antes (sin contraseña actual) ----------
  reset({ pending: true });
  nextResponse = () => ({ status: 200, json: { message: 'ok', phoneVerified: false, phone: null } });
  const r5 = await A.handleChangePassword({ preventDefault() {} });
  const p5 = posts('/api/auth/change-password');
  t('obligatorio sin celular: entra sin contraseña actual ni teléfono', r5 === true && p5.length === 1 && !('currentPassword' in p5[0].body) && !('phone' in p5[0].body) && ctx.VIP.state.passwordChangePending === false);

  // ---------- 6) Validaciones básicas intactas ----------
  reset({ current: 'vieja123', confirm: 'otra' });
  await A.handleChangePassword({ preventDefault() {} });
  t('contraseñas distintas: frena', errText() === 'Las contraseñas no coinciden' && fetchCalls.length === 0);
  reset({ current: 'vieja123', newPw: '123' });
  await A.handleChangePassword({ preventDefault() {} });
  t('contraseña corta: frena', /al menos 6/.test(errText()) && fetchCalls.length === 0);

  // ---------- 7) Botón "Omitir por ahora" ----------
  t('skipPhoneAndContinue exportado', typeof A.skipPhoneAndContinue === 'function');
  reset({ phone: '1122334455', current: 'vieja123' });
  let submitted = 0; el('changePasswordForm').requestSubmit = () => { submitted++; };
  A.skipPhoneAndContinue();
  t('Omitir: vacía el celular y manda el formulario (con sus validaciones)', el('changePasswordWhatsApp').value === '' && submitted === 1 && fetchCalls.length === 0);
  // navegador sin requestSubmit → llama directo al submit
  reset({ phone: '1122334455', current: 'vieja123' });
  nextResponse = () => ({ status: 200, json: { message: 'ok', phoneVerified: false, phone: null } });
  A.skipPhoneAndContinue();
  await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  t('Omitir sin requestSubmit: guarda la clave sin teléfono y sin SMS', posts('/api/auth/change-password').length === 1 && posts('/send-otp').length === 0 && !('phone' in posts('/api/auth/change-password')[0].body));

  // ---------- 8) Texto: HTML, app.js, server, versiones ----------
  const html = read('public/index.html'), app = read('public/js/app.js'), sw = read('public/firebase-messaging-sw.js'), srv = read('server.js');
  t('index.html: botón Omitir, oculto de fábrica y type=button', /<button type="button" id="changePasswordSkipPhoneBtn" style="display:none;/.test(html));
  t('index.html: UN solo botón Omitir', html.split('id="changePasswordSkipPhoneBtn"').length === 2);
  t('index.html: etiqueta (opcional) de fábrica', /id="changePasswordWhatsAppLabel">Número de WhatsApp \(opcional\)</.test(html));
  t('index.html: el input del celular no trae required', /<input type="tel" id="changePasswordWhatsApp"[^>]*>/.test(html) && !/<input type="tel" id="changePasswordWhatsApp"[^>]*required/.test(html));
  t('app.js: el botón Omitir está enganchado', /getElementById\('changePasswordSkipPhoneBtn'\)/.test(app) && /addEventListener\('click', VIP\.auth\.skipPhoneAndContinue\)/.test(app));
  const vs = [...new Set((html.match(/\?v=\d+/g) || []))];
  const swv = (/const CACHE_VERSION = 'v(\d+)'/.exec(sw) || [])[1];
  t('versiones: todos los ?v de index.html iguales y = CACHE_VERSION del SW', vs.length === 1 && swv && vs[0] === '?v=' + swv);
  // server: sin OTP y fuera del cambio obligatorio, la contraseña actual es obligatoria
  const i0 = srv.indexOf("app.post('/api/auth/change-password', authMiddleware"), i1 = srv.indexOf("app.post('/api/auth/change-password/send-otp'");
  const route = i0 > 0 && i1 > i0 ? srv.slice(i0, i1) : '';
  t('server: /change-password exige la contraseña actual en todo cambio voluntario, antes del OTP (#230)', route.indexOf('if (user.mustChangePassword !== true) {') > 0 && route.indexOf('if (user.mustChangePassword !== true) {') < route.indexOf('verifyOTP(') && !/!isPhoneChange && user\.mustChangePassword/.test(route) && /if \(user\.mustChangePassword !== true\) \{[\s\S]{0,500}bcrypt\.compare\(String\(currentPassword\), user\.password\)[\s\S]{0,300}BAD_CURRENT_PASSWORD/.test(route));
  t('server: sin teléfono no marca phoneVerified', (route.match(/user\.phoneVerified = true/g) || []).length === 1 && route.indexOf('user.phoneVerified = true') > route.indexOf('if (!otpResult.valid)'));
  t('server: el retiro sigue exigiendo el celular verificado', (srv.match(/code: 'PHONE_VERIFICATION_REQUIRED'/g) || []).length >= 1);

  console.log(bad ? `\n${bad} FALLARON (${ok} OK)` : `CAMBIO DE CONTRASEÑA (celular opcional) OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('❌', e && e.stack || e); process.exit(1); });
