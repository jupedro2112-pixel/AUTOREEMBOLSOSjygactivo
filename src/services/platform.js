/**
 * platform.js (#197) — FACHADA de plataforma + MOTOR DE MUDANZA usuario por usuario.
 *
 * Este repo opera sobre JUGAYGANA (jugaygana44.bet) y se está mudando a jugaygana.io
 * (copia de 1girox, Partner API). Las dos plataformas CONVIVEN: cada usuario tiene
 * `User.platform` ('jugaygana' por defecto | 'partner') y esta fachada manda cada
 * operación a la plataforma de ESE usuario.
 *
 * REGLA DE ORO: para un usuario que sigue en 'jugaygana' la fachada llama EXACTAMENTE
 * a la misma función del cliente viejo con los mismos argumentos. Con la mudanza
 * apagada (default) nada cambia respecto de antes de este archivo.
 *
 * Para un usuario 'partner':
 *   - los montos van en PESOS (igual que hoy: el ×100 lo hacía adentro el cliente viejo);
 *   - toda operación de plata lleva una `reference` (la que pase el caller en `opts.reference`
 *     o una generada acá). ⚠️ Un error TRANSITORIO de la Partner API (red, timeout, 429, 5xx)
 *     se devuelve como `{ success:false, ambiguous:true }`: es el MISMO contrato del #151 que
 *     ya respetan todos los callers (frenar + `_alertMoneyAmbiguous`, nunca reintentar ni
 *     liberar la reserva). Un rechazo de negocio (4xx) es un fallo común: no se movió nada.
 *   - los regalos (`creditUserBalance`, `makeBonus`) salen como BONO (regalo directo o con el
 *     rollover global, ver `setRolloverResolver` en giroxService); las devoluciones y las
 *     comisiones pasan `ignoreGlobalRollover`.
 *
 * MUDANZA de un usuario (migrateUser): 1) candado atómico en User → 2) existe en la nueva →
 * 3) leer saldo en la vieja → 4) retirar TODO de la vieja → 5) cargar lo mismo en la nueva
 * con reference fija `vip-mig-<userId>-r<round>` → 6) `User.platform = 'partner'`.
 * Nunca se carga en la nueva sin tener CONFIRMADO el retiro en la vieja. El libro de cada
 * mudanza es `PlatformMigration` (ver ese modelo para los estados).
 *
 * Config (`Config['platformMigration']`, se lee con cache de 10 s — multi-instancia):
 *   { mode: 'off' | 'list' | 'all', usernames: [..], capARS: 200000, paused, pausedReason,
 *     createMissing: true, newUsersOnPartner, pausedTeams: { teamId: motivo }, lockOldAccount: true }
 *
 * CIERRE DE LA CUENTA VIEJA (#198): con `lockOldAccount` (default true), al terminar la mudanza se
 * le cambia la clave en JUGAYGANA por una al azar que NO se guarda → el jugador (ni nadie) puede
 * volver a entrar a la cuenta vieja. Lo de la app sobre la vieja (recheck de saldo, residuos,
 * netwin) usa la sesión del AGENTE, no la del jugador, así que sigue andando. Recién DESPUÉS de
 * la carga confirmada en la nueva; si falla se reintenta en el tick (nunca frena la mudanza).
 *
 * EQUIPOS: cada equipo de jugaygana.io tiene SU API key y uno o más "inicios" de username
 * (atojuan299 → equipo ATOMIC por el inicio "ato"). El usuario se crea con la key de su equipo y
 * `User.partnerTeam` lo deja fijo: todo lo que haga después firma con esa key (ver keyResolver).
 * Sin inicio reconocido → equipo 'default' (la key general).
 */
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const logger = require('../utils/logger');
const jugaygana = require('../../jugaygana');
const jugayganaMovements = require('../../jugaygana-movements');
const jugayganaService = require('./jugayganaService');
const referralRevenueService = require('./referralRevenueService');
const girox = require('./giroxService');
const User = require('../models/User');
const Config = require('../models/Config');
const PlatformMigration = require('../models/PlatformMigration');

const CFG_KEY = 'platformMigration';
const DEFAULT_CFG = Object.freeze({
  mode: 'off',          // off | list | all
  usernames: [],        // modo 'list': usernames en minúscula
  capARS: 200000,       // saldo mayor a esto NO se muda solo: lo aprueba el admin general
  paused: false,        // pausa de emergencia (también la pone sola el motor si la nueva se queda sin fichas)
  pausedReason: null,
  createMissing: true,  // si el jugador no existe en la nueva: true = crearlo en su equipo (default); false = esperar a que lo copien
  pausedTeams: {},      // { <teamId>: motivo } — equipos con la mudanza frenada (p. ej. sin fichas)
  newUsersOnPartner: false, // los que se REGISTRAN desde ahora se crean directo en la nueva
  lockOldAccount: true  // #198: al mudar, clave al azar en la cuenta vieja de JUGAYGANA
});
const MIN_MOVE_ARS = 1;                 // por debajo de $1 no se mueve plata (se muda igual)
const LOCK_STALE_MS = 10 * 60 * 1000;   // una mudanza "running" sin latido por 10 min está colgada
const FAILED_RETRY_MS = 2 * 60 * 1000;       // base: se duplica con cada intento fallido (tope 1 h) — ver _failedWaitMs
const FAILED_ALERT_AFTER = 5;                // intentos fallidos seguidos antes de avisar por Telegram (una vez)
function _failedWaitMs(attempts) { return Math.min(60 * 60 * 1000, FAILED_RETRY_MS * Math.pow(2, Math.max(0, (attempts || 1) - 1))); }
// #201 "Si la API falla, se cancela y se prueba la próxima": cortacorriente. Con 3 fallas seguidas de jugaygana.io
// (o de JUGAYGANA) ANTES de mover plata, no se arrancan mudanzas nuevas por 2 minutos (nadie queda a medias y las
// cargas no esperan a una plataforma caída). El primer éxito lo cierra.
const BREAKER_FAILS = 3;
const BREAKER_OPEN_MS = 2 * 60 * 1000;
let _apiFailStreak = 0;
let _breakerUntil = 0;
function _apiFail(what) {
  _apiFailStreak++;
  if (_apiFailStreak >= BREAKER_FAILS && Date.now() >= _breakerUntil) {
    _breakerUntil = Date.now() + BREAKER_OPEN_MS;
    logger.warn(`[platform] ${_apiFailStreak} fallas seguidas (${what}): no se arrancan mudanzas nuevas por ${BREAKER_OPEN_MS / 60000} min`);
  }
}
function _apiOk() { _apiFailStreak = 0; }
function _breakerOpen() { return Date.now() < _breakerUntil; }
// #201: un retiro DUDOSO en la vieja se re-verifica solo durante esta ventana (con el usuario con candado, para que
// el saldo no lo mueva la app). Saldo intacto = el retiro no se hizo → se cancela sola. Si no se puede saber → persona.
const REVIEW_AUTO_MS = 15 * 60 * 1000;
// #226 (A2): la cancelación automática por "saldo intacto" exige DOS lecturas intactas separadas por al menos esto (un retiro
// que la vieja todavía está procesando puede aterrizar después de la primera).
const REVIEW_INTACT_GAP_MS = 5 * 60 * 1000;
// #226 (A5): advertencia para la persona que resuelve una revisión nacida de "el saldo bajó el monto de un retiro que figuraba no hecho".
const WDFAIL_WARN = '⚠️ El saldo también pudo bajar porque el cliente jugó o retiró: verificá el retiro en el historial de JUGAYGANA antes de responder "sí se hizo".';
// #226 (A3): candados SIN DUEÑO que el tick revisa por pasada (consulta por el índice parcial de `User.platformMigratingAt`).
const ZOMBIE_SCAN = 20;
// #226 (N1): con MEMORIA pendiente (`wdFailAmount`) la mudanza NO espera el backoff largo de `failed` (minutos → 1 h): la próxima
// entrada / carga la intenta ya (un retiro confirmado de todo el saldo hace rebotar al retiro tardío). Solo queda esta espera
// corta, para que una ráfaga de pedidos del mismo usuario no dispare un intento por pedido contra una plataforma que está fallando:
// 10 s por cada falla seguida, con tope de 1 min (un usuario al que la vieja le rechaza SIEMPRE el retiro y que tiene la app
// abierta genera a lo sumo un intento por minuto; el cortacorriente global sigue cortando si es la plataforma la que está caída).
const WDFAIL_RETRY_MS = 10 * 1000;
const WDFAIL_RETRY_MAX_MS = 60 * 1000;
function _wdFailWaitMs(attempts) { return Math.min(WDFAIL_RETRY_MAX_MS, WDFAIL_RETRY_MS * Math.max(1, Number(attempts) || 1), _failedWaitMs(attempts)); }
// #226 (N1-ii) ¿HAY ALGUNA MEMORIA PENDIENTE? Bandera en memoria, por instancia. Mientras diga "no" la fachada no hace NINGUNA
// consulta extra por operación de plata. La mantienen: (a) el tick, una vez por vuelta, con una consulta por índice parcial
// (`_memProbe`); (b) cada punto de ESTA instancia que escribe o lee una memoria (`_memNote`). "No se sabe" (recién arrancada,
// sondeo fallido o viejo) cuenta como "sí": ante la duda se hace la escritura (condicional: si no hay memoria no cambia nada).
// Caso límite entre instancias: la instancia A escribe una memoria y la B se entera en su próximo tick (hasta ~1 min) o antes si
// ese usuario pasa por `migrateUser` en B (toda carga pasa: lee el libro y anota). En esa ventana, un crédito a la vieja hecho por
// B que NO pasa por `migrateUser` (reembolso, fueguito, bono) no ajusta la memoria: lo cubre, en parte, la marca (iii).
// Sin jugaygana.io conectada el tick no corre y la bandera queda en "no": costo cero.
const MEM_PROBE_STALE_MS = 3 * 60 * 1000;
let _memAny = null;      // true / false / null = no se sabe
let _memProbedAt = 0;
let _memNotedAt = 0;
function _memNote() { _memAny = true; _memNotedAt = Date.now(); }
function _memMaybe() {
  if (!partnerEnabled()) return false;
  if (_memAny === false && (Date.now() - _memProbedAt) < MEM_PROBE_STALE_MS) return false;
  return true;
}
async function _memProbe() {
  const t0 = Date.now();
  try {
    const any = await PlatformMigration.findOne({ wdFailAmount: { $gte: 1 } }).select('userId').lean();
    if (any) { _memAny = true; }
    else if (_memNotedAt < t0) { _memAny = false; } // (si esta instancia anotó una memoria DURANTE el sondeo, vale la anotación)
    _memProbedAt = Date.now();
  } catch (_) { _memAny = null; }
}
/**
 * #226 (N1-ii): una operación de plata hacia la VIEJA salió bien para un usuario ⇒ si su libro tiene memoria pendiente, el
 * "saldo esperado" (`wdFailBalance`) se corre ese monto (+ carga / regalo / bono, − retiro). Así el chequeo del intento siguiente
 * (`saldo ≤ wdFailBalance − wdFailAmount + 1`) sigue detectando un retiro que aterriza tarde aunque en el medio haya entrado o
 * salido plata por la app. Escritura condicional a que la memoria siga ahí; `timestamps:false` para no mover `updatedAt` (las
 * esperas de reintento se miden con él). Nunca rompe la operación (la plata ya se movió): un error solo se loguea.
 */
async function _memAdjust(route, delta, result) {
  try {
    if (!result || result.success !== true || !route || !route.user || !route.user.id) return;
    const d = Math.round(Number(delta) * 100) / 100;
    if (!Number.isFinite(d) || d === 0 || !_memMaybe()) return;
    await PlatformMigration.updateOne({ userId: route.user.id, wdFailAmount: { $gte: 1 } }, { $inc: { wdFailBalance: d } }, { timestamps: false });
  } catch (e) { logger.warn(`[platform] no se pudo ajustar la memoria de retiro de ${route && route.user && route.user.username}: ${e.message}`); }
  return;
}
let _zombieAfter = null; // cursor en memoria: los candados legítimos y largos (carga pendiente sin fichas) no tapan a los de atrás
const HELD_RETRY_MS = 30 * 60 * 1000;   // not_in_new / cap se re-evalúan solos cada 30 min
const APP_OPEN_THROTTLE_MS = 60 * 1000;
// #201: revisiones del saldo de la vieja después de mudar (cada espera cuenta desde la revisión anterior).
const RECHECK_DELAYS_MS = [10 * 60 * 1000, 60 * 60 * 1000, 24 * 60 * 60 * 1000, 7 * 24 * 60 * 60 * 1000, 30 * 24 * 60 * 60 * 1000]; // 10 min · 1 h · 1 día · 1 semana · 1 mes (apuestas deportivas que cierran tarde)
// #201: mudanzas en SEGUNDO PLANO (abrió la app / login) simultáneas por instancia. Con "Todos" y miles de usuarios
// entrando a la vez, sin tope se satura a las dos plataformas (429 / Cloudflare) y todo termina en reintentos.
// El botón del casino y las cargas NO pasan por este tope (el usuario está esperando).
const BG_MAX_CONCURRENT = 4;
let _bgRunning = 0;
const MIGRATING_MSG = 'Estamos actualizando tu cuenta. Probá de nuevo en un minuto.';
const PARTNER_USERNAME_RE = /^[A-Za-z0-9_]{3,18}$/;

// ------------------------------------------------------------
// Hooks que inyecta server.js (alertas a Telegram, nota interna en el chat)
// ------------------------------------------------------------
let _hooks = { alert: null, note: null, loadTeams: null };
function setHooks(h) { _hooks = Object.assign({ alert: null, note: null, loadTeams: null }, h || {}); }
async function _alert(text) { try { if (_hooks.alert) await _hooks.alert(text); } catch (_) {} }
async function _note(userId, username, content) { try { if (_hooks.note) await _hooks.note(userId, username, content); } catch (_) {} }

// ------------------------------------------------------------
// EQUIPOS (una API key por equipo, elegida por el inicio del username)
// ------------------------------------------------------------
const DEFAULT_TEAM = 'default';
const UNRESOLVED_KEY = 'pk_sin_resolver'; // key inválida a propósito: la plataforma responde 401 y no se opera con la key equivocada
let _teamsLoaded = false; // recién arrancado el server, los equipos todavía no se leyeron de la base
let _teams = []; // [{ id, name, prefixes:[minúsculas], key }]  — las keys llegan descifradas desde server.js
function setTeams(list) {
  _teams = (Array.isArray(list) ? list : []).map((t) => ({
    id: String(t.id), name: String(t.name || t.id),
    prefixes: (Array.isArray(t.prefixes) ? t.prefixes : []).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean),
    key: t.key || null
  }));
  _teamsLoaded = true;
  _teamCache.clear();
}
function getTeam(id) { return _teams.find((t) => t.id === id) || null; }
function teamName(id) { if (!id || id === DEFAULT_TEAM) return 'General'; const t = getTeam(id); return t ? t.name : `equipo ${id}`; }
/** Equipo que le toca a un username por su inicio (gana el inicio más largo). Sin coincidencia → 'default'. */
function teamForUsername(username) {
  const u = String(username || '').toLowerCase();
  let best = null, bestLen = 0;
  for (const t of _teams) for (const pre of t.prefixes) {
    if (pre.length > bestLen && u.startsWith(pre)) { best = t.id; bestLen = pre.length; }
  }
  return best || DEFAULT_TEAM;
}
/** Equipo de un usuario: el que quedó guardado al crearlo en la nueva; si no, el de su inicio. */
function teamOfUserDoc(user) { return (user && user.partnerTeam) || teamForUsername(user && user.username); }
const _teamCache = new Map(); // usernameLower → { team, ts }
function _forgetTeam(username) { _teamCache.delete(String(username || '').toLowerCase()); }
async function _teamOfUsername(username) {
  const k = String(username || '').toLowerCase();
  const hit = _teamCache.get(k);
  if (hit && (Date.now() - hit.ts) < 60000) return hit.team;
  try {
    const doc = await _findUser(username);
    const team = doc ? teamOfUserDoc(doc) : teamForUsername(username);
    _teamCache.set(k, { team, ts: Date.now() });
    return team;
  } catch (e) {
    if (hit) return hit.team; // base caída: último valor conocido
    throw e;
  }
}
/**
 * Resolver `username → API key` que usa giroxService en TODA operación por username.
 * null = key general. Si el equipo no se puede determinar o no tiene key cargada, devuelve una
 * key inválida: la operación falla con 401 (nada se mueve) en vez de salir con la key de otro equipo.
 */
async function keyResolver(username) {
  if (!_teamsLoaded && _hooks.loadTeams) { try { await _hooks.loadTeams(); } catch (_) {} }
  let team;
  try { team = await _teamOfUsername(username); }
  catch (e) { logger.warn(`[platform] no se pudo resolver el equipo de ${username}: ${e.message}`); return UNRESOLVED_KEY; }
  if (!team || team === DEFAULT_TEAM) return null;
  const t = getTeam(team);
  if (!t || !t.key) { logger.error(`[platform] ${username} es del equipo ${team} pero ese equipo no tiene API key cargada`); return UNRESOLVED_KEY; }
  return t.key;
}
girox.setKeyResolver(keyResolver);

// ------------------------------------------------------------
// Config
// ------------------------------------------------------------
let _cfgCache = null;
let _cfgAt = 0;
function _normCfg(raw) {
  const c = Object.assign({}, DEFAULT_CFG, (raw && typeof raw === 'object') ? raw : {});
  c.mode = ['off', 'list', 'all'].includes(c.mode) ? c.mode : 'off';
  c.usernames = Array.from(new Set((Array.isArray(c.usernames) ? c.usernames : [])
    .map((u) => String(u || '').trim().toLowerCase()).filter(Boolean))).slice(0, 5000);
  const cap = Number(c.capARS);
  c.capARS = Number.isFinite(cap) && cap >= 0 ? Math.round(cap) : DEFAULT_CFG.capARS;
  c.paused = c.paused === true;
  c.pausedReason = c.pausedReason ? String(c.pausedReason).slice(0, 300) : null;
  c.createMissing = c.createMissing !== false;
  const pt = {};
  if (c.pausedTeams && typeof c.pausedTeams === 'object') for (const k of Object.keys(c.pausedTeams)) if (c.pausedTeams[k]) pt[String(k)] = String(c.pausedTeams[k]).slice(0, 300);
  c.pausedTeams = pt;
  c.newUsersOnPartner = c.newUsersOnPartner === true; // altas nuevas directo en la plataforma nueva
  c.lockOldAccount = c.lockOldAccount !== false;        // #198: default prendido
  return c;
}
async function getMigrationConfig({ fresh = false } = {}) {
  if (!fresh && _cfgCache && (Date.now() - _cfgAt) < 10000) return _cfgCache;
  try {
    const doc = await Config.findOne({ key: CFG_KEY }).lean();
    _cfgCache = _normCfg(doc && doc.value);
  } catch (e) {
    logger.warn(`[platform] no se pudo leer la config de mudanza: ${e.message}`);
    if (!_cfgCache) _cfgCache = _normCfg(null); // sin config legible = apagado
  }
  _cfgAt = Date.now();
  return _cfgCache;
}
async function saveMigrationConfig(patch, by) {
  const cur = await getMigrationConfig({ fresh: true });
  const next = _normCfg(Object.assign({}, cur, patch || {}));
  next.updatedBy = by || null;
  next.updatedAt = new Date();
  await Config.findOneAndUpdate({ key: CFG_KEY }, { key: CFG_KEY, value: next, updatedAt: new Date() }, { upsert: true });
  _cfgCache = _normCfg(next); _cfgAt = Date.now();
  return _cfgCache;
}
/** true si la plataforma nueva está configurada (URL + key). */
function partnerEnabled() { return girox.isEnabled(); }
function isValidPartnerUsername(u) { return PARTNER_USERNAME_RE.test(String(u || '')); }
// #254: nombres fuera de la regla del MANUAL (punto, guion, hasta 30) que igual se le PRUEBAN a jugaygana.io al mudar: su panel
// deja crear con punto. Si la plataforma lo rechaza queda frenado (sin mover plata: la creación va antes del retiro) y no se
// le vuelve a preguntar por 6 h (el libro `held` es la memoria: vale entre instancias), salvo "Mudar ahora".
const PARTNER_USERNAME_TRY_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const NAME_REJECT_MS = 6 * 60 * 60 * 1000;

// ------------------------------------------------------------
// Ruteo por usuario
// ------------------------------------------------------------
const ROUTE_FIELDS = 'id username role platform platformMigrating platformMigratingAt platformMigratedAt jugayganaUserId partnerTeam';
async function _findUser(username) {
  const u = String(username || '').trim();
  if (!u) return null;
  let doc = await User.findOne({ username: u }).select(ROUTE_FIELDS).lean();
  if (!doc) doc = await User.findOne({ usernameLower: u.toLowerCase() }).select(ROUTE_FIELDS).lean();
  return doc;
}
/**
 * @returns {{provider:'jugaygana'|'partner', user:object|null, migrating:boolean}}
 * Ante un error de DB se asume 'jugaygana' SOLO para lecturas; las operaciones de plata
 * usan _routeStrict, que propaga el error (no se manda plata a ciegas a la plataforma equivocada).
 */
