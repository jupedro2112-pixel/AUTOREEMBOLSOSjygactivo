
/**
 * Service Worker para Admin Panel - Sala de Juegos
 * Maneja notificaciones push y caché de la app
 *
 * IMPORTANTE: Incrementar CACHE_VERSION en cada deploy para forzar
 * la invalidación del caché en dispositivos con la app instalada.
 */

// ============================================
// FIREBASE CLOUD MESSAGING — handler de background del panel admin.
// Sin esto, los push al admin con la app cerrada no se mostraban (este SW
// no importaba el SDK y no había handler de background).
// ============================================
try {
    importScripts('/lib/firebase/9.1.2/firebase-app-compat.js');
    importScripts('/lib/firebase/9.1.2/firebase-messaging-compat.js');
} catch (localImportErr) {
    console.warn('[SW-Admin] Firebase SDK local no disponible, cayendo a gstatic:', localImportErr && localImportErr.message);
    importScripts('https://www.gstatic.com/firebasejs/9.1.2/firebase-app-compat.js');
    importScripts('https://www.gstatic.com/firebasejs/9.1.2/firebase-messaging-compat.js');
}

const firebaseConfig = {
    apiKey: "AIzaSyAjZuVIxNY-SrnihkyNVupZ8AhXX6qxAxY",
    authDomain: "saladejuegos-673fa.firebaseapp.com",
    projectId: "saladejuegos-673fa",
    storageBucket: "saladejuegos-673fa.firebasestorage.app",
    messagingSenderId: "553123191180",
    appId: "1:553123191180:web:277eb460ef78dab8525ea9",
    measurementId: "G-3ZJRT0NCTE"
};
firebase.initializeApp(firebaseConfig);
const messaging = firebase.messaging();

