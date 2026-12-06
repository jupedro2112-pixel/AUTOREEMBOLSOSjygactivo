/**
 * retentionJourney — reglas PURAS del "recorrido" del 🧭 Centro de avisos (#238, réplica RECORTADA del #118 de
 * VIPCARGASANTINOagostonuevo).
 *
 * Cada cliente está en UN segmento según los días desde su ÚLTIMA carga real (o desde el registro si no cargó) y, por
 * día, le puede tocar a lo sumo UN paso. Este archivo no toca la base: recibe el estado y devuelve qué paso corresponde.
 *
 * Diferencia de fondo con la app de origen: allá el motor REGALABA SOLO (bonos de 30% a 100% y fichas de $2.000 a
 * $20.000 a inactivos). En esta app los bonos automáticos están APAGADOS por decisión del owner, así que hay dos clases
 * de paso:
 *   · `auto:true`  (sin regalo): avisos de servicio a quien se registró y todavía no cargó. Son los ÚNICOS que el motor
 *     puede mandar solo (y solo si el admin general prende su tilde). `batchBody` se niega a armar cualquier otro.
 *   · `auto:false` (con regalo sugerido): el panel muestra a quiénes les tocaría hoy y qué regalaba la app de origen
 *     (el % recortado a 30). NADA se crea ni se manda solo: si el admin general quiere, copia la lista y arma el lote
 *     él, con el formulario de lotes de siempre (ahí elige el regalo, el tope y el rollover).
 * Ningún texto promete un %, un monto ni un premio: en un lote con regalo, el detalle del regalo lo agrega el motor de
 * lotes de siempre al mensaje del chat.
 *
 * Segmentos (días desde la última carga real; solo se miran las cargas de los últimos 181 días):
 *   nuevo      sin cargas y registrado hace ≤ 180 días → avisos de servicio los días 1 y 10 (sin regalo).
 *   activo     cargó hace 0–6 días                     → nada.
 *   enfriando  7–13 días                               → sugerencia: bono % en la próxima carga.
 *   inactivo   14–29 días                              → sugerencia: bono % / fichas.
 *   perdido    30–89 días                              → sugerencia: bono % / fichas.
 *   lejano     90–180 días                             → sugerencia, un intento por mes.
 *   olvidado   más de 180 días sin cargar (o nunca cargó y se registró hace más de 180) → no se insiste.
 */
'use strict';

const BRAND = 'AUTOREEMBOLSOS';
const SUGGEST_MAX_PCT = 30; // tope de los bonos automáticos de esta app: ninguna sugerencia lo pasa
const VALUE_TIERS = [
  { key: 'chico', max: 15000, chips: 2000 },
  { key: 'medio', max: 60000, chips: 5000 },
  { key: 'grande', max: Infinity, chips: 10000 }
];
const MAX_DAYS = 180;  // después de esto no se insiste más
const TOLERANCE = 2;   // el paso del día N se ofrece los días N, N+1 y N+2

