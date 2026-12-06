/**
 * storyAutopilot — HISTORIAS AUTOMÁTICAS DE SERVICIO (#237, réplica adaptada del #117 de VIPCARGASANTINOagostonuevo).
 *
 * Este módulo SOLO ARMA el contenido de cada día (no toca la base, no sale a internet, no mueve plata): server.js lo
 * publica en sus horarios si la llave `stories` Y la llave propia del cronograma (`Config['storyAuto'].enabled`) están
 * prendidas. Son 5 historias por día que explican lo que ofrece la app (cómo funciona, carga, retiros, reembolso,
 * soporte, referidos, juegos, instalar la app, seguridad), rotando sin repetir las del día anterior.
 *
 * Lo que NO se trajo de la app de origen (a propósito):
 *  - los partidos del día (consultaban a ESPN desde el server y esta app no tiene deportes);
 *  - el "slot de la semana" (no hay catálogo público de juegos);
 *  - la historia con BONO semanal automático (+100% los miércoles con aviso a todos): acá los bonos automáticos están
 *    apagados por decisión del owner y topeados al 30%. Un bono de historia lo publica una persona, a mano (con su tope
 *    propio, #241: de fábrica 30, configurable hasta 100 — las historias AUTOMÁTICAS siguen sin bono).
 *  - el tema "primera carga con X% extra" (el bono de 1ª carga depende de tener la app: no se promete en una historia).
 *
 * Los textos son de SERVICIO: ninguno promete un monto, un % ni un premio.
 */
'use strict';

const BRAND = 'AUTOREEMBOLSOS';

