/**
 * comprobanteAiService.js
 *
 * Lee una imagen de comprobante con Claude (vision) y devuelve los datos
 * estructurados: si es un comprobante, monto, N° de operación, CBU/alias origen,
 * banco y fecha. Lo usa el flujo de chat para detectar comprobantes reutilizados
 * y la auto-carga hgcash (matcheo contra el movimiento bancario).
 *
 * - Modelo por defecto: claude-opus-5 (desde 2026-08-27, WORKLOG #126; antes
 *   claude-haiku-4-5, que confundía CBU/CUIT con N° de operación y leía mal
 *   montos). Configurable con la env COMPROBANTE_AI_MODEL (ej. claude-sonnet-5
 *   si se quiere abaratar).
 * - Usa axios directo contra la API de Anthropic (mismo patrón que los clientes
 *   de JUGAYGANA) para no sumar dependencias nuevas.
 * - Salida ESTRUCTURADA (output_config.format = json_schema): la API garantiza
 *   un JSON válido con exactamente las claves pedidas — se acabó el "respuesta
 *   sin JSON parseable". parseJsonLoose queda como red de seguridad.
 * - Refusal fallback (beta server-side-fallback): si el modelo declinara la
 *   imagen, la API la reintenta sola en otro modelo. Si la org no tuviera la
 *   beta (HTTP 400), se reintenta UNA vez sin ella.
 * - Si NO está la ANTHROPIC_API_KEY (en process.env, cargada desde SSM en el
 *   bootstrap), isEnabled() devuelve false y el flujo de chat no hace nada
 *   (queda "dormido" sin romper).
 *
 * La key se lee en cada llamada (lazy), NO al require, porque los secrets se
 * cargan desde AWS SSM DESPUÉS del require (igual que JWT_SECRET).
 */
const axios = require('axios');
const logger = require('../utils/logger');

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const DEFAULT_MODEL = 'claude-opus-5';
const EFFORTS = ['low', 'medium', 'high'];

// Config en runtime desde el panel (sección "Config privada", WORKLOG #128).
// server.js la carga de Config['aiconfig'] al arrancar, cada 60 s y al guardar,
// y la inyecta con applyConfig(). Prioridad: panel > env/SSM > default.
let _cfg = {};
function applyConfig(cfg) {
  _cfg = (cfg && typeof cfg === 'object') ? cfg : {};
}

function getApiKey() {
  return (_cfg.apiKey && String(_cfg.apiKey).trim()) || process.env.ANTHROPIC_API_KEY || null;
}

function getModel() {
  return (_cfg.model && String(_cfg.model).trim()) || process.env.COMPROBANTE_AI_MODEL || DEFAULT_MODEL;
}

function getEffort() {
  return EFFORTS.includes(_cfg.effort) ? _cfg.effort : 'medium';
}

/** true si hay API key configurada y el panel no la apagó (la detección está activa). */
function isEnabled() {
  if (_cfg.enabled === false) return false;
  return !!getApiKey();
}

/** Resumen para el panel (sin exponer la key completa). */
function getEffectiveConfig() {
  const key = getApiKey();
  return {
    enabled: isEnabled(),
    model: getModel(),
    effort: getEffort(),
    apiKeySource: _cfg.apiKey ? 'panel' : (process.env.ANTHROPIC_API_KEY ? 'env' : 'ninguna'),
    apiKeyHint: key ? '••••' + String(key).slice(-4) : null,
    modelSource: _cfg.model ? 'panel' : (process.env.COMPROBANTE_AI_MODEL ? 'env' : 'default'),
    defaultModel: DEFAULT_MODEL,
    extraRules: _cfg.extraRules || ''
  };
}

