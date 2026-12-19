// #981: reglas puras de los sorteos (puntos con techo diario, constancia, tickets, hitos, sorteo por semilla). node scripts/test-sorteos-rules.js
const R = require('../src/services/sorteos'); const assert = require('assert');
const cfg = R.normalize(null); const m = cfg.mensual, g = cfg.gran;
assert.strictEqual(cfg.requirements.phone, true); assert.strictEqual(m.prizes[0].mode, 'tickets'); assert.strictEqual(m.prizes[1].mode, 'ranking');
// constante: 30 días × $5.000 cargados y $20.000 apostados por día
const days = {}; for (let i = 1; i <= 30; i++) days['2026-11-' + String(i).padStart(2, '0')] = { wag: 20000, dep: 5000 };
const c = R.computePoints(m, { days, depositTotal: 150000, bonusGranted: 0, deposits: 30 });
assert.strictEqual(c.basePts, 600, '20 pts × 30 días'); assert.strictEqual(c.dayPts, 300); assert.ok(c.weekPts >= 200, 'semanas activas: ' + c.weekPts); assert.strictEqual(c.tickets.play, 0, '20 pts/día < 50 ⇒ sin tickets de juego');
assert.strictEqual(c.tickets.days, 30); assert.strictEqual(c.tickets.milestones, 3, '10 cargas ⇒ +3'); assert.strictEqual(c.tickets.total, 33);
// ballena: 1 noche de $3.000.000 apostados, 1 carga
const w = R.computePoints(m, { days: { '2026-11-10': { wag: 3000000, dep: 500000 } }, depositTotal: 500000, bonusGranted: 0, deposits: 1 });
assert.strictEqual(w.basePts, 300, 'techo diario $300.000'); assert.strictEqual(w.tickets.play, 6, 'máx 6 tickets/día'); assert.strictEqual(w.tickets.total, 7);
assert.ok(c.points > w.points, 'la constancia gana al pico: ' + c.points + ' vs ' + w.points);
// bonos no suman (realShare)
const b = R.computePoints(m, { days: { '2026-11-10': { wag: 100000, dep: 100000 } }, depositTotal: 100000, bonusGranted: 50000, deposits: 1 });
assert.strictEqual(b.realShare, 0.667); assert.strictEqual(b.basePts, 66);
// gran: hitos y racha de 4 semanas
const gd = {}; for (let i = 1; i <= 28; i++) gd['2026-12-' + String(i).padStart(2, '0')] = { wag: 60000, dep: i % 2 ? 10000 : 0 };
const gg = R.computePoints(g, { days: gd, depositTotal: 140000, bonusGranted: 0, deposits: 14, missionWeeks: 2, weeksElapsed: 4 });
assert.strictEqual(gg.streakWeeks, 4, 'racha: ' + JSON.stringify(gg)); assert.deepStrictEqual(gg.tickets.got, { firstDeposit: 1, tenDeposits: 5, fourWeeks: 5 }); assert.strictEqual(gg.tickets.play, 28, '60 pts/día ⇒ 1 ticket/día'); assert.strictEqual(gg.missionPts, 0, '#271: sin misiones en esta app');
// sorteo por semilla: determinista, en rango, salto al siguiente
const seed = R.newSeed(); assert.strictEqual(R.commitHash(seed).length, 64);
const n1 = R.drawNumber(seed, 'mensual:2026-11:main', 20000); assert.ok(n1 >= 1 && n1 <= 20000); assert.strictEqual(R.drawNumber(seed, 'mensual:2026-11:main', 20000), n1);
assert.strictEqual(R.drawNumber(seed, 'mensual:2026-11:main', 20000, 1), (n1 % 20000) + 1); assert.notStrictEqual(R.drawNumber(seed, 'otro', 20000), n1 === 1 ? 2 : 1, 'distinto sorteo');
assert.strictEqual(R.drawNumber(seed, 'x', 0), 0); assert.strictEqual(R.drawNumber('a', 'b', 1), 1);
// quincenales dentro del período
const p = R.periodOf(g, new Date('2026-12-20T15:00:00Z')); const mids = R.midDrawDates(g, p, new Date('2026-12-20T15:00:00Z'));
assert.strictEqual(mids.length, 3); assert.strictEqual(mids[0].status, 'due'); assert.strictEqual(mids[1].status, 'soon');
// bases
const t = R.terms(cfg, 'gran', new Date('2026-12-20T15:00:00Z')); const all = t.map((x) => x.t + ' ' + x.d).join('\n');
for (const s of ['Tickets (1° premio)', 'se SORTEA entre todos los tickets', 'Sorteos quincenales', 'sha256', 'celular verificado', 'misma chance', '48 h después', '$300.000 por día', '+5 por 4 semanas seguidas']) assert.ok(all.includes(s), 'bases: ' + s);
assert.ok(!/undefined|NaN/.test(all));
const rt = R.rulesText(m); assert.ok(rt.pts.includes('1 punto por cada $1.000') && rt.tickets.includes('+3 por 10 cargas'));
// #271: llaves, reference FIJA por premio (idempotencia del pago), bases sin la marca de otra app, explicación de Soporte
assert.strictEqual(R.drawKey('mensual', '2026-11', 'main'), 'mensual:2026-11:main'); assert.strictEqual(R.drawKey('gran', 'P', 'mid', '2026-12-15'), 'gran:P:mid:2026-12-15');
assert.strictEqual(R.extraKey('mensual', '2026-11'), 'mensual:2026-11');
const r1 = R.prizeRef('mensual', '2026-12', 'extra', null, 'u-1'); assert.strictEqual(r1, R.prizeRef('mensual', '2026-12', 'extra', null, 'u-1'), 'misma reference al reintentar');
assert.ok(/^vip-srt-/.test(r1)); assert.notStrictEqual(r1, R.prizeRef('mensual', '2026-12', 'extra', null, 'u-2')); assert.notStrictEqual(r1, R.prizeRef('mensual', '2027-01', 'extra', null, 'u-1'));
assert.notStrictEqual(R.prizeRef('gran', 'P', 'mid', '2026-12-15', 'u'), R.prizeRef('gran', 'P', 'mid', '2026-12-31', 'u'));
const tb = R.terms(cfg, 'mensual', new Date('2026-12-20T15:00:00Z'), 'MiSala').map((x) => x.t + ' ' + x.d).join('\n');
assert.ok(!/PICA|Telegram/i.test(tb), 'bases sin PICA ROJA ni Telegram'); assert.ok(!/undefined|NaN/.test(tb));
assert.strictEqual(R.normalize({ payout: { rolloverX: 999 } }).payout.rolloverX, 50); assert.strictEqual(R.normalize({}).payout.rolloverX, 0); assert.strictEqual(R.normalize({}).nudge.enabled, true);
assert.strictEqual(R.normalize({}).requirements.telegram, false, 'Comunidad apagada de fábrica');
const ev = R.explainVars(cfg, new Date('2026-12-20T15:00:00Z')); for (const k of ['puntos', 'tickets', 'mensual', 'gran', 'requisitos', 'pago', 'extra']) assert.ok(typeof ev[k] === 'string' && !/undefined|NaN/.test(ev[k]), 'explainVars.' + k);
// #271b: tiempos y reglas de publicar / revelar (sin adelantar), ganador uniforme sobre la lista, mes anterior del mensual
{ const mm = R.normalize({}).mensual; const now0 = new Date('2026-12-15T15:00:00Z'); const pc = R.periodOf(mm, now0);
  assert.ok(/no cerró/.test(R.commitBlock(mm, pc, 'main', null, now0)), 'en curso: no se publica');
  const pd = R.periodOfKey(mm, '2026-11', now0); assert.strictEqual(pd.status, 'closed'); assert.strictEqual(R.prevPeriod(mm, now0).periodKey, '2026-11');
  assert.strictEqual(R.prevPeriod(Object.assign({}, mm, { startMonth: '2026-12' }), now0), null, 'antes del inicio del programa no hay mes anterior');
  assert.ok(/6 h/.test(R.commitBlock(mm, pd, 'main', null, new Date(pd.end.getTime() + 3600000))), 'huella a +6 h');
  assert.strictEqual(R.commitBlock(mm, pd, 'main', null, new Date(pd.end.getTime() + 6 * 3600000 + 1000)), null);
  const d0 = { seedHash: 'x', committedAt: new Date(pd.end.getTime() + 6 * 3600000).toISOString() };
  assert.ok(/12 h/.test(R.revealBlock(d0, pd, 'main', null, new Date(pd.end.getTime() + 7 * 3600000))));
  assert.ok(/se revela desde/.test(R.revealBlock(d0, pd, 'main', null, new Date(pd.publishAt.getTime() + 47 * 3600000))));
  assert.strictEqual(R.revealBlock(d0, pd, 'main', null, new Date(pd.revealAt.getTime() + 1000)), null); assert.strictEqual(pd.revealAt - pd.publishAt, R.REVEAL_H * 3600000);
  assert.ok(R.revealBlock(null, pd, 'main', null, now0), 'sin huella no se revela');
  const g0 = R.normalize({}).gran; const pg = R.periodOf(g0, now0); const dm = { seedHash: 'x', committedAt: '2026-12-15T03:30:00Z' };
  assert.strictEqual(R.commitBlock(g0, pg, 'mid', '2026-12-31', now0).includes('no llegó'), true); assert.strictEqual(R.commitBlock(g0, pg, 'mid', '2026-12-15', now0), null);
  assert.ok(R.revealBlock(dm, pg, 'mid', '2026-12-15', new Date('2026-12-15T22:00:00Z')), '19 h: todavía no'); assert.strictEqual(R.revealBlock(dm, pg, 'mid', '2026-12-15', new Date('2026-12-15T23:30:00Z')), null);
  const cnt = [0, 0, 0, 0]; for (let i = 0; i < 4000; i++) cnt[R.drawIndex('s' + i, 'k', 4)]++; assert.ok(cnt.every((c) => c > 850 && c < 1150), 'uniforme: ' + cnt);
  assert.strictEqual(R.drawIndex('s', 'k', 0), -1); assert.strictEqual(R.listHash([1, 2]), R.listHash([1, 2])); assert.notStrictEqual(R.listHash([1, 2]), R.listHash([2, 1])); }