// Catálogo de historias de servicio. `link` = sección de la app que abre el botón (`app:<sección>`, ver public/js/stories.js).
const THEMES = [
  { key: 'como', title: '🆕 ¿Sos nuevo? Así funciona', text: '1️⃣ Cargás con una transferencia y mandás la foto del comprobante.\n2️⃣ Jugás en el casino online.\n3️⃣ Retirás tus premios a tu cuenta. Todo desde la app.', link: 'app:cargar', label: 'Empezar ahora ›', bg: '#4c1d95',
    img: { accent: '#6d28d9', kicker: 'Cómo funciona', icon: 'como', h1: '¿Sos nuevo en ' + BRAND + '?', h2: 'Así funciona', bullets: [['1', 'Cargás', 'Transferís y mandás la foto del comprobante'], ['2', 'Jugás', 'Casino online desde la app'], ['3', 'Retirás', 'Tus premios van a tu cuenta']] } },
  { key: 'carga', title: '⚡ Cargá fácil', text: 'Transferís, mandás la foto del comprobante por el chat y te acreditamos las fichas. Simple, todos los días.', link: 'app:cargar', label: 'Cargar ahora ›', bg: '#0f766e',
    img: { accent: '#0f766e', kicker: 'Cargas', icon: 'carga', h1: 'Cargá en', h2: 'pocos pasos', bullets: [['✓', 'Transferís', 'Al alias o CBU que te muestra la app'], ['★', 'Mandás la foto', 'Del comprobante, por el chat'], ['$', 'Fichas acreditadas', 'Te avisamos cuando entran']] } },
  { key: 'retiro', title: '💸 Retiros a tu cuenta', text: 'Pedís tu retiro desde la app y va a tu cuenta bancaria. Simple y seguro.', link: 'app:retirar', label: 'Ver cómo retirar ›', bg: '#1e3a8a',
    img: { accent: '#1d4ed8', kicker: 'Retiros', icon: 'retiro', h1: 'Retirá tus premios a', h2: 'tu cuenta', bullets: [['$', 'A tu banco', 'A tu CBU o alias'], ['✓', 'Con tu celular verificado', 'Confirmás con un código por SMS'], ['★', 'Desde la app', 'Lo pedís vos, cuando quieras']] } },
  { key: 'reembolso', title: '🔁 Reembolsos', text: 'En ' + BRAND + ' te devolvemos parte de lo que jugás. Entrá a Reembolso y mirá si tenés uno para reclamar.', link: 'app:reembolso', label: 'Ver mi reembolso ›', bg: '#7c2d12',
    img: { accent: '#b45309', kicker: 'Reembolsos', icon: 'reembolso', h1: '¿Perdiste?', h2: 'Recuperás', bullets: [['%', 'Diario', 'Una parte de lo que perdiste ayer'], ['★', 'Semanal y mensual', 'Además, el de la semana y el del mes'], ['✓', 'Lo reclamás vos', 'Desde la app, en un toque']] } },
  { key: 'soporte', title: '🛟 Soporte de verdad', text: 'Personas reales te responden desde el chat de la app. Cualquier duda, escribinos.', link: 'app:soporte', label: 'Ir al chat ›', bg: '#111827',
    img: { accent: '#7c3aed', kicker: 'Soporte', icon: 'soporte', h1: 'Te atienden personas', h2: 'reales', bullets: [['✓', 'Por el chat de la app', 'Escribinos tu consulta'], ['★', 'Cualquier consulta', 'Cargas, retiros, bonos y más'], ['$', 'Sin vueltas', 'Te acompañamos hasta resolverlo']] } },
  { key: 'referidos', title: '🤝 Invitá a tus amigos', text: 'Invitá a tus amigos con tu link y ganá una comisión por lo que juegan.', link: 'app:referidos', label: 'Mi link de referidos ›', bg: '#065f46',
    img: { accent: '#047857', kicker: 'Referidos', icon: 'referidos', h1: 'Invitá a tus amigos y', h2: 'ganá', bullets: [['$', 'Comisión por tus referidos', 'Por lo que juegan tus amigos'], ['✓', 'Se acredita en tu cuenta', 'Mirá el detalle en Mis Referidos'], ['★', 'Tu link personal', 'Compartilo por WhatsApp']] } },
  { key: 'juegos', title: '🎰 Los más jugados', text: 'Los slots favoritos de la comunidad te esperan en el casino. Entrá desde la app.', link: 'app:casino', label: 'Ir al casino ›', bg: '#9d174d',
    img: { accent: '#be185d', kicker: 'Casino', icon: 'juegos', h1: 'Tus slots', h2: 'favoritos', bullets: [['★', 'Los clásicos de siempre', 'Y los juegos nuevos'], ['✓', 'Desde la app', 'Un toque y estás en el casino'], ['$', 'Con tus fichas', 'Las que cargaste en ' + BRAND]] } },
  { key: 'app', title: '📲 Llevá ' + BRAND + ' en el celu', text: 'Instalá la app: entrás en un toque, te llegan los avisos y tenés todo a mano.', link: 'app:instalar', label: 'Instalar la app ›', bg: '#334155',
    img: { accent: '#475569', kicker: 'Instalá la app', icon: 'app', h1: 'Llevá la app', h2: 'en tu celu', bullets: [['✓', 'Entrás en un toque', 'Con tu sesión iniciada'], ['★', 'Te avisamos', 'Cargas, retiros y novedades'], ['$', 'Todo a mano', 'Cargar, retirar y reclamar']] } },
  { key: 'seguro', title: '🔒 Tu cuenta, segura', text: 'Verificá tu celular por SMS: así protegés tu cuenta y tus retiros.', link: 'app:verificar', label: 'Verificar mi celular ›', bg: '#0c4a6e',
    img: { accent: '#0369a1', kicker: 'Tu cuenta, segura', icon: 'seguro', h1: 'Verificá tu', h2: 'celular', bullets: [['✓', 'Código por SMS', 'Solo vos confirmás tus retiros'], ['$', 'Tu cuenta protegida', 'Con tu número verificado'], ['★', 'Lleva un minuto', 'Desde la app']] } }
];
// Otras redacciones de cada tema: cuando el tema vuelve a tocar sale con la siguiente, así ningún día repite texto con el anterior.
const ALTS = {
  como: [{ title: '🧭 ' + BRAND + ' en 3 pasos', text: 'Transferís y mandás la foto del comprobante, jugás en el casino y retirás a tu cuenta. Todo desde la app, sin vueltas.' },
    { title: '❓ ¿Cómo se juega acá?', text: 'Cargás con una transferencia (mandás la foto del comprobante), entrás al casino y tus premios vuelven a tu cuenta cuando quieras.' }],
  carga: [{ title: '📸 Una foto y listo', text: 'Sacale captura al comprobante de tu transferencia y mandala por el chat de la app: con eso acreditamos tus fichas.' },
    { title: '💳 ¿Cómo cargo?', text: 'Tocá Cargar, transferí al alias que te muestra la app y mandá el comprobante. Te avisamos cuando entran las fichas.' }],
  retiro: [{ title: '🏦 Tu premio, en tu banco', text: 'Pedí el retiro desde la app y la plata va a tu CBU o alias. Simple y directo.' },
    { title: '💸 Retirar es fácil', text: 'Entrá a Retirar, elegí el monto y listo. Te avisamos por la app cómo va tu retiro.' }],
  reembolso: [{ title: '🔁 Parte de lo que jugás, vuelve', text: 'Entrá a Reembolso desde la app y mirá si tenés uno para reclamar.' },
    { title: '🎯 ¿Ya miraste tu reembolso?', text: 'En la app tenés el reembolso diario, el semanal y el mensual. Fijate cuál podés reclamar hoy.' }],
  soporte: [{ title: '💬 Hablá con una persona', text: 'Nuestro equipo te responde desde el chat de la app. Contanos qué pasó y lo resolvemos.' },
    { title: '🛟 ¿Tenés una duda? Escribinos', text: 'En el chat te atiende gente real: cargas, retiros, bonos o lo que necesites.' }],
  referidos: [{ title: '🔗 Tu link, tu comisión', text: 'Compartí tu link de referidos: ganás una comisión por lo que juegan tus amigos.' },
    { title: '👥 Traé a tus amigos', text: 'Invitá con tu link y seguí tus referidos desde la app, en Mis Referidos.' }],
  juegos: [{ title: '🎰 Lo que más se juega', text: 'Los slots más elegidos y los clásicos de siempre te esperan en el casino.' },
    { title: '🍀 ¿Ya probaste estos?', text: 'Los juegos favoritos de la comunidad están a un toque desde la app. Entrá y elegí el tuyo.' }],
  app: [{ title: '📲 Instalá la app', text: 'Con la app instalada entrás en un toque y te llegan los avisos y las novedades.' },
    { title: '🔔 No te pierdas nada', text: 'Instalá ' + BRAND + ' en el celu: avisos, acceso directo y todo a mano.' }],
  seguro: [{ title: '🛡️ Jugá tranquilo', text: 'Con el celular verificado por SMS, tu cuenta y tus retiros quedan protegidos.' },
    { title: '🔒 Seguridad primero', text: 'Verificá tu celular desde la app: lleva un minuto y protege tu cuenta.' }]
};
// Las 5 salen juntas apenas cambia el día (un minuto de diferencia para que el orden sea estable); duran 24 h y el motor
// apaga las del día anterior.
const SLOTS = ['00:05', '00:06', '00:07', '00:08', '00:09'];

