/**
 * AutoNoticeLog — REGISTRO y CANDADO de lo que deciden solos el 🧭 Centro de avisos (#238) y el 🤖 Piloto automático (#239).
 *
 * Una fila por DECISIÓN, con `key` ÚNICA:
 *   'ap-YYYY-MM-DD'   el aviso del piloto de ese día (enviado / salteado y por qué / cortado / error)
 *   'nc-YYYY-MM-DD'   los avisos sin regalo del recorrido de ese día
 *   'wr-YYYY-MM-DD'   la revisión semanal de la semana que empieza ese lunes
 * El índice único de `key` es lo que hace que DOS instancias no manden dos veces lo mismo: la que logra insertar la fila
 * (estado 'claimed') es la única que sigue; la otra recibe E11000 y sale. Si la instancia muere a mitad, la fila queda
 * 'claimed' y ese día NO se reintenta solo (falla hacia "no manda", nunca hacia "manda dos veces").
 * Se borra sola a los 180 días (TTL sobre `at`).
 */
const mongoose = require('mongoose');

const AUTO_NOTICE_LOG_TTL_SECONDS = 180 * 24 * 3600;

const autoNoticeLogSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  feature: { type: String, enum: ['autopilot', 'notifCenter'], required: true },
  dayKey: { type: String, required: true },                 // día ARGENTINO de la decisión
  status: { type: String, enum: ['claimed', 'sent', 'skipped', 'cut', 'error', 'done'], default: 'claimed' },
  reason: { type: String, default: '' },                    // por qué (texto para el panel)
  by: { type: String, default: 'motor' },                   // 'motor' o el admin que lo pidió / salteó
  manual: { type: Boolean, default: false },                // salteo pedido por una persona (se puede deshacer)
  recipients: { type: Number, default: 0 },
  batchIds: { type: [String], default: [] },                // lotes (NotifBatch) creados
  detail: { type: mongoose.Schema.Types.Mixed, default: null }, // cuentas de la audiencia, título, grupo, pasos…
  at: { type: Date, default: Date.now },
  endedAt: { type: Date, default: null }
});

autoNoticeLogSchema.index({ feature: 1, dayKey: -1 });
autoNoticeLogSchema.index({ at: 1 }, { expireAfterSeconds: AUTO_NOTICE_LOG_TTL_SECONDS });

module.exports = mongoose.models.AutoNoticeLog || mongoose.model('AutoNoticeLog', autoNoticeLogSchema);
module.exports.AUTO_NOTICE_LOG_TTL_SECONDS = AUTO_NOTICE_LOG_TTL_SECONDS;
