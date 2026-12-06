'use strict';
/**
 * #242 CBU POR DNI — reglas PURAS (sin base, sin red). El bloque de server.js (entre `// ===== #242 CBU POR DNI` y
 * `// ===== fin #242 CBU POR DNI =====`) pone la base, las rutas y los enganches; acá vive TODO lo que decide.
 *
 * Qué hace la función: a los clientes cuyo DNI cae en un rango configurable (o que el staff marcó a mano) se les muestra un
 * CBU ESPECIAL, distinto del de todos y SIN carga automática. El resto ve exactamente lo de siempre.
 *
 * DE DÓNDE SALE EL DNI (regla del dueño: "siempre hay que agarrar el DNI sí o sí" y "que no confunda el DNI del que envía con
 * el del banco / titular"):
 *   · UNA sola normalización: `dniFromIdDoc(valor)` → el DNI (texto, sin ceros a la izquierda) o null. Ante la duda, null.
 *   · Fuentes y jerarquía: manual (admin general) > banco (`bank`) > comprobante leído por la IA (`comprobante`).
 *   · Solo se toma el documento del ORIGINANTE, de un campo que el proveedor define como tal (`docFromMovement`,
 *     `docFromComprobante`). Nunca se busca "un número de 8 dígitos" en texto libre.
 *   · Se descarta si coincide con un documento NUESTRO (titulares de nuestras cuentas, destinatario del mismo movimiento).
 *   · BANCO: solo transferencias ENTRANTES que el circuito automático vinculó con el comprobante que mandó ESE cliente
 *     (`chargeSource:'auto'`). Un vínculo hecho a mano (bandeja, carga manual) NO enseña DNI: ahí cae la plata de terceros.
 *   · COMPROBANTE: solo si es una transferencia HACIA nosotros (destino = un CBU/alias nuestro, leído), el origen NO es una
 *     cuenta nuestra y el ordenante no se llama como un titular nuestro. El comprobante de un PAGO que le hicimos al cliente
 *     (ordenante = nosotros) o de una transferencia entre terceros no enseña nada.
 *   · LÍMITE: el documento "por el banco" es el de QUIEN PAGÓ. Si a un cliente le carga siempre otra persona, queda el DNI de
 *     esa persona hasta que el admin general lo corrija (hay alerta cuando un documento distinto se repite, `OTHER_ALERT_AT`).
 */

const PERSON_PREFIXES = Object.freeze(['20', '23', '24', '27']); // CUIT/CUIL de persona física. 30/33/34 = empresa ⇒ sin DNI.
const DNI_MIN = 1000000;   // 7 dígitos
const DNI_MAX = 99999999;  // 8 dígitos
const SOURCE_RANK = Object.freeze({ comprobante: 1, bank: 2, manual: 3 });
const CBU_MODES = Object.freeze(['auto', 'special', 'normal']);
// Chequeo cruzado: si el MISMO DNI ya está en esta cantidad de OTRAS cuentas, no se le asigna solo a una más (señal de que se
// está tomando un documento equivocado: el nuestro, o el de un tercero que carga para varios). El admin general puede ponerlo a mano.
const SHARED_MAX = 3;
const OWN_DOCS_MAX = 30;
// Si a un cliente le llega este número de veces el MISMO documento distinto del guardado, se avisa al admin general: lo más
// probable es que el guardado sea el equivocado (el de un tercero que le cargó una vez).
const OTHER_ALERT_AT = 3;

// ───────────────────────────── CUIT / DNI ─────────────────────────────
/** Dígito verificador de un CUIT/CUIL de 11 dígitos (módulo 11). */
function cuitCheckOk(d11) {
  const d = String(d11 == null ? '' : d11);
  if (!/^\d{11}$/.test(d)) return false;
  const w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  let s = 0;
  for (let i = 0; i < 10; i++) s += Number(d[i]) * w[i];
  const r = 11 - (s % 11);
  const dv = r === 11 ? 0 : (r === 10 ? -1 : r); // 10 = no existe (a esa persona le dan prefijo 23 / 24)
  return dv === Number(d[10]);
}