async function routeFor(username) {
  try { return await _routeStrict(username); }
  catch (e) {
    logger.warn(`[platform] routeFor(${username}) falló: ${e.message} — se asume jugaygana (solo lectura)`);
    return { provider: 'jugaygana', user: null, migrating: false };
  }
}
async function _routeStrict(username) {
  let user;
  // #226 (F1): si el ruteo falla (base caída) el error sale MARCADO `platformNotSent`: todas las funciones de plata rutean ANTES
  // de enviar, así que quien atrapa esa excepción sabe con certeza que esta operación no llegó a ninguna plataforma (puede
  // restaurar una reserva). Una excepción SIN la marca pudo ocurrir con el envío hecho: se trata como ambigua.
  try { user = await _findUser(username); }
  catch (e) { try { e.platformNotSent = true; } catch (_) {} throw e; }
  if (!user) return { provider: 'jugaygana', user: null, migrating: false };
  return {
    provider: user.platform === 'partner' ? 'partner' : 'jugaygana',
    user,
    migrating: user.platformMigrating === true
  };
}
async function providerOf(username) { return (await routeFor(username)).provider; }

function _migratingResult() { return { success: false, error: MIGRATING_MSG, code: 'migrating', migrating: true }; }

/** Traduce el resultado de giroxService al contrato de los clientes viejos (#151). */
function _mapPartnerMoney(r, what) {
  if (r && r.success) { r.platform = 'partner'; return r; }
  const code = (r && r.code) || 'unknown';
  const st = r ? r.httpStatus : null;
  const neverSent = code === 'not_configured' || code === 'invalid_amount' || code === 'invalid_username' || code === 'rate_limited_local'; // #201: el freno local NO envió nada → no es ambiguo
  const transient = !neverSent && (st == null || st === 429 || Number(st) >= 500);
  const err = girox.errToString((r && r.error) || 'Error de la plataforma');
  if (transient) {
    return {
      success: false, ambiguous: true, platform: 'partner', code,
      error: `jugaygana.io no confirmó ${what} (${err}). Puede haber entrado o no: verificar antes de repetir.`
    };
  }
  return { success: false, platform: 'partner', code, httpStatus: st, error: err, wagering: (r && r.wagering) || null };
}
function _ref(prefix, opts) {
  if (opts && opts.reference) return String(opts.reference).slice(0, 100);
  return `vip-${prefix}-${uuidv4()}`;
}

// ------------------------------------------------------------
// PLATA
// ------------------------------------------------------------
/**
 * Carga. Misma firma que jugaygana.depositToUser + `opts` al final:
 *   opts.reference  llave de idempotencia (solo plataforma nueva)
 *   opts.noAutoMigrate  true = no intentar mudar al usuario antes de cargar
 */
async function depositToUser(username, amount, description = '', jugayganaUserId = null, opts = {}) {
  let route = await _routeStrict(username);
  // La carga es el momento natural de la mudanza: si le toca, se muda ANTES y la carga
  // ya entra en la plataforma nueva. Si la mudanza no se puede hacer ahora, sigue en la vieja.
  if (route.user && route.provider === 'jugaygana' && !route.migrating && !(opts && opts.noAutoMigrate)) {
    try {
      const m = await migrateUser(route.user.id, { trigger: 'deposit' });
      // Se relee SIEMPRE que la mudanza haya hecho algo: si quedó a mitad de camino el usuario
      // tiene el candado puesto y esta carga NO debe ir a la plataforma vieja.
      if (m && m.status !== 'skip') route = await _routeStrict(username);
    } catch (e) {
      logger.warn(`[platform] mudanza previa a la carga de ${username} falló: ${e.message}`);
      // #201: la ruta leída ANTES de la mudanza ya no vale (pudo haberle retirado el saldo). Se relee; si no se puede, no se carga.
      try { route = await _routeStrict(username); } catch (_) { return _migratingResult(); }
    }
  }
  // #201: si OTRO proceso lo está mudando en este momento, se espera un rato corto a que termine
  // (lo normal son segundos) en vez de rebotar la carga.
  if (route.migrating && route.user) {
    for (let i = 0; i < 8 && route.migrating; i++) {
      const pm = await PlatformMigration.findOne({ userId: route.user.id }).select('status').lean().catch(() => null);
      if (!pm || pm.status !== 'running') break; // deposit_pending / review: no se resuelve en segundos
      await _sleep(1500);
      route = await _routeStrict(username);
    }
  }
  if (route.migrating) return _migratingResult();
  if (route.provider === 'partner') {
    const r = await girox.depositToUser(username, amount, description, _ref('dep', opts), { noBonus: true });
    return _mapPartnerMoney(r, `la carga de $${amount}`);
  }
  const rOld = await jugaygana.depositToUser(username, amount, description, jugayganaUserId);
  await _memAdjust(route, +amount, rOld); // #226 (N1-ii)
  return rOld;
}

/** Retiro. Misma firma que jugaygana.withdrawFromUser + `opts.reference`. */
async function withdrawFromUser(username, amount, description = '', jugayganaUserId = null, opts = {}) {
  const route = await _routeStrict(username);
  if (route.migrating) return _migratingResult();
  if (route.provider === 'partner') {
    const r = await girox.withdrawFromUser(username, amount, description, _ref('wd', opts));
    return _mapPartnerMoney(r, `el retiro de $${amount}`);
  }
  const rOld = await jugaygana.withdrawFromUser(username, amount, description, jugayganaUserId);
  await _memAdjust(route, -amount, rOld); // #226 (N1-ii)
  return rOld;
}

/**
 * Regalo / bono / reembolso. Misma firma que jugaygana.creditUserBalance + `opts`:
 *   opts.reference, opts.description
 *   opts.ignoreGlobalRollover  true = plata del cliente (devolución, comisión): sin rollover
 */
// #205 ROLLOVER POR TIPO DE REGALO (owner 2026-11-19): cada flujo dice qué es (`opts.rolloverFlow`:
// 'refund' | 'fire' | 'roulette' | 'bonoAuto' | 'bonoManual') y server.js resuelve cuántas veces hay
// que jugarlo (0 = sin rollover) desde Config['giftRollover'] (panel → COMANDOS). `opts.rolloverX`
// explícito (lotes: el rollover propio del lote) manda sobre el flujo. Sin flujo ni X → rollover
// global de siempre. `ignoreGlobalRollover` (devoluciones, comisiones) = nunca rollover.
// Solo existe en jugaygana.io: la JUGAYGANA vieja no tiene rollover por API.
let _giftRolloverResolver = null;
function setGiftRolloverResolver(fn) { _giftRolloverResolver = typeof fn === 'function' ? fn : null; }
async function _flowRollover(opts) {
  if (!opts || opts.ignoreGlobalRollover) return undefined;
  if (opts.rolloverX != null && Number.isFinite(Number(opts.rolloverX))) return Math.max(0, Math.round(Number(opts.rolloverX)));
  if (!opts.rolloverFlow || !_giftRolloverResolver) return undefined;
  try {
    const v = await _giftRolloverResolver(opts.rolloverFlow);
    return (v == null || !Number.isFinite(Number(v))) ? undefined : Math.max(0, Math.round(Number(v)));
  } catch (_) { return undefined; } // sin config legible → cae al rollover global (el lado seguro)
}

async function creditUserBalance(username, amount, jugayganaUserId = null, opts = {}) {
  const route = await _routeStrict(username);
  if (route.migrating) return _migratingResult();
  if (route.provider === 'partner') {
    const roll = await _flowRollover(opts);
    if (roll !== undefined) { // #205: rollover decidido por el flujo (0 = regalo directo, retirable)
      const g = await girox.creditGift(username, amount, {
        reference: _ref('gift', opts), description: (opts && opts.description) || '',
        rolloverX: roll, ignoreGlobalRollover: true
      });
      return _mapPartnerMoney(g, `el crédito de $${amount}`);
    }
    const r = await girox.creditUserBalance(username, amount, _ref('gift', opts), {
      description: (opts && opts.description) || '',
      ignoreGlobalRollover: !!(opts && opts.ignoreGlobalRollover)
    });
    return _mapPartnerMoney(r, `el crédito de $${amount}`);
  }
  const rOld = (opts && opts.noRetryAfterAmbiguous)
    ? await jugaygana.creditUserBalance(username, amount, jugayganaUserId, { noRetryAfterAmbiguous: true }) // #225e (premios de sorteos)
    : await jugaygana.creditUserBalance(username, amount, jugayganaUserId);
  await _memAdjust(route, +amount, rOld); // #226 (N1-ii)
  return rOld;
}

/** Igual que jugayganaMovements.makeBonus + `opts`. */
async function makeBonus(username, amount, description = '', opts = {}) {
  const route = await _routeStrict(username);
  if (route.migrating) return _migratingResult();
  if (route.provider === 'partner') {
    return creditUserBalance(username, amount, null, Object.assign({ description }, opts || {}));
  }
  const rOld = await jugayganaMovements.makeBonus(username, amount, description);
  await _memAdjust(route, +amount, rOld); // #226 (N1-ii)
  return rOld;
}

// ------------------------------------------------------------
// SALDO
// ------------------------------------------------------------
async function _partnerBalance(username, { fresh = true, retry = false, maxAttempts = 3, baseDelayMs = 500 } = {}) {
  const r = retry
    ? await girox.getUserBalanceWithRetry(username, { maxAttempts, baseDelayMs, fresh })
    : await girox.getUserBalance(username, { fresh });
  if (!r.success) return { success: false, error: girox.errToString(r.error), platform: 'partner', attemptsExhausted: r.attemptsExhausted };
  return {
    success: true, platform: 'partner', username: r.username,
    balance: r.balance,
    // Con rollover activo en la plataforma nueva, lo RETIRABLE es `available`, no `balance`.
    available: r.available, locked: r.locked, bonusLocked: r.bonusLocked, claimableTotal: r.claimableTotal
  };
}
/**
 * Mientras la carga en la nueva está pendiente, el saldo "debido" se muestra como saldo.
 * #226: también durante `withdrawing` (el retiro en la vieja está saliendo: leer la vieja daría el saldo entero o $0 según el
 * instante). Se muestra SOLO lo del libro (`amount` = lo que se está trasladando), nunca sumado a una lectura de plataforma, y
 * siempre con `migrating:true` + `available:0`: quien valida un retiro lo trata como "reintentá en un minuto".
 */
async function _pendingBalance(user, opts) {
  try {
    const m = await PlatformMigration.findOne({ userId: user.id, status: { $in: ['deposit_pending', 'running'] } }).lean();
    // `opts.rawDuringWithdraw` (lo pide quien CONFIRMA un descuento por saldo): durante `withdrawing` quiere la lectura real de la
    // vieja (marcada `migrating`), como antes del #226, no el monto del libro.
    const wdShown = m && m.phase === 'withdrawing' && !(opts && opts.rawDuringWithdraw);
    if (m && (m.status === 'deposit_pending' || wdShown || m.phase === 'withdrawn' || m.phase === 'depositing')) {
      return { success: true, balance: Number(m.amount) || 0, available: 0, username: user.username, platform: 'migrating', migrating: true };
    }
  } catch (_) {}
  return null;
}
/**
 * Saldo. Para usuarios en la vieja devuelve EXACTAMENTE lo de jugayganaMovements.
 * Para usuarios en la nueva suma `available` (retirable) y `platform:'partner'`.
 * opts.fresh (default true en la nueva) / opts.display true = se puede servir del cache corto.
 */
async function getUserBalance(username, opts = {}) {
  const route = await routeFor(username);
  if (route.migrating && route.user) { const p = await _pendingBalance(route.user, opts); if (p) return p; }
  if (route.provider === 'partner') return _partnerBalance(username, { fresh: !(opts && opts.display) });
  return _flagMigrating(await jugayganaMovements.getUserBalance(username), route);
}
async function getUserBalanceWithRetry(username, opts = {}) {
  const route = await routeFor(username);
  if (route.migrating && route.user) { const p = await _pendingBalance(route.user, opts); if (p) return p; }
  if (route.provider === 'partner') {
    return _partnerBalance(username, { fresh: !(opts && opts.display), retry: true, maxAttempts: (opts && opts.maxAttempts) || 3, baseDelayMs: (opts && opts.baseDelayMs) || 500 });
  }
  return _flagMigrating(await jugayganaMovements.getUserBalanceWithRetry(username, opts), route);
}
// #201: mudanza en curso sin plata en tránsito todavía (o justo retirándose): el saldo leído puede estar a mitad de
// camino. Se marca `migrating` para que quien valida un retiro no lo tome como "saldo insuficiente".
function _flagMigrating(res, route) {
  if (res && route && route.migrating) { try { res.migrating = true; } catch (_) {} }
  return res;
}
/** Lo que el usuario puede RETIRAR según un resultado de saldo de esta fachada. */
function withdrawable(balRes) {
  if (!balRes || !balRes.success) return null;
  return (balRes.available != null && Number.isFinite(Number(balRes.available))) ? Number(balRes.available) : Number(balRes.balance);
}
async function getUserMovements(username, options) {
  const route = await routeFor(username);
  if (route.provider === 'partner') return girox.getUserMovements();
  return jugayganaMovements.getUserMovements(username, options);
}

// ------------------------------------------------------------
// NETWIN (reembolsos / referidos)
// ------------------------------------------------------------
// 'total' (default) = casino + deportes, igual que el GGR total que se usa hoy con JUGAYGANA.
function _netwinScope() { return String(process.env.PARTNER_NETWIN_SCOPE || 'total').toLowerCase() === 'casino' ? 'casino' : 'total'; }
function _fail(error) { return { success: false, error, totalGgr: 0 }; }
/**
 * Misma firma y forma de respuesta que referralRevenueService.getUserNetwinForDateRange
 * (`totalGgr` en pesos; positivo = el jugador perdió — mismo signo en las dos plataformas).
 * Para un usuario ya mudado SUMA lo jugado en la vieja (si el rango empieza antes de su
 * mudanza) + lo jugado en la nueva. Si cualquiera de las dos partes falla, falla todo:
 * no se paga un reembolso calculado con la mitad de los datos.
 */
// ------------------------------------------------------------
// #204 CORTE DEFINITIVO de la lectura de la JUGAYGANA vieja para usuarios MUDADOS (owner 2026-11-19).
// Hasta esta fecha, el reembolso y la comisión de referidos de un mudado suman lo que jugó en
// la vieja ANTES de mudarse (dentro del mismo período). Desde el 1 de enero de 2027, 00:00 hora
// Argentina, un usuario mudado cuenta SOLO lo jugado en jugaygana.io: la vieja ni se consulta.
// ⚠️ FIJO A PROPÓSITO: sin env, sin Config, sin botón en el panel (pedido del owner: "programado
// e irremovible"). Para cambiarlo hay que tocar esta línea y desplegar.
// NO afecta a quien todavía NO se mudó (sigue entero en la vieja) ni a la mudanza en sí (que
// necesita la vieja para pasar el saldo).
// ------------------------------------------------------------
const OLD_NETWIN_CUTOFF_MS = Date.parse('2027-01-01T00:00:00-03:00');
function oldNetwinCut() { return Date.now() >= OLD_NETWIN_CUTOFF_MS; }

// ------------------------------------------------------------
// #247 REEMBOLSO-LENTO (réplica #278 de BUFFALOGIROX) — SOLO LECTURA, no es el motor de mudanza.
// `opts` (opcional, al final): sin opts = lo de siempre (jugaygana.io con `fresh:true` y reintentos; la vieja, una lectura).
//   · `opts.staleOk` (SOLO la pantalla /api/refunds/status): jugaygana.io contesta con su última lectura buena al instante
//     (giroxService), y la vieja: lectura buena de < 10 min sin llamar, si no la lectura de siempre y, si falla, la última buena
//     marcada `stale`. ⚠️ NUNCA se pasa en un reclamo: un valor viejo no puede llegar a un pago (staleOk + fresh = sin staleOk).
//   · `opts.timeoutMs` / `opts.retryable` / `opts.maxQueueWaitMs` (reclamos): viajan a `girox.getPlayerStats` (UN intento
//     acotado para que lectura + crédito entren en los 60 s de nginx). La vieja ya es UN intento de 30 s (referralRevenueService).
// Las dos partes de un mudado (jugaygana.io + tramo viejo) se leen EN PARALELO (antes, una detrás de la otra: 35 s + 30 s
// pasaban los 60 s). Si cualquiera falla, falla todo, como siempre. El corte #204 no cambia.
// ------------------------------------------------------------
const _oldNetLastGood = new Map(); // formato|jgId|desde|hasta → { data, ts }
const OLD_NET_LAST_GOOD_MAX = 10000;
const OLD_NET_SCREEN_FRESH_MS = 10 * 60 * 1000;
function _staleOk(opts) { return !!(opts && opts.staleOk && !opts.fresh); }
function _oldNetKey(jgId, fromDate, toDate) {
  let fmt = ''; try { fmt = referralRevenueService.getDateFormat(); } catch (_) {}
  return `${fmt}|${jgId}|${new Date(fromDate).getTime()}|${new Date(toDate).getTime()}`;
}
async function _oldNetwin(username, jgId, fromDate, toDate, periodLabel, opts) {
  const key = _oldNetKey(jgId, fromDate, toDate);
  const staleOk = _staleOk(opts);
  if (staleOk) {
    const lg = _oldNetLastGood.get(key);
    if (lg && Date.now() - lg.ts < OLD_NET_SCREEN_FRESH_MS) return lg.data;
  }
  const r = await referralRevenueService.getUserNetwinForDateRange(username, jgId, fromDate, toDate, periodLabel);
  if (r && r.success) {
    _oldNetLastGood.delete(key); _oldNetLastGood.set(key, { data: r, ts: Date.now() });
    if (_oldNetLastGood.size > OLD_NET_LAST_GOOD_MAX) _oldNetLastGood.delete(_oldNetLastGood.keys().next().value);
    return r;
  }
  if (staleOk) {
    const lg = _oldNetLastGood.get(key);
    if (lg) return Object.assign({}, lg.data, { stale: true, staleAt: lg.ts });
  }
  return r;
}
function _partnerStatsOpts(opts) {
  if (_staleOk(opts)) return { staleOk: true };
  const o = { fresh: true };
  if (opts && opts.retryable === false) o.retryable = false;
  if (opts && Number(opts.timeoutMs) > 0) o.timeoutMs = Number(opts.timeoutMs);
  if (opts && opts.maxQueueWaitMs != null) o.maxQueueWaitMs = opts.maxQueueWaitMs;
  return o;
}

