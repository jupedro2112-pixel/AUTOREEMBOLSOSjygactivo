// #256: aviso de "la app no puede entrar a la JUGAYGANA vieja" + el saldo ya no confunde "no respondió" con "no existe".
const fs = require('fs'); const path = require('path'); const Module = require('module');
let ok = 0, bad = 0; const t = (n, c, x) => { if (c) { ok++; console.log('  ✓ ' + n); } else { bad++; console.log('  ✗ ' + n, x === undefined ? '' : JSON.stringify(x)); } };
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('function _oldPlatformDownMsg'); const b = src.indexOf('setInterval(async () => {', a);
const { msg, due } = new Function(src.slice(a, b) + '\nreturn { msg: _oldPlatformDownMsg, due: _oldPlatformDownDue };')();
const now = Date.now(), M = 60000;
t('3 fallas seguidas y 10 min sin entrar ⇒ avisa', due({ streak: 3, failAt: now - M, okAt: now - 11 * M }, now, 0) === true);
t('nunca pudo entrar desde el arranque ⇒ avisa', due({ streak: 5, failAt: now - M, okAt: 0 }, now, 0) === true);
t('2 fallas ⇒ todavía no', due({ streak: 2, failAt: now - M, okAt: 0 }, now, 0) === false);
t('entró bien hace 5 min ⇒ no', due({ streak: 3, failAt: now - M, okAt: now - 5 * M }, now, 0) === false);
t('la última falla es vieja (ya no se intenta) ⇒ no', due({ streak: 9, failAt: now - 30 * M, okAt: 0 }, now, 0) === false);
t('ya avisó hace 20 min ⇒ no repite', due({ streak: 9, failAt: now - M, okAt: 0 }, now, now - 20 * M) === false);
t('pasada 1 h vuelve a avisar', due({ streak: 9, failAt: now - M, okAt: 0 }, now, now - 61 * M) === true);
let m = msg({ status: 402, detail: 'Bandwidth limit reached. Please upgrade to continue using the proxy.', okAt: now - 90 * M });
t('proxy sin datos ⇒ lo dice en claro', /PROXY/.test(m) && /HTTP 402/.test(m) && /hace 90 min/.test(m) && /cargas y retiros/.test(m), m);
m = msg({ status: 200, detail: 'invalid credentials', okAt: 0 });
t('otra causa ⇒ texto general con la respuesta', !/PROXY/.test(m) && /invalid credentials/.test(m) && /nunca/.test(m), m);
// saldo: tri-estado
const st = { lk: null };
const fake = { lookupUserOrError: async () => st.lk, errToString: (e) => String(e), getUserInfoByName: async () => null, ensureSession: async () => true };
const origLoad = Module._load;
Module._load = function (req, parent, isMain) { if (/(^|\/)jugaygana(\.js)?$/.test(req) && parent && /jugaygana-movements/.test(parent.filename || '')) return fake; try { return origLoad.apply(this, arguments); } catch (e) { if (e.code === 'MODULE_NOT_FOUND') return new Proxy(function () {}, { get: () => () => ({}) }); throw e; } };
const mov = require('../jugaygana-movements.js'); Module._load = origLoad;
(async () => {
  st.lk = { status: 'error', error: 'No hay sesión válida' }; let r = await mov.getUserBalance('ana');
  t('JUGAYGANA no respondió ⇒ NO dice "Usuario no encontrado"', !r.success && r.transient === true && /No hay sesión válida/.test(r.error) && !/no encontrado/i.test(r.error), r);
  st.lk = { status: 'not_found' }; r = await mov.getUserBalance('ana');
  t('de verdad no existe ⇒ "Usuario no encontrado"', !r.success && r.error === 'Usuario no encontrado' && !r.transient, r);
  st.lk = { status: 'found', user: { id: 7, username: 'ana', balance: 150 } }; r = await mov.getUserBalance('ana');
  t('existe ⇒ saldo', r.success && r.balance === 150 && r.userId === 7, r);
  console.log(`${ok} OK · ${bad} fallas`); process.exit(bad ? 1 : 0);
})();