/** Lo que sale cada horario del día `dayKey` (YYYY-MM-DD, día ARGENTINO). Determinístico: mismo día ⇒ mismo plan. */
function planDay(dayKey) {
  const dayN = Math.floor(new Date(String(dayKey) + 'T12:00:00Z').getTime() / 86400000);
  if (!Number.isFinite(dayN)) return [];
  const out = new Array(SLOTS.length).fill(null);
  // El primer lugar de cada día es SIEMPRE Soporte / atención (con sus redacciones rotando); los otros 4 rotan por el resto.
  const rot = THEMES.filter((t) => t.key !== 'soporte'); const sop = THEMES.find((t) => t.key === 'soporte');
  const n = rot.length;
  // Paso 4 por día (los 4 lugares que rotan): con 8 temas, los de hoy nunca son los de ayer; cada vuelta completa del
  // catálogo (`cycle`, cada 2 días) usa OTRA redacción del tema, así tampoco se repite el texto cuando el tema vuelve.
  const STEP = SLOTS.length - 1;
  let ti = (dayN * STEP) % n;
  const cycle = Math.floor((dayN * STEP) / n);
  if (sop) {
    const alts = ALTS.soporte || []; const v = dayN % (alts.length + 1);
    const tt = v > 0 && alts[v - 1] ? Object.assign({}, sop, alts[v - 1]) : sop;
    out[0] = { kind: 'servicio', theme: 'soporte', variant: v, title: tt.title, text: tt.text, link: sop.link, label: sop.label, bg: sop.bg, img: Object.assign({}, sop.img) };
  }
  for (let i = 0; i < SLOTS.length; i++) {
    if (out[i]) continue;
    const t = rot[ti % n]; ti++;
    const alts = ALTS[t.key] || []; const v = cycle % (alts.length + 1);
    const tt = v > 0 && alts[v - 1] ? Object.assign({}, t, alts[v - 1]) : t;
    out[i] = { kind: 'servicio', theme: t.key, variant: v, title: tt.title, text: tt.text, link: t.link, label: t.label, bg: t.bg, img: Object.assign({}, t.img) };
  }
  return out.map((x, i) => Object.assign({ slot: i, time: SLOTS[i] }, x));
}

module.exports = { planDay, SLOTS, THEMES, ALTS, BRAND };