async function getUserNetwinForDateRange(username, jugayganaUserId, fromDate, toDate, periodLabel = 'custom', opts = null) {
  const route = await routeFor(username);
  if (route.provider !== 'partner') {
    return _oldNetwin(username, jugayganaUserId, fromDate, toDate, periodLabel, opts);
  }
  const migratedAt = route.user && route.user.platformMigratedAt ? new Date(route.user.platformMigratedAt) : null;
  const jgId = jugayganaUserId != null ? jugayganaUserId : (route.user && route.user.jugayganaUserId);
  const readOld = !oldNetwinCut() && jgId != null && (!migratedAt || fromDate < migratedAt); // #204: desde el corte no se lee la vieja
  const [st, old] = await Promise.all([
    girox.getPlayerStats(username, fromDate, toDate, periodLabel, _partnerStatsOpts(opts)),
    readOld ? _oldNetwin(username, jgId, fromDate, toDate, periodLabel, opts) : Promise.resolve(null)
  ]);
  if (!st.success) return _fail(`jugaygana.io: ${girox.errToString(st.error)}`);
  const newGgr = _netwinScope() === 'casino' ? st.casinoNetwin : st.netwin;
  let oldGgr = 0, oldBets = 0, oldWins = 0, oldUsed = false;
  if (readOld) {
    if (!old || !old.success) return _fail(`JUGAYGANA (tramo anterior a la mudanza): ${jugaygana.errToString(old && old.error)}`);
    oldGgr = Number(old.totalGgr) || 0; oldBets = Number(old.totalBets) || 0; oldWins = Number(old.totalWins) || 0; oldUsed = true;
  }
  const out = {
    success: true, username, period: periodLabel, currency: 'ARS',
    totalBets: oldBets + (Number(st.wagered) || 0),
    totalWins: oldWins + (Number(st.payout) || 0),
    totalGgr: oldGgr + (Number(newGgr) || 0),
    providers: [], totalOwnerRevenue: 0,
    individualRevenueFound: true, usedGlobalAggregate: false, revenueScope: 'perUser',
    platform: 'partner', platformParts: { old: oldUsed ? oldGgr : null, partner: Number(newGgr) || 0 }
  };
  if (st.stale || (old && old.stale)) out.stale = true; // #247: solo puede pasar con staleOk (pantalla)
  return out;
}
// ------------------------------------------------------------
// #225 SORTEOS — LO APOSTADO por jugador (solo lectura; no mueve plata). El motor de sorteos
// (server.js, bloque SORTEOS) arma el total del período con estas tres piezas:
//   · jugaygana.io → `getPartnerPlayStats` (UN request cada 100 jugadores: apostado + bono otorgado).
//   · JUGAYGANA vieja → `getOldWagered` (un request POR jugador, necesita `jugayganaUserId`): el motor
//     lo pide cada varias horas y con tope de tiempo, no en cada pasada.
//   · `readsOldPlay(user, desde)` = ¿hay que sumarle a un MUDADO lo que apostó en la vieja? Misma
//     regla que el netwin: solo si el rango empieza antes de su mudanza y NO pasó el corte fijo
//     `OLD_NETWIN_CUTOFF_MS` (#204). Desde el corte la vieja no se consulta para un mudado.
// ------------------------------------------------------------
async function getPartnerPlayStats(usernames, fromDate, toDate, label = 'stats') {
  const list = (Array.isArray(usernames) ? usernames : []).map((u) => String(u));
  if (!list.length) return { success: true, players: {} };
  const r = await girox.getPlayersStatsBatch(list, fromDate, toDate, label);
  if (!r || !r.success) return { success: false, error: girox.errToString((r && (r.error || r.code)) || 'sin respuesta'), players: {} };
  const byLower = new Map(Object.keys(r.players || {}).map((k) => [String(k).toLowerCase(), r.players[k]]));
  const players = {};
  for (const u of list) {
    const pl = byLower.get(u.toLowerCase());
    if (pl) players[u] = { wagered: Number(pl.wagered) || 0, bonusGranted: Number(pl.bonusGranted) || 0 };
  }
  return { success: true, players };
}
// #225b: una lectura fallida dice de QUÉ tipo es, para que el motor no confunda "la plataforma está caída" con "este jugador no
// se puede leer": `kind:'net'` = red / HTML / 5xx / sesión / rate limit (cuenta para cortar la pasada); `kind:'player'` = el
// proveedor respondió pero no sirve para ESTE jugador (422/404, sin id, respuesta sin totales). Una respuesta 200 SIN `totals.ARS`
// NO es "apostó 0": el servicio compartido la da por buena con 0 (así la usan reembolsos/referidos y no se toca), acá es
// `code:'empty'` y el motor decide (nunca pisa un valor anterior ni la da por lectura final a la primera).
function _oldReadKind(err) {
  const m = /HTTP (\d{3})/.exec(String(err || ''));
  if (!m) return 'net'; // excepción de red, sin sesión, timeout
  const st = Number(m[1]);
  return (st >= 500 || st === 200 || st === 401 || st === 403 || st === 408 || st === 429) ? 'net' : 'player';
}
async function getOldWagered(username, jugayganaUserId, fromDate, toDate, label = 'stats') {
  if (jugayganaUserId == null) return { success: false, kind: 'player', code: 'no_id', error: 'sin jugayganaUserId' };
  let r;
  try { r = await referralRevenueService.getUserNetwinForDateRange(username, jugayganaUserId, fromDate, toDate, label); }
  catch (e) { return { success: false, kind: 'net', error: String((e && e.message) || e) }; }
  if (!r || !r.success) { const error = jugaygana.errToString((r && r.error) || 'sin respuesta'); return { success: false, kind: /parseando/i.test(error) ? 'player' : _oldReadKind(error), error }; }
  if (r.totalsFound !== true) return { success: false, kind: 'player', code: 'empty', error: 'respuesta sin totales (no se sabe si apostó 0 o no vino el dato)' };
  const w = Number(r.totalBets);
  if (!Number.isFinite(w) || w < 0) return { success: false, kind: 'player', code: 'bad', error: 'total apostado inválido' };
  return { success: true, wagered: w };
}
// #225c: el "hasta" de una consulta a la vieja que termina al FIN del día argentino `ymd` ('YYYY-MM-DD'), según el formato de fechas
// activo de `referralRevenueService`. Con instante (epoch / datetime) o con día argentino (`iso_art`) es 23:59:59 de ART (-03:00);
// con `iso` (día en UTC) ese instante caería en el día siguiente, así que se manda 23:59:59Z, que formatea como `ymd`.
function oldDayEnd(ymd) {
  let fmt = 'epoch_s'; try { fmt = referralRevenueService.getDateFormat(); } catch (_) {}
  return new Date(ymd + (fmt === 'iso' ? 'T23:59:59Z' : 'T23:59:59-03:00'));
}
function readsOldPlay(user, fromDate) {
  if (!user || oldNetwinCut()) return false;
  if (user.jugayganaUserId == null) return false;
  const migratedAt = user.platformMigratedAt ? new Date(user.platformMigratedAt) : null;
  return !migratedAt || new Date(fromDate) < migratedAt;
}

/**
 * Igual que referralRevenueService.getUserRevenueForPeriod (referidos, período YYYY-MM).
 * `user` = { username, jugayganaUsername, jugayganaUserId, platform, platformMigratedAt }.
 * Usuario en la vieja → llamada idéntica a la de siempre.
 */
async function getUserRevenueForPeriod(user, periodKey) {
  const jgUsername = user.jugayganaUsername || user.username;
  const jgUserId = user.jugayganaUserId != null ? user.jugayganaUserId : null;
  if (user.platform !== 'partner') {
    return referralRevenueService.getUserRevenueForPeriod(jgUsername, periodKey, jgUserId);
  }
  // Mes ARGENTINO anclado a -03:00 (getPeriodRange usa la hora del proceso = UTC en el server).
  const [py, pm] = String(periodKey).split('-').map(Number);
  const fromDate = new Date(`${py}-${String(pm).padStart(2, '0')}-01T00:00:00-03:00`);
  const _ny = pm === 12 ? py + 1 : py; const _nm = pm === 12 ? 1 : pm + 1;
  const toDate = new Date(new Date(`${_ny}-${String(_nm).padStart(2, '0')}-01T00:00:00-03:00`).getTime() - 1000);
  const st = await girox.getPlayerStats(user.username, fromDate, toDate, `ref-${periodKey}`, {});
  if (!st.success) return { success: false, error: `jugaygana.io: ${girox.errToString(st.error)}` };
  const newGgr = Number(_netwinScope() === 'casino' ? st.casinoNetwin : st.netwin) || 0;
  let old = null;
  const migratedAt = user.platformMigratedAt ? new Date(user.platformMigratedAt) : null;
  if (!oldNetwinCut() && jgUserId != null && (!migratedAt || fromDate < migratedAt)) { // #204: desde el corte no se lee la vieja
    old = await referralRevenueService.getUserRevenueForPeriod(jgUsername, periodKey, jgUserId);
    if (!old.success) return old; // con la mitad de los datos no se calcula comisión
  }
  const oldGgr = old ? (Number(old.totalGgr) || 0) : 0;
  return {
    success: true, username: user.username, period: periodKey, currency: 'ARS',
    totalBets: (old ? Number(old.totalBets) || 0 : 0) + (Number(st.wagered) || 0),
    totalWins: (old ? Number(old.totalWins) || 0 : 0) + (Number(st.payout) || 0),
    totalGgr: oldGgr + newGgr,
    providers: old ? (old.providers || []) : [],
    totalOwnerRevenue: old ? (Number(old.totalOwnerRevenue) || 0) : 0,
    individualRevenueFound: true, usedGlobalAggregate: false, revenueScope: 'perUser',
    revenueSourceField: 'partner_stats', commissionCalculationMode: 'individual_revenue',
    platform: 'partner', platformParts: { old: old ? oldGgr : null, partner: newGgr }
  };
}

// ------------------------------------------------------------
// CONTRASEÑA / CASINO
// ------------------------------------------------------------
/** Cambio de clave hecho por un admin: se replica en la plataforma del usuario. */
async function changeUserPasswordAsAdmin(username, newPassword) {
  const route = await routeFor(username);
  if (route.provider === 'partner') {
    const r = await girox.changeUserPassword(username, newPassword);
    if (r.success && route.user) await User.updateOne({ id: route.user.id }, { $set: { partnerPasswordSynced: true } }).catch(() => {});
    return r.success ? { success: true, platform: 'partner' } : { success: false, error: girox.errToString(r.error), platform: 'partner' };
  }
  return jugayganaService.changeUserPasswordAsAdmin(username, newPassword);
}
/**
 * Réplica de la clave real en jugaygana.io, una sola vez por usuario (en un login: es el
 * único momento en que la tenemos en claro). Best-effort, nunca frena el login.
 */
async function syncPartnerPasswordOnLogin(user, plainPassword) {
  try {
    if (!user || user.platform !== 'partner' || user.partnerPasswordSynced === true) return;
    if (!plainPassword || String(plainPassword).length < 6 || !partnerEnabled()) return;
    const r = await girox.changeUserPassword(user.username, plainPassword);
    if (r.success) await User.updateOne({ id: user.id }, { $set: { partnerPasswordSynced: true } });
    else logger.warn(`[platform] réplica de clave de ${user.username} en jugaygana.io falló: ${girox.errToString(r.error)}`);
  } catch (e) { logger.warn(`[platform] réplica de clave excepción: ${e.message}`); }
}
/**
 * Link de entrada directa al casino (un solo uso, vence en 60 s) para un usuario ya mudado.
 * @returns {{success:true, redirectUrl}} | {success:false, notPartner?:true, error}
 */
async function createCasinoSession(username) {
  const route = await routeFor(username);
  if (route.provider !== 'partner') return { success: false, notPartner: true };
  const r = await girox.createSession(username);
  if (!r.success) return { success: false, error: girox.errToString(r.error), code: r.code, playUrl: girox.getPlayUrl() };
  return { success: true, redirectUrl: r.redirectUrl };
}

// ------------------------------------------------------------
// MOTOR DE MUDANZA
// ------------------------------------------------------------
const _appOpenSeen = new Map(); // userId → ts (throttle del disparo por "abrió la app")
setInterval(() => {
  const cut = Date.now() - 5 * APP_OPEN_THROTTLE_MS;
  for (const [k, ts] of _appOpenSeen) if (ts < cut) _appOpenSeen.delete(k);
}, 5 * 60 * 1000).unref();

function _floor2(n) { return Math.floor(Number(n) * 100 + 1e-6) / 100; }
function _money(n) { return '$' + Number(n || 0).toLocaleString('es-AR'); }

/** ¿A este usuario le toca mudarse según la config? (no mira su saldo). */
function _eligible(cfg, user, force) {
  if (!user || user.role !== 'user') return 'no_user';
  if (user.platform === 'partner') return 'already';
  if (!partnerEnabled()) return 'not_configured';
  if (force) return null;
  if (cfg.mode === 'off') return 'off';
  if (cfg.paused) return 'paused';
  if (cfg.mode === 'list' && !cfg.usernames.includes(String(user.username).toLowerCase())) return 'not_listed';
  if (cfg.pausedTeams[teamOfUserDoc(user)]) return 'team_paused';
  return null;
}

// ============================================================
// INVARIANTE DEL MOTOR (#226 carrera de `migrateUser` · #226 auditoría 4; plata real) — LEER ANTES DE TOCAR NADA DE ACÁ ABAJO.
//
//   (1) SOLTAR. El candado del usuario (`User.platformMigrating`) SOLO se suelta, y el libro (`PlatformMigration`) SOLO pasa a
//       `failed` / `held`, desde un estado donde NO hay plata en tránsito — y esa decisión se toma con una ESCRITURA CONDICIONAL
//       sobre el estado que se leyó (nunca "leo, decido y después escribo sin condición"). El candado se suelta con la FICHA
//       (`platformMigratingAt`) del candado que se leyó / se puso: si ya es de otro intento, no se toca. No hay ningún
//       `_unlockUser` sin ficha.
//   (2) PONER. El candado SOLO se pone o se renueva cuando el libro —recién escrito con una condición que MATCHEÓ, o releído—
//       dice que hay una mudanza viva o plata en tránsito. NUNCA después de una escritura condicional que no matcheó sin releer
//       (así quedó un usuario YA MUDADO con candado para siempre: #226 A1). Además `_lockUser` no le pone candado a un usuario
//       que ya es `partner` (su plata ya está en la nueva: no hay nada que proteger).
//   (3) DUEÑO. Todo candado tiene un dueño que el TICK puede identificar y levantar en tiempo acotado; no existen candados que
//       dependan de que el usuario vuelva a entrar:
//         libro `running`                     → paso b (latido vencido ⇒ `_recoverStale`)
//         libro `deposit_pending`             → paso a (termina la carga y suelta)
//         libro `review` con ventana          → paso b0 (verifica por saldo; al vencer ⇒ persona, suelta)
//         libro `failed`/`held` + tránsito    → paso b2 (sanación)
//         cualquier otro (sin libro, `failed`/`held` en `check`, `review` ya pasada a una persona, `done` de un `partner`)
//                                             → paso e (candado SIN DUEÑO de más de 10 min ⇒ se suelta con su ficha).
//   (4) MEMORIA. Ningún camino cancela una mudanza con un retiro DUDOSO o RECHAZADO sin dejar en el libro la memoria
//       (`wdFailBalance` = saldo de la vieja en ese momento, `wdFailAmount` = monto del retiro) que permite detectar un retiro
//       que aterriza tarde: el intento siguiente compara el saldo y, si bajó ese monto, va a revisión en vez de mudar "lo que
//       queda". La memoria solo se borra al pasar a `withdrawing` (un retiro nuevo: su resultado la reemplaza). La cancelación
//       automática por "saldo intacto" exige DOS lecturas intactas separadas por `REVIEW_INTACT_GAP_MS`.
//
// "Plata en tránsito" = fase `withdrawing` (se está retirando o no se sabe), `withdrawn` / `depositing` (retirada de la
// vieja y todavía no cargada en la nueva), o estado `deposit_pending` / `review`. Reglas que lo garantizan:
//   1. Entrar a `withdrawing` es condicional a `{ status:'running', phase:'check' }` (`_migIf`). El que no matchea NO retira.
//   2. Pasar a `failed` / `held` es condicional a `phase:'check'` (o a `running`+`withdrawing` para el DUEÑO del retiro
//      cuando la vieja lo rechazó: es el único que sabe que no salió). Si no matchea: no se escribe y NO se suelta el candado.
//   3. Después de un retiro CONFIRMADO el dueño deja `running` + `withdrawn` y re-pone el candado. Si no pudo anotarlo (otro
//      proceso tomó el libro) relee: candado solo si el libro releído tiene plata en tránsito (`_lockIfTransit`).
//   4. Un `running` siempre tiene latido (`lockedAt` desde el alta). Quien encuentra uno vencido lo RECLAMA (condicional
//      al latido que leyó) y recién ahí lo recupera, releyendo la fase.
//   5. Un `failed` / `held` con fase de tránsito (daño de la versión anterior) nunca se arranca de cero: se SANA
//      (`_healInTransit`: a `deposit_pending` o a `review`).
// Única excepción deliberada a (1) (#201, no es "en tránsito" dentro de la app): `_reviewToHuman` suelta el candado con el libro
// todavía en `review` — el retiro dudoso no se pudo verificar solo, lo define una persona y mientras `review` bloquea
// cualquier mudanza nueva de ese usuario.
// El motor de residuos (`residualPhase`) sigue la misma regla con su propia ficha (`residualAt` del reclamo) y NO usa el candado
// del usuario.
// ============================================================
const TRANSIT_PHASES = ['withdrawing', 'withdrawn', 'depositing'];
async function _mig(userId, set, extra) {
  const upd = { $set: Object.assign({ lockedAt: new Date() }, set || {}) };
  if (extra) Object.assign(upd, extra);
  return PlatformMigration.findOneAndUpdate({ userId }, upd, { new: true });
}
/** Igual que `_mig` pero CONDICIONAL: solo escribe si el libro sigue como dice `cond`. Devuelve el libro o null (no matcheó). */
async function _migIf(userId, cond, set, extra) {
  const upd = { $set: Object.assign({ lockedAt: new Date() }, set || {}) };
  if (extra) Object.assign(upd, extra);
  return PlatformMigration.findOneAndUpdate(Object.assign({ userId }, cond || {}), upd, { new: true });
}
/**
 * Pone / renueva el candado. ⚠️ Regla (2): llamar SOLO después de una escritura condicional del libro que haya MATCHEADO o de
 * releer el libro y ver plata en tránsito (`_lockIfTransit`). #226: nunca a un usuario que ya es `partner` (ya mudado: su
 * plata está en la nueva; un candado ahí no protege nada y no lo soltaba nadie).
 */
async function _lockUser(userId) {
  await User.updateOne({ id: userId, platform: { $ne: 'partner' } }, { $set: { platformMigrating: true, platformMigratingAt: new Date() } }).catch(() => {});
}
/** ¿El libro dice que hay plata en tránsito (o una mudanza viva moviéndola)? La revisión que ya pasó a una persona NO lleva candado (#201). */
function _bookInTransit(m) {
  if (!m) return false;
  if (m.status === 'deposit_pending') return true;
  if (m.status === 'review') return m.reviewAutoUntil != null;
  if (m.status === 'running' || m.status === 'failed' || m.status === 'held') return TRANSIT_PHASES.includes(m.phase);
  return false;
}
/**
 * #226 (regla 2): una escritura condicional del libro NO matcheó (otro proceso lo movió). Se RELEE y el candado se pone solo si el
 * libro releído tiene plata en tránsito (su dueño es el tick). Si ya terminó (`done`) o quedó quieto, NO se pone ningún candado.
 * Devuelve el resultado para el caller (`busy` salvo que el libro ya esté en un estado final / de espera).
 */
async function _lockIfTransit(userId) {
  const cur = await PlatformMigration.findOne({ userId }).select('status phase reviewAutoUntil').lean().catch(() => null);
  if (_bookInTransit(cur)) await _lockUser(userId);
  if (!cur || cur.status === 'running') return { touched: false, status: 'busy' };
  return { touched: cur.status === 'done', status: cur.status };
}
/**
 * Suelta el candado. ⚠️ Llamar SOLO después de una escritura condicional del libro que haya matcheado (regla 2).
 * `lockAt` (obligatorio) = la marca del candado que puso ESTE proceso: si otro lo re-tomó mientras tanto, no se le suelta el suyo.
 */
async function _unlockUser(userId, lockAt) {
  // #226 (A4): SIEMPRE con ficha. Sin ficha no se suelta nada (antes, sin ficha, soltaba cualquier candado: también el de otro intento).
  if (!lockAt) { logger.warn(`[platform] _unlockUser(${userId}) sin ficha: no se suelta nada (si quedó un candado sin dueño lo levanta el tick)`); return; }
  await User.updateOne({ id: userId, platformMigrating: true, platformMigratingAt: lockAt }, { $set: { platformMigrating: false, platformMigratingAt: null } }).catch(() => {});
}
/**
 * #226 (A4): para quien NO tomó el candado (tick, panel, frenos previos al candado). `_readLock` lee la ficha ANTES de la escritura
 * condicional del libro y `_unlockUserAs` suelta solo si el candado sigue siendo ESE: si entre medio otro intento lo re-tomó
 * (ficha nueva), no se le suelta el suyo. Sin lectura (base caída) o sin candado al leer ⇒ no se toca nada (si quedó un candado
 * sin dueño lo levanta el paso e del tick).
 */
async function _readLock(userId) {
  try { return await User.findOne({ id: userId }).select('id platformMigrating platformMigratingAt').lean(); } catch (_) { return null; }
}
async function _unlockUserAs(userId, read) {
  if (!read || read.platformMigrating !== true) return;
  await User.updateOne({ id: userId, platformMigrating: true, platformMigratingAt: read.platformMigratingAt || null },
    { $set: { platformMigrating: false, platformMigratingAt: null } }).catch(() => {});
}
// Estados desde los que se puede frenar/fallar: nada en tránsito. `own` = el proceso tiene el candado del usuario y puso el
// libro en `running` (camino normal); sin `own` (frenos previos al candado) vale cualquier estado quieto en fase `check`.
function _safeCond(own, fromPhase) {
  if (fromPhase === 'withdrawing') return { status: 'running', phase: 'withdrawing' };
  return own ? { status: 'running', phase: 'check' } : { status: { $in: ['running', 'failed', 'held'] }, phase: 'check' };
}
const _BUSY = Object.freeze({ touched: false, status: 'busy' });
/**
 * Frena la mudanza (`held`). ctx: { own, lockAt, fromPhase }. Si el libro ya no está donde este proceso lo dejó
 * (otro lo tocó) NO escribe, NO suelta el candado y devuelve `busy`.
 */
