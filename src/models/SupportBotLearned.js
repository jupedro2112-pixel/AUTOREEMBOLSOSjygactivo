// #260 SOPORTE CON IA — respuestas aprendidas. Nacen `pending` (de un agente o de la IA) y solo se usan `approved` (las aprueba el admin general).
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  question: { type: String, required: true },
  answer: { type: String, required: true },
  variants: { type: [String], default: [] },          // otras formas de preguntar lo mismo
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  source: { type: String, enum: ['agent', 'ai', 'manual'], default: 'agent' },
  agent: { type: String, default: null },             // quién contestó (si vino de un agente)
  count: { type: Number, default: 1 },                // veces que apareció la misma pregunta
  uses: { type: Number, default: 0 },                 // veces que el bot contestó con esta
  autoChecked: { type: Boolean, default: false },      // #260c: la revisión automática ya la miró (no se vuelve a gastar IA)
  sensitive: { type: Boolean, default: false },        // #260l: la pregunta es un RECLAMO / plata ⇒ solo sirve de ejemplo cuando el bot le PROPONE a un agente (nunca en modo responder)
  auto: { type: Boolean, default: false },             // #260d: aprobada por la revisión automática ⇒ solo REFERENCIA para la IA (no sale literal)
  autoTries: { type: Number, default: 0 },             // veces que la revisó la IA (tope SB_AUTO_TRIES)
  recheckedAt: { type: Date, default: null },          // #260z26: la revisión de lo ya aprobado ya la miró
  autoNote: { type: String, default: '' },             // qué dijo la revisión automática
  reviewedBy: { type: String, default: null },
  reviewedAt: { type: Date, default: null }
}, { timestamps: true });
schema.index({ status: 1, count: -1 });
module.exports = mongoose.models.SupportBotLearned || mongoose.model('SupportBotLearned', schema);