function _dniOfDigits(d) {
  let n;
  if (d.length === 11) {
    if (!PERSON_PREFIXES.includes(d.slice(0, 2))) return null; // empresa u otro prefijo
    if (!cuitCheckOk(d)) return null;
    n = parseInt(d.slice(2, 10), 10);
  } else if (d.length === 7 || d.length === 8) {
    n = parseInt(d, 10);
  } else return null;
  if (!Number.isInteger(n) || n < DNI_MIN || n > DNI_MAX) return null;
  return String(n);
}

// Formas ACEPTADAS de un trozo numérico (cualquier otra ⇒ no se sabe qué es ⇒ null):
const _FORMS = [
  /^\d{7,8}$/,                                       // DNI corrido
  /^\d{1,2}\.\d{3}\.\d{3}$/,                         // DNI con puntos
  /^\d{11}$/,                                        // CUIT corrido
  /^\d{2}\s?[-\/.]?\s?\d{8}\s?[-\/.]?\s?\d$/,        // CUIT 20-12345678-9 / 20 12345678 9 / 20/12345678/9
  /^\d{2}\s?[-\/]?\s?\d{2}\.\d{3}\.\d{3}\s?[-\/]?\s?\d$/ // CUIT 20-12.345.678-9
];

/**
 * Normaliza un documento (CUIT, CUIL o DNI, con puntos / guiones / espacios / un rótulo alrededor) y devuelve SOLO el DNI
 * (texto de 7–8 dígitos, sin ceros a la izquierda) o null.
 *  · 11 dígitos con prefijo de persona (20/23/24/27) y verificador válido ⇒ los 8 del medio.
 *  · 11 dígitos de empresa (30/33/34) u otro prefijo, o verificador malo ⇒ null.
 *  · 7–8 dígitos ⇒ es un DNI tal cual.
 *  · Cualquier otro número en el mismo dato (CBU de 22, teléfono, 9 / 10 / 12+ dígitos), o dos documentos distintos ⇒ null.
 */
function dniFromIdDoc(v) {
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v) || v <= 0) return null;
    v = String(v);
  }
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || s.length > 60) return null;
  // Trozos numéricos: corridas de dígitos y separadores (. - / espacio) que empiezan y terminan en dígito.
  const chunks = s.match(/\d[\d.\-\/ ]*\d|\d/g);
  if (!chunks || !chunks.length) return null;
  const found = new Set();
  for (const c of chunks) {
    if (!_FORMS.some((re) => re.test(c))) return null; // un número que no es un documento reconocible ⇒ dato dudoso
    const dni = _dniOfDigits(c.replace(/\D/g, ''));
    if (!dni) return null;
    found.add(dni);
  }
  return found.size === 1 ? [...found][0] : null;
}

/** DNI para logs / notas: nunca en claro. */
function maskDni(dni) {
  const d = String(dni == null ? '' : dni).replace(/\D/g, '');
  if (d.length < 7) return '••••';
  return '••.•••.' + d.slice(-3);
}

function inRange(dni, desde, hasta) {
  const n = Number(dni), a = Number(desde), b = Number(hasta);
  if (!Number.isInteger(n) || !Number.isInteger(a) || !Number.isInteger(b)) return false;
  if (n < DNI_MIN || n > DNI_MAX) return false;
  return n >= a && n <= b;
}

// ───────────────────────────── CBU / alias / config ─────────────────────────────
/** CBU/CVU: 22 dígitos. `checksum` = los dos dígitos verificadores cierran (bloque de 8 y bloque de 14). */
function validateCbu(v) {
  const d = String(v == null ? '' : v).replace(/[\s.\-]/g, '');
  if (!/^\d{22}$/.test(d)) return { ok: false, digits: null, checksum: false };
  const dv = (digits, weights) => { let s = 0; for (let i = 0; i < weights.length; i++) s += Number(digits[i]) * weights[i]; return (10 - (s % 10)) % 10; };
  const b1 = d.slice(0, 8), b2 = d.slice(8);
  const c1 = dv(b1, [7, 1, 3, 9, 7, 1, 3]) === Number(b1[7]);
  const c2 = dv(b2, [3, 9, 7, 1, 3, 9, 7, 1, 3, 9, 7, 1, 3]) === Number(b2[13]);
  return { ok: true, digits: d, checksum: c1 && c2 };
}

