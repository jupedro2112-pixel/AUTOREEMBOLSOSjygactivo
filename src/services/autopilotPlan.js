/**
 * autopilotPlan — reglas PURAS del 🤖 Piloto automático (#239, réplica RECORTADA del #118 de VIPCARGASANTINOagostonuevo).
 *
 * Qué arma: para cada día (hora ARGENTINA) UN aviso de servicio — sin regalo — para UN grupo de clientes. Los grupos
 * rotan (`rotGroupOf`: hash estable del id ⇒ un cliente nuevo entra solo a un grupo) de modo que cada cliente reciba a lo
 * sumo `cap` avisos del piloto por mes. Este módulo NO toca la base, NO manda nada y NO sale a internet: server.js
 * (`_apTick`) decide si hoy sale, resuelve a quién y lo envía por `_createNotifBatchFromBody` como lote SIN regalo.
 *
 * Diferencia de fondo con la app de origen: allá el piloto creaba SOLO una campaña con BONO casi todos los días (20% a
 * 100%). En esta app los bonos automáticos están APAGADOS por decisión del owner y topeados al 30%, así que:
 *   · el piloto solo manda AVISOS (`giftType:'none'`): ningún texto promete un %, un monto ni un premio;
 *   · lo que allá era el bono del día acá es una IDEA (`idea`) que el panel le muestra al admin general. Si quiere
 *     regalar, lo programa ÉL en el Cronograma de siempre. El piloto no crea, ni propone en la base, nada con regalo.
 * Los textos salen del catálogo de historias de servicio (#237, `storyAutopilot.THEMES / ALTS`): ya están revisados para
 * esta app y no prometen nada.
 */
'use strict';

const arCalendar = require('../utils/arCalendar');
const storyAuto = require('./storyAutopilot');

const SEND_HOUR = 19;          // el aviso del día sale desde las 19:00 (hora argentina)…
const SEND_HOUR_END = 21;      // …y si a las 21:00 no salió, ese día NO sale (nunca de noche ni atrasado al día siguiente)
const ALLOWED_HOUR_MIN = 10;   // "mandar ahora" a mano: solo entre las 10:00 y las 20:59
const CAP_DEFAULT = 8;         // avisos por cliente por mes (cuenta TODOS los lotes, también los hechos a mano)
const CAP_MIN = 2, CAP_MAX = 31;
const DAILY_CAP = 1;           // a lo sumo un lote por cliente por día (cuenta todos los lotes)
const DOW = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// Temas de servicio. Se excluye "instalá la app": el piloto solo le escribe a quien YA la tiene.
const THEMES = storyAuto.THEMES.filter((t) => t.key !== 'app').map((t) => ({
  key: t.key,
  variants: [{ title: t.title, text: t.text }].concat(storyAuto.ALTS[t.key] || []).map((v) => ({ title: String(v.title).slice(0, 100), text: String(v.text).replace(/\s*\n\s*/g, ' ').slice(0, 420) }))
}));

function clampCap(v) { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= CAP_MIN && n <= CAP_MAX ? n : CAP_DEFAULT; }
function validMonth(m) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || '')); }
function validDay(k) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(k || ''))) return false; const d = new Date(k + 'T12:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === k; }
function daysIn(month) { const [y, mo] = month.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).getUTCDate(); }
function monthAdd(m, n) { let [y, mo] = m.split('-').map(Number); mo += n; while (mo > 12) { mo -= 12; y++; } while (mo < 1) { mo += 12; y--; } return `${y}-${String(mo).padStart(2, '0')}`; }

// Hora ARGENTINA (UTC−3 fijo, sin horario de verano) de un instante.
function artParts(now) {
  const t = new Date(new Date(now).getTime() - 3 * 3600 * 1000);
  return { dayKey: t.toISOString().slice(0, 10), hour: t.getUTCHours(), minute: t.getUTCMinutes(), dow: t.getUTCDay() };
}
function dayStart(dayKey) { return new Date(dayKey + 'T00:00:00-03:00'); }
function dayEnd(dayKey) { return new Date(dayStart(dayKey).getTime() + 86400000); }
function monthStart(dayKey) { return new Date(String(dayKey).slice(0, 7) + '-01T00:00:00-03:00'); }

