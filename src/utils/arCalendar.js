/**
 * arCalendar — fechas especiales de ARGENTINA para el 🤖 Piloto automático (#239, réplica adaptada del #118 de
 * VIPCARGASANTINOagostonuevo).
 *
 * Calcula para CUALQUIER año (sin listas a mano que venzan) los feriados nacionales en su fecha de celebración (la Pascua
 * sale por cómputo, así Carnaval y Viernes Santo caen bien) y las fechas comerciales (Día del Padre / Madre / Infancias /
 * Amigo). Los traslados por decreto de los feriados "trasladables" no se siguen a propósito: el saludo habla de la
 * celebración, que es la fecha de siempre.
 *
 * specialDays(year) → Map 'YYYY-MM-DD' → { name, emoji, kind, title, greet, ideaPct }
 *   title / greet = saludo del día (SIN regalo: no promete ni un % ni un monto).
 *   ideaPct = % que la app de origen regalaba SOLA ese día, acá recortado al tope de 30%. En esta app es solo una IDEA que
 *             el panel le muestra al admin general: el piloto NUNCA crea un bono (los bonos automáticos están apagados
 *             por decisión del owner). Si quiere regalar ese día, lo programa una persona en el Cronograma de siempre.
 * Módulo puro: no toca la base ni sale a internet.
 */
'use strict';

const IDEA_MAX_PCT = 30; // tope de los bonos automáticos de esta app (CLAUDE.md)
const pad = (n) => String(n).padStart(2, '0');
const key = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// Domingo de Pascua (algoritmo anónimo gregoriano / Meeus).
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day));
}
const addDays = (dt, n) => new Date(dt.getTime() + n * 86400000);
const dkey = (dt) => key(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
// N-ésimo domingo del mes (n = 1..5).
function nthSunday(y, m, n) {
  const first = new Date(Date.UTC(y, m - 1, 1));
  const off = (7 - first.getUTCDay()) % 7;
  return new Date(Date.UTC(y, m - 1, 1 + off + (n - 1) * 7));
}

function specialDays(y) {
  const out = new Map();
  const add = (k, kind, emoji, name, pct, title, greet) => {
    const o = { kind, emoji, name, title, greet, ideaPct: Math.max(0, Math.min(IDEA_MAX_PCT, Math.round(Number(pct) || 0))) };
    // Si dos fechas caen el mismo día, queda la primera y se nombran las dos.
    const prev = out.get(k);
    if (prev) { prev.name += ' + ' + name; prev.ideaPct = Math.max(prev.ideaPct, o.ideaPct); return; }
    out.set(k, o);
  };
  const E = easter(y);
  // ── Feriados nacionales ──
  add(key(y, 1, 1), 'feriado', '🎆', 'Año Nuevo', 100, '🎆 ¡Feliz Año Nuevo!', 'Te deseamos un gran año.');
  add(dkey(addDays(E, -48)), 'feriado', '🎭', 'Carnaval', 50, '🎭 ¡Es Carnaval!', 'Que disfrutes el fin de semana largo.');
  add(dkey(addDays(E, -47)), 'feriado', '🎭', 'Carnaval', 30, '🎭 Último día de Carnaval', 'Seguimos de fiesta.');
  add(key(y, 3, 24), 'feriado', '🇦🇷', 'Día de la Memoria', 20, '🇦🇷 Hoy es feriado', 'Que tengas un buen día.');
  add(key(y, 4, 2), 'feriado', '🇦🇷', 'Día de Malvinas', 20, '🇦🇷 Hoy es feriado', 'Que tengas un buen día.');
  add(dkey(addDays(E, -2)), 'feriado', '🐣', 'Viernes Santo', 50, '🐣 ¡Finde largo de Pascuas!', 'Que lo disfrutes.');
  add(dkey(E), 'feriado', '🐰', 'Pascuas', 30, '🐰 ¡Felices Pascuas!', 'Que la pases muy bien.');
  add(key(y, 5, 1), 'feriado', '🛠️', 'Día del Trabajador', 50, '🛠️ Feliz Día del Trabajador', 'Hoy descansás vos.');
  add(key(y, 5, 25), 'feriado', '🇦🇷', 'Revolución de Mayo', 30, '🇦🇷 ¡Feliz 25 de Mayo!', 'Que disfrutes el día patrio.');
  add(key(y, 6, 17), 'feriado', '🇦🇷', 'Paso a la Inmortalidad de Güemes', 20, '🇦🇷 Hoy es feriado', 'Que tengas un buen día.');
  add(key(y, 6, 20), 'feriado', '🇦🇷', 'Día de la Bandera', 30, '🇦🇷 Día de la Bandera', 'Celeste y blanco.');
  add(key(y, 7, 9), 'feriado', '🇦🇷', 'Día de la Independencia', 50, '🇦🇷 ¡Feliz 9 de Julio!', 'Que disfrutes el día patrio.');
  add(key(y, 8, 17), 'feriado', '🇦🇷', 'Paso a la Inmortalidad de San Martín', 20, '🇦🇷 Hoy es feriado', 'Que tengas un buen día.');
  add(key(y, 10, 12), 'feriado', '🌎', 'Día de la Diversidad Cultural', 20, '🌎 Hoy es feriado', 'Que tengas un buen día.');
  add(key(y, 11, 20), 'feriado', '🇦🇷', 'Día de la Soberanía', 20, '🇦🇷 Hoy es feriado', 'Que tengas un buen día.');
  add(key(y, 12, 8), 'feriado', '🎄', 'Inmaculada Concepción', 30, '🎄 ¡Arranca la temporada de fiestas!', 'Ya se arma el arbolito.');
  add(key(y, 12, 24), 'feriado', '🎅', 'Nochebuena', 50, '🎅 ¡Feliz Nochebuena!', 'Que la pases con los tuyos.');
  add(key(y, 12, 25), 'feriado', '🎄', 'Navidad', 100, '🎄 ¡Feliz Navidad!', 'Te deseamos una muy feliz Navidad.');
  add(key(y, 12, 31), 'feriado', '🥂', 'Fin de Año', 100, '🥂 ¡Último día del año!', 'Gracias por elegirnos este año.');
  // ── Fechas comerciales ──
  add(dkey(nthSunday(y, 6, 3)), 'comercial', '👨', 'Día del Padre', 50, '👨 ¡Feliz Día del Padre!', 'Un saludo para todos los papás.');
  add(key(y, 7, 20), 'comercial', '🤝', 'Día del Amigo', 50, '🤝 ¡Feliz Día del Amigo!', 'Un saludo para vos y tus amigos.');
  add(dkey(nthSunday(y, 8, 3)), 'comercial', '🧸', 'Día de las Infancias', 30, '🧸 Domingo de las Infancias', 'Día para disfrutar en familia.');
  add(dkey(nthSunday(y, 10, 3)), 'comercial', '💐', 'Día de la Madre', 50, '💐 ¡Feliz Día de la Madre!', 'Un saludo para todas las mamás.');
  return out;
}

module.exports = { specialDays, easter, IDEA_MAX_PCT };
