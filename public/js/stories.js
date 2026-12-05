// HISTORIAS (#237, réplica adaptada del #117 de VIPCARGASANTINOagostonuevo): contenido que publica el admin general desde el
// panel y que el cliente ve como historias: pantalla completa, barras de progreso, pasa sola, tocar a la derecha / izquierda
// avanza / retrocede, mantener apretado pausa. Entradas: botón "Historias" del header (con sesión) y anillo del ingreso.
//
// APAGADO DE FÁBRICA: este archivo NO pide nada ni muestra nada salvo que el panel tenga prendida la función. Lo sabe por
// GET /api/config/access (`features.stories`), que auth.js ya pide al abrir la app: sin esa respuesta, o con `stories:false`,
// no sale ni un pedido y el botón y el anillo siguen ocultos.
//
// SEGURIDAD: lo que escribió el admin (título, texto, botón) se pinta SIEMPRE como texto (textContent), nunca como HTML. La
// imagen solo se carga de una ruta propia del sitio o de una dirección https; el botón solo abre una dirección https o una
// sección de esta app (`app:<sección>`).
(function () {
    'use strict';
    window.VIP = window.VIP || {};
    var VIP = window.VIP;

    var SEEN_KEY = 'vip_stories_seen';
    var REACT_KEY = 'vip_st_react';
    var _items = [];
    var _claimed = {};      // id de historia → true (bono ya reclamado por este cliente)
    var _viewSent = {};     // vistas ya avisadas en esta sesión (el server igual cuenta una por cliente)
    var _idx = 0, _timer = null, _startedAt = 0, _remaining = 0, _paused = false;
    var _refreshTimer = null, _logged = false, _inited = false, _deepId = null, _swArmed = false;

    function _el(id) { return document.getElementById(id); }
    function _enabled() {
        try {
            var c = VIP.auth && VIP.auth.getAccessConfig && VIP.auth.getAccessConfig();
            return !!(c && c.features && c.features.stories === true);
        } catch (_) { return false; }
    }
    function _token() { try { return (VIP.state && VIP.state.currentToken) || null; } catch (_) { return null; } }
    function _api() { return (VIP.config && VIP.config.API_URL) || ''; }
    // Aviso al cliente. Con el visor ABIERTO el cartel común de la app queda tapado (el visor va por encima de todo): el mensaje
    // se muestra DENTRO del visor, como texto. Con el visor cerrado, el cartel de siempre.
    var _msgTimer = null;
    function _toast(msg, type) {
        var v = _el('storyViewer'), box = _el('storyMsg');
        if (v && box && v.classList.contains('open')) {
            box.textContent = String(msg || ''); box.className = 'st-msg' + (type === 'error' ? ' err' : (type === 'success' ? ' ok' : '')); box.style.display = '';
            clearTimeout(_msgTimer); _msgTimer = setTimeout(function () { box.style.display = 'none'; box.textContent = ''; }, 5000);
            return;
        }
        try { VIP.ui.showToast(msg, type || 'info'); } catch (_) {}
    }
    function _clearMsg() { var box = _el('storyMsg'); if (box) { box.style.display = 'none'; box.textContent = ''; } clearTimeout(_msgTimer); }
    // Una historia republicada (repetición semanal) vuelve a figurar como nueva: la marca de "vista" lleva la fecha de publicación.
    function _seenId(s) { return s.id + '@' + (new Date(s.publishedAt).getTime() || 0); }
    function _seen() { try { var v = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (_) { return []; } }
    function _markSeen(s) {
        try { var l = _seen(), k = _seenId(s); if (l.indexOf(k) === -1) { l.push(k); localStorage.setItem(SEEN_KEY, JSON.stringify(l.slice(-200))); } } catch (_) {}
    }
    // Solo imágenes del propio sitio (rutas conocidas) o https.
    function _safeImg(u) {
        u = String(u || '');
        if (/^\/(api\/stories|img|icons)\/[^\s"'<>\\]+$/.test(u) && u.indexOf('//') === -1 && u.indexOf('..') === -1) return u;
        if (/^https:\/\/[^\s"'<>\\]+$/i.test(u)) return u;
        return '';
    }
    function _safeHttps(u) { u = String(u || ''); return /^https:\/\/[^\s"'<>\\]+$/i.test(u) ? u : ''; }
    function _color(c) { return /^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c) : '#06070d'; }

    function _showButton(on) { var b = _el('navHistorias'); if (b) b.style.display = on ? '' : 'none'; }

    function _paintButton() {
        var btn = _el('navHistorias'); if (!btn) return;
        if (!_enabled() || !_logged) { btn.style.display = 'none'; return; }
        btn.style.display = '';
        var seen = _seen();
        var unseen = _items.filter(function (s) { return seen.indexOf(_seenId(s)) === -1; }).length;
        btn.classList.toggle('has-active', _items.length > 0);
        btn.classList.toggle('has-new', unseen > 0);
        var badge = _el('storiesBadge');
        if (badge) { badge.textContent = unseen > 9 ? '9+' : String(unseen); badge.style.display = unseen > 0 ? '' : 'none'; }
        btn.title = _items.length ? (_items.length + ' historia' + (_items.length === 1 ? '' : 's')) : 'Sin historias por ahora';
    }

    // Historias para el cliente con sesión. Con la función apagada no pide nada.
    async function load() {
        if (!_enabled() || !_token()) { _showButton(false); return; }
        try {
            var r = await fetch(_api() + '/api/stories/active', { headers: { 'Authorization': 'Bearer ' + _token() } });
            if (r.status === 404) { _items = []; _showButton(false); return; } // apagada en el panel
            if (!r.ok) throw new Error('HTTP ' + r.status);
            var j = await r.json();
            _items = Array.isArray(j.items) ? j.items : [];
            _claimed = {}; (Array.isArray(j.claimed) ? j.claimed : []).forEach(function (id) { _claimed[String(id)] = true; });
        } catch (_) { _items = []; }
        _paintButton();
        if (_deepId) { var d = _deepId; _deepId = null; setTimeout(function () { openById(d); }, 400); }
    }

    // Historias públicas en la pantalla de ingreso (sin sesión): anillo debajo del logo, solo si hay historias.
    async function loadPublic() {
        var ring = _el('lgStoriesRing'); if (!ring) return;
        if (!_enabled() || _logged) { ring.style.display = 'none'; return; }
        try {
            var r = await fetch(_api() + '/api/stories/public');
            if (!r.ok) throw new Error('HTTP ' + r.status);
            var j = await r.json();
            if (_logged) return; // entró mientras cargaba: manda la lista con sesión
            _items = Array.isArray(j.items) ? j.items : [];
        } catch (_) { _items = []; }
        if (!_items.length) { ring.style.display = 'none'; return; }
        var seen = _seen();
        ring.classList.toggle('has-new', _items.some(function (s) { return seen.indexOf(_seenId(s)) === -1; }));
        var n = _el('lgStoriesCount'); if (n) { n.textContent = String(_items.length); n.style.display = ''; }
        ring.title = _items.length + ' historia' + (_items.length === 1 ? '' : 's');
        ring.style.display = '';
        if (_deepId) { var d = _deepId; _deepId = null; setTimeout(function () { openById(d); }, 400); }
    }

    function open(startIdx) {
        if (!_enabled()) return;
        if (!_items.length) { _toast('Todavía no hay historias. ¡Pronto!', 'info'); if (_logged) load(); return; }
        var v = _el('storyViewer'); if (!v) return;
        var seen = _seen();
        var i = typeof startIdx === 'number' ? startIdx : -1;
        if (i < 0) { for (var k = 0; k < _items.length; k++) { if (seen.indexOf(_seenId(_items[k])) === -1) { i = k; break; } } }
        if (i < 0 || i >= _items.length) i = 0;
        _idx = i;
        v.classList.add('open'); v.style.display = 'flex';
        v.setAttribute('aria-hidden', 'false');
        document.body.classList.add('story-open');
        _render();
    }
    function openById(id) {
        if (!_enabled()) return;
        var go = function () { for (var i = 0; i < _items.length; i++) { if (_items[i].id === id) { open(i); return; } } if (_items.length) open(); };
        if (_items.length) go(); else if (_logged) load().then(go);
    }
    function close() {
        var v = _el('storyViewer'); if (!v) return;
        clearTimeout(_timer); _timer = null; _paused = false;
        v.classList.remove('open'); v.style.display = 'none'; _clearMsg();
        v.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('story-open');
        var media = _el('storyMedia'); if (media) media.textContent = '';
        _paintButton();
    }

    // Secciones de ESTA app que puede abrir el botón de una historia (`app:<sección>`).
    var APP_LINKS = {
        cargar: function () { if (VIP.ui.loadAndShowCBU) VIP.ui.loadAndShowCBU(); },
        retirar: function () { VIP.withdraw.openWithdrawModal(); },
        ruleta: function () { VIP.roulette.open(); },
        reembolso: function () { VIP.refunds.showRefundModal('daily'); },
        referidos: function () { VIP.ui.openReferralModal(); },
        verificar: function () { try { _el('verifyPhoneStep1').style.display = ''; _el('verifyPhoneStep2').style.display = 'none'; } catch (_) {} VIP.ui.showModal('verifyPhoneModal'); },
        soporte: function () { var i = _el('messageInput'); if (i) i.focus(); },
        instalar: function () { try { VIP.appTest.doInstall(); } catch (_) { VIP.ui.showInstallInstructions('generic'); } },
        casino: function () { VIP.ui.openPlatformModal(); },
        sorteos: function () { VIP.sorteos.open(); }
    };
    function _appLink(key) {
        close();
        if (!_logged) { _toast('Ingresá a tu cuenta para continuar.', 'info'); return; }
        var fn = APP_LINKS[key];
        setTimeout(function () { try { if (fn) fn(); } catch (e) { try { console.warn('[stories] app link', e); } catch (_) {} } }, 60);
    }

    function _render() {
        var v = _el('storyViewer'), s = _items[_idx];
        if (!v || !s) { close(); return; }
        clearTimeout(_timer); _paused = false; _clearMsg();
        var bars = _el('storyBars');
        if (bars) {
            bars.textContent = '';
            for (var i = 0; i < _items.length; i++) { var it = document.createElement('i'); if (i < _idx) it.className = 'done'; else if (i === _idx) it.className = 'cur'; it.appendChild(document.createElement('b')); bars.appendChild(it); }
        }
        var when = _el('storyWhen'); if (when) when.textContent = _ago(s.publishedAt);
        var media = _el('storyMedia');
        media.textContent = '';
        media.style.background = _color(s.bgColor);
        var dur = Math.min(60, Math.max(2, Number(s.durationSec) || 6)) * 1000;
        var img = s.mediaType === 'image' ? _safeImg(s.mediaUrl) : '';
        if (img) {
            var im = document.createElement('img'); im.alt = ''; im.decoding = 'async'; im.draggable = false; im.src = img;
            media.appendChild(im);
        } else {
            var t = document.createElement('div'); t.className = 'st-textonly'; t.textContent = s.text || s.title || '';
            media.appendChild(t);
        }
        var cap = _el('storyCaption');
        if (cap) { cap.textContent = (img && s.text) ? s.text : ''; cap.style.display = cap.textContent ? '' : 'none'; }
        var link = _el('storyLink');
        if (link) {
            var appKey = /^app:([a-z]+)$/.exec(String(s.linkUrl || ''));
            var https = _safeHttps(s.linkUrl);
            link.classList.remove('st-bonus'); link.onclick = null; link.removeAttribute('target'); link.setAttribute('href', '#');
            if (s.bonusActive && Number(s.bonusPct) > 0) {
                link.style.display = '';
                if (!_logged) {
                    link.textContent = '🎁 Ingresá para reclamar +' + Number(s.bonusPct) + '% ›';
                    link.onclick = function (ev) { ev.preventDefault(); close(); _toast('Ingresá a tu cuenta y abrí la historia para reclamar el bono.', 'info'); };
                } else if (_claimed[s.id]) {
                    link.textContent = '✅ Bono reclamado: cargá y se suma solo ›';
                    link.onclick = function (ev) { ev.preventDefault(); _appLink('cargar'); };
                } else {
                    link.classList.add('st-bonus');
                    link.textContent = '🎁 Reclamar +' + Number(s.bonusPct) + '% en tu próxima carga ›';
                    link.onclick = function (ev) { ev.preventDefault(); claimBonus(s.id, Number(s.bonusPct)); };
                }
            } else if (appKey && Object.prototype.hasOwnProperty.call(APP_LINKS, appKey[1])) {
                link.textContent = s.linkLabel || 'Ver ›'; link.style.display = '';
                link.onclick = function (ev) { ev.preventDefault(); _click(s.id); _appLink(appKey[1]); };
            } else if (https) {
                link.setAttribute('href', https); link.setAttribute('target', '_blank'); link.setAttribute('rel', 'noopener noreferrer');
                link.textContent = s.linkLabel || 'Ver más ›'; link.style.display = '';
                link.onclick = function () { _click(s.id); };
            } else link.style.display = 'none';
        }
        _paintReact(s);
        _markSeen(s);
        _view(s.id);
        _arm(dur);
    }

    function _post(path, body) {
        var tok = _token(); if (!tok || !_enabled()) return Promise.resolve(null);
        return fetch(_api() + path, { method: 'POST', headers: { 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    }
    function _view(id) { if (_viewSent[id] || !_logged) return; _viewSent[id] = true; try { _post('/api/stories/' + encodeURIComponent(id) + '/view').catch(function () {}); } catch (_) {} }
    function _click(id) { if (!_logged) return; try { _post('/api/stories/' + encodeURIComponent(id) + '/click').catch(function () {}); } catch (_) {} }

    // Reclamar el bono de la historia: queda para la PRÓXIMA carga (lo aplica el server solo). No acredita nada acá.
    var _claiming = false;
    async function claimBonus(id, pct) {
        if (_claiming) return; _claiming = true;
        try {
            var r = await _post('/api/stories/' + encodeURIComponent(id) + '/claim-bonus');
            if (!r) { _toast('Ingresá a tu cuenta para reclamar el bono.', 'info'); return; }
            var j = await r.json().catch(function () { return {}; });
            if (!r.ok) { pause(); _toast('❌ ' + (j.error || 'No se pudo reclamar'), 'error'); if (j.code === 'USED' || j.code === 'GONE') { _claimed[id] = true; } setTimeout(resume, 4000); return; }
            _claimed[id] = true;
            _click(id);
            close();
            _toast(j.already ? ('🎁 Ya lo tenés: +' + (Number(j.pct) || pct) + '% en tu próxima carga.') : (j.message || ('🎁 ¡Listo! +' + (Number(j.pct) || pct) + '% en tu próxima carga. Se aplica solo cuando cargues.')), 'success');
            try { if (VIP.promoBonus && VIP.promoBonus.load) VIP.promoBonus.load(); } catch (_) {}
        } catch (_) { _toast('Error de conexión. Probá de nuevo.', 'error'); }
        finally { _claiming = false; }
    }

    // Reacciones 🔥❤️😂👍: una por cliente (el server la cuenta una sola vez; el teléfono recuerda cuál eligió).
    var REACT = [['fire', '🔥'], ['heart', '❤️'], ['laugh', '😂'], ['like', '👍']];
    function _reactMap() { try { var m = JSON.parse(localStorage.getItem(REACT_KEY) || '{}'); return (m && typeof m === 'object') ? m : {}; } catch (_) { return {}; } }
    function _myReact(id) { return _reactMap()[id] || null; }
    function _saveReact(id, r) { try { var m = _reactMap(); m[id] = r; var ks = Object.keys(m); while (ks.length > 80) delete m[ks.shift()]; localStorage.setItem(REACT_KEY, JSON.stringify(m)); } catch (_) {} }
    function _paintReact(s) {
        var box = _el('storyReact'); if (!box) return;
        box.textContent = '';
        if (!_logged) { box.style.display = 'none'; return; }
        var rx = s.reactions || {}, mine = _myReact(s.id);
        REACT.forEach(function (p) {
            var b = document.createElement('button'); b.type = 'button'; b.className = 'st-rbtn' + (mine === p[0] ? ' on' : ''); b.setAttribute('aria-label', 'Reaccionar');
            b.appendChild(document.createTextNode(p[1]));
            var n = Number(rx[p[0]]) || 0; if (n > 0) { var c = document.createElement('b'); c.textContent = String(n); b.appendChild(c); }
            b.onclick = function (ev) { ev.stopPropagation(); ev.preventDefault(); _react(s, p[0]); };
            box.appendChild(b);
        });
        box.style.display = '';
    }
    async function _react(s, r) {
        if (_myReact(s.id)) return;
        _saveReact(s.id, r); s.reactions = s.reactions || {}; s.reactions[r] = (Number(s.reactions[r]) || 0) + 1; _paintReact(s);
        try { var res = await _post('/api/stories/' + encodeURIComponent(s.id) + '/react', { reaction: r }); var j = res ? await res.json() : null; if (j && j.reactions) { s.reactions = j.reactions; if (_items[_idx] === s) _paintReact(s); } } catch (_) {}
    }

    function _arm(dur) {
        clearTimeout(_timer);
        _remaining = dur; _startedAt = Date.now();
        var cur = document.querySelector('#storyBars i.cur b');
        if (cur) { cur.style.transition = 'none'; cur.style.width = '0%'; void cur.offsetWidth; cur.style.transition = 'width ' + dur + 'ms linear'; cur.style.width = '100%'; }
        _timer = setTimeout(next, dur);
    }
    function pause() {
        if (_paused || !_timer) return;
        _paused = true; clearTimeout(_timer);
        _remaining = Math.max(300, _remaining - (Date.now() - _startedAt));
        var cur = document.querySelector('#storyBars i.cur b');
        if (cur) { var w = getComputedStyle(cur).width; cur.style.transition = 'none'; cur.style.width = w; }
    }
    function resume() {
        if (!_paused) return;
        var vw = _el('storyViewer'); if (!vw || !vw.classList.contains('open')) { _paused = false; return; }
        _paused = false; _startedAt = Date.now();
        var cur = document.querySelector('#storyBars i.cur b');
        if (cur) { void cur.offsetWidth; cur.style.transition = 'width ' + _remaining + 'ms linear'; cur.style.width = '100%'; }
        _timer = setTimeout(next, _remaining);
    }
    function next() { if (_idx + 1 < _items.length) { _idx += 1; _render(); } else close(); }
    function prev() { if (_idx > 0) _idx -= 1; _render(); }

    function _ago(d) {
        var t = new Date(d).getTime(); if (!t) return '';
        var m = Math.max(1, Math.round((Date.now() - t) / 60000));
        if (m < 60) return 'hace ' + m + ' min';
        var h = Math.round(m / 60); if (h < 24) return 'hace ' + h + ' h';
        return 'hace ' + Math.round(h / 24) + ' d';
    }

    // Gestos del visor (una sola vez).
    function _wire() {
        if (_inited) return; _inited = true;
        var v = _el('storyViewer'); if (!v) return;
        var nb = _el('navHistorias'); if (nb) nb.addEventListener('click', function () { open(); });
        var lr = _el('lgStoriesRing'); if (lr) lr.addEventListener('click', function () { open(); });
        var cb = _el('storyClose'); if (cb) cb.addEventListener('click', function () { close(); });
        var holdT = null, held = false;
        var zone = _el('storyTap');
        if (zone) {
            zone.addEventListener('pointerdown', function (e) { try { zone.setPointerCapture(e.pointerId); } catch (_) {} held = false; holdT = setTimeout(function () { held = true; pause(); }, 150); });
            zone.addEventListener('contextmenu', function (e) { e.preventDefault(); });
            zone.addEventListener('pointerup', function (e) {
                clearTimeout(holdT);
                if (held) { resume(); return; }
                var w = zone.clientWidth || 1;
                if ((e.clientX - zone.getBoundingClientRect().left) < w * 0.3) prev(); else next();
            });
            zone.addEventListener('pointercancel', function () { clearTimeout(holdT); if (held) resume(); });
            zone.addEventListener('pointerleave', function () { clearTimeout(holdT); if (held) resume(); });
        }
        document.addEventListener('visibilitychange', function () { if (!v.classList.contains('open')) return; if (document.hidden) pause(); else resume(); });
        document.addEventListener('keydown', function (e) { if (!v.classList.contains('open')) return; if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') prev(); });
    }
    // Aviso del service worker: el cliente tocó la notificación de una historia con la app abierta.
    function _armSw() {
        if (_swArmed) return; _swArmed = true;
        try { if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', function (e) { var d = e && e.data; if (d && d.type === 'vip-open' && d.url) { var m = /[?&]story=([A-Za-z0-9-]{8,64})/.exec(String(d.url)); if (m && _enabled()) openById(m[1]); } }); } catch (_) {}
    }
    // Llegó por la notificación (/?story=<id>): se recuerda el id y se limpia la dirección.
    function _readDeepLink() {
        try { var m = /[?&]story=([A-Za-z0-9-]{8,64})/.exec(location.search); if (m) { _deepId = m[1]; try { history.replaceState(null, '', location.pathname); } catch (_) {} } } catch (_) {}
    }
    function _startTimers() {
        clearInterval(_refreshTimer);
        _refreshTimer = setInterval(function () { if (!document.hidden && _enabled() && _logged) load(); }, 5 * 60 * 1000);
    }
    // Lo llama ui.js al entrar a la app (con sesión). Con la función apagada no hace nada.
    function init() {
        _logged = true;
        var ring = _el('lgStoriesRing'); if (ring) ring.style.display = 'none';
        if (!_enabled()) { _showButton(false); return; }
        _wire(); _armSw(); _startTimers(); load();
    }
    // Lo llama auth.js cuando llega /api/config/access (y este archivo al cargarse, si ya había llegado).
    function onAccess() {
        if (!_enabled()) { _showButton(false); var ring = _el('lgStoriesRing'); if (ring) ring.style.display = 'none'; return; }
        _wire(); _armSw(); _readDeepLink();
        if (_logged) { _startTimers(); load(); } else loadPublic();
    }
    // Al cerrar sesión: se esconde el botón y se olvida lo de ese cliente.
    function reset() { _logged = false; _items = []; _claimed = {}; _viewSent = {}; clearInterval(_refreshTimer); close(); _showButton(false); if (_enabled()) loadPublic(); }

    VIP.stories = { init: init, onAccess: onAccess, reset: reset, load: load, loadPublic: loadPublic, open: open, openById: openById, claimBonus: claimBonus, close: close, next: next, prev: prev, pause: pause, resume: resume };
    try { if (_enabled()) onAccess(); } catch (_) {}
})();