/** Alias (6–20: letras, números, punto y guion). '' si no es válido. */
function normAlias(v) {
  const a = String(v == null ? '' : v).trim().toLowerCase();
  return /^[a-z0-9.\-]{6,20}$/.test(a) ? a : '';
}

function _cleanText(v, max) {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function _intOrNull(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/\./g, ''); // se acepta "40.000.000"
  return /^\d{7,8}$/.test(s) ? parseInt(s, 10) : null;
}

/**
 * Valida lo que manda el panel. Devuelve { ok:true, value, warnings } o { ok:false, error }.
 * `opts.taken` = CBU/CVU (solo dígitos) y `opts.takenAliases` = alias de las cuentas CON carga automática y del CBU de todos:
 * el CBU especial no puede ser ninguno de esos (tiene que ser OTRA cuenta).
 */
function parseConfig(body, opts) {
  const b = (body && typeof body === 'object' && !Array.isArray(body)) ? body : {};
  const o = opts || {};
  if (typeof b.enabled !== 'boolean') return { ok: false, error: 'Falta indicar si está activado (sí / no).' };
  const desde = _intOrNull(b.desde), hasta = _intOrNull(b.hasta);
  const cbuRaw = typeof b.cbu === 'string' ? b.cbu.trim() : '';
  const aliasRaw = typeof b.alias === 'string' ? b.alias.trim() : '';
  const titular = _cleanText(b.titular, 80), banco = _cleanText(b.banco, 60);
  const warnings = [];
  const value = { enabled: b.enabled, desde: null, hasta: null, cbu: '', alias: '', titular, banco, ownDocs: [] };

  // Documentos NUESTROS (titulares de nuestras cuentas): nunca son el DNI de un cliente.
  if (b.ownDocs !== undefined) {
    if (!Array.isArray(b.ownDocs)) return { ok: false, error: 'La lista de documentos propios no es válida.' };
    if (b.ownDocs.length > OWN_DOCS_MAX) return { ok: false, error: 'Máximo ' + OWN_DOCS_MAX + ' documentos propios.' };
    const seen = new Set();
    for (const x of b.ownDocs) {
      if (typeof x !== 'string' && typeof x !== 'number') return { ok: false, error: 'Un documento propio no es válido.' };
      const d = String(x).replace(/\D/g, '');
      if (!d) continue;
      if (d.length !== 11 && d.length !== 7 && d.length !== 8) return { ok: false, error: 'Documento propio "' + String(x).slice(0, 20) + '": tiene que ser un CUIT/CUIL (11 dígitos) o un DNI (7–8 dígitos).' };
      if (d.length === 11 && !cuitCheckOk(d)) return { ok: false, error: 'Documento propio "' + String(x).slice(0, 20) + '": el CUIT/CUIL no es válido (revisá los números).' };
      if (!seen.has(d)) { seen.add(d); value.ownDocs.push(d); }
    }
  }

  const anyRange = b.desde !== undefined && b.desde !== null && b.desde !== '';
  const anyRangeH = b.hasta !== undefined && b.hasta !== null && b.hasta !== '';
  if (anyRange || anyRangeH || b.enabled) {
    if (desde == null || hasta == null) return { ok: false, error: 'El rango de DNI va con dos números de 7 u 8 dígitos (desde y hasta), por ejemplo 40000000 y 60000000.' };
    if (desde < DNI_MIN || hasta > DNI_MAX) return { ok: false, error: 'El rango de DNI tiene que estar entre 1.000.000 y 99.999.999.' };
    if (desde > hasta) return { ok: false, error: '"Desde" no puede ser mayor que "hasta".' };
    value.desde = desde; value.hasta = hasta;
  }
  if (cbuRaw || b.enabled) {
    const c = validateCbu(cbuRaw);
    if (!c.ok) return { ok: false, error: 'El CBU/CVU especial tiene que tener 22 dígitos.' };
    if (!c.checksum && b.confirmChecksum !== true) return { ok: false, needsConfirm: 'checksum', error: 'Los dígitos verificadores de ese CBU/CVU no cierran: puede estar mal tipeado. Revisalo; si estás seguro de que es así, confirmá.' };
    if (!c.checksum) warnings.push('Se guardó un CBU/CVU cuyos dígitos verificadores no cierran (confirmado a mano).');
    if ((o.taken || []).some((t) => String(t || '').replace(/\D/g, '') === c.digits)) return { ok: false, error: 'Ese CBU/CVU ya es el de todos o el de una cuenta con carga automática (hgcash / Finpro). El CBU especial tiene que ser OTRA cuenta.' };
    value.cbu = c.digits;
  }
  if (aliasRaw) {
    const a = normAlias(aliasRaw);
    if (!a) return { ok: false, error: 'El alias no es válido: de 6 a 20 caracteres, solo letras, números, puntos y guiones.' };
    if ((o.takenAliases || []).some((t) => String(t || '').trim().toLowerCase() === a)) return { ok: false, error: 'Ese alias ya es el de todos o el de una cuenta con carga automática. El CBU especial tiene que ser OTRA cuenta.' };
    value.alias = a;
  }
  if (b.enabled) {
    if (!titular) return { ok: false, error: 'Falta el titular de la cuenta especial.' };
    if (!banco) return { ok: false, error: 'Falta el banco de la cuenta especial.' };
  }
  return { ok: true, value, warnings };
}

