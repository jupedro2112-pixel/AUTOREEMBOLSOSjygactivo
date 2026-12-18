
// ============================================
// INTEGRACIÓN JUGAYGANA API
// ============================================

const axios = require('axios');
const { HttpsProxyAgent } = require('https-proxy-agent');
const FormData = require('form-data');

const API_URL = process.env.JUGAYGANA_API_URL || 'https://admin.agentesadmin.bet/api/admin/';
const PROXY_URL = process.env.PROXY_URL || '';

// Variables de sesión
let SESSION_TOKEN = null;
let SESSION_COOKIE = null;
let SESSION_PARENT_ID = null;
let SESSION_LAST_LOGIN = 0;
let loginInProgress = null;
// #240b: ENFRIAMIENTO del login. Si los 3 intentos de login fallan (plataforma caída / Cloudflare), durante LOGIN_COOLDOWN_MS no se
// vuelve a intentar: `ensureSession()` devuelve false al instante. Sin esto, con Cloudflare sostenido cada lectura de saldo de una
// verificación disparaba 3 logins más (medido: 54 logins por regalo). Lo que necesita sesión falla ANTES de enviar (fallo limpio);
// pasado el enfriamiento el próximo pedido vuelve a intentar solo. Va por setTimeout (no por reloj) y no retiene el proceso.
let LOGIN_COOLING = false;
const LOGIN_COOLDOWN_MS = 30000;

const PLATFORM_USER = process.env.PLATFORM_USER;
const PLATFORM_PASS = process.env.PLATFORM_PASS;
const TOKEN_TTL_MINUTES = parseInt(process.env.TOKEN_TTL_MINUTES || '20', 10);

// Configurar agente proxy si existe
let httpsAgent = null;
if (PROXY_URL) {
  httpsAgent = new HttpsProxyAgent(PROXY_URL);
  console.log('✅ Proxy configurado:', PROXY_URL.replace(/:.*@/, ':****@'));
}

// #155 Hook del saldo del CAJERO: cada DepositMoney/WithdrawMoney/individual_bonus
// exitoso devuelve `parent_balance` (centavos). server.js registra un callback y
// guarda un CashierSnapshot por operación (base del cierre diario). Best-effort:
// nunca puede tirar ni frenar la operación de plata.
let _cashierHook = null;
function setCashierBalanceHook(fn) { _cashierHook = (typeof fn === 'function') ? fn : null; }
function _reportCashier(data, opKind, username, amountArs) {
  try {
    if (!_cashierHook || !data) return;
    const raw = data.parent_balance !== undefined ? data.parent_balance : data.sender_amount;
    if (raw === undefined || raw === null || !Number.isFinite(Number(raw))) return;
    const sign = opKind === 'withdraw' ? 1 : -1;
    _cashierHook({ balance: Number(raw) / 100, opAmount: sign * Number(amountArs || 0), opKind, username, at: new Date() });
  } catch (_) {}
}

// Cliente HTTP
const client = axios.create({
  baseURL: API_URL,
  timeout: 20000,
  httpsAgent,
  proxy: false,
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Content-Type': 'application/x-www-form-urlencoded',
    'Origin': 'https://admin.agentesadmin.bet',
    'Referer': 'https://admin.agentesadmin.bet/users',
    'Cache-Control': 'no-cache',
    'Pragma': 'no-cache',
    'Accept-Language': 'es-419,es;q=0.9'
  }
});

// Helper para formatear datos
function toFormUrlEncoded(data) {
  return Object.keys(data)
    .filter(k => data[k] !== undefined && data[k] !== null)
    .map(k => encodeURIComponent(k) + '=' + encodeURIComponent(data[k]))
    .join('&');
}

// Normaliza a STRING cualquier "error" que devuelva JUGAYGANA (string, objeto,
// array, Error…). JUGAYGANA a veces responde `error` como objeto estructurado;
// sin esto terminaba concatenado como "[object Object]" tanto en el mensaje al
// cliente como en los logs, tapando el error real.
// REGLA: todo lo que estos clientes devuelvan en `.error` debe pasar por acá.
function errToString(err, fallback = 'Error desconocido') {
  if (err === null || err === undefined || err === '') return fallback;
  if (typeof err === 'string') return err.trim() || fallback;
  if (typeof err !== 'object') return String(err);

  // Formas comunes de error anidado: { message } | { error } | { msg } | { description }
  const nested = err.message || err.error || err.msg || err.description;
  if (typeof nested === 'string' && nested.trim()) return nested.trim();

  try {
    const json = JSON.stringify(err);
    return (json && json !== '{}' && json !== '[]') ? json.slice(0, 300) : fallback;
  } catch (e) {
    return fallback; // referencias circulares u objetos no serializables
  }
}

// JSON.stringify seguro para logs: nunca tira ni devuelve undefined.
// (JSON.stringify(undefined) === undefined → un .slice() encima explotaría.)
function safeJson(value, maxLen = 300) {
  try {
    const json = JSON.stringify(value);
    return (json === undefined ? String(value) : json).slice(0, maxLen);
  } catch (e) {
    return '[no serializable]';
  }
}

// ¿El error de CREATEUSER significa "el usuario YA existe"? No es un error real:
// implica que nuestra lookup previa dio un falso negativo y hay que re-buscar.
function looksLikeAlreadyExists(errMsg) {
  const s = String(errMsg || '').toLowerCase();
  return s.includes('already exist') || s.includes('already existing') ||
         s.includes('duplicate') || s.includes('ya existe');
}

// Parsear JSON que puede venir envuelto
function parsePossiblyWrappedJson(data) {
  if (typeof data !== 'string') return data;
  try {
    return JSON.parse(data.substring(data.indexOf('{'), data.lastIndexOf('}') + 1));
  } catch {
    return data;
  }
}

// Detectar bloqueo por HTML
function isHtmlBlocked(data) {
  return typeof data === 'string' && data.trim().startsWith('<');
}

// Detectar si una respuesta indica sesión inválida/expirada
function isSessionError(data, httpStatus) {
  if (httpStatus === 401 || httpStatus === 403) return true;
  if (isHtmlBlocked(data)) return true;
  const err = data?.error;
  if (typeof err === 'string') {
    const errLower = err.toLowerCase();
    return errLower.includes('token') || errLower.includes('session') ||
           errLower.includes('expired') || errLower.includes('invalid') ||
           errLower.includes('unauthorized') || errLower.includes('auth');
  }
  // Handle object-type error (e.g. {code:12, message:'Your token is not valid'} or {code:17, message:'token missing'})
  if (typeof err === 'object' && err !== null) {
    const code = err.code;
    if (code === 12 || code === 17) return true;
    const msgLower = (err.message || '').toLowerCase();
    return msgLower.includes('token') || msgLower.includes('session') ||
           msgLower.includes('expired') || msgLower.includes('invalid') ||
           msgLower.includes('unauthorized') || msgLower.includes('auth');
  }
  return false;
}

// Invalidar sesión actual para forzar re-login
function invalidateSession() {
  SESSION_TOKEN = null;
  SESSION_COOKIE = null;
  SESSION_PARENT_ID = null;
  SESSION_LAST_LOGIN = 0;
}

// Verificar IP pública
async function logProxyIP() {
  try {
    const res = await axios.get('https://api.ipify.org?format=json', {
      httpsAgent,
      proxy: false,
      timeout: 10000
    });
    console.log('🌐 IP pública saliente:', res.data.ip);
    return res.data.ip;
  } catch (e) {
    console.error('❌ No se pudo verificar IP pública:', e.message);
    return null;
  }
}

// Login y obtener token
// #256: salud del login contra JUGAYGANA (para avisar cuando la app NO puede entrar: p. ej. el proxy sin datos contesta 402).
const _loginHealth = { okAt: 0, failAt: 0, firstFailAt: 0, streak: 0, status: null, detail: '' };
function _loginFailNote(status, detail) {
  _loginHealth.failAt = Date.now(); if (!_loginHealth.streak) _loginHealth.firstFailAt = _loginHealth.failAt; _loginHealth.streak++;
  _loginHealth.status = status == null ? null : Number(status);
  _loginHealth.detail = String(detail || '').replace(/\s+/g, ' ').slice(0, 160);
}
function getLoginHealth() { return Object.assign({}, _loginHealth); }

async function loginAndGetToken() {
  if (!PLATFORM_USER || !PLATFORM_PASS) {
    console.error('❌ Faltan PLATFORM_USER o PLATFORM_PASS');
    return false;
  }

  console.log('🔑 Intentando login en JUGAYGANA...');

  const body = toFormUrlEncoded({
    action: 'LOGIN',
    username: PLATFORM_USER,
    password: PLATFORM_PASS
  });

  try {
    const resp = await client.post('', body, {
      validateStatus: s => s >= 200 && s < 500,
      maxRedirects: 0
    });

    if (resp.headers['set-cookie']) {
      SESSION_COOKIE = resp.headers['set-cookie'].map(c => c.split(';')[0]).join('; ');
    }

    let data = parsePossiblyWrappedJson(resp.data);
    if (isHtmlBlocked(data)) {
      _loginFailNote(resp.status, 'respuesta HTML (posible bloqueo de IP / Cloudflare / proxy)'); // #256
      console.error('❌ Login bloqueado: respuesta HTML (posible bloqueo de IP)');
      console.error('   HTTP status:', resp.status);
      console.error('   URL usada:', API_URL);
      return false;
    }

    // Intentar token en múltiples campos por compatibilidad con cambios de API
    const token = data?.token || data?.access_token || data?.sessionToken || data?.data?.token;

    if (!token) {
      console.error('❌ Login falló: no se recibió token');
      _loginFailNote(resp.status, typeof data === 'string' ? data : (data && (data.error || data.message || data.msg || data.detail)) || 'sin token');
      console.error('   HTTP status:', resp.status);
      console.error('   Content-Type:', resp.headers['content-type'] || 'sin content-type');
      console.error('   URL usada:', API_URL);
      if (typeof data === 'object' && data !== null) {
        const keys = Object.keys(data);
        console.error('   Campos en respuesta:', keys.length ? keys.join(', ') : '(objeto vacío)');
        const errMsg = data.error || data.message || data.msg || data.detail;
        if (errMsg) console.error('   Mensaje de error de API:', errMsg);
      } else if (typeof data === 'string') {
        console.error('   Respuesta (primeros 200 chars):', data.substring(0, 200));
      }
      return false;
    }

    SESSION_TOKEN = token;
    SESSION_PARENT_ID = data?.user?.user_id ?? null;
    SESSION_LAST_LOGIN = Date.now();
    
    console.log('✅ Login exitoso. Parent ID:', SESSION_PARENT_ID);
    _loginHealth.okAt = Date.now(); _loginHealth.streak = 0; _loginHealth.firstFailAt = 0;
    return true;
  } catch (error) {
    console.error('❌ Error en login:', error.message);
    _loginFailNote(null, error && error.message);
    return false;
  }
}

