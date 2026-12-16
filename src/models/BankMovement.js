/**
 * Modelo de Movimiento Bancario (hgcash / Urbana)
 *
 * Registro PERMANENTE de cada movimiento que el banco con API (hgcash) nos
 * notifica por su webhook `account-movement`. Sólo nos interesan los Inbound
 * (acreditaciones entrantes) para hacer la carga automática, pero guardamos
 * todos para auditoría.
 *
 * El matcheo con el comprobante del chat (monto + CBU origen + ventana de
 * tiempo) decide a qué usuario corresponde y dispara la carga automática en
 * JUGAYGANA (ver server.js). Toda la lógica está GATEADA por la config
 * `hgcash` (Config) y arranca en modo sombra (no carga sola hasta habilitarlo).
 */
const mongoose = require('mongoose');

const bankMovementSchema = new mongoose.Schema({
  // id interno del movimiento que manda hgcash (UUID). Único → dedupe de webhooks.
  movementId: { type: String, required: true, unique: true, index: true },
  // #202 Banco que lo originó: 'hgcash' (webhook; default para lo histórico) | 'finpro'
  // (webhook secundario `eventType 'finpro.webhook'`, o verificación por comprobante
  // `verify/incoming` `eventType 'finpro.verify'`; movementId = 'fp:<notification_id>' o
  // 'fp:coelsa:<coelsa>' / 'fp:auth:<autorización>'; además se dedupea por coelsaCode).
  // Para Finpro, `accountKey` = perfil de Config['finproAccounts'] ('f1'…) por el que entró.
  provider: { type: String, default: 'hgcash', index: true },
  // #202 Orígenes/eventos ya procesados de este movimiento ('finpro.verify', 'finpro.webhook'…)
  // → un aviso repetido se descarta (dedupe por evento + id).
  processedEvents: { type: [String], default: [] },
  externalId: { type: String, default: null },     // id externo del banco/red
  coelsaCode: { type: String, default: null, index: true },

  amount: { type: Number, default: null },          // monto parseado a número
  amountRaw: { type: String, default: null },       // monto tal como vino (string decimal)
  currency: { type: String, default: null },
  direction: { type: String, default: null, index: true }, // 'Inbound' | 'Outbound'
  status: { type: String, default: null },
  type: { type: String, default: null },
  accountId: { type: String, default: null },
  // #194 perfil de cuenta hgcash (Config['hgcashAccounts'].accounts[].key) por cuyo secreto
  // entró el aviso → el panel muestra de qué cuenta vino.
  accountKey: { type: String, default: null },

  // Partes
  fromName: { type: String, default: null },
  fromCBU: { type: String, default: null, index: true },
  fromCUIT: { type: String, default: null, index: true },
  // #242: de dónde salió `fromCUIT` cuando es SEGURO que es el del originante: 'coelsa:<dígitos>' = consulta a Coelsa por el
  // CVU de origen (Finpro). Sin valor por defecto: solo se escribe con "CBU por DNI" prendido. Ver dniCbu.rawDocFromMovement.
  fromCUITSource: { type: String },
  // #152 Identidad bancaria de ORIGEN normalizada (_normName del fromName: mayúsculas,
  // sin acentos ni puntuación). Clave del candado anti-multicuenta: la misma persona
  // real fondeando a dos cuentas nuestras. La setea el webhook al insertar y un
  // backfill idempotente en cada arranque (initializeData) para los movimientos viejos.
  fromKey: { type: String, default: null, index: true },
  toName: { type: String, default: null },
  toCBU: { type: String, default: null },
  toCUIT: { type: String, default: null },

  date: { type: Date, default: null },              // fecha del movimiento (banco)
  timezone: { type: String, default: null },
  topic: { type: String, default: null },
  eventType: { type: String, default: null },

  raw: { type: mongoose.Schema.Types.Mixed, default: null }, // payload completo

  // Estado de matcheo / carga
  matchStatus: {
    type: String,
    // pending: recién llegado, sin matchear
    // claiming: tomado por un proceso para evitar doble carga
    // shadow_matched: matcheó pero modo sombra (no se cargó)
    // auto_charged: matcheó y se cargó automáticamente
    // no_match: no se encontró comprobante que coincida
    // ignored: outbound / otra moneda / no aplica
    // error: falló la carga tras matchear
    // manual_charged: un operador cargó manual a ese usuario (consume el movimiento
    // para que no se auto-cargue después cuando JUGAYGANA se recupere).
    // duplicate: re-entrega de una transferencia ya acreditada (mismo coelsa) → NO se cargó de nuevo.
    // needs_review: posible duplicado (mismo usuario+monto que una carga reciente) → frenado para revisión manual.
    enum: ['pending', 'claiming', 'shadow_matched', 'auto_charged', 'manual_charged', 'no_match', 'ignored', 'error', 'duplicate', 'needs_review'],
    default: 'pending',
    index: true
  },
  matchedUserId: { type: String, default: null },
  matchedUsername: { type: String, default: null },
  matchedComprobanteId: { type: String, default: null },
  // #155 Bandeja del banco / cierre diario
  chargeSource: { type: String, default: null },   // auto | auto_known (#252 sin comprobante) | assigned (bandeja) | manual_link (carga manual anclada) | legacy_amount (consumo por monto) | close_link (vinculado por el cierre)
  transactionId: { type: String, default: null, index: true }, // Transaction.id de la acreditación vinculada
  assignedBy: { type: String, default: null },
  assignedAt: { type: Date, default: null },
  resolution: { type: String, default: null },     // no_corresponde | otro (movimiento entrante que NO se acredita a nadie, con motivo)
  resolutionNote: { type: String, default: null },
  resolvedBy: { type: String, default: null },
  resolvedAt: { type: Date, default: null },
  outKind: { type: String, default: null },        // salientes: payout | sweep | unknown
  payoutId: { type: String, default: null },
  sweepId: { type: String, default: null },
  chargeError: { type: String, default: null },
  // #251 registro compartido entre apps (sin default: solo se escriben con la función prendida)
  sharedSync: { type: String },    // 'ok' = anotada en la base común | 'conflict' = otra app ya la tenía (posible carga doble)
  sharedTakenBy: { type: String }, // la app que la cargó
  // #252 carga sin comprobante (cliente conocido): { at, ok, why, userId, username, basis, mode }
  noReceipt: { type: mongoose.Schema.Types.Mixed },
  claimingAt: { type: Date, default: null }, // #246c: cuándo pasó a 'claiming' (el barrido manda a revisión una reserva colgada)
  chargeAttempts: { type: Number, default: 0 }, // intentos de auto-carga fallidos
  chargedAt: { type: Date, default: null },

  migWaitNoted: { type: Boolean, default: false }, // #201: ya se avisó al agente que la carga espera la mudanza del cliente
  createdAt: { type: Date, default: Date.now, index: true }
}, {
  timestamps: true
});

// Búsqueda de candidatos para matchear con un comprobante.
bankMovementSchema.index({ direction: 1, matchStatus: 1, amount: 1, createdAt: -1 });
// #152 Multicuenta por banco: "¿qué movimientos ya matcheados tiene este usuario?"
bankMovementSchema.index({ matchedUserId: 1, matchStatus: 1 });
// #155 Bandeja del banco: pendientes por dirección y cierre por día.
bankMovementSchema.index({ direction: 1, matchStatus: 1, createdAt: -1 });

module.exports = mongoose.models['BankMovement'] || mongoose.model('BankMovement', bankMovementSchema);