// #271c M1: la mezcla del SORTEO EXTRA NO se puede calcular con la huella pública (sha256(semilla)): usa otro dominio.
{ const crypto = require('crypto'); const L = Array.from({ length: 50 }, (_, i) => ['id' + i, 'user' + i]); let diff = 0;
  const v1 = (list, h0) => { const arr = list.slice(); let h = h0; for (let i = arr.length - 1; i > 0; i--) { if (i % 8 === 7) h = crypto.createHash('sha256').update(h).digest(); const j = h.readUInt32BE((i % 8) * 4) % (i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
  for (let k = 0; k < 20; k++) { const seed = R.newSeed(); const pub = Buffer.from(R.commitHash(seed), 'hex'); const real = R.extraShuffle(L, seed, 'mensual:2026-12');
    assert.deepStrictEqual(real, R.extraShuffle(L, seed, 'mensual:2026-12'), 'determinista'); assert.strictEqual(real.length, 50);
    if (JSON.stringify(v1(L, pub).slice(0, 10)) !== JSON.stringify(real.slice(0, 10))) diff++; }
  assert.strictEqual(diff, 20, 'con la huella sola no salen los ganadores'); assert.notStrictEqual(R.idHash('u1'), R.idHash('u2')); assert.strictEqual(R.idHash('u1').length, 16);
  assert.strictEqual(R.normalize({ mensual: { publishHour: 0 } }).mensual.publishHour, 0); assert.strictEqual(R.normalize({ mensual: { publishHour: 24 } }).mensual.publishHour, 12);
  const pm = R.periodOfKey(R.normalize({ mensual: { publishHour: 0 } }).mensual, '2026-12'); assert.strictEqual(pm.publishAt.getTime() - pm.end.getTime(), 1, 'hora 0 = medianoche');
  const dFix = { seedHash: 'x', committedAt: '2027-01-01T00:00:00Z', revealAt: '2027-01-10T00:00:00Z' }; assert.ok(/se revela desde/.test(R.revealBlock(dFix, pm, 'main', null, new Date('2027-01-05T00:00:00Z'))), 'B6: manda la hora fija del acta'); }
// #271d: Bases honestas con el rollover de los premios en plata; idHash con sal
{ const t0 = R.terms(R.normalize({ payout: { rolloverX: 0 } }), 'mensual', new Date('2026-12-15T15:00:00Z'), 'X').map((x) => x.d).join(' ');
  const t3 = R.terms(R.normalize({ payout: { rolloverX: 3 } }), 'mensual', new Date('2026-12-15T15:00:00Z'), 'X').map((x) => x.d).join(' ');
  assert.ok(/sin rollover/.test(t0) && !/ROLLOVER x/.test(t0), 'sin rollover ⇒ lo dice'); assert.ok(/ROLLOVER x3/.test(t3), 'rollover x3 ⇒ lo dice');
  assert.notStrictEqual(R.idHash('u1', 'a'), R.idHash('u1', 'b')); assert.ok(/v3/.test(R.EXTRA_METHOD)); }
console.log('✅ reglas de sorteos v2: OK · constante', c.points, 'pts /', c.tickets.total, 'tickets · pico', w.points, 'pts /', w.tickets.total, 'tickets');

// #225: interruptores de funciones nuevas (src/services/featureFlags.js) con un Config simulado: `sorteos` arranca APAGADO, sin base
// queda apagado, sólo se guardan flags conocidos y booleanos, y un cambio se ve al instante en la instancia que lo hizo.
(async () => {
  const path = require('path'); const cfgPath = require.resolve(path.join(__dirname, '..', 'src', 'models', 'Config.js'));
  const db = {}; let down = false;
  require.cache[cfgPath] = { id: cfgPath, filename: cfgPath, loaded: true, exports: { get: async (k, d) => { if (down) throw new Error('sin base'); return k in db ? db[k] : d; }, set: async (k, v) => { db[k] = JSON.parse(JSON.stringify(v)); } } };
  const F = require('../src/services/featureFlags');
  assert.deepStrictEqual(Object.keys(F.DEFAULTS), ['sorteos', 'legacyNotifs', 'fraudRadar', 'datosIa', 'accessLinkStaff', 'stories', 'notifCenter', 'autopilot', 'dniCbu', 'pepepay', 'sharedLedger', 'knownSender', 'supportBot', 'receiptAsk']); assert.strictEqual(F.DEFAULTS.sorteos, false); assert.ok(F.LABELS.sorteos);
  assert.strictEqual(await F.isOn('sorteos'), false, 'de fábrica: apagado'); assert.strictEqual(await F.isOn('noexiste'), false);
  let r = await F.set({ sorteos: 'si', otra: true }, 'admin'); assert.deepStrictEqual(r.changed, []); assert.ok(!('features' in db), 'valores no booleanos / flags desconocidos no se guardan');
  r = await F.set({ sorteos: true }, 'admin'); assert.deepStrictEqual(r.changed, ['sorteos']); assert.strictEqual(await F.isOn('sorteos'), true); assert.deepStrictEqual(db.features, { sorteos: true, legacyNotifs: true, fraudRadar: false, datosIa: false, accessLinkStaff: false, stories: false, notifCenter: false, autopilot: false, dniCbu: false, pepepay: false, sharedLedger: false, knownSender: false, supportBot: false, receiptAsk: false });
  db.features = { sorteos: false }; assert.strictEqual(await F.isOn('sorteos'), true, 'cache de 30 s'); F.invalidate(); assert.strictEqual(await F.isOn('sorteos'), false);
  db.features = { sorteos: true }; F.invalidate(); down = true; assert.strictEqual(await F.isOn('sorteos'), false, 'sin base ⇒ apagado (lado seguro)');
  // #225b: guardar con la base caída NO escribe nada (antes partía de los valores de fábrica)
  await assert.rejects(F.set({ sorteos: false }, 'admin'), /sin base/); down = false; assert.deepStrictEqual(db.features, { sorteos: true }, 'no se pisó nada'); F.invalidate(); assert.strictEqual(await F.isOn('sorteos'), true);
  console.log('✅ featureFlags: sorteos apagado de fábrica · sólo booleanos conocidos · cache 30 s · sin base ⇒ apagado y no se guarda');
})().catch((e) => { console.error('❌ featureFlags:', e.message); process.exit(1); });
