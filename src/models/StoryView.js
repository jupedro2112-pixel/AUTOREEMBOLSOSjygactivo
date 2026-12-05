/**
 * StoryView — una fila por (historia, cliente): qué hizo ESE cliente con ESA historia (#237).
 *
 * `key` = '<storyId>:<userId>' con índice ÚNICO: es lo que hace que una vista, un toque y una reacción cuenten UNA sola
 * vez por cliente aunque el pedido se repita, llegue dos veces a la vez o caiga en dos instancias distintas. El server
 * arma la key con el usuario del token (un cliente nunca escribe la fila de otro).
 *
 * Se borra sola a los 45 días (`createdAt`, índice TTL). ⚠️ El índice TTL es el ÚNICO índice de `createdAt`: NO agregar
 * `index: true` en el campo (Mongo conservaría el índice simple y el TTL no se crearía — ya pasó en el #233).
 */
const mongoose = require('mongoose');

const STORY_VIEW_TTL_SECONDS = 45 * 24 * 3600;

const storyViewSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  storyId: { type: String, required: true },
  userId: { type: String, required: true },
  clicked: { type: Boolean, default: false },
  reaction: { type: String, default: null },
  createdAt: { type: Date, default: Date.now }
});

storyViewSchema.index({ createdAt: 1 }, { expireAfterSeconds: STORY_VIEW_TTL_SECONDS });

module.exports = mongoose.models.StoryView || mongoose.model('StoryView', storyViewSchema);
module.exports.STORY_VIEW_TTL_SECONDS = STORY_VIEW_TTL_SECONDS;
