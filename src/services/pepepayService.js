/**
 * Servicio PEPEPAY (banco con API) — TERCER banco, paralelo a hgcash y Finpro (#243).
 * Doc oficial: "API Externa — Documentación de integración (API básica)" v1.16.0 (30/11/2026),
 * PDF que pasó el owner (2026-12-11). Lo que la doc no aclara está marcado como DECISIÓN.
 *
 * A diferencia de Finpro, este servicio NO tiene estado global ni lee env/SSM: las cuentas se
 * cargan SOLO desde el panel (server.js, Config['pepepayAccounts'], cifradas) y CADA llamada
 * recibe `ctx` = { key, clientId, clientSecret, baseUrl } de UNA cuenta puntual. Así nunca se
 * opera con una cuenta que no es la que corresponde (un pago hecho por A se consulta con A).
 *
 * Auth (doc §2): OAuth 2.0 Client Credentials. `POST /api/auth/login` con client_id +
 * client_secret + grant_type → access_token (expires_in 3600 s). Cada endpoint protegido lleva
 * `Authorization: Bearer`, `x-client-id`, `x-client-secret` y `Accept`. El token se cachea por
 * credencial y se renueva cuando le quedan < 120 s o ante un 401 (una sola vez).
 *
 * Qué se usa (etapa 1, cargas entrantes):
 *   • Webhook `TRANSFER` (doc §6): cada movimiento de la cuenta, `sign` '+' entrante / '-' saliente,
 *     `status` APPROVED | PENDING | REJECTED, `from` = { cvu, fullname, cuit } del originante.
 *     Firma `X-Webhook-Signature-V2` = HMAC-SHA256 hex de "{X-Webhook-Timestamp}.{cuerpo crudo}"
 *     (timestamp en MILISEGUNDOS). DECISIÓN: se EXIGE la V2 (la V1 no tiene marca de tiempo y
 *     permitiría reenviar un aviso viejo), con 5 min de margen.
 *   • Consultas: `GET /api/users/whoami` (CVU, alias, titular de la cuenta), `/users/balance`,
 *     `/users/wallet`, `/users/historical` (filtro `txid` = COELSA, `origin_id`, `type[]`) y
 *     `/users/historical/{id}?type=`.
 * Etapa 2 (retiros, todavía NO): `GET /api/transfers/verify-account/{account}` + `POST
 * /api/transfers/execute` con `origin_id` (≤ 22 alfanuméricos; repetido ⇒ 409
 * E_ORIGIN_ID_DUPLICATE, no paga dos veces) + webhook `TRANSFER_OUTCOME`. La consulta de estado
 * `GET /api/transfers/{bank_reference}` está DEPRECADA (410): el respaldo es el historial por
 * `origin_id`. Ante timeout / 5xx en una transferencia NO se reintenta a ciegas (lo pide la doc).
 *
 * ⚠️ Nunca loguear ni devolver client_secret / token / secreto del webhook: los helpers solo
 * exponen los últimos 4 caracteres.
 */

const axios = require('axios');
const crypto = require('crypto');
const logger = require('../utils/logger');

const DEFAULT_BASE_URL = 'https://api.pepepay.com.ar';
const TOKEN_RENEW_MARGIN_SEC = 120;
const DEFAULT_TIMEOUT_MS = 20000;
const WEBHOOK_MAX_SKEW_MS = 5 * 60 * 1000;
const MOVEMENT_TYPES = ['INCOME', 'OUTCOME', 'COMMISSION', 'CARD_PAYMENT', 'PCT_PAYMENT', 'PCT_COLLECTION', 'PDS_PAYMENT', 'TAX'];