/**
 * Lee lo guardado en Config['dniCbu'] y devuelve la config LIMPIA + `complete` (todo lo necesario para mostrar el CBU especial).
 * Lo que no pasa la validación se trata como "no configurado": nunca se muestra un CBU a medias.
 */
function normalizeConfig(raw) {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const c = validateCbu(typeof r.cbu === 'string' ? r.cbu : '');
  const desde = Number.isInteger(r.desde) ? r.desde : null, hasta = Number.isInteger(r.hasta) ? r.hasta : null;
  const rangeOk = desde != null && hasta != null && desde >= DNI_MIN && hasta <= DNI_MAX && desde <= hasta;
  const out = {
    enabled: r.enabled === true,
    desde: rangeOk ? desde : null, hasta: rangeOk ? hasta : null,
    cbu: c.ok ? c.digits : '', alias: normAlias(r.alias), titular: _cleanText(r.titular, 80), banco: _cleanText(r.banco, 60),
    ownDocs: Array.isArray(r.ownDocs) ? r.ownDocs.filter((x) => typeof x === 'string' && /^\d{7,11}$/.test(x)).slice(0, OWN_DOCS_MAX) : [],
    updatedBy: typeof r.updatedBy === 'string' ? r.updatedBy : null, updatedAt: r.updatedAt || null
  };
  out.complete = !!(rangeOk && out.cbu && out.titular && out.banco);
  out.active = out.enabled && out.complete;
  return out;
}

// ───────────────────────────── decisión: ¿qué CBU ve? ─────────────────────────────
/**
 * ¿Este usuario ve el CBU especial? Devuelve null (ve el de todos) | 'manual' (el staff lo forzó) | 'dni' (DNI en el rango).
 * `cfg` = salida de `normalizeConfig` con `active:true` (si no, null siempre).
 */
function decide(user, cfg) {
  if (!cfg || cfg.active !== true || !user) return null;
  const mode = CBU_MODES.includes(user.cbuMode) ? user.cbuMode : 'auto';
  if (mode === 'normal') return null;
  if (mode === 'special') return 'manual';
  if (!Object.prototype.hasOwnProperty.call(SOURCE_RANK, user.dniSource)) return null; // DNI sin fuente conocida: no cuenta
  const dni = dniFromIdDoc(typeof user.dni === 'string' ? user.dni : '');
  if (!dni) return null;
  return inRange(dni, cfg.desde, cfg.hasta) ? 'dni' : null;
}

/**
 * Qué hacer cuando llega un DNI `incoming` de la fuente `source` para un usuario que hoy tiene `cur` = { dni, dniSource }.
 * Jerarquía manual > bank > comprobante. Devuelve { op }:
 *   'set'      no tenía DNI → se guarda
 *   'upgrade'  mismo DNI, fuente MÁS confiable → solo sube la fuente
 *   'replace'  DNI distinto de una fuente MÁS confiable → reemplaza y deja el anterior como rastro
 *   'other'    DNI distinto de una fuente igual o menos confiable → NO se cambia; se anota como "otro documento"
 *   'none'     nada que hacer
 */