async function _hold(user, reason, detail, alertText, ctx = {}) {
  const prev = await PlatformMigration.findOne({ userId: user.id }).lean();
  const firstTime = !prev || prev.status !== 'held' || prev.reason !== reason;
  const m = await _migIf(user.id, _safeCond(ctx.own, ctx.fromPhase), { status: 'held', phase: 'check', reason, lastError: detail || null });
  if (!m) { logger.warn(`[platform] ${user.username}: no se frena (${reason}) — otro proceso cambió el estado de la mudanza`); return Object.assign({}, _BUSY); }
  // #226 (A4): con candado propio se suelta con SU ficha; un freno previo al candado (sin `own`) solo suelta el candado que
  // `user` tenía cuando se leyó (si otro proceso tomó uno nuevo mientras tanto, no se le saca).
  if (ctx.own) await _unlockUser(user.id, ctx.lockAt); else await _unlockUserAs(user.id, user);
  if (firstTime && alertText) {
    await PlatformMigration.updateOne({ userId: user.id }, { $set: { alertedAt: new Date() } }).catch(() => {});
    await _alert(alertText);
  }
  return { touched: false, status: 'held', reason };
}
/** Falla sin plata movida (`failed`). Mismas condiciones que `_hold`. */
async function _failSoft(user, detail, extraSet, ctx = {}) {
  const m = await _migIf(user.id, _safeCond(true, ctx.fromPhase),
    Object.assign({ status: 'failed', phase: 'check', lastError: String(detail || '').slice(0, 300) }, extraSet || {}), { $inc: { attempts: 1 } });
  if (!m) { logger.warn(`[platform] ${user.username}: no se marca fallida (${String(detail || '').slice(0, 120)}) — otro proceso cambió el estado de la mudanza`); return Object.assign({}, _BUSY, { error: detail }); }
  await _unlockUser(user.id, ctx.lockAt);
  // #201: una mudanza que falla una y otra vez no puede pasar desapercibida.
  if (m.attempts === FAILED_ALERT_AFTER) {
    await _alert(`⚠️ La mudanza de @${user.username} ya falló ${m.attempts} veces seguidas (${String(detail || '').slice(0, 200)}). No se movió plata y sigue operando en la plataforma vieja. Se sigue reintentando cada vez más espaciado; mirala en el panel → Mudanza.`);
  }
  return { touched: false, status: 'failed', error: detail };
}
/**
 * #201 Retiro DUDOSO en la vieja: queda en revisión CON candado y el tick lo re-verifica por saldo durante
 * REVIEW_AUTO_MS. Recién si no se puede saber se libera el candado y se avisa a una persona.
 * #226: condicional a `cond` (default: `running` + `withdrawing`). Si no matchea devuelve el estado real, sin tocar nada.
 */
async function _toReview(userId, detail, cond) {
  const m = await _migIf(userId, cond || { status: 'running', phase: 'withdrawing' },
    { status: 'review', lastError: String(detail || '').slice(0, 300), reviewAutoUntil: new Date(Date.now() + REVIEW_AUTO_MS), reviewIntactAt: null });
  if (!m) {
    const cur = await PlatformMigration.findOne({ userId }).select('status').lean().catch(() => null);
    return { touched: !!(cur && cur.status === 'done'), status: (cur && cur.status && cur.status !== 'running') ? cur.status : 'busy' };
  }
  await _lockUser(userId);
  return { touched: false, status: 'review' };
}
async function _reviewToHuman(m) {
  // #226: solo si SIGUE en revisión automática (otro —el panel, otra instancia— pudo resolverla recién: no se le suelta el candado).
  const lk = await _readLock(m.userId); // #226 (A4): ficha leída ANTES de la escritura (si el panel la resuelve "sí se hizo" y re-pone candado, no se le suelta)
  const upd = await PlatformMigration.updateOne({ userId: m.userId, status: 'review', reviewAutoUntil: { $ne: null } }, { $set: { reviewAutoUntil: null, reviewIntactAt: null } });
  if (!upd || !upd.matchedCount) return;
  await _unlockUserAs(m.userId, lk);
  // #226 (A5): si la revisión nació de "el saldo bajó el monto de un retiro que figuraba no hecho", se repite la advertencia.
  const warn = String(m.lastError || '').includes(WDFAIL_WARN) ? ` ${WDFAIL_WARN}` : '';
  const txt = `🛑 MUDANZA de @${m.username} en REVISIÓN: JUGAYGANA no confirmó el retiro de ${_money(m.amount)} para trasladar el saldo y no se pudo verificar solo. NO se cargó nada en jugaygana.io. Mirá en JUGAYGANA si el retiro se hizo y resolvelo en el panel → Mudanza.${warn}`;
  await _alert(txt);
  await _note(m.userId, m.username, txt);
}
/**
 * #226 SANACIÓN: un libro `failed` / `held` con fase de tránsito es daño de la carrera de la versión anterior (el retiro
 * en la vieja se hizo —o pudo hacerse— y nadie cargó en la nueva). Nunca se arranca de cero:
 *   · `withdrawn` / `depositing` → `deposit_pending` con candado y se termina la carga (misma reference, idempotente);
 *   · `withdrawing`              → `review` con candado (se verifica por saldo / lo define una persona).
 * Condicional al estado leído; avisa UNA vez (al convertirlo). Devuelve el resultado, o null si no había nada que sanar.
 */
// #226 (H3): la revisión "RESOLVER A MANO" de la sanación se reconoce por este prefijo en `lastError` (sin ventana automática,
// sin candado). Tiene sus propios textos: ahí el retiro YA se hizo y lo único dudoso es el MONTO.
const HEAL_MANUAL = 'Sanación a mano:';
function _isHealManual(m) { return !!m && m.status === 'review' && m.reviewAutoUntil == null && String(m.lastError || '').startsWith(HEAL_MANUAL); }
function _healManualSteps(m, amt) {
  // El libro no guarda el monto (quedó en 0): no hay opción "sí se hizo" (no cargaría nada).
  if (!(Number(amt) >= MIN_MOVE_ARS)) return `Qué hacer (panel → Mudanza → En revisión): el libro NO guarda el monto del retiro. 1) Buscá en el historial de JUGAYGANA el retiro "Traslado de saldo a jugaygana.io" de @${m.username} y, en jugaygana.io, si ya tiene una carga "Saldo trasladado desde la plataforma anterior" por ese monto. 2) Respondé "NO se hizo" (NO respondas "sí se hizo": no cargaría nada), tocá "Mudar ahora" y, ya mudado, si la carga falta, cargale A MANO en jugaygana.io el monto de ese retiro.`;
  return `Qué hacer (panel → Mudanza → En revisión): 1) Mirá en el historial de JUGAYGANA los retiros "Traslado de saldo a jugaygana.io" de @${m.username} y, en jugaygana.io, si ya tiene una carga "Saldo trasladado desde la plataforma anterior". 2) Si el retiro es de exactamente ${_money(amt)} y todavía no se le cargó: respondé "SÍ se hizo" (se carga solo; con la misma referencia no se duplica) y listo. 3) Si el retiro es por OTRO monto: respondé "NO se hizo", confirmá el aviso de que el saldo bajó (ahí es lo esperado), tocá "Mudar ahora" y, ya mudado, cargale A MANO en jugaygana.io el monto real del retiro. En ese caso NO respondas "sí se hizo": cargaría ${_money(amt)} además de tu carga manual. 4) Si no figura ningún retiro: respondé "NO se hizo".`;
}
/**
 * #226 (H2): libro `failed` / `held` en fase `check` que CONSERVA la fecha de un retiro ya hecho (`withdrawnAt`) y un monto o
 * el id de ese retiro: es la otra cara de la carrera del motor anterior (el retiro se anotó y DESPUÉS otro proceso pisó el
 * libro a "fallida"). El motor nuevo nunca deja esa combinación sin la marca `healSeenAt`. No se arranca de cero (mudaría
 * "lo que queda" = $0 y el retiro se pierde): va a una PERSONA (revisión sin ventana automática, sin candado, NUNCA carga
 * sola). Un usuario que ya es `partner` no se toca (su carga entró: `platform` solo cambia después de cargar); se marca y listo.
 */
function _isResetAfterWithdraw(m) {
  return !!m && (m.status === 'failed' || m.status === 'held') && m.phase === 'check' && !!m.withdrawnAt && !m.healSeenAt
    && ((Number(m.amount) || 0) >= MIN_MOVE_ARS || !!m.oldTransferId);
}
const _RESET_Q = Object.freeze({ status: { $in: ['failed', 'held'] }, phase: 'check', withdrawnAt: { $ne: null }, healSeenAt: null, $or: [{ amount: { $gte: MIN_MOVE_ARS } }, { oldTransferId: { $nin: [null, ''] } }] });
async function _healResetBook(m) {
  if (!_isResetAfterWithdraw(m)) return null;
  const u = await User.findOne({ id: m.userId }).select('id platform').lean();
  if (!u || u.platform === 'partner') {
    await PlatformMigration.updateOne({ userId: m.userId, status: m.status, phase: 'check', healSeenAt: null }, { $set: { healSeenAt: new Date() } }, { timestamps: false });
    return null;
  }
  const amt = Number(m.amount) || 0;
  const rv = await _migIf(m.userId, { status: m.status, phase: 'check', healSeenAt: null },
    { status: 'review', reason: null, reviewAutoUntil: null, reviewIntactAt: null, healSeenAt: new Date(), lastError: `${HEAL_MANUAL} figuraba fallida "sin plata movida" pero el libro guarda un retiro ya hecho en la vieja — lo define una persona` });
  if (!rv) return Object.assign({}, _BUSY);
  logger.warn(`[platform] SANACIÓN ${m.username}: libro ${m.status}+check con retiro anotado (${_money(amt)}) → revisión a mano`);
  const txt = `🩹 Mudanza de @${m.username} para RESOLVER A MANO: figuraba "${m.status}" como si no se hubiera movido plata, pero el libro guarda un retiro YA HECHO en la plataforma vieja${m.oldTransferId ? ` (id ${m.oldTransferId})` : ''} y no consta la carga en jugaygana.io (el libro anota ${_money(amt)}). NO se cargó nada y la mudanza quedó frenada. ${_healManualSteps(m, amt)}`;
  await _alert(txt);
  await _note(m.userId, m.username, txt);
  return { touched: false, status: 'review' };
}
async function _healInTransit(m) {
  if (!m || (m.status !== 'failed' && m.status !== 'held') || !TRANSIT_PHASES.includes(m.phase)) return null;
  if (m.phase === 'withdrawing') {
    const r = await _toReview(m.userId, 'Sanación: la mudanza figuraba fallida con un retiro en JUGAYGANA a medias', { status: m.status, phase: 'withdrawing' });
    if (r.status === 'review') {
      logger.warn(`[platform] SANACIÓN ${m.username}: libro ${m.status}+withdrawing → review`);
      await _alert(`🩹 Mudanza de @${m.username} SANADA: figuraba "${m.status}" con un retiro de ${_money(m.amount)} en la plataforma vieja a medias. Pasó a REVISIÓN (se verifica sola por saldo; si no se puede, resolvela en el panel → Mudanza). No se cargó nada todavía.`);
    }
    return r;
  }
  // #226 (libros escritos por el motor ANTERIOR, producción): en todas las versiones viejas la fase `withdrawn` solo se escribía tras
  // un retiro CONFIRMADO (o con monto 0), así que `failed`/`held` + `withdrawn` = "retirado de la vieja, sin cargar". Lo único que el
  // libro viejo NO garantiza es el MONTO cuando, además de la carrera, un tercer intento llegó a pedir su propio retiro y la vieja se
  // lo rechazó (ese intento reescribió `amount` y dejó la memoria `wdFail*`). Esa huella —memoria presente, o sin `withdrawnAt`—
  // no se carga sola: va a una PERSONA (revisión sin ventana automática, sin candado). El motor nuevo nunca deja esa combinación.
  const amt = Number(m.amount) || 0;
  if (amt >= MIN_MOVE_ARS && (Number(m.wdFailAmount) >= MIN_MOVE_ARS || !m.withdrawnAt)) {
    const rv = await _migIf(m.userId, { status: m.status, phase: m.phase },
      { status: 'review', reason: null, reviewAutoUntil: null, reviewIntactAt: null, healSeenAt: new Date(), lastError: `${HEAL_MANUAL} retiro de la vieja hecho y sin cargar, pero el libro no asegura el monto — lo define una persona` });
    if (!rv) return Object.assign({}, _BUSY);
    logger.warn(`[platform] SANACIÓN ${m.username}: libro ${m.status}+${m.phase} con monto dudoso → revisión a mano`);
    const txt = `🩹 Mudanza de @${m.username} para RESOLVER A MANO: figuraba "${m.status}" con un retiro ya hecho en la plataforma vieja y sin cargar en jugaygana.io, pero el libro no asegura el monto (anota ${_money(amt)}). NO se cargó nada y la mudanza quedó frenada. ${_healManualSteps(m, amt)}`;
    await _alert(txt);
    await _note(m.userId, m.username, txt);
    return { touched: false, status: 'review' };
  }
  const c = await _migIf(m.userId, { status: m.status, phase: m.phase },
    { status: 'deposit_pending', phase: 'withdrawn', reason: null, depositClaimAt: null, lastError: 'Sanación: figuraba fallida con el retiro de la vieja ya hecho' });
  if (!c) return Object.assign({}, _BUSY);
  await _lockUser(m.userId);
  logger.warn(`[platform] SANACIÓN ${m.username}: libro ${m.status}+${m.phase} → deposit_pending (${_money(m.amount)})`);
  await _alert(`🩹 Mudanza de @${m.username} SANADA: figuraba "${m.status}" pero ya se le habían retirado ${_money(m.amount)} de la plataforma vieja sin cargarlos en jugaygana.io. Se está cargando ahora con la referencia ${m.reference || `vip-mig-${m.userId}-r${m.round || 1}`} (si jugaygana.io no responde, se reintenta sola).`);
  return _finishDeposit(m.userId);
}

/**
 * Carga en la nueva el monto ya retirado de la vieja. Idempotente por `reference`:
 * se puede llamar las veces que haga falta. Al entrar, marca al usuario como mudado.
 */
async function _finishDeposit(userId) {
  const m = await PlatformMigration.findOne({ userId });
  if (!m) return { touched: false, status: 'none' };
  if (m.status === 'done') return { touched: true, status: 'done' };
  const amount = Number(m.amount) || 0;
  const reference = m.reference || `vip-mig-${userId}-r${m.round || 1}`;
  // #201: UN solo proceso a la vez hace esta carga (tick de otra instancia + apertura de la app + panel). Sin esto,
  // el que pierde podía pisar con "pendiente" una mudanza que el otro ya había terminado. Claim optimista sobre
  // depositClaimAt, y solo desde un estado donde el retiro en la vieja YA está confirmado.
  const DEPOSIT_CLAIM_STALE_MS = 4 * 60 * 1000;
  if (m.depositClaimAt && (Date.now() - new Date(m.depositClaimAt).getTime()) < DEPOSIT_CLAIM_STALE_MS) return { touched: false, status: 'busy' };
  const claimAt = new Date();
  const mine = await PlatformMigration.findOneAndUpdate(
    { userId, depositClaimAt: m.depositClaimAt || null, $or: [{ status: 'deposit_pending' }, { status: 'running', phase: { $in: ['withdrawn', 'depositing'] } }] },
    { $set: { status: 'running', phase: 'depositing', reference, depositClaimAt: claimAt, lockedAt: new Date() } });
  if (!mine) return { touched: false, status: 'busy' };
  let newTransferId = null;
  if (amount >= MIN_MOVE_ARS) {
    const r = await girox.depositToUser(m.username, amount, 'Saldo trasladado desde la plataforma anterior', reference, { noBonus: true });
    if (!r.success) {
      const err = girox.errToString(r.error);
      const prev = m.status;
      // Solo si la mudanza sigue siendo de ESTE proceso (otro pudo terminarla mientras tanto → no se pisa).
      const still = await PlatformMigration.findOneAndUpdate({ userId, status: 'running', depositClaimAt: claimAt },
        { $set: { status: 'deposit_pending', phase: 'withdrawn', depositClaimAt: null, lockedAt: new Date(), lastError: `${r.code || ''} ${err}`.trim().slice(0, 300) }, $inc: { attempts: 1 } });
      if (!still) return { touched: false, status: 'busy', error: err };
      // El usuario queda con el candado puesto (no opera en ninguna de las dos hasta que entre).
      // #226: por `_lockUser` (regla 2: la escritura de arriba matcheó; y nunca a uno que una vuelta anterior ya dejó `partner`).
      await _lockUser(userId);
      if (r.code === 'insufficient_funds') {
        // El agente de la plataforma nueva se quedó sin fichas: se frenan las mudanzas nuevas.
        const cfg = await getMigrationConfig({ fresh: true });
        const tm = m.team || DEFAULT_TEAM;
        if (!cfg.pausedTeams[tm]) {
          await saveMigrationConfig({ pausedTeams: Object.assign({}, cfg.pausedTeams, { [tm]: 'Sin fichas suficientes en jugaygana.io' }) }, 'sistema');
          await _alert(`⛔ MUDANZA del equipo ${teamName(tm)} PAUSADA: ese equipo no tiene fichas en jugaygana.io. A @${m.username} se le retiraron ${_money(amount)} de la plataforma vieja y todavía no se le pudieron cargar en la nueva. Cargale fichas al equipo: la carga pendiente entra sola; después reanudá el equipo desde el panel → Mudanza. Los demás equipos siguen.`);
        }
      } else if (prev !== 'deposit_pending') {
        await _alert(`⏳ Mudanza de @${m.username}: se retiraron ${_money(amount)} de la plataforma vieja y la carga en jugaygana.io todavía no entró (${err}). Se reintenta sola con la misma referencia.`);
      }
      return { touched: false, status: 'deposit_pending', error: err };
    }
    newTransferId = (r.data && (r.data.transfer_id || r.data.reference)) || null;
  }
  const now = new Date();
  await User.updateOne({ id: userId }, { $set: { platform: 'partner', platformMigratedAt: now, platformMigrating: false, platformMigratingAt: null, partnerTeam: m.team || DEFAULT_TEAM } });
  _forgetTeam(m.username);
  await _mig(userId, {
    status: 'done', phase: 'done', reason: null, lastError: null, newTransferId, finishedAt: now, depositClaimAt: null, attempts: 0, reviewAutoUntil: null,
    oldRecheckAt: new Date(now.getTime() + RECHECK_DELAYS_MS[0]), oldRecheckCount: 0
  });
  logger.info(`[platform] MUDADO ${m.username} → jugaygana.io | saldo trasladado ${_money(amount)} ref=${reference}`);
  // #198: cerrar la cuenta vieja en segundo plano (no demora el botón del casino ni la carga).
  setImmediate(() => { lockOldAccount(userId).catch((e) => logger.warn(`[platform] cierre de la cuenta vieja de ${m.username}: ${e.message}`)); });
  return { touched: true, status: 'done', amount };
}

// ------------------------------------------------------------
// #198 Cierre de la cuenta vieja (clave al azar en JUGAYGANA)
// ------------------------------------------------------------
const OLD_LOCK_ALERT_AFTER = 6;              // intentos fallidos antes de avisar por Telegram (una vez)
const OLD_LOCK_MAX_ATTEMPTS = 30;            // después de esto deja de intentar solo (queda el botón del panel)
function _oldLockBackoffMs(n) { return Math.min(6 * 60 * 60 * 1000, 2 * 60 * 1000 * Math.pow(2, Math.max(0, n - 1))); }
function _randomOldPassword() {
  // Solo letras y números (no sabemos qué caracteres acepta JUGAYGANA), 20 de largo, con al menos uno de cada.
  const L = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', D = '23456789', A = L + D;
  let p = L[crypto.randomInt(L.length)] + D[crypto.randomInt(D.length)];
  while (p.length < 20) p += A[crypto.randomInt(A.length)];
  return p.split('').sort(() => crypto.randomInt(3) - 1).join('');
}
/**
 * Le pone a la cuenta VIEJA (JUGAYGANA) de un usuario ya mudado una clave al azar que no se guarda.
 * Idempotente a efectos prácticos (cambiarla de nuevo es inocuo). `force` = desde el panel: ignora
 * el interruptor y el tope de intentos.
 * @returns {{ok:true, already?:true} | {ok:false, error, skipped?:true}}
 */
