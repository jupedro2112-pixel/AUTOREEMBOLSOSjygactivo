// #265 — multicuenta por banco "dormida": la otra cuenta del mismo titular no carga hace más de 7 días ⇒ la que carga es la
// principal y lleva los bonos automáticos (menos el de primera carga). Corre sin node_modules: recorta el bloque de server.js.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('// ===== #265 MULTICUENTA DORMIDA ====='), b = src.indexOf('// ===== fin #265 MULTICUENTA DORMIDA =====');
let ok = 0, bad = 0; const t = (n, c, x) => { if (c) ok++; else { bad++; console.log('  ✗ ' + n + (x ? ' :: ' + JSON.stringify(x) : '')); } };
t('el bloque existe', a > 0 && b > a);
function world(o) {
  const S = Object.assign({ users: [{ id: 'o1', username: 'vieja', isBlocked: false }], txById: false, txByName: false, mov: false, others: ['o1'], fail: false }, o);
  const User = { find: () => ({ select: () => ({ lean: async () => { if (S.fail) throw new Error('db'); return S.users; } }) }) };
  const Transaction = { exists: async (q) => (q.userId ? S.txById : S.txByName) };
  const BankMovement = { exists: async () => S.mov, distinct: async () => S.others };
  const fn = new Function('User', 'Transaction', 'BankMovement', 'BANK_IDENTITY_STATES', '_bankIdentityOr', 'logger', src.slice(a, b) + '\nreturn { _bankDupDormant, _bankDupMovementDormant, _bankDupSoftNote, BANK_DUP_ACTIVE_DAYS };');
  return Object.assign(fn(User, Transaction, BankMovement, ['auto_charged'], (m) => (m && m.fromKey ? [{ fromKey: m.fromKey }] : []), { warn() {} }), { S });
}
(async () => {
  let w = world({});
  t('la otra cuenta no cargó en 7 días y no está bloqueada ⇒ dormida (la que carga es la principal)', (await w._bankDupDormant(['o1'])) === true && w.BANK_DUP_ACTIVE_DAYS === 7);
  w = world({ txById: true }); t('la otra cuenta cargó esta semana ⇒ sigue siendo multicuenta', (await w._bankDupDormant(['o1'])) === false);
  w = world({ txByName: true }); t('…también si la carga quedó anotada solo por nombre de usuario', (await w._bankDupDormant(['o1'])) === false);
  w = world({ mov: true }); t('…o si el banco le vinculó una transferencia esta semana', (await w._bankDupDormant(['o1'])) === false);
  w = world({ users: [{ id: 'o1', username: 'vieja', isBlocked: true }] }); t('otra cuenta BLOQUEADA ⇒ no se afloja', (await w._bankDupDormant(['o1'])) === false);
  w = world({ users: [] }); t('otra cuenta que no se pudo leer ⇒ no se afloja', (await w._bankDupDormant(['o1'])) === false);
  w = world({ fail: true }); t('error de la base ⇒ se trata como multicuenta (lo de antes)', (await w._bankDupDormant(['o1'])) === false);
  w = world({}); t('sin cuentas, o demasiadas ⇒ no se afloja', (await w._bankDupDormant([])) === false && (await w._bankDupDormant(Array.from({ length: 21 }, (_, i) => 'x' + i))) === false);
  w = world({ others: ['o1', 'o2'], users: [{ id: 'o1', username: 'vieja' }, { id: 'o2', username: 'otra' }] }); t('por movimiento: mira TODAS las otras cuentas del titular', (await w._bankDupMovementDormant({ fromKey: 'josemiguel' }, 'yo')) === true);
  w = world({}); t('por movimiento sin identidad ⇒ no se afloja', (await w._bankDupMovementDormant({}, 'yo')) === false);
  t('la nota interna lo explica', /cuenta activa/.test(w._bankDupSoftNote('@vieja')) && /primera carga/.test(w._bankDupSoftNote('@vieja')));
  t('carga automática: dormida ⇒ deja de contar como multicuenta pero SIN bono de 1ª carga', /if \(_dupBank && await _bankDupMovementDormant\(movement, user\.id\)\) \{ _dupSoft = _dupBank; _dupBank = null; \}/.test(src) && /_hgcashApplyAppBonus\(user, Number\(amount\), preBalance, chargeKey \|\| movement\.movementId, \{ noFirst: !!_dupSoft \}\)/.test(src) && /if \(cfg\.firstEnabled && !noFirst\) \{ \/\/ #265/.test(src));
  t('carga manual: igual (general / lote sí, 1ª carga no)', /if \(!_dupBankManual && !_dupSoftManual && !_genGo\) \{/.test(src) && (src.match(/_dupSoftManual = _genPreDup; _genPreDup = null;/g) || []).length === 2 && /firstOnly: true, noFirst: !!_dupSoftManual/.test(src));
  t('no mueve plata ni escribe nada', !/plat\.|\.update(One|Many)?\(|\.create\(|findOneAndUpdate/.test(src.slice(a, b)));
  console.log(`${ok} OK · ${bad} fallas`); process.exit(bad ? 1 : 0);
})();