// Construye el bloque de imagen para la API a partir del content del mensaje,
// que puede ser un data: URL (base64 inline) o un https:// URL (S3).
function buildImageBlock(content) {
  if (typeof content !== 'string' || !content) return null;
  if (content.startsWith('data:')) {
    const m = content.match(/^data:([\w\/+.-]+);base64,(.*)$/s);
    if (!m) return null;
    const mediaType = m[1];
    const data = m[2];
    // Sólo imágenes (no videos) — la API de visión no procesa video.
    if (!/^image\//.test(mediaType)) return null;
    return { type: 'image', source: { type: 'base64', media_type: mediaType, data } };
  }
  if (/^https:\/\//i.test(content)) {
    return { type: 'image', source: { type: 'url', url: content } };
  }
  return null;
}

// Rol + reglas de lectura. Va en `system` (estable → cacheable por prefijo).
const SYSTEM = [
  'Sos un verificador experto de comprobantes de pago/transferencia de Argentina (bancos,',
  'Mercado Pago, Ualá, Brubank, Naranja X, Personal Pay, Cuenta DNI, Lemon, Prex, etc.).',
  'Tu lectura se usa para detectar comprobantes reutilizados y para acreditar cargas',
  'automáticas, así que cada campo tiene que salir EXACTAMENTE como está impreso o null.',
  'Nunca inventes ni completes un dato que no se lea con claridad: null es mejor que un',
  'valor dudoso.',
  '',
  'CÓMO DISTINGUIR LOS NÚMEROS (esto es lo más importante):',
  '- CBU/CVU: SIEMPRE 22 dígitos seguidos (a veces separados en 2 bloques). NUNCA es el',
  '  número de operación.',
  '- CUIT/CUIL: 11 dígitos, formato XX-XXXXXXXX-X (ej. 30-71876498-6). Identifica a una',
  '  persona/empresa y se repite en muchas transferencias. NUNCA es el número de operación.',
  '- Alias: palabras separadas por puntos (ej. "campeon.13.mp"). NUNCA es el número de operación.',
  '- Número de cuenta / N° de tarjeta / N° de cliente: identifican una cuenta, NO una operación.',
  '- NÚMERO DE OPERACIÓN: identifica ESA transferencia puntual. Aparece con etiquetas como',
  '  "Número de operación", "N° de operación", "Nro. de comprobante", "N° de transacción",',
  '  "ID de transacción", "Referencia", "Código de operación", "N° de control", "Código de',
  '  transferencia", "Identificador". Suele tener entre 6 y 20 caracteres, puede mezclar letras',
  '  y números. Si el único número "de referencia" que ves es un CBU, CUIT o alias, o no hay',
  '  etiqueta clara, devolvé null (NO reemplaces con otro número).',
  '- CÓDIGO COELSA (ID de la transferencia en la red interbancaria): es OTRO dato, distinto del',
  '  número de operación, y muchos comprobantes traen LOS DOS. Son 22 caracteres que MEZCLAN',
  '  letras mayúsculas y números, todo junto (ej. "LOEJWV9JXE856Q18NQMD0G", "XJ8G7V957G41YMXDNEMPYR").',
  '  Aparece con etiquetas como "Código de identificación", "ID COELSA", "Coelsa ID", "ID de',
  '  transferencia", "Código de transacción", "Identificador de la operación", "N° de',
  '  transacción", o a veces sin etiqueta al pie. NO es un CBU/CVU (esos son 22 dígitos SIN',
  '  letras). Copialo carácter por carácter, sin espacios; cuidá O/0, I/1, S/5, B/8. Si el',
  '  comprobante trae un número de operación corto Y este código, van cada uno en su campo.',
  '  Si no hay un código así, null.',
  '',
  'ORIGEN vs DESTINO: el ORIGEN es quien ENVÍA/PAGA ("De:", "Cuenta origen", "Desde",',
  '"Pagador", "Ordenante"); el DESTINO es quien RECIBE ("Para:", "Destinatario",',
  '"Beneficiario", "A:", "Cuenta destino"). No los intercambies. En comprobantes de',
  'Mercado Pago/Ualá el que envía suele figurar arriba y el destinatario abajo.',
  '',
  'MONTO: el importe transferido como número (12500.50), sin símbolo, sin puntos de miles;',
  'la coma decimal argentina pasa a punto. Si hay varios importes (comisión, total), usá',
  'el importe transferido al destinatario.',
  '',
  'FECHA y HORA: tal cual están impresas, en campos separados ("fecha": "27/08/2026",',
  '"hora": "14:32:10"). Si la hora no aparece, hora = null.',
  '',
  'NO son comprobantes: capturas de errores, fotos de personas, memes, pantallas de juego,',
  'saldos de cuenta, listados de movimientos sin una transferencia puntual, fotos borrosas',
  'donde no se distingue una transferencia. En esos casos es_comprobante = false.'
].join('\n');

const USER_TEXT = [
  'Analizá esta imagen y completá el JSON con los datos del comprobante.',
  'Campos:',
  '- es_comprobante: true si es un comprobante de pago/transferencia puntual.',
  '- confianza: 0..1 de que la lectura general es correcta.',
  '- numero_operacion: el número de operación según las reglas (o null).',
  '- numero_operacion_etiqueta: el texto EXACTO de la etiqueta que acompaña a ese número en',
  '  la imagen (ej. "Número de operación", "Referencia", "ID de transacción"); null si no hay.',
  '- codigo_coelsa: el código COELSA de 22 letras y números según las reglas (o null).',
  '- monto: número, o null.',
  '- titular_origen: nombre de quien ENVÍA el dinero, o null.',
  '- cbu_origen: CBU/CVU o alias de la cuenta ORIGEN, o null.',
  '- titular_destino: nombre de quien RECIBE el dinero, o null.',
  '- cbu_destino: CBU/CVU o alias de la cuenta DESTINO, o null.',
  '- banco: banco o billetera desde la que se hizo el envío, o null.',
  '- fecha: fecha impresa, o null.',
  '- hora: hora impresa, o null.'
].join('\n');

// #242 CBU por DNI: SOLO cuando el llamador lo pide (`opts.payerDoc`, función prendida) se suman dos campos al pedido: el
// documento del que ENVÍA y el del que RECIBE, por separado. Sin `opts.payerDoc` el pedido es byte a byte el de siempre.
const USER_TEXT_DOCS = [
  USER_TEXT,
  '- documento_origen: CUIT, CUIL o DNI de quien ENVÍA el dinero (ordenante / pagador), tal cual está impreso. SOLO si figura',
  '  en el bloque del que envía o con un rótulo que deje claro que es suyo. Si no figura, si hay un solo documento y no queda',
  '  claro de quién es, o si dudás, null.',
  '- documento_destino: CUIT, CUIL o DNI de quien RECIBE el dinero (destinatario / beneficiario), con la misma regla; null si',
  '  no figura. Nunca repitas el mismo documento en los dos campos y nunca pongas el CUIT del banco o de la billetera.'
].join('\n');

const nullable = (t) => ({ anyOf: [{ type: t }, { type: 'null' }] });
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    es_comprobante: { type: 'boolean' },
    confianza: { type: 'number' },
    numero_operacion: nullable('string'),
    numero_operacion_etiqueta: nullable('string'),
    codigo_coelsa: nullable('string'),
    monto: nullable('number'),
    titular_origen: nullable('string'),
    cbu_origen: nullable('string'),
    titular_destino: nullable('string'),
    cbu_destino: nullable('string'),
    banco: nullable('string'),
    fecha: nullable('string'),
    hora: nullable('string')
  },
  required: ['es_comprobante', 'confianza', 'numero_operacion', 'numero_operacion_etiqueta', 'codigo_coelsa',
    'monto', 'titular_origen', 'cbu_origen', 'titular_destino', 'cbu_destino', 'banco', 'fecha', 'hora'],
  additionalProperties: false
};

