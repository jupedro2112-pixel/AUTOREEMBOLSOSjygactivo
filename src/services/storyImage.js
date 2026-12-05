/**
 * storyImage — FOTO de las historias automáticas y de la "historia de bono en 1 toque" (#237, réplica adaptada del #117 de
 * VIPCARGASANTINOagostonuevo; de allá se trajo solo el estilo "de la página").
 *
 * Arma un SVG 1080×1920 a partir de una ficha chica de TEXTOS (`Story.autoImg`): fondo blanco, logo + marca arriba,
 * subtítulo en píldora, tarjeta gris con un ícono en círculo, titular + línea grande de color, 3 renglones y nota.
 *
 * PURO: no toca la base ni la red. Lo único que lee del disco es el ícono de la app que viene DENTRO del despliegue
 * (`public/icons/icon-96x96.png`), una vez al cargar el módulo; si no está, la foto sale sin logo.
 * SEGURO: todo texto pasa por `esc`; los colores se validan (`#rrggbb`); el SVG no lleva scripts, enlaces ni recursos
 * de afuera (la ruta que lo sirve suma una CSP `default-src 'none'`). No acepta imágenes ni URLs en la ficha.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const W = 1080, H = 1920;
const BRAND = 'AUTOREEMBOLSOS';
const INK = '#111111', GRAY = '#f1f1f3', MUTED = '#6b6b73', WHITE = '#ffffff', LINE = '#e5e5ea', TXT2 = '#3f3f46', DEFAULT_ACCENT = '#6d28d9';
const FONT = "'DejaVu Sans','Helvetica Neue',Arial,'Roboto',sans-serif";
const PX0 = 70, PY0 = 540, PX1 = W - 70, PY1 = 1590;

let _logo = '';
try { _logo = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '../../public/icons/icon-96x96.png')).toString('base64'); } catch (_) { _logo = ''; }

const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Sin emojis ni caracteres de control en la imagen (cada teléfono dibuja los emojis distinto y algunos no los tienen en SVG).
const clean = (t) => String(t == null ? '' : t).replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{20E3}]/gu, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
const color = (c, def) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c) : def);

// Ancho aproximado del texto (en el server no hay medición real): mayúsculas / dígitos más anchos que minúsculas.
function estW(t, size, bold) {
  let w = 0;
  for (const ch of String(t)) {
    if (ch === ' ') w += 0.32; else if (/[iljI.,:;'!|·]/.test(ch)) w += 0.3; else if (/[mwMW]/.test(ch)) w += 0.92;
    else if (/[A-ZÁÉÍÓÚÑ0-9%$+]/.test(ch)) w += 0.72; else w += 0.58;
  }
  return w * size * (bold ? 1.06 : 0.96);
}
// Texto centrado; si la estimación pasa el ancho, se comprime para que entre SIEMPRE (textLength).
function ctext(y, t, size, fill, { bold = true, maxw = 900, weight, spacing = 0 } = {}) {
  const est = estW(t, size, bold) + spacing * String(t).length;
  const fit = est > maxw ? ` textLength="${maxw}" lengthAdjust="spacingAndGlyphs"` : '';
  return `<text x="${W / 2}" y="${y}" text-anchor="middle" font-family="${FONT}" font-size="${size}" font-weight="${weight || (bold ? 800 : 400)}" fill="${fill}"${spacing ? ` letter-spacing="${spacing}"` : ''}${fit}>${esc(t)}</text>`;
}
const fitSize = (t, max, maxw) => Math.max(56, Math.min(max, Math.floor(max * maxw / Math.max(1, estW(t, max, true)))));

// Ícono en círculo (centro 540,790). `kind` desconocido ⇒ el de carga.
function glyph(kind, accent) {
  const c = 790, x = W / 2;
  const ring = `<circle cx="${x}" cy="${c}" r="140" fill="${accent}"/><circle cx="${x}" cy="${c}" r="149" fill="none" stroke="${WHITE}" stroke-width="3"/>`;
  const wt = (t, sz, dy) => `<text x="${x}" y="${c + (dy || 0)}" text-anchor="middle" font-family="${FONT}" font-size="${sz}" font-weight="900" fill="#fff">${t}</text>`;
  const G = {
    carga: `<polygon points="${x + 22},${c - 105} ${x - 66},${c + 14} ${x - 4},${c + 14} ${x - 24},${c + 108} ${x + 68},${c - 14} ${x + 6},${c - 14}" fill="#fff"/>`,
    reembolso: `<path d="M${x + 60},${c - 82} A100,100 0 1 0 ${x + 88},${c + 46}" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round"/><polygon points="${x + 34},${c - 120} ${x + 104},${c - 86} ${x + 38},${c - 50}" fill="#fff"/>` + wt('%', 84, 30),
    retiro: wt('$', 150, 52),
    soporte: `<rect x="${x - 86}" y="${c - 74}" width="172" height="112" rx="30" fill="#fff"/><polygon points="${x - 48},${c + 34} ${x - 64},${c + 82} ${x - 10},${c + 34}" fill="#fff"/><circle cx="${x - 40}" cy="${c - 18}" r="11" fill="${accent}"/><circle cx="${x}" cy="${c - 18}" r="11" fill="${accent}"/><circle cx="${x + 40}" cy="${c - 18}" r="11" fill="${accent}"/>`,
    referidos: `<circle cx="${x - 46}" cy="${c - 36}" r="34" fill="#fff"/><rect x="${x - 96}" y="${c + 6}" width="100" height="70" rx="34" fill="#fff"/><circle cx="${x + 50}" cy="${c - 24}" r="28" fill="#ffe7a8"/><rect x="${x + 8}" y="${c + 12}" width="86" height="60" rx="30" fill="#ffe7a8"/>`,
    app: `<rect x="${x - 62}" y="${c - 104}" width="124" height="208" rx="22" fill="#fff"/><rect x="${x - 50}" y="${c - 82}" width="100" height="160" rx="10" fill="${accent}"/>` + (_logo ? `<image href="${_logo}" x="${x - 32}" y="${c - 36}" width="64" height="64"/>` : ''),
    seguro: `<path d="M${x},${c - 104} L${x + 84},${c - 70} L${x + 84},${c + 4} C${x + 84},${c + 58} ${x + 44},${c + 92} ${x},${c + 108} C${x - 44},${c + 92} ${x - 84},${c + 58} ${x - 84},${c + 4} L${x - 84},${c - 70} Z" fill="#fff"/><polyline points="${x - 40},${c + 2} ${x - 8},${c + 34} ${x + 46},${c - 28}" fill="none" stroke="${accent}" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>`,
    regalo: `<rect x="${x - 86}" y="${c - 30}" width="172" height="124" rx="14" fill="#fff"/><rect x="${x - 100}" y="${c - 70}" width="200" height="50" rx="12" fill="#ffe7a8"/><rect x="${x - 15}" y="${c - 70}" width="30" height="164" fill="${accent}"/><path d="M${x},${c - 70} C${x - 70},${c - 140} ${x - 110},${c - 80} ${x},${c - 70} C${x + 110},${c - 80} ${x + 70},${c - 140} ${x},${c - 70} Z" fill="none" stroke="#ffe7a8" stroke-width="14"/>`,
    como: wt('1·2·3', 74, 26),
    juegos: wt('777', 96, 34)
  };
  return ring + (Object.prototype.hasOwnProperty.call(G, kind) ? G[kind] : G.carga);
}

/**
 * spec: { accent:'#rrggbb', kicker, icon, h1, h2, bullets:[[símbolo, título, bajada] × ≤3], note }
 * Cualquier otro campo se ignora. Devuelve el SVG como texto.
 */
