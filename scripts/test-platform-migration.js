/**
 * Test EN FRÍO del motor de mudanza (#197) — sin DB, sin red, sin node_modules.
 * Simula las dos plataformas y la base en memoria y corre src/services/platform.js real.
 *   node scripts/test-platform-migration.js
 */
const Module = require('module');
const path = require('path');

// ---------- mini "Mongo" en memoria ----------
function match(doc, f) {
  return Object.keys(f || {}).every((k) => {
    const c = f[k];
    if (k === '$or') return c.some((x) => match(doc, x));
    const v = doc[k];
    if (c instanceof RegExp) return c.test(String(v || ''));
    if (c && typeof c === 'object' && !(c instanceof Date)) {
      return Object.keys(c).every((op) => {
        if (op === '$ne') return v !== c.$ne && !(c.$ne === null && v === undefined);
        if (op === '$lt') return v != null && v < c.$lt;
        if (op === '$lte') return v != null && v <= c.$lte;
        if (op === '$gte') return v != null && v >= c.$gte;
        if (op === '$gt') return v != null && v > c.$gt; // #226
        if (op === '$not') return !match(doc, { [k]: c.$not });
        if (op === '$in') return c.$in.includes(v);
        if (op === '$nin') return !c.$nin.includes(v === undefined ? null : v); // #226 (auditoría)
        throw new Error('op no soportado ' + op);
      });
    }
    return (v === undefined ? null : v) === c;
  });
}
function apply(doc, u, inserting) {
  if (u.$set) Object.assign(doc, u.$set);
  if (u.$inc) for (const k of Object.keys(u.$inc)) doc[k] = (doc[k] || 0) + u.$inc[k];
  if (u.$max) for (const k of Object.keys(u.$max)) if (doc[k] == null || doc[k] < u.$max[k]) doc[k] = u.$max[k]; // #226
  if (inserting && u.$setOnInsert) Object.assign(doc, u.$setOnInsert);
  if (!u.$set && !u.$inc && !u.$setOnInsert && !u.$max) Object.assign(doc, u);
  doc.updatedAt = new Date();
}
function q(val) { const o = { select: () => o, lean: () => o, sort: () => o, limit: () => o, then: (a, b) => Promise.resolve(val).then(a, b), catch: (b) => Promise.resolve(val).catch(b) }; return o; }
function model() {
  const rows = [];
  return {
    rows,
    findOne: (f) => q(rows.find((d) => match(d, f)) || null),
    find: (f) => q(rows.filter((d) => match(d, f))),
    countDocuments: async (f) => rows.filter((d) => match(d, f)).length,
    aggregate: async () => [],
    updateOne: (f, u, o) => { let d = rows.find((x) => match(x, f)); let ins = false; if (!d && o && o.upsert) { d = {}; rows.push(d); ins = true; for (const k of Object.keys(f)) if (typeof f[k] !== 'object') d[k] = f[k]; } if (d) apply(d, u, ins); return q({ matchedCount: d ? 1 : 0 }); },
    findOneAndUpdate: (f, u, o) => { let d = rows.find((x) => match(x, f)); let ins = false; if (!d && o && o.upsert) { d = {}; rows.push(d); ins = true; } if (d) apply(d, u, ins); return q(d || null); }
  };
}
const User = model(), Config = model(), PM = model();
// #226: el paso e del tick (candados sin dueño) pagina con `.limit()` sobre User: acá, y solo acá, el tope se respeta.
{ const _uf = User.find; User.find = (f) => { const all = User.rows.filter((d) => match(d, f)); let n = Infinity; const o = { select: () => o, lean: () => o, sort: () => o, limit: (k) => { n = k; return o; }, then: (a, b) => Promise.resolve(all.slice(0, n)).then(a, b), catch: (b) => Promise.resolve(all.slice(0, n)).catch(b) }; return o; }; void _uf; }

// ---------- plataformas simuladas ----------
const old = { bal: {}, withdrawMode: 'ok', calls: [], pass: {}, passMode: 'ok' };
const neu = { bal: {}, refs: {}, depositMode: 'ok', exists: new Set(), calls: [], createdWith: {}, opKeys: [] };
let resolver = null;
async function keyOf(u) { const k = resolver ? await resolver(u) : null; return k || 'KEY_GENERAL'; }
const jugaygana = {
  errToString: (e) => (typeof e === 'string' ? e : JSON.stringify(e || '')),
  withdrawFromUser: async (u, amt) => {
    old.calls.push(['withdraw', u, amt]);
    if (old.withdrawMode === 'ambiguous') return { success: false, ambiguous: true, error: 'HTML' };
    if (old.withdrawMode === 'fail') return { success: false, error: 'rechazado' };
    old.bal[u] -= amt; return { success: true, data: { transfer_id: 'T1' } };
  },
  depositToUser: async (u, amt) => { old.calls.push(['deposit', u, amt]); old.bal[u] = (old.bal[u] || 0) + amt; return { success: true, data: {} }; },
  creditUserBalance: async (u, amt) => { old.calls.push(['credit', u, amt]); old.bal[u] = (old.bal[u] || 0) + amt; return { success: true, data: {} }; }
};
const jugayganaMovements = {
  getUserBalance: async (u) => ({ success: true, balance: old.bal[u] || 0, username: u }),
  getUserBalanceWithRetry: async (u) => ({ success: true, balance: old.bal[u] || 0, username: u }),
  makeBonus: async () => ({ success: true }), getUserMovements: async () => ({ success: true })
};
const girox = {
  setKeyResolver: (fn) => { resolver = fn; },
  isEnabled: () => true, errToString: (e) => String(e || ''), getPlayUrl: () => 'https://jugaygana.io',
  // cada key solo ve a los jugadores creados con ella (igual que la plataforma real)
  lookupPlayer: async (u) => { const k = await keyOf(u); if (k === 'pk_sin_resolver') return { state: 'error', error: '401' }; return (neu.exists.has(u) && (neu.createdWith[u] || 'KEY_GENERAL') === k) ? { state: 'found', player: { balance: neu.bal[u] || 0 } } : { state: 'not_found' }; },
  createPlatformUser: async ({ username }) => { if (neu.exists.has(username)) return { success: false, alreadyExists: true, error: 'tomado' }; neu.exists.add(username); neu.createdWith[username] = await keyOf(username); return { success: true }; },
  depositToUser: async (u, amt, d, ref) => {
    neu.calls.push(['deposit', u, amt, ref]); neu.opKeys.push([u, await keyOf(u)]);
    if (neu.depositMode === 'down') return { success: false, error: 'timeout', httpStatus: null };
    if (neu.depositMode === 'nofunds') return { success: false, error: 'sin fichas', code: 'insufficient_funds', httpStatus: 422 };
    if (neu.refs[ref]) return { success: true, duplicate: true, data: { transfer_id: ref } };
    neu.refs[ref] = amt; neu.bal[u] = (neu.bal[u] || 0) + amt; return { success: true, data: { transfer_id: ref } };
  },
  withdrawFromUser: async (u, amt, d, ref) => { neu.calls.push(['withdraw', u, amt, ref]); return { success: false, error: 'boom', httpStatus: 503 }; },
  creditGift: async (u, amt, o) => { neu.calls.push(['gift', u, amt, o.reference, o.rolloverX, o.ignoreGlobalRollover]); neu.bal[u] = (neu.bal[u] || 0) + amt; return { success: true, data: {}, rolloverApplied: o.rolloverX }; },
  creditUserBalance: async (u, amt, ref) => { neu.calls.push(['credit', u, amt, ref]); neu.bal[u] = (neu.bal[u] || 0) + amt; return { success: true, data: {} }; },
  getUserBalance: async (u) => ({ success: true, username: u, balance: neu.bal[u] || 0, available: neu.bal[u] || 0 }),
  getUserBalanceWithRetry: async (u) => ({ success: true, username: u, balance: neu.bal[u] || 0, available: neu.bal[u] || 0 })
};

const txWorld = { has: [], fail: false }; // #258: cargas / retiros registrados (rastro de vida en la vieja)
const stubs = {
  uuid: { v4: () => 'u' + Math.random().toString(36).slice(2) },
  [path.resolve(__dirname, '../src/utils/logger.js')]: { info() {}, warn() {}, error() {}, debug() {} },
  [path.resolve(__dirname, '../jugaygana.js')]: jugaygana,
  [path.resolve(__dirname, '../jugaygana-movements.js')]: jugayganaMovements,
  [path.resolve(__dirname, '../src/services/jugayganaService.js')]: {
    changeUserPasswordAsAdmin: async (u, p) => { old.calls.push(['password', u]); if (old.passMode === 'fail') return { success: false, error: 'IP bloqueada / HTML' }; old.pass[u] = p; return { success: true }; }
  },
  [path.resolve(__dirname, '../src/services/referralRevenueService.js')]: {},
  [path.resolve(__dirname, '../src/services/giroxService.js')]: girox,
  [path.resolve(__dirname, '../src/models/User.js')]: User,
  [path.resolve(__dirname, '../src/models/Config.js')]: Config,
  [path.resolve(__dirname, '../src/models/PlatformMigration.js')]: PM,
  [path.resolve(__dirname, '../src/models/Transaction.js')]: { findOne: (q) => ({ select: () => ({ lean: async () => { if (txWorld.fail) throw new Error('db'); const ids = (q.$or || []).map((x) => x.userId || x.username); return txWorld.has.some((n) => ids.includes(n)) ? { _id: 1 } : null; } }) }) }
};
const origResolve = Module._resolveFilename, origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (stubs[request]) return stubs[request];
  let resolved = null; try { resolved = origResolve.call(Module, request, parent, ...rest); } catch (_) {}
  if (resolved && stubs[resolved]) return stubs[resolved];
  return origLoad.call(Module, request, parent, ...rest);
};
const plat = require('../src/services/platform');
const alerts = []; plat.setHooks({ alert: async (t) => alerts.push(t), note: async () => {} });

let fails = 0;
function ok(cond, name) { console.log((cond ? '  ✅ ' : '  ❌ ') + name); if (!cond) fails++; }
function addUser(name, oldBal, inNew = true) {
  const u = { id: 'id-' + name, username: name, usernameLower: name, role: 'user', platform: 'jugaygana', platformMigrating: false, jugayganaUserId: 7 };
  User.rows.push(u); old.bal[name] = oldBal; if (inNew) neu.exists.add(name); return u;
}
const U = (n) => User.rows.find((x) => x.username === n);
const M = (n) => PM.rows.find((x) => x.username === n);
async function cfg(patch) { await plat.saveMigrationConfig(patch, 'test'); }

