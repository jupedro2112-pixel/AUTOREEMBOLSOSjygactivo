/**
 * #228 (réplica #119 de VIPCARGAS) — la carga que entra por el BANCO manda el Purchase a Meta (y el aviso a fb-ads).
 * Test en frío (sin DB ni red: axios simulado, nada sale de la máquina).
 *  1) metaCapiService: sin request usa la IP / navegador guardados del jugador; con request manda el request (como siempre);
 *     una IP guardada mal formada no se manda; sin píxel configurado no envía nada.
 *  2) el bloque de server.js (recortado por sus comentarios) arma el evento correcto, no espera a Meta y nunca rompe la carga.
 *  3) el bloque está en el camino de ÉXITO de hgcashAutoCarga (después de acreditar, antes del return) y una sola vez.
 * Uso: node scripts/test-meta-purchase-bank.js
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const root = path.join(__dirname, '..');

let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('✗ ' + name); } };

// ---------- axios simulado ----------
const posts = [];
let axiosFails = false;
const fakeAxios = { post: async (url, payload, opts) => { posts.push({ url, payload, opts }); if (axiosFails) throw new Error('red caída'); return { data: { events_received: 1 } }; } };
const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (request === 'axios') return fakeAxios;
  if (/utils\/logger$/.test(request)) return { info() {}, warn() {}, error() {}, debug() {} };
  return origLoad.call(this, request, parent, ...rest);
};
delete process.env.META_PIXEL_ID; delete process.env.META_CAPI_ACCESS_TOKEN; delete process.env.META_TEST_EVENT_CODE;
const metaCapi = require(path.join(root, 'src/services/metaCapiService.js'));
Module._load = origLoad;

const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const START = '// #228 (réplica #119 de VIPCARGAS): la carga que entra por el BANCO', END = '// ===== fin #228 Purchase de la carga del banco =====';

(async () => {
  // ---------- 1) metaCapiService ----------
  t('buildUserData exportado', typeof metaCapi.buildUserData === 'function');
  let ud = metaCapi.buildUserData({ externalId: 'u1', clientIp: '181.10.20.30', clientUserAgent: 'Mozilla/5.0 X' }, {});
  t('sin request: usa la IP y el navegador guardados', ud.client_ip_address === '181.10.20.30' && ud.client_user_agent === 'Mozilla/5.0 X');
  ud = metaCapi.buildUserData({ clientIp: '181.10.20.30', clientUserAgent: 'guardado' }, { ip: '1.2.3.4', userAgent: 'del request' });
  t('con request: manda el request (comportamiento de siempre)', ud.client_ip_address === '1.2.3.4' && ud.client_user_agent === 'del request');
  ud = metaCapi.buildUserData({ email: 'a@b.c' }, {});
  t('sin request y sin datos guardados: no manda IP ni navegador (igual que antes)', !('client_ip_address' in ud) && !('client_user_agent' in ud) && Array.isArray(ud.em));
  ud = metaCapi.buildUserData({ clientIp: null, clientUserAgent: null }, {});
  t('datos guardados en null: no manda nada', !('client_ip_address' in ud) && !('client_user_agent' in ud));
  for (const badIp of ['unknown', '999.1.1.1', 'localhost', '1.2.3.4, 5.6.7.8', '   ']) {
    ud = metaCapi.buildUserData({ clientIp: badIp }, {});
    t(`IP guardada mal formada ("${badIp}") no se manda`, !('client_ip_address' in ud));
  }
  ud = metaCapi.buildUserData({ clientIp: '::ffff:181.10.20.30' }, {});
  t('IPv6 (o IPv4 mapeada) guardada se manda', ud.client_ip_address === '::ffff:181.10.20.30');
  ud = metaCapi.buildUserData({ clientIp: '2800:810:5a0::1' }, {});
  t('IPv6 guardada se manda', ud.client_ip_address === '2800:810:5a0::1');
  ud = metaCapi.buildUserData({ fbc: 'fb.1.x', fbp: 'fb.1.y' }, {});
  t('fbc / fbp guardados siguen funcionando', ud.fbc === 'fb.1.x' && ud.fbp === 'fb.1.y');

  // sin píxel configurado: no sale nada
  let r = await metaCapi.sendEvent('Purchase', { externalId: 'u1', clientIp: '181.10.20.30' }, { value: 1000, currency: 'ARS' }, {});
  t('sin píxel configurado: no envía', r.sent === false && r.reason === 'not_configured' && posts.length === 0);

  // con píxel (falso) configurado: el evento sale con los datos guardados y la URL de la landing
  process.env.META_PIXEL_ID = '123'; process.env.META_CAPI_ACCESS_TOKEN = 'tok-de-prueba';
  r = await metaCapi.sendEvent('Purchase', { externalId: 'u1', phone: '+541122334455', clientIp: '181.10.20.30', clientUserAgent: 'UA' },
    { value: 5000, currency: 'ARS', content_name: 'deposit_hgcash', order_id: 'tx1' }, { eventSourceUrl: 'https://landing.test/x?fbclid=1' });
  const ev = posts[0] && posts[0].payload.data[0];
  t('con píxel: envía UN evento', r.sent === true && posts.length === 1 && posts[0].url.endsWith('/123/events'));
  t('con píxel: user_data con IP / navegador del registro', ev && ev.user_data.client_ip_address === '181.10.20.30' && ev.user_data.client_user_agent === 'UA' && Array.isArray(ev.user_data.ph) && Array.isArray(ev.user_data.external_id));
  t('con píxel: Purchase, monto, moneda y landing', ev && ev.event_name === 'Purchase' && ev.custom_data.value === 5000 && ev.custom_data.currency === 'ARS' && ev.event_source_url === 'https://landing.test/x?fbclid=1' && ev.action_source === 'website');
  t('con píxel: la PII viaja hasheada (nunca el teléfono en claro)', !JSON.stringify(posts[0].payload).includes('1122334455'));
  // Meta caído: track() nunca lanza
  axiosFails = true;
  r = await metaCapi.track('Purchase', { externalId: 'u1' }, { value: 1 }, {});
  t('Meta caído: track() no lanza', r && r.sent === false);
  axiosFails = false;

  // ---------- 2) bloque de server.js ----------
  const i0 = src.indexOf(START), i1 = src.indexOf(END);
  t('bloque #228 presente (una sola vez)', i0 > 0 && i1 > i0 && src.indexOf(START, i0 + 1) < 0 && src.indexOf(END, i1 + 1) < 0);
  const block = i0 > 0 && i1 > i0 ? src.slice(i0, i1) : '';
  const run = (over) => {
    const calls = { track: [], notify: [] };
    const ctx = Object.assign({
      metaCapi: { track: (...a) => { calls.track.push(a); return new Promise(() => {}); /* nunca resuelve: el bloque no puede esperarlo */ }, valueCategory: metaCapi.valueCategory },
      fbAdsWebhook: { notify: (...a) => { calls.notify.push(a); } },
      user: { id: 'u1', username: 'pepe', email: 'p@x.com', phone: '+541122334455', metaFbc: 'fb.1.c', metaFbp: 'fb.1.p', registrationIp: '181.10.20.30', registrationUserAgent: 'UA-reg', landingUrl: 'https://landing.test/l' },
      amount: 25000, result: { success: true, data: { transfer_id: 'tr-9' } }, txId: 'tx-local', movement: { movementId: 'mv-77' }, Number, String
    }, over || {});
    vm.createContext(ctx);
    let threw = null;
    try { vm.runInContext('(function(){' + block + '\n})()', ctx); } catch (e) { threw = e; }
    return { calls, threw };
  };
  let o = run();
  const a = o.calls.track[0] || [];
  t('bloque: no lanza y llama a Meta UNA vez', !o.threw && o.calls.track.length === 1);
  t('bloque: evento Purchase', a[0] === 'Purchase');
  t('bloque: datos del jugador + IP / navegador del registro', a[1] && a[1].externalId === 'u1' && a[1].email === 'p@x.com' && a[1].phone === '+541122334455' && a[1].fbc === 'fb.1.c' && a[1].fbp === 'fb.1.p' && a[1].clientIp === '181.10.20.30' && a[1].clientUserAgent === 'UA-reg');
  t('bloque: monto, moneda, nombre, categoría y order_id de la plataforma', a[2] && a[2].value === 25000 && a[2].currency === 'ARS' && a[2].content_name === 'deposit_hgcash' && a[2].content_type === 'product' && a[2].content_category === 'high' && a[2].order_id === 'tr-9');
  t('bloque: URL de la landing del jugador, sin request', a[3] && a[3].eventSourceUrl === 'https://landing.test/l' && !('req' in a[3]));
  t('bloque: event_id ESTABLE por movimiento del banco (un reenvío no cuenta doble)', a[3] && a[3].eventId === 'hg-mv-77');
  t('bloque: aviso a fb-ads con el mismo monto', o.calls.notify.length === 1 && o.calls.notify[0][0] === 'Purchase' && o.calls.notify[0][1].id === 'u1' && o.calls.notify[0][2].value === 25000 && o.calls.notify[0][2].currency === 'ARS');
  o = run({ result: { success: true, data: { transferId: 'tr-b' } } });
  t('bloque: order_id acepta transferId', o.calls.track[0][2].order_id === 'tr-b');
  o = run({ result: { success: true } }); // jugaygana.io u otra respuesta sin data
  t('bloque: sin id de la plataforma usa el id de la Transaction local', !o.threw && o.calls.track[0][2].order_id === 'tx-local');
  o = run({ user: { id: 'u2', username: 'sinlanding' } });
  t('bloque: jugador sin landing ni datos de registro no rompe', !o.threw && o.calls.track.length === 1 && o.calls.track[0][3].eventSourceUrl === undefined && o.calls.notify.length === 1);
  o = run({ metaCapi: { track: () => { throw new Error('boom'); }, valueCategory: () => 'x' } });
  t('bloque: si Meta lanza, NO se propaga (la carga ya está acreditada)', !o.threw);
  o = run({ fbAdsWebhook: { notify: () => { throw new Error('boom'); } } });
  t('bloque: si fb-ads lanza, NO se propaga', !o.threw && o.calls.track.length === 1);
  t('bloque: no espera a Meta (sin await) y no toca plata ni base', !/\bawait\b/.test(block) && !/plat\.|\.updateOne\(|\.create\(|return /.test(block));

  // ---------- 3) ubicación en hgcashAutoCarga ----------
  const f0 = src.indexOf('async function hgcashAutoCarga('), f1 = src.indexOf('async function hgcashMatchFromMovement(');
  const fn = f0 > 0 && f1 > f0 ? src.slice(f0, f1) : '';
  const pBlock = fn.indexOf(START), pCharged = fn.indexOf('charged = true;'), pDeposit = fn.indexOf('await plat.depositToUser('), pReturn = fn.indexOf('return { ok: true, txId };'), pCatch = fn.indexOf('if (charged && _txSaved) {');
  t('el bloque está dentro de hgcashAutoCarga', pBlock > 0);
  t('va DESPUÉS de acreditar (plat.depositToUser + charged = true)', pDeposit > 0 && pCharged > pDeposit && pBlock > pCharged);
  t('va ANTES del return de éxito y fuera del catch', pReturn > pBlock && pCatch > pReturn);
  t('va apenas se anota la Transaction, antes de los bonos y mensajes (un error posterior no pierde la venta)', pBlock < fn.indexOf('// Bono automático por app + notificaciones') && fn.indexOf('await Transaction.create(_txDoc); _txSaved = true;') > 0 && pBlock > fn.indexOf('await Transaction.create(_txDoc); _txSaved = true;'));
  t('no hay ningún return de fallo entre "charged = true" y el bloque', !/return \{ ok: false/.test(fn.slice(pCharged, pBlock)));
  t('"deposit_hgcash" aparece una sola vez en server.js', src.split("content_name: 'deposit_hgcash'").length === 2);
  t('las cargas manual y autogestionada siguen mandando su Purchase', src.includes("content_name: 'deposit_admin'") && src.includes("content_name: 'deposit_self_service'"));
  // el modo sombra / los frenos salen antes: no pueden mandar la venta
  t('el modo sombra retorna antes del bloque', fn.indexOf("return { ok: false, reason: 'shadow' };") > 0 && fn.indexOf("return { ok: false, reason: 'shadow' };") < pBlock);

  console.log(bad ? `\n${bad} FALLARON (${ok} OK)` : `PURCHASE DE LA CARGA DEL BANCO OK · ${ok} verificaciones`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('❌', e && e.stack || e); process.exit(1); });
