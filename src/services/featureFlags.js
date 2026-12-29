// #225 INTERRUPTORES de funciones nuevas (modelo: `featureFlags.js` de BUFFALOGIROX #208).
// Cada función nueva arranca APAGADA y se prende/apaga desde el panel → COMANDOS → "🧩 Funciones nuevas —
// prender / apagar" (solo admin general). #245 (owner): las de BANCO (`BANK_KEYS`: dniCbu, pepepay) se prenden en
// 🏛️ Bancos — Configuración → "🔌 Funciones de banco", no en COMANDOS (misma llave y misma ruta; solo cambia dónde se ve). Viven en Config['features'] = { sorteos, legacyNotifs, fraudRadar, datosIa, accessLinkStaff, stories, notifCenter, autopilot, dniCbu, pepepay }.
// Cache de 30 s por proceso: en AWS EB cada instancia refresca sola leyendo la base (apagar algo tarda como
// mucho 30 s en todas). Sin base ⇒ todo apagado (el lado seguro).
// Para sumar una función: agregarla a DEFAULTS (false) y a LABELS; sus rutas/motores consultan `isOn(nombre)`.
// #232/#233: `fraudRadar` (Alertas de estafa) y `datosIa` (Datos IA + medidor de uso), las dos APAGADAS de fábrica.
// #234: `accessLinkStaff` (link de acceso de un solo uso también para `depositor` y publicistas), APAGADA de fábrica.
// #237: `stories` (📽️ Historias en la app + 📖 Cronograma de historias), APAGADA de fábrica.
// #242: `dniCbu` (🪪 CBU por DNI: CBU especial para un rango de DNI), APAGADA de fábrica.
// #243: `pepepay` (🟢 PEPEPAY, tercer banco con API), APAGADA de fábrica.
// #238: `notifCenter` (🧭 Centro de avisos + 📏 Revisión semanal) y #239: `autopilot` (🤖 Piloto automático, en Cronograma), las dos APAGADAS de fábrica.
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
  legacyNotifs: true, // #231: sistema de notificaciones automáticas ANTERIOR (ScheduledNotif + reglas + encuesta). PRENDIDO de fábrica (ya corría).
  fraudRadar: false, // #232 (réplica #116 de VIPCARGAS): 🚨 Alertas de estafa (reglas + puntaje + caso; SOLO lectura, nada se bloquea solo)
  datosIa: false, // #233 (réplica #116 de VIPCARGAS): 🧠 Datos IA (análisis del negocio por agregaciones, SIN IA externa) + medidor de uso de la app
  accessLinkStaff: false, // #234 (lo que faltaba del #112 de VIPCARGAS): el link de acceso (`autologin*`, `?al=`) también lo generan `depositor` y cada publicista para SUS usuarios
  stories: false, // #237 (réplica del #117 de VIPCARGAS, adaptada): 📽️ Historias en la app (manuales, con o sin bono) + 📖 historias automáticas de servicio (segunda llave propia)
  notifCenter: false, // #238 (réplica RECORTADA del #118 de VIPCARGAS): 🧭 Centro de avisos (segmentos de clientes + avisos SIN regalo a los recién registrados, con tilde propio apagado) + 📏 Revisión semanal (informe). Nada regala solo
  autopilot: false, // #239 (réplica RECORTADA del #118 de VIPCARGAS): 🤖 Piloto automático — UN aviso de servicio por día, SIN regalo, a un grupo que rota (tope por cliente por día y por mes, solo de 19 a 21 h)
  dniCbu: false, // #242: 🪪 CBU por DNI — a los clientes con DNI en un rango (o marcados a mano) se les muestra un CBU especial, sin carga automática
  pepepay: false, // #243: 🟢 PEPEPAY — tercer banco con API (cuentas, avisos de transferencias y cargas). Apagado = nada de PEPEPAY se lee, se guarda ni se procesa
  sharedLedger: false, // #251: 🔗 Registro compartido de transferencias entre apps (base aparte, BANK_SHARED_URI)
  knownSender: false, // #252: ⚡ Carga sin comprobante a un cliente conocido (nace en modo aviso: no carga nada)
  supportBot: false, // #260: 🤖 Soporte con IA (adaptación del #1042 de PICAROJA): nace en MODO APRENDIZAJE (no le escribe a ningún cliente)
  dupAsk: false, // #267: 👥 Multicuenta — preguntarle al cliente por su otra cuenta y darla de baja si lo pide
  receiptAsk: false // #250: 🧾 Pedir solo el comprobante completo — si la imagen es un comprobante pero faltan datos para la carga automática, se lo pide al cliente
});