// Asegurar sesión válida (con reintentos y mutex anti-colisión)
async function ensureSession() {
  if (PLATFORM_USER && PLATFORM_PASS) {
    const expired = Date.now() - SESSION_LAST_LOGIN > TOKEN_TTL_MINUTES * 60 * 1000;
    if (!SESSION_TOKEN || expired) {
      // Si ya hay un login en curso, esperar a que termine
      if (loginInProgress) {
        await loginInProgress;
        return !!SESSION_TOKEN;
      }

      if (LOGIN_COOLING) return false; // #240b: el login acaba de fallar 3 veces → no insistir todavía

      loginInProgress = (async () => {
        SESSION_TOKEN = null;
        SESSION_COOKIE = null;
        SESSION_PARENT_ID = null;

        // Reintentar login hasta 3 veces con espera progresiva
        for (let attempt = 1; attempt <= 3; attempt++) {
          const ok = await loginAndGetToken();
          if (ok) return true;
          console.error(`❌ ensureSession: login intento ${attempt}/3 falló`);
          if (attempt < 3) {
            await new Promise(r => setTimeout(r, attempt * 1500));
          }
        }
        console.error(`❌ ensureSession: no se pudo renovar sesión después de 3 intentos — no se reintenta el login por ${LOGIN_COOLDOWN_MS / 1000} s`);
        LOGIN_COOLING = true;
        const _cool = setTimeout(() => { LOGIN_COOLING = false; }, LOGIN_COOLDOWN_MS);
        if (_cool && _cool.unref) _cool.unref();
        return false;
      })();

      try {
        const result = await loginInProgress;
        return result;
      } finally {
        loginInProgress = null;
      }
    }
    return true;
  }
  return false;
}

// ============================================
// CREATEUSER - Crear usuario en JUGAYGANA
// ============================================

async function createPlatformUser({ username, password, userrole = 'player', currency = 'ARS' }) {
  const ok = await ensureSession();
  if (!ok) return { success: false, error: 'No hay sesión válida' };

  console.log('👤 Creando usuario en JUGAYGANA:', username);

  const body = toFormUrlEncoded({
    action: 'CREATEUSER',
    token: SESSION_TOKEN,
    username,
    password,
    userrole,
    currency
  });

  const headers = {};
  if (SESSION_COOKIE) headers.Cookie = SESSION_COOKIE;

  try {
    const resp = await client.post('', body, { 
      headers, 
      validateStatus: () => true, 
      maxRedirects: 0 
    });

    let data = parsePossiblyWrappedJson(resp.data);
    if (isHtmlBlocked(data)) {
      console.error('❌ CREATEUSER bloqueado: respuesta HTML');
      return { success: false, error: 'JUGAYGANA temporalmente no disponible (HTML/Cloudflare). Reintentá en 1-2 min.' };
    }

    if (data?.success) {
      console.log('✅ Usuario creado en JUGAYGANA:', data.user?.user_name);
      return { 
        success: true, 
        user: data.user,
        jugayganaUserId: data.user?.user_id,
        jugayganaUsername: data.user?.user_name
      };
    }
    
    // `data.error` puede venir como OBJETO desde JUGAYGANA → normalizar SIEMPRE a
    // string (sin esto el caller lo concatenaba como "[object Object]").
    // Se loguea además la respuesta cruda: es lo único que permite diagnosticar
    // un rechazo nuevo de la plataforma.
    const createErr = errToString(data?.error, 'CREATEUSER falló');
    console.error(`❌ CREATEUSER falló (${username}): ${createErr} | raw: ${safeJson(data)}`);
    return { success: false, error: createErr };
  } catch (error) {
    console.error('❌ Error en CREATEUSER:', error.message);
    return { success: false, error: error.message };
  }
}

// ============================================
// ShowUsers - Buscar usuario
// ============================================

// Devuelve un resultado tri-estado:
//   { status: 'found',     user: {...} }   → la API confirmó que el usuario existe
//   { status: 'not_found', user: null  }   → la API respondió OK y el usuario no está
//   { status: 'error',     error: '...' }  → no se pudo determinar (timeout, 502, sesión, HTML)
//
// Esto evita el bug histórico en depositToUser/withdrawFromUser donde un timeout
// se interpretaba como "no existe" y se disparaba un CREATEUSER innecesario que
// también fallaba (porque el usuario sí existía).
async function lookupUserOrError(username) {
  const ok = await ensureSession();
  if (!ok) return { status: 'error', error: 'No hay sesión válida' };

  const buildBody = () => toFormUrlEncoded({
    action: 'ShowUsers',
    token: SESSION_TOKEN,
    page: 1,
    pagesize: 50,
    viewtype: 'tree',
    username,
    showhidden: 'false',
    parentid: SESSION_PARENT_ID || undefined
  });

  const buildHeaders = () => {
    const h = {};
    if (SESSION_COOKIE) h.Cookie = SESSION_COOKIE;
    return h;
  };

  try {
    // Timeout más corto (12s) que el global (20s): ShowUsers es una LECTURA y debe fallar
    // RÁPIDO si JUGAYGANA está lento, en vez de colgar al cliente 20s (causaba "Error de
    // conexión"). El caller (getUserBalanceWithRetry) reintenta. No afecta login/createUser.
    let resp = await client.post('', buildBody(), {
      headers: buildHeaders(),
      validateStatus: () => true,
      maxRedirects: 0,
      timeout: 12000
    });

    let data = parsePossiblyWrappedJson(resp.data);

    // Auto-retry transparente cuando JuegayGana responde HTML (Cloudflare
    // challenge / rate limit / mantenimiento). Una sola reintentona con 3s
    // de espera resuelve la mayoría de los bloqueos transitorios sin que el
    // admin se entere. Si persiste, devolvemos el error como antes.
    if (isHtmlBlocked(data)) {
      console.warn(`⚠️  lookupUserOrError: HTML detectado para ${username}, reintentando en 3s...`);
      await new Promise(r => setTimeout(r, 3000));
      resp = await client.post('', buildBody(), {
        headers: buildHeaders(),
        validateStatus: () => true,
        maxRedirects: 0,
        timeout: 12000
      });
      data = parsePossiblyWrappedJson(resp.data);
      if (isHtmlBlocked(data)) {
        console.error(`❌ lookupUserOrError: HTML persiste tras retry para ${username} → admin ve error`);
        return { status: 'error', error: 'API bloqueada (HTML)' };
      }
      console.log(`✅ lookupUserOrError: ${username} OK en retry tras HTML`);
    }

    // Sesión inválida: renovar y reintentar una vez.
    if (isSessionError(data, resp.status)) {
      console.error('🔄 lookupUserOrError: sesión inválida detectada, renovando...');
      invalidateSession();
      const renewed = await ensureSession();
      if (!renewed) return { status: 'error', error: 'No se pudo renovar la sesión' };
      resp = await client.post('', buildBody(), {
        headers: buildHeaders(),
        validateStatus: () => true,
        maxRedirects: 0,
        timeout: 12000
      });
      data = parsePossiblyWrappedJson(resp.data);
      if (isHtmlBlocked(data)) {
        return { status: 'error', error: 'API bloqueada tras renovar sesión' };
      }
      if (isSessionError(data, resp.status)) {
        return { status: 'error', error: 'Sesión inválida tras renovar' };
      }
    }

    // Cualquier respuesta no-2xx es "error" — no podemos afirmar que el usuario
    // no exista basados en una falla del servidor. Antes esto sólo cubría >=500
    // y un 4xx (rate-limit 429, auth 401/403, etc.) caía al parser de lista,
    // devolvía not_found y disparaba CREATEUSER → JUGAYGANA respondía
    // "user already existing" porque el usuario SÍ existía.
    if (resp.status < 200 || resp.status >= 300) {
      return { status: 'error', error: `Status ${resp.status} de la API` };
    }

    // Buscamos el array de usuarios en los lugares conocidos. Si la respuesta es
    // 2xx + JSON pero NO trae array (ej: JUGAYGANA responde `{success:true}` sin
    // el campo `users` cuando no encontró match), tratamos como lista vacía →
    // not_found. El caller tiene su propio recovery (CREATEUSER + manejo de
    // "already existing") para distinguir si el usuario realmente existe.
    //
    // Antes esto devolvía error directo, lo que rompía el flujo de depósito con
    // "API respondió sin el formato esperado" en casos legítimos donde la API
    // simplemente no incluía el campo.
    let list = null;
    if (Array.isArray(data?.users)) list = data.users;
    else if (Array.isArray(data?.data)) list = data.data;
    else if (Array.isArray(data?.result)) list = data.result;
    else if (Array.isArray(data)) list = data;

    if (list === null) {
      // Loguear qué nos devolvió para investigar si pasa seguido (preview corto).
      const preview = typeof data === 'string'
        ? data.slice(0, 200)
        : JSON.stringify(data || {}).slice(0, 200);
      console.warn(`⚠️ lookupUserOrError(${username}): respuesta 2xx sin array de usuarios. Asumiendo vacía → not_found. Preview: ${preview}`);
      list = [];
    }
    // #258: ¿la plataforma lo dijo en CLARO? `explicit:true` solo si contestó su "no users found" (code 93, lo medido en
    // producción) o una lista REAL con otros usuarios (búsqueda parcial) que entró entera en la página y no trae a este.
    // Un arreglo vacío, un error con otra forma, una página llena o una fila con ese nombre pero sin id NO son explícitos.
    const _isObj = data && typeof data === 'object' && !Array.isArray(data);
    const _e93 = _isObj && data.success === false && data.error
      && (Number(data.error.code) === 93 || /no users found/i.test(String(data.error.message || '')));
    const _rows = _isObj && data.success !== false && !data.error && (Array.isArray(data.users) || Array.isArray(data.data) || Array.isArray(data.result))
      && list.length > 0 && list.length < 50 && list.every((u) => u && u.user_id && u.user_name);
    const _sameName = list.some((u) => String(u && u.user_name).toLowerCase().trim() === String(username).toLowerCase().trim());
    const _explicit = !!(_e93 || (_rows && !_sameName));

    const found = list.find(u =>
      String(u.user_name).toLowerCase().trim() === String(username).toLowerCase().trim()
    );

    if (!found?.user_id) {
      // API respondió OK pero el usuario no está en la lista → genuinamente
      // no existe (o no es visible en esta página). Caller puede crear.
      return { status: 'not_found', user: null, explicit: _explicit };
    }

    let balanceRaw = Number(found.user_balance ?? found.balance ?? found.balance_amount ?? found.available_balance ?? 0);
    let balance = Number.isInteger(balanceRaw) ? balanceRaw / 100 : balanceRaw;

    return {
      status: 'found',
      user: {
        id: found.user_id,
        balance,
        username: found.user_name,
        email: found.user_email,
        phone: found.user_phone
      }
    };
  } catch (error) {
    // timeout, ECONNRESET, network — NO podemos saber si existe o no.
    console.error('❌ Error en ShowUsers:', error.message);
    return { status: 'error', error: error.message };
  }
}