const OUTPUT_SCHEMA_DOCS = {
  type: 'object',
  properties: Object.assign({}, OUTPUT_SCHEMA.properties, { documento_origen: nullable('string'), documento_destino: nullable('string') }),
  required: OUTPUT_SCHEMA.required.concat(['documento_origen', 'documento_destino']),
  additionalProperties: false
};

// #250 Pedir el comprobante completo: SOLO con `opts.looksReceipt` (función prendida) se suma un campo que distingue "es un
// comprobante que no se llega a leer" de "es cualquier otra imagen" (las dos dan es_comprobante=false). Sin la opción, el pedido
// es byte a byte el de siempre.
const USER_TEXT_LOOKS = [
  '- parece_comprobante: true si la imagen ES un comprobante o una pantalla de una transferencia / pago hecho desde un banco o',
  '  billetera, AUNQUE esté borrosa, cortada, tapada, sacada de lejos o le falten datos, y aunque por eso es_comprobante sea',
  '  false. También true si es el detalle o el listado de movimientos del banco donde se ve la transferencia enviada. false para',
  '  todo lo demás: capturas de esta app o del casino, errores, ayuda, juegos, saldo, chats, datos de una cuenta (CBU / alias)',
  '  sin una transferencia, documentos, personas, memes. Ante la duda, false.'
].join('\n');
function _withLooks(schema) {
  return {
    type: 'object',
    properties: Object.assign({}, schema.properties, { parece_comprobante: { type: 'boolean' } }),
    required: schema.required.concat(['parece_comprobante']),
    additionalProperties: false
  };
}

