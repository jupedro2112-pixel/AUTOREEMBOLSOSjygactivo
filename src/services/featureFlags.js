// #225 INTERRUPTORES de funciones nuevas (modelo: `featureFlags.js` de BUFFALOGIROX #208).
// Cada función nueva arranca APAGADA y se prende/apaga desde el panel → COMANDOS → "🧩 Funciones nuevas —
// prender / apagar" (solo admin general). Viven en Config['features'] = { sorteos }.
// Cache de 30 s por proceso: en AWS EB cada instancia refresca sola leyendo la base (apagar algo tarda como
// mucho 30 s en todas). Sin base ⇒ todo apagado (el lado seguro).
// Para sumar una función: agregarla a DEFAULTS (false) y a LABELS; sus rutas/motores consultan `isOn(nombre)`.
//
// #231 (réplica del #115 de VIPCARGASANTINOagostonuevo) — `legacyNotifs`: el sistema de notificaciones AUTOMÁTICAS anterior
// (estrategia programada `ScheduledNotif`, reglas `NotificationRule` y motor de encuesta). ES LA ÚNICA LLAVE QUE NACE PRENDIDA:
// en esta app ese sistema ya estaba corriendo, y desplegar no puede cambiar nada. Apagarla frena esos tres motores; los envíos
// MANUALES del panel (compositor, lotes, campañas del cronograma) no dependen de ella. Sin base ⇒ vale lo de fábrica (prendida),
// o sea, igual que antes de que existiera la llave. Una llave que nace prendida NO es "una función nueva": no copiar el patrón.
const Config = require('../models/Config');

const KEY = 'features';
const TTL_MS = 30 * 1000;

const DEFAULTS = Object.freeze({
  sorteos: false, // #225 (réplica #271 de BUFFALOGIROX): sorteos con ranking, tickets y premios (app + panel + motor + aviso semanal)
  legacyNotifs: true // #231: sistema de notificaciones automáticas ANTERIOR (ScheduledNotif + reglas + encuesta). PRENDIDO de fábrica (ya corría).
});

const LABELS = Object.freeze({
  sorteos: 'Sorteos (mensual + Gran Sorteo: ranking por puntos, tickets numerados, sorteo verificable, SORTEO EXTRA en plata, aviso semanal y explicación en Soporte)',
  legacyNotifs: 'Notificaciones automáticas de SIEMPRE (plantillas programadas + reglas automáticas + encuesta). Viene PRENDIDO: es lo que ya funcionaba. Apagarlo frena esos envíos automáticos; lo que mandás a mano (redactar, lotes, cronograma) sigue igual'
});

let _cache = { at: 0, v: null };

function _normalize(raw) {
  const out = { ...DEFAULTS };
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(DEFAULTS)) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  }
  return out;
}

async function getAll() {
  const now = Date.now();
  if (_cache.v && now - _cache.at < TTL_MS) return _cache.v;
  let raw = null;
  try { raw = await Config.get(KEY, null); } catch (_) {
    // #231: con la base caída se conserva el ÚLTIMO valor leído (una llave apagada a mano, p. ej. `legacyNotifs`, no puede
    // volver sola a su valor de fábrica por un corte). Sin ninguna lectura previa: valores de fábrica.
    if (_cache.v) { _cache = { at: now, v: _cache.v }; return _cache.v; }
  }
  _cache = { at: now, v: _normalize(raw) };
  return _cache.v;
}

async function isOn(name) {
  if (!Object.prototype.hasOwnProperty.call(DEFAULTS, name)) return false;
  const all = await getAll();
  return all[name] === true;
}

// `patch` = { flag: boolean, ... }; devuelve { before, after, changed:[flag...] }.
// Lee la base FRESCA antes de escribir (no el cache): dos instancias no se pisan con un valor viejo. Si esa lectura falla, TIRA.
async function set(patch, updatedBy) {
  invalidate();
  // #225b: lectura ESTRICTA. Si la base no contesta, NO se guarda nada (antes se escribía partiendo de los valores de fábrica:
  // con más de un flag, un guardado durante un corte apagaba los demás). Tira ⇒ la ruta responde error y el admin reintenta.
  const before = _normalize(await Config.get(KEY, null));
  const after = { ...before };
  const changed = [];
  for (const k of Object.keys(DEFAULTS)) {
    if (patch && typeof patch[k] === 'boolean' && patch[k] !== before[k]) { after[k] = patch[k]; changed.push(k); }
  }
  if (changed.length) await Config.set(KEY, after, updatedBy || null);
  invalidate();
  return { before, after, changed };
}

function invalidate() { _cache = { at: 0, v: null }; }

module.exports = { KEY, DEFAULTS, LABELS, getAll, isOn, set, invalidate };
