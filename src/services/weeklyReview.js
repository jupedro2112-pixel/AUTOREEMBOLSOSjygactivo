/**
 * weeklyReview — reglas PURAS de la 📏 Revisión semanal (#238, réplica RECORTADA del #118 de VIPCARGASANTINOagostonuevo).
 *
 * Recibe las métricas de la semana (las arma server.js `_wrMetrics`, solo LECTURA) y devuelve una RECOMENDACIÓN con sus
 * razones: impulsar / mantener / frenar los regalos.
 *
 * Diferencia de fondo con la app de origen: allá esta decisión se APLICABA SOLA (subía o bajaba el % y las fichas que el
 * recorrido regalaba y los puntos de la campaña diaria). Acá nada regala solo, así que la revisión NO cambia ninguna
 * configuración: es un informe para que decida una persona.
 */
'use strict';

const GIFT_OK = 0.15, GIFT_RED = 0.20; // regalado / depositado de la semana: sano hasta 15 %, rojo más de 20 %
const DROP = 0.03;                      // caída de "volvieron" semana a semana que amerita impulsar
const MIN_TARGETS = 30;                 // contactados mínimos para juzgar una conversión

const pct = (v) => (v == null || !Number.isFinite(v)) ? '—' : (Math.round(v * 1000) / 10).toLocaleString('es-AR') + ' %';
const rate = (o) => (o && o.targets >= MIN_TARGETS ? o.converted / o.targets : null);

function review(m) {
  const reasons = [], recs = [];
  const g = m.giftRatio, rep = m.repeatRate, prev = m.prevRepeatRate;
  const jr = rate(m.journey), cr = rate(m.campaigns);
  const dropped = rep != null && prev != null && rep < prev - DROP;
  let verdict = 'mantener';
  if (g != null && g > GIFT_RED) {
    verdict = 'frenar';
    reasons.push(`Se regaló ${pct(g)} de lo depositado esta semana (sano hasta ${pct(GIFT_OK)}, rojo más de ${pct(GIFT_RED)}): conviene bajar los regalos.`);
  } else if ((g == null || g <= GIFT_OK) && dropped) {
    verdict = 'impulsar';
    reasons.push(`Los que habían cargado la semana anterior volvieron menos (${pct(prev)} → ${pct(rep)}) y hay margen de regalos (${g == null ? 'sin datos' : pct(g)}): conviene impulsar.`);
  } else if (g != null && g > GIFT_OK) {
    reasons.push(`Regalos en zona amarilla (${pct(g)}): no conviene subirlos.`);
  } else {
    reasons.push(`Todo dentro de lo esperado (regalos ${g == null ? 'sin datos' : pct(g)}, volvieron ${pct(rep)}${prev != null ? ' vs ' + pct(prev) : ''}).`);
  }
  if (m.app && m.app.appPct != null && m.app.appPct < 0.5) recs.push(`Sólo ${pct(m.app.appPct)} de los que cargaron en 30 días tiene la app instalada: conviene pedir la instalación.`);
  if (jr != null && jr < 0.05) recs.push(`Los avisos del recorrido recuperaron sólo ${pct(jr)} de los contactados (${m.journey.converted} de ${m.journey.targets}).`);
  if (cr != null && cr < 0.03) recs.push(`Los lotes y avisos masivos convierten ${pct(cr)} en 48 h (menos del 3 %): revisar textos, horario o frecuencia.`);
  if (m.firstDeposits != null && m.newRegs >= 20 && m.firstDeposits / m.newRegs < 0.3) recs.push(`De ${m.newRegs} registrados en la semana sólo ${m.firstDeposits} hicieron la primera carga (${pct(m.firstDeposits / m.newRegs)}): revisar el camino registro → primera carga.`);
  if (m.refunds && m.refunds.daily && m.deposits && m.deposits.users && m.refunds.daily.n / m.deposits.users < 0.2) recs.push(`Pocos reclaman el reembolso diario (${m.refunds.daily.n} reclamos vs ${m.deposits.users} cargadores).`);
  return { verdict, reasons, recommendations: recs };
}

// Informe en texto plano (para copiar).
function reportText(rep) {
  if (!rep || !rep.metrics) return 'Todavía no hay revisión semanal.';
  const m = rep.metrics, d = rep.review || {}; const money = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
  const L = [];
  L.push(`REVISIÓN SEMANAL · semana ${m.week.from} → ${m.week.to} · generada ${rep.at}`);
  L.push(`RECOMENDACIÓN: ${String(d.verdict || '').toUpperCase()} (no cambia nada sola)`);
  (d.reasons || []).forEach((r) => L.push('  · ' + r));
  L.push('');
  L.push(`Cargadores de la semana: ${m.deposits.users} (${m.deposits.count} cargas, ${money(m.deposits.amount)}) · semana anterior: ${m.deposits.prevUsers}`);
  L.push(`Volvieron (cargaron la semana anterior y también ésta): ${pct(m.repeatRate)} · la semana previa: ${pct(m.prevRepeatRate)}`);
  L.push(`Regalado / depositado: ${pct(m.giftRatio)} (${money(m.gifts.regalos)} de ${money(m.gifts.depositos)})`);
  L.push(`Registrados: ${m.newRegs} · primeras cargas: ${m.firstDeposits} · clientes totales: ${m.totalUsers}`);
  L.push(`App instalada entre los que cargaron en 30 días: ${pct(m.app && m.app.appPct)} (${m.app && m.app.withApp} de ${m.app && m.app.depositors30})`);
  L.push(`Avisos del recorrido (lotes de hace 7–14 d, carga en 7 d): ${m.journey.converted} de ${m.journey.targets} (${pct(rate(m.journey))})`);
  Object.keys(m.journey.steps || {}).forEach((k) => { const s = m.journey.steps[k]; L.push(`  · ${k}: ${s.converted}/${s.targets} (${s.targets ? pct(s.converted / s.targets) : '—'})`); });
  L.push(`Lotes y avisos masivos (carga en 48 h): ${m.campaigns.converted} de ${m.campaigns.targets} (${pct(rate(m.campaigns))})${m.batchesTruncated ? ' — solo los primeros ' + m.batchesAnalyzed + ' lotes' : ''}`);
  L.push('Reembolsos reclamados: ' + (Object.keys(m.refunds || {}).length ? Object.keys(m.refunds).map((k) => `${k} ${m.refunds[k].n} (${money(m.refunds[k].amount)})`).join(' · ') : 'ninguno'));
  if ((d.recommendations || []).length) { L.push(''); L.push('PARA MIRAR:'); d.recommendations.forEach((r) => L.push('  · ' + r)); }
  return L.join('\n');
}

module.exports = { GIFT_OK, GIFT_RED, DROP, MIN_TARGETS, review, reportText };
