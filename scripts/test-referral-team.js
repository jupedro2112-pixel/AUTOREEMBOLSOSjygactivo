// #257: un referido de alguien de un EQUIPO se crea bajo ese equipo (prefijo del equipo adelante del usuario).
const fs = require('fs'); const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
let ok = 0, bad = 0; const t = (n, c, x) => { if (c) { ok++; console.log('  ✓ ' + n); } else { bad++; console.log('  ✗ ' + n, x === undefined ? '' : JSON.stringify(x)); } };
const a = src.indexOf('// ===== #257 REFERIDO DE UN EQUIPO ====='); const b = src.indexOf('// ===== fin #257 REFERIDO DE UN EQUIPO =====');
const teams = [{ id: 't-tri', name: 'TRIBET', prefixes: ['tri'], key: 'k1' }, { id: 't-vip', name: 'VIP', prefixes: ['vip', 'vp_'], key: 'k2' }, { id: 't-vipc', name: 'VIPCARGAS', prefixes: ['vipcargas'], key: 'k3' }, { id: 't-sin', name: 'SINKEY', prefixes: ['sin'], key: null }];
const plat = { DEFAULT_TEAM: 'default', getTeam: (id) => teams.find((x) => x.id === id) || null,
  teamForUsername: (u) => { const l = String(u || '').toLowerCase(); let best = null, n = 0; for (const x of teams) for (const p of x.prefixes) if (p.length > n && l.startsWith(p)) { best = x.id; n = p.length; } return best || 'default'; },
  teamOfUserDoc: (u) => (u && u.partnerTeam) || plat.teamForUsername(u && u.username) };
const st = { on: true, users: { TRI1: { username: 'TriLautaro434', role: 'user' }, VIP1: { username: 'VIPgriss', role: 'user' }, GEN1: { username: 'pepe123', role: 'user' }, BLO1: { username: 'TriMalo', role: 'user', isActive: false }, SIN1: { username: 'sinluz', role: 'user' }, FIJ1: { username: 'juancito', role: 'user', partnerTeam: 't-vip' }, ADM1: { username: 'TriAdmin', role: 'admin' } } };
const User = { findOne: (q) => ({ select: () => ({ lean: async () => { if (st.dbFail) throw new Error('db'); return st.users[q.referralCode] || null; } }) }) };
const { F, N } = new Function('plat', 'User', '_newUsersOnPartner', src.slice(a, b) + '\nreturn { F: _referralTeamFor, N: _referralTeamUsername };')(plat, User, async () => st.on);
(async () => {
  let rt = await F('tri1');
  t('referidor de TRIBET ⇒ equipo TRIBET, con el prefijo como lo escribe él', rt && rt.id === 't-tri' && rt.prefix === 'Tri', rt);
  t('pepe123 referido por TRIBET ⇒ Tripepe123', N('pepe123', rt) === 'Tripepe123');
  t('ya empieza con el prefijo ⇒ queda igual', N('trijuan', rt) === 'trijuan' && N('TRIJUAN9', rt) === 'TRIJUAN9');
  t('nombre largo ⇒ recortado a 18', N('abcdefghijklmnopqrstu', rt) === 'Triabcdefghijklmno' && N('abcdefghijklmnopqrstu', rt).length === 18);
  t('el resultado cae en el equipo del referidor', plat.teamForUsername(N('pepe123', rt)) === 't-tri');
  rt = await F('VIP1');
  t('referidor de VIP ⇒ VIPpepe', rt && N('pepe', rt) === 'VIPpepe', rt);
  t('si con su prefijo caería en OTRO equipo (vip+cargas… = VIPCARGAS) ⇒ usa otro prefijo del mismo equipo', N('cargasjuan', rt) === 'vp_cargasjuan' && plat.teamForUsername('vp_cargasjuan') === 't-vip');
  t('un empleado (no cliente) con código no asigna equipo', (await F('ADM1')) === null);
  rt = await F('FIJ1');
  t('referidor con equipo fijo y nombre sin prefijo ⇒ primer prefijo del equipo', rt && rt.id === 't-vip' && N('lola', rt) === 'viplola', rt);
  t('referidor del General ⇒ nada', (await F('GEN1')) === null);
  t('referidor bloqueado ⇒ nada', (await F('BLO1')) === null);
  t('equipo sin key ⇒ nada', (await F('SIN1')) === null);
  t('código inexistente o vacío ⇒ nada', (await F('NOPE')) === null && (await F('')) === null && (await F(null)) === null);
  st.on = false; t('tilde "nuevos en jugaygana.io" apagada ⇒ nada (alta de siempre)', (await F('TRI1')) === null); st.on = true;
  st.dbFail = true; let threw = false; try { await F('TRI1'); } catch (_) { threw = true; } st.dbFail = false;
  t('si la base falla, tira (el registro corta, no cae al equipo equivocado)', threw);
  t('sin equipo ⇒ el usuario no cambia', N(' pepe ', null) === 'pepe');
  // cableado
  const reg = src.slice(src.indexOf("app.post('/api/auth/register',"), src.indexOf("app.post('/api/auth/register-quick'"));
  const i1 = reg.indexOf('_referralTeamFor(referralCode)'), i2 = reg.indexOf('verifyOTP('), i3 = reg.indexOf('findUserByUsernameCI(username)'), i4 = reg.indexOf('girox.createPlatformUser({ username, password })');
  t('registro: el equipo se resuelve antes del SMS, del "ya existe" y de crear en la plataforma', i1 > 0 && i1 < i2 && i2 < i3 && i3 < i4, { i1, i2, i3, i4 });
  t('registro: una falla al resolver corta con 503', /catch \(e\) \{ return res\.status\(503\)/.test(reg.slice(i1 - 200, i1 + 400)));
  t('registro: con equipo resuelto nunca crea en la vieja', /if \(_refTeam && !_regOnPartner\) return res\.status\(503\)/.test(reg));
  t('no se le dice a nadie el nombre interno del equipo', !/teamName: _refTeam/.test(reg) && !/team: _rt\.name/.test(src));
  t('registro: avisa a la app que el usuario quedó distinto', /usernameAssigned: newUser\.username !== String\(_typedUsername\)\.trim\(\)/.test(reg));
  const otp = src.slice(src.indexOf("app.post('/api/auth/send-register-otp'"), src.indexOf("send-register-otp: ${error.message}"));
  t('SMS: revisa el usuario final antes de mandar el código', otp.indexOf('_referralTeamUsername(_uFinal, _rtO)') > 0 && otp.indexOf('_referralTeamUsername(_uFinal, _rtO)') < otp.indexOf('generateAndSendOTP('));
  const front = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'auth.js'), 'utf8');
  t('SMS: devuelve el usuario final y la app lo muestra en el paso del código', /finalUsername: _otpFinalUser/.test(src) && /Tu usuario va a ser: \$\{data\.finalUsername\}/.test(front));
  t('app: manda el código al revisar el usuario y muestra cómo queda', /check-username\?username=\$\{encodeURIComponent\(username\)\}\$\{refQ\}/.test(front) && /tu usuario va a quedar/.test(front) && /usernameAssigned/.test(front));
  console.log(`${ok} OK · ${bad} fallas`); process.exit(bad ? 1 : 0);
})();