// ¿Puede salir AHORA algo automático? `force` = pedido a mano por el admin general (ventana ancha, nunca de noche).
function inSendWindow(now, force) {
  const h = artParts(now).hour;
  return force ? (h >= ALLOWED_HOUR_MIN && h < SEND_HOUR_END) : (h >= SEND_HOUR && h < SEND_HOUR_END);
}

// Grupo estable de un cliente (FNV-1a de su id): 0..n-1.
function rotGroupOf(id, n) {
  let h = 0x811c9dc5; const t = String(id || '');
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h % Math.max(1, n);
}
// Cantidad de grupos del mes: con `cap` avisos por cliente, cada grupo recibe ⌈días / grupos⌉ ≤ cap.
function groupsFor(month, cap) { return Math.max(1, Math.ceil(daysIn(month) / clampCap(cap))); }

// Idea de regalo del día (solo TEXTO para el panel; nunca se crea sola). Tope 30%.
function ideaFor(d, dow, last, special) {
  let pct = 0, why = '';
  if (special && special.ideaPct > 0) { pct = special.ideaPct; why = special.name; }
  else if (last) { pct = 30; why = 'cierre de mes'; }
  else if (d === 15) { pct = 30; why = 'mitad de mes'; }
  else if (dow === 5) { pct = 30; why = 'viernes'; }
  else if (d <= 4) { pct = 30; why = 'inicio de mes'; }
  if (!pct) return null;
  return { pct: Math.min(arCalendar.IDEA_MAX_PCT, pct), why };
}

/** Lo que toca el día `dayKey` (YYYY-MM-DD, día ARGENTINO). Determinístico: mismo día + mismo tope ⇒ mismo plan. */
function dayItem(dayKey, cfg) {
  if (!validDay(dayKey)) return null;
  const month = dayKey.slice(0, 7); const [y, mo, d] = dayKey.split('-').map(Number);
  const cap = clampCap(cfg && cfg.cap);
  const n = daysIn(month); const groups = groupsFor(month, cap);
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  const g = (d - 1) % groups;                 // grupo de hoy
  const turn = Math.floor((d - 1) / groups);  // qué vuelta del mes le toca a ese grupo (0, 1, 2…)
  const theme = THEMES[(turn + g * 2 + mo) % THEMES.length];
  const v = theme.variants[(y * 12 + mo + turn) % theme.variants.length];
  const special = arCalendar.specialDays(y).get(dayKey) || null;
  const title = (special ? special.title : v.title).slice(0, 100);
  const message = (special ? special.greet + ' ' + v.text : v.text).slice(0, 500);
  const reason = special ? special.name : 'Aviso de servicio';
  return {
    dayKey, day: d, dow: DOW[dow], time: `${String(SEND_HOUR).padStart(2, '0')}:00`, theme: theme.key, special: special ? special.name : null, reason,
    group: g, groups, cap, title, message,
    name: `Piloto · ${dayKey.slice(8, 10)}/${dayKey.slice(5, 7)} · ${reason}`.slice(0, 60),
    idea: ideaFor(d, dow, d === n, special)
  };
}
function monthItems(month, cfg) {
  if (!validMonth(month)) return [];
  const out = []; const n = daysIn(month);
  for (let d = 1; d <= n; d++) out.push(dayItem(`${month}-${String(d).padStart(2, '0')}`, cfg));
  return out;
}

module.exports = { SEND_HOUR, SEND_HOUR_END, ALLOWED_HOUR_MIN, CAP_DEFAULT, CAP_MIN, CAP_MAX, DAILY_CAP, THEMES,
  clampCap, validMonth, validDay, daysIn, monthAdd, artParts, dayStart, dayEnd, monthStart, inSendWindow, rotGroupOf, groupsFor, dayItem, monthItems };
