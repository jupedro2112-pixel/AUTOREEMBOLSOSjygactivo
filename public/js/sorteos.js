// #225 SORTEOS (réplica del #271 de BUFFALOGIROX): ventana del sorteo (premios, Mis tickets, ranking con nombres tapados salvo el
// propio, sorteos con huella/semilla y "ver lista", inscripción paso a paso, Bases) + accesos en la app.
// Se ve SÓLO con la función prendida (COMANDOS → 🧩 Funciones nuevas → Sorteos): con la función apagada `GET /api/sorteos` responde
// { off:true } y todo queda escondido (tarjetas [data-srt-cards] del inicio y botón del chat).
// Autocontenido: la ventana la arma este archivo (no depende del HTML), estilos en /css/sorteos.css.
// Entradas: tarjetas del inicio · push /?open=sorteos · botón del chat (explicación de Soporte / aviso semanal). Esta app no tiene menú ☰
// (si algún día se agrega un botón con id `menuSorteosBtn`, este archivo ya lo muestra/esconde).
(function () {
    'use strict';
    window.VIP = window.VIP || {};
    const _el = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const money = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
    const num = (n) => Math.round(Number(n) || 0).toLocaleString('es-AR');
    const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const fday = (d) => { const x = new Date(new Date(d).getTime() - 3 * 3600000); return x.getUTCDate() + ' de ' + MESES[x.getUTCMonth()]; };
    let _data = null, _open = null, _tick = null, _poll = null, _loading = false, _pendingOpen = null;
    function toast(m, t) { try { if (VIP.ui && VIP.ui.showToast) return VIP.ui.showToast(m, t || 'info'); } catch (_) {} }
    function cd(ms) { ms = Math.max(0, Number(ms) || 0); const s = Math.floor(ms / 1000); return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 }; }
    function cdShort(ms) { const c = cd(ms); return c.d > 0 ? c.d + ' d ' + c.h + ' h' : (c.h > 0 ? c.h + ' h ' + c.m + ' min' : c.m + ' min'); }
    function untilOf(s) { return new Date(s.status === 'soon' ? s.start : s.end).getTime(); }
    function list() { return (_data && _data.enabled && Array.isArray(_data.sorteos)) ? _data.sorteos : []; }
    function get(key) { return list().find((x) => x.key === key); }
    function ordered() { const l = list(); return ['gran', 'mensual'].map((k) => l.find((x) => x.key === k)).filter(Boolean).concat(l.filter((x) => !['gran', 'mensual'].includes(x.key))); }
    function firstOpenKey() { const o = ordered(); const s0 = o.find((x) => x.status === 'live' && !x.comingSoon) || o.find((x) => !x.comingSoon) || o[0]; return s0 ? s0.key : 'mensual'; }
    // El `img` de un premio puede ser un emoji o una FOTO (ruta /api/sorteos/img/... o URL https).
    const isPic = (v) => /^(\/|https?:\/\/)/.test(String(v || ''));
    function pic(v, cls, alt) { v = v || '🎁'; return isPic(v) ? '<span class="' + cls + ' pic"><img src="' + esc(v) + '" alt="' + esc(alt || '') + '" loading="lazy"></span>' : '<span class="' + cls + '">' + esc(v) + '</span>'; }

    async function load() {
        if (_loading) return; const tok = VIP.state && VIP.state.currentToken; if (!tok) return; _loading = true;
        try {
            const r = await fetch(VIP.config.API_URL + '/api/sorteos', { headers: { 'Authorization': 'Bearer ' + tok } });
            if (!r.ok) { if (r.status === 404 || r.status === 401) { _data = null; paintEntry(); } return; }
            _data = await r.json(); paintEntry(); if (_open) paintView(_open);
            if (_pendingOpen && list().length) { const k = _pendingOpen; _pendingOpen = null; open(k === true ? null : k); }
        } catch (_) {} finally { _loading = false; }
    }
    // ---- Accesos: botón del menú ☰ y tarjetas del inicio (escondidos si la función o los sorteos están apagados)
    function cardSub(s) {
        const tk = s.tickets && s.tickets.mine > 0 ? ' · 🎟️ ' + num(s.tickets.mine) : '';
        if (s.comingSoon) return '🔜 Próximamente';
        if (s.status === 'soon') return (s.me && s.me.joined ? 'Anotado ✅ · empieza en ' : 'Empieza en ') + cdShort(s.startsInMs);
        if (s.status === 'closed') return s.winners && s.winners.length ? 'Cerrado · ver ganadores' : 'Cerrado · ganadores el ' + fday(s.revealAt || s.publishAt);
        if (s.me && s.me.joined) return s.me.points > 0 ? 'Anotado · puesto #' + s.me.rank + tk : 'Anotado ✅';
        return 'Anotate gratis para participar';
    }
    function paintEntry() {
        const o = ordered(); const on = o.length > 0;
        try { document.documentElement.classList.toggle('srt-on', on); } catch (_) {} // #271b: el botón del chat sólo con la función prendida
        const btn = _el('menuSorteosBtn'); if (btn) btn.style.display = on ? '' : 'none';
        document.querySelectorAll('[data-srt-cards]').forEach((box) => {
            if (!on) { box.hidden = true; box.innerHTML = ''; return; }
            box.hidden = false; box.classList.toggle('one', o.length === 1);
            box.innerHTML = o.map((s) => { const p1 = (s.prizes || [])[0] || {}; return '<button type="button" class="srt-ban" onclick="VIP.sorteos.open(\'' + esc(s.key) + '\')">' + pic(p1.img || s.emoji, 'srt-ban-img', p1.name) + '<span class="srt-ban-t"><b>🏆 ' + esc(s.title) + '</b><small>' + esc(cardSub(s)) + '</small><em>Ver más ›</em></span></button>'; }).join('');
        });
    }
    // ---- Ventana (la arma este archivo la primera vez)
    function _ensureModal() {
        let m = _el('srtModal'); if (m) return m;
        m = document.createElement('div'); m.id = 'srtModal'; m.className = 'srt-modal'; m.hidden = true; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
        m.innerHTML = '<div class="srt-win" id="srtWin"><div class="srt-head" id="srtHead"><b id="srtTitle">🏆 Sorteos</b><button type="button" class="srt-x" onclick="VIP.sorteos.close()" aria-label="Cerrar">✕</button></div>' +
            '<div class="srt-body" id="srtBody"><div class="srt-note">Cargando…</div></div>' +
            '<div class="srt-terms" id="srtTerms" hidden><div class="srt-head"><b>📜 Bases y condiciones</b><button type="button" class="srt-x" onclick="VIP.sorteos.termsClose()" aria-label="Volver">✕</button></div><div class="srt-body" id="srtTermsBody"></div></div></div>';
        m.addEventListener('click', (e) => { if (e.target === m) close(); });
        document.body.appendChild(m); return m;
    }
    function open(key) {
        if (!list().length) { // todavía sin datos (o recién logueado): se abre cuando lleguen
            _pendingOpen = key || true; load(); if (_data && !list().length) { _pendingOpen = null; toast('Por ahora no hay sorteos activos.', 'info'); } return;
        }
        const k = key && get(key) ? key : firstOpenKey();
        try { const mm = _el('mainMenu'); if (mm) mm.classList.add('hidden'); } catch (_) {}
        const m = _ensureModal(); _open = k; m.hidden = false; document.documentElement.classList.add('srt-lock');
        const t = _el('srtTerms'); if (t) t.hidden = true;
        paintView(_open); load();
        clearInterval(_tick); _tick = setInterval(tickCd, 1000);
        try { document.addEventListener('keydown', _esc); } catch (_) {}
    }
    function close() { const m = _el('srtModal'); if (m) m.hidden = true; _open = null; clearInterval(_tick); document.documentElement.classList.remove('srt-lock'); try { document.removeEventListener('keydown', _esc); } catch (_) {} }
    function _esc(e) { if (e && e.key === 'Escape') { const t = _el('srtTerms'); if (t && !t.hidden) termsClose(); else close(); } }
    function tickCd() { document.querySelectorAll('[data-cd-short]').forEach((el) => { el.textContent = cdShort(Number(el.getAttribute('data-cd-short')) - Date.now()); }); }
    function tabs(s) {
        const o = ordered(); if (o.length < 2) return '';
        return '<div class="srt-tabs">' + o.map((x) => '<button type="button" class="' + (x.key === s.key ? 'on' : '') + '" onclick="VIP.sorteos.open(\'' + esc(x.key) + '\')">' + esc(x.emoji + ' ' + x.title) + '</button>').join('') + '</div>';
    }
    // Portada: premios y cómo se gana cada uno (1° por sorteo de tickets · 2° y 3° por ranking).
    function hero(s) {
        const P = (s.prizes || []); const by = (n) => P.find((p) => p.pos === n) || { pos: n, name: '', value: '', img: '🎁' };
        const p1 = by(1), p2 = by(2), p3 = by(3);
        const side = (p) => '<div class="srt-hero-s">' + pic(p.img, 'srt-hero-img s', p.name) + '<i class="srt-hero-pos">' + p.pos + '° premio</i><b>' + esc(p.name) + '</b>' + (p.value ? '<small>' + esc(p.value) + '</small>' : '') + '<em class="srt-mode rk">📊 por ranking</em></div>';
        return '<div class="srt-hero"><div class="srt-hero-t">' + (s.key === 'mensual' ? '🎁 Lo que se sortea este mes' : '🎁 Lo que se sortea') + '</div>' +
            '<div class="srt-hero-main">' + pic(p1.img, 'srt-hero-img', p1.name) + '<div class="srt-hero-mt"><i class="srt-hero-pos">1° premio</i><b>' + esc(p1.name) + '</b>' + (p1.value ? '<small>' + esc(p1.value) + '</small>' : '') + '<em class="srt-mode tk">🎟️ se sortea por TICKETS entre los anotados</em></div></div>' +
            '<div class="srt-hero-row">' + side(p2) + side(p3) + '</div></div>';
    }
    function winnersList(w) { return '<div class="srt-table">' + w.map((x) => '<div class="srt-row' + (x.me ? ' me' : '') + '"><span class="srt-r">' + (['🥇', '🥈', '🥉'][x.pos - 1] || '🏅') + '</span><span class="srt-n">' + esc(x.name) + (x.me ? ' <i>vos</i>' : '') + '</span><b class="srt-pts">' + num(x.points) + ' pts</b></div>').join('') + '</div>'; }
    // Ranking: tu puesto, cuánto te falta para el 3°, los vecinos si estás lejos del top, y qué premio da el ranking.
    function rankingBlock(s) {
        const me = s.me || {}; const P = s.prizes || []; const rk = P.filter((p) => p.mode !== 'tickets').map((p) => p.pos + '° ' + p.name).join(' y ');
        let h = '<div class="srt-sec"><h3>📊 Ranking por puntos' + (s.status === 'live' ? ' <em class="srt-live">● en vivo</em>' : '') + '</h3><p class="srt-p srt-muted">Define el <b>' + esc(rk || '2° y 3° premio') + '</b>. Suman las apuestas con plata real (hasta ' + money(s.rules.dayCapArs) + ' por día), los días con carga y las semanas constantes.</p>';
        if (s.status === 'soon') {
            h += '<p class="srt-p">El ranking arranca el <b>' + fday(s.start) + '</b>. Anotate ahora para que tus apuestas sumen desde el primer minuto.</p><p class="srt-p srt-muted">Ya se anotaron <b>' + num(s.counts.anotados) + '</b> clientes.</p>';
        } else {
            const bd = me.breakdown || {};
            h += me.points > 0 ? '<div class="srt-me' + (me.joined ? '' : ' srt-me-warn') + '"><span>Tu puesto</span><b>#' + num(me.rank) + '</b><small>' + num(me.points) + ' pts · juego ' + num(bd.basePts) + ' · días con carga ' + num(bd.dayPts) + ' · semanas ' + num(me.weekPts) + (me.joined ? '' : ' · <u>no estás anotado: no podés ganar</u>') + '</small>' +
                (me.gapTo3 != null && me.rank > 3 ? '<div class="srt-gap">Te faltan <b>' + num(me.gapTo3) + ' pts</b> para el 3° puesto</div>' : (me.rank <= 3 ? '<div class="srt-gap ok">¡Estás en el podio del ranking!</div>' : '')) + '</div>'
                : '<div class="srt-me srt-me-0"><span>Todavía no sumaste</span><b>0 pts</b><small>' + (me.joined ? 'Cargá y jugá: 1 punto por cada $1.000 apostados, +' + num(s.rules.dayDepositPts) + ' por cada día con carga' : 'Anotate, cargá y jugá para entrar al ranking') + '</small></div>';
            if (s.status === 'closed' && s.winners && s.winners.length) h += '<p class="srt-p"><b>Ganadores del ranking:</b></p>' + winnersList(s.winners);
            const rows = s.top || [];
            const row = (r) => '<div class="srt-row' + (r.me ? ' me' : '') + '"><span class="srt-r">' + (r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : '#' + r.rank) + '</span><span class="srt-n">' + esc(r.name) + (r.me ? ' <i>vos</i>' : '') + (r.joined ? '' : ' <u title="no anotado">sin anotar</u>') + '</span><b class="srt-pts">' + num(r.points) + ' pts</b></div>';
            h += rows.length ? '<div class="srt-table">' + rows.map(row).join('') + '</div>' : '<p class="srt-p srt-muted">Todavía nadie sumó puntos en este período.</p>';
            if (s.near && s.near.length) h += '<p class="srt-p srt-muted">Cerca tuyo:</p><div class="srt-table srt-near">' + s.near.map(row).join('') + '</div>';
            h += '<p class="srt-p srt-muted">' + num(s.counts.participantes) + ' jugando · ' + num(s.counts.anotados) + ' anotados · se actualiza varias veces por día. Los nombres van tapados: sólo vos ves el tuyo completo.</p>';
        }
        if (s.winners && s.winners.length && s.status !== 'closed') h += '<p class="srt-p"><b>🏅 Ganadores del ranking del mes pasado:</b></p>' + winnersList(s.winners);
        if (s.draw && s.draw.winners && s.draw.winners.length) h += '<p class="srt-p"><b>🎁 ' + esc((s.extra && s.extra.title) || 'SORTEO EXTRA') + ' · ganadores</b> (' + s.draw.winners.length + ' × ' + money(s.draw.amount) + '):</p><div class="srt-table">' + s.draw.winners.map((w) => '<div class="srt-row' + (w.me ? ' me' : '') + '"><span class="srt-r">🎁</span><span class="srt-n">' + esc(w.name) + (w.me ? ' <i>vos</i>' : '') + '</span><b class="srt-pts">' + money(s.draw.amount) + '</b></div>').join('') + '</div>';
        return h + '</div>';
    }
    // MIS TICKETS: cuántos tengo, de cuántos, mi chance, los números y cómo conseguir más.
    function ticketsBlock(s) {
        const t = s.tickets || { total: 0, mine: 0, list: [], chance: 0 }, me = s.me || {}, tk = s.rules.tickets || {}, ms = s.rules.milestones || {};
        const one = t.mine > 0 && t.total > 0 ? Math.round(t.total / t.mine) : 0;
        const nums = (t.list || []).map((x) => '<i title="' + (x.reason === 'dia' ? 'día con carga' : x.reason === 'hito' ? 'hito' : 'juego') + '">#' + String(x.n).padStart(5, '0') + '</i>').join('');
        let h = '<div class="srt-sec srt-tk"><h3>🎟️ Mis tickets <small>para el 1° premio' + (s.draws && s.draws.mid && s.draws.mid.length ? ' y los quincenales' : '') + '</small></h3>';
        if (s.status === 'soon') h += '<p class="srt-p">Los tickets se empiezan a emitir el <b>' + fday(s.start) + '</b>. Cada uno es un número a tu nombre que vas a ver acá.</p>';
        else h += '<div class="srt-tk-big"><div><b>' + num(t.mine) + '</b><span>tus tickets</span></div><div><b>' + num(t.total) + '</b><span>emitidos en total</span></div><div><b>' + (one ? '1 en ' + num(one) : '—') + '</b><span>tu chance hoy</span></div></div>' +
            (t.mine > 0 ? '<details class="srt-tk-list"><summary>Ver mis números (' + num(t.mine) + ')</summary><div class="srt-tk-nums">' + nums + (t.mine > (t.list || []).length ? '<i>… y ' + num(t.mine - (t.list || []).length) + ' más</i>' : '') + '</div></details>' : '<p class="srt-p srt-muted">Todavía no tenés tickets: con tu próxima carga y un rato de juego ya aparece el primero.</p>') +
            (me.joined ? '' : '<p class="srt-p srt-warn">⚠️ Tus tickets cuentan, pero para ganar tenés que estar anotado.</p>');
        h += '<ul class="srt-rules"><li>🎰 <b>1 ticket</b> por cada <b>' + num(tk.per) + ' puntos</b> de juego del día (máximo ' + num(tk.dayCap) + ' por día)</li><li>📅 <b>+' + num(tk.activeDay) + ' ticket</b> por cada día que cargás desde ' + money(s.rules.dayDepositMin) + '</li>' +
            (ms.firstDeposit > 0 ? '<li>🚀 <b>+' + num(ms.firstDeposit) + '</b> por tu primera carga del período</li>' : '') + (ms.fourWeeks > 0 ? '<li>🔥 <b>+' + num(ms.fourWeeks) + '</b> por 4 semanas seguidas con actividad</li>' : '') + (ms.tenDeposits > 0 ? '<li>🏁 <b>+' + num(ms.tenDeposits) + '</b> por 10 cargas en el período</li>' : '') +
            '</ul><p class="srt-p srt-muted">Más tickets, más chances. Pero cualquiera con un ticket puede ganar: el ganador sale al azar de una semilla publicada que cualquiera puede verificar.</p></div>';
        return h;
    }
    // SORTEOS: el del 1° premio (huella al cierre, semilla el día de publicación) y los quincenales.
    function drawsBlock(s) {
        const d = s.draws || {}; const main = d.main, mids = d.mid || [], prevMain = d.prevMain || null; if (!main && !prevMain && !mids.length && s.status !== 'closed') return '';
        const box = (title, x, when) => { if (!x) return '<div class="srt-draw"><b>' + title + '</b><small>' + when + '</small></div>';
            const w = x.winner; return '<div class="srt-draw' + (x.revealedAt ? ' done' : '') + (w && w.me ? ' mine' : '') + '"><b>' + title + '</b>' + (x.revealedAt ? (w ? '<span class="srt-draw-w">🏆 Ticket <b>#' + String(w.n).padStart(5, '0') + '</b> · ' + esc(w.name) + (w.me ? ' <i>¡SOS VOS!</i>' : '') + '</span>' : '<span class="srt-draw-w">Sin ganador: ' + esc(x.note || 'no había tickets') + '</span>') : '<span class="srt-draw-w">⏳ Huella publicada · se revela ' + when + '</span>') +
                '<small>Tickets: ' + num(x.total) + ' · pueden ganar: ' + num(x.count) + ' · huella: <code>' + esc(String(x.seedHash || '').slice(0, 16)) + '…</code>' + (x.seed ? ' · semilla: <code>' + esc(x.seed) + '</code>' : '') + ' · ' + verLista(s.key, x.kind, x.periodKey, x.date) + '</small></div>'; };
        let h = '<div class="srt-sec"><h3>🎲 Sorteos</h3>';
        for (const m of mids) h += box('💵 Quincenal ' + money(m.amount) + ' · ' + fday(m.date + 'T15:00:00Z'), m.draw, m.status === 'soon' ? 'ese día a las 20 h' : 'hoy a las 20 h');
        if (prevMain) h += box('🏆 1° premio del mes pasado', prevMain, 'en estos días');
        h += box('🏆 1° premio · ' + esc(((s.prizes || [])[0] || {}).name || ''), main, 'el ' + fday(s.revealAt || s.publishAt));
        const xd = s.extraDraw; // #271c: el SORTEO EXTRA se ve desde que se publica su huella
        if (xd) h += '<div class="srt-draw' + (xd.revealedAt ? ' done' : '') + '"><b>🎁 ' + esc((s.extra && s.extra.title) || 'SORTEO EXTRA') + ' · ' + esc(xd.periodKey) + '</b><span class="srt-draw-w">' + (xd.revealedAt ? '✅ Sorteado: ' + num(xd.nWinners) + ' ganadores' : '⏳ Huella publicada · la semilla se revela al menos 12 h después') + '</span><small>Participan: ' + num(xd.count) + ' · huella: <code>' + esc(String(xd.seedHash || '').slice(0, 16)) + '…</code>' + (xd.seed ? ' · semilla: <code>' + esc(xd.seed) + '</code>' : '') + ' · ' + verLista(s.key, 'extra', xd.periodKey, '') + '</small></div>';
        h += '<p class="srt-p srt-muted">Cómo se calcula: al publicar la huella se congela la lista de tickets que pueden ganar (de anotados antes del cierre) y se publica su cantidad; el ganador es el ticket en la posición sha256(semilla + "|" + sorteo) mod esa cantidad. Todos los tickets de la lista tienen la misma chance. La huella sale 6 h después del cierre; la semilla, 48 h después de la publicación. Con "ver lista" podés bajar la lista congelada y tu teléfono comprueba que coincide con su huella.</p></div>';
        return h;
    }
    // Inscripción PASO A PASO (#1138-i): cada paso con qué hacer y su botón; lo que ya cumple queda tildado; barra de progreso y botón final.
    function joinBlock(s) {
        const me = s.me || {}, ck = me.checks || {}, req = (_data && _data.requirements) || {};
        if (me.joined) return '<div class="srt-reg">✅ Ya estás anotado en el ' + esc(s.title) + '<small> · desde el ' + esc(fday(me.joinedAt)) + '. Ahora cargá y jugá: tus apuestas suman tickets y puntos solas.</small></div>';
        if (s.comingSoon) return comingSoonBlock(s);
        const steps = [];
        const add = (k, ok, ico, title, how, btn) => { if (!req[k]) return; steps.push({ ok: !!ok, ico, title, how, btn: btn || '' }); };
        const B = (txt, js) => '<button type="button" class="srt-st-btn" onclick="' + js + '">' + txt + '</button>';
        add('app', ck.app, '📲', 'Instalá la app', 'Tocá el botón y elegí <b>"Instalar"</b> o <b>"Agregar a pantalla de inicio"</b>. Después abrí la app desde el ícono nuevo de tu teléfono.', B('📲 Instalar la app', 'VIP.sorteos.step(\'app\')'));
        add('notif', ck.notif, '🔔', 'Activá las notificaciones', 'Así te avisamos al toque si ganás. Tocá el botón y elegí <b>"Permitir"</b>.', B('🔔 Activar', 'VIP.sorteos.step(\'notif\')'));
        add('phone', ck.phone, '📱', 'Verificá tu número de celular', 'Te mandamos un código por SMS. Es para poder contactarte si ganás.', B('📱 Verificar mi celular', 'VIP.sorteos.step(\'phone\')'));
        add('deposit', ck.deposit, '💳', 'Hacé al menos una carga', 'Con <b>una sola carga</b> ya cumplís este paso.', B('💳 Cargar ahora', 'VIP.sorteos.step(\'deposit\')'));
        add('week', ck.week !== false, '⏳', 'Cuenta con 7 días', 'Se cumple <b>solo</b>, no tenés que hacer nada: es por seguridad, para que nadie se anote con una cuenta recién creada.', '');
        if (req.telegram) steps.push({ ok: !!ck.telegram, ico: '💬', title: 'Unite a nuestra Comunidad', how: 'Ahí anunciamos los ganadores. Unite y después <b>marcá la casilla</b> "Ya me uní".', btn: B('💬 Unirme a la Comunidad', 'VIP.sorteos.step(\'community\')') + '<label class="srt-st-ck"><input type="checkbox" id="srtTg_' + esc(s.key) + '"' + (ck.telegram ? ' checked' : '') + '> Ya me uní</label>', tg: true });
        const done = steps.filter((x) => x.ok).length, total = steps.length, miss = total - done;
        let n = 0;
        const li = steps.map((x) => { n++; return x.ok && !x.tg
            ? '<li class="srt-st ok"><span class="srt-st-n">✅</span><div class="srt-st-b"><b>' + x.ico + ' ' + x.title + '</b><small>Listo</small></div></li>'
            : '<li class="srt-st' + (x.ok ? ' ok' : '') + '"><span class="srt-st-n">' + (x.ok ? '✅' : n) + '</span><div class="srt-st-b"><b>' + x.ico + ' ' + x.title + '</b><small>' + x.how + '</small>' + (x.btn ? '<div class="srt-st-acts">' + x.btn + '</div>' : '') + '</div></li>'; }).join('');
        return '<div class="srt-join"><b class="srt-sj-t">📝 Cómo anotarte (es gratis)</b>' +
            (total ? '<div class="srt-sj-prog"><i style="width:' + Math.round(done / Math.max(1, total) * 100) + '%"></i></div><small class="srt-sj-sub">' + (miss ? 'Llevás <b>' + done + ' de ' + total + '</b>. Seguí los pasos en orden 👇 y al final tocá el botón verde.' : '¡Ya cumplís todo! Tocá el botón verde y quedás anotado.') + '</small><ol class="srt-st-list">' + li + '</ol>' : '') +
            '<button type="button" class="srt-btn srt-sj-go" onclick="VIP.sorteos.join(\'' + esc(s.key) + '\')">✅ Anotarme al ' + esc(s.title) + '</button>' +
            (total ? '<button type="button" class="srt-sj-re" onclick="VIP.sorteos.load()">↻ Ya hice un paso, revisar de nuevo</button>' : '') +
            '<small class="srt-sj-foot">Te anotás <b>una sola vez</b> y quedás adentro. Después, cada carga y cada apuesta te suman tickets y puntos solas.</small></div>';
    }
    function comingSoonBlock(s) {
        const o = list().find((x) => x.key !== s.key && !x.comingSoon);
        return '<div class="srt-soon"><b>🔜 PRÓXIMAMENTE</b><span>La inscripción a este sorteo abre pronto. Te avisamos apenas se pueda anotar.</span>' +
            (o ? '<button type="button" class="srt-btn" onclick="VIP.sorteos.open(\'' + esc(o.key) + '\')">Mientras tanto, anotate al ' + esc(o.title) + ' ›</button>' : '') + '</div>';
    }
    function strip(s) {
        const until = untilOf(s);
        const lbl = s.status === 'soon' ? '⏳ Empieza en <b data-cd-short="' + until + '">' + esc(cdShort(s.startsInMs)) + '</b>' : (s.status === 'live' ? '<em class="srt-live">● EN VIVO</em> · termina en <b data-cd-short="' + until + '">' + esc(cdShort(s.endsInMs)) + '</b>' : '🔒 Cerrado · ganadores el ' + esc(fday(s.revealAt || s.publishAt)));
        return '<div class="srt-strip"><span>' + lbl + '</span><small>Del ' + esc(fday(s.start)) + ' al ' + esc(fday(s.end)) + '</small></div>';
    }
    function termsToggle(s) { return '<div class="srt-sec srt-tc-sec"><button type="button" class="srt-tc-toggle" onclick="VIP.sorteos.terms(\'' + esc(s.key) + '\')"><span>📜 Bases y condiciones · ' + esc(s.title) + '</span><i>Ver ›</i></button></div>'; }
    function paintView(key) {
        const s = get(key); const b = _el('srtBody'), t = _el('srtTitle'); if (!b) return;
        if (!s) { b.innerHTML = '<div class="srt-note">' + (_data && _data.enabled === false ? 'Por ahora no hay sorteos activos.' : 'Este sorteo no está disponible.') + '</div>'; return; }
        if (t) t.textContent = s.emoji + ' ' + s.title;
        let h = tabs(s);
        if (s.comingSoon) { b.innerHTML = h + '<div class="srt-strip"><span>🔜 <b>PRÓXIMAMENTE</b></span></div>' + comingSoonBlock(s) + hero(s) + termsToggle(s); return; }
        h += strip(s);
        h += '<div class="srt-steps"><div><i>1</i><span><b>Anotate</b> gratis acá abajo</span></div><div><i>2</i><span><b>Cargá y jugá</b>: sumás tickets y puntos solo</span></div><div><i>3</i><span>El <b>' + esc(fday(s.revealAt || s.publishAt)) + '</b> sorteamos y te avisamos</span></div></div>';
        h += joinBlock(s);
        h += hero(s);
        h += '<details class="srt-more"><summary>📖 ¿Cómo se gana cada premio? <i>Ver ▾</i></summary><div class="srt-how"><div><i>🎟️</i><b>1° premio</b><span>Se sortea entre todos los tickets de los anotados. Más tickets, más chances; todos tienen alguna.</span></div><div><i>📊</i><b>2° y 3°</b><span>Para los dos anotados con más puntos al cierre.</span></div>' + (s.extra && s.extra.enabled ? '<div><i>🎁</i><b>' + esc(s.extra.title || 'SORTEO EXTRA') + '</b><span>' + num(s.extra.winners) + ' premios de ' + money(s.extra.amount) + ' al azar entre los que hacen ' + num(s.extra.minDeposits) + ' cargas o más. Se acreditan en tu saldo.</span></div>' : '') + '</div></details>';
        h += ticketsBlock(s);
        h += '<details class="srt-more"><summary>🧮 ¿Cómo sumo puntos y cómo se sortea? <i>Ver ▾</i></summary><div class="srt-sec"><h3>🧮 Cómo sumás puntos</h3><ul class="srt-rules"><li>🎰 <b>' + (s.rules.pts / (s.rules.ptsPer / 1000)).toLocaleString('es-AR') + ' punto</b> por cada <b>$1.000</b> apostados con plata real · cuentan hasta <b>' + money(s.rules.dayCapArs) + '</b> por día</li><li>📅 <b>+' + num(s.rules.dayDepositPts) + ' pts</b> por cada día que cargás ' + money(s.rules.dayDepositMin) + ' o más</li><li>🗓️ <b>+' + num(s.rules.weekPts) + ' pts</b> por cada semana con ' + num(s.rules.weekActiveDays) + ' días con carga</li><li>🎁 Los bonos y regalos no suman: cuenta la parte de lo apostado proporcional a tus cargas reales</li></ul><p class="srt-p srt-muted">El techo diario hace que jugar seguido valga más que una sola noche fuerte.</p></div>' + drawsBlock(s) + '</details>';
        h += rankingBlock(s);
        h += termsToggle(s);
        b.innerHTML = h; try { b.scrollTop = 0; } catch (_) {}
    }
    // Botones de los pasos de la inscripción (cada uno abre la parte de la app que corresponde).
    function step(k) {
        try {
            if (k === 'app') { close(); if (VIP.appTest && VIP.appTest.doInstall) VIP.appTest.doInstall(); else if (VIP.roulette && VIP.roulette.showInstallGuide) VIP.roulette.showInstallGuide(); return; }
            if (k === 'notif') { if (VIP.appTest && VIP.appTest.activateNotifs) VIP.appTest.activateNotifs(); else if (VIP.notifications && VIP.notifications.requestNotificationPermission) VIP.notifications.requestNotificationPermission(); setTimeout(load, 4000); return; }
            if (k === 'phone') { close(); try { _el('verifyPhoneStep1').style.display = ''; _el('verifyPhoneStep2').style.display = 'none'; } catch (_) {} VIP.ui.showModal('verifyPhoneModal'); return; }
            if (k === 'deposit') { close(); if (VIP.ui.loadAndShowCBU) VIP.ui.loadAndShowCBU(); else VIP.ui.showModal('cbuModal'); return; } // en esta app se carga pidiendo el CBU
            if (k === 'community') { const u = _data && _data.communityUrl; if (!u) { toast('Todavía no hay un link de la Comunidad cargado. Pedilo por el chat.', 'info'); return; } window.open(u, '_blank', 'noopener'); return; }
        } catch (_) {}
    }
    async function join(key) {
        const tok = VIP.state && VIP.state.currentToken; if (!tok) return;
        const cb = _el('srtTg_' + key); const community = cb ? !!cb.checked : false;
        try {
            const r = await fetch(VIP.config.API_URL + '/api/sorteos/' + encodeURIComponent(key) + '/join', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok }, body: JSON.stringify({ telegram: community }) });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) { toast(j.error || 'No se pudo anotar', 'error'); return; }
            toast('🏆 ¡Listo! Ya estás anotado. Tus apuestas suman tickets y puntos.', 'success'); await load();
        } catch (_) { toast('Sin conexión. Probá de nuevo.', 'error'); }
    }
    // #271c: "ver lista" — baja la lista congelada (de a páginas) y comprueba en el teléfono que su sha256 coincide con la huella publicada.
    function verLista(key, kind, pk, date) { if (!pk) return ''; return '<a href="#" class="srt-draw-l" onclick="VIP.sorteos.frozen(\'' + esc(key) + '\',\'' + esc(kind || 'main') + '\',\'' + esc(pk) + '\',\'' + esc(date || '') + '\');return false">ver lista</a>'; }
    async function frozen(key, kind, pk, date) {
        const tok = VIP.state && VIP.state.currentToken; if (!tok) return; _ensureModal();
        const box = _el('srtTermsBody'), lay = _el('srtTerms'); if (!box || !lay) return;
        box.innerHTML = '<div class="srt-note">Cargando la lista…</div>'; lay.hidden = false;
        try {
            let all = [], head = null;
            for (let page = 0; page < 60; page++) {
                const r = await fetch(VIP.config.API_URL + '/api/sorteos/' + encodeURIComponent(key) + '/frozen?kind=' + encodeURIComponent(kind) + '&periodKey=' + encodeURIComponent(pk) + (date ? '&date=' + encodeURIComponent(date) : '') + '&page=' + page, { headers: { 'Authorization': 'Bearer ' + tok } });
                const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'No se pudo cargar la lista');
                head = j; all = all.concat(j.items || []); if (page + 1 >= (Number(j.pages) || 0)) break;
            }
            const plain = kind === 'extra' ? all.map((x) => x.id) : all; let ok = null;
            try { const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(plain.map(String).join(','))); ok = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('') === head.eligHash; } catch (_) {}
            const MAX = 3000; const shown = all.slice(0, MAX);
            box.innerHTML = '<h2>🧾 Lista congelada · ' + num(head.count) + (kind === 'extra' ? ' participantes' : ' tickets') + '</h2><p class="srt-p srt-muted">Huella de la lista (sha256): <code>' + esc(head.eligHash || '') + '</code><br>' + (ok === true ? '✔ Tu teléfono calculó la misma huella: la lista es la publicada.' : ok === false ? '⚠️ La huella calculada no coincide.' : '') + '</p>' +
                '<div class="srt-frozen">' + (kind === 'extra' ? shown.map((x, i) => '<span' + (x.me ? ' class="me"' : '') + '>' + (i + 1) + '. ' + esc(x.name) + ' <code>' + esc(x.id) + '</code></span>') : shown.map((n) => '<span>#' + String(n).padStart(5, '0') + '</span>')).join('') + '</div>' + (all.length > MAX ? '<p class="srt-p srt-muted">Mostrando los primeros ' + num(MAX) + ' de ' + num(all.length) + '.</p>' : '');
            try { box.scrollTop = 0; } catch (_) {}
        } catch (e) { box.innerHTML = '<div class="srt-note">' + esc(e.message) + '</div>'; }
    }
    function terms(key) {
        const s = get(key || _open); if (!s) return; _ensureModal();
        const box = _el('srtTermsBody'), lay = _el('srtTerms'); if (!box || !lay) return;
        box.innerHTML = '<h2>📜 Bases y condiciones · ' + esc(s.title) + '</h2><ol class="srt-tc">' + (s.terms || []).map((x) => '<li><b>' + esc(x.t) + ':</b> ' + esc(x.d) + '</li>').join('') + '</ol>';
        lay.hidden = false; try { box.scrollTop = 0; } catch (_) {}
    }
    function termsClose() { const lay = _el('srtTerms'); if (lay) lay.hidden = true; }
    // Push con /?open=sorteos (al entrar por la notificación o, con la app abierta, por el aviso del service worker).
    function _deepLink() {
        try { if (/[?&]open=sorteos\b/.test(location.search)) { try { history.replaceState(null, '', location.pathname); } catch (_) {} _pendingOpen = true; } } catch (_) {}
        try { if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', (e) => { const d = e && e.data; if (d && d.type === 'vip-open' && /[?&]open=sorteos\b/.test(String(d.url || ''))) { _pendingOpen = true; load(); } }); } catch (_) {}
    }
    let _inited = false;
    function init() {
        if (_inited) { load(); return; } _inited = true;
        _deepLink(); load(); clearInterval(_poll); _poll = setInterval(() => { if (!document.hidden) load(); }, 5 * 60 * 1000);
        try { document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); }); } catch (_) {}
    }
    VIP.sorteos = { init, load, open, close, join, step, terms, termsClose, frozen };
})();