// Wrapper retro-compatible: el resto del código sigue usándolo como antes
// (retorna user o null). Solo depositToUser/withdrawFromUser usan el tri-estado.
async function getUserInfoByName(username) {
  const result = await lookupUserOrError(username);
  return result.status === 'found' ? result.user : null;
}

// ============================================
// Verificar si usuario existe en JUGAYGANA
// ============================================

async function checkUserExists(username) {
  const user = await getUserInfoByName(username);
  return user !== null;
}

// ============================================
// Sincronización completa: crear usuario local + JUGAYGANA
// ============================================

// Contrato de retorno (lo consumen las 6 llamadas en server.js):
//   OK creado   → { success:true, user, jugayganaUserId, jugayganaUsername }
//   OK vinculado→ { success:true, alreadyExists:true, jugayganaUserId, jugayganaUsername }
//   Error       → { success:false, error:<STRING>, code, transient:boolean }
// `error` es SIEMPRE string (ver errToString). `transient:true` = no es culpa del
// usuario ni del nombre elegido: JUGAYGANA no respondió y conviene reintentar.
async function syncUserToPlatform(localUser) {
  const username = localUser.username;
  console.log('🔄 Sincronizando usuario con JUGAYGANA:', username);

  // 1. Lookup TRI-ESTADO. Antes se usaba getUserInfoByName (2 estados: user|null),
  //    que colapsaba "la API falló" con "no existe" → ante un timeout/HTML de
  //    Cloudflare se disparaba un CREATEUSER que fallaba con "user already
  //    existing" y el registro moría con un error confuso para el cliente.
  const lookup = await lookupUserOrError(username);

  if (lookup.status === 'found') {
    console.log('✅ Usuario ya existe en JUGAYGANA:', lookup.user.id);
    return {
      success: true,
      alreadyExists: true,
      jugayganaUserId: lookup.user.id,
      jugayganaUsername: username
    };
  }

  // `lookupFailed` = la API no pudo confirmar NADA (timeout, HTML, sesión caída).
  // Igual intentamos crear —es el camino que históricamente funcionaba y no queremos
  // perder registros válidos—, pero lo recordamos: si el CREATEUSER también falla,
  // el problema es de la plataforma y NO del nombre que eligió el usuario.
  const lookupFailed = lookup.status === 'error';
  if (lookupFailed) {
    console.warn(`⚠️  syncUserToPlatform: no se pudo verificar ${username} en JUGAYGANA (${errToString(lookup.error)}) → intentamos crear igual`);
  }

  // 2. Crear en JUGAYGANA (confirmado que no existe, o mejor-esfuerzo si la lookup falló).
  const result = await createPlatformUser({
    username,
    password: localUser.password || 'asd123',
    userrole: 'player',
    currency: 'ARS'
  });

  if (result.success) return result;

  const createError = errToString(result.error);

  // 3. Red de seguridad (mismo patrón que depositToUser/withdrawFromUser): si
  //    CREATEUSER dice que el usuario YA existe, la lookup del paso 1 dio un
  //    falso negativo. Re-buscamos con espera (replica lag) y lo vinculamos en
  //    vez de fallar — que es exactamente lo que habría pasado si el paso 1
  //    hubiera respondido bien.
  if (looksLikeAlreadyExists(createError)) {
    console.warn(`⚠️  CREATEUSER confirma que ${username} ya existe → la lookup dio falso negativo. Re-buscando...`);
    for (let attempt = 1; attempt <= 3; attempt++) {
      await new Promise(r => setTimeout(r, 1500));
      const reLookup = await lookupUserOrError(username);
      if (reLookup.status === 'found') {
        console.log(`✅ ${username} vinculado tras ${attempt} reintento(s) de búsqueda`);
        return {
          success: true,
          alreadyExists: true,
          jugayganaUserId: reLookup.user.id,
          jugayganaUsername: username
        };
      }
      console.warn(`⚠️  Re-lookup ${attempt}/3 de ${username}: ${reLookup.status}${reLookup.error ? ` (${errToString(reLookup.error)})` : ''}`);
    }

    console.error(`❌ ${username} existe en JUGAYGANA pero no pudimos confirmarlo tras 3 reintentos`);
    return {
      success: false,
      code: 'EXISTS_UNCONFIRMED',
      transient: true,
      error: 'La plataforma está respondiendo intermitente y no pudimos confirmar la cuenta. Esperá 1-2 minutos y volvé a intentar.'
    };
  }

  // 4. CREATEUSER falló por otro motivo.
  console.error(`❌ syncUserToPlatform: CREATEUSER rechazó a ${username}: ${createError}`);

  if (lookupFailed) {
    // La búsqueda TAMPOCO había respondido → es la plataforma la que está caída,
    // no el nombre elegido. No le echamos la culpa al usuario.
    return {
      success: false,
      code: 'PLATFORM_UNAVAILABLE',
      transient: true,
      error: `La plataforma no está respondiendo en este momento (${createError}). Esperá 1-2 minutos y volvé a intentar.`
    };
  }

  // Rechazo real: la lookup respondió bien ("no existe") y aun así CREATEUSER
  // falló → nombre inválido, contraseña que no cumple sus reglas, etc.
  // Se propaga el motivo tal cual lo dio la plataforma.
  return { success: false, code: 'CREATE_FAILED', transient: false, error: createError };
}

// ============================================
// FECHAS ARGENTINA
// ============================================

function getYesterdayRangeArgentinaEpoch() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  const now = new Date();
  const parts = formatter.formatToParts(now);
  const yyyy = parts.find(p => p.type === 'year').value;
  const mm = parts.find(p => p.type === 'month').value;
  const dd = parts.find(p => p.type === 'day').value;

  const todayLocal = new Date(`${yyyy}-${mm}-${dd}T00:00:00-03:00`);
  const yesterdayLocal = new Date(todayLocal.getTime() - 24 * 60 * 60 * 1000);

  const yparts = formatter.formatToParts(yesterdayLocal);
  const y = yparts.find(p => p.type === 'year').value;
  const m = yparts.find(p => p.type === 'month').value;
  const d = yparts.find(p => p.type === 'day').value;

  const from = new Date(`${y}-${m}-${d}T00:00:00-03:00`);
  const to = new Date(`${y}-${m}-${d}T23:59:59-03:00`);

  return {
    fromEpoch: Math.floor(from.getTime() / 1000),
    toEpoch: Math.floor(to.getTime() / 1000),
    dateStr: `${y}-${m}-${d}`
  };
}

function getTodayRangeArgentinaEpoch() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  const now = new Date();
  const parts = formatter.formatToParts(now);
  const yyyy = parts.find(p => p.type === 'year').value;
  const mm = parts.find(p => p.type === 'month').value;
  const dd = parts.find(p => p.type === 'day').value;

  const from = new Date(`${yyyy}-${mm}-${dd}T00:00:00-03:00`);
  const to = new Date(`${yyyy}-${mm}-${dd}T23:59:59-03:00`);

  return {
    fromEpoch: Math.floor(from.getTime() / 1000),
    toEpoch: Math.floor(to.getTime() / 1000),
    dateStr: `${yyyy}-${mm}-${dd}`
  };
}

// ============================================
// OBTENER MOVIMIENTOS DE AYER (para reembolsos)
// ============================================

async function getUserNetYesterday(username) {
  const ok = await ensureSession();
  if (!ok) return { success: false, error: 'No hay sesión válida' };

  if (!SESSION_PARENT_ID) {
    return { success: false, error: 'No se pudo obtener Admin ID' };
  }

  try {
    const { fromEpoch, toEpoch, dateStr } = getYesterdayRangeArgentinaEpoch();

    console.log(`📊 Consultando movimientos de ${username} para ${dateStr} (epoch: ${fromEpoch} - ${toEpoch})`);

    const body = toFormUrlEncoded({
      action: 'ShowUserTransfersByAgent',
      token: SESSION_TOKEN,
      page: 1,
      pagesize: 100,
      fromtime: fromEpoch,
      totime: toEpoch,
      username: username,
      userrole: 'player',
      direct: 'False',
      childid: SESSION_PARENT_ID
    });

    const headers = {};
    if (SESSION_COOKIE) headers.Cookie = SESSION_COOKIE;

    const resp = await client.post('', body, { headers });

    let data = parsePossiblyWrappedJson(resp.data);
    if (isHtmlBlocked(data)) {
      console.error('❌ ShowUserTransfersByAgent bloqueado: respuesta HTML');
      return { success: false, error: 'JUGAYGANA temporalmente no disponible (HTML/Cloudflare). Reintentá en 1-2 min.' };
    }

    console.log('📊 Respuesta de ShowUserTransfersByAgent:', JSON.stringify(data).substring(0, 500));

    // Los montos vienen en centavos
    const totalDepositsCents = Number(data?.total_deposits || 0);
    const totalWithdrawsCents = Number(data?.total_withdraws || 0);
    const netCents = totalDepositsCents - totalWithdrawsCents;

    const totalDeposits = totalDepositsCents / 100;
    const totalWithdraws = totalWithdrawsCents / 100;
    const net = netCents / 100;

    console.log(`📊 ${username}: Depósitos=$${totalDeposits}, Retiros=$${totalWithdraws}, Neto=$${net}`);

    return {
      success: true,
      net: Number(net.toFixed(2)),
      totalDeposits: Number(totalDeposits.toFixed(2)),
      totalWithdraws: Number(totalWithdraws.toFixed(2)),
      fromEpoch,
      toEpoch,
      dateStr
    };
  } catch (err) {
    console.error('❌ Error en ShowUserTransfersByAgent:', err.message);
    return { success: false, error: err.message };
  }
}

// ============================================
// VERIFICAR SI RECLAMÓ HOY
// ============================================