// ───────────────────────── contexto de cuenta ─────────────────────────
function normBaseUrl(u) {
  const v = String(u || '').trim().replace(/\/+$/, '');
  return v || DEFAULT_BASE_URL;
}
/** URL base válida: https, sin usuario/clave. '' = la de PEPEPAY. Devuelve null si no sirve. */
function validBaseUrl(u) {
  const v = String(u || '').trim().replace(/\/+$/, '');
  if (!v) return '';
  try {
    const p = new URL(v);
    if (p.protocol !== 'https:' || p.username || p.password || !p.hostname.includes('.')) return null;
    return v;
  } catch (_) { return null; }
}
function _cx(ctx) {
  const o = ctx && typeof ctx === 'object' ? ctx : {};
  const clientId = typeof o.clientId === 'string' ? o.clientId.trim() : '';
  const clientSecret = typeof o.clientSecret === 'string' ? o.clientSecret.trim() : '';
  return { key: o.key != null ? String(o.key) : null, clientId, clientSecret, baseUrl: normBaseUrl(o.baseUrl), ok: !!(clientId && clientSecret) };
}
function _keyTag(x) { return crypto.createHash('sha256').update(x.clientId + ':' + x.clientSecret + '|' + x.baseUrl).digest('hex').slice(0, 16); }

// ───────────────────────── diagnóstico (por instancia) ─────────────────────────
const _lastCalls = [];
function _logCall(entry) {
  _lastCalls.unshift(Object.assign({ at: new Date() }, entry));
  if (_lastCalls.length > 40) _lastCalls.length = 40;
}
function getDiag() {
  return {
    tokens: Array.from(_tokens.values()).map((t) => ({ acct: t.acct, secondsLeft: Math.max(0, Math.round((t.expiresAt - Date.now()) / 1000)) })),
    lastCalls: _lastCalls.slice(0, 25)
  };
}

