/**
 * #242 — CBU POR DNI. Test en frío (sin base ni red): ejecuta `src/services/dniCbu.js` y el bloque REAL de server.js
 * (entre `// ===== #242 CBU POR DNI` y `// ===== fin #242 CBU POR DNI =====`) con dobles, y controla por MUTACIÓN que cada
 * regla importante esté de verdad cubierta (se rompe el código a propósito y el test tiene que notarlo).
 * Uso: node scripts/test-dni-cbu.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const MM = require('./_mini-mongo');

let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };
const all = (name, arr) => { const f = arr.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0); t(name + (f.length ? ' [casos ' + f.join(',') + ']' : ''), f.length === 0); };
const srv = read('server.js');
const svcSrc = read('src/services/dniCbu.js');
const between = (text, a, b) => { const i = text.indexOf(a); if (i < 0) return ''; const j = text.indexOf(b, i + a.length); return j > i ? text.slice(i, j) : ''; };
const loadSvc = (src) => { const m = { exports: {} }; new Function('module', 'exports', 'require', src)(m, m.exports, require); return m.exports; }; // eslint-disable-line no-new-func
const D = loadSvc(svcSrc);
const mut = (src, a, b) => { if (!src.includes(a)) throw new Error('mutación: no se encontró «' + a.slice(0, 60) + '»'); return src.replace(a, b); };

// CUIT/CUIL válido a partir de prefijo + 8 dígitos (calcula el verificador; null si no existe para ese prefijo).
function mkCuit(pref, dni8) {
  const base = String(pref) + String(dni8).padStart(8, '0');
  const w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]; let s = 0; for (let i = 0; i < 10; i++) s += Number(base[i]) * w[i];
  const r = 11 - (s % 11); const dv = r === 11 ? 0 : (r === 10 ? null : r);
  return dv == null ? null : base + dv;
}
const mkP = (dni8) => mkCuit('20', dni8) || mkCuit('27', dni8) || mkCuit('23', dni8) || mkCuit('24', dni8);
const fmtCuit = (c) => c.slice(0, 2) + '-' + c.slice(2, 10) + '-' + c.slice(10);
// CBU válido (22 dígitos con sus dos verificadores)
function mkCbu(bank7, acct13) {
  const dv = (d, w) => { let s = 0; for (let i = 0; i < w.length; i++) s += Number(d[i]) * w[i]; return (10 - (s % 10)) % 10; };
  return bank7 + dv(bank7, [7, 1, 3, 9, 7, 1, 3]) + acct13 + dv(acct13, [3, 9, 7, 1, 3, 9, 7, 1, 3, 9, 7, 1, 3]);
}
const CBU_SP = mkCbu('2850590', '9409418135201'), CBU_ALL = mkCbu('0170099', '2200000067797'), CBU_HG = mkCbu('0000031', '0001234567890');

(async () => {
  // =====================================================================================================================
  // 1) NORMALIZACIÓN: siempre el DNI, nunca el CUIT/CUIL. Ante la duda, null.
  // =====================================================================================================================
  const c20 = mkCuit('20', 12345678), c27 = mkCuit('27', 33444555), c23 = mkCuit('23', 28999111), c24 = mkCuit('24', 40111222);
  const c20low = mkCuit('20', 9500000); // DNI de 7 dígitos dentro de un CUIT (0 a la izquierda)
  const e30 = mkCuit('30', 71234567), e33 = mkCuit('33', 69345023), e34 = mkCuit('34', 99903208);
  const badDv = c20.slice(0, 10) + ((Number(c20[10]) + 1) % 10);
  const battery = (X) => [
    ['CUIT 20 corrido → DNI', X.dniFromIdDoc(c20) === '12345678'],
    ['CUIT 20 con guiones → DNI', X.dniFromIdDoc(fmtCuit(c20)) === '12345678'],
    ['CUIT con espacios → DNI', X.dniFromIdDoc(c20.slice(0, 2) + ' ' + c20.slice(2, 10) + ' ' + c20.slice(10)) === '12345678'],
    ['CUIT con barras → DNI', X.dniFromIdDoc(c20.slice(0, 2) + '/' + c20.slice(2, 10) + '/' + c20.slice(10)) === '12345678'],
    ['CUIT con guiones y puntos → DNI', X.dniFromIdDoc(c20.slice(0, 2) + '-12.345.678-' + c20.slice(10)) === '12345678'],
    ['CUIL 27 → DNI', X.dniFromIdDoc(fmtCuit(c27)) === '33444555'],
    ['CUIL 23 → DNI', X.dniFromIdDoc(c23) === '28999111'],
    ['CUIL 24 → DNI', X.dniFromIdDoc(c24) === '40111222'],
    ['CUIT 20-09500000-X → DNI 9500000 (sin el cero)', X.dniFromIdDoc(fmtCuit(c20low)) === '9500000'],
    ['empresa 30 → null', X.dniFromIdDoc(e30) === null && X.dniFromIdDoc(fmtCuit(e30)) === null],
    ['empresa 33 → null', X.dniFromIdDoc(e33) === null],
    ['empresa 34 → null', X.dniFromIdDoc(e34) === null],
    ['otro prefijo (25) → null', X.dniFromIdDoc('25' + '12345678' + '0') === null && X.dniFromIdDoc('25123456781') === null && X.dniFromIdDoc('25123456782') === null],
    ['verificador malo → null', X.dniFromIdDoc(badDv) === null && X.dniFromIdDoc(fmtCuit(badDv)) === null],
    ['DNI de 8 dígitos tal cual', X.dniFromIdDoc('12345678') === '12345678'],
    ['DNI de 7 dígitos tal cual', X.dniFromIdDoc('9500000') === '9500000'],
    ['DNI con puntos', X.dniFromIdDoc('12.345.678') === '12345678' && X.dniFromIdDoc('9.500.000') === '9500000'],
    ['DNI con cero a la izquierda', X.dniFromIdDoc('09500000') === '9500000'],
    ['DNI con rótulo alrededor', X.dniFromIdDoc('DNI: 12.345.678') === '12345678' && X.dniFromIdDoc('CUIL ' + fmtCuit(c27) + ' ') === '33444555'],
    ['número JS (DNI)', X.dniFromIdDoc(12345678) === '12345678'],
    ['número JS (CUIT)', X.dniFromIdDoc(Number(c20)) === '12345678'],
    ['6 dígitos → null', X.dniFromIdDoc('123456') === null && X.dniFromIdDoc('00123456') === null],
    ['9 dígitos → null', X.dniFromIdDoc('123456789') === null],
    ['10 dígitos (teléfono) → null', X.dniFromIdDoc('1155554444') === null && X.dniFromIdDoc('11 5555-4444') === null],
    ['12+ dígitos → null', X.dniFromIdDoc(c20 + '1') === null && X.dniFromIdDoc('123456789012345') === null],
    ['CBU de 22 dígitos → null', X.dniFromIdDoc(CBU_SP) === null],
    ['CUIT con un CBU al lado → null', X.dniFromIdDoc(fmtCuit(c20) + ' ' + CBU_SP) === null && X.dniFromIdDoc('CUIT ' + fmtCuit(c20) + ' CBU ' + CBU_SP) === null],
    ['DNI con un teléfono al lado → null', X.dniFromIdDoc('12345678 tel 1155554444') === null && X.dniFromIdDoc('12345678 1155554444') === null],
    ['dos documentos DISTINTOS → null', X.dniFromIdDoc('DNI 12345678 / DNI 33444555') === null && X.dniFromIdDoc(fmtCuit(c20) + ' y ' + fmtCuit(c27)) === null],
    ['el mismo documento dos veces (CUIT + DNI) → ese DNI', X.dniFromIdDoc('CUIT ' + fmtCuit(c20) + ' DNI 12.345.678') === '12345678'],
    ['dos números de 4 dígitos NO forman un DNI', X.dniFromIdDoc('1234 5678') === null],
    ['fecha / monto / número de operación → null', X.dniFromIdDoc('27/08/2026') === null && X.dniFromIdDoc('$ 12.500,50') === null && X.dniFromIdDoc('op 000123') === null],
    ['vacío / espacios / null / undefined → null', X.dniFromIdDoc('') === null && X.dniFromIdDoc('   ') === null && X.dniFromIdDoc(null) === null && X.dniFromIdDoc(undefined) === null],
    ['objeto / array / booleano → null', X.dniFromIdDoc({ dni: '12345678' }) === null && X.dniFromIdDoc(['12345678']) === null && X.dniFromIdDoc(true) === null],
    ['número JS no entero / negativo / NaN → null', X.dniFromIdDoc(1234567.8) === null && X.dniFromIdDoc(-12345678) === null && X.dniFromIdDoc(NaN) === null && X.dniFromIdDoc(Infinity) === null],
    ['texto larguísimo → null', X.dniFromIdDoc('x'.repeat(70) + '12345678') === null],
    ['solo letras → null', X.dniFromIdDoc('sin documento') === null],
    ['DNI 0 / 00000000 → null', X.dniFromIdDoc('00000000') === null && X.dniFromIdDoc('0000000') === null]
  ];
  for (const [n, c] of battery(D)) t('normalización: ' + n, c);
  t('verificador de CUIT: válidos sí, alterado no, formato raro no', D.cuitCheckOk(c20) && D.cuitCheckOk(e30) && !D.cuitCheckOk(badDv) && !D.cuitCheckOk('2012345678') && !D.cuitCheckOk(null));
  t('enmascarado: nunca el DNI entero', D.maskDni('12345678') === '••.•••.678' && !D.maskDni('12345678').includes('12345') && D.maskDni('') === '••••' && D.maskDni(null) === '••••');
  // mutaciones: cada una tiene que hacer fallar la batería
  const fails = (src) => { let X; try { X = loadSvc(src); } catch (_) { return true; } return battery(X).some(([, c]) => !c); };
  t('mutación: sin validar el dígito verificador → se nota', fails(mut(svcSrc, 'if (!cuitCheckOk(d)) return null;', '')));
  t('mutación: aceptar empresas (sin filtro de prefijo) → se nota', fails(mut(svcSrc, 'if (!PERSON_PREFIXES.includes(d.slice(0, 2))) return null; // empresa u otro prefijo', '')));
  t('mutación: devolver el CUIT entero en vez del DNI → se nota', fails(mut(svcSrc, 'n = parseInt(d.slice(2, 10), 10);', 'n = parseInt(d.slice(0, 8), 10);')));
  t('mutación: aceptar cualquier trozo numérico → se nota', fails(mut(svcSrc, 'if (!_FORMS.some((re) => re.test(c))) return null;', '')));
  t('mutación: dos documentos distintos → el primero → se nota', fails(mut(svcSrc, 'return found.size === 1 ? [...found][0] : null;', 'return [...found][0];')));
  t('mutación: sin mínimo de 7 dígitos → se nota', fails(mut(svcSrc, 'if (!Number.isInteger(n) || n < DNI_MIN || n > DNI_MAX) return null;', 'if (!Number.isInteger(n)) return null;')));

  // =====================================================================================================================
  // 2) RANGO y MODOS
  // =====================================================================================================================
  const CFG = D.normalizeConfig({ enabled: true, desde: 40000000, hasta: 60000000, cbu: CBU_SP, alias: 'cuenta.especial', titular: 'TITULAR ESPECIAL SA', banco: 'Banco X', ownDocs: [e30] });
  t('config completa ⇒ activa', CFG.active === true && CFG.complete === true && CFG.cbu === CBU_SP);
  const U = (o) => Object.assign({ id: 'u1', role: 'user' }, o);
  const rangeBattery = (X) => [
    X.inRange('40000000', 40000000, 60000000) === true,           // borde inferior
    X.inRange('60000000', 40000000, 60000000) === true,           // borde superior
    X.inRange('39999999', 40000000, 60000000) === false,
    X.inRange('60000001', 40000000, 60000000) === false,
    X.inRange('95123456', 40000000, 60000000) === false,          // extranjero: afuera
    X.inRange('9500000', 40000000, 60000000) === false,           // 7 dígitos: se compara el NÚMERO (9,5 M), no el texto
    X.inRange('9500000', 9000000, 9999999) === true,
    X.inRange('5000000', 40000000, 60000000) === false,           // 5 millones NO está entre 40 y 60 millones (como texto sí lo estaría)
    X.inRange('abc', 1000000, 99999999) === false && X.inRange('', 1000000, 99999999) === false,
    X.decide(U({ dni: '45000000', dniSource: 'bank' }), CFG) === 'dni',
    X.decide(U({ dni: '45000000', dniSource: 'comprobante' }), CFG) === 'dni',
    X.decide(U({ dni: '45000000', dniSource: 'manual' }), CFG) === 'dni',
    X.decide(U({ dni: '95000000', dniSource: 'bank' }), CFG) === null,
    X.decide(U({}), CFG) === null,                                 // sin DNI ⇒ CBU de todos
    X.decide(U({ dni: '45000000' }), CFG) === null,               // DNI sin fuente conocida: no cuenta
    X.decide(U({ dni: '45000000', dniSource: 'otra' }), CFG) === null,
    X.decide(U({ cbuMode: 'special' }), CFG) === 'manual',        // forzado a especial sin DNI
    X.decide(U({ cbuMode: 'special', dni: '95000000', dniSource: 'bank' }), CFG) === 'manual',
    X.decide(U({ cbuMode: 'normal', dni: '45000000', dniSource: 'bank' }), CFG) === null, // forzado al de todos aunque entre en el rango
    X.decide(U({ cbuMode: 'auto', dni: '45000000', dniSource: 'bank' }), CFG) === 'dni',
    X.decide(U({ cbuMode: 'cualquiera', dni: '45000000', dniSource: 'bank' }), CFG) === 'dni', // modo desconocido = automático
    X.decide(U({ cbuMode: { $ne: 'x' }, dni: '95000000', dniSource: 'bank' }), CFG) === null,
    X.decide(U({ dni: '45000000', dniSource: 'bank' }), Object.assign({}, CFG, { active: false })) === null, // config no activa
    X.decide(U({ dni: '45000000', dniSource: 'bank' }), null) === null,
    X.decide(null, CFG) === null,
    X.decide(U({ dni: 45000000, dniSource: 'bank' }), CFG) === null // el DNI guardado es texto; otra cosa no cuenta
  ];
  all('rango: bordes incluidos, 95M afuera, 7 dígitos por número; modos manual en los dos sentidos; sin DNI ⇒ normal', rangeBattery(D));
  const rfails = (src) => { let X; try { X = loadSvc(src); } catch (_) { return true; } return rangeBattery(X).some((c) => !c); };
  t('mutación: borde superior excluido → se nota', rfails(mut(svcSrc, 'return n >= a && n <= b;', 'return n >= a && n < b;')));
  t('mutación: borde inferior excluido → se nota', rfails(mut(svcSrc, 'return n >= a && n <= b;', 'return n > a && n <= b;')));
  t('mutación: comparar como texto → se nota', rfails(mut(svcSrc, 'return n >= a && n <= b;', 'return String(dni) >= String(desde) && String(dni) <= String(hasta);')));
  t('mutación: el modo "normal" no manda → se nota', rfails(mut(svcSrc, "if (mode === 'normal') return null;", '')));
  t('mutación: el modo "special" no manda → se nota', rfails(mut(svcSrc, "if (mode === 'special') return 'manual';", '')));
  t('mutación: decidir con la config no activa → se nota', rfails(mut(svcSrc, 'if (!cfg || cfg.active !== true || !user) return null;', 'if (!cfg || !user) return null;')));

  // =====================================================================================================================
  // 3) CONFIG: validación estricta
  // =====================================================================================================================
  const good = { enabled: true, desde: '40000000', hasta: '60.000.000', cbu: CBU_SP, alias: 'Cuenta.Especial', titular: 'Titular Especial SA', banco: 'Banco X', ownDocs: [fmtCuit(e30), '12345678'] };
  const P = (o, opts) => D.parseConfig(Object.assign({}, good, o), opts);
  let p = P({});
  t('config: una completa se acepta y se limpia', p.ok && p.value.desde === 40000000 && p.value.hasta === 60000000 && p.value.cbu === CBU_SP && p.value.alias === 'cuenta.especial' && p.value.ownDocs.join() === e30 + ',12345678');
  t('config: desde > hasta se rechaza', !P({ desde: '60000001', hasta: '60000000' }).ok);
  t('config: rango con menos de 7 u más de 8 dígitos / decimales / texto / objeto se rechaza', !P({ desde: '999999' }).ok && !P({ hasta: '100000000' }).ok && !P({ desde: '4e7' }).ok && !P({ desde: 40000000.5 }).ok && !P({ desde: { $gt: 1 } }).ok && !P({ hasta: ['60000000'] }).ok && !P({ desde: '' }).ok);
  t('config: CBU que no tiene 22 dígitos se rechaza', !P({ cbu: CBU_SP.slice(0, 21) }).ok && !P({ cbu: 'abc' }).ok && !P({ cbu: { $ne: '' } }).ok && !P({ cbu: '' }).ok);
  const badCbu = CBU_SP.slice(0, 21) + ((Number(CBU_SP[21]) + 1) % 10);
  p = P({ cbu: badCbu });
  t('config: CBU con verificadores que no cierran pide confirmación; confirmado se guarda con aviso', !p.ok && p.needsConfirm === 'checksum' && P({ cbu: badCbu, confirmChecksum: true }).ok && P({ cbu: badCbu, confirmChecksum: true }).warnings.length === 1 && !P({ cbu: badCbu, confirmChecksum: 'si' }).ok);
  t('config: verificadores del CBU (los dos bloques)', D.validateCbu(CBU_SP).checksum && D.validateCbu(CBU_ALL).checksum && !D.validateCbu(badCbu).checksum && !D.validateCbu(String((Number(CBU_SP[0]) + 1) % 10) + CBU_SP.slice(1)).checksum && D.validateCbu('123').ok === false);
  t('config: alias con formato inválido se rechaza; vacío vale', !P({ alias: 'corto' }).ok && !P({ alias: 'con espacio aca' }).ok && !P({ alias: 'x'.repeat(21) }).ok && !P({ alias: 'ñandu.cuenta' }).ok && P({ alias: '' }).ok && P({ alias: '' }).value.alias === '');
  t('config: activada sin titular o sin banco se rechaza', !P({ titular: '' }).ok && !P({ banco: '   ' }).ok && !P({ titular: { a: 1 } }).ok);
  t('config: `enabled` tiene que ser booleano', !P({ enabled: 'true' }).ok && !P({ enabled: 1 }).ok && !D.parseConfig(null).ok && !D.parseConfig([]).ok);
  t('config: el CBU especial no puede ser el de todos ni el de una cuenta con API (ni su alias)', !P({}, { taken: [CBU_SP] }).ok && !P({}, { takenAliases: ['cuenta.especial'] }).ok && P({}, { taken: [CBU_ALL], takenAliases: ['otro.alias'] }).ok);
  t('config: documentos propios inválidos se rechazan (largo raro, CUIT con verificador malo, objeto, más de 30)', !P({ ownDocs: ['123'] }).ok && !P({ ownDocs: [badDv] }).ok && !P({ ownDocs: [{ a: 1 }] }).ok && !P({ ownDocs: 'x' }).ok && !P({ ownDocs: Array.from({ length: 31 }, () => '12345678') }).ok);
  p = D.parseConfig({ enabled: false });
  t('config: apagada y vacía se puede guardar (sin rango ni CBU)', p.ok && p.value.cbu === '' && p.value.desde === null);
  t('config: textos sin < > ni caracteres de control', P({ titular: 'Juan <b>x</b>\u0007 Perez' }).value.titular === 'Juan b x /b Perez');
  const nz = (o) => D.normalizeConfig(Object.assign({ enabled: true, desde: 40000000, hasta: 60000000, cbu: CBU_SP, titular: 'T', banco: 'B' }, o));
  t('lectura: lo guardado incompleto o roto NO queda activo', nz({}).active && !nz({ enabled: false }).active && !nz({ cbu: '123' }).active && !nz({ titular: '' }).active && !nz({ banco: '' }).active && !nz({ desde: '40000000' }).active && !nz({ desde: 60000001 }).active && !nz({ hasta: 100000000 }).active && !D.normalizeConfig(null).active && !D.normalizeConfig('x').active && !D.normalizeConfig([]).active);
  t('mutación: aceptar desde > hasta → se nota', loadSvc(mut(svcSrc, `if (desde > hasta) return { ok: false, error: '"Desde" no puede ser mayor que "hasta".' };`, '')).parseConfig(Object.assign({}, good, { desde: '60000001', hasta: '60000000' })).ok === true);
  t('mutación: config incompleta activa → se nota', loadSvc(mut(svcSrc, 'out.active = out.enabled && out.complete;', 'out.active = out.enabled;')).normalizeConfig({ enabled: true }).active === true);

  // =====================================================================================================================
  // 4) JERARQUÍA: manual > banco > comprobante; no pisar
  // =====================================================================================================================
  const planBattery = (X) => [
    X.planApply({}, '12345678', 'bank').op === 'set',
    X.planApply(null, '12345678', 'comprobante').op === 'set',
    X.planApply({ dni: '12345678', dniSource: 'bank' }, '12345678', 'bank').op === 'none',
    X.planApply({ dni: '12345678', dniSource: 'bank' }, '33444555', 'bank').op === 'other',        // otro del banco (familiar): NO pisa
    X.planApply({ dni: '12345678', dniSource: 'bank' }, '33444555', 'comprobante').op === 'other', // comprobante nunca pisa al banco
    X.planApply({ dni: '12345678', dniSource: 'manual' }, '33444555', 'bank').op === 'other',      // nada pisa uno manual
    X.planApply({ dni: '12345678', dniSource: 'manual' }, '33444555', 'comprobante').op === 'other',
    X.planApply({ dni: '12345678', dniSource: 'manual' }, '12345678', 'bank').op === 'none',
    X.planApply({ dni: '12345678', dniSource: 'comprobante' }, '33444555', 'bank').op === 'replace', // el banco reemplaza al del comprobante
    X.planApply({ dni: '12345678', dniSource: 'comprobante' }, '33444555', 'bank').prev === '12345678',
    X.planApply({ dni: '12345678', dniSource: 'comprobante' }, '12345678', 'bank').op === 'upgrade',
    X.planApply({ dni: '12345678', dniSource: 'comprobante' }, '33444555', 'comprobante').op === 'other',
    X.planApply({ dni: '12345678', dniSource: 'bank' }, '12345678', 'comprobante').op === 'none',
    X.planApply({}, 'basura', 'bank').op === 'none',
    X.planApply({}, c20, 'bank').dni === '12345678',                                                  // si llegara un CUIT se guarda el DNI
    X.planApply({}, '12345678', 'inventada').op === 'none',
    X.planApply({}, 12345678, 'bank').op === 'none'
  ];
  all('jerarquía: manual > banco > comprobante, el primero queda y lo distinto se anota aparte', planBattery(D));
  const pfails = (src) => { let X; try { X = loadSvc(src); } catch (_) { return true; } return planBattery(X).some((c) => !c); };
  t('mutación: el banco pisa otro del banco → se nota', pfails(mut(svcSrc, "return rank > curRank ? { op: 'replace', dni: inc, prev: curDni } : { op: 'other', dni: inc };", "return rank >= curRank ? { op: 'replace', dni: inc, prev: curDni } : { op: 'other', dni: inc };")));
  t('mutación: comprobante con más rango que el banco → se nota', pfails(mut(svcSrc, 'comprobante: 1, bank: 2, manual: 3', 'comprobante: 3, bank: 2, manual: 1')));

  // =====================================================================================================================
  // 5) FUENTE BANCO: solo el documento del ORIGINANTE; nunca el del destinatario ni el nuestro
  // =====================================================================================================================
  const own = D.ownDocSet([e30, mkCuit('20', 30111222), '27999888']);
  const mv = (o) => Object.assign({ movementId: 'm1', direction: 'Inbound', matchStatus: 'auto_charged', chargeSource: 'auto', matchedUserId: 'u1' }, o);
  const bankBattery = (X) => {
    const O = X.ownDocSet([e30, mkCuit('20', 30111222), '27999888']);
    return [
      X.docFromMovement(mv({ fromCUIT: fmtCuit(c20), toCUIT: e30 }), 'u1', O).dni === '12345678',                // hgcash: fromCUIT
      X.docFromMovement(mv({ fromCUIT: c27 }), 'u1', O).field.includes('fromCUIT'),
      !X.docFromMovement(mv({ fromCUIT: null, toCUIT: c20 }), 'u1', O).dni,                                      // solo viene el del DESTINATARIO ⇒ nada
      !X.docFromMovement(mv({ fromCUIT: '', fromName: 'JUAN 12345678' }), 'u1', O).dni,                         // nunca del nombre / texto libre
      !X.docFromMovement(mv({ fromCUIT: c20, toCUIT: fmtCuit(c20) }), 'u1', O).dni,                              // origen == destinatario del mismo movimiento
      !X.docFromMovement(mv({ fromCUIT: '12345678', toCUIT: c20 }), 'u1', O).dni,                                // mismo DNI con otra forma
      !X.docFromMovement(mv({ fromCUIT: mkCuit('20', 30111222) }), 'u1', O).dni,                                 // documento de una cuenta NUESTRA
      !X.docFromMovement(mv({ fromCUIT: '30111222' }), 'u1', O).dni,                                             // … aunque venga como DNI
      !X.docFromMovement(mv({ fromCUIT: mkCuit('27', 27999888) }), 'u1', O).dni,                                 // nuestro cargado como DNI, llega como CUIL
      !X.docFromMovement(mv({ fromCUIT: e30 }), 'u1', O).dni,                                                    // empresa
      !X.docFromMovement(mv({ fromCUIT: badDv }), 'u1', O).dni,                                                  // verificador malo
      !X.docFromMovement(mv({ fromCUIT: c20 }), 'u2', O).dni,                                                    // vinculado a OTRO usuario
      !X.docFromMovement(mv({ fromCUIT: c20, matchedUserId: null }), 'u1', O).dni,
      !X.docFromMovement(mv({ fromCUIT: c20, matchStatus: 'pending' }), 'u1', O).dni,                            // no acreditado
      !X.docFromMovement(mv({ fromCUIT: c20, matchStatus: 'needs_review' }), 'u1', O).dni,
      !X.docFromMovement(mv({ fromCUIT: c20, matchStatus: 'shadow_matched' }), 'u1', O).dni,
      !X.docFromMovement(mv({ fromCUIT: c20, matchStatus: 'manual_charged', chargeSource: 'legacy_name' }), 'u1', O).dni, // vínculo por nombre leído por la IA: no
      !X.docFromMovement(mv({ fromCUIT: c20, matchStatus: 'manual_charged', chargeSource: 'close_link' }), 'u1', O).dni,
      !X.docFromMovement(mv({ fromCUIT: c20, chargeSource: null }), 'u1', O).dni,
      X.docFromMovement(mv({ fromCUIT: c20, matchStatus: 'manual_charged', chargeSource: 'assigned' }), 'u1', O).dni === '12345678',
      X.docFromMovement(mv({ fromCUIT: c20, matchStatus: 'manual_charged', chargeSource: 'manual_link' }), 'u1', O).dni === '12345678',
      X.docFromMovement(mv({ fromCUIT: c20, matchStatus: 'manual_charged', chargeSource: 'legacy_amount' }), 'u1', O).dni === '12345678',
      !X.docFromMovement(mv({ fromCUIT: c20, direction: 'Outbound' }), 'u1', O).dni,                             // saliente: jamás
      !X.docFromMovement(null, 'u1', O).dni && !X.docFromMovement(mv({ fromCUIT: c20 }), '', O).dni,
      !X.docFromMovement(mv({ provider: 'otro', fromCUIT: c20 }), 'u1', O).dni,
      // ---- Finpro ----
      X.docFromMovement(mv({ provider: 'finpro', fromCUIT: c27, raw: { transaction_data: { from_cuit: fmtCuit(c20), cuit: e30 } }, processedEvents: ['finpro.webhook'] }), 'u1', O).dni === '12345678', // clave inequívoca manda (no el fromCUIT guardado)
      X.docFromMovement(mv({ provider: 'finpro', raw: { transaction_data: { cbu_from_cuit: c27 } } }), 'u1', O).dni === '33444555',
      X.docFromMovement(mv({ provider: 'finpro', raw: { payer_cuit: c23 }, processedEvents: ['finpro.verify'] }), 'u1', O).dni === '28999111', // verify: notificación plana
      // clave GENÉRICA ("cuit" a secas, como en el aviso de ejemplo): no se usa el fromCUIT guardado → hay que preguntarle a Coelsa
      X.docFromMovement(mv({ provider: 'finpro', fromCUIT: c20, fromCBU: CBU_ALL, raw: { transaction_data: { titular: 'JUAN PEREZ', cuit: fmtCuit(c20) } }, processedEvents: ['finpro.webhook'] }), 'u1', O).needLookup === true,
      !X.docFromMovement(mv({ provider: 'finpro', fromCUIT: c20, raw: { transaction_data: { cuit: fmtCuit(c20) } }, processedEvents: ['finpro.webhook'] }), 'u1', O).dni, // genérica y sin CVU de origen: nada
      !X.docFromMovement(mv({ provider: 'finpro', fromCUIT: c20, raw: { transaction_data: { to_cuit: c27, cbu_to_cuit: c27, destination_cuit: c27 } }, processedEvents: ['finpro.webhook', 'finpro.verify'] }), 'u1', O).dni, // solo documento del destinatario + eventos mezclados
      // fromCUIT guardado SOLO vale si salió de la consulta a Coelsa por cbu_from (aviso del webhook sin documentos y sin otros eventos)
      X.docFromMovement(mv({ provider: 'finpro', fromCUIT: c20, fromCBU: CBU_ALL, raw: { transaction_data: { cbu_from: CBU_ALL, amount: 1 } }, processedEvents: ['finpro.webhook'] }), 'u1', O).dni === '12345678',
      X.docFromMovement(mv({ provider: 'finpro', fromCUIT: c20, fromCBU: CBU_ALL, raw: { transaction_data: { cbu_from: CBU_ALL } }, processedEvents: ['finpro.verify', 'finpro.webhook'] }), 'u1', O).needLookup === true,
      X.docFromMovement(mv({ provider: 'finpro', fromCUIT: c20, fromCBU: CBU_ALL, raw: { amount: 1 }, processedEvents: ['finpro.verify'] }), 'u1', O).needLookup === true,
      // con la respuesta de Coelsa (titular del CVU de ORIGEN)
      X.docFromMovement(mv({ provider: 'finpro', fromCBU: CBU_ALL, raw: { amount: 1 }, processedEvents: ['finpro.verify'] }), 'u1', O, c24).dni === '40111222',
      !X.docFromMovement(mv({ provider: 'finpro', fromCBU: CBU_ALL, raw: { amount: 1 }, processedEvents: ['finpro.verify'] }), 'u1', O, null).dni,
      !X.docFromMovement(mv({ provider: 'finpro', fromCBU: CBU_ALL, raw: { amount: 1 }, processedEvents: ['finpro.verify'] }), 'u1', O, e30).dni,
      !X.docFromMovement(mv({ provider: 'finpro', fromCBU: CBU_ALL, toCUIT: c24, raw: { amount: 1 } }), 'u1', O, c24).dni, // Coelsa devolvió el del destinatario
      !X.docFromMovement(mv({ provider: 'finpro', fromCBU: CBU_ALL, raw: { amount: 1 } }), 'u1', O, mkCuit('20', 30111222)).dni // … o el nuestro
    ];
  };
  all('banco: solo el documento del ORIGINANTE (hgcash fromCUIT; Finpro clave inequívoca o Coelsa por cbu_from); nunca destinatario / cuenta nuestra / vínculo dudoso', bankBattery(D));
  t('banco: `own` reconoce el documento nuestro en cualquier forma', D.isOwnDoc(fmtCuit(e30), null, own) && D.isOwnDoc('x', '30111222', own) && !D.isOwnDoc(c20, '12345678', own) && !D.isOwnDoc(c20, '12345678', new Set()));
  const bfails = (src) => { let X; try { X = loadSvc(src); } catch (_) { return true; } return bankBattery(X).some((c) => !c); };
  t('mutación: sin descartar el documento del destinatario → se nota', bfails(mut(svcSrc, "return { skip: 'el documento de origen es igual al del DESTINATARIO del mismo movimiento' };", '{}')));
  t('mutación: sin descartar documentos nuestros → se nota', bfails(mut(svcSrc, "if (isOwnDoc(r.raw, dni, own)) return { skip: 'el documento de origen es el de una cuenta NUESTRA' };", '')));
  t('mutación: aceptar la clave genérica "cuit" de Finpro → se nota', bfails(mut(svcSrc, "'payer_cuit', 'origin_cuil']);", "'payer_cuit', 'origin_cuil', 'cuit']);")));
  t('mutación: tomar el documento del destinatario (to_cuit) como origen → se nota', bfails(mut(svcSrc, "'payer_cuit', 'origin_cuil']);", "'payer_cuit', 'origin_cuil', 'to_cuit']);")));
  t('mutación: usar el fromCUIT de Finpro con eventos mezclados → se nota', bfails(mut(svcSrc, "const onlyWebhook = ev.length === 1 && ev[0] === 'finpro.webhook' &&", 'const onlyWebhook = true ||')));
  t('mutación: sin exigir el vínculo con ESTE usuario → se nota', bfails(mut(svcSrc, "if (!userId || String(m.matchedUserId || '') !== String(userId)) return { skip: 'el movimiento no está vinculado a este usuario' };", '')));
  t('mutación: sin exigir que esté acreditado → se nota', bfails(mut(svcSrc, "if (!LINK_STATES.includes(m.matchStatus)) return { skip: 'el movimiento no está acreditado' };", '')));
  t('mutación: aceptar el vínculo por nombre (legacy_name) → se nota', bfails(mut(svcSrc, "'manual_link', 'legacy_amount']);", "'manual_link', 'legacy_amount', 'legacy_name']);")));
  t('mutación: tomar salientes → se nota', bfails(mut(svcSrc, "if (m.direction !== 'Inbound') return { skip: 'no es una transferencia entrante' };", '')));

  // =====================================================================================================================
  // 6) FUENTE COMPROBANTE (IA): ordenante y destinatario por separado
  // =====================================================================================================================
  const names = ['TITULAR ESPECIAL SA', 'NUESTRA SALA SA'];
  const compBattery = (X) => {
    const O = X.ownDocSet([e30, mkCuit('20', 30111222)]);
    return [
      X.docFromComprobante({ originDoc: fmtCuit(c20), destDoc: fmtCuit(e30), originHolder: 'JUAN PEREZ', destHolder: 'NUESTRA SALA SA' }, O, names).dni === '12345678', // los dos documentos: se usa el del ordenante
      X.docFromComprobante({ originDoc: 'DNI 33.444.555', destDoc: null, originHolder: 'ANA GOMEZ', destHolder: 'NUESTRA SALA SA' }, O, names).dni === '33444555',
      !X.docFromComprobante({ originDoc: null, destDoc: fmtCuit(c20), originHolder: 'JUAN PEREZ' }, O, names).dni,          // un solo documento y es el del destinatario
      !X.docFromComprobante({ originDoc: '', destDoc: '' }, O, names).dni,                                                    // sin rótulo claro: la IA devuelve null
      !X.docFromComprobante({ originDoc: fmtCuit(c20), destDoc: c20, originHolder: 'JUAN PEREZ', destHolder: 'OTRA' }, O, names).dni, // ordenante == destinatario
      !X.docFromComprobante({ originDoc: '12345678', destDoc: fmtCuit(c20), originHolder: 'JUAN PEREZ' }, O, names).dni,     // mismo DNI, otra forma
      !X.docFromComprobante({ originDoc: fmtCuit(e30), destDoc: fmtCuit(c20), originHolder: 'JUAN PEREZ' }, O, names).dni,    // campos CRUZADOS: el "ordenante" trae el nuestro (empresa)
      !X.docFromComprobante({ originDoc: mkCuit('20', 30111222), destDoc: fmtCuit(c20), originHolder: 'JUAN PEREZ' }, O, names).dni, // cruzados: el nuestro es de persona
      !X.docFromComprobante({ originDoc: fmtCuit(c20), destDoc: null, originHolder: 'Nuestra Sala S.A.', destHolder: 'JUAN PEREZ' }, O, names).dni, // cruzados: el "ordenante" es un titular nuestro
      !X.docFromComprobante({ originDoc: fmtCuit(c20), destDoc: null, originHolder: 'titular especial sa' }, O, names).dni,
      !X.docFromComprobante({ originDoc: fmtCuit(c20), destDoc: null, originHolder: 'JUAN PEREZ', destHolder: 'Juan Pérez' }, O, names).dni, // mismos nombres en los dos lados
      !X.docFromComprobante({ originDoc: e33, destDoc: null, originHolder: 'BANCO X' }, O, names).dni,                        // CUIT del banco / entidad
      !X.docFromComprobante({ originDoc: badDv, originHolder: 'JUAN PEREZ' }, O, names).dni,
      !X.docFromComprobante({ originDoc: fmtCuit(c20) + ' ' + fmtCuit(c27), originHolder: 'JUAN PEREZ' }, O, names).dni,     // dos documentos en el campo
      !X.docFromComprobante({ originDoc: CBU_SP, originHolder: 'JUAN PEREZ' }, O, names).dni,                                 // la IA puso el CBU
      !X.docFromComprobante({ originDoc: { a: 1 }, originHolder: 'JUAN PEREZ' }, O, names).dni,
      !X.docFromComprobante(null, O, names).dni,
      X.docFromComprobante({ originDoc: fmtCuit(c20), destDoc: 'ilegible', originHolder: null, destHolder: null }, O, []).dni === '12345678'
    ];
  };
  all('comprobante: solo el documento del ORDENANTE; iguales / cruzados / nuestro / entidad / un solo documento del otro lado ⇒ nada', compBattery(D));
  const cfails = (src) => { let X; try { X = loadSvc(src); } catch (_) { return true; } return compBattery(X).some((c) => !c); };
  t('mutación: sin el chequeo ordenante == destinatario → se nota', cfails(mut(svcSrc, "return { skip: 'ordenante y destinatario salieron con el mismo documento' };", '{}')));
  t('mutación: sin el chequeo de titular nuestro (campos cruzados) → se nota', cfails(mut(svcSrc, "if (r.originHolder && names.some((n) => _sameName(r.originHolder, n))) return { skip: 'el \"ordenante\" que se leyó es un titular NUESTRO (campos cruzados)' };", '')));
  t('mutación: sin el chequeo de documento nuestro en el comprobante → se nota', cfails(mut(svcSrc, "if (isOwnDoc(o, dni, own)) return { skip: 'el documento del \"ordenante\" es el de una cuenta NUESTRA' };", '')));
  t('mutación: sin el chequeo de nombres iguales → se nota', cfails(mut(svcSrc, "if (r.originHolder && r.destHolder && _sameName(r.originHolder, r.destHolder)) return { skip: 'ordenante y destinatario salieron con el mismo nombre' };", '')));
  // destino del comprobante
  t('comprobante: destino = CBU especial (entero, recortado o alias); el de todos no', D.destIsSpecial(CBU_SP, CFG) === '…' + CBU_SP.slice(-4) && !!D.destIsSpecial('...' + CBU_SP.slice(-8), CFG) && D.destIsSpecial('Cuenta.Especial', CFG) === 'alias cuenta.especial' && D.destIsSpecial(CBU_ALL, CFG) === null && D.destIsSpecial('otro.alias', CFG) === null && D.destIsSpecial(null, CFG) === null && D.destIsSpecial(CBU_SP.slice(-5), CFG) === null && D.destIsSpecial(CBU_SP, null) === null);

  // =====================================================================================================================
  // 7) BLOQUE DE server.js con dobles
  // =====================================================================================================================
  const block = between(srv, '// ===== #242 CBU POR DNI', '// ===== fin #242 CBU POR DNI =====');
  t('server: el bloque existe y está delimitado', block.length > 5000);
  const HIDDEN = ['dni', 'dniSource', 'dniAt', 'dniRef', 'dniPrev', 'dniPrevSource', 'dniPrevAt', 'dniOther', 'dniOtherSource', 'dniOtherRef', 'dniOtherAt', 'dniOtherCount', 'dniSharedSeen', 'cbuMode', 'cbuModeBy', 'cbuModeAt'];
  function mkWorld(o) {
    const W = Object.assign({ flag: true, cfgs: {}, users: [], movs: [], notes: [], logs: [], reads: { user: 0, cfg: [] }, writes: [], lookups: [], fp: [], hg: [] }, o || {});
    // Modelo User con `select:false` de verdad: un campo oculto solo sale si la consulta lo pide con "+campo".
    const proj = (doc, sel) => { if (!doc) return doc; const out = JSON.parse(JSON.stringify(doc)); const plus = String(sel || '').split(/\s+/).filter((x) => x[0] === '+').map((x) => x.slice(1)); for (const h of HIDDEN) if (!plus.includes(h)) delete out[h]; return out; };
    const q = (exec) => { let sel = ''; const c = { select(s) { sel = s; return c; }, lean() { return c; }, sort() { return c; }, limit(n) { c._lim = n; return c; }, maxTimeMS(ms) { c._mt = ms; return c; }, then(a, b) { return Promise.resolve().then(() => exec(sel, c)).then(a, b); } }; return c; };
    const applyUpd = (doc, upd) => { for (const [k, v] of Object.entries(upd.$set || {})) doc[k] = v; for (const k of Object.keys(upd.$unset || {})) delete doc[k]; for (const [k, v] of Object.entries(upd.$inc || {})) doc[k] = (doc[k] || 0) + v; };
    const User = {
      findOne: (f) => q((sel) => { W.reads.user++; if (W.userDown) throw new Error('sin base'); return proj(W.users.find((u) => MM.matches(u, f)) || null, sel); }),
      find: (f) => q((sel) => { W.reads.user++; return W.users.filter((u) => MM.matches(u, f)).map((u) => proj(u, sel)); }),
      countDocuments: (f) => q(() => { const ff = Object.assign({}, f); const ty = ff.dni && ff.dni.$type; if (ty) delete ff.dni; return W.users.filter((u) => MM.matches(u, ff) && (!ty || typeof u.dni === 'string')).length; }),
      updateOne: async (f, upd) => { W.writes.push(['user', f, upd]); if (W.beforeUserWrite) await W.beforeUserWrite(f, upd); const u = W.users.find((x) => MM.matches(x, f)); if (!u) return { matchedCount: 0, modifiedCount: 0 }; applyUpd(u, upd); return { matchedCount: 1, modifiedCount: 1 }; }
    };
    const BankMovement = {
      findOne: (f) => q(() => W.movs.find((m) => MM.matches(m, f)) || null),
      find: (f) => q((sel, c) => W.movs.filter((m) => MM.matches(m, f)).sort((a, b) => a.createdAt - b.createdAt).slice(0, c._lim || 1e9)),
      aggregate: () => ({ option: async () => [{ _id: 'hgcash', total: 4, withDoc: 1 }] })
    };
    const Config = { updateOne: async (f, upd) => { W.writes.push(['config', f.key, upd]); const k = f.key; W.cfgs[k] = W.cfgs[k] || { items: [] }; W.cfgs[k].items.push(...upd.$push['value.items'].$each); } };
    const getConfig = async (k, d) => { W.reads.cfg.push(k); if (W.cfgDown) return d === undefined ? null : d; const kk = Object.keys(W.cfgs).find((x) => x.toLowerCase() === String(k).toLowerCase()); return kk ? W.cfgs[kk] : (d === undefined ? null : d); };
    const setConfig = async (k, v) => { W.writes.push(['setConfig', k]); if (W.saveFails) return false; W.cfgs[k] = JSON.parse(JSON.stringify(v)); return true; };
    const routes = {};
    const app = { get: (p2, ...h) => { routes['GET ' + p2] = h; }, post: (p2, ...h) => { routes['POST ' + p2] = h; } };
    const deps = {
      app, featureFlags: { isOn: async (n) => { W.flagReads = (W.flagReads || 0) + 1; return n === 'dniCbu' && W.flag === true; } }, dniCbu: W.svc || D, getConfig, setConfig, User, BankMovement, Config,
      logger: { info: (m) => W.logs.push(m), warn: (m) => W.logs.push(m), error: (m) => W.logs.push(m), debug() {} },
      _emitAdminOnlyChatNote: async (uid, un, txt) => { W.notes.push([uid, un, txt]); },
      _fpList: () => W.fp, _fpCuitOf: (a) => a.cuit || null, _fpHolderOf: (a) => a.titular || null, _fpAccountCvus: (a) => [a.fromCvu].filter(Boolean), _hgAccounts: W.hg, _digits: (s) => String(s || '').replace(/\D/g, ''),
      _fpAccountOfMovement: () => null, _fpActiveAccount: () => null, _fpEnvAccount: () => null, _fpCtx: () => undefined,
      finpro: { lookupPayerCached: async (a) => { W.lookups.push(a.cvu); return W.payer || { found: false }; } },
      authMiddleware: (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Token requerido' })),
      adminMiddleware: (req, res, next) => (['admin', 'depositor', 'withdrawer', 'comunidad'].includes(req.user.role) ? next() : res.status(403).json({ error: 'Acceso denegado. Solo administradores.' })),
      _factsCache: { at: 1, text: 'x' }
    };
    const names = Object.keys(deps);
    const X = new Function(...names, (W.src || block) + '\nreturn { _dniCbuActive, _cbuForUser, _dniCbuApply, _dniCbuLearnFromMovement, _dniCbuComprobante, _dniCbuComprobanteNotes, _dniCbuDecorateUsers, _dniCbuOwn, _dniCbuTaken };')(...names.map((n) => deps[n])); // eslint-disable-line no-new-func
    const call = async (key, req) => {
      const res = { code: 200, body: null, headers: {}, set(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
      const hs = routes[key]; if (!hs) throw new Error('ruta no registrada: ' + key);
      const r = Object.assign({ params: {}, body: {}, query: {} }, req);
      for (const h of hs) { let nexted = false; await h(r, res, () => { nexted = true; }); if (!nexted) break; }
      return res;
    };
    return { W, X, call, routes };
  }
  const NORMAL = { number: CBU_ALL, alias: 'todos.alias', bank: 'Banco de todos', titular: 'NUESTRA SALA SA' };
  const cfgSaved = () => ({ enabled: true, desde: 40000000, hasta: 60000000, cbu: CBU_SP, alias: 'cuenta.especial', titular: 'TITULAR ESPECIAL SA', banco: 'Banco X', ownDocs: [e30] });
  const base = (o) => mkWorld(Object.assign({ cfgs: { cbu: JSON.parse(JSON.stringify(NORMAL)), dniCbu: cfgSaved() }, users: [
    { id: 'u-in', username: 'enrango', role: 'user', dni: '45000000', dniSource: 'bank' },
    { id: 'u-out', username: 'extranjero', role: 'user', dni: '95123456', dniSource: 'bank' },
    { id: 'u-none', username: 'sindni', role: 'user' },
    { id: 'u-forced', username: 'forzado', role: 'user', cbuMode: 'special' },
    { id: 'u-normal', username: 'alnormal', role: 'user', dni: '45000001', dniSource: 'bank', cbuMode: 'normal' },
    { id: 'u-comp', username: 'porcomp', role: 'user', dni: '50000000', dniSource: 'comprobante' },
    { id: 'u-staff', username: 'cajero', role: 'depositor', dni: '45000002', dniSource: 'manual', cbuMode: 'special' }
  ] }, o || {}));

  // ---- 7a) LLAVE APAGADA ⇒ el CBU de todos, sin tocar usuarios ni la config nueva
  let E = base({ flag: false });
  let r = await E.X._cbuForUser('u-in');
  t('apagado: _cbuForUser devuelve EXACTAMENTE Config[cbu] (mismo objeto de getConfig), sin leer usuarios ni Config[dniCbu]', JSON.stringify(r.cbu) === JSON.stringify(NORMAL) && r.special === false && E.W.reads.user === 0 && E.W.reads.cfg.join() === 'cbu');
  E.W.cfgs = {}; r = await E.X._cbuForUser('u-in');
  t('apagado: sin Config[cbu] devuelve null (las rutas contestan lo de siempre)', r.cbu === null && r.special === false);
  E = base({ flag: false });
  t('apagado: aprender del banco / comprobante / decorar la lista no hace nada', (await E.X._dniCbuLearnFromMovement('m1', 'u-none')) === null && (await E.X._dniCbuActive()) === null && E.W.writes.length === 0 && E.W.reads.user === 0);
  const us0 = [{ id: 'u-in', role: 'user' }]; await E.X._dniCbuDecorateUsers({ user: { role: 'admin' } }, us0);
  t('apagado: la lista de usuarios sale igual', JSON.stringify(us0) === JSON.stringify([{ id: 'u-in', role: 'user' }]) && E.W.reads.user === 0);
  for (const [k, role] of [['GET /api/admin/dni-cbu/config', 'admin'], ['POST /api/admin/dni-cbu/config', 'admin'], ['GET /api/admin/dni-cbu/user/:userId', 'admin'], ['POST /api/admin/dni-cbu/user/:userId/mode', 'admin'], ['POST /api/admin/dni-cbu/user/:userId/dni', 'admin'], ['POST /api/admin/dni-cbu/backfill', 'admin']]) {
    const x = await E.call(k, { user: { role, username: 'jefe' }, params: { userId: 'u-in' }, body: { mode: 'special', dni: '12345678', enabled: true } });
    t('apagado: ' + k + ' ⇒ 404 FEATURE_OFF', x.code === 404 && x.body.code === 'FEATURE_OFF');
  }
  t('apagado: ninguna ruta escribió nada', E.W.writes.length === 0);
  t('sin sesión: 401 antes que nada', (await E.call('GET /api/admin/dni-cbu/config', {})).code === 401);

  // ---- 7b) PRENDIDO: quién ve qué
  E = base();
  const see = async (id) => (await E.X._cbuForUser(id));
  const sp = { number: CBU_SP, alias: 'cuenta.especial', bank: 'Banco X', titular: 'TITULAR ESPECIAL SA' };
  const centralBattery = async (Z) => {
    const s = async (id) => Z.X._cbuForUser(id);
    return [
      JSON.stringify((await s('u-in')).cbu) === JSON.stringify(sp) && (await s('u-in')).why === 'dni',
      JSON.stringify((await s('u-out')).cbu) === JSON.stringify(NORMAL) && (await s('u-out')).special === false,
      JSON.stringify((await s('u-none')).cbu) === JSON.stringify(NORMAL),
      (await s('u-forced')).special === true && (await s('u-forced')).why === 'manual',
      (await s('u-normal')).special === false && JSON.stringify((await s('u-normal')).cbu) === JSON.stringify(NORMAL),
      (await s('u-comp')).special === true,
      (await s('u-staff')).special === false,                     // una cuenta del staff nunca
      (await s('no-existe')).special === false,
      (await s({ $ne: null })).special === false && (await s(undefined)).special === false && (await s(123)).special === false // id no texto ⇒ el de todos
    ];
  };
  all('prendido: en rango → especial; 95M / sin DNI / forzado al de todos → normal; forzado → especial; staff e ids raros → normal', await centralBattery(E));
  E = base(); E.W.userDown = true; r = await see('u-in');
  t('prendido: si la base falla al decidir ⇒ el CBU de todos (nunca error)', r.special === false && JSON.stringify(r.cbu) === JSON.stringify(NORMAL));
  for (const brk of [{ enabled: false }, { cbu: '123' }, { titular: '' }, { banco: '' }, { desde: 60000001 }, { hasta: null }]) {
    E = base(); Object.assign(E.W.cfgs.dniCbu, brk); r = await see('u-in');
    t('prendido pero config ' + JSON.stringify(brk) + ' ⇒ todos ven el normal y no se lee el usuario', r.special === false && E.W.reads.user === 0);
  }
  E = base(); delete E.W.cfgs.dniCbu; r = await see('u-forced');
  t('prendido sin config guardada ⇒ normal', r.special === false);
  const cfailsB = async (a, b) => { const Z = base({ src: mut(block, a, b) }); try { return (await centralBattery(Z)).some((c) => !c); } catch (_) { return true; } };
  t('mutación: decidir sin pedir los campos ocultos (+dni) → se nota', await cfailsB("User.findOne({ id: userId }).select('id role +dni +dniSource +cbuMode').lean();\n    if (u && u.role === 'user') why", "User.findOne({ id: userId }).select('id role').lean();\n    if (u && u.role === 'user') why"));
  t('mutación: incluir al staff → se nota', await cfailsB("if (u && u.role === 'user') why = dniCbu.decide(u, cfg);", 'if (u) why = dniCbu.decide(u, cfg);'));
  t('mutación: aceptar un id que no es texto → se nota (consulta con objeto)', await (async () => { const Z = base({ src: mut(block, "if (!cfg || typeof userId !== 'string' || !userId) return { cbu: normal, special: false, why: null };", 'if (!cfg) return { cbu: normal, special: false, why: null };') }); const x = await Z.X._cbuForUser({ $ne: null }); return x.special === true; })());
  t('mutación: ignorar la llave → se nota', await (async () => { const Z = base({ flag: false, src: mut(block, "if (!(await featureFlags.isOn('dniCbu'))) return null;\n  const cfg = dniCbu.normalizeConfig", 'const cfg = dniCbu.normalizeConfig') }); return (await Z.X._cbuForUser('u-in')).special === true; })());

  // ---- 7c) aprender del BANCO
  const mvIn = (o) => Object.assign({ movementId: 'mv-1', direction: 'Inbound', matchStatus: 'auto_charged', chargeSource: 'auto', matchedUserId: 'u-none', fromCUIT: fmtCuit(mkCuit('20', 45111222)), toCUIT: e30, createdAt: new Date('2026-12-01T10:00:00Z') }, o);
  E = base({ movs: [mvIn()] });
  r = await E.X._dniCbuLearnFromMovement('mv-1', 'u-none');
  let u = E.W.users.find((x) => x.id === 'u-none');
  t('banco: cliente sin DNI + transferencia acreditada con CUIT en rango ⇒ se guarda el DNI (no el CUIT), fuente, fecha y rastro', r.op === 'set' && u.dni === '45111222' && u.dniSource === 'bank' && u.dniAt instanceof Date && u.dniRef === 'mov:mv-1');
  t('banco: … y pasa a ver el CBU especial, con aviso al cajero (DNI enmascarado)', (await E.X._cbuForUser('u-none')).special === true && E.W.notes.length === 1 && /CBU ESPECIAL/.test(E.W.notes[0][2]) && !E.W.notes[0][2].includes('45111222') && E.W.notes[0][2].includes('••.•••.222'));
  t('banco: el DNI nunca va en claro al log', E.W.logs.length > 0 && !E.W.logs.some((l) => /45111222/.test(l)));
  E.W.movs.push(mvIn({ movementId: 'mv-2', fromCUIT: mkCuit('27', 33444555) }));
  r = await E.X._dniCbuLearnFromMovement('mv-2', 'u-none'); u = E.W.users.find((x) => x.id === 'u-none');
  t('banco: llega OTRO documento (familiar) ⇒ NO pisa; queda anotado aparte con contador y aviso', r.op === 'other' && u.dni === '45111222' && u.dniOther === '33444555' && u.dniOtherCount === 1 && u.dniOtherRef === 'mov:mv-2' && E.W.notes.length === 2 && /DISTINTO/.test(E.W.notes[1][2]));
  await E.X._dniCbuLearnFromMovement('mv-2', 'u-none'); u = E.W.users.find((x) => x.id === 'u-none');
  t('banco: el mismo "otro" de nuevo suma al contador pero no repite el aviso', u.dniOtherCount === 2 && E.W.notes.length === 2 && u.dni === '45111222');
  E = base({ movs: [mvIn({ fromCUIT: mkCuit('20', 95123456) })] });
  await E.X._dniCbuLearnFromMovement('mv-1', 'u-none');
  t('banco: DNI fuera del rango (95M) se guarda pero sigue viendo el normal, sin aviso', E.W.users.find((x) => x.id === 'u-none').dni === '95123456' && (await E.X._cbuForUser('u-none')).special === false && E.W.notes.length === 0);
  for (const [name, m] of [['empresa', { fromCUIT: e30 }], ['verificador malo', { fromCUIT: badDv }], ['sin CUIT', { fromCUIT: null }], ['el del destinatario', { fromCUIT: c20, toCUIT: c20 }], ['documento nuestro (config)', { fromCUIT: e30 }], ['no acreditado', { matchStatus: 'pending' }], ['otro usuario', { matchedUserId: 'u-in' }], ['saliente', { direction: 'Outbound' }]]) {
    E = base({ movs: [mvIn(m)] }); await E.X._dniCbuLearnFromMovement('mv-1', 'u-none');
    t('banco: ' + name + ' ⇒ no se guarda nada', !E.W.users.find((x) => x.id === 'u-none').dni && E.W.writes.length === 0);
  }
  E = base({ movs: [mvIn({ fromCUIT: mkCuit('20', 30999888) })], fp: [{ key: 'f1', cuit: fmtCuit(mkCuit('20', 30999888)), titular: 'FINPRO NUESTRA', fromCvu: CBU_HG }] });
  await E.X._dniCbuLearnFromMovement('mv-1', 'u-none');
  t('banco: el CUIT de una cuenta Finpro NUESTRA nunca es el DNI de un cliente', !E.W.users.find((x) => x.id === 'u-none').dni);
  E = base({ movs: [mvIn({ matchedUserId: 'u-staff' })] }); E.W.users.find((x) => x.id === 'u-staff').dni = undefined; await E.X._dniCbuLearnFromMovement('mv-1', 'u-staff');
  t('banco: a una cuenta del staff no se le guarda DNI', E.W.writes.length === 0);
  // manual no se pisa; comprobante sí se reemplaza por el banco
  E = base({ movs: [mvIn({ matchedUserId: 'u-man' })] }); E.W.users.push({ id: 'u-man', username: 'amano', role: 'user', dni: '41000000', dniSource: 'manual' });
  r = await E.X._dniCbuLearnFromMovement('mv-1', 'u-man');
  t('banco: un DNI cargado a mano NO lo cambia el banco', r.op === 'other' && E.W.users.find((x) => x.id === 'u-man').dni === '41000000' && E.W.users.find((x) => x.id === 'u-man').dniSource === 'manual');
  E = base({ movs: [mvIn({ matchedUserId: 'u-comp', fromCUIT: mkP(95000111) })] });
  r = await E.X._dniCbuLearnFromMovement('mv-1', 'u-comp'); u = E.W.users.find((x) => x.id === 'u-comp');
  t('banco: reemplaza al DNI que venía del comprobante, deja el anterior como rastro y avisa que vuelve al CBU de todos', r.op === 'replace' && u.dni === '95000111' && u.dniSource === 'bank' && u.dniPrev === '50000000' && u.dniPrevSource === 'comprobante' && E.W.notes.length === 1 && /vuelve a ver el CBU de todos/.test(E.W.notes[0][2]));
  E = base({ movs: [mvIn({ matchedUserId: 'u-comp', fromCUIT: mkCuit('20', 50000000) })] });
  r = await E.X._dniCbuLearnFromMovement('mv-1', 'u-comp'); u = E.W.users.find((x) => x.id === 'u-comp');
  t('banco: confirma el mismo DNI del comprobante ⇒ solo sube la fuente', r.op === 'upgrade' && u.dni === '50000000' && u.dniSource === 'bank' && !u.dniPrev);
  // carrera: dos instancias; la segunda no pisa
  E = base({ movs: [mvIn()] });
  E.W.beforeUserWrite = async (f, upd) => { if (!E.W.raced && upd.$set && upd.$set.dni) { E.W.raced = true; const x = E.W.users.find((z) => z.id === 'u-none'); x.dni = '47000000'; x.dniSource = 'bank'; } };
  r = await E.X._dniCbuLearnFromMovement('mv-1', 'u-none');
  t('banco: escritura CONDICIONAL — si otra instancia guardó antes, no se pisa', r.op === 'raced' && E.W.users.find((x) => x.id === 'u-none').dni === '47000000');
  t('mutación: guardar sin condición → se nota', await (async () => { const Z = base({ movs: [mvIn()], src: mut(block, "if (plan.op === 'set') cond.dni = null; // null = sin DNI (campo ausente o nulo)", "if (plan.op === 'set') cond.id = u.id;") }); Z.W.beforeUserWrite = async (f, upd) => { if (!Z.W.raced && upd.$set && upd.$set.dni) { Z.W.raced = true; const x = Z.W.users.find((z) => z.id === 'u-none'); x.dni = '47000000'; x.dniSource = 'bank'; } }; await Z.X._dniCbuLearnFromMovement('mv-1', 'u-none'); return Z.W.users.find((x) => x.id === 'u-none').dni !== '47000000'; })());
  // Finpro: consulta a Coelsa por el CVU de ORIGEN
  E = base({ movs: [mvIn({ provider: 'finpro', fromCUIT: c27, fromCBU: CBU_HG, raw: { transaction_data: { cuit: fmtCuit(c27) } }, processedEvents: ['finpro.webhook'] })], payer: { found: true, nombre: 'X', cuit: mkCuit('20', 45222333) } });
  r = await E.X._dniCbuLearnFromMovement('mv-1', 'u-none');
  t('banco (Finpro): con un documento sin dueño claro en el aviso se le pregunta a Coelsa por el CVU de ORIGEN y se usa ESA respuesta', r.op === 'set' && E.W.lookups.join() === CBU_HG && E.W.users.find((x) => x.id === 'u-none').dni === '45222333');
  E = base({ movs: [mvIn({ provider: 'finpro', fromCUIT: c27, fromCBU: CBU_HG, raw: { transaction_data: { cuit: fmtCuit(c27) } }, processedEvents: ['finpro.webhook'] })], payer: { found: false } });
  await E.X._dniCbuLearnFromMovement('mv-1', 'u-none');
  t('banco (Finpro): si Coelsa no contesta, no se usa el documento dudoso del aviso', !E.W.users.find((x) => x.id === 'u-none').dni);

  // ---- 7d) chequeo cruzado: el mismo DNI en muchas cuentas
  const shared = () => { const Z = base({ movs: [mvIn({ fromCUIT: mkCuit('20', 44000111) })] }); for (let i = 0; i < D.SHARED_MAX; i++) Z.W.users.push({ id: 'sh' + i, username: 'sh' + i, role: 'user', dni: '44000111', dniSource: 'bank' }); return Z; };
  E = shared(); r = await E.X._dniCbuLearnFromMovement('mv-1', 'u-none');
  t('cruzado: DNI ya en ' + D.SHARED_MAX + ' cuentas ⇒ NO se asigna a la siguiente; alerta para el admin general + aviso en el chat', r.op === 'shared' && !E.W.users.find((x) => x.id === 'u-none').dni && E.W.cfgs.dnicbualerts.items.length === 1 && E.W.cfgs.dnicbualerts.items[0].count === D.SHARED_MAX && !JSON.stringify(E.W.cfgs.dnicbualerts).includes('44000111') && E.W.notes.length === 1);
  await E.X._dniCbuLearnFromMovement('mv-1', 'u-none');
  t('cruzado: la misma alerta no se repite', E.W.cfgs.dnicbualerts.items.length === 1 && E.W.notes.length === 1);
  t('cruzado: no frena nada (el cliente sigue viendo el CBU de todos)', (await E.X._cbuForUser('u-none')).special === false);
  E = shared(); E.W.users.pop(); r = await E.X._dniCbuLearnFromMovement('mv-1', 'u-none');
  t('cruzado: con ' + (D.SHARED_MAX - 1) + ' cuentas todavía se asigna', r.op === 'set');
  t('mutación: sin el chequeo cruzado → se nota', await (async () => { const Z = shared(); Z.W.svc = Object.assign({}, D, { SHARED_MAX: 1e9 }); const Y = mkWorld(Z.W); return (await Y.X._dniCbuLearnFromMovement('mv-1', 'u-none')).op === 'set'; })());

  // ---- 7e) COMPROBANTE: destino y DNI
  const comp = (o) => Object.assign({ id: 'cp1', userId: 'u-none', username: 'sindni', destCbu: CBU_ALL, originHolder: 'JUAN PEREZ', destHolder: 'NUESTRA SALA SA' }, o);
  const activeCfg = async (Z) => Z.X._dniCbuActive();
  E = base(); let cf = await activeCfg(E);
  r = await E.X._dniCbuComprobante(cf, comp({ destCbu: CBU_SP }), null);
  t('comprobante: destino = CBU especial ⇒ marcado (queda fuera del matcheo)', r.special === '…' + CBU_SP.slice(-4));
  r = await E.X._dniCbuComprobante(cf, comp({ destCbu: 'cuenta.especial' }), null);
  t('comprobante: destino = alias especial ⇒ marcado', r.special === 'alias cuenta.especial');
  r = await E.X._dniCbuComprobante(cf, comp({}), null);
  t('comprobante: destino = CBU de todos ⇒ sigue el circuito de siempre', r.special === null);
  r = await E.X._dniCbuComprobante(cf, comp({ destCbu: null }), null);
  t('comprobante: sin destino ⇒ circuito de siempre', r.special === null);
  E = base({ hg: [{ key: 'a1', cbu: CBU_SP, titular: 'HG' }] }); cf = await activeCfg(E);
  t('comprobante: si el CBU "especial" además es una cuenta con API, manda el banco (no se saca del matcheo)', (await E.X._dniCbuComprobante(cf, comp({ destCbu: CBU_SP }), null)).special === null);
  E = base(); cf = await activeCfg(E);
  await E.X._dniCbuComprobanteNotes(cf, comp({ destCbu: CBU_SP }), '…' + CBU_SP.slice(-4));
  t('comprobante al especial de un cliente SIN el especial asignado ⇒ aviso con advertencia', E.W.notes.length === 1 && /CUENTA ESPECIAL/.test(E.W.notes[0][2]) && /NO tiene asignado/.test(E.W.notes[0][2]) && /NO tiene carga automática/.test(E.W.notes[0][2]));
  E = base(); cf = await activeCfg(E);
  await E.X._dniCbuComprobanteNotes(cf, comp({ userId: 'u-in', username: 'enrango', destCbu: CBU_SP }), '…' + CBU_SP.slice(-4));
  t('comprobante al especial de un cliente del especial ⇒ aviso simple (sin advertencia)', E.W.notes.length === 1 && !/NO tiene asignado/.test(E.W.notes[0][2]));
  E = base(); cf = await activeCfg(E);
  await E.X._dniCbuComprobanteNotes(cf, comp({ userId: 'u-in', username: 'enrango' }), null);
  t('cliente del especial que manda un comprobante al CBU de todos ⇒ se avisa (y sigue el circuito normal)', E.W.notes.length === 1 && /OTRO destino/.test(E.W.notes[0][2]));
  E = base(); cf = await activeCfg(E);
  await E.X._dniCbuComprobanteNotes(cf, comp({}), null); await E.X._dniCbuComprobanteNotes(cf, comp({ userId: 'u-in', destCbu: null }), null);
  t('cliente normal al CBU de todos, o comprobante sin destino ⇒ sin avisos nuevos', E.W.notes.length === 0);
  // DNI por comprobante
  E = base(); cf = await activeCfg(E);
  await E.X._dniCbuComprobante(cf, comp({}), { originDoc: fmtCuit(mkCuit('27', 45333444)), destDoc: fmtCuit(e30) });
  u = E.W.users.find((x) => x.id === 'u-none');
  t('comprobante: documento del ORDENANTE ⇒ DNI con fuente "comprobante" y rastro; cuenta para el rango (decisión del dueño)', u.dni === '45333444' && u.dniSource === 'comprobante' && u.dniRef === 'comp:cp1' && (await E.X._cbuForUser('u-none')).special === true);
  for (const [name, docs, extra] of [
    ['solo el del destinatario', { originDoc: null, destDoc: fmtCuit(c20) }],
    ['los dos iguales', { originDoc: fmtCuit(c20), destDoc: c20 }],
    ['campos cruzados (el "ordenante" trae el nuestro)', { originDoc: fmtCuit(e30), destDoc: fmtCuit(c20) }],
    ['el "ordenante" es nuestro titular', { originDoc: fmtCuit(c20), destDoc: null }, { originHolder: 'Nuestra Sala SA', destHolder: 'JUAN PEREZ' }],
    ['el "ordenante" es el titular de la cuenta especial', { originDoc: fmtCuit(c20), destDoc: null }, { originHolder: 'TITULAR ESPECIAL SA', destHolder: null }],
    ['CUIT de entidad', { originDoc: e33, destDoc: null }],
    ['sin documentos', { originDoc: null, destDoc: null }]
  ]) {
    E = base(); cf = await activeCfg(E);
    await E.X._dniCbuComprobante(cf, comp(extra || {}), docs);
    t('comprobante: ' + name + ' ⇒ no se guarda DNI', !E.W.users.find((x) => x.id === 'u-none').dni && E.W.writes.length === 0);
  }
  E = base(); cf = await activeCfg(E);
  await E.X._dniCbuComprobante(cf, comp({ userId: 'u-in', username: 'enrango' }), { originDoc: fmtCuit(c27), destDoc: null });
  u = E.W.users.find((x) => x.id === 'u-in');
  t('comprobante: NO pisa un DNI que vino del banco (queda como "otro")', u.dni === '45000000' && u.dniSource === 'bank' && u.dniOther === '33444555' && u.dniOtherSource === 'comprobante');

  // ---- 7f) RUTAS: roles (lista de PERMITIDOS) y validación
  const as = (role) => ({ role, username: 'p-' + role, userId: 'id-' + role });
  E = base();
  const matrix = {};
  for (const role of ['admin', 'depositor', 'withdrawer', 'comunidad', 'publisher_admin', 'user', 'rolnuevo']) {
    matrix[role] = [
      (await E.call('GET /api/admin/dni-cbu/config', { user: as(role) })).code,
      (await E.call('GET /api/admin/dni-cbu/user/:userId', { user: as(role), params: { userId: 'u-in' } })).code,
      (await E.call('POST /api/admin/dni-cbu/user/:userId/mode', { user: as(role), params: { userId: 'u-out' }, body: { mode: 'auto' } })).code,
      (await E.call('POST /api/admin/dni-cbu/user/:userId/dni', { user: as(role), params: { userId: 'u-out' }, body: { dni: '95123456' } })).code,
      (await E.call('POST /api/admin/dni-cbu/config', { user: as(role), body: {} })).code
    ].join();
  }
  t('roles: admin general todo; cargas ve y cambia el modo; retiros solo ve; comunidad / publicista / cliente / rol nuevo, nada', matrix.admin === '200,200,200,200,400' && matrix.depositor === '403,200,200,403,403' && matrix.withdrawer === '403,200,403,403,403' && matrix.comunidad === '403,403,403,403,403' && matrix.publisher_admin === '403,403,403,403,403' && matrix.user === '403,403,403,403,403' && matrix.rolnuevo === '403,403,403,403,403');
  t('mutación: roles por "quién no puede" (dejar pasar a todos los del panel) → se nota', await (async () => { const Z = base({ src: mut(block, 'if (!req.user || !can(req.user.role)) return res.status(403).json({ error: \'Sin permiso.\' });', '') }); return (await Z.call('GET /api/admin/dni-cbu/user/:userId', { user: as('comunidad'), params: { userId: 'u-in' } })).code === 200; })());
  r = await E.call('GET /api/admin/dni-cbu/user/:userId', { user: as('depositor'), params: { userId: 'u-in' } });
  t('ficha: el cajero ve el cartel, el motivo y el DNI; puede cambiar el modo pero no el DNI', r.body.card.special === true && r.body.card.why === 'dni' && r.body.card.dni === '45000000' && r.body.card.can.mode === true && r.body.card.can.admin === false && r.headers['Cache-Control'] === 'no-store');
  t('ficha: una cuenta del staff o inexistente ⇒ 404', (await E.call('GET /api/admin/dni-cbu/user/:userId', { user: as('admin'), params: { userId: 'u-staff' } })).code === 404 && (await E.call('GET /api/admin/dni-cbu/user/:userId', { user: as('admin'), params: { userId: 'nadie' } })).code === 404);
  // modo manual en los dos sentidos
  r = await E.call('POST /api/admin/dni-cbu/user/:userId/mode', { user: as('depositor'), params: { userId: 'u-out' }, body: { mode: 'special' } });
  u = E.W.users.find((x) => x.id === 'u-out');
  t('modo: forzar ESPECIAL a uno fuera de rango ⇒ ve el especial; queda quién y cuándo + nota en el chat', r.code === 200 && r.body.card.special === true && r.body.card.why === 'manual' && u.cbuMode === 'special' && u.cbuModeBy === 'depositor:p-depositor' && u.cbuModeAt instanceof Date && (await E.X._cbuForUser('u-out')).special === true && E.W.notes.some((n) => n[0] === 'u-out' && /p-depositor cambió el CBU/.test(n[2])));
  r = await E.call('POST /api/admin/dni-cbu/user/:userId/mode', { user: as('admin'), params: { userId: 'u-in' }, body: { mode: 'normal' } });
  t('modo: forzar NORMAL a uno en rango ⇒ ve el de todos', r.code === 200 && r.body.card.special === false && (await E.X._cbuForUser('u-in')).special === false);
  r = await E.call('POST /api/admin/dni-cbu/user/:userId/mode', { user: as('admin'), params: { userId: 'u-in' }, body: { mode: 'auto' } });
  t('modo: volver a AUTOMÁTICO ⇒ decide el DNI otra vez', r.code === 200 && (await E.X._cbuForUser('u-in')).special === true);
  const nNotes = E.W.notes.length; await E.call('POST /api/admin/dni-cbu/user/:userId/mode', { user: as('admin'), params: { userId: 'u-in' }, body: { mode: 'auto' } });
  t('modo: repetir el mismo modo no escribe ni avisa de nuevo', E.W.notes.length === nNotes);
  for (const m of ['Special', '', null, undefined, { $ne: 'x' }, ['special'], 1, true]) {
    r = await E.call('POST /api/admin/dni-cbu/user/:userId/mode', { user: as('admin'), params: { userId: 'u-none' }, body: { mode: m } });
    t('modo inválido ' + JSON.stringify(m) + ' ⇒ 400', r.code === 400);
  }
  t('modo: sobre una cuenta del staff ⇒ 404 (nada escrito)', (await E.call('POST /api/admin/dni-cbu/user/:userId/mode', { user: as('admin'), params: { userId: 'u-staff' }, body: { mode: 'normal' } })).code === 404 && E.W.users.find((x) => x.id === 'u-staff').cbuMode === 'special');
  // DNI a mano
  E = base();
  r = await E.call('POST /api/admin/dni-cbu/user/:userId/dni', { user: as('admin'), params: { userId: 'u-in' }, body: { dni: fmtCuit(mkCuit('20', 95000222)) } });
  u = E.W.users.find((x) => x.id === 'u-in');
  t('DNI a mano: se guarda el DNI (aunque peguen el CUIT), fuente manual, rastro del anterior y nota enmascarada', r.code === 200 && u.dni === '95000222' && u.dniSource === 'manual' && u.dniRef === 'admin:p-admin' && u.dniPrev === '45000000' && u.dniPrevSource === 'bank' && E.W.notes.length === 1 && !E.W.notes[0][2].includes('95000222') && !E.W.logs.some((l) => /95000222|45000000/.test(l)));
  for (const d of ['123', '30-71234567-1', fmtCuit(e30), badDv, '', null, { $gt: '' }, 12345678, ['12345678']]) {
    r = await E.call('POST /api/admin/dni-cbu/user/:userId/dni', { user: as('admin'), params: { userId: 'u-none' }, body: { dni: d } });
    t('DNI a mano inválido ' + JSON.stringify(d) + ' ⇒ 400', r.code === 400 && !E.W.users.find((x) => x.id === 'u-none').dni);
  }
  r = await E.call('POST /api/admin/dni-cbu/user/:userId/dni', { user: as('admin'), params: { userId: 'u-in' }, body: { clear: true } });
  u = E.W.users.find((x) => x.id === 'u-in');
  t('DNI a mano: borrar deja al cliente sin DNI (y con el anterior como rastro)', r.code === 200 && u.dni === undefined && u.dniSource === undefined && u.dniPrev === '95000222' && r.body.card.dni === null);
  E = shared(); r = await E.call('POST /api/admin/dni-cbu/user/:userId/dni', { user: as('admin'), params: { userId: 'u-none' }, body: { dni: '44000111' } });
  const r2 = await E.call('POST /api/admin/dni-cbu/user/:userId/dni', { user: as('admin'), params: { userId: 'u-none' }, body: { dni: '44000111', confirmShared: true } });
  t('DNI a mano repetido en muchas cuentas: pide confirmación; confirmado, se guarda', r.code === 409 && r.body.needsConfirm === 'shared' && r2.code === 200 && E.W.users.find((x) => x.id === 'u-none').dni === '44000111');
  // config desde el panel
  E = base({ hg: [{ key: 'a1', cbu: CBU_HG, alias: 'hg.alias.uno' }], fp: [] });
  const body = { enabled: true, desde: '30000000', hasta: '50000000', cbu: CBU_SP, alias: 'nuevo.alias', titular: 'Otro Titular', banco: 'Banco Z', ownDocs: [] };
  r = await E.call('POST /api/admin/dni-cbu/config', { user: as('admin'), body });
  t('config: guardar escribe SOLO Config[dniCbu] (nunca Config[cbu]) con quién y cuándo', r.code === 200 && E.W.writes.filter((w) => w[0] === 'setConfig').map((w) => w[1]).join() === 'dniCbu' && E.W.cfgs.dniCbu.desde === 30000000 && E.W.cfgs.dniCbu.updatedBy === 'p-admin' && JSON.stringify(E.W.cfgs.cbu) === JSON.stringify(NORMAL) && r.body.config.active === true);
  t('config: el CBU especial no puede ser el de todos ni el de una cuenta hgcash / su alias', (await E.call('POST /api/admin/dni-cbu/config', { user: as('admin'), body: Object.assign({}, body, { cbu: CBU_ALL }) })).code === 400 && (await E.call('POST /api/admin/dni-cbu/config', { user: as('admin'), body: Object.assign({}, body, { cbu: CBU_HG }) })).code === 400 && (await E.call('POST /api/admin/dni-cbu/config', { user: as('admin'), body: Object.assign({}, body, { alias: 'hg.alias.uno' }) })).code === 400 && (await E.call('POST /api/admin/dni-cbu/config', { user: as('admin'), body: Object.assign({}, body, { alias: 'Todos.Alias' }) })).code === 400);
  E.W.saveFails = true; r = await E.call('POST /api/admin/dni-cbu/config', { user: as('admin'), body });
  t('config: si la base no guarda ⇒ 500 (no dice "guardado")', r.code === 500);
  E = base(); r = await E.call('GET /api/admin/dni-cbu/config', { user: as('admin') });
  t('config: la tarjeta trae estado, cobertura por banco, contadores y alertas', r.code === 200 && r.body.config.active === true && Array.isArray(r.body.coverage) && r.body.counts.forcedSpecial === 2 && r.body.counts.withDni === 5 && Array.isArray(r.body.alerts));
  // lista de usuarios
  E = base(); const lst = E.W.users.map((x) => ({ id: x.id, username: x.username, role: x.role }));
  await E.X._dniCbuDecorateUsers({ user: as('depositor') }, lst);
  t('lista: distintivo solo a quien ve el especial, sin mandar el DNI', lst.find((x) => x.id === 'u-in').cbuSpecial === 'dni' && lst.find((x) => x.id === 'u-forced').cbuSpecial === 'manual' && !('cbuSpecial' in lst.find((x) => x.id === 'u-out')) && !('cbuSpecial' in lst.find((x) => x.id === 'u-staff')) && !JSON.stringify(lst).includes('45000000'));
  const lst2 = E.W.users.map((x) => ({ id: x.id, role: x.role })); await E.X._dniCbuDecorateUsers({ user: as('comunidad') }, lst2); await E.X._dniCbuDecorateUsers({ user: as('publisher_admin') }, lst2);
  t('lista: comunidad y publicistas no reciben el distintivo', !JSON.stringify(lst2).includes('cbuSpecial'));
  // recorrida
  E = base({ movs: [
    mvIn({ movementId: 'b1', matchedUserId: 'u-none', createdAt: new Date('2026-11-01T10:00:00Z') }),
    mvIn({ movementId: 'b2', matchedUserId: 'u-none', fromCUIT: c27, createdAt: new Date('2026-11-02T10:00:00Z') }),
    mvIn({ movementId: 'b3', matchedUserId: 'u-out', fromCUIT: null, createdAt: new Date('2026-11-03T10:00:00Z') }),
    mvIn({ movementId: 'b4', matchedUserId: 'u-forced', provider: 'finpro', fromCUIT: c20, fromCBU: CBU_HG, raw: { transaction_data: { cuit: c20 } }, processedEvents: ['finpro.webhook'], createdAt: new Date('2026-11-04T10:00:00Z') }),
    mvIn({ movementId: 'b5', matchedUserId: 'u-none', matchStatus: 'pending', createdAt: new Date('2026-11-05T10:00:00Z') })
  ] });
  r = await E.call('POST /api/admin/dni-cbu/backfill', { user: as('admin'), body: {} });
  u = E.W.users.find((x) => x.id === 'u-none');
  t('recorrida: de la más vieja a la más nueva (queda el PRIMER DNI), sin notas en los chats, sin consultas al banco, solo acreditadas', r.code === 200 && r.body.summary.set === 1 && r.body.summary.other === 1 && u.dni === '45111222' && u.dniOther === '33444555' && E.W.notes.length === 0 && E.W.lookups.length === 0 && !E.W.users.find((x) => x.id === 'u-forced').dni && r.body.more === false);
  t('recorrida: solo el admin general', (await E.call('POST /api/admin/dni-cbu/backfill', { user: as('depositor'), body: {} })).code === 403);
  E = base(); delete E.W.cfgs.dniCbu; t('recorrida: sin config activa ⇒ 400', (await E.call('POST /api/admin/dni-cbu/backfill', { user: as('admin'), body: {} })).code === 400);

  // =====================================================================================================================
  // 8) ENGANCHES en el resto de server.js (texto)
  // =====================================================================================================================
  const cutRoute = (head) => { const i = srv.indexOf(head); if (i < 0) return ''; const j = srv.indexOf('\n});\n', i); return j > i ? srv.slice(i, j + 5) : ''; };
  const rSend = cutRoute("app.post('/api/admin/send-cbu'"), rGet = cutRoute("app.get('/api/config/cbu'"), rReq = cutRoute("app.post('/api/cbu/request'"), rWel = cutRoute("app.post('/api/messages/welcome'");
  t('enganche: el botón CBU del panel usa la función central y avisa si mandó el especial', /await _cbuForUser\(userId\)/.test(rSend) && !/getConfig\('cbu'\)/.test(rSend) && /special: true/.test(rSend));
  t('enganche: GET /api/config/cbu usa la función central con el usuario de la SESIÓN', /_cbuForUser\(req\.user\.userId\)/.test(rGet) && !/getConfig\('cbu'\)/.test(rGet) && !/req\.(body|query)/.test(rGet));
  t('enganche: POST /api/cbu/request usa la función central con el usuario de la SESIÓN', /_cbuForUser\(req\.user\.userId\)/.test(rReq) && !/getConfig\('cbu'\)/.test(rReq));
  t('enganche: la bienvenida ({cbu}) usa la función central', /_cbuForUser\(userId\)/.test(rWel) && !/getConfig\('cbu'\)/.test(rWel));
  t('enganche: las respuestas al CLIENTE no llevan la marca "special" ni el DNI', !/special|dni/i.test(rGet) && !/special|\bdni\b/i.test(rReq.replace(/_cbuForUser\([^)]*\)\)\.cbu; \/\/ #242/g, '')));
  const lectores = (srv.match(/getConfig\('cbu'[^)]*\)/g) || []).length;
  t("enganche: los getConfig('cbu') que quedan son los del panel / banco, más los 3 del bloque #242: función central, nombres propios y CBU ocupados (ninguno nuevo sin revisar)", lectores === 13);
  const fnAna = between(srv, 'async function analyzeComprobanteFromMessage(', '\n// ============================================\n// BANCO AUTOMÁTICO');
  t('enganche comprobante: a la IA se le piden los documentos SOLO con la función activa', /analyzeComprobante\(content, _dcCfg \? \{ payerDoc: true \} : undefined\)/.test(fnAna));
  t('enganche comprobante: el que va al CBU especial NACE fuera del matcheo y no llama al matcheo del banco', /bankMatchStatus: 'special_cbu', toApiBank: false/.test(fnAna) && fnAna.indexOf('if (_dcSpecial) return;') > 0 && fnAna.indexOf('if (_dcSpecial) return;') < fnAna.indexOf('hgcashMatchFromComprobante({ ...base, status })'));
  t('enganche comprobante: un comprobante REPETIDO no enseña DNI (el enganche está después del corte por duplicado)', fnAna.indexOf('_dniCbuComprobante(_dcCfg, base') > fnAna.indexOf('// No es duplicado.'));
  t('matcheo desde el banco: solo toma comprobantes none / pending (special_cbu queda afuera)', /bankMatchStatus: \{ \$in: \['none', 'pending'\] \},\n      createdAt: \{ \$gte: since \}/.test(srv) && /'special_cbu'/.test(read('src/models/Comprobante.js')));
  t('enganches del banco: los 4 puntos donde una transferencia queda acreditada a un usuario', (srv.match(/_dniCbuLearnFromMovement\((target\.movementId, userId|movement\.movementId, user\.id|_bankMovementId, user\.id|movementId, tx\.userId)\)\.catch\(\(\) => \{\}\);/g) || []).length === 4);
  // rotación / activar cuenta: nunca tocan el especial
  const fnHg = between(srv, 'async function _hgApplyActiveToConfigs(', '\n}\n'), fnFp = between(srv, 'async function _fpApplyShownToCbu(', '\n}\n'), fnRot = between(srv, 'async function _bankRotationTick(', '\n}\n');
  t('rotación / "USAR ESTA": reescriben Config[cbu] y NO conocen el CBU especial', /setConfig\('cbu'/.test(fnHg) && /setConfig\('cbu'/.test(fnFp) && fnRot.length > 200 && ![fnHg, fnFp, fnRot].some((f) => /dniCbu|DNI_CBU/.test(f)));
  t('el bloque #242 nunca escribe Config[cbu] ni las cuentas / la rotación de los bancos', !/setConfig\(\s*'(cbu|hgcash|hgcashAccounts|finproAccounts|bankRotation|bankShown|bankProvider)'/.test(block) && (block.match(/setConfig\(/g) || []).length === 1);
  const rotFns = srv.match(/function _rot(Slots|Probe|SlotBlocked)[\s\S]{0,1500}/g) || [];
  t('el CBU especial no entra en la rotación ni figura como cuenta de un banco', rotFns.length >= 1 && !rotFns.some((f) => /dniCbu/.test(f)) && !/dniCbu/.test(between(srv, 'function _comprobanteToOurBank(', '\n}\n')) && !/dniCbu/.test(between(srv, 'async function getHgcashConfig(', '\n}\n')));
  // privacidad
  t('privacidad: en el bloque ningún log ni nota lleva el DNI en claro (siempre maskDni)', !/\$\{\s*(u\.|plan\.|r\.)?dni\s*\}/.test(block) && !/\$\{\s*u\.dni(Other|Prev)\s*\}/.test(block));
  const um = read('src/models/User.js');
  const umBlock = between(um, '// ── #242 CBU POR DNI', '// Bono one-time por instalar la app');
  t('privacidad: los 16 campos nuevos de User son select:false y SIN valor por defecto', HIDDEN.every((f) => new RegExp('\\n  ' + f + ': \\{ type: (String|Date|Number), select: false \\}').test(umBlock)) && !/default/.test(umBlock.replace(/\/\/[^\n]*/g, '')));
  t('privacidad: ninguna ruta de cliente recibe DNI ni modo (solo las /api/admin/dni-cbu/* los escriben)', (srv.match(/cbuMode: mode|\{ dni, dniSource: 'manual'/g) || []).length === 2 && !/req\.body\.(dni|cbuMode)/.test(srv.replace(block, '')));
  t('publicistas: las rutas nuevas NO están en su lista de permitidas', !/dni-cbu/.test(between(srv, 'const PUBLISHER_ADMIN_ALLOWED_PATHS = [', '];')));
  t('TDZ: las rutas nuevas están después de authMiddleware', srv.indexOf('// ===== #242 CBU POR DNI') > srv.indexOf('const authMiddleware = async'));

  // =====================================================================================================================
  // 9) Pedido a la IA de comprobantes: sin la función es el de siempre
  // =====================================================================================================================
  {
    const aiPath = path.join(root, 'src', 'services', 'comprobanteAiService.js');
    const posts = [];
    const fakeAxios = { post: async (url, b) => { posts.push(b); return { data: { stop_reason: 'end_turn', model: 'm', content: [{ type: 'text', text: JSON.stringify(Object.assign({ es_comprobante: true, confianza: 0.9, numero_operacion: '123456', numero_operacion_etiqueta: 'Nro', codigo_coelsa: null, monto: 1000, titular_origen: 'JUAN PEREZ', cbu_origen: null, titular_destino: 'NUESTRA SALA SA', cbu_destino: CBU_SP, banco: 'X', fecha: '01/12/2026', hora: null }, b.output_config.format.schema.properties.documento_origen ? { documento_origen: fmtCuit(c20), documento_destino: fmtCuit(e30) } : {})) }] } }; } };
    const m = { exports: {} };
    new Function('module', 'exports', 'require', read('src/services/comprobanteAiService.js'))(m, m.exports, (id) => (id === 'axios' ? fakeAxios : (id.endsWith('logger') ? { info() {}, warn() {}, error() {}, debug() {} } : require(id.startsWith('.') ? path.join(path.dirname(aiPath), id) : id)))); // eslint-disable-line no-new-func
    const AI = m.exports;
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key';
    const img = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const a = await AI.analyzeComprobante(img), b0 = await AI.analyzeComprobante(img, undefined), c = await AI.analyzeComprobante(img, { payerDoc: true }), d = await AI.analyzeComprobante(img, { payerDoc: 'true' });
    t('IA: sin pedirlo, el pedido no menciona documentos (texto y esquema de siempre) y la respuesta no trae `payerDocs`', a.ok && posts.length === 4 && !JSON.stringify(posts[0]).includes('documento_') && JSON.stringify(posts[0]) === JSON.stringify(posts[1]) && JSON.stringify(posts[0]) === JSON.stringify(posts[3]) && !('payerDocs' in a) && !('payerDocs' in d) && posts[0].messages[0].content[1].text === AI._docsRequest.USER_TEXT && posts[0].output_config.format.schema === AI._docsRequest.OUTPUT_SCHEMA);
    t('IA: con la función activa pide por separado documento_origen y documento_destino (obligatorios, pueden ser null)', c.ok && /documento_origen/.test(posts[2].messages[0].content[1].text) && /documento_destino/.test(posts[2].messages[0].content[1].text) && posts[2].output_config.format.schema.required.includes('documento_origen') && posts[2].output_config.format.schema.required.includes('documento_destino') && c.payerDocs.originDoc === fmtCuit(c20) && c.payerDocs.destDoc === fmtCuit(e30));
    t('IA: lo demás del pedido no cambia (mismo system, mismo modelo, mismo texto base al principio)', JSON.stringify(posts[2].system) === JSON.stringify(posts[0].system) && posts[2].model === posts[0].model && posts[2].messages[0].content[1].text.startsWith(posts[0].messages[0].content[1].text) && posts[2].max_tokens === posts[0].max_tokens);
    t('IA: lo que decide hoy (monto, destino, N° de operación) sale igual con y sin documentos', ['amount', 'destCbu', 'destHolder', 'originHolder', 'operationNumber', 'isComprobante', 'confidence', 'paymentDate'].every((k) => JSON.stringify(a[k]) === JSON.stringify(c[k])));
    t('IA: los documentos NO quedan en el texto que se guarda con el comprobante', !/documento_|20-?12345678/.test(c.rawText) && /numero_operacion/.test(c.rawText));
  }

  // =====================================================================================================================
  // 10) Llave, panel y versiones
  // =====================================================================================================================
  const ff = read('src/services/featureFlags.js');
  t('llave `dniCbu`: existe, APAGADA de fábrica y con texto', /\n  dniCbu: false/.test(ff) && /\n  dniCbu: '/.test(ff));
  const adm = read('public/adminprivado2026/admin.js'), html = read('public/adminprivado2026/index.html');
  const admBlock = between(adm, '// ====== #242 CBU por DNI', '// ====== fin #242 CBU por DNI ======');
  t('panel: bloque delimitado; con la llave apagada el cartel no pide nada', admBlock.length > 3000 && /if \(!_dniCbuUi\(\) \|\| !_dniCbuCanView\(\)\) return;/.test(admBlock) && /if \(!form \|\| !_dniCbuUi\(\) \|\| !\(currentAdmin && currentAdmin\.role === 'admin'\)\) \{ hide\(\); return; \}/.test(admBlock));
  t('panel: nada del cliente dentro de un onclick (botones por data-*) y todo dato pintado con escapeHtml', !/onclick=/.test(admBlock) && /data-dc-user="\$\{uid\}"/.test(admBlock) && /const uid = escapeHtml\(c\.userId\)/.test(admBlock) && !/\$\{c\.(dni|modeBy|username)\}/.test(admBlock) && !/\$\{a\.(username|dniMasked)\}/.test(admBlock));
  t('panel: el cartel dice CBU ESPECIAL y por qué; la tarjeta y el cartel nacen ocultos', /🏦 CBU ESPECIAL/.test(admBlock) && /asignado A MANO/.test(admBlock) && /su DNI entra en el rango/.test(admBlock) && /id="dniCbuForm" style="display:none;"/.test(html) && /id="dniCbuHeader"/.test(html) && /id="chatDniCbuBanner" style="display:none;"/.test(html));
  t('panel: enganches (cartel al abrir el chat, se limpia al cambiar, distintivo en Usuarios, tarjeta con la llave)', /renderDniCbuBanner\(userId\);/.test(adm) && /getElementById\('chatDniCbuBanner'\); if \(_db\)/.test(adm) && /\$\{platformBadgeHtml\(user\)\}\$\{dniCbuBadgeHtml\(user\)\}/.test(adm) && /applyFeatureNav\(f\);\n        loadDniCbuCard\(\);/.test(adm));
  t('panel: funciones del HTML exportadas a window', ['saveDniCbuCard', 'dniCbuBackfill'].every((f) => new RegExp('onclick="' + f + '\\(\\)"').test(html) && new RegExp('window\\.' + f + ' = ' + f).test(adm)));
  {
    // el bloque del panel EJECUTADO con un DOM mínimo
    const esc = (x) => String(x || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const mkPanel = (features, role) => {
      const st = { fetches: [], banner: { style: { display: 'x' }, innerHTML: 'x', querySelector: () => null, contains: () => false } };
      const doc = { addEventListener() {}, getElementById: (id) => (id === 'chatDniCbuBanner' ? st.banner : null) };
      const card = { userId: 'u"><img src=x onerror=alert(1)>', username: 'x', active: true, special: true, why: 'dni', mode: 'special', modeBy: 'depositor:<script>alert(2)</script>', modeAt: null, dni: '45111222', dniSource: 'bank', dniAt: null, inRange: true, prev: { dni: '41000000', source: 'comprobante' }, other: { dni: '33444555', source: '<b>x</b>', count: 2 }, range: { desde: 40000000, hasta: 60000000 }, specialLast4: '20"19', can: { mode: true, admin: true } };
      const X = new Function('document', 'window', 'escapeHtml', 'authFetch', 'showToast', 'currentAdmin', 'activeConversationId', '_featuresCache', 'confirm', 'prompt', admBlock + '\nreturn { _dniCbuBannerHtml, dniCbuBadgeHtml, _dniFmt, renderDniCbuBanner, loadDniCbuCard };')(doc, {}, esc, async (u) => { st.fetches.push(u); return { ok: true, json: async () => ({ card }) }; }, () => {}, { role }, 'u1', features, () => true, () => null); // eslint-disable-line no-new-func
      return { X, st, card };
    };
    let Pn = mkPanel({ dniCbu: false }, 'admin'); await Pn.X.renderDniCbuBanner('u1'); await Pn.X.loadDniCbuCard();
    t('panel (ejecutado): con la llave apagada el cartel y la tarjeta no piden nada y el cartel queda oculto', Pn.st.fetches.length === 0 && Pn.st.banner.style.display === 'none' && Pn.st.banner.innerHTML === '');
    Pn = mkPanel({ dniCbu: true }, 'comunidad'); await Pn.X.renderDniCbuBanner('u1');
    t('panel (ejecutado): un rol que no lo ve (comunidad) no pide nada', Pn.st.fetches.length === 0);
    Pn = mkPanel({ dniCbu: true }, 'depositor'); await Pn.X.renderDniCbuBanner('u1');
    const htmlB = Pn.st.banner.innerHTML;
    t('panel (ejecutado): el cajero ve el cartel con el motivo, el DNI con puntos, el "otro documento" y los 3 botones de modo', Pn.st.fetches.join() === '/api/admin/dni-cbu/user/u1' && Pn.st.banner.style.display === 'block' && /🏦 CBU ESPECIAL<\/strong> — su DNI entra en el rango/.test(htmlB) && /45\.111\.222/.test(htmlB) && /33\.444\.555/.test(htmlB) && (htmlB.match(/data-dc-mode="/g) || []).length === 3 && /Borrar DNI/.test(htmlB));
    t('panel (ejecutado): nada de lo que viene del server se pinta sin escapar', !/<img|<script|<b>x/.test(htmlB) && /data-dc-user="u&quot;&gt;&lt;img/.test(htmlB));
    t('panel (ejecutado): distintivo de la lista solo con `cbuSpecial` válido', /CBU ESPECIAL/.test(Pn.X.dniCbuBadgeHtml({ cbuSpecial: 'dni' })) && /Asignado a mano/.test(Pn.X.dniCbuBadgeHtml({ cbuSpecial: 'manual' })) && Pn.X.dniCbuBadgeHtml({ cbuSpecial: '<x>' }) === '' && Pn.X.dniCbuBadgeHtml({}) === '' && Pn.X.dniCbuBadgeHtml(null) === '' && Pn.X._dniFmt('9500000') === '9.500.000');
  }
  t('panel: versión del SW del panel v108', /CACHE_VERSION = 'v108'/.test(read('public/admin-sw.js')));
  t('PWA: no se tocó (sigue en v86 y no conoce el DNI ni el modo)', /CACHE_VERSION = 'v86'/.test(read('public/firebase-messaging-sw.js')) && !/dniCbu|cbuMode|cbuSpecial/.test(read('public/js/ui.js') + read('public/js/app.js') + read('public/index.html')));
  const dupS = (txt) => { const m = txt.match(/^(async )?function [A-Za-z0-9_$]+/gm) || []; const n = m.map((x) => x.split(' ').pop()); return n.filter((x, i) => n.indexOf(x) !== i); };
  t('sin funciones duplicadas en server.js ni en admin.js', dupS(srv).length === 0 && dupS(adm).length === 0);

  console.log(`\n${ok} OK · ${bad} fallas`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('ERROR del test:', e); process.exit(1); });