async function checkClaimedToday(username) {
  const ok = await ensureSession();
  if (!ok) return { success: false, error: 'No hay sesión válida' };

  if (!SESSION_PARENT_ID) {
    return { success: false, error: 'No se pudo obtener Admin ID' };
  }

  try {
    const { fromEpoch, toEpoch } = getTodayRangeArgentinaEpoch();

    const body = toFormUrlEncoded({
      action: 'ShowUserTransfersByAgent',
      token: SESSION_TOKEN,
      page: 1,
      pagesize: 30,
      fromtime: fromEpoch,
      totime: toEpoch,
      username: username,
      userrole: 'player',
      direct: 'False',
      childid: SESSION_PARENT_ID
    });

    const headers = {};
    if (SESSION_COOKIE) headers.Cookie = SESSION_COOKIE;

    const resp = await client.post('', body, { headers });

    let data = parsePossiblyWrappedJson(resp.data);
    const totalBonusCents = Number(data?.total_bonus || 0);
    const totalBonus = totalBonusCents / 100;

    return { success: true, claimed: totalBonus > 0, totalBonus };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// ============================================
// DEPOSITAR BONUS (reembolso)
// ============================================

// ============================================================
// RESULTADOS AMBIGUOS en operaciones de PLATA (#151, incidente 2026-09-07):
// JUGAYGANA puede PROCESAR un DepositMoney/WithdrawMoney y aun así responder
// HTML de Cloudflare o cortar la conexión (timeout). Reenviar "por las dudas"
// = doble acreditación (pasó: dos individual_bonus de $18.808 con 8 s de
// diferencia = HTML → esperar 5 s → reintento). Regla nueva:
//   · Respuesta JSON con success:false  → la API lo RECHAZÓ → reintentar es seguro.
//   · HTML / timeout / excepción        → AMBIGUO → se VERIFICA POR SALDO
//     (saldo antes vs. después, 3 lecturas en ~8 s):
//       confirmed   → se da por hecho (success + verifiedByBalance).
//       not_applied → el saldo no se movió → reintentar es seguro.
//       unknown     → no se pudo leer o el saldo se movió distinto (el cliente
//                     está jugando) → NO reintentar: { success:false, ambiguous:true }
//                     y el caller avisa "VERIFICAR" al agente.
// ============================================================
// #240b: PRESUPUESTO DE TIEMPO de un regalo (`creditUserBalance`). De punta a punta nunca pasa de ~CREDIT_BUDGET_MS: cada espera
// (sesión, búsqueda, envío, lecturas de saldo) corre contra el presupuesto. Pasados CREDIT_NO_RESEND_MS no se empieza un envío nuevo.
// Al agotarse: si hubo CUALQUIER intento sin respuesta clara (o un envío en vuelo) ⇒ `ambiguous:true`; nunca "fallo limpio".
// Va por setTimeout (no por reloj): las pruebas con esperas aceleradas lo miden igual.
const CREDIT_BUDGET_MS = 45000;
const CREDIT_NO_RESEND_MS = 30000;
const CREDIT_BEFORE_READ_MS = 10000; // tope de la lectura del saldo PREVIO (si no llega, se envía igual: como siempre sin `before`)
const _BUDGET_OVER = Symbol('budget-over');
function _mkBudget(totalMs, noResendMs) {
  const b = { over: false, noSend: false };
  let t1 = null, t2 = null;
  b.p = new Promise((res) => { t1 = setTimeout(() => { b.over = true; b.noSend = true; res(_BUDGET_OVER); }, totalMs); });
  t2 = setTimeout(() => { b.noSend = true; }, noResendMs);
  b.end = () => { clearTimeout(t1); clearTimeout(t2); };
  return b;
}
const _within = (budget, promise) => Promise.race([promise, budget.p]);
function _capped(promise, ms, fallback) {
  let t = null;
  return Promise.race([promise, new Promise((res) => { t = setTimeout(() => res(fallback), ms); })]).finally(() => clearTimeout(t));
}
async function _readBalanceForVerify(username, attempts = 3, budget = null) {
  // #161: ShowUsers es la llamada más frágil (502 del proxy con respuestas grandes). Hasta 3
  // intentos (0 / 1,5 / 3 s) antes de dar el saldo por ilegible.
  for (let i = 0; i < attempts; i++) {
    if (budget && (budget.over || LOGIN_COOLING)) return null; // #240b: sin tiempo o sin login posible → saldo ilegible, ya
    if (i > 0) await new Promise(r => setTimeout(r, 1500 * i));
    try {
      const r = budget ? await _within(budget, lookupUserOrError(username)) : await lookupUserOrError(username);
      if (r === _BUDGET_OVER) return null;
      if (r.status === 'found' && r.user && Number.isFinite(Number(r.user.balance))) return Number(r.user.balance);
      if (r.status === 'not_found') return null; // la API respondió: no hay saldo que leer
    } catch (_) {}
  }
  return null;
}
// #226: `minStable` = lecturas "saldo sin cambios" necesarias para dar la operación por NO aplicada. Por defecto 2 (lo de siempre);
// solo el retiro del motor de mudanza (`opts.strictUnclear`) pide 4 tras un timeout / corte.
async function _verifyMoneyByBalance(username, before, expectedDelta, label, minStable = 2, budget = null) {
  if (before === null || before === undefined) return 'unknown';
  let stableReads = 0;
  // #159: 6 lecturas en ~40 s (2,5 · 3 · 5 · 8 · 10 · 12 s). Con el proxy intermitente, 3
  // lecturas en 8 s casi siempre caían todas y la operación quedaba "ambigua" sin motivo.
  const waits = [2500, 3000, 5000, 8000, 10000, 12000];
  for (let i = 0; i < waits.length; i++) {
    if (budget) { // #240b (solo regalos): contra el presupuesto; con el login en enfriamiento el saldo no se va a poder leer → se corta
      if (budget.over || LOGIN_COOLING) return 'unknown';
      if (await _within(budget, new Promise(r => setTimeout(r, waits[i]))) === _BUDGET_OVER) return 'unknown';
    } else await new Promise(r => setTimeout(r, waits[i]));
    const after = await _readBalanceForVerify(username, 3, budget);
    if (after === null) continue;
    const delta = after - before;
    // #240b: tolerancia 1% (mín. $1) pero nunca más de la mitad del monto: con un monto de $1 o menos, un saldo SIN cambios
    // quedaba dentro de la tolerancia y se daba por "confirmado" (igual que en VIPCARGAS).
    const tol = Math.min(Math.max(1, Math.abs(expectedDelta) * 0.01), Math.abs(expectedDelta) / 2);
    if (Math.abs(delta - expectedDelta) <= tol) {
      console.warn(`✅ [verify-saldo] ${label} ${username}: CONFIRMADO por saldo (${before} → ${after}, esperado ${expectedDelta >= 0 ? '+' : ''}${expectedDelta})`);
      return 'confirmed';
    }
    if (Math.abs(delta) <= 0.5) { stableReads++; if (stableReads >= minStable) { console.warn(`ℹ️ [verify-saldo] ${label} ${username}: saldo sin cambios (${before}) → NO se aplicó`); return 'not_applied'; } continue; }
    console.warn(`⚠️ [verify-saldo] ${label} ${username}: saldo cambió distinto a lo esperado (${before} → ${after}, esperado ${expectedDelta}) → AMBIGUO`);
    return 'unknown';
  }
  return 'unknown';
}
const _AMBIGUOUS_MSG = (label, why) => `JUGAYGANA no confirmó ${label} (${why}) y no se pudo verificar por saldo. NO reintentar a ciegas: VERIFICAR el saldo del cliente en JUGAYGANA antes de repetir la operación.`;

async function creditUserBalance(username, amount, jugayganaUserId = null, opts = {}) {
  const budget = _mkBudget(CREDIT_BUDGET_MS, CREDIT_NO_RESEND_MS); // #240b
  try { return await _creditUserBalanceRun(username, amount, jugayganaUserId, opts, budget); }
  finally { budget.end(); }
}
async function _creditUserBalanceRun(username, amount, jugayganaUserId, opts, budget) {
  console.log(`💰 Cargando $${amount} a ${username} (individual_bonus)${jugayganaUserId ? ' [usando ID guardado]' : ''}`);

  const ok = await _within(budget, ensureSession());
  if (ok !== true) return { success: false, error: 'No hay sesión válida' }; // (o no llegó a tiempo: no se envió nada)

  // Si nos pasaron el jugayganaUserId desde la DB local, lo usamos directo y
  // nos salteamos el lookup. Esto evita el modo de falla "user not found"
  // por paginación de ShowUsers o por jerarquía de sub-agentes que el master
  // no ve en su tree (causa documentada del bug "carga sí, bonus no" en
  // determinados usuarios específicos). Si no viene ID, fallback al lookup
  // tradicional para mantener compatibilidad con cualquier caller legacy.
  let childId = jugayganaUserId;
  if (!childId) {
    const userInfo = await _within(budget, getUserInfoByName(username));
    if (userInfo === _BUDGET_OVER) return { success: false, error: 'No se pudo buscar el usuario en JUGAYGANA a tiempo' }; // no se envió nada
    if (!userInfo) return { success: false, error: 'Usuario no encontrado' };
    childId = userInfo.id;
  }

  const amountCents = Math.round(parseFloat(amount) * 100);

  // Builders re-evaluables (SESSION_TOKEN puede cambiar entre intentos si
  // renovamos la sesión a mitad de camino).
  const buildBody = () => toFormUrlEncoded({
    action: 'DepositMoney',
    token: SESSION_TOKEN,
    childid: childId,
    amount: amountCents,
    currency: 'ARS',
    deposit_type: 'individual_bonus'
  });
  const buildHeaders = () => {
    const h = {};
    if (SESSION_COOKIE) h.Cookie = SESSION_COOKIE;
    return h;
  };

  // #151: hasta 3 intentos, pero SOLO se reenvía cuando es SEGURO (la API
  // rechazó con JSON, o el saldo verificado no se movió). Ante HTML/timeout se
  // verifica por saldo; si no se puede confirmar, se corta con ambiguous:true.
  const before = await _capped(_readBalanceForVerify(username, 3, budget), CREDIT_BEFORE_READ_MS, null);
  // #161: si el saldo previo no se pudo leer (ShowUsers caído) se ENVÍA igual: DepositMoney
  // va por id y suele andar aunque ShowUsers falle (14/09: 18 cargas OK con ShowUsers en
  // 502). Bloquear acá (#159) dejaba sin ruleta/bonos/reembolsos a todos. Sin `before`, un
  // envío que falle sin respuesta queda ambiguo (alerta) — es el caso raro, no el común.
  if (before === null) console.warn(`⚠️ creditUserBalance(${username}, $${amount}): sin saldo previo (ShowUsers no responde) — se envía igual`);
  let lastError = 'desconocido';
  let dubious = false; // algún intento sin respuesta clara
  // #240b: salida por PRESUPUESTO agotado. Con algún intento sin respuesta clara (aunque el saldo se haya visto sin cambios: pudo
  // aplicarse tarde) o con un envío todavía en vuelo ⇒ AMBIGUO. Solo si todo fueron rechazos explícitos ⇒ fallo común.
  const _budgetOut = () => {
    if (dubious) {
      const msg = _AMBIGUOUS_MSG(`el crédito de $${amount}`, `${errToString(lastError)}; se agotó el tiempo de la operación`);
      console.error(`🛑 creditUserBalance(${username}, $${amount}) AMBIGUO — tiempo agotado: ${msg}`);
      return { success: false, ambiguous: true, error: msg };
    }
    console.error(`❌ creditUserBalance(${username}, $${amount}) tiempo agotado sin envíos dudosos. Último error: ${errToString(lastError)}`);
    return { success: false, error: lastError };
  };

  for (let attempt = 1; attempt <= 3; attempt++) {
    if (budget.over || (attempt > 1 && budget.noSend)) return _budgetOut(); // #240b: no se empieza un envío sin tiempo para verlo terminar
    // #240 (PARTE 0 de la auditoría fase2-t4): la sesión pudo invalidarse en el intento anterior → se renueva ANTES de enviar
    // (si no se puede, en este intento no se envió nada: fallo limpio).
    if (!SESSION_TOKEN) {
      const renewed = await _within(budget, ensureSession());
      if (renewed === _BUDGET_OVER) return _budgetOut();
      if (!renewed) return { success: false, error: 'No se pudo renovar la sesión' };
    }
    let outcome = 'fail'; // 'fail' = la API dijo que no (reintento seguro) | 'ambiguous'
    try {
      const resp = await _within(budget, client.post('', buildBody(), { headers: buildHeaders() }));
      if (resp === _BUDGET_OVER) { // #240b: el envío sigue en vuelo y no hay más tiempo → no se sabe
        dubious = true; lastError = 'sin respuesta de JUGAYGANA dentro del tiempo de la operación';
        return _budgetOut();
      }
      const data = parsePossiblyWrappedJson(resp.data);
      // Solo un OBJETO JSON con success:false o con `error` prueba que la API RECHAZÓ.
      const isRejection = !!data && typeof data === 'object' && !data.success && (data.success === false || data.error != null);

      // ⚠️ #240: el HTML se evalúa ANTES que la sesión: isSessionError() también devuelve true para HTML, y renovar + reenviar
      // ahí era un reenvío A CIEGAS de un DepositMoney que pudo haberse procesado (pago doble). HTML = AMBIGUO: se
      // verifica por saldo y recién con "saldo sin cambios" se reenvía. La sesión se invalida igual (por si el HTML era
      // la pantalla de login de una sesión vencida): la lectura de saldo y el reintento salen con sesión nueva.
      if (isHtmlBlocked(data)) {
        lastError = 'JUGAYGANA respondió HTML/Cloudflare';
        outcome = 'ambiguous';
        invalidateSession();
      } else if (data && data.success) {
        if (attempt > 1) console.log(`✅ creditUserBalance(${username}) OK en intento ${attempt}/3`);
        else console.log(`✅ creditUserBalance(${username}) OK`);
        _reportCashier(data, 'bonus', username, amount);
        return { success: true, data: data };
      } else if (!isRejection) {
        // Cuerpo vacío, texto plano de un proxy, null u objeto sin `success`/`error`: no prueba que NO se procesó → AMBIGUO.
        lastError = `respuesta sin formato reconocible de JUGAYGANA (${typeof data === 'string' ? JSON.stringify(data.slice(0, 80)) : safeJson(data).slice(0, 80)})`;
        outcome = 'ambiguous';
        console.error(`❌ creditUserBalance(${username}) intento ${attempt}/3: ${lastError}`);
      } else if (isSessionError(data, resp.status)) {
        // JSON que dice "token/sesión inválida": la API RECHAZÓ (no procesó) → renovar y reintentar en el próximo intento es seguro.
        console.error(`🔄 creditUserBalance(${username}) intento ${attempt}: sesión inválida, renovando...`);
        lastError = 'Sesión inválida en JUGAYGANA';
        invalidateSession();
        outcome = 'fail';
      } else {
        lastError = (data && (data.error || data.message)) || lastError || 'API Error';
        console.error(`❌ creditUserBalance(${username}) intento ${attempt}/3 rechazado por la API: ${typeof data === 'string' ? data.slice(0,200) : JSON.stringify(data).slice(0,200)}`);
        outcome = 'fail';
      }
    } catch (err) {
      lastError = err.message;
      outcome = 'ambiguous';
      console.error(`❌ creditUserBalance(${username}) intento ${attempt}/3 excepción: ${err.message} (code=${err.code || 'n/a'})`);
    }

    if (outcome === 'ambiguous') {
      dubious = true;
      const v = await _verifyMoneyByBalance(username, before, Number(amount), `crédito $${amount}`, 2, budget);
      if (v === 'confirmed') return { success: true, data: { verifiedByBalance: true }, verifiedByBalance: true };
      if (v === 'unknown') {
        const msg = _AMBIGUOUS_MSG(`el crédito de $${amount}`, lastError);
        console.error(`🛑 creditUserBalance(${username}, $${amount}) AMBIGUO — sin reintento: ${msg}`);
        return { success: false, ambiguous: true, error: msg };
      }
      // not_applied → reintentar es seguro… salvo que el primer envío se aplique TARDE (lo mostró la prueba real de Sorteos en VIPCARGAS:
      // corte sin respuesta + crédito aplicado 30 s después ⇒ el reintento también entra = pago doble). `opts.noRetryAfterAmbiguous`
      // (#225e, opcional; lo usan los premios de sorteos): en vez de reenviar corta como AMBIGUO. Sin la opción, igual que siempre.
      if (opts && opts.noRetryAfterAmbiguous) {
        const msg = _AMBIGUOUS_MSG(`el crédito de $${amount}`, lastError);
        console.error(`🛑 creditUserBalance(${username}, $${amount}) sin respuesta clara y saldo sin cambios — NO se reenvía (noRetryAfterAmbiguous): ${msg}`);
        return { success: false, ambiguous: true, error: msg };
      }
    }

    if (attempt < 3 && SESSION_TOKEN) { // sesión recién invalidada (rechazo JSON de sesión / HTML ya verificado) → el reintento no espera
      const backoffMs = 2000 * attempt;
      await _within(budget, new Promise(r => setTimeout(r, backoffMs)));
    }
  }

  console.error(`❌ creditUserBalance(${username}, $${amount}) AGOTÓ 3 intentos. Último error: ${lastError}`);
  return { success: false, error: lastError };
}

// ============================================
// DEPÓSITO NORMAL (deposit_type: deposit)
// ============================================

async function depositToUser(username, amount, description = '', jugayganaUserId = null) {
  console.log(`💰 Depositando $${amount} a ${username}${jugayganaUserId ? ` (jgId ${jugayganaUserId})` : ''}`);

  const ok = await ensureSession();
  if (!ok) return { success: false, error: 'No hay sesión válida' };

  let userInfo;

  if (jugayganaUserId) {
    // Bypass del lookup flaky de JUGAYGANA: si ya tenemos el ID guardado, lo usamos
    // directo y vamos derecho al DepositMoney. Evita el error "el usuario existe pero
    // no podemos confirmarlo ahora" cuando ShowUsers responde intermitente — que era
    // el punto de falla más común de la auto-carga.
    console.log(`✅ Usando jugayganaUserId guardado (${jugayganaUserId}) — sin lookup`);
    userInfo = { id: jugayganaUserId };
  } else {
    // Lookup tri-estado: distinguir "no existe" (crear) de "error de API" (NO crear).
    // Si la API responde con timeout/502/HTML, el usuario probablemente SÍ existe
    // pero no podemos confirmarlo — intentar CREATEUSER fallaría con "duplicado".
    let lookup = await lookupUserOrError(username);

    if (lookup.status === 'error') {
      console.error(`⚠️  depositToUser: no se pudo verificar ${username} en JUGAYGANA: ${lookup.error}`);
      return {
        success: false,
        error: `No se pudo verificar el usuario en la plataforma (${lookup.error}). Intentá de nuevo en unos minutos.`
      };
    }

    userInfo = lookup.user;

    // Solo intentamos crear si la API confirmó que NO existe.
    if (lookup.status === 'not_found') {
    console.log(`👤 Usuario no encontrado, creando: ${username}`);

    let createSuccess = false;
    let createError = '';
    // True cuando CREATEUSER nos confirma que el usuario YA existe — eso significa
    // que la lookup nos dio un falso negativo y debemos re-buscar en vez de fallar.
    let userAlreadyExists = false;

    for (let attempt = 1; attempt <= 3; attempt++) {
      console.log(`🔄 Intento ${attempt}/3 de crear usuario: ${username}`);
      const createResult = await createPlatformUser({
        username: username,
        password: 'asd123',
        userrole: 'player',
        currency: 'ARS'
      });

      if (createResult.success) {
        createSuccess = true;
        console.log(`✅ Usuario creado exitosamente en intento ${attempt}`);
        break;
      }

      createError = errToString(createResult.error);
      console.log(`❌ Intento ${attempt} falló: ${createError}`);

      // Si JUGAYGANA dice "user already existing" (o variantes), el usuario YA existe.
      // No es un error real: significa que nuestra lookup dio un falso negativo.
      // Salimos del loop y caemos al bloque de re-búsqueda — NO seguimos reintentando
      // CREATEUSER (cada reintento volvería a dar el mismo error).
      if (looksLikeAlreadyExists(createError)) {
        console.warn(`⚠️  CREATEUSER confirma que ${username} ya existe → la lookup dio falso negativo. Reintentando búsqueda...`);
        userAlreadyExists = true;
        break;
      }

      if (attempt < 3) {
        await new Promise(r => setTimeout(r, 2000 * attempt));
      }
    }

    // Si el usuario YA existía O lo acabamos de crear, esperamos a que aparezca en la búsqueda.
    if (createSuccess || userAlreadyExists) {
      console.log(`⏳ ${createSuccess ? 'Esperando a que el usuario esté disponible' : 'Re-buscando usuario que ya existía'}...`);
      for (let waitAttempt = 1; waitAttempt <= 5; waitAttempt++) {
        // En el primer intento no esperamos si el usuario ya existía — la lookup
        // anterior fue justo antes y puede haber cambiado el estado de la API.
        // En reintentos sí esperamos para dar tiempo a la propagación / replica lag.
        if (waitAttempt > 1 || createSuccess) {
          await new Promise(r => setTimeout(r, 1500));
        }
        const reLookup = await lookupUserOrError(username);
        if (reLookup.status === 'found') {
          userInfo = reLookup.user;
          console.log(`✅ Usuario encontrado después de ${waitAttempt} intento(s) de espera`);
          break;
        }
        if (reLookup.status === 'error') {
          console.warn(`⚠️  Re-lookup intento ${waitAttempt}/5: error transitorio (${reLookup.error}), seguimos reintentando`);
        }
      }
    }

    if (!userInfo) {
      // Mensaje más claro según el caso real, sin culpar al usuario.
      if (userAlreadyExists) {
        console.error(`❌ ${username} existe en JUGAYGANA pero no pudimos confirmarlo tras varios reintentos`);
        return {
          success: false,
          error: 'JUGAYGANA está respondiendo intermitente — el usuario existe pero no podemos confirmarlo ahora. Reintentá en 1-2 minutos.'
        };
      }
      console.error(`❌ No se pudo crear o encontrar el usuario después de múltiples intentos`);
      return { success: false, error: `No se pudo crear el usuario: ${createError}. Por favor, intente nuevamente.` };
    }
    }
  }

  try {
    const amountCents = Math.round(parseFloat(amount) * 100);

    const body = toFormUrlEncoded({
      action: 'DepositMoney',
      token: SESSION_TOKEN,
      childid: userInfo.id,
      amount: amountCents,
      currency: 'ARS',
      deposit_type: 'deposit',
      description: description || 'Depósito desde Sala de Juegos'
    });

    const headers = {};
    if (SESSION_COOKIE) headers.Cookie = SESSION_COOKIE;

    // #151: saldo ANTES (ya lo trajo el lookup) para verificar ante HTML/timeout.
    const _before = Number.isFinite(Number(userInfo && userInfo.balance)) ? Number(userInfo.balance) : await _readBalanceForVerify(username);
    if (_before === null) console.warn(`⚠️ depositToUser(${username}, $${amount}): sin saldo previo (ShowUsers no responde) — se envía igual`); // #161
    let resp;
    try {
      resp = await client.post('', body, { headers });
    } catch (netErr) {
      const v = await _verifyMoneyByBalance(username, _before, Number(amount), `carga $${amount}`);
      if (v === 'confirmed') return { success: true, data: { verifiedByBalance: true }, verifiedByBalance: true };
      if (v === 'not_applied') return { success: false, error: `Sin respuesta de JUGAYGANA (${netErr.message}); la carga NO entró — se puede reintentar.` };
      return { success: false, ambiguous: true, error: _AMBIGUOUS_MSG(`la carga de $${amount}`, netErr.message) };
    }

    let data = parsePossiblyWrappedJson(resp.data);
    if (isHtmlBlocked(data)) {
      const v = await _verifyMoneyByBalance(username, _before, Number(amount), `carga $${amount}`);
      if (v === 'confirmed') return { success: true, data: { verifiedByBalance: true }, verifiedByBalance: true };
      if (v === 'not_applied') return { success: false, error: 'JUGAYGANA temporalmente no disponible (HTML/Cloudflare); la carga NO entró. Reintentá en 1-2 min.' };
      return { success: false, ambiguous: true, error: _AMBIGUOUS_MSG(`la carga de $${amount}`, 'HTML/Cloudflare') };
    }

    // Detectar sesión inválida y reintentar una vez (la API rechazó: reenviar es seguro)
    if (isSessionError(data, resp.status)) {
      console.error('🔄 depositToUser: sesión inválida detectada, renovando...');
      invalidateSession();
      const renewed = await ensureSession();
      if (!renewed) return { success: false, error: 'No se pudo renovar la sesión' };
      const retryUserInfo = await getUserInfoByName(username);
      if (!retryUserInfo) return { success: false, error: 'Usuario no encontrado tras renovar sesión' };
      const retryBody = toFormUrlEncoded({
        action: 'DepositMoney',
        token: SESSION_TOKEN,
        childid: retryUserInfo.id,
        amount: amountCents,
        currency: 'ARS',
        deposit_type: 'deposit',
        description: description || 'Depósito desde Sala de Juegos'
      });
      const retryHeaders = {};
      if (SESSION_COOKIE) retryHeaders.Cookie = SESSION_COOKIE;
      // #201: el reintento también puede PROCESARSE y cortar la conexión → mismo trato que el primer envío
      // (antes caía al catch general y devolvía un rechazo común: la mudanza lo tomaba como "no se hizo").
      let retryResp;
      try {
        retryResp = await client.post('', retryBody, { headers: retryHeaders });
      } catch (netErr2) {
        const v = await _verifyMoneyByBalance(username, _before, Number(amount), `carga $${amount}`);
        if (v === 'confirmed') return { success: true, data: { verifiedByBalance: true }, verifiedByBalance: true };
        if (v === 'not_applied') return { success: false, error: `Sin respuesta de JUGAYGANA (${netErr2.message}); la carga NO entró — se puede reintentar.` };
        return { success: false, ambiguous: true, error: _AMBIGUOUS_MSG(`la carga de $${amount}`, netErr2.message + ' tras renovar sesión') };
      }
      data = parsePossiblyWrappedJson(retryResp.data);
      if (isHtmlBlocked(data)) {
        const v = await _verifyMoneyByBalance(username, _before, Number(amount), `carga $${amount}`);
        if (v === 'confirmed') return { success: true, data: { verifiedByBalance: true }, verifiedByBalance: true };
        if (v === 'not_applied') return { success: false, error: 'JUGAYGANA temporalmente no disponible (HTML/Cloudflare); la carga NO entró. Reintentá en 1-2 min.' };
        return { success: false, ambiguous: true, error: _AMBIGUOUS_MSG(`la carga de $${amount}`, 'HTML/Cloudflare tras renovar sesión') };
      }
    }

    console.log("📩 Resultado DepositMoney:", JSON.stringify(data));

    if (data && (data.success || data.transfer_id || data.transferId)) {
      _reportCashier(data, 'deposit', username, amount);
      return { success: true, data };
    } else {
      console.error(`❌ depositToUser(${username}, $${amount}): API respondió sin success. data=${JSON.stringify(data)}`);
      return { success: false, error: (data && (data.error || data.message)) || 'API Error' };
    }
  } catch (err) {
    console.error(`❌ depositToUser(${username}, $${amount}) excepción: ${err.message} (code=${err.code || 'n/a'})`);
    return { success: false, error: err.message };
  }
}

// ============================================
// RETIRO (WithdrawMoney)
// ============================================

// #226 — `opts.strictUnclear` (lo pasa SOLO el motor de mudanza, src/services/platform.js; sin la opción el comportamiento es
// EXACTAMENTE el de siempre para todos los retiros): (a) una respuesta 200 que no es un OK ni un OBJETO con rechazo explícito
// (`success:false` / `error`) —cuerpo vacío, texto de un proxy, null— no prueba que el retiro NO se hizo: se verifica por saldo
// en vez de darla por rechazo limpio; (b) tras un timeout / corte se exigen 4 lecturas de saldo sin cambios (no 2) para dar el
// retiro por no hecho (el origen pudo quedar procesando y aplicarlo tarde).
async function withdrawFromUser(username, amount, description = '', jugayganaUserId = null, opts = {}) {
  const _strict = !!(opts && opts.strictUnclear);
  console.log(`💸 Retirando $${amount} de ${username}${jugayganaUserId ? ` (jgId ${jugayganaUserId})` : ''}`);

  const ok = await ensureSession();
  if (!ok) return { success: false, error: 'No hay sesión válida' };

  // #161: con el id guardado se saltea el lookup (ShowUsers), igual que depositToUser.
  // Un ShowUsers en 502 dejaba TODOS los retiros en "no se pudo verificar el usuario".
  let lookup = jugayganaUserId
    ? { status: 'found', user: { id: jugayganaUserId } }
    : await lookupUserOrError(username);
  if (jugayganaUserId) console.log(`✅ Usando jugayganaUserId guardado (${jugayganaUserId}) — sin lookup`);

  if (lookup.status === 'error') {
    console.error(`⚠️  withdrawFromUser: no se pudo verificar ${username} en JUGAYGANA: ${lookup.error}`);
    return {
      success: false,
      error: `No se pudo verificar el usuario en la plataforma (${lookup.error}). Intentá de nuevo en unos minutos.`
    };
  }

  let userInfo = lookup.user;

  if (lookup.status === 'not_found') {
    console.log(`👤 Usuario no encontrado, creando: ${username}`);

    let createSuccess = false;
    let createError = '';
    // True cuando CREATEUSER nos confirma que el usuario YA existe — eso significa
    // que la lookup nos dio un falso negativo y debemos re-buscar en vez de fallar.
    let userAlreadyExists = false;

    for (let attempt = 1; attempt <= 3; attempt++) {
      console.log(`🔄 Intento ${attempt}/3 de crear usuario: ${username}`);
      const createResult = await createPlatformUser({
        username: username,
        password: 'asd123',
        userrole: 'player',
        currency: 'ARS'
      });

      if (createResult.success) {
        createSuccess = true;
        console.log(`✅ Usuario creado exitosamente en intento ${attempt}`);
        break;
      }

      createError = typeof createResult.error === 'string'
        ? createResult.error
        : (createResult.error?.message || JSON.stringify(createResult.error) || 'Error desconocido');
      console.log(`❌ Intento ${attempt} falló: ${createError}`);

      // Si JUGAYGANA dice "user already existing", el usuario YA existe — la
      // lookup dio falso negativo. Salir del loop y re-buscar (mismo patrón
      // que depositToUser).
      const errLower = createError.toLowerCase();
      if (errLower.includes('already exist') || errLower.includes('already existing') ||
          errLower.includes('duplicate') || errLower.includes('ya existe')) {
        console.warn(`⚠️  CREATEUSER confirma que ${username} ya existe → la lookup dio falso negativo. Reintentando búsqueda...`);
        userAlreadyExists = true;
        break;
      }

      if (attempt < 3) {
        await new Promise(r => setTimeout(r, 2000 * attempt));
      }
    }

    if (createSuccess || userAlreadyExists) {
      console.log(`⏳ ${createSuccess ? 'Esperando a que el usuario esté disponible' : 'Re-buscando usuario que ya existía'}...`);
      for (let waitAttempt = 1; waitAttempt <= 5; waitAttempt++) {
        if (waitAttempt > 1 || createSuccess) {
          await new Promise(r => setTimeout(r, 1500));
        }
        const reLookup = await lookupUserOrError(username);
        if (reLookup.status === 'found') {
          userInfo = reLookup.user;
          console.log(`✅ Usuario encontrado después de ${waitAttempt} intento(s) de espera`);
          break;
        }
        if (reLookup.status === 'error') {
          console.warn(`⚠️  Re-lookup intento ${waitAttempt}/5: error transitorio (${reLookup.error}), seguimos reintentando`);
        }
      }
    }

    if (!userInfo) {
      if (userAlreadyExists) {
        console.error(`❌ ${username} existe en JUGAYGANA pero no pudimos confirmarlo tras varios reintentos`);
        return {
          success: false,
          error: 'JUGAYGANA está respondiendo intermitente — el usuario existe pero no podemos confirmarlo ahora. Reintentá en 1-2 minutos.'
        };
      }
      console.error(`❌ No se pudo crear o encontrar el usuario después de múltiples intentos`);
      return { success: false, error: `No se pudo crear el usuario: ${createError}. Por favor, intente nuevamente.` };
    }
  }

  try {
    const amountCents = Math.round(parseFloat(amount) * 100);

    const body = toFormUrlEncoded({
      action: 'WithdrawMoney',
      token: SESSION_TOKEN,
      childid: userInfo.id,
      amount: amountCents,
      currency: 'ARS',
      description: description || 'Retiro desde Sala de Juegos'
    });

    const headers = {};
    if (SESSION_COOKIE) headers.Cookie = SESSION_COOKIE;

    // #151: saldo ANTES para verificar ante HTML/timeout (retiro = delta negativo).
    const _before = Number.isFinite(Number(userInfo && userInfo.balance)) ? Number(userInfo.balance) : await _readBalanceForVerify(username);
    if (_before === null) console.warn(`⚠️ withdrawFromUser(${username}, $${amount}): sin saldo previo (ShowUsers no responde) — se envía igual`); // #161
    let resp;
    try {
      resp = await client.post('', body, { headers });
    } catch (netErr) {
      const v = await _verifyMoneyByBalance(username, _before, -Number(amount), `retiro $${amount}`, _strict ? 4 : 2);
      if (v === 'confirmed') return { success: true, data: { verifiedByBalance: true }, verifiedByBalance: true };
      if (v === 'not_applied') return { success: false, error: `Sin respuesta de JUGAYGANA (${netErr.message}); el retiro NO se descontó — se puede reintentar.` };
      return { success: false, ambiguous: true, error: _AMBIGUOUS_MSG(`el retiro de $${amount}`, netErr.message) };
    }

    let data = parsePossiblyWrappedJson(resp.data);
    if (isHtmlBlocked(data)) {
      const v = await _verifyMoneyByBalance(username, _before, -Number(amount), `retiro $${amount}`);
      if (v === 'confirmed') return { success: true, data: { verifiedByBalance: true }, verifiedByBalance: true };
      if (v === 'not_applied') return { success: false, error: 'JUGAYGANA temporalmente no disponible (HTML/Cloudflare); el retiro NO se descontó. Reintentá en 1-2 min.' };
      return { success: false, ambiguous: true, error: _AMBIGUOUS_MSG(`el retiro de $${amount}`, 'HTML/Cloudflare') };
    }
    // #226 (solo `opts.strictUnclear`): respuesta sin formato reconocible = DUDOSA -> se verifica por saldo.
    const _okLike = (d) => !!(d && (d.success || d.transfer_id || d.transferId));
    const _isRejection = (d) => !!d && typeof d === 'object' && !d.success && (d.success === false || d.error != null);
    const _unclear = (d) => _strict && !_okLike(d) && !_isRejection(d);
    const _unclearOutcome = async (d, extra) => {
      let shown = ''; try { shown = (typeof d === 'string' ? JSON.stringify(d.slice(0, 80)) : String(JSON.stringify(d)).slice(0, 80)); } catch (_) { shown = '?'; }
      const v = await _verifyMoneyByBalance(username, _before, -Number(amount), `retiro $${amount}`);
      if (v === 'confirmed') return { success: true, data: { verifiedByBalance: true }, verifiedByBalance: true };
      if (v === 'not_applied') return { success: false, error: 'JUGAYGANA respondió sin un formato reconocible; se verificó por saldo y el retiro NO se descontó — se puede reintentar.' };
      return { success: false, ambiguous: true, error: _AMBIGUOUS_MSG(`el retiro de $${amount}`, `respuesta sin formato reconocible de JUGAYGANA (${shown})${extra || ''}`) };
    };
    // Se evalúa ANTES que la sesión (renovar + reenviar ante una respuesta dudosa sería un reenvío a ciegas).
    if (_unclear(data)) return await _unclearOutcome(data, '');

    // Detectar sesión inválida y reintentar una vez (la API rechazó: reenviar es seguro)
    if (isSessionError(data, resp.status)) {
      console.error('🔄 withdrawFromUser: sesión inválida detectada, renovando...');
      invalidateSession();
      const renewed = await ensureSession();
      if (!renewed) return { success: false, error: 'No se pudo renovar la sesión' };
      const retryUserInfo = await getUserInfoByName(username);
      if (!retryUserInfo) return { success: false, error: 'Usuario no encontrado tras renovar sesión' };
      const retryBody = toFormUrlEncoded({
        action: 'WithdrawMoney',
        token: SESSION_TOKEN,
        childid: retryUserInfo.id,
        amount: amountCents,
        currency: 'ARS',
        description: description || 'Retiro desde Sala de Juegos'
      });
      const retryHeaders = {};
      if (SESSION_COOKIE) retryHeaders.Cookie = SESSION_COOKIE;
      // #201: el reintento también puede PROCESARSE y cortar la conexión → mismo trato que el primer envío
      // (antes caía al catch general y devolvía un rechazo común: la mudanza lo tomaba como "no se hizo").
      let retryResp;
      try {
        retryResp = await client.post('', retryBody, { headers: retryHeaders });
      } catch (netErr2) {
        const v = await _verifyMoneyByBalance(username, _before, -Number(amount), `retiro $${amount}`, _strict ? 4 : 2);
        if (v === 'confirmed') return { success: true, data: { verifiedByBalance: true }, verifiedByBalance: true };
        if (v === 'not_applied') return { success: false, error: `Sin respuesta de JUGAYGANA (${netErr2.message}); el retiro NO se descontó — se puede reintentar.` };
        return { success: false, ambiguous: true, error: _AMBIGUOUS_MSG(`el retiro de $${amount}`, netErr2.message + ' tras renovar sesión') };
      }
      data = parsePossiblyWrappedJson(retryResp.data);
      if (isHtmlBlocked(data)) {
        const v = await _verifyMoneyByBalance(username, _before, -Number(amount), `retiro $${amount}`);
        if (v === 'confirmed') return { success: true, data: { verifiedByBalance: true }, verifiedByBalance: true };
        if (v === 'not_applied') return { success: false, error: 'JUGAYGANA temporalmente no disponible (HTML/Cloudflare); el retiro NO se descontó. Reintentá en 1-2 min.' };
        return { success: false, ambiguous: true, error: _AMBIGUOUS_MSG(`el retiro de $${amount}`, 'HTML/Cloudflare tras renovar sesión') };
      }
      if (_unclear(data)) return await _unclearOutcome(data, ' tras renovar sesión'); // #226
    }

    console.log("📩 Resultado WithdrawMoney:", JSON.stringify(data));

    if (data && (data.success || data.transfer_id || data.transferId)) {
      _reportCashier(data, 'withdraw', username, amount);
      return { success: true, data };
    } else {
      console.error(`❌ withdrawFromUser(${username}, $${amount}): API respondió sin success. data=${JSON.stringify(data)}`);
      return { success: false, error: (data && (data.error || data.message)) || 'API Error' };
    }
  } catch (err) {
    console.error(`❌ withdrawFromUser(${username}, $${amount}) excepción: ${err.message} (code=${err.code || 'n/a'})`);
    return { success: false, error: err.message };
  }
}

// ============================================
// OBTENER MOVIMIENTOS SEMANALES (semana pasada: lunes a domingo)
// ============================================

function getLastWeekRangeArgentinaEpoch() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  const now = new Date();
  const parts = formatter.formatToParts(now);
  const yyyy = parts.find(p => p.type === 'year').value;
  const mm = parts.find(p => p.type === 'month').value;
  const dd = parts.find(p => p.type === 'day').value;

  // Fecha actual en Argentina
  const todayLocal = new Date(`${yyyy}-${mm}-${dd}T00:00:00-03:00`);
  
  // Día de la semana (0 = domingo, 1 = lunes, etc.)
  const dayOfWeek = todayLocal.getDay();
  
  // Días desde el lunes de esta semana
  const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  
  // Lunes de esta semana
  const thisMonday = new Date(todayLocal.getTime() - daysSinceMonday * 24 * 60 * 60 * 1000);
  
  // Lunes de la semana pasada (7 días antes)
  const lastMonday = new Date(thisMonday.getTime() - 7 * 24 * 60 * 60 * 1000);
  
  // Domingo de la semana pasada (6 días después del lunes pasado)
  const lastSunday = new Date(lastMonday.getTime() + 6 * 24 * 60 * 60 * 1000);

  const mondayParts = formatter.formatToParts(lastMonday);
  const sundayParts = formatter.formatToParts(lastSunday);

  const from = new Date(`${mondayParts.find(p => p.type === 'year').value}-${mondayParts.find(p => p.type === 'month').value}-${mondayParts.find(p => p.type === 'day').value}T00:00:00-03:00`);
  const to = new Date(`${sundayParts.find(p => p.type === 'year').value}-${sundayParts.find(p => p.type === 'month').value}-${sundayParts.find(p => p.type === 'day').value}T23:59:59-03:00`);

  return {
    fromEpoch: Math.floor(from.getTime() / 1000),
    toEpoch: Math.floor(to.getTime() / 1000),
    fromDateStr: `${mondayParts.find(p => p.type === 'year').value}-${mondayParts.find(p => p.type === 'month').value}-${mondayParts.find(p => p.type === 'day').value}`,
    toDateStr: `${sundayParts.find(p => p.type === 'year').value}-${sundayParts.find(p => p.type === 'month').value}-${sundayParts.find(p => p.type === 'day').value}`
  };
}

async function getUserNetLastWeek(username) {
  const ok = await ensureSession();
  if (!ok) return { success: false, error: 'No hay sesión válida' };

  if (!SESSION_PARENT_ID) {
    return { success: false, error: 'No se pudo obtener Admin ID' };
  }

  try {
    const { fromEpoch, toEpoch, fromDateStr, toDateStr } = getLastWeekRangeArgentinaEpoch();

    console.log(`📊 Consultando movimientos semanales de ${username}: ${fromDateStr} a ${toDateStr}`);

    const body = toFormUrlEncoded({
      action: 'ShowUserTransfersByAgent',
      token: SESSION_TOKEN,
      page: 1,
      pagesize: 200,
      fromtime: fromEpoch,
      totime: toEpoch,
      username: username,
      userrole: 'player',
      direct: 'False',
      childid: SESSION_PARENT_ID
    });

    const headers = {};
    if (SESSION_COOKIE) headers.Cookie = SESSION_COOKIE;

    const resp = await client.post('', body, { headers });

    let data = parsePossiblyWrappedJson(resp.data);
    if (isHtmlBlocked(data)) {
      return { success: false, error: 'JUGAYGANA temporalmente no disponible (HTML/Cloudflare). Reintentá en 1-2 min.' };
    }

    const totalDepositsCents = Number(data?.total_deposits || 0);
    const totalWithdrawsCents = Number(data?.total_withdraws || 0);
    const netCents = totalDepositsCents - totalWithdrawsCents;

    const totalDeposits = totalDepositsCents / 100;
    const totalWithdraws = totalWithdrawsCents / 100;
    const net = netCents / 100;

    console.log(`📊 ${username} semana pasada: Depósitos=$${totalDeposits}, Retiros=$${totalWithdraws}, Neto=$${net}`);

    return {
      success: true,
      net: Number(net.toFixed(2)),
      totalDeposits: Number(totalDeposits.toFixed(2)),
      totalWithdraws: Number(totalWithdraws.toFixed(2)),
      fromEpoch,
      toEpoch,
      fromDateStr,
      toDateStr
    };
  } catch (err) {
    console.error('❌ Error en getUserNetLastWeek:', err.message);
    return { success: false, error: err.message };
  }
}

// ============================================
// OBTENER MOVIMIENTOS MENSUALES (mes pasado completo)
// ============================================

function getLastMonthRangeArgentinaEpoch() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  const now = new Date();
  const parts = formatter.formatToParts(now);
  const yyyy = parseInt(parts.find(p => p.type === 'year').value);
  const mm = parseInt(parts.find(p => p.type === 'month').value);

  // Mes pasado
  let lastMonth = mm - 1;
  let lastMonthYear = yyyy;
  if (lastMonth === 0) {
    lastMonth = 12;
    lastMonthYear = yyyy - 1;
  }

  // Último día del mes pasado
  const lastDayOfLastMonth = new Date(lastMonthYear, lastMonth, 0).getDate();

  const from = new Date(`${lastMonthYear}-${String(lastMonth).padStart(2, '0')}-01T00:00:00-03:00`);
  const to = new Date(`${lastMonthYear}-${String(lastMonth).padStart(2, '0')}-${lastDayOfLastMonth}T23:59:59-03:00`);

  return {
    fromEpoch: Math.floor(from.getTime() / 1000),
    toEpoch: Math.floor(to.getTime() / 1000),
    fromDateStr: `${lastMonthYear}-${String(lastMonth).padStart(2, '0')}-01`,
    toDateStr: `${lastMonthYear}-${String(lastMonth).padStart(2, '0')}-${lastDayOfLastMonth}`
  };
}