function planApply(cur, incoming, source) {
  const inc = dniFromIdDoc(typeof incoming === 'string' ? incoming : '');
  const rank = SOURCE_RANK[source];
  if (!inc || !rank) return { op: 'none' };
  const curDni = cur && typeof cur.dni === 'string' && cur.dni ? cur.dni : null;
  if (!curDni) return { op: 'set', dni: inc };
  const curRank = SOURCE_RANK[cur.dniSource] || 0;
  if (curDni === inc) return rank > curRank ? { op: 'upgrade', dni: inc } : { op: 'none' };
  return rank > curRank ? { op: 'replace', dni: inc, prev: curDni } : { op: 'other', dni: inc };
}

// ───────────────────────────── documentos NUESTROS ─────────────────────────────
/** Conjunto para comparar: dígitos crudos + DNI normalizado de cada documento nuestro. */
function ownDocSet(list) {
  const set = new Set();
  for (const x of (Array.isArray(list) ? list : [])) {
    if (x == null) continue;
    const d = String(x).replace(/\D/g, '');
    if (d.length >= 7) set.add(d);
    const n = dniFromIdDoc(typeof x === 'number' ? x : String(x));
    if (n) set.add(n);
  }
  return set;
}
function isOwnDoc(rawDoc, dni, own) {
  if (!own || !own.size) return false;
  const d = String(rawDoc == null ? '' : rawDoc).replace(/\D/g, '');
  return (d.length >= 7 && own.has(d)) || (!!dni && own.has(dni));
}

// ───────────────────────────── fuente BANCO ─────────────────────────────
// Finpro: claves que nombran SIN ambigüedad el documento del que ENVÍA. Las genéricas ("cuit", "cuil", "document") pueden ser
// del destinatario o de nuestra cuenta ⇒ nunca se usan.
const FP_ORIGIN_KEYS = Object.freeze(['cbu_from_cuit', 'from_cuit', 'origin_cuit', 'cuit_origen', 'origin_document', 'from_document', 'payer_cuit', 'origin_cuil']);
const FP_GENERIC_KEYS = Object.freeze(['cuit', 'cuil', 'document', 'documento', 'dni', 'tax_id']);
// Marca que el server deja en el movimiento cuando el documento salió de Coelsa (`accounts/information` por el CVU de ORIGEN):
// `fromCUITSource = 'coelsa:<dígitos>'`. Lleva el documento adentro: si otro aviso pisa `fromCUIT`, la marca deja de valer sola.
const FP_COELSA_MARK = 'coelsa:';
function coelsaMark(cuit) { const d = String(cuit == null ? '' : cuit).replace(/\D/g, ''); return d.length >= 7 ? FP_COELSA_MARK + d : null; }
// Vínculo movimiento↔usuario que vale para identificar: SOLO el del circuito automático (la transferencia coincidió con el
// comprobante que mandó ese mismo cliente). Los hechos a mano (`assigned`, `manual_link`) o por monto / nombre / cierre
// (`legacy_amount`, `legacy_name`, `close_link`) NO: ahí es donde cae la transferencia de un tercero.
const LINK_SOURCES = Object.freeze(['auto']);
const LINK_STATES = Object.freeze(['auto_charged']);

function _nonEmpty(v) { return (typeof v === 'string' && v.trim()) || (typeof v === 'number' && Number.isFinite(v)) ? v : null; }
// Nombre de un objeto anidado que habla del que RECIBE (o de nosotros): nada de adentro es del originante.
const _FP_DEST_NAME = /dest|benef|recei|recip|credit|acreed|payee|merchant|account|cuenta|owner|^to$|^to[_A-Z]|[_a-z]to$|_to_/;
/** Valores de las claves inequívocas de ORIGEN en todo el aviso (también anidadas), sin entrar a objetos de destino. */
function _fpOriginDocs(raw) {
  const out = [];
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || Array.isArray(o) || depth > 4) return;
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (v && typeof v === 'object') { if (!_FP_DEST_NAME.test(k)) walk(v, depth + 1); continue; }
      if (FP_ORIGIN_KEYS.includes(k) && _nonEmpty(v)) out.push({ key: k, value: v });
    }
  };
  walk(raw, 0);
  return out;
}