// ───────────────────────── errores (doc §7) ─────────────────────────
// Cuerpo de error documentado: { code: 400, notify, message: { es, en } }. El código E_* del
// catálogo no tiene un campo fijo en el ejemplo → DECISIÓN: se busca un texto con forma E_XXX
// en los campos habituales (y en el mensaje).
function _errCode(d) {
  if (!d || typeof d !== 'object') return null;
  const cands = [d.code, d.error, d.error_code, d.errorCode, d.type, d.name,
    d.message && typeof d.message === 'object' ? d.message.code : null,
    d.data && typeof d.data === 'object' ? d.data.code : null,
    d.error && typeof d.error === 'object' ? d.error.code : null];
  for (const c of cands) if (typeof c === 'string' && /^E_[A-Z0-9_]{2,60}$/.test(c.trim())) return c.trim();
  const txt = [d.message && typeof d.message === 'object' ? (d.message.en || d.message.es) : d.message, typeof d.error === 'string' ? d.error : ''].join(' ');
  const m = /\bE_[A-Z0-9_]{2,60}\b/.exec(String(txt || ''));
  return m ? m[0] : null;
}
function _errMessage(d) {
  if (!d || typeof d !== 'object') return null;
  const m = d.message;
  if (m && typeof m === 'object') return String(m.es || m.en || '').trim() || null;
  if (typeof m === 'string' && m.trim()) return m.trim();
  if (typeof d.error === 'string' && d.error.trim()) return d.error.trim();
  if (d.error && typeof d.error === 'object') return String(d.error.es || d.error.en || d.error.message || '').trim() || null;
  return null;
}
const ERROR_TEXTS = {
  E_UNAUTHORIZED: 'PEPEPAY rechazó las credenciales (Client ID / Client Secret inválidos, deshabilitados o de otra credencial).',
  E_UNKNOWN_CLIENT: 'Faltan el Client ID o el Client Secret.',
  E_NOT_HEADERS: 'Faltan datos de autorización en el pedido (avisale al desarrollador).',
  E_UNKNOWN_GRANT_TYPE: 'Tipo de concesión desconocido (avisale al desarrollador).',
  E_USER_NOT_PRODUCTION_READY: 'La cuenta de PEPEPAY todavía NO está habilitada para producción: pediles el alta.',
  E_INSUFFICIENT_PERMISSIONS: 'La credencial no tiene permisos para esta operación: revisalo en PEPEPAY → Configuración de APIs.',
  E_API_IP_NOT_ALLOWED: 'PEPEPAY tiene una LISTA BLANCA de IPs y la IP de este servidor no está: pediles que la agreguen (o que saquen la lista).',
  E_ENDPOINT_DISABLED: 'Ese endpoint está deshabilitado para esta credencial en PEPEPAY.',
  E_MODULE_INACTIVE: 'El módulo no está activo en la cuenta de PEPEPAY.',
  E_BAD_REQUEST: 'PEPEPAY rechazó el pedido por mal formado (avisale al desarrollador).',
  E_VALIDATION_ERROR: 'PEPEPAY rechazó un dato del pedido (validación).',
  E_SAME_USE_ACCOUNT: 'No se puede transferir a la misma cuenta de origen.',
  E_ORIGIN_ID_TOO_LONG: 'El identificador propio de la operación es inválido (avisale al desarrollador).',
  E_ORIGIN_ID_DUPLICATE: 'PEPEPAY ya tiene una transferencia con este identificador: NO se repitió.',
  E_NOT_FOUND: 'PEPEPAY no encontró lo pedido.',
  E_USER_NOT_FOUND: 'PEPEPAY no encontró el usuario.',
  E_ACCOUNT_NOT_FOUND: 'La cuenta no existe en PEPEPAY.',
  E_WEBHOOK_CONFIG_NOT_FOUND: 'No hay webhook configurado en PEPEPAY.',
  E_ENDPOINT_DEPRECATED: 'Endpoint deprecado en PEPEPAY (avisale al desarrollador).',
  E_DESTINATION_NOT_ALLOWED: 'PEPEPAY no permite operar con ese destinatario.',
  E_DEFAULT: 'Error de PEPEPAY al procesar el pedido.',
  E_BANK_COMM_ERROR: 'PEPEPAY tuvo un error de comunicación con la red bancaria.',
  E_INTERNAL_ERROR: 'Error interno de PEPEPAY.'
};
/** Texto para el panel a partir de un resultado de `_request`. */
function describeError(r) {
  if (!r) return 'sin respuesta';
  if (r.network) return r.error === 'timeout' ? 'PEPEPAY no contestó a tiempo (timeout).' : `No se pudo conectar con PEPEPAY (${r.error || 'red'}).`;
  const known = r.code && ERROR_TEXTS[r.code];
  const base = known || r.message || (r.httpStatus ? `PEPEPAY respondió HTTP ${r.httpStatus}` : 'error');
  return `${base}${r.code ? ' (' + r.code + (r.httpStatus ? ', HTTP ' + r.httpStatus : '') + ')' : ''}`;
}

// ───────────────────────── request genérico ─────────────────────────
/**
 * Nunca tira. Devuelve { ok, httpStatus, body, data, code, message, error, network, ms }:
 *   `body` = JSON completo; `data` = body.data (lo útil); `ok` = 2xx Y `success !== false`.
 */
async function _request(method, path, { cx, body, query, headers, timeoutMs, kind } = {}) {
  const x = cx || _cx(null);
  const qs = query ? _qs(query) : '';
  const url = x.baseUrl + path + (qs ? '?' + qs : '');
  const h = Object.assign({ Accept: 'application/json' }, headers || {});
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const t0 = Date.now();
  let out;
  try {
    const resp = await axios({
      method, url, data: body, headers: h,
      timeout: Number(timeoutMs || DEFAULT_TIMEOUT_MS),
      validateStatus: () => true, maxRedirects: 0
    });
    const d = resp.data && typeof resp.data === 'object' ? resp.data : null;
    const http2xx = resp.status >= 200 && resp.status < 300;
    const ok = http2xx && !!d && d.success !== false;
    out = {
      ok, httpStatus: resp.status, body: d, data: d && d.data !== undefined ? d.data : null,
      code: ok ? null : _errCode(d), message: ok ? null : _errMessage(d),
      unparsed: !d, ms: Date.now() - t0
    };
    if (!ok) out.error = describeError(out);
  } catch (e) {
    out = { ok: false, httpStatus: 0, body: null, data: null, code: null, message: null, network: true, error: e && e.code === 'ECONNABORTED' ? 'timeout' : ((e && e.message) || 'red'), ms: Date.now() - t0 };
  }
  _logCall({ kind: kind || path, acct: x.key || null, method, path, ok: out.ok, httpStatus: out.httpStatus, code: out.code || null, error: out.ok ? null : String(out.error || '').slice(0, 160), ms: out.ms });
  return out;
}
/** Query string: arrays como `type[]=A&type[]=B` (lo que pide la doc). */
function _qs(q) {
  const parts = [];
  for (const k of Object.keys(q)) {
    const v = q[k];
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) { for (const it of v) parts.push(encodeURIComponent(k) + '[]=' + encodeURIComponent(String(it))); }
    else parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
  }
  return parts.join('&');
}

