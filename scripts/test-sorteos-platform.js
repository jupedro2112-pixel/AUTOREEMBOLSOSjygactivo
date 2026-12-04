// #225b SORTEOS — las piezas REALES que el test del server reemplaza por dobles:
//   1) `src/services/platform.js` real (`getPartnerPlayStats`, `getOldWagered`, `readsOldPlay`) sobre clientes falsos, con el corte
//      fijo del 1-ene-2027 y la lectura única del mudado;
//   2) `parseRoyaltyResponse` real (recortado de referralRevenueService.js): `totalsFound` distingue "apostó 0" de "no vino el dato"
//      sin cambiar nada de lo que usan reembolsos / referidos;
//   3) `_createNotifBatchFromBody` real (recortado de server.js): validación del lote "sólo aviso" (`giftType:'none'`).
//   node scripts/test-sorteos-platform.js
const Module = require('module'); const path = require('path'); const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const root = path.join(__dirname, '..');
// ---------- 1) platform.js real ----------
const model = () => ({ findOne: () => ({ select: () => ({ lean: async () => null }), lean: async () => null }), find: () => ({ select: () => ({ lean: async () => [] }) }), updateOne: async () => ({}), countDocuments: async () => 0 });
let netwin = async () => ({ success: true, totalsFound: true, totalBets: 1234.5, totalGgr: 10 }); const netwinCalls = []; let dateFmt = 'epoch_s';
let batch = async (names) => ({ success: true, players: Object.fromEntries(names.map((n) => [n.toUpperCase(), { wagered: '500', bonusGranted: 20 }])) });
const stubs = {
  uuid: { v4: () => 'u' + Math.random().toString(36).slice(2) },
  [path.resolve(root, 'src/utils/logger.js')]: { info() {}, warn() {}, error() {}, debug() {} },
  [path.resolve(root, 'jugaygana.js')]: { errToString: (e) => (e && typeof e === 'object' ? String(e.message || JSON.stringify(e)) : String(e)) },
  [path.resolve(root, 'jugaygana-movements.js')]: {},
  [path.resolve(root, 'src/services/jugayganaService.js')]: {},
  [path.resolve(root, 'src/services/referralRevenueService.js')]: { getUserNetwinForDateRange: (...a) => { netwinCalls.push(a); return netwin(...a); }, getDateFormat: () => dateFmt },
  [path.resolve(root, 'src/services/giroxService.js')]: { setKeyResolver() {}, isEnabled: () => true, errToString: (e) => String((e && e.message) || e || ''), getPlayersStatsBatch: (...a) => batch(...a) },
  [path.resolve(root, 'src/models/User.js')]: model(), [path.resolve(root, 'src/models/Config.js')]: model(), [path.resolve(root, 'src/models/PlatformMigration.js')]: model()
};
const origResolve = Module._resolveFilename, origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (stubs[request]) return stubs[request];
  let resolved = null; try { resolved = origResolve.call(Module, request, parent, ...rest); } catch (_) {}
  if (resolved && stubs[resolved]) return stubs[resolved];
  return origLoad.call(Module, request, parent, ...rest);
};
const plat = require('../src/services/platform');
(async () => {
  const A = new Date('2026-12-01T03:00:00Z'), B = new Date('2026-12-20T03:00:00Z');
  // jugaygana.io por lote: nombres sin importar mayúsculas, números normalizados, quien no vino no aparece, falla ⇒ success:false con texto
  let r = await plat.getPartnerPlayStats(['lalo', 'Juan'], A, B, 't'); assert.deepStrictEqual(r, { success: true, players: { lalo: { wagered: 500, bonusGranted: 20 }, Juan: { wagered: 500, bonusGranted: 20 } } });
  batch = async () => ({ success: true, players: { LALO: { wagered: 7 } } }); r = await plat.getPartnerPlayStats(['lalo', 'falta'], A, B); assert.deepStrictEqual(r.players, { lalo: { wagered: 7, bonusGranted: 0 } });
  batch = async () => ({ success: false, error: { message: 'rate limit' } }); r = await plat.getPartnerPlayStats(['lalo'], A, B); assert.ok(r.success === false && r.error === 'rate limit' && !/object Object/.test(r.error));
  assert.deepStrictEqual(await plat.getPartnerPlayStats([], A, B), { success: true, players: {} });
  // JUGAYGANA vieja de a un jugador
  r = await plat.getOldWagered('lalo', null, A, B); assert.ok(!r.success && r.code === 'no_id' && r.kind === 'player' && netwinCalls.length === 0, 'sin id: ni se consulta');
  r = await plat.getOldWagered('lalo', 7, A, B, 'sorteo'); assert.deepStrictEqual(r, { success: true, wagered: 1234.5 }); assert.deepStrictEqual(netwinCalls[0], ['lalo', 7, A, B, 'sorteo']);
  netwin = async () => ({ success: true, totalsFound: false, totalBets: 0 }); r = await plat.getOldWagered('lalo', 7, A, B); assert.ok(!r.success && r.code === 'empty' && r.kind === 'player', 'A3: 200 sin totals.ARS NO es "apostó 0"');
  netwin = async () => ({ success: true, totalBets: 0 }); r = await plat.getOldWagered('lalo', 7, A, B); assert.ok(!r.success && r.code === 'empty', 'sin el campo totalsFound tampoco se da por leído');
  netwin = async () => ({ success: true, totalsFound: true, totalBets: 0 }); r = await plat.getOldWagered('lalo', 7, A, B); assert.deepStrictEqual(r, { success: true, wagered: 0 }, 'un 0 con totales SÍ es una lectura');
  for (const [err, kind] of [['HTTP 502', 'net'], ['HTTP 503', 'net'], ['HTTP 403', 'net'], ['HTTP 429', 'net'], ['HTTP 200', 'net'], ['HTTP 422', 'player'], ['HTTP 404', 'player'], ['timeout of 20000ms exceeded', 'net'], ['No hay sesión válida en JUGAYGANA.', 'net'], ['Error parseando respuesta: x', 'player']]) {
    netwin = async () => ({ success: false, error: err, totalGgr: 0 }); r = await plat.getOldWagered('lalo', 7, A, B); assert.ok(!r.success && r.kind === kind, err + ' ⇒ ' + kind + ' (dio ' + r.kind + ')');
  }
  netwin = async () => ({ success: false, error: { message: 'objeto' } }); r = await plat.getOldWagered('lalo', 7, A, B); assert.strictEqual(r.error, 'objeto');
  netwin = async () => { throw new Error('ECONNRESET'); }; r = await plat.getOldWagered('lalo', 7, A, B); assert.ok(!r.success && r.kind === 'net' && r.error === 'ECONNRESET', 'una excepción no se escapa');
  netwin = async () => ({ success: true, totalsFound: true, totalBets: -5 }); r = await plat.getOldWagered('lalo', 7, A, B); assert.ok(!r.success && r.code === 'bad');
  // readsOldPlay: ¿se le suma a un MUDADO lo apostado en la vieja? (antes del corte fijo; sólo si el rango empieza antes de mudarse)
  const RealNow = Date.now; const cutoff = Date.parse('2027-01-01T00:00:00-03:00'); assert.strictEqual(plat.OLD_NETWIN_CUTOFF_MS === undefined || plat.OLD_NETWIN_CUTOFF_MS === cutoff, true);
  Date.now = () => Date.parse('2026-12-20T12:00:00Z');
  assert.strictEqual(plat.readsOldPlay({ jugayganaUserId: 7, platformMigratedAt: new Date('2026-12-10T00:00:00Z') }, A), true, 'se mudó a mitad del período: hay que leer la vieja');
  assert.strictEqual(plat.readsOldPlay({ jugayganaUserId: 7, platformMigratedAt: new Date('2026-11-20T00:00:00Z') }, A), false, 'se mudó antes del período: nada que leer');
  assert.strictEqual(plat.readsOldPlay({ jugayganaUserId: 7 }, A), true, 'sin fecha de mudanza: se lee');
  assert.strictEqual(plat.readsOldPlay({ jugayganaUserId: null, platformMigratedAt: new Date('2026-12-10T00:00:00Z') }, A), false, 'sin id no se puede leer');
  assert.strictEqual(plat.readsOldPlay(null, A), false);
  Date.now = () => cutoff - 1000; assert.strictEqual(plat.readsOldPlay({ jugayganaUserId: 7, platformMigratedAt: new Date('2026-12-10T00:00:00Z') }, A), true, 'un segundo antes del corte');
  Date.now = () => cutoff; assert.strictEqual(plat.readsOldPlay({ jugayganaUserId: 7, platformMigratedAt: new Date('2026-12-10T00:00:00Z') }, A), false, 'desde el corte fijo (1-ene-2027 00:00 ART) la vieja no se consulta para un mudado');
  Date.now = RealNow;
  console.log('✔ platform.js real: lote de jugaygana.io · lectura de la vieja (tipos de falla, sin totales) · readsOldPlay con el corte fijo');
  // ---------- 2) parseRoyaltyResponse real ----------
  const rs = fs.readFileSync(path.join(root, 'src/services/referralRevenueService.js'), 'utf8'); const i = rs.indexOf('function parseRoyaltyResponse('); const j = rs.indexOf('\n}\n', i);
  const pc = { logger: { info() {}, warn() {}, error() {} }, REVENUE_CHILD_USER_ID_FIELD: 'child_user_id', Number, Math, isNaN }; vm.createContext(pc); vm.runInContext(rs.slice(i, j + 2), pc);
  let p = pc.parseRoyaltyResponse({ data: { totals: { ARS: { total_bets: 123450, total_wins: 100000, total_ggr: 23450 } }, providers: [] } }, 'u', 'x'); assert.ok(p.success && p.totalsFound === true && p.totalBets === 1234.5 && p.totalGgr === 234.5);
  p = pc.parseRoyaltyResponse({ totals: { ARS: { total_bets: 0 } } }, 'u', 'x'); assert.ok(p.success && p.totalsFound === true && p.totalBets === 0, 'totales en 0 = dato leído');
  for (const body of [{}, { data: {} }, { totals: {} }, { totals: { USD: { total_bets: 5 } } }, { message: 'ok' }]) { p = pc.parseRoyaltyResponse(body, 'u', 'x'); assert.ok(p.success === true && p.totalsFound === false && p.totalBets === 0 && p.totalGgr === 0, 'sin totals.ARS: sigue success (reembolsos/referidos igual que antes) pero totalsFound:false — ' + JSON.stringify(body)); }
  console.log('✔ parseRoyaltyResponse real: totalsFound (campo nuevo, el resto igual)');
  // ---------- 2b) #225c (C1): fin del día ARGENTINO para el "día por día", con el formateador REAL de fechas ----------
  const fi = rs.indexOf('function _artParts('); const fj = rs.indexOf('\n}\n', rs.indexOf('function formatRevenueDate(')); const fc = { Intl, getDateFormat: () => dateFmt }; vm.createContext(fc); vm.runInContext(rs.slice(fi, fj + 2), fc);
  const sent = (fmt) => { dateFmt = fmt; const d = plat.oldDayEnd('2027-01-11'); return fc.formatRevenueDate(d, Math.floor(d.getTime() / 1000)); };
  assert.strictEqual(sent('epoch_s'), Date.parse('2027-01-11T23:59:59-03:00') / 1000, 'epoch_s: 23:59:59 de ARGENTINA (no 20:59:59)');
  assert.strictEqual(sent('epoch_ms'), Date.parse('2027-01-11T23:59:59-03:00'));
  assert.strictEqual(sent('datetime_utc'), '2027-01-12 02:59:59'); assert.strictEqual(sent('datetime_art'), '2027-01-11 23:59:59');
  assert.strictEqual(sent('iso_art'), '2027-01-11'); assert.strictEqual(sent('iso'), '2027-01-11', 'iso (día en UTC): tiene que seguir siendo el MISMO día');
  dateFmt = 'epoch_s'; console.log('✔ oldDayEnd: fin del día argentino en los 6 formatos de fecha');
  // ---------- 3) _createNotifBatchFromBody real: validación del lote "sólo aviso" ----------
  const sv = fs.readFileSync(path.join(root, 'server.js'), 'utf8'); const a = sv.indexOf('async function _createNotifBatchFromBody('); const b = sv.indexOf('\n}\n', a);
  // Sólo se ejercitan las validaciones que cortan ANTES de tocar la base: cualquier otra cosa que el cuerpo pida no existe acá y tira.
  const bc = { NOTIF_BATCH_SEND_ROLES: ['admin', 'depositor'], logger: { info() {}, warn() {}, error() {} }, Number, Math, String, Array, Object, RegExp, Date, JSON }; vm.createContext(bc); vm.runInContext(sv.slice(a, b + 2), bc);
  const mk = (o) => bc._createNotifBatchFromBody(Object.assign({ audienceType: 'list', usernames: ['x'], title: 't', message: 'mensaje de aviso', mode: 'window', validHours: 24, giftType: 'none', amount: 0, link: '/?open=sorteos' }, o), { username: 'sorteos', role: 'admin' });
  let x = await mk({ mode: 'code' }); assert.ok(x.http === 400 && /sin regalo/.test(x.body.error), 'none con código: ' + JSON.stringify(x.body));
  x = await mk({ audienceType: 'public' }); assert.ok(x.http === 400 && /sin regalo/.test(x.body.error), 'none público');
  x = await mk({ giftType: 'otro' }); assert.ok(x.http === 400 && /Tipo de regalo inválido/.test(x.body.error));
  x = await mk({ validHours: 999 }); assert.ok(x.http === 400 && /vigencia/.test(x.body.error), 'none pasa la validación de monto (0) y llega a la de vigencia: ' + JSON.stringify(x.body));
  x = await mk({ giftType: 'percent', amount: 0 }); assert.ok(x.http === 400 && /entre 1 y 200/.test(x.body.error), 'un % sigue exigiendo monto');
  x = await mk({ giftType: 'fixed', amount: 0 }); assert.ok(x.http === 400 && /entre \$1/.test(x.body.error), 'fichas siguen exigiendo monto');
  x = await mk({ message: 'x' }); assert.ok(x.http === 400 && /mensaje/.test(x.body.error), 'none con mensaje corto: ' + JSON.stringify(x.body));
  x = await bc._createNotifBatchFromBody({ mode: 'window', giftType: 'none' }, { role: 'withdrawer' }); assert.strictEqual(x.http, 403);
  assert.ok(/\^\\\/\\\?open=\[a-z\]\{2,20\}\$/.test(sv.slice(a, b)), 'el link sólo acepta /?open=<pantalla>');
  console.log('✔ _createNotifBatchFromBody real: validación de giftType none');
  console.log('PLATFORM OK');
})().catch((e) => { console.error('❌', e.stack || e.message); process.exit(1); });