/**
 * Documento CRUDO del originante de un BankMovement, solo de campos firmes. Devuelve
 * { raw, field } | { needLookup:true } (Finpro: hay que preguntarle a Coelsa por el CVU de origen) | { skip:'motivo' }.
 *  · Solo ENTRANTES: un saliente (un pago nuestro) jamás enseña un DNI.
 *  · hgcash: `fromCUIT` del webhook `account-movement` (campo del originante por definición; el movimiento lo guarda tal cual).
 *  · Finpro: (1) una clave inequívoca del originante en el aviso (también anidada; nunca dentro de un objeto de destino; si hay
 *    dos valores distintos, nada); (2) el `fromCUIT` guardado SOLO si lleva la marca explícita de que salió de Coelsa por
 *    `cbu_from` (`fromCUITSource`) y la marca es de ESE documento; (3) si no — incluidos todos los movimientos anteriores a la
 *    marca —, `needLookup` (se consulta a Coelsa) o nada.
 */
function rawDocFromMovement(m) {
  if (!m || typeof m !== 'object') return { skip: 'sin movimiento' };
  if (m.direction !== 'Inbound') return { skip: 'no es una transferencia entrante' };
  const provider = m.provider || 'hgcash';
  if (provider === 'hgcash') {
    const v = _nonEmpty(m.fromCUIT);
    return v ? { raw: v, field: 'hgcash webhook account-movement → fromCUIT' } : { skip: 'hgcash no informó el CUIT/CUIL de origen (fromCUIT vacío)' };
  }
  if (provider === 'finpro') {
    const found = _fpOriginDocs(m.raw);
    if (found.length) {
      const distinct = new Set(found.map((f) => String(f.value).replace(/\D/g, '')));
      if (distinct.size > 1) return { skip: 'finpro: el aviso trae dos documentos de origen distintos' };
      return { raw: found[0].value, field: 'finpro aviso → ' + found[0].key };
    }
    const v = _nonEmpty(m.fromCUIT);
    const mark = coelsaMark(v);
    if (v && mark && typeof m.fromCUITSource === 'string' && m.fromCUITSource === mark) return { raw: v, field: 'finpro accounts/information (Coelsa) por cbu_from → cuit' };
    if (String(m.fromCBU || '').replace(/\D/g, '').length === 22) return { needLookup: true };
    return { skip: 'finpro: sin documento firme del originante ni CVU de origen para consultarlo' };
  }
  return { skip: 'banco desconocido' };
}

/**
 * DNI del originante de un movimiento ya vinculado a `userId`. { dni, field } | { needLookup } | { skip }.
 * `own` = ownDocSet de nuestros documentos. Descarta además el documento del DESTINATARIO del mismo movimiento (`toCUIT`).
 */
function docFromMovement(m, userId, own, lookedUp) {
  if (!m || typeof m !== 'object') return { skip: 'sin movimiento' };
  if (!userId || String(m.matchedUserId || '') !== String(userId)) return { skip: 'el movimiento no está vinculado a este usuario' };
  if (!LINK_STATES.includes(m.matchStatus)) return { skip: 'el movimiento no está acreditado' };
  if (!LINK_SOURCES.includes(m.chargeSource)) return { skip: 'vínculo no válido para identificar (' + (m.chargeSource || 'sin origen') + ')' };
  let r = rawDocFromMovement(m);
  if (r.needLookup) {
    if (lookedUp === undefined) return r;
    const v = _nonEmpty(lookedUp);
    if (!v) return { skip: 'finpro: Coelsa no devolvió el CUIT/CUIL del CVU de origen' };
    r = { raw: v, field: 'finpro accounts/information (Coelsa) por cbu_from → cuit' };
  }
  if (r.skip) return r;
  const dni = dniFromIdDoc(typeof r.raw === 'number' ? r.raw : String(r.raw));
  if (!dni) return { skip: 'el documento de origen no es un CUIT/CUIL de persona ni un DNI válido' };
  const toDigits = String(m.toCUIT || '').replace(/\D/g, '');
  const toDni = dniFromIdDoc(String(m.toCUIT || ''));
  if ((toDigits.length >= 7 && toDigits === String(r.raw).replace(/\D/g, '')) || (toDni && toDni === dni)) return { skip: 'el documento de origen es igual al del DESTINATARIO del mismo movimiento' };
  if (isOwnDoc(r.raw, dni, own)) return { skip: 'el documento de origen es el de una cuenta NUESTRA' };
  return { dni, field: r.field };
}

