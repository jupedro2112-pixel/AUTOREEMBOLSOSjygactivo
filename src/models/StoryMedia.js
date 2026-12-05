/**
 * StoryMedia — la IMAGEN que el admin general subió para una historia (#237). Va en su propia colección para que el
 * documento de la historia (que se actualiza en cada vista) siga siendo chico. Se guarda en la base a propósito: en
 * producción hay varias instancias y el disco es efímero, así que nada puede depender de un archivo local.
 *
 * Solo mapas de bits (png / jpeg / webp / gif), validados por sus primeros bytes al subir. Nunca SVG ni HTML.
 * Se borra junto con su historia.
 */
const mongoose = require('mongoose');

const storyMediaSchema = new mongoose.Schema({
  storyId: { type: String, required: true, unique: true },
  mime: { type: String, required: true, enum: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] },
  bytes: { type: Number, required: true },
  data: { type: Buffer, required: true },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.models.StoryMedia || mongoose.model('StoryMedia', storyMediaSchema);