const LABELS = Object.freeze({
  sorteos: 'Sorteos (mensual + Gran Sorteo: ranking por puntos, tickets numerados, sorteo verificable, SORTEO EXTRA en plata, aviso semanal y explicación en Soporte)',
  legacyNotifs: 'Notificaciones automáticas de SIEMPRE (plantillas programadas + reglas automáticas + encuesta). Viene PRENDIDO: es lo que ya funcionaba. Apagarlo frena esos envíos automáticos; lo que mandás a mano (redactar, lotes, cronograma) sigue igual',
  fraudRadar: 'Alertas de estafa (sección 🚨 del panel, solo admin general: reglas que cruzan banco, celular, teléfono, regalos y retiros, y suman un puntaje con la evidencia). Solo MUESTRA: no bloquea a nadie ni frena cargas, retiros o bonos. Prendida, la app del cliente además avisa qué celular usa (para cruzar cuentas)',
  datosIa: 'Datos IA (sección 🧠 del panel, solo admin general, con clave propia opcional: análisis del negocio, panorama de inversión, cierre de ayer, comparativa e historial). No usa inteligencia artificial ni gasta nada: son cuentas sobre los datos de la base. Prendida, la app del cliente mide cuánto tiempo se usa (un aviso por minuto con la app abierta)',
  accessLinkStaff: 'Link de acceso para el equipo: además del admin general, el rol de CARGAS (depositor) puede generar el link de acceso de un cliente (botón 🔗 en Usuarios y al crear un cliente) y cada PUBLICISTA el de los usuarios que él mismo creó ("🔗 Link" en Mis usuarios y al crear). El link entra a la cuenta SIN contraseña, sirve UNA sola vez, vence a las 72 h y obliga a poner contraseña nueva. ⚠️ CON ESTA LLAVE, UN DEPOSITOR O PUBLICISTA PUEDE ENTRAR A LA CUENTA DE UN CLIENTE (cambio de clave obligatorio, sin SMS si ya tiene celular verificado) — prendela solo si confiás en ese equipo. Cada link que generan queda anotado en el chat del cliente (nota interna) y en el registro, con un tope de 20 por hora por persona. Apagado: solo el admin general puede generarlo, como siempre, y los links que ya haya generado el equipo dejan de funcionar',
  stories: 'Historias (secciones 📽️ Historias y 📖 Cronograma historias del panel, solo admin general): lo que publiques lo ve el cliente en la app como historias a pantalla completa (botón Historias y anillo en el ingreso). Una historia puede llevar un BONO: quien toca "Reclamar" recibe un % extra (máximo 30%) en su PRÓXIMA carga, una sola vez, con las mismas reglas que un lote con regalo (va el mayor, nunca se suma a otro bono). Las 5 historias automáticas por día tienen su PROPIA llave dentro de Cronograma historias y también nacen apagadas. Apagado: la app no muestra ni pide nada y los bonos de historia sin usar se dan de baja',
  notifCenter: 'Centro de avisos (secciones 🧭 Centro de avisos y 📏 Revisión semanal del panel, solo admin general): muestra en qué momento está cada cliente (nuevo, activo, enfriando, inactivo, perdido) y a quiénes les tocaría un aviso hoy; y arma cada lunes un informe de la semana con una recomendación. NO regala nada solo: para los pasos con regalo solo te muestra la lista y vos armás el lote a mano. Lo único que puede mandar solo son avisos SIN regalo a quien se registró y todavía no cargó, y recién cuando prendés su tilde propio adentro de la sección',
  autopilot: 'Piloto automático (tarjeta 🤖 en Cronograma, solo admin general): manda SOLO un aviso de servicio por día, SIN regalo, a las 19 h (hora argentina; nunca después de las 21) a un grupo de clientes con la app instalada que va rotando. Cada cliente recibe a lo sumo 1 por día y el tope por mes que elijas (cuenta también los lotes hechos a mano). No crea bonos ni regala nada. Apagarlo corta al instante, también lo que estuviera saliendo',
  dniCbu: 'CBU por DNI (tarjeta 🪪 en 🏛️ Bancos — Configuración, solo admin general): a los clientes cuyo DNI cae en el rango que elijas (o a los que el equipo marque a mano) la app y el chat les muestran un CBU ESPECIAL, distinto del de todos. El DNI se toma solo: del CUIT/CUIL de quien transfiere (lo informa el banco) y del comprobante. Esa cuenta especial NO tiene carga automática: se acredita a mano, y el cajero ve un cartel "🏦 CBU ESPECIAL" en el chat. Además de esta llave hay que cargar el rango y la cuenta en la tarjeta. Apagado: todos ven el CBU de siempre y no se guarda ni se pide ningún dato nuevo',
  pepepay: 'PEPEPAY — tercer banco con API (bloque 🟢 PEPEPAY en 🏛️ Bancos — Configuración, solo admin general): se cargan hasta 3 cuentas PEPEPAY y sus avisos de transferencias entran a la bandeja del 🏦 Banco, con el MISMO matcheo, candados y bonos que hgcash y Finpro. Las cargas automáticas tienen además su propio interruptor y arrancan en modo SOMBRA (avisan el match pero no acreditan). Todavía NO paga retiros ni entra en la rotación de cuentas. Apagado: los avisos de PEPEPAY se rechazan y nada de PEPEPAY se guarda ni se procesa',
  sharedLedger: 'Registro compartido entre apps (tarjeta 🔗 en 🏛️ Bancos — Configuración, solo admin general): todas las apps que compartan banco anotan en una base común qué transferencia ya cargaron, para que la misma no se cargue en dos apps. Arranca en MODO AVISO (avisa, no frena). Necesita la dirección de la base común en los secrets (BANK_SHARED_URI)',
  knownSender: 'Carga sin comprobante (tarjeta ⚡ en COMANDOS, solo admin general): cuando entra una transferencia de una persona que ya cargó antes con comprobante y hay UN solo cliente posible, se le carga sola. Arranca en MODO AVISO: no carga nada, solo anota a quién se lo habría cargado',
  supportBot: 'Soporte con IA (sección 🤖 del panel, solo admin general): un asistente que mira los mensajes de texto de los clientes. Al prenderlo arranca en MODO APRENDIZAJE: no le escribe a nadie; solo anota qué habría contestado y qué contestó el agente, y junta respuestas para que las apruebes. Recién cuando elijas el modo RESPONDER contesta él (con "escribiendo…" y una demora), y pasa a una persona todo reclamo o tema de plata. Nunca toca plata. Usa la misma clave de IA que los comprobantes.',
  dupAsk: 'Multicuenta: preguntarle al cliente (necesita Soporte con IA prendido). Cuando una carga automática queda sin bonos porque el mismo titular de banco ya cargó en OTRA cuenta, se le pregunta en el chat si esa otra cuenta se sigue usando o si quiere darla de baja. Si pide la baja y esa cuenta no tiene saldo, retiros ni comprobantes pendientes, se bloquea sola (se puede desbloquear como cualquier bloqueo) y la cuenta que queda vuelve a recibir los bonos automáticos, menos el de primera carga. Si dice que se usa, no cambia nada. Apagado = todo como siempre (lo ve un agente).',
  receiptAsk: 'Pedir solo el comprobante completo: cuando un cliente manda una imagen que ES un comprobante pero no se leen los datos que hacen falta para la carga automática (monto y quién envía o código de la transferencia), el chat le contesta solo pidiéndole el comprobante completo. No contesta a otras imágenes (capturas de ayuda, errores, fotos). Como mucho 2 pedidos seguidos; después queda la nota interna para que lo atienda el equipo. Los textos se cambian en /sys_receipt_incomplete y /sys_receipt_incomplete_2. Necesita la lectura de comprobantes con IA prendida'
});

// #245: llaves que se prenden desde 🏛️ Bancos — Configuración (el panel las saca de la lista de COMANDOS).
const BANK_KEYS = Object.freeze(['dniCbu', 'pepepay', 'sharedLedger']);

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

// #237b: lectura SIN memoria de UNA llave, para decisiones de plata (reclamar / aplicar un bono) que no pueden esperar los 30 s
// de la memoria cuando otra instancia la apagó. Lectura ESTRICTA: si la base no contesta, TIRA (el llamador no sigue). De paso
// deja la memoria al día.
async function isOnFresh(name) {
  if (!Object.prototype.hasOwnProperty.call(DEFAULTS, name)) return false;
  const v = _normalize(await Config.get(KEY, null));
  _cache = { at: Date.now(), v };
  return v[name] === true;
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

module.exports = { BANK_KEYS, KEY, DEFAULTS, LABELS, getAll, isOn, isOnFresh, set, invalidate };
