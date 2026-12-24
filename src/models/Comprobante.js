/**
 * Modelo de Comprobante (anti-duplicado con IA)
 *
 * Registro PERMANENTE (sin TTL, como Transaction) de cada imagen de comprobante
 * que un cliente envía por el chat. Una IA (Claude vision) lee la imagen, decide
 * si es un comprobante y extrae los datos clave. Con la "huella" (dedupeKey) se
 * detecta si un comprobante ya fue usado por OTRO usuario (reutilización/estafa).
 *
 * La colección es nueva → no requiere migración. La detección sólo corre si está
 * configurada la ANTHROPIC_API_KEY (ver src/services/comprobanteAiService.js);
 * si no, no se crea ningún registro y nada se rompe.
 */
const mongoose = require('mongoose');

const comprobanteSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  // Cliente que envió la imagen
  userId: { type: String, index: true },
  username: { type: String, index: true, trim: true },
  // id del Message de tipo 'image' que lo originó (para enlazar al chat)
  messageId: { type: String, default: null },

  // Resultado del análisis de IA
  isComprobante: { type: Boolean, default: false, index: true },
  aiConfidence: { type: Number, default: 0 }, // 0..1

  // Datos extraídos del comprobante (los que la IA pudo leer)
  operationNumber: { type: String, default: null, trim: true },
  // Etiqueta impresa junto al N° de operación ("Referencia", "ID de transacción"…) — #126
  operationLabel: { type: String, default: null, trim: true },
  // N° de operación que la IA devolvió pero se DESCARTÓ por parecer CBU/CUIT/alias (#126, auditoría)
  operationNumberRejected: { type: String, default: null, trim: true },
  // #219 Código COELSA impreso en el comprobante (22 letras+números). Identifica la transferencia en
  // el banco: es el dato más fuerte para matchear con el movimiento y para preguntarle a Finpro.
  coelsaCode: { type: String, default: null, trim: true, index: true },
  amount: { type: Number, default: null },
  originHolder: { type: String, default: null, trim: true }, // titular / origen
  originCbu: { type: String, default: null, trim: true },    // CBU/CVU/alias origen
  destHolder: { type: String, default: null, trim: true },   // titular / destino (quién recibe)
  destCbu: { type: String, default: null, trim: true },      // CBU/CVU/alias destino (a quién se envió)
  bank: { type: String, default: null, trim: true },
  paymentDate: { type: String, default: null, trim: true },  // fecha tal como figura
  paymentTime: { type: String, default: null, trim: true },  // hora tal como figura (#126; separa 2 transferencias iguales del mismo día)
  rawText: { type: String, default: null },                  // texto crudo leído (debug)

  // Huella para detectar duplicados. Se arma con el N° de operación normalizado;
  // si no hay, con un combo monto|cbu|fecha. Indexada para búsqueda rápida.
  dedupeKey: { type: String, default: null, index: true },
  // Hash SHA-256 de la imagen. Si se reenvía LA MISMA imagen, el hash coincide y
  // se detecta como duplicado al 100%, sin depender de cómo la IA leyó los datos
  // (la lectura OCR puede variar entre envíos). Sólo se calcula para imágenes
  // base64 (data:) — el caso típico de capturas; para URLs https queda null.
  imageHash: { type: String, default: null, index: true },

  // Estado del análisis
  status: {
    type: String,
    enum: ['unique', 'duplicate', 'not_comprobante', 'no_key', 'error'],
    default: 'unique',
    index: true
  },
  // Si es duplicado, a quién pertenece el comprobante ORIGINAL
  duplicateOfUserId: { type: String, default: null },
  duplicateOfUsername: { type: String, default: null },
  duplicateOfComprobanteId: { type: String, default: null },

  // Matcheo con el banco con API (hgcash) → carga automática
  toApiBank: { type: Boolean, default: false }, // el destino es el CBU del banco con API
  bankMatchStatus: {
    type: String,
    // other_cbu: el comprobante muestra un CBU destino que NO es el nuestro (otro
    // proyecto con el mismo titular) → NUNCA se auto-carga contra un movimiento (#125).
    enum: ['none', 'pending', 'claiming', 'shadow_matched', 'auto_charged', 'manual_charged', 'matched', 'duplicate', 'needs_review', 'other_cbu', 'special_cbu'], // #242 special_cbu: va al CBU ESPECIAL (cuenta sin carga automática) → fuera de todo match
    default: 'none',
    index: true
  },
  looksReceipt: { type: Boolean }, // #252b: parece un comprobante pero no se pudo leer (solo en status 'not_comprobante')
  knownUsedFor: { type: String, default: null }, // #252b: movementId de la transferencia de cliente conocido que esta foto disparó
  dniCbuAcct: { type: String }, // #244: a cuál cuenta ESPECIAL fue ('s1'…'s3'); solo con bankMatchStatus 'special_cbu' (sin default)
  dniCbuCbu: { type: String },  // #244: el CBU de esa cuenta (manda sobre la clave: las filas del panel se pueden reordenar)
  matchedMovementId: { type: String, default: null }, // movementId de BankMovement matcheado
  autoCharged: { type: Boolean, default: false },
  // #202 Finpro: estado de la verificación `transfers/verify/incoming` hecha a partir de este
  // comprobante. 'pending' = Finpro todavía no la ve acreditada y el cron `_finproReverifyTick`
  // la vuelve a consultar (`finproVerify.nextAt`), hasta 90 min → 'gave_up'. 'confirmed' |
  // 'ambiguous' | 'error' | 'resolved' (se cargó/resolvió por otro camino). null = nunca se verificó.
  finproVerifyStatus: { type: String, default: null, index: true },
  // Detalle para el diagnóstico del panel: { startedAt, attempts, lastAt, nextAt, last, log[≤10], movementId }.
  finproVerify: { type: mongoose.Schema.Types.Mixed, default: null },

  // Meta
  model: { type: String, default: null },        // modelo de IA que lo analizó
  errorReason: { type: String, default: null },  // si status==='error'
  createdAt: { type: Date, default: Date.now, index: true }
}, {
  timestamps: true
});

// Búsqueda de duplicados: por huella, sólo entre los que son comprobantes reales.
comprobanteSchema.index({ dedupeKey: 1, isComprobante: 1 });

module.exports = mongoose.models['Comprobante'] || mongoose.model('Comprobante', comprobanteSchema);
