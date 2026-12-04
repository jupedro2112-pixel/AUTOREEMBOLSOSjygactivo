/**
 * #224 Bono general de carga (réplica #267/#268/#270 de BUFFALOGIROX) — test en frío (sin DB ni API).
 * Recorta de server.js la fecha de fin, el cálculo del bono, la config y la decisión "va el mayor" (con la plataforma, el
 * saldo y la config simulados), y verifica que los candados de la carga manual y la automática sigan en el código.
 * Uso: node scripts/test-general-bonus.js
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
function cut(name) {
  const re = new RegExp('(async )?function ' + name.replace(/\$/g, '\\$') + '\\(');
  const m = re.exec(src);
  if (!m) throw new Error('no encontré ' + name);
  const i = m.index;
  let d = 0, j = src.indexOf('{', src.indexOf(')', i));
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
  throw new Error('sin cierre: ' + name);
}
function cutConst(name) {
  const i = src.indexOf('const ' + name + ' =');
  if (i < 0) throw new Error('no encontré const ' + name);
  return src.slice(i, src.indexOf(';\n', i) + 1);
}

let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };

// ---------- contexto simulado ----------
const state = { cfg: null, platCfg: null, balance: null, balanceDelayMs: 0, balanceMigrating: false };
const ctx = {
  bonusRollover: require('../src/utils/bonusRollover'),
  logger: { info() {}, warn() {}, error() {} },
  getConfig: async () => state.cfg,
  girox: { getPlatformConfig: async () => (state.platCfg ? { success: true, config: state.platCfg } : { success: false }) },
  plat: { getUserBalance: async () => {
    if (state.balanceDelayMs) await new Promise((r) => setTimeout(r, state.balanceDelayMs));
    if (state.balanceMigrating) return { success: true, balance: 0, migrating: true };
    return state.balance == null ? { success: false, error: 'x' } : { success: true, balance: state.balance };
  } },
  setTimeout, Promise, Date, Math, Number, String, Object, JSON
};
vm.createContext(ctx);
vm.runInContext([
  cutConst('GENERAL_DEPOSIT_BONUS_DEFAULT'),
  'const GENERAL_BONUS_BALANCE_TIMEOUT_MS = 150;', // en el server son 3 s; acá corto para no demorar el test
  cut('_generalBonusUntilMs'), cut('_generalBonusAmount'), cut('_generalBonusRuleText'),
  cut('getGeneralDepositBonusConfig'), cut('_generalBonusDecide'),
  'this.__f = { _generalBonusUntilMs, _generalBonusAmount, _generalBonusRuleText, getGeneralDepositBonusConfig, _generalBonusDecide };'
].join('\n'), ctx);
const { _generalBonusUntilMs: until, _generalBonusAmount: bonus, getGeneralDepositBonusConfig: getCfg, _generalBonusDecide: decide } = ctx.__f;
t('el timeout real de la lectura de saldo es 3 s', /const GENERAL_BONUS_BALANCE_TIMEOUT_MS = 3000;/.test(src));

// ---------- fecha ----------
t('fin del día 30-nov en hora argentina', until('2026-11-30') === Date.UTC(2026, 11, 1, 3, 0, 0) - 1);
t('el último minuto del día todavía vale', new Date('2026-12-01T02:59:00Z').getTime() < until('2026-11-30'));
t('pasada la medianoche argentina ya no vale', new Date('2026-12-01T03:00:00Z').getTime() > until('2026-11-30'));
t('31 de noviembre no existe', until('2026-11-31') === null);
t('30 de febrero no existe', until('2026-02-30') === null);
t('mes 13 no existe', until('2026-13-01') === null);
t('texto roto', until('30/11/2026') === null && until('') === null && until(null) === null);
t('31 de diciembre vale', until('2026-12-31') === Date.UTC(2027, 0, 1, 3, 0, 0) - 1);

// ---------- monto ----------
t('20% sin tope', bonus(10000, { pct: 20, capArs: 0, excessPct: 0 }) === 2000);
t('20% hasta 50.000 y 5% del resto', bonus(100000, { pct: 20, capArs: 50000, excessPct: 5 }) === 12500);
t('con tope y resto en 0 el bono se frena en el tope', bonus(100000, { pct: 20, capArs: 50000, excessPct: 0 }) === 10000);
t('carga menor al tope', bonus(1000, { pct: 20, capArs: 50000, excessPct: 5 }) === 200);
t('carga 0 o inválida no da bono', bonus(0, { pct: 20, capArs: 0, excessPct: 0 }) === 0 && bonus('x', { pct: 20, capArs: 0, excessPct: 0 }) === 0);
t('redondea para abajo', bonus(999, { pct: 15, capArs: 0, excessPct: 0 }) === 149);

const future = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
const past = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
const oldUser = { username: 'juan', platform: 'jugaygana' };
const newUser = { username: 'pepe', platform: 'partner' };
function reset(cfg) { state.cfg = cfg; state.platCfg = null; state.balance = null; state.balanceDelayMs = 0; state.balanceMigrating = false; }

(async () => {
  // ---------- config ----------
  reset(null);
  let c = await getCfg();
  t('sin config: apagado', c.active === false && c.enabled === false);
  reset({ enabled: true, pct: 20, untilDate: past });
  t('fecha vencida: no activo (se apaga solo)', (await getCfg()).active === false);
  reset({ enabled: true, pct: 20, untilDate: null });
  t('sin fecha de fin: no activo', (await getCfg()).active === false);
  reset({ enabled: true, pct: 20, untilDate: future });
  t('con fecha futura: activo', (await getCfg()).active === true);
  reset({ enabled: true, pct: 500, untilDate: future });
  t('% fuera de rango vuelve al de fábrica (20)', (await getCfg()).pct === 20);
  reset({ enabled: true, pct: 20, untilDate: future, rolloverX: 7 });
  t('rollover fuera de las opciones del panel = el del flujo', (await getCfg()).rolloverX === null);
  reset({ enabled: true, pct: 20, untilDate: future, rolloverX: 5 });
  t('rollover válido se guarda', (await getCfg()).rolloverX === 5);

  // ---------- decisión: va el mayor ----------
  reset({ enabled: false, pct: 20, untilDate: future });
  t('apagado: no va', (await decide(oldUser, 10000, { others: 0 })).apply === false);
  reset({ enabled: true, pct: 20, untilDate: future });
  let d = await decide(oldUser, 10000, { others: 0 });
  t('sin otro bono: va el general', d.apply === true && d.amount === 2000);
  d = await decide(oldUser, 10000, { others: 1500 });
  t('general MAYOR que el otro bono: va el general', d.apply === true && d.amount === 2000 && d.others === 1500);
  d = await decide(oldUser, 10000, { others: 2000 });
  t('empate: queda lo de siempre', d.apply === false);
  d = await decide(oldUser, 10000, { others: 10000 });
  t('otro bono mayor (ej. 100% de 1ª carga): queda el otro', d.apply === false);
  t('sin rollover propio: rolloverX null (va el flujo bonoAuto)', (await decide(oldUser, 10000, {})).rolloverX === null);

  // ---------- límites de bono de jugaygana.io (solo partner) ----------
  reset({ enabled: true, pct: 20, untilDate: future });
  state.platCfg = { bonus: { fixed_min: 500, fixed_max: 1500, multipliers: [0, 3, 5] } };
  d = await decide(newUser, 10000, { others: 0 });
  t('partner: arriba del máximo se recorta al máximo', d.apply === true && d.amount === 1500 && /máximo/.test(d.clipNote));
  d = await decide(newUser, 2000, { others: 0 });
  t('partner: debajo del mínimo no va (y avisa)', d.apply === false && /mínimo/.test(d.belowMinNote));
  d = await decide(newUser, 2000, { others: 1000 });
  t('partner: debajo del mínimo sin ganar no avisa', d.apply === false && d.belowMinNote === '');
  d = await decide(oldUser, 10000, { others: 0 });
  t('JUGAYGANA vieja: sin límites de bono', d.apply === true && d.amount === 2000 && d.clipNote === '');

  // ---------- rollover propio ajustado a lo que permite la plataforma ----------
  reset({ enabled: true, pct: 20, untilDate: future, rolloverX: 2 });
  state.platCfg = { bonus: { multipliers: [0, 3, 5] } };
  t('rollover x2 no permitido → x3 (el más cercano hacia arriba)', (await decide(newUser, 10000, {})).rolloverX === 3);
  reset({ enabled: true, pct: 20, untilDate: future, rolloverX: 0 });
  t('rollover 0 = libre', (await decide(newUser, 10000, {})).rolloverX === 0);
  reset({ enabled: true, pct: 20, untilDate: future, rolloverX: 5 });
  t('rollover con config ilegible queda el elegido', (await decide(newUser, 10000, {})).rolloverX === 5);

  // ---------- saldo máximo (#268) ----------
  reset({ enabled: true, pct: 20, untilDate: future, maxBalanceArs: 500 });
  state.balance = 800;
  d = await decide(oldUser, 10000, { others: 0 });
  t('saldo ≥ tope: sin general (y nota)', d.apply === false && /saldo/.test(d.skippedNote));
  state.balance = 100;
  d = await decide(oldUser, 10000, { others: 0 });
  t('saldo < tope: va el general sin notas', d.apply === true && !d.uncheckedNote && !d.skippedNote);
  state.balance = null;
  d = await decide(oldUser, 10000, { others: 0 });
  t('saldo ilegible: va CON el bono + nota "sin revisar"', d.apply === true && /SIN revisar/.test(d.uncheckedNote));
  state.balance = 100; state.balanceDelayMs = 400;
  const t0 = Date.now();
  d = await decide(oldUser, 10000, { others: 0 });
  t('saldo lento: no espera más del tope y va con nota', d.apply === true && /no respondió a tiempo/.test(d.uncheckedNote) && (Date.now() - t0) < 380);
  state.balanceDelayMs = 0; state.balanceMigrating = true;
  d = await decide(oldUser, 10000, { others: 0 });
  t('cuenta mudándose: el saldo NO cuenta como $0 → "sin revisar"', d.apply === true && /mudando/.test(d.uncheckedNote));
  state.balanceMigrating = false; state.balance = 800;
  d = await decide(oldUser, 10000, { others: 5000 });
  t('si el general no gana, ni se lee el saldo (sin nota)', d.apply === false && d.skippedNote === '');

  // ---------- candados en el código ----------
  const auto = cut('hgcashAutoCarga');
  const iDec = auto.indexOf('_generalBonusDecide('), iDep = auto.indexOf('plat.depositToUser(');
  t('auto: se decide ANTES de acreditar la carga', iDec > 0 && iDep > 0 && iDec < iDep);
  t('auto: multicuenta por banco ⇒ sin general', /if \(!_dupBank\) \{\s*try \{\s*const _gbCfg/.test(auto));
  t('auto: compite contra el bono app y, sin él, contra el lote', /_peekAppBonusAmount\(user, Number\(amount\), preBalance\)/.test(auto) && /_appPk > 0 \? _appPk : await _peekLoteBonusAmount/.test(auto));
  t('auto: con el general no corre el bono app', /\} else if \(_genGo\) \{[\s\S]*?_creditGeneralBonus[\s\S]*?\} else \{\s*appBonus = await _hgcashApplyAppBonus/.test(auto));
  t('auto: con el general no corre el lote', auto.includes('if (!appBonus.applied && !_dupBank && !_genGo) {'));
  t('auto: reference estable por transferencia', auto.includes('reference: `vip-hggen-${chargeKey || movement.movementId}`'));
  const man = src.slice(src.indexOf("app.post('/api/admin/deposit'"), src.indexOf("app.post('/api/admin/deposit'") + 60000);
  const mDec = man.indexOf('_generalBonusDecide('), mDep = man.indexOf('plat.depositToUser(');
  t('manual: se decide ANTES de acreditar la carga', mDec > 0 && mDep > 0 && mDec < mDep);
  t('manual: compite contra lo que REALMENTE se daría (app pisa cajero; lote solo sin ninguno)', man.includes('others: _generalBonusOthersManual(_appPk, _agentB, _lotePk)') && !/Math\.max\(_appPk, _agentB, _lotePk\)/.test(man));
  // #224b: la regla "va el mayor" de la carga manual
  const othersMan = new Function(cut('_generalBonusOthersManual') + '; return _generalBonusOthersManual;')();
  t('others: el bono app pisa a un bono MAYOR del cajero', othersMan(1000, 5000, 0) === 1000);
  t('others: sin bono app, va el del cajero', othersMan(0, 5000, 0) === 5000);
  t('others: sin app ni cajero, el lote', othersMan(0, 0, 3000) === 3000);
  t('others: sin nada, 0', othersMan(0, 0, 0) === 0 && othersMan(null, undefined, NaN) === 0);
  t('others: el lote no corre si hay bono del cajero', othersMan(0, 100, 9000) === 100);
  // el override del bono app sobre el del cajero sigue en el código (si cambia, revisar _generalBonusOthersManual)
  t('manual: el bono app de 1ª carga pisa el bonus del cajero', /_appFirst = \{ branch, expected, agentBonus: parseFloat\(bonus\) \|\| 0[^}]*\};\s*bonus = String\(expected\);/.test(man));
  t('manual: el lote solo corre sin otro bono', man.includes('if (!bonusRequested && !_dupBankManual) {'));
  // #224b: multicuenta por el titular de la transferencia elegida (solo para el general)
  t('manual: con transferencia elegida, chequea el titular de ESA transferencia', man.includes('if (!_genPreDup && _bankClaimed) _genDupMv = await _findBankMultiAccount(_bankClaimed, user.id);') && man.includes('if (!_genPreDup && !_genDupMv) {'));
  t('manual: el chequeo por titular solo frena el general (no toca _dupBankManual)', man.includes('const _dupBankManual = _genPreDup !== undefined ? _genPreDup : await _bankMultiAccountForUser(user.id);'));
  t('manual: _findBankMultiAccount recibe (movimiento, userId)', /async function _findBankMultiAccount\(movement, userId\)/.test(src));
  // #224b: bono ambiguo ⇒ nunca "reintentá"
  t('manual: bono del cajero / app ambiguo ⇒ _alertMoneyAmbiguous', /if \(!bonusActuallyApplied && bonusJgResult && bonusJgResult\.ambiguous\) \{[\s\S]{0,300}_alertMoneyAmbiguous\(/.test(man));
  t('manual: bono app ambiguo NO devuelve el cupón', /\} else if \(bonusJgResult && bonusJgResult\.ambiguous\) \{[\s\S]{0,500}NO lo repitas[\s\S]{0,200}\} else \{\s*\/\/ Deshacer la marca del cupón/.test(man));
  t('manual: respuesta con bonusAmbiguous y mensaje propio', man.includes('bonusAmbiguous: _bonusAmbiguous,') && /_bonusAmbiguous\s*\?\s*`[^`]*NO lo repitas: verificá el saldo en la plataforma/.test(man));
  t('manual: la respuesta trae el bono efectivo', man.includes('bonusAmount: _bonusEff,') && man.includes("bonusKind: _genGo ? 'general'"));
  t('manual: la nota interna de "reintentá" no sale con bono ambiguo', man.includes('!(_genRes && _genRes.ambiguous) && !(bonusJgResult && bonusJgResult.ambiguous)'));
  t('manual: lote ambiguo también avisa al panel', man.includes('_loteClaim = _lc; _loteAmbiguousAmt = _loteAmt;'));
  // #224b: el bono de lote automático deja UNA sola Transaction (la de notif_batch_auto)
  t('manual: sin Transaction genérica duplicada del lote', man.includes('bonusJgResult?.success && !_genGo && !_loteClaim)'));
  t('manual: multicuenta ⇒ sin general', man.includes('const _genGo = !!(_genDec && _genDec.apply && !_dupBankManual);'));
  t('manual: con el general no corre el bono app de 1ª carga', man.includes('if (!_dupBankManual && !_genGo) {'));
  t('manual: el general no se acredita dos veces', man.includes('if (bonusRequested && !_genGo) {'));
  t('manual: no gasta la promo, el fueguito ni el cupón', man.includes('!_loteClaim && !_genGo) { // #224: el bono general no gasta') && man.includes('bonusActuallyApplied && !_loteClaim && !_genGo) { // #149') && man.includes('!_loteClaim && !_genGo && parseFloat(bonus) >= _cupon100Threshold'));
  t('manual: sin Transaction de bono duplicada', man.includes('bonusJgResult?.success && !_genGo && '));
  t('manual: un bono general ambiguo no pide reintentar', man.includes('!(_genRes && _genRes.ambiguous)'));
  const cr = cut('_creditGeneralBonus');
  t('crédito por plat.creditUserBalance con flujo bonoAuto', /plat\.creditUserBalance\(/.test(cr) && /rolloverFlow: 'bonoAuto'/.test(cr) && /opts\.rolloverX = dec\.rolloverX/.test(cr));
  t('descripción empieza por el TIPO en mayúsculas', /description: `BONO general de carga — /.test(cr));
  t('ambiguo ⇒ _alertMoneyAmbiguous (sin reintento)', /credit\.ambiguous[\s\S]*_alertMoneyAmbiguous/.test(cr) && !/for \(|while \(/.test(cr));
  t('Transaction con el monto PEDIDO y _giftMetaFields (#222)', /amount: dec\.amount/.test(cr) && /\.\.\._giftMetaFields\(credit\)/.test(cr) && !/mergedTotal/.test(cr));
  t('mensaje al cliente editable (/sys_deposit_general_bonus)', src.includes("renderSystemCommand('/sys_deposit_general_bonus'") && src.includes("name: '/sys_deposit_general_bonus'"));
  t('el POST es solo del admin general', /app\.post\('\/api\/admin\/general-deposit-bonus'[\s\S]{0,200}req\.user\.role !== 'admin'/.test(src));
  t('el POST exige fecha y como máximo 3 meses', /Poné hasta qué día vale el bono/.test(src) && /92 \* 24 \* 3600 \* 1000/.test(src));
  t('el bono general requiere fecha de fin para estar activo', /c\.active = c\.enabled === true && c\.pct > 0 && !!c\.untilMs && Date\.now\(\) < c\.untilMs/.test(src));
  const dups = (src.match(/^(async )?function [A-Za-z0-9_$]+/gm) || []).map((s) => s.split(' ').pop());
  t('ninguna función declarada dos veces en server.js', new Set(dups).size === dups.length);
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'adminprivado2026', 'index.html'), 'utf8');
  const adm = fs.readFileSync(path.join(__dirname, '..', 'public', 'adminprivado2026', 'admin.js'), 'utf8');
  t('panel: bono ambiguo ⇒ "NO lo repitas" (no "Reintentá")', /if \(data\.bonusAmbiguous === true\) \{[\s\S]{0,400}NO lo repitas: verificá el saldo en la plataforma/.test(adm));
  t('panel: el toast muestra el bono efectivo, no el tipeado', adm.includes("const effBonus = (typeof data.bonusAmount === 'number') ? data.bonusAmount : bonus;") && !adm.includes('BONUS $${bonus} NO se aplicó') && !adm.includes('formatMoney(amount + bonus)'));
  t('panel: la tarjeta llama a funciones expuestas en window', html.includes('onclick="saveGeneralDepositBonusCfg()"') && adm.includes('window.saveGeneralDepositBonusCfg = saveGeneralDepositBonusCfg') && adm.includes('window._gbPreview = _gbPreview'));

  console.log(`\n${bad ? '❌' : '✅'} bono general: ${ok} OK, ${bad} con error`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