// Bump this version with every deploy so the admin PWA always loads fresh code.
const CACHE_VERSION = 'v148'; // v142: #252b esperar el comprobante · v141: ajustes de la auditoría (#260z) · v140: tilde 'que conteste sola lo que ya domina' + columna (#260y) · v139: lista del bot con quién aceptó / editó / rechazó y qué contestó el cliente (#260x) · v138: soporte con IA ya no silencia a nadie (se quitó la opción) · v137: 'leer las charlas ahora' corre de fondo (#260t) · v136: manual del bot con datos confirmados / en observación (#260s) · v135: soporte con IA — 📖 manual que el bot arma solo (#260r) · v134: sugerencia de CBU enviada ⇒ cierra el chat (#260q) · v133: botón CBU — no se repite si otro agente lo mandó hace segundos (#261) · v132: modo PROPONER — avisa si una sugerencia no salió · v131: modo PROPONER — correcciones de la auditoría · v130: modo PROPONER — una sugerencia la envía UN solo agente · v129: modo PROPONER — avisa por qué le deja el chat al agente y cierra el chat al aceptar · v128: soporte con IA — modo PROPONER (respuesta sugerida en el chat) · v127: soporte con IA — la lista abre en 'Lo que aprendió solo' · v126: soporte con IA — CBU, no sabe, aprobadas solas · v125: aprobación automática de lo aprendido · v124: probar el bot con lo escrito en el formulario · v123: 🤖 Soporte con IA · v122: mudanza — usuario que no existía en la vieja · v121: mudanza — texto de la tilde de usuarios nuevos · v120: mudanza — nombres con punto · v119: 👥 quiénes usan el mismo comprobante en varias apps · v118: registro compartido: 'Soltar' dice el motivo real y el texto de duda se lee entero (#251e) · v117: asignar una carga EN DUDA pide verificar y forzar (#253b) · v116: correcciones de la auditoría (#251b/#251c) · v115: 🔗 Registro compartido entre apps en 🏛️ Bancos (#251) y ⚡ Carga sin comprobante en COMANDOS (#252), apagados de fábrica · v114: llave 'Pedir solo el comprobante completo' en 🧩 Funciones nuevas (#250) · v113: 🔌 CBU por DNI y PEPEPAY se prenden en 🏛️ Bancos — Configuración (tarjeta 🪪 movida de COMANDOS) (#245) · v112: 🪪 CBU por DNI — hasta 3 cuentas especiales con tope diario / mensual y rotación (#244) · v111: 🟢 PEPEPAY — tercer banco con API en 🏛️ Bancos — Configuración (llave apagada de fábrica, etapa 1: solo cargas entrantes) (#243) · v110: 🪪 CBU por DNI #242d (la recorrida cortada muestra el motivo) · v109: 🪪 CBU por DNI — tarjeta en COMANDOS, cartel "🏦 CBU ESPECIAL" en el chat y distintivo en Usuarios (#242) · v107: 📽️ Historias — 🎚️ tope del bono de historia configurable (de fábrica 30, de 1 a 100, solo admin general) (#241) · v106: correcciones de la auditoría del Centro de avisos / Piloto (registro del corte). v105: 🧭 Centro de avisos + 📏 Revisión semanal y 🤖 Piloto automático en Cronograma (apagados de fábrica, solo admin general) (#238/#239) · v104: Historias — pausar una historia con bono cierra el bono para siempre (aviso en el confirm) (#237b) · v103: 📽️ Historias y 📖 Cronograma historias (apagadas de fábrica, solo admin general) (#237) · v102: ruleta — "Reiniciar ruleta" conserva los giros con premio en plata pagado / en curso / para verificar y avisa cuántos · v101: 🔗 link de acceso para depositor y publicistas (llave 'Link de acceso para el equipo' en 🧩 Funciones nuevas, apagada de fábrica; "🔗 Link" en Mis usuarios) + 🎰 Ruleta: interruptor 'Ruleta diaria ACTIVADA', 'Exigir la app' y 'Reiniciar ruleta para un usuario' (#234/#235) · v100: Alertas — re-marcar 'legítimo' desde el filtro conserva lo visto; Datos IA — 'día al azar' dentro del rango (#232/#233, 2ª auditoría) · v99: correcciones de la auditoría de #232/#233 (filtro "Marcados legítimos", un solo cálculo al abrir Datos IA). v98: 🚨 Alertas de estafa y 🧠 Datos IA (secciones nuevas, apagadas de fábrica; solo admin general) + sus dos llaves en 🧩 Funciones nuevas y 🔒 Clave de Datos IA en COMANDOS (#232/#233) · v97: COMANDOS → 👤 Registro de clientes (abierto / sólo con invitación) y llave 'Notificaciones automáticas de siempre' en 🧩 Funciones nuevas (#231) · v96: 🚚 Mudanza — textos propios de la revisión 'RESOLVER A MANO' y sospechosas 'débil con monto' / ya resueltas a mano (#226, auditoría) · v95: 🚚 Mudanza — contador de atención en el menú, botones de la tabla sin el usuario dentro del onclick, confirmación extra al responder 'NO se hizo' con el saldo ya bajado, 🔥 premios de fueguito frenados, 🔎 mudanzas para mirar y 🕵️ sospechosas (#226) · v94: Sorteos #225c ("Recalcular" actualiza sólo el renglón del motor, avisos escapados) · v93: Sorteos #225b (pago: avisos de plataforma / pago doble, "No entró" con espera; recalcular en segundo plano; diagnóstico de la cola) · v92: 🏆 Sorteos + 🧩 Funciones nuevas en COMANDOS (#225, réplica #271 de BUFFALOGIROX) · // v91: v91: carga manual con bono ambiguo → 'NO lo repitas' + toast con el bono real (#224b) · // v90: bono general de carga (#224, réplica #267/#268/#270 de BUFFALOGIROX) · // v89: correcciones de la auditoría del #223 (aviso 'SALIÓ POR', cuentas sin webhook marcadas) // v88: ¿de qué CUENTA salen los retiros? (en uso / fija / la de más saldo), saldos por cuenta y botón 🏦 Elegir cuenta en cada retiro (#223) // v87: regalo a un jugador con bono activo → UNIFICAR / bono sin rollover / depósito (COMANDOS → Rollover de regalos y bonos) + tarjetas 'Regalos que jugaygana.io muestra como Carga' y 'Bonos anteriores unificados' en Transacciones (#222, réplica #236–#239 de CARGASGIROXactivo) // v86: cartel del retiro con VERIFICANDO / EN PROCESO / FALLADO (#221) // v85: anti pago doble entre cuentas/bancos, cartel de pago con banco y cuenta, sacar una cuenta de la rotación (#219) // v83: rotación en vueltas cuando todas las cuentas llegan al tope del día (#216) // v82: la IA del aprendizaje ya no pregunta salvo que se prenda (#215) // v81: botones del retiro: Pagar / Pagar nuevamente · Pagar con otro banco · Ya lo pagué por fuera (#214) // v80: destino elegible en la rotación + pagar un retiro por el otro banco desde el chat (#213) // v79: últimas fechas del panel a hora Argentina y reloj de 24 hs (#211) // v78: fuera los carteles de 'URL de desarrollo' de Finpro (#209) // v77: barra única en 🏦 Banco con las cuentas de los dos bancos (#208) // v76: 🔁 rotación automática de cuentas de banco por caída o por tope (#207) // v75: la fecha de la tabla de 🚚 Mudanza en hora Argentina (#206) // v74: 🔒 rollover por tipo de regalo en COMANDOS (#205) // v73: Finpro como segundo banco con hasta 3 cuentas + 🏦 Bancos automáticos (cargas / retiros / cuenta que ve el cliente) (#202) // v72: mudanza blindada: residuos automáticos, retiro dudoso que se verifica solo (#201) // v71: recuadro 🚚 MUDADO en chat y usuarios (#199) // v70: cerrar la cuenta vieja de JUGAYGANA al mudar (#198) // v69: sección 🚚 Mudanza a jugaygana.io (#197) // v68: sección propia 🏛️ Bancos — Configuración debajo de COMANDOS con todo lo de bancos (#195, réplica #224 de CARGASGIROXactivo) // v67: hasta 3 cuentas hgcash con cuenta ACTIVA rotable con un botón, cargas automáticas por todas/solo la en uso y pausa por cuenta (#194, réplica #223/#223b de CARGASGIROXactivo) // v66: logo AUTOREEMBOLSOS nuevo (íconos, favicon, login) (#192) // v65: programar desde 'Redactar notificación' + calendario con TODAS las notificaciones (avisos push, lotes a mano, plantillas automáticas) (#191) // v64: 📅 Cronograma: campañas programadas, calendario mensual, tandas, rangos de días/fechas y comparativo semanal (#190) // v63: tope propio por lote (% completo hasta $X + Y% del resto) (#189) // v62: toda fecha/hora del panel en hora Argentina, sin depender del reloj de la PC (#188) // v61: hora del lote en hora Argentina en el historial (#187) // v60: fichas de lote SIEMPRE con reclamo, sin tilde 'directo' (#183) // v59: el secreto hgcash de AWS ya no se acepta si hay uno en el panel (#182). v58: credenciales hgcash y reenvío de webhooks desde el panel (#181, espec #320/#326 del hermano) // v57: stats de ruleta con el formato del hermano (% extra aplicados / $ bono por % extra / % aplic. por día / % PENDIENTE en historial) (#180) // v56: ruleta: premios en bono (salieron / usados / activos / vencidos) en stats, por día, por premio e historial (#180) // v55: ruleta diaria: cargas mínimas en N días editables (#179) // v54: fichas de lote con RECLAMO (tilde directo, resumen reclamaron/sin reclamar) (#177) // v53: ranking de mejores referidores + netwin por referido en el detalle (#175) // v52: actividad y evolución de referidos para el admin (activos, nuevos 7/30d, mes a mes) (#174) // v51: lote con horas para usar el bono tras canjear + resumen canjeó/cargó/venció (#173) // v50: tope del % de lote en el cartel (#172) // v49: niveles de % de comisión por referidos activos (#171) // v48: % de comisión de referidos editable (#169) // v47: premios por cantidad de referidos (#168) // v46: cartel BONO PENDIENTE con la regla completa (#167) // v45: bono app automático también en carga manual (#165) // v44: cartel del bono app explica tope + % excedente (#164) // v43: premios de ruleta editables + tope del bono 100% (#164) // v42: rangos de reembolso con % por tipo (#163) // v41: archivar TODAS las pendientes y arrancar de 0 // v40: archivo masivo de pendientes viejos + hora/gracia del cierre + arrastre (#157) // v39: cupo por día del aprendizaje (#156) // v38: sección 🏦 Banco (bandeja en vivo, bajadas, cierre diario) + origen en Depositar (#155) // v37: card Soporte del login movida a COMANDOS (#153) // v36: aviso multicuenta por banco en modal de depósito + 🏦 en fraud banner (#152) // v32: Contexto aprendido (aprendizaje diario con confirmación) — #146
const CACHE_NAME = 'admin-sala-' + CACHE_VERSION;