async function lockOldAccount(userId, { force = false, by = null } = {}) {
  const cfg = await getMigrationConfig();
  if (!force && !cfg.lockOldAccount) return { ok: false, skipped: true, error: 'El cierre de la cuenta vieja está apagado.' };
  const m = await PlatformMigration.findOne({ userId }).lean();
  if (!m || m.status !== 'done') return { ok: false, skipped: true, error: 'La mudanza de ese usuario no está terminada.' };
  if (m.oldLocked && !force) return { ok: true, already: true };
  if (!force && (m.oldLockAttempts || 0) >= OLD_LOCK_MAX_ATTEMPTS) return { ok: false, skipped: true, error: 'Demasiados intentos fallidos: usá el botón del panel.' };
  // Claim: un solo proceso por usuario a la vez (multi-instancia) — corre el próximo intento 3 min.
  const now = new Date();
  const claim = await PlatformMigration.findOneAndUpdate(
    force ? { userId } : { userId, oldLocked: { $ne: true }, $or: [{ oldLockNextAt: null }, { oldLockNextAt: { $lte: now } }] },
    { $set: { oldLockNextAt: new Date(now.getTime() + 3 * 60 * 1000) } });
  if (!claim) return { ok: false, skipped: true, error: 'Otro proceso lo está cerrando.' };
  let r;
  try {
    r = await jugayganaService.changeUserPasswordAsAdmin(m.username, _randomOldPassword()); // directo a la VIEJA (plat.* ya rutea a la nueva)
  } catch (e) { r = { success: false, error: e.message }; }
  if (r && r.success) {
    await PlatformMigration.updateOne({ userId }, { $set: { oldLocked: true, oldLockedAt: new Date(), oldLockNextAt: null, oldLockError: null } });
    logger.info(`[platform] cuenta VIEJA de ${m.username} cerrada (clave al azar en JUGAYGANA)${by ? ' por ' + by : ''}`);
    return { ok: true };
  }
  const err = jugaygana.errToString(r && r.error).slice(0, 300) || 'error desconocido';
  const n = (m.oldLockAttempts || 0) + 1;
  await PlatformMigration.updateOne({ userId }, { $set: { oldLockError: err, oldLockAttempts: n, oldLockNextAt: new Date(Date.now() + _oldLockBackoffMs(n)) } });
  logger.warn(`[platform] no se pudo cerrar la cuenta vieja de ${m.username} (intento ${n}): ${err}`);
  if (n === OLD_LOCK_ALERT_AFTER) await _alert(`🔐 No se pudo cerrar la cuenta VIEJA de @${m.username} en JUGAYGANA después de ${n} intentos (${err}). Ya está mudado y con su saldo en jugaygana.io; solo falta cambiarle la clave en la vieja. Se sigue reintentando; también hay un botón en el panel → Mudanza.`);
  return { ok: false, error: err };
}

/**
 * Muda a UN usuario. Devuelve `{ touched, status, ... }`; `touched:true` = ahora opera en la nueva.
 * opts: { trigger, force (admin: saltea modo/lista/pausa/tope y los "held"), by }
 */
async function migrateUser(userId, opts = {}) {
  const force = opts.force === true;
  const cfg = await getMigrationConfig();
  // Atajo barato: con la mudanza apagada y sin force, ni se toca la base.
  if (!force && (cfg.mode === 'off' || cfg.paused || !partnerEnabled())) return { touched: false, status: 'skip' };
  // #201: plataforma fallando → no se arranca nada nuevo (las que ya movieron plata siguen por el tick).
  if (!force && _breakerOpen()) return { touched: false, status: 'skip', reason: 'api_down' };
  // #201: sin la tabla de equipos cargada NO se decide equipo (un "ato…" caería en la key general y quedaría
  // fijado al equipo equivocado). Se intenta cargar; si no se puede, no se muda ahora.
  if (!_teamsLoaded && _hooks.loadTeams) { try { await _hooks.loadTeams(); } catch (_) {} }
  if (!_teamsLoaded && _hooks.loadTeams) return { touched: false, status: 'skip', reason: 'teams_not_loaded' };

  let user = await User.findOne({ id: userId }).select(ROUTE_FIELDS + ' isBlocked').lean();
  const why = _eligible(cfg, user, force);
  if (why === 'already') return { touched: true, status: 'done' };
  if (why) return { touched: false, status: 'skip', reason: why };

  const prev = await PlatformMigration.findOne({ userId }).lean();
  if (prev) {
    const age = Date.now() - new Date(prev.updatedAt || 0).getTime();
    if (prev.status === 'done') return { touched: true, status: 'done' };
    if (prev.status === 'review') return { touched: false, status: 'review' };
    if (prev.status === 'deposit_pending') return _finishDeposit(userId);
    // #226 (regla 5): `failed` / `held` con fase de tránsito = plata retirada (o a medias) sin cargar. NUNCA se arranca de cero.
    if ((prev.status === 'failed' || prev.status === 'held') && TRANSIT_PHASES.includes(prev.phase)) return _healInTransit(prev);
    // #226 (H2): fase `check` pero con un retiro ya anotado (libro reseteado por la carrera del motor anterior) ⇒ a una persona.
    if (_isResetAfterWithdraw(prev)) { const hr = await _healResetBook(prev); if (hr) return hr; }
    if (prev.status === 'held' && !force) {
      const nameRetry = prev.reason === 'invalid_username' && PARTNER_USERNAME_TRY_RE.test(String(user.username || '')); // #254
      const autoRetry = nameRetry || prev.reason === 'not_in_new' || prev.reason === 'cap' || prev.reason === 'team_no_key';
      if (!autoRetry || age < (nameRetry ? NAME_REJECT_MS : HELD_RETRY_MS)) return { touched: false, status: 'held', reason: prev.reason };
    }
    // #226 (N1-i): con MEMORIA pendiente no se espera el backoff largo — cada minuto que el usuario sigue operando en la vieja es
    // plata que puede quedar tapando un retiro que aterriza tarde. Solo la espera corta `_wdFailWaitMs` (el cortacorriente de
    // arriba y `_failSoft` siguen valiendo: con la plataforma caída no se arranca nada).
    const hasMem = Number(prev.wdFailAmount) >= MIN_MOVE_ARS;
    if (hasMem) _memNote();
    if (prev.status === 'failed' && !force && age < (hasMem ? _wdFailWaitMs(prev.attempts) : _failedWaitMs(prev.attempts))) return { touched: false, status: 'failed' };
    if (prev.status === 'running') {
      // #226 (regla 4): el latido es `lockedAt`; un libro viejo sin `lockedAt` usa su última escritura. Con latido fresco hay un
      // proceso VIVO llevándola → `busy`. Vencido: se RECLAMA (condicional al latido leído: uno solo gana) y recién ahí se recupera.
      const beat = new Date(prev.lockedAt || prev.updatedAt || prev.startedAt || 0).getTime();
      if ((Date.now() - beat) < LOCK_STALE_MS) return { touched: false, status: 'busy' };
      const mine = await PlatformMigration.findOneAndUpdate({ userId, status: 'running', lockedAt: prev.lockedAt || null }, { $set: { lockedAt: new Date() } });
      if (!mine) return { touched: false, status: 'busy' };
      return _recoverStale(prev);
    }
  }

  // #226 (regla 4): el libro NACE con latido y con su estado explícito (nunca hay un `running` sin `lockedAt`).
  const bookNew = () => ({ id: uuidv4(), userId, username: user.username, startedAt: new Date(), status: 'running', phase: 'check', lockedAt: new Date() });

  const oddName = !isValidPartnerUsername(user.username); // #254: fuera de la regla del manual
  if (oddName && !PARTNER_USERNAME_TRY_RE.test(String(user.username || ''))) {
    await PlatformMigration.updateOne({ userId }, { $setOnInsert: bookNew() }, { upsert: true });
    return _hold(user, 'invalid_username', 'El username no se puede usar en jugaygana.io (3 a 30 caracteres, solo letras, números, punto, guion y guion bajo)', null);
  }

  // Equipo (API key) con el que se crea / opera este usuario en la nueva.
  const team = teamOfUserDoc(user);
  if (team !== DEFAULT_TEAM && !(getTeam(team) && getTeam(team).key)) {
    await PlatformMigration.updateOne({ userId }, { $setOnInsert: bookNew() }, { upsert: true });
    await PlatformMigration.updateOne({ userId, phase: 'check' }, { $set: { team } }).catch(() => {});
    return _hold(user, 'team_no_key', `El equipo ${teamName(team)} no tiene API key cargada`,
      `🔑 Mudanza de @${user.username} FRENADA: es del equipo ${teamName(team)} y ese equipo no tiene API key cargada. Cargala en el panel → Mudanza.`);
  }

  // 1) Candado atómico: una sola instancia muda a este usuario.
  const staleBefore = new Date(Date.now() - LOCK_STALE_MS);
  const lockAt = new Date(); // ficha de ESTE candado: solo se suelta si sigue siendo el mismo (ver _unlockUser)
  const claimed = await User.findOneAndUpdate(
    { id: userId, platform: { $ne: 'partner' }, $or: [{ platformMigrating: { $ne: true } }, { platformMigratingAt: { $lt: staleBefore } }] },
    { $set: { platformMigrating: true, platformMigratingAt: lockAt } },
    { new: true }
  ).select(ROUTE_FIELDS).lean();
  if (!claimed) return { touched: false, status: 'busy' };
  user = claimed;
  const ctx = { own: true, lockAt };
  // Hasta dónde llegó ESTE proceso (no lo que diga el libro: otro pudo tocarlo). Decide qué hace el `catch`.
  //   'check' = no movió plata · 'withdrawing' = mandó el retiro y no sabe el resultado · 'withdrawn' = retiro confirmado
  let stage = 'check';

  try {
    await PlatformMigration.updateOne({ userId }, { $setOnInsert: bookNew() }, { upsert: true });
    // #226: el arranque es CONDICIONAL a un libro quieto (fase `check`). Si entre la lectura de `prev` y el candado otro
    // proceso lo dejó con plata en tránsito, acá no se pisa nada: `busy`, y el candado queda puesto (es lo correcto con plata en tránsito).
    const started = await _migIf(userId, { status: { $in: ['running', 'failed', 'held'] }, phase: 'check' },
      { status: 'running', phase: 'check', reason: null, trigger: opts.trigger || null, by: opts.by || null, username: user.username, team });
    if (!started) {
      logger.warn(`[platform] ${user.username}: la mudanza ya está en curso con plata en tránsito — no se arranca de nuevo`);
      return { touched: false, status: 'busy' };
    }
    // Datos del libro tal como quedó al arrancar (lectura fresca, no la de `prev`).
    const round = Number(started.round) || 1;
    const wfAmount = Number(started.wdFailAmount) || 0, wfBalance = Number(started.wdFailBalance) || 0;

    // 2) ¿Existe en la plataforma nueva?
    const lk = await girox.lookupPlayer(user.username);
    if (lk.state === 'error' && oddName && [400, 422].includes(Number(lk.httpStatus))) { // #254: la plataforma no acepta ni buscar ese nombre
      _apiOk();
      const det = `jugaygana.io no acepta ese nombre (al buscarlo): ${girox.errToString(lk.error)}`.slice(0, 300);
      return await _hold(user, 'invalid_username', det, null, ctx);
    }
    if (lk.state === 'error') { _apiFail('jugaygana.io'); return await _failSoft(user, `jugaygana.io no respondió al buscar al jugador: ${girox.errToString(lk.error)}`, null, ctx); }
    _apiOk();
    let newBalance = 0;
    if (lk.state === 'not_found') {
      if (!cfg.createMissing && !force) {
        return await _hold(user, 'not_in_new', 'Todavía no existe en jugaygana.io (¿falta copiarlo?)', null, ctx);
      }
      // Se crea en SU equipo (la key la elige keyResolver por el inicio del username), con una
      // clave provisoria: la real se replica en su próximo inicio de sesión y entra por el botón.
      const pass = 'M' + uuidv4().replace(/-/g, '').slice(0, 14);
      const cr = await girox.createPlatformUser({ username: user.username, password: pass, loose: oddName });
      if (!cr.success) {
        // #254: nombre fuera de la regla del manual y la plataforma contestó un rechazo de validación: queda frenado con SU
        // respuesta (un 422 que nombra al username puede ser "formato no válido" o "ya existe": se muestra tal cual).
        if (oddName && (cr.code === 'invalid_username' || [400, 422].includes(Number(cr.httpStatus)))) {
          const det = `jugaygana.io rechazó crear ese nombre: ${girox.errToString(cr.error)}`.slice(0, 300);
          return await _hold(user, 'invalid_username', det,
            `🔤 Mudanza de @${user.username} FRENADA: jugaygana.io no dejó crear ese nombre (${girox.errToString(cr.error)}). No se movió nada. Si el nombre ya existe ahí en otro equipo, movelo desde el panel de la plataforma.`.slice(0, 600), ctx);
        }
        if (cr.alreadyExists) {
          return await _hold(user, 'foreign', `El nombre ya existe en jugaygana.io fuera del equipo ${teamName(team)}: esa key no lo ve`,
            `🧭 Mudanza de @${user.username} FRENADA: ese nombre ya existe en jugaygana.io pero fuera del equipo ${teamName(team)} (esa key no lo ve). Revisá a qué equipo pertenece o movelo desde el panel de la plataforma.`, ctx);
        }
        return await _failSoft(user, `No se pudo crear en jugaygana.io: ${girox.errToString(cr.error)}`, null, ctx);
      }
      // #254 (auditoría H1): la creación manda el nombre en el cuerpo y TODO lo demás (carga, sesión, clave) en la dirección.
      // Antes de retirar un peso de la vieja se comprueba que la plataforma devuelve a ESE jugador con ESE nombre.
      if (oddName) {
        const lk2 = await girox.lookupPlayer(user.username);
        const got = lk2.state === 'found' ? String((lk2.player && lk2.player.username) || user.username) : null;
        if (lk2.state === 'error' && ![400, 422].includes(Number(lk2.httpStatus))) { _apiFail('jugaygana.io'); return await _failSoft(user, `jugaygana.io no respondió al comprobar al jugador recién creado: ${girox.errToString(lk2.error)}`, null, ctx); }
        if (got === null || got.toLowerCase() !== String(user.username).toLowerCase()) {
          return await _hold(user, 'invalid_username', `jugaygana.io lo creó pero no lo devuelve con ese nombre (${got === null ? 'no lo encuentra' : 'lo guardó como ' + got})`.slice(0, 300),
            `🔤 Mudanza de @${user.username} FRENADA: jugaygana.io lo creó pero no lo devuelve con ese nombre (${got === null ? 'no lo encuentra' : 'lo guardó como ' + got}). No se movió nada. Revisalo en el panel de la plataforma.`, ctx);
        }
      }
    } else {
      newBalance = Number(lk.player.balance) || 0;
      if (newBalance >= MIN_MOVE_ARS && !force) {
        await _migIf(userId, { status: 'running', phase: 'check' }, { newBalanceBefore: newBalance });
        return await _hold(user, 'new_has_balance', `Ya tiene ${_money(newBalance)} en jugaygana.io`,
          `⚠️ Mudanza de @${user.username} FRENADA: ya tiene ${_money(newBalance)} en jugaygana.io antes de mudarse (¿la copia vino con saldo?). No se movió nada. Revisalo en el panel → Mudanza.`, ctx);
      }
    }
    await _migIf(userId, { status: 'running', phase: 'check' }, { newBalanceBefore: newBalance });
    // El jugador existe en la nueva bajo ESTE equipo: queda fijo (aunque después cambie la tabla de inicios).
    if (user.partnerTeam !== team) { await User.updateOne({ id: userId }, { $set: { partnerTeam: team } }); _forgetTeam(user.username); }

    // 3) Saldo en la vieja.
    let bal = await jugayganaMovements.getUserBalanceWithRetry(user.username);
    // #258 (owner 2026-12-18: "si no existen en el viejo, que muden a la nueva directo"): hay usuarios de la app que nunca se
    // crearon en la vieja (altas del panel sin sincronizar). Si la vieja CONFIRMA que no existe (`_oldConfirmsAbsent`), nunca
    // tuvo vida ahí según la app (`_oldLifeEvidence`) y no hay memoria de un retiro dudoso, se muda con $0: no hay plata
    // que mover ni cuenta que cerrar. Cualquier otro caso sigue como siempre (falla blanda y reintento).
    let oldAbsent = false;
    if ((!bal || !bal.success) && !(bal && bal.transient) && !(wfAmount >= MIN_MOVE_ARS) && !(await _oldLifeEvidence(user, started)) && await _oldConfirmsAbsent(user.username)) {
      oldAbsent = true; bal = { success: true, balance: 0 };
      logger.info(`[platform] ${user.username}: la JUGAYGANA vieja confirma que no existe ahí — se muda sin mover plata`);
    }
    if (!bal || !bal.success) { _apiFail('JUGAYGANA'); return await _failSoft(user, `JUGAYGANA no respondió al leer el saldo: ${jugaygana.errToString(bal && bal.error)}`, null, ctx); }
    const oldBalance = Number(bal.balance) || 0;
    const amount = _floor2(oldBalance);
    const reference = `vip-mig-${userId}-r${round}`;
    // #201: el intento anterior terminó con la vieja "rechazando" el retiro. Si ahora el saldo bajó justo ese
    // monto, ese retiro en realidad SE HIZO: no se muda "lo que queda" (se perdería lo retirado) → revisión.
    if (wfAmount >= MIN_MOVE_ARS) {
      if (oldBalance <= wfBalance - wfAmount + 1) {
        const t = await _migIf(userId, { status: 'running', phase: 'check' },
          { phase: 'withdrawing', oldBalance: wfBalance, amount: wfAmount, reference, wdFailBalance: 0, wdFailAmount: 0 });
        if (!t) return await _lostTurn(user, lockAt);
        stage = 'withdrawing';
        return await _toReview(userId, `El retiro anterior de ${_money(wfAmount)} figuraba NO hecho pero el saldo de la vieja bajó de ${_money(wfBalance)} a ${_money(oldBalance)}. ${WDFAIL_WARN}`);
      }
      // #226 (regla 4): la memoria NO se borra acá (antes sí: un freno por tope o un turno perdido después de este punto la
      // perdía y un retiro que aterrizaba tarde ya no se detectaba). Se borra recién al pasar a `withdrawing` (retiro nuevo).
    }
    // #226 (N1-iii): hay memoria y el saldo es MENOR al esperado sin llegar a "bajó justo ese monto" (p. ej. el retiro aterrizó
    // y además ganó en el casino, o simplemente jugó y perdió): no se puede saber solo. La mudanza sigue, pero la memoria no se
    // borra en silencio: queda la MARCA en el libro (`wdGap*`), sale en `migrationSuspects` / el contador de atención y se avisa.
    const gapSet = (wfAmount >= MIN_MOVE_ARS && oldBalance < wfBalance - 1)
      ? { wdGapOpen: true, wdGapAt: new Date(), wdGapBalance: oldBalance, wdGapExpected: wfBalance, wdGapAmount: wfAmount, wdGapAckBy: null, wdGapAckAt: null } : null;
    const gapAlert = async () => {
      if (!gapSet) return;
      await _alert(`🔎 Mudanza de @${user.username} PARA MIRAR: un retiro anterior de ${_money(wfAmount)} en JUGAYGANA figuraba NO hecho; se esperaba un saldo de ${_money(wfBalance)} y se encontraron ${_money(oldBalance)} (${_money(wfBalance - oldBalance)} menos). La mudanza sigue con lo que hay. Si jugó y perdió es normal; si en el historial de JUGAYGANA ese retiro de ${_money(wfAmount)} figura HECHO, esa plata no se trasladó: cargásela a mano en jugaygana.io. Panel → Mudanza.`);
    };
    if (amount > cfg.capARS && !force) {
      await _migIf(userId, { status: 'running', phase: 'check' }, { oldBalance });
      return await _hold(user, 'cap', `Saldo ${_money(amount)} mayor al tope ${_money(cfg.capARS)}`,
        `🔐 Mudanza de @${user.username} espera tu aprobación: tiene ${_money(amount)} (tope ${_money(cfg.capARS)}). Aprobala en el panel → Mudanza.`, ctx);
    }

    // 4) Retirar TODO de la vieja (si hay algo que mover).
    if (amount >= MIN_MOVE_ARS) {
      // El estado 'withdrawing' se persiste ANTES de llamar: si el proceso muere acá, la
      // mudanza queda para revisión humana (nunca se reintenta sola un retiro dudoso).
      // #226 (regla 1): la transición es CONDICIONAL a `running` + `check`. Si no matchea, otro proceso cambió el estado
      // (p. ej. la dio por colgada y soltó el candado): NO se retira. El candado no se toca: lo maneja quien cambió el estado.
      const t = await _migIf(userId, { status: 'running', phase: 'check' }, Object.assign({ phase: 'withdrawing', oldBalance, amount, reference, wdFailBalance: 0, wdFailAmount: 0 }, gapSet || {}));
      if (!t) {
        logger.warn(`[platform] ${user.username}: otro proceso cambió el estado de la mudanza antes del retiro — no se retira nada`);
        return await _lostTurn(user, lockAt);
      }
      stage = 'withdrawing';
      await gapAlert();
      // #226: `strictUnclear` (solo el motor): una respuesta sin formato reconocible se verifica por saldo en vez de tomarse como
      // rechazo limpio, y tras un timeout se exigen más lecturas estables. El resto de los retiros de la app no cambia.
      const w = await jugaygana.withdrawFromUser(user.username, amount, 'Traslado de saldo a jugaygana.io', user.jugayganaUserId || null, { strictUnclear: true });
      if (!w || !w.success) {
        if (w && w.ambiguous) return await _ownerWithdrawDoubt(user, { oldBalance, amount, reference }, jugaygana.errToString(w.error));
        // Solo el dueño del retiro sabe que la vieja lo RECHAZÓ: condicional a `running` + `withdrawing`.
        _memNote(); // #226: se va a escribir una memoria
        return await _failSoft(user, `JUGAYGANA rechazó el retiro: ${jugaygana.errToString(w && w.error)}`, { wdFailBalance: oldBalance, wdFailAmount: amount }, { lockAt, fromPhase: 'withdrawing' });
      }
      stage = 'withdrawn';
      // #226 (regla 3): retiro CONFIRMADO ⇒ la plata está en tránsito y eso manda: `running` + `withdrawn` y candado re-puesto.
      const okW = await _ownerWithdrawn(user, { oldBalance, amount, reference }, String((w.data && (w.data.transfer_id || w.data.transferId)) || '') || null);
      if (!okW) return { touched: false, status: 'busy' };
    } else {
      const t = await _migIf(userId, { status: 'running', phase: 'check' }, Object.assign({ phase: 'withdrawn', oldBalance, amount: 0, reference, withdrawnAt: new Date(), wdFailBalance: 0, wdFailAmount: 0 }, gapSet || {},
        oldAbsent ? { oldAbsent: true, oldLocked: true, oldLockedAt: new Date(), oldLockError: 'No existía en la JUGAYGANA vieja' } : {}));
      if (!t) return await _lostTurn(user, lockAt);
      stage = 'withdrawn';
      await gapAlert();
    }

    // 5) y 6) Cargar en la nueva y marcar al usuario.
    return await _finishDeposit(userId);
  } catch (e) {
    logger.error(`[platform] migrateUser(${user && user.username}) excepción: ${e.message}`);
    // #201 / #226: qué hacer depende de hasta dónde llegó ESTE proceso (`stage`), y siempre con escritura condicional.
    try {
      if (stage === 'check') {
        // No movió plata. Solo si el libro sigue en `running` + `check` pasa a fallida y se suelta SU candado.
        const f = await _migIf(userId, { status: 'running', phase: 'check' }, { status: 'failed', phase: 'check', lastError: String(e.message || '').slice(0, 300) });
        if (f) { await _unlockUser(userId, lockAt); return { touched: false, status: 'failed', error: e.message }; }
        return Object.assign(await _lostTurn(user, lockAt), { error: e.message });
      }
      if (stage === 'withdrawing') {
        // La excepción saltó con el retiro en vuelo: no se sabe si salió → revisión con candado.
        const r = await _toReview(userId, e.message);
        return Object.assign(r, { error: e.message });
      }
      // Retiro confirmado: carga pendiente CON candado; la termina el tick con la misma reference.
      const dp = await _migIf(userId, { status: 'running', phase: { $in: TRANSIT_PHASES } }, { status: 'deposit_pending', phase: 'withdrawn', lastError: String(e.message || '').slice(0, 300) });
      if (dp) { await _lockUser(userId); return { touched: false, status: 'deposit_pending', error: e.message }; }
      // #226 (A1, regla 2): no matcheó ⇒ el libro ya no está `running` en tránsito. El caso real: la carga entró, el usuario quedó
      // `partner` y la escritura final `done` SÍ se aplicó pero su respuesta se perdió (la excepción es esa). Poner el candado acá
      // dejaba a un usuario ya mudado trabado para siempre. Se relee: candado solo si el libro releído tiene plata en tránsito.
      return Object.assign(await _lockIfTransit(userId), { error: e.message });
    } catch (e2) {
      logger.error(`[platform] no se pudo recuperar la mudanza de ${user && user.username}: ${e2.message} — queda con candado, la retoma el tick`);
      return { touched: false, status: 'busy', error: e.message };
    }
  }
}

