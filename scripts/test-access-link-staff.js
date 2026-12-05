/**
 * #234 — Link de acceso (`autologin*`, `?al=`) también para `depositor` y publicistas, detrás de la llave `accessLinkStaff`
 * (apagada de fábrica). Lo que faltaba del #112 de VIPCARGASANTINOagostonuevo, sobre el mecanismo que esta app ya tenía.
 *
 * Test en frío (sin DB ni red): recorta de server.js las rutas REALES y las ejecuta con dobles.
 *   · llave apagada ⇒ todo igual que antes (depositor 403, ruta del publicista 404)
 *   · llave prendida ⇒ depositor solo clientes; publicista solo los usuarios que ÉL creó (ajeno = inexistente = 404)
 *   · token de 256 bits, en la base solo el SHA-256, un solo uso, vencimiento, nada del token en el log
 *   · CONTROL DE MUTACIÓN: se rompe cada defensa en una copia del código y el mismo escenario tiene que dar distinto.
 * Uso: node scripts/test-access-link-staff.js
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };

const srv = read('server.js');
function cut(startMarker, endMarker) {
  const i0 = srv.indexOf(startMarker); if (i0 < 0) return '';
  const i1 = srv.indexOf(endMarker || '\n});\n', i0); if (i1 < 0) return '';
  return srv.slice(i0, i1 + (endMarker || '\n});\n').length);
}
const HELPERS = cut('async function _accessLinkStaffOn()', 'pedíselo al administrador.`;\n');
const HASHFN = cut('function _hashAutologinToken(token) {', '\n}\n');
const R_ADMIN = cut("app.post('/api/admin/users/:id/autologin-link', authMiddleware, adminMiddleware");
const R_PUB = cut("app.post('/api/admin/publisher-admin/users/:userId/autologin-link', authMiddleware, publisherAdminMiddleware");
const R_REDEEM = cut("app.post('/api/auth/autologin', authLimiter");
const R_PWA = cut("app.post('/api/auth/pwa-session-token', authMiddleware, authLimiter");
t('server: ruta del token de instalación encontrada', R_PWA.length > 300);
t('server: helpers del link encontrados', HELPERS.length > 400 && HASHFN.length > 50);
t('server: ruta del admin / depositor encontrada', R_ADMIN.length > 500);
t('server: ruta del publicista encontrada', R_PUB.length > 500);
t('server: ruta de canje encontrada', R_REDEEM.length > 500);

function world(over) {
  const users = {};
  const mk = (id, o) => { users[id] = Object.assign({ id, username: id, role: 'user', isActive: true, isBlocked: false, mustChangePassword: false, tokenVersion: 0,
    autologinTokenHash: null, autologinExpiresAt: null, autologinUsedAt: null, autologinCreatedBy: null, _saves: 0, save: async function () { this._saves++; } }, o || {}); return users[id]; };
  mk('admin1', { role: 'admin' }); mk('caja1', { role: 'depositor' }); mk('ret1', { role: 'withdrawer' });
  mk('pubA', { role: 'publisher_admin', publisherCampaignCode: 'PUBA' }); mk('pubB', { role: 'publisher_admin', publisherCampaignCode: 'PUBB' });
  mk('cli1'); mk('deA', { createdByEmployeeId: 'pubA' }); mk('deB', { createdByEmployeeId: 'pubB' }); mk('huerfano', { createdByEmployeeId: null });
  return Object.assign({ users, flag: false, flagThrows: false, logs: [], notes: [], cfg: {}, cfgThrows: false }, over || {});
}
function build(W, src) {
  const routes = {};
  const app = { post: (p, ...h) => { routes[p] = h[h.length - 1]; } };
  const q = (doc) => { const p = Promise.resolve(doc); p.lean = async () => doc; return p; };
  const User = {
    findOne: (f) => q(W.users[f.id] || null),
    findOneAndUpdate: async (f, upd) => {
      // respeta el filtro REAL que arma la ruta (igualdad o $gt por campo): si la ruta deja de pedir algo, el doble tampoco lo exige
      const match = (x) => Object.keys(f).every((k) => (f[k] && typeof f[k] === 'object' && '$gt' in f[k]) ? (x[k] != null && x[k] > f[k].$gt) : x[k] === f[k]);
      const u = Object.values(W.users).find(match);
      if (!u) return null; Object.assign(u, upd.$set); return u;
    }
  };
  const log = (m) => W.logs.push(String(m));
  // Config en memoria para el tope por persona (#234b): findOneAndUpdate condicional a la hora + upsert.
  const Config = {
    findOneAndUpdate: (f, upd) => ({ lean: async () => { if (W.cfgThrows) throw new Error('db'); const c = W.cfg[f.key]; if (!c || c.value.hour !== f['value.hour']) return null; c.value.n += upd.$inc['value.n']; return c; } }),
    updateOne: async (f, upd) => { if (W.cfgThrows) throw new Error('db'); W.cfg[f.key] = { key: f.key, value: JSON.parse(JSON.stringify(upd.$set.value)) }; return { matchedCount: 1 }; }
  };
  const deps = { app, User, crypto, authMiddleware: () => {}, adminMiddleware: () => {}, publisherAdminMiddleware: () => {}, authLimiter: () => {},
    featureFlags: { isOn: async (n) => { if (W.flagThrows) throw new Error('db'); return n === 'accessLinkStaff' && W.flag; } },
    isAdminRole: (r) => ['admin', 'depositor', 'withdrawer', 'publisher_admin', 'comunidad'].includes(r),
    AUTOLOGIN_TTL_HOURS: 72, _publicBaseUrlFromRequest: () => 'https://sala.example', logger: { info: log, warn: log, error: log },
    jwt: { sign: (p) => 'jwt:' + p.username }, JWT_SECRET: 's', Config, PWA_SESSION_TTL_MINUTES: 30,
    _emitAdminOnlyChatNote: async (userId, username, content) => { if (W.noteThrows) throw new Error('chat'); W.notes.push({ userId, username, content }); } };
  const names = Object.keys(deps);
  // eslint-disable-next-line no-new-func
  new Function(...names, HASHFN + '\n' + (src.helpers || HELPERS) + '\n' + (src.admin || R_ADMIN) + '\n' + (src.pub || R_PUB) + '\n' + (src.redeem || R_REDEEM) + '\n' + (src.pwa || R_PWA))(...names.map((n) => deps[n]));
  const call = async (p, who, params, body) => {
    const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    const u = who ? W.users[who] : null;
    await routes[p]({ params: params || {}, body: body || {}, user: u ? { userId: u.id, username: u.username, role: u.role } : null }, res);
    return res;
  };
  return {
    gen: (who, id) => call('/api/admin/users/:id/autologin-link', who, { id }),
    genPub: (who, userId) => call('/api/admin/publisher-admin/users/:userId/autologin-link', who, { userId }),
    redeem: (token) => call('/api/auth/autologin', null, {}, { token }),
    pwa: (who) => call('/api/auth/pwa-session-token', who, {}, {})
  };
}
const tokOf = (link) => new URL(link).searchParams.get('al');
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest('hex');

(async () => {
  // ---------- llave APAGADA (fábrica): igual que antes ----------
  let W = world(), S = build(W, {});
  let r = await S.gen('caja1', 'cli1');
  t('apagada: depositor 403, cliente intacto', r.code === 403 && W.users.cli1._saves === 0 && W.users.cli1.autologinTokenHash === null);
  r = await S.genPub('pubA', 'deA');
  t('apagada: ruta del publicista 404 FEATURE_OFF, usuario intacto', r.code === 404 && r.body.code === 'FEATURE_OFF' && W.users.deA._saves === 0);
  r = await S.gen('ret1', 'cli1'); t('apagada: withdrawer 403', r.code === 403);
  r = await S.gen('admin1', 'cli1');
  const tok = r.body && r.body.link ? tokOf(r.body.link) : '';
  t('admin general (siempre pudo): 200 con link ?al=', r.code === 200 && /^https:\/\/sala\.example\/\?al=[A-Za-z0-9_-]{43}$/.test(r.body.link) && r.body.expiresInHours === 72 && r.body.username === 'cli1');
  t('en la base queda SOLO el hash del token', W.users.cli1.autologinTokenHash === sha(tok) && !JSON.stringify(W.users.cli1).includes(tok));
  t('obliga a cambiar la contraseña y audita quién lo generó', W.users.cli1.mustChangePassword === true && W.users.cli1.autologinCreatedBy === 'admin1' && W.users.cli1.autologinUsedAt === null);
  t('vence a las 72 h', Math.abs(W.users.cli1.autologinExpiresAt - Date.now() - 72 * 3600000) < 5000);
  t('el log no trae ni el token ni el link', W.logs.length >= 1 && !W.logs.join('\n').includes(tok) && !/\?al=/.test(W.logs.join('\n')));
  r = await S.gen('admin1', 'caja1'); t('admin general: nunca sobre cuentas del panel', r.code === 400 && W.users.caja1._saves === 0);
  // canje
  r = await S.redeem(tok); t('canje: entra una vez', r.code === 200 && r.body.token === 'jwt:cli1' && r.body.user.mustChangePassword === true && W.users.cli1.autologinUsedAt instanceof Date);
  r = await S.redeem(tok); t('canje: reutilizado 401 genérico', r.code === 401 && r.body.code === 'AUTOLOGIN_INVALID');
  r = await S.gen('admin1', 'cli1'); const tokV = tokOf(r.body.link); W.users.cli1.autologinExpiresAt = new Date(Date.now() - 1000);
  r = await S.redeem(tokV); t('canje: vencido 401 (mismo mensaje)', r.code === 401 && r.body.code === 'AUTOLOGIN_INVALID');
  r = await S.redeem('corto'); t('canje: token inválido 400', r.code === 400);
  r = await S.redeem({ $ne: null }); t('canje: token que no es texto 400', r.code === 400);
  r = await S.gen('admin1', 'cli1'); const tA = tokOf(r.body.link); r = await S.gen('admin1', 'cli1'); const tB = tokOf(r.body.link);
  t('regenerar mata el link anterior', (await S.redeem(tA)).code === 401 && (await S.redeem(tB)).code === 200);

  // ---------- llave PRENDIDA ----------
  W = world({ flag: true }); S = build(W, {});
  r = await S.gen('caja1', 'cli1');
  t('prendida: depositor genera el link de un cliente', r.code === 200 && /\?al=/.test(r.body.link) && W.users.cli1.autologinCreatedBy === 'depositor:caja1' && W.users.cli1.autologinTokenHash === sha(tokOf(r.body.link)));
  for (const staff of ['admin1', 'ret1', 'pubA']) { r = await S.gen('caja1', staff); t('prendida: depositor NO sobre ' + W.users[staff].role, r.code >= 400 && W.users[staff]._saves === 0 && W.users[staff].autologinTokenHash === null); }
  r = await S.gen('ret1', 'cli1'); t('prendida: withdrawer sigue 403', r.code === 403);
  r = await S.gen('caja1', 'no-existe'); t('prendida: usuario inexistente 404', r.code === 404);
  W.users.cli1.isBlocked = true; r = await S.gen('caja1', 'cli1'); W.users.cli1.isBlocked = false; t('prendida: cliente bloqueado 400', r.code === 400);
  r = await S.genPub('pubA', 'deA');
  t('publicista: link de un usuario que ÉL creó', r.code === 200 && r.body.username === 'deA' && W.users.deA.autologinCreatedBy === 'publisher_admin:pubA' && W.users.deA.mustChangePassword === true && r.body.expiresInHours === 72);
  const tP = tokOf(r.body.link);
  const rB = await S.genPub('pubA', 'deB'), rN = await S.genPub('pubA', 'no-existe'), rC = await S.genPub('pubA', 'cli1'), rH = await S.genPub('pubA', 'huerfano'), rS = await S.genPub('pubA', 'pubB');
  t('publicista: usuario de OTRO publicista 404 y queda intacto', rB.code === 404 && W.users.deB._saves === 0 && W.users.deB.autologinTokenHash === null && W.users.deB.mustChangePassword === false);
  t('publicista: ajeno, inexistente, orgánico, sin creador y del panel contestan IGUAL', [rN, rC, rH, rS].every((x) => x.code === 404 && JSON.stringify(x.body) === JSON.stringify(rB.body)));
  W.users.pubA.publisherCampaignCode = null; r = await S.genPub('pubA', 'deA'); W.users.pubA.publisherCampaignCode = 'PUBA'; t('publicista sin campaña asignada: 403', r.code === 403);
  r = await S.genPub('caja1', 'deA'); t('la ruta del publicista exige que la cuenta SEA publisher_admin (defensa en profundidad)', r.code === 403);
  W.users.deA.isBlocked = true; r = await S.genPub('pubA', 'deA'); W.users.deA.isBlocked = false; t('publicista: usuario bloqueado 400', r.code === 400);
  W.users.deA.isActive = false; r = await S.genPub('pubA', 'deA'); W.users.deA.isActive = true; t('publicista: usuario desactivado 400', r.code === 400);
  t('el log de la llave prendida tampoco trae tokens', !W.logs.join('\n').includes(tP) && !/\?al=/.test(W.logs.join('\n')));
  r = await S.redeem(tP); t('los pedidos rechazados no pisaron el link vigente del publicista: entra una vez', r.code === 200 && r.body.user.username === 'deA');
  r = await S.redeem(tP); t('y reutilizado no entra', r.code === 401);
  // sin base ⇒ apagada
  W = world({ flag: true, flagThrows: true }); S = build(W, {});
  t('la base no contesta la llave ⇒ se trata como APAGADA', (await S.gen('caja1', 'cli1')).code === 403 && (await S.genPub('pubA', 'deA')).code === 404);
  // canje de una cuenta que se bloqueó / es del panel
  W = world(); S = build(W, {}); r = await S.gen('admin1', 'cli1'); const tBl = tokOf(r.body.link); W.users.cli1.isBlocked = true;
  r = await S.redeem(tBl); t('canje de una cuenta bloqueada después: 403 sin sesión', r.code === 403 && !r.body.token);

  // ---------- CONTROL DE MUTACIÓN ----------
  const mut = async (label, src, flag, fn) => { const Wm = world({ flag }); const Sm = build(Wm, src); t('mutación detectada — ' + label, await fn(Sm, Wm)); };
  const m1 = R_PUB.replace('target.createdByEmployeeId !== employee.id || ', '');
  t('mutación 1 aplicada', m1 !== R_PUB);
  await mut('sin el chequeo de dueño, el publicista entra a un usuario ajeno', { pub: m1 }, true, async (Sm) => (await Sm.genPub('pubA', 'deB')).code === 200);
  const m2 = R_PUB.replace("if (!(await _accessLinkStaffOn())) return res.status(404).json({ error: 'Función no disponible', code: 'FEATURE_OFF' });", '');
  t('mutación 2 aplicada', m2 !== R_PUB);
  await mut('sin la llave, la ruta del publicista funciona apagada', { pub: m2 }, false, async (Sm) => (await Sm.genPub('pubA', 'deA')).code === 200);
  const m3 = R_ADMIN.replace("req.user.role === 'depositor' && (await _accessLinkStaffOn())", "req.user.role === 'depositor'");
  t('mutación 3 aplicada', m3 !== R_ADMIN);
  await mut('sin la llave, el depositor genera links con todo apagado', { admin: m3 }, false, async (Sm) => (await Sm.gen('caja1', 'cli1')).code === 200);
  const m4 = R_REDEEM.replace('        autologinUsedAt: null,\n', '');
  t('mutación 4 aplicada', m4 !== R_REDEEM);
  await mut('sin `autologinUsedAt: null` en el filtro, el mismo link entra DOS veces', { redeem: m4 }, false, async (Sm) => { const g = await Sm.gen('admin1', 'cli1'); const tk = tokOf(g.body.link); return (await Sm.redeem(tk)).code === 200 && (await Sm.redeem(tk)).code === 200; });
  const m4b = R_REDEEM.replace('        autologinExpiresAt: { $gt: now }\n', '');
  t('mutación 4b aplicada', m4b !== R_REDEEM);
  await mut('sin el vencimiento en el filtro, un link vencido entra', { redeem: m4b }, false, async (Sm, Wm) => { const g = await Sm.gen('admin1', 'cli1'); Wm.users.cli1.autologinExpiresAt = new Date(Date.now() - 1000); return (await Sm.redeem(tokOf(g.body.link))).code === 200; });
  const m5 = HELPERS.replace('user.autologinTokenHash = _hashAutologinToken(rawToken);', 'user.autologinTokenHash = rawToken;');
  t('mutación 5 aplicada', m5 !== HELPERS);
  await mut('si se guardara el token en claro, el chequeo de "solo el hash" lo ve', { helpers: m5 }, false, async (Sm, Wm) => { const g = await Sm.gen('admin1', 'cli1'); return JSON.stringify(Wm.users.cli1).includes(tokOf(g.body.link)); });

  // ---------- #234b (auditoría): rastro, tope por persona y llave apagada corta los links del equipo ----------
  W = world({ flag: true }); S = build(W, {});
  r = await S.gen('caja1', 'cli1'); const tS = tokOf(r.body.link);
  t('#234b rastro: el link del depositor queda marcado y con autor propio', W.users.cli1.autologinStaffIssued === true && W.users.cli1.accessLinkBy === 'depositor:caja1' && W.users.cli1.accessLinkAt instanceof Date);
  t('#234b rastro: nota interna en el chat del cliente con quién y qué rol', W.notes.length === 1 && W.notes[0].userId === 'cli1' && /Link de acceso generado por caja1 \(depositor\)/.test(W.notes[0].content) && !W.notes[0].content.includes(tS));
  t('#234b rastro: logger.warn con el autor (sin token)', W.logs.some((l) => /LINK DE ACCESO generado por caja1 \(depositor, NO admin general\) para cli1/.test(l)) && !W.logs.join('\n').includes(tS));
  r = await S.redeem(tS); t('#234b: con la llave prendida el link del depositor entra', r.code === 200);
  r = await S.pwa('cli1');
  t('#234b rastro: el token de instalación de la PWA NO pisa el autor del link', r.code === 200 && W.users.cli1.accessLinkBy === 'depositor:caja1' && W.users.cli1.accessLinkAt instanceof Date && W.users.cli1.autologinCreatedBy === 'pwa-install:cli1' && W.users.cli1.autologinStaffIssued === false);
  W.flag = false; r = await S.redeem(r.body.token); t('#234b: el token de instalación (propio) entra aunque la llave esté apagada', r.code === 200);
  W.flag = true; r = await S.genPub('pubA', 'deA'); const tPub = tokOf(r.body.link);
  t('#234b rastro: publicista — marca, autor y nota', W.users.deA.autologinStaffIssued === true && W.users.deA.accessLinkBy === 'publisher_admin:pubA' && W.notes.some((n) => n.userId === 'deA' && /pubA \(publisher_admin\)/.test(n.content)));
  r = await S.gen('caja1', 'cli1'); const tOff = tokOf(r.body.link);
  W.flag = false;
  r = await S.redeem(tOff); t('#234b: llave APAGADA ⇒ el link que generó el depositor ya no entra (401 genérico, sin sesión)', r.code === 401 && r.body.code === 'AUTOLOGIN_INVALID' && !r.body.token);
  r = await S.redeem(tPub); t('#234b: llave APAGADA ⇒ el link que generó el publicista tampoco', r.code === 401 && !r.body.token);
  W.flag = true; r = await S.redeem(tOff); t('#234b: y no revive al prenderla de nuevo (quedó quemado)', r.code === 401);
  W.flag = false; r = await S.gen('admin1', 'cli1');
  t('#234b: el link del admin general no lleva marca ni nota', W.users.cli1.autologinStaffIssued === false && W.users.cli1.accessLinkBy === 'admin:admin1' && !W.notes.some((n) => /admin1/.test(n.content)));
  r = await S.redeem(tokOf(r.body.link)); t('#234b: el link del admin general entra con la llave apagada (como siempre)', r.code === 200);
  W = world({ flag: true, noteThrows: true }); S = build(W, {}); r = await S.gen('caja1', 'cli1'); t('#234b: si la nota del chat falla, el link sale igual (y queda el rastro en la cuenta)', r.code === 200 && W.users.cli1.accessLinkBy === 'depositor:caja1');
  // tope: 20 por hora por persona
  W = world({ flag: true }); S = build(W, {});
  let okN = 0; for (let i = 0; i < 20; i++) { if ((await S.gen('caja1', 'cli1')).code === 200) okN++; }
  const savesAt20 = W.users.cli1._saves, hashAt20 = W.users.cli1.autologinTokenHash;
  r = await S.gen('caja1', 'cli1');
  t('#234b tope: 20 links por hora salen; el 21 da 429 y NO toca al cliente', okN === 20 && r.code === 429 && r.body.code === 'ACCESS_LINK_RATE' && W.users.cli1._saves === savesAt20 && W.users.cli1.autologinTokenHash === hashAt20);
  t('#234b tope: es POR PERSONA (el publicista y el admin general siguen)', (await S.genPub('pubA', 'deA')).code === 200 && (await S.gen('admin1', 'cli1')).code === 200);
  for (let i = 0; i < 30; i++) await S.gen('admin1', 'cli1');
  t('#234b tope: el admin general no tiene tope', (await S.gen('admin1', 'cli1')).code === 200 && !W.cfg['alrate_admin1']);
  for (let i = 0; i < 19; i++) await S.genPub('pubA', 'deA');
  r = await S.genPub('pubA', 'deA'); t('#234b tope: el publicista también (21° = 429)', r.code === 429);
  W.cfg['alrate_caja1'].value.hour -= 1; t('#234b tope: en la hora siguiente vuelve a poder', (await S.gen('caja1', 'cli1')).code === 200 && W.cfg['alrate_caja1'].value.n === 1);
  W = world({ flag: true, cfgThrows: true }); S = build(W, {}); r = await S.gen('caja1', 'cli1');
  t('#234b tope: sin base para contar ⇒ NO se emite', r.code === 429 && W.users.cli1._saves === 0);
  // mutaciones #234b
  const m6 = R_REDEEM.replace("if (user.autologinStaffIssued === true && !(await _accessLinkStaffOn())) {", 'if (false) {');
  t('mutación 6 aplicada', m6 !== R_REDEEM);
  await mut('sin el chequeo de la llave en el canje, un link del equipo entra con la llave apagada', { redeem: m6 }, true, async (Sm, Wm) => { const g = await Sm.gen('caja1', 'cli1'); Wm.flag = false; return (await Sm.redeem(tokOf(g.body.link))).code === 200; });
  const m7 = R_ADMIN.replace('if (_alDepositor && !(await _accessLinkRateTake(req.user.userId))) {', 'if (false) {');
  t('mutación 7 aplicada', m7 !== R_ADMIN);
  await mut('sin el tope, el depositor genera 21 links seguidos', { admin: m7 }, true, async (Sm) => { let n = 0; for (let i = 0; i < 21; i++) if ((await Sm.gen('caja1', 'cli1')).code === 200) n++; return n === 21; });
  const m8 = R_PWA.replace('user.autologinCreatedBy = `pwa-install:${user.username}`;', 'user.autologinCreatedBy = `pwa-install:${user.username}`; user.accessLinkBy = null;');
  t('mutación 8 aplicada', m8 !== R_PWA);
  await mut('si el token de instalación pisara el autor, el chequeo del rastro lo ve', { pwa: m8 }, true, async (Sm, Wm) => { await Sm.gen('caja1', 'cli1'); await Sm.pwa('cli1'); return Wm.users.cli1.accessLinkBy === null; });
  const m9 = HELPERS.replace('user.autologinStaffIssued = !!staff;', 'user.autologinStaffIssued = false;');
  t('mutación 9 aplicada', m9 !== HELPERS);
  await mut('sin la marca en el token, apagar la llave no corta el link del equipo', { helpers: m9 }, true, async (Sm, Wm) => { const g = await Sm.gen('caja1', 'cli1'); Wm.flag = false; return (await Sm.redeem(tokOf(g.body.link))).code === 200; });
  const um = read('src/models/User.js');
  t('#234b modelo: los tres campos nuevos existen', /autologinStaffIssued: \{/.test(um) && /accessLinkBy: \{/.test(um) && /accessLinkAt: \{/.test(um));
  t('#234b: la llave avisa en claro que da acceso a la cuenta del cliente', /UN DEPOSITOR O PUBLICISTA PUEDE ENTRAR A LA CUENTA DE UN CLIENTE/.test(read('src/services/featureFlags.js')) && /prendela solo si confiás en ese equipo/.test(read('src/services/featureFlags.js')));

  // ---------- llave, lockdown y front ----------
  const ff = read('src/services/featureFlags.js');
  t('llave accessLinkStaff: existe, APAGADA de fábrica y con texto', /accessLinkStaff: false/.test(ff) && /accessLinkStaff: '/.test(ff));
  t('lockdown: la ruta nueva cae bajo /api/admin/publisher-admin (ya permitido) y nada más se abrió', /'\/api\/admin\/publisher-admin',/.test(srv) && !/PUBLISHER_ADMIN_ALLOWED_PATHS = \[[^\]]*autologin/.test(srv));
  const iAuth = srv.indexOf('const authMiddleware = async'), iPubMw = srv.indexOf('const publisherAdminMiddleware =');
  t('TDZ: las dos rutas van después de authMiddleware / publisherAdminMiddleware', srv.indexOf(R_ADMIN) > iAuth && srv.indexOf(R_PUB) > iPubMw && iPubMw > 0);
  t('no hay un segundo sistema de links (ni accessLinkHash ni ?acceso=)', !/accessLinkHash/.test(srv) && !/\?acceso=/.test(srv) && !/accessLinkHash/.test(read('src/models/User.js')) && !/accessLinkToken/.test(read('src/models/User.js')));
  t('la lista y el alta del publicista avisan si la llave está prendida', (srv.match(/accessLinkEnabled: await _accessLinkStaffOn\(\)/g) || []).length === 2);
  const adm = read('public/adminprivado2026/admin.js');
  t('panel: botón del publicista con datos en data-* (nada del usuario dentro del onclick)', /data-uid="\$\{_paSafe\(u\.id\)\}" data-un="\$\{_paSafe\(u\.username\)\}" onclick="paAutologinLink\(this\)"/.test(adm) && /window\.paAutologinLink = paAutologinLink;/.test(adm));
  t('panel: el botón del publicista solo si el server dice accessLinkEnabled', /data\.accessLinkEnabled === true\s*\n\s*\? `<button type="button" data-uid/.test(adm));
  t('panel: el depositor ve 🔗 solo con la llave prendida', /adminRole === 'admin' \|\| \(adminRole === 'depositor' && _accessLinkStaffUi\(\)\)/.test(adm) && /currentAdmin\?\.role === 'depositor' && _accessLinkStaffUi\(\)/.test(adm));
  t('panel: sin funciones duplicadas nuevas', (adm.match(/^function paAutologinLink\(/gm) || []).length === 1 && (adm.match(/^function _accessLinkStaffUi\(/gm) || []).length === 1);
  t('panel: versión del SW subida (v101 o más)', Number((/CACHE_VERSION = 'v(\d+)'/.exec(read('public/admin-sw.js')) || [])[1]) >= 101);

  console.log(bad ? `\n${bad} FALLARON (${ok} OK)` : `LINK DE ACCESO PARA EL EQUIPO (#234) OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