// Only pre-cache stable assets (icons rarely change).
const PRECACHE_URLS = [
    '/icons/icon-192x192.png',
    '/icons/icon-512x512.png'
];

// Main admin files that must always be fetched fresh from the network after a
// redeploy so admins never run stale admin.js code.
function isNetworkFirst(url) {
    return (
        url.includes('/adminprivado2026/') ||
        url.includes('admin.js') ||
        url.includes('admin.css') ||
        url.includes('manifest.json')
    );
}

// Verifica si una URL pertenece a Cloudflare u otros dominios de seguridad
// que NUNCA deben pasar por el caché del SW.
function isCloudflareOrSecurityUrl(url) {
    try {
        const parsed = new URL(url);
        return (
            parsed.hostname === 'challenges.cloudflare.com' ||
            parsed.hostname.endsWith('.cloudflare.com') ||
            parsed.pathname.startsWith('/cdn-cgi/')
        );
    } catch (e) {
        return false;
    }
}

// Instalación del Service Worker
self.addEventListener('install', (event) => {
    console.log('[SW-Admin] Instalando Service Worker', CACHE_VERSION);
    
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => {
                console.log('[SW-Admin] Pre-cacheando recursos estables');
                return cache.addAll(PRECACHE_URLS);
            })
            .catch((err) => {
                console.log('[SW-Admin] Error al pre-cachear:', err);
            })
    );
    
    self.skipWaiting();
});