// Extrae el primer objeto JSON de un texto (tolera fences ```json ... ``` o texto suelto).
// Con salida estructurada casi nunca hace falta; queda como red de seguridad.
function parseJsonLoose(text) {
  if (!text || typeof text !== 'string') return null;
  let t = text.trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try { return JSON.parse(t); } catch (_) { /* seguir */ }
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    try { return JSON.parse(t.slice(start, end + 1)); } catch (_) { /* nada */ }
  }
  return null;
}

// #219 Código COELSA: 22 alfanuméricos con letras Y números (un CBU son 22 dígitos sin letras).
// Cualquier otra cosa → null (no se usa un código dudoso para buscar una transferencia).
function _normCoelsa(v) {
  const c = String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return (c.length === 22 && /[A-Z]/.test(c) && /\d/.test(c)) ? c : null;
}

function _str(v) { return (v === null || v === undefined || v === '') ? null : String(v).trim() || null; }

// Monto: acepta number o string con formato argentino ("12.500,50") por si el modelo
// devolviera texto en un fallback.
function _parseAmount(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) && v > 0 ? v : null;
  const n = Number(String(v).replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
  return isFinite(n) && n > 0 ? n : null;
}

async function _post(body, { withFallback }) {
  const headers = {
    'x-api-key': getApiKey(),
    'anthropic-version': ANTHROPIC_VERSION,
    'content-type': 'application/json'
  };
  const b = Object.assign({}, body);
  if (withFallback) {
    headers['anthropic-beta'] = FALLBACK_BETA;
    b.fallbacks = 'default';
  }
  return axios.post(ANTHROPIC_URL, b, { headers, timeout: 90000 });
}

/**
 * Analiza el content de un mensaje de imagen.
 * @returns {Promise<object>} { ok, isComprobante, confidence, operationNumber,
 *   operationLabel, coelsaCode, amount, originHolder, originCbu, destHolder, destCbu, bank,
 *   paymentDate, paymentTime, rawText, model } o { ok:false, error } si no se pudo analizar.
 */
