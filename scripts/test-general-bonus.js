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
  t('auto: compite contra el bono app y, sin él, contra el lote', /_peekAppBonusAmount\(user, Number\(amount\), preBalance, \{ noFirst: !!_dupSoft \}\)/.test(auto) && /_appPk > 0 \? _appPk : await _peekLoteBonusAmount/.test(auto));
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
  t('manual: con el general no corre el bono app de 1ª carga', man.includes('if (!_dupBankManual && !_dupSoftManual && !_genGo) {'));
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

  // ---------- #226 (M2 / B6): el bono se decidió con el usuario en la VIEJA y la propia carga lo MUDÓ ----------
  {
    const S = { platform: 'jugaygana', pcfg: null, pcfgCalls: 0, credit: { success: true, platform: 'partner', data: { transfer_id: 't1' } }, creditArgs: null, creditCalls: 0, notes: [], alerts: [], traces: [], txs: [] };
    const c2 = {
      bonusRollover: require('../src/utils/bonusRollover'), logger: { info() {}, warn() {}, error() {} }, uuidv4: () => 'tx-' + (S.txs.length + 1),
      jugaygana: { errToString: (e) => String((e && e.message) || e || '') },
      girox: { getPlatformConfig: async () => { S.pcfgCalls++; return S.pcfg ? { success: true, config: S.pcfg } : { success: false }; } },
      User: { findOne: () => ({ select: () => ({ lean: async () => ({ platform: S.platform }) }) }) },
      Transaction: { create: async (d) => { S.txs.push(d); return d; }, updateOne: async (q, u) => { S.traces.push({ q, gb: u.$set['metadata.generalBonus'] }); return { matchedCount: 1 }; } },
      plat: { creditUserBalance: async (...a) => { S.creditCalls++; S.creditArgs = a; if (S.credit === 'throw') throw new Error('boom'); return S.credit; } },
      _emitAdminOnlyChatNote: async (id, un, txt) => { S.notes.push(txt); }, _alertMoneyAmbiguous: async (ctxTxt, id, un, amt, err, pf) => { S.alerts.push({ c: ctxTxt, amt, pf }); },
      _giftMetaFields: () => ({}), setTimeout: (fn) => setTimeout(fn, 0), Promise, Date, Math, Number, String, Object, JSON
    };
    vm.createContext(c2);
    vm.runInContext([cut('_generalBonusTrace'), cut('_generalBonusPartnerAdjust'), cut('_creditGeneralBonus'), 'this.__g = { _creditGeneralBonus, _generalBonusPartnerAdjust };'].join('\n'), c2);
    const credit = c2.__g._creditGeneralBonus; const usr = { id: 'u1', username: 'pepe', jugayganaUserId: 5 };
    const reset = (o) => Object.assign(S, { platform: 'jugaygana', pcfg: null, pcfgCalls: 0, credit: { success: true, platform: 'partner', data: {} }, creditArgs: null, creditCalls: 0, notes: [], alerts: [], traces: [], txs: [] }, o || {});
    const decOld = (o) => Object.assign({ apply: true, amount: 2000, pct: 20, rule: '20%', others: 0, partner: false }, o || {});
    const lim = { bonus: { fixed_min: 3000, fixed_max: 0, multipliers: [0, 1, 2, 3, 5, 10] } };
    // sigue en la vieja: nada cambia y no se consulta la config de jugaygana.io
    reset(); let d = decOld(); let rr = await credit(usr, 10000, d, { reference: 'vip-genbono-D1', depositTxId: 'D1' });
    t('#226 M2 sigue en la VIEJA ⇒ se acredita igual que antes, sin consultar jugaygana.io', rr.applied && rr.amount === 2000 && S.pcfgCalls === 0 && S.creditArgs[1] === 2000 && S.notes.length === 0 && d.partner === false);
    // mudado POR la carga + bono menor al mínimo
    reset({ platform: 'partner', pcfg: lim }); d = decOld(); rr = await credit(usr, 10000, d, { reference: 'vip-genbono-D2', depositTxId: 'D2' });
    t('#226 M2 mudado POR la carga + bono menor al mínimo de jugaygana.io ⇒ no se acredita, nota interna, sin alerta', !rr.applied && rr.belowMin === true && S.creditCalls === 0 && S.alerts.length === 0 && S.notes.some((n) => /se mudó a jugaygana\.io con esta carga/.test(n) && /mínimo/.test(n)));
    t('#226 B6 …y queda el rastro `below_min` en la carga', S.traces.length === 1 && S.traces[0].q.id === 'D2' && S.traces[0].gb.status === 'below_min' && S.traces[0].gb.amount === 2000);
    // mayor al máximo ⇒ se recorta; rollover ajustado al permitido
    reset({ platform: 'partner', pcfg: { bonus: { fixed_min: 0, fixed_max: 1500, multipliers: [0, 1, 2, 3, 10] } } }); d = decOld({ rolloverX: 5 }); rr = await credit(usr, 10000, d, { reference: 'vip-genbono-D3', depositTxId: 'D3' });
    t('#226 M2 mudado POR la carga + bono mayor al máximo ⇒ se recorta (el monto contable es lo acreditado) y avisa', rr.applied && rr.amount === 1500 && S.creditArgs[1] === 1500 && S.txs.length === 1 && S.txs[0].amount === 1500 && d.amount === 1500 && S.notes.some((n) => /máximo de bono/.test(n)));
    t('#226 M2 el rollover propio se ajusta al permitido por jugaygana.io', (S.creditArgs[3] || {}).rolloverX === c2.bonusRollover.resolveGlobalRollover({ enabled: true, x: 5 }, [0, 1, 2, 3, 10]).effective && d.partner === true);
    // config ilegible ⇒ se manda como está
    reset({ platform: 'partner', pcfg: null }); d = decOld({ rolloverX: 5 }); rr = await credit(usr, 10000, d, { reference: 'r', depositTxId: 'D4' });
    t('#226 M2 config de jugaygana.io ilegible ⇒ se manda como está', rr.applied && rr.amount === 2000 && (S.creditArgs[3] || {}).rolloverX === 5);
    // decidido ya como mudado ⇒ no se ajusta dos veces
    reset({ platform: 'partner', pcfg: lim }); d = decOld({ partner: true }); rr = await credit(usr, 10000, d, { reference: 'r', depositTxId: 'D5' });
    t('#226 M2 decidido ya como mudado ⇒ no se vuelve a ajustar', rr.applied && rr.amount === 2000 && S.pcfgCalls === 0);
    // B6: ambiguo / fallado dejan rastro; la alerta lleva reference y plataforma
    reset({ credit: { success: false, ambiguous: true, error: 'timeout', platform: 'partner' } }); d = decOld({ partner: true }); rr = await credit(usr, 10000, d, { reference: 'vip-genbono-D6', depositTxId: 'D6' });
    t('#226 B6 AMBIGUO ⇒ metadata.generalBonus { status, amount, reference } en la carga', rr.ambiguous === true && S.traces.length === 1 && S.traces[0].q.id === 'D6' && S.traces[0].gb.status === 'ambiguous' && S.traces[0].gb.amount === 2000 && S.traces[0].gb.reference === 'vip-genbono-D6');
    t('#226 B6 la alerta lleva la reference y la plataforma', S.alerts.length === 1 && /ref vip-genbono-D6/.test(S.alerts[0].c) && S.alerts[0].pf === 'partner');
    reset({ credit: { success: false, error: 'rechazado' } }); d = decOld(); rr = await credit(usr, 10000, d, { reference: 'vip-genbono-D7', depositTxId: 'D7' });
    t('#226 B6 fallo LIMPIO ⇒ rastro `failed`, sin alerta', !rr.applied && !rr.ambiguous && S.traces.length === 1 && S.traces[0].gb.status === 'failed' && S.alerts.length === 0);
    reset({ credit: 'throw' }); d = decOld(); rr = await credit(usr, 10000, d, { reference: 'vip-genbono-D8', depositTxId: 'D8' });
    t('#226 excepción al acreditar ⇒ AMBIGUO (alerta + rastro), nunca "falló, reintentá"', rr.ambiguous === true && S.alerts.length === 1 && S.traces[0].gb.status === 'ambiguous');
    // candados en el código de los llamadores
    t('#226 auto: bono app AMBIGUO ⇒ no se reserva el lote encima', /const _lcH = appBonus\.blockOthers \? \{ claimed: false \} : await claimAutoPromoPercent\(user, 'auto-hgcash'\);/.test(auto));
    t('#226 manual: si iba el general (aunque no se dio por el mínimo) no cae al lote', /const _lc = _genGo \? \{ claimed: false \} : await claimAutoPromoPercent\(/.test(man));
    t('#226 M1: sync-jugaygana responde 400 a un mudado o mudándose', /app\.post\('\/api\/users\/:id\/sync-jugaygana'[\s\S]{0,1500}platform === 'partner'[\s\S]{0,300}status\(400\)/.test(src));
    t('#226 M3: POST /api/admin/users valida el nombre', /app\.post\('\/api\/admin\/users', authMiddleware, adminMiddleware[\s\S]{0,700}if \(!validateUsername\(username\)\)/.test(src));
    t('#226 M3: el nombre se guarda ya recortado (se valida y se guarda el mismo valor)', /app\.post\('\/api\/admin\/users', authMiddleware, adminMiddleware[\s\S]{0,300}const username = typeof req\.body\.username === 'string' \? req\.body\.username\.trim\(\) : req\.body\.username;/.test(src));
    t('#226 reembolsos: los tres reclamos liberan la reserva SOLO con platformNotSent', (src.match(/if \(creditErr && creditErr\.platformNotSent === true\) \{\s*await RefundClaim\.deleteOne/g) || []).length === 3 && !/catch \(creditErr\) \{\s*await RefundClaim\.deleteOne/.test(src));
    t('#226 reembolsos: los tres reclamos resuelven el id con _refundJgId y dejan pasar a un nacido en jugaygana.io', (src.match(/const jugayganaUserId = await _refundJgId\(userId, username\);/g) || []).length === 3 && (src.match(/if \(!jugayganaUserId && !\(await _isPartnerUser\(userId\)\)\)/g) || []).length === 3);
    { // #226: regalo de fichas de un lote — una excepción al acreditar es AMBIGUA salvo `platformNotSent`
      const S2 = { thrown: null, alerts: 0 };
      const c3 = { logger: { info() {}, warn() {}, error() {} }, jugaygana: { errToString: (e) => String(e || '') }, uuidv4: () => 'x', Math, Number, String, Date, Object, JSON, Promise,
        plat: { creditUserBalance: async () => { throw S2.thrown; } }, _alertMoneyAmbiguous: async () => { S2.alerts++; },
        _notifBatchCreditCapCheck: async () => null, _emitNotifBatchSecurityAlert() {}, Transaction: { create: async () => ({}), aggregate: async () => [], find: () => ({ lean: async () => [] }), countDocuments: async () => 0 }, getConfig: async () => null, girox: {}, User: {} };
      vm.createContext(c3); let gift = null;
      try { vm.runInContext(cut('_creditNotifBatchGift') + '; this.__n = _creditNotifBatchGift;', c3); gift = c3.__n; } catch (_) {}
      let r1 = null, r2 = null;
      if (gift) {
        try { S2.thrown = Object.assign(new Error('ruta'), { platformNotSent: true }); r1 = await gift({ id: 'u1', username: 'pepe' }, { id: 'b1', amount: 800, rolloverX: 0 }); } catch (e) { r1 = { err: e.message }; }
        const a1 = S2.alerts;
        try { S2.thrown = new Error('socket hang up'); r2 = await gift({ id: 'u1', username: 'pepe' }, { id: 'b1', amount: 800, rolloverX: 0 }); } catch (e) { r2 = { err: e.message }; }
        t('#226 lote de fichas: excepción `platformNotSent` ⇒ fallo limpio (se puede reintentar), sin alerta', r1 && r1.ok === false && !r1.ambiguous && a1 === 0);
        t('#226 lote de fichas: cualquier otra excepción ⇒ AMBIGUA + alerta (la reserva no se libera)', r2 && r2.ok === false && r2.ambiguous === true && S2.alerts === 1);
      } else t('#226 lote de fichas: se pudo recortar _creditNotifBatchGift', false);
      t('#226 lote de fichas: el canje ambiguo deja `creditError` VERIFICAR en el destinatario', /if \(!res2\.ok && res2\.ambiguous\) \{[\s\S]{0,400}'recipients\.\$\.creditError': \('VERIFICAR: '/.test(src));
    }
    { // #226: `verifyPending` es un CAMPO de RefundClaim (estaba escrito dentro de la definición de `transactionId` y no se guardaba)
      const rcSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'models', 'RefundClaim.js'), 'utf8');
      const iT = rcSrc.indexOf('transactionId: {'), iEnd = rcSrc.indexOf('},', iT), iV = rcSrc.indexOf('verifyPending: { type: Boolean');
      t('#226 RefundClaim.verifyPending es un campo propio (fuera de la definición de transactionId)', iT > 0 && iEnd > iT && iV > iEnd && !/verifyPending/.test(rcSrc.slice(iT, iEnd)));
    }
  }

  console.log(`\n${bad ? '❌' : '✅'} bono general: ${ok} OK, ${bad} con error`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