/**
 * #226: a ESTE proceso le cambiaron el libro mientras estaba en fase `check` (no movió plata). No escribe el libro. El candado
 * del usuario lo maneja quien cambió el estado; solo si el libro quedó QUIETO (`failed` / `held` en `check`) y el candado sigue
 * siendo el de este proceso (ficha `lockAt`) se suelta, para no dejar al usuario trabado sin plata en tránsito.
 */
async function _lostTurn(user, lockAt) {
  try {
    const cur = await PlatformMigration.findOne({ userId: user.id }).select('status phase').lean();
    // #226 (A3): también si NO hay libro (el alta falló): sin libro no hubo retiro posible (el retiro exige una transición
    // condicional sobre el libro), así que el candado propio no protege nada.
    if (!cur || ((cur.status === 'failed' || cur.status === 'held') && cur.phase === 'check')) await _unlockUser(user.id, lockAt);
  } catch (_) {}
  return { touched: false, status: 'busy' };
}

// #226: estados del libro sobre los que el DUEÑO de un retiro puede anotar su resultado: el suyo (`running` + `withdrawing`),
// o —si lo dieron por colgado mientras retiraba (más de 10 min sin latido)— una revisión o un libro quieto. Sobre un libro
// con OTRA plata en tránsito o ya terminado no se pisa nada: se avisa a una persona con el monto exacto.
function _ownerCond() {
  return { $or: [{ status: 'running', phase: 'withdrawing' }, { status: 'review' }, { status: { $in: ['running', 'failed', 'held'] }, phase: 'check' }] };
}
/** Retiro CONFIRMADO en la vieja. true = anotado (`running` + `withdrawn`, candado re-puesto): seguir con la carga. */
async function _ownerWithdrawn(user, wd, oldTransferId) {
  const set = { status: 'running', phase: 'withdrawn', oldBalance: wd.oldBalance, amount: wd.amount, reference: wd.reference, withdrawnAt: new Date(), oldTransferId, reason: null, reviewAutoUntil: null };
  let m = null, err = null;
  for (let i = 0; i < 3 && !m; i++) { // la plata ya salió: una falla de la base al anotarlo se reintenta
    try { m = await _migIf(user.id, _ownerCond(), set); err = null; if (!m) break; } catch (e) { err = e; await _sleep(300 * (i + 1)); }
  }
  if (err) throw err; // sigue en `running` + `withdrawing` → el `catch` de migrateUser (stage 'withdrawn') la deja pendiente / el tick la manda a revisión
  if (m) { await _lockUser(user.id); return true; }
  await _lockIfTransit(user.id); // #226 (regla 2): la escritura NO matcheó ⇒ candado solo si el libro releído tiene plata en tránsito (no si ya está `done`)
  logger.error(`[platform] ${user.username}: retiro de ${wd.amount} CONFIRMADO en la vieja pero el libro ya tiene otro movimiento en curso (ref ${wd.reference})`);
  await _alert(`🛑 MUDANZA de @${user.username}: se CONFIRMÓ un retiro de ${_money(wd.amount)} en la plataforma vieja, pero su mudanza ya había sido tomada por otro proceso y no se pudo anotar. Esa plata NO se cargó sola en jugaygana.io: revisá su mudanza en el panel → Mudanza y, si no figura cargada, cargale ${_money(wd.amount)} a mano.`);
  await _note(user.id, user.username, `🛑 Mudanza: retiro de ${_money(wd.amount)} confirmado en la plataforma vieja sin anotar en el libro (otro proceso había tomado la mudanza). Verificar y cargar a mano en jugaygana.io si falta.`);
  return false;
}
/** Retiro DUDOSO en la vieja (no se sabe si salió): revisión con candado, con los datos del retiro para verificar por saldo. */
async function _ownerWithdrawDoubt(user, wd, detail) {
  const r = await _toReview(user.id, detail, _ownerCond());
  if (r.status === 'review') {
    await PlatformMigration.updateOne({ userId: user.id, status: 'review' }, { $set: { oldBalance: wd.oldBalance, amount: wd.amount, reference: wd.reference } }).catch(() => {});
    return r;
  }
  await _lockIfTransit(user.id); // #226 (regla 2): ídem `_ownerWithdrawn`
  logger.error(`[platform] ${user.username}: retiro DUDOSO de ${wd.amount} en la vieja y el libro ya tiene otro movimiento en curso (ref ${wd.reference})`);
  await _alert(`🛑 MUDANZA de @${user.username}: JUGAYGANA no confirmó un retiro de ${_money(wd.amount)} y su mudanza ya había sido tomada por otro proceso. Mirá en JUGAYGANA si ese retiro se hizo y compará con lo cargado en jugaygana.io (panel → Mudanza).`);
  return { touched: false, status: 'busy' };
}

/**
 * Una mudanza "running" sin dueño (proceso muerto): decidir según la fase.
 * #226: quien llama ya la RECLAMÓ (latido vencido + escritura condicional). Acá se RELEE el libro (la copia `m` puede ser
 * vieja) y cada salida es una escritura condicional a la fase recién leída; si no matchea se relee una vez más y, si no, `busy`.
 * Nunca escribe `failed` sobre `withdrawing` / `withdrawn` / `depositing`.
 */
async function _recoverStale(m, detail) {
  for (let i = 0; i < 2; i++) {
    const cur = await PlatformMigration.findOne({ userId: m.userId }).lean();
    if (!cur) return { touched: false, status: 'none' };
    if (cur.status !== 'running') return { touched: cur.status === 'done', status: cur.status };
    if (cur.phase === 'withdrawn' || cur.phase === 'depositing') {
      const c = await _migIf(m.userId, { status: 'running', phase: cur.phase }, { status: 'deposit_pending', phase: 'withdrawn', lastError: detail || 'se retomó una mudanza interrumpida' });
      if (!c) continue;
      await _lockUser(m.userId);
      return _finishDeposit(m.userId);
    }
    if (cur.phase === 'withdrawing') {
      const r = await _toReview(m.userId, detail || 'el proceso se interrumpió mientras retiraba en JUGAYGANA');
      if (r.status === 'busy') continue;
      return r;
    }
    const lk = await _readLock(m.userId); // #226 (A4): la ficha del candado del proceso colgado, leída ANTES de escribir
    const f = await _migIf(m.userId, { status: 'running', phase: 'check' }, { status: 'failed', phase: 'check', lastError: detail || 'mudanza interrumpida antes de mover plata' });
    if (f) { await _unlockUserAs(m.userId, lk); return { touched: false, status: 'failed' }; }
  }
  return { touched: false, status: 'busy' };
}

/** Disparo "abrió la app": en segundo plano, con throttle por usuario. Nunca tira. */
function migrateInBackground(userId, trigger = 'app_open') {
  try {
    if (!userId) return;
    const last = _appOpenSeen.get(userId) || 0;
    if (Date.now() - last < APP_OPEN_THROTTLE_MS) return;
    if (_bgRunning >= BG_MAX_CONCURRENT) return; // cupo lleno: se muda en su próxima apertura / carga / toque del casino
    _appOpenSeen.set(userId, Date.now());
    if (_appOpenSeen.size > 50000) _appOpenSeen.clear();
    _bgRunning++;
    migrateUser(userId, { trigger })
      .catch((e) => logger.warn(`[platform] mudanza en segundo plano de ${userId} falló: ${e.message}`))
      .finally(() => { _bgRunning = Math.max(0, _bgRunning - 1); });
  } catch (_) {}
}

/** ¿A este usuario le toca mudarse ahora según la config? (para que la PWA sepa si el botón del casino tiene que esperar). */
async function wouldMigrate(user) {
  try { return _eligible(await getMigrationConfig(), user, false) === null; } catch (_) { return false; }
}
const _sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// #258: ¿la JUGAYGANA vieja CONFIRMA que este jugador no existe ahí? Dos consultas separadas, las dos con respuesta explícita de
// la plataforma ("no users found" / lista real sin él). Cualquier duda (error, sin sesión, HTML, formato raro, página llena) ⇒ false.
async function _oldConfirmsAbsent(username) {
  if (typeof jugaygana.lookupUserOrError !== 'function') return false;
  for (let i = 0; i < 2; i++) {
    if (i) await _sleep(1500);
    let lk = null;
    try { lk = await jugaygana.lookupUserOrError(username); } catch (_) { return false; }
    if (!lk || lk.status !== 'not_found' || lk.explicit !== true) return false;
  }
  return true;
}
// #258 (auditoría M3): ¿hay rastro LOCAL de que este usuario tuvo vida en la vieja? (`jugayganaUserId` solo lo guardan las altas:
// un jugador que la vieja creó en su primera carga no lo tiene). Rastro = un libro con saldo viejo anotado, o una carga / retiro
// registrado. Con rastro no se lo da por inexistente aunque la vieja diga "no users found" (sesión de otro agente, usuario oculto).
// Si no se puede mirar, se asume que SÍ hay rastro.
async function _oldLifeEvidence(user, book) {
  if (user.jugayganaUserId) return true;
  if (book && (Number(book.oldBalance) > 0 || Number(book.amount) > 0 || Number(book.wdFailAmount) > 0)) return true;
  try {
    const Transaction = require('../models/Transaction');
    const t = await Transaction.findOne({ type: { $in: ['deposit', 'withdrawal'] }, $or: [{ userId: user.id }, { username: user.username }] }).select('_id').lean();
    return !!t;
  } catch (_) { return true; }
}
/**
 * Botón del casino: muda al usuario si le toca y ESPERA a que termine (hasta ~20 s), para no
 * abrirle la plataforma vieja con el saldo ya retirado.
 * @returns {{partner:boolean, pending:boolean}}  pending = su cuenta todavía se está actualizando
 */
async function prepareCasino(userId) {
  try { await migrateUser(userId, { trigger: 'casino' }); } catch (e) { logger.warn(`[platform] mudanza al abrir el casino falló: ${e.message}`); }
  let u = null;
  try {
    for (let i = 0; i < 12; i++) {
      u = await User.findOne({ id: userId }).select(ROUTE_FIELDS).lean();
      if (!u || u.platform === 'partner' || u.platformMigrating !== true) break;
      await _sleep(1500);
    }
  } catch (e) {
    // #200: sin poder leer la base no se sabe en qué plataforma está → no se abre ninguna.
    logger.warn(`[platform] prepareCasino de ${userId}: ${e.message}`);
    return { partner: false, pending: false, error: true };
  }
  if (!u) return { partner: false, pending: false, error: true };
  return { partner: u.platform === 'partner', pending: u.platform !== 'partner' && u.platformMigrating === true };
}
/**
 * Login: muda al usuario si le toca y, ya mudado, replica su clave real en jugaygana.io
 * (el login es el único momento en que la tenemos en claro). En segundo plano, nunca tira.
 */
function migrateThenSyncPassword(userId, plainPassword) {
  (async () => {
    try {
      if (_bgRunning < BG_MAX_CONCURRENT) {
        _bgRunning++;
        try { await migrateUser(userId, { trigger: 'app_open' }); } finally { _bgRunning = Math.max(0, _bgRunning - 1); }
      }
      const u = await User.findOne({ id: userId }).select('id username platform partnerPasswordSynced').lean();
      if (u) await syncPartnerPasswordOnLogin(u, plainPassword);
    } catch (e) { logger.warn(`[platform] mudanza + clave en el login de ${userId}: ${e.message}`); }
  })();
}

/**
 * Un admin resuelve una mudanza en REVISIÓN diciendo qué pasó con el retiro en la vieja.
 *   withdrawn:true  → el retiro SÍ se hizo: se carga ese monto en la nueva y se muda.
 *   withdrawn:false → NO se hizo: vuelve a "failed" (se reintenta sola más tarde).
 */
async function resolveReview(userId, { withdrawn, by, confirmDropped } = {}) {
  const m = await PlatformMigration.findOne({ userId }).lean();
  if (!m || m.status !== 'review') return { ok: false, error: 'Esa mudanza no está en revisión.' };
  if (withdrawn === true) {
    // #226 (L2): revisión "RESOLVER A MANO" de un libro SIN monto: "sí se hizo" cargaría $0 y dejaría la pérdida escondida como resuelta.
    if (_isHealManual(m) && (Number(m.amount) || 0) < MIN_MOVE_ARS) return { ok: false, code: 'HEAL_NO_AMOUNT', error: 'Esta mudanza no tiene el monto anotado: "SÍ se hizo" no cargaría nada. Mirá el retiro en el historial de JUGAYGANA, respondé "NO se hizo", tocá "Mudar ahora" y cargale a mano ese monto en jugaygana.io.' };
    const claimed = await PlatformMigration.findOneAndUpdate({ userId, status: 'review' },
      { $set: { status: 'deposit_pending', phase: 'withdrawn', by: by || null, withdrawnAt: new Date(), lockedAt: new Date(), reviewAutoUntil: null } }, { new: true });
    if (!claimed) return { ok: false, error: 'Otro proceso ya la tomó.' };
    await User.updateOne({ id: userId, platform: { $ne: 'partner' } }, { $set: { platformMigrating: true, platformMigratingAt: new Date() } }); // #226: nunca a un `partner` (igual que `_lockUser`)
    const r = await _finishDeposit(userId);
    return { ok: true, result: r };
  }
  // #226: el candado solo se suelta si ESTA escritura sacó al libro de `review` (otro —el tick, otro admin— pudo resolverla
  // recién como "sí se hizo": ahí hay plata en tránsito y el candado tiene que quedar).
  // #226 (A2, regla 4): queda la MEMORIA del retiro dudoso. Una persona acaba de mirar y dice que hasta AHORA no se hizo; si
  // aterriza después, el saldo de la vieja baja ese monto desde el valor de ahora ⇒ el próximo intento lo ve y va a revisión en
  // vez de mudar "lo que queda". Por eso el saldo de referencia es el ACTUAL (si se guardara el de antes del retiro y el cliente
  // jugó o retiró mientras tanto, cada intento volvería a revisión para siempre). Si no se puede leer, queda el del libro (lado
  // seguro: a lo sumo vuelve a revisión una vez más).
  // Y si el saldo actual YA bajó ese monto (compatible con que el retiro SÍ se hizo —o aterrizó entre que la persona miró y
  // apretó—), el "no se hizo" NO se acepta a la primera: se devuelve `code:'BALANCE_DROPPED'` con los números y hay que
  // confirmarlo (`confirmDropped:true`) después de mirar el historial. Sin esto, ese retiro se perdía sin aviso.
  const wfAmount = Number(m.amount) || 0;
  let wfBalance = Number(m.oldBalance) || 0;
  if (wfAmount >= MIN_MOVE_ARS) {
    const b = await jugayganaMovements.getUserBalance(m.username).catch(() => null);
    if (b && b.success && Number.isFinite(Number(b.balance))) {
      if (Number(b.balance) <= wfBalance - wfAmount + 1 && confirmDropped !== true) {
        // #226 (H3): en la revisión "RESOLVER A MANO" el retiro YA se hizo (el saldo bajado es lo esperado) y "no se hizo" es la
        // respuesta correcta cuando el monto real es otro y se va a cargar a mano. Texto propio: el genérico mandaba a "sí se hizo".
        if (_isHealManual(m)) {
          return { ok: false, code: 'BALANCE_DROPPED', healManual: true, oldBalance: wfBalance, balance: Number(b.balance), amount: wfAmount,
            confirmText: `¿Confirmás "NO se hizo"? (no se va a cargar nada solo: el monto real lo cargás vos a mano después de mudarlo)`,
            error: `Mudanza para RESOLVER A MANO: el saldo en JUGAYGANA bajó de ${_money(wfBalance)} a ${_money(b.balance)}, que es lo esperado porque el retiro ya se había hecho. Si el retiro del historial es de exactamente ${_money(wfAmount)} y todavía no se le cargó en jugaygana.io, cancelá y respondé "SÍ se hizo" (se carga solo). Confirmá "NO se hizo" solo si el retiro es por OTRO monto (después tocá "Mudar ahora" y cargale a mano ese monto en jugaygana.io) o si no figura ningún retiro.` };
        }
        return { ok: false, code: 'BALANCE_DROPPED', oldBalance: wfBalance, balance: Number(b.balance), amount: wfAmount,
          error: `El saldo en JUGAYGANA bajó de ${_money(wfBalance)} a ${_money(b.balance)}: es compatible con que el retiro de ${_money(wfAmount)} SÍ se hizo. Mirá el historial de JUGAYGANA: si el retiro figura, respondé "sí se hizo". Solo si estás seguro de que NO figura (el saldo bajó porque el cliente jugó o retiró) confirmá "no se hizo" de nuevo.` };
      }
      wfBalance = Number(b.balance);
    }
  }
  const lk = await _readLock(userId); // #226 (A4): ficha leída antes de escribir
  // #226 (L1): en la revisión "RESOLVER A MANO" el retiro ya se hizo hace rato: NO queda memoria de "puede aterrizar tarde" (si quedara
  // y el cliente después juega justo ese monto, abriría una revisión común cuyo texto lleva a cargar encima de la carga manual).
  const wfMem = wfAmount >= MIN_MOVE_ARS && !_isHealManual(m);
  if (wfMem) _memNote(); // #226: se va a escribir una memoria
  const upd = await PlatformMigration.updateOne({ userId, status: 'review' }, { $set: { status: 'failed', phase: 'check', by: by || null, reviewAutoUntil: null, reviewIntactAt: null, lockedAt: new Date(),
    wdFailBalance: wfMem ? wfBalance : 0, wdFailAmount: wfMem ? wfAmount : 0,
    lastError: _isHealManual(m) ? `Revisión a mano resuelta por ${by || 'una persona'}: "no se hizo" (si el retiro era por otro monto, se carga a mano)` : 'Revisión: el retiro en JUGAYGANA NO se había hecho' } });
  if (!upd || !upd.matchedCount) return { ok: false, error: 'Otro proceso ya la resolvió.' };
  await _unlockUserAs(userId, lk);
  return { ok: true, result: { status: 'failed' } };
}

