// #981 (owner 2026-10-24): TICKET de un sorteo — número correlativo por (key, periodKey) que emite el motor cuando el cliente lo gana (juego del día,
// día con carga o hito). Es lo que se sortea para el 1° premio y los quincenales. Nunca se borra ni se reasigna: el cliente lo ve en la app.
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  key: { type: String, required: true },          // 'mensual' | 'gran'
  periodKey: { type: String, required: true },
  n: { type: Number, required: true },            // número del ticket (1..N)
  userId: { type: String, required: true },
  username: { type: String, required: true },
  seq: { type: Number },                          // #271b: n° de ticket DEL CLIENTE en el período (1, 2, 3…): idempotencia de la emisión
  reason: { type: String, default: 'juego' },     // 'juego' | 'dia' | 'hito'
  at: { type: Date, default: Date.now }
});
schema.index({ key: 1, periodKey: 1, n: 1 }, { unique: true });
schema.index({ key: 1, periodKey: 1, userId: 1, n: 1 });
schema.index({ key: 1, periodKey: 1, at: -1 });
// #271b: una emisión repetida (dos instancias, reintento tras un corte) choca acá en vez de duplicar tickets.
schema.index({ key: 1, periodKey: 1, userId: 1, seq: 1 }, { unique: true, partialFilterExpression: { seq: { $type: 'number' } } });
module.exports = mongoose.models['SorteoTicket'] || mongoose.model('SorteoTicket', schema);
