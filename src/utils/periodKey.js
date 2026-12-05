/**
 * Utilidad: clave de período mensual
 * Convierte fechas en claves tipo "2026-04"
 */

// "Ahora" corrido a hora de Argentina (UTC-3, sin horario de verano): se lee con los getters UTC.
function _nowArt() { return new Date(Date.now() - 3 * 3600 * 1000); }

/**
 * Obtener clave del período actual (mes actual)
 * @returns {string} e.g. "2026-04"
 */
function getCurrentPeriodKey() {
  const now = _nowArt(); // hora de Argentina (igual que getPeriodRange, #227), no la del proceso
  return formatPeriodKey(now.getUTCFullYear(), now.getUTCMonth() + 1);
}

/**
 * Obtener clave del período anterior
 * @returns {string} e.g. "2026-03"
 */
function getPreviousPeriodKey() {
  const now = _nowArt();
  let year = now.getUTCFullYear();
  let month = now.getUTCMonth(); // 0-based: current month - 1
  if (month === 0) {
    month = 12;
    year -= 1;
  }
  return formatPeriodKey(year, month);
}

/**
 * Formatear clave de período
 * @param {number} year
 * @param {number} month 1-based
 * @returns {string}
 */
function formatPeriodKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Obtener rango de fechas (epoch ms) para un periodKey
 * @param {string} periodKey e.g. "2026-04"
 * @returns {{ fromEpoch: number, toEpoch: number, fromDate: Date, toDate: Date }}
 */
function getPeriodRange(periodKey) {
  const [year, month] = periodKey.split('-').map(Number);
  // #227 (réplica del Fix 2 de #102 de VIPCARGAS): mes calendario en hora ARGENTINA
  // (-03:00, sin horario de verano): día 1 00:00:00 → último día 23:59:59. Antes usaba
  // `new Date(y, m-1, 1)` = hora LOCAL del proceso, que en AWS es UTC → el mes de
  // comisiones de referidos arrancaba y terminaba a las 21:00 ART (3 h corridas respecto
  // del panel de JUGAYGANA y de la parte jugaygana.io de platform.getUserRevenueForPeriod).
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate(); // último día del mes (no depende de la TZ del proceso)
  const fromDate = new Date(`${year}-${mm}-01T00:00:00-03:00`);
  const toDate = new Date(`${year}-${mm}-${String(lastDay).padStart(2, '0')}T23:59:59-03:00`);
  return {
    fromEpoch: Math.floor(fromDate.getTime() / 1000),
    toEpoch: Math.floor(toDate.getTime() / 1000),
    fromDate,
    toDate
  };
}

/**
 * Nombre legible de un period key en formato MM/YYYY
 * @param {string} periodKey
 * @returns {string} e.g. "04/2026"
 */
function getPeriodLabel(periodKey) {
  const [year, month] = periodKey.split('-').map(Number);
  return `${String(month).padStart(2, '0')}/${year}`;
}

/**
 * Obtener clave del período siguiente a un periodKey dado
 * @param {string} periodKey e.g. "2026-04"
 * @returns {string} e.g. "2026-05"
 */
function getNextPeriodKey(periodKey) {
  const [year, month] = periodKey.split('-').map(Number);
  if (month === 12) {
    return formatPeriodKey(year + 1, 1);
  }
  return formatPeriodKey(year, month + 1);
}

/**
 * Nombre legible del período siguiente en español
 * @param {string} periodKey
 * @returns {string} e.g. "mayo 2026"
 */
function getNextPeriodLabel(periodKey) {
  return getPeriodLabel(getNextPeriodKey(periodKey));
}

module.exports = {
  getCurrentPeriodKey,
  getPreviousPeriodKey,
  formatPeriodKey,
  getPeriodRange,
  getPeriodLabel,
  getNextPeriodKey,
  getNextPeriodLabel
};