// ───────────────────────── token (OAuth client credentials) ─────────────────────────
const _tokens = new Map(); // keyTag → { token, expiresAt, acct }
async function getToken(ctx, { force } = {}) {
  const x = _cx(ctx);
  if (!x.ok) return { ok: false, error: 'Faltan el Client ID y el Client Secret de PEPEPAY.' };
  const tk = _keyTag(x);
  const hit = _tokens.get(tk);
  if (!force && hit && hit.expiresAt - Date.now() > TOKEN_RENEW_MARGIN_SEC * 1000) return { ok: true, token: hit.token, cached: true, expiresAt: hit.expiresAt };
  const r = await _request('POST', '/api/auth/login', { cx: x, body: { client_id: x.clientId, client_secret: x.clientSecret, grant_type: 'client_credentials' }, kind: 'auth/login' });
  const d = r.data || {};
  const tok = typeof d.access_token === 'string' && d.access_token ? d.access_token : null;
  if (!r.ok || !tok) return Object.assign({}, r, { ok: false, error: r.ok ? 'PEPEPAY respondió sin token.' : r.error });
  const expiresIn = Number(d.expires_in) > 0 ? Number(d.expires_in) : 3600;
  if (_tokens.size > 20) _tokens.clear();
  const entry = { token: tok, expiresAt: Date.now() + expiresIn * 1000, acct: x.key };
  _tokens.set(tk, entry);
  return { ok: true, token: tok, cached: false, expiresAt: entry.expiresAt };
}
function invalidateTokens() { _tokens.clear(); }
/** Llamada autenticada. Ante un 401 renueva el token y reintenta UNA vez (un 401 = no se procesó). */
async function _authed(method, path, ctx, opts) {
  const x = _cx(ctx);
  if (!x.ok) return { ok: false, httpStatus: 0, error: 'Faltan el Client ID y el Client Secret de PEPEPAY.' };
  const call = async (token) => _request(method, path, Object.assign({}, opts, { cx: x, headers: { Authorization: 'Bearer ' + token, 'x-client-id': x.clientId, 'x-client-secret': x.clientSecret } }));
  let t = await getToken(x);
  if (!t.ok) return Object.assign({}, t, { ok: false, error: 'token: ' + (t.error || 'falló') });
  let r = await call(t.token);
  if (r.httpStatus === 401) {
    t = await getToken(x, { force: true });
    if (t.ok) r = await call(t.token);
  }
  return r;
}

// ───────────────────────── helpers de datos ─────────────────────────
/**
 * Monto de PEPEPAY: número, o texto con punto DECIMAL ("1500.00", como en la doc). Cualquier otra forma ("1.500,00", "150.000")
 * devuelve null = monto ilegible (#243, auditoría: aceptar el formato argentino podía leer "150.000" como 150 000 en vez de 150, y
 * una asignación a mano desde la bandeja acredita el monto del movimiento).
 */
function parseAmount(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null;
  const s = String(v == null ? '' : v).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}