// Activación del Service Worker
self.addEventListener('activate', (event) => {
    console.log('[SW-Admin] Service Worker activado', CACHE_VERSION);
    
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    if (cacheName !== CACHE_NAME) {
                        console.log('[SW-Admin] Eliminando cache antiguo:', cacheName);
                        return caches.delete(cacheName);
                    }
                })
            );
        })
    );
    
    self.clients.claim();
});

// Interceptar fetch requests
self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') {
        return;
    }

    const url = event.request.url;

    // CLOUDFLARE FIX: nunca interceptar navigation requests.
    // Igual que en firebase-messaging-sw.js: si el SW intercepta una
    // navegación y Cloudflare redirige a challenges.cloudflare.com,
    // el challenge falla porque la respuesta se sirve en el contexto URL
    // incorrecto. Dejando pasar las navegaciones, el challenge se resuelve
    // correctamente y la pantalla de "red incompatible" desaparece.
    if (event.request.mode === 'navigate') {
        console.log('[SW-Admin] Navigation request - pasando al navegador nativo:', url);
        return;
    }

    // Excluir URLs de Cloudflare y seguridad.
    if (isCloudflareOrSecurityUrl(url)) {
        console.log('[SW-Admin] URL de seguridad excluida del caché:', url);
        return;
    }

    if (url.includes('/api/') || 
        url.includes('/socket.io/')) {
        return;
    }

    if (isNetworkFirst(url)) {
        // Network-first con `cache: 'no-store'`: ignora el caché HTTP del
        // navegador para que admin.js / index.html / admin.css siempre lleguen
        // frescos del servidor tras un deploy (el caché del SW queda solo como
        // respaldo offline).
        event.respondWith(
            fetch(event.request, { cache: 'no-store' })
                .then((response) => {
                    if (response && response.status === 200 && response.type === 'basic') {
                        // Only cache same-origin ('basic') responses.
                        // Opaque cross-origin responses are excluded intentionally
                        // to avoid caching errors or security issues.
                        const responseToCache = response.clone();
                        caches.open(CACHE_NAME).then((cache) => {
                            cache.put(event.request, responseToCache);
                        });
                    }
                    return response;
                })
                .catch(() => {
                    console.log('[SW-Admin] Red no disponible, buscando en caché:', url);
                    return caches.match(event.request);
                })
        );
    } else {
        // Cache-first for icons and other stable assets.
        event.respondWith(
            caches.match(event.request)
                .then((response) => {
                    if (response) {
                        return response;
                    }
                    return fetch(event.request)
                        .then((networkResponse) => {
                            if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
                                return networkResponse;
                            }
                            const responseToCache = networkResponse.clone();
                            caches.open(CACHE_NAME)
                                .then((cache) => {
                                    cache.put(event.request, responseToCache);
                                });
                            return networkResponse;
                        });
                })
                .catch(() => undefined)
        );
    }
});