/** Tick periódico (cada instancia): reintenta cargas pendientes, destraba colgadas, revisa residuos. */
let _tickRunning = false;
async function migrationTick() {
  if (_tickRunning || !partnerEnabled()) return;
  _tickRunning = true;
  try {
    const now = Date.now();
    // #201: presupuesto de tiempo por vuelta. Con jugaygana.io caída cada carga pendiente puede tardar más de un
    // minuto en fallar: sin tope, una vuelta duraba media hora y frenaba todo lo demás (colgadas, residuos, cierres).
    const over = () => (Date.now() - now) > 45000;
    await _memProbe(); // #226 (N1-ii): ¿queda alguna memoria de retiro pendiente? (una consulta por índice parcial)

    // b0) Retiros DUDOSOS en ventana de verificación automática (usuario con candado): se mira el saldo de la vieja.
    //     Saldo intacto = el retiro no se hizo → la mudanza se cancela sola y se reintenta en su próxima entrada.
    //     Si cambió (o no se puede leer) hasta el final de la ventana → se suelta el candado y lo define una persona.
    const rv = await PlatformMigration.find({ status: 'review', reviewAutoUntil: { $ne: null } }).sort({ lockedAt: 1 }).limit(20).lean();
    for (const m of rv) {
      if (over()) break;
      const c = await PlatformMigration.findOneAndUpdate({ userId: m.userId, status: 'review', lockedAt: m.lockedAt || null }, { $set: { lockedAt: new Date() } });
      if (!c) continue;
      const lk = await _readLock(m.userId); // #226 (A4): ficha del candado, leída antes de cualquier escritura
      const b = await jugayganaMovements.getUserBalance(m.username).catch(() => null);
      if (b && b.success && Math.abs(Number(b.balance) - Number(m.oldBalance)) <= 0.01) {
        // #226 (A2): UNA lectura intacta no alcanza (el retiro puede estar por aterrizar). La primera se anota en el libro
        // (`reviewIntactAt`); recién otra lectura intacta al menos REVIEW_INTACT_GAP_MS después cancela — y deja la MEMORIA
        // (regla 4) para que, si igual aterriza más tarde, el intento siguiente lo detecte.
        const first = m.reviewIntactAt ? new Date(m.reviewIntactAt).getTime() : 0;
        if (!first) {
          await PlatformMigration.updateOne({ userId: m.userId, status: 'review', reviewAutoUntil: { $ne: null }, reviewIntactAt: null }, { $set: { reviewIntactAt: new Date() } });
        } else if (Date.now() - first >= REVIEW_INTACT_GAP_MS) {
          const wfA = Number(m.amount) || 0;
          if (wfA >= MIN_MOVE_ARS) _memNote(); // #226: se va a escribir una memoria
          const done = await PlatformMigration.findOneAndUpdate({ userId: m.userId, status: 'review', reviewIntactAt: m.reviewIntactAt },
            { $set: { status: 'failed', phase: 'check', reviewAutoUntil: null, reviewIntactAt: null,
              wdFailBalance: wfA >= MIN_MOVE_ARS ? (Number(m.oldBalance) || 0) : 0, wdFailAmount: wfA >= MIN_MOVE_ARS ? wfA : 0,
              lastError: 'Verificado solo: el retiro en JUGAYGANA no se había hecho (saldo intacto en dos lecturas). Se reintenta en su próxima entrada.' } });
          if (done) { await _unlockUserAs(m.userId, lk); logger.info(`[platform] retiro dudoso de ${m.username} verificado (dos lecturas): NO se hizo → mudanza cancelada, se reintenta`); }
        }
        // (con una sola lectura intacta se sigue esperando CON candado, aunque la ventana haya vencido: como mucho REVIEW_INTACT_GAP_MS más)
      } else {
        // El saldo cambió: la lectura intacta anterior ya no vale (si después vuelve a verse intacto, se cuentan dos de nuevo).
        if (b && b.success && m.reviewIntactAt) await PlatformMigration.updateOne({ userId: m.userId, status: 'review', reviewIntactAt: m.reviewIntactAt }, { $set: { reviewIntactAt: null } }).catch(() => {});
        if (new Date(m.reviewAutoUntil).getTime() <= Date.now()) await _reviewToHuman(m);
      }
    }
    // a) Cargas pendientes en la nueva: reintento idempotente (claim por lockedAt para no pisarse).
    const pend = await PlatformMigration.find({ status: 'deposit_pending', $or: [{ lockedAt: null }, { lockedAt: { $lt: new Date(now - 45000) } }] }).sort({ lockedAt: 1 }).limit(20).lean();
    for (const m of pend) {
      if (over()) break;
      const c = await PlatformMigration.findOneAndUpdate(
        { userId: m.userId, status: 'deposit_pending', $or: [{ lockedAt: null }, { lockedAt: { $lt: new Date(now - 45000) } }] },
        { $set: { lockedAt: new Date() } });
      if (c) await _finishDeposit(m.userId).catch((e) => logger.warn(`[platform] reintento de carga de ${m.username}: ${e.message}`));
    }
    // b) Mudanzas colgadas. (#226: también un libro viejo `running` SIN `lockedAt`: su latido es la última escritura.)
    const staleAt = new Date(now - LOCK_STALE_MS);
    const stale = await PlatformMigration.find({ status: 'running', $or: [{ lockedAt: { $lt: staleAt } }, { lockedAt: null, updatedAt: { $lt: staleAt } }] }).sort({ lockedAt: 1 }).limit(20).lean();
    for (const m of stale) {
      if (over()) break;
      const c = await PlatformMigration.findOneAndUpdate({ userId: m.userId, status: 'running', lockedAt: m.lockedAt || null }, { $set: { lockedAt: new Date() } });
      if (c) await _recoverStale(m).catch(() => {});
    }
    // b2) #226 SANACIÓN: libros `failed` / `held` con fase de tránsito (daño de la carrera de la versión anterior: retiro hecho
    //     o a medias y nada cargado). Pasan a carga pendiente / revisión con candado y avisan una vez. Ver _healInTransit.
    const hurt = await PlatformMigration.find({ status: { $in: ['failed', 'held'] }, phase: { $in: TRANSIT_PHASES } }).limit(20).lean();
    for (const m of hurt) {
      if (over()) break;
      await _healInTransit(m).catch((e) => logger.warn(`[platform] sanación de ${m.username}: ${e.message}`));
    }
    // b2') #226 (H2): fase `check` con un retiro ya anotado (libro reseteado por la carrera del motor anterior) ⇒ revisión a mano.
    const reset = await PlatformMigration.find(_RESET_Q).limit(20).lean();
    for (const m of reset) {
      if (over()) break;
      await _healResetBook(m).catch((e) => logger.warn(`[platform] sanación (libro reseteado) de ${m.username}: ${e.message}`));
    }
    // c) Plata que aparece en la vieja después de mudarse (apuesta que pagó tarde, carga que entró en el medio).
    //    #201: 5 revisiones (10 min, 1 h, 1 día, 1 semana, 1 mes) y el traslado es AUTOMÁTICO (mismo cuidado que la mudanza);
    //    por encima del tope queda para aprobar a mano.
    const rc = await PlatformMigration.find({ status: 'done', oldRecheckAt: { $ne: null, $lte: new Date(now) } }).sort({ oldRecheckAt: 1 }).limit(10).lean();
    for (const m of rc) {
      if (over()) break;
      const n = (m.oldRecheckCount || 0) + 1;
      const next = n >= RECHECK_DELAYS_MS.length ? null : new Date(now + RECHECK_DELAYS_MS[n]);
      const c = await PlatformMigration.findOneAndUpdate({ userId: m.userId, oldRecheckAt: m.oldRecheckAt }, { $set: { oldRecheckAt: next, oldRecheckCount: n } });
      if (!c) continue;
      const b = await jugayganaMovements.getUserBalance(m.username).catch(() => null);
      // #258 (auditoría M1): se lo dio por inexistente en la vieja y ahora SÍ aparece (una carga / regalo lo creó en el medio):
      // se saca la marca para que el tick cierre esa cuenta y el panel diga la verdad. El saldo, si tiene, lo traslada lo de abajo.
      if (m.oldAbsent && b && b.success) {
        await PlatformMigration.updateOne({ userId: m.userId, oldAbsent: true }, { $set: { oldAbsent: false, oldLocked: false, oldLockedAt: null, oldLockError: null, oldLockNextAt: null } });
        logger.warn(`[platform] ${m.username} figuraba "no existía en la vieja" y ahora aparece ahí (saldo ${_money(b.balance)}): se le saca la marca`);
      }
      if (b && b.success && Number(b.balance) >= MIN_MOVE_ARS) {
        await PlatformMigration.updateOne({ userId: m.userId }, { $set: { oldResidual: Number(b.balance) } });
        const cfgR = await getMigrationConfig();
        if (Number(b.balance) > cfgR.capARS) {
          await _alert(`💸 @${m.username} ya está en jugaygana.io pero le aparecieron ${_money(b.balance)} en la plataforma vieja (más que el tope). Pasáselos desde el panel → Mudanza.`);
        } else {
          const mv = await moveOldResidual(m.userId, 'auto').catch((e) => ({ ok: false, error: e.message }));
          if (mv.ok && mv.amount) logger.info(`[platform] residuo de ${m.username} trasladado solo: ${_money(mv.amount)}`);
          else if (!mv.ok && !mv.ambiguous && !mv.pendingDeposit) await _alert(`💸 @${m.username} ya está en jugaygana.io y le aparecieron ${_money(b.balance)} en la plataforma vieja; no se pudieron pasar solos (${mv.error}). Pasáselos desde el panel → Mudanza.`);
        }
      } else if (b && b.success && m.oldResidual) {
        await PlatformMigration.updateOne({ userId: m.userId }, { $set: { oldResidual: 0 } });
      } else if ((!b || !b.success) && next === null && !(m.oldAbsent && !(b && b.transient))) { // #258: un "no existía" que sigue sin existir no se revisa cada hora para siempre
        // La última revisión no pudo leer el saldo: se reprograma (no se da por revisado sin haber mirado).
        await PlatformMigration.updateOne({ userId: m.userId }, { $set: { oldRecheckAt: new Date(now + 60 * 60 * 1000), oldRecheckCount: RECHECK_DELAYS_MS.length - 1 } });
      }
    }
    // c2) Residuos retirados de la vieja cuya carga en la nueva todavía no entró: reintento con la MISMA reference.
    const rp = await PlatformMigration.find({ status: 'done', residualPhase: 'withdrawn', residualAt: { $lt: new Date(now - 45000) } }).limit(10).lean();
    for (const m of rp) {
      const c = await PlatformMigration.findOneAndUpdate({ userId: m.userId, residualPhase: 'withdrawn', residualAt: m.residualAt }, { $set: { residualAt: new Date() } });
      if (c) await _finishResidual(m.userId).catch((e) => logger.warn(`[platform] reintento de residuo de ${m.username}: ${e.message}`));
    }
    // c3) Retiro de residuo colgado (el proceso murió mientras retiraba): no se sabe si se hizo → aviso, una vez.
    const rs = await PlatformMigration.find({ status: 'done', residualPhase: 'withdrawing', residualAlertedAt: null, residualAt: { $lt: new Date(now - LOCK_STALE_MS) } }).limit(5).lean();
    for (const m of rs) {
      const c = await PlatformMigration.findOneAndUpdate({ userId: m.userId, residualPhase: 'withdrawing', residualAlertedAt: null }, { $set: { residualAlertedAt: new Date() } });
      if (c) await _alert(`🛑 Residuo de @${m.username}: el traslado de ${_money(m.residualAmount)} desde la plataforma vieja quedó a medias (no se sabe si el retiro se hizo). NO se cargó nada en jugaygana.io. Verificá en JUGAYGANA; si el retiro SÍ se hizo, cargale ${_money(m.residualAmount)} en jugaygana.io con la referencia ${m.residualRef}.`);
    }
    // c4) #226 (A5): reclamo de residuo vencido (`claiming`: todavía no se movió nada y el proceso que lo tomó murió). Se libera
    //     con su ficha (`residualAt`): el dueño, si seguía vivo, ya no puede retirar (su paso a `withdrawing` es condicional a ella).
    const rcl = await PlatformMigration.find({ residualPhase: 'claiming', residualAt: { $lt: staleAt } }).limit(10).lean();
    for (const m of rcl) {
      await PlatformMigration.updateOne({ userId: m.userId, residualPhase: 'claiming', residualAt: m.residualAt }, { $set: { residualPhase: null, residualAt: null } }).catch(() => {});
    }
    // e) #226 (A3 + red de A1, regla 3) CANDADOS SIN DUEÑO: usuario con candado de más de 10 min cuyo libro no tiene ningún paso de
    //    este tick que lo vaya a soltar — sin libro, `failed` / `held` en `check`, `review` que ya pasó a una persona, o `done` de un
    //    usuario ya `partner`. Aparecen si la base falla justo después de tomar el candado, si un `_unlockUser` no llegó, o si el
    //    proceso murió en esa ventana. Se sueltan con su FICHA (si otro intento re-tomó el candado, no matchea). Los que SÍ tienen
    //    dueño (running / deposit_pending / review con ventana / tránsito a sanar) no se tocan. Consulta por índice parcial; con
    //    nadie con candado no devuelve nada.
    if (!over()) {
      const zq = { platformMigrating: true, platformMigratingAt: _zombieAfter ? { $lt: staleAt, $gt: _zombieAfter } : { $lt: staleAt } };
      const locked = await User.find(zq).select('id username platform platformMigrating platformMigratingAt').sort({ platformMigratingAt: 1 }).limit(ZOMBIE_SCAN).lean();
      let seen = 0;
      for (const u of locked) {
        if (over()) break;
        seen++;
        const bk = await PlatformMigration.findOne({ userId: u.id }).select('status phase reviewAutoUntil').lean();
        let why = null;
        if (!bk) why = 'sin libro de mudanza';
        else if ((bk.status === 'failed' || bk.status === 'held') && bk.phase === 'check') why = `libro ${bk.status} sin plata en tránsito`;
        else if (bk.status === 'review' && bk.reviewAutoUntil == null) why = 'revisión que ya pasó a una persona';
        else if (bk.status === 'done' && u.platform === 'partner') why = 'usuario ya mudado';
        if (!why) continue;
        const rel = await User.updateOne({ id: u.id, platformMigrating: true, platformMigratingAt: u.platformMigratingAt }, { $set: { platformMigrating: false, platformMigratingAt: null } });
        if (rel && (rel.modifiedCount || rel.nModified)) logger.warn(`[platform] candado SIN DUEÑO de ${u.username} soltado por el tick (${why}; puesto ${new Date(u.platformMigratingAt).toISOString()})`);
      }
      // Página llena y recorrida entera ⇒ la próxima pasada sigue desde ahí; si no, se vuelve a empezar desde el más viejo.
      // #226 (N3): el cursor retrocede 1 ms para no saltear candados con la MISMA marca que el último de la página (la consulta
      // usa `$gt`); los de ese milisegundo se vuelven a mirar. Si la página entera es de un solo milisegundo se avanza igual.
      if (locked.length >= ZOMBIE_SCAN && seen >= locked.length) {
        const firstAt = new Date(locked[0].platformMigratingAt).getTime(), lastAt = new Date(locked[locked.length - 1].platformMigratingAt).getTime();
        _zombieAfter = new Date(lastAt > firstAt ? lastAt - 1 : lastAt);
      } else _zombieAfter = null;
    }
    // d) #198: cuentas viejas de usuarios ya mudados que todavía no se cerraron (incluye los mudados
    //    antes de existir esto, o con el interruptor apagado en su momento). El claim va en lockOldAccount.
    const cfgNow = await getMigrationConfig();
    if (cfgNow.lockOldAccount) {
      const toLock = await PlatformMigration.find({
        status: 'done', oldLocked: { $ne: true }, oldLockAttempts: { $not: { $gte: OLD_LOCK_MAX_ATTEMPTS } },
        $or: [{ oldLockNextAt: null }, { oldLockNextAt: { $lte: new Date(now) } }]
      }).select('userId').limit(3).lean();
      for (const m of toLock) if (!over()) await lockOldAccount(m.userId).catch((e) => logger.warn(`[platform] cierre de cuenta vieja: ${e.message}`));
    }
  } catch (e) {
    logger.warn(`[platform] tick de mudanza: ${e.message}`);
  } finally { _tickRunning = false; }
}

/**
 * Traslada a la nueva la plata que le quedó/apareció en la vieja a un usuario YA mudado.
 * Mismo cuidado que la mudanza: retiro confirmado en la vieja → carga con reference propia.
 */