// Mes calendario EN CURSO en ART: día 1 00:00 → HOY 23:59:59.
// Lo usa el sistema de rangos de reembolso (pérdida del mes que define bronce/plata/oro).
function getCurrentMonthToDateRangeArgentinaEpoch() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  const now = new Date();
  const parts = formatter.formatToParts(now);
  const yyyy = parts.find(p => p.type === 'year').value;
  const mm = parts.find(p => p.type === 'month').value;
  const dd = parts.find(p => p.type === 'day').value;

  const from = new Date(`${yyyy}-${mm}-01T00:00:00-03:00`);
  const to = new Date(`${yyyy}-${mm}-${dd}T23:59:59-03:00`);

  return {
    fromEpoch: Math.floor(from.getTime() / 1000),
    toEpoch: Math.floor(to.getTime() / 1000),
    fromDateStr: `${yyyy}-${mm}-01`,
    toDateStr: `${yyyy}-${mm}-${dd}`
  };
}

// Mes-a-la-fecha del mes al que pertenece dateStr ('YYYY-MM-DD', fecha ART):
// día 1 de ese mes 00:00 → dateStr 23:59:59. Lo usa el reclamo semanal para
// calcular el rango con la pérdida del mes al que pertenece la semana reembolsada.
function getMonthToDateRangeForDateArgentina(dateStr) {
  const [yyyy, mm, dd] = String(dateStr).split('-');

  const from = new Date(`${yyyy}-${mm}-01T00:00:00-03:00`);
  const to = new Date(`${yyyy}-${mm}-${dd}T23:59:59-03:00`);

  return {
    fromEpoch: Math.floor(from.getTime() / 1000),
    toEpoch: Math.floor(to.getTime() / 1000),
    fromDateStr: `${yyyy}-${mm}-01`,
    toDateStr: `${yyyy}-${mm}-${dd}`
  };
}