async function analyzeComprobante(content, opts) {
  const wantDocs = !!(opts && opts.payerDoc === true); // #242
  const wantLooks = !!(opts && opts.looksReceipt === true); // #250
  const _schema = wantDocs ? OUTPUT_SCHEMA_DOCS : OUTPUT_SCHEMA, _text = wantDocs ? USER_TEXT_DOCS : USER_TEXT;
  const apiKey = getApiKey();
  if (!apiKey) return { ok: false, error: 'ANTHROPIC_API_KEY no configurada' };

  const imageBlock = buildImageBlock(content);
  if (!imageBlock) return { ok: false, error: 'Contenido no es una imagen analizable' };

  const model = getModel();
  const body = {
    model,
    // Con thinking adaptativo (default en Opus 5) los tokens de razonamiento
    // cuentan contra max_tokens → dejar aire; la salida útil son ~150 tokens.
    max_tokens: 4096,
    output_config: {
      effort: getEffort(),
      format: { type: 'json_schema', schema: wantLooks ? _withLooks(_schema) : _schema }
    },
    // Bloque 1 estable (cacheable); bloque 2 = reglas extra editables desde el
    // panel (van DESPUÉS del breakpoint de cache para no invalidarlo).
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }]
      .concat(_cfg.extraRules && String(_cfg.extraRules).trim()
        ? [{ type: 'text', text: 'REGLAS ADICIONALES DEL OPERADOR (prioritarias):\n' + String(_cfg.extraRules).trim().slice(0, 4000) }]
        : []),
    messages: [{
      role: 'user',
      content: [imageBlock, { type: 'text', text: wantLooks ? _text + '\n' + USER_TEXT_LOOKS : _text }]
    }]
  };

  try {
    let resp;
    try {
      resp = await _post(body, { withFallback: true });
    } catch (err) {
      // 400 = la org no tiene la beta de fallback (o el modelo no la acepta):
      // reintentar sin ella. Cualquier otro error sube al catch de afuera.
      if (err.response && err.response.status === 400) {
        logger.warn(`[comprobante-ai] 400 con fallback beta (${JSON.stringify(err.response.data).slice(0, 160)}) — reintento sin fallback`);
        resp = await _post(body, { withFallback: false });
      } else {
        throw err;
      }
    }

    const data = resp.data || {};
    if (data.stop_reason === 'refusal') {
      const why = data.stop_details && data.stop_details.explanation;
      return { ok: false, error: `La IA declinó analizar la imagen${why ? ': ' + String(why).slice(0, 120) : ''}` };
    }
    if (data.stop_reason === 'max_tokens') {
      logger.warn('[comprobante-ai] respuesta cortada por max_tokens');
    }

    // La respuesta trae content: [{type:'text', text:'...'}] (+ bloques thinking vacíos).
    const blocks = Array.isArray(data.content) ? data.content : [];
    const textBlock = blocks.find(b => b && b.type === 'text');
    const raw = textBlock ? textBlock.text : '';
    const parsed = parseJsonLoose(raw);
    if (!parsed) {
      logger.warn(`[comprobante-ai] respuesta sin JSON parseable: ${wantDocs ? '(no se registra: puede traer documentos)' : String(raw).slice(0, 200)}`);
      // #242: si se pidieron documentos, el texto crudo puede traerlos: no se devuelve (no se guarda un documento con la lectura).
      return { ok: false, error: 'Respuesta de IA sin JSON válido', rawText: wantDocs ? null : raw };
    }

    // #242: los documentos NO se guardan con la lectura (`rawText` va a la base): se devuelven aparte y se sacan del texto.
    let rawOut = raw, docs = null;
    if (wantDocs) {
      const _doc = (v) => ((typeof v === 'string' || (typeof v === 'number' && Number.isSafeInteger(v))) ? _str(v) : null); // texto o número entero; una lista, un objeto o un booleano no es un dato confiable
      docs = { originDoc: _doc(parsed.documento_origen), destDoc: _doc(parsed.documento_destino) };
      const clean = Object.assign({}, parsed); delete clean.documento_origen; delete clean.documento_destino;
      rawOut = JSON.stringify(clean);
    }

    return Object.assign(docs ? { payerDocs: docs } : {}, wantLooks ? { looksReceipt: parsed.parece_comprobante === true } : {}, {
      ok: true,
      isComprobante: !!parsed.es_comprobante,
      confidence: typeof parsed.confianza === 'number' ? parsed.confianza : 0,
      operationNumber: _str(parsed.numero_operacion),
      operationLabel: _str(parsed.numero_operacion_etiqueta),
      coelsaCode: _normCoelsa(parsed.codigo_coelsa), // #219
      amount: _parseAmount(parsed.monto),
      originHolder: _str(parsed.titular_origen),
      originCbu: _str(parsed.cbu_origen),
      destHolder: _str(parsed.titular_destino),
      destCbu: _str(parsed.cbu_destino),
      bank: _str(parsed.banco),
      paymentDate: _str(parsed.fecha),
      paymentTime: _str(parsed.hora),
      rawText: rawOut,
      model: data.model || model
    });
  } catch (err) {
    const detail = err.response
      ? `HTTP ${err.response.status} ${JSON.stringify(err.response.data).slice(0, 200)}`
      : err.message;
    logger.error(`[comprobante-ai] error analizando comprobante: ${detail}`);
    return { ok: false, error: detail };
  }
}

module.exports = { _docsRequest: { USER_TEXT_DOCS, OUTPUT_SCHEMA_DOCS, USER_TEXT, OUTPUT_SCHEMA }, isEnabled, analyzeComprobante, normCoelsa: _normCoelsa, getModel, getEffort, applyConfig, getEffectiveConfig, DEFAULT_MODEL, EFFORTS };