/** Código COELSA: 22 alfanuméricos con letras Y números (mismo criterio que la IA de comprobantes). */
function normCoelsa(v) {
  const s = String(v == null ? '' : v).trim().toUpperCase();
  return /^[A-Z0-9]{22}$/.test(s) && /[A-Z]/.test(s) && /\d/.test(s) ? s : null;
}
function _digits(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }
function _str(v, max) { const s = v == null ? '' : String(v).trim(); return s ? s.slice(0, max || 200) : null; }
/** CUIT/CUIL de 11 dígitos, o null. */
function _cuit(v) { const d = _digits(v); return d.length === 11 ? d : null; }
function _cvu(v) { const d = _digits(v); return d.length === 22 ? d : null; }

// ───────────────────────── operaciones (solo lectura en la etapa 1) ─────────────────────────
/** Datos de la cuenta autenticada: { ok, cvu, alias, holder, status, isSubaccount, cuit, email, raw }. */
async function whoami(ctx) {
  const r = await _authed('GET', '/api/users/whoami', ctx, { kind: 'users/whoami' });
  if (!r.ok) return r;
  const d = r.data && typeof r.data === 'object' ? r.data : {};
  const holder = [d.name, d.lastname].map((x) => String(x || '').trim()).filter(Boolean).join(' ') || null;
  return Object.assign(r, {
    cvu: _cvu(d.cvu), alias: _str(d.alias, 60), holder: holder ? holder.slice(0, 120) : null,
    status: _str(d.status, 30), isSubaccount: d.parent_user_id != null && d.parent_user_id !== '',
    // DECISIÓN: la doc no dice qué es `records`; se toma como CUIT/CUIL solo si son 11 dígitos.
    cuit: _cuit(d.records), email: _str(d.email, 120), isCommercial: d.is_commercial === true
  });
}
/** Saldo disponible: { ok, balance }. */
async function getBalance(ctx) {
  const r = await _authed('GET', '/api/users/balance', ctx, { kind: 'users/balance' });
  if (!r.ok) return r;
  const d = r.data && typeof r.data === 'object' ? r.data : {};
  const b = Number(d.balance);
  return Object.assign(r, { balance: Number.isFinite(b) ? b : null });
}
/** CVU, alias y estado de la billetera: { ok, cvu, alias, walletStatus }. */
async function getWallet(ctx) {
  const r = await _authed('GET', '/api/users/wallet', ctx, { kind: 'users/wallet' });
  if (!r.ok) return r;
  const d = r.data && typeof r.data === 'object' ? r.data : {};
  return Object.assign(r, { cvu: _cvu(d.cvu), alias: _str(d.alias, 60), walletStatus: _str(d.status, 20) });
}
function _normHistRow(t) {
  const o = t && typeof t === 'object' ? t : {};
  return {
    id: _str(o.id, 80), coelsaId: normCoelsa(o.coelsa_id || o.transaction_id), coelsaRaw: _str(o.coelsa_id || o.transaction_id, 80),
    originId: _str(o.origin_id, 40), description: _str(o.description, 200), type: _str(o.type, 30), sign: _str(o.sign, 2),
    createdAt: _str(o.created_at, 40), amount: parseAmount(o.amount), cvu: _cvu(o.cbu || o.cvu), name: _str(o.name || o.fullname, 120),
    cuit: _cuit(o.cuit), status: _str(o.status, 30), raw: o
  };
}
/**
 * Historial paginado (`/users/historical`). Filtros: `txid` (COELSA), `originId`, `types` (lista).
 * Devuelve { ok, rows, total, page, lastPage }.
 */
