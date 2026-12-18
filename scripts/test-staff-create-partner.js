// #255: el alta de un jugador desde el panel (admin / publicista) va directo a jugaygana.io cuando la tilde está prendida.
// Sin node_modules: se recorta la función de server.js y se corre con dobles.
const fs = require('fs'); const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
let ok = 0, bad = 0; const t = (n, c, x) => { if (c) { ok++; console.log('  ✓ ' + n); } else { bad++; console.log('  ✗ ' + n, x === undefined ? '' : JSON.stringify(x)); } };
const a = src.indexOf('async function _staffCreateOnPartner'); const b = src.indexOf('// Lo que necesita la PWA para el botón del casino', a);
const st = { on: true, create: null, lookup: null, calls: [] };
const plat = { isValidPartnerUsername: (u) => /^[A-Za-z0-9_]{3,18}$/.test(u), teamForUsername: (u) => (u.toLowerCase().startsWith('tri') ? 'TRIBET' : 'general') };
const girox = { errToString: (e) => String(e || ''), createPlatformUser: async (x) => { st.calls.push(['create', x.username, x.loose]); if (st.create instanceof Error) throw st.create; return st.create; }, lookupPlayer: async (u) => { st.calls.push(['lookup', u]); return st.lookup; } };
const _newUsersOnPartner = async () => st.on;
const warns = []; const logger = { warn: (m) => warns.push(m), info() {} };
const fn = new Function('plat', 'girox', '_newUsersOnPartner', 'logger', src.slice(a, b) + '\nreturn _staffCreateOnPartner;')(plat, girox, _newUsersOnPartner, logger);
(async () => {
  st.on = false; let r = await fn('TriJuan123', 'clave123', { link: 'any' });
  t('tilde apagada ⇒ alta de siempre, no se llama a la plataforma', r.on === false && st.calls.length === 0, r);
  st.on = true; st.create = { success: true };
  r = await fn('TriJuan123', 'clave123', { link: 'empty' });
  t('creado en jugaygana.io ⇒ nace como usuario de la nueva, en su equipo', r.ok && r.fields.platform === 'partner' && r.fields.partnerTeam === 'TRIBET' && r.fields.partnerPasswordSynced === true && r.fields.jugayganaSyncStatus === 'not_applicable' && !r.linked, r);
  t('se manda sin `loose` si el nombre es normal', st.calls.some((c) => c[0] === 'create' && c[2] !== true));
  // #259: un nombre con punto se le MANDA a la plataforma (loose) y el cartel trae SU respuesta
  { const prev = st.create; st.calls = []; st.create = { success: false, httpStatus: 422, error: 'El usuario solo puede tener letras, números y guion bajo.' };
    r = await fn('con.punto', 'clave123', { link: 'any' });
    t('nombre con punto ⇒ se PRUEBA en la plataforma y se muestra su rechazo', r.on && !r.ok && r.status === 400 && st.calls.length === 1 && st.calls[0][2] === true && /rechazó/.test(r.error) && /guion bajo/.test(r.error), r);
    st.calls = []; st.create = { success: true };
    r = await fn('con.punto', 'clave123', { link: 'any' });
    t('nombre con punto que la plataforma ACEPTA ⇒ creado', r.on && r.ok && r.fields.platform === 'partner', r);
    st.calls = []; r = await fn('con espacio', 'clave123', { link: 'any' });
    t('nombre que ni se puede mandar (espacio) ⇒ rechazado sin llamar', r.on && !r.ok && r.status === 400 && st.calls.length === 0, r);
    st.calls = []; r = await fn('normal_1', 'clave123', { link: 'any' });
    t('nombre normal ⇒ sin loose', st.calls[0] && st.calls[0][2] === false, st.calls);
    st.create = prev; }
  st.create = { success: false, error: 'timeout', httpStatus: null };
  r = await fn('TriJuan123', 'clave123', { link: 'any' });
  t('plataforma caída ⇒ 503, no se crea nada', !r.ok && r.status === 503 && !r.fields, r);
  st.create = new Error('boom'); r = await fn('TriJuan123', 'clave123', { link: 'any' });
  t('excepción ⇒ 503', !r.ok && r.status === 503, r);
  st.create = { success: false, error: 'password too weak', httpStatus: 400 }; r = await fn('TriJuan123', 'clave123', { link: 'any' });
  t('rechazo de la plataforma ⇒ 400 con su motivo', !r.ok && r.status === 400 && /password too weak/.test(r.error), r);
  st.create = { success: false, alreadyExists: true, httpStatus: 422 };
  st.lookup = { state: 'not_found' }; r = await fn('TriJuan123', 'clave123', { link: 'any' });
  t('ya existe bajo otro agente ⇒ rechazado (admin)', !r.ok && r.status === 400 && /otro agente/.test(r.error), r);
  st.lookup = { state: 'found', player: { balance: 5000 } }; r = await fn('TriJuan123', 'clave123', { link: 'any' });
  t('ya existe en su equipo ⇒ el admin lo vincula; la clave se replica al entrar', r.ok && r.linked && r.fields.partnerPasswordSynced === false, r);
  t('el vínculo queda en el registro con quién lo hizo', warns.length === 1 && /VINCULÓ a TriJuan123/.test(warns[0]), warns);
  r = await fn('TriJuan123', 'clave123', { link: 'empty' });
  t('ya existe con saldo ⇒ el publicista NO lo puede tomar', !r.ok && r.status === 400, r);
  st.lookup = { state: 'found', player: { balance: 0 } }; r = await fn('TriJuan123', 'clave123', { link: 'empty' });
  t('ya existe en $0 (alta que quedó a medias) ⇒ el publicista lo termina', r.ok && r.linked, r);
  st.lookup = { state: 'found', player: { balance: 0, bonusLocked: 500 } }; r = await fn('TriJuan123', 'clave123', { link: 'empty' });
  t('en $0 pero con bono trabado ⇒ el publicista NO lo puede tomar', !r.ok && r.status === 400, r);
  st.lookup = { state: 'found', player: { balance: 9 } }; r = await fn('TriJuan123', 'clave123', {});
  t('sin permiso de vincular ⇒ no vincula', !r.ok, r);
  st.lookup = { state: 'error' }; r = await fn('TriJuan123', 'clave123', { link: 'any' });
  t('ya existe pero no se pudo mirar ⇒ 503, no se vincula a ciegas', !r.ok && r.status === 503, r);
  // Las tres rutas del panel lo llaman ANTES de crear el usuario local y no siguen si falla.
  const routes = [["app.post('/api/users', authMiddleware", "app.put('/api/users/:id'"], ["app.post('/api/admin/users', authMiddleware", '// GESTIÓN DE COMANDOS'], ["app.post('/api/admin/publisher-admin/create-user'", "app.post('/api/admin/publisher-admins'"]];
  for (const [x, y] of routes) {
    const i = src.indexOf(x), j = src.indexOf(y, i), blk = src.slice(i, j);
    const c = blk.indexOf('_staffCreateOnPartner('), g = blk.indexOf('if (_pp.on && !_pp.ok) return res.status(_pp.status)'), u = blk.indexOf('User.create(');
    t(`${x.slice(10, 50)}: plataforma primero, corte si falla, después el usuario`, i > 0 && c > 0 && g > c && u > g && /\.\.\.\(_pp\.on \? _pp\.fields : \{\}\)/.test(blk) && !/link: 'any' \}/.test(blk), { c, g, u });
    t(`${x.slice(10, 50)}: con la tilde prendida no crea en la JUGAYGANA vieja`, !/syncUserToPlatform|createUserAsPublisher/.test(blk) || /!_pp\.on\) \{\n\s+jugaygana\.syncUserToPlatform|_pp\.on \? async \(\) => \{\} : async/.test(blk));
  }
  console.log(`${ok} OK · ${bad} fallas`); process.exit(bad ? 1 : 0);
})();
