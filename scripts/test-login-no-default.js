// Login: nadie entra a la cuenta de un jugador de la JUGAYGANA vieja con la clave fija "asd123".
// - Importar desde JUGAYGANA exige que JUGAYGANA confirme la clave (y se guarda la REAL).
// - Cuentas importadas antes con "asd123": entrar con "asd123" exige la confirmación de JUGAYGANA.
// Uso: node scripts/test-login-no-default.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const svc = fs.readFileSync(path.join(root, 'src/services/jugayganaService.js'), 'utf8');
let ok = 0, fail = 0;
const t = (n, f) => { try { f(); ok++; console.log('✓ ' + n); } catch (e) { fail++; console.log('✗ ' + n + ' — ' + e.message); } };
const i0 = src.indexOf("app.post('/api/auth/login'");
const login = src.slice(i0, i0 + 30000);
t('login encontrado', () => assert.ok(i0 > 0));
t('importación: sin contraseña no importa', () => assert.ok(/if \(!user && username\) \{[\s\S]{0,400}if \(!password\) \{\s*return res\.status\(401\)/.test(login)));
t('importación: valida con JUGAYGANA ANTES de User.create y guarda la clave real', () => {
  const a = login.indexOf('const jgLogin = await jugayganaService.loginAsUser(username, password);');
  const b = login.indexOf('user = await User.create(');
  assert.ok(a > 0 && b > a, 'orden');
  assert.ok(/user = await User\.create\(\{[\s\S]{0,200}password: password,/.test(login));
  assert.ok(!/password: 'asd123'/.test(login), 'no queda la clave fija en el login');
});
t('importación: plataforma caída ⇒ 503 (no "credenciales inválidas")', () => assert.ok(/if \(jgLogin\.transient\) \{[\s\S]{0,800}status\(503\)/.test(login)));
t('sin el atajo viejo que aceptaba "asd123"', () => assert.ok(!/bcrypt\.compare\('asd123'/.test(login)));
t('cuentas importadas con "asd123": confirmar con JUGAYGANA antes del OK', () => {
  const a = login.indexOf("if (isValidPassword && password === 'asd123' && userObj.source === 'jugaygana' && !userObj.passwordChangedAt");
  const b = login.indexOf("logger.info(`Login successful for ${loginIdentifier}`);");
  assert.ok(a > 0 && b > a);
  assert.ok(/_jgChk = await jugayganaService\.loginAsUser\(userObj\.username, password\)/.test(login));
});
t('jugayganaService.loginAsUser marca transient en HTML / error de red', () => {
  assert.ok(/isHtmlBlocked\(data\)\) return \{ success: false, error: 'IP bloqueada', transient: true \}/.test(svc));
  assert.ok(/return \{ success: false, error: error\.message, transient: true \}/.test(svc));
});
t('cuentas importadas con "asd123" y ya mudadas: no entran con "asd123" (RESET_REQUIRED)', () => assert.ok(/if \(userObj\.platform === 'partner' \|\| userObj\.platformMigrating === true\) \{[\s\S]{0,400}code: 'RESET_REQUIRED'/.test(login)));
console.log(`${ok} OK · ${fail} fallas`); process.exit(fail ? 1 : 0);