async function moveOldResidual(userId, by) {
  const user = await User.findOne({ id: userId }).select(ROUTE_FIELDS).lean();
  if (!user || user.platform !== 'partner') return { ok: false, error: 'El usuario no está mudado.' };
  const m = await PlatformMigration.findOne({ userId }).lean();
  if (!m || m.status !== 'done') return { ok: false, error: 'La mudanza de ese usuario no está terminada.' };
  // Un traslado anterior quedó retirado y sin cargar: se termina ese (misma reference) antes de mover nada más.
  if (m.residualPhase === 'withdrawn') return _finishResidual(userId);
  if (m.residualPhase === 'claiming') { // todavía no se movió nada
    if (Date.now() - new Date(m.residualAt || 0).getTime() < 3 * 60 * 1000) return { ok: false, error: 'Ya hay un traslado en curso para este usuario.' };
    await PlatformMigration.updateOne({ userId, residualPhase: 'claiming', residualAt: m.residualAt || null }, { $set: { residualPhase: null, residualAt: null } });
  }
  if (m.residualPhase === 'withdrawing') {
    if (Date.now() - new Date(m.residualAt || 0).getTime() < LOCK_STALE_MS) return { ok: false, error: 'Ya hay un traslado en curso para este usuario.' };
    return { ok: false, ambiguous: true, error: `Un traslado anterior de ${_money(m.residualAmount)} quedó a medias (no se sabe si el retiro en JUGAYGANA se hizo). Verificá a mano; referencia ${m.residualRef}.` };
  }
  // Claim atómico ANTES de leer el saldo y de armar la reference (dos procesos a la vez —tick + botón del panel—
  // no pueden calcular la misma reference con datos viejos: el segundo retiro se perdería como "duplicado").
  // #226: `claimAt` es la FICHA de este reclamo. Todo lo que este proceso escriba mientras está en 'claiming' es condicional a
  // ella: si el reclamo venció (3 min) y otro lo tomó, este proceso no pisa ni libera el del otro, y NO retira.
  const claimAt = new Date();
  const claim = await PlatformMigration.findOneAndUpdate(
    { userId, status: 'done', residualPhase: null },
    { $set: { residualPhase: 'claiming', residualAmount: 0, residualRef: null, residualAt: claimAt, residualAlertedAt: null, by: by || null } }, { new: true });
  if (!claim) return { ok: false, error: 'Otro proceso ya está trasladando ese saldo.' };
  const mineF = { userId, residualPhase: 'claiming', residualAt: claimAt };
  const release = () => PlatformMigration.updateOne(mineF, { $set: { residualPhase: null, residualAt: null } }).catch(() => {});
  let bal;
  try { bal = await jugayganaMovements.getUserBalanceWithRetry(user.username); } catch (e) { bal = null; }
  if (!bal || !bal.success) { await release(); return { ok: false, error: 'JUGAYGANA no respondió al leer el saldo.' }; }
  const amount = _floor2(bal.balance);
  if (amount < MIN_MOVE_ARS) { await PlatformMigration.updateOne(mineF, { $set: { residualPhase: null, residualAt: null, oldResidual: 0 } }); return { ok: true, amount: 0 }; }
  const round = (claim.round || 1) + 1; // del documento ya reclamado, no de una lectura anterior
  const reference = `vip-mig-${userId}-r${round}`;
  // Estado persistido ANTES de retirar (proceso que muere en el medio → revisión, nunca reintento a ciegas).
  // #226: la transición a 'withdrawing' es CONDICIONAL al reclamo propio y se MIRA el resultado: sin estado persistido no se retira.
  const wdSt = await PlatformMigration.findOneAndUpdate(mineF, { $set: { residualPhase: 'withdrawing', residualAmount: amount, residualRef: reference, residualAt: new Date() } }, { new: true });
  if (!wdSt) return { ok: false, error: 'Otro proceso tomó el traslado de ese saldo. No se movió nada.' };
  const wdF = { userId, residualPhase: 'withdrawing', residualRef: reference }; // el retiro en curso de ESTE proceso
  let w;
  try { w = await jugaygana.withdrawFromUser(user.username, amount, 'Traslado de saldo residual a jugaygana.io', user.jugayganaUserId || null, { strictUnclear: true }); } // #226: ver migrateUser
  catch (e) { w = { success: false, ambiguous: true, error: e.message }; } // excepción a mitad del retiro = no se sabe
  if (!w || !w.success) {
    if (w && w.ambiguous) {
      await PlatformMigration.updateOne(wdF, { $set: { residualAlertedAt: new Date() } });
      await _alert(`🛑 Residuo de @${user.username}: JUGAYGANA no confirmó el retiro de ${_money(amount)}. NO se cargó nada en jugaygana.io. Verificá a mano; si el retiro SÍ se hizo, cargale ese monto en jugaygana.io con la referencia ${reference}.`);
      return { ok: false, ambiguous: true, error: 'JUGAYGANA no confirmó el retiro. Verificá a mano antes de repetir.' };
    }
    // Rechazado: no salió plata. Se libera SOLO si sigue siendo este retiro (condicional).
    await PlatformMigration.updateOne(wdF, { $set: { residualPhase: null, residualAmount: 0, residualRef: null } });
    return { ok: false, error: `JUGAYGANA rechazó el retiro: ${jugaygana.errToString(w && w.error)}` };
  }
  // Retiro CONFIRMADO: la plata está en tránsito. Se anota 'withdrawn' sobre el retiro propio; si una persona lo "liberó" a mano
  // mientras salía (estado limpio), se repone igual — nunca se pierde el rastro de plata retirada. Si ya hay OTRO traslado en
  // curso con otra reference, no se pisa: se avisa con el monto y la reference para cargarlo desde el panel.
  const wdSet = { residualPhase: 'withdrawn', residualAmount: amount, residualRef: reference, residualAt: new Date(), round, oldResidual: 0 };
  let noted = await PlatformMigration.findOneAndUpdate(wdF, { $set: wdSet }, { new: true });
  if (!noted) {
    const wdSet2 = Object.assign({}, wdSet); delete wdSet2.round; // `round` va por $max (nunca baja; no puede ir a la vez en $set)
    noted = await PlatformMigration.findOneAndUpdate({ userId, status: 'done', $or: [{ residualPhase: null }, { residualRef: reference }] }, { $set: wdSet2, $max: { round } }, { new: true });
  }
  if (!noted) {
    await _alert(`🛑 Residuo de @${user.username}: se CONFIRMÓ un retiro de ${_money(amount)} en la plataforma vieja pero ya había otro traslado en curso y no se pudo anotar. Cargale ${_money(amount)} en jugaygana.io desde el panel → Mudanza con la referencia ${reference}.`);
    return { ok: false, pendingDeposit: true, reference, amount, error: `Se retiró de la vieja y no se pudo anotar: cargalo con la referencia ${reference}.` };
  }
  return _finishResidual(userId);
}
/** Carga en la nueva un residuo ya retirado de la vieja. Idempotente por `residualRef`. */
async function _finishResidual(userId) {
  const m = await PlatformMigration.findOne({ userId }).lean();
  if (!m || m.residualPhase !== 'withdrawn') return { ok: false, error: 'No hay un residuo pendiente de cargar.' };
  const amount = Number(m.residualAmount) || 0, reference = m.residualRef;
  const r = await girox.depositToUser(m.username, amount, 'Saldo residual trasladado desde la plataforma anterior', reference, { noBonus: true });
  if (!r.success) {
    const err = girox.errToString(r.error);
    if (!m.residualAlertedAt) {
      await PlatformMigration.updateOne({ userId }, { $set: { residualAlertedAt: new Date() } });
      await _alert(`⏳ Residuo de @${m.username}: se retiraron ${_money(amount)} de la vieja y la carga en jugaygana.io todavía no entró (${err}). Se reintenta sola con la misma referencia (${reference}).`);
    }
    return { ok: false, pendingDeposit: true, reference, amount, error: `Se retiró de la vieja y la carga en la nueva todavía no entró (${err}). Se reintenta sola.` };
  }
  // Solo se limpia si sigue siendo ESTE residuo (otro proceso pudo terminarlo: la plataforma devuelve duplicate).
  const done = await PlatformMigration.findOneAndUpdate({ userId, residualPhase: 'withdrawn', residualRef: reference },
    { $set: { residualPhase: null, residualAmount: 0, residualAt: null, residualAlertedAt: null }, $inc: { residualMoved: amount } });
  if (done) logger.info(`[platform] residuo de ${m.username} cargado en jugaygana.io: ${_money(amount)} ref=${reference}`);
  return { ok: true, amount, reference };
}
/** Reintento de la carga de un residuo que quedó retirado y sin cargar (misma reference). */
async function retryResidualDeposit(userId, amount, reference) {
  const user = await User.findOne({ id: userId }).select(ROUTE_FIELDS).lean();
  if (!user || user.platform !== 'partner') return { ok: false, error: 'El usuario no está mudado.' };
  if (!/^vip-mig-/.test(String(reference || '')) || !String(reference).includes(userId)) return { ok: false, error: 'Referencia inválida.' };
  // #226 (A5): el monto y la referencia vienen del panel ⇒ se validan contra el LIBRO antes de mandar plata.
  //   · la referencia tiene que ser EXACTAMENTE la de un residuo de este usuario: `vip-mig-<userId>-r<N>` con N entre 2 (la r1 es la
  //     mudanza) y `round + 1` (la más alta que el motor pudo haber armado: un retiro confirmado que no se llegó a anotar);
  //   · si el libro tiene ESE residuo anotado (`residualRef`), el monto tiene que ser el anotado (`residualAmount`).
  const bk = await PlatformMigration.findOne({ userId }).lean();
  if (!bk || bk.status !== 'done') return { ok: false, error: 'La mudanza de ese usuario no está terminada.' };
  amount = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount < MIN_MOVE_ARS) return { ok: false, error: 'Monto inválido.' };
  reference = String(reference);
  const pre = `vip-mig-${userId}-r`;
  const rN = reference.startsWith(pre) && /^\d{1,6}$/.test(reference.slice(pre.length)) ? Number(reference.slice(pre.length)) : NaN;
  if (!Number.isFinite(rN) || rN < 2 || rN > (Number(bk.round) || 1) + 1) return { ok: false, error: `Referencia inválida: no corresponde a un residuo de este usuario (se esperaba ${pre}2 … ${pre}${(Number(bk.round) || 1) + 1}).` };
  if (bk.residualRef === reference && Number(bk.residualAmount) > 0 && Math.abs(Number(bk.residualAmount) - amount) > 0.01) {
    return { ok: false, error: `El monto no coincide con el residuo anotado para esa referencia (${_money(bk.residualAmount)}).` };
  }
  const r = await girox.depositToUser(user.username, amount, 'Saldo residual trasladado desde la plataforma anterior', reference, { noBonus: true });
  if (r.success) {
    await PlatformMigration.updateOne({ userId, residualRef: reference }, { $set: { residualPhase: null, residualAmount: 0, residualAt: null, residualAlertedAt: null } }).catch(() => {});
    // #226: esa reference YA se usó en jugaygana.io. El próximo residuo arma la suya con `round + 1`: si `round` no sube hasta
    // el número de esta, el próximo traslado saldría con la MISMA reference, la plataforma lo tomaría por repetido y esa plata
    // (ya retirada de la vieja) no se cargaría. `$max`: nunca baja.
    const rn = Number((/-r(\d+)$/.exec(String(reference)) || [])[1]);
    if (Number.isFinite(rn) && rn > 0) await PlatformMigration.updateOne({ userId }, { $max: { round: rn } }).catch(() => {});
  }
  return r.success ? { ok: true, duplicate: !!r.duplicate } : { ok: false, error: girox.errToString(r.error) };
}
/**
 * #201 Un traslado de residuo quedó a medias ('withdrawing': no se sabe si el retiro en la vieja se hizo).
 * Lo resuelve una persona después de mirar JUGAYGANA: withdrawn=true → se carga en la nueva (misma reference);
 * false → no se movió nada, se libera para poder repetirlo.
 */
async function resolveResidual(userId, { withdrawn, by } = {}) {
  const m = await PlatformMigration.findOne({ userId }).lean();
  if (!m || m.status !== 'done' || m.residualPhase !== 'withdrawing') return { ok: false, error: 'Ese usuario no tiene un traslado de residuo a medias.' };
  // #226: "a medias" = el proceso que retiraba ya avisó que no pudo confirmar (`residualAlertedAt`) o lleva más de 10 min sin
  // novedades. Antes de eso el retiro todavía está EN VUELO: resolverlo a mano ahora cargaría (o liberaría) plata de un retiro
  // cuyo resultado está por llegar.
  if (!m.residualAlertedAt && (Date.now() - new Date(m.residualAt || 0).getTime()) < LOCK_STALE_MS) return { ok: false, error: 'Ese traslado todavía está en curso. Esperá unos minutos: si no termina solo, vas a poder resolverlo acá.' };
  if (withdrawn === true) {
    const c = await PlatformMigration.findOneAndUpdate({ userId, residualPhase: 'withdrawing', residualRef: m.residualRef || null },
      { $set: { residualPhase: 'withdrawn', residualAt: new Date(), residualAlertedAt: null, oldResidual: 0, by: by || null }, $inc: { round: 1 } });
    if (!c) return { ok: false, error: 'Otro proceso ya lo resolvió.' };
    return _finishResidual(userId);
  }
  const rel = await PlatformMigration.updateOne({ userId, residualPhase: 'withdrawing', residualRef: m.residualRef || null }, { $set: { residualPhase: null, residualAmount: 0, residualRef: null, residualAt: null, residualAlertedAt: null, by: by || null } });
  if (!rel || !rel.matchedCount) return { ok: false, error: 'Otro proceso ya lo resolvió.' };
  return { ok: true, amount: 0, released: true };
}

// ------------------------------------------------------------
// Vistas para el panel
// ------------------------------------------------------------
async function migrationStats() {
  const [byStatus, heldByReason, totalUsers, migratedUsers, moved, byTeamRows] = await Promise.all([
    PlatformMigration.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    PlatformMigration.aggregate([{ $match: { status: 'held' } }, { $group: { _id: '$reason', n: { $sum: 1 } } }]),
    User.countDocuments({ role: 'user' }),
    User.countDocuments({ role: 'user', platform: 'partner' }),
    PlatformMigration.aggregate([{ $match: { status: 'done' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
    User.aggregate([{ $match: { role: 'user', platform: 'partner' } }, { $group: { _id: '$partnerTeam', n: { $sum: 1 } } }])
  ]);
  const byTeam = {}; for (const r of byTeamRows) byTeam[r._id || DEFAULT_TEAM] = (byTeam[r._id || DEFAULT_TEAM] || 0) + r.n;
  const st = {}; for (const r of byStatus) st[r._id] = r.n;
  const held = {}; for (const r of heldByReason) held[r._id || 'otro'] = r.n;
  return { totalUsers, migratedUsers, pendingUsers: Math.max(0, totalUsers - migratedUsers), byStatus: st, heldByReason: held, byTeam, movedARS: (moved[0] && moved[0].total) || 0 };
}
// #226 (además de los avisos por Telegram) — cuántas mudanzas NECESITAN que alguien mire. Lo usa el contador
// del ítem 🚚 Mudanza del panel. Consultas baratas: conteos por `status` (índice) y por `residualPhase` (índice).
// Con la mudanza apagada, sin plataforma nueva cargada y sin ninguna mudanza registrada no consulta nada más
// (`idle:true`: el panel deja de preguntar).
async function migrationAttention() {
  const cfg = await getMigrationConfig();
  const out = { total: 0, review: 0, depositPending: 0, held: 0, heldCap: 0, residual: 0, pausedTeams: 0, paused: false, idle: false };
  if (cfg.mode === 'off' && !partnerEnabled()) {
    const any = await PlatformMigration.estimatedDocumentCount();
    if (!any) { out.idle = true; return out; }
  }
  const stale = new Date(Date.now() - 2 * 60 * 1000); // un residuo recién empezado no es "a medias": se le da 2 minutos
  const [review, depositPending, held, heldCap, residual, wdGap] = await Promise.all([
    PlatformMigration.countDocuments({ status: 'review' }),
    PlatformMigration.countDocuments({ status: 'deposit_pending' }),
    PlatformMigration.countDocuments({ status: 'held' }),
    PlatformMigration.countDocuments({ status: 'held', reason: 'cap' }),
    PlatformMigration.countDocuments({ residualPhase: { $in: ['withdrawing', 'withdrawn'] }, residualAt: { $lt: stale } }),
    PlatformMigration.countDocuments({ wdGapOpen: true }) // #226 (N1-iii): mudadas con saldo menor al esperado, sin mirar (índice parcial)
  ]);
  out.wdGap = wdGap;
  out.review = review; out.depositPending = depositPending; out.held = held; out.heldCap = heldCap; out.residual = residual;
  out.pausedTeams = Object.keys(cfg.pausedTeams || {}).length;
  out.paused = cfg.paused === true && cfg.mode !== 'off'; // una pausa con la mudanza apagada no pide nada
  out.total = review + depositPending + held + residual + wdGap + out.pausedTeams + (out.paused ? 1 : 0);
  return out;
}
/**
 * #226 (N1-iii, solo REPORTE): mudanzas hechas con una memoria de retiro pendiente y el saldo MENOR al esperado (`wdGap*`), todavía
 * sin mirar (`wdGapOpen`). Consulta por índice parcial: sin marcas no examina nada.
 */
async function listWdGaps() {
  const gaps = await PlatformMigration.find({ wdGapOpen: true })
    .select('userId username status amount wdGapOpen wdGapAt wdGapBalance wdGapExpected wdGapAmount finishedAt').sort({ wdGapAt: -1 }).limit(500).lean();
  for (const g of gaps) {
    g.missing = Math.round(((Number(g.wdGapExpected) || 0) - (Number(g.wdGapBalance) || 0)) * 100) / 100;
    g.what = `Un retiro anterior de ${_money(g.wdGapAmount)} en JUGAYGANA figuraba NO hecho; al mudar se esperaban ${_money(g.wdGapExpected)} y había ${_money(g.wdGapBalance)}. Mirar el historial de JUGAYGANA de ese usuario: si ese retiro figura HECHO, esos ${_money(g.wdGapAmount)} no se trasladaron (cargarlos a mano en jugaygana.io); si no figura, jugó / retiró y no hay nada que hacer.`;
  }
  return gaps;
}
/**
 * #226 (solo REPORTE, no mueve plata): mudanzas TERMINADAS que pudieron sufrir la carrera de la versión anterior — retiro hecho
 * en la vieja, libro pisado a "fallida" y, al volver a entrar, mudanza "de cero" con saldo 0 (la plata quedó en el cajero).
 *   · `fuerte`: terminó con monto 0 pero el libro conserva el id de un retiro anterior en la vieja (`oldTransferId`): el camino
 *     de monto 0 no retira, así que ese id solo puede venir de un retiro previo que nunca se cargó.
 *   · `débil`: terminó con monto 0 y pasaron más de 60 s entre el alta del libro y el final (hubo un intento anterior). La
 *     mayoría son usuarios sin saldo cuya primera vuelta falló por otra cosa: es una lista para MIRAR, no una prueba.
 * Confirmación a mano: en la JUGAYGANA vieja, un retiro "Traslado de saldo a jugaygana.io" de ese usuario sin una carga
 * "Saldo trasladado desde la plataforma anterior" con la reference `vip-mig-<userId>-r<round>` en jugaygana.io.
 * (Los que todavía NO volvieron a entrar quedaron `failed` + fase `withdrawn`: esos los repara solo `_healInTransit`.)
 */
async function migrationSuspects({ limit = 300 } = {}) {
  const SEL = 'userId username amount oldBalance oldTransferId reference round startedAt withdrawnAt finishedAt trigger healSeenAt by';
  const rows = await PlatformMigration.find({ status: 'done', amount: { $lt: MIN_MOVE_ARS } }).select(SEL).sort({ finishedAt: -1 }).limit(20000).lean();
  // #226 (H1): la lista NO es exhaustiva. Si entre el retiro perdido y el reintento el cliente volvió a cargar en la vieja, la
  // mudanza terminó CON monto (el de la carga nueva) y con el id del retiro nuevo: no deja la huella de arriba. Lo único que
  // queda es que hubo un intento anterior (demora > 60 s; `attempts` se pone en 0 al terminar, no sirve). Sospecha `débil-monto`:
  // mirar en JUGAYGANA si ese usuario tiene MÁS DE UN retiro "Traslado de saldo a jugaygana.io".
  const rowsAmt = await PlatformMigration.find({ status: 'done', amount: { $gte: MIN_MOVE_ARS } }).select(SEL).sort({ finishedAt: -1 }).limit(20000).lean();
  const out = [];
  let resolvedByHand = 0;
  const gapOf = (m) => ((m.finishedAt && m.startedAt) ? (new Date(m.finishedAt).getTime() - new Date(m.startedAt).getTime()) : 0);
  for (const m of rows) {
    const gap = gapOf(m);
    const why = m.oldTransferId ? 'fuerte' : (gap > 60000 ? 'débil' : null);
    if (!why) continue;
    // #226 (H3): pasó por la revisión "RESOLVER A MANO" de la sanación ⇒ una persona ya la miró y la resolvió: no es sospecha.
    if (m.healSeenAt) { resolvedByHand++; continue; }
    out.push(Object.assign({ why, gapSec: Math.round(gap / 1000) }, m));
  }
  for (const m of rowsAmt) {
    const gap = gapOf(m);
    if (gap <= 60000) continue;
    if (m.healSeenAt) { resolvedByHand++; continue; }
    out.push(Object.assign({ why: 'débil-monto', gapSec: Math.round(gap / 1000) }, m));
  }
  const rank = { fuerte: 0, 'débil': 1, 'débil-monto': 2 };
  out.sort((a, b) => rank[a.why] - rank[b.why]);
  const pending = (await PlatformMigration.countDocuments({ status: { $in: ['failed', 'held'] }, phase: { $in: TRANSIT_PHASES } }))
    + (await PlatformMigration.countDocuments(_RESET_Q));
  const gaps = await listWdGaps(); // #226 (N1-iii)
  return { memoryGaps: gaps, gapOpen: gaps.length, strong: out.filter((x) => x.why === 'fuerte').length, weak: out.filter((x) => x.why === 'débil').length, weakAmount: out.filter((x) => x.why === 'débil-monto').length, resolvedByHand, exhaustive: false, healPending: pending, suspects: out.slice(0, Math.min(2000, Math.max(1, Number(limit) || 300))) };
}
/** #226 (N1-iii): una persona ya miró la marca de "saldo menor al esperado" de esa mudanza ⇒ sale del contador (los datos quedan). */
async function ackWdGap(userId, by) {
  const r = await PlatformMigration.updateOne({ userId: String(userId), wdGapOpen: true }, { $set: { wdGapOpen: false, wdGapAckBy: by || null, wdGapAckAt: new Date() } }, { timestamps: false });
  if (!r || !r.matchedCount) return { ok: false, error: 'Esa mudanza no tiene una marca pendiente (ya se miró).' };
  return { ok: true };
}
async function listMigrations({ status, q, limit = 100 } = {}) {
  const f = {};
  if (status) f.status = status;
  if (q) f.username = new RegExp('^' + String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  return PlatformMigration.find(f).sort({ updatedAt: -1 }).limit(Math.min(500, Math.max(1, Number(limit) || 100))).lean();
}

module.exports = {
  setHooks,
  // equipos
  setTeams, getTeam, teamName, teamForUsername, teamOfUserDoc, keyResolver, DEFAULT_TEAM,
  wouldMigrate, prepareCasino, migrateThenSyncPassword,
  // config
  getMigrationConfig, saveMigrationConfig, partnerEnabled, isValidPartnerUsername, DEFAULT_CFG,
  // ruteo
  routeFor, providerOf,
  // plata
  depositToUser, withdrawFromUser, creditUserBalance, makeBonus,
  // saldo
  getUserBalance, getUserBalanceWithRetry, withdrawable, getUserMovements,
  // netwin
  setGiftRolloverResolver,
  getUserNetwinForDateRange, getUserRevenueForPeriod, oldNetwinCut, OLD_NETWIN_CUTOFF_MS,
  // #225 sorteos: lo apostado (lectura)
  getPartnerPlayStats, getOldWagered, readsOldPlay, oldDayEnd,
  // clave / casino
  changeUserPasswordAsAdmin, syncPartnerPasswordOnLogin, createCasinoSession,
  // mudanza
  migrateUser, migrateInBackground, resolveReview, migrationTick, moveOldResidual, retryResidualDeposit, resolveResidual, lockOldAccount,
  migrationStats, migrationAttention, migrationSuspects, ackWdGap, listWdGaps, listMigrations,
  _internals: { _recoverStale, _healInTransit, _healResetBook, _isResetAfterWithdraw, _isHealManual, HEAL_MANUAL, TRANSIT_PHASES, _lockIfTransit, _bookInTransit, REVIEW_INTACT_GAP_MS, WDFAIL_WARN, ZOMBIE_SCAN, WDFAIL_RETRY_MS, WDFAIL_RETRY_MAX_MS, _wdFailWaitMs, _memMaybe, _memProbe, _memState: () => ({ any: _memAny, probedAt: _memProbedAt, notedAt: _memNotedAt }), _memReset: () => { _memAny = null; _memProbedAt = 0; _memNotedAt = 0; }, _memNote, _breakerSet: (untilMs) => { _breakerUntil = Number(untilMs) || 0; }, _zombieReset: () => { _zombieAfter = null; } }, // solo para los tests en frío (scripts/test-platform-migration.js)
  MIGRATING_MSG
};