async function getUserNetLastMonth(username) {
  const ok = await ensureSession();
  if (!ok) return { success: false, error: 'No hay sesión válida' };

  if (!SESSION_PARENT_ID) {
    return { success: false, error: 'No se pudo obtener Admin ID' };
  }

  try {
    const { fromEpoch, toEpoch, fromDateStr, toDateStr } = getLastMonthRangeArgentinaEpoch();

    console.log(`📊 Consultando movimientos mensuales de ${username}: ${fromDateStr} a ${toDateStr}`);

    const body = toFormUrlEncoded({
      action: 'ShowUserTransfersByAgent',
      token: SESSION_TOKEN,
      page: 1,
      pagesize: 500,
      fromtime: fromEpoch,
      totime: toEpoch,
      username: username,
      userrole: 'player',
      direct: 'False',
      childid: SESSION_PARENT_ID
    });

    const headers = {};
    if (SESSION_COOKIE) headers.Cookie = SESSION_COOKIE;

    const resp = await client.post('', body, { headers });

    let data = parsePossiblyWrappedJson(resp.data);
    if (isHtmlBlocked(data)) {
      return { success: false, error: 'JUGAYGANA temporalmente no disponible (HTML/Cloudflare). Reintentá en 1-2 min.' };
    }

    const totalDepositsCents = Number(data?.total_deposits || 0);
    const totalWithdrawsCents = Number(data?.total_withdraws || 0);
    const netCents = totalDepositsCents - totalWithdrawsCents;

    const totalDeposits = totalDepositsCents / 100;
    const totalWithdraws = totalWithdrawsCents / 100;
    const net = netCents / 100;

    console.log(`📊 ${username} mes pasado: Depósitos=$${totalDeposits}, Retiros=$${totalWithdraws}, Neto=$${net}`);

    return {
      success: true,
      net: Number(net.toFixed(2)),
      totalDeposits: Number(totalDeposits.toFixed(2)),
      totalWithdraws: Number(totalWithdraws.toFixed(2)),
      fromEpoch,
      toEpoch,
      fromDateStr,
      toDateStr
    };
  } catch (err) {
    console.error('❌ Error en getUserNetLastMonth:', err.message);
    return { success: false, error: err.message };
  }
}

