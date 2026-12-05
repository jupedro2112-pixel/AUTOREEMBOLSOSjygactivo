/**
 * #236 — `POST /api/admin/change-password`: quién puede cambiarle la contraseña a quién.
 * La regla era una lista de PROHIBIDOS (`withdrawer` no; `depositor` solo clientes) y el rol `comunidad`, que entra por
 * `adminMiddleware`, no estaba en la lista: podía cambiar la contraseña de CUALQUIER cuenta — incluida la del admin general —
 * y entrar con ella. Ahora es una lista de PERMITIDOS.
 *
 * Test en frío (sin DB ni red): recorta de server.js la ruta REAL y la ejecuta con dobles.
 * CONTROL DE MUTACIÓN: se vuelve a poner la regla vieja y el mismo escenario tiene que dar el agujero.
 * Uso: node scripts/test-admin-change-password.js [ruta/a/otro/server.js]
 *   (con un server.js ajeno solo MUESTRA la matriz de quién puede qué; sirve para comprobar el problema en otra copia)
 */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const other = process.argv[2] || null;
const srv = fs.readFileSync(other || path.join(root, 'server.js'), 'utf8');
let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };

const START = "app.post('/api/admin/change-password', authMiddleware, adminMiddleware";
const i0 = srv.indexOf(START), i1 = srv.indexOf('\n});\n', i0);
const ROUTE = i0 >= 0 && i1 > i0 ? srv.slice(i0, i1 + 5) : '';
const MW = (/const adminMiddleware = \(req, res, next\) => \{[\s\S]*?\n\};\n/.exec(srv) || [''])[0];

const ROLES = ['admin', 'depositor', 'withdrawer', 'comunidad', 'publisher_admin', 'user', 'rol_nuevo'];
function world() {
  const users = {};
  for (const r of ROLES) users['t_' + r] = { id: 't_' + r, username: 't_' + r, role: r, password: 'vieja', _saves: 0, save: async function () { this._saves++; } };
  return { users, msgs: [], synced: [] };
}
function build(W, routeSrc) {
  let handler = null, mwFn = null;
  const app = { post: (p, ...h) => { handler = h[h.length - 1]; mwFn = h[h.length - 2]; } };
  const deps = {
    app, authMiddleware: () => {},
    User: { findOne: async (f) => W.users[f.id] || null },
    Message: { create: async (d) => { W.msgs.push(d); return d; } },
    uuidv4: () => 'm' + W.msgs.length, connectedUsers: new Map(),
    syncPasswordToJugaygana: async (u) => { W.synced.push(u.username); },
    logger: { info() {}, warn() {}, error() {} }, console: { log() {}, error() {} }
  };
  const names = Object.keys(deps);
  // eslint-disable-next-line no-new-func
  new Function(...names, MW + '\n' + routeSrc)(...names.map((n) => deps[n]));
  return async (actorRole, targetRole) => {
    const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    const req = { user: { userId: 'actor', username: 'actor_' + actorRole, role: actorRole }, body: { userId: 't_' + targetRole, newPassword: 'nueva123' } };
    let passed = false; mwFn(req, res, () => { passed = true; }); // el adminMiddleware REAL decide si el rol llega a la ruta
    if (passed) await handler(req, res);
    return res;
  };
}
async function matrix(routeSrc) {
  const out = {};
  for (const a of ROLES) for (const b of ROLES) {
    const W = world(); const r = await build(W, routeSrc)(a, b);
    out[a + '>' + b] = r.code === 200 && W.users['t_' + b].password === 'nueva123';
  }
  return out;
}

