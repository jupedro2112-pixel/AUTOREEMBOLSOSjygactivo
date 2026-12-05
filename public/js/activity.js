// #233 (réplica del #116 de VIPCARGASANTINOagostonuevo, adaptada): MEDIDOR de uso de la app. Mientras la app está abierta y visible,
// avisa al server cada 60 s (POST /api/activity/ping) con si está instalada y qué celular es. El server arma las sesiones (pausa
// de más de 3 min = sesión nueva). Alimenta "Datos IA" (tiempo por sesión, aperturas por día) y el cruce por celular de las
// "Alertas de estafa".
// APAGADO DE FÁBRICA: este archivo NO llama a nada salvo que el panel tenga prendida alguna de esas dos funciones. Lo sabe por
// GET /api/config/access (`features.activity`), que auth.js ya pide al abrir la app: sin esa respuesta, o con `activity:false`,
// no se manda ni un pedido. Si la función se prende con la app abierta, empieza a medir en la próxima apertura.
(function () {
    'use strict';
    window.VIP = window.VIP || {};
    var VIP = window.VIP;
    var _timer = null, _last = 0;
    var _off = false; // el server respondió { off:true } (función apagada) ⇒ no se avisa más en esta sesión
    var _dev = null;

    function _enabled() {
        try {
            var c = VIP.auth && VIP.auth.getAccessConfig && VIP.auth.getAccessConfig();
            return !!(c && c.features && c.features.activity === true);
        } catch (_) { return false; }
    }
    function _installed() { try { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (_) { return false; } }
    // El navegador no da el IMEI: se genera UNA vez un ID propio del celular (localStorage) y viaja en cada aviso; las Alertas de
    // estafa cruzan cuentas por ese ID (+ token de notificaciones + modelo).
    function _deviceId() {
        try {
            var v = localStorage.getItem('vip_device_id');
            if (!v || v.length < 8) {
                v = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : ('d-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12));
                localStorage.setItem('vip_device_id', v);
            }
            return v;
        } catch (_) { return null; }
    }
    // Qué teléfono es (modelo / sistema / pantalla). Se calcula una sola vez, recién cuando hay que avisar.
    function _device() {
        if (_dev) return _dev;
        var d = { os: 'otro', model: '', w: 0, h: 0, dpr: 1, app: false };
        try {
            var ua = navigator.userAgent || '';
            var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), and = /Android/.test(ua);
            var w = Math.min(screen.width, screen.height), h = Math.max(screen.width, screen.height), model = '';
            if (ios) {
                var M = { '320x568': 'iPhone SE (1ª)', '375x667': 'iPhone SE / 6-8', '414x736': 'iPhone 6-8 Plus', '375x812': 'iPhone X / 11 Pro / 12-13 mini', '414x896': 'iPhone XR / 11 / 11 Pro Max',
                    '390x844': 'iPhone 12-14', '428x926': 'iPhone 12-14 Pro Max / Plus', '393x852': 'iPhone 14 Pro-16', '430x932': 'iPhone 14 Pro Max-16 Plus', '402x874': 'iPhone 16 Pro / 17 / 17 Pro', '440x956': 'iPhone 16-17 Pro Max', '420x912': 'iPhone Air' };
                model = M[w + 'x' + h] || ('iPhone ' + w + 'x' + h);
            } else if (and) { var mm = /Android [\d.]+;\s*([^;)]+)\)/.exec(ua); model = mm && mm[1] && mm[1] !== 'K' ? mm[1].trim() : 'Android'; }
            d = { os: ios ? 'ios' : (and ? 'android' : 'otro'), model: model, w: w, h: h, dpr: window.devicePixelRatio || 1, app: _installed() };
            if (and && navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
                navigator.userAgentData.getHighEntropyValues(['model']).then(function (v) { if (v && v.model) d.model = v.model; }).catch(function () {});
            }
        } catch (_) {}
        _dev = d;
        return _dev;
    }
    function ping(force) {
        try {
            if (_off || !_enabled() || !VIP.state || !VIP.state.currentToken) return;
            if (document.hidden) return;
            var now = Date.now(); if (!force && now - _last < 50000) return; _last = now;
            var dev = _device();
            var body = { installed: _installed(), mode: null, device: { os: dev.os, model: dev.model, w: dev.w, h: dev.h, dpr: dev.dpr, app: dev.app, id: _deviceId() } };
            fetch(VIP.config.API_URL + '/api/activity/ping', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + VIP.state.currentToken }, body: JSON.stringify(body), keepalive: true })
                .then(function (r) { return r.json(); })
                .then(function (j) { if (j && j.off) { _off = true; clearInterval(_timer); } })
                .catch(function () {});
        } catch (_) {}
    }
    function start() {
        clearInterval(_timer);
        _timer = setInterval(function () { ping(false); }, 60 * 1000);
        ping(true);
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) ping(true); });
    document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 4000); });
    VIP.activity = { ping: ping, start: start };
})();