// Notificaciones en background del panel admin (FCM SDK). Cuando el admin
// tiene la app cerrada, FCM entrega el mensaje acá y se muestra la notif.
messaging.onBackgroundMessage((payload) => {
    console.log('[SW-Admin] Notificación en background:', payload);
    const notif = (payload && payload.notification) || {};
    const webNotif = (payload && payload.webpush && payload.webpush.notification) || {};
    const data = (payload && payload.data) || {};
    const title = notif.title || webNotif.title || 'Panel Admin';
    const body = notif.body || webNotif.body || 'Tenés una notificación nueva';
    const icon = notif.icon || webNotif.icon || '/icons/icon-192x192.png';
    return self.registration.showNotification(title, {
        body: body,
        icon: icon,
        badge: '/icons/icon-192x192.png',
        tag: data.tag || 'admin-notification',
        data: data,
        vibrate: [200, 100, 200]
    });
});

// Manejar click en notificación
self.addEventListener('notificationclick', (event) => {
    console.log('[SW-Admin] Click en notificación:', event);
    
    event.notification.close();
    
    const notificationData = event.notification.data;
    let url = '/adminprivado2026/';
    
    if (notificationData && notificationData.url) {
        url = notificationData.url;
    }
    
    if (event.action === 'close') {
        return;
    }
    
    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true })
            .then((clientList) => {
                for (const client of clientList) {
                    if (client.url.includes('/adminprivado2026/') && 'focus' in client) {
                        return client.focus();
                    }
                }
                if (clients.openWindow) {
                    return clients.openWindow(url);
                }
            })
    );
});

// Escuchar mensajes desde la app
self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
    // NOTA: el handler SHOW_NOTIFICATION fue removido junto con el handler
    // 'push' manual. La app admin no postMessage-ea al SW para mostrar
    // notificaciones; usa el SDK FCM (background) o muestra UI in-app
    // (foreground). Este listener solo gestiona SKIP_WAITING.
});

console.log('[SW-Admin] Service Worker cargado', CACHE_VERSION);

