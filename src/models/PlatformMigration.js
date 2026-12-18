/**
 * PlatformMigration (#197) — un registro por usuario de su MUDANZA de plataforma
 * (JUGAYGANA → jugaygana.io / Partner API). Es el libro de la mudanza: cuánto tenía en la
 * vieja, cuánto se le retiró, cuánto se le cargó en la nueva y en qué quedó.
 *
 * status:
 *   running          en curso (ver `phase`); `lockedAt` = latido del proceso que la lleva
 *   done             mudado (User.platform = 'partner')
 *   failed           no se movió NADA (se reintenta solo en la próxima acción del usuario)
 *   held             frenada a propósito, ver `reason`:
 *                      cap              saldo mayor al tope → la aprueba el admin general
 *                      not_in_new       el jugador todavía no existe en la plataforma nueva
 *                      new_has_balance  ya tiene saldo en la nueva (¿se copió con saldo?)
 *                      invalid_username el username no cumple la regla de la plataforma nueva
 *                      foreign          el nombre existe allá fuera de su equipo (esa key no lo ve)
 *                      team_no_key      su equipo no tiene API key cargada
 *   review           🛑 el retiro en la vieja quedó AMBIGUO: lo resuelve una persona
 *   deposit_pending  se retiró de la vieja y la carga en la nueva todavía no entró: se
 *                    reintenta sola con la MISMA reference (idempotente) hasta que entra
 *
 * phase (solo con status running): check → withdrawing → withdrawn → depositing
 */
const mongoose = require('mongoose');

const platformMigrationSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  userId: { type: String, required: true, unique: true },
  username: { type: String, required: true, index: true },
  status: { type: String, enum: ['running', 'done', 'failed', 'held', 'review', 'deposit_pending'], default: 'running', index: true },
  phase: { type: String, default: 'check' },
  reason: { type: String, default: null },
  team: { type: String, default: null },         // equipo (API key) de jugaygana.io: 'default' = key general
  oldBalance: { type: Number, default: null },   // saldo leído en la vieja antes de retirar
  amount: { type: Number, default: 0 },          // lo que se retiró de la vieja = lo que se carga en la nueva
  oldTransferId: { type: String, default: null },
  reference: { type: String, default: null },    // llave de idempotencia de la carga en la nueva
  newTransferId: { type: String, default: null },
  newBalanceBefore: { type: Number, default: null },
  round: { type: Number, default: 1 },           // sube solo si un admin rehace la mudanza de plata
  attempts: { type: Number, default: 0 },
  lastError: { type: String, default: null },
  trigger: { type: String, default: null },      // app_open | deposit | casino | admin | tick
  by: { type: String, default: null },           // admin que la forzó / aprobó
  startedAt: { type: Date, default: null },
  withdrawnAt: { type: Date, default: null },
  finishedAt: { type: Date, default: null },
  lockedAt: { type: Date, default: null },
  alertedAt: { type: Date, default: null },
  // Revisión posterior: plata que aparece en la vieja DESPUÉS de mudarse (apuesta que pagó tarde).
  oldRecheckAt: { type: Date, default: null },
  oldRecheckCount: { type: Number, default: 0 },
  oldResidual: { type: Number, default: 0 },
  // #201 Robustez del motor:
  reviewAutoUntil: { type: Date, default: null },  // retiro dudoso: hasta cuándo se re-verifica solo (con candado) antes de pasarlo a una persona
  reviewIntactAt: { type: Date, default: null },   // #226: primera lectura "saldo intacto" de esa revisión (la cancelación sola exige una segunda, minutos después)
  // #226 (H2/H3): la sanación mandó este libro a la revisión "RESOLVER A MANO" (o lo descartó por ya mudado). Con la marca no se
  // vuelve a mandar y, ya terminado, no figura como sospechosa (una persona lo resolvió).
  healSeenAt: { type: Date, default: null },
  wdFailBalance: { type: Number, default: 0 },     // saldo viejo y monto del último retiro que la vieja "rechazó": si al reintentar
  wdFailAmount: { type: Number, default: 0 },      //   el saldo bajó ese monto, el retiro en realidad se hizo → revisión (no se muda el resto)
  // #226 (N1-iii): se mudó con una memoria de retiro pendiente y el saldo era MENOR al esperado sin llegar a "bajó justo ese
  // monto" (no se puede saber solo si el retiro aterrizó). No frena: queda para que una persona mire. `wdGapOpen` = sin mirar.
  wdGapOpen: { type: Boolean, default: false },
  wdGapAt: { type: Date, default: null },
  wdGapBalance: { type: Number, default: null },   // saldo encontrado en la vieja
  wdGapExpected: { type: Number, default: null },  // saldo esperado (wdFailBalance, al día con lo que la app movió)
  wdGapAmount: { type: Number, default: null },    // monto del retiro que figuraba NO hecho
  wdGapAckBy: { type: String, default: null },
  wdGapAckAt: { type: Date, default: null },
  depositClaimAt: { type: Date, default: null },   // un solo proceso a la vez carga en la nueva (claim optimista)
  // #201 Traslado de un residuo (plata que apareció en la vieja después de mudarse), con estado persistido:
  //   null → nada en curso | 'withdrawing' → retirando en la vieja (si queda colgado: revisión humana)
  //   'withdrawn' → retirado, falta la carga en la nueva (el tick la reintenta con la misma residualRef)
  residualPhase: { type: String, default: null },
  residualAmount: { type: Number, default: 0 },
  residualRef: { type: String, default: null },
  residualAt: { type: Date, default: null },
  residualMoved: { type: Number, default: 0 },   // total de residuos ya trasladados
  residualAlertedAt: { type: Date, default: null },
  // Cierre de la cuenta VIEJA (#198): tras mudarse se le pone en JUGAYGANA una clave al azar que
  // no se guarda en ningún lado → nadie vuelve a entrar ahí. Lo hace el motor (reintenta solo).
  oldLocked: { type: Boolean, default: false },
  oldLockedAt: { type: Date, default: null },
  oldLockNextAt: { type: Date, default: null },  // próximo intento (null = cuanto antes)
  oldLockAttempts: { type: Number, default: 0 },
  oldLockError: { type: String, default: null },
  // #258: al mudarlo, la JUGAYGANA vieja confirmó que el jugador NO existía ahí (se mudó sin mover plata y sin cuenta que cerrar).
  oldAbsent: { type: Boolean, default: false }
}, { timestamps: true });

platformMigrationSchema.index({ status: 1, updatedAt: -1 });
platformMigrationSchema.index({ status: 1, oldRecheckAt: 1 });
platformMigrationSchema.index({ status: 1, oldLocked: 1, oldLockNextAt: 1 });
platformMigrationSchema.index({ residualPhase: 1 }); // #226: contador de atención del panel (residuos a medias)
platformMigrationSchema.index({ wdFailAmount: 1 }, { partialFilterExpression: { wdFailAmount: { $gte: 1 } } }); // #226: ¿queda alguna memoria pendiente? (sondeo del tick)
platformMigrationSchema.index({ wdGapOpen: 1 }, { partialFilterExpression: { wdGapOpen: true } }); // #226: marcas "saldo menor al esperado" sin mirar
platformMigrationSchema.index({ phase: 1, status: 1 }); // #226: barrido de sanación del tick (failed/held con fase de tránsito)

module.exports = mongoose.models['PlatformMigration'] || mongoose.model('PlatformMigration', platformMigrationSchema);
