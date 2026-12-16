/**
 * #248 (réplica #279c de BUFFALOGIROX) — alta pública ⇒ nunca vincular un jugador que ya existe en la plataforma.
 * Vincular sin probar la clave del jugador = quedarse con su cuenta y su saldo (cualquiera con un SMS propio).
 * Chequeos de texto sobre server.js (sin DB ni red).
 * Uso: node scripts/test-signup-no-link.js
 */
const fs = require('fs'), path = require('path');
const srv = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };
const cutRoute = (head) => { const i = srv.indexOf(head); if (i < 0) return ''; const j = srv.indexOf('\n});\n', i); return j > i ? srv.slice(i, j + 5) : ''; };

// Rutas PÚBLICAS de alta (sin authMiddleware) que llaman a la plataforma.
const PUBLIC = ["app.post('/api/auth/register',", "app.post('/api/auth/register-quick',"];
for (const head of PUBLIC) {
  const r = cutRoute(head);
  t(head + ' existe', r.length > 0);
  t(head + ' es pública (sin authMiddleware)', !/authMiddleware/.test(r.split('\n')[0]));
  const iRej = r.search(/if \(jgResult\.alreadyExists\) \{?\s*(logger\.warn\([^\n]*\);\s*)?return res\.status\(400\)/);
  const iUser = r.indexOf('User.create(');
  const iChat = r.indexOf('ChatStatus.create(');
  const iRef = r.indexOf('ReferralEvent.create(');
  t(head + ': rechaza alreadyExists con 400', iRej > 0);
  t(head + ': el rechazo va ANTES de User.create', iUser < 0 || iRej < iUser);
  t(head + ': el rechazo va ANTES de ChatStatus.create', iChat < 0 || iRej < iChat);
  t(head + ': el rechazo va ANTES de ReferralEvent', iRef < 0 || iRej < iRef);
  t(head + ': el primer corte de error NO deja pasar success:false sin alreadyExists', /if \(!jgResult\.success && !jgResult\.alreadyExists\)/.test(r));
  t(head + ': lleva la marca #248', r.includes('#248 (réplica #279c de BUFFALOGIROX)'));
}

// jugaygana.io: el resultado de createPlatformUser conserva alreadyExists (así cae en el mismo rechazo).
const reg = cutRoute("app.post('/api/auth/register',");
t('register: el alta en jugaygana.io mapea pr.alreadyExists a jgResult.alreadyExists', /alreadyExists: !!pr\.alreadyExists/.test(reg));
t('register: el alta en jugaygana.io no da success con un jugador existente', /pr\.success\s*\?\s*\{ success: true/.test(reg));

// No existe otra alta pública (landing) que vincule.
t('no hay /api/landing/signup que vincule (si se agrega, sumarla a este test)', !srv.includes("app.post('/api/landing/signup'") || /landing\/signup[\s\S]{0,6000}alreadyExists\) \{\s*[^\n]*\s*return res\.status\(409\)/.test(srv));

// El login SÍ vincula, pero solo después de validar la clave contra la plataforma.
const login = cutRoute("app.post('/api/auth/login',");
const iVal = login.indexOf('jugayganaService.loginAsUser(username, password)');
const iFail = login.indexOf("if (!jgLogin.success)");
const iCreate = login.indexOf('User.create(');
t('login: valida la clave en JUGAYGANA', iVal > 0 && iFail > iVal);
t('login: importa (linked) recién después de validar', iCreate > iFail && /jugayganaSyncStatus: 'linked'/.test(login.slice(iCreate)));

console.log(`test-signup-no-link: ${ok} ok, ${bad} mal`);
process.exit(bad ? 1 : 0);