async function historical(ctx, { txid, originId, types, page, perPage } = {}) {
  const query = { page: Math.max(1, Number(page) || 1), perPage: Math.min(100, Math.max(1, Number(perPage) || 20)), orderBy: 'created_at' };
  if (txid) query.txid = String(txid).trim();
  if (originId) query.origin_id = String(originId).trim();
  const ty = (Array.isArray(types) ? types : (types ? [types] : MOVEMENT_TYPES)).map((x) => String(x).toUpperCase()).filter((x) => MOVEMENT_TYPES.includes(x));
  if (ty.length) query.type = ty;
  const r = await _authed('GET', '/api/users/historical', ctx, { query, kind: 'users/historical' });
  if (!r.ok) return r;
  const list = Array.isArray(r.data) ? r.data : [];
  const b = r.body || {};
  return Object.assign(r, { rows: list.map(_normHistRow), total: Number(b.total) || list.length, page: Number(b.page) || query.page, lastPage: Number(b.lastPage) || 1 });
}
/** Detalle de un movimiento por id (UUID) + tipo (obligatorio). { ok, row, from, to }. */
async function historicalDetail(ctx, { id, type } = {}) {
  const ty = String(type || '').toUpperCase();
  if (!id || !MOVEMENT_TYPES.includes(ty)) return { ok: false, httpStatus: 0, error: 'Falta el id del movimiento o el tipo (INCOME / OUTCOME / …).' };
  const r = await _authed('GET', '/api/users/historical/' + encodeURIComponent(String(id)), ctx, { query: { type: ty }, kind: 'users/historical/:id' });
  if (!r.ok) return r;
  const d = r.data && typeof r.data === 'object' ? r.data : {};
  const side = (s) => (s && typeof s === 'object' ? { cvu: _cvu(s.cbu || s.cvu), name: _str(s.name || s.fullname, 120), cuit: _cuit(s.cuit) } : null);
  return Object.assign(r, { row: _normHistRow(d), from: side(d.from), to: side(d.to) });
}

// ───────────────────────── webhooks: firma (doc §6) ─────────────────────────
function signWebhookV2(rawBody, secret, tsMs) {
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody == null ? '' : rawBody), 'utf8');
  const t = String(tsMs == null ? Date.now() : tsMs);
  const sig = crypto.createHmac('sha256', String(secret)).update(Buffer.concat([Buffer.from(t + '.', 'utf8'), body])).digest('hex');
  return { timestamp: t, signature: sig };
}
function _hexEqual(a, b) {
  const x = String(a || '').trim().toLowerCase().replace(/^sha256=/, '');
  const y = String(b || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(x) || !/^[0-9a-f]{64}$/.test(y)) return false;
  return crypto.timingSafeEqual(Buffer.from(x, 'hex'), Buffer.from(y, 'hex'));
}
/**
 * Verifica `X-Webhook-Signature-V2` contra una lista de { key, secret } (un secreto por cuenta).
 * Devuelve { ok, reason, key } — `key` = cuenta cuyo secreto firmó (así se sabe a qué cuenta
 * entró la transferencia). reason ∈ sin_secreto | sin_firma | sin_timestamp | timestamp_invalido |
 * timestamp_vencido | firma_invalida.
 */
function verifyWebhookSignature({ rawBody, timestamp, signatureV2, entries, maxSkewMs, now } = {}) {
  const list = (Array.isArray(entries) ? entries : []).filter((e) => e && typeof e.secret === 'string' && e.secret.length > 0);
  if (!list.length) return { ok: false, reason: 'sin_secreto', key: null };
  if (!signatureV2) return { ok: false, reason: 'sin_firma', key: null };
  const ts = String(timestamp == null ? '' : timestamp).trim();
  if (!ts) return { ok: false, reason: 'sin_timestamp', key: null };
  if (!/^\d{10,13}$/.test(ts)) return { ok: false, reason: 'timestamp_invalido', key: null };
  const tsMs = ts.length <= 10 ? Number(ts) * 1000 : Number(ts); // la doc dice milisegundos; se tolera segundos
  const skew = maxSkewMs == null ? WEBHOOK_MAX_SKEW_MS : Number(maxSkewMs);
  const nowMs = now == null ? Date.now() : Number(now);
  if (skew > 0 && Math.abs(nowMs - tsMs) > skew) return { ok: false, reason: 'timestamp_vencido', key: null, ageSec: Math.round((nowMs - tsMs) / 1000) };
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody == null ? '' : rawBody), 'utf8');
  const signed = Buffer.concat([Buffer.from(ts + '.', 'utf8'), body]);
  const hits = list.filter((e) => _hexEqual(signatureV2, crypto.createHmac('sha256', e.secret).update(signed).digest('hex')));
  if (!hits.length) return { ok: false, reason: 'firma_invalida', key: null };
  // Dos cuentas con el MISMO secreto: no se puede saber a cuál entró (el panel no lo deja guardar).
  if (hits.length > 1) return { ok: true, reason: null, key: null, ambiguousKey: true };
  return { ok: true, reason: null, key: hits[0].key != null ? hits[0].key : null };
}