// ============================================
// ChangePassword - Cambiar contraseña de usuario en JUGAYGANA
// Usa la API de usuario (jugaygana44.bet/api/app/) con multipart/form-data
// y el token del propio usuario (no el token admin).
// ============================================

const APP_API_URL = process.env.JUGAYGANA_APP_API_URL || 'https://jugaygana44.bet/api/app/';

async function changeUserPassword(username, currentPassword, newPassword) {
  if (!currentPassword) {
    console.warn(`[changeUserPassword] Contraseña actual no disponible para ${username} (reset por teléfono). No se puede sincronizar sin contraseña actual.`);
    return { success: false, error: 'Contraseña actual requerida para autenticarse en la API de JUGAYGANA' };
  }

  // Cliente dedicado para la API de usuario (jugaygana44.bet/api/app/)
  const appClient = axios.create({
    baseURL: APP_API_URL,
    timeout: 20000,
    httpsAgent,
    proxy: false,
    validateStatus: () => true,
    maxRedirects: 0,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'application/json, text/plain, */*',
      'Origin': 'https://jugaygana44.bet',
      'Referer': 'https://jugaygana44.bet/user/password',
      'Accept-Language': 'es-419,es;q=0.9'
    }
  });

  try {
    // Paso 1: Login como el usuario para obtener SU token
    const loginForm = new FormData();
    loginForm.append('action', 'LOGIN');
    loginForm.append('username', username);
    loginForm.append('password', currentPassword);

    console.log(`[changeUserPassword] Paso 1: login como ${username} en ${APP_API_URL}`);
    const loginResp = await appClient.post('', loginForm, {
      headers: loginForm.getHeaders()
    });

    const loginData = parsePossiblyWrappedJson(loginResp.data);
    if (isHtmlBlocked(loginData)) {
      return { success: false, error: 'JUGAYGANA no respondió bien al login (HTML/Cloudflare). Reintentá en 1-2 min.' };
    }

    const userToken = loginData?.token || loginData?.data?.token;
    if (!userToken) {
      const errMsg = loginData?.message || loginData?.error || JSON.stringify(loginData);
      console.error(`[changeUserPassword] Login fallido para ${username}: ${errMsg}`);
      return { success: false, error: `Login fallido: ${errMsg}` };
    }

    console.log(`[changeUserPassword] Login OK para ${username}, procediendo a cambiar contraseña`);

    // Paso 2: Cambiar contraseña usando el token del usuario
    const changeForm = new FormData();
    changeForm.append('action', 'ChangePassword');
    changeForm.append('token', userToken);
    changeForm.append('password', currentPassword);
    changeForm.append('newpassword', newPassword);

    const changeResp = await appClient.post('', changeForm, {
      headers: changeForm.getHeaders()
    });

    const changeData = parsePossiblyWrappedJson(changeResp.data);
    if (isHtmlBlocked(changeData)) {
      return { success: false, error: 'JUGAYGANA no respondió bien al cambio de contraseña (HTML/Cloudflare). Reintentá en 1-2 min.' };
    }

    if (changeData?.success) {
      console.log(`✅ Contraseña cambiada en JUGAYGANA para: ${username}`);
      return { success: true };
    }

    const errMsg = changeData?.message || changeData?.error || JSON.stringify(changeData);
    console.error(`❌ Error al cambiar contraseña en JUGAYGANA para ${username}: ${errMsg}`);
    return { success: false, error: errMsg };
  } catch (err) {
    console.error('❌ Error en changeUserPassword JUGAYGANA:', err.message);
    return { success: false, error: err.message };
  }
}