(async () => {
  if (!ROUTE || !MW) { console.log('✗ no se encontró la ruta o adminMiddleware en ' + (other || 'server.js')); process.exit(1); }
  const M = await matrix(ROUTE);
  if (other) {
    console.log('Matriz de ' + other + ' (quién → a quién: SÍ puede cambiar la contraseña):');
    for (const k of Object.keys(M)) if (M[k]) console.log('  ' + k);
    console.log(M['comunidad>admin'] ? 'RESULTADO: comunidad PUEDE cambiar la contraseña del admin general (AGUJERO)' : 'RESULTADO: comunidad NO puede cambiar la contraseña del admin general');
    process.exit(0);
  }

  // ---------- el agujero ----------
  t('comunidad NO cambia la contraseña del admin general', M['comunidad>admin'] === false);
  for (const b of ['depositor', 'withdrawer', 'comunidad', 'publisher_admin', 'rol_nuevo']) t('comunidad NO cambia la contraseña de una cuenta ' + b, M['comunidad>' + b] === false);
  t('comunidad SÍ la de un cliente (igual que depositor: "funciona como un depositor")', M['comunidad>user'] === true);
  // ---------- lo de siempre ----------
  for (const b of ROLES) t('admin general: puede con ' + b, M['admin>' + b] === true);
  t('depositor: solo clientes', M['depositor>user'] === true && ROLES.filter((b) => b !== 'user').every((b) => M['depositor>' + b] === false));
  t('withdrawer: ninguna', ROLES.every((b) => M['withdrawer>' + b] === false));
  t('publisher_admin y cliente no llegan a la ruta (adminMiddleware)', ROLES.every((b) => M['publisher_admin>' + b] === false && M['user>' + b] === false));
  t('un rol que no existe hoy nace SIN permiso', ROLES.every((b) => M['rol_nuevo>' + b] === false));
  // matriz completa: exactamente estos SÍ
  const yes = Object.keys(M).filter((k) => M[k]).sort().join(' ');
  const expected = ROLES.map((b) => 'admin>' + b).concat(['depositor>user', 'comunidad>user']).sort().join(' ');
  t('matriz completa: solo el admin general (todas) + depositor / comunidad (clientes)', yes === expected);
  // efectos
  let W = world(), call = build(W, ROUTE), r = await call('comunidad', 'admin');
  t('rechazo sin efectos: 403, la cuenta no se guarda, sin mensaje ni sincronización', r.code === 403 && W.users.t_admin._saves === 0 && W.users.t_admin.password === 'vieja' && W.msgs.length === 0 && W.synced.length === 0);
  W = world(); call = build(W, ROUTE); r = await call('comunidad', 'user');
  t('cliente: se guarda, se le avisa por chat y se sincroniza con la plataforma (como antes)', r.code === 200 && W.users.t_user._saves === 1 && W.msgs.length === 1 && W.synced.join() === 't_user');
  W = world(); call = build(W, ROUTE); r = await call('admin', 'depositor');
  t('admin general sobre staff: solo local (sin mensaje ni sincronización), como antes', r.code === 200 && W.users.t_depositor.password === 'nueva123' && W.msgs.length === 0 && W.synced.length === 0);

  // ---------- CONTROL DE MUTACIÓN: la regla vieja ----------
  const m1 = ROUTE.replace("if (adminRole !== 'admin' && adminRole !== 'depositor' && adminRole !== 'comunidad') {", "if (adminRole === 'withdrawer') {")
    .replace("if (adminRole !== 'admin' && user.role !== 'user') {", "if (adminRole === 'depositor' && user.role !== 'user') {");
  t('mutación 1 aplicada (regla vieja: lista de prohibidos)', m1 !== ROUTE && m1.split("adminRole === 'withdrawer'").length === 2);
  const Mm = await matrix(m1);
  t('mutación detectada — con la regla vieja, comunidad cambia la contraseña del admin general', Mm['comunidad>admin'] === true && Mm['comunidad>depositor'] === true);
  const m2 = ROUTE.replace("if (adminRole !== 'admin' && user.role !== 'user') {", 'if (false) {');
  t('mutación 2 aplicada', m2 !== ROUTE);
  const Mm2 = await matrix(m2);
  t('mutación detectada — sin el límite "solo clientes", depositor y comunidad cambian cuentas del panel', Mm2['depositor>admin'] === true && Mm2['comunidad>admin'] === true);

  // ---------- estructura ----------
  t('la ruta no decide por lista de prohibidos', !/adminRole === 'withdrawer'/.test(ROUTE) && !/adminRole === 'depositor' && user\.role/.test(ROUTE));
  t('reset-password (la otra ruta que cambia claves ajenas) sigue siendo solo del admin general', /app\.post\('\/api\/admin\/users\/:id\/reset-password', authMiddleware, adminMiddleware, async \(req, res\) => \{\s*\n\s*try \{\s*\n[^\n]*\n\s*if \(req\.user\.role !== 'admin'\) \{/.test(srv));

  console.log(bad ? `\n${bad} FALLARON (${ok} OK)` : `CAMBIO DE CONTRASEÑA DESDE EL PANEL (#236) OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