// ───────────────────────────── nombres ─────────────────────────────
function _normName(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
/**
 * ¿Dos nombres pueden ser la MISMA persona / razón social? Por PALABRAS, sin importar el orden, los acentos ni las iniciales
 * ("JUAN C. PEREZ" = "Juan Carlos Pérez" = "PEREZ JUAN CARLOS"). Se usa para DESCARTAR (¿el "ordenante" es un titular
 * nuestro?), así que ante una coincidencia parcial dudosa contesta que SÍ: comparten dos palabras enteras, o todas las
 * palabras del nombre más corto aparecen en el otro (entera o como inicial) con al menos una entera.
 */
function nameLike(a, b) {
  const na = _normName(a), nb = _normName(b);
  if (na.length < 3 || nb.length < 3) return false;
  if (na === nb) return true;
  const ca = na.replace(/ /g, ''), cb = nb.replace(/ /g, '');
  if (ca === cb) return true; // "S.A." vs "SA"
  if (Math.min(ca.length, cb.length) >= 5 && (ca.includes(cb) || cb.includes(ca))) return true;
  const ta = [...new Set(na.split(' '))], tb = [...new Set(nb.split(' '))];
  const full = (t) => t.length >= 3;
  const sharedFull = ta.filter((t) => full(t) && tb.includes(t)).length;
  if (sharedFull >= 2) return true;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (short.length < 2 || sharedFull < 1) return false;
  const used = new Set();
  for (const t of short) {
    let hit = long.findIndex((x, i) => !used.has(i) && x === t);
    if (hit < 0) hit = long.findIndex((x, i) => !used.has(i) && ((t.length === 1 && x[0] === t) || (x.length === 1 && t[0] === x)));
    if (hit < 0) return false;
    used.add(hit);
  }
  return true;
}

// ───────────────────────────── fuente COMPROBANTE (IA) ─────────────────────────────
/** ¿`value` (CBU/CVU entero o recortado, o alias, como lo leyó la IA) es una de estas cuentas? true | false | null (no se sabe). */
function accountIn(value, cbus, aliases) {
  const d = String(value == null ? '' : value).replace(/\D/g, '');
  if (d.length >= 6) {
    for (const c of (cbus || [])) {
      const dc = String(c || '').replace(/\D/g, '');
      const n = Math.min(d.length, dc.length);
      if (n >= 6 && d.slice(-n) === dc.slice(-n)) return true;
    }
    return false;
  }
  const a = normAlias(value);
  if (!a) return null;
  return (aliases || []).some((x) => normAlias(x) === a);
}

/**
 * DNI del ORDENANTE leído de un comprobante. { dni } | { skip }.
 * `r`   = { originDoc, destDoc, originHolder, destHolder, originCbu, destCbu } (la IA devuelve el documento del que ENVÍA y el
 *         del que RECIBE en campos SEPARADOS).
 * `own` = { docs:Set (ownDocSet), names:[], cbus:[], aliases:[] } — documentos, titulares, CBU/CVU y alias NUESTROS.
 * Solo se aprende de una transferencia HACIA nosotros. Skip si:
 *   · el destino no se leyó o no es un CBU/alias nuestro (pago nuestro al cliente, transferencia entre terceros);
 *   · el origen que muestra es una cuenta nuestra;
 *   · no se leyó el nombre del ordenante, o se parece al de un titular nuestro, o al del destinatario (campos cruzados);
 *   · no hay documento del ordenante, es de empresa / inválido, es igual al del destinatario o es uno nuestro.
 */
function docFromComprobante(r, own) {
  if (!r || typeof r !== 'object') return { skip: 'sin lectura' };
  const w = own || {};
  if (accountIn(r.destCbu, w.cbus, w.aliases) !== true) return { skip: 'el comprobante no muestra como destino una cuenta NUESTRA (no es una transferencia hacia nosotros, o no se pudo leer)' };
  if (accountIn(r.originCbu, w.cbus, w.aliases) === true) return { skip: 'el origen del comprobante es una cuenta NUESTRA' };
  const holder = typeof r.originHolder === 'string' ? r.originHolder.trim() : '';
  if (!holder) return { skip: 'el comprobante no deja leer el nombre del que envía' };
  const names = (Array.isArray(w.names) ? w.names : []).filter((n) => typeof n === 'string' && n.trim());
  if (names.some((n) => nameLike(holder, n))) return { skip: 'el "ordenante" que se leyó se llama como un titular NUESTRO' };
  if (typeof r.destHolder === 'string' && r.destHolder.trim() && nameLike(holder, r.destHolder)) return { skip: 'ordenante y destinatario salieron con el mismo nombre' };
  const o = _nonEmpty(r.originDoc);
  if (!o) return { skip: 'el comprobante no muestra (o no deja claro) el documento del que envía' };
  const dni = dniFromIdDoc(typeof o === 'number' ? o : String(o));
  if (!dni) return { skip: 'el documento del ordenante no es un CUIT/CUIL de persona ni un DNI válido' };
  const d = _nonEmpty(r.destDoc);
  if (d) {
    const dd = String(d).replace(/\D/g, '');
    const dDni = dniFromIdDoc(typeof d === 'number' ? d : String(d));
    if ((dd.length >= 7 && dd === String(o).replace(/\D/g, '')) || (dDni && dDni === dni)) return { skip: 'ordenante y destinatario salieron con el mismo documento' };
  }
  if (isOwnDoc(o, dni, w.docs)) return { skip: 'el documento del "ordenante" es el de una cuenta NUESTRA' };
  return { dni };
}

// ───────────────────────────── comprobante: ¿a qué cuenta va? ─────────────────────────────
/** ¿El destino que muestra el comprobante (CBU/CVU recortado o alias) es el CBU ESPECIAL? Devuelve '…1234' / 'alias x' o null. */
function destIsSpecial(destCbu, cfg) {
  if (!cfg || !cfg.cbu) return null;
  const d = String(destCbu == null ? '' : destCbu).replace(/\D/g, '');
  if (d.length >= 6) {
    const n = Math.min(d.length, cfg.cbu.length);
    return d.slice(-n) === cfg.cbu.slice(-n) ? '…' + cfg.cbu.slice(-4) : null;
  }
  const a = normAlias(destCbu);
  return (a && cfg.alias && a === cfg.alias) ? 'alias ' + cfg.alias : null;
}

// ───────────────────────────── roles (lista de PERMITIDOS, #236) ─────────────────────────────
const ROLES_VIEW = Object.freeze(['admin', 'depositor', 'withdrawer']); // ven el cartel y el DNI. `comunidad` y publicistas NO.
const ROLES_MODE = Object.freeze(['admin', 'depositor']);               // fuerzan especial / normal / automático
const ROLES_ADMIN = Object.freeze(['admin']);                           // rango, CBU especial, corregir / borrar el DNI, recorrida
function canView(role) { return ROLES_VIEW.includes(role); }
function canSetMode(role) { return ROLES_MODE.includes(role); }
function canAdmin(role) { return ROLES_ADMIN.includes(role); }

module.exports = {
  PERSON_PREFIXES, DNI_MIN, DNI_MAX, SOURCE_RANK, CBU_MODES, SHARED_MAX, OWN_DOCS_MAX, OTHER_ALERT_AT, FP_COELSA_MARK, coelsaMark, nameLike, accountIn,
  FP_ORIGIN_KEYS, FP_GENERIC_KEYS, LINK_SOURCES, LINK_STATES, ROLES_VIEW, ROLES_MODE, ROLES_ADMIN,
  cuitCheckOk, dniFromIdDoc, maskDni, inRange, validateCbu, normAlias, parseConfig, normalizeConfig,
  decide, planApply, ownDocSet, isOwnDoc, rawDocFromMovement, docFromMovement, docFromComprobante, destIsSpecial,
  canView, canSetMode, canAdmin
};