// ───────────────────────── webhooks: payloads (doc §6) ─────────────────────────
/**
 * Normaliza un aviso. { eventId, type, timestamp, subaccountId, id, transactionId, coelsaId,
 * bankReference, description, sign, direction ('in'|'out'|null), createdAt, amount, amountRaw,
 * status, payer {cvu,name,cuit}, counterparty {cvu,name,cuit}, to {cvu,name,cuit}, raw }.
 *   • `payer` (solo entrantes) = `data.from`; si no viene, null (server.js lo completa con el detalle del historial).
 *   • `counterparty` = los de primer nivel; `to` = `data.to` (TRANSFER_OUTCOME).
 * DECISIÓN: la doc no dice si `transaction_id` es el código COELSA (el historial lo llama
 * `coelsa_id` y filtra por `txid` = "ID COELSA"); se toma como COELSA SOLO si tiene esa forma.
 */
function parseWebhook(body) {
  const b = body && typeof body === 'object' ? body : {};
  const d = b.data && typeof b.data === 'object' ? b.data : {};
  const side = (s) => (s && typeof s === 'object' ? { cvu: _cvu(s.cvu || s.cbu), name: _str(s.fullname || s.name, 120), cuit: _cuit(s.cuit) } : null);
  const top = { cvu: _cvu(d.cvu || d.cbu), name: _str(d.fullname || d.name, 120), cuit: _cuit(d.cuit) };
  const sign = _str(d.sign, 2);
  const direction = sign === '+' ? 'in' : (sign === '-' ? 'out' : null);
  const from = side(d.from);
  const fromUseful = from && (from.cvu || from.name || from.cuit);
  const sub = b.subaccount && typeof b.subaccount === 'object' ? _str(b.subaccount.id, 80) : (d.subaccount && typeof d.subaccount === 'object' ? _str(d.subaccount.id, 80) : null);
  return {
    eventId: _str(b.id, 120), type: (_str(b.type, 40) || '').toUpperCase() || null, timestamp: _str(b.timestamp, 40), subaccountId: sub,
    id: _str(d.id, 120), transactionId: _str(d.transaction_id, 80), coelsaId: normCoelsa(d.coelsa_id || d.transaction_id),
    bankReference: _str(d.bank_reference, 120), description: _str(d.description, 200),
    sign, direction, createdAt: _str(d.created_at, 40),
    amount: parseAmount(d.amount), amountRaw: d.amount != null ? String(d.amount).slice(0, 40) : null,
    status: (_str(d.status, 30) || '').toUpperCase() || null,
    // #243 (auditoría): el pagador sale SOLO de `data.from`. Los datos de primer nivel no están documentados como "la contraparte"
    // (en TRANSFER_OUTCOME son NUESTRA cuenta): tomarlos podía anotarle a un cliente NUESTRO nombre / CUIT (#152 y #242).
    payer: direction === 'in' && fromUseful ? from : null,
    counterparty: top, from: fromUseful ? from : null, to: side(d.to),
    raw: b
  };
}

module.exports = {
  DEFAULT_BASE_URL, MOVEMENT_TYPES, WEBHOOK_MAX_SKEW_MS, ERROR_TEXTS,
  normBaseUrl, validBaseUrl, getDiag, describeError,
  getToken, invalidateTokens,
  whoami, getBalance, getWallet, historical, historicalDetail,
  parseAmount, normCoelsa,
  signWebhookV2, verifyWebhookSignature, parseWebhook,
  _qs, _errCode, _errMessage, _cx
};
