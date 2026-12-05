/**
 * #227 (réplica del Fix 2 de #102 de VIPCARGAS) — el mes de referidos (periodKey YYYY-MM) va en hora ARGENTINA.
 * Test en frío (sin DB ni red). `getPeriodRange` tiene que dar el mismo rango corra donde corra el proceso (UTC en AWS,
 * Argentina en una PC, cualquier otra zona): día 1 00:00:00 -03:00 → último día 23:59:59 -03:00. Además verifica que coincide
 * con el mes que usa la rama jugaygana.io de platform.getUserRevenueForPeriod y que el resto del módulo no cambió.
 * Uso: node scripts/test-period-range.js
 */
const fs = require('fs'), path = require('path');
const { spawnSync } = require('child_process');
const modPath = path.join(__dirname, '..', 'src', 'utils', 'periodKey.js');

// Proceso hijo: imprime los rangos con la zona horaria que le toque.
if (process.argv[2] === '--child') {
  const pk = require(modPath);
  const out = {};
  for (const k of JSON.parse(process.argv[3])) {
    const r = pk.getPeriodRange(k);
    out[k] = { fromEpoch: r.fromEpoch, toEpoch: r.toEpoch, from: r.fromDate.toISOString(), to: r.toDate.toISOString(), fromMs: r.fromDate.getTime(), toMs: r.toDate.getTime() };
  }
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}

let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };

// Rango esperado, calculado de forma independiente (aritmética UTC pura; Argentina = UTC-3 todo el año).
function expected(key) {
  const [y, m] = key.split('-').map(Number);
  const fromMs = Date.UTC(y, m - 1, 1, 3, 0, 0);
  const toMs = Date.UTC(y, m, 1, 3, 0, 0) - 1000; // un segundo antes del día 1 siguiente (00:00 ART)
  return { fromEpoch: fromMs / 1000, toEpoch: toMs / 1000, fromMs, toMs };
}

const keys = ['2026-01', '2026-02', '2026-08', '2026-11', '2026-12', '2027-01', '2028-02', '2028-12', '2030-06'];
const zones = ['UTC', 'America/Argentina/Buenos_Aires', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Europe/Madrid'];
const byZone = {};
for (const tz of zones) {
  const r = spawnSync(process.execPath, [__filename, '--child', JSON.stringify(keys)], { env: Object.assign({}, process.env, { TZ: tz }), encoding: 'utf8' });
  if (r.status !== 0) { t(`el proceso con TZ=${tz} corrió`, false); console.log(r.stderr); continue; }
  byZone[tz] = JSON.parse(r.stdout);
  for (const k of keys) {
    const got = byZone[tz][k], exp = expected(k);
    t(`${k} con TZ=${tz}: desde = día 1 00:00:00 ART`, got.fromEpoch === exp.fromEpoch && got.fromMs === exp.fromMs);
    t(`${k} con TZ=${tz}: hasta = último día 23:59:59 ART`, got.toEpoch === exp.toEpoch && got.toMs === exp.toMs);
  }
}

// Valores fijos conocidos (los del WORKLOG #102 de VIPCARGAS: agosto 2026) + bordes de año y bisiesto.
const u = byZone.UTC || {};
t('2026-08 = 1785553200 → 1788231599 (verificado contra el panel de JUGAYGANA en VIPCARGAS)', u['2026-08'] && u['2026-08'].fromEpoch === 1785553200 && u['2026-08'].toEpoch === 1788231599);
t('2026-08 en ISO: 2026-08-01T03:00:00Z → 2026-09-01T02:59:59Z', u['2026-08'] && u['2026-08'].from === '2026-08-01T03:00:00.000Z' && u['2026-08'].to === '2026-09-01T02:59:59.000Z');
t('2026-12 termina el 31/12 23:59:59 ART (= 2027-01-01T02:59:59Z)', u['2026-12'] && u['2026-12'].to === '2027-01-01T02:59:59.000Z');
t('2028-02 (bisiesto) termina el 29/02', u['2028-02'] && u['2028-02'].to === '2028-03-01T02:59:59.000Z');
t('2026-02 termina el 28/02', u['2026-02'] && u['2026-02'].to === '2026-03-01T02:59:59.000Z');
// meses consecutivos: pegados, sin hueco ni solape (1 segundo entre el fin de uno y el inicio del otro)
t('2026-11 → 2026-12 → 2027-01 sin hueco ni solape', u['2026-11'] && u['2026-12'] && u['2027-01'] && u['2026-12'].fromEpoch - u['2026-11'].toEpoch === 1 && u['2027-01'].fromEpoch - u['2026-12'].toEpoch === 1);

// El día argentino que ve cada formato de fecha (referralRevenueService.formatRevenueDate) — con el rango nuevo, los formatos
// "en hora argentina" dan el día 1 y el último día del MISMO mes.
{
  const pk = require(modPath);
  const r = pk.getPeriodRange('2026-12');
  const art = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  t('2026-12 en hora argentina: del 2026-12-01 al 2026-12-31', art(r.fromDate) === '2026-12-01' && art(r.toDate) === '2026-12-31');
  // resto del módulo sin cambios
  t('getPeriodLabel / getNextPeriodKey / getNextPeriodLabel / formatPeriodKey sin cambios',
    pk.getPeriodLabel('2026-04') === '04/2026' && pk.getNextPeriodKey('2026-12') === '2027-01' && pk.getNextPeriodKey('2026-04') === '2026-05' &&
    pk.getNextPeriodLabel('2026-12') === '01/2027' && pk.formatPeriodKey(2026, 4) === '2026-04');
  t('exports del módulo intactos', ['getCurrentPeriodKey', 'getPreviousPeriodKey', 'formatPeriodKey', 'getPeriodRange', 'getPeriodLabel', 'getNextPeriodKey', 'getNextPeriodLabel'].every((n) => typeof pk[n] === 'function') && Object.keys(pk).length === 7);
}

// Texto: el único consumidor real sigue siendo referralRevenueService.getUserRevenueForPeriod, y la rama jugaygana.io de la
// fachada arma el MISMO mes (día 1 00:00 -03:00 → un segundo antes del día 1 siguiente): viejo + nuevo quedan alineados.
{
  const root = path.join(__dirname, '..');
  const rev = fs.readFileSync(path.join(root, 'src/services/referralRevenueService.js'), 'utf8');
  const plat = fs.readFileSync(path.join(root, 'src/services/platform.js'), 'utf8');
  t('referralRevenueService usa getPeriodRange para el período de referidos', /const \{ fromEpoch, toEpoch, fromDate, toDate \} = getPeriodRange\(periodKey\);/.test(rev));
  t('platform.js (rama jugaygana.io) ancla el mes a -03:00', plat.includes("-01T00:00:00-03:00`);") && /new Date\(new Date\(`\$\{_ny\}-\$\{String\(_nm\)\.padStart\(2, '0'\)\}-01T00:00:00-03:00`\)\.getTime\(\) - 1000\)/.test(plat));
  const src = fs.readFileSync(modPath, 'utf8');
  t('periodKey.js ya no arma el rango con la hora local del proceso', !/new Date\(year, month - 1, 1, 0, 0, 0, 0\)/.test(src) && !/new Date\(year, month, 0, 23, 59, 59, 999\)/.test(src));
}

console.log(bad ? `\n${bad} FALLARON (${ok} OK)` : `MES DE REFERIDOS EN HORA ARGENTINA OK · ${ok} verificaciones`);
process.exit(bad ? 1 : 0);