// gift: { type:'none' } | { type:'percent', pct, hours } | { type:'fixed', mult, hours } (mult × fichas del tramo de valor)
const STEPS = [
  // nuevo (desde el registro) — SIN regalo: los únicos que pueden salir solos
  { id: 'new-1', segment: 'nuevo', day: 1, name: 'Bienvenida día 1', gift: { type: 'none', hours: 24 },
    title: '👋 ¡Bienvenido a ' + BRAND + '!', text: 'Tu cuenta ya está lista. Cargás con una transferencia y mandás la foto del comprobante; tus premios los retirás a tu cuenta bancaria desde la app. Cualquier duda, escribinos por el chat: te responden personas reales.' },
  { id: 'new-10', segment: 'nuevo', day: 10, name: 'Recordatorio día 10', gift: { type: 'none', hours: 24 },
    title: '👋 ' + BRAND + ' te está esperando', text: 'Tu cuenta sigue lista para cuando quieras. En la app tenés reembolsos, fueguito diario y tu link de referidos. Si necesitás ayuda con tu primera carga, escribinos por el chat.' },
  // enfriando (desde la última carga) — de acá para abajo: SOLO sugerencia para armar el lote a mano
  { id: 'cool-7', segment: 'enfriando', day: 7, name: 'Te extrañamos · 7 días', gift: { type: 'percent', pct: 30, hours: 24 },
    title: '👋 Te extrañamos', text: 'Hace una semana que no te vemos. Te dejamos un regalo para que vuelvas.' },
  { id: 'cool-11', segment: 'enfriando', day: 11, name: 'Vuelta · 11 días', gift: { type: 'percent', pct: 50, hours: 24 },
    title: '🎁 Un regalo para que vuelvas', text: 'Te guardamos un regalo para tu próxima carga. Tocá Cargar en la app y seguí los pasos.' },
  { id: 'inact-14', segment: 'inactivo', day: 14, name: 'Bono · 14 días', gift: { type: 'percent', pct: 60, hours: 48 },
    title: '🔥 Volvé con un regalo', text: 'Dos semanas sin jugar es mucho. Te dejamos un regalo para que vuelvas: carga simple, retiro a tu cuenta y Soporte real, como siempre.' },
  { id: 'inact-21', segment: 'inactivo', day: 21, name: 'Fichas · 21 días', gift: { type: 'fixed', mult: 1, hours: 48 },
    title: '🎁 Tenés un regalo esperándote', text: 'Queremos que vuelvas: te dejamos un regalo en la app.' },
  { id: 'lost-30', segment: 'perdido', day: 30, name: 'Bono · 30 días', gift: { type: 'percent', pct: 100, hours: 48 },
    title: '💥 Un mes sin verte', text: 'Tu cuenta y tus referidos siguen intactos. Te dejamos un regalo para que vuelvas.' },
  { id: 'lost-45', segment: 'perdido', day: 45, name: 'Fichas · 45 días', gift: { type: 'fixed', mult: 1.5, hours: 48 },
    title: '🎁 Un regalo para vos', text: 'Te dejamos un regalo para que vuelvas a jugar. Y seguís teniendo reembolsos, fueguito y referidos.' },
  { id: 'lost-60', segment: 'perdido', day: 60, name: 'Bono · 60 días', gift: { type: 'percent', pct: 100, hours: 72 },
    title: '💥 Volvé a ' + BRAND, text: 'Seguimos acá, con reembolsos, fueguito diario y referidos. Te dejamos un regalo para que vuelvas.' },
  { id: 'lost-75', segment: 'perdido', day: 75, name: 'Fichas · 75 días', gift: { type: 'fixed', mult: 2, hours: 48 },
    title: '🎁 Te extrañamos en serio', text: 'Te dejamos un regalo en la app para que vuelvas cuando quieras.' },
  { id: 'far-90', segment: 'lejano', day: 90, name: 'Bono · 90 días', gift: { type: 'percent', pct: 100, hours: 72 },
    title: '💥 Tres meses sin verte', text: 'Tu cuenta sigue activa, con todo lo tuyo adentro. Te dejamos un regalo para que vuelvas.' },
  { id: 'far-120', segment: 'lejano', day: 120, name: 'Fichas · 120 días', gift: { type: 'fixed', mult: 2, hours: 72 },
    title: '🎁 Un regalo para que vuelvas a probar', text: 'Te dejamos un regalo en la app para que vuelvas a probarla.' },
  { id: 'far-150', segment: 'lejano', day: 150, name: 'Bono · 150 días', gift: { type: 'percent', pct: 100, hours: 72 },
    title: '💥 Seguimos acá', text: 'Carga simple, retiro a tu cuenta y reembolsos. Te dejamos un regalo para que vuelvas.' },
  { id: 'far-180', segment: 'lejano', day: 180, name: 'Último intento · 180 días', gift: { type: 'fixed', mult: 2, hours: 72 },
    title: '🎁 Un último regalo', text: 'Te dejamos un regalo en la app. Si volvés, genial; si no, gracias por habernos elegido.' }
];
for (const s of STEPS) s.auto = s.gift.type === 'none';

function valueTier(avgDeposit) { const a = Number(avgDeposit) || 0; return VALUE_TIERS.find((t) => a < t.max) || VALUE_TIERS[VALUE_TIERS.length - 1]; }
function dayKey(d) { return d ? new Date(new Date(d).getTime() - 3 * 3600000).toISOString().slice(0, 10) : null; }
function dayKeyMs(d) { return Date.parse(dayKey(d) + 'T00:00:00Z'); }
function daysBetween(from, now) { return Math.floor((dayKeyMs(now) - dayKeyMs(from)) / 86400000); }

