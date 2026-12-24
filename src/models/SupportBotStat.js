// #260 SOPORTE CON IA — contadores por día argentino (YYYY-MM-DD).
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  day: { type: String, required: true, unique: true },
  seen: { type: Number, default: 0 },        // mensajes de clientes que el bot miró
  ai: { type: Number, default: 0 },          // contestó (o habría contestado) la IA
  learned: { type: Number, default: 0 },     // contestó con lo aprendido (sin IA)
  handoffs: { type: Number, default: 0 },    // pasó a una persona
  complaints: { type: Number, default: 0 },  // reclamos (directo a una persona, sin IA)
  skipped: { type: Number, default: 0 },     // no intervino (hay una persona atendiendo, imagen reciente, tope…)
  ignored: { type: Number, default: 0 },
  errors: { type: Number, default: 0 },
  sent: { type: Number, default: 0 },        // mensajes que salieron al cliente
  aiCalls: { type: Number, default: 0 },
  costMicro: { type: Number, default: 0 },   // US$ × 1.000.000
  autoApproved: { type: Number, default: 0 },
  judgeCalls: { type: Number, default: 0 },    // #260d: revisiones automáticas hechas
  cbu: { type: Number, default: 0 },           // veces que mandó (o habría mandado) el CBU
  unknown: { type: Number, default: 0 },       // consultas que no supo y dejó para una persona  // #260c: aprendidas que se aprobaron solas
  sugShown: { type: Number, default: 0 },      // #260k propuestas mostradas a un agente
  sugSent: { type: Number, default: 0 },       // enviadas tal cual
  sugEdited: { type: Number, default: 0 },     // editadas y enviadas
  sugDiscarded: { type: Number, default: 0 },  // descartadas con el botón
  sugIgnored: { type: Number, default: 0 },    // el agente escribió otra cosa
  solo: { type: Number, default: 0 },          // #260y contestadas SOLA en modo proponer (tema dominado)
  manualRuns: { type: Number, default: 0 },    // #260r veces que el bot actualizó su manual
  agentPairs: { type: Number, default: 0 }   // respuestas de agentes guardadas para aprender
});
module.exports = mongoose.models.SupportBotStat || mongoose.model('SupportBotStat', schema);
