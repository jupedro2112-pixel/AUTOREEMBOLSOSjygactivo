/**
 * Story — "historias" de la app (#237, réplica adaptada del #117 de VIPCARGASANTINOagostonuevo): contenido que publica el
 * admin general desde el panel (o el motor de historias de servicio) y que el cliente ve en la app a pantalla completa.
 *
 * Cada historia vence sola (`expiresAt = publishedAt + hours`); vencida no se muestra en la app pero queda en el panel.
 *
 * ⚠️ Este documento se actualiza MUCHO (contadores de vistas / toques / reacciones): por eso acá NO se guarda nada pesado.
 *  - La imagen subida desde el panel vive en `StoryMedia` (otra colección; se sirve en GET /api/stories/:id/media).
 *  - Quién vio / tocó / reaccionó vive en `StoryView` (una fila por historia + cliente, con índice único y TTL).
 *  - La foto de una historia automática es un `autoImg` chico (solo textos: lo dibuja `storyImage.renderSvg` al pedirla).
 *
 * ⚠️ No confundir con `InfluencerStory` (placements pagos de influencers, analítica de publicistas): nada que ver.
 */
const mongoose = require('mongoose');

const storySchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  title: { type: String, default: '', trim: true, maxlength: 60 },
  text: { type: String, default: '', trim: true, maxlength: 300 },
  // 'image' | 'none' (solo texto sobre color). Sin video (ver docs/ARCHITECTURE.md §15).
  mediaType: { type: String, enum: ['image', 'none'], default: 'none' },
  // Ruta propia (/img/… · /icons/… · /api/stories/<id>/media|auto.svg) o https. Nunca un archivo del disco local.
  mediaUrl: { type: String, default: '', maxlength: 500 },
  bgColor: { type: String, default: '#06070d', maxlength: 9 },
  linkUrl: { type: String, default: '', maxlength: 500 },
  linkLabel: { type: String, default: '', maxlength: 40 },
  durationSec: { type: Number, default: 6, min: 2, max: 60 },
  hours: { type: Number, default: 24, min: 1, max: 720 },
  publishedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  isActive: { type: Boolean, default: true },
  // Programación semanal: cada 7 días desde publishedAt se vuelve a publicar sola (mientras esté activa). No con bono.
  repeatWeekly: { type: Boolean, default: false },
  // HISTORIA CON BONO: % extra en la PRÓXIMA carga de quien toque "Reclamar", una vez por cliente, vigente hasta `bonusUntil`.
  // El bono reclamado es un `PromoBonus` (sourceRuleCode 'historia', sourceRuleId = id de la historia): la carga lo aplica
  // con el mismo camino que un lote con regalo. Acá solo queda cuántos lo reclamaron.
  // #241: el tope real lo pone server.js (`Config['storyBonusCap']`, de fábrica 30, hasta 100); acá solo el máximo absoluto.
  bonusPct: { type: Number, default: 0, min: 0, max: 100 },
  bonusHours: { type: Number, default: 1, min: 1, max: 72 },
  bonusUntil: { type: Date, default: null },
  bonusClaims: { type: Number, default: 0 },
  notifyAll: { type: Boolean, default: false },
  pushStats: { type: mongoose.Schema.Types.Mixed, default: null },
  // Contadores (una vista / un toque / una reacción por cliente: los cuenta StoryView, acá va el total).
  views: { type: Number, default: 0 },
  clicks: { type: Number, default: 0 },
  reactions: { fire: { type: Number, default: 0 }, heart: { type: Number, default: 0 }, laugh: { type: Number, default: 0 }, like: { type: Number, default: 0 } },
  // HISTORIAS AUTOMÁTICAS: 'sa-YYYY-MM-DD-<horario>' (índice único ⇒ dos instancias no publican dos veces) y qué es.
  autoKey: { type: String, default: undefined },
  autoKind: { type: String, default: null },
  autoImg: { type: mongoose.Schema.Types.Mixed, default: null, select: false },
  createdBy: { type: String, default: null },
  createdAt: { type: Date, default: Date.now }
});

storySchema.index({ isActive: 1, expiresAt: 1, publishedAt: 1 });
storySchema.index({ publishedAt: -1 });
storySchema.index({ autoKey: 1 }, { unique: true, sparse: true });

module.exports = mongoose.models.Story || mongoose.model('Story', storySchema);