// state: { createdAt, deposits, lastDepositAt, avgDeposit } (cargas = las de los últimos 181 días)
function classify(state, now) {
  if (!state || !state.createdAt) return { segment: 'ninguno', days: 0 };
  const regDays = daysBetween(state.createdAt, now);
  if (!(state.deposits > 0) || !state.lastDepositAt) return regDays <= MAX_DAYS ? { segment: 'nuevo', days: regDays, regDays } : { segment: 'olvidado', days: regDays, regDays };
  const d = daysBetween(state.lastDepositAt, now);
  const seg = d <= 6 ? 'activo' : d <= 13 ? 'enfriando' : d <= 29 ? 'inactivo' : d <= 89 ? 'perdido' : d <= MAX_DAYS ? 'lejano' : 'olvidado';
  return { segment: seg, days: d, regDays };
}

// Paso de HOY para un cliente (o null). Un cliente marcado por Alertas de estafa no entra a ningún paso.
function pickStep(state, now) {
  if (!state) return null; // NO mira las Alertas de estafa (#232): esa función no guarda marcas por cliente
  const c = classify(state, now);
  const fits = (st) => st.segment === c.segment && c.days >= st.day && c.days <= st.day + TOLERANCE;
  const cands = STEPS.filter(fits).sort((a, b) => b.day - a.day);
  if (!cands.length) return null;
  const st = cands[0]; const g = st.gift; const tier = valueTier(state.avgDeposit);
  const amount = g.type === 'percent' ? Math.max(5, Math.min(SUGGEST_MAX_PCT, Math.round(g.pct / 5) * 5))
    : g.type === 'fixed' ? Math.max(500, Math.round(tier.chips * (g.mult || 1) / 500) * 500) : 0;
  return { step: st, auto: st.auto === true, segment: c.segment, days: c.days, tier: tier.key, giftType: g.type, amount, hours: g.hours || 24 };
}

// Cuerpo del lote para `_createNotifBatchFromBody`. SOLO pasos sin regalo: cualquier otro TIRA (cinturón: el motor no
// puede mandar un regalo aunque alguien le pase un paso con regalo).
function batchBody(step, usernames) {
  if (!step || step.auto !== true || !step.gift || step.gift.type !== 'none') throw new Error('un paso con regalo no se manda solo');
  return { audienceType: 'list', usernames, name: ('Recorrido · ' + step.name).slice(0, 60), title: String(step.title).slice(0, 100), message: String(step.text).slice(0, 500),
    mode: 'window', validHours: 24, giftType: 'none', amount: 0 };
}

// Texto de la sugerencia de un paso con regalo (para el panel).
function suggestText(step) {
  const g = step.gift || {};
  if (g.type === 'percent') return `+${Math.min(SUGGEST_MAX_PCT, g.pct)}% en la próxima carga, válido ${g.hours} h` + (g.pct > SUGGEST_MAX_PCT ? ` (la app de origen daba ${g.pct}%; acá el tope de los bonos automáticos es ${SUGGEST_MAX_PCT}%)` : '');
  if (g.type === 'fixed') return `fichas de regalo según el valor del cliente ($${VALUE_TIERS.map((t) => Math.round(t.chips * (g.mult || 1)).toLocaleString('es-AR')).join(' / $')}), válidas ${g.hours} h`;
  return 'sin regalo (solo aviso)';
}

const SEGMENT_LABELS = { nuevo: '🆕 Nuevos sin carga', activo: '🟢 Activos (0–6 d)', enfriando: '🟡 Enfriando (7–13 d)', inactivo: '🟠 Inactivos (14–29 d)', perdido: '🔴 Perdidos (30–89 d)', lejano: '⚫ Lejanos (90–180 d)', olvidado: '⚪ Más de 180 d sin cargar (sin avisos)' };

module.exports = { BRAND, STEPS, VALUE_TIERS, MAX_DAYS, TOLERANCE, SUGGEST_MAX_PCT, SEGMENT_LABELS, valueTier, classify, pickStep, batchBody, suggestText, dayKey };