// ============================================
// Exportar funciones
// ============================================

module.exports = {
  getLoginHealth,
  lookupUserOrError,
  logProxyIP,
  ensureSession,
  loginAndGetToken,
  createPlatformUser,
  getUserInfoByName,
  checkUserExists,
  syncUserToPlatform,
  getUserNetYesterday,
  getUserNetLastWeek,
  getUserNetLastMonth,
  checkClaimedToday,
  creditUserBalance,
  depositToUser,
  withdrawFromUser,
  changeUserPassword,
  getYesterdayRangeArgentinaEpoch,
  getLastWeekRangeArgentinaEpoch,
  getLastMonthRangeArgentinaEpoch,
  getCurrentMonthToDateRangeArgentinaEpoch,
  getMonthToDateRangeForDateArgentina,
  /** Normaliza a string cualquier `.error` devuelto por este cliente (evita "[object Object]"). */
  errToString,
  /** #155: callback({balance, opAmount, opKind, username, at}) con el saldo del cajero tras cada operación de plata. */
  setCashierBalanceHook,
  /** Returns the current session token, or null if no session is active. */
  getSessionToken: () => SESSION_TOKEN,
  /** Returns the current session cookie string, or null if no session is active. */
  getSessionCookie: () => SESSION_COOKIE
};