(async () => {
  console.log('1) Mudanza APAGADA: todo sigue en la vieja');
  addUser('ana', 5000);
  let r = await plat.migrateUser('id-ana');
  ok(r.status === 'skip' && U('ana').platform === 'jugaygana', 'no se muda');
  r = await plat.depositToUser('ana', 1000, 'x', 7);
  ok(r.success && old.bal.ana === 6000 && neu.calls.length === 0, 'la carga va a la vieja y la nueva ni se toca');

  console.log('2) Modo lista: solo los de la lista');
  addUser('beto', 300);
  await cfg({ mode: 'list', usernames: ['ana'] });
  r = await plat.migrateUser('id-beto');
  ok(r.status === 'skip' && U('beto').platform === 'jugaygana', 'beto (fuera de la lista) no se muda');
  r = await plat.migrateUser('id-ana');
  ok(r.status === 'done' && U('ana').platform === 'partner', 'ana se muda');
  ok(old.bal.ana === 0 && neu.bal.ana === 6000, 'el saldo pasó entero: vieja 0, nueva 6000');
  ok(M('ana').reference === 'vip-mig-id-ana-r1' && U('ana').platformMigrating === false, 'reference fija y candado liberado');
  r = await plat.depositToUser('ana', 500, 'x', 7, { reference: 'vip-hg-abc' });
  ok(r.success && neu.bal.ana === 6500 && old.bal.ana === 0, 'la carga siguiente ya entra en la nueva');
  r = await plat.migrateUser('id-ana');
  ok(r.status === 'done' && neu.bal.ana === 6500, 'repetir la mudanza no mueve nada');

  console.log('3) Modo todos: se muda al cargar');
  await cfg({ mode: 'all' });
  r = await plat.depositToUser('beto', 1000, 'x', 7);
  ok(r.success && U('beto').platform === 'partner' && neu.bal.beto === 1300 && old.bal.beto === 0, 'beto: saldo trasladado (300) + carga (1000) en la nueva');

  console.log('4) Tope $200.000');
  addUser('rico', 250000);
  r = await plat.migrateUser('id-rico');
  ok(r.status === 'held' && r.reason === 'cap' && old.bal.rico === 250000 && !neu.bal.rico, 'frenado, no se movió nada');
  ok(U('rico').platformMigrating === false && alerts.some((a) => /rico/.test(a) && /aprobaci/.test(a)), 'sin candado y con aviso');
  r = await plat.depositToUser('rico', 1000, 'x', 7);
  ok(r.success && old.bal.rico === 251000, 'mientras tanto sigue operando en la vieja');
  r = await plat.migrateUser('id-rico', { force: true, by: 'admin' });
  ok(r.status === 'done' && neu.bal.rico === 251000 && old.bal.rico === 0, 'aprobado por el admin: se muda con todo');

  console.log('5) No existe en la nueva');
  addUser('nuevo', 100, false);
  await cfg({ createMissing: false });
  r = await plat.migrateUser('id-nuevo');
  ok(r.status === 'held' && r.reason === 'not_in_new' && old.bal.nuevo === 100, 'con "crear" apagado: espera la copia, no se movió nada');
  await cfg({ createMissing: true });
  r = await plat.migrateUser('id-nuevo', { force: true });
  ok(r.status === 'done' && neu.exists.has('nuevo') && neu.bal.nuevo === 100 && old.bal.nuevo === 0, 'con "crear" prendido: se crea y se le pasa el saldo');

  console.log('6) Ya tiene saldo en la nueva');
  addUser('doble', 400); neu.bal.doble = 400;
  r = await plat.migrateUser('id-doble');
  ok(r.status === 'held' && r.reason === 'new_has_balance' && old.bal.doble === 400 && neu.bal.doble === 400, 'frenado: no se duplica el saldo');

  console.log('7) Retiro AMBIGUO en la vieja');
  addUser('dudoso', 900); old.withdrawMode = 'ambiguous';
  const before = neu.calls.length;
  r = await plat.migrateUser('id-dudoso');
  ok(r.status === 'review' && neu.calls.length === before, 'queda en revisión y NO se carga nada en la nueva');
  ok(U('dudoso').platform === 'jugaygana' && U('dudoso').platformMigrating === true, 'sigue en la vieja y con candado mientras se verifica solo (#201)');
  r = await plat.migrateUser('id-dudoso');
  ok(r.status === 'review' && old.calls.filter((c) => c[0] === 'withdraw' && c[1] === 'dudoso').length === 1, 'no se reintenta sola');
  const al0 = alerts.length;
  old.bal.dudoso = 400; // el saldo cambió: no se puede saber solo
  await plat.migrationTick();
  ok(M('dudoso').status === 'review' && U('dudoso').platformMigrating === true && alerts.length === al0, 'saldo distinto dentro de la ventana: sigue verificando, sin molestar a nadie todavía');
  M('dudoso').reviewAutoUntil = new Date(Date.now() - 1000);
  await plat.migrationTick();
  ok(M('dudoso').status === 'review' && U('dudoso').platformMigrating === false && alerts.length === al0 + 1 && !M('dudoso').reviewAutoUntil, 'terminada la ventana sin certeza: se suelta el candado y se avisa a una persona');
  // otro usuario: el saldo quedó intacto → el retiro no se hizo → se cancela sola y se reintenta
  addUser('dudoso2', 600);
  r = await plat.migrateUser('id-dudoso2');
  ok(r.status === 'review' && old.bal.dudoso2 === 600, 'dudoso2: retiro dudoso, saldo intacto en la vieja');
  await plat.migrationTick();
  // #226 (A2): UNA lectura intacta ya no cancela (el retiro puede estar por aterrizar): se anota y se espera la segunda.
  ok(M('dudoso2').status === 'review' && U('dudoso2').platformMigrating === true && !!M('dudoso2').reviewIntactAt, '#226: UNA lectura con el saldo intacto NO cancela: sigue en revisión con candado y anota la primera lectura');
  await plat.migrationTick();
  ok(M('dudoso2').status === 'review' && U('dudoso2').platformMigrating === true, '#226: otra lectura intacta enseguida (menos de 5 min) tampoco cancela');
  M('dudoso2').reviewIntactAt = new Date(Date.now() - plat._internals.REVIEW_INTACT_GAP_MS - 1000);
  await plat.migrationTick();
  ok(M('dudoso2').status === 'failed' && U('dudoso2').platformMigrating === false && !neu.bal.dudoso2, 'saldo intacto → la mudanza se CANCELA sola (sin persona, sin plata movida)');
  ok(M('dudoso2').wdFailBalance === 600 && M('dudoso2').wdFailAmount === 600 && !M('dudoso2').reviewIntactAt, '#226: al cancelar queda la MEMORIA del retiro dudoso (saldo 600, monto 600)');
  old.withdrawMode = 'ok'; M('dudoso2').updatedAt = new Date(Date.now() - 3600000);
  r = await plat.migrateUser('id-dudoso2');
  ok(r.status === 'done' && neu.bal.dudoso2 === 600 && old.bal.dudoso2 === 0, 'y en su próxima entrada se muda bien');
  old.withdrawMode = 'ambiguous';
  old.withdrawMode = 'ok'; old.bal.dudoso = 0; // el admin verificó: el retiro SÍ se había hecho
  r = await plat.resolveReview('id-dudoso', { withdrawn: true, by: 'admin' });
  ok(r.ok && U('dudoso').platform === 'partner' && neu.bal.dudoso === 900, 'el admin confirma el retiro → se cargan los 900 en la nueva');

  console.log('8) La nueva no responde después de retirar');
  addUser('caido', 700); neu.depositMode = 'down';
  r = await plat.migrateUser('id-caido');
  ok(r.status === 'deposit_pending' && old.bal.caido === 0 && !neu.bal.caido, 'retirado de la vieja, carga pendiente');
  ok(U('caido').platformMigrating === true && U('caido').platform === 'jugaygana', 'usuario con candado');
  r = await plat.depositToUser('caido', 100, 'x', 7);
  ok(!r.success && r.code === 'migrating' && old.bal.caido === 0, 'una carga en el medio se rechaza (no va a ninguna plataforma)');
  const b = await plat.getUserBalance('caido');
  ok(b.success && b.balance === 700, 'el cliente sigue viendo sus 700');
  neu.depositMode = 'ok';
  PM.rows.find((x) => x.username === 'caido').lockedAt = new Date(Date.now() - 120000);
  await plat.migrationTick();
  ok(U('caido').platform === 'partner' && neu.bal.caido === 700 && U('caido').platformMigrating === false, 'el reintento automático lo termina');
  ok(new Set(neu.calls.filter((c) => c[1] === 'caido').map((c) => c[3])).size === 1, 'siempre con la MISMA reference');

  console.log('9) La nueva sin fichas → pausa automática');
  addUser('sinfichas', 50); neu.depositMode = 'nofunds';
  r = await plat.migrateUser('id-sinfichas');
  const c9 = await plat.getMigrationConfig({ fresh: true });
  ok(r.status === 'deposit_pending' && !!c9.pausedTeams.default && c9.paused === false, 'se frena SOLO ese equipo (General)');
  addUser('otro', 10);
  r = await plat.migrateUser('id-otro');
  ok(r.status === 'skip' && old.bal.otro === 10, 'no se empieza ninguna mudanza nueva en ese equipo');
  neu.depositMode = 'ok';
  PM.rows.find((x) => x.username === 'sinfichas').lockedAt = new Date(Date.now() - 120000);
  await plat.migrationTick();
  ok(U('sinfichas').platform === 'partner' && neu.bal.sinfichas === 50, 'la pendiente entra sola cuando hay fichas');

  await cfg({ pausedTeams: {} });
  console.log('10) Error transitorio de la nueva = AMBIGUO para los callers');
  r = await plat.withdrawFromUser('ana', 100, 'x', 7, { reference: 'vip-payout-1' });
  ok(!r.success && r.ambiguous === true, 'un 503 se informa como ambiguous (no se reintenta ni se libera la reserva)');

  console.log('11) Usuario sin saldo');
  await cfg({ paused: false });
  addUser('cero', 0);
  r = await plat.migrateUser('id-cero');
  ok(r.status === 'done' && U('cero').platform === 'partner' && !old.calls.some((c) => c[1] === 'cero'), 'se muda sin mover plata');

  console.log('12) EQUIPOS: cada usuario se crea con la key de su equipo');
  plat.setTeams([{ id: 'tA', name: 'ATOMIC', prefixes: ['ato'], key: 'KEY_ATOMIC' }, { id: 'tB', name: 'ATOMIC VIP', prefixes: ['atovip'], key: 'KEY_VIP' }, { id: 'tC', name: 'SINKEY', prefixes: ['zz'], key: null }]);
  ok(plat.teamForUsername('AtoJuan299') === 'tA' && plat.teamForUsername('atovip_1') === 'tB' && plat.teamForUsername('pedro') === 'default', 'el inicio elige el equipo (gana el más largo; sin coincidencia → General)');
  addUser('atojuan299', 10560, false);
  r = await plat.migrateUser('id-atojuan299');
  ok(r.status === 'done' && neu.createdWith.atojuan299 === 'KEY_ATOMIC', 'atojuan299 se crea con la key de ATOMIC');
  ok(neu.bal.atojuan299 === 10560 && old.bal.atojuan299 === 0 && U('atojuan299').partnerTeam === 'tA', 'se le pasan los $10.560 y queda fijo en ATOMIC');
  ok(neu.opKeys.filter((x) => x[0] === 'atojuan299').every((x) => x[1] === 'KEY_ATOMIC'), 'la carga del traslado se firmó con la key de ATOMIC');
  r = await plat.depositToUser('atojuan299', 500, 'x', 7, { reference: 'vip-hg-zz1' });
  ok(r.success && neu.opKeys[neu.opKeys.length - 1][1] === 'KEY_ATOMIC' && neu.bal.atojuan299 === 11060, 'sus cargas siguientes también');
  plat.setTeams([{ id: 'tA', name: 'ATOMIC', prefixes: ['otro'], key: 'KEY_ATOMIC' }]);
  r = await plat.depositToUser('atojuan299', 100, 'x', 7, { reference: 'vip-hg-zz2' });
  ok(r.success && neu.opKeys[neu.opKeys.length - 1][1] === 'KEY_ATOMIC', 'aunque después cambie la tabla de inicios, sigue con SU key');
  plat.setTeams([{ id: 'tA', name: 'ATOMIC', prefixes: ['ato'], key: 'KEY_ATOMIC' }, { id: 'tC', name: 'SINKEY', prefixes: ['zz'], key: null }]);
  addUser('pedro77', 200, false);
  r = await plat.migrateUser('id-pedro77');
  ok(r.status === 'done' && neu.createdWith.pedro77 === 'KEY_GENERAL' && U('pedro77').partnerTeam === 'default', 'sin inicio reconocido → key general');
  addUser('zzluis', 300, false);
  r = await plat.migrateUser('id-zzluis');
  ok(r.status === 'held' && r.reason === 'team_no_key' && old.bal.zzluis === 300 && !neu.exists.has('zzluis'), 'equipo sin key cargada: frenado, no se movió nada');
  addUser('atorepe', 400, false); neu.exists.add('atorepe'); neu.createdWith.atorepe = 'KEY_GENERAL';
  r = await plat.migrateUser('id-atorepe');
  ok(r.status === 'held' && r.reason === 'foreign' && old.bal.atorepe === 400, 'el nombre ya existe en otro equipo: frenado, no se movió nada');

  console.log('13) Un equipo sin fichas no frena a los demás');
  addUser('atosinfichas', 80, false); neu.depositMode = 'nofunds';
  r = await plat.migrateUser('id-atosinfichas');
  const c13 = await plat.getMigrationConfig({ fresh: true });
  ok(r.status === 'deposit_pending' && !!c13.pausedTeams.tA && !c13.pausedTeams.default, 'se frena ATOMIC, no General');
  neu.depositMode = 'ok';
  addUser('maria', 60, false);
  r = await plat.migrateUser('id-maria');
  ok(r.status === 'done' && neu.bal.maria === 60, 'un usuario de General se muda igual');
  addUser('atootro', 70, false);
  r = await plat.migrateUser('id-atootro');
  ok(r.status === 'skip' && old.bal.atootro === 70, 'otro de ATOMIC espera');

  console.log('14) Botón del casino');
  let pc = await plat.prepareCasino('id-atojuan299');
  ok(pc.partner === true && pc.pending === false, 'mudado → entra directo a la nueva');
  addUser('casinero', 900, false);
  pc = await plat.prepareCasino('id-casinero');
  ok(pc.partner === true && neu.bal.casinero === 900 && old.bal.casinero === 0, 'sin mudar → se muda al tocar el botón y recién ahí entra');
  pc = await plat.prepareCasino('id-zzluis');
  ok(pc.partner === false && pc.pending === false, 'frenado → se le abre la página vieja, donde sigue su saldo');

  console.log('15) #198 Cierre de la cuenta VIEJA (clave al azar en JUGAYGANA)');
  await new Promise((r) => setTimeout(r, 20)); // deja correr los cierres en segundo plano de las mudanzas anteriores
  const pw = old.pass.ana;
  ok(typeof pw === 'string' && pw.length === 20 && /^[A-Za-z0-9]+$/.test(pw) && pw !== 'ana', 'a ana (ya mudada) se le puso una clave al azar en la vieja');
  ok(M('ana').oldLocked === true && !!M('ana').oldLockedAt, 'queda marcada como cuenta vieja cerrada');
  ok(!User.rows.some((u) => u.password === pw) && !PM.rows.some((m) => Object.values(m).includes(pw)), 'la clave al azar NO se guarda en ningún lado');
  ok(!Object.keys(old.pass).some((u) => U(u) && U(u).platform !== 'partner'), 'solo se cierran cuentas de usuarios ya mudados');
  // apagado: no se cierra
  await cfg({ mode: 'all', paused: false, pausedTeams: {}, lockOldAccount: false });
  addUser('lock1', 100);
  r = await plat.migrateUser('id-lock1');
  await new Promise((r) => setTimeout(r, 20)); await plat.migrationTick();
  ok(r.status === 'done' && !old.pass.lock1 && !M('lock1').oldLocked, 'con el interruptor apagado se muda pero la vieja queda abierta');
  // se prende: el tick cierra a los que quedaron abiertos
  await cfg({ lockOldAccount: true });
  await plat.migrationTick();
  ok(!!old.pass.lock1 && M('lock1').oldLocked === true, 'al prenderlo, el tick cierra a los ya mudados que quedaron abiertos');
  // JUGAYGANA falla: la mudanza termina igual y se reintenta después
  old.passMode = 'fail';
  addUser('lock2', 200);
  r = await plat.migrateUser('id-lock2');
  await new Promise((r) => setTimeout(r, 20));
  ok(r.status === 'done' && U('lock2').platform === 'partner' && neu.bal.lock2 === 200, 'si JUGAYGANA falla al cambiar la clave, la mudanza queda hecha igual');
  ok(M('lock2').oldLocked !== true && M('lock2').oldLockAttempts === 1 && /HTML/.test(M('lock2').oldLockError || ''), 'queda abierta con el error y el intento contado');
  const n0 = old.calls.filter((c) => c[0] === 'password' && c[1] === 'lock2').length;
  await plat.migrationTick();
  ok(old.calls.filter((c) => c[0] === 'password' && c[1] === 'lock2').length === n0, 'no reintenta antes de la espera (backoff)');
  old.passMode = 'ok';
  M('lock2').oldLockNextAt = new Date(Date.now() - 1000);
  await plat.migrationTick();
  ok(M('lock2').oldLocked === true, 'pasada la espera, el tick la cierra');
  // botón del panel (force) y usuario no mudado
  addUser('nomud', 50); // nunca se mudó (no hay PlatformMigration done)
  r = await plat.lockOldAccount('id-nomud', { force: true });
  ok(!r.ok && !old.pass.nomud, 'a un usuario NO mudado no se le toca la cuenta vieja (ni forzando)');
  r = await plat.lockOldAccount('id-lock2', { force: true, by: 'admin' });
  ok(r.ok, 'el botón del panel vuelve a cerrar aunque ya esté cerrada');

  console.log('16) #201 Plata que aparece en la vieja después de mudar: se traslada sola');
  old.passMode = 'ok'; neu.depositMode = 'ok'; old.withdrawMode = 'ok';
  await cfg({ mode: 'all', paused: false, pausedTeams: {}, capARS: 200000 });
  addUser('resi1', 1000);
  r = await plat.migrateUser('id-resi1');
  ok(r.status === 'done' && neu.bal.resi1 === 1000 && M('resi1').oldRecheckCount === 0, 'mudado; primera revisión programada');
  ok(M('resi1').oldRecheckAt - Date.now() < 11 * 60 * 1000, 'la primera revisión es a los 10 minutos (no a la hora)');
  old.bal.resi1 = 350; // apuesta que pagó después
  M('resi1').oldRecheckAt = new Date(Date.now() - 1000);
  await plat.migrationTick();
  ok(old.bal.resi1 === 0 && neu.bal.resi1 === 1350, 'el residuo pasó solo: vieja 0, nueva 1350');
  ok(M('resi1').residualPhase === null && M('resi1').residualMoved === 350 && M('resi1').residualRef === 'vip-mig-id-resi1-r2', 'queda registrado con reference propia (r2)');
  // residuo con la nueva caída: queda retirado y se reintenta con la misma reference
  old.bal.resi1 = 200; neu.depositMode = 'down';
  M('resi1').oldRecheckAt = new Date(Date.now() - 1000);
  await plat.migrationTick();
  ok(old.bal.resi1 === 0 && neu.bal.resi1 === 1350 && M('resi1').residualPhase === 'withdrawn' && M('resi1').residualAmount === 200, 'nueva caída: retirado de la vieja, pendiente de cargar (persistido)');
  r = await plat.moveOldResidual('id-resi1', 'admin');
  ok(!r.ok && old.calls.filter((c) => c[0] === 'withdraw' && c[1] === 'resi1').length === 3, 'mientras está pendiente NO se retira de nuevo en la vieja');
  neu.depositMode = 'ok';
  M('resi1').residualAt = new Date(Date.now() - 60000);
  await plat.migrationTick();
  ok(neu.bal.resi1 === 1550 && M('resi1').residualPhase === null && M('resi1').residualMoved === 550, 'cuando la nueva vuelve, el tick lo carga (una sola vez)');
  M('resi1').residualPhase = 'withdrawn'; M('resi1').residualAmount = 200; M('resi1').residualRef = 'vip-mig-id-resi1-r3'; M('resi1').residualAt = new Date(Date.now() - 60000);
  await plat.migrationTick();
  ok(neu.bal.resi1 === 1550, 'repetir la misma reference no duplica la plata');
  // retiro ambiguo del residuo → queda para una persona
  old.bal.resi1 = 90; old.withdrawMode = 'ambiguous';
  r = await plat.moveOldResidual('id-resi1', 'admin');
  ok(!r.ok && r.ambiguous && M('resi1').residualPhase === 'withdrawing' && neu.bal.resi1 === 1550, 'retiro ambiguo: no se carga nada y queda a medias para revisar');
  r = await plat.moveOldResidual('id-resi1', 'admin');
  ok(!r.ok, 'a medias: no se puede lanzar otro traslado encima');
  old.withdrawMode = 'ok';
  r = await plat.resolveResidual('id-resi1', { withdrawn: false, by: 'admin' });
  ok(r.ok && M('resi1').residualPhase === null && neu.bal.resi1 === 1550, 'resuelto "NO se hizo": se libera sin cargar');
  r = await plat.moveOldResidual('id-resi1', 'admin');
  ok(r.ok && r.amount === 90 && neu.bal.resi1 === 1640 && old.bal.resi1 === 0, 'y ahora sí se traslada');
  // por encima del tope: no se mueve solo
  await cfg({ capARS: 100 });
  old.bal.resi1 = 5000; M('resi1').oldRecheckAt = new Date(Date.now() - 1000); M('resi1').oldRecheckCount = 0;
  await plat.migrationTick();
  ok(old.bal.resi1 === 5000 && M('resi1').oldResidual === 5000, 'residuo mayor al tope: no se mueve solo, queda para aprobar');
  await cfg({ capARS: 200000 });

  console.log('17) #201 Cupo de mudanzas en segundo plano');
  for (let i = 0; i < 10; i++) addUser('bg' + i, 10);
  for (let i = 0; i < 10; i++) plat.migrateInBackground('id-bg' + i, 'app_open');
  await new Promise((r) => setTimeout(r, 50));
  const bgDone = User.rows.filter((u) => /^bg\d/.test(u.username) && u.platform === 'partner').length;
  ok(bgDone === 4, 'de 10 que abren la app a la vez, se mudan 4 (el cupo); el resto en su próxima apertura (' + bgDone + ')');
  ok(User.rows.filter((u) => /^bg\d/.test(u.username) && u.platformMigrating).length === 0, 'ninguno de los que no entró queda con candado');
  plat.migrateInBackground('id-bg9', 'app_open');
  await new Promise((r) => setTimeout(r, 50));
  ok(U('bg9').platform === 'partner', 'liberado el cupo, el siguiente se muda (sin esperar el minuto de throttle)');
  r = await plat.depositToUser('bg8', 100, 'x', 7);
  ok(r.success && U('bg8').platform === 'partner' && neu.bal.bg8 === 110, 'la carga no depende del cupo: muda y carga en la nueva');

  // ======================================================================================================
  console.log('17b) #226 CARRERA de migrateUser: escrituras condicionales, latido desde el alta, sanación');
  // ======================================================================================================
  {
    await cfg({ mode: 'all', paused: false, pausedTeams: {}, capARS: 200000, createMissing: true, lockOldAccount: false });
    plat.setTeams([]); old.withdrawMode = 'ok'; neu.depositMode = 'ok';
    const I = plat._internals;
    // ganchos: correr algo "en el medio" de cada fase del proceso dueño (P1)
    const hk = { lookup: null, withdraw: null, deposit: null, balance: null };
    const fire = async (k, u) => { const f = hk[k]; if (f) { hk[k] = null; await f(u); } };
    const _lk = girox.lookupPlayer, _wd = jugaygana.withdrawFromUser, _dp = girox.depositToUser, _bl = jugayganaMovements.getUserBalanceWithRetry;
    girox.lookupPlayer = async (u) => { await fire('lookup', u); return _lk(u); };
    jugaygana.withdrawFromUser = async (u, a, ...rest) => { await fire('withdraw', u); return _wd(u, a, ...rest); };
    girox.depositToUser = async (u, a, d, ref, o) => { await fire('deposit', u); return _dp(u, a, d, ref, o); };
    jugayganaMovements.getUserBalanceWithRetry = async (u) => { await fire('balance', u); return _bl(u); };
    // la PRÓXIMA lectura "del libro entero" de ese usuario devuelve una copia VIEJA (lo que leyó P2 antes de que P1 avanzara)
    const staleOnce = (snap) => { const orig = PM.findOne; PM.findOne = (f) => { if (f && f.userId === snap.userId && Object.keys(f).length === 1) { PM.findOne = orig; return q(Object.assign({}, snap)); } return orig(f); }; };
    const wdN = (n) => old.calls.filter((c) => c[0] === 'withdraw' && c[1] === n).length;
    const dpN = (n) => neu.calls.filter((c) => c[0] === 'deposit' && c[1] === n);

    // --- A) la carrera exacta: P2 con un `prev` viejo (libro recién nacido: running, check, SIN lockedAt) en CADA fase de P1
    addUser('rc1', 1000);
    const seen = {};
    const p2 = (phase) => async () => {
      // 1) P2 por el camino real, con la lectura vieja "running sin latido" (lo que dejaba el upsert de antes)
      staleOnce({ userId: 'id-rc1', username: 'rc1', status: 'running', phase: 'check', lockedAt: null, updatedAt: new Date(), startedAt: new Date() });
      const a = await plat.migrateUser('id-rc1', { trigger: 'casino' });
      // 2) P2 con lectura vieja Y latido vencido (11 min): intenta reclamar; el latido real es otro → no lo logra
      staleOnce({ userId: 'id-rc1', username: 'rc1', status: 'running', phase: 'check', lockedAt: new Date(Date.now() - 11 * 60000), updatedAt: new Date(Date.now() - 11 * 60000) });
      const b = await plat.migrateUser('id-rc1', { trigger: 'app_open' });
      // 3) peor caso: alguien llega a "recuperar colgada" con la copia vieja en la mano
      const book = M('rc1').status + '/' + M('rc1').phase, lock = U('rc1').platformMigrating;
      const c = await I._recoverStale({ userId: 'id-rc1', username: 'rc1', status: 'running', phase: 'check', lockedAt: null });
      seen[phase] = { a: a.status, b: b.status, c: c.status, book, lock, bookAfterC: M('rc1').status + '/' + M('rc1').phase, lockAfterC: U('rc1').platformMigrating };
    };
    hk.withdraw = p2('withdrawing'); hk.deposit = p2('depositing');
    r = await plat.migrateUser('id-rc1', { trigger: 'casino' });
    ok(seen.withdrawing && seen.withdrawing.a === 'busy' && seen.withdrawing.b === 'busy' && seen.withdrawing.book === 'running/withdrawing' && seen.withdrawing.lock === true,
      'P2 con lectura vieja mientras P1 RETIRA: busy, el libro sigue running/withdrawing y el candado puesto :: ' + JSON.stringify(seen.withdrawing));
    ok(seen.withdrawing && seen.withdrawing.c === 'review' && seen.withdrawing.bookAfterC === 'review/withdrawing' && seen.withdrawing.lockAfterC === true, '_recoverStale con copia vieja (dice "check") mientras P1 retira: relee la fase (withdrawing) → revisión CON candado, NUNCA "failed"');
    ok(seen.depositing && seen.depositing.c !== 'failed' && /deposit_pending\/withdrawn|running\/depositing/.test(seen.depositing.bookAfterC) && seen.depositing.lockAfterC === true, '_recoverStale con copia vieja mientras P1 carga: no escribe "failed" ni suelta el candado :: ' + JSON.stringify(seen.depositing));
    ok(seen.depositing && seen.depositing.a === 'busy' && seen.depositing.b === 'busy' && seen.depositing.lock === true && /running\/(depositing|withdrawn)|deposit_pending\/withdrawn/.test(seen.depositing.book),
      'P2 con lectura vieja mientras P1 CARGA: busy, nada pisado, candado puesto :: ' + JSON.stringify(seen.depositing));
    ok(r.status === 'done' && wdN('rc1') === 1 && dpN('rc1').length === 1 && old.bal.rc1 === 0 && neu.bal.rc1 === 1000 && U('rc1').platform === 'partner' && U('rc1').platformMigrating === false && M('rc1').status === 'done',
      'P1 termina igual: UN retiro, UNA carga, saldo exacto, libro done, sin candado :: ' + JSON.stringify({ r: r.status, wd: wdN('rc1'), dp: dpN('rc1').length, old: old.bal.rc1, neu: neu.bal.rc1 }));

    // --- B) P2 con lectura vieja mientras P1 está en `check` (todavía no movió plata)
    addUser('rc2', 2000);
    let sb = null;
    hk.lookup = async () => {
      staleOnce({ userId: 'id-rc2', username: 'rc2', status: 'running', phase: 'check', lockedAt: null, updatedAt: new Date() });
      const a = await plat.migrateUser('id-rc2', { trigger: 'casino' });
      sb = { a: a.status, book: M('rc2').status + '/' + M('rc2').phase, lock: U('rc2').platformMigrating };
    };
    r = await plat.migrateUser('id-rc2', { trigger: 'casino' });
    ok(sb && sb.a === 'busy' && sb.book === 'running/check' && sb.lock === true, 'P2 con lectura vieja (running SIN lockedAt, recién escrito) en fase check: busy — ya no lo "recupera"');
    ok(r.status === 'done' && wdN('rc2') === 1 && dpN('rc2').length === 1 && neu.bal.rc2 === 2000 && old.bal.rc2 === 0, 'y P1 muda normal: un retiro, una carga');
    ok(!!M('rc2').lockedAt, 'el libro nace con latido (lockedAt) desde el alta');

    // --- C) a P1 lo dan por colgado (legítimo: latido vencido) mientras sigue vivo en `check` → P1 NO retira
    addUser('rc3', 3000);
    let sc = null;
    hk.balance = async () => {
      M('rc3').lockedAt = new Date(Date.now() - 11 * 60000); // P1 estuvo 11 min sin dar señales
      const a = await plat.migrateUser('id-rc3', { trigger: 'app_open' }); // P2 lo reclama y lo recupera
      sc = { a: a.status, book: M('rc3').status + '/' + M('rc3').phase, lock: U('rc3').platformMigrating };
    };
    r = await plat.migrateUser('id-rc3', { trigger: 'casino' });
    ok(sc && sc.a === 'failed' && sc.book === 'failed/check' && sc.lock === false, 'colgada de verdad en fase check: el que la reclama la deja fallida y suelta el candado (no había plata en tránsito)');
    ok(r.status === 'busy' && wdN('rc3') === 0 && old.bal.rc3 === 3000 && M('rc3').status === 'failed' && M('rc3').phase === 'check',
      'P1, al despertar, NO retira: su paso a "withdrawing" es condicional y no matchea → busy, saldo intacto en la vieja :: ' + JSON.stringify({ r: r.status, wd: wdN('rc3'), old: old.bal.rc3 }));
    M('rc3').updatedAt = new Date(Date.now() - 3600000);
    r = await plat.migrateUser('id-rc3');
    ok(r.status === 'done' && wdN('rc3') === 1 && neu.bal.rc3 === 3000, 'en su próxima entrada se muda bien (un solo retiro en total)');

    // --- D) _failSoft / _hold condicionales: si el libro ya no está en running/check no escriben ni sueltan el candado
    addUser('rc4', 400);
    hk.lookup = async () => { Object.assign(M('rc4'), { status: 'deposit_pending', phase: 'withdrawn', amount: 400 }); }; // otro proceso lo dejó con plata en tránsito
    const _lk2 = girox.lookupPlayer; girox.lookupPlayer = async (u) => { await fire('lookup', u); return { state: 'error', error: 'timeout' }; };
    r = await plat.migrateUser('id-rc4', { force: true });
    girox.lookupPlayer = _lk2;
    ok(r.status === 'busy' && M('rc4').status === 'deposit_pending' && M('rc4').phase === 'withdrawn' && U('rc4').platformMigrating === true,
      '_failSoft sobre un libro que otro dejó con plata en tránsito: NO escribe "failed" y NO suelta el candado :: ' + JSON.stringify({ r: r.status, st: M('rc4').status, lock: U('rc4').platformMigrating }));
    await cfg({ createMissing: false });
    addUser('rc5', 500, false);
    hk.lookup = async () => { Object.assign(M('rc5'), { status: 'running', phase: 'withdrawing', amount: 500 }); };
    r = await plat.migrateUser('id-rc5');
    await cfg({ createMissing: true });
    ok(r.status === 'busy' && M('rc5').status === 'running' && M('rc5').phase === 'withdrawing' && U('rc5').platformMigrating === true, '_hold igual: no frena ni suelta el candado sobre un libro en tránsito');

    // --- E) SANACIÓN: failed + withdrawn (lo que dejó la carrera) → nunca de cero
    const hurt = (name, bal, book) => { const u = addUser(name, bal); PM.rows.push(Object.assign({ id: 'pm-' + name, userId: u.id, username: name, round: 1, attempts: 0, team: 'default', lockedAt: new Date(Date.now() - 3600000), updatedAt: new Date(Date.now() - 3600000) }, (book.phase === 'withdrawn' || book.phase === 'depositing') && !book.noWdAt ? { withdrawnAt: new Date(Date.now() - 3600000) } : {}, book)); return u; };
    hurt('san1', 0, { status: 'failed', phase: 'withdrawn', amount: 2000, oldBalance: 2000, reference: 'vip-mig-id-san1-r1', lastError: 'mudanza interrumpida antes de mover plata' });
    const nSan = () => alerts.filter((a) => /SANADA/.test(a)).length;
    let al = nSan();
    r = await plat.migrateUser('id-san1', { trigger: 'app_open' });
    ok(r.status === 'done' && neu.bal.san1 === 2000 && wdN('san1') === 0 && U('san1').platform === 'partner' && U('san1').platformMigrating === false && dpN('san1').length === 1 && dpN('san1')[0][3] === 'vip-mig-id-san1-r1',
      'failed + withdrawn al volver a entrar: se CARGAN los 2000 ya retirados (misma reference), sin retirar de nuevo ni arrancar de cero :: ' + JSON.stringify({ r: r.status, neu: neu.bal.san1, wd: wdN('san1') }));
    ok(nSan() === al + 1 && alerts.some((a) => /SANADA/.test(a) && /san1/.test(a)), 'avisa UNA vez');
    hurt('san2', 0, { status: 'failed', phase: 'withdrawn', amount: 700, oldBalance: 700, reference: 'vip-mig-id-san2-r1' });
    hurt('san3', 0, { status: 'held', phase: 'depositing', amount: 300, oldBalance: 300, reference: 'vip-mig-id-san3-r1', reason: 'cap' });
    hurt('san4', 900, { status: 'failed', phase: 'withdrawing', amount: 900, oldBalance: 900, reference: 'vip-mig-id-san4-r1' });
    al = nSan();
    await plat.migrationTick();
    ok(M('san2').status === 'done' && neu.bal.san2 === 700 && M('san3').status === 'done' && neu.bal.san3 === 300 && U('san2').platform === 'partner' && U('san3').platform === 'partner',
      'el TICK sana solo a los que todavía no volvieron a entrar (failed/held + withdrawn/depositing → cargados)');
    ok(M('san4').status === 'review' && U('san4').platformMigrating === true && wdN('san4') === 0 && !neu.bal.san4, 'failed + withdrawing → REVISIÓN con candado (no se sabe si el retiro salió): nada cargado, nada retirado');
    ok(nSan() === al + 3, 'una alerta por cada uno');
    al = nSan();
    await plat.migrationTick();
    ok(nSan() === al && M('san4').status === 'review' && U('san4').platformMigrating === true && !!M('san4').reviewIntactAt, '#226: siguiente vuelta: no repite alertas; san4 con el saldo intacto → primera lectura anotada, todavía en revisión con candado');
    M('san4').reviewIntactAt = new Date(Date.now() - plat._internals.REVIEW_INTACT_GAP_MS - 1000);
    await plat.migrationTick();
    ok(nSan() === al && M('san4').status === 'failed' && M('san4').phase === 'check' && U('san4').platformMigrating === false, 'siguiente vuelta: no repite alertas; san4 tenía el saldo intacto en la vieja → verificado solo, vuelve a "failed/check" sin candado');
    ok(M('san4').wdFailBalance === 900 && M('san4').wdFailAmount === 900, '#226: san4 cancelada con la memoria del retiro (900 / 900)');
    // con la plata en tránsito y jugaygana.io caída: queda pendiente CON candado
    hurt('san5', 0, { status: 'failed', phase: 'withdrawn', amount: 150, oldBalance: 150, reference: 'vip-mig-id-san5-r1' });
    neu.depositMode = 'down';
    r = await plat.migrateUser('id-san5');
    ok(r.status === 'deposit_pending' && M('san5').status === 'deposit_pending' && U('san5').platformMigrating === true && wdN('san5') === 0, 'sanación con jugaygana.io caída: carga pendiente CON candado (la reintenta el tick)');
    neu.depositMode = 'ok'; M('san5').lockedAt = new Date(Date.now() - 120000); M('san5').depositClaimAt = null;
    await plat.migrationTick();
    ok(M('san5').status === 'done' && neu.bal.san5 === 150, 'y entra sola cuando vuelve');

    // --- E2) #226 (propio de este repo, libros de PRODUCCIÓN del motor anterior): failed + withdrawn con la memoria `wdFail*`
    // puesta (un tercer intento pidió su propio retiro y reescribió el monto) o sin `withdrawnAt` ⇒ NO se carga solo: persona.
    hurt('leg1', 0, { status: 'failed', phase: 'withdrawn', amount: 800, oldBalance: 800, reference: 'vip-mig-id-leg1-r1', wdFailBalance: 800, wdFailAmount: 800 });
    hurt('leg2', 0, { status: 'failed', phase: 'withdrawn', amount: 500, oldBalance: 500, reference: 'vip-mig-id-leg2-r1', noWdAt: true });
    hurt('leg3', 0, { status: 'failed', phase: 'withdrawn', amount: 0, oldBalance: 0, reference: 'vip-mig-id-leg3-r1', noWdAt: true });
    const nHand = () => alerts.filter((a) => /RESOLVER A MANO/.test(a)).length;
    al = nHand();
    r = await plat.migrateUser('id-leg1', { trigger: 'app_open' });
    ok(r.status === 'review' && M('leg1').status === 'review' && M('leg1').reviewAutoUntil == null && !neu.bal.leg1 && wdN('leg1') === 0 && dpN('leg1').length === 0 && U('leg1').platformMigrating !== true && U('leg1').platform !== 'partner',
      'libro viejo failed+withdrawn CON memoria de un retiro rechazado (monto no asegurado): revisión a mano, nada cargado, nada retirado, sin candado');
    await plat.migrationTick();
    ok(M('leg2').status === 'review' && M('leg2').reviewAutoUntil == null && !neu.bal.leg2 && dpN('leg2').length === 0, 'libro viejo failed+withdrawn SIN `withdrawnAt`: el tick lo manda a revisión a mano, nada cargado');
    ok(M('leg3').status === 'done' && U('leg3').platform === 'partner' && dpN('leg3').length === 0, 'libro viejo failed+withdrawn con monto 0 (no hubo retiro): se termina de mudar sin mover plata');
    ok(nHand() === al + 2, 'un aviso "RESOLVER A MANO" por cada uno (y no se repite) :: ' + (nHand() - al));
    await plat.migrationTick();
    ok(nHand() === al + 2 && M('leg1').status === 'review' && M('leg2').status === 'review', 'las vueltas siguientes del tick no los tocan ni repiten el aviso');
    r = await plat.migrateUser('id-leg1', { trigger: 'deposit' });
    ok(r.status === 'review' && wdN('leg1') === 0 && !neu.bal.leg1, 'mientras esté en revisión ese usuario no se muda de cero');
    r = await plat.resolveReview('id-leg1', { withdrawn: true, by: 'admin' });
    ok(r.ok && M('leg1').status === 'done' && neu.bal.leg1 === 800 && dpN('leg1').length === 1 && dpN('leg1')[0][3] === 'vip-mig-id-leg1-r1' && wdN('leg1') === 0, 'la persona responde "sí se hizo" ⇒ se cargan los 800 con la misma reference, sin retirar de nuevo');

    // --- E3) #226 (auditoría, H2): libro `failed`/`held` en fase `check` que CONSERVA un retiro ya anotado (`withdrawnAt` + monto o id):
    // la otra cara de la carrera del motor anterior. NO se re-muda con $0: revisión a mano, nunca carga sola.
    hurt('rs1', 0, { status: 'failed', phase: 'check', amount: 900, oldBalance: 900, reference: 'vip-mig-id-rs1-r1', withdrawnAt: new Date(Date.now() - 3600000), oldTransferId: 'T-rs1' });
    hurt('rs2', 0, { status: 'held', phase: 'check', reason: 'cap', amount: 600, oldBalance: 600, reference: 'vip-mig-id-rs2-r1', withdrawnAt: new Date(Date.now() - 3600000) });
    hurt('rs3', 0, { status: 'failed', phase: 'check', amount: 0, oldBalance: 0, reference: 'vip-mig-id-rs3-r1', withdrawnAt: new Date(Date.now() - 3600000) }); // monto 0 y sin id: no hubo retiro
    hurt('rs4', 0, { status: 'failed', phase: 'check', amount: 700, oldBalance: 700, reference: 'vip-mig-id-rs4-r1', withdrawnAt: new Date(Date.now() - 3600000), oldTransferId: 'T-rs4' });
    U('rs4').platform = 'partner'; // ya mudado (su carga entró): no se toca
    hurt('rs5', 400, { status: 'failed', phase: 'check', amount: 400, oldBalance: 400, wdFailBalance: 400, wdFailAmount: 400 }); // rechazo normal, sin `withdrawnAt`
    ok(plat._internals._isResetAfterWithdraw(M('rs1')) && plat._internals._isResetAfterWithdraw(M('rs2')) && !plat._internals._isResetAfterWithdraw(M('rs3')) && !plat._internals._isResetAfterWithdraw(M('rs5')), 'H2: huella = failed/held + check + withdrawnAt + (monto o id del retiro); monto 0 sin id o sin withdrawnAt NO');
    al = nHand();
    r = await plat.migrateUser('id-rs1', { trigger: 'app_open' });
    ok(r.status === 'review' && M('rs1').status === 'review' && M('rs1').reviewAutoUntil == null && M('rs1').healSeenAt && wdN('rs1') === 0 && dpN('rs1').length === 0 && U('rs1').platform !== 'partner' && U('rs1').platformMigrating !== true,
      'H2: al volver a entrar NO se re-muda con $0: revisión a mano, sin retirar ni cargar, sin candado (antes: "done" por $0 y el retiro perdido) :: ' + JSON.stringify({ r: r.status, st: M('rs1').status }));
    await plat.migrationTick();
    ok(M('rs2').status === 'review' && M('rs2').healSeenAt && dpN('rs2').length === 0, 'H2: el tick manda a revisión a mano al que no volvió a entrar (también desde `held`)');
    ok(M('rs4').status === 'failed' && M('rs4').healSeenAt && dpN('rs4').length === 0, 'H2: usuario ya mudado ⇒ no se toca (queda marcado para no revisarlo en cada vuelta)');
    ok(nHand() === al + 2, 'H2: un aviso "RESOLVER A MANO" por cada uno :: ' + (nHand() - al));
    const aRs = alerts.filter((a) => /RESOLVER A MANO/.test(a) && /@rs1/.test(a)).pop() || '';
    ok(/T-rs1/.test(aRs) && /"SÍ se hizo"/.test(aRs) && /"NO se hizo"/.test(aRs) && /Mudar ahora/.test(aRs) && /NO respondas "sí se hizo"/.test(aRs) && !/cargale ESE monto a mano en jugaygana\.io y respondé "no se hizo"/.test(aRs),
      'H3: el aviso trae los pasos en un solo orden coherente (otro monto ⇒ "NO se hizo" → Mudar ahora → carga manual; nunca "sí se hizo")');
    await plat.migrationTick();
    ok(nHand() === al + 2 && M('rs1').status === 'review', 'H2: las vueltas siguientes no repiten el aviso');
    r = await plat.migrateUser('id-rs3', { trigger: 'app_open' });
    ok(r.status === 'done' && dpN('rs3').length === 0, 'H2: monto 0 y sin id de retiro (no hubo retiro) ⇒ se muda normal');
    r = await plat.migrateUser('id-rs5', { force: true });
    ok(r.status === 'done' && neu.bal.rs5 === 400, 'H2: un rechazo normal (sin `withdrawnAt`) sigue su camino de siempre');
    // H3: "NO se hizo" en la revisión a mano ⇒ BALANCE_DROPPED con TEXTO PROPIO (no manda a responder "sí se hizo" sin más)
    r = await plat.resolveReview('id-rs1', { withdrawn: false, by: 'jefe' });
    ok(!r.ok && r.code === 'BALANCE_DROPPED' && r.healManual === true && /RESOLVER A MANO/.test(r.error) && /OTRO monto/.test(r.error) && /Mudar ahora/.test(r.error) && !/Solo si estás seguro de que NO figura/.test(r.error) && /NO se hizo/.test(r.confirmText || ''),
      'H3: BALANCE_DROPPED de la revisión a mano con texto propio y coherente con el aviso :: ' + r.error);
    r = await plat.resolveReview('id-rs1', { withdrawn: false, by: 'jefe', confirmDropped: true });
    ok(r.ok && M('rs1').status === 'failed' && M('rs1').phase === 'check' && /resuelta por jefe/.test(M('rs1').lastError) && U('rs1').platformMigrating !== true, 'H3: confirmado ⇒ vuelve a "failed" con la constancia de quién la resolvió');
    ok(!(Number(M('rs1').wdFailAmount) > 0) && !(Number(M('rs1').wdFailBalance) > 0), 'L1: "NO se hizo" en la revisión a mano NO deja memoria de retiro que "puede aterrizar tarde" (el retiro ya se había hecho) :: ' + JSON.stringify({ a: M('rs1').wdFailAmount, b: M('rs1').wdFailBalance }));
    al = nHand();
    await plat.migrationTick();
    ok(M('rs1').status === 'failed' && nHand() === al, 'H2: ya resuelta a mano ⇒ el tick NO la vuelve a mandar a revisión (marca `healSeenAt`)');
    r = await plat.migrateUser('id-rs1', { force: true });
    ok(r.status === 'done' && U('rs1').platform === 'partner' && dpN('rs1').length === 0 && M('rs1').oldTransferId === 'T-rs1', 'H3: después se muda normal (con $0; el monto real lo carga la persona a mano)');
    let sR = await plat.migrationSuspects();
    ok(!sR.suspects.some((x) => x.username === 'rs1') && sR.resolvedByHand >= 1, 'H3: ya terminada NO queda como sospecha fuerte para siempre (cuenta en "resueltas a mano") :: ' + JSON.stringify({ rbh: sR.resolvedByHand }));
    // libro reseteado que NO guarda el monto (0) pero sí el id del retiro: a mano, y el aviso no ofrece "sí se hizo"
    hurt('rs7', 0, { status: 'failed', phase: 'check', amount: 0, oldBalance: 0, reference: 'vip-mig-id-rs7-r1', withdrawnAt: new Date(Date.now() - 3600000), oldTransferId: 'T-rs7' });
    r = await plat.migrateUser('id-rs7', { trigger: 'app_open' });
    const aRs7 = alerts.filter((x) => /RESOLVER A MANO/.test(x) && /@rs7/.test(x)).pop() || '';
    ok(r.status === 'review' && U('rs7').platform !== 'partner' && /NO guarda el monto/.test(aRs7) && /NO respondas "sí se hizo"/.test(aRs7) && !/exactamente/.test(aRs7), 'H2: sin monto en el libro pero con id de retiro ⇒ revisión a mano con pasos propios (sin opción "sí se hizo")');
    r = await plat.resolveReview('id-rs7', { withdrawn: true, by: 'jefe' });
    ok(!r.ok && r.code === 'HEAL_NO_AMOUNT' && M('rs7').status === 'review' && dpN('rs7').length === 0 && U('rs7').platform !== 'partner', 'L2: revisión a mano SIN monto ⇒ "sí se hizo" se rechaza (no termina "done" por $0 escondiendo la pérdida) :: ' + JSON.stringify(r));
    // la revisión NORMAL (retiro dudoso) conserva su texto de siempre
    old.withdrawMode = 'ambiguous'; addUser('rs6', 1000);
    r = await plat.migrateUser('id-rs6', { force: true });
    old.bal.rs6 = 0; M('rs6').reviewAutoUntil = null;
    r = await plat.resolveReview('id-rs6', { withdrawn: false, by: 'jefe' });
    ok(!r.ok && r.code === 'BALANCE_DROPPED' && !r.healManual && /respondé "sí se hizo"/.test(r.error), 'H3: la revisión común (retiro dudoso) conserva el texto genérico');
    r = await plat.resolveReview('id-rs6', { withdrawn: true, by: 'jefe' });
    old.withdrawMode = 'ok';
    // "sí se hizo" en la revisión a mano del H2 ⇒ carga el monto del libro con la misma reference
    r = await plat.resolveReview('id-rs2', { withdrawn: true, by: 'jefe' });
    ok(r.ok && M('rs2').status === 'done' && neu.bal.rs2 === 600 && dpN('rs2').length === 1 && dpN('rs2')[0][3] === 'vip-mig-id-rs2-r1' && wdN('rs2') === 0, 'H2: "sí se hizo" ⇒ se cargan los 600 con la misma reference, sin retirar de nuevo');

    // --- F) excepciones: el `catch` decide por lo que hizo ESTE proceso
    addUser('ex1', 100);
    const _lk3 = girox.lookupPlayer; girox.lookupPlayer = async () => { throw new Error('boom lookup'); };
    r = await plat.migrateUser('id-ex1', { force: true });
    girox.lookupPlayer = _lk3;
    ok(r.status === 'failed' && M('ex1').status === 'failed' && M('ex1').phase === 'check' && U('ex1').platformMigrating === false && old.bal.ex1 === 100, 'excepción antes de mover plata: fallida, sin candado, saldo intacto');
    addUser('ex2', 250);
    const _wd3 = jugaygana.withdrawFromUser; jugaygana.withdrawFromUser = async () => { throw new Error('socket hang up'); };
    r = await plat.migrateUser('id-ex2', { force: true });
    jugaygana.withdrawFromUser = _wd3;
    ok(r.status === 'review' && M('ex2').status === 'review' && M('ex2').phase === 'withdrawing' && U('ex2').platformMigrating === true && !neu.bal.ex2, 'excepción CON el retiro en vuelo: revisión con candado (nunca "failed"), nada cargado');
    addUser('ex3', 350);
    const _dp3 = girox.depositToUser; girox.depositToUser = async () => { throw new Error('boom deposit'); };
    r = await plat.migrateUser('id-ex3', { force: true });
    girox.depositToUser = _dp3;
    ok(r.status === 'deposit_pending' && M('ex3').status === 'deposit_pending' && M('ex3').amount === 350 && U('ex3').platformMigrating === true && old.bal.ex3 === 0, 'excepción con el retiro CONFIRMADO: carga pendiente con candado y el monto anotado');
    M('ex3').lockedAt = new Date(Date.now() - 120000); M('ex3').depositClaimAt = null;
    await plat.migrationTick();
    ok(M('ex3').status === 'done' && neu.bal.ex3 === 350, 'el tick la termina');

    // --- G) retiro confirmado aunque al dueño lo hayan dado por colgado mientras retiraba (>10 min) → la plata manda
    addUser('zb1', 800);
    hk.withdraw = async () => { await I._recoverStale({ userId: 'id-zb1' }); }; // → review (relee la fase)
    r = await plat.migrateUser('id-zb1', { force: true });
    ok(r.status === 'done' && neu.bal.zb1 === 800 && old.bal.zb1 === 0 && wdN('zb1') === 1 && dpN('zb1').length === 1, 'retiro confirmado sobre un libro que pasó a revisión en el medio: se anota y se carga (no queda plata en el aire)');
    addUser('zb2', 900);
    hk.withdraw = async () => { Object.assign(M('zb2'), { status: 'done', phase: 'done' }); }; // caso imposible en la práctica: el libro ya figura terminado
    al = alerts.length;
    r = await plat.migrateUser('id-zb2', { force: true });
    ok(r.status === 'busy' && M('zb2').status === 'done' && alerts.length === al + 1 && /CONFIRM/.test(alerts[alerts.length - 1]) && /900/.test(alerts[alerts.length - 1]) && U('zb2').platformMigrating === true,
      'retiro confirmado y el libro ya tiene otro final: NO se pisa; alerta con el monto exacto para una persona y candado puesto');

    // --- H) resolveReview(false) solo suelta el candado si de verdad sacó al libro de revisión
    hurt('rv1', 0, { status: 'deposit_pending', phase: 'withdrawn', amount: 60, reference: 'vip-mig-id-rv1-r1', depositClaimAt: new Date() }); U('rv1').platformMigrating = true;
    r = await plat.resolveReview('id-rv1', { withdrawn: false, by: 'admin' });
    ok(!r.ok && U('rv1').platformMigrating === true && M('rv1').status === 'deposit_pending', 'resolveReview("no se hizo") sobre un libro que ya no está en revisión: no toca nada, el candado queda');

    // --- I) saldo mostrado durante `withdrawing`
    addUser('pb1', 1234);
    let pb = null;
    let pbRaw = null;
    hk.withdraw = async () => { pb = await plat.getUserBalance('pb1'); pbRaw = await plat.getUserBalanceWithRetry('pb1', { rawDuringWithdraw: true }); };
    r = await plat.migrateUser('id-pb1', { force: true });
    ok(pb && pb.success && pb.balance === 1234 && pb.migrating === true && pb.available === 0 && plat.withdrawable(pb) === 0, 'durante "withdrawing" el cliente ve el saldo que se está trasladando (1234), con migrating:true y 0 retirable :: ' + JSON.stringify(pb));
    ok(pbRaw && pbRaw.success && pbRaw.migrating === true && pbRaw.platform !== 'migrating' && pbRaw.balance === 1234, 'quien confirma un descuento por saldo (rawDuringWithdraw) sigue recibiendo la lectura REAL de la vieja, marcada migrating');
    ok(r.status === 'done' && neu.bal.pb1 === 1234, 'y la mudanza termina normal');

    // --- J) RESIDUOS: misma regla
    await new Promise((x) => setTimeout(x, 20));
    old.bal.rc1 = 50; // le apareció plata en la vieja a un mudado
    hk.balance = async () => { Object.assign(M('rc1'), { residualPhase: 'claiming', residualAt: new Date() }); }; // su reclamo "venció" y lo tomó otro proceso
    let wn = wdN('rc1');
    r = await plat.moveOldResidual('id-rc1', 'admin');
    ok(!r.ok && wdN('rc1') === wn && old.bal.rc1 === 50 && M('rc1').residualPhase === 'claiming', 'residuo: si le tomaron el reclamo NO retira y no libera el reclamo del otro :: ' + JSON.stringify(r));
    Object.assign(M('rc1'), { residualPhase: null, residualAt: null });
    r = await plat.moveOldResidual('id-rc1', 'admin');
    ok(r.ok && r.amount === 50 && neu.bal.rc1 === 1050 && old.bal.rc1 === 0 && M('rc1').round === 2 && M('rc1').residualPhase === null, 'residuo normal: retiro + carga con reference r2 (camino de siempre)');
    // residuo a medias resuelto cargando a mano con la reference: el número de vuelta no se puede volver a usar
    Object.assign(M('rc1'), { residualPhase: 'withdrawing', residualAmount: 70, residualRef: 'vip-mig-id-rc1-r3', residualAt: new Date(), residualAlertedAt: null });
    r = await plat.resolveResidual('id-rc1', { withdrawn: true, by: 'admin' });
    ok(!r.ok && M('rc1').residualPhase === 'withdrawing' && neu.bal.rc1 === 1050, 'residuo con el retiro EN VUELO (recién empezado, sin aviso): todavía no se puede resolver a mano');
    M('rc1').residualAlertedAt = new Date(); // el proceso avisó que no pudo confirmar
    r = await plat.retryResidualDeposit('id-rc1', 70, 'vip-mig-id-rc1-r3');
    ok(r.ok && neu.bal.rc1 === 1120 && M('rc1').residualPhase === null && M('rc1').round === 3, 'cargado a mano con la reference r3: el libro sube la vuelta a 3 (esa reference ya se usó)');
    old.bal.rc1 = 40;
    r = await plat.moveOldResidual('id-rc1', 'admin');
    ok(r.ok && neu.bal.rc1 === 1160 && M('rc1').residualRef !== 'vip-mig-id-rc1-r3' && M('rc1').round === 4, 'el residuo siguiente sale con reference NUEVA (r4) y se acredita (antes repetía r3: "duplicado" y la plata no entraba) :: ' + JSON.stringify({ neu: neu.bal.rc1, round: M('rc1').round }));

    // --- K) reporte de daño ya hecho
    PM.rows.push({ id: 'pm-sus1', userId: 'id-sus1', username: 'sus1', status: 'done', phase: 'done', amount: 0, oldTransferId: 'T-viejo', startedAt: new Date(Date.now() - 600000), finishedAt: new Date() });
    const sus = await plat.migrationSuspects();
    ok(sus.strong >= 1 && sus.suspects.some((x) => x.username === 'sus1' && x.why === 'fuerte'), 'migrationSuspects: "done" con monto 0 y un retiro anterior anotado → sospecha fuerte');
    // (auditoría, H1) terminó CON monto pero hubo un intento anterior (el cliente pudo volver a cargar antes del reintento) → débil-monto
    PM.rows.push({ id: 'pm-sus2', userId: 'id-sus2', username: 'sus2', status: 'done', phase: 'done', amount: 5000, oldTransferId: 'T-nuevo', startedAt: new Date(Date.now() - 600000), finishedAt: new Date() });
    PM.rows.push({ id: 'pm-sus3', userId: 'id-sus3', username: 'sus3', status: 'done', phase: 'done', amount: 5000, oldTransferId: 'T-x', startedAt: new Date(Date.now() - 5000), finishedAt: new Date() });
    const sus2 = await plat.migrationSuspects({ limit: 2000 });
    ok(sus2.exhaustive === false && sus2.weakAmount >= 1 && sus2.suspects.some((x) => x.username === 'sus2' && x.why === 'débil-monto') && !sus2.suspects.some((x) => x.username === 'sus3'),
      'H1: "done" CON monto y un intento anterior (demora > 60 s) → sospecha "débil-monto"; una mudanza directa con monto no; la lista se declara NO exhaustiva');
    ok(sus2.suspects.findIndex((x) => x.why === 'débil-monto') > sus2.suspects.findIndex((x) => x.why === 'fuerte'), 'H1: las fuertes van primero');

    girox.lookupPlayer = _lk; jugaygana.withdrawFromUser = _wd; girox.depositToUser = _dp; jugayganaMovements.getUserBalanceWithRetry = _bl;
  }

  console.log('18) #201 Hallazgos de la auditoría');
  old.withdrawMode = 'fail'; neu.depositMode = 'ok';
  addUser('wdf', 800);
  r = await plat.migrateUser('id-wdf');
  ok(r.status === 'failed' && M('wdf').wdFailAmount === 800, 'la vieja "rechaza" el retiro: mudanza cancelada, queda anotado el intento');
  old.bal.wdf = 0; old.withdrawMode = 'ok'; // en realidad el retiro SÍ se había hecho
  M('wdf').updatedAt = new Date(Date.now() - 3600000);
  const depBefore = neu.calls.filter((c) => c[1] === 'wdf').length;
  r = await plat.migrateUser('id-wdf');
  ok(r.status === 'review' && U('wdf').platform === 'jugaygana' && neu.calls.filter((c) => c[1] === 'wdf').length === depBefore, 'al reintentar el saldo bajó justo ese monto → REVISIÓN, no se muda "lo que queda" (antes se perdían los 800)');
  r = await plat.resolveReview('id-wdf', { withdrawn: true, by: 'admin' });
  ok(r.ok && neu.bal.wdf === 800 && U('wdf').platform === 'partner', 'confirmado por el admin: los 800 entran en la nueva');
  // rechazo real (saldo intacto): el siguiente intento muda normal
  old.withdrawMode = 'fail'; addUser('wdf2', 300);
  await plat.migrateUser('id-wdf2');
  old.withdrawMode = 'ok'; M('wdf2').updatedAt = new Date(Date.now() - 3600000);
  r = await plat.migrateUser('id-wdf2');
  ok(r.status === 'done' && neu.bal.wdf2 === 300, 'rechazo real (saldo intacto): el reintento muda normal');
  // dos procesos terminando la misma carga a la vez
  addUser('tripl', 500); neu.depositMode = 'down';
  await plat.migrateUser('id-tripl');
  neu.depositMode = 'ok';
  const d0 = neu.calls.filter((c) => c[0] === 'deposit' && c[1] === 'tripl').length;
  const rr = await Promise.all([plat.migrateUser('id-tripl'), plat.migrateUser('id-tripl'), plat.migrateUser('id-tripl')]);
  ok(neu.calls.filter((c) => c[0] === 'deposit' && c[1] === 'tripl').length === d0 + 1 && neu.bal.tripl === 500, 'tres procesos a la vez: UNA sola carga en la nueva');
  ok(U('tripl').platform === 'partner' && U('tripl').platformMigrating === false && M('tripl').status === 'done' && rr.some((x) => x.status === 'done'), 'queda mudado y sin candado (nadie lo pisa con "pendiente")');
  // cortacorriente: 3 fallas seguidas de la nueva → no se arrancan mudanzas nuevas
  const realLookup = girox.lookupPlayer;
  girox.lookupPlayer = async () => ({ state: 'error', error: 'timeout' });
  for (const n of ['cb1', 'cb2', 'cb3', 'cb4']) addUser(n, 50);
  await plat.migrateUser('id-cb1'); await plat.migrateUser('id-cb2'); await plat.migrateUser('id-cb3');
  let lookups = 0; girox.lookupPlayer = async () => { lookups++; return { state: 'error', error: 'timeout' }; };
  r = await plat.migrateUser('id-cb4');
  ok(r.status === 'skip' && lookups === 0 && U('cb4').platformMigrating === false && old.bal.cb4 === 50, 'con la nueva caída (3 fallas seguidas) ni se intenta: el usuario sigue en la vieja intacto');
  girox.lookupPlayer = realLookup;
  r = await plat.depositToUser('cb4', 10, 'x', 7);
  ok(r.success && old.bal.cb4 === 60, 'y su carga entra normal en la vieja, sin esperar a la plataforma caída');

  // #205 Rollover por tipo de regalo
  {
    const cfg = { refund: 0, fire: 3, roulette: null };
    plat.setGiftRolloverResolver(async (flow) => { if (flow === 'boom') throw new Error('x'); return cfg[flow]; });
    const last = () => neu.calls[neu.calls.length - 1];
    r = await plat.creditUserBalance('ana', 100, 7, { reference: 'rf-1', rolloverFlow: 'refund' });
    ok(r.success && last()[0] === 'gift' && last()[4] === 0 && last()[5] === true && r.rolloverApplied === 0, 'reembolso apagado: regalo libre (x0), sin rollover global');
    r = await plat.makeBonus('ana', 50, 'fueguito', { rolloverFlow: 'fire' });
    ok(r.success && last()[0] === 'gift' && last()[4] === 3 && r.rolloverApplied === 3, 'fueguito con rollover x3');
    r = await plat.creditUserBalance('ana', 10, 7, { rolloverFlow: 'bonoAuto', rolloverX: 5 });
    ok(last()[0] === 'gift' && last()[4] === 5, 'rolloverX explícito (lote) manda sobre el flujo');
    r = await plat.creditUserBalance('ana', 10, 7, { rolloverFlow: 'roulette' });
    ok(last()[0] === 'credit', 'flujo sin valor → camino de siempre (rollover global)');
    r = await plat.creditUserBalance('ana', 10, 7, { rolloverFlow: 'boom' });
    ok(last()[0] === 'credit', 'config ilegible → rollover global (lado seguro)');
    r = await plat.creditUserBalance('ana', 10, 7, { rolloverFlow: 'fire', ignoreGlobalRollover: true });
    ok(last()[0] === 'credit', 'devolución / comisión: nunca toma el rollover del flujo');
    const oc = old.calls.length;
    r = await plat.creditUserBalance('cb4', 10, 7, { rolloverFlow: 'fire' });
    ok(r.success && old.calls.length === oc + 1 && old.calls[oc][0] === 'credit', 'usuario en la vieja: crédito de siempre (ahí no hay rollover)');
    plat.setGiftRolloverResolver(null);
  }

  // #204 Corte fijo del 1-ene-2027 (hora Argentina): un mudado deja de sumar lo jugado en la vieja.
  {
    const rrs = require('../src/services/referralRevenueService.js');
    let oldCalls = 0;
    rrs.getUserNetwinForDateRange = async () => { oldCalls++; return { success: true, totalGgr: 700, totalBets: 1000, totalWins: 300 }; };
    rrs.getUserRevenueForPeriod = async () => { oldCalls++; return { success: true, totalGgr: 700, totalBets: 1000, totalWins: 300 }; };
    const realStats = girox.getPlayerStats;
    girox.getPlayerStats = async () => ({ success: true, netwin: 200, casinoNetwin: 200, wagered: 500, payout: 300 });
    const realNow = Date.now;
    const from = new Date('2020-01-01T03:00:00Z'), to = new Date('2020-01-31T03:00:00Z'); // período anterior a la mudanza de ana
    ok(plat.OLD_NETWIN_CUTOFF_MS === Date.UTC(2027, 0, 1, 3, 0, 0), 'el corte es el 1-ene-2027 00:00 de Argentina');
    Date.now = () => plat.OLD_NETWIN_CUTOFF_MS - 1000;
    r = await plat.getUserNetwinForDateRange('ana', 7, from, to, 'monthly');
    ok(r.success && r.totalGgr === 900 && oldCalls === 1, 'antes del corte: mudado suma vieja (700) + nueva (200)');
    r = await plat.getUserRevenueForPeriod({ username: 'ana', jugayganaUserId: 7, platform: 'partner', platformMigratedAt: new Date() }, '2020-01');
    ok(r.success && r.totalGgr === 900 && oldCalls === 2, 'antes del corte: comisión de referidos también suma la vieja');
    Date.now = () => plat.OLD_NETWIN_CUTOFF_MS;
    r = await plat.getUserNetwinForDateRange('ana', 7, from, to, 'monthly');
    ok(r.success && r.totalGgr === 200 && oldCalls === 2, 'desde el corte: solo la nueva y la vieja NI SE CONSULTA');
    r = await plat.getUserRevenueForPeriod({ username: 'ana', jugayganaUserId: 7, platform: 'partner', platformMigratedAt: new Date() }, '2020-01');
    ok(r.success && r.totalGgr === 200 && oldCalls === 2, 'desde el corte: comisión de referidos solo con la nueva');
    r = await plat.getUserNetwinForDateRange('cb4', 7, from, to, 'monthly');
    ok(r.success && r.totalGgr === 700 && oldCalls === 3, 'un usuario NO mudado sigue leyendo la vieja después del corte');
    Date.now = realNow; girox.getPlayerStats = realStats;
  }

  // ------------------------------------------------------------------------------------------------
  // #226 — `jugaygana.js` REAL: retiro con `strictUnclear` (lo usa SOLO el motor de mudanza).
  // Se carga el archivo de verdad con un `axios` de mentira (sin red) y los timers acelerados.
  // ------------------------------------------------------------------------------------------------
  console.log('\n#226 retiro de la mudanza: respuesta sin formato reconocible = DUDOSA (se verifica por saldo)');
  {
    const jgPath = path.resolve(__dirname, '../jugaygana.js');
    const W = { bal: 1000, reply: null, apply: true, posts: 0, lateApplyAfterReads: 0, reads: 0 };
    const fakeAxios = { create: () => ({ post: async (url, body) => {
      const q = new URLSearchParams(String(body)); const action = q.get('action');
      if (action === 'LOGIN') return { status: 200, headers: {}, data: { token: 'tok', user: { user_id: 1 } } };
      if (action === 'ShowUsers') {
        W.reads++;
        if (W.lateApplyAfterReads && W.reads === W.lateApplyAfterReads) W.bal -= W.lateAmount;
        return { status: 200, headers: {}, data: { users: [{ user_id: 7, user_name: q.get('username'), user_balance: Math.round(W.bal * 100) }] } };
      }
      if (action === 'WithdrawMoney') {
        W.posts++;
        if (W.apply) W.bal -= Number(q.get('amount')) / 100;
        if (W.reply instanceof Error) throw W.reply;
        return { status: 200, headers: {}, data: W.reply };
      }
      throw new Error('acción no esperada ' + action);
    } }) };
    const saved = { jg: stubs[jgPath], ax: stubs.axios, pa: stubs['https-proxy-agent'], fd: stubs['form-data'], st: global.setTimeout, u: process.env.PLATFORM_USER, p: process.env.PLATFORM_PASS, log: console.log, warn: console.warn, err: console.error };
    delete stubs[jgPath]; stubs.axios = fakeAxios; stubs['https-proxy-agent'] = { HttpsProxyAgent: function () {} }; stubs['form-data'] = function () {};
    process.env.PLATFORM_USER = 'test-cajero'; process.env.PLATFORM_PASS = 'test-clave';
    let realJg;
    console.log = () => {}; console.warn = () => {}; console.error = () => {};
    try { realJg = require(jgPath); } finally { stubs[jgPath] = saved.jg; }
    global.setTimeout = (fn, ms, ...a) => saved.st(fn, 0, ...a); // las esperas de la verificación por saldo, sin esperar de verdad
    const run = async (o) => {
      Object.assign(W, { bal: 1000, reply: null, apply: true, posts: 0, lateApplyAfterReads: 0, reads: 0, lateAmount: 0 }, o);
      return realJg.withdrawFromUser('wv', 300, 'prueba', 7, o.noVerify ? {} : { strictUnclear: true });
    };
    const results = {};
    try {
      results.emptyApplied = await run({ reply: '', apply: true });
      results.emptyNot = await run({ reply: '', apply: false }); results.emptyNotPosts = W.posts;
      results.proxyApplied = await run({ reply: 'upstream connect error or disconnect/reset before headers', apply: true });
      results.proxyNot = await run({ reply: 'upstream connect error or disconnect/reset before headers', apply: false });
      results.nullApplied = await run({ reply: null, apply: true });
      results.objNoSuccess = await run({ reply: { foo: 1 }, apply: true });
      results.rejected = await run({ reply: { success: false, error: 'Insufficient balance' }, apply: false }); results.rejectedReads = W.reads;
      results.rejectedErrOnly = await run({ reply: { error: 'Insufficient balance' }, apply: false });
      results.okJson = await run({ reply: { success: true, transfer_id: 55 }, apply: true });
      // timeout con el retiro aplicado TARDE: lectura 1 = saldo previo, 2 y 3 sin cambios, en la 4 ya bajó. Con 2 lecturas estables se daría por "no hecho".
      const tmo = Object.assign(new Error('timeout of 20000ms exceeded'), { code: 'ECONNABORTED' });
      results.timeoutLate = await run({ reply: tmo, apply: false, lateApplyAfterReads: 4, lateAmount: 300 });
      results.timeoutNot = await run({ reply: tmo, apply: false }); results.timeoutNotReads = W.reads;
      // SIN la opción (todos los demás retiros): igual que siempre
      results.plainEmpty = await run({ reply: '', apply: true, noVerify: true }); results.plainEmptyReads = W.reads;
      results.plainProxy = await run({ reply: 'bad gateway', apply: false, noVerify: true });
    } finally {
      global.setTimeout = saved.st; console.log = saved.log; console.warn = saved.warn; console.error = saved.err;
      if (saved.ax === undefined) delete stubs.axios; else stubs.axios = saved.ax;
      if (saved.pa === undefined) delete stubs['https-proxy-agent']; else stubs['https-proxy-agent'] = saved.pa;
      if (saved.fd === undefined) delete stubs['form-data']; else stubs['form-data'] = saved.fd;
      if (saved.u === undefined) delete process.env.PLATFORM_USER; else process.env.PLATFORM_USER = saved.u;
      if (saved.p === undefined) delete process.env.PLATFORM_PASS; else process.env.PLATFORM_PASS = saved.p;
    }
    const R = results;
    ok(R.emptyApplied.success === true && R.emptyApplied.verifiedByBalance === true, 'cuerpo vacío + retiro aplicado → confirmado por saldo (antes: "rechazo" con la plata ya descontada)');
    ok(R.emptyNot.success === false && !R.emptyNot.ambiguous && R.emptyNotPosts === 1, 'cuerpo vacío + retiro NO aplicado → fallo limpio, sin reenviar');
    ok(R.proxyApplied.success === true && R.proxyApplied.verifiedByBalance === true, 'texto de un proxy + retiro aplicado → confirmado por saldo');
    ok(R.proxyNot.success === false && !R.proxyNot.ambiguous, 'texto de un proxy + retiro NO aplicado → fallo limpio');
    ok(R.nullApplied.success === true && R.nullApplied.verifiedByBalance === true, 'respuesta null + retiro aplicado → confirmado por saldo');
    ok(R.objNoSuccess.success === true && R.objNoSuccess.verifiedByBalance === true, 'objeto sin `success` ni `error` + retiro aplicado → confirmado por saldo');
    ok(R.rejected.success === false && !R.rejected.ambiguous && /Insufficient/.test(String(R.rejected.error)) && R.rejectedReads === 1, 'rechazo explícito (success:false) → rechazo común, sin verificar por saldo (solo la lectura previa)');
    ok(R.rejectedErrOnly.success === false && !R.rejectedErrOnly.ambiguous && /Insufficient/.test(String(R.rejectedErrOnly.error)), 'rechazo explícito (solo `error`) → rechazo común');
    ok(R.okJson.success === true && !R.okJson.verifiedByBalance && R.okJson.data.transfer_id === 55, 'respuesta OK → igual que siempre');
    ok(R.timeoutLate.success === true && R.timeoutLate.verifiedByBalance === true, 'timeout + retiro aplicado TARDE (tras 2 lecturas sin cambios) → confirmado: tras un timeout hacen falta 4 lecturas estables');
    ok(R.timeoutNot.success === false && !R.timeoutNot.ambiguous && R.timeoutNotReads === 5, 'timeout + retiro NO aplicado → fallo limpio recién a la 4ª lectura estable (1 previa + 4)');
    ok(R.plainEmpty.success === false && !R.plainEmpty.ambiguous && !R.plainEmpty.verifiedByBalance && R.plainEmpty.error === 'API Error' && R.plainEmptyReads === 1, 'SIN strictUnclear: cuerpo vacío = el resultado de siempre (no se toca el retiro común)');
    ok(R.plainProxy.success === false && R.plainProxy.error === 'API Error', 'SIN strictUnclear: texto de proxy = el resultado de siempre');
  }

  // ------------------------------------------------------------------------------------------------
  // #226 — `_deductChipsAtConfirm` REAL (recortada de server.js): para un mudado la respuesta OK de
  // jugaygana.io ya confirma el descuento, aunque la lectura de saldo posterior falle.
  // ------------------------------------------------------------------------------------------------
  console.log('\n#226 pago de un retiro: descuento confirmado por la respuesta de jugaygana.io');
  {
    const srv = require('fs').readFileSync(path.resolve(__dirname, '../server.js'), 'utf8');
    const i0 = srv.indexOf('async function _deductChipsAtConfirm(');
    const i1 = srv.indexOf('\n}\n', i0);
    ok(i0 > 0 && i1 > i0, 'se encontró _deductChipsAtConfirm en server.js');
    const src = srv.slice(i0, i1 + 3);
    const mk = (o) => {
      const S = Object.assign({ bal: 50000, wd: {}, afterFail: 1, afterNow: false, win: 0, partner: true, payout: { id: 'p1', userId: 'u1', username: 'ana', amount: 50000 }, notes: [], closed: 0, alerts: 0, tx: 0 }, o);
      const pf = S.partner ? { platform: 'partner' } : {};
      const read = () => Object.assign({ success: true, balance: S.bal, available: S.bal }, pf);
      const ctx = {
        plat: {
          withdrawable: (b) => (b && b.success ? (b.available != null ? b.available : b.balance) : null),
          getUserBalance: async () => read(),
          getUserBalanceWithRetry: async () => ((S.afterNow && S.afterFail > 0) ? (S.afterFail--, Object.assign({ success: false, error: 'timeout' }, pf)) : read()),
          withdrawFromUser: async (u, amt, d, id, o2) => {
            if (S.partner && S.wd[o2.reference]) return { success: true, duplicate: true, platform: 'partner', data: {} };
            if (S.bal < amt) return Object.assign({ success: false, code: 'insufficient_funds', error: 'x' }, pf);
            if (!S.ghost) S.bal -= amt;
            S.bal += S.win; S.wd[o2.reference] = 1; S.afterNow = true;
            return Object.assign({ success: true, data: { transfer_id: 't1' } }, pf, S.vbb ? { verifiedByBalance: true } : {});
          }
        },
        User: { findOne: async () => ({ id: 'u1', jugayganaUserId: 7 }) },
        PendingPayout: { updateOne: async (q, u) => { Object.assign(S.payout, u.$set); } },
        Transaction: { create: async () => { S.tx++; } },
        _emitAdminOnlyChatNote: async (a, b, c) => { S.notes.push(c); },
        _notifyInsufficientAndCloseChat: async () => { S.closed++; },
        _alertMoneyAmbiguous: async () => { S.alerts++; }, recordUserActivity: async () => {}, connectedUsers: new Map(), uuidv4: () => 'x',
        jugaygana: { errToString: (e) => String(e) }, logger: { info() {}, warn() {}, error() {} }
      };
      const fn = new Function(...Object.keys(ctx), src + '\nreturn _deductChipsAtConfirm;')(...Object.values(ctx));
      return { S, fn };
    };
    let t = mk({});
    let d = await t.fn(t.S.payout, { username: 'ag' });
    ok(d.ok === true && t.S.bal === 0 && t.S.payout.debitConfirmed === true && t.S.tx === 1 && t.S.closed === 0 && t.S.payout.status !== 'failed', 'MUDADO: descuento OK + la lectura de saldo posterior falla → confirmado al PRIMER intento (sin "Descuento no confirmado")');
    t = mk({ afterFail: 0, win: 30000 });
    d = await t.fn(t.S.payout, { username: 'ag' });
    ok(d.ok === true && t.S.payout.debitConfirmed === true && t.S.closed === 0, 'MUDADO: descuento OK + el cliente gana una apuesta entre las dos lecturas → confirmado igual');
    t = mk({ bal: 100 });
    d = await t.fn(t.S.payout, { username: 'ag' });
    ok(d.ok === false && d.insufficient === true && t.S.payout.status === 'cancelled' && t.S.tx === 0, 'MUDADO sin saldo: se cancela como siempre (nada cambia)');
    // JUGAYGANA vieja: el anti-fantasma por saldo NO cambia
    t = mk({ partner: false });
    d = await t.fn(t.S.payout, { username: 'ag' });
    // En ESTE repo la vieja ya tenía la regla #161: respuesta JSON OK + saldo posterior ilegible = confirmado. No cambia.
    ok(d.ok === true && t.S.payout.debitConfirmed === true && t.S.tx === 1, 'VIEJA: descuento OK (respuesta JSON) + lectura posterior falla → confirmado por la respuesta (regla #161, igual que antes)');
    t = mk({ partner: false, vbb: true });
    d = await t.fn(t.S.payout, { username: 'ag' });
    ok(d.ok === false && t.S.payout.status === 'failed' && t.S.payout.debitConfirmed === false && t.S.tx === 0, 'VIEJA: descuento confirmado solo por saldo (`verifiedByBalance`) + lectura posterior falla → sigue "Descuento no confirmado" (igual que antes)');
    t = mk({ partner: false, afterFail: 0, win: 30000 });
    d = await t.fn(t.S.payout, { username: 'ag' });
    ok(d.ok === false && t.S.payout.status === 'failed' && t.S.tx === 0, 'VIEJA: el saldo no bajó lo esperado → NO se confirma (la regla de jugaygana.io no alcanza a la vieja)');
    t = mk({ partner: false, afterFail: 0, ghost: true });
    d = await t.fn(t.S.payout, { username: 'ag' });
    ok(d.ok === false && t.S.payout.status === 'failed' && t.S.tx === 0, 'VIEJA: retiro "fantasma" (dice OK y el saldo no baja) → NO se confirma (igual que antes)');
    t = mk({ partner: false, afterFail: 0 });
    d = await t.fn(t.S.payout, { username: 'ag' });
    ok(d.ok === true && t.S.payout.debitConfirmed === true && t.S.tx === 1, 'VIEJA: descuento OK y el saldo bajó → confirmado (igual que antes)');
  }

  // ======================================================================================================
  console.log('\n19) #226 AUDITORÍA 4 — invariante completo: candado que nadie soltaba, retiro que aterriza tarde, candados sin dueño');
  // ======================================================================================================
  {
    await cfg({ mode: 'all', paused: false, pausedTeams: {}, capARS: 200000, createMissing: true, lockOldAccount: false });
    plat.setTeams([]); old.withdrawMode = 'ok'; neu.depositMode = 'ok';
    const I = plat._internals;
    const MIN = 60000; const ago = (ms) => new Date(Date.now() - ms);
    const book = (name, extra) => { const b = Object.assign({ id: 'pm-' + name, userId: 'id-' + name, username: name, status: 'running', phase: 'check', amount: 0, round: 1, attempts: 0, lockedAt: new Date(), startedAt: new Date() }, extra || {}); PM.rows.push(b); return b; };
    const lock = (name, at) => { U(name).platformMigrating = true; U(name).platformMigratingAt = at || new Date(); };
    const wds = (n) => old.calls.filter((c) => c[0] === 'withdraw' && c[1] === n).length;
    // En Mongo real una lectura `.lean()` es una FOTO; el doble de arriba devuelve la fila viva. Para probar las fichas (lo leído vs lo
    // que hay al escribir) las lecturas de User en esta sección devuelven una copia.
    const _foLive = User.findOne; User.findOne = (f) => { const d = User.rows.find((x) => match(x, f)); return q(d ? Object.assign({}, d) : null); };

    // --- A1) la escritura final `done` SE APLICA pero su respuesta se pierde (excepción): el usuario ya mudado NO queda con candado
    addUser('aa1', 1500);
    const _fu = PM.findOneAndUpdate; let thrown = 0;
    PM.findOneAndUpdate = (f, u, o) => { const res = _fu(f, u, o); if (u && u.$set && u.$set.status === 'done' && f.userId === 'id-aa1' && !thrown) { thrown++; return { then: (a, b) => Promise.reject(new Error('MongoNetworkError: respuesta perdida')).then(a, b), catch: (b) => Promise.reject(new Error('MongoNetworkError: respuesta perdida')).catch(b) }; } return res; };
    r = await plat.migrateUser('id-aa1', { force: true });
    PM.findOneAndUpdate = _fu;
    ok(thrown === 1 && M('aa1').status === 'done' && U('aa1').platform === 'partner' && neu.bal.aa1 === 1500, 'A1: la carga entró, el libro quedó "done" y la respuesta de esa escritura se perdió');
    ok(U('aa1').platformMigrating === false, 'A1: el usuario YA MUDADO no queda con candado (antes: candado para siempre) :: ' + JSON.stringify({ r, lock: U('aa1').platformMigrating }));
    ok(r.status === 'done' && r.touched === true, 'A1: y el resultado dice la verdad del libro releído (done)');
    // `_lockIfTransit`: candado SOLO si el libro releído tiene plata en tránsito, y nunca a un `partner`
    addUser('a1b', 0); book('a1b', { status: 'done', phase: 'done' });
    r = await I._lockIfTransit('id-a1b');
    ok(r.status === 'done' && U('a1b').platformMigrating === false, 'A1: libro "done" releído ⇒ NO se pone candado');
    M('a1b').status = 'failed'; M('a1b').phase = 'check';
    r = await I._lockIfTransit('id-a1b');
    ok(r.status === 'failed' && U('a1b').platformMigrating === false, 'A1: libro quieto (failed/check) ⇒ NO se pone candado');
    M('a1b').status = 'deposit_pending'; M('a1b').phase = 'withdrawn';
    r = await I._lockIfTransit('id-a1b');
    ok(r.status === 'deposit_pending' && U('a1b').platformMigrating === true, 'A1: libro con plata en tránsito ⇒ SÍ se pone candado (su dueño es el tick)');
    U('a1b').platformMigrating = false; U('a1b').platform = 'partner';
    await I._lockIfTransit('id-a1b');
    ok(U('a1b').platformMigrating === false, 'A1: a un usuario que ya es partner nunca se le pone candado, diga lo que diga el libro');
    M('a1b').status = 'done'; M('a1b').phase = 'done';
    // red de seguridad del tick: partner + candado + libro done
    lock('a1b', ago(5 * MIN));
    await plat.migrationTick();
    ok(U('a1b').platformMigrating === true, 'A1 (red del tick): un candado de menos de 10 min no se toca');
    lock('a1b', ago(11 * MIN));
    await plat.migrationTick();
    ok(U('a1b').platformMigrating === false && U('a1b').platformMigratingAt === null, 'A1 (red del tick): partner con candado de más de 10 min y libro "done" ⇒ el tick lo suelta');

    // --- A2) retiro dudoso que aterriza TARDE
    old.withdrawMode = 'ambiguous';
    addUser('aa2', 1000);
    r = await plat.migrateUser('id-aa2', { force: true });
    ok(r.status === 'review' && U('aa2').platformMigrating === true && M('aa2').reviewIntactAt == null, 'A2: retiro dudoso → revisión con candado, sin lecturas intactas todavía');
    await plat.migrationTick();
    const firstAt = M('aa2').reviewIntactAt;
    ok(M('aa2').status === 'review' && !!firstAt, 'A2: primera lectura intacta: se anota, NO se cancela');
    old.bal.aa2 = 400; // el saldo cambió entre lecturas
    await plat.migrationTick();
    ok(M('aa2').status === 'review' && M('aa2').reviewIntactAt == null && U('aa2').platformMigrating === true, 'A2: si la lectura siguiente NO está intacta, la primera deja de valer (se borra) y sigue en revisión');
    old.bal.aa2 = 1000;
    await plat.migrationTick();
    ok(M('aa2').status === 'review' && !!M('aa2').reviewIntactAt, 'A2: vuelve a verse intacto: se cuenta de nuevo desde la primera');
    M('aa2').reviewIntactAt = ago(I.REVIEW_INTACT_GAP_MS + 1000);
    await plat.migrationTick();
    ok(M('aa2').status === 'failed' && M('aa2').phase === 'check' && U('aa2').platformMigrating === false, 'A2: segunda lectura intacta 5 min después ⇒ se cancela sola y suelta el candado');
    ok(M('aa2').wdFailBalance === 1000 && M('aa2').wdFailAmount === 1000, 'A2: la cancelación deja la memoria (wdFailBalance 1000 / wdFailAmount 1000)');
    // ahora el retiro ATERRIZA (tarde) y el usuario vuelve a entrar
    old.bal.aa2 = 0; old.withdrawMode = 'ok';
    const w0 = wds('aa2'), d0 = neu.calls.length;
    r = await plat.migrateUser('id-aa2', { force: true });
    ok(r.status === 'review' && M('aa2').status === 'review' && M('aa2').amount === 1000 && M('aa2').oldBalance === 1000 && U('aa2').platformMigrating === true && U('aa2').platform === 'jugaygana',
      'A2: el retiro aterrizó tarde ⇒ la entrada siguiente NO muda "lo que queda" ($0): va a REVISIÓN por los $1.000 (antes: "done" con $0 y la plata perdida) :: ' + JSON.stringify({ r: r.status, st: M('aa2').status }));
    ok(wds('aa2') === w0 && neu.calls.length === d0, 'A2: sin retirar ni cargar nada a ciegas');
    ok(String(M('aa2').lastError || '').includes(I.WDFAIL_WARN), 'A5: el detalle de esa revisión advierte que el saldo también pudo bajar porque el cliente jugó o retiró');
    M('aa2').reviewAutoUntil = ago(1000);
    let al9 = alerts.length;
    await plat.migrationTick();
    ok(alerts.length === al9 + 1 && alerts[alerts.length - 1].includes(I.WDFAIL_WARN) && U('aa2').platformMigrating === false && M('aa2').status === 'review', 'A5: al pasar a una persona, el aviso repite la advertencia (verificar el retiro en el historial antes de responder "sí se hizo")');
    r = await plat.resolveReview('id-aa2', { withdrawn: true, by: 'admin' });
    ok(r.ok && M('aa2').status === 'done' && neu.bal.aa2 === 1000 && U('aa2').platform === 'partner' && U('aa2').platformMigrating === false, 'A2: la persona confirma el retiro ⇒ se cargan los $1.000 en la nueva');

    // resolveReview("no se hizo"): memoria con el saldo ACTUAL, y freno si el saldo ya bajó ese monto
    old.withdrawMode = 'ambiguous';
    addUser('a2b', 2000);
    r = await plat.migrateUser('id-a2b', { force: true });
    old.bal.a2b = 1700; // el cliente no pudo operar (candado), pero supongamos una apuesta que cerró en contra
    r = await plat.resolveReview('id-a2b', { withdrawn: false, by: 'admin' });
    ok(r.ok && M('a2b').status === 'failed' && M('a2b').wdFailBalance === 1700 && M('a2b').wdFailAmount === 2000 && U('a2b').platformMigrating === false, 'A2: "NO se hizo" a mano deja la memoria con el saldo de AHORA (1700) y el monto del retiro (2000)');
    old.withdrawMode = 'ok';
    r = await plat.migrateUser('id-a2b', { force: true });
    ok(r.status === 'done' && neu.bal.a2b === 1700 && old.bal.a2b === 0 && M('a2b').wdFailAmount === 0, 'A2: sin retiro tardío, la entrada siguiente se muda normal (y la memoria se borra al pasar a retirar)');
    old.withdrawMode = 'ambiguous';
    addUser('a2c', 2000);
    r = await plat.migrateUser('id-a2c', { force: true });
    old.bal.a2c = 0; // el saldo YA bajó el monto del retiro
    r = await plat.resolveReview('id-a2c', { withdrawn: false, by: 'admin' });
    ok(!r.ok && r.code === 'BALANCE_DROPPED' && r.balance === 0 && r.amount === 2000 && M('a2c').status === 'review', 'A2: "NO se hizo" con el saldo ya bajado ese monto ⇒ NO se acepta a la primera (BALANCE_DROPPED, con los números)');
    r = await plat.resolveReview('id-a2c', { withdrawn: false, by: 'admin', confirmDropped: true });
    ok(r.ok && M('a2c').status === 'failed' && M('a2c').wdFailBalance === 0 && M('a2c').wdFailAmount === 2000, 'A2: confirmado por la persona ⇒ se acepta, con la memoria en el saldo actual (no vuelve a revisión en cada intento)');
    old.withdrawMode = 'ok';
    r = await plat.migrateUser('id-a2c', { force: true });
    ok(r.status === 'done' && U('a2c').platform === 'partner', 'A2: y después se muda (con $0) sin volver a caer en revisión');
    // "NO se hizo" y el retiro aterriza DESPUÉS de que la persona miró
    old.withdrawMode = 'ambiguous';
    addUser('a2d', 3000);
    await plat.migrateUser('id-a2d', { force: true });
    r = await plat.resolveReview('id-a2d', { withdrawn: false, by: 'admin' });
    ok(r.ok && M('a2d').wdFailBalance === 3000 && M('a2d').wdFailAmount === 3000, 'A2: "NO se hizo" con el saldo intacto: memoria 3000 / 3000');
    old.bal.a2d = 0; old.withdrawMode = 'ok';
    r = await plat.migrateUser('id-a2d', { force: true });
    ok(r.status === 'review' && M('a2d').amount === 3000 && U('a2d').platform === 'jugaygana', 'A2: aterriza después del "NO se hizo" ⇒ el intento siguiente lo detecta y va a revisión (no muda $0)');
    // la memoria sobrevive a un freno por tope (antes se borraba ahí)
    old.withdrawMode = 'fail';
    addUser('a2e', 5000);
    r = await plat.migrateUser('id-a2e', { force: true });
    ok(r.status === 'failed' && M('a2e').wdFailBalance === 5000 && M('a2e').wdFailAmount === 5000, 'A2: retiro rechazado: memoria 5000 / 5000');
    old.withdrawMode = 'ok'; await cfg({ capARS: 1000 }); M('a2e').updatedAt = ago(3600000);
    const _dn = Date.now; Date.now = () => _dn() + 5 * MIN; // (el cortacorriente de pruebas anteriores dura 2 min: se corre el reloj para este intento sin `force`)
    r = await plat.migrateUser('id-a2e');
    Date.now = _dn;
    ok(r.status === 'held' && r.reason === 'cap' && M('a2e').wdFailAmount === 5000 && M('a2e').wdFailBalance === 5000, 'A2: un freno por tope NO borra la memoria (antes sí) :: ' + JSON.stringify(r));
    old.bal.a2e = 0; await cfg({ capARS: 200000 });
    r = await plat.migrateUser('id-a2e', { force: true });
    ok(r.status === 'review' && M('a2e').amount === 5000, 'A2: …así que el retiro que aterrizó mientras estaba frenada se detecta igual');

    // --- A3) candados SIN DUEÑO: el tick los levanta
    addUser('z1', 100); lock('z1', ago(11 * MIN));                                   // sin libro
    addUser('z2', 100); lock('z2', ago(11 * MIN)); book('z2', { status: 'failed', phase: 'check', lockedAt: ago(11 * MIN) });
    addUser('z3', 100); lock('z3', ago(11 * MIN)); book('z3', { status: 'held', phase: 'check', reason: 'cap', lockedAt: ago(11 * MIN) });
    addUser('z4', 100); lock('z4', ago(11 * MIN)); book('z4', { status: 'review', phase: 'withdrawing', reviewAutoUntil: null, amount: 100, oldBalance: 100, lockedAt: ago(11 * MIN) }); // ya pasó a una persona
    // los que SÍ tienen dueño o son recientes: no se tocan
    addUser('k1', 100); lock('k1', ago(9 * MIN));                                    // sin libro pero reciente (puede ser un proceso vivo)
    addUser('k2', 0); lock('k2', ago(30 * MIN)); book('k2', { status: 'deposit_pending', phase: 'withdrawn', amount: 700, oldBalance: 700, reference: 'vip-mig-id-k2-r1', lockedAt: new Date() }); // plata en tránsito
    addUser('k3', 100); lock('k3', ago(11 * MIN)); book('k3', { status: 'running', phase: 'check', lockedAt: new Date() }); // proceso vivo (latido fresco)
    addUser('k4', 100); lock('k4', ago(11 * MIN)); book('k4', { status: 'review', phase: 'withdrawing', reviewAutoUntil: new Date(Date.now() + 5 * MIN), amount: 100, oldBalance: 999, lockedAt: new Date() }); // revisión con ventana
    neu.depositMode = 'down';
    await plat.migrationTick();
    neu.depositMode = 'ok';
    ok(['z1', 'z2', 'z3', 'z4'].every((n) => U(n).platformMigrating === false && U(n).platformMigratingAt === null), 'A3: candado de más de 10 min SIN libro / con libro failed o held en check / en revisión ya pasada a una persona ⇒ el tick lo suelta :: ' + JSON.stringify(['z1', 'z2', 'z3', 'z4'].map((n) => U(n).platformMigrating)));
    ok(M('z2').status === 'failed' && M('z3').status === 'held' && M('z4').status === 'review', 'A3: sin tocar el libro');
    ok(['k1', 'k2', 'k3', 'k4'].every((n) => U(n).platformMigrating === true), 'A3: NO se tocan: candado reciente, carga pendiente (plata en tránsito), mudanza viva, revisión con ventana :: ' + JSON.stringify(['k1', 'k2', 'k3', 'k4'].map((n) => U(n).platformMigrating)));
    await plat.migrationTick(); // k2: ahora jugaygana.io responde y la carga pendiente entra
    for (const n of ['k1', 'k3', 'k4']) { U(n).platformMigrating = false; U(n).platformMigratingAt = null; } PM.rows.splice(PM.rows.indexOf(M('k3')), 1); PM.rows.splice(PM.rows.indexOf(M('k4')), 1);
    // con la FICHA: si otro intento re-tomó el candado entre la lectura y la escritura, no se le suelta
    addUser('z5', 100); lock('z5', ago(11 * MIN));
    const _uu = User.updateOne; let swapped = 0; const fresh = new Date();
    User.updateOne = (f, u, o) => { if (f && f.id === 'id-z5' && u && u.$set && u.$set.platformMigrating === false && !swapped) { swapped++; U('z5').platformMigratingAt = fresh; } return _uu(f, u, o); };
    await plat.migrationTick();
    User.updateOne = _uu;
    ok(swapped === 1 && U('z5').platformMigrating === true && U('z5').platformMigratingAt === fresh, 'A3: el tick suelta con la FICHA leída: un candado re-tomado por otro intento en el medio no se toca');
    U('z5').platformMigrating = false; U('z5').platformMigratingAt = null;
    // más candados que el tope por pasada: la pasada siguiente sigue con los de atrás
    const many = []; for (let i = 0; i < I.ZOMBIE_SCAN + 5; i++) { const n = 'zz' + i; addUser(n, 0); lock(n, ago((60 - i) * MIN)); many.push(n); }
    await plat.migrationTick();
    const left1 = many.filter((n) => U(n).platformMigrating === true).length;
    await plat.migrationTick();
    const left2 = many.filter((n) => U(n).platformMigrating === true).length;
    ok(left1 >= 5 && left1 < many.length && left2 === 0, `A3: tope de ${I.ZOMBIE_SCAN} por pasada (quedan al menos 5 de ${many.length} para la siguiente, que los levanta) :: ` + JSON.stringify({ left1, left2 }));
    // sin libro porque el ALTA del libro falló: el dueño suelta su propio candado en el momento (no espera 10 min)
    addUser('zed6', 100);
    const _pu = PM.updateOne; let upThrown = 0;
    PM.updateOne = (f, u, o) => { if (f && f.userId === 'id-zed6' && o && o.upsert) { upThrown++; return { then: (a, b) => Promise.reject(new Error('MongoNetworkError')).then(a, b), catch: (b) => Promise.reject(new Error('MongoNetworkError')).catch(b) }; } return _pu(f, u, o); };
    r = await plat.migrateUser('id-zed6', { force: true });
    PM.updateOne = _pu;
    ok(upThrown === 1 && !M('zed6') && U('zed6').platformMigrating === false && old.bal.zed6 === 100 && wds('zed6') === 0, 'A3: falla el alta del libro justo después de tomar el candado ⇒ no queda candado zombi (sin libro no hubo retiro) :: ' + JSON.stringify({ r, lock: U('zed6').platformMigrating }));

    // --- A4) quien NO tomó el candado lo suelta con la ficha LEÍDA (si otro lo re-tomó en el medio, no se le saca)
    // (a) `_recoverStale` sobre una colgada en `check`
    addUser('f1', 100); const lk1 = ago(12 * MIN); lock('f1', lk1); book('f1', { status: 'running', phase: 'check', lockedAt: ago(12 * MIN) });
    r = await I._recoverStale(M('f1'));
    ok(r.status === 'failed' && U('f1').platformMigrating === false, 'A4: colgada en check: fallida y se suelta el candado que tenía (ficha leída)');
    addUser('f2', 100); lock('f2', ago(12 * MIN)); book('f2', { status: 'running', phase: 'check', lockedAt: ago(12 * MIN) });
    const _fu2 = PM.findOneAndUpdate; const newer = new Date();
    PM.findOneAndUpdate = (f, u, o) => { const res = _fu2(f, u, o); if (f && f.userId === 'id-f2' && u && u.$set && u.$set.status === 'failed') U('f2').platformMigratingAt = newer; return res; };
    r = await I._recoverStale(M('f2'));
    PM.findOneAndUpdate = _fu2;
    ok(r.status === 'failed' && U('f2').platformMigrating === true && U('f2').platformMigratingAt === newer, 'A4: si otro intento re-tomó el candado mientras se escribía el libro, `_recoverStale` NO se lo suelta (antes: unlock sin ficha)');
    U('f2').platformMigrating = false; U('f2').platformMigratingAt = null;
    // (b) freno PREVIO al candado (username inválido): solo suelta el candado que el usuario tenía al leerlo
    addUser('bad-name!', 100);
    const _pu2 = PM.updateOne; const other = new Date();
    PM.updateOne = (f, u, o) => { if (f && f.userId === 'id-bad-name!' && o && o.upsert) { const x = U('bad-name!'); x.platformMigrating = true; x.platformMigratingAt = other; } return _pu2(f, u, o); };
    r = await plat.migrateUser('id-bad-name!', { force: true });
    PM.updateOne = _pu2;
    ok(r.status === 'held' && r.reason === 'invalid_username' && U('bad-name!').platformMigrating === true && U('bad-name!').platformMigratingAt === other, 'A4: un freno previo al candado no suelta un candado que tomó OTRO proceso después de la lectura (antes: unlock sin condición)');
    U('bad-name!').platformMigrating = false; U('bad-name!').platformMigratingAt = null;
    // (c) revisión que pasa a una persona justo cuando el panel la resuelve "sí se hizo"
    old.withdrawMode = 'ambiguous'; addUser('fff3', 800);
    await plat.migrateUser('id-fff3', { force: true });
    old.bal.fff3 = 0; M('fff3').reviewAutoUntil = ago(1000); neu.depositMode = 'down';
    const _pu3 = PM.updateOne; let once3 = 0;
    PM.updateOne = (f, u, o) => { const res = _pu3(f, u, o); if (!once3 && f && f.userId === 'id-fff3' && u && u.$set && u.$set.reviewAutoUntil === null && !u.$set.status) { once3++; U('fff3').platformMigratingAt = new Date(Date.now() + 1); } return res; }; // el panel re-puso el candado (ficha nueva)
    await plat.migrationTick();
    PM.updateOne = _pu3; neu.depositMode = 'ok'; old.withdrawMode = 'ok';
    ok(once3 === 1 && U('fff3').platformMigrating === true, 'A4: `_reviewToHuman` suelta con la ficha leída antes de escribir: un candado re-puesto en el medio queda');
    U('fff3').platformMigrating = false; U('fff3').platformMigratingAt = null; PM.rows.splice(PM.rows.indexOf(M('fff3')), 1);

    // --- A5) retryResidualDeposit valida contra el LIBRO; reclamo de residuo vencido
    addUser('r5', 0); U('r5').platform = 'partner';
    book('r5', { status: 'done', phase: 'done', round: 2, residualPhase: 'withdrawn', residualAmount: 300, residualRef: 'vip-mig-id-r5-r2', residualAt: ago(MIN) });
    const dN = () => neu.calls.filter((c) => c[0] === 'deposit' && c[1] === 'r5').length; let dn = dN();
    r = await plat.retryResidualDeposit('id-r5', 999, 'vip-mig-id-r5-r1');
    ok(!r.ok && dN() === dn, 'A5: la reference de la mudanza principal (r1) no se acepta como residuo');
    r = await plat.retryResidualDeposit('id-r5', 300, 'vip-mig-id-r5-r9');
    ok(!r.ok && dN() === dn, 'A5: una reference con un número que el motor no pudo haber armado (r9 con round 2) no se acepta');
    r = await plat.retryResidualDeposit('id-r5', 300, 'vip-mig-id-r5-r2-x');
    ok(!r.ok && dN() === dn, 'A5: una reference con texto de más no se acepta');
    r = await plat.retryResidualDeposit('id-r5', 5000, 'vip-mig-id-r5-r2');
    ok(!r.ok && dN() === dn && /monto/i.test(r.error), 'A5: la reference anotada con OTRO monto no se acepta (antes: cualquier monto que mandara el panel)');
    r = await plat.retryResidualDeposit('id-r5', 0, 'vip-mig-id-r5-r2');
    ok(!r.ok && dN() === dn, 'A5: monto 0 no se acepta');
    r = await plat.retryResidualDeposit('id-r5', 300, 'vip-mig-id-r5-r2');
    ok(r.ok && dN() === dn + 1 && neu.bal.r5 === 300 && M('r5').residualPhase === null, 'A5: reference y monto del libro ⇒ se carga y se limpia el residuo');
    r = await plat.retryResidualDeposit('id-r5', 450, 'vip-mig-id-r5-r3');
    ok(r.ok && neu.bal.r5 === 750 && M('r5').round === 3, 'A5: un retiro confirmado que no se llegó a anotar (reference round + 1) se puede cargar desde el panel');
    M('r5').residualPhase = 'claiming'; M('r5').residualAt = ago(11 * MIN);
    await plat.migrationTick();
    ok(M('r5').residualPhase === null && M('r5').residualAt === null, 'A5: un reclamo de residuo vencido (claiming de más de 10 min, nada movido) lo libera el tick');
    M('r5').residualPhase = 'claiming'; M('r5').residualAt = ago(2 * MIN);
    await plat.migrationTick();
    ok(M('r5').residualPhase === 'claiming', 'A5: uno reciente no se toca');
    M('r5').residualPhase = null; M('r5').residualAt = null;

    // --- F1 (fachada): un error al RUTEAR sale marcado "no se envió nada"
    User.findOne = () => ({ select: () => ({ lean: () => Promise.reject(new Error('MongoNetworkError')) }) });
    let e1 = null; try { await plat.makeBonus('aa1', 100, 'x', { reference: 'vip-fire-t' }); } catch (e) { e1 = e; }
    let e2 = null; try { await plat.creditUserBalance('aa1', 100, null, {}); } catch (e) { e2 = e; }
    User.findOne = _foLive;
    ok(e1 && e1.platformNotSent === true && e2 && e2.platformNotSent === true, 'F1: si falla el ruteo (base), la excepción de la fachada lleva `platformNotSent` (no salió nada hacia ninguna plataforma)');
  }

  // ------------------------------------------------------------------------------------------------
  // #226 FUEGUITO — el reclamo, el reintento del frenado y la resolución a mano, con el código REAL recortado de server.js
  // ------------------------------------------------------------------------------------------------
  console.log('\n20) #226 FUEGUITO: excepción en la acreditación (F1), premio frenado con salida manual (F2), reclamo del reintento (F3), id limpio (F4)');
  {
    const srv = require('fs').readFileSync(path.resolve(__dirname, '../server.js'), 'utf8');
    const a = srv.indexOf('// #226 FUEGUITO — premio FRENADO'), b = srv.indexOf('// ===== fin #226 FUEGUITO frenados =====');
    ok(a > 0 && b > a, 'se encontró el bloque de fueguito en server.js');
    const src = srv.slice(a, b);
    // --- mini Mongo de FireStreak (arreglo de frenados: $elemMatch, 'a.b', $pull, $push, posicional $) ---
    const FS = [];
    const val = (d, k) => { if (k.indexOf('.') < 0) return [d[k]]; const [h, t] = k.split('.'); const arr = d[h]; return Array.isArray(arr) ? arr.map((x) => (x || {})[t]) : [(arr || {})[t]]; };
    const mv = (v, c) => {
      if (c && typeof c === 'object' && !(c instanceof Date)) return Object.keys(c).every((op) => {
        if (op === '$gt') return v != null && v > c.$gt; if (op === '$not') return !mv(v, c.$not); if (op === '$exists') return (v !== undefined) === c.$exists;
        if (op === '$elemMatch') return Array.isArray(v) && v.some((el) => Object.keys(c.$elemMatch).every((k) => mv(el[k], c.$elemMatch[k])));
        throw new Error('op fire no soportado ' + op);
      });
      return (v === undefined ? null : v) === c;
    };
    const fmatch = (d, f) => Object.keys(f).every((k) => {
      if (k === '$or') return f.$or.some((x) => fmatch(d, x));
      const c = f[k];
      if (k.indexOf('.') >= 0) { const vs = val(d, k); if (c && typeof c === 'object' && '$exists' in c) return vs.some((v) => v !== undefined) === c.$exists; return vs.some((v) => mv(v, c)); }
      return mv(d[k], c);
    });
    const fapply = (d, f, u) => {
      if (u.$set) for (const k of Object.keys(u.$set)) {
        if (k === 'cashRewardHolds.$.retryAt') { const em = f.cashRewardHolds.$elemMatch; const el = d.cashRewardHolds.find((x) => Object.keys(em).every((kk) => mv(x[kk], em[kk]))); el.retryAt = u.$set[k]; }
        else d[k] = u.$set[k];
      }
      if (u.$inc) for (const k of Object.keys(u.$inc)) d[k] = (d[k] || 0) + u.$inc[k];
      if (u.$push) for (const k of Object.keys(u.$push)) (d[k] = d[k] || []).push(u.$push[k]);
      if (u.$pull) for (const k of Object.keys(u.$pull)) d[k] = (d[k] || []).filter((x) => !Object.keys(u.$pull[k]).every((kk) => x[kk] === u.$pull[k][kk]));
    };
    const cl = (d) => (d ? JSON.parse(JSON.stringify(d), (k, v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v) : v)) : d);
    const S = { failFS: 0 };
    const chain = (fn) => { const o = { select: () => o, lean: () => o, limit: () => o, then: (x, y) => Promise.resolve().then(fn).then(x, y), catch: (y) => Promise.resolve().then(fn).catch(y) }; return o; };
    const FireStreak = {
      findOne: (f) => chain(() => { const d = FS.find((x) => fmatch(x, f)); if (!d) return null; const c = cl(d); c.save = async () => { Object.assign(d, cl(Object.assign({}, c, { save: undefined }))); }; return c; }),
      find: (f) => chain(() => FS.filter((x) => fmatch(x, f)).map(cl)),
      countDocuments: async (f) => FS.filter((x) => fmatch(x, f)).length,
      updateOne: (f, u) => chain(() => { if (S.failFS > 0) { S.failFS--; throw new Error('MongoNetworkError'); } const d = FS.find((x) => fmatch(x, f)); if (d) fapply(d, f, u); return { matchedCount: d ? 1 : 0, modifiedCount: d ? 1 : 0 }; }),
      findOneAndUpdate: (f, u) => chain(() => { const d = FS.find((x) => fmatch(x, f)); const before = cl(d); if (d) fapply(d, f, u); return before || null; })
    };
    const routes = {}; const app = { get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { routes['POST ' + p] = h[h.length - 1]; } };
    const P = { calls: [], next: [], users: {} }; // plataforma: cola de respuestas / excepciones
    const platF = { makeBonus: async (u, amt, d, o) => { P.calls.push({ u, amt, ref: o && o.reference }); const n = P.next.shift() || { success: true, platform: P.users[u] === 'partner' ? 'partner' : undefined }; if (n.flip) P.users[u] = n.flip; if (n.throw) throw n.throw; return n; } };
    const T = { tx: [], alerts: [], notes: [] };
    const ctx = {
      app, FireStreak, plat: platF, authMiddleware: null, adminMiddleware: null,
      User: { findOne: (f) => chain(() => { const pf = P.users[Object.keys(P.users).find((n) => 'id-' + n === f.id)]; return pf ? (typeof pf === 'object' ? pf : { platform: pf }) : null; }) },
      Transaction: { create: async (d) => { T.tx.push(d); } },
      _platAdminOnly: (req, res) => { if (!req.user || req.user.role !== 'admin') { res.status(403).json({ error: 'Solo el administrador general' }); return false; } return true; },
      _alertMoneyAmbiguous: async (...x) => { T.alerts.push(x); }, _emitAdminOnlyChatNote: async (...x) => { T.notes.push(x); },
      _giftMeta: () => ({}), _rollNote: () => '', uuidv4: () => 'uuid' + Math.random().toString(36).slice(2),
      getArgentinaDateString: () => '2026-12-05', getFireMilestones: async () => [], getDepositsInPeriod: async () => 0,
      jugaygana: { errToString: (e) => (typeof e === 'string' ? e : JSON.stringify(e || '')) }, logger: { info() {}, warn() {}, error() {} }, console: { error() {}, log() {} }
    };
    new Function(...Object.keys(ctx), src)(...Object.values(ctx));
    const call = async (key, { user, body } = {}) => { const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(x) { this.body = x; return this; } }; await routes[key]({ user: user || {}, body: body || {}, query: {} }, res); return res; };
    const claim = (n) => call('POST /api/fire/claim-reward', { user: { userId: 'id-' + n, username: n } });
    const adm = { userId: 'adm', username: 'jefe', role: 'admin' };
    const resolve = (n, holdId, entered, user) => call('POST /api/admin/fire/holds/resolve', { user: user || adm, body: { userId: 'id-' + n, holdId, entered } });
    const fs = (n) => FS.find((x) => x.userId === 'id-' + n);
    const mk = (n, pf, amount, id) => { P.users[n] = pf; FS.push({ userId: 'id-' + n, username: n, totalClaimed: 0, pendingCashReward: amount, pendingCashRewardDay: 10, pendingCashRewardDesc: 'Día 10', pendingCashRewardDate: '2026-12-05', pendingCashRewardId: id || ('rid-' + n), cashRewardHolds: [] }); };
    ok(typeof routes['POST /api/fire/claim-reward'] === 'function' && typeof routes['POST /api/admin/fire/holds/resolve'] === 'function' && typeof routes['GET /api/admin/fire/holds'] === 'function', 'rutas reales cargadas: reclamo, lista de frenados y resolución');

    // camino normal (no cambia)
    mk('n1', 'jugaygana', 5000);
    let q = await claim('n1');
    ok(q.code === 200 && q.body.success && fs('n1').pendingCashReward === 0 && fs('n1').totalClaimed === 5000 && T.tx.length === 1 && fs('n1').cashRewardHolds.length === 0 && P.calls[0].ref === 'vip-fire-rid-n1', 'camino normal: paga una vez, con la reference estable del premio');

    // F1 (a): excepción ANTES de enviar (ruteo) ⇒ el premio vuelve a pendiente, sin frenado ni alerta
    mk('f1a', 'partner', 7000);
    P.next.push({ throw: Object.assign(new Error('MongoNetworkError al rutear'), { platformNotSent: true }) });
    q = await claim('f1a');
    ok(q.code === 400 && fs('f1a').pendingCashReward === 7000 && fs('f1a').pendingCashRewardId === 'rid-f1a' && fs('f1a').pendingCashRewardDate === '2026-12-05' && fs('f1a').cashRewardHolds.length === 0 && T.alerts.length === 0,
      'F1: excepción de ruteo (no se envió nada) ⇒ el premio queda RESTAURADO como pendiente con el mismo id (antes: 500 y premio perdido) :: ' + JSON.stringify({ code: q.code, pend: fs('f1a').pendingCashReward }));
    q = await claim('f1a');
    ok(q.code === 200 && fs('f1a').totalClaimed === 7000 && P.calls[P.calls.length - 1].ref === 'vip-fire-rid-f1a', 'F1: y el reclamo siguiente lo paga con la MISMA reference');
    // F1 (b): excepción con envío posible ⇒ frenado + alerta (nunca "no entró")
    mk('f1b', 'partner', 8000);
    P.next.push({ throw: new Error('socket hang up') });
    q = await claim('f1b');
    ok(q.code === 409 && q.body.held === true && fs('f1b').pendingCashReward === 0 && fs('f1b').cashRewardHolds.length === 1 && fs('f1b').cashRewardHolds[0].ref === 'vip-fire-rid-f1b' && fs('f1b').cashRewardHolds[0].platform === 'partner' && T.alerts.length === 1,
      'F1: excepción con envío posible ⇒ premio FRENADO (con su reference y plataforma) + alerta de plata (antes: 500, sin rastro) :: ' + JSON.stringify({ code: q.code, holds: fs('f1b').cashRewardHolds.length, alerts: T.alerts.length }));
    ok(fs('f1b').pendingCashRewardId === '', 'F4: tras quedar frenado, el id del "pendiente" queda limpio (el id vive en el frenado)');
    ok(Object.keys(fs('f1b').cashRewardHolds[0]).sort().join(',') === 'amount,at,date,day,desc,error,id,platform,ref', 'campos del frenado: id, ref, amount, day, desc, date, platform, at, error');
    // el reintento del cliente (misma reference) lo cierra: "duplicate" = ya había entrado
    P.next.push({ success: true, duplicate: true, platform: 'partner' });
    const txB = T.tx.length;
    q = await claim('f1b');
    ok(q.code === 200 && fs('f1b').cashRewardHolds.length === 0 && fs('f1b').totalClaimed === 8000 && T.tx.length === txB + 1 && P.calls[P.calls.length - 1].ref === 'vip-fire-rid-f1b', 'frenado en jugaygana.io: el reclamo siguiente reintenta con la MISMA reference y lo cierra (una sola vez)');
    // excepción en la JUGAYGANA vieja: frenado, sin reintento automático
    // (auditoría) la plataforma se lee ANTES del envío: si el usuario se MUDÓ mientras el envío estaba en vuelo, o se estaba
    // mudando, una excepción NO puede dejar el frenado como 'partner' (el reintento "seguro" por reference pagaría de nuevo lo
    // que pudo entrar en la vieja): queda 'unknown' ⇒ espera larga y decisión de una persona.
    mk('f1m', 'jugaygana', 4000);
    P.next.push({ throw: new Error('socket hang up'), flip: 'partner' });
    q = await claim('f1m');
    ok(q.code === 409 && fs('f1m').cashRewardHolds.length === 1 && fs('f1m').cashRewardHolds[0].platform === 'unknown',
      'fueguito: excepción y el usuario se mudó DURANTE el envío ⇒ frenado "unknown" (antes: "partner") :: ' + JSON.stringify(fs('f1m').cashRewardHolds.map((h) => h.platform)));
    const callsM = P.calls.length;
    q = await claim('f1m');
    ok(q.code === 409 && P.calls.length === callsM, 'fueguito: ese frenado "unknown" NO se reintenta solo cuando el cliente vuelve a reclamar');
    q = await resolve('f1m', fs('f1m').cashRewardHolds[0].id, false);
    ok(q.code === 409 && q.body.code === 'SENDING_FRESH' && /20 minutos/.test(q.body.error), 'fueguito: "no entró" de un frenado "unknown" usa la espera LARGA de la vieja (20 min)');
    mk('f1n', { platform: 'jugaygana', platformMigrating: true }, 4100);
    P.next.push({ throw: new Error('ETIMEDOUT') });
    q = await claim('f1n');
    ok(q.code === 409 && fs('f1n').cashRewardHolds[0].platform === 'unknown', 'fueguito: excepción con la mudanza EN CURSO ⇒ frenado "unknown"');
    mk('f1o', 'partner', 4200);
    P.next.push({ throw: new Error('ETIMEDOUT') });
    q = await claim('f1o');
    ok(q.code === 409 && fs('f1o').cashRewardHolds[0].platform === 'partner', 'fueguito: excepción con el usuario en la MISMA plataforma antes y después ⇒ se anota esa (sin cambios)');
    mk('f1c', 'jugaygana', 3000);
    P.next.push({ throw: new Error('ECONNRESET') });
    q = await claim('f1c');
    const callsC = P.calls.length;
    ok(q.code === 409 && fs('f1c').cashRewardHolds[0].platform === 'jugaygana', 'F1: en la JUGAYGANA vieja una excepción con envío posible también frena');
    q = await claim('f1c');
    ok(q.code === 409 && q.body.held === true && P.calls.length === callsC, 'frenado en la vieja: el cliente NO lo puede reintentar solo (no hay reference que deduplique)');

    // F3: dos reintentos a la vez del mismo frenado ⇒ UNA sola llamada a la plataforma
    mk('fff3', 'partner', 0); fs('fff3').cashRewardHolds.push({ id: 'h3', ref: 'vip-fire-h3', amount: 4000, day: 10, desc: 'Día 10', date: '2026-12-04', platform: 'partner', at: new Date(Date.now() - 3600000), error: 'timeout' });
    const c3 = P.calls.length; let gate3; const wait3 = new Promise((res) => { gate3 = res; });
    const _mb = platF.makeBonus; platF.makeBonus = async (...x) => { await wait3; return _mb(...x); };
    const p1 = claim('fff3'), p2 = claim('fff3');
    await new Promise((res) => setTimeout(res, 20)); gate3(); const [q1, q2] = await Promise.all([p1, p2]);
    platF.makeBonus = _mb;
    ok(P.calls.length === c3 + 1 && [q1.code, q2.code].sort().join() === '200,409' && fs('fff3').cashRewardHolds.length === 0 && fs('fff3').totalClaimed === 4000, 'F3: dos reintentos a la vez ⇒ uno solo llama a la plataforma (reclamo atómico); el otro contesta "en verificación" :: ' + JSON.stringify({ calls: P.calls.length - c3, codes: [q1.code, q2.code] }));

    // F2: rechazo DEFINITIVO de jugaygana.io en el reintento ⇒ vuelve a pendiente (no queda frenado para siempre)
    mk('f2a', 'partner', 0); fs('f2a').cashRewardHolds.push({ id: 'h2a', ref: 'vip-fire-h2a', amount: 2500, day: 20, desc: 'Día 20', date: '2026-12-01', platform: 'partner', at: new Date(Date.now() - 3600000), error: 'timeout' });
    P.next.push({ success: false, platform: 'partner', code: 'user_blocked', httpStatus: 422, error: 'jugador bloqueado' });
    q = await claim('f2a');
    ok(q.code === 400 && fs('f2a').cashRewardHolds.length === 0 && fs('f2a').pendingCashReward === 2500 && fs('f2a').pendingCashRewardId === 'h2a' && fs('f2a').pendingCashRewardDate === '2026-12-05' && fs('f2a').totalClaimed === 0,
      'F2: rechazo definitivo de jugaygana.io ⇒ el premio vuelve a PENDIENTE con el mismo id (misma reference), reclamable hoy (antes: 409 para siempre)');
    P.next.push({ success: false, ambiguous: true, platform: 'partner', error: 'timeout' });
    mk('f2b', 'partner', 0); fs('f2b').cashRewardHolds.push({ id: 'h2b', ref: 'vip-fire-h2b', amount: 2500, day: 20, desc: 'Día 20', date: '2026-12-01', platform: 'partner', at: new Date(Date.now() - 3600000), error: 'timeout' });
    q = await claim('f2b');
    ok(q.code === 409 && fs('f2b').cashRewardHolds.length === 1 && fs('f2b').pendingCashReward === 0, 'F2: un reintento otra vez AMBIGUO sigue frenado (no se devuelve a pendiente a ciegas)');
    // un premio NUEVO pendiente se atiende aunque haya un frenado viejo (de la JUGAYGANA vieja, que no se reintenta solo)
    mk('f2c', 'jugaygana', 6000, 'rid-new'); fs('f2c').cashRewardHolds.push({ id: 'h2c', ref: 'vip-fire-h2c', amount: 1000, day: 10, desc: 'Día 10', date: '2026-11-20', platform: 'jugaygana', at: new Date(Date.now() - 86400000), error: 'HTML' });
    q = await claim('f2c');
    ok(q.code === 200 && fs('f2c').totalClaimed === 6000 && fs('f2c').cashRewardHolds.length === 1 && P.calls[P.calls.length - 1].ref === 'vip-fire-rid-new', 'F2: con un frenado viejo, el premio NUEVO pendiente se reclama igual');
    // varios frenados en jugaygana.io: uno trabado no tapa al siguiente
    mk('f2d', 'partner', 0);
    fs('f2d').cashRewardHolds.push({ id: 'hd1', ref: 'vip-fire-hd1', amount: 1000, day: 10, desc: 'Día 10', date: '2026-11-20', platform: 'partner', at: new Date(Date.now() - 86400000), error: 'timeout' });
    fs('f2d').cashRewardHolds.push({ id: 'hd2', ref: 'vip-fire-hd2', amount: 2000, day: 20, desc: 'Día 20', date: '2026-11-30', platform: 'partner', at: new Date(Date.now() - 3600000), error: 'timeout' });
    P.next.push({ success: false, ambiguous: true, platform: 'partner', error: 'timeout' }, { success: true, platform: 'partner' });
    q = await claim('f2d');
    ok(q.code === 200 && q.body.reward === 2000 && fs('f2d').cashRewardHolds.length === 1 && fs('f2d').cashRewardHolds[0].id === 'hd1' && fs('f2d').totalClaimed === 2000, 'F2: con dos frenados, si el primero sigue sin confirmarse se intenta el segundo (antes: siempre el primero)');

    // F2: resolución A MANO — solo admin general
    q = await resolve('f1c', fs('f1c').cashRewardHolds[0].id, true, { userId: 'x', username: 'cajero', role: 'depositor' });
    ok(q.code === 403 && fs('f1c').cashRewardHolds.length === 1, 'F2: resolver un frenado es SOLO del admin general (403 para otro rol)');
    q = await call('GET /api/admin/fire/holds', { user: { role: 'withdrawer' } });
    ok(q.code === 403, 'F2: la lista también es solo del admin general');
    q = await call('GET /api/admin/fire/holds', { user: adm });
    ok(q.code === 200 && q.body.holds.some((h) => h.username === 'f1c' && h.amount === 3000 && h.platform === 'jugaygana') && q.body.holds.some((h) => h.username === 'f2d') && !q.body.holds.some((h) => h.username === 'n1'), 'F2: la lista trae los frenados (y nada de quien no tiene)');
    // "no entró" demasiado pronto en la vieja ⇒ espera
    const hc = fs('f1c').cashRewardHolds[0].id;
    q = await resolve('f1c', hc, false);
    ok(q.code === 409 && q.body.code === 'SENDING_FRESH' && fs('f1c').cashRewardHolds.length === 1, 'F2: "no entró" en la JUGAYGANA vieja con el envío hace menos de 20 min ⇒ se rechaza (puede seguir en vuelo; ahí no hay reference que deduplique)');
    fs('f1c').cashRewardHolds[0].at = new Date(Date.now() - 21 * 60000);
    q = await resolve('f1c', hc, false);
    ok(q.code === 200 && fs('f1c').cashRewardHolds.length === 0 && fs('f1c').pendingCashReward === 3000 && fs('f1c').pendingCashRewardId === hc && fs('f1c').pendingCashRewardDate === '2026-12-05' && fs('f1c').totalClaimed === 0,
      'F2: "no entró" (pasada la espera) ⇒ el premio vuelve a PENDIENTE con el mismo id, reclamable hoy; no se cuenta como pagado');
    q = await resolve('f1c', hc, false);
    ok(q.code === 404, 'F2: resolver dos veces el mismo no hace nada la segunda');
    q = await claim('f1c');
    ok(q.code === 200 && fs('f1c').totalClaimed === 3000 && P.calls[P.calls.length - 1].ref === 'vip-fire-' + hc, 'F2: y el cliente lo reclama (misma reference)');
    // "ya entró" ⇒ pagado sin mandar plata + movimiento registrado
    const cN = P.calls.length, tN = T.tx.length;
    q = await resolve('f2b', 'h2b', true);
    ok(q.code === 200 && fs('f2b').cashRewardHolds.length === 0 && fs('f2b').totalClaimed === 2500 && fs('f2b').pendingCashReward === 0 && P.calls.length === cN && T.tx.length === tN + 1 && T.tx[T.tx.length - 1].type === 'fire_reward' && T.tx[T.tx.length - 1].metadata.fireHoldResolved === 'entered' && T.tx[T.tx.length - 1].metadata.resolvedBy === 'jefe',
      'F2: "ya entró" ⇒ se da por pagado SIN llamar a la plataforma y queda el movimiento registrado (quién lo resolvió y la reference)');
    q = await resolve('f2b', 'h2b', true);
    ok(q.code === 404 && fs('f2b').totalClaimed === 2500 && T.tx.length === tN + 1, 'F2: "ya entró" dos veces no suma dos veces');
    // "no entró" en jugaygana.io: seguro por la reference (sin espera de 20 min; solo que no haya un reintento en curso)
    q = await resolve('f2d', 'hd1', false);
    ok(q.code === 409 && q.body.code === 'SENDING_FRESH', 'F2: "no entró" en jugaygana.io con un reintento hace menos de 2 min ⇒ esperar a que termine');
    fs('f2d').cashRewardHolds[0].retryAt = new Date(Date.now() - 3 * 60000);
    q = await resolve('f2d', 'hd1', false);
    ok(q.code === 200 && fs('f2d').pendingCashReward === 1000 && fs('f2d').pendingCashRewardId === 'hd1', 'F2: "no entró" en jugaygana.io ⇒ vuelve a pendiente con el mismo id…');
    P.next.push({ success: true, duplicate: true, platform: 'partner' });
    q = await claim('f2d');
    ok(q.code === 200 && P.calls[P.calls.length - 1].ref === 'vip-fire-hd1' && fs('f2d').totalClaimed === 3000, 'F2: …y si la persona se equivocó (sí había entrado), el reclamo manda la MISMA reference: jugaygana.io contesta "duplicate" y no se paga dos veces');
    // "no entró" con OTRO premio pendiente: no lo pisa
    mk('f2e', 'jugaygana', 9000, 'rid-otro'); fs('f2e').cashRewardHolds.push({ id: 'he', ref: 'vip-fire-he', amount: 1500, day: 10, desc: 'Día 10', date: '2026-11-20', platform: 'jugaygana', at: new Date(Date.now() - 86400000), error: 'HTML' });
    q = await resolve('f2e', 'he', false);
    ok(q.code === 409 && q.body.code === 'HAS_PENDING' && fs('f2e').pendingCashReward === 9000 && fs('f2e').pendingCashRewardId === 'rid-otro' && fs('f2e').cashRewardHolds.length === 1, 'F2: "no entró" no pisa OTRO premio pendiente del cliente (se avisa y el frenado queda)');
    q = await resolve('f2e', 'he', 'si');
    ok(q.code === 400, 'F2: sin decir si entró o no ⇒ 400');
    // contador de atención
    const fnAtt = new Function(...Object.keys(ctx), src + '\nreturn _fireHoldsIntoAttention;')(...Object.values(Object.assign({}, ctx, { app: { get() {}, post() {} } })));
    const a1 = await fnAtt({ total: 2, idle: true });
    ok(a1.fireHolds === FS.filter((x) => x.cashRewardHolds.length).length && a1.total === 2 + a1.fireHolds && a1.idle === false && a1.fireHolds >= 1, 'F2: los frenados cuentan en el contador de atención (y el panel no se duerme si hay alguno)');
  }

  // ======================================================================================================
  console.log('\n21) #226 — N1: retiro que aterriza tarde + plata que entra a la vieja (reintento ya, memoria al día, marca), N2 reembolsos, N3 cursor');
  // ======================================================================================================
  {
    await cfg({ mode: 'all', paused: false, pausedTeams: {}, capARS: 200000, createMissing: true, lockOldAccount: false });
    plat.setTeams([]); old.withdrawMode = 'ok'; neu.depositMode = 'ok';
    const I = plat._internals; I._breakerSet(0); I._zombieReset();
    const SEC = 1000, MIN = 60000; const ago = (ms) => new Date(Date.now() - ms);
    const wds = (n) => old.calls.filter((c) => c[0] === 'withdraw' && c[1] === n).length;
    const book = (name, extra) => { const b = Object.assign({ id: 'pm-' + name, userId: 'id-' + name, username: name, status: 'running', phase: 'check', amount: 0, round: 1, attempts: 0, lockedAt: new Date(), startedAt: new Date(), updatedAt: new Date() }, extra || {}); PM.rows.push(b); return b; };
    for (const b of PM.rows) { b.wdFailAmount = 0; b.wdFailBalance = 0; } // (memorias que dejaron las secciones anteriores: fuera)
    // contador de operaciones sobre el libro (para probar "costo cero")
    let pmOps = 0; const _f1 = PM.findOne, _u1 = PM.updateOne, _fu1 = PM.findOneAndUpdate, _fi1 = PM.find;
    PM.findOne = (...a) => { pmOps++; return _f1(...a); }; PM.updateOne = (...a) => { pmOps++; return _u1(...a); }; PM.findOneAndUpdate = (...a) => { pmOps++; return _fu1(...a); }; PM.find = (...a) => { pmOps++; return _fi1(...a); };
    const oldOps = async (n) => { // las 5 operaciones de plata de la fachada hacia la vieja
      await plat.depositToUser(n, 200, 'carga', null, { noAutoMigrate: true }); await plat.creditUserBalance(n, 300, null, {}); await plat.creditUserBalance(n, 50, null, {});
      await plat.makeBonus(n, 25, 'bono', {}); old.bal[n] += 25; /* (el doble de makeBonus no mueve el saldo) */ await plat.withdrawFromUser(n, 500, 'retiro', null, {});
    };

    // --- (ii) COSTO CERO sin memoria pendiente
    addUser('cero1', 1000);
    I._memReset();
    ok(I._memMaybe() === true, 'ii: recién arrancada (todavía sin sondeo) = "no se sabe" ⇒ ante la duda se hace la escritura');
    await I._memProbe();
    ok(I._memState().any === false && I._memMaybe() === false, 'ii: el sondeo del tick no encontró ninguna memoria ⇒ bandera en "no"');
    pmOps = 0; await oldOps('cero1');
    ok(pmOps === 0 && old.bal.cero1 === 1075, 'ii: SIN memoria pendiente, las 5 operaciones a la vieja no hacen NI UNA consulta al libro :: ' + pmOps);
    await cfg({ mode: 'off' }); pmOps = 0;
    await plat.depositToUser('cero1', 100, 'carga', null, {}); await plat.creditUserBalance('cero1', 100, null, {});
    ok(pmOps === 0, 'ii: con la mudanza APAGADA tampoco (ni el intento de mudanza previo a la carga toca el libro) :: ' + pmOps);
    await cfg({ mode: 'all' });
    const _dn0 = Date.now; Date.now = () => _dn0() + 4 * MIN;
    ok(I._memMaybe() === true, 'ii: un "no" de hace más de 3 min (tick que no corre) deja de valer ⇒ se vuelve a escribir por las dudas');
    Date.now = _dn0;
    // carrera: esta instancia anota una memoria MIENTRAS el sondeo (que no la vio) está en vuelo ⇒ gana la anotación
    I._memReset();
    PM.findOne = (f) => { if (f && f.wdFailAmount) { const res = _f1(f); return { select: () => ({ lean: () => new Promise((r) => setTimeout(() => { I._memNote(); r(null); }, 5)) }) }; } return _f1(f); };
    await I._memProbe();
    PM.findOne = (...a) => { pmOps++; return _f1(...a); };
    ok(I._memState().any === true, 'ii: una memoria anotada durante el sondeo no queda pisada por un "no" viejo');

    // --- (i) con MEMORIA pendiente no se espera el backoff largo de `failed`
    old.withdrawMode = 'fail';
    addUser('uno1', 1000);
    r = await plat.migrateUser('id-uno1', { force: true });
    ok(r.status === 'failed' && M('uno1').wdFailAmount === 1000 && M('uno1').wdFailBalance === 1000 && I._memState().any === true, 'i: retiro rechazado ⇒ fallida con memoria 1000 / 1000 (y la bandera queda en "sí")');
    let w0 = wds('uno1');
    r = await plat.migrateUser('id-uno1');
    ok(r.status === 'failed' && wds('uno1') === w0, 'i: dentro de los 10 s NO se reintenta (una ráfaga de pedidos no dispara un intento por pedido)');
    M('uno1').updatedAt = ago(11 * SEC);
    I._breakerSet(Date.now() + MIN);
    r = await plat.migrateUser('id-uno1');
    ok(r.status === 'skip' && r.reason === 'api_down' && wds('uno1') === w0, 'i: con el cortacorriente abierto (plataforma caída) tampoco se arranca, haya o no memoria');
    I._breakerSet(0);
    r = await plat.migrateUser('id-uno1');
    ok(r.status === 'failed' && wds('uno1') === w0 + 1 && M('uno1').attempts === 2, 'i: pasados 10 s SÍ se intenta (antes: había que esperar 2 min, 4 min… hasta 1 h) — y si la vieja sigue rechazando, vuelve a fallar con su memoria');
    r = await plat.migrateUser('id-uno1'); r = await plat.migrateUser('id-uno1'); r = await plat.migrateUser('id-uno1');
    ok(wds('uno1') === w0 + 1, 'i: tres pedidos seguidos después de esa falla ⇒ ningún intento más (espera corta otra vez)');
    old.withdrawMode = 'ok'; M('uno1').updatedAt = ago(11 * SEC);
    r = await plat.migrateUser('id-uno1');
    ok(r.status === 'failed' && wds('uno1') === w0 + 1, 'i: la espera corta crece 10 s por falla seguida (2 fallas ⇒ 20 s): a los 11 s todavía no');
    ok(I._wdFailWaitMs(1) === 10 * SEC && I._wdFailWaitMs(2) === 20 * SEC && I._wdFailWaitMs(6) === 60 * SEC && I._wdFailWaitMs(50) === 60 * SEC, 'i: …con tope de 1 minuto (nunca los minutos / la hora del backoff normal)');
    M('uno1').updatedAt = ago(21 * SEC);
    r = await plat.migrateUser('id-uno1');
    ok(r.status === 'done' && neu.bal.uno1 === 1000 && old.bal.uno1 === 0 && M('uno1').wdFailAmount === 0, 'i: en cuanto la vieja deja retirar se muda TODO (un retiro tardío ya no encuentra saldo) y la memoria se borra');
    // control: SIN memoria el backoff de siempre no cambió
    addUser('uno2', 1000); book('uno2', { status: 'failed', phase: 'check', attempts: 1, updatedAt: ago(11 * SEC) });
    w0 = wds('uno2'); r = await plat.migrateUser('id-uno2');
    ok(r.status === 'failed' && wds('uno2') === w0, 'i: una fallida SIN memoria sigue esperando su backoff normal (2 min): no cambió');
    M('uno2').updatedAt = ago(3 * MIN); r = await plat.migrateUser('id-uno2');
    ok(r.status === 'done', 'i: …y pasado ese tiempo se muda como siempre');

    // --- (ii) la memoria se mantiene AL DÍA con lo que la app mueve en la vieja ⇒ el retiro tardío se detecta igual
    old.withdrawMode = 'fail';
    addUser('dos1', 1000);
    await plat.migrateUser('id-dos1', { force: true });
    old.withdrawMode = 'ok';
    await oldOps('dos1'); // +200 +300 +50 +25 −500 (la carga pasa por migrateUser, que no reintenta: menos de 10 s)
    ok(old.bal.dos1 === 1075 && M('dos1').wdFailBalance === 1075 && M('dos1').wdFailAmount === 1000 && U('dos1').platform === 'jugaygana', 'ii: carga +200, regalos +300 / +50, bono +25 y retiro −500 por la app ⇒ el saldo esperado de la memoria pasa de 1000 a 1075 :: ' + JSON.stringify([old.bal.dos1, M('dos1').wdFailBalance]));
    old.bal.dos1 -= 1000; // aterriza el retiro tardío de la mudanza
    M('dos1').updatedAt = ago(11 * SEC);
    w0 = wds('dos1'); const dN = neu.calls.length;
    r = await plat.migrateUser('id-dos1');
    ok(r.status === 'review' && M('dos1').status === 'review' && M('dos1').amount === 1000 && U('dos1').platform === 'jugaygana' && U('dos1').platformMigrating === true && wds('dos1') === w0 && neu.calls.length === dN,
      'ii: aterriza el retiro tardío (saldo 75) ⇒ REVISIÓN por los $1.000 (antes: 75 > 1000−1000+1 ⇒ mudaba $75, borraba la memoria y los $1.000 se perdían sin alerta) :: ' + JSON.stringify({ r: r.status, st: M('dos1').status }));
    r = await plat.resolveReview('id-dos1', { withdrawn: true, by: 'admin' });
    ok(r.ok && neu.bal.dos1 === 1000 && U('dos1').platform === 'partner', 'ii: la persona confirma ⇒ se cargan los $1.000');
    // una operación que NO salió bien no toca la memoria; un usuario sin memoria no recibe ninguna
    old.withdrawMode = 'fail'; addUser('dos2', 1000); await plat.migrateUser('id-dos2', { force: true });
    r = await plat.withdrawFromUser('dos2', 300, 'retiro', null, {});
    ok(r.success === false && M('dos2').wdFailBalance === 1000, 'ii: un retiro por la app que la vieja rechazó NO corre la memoria');
    old.withdrawMode = 'ok';
    addUser('dos3', 500); book('dos3', { status: 'failed', phase: 'check', attempts: 1, updatedAt: new Date(), wdFailAmount: 0, wdFailBalance: 0 });
    await plat.creditUserBalance('dos3', 100, null, {});
    ok(M('dos3').wdFailBalance === 0 && M('dos3').wdFailAmount === 0, 'ii: sin memoria la escritura condicional no cambia nada');
    // un usuario ya mudado (jugaygana.io) no pasa por el ajuste
    pmOps = 0; await plat.creditUserBalance('uno1', 10, null, { ignoreGlobalRollover: true });
    ok(pmOps === 0, 'ii: las operaciones de un usuario de jugaygana.io no tocan el libro');

    // --- (iii) memoria + saldo MENOR al esperado sin llegar al umbral ⇒ se muda, pero queda MARCADO (no se borra en silencio)
    old.withdrawMode = 'fail'; addUser('tres1', 1000); await plat.migrateUser('id-tres1', { force: true }); old.withdrawMode = 'ok';
    old.bal.tres1 = 300; // p. ej. el retiro de 1000 aterrizó y además ganó 300 en el casino — o jugó y perdió 700: no se puede saber
    M('tres1').updatedAt = ago(11 * SEC); let al0 = alerts.length;
    r = await plat.migrateUser('id-tres1');
    let m3 = M('tres1');
    ok(r.status === 'done' && neu.bal.tres1 === 300 && U('tres1').platform === 'partner', 'iii: la mudanza NO se frena (se mudan los $300 que hay)');
    ok(m3.wdGapOpen === true && m3.wdGapBalance === 300 && m3.wdGapExpected === 1000 && m3.wdGapAmount === 1000 && !!m3.wdGapAt && m3.wdFailAmount === 0, 'iii: queda la MARCA en el libro (encontrado 300, esperado 1000, retiro 1000) :: ' + JSON.stringify([m3.wdGapOpen, m3.wdGapBalance, m3.wdGapExpected, m3.wdGapAmount]));
    ok(alerts.slice(al0).some((t) => /PARA MIRAR/.test(t) && /tres1/.test(t) && /historial de JUGAYGANA/.test(t)), 'iii: y un aviso que dice qué mirar');
    let att = await plat.migrationAttention();
    ok(att.wdGap >= 1 && att.total >= att.wdGap, 'iii: cuenta en el contador de atención');
    const attBefore = att.wdGap, totBefore = att.total;
    let sus = await plat.migrationSuspects({});
    let g3 = (sus.memoryGaps || []).find((x) => x.username === 'tres1');
    ok(g3 && g3.missing === 700 && /historial de JUGAYGANA/.test(g3.what) && sus.gapOpen >= 1 && (await plat.listWdGaps()).some((x) => x.username === 'tres1'), 'iii: sale en migrationSuspects (`memoryGaps`, con el texto de qué mirar) y en la lista liviana');
    r = await plat.ackWdGap('id-tres1', 'jefe');
    att = await plat.migrationAttention();
    ok(r.ok && M('tres1').wdGapOpen === false && M('tres1').wdGapAckBy === 'jefe' && M('tres1').wdGapBalance === 300 && att.wdGap === attBefore - 1 && att.total === totBefore - 1, 'iii: "ya lo miré" ⇒ sale del contador; los datos quedan en el libro');
    r = await plat.ackWdGap('id-tres1', 'jefe');
    ok(!r.ok, 'iii: marcarla dos veces: la segunda avisa que ya estaba');
    // saldo igual o MAYOR al esperado ⇒ sin marca
    old.withdrawMode = 'fail'; addUser('tres2', 1000); await plat.migrateUser('id-tres2', { force: true }); old.withdrawMode = 'ok';
    old.bal.tres2 = 1400; M('tres2').updatedAt = ago(11 * SEC); al0 = alerts.length;
    r = await plat.migrateUser('id-tres2');
    ok(r.status === 'done' && neu.bal.tres2 === 1400 && !M('tres2').wdGapOpen && !alerts.slice(al0).some((t) => /PARA MIRAR/.test(t)), 'iii: saldo mayor al esperado (ganó) ⇒ se muda sin marca ni aviso');
    // rama sin retiro (saldo < $1) con memoria corrida por un retiro de la app
    old.withdrawMode = 'fail'; addUser('tres3', 1000); await plat.migrateUser('id-tres3', { force: true }); old.withdrawMode = 'ok';
    await plat.withdrawFromUser('tres3', 600, 'retiro', null, {}); // memoria: esperado 400
    old.bal.tres3 = 0.3; M('tres3').updatedAt = ago(11 * SEC);
    r = await plat.migrateUser('id-tres3');
    ok(r.status === 'done' && M('tres3').wdGapOpen === true && M('tres3').wdGapExpected === 400 && M('tres3').wdGapBalance === 0.3, 'iii: también en la rama sin retiro (saldo menor a $1): esperado 400, encontrado 0,30 ⇒ marcado');

    // --- N3: candados sin dueño con la MISMA marca de tiempo que el último de la página
    PM.findOne = _f1; PM.updateOne = _u1; PM.findOneAndUpdate = _fu1; PM.find = _fi1;
    const T0 = Date.now() - 60 * MIN; const same = new Date(T0 + 19 * 1000);
    const left = User.rows.filter((x) => x.platformMigrating === true).map((x) => x.username); for (const x of User.rows) if (x.platformMigrating === true) { x.platformMigrating = false; x.platformMigratingAt = null; } // (candados que dejaron pruebas anteriores: fuera, para que la página sea exactamente la armada acá)
    void left;
    for (let i = 0; i < I.ZOMBIE_SCAN; i++) { const n = 'own' + i; addUser(n, 0); U(n).platformMigrating = true; U(n).platformMigratingAt = i === I.ZOMBIE_SCAN - 1 ? same : new Date(T0 + i * 1000); book(n, { status: 'running', phase: 'check', lockedAt: new Date(Date.now() + 30 * MIN) }); } // con dueño (mudanza viva): no se tocan
    for (let i = 0; i < 3; i++) { const n = 'zms' + i; addUser(n, 0); U(n).platformMigrating = true; U(n).platformMigratingAt = new Date(same.getTime()); } // sin libro, mismo milisegundo que el último de la página
    I._zombieReset();
    await plat.migrationTick(); await plat.migrationTick();
    ok(['zms0', 'zms1', 'zms2'].every((n) => U(n).platformMigrating === false), 'N3: zombis con la misma marca de tiempo que el último de una página llena se levantan en la pasada siguiente (antes: el cursor `$gt` los salteaba mientras la página de adelante siguiera llena) :: ' + JSON.stringify(['zms0', 'zms1', 'zms2'].map((n) => U(n).platformMigrating)));
    ok(Array.from({ length: I.ZOMBIE_SCAN }, (_, i) => 'own' + i).every((n) => U(n).platformMigrating === true), 'N3: los que tienen dueño siguen con su candado');
    for (let i = 0; i < I.ZOMBIE_SCAN; i++) { const n = 'own' + i; U(n).platformMigrating = false; U(n).platformMigratingAt = null; PM.rows.splice(PM.rows.indexOf(M(n)), 1); }
    I._zombieReset();
  }

  // ------------------------------------------------------------------------------------------------
  console.log('\n22) #226 — N2: los tres reclamos de reembolso ante una EXCEPCIÓN de la acreditación (código real recortado de server.js)');
  {
    const srv = require('fs').readFileSync(path.resolve(__dirname, '../server.js'), 'utf8');
    const parts = srv.split('      let depositResult;\n').slice(1).map((x) => x.slice(0, x.indexOf('      if (!depositResult.success) {')));
    ok(parts.length === 3 && parts.every((x) => /plat\.creditUserBalance\(/.test(x) && /creditErr/.test(x) && x.length < 6000), 'se encontraron los tres bloques (diario, semanal, mensual)');
    const kinds = ['diario', 'semanal', 'mensual'];
    for (let i = 0; i < parts.length; i++) {
      const run = async (credit) => {
        const T = { del: 0, upd: [], alerts: [], json: null };
        const known = {
          plat: { creditUserBalance: credit }, logger: { info() {}, warn() {}, error() {} },
          RefundClaim: { deleteOne: () => { T.del++; return Promise.resolve({}); }, updateOne: (f, u) => { T.upd.push(u); return Promise.resolve({}); } },
          _alertMoneyAmbiguous: async (...a) => { T.alerts.push(a); }, res: { json: (x) => { T.json = x; return 'RESPONDIDO'; } },
          username: 'pepe', userId: 'id-pepe', refundAmount: 500, jugayganaUserId: 7, _refundClaimId: 'rc1', _refundPeriodKey: 'k', String, Promise
        };
        const scope = new Proxy(known, { has: (t, k) => typeof k === 'string' && k !== '__out', get: (t, k) => (k in t ? t[k] : (k === Symbol.unscopables ? undefined : 'x')) });
        const fn = new Function('scope', 'return (async () => { with (scope) { let depositResult;\n' + parts[i] + '\n return { fall: depositResult }; } })();');
        const out = await fn(scope);
        return Object.assign(T, { out });
      };
      // (a) excepción de RUTEO (no se envió nada) ⇒ se libera la reserva, el cliente puede reintentar
      let t = await run(async () => { throw Object.assign(new Error('MongoNetworkError'), { platformNotSent: true }); });
      ok(t.del === 1 && t.upd.length === 0 && t.alerts.length === 0 && t.json && t.json.canClaim === true && t.out === 'RESPONDIDO', `N2 ${kinds[i]}: excepción de ruteo (platformNotSent) ⇒ reserva liberada, sin alerta, puede reintentar`);
      // (b) cualquier otra excepción ⇒ AMBIGUO: reserva conservada + verifyPending + alerta, NO puede reintentar
      t = await run(async () => { throw new Error('socket hang up'); });
      ok(t.del === 0 && t.upd.length === 1 && t.upd[0].$set.verifyPending === true && t.upd[0].$set.transactionId === 'VERIFICAR' && t.alerts.length === 1 && t.alerts[0][0] === 'Reembolso' && t.alerts[0][3] === 500 && /socket hang up/.test(t.alerts[0][4]) && t.json && t.json.canClaim === false && t.json.success === false,
        `N2 ${kinds[i]}: excepción con envío posible ⇒ la reserva NO se libera, queda verifyPending + alerta de plata y el cliente no puede volver a reclamar (antes: reserva liberada ⇒ posible doble cobro) :: ` + JSON.stringify({ del: t.del, upd: t.upd.length, alerts: t.alerts.length, json: t.json }));
      // (c) ambiguo devuelto (no excepción): igual que antes
      t = await run(async () => ({ success: false, ambiguous: true, error: 'timeout' }));
      ok(t.del === 0 && t.upd.length === 1 && t.alerts.length === 1 && t.json.canClaim === false, `N2 ${kinds[i]}: resultado ambiguo (sin excepción) ⇒ igual que antes`);
      // (d) éxito y rechazo limpio: siguen de largo sin tocar la reserva acá
      t = await run(async () => ({ success: true, data: {} }));
      ok(t.del === 0 && t.upd.length === 0 && t.alerts.length === 0 && t.json === null && t.out && t.out.fall && t.out.fall.success === true, `N2 ${kinds[i]}: acreditación OK ⇒ sigue de largo (camino normal sin cambios)`);
      t = await run(async () => ({ success: false, error: 'rechazado' }));
      ok(t.del === 0 && t.upd.length === 0 && t.alerts.length === 0 && t.json === null && t.out.fall.success === false, `N2 ${kinds[i]}: rechazo limpio ⇒ sigue a la rama de siempre (que libera la reserva)`);
    }
  }

  // ── #254: un nombre con punto se le PRUEBA a jugaygana.io (antes se frenaba sin preguntar) ──
  {
    console.log('\n#254 nombres con punto');
    await cfg({ mode: 'all', paused: false, pausedTeams: {}, capARS: 200000, createMissing: true, lockOldAccount: false });
    const _cr = girox.createPlatformUser; let looseSeen = null, creates = 0;
    // (a) la plataforma lo acepta ⇒ se muda con su plata
    girox.createPlatformUser = async (a) => { creates++; looseSeen = a.loose; return _cr(a); };
    addUser('VIP.02', 500, false);
    let r = await plat.migrateUser('id-VIP.02');
    ok(r.touched === true && U('VIP.02').platform === 'partner' && looseSeen === true && neu.bal['VIP.02'] === 500 && !old.bal['VIP.02'], '#254: nombre con punto aceptado por la plataforma ⇒ se muda con su saldo');
    // (b) la plataforma lo rechaza ⇒ frenado, sin tocar la plata, con SU respuesta
    girox.createPlatformUser = async () => { creates++; return { success: false, error: 'username format is invalid', code: 'validation_error', httpStatus: 422, alreadyExists: true }; };
    addUser('no.va', 700, false);
    const w0 = old.calls.filter((c) => c[0] === 'withdraw').length;
    r = await plat.migrateUser('id-no.va');
    let bk = PM.rows.find((x) => x.userId === 'id-no.va');
    ok(r.status === 'held' && r.reason === 'invalid_username' && old.bal['no.va'] === 700 && old.calls.filter((c) => c[0] === 'withdraw').length === w0 && U('no.va').platformMigrating !== true && U('no.va').platform !== 'partner', '#254: rechazado ⇒ frenado, sin retiro y sin candado');
    ok(bk && /rechazó crear ese nombre: username format is invalid/.test(bk.lastError || ''), '#254: el motivo es lo que contestó la plataforma');
    // (c) no se le vuelve a preguntar hasta las 6 h (lo recuerda el LIBRO); "Mudar ahora" sí
    const c0 = creates;
    r = await plat.migrateUser('id-no.va');
    ok(r.status === 'held' && creates === c0, '#254: rechazado hace poco ⇒ no se vuelve a preguntar');
    bk.updatedAt = new Date(Date.now() - 5 * 3600 * 1000);
    r = await plat.migrateUser('id-no.va');
    ok(r.status === 'held' && creates === c0, '#254: a las 5 h todavía no');
    bk = PM.rows.find((x) => x.userId === 'id-no.va'); bk.updatedAt = new Date(Date.now() - 7 * 3600 * 1000);
    r = await plat.migrateUser('id-no.va');
    ok(r.status === 'held' && creates === c0 + 1, '#254: pasadas 6 h se le vuelve a preguntar una vez');
    r = await plat.migrateUser('id-no.va', { force: true });
    ok(r.status === 'held' && creates === c0 + 2, '#254: "Mudar ahora" vuelve a preguntar');
    // (c2) libro frenado por la versión ANTERIOR (nunca se le preguntó a la plataforma) ⇒ se muda solo
    girox.createPlatformUser = async (a) => { creates++; return _cr(a); };
    addUser('viejo.01', 300, false);
    PM.rows.push({ id: 'bk-viejo', userId: 'id-viejo.01', username: 'viejo.01', status: 'held', phase: 'check', reason: 'invalid_username', updatedAt: new Date(Date.now() - 48 * 3600 * 1000), startedAt: new Date(Date.now() - 48 * 3600 * 1000) });
    r = await plat.migrateUser('id-viejo.01');
    ok(r.touched === true && neu.bal['viejo.01'] === 300, '#254: un frenado de la versión anterior se vuelve a probar y se muda');
    // (c3) un nombre que ni se prueba (espacio / signo) sigue frenado y nunca se reintenta solo
    addUser('ma lo!', 100, false);
    PM.rows.push({ id: 'bk-malo', userId: 'id-ma lo!', username: 'ma lo!', status: 'held', phase: 'check', reason: 'invalid_username', updatedAt: new Date(Date.now() - 48 * 3600 * 1000) });
    const c1 = creates; r = await plat.migrateUser('id-ma lo!');
    ok(r.status === 'held' && creates === c1 && old.bal['ma lo!'] === 100, '#254: un nombre imposible no se prueba');
    // (c4) H1: la plataforma lo crea pero después no lo devuelve con ese nombre ⇒ frenado SIN retirar
    const _lkH = girox.lookupPlayer;
    girox.createPlatformUser = async () => ({ success: true });
    addUser('se.pierde', 900, false);
    let wH = old.calls.filter((c) => c[0] === 'withdraw').length;
    r = await plat.migrateUser('id-se.pierde');
    ok(r.status === 'held' && r.reason === 'invalid_username' && old.bal['se.pierde'] === 900 && old.calls.filter((c) => c[0] === 'withdraw').length === wH && U('se.pierde').platformMigrating !== true, '#254 H1: creado pero no aparece ⇒ frenado, no se retira');
    let nLk = 0; girox.lookupPlayer = async (u) => (u === 'Otro.Nom' ? (nLk++ === 0 ? { state: 'not_found' } : { state: 'found', player: { username: 'otronom', balance: 0 } }) : _lkH(u));
    addUser('Otro.Nom', 900, false);
    r = await plat.migrateUser('id-Otro.Nom');
    ok(r.status === 'held' && old.bal['Otro.Nom'] === 900 && /lo guardó como otronom/.test((PM.rows.find((x) => x.userId === 'id-Otro.Nom') || {}).lastError || ''), '#254 H1: guardado con otro nombre ⇒ frenado, no se retira');
    // (c5) la plataforma no acepta ni buscarlo
    girox.lookupPlayer = async (u) => (u === 'ni.busca' ? { state: 'error', error: 'invalid username', httpStatus: 422 } : _lkH(u));
    addUser('ni.busca', 200, false);
    r = await plat.migrateUser('id-ni.busca');
    ok(r.status === 'held' && r.reason === 'invalid_username' && old.bal['ni.busca'] === 200 && U('ni.busca').platformMigrating !== true, '#254: rechazo al buscar ⇒ frenado');
    girox.lookupPlayer = _lkH;
    // (d) un fallo que NO es rechazo del nombre (caída) no lo frena como nombre inválido
    girox.createPlatformUser = async () => ({ success: false, error: 'timeout', httpStatus: null });
    addUser('cae.da', 100, false);
    r = await plat.migrateUser('id-cae.da');
    ok(r.status === 'failed' && old.bal['cae.da'] === 100, '#254: plataforma caída ⇒ fallo común, se reintenta después');
    // (e) nombre normal: se sigue mandando sin `loose`
    girox.createPlatformUser = async (a) => { looseSeen = a.loose; return _cr(a); };
    addUser('normal_254', 50, false);
    r = await plat.migrateUser('id-normal_254');
    ok(r.touched === true && looseSeen === false, '#254: un nombre normal no cambia');
    girox.createPlatformUser = _cr;
  }

  // ── #258: usuario que la JUGAYGANA vieja CONFIRMA que no tiene ⇒ se muda sin mover plata ──
  {
    console.log('\n#258 no existe en la vieja');
    await cfg({ mode: 'all', paused: false, pausedTeams: {}, capARS: 200000, createMissing: true, lockOldAccount: true });
    const _bl = jugayganaMovements.getUserBalanceWithRetry, _lku = jugaygana.lookupUserOrError;
    let lookups = 0, answer = { status: 'not_found', explicit: true }, balErr = { success: false, error: 'Usuario no encontrado', attemptsExhausted: true };
    jugayganaMovements.getUserBalanceWithRetry = async (u) => (/^fan/.test(u) ? balErr : _bl(u));
    jugaygana.lookupUserOrError = async () => { lookups++; return typeof answer === 'function' ? answer(lookups) : answer; };
    const mk = (n, extra) => { const u = addUser(n, 0, false); delete old.bal[n]; delete u.jugayganaUserId; Object.assign(u, extra || {}); return u; };
    const run = async (n, o) => { lookups = 0; const w0 = old.calls.length; const r = await plat.migrateUser('id-' + n, o); return { r, calls: old.calls.slice(w0), bk: PM.rows.find((x) => x.userId === 'id-' + n) }; };
    // (a) confirmado dos veces ⇒ mudado con $0, sin retiro, sin intentar cerrar una cuenta que no existe
    mk('fan1');
    let x = await run('fan1');
    ok(x.r.touched === true && U('fan1').platform === 'partner' && lookups === 2 && !x.calls.some((c) => c[1] === 'fan1'), '#258: la vieja confirma que no existe ⇒ mudado sin mover plata ni tocar la vieja');
    ok(x.bk && x.bk.status === 'done' && x.bk.oldAbsent === true && x.bk.oldLocked === true && (Number(x.bk.amount) || 0) === 0 && U('fan1').platformMigrating !== true && (await plat.lockOldAccount('id-fan1')).already === true && !old.calls.some((c) => c[1] === 'fan1'), '#258: el libro queda cerrado, marcado "no existía en la vieja", sin candado');
    // (b) la app SÍ lo tuvo en la vieja (tiene id) ⇒ no se da por inexistente
    mk('fan2', { jugayganaUserId: 123 });
    x = await run('fan2');
    ok(x.r.status === 'failed' && lookups === 0 && U('fan2').platform !== 'partner', '#258: si la app lo conoció en la vieja (tiene id) ⇒ falla como siempre');
    // (c) la vieja no respondió (transient) ⇒ nunca se da por inexistente
    balErr = { success: false, transient: true, error: 'no se pudo consultar (No hay sesión válida)', attemptsExhausted: true };
    mk('fan3'); x = await run('fan3');
    ok(x.r.status === 'failed' && lookups === 0 && U('fan3').platform !== 'partner', '#258: la vieja no respondió ⇒ falla y reintenta, no se muda');
    balErr = { success: false, error: 'Usuario no encontrado', attemptsExhausted: true };
    // (d) "no encontrado" pero NO explícito (formato raro / página llena) ⇒ no
    answer = { status: 'not_found', explicit: false };
    mk('fan4'); x = await run('fan4');
    ok(x.r.status === 'failed' && U('fan4').platform !== 'partner', '#258: respuesta no explícita ⇒ no se muda');
    // (e) la segunda consulta ya no confirma (error, o apareció) ⇒ no
    answer = (n) => (n === 1 ? { status: 'not_found', explicit: true } : { status: 'error', error: 'timeout' });
    mk('fan5'); x = await run('fan5');
    ok(x.r.status === 'failed' && lookups === 2 && U('fan5').platform !== 'partner', '#258: la segunda consulta falla ⇒ no se muda');
    answer = (n) => (n === 1 ? { status: 'not_found', explicit: true } : { status: 'found', user: { id: 9, balance: 500 } });
    mk('fan6'); x = await run('fan6');
    ok(x.r.status === 'failed' && U('fan6').platform !== 'partner', '#258: en la segunda consulta aparece ⇒ no se muda');
    // (f) con memoria de un retiro dudoso ⇒ no
    answer = { status: 'not_found', explicit: true };
    mk('fan7'); PM.rows.push({ id: 'bk-fan7', userId: 'id-fan7', username: 'fan7', status: 'failed', phase: 'check', wdFailAmount: 300, wdFailBalance: 300, round: 1, attempts: 1, updatedAt: new Date(Date.now() - 3 * 3600 * 1000) });
    x = await run('fan7', { force: true });
    ok(x.r.status === 'failed' && lookups === 0 && U('fan7').platform !== 'partner', '#258: con memoria de un retiro dudoso ⇒ no se da por inexistente');
    // (f2) rastro local de vida en la vieja (una carga registrada / saldo viejo en el libro / no se pudo mirar) ⇒ no
    mk('fan9'); txWorld.has = ['fan9']; x = await run('fan9');
    ok(x.r.status === 'failed' && lookups === 0 && U('fan9').platform !== 'partner', '#258: tiene una carga registrada ⇒ no se da por inexistente');
    txWorld.has = []; txWorld.fail = true; mk('fan10'); x = await run('fan10');
    ok(x.r.status === 'failed' && lookups === 0, '#258: no se pudo mirar si tuvo cargas ⇒ no se da por inexistente'); txWorld.fail = false;
    mk('fan11'); PM.rows.push({ id: 'bk-fan11', userId: 'id-fan11', username: 'fan11', status: 'failed', phase: 'check', oldBalance: 800, round: 1, attempts: 1, updatedAt: new Date(Date.now() - 3 * 3600 * 1000) });
    x = await run('fan11', { force: true });
    ok(x.r.status === 'failed' && lookups === 0, '#258: el libro tenía saldo viejo anotado ⇒ no se da por inexistente');
    // (f3) M1: dado por inexistente y después APARECE en la vieja ⇒ el control de residuos le saca la marca y traslada el saldo
    {
      const bk1 = PM.rows.find((r) => r.userId === 'id-fan1');
      bk1.oldRecheckAt = new Date(Date.now() - 1000);
      const _gb = jugayganaMovements.getUserBalance;
      jugayganaMovements.getUserBalance = async (u) => (u === 'fan1' ? { success: true, balance: 0 } : { success: false, error: 'Usuario no encontrado' });
      await plat.migrationTick();
      jugayganaMovements.getUserBalance = _gb;
      const b2 = PM.rows.find((r) => r.userId === 'id-fan1');
      ok(b2.oldAbsent === false && (b2.oldLocked === false || old.calls.some((c) => c[0] === 'password' && c[1] === 'fan1')), '#258 M1: si después aparece en la vieja, se le saca la marca "no existía" y la cuenta queda para cerrar (o ya se cerró de verdad)');
    }
    // (g) consulta que tira ⇒ no
    answer = () => { throw new Error('boom'); };
    mk('fan8'); x = await run('fan8');
    ok(x.r.status === 'failed' && U('fan8').platform !== 'partner', '#258: la consulta tira ⇒ no se muda');
    jugayganaMovements.getUserBalanceWithRetry = _bl; jugaygana.lookupUserOrError = _lku;
  }

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ Todo OK');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