function renderSvg(spec) {
  spec = (spec && typeof spec === 'object') ? spec : {};
  const accent = color(spec.accent, DEFAULT_ACCENT);
  const P = [];
  P.push(`<rect width="${W}" height="${H}" fill="${WHITE}"/>`);
  if (_logo) P.push(`<image href="${_logo}" x="${(W - 150) / 2}" y="250" width="150" height="150"/>`);
  P.push(ctext(448, BRAND, 38, INK, { maxw: 760 }));
  P.push(ctext(486, 'oficial', 24, MUTED, { bold: false }));
  P.push(`<rect x="${PX0}" y="${PY0}" width="${PX1 - PX0}" height="${PY1 - PY0}" rx="48" fill="${GRAY}" stroke="${LINE}" stroke-width="2"/>`);
  const kicker = clean(spec.kicker).toUpperCase();
  if (kicker) {
    const kw = Math.min(880, estW(kicker, 28, true) + 10 * (kicker.length - 1) + 80);
    P.push(`<rect x="${(W - kw) / 2}" y="${PY0 + 44}" width="${kw}" height="58" rx="29" fill="${WHITE}" stroke="${LINE}" stroke-width="2"/>`);
    P.push(ctext(PY0 + 84, kicker, 28, accent, { maxw: 840, spacing: 6 }));
  }
  P.push(glyph(String(spec.icon || ''), accent));
  const h1 = clean(spec.h1), h2 = clean(spec.h2).toUpperCase();
  let y = 1012;
  if (h1) { const sz = Math.min(64, fitSize(h1, 64, 860)); P.push(ctext(y, h1, sz, INK, { maxw: 880, weight: 900 })); y += 18; }
  if (h2) { const sz = Math.min(104, fitSize(h2, 104, 880)); P.push(ctext(y + sz * 0.86, h2, sz, accent, { maxw: 900, weight: 900 })); y += sz + 22; }
  const bl = (Array.isArray(spec.bullets) ? spec.bullets : []).filter(Array.isArray).slice(0, 3);
  let by = Math.max(y + 8, 1150);
  for (const b of bl) {
    const sym = /^[0-9✓★$%]{1,2}$/.test(String(b[0])) ? String(b[0]) : '✓', t = clean(b[1]), sub = clean(b[2]); // símbolo: lista cerrada
    P.push(`<rect x="${PX0 + 40}" y="${by - 6}" width="${PX1 - PX0 - 80}" height="78" rx="18" fill="#fff" stroke="${LINE}" stroke-width="2"/>`);
    P.push(`<circle cx="182" cy="${by + 32}" r="30" fill="${accent}"/><text x="182" y="${by + 46}" text-anchor="middle" font-family="${FONT}" font-size="${sym.length > 1 ? 24 : 34}" font-weight="900" fill="#fff">${sym}</text>`);
    const fit1 = estW(t, 33, true) > 690 ? ' textLength="690" lengthAdjust="spacingAndGlyphs"' : '';
    const fit2 = estW(sub, 25, false) > 690 ? ' textLength="690" lengthAdjust="spacingAndGlyphs"' : '';
    P.push(`<text x="236" y="${by + 27}" font-family="${FONT}" font-size="33" font-weight="800" fill="${INK}"${fit1}>${esc(t)}</text>`);
    if (sub) P.push(`<text x="236" y="${by + 61}" font-family="${FONT}" font-size="25" font-weight="600" fill="${TXT2}"${fit2}>${esc(sub)}</text>`);
    by += 92;
  }
  const ctaY = Math.min(PY1 - 150, Math.max(by + 16, 1440));
  P.push(ctext(ctaY + 50, 'Tocá el botón de abajo', 30, accent, { maxw: 760, weight: 900 }));
  const note = clean(spec.note);
  if (note) P.push(ctext(ctaY + 110, note, 23, MUTED, { maxw: 880, bold: false, weight: 600 }));
  P.push(ctext(1672, 'Gracias por elegir ' + BRAND, 28, MUTED));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${P.join('')}</svg>`;
}

/** Ficha de la "historia de bono en 1 toque": solo números que ya validó el server. */
function bonusSpec(pct, hours) {
  const p = Math.max(1, Math.round(Number(pct) || 0)), h = Math.max(1, Math.round(Number(hours) || 1));
  return { accent: '#b45309', kicker: 'Bono activo', icon: 'regalo', h1: `Solo por ${h} hora${h === 1 ? '' : 's'}`, h2: `+${p}% extra`,
    bullets: [['✓', 'Tocá "Reclamar"', 'Acá, en esta historia'], ['$', 'Tu próxima carga', `Lleva +${p}% extra (con el tope de bonos)`], ['★', 'Una vez por persona', 'Se aplica solo al cargar']],
    note: 'No se suma a otro bono: en cada carga va el mayor' };
}

module.exports = { renderSvg, bonusSpec, W, H, BRAND };
