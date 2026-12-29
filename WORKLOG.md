# WORKLOG — Estado vivo del proyecto

> Se actualiza tras cada cambio significativo (ver regla en `CLAUDE.md`). El detalle
> commit por commit está en `git log --oneline`. Esto captura decisiones, umbrales de
> negocio y pendientes que NO se ven leyendo el código.
>
> **Última actualización: 2026-12-18**

## Sesión 2026-12-16

### #259 Alta desde el panel: un nombre con punto se PRUEBA en jugaygana.io (2026-12-18)

El owner creó `probando.santi` desde el panel y vio el cartel "entre 3 y 18 caracteres…": era un chequeo LOCAL (no se le preguntaba a la
plataforma). Pidió "que haga la prueba y vea que rechaza". `_staffCreateOnPartner` ahora manda igual a jugaygana.io un nombre fuera de la regla
(letras, números, `_`, `.`, `-`, 3–30; `createPlatformUser({ loose:true })`) y muestra SU respuesta ("jugaygana.io rechazó crear ese usuario
(probado recién): …"); si la plataforma lo acepta, se crea. Solo se corta acá lo que ni se puede mandar (espacios, símbolos). Deja una línea en
el log. El registro PÚBLICO del cliente sigue con la regla estricta local (no se tocó). No toca el motor. Test: `node scripts/test-staff-create-partner.js` (24 OK).
Sin auditor (cambio de 3 líneas en un alta que ya cortaba ante cualquier rechazo de la plataforma).

### #260 🤖 Soporte con IA — PILOTO en esta app (2026-12-19) — APAGADO de fábrica

Owner: replicar la atención con IA de PICAROJA (#1042) en los demás equipos (menos SANTINOGANAMOS). Antes se analizó con sus números
(PICAROJA: ~100 respuestas / día, ~10% pasa a un agente, US$ 1,57 en el mes; sin prueba de que suba la venta) y se acordó un PILOTO en
AUTOREEMBOLSOS: "que vaya aprendiendo con los chats de los agentes y después de una semana tenga la base para mandarse solo; que cuando no
sepa derive a una persona; que el cliente no sepa que es un bot, que tarde unos segundos y aparezca escribiendo".
- No es una copia: PICAROJA tiene un canal de Soporte aparte y todo por botones; acá hay UN chat donde se hace todo. Se adaptó.
- Llave `supportBot` (COMANDOS → 🧩 Funciones nuevas). Prendida nace en **modo APRENDIZAJE**: no le escribe a nadie; por cada texto de un
  cliente anota qué habría contestado (`SupportBotLog`) y, cuando un agente contesta, guarda el par como candidato PARA APROBAR.
- **Modo RESPONDER** (lo elige el admin general en 🤖 Soporte con IA): contesta con "escribiendo…" y demora (base 5–10 s + extra por largo),
  firmado con un nombre configurable. Orden: reclamo / plata ⇒ persona (sin IA) · aprendida aprobada (sin IA) · IA (Haiku 5.5, misma clave
  de la IA de comprobantes). No se mete si: el chat no está en Abiertos, una persona escribió en las últimas 2 h, mandó una imagen hace
  menos de 30 min, ya pasó a una persona hace menos de 60 min, o está silenciado. Pase a una persona = nota interna 🤖➡️👤 + una frase
  (`/sys_bot_handoff`) y el chat queda ABIERTO. Si lo resolvió el bot, el chat se cierra (tilde `closeOnReply`).
- Límites: nunca toca plata; nunca escribe CBU, links, teléfonos ni @ (`textIsSafe`, también al aprobar); si le preguntan EN SERIO si es
  un bot no lo niega (dice que es la asistente del equipo y pasa a una persona) — el owner pidió "que el cliente no sepa" y se le avisó este límite.
- Mudanza: a la IA se le pasa, por cliente, si se está mudando o se mudó hace menos de 7 días; en una app sin mudanza no aparece.
- Panel: configuración, "Probar", respuestas aprendidas (aprobar / editar / descartar / cargar a mano), comparación bot ↔ agente, 14 días
  de números con el costo. Solo admin general.
- **Auditoría (antes de subir) — corregido:** una aprendida ya no se dispara por UNA palabra en común ("ya cargué y nada" recibía la
  respuesta de "cómo cargar"): hacen falta 2 y se sacaron de las palabras vacías las que cambian el sentido (como, ya, me, cuando…);
  más reclamos reconocidos (no me deja, dónde está mi…, cuándo me pagan, ya transferí, hablar con alguien, "??"). En Responder NO se mete
  si hay un comprobante esperando, un retiro sin terminar, una imagen de las últimas 24 h que nadie atendió y sin carga después, o un
  pase a una persona que nadie atendió (`_sbPendingForHuman`). El bot NO es un agente para la auditoría de atención ni la encuesta
  (`_isAgentMsg`) y su frase de espera no cuenta como respuesta. Al cliente no le viaja la marca del bot (`_sbPublicMsg`: socket y GET de
  mensajes). Toda respuesta frena el reloj de demora. Topes de IA: por día (`dailyAiMax`, 3.000) y 15 por cliente por hora. Cola para
  aprobar: 500 como mucho; a una aprobada no se le suman formas de preguntar solas. `textIsSafe` también frena "palabra.palabra" (alias,
  links cortos). Prender la llave vuelve SIEMPRE a aprendizaje. Lo corregido NO volvió a pasar por auditor.
- **#260b (primera prueba real del owner, 19/12):** la IA contestó "¡Hola! Soy Soporte, ¿en qué te puedo ayudar?" — sonaba a robot. El
  pedido ahora dice: hablar como una persona común, sin frases de call center, NO presentarse ni decir el nombre salvo que pregunten con
  quién hablan; sin nombre cargado (o "Soporte") no tiene nombre propio. "Probar" usa el nombre / IA / texto extra escritos en el
  formulario aunque no estén guardados (el owner había escrito "Carla" sin guardar). Confirmado: la llamada a la IA real funciona.
- **#260c APROBACIÓN AUTOMÁTICA (pedido del owner 19/12: "quiero que corra solo, no chequear… que aprenda netamente con las respuestas
  del agente").** Tilde nueva en 🤖 Soporte con IA → "Aprobar solo lo aprendido" (`Config['supportBot'].autoApprove`, APAGADA de
  fábrica, pide confirmación). Con ella: una candidata pendiente de un AGENTE cuya pregunta apareció 2 veces (`SB_AUTO_MIN_COUNT`) va
  UNA vez a `supportBot.judgeLearned` (la IA decide si sirve para CUALQUIER cliente y devuelve el texto listo); si aprueba y pasa
  `learnIsSafe` + no es reclamo ⇒ `approved` (`reviewedBy:'revisión automática (IA)'`, `autoNote`). Lo que propone la IA (`source:'ai'`)
  nunca se aprueba solo; la respuesta de un agente reemplaza a una pendiente de la IA o a una que la revisión descartó (hasta 5 veces).
  Cola llena con la tilde: se borran las 50 pendientes más viejas. Las 15 aprobadas más usadas viajan además a la IA como "así contesta
  el equipo" (`_sbFacts.teamAnswers`). Riesgo que el owner aceptó: nadie controla lo que se aprueba; el freno es la IA + los filtros.
  NO auditado todavía al subirlo.
- **#260d (19/12) — auditoría del #260c corregida + "que aprenda al límite" + CBU + "si no sabe, no contesta" (pedidos del owner).**
  Todo sigue naciendo en APRENDIZAJE: nada de esto le escribe a un cliente hasta que el owner pase a Responder.
  - *Aprobadas SOLAS = referencia, nunca literal* (`SupportBotLearned.auto`): `bestLearned` solo usa las aprobadas por una persona; las
    solas van a la IA como "así contestó el equipo preguntas parecidas" (`pickExamples`, hasta 12 por pregunta, como DATOS). Con eso se
    pudo bajar el disparo a la PRIMERA respuesta de un agente sin que un texto sin revisar salga tal cual.
  - *Revisión* (`judgeLearned`): cinturón `autoBeltOk` ANTES de gastar IA (alias / CBU / titular, claves, otro canal, promesas, "ya te…",
    hoy / mañana / minutos); recibe la charla; pregunta y respuesta entre etiquetas; no ve ejemplos ni textos del equipo; el texto
    aprobado es el del AGENTE (si la IA agrega palabras, vale el original); negativa / corte = no aprobada; hasta `SB_AUTO_TRIES` (2);
    presupuesto propio (300 / hora y deja de revisar al 60% del tope del día).
  - *Par pregunta–respuesta*: la respuesta vale para la ÚLTIMA pregunta del cliente (15 min) que el bot no contestó; mensajes seguidos
    del mismo agente (2 min) se juntan; se aprende una vez (`learnedAt`) cuando terminó de escribir (150 s). Nunca de un reclamo.
  - *CBU* (`_sbCbu`): si lo piden (`wantsCbu`, sin IA, o la IA marca `send_cbu`) manda el mensaje oficial `/sys_cbu` + el número, con
    `_cbuForUser` (#242). La IA no escribe ni ve el CBU. Se manda cada vez que lo pide (owner: "todo lo que el cliente pida se
    envía"); solo se saltea un pedido repetido en 10 s, como el botón. El chat queda abierto.
  - *No sabe* (`unknown`): no le escribe nada al cliente; nota interna, chat abierto, y aprende de lo que conteste la persona. La frase
    de espera queda solo para reclamos / plata.
  - Panel: filtro "Aprobadas SOLAS" y botón para devolverlas todas a pendiente (`/auto-reset`). Cola llena: solo se borran las ya
    descartadas por la revisión o las propuestas por la IA.
  - Lo de "comprobante ⇒ carga directa" NO se tocó: ya lo hace la app (carga automática); el bot no acredita nada.
  - Sin hacer: mejorar una aprobada sola cuando otro agente contesta mejor (se queda con la primera).
  - **Segunda auditoría (sobre 8bad9ed) — corregido:** `wantsCbu` solo dispara con un pedido inequívoco y NUNCA si el texto habla de
    retiro / cobro / otra cuenta / "no quiero" (mandaba el CBU de carga a quien pasaba su alias para un retiro); la PREGUNTA del
    cliente pasa su propio filtro antes de aprobarse (`AUTO_Q_BAD_RE`: sin `|`, `:`, números largos ni órdenes) y los ejemplos viajan
    sin esos separadores; `AUTO_BAD_RE` suma plazos ("24hs", "10 min"), promos / bono / %, plurales ("te regalamos"), ig / wp, pedir
    usuario / pin / documento, "listo, cargado"; el texto aprobado es SIEMPRE el del agente (la revisión no reescribe); un intento
    solo cuenta si la IA opinó; el par no se arma si el cliente mandó algo después de la pregunta; barrido cada 2 min de pares que un
    reinicio dejó sin aprender; `max_tokens` del juez 4000; las aprobadas por una persona se leen aparte de las solas; el filtro
    "Aprobadas" del panel ya no mezcla las solas. `textIsSafe` frena "al alias …", "cbu es …", "a la cuenta de …".
  - Sin corregir (bajo): el precio de caché de un modelo en `PRICES` (solo el costo mostrado, sin verificar); `pickExamples` trae
    ejemplos con una sola palabra en común; la configuración tiene 20–30 s de memoria en `_sbRun` (nunca un mensaje al cliente).
    Estas correcciones NO volvieron a pasar por auditor. Test: 144.
- Sin corregir (conocido): un agente que escribe en el mismo segundo que el bot produce dos respuestas; "escribiendo…" puede quedar pegado
  si el proceso muere justo ahí; los avisos `system` (p. ej. comisión de referidos) callan al bot 2 h de más; el informe de demoras
  muestra "Soporte con IA" como un agente.
- De paso: 3 tests viejos esperaban la PWA en v86 (quedó en v87 con el #257) → actualizados. `test-sorteos-server` "B3" falla también en
  una copia limpia de antes de este cambio (no es de #260).
- Test: `node scripts/test-support-bot.js` (81). Probado con dobles: NO contra la API real de la IA ni en un chat real.
- Plan del piloto: 1 semana en aprendizaje → aprobar lo aprendido → Responder → medir 2 semanas → recién ahí replicar (auditor antes).

### Estado de la mudanza al 2026-12-19
- #258, #259 y #259b DESPLEGADOS en producción (AWS) el 18/12.
- Los 18 frenados por punto en el nombre: el owner los creó A MANO en el panel de jugaygana.io y los mudó con "Mudar ahora" — todos mudados.
- Pedido a soporte de jugaygana.io (enviado por el owner, sin respuesta aún): que `POST /players` acepte el punto como su panel. Si lo
  habilitan no hay que tocar la app (`loose:true` ya manda el nombre tal cual).
- Sin respuesta del owner: el tope local de 30/min hacia jugaygana.io que se satura (`rate_limited_local`).

### #259b El rechazo por el punto ya no se confunde con "ese nombre ya está tomado" (2026-12-18)

Probado por el owner en producción: crear `prueba.santi` desde el panel dio "Ese nombre ya está tomado en jugaygana.io y la key de su equipo
no lo ve", y en el panel de jugaygana.io ese nombre NO existía. Causa: `girox.createPlatformUser` trataba TODO 422 del campo `username` como
`alreadyExists`; el rechazo por formato ("El usuario solo puede tener letras, números y guion bajo.") es también un 422 de `username`. Ahora
ese caso devuelve `code:'invalid_username', nameRejected:true` (sin `alreadyExists`) y el panel muestra el texto de la plataforma. Ante un
texto desconocido sigue siendo "ya existe" (lo más prudente: nadie vincula ni crea). Sin test directo del cliente (los 5 tests de alta /
mudanza siguen en verde). Medido el mismo día: el PANEL de jugaygana.io sí creó `prueba.santi2` (con punto); la API no.
#258 visto funcionando en producción: los 6 quedaron "👻 No existía en la JUGAYGANA vieja" y otros más.

### #258 Mudanza: el que NO existe en la JUGAYGANA vieja pasa directo a jugaygana.io (2026-12-18) — TOCA EL MOTOR

Con el proxy ya funcionando quedaron ~6 en "Falló: Usuario no encontrado" (`triMauro753`, `ignitejavier447`, `giroxmarcos932`…). En los logs,
ANTES de la caída, la vieja contestaba para ellos `{"success":false,"error":{"code":93,"message":"no users found"}}`: usuarios de la app que
nunca se crearon ahí (alta del panel `POST /api/admin/users`, que no sincronizaba; se creaban recién en su primera carga). Owner: "si no
existen en el viejo, que muden a la nueva directo".
- `jugaygana.lookupUserOrError` devuelve `explicit` junto a `not_found`: true solo con el code 93 / "no users found", o con una lista real de
  OTROS usuarios (1–49 filas completas) que no lo trae. Lista vacía, formato raro, otro error, página llena, fila sin id ⇒ false.
- `platform.js` paso 3: si la lectura de saldo falla SIN `transient`, no hay memoria de retiro dudoso, no hay rastro local de vida en la vieja
  (`_oldLifeEvidence`: `jugayganaUserId`, saldo viejo en el libro, o una Transaction de carga / retiro; si no se puede mirar = hay rastro) y
  `_oldConfirmsAbsent` da dos `not_found` explícitos separados 1,5 s ⇒ se muda con $0 por el camino de siempre. Libro: `oldAbsent:true` +
  `oldLocked:true` (no hay cuenta que cerrar). Panel: "👻 No existía en la JUGAYGANA vieja".
- Red de seguridad: el control de residuos (10 min / 1 h / 1 día / 1 semana / 1 mes) sigue mirando a esos usuarios; si después APARECEN en la
  vieja (una carga / regalo los creó en el medio de la mudanza) se les saca la marca, se cierra esa cuenta y el saldo se traslada solo. Un
  "no existía" que sigue sin existir no se revisa cada hora para siempre.
- Peor caso de un "inexistente" equivocado: la plata queda intacta en la vieja (no se pierde ni se duplica).
- Auditado (M1–M3 y B1 corregidos y con test; no re-auditado). Tests: `node scripts/test-platform-migration.js` (bloque #258) y
  `node scripts/test-old-platform-down.js` (`explicit`). **Desplegar como cambio de MOTOR** (pausar → esperar → todo de una → revisar → reanudar).
- Supuestos sin comprobar: que el code 93 signifique solo "no existe" (y no "fuera de tu árbol" / oculto) y que `viewtype:'tree'` abarque los
  sub-agentes de publicistas. Por eso el rastro local y el control de residuos.
- Medido el 18/12: `adrianmecanico.` (con punto, creado a mano en el panel de jugaygana.io y traspasado al agente de su key) SE MUDÓ con $7,02:
  la API rechaza CREAR nombres con punto pero sí los busca y les carga. Los demás con punto: crearlos a mano bajo el agente correcto + "Mudar ahora".

### #257 Referido de un EQUIPO ⇒ se crea bajo el agente de ESE equipo (2026-12-18; port del #279 de BUFFALOGIROX)

Owner: "que TODOS los referidos se creen desde el agente que refirió" (si no, la venta queda en el General aunque la trajo un equipo). Acá el
equipo lo decide el INICIO del username, así que al registrarse con el código de un cliente de un equipo el usuario lleva adelante el prefijo
de ese equipo (`pepe123` referido por `TriLautaro434` ⇒ `Tripepe123`, recortado a 18; si ya empieza con un prefijo del equipo queda igual).
- `_referralTeamFor` / `_referralTeamUsername` (server.js, bloque `// ===== #257 REFERIDO DE UN EQUIPO`, no renombrar: el test lo recorta).
  Usado en `check-username?ref=`, `send-register-otp` (devuelve `finalUsername`: la app lo muestra en el paso del código) y `register`
  (antes de verificar el SMS; respuesta con `usernameAssigned` ⇒ cartel "Tu usuario es…").
- No asigna equipo: referidor del General, bloqueado, que no es cliente (`role !== 'user'`), equipo sin key o sin prefijo válido, o tilde
  `newUsersOnPartner` apagada. Si el prefijo + nombre caería en OTRO equipo se prueban los demás prefijos del equipo; si ninguno sirve, queda
  como lo escribió (General). Con equipo resuelto el alta nunca va a la vieja (503 si la tilde se apagó en el medio).
- Vale también si además trae una pauta (el referido se le atribuye igual). El alta pública sigue sin vincular cuentas existentes (#248).
- Auditado (correcciones aplicadas y con test, no re-auditadas). PWA v87. Test: `node scripts/test-referral-team.js`. No toca el motor.
- **No arregla lo ya creado:** los referidos de equipos que nacieron bajo el General siguen ahí (`partnerTeam:'default'`); pasarlos es
  "Traspasar jugador" en el panel de la plataforma + corregir `User.partnerTeam` (no hay botón: pendiente si el owner lo pide).
- Conocido, sin cerrar: en los primeros ~8 s tras arrancar una instancia los equipos no están cargados ⇒ un referido puede nacer en General.

### #256 INCIDENTE: el PROXY de la JUGAYGANA vieja se quedó sin datos (2026-12-17 15:25 AR → seguía el 18 a las 15:30) + aviso

Logs de AWS (2 instancias): desde el 17/12 18:25 UTC TODO login a la vieja contesta `HTTP 402 "Bandwidth limit reached. Please upgrade to
continue using the proxy."` (1.775 logins fallidos; 0 buenos el 18). Es el plan del proxy de `PROXY_URL`, no la app ni JUGAYGANA. Efectos:
la mudanza no avanza ("Falló: Usuario no encontrado" era ESTO: el lector de saldo confundía "no respondió" con "no existe"), fallan cargas y
retiros de los NO mudados (77 cargas intentadas), la réplica de clave ("No hay sesión válida con JUGAYGANA admin") y la lectura de lo jugado
en la vieja para reembolsos (3.000+ avisos). **Lo arregla el owner: renovar / ampliar el proxy o cambiar `PROXY_URL` (variable de entorno de EB).**
- Código: `jugaygana.getLoginHealth()` + vigilante en server.js (`_oldPlatformDownDue` / `_oldPlatformDownMsg`): 3 logins fallidos seguidos y
  10 min sin uno bueno ⇒ Telegram (1 por hora por instancia), nombrando al proxy si contesta 402. `jugaygana-movements.getUserBalance` es
  tri-estado (`lookupUserOrError`): "no se pudo consultar (…)" + `transient:true` en vez de "Usuario no encontrado". Test: `node scripts/test-old-platform-down.js`.
- Se RETIRA la propuesta del #255 de "dar por mudado al que no existe en la vieja": la lista de "no encontrado" era el proxy caído.
- Otros hallazgos de los mismos logs, SIN tocar: (a) `rate limit local saturado (30/min)` de giroxService: 16.000 líneas, picos el 7/12 (10.011) y
  el 14/12 (4.539), casi todo lecturas de reembolsos, pero también `session` 312 (botón del casino), `getPlayer` 1.740, `gift` 220, `deposit` 33,
  `withdraw` 7 — el owner había dicho no tocarlo; (b) 9/12: 14 cargas / regalos rechazados por `insufficient_funds` (agente de un equipo sin
  fichas); (c) frenadas reales: 19 nombres con punto (jugaygana.io los rechaza por API), nombres que existen bajo otro agente (traspasar), y
  "ya tiene saldo en jugaygana.io" (Mudar ahora).

### #255 Todo usuario NUEVO nace en jugaygana.io: también los del panel y los de publicistas (2026-12-18)

Pedido del owner ("que todo lo nuevo salga de jugaygana.io"). La tilde `newUsersOnPartner` solo valía para el registro público; las altas del
personal (`POST /api/users`, `POST /api/admin/users`, `POST /api/admin/publisher-admin/create-user`) creaban en la JUGAYGANA vieja en segundo
plano, y si fallaba quedaba un usuario local sin cuenta en ninguna plataforma (los "Usuario no encontrado" de 🚚 Mudanza).
- `_staffCreateOnPartner(username, password, { link, by })` (server.js): crea PRIMERO en jugaygana.io (key del equipo por inicio del nombre) y
  recién después el `User`, que nace `platform:'partner'`. Si la plataforma no lo crea, no se crea nada. Tilde apagada ⇒ alta de siempre.
- Nombre que ya existe ahí: el admin general lo vincula si la key de su equipo lo ve; cualquier otro rol (y el publicista) solo si está vacío
  (sin saldo, bono, reclamable ni promocional) — cubre el reintento de un alta a medias sin dejar tomar una cuenta con saldo. Queda en el log.
- Con la tilde prendida el personal ya no puede crear nombres con punto, guion o más de 18 caracteres (jugaygana.io los rechaza, ver #254).
- El jugador de un publicista ya NO cuelga de su sub-agente de la vieja (`campaign.jugayganaUsername`): va al equipo por inicio del nombre o,
  sin coincidencia, a la key general. La atribución en la app no cambia.
- Auditado. Test: `node scripts/test-staff-create-partner.js`. No toca el motor.
- **PENDIENTE (ya existía, hallado por el auditor) — los usuarios a medias que YA están:** `platform:'jugaygana'` sin cuenta en la vieja
  (`jugayganaSyncStatus` `pending` / `error`, sin `jugayganaUserId`). La mudanza no los pasa ("Usuario no encontrado", reintenta sin fin) y en su
  primera carga `jugaygana.depositToUser` los CREA en la vieja con clave `asd123` (`jugaygana.js` ~L1074 / ~L1277). Arreglo propuesto: en
  `migrateUser`, si la vieja confirma que no existe (tri-estado, `lookupUserOrError`) y ya existe en la nueva ⇒ pasarlo a `partner` sin mover
  plata. Toca el MOTOR: esperar el OK del owner. También sin cerrar: `_loadPartnerCredentials` pisa la tabla de equipos con `[]` si falla la
  lectura de la config (hasta 30 s un alta puede ir a la key general o a la vieja).

### #254 Mudanza: los nombres con punto / guion se le PRUEBAN a jugaygana.io (2026-12-18) — TOCA EL MOTOR

Un encargado mostró `VIPCARGAS.02` frenada por "nombre no válido" y el owner avisó que el panel de jugaygana.io SÍ deja crear con punto.
El freno era NUESTRO (regla del manual de la API, 3–18 `[A-Za-z0-9_]`), anterior a preguntarle nada a la plataforma. Ahora, solo en la mudanza:
- Un nombre `^[A-Za-z0-9_.-]{3,30}$` sigue de largo: se busca y, si no existe, se crea con `createPlatformUser({ loose:true })`.
- Rechazo 400/422 (al buscar o al crear) ⇒ `held:invalid_username` con la respuesta de la plataforma + aviso. Todo en fase `check`: antes del retiro.
- Recién creado se vuelve a buscar: si la plataforma no lo devuelve con ESE nombre ⇒ frenado, no se retira (la carga va con el nombre en la dirección).
- Un `held:invalid_username` con nombre probable se reintenta solo cada 6 h (`NAME_REJECT_MS`, lo recuerda el libro) cuando el usuario abre la app
  o carga; los frenados por la versión anterior se prueban en su próximo disparo. "Mudar ahora" pregunta siempre.
- La creación al vuelo de `girox.depositToUser` también va con `loose`.
- NO cambió: el registro público directo en jugaygana.io sigue pidiendo 3–18 sin punto (`server.js`, `_regOnPartner`).
- **No comprobado contra la plataforma real:** si la API acepta el punto y si carga / sesión / clave funcionan con ese nombre. Probar primero con
  UN usuario con punto y saldo chico por "Mudar ahora". Auditado (hallazgos corregidos y con test; no re-auditado). Test: `node scripts/test-platform-migration.js`.
- **Desplegar como cambio de MOTOR** (pausar → esperar → todo de una → revisar → reanudar; ver CLAUDE.md).

### 👥 Registro compartido: lista de quiénes usan el mismo comprobante en varias apps (2026-12-17)

Pedido del owner: ver quiénes son, SIN bloquear a nadie. Botón en la tarjeta del registro (🏛️ Bancos — Configuración), solo admin general:
`GET /api/admin/shared-ledger/repeats` → `sharedLedger.repeats()`. Es la misma lista en todas las apps conectadas. Sale de los avisos
(`events`, 60 días) y de la colección nueva `repeats` (180 días) de la base común. Cuenta comprobantes (`ref`), no avisos; distingue "lo mandaron
en las dos" de "la transferencia ya la tenía la otra app"; las devueltas no entran. Solo lectura: no colgarle bloqueos sin que el owner lo
pida. No cubre: dos cuentas de la MISMA app, ni la segunda cuenta de una app con un comprobante ya repetido ahí (eso sale como nota en el chat).
Auditado; las correcciones de la auditoría se probaron pero no se re-auditaron. Sin probar contra un Mongo real ni en un navegador.

### 🔗 Registro compartido: avisa al llegar el comprobante si esa transferencia ya se cargó en otra app (2026-12-17)

Prueba del owner: el mismo comprobante en PICAROJA (23:29) y en PAUTANUEVA (23:46), los dos en "frenar": la segunda no avisó y decía "cargá a
mano". `_sharedReceiptCheck` solo miraba si el COMPROBANTE estaba anotado en otra app (los que llegaron antes de prender el registro no están).
Ahora mira también la TRANSFERENCIA por su COELSA (`lookup`): "YA SE CARGÓ / está tomada en X". Solo avisa: el freno de la carga no cambió.

### 251e. 🔗 Registro compartido: segunda auditoría

El auditor aprobó #251d para apagado, aviso y (tras unos días en aviso) frenar; con la llave apagada, 2.500 cargas al azar dieron igual.
Detalles chicos corregidos después (probados, no re-auditados): una duda PROPIA ("AMBIGUO…", "reserva colgada…") ya no se pisa ni se cierra
callada cuando otra app tiene la transferencia (queda en revisión y alerta una vez); "Soltar" solo libera reclamos de OTRAS apps, limpia el
cartel viejo y dice el motivo real; el mismo comprobante mandado dos veces cuenta como uno. Panel v118.
- **Réplicas:** VIPCARGAS, NARDO, PAUTANUEVA, BUFFALO y SANTINOGANAMOS, CARGASGIROX y PICAROJA subidas y aprobadas para desplegar (2026-12-16). Falta que el owner
  cargue `BANK_SHARED_URI` y lo prenda; ninguna se probó contra un Mongo real: empezar en modo aviso.
- **Nombres:** el owner confirmó (2026-12-16) que ninguna app comparte `PUBLIC_BASE_URL`: no hace falta `BANK_SHARED_APP`, alcanza con `BANK_SHARED_URI`.
- **No cubierto:** forzar "es otra transferencia" no anota el COELSA del comprobante (solo queda el aviso de carga a mano en la otra app).

### 251d. 🔗 Registro compartido: réplica en las 7 apps y correcciones de sus auditorías

Pedido del owner: "agregale a todas las apps entonces el registro compartido, y elijo yo cual usar y cual no". Las 7 quedaron en su
GitHub con todo APAGADO, auditadas para desplegar apagadas. `src/services/sharedLedger.js` es idéntico en todas (no cambiarlo en una sola).
Lo que las auditorías encontraron y venía de acá, corregido:
- **Forzar con dos transferencias iguales:** la segunda se consumía sin mirar el registro. Ahora cada una se reclama; las tomadas se saltean.
- **Carga a mano ANTES del aviso del banco:** si hay UN solo comprobante con ese monto y COELSA, queda anotada como cargada (no si se forzó).
- **Banco en modo sombra:** la carga a mano no se anotaba. Con el registro prendido cuenta lo vinculado en sombra de las últimas 24 h.
- **Atraso en la sincronización:** se anota primero lo más nuevo.
NO TOCAR (owner, 2026-12-16: "dejalo ese error"): `_mapPartnerMoney` (platform.js) trata `rate_limited_local` como "no enviado" también en un REINTENTO
tras un envío sin respuesta. Toca el archivo de la mudanza: desplegarlo exige pausarla.

### 253. 🏦 Carga automática: un corte en medio de la carga ya no se reintenta solo

Autorizado por el owner ("si corregi ese reintento en autoreembolsos"). En `hgcashAutoCarga`, cualquier excepción borraba `HgcashCharge`,
devolvía la transferencia a `pending` y reintentaba a los 90 s, aunque la carga pudiera haber entrado (contra la regla #226). Ahora:
- **Falló antes de la plataforma o `platformNotSent`:** se suelta y reintenta, como siempre.
- **Se cortó después de llamarla:** como un resultado ambiguo: candado conservado, a revisión, nota + Telegram. No reintenta.
- **La plataforma confirmó y falló la base al anotarlo:** queda cargada (sin Transaction) con nota + Telegram. Antes también reintentaba.
- **#253b (auditado, aprobado para desplegar; después se sumó):** asignar una transferencia con una carga EN DUDA ya no contesta "ya fue
  acreditada": pide mirar el saldo y confirmar con forzar (`reason:'doubt'`). Si la carga entró y falló el historial, se reintenta anotarla
  y siempre avisa. Un rechazo limpio nunca queda en duda. #251: solo un reclamo lento pausa el registro; el historial va de a 200.
- **Aclaración del owner (2026-12-16):** "nadie sigue en la jugyganga vieja". En jugaygana.io la reference fija `vip-hg-…` ya evita la
  doble carga, así que replicar #253 a las otras apps NO es urgente.
- **Sin tocar:** `jugaygana.js` toma una respuesta vacía como rechazo limpio en las cargas (solo plataforma vieja).
- **Test intermitente (ya existía):** `test-credit-no-blind-resend.js` a veces da "la espera de la verificación ignora el presupuesto NO fue
  detectada" (control por tiempos reales; `jugaygana.js` no cambió). Pasa al repetirlo. `test-sorteos-server.js` falla desde antes.
Vale para automática, asignada y sin comprobante, en los tres bancos. NO se tocó la carga manual. Solo en AUTOREEMBOLSOS: falta replicar.

### 251c / 252c. Segunda vuelta de la auditoría

Veredicto: se puede desplegar apagado y prender los dos modos aviso. Corregido lo que quedaba para frenar / cargar de verdad: sin CUIT de
persona en el aviso, coincidir por CBU vale como "solo por nombre" y un antecedente de empresa no sirve (N1); la búsqueda de cargas a mano
llega a 7 h (N2); soltar un reclamo se ESPERA antes de devolver la transferencia (N3); un reclamo reusado renueva su hora (N4); pausa de
30 s si la base común no contesta (N5); la marca del cajero se relee pegada a la plataforma (N6); con CUIT de persona no corre la lista de
empresas (N7); `markCharged` reintenta si el reclamo cambió en el medio (N8). Panel v116. Estas últimas correcciones tienen pruebas propias,
pero NO una tercera auditoría. "Cargar de verdad" pide antes un período en aviso con los resultados revisados.

### 251b / 252b. Auditoría independiente: correcciones

Con las llaves apagadas no cambiaba la plata, pero "Cargar de verdad" (#252) podía acreditarle a otro cliente. Corregido, con una prueba
por caso (`scripts/test-shared-ledger.js`, 85):
- **#252 no carga si:** la cuenta de origen es de empresa / billetera / recaudadora (por CUIT o por nombre, A1); ya la habían asignado a
  otro usuario (A2); el banco la avisó con más de 6 h (A3); ese titular tuvo una carga sola en duda (`noReceipt.disputed`, A4); otra app del
  registro está sin señal (5 min) o no frena (A5); el CUIT difiere (M7); un cajero la está cargando (`User.manualChargeAt`, M8); el
  comprobante lo mandaron en otra app (M9).
- **#251:** un reclamo que se inserta tarde se borra solo (M3); cada intento suelta solo lo que insertó él (M4); una carga manual forzada
  no consume la transferencia que se dijo que no era (M5); una carga hecha le gana a un reclamo sin terminar (M6); si falla la lectura del
  modo vale el último conocido (B5); al volver a prender relee el historial (B2); botón para sacar una app que ya no se usa.
- Las consultas nuevas usan el índice `direction + matchStatus + createdAt` (M1, M2).
- **Ya existía:** el reintento tras una excepción en `hgcashAutoCarga` (corregido en #253); la carga manual no mira `HgcashCharge` (sin tocar).
- **Límite:** en Finpro sin COELSA y con un id distinto en cada app no hay clave común: no se detecta la repetida.

### 251 / 252. 🔗 Registro compartido entre apps y ⚡ carga sin comprobante (los dos APAGADOS de fábrica)

Pedido del owner (2026-12-16): las apps comparten banco y ninguna sabía si la transferencia ya se había cargado en otra; y que a un
cliente que ya cargó con comprobante se le cargue solo cuando vuelve a transferir. "si arranca con esas cosas en autoreembolsos".

- **#251 (llave `sharedLedger`, 🏛️ Bancos — Configuración):** base de Mongo chica y aparte (`BANK_SHARED_URI` en los secrets; nombre
  de la app: dominio de `PUBLIC_BASE_URL` o `BANK_SHARED_APP`). Toda carga reclama la transferencia ahí antes de ir a la plataforma;
  un ciclo por minuto anota todo lo ya cargado por cualquier camino. Modo `warn` (de fábrica: avisa y carga igual) o `block` (frena).
  Con la base caída: la automática va a revisión (solo en `block`) y la manual sale con advertencia.
- **#252 (llave `knownSender`, COMANDOS):** al minuto de entrar, si hay UN solo cliente posible, se carga sola. Modo `shadow` (de
  fábrica: NO carga, anota a quién se lo habría cargado y mide aciertos / errores) o `auto`. El `auto` exige el #251 frenando, con otra
  app conectada y los historiales leídos, y que esa persona no cargue en otra app (salvo la marca "ninguna otra app usa estas cuentas").
- **Qué NO cubre:** CBU sin API (especial por DNI, manual), fichas cargadas directo en la plataforma, apps no conectadas, lo anterior
  a prenderlo (salvo los últimos 3 días) y una carga manual sin transferencia ni comprobante legible.
- Detalle en `docs/ARCHITECTURE.md` §20 y §21. Test: `node scripts/test-shared-ledger.js`. Panel v115.
- **Pendiente:** el owner crea la base común y prueba en modo aviso; recién después replicar a las otras apps (sin otra app conectada
  el registro no compara con nadie).

### 250. 🧾 Pedir solo el comprobante completo (llave `receiptAsk`, APAGADA de fábrica)

**Pedido del owner:** si la imagen ES un comprobante pero no se leen los datos para la carga automática, que el chat conteste solo
pidiéndolo completo (como si fuera el agente), con prender / apagar desde COMANDOS, para no terminar en cargas a mano. Que no
conteste a capturas de ayuda ni a otras fotos.
- **Cuándo pide:** falta el monto, o faltan los dos identificadores que usa el matcheo (titular de origen o COELSA; el N° de operación
  solo no alcanza). También si la IA dice que no es un comprobante legible pero lo PARECE (campo nuevo `parece_comprobante`, que se
  pide solo con la llave prendida; apagada, el pedido a la IA es byte a byte el de siempre).
- **Cuándo NO:** espera 20 s y no escribe si entró la carga, el cajero cargó, un agente ya contestó, hay otra imagen completa o
  leyéndose, el chat está en Pagos / Comunidad, o el comprobante va a otro CBU o al CBU especial.
- **Tope:** 2 pedidos seguidos (el segundo con otro texto), con 2 min entre pedidos; después, una nota interna para el equipo. La cuenta
  vuelve a cero a las 3 h o con una carga acreditada. Turno atómico en `ChatStatus.receiptAskAt` / `receiptAskCount`.
- **Textos:** `/sys_receipt_incomplete` y `/sys_receipt_incomplete_2` (variable `{faltan}`; vacío = no se envía). Sale firmado
  "Soporte", pero con `type:'system'`: la auditoría y la encuesta no lo cuentan como agente.
- **Límite:** un comprobante COMPLETO cuya transferencia todavía no llegó al banco no genera pedido (pedirlo de nuevo no ayuda).
- **#250b (auditoría: sin ALTA, 3 MEDIA, todas corregidas):** tampoco pide si en los 10 min previos hubo una carga o un comprobante completo
  (en un reenvío, desde el original), si un agente contestó con un comando rápido, si cerraron el chat o si el cliente es del CBU especial.
  Con monto + N° de operación pide UNA sola vez (hay comprobantes enteros que no imprimen quién envía). Un texto vaciado no gasta el
  pedido. El pedido no cuenta como respuesta en la alerta "SIN RESPUESTA"; el reloj de demora sigue corriendo.
- No mueve plata ni cambia el estado de ningún comprobante. Test: `node scripts/test-receipt-ask.js`. Panel `admin-sw.js` v114.

### 249. 🔐 Login — nadie entra a una cuenta de la JUGAYGANA vieja con la clave fija "asd123"

**Hallazgo (auditoría del #279c, 2026-12-16; el owner pidió arreglarlo).**
- **Cuentas importadas ANTES con `asd123`:** el hash guardado sigue siendo el de `asd123`, así que esa clave les abría la cuenta a
  cualquiera. Mientras no la hayan cambiado (`passwordChangedAt` vacío, `source:'jugaygana'`, rol user, no mudadas), entrar con
  `asd123` exige que JUGAYGANA la confirme como su clave real (`loginAsUser`; rechazo ⇒ 401, sin respuesta ⇒ 503). Un usuario ya
  mudado a jugaygana.io no tiene cuenta usable en la vieja.
**#249b (auditoría, ALTA):** ese mudado (o mudándose) con el hash de `asd123` entraba igual con `asd123` sin ninguna verificación (y
el login le copiaba esa clave a jugaygana.io). Ahora `asd123` NO le alcanza: 401 `RESET_REQUIRED` ("tocá ¿Olvidaste tu contraseña?
o escribinos a soporte"). Pendiente para el owner: si la clave REAL en JUGAYGANA también es `asd123` (el sistema crea jugadores así en
algunos caminos), la confirmación no distingue al dueño de otro; cerrarlo pediría un SMS al entrar.
Test: `node scripts/test-login-no-default.js` (8 OK).

### 248. 🔒 Alta pública ⇒ nunca vincular un jugador que ya existe en la plataforma (réplica #279c de BUFFALOGIROX)

- **El bug (en BUFFALOGIROX):** el registro público, cuando el usuario ya existía en la plataforma y no en nuestra base, lo VINCULABA
  a una cuenta local nueva con la clave de quien se registraba, sin probar la clave del jugador real ⇒ cualquiera con un SMS propio
  se quedaba con la cuenta (y el saldo) de un jugador que nunca había entrado a la app.
- **Acá ya estaba cubierto:** `/api/auth/register` y `register-quick` (cerrado con 410) rechazan con 400 `USERNAME_TAKEN` cuando
  el alta devuelve `alreadyExists`, ANTES de crear User / ChatStatus / ReferralEvent. Vale para las dos plataformas: la JUGAYGANA
  vieja (`jugaygana.syncUserToPlatform`) y jugaygana.io (`girox.createPlatformUser` → `jgResult.alreadyExists`). No hay
  `/api/landing/signup` en esta app. Se agregó la marca `#248` en las dos rutas y el test `scripts/test-signup-no-link.js`
  (rechazo antes de cualquier alta local; el login sigue vinculando, pero recién después de validar la clave en JUGAYGANA).
- **Sin tocar:** login, altas del panel / publicistas (`POST /api/users`, `/api/admin/users`, `publisher-admin/create-user`),
  `platform.js` (motor de mudanza) y los clientes de plataforma.

### 247. ⏱️ Reembolsos: la pantalla muestra la última lectura buena (no $0) y el cobro, UN intento que entra en los 60 s (réplica #278 de BUFFALOGIROX)

- **Problema (visto en BUFFALOGIROX):** para los jugadores que más juegan, la lectura de stats del mes entero de jugaygana.io pasaba
  los 20 s ⇒ `/api/refunds/status` mostraba $0, y el reclamo (lectura `fresh` con reintentos 2/5/15 s ≈ 100 s) fallaba una y otra
  vez o pasaba el corte de 60 s de nginx (el cliente veía "error" aunque la plata entraba; sin pago doble por candado + índice único).
  Acá además el diario y el semanal leían el mes del rango DESPUÉS del período (2 lecturas en serie) y la fachada leía la parte de
  jugaygana.io y el tramo viejo de un mudado también en serie.
- **giroxService.js:** `_request` acepta `timeoutMs` y `maxQueueWaitMs` (→ `_acquireSlot`); `getPlayerStats` acepta
  `opts.staleOk` / `timeoutMs` / `retryable` / `maxQueueWaitMs` y guarda la última lectura buena por clave (`_statsLastGood`, tope
  20.000). Con `staleOk` (y sin `fresh`): lectura guardada al instante (refresco de fondo de 50 s si tiene > 10 min, 3 min de
  enfriamiento si falla); sin lectura guardada, UNA lectura larga de fondo por clave que la pantalla espera ~18 s → `code:'pending'`.
- **platform.js — SOLO la lectura `getUserNetwinForDateRange` (NO es el motor de mudanza; no hace falta el protocolo de despliegue
  del motor):** nuevo `opts` al final. Sin opts = lo de siempre. Hacia jugaygana.io: `staleOk` → `{staleOk:true}`; si no, `{fresh:true}`
  + `retryable/timeoutMs/maxQueueWaitMs`. La JUGAYGANA vieja (`referralRevenueService`, ya era UN intento de 30 s sin reintentos:
  no sufría la cascada de reintentos, solo el corte) suma una memoria `_oldNetLastGood` (formato de fecha|jgId|desde|hasta, tope
  10.000) que solo usa la pantalla: < 10 min sin llamar, y si la lectura falla la última buena marcada `stale`. Las dos partes de un
  mudado se leen EN PARALELO (antes 35 s + 30 s en serie). Si una falla, falla todo, como siempre; el corte #204 no cambia.
- **server.js:** pantalla con `_refundScreenReadOpts` (las 4 lecturas, incluida la del mes en curso para el rango); un status con
  alguna lectura fallida NO se guarda en el cache de 3 min (si no, el $0 quedaba 3 min). Reclamos con `_refundClaimReadOpts`
  (`retryable:false`, `REFUND_CLAIM_STATS_TIMEOUT_MS` 35 s, 5–40, cola ≤ 5 s); diario y semanal lanzan la lectura del mes del rango
  EN PARALELO con la del período (`_tierP`, con `.catch` para que un retorno temprano no deje un rechazo suelto).
- **Regla:** un valor `stale` NUNCA llega a un pago — `staleOk` + `fresh` = lectura normal y ningún reclamo pasa `staleOk`.
- **Diferencias con BUFFALOGIROX:** dos plataformas (fachada + memoria propia para la vieja), 4 lecturas en la pantalla (el mes en
  curso para el rango), el cache de 3 min del status, las lecturas del rango en paralelo en los reclamos.
- **Límites:** las memorias viven por instancia (se pierden al desplegar). La lectura de la vieja en un reclamo sigue siendo 30 s +
  lo que tarde `ensureSession()` si hay que loguear (no se tocó el cliente viejo). Referidos (`ref-dashboard`) sin cambios (sin opts).
- Test: `node scripts/test-refund-slow.js` (21 OK). Suite completa OK salvo `test-sorteos-server.js` (falla previa, igual sin el cambio).

## Sesión 2026-12-15

- **Auditoría independiente (2026-12-16): se puede desplegar**, sin ALTA ni MEDIA (motor de mudanza intacto; ningún valor guardado
  llega a un pago; corte #204 igual). Aplicado: un status con alguna lectura fallida se guarda 45 s (no 0): con la JUGAYGANA vieja
  caída cada apertura volvía a pedir todo. Límite conocido: para usuarios que siguen en la vieja, sin lectura buena previa la pantalla
  todavía espera hasta 30 s y muestra $0 (no tiene la lectura larga de fondo de jugaygana.io).

### 246c. 🧹 Auditoría del #246b: reservas colgadas, excepción con plata adentro

Auditoría independiente del #246b (2026-12-16): **se puede desplegar**, sin hallazgos ALTA. Corregido lo MEDIA y una BAJA:
- **Reservas colgadas (M1):** toda reserva (`matchStatus:'claiming'`) guarda ahora `claimingAt` (los 3 reclamos: carga manual con
  transferencia elegida, reserva previa `_hgManualPreClaim` y `hgcashAutoCarga`). Nuevo barrido `_bankStaleClaimSweep` (cada 5 min,
  bloque `// ===== #246c RESERVAS COLGADAS` en server.js): una reserva de más de 30 min (`BANK_STALE_CLAIM_MS`) pasa a
  `needs_review` — NUNCA a `pending`, la carga pudo haber entrado — con nota interna y Telegram. Condicional (no pisa si el dueño ya
  la movió), nunca acredita. Las de antes del #246c (sin `claimingAt`) se barren solo si llevan 6 h sin cambios. Si la segunda marca
  de una carga manual reservada falla, queda un `logger.error`.
- **Excepción después de llamar a la plataforma (M2, regla #226):** antes contestaba "Error del servidor" (500) aunque la plata
  hubiera entrado ⇒ el cajero repetía. Ahora: acreditada ⇒ "ENTRÓ, NO la repitas" + nota interna; sin confirmación ⇒
  `_alertMoneyAmbiguous` + 502 `ambiguous`; solo "Error del servidor" si la carga seguro no salió.
- **B4:** transferencia ELEGIDA + carga acreditada + error después ⇒ queda CARGADA MANUAL con el id de la carga (antes `needs_review`,
  que otra carga manual del mismo monto podía consumir). `_depositTxId` se copia fuera del try (`_depTxIdOut`) para el catch.
- Pendientes BAJA que ya existían (no hechos): los manejadores de fallo de la auto-carga escriben `pending` sin condición de estado
  (carrera muy improbable con un error de base); una reserva saca la transferencia de la identidad bancaria mientras dura; una carga
  manual reservada que falla no redispara la auto-carga (queda en la bandeja); la carga manual no manda `opts.reference`.
- Re-auditoría del delta (2026-12-16): se puede desplegar, sin ALTA ni MEDIA. Aplicado: el catch usa el cliente ya encontrado
  (`_depUser`) para la nota / alerta y para dejar la transferencia elegida a SU nombre (+ refresco de la bandeja); `_bankReleaseClaim`
  borra `claimingAt`; el barrido conserva el `chargeError` anterior. Queda (aceptado): el id de carga anotado puede no tener
  Transaction si la excepción fue antes del create (la nota lo dice). **Desplegar en AWS de una sola vez si se puede** (una instancia
  vieja no pone `claimingAt`).
- Tests: `test-dni-cbu.js` §14 (418 OK).
- **Despliegue:** campo nuevo `claimingAt` en BankMovement (sin migración: las viejas quedan en null).

### 246b. 🔒 Carga manual: la transferencia se RESERVA antes de acreditar (cierra del todo la ventana de doble carga)

Pedido del owner (2026-12-15, "si cerralo también") sobre el riesgo que había quedado en el #246.
- **Antes de `plat.depositToUser`**, si el cajero no eligió transferencia, `_hgManualPreClaim` busca la del mismo monto / titular
  (mismo criterio de siempre, ahora en `_hgManualCandidate`) y la pasa a `claiming` en forma atómica (como el camino con
  transferencia elegida). La auto-carga solo toma `pending`: mientras la plataforma acredita, ningún aviso del banco, comprobante
  ni reintento de 90 s la puede tomar. No toca `matchedUserId`.
- La multicuenta por banco se decide ANTES de reservar (`_genPreDup` se calcula siempre antes): un `needs_review` del cliente que
  pasa a `claiming` dejaría de contar como identidad. Es el mismo valor que antes se leía después de acreditar.
- Resultado: confirmada ⇒ se marca CARGADA MANUAL desde `claiming` (`_hgManualMarkCharged`, en el mismo punto que el #246);
  ambigua ⇒ `needs_review` "AMBIGUO"; rechazo limpio ⇒ vuelve a su estado. Excepción (regla #226): vuelve a la bandeja SOLO si
  todavía no se llamó a la plataforma o la fachada marcó `platformNotSent`; si la plataforma confirmó ⇒ CARGADA MANUAL; si no ⇒
  `needs_review` con nota "verificar si entró". **Lo mismo se aplicó al camino con transferencia elegida**, que antes la devolvía
  a la bandeja ante cualquier excepción (aunque la plata pudiera haber entrado).
- Sin candidato, o si la reserva falla, la carga sigue como en el #246 (marca apenas entra la plata + un segundo intento tras el create).
- Límite conocido (igual que el camino con transferencia elegida): si la instancia se cae en medio de la carga, la transferencia
  queda en `claiming` en la bandeja (lado seguro: no se acredita sola). Hay que resolverla a mano.
- Tests: `test-dni-cbu.js` §13 (+5 chequeos #246b); `test-pepepay.js` ajustado a la función separada.

### 246. 💸 Carga manual: la transferencia se reclama APENAS entra la plata (cerraba una ventana de DOBLE CARGA del #162)

**Hallazgo de una auditoría independiente (2026-12-15), plata real.** Desde el #162, cuando el cajero carga a mano SIN elegir
la transferencia, `hgcashConsumeOnManualDeposit` (que la marca `manual_charged` y le pone `transactionId`) corría DESPUÉS del
`Transaction.create`. Entre `plat.depositToUser` y ese punto quedan los bonos (700 ms + hasta ~45 s), la lectura de saldo (hasta
~40 s) y los mensajes. Todo ese tiempo la transferencia seguía `pending` y la carga manual no existía como Transaction ⇒ la red de
seguridad de `hgcashAutoCarga` (busca una Transaction del mismo usuario y monto) estaba ciega. Así podían acreditarla OTRA VEZ:
- el reintento automático del #162 (90 s después de un 502 verificado — justo cuando la nota le dice al cajero "cargá MANUAL");
- un aviso del banco (hgcash / Finpro / PEPEPAY) o un comprobante que llegaba en esa ventana;
- y si algo tiraba entre la acreditación y el create (500), la transferencia NO se reclamaba nunca y cualquier aviso posterior la
  volvía a acreditar.

**Arreglo:** el reclamo se lanza apenas la plata entró (dentro de `if (result.success)`, justo después de decidir la multicuenta por
banco `_dupBankManual`, para no cambiar esa decisión; antes de los bonos). Después del `Transaction.create` se espera esa promesa y se
anota `metadata.movementId` buscando el movimiento por `transactionId` (sin mirar lo que devolvió: puede haber reclamado y fallado en un
paso posterior). Nada de plata cambia de lugar; el reclamo nunca tira. Con eso el vínculo queda en los dos lados (lo que buscaba el #162)
y la ventana baja a milisegundos (`delayClockResolve`, la consulta de multicuenta y las lecturas internas del reclamo).
- Los otros 7 repos NO tenían el reclamo tardío (lo lanzan temprano) ni el reintento de 90 s. CARGASGIROXactivo, BUFFALOGIROX y
  SANTINOGANAMOS recibieron hoy el arreglo del vínculo con este mismo patrón.
- Pendiente para decidir con el owner (no hecho): cerrar la ventana del todo reclamando la transferencia ANTES de `plat.depositToUser`
  (como el camino con movimiento elegido) o una marca de "carga manual en curso" que vea la red de seguridad.
- **Auditoría independiente del arreglo (2026-12-15): se puede desplegar**, sin hallazgos altos ni medios del cambio (ninguna decisión
  de plata ni de bono lee BankMovement entre el reclamo y el create; alcance de variables verificado). Aplicado: si el reclamo temprano
  no encontró transferencia, se intenta UNA vez más después del create (pudo llegar durante la carga); el test §13 se ancla en la
  Transaction de la carga (no la del bono de lote). Si algo tira entre acreditar y el create, la transferencia queda `manual_charged`
  sin Transaction (antes quedaba `pending` y se podía acreditar dos veces): estrictamente mejor.
- **Riesgo que YA existía y sigue (decisión del owner):** mientras corre `plat.depositToUser` (segundos, más con Cloudflare) la
  transferencia todavía está `pending` y la red de seguridad de la auto-carga sigue ciega hasta el create. Cierre completo: reclamarla
  como `claiming` ANTES de acreditar (como el camino con movimiento elegido) o una marca de "carga manual en curso".
- Test: `test-dni-cbu.js` §13 (orden acreditar → multicuenta → reclamo → bonos → create → esperar → vincular).
- **Despliegue:** toca la carga manual. Probar en Render una carga a mano sin elegir transferencia con una transferencia pendiente
  del mismo monto: tiene que quedar `manual_charged` con el `transactionId` de la carga y la carga con `metadata.movementId`.


### 245. 🔌 CBU por DNI y PEPEPAY se prenden en 🏛️ Bancos — Configuración (no en COMANDOS) — admin-sw v113

**Pedido del owner (2026-12-15):** "que lo del CBU POR DNI se active en BANCOS CONFIGURACION y no desde COMANDOS, quiero que todo lo
que sea BANCO, CBU, etc. se active desde BANCOS CONFIGURACION así está todo separado correctamente."
- La tarjeta 🪪 CBU por DNI se movió de COMANDOS a 🏛️ Bancos — Configuración (debajo de "💳 Datos de pago"). Arriba de ella, un bloque
  nuevo **🔌 Funciones de banco — prender / apagar** (solo admin general) con las llaves `dniCbu` y `pepepay`.
- Misma llave (`Config['features']`) y misma ruta (`/api/admin/features`): solo cambia DÓNDE se ve. `featureFlags.BANK_KEYS` dice cuáles
  son de banco; el GET las devuelve como `bankKeys` y COMANDOS → 🧩 Funciones nuevas ya no las lista. Bancos guarda SOLO esas dos
  (el server mezcla: no toca las demás). Los mensajes "está apagado" de las dos funciones apuntan a Bancos.
- Regla para adelante: toda función NUEVA de banco / CBU se prende desde Bancos — Configuración (sumarla a `BANK_KEYS`).
- **Auditoría independiente (sin hallazgos altos) — corregido:** (M) guardar en 🔌 manda SOLO las llaves que el admin cambió respecto de
  lo dibujado y redibuja con la respuesta del POST, sin releer (con varias instancias una relectura podía volver con el valor viejo y el
  siguiente guardado apagaba una llave recién prendida); (B) recarga solo la tarjeta cuya llave cambió (no borra lo que se estaba
  escribiendo en la otra); COMANDOS ya no nombra las llaves de banco en "Prendidas" ni pide la tarjeta 🪪.
- Tests: `test-dni-cbu.js` 406 OK (3 nuevos), `test-pepepay.js` OK.
- Réplica (owner, 2026-12-15: "si replica en todos"): el cambio de lugar se replica a los 7 repos (sin #244 ni PEPEPAY, que siguen en prueba acá).


### 244. 🪪 CBU por DNI — hasta 3 CUENTAS ESPECIALES con tope diario / mensual y rotación (APAGADO de fábrica, dentro de #242) — admin-sw v112

**Pedido del owner (2026-12-15):** que el CBU especial pueda tener hasta 3 cuentas "como en todos", que roten según lo que entra
por día, con el tope en la configuración; como la cuenta (YPF) no tiene API, que mida lo que entra por lo que se CARGÓ. Decisiones
del owner: (1) cuando todas llegan al tope se ELIGE en la tarjeta: ver el CBU de todos o arrancar otra vuelta; (2) tope diario y/o
mensual; (3) cada cuenta con su propio tope; (4) sin aviso por Telegram por ahora.

- **Config** (`Config['dniCbu']`, misma tarjeta 🪪 de COMANDOS, solo admin general): `accounts[]` hasta 3 — `{ key 's1'|'s2'|'s3',
  cbu, alias, titular, banco, limitDay, limitMonth, paused }` — + `onAllFull: 'normal' | 'restart'`. La clave es la FILA del panel
  (fila vacía en el medio no corre a la de abajo). Lo guardado con la forma vieja (una sola cuenta arriba) se lee como `s1` sin
  topes; el valor nuevo repite la 1ª cuenta arriba (`cbu`, `alias`, …) por compatibilidad. Tope vacío / 0 = sin tope.
- **Qué cuenta ve el cliente** (`dniCbu.pickAccount`, sin estado ⇒ igual en todas las instancias): la PRIMERA sin pausar, en orden,
  que no llegó a su tope (diario o mensual). Todas llenas: `normal` ⇒ `_cbuForUser` devuelve el CBU de todos (`why:'full'`);
  `restart` ⇒ "otra vuelta": cada cuenta recibe de nuevo hasta su tope DIARIO (tope × vuelta); el MENSUAL no se pasa nunca. Sin poder leer lo cargado ⇒ la primera sin
  pausar (sigue separando a esos clientes). `_cbuForUser` anota en el usuario la cuenta mostrada (`User.cbuShownKey/At`, select:false,
  y su CBU `cbuShownCbu`, sin esperar, condicional).
- **Cómo se mide lo que entró** (`_dniCbuDepositAcct`, en `/api/admin/deposit` ANTES de crear la Transaction, nunca frena la carga):
  una carga MANUAL cuenta para una cuenta especial si NO fue elegida de la bandeja (`movementId`) y su origen no es `hgcash`; la cuenta sale del comprobante reciente (24 h) del cliente al especial (`Comprobante.dniCbuAcct`) o, si al cliente
  le corresponde el especial, de la última que se le mostró (sin registro: la primera), siempre por CBU. Va en `Transaction.metadata.dniCbuAcct` +
  `dniCbuCbu`. `_dniCbuUsage` suma (hoy / mes ARGENTINO) las cargas marcadas SIN `metadata.movementId` (si `hgcashConsumeOnManualDeposit`
  la vincula después a un banco con API, sale sola), por cuenta Y CBU (`dniCbu.usageForCfg`: cambiar el CBU de una fila arranca de cero).
  Memoria 20 s por instancia, una lectura a la vez; índice parcial `dniCbuAcct_ts` en Transaction.
- **Panel:** 3 filas (banco, titular, CBU, alias, tope diario, tope mensual, pausada) con "Hoy $X de $Y (n cargas) · Mes … · 🟢 EN USO
  (vuelta N)", selector "Cuando TODAS llegan al tope", aviso si todas están llenas. Cartel del chat: qué cuenta se le mostró al cliente.
- **Lo NUESTRO / PEPEPAY / IA:** todas las cuentas especiales (pausadas incluidas) cuentan como CBU / titular nuestros; el comprobante
  a cualquiera de ellas nace `special_cbu` con su cuenta.
- **Límites conocidos:** mide lo CARGADO, no lo que llegó a la cuenta (una transferencia sin cargar todavía no suma); un cliente que
  transfiere a un CBU viejo después de rotar suma en ese viejo; con la memoria de 20 s y varias instancias una cuenta puede pasarse
  del tope por las cargas de esos segundos; una carga "sin transferencia" de un cliente del especial (p. ej. una corrección) también
  suma (lado seguro: rota antes).
- **Auditoría independiente (2026-12-15, sin hallazgos altos) — corregido:** (M1) lo cargado se suma por el CBU de la cuenta, no
  por la fila: reordenar / reemplazar filas no pierde ni mezcla lo cargado; el usuario guarda además `cbuShownCbu` y el comprobante
  `dniCbuCbu`, y la carga se asigna por CBU (la clave solo para marcas viejas sin CBU). (M2) con "otra vuelta" solo se reinicia el
  tope DIARIO: el MENSUAL es duro (todas con el mes lleno ⇒ CBU de todos + aviso en la tarjeta). (M3) el origen `sin_movimiento`
  (el que el modal de carga trae de fábrica) SÍ cuenta; solo excluyen `movementId` / origen `hgcash`. (L1) el tope acepta puntos solo de
  miles ("3000000.00" se rechaza). (L2) arriba se guarda la 1ª cuenta SIN pausar. (L4/L5) la memoria se invalida DESPUÉS de crear la
  Transaction (`_dniCbuUsageTouch`, con generación) y tras un fallo no se reconsulta por 5 s. (L6) el número de cuenta del cartel = su
  fila. (L7) fila sin CBU ni alias = vacía (así se saca una cuenta). (L8) a la IA de auditoría no se le pasan las pausadas.
  **Despliegue por tandas (L3, sin código):** mientras convivan instancias viejas no tocar la tarjeta 🪪 (una vieja guardaría la forma
  de una sola cuenta) y las cargas de esas instancias no se marcan.
- Tests: `node scripts/test-dni-cbu.js` → 403 (57 nuevos, con mutaciones). Preexistentes que fallan SIN este cambio:
  `test-sorteos-server.js` (B3, depende del reloj) y `test-credit-no-blind-resend.js` (una mutación de tiempo, a veces sí a veces no).

## Sesión 2026-12-11

### 243. 🟢 PEPEPAY — tercer banco con API, ETAPA 1: solo cargas entrantes (APAGADO de fábrica) — admin-sw v111

**Pedido del owner:** sumar PEPEPAY (además de hgcash y Finpro) "para que haya más rotación de bancos". Primero en
AUTOREEMBOLSOS; después se replica a los demás. Doc: PDF "API Externa — Documentación de integración (API básica)" v1.16.0
(30/11/2026). Respuestas del owner: lista blanca de IPs → "no sé" (se ve en la primera llamada: `E_API_IP_NOT_ALLOWED`, el panel lo
explica); cuenta habilitada para producción → sí.

**Plan acordado en 3 etapas, todo APAGADO de fábrica y probado en Render antes de EB:**
1. **(ESTA)** cuentas + cargas entrantes en SOMBRA. 2. Retiros (candado #219, VERIFICANDO #221, respaldo por historial con
`origin_id`, alerta de salientes #220, webhook `TRANSFER_OUTCOME`). 3. Rotación (#207) + las tres llaves de "🏦 Bancos automáticos"
(entrar / pagar / que lo vea el cliente). Subcuentas (un CVU por cliente): fuera de alcance por ahora.

**Qué hay:**
- `src/services/pepepayService.js` — cliente SIN estado global: cada llamada recibe el `ctx` de UNA cuenta. Token OAuth
  (`/api/auth/login`, client_credentials) cacheado por credencial, renueva a < 120 s o ante 401 (una vez). `whoami`, `getBalance`,
  `getWallet`, `historical` (`type[]`, `txid` = COELSA, `origin_id`), `historicalDetail`. Errores E_* con texto en castellano.
  Firma del webhook: se EXIGE `X-Webhook-Signature-V2` (HMAC de `timestamp.cuerpo`, ±5 min); la V1 no tiene marca de tiempo.
- Llave `featureFlags.pepepay` (🧩 Funciones nuevas) + `Config['pepepay'] = { enabled, mode }` (nace apagado y en sombra). Con la
  llave apagada: las cuentas no se cargan en memoria, `getPepepayConfig().enabled` es false, el webhook contesta 503 sin escribir,
  las rutas del panel dan 404 `FEATURE_OFF` y la tarjeta no se ve.
- Hasta 3 cuentas (`Config['pepepayAccounts']`, `p1`–`p3`, cifradas con `_credEncrypt`, SOLO desde el panel). Al guardar se prueba
  token + `whoami`: el CVU, alias y titular salen de PEPEPAY; se rechaza cuenta SUSPENDED/DEACTIVATED, CVU repetido, cambiar el
  CVU de una cuenta existente y frase de webhook repetida (la frase IDENTIFICA la cuenta a la que entró el aviso).
- Webhook `POST /api/pepepay/webhook`: llave → firma → (TRANSFER, APPROVED) registra el `BankMovement` (`provider:'pepepay'`,
  `movementId 'pp:<data.id>'`, dedupe además por COELSA) ANTES de contestar 200 (si la base falla → 500 y PEPEPAY reintenta) → matcheo
  aparte con `hgcashMatchFromMovement` (mismo pipeline, candados, bonos, bandeja y cierre). PENDING / REJECTED no se guardan.
  Saliente → libro `ignored` + `outKind 'unknown'` + alerta #220 (en la etapa 1 la app no paga por PEPEPAY). Subcuenta, transferencia
  desde una cuenta nuestra o monto ilegible → libro `ignored` con la nota. `TRANSFER_OUTCOME` → solo diagnóstico.
- Puntos de decisión por banco arreglados para que PEPEPAY NO caiga en la rama de hgcash: `_bankLabel` (3 bancos),
  `_bankCfgForMovement`, `_cfgOf` de `hgcashMatchFromComprobante` (antes un movimiento de un 3er banco heredaba el modo de hgcash),
  `_hgMovementAutoOff` → `_ppMovementAutoOff` (sin la cuenta identificada NO carga sola), CBUs/alias propios, `_comprobanteToOurBank`,
  `_destConsistentOk`, nota "entró por una cuenta que no está en uso", gates de los bancos prendidos, `_alertUnknownOutbound`, filtro y
  etiqueta de la bandeja, `movLabel` del candado #219, datos para la IA, titulares propios de Sorteos y documentos propios del #242.
- **CBU por DNI (#242): PEPEPAY NO enseña DNIs** (`dniCbu.rawDocFromMovement` lo da como "banco desconocido"). Abrirlo es una decisión
  del owner (las defensas del #242 no se aflojan sin él). Sí cuentan como NUESTROS su CVU, alias, titular y CUIT.
- Panel: bloque 🟢 PEPEPAY en 🏛️ Bancos — Configuración (cargas sí/no + modo, cuentas, pausar / poner en uso, saldos, diagnóstico,
  búsqueda en el historial por COELSA) + "Solo PEPEPAY" en el filtro de la bandeja + etiqueta verde. Ver / pausar / poner en uso:
  admin, depositor, withdrawer; credenciales, config, diagnóstico y búsqueda: solo admin general.
- Tests: `node scripts/test-pepepay.js` (26). Se actualizaron los stubs de `test-dni-cbu` y `test-sorteos-server` y las listas de
  llaves; los chequeos de la versión del SW del panel ahora piden "v110 o más" (antes fijaban el número exacto).

**Para probar en Render (orden):** prender la llave `pepepay` → cargar la cuenta (Client ID + Client Secret + frase) → en PEPEPAY
(Configuración de APIs → Webhooks) poner la URL que muestra la tarjeta, evento Transferencia y la MISMA frase → prender "Recibir
cargas" en SOMBRA → transferir poco y mirar la bandeja / 🩺 Diagnóstico. Recién con eso, modo automático.

**#243 — correcciones de la auditoría independiente (2026-12-11, antes de desplegar; no halló doble acreditación):**
- Un aviso PENDING ya NO se descarta: se guarda con `status:'pending'` (no se carga ni lo asigna nadie: la bandeja exige acreditado)
  y el APPROVED posterior lo pasa a `done` con una escritura condicional; recién ahí se matchea, una sola vez. PENDIENTE etapa 1b:
  una reconciliación por historial para un PENDING que nunca recibe su APPROVED (hoy queda visible en la bandeja como pendiente).
- `parseAmount` acepta solo número o "1500.00": "150.000" era 150 000 (×1000 si alguien la asignaba a mano). Otro formato = monto ilegible → libro.
- El pagador sale SOLO de `data.from`; si falta, se pide `historicalDetail` y, mientras no se sepa, no carga solo (los datos de primer
  nivel pueden ser NUESTRA cuenta y nos habrían anotado como pagador: #152 / #242).
- Sin cuenta identificada → 503 (PEPEPAY reintenta). Eventos aprobados que no son TRANSFER / sin signo → quedan en el libro (`ignored`).
- El webhook lee las cuentas si la instancia recién arrancó; parsea los bytes CRUDOS (el saneador XSS cambia nombres).
- Saliente con id propio `pp:<id>:out`; la clave reusada (`p1`) no gana al CVU del movimiento; "cuenta nuestra" incluye el CBU que ve
  el cliente y el CBU especial del #242.
- Quedan sin tocar (heredados de Finpro/hgcash, anotados): emparejar por titular entre bancos, guardado de cuentas sin control de
  concurrencia, últimos 4 de la frase visibles para depositor/withdrawer.

**Réplica (decisión del owner, 2026-12-15):** PEPEPAY NO se replica todavía. Primero se prueba a fondo acá (Render → EB) y recién
con la etapa terminada se lleva a BUFFALOGIROX, VIPCARGASANTINOagostonuevo, SANTINOGANAMOS, CARGASGIROXactivo, giroxNARDOnuevoo,
PAUTANUEVAsantino y PICAROJAoficial (en esa fecha ninguno lo tenía; el #242 CBU por DNI ya estaba replicado en los 7, con #242d).

**DECISIONES tomadas sin doc clara (revisar con datos reales):** `transaction_id` se toma como COELSA solo si tiene forma de COELSA;
`records` del whoami como CUIT solo si son 11 dígitos; el monto se acepta también en formato AR.

## Sesión 2026-12-06

### 242. 🪪 CBU por DNI — a los clientes de un rango de DNI se les muestra un CBU ESPECIAL (APAGADO de fábrica) — admin-sw v109

**Estado: en `main`, con dos pasadas de auditoría independiente (la 2ª sin hallazgos altos ni medios). Apagado de fábrica.**

**#242d — la misma defensa en el banco + avisos + una sola lectura (2026-12-06; auditado, con las BAJAS B1/B3/B4/B5 cerradas):**
- **A.** `_dniCbuLearnFromMovement` frena igual que el comprobante cuando todavía no se pudo leer del banco qué documentos son
  NUESTROS (`own.autoOk === false` ⇒ `{ op:'none', skip:'own_unknown' }`). Criterio del dueño: ante la duda no se guarda nada.
  El enganche de la carga sigue SIN `await`. La **recorrida** en ese estado contesta 503 `OWN_UNKNOWN` con texto claro, lo mira
  ANTES de buscar la tanda (B5) y NO avanza (si recorriera con todo frenado saltearía la tanda para siempre); si ese corte faltara,
  la defensa del movimiento frena igual y cuenta `skipped`. El panel ya no tapa un error de la recorrida con el "Listo: …" (admin-sw v110).
- **Qué se recupera y qué no (B1):** lo que se salteó del **BANCO** se recupera tocando "🔎 Tomar DNI de transferencias anteriores"
  (la recorrida camina `BankMovement`). Lo que se salteó de un **COMPROBANTE** NO lo recupera nadie (no hay recorrida de
  comprobantes): ese cliente sigue viendo el CBU de todos — falla del lado seguro — hasta que una transferencia suya entre por el
  banco, mande otro comprobante o se le cargue el DNI a mano. El aviso de la tarjeta lo dice así.
- **B.** La tarjeta avisa (en `warnings`) cuando la función está activa y `own.autoOk === false`: "NO se toma ningún DNI solo".
- **B3 — fallo sostenido después de una lectura buena:** `_dniCbuOwnAutoCache.failSince` guarda el PRIMER fallo de la racha (una
  lectura buena lo limpia). Con más de 1 hora (`DNI_CBU_OWN_STALE_MS`) la tarjeta avisa "Hace N h que no se pueden releer… se
  sigue usando la última lista leída". `autoOk` NO cambia (conservar la lista es lo correcto). El log del fallo ya no dice "se usa
  lo anterior" cuando no hay nada anterior.
- **C.** `_dniCbuOwnAuto` comparte UNA lectura en curso por instancia (`_dniCbuOwnAutoBusy`, promesa que se suelta en `finally`;
  `_dniCbuOwnAutoRead` nunca tira). Antes, con la base lenta, cada comprobante lanzaba sus dos consultas.
- **Límite conocido (B2, no se cambia):** `autoOk`, `failSince` y los dos avisos son de LA INSTANCIA que atiende el pedido de la
  tarjeta. Con varias instancias, una puede estar sin lista y la tarjeta (servida por otra) no mostrarlo; recargar la tarjeta
  varias veces puede dar avisos distintos. Cada instancia se defiende sola igual (ninguna aprende sin su lista).
- Tests: `node scripts/test-dni-cbu.js` → 346 (con mutación para A, B, B3, B4, B5 y C).
- Guía de réplica de este parche: `PATCH-242d.md` (se le pasa a quien replique; el contenido está resumido acá).

**#242c — ajuste tras la 2ª auditoría:** si la lista automática de documentos NUESTROS todavía no se pudo leer del banco (consulta
vencida, arranque), del comprobante NO se aprende DNI (`skip:'own_unknown'`): antes se seguía aprendiendo sin esa defensa.
**Límites conocidos:** (1) base nueva sin ningún movimiento del banco + IA que cruza los CBU de un pago nuestro + titular que no
figura en ninguna lista ⇒ puede anotarse nuestro documento: cargar "Documentos NUESTROS" en la tarjeta al activar; (2) un cliente
cuyo nombre se parece al de un titular nuestro (1–4 % medido con nombres al azar) no aprende por comprobante: se identifica por la
carga automática o a mano; (3) si el comprobante que manda el cliente es de un tercero, queda el DNI del tercero hasta que el admin
general lo corrija; (4) el webhook de Finpro no se probó de punta a punta (solo regla + parser).

**Estado: en la rama `dni-cbu` (commit de resguardo + correcciones de la auditoría en el árbol), EN AUDITORÍA: no va a `main` ni se
replica todavía. No toca `platform.js` ni `jugaygana.js`. PWA sin cambios (sigue v86).**

**Pedido del dueño (2026-12-06):** identificar a cada cliente por su DNI; los que caen en un rango configurable ven un CBU especial
(cuenta SIN carga automática: se acredita a mano y el cajero ve un cartel); el resto y los de DNI desconocido ven el CBU de siempre.
Con opción manual por cliente. Textual: "q tome bien de donde saca el dni porq sino es un descontrol… siempre hay q agarrar el DNI
si o si" y "q no confunda el dni del q envia con el banco titular y lo anote mal al cliente".

- **Dos llaves:** `featureFlags.dniCbu` (COMANDOS → 🧩 Funciones nuevas) + `Config['dniCbu']` (`enabled, desde, hasta, cbu, alias,
  titular, banco, ownDocs, updatedBy/At`; tarjeta "🪪 CBU por DNI" en COMANDOS, solo admin general). Llave apagada o config incompleta ⇒
  todo igual que antes: no se escribe ningún campo nuevo, no se consulta al usuario en el camino del CBU, el pedido a la IA es el mismo.
- **Reglas puras en `src/services/dniCbu.js`**; bloque de `server.js` entre `// ===== #242 CBU POR DNI` y
  `// ===== fin #242 CBU POR DNI =====` (el test lo recorta por esos textos: no renombrarlos).
- **Función central `_cbuForUser(userId)` → `{ cbu, special, why }`.** Todo lo que le muestra el CBU a un cliente pasa por ahí:
  `GET /api/config/cbu`, `POST /api/cbu/request`, `POST /api/messages/welcome` (`{cbu}`), botón CBU del panel (`/api/admin/send-cbu`).
  Cualquier falla ⇒ el CBU de todos. El especial vive SOLO en `Config['dniCbu']`: la rotación (#207) y "USAR ESTA" no lo tocan.
- **De dónde sale el DNI (siempre el DNI, nunca el CUIT/CUIL — `dniCbu.dniFromIdDoc`, una sola función):** 11 dígitos con prefijo de
  persona (20/23/24/27) y verificador válido ⇒ los 8 del medio sin ceros a la izquierda; 7–8 dígitos ⇒ DNI; empresa (30/33/34),
  verificador malo, otro largo, dos documentos distintos, texto con otros números ⇒ nada. Fuentes, por jerarquía:
  1. **manual** (admin general, con rastro) — nada lo pisa;
  2. **banco**: SOLO una transferencia ENTRANTE que la carga AUTOMÁTICA vinculó con el comprobante que mandó ese mismo cliente
     (`matchStatus:'auto_charged'` + `chargeSource:'auto'`). hgcash = `BankMovement.fromCUIT`. Finpro = clave inequívoca de origen en el
     aviso (también anidada, nunca dentro de un objeto de destino) o `fromCUIT` con la marca `fromCUITSource:'coelsa:<doc>'` (la pone
     el webhook cuando consultó a Coelsa por el CVU de origen); sin marca ⇒ se consulta a Coelsa en el momento o no se aprende;
  3. **comprobante** (IA): con la función activa se piden `documento_origen` y `documento_destino` por separado. Se aprende SOLO si es
     una transferencia HACIA nosotros: destino leído = un CBU/alias nuestro (el de todos, cuentas con API o la especial), origen que NO
     es una cuenta nuestra, nombre del ordenante leído y que no se parece al de un titular nuestro ni al del destinatario.
     Decisión del dueño: el comprobante SÍ activa el CBU especial por sí solo.
  Siempre se descarta un documento igual al del destinatario o a uno NUESTRO: `ownDocs` de la tarjeta + CUIT de las cuentas Finpro +
  los que el banco informa solos (`toCUIT` de entrantes y `fromCUIT` de salientes de `BankMovement`, `_dniCbuOwnAuto`, memoria 15 min).
- **No pisar:** el primer DNI queda; uno distinto de igual o menor jerarquía se anota aparte (`dniOther*` + contador). El banco
  reemplaza al del comprobante (queda `dniPrev*`). Escrituras condicionales (multi-instancia).
- **Alertas para el admin general** (`Config['dnicbualerts']`, últimas 30, DNI enmascarado): un DNI que ya está en 3 cuentas no se
  asigna a la siguiente (`SHARED_MAX`); el MISMO documento distinto que le llega 3 veces a un cliente (`OTHER_ALERT_AT`: el guardado
  puede ser el equivocado). Ninguna frena cargas.
- **Comprobante al CBU especial:** nace `bankMatchStatus:'special_cbu'` (valor nuevo), fuera del matcheo con el banco con API en los dos
  sentidos, con nota al cajero. Esa decisión es lo único que corre ANTES de crear el comprobante (solo lee configuración); los avisos
  y el DNI van después y sin `await`: no demoran ni pueden romper la carga automática.
- **Panel:** cartel en el chat (`#chatDniCbuBanner`) con motivo, DNI y selector Automático / CBU especial / CBU normal; distintivo en
  Usuarios (`cbuSpecial`). **Roles (lista de permitidos):** ver el cartel y el DNI = admin, depositor, withdrawer; cambiar modo =
  admin, depositor; DNI a mano, config y recorrida = admin. Publicistas y clientes: nada. `comunidad` no ve cartel, DNI ni distintivo,
  pero SÍ recibe (como todas) las notas internas del chat: por eso esas notas NO llevan el DNI, ni enmascarado.
- **Recorrida** (`POST /api/admin/dni-cbu/backfill`, botón, solo admin general): cargas automáticas ya hechas, de la más vieja a la
  más nueva, tandas de 300 / 25 s, sin consultas al banco ni notas en los chats. No corre sola ni al arrancar.
- **Privacidad:** los 16 campos nuevos de `User` son `select:false` y sin default; DNI enmascarado en logs (`maskDni`) y fuera de las
  notas; ninguna ruta de cliente recibe DNI ni modo; botones del panel por `data-dc-*`; el texto crudo de la IA no guarda documentos.
- **Índices:** `dni_exists_1` y `cbuMode_exists_1`, parciales por `$exists:true` (con `$type:'string'` el planificador no usaba el
  índice: 59.999 de 60.000 documentos examinados; ahora 1). Nombre propio: conviven con el índice viejo si alguna base lo creó.
  Nunca escribir `dni: null` (se borra con `$unset`).
- **Límites conocidos:**
  1. El DNI "por el banco" es el de QUIEN PAGÓ. Si a un cliente le transfiere otra persona y manda él el comprobante, queda el DNI de
     esa persona hasta que el admin general lo corrija (la alerta de "documento distinto repetido" ayuda a verlo).
  2. Una transferencia asignada o cargada A MANO no enseña DNI (decisión conservadora: ahí cae la plata de terceros). Esos clientes
     se identifican por comprobante o a mano.
  3. Un comprobante que no muestra el CBU/alias de destino (solo el nombre) no enseña DNI.
  4. Si hgcash no manda `fromCUIT` en la práctica, el DNI saldrá del comprobante o a mano (la tarjeta muestra la cobertura por banco).
  5. Los comandos escritos a mano por el equipo con un CBU tipeado son texto fijo: no pasan por la función.
  6. Cierre diario (#155): lo que entra a la cuenta especial se carga a mano; con origen "otro banco" el cierre lo lista aparte, con
     otro origen sale como "carga sin transferencia". La nota al cajero lo dice. No se tocó la lógica del cierre.
  7. Un CBU especial con verificadores que no cierran pide confirmación. "Borrar DNI" deja al cliente como sin DNI (se re-aprende).
- **Tests:** `node scripts/test-dni-cbu.js` (346, con control de mutación). E2E local con server real: llave apagada = 17 salidas
  idénticas a `main`; prendida 30/30; arnés del auditor (dos instancias) 16/16.

**Ronda de auditoría (2026-12-06) — qué se corrigió:** H1 (se anotaba el DNI de NUESTRO titular cuando el cliente reenviaba el
comprobante de un pago nuestro) → reglas del punto 3 + documentos propios detectados solos + nombres por palabras (`nameLike`: orden,
acentos, iniciales) + aviso en la tarjeta si no hay ningún documento nuestro. H2 → índices por `$exists`, aprendizaje después de crear
el comprobante y sin esperar. H3 → marca explícita `fromCUITSource`, búsqueda anidada sin entrar a objetos de destino, un segundo
aviso se lleva su marca en la misma escritura. H4 → vínculos a mano no enseñan + alerta de documento distinto repetido.

**Guía de réplica (#242) — archivo + ancla de texto. Llevar TAMBIÉN `docs/ARCHITECTURE.md` §17 y el gotcha + la regla del owner de `CLAUDE.md`.**
1. Copiar tal cual `src/services/dniCbu.js` y `scripts/test-dni-cbu.js`.
2. `src/services/featureFlags.js`: `dniCbu: false` AL FINAL de `DEFAULTS` + su texto en `LABELS`. Ajustar los tests que listan llaves
   (`test-sorteos-rules.js`, `test-registration-mode.js`).
3. `src/models/User.js`: bloque `// ── #242 CBU POR DNI` (16 campos `select:false`) + los dos índices `*_exists_1`.
   `src/models/Comprobante.js`: `'special_cbu'` en el enum de `bankMatchStatus`. `src/models/BankMovement.js`: `fromCUITSource` (sin default).
4. `src/services/comprobanteAiService.js`: `USER_TEXT_DOCS`, `OUTPUT_SCHEMA_DOCS`, `analyzeComprobante(content, opts)`, `payerDocs`
   (solo texto o entero), `rawText` sin documentos (también en el camino de error), export `_docsRequest`.
5. `server.js`:
   - `const dniCbu = require('./src/services/dniCbu');` junto al `require` de featureFlags;
   - el bloque entero después de `// ===== fin #231 REGISTRO POR INVITACIÓN =====` (después de `authMiddleware`);
   - `analyzeComprobanteFromMessage`: `_dcCfg` antes de `comprobanteAi.analyzeComprobante(`; `_dniCbuComprobanteDest` + `_dcSpecial` en el
     `Comprobante.create` de "No es duplicado"; `_dniCbuAfterComprobante(...).catch(() => {})` (SIN await) y `if (_dcSpecial) return;`
     antes de `hgcashMatchFromComprobante(`;
   - `if (!assign) _dniCbuLearnFromMovement(...).catch(() => {})` en `hgcashAutoCarga`, tras el update del `BankMovement` (único punto);
   - Finpro: `_dcMark` / `fromCUITSource` en `_finproIngestIncoming` (alta y actualización) y `fromCuitSource = 'coelsa'` donde el webhook
     llama a `finpro.lookupPayerCached`;
   - `_cbuForUser` en `app.post('/api/admin/send-cbu'` (con `special` solo si `dniCbu.canView(rol)`), `app.get('/api/config/cbu'`,
     `app.post('/api/cbu/request'`, `app.post('/api/messages/welcome'`;
   - `_systemFactsForAi` (línea de la segunda cuenta) y `await _dniCbuDecorateUsers(req, users)` en `app.get('/api/admin/users'`.
   - Si el repo tiene OTRO punto que le muestre el CBU al cliente, pasarlo por `_cbuForUser` (buscar `getConfig('cbu'`; acá el test cuenta 13).
6. **Dependencias del bloque** (el test las verifica una por una): `featureFlags, getConfig, setConfig, User, BankMovement, Config,
   logger, _emitAdminOnlyChatNote, _digits, authMiddleware, adminMiddleware, _factsCache`; varias cuentas hgcash: `_hgAccounts`; Finpro:
   `finpro, _fpList, _fpCuitOf, _fpHolderOf, _fpAccountCvus, _fpAccountOfMovement, _fpActiveAccount, _fpEnvAccount, _fpCtx`.
   **Repo SIN Finpro o sin varias cuentas hgcash:** NO dejar la llamada tal cual — `_dniCbuDep` corta el arranque de la función fuera de
   producción y en producción lo grita en el log. Quitar esas líneas de `_dniCbuOwn` / `_dniCbuTaken` / `_dniCbuLearnFromMovement`
   (y los pasos de Finpro del punto 5), sacar el nombre de la lista `DEPS` del test y sumar en su lugar las cuentas que ese repo tenga.
7. Panel: `index.html` (`#chatDniCbuBanner` tras `chatFraudBanner`; tarjeta `dniCbuHeader` / `dniCbuForm` en COMANDOS); `admin.js` (bloque
   `// ====== #242 CBU por DNI` … `// ====== fin #242 CBU por DNI ======` + 5 enganches marcados `#242`); `admin-sw.js` +1 y los literales de versión de los tests.
8. Correr `node scripts/test-dni-cbu.js`, `node scripts/check-tdz.js`, el grep de funciones duplicadas y todos los `scripts/test-*.js`.

### 241. 🎚️ Tope del bono de historia CONFIGURABLE (de fábrica 30, de 1 a 100) — admin-sw v107
**Estado: en `main`, con auditoría independiente (sin hallazgos altos ni medios). No toca `platform.js` ni `jugaygana.js`.**

**#241b — ajustes de la auditoría (todos bajos):** el tope para MOSTRAR en la app (`/api/stories/public` y `/active`) va con memoria
de 20 s (`_storyBonusCapShown`; antes cada pedido público leía la base) — los caminos de plata siguen leyendo sin memoria; las
respuestas de alta / edición de una historia devuelven `bonusPctNow` con el tope vigente (caían a 30); el error "no se pudo confirmar
el guardado" ya no dice "probá de nuevo" (el valor pudo haber quedado guardado); el `confirm` de BAJAR el tope avisa que quien
reemplazó un bono menor por el de historia se queda con el recortado. **Límites conocidos:** (1) si el tope cambia entre el cálculo
previo y la reserva de una misma carga, esa carga puede llevar el bono menor (nunca dos, nunca de más); (2) solo queda el último
cambio del tope (`updatedBy` / `updatedAt` + log), sin historial; (3) al bono de historia le rige el tope en pesos global de los
lotes (% completo hasta `firstCapARS`, resto al `firstExcessPct`): historia 100% con carga de $10.000 = +$6.000.

**Decisión del dueño (2026-12-06, textual):** "máximo 30, pero se puede subir hasta 100% en el panel, obvio todo modificable, pero
de base q este tope 30%". Solo cambia el tope del BONO DE HISTORIA; el 30% del resto de lo automático no se toca.

- **Config nueva `Config['storyBonusCap'] = { pct, updatedBy, updatedAt }`** (clave aparte: `storiesConfig` se pisa entera al guardar
  los valores por defecto). Entero 1–100, de fábrica 30. Falta / inválida / la base no contesta ⇒ 30, nunca el máximo. Sin memoria:
  se lee de la base cada vez (`getStoryBonusCap`), así vale al instante en todas las instancias.
- **Rutas** `GET|POST /api/admin/stories/bonus-cap` (`_storiesAdminMw`: sesión → rol de panel → llave → solo admin general).
  Validación estricta (`_storyBonusCapParse`); pasar de 30 exige `confirmOver30:true` (el panel lo manda tras un `confirm`).
- **Todos los puntos donde el 30 limitaba el bono de historia** (antes `STORY_BONUS_MAX_PCT`, que ya no existe):
  1. alta de la historia (`POST /api/admin/stories`) → valida contra el tope vigente;
  2. reclamo (`claim-bonus`) → el PromoBonus nace con `min(% de la historia, tope)`; "ya lo tenés" contesta lo que rinde hoy;
  3. `_storyPublic` (lo que ve la app) → recorta al tope vigente; el panel recibe además `bonusPctNow`;
  4. `limits.bonusMaxPct` de `GET /api/admin/stories` → el tope vigente (+ `bonusCap`);
  5. `_getActivePromoBonus` (tope de LECTURA) → historia: tope vigente; lo demás EXACTAMENTE como estaba;
  6. `claimAutoPromoPercent` y `_peekLoteBonusAmount` → **antes no recortaban nada** (el bono nacía ≤ 30 y alcanzaba); ahora un
     bono de historia rinde `min(% guardado, tope leído en ese momento)` en los dos (`_storyBonusEffPct`), así la previa que compite
     con el bono general y la reserva ven el mismo %;
  7. modelo `Story.bonusPct` `max: 30` → `max: 100` (máximo absoluto; el tope real lo pone el server);
  8. panel: campo `stBonusPct` (nace con `max="30"`, lo sube el valor del server) y textos.
- **OJO — corrección a un supuesto del pedido:** los LOTES no tienen (ni tuvieron) el tope de 30%: `_getActivePromoBonus` los exceptúa
  ("los configura un agente a mano") y el alta de un lote acepta hasta 200%. Un lote común de 50% se aplica al 50% antes y después de
  este cambio (medido en `main` y en la rama: mismo resultado). NO se les agregó un tope: sería cambiar plata que nadie pidió.
- **Bajar el tope:** manda siempre al aplicar. Los bonos ya reclamados con más % se aplican recortados (el guardado no se reescribe:
  si el tope vuelve a subir, rinden otra vez lo guardado); las historias publicadas con más % quedan pero se reclaman y aplican
  recortadas. El panel lo dice y, al guardar, avisa cuántas quedaron por encima (`overCap`). Su texto / imagen "en 1 toque" / aviso
  ya enviado siguen mostrando el % viejo: pausarlas y publicar una nueva.
- **Interacciones revisadas:** (a) bono general #224 y lotes: previa y reserva usan `_storyBonusEffPct` ⇒ mismo %; e2e: general 40%
  vs historia con tope 50 gana la historia, con tope 20 gana el general y el de historia no se consume (manual y banco). (b)
  `_storyBonusBlocker` sin cambios (la regla no depende del 30); el reclamo compara con el % recortado y `_storyBonusReconcile`
  compara contra lo que NO es historia lo que el bono rinde hoy (`pctEff`), y entre bonos de historia el % guardado (determinístico).
  (c) **tope en pesos — decisión tomada, la más conservadora y SIN regla nueva:** al bono de historia le sigue rigiendo el tope global
  de los bonos de lote (#172: el % completo hasta `firstCapARS`, de fábrica $5.000, y el resto de la carga al `firstExcessPct`, 20%).
  Historia 50% + carga $10.000 = $3.500 (no $5.000). Historia 100% + carga $10.000 = $6.000. **Queda para el dueño:** si quiere que
  un bono de historia grande rinda el % completo sobre toda la carga hay que darle un tope propio (no se hizo). (d) rollover
  `bonoAuto`, `_giftMeta` y las references: sin cambios (los caminos de carga no se tocaron). (e) historias automáticas: siguen sin bono.
- **Panel:** card "🎚️ Tope del bono de historia (%)" en 📽️ Historias (valor actual, 1–100, texto "de fábrica 30; con más de 30
  supera el tope de los demás bonos automáticos", qué pasa al bajarlo), `confirm` al guardar más de 30 y al bajarlo; el alta valida
  contra el tope vigente y el `confirm` de publicar avisa si el bono pasa de 30. admin-sw v106 → v107.
- **Límites conocidos:** (1) si el tope cambia en los milisegundos entre la previa y la reserva de una misma carga, la previa pudo
  comparar con el % viejo: nunca se suman dos bonos, a lo sumo esa carga lleva el menor. (2) Con la base sin contestar en plena carga
  el bono de historia rinde 30 aunque el tope sea mayor (lado seguro para la casa). (3) Un bono de historia de más de 30 reemplaza un
  lote / ruleta % automático MENOR de una carga (regla de siempre, ahora con más rango); si después se baja el tope, ese cliente se
  queda con el de historia recortado. (4) El cambio de tope queda en el log y en `updatedBy` / `updatedAt`; no hay historial.
- **Verificación:** `node --check`; `check-tdz`; sin `function` duplicadas; los 25 `scripts/test-*.js` exit 0 (`test-stories.js`
  211 verificaciones, sección 10 nueva con 9 mutaciones); e2e con server real (mongod en memoria + JUGAYGANA falsa, 127.0.0.1): 19
  de 19, y con la llave `stories` apagada el guion base (cargas manuales y por banco, lote 50%, bono general) da un resultado
  byte a byte idéntico al de `main`.
- **Archivos:** `server.js` (bloque #237 + 3 lectores de fuera), `src/models/Story.js`, `src/services/storyAutopilot.js` (comentario),
  `public/adminprivado2026/{index.html,admin.js}`, `public/admin-sw.js`, `scripts/test-{stories,datos-ia,auto-notices}.js`,
  `CLAUDE.md`, `docs/ARCHITECTURE.md`.

### 240. 🛑 Pago DOBLE de regalos en la JUGAYGANA vieja: `creditUserBalance` reenviaba a ciegas ante HTML / cuerpo vacío / texto plano
**Estado: rama `fix-p0`, con DOS pasadas de auditoría independiente (visto bueno en la segunda) + una 3ª ronda chica (#240c: test y docs); va a `main` tras esta ronda. Todavía no desplegado. Toca `jugaygana.js` (`creditUserBalance`, `ensureSession`, `_verifyMoneyByBalance`) + test nuevo. No toca `platform.js`, `server.js`, `strictUnclear` ni la PWA.**

**El defecto (PARTE 0 de la auditoría fase2-t4, reproducido contra una JUGAYGANA falsa).** `creditUserBalance` miraba
`isSessionError(data)` ANTES que `isHtmlBlocked(data)`, y `isSessionError` también da true para HTML. Entonces una respuesta HTML con
200 (Cloudflare) hacía "renovar sesión y REENVIAR" el `DepositMoney` sin mirar el saldo: si la plataforma ya lo había procesado, el
regalo entraba DOS veces. Lo mismo con un cuerpo vacío o un texto plano de un proxy con 200: caían en "rechazado por la API" y el
bucle reenviaba. Afecta a todo lo que regala por la vieja: reembolsos, ruleta, fueguito (`makeBonus` delega acá), bono manual y de
la carga, lotes, bono general, historias, sorteos, parte bono de la devolución de un retiro. El #151 había cerrado timeout y HTML
"puro", pero no este orden. Medido antes: `html200+` → 2 envíos, 2 aplicados; `empty+` y `text+` → 2 y 2; con dos HTML seguidos,
resultado "AMBIGUO" con 2 ya aplicados.

**El arreglo (`jugaygana.js`, `creditUserBalance`).** Un envío por intento, y la respuesta se clasifica en este orden:
1. **HTML → AMBIGUO**: se verifica por saldo (lo de siempre: confirmado ⇒ éxito `verifiedByBalance`; saldo sin cambios ⇒ recién ahí
   se reenvía; no se puede saber ⇒ `ambiguous:true`). La sesión se invalida igual (por si el HTML era un login vencido), pero ya no
   se reenvía nada sin mirar el saldo.
2. `success` ⇒ éxito.
3. **Cuerpo vacío / texto plano / `null` / objeto sin `success` ni `error` → AMBIGUO** (misma verificación).
4. **JSON de rechazo con error de sesión** (`success:false` o `error` + token/sesión inválida) ⇒ la API NO procesó: se invalida la
   sesión y el intento siguiente la renueva ANTES de enviar. Es el único caso que reintenta sin verificar saldo.
5. Otro JSON de rechazo ⇒ fallo común (reintenta hasta 3, como antes).
Además: cuando la sesión quedó invalidada el reintento no espera el backoff (ya esperó la verificación). Un 401 / 403 sigue siendo
ambiguo (axios tira) y NO invalida la sesión (la lectura de saldo la renueva sola).
La lógica de la verificación por saldo (`_verifyMoneyByBalance`) no cambió en esta parte (ver #240b: presupuesto y tolerancia). El resultado conserva la forma (`success` / `ambiguous` / `error` /
`verifiedByBalance`); los textos nuevos de `error` son `Sesión inválida en JUGAYGANA` y `respuesta sin formato reconocible de JUGAYGANA (…)`.

**Costo (decirlo claro).** (1) Más resultados **ambiguos**: lo que antes "se arreglaba solo" reenviando ahora, si el saldo no se puede
leer o se movió distinto (cliente jugando), queda FRENADO con alerta `_alertMoneyAmbiguous` y lo resuelve una persona (reembolso en
verificación, giro de ruleta `VERIFICAR`, fueguito en `cashRewardHolds`, premio de sorteo en `payHold`). (2) **Unos segundos más**:
un HTML que antes se reenviaba al instante ahora espera la verificación (medido: procesado ⇒ confirmado en ~3 s; sin procesar ⇒
reenvío a los ~8 s; tres HTML seguidos sin procesar ⇒ fallo limpio a los ~23 s; saldo ilegible ⇒ ambiguo a los ~45 s, que es el tope
de punta a punta desde el #240b). (3) Un rechazo "raro" (JSON sin `success`
ni `error`) también se verifica por saldo en vez de reintentarse al instante; con `noRetryAfterAmbiguous` (sorteos) queda ambiguo.


**#240b — 2ª ronda (correcciones del auditor, misma rama).** Medido con el arnés del auditor (JUGAYGANA falsa, axios real, esperas ×25):
| Escenario (un regalo) | 1ª versión del arreglo | ahora | `main` |
|---|---|---|---|
| HTML en el envío + saldo ilegible después | ~123 s, 2 logins, ambiguo | **~45 s**, 2 logins, ambiguo | 0 s, PAGO DOBLE |
| Cloudflare sostenido tras el envío (login incluido) | ~150 s, **54 logins**, ambiguo | **~7 s, 3 logins**, ambiguo | ~5 s, 3 logins, fallo limpio |
| 8 regalos a la vez, Cloudflare sostenido | ~150 s, 54 logins | **~7 s, 3 logins** (los 8 ambiguos) | ~5 s, 3 logins |
| HTML procesado (saldo legible) | ~3 s, confirmado | ~3 s | PAGO DOBLE |
| HTML sin procesar ×1 / ×3 | ~8 s OK / ~23 s fallo limpio | igual | 0 s / 8 s |
- **Presupuesto de tiempo** (`CREDIT_BUDGET_MS` 45 s, `_mkBudget` / `_within`): sesión, búsqueda, envío y lecturas de saldo corren contra
  el presupuesto; el saldo previo tiene tope propio (10 s; si no llega se envía igual, como siempre sin `before`). Pasados 30 s
  (`CREDIT_NO_RESEND_MS`) no se empieza un envío nuevo. Al agotarse: con cualquier intento sin respuesta clara o un envío en vuelo ⇒
  `ambiguous:true` (nunca fallo limpio). Consecuencia: un timeout completo (20 s) deja lugar a UN reenvío; si ese tampoco contesta
  antes de los 45 s ⇒ ambiguo (antes: tercer intento y, con suerte, fallo limpio a los ~60–100 s).
- **Enfriamiento del login** (`LOGIN_COOLING`, 30 s, en `ensureSession`): tras 3 logins fallidos no se insiste por 30 s; lo que necesita
  sesión falla ANTES de enviar (fallo limpio, "No hay sesión válida") y la verificación de un regalo se corta como saldo ilegible.
  Pasados los 30 s el próximo pedido vuelve a loguear solo. **Costo:** después de una caída del login (≥ ~5 s, 3 intentos), cargas /
  retiros / regalos de TODOS fallan rápido durante 30 s aunque la plataforma haya vuelto en ese rato (antes cada operación volvía a
  probar 3 logins). Vale para todo `jugaygana.js` (y `jugaygana-movements.js`, que usa la misma sesión).
- **La invalidación de la sesión ante un HTML se queda** (medido): sin ella, una sesión vencida que contesta HTML también en la lectura
  de saldo deja TODOS los regalos ambiguos a los 45 s; con ella se resuelve con 1 login. Con el enfriamiento ya no hay tormenta (3
  logins). La invalidación ante 401 / 403 que había sumado la 1ª versión se quitó: era redundante (la lectura de saldo renueva sola).
- **Tolerancia de la verificación** (`_verifyMoneyByBalance`): `min(max($1, 1%), mitad del monto)`, como VIPCARGAS. Antes un regalo de
  $1 o menos con el saldo SIN cambios quedaba "confirmado". Vale también para cargas / retiros (misma función).
- **Rutas que esperan el regalo en línea** (revisado, sin tocar): reembolsos ×3, ruleta (giro y reintento), fueguito, bono manual,
  sorteos y la carga manual (bono general / del agente / app / lote: uno solo por carga) esperan UNA llamada ⇒ ≤ ~45 s + lo previo.
  Pueden pasar de 50–60 s solo si lo previo también está lento: carga manual y devolución de un retiro rechazado (fichas por
  `depositToUser` + parte bono, en serie). OJO: `depositToUser` verifica por su cuenta y esa verificación NO tiene presupuesto
  (no se tocó: decisión del dueño) — **medido ~81 s** con el login bloqueado (corrección de la auditoría: acá decía "hasta ~40 s más").
- **LÍMITE CONOCIDO — peor caso de la carga manual de A (pendiente de decisión del dueño):** carga lenta ~23 s + bonus hasta 45 s
  ≈ **68 s** en una sola request; con el saldo ilegible, ~**81 s la carga sola**. Las dos pasan el corte habitual del balanceador
  (~60 s): el agente puede ver error con la carga ya hecha. Es MEJOR que `main` (ahí el bonus solo podía tardar 123–150 s), pero no
  está resuelto: la solución es traer la espera acotada de VIPCARGAS ("esperar 20 s y cerrar en segundo plano", `LOTE_MANUAL_WAIT_MS`,
  + el barrido y la guarda de su #129m), que acá no existe. No se hizo en esta ronda: lo decide el dueño.
- **Test:** `scripts/test-credit-no-blind-resend.js` suma presupuesto, enfriamiento (y que se recupera solo), sesión vencida con HTML en
  todo, regalo de $1, y 4 mutaciones más (sin presupuesto, sin enfriamiento, sin invalidar ante HTML, tolerancia vieja): 35 comprobaciones.
- **#240c — 3ª ronda (huecos del test que marcó la 2ª auditoría; sin cambios en `jugaygana.js`).** `scripts/test-credit-no-blind-resend.js`:
  la JUGAYGANA falsa acepta respuestas demoradas (`d15:reject`) y un "saldo ilegible al instante" (`emptyLookup`); 3 casos nuevos —
  dos rechazos JSON lentos + tercer envío colgado ⇒ AMBIGUO (3 envíos, 45 s); dos rechazos lentos que pasan los 30 s ⇒ fallo limpio
  con 2 envíos (no se empieza un tercero); la espera de la verificación se corta a los 45 s — y 3 mutaciones nuevas detectadas (sin
  el corte de los 30 s; envío en vuelo no marcado dudoso; espera de la verificación sin presupuesto). 41 comprobaciones.

**LÍMITES CONOCIDOS, sin corregir (decisión del dueño):**
- **"Aplicado tarde".** Si la plataforma procesa el primer envío DESPUÉS de que se vio el saldo sin cambios (medido: HTML o corte y
  el crédito entra a los 9 s / 30 s), el reenvío también entra = pago doble. Solo lo cubre `opts.noRetryAfterAmbiguous` (corta como
  ambiguo en vez de reenviar), que hoy usan únicamente los premios de sorteos; prenderlo para todos = más premios frenados.
- **Verificar por saldo se puede equivocar.** Falso "confirmado": el regalo NO entró pero el cliente gana jugando (o recibe una carga)
  por justo ese monto durante la verificación ⇒ se informa como pagado. Falso "no entró": el regalo entró y el cliente apuesta justo
  ese monto ⇒ saldo "igual" ⇒ se reenvía (doble). Dos regalos del MISMO monto al mismo cliente a la vez: un solo crédito puede
  confirmar a los dos. Son ventanas de segundos y montos exactos; no hay otra fuente (la JUGAYGANA vieja no tiene reference).

**Revisado en los otros clientes de la vieja — INFORMADO, sin tocar:**
- `jugaygana.depositToUser` / `withdrawFromUser`: el HTML ya se evalúa antes que la sesión (no reenvían a ciegas). Pero un **cuerpo
  vacío / texto plano con 200 se informa como fallo LIMPIO aunque se haya aplicado** (repro del auditor: "APLICADO pero informado como
  fallo limpio"). El arreglo es el `strictUnclear` que hoy usa solo el motor de mudanza; prenderlo para las cargas / retiros de
  clientes cambia cuándo quedan "ambiguos" ⇒ **decisión del owner** (gotcha "Retiro estricto solo para el motor").
- `src/services/jugayganaService.js` → `bonus()` (comisión de referidos de un usuario de la vieja, `referralPayoutService.js`): no
  verifica por saldo. HTML o timeout ⇒ fallo común ⇒ el pago queda fallido y se puede repetir a mano aunque haya entrado; y con
  401 / 403 de cuerpo no reconocible reenvía una vez. No es el mismo arreglo (hay que traer la verificación por saldo y enseñarle
  `ambiguous` a `referralPayoutService`): pendiente.
- `jugaygana-movements.js`: `makeBonus` delega en `creditUserBalance` (queda cubierto). `makeDeposit` / `makeWithdrawal` no se usan
  para plata (no multiplican ×100) y tratan HTML como fallo común.
- `jugayganaPublisherSessions.js`: solo crea usuarios, no mueve plata.

**Test nuevo:** `node scripts/test-credit-no-blind-resend.js` — JUGAYGANA falsa en 127.0.0.1 que cuenta los `DepositMoney` recibidos
y aplicados; 20 casos (HTML 200 / 403 / 503 procesado y sin procesar, vacío, texto plano, JSON sin formato, sesión inválida JSON,
401, rechazo normal, timeout, corte, saldo ilegible, saldo movido distinto, `noRetryAfterAmbiguous`) + **control de mutación** (tres
copias con el defecto repuesto tienen que pagar doble). Corre sin `node_modules` (cliente HTTP mínimo) o con el axios real
(`JG_TEST_NODE_MODULES=…`); `JG_TEST_FILE=…` lo corre contra otra copia (contra la versión anterior falla con "PAGO DOBLE").

**Despliegue:** no toca `platform.js` (no hace falta el protocolo de pausa de la mudanza). Las primeras horas mirar el log por
`AMBIGUO` / `[verify-saldo]` y las alertas 🛑: van a aparecer casos que antes pasaban callados (algunos eran pagos dobles).

## Sesión 2026-12-05

### 238b / 239b. 🛠️ Correcciones de la auditoría del Centro de avisos y el Piloto (H1–H12) — admin-sw v106
**Estado: en `main`, auditada dos veces. No toca `platform.js`, `jugaygana.js`, la PWA ni el motor de lotes.**

**#238c — 2ª pasada del auditor (visto bueno para `main` con las llaves apagadas):** (N1, MEDIA) `_anRowBatchIds` buscaba filas sin tope
superior de fecha y con `limit(10)`: con 10 o más días FUTUROS salteados a mano, la fila de hoy quedaba afuera y apagar la llave no
cortaba el lote en curso (medido: salieron 1.000 de 1.000). Ahora filtra de hace 2 días a hoy y ordena lo más nuevo primero (igual en
`_anCutStats`); test con 12 días futuros salteados. (B1) cuando un motor no consigue el turno de envío queda una línea en el log.
**Límites conocidos, sin corregir:** el recuento antes de cada lote agrega todos los lotes del mes (hasta 20 veces por día con el piloto
prendido todo el mes: si la consulta pasa los 20 s el envío FRENA a medias, lado seguro — mirar el registro las primeras semanas); si el
otro motor tiene el turno durante TODA la ventana horaria, ese día el que esperaba no manda (queda solo en el log); "Armar ahora" de la
Revisión semanal que falla después de contestar deja al panel diciendo "todavía no terminó".
- **H1 — "1 lote por cliente por día" no se cumplía mientras se goteaba** (el tope se miraba una vez al empezar; medido por el
  auditor: 150 de 150 clientes con dos lotes automáticos el mismo día). Dos arreglos: (1) **turno único de envío** — fila única
  `slot-send` en `AutoNoticeLog`: en todo momento hay a lo sumo UN envío automático en curso entre el piloto, el recorrido y todas
  las instancias. El que no consigue el turno NO espera ni toma su día: sale (`busy`) y prueba en su próximo pase ("mandar ahora"
  contesta 409). Tiene latido; uno sin latido hace 5 min se puede tomar y el anterior deja de mandar (sostiene el turno antes de
  cada lote). (2) **recuento antes de CADA lote**: `_anSend` vuelve a leer los lotes del día / mes y saca de la tanda a quien ya
  figure en un lote de hoy o haya llegado al tope del mes (queda anotado cuántos: `detail.dropped`).
  **Qué garantiza:** un lote automático nunca incluye a un cliente que YA figura en otro lote de ese día (a mano, de cronograma,
  de sorteos o de la otra función). **Qué NO garantiza:** (a) un lote que una PERSONA manda después (los lotes a mano no miran
  topes): ese cliente tiene dos ese día; (b) un lote a mano creado en el instante entre el recuento y la creación del lote
  automático; (c) los push de "Redactar" y las reglas viejas (`legacyNotifs`) siguen sin contar.
- **H2 — apagar y volver a prender la llave reanudaba el envío** (medido: 160 cortados y después 3 lotes más / 2.500 push, con la
  fila en "cortado"). Ahora **el corte es definitivo para ese día**: quien apaga marca la fila (`claimed → cut`, una escritura
  atómica sobre un documento chico) y `_anSend` relee la FILA antes de cada lote y después de crearlo. Vale igual para el tilde
  del recorrido. La fila guarda la verdad del corte (`cut`: procesados, cortados, los que no llegaron a un lote, previstos) y el
  panel la muestra. `_anEnd` devuelve lo que la fila dice, no lo que se quiso anotar.
- **H3 — avisos "a medias" de una instancia caída salían a los ~10 min con la llave apagada:** el corte ahora cubre también los
  `sending`. Uno que de verdad está saliendo termina igual y el motor de lotes pisa el valor con el resultado real (su escritura
  final no mira el estado); uno huérfano queda cortado. De esos no se sabe si llegaron.
- **H4 —** apagar el tilde repite el corte a los ~35 s / ~70 s / ~3 min (solo si sigue apagado) y `_anSend` lo detecta también
  después de crear cada lote. **H5 —** llave ilegible a mitad del goteo: frena con su texto ("no se pudo leer la llave; se frenó").
- **H6 —** los clientes se leen en orden estable (`_id`); con más de 60.000, cada pasada que manda arranca donde terminó la
  anterior (`scanLast`) y da la vuelta. Con 60.000 o menos es una sola consulta, como antes.
- **H7 — Revisión semanal:** (a) semanas por DÍA CALENDARIO argentino (los 7 días completos anteriores a hoy; hoy no entra), igual
  que el rótulo; (b) "regalado" = lo que Sorteos llama regalo (`SORTEO_GIFT_TYPES` + cargas con origen de regalo
  `SORTEO_GIFT_SOURCES`), en total (entran las Transaction sin `userId`), con la ruleta UNA vez desde los giros; (c) los lotes con
  el mismo nombre el mismo día se miden como UNO (hasta 60 lotes lógicos sobre 400 documentos); (d) "Armar ahora" contesta a lo
  sumo a los 8 s y el panel vuelve a pedir el informe.
- **H8 —** el recorrido NO excluye a los marcados por Alertas de estafa (esa función no guarda marcas por cliente): se sacó el
  comentario y el parámetro que lo insinuaban. **H9 —** una sola foto del Centro en vuelo por instancia. **H10 —** las filas
  llevan `kind` (`send` / `review` / `lock`): el registro del Centro ya no muestra las de la revisión ni el turno.
- **Dudas resueltas:** (i) `_anCut` ya no corta por firma sola: el lote tiene que estar anotado en la fila de la función Y estar
  firmado por ella (un staff llamado `sistema:piloto` no vuelve cortables sus lotes; no hay validación de caracteres del username
  que lo impida). Límite: un lote creado y no anotado porque la instancia murió justo ahí (≤ 1.000) no se corta. (ii) la lista de
  un lote se resuelve sin distinguir mayúsculas: si existe otro usuario cuyo nombre solo difiere en eso, ninguno de los dos entra
  (`_anListSafe`; una consulta más por lote).
- **Costo nuevo:** por cada lote automático, una agregación de lotes del mes + una consulta de usuarios + 3 lecturas / escrituras
  chicas de la fila y el turno. Con las llaves apagadas sigue en cero.
- **Test:** `scripts/test-auto-notices.js` suma H1–H10, (i), (ii) con mutaciones (incluidas las que habían sobrevivido).

### 239. 🤖 Piloto automático del Cronograma (réplica RECORTADA del #118b de VIPCARGASANTINOagostonuevo) — APAGADO de fábrica · admin-sw v105
**Estado: rama `fase2-t6` (resguardo `2406d57`, todavía no en `main`; corregido en #238b/#239b). Llave `autopilot`. No toca `platform.js`, `jugaygana.js`, la PWA ni el camino de envío de lotes / push / cronograma.**
- **Qué hace prendido:** UN aviso por día **sin regalo** (título + mensaje del plan: tema del día de la semana o feriado argentino)
  a UN grupo de clientes que va rotando. Sale por el camino de lotes de siempre (`_createNotifBatchFromBody`, `giftType:'none'`),
  firmado `sistema:piloto`; se ve en Lotes y en el calendario como cualquier lote.
- **Qué NO se trajo y por qué (decisión de fondo):** en VIP el piloto arma solo campañas CON bono (20–100%) y fichas. Acá los
  bonos automáticos están apagados por decisión del owner y todo lo automático lleva tope de 30%: el piloto **no crea nada con
  regalo ni deja "propuestas" guardadas**. Los días especiales muestran una IDEA de regalo como texto (≤ 30%) y la campaña la arma
  una persona con el formulario de siempre. Tampoco se trajeron las campañas pre-programadas (`ScheduledCampaign.autoKey`): el
  piloto decide a la hora de mandar y no escribe en `ScheduledCampaign`. No usa IA (en VIP tampoco: son reglas).
- **Topes y frenos (todos en el server):** horario 19:00–20:59 hora argentina ("mandar ahora" a mano: 10:00–20:59); 1 lote por
  cliente por día y `monthlyCap` por mes (2–31, de fábrica 8) contando TODOS los lotes (a mano, cronograma, sorteos, recorrido);
  solo clientes con la app instalada y avisos permitidos; hasta `NOTIF_BATCH_MAX_RECIPIENTS` (20.000) por día, en lotes de 1.000 que salen DE A UNO (el
  siguiente se crea recién cuando el anterior terminó de salir, con la llave releída SIN memoria antes de cada uno); si una persona ya mandó o programó algo MASIVO ese día en el Cronograma,
  no manda; cualquier lectura que falle ⇒ no manda. **Una vez por día entre todas las instancias** por la fila única
  `AutoNoticeLog.key = 'ap-<día>'` (si la instancia muere a mitad, ese día NO se reintenta solo).
- **OJO (#239b):** el tope de 1 por día y el freno de esta entrada se corrigieron en #238b/#239b (arriba): leer ESA para saber qué
  garantizan hoy. En particular, el corte es definitivo para el día y los lotes se recuentan uno por uno.
- **Freno de mano:** apagar la llave corta en la base los destinatarios que todavía no salieron (`recipients.delivery:'cut'`, que
  el motor de lotes no toma) — vale para todas las instancias; se repite a los ~35 s y ~70 s y cada instancia tiene un vigía de
  20 s. **Hallazgo del e2e (corregido antes de entregar):** ese corte en la base compite con el motor de lotes, que escribe todo
  el tiempo sobre el mismo documento; con los lotes de 5.000 creados todos juntos, 2 de 7 apagados tardaron ~41–46 s en cortar y
  en el medio salieron ~3.000 avisos. Por eso el envío ahora es por GOTEO: lo que todavía no salió no está en ningún lote, así que
  apagar la llave frena aunque el corte tarde — en el peor caso termina de salir el lote en curso (≤ 1.000). El corte se hace
  lote por lote con tope de 4 s y 4 intentos. Consecuencias: un día de piloto deja hasta 20 lotes de 1.000 en el historial, el
  envío completo tarda minutos, "mandar ahora" contesta a los 8 s "está saliendo" y, si la instancia que envía se reinicia a
  mitad, el resto de ese día NO sale (la fila queda "en curso").
- **Registro:** cada decisión (enviado / salteado y por qué / cortado / error) con las cuentas de cada filtro, en la tarjeta
  🤖 del Cronograma. Se puede saltear un día a mano y deshacerlo.
- **Límite conocido:** los avisos del sistema viejo de reglas (`legacyNotifs`) y los push de "Redactar" no dejan registro por
  cliente: NO cuentan para el tope (el panel lo avisa si `legacyNotifs` está prendida). Se miran hasta 60.000 clientes por pasada
  (si hay más, el registro lo marca).
- **Costo:** 3 consultas por día (clientes, lotes del mes, cronograma del día) + una lectura chica cada 3 s mientras está saliendo
  un lote; con la llave apagada, cero. Sin IA.
- Rutas (admin general): `GET /api/admin/cronograma-autopilot`, `POST …/skip`, `POST …/run-today`. Test: `node scripts/test-auto-notices.js`.

### 238. 🧭 Centro de avisos + 📏 Revisión semanal (réplica RECORTADA del #118a de VIPCARGASANTINOagostonuevo) — APAGADO de fábrica
**Estado: rama `fase2-t6` (resguardo `2406d57`, todavía no en `main`; corregido en #238b/#239b). Llave `notifCenter` (las dos secciones). Solo admin general.**
- **Centro de avisos:** foto de todos los clientes por segmento (nuevo / activo / enfriando / inactivo / perdido / lejano /
  olvidado) y "qué le toca hoy a quién" según los 14 pasos del recorrido. Lecturas acotadas (3 consultas, `maxTimeMS` 20 s, foto
  guardada 10 min).
- **Lo único que puede mandar solo** son los 2 pasos SIN regalo (bienvenida día 1 y recordatorio día 10 de los que nunca
  cargaron), y solo con el tilde propio "mandar solos" prendido (de fábrica APAGADO, aun con la llave prendida). Horario 17–19
  hora argentina, una vez por día (`nc-<día>`), mismos topes y freno que el piloto; apagar el tilde también corta.
- **Los 12 pasos con regalo (bono % o fichas) NO salen solos:** el panel muestra la lista de clientes y la SUGERENCIA (≤ 30%)
  para copiar y armar el lote a mano. En VIP esos pasos regalan solos; acá no (bonos automáticos apagados). `retentionJourney.batchBody`
  se niega a armar un paso con regalo.
- **No se trajo:** preferencias de avisos del cliente / "fatiga" (tocaba el camino central de TODOS los push y la PWA);
  recordatorios de "reclamá tu reembolso" (acá ya existen en las reglas viejas: se duplicaban, y eran hasta 300 llamadas a la
  plataforma por pasada); marcas `User.journey` (se reemplazó por "recibió un lote en los últimos 3 días ⇒ no entra").
- **Revisión semanal:** informe de los lunes (10–14 h, una vez por semana, `wr-<lunes>`) o a pedido (una cada 5 min): cargas,
  recompra, regalos vs cargas, conversión de lotes, reembolsos, app. Da un veredicto (impulsar / mantener / frenar) y
  recomendaciones. **No aplica nada sola** (en VIP ajusta sola el recorrido; acá solo guarda el informe en `Config['weeklyreview']`).
- Rutas: `GET/PUT /api/admin/notif-center`, `GET …/step-users`, `POST …/run`, `GET /api/admin/weekly-review`, `POST …/run`.
- Archivos nuevos: `src/models/AutoNoticeLog.js`, `src/services/{autopilotPlan,retentionJourney,weeklyReview}.js`,
  `src/utils/arCalendar.js`, `scripts/test-auto-notices.js`. Tocados: `server.js` (un bloque), `featureFlags.js`, panel
  (`index.html`, `admin.js`, `admin-sw.js` v105), `scripts/_mini-mongo.js` (`$lt`) y los 4 tests que verifican la lista de llaves / versión.
- **Con las llaves apagadas existe:** la colección vacía `autonoticelogs` con sus índices y 4 `setInterval` que solo leen la llave
  (memoria de 30 s). Rutas 404 `FEATURE_OFF`. Nada más.

### 237b. 🛠️ Correcciones de la auditoría de Historias (H1–H7) — PWA v86 · admin-sw v104
**Estado: en `main` (`5565b25`). No toca `platform.js` ni `jugaygana.js`.**
- **H1 (plata) — dos reclamos a la vez dejaban DOS bonos activos** (dos historias con bono; el auditor midió 6 de 8 con dos
  instancias y los dos se usaron en dos cargas). Ahora cada reclamo, con su bono ya guardado, **reconcilia**
  (`_storyBonusReconcile`): relee los activos del cliente y aplica una regla fija — entre bonos de historia gana el de mayor %
  (empate: menor id); el que pierde BORRA el suyo (puede reclamarlo después) y contesta 409 `HAS_BONUS` con lo que quedó; el que
  gana da de baja al resto (`status:'active'`, sin usos). Segunda pasada a los 4 s para un lote / ruleta % creado justo en el
  medio (esos caminos no se tocaron: dan de baja todo lo activo y crean el suyo, sin reconciliar). Límite conocido: esa segunda
  pasada vive en la memoria de la instancia; si se reinicia en esos 4 s, no corre.
- **H2 (plata) — apagar la llave no cortaba los reclamos en las OTRAS instancias por hasta 30 s** y ese bono se acreditaba con
  la llave apagada. Ahora: (1) el reclamo lee la llave SIN memoria (`featureFlags.isOnFresh`); (2) al apagar se barre ya, a los
  ~35 s y a los ~70 s; (3) cada instancia tiene un vigía (`_storiesFlagWatch`, cada 20 s) que barre cuando VE pasar la llave de
  prendida a apagada; (4) **cinturón** `_storyBonusUsable`: `claimAutoPromoPercent` y `_peekLoteBonusAmount` (el servicio de los
  lotes, no las rutas de carga) no aplican un bono de historia si la llave está apagada (leída sin memoria) o su historia está
  pausada / borrada / con el bono vencido: lo dan de baja y la carga entra sin él. Es la única línea nueva fuera del bloque
  (2 llamadas) y solo se evalúa cuando el bono encontrado es de historia.
  **"404 al instante" vale en la instancia que apaga**; las demás dejan de MOSTRAR historias en hasta 30 s (la plata, al instante).
- **H3 — pausar una historia con bono cierra el bono para siempre** (`bonusUntil` = ahora): reanudarla o extenderla no lo reabre.
  El panel lo avisa en el `confirm`.
- **H4 — un rechazo de la plataforma revivía un bono dado de baja**: lo cubren los barridos diferidos (también tras pausar o
  borrar una historia puntual) y, sobre todo, el cinturón (no se aplica aunque esté `active`).
- **H5 — el reclamo podía reemplazar un bono MEJOR**: `_storyBonusBlocker` rechaza con `HAS_BONUS` si el otro bono es un cartel
  que aplica el cajero (`autoApply:false`), tiene tope propio (`capARS` / `capExcessPct`), vale para todas las cargas o tiene un %
  igual o mayor. Solo se reemplaza un % automático, de una sola carga, sin tope propio y menor.
- **H6 — el error del reclamo no se veía** (el visor tapa el cartel de la app): ahora se muestra dentro del visor (`#storyMsg`).
- **H7 —** el visor nace con `display:none` en línea (no depende de `stories.css`); `_storyBonusCancel` exige las dos marcas de un
  bono de historia (código `historia` + id `st-…`); la imagen subida de una historia manual vencida hace más de 30 días se borra
  de la base (de a 20 por hora; la historia queda sin imagen); comentarios y docs corregidos (imagen por `https://` sin exigir
  extensión; `/img/`, no `/images/`; las rutas del panel dan 401 sin sesión; qué existe con la llave apagada).
- **Con la llave apagada existe:** 3 colecciones vacías con índices, 3 `setInterval` que solo leen la llave (uno nuevo: el vigía,
  cada 20 s, con la memoria de 30 s de siempre), 2 estáticos de la PWA y `features.stories` en `/api/config/access`.
- Tests: `scripts/test-stories.js` pasa a 160 verificaciones (mutaciones nuevas para H1, H2, H3 y H5).

### 237. 📽️ Historias + 📖 Cronograma historias (réplica ADAPTADA del #117 de VIPCARGASANTINOagostonuevo) — APAGADA de fábrica · PWA v85 · admin-sw v103
- **#237c — 2ª pasada del auditor (visto bueno para `main`), tres ajustes bajos:** (N1) un barrido GLOBAL de bonos de historia
  (los diferidos de ~35 s / ~70 s y el del vigía de cada instancia) solo corre si la llave, leída sin memoria, está apagada en ese
  momento: apagar y volver a prender en menos de ~70 s ya no da de baja bonos legítimos; (N2) en una carrera de reclamos, el bono
  perdedor de historia se BORRA en vez de quedar `expired` (el cliente puede volver a reclamar esa historia); (N3) el cinturón de
  las cargas reconoce "bono de historia" por código `historia` + id `st-…` (`_storyBonusIsStory`), no solo por el código.
**Estado: en `main` (`5565b25`), auditada dos veces. No toca `platform.js` ni `jugaygana.js` ni ningún flujo de carga.**
- **Qué es:** historias estilo Instagram en la app (botón "Historias" del header + anillo en el ingreso + visor a pantalla completa
  con reacciones). Las publica el admin general desde **📽️ Historias**; **📖 Cronograma historias** publica solas 5 historias de
  SERVICIO por día (cómo cargar, retirar, reembolsos, soporte…), con llave PROPIA también apagada.
- **Llave:** `featureFlags.stories` (COMANDOS → 🧩 Funciones nuevas, solo admin general), apagada de fábrica. Apagada: las 17 rutas
  contestan 404 `FEATURE_OFF` (las de la app antes de mirar sesión o base; las del panel: sesión → rol → llave, sin sesión 401), los motores salen sin consultar,
  la PWA no hace ni un pedido (`/api/config/access` → `features.stories:false`) y las cargas son idénticas a `main` (e2e comparado).
  Lo único que existe apagada: las colecciones vacías `stories` / `storymedias` / `storyviews` con sus índices (las crea el arranque).
- **Bono de una historia = un PromoBonus más (decisión de diseño, distinta del origen):** el bloque NO acredita plata ni engancha
  nada en las cargas. "Reclamar" crea un `PromoBonus` (`sourceRuleCode:'historia'`, `autoApply`, una sola carga, id fijo
  `st-<historia>-<usuario>`) y lo aplica el camino de los lotes que ya existía, en los dos caminos de carga (manual, hgcash, Finpro,
  bandeja) con todas sus reglas: va el mayor contra bono app y bono general, anti-multicuenta, `plat.creditUserBalance`
  (`rolloverFlow:'bonoAuto'`), ambiguo = frenar + alerta, Transaction `notif_batch_auto` (la que ya leen Sorteos / Datos IA / Alertas).
  En el origen era `User.storyBonus` + un hook propio en cada carga, se podía reclamar sin límite de veces y llegaba a 200%.
- **Tope 30%:** `bonusPct` 1–30. El WORKLOG del origen (#117) no registra una decisión del owner que exceptúe a las historias del
  tope de los bonos automáticos (solo describe el bono semanal de +100%; las excepciones escritas son para lotes y bono general).
  Además rige el tope global de los lotes de esta app (hoy: el % hasta $5.000 de carga y el resto al 20% ⇒ 30% sobre $10.000 = $2.500).
- **Reglas del reclamo:** solo clientes no bloqueados; una vez por cliente por historia; se rechaza si tiene un regalo de fichas
  pendiente, un bono "todas las cargas" o un % igual o mayor; reemplaza un % menor de una sola carga (afinado en #237b). Pausar o borrar la historia,
  o apagar la llave, da de baja los bonos reclamados SIN usar.
- **Archivos:** nada en disco. Imagen subida → `StoryMedia` en la base (png / jpeg / webp / gif validados por sus primeros bytes,
  ≤ 4 MB; nunca SVG ni HTML), servida con CSP cerrada. Imagen por URL: solo `https://` o `/img|/icons` del sitio, la carga el teléfono
  (el server no baja nada: sin SSRF). Fotos automáticas: SVG armado por `storyImage.js` con todo escapado. **Sin video.**
- **Métricas:** `StoryView` (fila única por historia + cliente, TTL 45 días): una vista / toque / reacción por cliente; límite propio
  de 90 pedidos por minuto por cliente; el equipo no suma.
- **NO se trajo (y por qué):** partidos de ESPN (el server salía a internet y esta app no tiene deportes); slot de la semana y fotos
  de juegos (no están en este repo); **historia automática semanal de +100%** (bono automático: apagados por decisión del owner y
  fuera del tope); tema "100% en tu primera carga" del cronograma; video (subirlo a la base no sirve en iPhone y un mp4 externo lo
  bloquea la CSP); historias personales por usuario; Centro de avisos (#118) y Piloto automático (no existen acá).
- **Archivos:** `server.js` (bloque `// ===== #237 HISTORIAS` … `// ===== fin #237 HISTORIAS =====` + `features.stories` en
  `/api/config/access`), `src/services/featureFlags.js`, `src/models/Story.js` · `StoryMedia.js` · `StoryView.js`,
  `src/services/storyAutopilot.js` · `storyImage.js`, PWA `public/js/stories.js` · `public/css/stories.css` · `index.html` ·
  `ui.js` · `auth.js` · SW v85, panel `index.html` · `admin.js` · `admin.css` · `admin-sw.js` v103, `scripts/test-stories.js`
  (124 verificaciones, con control de mutación) y las listas de llaves / versiones de 3 tests existentes.
- **Verificado:** `node --check`, `check-tdz`, sin funciones duplicadas, los 24 tests en frío, y e2e con server real + mongod en
  memoria + plataformas falsas (87 verificaciones: llave apagada = `main`; bono por carga manual / hgcash / Finpro / bandeja, vieja y
  mudado, acreditado / ambiguo / rechazado, contra bono general, lote y bono app; plata movida UNA vez).
- **No verificado:** el visor en un navegador / teléfono real (se ejecutó `stories.js` con un DOM de mentira, no se vio en pantalla);
  dos instancias reales publicando a la vez (está el índice único `autoKey`); entrega real de la notificación (Firebase falso).

### 236. 🔐 Seguridad: el rol `comunidad` podía cambiarle la contraseña a CUALQUIER cuenta (incluido el admin general) — cerrado
- **Qué pasaba (comprobado ejecutando la ruta real, en frío y en e2e; igual en `main`):** `POST /api/admin/change-password` decidía
  con una lista de PROHIBIDOS (`withdrawer` no puede; `depositor` solo clientes). El rol `comunidad` entra por `adminMiddleware`
  y no estaba en la lista ⇒ podía poner la contraseña que quisiera en cualquier cuenta — otra del panel o el admin general — y
  entrar con ella. En e2e sobre `main`: `comunidad` → cuenta `withdrawer` = 200 y la clave cambió.
- **Arreglo (mínimo):** la regla pasa a lista de PERMITIDOS. Solo `admin`, `depositor` y `comunidad` llegan; y la contraseña de una
  cuenta que NO es `role:'user'` la cambia SOLO el admin general. `comunidad` queda igual que `depositor` (solo clientes): el código
  dice que "funciona como un depositor" (`depositorMiddleware`), y sacarle del todo el cambio de clave de clientes sería un cambio
  visible que nadie pidió. Un rol nuevo nace sin permiso. Para el admin general, el depositor y el withdrawer no cambia nada.
- **Lo que NO se tocó (queda listado para decidir):** no hay otra ruta con el mismo patrón (lista de prohibidos que se olvida de
  `comunidad`). Sí hay rutas del panel SIN chequeo de rol (cualquier rol del panel, también `depositor` / `withdrawer` /
  `comunidad`): `POST /api/admin/cbu` (el CBU que ve el cliente), `…/users/:id/login-without-password`, `…/users/:id/verify-phone`,
  `PUT /api/admin/roulette/budget`, `POST /api/admin/roulette/test-spin`, `…/roulette/:id/retry-credit`, campañas de publicistas
  (`POST/PUT/DELETE /api/admin/campaigns…`), `…/bonus-strategy` (+ `/activate`), `PATCH …/notification-rules/:id`,
  `PUT …/encuesta/config`, `PUT …/inactividad/config`, `POST …/notif-batches`, `…/send-notification`, `…/promo-bonus/:id/use`,
  `DELETE …/commands/:name`, `…/canal-url`, `…/community`, `…/soporte-vip`, reseñas. Es deuda anterior, no de esta tanda.
- **VIPCARGASANTINOagostonuevo tiene el MISMO agujero** (misma ruta, misma lista de prohibidos; comprobado corriendo el test
  contra su `server.js`). No se tocó: hay que replicar este arreglo allá.
- **Test:** `node scripts/test-admin-change-password.js` (28 verificaciones: la matriz completa quién → a quién con el
  `adminMiddleware` REAL, + 2 mutaciones: con la regla vieja el agujero vuelve). Pasándole otro `server.js` muestra su matriz.
- **Despliegue:** no cambia nada visible salvo para una cuenta `comunidad` que intentara cambiar la clave de una cuenta del panel.

### 235. 🎰 Ruleta diaria: el premio en PLATA ahora queda en Transacciones + interruptor "Ruleta ACTIVADA" + "Exigir la app" + reiniciar la ruleta de UN usuario — lo que faltaba del #113 de VIPCARGASANTINOagostonuevo, adaptado — admin-sw v101
- **Qué pidió el inventario (FASE 2, tanda 4):** del #113 de VIPCARGAS acá faltaba (1) la Transaction del premio en saldo, (2) el
  interruptor de la ruleta y el "exigir app", (3) reiniciar la ruleta para un usuario. Lo demás del #113 (premios configurables
  en % / saldo / sin premio, cargas mínimas en N días, estadísticas del % extra) esta app YA lo tenía con su propio diseño
  (#164, #179, #180: el % vive en un `PromoBonus`, no en campos del `User`) → **no se tocó ni se reemplazó**.
- **Transaction del premio (sin llave: es solo registro).** Cuando el premio en plata se acredita (en el giro o en el reintento
  del panel), `_rouletteRecordPrizeTx` deja UNA Transaction `type:'bonus'` · `metadata.source:'daily_roulette'` · `spinId` ·
  `platform` · `_giftMetaFields(credit)` (#222) · id fijo `rlt-<giro>` (un giro nunca deja dos). Descripción: "Ruleta diaria —
  premio en saldo ($X)" (+ " · reintento" y quién lo hizo). Si no se puede guardar, el pago NO cambia (queda en el log).
  Los premios de antes del despliegue siguen sin Transaction (no se rellenan hacia atrás).
- **Nadie la confunde con una carga ni la cuenta dos veces** (revisados los 69 lectores de `Transaction` de server.js y src/):
  - Todo lo que mira **cargas** filtra `type:'deposit'` → no la ve: guardas de carga duplicada, "primera carga" / bonos
    automáticos, analítica de clientes y publicistas, estadísticas, cierre diario del banco (vínculo carga↔transferencia),
    referidos y niveles, inactividad, gate de la ruleta, `SORTEO_REAL_DEP`, `DIA_REAL_DEP`, radar (cargas).
  - Los que suman **regalos** ya contaban el premio desde `DailyRouletteSpin` (`credited`) y siguen igual, EXCLUYENDO la source
    nueva: Datos IA (`PROMO_TX`, ya la excluía desde el #233), Alertas de estafa (`fraudRadar`, ya la excluía desde el #232) y
    **Sorteos (`_sorteoLocalGifts`: se agregó la exclusión; sin ella el premio contaba doble)**.
  - **Devolución de un retiro rechazado** (`lastCredit`, decide qué parte vuelve como bonus): se agregó la exclusión, para que
    reparta exactamente como antes (sin esto, un premio de ruleta reciente hacía volver esa parte como bonus).
  - `getRefundNonDepositCredits` (suma `bonus` por usuario) es código muerto: nadie la llama (el test lo vigila).
  - **Sí cambia, a propósito:** el listado y el total "Bonos" de la sección Transacciones (ahora incluyen los premios de
    ruleta: es el pedido), las tarjetas del #222 ("regalos que jugaygana.io muestra como Carga" / "bonos unificados") si un
    premio salió por esa vía, y el renglón informativo `summary.transacciones.bonus` del cierre diario (nadie lo cruza con nada).
- **Reglas de plata que la ruleta NO cumplía y se corrigieron (sin cambiar lo que funcionaba):**
  - Excepción al acreditar (regla #226): antes CUALQUIER excepción quedaba como fallo limpio (reintentable sin preguntar). Ahora
    solo `platformNotSent`; cualquier otra queda `VERIFICAR:` + `_alertMoneyAmbiguous` (giro y reintento).
  - **Doble clic en "🔁 Reintentar" pagaba dos veces en la JUGAYGANA vieja** (medido en la prueba local sobre `main`: saldo
    1000 → 2000 con un premio de $500). Ahora hay una reserva condicional por giro (`retryLockAt`, 2 min — desde el #235b son 30 min, ver abajo; se suelta sola en
    un fallo limpio): el segundo pedido contesta 409 "ya hay un reintento en curso".
  - Un giro en `won` (sin resultado anotado: el pago original puede estar en curso) se reenviaba sin preguntar; ahora exige
    `force:true`, igual que un `VERIFICAR`.
  - Los errores de la plataforma pasan por `errToString` (antes podía guardarse `[object Object]`).
- **Interruptor + "Exigir la app" (config que NACE en el valor actual):** dos campos más en `Config['rouletteGate']`: `on` y
  `requireApp`, los dos `true` de fábrica y con cualquier config guardada antes. Panel → 🎰 Ruleta diaria → "Quién puede girar":
  tildes "Ruleta diaria ACTIVADA" y "Exigir la app instalada con notificaciones" (se guardan con el mismo GUARDAR, piden
  confirmación al destildar; solo admin general). Apagada: nadie gira (403 antes de escribir nada) y la tarjeta desaparece de la
  app sin tocar la PWA (el status ya no dice ni "elegible" ni "te falta algo"). Un panel viejo en caché que guarde sin esos
  campos NO los pisa, y el panel no los manda si no pudo leer la config (un fallo de carga no apaga la ruleta).
- **Reiniciar la ruleta para UN usuario** (`POST /api/admin/roulette/reset-user`, caja nueva en el panel, solo admin general):
  borra su giro de HOY y, si había ganado un bono % sin usar, da de baja ese PromoBonus. **Diferencia deliberada con VIPCARGAS:**
  NO borra un giro que ya pagó plata (ese premio cuenta contra el tope del día — "el total del día jamás supera el tope" — y es
  el que leen Sorteos / Datos IA / Alertas), ni uno en curso, ni uno para VERIFICAR. No mueve plata.
- **No se hizo (y por qué):** (a) la nota interna en el chat por cada premio en plata que tiene VIPCARGAS (ruido nuevo que nadie
  pidió; el premio ya se ve en Transacciones); (b) el modelo de % pendiente en el `User` + vencimiento a 24 h de VIPCARGAS
  (acá el % es un PromoBonus con días configurables: es otra función, ya resuelta); (c) apagar la ruleta de fábrica como en
  VIPCARGAS (acá está funcionando: nace prendida); (d) sumar `mergedBonus` de la Transaction de ruleta al descuento de Sorteos
  (hoy tampoco se descuenta: se dejó IGUAL que `main` para no mover puntajes; solo importa si el rollover de la ruleta es > 0).
- **PENDIENTES que quedaron a la vista (NO son de esta tanda; decidir con el owner):**
  1. **`jugaygana.js` reenvía un crédito cuando la JUGAYGANA vieja contesta HTML** (`isSessionError` trata el HTML de Cloudflare
     como "sesión vencida" ⇒ renueva y REENVÍA sin verificar por saldo). En la prueba local, si la vieja acredita y contesta
     HTML, el premio entra DOS veces (1000 → 2000 con $500) — igual en `main`. Afecta a todo lo que acredita por
     `creditUserBalance` en la vieja (reembolsos, fueguito, bonos…), no solo a la ruleta. No se tocó: es el cliente de plata
     compartido y pide su propia auditoría.
  2. El botón "🔁 Reintentar" del panel no sabe mandar `force`: un premio `VERIFICAR` solo se destraba por API. Tampoco hay un
     "ya entró" (marcar acreditado sin pagar) como en Sorteos / fueguito.
  3. `reset-daily` (el botón de siempre, toda la base) sí borra giros pagados: esos premios dejan de contar en el tope y en los
     informes. Ahora al menos quedan en Transacciones.
- **Tests:** `node scripts/test-roulette-prize-tx.js` (91 verificaciones: ejecuta las rutas REALES recortadas de server.js con un
  Mongo mínimo en memoria; 7 controles de mutación). E2E local con el server real, mongod en memoria y plataformas falsas
  (`scratchpad/f2t4/e2e/t4.js`): premio acreditado / ambiguo / rechazado / excepción antes de enviar, en la vieja y en un mudado;
  comparación contra `main` con los mismos pasos: Sorteos, Datos IA y Alertas dan EXACTAMENTE lo mismo.
- **Desplegar:** no toca `platform.js` ni el motor de mudanza. Back + panel (admin-sw v101). La PWA no cambió (sigue en v84).
  El campo nuevo `retryLockAt` no necesita migración.
- **#235b — correcciones de la auditoría (misma tanda, antes de ir a main):**
  · **Reserva del reintento: 30 minutos y solo se suelta la propia.** Con 2 min, un crédito lento a la JUGAYGANA vieja (3 intentos +
    verificación por saldo) seguía en curso cuando otro clic tomaba la reserva y enviaba de nuevo; y el fallo limpio soltaba la
    reserva sin condición (podía soltar la de otro pedido). Ahora `ROULETTE_RETRY_LOCK_MS` = 30 min (fijo, sin latido: el pedido
    HTTP no vive tanto), el fallo limpio suelta con `{ id, retryLockAt: <mi valor> }`, y un resultado AMBIGUO no la suelta
    (queda `VERIFICAR` + la reserva hasta vencer: ni con `force` se reenvía antes de 30 min — eso vale para un ambiguo DEL REINTENTO; un `VERIFICAR` / `won` del giro original no tiene reserva y acepta `force` enseguida: es decisión de la persona, que tiene que mirar el historial antes; y una reserva que quedó puesta, aunque vencida, exige `force`, #235c). Una excepción antes de enviar la suelta.
  · **Premio acreditado que no se pudo anotar.** (a) `retry-credit` mira la Transaction `rlt-<giro>` ANTES de pagar (antes y
    después de reservar): si existe, anota `credited` y NO paga, ni con `force`. (b) `_rouletteMarkCredited`: si después de un
    crédito exitoso el giro no se puede anotar (3 escrituras), queda `VERIFICAR: el premio SE ACREDITÓ…` + `_alertMoneyAmbiguous`
    — antes el giro original tenía un `.catch(() => {})` (quedaba `won` sin aviso) y el reintento respondía 500 dejando el giro
    `credit_failed` reintentable. La Transaction se intenta igual: es la marca que frena el reintento siguiente.
    `_alertMoneyAmbiguous` de la ruleta ahora recibe la plataforma (6º parámetro).
  · **"Reiniciar ruleta" (reset-daily):** sigue igual que siempre (cualquier rol del panel; todos vuelven a girar, también
    los que ya cobraron) con UNA protección nueva: no borra los giros con plata en tránsito — en curso (`won`), para VERIFICAR o
    con un reintento reservado — para no perder el rastro de un premio que pudo haber entrado. **Decisión del owner, pendiente:**
    si quiere que el botón sea solo del admin general y/o que quien ya cobró plata hoy NO vuelva a girar (hoy sus giros borrados
    dejan de contar en el tope del día y en Sorteos / Datos IA / Alertas).
  · Test `test-roulette-prize-tx.js`: 132 verificaciones (+ mutaciones G–L). admin-sw v102.

### 234. 🔗 Link de acceso también para CARGAS (depositor) y PUBLICISTAS — lo que faltaba del #112 de VIPCARGASANTINOagostonuevo, sobre el link que esta app ya tenía — APAGADO de fábrica — admin-sw v101
- **Qué faltaba:** esta app ya tenía su link de acceso (`autologin*`, `?al=`, "alta por agente", ver #107): un solo uso, 72 h, token de
  256 bits, en la base solo el SHA-256, canje por POST con reserva atómica, y el panel ya lo genera solo al crear un cliente.
  Del #112 de VIPCARGAS faltaba que lo puedan generar el **depositor** y el **publicista** (ruta propia + botón). NO se portó
  `accessLinkHash` / `?acceso=`: habría sido un segundo sistema de links.
- **Llave nueva `accessLinkStaff`** (COMANDOS → 🧩 Funciones nuevas → "Link de acceso para el equipo", solo admin general,
  **APAGADA de fábrica**). Apagada = todo como antes (solo el admin general). Prendida:
  - **Depositor:** la ruta de siempre `POST /api/admin/users/:id/autologin-link` lo acepta, SOLO sobre cuentas `role:'user'`.
    En el panel ve el 🔗 en Usuarios y el modal con el link al crear un cliente. (Ya podía cambiarle la contraseña a un cliente:
    el link no le da un poder nuevo.)
  - **Publicista:** `POST /api/admin/publisher-admin/users/:userId/autologin-link`, SOLO sobre usuarios que ÉL creó
    (`createdByEmployeeId` + `role:'user'`, el mismo doble chequeo de su cambio de contraseña). Un usuario ajeno, inexistente,
    orgánico o del panel contesta el MISMO 404 (no confirma que la cuenta existe). Cae bajo el prefijo ya permitido de su
    lockdown (`PUBLISHER_ADMIN_ALLOWED_PATHS` no se tocó). En "Mis usuarios" aparece "🔗 Link" y al crear un usuario se abre el
    modal con el link ya copiado. Su panel se entera de la llave por `accessLinkEnabled` (no puede leer `/api/admin/features`).
  - El `withdrawer` sigue sin poder. Nunca sobre cuentas del panel.
- **Seguridad:** las dos rutas emiten con `_issueAutologinLink` (mismo token / hash / vencimiento que siempre). El token solo
  viaja en la respuesta a quien lo pidió; no se escribe en el log ni en la base. Queda auditado quién lo generó
  (`autologinCreatedBy` = `depositor:<nombre>` / `publisher_admin:<nombre>`). Sin base ⇒ la llave vale apagada.
  Ojo (igual que siempre): generar el link deja al cliente con cambio de contraseña obligatorio aunque no lo abra.
- **Diferencias deliberadas con VIPCARGAS:** allá el depositor y el publicista lo tienen siempre → acá detrás de una llave
  (desplegar no cambia quién puede entrar a una cuenta); allá el alta devuelve el link en la misma respuesta → acá el panel lo
  pide con una segunda llamada (así ya funcionaba el alta del admin); allá un usuario ajeno contesta 403 → acá 404.
- **Tests:** `node scripts/test-access-link-staff.js` (60 verificaciones; 6 controles de mutación). E2E local: un uso, dos
  aperturas a la vez (entra una), reutilizado, vencido, regenerado, cuenta bloqueada, de otro publicista, lockdown, log sin tokens.
- **Desplegar:** back + panel (admin-sw v101). Nada cambia hasta prender la llave.
- **#234b — correcciones de la auditoría (misma tanda, antes de ir a main).** Con la llave prendida, un depositor o un publicista
  puede ENTRAR a la cuenta de un cliente (el link obliga a cambiar la contraseña, y sin SMS si el cliente ya tiene celular
  verificado). Por eso:
  · **Rastro que no se pisa:** cada link generado por alguien que no es el admin general deja una nota interna en el chat del
    cliente ("🔗 Link de acceso generado por <usuario> (<rol>)…", solo la ve el panel), un `logger.warn` y dos campos nuevos en la
    cuenta (`accessLinkBy` / `accessLinkAt`) que SOLO escribe la generación. Antes el único rastro era `autologinCreatedBy`, y el
    token de instalación de la PWA (`/api/auth/pwa-session-token`) lo pisaba con `pwa-install:<usuario>`.
  · **Tope:** 20 links por hora de reloj POR PERSONA para depositor / publicista (cuenta cada generación; contador en la base,
    `Config['alrate_<id>']`, vale entre instancias; sin base no se emite). El 21° da 429 `ACCESS_LINK_RATE`. El admin general no
    tiene tope. Es hora de reloj, no ventana móvil: en el cambio de hora pueden entrar dos tandas seguidas.
  · **Apagar la llave corta los links ya emitidos por el equipo:** el token lleva `autologinStaffIssued`; el canje lo rechaza
    (mismo 401 genérico, el token queda quemado) si la llave está apagada. Los links del admin general y el token de instalación de
    la PWA no dependen de la llave.
  · **Texto de la llave** (🧩 Funciones nuevas): ahora dice en claro "con esta llave, un depositor o publicista puede entrar a la
    cuenta de un cliente (cambio de clave obligatorio, sin SMS si ya tiene celular verificado) — prendela solo si confiás en ese equipo".
  · Dato medido en e2e: la sesión que da el link no puede hacer NADA (403 `MUST_CHANGE_PASSWORD`) hasta poner una contraseña nueva.
  · Test `test-access-link-staff.js`: 90 verificaciones (+ mutaciones 6–9).

### 233. 🧠 Datos IA + medidor de uso de la app — réplica del #116b de VIPCARGASANTINOagostonuevo, adaptada — APAGADO de fábrica — PWA v84 · admin-sw v99 (v98 antes de las correcciones de la auditoría)
- **2ª pasada del auditor (visto bueno para `main`), admin-sw v100:** re-marcar "legítimo" desde el filtro "Marcados legítimos"
  conserva lo visto (panel + server; si no, ese cliente no reaparecía nunca), y el "día al azar" de la comparativa cae dentro del
  rango. Si la primera versión de esta rama llegó a arrancar contra alguna base de PRUEBAS, ahí quedaron `startedAt_1` /
  `createdAt_1` sin TTL: correr una vez los `collMod` anotados en el WORKLOG 129i de VIPCARGAS. Producción no los necesita.
- **Regla de este cambio: DESPLEGAR NO CAMBIA NADA.** Llave `datosIa` (`featureFlags`, COMANDOS → 🧩 Funciones nuevas, solo admin
  general), **`false` de fábrica**. Apagada: el ítem del menú no se ve, las 17 rutas `/api/admin/datos-ia/*` responden
  `404 {code:'FEATURE_OFF'}` sin leer la base, el medidor no escribe y **la app del cliente no manda ni un pedido**.
- **NO usa inteligencia artificial** (el nombre viene de la app de origen): son agregaciones de Mongo + reglas
  (`src/services/datosIaService.js`). No llama a ninguna IA ni usa `Config['aiconfig']`: **costo de IA = $0**. Lo único que sale a
  internet es la cotización del USDT (criptoya, pública, sin clave) y **solo** cuando el admin aprieta "⟳ Automático".
- **Solo lectura sobre la operación:** no mueve plata, no toca usuarios, cargas, retiros ni bonos. Escribe únicamente lo suyo:
  `DatosIaSnapshot` (historial, TTL 2 años), `AppSession` (medidor, TTL 180 días) y sus Config (`usdtrate`, `adspend`, `adspendtotal`,
  `otherpagestats`, `projectioncalibration`, `datosiapin`).
- **Qué trae (sección 🧠 Datos IA 🔒, solo admin general):** Panorama de inversión (proyección con gasto en pauta), Cierre de ayer
  (base retenida), Análisis por fechas (día / semana / mes, por campaña), Comparativa con "la otra página" (números cargados a mano)
  e Historial con notas, revisión contra lo real y ajuste. Todo se puede ver en pesos o en USDT.
- **Clave propia (opcional):** COMANDOS → 🔒 Clave de Datos IA (la tarjeta aparece solo con la llave prendida). Se guarda **solo la
  huella bcrypt** en `Config['datosiapin']`; viaja en el header `x-datos-pin` (la pestaña la recuerda en `sessionStorage`).
  6 claves malas ⇒ 15 min bloqueado por usuario del panel. Si se olvida: borrar el doc `datosiapin` de la colección `configs`.
- **Medidor** (`POST /api/activity/ping`, `public/js/activity.js`): con `datosIa` **o** `fraudRadar` prendidas la app avisa 1 vez por
  minuto mientras está abierta y visible. Guarda en el usuario `lastDevice` (modelo / sistema) y `deviceIds` (ID propio del celular,
  últimos 6); las sesiones (`AppSession`, pausa > 3 min = sesión nueva) solo con `datosIa`. La app sabe si tiene que avisar por
  `GET /api/config/access` → `features.activity` (ya lo pedía al abrir: no hay pedido nuevo con todo apagado).
- **Diferencias deliberadas con V (#116b):**
  1. Clave: V guarda sha256 sin sal y deja cambiarla sin saber la actual → acá **bcrypt + pide la clave actual** para cambiar / quitar,
     y la base caída da error (en V "base caída" = "sin clave" = sección abierta).
  2. Configs: V usa `getConfig`/`setConfig`, que se tragan los errores (un corte de base al guardar el gasto pisaba la lista con una
     vacía) → acá `_diaGet` / `_diaSet` estrictos.
  3. Medidor: en V la app avisa siempre y el server descarta → acá la app no llama con todo apagado; un usuario del panel no se mide;
     los datos del teléfono se validan como texto / número (no entran objetos a la base).
  4. Bonos vigentes del informe (`_diaPromoConfig`) con los de ESTA app: bono app hgcash (1ª carga + todas las cargas con su
     vencimiento), bono general de carga #224 ("va el mayor, nunca se suman"), rangos de reembolso y ruleta.
  5. Ruleta: acá los premios en plata NO dejan Transaction → se cuentan desde `DailyRouletteSpin` (`status:'credited'`) como regalo
     tipo `roulette`; las Transaction con `metadata.source:'daily_roulette'` quedan excluidas para no contar doble si algún día existen.
  6. Comparativa: solo contra una entrada GUARDADA (`otherId`), no números sueltos en el pedido. Fechas validadas (un parámetro que
     no es texto = 400, no 500). Panel: fechas en hora argentina (#188), ids escapados.
- **Correcciones de la auditoría independiente (misma sesión, antes de ir a `main`):**
  - **A1 — calculaba el día ANTERIOR.** El panel manda `YYYY-MM-DD` y `new Date('2026-12-02')` es 21:00 del día 1 en Argentina
    (medido por el auditor: pidió 2026-12-02 y respondió 2026-12-01, $600 en vez de $37.000; "Cierre de ayer" mostraba anteayer;
    "últimos 30 días" no incluía hoy). Ahora TODA fecha de afuera pasa por `_diaDay` (= `datosIa.parseDay`: `YYYY-MM-DD` ⇒ mediodía
    argentino) en `/analysis`, `/compare`, `/projection` (`adSpendTotal.since`) y `/daily`; `dateKeyART('YYYY-MM-DD')` devuelve el
    texto tal cual. **El mismo error estaba en V, ya desplegado:** corregido allá en la rama `fix-datosia-dia` (WORKLOG de V, 129i).
  - **A2 — regalos sin `userId`.** Los reembolsos y el botón Bonus guardan la Transaction solo con `username`: no entraban en "regalos
    de toda la vida" del cierre ni en el análisis por campaña. Ahora se buscan por `userId` O (`userId` vacío + `username`): `ownedBy`.
  - **A3 — los TTL no se creaban.** `AppSession.startedAt` y `DatosIaSnapshot.createdAt` tenían `index: true` además del índice TTL:
    Mongo dejaba el simple. Se sacó el `index: true`; verificado en mongod: `startedAt_1` con `expireAfterSeconds: 15552000` y
    `createdAt_1` con `63072000`.
  - **M1 — "retiros" contaba los rechazados y devueltos.** Ahora se excluye el retiro cuyo `metadata.payoutId` tiene una devolución
    (`metadata.source:'payout_refund'`); no se resta el total de devoluciones. La devolución sigue sin contar como carga.
  - **M2 — consultas pesadas.** Todas las consultas de los dos servicios llevan `maxTimeMS` de 60 s (verificado en el profiler de
    mongod); si vence, el panel recibe `503 QUERY_TIMEOUT` con un texto claro. Un solo cálculo a la vez por clave (dos pedidos iguales
    comparten la promesa) y la moneda ya no entra en la clave de la memoria: cambiar pesos ↔ USDT no vuelve a consultar la base. El
    panel ya no dispara un análisis oculto al abrir (era `diaPreset` con `_diaInited` ya en true) ni repite un panorama idéntico en curso.
  - **M3 — medidor.** `POST /api/activity/ping` salió del límite general por IP y tiene los suyos: 900/min por IP y **4/min por
    usuario** (429 `{ok:false, limited:true}`). Apagado contesta ANTES del login (ni una consulta). Una sola escritura en el usuario
    (pipeline con `$literal`) y la sesión se abre con un id por tramo de 3 min (`s-<userId>-<n>`): dos avisos simultáneos chocan con
    el índice único y el segundo solo suma.
  - Nota con `<`: se mostraba `&lt;` (el filtro general de entrada lo guarda así y el panel lo volvía a escapar); ahora se ve bien.
- **Costo con la llave prendida:** IA $0. Base: 1 lectura + 1–3 escrituras chicas por aviso (1 por minuto por cada app abierta);
  cada análisis / panorama / cierre son agregaciones sobre `transactions` del período (hasta 400 días) — corren solo cuando el admin
  abre o recalcula, no hay motor ni cron.
- **Qué cambia AUN APAGADO (al desplegar):** al arrancar se crean solos el índice `users.deviceIds` (sparse) y las colecciones
  vacías `appsessions` / `datosiasnapshots` con sus índices (TTL incluidos); `GET /api/config/access` suma `features.activity:false`;
  y `POST /api/activity/ping` existe (contesta `{ok:false, off:true}`). No hay migración de datos ni nada más.
- **Verificación:** `node scripts/test-datos-ia.js` (118; corre el servicio REAL y las rutas REALES sobre una base en memoria,
  `scripts/_mini-mongo.js` — helper, no es un test —, con las fechas como las manda el panel y los montos contra la cuenta a mano,
  bordes 23:30 y 00:10; control por mutación de las correcciones: 26 mutaciones entre los dos tests: 25 detectadas y 1 equivalente (un tope de tiempo puesto dos veces))
  + e2e local (server real + mongod en memoria, 75 verificaciones entre las dos funciones) + el arnés del auditor (31 de 31).
  **No verificado:** el panel en un navegador real
  (los gráficos y tablas de la sección no se abrieron en pantalla), la cotización contra criptoya real, el comportamiento con el
  volumen de producción (tiempos de las agregaciones) y dos instancias a la vez.
- Archivos: `server.js` (bloque `// ===== #233 DATOS IA` … `// ===== fin #233 DATOS IA =====`), `src/services/datosIaService.js`,
  `src/models/{AppSession,DatosIaSnapshot,User}.js`, `src/services/featureFlags.js`, `public/js/activity.js`, `public/index.html`,
  `public/firebase-messaging-sw.js`, `public/adminprivado2026/{index.html,admin.js,admin.css}`, `public/admin-sw.js`,
  `scripts/test-datos-ia.js`, `scripts/_mini-mongo.js`. Detalle: `docs/ARCHITECTURE.md` §14.

### 232. 🚨 Alertas de estafa — réplica del #116a de VIPCARGASANTINOagostonuevo, adaptada (identidad bancaria del #152) — APAGADO de fábrica — admin-sw v98
- **Regla de este cambio: DESPLEGAR NO CAMBIA NADA.** Llave `fraudRadar` (`featureFlags`), **`false` de fábrica**. Apagada: el ítem
  del menú no se ve y las 3 rutas responden `404 {code:'FEATURE_OFF'}` sin consultar nada.
- **Solo MUESTRA. No bloquea, no frena cargas ni retiros, no cambia bonos, no manda mensajes ni Telegram, no tiene motor ni cron.**
  Lo único que escribe son dos campos del usuario cuando una persona marca una revisión: `User.fraudReview` y `User.fraudNotes`.
  Bloquear / desbloquear desde la sección usa los botones de siempre (`/api/admin/users/:id/block|unblock`, con motivo).
- **Qué hace** (`src/services/fraudRadar.js`, sección 🚨 Alertas de estafa, solo admin general): revisa a cada cliente que cargó o
  pidió retirar en el período (7 / 30 / 90 / 180 días; tope 5.000 clientes por escaneo, avisa si hubo más) con reglas que suman
  puntos — 30 a 59 = riesgo medio, 60+ = alto:
  mismo titular bancario que otras cuentas 30 · retiran al mismo CBU 35 · mismo celular (token de avisos o ID propio) 40 · mismo
  teléfono 35 · 3+ titulares distintos le cargan 20 · retira a nombre de otra persona 30 (solo con el nombre que devuelve el BANCO, `lookupName`; el titular escrito a mano no cuenta) · regalos ≥ 80% de lo cargado y pide
  retirar 25 · cuenta de menos de 7 días con retiro grande 10 · carga y pide retirar un monto parecido en < 2 h 15 · referidos
  desde su mismo celular 30 · sin teléfono verificado 5 (solo suma si hay otra señal).
  "🔍 Ver caso" abre la ficha: quién le cargó, a quién retira, movimientos y cuentas vinculadas. Marcar "✅ Es legítimo" lo saca de
  la lista (queda en el filtro "Marcados legítimos") y **vuelve solo si aparece evidencia nueva**: una regla que no tenía o una
  cuenta vinculada nueva respecto de lo que se vio al marcarlo (`fraudReview.seenKeys` / `seenLinked`); entonces aparece con el
  aviso "estaba marcado legítimo". Las marcas hechas sin ese registro no vuelven solas. "👁 Observar" lo deja marcado.
- **Integración con lo que ya había (no se duplicó):** el titular bancario usa la MISMA identidad y estados del anti-multicuenta
  #152 (`BANK_IDENTITY_STATES`, CUIT > CBU > `fromKey`; el caso llama a `_bankMultiAccountForUser`). El cartel de multicuenta de la
  ficha del usuario (`/fraud-check`) y "Cuentas sospechosas" no se tocaron. La auditoría #132 es de calidad de atención: no se cruza.
- **Diferencias deliberadas con V (#116a):**
  1. Regla `bank_dep_shared` por identidad #152 en vez del CBU crudo de V; regla nueva `phone_shared` (mismo `phoneKey`).
  2. **Sin la regla "retira casi sin jugar"** y sin datos de juego: en V consulta la plataforma por cada cliente; acá la JUGAYGANA
     vieja no tiene consulta por lote y la de jugaygana.io comparte el cupo con las operaciones de plata. El servicio la soporta
     (`deps.stats`) pero nadie la inyecta. Consecuencia: "retiró más de lo que cargó" NO alerta por sí solo.
  3. Sin `User.fraudFlags` (en V nadie lo escribe). Cargas / regalos excluyen las Transaction fallidas o canceladas; la ruleta en
     plata se suma desde `DailyRouletteSpin`.
  4. Escaneo: candidatos por `Transaction.timestamp` (indexado), cruces agrupados en Mongo, un solo escaneo a la vez por instancia,
     memoria de 5 min ("🔄" fuerza uno nuevo, como mucho 1 por minuto).
  5. Panel: los botones NO llevan el usuario dentro del `onclick` (V sí): van en `data-fr-*` con un solo listener. El caso muestra el
     teléfono enmascarado (`•••1234`) y solo sirve para `role:'user'`.
- **Costo con la llave prendida:** IA $0 (no usa). Cada escaneo = ~12 consultas / agregaciones sobre `transactions`,
  `pendingpayouts`, `bankmovements`, `users` y `dailyroulettespins`, solo cuando el admin abre la sección o aprieta 🔄.
  Además prende el medidor de la app (ver #233): 1 aviso por minuto por app abierta, para guardar el ID del celular.
- **Correcciones de la auditoría independiente:** los regalos guardados SIN `userId` (reembolsos, botón Bonus) ahora cuentan
  (un cliente cuyo regalo era un reembolso no alertaba por abuso de regalos); `wd_other_person` usa solo `lookupName`; la evidencia de
  "mismo CBU" muestra el CBU compartido (no el primero); el cruce de CBU de retiro va acotado a 180 días (`createdAt` tiene índice:
  antes recorría toda `pendingpayouts`; no se agregó ningún índice a colecciones de plata); todas las consultas con `maxTimeMS` 60 s
  y `503 QUERY_TIMEOUT` si vence; "legítimo" ya no esconde para siempre (ver arriba).
- **Verificación:** `node scripts/test-fraud-radar.js` (78; el escaneo REAL corre sobre una base en memoria) + e2e local + arnés del auditor.
  **No verificado:** el panel en un navegador real, tiempos con el volumen de producción, falsos positivos sobre datos reales
  (conviene mirar la lista unos días antes de actuar sobre ella).
- Archivos: `server.js` (bloque `// ===== #232 ALERTAS DE ESTAFA` … `// ===== fin #232 ALERTAS DE ESTAFA =====`),
  `src/services/fraudRadar.js`, `src/models/User.js`, `src/services/featureFlags.js`, `public/adminprivado2026/{index.html,admin.js,admin.css}`,
  `scripts/test-fraud-radar.js`; `scripts/test-registration-mode.js` y `scripts/test-sorteos-rules.js` (lista de llaves). Detalle:
  `docs/ARCHITECTURE.md` §13.

### 231. 👤 Registro SÓLO CON INVITACIÓN (apagado de fábrica) + llave "Notificaciones automáticas de siempre" en 🧩 Funciones nuevas — réplica del #115 de VIPCARGASANTINOagostonuevo, adaptada — PWA v83 · admin-sw v97
- **Regla de este cambio: DESPLEGAR NO CAMBIA NADA.** El registro nace ABIERTO (con SMS, como siempre) y la llave nueva nace
  PRENDIDA (las notificaciones automáticas siguen saliendo como hoy). Lo único que se ve tras el deploy: una tarjeta nueva y un
  tilde nuevo en COMANDOS (solo admin general).
- **Registro sólo con invitación** — `Config['registrationMode']` = `'open'` (de fábrica) | `'invite'`. Con `invite`, desde la app solo
  se registra quien trae el **código de referido de un cliente real** (`User.referralCode`) o llega por un **link de publicidad con
  campaña activa** (`Campaign.isActive:true`). `_inviteOnlyBlocks(referralCode, campaignCode)` corta en `POST /api/auth/send-register-otp`
  (no se manda ni se cobra el SMS) y en `POST /api/auth/register` (ANTES de verificar el código): `403 {code:'INVITE_ONLY', error:<aviso>}`.
  **El SMS obligatorio (#166) no se toca:** la invitación es un filtro anterior; con invitación igual hay que verificar el celular.
  Iniciar sesión sigue abierto y las altas del panel / publicista no cambian. `register-quick` sigue cerrado (410).
  - Panel: COMANDOS → **"👤 Registro de clientes"** (`loadRegistrationMode` / `saveRegistrationMode`, `GET/POST /api/admin/registration-mode`;
    solo admin general, pide confirmación al activar). Aviso editable: COMANDOS → `/sys_register_invite` (sembrado en `initializeData`).
  - PWA: `auth.js` pide `GET /api/config/access` al arrancar (ahora devuelve `{registrationMode, registerInviteText, features:{sorteos}}`);
    con `invite` y un visitante SIN invitación (ni `?ref=`, ni link de referido guardado, ni atribución de publicidad) pone
    `body.reg-invite` → se esconde "Registrarse" (`#registerBtnWrap`, `#adServiceRegisterBtn`) y se muestra `#lgInviteNote`. La
    invitación ahora viaja también en el pedido del SMS (`referralCode` / `campaignCode` en `send-register-otp`).
    `VIP.auth.getRegistrationMode()` / `getAccessConfig()`.
- **Llave `legacyNotifs`** (`src/services/featureFlags.js`, **`true` de fábrica — la única que nace prendida**): con la llave apagada
  `_runNotifRulesEvaluator` (reglas), `_runEncuestaTick` (encuesta) y `_runDueSchedules` (plantillas programadas `ScheduledNotif`)
  no hacen nada. Lo manual (redactar notificación, lotes, cronograma) no depende de ella. Se ve en COMANDOS → 🧩 Funciones nuevas como
  "Notificaciones automáticas de SIEMPRE". Tarda hasta 30 s en tomar en todas las instancias. Ojo: una plantilla "una sola vez" cuya
  hora pasó con la llave apagada sale apenas se prende (así funciona ese worker desde siempre: `runAt <= ahora && sin lastRunAt`).
- **`onFeaturesChanged(fn)`** (server.js, junto a `/api/admin/features`): aviso para cuando una llave cambia. Hoy no lo usa nadie;
  queda listo para las funciones que tengan que limpiar algo al apagarse (en VIPCARGAS lo usa el piloto automático). Corre solo en la
  instancia que recibió el guardado.
- **Diferencias deliberadas con VIPCARGAS (#115):**
  1. Allá `legacyNotifs` nace APAGADO (el owner apagó ese sistema al traer el Centro de avisos); acá nace PRENDIDO porque ese sistema
     es el que hoy manda las notificaciones automáticas. Por lo mismo NO se movieron ítems del menú a "No se usa".
  2. NO se agregaron las llaves `datosIa`, `fraudRadar`, `notifCenter`, `autopilot`, `stories`: esas funciones todavía no existen en
     esta app; un tilde que no hace nada confunde. Cada una se suma a `DEFAULTS` (en `false`) cuando se traiga su función.
  3. El aviso NUNCA queda vacío: si alguien vacía `/sys_register_invite`, se usa el texto de fábrica. En VIPCARGAS un aviso vacío
     hace que `_inviteOnlyBlocks` devuelva `null` = **deja pasar a todos** (queda anotado como pendiente de aquel repo).
  4. El modo se guarda en cache 30 s por instancia y, si la base no contesta, se conserva el último valor leído (allá se lee la base en
     cada pedido y un error de lectura = "abierto"). `POST` rechaza un modo que no sea `open`/`invite` (allá cualquier otra cosa = abierto)
     y responde error si no pudo guardar. Los códigos se validan por tipo y formato antes de consultar la base.
  5. Si la base falla al validar una invitación, la ruta responde error (allá deja pasar).
  6. Permiso: `_isGeneralAdminReq` (el mismo de las llaves), tarjeta oculta de fábrica y mostrada solo al admin general.
- **Lo que NO hace:** no valida el formato del `?ref=` en la app (cualquier `?ref=` muestra el botón; el server igual frena un código
  falso antes del SMS); quien solo tiene el código "de palabra" y no el link no ve el botón Registrarse (igual que en VIPCARGAS: el
  aviso le dice que pida el link). El alta automática al iniciar sesión con una cuenta que ya existe en la plataforma no es un registro
  y no se filtra.
- **Archivos:** `server.js`, `src/services/featureFlags.js`, `src/routes/notificationRoutes.js`, `public/js/auth.js`, `public/index.html`
  (`?v=83`), `public/firebase-messaging-sw.js` (v83), `public/adminprivado2026/admin.js`, `public/adminprivado2026/index.html`,
  `public/admin-sw.js` (v97). Tests: `node scripts/test-registration-mode.js` (nuevo: ejecuta los bloques reales de server.js con
  dobles + `auth.js` con DOM simulado); `scripts/test-sorteos-rules.js` ajustado (las llaves ahora son `sorteos` y `legacyNotifs`).
- **Probar tras el deploy:** (1) sin tocar nada: registrarse funciona igual y COMANDOS → 🧩 Funciones nuevas muestra "Notificaciones
  automáticas de SIEMPRE" en 🟢 ON. (2) COMANDOS → 👤 Registro de clientes → tildar y guardar → en una ventana privada, sin link, no
  aparece "Registrarse" y se ve el aviso; con un link de referido (`/?ref=CÓDIGO`) aparece y deja registrarse. (3) Destildar y guardar.

### 230. 🔐 Seguridad (M1): el cambio VOLUNTARIO de contraseña exige SIEMPRE la contraseña actual — también con celular nuevo + SMS y en la "entrada temporal"; la entrada temporal ya no le saca el celular verificado a nadie — PWA v83
- **El problema (observación del #229, confirmada por la auditoría):** con solo un token válido (robado de un dispositivo, p. ej.)
  se podía dejar afuera al dueño de la cuenta sin saber su clave, por dos caminos:
  1. `POST /api/auth/change-password/pending` ("entrada temporal" cuando el SMS no llega) cambiaba la clave sin OTP ni contraseña
     actual también en el cambio voluntario, devolvía un código de acceso temporal y, sobre una cuenta con celular verificado, ponía
     `phoneVerified=false` y reemplazaba `phone` por el del pedido dejando el `phoneKey` del número anterior.
  2. `POST /api/auth/change-password` con un teléfono nuevo + su código SMS no pedía la contraseña actual: el código solo prueba que
     quien pide el cambio tiene ESE teléfono (el del atacante), no que es el dueño. Quedaban cambiados la clave y el celular verificado.
- **Arreglo (server):** en las dos rutas, si `user.mustChangePassword !== true` se exige `currentPassword` con el mismo bloque
  `bcrypt.compare` → `401 {code:'BAD_CURRENT_PASSWORD'}`. En la ruta principal el chequeo se movió ANTES del bloque del SMS (no se gasta
  el código si falta la clave). En `/pending`, una cuenta con celular YA verificado no se toca: se cambia solo la clave, sin modo
  temporal ni código (`phoneKept:true`, `temporaryAccess:false`, `pendingAccessCode:null`); un número verificado solo se reemplaza
  verificando el nuevo por SMS. **El cambio OBLIGATORIO (`mustChangePassword`, alta por agente / link de acceso) sigue igual:** sin
  contraseña actual, con o sin celular, con entrada temporal.
- **Por qué "no tocar el verificado" y no "actualizar `phoneKey`":** `phoneKey` es la clave de "un celular = una cuenta" (#166) y
  solo tiene sentido para un número VERIFICADO; escribirlo desde una ruta sin SMS dejaría reclamar un número ajeno. Dejar el celular
  verificado como está es el cambio más chico y no abre nada: quien de verdad cambió de número lo verifica por SMS (ruta principal
  o el aviso de verificación), que sí actualiza `phoneKey`.
- **PWA (`auth.js`):** "Contraseña actual" ahora se exige en TODO cambio voluntario (antes solo sin teléfono nuevo), se guarda en el
  estado pendiente y viaja en el paso del código y en la entrada temporal. Si el server responde `phoneKept`, se cierra como un cambio
  común ("Tu teléfono verificado sigue siendo el mismo") en lugar de mostrar el panel del código temporal.
- **Qué nota la gente:** quien cambia la clave desde ⚙️ y además carga un celular ahora tiene que poner su contraseña actual (el
  campo ya estaba a la vista desde el #229). Un cliente con la app en caché vieja (hasta que tome la v83) que haga justo eso va a ver
  "La contraseña actual es incorrecta" en el paso del código; se arregla recargando. El cambio obligatorio no cambia en nada.
- **Archivos:** `server.js`, `public/js/auth.js`, `public/index.html` (`?v=83`), `public/firebase-messaging-sw.js` (v83). Tests:
  `node scripts/test-change-password-guard.js` (nuevo: ejecuta las dos rutas reales con dobles y recorre `auth.js`; 17 de sus
  verificaciones fallan contra el código anterior) y `scripts/test-change-password-phone.js` (ajustado a la regla nueva).
- **Mismo arreglo en VIPCARGASANTINOagostonuevo** (#129h).
- **Pendiente / fuera de alcance:** el código de acceso temporal (`pendingAccessCode`, 6 dígitos, sirve para entrar mientras el
  celular esté pendiente) sigue existiendo para el cambio obligatorio; no se tocó.
- **#230b (tras la auditoría independiente) — mismo escenario por otro camino, ARREGLADO:** un celular YA verificado no se reemplaza desde la app: `verify-phone/send-otp` y `verify-phone/confirm` responden 403 `PHONE_ALREADY_VERIFIED` (antes de mandar / consumir el SMS). Con una sesión robada alcanzaba con verificar un número propio y después "Recuperar contraseña" por SMS dejaba afuera al dueño (el auditor lo ejecutó de punta a punta). No rompe ninguna pantalla: todas las entradas a verify-phone de la PWA son para cuentas SIN celular verificado; el que cambió de número sigue yendo a soporte, como hasta ahora. La primera verificación y la cuenta en modo temporal siguen igual. 
- **⚠️ QUEDA ABIERTO — decisión del owner:** una cuenta SIN celular verificado: con una sesión robada se le puede verificar un celular ajeno (primera verificación) y después recuperar la clave por SMS y retirar. Cerrarlo exige pedir la contraseña actual en la primera verificación (cambia tres pantallas y deja sin retiro por su cuenta a los que entran "solo con usuario"). También queda igual que antes: en el cambio OBLIGATORIO la ruta principal acepta un celular nuevo con su SMS sin contraseña actual (inherente a ese estado). Aclaración: en el cambio OBLIGATORIO por "entrada temporal" con celular ya verificado, ahora solo se cambia la clave (antes desverificaba el celular).

### 229. 🔐 Cambio de contraseña: el celular es OPCIONAL también en el cambio VOLUNTARIO + botón "Omitir por ahora" — réplica #114 de VIPCARGASANTINOagostonuevo — PWA v82
- **Qué había acá antes:** dos de las tres partes del #114 de VIPCARGAS ya estaban (pedido del owner 2026-08-22): el celular opcional
  en el cambio OBLIGATORIO y "Cerrar todas las sesiones" con token nuevo para la sesión que pide el cambio. Faltaba la tercera: en el
  cambio VOLUNTARIO (⚙️ Configuración → cambiar contraseña) un usuario sin celular verificado no podía guardar la clave sin cargar y
  verificar un número.
- **Qué cambia (solo PWA; el server NO se tocó):** `public/js/auth.js` — el campo del celular queda siempre "(opcional)"; "Contraseña
  actual" se muestra en todo cambio voluntario (antes solo con celular ya verificado) y se exige en el submit cuando no hay teléfono
  nuevo; sin teléfono se guarda la clave por el mismo `POST /api/auth/change-password` de siempre y a los 3 s aparece el recordatorio
  "para RETIRAR vas a tener que verificar tu teléfono por SMS". Botón nuevo "⏭ Omitir por ahora (lo verificás cuando quieras retirar)"
  (`changePasswordSkipPhoneBtn` → `VIP.auth.skipPhoneAndContinue`): vacía el campo y manda el formulario. Se ve solo sin celular
  verificado (en el cambio obligatorio también).
- **Seguridad (sin cambios en el server):** sin teléfono nuevo no hay OTP ⇒ `/api/auth/change-password` exige `currentPassword`
  (401 `BAD_CURRENT_PASSWORD`) salvo en el cambio obligatorio; eso ya era así. El retiro sigue exigiendo el celular verificado
  (`PHONE_VERIFICATION_REQUIRED`). El registro con SMS obligatorio (#166) no se toca: esto afecta a cuentas sin celular verificado
  (altas por agente / publicista, cuentas viejas).
- **Con celular verificado:** todo igual que antes (campo oculto, contraseña actual obligatoria).
- **Diferencias con VIPCARGAS:** allá el recordatorio pisaba el aviso "Contraseña guardada" (los toasts se reemplazan); acá sale 3,2 s
  después. "Contraseña actual" conserva el `required` nativo cuando hay celular verificado (como estaba acá).
- **Archivos:** `public/js/auth.js`, `public/js/app.js`, `public/index.html` (`?v=82`), `public/firebase-messaging-sw.js` (v82).
  Test nuevo: `node scripts/test-change-password-phone.js` (carga `auth.js` con un DOM simulado y recorre los casos).
- **Probar tras el deploy:** con una cuenta SIN celular verificado → ⚙️ cambiar contraseña → poner la actual y la nueva, tocar
  "Omitir por ahora" → guarda; intentar retirar → pide verificar el celular.
- **Observación, NO tocada (existe igual en VIPCARGAS):** `/api/auth/change-password/pending` ("entrada temporal" cuando el SMS no
  llega) cambia la clave sin OTP y sin pedir la contraseña actual también en el cambio voluntario. Con un token robado alcanza para
  cambiar la clave. Decisión del owner si se quiere exigir la actual ahí.

### 228. 📣 Meta: la carga que entra por el BANCO ahora manda el `Purchase` — réplica #119 de VIPCARGASANTINOagostonuevo
- **Qué pasaba:** `hgcashAutoCarga` (transferís y se acredita sola; también la carga ASIGNADA desde la bandeja del banco) no llamaba a
  `metaCapi.track('Purchase')` ni a `fbAdsWebhook.notify`: solo lo hacían la carga manual del agente (`deposit_admin`) y la
  autogestionada (`deposit_self_service`). Meta veía los registros y casi ninguna venta de las que entran por el banco.
- **Fix:** en el camino de ÉXITO de `hgcashAutoCarga` (apenas queda anotada la Transaction de la carga, ANTES de los bonos y mensajes:
  tras la auditoría se subió ahí para que un error de un paso posterior no deje la venta sin avisar; `event_id` estable
  `hg-<movementId>`, así un reenvío nunca cuenta doble), `Purchase` con
  `content_name:'deposit_hgcash'`, `value` / `currency:'ARS'`, `content_category` por monto, `order_id` = id de la operación en la
  plataforma (o el id de la Transaction local si la plataforma no devuelve uno, p. ej. jugaygana.io), `externalId` / email / teléfono
  / `fbc` / `fbp` del cliente, **IP y navegador de su registro** y `eventSourceUrl` = su landing; y el aviso a fb-ads. No espera la
  respuesta, va en try/catch y nunca frena ni deshace la carga. Un movimiento del banco se acredita una sola vez (`chargeKey`) ⇒ un
  Purchase por transferencia. Bloque marcado con `// #228 …` / `// ===== fin #228 Purchase de la carga del banco =====` (el test lo
  recorta por esos comentarios: no renombrarlos).
- **`src/services/metaCapiService.js`:** `buildUserData` usa `userInfo.clientIp` / `clientUserAgent` cuando NO hay request (con
  request manda el request, como siempre). Se exporta `buildUserData` (para el test).
- **Adaptaciones respecto de VIPCARGAS:** (1) acá `hgcashAutoCarga` también atiende la carga asignada desde la bandeja y las de
  Finpro: mandan el mismo evento (misma etiqueta `deposit_hgcash` para no partir las conversiones en Meta); (2) la IP guardada solo
  se manda si tiene forma de IP (`net.isIP`): Meta rechaza el evento entero con una IP mal formada.
- **Qué va a notar el owner:** con el píxel configurado (`META_PIXEL_ID` + `META_CAPI_ACCESS_TOKEN`), Meta empieza a recibir un
  Purchase por cada carga del banco (antes cero) — el número de compras del píxel sube de golpe; no es doble conteo (la carga manual
  y la del banco son caminos distintos). Sin píxel configurado no cambia nada. Si está cargado `META_TEST_EVENT_CODE`, todos los
  eventos salen como PRUEBA y no cuentan: dejarlo vacío fuera de las pruebas.
- **Archivos:** `server.js`, `src/services/metaCapiService.js`. Test nuevo: `node scripts/test-meta-purchase-bank.js` (axios simulado).
  Sin front (no hay bump de SW). No toca plata.

### 227. 🗓️ Referidos: el mes (`periodKey`) va en hora ARGENTINA — réplica del Fix 2 del #102 de VIPCARGASANTINOagostonuevo
- **Bug:** `getPeriodRange('YYYY-MM')` (`src/utils/periodKey.js`) armaba el mes con `new Date(y, m-1, 1)` = hora LOCAL del proceso,
  que en AWS es UTC ⇒ el período de comisiones de referidos iba de las 21:00 ART del último día del mes anterior a las 21:00 ART del
  último día del mes: 3 h corrido respecto del panel de JUGAYGANA. Además, para un referido MUDADO, la mitad de jugaygana.io ya se
  pedía con el mes argentino (`plat.getUserRevenueForPeriod`) y la mitad de la JUGAYGANA vieja con el mes corrido.
- **Fix:** el rango es día 1 00:00:00 -03:00 → último día 23:59:59 -03:00, igual en cualquier zona horaria del proceso (probado en
  seis zonas; 2026-08 → 1785553200 / 1788231599, los mismos números verificados en VIPCARGAS contra el panel de JUGAYGANA).
  Único consumidor: `referralRevenueService.getUserRevenueForPeriod` (lo llama la fachada para la JUGAYGANA vieja).
- **El Fix 1 del #102 NO se replica:** acá ya estaba resuelto de otra forma en el #148 (formato de fechas `epoch_s` por defecto y
  elegible desde Config privada). No se tocó.
- **Efecto:** el netwin del mes de cada referido en la JUGAYGANA vieja pasa a coincidir con el mes calendario argentino. Cambia
  (poco) la base de la comisión: entran las últimas 3 h del mes y salen las últimas 3 h del mes anterior. Los períodos ya
  calculados / pagados no se recalculan solos. Con el formato de fechas en `iso` (texto, UTC — no es el de fábrica) el "hasta"
  pasa a mandarse como el día 1 del mes siguiente, igual que ya hacen los reembolsos con ese formato.
- **Sin tocar (a propósito):** `platform.js` (su comentario "getPeriodRange usa la hora del proceso" quedó viejo; no se edita para
  no abrir el procedimiento de despliegue del motor por un comentario).
- **Tras la auditoría independiente (visto bueno para `main`):** `getCurrentPeriodKey` / `getPreviousPeriodKey` también pasan a hora
  de Argentina (antes el "mes en curso" de las pantallas cambiaba a las 21:00 ART del último día; no decidía pagos). Y se corrigió
  el log del HTTP 422 de `getUserRevenueForPeriod`, que usaba una variable inexistente (`REVENUE_DATE_FORMAT` → `getDateFormat()`).
- **Mes del despliegue:** no hay pago doble (el cálculo paga solo delta positivo). Si noviembre se calculó con el rango viejo, sus
  últimas 3 h (30-nov 21:00–24:00 ART) quedan sin comisionar hasta que se recalcule noviembre.
- **Archivos:** `src/utils/periodKey.js`. Test nuevo: `node scripts/test-period-range.js`. Sin front. No toca plata directa (cambia
  la base con la que se calcula la comisión de referidos).

### 226. 🛑 MUDANZA — carrera del motor (plata retirada de JUGAYGANA y nunca cargada en jugaygana.io) + fueguito con reference estable y premios frenados + correcciones de plata — admin-sw v96

Réplica del estado FINAL de las rondas 129d / 129e / 129f de VIPCARGASANTINOagostonuevo (HEAD `44e2a58`), adaptada a este repo, que
tiene la mudanza en PRODUCCIÓN. Con la mudanza apagada y sin jugaygana.io conectada lo único que cambia de comportamiento es: los
reembolsos ante una EXCEPCIÓN al acreditar (226.4), el fueguito ante un resultado ambiguo (226.3) y la validación del nombre en
`POST /api/admin/users` (226.6).

#### 226.1 Qué error había, desde cuándo y qué efecto tuvo en producción
- **El error (crítico, plata real):** el mismo usuario disparaba su mudanza dos veces casi a la vez (botón del casino dos veces, o
  botón + abrir la app; con UNA sola instancia alcanza). El primer pedido (P1) creaba el libro `running` SIN latido (`lockedAt`). El
  segundo (P2) lo tomaba por una mudanza colgada y `_recoverStale` escribía `failed` + soltaba el candado sin mirar el estado actual,
  con P1 vivo. P1 retiraba igual en la JUGAYGANA vieja; después `_finishDeposit` exigía su estado, no encontraba el libro y **no
  cargaba**. Quedaba `failed` + fase `withdrawn`. En la entrada siguiente la mudanza arrancaba de cero, leía $0 en la vieja y
  terminaba `done` por $0: **el saldo retirado de JUGAYGANA no se cargaba nunca en jugaygana.io** (quedó en el cajero).
- **Desde cuándo:** el motor es del #197 (2026-11-18); la pieza que convierte la carrera en pérdida (el reclamo por estado de
  `_finishDeposit`) entró con el #201 (commit `4d2e2a9`, 2026-11-19). Todo usuario mudado desde entonces con dos entradas simultáneas pudo sufrirlo.
- **Efecto:** usuarios que figuran MUDADOS con $0 trasladado, cuyo saldo de la vieja fue retirado ("Traslado de saldo a jugaygana.io")
  y no aparece en la nueva. Medido con el `server.js` de HEAD y las plataformas falsas: ver 226.8.
- **Hecho que acota el daño (revisado versión por versión del motor, `3558b10` … `363eba4`):** todas las versiones escribían `failed` /
  `held` SIEMPRE con `phase:'check'`, y la fase `withdrawn` solo después de un retiro confirmado (o monto 0). Por eso un libro
  `failed`/`held` con fase de tránsito SOLO puede venir de esta carrera.
- **La otra cara (226.12, H2):** según el orden en que cayeron las dos escrituras, el libro dañado pudo quedar `failed` + fase
  `check` pero con `withdrawnAt` puesto (retiro anotado y libro reseteado). Es la misma pérdida.
- **El motor viejo NO dejaba quieto el libro dañado:** en la apertura siguiente (2 min) lo reiniciaba. Por eso la mayoría de los
  afectados ya figuran `done` y la lista de sospechosas no es exhaustiva (226.12, H1).

#### 226.2 Cómo encontrar a los afectados (hacer ANTES y DESPUÉS de desplegar)
Consultas de SOLO LECTURA sobre la colección `platformmigrations`:
- **Todavía reparables** (no volvieron a entrar: el motor nuevo los termina solo o los manda a revisión):
  `db.platformmigrations.find({ status: { $in: ['failed','held'] }, phase: { $in: ['withdrawing','withdrawn','depositing'] } }, { username:1, status:1, phase:1, amount:1, oldBalance:1, withdrawnAt:1, oldTransferId:1, wdFailAmount:1, reference:1, round:1, updatedAt:1 })`
- **Ya dañados** (volvieron a entrar y quedaron "mudados" por $0) — sospecha FUERTE:
  `db.platformmigrations.find({ status: 'done', amount: { $lt: 1 }, oldTransferId: { $nin: [null, ''] } }, { username:1, userId:1, oldTransferId:1, oldBalance:1, reference:1, round:1, startedAt:1, finishedAt:1 })`
- **Libro reseteado con un retiro ya anotado** (226.12, H2 — combinación siempre anómala en el motor viejo; el motor nuevo los manda a revisión a mano):
  `db.platformmigrations.find({ status: { $in: ['failed','held'] }, phase: 'check', withdrawnAt: { $ne: null } }, { username:1, userId:1, status:1, amount:1, oldBalance:1, oldTransferId:1, withdrawnAt:1, healSeenAt:1, reference:1, updatedAt:1 })`
  (los que tienen `amount` 0 y sin `oldTransferId` son usuarios sin saldo: no hubo retiro).
- Sospecha DÉBIL (hubo un intento anterior; la mayoría son usuarios sin saldo):
  `db.platformmigrations.find({ status: 'done', amount: { $lt: 1 }, $expr: { $gt: [ { $subtract: ['$finishedAt', '$startedAt'] }, 60000 ] } }, { username:1, userId:1, oldBalance:1, reference:1, startedAt:1, finishedAt:1 }).sort({ finishedAt: -1 }).limit(500)`
- Sospecha DÉBIL CON MONTO (226.12, H1 — terminó con monto pero hubo un intento anterior; mirar si tiene MÁS DE UN retiro de traslado):
  `db.platformmigrations.find({ status: 'done', amount: { $gte: 1 }, $expr: { $gt: [ { $subtract: ['$finishedAt', '$startedAt'] }, 60000 ] } }, { username:1, userId:1, amount:1, oldTransferId:1, reference:1, startedAt:1, finishedAt:1 }).sort({ finishedAt: -1 }).limit(500)`
- **La lista NO es exhaustiva** (ver 226.12, H1): `attempts` se pone en 0 al terminar, así que no hay una huella segura del caso
  "el cliente volvió a cargar antes del reintento". Ante un reclamo de un cliente mudado desde el 2026-11-19, mirar sus retiros de traslado en JUGAYGANA.
- Lo mismo desde el panel: 🚚 Mudanza → "🕵️ Mudanzas sospechosas (motor anterior)" → **Buscar sospechosas**
  (`GET /api/admin/platform/migration/suspects`, solo admin general, no mueve plata).
- **Confirmación a mano, usuario por usuario:** en el historial de la JUGAYGANA vieja, un retiro "Traslado de saldo a jugaygana.io"
  de ese usuario (cerca de `startedAt`; si el libro guarda `oldTransferId`, es ese movimiento) **sin** una carga "Saldo trasladado
  desde la plataforma anterior" con la reference `vip-mig-<userId>-r<round>` en jugaygana.io. Si falta, se le carga ese monto a mano
  en jugaygana.io. El motor NO lo puede reparar solo: el libro `done` por $0 ya no sabe cuánto se retiró.

#### 226.3 Qué se corrigió en el motor (`src/services/platform.js`, modelos)
- **a.** El libro nace `running` + `phase:'check'` + `lockedAt` en el mismo upsert (no existe un `running` sin latido).
- **b.** Un `running` ajeno con latido fresco (< 10 min) ⇒ `busy`. Vencido ⇒ se RECLAMA con una escritura condicional al latido leído (uno solo gana) y recién el ganador recupera.
- **c.** `_recoverStale` relee y cada salida es condicional; nunca escribe `failed` sobre plata en tránsito (`withdrawing` → revisión; `withdrawn`/`depositing` → termina la carga).
- **d.** Pasar a `withdrawing` es condicional a `running`+`check` (`_migIf`): el que no matchea NO retira. Con el retiro confirmado el dueño anota `withdrawn` aunque le hayan tocado el libro.
- **e. Sanación** (`_healInTransit`, al entrar el usuario y tick b2). **Decisión propia de este repo (producción):** se termina la
  carga sola únicamente si el libro prueba el retiro (`withdrawnAt` presente) y no hay memoria de retiro dudoso (`wdFailAmount`);
  si no ⇒ `review` para una persona ("RESOLVER A MANO"), sin mover plata. La carga va con la reference de siempre
  (`vip-mig-<userId>-r<round>`): si ya había entrado, jugaygana.io contesta `duplicate`.
- **f.** `plat.migrationSuspects()` (226.2).
- **Candados (auditoría 4):** se sueltan solo con su ficha (`_readLock` / `_unlockUserAs`; el `_unlockUser` sin ficha sigue existiendo pero NO hace nada: avisa por log), se ponen
  solo si el libro releído lo justifica (`_lockIfTransit`; así quedaba un usuario YA mudado con candado para siempre), y el paso **e**
  del tick levanta los candados sin dueño de más de 10 min (índice parcial nuevo `users {platformMigratingAt:1}`).
- **Retiro dudoso que aterriza tarde:** la cancelación automática de una revisión exige DOS lecturas de saldo intacto separadas por
  5 min (`reviewIntactAt`); toda cancelación deja la memoria `wdFailBalance`/`wdFailAmount`; `resolveReview(false)` con el saldo ya
  bajado responde `BALANCE_DROPPED` y pide `confirmDropped`. La memoria se mantiene al día con lo que la app mueve en la vieja
  (`_memAdjust` en las 4 operaciones de plata de la fachada) y, si al mudar el saldo es menor al esperado sin llegar al monto, se
  muda lo que hay y queda la marca `wdGap*` ("🔎 Mudanzas para mirar").
- **Retiro de la mudanza más estricto (solo el motor, opción nueva `strictUnclear` de `jugaygana.withdrawFromUser`):** una respuesta
  200 de la vieja que no es ni éxito ni rechazo explícito se verifica por saldo (4 lecturas estables ante errores de red) en vez de
  tomarse como rechazo. **Los retiros de clientes no usan la opción: siguen exactamente igual.**
- **NO se trajo** `creditUserBalanceVerified` / `verifyByBalance` (no aplica a este repo: `jugaygana.creditUserBalance` ya verifica por saldo y se llama con `noRetryAfterAmbiguous`).
- Modelos: `PlatformMigration` (`reviewIntactAt`, `wdGap*`, índices `{residualPhase:1}`, parciales `{wdFailAmount:1}` y `{wdGapOpen:1}`, `{phase:1,status:1}`),
  `User` (índice parcial `{platformMigratingAt:1}`), `FireStreak` (`pendingCashRewardId`, `cashRewardHolds`, índice parcial `{'cashRewardHolds.id':1}`). Se crean solos al arrancar.

#### 226.4 Fueguito y reembolsos
- **Fueguito — el defecto existía acá:** la reference del premio se generaba por llamada y un resultado ambiguo devolvía el premio a
  "pendiente" ⇒ el cliente lo reclamaba de nuevo y cobraba dos veces. Ahora: id propio del premio (`pendingCashRewardId`) guardado
  ANTES de llamar, reference `vip-fire-<id>`; ambiguo o excepción con envío posible ⇒ FRENADO (`cashRewardHolds`) +
  `_alertMoneyAmbiguous` + 409 `{held:true}`; excepción `platformNotSent` ⇒ se restaura. Reintento del cliente solo en jugaygana.io
  (misma reference ⇒ `duplicate`). Salida a mano: `GET /api/admin/fire/holds` y `POST /api/admin/fire/holds/resolve` (solo admin
  general): "ya entró" / "no entró" (espera 2 min en jugaygana.io, 20 min en la vieja).
- **Reembolsos:** el `catch` del diario liberaba la reserva ante CUALQUIER excepción (posible doble cobro) y el semanal / mensual no
  tenían `try` (la reserva quedaba tomada sin aviso). Ahora los tres: reserva liberada solo con `platformNotSent`; cualquier otra
  excepción ⇒ ambiguo (`verifyPending` + alerta). `_refundJgId`: un NACIDO en jugaygana.io no se busca por nombre en la vieja (le
  guardaba el id de una cuenta ajena) y **puede reclamar** (antes: "Tu cuenta no está vinculada"). El tablero de referidos usa el mismo criterio.
  (`_refundRemindRun` no existe en este repo: N/A.)

#### 226.5 Otras correcciones de `server.js`
- **M1** `POST /api/users/:id/sync-jugaygana`: 400 para un usuario `partner` o mudándose.
- **M2 / B6** bono general: `_creditGeneralBonus` relee la plataforma (la carga puede haber MUDADO al usuario) y aplica mínimo / máximo
  de bono de jugaygana.io y el rollover permitido (`_generalBonusPartnerAdjust`); menor al mínimo ⇒ no se da (nota interna, y la carga
  no cae a otro bono automático). Rastro durable `metadata.generalBonus { status, amount, reference, at }` en la Transaction de la carga.
- **B1** (análogo de este repo): en la carga por banco, un bono app AMBIGUO ya no deja que se intente el lote encima (`blockOthers`).
  La cascada manual de % de ruleta / historia de V no existe acá: N/A. **B2** N/A: las references de la carga por banco ya salían de la transferencia.
- **`_deductChipsAtConfirm`:** para un mudado, la respuesta OK de jugaygana.io confirma el descuento (si ganaba una apuesta entre las
  dos lecturas quedaba "no confirmado" con las fichas descontadas). La regla #161 y el anti-fantasma de la vieja quedan intactos.
- **`_alertMoneyAmbiguous(…, platform)`** nombra la plataforma donde hay que verificar (Telegram se mantiene). **B9:** textos que decían "JUGAYGANA" fijo para un mudado.
- **B7 sorteos:** la lectura única de la vieja de un MUDADO no se pide hasta 3 h después de mudarse (`SORTEO_MOVED_WAIT_MS`; tope total de 6 h desde el cierre si se mudó después del cierre).
- **M3:** `POST /api/admin/users` valida el nombre con `validateUsername` (la misma regla del registro).
- Rutas nuevas (solo admin general): `GET /api/admin/platform/status?only=attention`, `GET …/migration/suspects`, `GET …/migration/gaps`, `POST …/migrations/:userId/gap-ack`, las dos de fueguito.

#### 226.6 Panel (`public/adminprivado2026/`, admin-sw v95; v96 con 226.12)
- Contador de atención en el ítem 🚚 Mudanza (se suma a Telegram, no lo reemplaza).
- Botones de la tabla de mudanzas por `data-*` + `mudAct(this)` (un nombre con comillas dentro del `onclick` se ejecutaba como código).
- "NO se hizo" con el saldo ya bajado ⇒ segunda confirmación con los números (`confirmDropped`).
- Cards nuevas en 🚚 Mudanza: "🔥 Premios de fueguito frenados", "🔎 Mudanzas para mirar (saldo menor al esperado)" y "🕵️ Mudanzas sospechosas (motor anterior)" (esta última es propia de este repo).
- No se trajo el cartel único de avisos por socket de V (allá no hay Telegram). La PWA del cliente no se tocó (sin bump de `CACHE_VERSION` / `?v=`).

#### 226.7 Tests
- `scripts/test-platform-migration.js`: secciones 17b (carrera), 19, 20 (fueguito con el código real recortado), 21, 22 + E2 (política de libros viejos de este repo) + retiro estricto + `_deductChipsAtConfirm`.
- `scripts/test-general-bonus.js` (+17: M2, B6, B1, M1, M3, reembolsos), `scripts/test-sorteos-server.js` (B7), `scripts/test-gift-fallback.js` (dos asserts estáticos `return` → `await`, por el `_memAdjust`).
- Ningún test existente se aflojó. Los tests nuevos FALLAN contra el código de HEAD (comprobado).

#### 226.8 Verificación (2026-12-05, sobre el árbol final; todo en 127.0.0.1, nada real)
- `node --check` de todo lo tocado, `node scripts/check-tdz.js` limpio, sin `function` duplicadas en `server.js` / `platform.js` / `admin.js`. Los 13 `scripts/test-*.js` pasan.
- **Explorador de intercalados** (el `platform.js` real, ≥ 1.600 semillas por perfil; el libro dañado de partida lleva `withdrawnAt`,
  como lo dejaba el motor anterior de este repo):
  - Motor de HEAD: violaciones en TODOS los perfiles — `fix129e/ilv.js` (16 perfiles): pure 13, pure2 13, db 177, db2 173, full 309,
    full2 295, kill 128, kill2 88, late 137, late2 122, resid 61, resid2 53, lateadm 198, lateadm2 184, residx 87, residx2 85;
    original del auditor (12): pure 12, pure2 12, db 44, db2 17, full 276, full2 259, kill 67, kill2 16, late 205, late2 190, resid 19,
    resid2 10; `holeb` 435 de 2.000. La mayoría del tipo "PLATA: vieja + nueva ≠ esperado, SIN ninguna alerta".
  - Motor final: 0 violaciones en los 16 perfiles; original: 0 salvo late 74 / late2 78, TODAS del grupo aceptado "CANDADO SUELTO con
    N en tránsito (libro failed/check)" (retiro rechazado que aterriza tarde: la memoria lo manda a revisión, no se pierde plata);
    `holeb`: 1 de 2.000 (semilla 1103), del mismo grupo, y termina con la plata completa (el motor final de V da exactamente lo mismo).
- **E2E con el `server.js` REAL** (copia nueva del árbol + mongod en memoria + las dos plataformas falsas):
  - Carrera `c7b-race` (12 usuarios por corrida) con el server de HEAD: **5, 3 y 2 usuarios afectados** (20.000, 12.000 y 11.000 de
    plata de prueba retirada de la vieja y no cargada, sobre 42.000). Con el árbol final ×5 (+1 sobre el árbol definitivo): **0 afectados** en todas.
  - `c7-two` (2 instancias, 8 usuarios) con HEAD: falla 3 de 3 corridas (2, 4 y 3 usuarios con el retiro hecho y ninguna carga). Final ×5 (+1): 12/12 en todas.
  - Fueguito / lotes / bonos / comisiones / retiro completo de un mudado / equipos / cierre de cuenta vieja (`c3a-flows`, sin la
    sección de ruleta, que en este repo tiene otras puertas y no se tocó): HEAD 47/52 — el fueguito ambiguo se cobra DOS veces
    (saldo 1.000 por un premio de 500). Final 51/52: la única que falla es `bono.mud.ref` (el bono manual sigue con reference por
    pedido, a propósito, igual que en V).
  - Fueguito frenado, candados sin dueño, `BALANCE_DROPPED`, índices creados al arrancar y usados (`d129e`): 39/39.
  - Reembolsos (`c2-refunds`): HEAD 23/34 — a un NACIDO en jugaygana.io con un homónimo en la vieja le pagaba con lo jugado por la
    cuenta AJENA (semanal: $20.140 en vez de $160; mensual: $10.100 en vez de $110) y a los demás nacidos les decía "no vinculada". Final 34/34.
  - M1 / M2 (`d226d`): HEAD 7/11 (falla M1 ×2 y M2 mínimo / máximo). Final 11/11.
  - Memoria / marcas `wdGap` / índices (`d129f`): 16/16.
  - **Regresión con la mudanza APAGADA y sin jugaygana.io** (`c8`, misma pasada contra HEAD y contra el final): 22 pasos idénticos y 5
    que difieren solo en valores al azar (separador multipart, usuario del agente de prueba, teléfono generado); los 11 movimientos de
    plata en la JUGAYGANA falsa y los saldos finales son IDÉNTICOS; 0 llamadas a la plataforma nueva en los dos.
  - Panel: las funciones nuevas con un DOM simulado (contador, tabla sin el usuario en el `onclick`, `BALANCE_DROPPED` → `confirmDropped`, fueguito frenado, "para mirar", sospechosas).
- Los tests nuevos fallan contra el código de HEAD (comprobado con una copia de HEAD).

#### 226.9 Hallazgos propios de este repo corregidos de paso
- **`RefundClaim.verifyPending` no se guardaba:** el campo estaba escrito DENTRO de la definición de `transactionId` en el modelo
  (Mongoose lo tomaba como una opción). La reserva igual no se liberaba (quedaba `transactionId:'VERIFICAR'`), pero el cierre diario
  nunca listó los reembolsos en verificación. Para encontrar los históricos: `db.refundclaims.find({ transactionId: 'VERIFICAR' })`.
- **Regalo de fichas de un lote (`_creditNotifBatchGift`):** una EXCEPCIÓN al acreditar liberaba la reserva del canje (el cliente podía
  canjear de nuevo; en la vieja no hay reference que lo frene). Ahora es ambigua salvo `platformNotSent`, alerta, y el canje ambiguo
  deja `creditError: 'VERIFICAR: …'` en el destinatario (se ve en el detalle del lote).

#### 226.10 Al desplegar (orden) — escrito para seguirlo paso a paso
**Por qué tanto cuidado:** si durante el despliegue conviven instancias con el motor VIEJO y el NUEVO, el viejo no respeta las
escrituras condicionales del nuevo. Y **poner la mudanza en pausa sola NO alcanza**: la pausa solo frena las mudanzas nuevas que
arrancan solas. Con la pausa puesta, el motor viejo sigue cada minuto cancelando revisiones con una sola lectura de saldo,
reintentando, destrabando mudanzas "colgadas" sin mirar el estado actual y moviendo residuos; y el botón "Mudar ahora" saltea la pausa.

1. **Antes de tocar nada:** correr las consultas de solo lectura de 226.2 (las cinco, incluida la de "libro reseteado") y guardar el resultado.
2. **Pausar la mudanza** desde el panel → 🚚 Mudanza.
3. **Esperar a que no haya nada en movimiento** (15 a 20 minutos). Comprobarlo con esta consulta de solo lectura, que tiene que dar **0**:
   `db.platformmigrations.countDocuments({ $or: [ { status: 'running' }, { status: 'review', reviewAutoUntil: { $ne: null } }, { residualPhase: { $in: ['claiming', 'withdrawing'] }, residualAt: { $gt: new Date(Date.now() - 20*60*1000) } } ] })`
   (mudanzas en curso · retiros dudosos que todavía se verifican solos · residuos que se están moviendo ahora). Si no baja a 0, no desplegar todavía.
   Un residuo en `withdrawing` de hace más de 20 minutos no está en movimiento: quedó para revisión de una persona y no frena el despliegue.
4. **Desplegar TODO DE UNA**, no por tandas: en Elastic Beanstalk, política "All at once" (o "Immutable" con el cambio de tráfico al
   final), para que no convivan los dos motores. Si solo se puede por tandas ("Rolling"), hacerlo en el horario de menos uso.
   (Antes, probar en Render.) Los índices nuevos se crean solos al arrancar: dos de los cuatro de `platformmigrations` son parciales
   y chicos (`wdFailAmount`, `wdGapOpen`) y los otros dos son COMPLETOS (`{residualPhase:1}` y `{phase:1,status:1}`: recorren toda la
   colección una vez, en segundo plano).
5. **Durante el despliegue no tocar ningún botón de 🚚 Mudanza** (ni "Mudar ahora", ni resolver revisiones, ni residuos).
6. **Con TODAS las instancias en la versión nueva:** mirar Telegram (avisos "🩹 … SANADA" y "RESOLVER A MANO"); en 🚚 Mudanza el
   contador del menú, el filtro "🛑 En revisión" (ahí aparecen los libros viejos dudosos, con los pasos en el aviso) y "⏳ Carga
   pendiente"; apretar "Buscar sospechosas". Repetir las consultas de 226.2: la primera ("todavía reparables") y la de "libro
   reseteado" tienen que ir a **0** en unos minutos (20 por pasada del tick, una pasada por minuto).
7. **Recién entonces reanudar** la mudanza.
8. Para cada sospechosa FUERTE (y las "débil con monto" que se quieran mirar): búsqueda manual de 226.2 y carga a mano en jugaygana.io si falta.

**Si hay que volver atrás (rollback):** pausar la mudanza ANTES de volver a la versión anterior y repetir el paso 3. El motor viejo no
entiende la revisión "RESOLVER A MANO" como algo especial (la ve como una revisión común ya pasada a una persona: no la toca sola) ni
las marcas nuevas; los libros que el motor nuevo dejó en `deposit_pending` los termina igual.

#### 226.11 Riesgos que quedan y lo que NO se verificó
- Nada se probó contra las plataformas reales ni contra la base de producción; el panel, solo con un DOM simulado (sin navegador real).
- No se probó un despliegue mixto (instancias con motor viejo y nuevo a la vez): por eso los pasos 2 a 5 de 226.10 (pausar NO alcanza; hay que esperar y desplegar de una).
- La revisión a mano de la sanación depende de que la persona siga los pasos del aviso; si responde "sí se hizo" con un monto que no
  es el del retiro real, se carga el monto del libro (la reference evita duplicar una carga que ya hubiera entrado, no corrige el monto).
- El H2 puede mandar a revisión a mano libros de usuarios cuyo retiro SÍ se cargó por otro camino que no dejó al usuario como `partner`
  (no se encontró ninguno en el código, pero no se miró la base real): "sí se hizo" ahí no duplica (misma reference).
- La consulta nueva del tick (libros reseteados) usa el índice de `status`; recorre los `failed`/`held` una vez por minuto (no se midió con el volumen real).
- La sospecha "FUERTE" depende de que la JUGAYGANA real devuelva un id de retiro; si no lo devuelve solo queda la "débil" (muchos falsos positivos).
- La sanación automática carga en jugaygana.io la plata de un libro `failed`/`held` + `withdrawn`/`depositing` con `withdrawnAt` y sin
  memoria: se apoya en que el motor anterior solo anotaba esa fase tras un retiro confirmado (revisado en el código de todas sus
  versiones, no en datos de producción). Si en producción hubiera libros así editados a mano, mirarlos antes (consulta 1 de 226.2).
- La verificación de un retiro dudoso es por SALDO: un crédito por exactamente el mismo monto entre el retiro y la lectura lo hace ver intacto.
- Con la memoria en más caminos habrá revisiones "falsas" (cliente que perdió todo después de un retiro cancelado): el texto pide mirar el historial antes de responder.
- "No entró" sobre un premio de fueguito frenado de la JUGAYGANA vieja lo vuelve a pagar si la persona se equivocó (ahí nada deduplica): 20 min de espera + confirmación.
- El retiro estricto del motor puede mandar a revisión mudanzas que antes fallaban limpio (respuesta rara de la vieja + saldo ilegible).
- No tocado (decisión pendiente del owner, igual que en V): bono manual con reference por pedido; `verifyPending` de reembolsos sin pantalla
  propia para resolver; alta en jugaygana.io con respuesta perdida; el caso B1 del bono app ambiguo en la carga por banco no tiene e2e (solo test en frío).

#### 226.12 Correcciones de la auditoría independiente (misma fecha, antes de ir a `main`) — admin-sw v96
- **Última pasada del auditor (visto bueno para `main`) — dos ajustes bajos en `resolveReview`, con test en frío (L1, L2):**
  (L1) "NO se hizo" en una revisión "RESOLVER A MANO" ya no deja la memoria `wdFail*` ("ese retiro puede aterrizar tarde"): ahí el
  retiro ya se había hecho; con la memoria, si el cliente después jugaba justo ese monto se abría una revisión común cuyo texto
  llevaba a cargar encima de la carga manual. (L2) "SÍ se hizo" en una revisión a mano de un libro SIN monto se rechaza
  (`HEAL_NO_AMOUNT`): cargaba $0 y dejaba la pérdida escondida como "resuelta a mano".
- **H2 — libro reseteado con un retiro ya anotado** (`failed`/`held` + fase `check` + `withdrawnAt` + monto o `oldTransferId`): es la
  OTRA cara de la misma carrera (el retiro se anotó y después el otro proceso pisó el libro a "fallida sin plata movida"). El motor
  viejo lo re-mudaba con $0 a los 2 minutos. Ahora `_healResetBook` (al entrar el usuario y paso b2' del tick) lo manda a revisión
  "RESOLVER A MANO": **nunca carga solo**, sin candado. Se excluyen: monto 0 sin id de retiro (no hubo retiro) y el usuario que ya es
  `partner` (su carga entró; el libro queda marcado y no se toca). Marca nueva `PlatformMigration.healSeenAt`: el motor nuevo nunca
  deja esa combinación sin la marca (revisado: `withdrawnAt` solo se escribe al pasar a `withdrawn` o en "sí se hizo", y desde ahí
  no hay camino de vuelta a `check` salvo la revisión a mano resuelta "no se hizo", que ya lleva la marca).
- **H3 — textos de la revisión "RESOLVER A MANO":** el aviso y el `BALANCE_DROPPED` se contradecían (uno decía "otro monto ⇒ cargalo a
  mano y respondé no se hizo"; el otro, al responder eso, "si el retiro figura respondé sí se hizo" ⇒ carga del monto dudoso ENCIMA de
  la manual). Ahora un solo orden en los dos lados (`_healManualSteps`): monto igual ⇒ "SÍ se hizo"; otro monto ⇒ "NO se hizo" →
  confirmar el aviso de saldo bajado → "Mudar ahora" → carga manual del monto real; ningún retiro ⇒ "NO se hizo". La segunda
  confirmación del panel usa el texto del servidor (`confirmText`). Una mudanza que pasó por esa revisión ya no queda como sospecha
  FUERTE para siempre: `migrationSuspects` la cuenta aparte (`resolvedByHand`) y `lastError` guarda quién la resolvió.
- **H1 — la lista de sospechosas NO es exhaustiva.** El motor viejo no dejaba quieto un libro dañado: en la apertura siguiente lo
  reiniciaba. Si el saldo en la vieja era 0 ⇒ `done` por $0 (sospecha fuerte). Pero **si el cliente volvió a cargar X en la vieja
  antes del reintento, quedó `done` con `amount = X` y un `oldTransferId` nuevo: el primer retiro se perdió y no deja la huella
  fuerte.** Se agregó la sospecha `débil-monto` (terminó con monto y pasó más de 60 s entre el alta del libro y el final = hubo un
  intento anterior). Ojo: `attempts` NO sirve para buscarlos (se pone en 0 al terminar). Para confirmar uno: en JUGAYGANA, ver si
  ese usuario tiene **más de un** retiro "Traslado de saldo a jugaygana.io"; cada uno tiene que tener su carga en jugaygana.io.
  El panel lo avisa arriba de la lista.
- **Fueguito:** la plataforma del usuario se lee ANTES de enviar el premio. Ante una excepción, el frenado se anota con esa
  plataforma solo si después del envío sigue siendo la misma y no hay mudanza en curso; si no ⇒ `'unknown'` (espera de 20 min y
  decisión de una persona, sin reintento automático). Antes se leía después: si la mudanza terminaba en el medio, el frenado quedaba
  como `partner` y el reintento "seguro" podía pagar de nuevo lo que ya había entrado en la vieja. (Mismo arreglo en V, 129g.)
  El vencimiento de un premio no reclamado deja una línea en el log con su reference (incluye el que volvió de FRENADO con "no
  entró" y no se reclamó ese día: **vence sin pagarse y solo queda ese log + la nota interna del chat, que dura 3 días**).
- **M3:** el nombre se guarda ya recortado (se validaba con trim y se guardaba con los espacios). **La validación vale para TODOS los
  roles** (el alta de staff comparte la ruta): un nombre de staff con ñ, acentos o espacios ya no se puede CREAR desde el panel; las
  cuentas que ya existen no se tocan y siguen entrando. Para ver si hoy hay staff con nombres así (solo lectura):
  `db.users.find({ role: { $ne: 'user' }, username: { $not: /^[a-zA-Z0-9_.-]{3,30}$/ } }, { username: 1, role: 1 })`.
- **Menores:** comentario de `FIRE_HOLD_FRESH_MS` (20 minutos, no "igual que sorteos"); `_generalBonusTrace` sin el parámetro
  `onlyIfSet` que nadie usaba; el cierre diario nombra la plataforma donde opera hoy el usuario en los "VERIFICAR" (antes decía
  siempre JUGAYGANA).
- **Tests:** `test-platform-migration.js` + E3 (H2/H3), K (H1) y fueguito "plataforma antes del envío"; `test-general-bonus.js` 106
  (+1 M3 recortado). Los nuevos fallan contra el commit anterior de la rama (`107d56b`, comprobado). Los 13 `scripts/test-*.js`
  pasan; `node --check`, `check-tdz` y funciones duplicadas, limpio.
- **Verificación de esta ronda (todo en 127.0.0.1):** explorador de intercalados sobre el `platform.js` nuevo, 1.600 semillas por
  perfil: 0 violaciones en los 16 perfiles de `ilv.js` y en `holeb` (2.000); en el original, 0 salvo late 67 / late2 76, todas del
  grupo aceptado "CANDADO SUELTO con N en tránsito (libro failed/check)". E2E sobre una copia nueva del árbol: `c7b-race` ×2 →
  0 afectados en las dos; `c7-two` ×2 → 12/12 en las dos; `d129e` 39/39. Panel: DOM simulado (texto propio de la segunda
  confirmación, sospechosas "débil con monto" / "resueltas a mano"). **NO probado:** el H2/H3 no tiene e2e ni perfil propio en el
  explorador (solo test en frío: el explorador no arma libros reseteados); el texto del cierre diario solo tiene chequeo de
  sintaxis; nada contra plataformas reales ni navegador real.

## Sesión 2026-12-04

### 225c. 🛠️ Segunda auditoría de SORTEOS (sobre #225b) — PWA v81 · admin-sw v94
- **#225g (prueba real de CARGASGIROX):** un quincenal del mes anterior sin pagar (siempre pasa con el de los últimos días: se revela el 1°) no aparecía en el panel ⇒ no había botón "Acreditar" (la ruta sí pagaba). `GET /api/admin/sorteos` devuelve además `prevMidDraws` (actas `mid` del período anterior) y el panel las muestra en "Quincenales del mes anterior".
- **#225f (prueba real en giroxNARDO):** el titular propio también se reconoce con las palabras en otro orden ("MARTINEZ LUCIA BELEN" = "Lucia Belen Martinez"). OJO con la lista a mano de titulares propios: el modelo Config guarda las keys en minúsculas, así que cargada a mano en la base la key es `ourholders` (con `ourHolders` no se lee).
- **#225e bis (prueba real):** el titular PROPIO de la casa se reconoce aunque el banco lo informe con otra puntuación o espacios ("S.A." vs "SA"): `_holderCompactEq`. Antes, clientes con una transferencia cuyo origen era nuestra cuenta podían quedar excluidos del sorteo como "multicuenta por banco".
- **#225d (hallado por la prueba real de punta a punta):** el admin inicial que siembra el arranque en una base NUEVA no podía entrar ("Credenciales inválidas"): la clave se hasheaba dos veces (`bcrypt.hash` en el arranque + el pre-save del modelo). Ahora va en claro al `create`. No afecta a una base con el admin ya creado.
- **#225e (prueba real de punta a punta: 243/244; y hallazgo de la prueba real de VIPCARGAS):** en la JUGAYGANA vieja `creditUserBalance` reenvía sola cuando un envío sin respuesta deja el saldo sin cambios; si ese primer envío se aplica TARDE entran los dos = pago doble. Nueva opción `opts.noRetryAfterAmbiguous` (pasa por `plat.creditUserBalance`; hoy la usa sólo el pago de premios de sorteos): no reenvía, corta como ambiguo (premio frenado + alerta). Los demás regalos siguen igual (decisión del owner si quiere lo mismo). En jugaygana.io no aplica (la reference deduplica).
La segunda revisión independiente (commit `2ef81ad`) no encontró camino de pago doble; se corrigió lo que sí encontró. Sorteos sigue
APAGADO de fábrica.
- **Fin de día argentino (C1):** el "día por día" pedía hasta `d T23:59:59Z` = 20:59 de Argentina, así que lo jugado de 21 a 24 h caía
  en el día siguiente. Ahora `plat.oldDayEnd(d)`: 23:59:59 ART en el formato de fechas activo (con `iso` se manda 23:59:59Z para que
  siga siendo el día `d`).
- **"Recalcular" en el panel (C2):** el sondeo rearmaba toda la sección cada 5 s (se perdía lo que se estaba escribiendo), seguía fuera
  de la sección y pegaba al GET pesado. Ahora hay `GET /api/admin/sorteos/engine` (solo motor), se actualiza solo el renglón del motor,
  al terminar se recarga una vez (o queda "tocá para actualizar" si hay un campo en uso) y se corta al salir de la sección.
- **Avisos escapados (C3):** todos los `showToast` de la sección pasan por `_srtToast` (el texto del servidor / de la plataforma ya
  no llega crudo a `innerHTML`). Se revisó el resto de los `innerHTML` de la sección: ya estaban escapados.
- **Historial de resoluciones (C4):** va a `payResolvedLog` (array); `payResolved` no se escribe más.
- **Plataforma confirma + base caída (P1):** anotar `credited` se insiste 90 s; después la traba `entered:true` otros 90 s; si tampoco,
  marca aparte `Config['srtentered_<ref>']` (+ memoria de la instancia + reintento en segundo plano hasta 1 h). El intento huérfano,
  la traba genérica y "No entró" consultan esa marca: con ella el premio queda como ENTRÓ (solo "Ya entró"). El aviso sale siempre y
  primero.
- **Tope de la llamada (P2):** los clientes tienen timeout por pedido (20 s / 30 s), pero igual se puso un tope total de 25 min a la
  acreditación del premio: pasado, queda frenado + aviso, sin latido y con el lock hasta que venza. Una respuesta tardía que confirme
  deja la marca "entró" y avisa. Se loguea si el latido no puede renovar el lock.
- **"Día por día" con salida (P3 / P4):** a la 2ª falla de un jugador se guarda la lectura buena sin repartir; tope de 300 consultas
  por pasada (pasado el tope, sin repartir) y el tiempo de la pasada se mira entre consultas.
- **Mudado con lecturas vacías (P5):** para dar por 0 la lectura única de un mudado, las dos lecturas vacías tienen que estar separadas
  por 24 h. *No se hizo* el chequeo de "tiene cargas en la vieja en el período": las Transactions no dicen en qué plataforma fue la
  carga de forma barata.
- **Multicuenta por banco (P6):** se excluye solo con CUIT igual (por dígitos) o con el mismo nombre en movimientos SIN CUIT de los dos
  lados; un lado con CUIT y el otro sin = no se excluye.
- **Aviso semanal (P7):** si no se puede guardar la tanda enviada (3 intentos) el envío se corta.

**Tests:** `oldDayEnd` con el formateador real en los 6 formatos; el doble del "día por día" responde por instante (una apuesta de las
22:30 queda en su día); base caída después de acreditar (acta sola, y base entera) ⇒ el huérfano sabe que entró; 2ª falla del día por
día; mudado con vacíos a 1 h / 23 h / 24 h; casos de CUIT. **Sin test:** P4 (tope de 300), P7 (corte del aviso), el tope de 25 min y
el sondeo del panel (solo `node --check`).

### 225b. 🛠️ Correcciones de la auditoría de SORTEOS (#225) — PWA v80 · admin-sw v93
Auditoría independiente sobre el commit `004f11a`; cada punto se verificó contra el código antes de tocar. Sorteos sigue APAGADO de fábrica.

**Pago de premios (plata)**
- **Pago doble por lock vencido:** el lock `pay-<ref>` duraba 6 min sin renovarse y `creditUserBalance` contra la JUGAYGANA vieja puede
  tardar más. Ahora dura 30 min (`SORTEO_PAY_LOCK_MS`), un latido lo renueva cada minuto mientras la llamada está en vuelo y se suelta al
  terminar. El intento lleva `tryId`.
- **"No entró" (lo único que libera) se rechaza** si ya hay `credited`, si el intento tiene menos de 30 min (`PAY_SETTLING`: "puede
  haber un intento todavía en curso: esperá N minutos"), si existe la Transaction `srt-<ref>` o si la plataforma confirmó el ingreso. El
  camino del `payTry` huérfano solo traba.
- **Anotar `credited`:** se mira `matchedCount`; si no anotó se relee. `credited` de otro intento ⇒ segunda acreditación ⇒
  `payDouble` en el acta + alerta "POSIBLE PAGO DOBLE" + 409 `PAY_DOUBLE` (el registro se termina una sola vez). Si no, 4 reintentos de
  escritura; si la plataforma dijo que entró y no se pudo anotar ⇒ `payHold` con `entered:true`, alerta "ENTRÓ (confirmado por la
  plataforma) — no se pudo anotar" y mensaje verdadero al admin (502 `CREDITED_UNSAVED`, se resuelve con "Ya entró").
- `credited` se evalúa ANTES que `payHold` (ya no hay callejón sin salida: pagar termina el registro y limpia la traba).
- Traba + mudanza: el aviso y el panel dicen en qué plataforma fue el intento; si el cliente ya está en la otra, el panel avisa que el
  saldo de la vieja se trasladó y que hay que mirar el HISTORIAL de movimientos, no el saldo. `payResolved` guarda historial (array).

**Lo apostado en la JUGAYGANA vieja**
- **Cola:** se ordenaba por la última lectura BUENA, así que 8 jugadores que fallan siempre quedaban primeros y cortaban cada pasada.
  Ahora se ordena por último intento, cada falla anota `oldTryAt` / `oldFails` y espera 30 min × 2^(fallas−1); para el corte de 8
  seguidas solo cuentan las caídas (red / HTML / 5xx), no lo propio de un jugador ni la falta de id. Paralelismo 3 → 2.
- **Nunca baja:** `oldWag = max(guardado, leído)`; un valor menor (o un 0 con algo guardado) es lectura fallida. Una respuesta sin
  `totals.ARS` ya no es "apostó 0": `parseRoyaltyResponse` suma el campo `totalsFound` (nada más cambia para reembolsos / referidos) y
  `plat.getOldWagered` devuelve `code:'empty'`.
  *Decisión:* sin nada guardado, "vacío" se toma como 0 probable y cuenta como lectura final recién a la 2ª vez seguida con el período
  cerrado — si no, cada cliente que cargó y no jugó frenaría la huella 3 días. No se pudo verificar qué responde la API real para
  alguien sin jugadas.
- **Días sin leer:** para los ANOTADOS de la vieja, si pasó al menos un día entero sin leerse se pide el acumulado al fin de cada día
  faltante (hasta 7) y se reparte día por día; todo o nada. Los no anotados y la lectura única del mudado quedan sumados al día en que
  se leyeron: las Bases ya no dicen "nunca se pierde", dicen eso.
- Panel: el diagnóstico muestra cuántos esperan reintento, cuántos fallan seguido y cuántos no tienen id.

**Resto**
- "Recalcular ahora" larga la pasada en segundo plano y contesta enseguida; el panel consulta cada 5 s (antes daba timeout).
- Bases: a quien sigue en la vieja pero se va a mudar (mudanza prendida, flujo `sorteo` > 0) el "sin rollover" va en condicional.
- Regalos locales: se suman los premios de ruleta acreditados (no dejan Transaction). Bono de jugaygana.io: se le resta lo que
  UNIFICAR contó de más (Σ `metadata.mergedBonus`).
- Multicuenta por banco: CUIT de origen como identidad cuando vino; homónimos con CUIT distinto no se excluyen; titulares propios
  salen de las cuentas hgcash / Finpro (panel y SSM), `Config['cbu']` y la lista opcional `Config['ourHolders']` (hoy solo se carga por
  base: no tiene pantalla).
- Aviso semanal: respeta `notificationPlan:'solo_reembolsos'` y guarda "enviado" tanda por tanda.
- `featureFlags.set` falla (sin escribir) si no puede leer el valor anterior.
- Comentarios de `public/js/sorteos.js` y `public/css/sorteos.css` sin el nombre del repo de origen.

**No se hizo:** bajar de nivel los logs por consulta de la vieja (habría que tocar `referralRevenueService`, compartido con reembolsos y
referidos).
**Tests:** `scripts/test-sorteos-platform.js` (nuevo: `platform.js`, `parseRoyaltyResponse` y `_createNotifBatchFromBody` REALES) y
bloques #225b en `test-sorteos-server.js` / `test-sorteos-rules.js`.
**Sin verificar en real:** todo corrió en `vm` con dobles (no hay node_modules); cuánto tarda de verdad `creditUserBalance`; que la API
vieja acepte el fin de día `T23:59:59Z` en el rango y qué devuelve para un jugador sin jugadas.

### 225. 🏆 SORTEOS — réplica del #271 → #271d de BUFFALOGIROX (commit de origen ce9d8ae), adaptada a las dos plataformas — PWA v79 · admin-sw v92
**APAGADO de fábrica, con dos llaves:** (1) COMANDOS → **🧩 Funciones nuevas — prender / apagar** → *Sorteos* (`featureFlags.sorteos`,
solo admin general) y (2) dentro de la sección 🏆 Sorteos, "Sorteos visibles en la app" (`Config['sorteos'].enabled`). Con la (1) apagada:
`GET /api/sorteos` responde `{off:true}` (la app esconde tarjetas y botón del chat), el resto de las rutas 404 `FEATURE_OFF`, el motor
y el aviso semanal no hacen nada (ni consultan a las plataformas) y la sección del panel no aparece en el menú.

**Qué es** (igual que en el origen): dos sorteos (`mensual` y `gran`), puntos por lo apostado con plata real (techo diario, días con
carga, semanas constantes), tickets numerados, 1° premio por sorteo verificable (huella de la semilla + lista CONGELADA al cierre →
semilla después; nunca se adelanta), 2° y 3° por ranking, SORTEO EXTRA y quincenales en plata, inscripción paso a paso en la app,
Bases, "🏆 Explicación del sorteo" desde el chat de Soporte, aviso semanal (lunes) y pestaña "¿Sirve?".

**Archivos:** `src/services/sorteos.js` (reglas puras) · `src/models/Sorteo{Entry,Score,Ticket,Counter,Image}.js` · bloque de `server.js`
entre `// ===== #271 SORTEOS` y `// ===== fin #271 SORTEOS =====` (los tests lo recortan por esos marcadores: no renombrarlos) ·
`src/services/featureFlags.js` (NUEVO en esta app) + rutas `/api/admin/features` y `/api/config/access` · PWA `public/js/sorteos.js`,
`public/css/sorteos.css` (+ ganchos en `index.html`, `ui.js`, `chat.js`, SW) · panel: sección 🏆 Sorteos, botón del chat y bloque de
Funciones en COMANDOS · comandos `/sys_sorteo_{explain,winner,paid,nudge}` · tests `scripts/test-sorteos-{rules,server,front}.js`.

**Lo que cambia respecto de BUFFALOGIROX (y por qué):**
1. **Interruptores de funciones:** esta app no tenía `featureFlags.js` ni la sección "🧩 Funciones nuevas": se crearon siguiendo el
   modelo del origen, con UN solo flag (`sorteos`). Cache de 30 s por instancia; sin base ⇒ apagado.
2. **Plata por `plat.creditUserBalance`** (no `girox.creditGift` directo): reference fija `vip-srt-…`, descripción
   `REGALO — Premio del sorteo — …`, `rolloverFlow:'sorteo'`, `_giftMeta` guardado en la Transaction, y el monto del premio es el del
   acta (nunca `mergedTotal`).
3. **Rollover de los premios:** no hay campo en la sección de Sorteos. Es un flujo nuevo de `GIFT_ROLLOVER_FLOWS` (`sorteo`,
   "🏆 Premios de sorteos", def. 0) que el owner maneja en COMANDOS → Rollover de regalos y bonos. Solo existe en jugaygana.io: las
   Bases y el aviso de cada cliente dicen el que de verdad le toca (0 si juega en la JUGAYGANA vieja); `PUT` fuerza `payout.rolloverX:0`.
4. **Pago único sin depender de la reference** (en la JUGAYGANA vieja no deduplica): intento `payTry` escrito ANTES de llamar a la
   plataforma → `credited` → Transaction `srt-<ref>` → `paid` condicional. Falla clara ⇒ se puede reintentar. `code:'migrating'` (o
   `platformMigrating`) ⇒ "reintentá en un minuto", no se movió nada. **`ambiguous`, excepción a mitad de la llamada o un `payTry`
   huérfano ⇒ `payHold` + `_alertMoneyAmbiguous` + `payErr` "VERIFICAR":** el premio queda FRENADO y no se reintenta solo ni con otro
   click, hasta que el admin general resuelva en el panel **"✅ Ya entró"** (se marca pagado SIN mandar plata) o **"↩️ No entró"**
   (se destraba) → `POST /api/admin/sorteos/:key/pay-resolve {entered}`. Todo queda en `payResolved` y en una nota interna del chat.
5. **Lo apostado por plataforma** (`_sorteoStats`): jugaygana.io por lote de 100 (`plat.getPartnerPlayStats`) en cada pasada; la
   JUGAYGANA vieja de a un jugador (`plat.getOldWagered` → `totalBets`), solo cada 6 h por jugador, 3 en paralelo, tope de 15 min por
   pasada y corte tras 8 fallas seguidas (lo que no entra queda para la próxima). Mudado = jugaygana.io + lo de la vieja dentro del
   período leído una vez, y solo antes del corte fijo (`plat.readsOldPlay` → `OLD_NETWIN_CUTOFF_MS`, que NO se tocó). Por eso los
   puntos se actualizan "varias veces por día" (así lo dice la app), no cada hora.
6. **La huella del 1° premio y la del SORTEO EXTRA esperan** a que TODOS estén leídos hasta el cierre (`SorteoScore.stat.final`,
   `_sorteoPendingFinal`); a los 3 días del cierre se publica igual. El panel muestra cuántos faltan.
7. **Bonos:** `bonusGranted` = el mayor entre lo que informa jugaygana.io y los regalos registrados en la app en el período
   (Transactions `bonus` / `refund` / `fire_reward` + depósitos de regalo): en la vieja no hay dato de bonos por API.
8. **Sin lo que esta app no tiene:** historias (el aviso semanal es solo push + mensaje en el chat con botón), Centro de avisos (sin
   topes diario/mensual: una vez por día por cliente con `Config['sorteonudgesent']`), radar de estafa (`fraudFlags`), canal de Telegram
   de ganadores, `STAFF_SECTION_API` / staff por equipo, menú ☰ de la PWA (las entradas son las tarjetas del inicio, la push y el botón
   del chat) y `/go/comunidad` (el link de la Comunidad sale de los equipos de COMANDOS; sin link cargado avisa por toast).
9. **Lotes "solo aviso":** `NotifBatch.giftType` acepta `'none'` (amount 0, sin PromoBonus) y hay un campo `link` (`/?open=…`) que
   viaja en la push y arma el botón del chat. Solo por código (`_createNotifBatchFromBody`), no desde el formulario del panel.
10. **Multicuenta por banco** sin el filtro de "titular propio" (esta app no tiene `_ourHolderNames`); "carga" del paso de inscripción
    abre el pedido de CBU (así se carga acá); marca `AUTOREEMBOLSOS` (`SORTEO_BRAND`).

**Pendiente / no probado en real:** no se pudo levantar el server (sin `node_modules`): todo lo validado es `node --check`,
`check-tdz` y los tests con modelos simulados. Falta ver contra las plataformas reales: (a) que `totalBets` de la JUGAYGANA vieja
respete el rango de fechas pedido y cuánto tarda con la base real de jugadores (si la pasada no alcanza, subir `SORTEO_OLD_BUDGET_MS` o
bajar la frecuencia); (b) el techo diario de puntos en la vieja depende de leer a cada jugador al menos una vez por día (si pasa más de
un día sin leerlo, lo apostado de esos días cae junto en un solo día y el techo lo recorta); (c) la sección del panel usa estilos
propios (`.srt-adm`), mirar que se vea bien. Antes de prender en producción: probar en Render con un sorteo corto.

### 224b. 🛠️ Correcciones de la auditoría del #224 (carga manual) — admin-sw v91
La auditoría independiente del #224 pasó; estos son sus hallazgos, todos en `/api/admin/deposit` (la carga manual):
1. **Bono AMBIGUO ya no dice "Reintentá" (medio).** Si el crédito del bono general vuelve `ambiguous` (pudo haber entrado), la
   respuesta seguía diciendo "el bonus FALLÓ… Reintentá" y el toast "Reintentá el bonus desde el botón Bonus": el cajero podía pagarlo
   dos veces. Ahora la respuesta trae `bonusAmbiguous` con mensaje propio ("quedó SIN CONFIRMAR… NO lo repitas: verificá el saldo en la
   plataforma") y el panel muestra eso. Lo mismo para el bono que tipea el cajero y el bono app de 1ª carga (bug previo: ni siquiera
   llamaban a `_alertMoneyAmbiguous`): ahora lo llaman, el cupón de 1ª carga NO se devuelve si quedó ambiguo, y la nota interna
   "⚠️ BONUS NO APLICADO… Reintentá" ya no sale. El lote automático ambiguo (que ya alertaba) también se informa al panel.
   La respuesta trae además `bonusAmount` / `bonusKind` (el bono que corrió de verdad: general / app / lote / cajero) y el toast muestra
   ESE monto (antes mostraba el tipeado: "+0" o "BONUS $0 NO se aplicó" cuando iba el general).
2. **"Va el mayor" contra lo que realmente se aplicaría (bajo).** `others` era `máx(app, cajero, lote)`, pero el bono app de 1ª carga
   PISA al del cajero: el general podía perder contra un bono del cajero que después igual reemplazaba un bono app más chico. Ahora
   `_generalBonusOthersManual(app, cajero, lote)` = `app > 0 ? app : (cajero > 0 ? cajero : lote)` (verificado contra el override real:
   `bonus = String(expected)` en el bloque `_appFirst`; el lote solo corre con `!bonusRequested`).
3. **Multicuenta por el titular de la transferencia elegida (bajo).** Con movimiento elegido en el modal (`_bankClaimed`) también se mira
   `_findBankMultiAccount(_bankClaimed, user.id)`: una cuenta NUEVA fondeada por un titular que ya fondeó otra no tiene movimientos
   propios y el chequeo por usuario no la veía. Solo frena el GENERAL (con nota interna 🚨); el bono app / lote de la carga manual siguen
   con el chequeo por usuario de siempre (no dependían de este).
4. **Transaction de bono duplicada con el lote automático (bug previo).** Una carga manual con bono de lote automático dejaba DOS
   Transactions `bonus` (la de `source:'notif_batch_auto'` y la genérica): la genérica ahora lleva `&& !_loteClaim`.

Sin tocar: el aviso "instalá la app". El tope de 30% NO va en el general (owner 2026-12-04: el % lo elige él).
**Validación:** `node --check` (server.js, admin.js, admin-sw.js), `scripts/check-tdz.js`, sin funciones duplicadas,
`scripts/test-general-bonus.js` (84, +19: regla de `others`, chequeo por titular, ambiguo sin "reintentá", toast, sin Transaction
duplicada) y los demás `scripts/test-*.js` OK. **NO probado** contra las plataformas ni en un navegador.

### 224. 🎉 Bono general de carga: un % en TODAS las cargas hasta una fecha, va el mayor — admin-sw v90
**Réplica de #267 / #268 / #270 / #270b de BUFFALOGIROX** (commits `1da17af`, `08a41f0`, `aa84238`, `acfd5f3`, `de6ec7f`), adaptada a
este repo. Allá el owner pidió: "dar un 20% en todas las cargas hasta el 30 sin que se tenga que cargar manual; si tiene varios bonos, el
mayor; tope de plata por carga y un % para el resto; rollover configurable" + "sin bono si ya tiene cierto saldo".

**Qué se hizo**
- `Config['generalDepositBonus'] = { enabled, pct, capArs, excessPct, untilDate, rolloverX, maxBalanceArs }` (`getGeneralDepositBonusConfig`).
  Default APAGADO; para activarlo la fecha de fin es obligatoria (vale hasta las 23:59:59 ART de ese día, máximo ~3 meses) y se apaga sola.
  Monto: `pct`% hasta `capArs` (0 = sin tope) + `excessPct`% del resto (`_generalBonusAmount`, redondeo para abajo).
- Tarjeta **"🎉 Bono general de carga"** en COMANDOS (debajo de "Bonos automáticos hgcash"); `GET/POST /api/admin/general-deposit-bonus`
  (POST solo admin general). Mensaje al cliente: línea extra editable `/sys_deposit_general_bonus` (vacía = no se agrega).
- **Dónde se engancha (acá el bono es una operación APARTE de la carga, no viaja dentro del depósito como en BUFFALOGIROX):**
  - `_generalBonusDecide(user, monto, { others })` se llama **ANTES de acreditar** la carga (el tope de saldo mira el saldo previo) y no
    escribe nada. `others` = el bono que esa carga daría sin el general. **Va el MAYOR**; empate ⇒ queda lo de siempre.
  - **Carga automática / asignada desde la bandeja (`hgcashAutoCarga`):** compite contra el bono app (`_peekAppBonusAmount`: cupón 100% de
    1ª carga o el 20%, mismas condiciones que `_hgcashApplyAppBonus` pero sin consumir) y, sin bono app, contra el % de lote / ruleta
    (`_peekLoteBonusAmount`, sin reservar). Si gana el general: NO se llama a `_hgcashApplyAppBonus` (el cupón 100% no se consume) ni al lote.
  - **Carga manual (`/api/admin/deposit`):** compite contra el bono app de 1ª carga, el bono que tipeó el cajero y (sin ninguno de esos) el
    lote. Un bono MAYOR del cajero no se pisa. Si gana el general reemplaza al del cajero (que era menor) y NO marca usada la promo
    vigente, ni el premio del fueguito, ni el cupón 100%. Aplica a toda carga manual, también "sin transferencia".
  - Multicuenta por banco (#152: `_findBankMultiAccount` en la automática, `_bankMultiAccountForUser` en la manual) ⇒ sin general.
- **Plata:** `_creditGeneralBonus` → `plat.creditUserBalance(..., { reference, rolloverFlow:'bonoAuto', rolloverX?, description:'BONO general
  de carga — …' })`. Reference estable: `vip-hggen-<coelsa|movimiento>` (banco) / `vip-genbono-<id de la carga>` (manual). Sin reintentos:
  `ambiguous` (o una excepción) ⇒ `_alertMoneyAmbiguous`; fallo común (incluido `code:'migrating'`) ⇒ nota "aplicalo a mano" y los otros
  bonos del cliente NO se tocan (no se cambia de bono a ciegas). Transaction `type:'bonus'`, `metadata.source:'general_deposit_bonus'`, con
  el monto PEDIDO y `_giftMetaFields` (#222: nunca `mergedTotal`).
- **Rollover — decisión:** NO se sumó un flujo nuevo a `GIFT_ROLLOVER_FLOWS`: usa **`bonoAuto`** ("Bonos automáticos de la carga") cuando el
  rollover del general queda vacío; con un valor propio (0/2/3/5/10, las opciones del panel de rollover) viaja como `opts.rolloverX` y se
  ajusta al permitido por jugaygana.io (el más cercano hacia arriba, `bonusRollover.resolveGlobalRollover`), así que el guardado no
  necesita consultar la plataforma (allá sí). Solo jugaygana.io: la JUGAYGANA vieja no tiene rollover.
- **Saldo máximo (#268):** `maxBalanceArs` > 0 ⇒ si el saldo TOTAL previo es ≥ ese monto, esa carga va sin general (nota interna). Lectura
  con tope de 3 s (`GENERAL_BONUS_BALANCE_TIMEOUT_MS`); si no responde, no informa saldo o la cuenta se está MUDANDO (`migrating:true`, nunca
  se toma como $0) ⇒ la carga va CON el bono y nota "SIN revisar el saldo" (decisión del owner allá). Solo se lee si el general iba a ganar.
- **Límites de bono de jugaygana.io (#270):** para un usuario `partner`, con `bonus.fixed_min/fixed_max` legibles: debajo del mínimo ⇒ sin
  general (nota solo si iba a ganar); arriba del máximo ⇒ se recorta al máximo (nota solo si se dio). Acá un bono fuera de rango no
  rechazaría la carga (es otra operación) pero `creditGift` lo mandaría por otra vía (depósito o sin rollover).
- **Decisiones del owner en BUFFALOGIROX, quedan como están:** el general se aplica a toda carga manual, también "sin transferencia"; un
  general con rollover sobre un bono activo: acá rige el modo de #222 (por defecto UNIFICA con el bono anterior).

**⚠️ PARA QUE DECIDA EL OWNER — conflicto con el tope de 30%:** la regla del owner del 2026-07-08 capea a 30% los bonos AUTOMÁTICOS
(`_getActivePromoBonus`, excepción 2026-08-15 = bono app de hgcash). El general es automático pero, como el owner pidió un % configurable,
se dejó como en BUFFALOGIROX: **1–200%, sin el tope de 30%** (la tarjeta lo avisa). Si el owner quiere el tope, es una línea en
`getGeneralDepositBonusConfig` + la validación del POST.

**Diferencias con BUFFALOGIROX:** no hay `_pendingBonusFor` / `_settlePendingBonuses` ni "🚫 sin bonos automáticos" (#243); el bono es una
operación separada (no hay riesgo de que un bono fuera de rango tumbe la carga); el cupón 100% de instalar NO se pierde si gana el general
(acá no está atado a "la primera carga": sigue pendiente). El caso `duplicate` del #270/#270b no aplica igual: el candado `HgcashCharge`
frena una transferencia repetida antes de cargar, y la reference del bono deduplica en jugaygana.io.

**Riesgos / sin hacer:** dos transferencias simultáneas del mismo cliente leen el mismo saldo previo (las dos llevan general); en la
JUGAYGANA vieja la reference no deduplica (igual que el resto de los bonos); la PWA no anuncia el bono general (el cliente lo ve en el
mensaje de la carga); la carga manual suma hasta ~3 s + lecturas de DB cuando el general está activo.

**Validación:** `node --check`, `scripts/check-tdz.js`, sin funciones duplicadas, `scripts/test-general-bonus.js` (nuevo, 65: fecha, monto,
config, "va el mayor", límites, rollover, saldo con timeout / mudanza simulados, candados de las dos cargas) y los demás `scripts/test-*.js`.
**NO probado** contra JUGAYGANA, jugaygana.io, hgcash/Finpro ni el panel en un navegador. **Pendiente (regla del owner):** auditoría
independiente antes de desplegar.

## Sesión 2026-11-25

### 223. 💸 ¿De qué CUENTA salen los retiros? — en uso / fija / la de más saldo, saldos a la vista y "🏦 Elegir cuenta" en cada retiro — admin-sw v88

**Reporte del owner (2026-11-25):** se puso una cuenta de hgcash EN USO para que pague y el retiro salió de OTRA cuenta
(el comprobante mostraba un titular distinto al de la nota interna). Pidió: elegir de qué cuenta paga, o que pague sola la
que más plata tenga, poder elegir otra si una falla, y ver el saldo de cada cuenta.

**Causa (leída en el código, NO confirmada con logs ni contra hgcash):** un token de hgcash puede ver VARIAS cuentas
(`GET /accounts`). Al cargar un perfil se guardaba como suya "la primera en pesos" (`_hgValidateCreds` → `apiAccountId`), y al
pagar, `resolveHgcashAccountId` buscaba por CBU y, si no coincidía, por ese id guardado → varios perfiles con el mismo
usuario de hgcash terminaban debitando de la misma cuenta. La nota interna decía el nombre del PERFIL, no la cuenta real.

**Qué se hizo**
- `_hgPickApiAccount(perfil, lista)`: la cuenta de un perfil es, en orden: la **fijada a mano** (`payAccountId`, nuevo) → la de
  su **CBU** → la de su **titular** (nombre normalizado, una sola coincidencia) → el id guardado → recién ahí adivina
  (`how:'guess'`). Una cuenta adivinada ya NO se guarda como propia del perfil. Al cargar un token que ve varias cuentas
  tampoco se toma "la primera".
- **`Config['payoutSource'] = { mode, fixed }`** (`getPayoutSource`): `active` (default, lo de siempre: la cuenta EN USO del
  banco de retiros) · `fixed` (siempre esa cuenta, `hgcash:a2` / `finpro:f1`) · `richest` (la que más saldo tenga en el
  momento, entre las cuentas de los DOS bancos que pueden pagar).
- `_payoutPickSource(body, monto)` decide de dónde sale cada pago: `body.source` (elegida a mano para ESE retiro) > `body.provider`
  (#213, panel viejo) > el modo. `/api/admin/payouts/:id/pay` deja el resultado en `req._paySrc`; el camino de hgcash y
  `_payPayoutViaFinpro` pagan con ESA cuenta (perfil + token/credenciales), y el candado #219, `hgAccountKey` / `fpAccountKey`
  y el recibo siguen igual porque ya trabajaban por cuenta.
- Saldos: `_paySlotInfo` (hgcash `netBalance`/`balance` de `GET /accounts`; Finpro `accounts/balance`), caché 20 s.
- Panel (🏛️ Bancos — Configuración → 🏦 Bancos automáticos): bloque **"💸 ¿De qué CUENTA salen los retiros?"** con los tres
  modos, la lista de cuentas con su saldo y la cuenta REAL que debita cada perfil; si el token ve varias, un selector para
  fijarla. En el cartel del retiro, **"🏦 Elegir cuenta"** abre la lista con saldos (reemplaza "Pagar con otro banco" cuando hay
  más de una cuenta). La nota interna agrega `— debitó de "X"` cuando la cuenta real no se llama como el perfil.
- Endpoints: `GET/POST /api/admin/payout-sources` (ver: quien paga retiros; guardar: admin general) y
  `POST /api/admin/hgcash/accounts/:key/pay-account`.

**Comportamiento que NO cambia:** con el modo por defecto todo sale como antes, salvo que ahora la cuenta de hgcash se
identifica por titular antes que por el id guardado. "La de más saldo": si ninguna cuenta alcanza, el pago se frena ANTES de
descontar fichas; si no se puede leer ningún saldo, usa la cuenta en uso (no frena los pagos).

**#223b — error propio corregido el mismo día (commit `f6caf49`):** el #223 declaraba una segunda `function _normName` (sin
espacios) que, por hoisting, PISABA a la existente (con espacios) que usan `_nameMatch` y `_bankFromKey` (identidad bancaria /
anti-multicuenta #152). Mientras estuvo desplegado, los `BankMovement.fromKey` nuevos se guardaron sin espacios y no coincidían
con los anteriores. Lo encontró el subagente que replicaba en otro repo. Arreglo: la nueva se llama `_hgNameKey`; al arrancar se
recalcula el `fromKey` de los movimientos de esos días; `test-payout-source.js` falla si `_normName` vuelve a estar duplicada.
**Lección:** `node --check` y los tests no avisan de una `function` duplicada → antes de cerrar un cambio en `server.js`, buscar
declaraciones repetidas; y antes de replicar a otros repos, auditoría independiente del cambio. También (`79c397d`): si la
cuenta elegida para pagar dejó de existir, el pago se frena en vez de caer en silencio a la cuenta en uso.

**#223c — correcciones de la AUDITORÍA independiente del #223 (2026-11-25, admin-sw v89):**
- *Titulares:* igualdad exacta primero ("S.A." = "SA"); "contiene" solo por PALABRAS ENTERAS y nunca por la etiqueta del perfil
  (antes "JUANA" matcheaba "JUAN ALVAREZ", y un titular exacto perdía si otra cuenta lo contenía).
- *Alta de perfil:* la lista validada conserva el CBU, así un token que ve varias cuentas se identifica por CBU al cargarlo
  (`_hgIdForNewToken`); la ruta vieja `/api/admin/hgcash/credentials` tampoco toma ya "la primera".
- *Pago doble (lo más importante):* (1) un pago con perfil fijado ya NO usa "la cuenta del último movimiento" como respaldo si
  hgcash no responde (podía ser otra cuenta; el `externalID` no deduplica entre cuentas) → sin cuenta cierta, no sale;
  (2) el envío anota la cuenta REAL (`PendingPayout.lastSendAccountId`) y `_payoutResendGuard` solo considera "misma ruta" si
  también coincide esa cuenta → mismo perfil con otra cuenta real = espera de 2 min + confirmación; (3) en modo "la de más
  saldo", un REINTENTO con envío anterior no rechazado vuelve por la MISMA cuenta (`why:'retry-same'`); cambiar de cuenta en un
  reintento solo lo hace una persona con "🏦 Elegir cuenta"; (4) una cuenta de hgcash sin secreto de webhook (no avisa sus
  salidas) no entra en la elección automática y el panel lo marca.
- *Otros:* alcanza con que la cuenta ELEGIDA tenga token (antes exigía el de la cuenta en uso); la respuesta del pago dice
  `paidFrom` y el aviso muestra "SALIÓ POR …"; el selector de cuenta a fijar muestra moneda y estado.
- **Queda SIN hacer (anotado por la auditoría):** no hay alarma de "posible pago doble" entre dos cuentas del MISMO banco (solo
  entre bancos); un retiro fallado ANTES de este deploy no tiene `lastSendAccountId` (mirarlo en el banco antes de reintentar);
  los perfiles con id guardado de antes que no matcheen por CBU/titular siguen con ese id → revisarlos una vez en el panel.
- Tests: `test-payout-source.js` 45 casos (incluye "ninguna función declarada dos veces"), `test-payout-guard.js` 14.

**Validación:** `node --check`, `check-tdz`, los 8 `scripts/test-*.js` (nuevo: `test-payout-source.js`, 29 casos).
**NO probado:** contra hgcash ni Finpro reales, ni el panel en un navegador. No se conoce la forma exacta de `GET /accounts`
cuando el token ve varias cuentas (se asume que trae `name`): lo primero a mirar tras el deploy es el bloque nuevo del panel,
que muestra qué cuenta real debita cada perfil. Las bajadas (sweeps) siguen saliendo de la cuenta en uso.

### 222. 🔗 Regalo con rollover a un jugador de jugaygana.io que ya tiene un bono activo → se UNIFICA (ya no figura como "Carga") + descripción detallada de todo lo que se acredita — admin-sw v87
**Réplica de #236–#239 de CARGASGIROXactivo**, adaptada a las dos plataformas. **Solo toca a los usuarios `partner` (jugaygana.io)**: para un
usuario de la JUGAYGANA vieja no cambia ni un monto, ni un texto, ni un camino (la vieja no recibe `opts.description` ni tiene rollover).
- **El problema (confirmado con logs de producción del gemelo, no de acá):** un regalo CON rollover sale por `POST /players/{u}/bonus` con
  multiplier > 0. Si el jugador ya tiene un bono activo, la plataforma "pisa" el anterior (le debita lo que le quedaba); para no
  perjudicarlo, `giroxService.creditGift` lo mandaba como DEPÓSITO con rollover → en el panel de la plataforma figura como "Carga" y
  descuadra el cierre. Acá pasa cuando el flujo tiene rollover > 0 (#205: `bonoAuto`/`bonoManual` siguen al global x3 por defecto; reembolsos,
  fueguito y ruleta solo si el owner les prendió rollover en COMANDOS; lotes con `rolloverX`).
- **Unificar (default):** bono bloqueado > $50 y nada "a reclamar" ⇒ UN bono nuevo por `bonus_locked + regalo` con el rollover del regalo y
  la MISMA reference; la plataforma cancela el resto del viejo. El resultado trae `mergedOld`, `mergedTotal`, `giftAmount`. No se unifica
  (va por depósito con rollover, marcado): bono cumplido sin reclamar, total sobre el máximo de bono, rechazo de la plataforma, monto fuera
  de rango, no poder leer al jugador. Un error transitorio se devuelve tal cual (sigue siendo `ambiguous` para el caller).
- **Control de plata:** con el saldo que devuelve `/bonus`, si subió bastante más que el regalo (no se debitó el bono viejo) →
  `girox.setGiftMergeAnomalyHook`: el modo vuelve solo a `'deposit'`, log `[gift-merge]`, Telegram, y el panel muestra el aviso.
- **Modo:** `Config['bonusRolloverGlobal'].fallback` = `'merge'` (default) | `'deposit'` (lo de antes) | `'bonus0'` (bono sin rollover).
  Radios en **COMANDOS → 🔒 Rollover de regalos y bonos** (solo admin general; se guarda con el mismo botón, `POST /api/admin/gift-rollover`).
  `POST /api/admin/platform/rollover` (panel Mudanza) ya no pisa ese campo.
- **Transacciones:** `_giftMeta(result)` / `_giftMetaFields(result)` guardan `metadata.creditedAs:'deposit'` (+ `giftFallback`) o
  `metadata.mergedBonus` en reembolsos, fueguito, botón Bonificación, bono de la carga, bono app, bono de lote y regalo de lote. Tarjetas
  nuevas (solo si hay casos): "Regalos que jugaygana.io muestra como Carga" (`summary.giftsAsDeposit`, restar de las cargas de la
  plataforma al cerrar) y "Bonos anteriores unificados" (`summary.mergedBonus`). El monto del regalo es SIEMPRE el pedido.
- **Mensaje al cliente:** `_rollNote` avisa cuando se unificó ("ahora tenés un solo bono de $X con rollover xN").
- **Descripciones hacia jugaygana.io** (no cambia la Transaction local ni lo que lee el cliente): empiezan con el TIPO —
  `REEMBOLSO diario del … / semanal / mensual`, `REGALO — Fueguito…`, `REGALO — Premio de la ruleta diaria…`, `REGALO — Fichas de regalo
  del lote…`, `BONO manual…`, `BONO de la carga…`, `BONO automático de la carga…`, `COMISIÓN de referidos…`, `DEVOLUCIÓN de retiro
  rechazado…`. Si igual sale por depósito se antepone `BONO (contar como BONO, NO como carga): … — sale como depósito por una limitación
  de la API de 1girox`.
- **Diferencias con el origen:** (1) acá el rollover es por tipo de regalo, así que el bono unificado queda ENTERO con el rollover del
  regalo nuevo aunque el anterior tuviera otro (más alto o más bajo); (2) un `duplicate` (reintento de una reference ya acreditada) no
  informa unificación; (3) el control vive en la card de #205, no en una de "Rollover GLOBAL"; (4) la ruleta diaria no crea Transaction
  en este repo → un premio de ruleta unificado o por depósito NO aparece en las tarjetas (queda solo en el log `[girox]`); (5) la
  devolución de retiro y la comisión de referidos no llevan marca (igual que en el origen); (6) no existen acá reembolso en vivo,
  rakeback, nivel VIP ni código de bienvenida.
- **NO probado contra jugaygana.io real** (no hay node_modules ni credenciales): (a) que lo debitado al unificar sea exactamente
  `bonus_locked`, (b) que la cancelación le devuelva esa plata al saldo del agente/cajero (si no, cada unificación cuesta el resto del bono
  viejo), (c) cómo se ve en el panel de la plataforma y cuántos caracteres de la descripción muestra, (d) el panel admin en un navegador.
  Entre leer el bono y otorgar el nuevo hay una ventana de milisegundos: si el jugador apuesta justo ahí la diferencia queda a favor o en
  contra de él. **Mirar el primer caso real** (log `[girox] unificación de X: saldo A → B`).
- Visto y NO tocado: `getGlobalBonusRollover` lee `pc.bonus.multipliers` pero `girox.getPlatformConfig()` devuelve `{ success, config }` →
  la lista de multiplicadores permitidos nunca llega y el "ajuste al permitido más cercano" no corre (un x no permitido termina en depósito
  con rollover). Las rutas de la ruleta leen `credit.transactionId` (no `credit.data.transfer_id`) → `creditTxId` queda vacío.
- Validado: `node --check` (server.js, giroxService, referralPayoutService, admin.js, admin-sw.js), `check-tdz`, test nuevo
  `scripts/test-gift-fallback.js` (17, Partner API simulada + estáticos) y los 6 tests que ya había (todos pasaban antes y siguen pasando).

## Sesión 2026-11-22

### 221. 🛑 Retiro "VERIFICANDO" cuando el banco no responde + el cartel del chat muestra EN PROCESO / FALLADO — admin-sw v86
Pedido del owner: "a veces un pago da error y en realidad sí salió; ¿cómo evitar que viendo ese error lo paguen de nuevo?".
- **Hallazgo:** el cartel del retiro en el chat solo pedía `pending_review`. Apenas un pago fallaba (o quedaba en proceso) el cartel
  DESAPARECÍA: el operador se quedaba con un toast de error y sin botón → el único camino era pagarlo a mano en el banco, sin poder ni
  marcarlo. Y "rechazado" y "no se sabe si salió" se veían igual ("No se pudo iniciar el pago").
- **Qué se hizo (hgcash; Finpro ya consultaba su lote y queda `paying`):**
  - Envío sin respuesta clara (red / 5xx / 408 / 429) → `failed` + `hgSendUnknown` + **`verifyUntil` = ahora + 3 min** (`PAYOUT_VERIFY_MS`),
    y se anota `paidVia:'hgcash'` + `hgAccountKey`. Respuesta 409 `{verifying, wait}` con cartel fijo. Un 4xx claro sigue siendo 400, ahora
    con el texto "El banco RECHAZÓ el pago (no salió)".
  - Mientras dura la ventana (`_payoutVerifyBlock`): `/pay` (los dos bancos), `/pay-other-bank`, `/cancel` y `/dismiss` devuelven 409.
  - Si el banco avisa: webhook de estado con nuestro id (PENDING/PROCESSING → `paying`; DONE → pagado + aviso + comprobante) o la SALIDA
    con nuestro `externalID` en el webhook de movimientos (→ DONE). Nota interna "✅ el pago que había dado ERROR SÍ SALIÓ". Un ERROR claro
    libera la ventana ("confirmó que NO salió"). A los 3 min sin aviso: nota "⏱️ el banco no informó ninguna salida, ya se puede reintentar".
  - Panel: el cartel pide `status=chat` (pendiente + en proceso/fallado con envío en las últimas 24 h) y tiene 4 caras: RETIRO PENDIENTE,
    🛑 VERIFICANDO (sin botones, cuenta regresiva), ⏳ PAGO EN PROCESO (sin botones de pago, "🔄 Consultar estado"), PAGO FALLADO (rojo, dice
    si fue rechazo claro o sin respuesta; botones de siempre). Se refresca solo (evento `payout_update` + cada 15 s). Los errores de pago
    ahora son `alert` (un toast se perdía).
- **Límite honesto:** hgcash no tiene (que sepamos) consulta por nuestro id sin el id del pedido: en la ventana solo se ESPERA su aviso. Pasados
  los 3 min "no informó ninguna salida" no es prueba de que no salió; por eso reintentar por otra cuenta/banco sigue pidiendo confirmación (#219).
- **Validado:** `node --check` (server, modelo, admin.js, admin-sw), `check-tdz`, `test-payout-guard` (12), rotation, finpro ×2, platform.
  **NO probado** en navegador ni contra el banco: mirar el cartel en el primer pago real tras el deploy.

### 220. 🧾 Comprobante de los pagos por Finpro + 🛑 alerta de pagos salientes hechos por FUERA de la app
Sigue al #219. Los logs de AWS y los chats mostraron que los 3 pagos dobles del 20/11 NO salieron dos veces por la app: el segundo fue una
transferencia cargada directo en hgcash. En el chat de cliente C el comprobante de ese segundo pago (15:23) lo subió a mano operador 2
a las 15:25. Hipótesis del motivo (sin confirmar): cuando paga Finpro el cliente recibía solo texto, sin comprobante, y con hgcash el
comprobante tardó 100–130 s → el operador no ve comprobante y paga a mano. El owner pidió: "que no haya dudas de si un pago salió o no".
- **Comprobante Finpro** (`maybeSendFinproReceipt`, server.js): al confirmarse un pago por Finpro (rama DONE de `handlePayoutStatusWebhook`)
  el cliente recibe un comprobante en TEXTO: monto, fecha, titular de la cuenta que pagó, destino, CBU y **código COELSA**. Finpro no da PDF.
  Editable en COMANDOS: `/sys_payout_receipt_finpro` (vacío = no se envía). Idempotente por `receiptSentAt` (mismo campo que hgcash).
- **Alerta de saliente externo** (`_alertUnknownOutbound`): cuando el banco (hgcash o Finpro) informa una salida `outKind:'unknown'` (no es
  de un retiro ni de una bajada) → Telegram SIEMPRE; si coincide en monto + CBU con un retiro de las últimas 48 h, además nota interna roja
  en el chat: "🛑 POSIBLE PAGO DOBLE" (el retiro está pagado / pagándose por la app) o "⚠️ RETIRO PAGADO POR FUERA DE LA APP" (pendiente o
  fallado: no pagarlo de nuevo). Espera 20 s (y reintenta a 60 s / 120 s) antes de decidir, porque el vínculo con un pago nuestro puede
  llegar después (`hgTxId`, coelsa). Una alerta por movimiento (`raw._extAlertAt`). Log: `[bank-out-externo]`.
- **Candado** (`_payoutResendGuard`, paso 1b): si desde que se pidió el retiro ya salió por fuera de la app el mismo monto al mismo CBU, el
  botón de pagar pide confirmación ANTES del primer envío (antes solo miraba reintentos).
- **Límite:** la app avisa, no impide. Impedir un pago hecho en el panel del banco depende de quién tiene acceso para transferir ahí.
- **Validado:** `node --check`, `check-tdz`, `test-payout-guard` (11), `test-bank-rotation`, `test-finpro-accounts`, `test-finpro-webhook`.
  **NO probado** contra los bancos ni Telegram real; la alerta y el comprobante Finpro no tienen test en frío.
- **Pendiente:** ver en el historial de hgcash quién creó los ids del #219; confirmar con un pago real que el comprobante Finpro llega y que
  la alerta no salta con pagos propios (si saltara: el movimiento de hgcash no trae nuestro `externalID` y tarda en resolverse el `hgTxId`).

### 219. 🛑 Candado anti PAGO DOBLE entre cuentas/bancos + la IA lee el código COELSA + Finpro ya no deja comprobantes sin cargar + sacar una cuenta de la rotación — admin-sw v85
Reportes de los encargados (capturas de Telegram del 20 al 22/11). Cuatro temas.

**1) Tres retiros pagados DOS veces el 20/11 ($999.000 + $700.083 + $700.000 = $2,4M).** Uno salió por Finpro y a los ~35 s por
hgcash; los otros dos por una cuenta hgcash y a los ~50–60 s por otra cuenta hgcash. El saldo del cliente bajó una sola vez.
- ✅ **Causa vista en los logs de AWS (2 instancias de EB, bundle del 22/11): el segundo pago NO salió por la app.** Cada retiro pasó UNA
  sola vez por `POST /api/admin/payouts/:id/pay` (status 200, sin error ni reintento): cliente A 10:43:52 UTC por hgcash (operador 1),
  cliente B 16:48:08 UTC por hgcash (operador 1), cliente C 18:22:44 UTC por Finpro (operador 2). El segundo pago llegó como webhook de
  un saliente de hgcash **sin `externalID`** que no es de ningún retiro ni bajada (`[hgcash-pay] webhook de pago sin payout local: ext=null`):
  ids hgcash `bfae7951-e8f9-492c-be84-dc51433d5651`, `ba37b576-aca3-4e4d-8849-28dd60f4c2c6`, `4d7fb17d-9756-4090-8e04-002cb331dafb`.
  La app SIEMPRE manda `externalID` (payout.id o `sweep-…`) → esos pagos se crearon por fuera: panel/app de hgcash u otro sistema con el
  token. Quién, los logs no lo dicen (hay ~30 salientes así en 8 días, o sea que las cuentas se operan a mano seguido). Dato de contexto:
  el aviso "pagado" + comprobante de hgcash tardó 100–130 s en esos dos retiros, y el pago externo salió a los 50–60 s.
  Otros dos salientes externos a <1 min de un pago de la app, a revisar en hgcash (sin monto en el log): `23cff267…` (20/11 00:16 ART, tras
  cliente D $10.000 por Finpro) y `a38fc291…` (20/11 23:52 ART, tras cliente E $100.000 por Finpro).
- **Consecuencia:** `_payoutResendGuard` tapa un agujero real del código (reintento por otra cuenta/banco) pero NO habría frenado estos
  tres: un pago hecho por fuera de la app no pasa por ningún candado nuestro. Hecho en #220: alerta inmediata
  por Telegram cuando entra un saliente `outKind:'unknown'`, marcada como POSIBLE PAGO DOBLE si coincide monto + CBU con un retiro reciente.
- **Qué se hizo (vale sea cual sea el disparador):** `_payoutResendGuard` (server.js, antes de `_payPayoutViaFinpro`), llamado por los DOS
  caminos antes de reclamar el retiro:
  1. Si ya hay una **salida del banco con el id de ese retiro** (`BankMovement` Outbound) → no se paga otra vez, ni confirmando.
  2. Si después del envío anterior **salió el mismo monto al mismo CBU/CVU** sin estar ligado a otro retiro → pide confirmación.
  3. Reintento por **otra cuenta u otro banco**: espera **2 minutos** desde el envío anterior (`PAYOUT_RESEND_COOLDOWN_MS`, para que llegue
     el aviso de salida del banco) y, si aquel no fue un rechazo claro, pide confirmación. Por la MISMA cuenta no espera.
  Cada envío se anota ANTES de mandarlo (`PendingPayout.lastSendAt/Bank/Account/Result` + `sendLog`, últimos 20) → la próxima vez se puede
  reconstruir qué pasó sin logs. Un ERROR informado por el banco deja `lastSendResult:'rejected'`.
- **hgcash:** la cuenta que paga queda FIJA para todo el pedido (perfil + token + `accountId`): `createCashOut({ token })`,
  `resolveHgcashAccountId({ acct })`. Si un token ve varias cuentas, se usa la del CBU (o id) de ESE perfil, no "la primera de la lista".
- **Operador:** nota interna "💸 Retiro ENVIADO por <banco · cuenta>" al mandarlo (antes Finpro "no avisaba"); el cartel de confirmación dice
  **SALE POR: <banco · cuenta>** (el botón no nombra el banco desde #214); la nota de fallo aclara si el pago PUDO haber salido.
- **Costo operativo:** si un pago falla y se quiere reintentar por otra cuenta/banco, hay que esperar hasta 2 minutos.
- Test nuevo: `node scripts/test-payout-guard.js` (10, incluye los dos escenarios del incidente).

**2) Finpro "no detecta el COELSA" y "carga muy pocos".** Dos causas reales:
- La IA solo extraía `numero_operacion`. Un comprobante de Mercado Pago trae "N.º de operación" (12 dígitos) Y "Código de identificación"
  (el COELSA, 22 letras+números): se quedaba con el primero y a Finpro se le preguntaba por MONTO → "hay 3 transferencias compatibles".
  Ahora la IA devuelve además `codigo_coelsa` (`Comprobante.coelsaCode`, validado: 22 alfanuméricos con letras y números). Lo usan
  `_finproVerifyInputFor` (consulta por código = respuesta exacta) y `_comprobanteMatchesMovement` (regla 1b). Si por código no aparece
  (mal leído), se prueba también por monto.
- **El bug de fondo:** una búsqueda por monto ambigua dejaba el comprobante en `needs_review`, y el aviso del banco que llegaba segundos
  después ya no lo podía matchear → no cargaba sola. Ahora una búsqueda por MONTO inconclusa no saca al comprobante del matcheo (la nota
  interna lo dice: "todavía no se cargó; si llega el aviso del banco se carga sola").

**3) "Carga automático comprobantes sin datos".** No es un error de plata: la carga automática sale del MOVIMIENTO real del banco (monto +
titular de origen, o código), no de la foto. Lo confuso era el texto "✅ Comprobante verificado — no es duplicado": ahora dice
"Comprobante NO repetido… que la plata ENTRÓ lo confirma el aviso CARGA AUTOMÁTICA o el banco", y si no tiene ni N° ni COELSA lo avisa.
(El caso MONI $2.000: la carga de $5.000 de la captura era de OTRO comprobante anterior del mismo cliente.)

**4) Sacar una cuenta de la rotación automática.** Tilde "entra en la rotación" por cuenta (`bankRotation.limits[id].skip`): destildada no
se elige nunca como destino y, si está en uso a mano, el motor no la cambia. Sigue recibiendo cargas. Test: `test-bank-rotation.js` (21).

- **Validado:** `node --check`, `check-tdz`, `test-payout-guard` (10), `test-bank-rotation` (21), `test-finpro-accounts` (43),
  `test-finpro-webhook` (17), `test-platform-migration`. **NO probado** contra los bancos, la IA real ni en navegador.
- **Pendiente:** saber QUIÉN hizo los 3 pagos externos (historial de hgcash: usuario/origen de esos ids); ver si la IA lee bien el COELSA en los comprobantes reales (el aviso
  interno ahora muestra "COELSA …" cuando lo leyó); replicar en los gemelos con bancos múltiples.

## Sesión 2026-11-20

### 218. 🏦 Cambiar la cuenta en uso desde cualquier pantalla (todos los roles menos comunidad) + registro de quién la cambió — admin-sw v84
- **Pedido del owner (2026-11-20):** que TODOS los roles del panel puedan cambiar la cuenta en uso, salvo `comunidad`, y que quede
  registro de quién, con qué rol y a qué hora se hizo cada cambio manual.
- **Botón fijo "🏦 <cuenta>"** (abajo a la izquierda, `bankQuickChip` en `admin.js`, se dibuja solo): abre un cuadro con el selector de
  todas las cuentas de los dos bancos + "USAR ESTA" + el registro. No depende de ninguna sección, así que lo ven los encargados aunque no
  entren a 🏛️ Bancos — Configuración. Usa `GET/POST /api/admin/bank-in-use`, ahora con `_bankCanSwitch` (cualquier rol del panel menos
  `comunidad` / `publisher_admin`).
- **Registro:** `Config['bankSwitchLog']` (últimos 200: `at, by, role, bank, account, from, via`), escrito por `_bankSwitchLog` desde la
  barra y desde el "USAR ESTA" de las cards de hgcash y de Finpro. Se lee con `GET /api/admin/bank-in-use/log`. La rotación AUTOMÁTICA
  sigue en su propio "Últimos cambios".
- Validado solo con `node --check`, `check-tdz` y los tests de bancos; **no probado en navegador**.

### 217. 💸 Reintentar un pago por hgcash ya no vuelve a descontar las fichas
- `POST /api/admin/payouts/:id/pay` (camino hgcash) descontaba con `if (claimed.deductAtPay === true)` sin mirar `debitConfirmed`: si un
  intento anterior YA había descontado y el banco falló (p. ej. sin saldo), "Pagar nuevamente" o "Pagar con otro banco" → hgcash volvía a
  descontar (o cancelaba el retiro por "saldo insuficiente"). Ahora lleva el mismo guard `debitConfirmed !== true` que el camino Finpro.
  Lo detectó la réplica de bancos a VIPCARGASANTINOagostonuevo; SANTINOGANAMOS ya lo tenía. Aplicarlo en cada réplica.

### 216. 🔁 Rotación en VUELTAS: cuando todas llegan al tope del día, arranca de nuevo desde la primera
- Owner: "si todas llegan a su tope diario, que dé la vuelta y arranque de nuevo… en loop".
- `bankRotation.loop` (default sí, tilde en la card) + `Config['bankRotationLap']` = `{ dayKey AR, n }`. En la vuelta N el tope del día de cada
  cuenta vale N× (`_rotOverLimit`). Si la cuenta en uso llegó a su tope del día y TODAS las candidatas están descartadas por tope del día,
  `_bankRotate` sube la vuelta y vuelve a buscar en el orden de siempre (desde la última, la siguiente es la primera). Se reinicia solo cada
  día. El tope del MES no da vueltas (límite duro). El aviso de Telegram dice "empezó la VUELTA N". Test: `test-bank-rotation.js` (19). SW v83.
- Ojo: la vuelta mide por total acumulado. Una cuenta que se pasó de su tope (p. ej. $2,3M de $2M) recibe en la vuelta 2 hasta completar $4M.

## Sesión 2026-11-19

### 215. 📚 Aprendizaje diario: la IA deja de PREGUNTAR (apagado por defecto) y no repite temas
- **Owner:** "que estas preguntas ya no pregunte más; después de 2 meses pregunta cosas iguales, 10 de 15 son parecidas, y son cosas que
  puede entender con el contexto general".
- **Por qué repetía:** (1) la memoria que va al prompt se cortaba (60 pendientes, 12.000 letras): con 2 meses de historial lo viejo ya no
  llegaba; (2) el filtro de repetidas pedía 50% de palabras en común: dos dudas del mismo tema reformuladas pasaban (hasta en la misma tanda).
- **Ahora:** `auditConfig.learnQuestionsEnabled` (default **false**) → cupo de dudas 0, el prompt lo dice explícito, y las dudas pendientes se
  cierran solas (quedan `rejected` = "no insistir") al correr el análisis o abrir el panel. Tilde nuevo en Config privada → Aprendizaje.
  Si se prende: memoria completa (250 por estado, 40.000 letras), filtro por TEMA para dudas (`_learnSameTopic`: 30% de palabras o 60% de
  inclusión, contra TODAS las dudas históricas) y el prompt obliga a deducir del contexto antes de preguntar y a una sola duda por tema.
- Las propuestas de contexto siguen igual. SW v82. No probado contra la IA real (solo `node --check`).

### 214. 💸 Botones del retiro en el chat sin nombre de banco
- Owner: que no diga "Pagar por Finpro". Quedan: **💸 Pagar $X** (o **🔁 Pagar nuevamente $X** si el intento anterior falló) ·
  **🏦 Pagar con otro banco** (el otro banco con API, #213; solo si está listo) · **✅ Ya lo pagué por fuera** (marca pagado a mano).
  El banco y la cuenta se ven al pasar el mouse y en la confirmación. SW v81.

### 213. 🔁 Rotación con destino ELEGIDO + 💸 pagar un retiro por el OTRO banco desde el chat
- **Rotación:** columna "Al rotar pasa a" por cuenta (`limits[id].next`). Si está elegida, se prueba PRIMERO (aunque sea del otro banco y
  `crossBank` esté apagado: fue elegida a mano); si no está disponible (caída / en su tope / pausada) sigue con el orden de siempre.
- **Retiros:** `POST /api/admin/payouts/:id/pay` acepta `body.provider` ('hgcash'|'finpro') para pagar ESE retiro por el otro banco sin
  cambiar la config general. El banner del chat suma el botón "💸 Pagar por <otro banco>" si ese banco está listo (`otherBank/otherReady`
  en `GET /api/admin/payouts`). Los candados anti doble pago entre bancos (#202: `needsConfirm` / `confirmOtherBank`) aplican igual.
- El botón viejo "🏦 Pagar con otro banco" (que solo MARCA pagado a mano) pasa a llamarse "✅ Ya lo pagué por fuera" para no confundirse.
- Test: `test-bank-rotation.js` (16). SW v80. El pago por el otro banco no está probado contra los bancos reales.

### 212. 🏦 Una cuenta de banco no se guarda sin su CBU/CVU y su alias
- Owner: "que no se pueda cargar la cuenta sin cargar el alias y/o CBU previamente".
- `POST /api/admin/hgcash/accounts` exige CBU de 22 dígitos + alias; `POST /api/admin/finpro/accounts` exige nuestro CVU de 22 + alias (alta y edición).
- Además `_hgApplyActiveToConfigs` ya NO hereda banco/titular/CBU/alias de la cuenta anterior al reescribir `Config['cbu']` (un alias viejo
  mandaba la plata a la otra cuenta). Finpro ya no heredaba. Test: `test-finpro-accounts.js` actualizado (43).

### 211. 🕒 Panel: las últimas fechas que usaban el reloj de la PC → hora Argentina, y horas en 24 hs
- Owner: "que el horario que tome sea horario Argentina, no el de Tails". Quedaban 6 `new Date(x).toLocaleString('es-AR')` sin zona
  (config privada, aprendizaje, auditoría) → `fmtFechaHoraAR`. Además los helpers de hora pasan a `hourCycle:'h23'`: el navegador de Tails
  mostraba "06:59 p. m." y en la tabla de Mudanza eso se leyó como madrugada (#206). SW v79. Regla #188 sigue: nunca `toLocale*` sin `timeZone`.

### 210. 🔁 Rotación: "Entró hoy" de Finpro contaba de menos
- Owner: entraron $7.100 por Finpro y la tabla decía $3.000. `_rotUsage` solo sumaba movimientos con `accountKey` = la cuenta; un movimiento
  de Finpro puede quedar con `accountKey:null` (la cuenta no se pudo resolver al ingresarlo). Ahora también suma los sin cuenta que
  coinciden por CVU destino / id de cuenta, o todos los sin cuenta cuando ese banco tiene UNA sola cuenta; y usa `amountRaw` si `amount` es null.
- ⚠️ Hipótesis, no verificada contra la base (no hay acceso desde acá): si sigue contando de menos, mirar el movimiento faltante en Diagnóstico.

### 209. 🟣 Finpro: fuera los carteles de "URL de desarrollo"
- Owner confirmó con plata real (cargas automáticas Y retiros pagados) que `https://mw-dev.finpro.com.ar` + bankId `creedence` es PRODUCCIÓN
  para su cuenta. Se sacaron el cartel amarillo de la cuenta, el de "Bancos automáticos", el aviso al guardar y el texto del campo URL. SW v78.
  (`finpro.isDevUrl` y el campo `dev` de los payloads quedan, sin uso visible.)

### 208. 🏦 Banco: UNA barra con todas las cuentas (hgcash + Finpro)
- Owner (captura): en 🏦 Banco el selector solo listaba las cuentas hgcash; la de Finpro no aparecía (su barra propia solo se muestra con
  Finpro como banco visible y 2+ cuentas Finpro).
- Nuevo: barra "👁️ El cliente transfiere a…" con todas las cuentas de los dos bancos + USAR ESTA (`GET/POST /api/admin/bank-in-use`,
  admin/depositor/withdrawer). Elegir una = cuenta EN USO de su banco + `bankShown` a ese banco. Los retiros no se tocan (avisa por cuál salen).
  Bloquea si la cuenta no tiene CBU/CVU o credenciales; avisa (no bloquea) si ese banco no recibe cargas automáticas o la cuenta está pausada. SW v77.

### 207. 🔁 Rotación AUTOMÁTICA de cuentas de banco (por caída o por tope) + aviso si transfieren a una cuenta que no está en uso
- **Owner:** "que se puedan rotar cuentas si una falla… topes de movimiento por día/mes para que cambie a otra automáticamente… y si
  uno envió a un CBU que se cayó, que haga la carga automática siempre que sea cliente y dé un aviso interno".
- **Qué hay:** card **🏛️ Bancos — Configuración → 🔁 Rotación automática de cuentas** (solo admin general), TODO apagado por defecto.
  `Config['bankRotation']` = `{ enabled, onFailure, failChecks (2/3/5), onLimit, crossBank, movePayouts, limits:{'hgcash:a1':{day,month}…}, log }`.
- **Motor (`_bankRotationTick`, cada 2 min por instancia, server.js antes de `_banksPayload`):** mira la cuenta EN USO del banco que ve el
  cliente (`getBankShown()`; "manual" = no rota). (1) tope: suma de `BankMovement` Inbound de esa cuenta hoy / este mes (hora AR) ≥ tope;
  (2) caída: N controles seguidos sin respuesta (`_rotProbe`: hgcash `/accounts` con su token + estado de la cuenta; Finpro saldo).
  Elige la siguiente cuenta que recibe cargas, tiene CBU/CVU para mostrar, responde y no llegó a su tope — primero mismo banco, el otro
  solo con `crossBank` (cambia `bankShown`; con `movePayouts` y solo por CAÍDA cambia también `bankProvider`). Usa `_hgActivateAccount` /
  `_fpActivateAccount` (los mismos del botón USAR ESTA). Candado atómico `Config['bankRotationLock']` (5 min) → rota una sola instancia.
  Avisa por Telegram (también cuando NO hay a dónde rotar, máx. cada 30 min) y guarda los últimos 30 cambios.
- **Transferencia a una cuenta que no está en uso:** ya se cargaba sola (las cargas entran por TODAS las cuentas, #194/#202). Nuevo: la nota
  interna del chat agrega "⚠️ transfirió a la cuenta X, que NO es la que está en uso" (`hgcashAutoCarga`).
- **Límites:** el tope se controla cada 2 min → puede pasarse por lo que entre en ese rato. El contador de fallas es por instancia. Una cuenta
  Finpro sin número de cuenta no se puede controlar (cuenta como sana). No vuelve sola a la cuenta anterior al otro día. Con "solo la cuenta
  en uso" en las cargas, lo que llegue a la cuenta anterior queda en la bandeja (no se carga solo).
- **Sin probar contra los bancos reales.** Test: `node scripts/test-bank-rotation.js` (14 casos). Panel: `admin-sw.js` v76.

### 206. 🕒 Tabla de 🚚 Mudanza: la fecha salía en la hora de la PC, no en hora Argentina
- Owner pausó la mudanza y creyó que seguía mudando: la tabla mostraba "05:59" (hora UTC de su Tails = 02:59 AR, de la prueba de "Todos"
  y aparecían filas "nuevas" cada minuto. Causa real: la columna mostraba `updatedAt`, y el barrido que CIERRA las cuentas viejas de los ya
  mudados (3 por minuto, `platform.js` barrido d) #198) toca el registro → la fila sube con hora de recién. No es una mudanza: el contador
  no se movió (196). La pausa SÍ frena (`migrateUser` corta con `cfg.paused`); el cierre de cuentas viejas sigue a propósito.
- Fix: la columna pasa a "Se mudó" (`finishedAt`, hora Argentina, #188) y el detalle dice a qué hora se cerró la cuenta vieja. SW v75.
- ⚠️ Error mío en el camino: primero le dije al owner que la hora era de hace 12 h (era formato 12 h del navegador de Tails, hora de recién).

### 205. 🔒 Rollover por TIPO de regalo, editable desde COMANDOS (jugaygana.io)
- **Owner:** "que fueguitos, reembolsos, ruleta y todo lo que se regala se pueda dar con o sin rollover, todo en off pero modificable
  desde Comandos; y que todos los bonos vayan con rollover".
- **Antes:** un solo rollover global (def. x3) le caía a TODO regalo de un usuario mudado (reembolsos, ruleta y fueguito incluidos).
- **Ahora:** `Config['giftRollover']` = `{ refund, fire, roulette, bonoAuto, bonoManual }` (veces a jugar; 0 = libre). Defaults:
  reembolsos / fueguito / ruleta = **0 (apagado)**; bonos automáticos de la carga y bonos del agente = el rollover global (x3) hasta que se toquen.
  Card **COMANDOS → 🔒 Rollover de regalos y bonos** (solo admin general), `GET/POST /api/admin/gift-rollover`, cache 30 s.
- **Cómo viaja:** cada flujo pasa `opts.rolloverFlow` a `plat.creditUserBalance/makeBonus`; `platform._flowRollover` lo resuelve
  (`plat.setGiftRolloverResolver`, server.js `getGiftRollover`) y acredita por `girox.creditGift({rolloverX, ignoreGlobalRollover:true})`
  (que ya cuida "bono sobre bono pisa" → depósito con multiplier). `opts.rolloverX` explícito manda (lotes: fichas usan `batch.rolloverX`,
  el % de lote usa el `rolloverX` del lote si tiene, si no `bonoAuto`). Config ilegible → rollover global (lado seguro).
  `ignoreGlobalRollover` (devolución de retiro, comisión de referidos) nunca lleva rollover.
- **Cliente:** el mensaje del reembolso y del fueguito agrega "Entra como bono con rollover xN…" (`_rollNote`); la ruleta devuelve `prize.rolloverX`.
- **Límite:** solo existe en jugaygana.io. Un usuario todavía en la JUGAYGANA vieja recibe todo libre, como siempre (esa API no tiene rollover).
- **Cambio de comportamiento a saber:** fichas de lote creadas con rollover 0 ahora entran libres (antes les caía el global x3).
- **Test:** 7 casos nuevos en `node scripts/test-platform-migration.js`. Panel: `admin-sw.js` v74.

### 204. ⏰ CORTE FIJO 1-ene-2027: un usuario mudado deja de sumar lo jugado en la JUGAYGANA vieja (reembolsos y referidos)
- **Owner:** "que el 1 de enero se corte todo eso… dejalo programado porque me voy a olvidar. Programado e irremovible."
- **Qué hace:** `OLD_NETWIN_CUTOFF_MS` en `src/services/platform.js` = `2027-01-01T00:00:00-03:00`. Desde ese instante,
  `plat.getUserNetwinForDateRange` y `plat.getUserRevenueForPeriod` de un usuario `partner` NO consultan la vieja: cuenta solo jugaygana.io.
  Hasta ese día sigue como en #203 (suma el tramo anterior a la mudanza, para no perder el mensual de noviembre que se cobra en diciembre).
- **Fijo a propósito:** sin env, sin Config, sin botón. Cambiarlo = tocar esa línea y desplegar. No hace falta deploy el 1 de enero: es por reloj.
- **Qué NO corta (decisión mía, ver abajo):** los usuarios que todavía NO se mudaron siguen enteros en la vieja, y la mudanza sigue usando la
  vieja para pasar el saldo. Cortar eso por fecha dejaría plata de rezagados trabada en la vieja.
- **Efecto a saber:** quien juegue en la vieja en diciembre (entrando directo a la página, sin la app) y se mude después, pierde esa parte en
  el mensual de diciembre (se cobra en enero) y en la comisión de referidos de diciembre (se calcula en enero). Owner lo aceptó.
- **Test:** 6 casos nuevos en `node scripts/test-platform-migration.js` (antes / desde el corte / usuario no mudado).

### 203. 🔎 Auditoría: ¿queda algo de la JUGAYGANA vieja disponible para un usuario ya mudado?
- **Owner:** "quiero que todas las funciones del viejo JUGAYGANA no estén disponibles para los que están mudados (reembolsos, cambio de clave, cargar bono…)".
- **Resultado (inventario de TODAS las llamadas directas a los 4 clientes viejos en server.js y servicios):** plata (cargas, retiros, bonos,
  reembolsos, comisiones) y saldo van por `plat.*` → plataforma nueva. Los 6 cambios de clave (usuario, olvido, admin, publicista) pasan por
  `syncPasswordToJugaygana` → `plat.changeUserPasswordAsAdmin` → cambian la de jugaygana.io, no la vieja. El login ya no entra a la vieja (#198).
- **Único hueco, cerrado:** `POST /api/auth/platform-login` (no lo usa el front) intentaba entrar a la vieja sin mirar la plataforma → ahora 410 para mudados.
- **Lo que SÍ sigue leyendo la vieja, a propósito (solo lectura):** el netwin del tramo ANTERIOR a la mudanza dentro del mismo período
  (`plat.getUserNetwinForDateRange` / `getUserRevenueForPeriod`), para que el reembolso y la comisión de referidos no pierdan lo jugado antes
  de mudarse. Se apaga solo cuando el período ya no toca la fecha de mudanza. Si el owner lo quiere cortar del todo, es en esas dos funciones.

### 202. 🟣 FINPRO como segundo banco con API (réplica #217–#220 de CARGASGIROXactivo) + hasta 3 cuentas Finpro + "🏦 Bancos automáticos" — admin-sw v73
- **Owner:** "quiero replicar tal cual toda la implementación de FINPRO de CARGASGIROXactivo… que se puedan usar ambos; ahora se pueden usar 3 hgcash,
  quiero también 3 FINPRO, elegir cuál usar, cuál dejar de respaldo, que cargue automático la finpro o la hgcash. Todo completo, prolijo, con prueba y error."
- **Qué es:** Finpro queda al lado de hgcash, no lo reemplaza. Tres llaves generales en **🏛️ Bancos — Configuración → 🏦 Bancos automáticos**:
  1. **Por dónde ENTRAN las cargas:** solo hgcash / solo Finpro / los dos / ninguno (`hgcash.enabled` + `Config['finpro'].enabled`).
  2. **Por dónde SALEN los retiros:** hgcash o Finpro (`Config['bankProvider']`). Paga la cuenta EN USO de ese banco.
  3. **Qué cuenta VE el cliente** para transferir: la hgcash en uso / la Finpro en uso / lo cargado a mano (`Config['bankShown']`, NUEVO de este
     repo; default `hgcash` = igual que antes). Solo el banco elegido reescribe `Config['cbu']` al tocar USAR ESTA.
- **Cuentas Finpro (hasta 3)** — `Config['finproAccounts']`, mismo modelo que las de hgcash (#194): una **EN USO** (paga retiros, es lo que ve el
  cliente si `bankShown='finpro'`) y las otras de **RESPALDO** (siguen recibiendo cargas). Botones USAR ESTA / Pausar cargas / Editar / Borrar, modo
  "todas / solo la en uso", barra "Cuenta Finpro en uso" en 🏦 Banco para el encargado. Cada cuenta: API Key + API Secret + secreto de firma de
  webhooks (cifrados con la clave derivada de JWT_SECRET), bankId, n° de cuenta, nuestro CVU, otros CVUs, URL base, y titular/banco/alias para
  el cliente. **Antes de guardar se prueba** token + saldo contra Finpro con los datos nuevos; si falla no se guarda nada.
- **Cargas:** mismo pipeline que hgcash (`hgcashAutoCarga`: candados, `HgcashCharge` por coelsa, multicuenta bancaria, bonos, bandeja, cierre
  diario). Entran por (a) el **webhook secundario** `POST /api/finpro/webhook` (firmado HMAC; la cuenta se reconoce por el CVU destino) y (b) la
  **verificación del comprobante** (se le pregunta a TODAS las cuentas que reciben; re-verifica cada 2 min hasta 90 min). Cada movimiento lleva
  `provider:'finpro'` + `accountKey`. Modo sombra/auto propio de Finpro.
- **Retiros:** `POST /api/admin/payouts/:id/pay` deriva a `_payPayoutViaFinpro` si el banco de retiros es Finpro. El pago guarda
  `fpAccountKey`; estado, callback y sincronización se consultan SIEMPRE con la cuenta que pagó (`_fpCtxFor`), aunque después se rote. Sin
  respuesta de Finpro → queda "en proceso" y se consulta; nunca se reenvía a ciegas. El comprobante es el código COELSA (Finpro no da PDF).
- **Decisiones mías (para revisar):**
  - Un CVU va en UNA sola cuenta (por ahí se sabe a cuál entró la plata); la firma de un webhook vale si coincide con el secreto de CUALQUIER
    cuenta cargada (Finpro puede usar un secreto por cliente y no por CVU).
  - No se puede borrar la cuenta EN USO habiendo otras, ni una cuenta con retiros "en proceso" pagados por ella, ni la última si Finpro está en uso.
  - Verificación por monto que confirma en DOS cuentas transferencias distintas → ambigua (queda para el agente), no se carga.
  - Un "no lo conozco" de Finpro sobre un lote sin respuesta recién se toma como fallo pasados 2 min del envío.
  - Si el cliente ve la cuenta de un banco que no recibe cargas automáticas, se guarda pero AVISA (en la confirmación y en la respuesta).
- **Bug viejo arreglado de paso:** desde el #195 el bloque de hgcash estaba DUPLICADO en el HTML (una copia oculta en COMANDOS con los mismos
  ids). `getElementById` agarraba la copia oculta → la card visible de Bancos — Configuración no reflejaba ni guardaba bien. Se sacó la copia.
- **Archivos:** `src/services/finproService.js` (nuevo; copia del hermano + contexto por cuenta `ctx` en todas las operaciones y token por
  cuenta), `server.js` (bloque Finpro antes del webhook de hgcash; pago antes de `/pay`; endpoints antes de `/api/admin/hgcash/config`),
  modelos `BankMovement` (`provider`, `processedEvents`), `PendingPayout` (`fp*`), `Comprobante` (`finproVerify*`), panel (index.html + admin.js).
- **Pruebas (en frío, sin red):** `node scripts/test-finpro-accounts.js` — **43 tests** que corren los bloques REALES de server.js en un sandbox
  (altas, cifrado, tope de 3, rotación, qué ve el cliente, firma por cuenta, cuenta por CVU, pausa/modo, reentregas, verificación entre cuentas,
  callbacks firmados/sin firma, pago por la cuenta en uso, consulta con la cuenta que pagó tras rotar, sin-respuesta sin doble pago, rechazo,
  borrado bloqueado, y todo lo de la revisión de abajo). `node scripts/test-finpro-webhook.js` — 17 tests del servicio. Más `node --check`, `check-tdz`, y revisión independiente del diff.
- **Revisión independiente del diff (antes de subir) — encontró y se corrigió:**
  1. *Pago doble por cola:* el poll daba por FALLADO un lote que todavía estaba en la cola de envío (varios retiros seguidos por el mismo CVU o
     Finpro lento) → el agente lo reintentaba o lo pagaba por otro banco y después salía igual. Ahora un lote "enviando" no se consulta
     (`_finproInFlight` + tope de 15 min) y los cambios de estado posteriores al envío van atados a ESE lote y a que siga `paying`.
  2. *Pago doble al cambiar de banco:* un envío a hgcash sin respuesta (timeout) quedaba "fallado"; si se pasaban los retiros a Finpro y se
     reintentaba, podían pagar los dos. Ahora `PendingPayout.hgSendUnknown` lo marca y Finpro pide confirmación explícita del agente
     (`needsConfirm` → cartel en el panel); al revés (Finpro sin resultado → hgcash) primero se consulta a Finpro. Si el otro banco avisa DONE
     de un pago que salió por el otro → alerta "POSIBLE PAGO DOBLE" (chat + Telegram).
  3. *Editar una cuenta con pagos en proceso:* cambiarle credenciales/URL/banco/CVU hacía que Finpro "no conociera" el lote → bloqueado como el borrado.
  4. *Respuestas raras de Finpro:* solo un 4xx o un código de error con respuesta 2xx es rechazo seguro; un 5xx o un código desconocido queda
     "en proceso" y lo resuelve la consulta. Un lote que Finpro informa `failed` ahora se cierra (antes quedaba en proceso para siempre).
  5. *Aviso tardío:* un ERROR ya no revive un pago cancelado/pagado (aplica también a hgcash: solo `paying` → `failed`).
  6. *Cargas:* si Finpro confirma una transferencia SIN informar el monto no se carga sola (antes cargaba el monto de la imagen); coincidencia por
     monto con titular distinto al del comprobante → a revisión; un comprobante cuyo destino es una cuenta hgcash no se le pregunta a Finpro;
     la verificación respeta la cuenta pausada también cuando el movimiento es nuevo.
  7. El saldo cacheado ya no guarda la respuesta cruda (era solo para el admin).
  - **Quedó anotado, sin tocar:** la ruta de pago por hgcash no tiene el guard `debitConfirmed !== true` que sí tiene el hermano (ya estaba así antes del #202).
- **⚠️ NO verificado:** nada de esto corrió contra Finpro real desde ESTE repo (no hay credenciales ni node_modules en Tails). La lógica de
  una cuenta es la que ya anda en CARGASGIROXactivo; lo multi-cuenta es nuevo. **Arrancar en modo SOMBRA** y con un retiro chico de prueba.
- **Para dejarlo andando (owner):** 1) Bancos — Configuración → 🟣 Finpro → ➕ Agregar cuenta (API Key, Secret, n° de cuenta, CVU, secreto de
  webhook). 2) Darle a Finpro las dos URLs que muestra el panel (webhook secundario para entrantes y salientes; el callback se manda solo).
  3) ⚠️ La URL base por defecto es la de DESARROLLO de la documentación (`mw-dev.finpro.com.ar`): cargar la de producción que dé Finpro (usar la
  misma que en CARGASGIROXactivo). 4) 🏦 Bancos automáticos → elegir cargas / retiros / cuenta que ve el cliente. 5) Modo sombra primero, después Auto.

### 201. 🛡️ Auditoría completa de la mudanza antes de pasar a "Todos" (14 mil usuarios) — 2 revisiones (propia + independiente) — admin-sw v72
- **Owner:** "chequeá todos los errores que puede haber y solucionalos; es grave un error así para 14 mil usuarios" + "si falla la API que no
  quede en la mitad: que se cancele y pruebe la próxima vez que entre". Respuesta de diseño: eso YA es así en todo lo previo a mover plata;
  el único punto sin "cancelar" es con la plata ya retirada de la vieja (devolverla pasa por la API vieja, que no es idempotente: es más
  riesgoso que reintentar la carga en la nueva con la misma reference). El owner no objetó; queda así.
- **Plata (críticos):**
  - `jugaygana.js` `depositToUser`/`withdrawFromUser`: el POST de reintento tras renovar sesión no tenía try propio → un timeout ahí caía al
    catch general y devolvía un rechazo COMÚN aunque JUGAYGANA lo hubiera procesado. Ahora verifica por saldo y devuelve `ambiguous` (#151).
  - Motor: un retiro "rechazado" deja `wdFailBalance/wdFailAmount`; si en el reintento el saldo de la vieja bajó ese monto → **revisión**, no se
    muda "lo que queda" (antes se perdía lo retirado, sin alerta).
  - `_finishDeposit` con **claim** (`depositClaimAt`, solo desde `deposit_pending` o `running`+withdrawn/depositing): antes dos procesos (tick de
    otra instancia + apertura de la app) podían pisar un `done` con `deposit_pending` y volver a trabar a un mudado / pausar el equipo.
  - `catch` de `migrateUser`: el candado solo se suelta si NO se movió plata (antes soltaba con `deposit_pending` → cargas a la vieja vacía).
    `plat.depositToUser`: si la mudanza previa tira, relee la ruta; si no puede, `migrating` (nunca la ruta vieja).
  - **Equipos:** `migrateUser` exige la tabla de equipos cargada (`loadTeams`); sin ella no muda (antes un "ato…" podía quedar fijado a `default`).
  - `rate_limited_local` de giroxService (pedido que NUNCA salió) ya no se informa como `ambiguous`.
- **"Si la API falla, se cancela":** cortacorriente (`_apiFail/_breakerOpen`): 3 fallas seguidas de lookup en la nueva / saldo en la vieja →
  2 min sin arrancar mudanzas nuevas (las cargas no esperan a una plataforma caída). Reintento de `failed` con espera creciente
  (`_failedWaitMs`, 2 min → 1 h) y Telegram al 5º fallo seguido.
- **Retiro DUDOSO (antes siempre a una persona):** `_toReview` deja `review` CON candado y `reviewAutoUntil` (15 min); el tick (b0) mira el saldo de
  la vieja: intacto (±$0,01 vs `oldBalance`) → `failed`, sin candado, se reintenta sola; si no se puede saber al vencer la ventana →
  `_reviewToHuman` (suelta candado + Telegram + nota). Nunca se auto-confirma "sí se hizo" (el jugador pudo jugarse todo en esa ventana).
- **Residuos (plata que aparece en la vieja después de mudar):** revisiones a 10 min / 1 h / 1 día / 1 semana / 1 mes (`RECHECK_DELAYS_MS`) y
  **traslado automático** (`moveOldResidual` con estado persistido `residualPhase` claiming→withdrawing→withdrawn, reference `…-r<n>`,
  `_finishResidual` reintentado por el tick); mayor al tope → espera aprobación; retiro dudoso → panel "Residuo: SÍ / NO se hizo"
  (`resolveResidual`, mismo endpoint `/residual` con `{withdrawn}`).
- **Escala:** cupo de 4 mudanzas en segundo plano por instancia (`BG_MAX_CONCURRENT`; casino y cargas no pasan por el cupo); tick con presupuesto
  de 45 s por vuelta, 20 cargas pendientes por vuelta en orden; `plat.depositToUser` espera hasta ~12 s si OTRO proceso está mudando al usuario.
- **Flujos alrededor:** transferencia hgcash con la cuenta mudándose → `hgcashHandleMigratingWait` (no gasta intentos, reintenta la MISMA carga
  cada 60 s hasta 3 h, nota "no cargar a mano", `BankMovement.migWaitNoted`); pago de retiro / pedido de retiro con cuenta mudándose →
  "reintentá en un minuto" (antes: cancelado por "saldo insuficiente" y chat cerrado; `balRes.migrating`); devolución de retiro rechazado
  dudosa → `_alertMoneyAmbiguous` + "no repetir a ciegas" (antes: "completalo a mano" = posible doble devolución).
- **Sabido y NO cambiado:** comisión de referidos lee la plataforma del referidor y acredita enseguida (ventana de ms; si cae en la vieja la
  levanta el residuo automático). La clave real del jugador en jugaygana.io se replica solo en un LOGIN (quien entra siempre por token usa el
  botón/SSO). Los timers de reintento hgcash se pierden si el proceso reinicia (queda en la bandeja con el motivo; asignar a mano funciona).
  Todo supone que jugaygana.io respeta la `reference` para siempre (probado en vivo el 2026-11-18 con dos envíos seguidos).
- **Verificado:** `node --check` de todo lo tocado, `check-tdz`, `test-platform-migration.js` (89 casos, todos OK; §7 actualizado, §16–18 nuevos).
  **NO verificado:** nada de esto corrió contra las plataformas reales.

### 200. 🐛 El botón del casino abría la página VIEJA mientras la mudanza terminaba por detrás — ahora decide el servidor en el toque — SW v78 / ui.js?v=78
- **Incidente (owner, azai033, modo "Solo esta lista"):** abrió la app → tocó PÁGINA CASINO → se abrió jugaygana44.bet; la mudanza terminó
  igual (quedó 🚚 MUDADO con $0 en la vieja) pero el jugador ya estaba en la página vieja. "No tiene que haber ninguna chance de que entre al viejo".
- **Causa:** `/api/platform/info` leía al usuario con `select('id role platform')` — **sin `username`** → `_eligible` en modo `list`
  comparaba `undefined` contra la lista → "no le toca" → `sso:false` → la PWA abría la página vieja directo sin pasar por
  `/api/platform/session` (que sí espera la mudanza). Además la PWA caía a la página vieja ante cualquier error/fallo de red.
- **Fix:** (1) info lee `username platformMigrating partnerTeam` y `sso` también es true si ya se está mudando. (2) **`VIP.ui.goToPlatform`
  con sesión pasa SIEMPRE por `/api/platform/session`** y abre SOLO la `url` que devuelve; sin respuesta / sin url / pending → cierra la
  pestaña y avisa (nunca la página vieja "por las dudas"). (3) `/session`: error de base o excepción → `{error}` sin url; `prepareCasino`
  devuelve `error:true` si no puede leer al usuario. Solo devuelve la página vieja si el usuario sigue en la vieja de verdad (no le toca o
  quedó frenado con su saldo allá).
- **Capas que quedan contra "entrar al viejo":** el botón (esto) + el cierre de la cuenta vieja con clave al azar (#198) para quien tenga
  la página vieja guardada o entre escribiendo la dirección. Revisar textos de COMANDOS que linkeen jugaygana44.bet a mano.
- `node --check`, `check-tdz`, `test-platform-migration.js` OK. La PWA nueva llega en la próxima carga (SW v78 + `?v=78`).

### 199. 🚚 Recuadro MUDADO en el panel (cabecera del chat + tabla de Usuarios) — admin-sw v71
- **Owner:** "¿después de mudado, la próxima carga entra sí o sí en la nueva o puede entrar en la vieja? Agregá un recuadro MUDADO".
- **Respuesta (revisado en el código):** sí o sí en la nueva. Toda la plata pasa por `plat.*`, que lee `User.platform` de la base en
  CADA operación (sin cache; si la base falla, la operación de plata falla en vez de ir a la vieja). El único flujo que no usa `plat.*`
  (comisión de referidos, `referralPayoutService`) ya ramifica por `referrer.platform`. No hay camino que devuelva a un usuario a la
  vieja. Lo único que la app no puede impedir: que un agente cargue A MANO desde el panel de agentesadmin.
- **Hecho:** `platformBadgeHtml(user)` en admin.js: **🚚 MUDADO** (celeste, tooltip con fecha/hora AR) si `platform==='partner'`;
  **⏳ MUDÁNDOSE** (naranja) si `platformMigrating`; nada para los que siguen en JUGAYGANA. Va al lado del nombre en la cabecera del chat
  y en la tabla de Usuarios (`USERS_LIST_FIELDS` + `platform platformMigrating platformMigratedAt`). `blockFromFraud` ahora toma solo la
  primera palabra de la cabecera (antes cortaba solo el sufijo de publicista; con el recuadro se colaba en el username).

### 198. 🔒 Al mudar a jugaygana.io se CIERRA la cuenta vieja de JUGAYGANA (clave al azar que no se guarda) — admin-sw v70
- **Owner:** "que el usuario del jugaygana viejo se bloquee para que no pueda ingresar más; al hacer la mudanza el viejo queda bloqueado
  y el nuevo activo con el saldo". Propuso como clave el mismo username: **descartado** (cualquiera que sepa el usuario entraría).
- **Por qué clave al azar y no "bloquear":** la app no conoce ninguna acción de bloqueo del panel de agentes (`admin.agentesadmin.bet`);
  sí usa `ChangePassword` (`jugayganaService.changeUserPasswordAsAdmin`). Si el owner captura el request de "bloquear usuario" (F12 →
  Red, sin el token) se puede sumar como bloqueo real.
- **Cómo:** `plat.lockOldAccount(userId)` le pone en JUGAYGANA una clave de 20 letras/números al azar (crypto) que **no se guarda en
  ningún lado**. Va directo a `jugayganaService` (no por `plat.*`, que para un mudado ya rutea a la nueva). Se dispara en segundo plano
  apenas termina `_finishDeposit` (carga en la nueva CONFIRMADA; nunca antes) y el `migrationTick` reintenta los que quedaron abiertos
  (claim por `oldLockNextAt`, espera creciente de 2 min hasta 6 h, Telegram al 6º fallo, deja de intentar solo a los 30). Un fallo
  **nunca** deshace ni frena la mudanza. El tick también cierra a los mudados ANTES de existir esto (p. ej. el de ATOMIC).
- **Lo que sigue andando sobre la vieja** (usa la sesión del AGENTE, no la del jugador): recheck de saldo a 1 h/25 h, traslado de
  residuos, netwin viejo de reembolsos/referidos. La clave del jugador en la app no cambia (vive en nuestra base y se replica en jugaygana.io).
- **Login:** a un usuario `platform:'partner'` ya no se le intenta `loginAsUser` contra JUGAYGANA (fallaría siempre y ensucia logs).
- **Config:** `Config['platformMigration'].lockOldAccount` (default **true**; la mudanza entera sigue gated por el modo). Panel 🚚 Mudanza:
  tilde "Al mudar, cerrar la cuenta VIEJA…", en la lista "🔒 Cuenta vieja cerrada" / "🔓 abierta (intentos: error)" + botón
  **Cerrar cuenta vieja** (`POST /api/admin/platform/migrations/:userId/lock-old`, admin general, fuerza aunque esté apagado).
- **Modelo:** `PlatformMigration.oldLocked/oldLockedAt/oldLockNextAt/oldLockAttempts/oldLockError` + índice.
- **Sin probar:** si cambiar la clave corta una sesión YA abierta en la página vieja. Verificado: `node --check`, `check-tdz`,
  `test-platform-migration.js` (12 casos nuevos en §15, todo OK).
- **Aclaración del owner (mismo día):** poner a alguien en "Solo esta lista" NO lo muda al instante: se muda al abrir la app, tocar el
  casino o al cargarle; para hacerlo ya, "Mudar a un usuario ahora".

## Sesión 2026-11-18

### 197. 🚚 MUDANZA a jugaygana.io IMPLEMENTADA usuario por usuario (todo APAGADO por defecto) + pruebas en vivo de la plataforma nueva
- **Owner (2026-11-18):** "va a ser una mudanza a una página completamente nueva, quiero que se mantenga toda la app con todos sus
  usuarios… que ellos ni cuenta se den: cuando quieran cargar, que ya se les cargue en la página nueva y que al apretar el botón entren
  directo logueados; si tiene saldo, que se le retire todo y se le pase a la nueva". Decisión final: **"vamos con eso, tope 200.000"**.
  La copia de usuarios de jugaygana44 → jugaygana.io la hace el dueño de la plataforma, respetando el árbol de agentes; **al cierre de
  esta sesión todavía NO estaba terminada**.
- **Estado: código escrito, validado con `node --check` y con un test en frío; commiteado en `3558b10`; activación desde el panel (el owner ya cargó equipos y mudó al primero el 2026-11-19).**
  Con la mudanza en "Apagada" (default) y sin credenciales, la app opera 100% sobre JUGAYGANA igual que antes.
- **Lo probado EN VIVO contra jugaygana.io** (con dos keys de prueba que NO están en el repo):
  - La Base URL real es **`https://api.jugaygana.io/api/v1`**. El panel de la plataforma mostraba `https://api-1gx.com/api/v1`, que
    rechaza las keys con 401 (el owner ya lo corrigió en el panel). Sitio del jugador: `https://jugaygana.io`; panel: `admin.jugaygana.io`.
  - `GET /config` (2026-11-18): `bonus_engine: classic`; rollover prendido con multiplicadores `[0,1,2,3,5,10]`; bono prendido, bono
    suelto prendido, multiplicadores `[0,2,3,5,10,20,40]`, porcentajes `[10,20,50,100]`, fijo de 2 a 1.000.000, `claim_required: true`,
    sin reglas automáticas; **wager apagado**. Acá **x3 SÍ está permitido** (en 1girox no).
  - Carga $10 → saldo 10; misma `reference` otra vez → `duplicate:true`, sin doble carga; retiro de $15 con $10 → `insufficient_funds`;
    retiro de $10 ok; repetido → `duplicate`.
  - Una key creada por un usuario SIN fichas (el superadmin) da `insufficient_funds` en toda carga: la key definitiva tiene que ser de
    un **agente con fichas** (se probó con el agente `santinoprueba`, fondeado con $10.000).
  - La key de un agente **sí LEE** (jugador + stats) a los jugadores de su sub-agente (distinto de 1girox). Operaciones de PLATA sobre
    jugadores de un sub-agente: **sin probar**. Un jugador de otro agente no se ve (404).
  - Quedaron en la plataforma tres jugadores de prueba en $0: `zzprueba_029612`, `zzdirecto_030136`, `zzsantino_030360`.
- **Cambio de plan del owner (misma sesión):** "hago que NO copien los usuarios y que vaya mudando automático, separando el árbol según
  el inicio del usuario… entra `atojuan299` con $10.560, se le crea el usuario en el equipo ATOMIC (a esa key), se le pasa el saldo y
  apretando casino ya entra a jugaygana.io… y si no detecta ningún inicio, se crea con una key que no reconoce equipo". Entonces:
  - **EQUIPOS:** cada equipo de jugaygana.io tiene **su propia API key** y uno o más **inicios de username** (gana el más largo; sin
    coincidencia → equipo `default` = la key general). Se cargan en el panel (`Config['platformPartner'].teams`, key cifrada, se prueba
    contra la plataforma antes de guardar). Evita depender de operar plata sobre sub-agentes con una sola key (nunca se probó).
  - **La app CREA al jugador al mudarlo** (`createMissing` ahora default `true`), con la key de su equipo y clave provisoria; la clave
    real se replica en su próximo login (`plat.migrateThenSyncPassword`). `User.partnerTeam` queda fijo cuando el jugador existe allá:
    todo lo posterior firma con ESA key (`plat.keyResolver` inyectado en `girox.setKeyResolver`) aunque cambie la tabla de inicios.
    Un equipo con usuarios no se puede borrar.
  - Equipo sin key → `held:team_no_key`. El nombre ya existe con otra key → `held:foreign`. Si no se puede resolver el equipo se firma
    con una key inválida a propósito (401, nada se mueve) en vez de la key de otro equipo.
  - **Sin fichas se frena SOLO ese equipo** (`pausedTeams` en `Config['platformMigration']`), los demás siguen; se reanuda desde el panel.
  - **El botón del casino espera la mudanza:** `/api/platform/info` devuelve `sso:true` también si al usuario le toca mudarse, y
    `/api/platform/session` muda y espera hasta ~20 s (`plat.prepareCasino`). Si la cuenta sigue actualizándose responde `pending` y la
    PWA no abre nada (nunca la página vieja con el saldo ya retirado).
- **Diseño (por qué así):** las dos plataformas CONVIVEN. Cada usuario tiene `User.platform` (`'jugaygana'` default | `'partner'`) y la
  fachada `src/services/platform.js` (`plat` en server.js) manda cada operación a la plataforma de ESE usuario. Para quien sigue en
  JUGAYGANA llama a la misma función del cliente viejo con los mismos argumentos. Así se puede activar de a poco y volver atrás apagando.
- **Cómo se muda un usuario** (`plat.migrateUser`): candado atómico en `User.platformMigrating` → ¿existe en la nueva? → saldo en la
  vieja → si supera el **tope ($200.000)** espera aprobación → retiro de TODO en la vieja → carga del mismo monto en la nueva con
  reference fija `vip-mig-<userId>-r<round>` y `no_bonus` → `User.platform='partner'`. Libro: modelo nuevo `PlatformMigration`.
  - Nunca se carga en la nueva sin retiro CONFIRMADO en la vieja. Retiro ambiguo → estado `review` + Telegram + nota en el chat; lo
    resuelve el admin ("el retiro SÍ/NO se hizo"). No se reintenta solo.
  - Retirado de la vieja y la nueva no responde → `deposit_pending`: el usuario queda con candado (sus operaciones devuelven
    `code:'migrating'`, ve su saldo igual) y un tick de 60 s reintenta con la MISMA reference hasta que entra.
  - La nueva sin fichas (`insufficient_funds`) → la mudanza se **pausa sola** + Telegram.
  - Frenadas (`held`): `cap`, `not_in_new` (todavía no copiado), `new_has_balance` (¿la copia vino con saldo? no se duplica),
    `invalid_username` (la nueva exige 3–18 `[A-Za-z0-9_]`), `foreign` (existe bajo otro agente).
  - 1 h y 25 h después de mudar se relee el saldo en la vieja: si apareció plata (apuesta que pagó tarde) avisa y el panel la traslada.
  - **Disparos:** abrir la app (`/api/auth/verify`, login, `/api/platform/info`; en segundo plano, 1 por minuto por usuario) y la
    carga (se muda ANTES y la carga ya entra en la nueva).
- **Qué cambia para un usuario mudado:** cargas/retiros/regalos por la Partner API en pesos con `reference`; error transitorio (red,
  429, 5xx) → `ambiguous:true` (mismo contrato #151); retiros contra `available` (rollover); regalos como bono con el **rollover global**
  (`Config['bonusRolloverGlobal']`, default prendido **x3**, misma regla que el gemelo) salvo devolución de retiro y comisión de
  referidos; netwin de reembolsos/referidos = tramo viejo (si el período empieza antes de su mudanza) + `GET /stats` de la nueva
  (casino + deportes; `PARTNER_NETWIN_SCOPE=casino` para solo casino); botón del casino = link de entrada directa (SSO, 60 s).
- **References estables** (un reintento no duplica): hgcash `vip-hg-<chargeKey>` · bono app `vip-hgbono-…` · lote en carga
  `vip-hglote-…` · reembolsos `vip-rf-<daily|weekly|monthly>:<período>-<userId>` · retiro `vip-payout-<id>` · devolución
  `vip-payoutref-<id>[-chips|-bonus]` · ruleta `vip-roulette-<spinId>` · lote de fichas `vip-nbatch-<batchId>-<userId>` · comisión
  `vip-refcom-<período>-<referidor>-p<n>`. Cargas/retiros/bonos manuales del panel y fueguito: reference nueva por llamada.
- **Panel:** sección **🚚 Mudanza** (solo admin general): conexión (URL, key cifrada en `Config['platformPartner']`, página del casino;
  "Guardar y probar"), modo Apagada / Solo esta lista / Todos, tope, pausa, "crear al que no exista", "los que se registran van directo a
  la nueva", rollover global, "Mudar a un usuario ahora" (saltea modo y tope: sirve para la primera prueba y para aprobar), estado y
  lista con acciones. Endpoints `/api/admin/platform/*` (todos re-chequean `role === 'admin'`).
- **PWA:** `VIP.ui.goToPlatform` abre la pestaña dentro del toque y la manda al link de `POST /api/platform/session`. SW v77,
  `ui.js?v=77`. Panel: `admin-sw` v69.
- **Archivos:** nuevos `src/services/giroxService.js` (copia del gemelo + `lookupPlayer` tri-estado + `no_bonus` en el alta),
  `src/services/platform.js`, `src/models/PlatformMigration.js`, `src/utils/bonusRollover.js`, `scripts/check-tdz.js`,
  `scripts/test-platform-migration.js`. Tocados: `server.js`, `src/models/User.js`, `referralCalculationService.js`,
  `referralPayoutService.js`, PWA y panel.
- **Verificado:** `node --check` en todo lo tocado; `node scripts/check-tdz.js` ok; `node scripts/test-platform-migration.js` → 47/47
  (apagada, lista, todos, tope, crear/no crear, saldo previo en la nueva, retiro ambiguo, nueva caída, sin fichas, transitorio, saldo
  cero, equipos por inicio con key propia, equipo sin key, nombre en otro equipo, pausa por equipo, botón del casino). **NO verificado:** nada corrió contra un server real (no hay node_modules en Tails) ni se mudó un usuario de verdad.
- **Pasos para activar (orden):** 1) desplegar en Render (pruebas); 2) 🚚 Mudanza → cargar URL + key GENERAL + página →
  "Guardar y probar", y después cada EQUIPO (nombre, inicios, key); 3) "Mudar a un usuario ahora" con una cuenta propia con poco saldo y revisar las dos plataformas, una carga, un
  retiro, un reembolso y el botón del casino; 4) modo "Solo esta lista" con pocos; 5) "Todos".
- **Pendientes:** el owner carga en el panel los equipos (inicios + key de un agente CON fichas por equipo) — los agentes tienen que
  existir antes en jugaygana.io; si igual la plataforma copia usuarios, tienen que venir con saldo $0 y bajo el agente del equipo que
  les toca por inicio (si no, quedan `foreign`); usernames con punto, guion o más de 18 caracteres no entran en la nueva (quedan
  frenados: decidir qué hacer); publicistas (pool de sesiones de JUGAYGANA) siguen creando en la vieja y se mudan como cualquiera; el cierre diario no cruza el saldo del cajero de la nueva
  (la API no lo da).

### 196. 📚 Partner API de 1girox / jugaygana.io cargada COMPLETA en `docs/1girox/` (solo documentación y código de referencia — sin cambios en lo que corre)
- **Owner:** "cargá la API completa de todo lo que sabés (manual Partner API v1.20) en AUTOREEMBOLSOSjygactivo: hoy usa jugaygana y quiero
  pasar a una copia llamada jugaygana.io, que usa la misma API de 1girox; que quede toda la información de la A a la Z para después hacer
  la mudanza sin perder nada; sin romper nada de lo actual". Lo hizo la sesión del gemelo **CARGASGIROXactivo** (que corre sobre esa API
  desde el 2026-07-31), leyendo su código, su WORKLOG y el inventario real de este repo.
- **Qué se agregó (todo archivos NUEVOS bajo `docs/1girox/`; ningún archivo de código existente fue tocado, nada se importa desde `server.js`):**
  - `README.md` — índice, la API en una pantalla y las cinco reglas de plata.
  - `PARTNER-APIv1.20.pdf` (manual oficial, 19 pág.) + `PARTNER-APIv1.20.txt` (texto crudo) + **`PARTNER-API-v1.20.md`** (transcripción
    completa en Markdown: los 15 endpoints, errores, buenas prácticas, historial 1.0→1.20 y una tabla resumen endpoint → función del cliente).
  - **`CONOCIMIENTO-EN-PRODUCCION.md`** — lo que el manual NO dice: idempotencia por `reference` (tabla de prefijos y por qué), instalaciones
    y keys, rate limit por key y el incidente del lag, altas y jerarquía (la master no ve a los jugadores de un sub-agente; username tomado
    por otra estructura), rollover/bonos/reclamos (dos listas de multiplicadores, bono 0 = regalo directo, bono sobre bono pisa), wager
    (solo por `/promo`; nunca `wager_*` en el depósito), netwin (signo, 92 días, hora AR, batch por key), SSO, lo que la API no tiene, panel
    vs API, variables de entorno, diagnóstico y la lista de lo que hay que verificar en jugaygana.io.
  - **`PLAN-MUDANZA.md`** — específico de ESTE repo: inventario de los 4 clientes JUGAYGANA + 2 servicios con el conteo de call sites,
    mapa función por función (viejo → nuevo, con la trampa de cada uno), diferencias de fondo (reference obligatoria, `ambiguous` del #151
    → reintento con la misma reference, retiros contra `available`, la plataforma no crea al jugador en la carga, reglas de username,
    netwin, publicistas, bonos, lo que se pierde), jugadores y **saldos**, propuesta de interruptor (`src/services/platform.js` +
    `Config['platformProvider']`), orden de trabajo, checklist de prueba y preguntas abiertas para el owner.
  - `codigo-referencia/` — copia tal cual del gemelo (commit `f26b135`): `giroxService.js` (cliente único), `giroxUserLinkService.js`,
    `giroxPublisherKeys.js`, campos de `User`/`Campaign`, utils (rangos de fecha, rangos de reembolso, rollover, cashback, wager, VIP),
    `migrate-users-to-girox.js`, tests en frío, `check-tdz.js`, 3 especificaciones y `server-extractos.js.txt` (13 bloques del `server.js`
    del gemelo: resolvers, SSO, health, un claim de reembolso completo, débito del retiro, etc.). Vive en `docs/` a propósito: no corre desde ahí.
  - **`codigo-referencia/scripts/probar-partner-api.js`** (nuevo): radiografía de SOLO LECTURA de una instalación (conexión/key, `GET /config`,
    `GET /agents`, y con `--player=` saldo + netwin), sin dependencias (corre en Tails). Probado contra un servidor falso local (key buena,
    key mala, URL muerta); **no** se probó contra jugaygana.io porque todavía no hay Base URL ni key.
- **Lo que NO se sabe todavía (bloquea empezar la mudanza):** Base URL y API key de jugaygana.io, sitio del jugador, qué feats tiene
  prendidos esa instalación y **si los jugadores y sus saldos ya existen ahí** (la Partner API no transfiere saldos entre plataformas:
  `PLAN-MUDANZA.md` §5). La mudanza "con 2 clicks" es viable para el interruptor de plataforma, no para la creación de jugadores ni los saldos.
- **Validación:** `node --check` de todo el código copiado y del script nuevo; `git status` = solo `docs/1girox/` nuevo + estos 3 docs.
  Sin deploy: no cambia nada del server ni del front.

## Sesión 2026-11-04

### 195. Sección propia "🏛️ Bancos — Configuración" debajo de COMANDOS (réplica del #224 de CARGASGIROXactivo) — admin-sw v68
- **Owner:** "lo de separar bancos de comandos, la última modificación de CARGASGIROXactivo, implementala en todas". Es el mismo cambio del #224
  de CARGASGIROXactivo: solo panel, sin cambios de back ni de endpoints.
- `index.html`: ítem de menú `data-section="banksConfig"` (`.nav-item-banks-config`, solo admin general) debajo de Comandos y
  `<section id="banksConfigSection">` con TODO lo de bancos movido tal cual desde COMANDOS (mismos ids y funciones): datos de pago que ve
  el cliente (card CBU, ahora con nota de que USAR ESTA la completa sola), 🏦 Banco automático (hgcash) con sus credenciales, 🏦 Cuentas hgcash, 🔁 reenvío de avisos y 🏦 Movimientos del banco. COMANDOS queda con lo demás (título "Comandos y Configuración").
- `admin.js`: `switchSection('banksConfig')` → `loadBanksConfigSection()` (= `loadCBUConfigOnly()` + `loadHgcashConfig()`, que a su vez
  carga credenciales, cuentas, fan-out y movimientos); `loadCBUConfig()` (COMANDOS) ya no llama `loadHgcashConfig()`;
  `_hgcashPanelVisible` mira `banksConfigSection` (antes `commandsSection`) para el refresco en vivo de movimientos; al activar una cuenta
  se recarga la card CBU solo si la sección está abierta.
- Docs: ARCHITECTURE (panel: dónde vive lo de bancos), CLAUDE.md (gotcha de cuentas hgcash: dónde está).

### 194. Hasta 3 cuentas hgcash a la vez + cuenta ACTIVA rotable con un botón + qué cuentas cargan solas (réplica #223/#223b de CARGASGIROXactivo) — admin-sw v67
- **Owner:** "replicá lo de hgcash nuevo de poner más de 1 hgcash disponible en los 8 repos; prolijo, sin romper nada". Antes había UNA sola
  cuenta hgcash cargada desde el panel (un token, un secreto, un titular/CBU) y rotar era pegar credenciales nuevas cada vez.
- **Modelo:** `Config['hgcashAccounts'] = { accounts: [{ key 'a1'|'a2'|'a3', label, tokenEnc/tokenLast4, secretEnc/secretLast4, accountId,
  accountName, cbu, alias, bank, titular, incomingEnabled, updatedBy/At }], activeKey, switchedBy, switchedAt, incomingMode 'all'|'active' }`
  (cifrado con la misma clave derivada de JWT_SECRET que las credenciales de antes). **Migración automática:** la primera lectura sin
  `hgcashAccounts` convierte `Config['hgcashCredentials']` + `hgcash.accountName/cbu/accountId` + `Config['cbu']` en la cuenta `a1` activa →
  no hay que reconfigurar nada tras el deploy.
- **Qué manda la cuenta ACTIVA:** `hgcashPay.setTokenOverride(activa.token)` (retiros, bajadas, saldo, alias-lookup); al activar,
  `_hgApplyActiveToConfigs` escribe `hgcash.accountName/cbu/accountId` (matcheo) y `Config['cbu']` (titular/banco/CBU/alias que ve el cliente).
  Si la cuenta no tiene titular/CBU/alias cargados, avisa y deja el CBU anterior.
- **Las cargas entran por TODAS (default):** `_hgcashWebhookSecretEntries()` devuelve `[{key, secret}]` de todas las cuentas (sin ninguna → SSM,
  regla de siempre); el webhook identifica por cuál secreto entró (`matchedKey`) y lo guarda en `BankMovement.accountKey` (campo nuevo);
  `ensureHgcashAccountIdSaved(accountId, key)` guarda el `accountId` en ESE perfil y solo cachea en `hgcash.accountId` si es la activa;
  `_comprobanteToOurBank` reconoce el CBU/titular de cualquiera. **Qué cuentas cargan solas:** `incomingMode` `'all'` | `'active'` (solo la en
  uso) y `accounts[].incomingEnabled` (pausa por cuenta) → `_hgAccountReceives(a)`; `_hgMovementAutoOff(m)` da el motivo: la transferencia a una
  cuenta que no recibe se registra igual pero queda `pending` en la bandeja de 🏦 Banco con `chargeError` explicativo (`hgcashMatchFromMovement` no la carga,
  `hgcashMatchFromComprobante` no la toma de candidata, `_comprobanteToOurBank` ignora su CBU/titular); asignarla a mano desde la bandeja sigue andando.
- **Pagos atados a su cuenta:** `PendingPayout.hgAccountKey` y `BankSweep.hgAccountKey` (campo nuevo) guarda qué perfil pagó; `hgcashService`
  acepta `token` opcional en TODAS las llamadas y las consultas de estado/recibo pasan `_hgTokenFor(hgAccountKey)` → un pago hecho desde A se
  sigue consultando con el token de A aunque se rote a B. El pago y la bajada llaman `_loadHgcashCredentials()` antes de resolver la cuenta (el
  cambio desde otra instancia aplica al instante; la recarga periódica bajó de 60 s a **15 s**). `resolveHgcashAccountId` usa el `accountId` del
  perfil activo como fallback y lo cachea ahí cuando lo resuelve por API.
- **Endpoints:** `GET /api/admin/hgcash/accounts` (admin/depositor/withdrawer; `canEdit` solo admin), `POST` (admin: upsert con `key?`, label,
  token?, webhookSecret?, titular, cbu 22 díg. o vacío, alias, bank; prueba el token contra `GET /accounts` y toma `accountId`; máximo 3; cuenta
  nueva exige token; sin secreto avisa), `DELETE /:key` (admin; la activa no se borra si hay otras), `POST /:key/activate` (admin/depositor/withdrawer
  = **el encargado rota**), `POST /accounts/incoming-mode {mode}` y `POST /:key/incoming {enabled}` (avisan si no queda ninguna cuenta recibiendo).
  Legacy `POST /api/admin/hgcash/credentials` escribe sobre la activa (o crea `a1`); `DELETE` borra TODAS y vuelve a SSM. Los movimientos del
  panel llevan `hgAccount {key,label,active}`.
- **Panel:** la card 🔐 de una sola cuenta pasó a **"🏦 Cuentas hgcash (hasta 3)"** (mismo lugar, Comandos → Banco automático): lista con ● ACTIVA,
  token/secreto …últimos 4, datos de pago, estado de cargas (⚡ recibe / ⏸️ pausada / ⚪ no carga sola por el modo), botones **🔁 USAR ESTA** /
  ⏸️ Pausar cargas / ▶️ Reanudar / ✏️ Editar / 🗑️, radio "⚡ Cargas automáticas: por todas / solo por la cuenta en uso", formulario Agregar/Editar y
  "Borrar todas y volver a AWS". En **🏦 Banco** hay una barra "Cuenta hgcash en uso: X [select] 🔁 USAR ESTA" + select del modo (visible con 2+ cuentas; la ve el encargado).
  Movimientos del banco y la bandeja muestran una etiqueta con la cuenta por la que entró (`_hgAccountTag`, verde = en uso).
- **Pendiente del owner tras el deploy:** cada cuenta hgcash nueva necesita el webhook dado de alta en hgcash apuntando a la MISMA URL
  (`/api/hgcash/webhook`) con su propio secreto; cargar titular/CBU/alias en cada cuenta para que el cliente vea los datos correctos al rotar.
- Validado con `node --check` (server.js, hgcashService, modelos, admin.js, admin-sw) + `check-tdz`. Docs: ARCHITECTURE (auto-carga hgcash),
  CLAUDE.md (gotcha de cuentas hgcash).

## Sesión 2026-10-29

### 193. 🎰 La página del CASINO se cambia desde COMANDOS (`/sys_casino_url`) (réplica #247 de SANTINOGANAMOS) — SW v76 / ui.js?v=76
- **Owner:** el link principal del casino puede cambiar (bloqueo, dominio nuevo); un encargado lo tiene que poder cambiar desde COMANDOS y
  que todos los clientes entren al nuevo. Antes estaba fijo en el código (`https://www.jugaygana44.bet` en `ui.js` y en `/api/auth/platform-login`).
- **JUGAYGANA NO tiene login automático al casino** (revisado 2026-10-29): el botón abre el modal que copia usuario y clave y "🎰 Abrir Casino"
  abre la página; el `jugayganaToken` que devuelve el login se guarda en sessionStorage pero NADIE lo usa para entrar. Por eso, como en
  GANAMOS, cambia SOLO el link (en los repos de 1girox el mismo comando re-apunta el dominio del SSO).
- **Hecho:** comando **`/sys_casino_url`** (tipo info, arranca vacío = `JUGAYGANA_PLAY_URL` o `https://www.jugaygana44.bet`). server.js:
  `getCasinoPlayUrl()`, `_cleanCasinoUrl` (http/https con dominio; `jugaygana55.bet` → `https://jugaygana55.bet`; texto inválido ⇒ 400) y
  `_refreshCasinoUrl()` (al arrancar, cada 60 s para las otras instancias de EB y al guardar el comando en esta). 🔒 **Solo el admin general**
  lo puede guardar (403 para cajeros): acá el POST de comandos está abierto a todos los roles del panel y el modal del casino le muestra al
  cliente su clave — un link falso se la robaría. Público `GET /api/config/casino-url` (sin caché); `/api/auth/platform-login` devuelve
  `platformUrl` = la de COMANDOS.
- **PWA:** `VIP.ui._loadCasinoUrl()` al cargar `ui.js` y cada vez que se abre el modal del casino; `goToPlatform` abre `VIP.ui._casinoUrl`
  (window.open dentro del toque, sin esperar el fetch, para que el bloqueador de pop-ups no lo frene). Sin respuesta = la de siempre.
- **No cambia:** los textos de COMANDOS que mencionan jugaygana44.bet / jugaygana.bet (`/sys_deposit*`, `/sys_bonus`, `/sys_welcome`): se editan a mano.
  Para "borrar" el comando: dejar el texto VACÍO y guardar (los `/sys_*` no se pueden eliminar acá).
- Test en frío: `node scripts/test-casino-url.js` (9). `node --check` + `check-tdz` OK. **Necesita deploy EB.** PROBAR: COMANDOS →
  `/sys_casino_url` = la página nueva → esperar 1 min → abrir el casino desde la app → "Abrir Casino" abre la nueva.

## Sesión 2026-10-16

### 192. Logo nuevo AUTOREEMBOLSOS (AR) en todo el repo — se van los logos y el nombre VIPCARGAS
- **Owner:** reemplazar de raíz todo lo que sea logo por el nuevo (carpeta
  `AUTOREEMBOLSOS_Android_iOS_ICONOS`), SOLO en este repo.
- **Íconos (`public/icons/`):** los 10 PNG (32/72/96/128/144/152/180/192/384/512) regenerados desde
  `iOS_AppStore_1024.png` con PIL (antes eran el logo de vipcargas y con tamaños inconsistentes, ej.
  "192x192" de 801×800). Nuevos `icon-maskable-192x192.png` / `icon-maskable-512x512.png`
  (fondo + foreground adaptativo de Android = zona segura para launchers que recortan en círculo);
  `public/manifest.json` apunta las entradas `maskable` a esos. Nuevo `public/favicon.ico`
  (16/32/48): el código ya lo pedía como ícono default de las notificaciones del navegador
  (socket.js, notifications.js, admin.js) y NO existía.
- **PWA (`index.html` ?v=74 → 75, SW v75 con `/favicon.ico` en el precache):** favicon = logo (antes
  un emoji 🎰 en SVG), header del login = imagen del logo + "AUTOREEMBOLSOS" (antes ♛ / V I P /
  VIPCARGAS), textos visibles "VIPCARGAS" → "AUTOREEMBOLSOS" (contraseña del casino, banner de
  campaña, modales Bienvenido / Beneficios).
- **Panel admin (admin-sw v65 → v66):** título y metas "ADMIN AUTOREEMBOLSOS", logo en el login
  (antes 🎮), favicon.ico, manifest "Admin AUTOREEMBOLSOS", link de ejemplo de pauta y fallback
  del dominio (`admin.js`) a autoreembolsos.com.
- **Server:** mensaje automático "Para cargar o cobrar, ingresa a www.autoreembolsos.com" (fallback
  del comando; si en la DB está editado, manda la DB) y texto del WhatsApp de soporte
  "Vengo de AUTOREEMBOLSOS".
- **Quedan a propósito (no son logos, decidir el owner):** los SMS de OTP dicen "VIPCARGAS: codigo…
  vipcargas .com" (`src/services/otpService.js`, con test), el default de `PUBLIC_BASE_URL` en
  server.js es vipcargas.com si la env no está (en EB/Render está seteada), y comentarios internos.
- **Validado:** `node --check` OK, manifests JSON válidos, íconos revisados a 32 y 192 px.

### 191. Programar desde "✉️ Redactar notificación" + calendario con TODAS las notificaciones
- **Owner:** que el compositor (aviso simple sin regalo) también se pueda programar por fecha, que
  eso aparezca en el calendario, y que el 📅 Cronograma muestre TODAS las notificaciones (hoy sólo
  las campañas de lote programadas). Igual en los 7 repos.
- **Backend:** `src/routes/notificationRoutes.js`: el handler de `POST /api/notifications/send-batch`
  pasó a `sendBatchPush(body)` (stub de `res` → `{http, body}`), la query del segmento a
  `_pushSegmentQuery(segment, usernames)` y hay `countPushSegment` (estimación al programar);
  exportados en el router (`router.sendBatchPush / countPushSegment / setPushLogHook`).
  `ScheduledCampaign.kind` = `'lote' | 'push'` (+ `manual`, `parts.note`). En el cronograma:
  `SCHED_ADAPTER.sendPush/countPush`; `POST /api/admin/cronograma` acepta `kind:'push'` con payload
  `{title, body, segment, batchSize, usernames}` (sin tandas: ya sale en lotes de N con pausa de
  1,5 s); `_schedRunPart` recorre los chunks hasta `remaining = 0` y guarda `note` ("X entregados ·
  Y fallidos · Z en el segmento"); `PUT` edita el mensaje en `payload.body` para push.
- **Calendario con todo (`GET /api/admin/cronograma?month=`):** además de las campañas, ítems de
  sólo lectura: lotes enviados A MANO (NotifBatch sin campaña, ✋), plantillas automáticas
  habilitadas (`ScheduledNotif` una vez / diario / semanal, 🤖, una ocurrencia por día que toque) y
  envíos manuales del compositor (hook `setPushLogHook`: cada envío queda como campaña push
  `manual:true`; lotes sucesivos del mismo aviso en 6 h se acumulan). Los históricos del
  compositor anteriores a este cambio no existen (no se guardaban).
- **Panel (admin-sw v64 → v65):** en "Redactar notificación", bloque "📅 Cuándo sale" (ahora /
  programar fecha-hora AR); "🚀 Enviar lote" y "📤 Enviar a TODOS con app" pasan a "📅 Programar…" y
  mandan `{kind:'push', payload, runAt}` al cronograma. En el cronograma: ícono por tipo en chips y
  lista (🎁 lote · 📱 push · 🤖 automática · ✋ a mano), filas de sólo lectura con "🔎 Ver lote",
  leyenda de tipos, nota del envío push.
- **Validado:** `node --check` OK, HTML balanceado. **PROBAR:** programar un aviso a +2 min desde
  el compositor, ver la chip 📱 en el calendario y que llegue; mandar un lote a mano desde el
  compositor y ver que aparezca ✋ en el día; revisar que las plantillas 🤖 se vean.

### 190. 📅 CRONOGRAMA: campañas programadas (fecha/hora AR), calendario mensual, tandas, rangos de días/fechas y comparativo semanal
- **Owner:** "entrar a principio de mes, preparar todas las campañas (bonos, regalos, avisos, activos,
  inactivos, fechas fuertes), revisar todo y dejar el mes completo programado". Más: filtros por
  RANGO (sin cargar entre 7 y 14 días, cargaron entre fecha y fecha), dividir el lote completo en
  tandas con horarios sin repetir usuarios, historial con estado, y comparativo semana 1/2/3/4 con
  resumen mensual que recomiende qué repetir y qué no. Lo mismo va a los 6 repos hermanos.
- **Diseño:** CAPA encima de los lotes, sin tocar la mecánica del regalo. `ScheduledCampaign`
  (`src/models/ScheduledCampaign.js`) guarda el MISMO body que acepta `POST /api/admin/notif-batches`
  (`payload`) + `parts[]` (tandas: `runAt`, `status`, `usernames`, `batchId`, `count`, `error`).
  El cuerpo del POST se extrajo a **`_createNotifBatchFromBody(body, user)`** (stub de `res`:
  devuelve `{http, body}`); el endpoint real sólo la llama. El programador la usa tal cual, así
  todo lo que valide/haga un lote (código, tope, claim, motor de envío) vale para lo programado.
- **Programador (`_schedTick`, 60 s, en cada instancia):** reclama cada tanda vencida con
  `findOneAndUpdate` posicional (`scheduled → sending`; dos instancias no mandan la misma),
  crea el lote, marca `sent` (con `batchId`, `code`, `count`) o `error` (texto visible +
  Telegram). Tanda `sending` colgada >15 min → `error` (no se reenvía sola). **Tandas:** la
  audiencia completa se resuelve UNA vez al correr la primera y se reparte round-robin en N listas
  sin repetir (el cupo limita el total); cada tanda sale como lote `audienceType:'list'`. En modo
  código, la 1ª usa el código elegido y las demás generan uno propio (un código no puede repetirse
  entre lotes activos). Estado de la campaña derivado: scheduled | sending | sent | paused | error
  | cancelled. Pausar + reanudar reprograma las tandas vencidas a +2 min.
- **Rangos (`_resolveNotifBatchSegment`):** `audienceDaysMax` ("entre X y Y días") o
  `dateFrom/dateTo` (AAAA-MM-DD, hora AR, ≤400 días) para las 3 bases: último ingreso (nologin),
  última carga (nodeposit) y "cargaron" (deposited = ≥1 carga DENTRO del rango, vía `win` de
  `_notifBatchDepositStats`). Con rango, los que nunca entraron NO entran. `audienceLabel` lo dice.
- **Endpoints** (prefijo **`/api/admin/cronograma`** — OJO `/api/admin/campaigns` ya existía para
  publicistas): `GET ?month=YYYY-MM` (lista del mes), `GET /:id` (con payload), `POST` ({name,
  payload, runAt | parts:[{runAt}]}; valida payload + estima la audiencia HOY y rechaza si queda
  vacía), `PUT /:id` (nombre, título, mensaje, notas, fechas de tandas no enviadas), `POST
  /:id/pause|resume|run-now|duplicate`, `DELETE /:id` (si nada salió se borra; si ya salió una
  tanda, cancela las pendientes y queda en el historial), `GET /api/admin/cronograma-report?month=`.
- **Comparativo (`cronograma-report`):** entran TODOS los NotifBatch del mes (programados o a
  mano). Por lote: avisados, les llegó (socket/push), canjearon, acreditados, usaron el bono
  (PromoBonus `lote` usados), **cargaron en 48 h** (clientes y $ reales, `Transaction` deposit sin
  payout_refund), conversión = cargaron/avisados, costo = bono $ + fichas, x = $ cargado / costo.
  Semanas por día del mes (1–7, 8–14, 15–21, 22–28, 29+). Recomendaciones heurísticas sobre lotes
  ≥30 destinatarios: REPETIR (top 3 conversión), REVISAR (≤ mitad de la mediana, ≥100 avisados),
  mejor franja horaria, mejor tipo de regalo, mejor segmento, mejor vs peor semana.
- **Panel (admin-sw v63 → v64):** en el formulario del lote, bloque "📅 Cuándo sale" (ahora /
  programar: fecha-hora AR, dividir en 1–12 tandas con una hora por tanda, sin tandas para código
  público) — el botón pasa a "📅 Programar" y manda `{name, payload, parts}` al cronograma. En
  el segmento: "hasta Y días (opc.)" y "o entre fechas" con hint. Sección nueva **📅 Cronograma**:
  calendario del mes (chips por tanda coloreados por estado, tocar un día filtra), lista de
  campañas con Editar / Pausar-Reanudar / Enviar ahora / Duplicar (pide fecha) / Eliminar, "ver
  lote" salta al historial, tarjeta de edición, y "📊 Comparativo del mes" (tabla por semana con
  🏆, totales, recomendaciones, detalle campaña por campaña).
- **Validado:** `node --check` OK (server.js, admin.js, admin-sw, modelo); tests puros de
  parseo de hora AR, estado derivado, reparto de 12.000 en 3×4.000 sin repetir, orden/validación
  de tandas, semana del mes. HTML balanceado. Sin runtime. **PROBAR en Render:** programar un
  lote de prueba a +2 min (1 tanda y 3 tandas), pausar/reanudar, duplicar, borrar; ver que el
  comparativo cargue con los lotes del mes.

## Sesión 2026-10-15

### 189. Tope PROPIO por lote: "100% hasta $X y el resto al Y%" configurable en cada lote (antes sólo el tope global del bono app)
- **Owner:** "que un lote con bono de 100% se pueda limitar ESE bono: hasta cierto monto carga
  automático y el resto carga otro bono; que funcione en la carga automática y en la manual, y
  que el bono quede como usado".
- **Antes (#172):** el % de todo lote automático usaba el tope GLOBAL (`Config['hgcashAppBonus']`
  firstCapARS/firstExcessPct, $5.000 / 20%). Ahora cada lote puede traer el suyo.
- **Modelos:** `NotifBatch.capARS` / `capExcessPct` y `PromoBonus.capARS` / `capExcessPct` (null =
  global; `capARS` 0 = sin tope; `capExcessPct` 0 = el excedente no recibe bono).
- **Backend:** `_loteCfgFor(src, globalCfg)` devuelve el tope efectivo (propio si lo tiene, si no
  el global). Lo usan los DOS hooks (`hgcashAutoCarga` y `/api/admin/deposit` → `_loteBonusAmount`
  y `_loteCapTxt`), `_giftLabelOf` (texto al cliente) y `capTxt` del cartel del agente.
  `claimAutoPromoPercent` devuelve `capARS/capExcessPct` del PromoBonus; `_activateBatchPromoBonus`
  los copia del lote; `POST /api/admin/notif-batches` los valida (0–100M / 0–200) sólo para % auto;
  si mandan sólo el % excedente, el tope se fija al global de hoy. El lote sigue marcándose USADO
  (scope first) o contando usos (scope all) como siempre.
- **Panel (admin-sw v62 → v63):** en el formulario del lote, con % automático, bloque "💰 Tope de
  ESTE bono: % completo hasta $ [ ] · % sobre lo que excede [ ]" con ejemplo calculado en vivo;
  vacío = global. El confirm y la fila del historial dicen "tope $X +Y% resto" / "sin tope".
- **Validado:** `node --check` OK; HTML 781/781; fórmula probada: global → $10.000 al 100% =
  $6.000; tope propio $20.000 + 10% → $30.000 = $21.000; cap 0 → $10.000; excedente 0% → $5.000;
  lote 50% con tope $8.000 → $10.000 = $4.400 (el excedente nunca supera el % del lote).
  Redeploy (back + panel). Paquete de réplica de lotes regenerado.

## Sesión 2026-10-14

### 188. Toda fecha/hora que se muestra o se carga usa SIEMPRE hora Argentina, sin importar el reloj de la PC o del teléfono
- **Owner:** "que tome siempre horario de ARGENTINA, no importa la hora de mi PC ni nada".
- **Auditoría:** `fmtFechaAR`, `fmtFechaHoraAR`, `formatDateTime`, `formatChatTime`,
  `getAdminDateLabel` y el chat de la PWA ya usaban `America/Argentina/Buenos_Aires`. Quedaban
  sueltos y se corrigieron:
  · **Panel:** "✅ Guardado hh:mm" de Config privada (2 lugares); nombre del CSV de usuarios; el
    mes del contador de notificaciones mensuales por usuario (`notifMonthlyCounts`); la fecha
    por defecto al cargar una historia de influencer y los componentes al editarla; y al GUARDAR
    una historia la fecha/hora se interpreta como ART (`-03:00`) en vez de la del navegador.
    admin-sw v61 → v62.
  · **PWA (`?v=74` + SW v74):** hora de los ganadores de la ruleta; en Reembolsos el "es lunes o
    martes" / "es día ≥ 7" y las ventanas de reclamo (mañana 00:00 / próximo lunes / día 7) se
    calculan con `getArgentinaDate()` (ambas fechas en el mismo "reloj ART").
- **Backend:** sin cambios (el server ya trabaja todo en ART: `_rouletteDateKeyART`,
  `_argMinuteOfDay`, `_artDayKey`, cierre diario, etc.).
- **Validado:** `node --check` OK (admin.js, admin-sw, roulette.js, refunds.js, SW). Redeploy
  (panel + PWA).

### 187. Historial de lotes: la hora de envío salía en el huso de la PC (en Tails = GMT), no en hora Argentina
- **Owner:** "dice 8:24 y en realidad se mandó a las 5:24; ¿error del agente o del horario?". Era la
  pantalla: la fila del lote formateaba `sentAt` sin `timeZone` (reloj del navegador; Tails corre en
  GMT → 20:34) mientras el detalle "canjeó 05:34" ya usaba `America/Argentina/Buenos_Aires`. El
  lote salió a las 17:34 ART. En una PC con hora argentina se veía bien.
- **Fix:** `loadNotifBatches` formatea con `timeZone: 'America/Argentina/Buenos_Aires'` (único
  formateador con hora sin huso que quedaba en admin.js). admin-sw v60 → v61.

### 186. 🔴 CAUSA CONFIRMADA del bono de lote que no se aplicó: el envío a 12k clientes tardó 81 min y el bono vencía 1 h después de CREAR el lote — ahora vence 1 h después de que el aviso LLEGA, y el motor manda 4 en paralelo
- **Logs de EB (perez1/perez2, 14/10):** lote "Prueba relámpago" (+100% auto, 1 h, TODOS =
  12.453) creado 20:34:27 UTC; las dos instancias terminaron a las 21:55 (≈0,5 s por destinatario:
  el push a FCM espera la respuesta). RoyalMicha541 recibió el push a las 21:39:13 y cargó a las
  21:44:24; su PromoBonus vencía a las 21:34:27 (`expiresAt` del LOTE = creación + 1 h) → el mensaje
  le dijo "válido por 1hs" con el bono ya muerto, y `claimAutoPromoPercent` no encontró nada. El
  historial lo muestra: "12.452 vencidos sin usar, 1 cargó".
- **Fix 1 (`_activateBatchPromoBonus`):** en modo 'window' el PromoBonus vence `validHours` desde
  la ACTIVACIÓN (= cuando el motor le manda el aviso a ese cliente), no desde la creación del lote.
  Modo 'code' sigue con `useHours` desde el canje (#173).
- **Fix 2 (motor):** tras cada aviso entregado, `NotifBatch.expiresAt` se extiende a `ahora +
  validHours` si era menor → el lote queda vigente hasta 1 h después del ÚLTIMO aviso (el canje por
  código y el reclamo de fichas de los últimos destinatarios no nacen vencidos; el historial no
  marca "vencido" un lote que todavía se está mandando).
- **Fix 3 (motor):** `NOTIF_BATCH_WORKERS = 4` workers en paralelo por instancia (el claim por
  destinatario ya era atómico; con 2 instancias son 8 envíos simultáneos → ~10 min para 12k).
- **Validado:** `node --check` OK. Sólo backend. Redeploy. **PROBAR:** lote por tiempo de 1 h a
  "todos" → en "Ver lote" cada destinatario vence ≈1 h después de SU aviso; el lote completa en
  minutos; un cliente que carga dentro de su hora recibe el % solo.
- Paquete de réplica de lotes regenerado (`_extract.py`).

### 185. Bono de lote que NO se aplica en la carga: ahora el agente ve el MOTIVO en una nota interna (antes fallaba en silencio)
- **Owner (capturas, RoyalMicha541):** lote +100% automático "válido por 1h" a las 18:39, carga
  hgcash de $4.100 a las 18:44 acreditada SIN el bono, sin ninguna nota; el agente lo dio a mano.
- **Diagnóstico de código:** `claimAutoPromoPercent` busca un PromoBonus `active`, no vencido,
  `autoApply:true` y dentro de la franja; si no lo encuentra devuelve `claimed:false` **sin log ni
  nota**, así que no se puede saber si venció, se usó, lo pisó otro bono (`_activateBatchPromoBonus`,
  `_activateRoulettePromoBonus` y las reglas de notificación hacen `updateMany active → expired`
  antes de crear el suyo) o quedó fuera de la franja horaria. Sin acceso a la DB de prod no se
  puede afirmar cuál fue en ese caso; "Ver lote" del panel lo muestra por destinatario (activo /
  cargó / venció sin usar / cancelado o reemplazado).
- **Fix:** `claimAutoPromoPercent` devuelve `reason` + `last {pct, label, stillActive}` cuando el
  cliente tuvo un bono de lote en las últimas 48 h y no aplica (usado / reemplazado o cancelado /
  vencido / modo agente / fuera de franja) y lo loguea `[promo-auto]`. La carga hgcash y la manual
  dejan la nota interna "ℹ️ El cliente tenía un bono de LOTE (+X%) pero NO se aplicó: <motivo>" con
  la sugerencia de darlo a mano si sigue vigente.
- **Validado:** `node --check` OK. Sólo backend. Redeploy.

### 184. Los avisos de un lote ya no llenan "Abiertos": el chat quieto se cierra solo al recibir el aviso
- **Owner (captura del panel en EB):** Abiertos lleno de chats cuyo único mensaje es el aviso del
  lote ("Exclusivo clientes de la app… +100% EXTRA…"); "que aparezcan cerrados".
- **Causa:** el motor del lote crea el `Message` del sistema pero no toca `ChatStatus`. Miles de
  chats están 'open' desde siempre (nunca se cerraron) con los mensajes viejos ya expirados por
  el TTL; el aviso les da un mensaje vivo y el filtro del #109 (sólo oculta chats SIN mensajes)
  los deja pasar.
- **Fix (server.js):** `_closeStaleChatForSystemNotice(userId, motivo)`: si el chat está 'open'
  y `ChatStatus.lastMessageAt` (que sólo actualizan los mensajes del cliente y de los agentes) es
  de hace más de 24 h, pasa a 'closed' con `closedBy: 'system (lote)'`. El motor lo llama tras
  crear el aviso (los tres tipos: %, fichas con reclamo, código). Un chat con charla reciente queda
  abierto. Si el cliente contesta, la reapertura automática de `send_message` lo devuelve a
  Abiertos. **One-shot al arrancar** (`migration_close_lote_chats_2026_10_14`): aplica la misma
  regla a los destinatarios de los lotes de los últimos 3 días, para limpiar lo que ya quedó.
- **Validado:** `node --check` OK. Sólo backend → sin bump. Redeploy. **PROBAR:** tras el deploy,
  en el log `[startup] #184 chats quietos cerrados tras avisos de lote: N`; Abiertos sin esos
  chats y en Cerrados con "system (lote)"; mandar un lote de prueba a una cuenta sin actividad →
  no aparece en Abiertos; que esa cuenta escriba → vuelve a Abiertos.

### 183. Fichas de lote por tiempo: SIEMPRE con reclamo — se eliminó el tilde "acreditar directo a todos"
- **Owner:** "que no se cargue directo en JUGAYGANA porque es pérdida de plata, solo que se
  reclame; y que en el detalle del lote aparezca quién reclamó y quién no".
- **Cambio:** `POST /api/admin/notif-batches` fija `claimRequired = true` para toda fichas en
  modo 'window' e ignora cualquier `directCredit` que llegue. Panel: se quitó el tilde "🚨
  Acreditar DIRECTO…" del bloque de fichas (ahora dice "💰 Las fichas se RECLAMAN (nunca se cargan
  directo)" y señala que en "Ver lote" se ve quién reclamó y quién no); `sendGiftBatch` ya no manda
  `directCredit` y el confirm sólo tiene la variante con reclamo. Guía ❓ actualizada.
  admin-sw v59 → v60.
- **Quién reclamó y quién no:** ya estaba desde #177 — fila del lote "💰 N acreditados ($X) · N sin
  reclamar" (o "no reclamaron (vencido)") y en 👥 Ver lote cada destinatario: "💰 acreditado dd/mm
  (lo reclamó)" / "🎁 sin reclamar todavía" / "⏰ no lo reclamó y venció (no se pagó)". Sin cambios.
- Fichas por CÓDIGO no cambian (se acreditan al canjear). Lotes viejos con `claimRequired:false` ya
  estaban acreditados; no se tocan.
- **Validado:** `node --check` OK (server.js, admin.js, admin-sw). Redeploy (back + panel). Docs:
  ARCHITECTURE y README del paquete de réplica de lotes actualizados.

## Sesión 2026-10-13

### 182. Webhook hgcash: con secreto en el panel, el de AWS (SSM) deja de valer (réplica PAUTANUEVAsantino #323)
- Owner: tras cambiar token + secreto a una cuenta hgcash nueva seguían entrando (y auto-cargándose)
  movimientos de la cuenta VIEJA: la firma se aceptaba con el secreto del panel O el de SSM.
- `_hgcashWebhookSecrets()`: si hay secreto en el panel → SOLO ese; sin secreto en el panel → el de
  SSM. Recuadro 🔐 del panel: "el de AWS ya NO se acepta". admin-sw bump.
- ⚠️ No cubre dos cuentas bajo el MISMO usuario/secreto de hgcash (falta filtro por CBU destino).
  Recomendado además: borrar la URL del webhook en el dashboard de la cuenta vieja.
- `node --check` (server.js, admin.js, admin-sw.js). **Back necesita redeploy.**

## Sesión 2026-10-07

### 181. hgcash desde el PANEL: credenciales cifradas (token + secreto) y reenvío de webhooks a otras páginas — espec #320/#326 del hermano aplicada tal cual
- **Owner:** aplicar `~/Documents/AUTOGIROXcompartido/docs/ESPEC-HGCASH-PANEL.md` bloque por
  bloque, sin duplicar lo que ya estuviera. **Acá no había nada de #320/#326**: se aplicaron
  los 6 bloques completos.
- **Adaptación única:** este repo no tiene `getPublicBaseUrl()` → se definió sobre
  `PUBLIC_BASE_URL` con default `https://autoreembolsos.com` (el dominio de ESTE clon). El header
  `X-Forwarded-By` del reenvío dice `autoreembolsos` (en el hermano dice `vipcargas`). Se
  conservó el guard extra del #117: además de la URL propia, nunca se reenvía al host del request.
- **`src/services/hgcashService.js`:** `setTokenOverride/getTokenSource/getToken` (panel >
  SSM), `getAccounts(withToken)` para probar un token antes de guardarlo; todas las llamadas ya
  usaban `getToken()`.
- **server.js:** bloque #320 (`_credKey/_credEncrypt/_credDecrypt` AES-256-GCM con clave
  derivada de JWT_SECRET; `_loadHgcashCredentials` al arrancar +8 s y cada 60 s;
  `_hgcashWebhookSecrets()`); el webhook valida la firma con cualquiera de los dos secretos y
  loguea el origen de los rechazos; bloque #326 reemplaza el fan-out viejo de una sola URL
  (`Config['hgcashFanout'].urls` hasta 5, cache 30 s, validación de URL https pública,
  estadísticas por destino, anti-círculo). Endpoints `GET/POST/DELETE /api/admin/hgcash/
  credentials` y `/fanout` (admin general). `GET /api/admin/hgcash/config` informa
  `secretConfigured` (panel o SSM) y `webhookFullUrl` con el dominio real.
- **Panel (admin-sw v57 → v58):** cards "🔐 Cuenta hgcash conectada (token y secreto)" y
  "🔁 Reenviar los avisos de hgcash a otras páginas" dentro de Banco automático; se cargan junto
  con la config. La línea de estado ya no muestra `https://vipcargas.com` fijo: usa
  `webhookFullUrl`.
- **Validado:** `node --check` OK (server.js, hgcashService.js, admin.js, admin-sw); HTML del
  panel 777/777 divs, ids únicos; rutas nuevas después de `authMiddleware` (L~16134 vs L3805).
  Redeploy (back + panel). **PROBAR en vivo:** ver pruebas 1-3 de la espec (token inválido
  rechazado / válido lista la cuenta; carga real con la cuenta nueva; reenvío OK en la card).

## Sesión 2026-10-06

### 180. Ruleta diaria en el panel: los premios en BONO también cuentan — cuántos salieron, cuántos lo USARON en una carga y cuántos lo dejaron vencer
- **Owner:** "que en ruleta diaria diga también cuántos reclaman la del bono, y cuántos de esos
  RECLAMAN ese bono y cuántos no; ahora sólo aparece el detalle de los que ganan $ saldo real".
- **Causa:** desde #164 la ruleta puede dar `bonus_pct` (% en la próxima carga, PromoBonus
  `sourceRuleCode:'ruleta'`), pero `/api/admin/roulette/stats` contaba "ganadores" sólo con
  `prizeARS > 0` y el desglose por premio agrupaba por `$` → los bonos salían como "SIN PREMIO".
- **Backend:** `stats`: `winners`/`winnersTotal` incluyen `prizeKind:'bonus_pct'`; nuevos
  `moneyWinners(Total)` y `bonusWinners(Total)`; `byPrize` agrupa por `{kind, ars, pct}`; bloque
  `bonus` = { total, used, active, expired, failed, usedBonusARS, usedCargaARS, byPct, byDay }
  cruzando los giros con bono contra su PromoBonus (used = `status used` o `usesCount>0`; active =
  vigente; expired = venció sin usar; failed = sin PromoBonus y giro no acreditado); `byDay` suma
  `bonusUsed`/`bonusExpired`. `history`: cada giro con bono trae `bonusOutcome`, `bonusExpiresAt`,
  `bonusUsedAt`, `bonusUsesTotal`, `bonusCargaMonto`.
- **Panel (admin-sw v55 → v56):** tile Ganadores dice "N en $ · N en bono"; tile nuevo "🎁 Premios
  en BONO": salieron / ✅ lo usaron (%) / ⏳ activos / ⏰ vencidos sin usar / ❌ fallidos + "cargaron
  $X y se llevaron $Y de bono". Tabla por día con columnas En $ / En bono / Bono usado / Bono
  vencido. Chips por premio: "🎁 +X% bono · N veces · usados/activos/vencidos". Historial: el
  estado de un giro con bono pasa a ser ✅ USÓ EL BONO $X / ⏳ BONO ACTIVO (vence…) / ⏰ VENCIÓ SIN
  USAR / ❌ NO SE ACTIVÓ.
- **Formato final (captura del hermano, owner mismo día; admin-sw v57):** tiles "% EXTRA
  APLICADOS: <usados> / <ganados> ganados · <vencidos> vencidos" y "$ BONO POR % EXTRA: $X"
  (con "sobre $Y cargados con el bono"); tabla por día con columnas "% aplic./ganados" (usados /
  ganados, entre paréntesis los vencidos) y "$ Bono %" (`byDay.bonusUsedARS`, nuevo en stats);
  historial: Premio "10% EXTRA", Estado "🎁 % PENDIENTE / ✅ % APLICADO / ⏰ % VENCIDO / ❌ NO SE
  ACTIVÓ" y en la columna de acción el texto "se aplica en su próxima carga · vence dd/mm hh:mm"
  / "aplicado el … · carga $X · bono $Y" / "venció sin usar el …".
- **Validado:** `node --check` OK (server.js, admin.js, admin-sw). Sin rutas nuevas. Redeploy
  (back + panel).

### 179. Ruleta diaria SOLO para clientes con X cargas en X días — editable desde RULETA DIARIA en el panel
- **Owner:** "que la ruleta diaria solo esté activa si tiene x cargas en x días, y que esos x se
  puedan modificar desde RULETA DIARIA en el panel".
- **Antes:** existía un gate fijo en código ("más de 10 cargas en 30 días", owner 2026-06-24) que
  se APAGÓ el 2026-08-20 (`ROULETTE_ACTIVE_GATE_DISABLED = true`). Ahora vuelve, configurable.
- **Backend (server.js, junto a la ruleta):** `Config['rouletteGate']` = { enabled, minDeposits,
  days } (defaults: ON, **10 cargas en 30 días**; cache 30 s, `getRouletteGateConfig`).
  `_rouletteIsActiveClient` cuenta cargas REALES (`type:'deposit'`, `status:'completed'`,
  `metadata.source` fuera de `referralTiers.NON_BANK_SOURCES` — misma lista que referidos; antes la
  lista era más corta y no filtraba status) y devuelve `{active: count >= minDeposits, count, cfg}`
  (antes era "más de"). Fail-open ante error de DB. `GET /api/roulette/status` suma `minCargas`,
  `gateDays`, `gateEnabled`, `cargasCount`; `POST /api/roulette/spin` rechaza con 403 `needsActive`
  + esos campos y el mensaje "necesitás N cargas en los últimos D días (llevás K)". Nuevos
  `GET/PUT /api/admin/roulette/gate` (solo admin general; valida 1–1000 cargas y 1–365 días;
  invalida el cache). Se eliminaron las constantes viejas.
- **Panel (admin-sw v54 → v55):** card "🎯 QUIÉN PUEDE GIRAR — cargas mínimas" debajo del budget:
  tilde "Exigir cargas" + "al menos [X] cargas en los últimos [N] días" + Guardar + estado. El texto
  del budget ya no dice "ya no pide mínimo de cargas". Se carga junto con el budget al abrir la
  sección.
- **PWA (`?v=73` + SW v73, `roulette.js`):** si tiene la app pero no llega al mínimo, la card del
  home NO se oculta: se ve "🔒 RULETA · Faltan N cargas" (gris) y al tocarla abre el modal
  "Ruleta bloqueada: necesitás X cargas en los últimos N días · llevás K · te faltan N" con botón
  "💳 CARGAR AHORA" (abre el CBU). Si el server rechaza el giro con `needsActive`, mismo modal.
  Sin app instalada sigue oculta como siempre. `VIP.roulette.showLocked` nuevo.
- **Ojo:** con el default (10 en 30 días) la ruleta se bloquea para casi todos apenas se deploya.
  **Operativo:** entrar a 🎰 Ruleta diaria y poner los números que quiera el owner (o apagar el
  tilde) ANTES o inmediatamente después del deploy.
- **Validado:** `node --check` OK (server.js, admin.js, admin-sw, roulette.js, SW); HTML del panel
  y de la PWA balanceados; rutas nuevas junto a las de la ruleta (después de authMiddleware).
  Redeploy (back + panel + PWA). **PROBAR:** panel → guardar "2 cargas en 7 días" → cuenta de
  prueba con 1 carga: card 🔒 "Faltan 1 carga", modal con botón cargar; después de la 2ª carga la
  ruleta vuelve a girar.

### 178. Paquete de réplica COMPLETO del sistema de referidos (#168→#175) para otro repo JUGAYGANA (`docs/replicas/referidos-jugaygana/`)
- **Owner:** "me pasás para copiar y pegar para mandar a otra IA de otra repo todo lo que
  implementaste de referidos; la otra repo está como cuando arrancamos, quiero implementar igual
  todo lo nuevo".
- Mismo formato que el de lotes (#176/#177): script `_extract.py` por marcadores que copia los
  archivos completos (`referralRate.js`, `referralTierService.js`, `ReferralMilestoneClaim.js`,
  `referralCalculationService.js`, `referralController.js`, `referralRoutes.js`, las 2 imágenes del
  popup) y extrae los fragmentos de server.js (requires, `/linkreferido`, carga del % plano,
  `/api/admin/referral-rate`, bloque "#168 REFERIDOS" entero), del panel (card del % en COMANDOS,
  sección Referidos completa, bloque "PANEL DE REFERIDOS - ADMIN" de admin.js + config de
  niveles/%) y de la PWA (CSS, campo del registro, card del home, popup, modal, bloque de ui.js,
  exports, hooks de app.js y auth.js). `README.md` con qué trae (#168 visibles, #169 % plano,
  #170 chooser, #171 niveles anti-estafa + netwin, #174 actividad, #175 ranking + netwin por
  referido), tabla de pegado, dependencias a verificar (incluido el formato `epoch_s` de #148),
  reglas que no se pierden, el prompt para la otra IA y la prueba en vivo. Todos los `.js` pasan
  `node --check`.
- **Corrección del owner (mismo día):** el destino NO es JUGAYGANA, es el hermano con **1girox**
  (tiene netwin y todo lo mismo, con otra API). El README pasa a tener la tabla "⚠️ OTRA PLATAFORMA:
  qué se copia tal cual y qué se ADAPTA" (lo único dependiente de la plataforma es la lectura del
  netwin: `_referralNetwinMonth` del bloque #168 y el cálculo mensual; el resto es Mongo + front) y
  el prompt dice explícitamente que reescriba eso con la función de netwin girox que el hermano ya
  usa, sin copiar nada que mencione jugaygana/royalty-statistics/jugayganaUserId. El fix #148
  (epoch_s) no aplica allá.
- Sin cambios de código en este repo.

## Sesión 2026-10-03

### 177. Fichas de lote POR TIEMPO con RECLAMO: no se acredita a todos al enviar, cada cliente toca "🎁 RECLAMAR" y recién ahí se le carga (sólo se paga a los que vuelven)
- **Owner:** "cuando un lote sea regalo de saldo, que no se acredite a todos automáticamente sino
  que tengan que reclamarlo; al cargarle a todos es pérdida de plata en gente que después no va a
  jugar, cada carga cuesta dinero. Que el cliente lo reclame ahí mismo, práctico, y si reclama que
  se cargue automático como bono".
- **Modelo:** `NotifBatch.claimRequired` (Boolean, default false para lotes viejos). `POST
  /api/admin/notif-batches` lo setea `true` para fichas en modo 'window' salvo `directCredit:true`
  (tilde del panel); esos recipients nacen con `claimedAt:null`.
- **Motor (`_processOneNotifBatch`):** con `claimRequired` NO acredita ni crea PromoBonus: sólo
  manda el mensaje (`_notifBatchChatContent`: "Tenés $X esperándote, tocá RECLAMAR… tenés Nhs") y el
  push (`data.giftClaim = batchId`). El `else if` del % por tiempo ahora excluye `giftType fixed`.
- **Helper compartido `_notifBatchFichasAfterClaim(uDoc, batch, {via})`:** lo que antes estaba
  inline en el canje por código (acreditar en JUGAYGANA, marcar `creditedAt`, mensaje al cliente,
  nota interna, liberar la reserva si falló limpio / NO liberar + alertar si fue ambiguo #151). Lo
  usan `_tryClaimNotifBatchCode` (via 'code', textos iguales que antes) y el reclamo nuevo.
- **Endpoints del cliente:** `GET /api/gift/pending` (lotes con `claimRequired`, fichas, vigentes,
  donde el usuario está con `claimedAt:null`; hasta 5) y `POST /api/gift/claim {batchId}`
  (reserva atómica `claimedAt null → ahora` con `expiresAt > now`, después el helper; 400 "ya
  reclamaste" / "no es para tu cuenta" / "venció").
- **Historial del panel:** `GET /api/admin/notif-batches` suma `claimRequired` y `credited`; la
  fila de fichas dice "💰 N acreditados ($X) · N sin reclamar" (o "no reclamaron (vencido)") y
  "🎁 con reclamo" / "directo". El detalle (`/:id`) devuelve por destinatario `giftOutcome`
  (credited | pending_claim | expired_unclaimed) y `summary.{acreditados, sinReclamar,
  vencidosSinReclamar, fichasTotal}`; cada fila: "💰 acreditado dd/mm (lo reclamó)" / "🎁 sin
  reclamar todavía" / "⏰ no lo reclamó y venció (no se pagó)".
- **Panel (admin-sw v53 → v54):** con Fichas + Por tiempo aparece el bloque dorado "💰 Fichas con
  RECLAMO (recomendado)" con el tilde "🚨 Acreditar DIRECTO a todos al enviar" (apagado por
  default); el confirm del envío explica que no se acredita nada hasta que reclamen y el máximo
  posible. El radio dice "Fichas (el cliente las reclama con un botón)"; guía ❓ actualizada.
- **PWA (`?v=72` + SW v72):** `promobonus.js` pide `/api/gift/pending` junto con el bono vigente
  (al cargar, al volver a primer plano, cada 2 min y al llegar un mensaje del sistema por socket)
  y pinta la card dorada "🎁 ¡Tenés $X en fichas de regalo! · RECLAMAR" en el home
  (`#giftClaimCard`) y arriba del input del modal 🎁 (`#giftPendingBox`, `renderPending`).
  `VIP.promoBonus.claim(batchId, btn)` → POST → "✅ ¡Listo! Tus $X ya están acreditados", refresca
  el saldo (`VIP.ui.syncBalance`, ahora exportado) y saca la card. Errores en la misma card.
- **Paquete de réplica (#176) regenerado** con esto adentro, ahora por script
  (`docs/replicas/lotes-jugaygana/_extract.py`, marcadores en vez de números de línea).
- **Validado:** `node --check` OK (server.js, modelo, admin.js, admin-sw, promobonus.js, ui.js,
  socket.js, SW); HTML del panel 763/763 y de la PWA 391/391 divs, ids únicos; las rutas nuevas
  van después de `/api/gift-code/claim` (sin TDZ). Redeploy (back + panel + PWA). **PROBAR:** ver
  prueba 8 del README del paquete.

## Sesión 2026-10-02

### 176. Paquete de réplica COMPLETO del sistema de lotes con regalo para otro repo JUGAYGANA (`docs/replicas/lotes-jugaygana/`)
- **Owner:** "me pasás para copiar y pegar el sistema de notificaciones por lote, que quiero
  implementarlo en un repo que tiene JUGAYGANA".
- A diferencia de los paquetes anteriores (patches de un cambio puntual para el hermano girox),
  éste trae el **código actual completo extraído tal cual** (commit `fd653ca`), ya que el destino
  también opera sobre JUGAYGANA: `models-NotifBatch.js`, `models-PromoBonus.js`,
  `server-01-tope-lote.js` (config hgcashAppBonus + `_loteBonusAmount`/`_loteCapTxt`),
  `server-02-promo-bonus-endpoints.js`, `server-03-lotes-block.js` (bloque entero, 1.150 líneas:
  franja, claim/revert/settle, audiencias, motor de envío, canje, 5 rutas),
  `server-04-hooks-cargas.md` (fragmentos de `/api/admin/deposit` y `hgcashAutoCarga` con el
  contrato de un solo bono automático), `server-05-dependencias-helpers.js` (sendPushIfOffline,
  renderSystemCommand, _alertMoneyAmbiguous, _emitAdminOnlyChatNote, _rouletteHasAppInstalled),
  `panel-index.html.part`, `panel-admin.js.part`, `pwa-index.html.part`, `pwa-ui.js.part`,
  `pwa-promobonus.js`, y `README.md` con tabla de pegado, dependencias a verificar, reglas de
  plata, trampas (TDZ, hora ART, vencimiento lazy, onclick inline) y el prompt para el asistente
  del otro repo + prueba en vivo. Todos los `.js` del paquete pasan `node --check`.
- Sin cambios de código en este repo.

## Sesión 2026-09-30

### 175. Ranking de MEJORES REFERIDORES + netwin de CADA REFERIDO dentro del detalle (en vivo y calculado)
- **Owner:** "ver una lista de los mejores referidores y ver dentro de esos referidores a sus
  referidos y cuánto netwin tiene cada referido".
- **Backend:**
  · `GET /api/referrals/admin/activity` (#174) suma por referidor `netwinHist` / `commissionHist`
    (Σ `totalOwnerRevenue` y Σ pagado+pendiente de ReferralCommission, todos los períodos),
    `netwinCurrent` (el del período en curso si ya se calculó) y `referredWithNetwin`.
  · `GET /api/referrals/admin/users/:id`: cada referido trae `netwinHist`, `commissionHist`,
    `periodsCalculated`, `lastPeriodCalculated` (aggregate de ReferralCommission por
    `referredUserId`); la lista va ordenada por netwin calculado; `activity` suma `netwinHist` y
    `commissionHist` del referidor.
  · **Nuevo `GET /api/admin/referrals/:userId/netwin`** (server.js, junto a milestones-config;
    admin): netwin del MES EN VIVO por referido, misma fuente y cache de 15 min que el tablero
    del cliente (`_referralNetwinMonth` → royalty-statistics), sólo referidos con cargas reales,
    concurrencia 4, tope 80. Devuelve `referrals[{userId, username, netwinMonth (null = no se
    pudo leer), commissionMonth}]`, `totals {netwinMonth, commissionMonth, partial, skipped}`,
    `pct/rate/mode/active` del referidor. Va separado del detalle para que el detalle cargue al
    instante aunque JUGAYGANA esté lento.
- **Panel (admin-sw v52 → v53):** card "🏆 Mejores referidores" (debajo de Actividad) con
  selector de orden (activos / netwin generado / comisión / plata cargada / referidos / nuevos
  30 d) y top 10/20/50/todos; columnas referidos, con carga, activos, nivel, cargado, netwin
  generado (+ "mes actual (calc.)" si existe), comisión, nuevos 30 d, botón "👥 Ver referidos".
  En el detalle del referidor la tabla de referidos suma **Netwin mes** (en vivo, se rellena
  después con `loadReferralDetailNetwin`; "sin dato" si JUGAYGANA no respondió), **Com. mes**
  (netwin × % actual) y **Netwin calc.** (histórico, con la comisión debajo); arriba una línea
  con el netwin total del mes y la comisión estimada, y una card "NETWIN GENERADO (CALC.)".
  Si el admin abre otro referidor antes de que llegue el netwin, la respuesta vieja se descarta.
- **Validado:** `node --check` OK (server.js, controller, admin.js, admin-sw); HTML 760/760 divs,
  ids únicos; ruta nueva en L~16880 (después de authMiddleware L3685 → sin TDZ). Redeploy (back +
  panel). **PROBAR:** Referidos → ranking ordena al cambiar el selector; "Ver referidos" → la
  tabla muestra "cargando…" en Netwin mes y se rellena en unos segundos; con un referido sin
  carga muestra "—".

### 174. Referidos en el panel: ACTIVIDAD y EVOLUCIÓN (cuántos hay, cuántos activos, nuevos 7/30 días, mes a mes) — antes sólo se veía la plata a pagar
- **Owner:** "no se ve si hay gente activa, si van subiendo los referidos; solo se ve al final
  del mes cuánto hay que pagar, pero no cuántos son, si hay muchos nuevos, si hay mejora o no".
- **Backend:** `GET /api/referrals/admin/activity?months=6` (1–24; admin general;
  `referralController.adminGetReferralActivity`, ruta en `referralRoutes.js`). Sale de la base
  propia (User con `referredByUserId` + Transaction deposit reales sin regalos —mismo
  `NON_BANK_SOURCES` del nivel— + ReferralCommission/ReferralPayout); NO consulta JUGAYGANA, así
  que responde al instante. Devuelve: `totals` (referidos, con carga, activos = cargas
  acumuladas ≥ `minChargedARS`, sin carga, bloqueados, referidores, con ≥1 activo, con nivel
  > 0%, distribución por nivel, $ cargado), `windows.last7/last30` (referidos nuevos, primeras
  cargas, $ y cantidad de cargas: ahora vs. la ventana anterior con % de variación), `daily[30]`,
  `trend` (up si nuevos + 2×primeras cargas de 30 d ≥ +15% vs los 30 anteriores; down ≤ −15%;
  flat; none sin actividad en 60 d), `monthly[]` (referidos nuevos, referidores nuevos = primer
  referido en el mes, primeras cargas, referidos distintos que cargaron, $ cargado, con netwin y
  comisión pagada+pendiente del cálculo, pagado; variación vs mes anterior), `referrers[]` (por
  referidor: referidos, con carga, activos, nuevos 30 d, último referido, $ cargado, % de hoy
  por `levelForCount` / override / plano, próximo nivel) y `movers[]` (top 10 por nuevos 30 d).
  Día argentino = UTC-3 fijo (`_artDayKey`; en Mongo `$dateToString` sobre `timestamp − 3 h`).
  `GET /api/referrals/admin/users/:id` suma por referido `charges / totalCharged / lastChargeAt /
  qualified` (vía `referralTierService.depositsByReferred`) y `activity` {active, charged,
  totalCharged, pct, mode, nextTier}.
- **Panel (admin-sw v51 → v52):** card nueva "📈 Actividad y evolución de los referidos" arriba
  de Cálculo y Pago: veredicto (📈 hay mejora / ➡️ sin cambios / 📉 bajó / 💤 sin actividad) con
  los números de 30 d, tiles (totales, con carga, activos, nunca cargaron, referidores, con nivel,
  $ cargado), dos cuadros 7 d y 30 d vs. anterior con ▲/▼ %, barras por día (referidos nuevos y
  primeras cargas, CSS puro), tabla mes a mes (selector 3/6/12 meses), chips por nivel y
  "quiénes trajeron gente" (clic → detalle). La tabla 👑 Referidores suma columnas **Con carga /
  Activos / Nivel (con "faltan N p/ X%") / Nuevos 30d / Último ref.** y filtros "⭐ Con activos" y
  "🚀 Nuevos 30d". El detalle del referidor muestra por referido ⭐ Activo / 💰 Cargó / Sin carga,
  cargas, total cargado y última carga, y arriba "NIVEL HOY" + "cargado por sus referidos". La
  card vieja "Referidores activos" pasa a decir "Referidores (con ≥1 referido)" (eso es lo que
  contaba).
- **Ojo:** "Comisión" y "Con netwin" del mes sólo existen para períodos que pasaron por Calcular;
  el resto de la card no depende del cálculo mensual. Los referidos viejos sin `referredAt` se
  fechan por `createdAt`.
- **Validado:** `node --check` OK (controller, rutas, admin.js, admin-sw); HTML del panel 756/756
  divs, 27/27 sections, ids únicos; helpers de fecha/variación probados a mano. Sin rutas nuevas
  en server.js (sin riesgo TDZ). Redeploy (back + panel). **PROBAR:** abrir Referidos → la card
  carga sola; cambiar meses; los filtros nuevos; "Ver detalle" de un referidor con cargas.
- **De paso:** CLAUDE.md decía que el remote era VIPCARGASANTINOactivo; este clon es
  `AUTOREEMBOLSOSjygactivo` (corregido).

## Sesión 2026-09-29

### 173. Lotes con código: el bono canjeado vence a las 24 h (editable) + resumen canjeó / cargó / venció
- **Owner:** "si un lote de bono es canjeado, que tenga máximo 24 hs para usarlo, si no queda
  vencido… y que diga de ese lote quién reclamó, quién cargó después con ese bono y quién
  venció a las 24 hs".
- **Backend:** `NotifBatch.useHours` (default 24, 1–168; el panel lo manda en `useHours`, solo
  aplica a modo código con %). `_activateBatchPromoBonus`: en modo `code` el PromoBonus vence a
  `canje + useHours` (antes: hasta que venciera el LOTE, que puede ser 7 días); en modo `window`
  sigue la vigencia del lote. El mensaje de canje dice "Válido hasta" con la fecha real del bono
  y la notificación del código aclara "una vez canjeado tenés Xhs para usarlo".
  `GET /api/admin/notif-batches` suma por lote `usados / activos / vencidos / bonoTotal`
  (aggregate sobre PromoBonus por `sourceRuleId`). `GET /api/admin/notif-batches/:id` vence en
  DB los bonos del lote que pasaron su plazo, devuelve por destinatario `outcome`
  (used | active | expired | cancelled), `bonusExpiresAt`, `usedAt`, `cargaMonto`,
  `usesTotalBonus`, y un `summary` { canjearon, usaron, activos, vencidos, cancelados, bonoTotal }.
- **Panel (admin-sw v51):** campo "⏱ Horas para usarlo tras canjear" (visible con código + %);
  la fila del lote muestra "N cargaron ($X) · N activos · N vencidos sin usar · ⏱ 24hs para usar";
  "Ver lote" arranca con el resumen y cada fila dice "canjeó dd/mm hh:mm · cargó con el bono
  (carga $X · bono $Y · quién lo aplicó) / activo · vence … / venció sin usar / cancelado".
- **Ojo:** el vencimiento de PromoBonus es lazy (se marca 'expired' al consultarlo); el detalle
  del lote lo fuerza. Los lotes viejos sin `useHours` se comportan como 24 h en canjes nuevos.
- **Réplica para el hermano (1girox):** `docs/replicas/README-2026-09-29-lotes.md` + patch
  `2026-09-29-lotes-tope-24h-resumen.patch` (prompt listo para pegar, cubre #172 y #173).

### 172. El % de LOTE respeta el tope del bono app (100% hasta $5.000 + 20% del resto) · franja horaria con minuto final inclusive
- **Owner:** probó un lote 100% automático con una carga > $10.000 y el sistema dio el 100% de
  TODO ($10.000 de bono) en vez de limitar como el bono app (#164).
- **Fix (server.js):** `_loteBonusAmount(amount, pct, cfg)` = `min(carga, firstCapARS) × pct%`
  + `excedente × min(pct, firstExcessPct)%`, con el MISMO `Config['hgcashAppBonus']` del bono
  app (editable en el panel: tope y % excedente; tope 0 = sin tope). Se usa en la carga manual
  (`_lc`) y en la hgcash (`_lcH`). Ej.: 100% y $10.000 → $6.000; 50% y $10.000 → $3.500;
  20% → 20% de todo (el tope no lo afecta). `_loteCapTxt(pct)` agrega "(100% hasta $5.000, el
  resto al 20%)" en la nota interna, en el texto del regalo al cliente (`_giftLabelOf`, sólo %
  automático) y en el cartel del panel (`capTxt` en `GET /api/admin/promo-bonus`, admin-sw v50).
  `getHgcashAppBonusConfig` deja la última config en `_hgcashAppBonusCfgCache` para textos sync.
  El % en modo AGENTE (cartel verde) no se toca: el agente escribe el bonus a mano.
- **Lotes cortos:** la vigencia mínima sigue en 1 h (panel y backend). Lo que sí cambió:
  `_inDailyWindow` ahora incluye el minuto HASTA ("de 18:50 a 18:52" vale todo el 18:52; antes
  cortaba al empezar el 18:52). Y el canje por código de un lote con lista de destinatarios,
  cuando el usuario NO está en la lista, ya no dice "código no válido" sino "Este código no es
  para tu cuenta: el lote se envió a otros usuarios" (era la causa más probable de las pruebas
  con otra cuenta). La hora de la franja es ART (`_argMinuteOfDay`), no la del reloj de Tails (GMT).

### 171. Premios por referidos en PLATA → NIVELES de % de comisión según referidos activos (anti-estafa)
- **Owner:** "3 × 3 es 9 mil y se puede retirar 10 mil": con los hitos de #168 (3 referidos que
  cargaron $3.000 → $10.000 en fichas) alguien con 3 celulares ponía $9.000, cobraba $10.000 y
  retiraba todo. Decisión: nada de plata directa. El premio por cantidad de referidos activos
  es el **% de comisión sobre el netwin**: 3 activos → 1%, 5 → 2%, 10 → 3% (máximo). Sin pérdida
  real de los referidos no hay nada que cobrar, así que las cuentas falsas no generan premio.
- **Backend:** nuevo `src/services/referralTierService.js` (`getReferralTiersConfig` con cache
  60 s, `depositsByReferred`, `countActiveReferrals`, `levelForCount`, **`resolveReferralRate(user)`**
  → { rate, pct, mode: override|tiers|flat, active, tier, nextTier, missing, maxPct }).
  Prioridad: override por usuario > niveles (si enabled) > % plano `Config['referralRate']` (#169).
  `Config['referralMilestones']` pasa a { enabled, minChargedARS, basePct (0), tiers:[{count, pct}] };
  el formato viejo (amountARS) se ignora y caen los defaults.
  · `referralCalculationService`: la tasa del referidor sale de `resolveReferralRate` (1 aggregate
    por referidor) y queda grabada en `ReferralCommission.referralRate` como siempre.
  · `referralController.getMyReferralInfo` y `GET /api/referrals/dashboard`: idem. El dashboard
    devuelve `level` { enabled, mode, minChargedARS, basePct, active, pct, maxPct, tiers[{count,
    pct, reached, current}], currentTier, nextTier{count,pct,missing}, maxCount } en lugar de
    `milestones`. `POST /api/referrals/milestones/claim` → **410** (apps viejas cacheadas).
    `ReferralMilestoneClaim` se conserva sólo como historial.
  · `GET/POST /api/admin/referrals/milestones-config`: valida % 0–50, sin cantidades repetidas,
    % no decreciente, base ≤ primer nivel; invalida el cache al guardar.
- **PWA (`?v=70` + SW v70):** popup y header del modal dicen "Cobrá **hasta** el X%" (máximo del
  último nivel, `.referralRatePct`) y el header muestra "Tu % actual" (`.referralMyPct`). Tablero:
  bloque "🏆 TU NIVEL DE COMISIÓN" (% actual grande, cuántos faltan para el siguiente, barra,
  tiles por nivel con ⭐ actual / ✅ alcanzado / 🔒 te faltan N). Card del home: "cobrá hasta el
  X%", barra por activos, pasos con %, "Te faltan N para el Y%". Texto de invitación sin el %.
  Se eliminó `claimReferralMilestone`.
- **Panel (admin-sw v49):** card "🏆 Niveles de comisión por referidos activos" (activo/mínimo/%
  base + tabla cantidad → %). La card "🤝 Comisión de referidos" (#169) aclara que sólo rige con
  los niveles apagados.
- **Ojo:** la cantidad de referidos activos se cuenta al momento de calcular (cargas reales
  acumuladas ≥ mínimo, sin regalos), no por mes. Cambiar los niveles afecta el próximo cálculo
  mensual; las comisiones ya calculadas conservan su tasa.
- **Base de la comisión = NETWIN (owner, mismo día):** al revisar "¿es sobre el netwin real?" se
  vio que el tablero mostraba % × GGR (`total_ggr` de royalty-statistics = apuestas − premios)
  pero el cobro mensual (`referralCalculationService`) pagaba % × "owner revenue" (GGR ×
  `owner_commission` por proveedor, la parte del agente tras la regalía), o sea MENOS de lo
  prometido. Owner eligió pagar sobre el netwin. Cambio: `totalOwnerRevenue = max(0, totalGgr)`
  al parsear cada referido; el nombre del campo se conserva (ledger de payouts y delta
  incremental intactos), el breakdown por proveedor queda informativo. Rige desde el próximo
  cálculo (septiembre 2026 todavía no se pagó). El caché del netwin en el tablero queda en 15 min
  (owner: "es visual, el 1 cobran sobre lo que es").
- **Link de referido por dominio del request:** en Render el link salía con el dominio de
  producción. `_referralLinkFor(code, req)` (server.js) y `referralBaseUrl(req)` (controller)
  usan `PUBLIC_BASE_URL` si está seteada y, si no, el host del request (`x-forwarded-proto` +
  host, mismo criterio que `_publicBaseUrlFromRequest`). En Render NO hay que setear
  PUBLIC_BASE_URL (o el link vuelve a apuntar a prod); en EB queda como env property.
- **El link de referido abre el REGISTRO solo (video del owner):** si la URL de esta carga trae
  `?ref=` y no hay sesión, `app.js` abre `registerModal` a los 500 ms con el código fijo (respeta
  un welcome de publicista u otro modal ya abierto). Solo JS, sin bump.
- **Login sin scroll en iPhone (WhatsApp in-app):** con el bloque de referido + verificación de
  teléfono el recuadro ya no entra en la pantalla, y `.login-screen` tenía `min-height` dentro
  de un body `height:100dvh; overflow:hidden` → se cortaba abajo sin poder bajar. Ahora
  `.login-screen` es `height:100dvh; overflow-y:auto; align-items:flex-start` (el centrado lo
  hace el `margin:auto` de `.login-box`). `?v=71` + SW v71.

### 170. Botón "Invitar a tus amigos": copia el link y ofrece WhatsApp / Telegram / otras apps
- `shareReferralLink` (ui.js) ahora copia el link al portapapeles SIEMPRE y abre un chooser
  (hoja inferior) con: 💬 WhatsApp (`wa.me/?text=`), ✈️ Telegram (`t.me/share/url`),
  📤 Otras apps (`navigator.share`, solo si existe) y 📋 Copiar de nuevo. Mismo texto de
  invitación con el % real. Solo JS (sin bump de ?v).
- **Rediseño "más profesional" (owner, mismo día, commit `1e5be3f`):** tarjeta centrada
  (fondo #14062b, borde dorado fino, blur detrás), header con ícono 🔗 dorado + título
  "Invitá a tus amigos" + subtítulo con el % real + botón ✕; chip del link en monoespacio
  con "✓ Copiado" en verde; rótulo "ENVIAR POR" y filas uniformes con badge de color
  (logo SVG real de WhatsApp y Telegram, tomados del index.html), título + subtítulo y
  chevrón. Comportamiento igual (copia al abrir, wa.me / t.me/share/url, share nativo,
  copiar). Todo inline en ui.js, sin CSS nuevo en index.html → sigue sin bump de ?v.

### 169. Comisión de referidos 7% → 3%, editable en COMANDOS y reflejada en el popup
- **Owner:** bajar de 7% a 3% y que se pueda modificar desde el panel; si cambia, que
  cambie también el cartel del popup.
- **Backend:** `src/utils/referralRate.js` — `DEFAULT_REFERRAL_RATE` 0.03 +
  `setGlobalReferralRate/getGlobalReferralRate` (tasa global en memoria);
  `getReferralRateForUser` la usa (el override por usuario sigue mandando).
  `Config['referralRate'] = { rate }` se carga en `_loadAiConfigIntoService` (arranque +
  cada 60 s, multi-instancia). `GET/POST /api/admin/referral-rate` (admin general;
  `percent` 0–50). Aplica al cálculo mensual (`referralCalculationService`) y al tablero.
- **Panel:** COMANDOS → card "🤝 Comisión de referidos" (solo admin general). admin-sw v47 → v48.
- **PWA (`?v=69` + SW v69):** el arte del popup se partió en dos imágenes
  (`/img/referidos-promo-top.jpg` y `-bottom.jpg`) y el cartel "Cobrá el X% de la
  pérdida neta" es HTML con `.referralRatePct` → toma el % real del
  `/api/referrals/dashboard`. Todos los copys con % ya eran dinámicos; el fallback
  del front pasa a 3%.
- **Validado:** `node --check` OK. Redeploy (back + panel + PWA).

### 168. REFERIDOS VISIBLES (estrategia del encargado): popup al entrar, card en el home, tablero en vivo por referido, premios EXTRA por cantidad y link con dominio propio
- **Pedido (Telegram "Sector estrategias", 28/09):** los referidos estaban en una esquina
  (🤝 de la barra) y nadie los veía. Quieren: (1) popup tipo videojuego al abrir la app
  "INVITÁ A TUS AMIGOS · cobrá el 7% de la pérdida neta" con botón invitar y "mirá tu
  progreso"; (2) card en el home con barra de progreso 3/5/10 e INVITAR AHORA; (3) el
  menú de referidos sin el choclo de explicación arriba, solo el LINK (no el código),
  con tiles: referidos activos (los que cargaron), comisión acumulada (7% de la pérdida
  neta del mes, variable), pérdida neta (tocable → explica que sube y baja), total
  cargado; tabla MIS REFERIDOS (usuario, estado, cargado, pérdida neta, tu 7%, "se
  registró hace X"); progreso con premios EXTRA por cantidad de referidos que
  cargaron (3→$10.000, 5→$20.000, 10→$50.000), cobrables una vez, en fichas sin
  condiciones, en SU fecha (no la del reembolso mensual); (4) el registro por link
  con el código FIJO y no editable (un solo invitador).
- **Descubierto de paso:** el link de referido se armaba con
  `https://vipcargas.com/linkreferido` (dominio del hermano + ruta inexistente). Ahora
  sale de `PUBLIC_BASE_URL` (`/?ref=CODE`) y `GET /linkreferido` redirige por compat.
  `referralStatus:'active'` nunca se seteaba → "activos" ahora = referidos con ≥1 carga.
- **Backend (server.js, bloque "#168 REFERIDOS", antes de PAGOS AUTOMÁTICOS):**
  · `GET /api/referrals/dashboard`: link, % real, período, tiles, `referrals[]` (cargas y
    total por Transaction deposit sin regalos; NETWIN del mes por referido vía
    royalty-statistics con cache 15 min, concurrencia 4, tope 60; `commissionMonth` =
    % × max(0, netwin)), `milestones` (config + calificados + tiers con
    unlocked/claimed/claimable + `payWindowOpen`), históricos.
  · `POST /api/referrals/milestones/claim {count}`: calificados = referidos con cargas ≥
    `minChargedARS`; ventana desde `payDay`; reserva atómica en **`ReferralMilestoneClaim`**
    (índice único userId+count) → `creditUserBalance` → Transaction `bonus`
    `source:'referral_milestone'`; ambiguo → `verify` + 🛑; fallo → `failed` (re-reclamable).
  · `GET/POST /api/admin/referrals/milestones-config` (admin): `Config['referralMilestones']`
    = { enabled, minChargedARS (3000), payDay (15; 0 = cualquier día), tiers[] }.
- **PWA (`?v=65` + SW v65):** `#referralPromoModal` (1× por apertura, sessionStorage; no
  pisa otro modal abierto), `#referralHomeCard` (barra + hitos + INVITAR AHORA;
  `navigator.share` con fallback a copiar), modal de referidos re-hecho (render en
  `ui.js`: `renderReferralModal`, `renderReferralHomeCard`, `shareReferralLink`,
  `claimReferralMilestone`, `toggleReferralNetLossInfo`, `maybeShowReferralPromo`).
  Registro: `?ref=` se guarda 30 días (`localStorage vip_ref`), el campo queda readOnly
  con "Viniste invitado con este código" y tiene prioridad sobre la pauta.
- **Panel:** Referidos → card "🎁 Premios por cantidad de referidos" (activo, mínimo, día
  de cobro, hitos). admin-sw v46 → v47.
- **Validado:** `node --check` OK en todo; HTML balanceado. Redeploy (back + panel + PWA).
  Moneda: acá es $ (ARS); los mockups del encargado eran del hermano (Gs.).

## Sesión 2026-09-18

### 167. Cartel del BONO 100% con la regla completa (tope + % excedente + ejemplo + "lo aplica el sistema solo") en panel y en la app
- **Owner (captura del hermano):** que el cartel diga "BONO 100% PENDIENTE (instalar
  app) — El 100% aplica hasta $5.000 de carga; sobre lo que cargues de más te damos el
  20%. Ejemplo: cargás $10.000 → $6.000 de bono. Lo aplica el SISTEMA solo en su
  próxima carga (hgcash o manual, aunque cargues sin bono) y queda marcado como
  usado", y que el cliente lo vea igual de claro.
- **Panel:** cartel verde del chat con ese texto exacto, números desde la config
  (ejemplo = 2× el tope). admin-sw v45 → v46.
- **App:** `GET /api/install-bonus/status` devuelve `rules` {firstPct, firstCapARS,
  firstExcessPct, exampleAmount, exampleBonus}; `installbonus.js` pinta la regla con
  ejemplo en el cartel dorado (antes de reclamar) y en el verde "BONO ACTIVO" (que ya
  no dice "avisale al cajero": "se aplica SOLO cuando cargues"). Mensaje
  `/sys_install_bonus_100` (default + variables nuevas `${tope}`, `{pctExcedente}`,
  `${ejemploCarga}`, `${ejemploBono}`) explica lo mismo al desbloquear el cupón —
  si el owner ya lo editó en COMANDOS, queda el suyo. **`?v=64` + SW v64.**
- **Validado:** `node --check` OK. Redeploy (back + panel + PWA).

### 166. Registro con SMS OBLIGATORIO (un celular = una cuenta) — registro en 2 pasos, registro rápido sin SMS cerrado
- **Owner:** "activamos el SMS obligatorio para crear usuarios, que no sea opcional;
  al ser obligatorio el retiro ya va a estar verificado". Antes (decisión previa) el
  registro era solo usuario+contraseña y el SMS se ofrecía después; el registro rápido
  de pauta tampoco pedía SMS. Consecuencia conocida: una persona podía crear N cuentas
  sin verificar ninguna (no retiraba, pero cargaba y cobraba beneficios).
- **Backend:** `POST /api/auth/register` exige `phone` + `otpCode` (400
  `PHONE_REQUIRED` / `OTP_REQUIRED`); el OTP se valida y el número queda verificado
  al crear la cuenta; unicidad por `phoneKey` normalizada entre verificados (ya
  existía). `POST /api/auth/send-register-otp` rechaza números ya verificados por
  clave normalizada (antes comparaba el string exacto) con `PHONE_TAKEN`.
  `POST /api/auth/register-quick` responde **410** (cerrado; queda el código detrás de
  `ALLOW_QUICK_REGISTER=true` + flag en body por si se quisiera reabrir). La pauta se
  sigue atribuyendo por `campaignCode` en `/register` (ya era así en la PWA: nadie
  llamaba a register-quick).
- **PWA (`?v=63` + SW v63):** el modal Registrarse pasa a 2 pasos: usuario,
  contraseña, **celular con prefijo** (obligatorio), email/referido → "📱 Enviar
  código SMS" → paso 2 con el código de 6 dígitos, "Volver", "Reenviar código" y
  "✅ Confirmar y crear cuenta" (`handleRegisterDirect` → `send-register-otp`;
  `handleRegisterConfirm` → `/register` con phone+otpCode y la atribución).
  Copy: "Un celular = una cuenta… lista para cargar, jugar y retirar".
  `applyRegisterModalMode` siempre arranca en el paso 1.
- **Efectos:** las cuentas nuevas nacen con `phoneVerified:true` → retiran sin paso
  extra; el cartel "Verificá tu teléfono" solo queda para cuentas viejas. ⚠️ Los
  registros desde webviews de Meta/Instagram vuelven a depender de que llegue el
  SMS (motivo por el que se había sacado). Rate limits del OTP por IP sin cambios.
- **Validado:** `node --check` OK; HTML balanceado. Redeploy (back + PWA).

### 165. Bono app (100% primera carga) AUTOMÁTICO también en la carga MANUAL, marcado usado solo y corrección del bonus del agente
- **Owner:** "si entra por hgcash se da automático, pero si es manual quiero que
  también se dé automático y que marque usado solo; si el agente pone un bono
  distinto al que tenía que ser, se lo corrige, se marca usado y en interno se le
  explica".
- **`/api/admin/deposit`:** antes de acreditar el bonus, si el cliente tiene la app
  con notifs y `firstEnabled` y NO hay multicuenta por banco (#152): reserva atómica
  del cupón (pendiente → usado; o nunca reclamado + dispositivo libre → otorgado y
  usado, `installBonus100UsedBy = '<agente> (auto en carga manual)'`), calcula el
  bono con la misma fórmula que hgcash (`_hgcashFirstBonusAmount`: 100% hasta el
  tope + % del excedente) y **pisa el bonus del agente** (`bonus = esperado`). Si el
  crédito falla, la marca del cupón se revierte y una nota lo dice. Nota interna
  siempre: monto, fórmula desglosada, y "coincide / el agente había puesto $X → se
  corrigió / no habías puesto bonus → se aplicó solo. Cupón USADO". Transaction del
  bono con `metadata.source:'auto_app_bonus_manual'` y `agentBonus`. El lote
  automático no se suma (bonusRequested queda true). `_dupBankManual` se calcula
  una sola vez (antes solo si no había bonus).
- **Panel:** cartel BONO APP y aviso del modal Depositar dicen que se aplica solo en
  cualquier carga y que si se pone otro bonus el sistema lo corrige. admin-sw v44 → v45.
- No cambia: el 20% "todas las cargas" sigue siendo solo hgcash (#110).
- **Validado:** `node --check` OK. Redeploy (back + panel).

### 164. Bono 100% de primera carga con TOPE ($5.000) + 20% sobre el excedente · Ruleta con premios EDITABLES (dinero o bono % automático)
- **Pedido del owner:** (1) "si es un bono de 100%, ajustar el bono automático en las
  cargas hasta $5.000; más monto, que dé un 20% (automático)"; (2) que la ruleta
  diaria tenga premios modificables: bonos (que se carguen automático) o dinero, con
  sus porcentajes ajustables.
- **(1) Bono 100% con tope (`Config['hgcashAppBonus']`):** campos nuevos
  `firstCapARS` (default 5000; 0 = sin tope) y `firstExcessPct` (default 20).
  `_hgcashFirstBonusAmount(amount, cfg)` = min(monto, tope)×100% + (monto−tope)×20%.
  Ej.: $8.000 → $5.000 + $600 = $5.600, automático en la carga hgcash. Editable en
  COMANDOS → "🎁 Bonos automáticos hgcash" (tope + % excedente). El aviso interno
  del modal Depositar (#114) muestra la regla, y el cupón install-100 se consume con
  un bonus manual ≥ min(monto, tope) (antes ≥ monto). Interpretación tomada: el
  100% cubre hasta el tope y el resto de la MISMA carga va al 20% (no "20% en vez
  de 100%" para cargas grandes) — avisar si se quería lo otro.
- **(2) Ruleta con premios editables (`Config['roulettePrizes']`):** cada casillero
  `{ kind: money|bonus_pct|none, value, weight, emoji, label }` + `bonusDays`
  (vigencia del bono, default 7). Prob. = peso/Σpesos (se muestra en el panel).
  · **money** = fichas: se acreditan solas (igual que antes) y cuentan contra el
    tope diario (pacing fail-closed sin cambios).
  · **bonus_pct** = % en la PRÓXIMA carga: se crea un `PromoBonus` con
    `sourceRuleCode:'ruleta'`, `autoApply:true`, `applyScope:'first'` → se aplica
    solo en la carga manual sin bonus o hgcash vía `claimAutoPromoPercent` (mismo
    mecanismo del lote #149; exento del cap 30% de lectura como el lote) y queda
    usado. NO consume tope diario (no es plata hasta que carga). Nota interna al
    chat. `DailyRouletteSpin` + `prizeKind`, `prizePct`, `promoBonusId`;
    status `credited` al activar el bono; el reintento del panel re-activa el
    PromoBonus. Obligatorio un casillero "SIN PREMIO" (lo usa el tope para frenar).
  · Endpoints `GET/PUT /api/admin/roulette/prizes` (admin general; cache 30 s).
    `status`, `spin`, `recent-winners`, `claims-feed` y `test-spin` devuelven
    `prizeKind`/`prizePct`; sin config guardada rige la tabla vieja
    ($10.000/2.000/1.000/500/sin premio).
- **Panel:** card "🎁 PREMIOS DE LA RULETA" (tabla emoji/etiqueta/tipo/valor/peso/
  probabilidad + vigencia del bono) arriba del tope diario; simulación e historial
  muestran los bonos. admin-sw v42 → v43.
- **PWA (solo JS, sin bump de ?v):** ruleta muestra "🎁 +X% de BONO en tu PRÓXIMA
  carga · se aplica solo"; lista de ganadores y ticker del login idem.
- **Cartel verde "BONO APP" del chat** (pedido posterior del owner): ahora dice "100% en
  la próxima carga (hasta $5.000)" y explica cómo funciona con un ejemplo calculado
  con la config real (100% sobre los primeros $X + Y% del excedente; hgcash lo aplica
  solo / a mano poner ese bono y marcar usado). Lee la config del endpoint
  `app-bonus-hint` (cache 5 min en el panel). admin-sw v43 → v44.
- **Validado:** `node --check` OK (server.js, modelo, admin.js, admin-sw, roulette.js,
  app.js); HTML del panel balanceado. Redeploy (back + panel).

## Sesión 2026-09-16

### 163. Rangos de reembolso: mismo TOPE por rango, pero un % DISTINTO para diario / semanal / mensual
- **Pedido del owner:** "no puede ser que tenga el mismo porcentaje el diario con el
  semanal o el mensual; todos sus topes según el rango, pero que varíe el porcentaje
  de uno al otro; por ser oro no tener el 10% en los 3".
- **Config `Config['refundTiers']` (nuevo formato):** `{ bronce: { upTo, daily, weekly,
  monthly }, plata: { upTo, daily, weekly, monthly }, oro: { daily, weekly, monthly } }`.
  **Compat:** la config vieja `{percent}` se lee como los tres tipos con ese mismo %
  (`getRefundTiers` normaliza); `percent` sigue saliendo como alias = mensual.
  **Defaults sin cambio** (3/5/10 en los tres) → hasta que el owner edite, nada cambia.
- **Backend:** `computeRefundTier(loss, tiers, type)` devuelve el % de ESE tipo (+
  `pcts` con los tres); los 3 claims pasan su tipo; `/api/refunds/status` calcula
  cada potencial con su %, y `tier` trae `pcts` y `tiers.{bronce,plata,oro}.
  {daily,weekly,monthly}`; `POST /api/admin/refund-tiers` acepta `bronceDailyPct`,
  `bronceWeeklyPct`, …, `oroMonthlyPct` (y el viejo `broncePct` fija los tres) y
  **vacía el cache del status** (3 min) al guardar. Hechos del sistema para la IA
  describen los 3 % por rango.
- **Panel (COMANDOS → 🏅 Rangos):** tabla rango × (tope, diario %, semanal %,
  mensual %). admin-sw v41 → v42.
- **PWA:** badge "TU RANGO: 🥇 ORO · 5/8/10%", tabla de rangos y "MI MES" muestran los
  tres % por rango; los botones/tooltips ya usaban el % por tipo del status. Copys
  fijos "Bronce 3% · Plata 5% · Oro 10%" reemplazados por texto genérico (no quedan
  números hardcodeados). **`?v=62` + `CACHE_VERSION='v62'`** (HTML+JS).
- **Validado:** `node --check` OK en todo; HTML del panel balanceado. Redeploy (back +
  panel + PWA). **Operativo:** entrar a COMANDOS → Rangos y cargar los 9 porcentajes.

## Sesión 2026-09-15

### 162. Cierre marcaba "carga sin transferencia" aunque la transferencia SÍ quedó "cargada manual" + reintento automático de la auto-carga tras un 502 verificado
- **Captura del owner (ArgenMariana975, $8.000):** auto-carga falló con 502 (verificado
  "NO entró — se puede reintentar") → el agente cargó manual → nota "Transferencia
  hgcash marcada como CARGADA MANUAL" → y el cierre igual dijo "Carga de $8.000 …
  sin transferencia vinculada ni origen declarado".
- **Causa:** `hgcashConsumeOnManualDeposit` corría (fire-and-forget) ANTES del
  `Transaction.create` de la carga manual → su `Transaction.updateOne(metadata.
  movementId)` no encontraba la Transaction; el movimiento sí quedó con
  `transactionId`, pero el cierre solo miraba `metadata.movementId` y su fallback
  excluía movimientos con `transactionId` ya seteado → diferencia falsa.
- **Fix:** (1) el consumo corre DESPUÉS de crear la Transaction (await), solo si el
  agente no eligió movimiento; (2) el cierre reconoce el vínculo desde el lado del
  movimiento (`BankMovement.transactionId` = id de la carga) y persiste
  `metadata.movementId`; los cierres ya calculados se corrigen al recalcular.
  (3) **Reintento automático:** `hgcashHandleChargeFailure` reprograma en 90 s el
  match/carga del movimiento si no es terminal (3 intentos) — un 502 del proxy
  verificado como "no entró" ya no obliga a cargar a mano; claims atómicos → si un
  agente la cargó antes, el reintento no hace nada.
- **Validado:** `node --check` OK. Redeploy. Para la diferencia ya marcada del 15/09:
  🏦 Banco → Cierre → Recalcular (se limpia sola).

## Sesión 2026-09-14

> **Deploy a EB hecho por el owner el 2026-09-14 (~13:30 UTC)** con #155–#159 (bandeja del
> banco, aprendizaje con memoria, archivo masivo/cierre 24 h, fix compId, plata sin saldo
> previo). Proxy recargado a las 12:54 UTC. Verificado: `/api/health` ok.
> **Operativo pendiente:** 🏦 Banco → Pendientes → "🧹 Archivar todas…" (una vez) y asignar
> lo acumulado hoy; revisar en JUGAYGANA el reembolso de $151 a atofausto456.

### 161. 🔴 "Pagar con la API de hgcash no descuenta las fichas" — ShowUsers en 502 mientras DepositMoney anda: retiro por id guardado + la guardia #159 se relaja
- **Logs mm1/mm2 (14/09 13:00–13:48, proxy ya recargado):** `withdrawFromUser: no se pudo
  verificar <user> en JUGAYGANA: Status 502 de la API` en cada pago (`/payouts/:id/pay`
  → 400) y `⏸️ … no se pudo leer el saldo previo — NO se envía` en cargas/bonos/
  reembolsos (~25 en 45 min). Pero en el mismo lapso hubo **18 DepositMoney OK**: lo que
  falla es **ShowUsers** (lookup/saldo; respuesta grande → el proxy la corta con 502),
  no las operaciones de plata, que van por id.
- **Efecto del #159 (mío, de hoy):** al exigir el saldo previo, con ShowUsers caído
  bloqueaba TODA la plata (ruleta, bonos, reembolsos, cargas) aunque DepositMoney
  anduviera. Y los retiros siempre hacían lookup (sin bypass por id) → "no se pudo
  verificar el usuario".
- **Fix:** (1) `_readBalanceForVerify` con 3 intentos (0/1,5/3 s); (2) sin saldo previo
  **se envía igual** (log ⚠️; un envío que falle sin respuesta queda ambiguo, caso raro);
  (3) `withdrawFromUser(username, amount, desc, jugayganaUserId)` saltea el lookup con
  el id guardado (mismo bypass que depositToUser); (4) `_deductChipsAtConfirm`: si no se
  pudo leer el saldo pero hay id guardado, descuenta igual (la API rechaza con "not
  enough money" si no hay fondos → se trata como saldo insuficiente: aviso + cierre de
  chat); la respuesta JSON `success` del WithdrawMoney cuenta como confirmación cuando el
  saldo no se pudo leer ni antes ni después.
- **Corrección del owner (mismo día):** "que NO haga el pago si no se puede leer el
  saldo, capaz perdió el saldo que tenía cuando pidió el retiro" → se revirtió el punto
  (4): sin lectura de saldo el payout queda `failed` sin descontar ni pagar (como #124),
  aunque haya id guardado. Queda: bypass por id en `withdrawFromUser` (para cuando el
  saldo sí se lee), y la respuesta JSON `success` del WithdrawMoney cuenta como
  confirmación solo cuando falla la lectura de DESPUÉS (el saldo previo siempre se leyó).
- **Validado:** `node --check` OK. Redeploy. Mientras ShowUsers siga en 502: cargas,
  bonos y reembolsos salen; los retiros esperan a que se pueda leer el saldo.

### 160. Bandeja: "Archivar todas y arrancar de 0" cuenta TODO lo pendiente (antes solo lo de >24 h)
- El owner tenía ~2.500 pendientes y el banner solo ofrecía archivar las de más de
  24 h. Ahora `oldCount` = todo lo abierto hasta ahora (desde `startAt` si ya hubo
  un archivo) y el botón archiva todo y fija `startAt` = ahora. El confirm avisa que
  si hay transferencias reales de hoy sin cargar también se archivan (reabrir desde
  "Hoy"). admin-sw v40 → v41. Redeploy (back + panel).

### 159. Plata: sin saldo previo NO se envía (reintento seguro) + verificación por saldo de ~40 s — menos alertas 🛑 VERIFICAR con el proxy intermitente
- **Reporte del owner:** tras recargar el proxy (12:54 UTC) siguieron saliendo
  alertas "🛑 VERIFICAR PLATA — Reembolso $151 a @atofausto456" (12:59). Logs
  pl1/pl2: el 502 del proxy llegó al crédito Y a la lectura de saldo → ambiguo al
  instante. Son los puntos 1 y 2 de #154 que se habían dejado.
- **Fix (`jugaygana.js`):** (1) `creditUserBalance`/`depositToUser`/
  `withdrawFromUser`: si el saldo previo no se puede leer (JUGAYGANA/proxy caído
  en ese instante) **no se envía nada** y devuelven `{success:false,
  transient:true, error:'JUGAYGANA no responde… no se envió nada: reintentá'}` →
  los callers lo tratan como fallo normal (reembolso libera la reserva, hgcash
  reintenta, el agente ve un error claro) y NO hay alerta 🛑. (2)
  `_verifyMoneyByBalance`: 6 lecturas en ~40 s con espera creciente (antes 3 en
  8 s): un corte corto ya no deja la operación ambigua. Las alertas 🛑 quedan
  solo para el caso real: la plata se envió y no se pudo confirmar en 40 s.
- Costo: una carga manual puede tardar hasta ~45 s en devolver error cuando
  JUGAYGANA cae JUSTO después del envío (raro). Sin cambios en callers.
- **Validado:** `node --check` OK. Redeploy.

### 158. 🔴 INCIDENTE: "no funciona ruleta, ni cargar, ni retirar, solo mensajes" — DOS causas: proxy sin ancho de banda (402) + bug mío en hgcashAutoCarga (TDZ de compId)
- **Logs as1/as2 (14/09 03:00–12:33 UTC):**
  1. **PROXY AGOTADO.** Todos los logins a JUGAYGANA fallan: HTTP **402
     "Bandwidth limit reached. Please upgrade to continue using the proxy."**
     (~1.900 intentos fallidos, 0 exitosos en todo el día). Sin sesión: ruleta
     `credit FAIL … No hay sesión válida`, fueguito, bonos, sync de password,
     saldo (`/api/balance/live` 400), retiros y cargas. Es la 2ª vez (#99).
     **Operativo (owner): recargar/upgradear el plan del proxy (webshare) o
     cambiar `PROXY_URL` en EB.** Nada de código lo arregla. Sospecha: la ola de
     502 del 10/09 (#154) pudo ser el mismo proxy al borde del límite.
  2. **BUG MÍO (#155):** en el refactor de `hgcashAutoCarga` el reemplazo global
     `comprobante.id → compId` pisó también la propia definición:
     `const compId = comprobante ? compId : null` → `ReferenceError: Cannot
     access 'compId' before initialization` en CADA match ("match desde
     comprobante falló", ~15/h por instancia). Efecto: **ninguna auto-carga
     corrió desde el deploy de #155**; los movimientos quedaron `pending` (no
     se perdió plata: aparecen en 🏦 Banco → Pendientes para asignar). Fix: la
     línea correcta `const compId = comprobante ? comprobante.id : null`.
     Lección: tras un replace global, releer la definición de la variable.
- **Validado:** `node --check` OK. **Redeploy URGENTE** + recargar el proxy.
  Después del deploy: los pendientes acumulados se asignan desde la bandeja (o
  llegan solos si el cliente reenvía la foto). PROBAR: una foto nueva → auto-carga
  OK y sin "compId" en el log.

## Sesión 2026-09-11

### 157. Banco: archivo masivo de las ~30 mil pendientes viejas + cierre 24 h (gracia, arrastre, recálculo de D-2, hora configurable)
- **Owner:** (1) la bandeja muestra "más de 30 mil" pendientes de días anteriores
  que no se pueden borrar (son entrantes de hgcash de ANTES de que existiera el
  control, en `pending`/`no_match`); (2) el negocio es 24 h: nunca arranca en $0,
  un pago pedido 23:54 se paga 00:08, una transferencia de 23:58 se acredita
  00:05 → ¿cómo puede dar 0 el cierre?
- **(1) Archivo masivo:** `POST /api/admin/bank/movements/archive-old` (admin)
  marca `ignored` + `resolution:'archivado'` todo entrante abierto anterior a
  `before` (default ahora) y fija **`Config['bankcontrol'].startAt`** = inicio del
  control. Desde ahí la bandeja (tab Pendientes), el badge y el contador solo
  miran `createdAt >= startAt`. Banner rojo en Pendientes (admin) con el botón
  "🧹 Archivar todas y arrancar el control desde ahora"; el tray devuelve
  `oldCount`/`startAt`. Reversible movimiento por movimiento con `/reopen`.
- **(2) Cierre 24 h — el cierre NO cuenta caja desde cero, concilia FLUJOS del
  día; lo que cruza la medianoche se tolera así:**
  · **Gracia** (`bankcontrol.graceMinutes`, default 60): lo que entró en la
    última hora del día y sigue abierto (entrantes sin acreditar, pagos hgcash
    sin movimiento, salidas sin origen) NO es diferencia: va a
    `summary.arrastre` (listado en el panel y en Telegram como "⏭️ Arrastre a
    mañana").
  · **Recálculo automático de D-2**: el cron, antes de cerrar D-1, recalcula
    el día anterior (sin gracia) si tenía diferencias o arrastre → los vínculos
    que aparecieron después de las 00:00 lo limpian solos; Telegram informa
    "♻️ Recálculo del D-2: N → M diferencias".
  · **Hora configurable** (`closeHourART:closeMinute`, default **00:30**) para
    dejar pasar lo que se acredita justo después de medianoche. Editable en
    panel → 🏦 Banco → Cierre (fila ⏰, solo admin; `GET/POST /api/admin/bank/
    control`).
  · Pagos: se atribuyen por `paidAt` (y su descuento en JUGAYGANA cae en el
    mismo momento) → un retiro pedido 23:54 y pagado 00:08 es del día 2 en
    todos los cruces, coherente. El cajero se cruza por snapshots antes/después
    de las 00:00, sin depender de "saldo inicial $0".
- **Validado:** `node --check` OK; HTML balanceado. admin-sw v39 → v40. Redeploy.
  **Operativo:** tras el deploy, entrar a 🏦 Banco → Pendientes como admin →
  "🧹 Archivar todas…" una sola vez. Después la bandeja arranca limpia.

### 156. Aprendizaje diario de la auditoría: la IA repetía preguntas ya respondidas y propuestas rechazadas — memoria en el prompt + cupo GLOBAL por día + dedupe por similitud
- **Reporte del owner:** después de 1-2 semanas la IA "no aprende nada": sigue
  haciendo preguntas que ya contestó días antes y son demasiadas.
- **Causas (código de #146/#147):** (1) el prompt de `learnFromChats` recibía el
  doc, las reglas y los hechos, pero NO la lista de preguntas ya hechas: al
  responder una duda, el destilador la convertía en regla/contexto y la pregunta
  original se perdía → la IA la volvía a hacer con otras palabras; (2) lo
  RECHAZADO (❌ No) solo cambiaba `status` y nunca se le mostraba de nuevo → lo
  proponía al otro día; (3) el filtro de repetidos era exacto (minúsculas o 60
  chars dentro del doc): una reformulación pasaba como nueva; (4) el tope "6
  propuestas y 4 dudas" era POR TANDA: 300 chats en tandas de 15 = hasta 20
  llamadas × 10 ítems por día; (5) el historial se cortaba en 300 ítems, así que
  los rechazos viejos se borraban.
- **Fix (`_runAuditLearn` + `chatAuditAiService.learnFromChats`):** bloque
  MEMORIA en el prompt con TODO el historial (respondidas con la respuesta del
  dueño, rechazadas "no insistir", pendientes, ya incorporadas) e instrucción
  explícita de no repetir ni reformular; cupo GLOBAL por día (`learnMaxProposalsPerDay`
  6 / `learnMaxQuestionsPerDay` 4, editables en 🔐 Config privada → Auditoría →
  📚) que se pasa como "cupo restante" a cada tanda y corta las tandas cuando se
  llena; dedupe por similitud de palabras (`_learnSimilar`: normalización sin
  acentos, Jaccard ≥ 0,5 o contención ≥ 0,8, stop-words) contra historial + doc +
  reglas; historial guardado hasta 2000 ítems. admin-sw v38 → v39. **Limpieza de lo
  pendiente viejo:** `_learnAutoClosePending` cierra solas (`auto_closed`, con `dupOf`)
  las pendientes que repiten algo ya respondido/rechazado/incorporado — corre al abrir
  📚 en el panel y en cada análisis, así la lista se depura sola tras el deploy.
- **Validado:** `node --check` OK. Redeploy. **Esperable:** desde el primer
  análisis post-deploy, ninguna pregunta ya respondida/rechazada vuelve, y como
  mucho 6+4 ítems por día; cuando la base esté completa, "no hay nada nuevo".

### 155. 🏦 BANDEJA DEL BANCO en tiempo real + carga manual ANCLADA + BAJADAS + CIERRE DIARIO (control fino: ninguna carga de más ni de menos)
- **Pedido del owner:** hay cargas dobles y cargas que faltan (ej.: no matchea la
  foto, el agente carga manual, después llega el aviso del banco y se carga de
  nuevo). Quiere que el agente NO tenga el banco abierto: que vea por API TODAS
  las transferencias y que **todas queden asignadas a un usuario** (ninguna libre,
  ninguna carga sin transferencia); que lo que no coincida quede marcado como
  "otro banco" en el cierre; un **cierre diario automático** que cruce hgcash y
  JUGAYGANA y dé 0; y que diga también errores humanos (retiro sin descontar,
  etc.). Además: **bajadas** a un CBU externo (financiera) para que el banco no
  acumule capital, solo admin general o pagos, con registro de todas.
- **Causa raíz del ejemplo (código):** `hgcashConsumeOnManualDeposit` solo
  consumía movimientos YA matcheados al usuario; la carga manual no guardaba a
  qué movimiento/comprobante correspondía; el comprobante tampoco guardaba con
  qué carga se usó → sin vínculos en las dos direcciones no había forma de cerrar.
- **hgcash (docs.hg.cash, verificado):** NO hay endpoint para listar movimientos
  del ledger AR; solo webhooks "account movement", `GET /accounts` (+ balance) y
  cash-out. → la bandeja se alimenta por webhook y el cruce con hgcash es por
  SALDO de cuenta. **JUGAYGANA:** cada DepositMoney/WithdrawMoney/individual_bonus
  devuelve `parent_balance` (saldo del cajero, centavos) → se guarda por operación.
- **Modelos:** `BankMovement` + `chargeSource` (auto|assigned|manual_link|
  legacy_amount|legacy_name|close_link), `transactionId`, `assignedBy/At`,
  `resolution/resolutionNote/resolvedBy/At` (no_corresponde), `outKind`
  (payout|sweep|unknown), `payoutId`, `sweepId`; índice `{direction, matchStatus,
  createdAt}`. Nuevos: **`BankSweep`** (bajadas), **`DailyClose`** (cierre por
  día, diffs con `key` estable y marca resuelto), **`CashierSnapshot`** (saldo
  cajero + `opAmount` con signo por operación; TTL 120 d).
- **jugaygana.js:** `setCashierBalanceHook(fn)` + `_reportCashier` en los 3
  éxitos de plata (server.js guarda el CashierSnapshot; best-effort).
- **`hgcashAutoCarga({movement, comprobante, mode, assign})`:** el comprobante
  pasa a ser OPCIONAL. `assign={user, agent, agentRole, agentId, force}` = carga
  ASIGNADA desde la bandeja: mismo claim del movimiento (también toma
  needs_review/error/no_match), mismo candado por coelsa, misma red de seguridad
  (saltable con `force` si el agente confirma 2 transferencias reales), mismos
  bonos (app/lote) y anti-multicuenta; sin mínimo (el agente decide); Transaction
  `source:'hgcash_assigned'` con el agente; movimiento `manual_charged` +
  `chargeSource:'assigned'`. Ahora **devuelve `{ok, reason|txId}`**. Todos los
  `Comprobante.updateOne` quedaron guardados con `if (compId)`.
- **Carga manual (`/api/admin/deposit`) ANCLADA:** acepta `movementId` (elegido
  en el modal), `origin` (hgcash|otro_banco|sin_movimiento) y `originNote`. Con
  movimiento: el monto tiene que ser EXACTO al de la transferencia, se reclama
  atómico ANTES de acreditar (la automática no puede tomarlo en el medio) y al
  éxito queda `manual_charged` + `transactionId` + `chargeSource:'manual_link'`;
  si falla/ambiguo se libera (`_bankReleaseClaim`, también desde el catch).
  Transaction guarda `metadata.{origin, originNote, movementId}`. Sin movimiento:
  `hgcashConsumeOnManualDeposit` ahora también vincula por **titular** (el
  originHolder de los comprobantes del cliente en 6 h vs `fromKey` de movimientos
  pendientes del mismo monto → `legacy_name`) y guarda el `transactionId`.
- **Webhook:** salientes clasificados por externalID (`sweep-<id>` → bajada;
  otro → pago); `_emitHgcashUpdate(kind, movementId)` ahora manda por socket el
  documento (`bank_movement`) → **bandeja en tiempo real sin recargar**; también
  emite en reentregas (cambio de status).
- **Endpoints (bloque "#155 BANDEJA DEL BANCO", antes de PAGOS AUTOMÁTICOS):**
  `GET /api/admin/bank/tray?tab=pending|today|day&day=&search=&amount=`,
  `GET …/bank/users-search?q=`, `GET …/bank/movements/:id/suggestions`
  (comprobantes del mismo monto con titular parecido, cargas manuales recientes
  sin transferencia para VINCULAR, otras cuentas del mismo titular),
  `POST …/movements/:id/assign {userId, force}`, `POST …/link {transactionId}`,
  `POST …/resolve {note}` (admin), `POST …/reopen` (admin), `GET …/bank/balance`
  (admin|withdrawer). **Bajadas:** `GET/POST …/bank/sweeps` (admin|withdrawer;
  destino guardado, CBU o alias resuelto por hgcash; chequeo de saldo neto;
  cash-out con externalID `sweep-<id>`; Telegram "🏦 BAJADA"), `POST …/sweeps/:id/
  sync`, `GET/POST …/bank/sweep-destinations` (Config['sweepDestinations'];
  editar solo admin). `_handleSweepStatusWebhook` en el webhook de estado.
  **Cierre:** `GET …/bank/close` (lista + arrastre), `GET …/bank/close/:date`
  (`?live=1` recalcula), `POST …/close/:date/run {telegram}` (admin),
  `POST …/close/:date/resolve {key, note, reopen}` (admin).
- **`src/services/bankCloseService.js`** — 3 cruces del día ART: (1) banco↔sistema
  (entrantes done sin acreditar; cargas sin transferencia ni origen —vincula
  solo pares inequívocos usuario+monto ±3 h con movimientos consumidos por monto
  y PERSISTE el vínculo—; salidas sin pago ni bajada); (2) cajero JUGAYGANA
  (Σ opAmount vs delta de saldo, tolerancia $5); (3) errores (pago sin
  `debitConfirmed`, pago hgcash sin movimiento, ambiguos 🛑 sin resolver en
  RefundClaim/BankMovement/DailyRouletteSpin/PendingPayout). Saldo hgcash al
  cierre + delta vs cierre anterior (informativo). `status` ok|diff|warn.
  Telegram con totales y diffs agrupados. **Cron `_runDailyCloseTick`** cada 5
  min: desde las 00:05 ART corre el día anterior UNA vez por clúster (claim en
  `Config['dailyclose_last']`), manda Telegram con arrastre de días anteriores.
- **Panel (admin-sw v37 → v38):** nav **🏦 Banco** (admin, cargas, pagos; badge
  con pendientes). Tabs: ⏳ Pendientes / 📅 Hoy / 🗓️ Otro día / ⬆️ Bajadas /
  🧾 Cierre. Filas en vivo (socket `bank_movement` upsert; resueltas quedan 4 s en
  verde y desaparecen de Pendientes). Modal **Asignar**: buscador + sugerencias
  (✅ titular coincide / 🔢 op / "este titular ya cargó en @x" / "🔗 Ya cargada:
  vincular") + forzar + "No corresponde" (admin). Bajadas: modal con destinos
  guardados o CBU/alias, saldo neto, confirmación; tabla con estado y sync.
  Cierre: tiles (entradas, cargas, salidas, cajero, saldo hgcash), diffs por
  tipo con 💬 / 🏦 Ver / ✔️ Resolver (admin, con nota) / ↩️. **Modal Depositar:**
  bloque "¿De dónde viene la plata?" con las transferencias pendientes (si hay
  UNA del mismo monto se propone sola; elegir una fija el monto), "Otro banco"
  (con detalle) o "Sin transferencia" (queda marcada en el cierre).
- **Paquete de réplica para el hermano (girox):** `docs/replicas/2026-09-11-banco-bandeja-
  bajadas-cierre.patch` (diff exacto de los 2 commits) + `docs/replicas/README-2026-09-11-
  banco.md` (prompt para pegar al asistente del otro repo + reglas de adaptación: girox,
  cruce del cajero, TDZ, panel).
- **Fases acordadas:** ahora = modo espejo (los agentes siguen operando igual,
  pero ya con bandeja + vínculos + cierre). Cuando el cierre dé 0 varios días,
  cerrar la puerta: apagar la carga manual con monto libre (solo asignar desde la
  bandeja) — pendiente, decisión del owner.
- **Validado:** `node --check` OK (server.js, jugaygana.js, 4 modelos, servicio,
  admin.js, admin-sw); HTML del panel 734/734 divs, 27/27 sections, ids únicos;
  scan TDZ 0. Sin cambios en la PWA. **Redeploy (back + panel).** **PROBAR:**
  (1) llega una transferencia sin foto → aparece en Pendientes al instante →
  Asignar a un usuario → se acredita y la fila pasa a verde; (2) Depositar a
  mano con una transferencia pendiente del mismo monto → viene preseleccionada →
  la transferencia queda "manual anclada" y NO se auto-carga cuando llegue la
  foto; (3) hacer una bajada chica a un destino guardado → Telegram + fila +
  movimiento saliente "Bajada"; (4) Cierre → Recalcular hoy → tiles y diffs;
  mañana 00:05 ART llega el cierre a Telegram; (5) resolver un diff con nota.

## Sesión 2026-09-10

### 154. ANÁLISIS (sin cambios de código): ola de alertas 🛑 VERIFICAR = corte de JUGAYGANA (HTTP 502), no bug nuestro — decisión del owner: dejar como está
- **Reporte del owner:** decenas de "🛑 VERIFICAR PLATA en JUGAYGANA" en Telegram y
  "a veces no deja acreditar manual". Pidió analizar los logs de EB (log1/log2,
  las 2 instancias) antes de tocar nada.
- **Evidencia (web.stdout.log del 10/09):** desde las **20:39 UTC** (17:39 ART) la
  API de JUGAYGANA responde **HTTP 502 intermitente a TODO** (ShowUsers,
  DepositMoney, login, royalty-statistics), en las dos instancias al mismo
  segundo; antes de esa hora el día fue normal y en los 2 días previos hubo 1
  solo 502 por instancia. Último deploy: 08/09 21:36 UTC → no correlaciona. El
  error es `ERR_BAD_RESPONSE` (respuesta HTTP a través del túnel del proxy) →
  **no es el proxy**. Seguía degradado al cierre del log (21:56 UTC).
- **El 502 = la carga NO entró:** 45/45 verificaciones por saldo tras un 502
  dieron "saldo sin cambios → NO se aplicó"; 0 "confirmado por saldo". Los 57
  ambiguos son el caso en que el 502 llegó en el MISMO segundo también a la
  lectura de saldo previa (JUGAYGANA caído del todo en ese instante) → sin saldo
  previo el código no puede verificar y corta ambiguo al instante.
- **Impacto:** 57 alertas, 46 pares usuario+monto, $638.488 marcados; por flujo:
  33 hgcash, 16 manual, 4 ruleta, 2 retiros, 1 reembolso, 1 bonus. Los agentes
  repiten igual y enseguida (RoyalOmar718: 2 manuales de $5.000 con 4 s de
  diferencia, ambas ambiguas).
- **Mejoras identificadas, NO hechas (owner 2026-09-10: "dejamos esto, es error
  de JUGAYGANA"):** (1) no enviar plata si el saldo previo no se pudo leer
  (habría convertido casi todos los ambiguos en error limpio reintentable);
  (2) verificación por saldo más larga (~40 s); (3) verificador de fondo hasta
  15 min que resuelva "entró / no entró" y rearme hgcash; (4) candado contra la
  carga manual repetida al mismo usuario+monto tras un ambiguo. Retomar si el
  patrón se repite. NO tratar 502 como "seguro no entró" en código (agujero del
  incidente #151).
- Logs analizados en el scratchpad de la sesión (no persisten en Tails).

## Sesión 2026-09-09

> **Deploy a EB hecho por el owner el 2026-09-09 (~18:00 UTC)** con #151 + #152 + #153.
> Verificado desde afuera: `/api/health` ok, PWA `?v=61` + SW v61, admin-sw v37,
> `/api/config/soporte-vip` ya cae a COMANDOS (`source:'community'` / `'teams'`).
> Pendiente de PROBAR en vivo: alertas 🛑 VERIFICAR (#151), candado multicuenta por
> banco (#152, mirar `[startup] BankMovement.fromKey backfill` en el log del arranque).

### 153. Soporte del LOGIN: WhatsApp mandaba a un link hardcodeado de otro proyecto y Telegram decía "no disponible" — fallbacks a COMANDOS + card movida a COMANDOS + 💬 de la barra dinámico
- **Reporte del owner (capturas):** en la pantalla de login "Soporte WhatsApp"
  abría un WhatsApp desconocido y "Soporte Telegram" mostraba "no disponible por
  ahora", aunque el soporte ya estaba cargado en COMANDOS. Adentro de la app las
  tarjetas Canal/Soporte sí funcionaban.
- **Causa:** son DOS circuitos. Los botones del login leen
  `Config['soporteVipTelegram']` (`GET /api/config/soporte-vip`, público), que se
  editaba en una card al FINAL de la sección **SMS Masivo** ("Soporte del login"),
  no en COMANDOS → nunca se cargó. Sin URL: Telegram → toast "no disponible";
  WhatsApp → fallback **hardcodeado** `https://wa.link/metawin2026` en `app.js`
  (resto de otro proyecto). El 💬 de la barra superior tenía ese mismo link fijo
  en `index.html`. Las tarjetas de adentro salen de COMANDOS (Equipos + Soporte
  general) por `/api/config/community`, por eso sí andaban.
- **Fix (3 cambios):**
  1. `GET /api/config/soporte-vip`: si la card del login está vacía, **cae a lo de
     COMANDOS**: Telegram → `communityConfig.supportUrl` (la tarjeta verde
     "Soporte 24/7"); WhatsApp → `teams.general.whatsapp` (link wa.me con el
     mensaje fijo `SOPORTE_WA_MENSAJE`). Devuelve `source:'community'|'teams'`
     cuando usa el fallback.
  2. PWA: `app.js` ya NO tiene el `wa.link` — sin URL el botón de WhatsApp avisa
     "Soporte de WhatsApp no disponible por ahora" (igual que Telegram). El 💬 de
     la barra pasa a `#topbarSupportBtn`, oculto hasta tener URL (se consulta el
     endpoint público una vez al cargar). **`?v=61` + `CACHE_VERSION='v61'`**
     (HTML + JS juntos).
  3. Panel: la card pasa a **COMANDOS**, debajo de "Soporte de Telegram
     (general)", como "📲 Soporte del LOGIN (WhatsApp + Telegram)" con la
     explicación de los fallbacks; `loadCommands()` llama `loadSoporteVip()` (se
     quitó de la sección SMS). **admin-sw v36 → v37.**
- **Nota:** el mensaje fijo del WhatsApp sigue diciendo "Vengo de VIPCARGAS"
  (marketing interno sin cambiar, criterio de #124).
- **Validado:** `node --check` OK (server.js, app.js, admin.js, ambos SW); HTML
  del panel 692/692 divs, 26/26 sections; 0 `wa.link` en la PWA. Redeploy (back
  + PWA + panel). **PROBAR:** login sin nada en la card nueva → WhatsApp abre el
  general de Equipos y Telegram el soporte general; con la card cargada, gana la
  card; adentro, el 💬 de la barra abre el mismo WhatsApp.

## Sesión 2026-09-08

### 152. 🏦 ANTI-MULTICUENTA por IDENTIDAD BANCARIA: el titular de origen que ya fondeó OTRA cuenta no recibe bonos automáticos en la carga hgcash + aviso interno + señal en fraud-check y en el modal de depósito
- **Pedido del owner:** mucha gente se hace multicuentas por los beneficios a
  gente nueva. Quería que, cuando el titular de la cuenta bancaria de origen ya
  cargó con otra cuenta vieja, salga un aviso INTERNO ("ese titular es usado por
  @x") y NO se dé el bono automático de la carga hgcash. Referencia: captura de
  1girox ("🚨 MULTICUENTA CONFIRMADA POR BANCO") = entrada #259 del repo hermano
  `~/Documents/PAUTANUEVAsantino`, portada acá adaptando a JUGAYGANA.
- **Decisión de diseño (acordada):** la fuente es el BANCO (titular del
  movimiento de hgcash), no la IA. IP/dispositivo/teléfono se esquivan; la cuenta
  bancaria ya validó la identidad. La multicuenta no se puede impedir, pero se la
  hace inútil: los bonos automáticos se dan una vez por PERSONA REAL. El titular
  que lee la IA del comprobante sólo sirve como aviso "posible" (puede leer mal).
- **Modelo `BankMovement`:** campo nuevo `fromKey` (= `_normName(fromName)`,
  mayúsculas sin acentos/puntuación; null si <8 chars) con índice; `fromCUIT`
  indexado; índice `{matchedUserId, matchStatus}`. Lo setea el webhook al insertar
  y un **backfill idempotente en cada arranque** (`initializeData`, cursor +
  bulkWrite de a 500) rellena los movimientos viejos — sin eso el candado no
  vería las cargas anteriores al deploy.
- **Helpers (server.js, junto a `_nameMatch`):** `BANK_IDENTITY_STATES`
  (auto_charged/manual_charged/shadow_matched/needs_review/duplicate = "ese
  titular YA fondeó esa cuenta"), `_bankIdentityOr` (fromCUIT > fromCBU > fromKey;
  hgcash en la práctica sólo manda fromName), `_findBankMultiAccount(movement,
  userId)` (por movimiento), `_bankMultiAccountForUser(userId)` (por usuario: las
  identidades que ya lo fondearon vs qué otras cuentas fondearon esas mismas
  identidades) y `_bankMultiAccountFromComprobante(userId)` (señal débil por IA,
  últimas 6 h). **Todos fail-open**: ante error de DB devuelven null (nunca
  frenan una carga ni sacan un bono por un error).
- **Carga automática (`hgcashAutoCarga`):** `_dupBank` se calcula ANTES de leer el
  saldo previo (si hay dup, no se lee: el 20% no está en juego). La carga entra
  igual. Si hay dup: NO se llama a `_hgcashApplyAppBonus` (el cupón install-100
  **no se consume** — le queda por si es un falso positivo que el agente resuelve
  a mano), NO se reclama el lote, NO se manda `/sys_deposit_no_app_20` (no se le
  promete nada), y va la nota interna "🚨 MULTICUENTA CONFIRMADA POR BANCO: la
  transferencia viene de X, que YA cargó en @y. La carga se acredita SIN bonos
  automáticos… Verificá y bloqueá si corresponde." + `appBonus.skippedForBank` en
  la nota final de la carga. Log `[multicuenta-banco]`.
- **Carga manual (`/api/admin/deposit`):** el bonus que pone el agente a mano SÍ
  va (es su decisión, el modal le avisa); el **lote automático** (#149) NO se
  aplica si `_bankMultiAccountForUser` confirma multicuenta (+ nota interna).
  ⚠️ Límite: en la PRIMERA carga manual de una multicuenta el movimiento todavía
  no está matcheado a ese usuario (lo consume `hgcashConsumeOnManualDeposit`
  después) → la señal fuerte no salta; para eso está la señal "posible" del modal.
- **Panel:** `GET …/fraud-check` suma la razón `type:'bank'` (strong, label "la
  misma cuenta bancaria de origen (Titular) — confirmado por el banco", con
  `holders`); el banner ⚠️ POSIBLE MULTICUENTA la pinta con 🏦.
  `GET …/app-bonus-hint` devuelve `bankDup` {holders, accounts} (confirmada) o
  `bankPossible` {holder, matchedUsername} (IA); el modal Depositar muestra un
  bloque ROJO "NO aplicar bonos automáticos" o NARANJA "posible, compará a ojo"
  arriba del aviso de bono de siempre. **admin-sw v35 → v36.**
- **Bordes aceptados:** homónimos exactos o pareja que comparte cuenta pierden
  el bono automático (la carga entra; el agente lo da a mano si corresponde).
  Sólo cubre cargas que pasaron por hgcash (las manuales viejas sin movimiento no
  dejan titular). La ruleta diaria no depende de la carga → no se toca.
- **Validado:** `node --check` OK (server.js, BankMovement.js, admin.js,
  admin-sw.js). Sin rutas nuevas (sin riesgo TDZ). **Redeploy** (back + panel).
  **PROBAR:** (1) cuenta A carga por hgcash con titular T → bono normal; cuenta B
  (nueva, con app) carga por hgcash con el MISMO titular T → carga entra, nota
  🚨 en el chat, sin 100%/20%/lote, sin aviso "instalá la app"; (2) abrir el chat
  de B → banner POSIBLE MULTICUENTA con 🏦 y la cuenta A; (3) abrir Depositar en
  B → bloque rojo; (4) log `[startup] BankMovement.fromKey backfill: N` en el
  primer arranque.

### 151. 🔴 INCIDENTE: DOBLE ACREDITACIÓN en JUGAYGANA por reintento a ciegas (reembolso $18.808 ×2) — fix: verificar por saldo, nunca reenviar plata sin confirmar
- **Reporte del owner (capturas):** argenJesi081, 07/09 00:02:29 y 00:02:37 en
  JUGAYGANA: DOS `INDIVIDUAL_BONUS` de $18.808 (8 s de diferencia). En
  nuestras Transaction: UN solo "Reembolso mensual $18.808". Sin aviso a
  nadie. Plata real perdida.
- **Causa (código):** `jugaygana.creditUserBalance` hacía 3 intentos y, ante
  respuesta HTML/Cloudflare, "esperaba 5 s y REENVIABA el mismo DepositMoney"
  (los 8 s coinciden exactos). JUGAYGANA había procesado el primero pero la
  respuesta se perdió detrás de Cloudflare → el reenvío acreditó de nuevo.
  `depositToUser`/`withdrawFromUser` no reintentaban solos, pero ante
  HTML/timeout devolvían "falló" sin saber si entró → el flujo reintentaba
  (hgcash hasta 3×, el agente a mano, el cliente re-reclamando el reembolso
  porque se liberaba la reserva) → mismo riesgo.
- **Fix de raíz (`jugaygana.js`):** regla nueva para TODA operación de plata:
  · JSON con `success:false` = la API lo RECHAZÓ → reintentar es seguro.
  · HTML / timeout / excepción = AMBIGUO → **verificar por saldo**
    (`_readBalanceForVerify` antes; `_verifyMoneyByBalance` después: hasta 3
    lecturas en ~8 s): `confirmed` (Δ ≈ esperado) → success con
    `verifiedByBalance:true`; `not_applied` (saldo estable) → reintentar es
    seguro; `unknown` (no se pudo leer o el saldo se movió distinto, p. ej. el
    cliente está jugando) → **`{ success:false, ambiguous:true }` y NO se
    reintenta**. Aplicado a `creditUserBalance` (bonos/reembolsos/ruleta/
    fueguito/lotes), `depositToUser` (cargas manual/hgcash/devoluciones) y
    `withdrawFromUser` (descuento de retiros). Se eliminó el reenvío
    "HTML → 5 s → de nuevo".
- **Callers (`server.js`), ante `ambiguous`:** helper `_alertMoneyAmbiguous`
  (nota roja 🛑 VERIFICAR EN JUGAYGANA en el chat + Telegram + log ERROR).
  · Reembolsos (diario/semanal/mensual): la reserva `RefundClaim` NO se libera
    (antes se borraba → el cliente podía re-reclamar y cobrar doble);
    `verifyPending:true` (campo nuevo) y `transactionId:'VERIFICAR'`; al
    cliente: "quedó en verificación, no hace falta reclamar de nuevo".
  · hgcash: movimiento y comprobante → `needs_review` con chargeError
    "AMBIGUO", candado HgcashCharge NO se libera (sin reintento automático).
  · Carga manual: 502 con "NO la repitas: mirá el saldo en JUGAYGANA".
  · Bono app (hgcash): el cupón NO se devuelve. Lote automático: el bono
    queda consumido. Lote fichas: la reserva del canje NO se libera.
  · Ruleta: `creditError` con prefijo `VERIFICAR:`; el retry del panel lo
    bloquea (409) salvo `force:true`. Bonus manual: 502 + nota.
  · Descuento de retiro: payout `failed` con "AMBIGUO", nota VERIFICAR (no
    "Reintentá").
- **Caso concreto a resolver a mano:** argenJesi081 cobró $18.808 de más el
  07/09 00:02:37 (segundo INDIVIDUAL_BONUS). Retirárselo desde JUGAYGANA o
  con "Retirar" del panel. Para buscar otros casos históricos: en el panel de
  JUGAYGANA, filtrar INDIVIDUAL_BONUS/DEPOSIT del mismo usuario con el mismo
  monto y <60 s de diferencia (ver también log: "HTML, esperando 5s" era la
  marca del camino duplicador; ya no existe).
- **Costo:** una lectura de saldo extra por operación de plata (~1 llamada
  ShowUsers) — para cargas/retiros ya se hacía el lookup, así que solo suma
  en los créditos. Aceptable frente al riesgo.
- **Validado:** `node --check` OK (jugaygana.js, server.js, RefundClaim.js);
  TDZ scan 0. **Redeploy URGENTE.** PROBAR: (1) carga manual normal → igual
  que siempre; (2) simular HTML (no se puede forzar): mirar en logs
  `[verify-saldo]` cuando JUGAYGANA responda Cloudflare; (3) una alerta
  `🛑 VERIFICAR` en Telegram/chat = un humano mira antes de repetir.

## Sesión 2026-09-04

### 150. Modal 🎁 con dos vistas: "Canjear código" e "ℹ️ INFORMACIÓN" (de dónde salen los códigos + Telegram + estado app/notifs)
- **Owner:** los clientes preguntan "qué es eso nuevo del regalo". Pedido: un botón
  de INFORMACIÓN separado del lugar donde se pone el código, que explique que
  los códigos se dan en la Comunidad de Telegram o por notificación push,
  derive a Telegram, y muestre si tienen app instalada y notificaciones activas.
- **PWA:** el modal pasa a "🎁 Regalos con código" con dos botones arriba:
  🔑 Canjear código (input + Canjear, igual que antes) e ℹ️ INFORMACIÓN:
  explicación corta, botón "📢 Entrar a la Comunidad de Telegram" (misma URL
  del canal del equipo: `#communityChannelBtn` o `/api/config/community`), y
  checklist real: 📱 App instalada (standalone) ✅ / "❌ No — Instalar"
  (`VIP.ui.installApp`) y 🔔 Notificaciones activas (`Notification.permission`)
  ✅ / "❌ No — Activar" (dispara el 🔔 de la barra). `VIP.ui.giftCodeShowView`,
  `giftInfoEnableNotifs`. **`?v=60` + SW v60.** Redeploy (PWA).

### 149. 🎁 LOTE CON REGALO (portado de PAUTANUEVA) + % AUTOMÁTICO en la carga (manual sin bonus / hgcash) con franja horaria y anti-reuso
- **Pedido del owner (captura del panel de PAUTANUEVA):** lo mismo acá — notificar
  a una lista de clientes con regalo (% en próxima carga o fichas), por código
  o por tiempo — y además: si la carga sale AUTOMÁTICA (hgcash) y el cliente
  tiene el bono en su primera carga desde que se activó, que se cargue solo y
  el mensaje diga que es por ese bono; si es carga MANUAL del agente, que el
  bono también salga y quede marcado como USADO (no reutilizable); elegir
  franja horaria; y elegir por lote si es automático o "manual con cartel".
- **Origen:** commits deb7f1b/a947961/fadd2a8/626518d + #263 del repo hermano
  `~/Documents/PAUTANUEVAnardo` (ya traía applyMode auto/agent, applyScope
  first/all y applyFromMin/ToMin). Se portó adaptando JUGAYGANA ≠ girox.
- **Modelo `src/models/NotifBatch.js`** (copiado) + **PromoBonus** con campos
  `autoApply, applyScope ('first'|'all'), applyFromMin/ToMin, usesCount,
  usesTotalBonus`. El bono del lote ES un PromoBonus `sourceRuleCode:'lote'`
  (exento del cap 30% de lectura; admin ve también regalos de $ fijo).
- **server.js (bloque "LOTES DE NOTIFICACIONES CON REGALO", después de
  `/api/admin/promo-bonus/:id/use`, o sea DESPUÉS de authMiddleware — TDZ ok):**
  audiencias (lista / segmento inactivos-ex-cargadores-activos / todos /
  código público), motor de envío reanudable multi-instancia (claim atómico
  por destinatario, cron 45 s), `_tryClaimNotifBatchCode` (canje exclusivo
  del lote, una vez por usuario, atómico), endpoints `POST /api/admin/
  notif-batches[/preview]`, `GET /api/admin/notif-batches[/:id]` (roles
  admin|depositor envían; withdrawer también ve) y **`POST /api/gift-code/
  claim`** (nuevo: este repo no tenía código de bienvenida). Helpers del %
  automático: `claimAutoPromoPercent` (reserva atómica: scope first →
  active→used; all → usesCount++), `revertAutoPromoPercent`,
  `settleAutoPromoPercent`, `_inDailyWindow` (franja ART, cruza medianoche).
  · **Fichas** (`_creditNotifBatchGift`): `jugaygana.creditUserBalance` +
    Transaction `source:'notif_batch'`; topes anti-abuso (3 créditos/24 h,
    $300k/7 d) con alerta roja `security_alert`; ⚠️ SIN reference
    idempotente en JUGAYGANA → ante fallo/timeout NO se reintenta solo
    (queda `creditError` "verificar" para el agente). Sin rollover.
  · **`sendPushIfOffline` ahora devuelve `{delivery: socket|push|none|error}`**
    (callers viejos ignoran el retorno).
- **Aplicación AUTOMÁTICA del % en la carga (lo que pidió el owner):**
  · **Carga manual** (`/api/admin/deposit`): si el agente NO puso bonus →
    `claimAutoPromoPercent(user, agente)` → crédito individual_bonus → settle
    (o revert si falla). `bonus` pasa a ser `let` y se pisa con el monto del
    lote, así el mensaje al cliente sale como carga con bono + línea
    "🎁 Incluye tu regalo: +X% por el lote (ya utilizado)". Nota interna
    "⚡ BONO DE LOTE AUTOMÁTICO aplicado… quedó USADO / sigue vigente. No hay
    que marcar nada". Si el agente cargó bonus a mano, va el suyo (no se
    suman). Guards: el bono de lote NO consume el cupón install-100 ni el
    premio de fueguito ni pisa el PromoBonus con el "marcar usado" genérico.
  · **hgcash** (`hgcashAutoCarga`): tras `_hgcashApplyAppBonus`, si NO hubo
    bono de app → mismo claim/crédito; `appBonus` pasa a `let` y se rellena
    con `kind:'lote'` → el mensaje `/sys_deposit_bonus` + línea del regalo, y
    la nota "🏦 ✅ CARGA AUTOMÁTICA … ⚡ + BONO DE LOTE AUTOMÁTICO +X% … quedó
    USADO". Nunca se suma al bono de app.
  · **Anti-reuso:** scope 'first' → `status:'used'` en la reserva atómica
    (una sola instancia gana); scope 'all' → sigue activo hasta `expiresAt`
    contando usos; franja horaria → fuera de la franja la carga entra sin
    bono y el bono sigue vivo. Modo "🧑‍💼 Lo aplica el agente" = cartel verde +
    "Marcar usado" (vale una carga) como en el hermano.
- **Panel:** cards "🎁 Lote con regalo" (con guía ❓ adaptada a JUGAYGANA,
  radios auto/agente, 1ª carga/todas, franja HH:MM, audiencias, validar
  lista, código público) y "📤 Lotes enviados" (historial + 👥 detalle por
  usuario) en Notificaciones; `loadNotificationsPanel` carga los lotes;
  `loadChatPromoBonus` versión del hermano (cartel ⚡ AUTOMÁTICO informativo
  con "✕ Cancelar bono", regalo $ fijo, origen "Lote de X"). admin-sw v34→v35.
- **PWA:** botón 🎁 en la barra superior + modal "🎁 Reclamar Bono con Código"
  (`VIP.ui.openGiftCodeModal/claimGiftCode` → `POST /api/gift-code/claim`).
  `?v=59` + `CACHE_VERSION='v59'` (HTML+JS juntos).
- **Validado:** `node --check` OK en todo (server.js, 2 modelos, admin.js,
  ui.js, app.js, ambos SW); HTML del panel 692/692 divs, ids únicos; scan
  TDZ 0 rutas antes de authMiddleware; 0 referencias a girox. **Redeploy.**
  **PROBAR:** (1) lote POR TIEMPO +20% ⚡ automático "1ª carga" a una cuenta
  de prueba → cartel ⚡ en el chat → cargar MANUAL sin bonus → carga + $bono,
  mensaje con "Incluye tu regalo", nota interna "quedó USADO", cartel
  desaparece; (2) ídem con carga hgcash real; (3) segunda carga → sin bono;
  (4) franja 18:00–23:00 fuera de hora → carga sin bono y cartel sigue;
  (5) lote "lo aplica el agente" → cartel verde + Marcar usado; (6) lote
  CON CÓDIGO → el cliente canjea con el botón 🎁; uno de afuera → "no válido".

## Sesión 2026-08-27

> **Deploy a EB hecho por el owner el 2026-08-27 (noche)** con #124–#131 incluidos. **#132 (auditoría) quedó DESPUÉS de ese deploy → pendiente de deploy.**
> Verificado desde afuera: `/api/health` ok, `manifest.json` ya dice AUTOREEMBOLSOS,
> `<title>` nuevo servido. Lo que falta probar (en el panel, con datos reales) está
> marcado como **PROBAR** en cada entrada.

### 148. 🔴 REEMBOLSO DIARIO calculado sobre el día equivocado: JUGAYGANA corta a las 21:00 ART — diagnóstico con logs + formato de fecha configurable desde el panel
- **Reporte del owner:** argenCesar1691, reembolso diario del 28/08: la app
  tomó NETWIN $4.145,85 (10% = $415) y el panel de JUGAYGANA ("Reportes
  globales → AYER, solo saldo real") muestra NETWIN $24.513 (10% = $2.451).
- **Causa (probada con los logs log8/log9, 20→29/08, 92.611 líneas
  `[REFUND] status`):** la app arma bien el día argentino (00:00–23:59 ART)
  pero `formatRevenueDate` (formato "iso") manda `YYYY-MM-DD` **en UTC**:
  `date_from=2026-08-28`, `date_to=2026-08-29`. JUGAYGANA interpreta esas
  fechas como **medianoche UTC con fin exclusivo** → ventana real =
  [27/08 21:00, 28/08 21:00 ART): **deja afuera 21:00–24:00 ART** (el pico
  nocturno) y mete las 21–24 del día anterior. **Evidencia:** en 1.151
  cambios de día (00:00 ART) el "mes en curso" salta ≥$500 en el 54% de los
  usuarios en el mismo minuto (suma $11,3M) — no es juego, es la ventana que
  se corre 24 h cuando cambia el string de `date_to`; argenCesar1691: mes en
  curso 275.513 a las 23:32 ART → 292.312 a las 00:01 ART (+16.800 en un
  minuto = su juego de 21–24 hs, justo lo que faltó en el diario). Afecta
  también semanal/mensual/rango (3 h corridas en cada borde).
- **Por qué no se toca a ciegas:** no sé qué formatos con hora acepta la API
  (si mando algo que no entiende, TODOS los reembolsos dan $0). Fix en 2 pasos:
  1. `referralRevenueService`: formato dinámico (`setDateFormat/getDateFormat`,
     override en runtime > env > "iso"); formatos nuevos `datetime_art`
     ("YYYY-MM-DD HH:mm:ss" ART), `datetime_utc`, `iso_art` además de
     `epoch_s/ms`; `diagnoseDateFormats()` consulta el MISMO día con los 6
     formatos y devuelve NETWIN/apuestas/ganancias lado a lado.
  2. Panel → 🔐 Config privada → card "📅 Reembolsos — formato de fecha":
     diagnóstico (usuario + día ART → tabla por formato; comparar con el panel
     de JUGAYGANA) y selector "Formato activo" guardado en
     `Config['refundsconfig'].revenueDateFormat` (aplica al instante, vacía el
     cache de status; sin SSM). Endpoints `POST /api/admin/private-config/
     refunds` y `…/refunds/diagnose`.
- **Cómo cerrar el tema (owner):** correr el diagnóstico con argenCesar1691 y
  2026-08-28 → el formato cuyo NETWIN dé ≈ $24.513 es el correcto →
  guardarlo. Después, los diarios ya reclamados con el día corrido quedaron
  pagados de menos (o de más) — decisión del owner si se compensan a mano.
- **RESULTADO DEL DIAGNÓSTICO (owner, 29/08 14:00, argenCesar1691 / 2026-08-28):**
  `datetime_utc`, `epoch_ms` y `epoch_s` → NETWIN **$24.513,6**, apuestas
  $103.103, ganancias $78.589 = EXACTO al panel de JUGAYGANA. `iso` y
  `datetime_art` → $4.145,85 (día corrido; JUGAYGANA toma horas sin zona como
  UTC). `iso_art` → $0 (from=to). **Default del código cambiado a `epoch_s`**
  (env `JUGAYGANA_REVENUE_DATE_FORMAT` sigue pudiendo pisarlo; el panel también).
  Con esto los 3 reembolsos y el rango usan el día argentino exacto.
- **Validado:** `node --check` OK. admin-sw v33 → v34. Redeploy.

### 147. Aprendizaje diario: a las 00:01 ART procesa el DÍA ANTERIOR COMPLETO, sin tope chico
- **Owner:** "¿por qué una hora y 24 h hacia atrás? que a las 00:01 pase lo del
  día anterior, con la misma info de las auditorías". Cambios en
  `_runAuditLearn`: rango = día ART completo (`_artDayRange`, UTC-3 fijo);
  daily → ayer, manual → hoy hasta ahora (si no hay nada, ayer); default
  `learnHourART` 0 (tick cada 5 min → corre entre 00:00 y 00:05), tope
  `learnMaxChats` 300 (antes 20); se procesa en **tandas de 15 chats por
  llamada** acumulando propuestas/dudas con dedupe (entre tandas, contra
  pendientes y contra el doc); cada propuesta lleva `dayKey`. Telegram y log
  dicen de qué día es. admin-sw v32 → v33. Redeploy.
- Costo estimado: 100-200 chats buenos/día × ~5k tokens ≈ US$2-4/día con sonnet-5.

### 146. "📚 Contexto aprendido": la IA aprende sola CÓMO ES el negocio de los chats bien evaluados, propone al final del día, pregunta si duda, y vos confirmás
- **Pedido del owner:** que la IA vaya armando sola la base de "cómo funciona
  el negocio en general" viendo los chats con mejor puntaje; al final del día
  un análisis con lo que va a cargar, a confirmar; si ya sabe todo que diga
  que no hay nada; y si ve algo nuevo que dude, **que pregunte antes** ("ya
  veo que empieza a aprender de cosas que no están bien"). Las reglas de
  juicio/antifraude (rollover, 30 min) las sigue enseñando el owner.
- **Dos fuentes nuevas de conocimiento, separadas de las reglas:**
  1. **Hechos del sistema** (`_systemFactsForAi`, cache 10 min, leído de la
     config: CBU/alias, hgcash auto/mínimo, retiros mín. $4.999 y flujo,
     rangos de reembolso, fueguito/ruleta/bono app, mensajes `/sys_*` activos
     y comandos de agentes). Bloque "ASÍ FUNCIONA ESTA SALA HOY" en cada
     auditoría. Cero carga del owner, siempre verdad.
  2. **Contexto aprendido** (`Config['auditlearned'].doc`): bloque "CONTEXTO
     DEL NEGOCIO… usalo para entender, NO como reglas". Lo alimenta el
     aprendizaje diario, solo con confirmación.
- **Aprendizaje diario (`_runAuditLearn`; cron cada 10 min que dispara a
  `learnHourART` (5) una vez por día ART, marca `auditlearnlast`):** toma
  hasta `learnMaxChats` (20) auditorías IA con puntaje ≥ `learnMinScore` (8),
  no falsos positivos, últimas 24 h; reconstruye cada charla; llama
  `chatAuditAi.learnFromChats` (prompt: DESCRIBIR, nunca juzgar; si parece
  política/práctica dudosa → pregunta; máx 6 propuestas + 4 dudas; "nada
  nuevo" es válido). Guarda en `Config['auditproposals']` (dedupe vs
  pendientes y vs doc) y avisa por Telegram ("N propuestas y M dudas" o "no
  hay nada nuevo"). Log en `auditlearnlog`.
- **Panel (Config privada → Auditoría → card 📚):** toggle/hora/umbral/máx;
  "Analizar ahora"; pendientes: propuestas (editables) con ✅ Confirmar → se
  agrega al doc / ❌ No; dudas con campo de respuesta → pasa por el
  destilador (#145, ahora con `tipo` regla|contexto): si es criterio → va a
  **Reglas del negocio**; si es descripción → al doc. Doc editable a mano;
  vista de los hechos del sistema. Endpoints
  `POST /api/admin/private-config/audit/learned[/doc|/run|/:id]`.
- **Guardas:** solo chats ≥8 (los malos no entran), descriptivo (no
  normativo), nada entra sin confirmación, dudas antes que suposiciones.
- **Validado:** `node --check` OK en todo; HTML balanceado; rutas después de
  `authMiddleware` (scan 0). **admin-sw v31 → v32.** Redeploy.
- **Futuro (owner):** IA que responda el 70% y humanos el 30%. Esta base
  (hechos + contexto + reglas + auditoría) es el cimiento de eso.

### 145. "🧠 Enseñarle a la IA": reporte + corrección → regla general integrada en la base (con vista previa)
- **Pedido del owner:** poder pegar el aviso que mandó la IA a Telegram, escribir
  la corrección con ese mensaje como referencia, y que eso se sume a la base de
  la IA "como contexto bien, no literal", sin que quede un choclo random.
- **Cómo funciona:** card en Config privada → Auditoría. (1) pega el reporte,
  (2) escribe la corrección en sus palabras, (3) "Generar regla" →
  `POST /api/admin/private-config/audit/teach` → `chatAuditAi.distillRule`
  (IA editora, effort medium, salida estructurada): devuelve UNA regla general
  ("Cuando X, lo correcto es Y / NO es Z", sin nombres ni puntajes) y la
  acción: `agregar`, `reemplazar` (índice de la regla equivalente, versión
  combinada) o `sin_cambio`. El panel muestra explicación + regla editable +
  qué reemplaza. (4) "Agregar a la base" → `…/teach/apply` guarda
  `extraRules` completo (una regla por línea "- …"), recarga la config en
  runtime y anota en `Config['auditteachlog']` (últimas 200: fecha, quién,
  reporte, corrección, regla) para saber de dónde salió cada regla.
- Helpers `parseRules`/`joinRules` normalizan la base (guiones, numeración).
  La base sigue siendo el mismo cuadro "Reglas del negocio" (editable a mano).
- **Validado:** `node --check` OK; HTML balanceado, ids únicos. **admin-sw
  v30 → v31.** Redeploy.

### 144. Config privada: "Guardar auditoría no hace nada" → rate limit compartido (10/15 min) + toast de 3 s; ahora limiter propio (60/15 min) y estado visible
- **Reporte del owner:** escribe reglas del negocio, toca "Guardar auditoría"
  y "no hace nada, no guarda". Descartado: JS viejo (prod sirve admin-sw v29,
  actual) y toast fuera de pantalla (es `position:fixed` abajo-derecha).
  Causa más probable: los 6 endpoints de `/api/admin/private-config/*` usaban
  `sensitiveLimiter` (10 requests / 15 min por IP, pensado para OTP);
  desbloquear + guardar IA + guardar auditoría + probar Telegram + reintentos
  lo agotan en minutos → 429 "Demasiados intentos" en un toast de 3 s que
  pasa desapercibido.
- **Fix:** `privateConfigLimiter` (60/15 min, store Redis `private-config`,
  mensaje explícito) en los 6 endpoints. Panel: `_pcStatus` pinta un estado
  PERSISTENTE al lado del botón ("✅ Guardado 21:17" / "❌ <error>"), en IA y
  en Auditoría; `_pcReadJson` tolera respuestas no-JSON (429/502) y muestra
  el HTTP; errores de JS también se muestran. **admin-sw v29 → v30.**
- Redeploy (back + panel).

### 143. Regla "mensaje repetido" no salta con "Gracias" + modal Mis Referidos con "¿Cómo funciona?" en 3 pasos
- **(1) Falso positivo (captura del owner):** "Gracias" tras una carga disparó
  "ALERTA DE ATENCIÓN (mensaje repetido)". Causa: el contador por cliente
  sumaba repeticiones dentro de 15 min sin importar si entre medio ya le
  habían respondido (ej. "Gracias" después de cada carga), y no filtraba
  cortesías. Fix en `_auditRulesOnUserMessage`: no cuentan mensajes < 8
  caracteres ni cortesías (gracias/ok/dale/listo/hola/…); y si hubo un
  mensaje no-usuario (agente o sistema) desde la repetición anterior, el
  contador arranca de nuevo (`Message.exists`, solo cuando hay match).
- **(2) Referidos:** el owner quiere el copy del otro proyecto (1girox).
  `index.html`: subtítulo "Invitá amigos y cobrá todos los meses el 7%…",
  bloque "💡 ¿Cómo funciona? Así de simple" con 3 pasos + nota 📌 con
  ejemplo ($100.000 → $7.000), ARRIBA del código; se quitó el microcopy
  viejo. El % es dinámico: `/api/referrals/me` devuelve `referralRate`
  (`getReferralRateForUser`, default 0.07, respeta override) y `ui.js` lo
  pinta en `.referralRatePct` / `.referralRateExample`. En este proyecto es
  **7%** (en 1girox 8%: viene de `DEFAULT_REFERRAL_RATE`).
- HTML + JS juntos → **`?v=58` + `CACHE_VERSION='v58'`**. Back necesita
  redeploy (controller + regla).

### 142. Registro: el campo Usuario arranca vacío (antes precargaba "VIP")
- Pedido del owner: "cambiar el VIP por default y dejarlo vacío, para que sean
  libres en elegir". `index.html` (`value=""`, placeholder "Elegí tu
  usuario") + `auth.js` (se quitó el prefill). No hay validación de prefijo
  en el server (los equipos se resuelven por prefijo pero no es obligatorio).
- HTML + JS juntos → **`?v=57` + `CACHE_VERSION='v57'`** (regla #97).
  Solo estáticos → deploy y listo (el server los sirve cacheados por proceso,
  así que igual hace falta el redeploy).

### 141. 👎 sin motivo → la IA lee la última charla y explica el porqué (o dice que no hay motivo)
- **Pedido del owner:** si el cliente pone 👎 y no escribe motivo, que se
  investigue la charla y se dé el contexto; si no hay motivo, que lo diga.
- **Fix (`POST /api/chat/rating`):** con motivo → Telegram al instante (igual
  que antes). Sin motivo → a los 3 min, si sigue sin motivo,
  `_auditConversation(userId,'rating_down',{force,noAlert,hint})` relee la
  ÚLTIMA charla (aunque ya estuviera auditada) con la instrucción de explicar
  qué pudo molestar o decir textualmente "No encuentro en la charla un motivo
  claro para la mala calificación". El resumen va al Telegram ("🤖 Sin motivo
  del cliente — lo que vio la IA (N/10, banderas): …"), a una nota interna en
  el chat y a `ChatRating.aiContext/aiScore` (se muestra en Auditoría →
  Calificaciones negativas). `noAlert` evita un segundo Telegram por la
  auditoría en sí. `auditTranscript` acepta `hint`.
- **Validado:** `node --check` OK. Redeploy.

### 140. Fueguito = igual que reembolso: no abre el chat, no arranca demora, no se audita
- **Telegram 03:05 (owner):** dos alertas SIN RESPUESTA por "🔥 Día 1 de racha
  Fueguito!" — mensaje que la app manda sola en nombre del cliente.
- **Fix:** `_isAutoClientNotice(content)` = reembolso reclamado + los 4
  formatos de fueguito de `fire.js` ("🔥 Día N de racha Fueguito!", "🏆
  ¡Fueguito día N!…", "🎉 ¡Recompensa Fueguito día 15!…", "🎉 ¡Fueguito! …").
  Reemplaza a `_isRefundClaimNotice` en los 5 puntos del server: creación del
  ChatStatus como cerrado (HTTP y socket), no-reabrir (HTTP y socket), reloj
  SLA, y `_isAutoClientMessage` de la auditoría. Nuevo mensaje automático de
  la PWA ⇒ sumarlo a esa regex.
- **Validado:** `node --check` OK. Redeploy.

### 139. Regla antifraude "30 minutos para validar comprobantes" en el prompt base
- El owner pegó en "Reglas del negocio" del panel un reporte de Telegram
  (royalmirtha947, 3/10, ERROR DE PLATA) + la explicación: los comprobantes
  enviados después de 30 min de la transferencia NO se cargan (estafa
  típica: A reclama al instante, B reclama el mismo pago a los 45 min → se
  cargaría 2 veces). El mensaje estándar del agente es "No podremos validar
  ya que excedió el tiempo límite…, solicite la reversión a su banco".
- **Fix (prompt base):** regla explícita: aplicar el límite y repetirlo es
  atención CORRECTA (no error_plata / sin_solucion / "no investigó"); solo es
  problema si hubo grosería, contradicción, o el comprobante claramente entró
  dentro de los 30 min y lo rechazaron igual.
- Recordatorio al owner: en el cuadro del panel van REGLAS ("cuando X, lo
  correcto es Y"), no reportes pegados con nombres y puntajes.
- **Validado:** `node --check` OK. Redeploy.

### 138. Criterio "la pelota del lado del cliente" en el prompt de auditoría (3 falsos positivos del owner)
- Casos reportados (Telegram 00:54-01:02, todos 6/10 con sin_solucion /
  respuesta_pobre): (a) cliente escribe "Disculpe?" sin contexto y el agente
  responde "hola, ¿cómo puedo ayudarte?"; (b) agente resetea clave, cliente
  dice "sigo sin poder entrar", agente pide captura, cliente no vuelve;
  (c) ídem con "no puedo entrar". El owner: si el cliente deja de responder
  después de que el agente se ocupó, es porque resolvió; lo que cuenta es la
  intención de nuestro lado.
- **Fix (prompt base, `chatAuditAiService.SYSTEM`):** sección "CUÁNDO ALGO NO
  ES SIN SOLUCIÓN NI RESPUESTA POBRE": último mensaje relevante del agente +
  cliente en silencio = resuelto; mensajes ambiguos ("Disculpe?", "hola") →
  "¿en qué te ayudo?" es la respuesta correcta EN CONTENIDO, pero **la demora se
  juzga aparte, siempre** (corrección del owner: "si hay demora hay demora y
  punto"); "no puedo entrar" + reset/
  pedido de captura sin respuesta = pudo entrar; no exigir cierre formal.
- **Convención acordada con el owner:** criterios GENERALES de evaluación →
  se los pasa al asistente y van al prompt base (versionado, replicable);
  reglas operativas/puntuales del proyecto → cuadro "Reglas del negocio" del
  panel.
- Nota: esos 3 llegaron a Telegram con 6/10 → el umbral "Alertar si puntaje ≤"
  está por encima del default (4). Cuando las reglas estén afinadas, bajarlo.
- **Validado:** `node --check` OK. Solo backend → redeploy.

### 137. Auditoría IA: analiza SOLO la ÚLTIMA charla (no todo el día)
- **Pedido del owner:** si el cliente habló a las 14, 18, 20 y 22 hs, que se
  audite y reporte únicamente la charla de las 22 hs (la completa), no un
  tramo que mezcle todo el día ni una conversación vieja.
- **Fix (`_auditConversation`):** los mensajes cargados desde `lastAuditMsgAt`
  (o 24 h) se cortan en "charlas" por pausas ≥ `sessionGapMinutes` (default
  60, editable en Config privada → "Pausa que separa charlas"); se audita SOLO
  la última. Las anteriores quedan cubiertas por `lastAuditMsgAt` (no se
  auditan después). `periodStart/End` reflejan esa charla y el Telegram
  agrega "🕒 Charla de HH:MM a HH:MM (N msjs)". Helper `_auditCountMessages`
  extraído de `_auditLoadMessages`.
- **Validado:** `node --check` OK. admin-sw v28 → v29. Redeploy.

### 136. Auditoría IA: REGLAS DEL NEGOCIO (default + editables desde el panel) + botón "❌ Falso positivo"
- **Reporte del owner (Telegram 00:23):** la IA marcó "sin solución" retiros
  donde el agente explicó que con bono hay que duplicar/triplicar antes de
  retirar. Eso es atención CORRECTA. Pregunta: "¿cómo se arma la IA a
  precisión para que funcione tal cual quiero?".
- **Respuesta implementada = reglas del negocio en dos niveles:**
  1. **Default en el prompt** (`chatAuditAiService.SYSTEM`, sección "REGLAS DEL
     NEGOCIO"): retiros con bono ⇒ rollover explicado = correcto (no
     sin_solucion / error_plata / promesa_incumplida); cargas y pagos se
     ejecutan FUERA del chat → la falta de confirmación en la charla no es
     problema; "Recibimos tu solicitud de retiro…" es la respuesta correcta.
  2. **Editables por el owner**: `auditconfig.extraRules` (≤8000 c.) →
     textarea "📜 Reglas del negocio para la IA" en 🔐 Config privada →
     Auditoría; van como 2º bloque `system` DESPUÉS del breakpoint de cache,
     con "PRIORIDAD sobre todo lo anterior". Aplica a la próxima auditoría.
- **Bucle de afinado:** en la lista de Auditoría, botón **❌ Falso positivo**
  (además de "Marcar visto"): pide el motivo, marca `falsePositive:true`
  (campo nuevo en ChatAudit) y esa auditoría sale del ranking de agentes.
  `GET /api/admin/audit/false-positives` lista los últimos 100 con motivo
  para convertirlos en reglas. Método: cada falso positivo → una línea nueva
  en "Reglas del negocio".
- **Validado:** `node --check` OK en todo; HTML 616/616, ids únicos.
  **admin-sw v27 → v28.** Redeploy.

### 135. Auditoría: los mensajes AUTOMÁTICOS del cliente (reembolso reclamado, pedido de CBU) ya no cuentan como "sin respuesta"; el reclamo de reembolso no abre el chat
- **Primeras alertas reales en Telegram (owner, 23:40):** tres falsos
  positivos del mismo tipo: (a) IA 5/10 "el reclamo de reembolso daily quedó
  sin respuesta"; (b) regla SIN RESPUESTA por "💳 Solicito los datos para
  transferir (CBU)"; (c) regla SIN RESPUESTA por "🎁 Reembolso daily
  reclamado". Los tres son mensajes que genera la app al tocar un botón y que
  el sistema responde solo: ningún agente tiene que contestarlos.
- **Fix:** `_isAutoClientMessage(content)` (reembolso reclamado —reusa
  `_isRefundClaimNotice`— o "💳 Solicito los datos para transferir").
  `_auditLoadMessages` ahora devuelve `userMsgs` = mensajes REALES del
  cliente y `unanswered` = reales sin NINGÚN mensaje posterior (agente o
  sistema). `_auditConversation`: sin mensajes reales, o sin agente pero todo
  respondido → no audita (marca el tramo como visto, no gasta IA); la regla
  `sin_respuesta` usa `unanswered`. La transcripción etiqueta esos mensajes
  como `[CLIENTE-AUTOMÁTICO]` y el prompt le dice a la IA que NUNCA los cuente
  como sin respuesta/demora.
- **Pedido extra del owner:** "cuando reclaman un reembolso debería aparecer
  cerrado, no abrirse el chat". Ya no reabría uno cerrado (excepción vieja),
  pero si el cliente NO tenía ChatStatus, el upsert lo CREABA con status
  'open' por default → aparecía en Abiertos. Ahora en ambos caminos (HTTP y
  socket) el aviso de reembolso hace `$setOnInsert: {status:'closed',
  closedBy:'system'}`.
- **Validado:** `node --check` OK. Las auditorías falsas ya creadas quedan en
  el panel (marcar visto). Redeploy.

### 134. Encuesta 👍👎: ahora sale DESPUÉS del mensaje de carga/pago (salía antes) + nota interna también con 👍
- **Captura del owner (Render/EB, 08:36):** la encuesta llegó a las 08:36:58 y
  "¡Carga acreditada!" a las 08:37:00 → orden invertido. Causa: el hook estaba
  en `recordUserActivity('deposit')`, que corre ANTES del mensaje al cliente
  (en el medio hay bono automático + lectura de saldo en JUGAYGANA, más de 2 s).
- **Fix:** el hook se sacó de `recordUserActivity` y se puso en los puntos
  exactos, después del `emit('new_message')` al cliente: auto-carga hgcash,
  carga manual del panel, `notifyPayoutPaid` (pago) y carga self-service
  (después de registrar actividad; solo manda si un agente habló en 24 h).
  Sigue el delay de 2 s → la encuesta aparece siempre DEBAJO de la confirmación.
- **Dónde se ve la respuesta:** 👍 → nota interna verde "👍 El cliente calificó
  BIEN la atención" (nuevo) + cuenta en el ranking de Auditoría. 👎 → nota
  interna "👎 El cliente calificó MAL…" con el motivo, alerta Telegram, fila en
  Auditoría → "Calificaciones negativas" y auditoría IA inmediata del tramo.
- **Validado:** `node --check` OK; rutas sin cambios de posición (sin riesgo TDZ).

### 133. 🔴 Deploy de #132 tumbó el server (502): rutas registradas antes de `const authMiddleware` (TDZ) — FIX
- **Síntoma:** deploy 2026-08-27 23:03 UTC → 502 Bad Gateway en todo; el owner
  volvió a la versión anterior. Logs (web.stdout.log, ambas instancias):
  `ReferenceError: Cannot access 'authMiddleware' before initialization` en
  `server.js:2937` (`app.post('/api/chat/rating', authMiddleware, …)`), en
  loop de reinicio cada 2 s.
- **Causa:** en #132 puse las 7 rutas de auditoría/👍👎 junto a las funciones
  (~L2600, antes del webhook hgcash), pero `authMiddleware` es un `const`
  definido en ~L3270 → al evaluar el módulo la ruta se registra antes de la
  inicialización (temporal dead zone) y el proceso muere al arrancar.
  `node --check` NO lo detecta (es error de runtime, no de sintaxis). Las
  funciones (`_auditConversation`, etc.) sí pueden estar ahí (hoisting).
- **Fix:** las 7 rutas se movieron al bloque de Config privada (después de
  `verify-sms-password`, antes de `/private-config/password`), con comentario
  de advertencia. Scan hecho: ninguna otra `app.*` usa un middleware antes de
  su `const` (la única anterior es `app.use('/api/', generalLimiter)` y ese
  const está arriba). Regla nueva en CLAUDE.md.
- **Validado:** `node --check` OK. **Necesita redeploy** (es el mismo #132 +
  este fix). Nada de #132 llegó a correr en producción (el proceso nunca
  levantó), así que no hay datos ni efectos a limpiar.

### 132. AUDITORÍA DE ATENCIÓN en 3 capas + encuesta 👍👎 al cliente + alertas a Telegram
- **Pedido del owner:** con ~10 chats/segundo en 10 proyectos es imposible
  revisar todo a mano; quiere control del 100% de la atención (mal trato,
  malas respuestas, sin solución). Un solo empleado supervisa y no llega.
  Aclaración posterior: la encuesta 👍👎 NO al cerrar el chat (se cierra y
  reabre varias veces por charla) sino **cuando se resuelve de verdad: tras
  una carga acreditada o un pago hecho**.
- **Arquitectura (todo en server.js, bloque "AUDITORÍA DE ATENCIÓN"; modelos
  `ChatAudit` y `ChatRating` permanentes; servicios `chatAuditAiService.js` y
  `telegramAlertService.js`; campos nuevos en ChatStatus: `auditLockAt`,
  `lastAuditAt`, `lastAuditMsgAt`, `lastRuleAlertAt`, `ratingRequestedAt`):**
  · **Capa 1 — reglas sin IA, en vivo.** `_auditRulesOnUserMessage` (hook junto
    a `delayClockOnUserMessage` en HTTP y socket): regex de insultos y de
    quejas ("estafa", "no me cargan", "hace X horas", "denuncia"…) + mensaje
    repetido 3× en 15 min → nota interna al chat ("⚠️ ALERTA DE ATENCIÓN…
    cliente molesto"), `ChatAudit(source:'rules')` y Telegram. Throttle 30 min
    por cliente ATÓMICO (`ChatStatus.lastRuleAlertAt`, multi-instancia).
    `_auditRulesOnClose` (los 2 cierres manuales): se cerró con `pendingSince`
    en curso → bandera `cerrado_sin_responder` con el agente que cerró.
  · **Capa 2 — IA por conversación.** Cron `_runChatAuditTick` cada 5 min:
    ChatStatus con `lastMessageAt` quieto ≥ `idleMinutes` (20) y mensajes
    nuevos desde `lastAuditMsgAt` (máx. `maxPerTick`=40 por corrida). Claim
    atómico `auditLockAt` (10 min). Tramo = desde el último mensaje auditado
    (o `lookbackHours`=24). Sin mensajes de agente → `sin_respuesta` (puntaje
    2, sin gastar IA; salvo que solo haya bienvenida/confirmación automática).
    Con agente → `chatAuditAi.auditTranscript` (default `claude-sonnet-5`,
    effort low, salida estructurada: puntaje 1-10, banderas, resumen, cita,
    agente responsable, resuelto, cliente enojado). Rúbrica: trato >
    comprensión > solución > plata > tiempos. Transcripción con horas ART,
    `[SISTEMA]` para automáticos, imágenes como `[imagen/comprobante]`.
    Costo ≈ US$0,003-0,006 por chat. `POST /api/admin/audit/run/:userId`
    audita ya.
  · **Capa 3 — humano.** Panel → **🕵️ Auditoría** (solo admin general):
    tiles (auditados, promedio, alertas de reglas, pendientes, 👍/👎),
    ranking por agente (prom., malos ≤4, con bandera, mal trato, sin
    solución, 👍, 👎), calificaciones negativas con motivo, lista de
    auditorías con filtros (pendientes / marcadas / todas / buenas, bandera,
    agente, cliente, período) + "Abrir chat" + "Marcar visto" (con nota).
    Badge rojo en el nav con pendientes (refresh 5 min). **Telegram:**
    `_auditAlert` manda si puntaje ≤ `minScoreAlert` (4) o bandera en
    `alertFlags`; mensaje con dominio del proyecto (mismo bot+grupo para los
    10 proyectos), puntaje, banderas, agentes, resumen, cita y **link al chat**
    `…/adminprivado2026/?chat=<userId>&u=<username>` (deep-link: admin.js lo
    consume tras login y abre la conversación).
  · **👍👎:** `_scheduleRatingRequest` desde `recordUserActivity(type
    'deposit')` (cubre carga manual, auto hgcash y self-service) y desde
    `notifyPayoutPaid`. **2 s** después (owner: a los 45 s el cliente ya se fue) manda Message `type:'system'` con
    `metadata.kind:'rating_request'` (texto editable `/sys_rating_request`),
    solo si un agente humano habló en las últimas 24 h y con tope atómico
    `ratingCooldownHours` (6) por cliente. La PWA (chat.js,
    `buildRatingCardHtml`) pinta 2 botones; 👎 abre textarea "Contanos qué
    pasó. Lo va a leer un supervisor". `POST /api/chat/rating` → `ChatRating`
    (1 por mensaje; el motivo puede llegar después), `metadata.rated` en el
    Message, nota interna, Telegram (al llegar el motivo, o a los 3 min si no
    lo manda) y auditoría IA inmediata del tramo. Respuestas editables
    `/sys_rating_thanks` y `/sys_rating_thanks_negative`. **El GET de mensajes
    ahora proyecta `metadata`** (antes no viajaba a la PWA).
- **Config (🔐 Config privada → card "Auditoría + Telegram", `Config['auditconfig']`):**
  enabled, rulesEnabled, ratingEnabled, model, effort, idleMinutes,
  minScoreAlert, alertFlags, ratingCooldownHours, maxPerTick, lookbackHours,
  telegram {botToken (enmascarado), chatId} + botón "Probar Telegram". Env
  fallback: `AUDIT_AI_MODEL`, `TELEGRAM_ALERT_BOT_TOKEN`, `TELEGRAM_ALERT_CHAT_ID`.
  La API key es la misma de comprobantes. Endpoints: `POST
  /api/admin/private-config/audit`, `/telegram-test`; `GET /api/admin/audit/
  {list,agents,ratings}`, `POST /api/admin/audit/:id/review`,
  `/ratings/:id/review`.
- **Validado:** `node --check` OK en todo (server.js, 2 modelos, 2 servicios,
  chat.js, admin.js, admin-sw). HTML del panel: 615/615 divs, 26/26
  sections, ids únicos. **admin-sw v26 → v27.** PWA: solo chat.js (SWR) → sin
  bump de `?v`. Back necesita redeploy. **PROBAR tras deploy:** (1) Config
  privada → Auditoría: cargar token+chat id → "Probar Telegram"; (2) hacerle
  una carga a un cliente con el que un agente habló → a los 2 s le llega la
  encuesta; tocar 👎 y escribir motivo → nota interna + Telegram + fila en
  Auditoría; (3) esperar 20 min de una charla quieta → aparece auditada con
  puntaje; (4) escribir como cliente "no me cargan, estafa" → alerta de regla
  al instante; (5) abrir el link del Telegram → el panel abre ese chat.
- **Limitaciones conocidas:** `_repeatMap` (mensaje repetido) es por
  instancia; la rúbrica va a necesitar 2-3 semanas de ajuste con el
  supervisor (falsos positivos esperables al inicio: subir `minScoreAlert`
  o quitar banderas de `alertFlags` desde el panel). Costo: ~10k chats/día
  ≈ US$30-60/día con sonnet-5 (bajar a haiku-4-5 desde el panel si hace falta).

### 131. Auto-carga hgcash: el guard "POSIBLE DUPLICADO (<8 min)" ya no frena una SEGUNDA transferencia real
- **Reporte del owner (captura):** cliente mandó $2.000, comprobante verificado
  único (op. distinta), y la auto-carga igual frenó con "⚠️ POSIBLE DUPLICADO —
  ya se le cargó $2.000 hace pocos minutos" porque había cargado $2.000 un
  rato antes. Coelsa y horario eran otros.
- **Causa:** la "red de seguridad" de `hgcashAutoCarga` miraba SOLO "mismo
  usuario + mismo monto + deposit en <`duplicateGuardMinutes`(8) min" en
  Transaction, sin distinguir si esa carga anterior era OTRA transferencia. El
  candado real contra doble acreditación es `HgcashCharge` (índice único por
  coelsa) y ya había pasado; el guard existe para el caso "el agente cargó a
  mano y DESPUÉS llega el aviso del banco" (manual sin coelsa).
- **Fix:** una carga reciente del mismo monto cuenta como posible duplicado
  SOLO si no se puede probar que es otra transferencia: auto-carga hgcash con
  `metadata.movementId` distinto → no cuenta; carga manual que consumió otro
  movimiento (`BankMovement manual_charged`, mismo monto, ventana, movementId
  distinto) → no cuenta (una por manual); carga manual sin movimiento asociado
  → SÍ cuenta (caso original). Si no queda ninguna "inexplicada", la carga
  sigue sola; se loguea `[hgcash] N carga(s) reciente(s)… son OTRAS transferencias`.
- **Validado:** `node --check` OK. Solo backend → redeploy.

### 130. SMS Masivo: la clave se exige del lado SERVER en preview y envío
- Cierra la nota de #129: `POST /api/admin/bulk-sms` y `/bulk-sms/preview`
  ahora reciben `password` en el body y lo verifican con `_smsPasswordCheck`
  (helper compartido con `verify-sms-password`: hash de Config privada, env
  solo fallback). Sin clave válida → 401 `{code:'SMS_PASSWORD'}` (500 si no
  hay clave definida en ningún lado). `preview` suma `sensitiveLimiter`.
- **Panel:** la clave verificada en el modal se retiene en `_smsPassword` y
  viaja en cada preview/envío; ante `SMS_PASSWORD` el panel re-bloquea la
  sección y vuelve a pedirla (`_smsRelock`).
- **Validado:** `node --check` OK (server.js, admin.js). Mismo deploy (v26).

### 129. SMS Masivo usa la misma clave de "🔐 Config privada" (adiós SMS_MASIVO_PASSWORD en SSM)
- **Pedido del owner:** mover la clave de SMS Masivo al esquema nuevo.
- **Cambio (`POST /api/admin/verify-sms-password`):** si ya hay clave del
  sector privado (hash en `Config['privateconfigpass']`) se verifica contra ESA
  (bcrypt) y la env se ignora. Fallback a `SMS_MASIVO_PASSWORD` (SSM) SOLO
  mientras no se haya definido la clave del sector — sin ventana rota. Sin
  ninguna de las dos → error claro "Definí primero la clave en 🔐 Config
  privada". Se le sumó `sensitiveLimiter` (antes no tenía rate limit).
- **Panel:** el modal de SMS dice "Clave del sector privado (la misma de 🔐
  Config privada)", Enter envía, y muestra el error real del server.
- **Una vez definida la clave desde el panel, `SMS_MASIVO_PASSWORD` se puede
  borrar de SSM.**
- ~~Nota: bulk-sms no exigía la clave del lado server~~ → cerrado en #130.
- **Validado:** `node --check` OK (server.js, admin.js). Mismo deploy que #128
  (admin-sw sigue en v26).

### 128. Panel: sección "🔐 Config privada" con clave propia (hash en DB) → la IA de comprobantes se configura sin código ni SSM
- **Pedido del owner:** que la IA se configure desde el panel, en un sector
  privado con clave, "para que no sea todo código o SSM".
- **Clave del sector:** propia (distinta del login), guardada como **hash
  bcrypt en `Config['privateconfigpass']`**. La primera vez la define el admin
  general desde el mismo panel (formulario "Definir clave"); no vive en SSM ni
  en código (a diferencia de `SMS_MASIVO_PASSWORD`, que sigue en SSM). El
  server NO guarda "sesión desbloqueada": cada escritura exige la clave en el
  body; el panel la retiene en memoria solo mientras el sector está
  desbloqueado (`_pcPassword`; "Bloquear" la borra). Endpoints (solo
  `role==='admin'` + `sensitiveLimiter` 10/15 min contra fuerza bruta):
  `GET /api/admin/private-config/status` · `POST …/setup` (solo si no hay
  clave) · `POST …/unlock` · `POST …/ai` · `POST …/password`. **Si se olvida
  la clave:** borrar el doc `privateconfigpass` de Config en Atlas → el panel
  vuelve a pedir definirla.
- **Config de IA (`Config['aiconfig']`):** `enabled`, `model` (select con
  opus-5 / sonnet-5 / opus-4-8 / haiku-4-5 + "otro" libre), `effort`
  (low/medium/high), `apiKey` (opcional, formato `sk-ant-…`; pisa la de SSM;
  al panel vuelve solo enmascarada `••••1234`; checkbox para borrarla y volver
  a SSM), `extraRules` (texto libre ≤4000 c. que se agrega al prompt como
  segundo bloque `system`, después del breakpoint de cache). Prioridad:
  **panel > env/SSM > default del código**.
- **Aplicación en runtime:** `comprobanteAiService.applyConfig(cfg)` +
  `getEffectiveConfig()`; server.js la carga en `initializeData()` y la
  **refresca cada 60 s** (`_loadAiConfigIntoService`, multi-instancia) y al
  guardar la aplica al instante en la instancia que atendió el POST.
  `isEnabled()` ahora también respeta `enabled:false` del panel.
- **Panel:** nav "🔐 Config privada" (solo admin general, patrón
  `nav-item-sms-masivo`), `#privateConfigSection` con card de candado
  (definir / desbloquear / bloquear / cambiar clave) y card de IA con estado
  "En uso ahora" (modelo, fuente, esfuerzo, key). Funciones `loadPrivateConfig`,
  `setupPrivateConfigPassword`, `unlockPrivateConfig`, `savePrivateAiConfig`,
  `changePrivateConfigPassword`, `renderPrivateAiConfig`.
- **Validado:** `node --check` OK (server.js, comprobanteAiService.js, admin.js,
  admin-sw.js); 589/589 divs, 25/25 sections, ids únicos. **admin-sw v25 →
  v26.** Back necesita redeploy. **PROBAR:** entrar como admin general →
  Config privada → definir clave → desbloquear → cambiar modelo a sonnet-5 y
  guardar → "En uso ahora" refleja el cambio; mandar un comprobante y ver en
  el log `[comprobante-ai]` / en la colección Comprobante el campo `model`.
  Con un depositor la sección no debe aparecer.

### 127. Paquete de réplica para los repos hermanos (`docs/replicas/`)
- El owner pidió "toda la implementación para copiar y pegar en los demás
  proyectos". Quedó en el repo (Tails no persiste nada local):
  `docs/replicas/2026-08-27-comprobantes-hgcash-retiros.patch` (diff exacto de
  #124 + #125 + #126 sobre server.js, comprobanteAiService.js y Comprobante.js;
  verificado con `git apply --check`) y `docs/replicas/README-2026-08-27.md`
  (opción A `git apply`, opción B a mano con los bloques a pegar y un prompt
  para el asistente del otro repo, checklist post-deploy). NO incluye el
  rename de la PWA (específico de cada proyecto).

### 126. IA de comprobantes: modelo Opus 5 + salida estructurada + prompt que distingue CBU/CUIT de N° de operación + duplicados "posibles" en vez de "YA UTILIZADO"
- **Queja del owner:** "la IA es muy inútil a veces": (a) hay N° de comprobante Y
  CBU en la imagen y devuelve el CBU como N° de operación; (b) marca
  "COMPROBANTE YA UTILIZADO POR @x" cuando nunca fue usado por nadie.
- **Causas:** (a) el modelo era `claude-haiku-4-5` (el más chico) con un prompt
  de una línea por campo; el server descartaba el N° si era IGUAL al CBU leído o
  ≥18 dígitos, pero no si era un pedazo del CBU, y aunque lo descartara dejaba
  el valor en `operationNumber` → el agente veía "op. N°<CBU>" en el chat. (b) La
  huella de fallback sin N° de operación era `monto|origen|cbuOrigen|fecha` con
  `fecha` OPCIONAL: sin fecha, cualquier transferencia anterior de la misma
  persona por el mismo monto (o dos del mismo día) daba "🚨 YA UTILIZADO".
- **`src/services/comprobanteAiService.js` (reescrito):**
  · Modelo default **`claude-opus-5`** (era haiku-4-5). Sigue configurable con
    `COMPROBANTE_AI_MODEL` (⚠️ si esa env está seteada en EB/SSM con haiku,
    PISA el default: borrarla o ponerla en `claude-opus-5`/`claude-sonnet-5`).
    Costo aprox. por comprobante: ~US$0,01-0,02 (era ~0,003).
  · **Salida estructurada** (`output_config.format` = json_schema con las 12
    claves, `additionalProperties:false`): la API garantiza JSON válido.
    `parseJsonLoose` queda de red de seguridad.
  · Prompt nuevo en `system` (cacheable) con reglas explícitas: CBU = 22
    dígitos, CUIT = 11 con formato XX-XXXXXXXX-X, alias = palabras con puntos →
    NUNCA son N° de operación; lista de etiquetas válidas ("Número de
    operación", "Referencia", "ID de transacción"…); origen vs destino; monto;
    null antes que un dato dudoso. Campos nuevos: `numero_operacion_etiqueta`
    (la etiqueta impresa junto al número) y `hora` separada de `fecha`.
  · `effort: 'medium'`, `max_tokens 4096` (thinking adaptativo cuenta contra
    max_tokens), timeout 90 s, refusal-fallback beta (`fallbacks:'default'`
    + header `server-side-fallback-2026-07-01`) con reintento sin la beta ante
    HTTP 400; `stop_reason:'refusal'` → error controlado.
- **server.js (`analyzeComprobanteFromMessage`):**
  · Descarta el N° también si la ETIQUETA dice cbu/cvu/cuit/cuil/alias/cuenta/
    tarjeta/cliente/dni, o si son ≥8 dígitos contenidos en el CBU origen/destino
    (pedazo del CBU). Todo N° descartado pasa a `operationNumberRejected`
    (auditoría) y `operationNumber` queda null (el chat muestra "s/N°
    operación"; el match hgcash no lo usa).
  · Huella de fallback EXIGE fecha y suma la hora: `monto|origen|cbu|fecha|hora`.
    Sin fecha → sin huella → estado `no_key` ("verificá a mano"), no falso
    duplicado.
  · Aviso de duplicado de OTRO usuario en 3 niveles: imagen idéntica → "🚨 YA
    UTILIZADO"; mismo N° de operación → "🚨 YA UTILIZADO (mismo N°…)"; solo
    combo de datos → "⚠️ POSIBLE comprobante repetido… puede ser otra
    transferencia legítima o error de lectura, compará a ojo".
- **Modelo Comprobante:** campos nuevos `operationLabel`, `operationNumberRejected`,
  `paymentTime` (sin migración).
- **Validado:** `node --check` OK (server.js, comprobanteAiService.js,
  Comprobante.js). No se puede probar la API localmente (sin node_modules ni
  key): **probar tras deploy** con 2-3 comprobantes reales (Mercado Pago con
  "Número de operación" + CBU visible; uno de banco con "Referencia"; y el
  mismo comprobante reenviado por otro usuario) y mirar el log
  `[comprobante-ai]` por errores 400 del schema/beta.

### 125. Auto-carga hgcash: comprobante a un CBU de OTRO proyecto (mismo titular) ya NO conecta
- **Reporte del owner (Telegram de los agentes):** a un cliente se le cargó
  automático un comprobante cuya transferencia había ido al CBU `…212` del
  equipo de Nardo (OTRO proyecto). Los proyectos usan CBUs distintos con el
  MISMO titular ("CUATRO P MOVIL S.A."). Justo había acá un movimiento
  pendiente por el mismo monto (alguien había enviado ese monto a nuestro CBU)
  y coincidió. **Aclaración del owner:** los webhooks de hgcash son SIEMPRE
  del CBU propio — nunca llega un evento de otro CBU; el problema es del lado
  del comprobante.
- **Causa en el código:** la regla (2) del match (`_comprobanteMatchesMovement`,
  monto + nombre de origen + "destino consistente") aceptaba el destino por
  **nombre del titular** (`_destConsistentOk` → `movement.toName` o
  `cfg.accountName`), y el titular es idéntico en todos los proyectos → un
  comprobante con CBU destino `…212` pasaba como "consistente" y se cargaba
  acá plata que había entrado allá.
- **Fix (server.js, sin fricción para el caso normal):**
  · `getHgcashConfig()` agrega `ownCbus` = `hgcash.cbu` + `Config['cbu'].number`
    (solo dígitos, ≥6). En el match se suma el `toCBU` del movimiento (siempre
    propio). Helpers `_cbuSameAccount` (compara por SUFIJO ≥6 dígitos porque
    muchos comprobantes muestran el CBU recortado) y `_comprobanteForeignCbu`.
  · **Si el comprobante MUESTRA un CBU destino, ese CBU manda:** si no coincide
    con ninguno propio, `_destConsistentOk` devuelve false (el titular ya no
    cuenta como prueba). Si el comprobante no trae CBU (solo titular o nada),
    TODO sigue igual que antes → las cargas normales conectan igual.
  · `hgcashMatchFromComprobante` lo detecta ANTES de buscar candidatos: marca
    el comprobante `bankMatchStatus:'other_cbu'` (enum nuevo en el modelo
    Comprobante; queda fuera de todo match futuro, también del que dispara el
    webhook) y avisa al agente con nota interna "⛔ Este comprobante va a OTRO
    CBU (…212), no al de este proyecto (…xxxx). NO se auto-carga…". NO toca
    ningún movimiento: la transferencia pendiente sigue esperando a SU
    comprobante real.
  · **También por ALIAS:** el campo `cbu_destino` de la IA trae "CBU/CVU o
    alias". Si el comprobante muestra alias en vez de CBU, se compara
    (normalizado, minúsculas sin espacios) contra `Config['cbu'].alias`
    (`cfg.ownAlias`); alias distinto → mismo tratamiento `other_cbu`.
  · **Si el comprobante NO muestra ni CBU ni alias de destino, no hay forma de
    distinguir el proyecto** (el titular es el mismo): queda el criterio de
    siempre (monto + nombre de origen + ventana + ambigüedad, o N° de operación
    == coelsa que es definitivo). Ese caso residual sigue siendo posible pero
    requiere la triple coincidencia; el owner prefiere eso a frenar cargas.
  · Sin CBU/alias propio configurado (`hgcash.cbu`, `Config.cbu.number` y
    `Config.cbu.alias` vacíos) no se puede juzgar → se comporta como antes.
    **Verificar en el panel que el CBU de hgcash y el CBU + alias que se
    muestran al cliente estén cargados.**
- **Validado:** `node --check` OK (server.js, Comprobante.js). Solo backend →
  sin bump de `?v`. Back necesita redeploy. **PROBAR:** mandar un comprobante
  con CBU destino ajeno → nota ⛔ en el chat y sin carga; uno al CBU propio
  → carga como siempre. Lección para el repo hermano (mismo código).

### 124. Retiros: "No se pudo leer el saldo del cliente para descontar" = JUGAYGANA/proxy, pero el código NO reintentaba + la app instalada pasa a llamarse AUTOREEMBOLSOS
- **Reporte del owner (captura de un agente, días previos):** al confirmar un
  retiro de $15.000 el panel mostraba la nota interna "⚠️ No se pudo leer el
  saldo del cliente para descontar $15.000. Reintentá en unos minutos" y no
  descontaba de JUGAYGANA. "Ahora se solucionó" — ¿código o JUGAYGANA?
- **Diagnóstico: las dos cosas.** El origen del fallo es JUGAYGANA/el proxy
  (timeout, HTML de Cloudflare o el proxy saturado de #122 — justamente esos
  días); por eso "se arregló solo" al bajar el tráfico a JUGAYGANA. PERO el
  código lo amplificaba: el paso 1 de `_deductChipsAtConfirm` (server.js) leía
  el saldo con `jugayganaMovements.getUserBalance` = **UNA sola llamada** sin
  retry (encima vía `getUserInfoByName`, que colapsa "falló la API" con "no
  existe"), mientras que TODAS las demás lecturas de saldo del server usan
  `getUserBalanceWithRetry`. Un solo timeout tumbaba la confirmación entera.
  Que "no descuente" es lo CORRECTO: el flujo aborta ANTES de tocar plata y
  deja el payout en `failed`, que el agente puede volver a pagar (el endpoint
  `/pay` acepta `pending_review` y `failed`).
- **Fix:** paso 1 pasa a `getUserBalanceWithRetry` (3 intentos, 500/1000 ms
  entre medio, igual que el resto). Si aun así falla, la nota interna y el
  error del payout ahora dicen la CAUSA real (`errToString` del error de
  JUGAYGANA), aclaran "No se descontó nada" y que hay que reintentar el pago.
  El paso 4 (verificación anti-fantasma post-descuento) ya usaba retry.
- **(2) Nombre de la app instalada → AUTOREEMBOLSOS.** El ícono de la PWA se
  llamaba "VIPCARGAS" porque este repo es el gemelo de vipcargas. Cambiado en
  `public/manifest.json` (`name`, `short_name`, `description`, label de
  screenshot) y en `public/index.html` (`<title>`, `apple-mobile-web-app-title`
  —el que usa iOS—, `application-name`). NO se tocaron `id`/`scope`/`start_url`
  (cambiarlos haría que el navegador lo tome como OTRA app). Los textos de
  marketing dentro de la app ("Bienvenido a VIPCARGAS", logo `<h1>`, etc.)
  siguen diciendo VIPCARGAS — cambiarlos si el owner lo pide.
  ⚠️ **Instalaciones existentes:** Android/Chrome actualiza el nombre solo
  cuando re-verifica el manifest (puede tardar días o pedir confirmación);
  en iOS el nombre queda fijo al instalar → hay que borrar y reinstalar.
  Las instalaciones NUEVAS salen con el nombre nuevo desde el deploy.
- **Validado:** `node --check server.js` OK; manifest.json parsea. Cambio de
  HTML sin JS nuevo → sin bump de `?v` (index.html es navigate/network, el
  manifest es network-first en el SW). Back necesita redeploy (la nota del
  panel viene del backend; index.html/manifest se sirven cacheados por proceso
  → el redeploy los refresca).

## Sesión 2026-08-25

### 123. Panel: mensajes de sistema INTERNOS (adminOnly) en VERDE con etiqueta "🔒 INTERNO" (réplica #198 del gemelo)
- **Problema:** en el chat del panel todos los mensajes de sistema se veían
  naranjas iguales — imposible distinguir cuáles le LLEGARON al cliente
  (automáticos) de los internos del equipo (cierre de chat, alertas de bonus,
  comprobante repetido, etc.).
- **La distinción ya viajaba en los datos:** `adminOnly: true` (verificado en
  esta repo: el GET de mensajes lo proyecta —server.js `adminOnly: 1`— y los
  payloads de socket de `_emitAdminOnlyChatNote` lo incluyen). Solo se PINTA:
  cero backend.
- **Cambio (solo panel):** `createMessageElement` rama `type==='system'` (único
  punto de render: el camino en vivo delega acá, #21): `adminOnly===true` →
  clase `message system internal` + badge "🔒 INTERNO — el cliente NO lo ve"
  y sin ícono; NO interno → ícono 🤖 (`.icon-robot`, reemplaza al 🔒 que era
  engañoso: parecían internos y el cliente los había visto). CSS: internos en
  VERDE (`rgba(37,211,102,…)` + `#25d366`), automáticos quedan naranjas.
- **Validado:** `node --check` OK (admin.js, admin-sw.js); llaves CSS 311/311.
  **admin-sw bump v24 → v25.** Solo estáticos del panel → deploy y recargar.
  **PROBAR:** "Chat cerrado por..." y alertas internas en verde con etiqueta;
  confirmaciones de depósito/bono (que el cliente sí vio) en naranja con 🤖.

### 122. 🎯 CULPABLE IDENTIFICADO: saturación del camino a JUGAYGANA (proxy) — caches + menos polling
- **Evidencia de la instrumentación de #121 (logs con [slow-req], 20 min de
  datos):** 1.610 requests lentos y TODOS son endpoints que llaman a JUGAYGANA:
  `GET /api/balance/live` 1.226 veces (~2s c/u), `GET /api/refunds/status` 286
  (~4.5s, hace 4 llamadas NETWIN), claims ~6s, `admin/deposit` ~7s,
  `payouts/pay` ~11s, login ~3.6s. NINGÚN endpoint puro-Mongo aparece; el
  event-loop está limpio (una sola traba de 513ms) y el adapter Redis de
  Socket.IO está ACTIVO en ambas instancias ("multi-instance mode active").
- **La cadena:** cada PWA online consultaba su saldo cada 30s → cada consulta =
  1 llamada a JUGAYGANA vía el proxy residencial rotativo → con cientos de
  clientes son varias llamadas/segundo → el proxy/proveedor responde a ~2s →
  TODO lo que toca JUGAYGANA se arrastra (incluidas las acciones de los
  agentes: depósitos, pagos) → "el panel anda lento".
- **Fixes (bajar el tráfico a JUGAYGANA sin tocar flujos de plata):**
  1. `/api/balance/live` con **cache de 20s por usuario** + ante fallo de
     JUGAYGANA sirve el último saldo conocido (≤2 min, flag `stale`) en vez de
     400. El saldo real igual llega al instante por socket al acreditar cargas.
  2. **Poll del cliente 30s → 90s** (ui.js) + no pollea con la pestaña oculta.
     El poll es solo respaldo del socket `balance_updated`.
  3. `/api/refunds/status` con **cache de 3 min por usuario** (data de display;
     res.json interceptado para cachear sin reescribir el handler). Se INVALIDA
     en los 3 claims (`_invalidateRefundsStatus`: al entrar Y al terminar el
     claim, así un status concurrente no re-puebla el estado viejo). La puerta
     real del claim sigue siendo el índice único — el cache no toca plata.
  Caches en memoria por instancia con poda cada 10 min (unref).
- **Pendiente si sigue lento tras esto:** el proxy en sí (webshare residencial
  rotativo, ~2s por request). Opciones: plan mejor / proxy estático / revisar
  ancho de banda (ya se agotó una vez, #99). Decisión de plata del owner.
- **Validado:** `node --check` OK (server.js, ui.js). Cambio de JS puro → sin
  bump de `?v` (SW SWR revalida /js/ en la próxima carga, #90). Back necesita
  redeploy.

### 121. La teoría de capacidad de #120 QUEDÓ DESCARTADA — instrumentación para cazar la lentitud real
- **Datos nuevos (gráficos de CloudWatch del owner, 25/08 04:00 UTC):** CPU del
  entorno ~5% promedio con picos de 13%; saldo de créditos de CPU planchado en
  577 (llenos); instancias t3.medium; trigger de escalado ya estaba bien
  (CPUUtilization 70/30). Y los agentes reportan "está muy tranquilo, solo que
  tarda en cargar los chats" → lento SIN carga. **No es capacidad** (el
  razonamiento de #120 era plausible pero los gráficos lo refutan).
- **Sospechosos vigentes:** (1) MongoDB Atlas lento/saturado (cargar un chat es
  puro Mongo; revisar métricas del cluster en Atlas: tier, conexiones, latencia);
  (2) trabas cortas del event loop que el promedio de CPU esconde; (3) llamadas
  a JUGAYGANA en el camino de abrir chat. El log de healthd sigue roto → no hay
  latencias de requests en ningún lado, por eso se instrumenta:
- **Instrumentación agregada (server.js, siempre prendida, costo despreciable):**
  · `[slow-req]`: loguea todo request de /api/ que tarde >1.5s (método, ruta,
    ms, status, user). Umbral en `SLOW_REQ_MS`.
  · `[event-loop]`: tick de 1s; si el timer se corre >500ms, loguea la traba
    (detecta bloqueos del proceso invisibles en el promedio de CPU).
- **Cómo se usa tras el deploy:** dejar correr unas horas (ideal cruzar el pico
  nocturno) → EB → Registros → últimas 100 líneas o bundle completo → buscar
  `[slow-req]` (QUÉ endpoint es lento) y `[event-loop]` (si hay bloqueos). Además
  el arranque fresco vuelve a loguear si el adapter Redis de Socket.IO quedó en
  "multi-instance mode active" o cayó a single-instance (explicaría los mensajes
  "en visto": eventos que no cruzan entre instancias).
- **Validado:** `node --check` OK. Solo backend → sin bump de `?v`.
- **DATOS DE ATLAS (Query Insights, mismo día):** la query que carga los
  mensajes del chat tarda **1ms** → Mongo NO es lo que cuelga "Cargando
  mensajes" (buscar la traba en Node con [slow-req]/[event-loop]). Pero hay
  derroche real: (1) `chatstatuses` aggregate del listado de conversaciones:
  80.3k ejecuciones/día × 127ms = 2,8 h/día (falta índice status+lastMessageAt
  — lo recomienda Performance Advisor, crear DESDE ATLAS); (2) conteos
  filterless (`countDocuments()`) escaneando messages (62k docs, 492ms) y
  transactions (97k, 117ms) miles de veces/día; (3) `bankmovements` find de
  150ms examinando 10k docs (falta índice). Performance Advisor tiene 10
  recomendaciones de índices pendientes de revisar.
- **Fix aplicado (server.js):** `/api/admin/stats` y `/api/admin/sync-status`
  pasan los conteos sin filtro a `estimatedDocumentCount()` (metadata, ~0ms) y
  la suma de depósitos/retiros de hoy pasa de `find().lean()` + suma en JS a
  una agregación `$group` en Mongo. Display-only → el conteo estimado es
  equivalente en la práctica.
- **Performance Advisor (revisado con el owner):** de las 10 recomendaciones se
  crean SOLO 2 desde Atlas (sin deploy): `refundclaims {username, claimedAt}`
  (el buscador de Reembolsos reclamados de #116: 303ms escaneando 76k docs) y
  `bankmovements {matchedUserId, createdAt, matchStatus}` (589ms, flujo
  hgcashConsumeOnManualDeposit). Las otras 8 se DESCARTAN: consultas de ~1
  vez/día sobre `users` (que ya tiene 56 índices — sobre-indexada; el Advisor
  también sugiere borrar 22, pendiente de revisar con cuidado otro día porque
  varios pueden ser candados de idempotencia). El índice de `chatstatuses`
  {status, lastMessageAt} YA existe en el modelo — los 127ms del listado de
  conversaciones son el $lookup del último mensaje por chat (diseño, no falta
  de índice); optimizable a futuro bajando la frecuencia de polling del panel.

### 120. ANÁLISIS: Warning intermitente de EB + chats "en visto" = CAPACIDAD en el pico nocturno (no es bug)
- **Síntoma:** EB Warning↔Ok cada ~10 min ("TargetGroups reduced health") entre
  las 00:25 y 03:28 UTC del 25/08; agentes reportan chats que no cargan y
  respuestas que "quedan en visto" (el mensaje se guarda pero el cliente no lo
  ve en vivo). El owner reinició los app servers y "se arregló".
- **Análisis de logs (2 instancias, bundles completos):** CERO fallas — sin
  tormentas, sin OOM, sin errores de nginx/kernel/Redis/Mongo, app logueando
  normal durante toda la ventana. La correlación es de CARGA: el Warning ocurre
  EXACTAMENTE en el pico nocturno (21:30–00:30 ART; conexiones 344→565/h por
  instancia, pico previo de 947/h). Bajo pico, la instancia tarda de más en
  contestar algún health check del ELB por momentos → Warning; se recupera sola.
  Los síntomas de los agentes son la misma lentitud (eventos de socket demorados
  → "visto"; requests lentos → "Cargando mensajes…"). El reinicio coincidió con
  el fin del pico — VA A REPETIRSE cada noche si no se agranda la capacidad.
- **Recomendación (config EB, no código):** Configuración → Capacidad → subir
  mínimo de instancias 2→3 y/o subir el tipo de instancia (t3.small→medium).
- **Pendiente de código que aliviaría el pico (no hecho):** cachear
  `/api/refunds/status` (hoy 4 llamadas NETWIN a JUGAYGANA por CADA ingreso de
  usuario — lo más pesado por sesión, ver nota en #102).
- **Notas sueltas del análisis:** (a) los reportes de Telegram eran de agentes
  de GIROX (otro proyecto/entorno; NUEVOgirox también Warning y
  Paginaaaacreada-env-1 Degraded — misma receta, otro repo); (b) el logging de
  healthd (application.log de nginx) está ROTO en ambas instancias desde hace
  días (720 warns/h "does not exist") → EB no tiene métricas de requests, la
  salud sale solo del ELB; inofensivo pero explica la poca visibilidad;
  (c) el ssm-agent loguea "Failed to connect to Systems Manager" cada ~15 min
  en ambas instancias desde siempre (ruido crónico, probable permiso IAM).

## Sesión 2026-08-22

### 119. Buscador en Ruleta diaria + "cerrar sesiones" no mata la sesión propia + fix Registrarse en iPhone
- **(1) Buscador de usuario en la sección Ruleta diaria del panel.** Input
  `#rouletteSearchInput` junto al selector de días (debounce 350ms + Enter +
  guard anti-race). Filtra server-side la tabla "Quién ganó qué" — el endpoint
  `GET /api/admin/roulette/history` pasa de match EXACTO de `username` a
  substring case-insensitive (`escapeRegex`, término en minúsculas porque el
  campo se guarda lower, máx 40 chars). Las tarjetas de stats siguen mostrando
  el total del período. Título y empty-state reflejan la búsqueda.
- **(2) "Cerrar todas las sesiones" al cambiar la clave ya NO desloguea a la
  sesión que hace el cambio** (pedido del owner). Antes: el bump de
  `tokenVersion` invalidaba TODOS los tokens (incluido el propio) y el front
  forzaba re-login. Ahora los DOS endpoints (`/api/auth/change-password` y
  `/change-password/pending`) emiten un **token nuevo** (payload idéntico al
  login, 90d, con el tokenVersion nuevo) en el campo `token` de la respuesta
  cuando `closeAllSessions` — las demás sesiones mueren en su próximo request,
  esta sigue. `auth.js` guarda el token (localStorage + VIP.state) en los dos
  caminos (normal y entrada temporal) y el toast pasa a "Se cerraron las demás
  sesiones. Esta sesión sigue activa". **Fallback:** si el backend viejo no
  manda `token` (rolling deploy), se mantiene el comportamiento anterior
  (re-login) — sin ventana rota en ninguna dirección.
- **(3) iPhone: "Registrarse" no se dejaba presionar.** Causa: el botón
  flotante "📱 Agregar a Inicio" (`#pwaInstallButton`, position:fixed,
  z-index 9999, bottom ~80px) se muestra SIEMPRE en iOS (no hay
  beforeinstallprompt) y en pantallas cortas quedaba fijo ENCIMA del botón
  "📝 Registrarse" del login → el toque se lo comía el flotante (abría las
  instrucciones de instalación o no hacía "nada" visible). Fix: el flotante
  NO se muestra mientras `#loginScreen` esté visible (además instalar la PWA
  sin sesión en iOS es contraproducente: abriría deslogueada, el traspaso de
  sesión de #101 necesita login). Un MutationObserver sobre la clase `hidden`
  de `#loginScreen` lo muestra al entrar y lo esconde al volver al login.
  Aplica a todas las plataformas (mismo riesgo de solape en Android).
- **Validado:** `node --check` OK (server.js, auth.js, admin.js, SW); divs
  balanceados e ids únicos en ambos index.html. **`?v=56` +
  `CACHE_VERSION='v56'`** (cambiaron index.html y auth.js juntos, regla #97).
  Back necesita redeploy. **PROBAR tras deploy:** (a) buscar un usuario en
  Ruleta diaria; (b) cambiar clave con "cerrar sesiones" tildado → la sesión
  actual sigue viva y otra sesión abierta del mismo user queda inválida;
  (c) en un iPhone real, pantalla de login → tocar "Registrarse" (debe abrir
  el modal; el botón flotante no debe verse hasta después de entrar).

## Sesión 2026-08-20

### 118. RULETA DIARIA abierta a todos los que tengan la app + tope diario fail-closed
- **Pedido del owner:** "volver a habilitar" la ruleta diaria. Diagnóstico: nunca
  estuvo apagada (no existe interruptor) — lo que la escondía era el gate de
  "cliente activo" (>10 cargas reales/30d, #71): en esta base migrada casi nadie
  lo cumple → la card no se mostraba a nadie.
- **Decisión del owner (2026-08-20):** (a) puede girar TODO cliente con la app
  instalada + notificaciones (sin mínimo de cargas); (b) el tope de plata regalada
  por día se edita desde el panel y se reparte a lo largo de las 24 hs; (c) el
  total del día NUNCA puede superar el tope.
- **Gate apagado:** `ROULETTE_ACTIVE_GATE_DISABLED = true` (server.js) —
  `_rouletteIsActiveClient` devuelve `{active:true}` sin consultar la DB. El
  código del gate queda intacto para reponerlo con `false`. Status y spin no se
  tocaron (leen `act.active`).
- **El pacing pedido YA existía** (reparto lineal del budget por hora ART, fuerza
  SIN PREMIO si el premio supera el acumulado que corresponde a la hora; el
  budget no gastado a la mañana queda disponible más tarde). Se documenta que el
  tope es duro: no hay camino que lo supere.
- **NUEVO — fail-closed del tope** (antes era al revés y quedaba peligroso con la
  ruleta abierta a toda la base): SIN tope activo (checkbox apagado o monto $0)
  los giros salen SIEMPRE SIN PREMIO (antes: sin tope = premios SIN LÍMITE).
  Ídem ante error de DB en el pacing (antes fallaba "silencioso" y dejaba pasar
  el premio). Cartel del panel actualizado con la nueva semántica.
- **Operativo (owner):** entrar a panel → Ruleta diaria → activar el tope y poner
  el monto diario — sin eso la ruleta gira pero no regala nada. El botón
  "Reiniciar ruleta de HOY" y la simulación de giro quedan igual.
- **Validado:** `node --check` OK (server.js, admin.js); 574/574 divs, ids únicos.
  Solo backend + panel (network-first) → sin bump de `?v`. Back necesita redeploy.
  **PROBAR tras deploy:** un cliente con app y pocas cargas debe ver la card y
  poder girar; con el tope apagado todos los giros salen SIN PREMIO; con tope
  puesto, los premios respetan el reparto horario (ver "gastado/tope" en el panel).

### 117. 🔴 INCIDENTE: entorno caído (504 en todo) por BUCLE del fan-out hgcash contra sí mismo
- **Síntoma:** EB "Severe" desde las 07:14 UTC del 20/08; 504 Gateway Time-out en
  todas las URLs; ELB con 43,5% de 4xx. El deploy del 19/08 20:04 UTC NO fue la
  causa (nada del diff toca el webhook; el bucle venía de antes, ver abajo).
- **Causa raíz:** el fan-out de webhooks (#94) reenvía todo webhook firmado a
  `https://www.autoreembolsos.com/api/hgcash/webhook` (default), pero **este
  entorno ES autoreembolsos.com** → se reenviaba a sí mismo. El reenvío llega con
  firma válida (mismo secret) y NO había chequeo de `X-Forwarded-By` → se volvía
  a reenviar: **bucle infinito**. Los webhooks TRANSACTION_REQUEST son los peores:
  el handler responde 200 ANTES de procesar → el reenvío "sale bien" → bucle sin
  amortiguación. En los logs, el MISMO pago (`ext=null` = ni siquiera es de este
  proyecto, viene del hermano) se procesó 30.700 veces entre las 06 y 07 UTC.
- **Por qué "funcionaba bien" antes:** los reenvíos a sí mismo morían rápido con
  429 (rate-limit) — el bucle zumbaba capado (~500-1.600 warns/h desde el 16/08,
  todos 429). La madrugada del 20/08 los webhooks de pago fueron sembrando bucles
  (5k→9k→30k por hora); a las 06:40 el server dejó de responder en <8s → los 429
  pasaron a timeout (sin freno + reintentos) → ~115.000 reenvíos fallidos POR HORA
  en CADA instancia → event loop saturado → 504 general. Hubo un casi-colapso
  previo el 19/08 a las 23:00 UTC (18,5k) que se recuperó solo.
- **Mitigación INMEDIATA (owner, consola EB, sin deploy):** propiedad de entorno
  **`HGCASH_FANOUT_URL=off`** (kill switch que ya existía, #94). Si hgcash apunta
  DIRECTO a este entorno y vipcargas necesita la copia, apuntar a
  `https://vipcargas.com/api/hgcash/webhook` en vez de off.
  ✅ **Aplicada por el owner el 20/08 ~12:15 UTC** (verificado en captura: la
  propiedad quedó en `off` y el entorno se actualizó). Confirmado también que en
  SSM (`/autoreembjyg/prod`) NUNCA hubo `HGCASH_FANOUT_URL`: el reenvío salía del
  **default hardcodeado** del código. El fan-out de vipcargas → autoreembolsos SE
  MANTIENE (es la única fuente de webhooks de este proyecto; un solo salto, sin
  bucle posible con el guard nuevo).
- **Fix de código (`_fanoutHgcashWebhook`), doble guard anti-bucle:**
  1. Webhook que llega con `X-Forwarded-By` (ya es un reenvío del hermano) → NO se
     re-reenvía (corta cualquier cadena/bucle entre los dos proyectos).
  2. Si el host del fanout == nuestro propio dominio (`PUBLIC_BASE_URL` o el host
     del request, normalizando www.) → NO se reenvía y se loguea el aviso. Aunque
     la config quede mal, el bucle no se puede armar.
- **Lección (aplica al repo hermano vipcargas, MISMO código):** el default
  hardcodeado del fanout apuntando a un dominio fijo es una bomba cuando el mismo
  código corre EN ese dominio. El guard nuevo protege a ambos.
- **Validado:** `node --check` OK. Solo backend → sin bump de `?v`. Back necesita
  redeploy (el guard queda activo aunque después se re-habilite el fanout).

## Sesión 2026-08-19

### 116. Mínimo de carga $1.500 + el 20% no se da con saldo previo >$500 + buscador en Reembolsos reclamados
- **(1) Mínimo de carga automática $2.000 → $1.500** (pedido del owner): cambiado el
  default `minChargeARS` en `HGCASH_DEFAULTS` y el fallback del chequeo en
  `hgcashAutoCarga`. La config guardada en DB NO persiste `minChargeARS` (el POST
  del panel no lo incluye), así que el default de código es el valor efectivo —
  verificado antes de tocar. El aviso al agente ya usa el valor calculado (no había
  textos hardcodeados con $2.000 en el front).
- **(2) El bono del 20% NO se da si el cliente ya tiene más de $500 de saldo**
  (pedido del owner; sólo afecta el 20% "todas las cargas" — el 100% de primera
  carga queda igual):
  · Const `HGCASH_APP_BONUS_SKIP_BALANCE_ARS = 500` (server.js, junto a los
    defaults del bono).
  · En `hgcashAutoCarga` se lee el saldo PREVIO a acreditar
    (`jugayganaMovements.getUserBalanceWithRetry`) — SOLO cuando el 20% está en
    juego (app instalada + promo prendida y vigente), para no sumar llamadas a
    JUGAYGANA en el resto de las cargas. Se pasa como 3er parámetro a
    `_hgcashApplyAppBonus(user, amount, preBalance)`.
    **Ajuste 2026-08-20:** la lectura pasa a `{maxAttempts:1}` (sin retry) — con
    JUGAYGANA lento, los 3 intentos con backoff del default metían hasta ~40s de
    demora visible en la carga automática (reporte del owner: una carga tardó
    ~50s y otra ~11s). Es best-effort: si falla, el bono sale igual (fail-open).
  · Decisión en el helper: rama `app_20` con `preBalance > 500` → NO acredita,
    devuelve `skippedForBalance:true`. **Fail-open:** si la lectura de saldo falla
    (`preBalance` null), el bono sale como siempre — no se castiga al cliente por
    una lectura caída de JUGAYGANA (es flaky).
  · **Aviso al cliente EDITABLE:** comando nuevo `/sys_deposit_no_bonus_saldo`
    (sembrado en systemCmds; vaciarlo lo apaga). Variables: `{username}`,
    `{saldo}` (saldo previo), `{pctTodas}`, `{limite}`. La nota admin-only de la
    carga también dice "SIN bono 20%: saldo previo $X (más de $500)".
- **(3) Buscador de usuarios en "Reembolsos reclamados"** (panel admin, con captura):
  · Backend: `GET /api/admin/reembolsos` acepta `?search=` (substring
    case-insensitive con `escapeRegex`, máx 40 chars) que filtra SOLO la tabla de
    últimos reclamos (limit 120); las tarjetas de totales por tipo siguen globales.
  · Panel: input `#reembSearchInput` + botón "✕ Limpiar", estáticos en index.html
    (FUERA de `#reembolsosBody` para que el re-render no los pise). Debounce 350ms
    + Enter; guard anti-race (si el usuario siguió tipeando, la respuesta vieja se
    descarta); título de la tabla y empty-state reflejan la búsqueda.
- **Validado:** `node --check` OK (server.js, admin.js); 574/574 divs, ids únicos.
  Solo backend + panel (network-first) → **sin bump de `?v`**. Back necesita
  redeploy (siembra el comando nuevo). **PROBAR tras deploy:** (a) transferencia de
  $1.500–$1.999 → debe cargar automático; <$1.500 → needs_review; (b) carga
  automática de un cliente con app y saldo >$500 → carga SIN 20% + mensaje del
  comando nuevo; con saldo ≤$500 → 20% normal; (c) buscar un usuario en Reembolsos
  reclamados y ver solo sus reclamos.

## Sesión 2026-08-18

### 115. Cuatro reportes del owner: chat que se abre por reembolsos, [object Object], token FCM y falsos duplicados de comprobantes
- **(1) El reclamo de reembolso ya NO reabre el chat cerrado.** La confirmación
  "🎁 Reembolso X reclamado: $Y" la manda la PWA como mensaje del usuario
  (`refunds.js:328` → `/api/messages/send`) y la reapertura de chats cerrados la
  disparaba igual que cualquier mensaje. Nuevo `_isRefundClaimNotice(content)`
  (regex sobre el texto exacto, tipos en inglés y español): el mensaje se guarda
  y se ve en el chat, pero NO reabre el chat NI arranca el reloj de demoras
  (nadie tiene que responderlo). Guardas en `/api/messages/send` Y en el socket.
  Si un cliente tipea ese texto a mano, sólo "pierde" la reapertura automática.
- **(2) "[object Object]" al reclamar el diario** (Royalfabio880): los 3 claims
  concatenaban `depositResult.error` (objeto) → ahora pasan por
  `jugaygana.errToString`. **Causa de fondo del fallo real:** los logs muestran
  que los fallos de `creditUserBalance` de esa noche son casi todos
  `{"code":18,"message":"not enough money"}` → **la cuenta cajero de JUGAYGANA
  sin saldo** (el semanal de $31.200 salió y minutos después el diario de
  $31.960 no tenía fondos). El claim ya libera la reserva en ese caso
  (canClaim:true) → el cliente puede reintentar cuando haya saldo. Es
  OPERATIVO: mantener fondeada la cuenta cajero (2ª vez que aparece, ver #113).
- **(3) "Permiso concedido pero no se pudo obtener el token"** (argennestor531):
  el permiso de Android está OK pero `messaging.getToken()` (el registro contra
  los servidores de Google/FCM) falla — ya hay una estrategia de 3 niveles de
  reintento (getToken → deleteToken+getToken → re-registrar SW) y aun así no
  sale: es del lado del TELÉFONO/RED (señal 3G en la captura; típico también de
  Xiaomi/Oppo con servicios de Google restringidos). No hay fix de servidor
  posible sin debilitar la validación anti-truchos (el claim exige token FCM
  standalone real). Se mejoró el toast con pasos concretos (WiFi, cerrar/abrir
  la app, reintentar). HTML-only → sin bump.
- **(4) Falsos duplicados de comprobantes — 4 endurecimientos** en
  `analyzeComprobanteFromMessage`:
  · El combo fallback exige `originHolder` u `originCbu` (antes bastaba
    monto+fecha → dos clientes con $5.000 el mismo día = "mismo comprobante").
  · N° de operación con huella mínima de 6 caracteres (los cortos se repiten
    entre bancos).
  · `messageId: {$ne}` en la búsqueda: el mismo mensaje analizado 2 veces
    (socket+HTTP / reintento) ya no se marca duplicado de sí mismo.
  · Mensajes al agente con contexto: reenvío del MISMO cliente en <10 min =
    "reenvió recién, cargala UNA vez" (no alarma); duplicado de OTRO usuario
    distingue "imagen idéntica" (certeza) de "coinciden datos leídos por IA"
    (puede ser error de lectura, comparar a ojo).
- **Validado:** `node --check` OK. Back necesita redeploy; el cambio de
  index.html es sólo texto de toast (sin bump de `?v`).

## Sesión 2026-08-15

### 114. Aviso INTERNO de bono en el modal de depósito (cargas manuales)
- **Pedido del owner:** cuando el comprobante no matchea y el agente carga a mano,
  que el panel le AVISE qué bono automático le correspondería al cliente — pero
  **interno**: al cliente no le llega nada, y el aviso lo dice explícitamente
  ("🔒 AVISO INTERNO — el cliente NO ve este mensaje").
- **Backend:** `GET /api/admin/users/:userId/app-bonus-hint` (depositorMiddleware;
  sólo lectura, no consume nada). Devuelve `{hasApp, firstAvailable, firstPct,
  allActive, allPct, firstUsedBy}` con la MISMA lógica del bono automático
  (config del panel + detección app/notifs + cupón disponible + guard de
  dispositivo + vigencia de la promo).
- **Panel:** banner arriba del modal Depositar (`#depositAppBonusHint`, lo pinta
  `loadDepositAppBonusHint()` al abrir; async y best-effort — si falla, el modal
  sigue normal). 4 estados: primera carga disponible (+X%, dorado), 20% vigente
  (verde, muestra quién usó el 100% si aplica), app sin bono que corresponda, y
  sin app. Nada de esto envía mensajes al cliente.
- **Cierra el circuito con #113:** el agente aplica el % sugerido en "Bonificación
  extra" y, si es ≥100%, el cupón queda consumido solo.
- **Validado:** `node --check` OK (server.js, admin.js); 573/573 divs, ids únicos.
  Solo panel (network-first) + backend → sin bump de `?v`. Back necesita redeploy.

### 113. "Da 100% en todas las cargas" — NO era el auto-bono: eran bonos MANUALES + cupón sin consumir
- **Reporte del owner (capturas de JUGAYGANA + logs de las 2 instancias de EB):**
  clientes con 100% repetido en varias cargas (atodiego852, RoyalLuis613).
- **Diagnóstico (con línea de tiempo anclada):** el código del bono entró a
  producción a las **23:56 ART del 14/08** (deploy 02:56 UTC). TODOS los 100%
  duplicados de las capturas son ANTERIORES a esa hora → **bonos manuales de
  agentes** (el mensaje "instalá la app" les decía a los clientes "avisale al
  cajero"). Después del deploy, en TODO el log **ningún usuario recibió
  `install_100` dos veces**, y la marca persiste entre instancias (royalBrenda812:
  100% en una instancia a las 04:52 UTC → sus 2 cargas siguientes en la OTRA
  instancia salieron con 20%). El agujero real: **el bonus manual del agente no
  consumía el cupón**, así que el sistema después daba "su" 100% legítimo.
  Discriminador para auditar: en Transacciones, los automáticos figuran como
  `auto-hgcash`; los manuales llevan el nombre del agente.
- **Fix 1 (carga manual, server.js):** si el agente aplica un bonus manual
  **≥100% del monto**, se consume el cupón install-bonus-100 en esa misma
  operación (pendiente → usado; nunca reclamado → queda directamente consumido,
  `installBonus100UsedBy = '<agente> (bonus manual ≥100%)'`). Un bonus menor
  (20%, etc.) NO lo consume.
- **Fix 2 (migración one-shot `migration_install100_consume_manual_done`):**
  consume el cupón de todo usuario que YA tenga un Transaction de depósito con
  `bonus >= amount` (sólo los manuales usan ese campo; las auto-cargas no).
  Regla del owner que esto implementa: **UN 100% por cliente en TOTAL**.
- **Operativo (avisar a los agentes):** NO aplicar más el 100% "por instalación"
  a mano en cargas que van a entrar por hgcash — es automático. Conviene editar
  los comandos `/sys_install_app` y `/sys_install_bonus_100` desde el panel para
  que dejen de decir "avisale al cajero" (los textos viven en la DB; se editan
  desde COMANDOS).
- **Observación aparte de los logs:** ~01:05 ART la cuenta cajero de JUGAYGANA
  se quedó **sin saldo** ("not enough money") y un crédito de $360 a
  maresteban649 se reintentó muchas veces sin entrar. Revisar saldo de la cuenta.
- **Validado:** `node --check` OK. Solo backend → sin bump de `?v`. Back necesita
  redeploy (la migración corre sola al arrancar y loguea cuántos consumió).

### 112. El menú del home arranca OCULTO (invierte el arranque de siempre)
- **Pedido del owner:** que a los usuarios el menú ya les aparezca ocultado — "ahora
  es al revés". Una línea: `applyHomePanel(true, false)` en el init (app.js ~364).
  El toggle "Ver menú/Ocultar menú" queda igual; sigue sin recordarse el estado
  entre sesiones (antes siempre abierto, ahora siempre cerrado). Los reembolsos
  viven dentro del panel (#104) → arrancan ocultos también; RETIRAR MI PREMIO
  sigue afuera, siempre visible.
- **Validado:** `node --check` OK. **`?v=55` + `CACHE_VERSION='v55'`** (cambió JS:
  sin el bump, las PWAs cacheadas seguirían con el arranque viejo).

### 111. Los bonos automáticos hgcash se prenden/apagan y cambian de % desde el panel
- **Pedido del owner (mismo día que #110):** poder APAGAR el 20% y el 100% desde el
  panel "por las dudas que empiece a darle a todos", y que los porcentajes sean
  editables.
- **Config:** `Config['hgcashAppBonus']` = `{ firstEnabled, firstPct, allEnabled,
  allPct }` — defaults `{true, 100, true, 20}` (reproducen #110 sin tocar nada).
  Lectura con `getHgcashAppBonusConfig()` (sanitiza: % entero 1–200; ante error de
  DB usa defaults). La FECHA límite del bono "todas" (31/08 23:59 ART) queda fija
  en código (no se pidió editarla).
- **Comportamiento:** interruptor apagado = la carga entra igual, sin bono. Con el
  bono de primera carga APAGADO **NO se consume el cupón** (el chequeo está detrás
  del flag). El aviso `/sys_deposit_no_app_20` sólo se envía si hay al menos un
  bono prendido (y el de "todas", vigente) — no se promete nada apagado; ahora
  soporta variables `{pctPrimera}` y `{pctTodas}` con los % configurados.
- **Endpoints:** `GET/POST /api/admin/hgcash/app-bonus` (solo admin general, junto
  a los otros de hgcash). Panel: card nueva "🎁 Bonos automáticos hgcash (app +
  notificaciones)" en COMANDOS, debajo de Equipos (checkbox + % por bono, muestra
  el vencimiento; se oculta sola si no es admin general, mismo patrón que Equipos).
- **Validado:** `node --check` OK (server.js, admin.js); 572/572 divs, ids únicos.
  Solo panel (network-first) + backend → sin bump de `?v`. Back necesita redeploy.
  **PROBAR tras deploy:** apagar el 20% y hacer una carga automática con app (no
  debe bonificar ni consumir cupón si también está apagado el de primera); cambiar
  el % a otro valor y verificar el monto acreditado y el texto del aviso.

### 110. BONO AUTOMÁTICO en cargas hgcash: 100% primera carga + 20% todas (app + notifs)
- **Pedido del owner (2026-08-15), sólo para cargas AUTOMÁTICAS por hgcash** (las
  manuales las bonifica el agente a mano, como siempre):
  1. **100% en la primera carga** si el cliente tiene la **app instalada con
     notificaciones activas**. Es el MISMO cupón install-bonus-100 que ya existía:
     si lo tenía pendiente (reclamado desde la app) se consume automático; si nunca
     lo reclamó, se otorga y consume EN EL ACTO al detectar app+notifs. Queda
     plasmado (`installBonus100UsedAt`/`UsedBy='auto-hgcash'`) → **no se repite**.
  2. **20% en TODAS las cargas automáticas** mientras tenga app+notifs, **hasta el
     31/08/2026 23:59 ART** (`HGCASH_APP_BONUS_20_UNTIL`). No se acumula con el
     100% (la carga que lleva 100% no lleva además 20%).
  3. **Sin app y/o notifs:** la carga entra SIN bono y se le manda un aviso
     **editable** desde COMANDOS: **`/sys_deposit_no_app_20`** (vaciarlo lo apaga;
     sólo se envía mientras la promo del 20% esté vigente).
- **Detección app+notifs:** `_rouletteHasAppInstalled` (token FCM contexto
  `standalone`) — el mismo gate que la ruleta; ese token sólo existe con la PWA
  instalada Y el permiso de notificaciones concedido.
- **DECISIONES a registrar:**
  - El otorgamiento automático del 100% **NO exige teléfono verificado** (el claim
    manual desde la app sí lo sigue exigiendo). Automático por detección = sin
    fricción, decisión implícita del pedido. **SÍ se mantiene** el candado
    anti-multicuenta por dispositivo (`_installBonusDeviceFree`, mismo guard del
    claim; fail-closed ante error de DB).
  - Los que ya cobraron el bono viejo de $5.000 o ya usaron el cupón NO reciben el
    100% (`installBonusClaimed=true` los frena) — sí el 20%.
  - ⚠️ El 100% es **excepción explícita del owner al "tope 30% en todo lo
    automático"** (anotado en CLAUDE.md).
- **Implementación (server.js):** `_hgcashApplyAppBonus(user, amount)` llamado en
  `hgcashAutoCarga` después de acreditar la carga y ANTES de leer el balance (el
  saldo del mensaje ya incluye el bono). Marca atómica del cupón ANTES de acreditar
  (patrón reserva→acreditar de #96); si `creditUserBalance` falla, **deshace la
  marca** (el cupón vuelve a pendiente / el otorgamiento se revierte) y avisa al
  agente por nota admin-only para aplicarlo a mano. Pausa de 700 ms carga→bonus
  (rate-limit JUGAYGANA, causa del bug "carga sí, bonus no"). Bono registrado como
  `Transaction {type:'bonus', adminUsername:'auto-hgcash',
  metadata.source:'auto_hgcash_bonus', kind:'install_100'|'app_20'}`. El mensaje al
  cliente usa `/sys_deposit_bonus` cuando hubo bono (antes siempre `/sys_deposit`);
  la nota admin-only de la carga ahora dice qué bono se sumó. Un solo camino de
  carga automática (verificado: los demás `depositToUser` son manuales/devoluciones).
- **Nota:** el `bonus` del Transaction de la CARGA queda en 0 (el registro del bono
  es la Transaction 'bonus' separada, igual que el flujo manual que también la crea
  aparte). El aviso sin-app NO reutiliza `/sys_install_app` (su copy dice "avisale
  al cajero", obsoleto para el flujo automático).
- **Validado:** `node --check` OK. Solo backend → sin bump de `?v`. **Back necesita
  redeploy.** **PROBAR tras deploy:** (a) carga automática de un cliente con app+
  notifs que nunca reclamó el bono → +100% acreditado y marcado usado; (b) segunda
  carga automática del mismo → +20%; (c) cliente sin app → carga sin bono + aviso
  `/sys_deposit_no_app_20`; (d) cliente con cupón pendiente reclamado desde la app
  → la carga automática lo consume (+100%) y el banner del agente desaparece;
  (e) después del 31/08 23:59 ART → ni 20% ni aviso (el 100% sigue).

### 109. Los chats VACÍOS ya no aparecen en Abiertos (eran interminables)
- **Reportado por el owner (con screencast):** la pestaña Abiertos llena de chats
  "Sin mensajes" con fechas de junio; los cerraba a mano y aparecían más — inagotables.
- **Causa:** `Message` tiene TTL de 3 días pero `ChatStatus` queda `open` para siempre.
  Todo usuario que ingresó alguna vez recibió la bienvenida (que le creó el ChatStatus,
  server.js ~5431); al expirar sus mensajes el chat queda abierto y vacío. La purga
  one-shot previa (`migration_purge_empty_chatstatus_done`, #6, server.js ~8599) sólo
  cubría usuarios que NUNCA ingresaron — estos sí ingresaron. Con ~9k usuarios, los
  vacíos copaban el `$limit 100` del listado: cerrar uno hacía entrar al siguiente.
- **Fix (server.js, `GET /api/admin/conversations`):** para `status === 'open'` se agregó
  un `$match: {'lastMsg.0': {$exists: true}}` después del lookup del último mensaje —
  chat sin ningún mensaje no se lista. **No se toca la DB**: los ChatStatus siguen `open`;
  si el cliente escribe, vuelve a tener mensajes y reaparece solo (y la reapertura de
  cerrados ya existía en send_message). Con el paso del tiempo es automático: un chat sin
  actividad desaparece de Abiertos solo cuando su último mensaje expira (3 días), sin que
  ningún agente tenga que cerrarlo.
- **Alcance deliberado:** sólo Abiertos. **Pagos NO se filtra** (puede haber un retiro
  pendiente aunque los mensajes hayan expirado) ni Cerrados/Comunidad (archivo / no fue
  lo pedido; extender es trivial si molesta ahí también).
- **Bordes anotados:** (1) el `$limit 100` corre ANTES del filtro — no starvea porque un
  chat con mensajes vivos tiene `lastMessageAt` dentro del TTL y ordena arriba de los
  vacíos viejos; (2) "Enviar a abiertos" sobre un chat sin mensajes lo deja invisible en
  la lista hasta que alguien escriba (no hay nada que atender igual; el agente que lo
  movió ya lo tiene abierto en el panel derecho).
- **Validado:** `node --check` OK. Solo backend → sin bump de `?v`. **Back necesita
  redeploy.** PROBAR tras deploy: Abiertos debe quedar solo con chats con mensajes;
  escribirle a un chat vacío desde Usuarios/buscador y ver que aparece en Abiertos.

## Sesión 2026-08-14

### 108. Un solo lugar para el canal de Telegram (había DOS campos para lo mismo)
- **Detectado por el owner (con capturas):** en COMANDOS había **dos campos de canal de
  Telegram** y no se entendía cuál mandaba. Eran dos claves distintas de Config apuntando
  a dos elementos distintos de la app, que en la práctica había que llenar con el MISMO link:
  - `canalInformativoUrl` → el botón 📢 de la barra superior del cliente.
  - `communityConfig.channelUrl` → la tarjeta "Canal Exclusivo" del dashboard.
  Con los equipos (#106) se sumó un tercero (`teams.general.telegram`).
- **Unificado: el canal se configura SOLO en la card "👥 Equipos"** (uno por equipo + el
  general). Los DOS elementos de la interfaz —el botón 📢 y la tarjeta— lo resuelven ahora
  con el mismo criterio: canal del equipo → general de `teams` → `communityConfig.channelUrl`
  → `canalInformativoUrl` (los dos últimos, sólo como fallback legacy para no romper lo ya
  cargado). O sea: `GET /api/config/canal-url` pasó a resolver por equipo.
- **El SOPORTE queda GENERAL** (reiterado por el owner): la sección de COMANDOS se renombró
  a "💬 Soporte de Telegram (general)" y quedó con **un solo campo**, aclarando que es el
  mismo para todos los equipos y que los canales se cargan en Equipos.
- **Para no borrarle datos a nadie:** el panel ahora manda SOLO `supportUrl`, y
  `POST /api/admin/community` **conserva** el `channelUrl` guardado cuando no viene en el
  body (antes lo hubiera pisado con vacío).
- **Código muerto eliminado** (verificado por grep, 0 referencias vivas): `loadCanalUrlConfig()`
  y `saveCanalUrl()` del panel + su llamada. Los endpoints `/api/admin/config` y
  `/api/admin/canal-url` **se conservan** en el server como fallback legacy.
- **Validado:** `node --check` OK (server.js, admin.js); 565/565 divs, ids únicos, sin
  referencias huérfanas a los campos borrados. Solo panel + backend → **no hace falta
  bumpear `?v`** (el panel se sirve network-first).

### 107. El link de autologin salía con el dominio del PANEL, no con el público
- **Reportado por el owner:** al crear un usuario, el link de acceso sale con un dominio
  distinto al de `PUBLIC_BASE_URL`.
- **Causa:** `_publicBaseUrlFromRequest` armaba el link con el **host del request**, y el
  panel admin se sirve desde `ADMIN_HOST` (el dominio de Elastic Beanstalk,
  `autoreembolsosgirox.sa-east-1.elasticbeanstalk.com`), no desde el público. Así que todo
  link generado desde el panel salía con el dominio del panel.
- **Por qué NO era cosmético:** el link abre un **ORIGEN distinto**. Como `localStorage` es
  por origen, el usuario entraba y quedaba logueado **en el dominio equivocado**; al ir
  después a autoreembolsos.com tenía que loguearse igual, o sea que el link no cumplía su
  función. (Y en iOS, el traspaso de sesión a la PWA quedaba atado a ese otro origen.)
- **Fix:** ahora manda `PUBLIC_BASE_URL` **si está seteada de verdad en el entorno**
  (se lee `process.env` directo, NO la const, que tiene un default hardcodeado que taparía
  el caso "no configurada"). Sin ella, sigue el host del request — que igual es mejor que
  el default, porque ese apunta al dominio del OTRO proyecto.
- **⚠️ NO se tocó el webhook de cash-out de hgcash** (`server.js:13663`), que también se
  arma con el host del request. Es el mismo patrón pero **cambiarlo es riesgoso**: hoy
  apunta al hostname de EB, que **esquiva Cloudflare**. Si se lo pasa al dominio público y
  Cloudflare bloquea el POST server-to-server (le pasó a vipcargas en #66 y está anotado
  como riesgo para autoreembolsos en #94), **se romperían las confirmaciones de pago**. El
  protocolo sí está bien: `trust proxy` está en 1, así que `req.protocol` da `https`.
  Queda anotado como decisión consciente, no como olvido.
- **Validado:** `node --check` OK. Solo backend → no hace falta bumpear `?v`.

### 106. EQUIPOS por prefijo de usuario: Telegram propio + cartel de acceso por WhatsApp
- **Pedido del owner:** el proyecto lo operan **varios equipos**; cada uno tiene su grupo de
  Telegram y su número de WhatsApp. Se detecta a qué equipo pertenece cada cliente por el
  **INICIO de su usuario** (ej: prefijo `mar` → equipo Marshall). En la pantalla de login va
  un cartel diciendo que escriban al WhatsApp para pedir su acceso nuevo; si no saben a qué
  número, ponen su usuario y les aparece el botón del WhatsApp de SU equipo. Si no matchea
  ningún equipo → WhatsApp **general**.
- **DECISIÓN DEL OWNER (aclarada expresamente):** el **SOPORTE es lo ÚNICO general** —
  un solo soporte para TODOS los equipos. Lo que se divide por equipo es el **canal de
  Telegram** y el **WhatsApp del cartel de login**.
- **Modelo:** `Config['teams']` =
  `{ general: {telegram, whatsapp}, list: [{prefix, name, telegram, whatsapp}] }`.
  El equipo se calcula **al vuelo** desde el username; NO se guarda un campo en User, así
  que cambiar un prefijo se refleja al instante y no deja datos viejos.
- **Matcheo:** case-insensitive y **gana el prefijo MÁS LARGO** — así `mar` (Marshall) y
  `marte` (Marte) conviven sin que el corto le robe los usuarios al largo. Probado con
  `marcosVIP`, `MarShallPedro`, `marteLuis`, `MARTE99`, `mar`, `ma`.
- **Backend (server.js):** `getTeamsConfig()`, `resolveTeamForUsername()`,
  `buildWhatsappUrl()`; `GET /api/config/team?username=` (**PÚBLICO**, para el login) y
  `GET/POST /api/admin/teams` (solo admin general).
  🔒 El endpoint público **sólo compara prefijos contra la config**: no consulta la base ni
  revela si la cuenta existe, así que **no sirve para enumerar usuarios**. Devuelve el link
  de `wa.me` con el mensaje prellenado ("Hola! Mi usuario es X. Quiero mis datos de acceso
  para autoreembolsos.com"). Ya está cubierto por el `generalLimiter` de `/api/`.
- **`GET /api/config/community` ahora resuelve el canal por equipo:** Telegram del equipo →
  general de `teams` → `communityConfig.channelUrl` (compatibilidad con la config previa).
  **`supportUrl` NO se toca**: sigue siendo único para todos.
- **Front (login):** cartel `#teamAccessBanner` con input de usuario y botón. Si el campo
  está vacío usa el usuario que ya escribió en el formulario de login (no lo hace tipear dos
  veces). Enter también busca, sin enviar el form. Muestra el nombre del equipo detectado o
  avisa que va al soporte general.
- **Panel → COMANDOS:** card "👥 Equipos (por inicio del usuario)" con el bloque General y
  filas agregables/borrables (prefijo, nombre, Telegram, WhatsApp). Valida el prefijo contra
  el mismo alfabeto que los usernames (`[a-z0-9._-]{1,20}`) e ignora repetidos, avisando
  cuántas filas descartó. Solo admin general (si no, la card se oculta sola).
- **Validado:** `node --check` OK (server.js, app.js, admin.js); ids únicos y divs
  balanceados en los dos HTML (380/380 y 569/569); resolvedor probado con casos de solape.
  **`?v=54` + `CACHE_VERSION='v54'`.** Back necesita redeploy.
  **PROBAR tras deploy:** cargar 2 equipos con prefijos que se pisen (`mar` y `marte`) +
  el general; en el login poner un usuario de cada uno y verificar que el botón lleva al
  WhatsApp correcto; con un usuario que no matchee, que caiga al general; y entrar con una
  cuenta de equipo y ver que la tarjeta "Canal Exclusivo" muestra SU Telegram mientras que
  "Soporte" sigue siendo el mismo para todos.

### 105. Zona horaria del reembolso SEMANAL y MENSUAL (misma familia que #102)
- **Contexto:** en #102 se corrigió el diario, que evaluaba "qué día es hoy" con el reloj
  del PROCESO. El semanal y el mensual tenían el mismo bug (`getDay()`, `getDate()`,
  `setHours()`), documentado ahí como preexistente. El owner pidió arreglarlos.
- **El bug:** en EB el server corre en **UTC** y Argentina es **UTC−3**, así que el día del
  server arranca a las **21:00 ART**. Las ventanas reales eran:
  - Semanal: **domingo 21:00 → martes 20:59** (en vez de lunes y martes completos).
  - Mensual: desde **el día 6 a las 21:00**, y **se cerraba el último día del mes a las
    21:00**.
  - Los dos bordes malos, verificados forzando `TZ=UTC`:
    · **Martes 22:30 ART** (último día válido) → el sistema decía "no disponible" y el
      usuario **perdía la semana**.
    · **Día 31 a las 22:00 ART** → "no disponible", justo antes de que el período rote.
    · Y al revés, dejaba reclamar el **domingo a las 22:00** y el **día 6 a las 22:00**.
- **Fix:** helpers de fecha argentina en `models/refunds.js` (`_artParts`, `_artMidnight`,
  `_addDays`) y las dos funciones reescritas para decidir por el **día ARGENTINO**.
  `nextClaim` también pasa a ser medianoche ART real (antes devolvía las 21:00).
- **Además, mismo criterio que el diario:** `canClaimWeeklyRefund(userId, periodDateStr)` y
  `canClaimMonthlyRefund(userId, periodMonthStr)` ahora consultan el **periodKey EXACTO**
  del período que se va a reembolsar, así la puerta de UX coincide 1:1 con el candado del
  índice único. Se conserva un fallback (rango de fechas ART) por si alguien los llama sin
  período. Los 3 claims y el status resuelven el período ANTES de chequear la ventana.
- **Validado:** `node --check` OK; lógica probada con `TZ=UTC` (el escenario real de EB)
  contra los 4 bordes de arriba + cambio de año en el "próximo día 7" (dic → ene 2027).
  Sin cambios de front → **no hace falta bumpear `?v`/CACHE_VERSION**. Back necesita redeploy.

### 104. Los reembolsos vuelven a ocultarse con el menú (revierte #98)
- **Pedido del owner:** al ocultar el menú, el recuadro de reembolsos (diario/semanal/
  mensual) también tiene que desaparecer. En #98 se había hecho lo CONTRARIO —sacarlos
  fuera de `#homePanel` para que quedaran siempre visibles porque "es lo que más se usa y
  más retiene"— así que esto revierte esa decisión.
- **Cambio:** el bloque `.dash-refunds-sticky` se movió DENTRO de `#homePanel`, como su
  primer hijo. Con el panel abierto el orden visual queda igual que antes; al colapsar,
  se va con el resto. El botón **RETIRAR MI PREMIO sigue afuera** (siempre visible).
- **No hizo falta tocar JS:** el toggle calcula la altura con `scrollHeight` en cada
  click y usa `max-height:none` al expandir, así que agregar contenido al panel no
  requiere ajustes. Los selectores de reembolsos son todos `getElementById` planos, sin
  dependencia de la jerarquía → **JS viejo + HTML nuevo no rompe** (por eso NO se bumpeó
  `?v`/CACHE_VERSION: sólo cambió el HTML y un par de comentarios, regla de #97).
- Se corrigieron los comentarios de CSS y de `app.js` que afirmaban lo contrario, y se
  dejó anotado en el CSS por qué `.dash-refunds-sticky` conserva `width:100%` (si algún
  día vuelve a colgar de `.chat-section`, que es flex column, sin eso queda una pastilla
  angosta — la trampa que documentó #98).
- **Validado:** `node --check` OK (app.js), 377/377 divs, ids únicos, y verificado por
  índice que el bloque quedó entre `#homePanel` y `.home-dash`.

### 103. Post-deploy: carrera del índice entre instancias + 2 ruidos de arranque que mentían
- **Contexto:** primer deploy del código a EB con los logs de las DOS instancias a la vista.
  Confirmado en producción lo que decía #102: `[refund-index] el índice ... existe pero con
  opciones viejas (sparse)` — o sea que el candado anti-doble-cobro **efectivamente estaba
  mal creado** en la base real.
- 🔴 **CARRERA ENTRE INSTANCIAS (corregida).** Las dos instancias arrancaron en el mismo
  segundo, las dos detectaron el índice viejo y las dos hicieron `dropIndex`: una logueó
  "✅ CREADO" y la otra murió con `Index build failed ... caused by :: dropIndexes command`.
  El drop de la segunda puede haber abortado el build de la primera → **el índice podía
  quedar en cualquiera de los dos estados y el log no lo decía.** Fixes:
  1. **Candado entre instancias** usando la unicidad de `Config.key`
     (`refund_index_repair_lock`): sólo la instancia que gana el insert atómico repara; las
     demás loguean y siguen. Lock viejo (>10 min, instancia muerta a mitad) se toma igual.
     Se libera al terminar, también por el camino de error.
  2. **Se relee el estado justo antes de dropear** (entre el chequeo inicial y ese punto
     puede pasar un rato: el backfill recorre la colección).
  3. **Verificación final leyendo de la DB**, en vez de confiar en que `createIndex` no
     tiró: el log ahora dice `✅ ACTIVO (verificado)` o `⛔ el índice NO quedó creado — EL
     SISTEMA ESTÁ SIN CANDADO`. Antes podía decir "CREADO" y ser mentira.
- **Ruido de arranque #1 — `ERR_ERL_UNKNOWN_VALIDATION` (corregido).** `generalLimiter`
  pasaba `validate: { keyGeneratorIpFallback: false }`, opción que la versión instalada de
  express-rate-limit **no conoce**: tiraba un ValidationError con stack completo en CADA
  arranque (parecía un crash) y encima ignoraba la opción. Eliminada — la validación que
  desactivaba sólo emite un aviso, no cambia comportamiento.
- **Ruido de arranque #2 — aviso FALSO de `ALLOWED_ORIGINS` (corregido).** El chequeo estaba
  en el cuerpo del módulo, que se evalúa **ANTES** del bootstrap que carga SSM: con la var
  correctamente cargada en SSM, el warning de "CORS rechazará orígenes cruzados" saltaba
  igual **siempre**. CORS en realidad funcionaba bien (lee la env lazy, por request). El
  aviso se movió después de `loadSecretsFromSSM`. ⚠️ Es la MISMA familia de problema que
  `PROXY_URL`/`PUBLIC_BASE_URL`: **cualquier lectura de `process.env` en el cuerpo del
  módulo pasa antes de SSM.**
- **Observaciones de los logs (no se tocaron):**
  - La `MONGODB_URI` no trae nombre de base → Mongo usa **`test`** (se ve en
    `Collection test.refundclaims`). Funciona y los datos reales están ahí, pero conviene
    nombrarla explícitamente en la URI para que no sorprenda.
  - `The deployment used the default Node.js version ... instead of the one in package.json`.
  - Siguen los 2 avisos de índice duplicado de Mongoose (`clickedAt`, `nextRetryAt`):
    cosméticos, es `index: true` + `schema.index()` sobre el mismo campo.
  - El proxy anda y rota IP en cada arranque; JUGAYGANA loguea OK y las cargas funcionan.
  - `refund_daily_restore: comandos actualizados: 0` — correcto: la migración de #97 ya
    había dejado el texto nuevo (que ahora incluye DIARIO), así que no había qué reemplazar.

### 102. VUELVE EL REEMBOLSO DIARIO (en todo el repo) + modal "MI MES" + tarjetas de Telegram
- **Pedido del owner:** (a) reimplantar el reembolso DIARIO que se había eliminado en #97,
  en TODO el repo y sin fallas; (b) que el recuadro USUARIO del dashboard sea clickeable y
  explique los rangos, cuánto le corresponde y el % — que se note que tiene función;
  (c) mejorar el bloque de soporte de Telegram, que "se ve mal", tomando la URL de la DB
  que se carga en COMANDOS.
- **DECISIONES DEL OWNER (para no volver a discutirlas):**
  1. El diario usa **el MISMO % del rango** (bronce/plata/oro) que el semanal y el mensual,
     **todo editable desde el panel → COMANDOS**. Un solo juego de rangos para los tres.
  2. Los tres reembolsos **SE SOLAPAN a propósito**: el día de ayer también cae dentro de
     la semana y del mes que se reembolsan, así que un cliente puede cobrar por la misma
     pérdida en los tres. **NO se descuentan entre sí** (igual que el solape preexistente
     entre semanal y mensual de #73). Queda documentado como comportamiento buscado.
- **Mapeo previo con 3 agentes de sólo-lectura** (reembolsos punta a punta, soporte/comandos,
  dashboard/modales) antes de tocar una línea; después una **revisión adversarial** con un
  cuarto agente sobre el diff.
- **Backend del diario:**
  - `canClaimDailyRefund` RESTAURADA en `models/refunds.js` (+ export). Una por día
    calendario; la ventana se reabre a las 00:00.
  - `POST /api/refunds/claim/daily`: de stub a implementación completa, **calcada del claim
    semanal** (que es el patrón ya probado): lock → canClaim → `resolveJugayganaUserId` →
    rango de AYER (`getYesterdayRangeArgentinaEpoch`, ya existía y estaba exportado) →
    NETWIN (`refund-daily`) → guard `netLoss === 0` → rango del mes → guard
    `refundAmount <= 0` **ANTES de reservar** → **reserva atómica `RefundClaim.create` con
    `periodKey: 'daily:YYYY-MM-DD'` ANTES de acreditar** (patrón #96: el índice único
    `userId+type+periodKey` es el candado real, no el lock Redis) → `creditUserBalance` con
    `jugayganaUserId` → si falla, `deleteOne` de la reserva → Transaction → Meta CAPI
    (`refund_daily`) → `releaseRefundLock` a los 3 s.
  - `GET /api/refunds/status`: el `daily` inerte pasó a ser real (4ª llamada NETWIN en
    paralelo, `canClaimDailyRefund`, `dailyTier`, `dailyPotential`, `period`).
  - **Qué mes define el rango del diario:** el mes al que pertenece AYER. Casi siempre es el
    mes en curso; el único borde es el **día 1**, donde ayer cayó en el mes anterior → se usa
    ESE mes completo (misma lógica que el semanal, para no descartar la pérdida acumulada).
  - `_generateExampleClaims` vuelve a incluir `'daily'` en el ticker.
- **Reglas push B1/B2 restauradas** (`notificationRulesService.js`) con copys sin % fijo
  (ahora depende del rango). ⚠️ Se siembran **DESACTIVADAS** como todas las de refund
  (`_seedDisabledAudiences`) — no se activan envíos masivos por migración; las prende el
  owner desde el panel. Además la audiencia `refund-pending-daily` depende de
  `DailyPlayerStats`, que **no está portado**: hasta entonces devuelve vacío y no dispara.
- **Migración one-shot `migration_refund_daily_restore_done`:** actualiza por SUBSTRING los
  comandos que quedaron diciendo "SEMANAL y MENSUAL" para que vuelvan a nombrar los tres.
  También se actualizaron los fallbacks hardcodeados y los seeds de `/sys_welcome`,
  `/sys_deposit` y `/sys_deposit_bonus`. ⚠️ Si el owner editó esos textos a mano el
  substring no matchea: revisar COMANDOS buscando "SEMANAL y MENSUAL".
- **Front del diario:** botón `#dailyRefundBtn` (verde, para distinguirlo del violeta
  semanal y el rojo mensual), `.refund-btn.daily` en `header.css`, listener en `app.js`,
  `updateRefundButton('daily')`, tooltip, `#unifiedDailyPct` y botón propio en el modal
  unificado, rama `daily` en `showRefundModal` (countdown hasta las 00:00), card en el
  infoModal. El panel admin dejó de decir "Diarios (descontinuado)".
- **Modal "MI MES" (NUEVO):** la card `.dash-user` era **la única del dashboard sin
  ninguna acción**; ahora abre `#myMonthModal` y lleva un chip dorado "VER MI MES ›" +
  `cursor:pointer` + borde dorado para que se note. El modal muestra: rango con su emoji y
  su %, la pérdida (NETWIN) del mes que lo define, la tabla 🥉🥈🥇 con el actual resaltado
  ("◄ VOS"), cuánto falta para subir, y **una tarjeta por cada reembolso** (diario/semanal/
  mensual) con el monto disponible, el período, la pérdida y si está listo para reclamar;
  cierra con una explicación de que son independientes y que se calculan sobre NETWIN.
  Todo sale de `/api/refunds/status` (ya cacheado); si no está, lo pide antes de pintar.
- **Tarjetas de Telegram rehechas:** el bloque lo cargaba un **script inline en index.html
  con polling de 1 s × 25** esperando el token — si el login tardaba más de 25 s, no
  aparecía nunca. Ahora es `VIP.ui.loadCommunityLinks()`, llamado desde `initializeSession`
  como el resto. Visual: se apilan en pantallas angostas (`flex-wrap` + `flex:1 1 190px`,
  antes se apretaban y cortaban el texto), avatar en círculo, chevron ›, feedback al tocar,
  y el **soporte pasó a VERDE** (era violeta, se confundía con el canal). Copys más claros:
  "Canal Exclusivo / Promos y sorteos" y "Soporte 24/7 / Te respondemos al toque".
  ⚠️ **Las URLs salen de `Config['communityConfig']`** (`channelUrl`/`supportUrl`), que se
  edita en el panel → COMANDOS. En la captura del owner sólo se veía el canal porque
  `supportUrl` está VACÍA: hay que cargarla ahí para que aparezca la tarjeta de soporte.
- **REVISIÓN ADVERSARIAL (agente sobre el diff) — 1 bug REAL corregido + 1 blindaje:**
  - 🔴 **BUG DE ZONA HORARIA (corregido).** `canClaimDailyRefund` comparaba "día
    calendario" con `toDateString()`, que usa la TZ del **proceso**: en EB es **UTC**, y
    Argentina es UTC−3. O sea que el "día" del server arrancaba a las **21:00 ART**.
    Un usuario que reclamaba a las 22:00 ART quedaba marcado como "ya reclamó hoy" hasta
    las 21:00 del día siguiente (**~21 h de bloqueo falso**) y, si no volvía después de esa
    hora, **PERDÍA ese período para siempre**. En la práctica: todo el que reclama de noche
    perdía uno de cada dos reembolsos diarios. **Fix:** `canClaimDailyRefund(userId,
    periodDateStr)` ahora consulta el **periodKey EXACTO** del día a reembolsar → la puerta
    de UX coincide 1:1 con el candado del índice único y deja de depender de la TZ del
    server. `nextClaim` pasa a ser la próxima medianoche **argentina** real
    (`_nextArgentinaMidnightISO`, ART = UTC−3 fijo, sin horario de verano). Verificado
    forzando `TZ=UTC`: 22:00 ART → devuelve 00:00 ART del día siguiente (el método viejo
    devolvía las 21:00 ART, un día entero tarde).
    ⚠️ **Los reembolsos semanal y mensual tienen la MISMA familia de bug** (usan `getDay()`
    y `getDate()`, también en UTC → la ventana semanal real es domingo 21:00 → martes
    20:59 ART). Es PREEXISTENTE y no se tocó en esta tanda; queda anotado para arreglarlo.
  - **Blindaje de la reserva:** el `creditUserBalance` del diario quedó en su propio
    try/catch que **borra la reserva antes de propagar**. Si JUGAYGANA tiraba una excepción
    (en vez de devolver `success:false`) justo ahí, el `RefundClaim` quedaba huérfano y el
    usuario perdía el día sin cobrar. Importa más en el diario que en el semanal porque se
    reclama 7× más seguido. También se envolvió el `Transaction.create` posterior: si falla
    DESPUÉS de acreditar, se loguea pero ya no devuelve "Error del servidor" a alguien que
    sí cobró.
  - **Confirmado OK por la revisión** (no se tocó): el orden reserva→acreditar, el guard de
    $0 antes de reservar, el borde del **día 1** en el cálculo del rango (status y claim
    coinciden), el contrato completo del objeto `daily` contra los 3 consumidores del front,
    `showMyMonthModal` sin caminos de TypeError (todos los accesos guardados, incluido
    backend viejo sin `s.daily`), ids únicos y modal bien anidado, y compatibilidad en las
    dos direcciones con clientes cacheados (JS viejo + back nuevo, y JS nuevo + back viejo
    durante el rolling deploy).
- 🔴 **ÍNDICE ANTI-DOBLE-COBRO: estaba MAL DECLARADO — corregido y ahora se auto-repara.**
  Toda la garantía de que un reembolso no se paga dos veces descansa en el índice único
  `{userId, type, periodKey}` de `refundclaims` (el RefundClaim se crea ANTES de acreditar;
  el E11000 aborta el pago — #96). Estaba declarado con **`sparse`**, y en un índice
  **COMPUESTO** `sparse` sólo excluye el doc si le faltan TODOS los campos: como `userId`
  siempre existe, los claims viejos con `periodKey` null quedaban indexados como null y, con
  dos o más, **la creación del índice fallaba EN SILENCIO** → el sistema podía estar
  corriendo sin ningún candado. (El header de `scripts/migrate-refund-periodkey.js` ya
  documentaba esto desde hacía meses, pero el modelo nunca se corrigió y el script era
  manual: probablemente nunca se corrió.)
  - **Modelo corregido:** `partialFilterExpression: { periodKey: { $type: 'string' } }` en
    lugar de `sparse` (`src/models/RefundClaim.js`).
  - **Rutina de arranque nueva (`[refund-index]` en server.js), en CADA boot:** si el índice
    ya está bien, es sólo una lectura de metadatos (barato, no toca la colección). Si no:
    (1) rellena los `periodKey` faltantes, (2) busca duplicados reales, (3) borra el índice
    viejo y crea el correcto. Si encuentra **duplicados** (= alguien cobró dos veces el mismo
    período en el pasado) **NO borra nada** —son registros de plata— y loguea en ERROR la
    lista con un aviso de que el sistema está sin candado, para que el owner los resuelva.
    Nunca tumba el arranque.
  - **Bug del backfill corregido:** el script viejo derivaba el `periodKey` de la fecha del
    RECLAMO, pero el período reembolsado es otro (el diario paga AYER, el semanal la semana
    PASADA, el mensual el mes PASADO) → generaba claves corridas que no coinciden con las del
    código vivo. La rutina nueva prioriza el campo `period` que guarda el propio claim y sólo
    cae a derivar de `claimedAt` restando un período. Verificado con casos borde (día 1,
    cambio de año, lunes vs martes). El script quedó marcado como OBSOLETO — no correrlo.
- **⚠️ Consecuencia del solape que el owner aceptó, con el número concreto:** un cliente que
  reclama los tres cobra ~**3× el % de su rango** sobre la misma pérdida → en 🥇 Oro son
  **30% de cashback**. Roza el "tope 30% en TODO lo automático" documentado en CLAUDE.md.
  Es lo que el owner pidió explícitamente; queda registrado por si más adelante quiere
  descontarlos entre sí.
- **Nota de carga:** `/api/refunds/status` pasó de 3 a **4 llamadas NETWIN concurrentes** a
  JUGAYGANA (+33%), y `getUserNetwinForDateRange` **no cachea**. Corre en cada
  `initializeSession` y tras cada reclamo. Si la del diario falla, `dailyNetLoss` cae a 0 y
  el cliente ve $0 — indistinguible de no tener pérdida. `showMyMonthModal` usa el estado ya
  cacheado a propósito (no dispara otra tanda de llamadas).
- **Validado:** `node --check` OK en los 9 archivos tocados; ids únicos y `<div>` balanceados
  (377/377) en index.html. **`?v=53` + `CACHE_VERSION='v53'`** (HTML+JS+CSS juntos, regla
  de #97). Sin migraciones de datos destructivas. **Back necesita redeploy.**
  **PROBAR tras deploy:** reclamar el diario (monto = % del rango sobre la pérdida de ayer),
  reclamarlo dos veces seguidas (la segunda debe rechazar), tocar la card USUARIO (modal MI
  MES con los 3 reembolsos), cargar `supportUrl` en COMANDOS y ver la tarjeta de soporte,
  y abrir con una PWA vieja cacheada (no debe romper).

## Sesión 2026-08-13

### 101. PWA en iOS: la app instalada arranca con la sesión ya iniciada (traspaso por `start_url`)
- **Problema (confirmado por el owner en un iPhone real):** al agregar la app a inicio desde
  Safari, la PWA **abre pidiendo login** aunque en Safari la sesión siga abierta. Causa: en
  iOS la web app de la pantalla de inicio corre en **su propio contenedor de almacenamiento**,
  separado de Safari → no hereda `localStorage`, donde vive `userToken`. **En Android/Chrome
  y escritorio NO pasa**: la app instalada comparte origen y storage, así que ya arrancaba
  logueada (`app.js:10` lee el token y llama a `verifyToken()`).
- **Verificado antes de tocar nada:** el `start_url` del manifest era `/?source=pwa` estático
  y **`source=pwa` no lo leía NADIE** (grep en todo el repo: sólo aparecía en manifest.json).
  No había ningún mecanismo de traspaso.
- **Solución (reusa el canje del autologin de #100):** el `start_url` es la ÚNICA URL que se
  ejecuta DENTRO del contenedor de la app, así que es por donde se puede pasar la sesión.
  1. `POST /api/auth/pwa-session-token` (autenticado): el usuario pide un token **para sí
     mismo**. TTL corto (`PWA_SESSION_TTL_MINUTES`, **30 min** — se usa en el acto) y **NO
     toca `mustChangePassword`** (a diferencia del link de admin: acá ya tiene contraseña).
     Sólo para `role: user`.
  2. `GET /manifest.json?al=TOKEN` (ruta nueva ANTES de `express.static`): devuelve el mismo
     manifest pero con `start_url: "/?al=TOKEN"`. **`id` y `scope` quedan intactos** — si
     cambiaran, el navegador lo tomaría como otra app. Sin `?al` o con formato inválido cae
     al static de siempre. `Cache-Control: no-store, private` (es de un solo usuario y un
     solo uso). Filtro de forma del token (`^[A-Za-z0-9_-]{20,120}$`) probado contra path
     traversal y basura.
  3. `primePwaSessionHandoff()` (ui.js): al mostrar las instrucciones de instalación **de
     iOS**, pide el token y reescribe el `href` del `<link rel="manifest">`. Fire-and-forget
     a propósito (el usuario todavía tiene que abrir el menú Compartir, sobra tiempo) y
     best-effort: si falla, se instala igual y pide login una vez, como hoy.
  4. Al abrir la app, `consumeAutologinFromUrl()` (ya existía) canjea el token y deja la
     sesión armada adentro del contenedor.
- **⚠️ Trampa que cazó la revisión y HABÍA que resolver:** iOS abre el `start_url` en **CADA
  arranque**, así que del segundo en adelante el token ya está usado y el canje falla. Sin
  fix, el usuario habría visto un toast de error **cada vez que abre la app**. Ahora
  `_runAutologin` distingue: si el canje falla **y ya hay sesión**, sigue de largo en
  SILENCIO (`verifyToken()`); sólo avisa cuando NO hay sesión (ahí el error sí es útil:
  el link venció o ya se usó).
- **Comparte los campos `autologin*` de User** con el link de admin: pedir un token de PWA
  PISA un link de admin vivo para ese usuario. Benigno y documentado — sólo puede pasar si
  el usuario ya está logueado, y en ese caso no necesita el link (el admin lo regenera con
  un clic).
- **Validado:** `node --check` OK (server.js, ui.js, auth.js); manifest sigue siendo JSON
  válido tras inyectar `start_url`; filtro del token probado con casos maliciosos.
  **NO hace falta bumpear `?v`/CACHE_VERSION** (index.html no se tocó; el href del manifest
  se reescribe en runtime). Back necesita redeploy. **PROBAR EN UN IPHONE REAL:** logueado en
  Safari → Instalar App → Agregar a inicio → abrir el ícono (debe entrar SIN pedir login) →
  **cerrarla y volver a abrirla** (debe seguir logueada y SIN toast de error).
  ⚠️ Que iOS respete el `start_url` del manifest al agregar a inicio es lo que marca el
  estándar, pero Apple cambió el comportamiento entre versiones — si no funciona, el
  siguiente intento sería que el propio `start_url` NO se canjee sino que la app pida la
  sesión de otra forma. Degrada sin romper: si iOS lo ignora, queda el login de hoy.

### 100. LINK DE AUTOLOGIN (alta por agente) + el registro público deja de vincular cuentas de JUGAYGANA
- **Contexto (decisión del owner):** se va a reemplazar el proyecto **autoreembolsos** por
  ESTE código. autoreembolsos entra con usuario SIN contraseña; vipcargas pide contraseña.
  Requisitos: (a) el que ya tiene sesión iniciada NO la pierde; (b) el que no la tiene, el
  agente le crea la cuenta desde el panel (se vincula sola a JUGAYGANA) y le manda un
  **link de autologin** por WhatsApp; (c) al entrar, cambio de contraseña OBLIGATORIO con
  SMS **omitible**, pero SMS **obligatorio para retirar**.
- **Auditoría de compatibilidad de sesiones (con la IA del otro repo):** son el mismo
  linaje de código → `JWT_SECRET`, claim `userId`, `localStorage['userToken']`,
  `User.findOne({id})` y hasta el nombre del service worker (`firebase-messaging-sw.js`,
  scope `/`) COINCIDEN. **Las sesiones sobreviven** con: mismo valor de `JWT_SECRET`
  (está en SSM del proyecto viejo), misma `MONGODB_URI` y mismo dominio. NO hace falta
  ningún shim de localStorage.
- **Lo que YA existía y NO se tocó** (verificado leyendo el código): modal forzado de
  contraseña (`mustChangePassword` + allow-list en authMiddleware), crear contraseña sin
  saber la anterior, **omitir el SMS** (`POST /api/auth/change-password/pending` → deja
  `phoneVerificationPending:true`; botón "📲 Entrar de forma temporal" ya en el modal,
  index.html:1081) y **SMS obligatorio al retirar** (`/api/withdraw` corta con
  `phoneVerified !== true`). Los 2 endpoints de alta por admin (`POST /api/users` y
  `POST /api/admin/users`) YA validan que el username no exista local y YA vinculan la
  cuenta de JUGAYGANA vía `syncUserToPlatform`.
- **Registro PÚBLICO ya no vincula (server.js, los 2 endpoints):** si `syncUserToPlatform`
  devuelve `alreadyExists`, ahora responde 400 `USERNAME_TAKEN` ("Ese nombre de usuario ya
  está en uso. Si ya tenés una cuenta, iniciá sesión."). **Por qué:** en el registro el
  username es la ÚNICA prueba de identidad → cualquiera podía registrarse con el nombre de
  otro y quedarse con su cuenta Y SU SALDO. Era preexistente (el camino `found` vinculaba
  desde siempre), pero se vuelve crítico al migrar una base donde el 100% de los usuarios
  existe en JUGAYGANA. **Regla del owner: vincular es potestad del ADMIN, no del registro.**
- **Link de autologin — NUEVO:**
  - Campos en User: `autologinTokenHash` (SHA-256; el claro vive SOLO en el link),
    `autologinExpiresAt`, `autologinUsedAt`, `autologinCreatedBy` (auditoría) + índice
    sparse por hash. Un link nuevo PISA al anterior (uno vivo por usuario).
  - `POST /api/admin/users/:id/autologin-link` — **admin general únicamente** (generar el
    link ES entrar a la cuenta; mismo criterio que el reset de contraseña) y **nunca sobre
    staff**. Setea `mustChangePassword:true`. Devuelve `{ link, expiresAt, expiresInHours }`.
    TTL por `AUTOLOGIN_TTL_HOURS` (**72 h**, elegido por el owner) y **UN SOLO USO**.
  - `POST /api/auth/autologin` — público. **Es POST a propósito: WhatsApp/Facebook visitan
    los links para armar la vista previa y con un GET el crawler quemaría el token de un
    solo uso antes de que el usuario lo abriera.** El "un solo uso" se garantiza con
    **reserva atómica** (`findOneAndUpdate` con `autologinUsedAt:null` + no vencido en el
    FILTRO) — mismo patrón que #96; sin eso sería un TOCTOU. Errores sin distinguir
    "no existe"/"vencido"/"usado" (no dar información a quien pruebe tokens).
  - SHA-256 y no bcrypt a propósito: el token tiene 256 bits de entropía real (no es una
    contraseña humana) y el canje tiene que ser una lectura indexada barata.
  - Base del link: se arma con el **host del REQUEST** (el mismo código va a correr en
    vipcargas Y en autoreembolsos; el panel siempre se abre desde el dominio correcto),
    con `PUBLIC_BASE_URL` como override. ⚠️ `PUBLIC_BASE_URL` se lee al arrancar, ANTES
    del bootstrap SSM → va como env property de EB, NO en SSM (mismo gotcha que PROXY_URL).
  - PWA: `consumeAutologinFromUrl()` (auth.js) detecta `?al=TOKEN`, **limpia la URL con
    `replaceState` ANTES de cualquier await** (que no quede el token en la barra si
    recarga o comparte) y canjea por POST. `app.js` la llama ANTES de `verifyToken` y
    aborta el arranque normal si había token.
  - Panel: botón 🔗 en la fila del usuario (solo admin general, no staff) → confirm →
    copia el link al portapapeles, con fallback a `prompt()` si el navegador lo bloquea.
- **CERRADO el atajo de la contraseña fija `asd123` (pedido del owner, mismo día):**
  - **Antes:** el login importaba al usuario de JUGAYGANA creándolo con `password:'asd123'`
    FIJA y recién después comparaba contra ese mismo valor → **quien supiera un username
    entraba escribiendo "asd123"** y se quedaba con la cuenta. Encima había un fallback
    explícito (server.js ~3546) que aceptaba `asd123` para `source==='jugaygana'` sin
    `passwordChangedAt`.
  - **Ahora:** la importación valida la contraseña **contra JUGAYGANA**
    (`jugayganaService.loginAsUser`) ANTES de crear nada, y guarda la contraseña REAL del
    usuario (hasheada por el pre-save). El fallback explícito se ELIMINÓ (lápida en el
    código; rollback por `git revert`).
  - **`loginAsUser` ahora marca `transient:true`** cuando la plataforma no respondió (HTML
    de Cloudflare / timeout / red). El login lo traduce a **503 `PLATFORM_UNAVAILABLE`**
    ("probá en 1-2 minutos") en vez de "credenciales inválidas": decirle eso a alguien que
    tiene la contraseña bien lo manda a resetearla al pedo.
  - Guard nuevo: sin `password` no se importa nada (el `temporaryCode` sólo puede existir
    para un usuario que YA está en esta base).
  - **DECISIÓN DEL OWNER (2026-08-13), para no volver a discutirla:**
    1. **NO se usan contraseñas aleatorias.** La contraseña elegida por quien crea la
       cuenta vale para vipcargas Y para JUGAYGANA (ya es así: registro y altas de admin
       propagan la contraseña elegida). **Si un admin elige `asd123`, está perfecto** — el
       problema nunca fue el valor, sino que apareciera SIN que nadie lo eligiera.
    2. **NO se fuerza el cambio de contraseña** a los usuarios que hoy tienen `asd123`
       guardada. "Si deciden tener esa, que la tengan." (Coherente con la remoción previa
       del forzado, server.js:3552.)
  - **`asd123` residual del lado de JUGAYGANA — analizado, NO es un agujero de vipcargas:**
    el auto-alta de `depositToUser`/`withdrawFromUser` crea la cuenta EN LA PLATAFORMA con
    `asd123` (ídem el sync de admin, server.js:5527, y el default `|| 'asd123'` de
    `syncUserToPlatform`). **Verificados los 9 call sites de deposit/withdraw: TODOS parten
    de un usuario que ya existe en la base de vipcargas.** Y la validación contra JUGAYGANA
    sólo corre en la importación del login, o sea cuando el usuario NO existe localmente
    → para estas cuentas nunca se ejecuta: el login compara contra la contraseña real
    guardada acá. **Conclusión: ese `asd123` no habilita ningún acceso a vipcargas.** Lo
    único que queda es que su contraseña EN el sitio de JUGAYGANA sea `asd123`, relevante
    sólo si el usuario entra directo a la plataforma. No se cambia nada.
  - **Cuándo se dispara ese auto-alta** (es una red de reparación, no un camino normal):
    cuando el usuario existe en vipcargas pero NO en JUGAYGANA — porque la creación en la
    plataforma al registrarse/crear por admin es **fire-and-forget** (`.then()` sin await,
    server.js:5180: si falla no se reintenta ni se registra el error, el user queda en
    `jugayganaSyncStatus:'pending'`), o porque borraron la cuenta del lado de la plataforma.
- **Pendiente de la migración (no hecho todavía):** script one-shot que ponga
  `mustChangePassword:true` a los usuarios sin contraseña real y normalice los roles que
  vipcargas no acepta (`closings_viewer`/`roulette_viewer` no están en el enum de
  `User.js:80` → ValidationError en el primer `save()`); parche para que los tokens
  legacy con `scope:'refunds-only'` no queden como tokens de privilegio TOTAL (vipcargas
  ignora `scope`); y verificar `referralCode` (unique+sparse: los nulls explícitos rompen
  la construcción del índice). ⚠️ El login **auto-limpia** `mustChangePassword` si el
  usuario entra con `asd123` (server.js:3568) — puede desarmar la migración.
- **Validado:** `node --check` OK en los 5 archivos (server.js, User.js, auth.js, app.js,
  admin.js). Sin migraciones de datos (los campos nuevos son opcionales; el índice lo crea
  Mongoose por autoIndex). **Back necesita redeploy.** **`?v=52` + `CACHE_VERSION='v52'`**
  (HTML y JS cambiaron juntos por el ajuste del teléfono opcional — regla de #97).

- **AJUSTE tras probar el link en producción (mismo día):** el modal de cambio obligatorio
  pedía el teléfono como **obligatorio** (captura del owner). El botón "📲 Entrar de forma
  temporal" existía pero vivía en el **paso 2** (la pantalla del OTP), o sea que había que
  cargar un teléfono y pedir el SMS para siquiera poder omitirlo. Ahora, **solo dentro del
  cambio OBLIGATORIO** (`VIP.state.passwordChangePending`): el campo deja de ser `required`,
  el label dice "(opcional)", el texto de ayuda avisa que **para RETIRAR va a necesitar
  verificarlo por SMS**, y `handleChangePassword` suma el **CASO A2** (sin teléfono y sin
  teléfono verificado → commitea directo). El backend ya lo aceptaba sin tocar nada:
  con `mustChangePassword:true` no pide la contraseña actual y con `requestedPhone` null
  deja `isPhoneChange` en false. El usuario entra con `phoneVerified:false` → `/api/withdraw`
  lo frena al retirar, que es exactamente lo pedido. Fuera del cambio obligatorio el
  teléfono sigue siendo obligatorio (ahí no hay urgencia de dejarlo entrar).
  IDs nuevos en index.html (`changePasswordWhatsAppLabel`, `changePasswordWhatsAppHint`)
  para no depender de `querySelector` posicional. `_commitPasswordChange` refresca el
  banner de "verificá tu teléfono" al cerrar, así el usuario ve enseguida lo que le falta.

- **AJUSTE 2 — el link se muestra en un recuadro y sale solo al crear el usuario** (pedido
  del owner tras usarlo): antes el link se copiaba al portapapeles con un toast, y si el
  navegador bloqueaba el portapapeles caía a un `prompt()` feo. Ahora hay un modal
  `autologinLinkModal` (adminprivado2026/index.html) con el **username** bien visible, el
  link en un `<textarea>` seleccionable (click = select all), el aviso de un-solo-uso +
  vencimiento, y botón "Copiar de nuevo". **Se copia solo al abrirse.**
  `copyAutologinLink()` usa `navigator.clipboard` con fallback a `execCommand('copy')`
  (navegadores que niegan el permiso o contextos sin HTTPS) y, si nada funciona, deja el
  texto seleccionado y lo avisa en amarillo — el link nunca se pierde.
  **Además: al crear un usuario desde el panel** (`role === 'user'`, admin general), el
  link se genera y se muestra AUTOMÁTICAMENTE — es el paso siguiente natural del alta.
  `generateAutologinLink` acepta `{skipConfirm:true}` para no preguntar dos veces en ese
  caso. `POST /api/admin/users` ya devolvía `user.id` y `user.username`, así que no hubo
  que tocar el backend.
  **PROBAR tras deploy:** generar link desde el panel y abrirlo en incógnito (debe entrar
  y saltar el modal de contraseña), abrirlo DOS veces (la segunda debe fallar), esperar el
  vencimiento, registro público con un username que ya exista en JUGAYGANA (debe decir
  "ya está en uso", NO vincular), y alta por admin de un usuario que existe en JUGAYGANA
  (SÍ debe vincular).

### 99. REGISTRO — fin del `[object Object]` + `syncUserToPlatform` con lookup tri-estado y recuperación de "ya existe"
- **Síntoma reportado por el owner (con captura):** un usuario intentó registrarse
  (`VIPjuancito2020`) y la PWA mostró **"No se pudo crear el usuario en JUGAYGANA:
  [object Object]"**. El mensaje real quedaba oculto.
- **Causa del `[object Object]`:** `createPlatformUser` devolvía `error: data?.error`
  TAL CUAL, y JUGAYGANA a veces manda `error` como **objeto**, no string. En
  `server.js` se concatenaba (`'…: ' + jgResult.error`) → JS lo convierte a
  `[object Object]`. Mismo bug latente en los logs (template literals) y en
  `jugayganaPublisherSessions.js:325`, donde además terminaba **persistido** en
  `User.jugayganaSyncError` (el panel quedaba sin diagnóstico).
- **Causa de fondo (por qué falló ESE registro):** `syncUserToPlatform` chequeaba
  existencia con `getUserInfoByName`, el wrapper de 2 estados que **colapsa
  `error` y `not_found` en `null`**. Con JUGAYGANA intermitente (HTML/Cloudflare,
  timeout, sesión caída por el proxy en 402 — ver nota del proxy más abajo), un fallo
  de la búsqueda se leía como "no existe" → se disparaba `CREATEUSER` → la plataforma
  respondía "user already existing" → el registro moría con un error confuso.
  `depositToUser`/`withdrawFromUser` YA tenían la red de seguridad para ese caso
  (#patrón de re-lookup); `syncUserToPlatform` NO.
- **Fix 1 — `errToString()` + `safeJson()` (jugaygana.js, exportado):** normalizan a
  string cualquier forma de error (string, `{message}`, `{error}`, `{msg}`,
  `{description}`, objeto plano → JSON de ≤300 chars, array, `Error`, circular →
  fallback). `safeJson` nunca tira ni devuelve `undefined` (ojo: `JSON.stringify(undefined)`
  es `undefined` y un `.slice()` encima explota). **REGLA NUEVA: todo `.error` que
  devuelvan los clientes JUGAYGANA pasa por `errToString`.** Aplicado en
  `createPlatformUser` (+ loguea la respuesta CRUDA, que es lo único que permite
  diagnosticar un rechazo nuevo), en `jugayganaPublisherSessions.js` y como defensa en
  profundidad en los 2 endpoints de registro.
- **Fix 2 — `syncUserToPlatform` reescrito** con contrato explícito
  (`{success, alreadyExists?, jugayganaUserId, jugayganaUsername}` /
  `{success:false, error:<STRING>, code, transient}`):
  1. Lookup **tri-estado** (`lookupUserOrError`) en vez de `getUserInfoByName`.
  2. `found` → vincula. `error` → **igual intenta crear** (mejor-esfuerzo: es el camino
     que históricamente funcionaba; abortar ahí habría perdido registros válidos) pero
     recuerda el fallo en `lookupFailed`.
  3. Si `CREATEUSER` dice "already existing" (helper compartido `looksLikeAlreadyExists`)
     → **re-busca 3× cada 1,5 s y VINCULA** en vez de fallar.
  4. Clasificación del error final: `LOOKUP_UNAVAILABLE` / `EXISTS_UNCONFIRMED` /
     `PLATFORM_UNAVAILABLE` (todos `transient:true`) vs `CREATE_FAILED`
     (`transient:false` = rechazo real: nombre/contraseña que la plataforma no acepta).
- **Fix 3 — mensajes al cliente diferenciados** (`server.js` en `/api/auth/register` y
  `/api/auth/register-quick`): si `transient` → se muestra el texto ya redactado ("La
  plataforma no está respondiendo en este momento (…). Esperá 1-2 minutos y volvé a
  intentar."), sin el prefijo técnico ni culpar al nombre elegido. Si no, el prefijo de
  siempre + el motivo REAL de JUGAYGANA. Ambos loguean
  `[Register] JUGAYGANA rechazó a <user>: [<code>] <error>`.
- **Refactor menor prolijo:** `depositToUser` y `withdrawFromUser` tenían el bloque de
  normalización y la lista de substrings de "ya existe" **duplicados**; ahora usan
  `errToString` + `looksLikeAlreadyExists`. Comportamiento idéntico (verificado caso por
  caso: `already exist`/`already existing`/`duplicate`/`ya existe`).
- **Status HTTP:** se mantiene **400** en los 2 endpoints incluso para errores
  transitorios (503 sería más correcto, pero `register-quick` no tiene caller en este
  repo — lo consume una landing externa — y cambiarle el status es riesgo sin necesidad).
  El front de la PWA usa `response.ok` + `data.error`, así que el mensaje llega igual.
- **⚠️ Consecuencia de diseño a tener en cuenta (NO es nueva, ahora se dispara un poco
  más seguido):** si el username ya existe en JUGAYGANA, el registro **vincula** al
  usuario local con esa cuenta de plataforma preexistente (con su saldo y su contraseña
  vieja). Eso ya pasaba en el camino `found` desde siempre; el cambio sólo hace que el
  caso "la lookup dio falso negativo" se comporte igual que el caso normal, en vez de
  fallar. Si el owner quiere BLOQUEAR usernames ya existentes en la plataforma, es una
  decisión de producto aparte.
- **Nota de contexto (mismo día):** el owner reportó también "No hay sesión válida" en el
  panel al depositar. Eso **no es un bug del repo**: el proxy (`PROXY_URL`) agotó su
  ancho de banda y responde `HTTP 402 "Bandwidth limit reached"` a TODO el tráfico hacia
  JUGAYGANA, así que `ensureSession` falla en loop. Se arregla recargando/cambiando el
  proxy. ⚠️ `PROXY_URL` se lee al `require()` (antes del bootstrap SSM) → tiene que estar
  como **environment property de EB**, NO en SSM, o no toma efecto. En los mismos logs
  aparece `[hgcash-fanout] … 404` contra autoreembolsos.com (endpoint inexistente del
  lado de ellos; es fire-and-forget, no afecta vipcargas — kill switch
  `HGCASH_FANOUT_URL=off`).
- **Validado:** `node --check` OK en los 3 archivos tocados (jugaygana.js, server.js,
  jugayganaPublisherSessions.js). Helpers testeados en aislamiento con 13 formas de error
  + circulares + `undefined` → ningún caso devuelve `[object Object]`. Verificado que los
  6 callers de `syncUserToPlatform` en server.js siguen leyendo campos que el contrato
  mantiene (`success`, `alreadyExists`, `jugayganaUserId`, `jugayganaUsername`,
  `user?.user_id`, `error`). Sin migraciones. **Back necesita redeploy.**
  **PROBAR tras deploy:** registro normal nuevo, registro con un username que ya exista
  en JUGAYGANA (debe vincular y entrar, no error), y forzar un error de la plataforma
  para confirmar que NUNCA más aparece `[object Object]`. En los logs, buscar
  `CREATEUSER falló … | raw:` para ver qué respondió realmente JUGAYGANA en el caso de
  `VIPjuancito2020` si se repite.

## Sesión 2026-07-28

### 98. UI del home: REEMBOLSOS siempre visibles (fuera del menú colapsable) + tamaños emprolijados
- **Pedido del owner (con captura):** al tocar "Ocultar menú" se escondía TODO, incluidos los
  reembolsos ("lo que más se usa y más retiene"); y había recuadros muy grandes y otros muy
  chicos.
- **Reembolsos SIEMPRE visibles:** el recuadro (`.dash-refunds`, con badge de rango + botones
  semanal/mensual) se movió FUERA de `#homePanel`, a un wrapper nuevo `.dash-refunds-sticky >
  .dash-refunds-frame` (marco dorado propio, antes lo aportaba `.dash-top`), ubicado ANTES del
  panel — mismo patrón que el botón RETIRAR MI PREMIO. Con el menú oculto queda: reembolsos →
  barra del menú → retirar → chat. Cambio de HTML/CSS inline puro: TODOS los ids se conservan y
  `git diff` de public/js/ solo toca un comentario → NO hace falta bumpear `?v`/CACHE_VERSION
  (regla de #97: solo cuando cambian DOM y JS juntos).
- **Tamaños:** badge de rango pasó de botón full-width a PILL junto al título (fila
  `.dash-refunds-head`); botones semanal/mensual parejos a lo ancho (flex:1 en fila ancha);
  card USUARIO de columna angosta (84px) a fila horizontal compacta (flex:1); banners del bono
  100% compactados (padding/fonts) y centrados con `width:calc(100% - 16px); max-width:664px`
  (= ancho interno del resto). `#unifiedRefundBtn` ELIMINADO (markup muerto: display:none, cero
  referencias JS, su CSS apuntaba a `.header-center` que no existe).
- **⚠️ Trampa flexbox que cazó la revisión (agente):** `.chat-section` es flex column → un flex
  item con `margin: X auto` NO se estira (queda a fit-content, una pastilla de ~290px). Fix:
  `.dash-refunds-sticky` lleva `width:100%; box-sizing:border-box` además del max-width+auto.
  Si se agrega otro hijo directo a `.chat-section`, recordar esto.
- **Botón flotante "📱 Instalar App / Agregar a Inicio" subido:** estaba `position:fixed;
  bottom:20px` y TAPABA la barra de escribir mensaje (captura del owner). Ahora
  `bottom: calc(80px + safe-area)` → queda justo por encima del input (el estilo vive en el
  `<style>` que inyecta el JS inline de PWA en index.html).
- **Validado:** estructura de divs balanceada, IDs únicos, `node --check` OK (app.js — solo
  comentario). Agente revisor verificó: selectores JS todos por getElementById plano (ninguno
  dependía de la jerarquía vieja), colapso del panel intacto (BFC de overflow:hidden evita
  margen fantasma), media queries de responsive.css no pisan el layout nuevo, badge elipsiza
  bien a 320px. PROBAR tras deploy: abrir la PWA, ocultar el menú (los reembolsos y RETIRAR
  deben quedar), badge de rango y montos en el recuadro sticky, banner del bono 100%.

### 97. REEMBOLSOS POR RANGO (🥉🥈🥇, sin diario) + bono instalación → cupón 100% próxima carga
- **Pedido del owner:** (a) eliminar el reembolso DIARIO y dejar solo semanal y mensual, con un
  sistema de RANGOS según lo perdido en el mes: hasta $30.000 → bronce 3%, hasta $100.000 →
  plata 5%, más → oro 10%, siempre sobre NETWIN; (b) el bono por instalar la app deja de regalar
  $5.000 y pasa a desbloquear un **100% EXTRA en la próxima carga**, con visibilidad y botón
  "marcar usado" para el admin. Decisiones confirmadas por el owner: el % del rango aplica a
  AMBOS reembolsos; rango por mes calendario; el 100% lo acredita el AGENTE a mano; el cliente
  VE su rango en la PWA.
- **Rangos (backend):** `Config['refundTiers']` (editable panel→COMANDOS, solo admin general,
  `GET/POST /api/admin/refund-tiers` — reemplazan a refund-percents; `Config['refundPercents']`
  queda huérfana en DB). `getRefundTiers()` + `computeRefundTier()` (corte INCLUSIVO: $30.000
  exactos = bronce). **Qué mes define el rango:** mensual → el propio mes reembolsado; semanal →
  el mes del LUNES de la semana reembolsada (mes en curso a hoy, o el mes anterior COMPLETO si
  la semana arrancó allá). ⚠️ Decidir por el domingo era un bug que la revisión cazó: en la
  primera semana de cada mes el rango se calculaba con 1-2 días del mes nuevo y descartaba toda
  la pérdida del mes anterior (Oro caía a Bronce). `RefundClaim` guarda `tier`; los claims pasan
  `jugayganaUserId` a `creditUserBalance` (evita un lookup flaky). Guard nuevo
  `refundAmount <= 0` ANTES de reservar (con % 0 o pérdida ínfima se quemaba el período por $0).
  El patrón #96 (RefundClaim ANTES de acreditar) quedó intacto; el netwin del rango se consulta
  ANTES de reservar (fallo → abortar reintentable, sin reserva huérfana).
- **Diario eliminado:** `POST /api/refunds/claim/daily` = stub amigable (success:false +
  mensaje explicando los rangos) porque las PWAs cacheadas lo siguen llamando (lección #88);
  `GET /api/refunds/status` devuelve un `daily` inerte con el shape que el JS viejo espera +
  objeto `tier` nuevo (rango en vivo del mes, nextTier con `missing` = tope−pérdida+1, tabla de
  rangos). `canClaimDailyRefund` eliminada de models/refunds.js. Ticker fake sin daily/bono.
- **PWA:** botón diario ELIMINADO del dashboard; badge `#dashTierBadge` (TU RANGO: 🥇 ORO ·
  10%) + panel `#unifiedTierPanel` en el modal unificado (rango, pérdida del mes, cuánto falta
  para subir, tabla 🥉🥈🥇 y nota de que el mensual usa el rango del mes reembolsado); copys de
  infoModal/adServiceModal/beneficios/welcome actualizados. **`?v=51` en TODOS los script/link
  de index.html** (fix de raíz de la revisión: el SW SWR servía UNA carga de HTML nuevo + JS
  viejo → TypeError por el DOM del botón diario eliminado y toast falso "¡$5.000 acreditado!").
  REGLA NUEVA: al cambiar HTML y JS juntos, bumpear `?v` y CACHE_VERSION (v51) al mismo número.
- **Cupón 100% instalación:** el claim (mismos gates: standalone real, teléfono verificado,
  anti-multicuenta por token) ya NO llama a JUGAYGANA — la reserva atómica setea también
  `installBonus100Pending/GrantedAt` (sin plata → sin rollback). Campos nuevos en User
  (+`UsedAt/UsedBy`). Panel: banner VERDE en el chat (patrón fueguito) con "✓ Marcar usado" →
  `POST /api/admin/users/:id/install-bonus-100/apply` (depositorMiddleware, update atómico con
  guard). PWA: banner dorado "Reclamar mi 100%" → al reclamar, banner verde "BONO ACTIVO…
  avisale al cajero" (persiste hasta que el admin lo marca usado; se refresca al recargar).
  Sección del panel renombrada "Bono App (100%)" con stats cupón pendiente/usado y "Pagado
  legacy"; feed de reclamos excluye cupones (sin monto mostrable). Comando NUEVO
  `/sys_install_bonus_100`; `/sys_install_app` con copy nuevo.
- **Migración one-shot `migration_refund_tiers_install100_done`:** actualiza `/sys_welcome` y
  `/sys_deposit(_bonus)` por SUBSTRING (respeta ediciones del owner alrededor) y
  `/sys_install_app` solo-si-default; borra `/sys_install_bonus`; desactiva las reglas push
  `refund-pending-daily` (B1/B2) en DB. Seeds B1/B2 eliminados; copy de B3-B6 sin % fijos.
  ⚠️ Si el owner tenía editados esos comandos con textos viejos, la migración NO los toca:
  revisar COMANDOS tras el deploy (buscar menciones a "diario" o "$5.000").
- **Revisión con 2 agentes adversariales** (plata/races y contrato front-back/stale clients).
  Corregido: bug del rango semanal en cambio de mes (ALTA), ventana HTML nuevo + JS viejo
  (ALTA, fix `?v=51`), off-by-one de nextTier.missing, quema de período por $0, copia shallow
  de defaults, guards en el panel, CSS muerto, card "Diarios (descontinuado)".
- **Trade-offs aceptados (documentados, no bugs):** el claim semanal ahora depende de 2
  llamadas a JUGAYGANA (si falla la del rango → error reintentable; en el borde martes 23:59
  se puede perder la ventana); los reclamos daily históricos siguen visibles en ticker/reportes;
  el banner verde del cliente no se limpia por socket al marcarlo usado (solo al recargar);
  semanal y mensual siguen SIN descontarse entre sí (solape preexistente de #73); usuarios que
  ya cobraron los $5.000 legacy NO pueden reclamar el cupón (installBonusClaimed ya en true).
- **Validado:** `node --check` OK en todo lo tocado (server.js, jugaygana.js, models/refunds.js,
  User.js, RefundClaim.js, notificationRulesService.js, refunds.js, app.js, installbonus.js,
  roulette.js, SW, admin.js). Back necesita redeploy (corre la migración). **PROBAR tras
  deploy:** status de reembolsos (badge de rango + panel), reclamo semanal (lunes/martes) y
  mensual con el % del rango correcto, claim diario desde una PWA vieja (mensaje amigable),
  reclamo del bono de instalación (debe dar cupón, NO $5.000), banner verde en el chat del
  panel + "Marcar usado", editor de rangos en COMANDOS (solo admin general), y revisar
  COMANDOS por textos viejos con "diario"/"$5.000".

## Sesión 2026-07-09

### 96. SEGURIDAD — 2 races de doble-cobro cerrados con reserva atómica ANTES de acreditar (fueguito + reembolsos)
- **Contexto:** auditoría de seguridad completa del repo (4 frentes: auth/roles, plata, inyección,
  secrets). De los hallazgos, el owner pidió corregir AHORA los 2 races de plata explotables; el
  resto queda anotado para tandas siguientes. **Los detalles del resto NO se documentan acá a
  propósito** (el repo es público en GitHub — no se publica el mapa de ataque de algo sin arreglar).
- **Fueguito `POST /api/fire/claim-reward` (server.js) — race de doble/N-cobro por el cliente:** el
  handler acreditaba el premio (`makeBonus`, con un `await` largo) y RECIÉN DESPUÉS ponía
  `pendingCashReward` en 0. N requests concurrentes del mismo cliente leían todos el flag >0 y
  cobraban el premio (hasta $200.000) N veces (TOCTOU). **Fix:** reserva atómica —
  `FireStreak.findOneAndUpdate({userId, pendingCashReward:{$gt:0}}, {$set:{...en 0}}, {new:false})`
  ANTES de acreditar. Solo un request "gana" el doc con el monto; los demás reciben null → abortan.
  Si `makeBonus` falla, se RESTAURA el premio (guard `pendingCashReward:0` para no pisar uno nuevo)
  y el cliente puede reintentar. `totalClaimed` pasó a `$inc` atómico. Mismo patrón que ya usaban
  la ruleta y el bono de instalación (que estaban bien).
- **Reembolsos `POST /api/refunds/claim/{daily|weekly|monthly}` (server.js) — doble pago si el lock
  Redis cae en multi-instancia:** el orden era acreditar (`creditUserBalance`) y DESPUÉS crear el
  `RefundClaim` con el `periodKey` único → el índice único solo evitaba la fila duplicada, no el
  doble pago (dos instancias con el lock Redis degradado acreditaban ambas y la segunda solo fallaba
  al escribir la fila, con la plata ya duplicada). **Fix:** invertido el orden en los 3 — se CREA el
  `RefundClaim` PRIMERO (el índice único `userId+type+periodKey` es ahora el candado atómico real);
  si choca (E11000) → se aborta SIN acreditar; recién si la reserva ganó se acredita; si el crédito
  falla se borra la reserva (`deleteOne`) para permitir reintentar; el `transactionId` se persiste
  con un update posterior. El `acquireRefundLock` (Redis+fallback memoria) queda como defensa en
  profundidad (evita el trabajo duplicado del cálculo), pero ya NO es la única barrera de plata.
- **Validado:** `node --check` OK (server.js). Sin migraciones (el índice único ya existía —
  `RefundClaim.js:88`). Back necesita redeploy. PROBAR tras deploy: reclamar un reembolso normal
  (debe seguir funcionando) y una recompensa de fueguito; el doble-reclamo concurrente ahora paga
  una sola vez.

### 95. Lectura integral del repo + docs vivos (ARCHITECTURE/CLAUDE/WORKLOG) + limpieza de código muerto
- **Pedido del owner:** leer TODO el repo de punta a punta para tener contexto completo, y que
  `docs/ARCHITECTURE.md` y `CLAUDE.md` se mantengan actualizados junto con `WORKLOG.md` a medida
  que se trabaja — así una sesión nueva en Tails arranca sabiendo todo sin re-analizar el repo.
- **Lectura integral hecha (2026-07-09):** server.js completo (15.7k líneas), los 4 clientes
  JUGAYGANA, config/database.js, los 28 modelos, models/refunds.js legacy, y (vía agentes
  lectores) la PWA completa, el panel admin completo y todo src/ (servicios/rutas/middlewares/
  utils/scripts). Todo lo aprendido quedó volcado en `docs/ARCHITECTURE.md`.
- **`docs/ARCHITECTURE.md` REESCRITO** (versión 2026-07-09): líneas corregidas (authMiddleware
  ~L2477, login ~L3341, Socket.IO ~L7325 — el doc viejo apuntaba a posiciones de hace meses),
  y secciones nuevas: tabla de los 4 clientes JUGAYGANA (con el gotcha de que
  jugaygana-movements.js NO multiplica ×100), flujo completo de auto-carga hgcash y de pagos
  deductAtPay, mapa del front (PWA VIP.* + panel), tabla de motores/crons con su estado
  (encuesta/inactividad/estrategia apagados) e idempotencia por índices únicos, y ~20 trampas.
- **`CLAUDE.md` actualizado:** la REGLA PERMANENTE ahora cubre los 3 docs vivos (WORKLOG +
  ARCHITECTURE + CLAUDE), datos corregidos (server.js ~15.7k líneas, líneas reales) y gotchas
  de primer nivel nuevos (4 clientes JUGAYGANA, bonos apagados por flags, multi-instancia,
  front frágil por onclick/USERS_LIST_FIELDS).
- **LIMPIEZA de código muerto (verificado por grep antes de borrar cada cosa):**
  - **Sección "Base de Datos" del panel ELIMINADA por completo**: era inalcanzable — no existía
    nav-item `data-section="database"` ni `<section id="databaseSection">` en el HTML (quedó
    huérfana desde #79). Borrado: branch en switchSection, `loadDatabaseUsers`,
    `renderDatabaseUsers`, `verifyDatabaseAccessFromModal`, `showDatabasePasswordModal`,
    `dbAccessGranted/dbStoredPassword` (admin.js), el modal `databasePasswordModal`
    (index.html) y en el BACKEND los endpoints `POST /api/admin/database/verify` y
    `POST /api/admin/database/users` (dumpeaba TODA la base sin paginar) + dbPasswordMiddleware
    + el chequeo fatal de `DB_PASSWORD` (la env queda sin uso; se puede sacar de SSM cuando se
    quiera). ⚠️ La nota de #93 que decía que la sección Base de Datos "usaba" ese endpoint era
    incorrecta: la sección ya era inalcanzable. `getRoleLabel` y `escapeCsvField` se CONSERVAN
    (los usan la tabla de usuarios y el export CSV vivo). Rollback: `git revert`.
  - **`_suspiciousOpenUser` (admin.js)**: eliminada la rama que llamaba a `openChatByUsername`,
    función que nunca existió (siempre caía al fallback). Comportamiento idéntico.
  - **FIX ruleta (roulette.js)**: tras ganar llamaba a `VIP.auth.refreshBalance`, que tampoco
    existió nunca → el saldo del header NO se refrescaba al ganar. Ahora llama a
    `VIP.ui.syncBalance()` (el mismo patrón que usan installbonus y withdraw).
  - **`window.setPasswordChangePending` fantasma**: eliminados los 2 llamados guardados
    (ui.js y auth.js) — la línea anterior ya seteaba `VIP.state.passwordChangePending` directo.
  - **NO borrado a propósito**: `_communityRecommendCard` (roulette.js) — es una feature pedida
    por el owner que nunca se conectó (lee `VIP.state.communityLink*` que nadie setea); quedó
    documentada en ARCHITECTURE §9 como mejora pendiente (reconectarla desde `loadCommunity()`),
    igual que `checkUsernameAvailability` en la PWA.
- **Validado:** `node --check` OK (server.js, admin.js, roulette.js, ui.js, auth.js). Grep: 0
  referencias vivas a lo eliminado (solo comentarios-lápida). Back necesita redeploy (endpoints
  eliminados); panel y PWA se actualizan al recargar (SW stale-while-revalidate para /js/).
  PROBAR tras deploy: panel Cuentas sospechosas → botón "Ver chat" (debe llevar a Usuarios con
  toast), y en la PWA ganar la ruleta debería refrescar el saldo del header.

## Sesión 2026-07-08

### 94. Fan-out del webhook hgcash → autoreembolsos.com (proyecto hermano, misma cuenta hgcash)
- **Pedido del owner:** hgcash permite UNA sola URL de webhook por cuenta; vipcargas la recibe.
  Reenviar cada webhook VÁLIDO a autoreembolsos.com (comparte la cuenta hgcash; cada proyecto
  matchea sus propios comprobantes → no hay doble carga). SIN tocar el procesamiento actual ni
  la URL configurada en hgcash.
- **Implementación (`_fanoutHgcashWebhook` en server.js, junto al webhook):**
  - Se dispara DESPUÉS de validar la firma (solo webhooks auténticos) y ANTES de los filtros
    locales → el destino recibe TODO (movimientos entrantes Y estados de pago TRANSACTION_REQUEST,
    que también necesita para sus propios cash-outs).
  - Reenvía el **body CRUDO** (`req.rawBody`, bytes exactos) + la firma original
    `X-HG-Webhook-Signature` → autoreembolsos valida el mismo HMAC con el secret compartido
    (⚠️ debe tener el MISMO `HGCASH_WEBHOOK_SECRET` configurado). Header `X-Forwarded-By: vipcargas`.
  - **Fire-and-forget** (sin await): jamás demora la respuesta 200 a hgcash ni afecta el
    procesamiento local. Timeout 8s + 1 reintento a los 15s; después desiste con log
    `[hgcash-fanout]`. `maxRedirects:0` a propósito (un redirect www↔apex rompería el POST y
    debe quedar visible en logs, no silenciado).
  - **URL configurable** por env/SSM `HGCASH_FANOUT_URL` (lectura lazy por el bootstrap SSM);
    default `https://www.autoreembolsos.com/api/hgcash/webhook` (confirmado por el owner).
    **Kill switch sin deploy:** setear `HGCASH_FANOUT_URL=off`.
- **OJO (lado autoreembolsos, no nuestro):** si autoreembolsos.com está detrás de Cloudflare,
  puede bloquear el POST server-to-server — mismo problema que tuvo vipcargas con su propio
  webhook (#66): necesitaría regla WAF "Skip" para su ruta /api/hgcash/webhook. Si en los logs
  aparece `[hgcash-fanout] ... 403` es eso.
- **Validado:** `node --check` OK (server.js). Back necesita redeploy. PROBAR: tras una carga real,
  buscar `[hgcash-fanout]` en los logs (ausencia de warns = entregas OK) y verificar que el
  movimiento apareció en autoreembolsos.

### 93. PERFORMANCE — Listados de usuarios: proyección campo por campo + 3 endpoints muertos eliminados
- **Hallazgo clave (mejor de lo esperado):** la sección Usuarios del panel YA estaba paginada
  (`GET /api/admin/users?page=…`, 20 por página, búsqueda server-side) — no hacía falta el
  refactor grande de paginación. Lo que quedaba: docs completos viajando al pedo y 3 endpoints
  muertos que dumpeaban la base entera.
- **Proyección verificada CAMPO POR CAMPO contra el panel:**
  - `GET /api/admin/users` (paginado, el que usa la sección Usuarios): `select('-password')`
    arrastraba fcmTokens/tagHistory/withdrawalAccount/acquisitionUtm/adminNotes de cada fila →
    ahora `USERS_LIST_FIELDS` (17 campos, enumerados leyendo `renderUsers` + `notifUsageCell` +
    los onclick de la tabla en admin.js). El detalle completo lo sigue trayendo
    `GET /api/users/:userId` (viewUser/loadUserInfo) — intacto. ⚠️ Columna nueva en la tabla del
    panel ⇒ sumar el campo al select.
  - `POST /api/admin/database/users` (sección Base de Datos): trae TODA la base (sin paginar) pero
    ahora solo las 8 columnas que `renderDatabaseUsers` muestra (username email phone role balance
    isActive lastLogin createdAt) — el payload baja ~20-50×.
- **ELIMINADOS 3 endpoints muertos** (0 callers, verificado en admin.js + ambos index.html con JS
  inline + public/js + scripts): `GET /api/users` (dump completo de la base con doc entero),
  `GET /api/admin/database` (ídem) y `POST /api/admin/database/export/csv` (botón borrado en #79).
  El export vivo (`GET /api/admin/users/export/csv`, ya proyectado) y los POST de database
  (verify/users) quedan. Rollback: `git revert`.
- **Validado:** `node --check` OK (server.js). Solo queda 1 `User.find()` sin filtro en el repo:
  el export CSV vivo (proyectado a 5 campos, es su función). PROBAR tras deploy: sección Usuarios
  (tabla completa con etiquetas, plan de notis, botones SMS/bloquear/clave), modal "Ver detalle",
  sección Base de Datos, export CSV de usuarios.

### 92. PERFORMANCE — Login/registro case-insensitive por índice (usernameLower) con red de seguridad
- **Problema:** TODAS las búsquedas de usuario case-insensitive usaban regex `^...$/i`, que NO puede
  usar el índice de `username` → COLLSCAN de la colección entera en cada login, cada chequeo de
  "usuario disponible" y cada verificación de unicidad al crear cuentas (10 lugares). Crece linealmente
  con la base; pega peor justo en ráfagas de registro por pauta.
- **Diseño (a prueba de dejar gente afuera):**
  - Nuevo campo **`usernameLower`** en User (copia en minúsculas, indexada). Lo mantiene un hook
    `pre('save')` (cubre TODAS las altas; verificado por grep que no hay renames de username por
    updateOne/findOneAndUpdate).
  - **Backfill en CADA arranque** (no one-shot): `updateMany({usernameLower:null},
    [{$set:{usernameLower:{$toLower:'$username'}}}])` — idempotente, barato cuando no hay nada que
    rellenar, y repara usuarios creados por instancias con código viejo durante un rolling deploy.
    Solo si terminó OK se habilita el modo rápido puro (`_usernameLowerReady`).
  - Helper único **`findUserByUsernameCI(username, {select,lean,critical})`**: busca por
    `usernameLower` (indexado); si no encuentra Y (`!_usernameLowerReady` O `critical`), cae al
    regex histórico (COLLSCAN) y si lo encuentra AUTO-REPARA el campo (fire-and-forget).
  - **El LOGIN usa `critical:true`** → fallback lento disponible SIEMPRE: es imposible que alguien
    quede afuera de su cuenta por este cambio (peor caso = comportamiento de hoy). El costo del
    fallback solo se paga con usernames inexistentes (tipeos), y el login está rate-limiteado.
- **Migrados los 10 call sites:** login (3316), check-username (2582), register (2913),
  register-quick (3150), verify-phone/registro con username (4184), admin create user (5103 y
  13242), influencer create (9820), asignar cuenta de campaña (10176), simulación ruleta (13804).
  Grep: 0 regex de username fuera del helper.
- **Validado:** `node --check` OK (server.js, User.js). Mongoose 8 (soporta pipeline updates).
  Back necesita redeploy (crea el índice + corre el backfill). PROBAR tras deploy: login con
  mayúsculas/minúsculas mezcladas, registro de usuario nuevo, "usuario ya existe" al intentar
  duplicado con otra capitalización.

### 91. PERFORMANCE — Batch B (subset seguro): endpoints muertos peligrosos + cache de campañas + render del panel
- **Contexto:** producción con gente activa (JUGAYGANA/backupviejo quedó como el repo vivo; Spingama
  NUNCA se deployó → cero problema de datos). Del Batch B se aplicó SOLO lo que no toca flujos de
  plata (nada de pagos, CBU, login ni depósitos). Cada cambio verificado a mano contra sus callers.
- **ELIMINADOS 3 endpoints muertos peligrosos** (server.js): `GET /api/admin/chats/:status`,
  `GET /api/admin/all-chats` y `GET /api/admin/chats/category/:category`. Verificado por grep:
  0 callers en panel/cliente/scripts (el panel usa `/api/admin/conversations`, aggregation con
  limit 100). Eran bombas de memoria: all-chats cargaba TODA la colección de mensajes + usuarios a
  RAM por request (con un token de admin bastaba para tumbar la instancia). Los POST de
  close/reopen/assign/category quedan intactos. Rollback: `git revert`.
- **Cache 30s de campañas activas para el vanity por slug** (`_getActiveCampaignsCached`): el
  branch de slug de `GET /:code` corre en CADA page-view SPA de un segmento (/register, /chat…) y
  traía TODAS las campañas activas de la DB por request. El matching por CODE exacto NO usa el
  cache (sigue directo a la DB, indexado) → una campaña nueva funciona por code al instante y por
  slug a los ≤30s.
- **Panel — render de la lista de chats:** (a) **delegación de eventos**: un solo listener en el
  contenedor (antes se re-adjuntaba un listener POR ITEM en cada render); (b) **coalescing por
  frame** (`requestAnimationFrame`): antes cada evento de socket (chat_updated/new_message/
  messages_read) disparaba un rebuild COMPLETO de la lista — en horas pico eran ~100 rebuilds/min.
  Ahora N eventos en el mismo frame = 1 render. El estado se actualiza igual al instante; con
  pestaña oculta el navegador pausa rAF y pinta al volver. Verificado: ningún caller lee el DOM
  inmediatamente después de renderConversations(); los otros forEach de `.conversation-item`
  (selectConversation/cerrar chat) solo togglean clases.
- **NO tocado a propósito (riesgo/plata):** `_pollPayingPayouts` sigue secuencial (toca PAGOS;
  con hgcash flaky, paralelizar es riesgo sin urgencia); cache de `getConfig` (multi-instancia:
  un cambio de CBU tardaría el TTL en verse en otras instancias — plata); login por regex
  (COLLSCAN pero tocarlo arriesga logins); paginación de /api/users (toca contrato con el front);
  mongoSanitize/xss por ruta; defer de scripts del panel (colisión de nombres); drop de índices
  redundantes (requiere explain() en Atlas).
- **Validado:** `node --check` OK (server.js, admin.js). Back necesita redeploy; panel, recargar.
  PROBAR tras deploy: links de pauta (por code y por slug), y en el panel: click en conversaciones,
  buscador, badge de no leídos, cambio de pestañas.

### 90. PERFORMANCE — Batch A: optimización general de riesgo bajo (auditoría con 3 agentes)
- **Pedido del owner:** optimización general de rendimiento/velocidad SIN romper nada. Se auditó
  todo (queries Mongo, runtime Node/Express, frontend PWA+panel) con 3 agentes de solo-lectura y
  se verificó cada hallazgo a mano. Se aplicó el batch de riesgo cero/bajo; lo de riesgo medio
  queda anotado abajo (Batch B).
- **Backend (server.js):**
  - **Cache en memoria de assets con handler propio** (`readFileCached` + `_indexHtmlBase` +
    `_adminHtmlRendered`): antes CADA page-view hacía `fs.readFileSync` de index.html (242KB, + 3
    regex-replace sobre todo el string) y cada apertura del panel leía admin.js (~600KB) — I/O
    síncrona que bloqueaba el event loop. Ahora se lee 1 vez por proceso (los archivos solo cambian
    con redeploy); del index se precomputa pixel/base-url y por request solo se reemplaza el
    campaignCode. No cachea errores (null) → reintenta.
  - **authMiddleware con `.select()`** (`AUTH_USER_FIELDS`): corría en cada request autenticado
    hidratando el doc User COMPLETO (fcmTokens/tagHistory/etc.) para leer 8 campos. Ahora trae solo
    esos. El self-heal de admins pasó de `user.save()` a `updateOne` puntual.
    ⚠️ Si un chequeo futuro necesita otro campo del user: agregarlo al select.
  - **`_maybeSendPushFallback` con select+lean** (por mensaje de chat con fallback push; verificado
    que `sendPushIfOffline` solo usa `_id/id/username/fcmToken/fcmTokens` y limpia por updateOne).
  - **FIX fuga `connectedAdmins`:** authenticate mete admin/depositor/withdrawer/comunidad al Map,
    pero disconnect solo limpiaba `role==='admin'` → sockets muertos de los otros roles quedaban
    para siempre (fuga + emits a sockets desconectados en broadcastStats) y encima se notificaba
    `user_disconnected` como si fueran clientes. Ahora disconnect usa la misma lista de roles.
  - **CSP precomputada** (`CSP_HEADER_VALUE`): antes se armaba el array + join en CADA request.
- **Índices nuevos en User** (src/models/User.js): `{'fcmTokens.token':1}` (multikey — reclamo del
  bono instalación, fraud-check multicuenta y logout hacían COLLSCAN) y `{role:1, lastLogin:1}`
  (audiencias de recuperación/inactividad + cron de reglas cada 5 min). Mongoose los crea al
  deployar (autoIndex).
- **Logs por-request apagados tras flag** (`_dlog`, prender con `FCM_DEBUG_LOGS=1`):
  `notificationRoutes.js` tenía ~5 `console.log` por CADA registro de token FCM (cada carga de la
  PWA) y 2-3 por CADA request del panel (requireAdmin). Los `console.error` quedan.
- **PWA cliente:**
  - **Poll de mensajes = solo respaldo** (`socket.js`): antes cada usuario online pegaba
    `GET /api/messages` cada 30s AUNQUE el socket entregara todo en tiempo real (~120 req/h por
    usuario). Ahora el tick se saltea si el socket está conectado+autenticado (flag
    `VIP.state.socketAuthed`); si el socket cae, el poll de 30s sigue igual. El catch-up al
    reconectar ya existía (`loadMessages(true)` en authenticated/reconnect).
  - **Service worker v50 — stale-while-revalidate para `/js/` y `/css/`**: antes cache-first PURO
    sin revalidación → un deploy no llegaba a usuarios recurrentes hasta bumpear CACHE_VERSION a
    mano (causa raíz de los bugs "fantasma" #88/#89). Ahora responde del caché (rápido) y revalida
    en background → el deploy llega en la SIGUIENTE carga. **Ya no hace falta bumpear versión por
    cambios en js/css** (sí para cambios de estrategia del SW o purga forzada). Logs por-fetch del
    SW tras flag `SW_DEBUG` (const en el archivo).
- **Panel admin:** reconciliación de conversaciones 60s → 180s + skip con pestaña oculta (fetch
  grande + re-render completo; el socket cubre el tiempo real, esto es solo red de seguridad).
- **NO tocado — Batch B pendiente (riesgo medio, consultar):** `/api/admin/all-chats` y chats por
  status/categoría traen TODOS los mensajes a memoria (reescribir con aggregation como
  `/api/conversations`); paginación de `GET /api/users` (trae toda la colección; toca el front);
  cache TTL en `getConfig` (⚠️ multi-instancia: un cambio de CBU tardaría el TTL en verse en las
  otras instancias — decidir con el owner); login por regex case-insensitive no usa el índice de
  username (COLLSCAN por login; requiere collation o usernameLower); ruta vanity `/:code` hace
  `Campaign.find` de todas las campañas activas por page-view SPA (cachear con TTL corto);
  `_pollPayingPayouts` hace hasta 25 llamadas hgcash SECUENCIALES por tick (paralelizar);
  acotar mongoSanitize/xss a `/api/` (coordinar con seguridad); `defer` en scripts del head del
  panel (colisión de nombres a resolver); event delegation + coalescing en `renderConversations`
  (re-render total + N listeners por evento de socket); índices single-field redundantes en
  Message/User/Transaction (requiere `explain()` + drop en Atlas).
- **Verificado como YA-BIEN por la auditoría (no tocar):** compression() activo, timeouts en TODAS
  las llamadas externas (axios), FCM en lotes de 500 con logging por-lote, broadcastStats cacheado
  60s, Socket.IO sin broadcasts globales (todo a rooms), rate-limit Maps con cleanup, admin-sw.js
  ya network-first para admin.js/css, roulette.js con guarda de visibilidad (patrón modelo).
- **Validado:** `node --check` OK (server.js, User.js, notificationRoutes.js, socket.js,
  firebase-messaging-sw.js, admin.js). Back necesita redeploy (activa caches + crea índices);
  cliente recibe el SW v50 en la próxima recarga.

### 89. FIX bonos-fantasma 50%/100%: eliminados TODOS los caminos que seguían dando/prometiendo 50-100%
- **Síntoma (owner):** pidió eliminar los bonos automáticos del 50%/100% (bajados a 15/20/30%), pero
  a usuarios les SEGUÍAN apareciendo ofertas de 50/100% (y al aparecerles hay que respetarlas).
  Mismo fix que en el repo nuevo (VIPCARGASANTINO #99), pero auditado y aplicado ACÁ desde cero
  (pedido explícito del owner: no asumir que los dos repos están iguales).
- **Causa raíz (barrido completo de ESTE repo con 3 agentes):** los kill switches de #71
  (BONUS_STRATEGY_DISABLED / INACTIVIDAD_DISABLED / CHARGE_BONUSES_DISABLED) apagan la CREACIÓN en
  esos 3 motores, pero quedaron 5 fugas:
  1. **`_getActivePromoBonus` devolvía el `percent` CRUDO de Mongo sin tope** → cualquier PromoBonus
     viejo activo con 50/100 (vigencia hasta 720h) se seguía mostrando al usuario (banner
     `promobonus.js`) y al agente (banner del chat), que lo aplicaba a mano en la carga.
  2. **Plantillas push `bono_50`/`bono_100`** hardcodeadas en `notificationRoutes.js` + worker
     `_runDueSchedules` cada 60s → un `ScheduledNotif` daily/weekly viejo re-mandaba "¡Bono del
     100%!" para siempre.
  3. **Motor de encuesta**: `ENCUESTA_PLAN_DEFAULTS.bonoPercents [50,100]`, validación hasta 500%,
     `insertMany` sin cap. Hoy semi-apagado por `bDays=[]` (encuestaService), pero latente: revertir
     UNA línea revivía el 50/100. El panel además pre-rellenaba `50,100` si la config venía vacía →
     guardar sin tocar el campo RE-SEMBRABA los 50/100.
  4. **Copy hardcodeado en la PWA** (`index.html`): "Bonos del 50% y 100% en tus cargas" (infoModal
     1386 + adServiceModal 1440) y "Día 15: 100% en próxima carga" (menú estático del fueguito 1333
     — hito que YA NI EXISTE, los defaults son 10/20/30 cash).
  5. **Panel**: opciones "Bono 50%/100%" en programadas + input % de estrategia hasta 1000.
- **Fix aplicado (misma decisión owner que el repo nuevo: tope 30% solo en lo AUTOMÁTICO; los
  botones manuales +50/+100 del modal de depósito QUEDAN — herramienta del agente):**
  - `_getActivePromoBonus` (server.js): **cap de lectura `percent>30 → 30`** — cubre
    `/api/promo-bonus/mine` y `/api/admin/promo-bonus`. Basura vieja en DB nunca más se ve >30%.
  - **Migración one-shot `migration_kill_bonus_50_100_done`** (server.js, tras las existentes):
    vence PromoBonus activos `percent>30` + desactiva ScheduledNotif tipo bono_50/bono_100. El flag
    solo se setea si TODO salió bien (si falla, reintenta al próximo arranque).
  - **Plantillas**: bono_50/bono_100 ELIMINADAS de `NOTIF_TEMPLATE_DEFAULTS`, `NOTIF_TYPE_CATEGORY`
    y de los enums de `NotifTemplate`/`ScheduledNotif`. **Guard en `_runStrategyLaunch`** (tipo
    desconocido → error, NUNCA envía; sin esto un tipo sin categoría caía en la rama "sin tope" del
    reembolso y se mandaba a todo el plan) + `_runDueSchedules` auto-desactiva schedules de tipos
    eliminados (doble cinturón además de la migración).
  - **Encuesta**: defaults `[50,100]→[15,30]` (server.js + encuestaService), validación
    `_encNum(p,15,1,30)` (antes 1..500), cap `Math.min(30,…)` en el slot y en el `insertMany`.
  - **Panel**: sin opciones bono 50/100 en programadas; `TYPE_LABELS` los conserva como
    "(ELIMINADO)" para schedules viejos; pre-relleno encuesta `50,100→15,30`; input % estrategia
    max 1000→30 (el modelo ya capeaba a 30); comentario stale "50%->100%" corregido.
  - **PWA**: copy → "Bonos de hasta el 30%…" (index.html 1386/1440), línea "Día 15: 100%" BORRADA
    (hito inexistente), `CACHE_VERSION` v48→v49 (purga cachés viejos, patrón #88).
- **NO tocado (a propósito):** botones +50%/+100% del modal de depósito (manual, decisión owner);
  `/sys_recover_100` ("recuperá el 100% de lo que perdiste") — es texto de RECUPERACIÓN/Comunidad
  editable por COMANDOS, no bono de carga (si molesta, se edita desde el panel); ruleta (premios
  cash fijos, sin %); fueguito (ya en 30%, defaults 10/20/30 cash); `autoEditBonusPercent`
  (config manual del admin, max 1000 — lo setea el admin a mano).
- **Validado:** `node --check` OK (server.js, encuestaService, notificationRoutes, NotifTemplate,
  ScheduledNotif, admin.js, firebase-messaging-sw.js). Grep: 0 referencias vivas a bono_50/100
  fuera de comentarios/migración/label legacy; 0 "[50, 100]" ni "50% y 100%". Las rutas de
  plantillas/lanzamiento rechazan los tipos eliminados (validan contra NOTIF_TEMPLATE_TYPES).
  **Back necesita redeploy** para que corra la migración y aplique el cap de lectura.

## Sesión 2026-07-02

### 88. FIX "bienvenida-fantasma": mensaje de bienvenida viejo apareciendo como enviado por el cliente
- **Síntoma (owner):** tras cambiar los % de reembolso y editar `/sys_welcome`, la bienvenida a veces sale bien (por "Sistema", con % nuevos) pero en OTROS casos aparece como enviada por el PROPIO CLIENTE y con el texto/porcentajes VIEJOS.
- **Causa raíz:** el server actual crea la bienvenida como Sistema (`/api/messages/welcome`, con `renderSystemCommand('/sys_welcome')`). Pero **versiones VIEJAS cacheadas de la PWA** (service worker) todavía corren el código anterior, que mandaba la bienvenida vía `/api/messages/send` con el token del cliente → se registraba con `senderRole:'user'` y con el TEXTO HARDCODEADO viejo (20/10/5). El código actual del cliente (`ui.js` → `/api/messages/welcome`) está limpio; el problema son los dispositivos con caché vieja.
- **Fix (2 capas):**
  - **Servidor (inmediato, cubre a TODOS incluidos los cacheados):** guard `_isStaleClientWelcome(content)` en `/api/messages/send` (HTTP) y `send_message` (socket): si un usuario (`role==='user'`) manda un mensaje que ES la bienvenida (matchea "Bienvenido a la Sala de Juegos" + "Beneficios exclusivos"/"Reembolso DIARIO/SEMANAL/MENSUAL"), se descarta silenciosamente (no se guarda ni emite; HTTP devuelve `{success:true, ignored:true}`). Marcadores muy específicos → no toca mensajes reales.
  - **Service worker:** `CACHE_VERSION` v47 → v48 para que los clientes viejos actualicen a `ui.js` limpio (que ya usa `/api/messages/welcome`).
- **NO tocado (latente, no era la causa):** los textos de bienvenida HARDCODEADOS con % viejos en `server.js:4930` (fallback de `/api/messages/welcome`) y en el seed `/sys_welcome` (`$setOnInsert`) — son dormidos porque `/sys_welcome` está editado; solo reaparecerían si se borra el comando. Se puede limpiar si se quiere.
- **Validado:** `node --check` OK (server.js). `socket.role` confirmado seteado (L7389). Sin migraciones. Back redeploy; el efecto del SW se ve cuando los clientes recargan la PWA.

## Sesión 2026-06-30

### 87. Auto-carga hgcash/Urbana: NO cargar transferencias menores al mínimo ($2000)
- **Pedido del owner:** el casino tiene mínimo de carga $2000, pero la auto-carga acreditaba transferencias menores. Quiere que si el monto es < $2000 NO se cargue automático; que el comprobante igual se verifique y, si está correcto, se avise que está OK pero NO se cargó por estar bajo el mínimo, para que el agente le pida la diferencia al cliente.
- **Fix:** en `hgcashAutoCarga` (server.js), después del modo sombra y ANTES de cargar, si `movement.amount < minChargeARS` → NO carga: deja el movimiento y el comprobante en `needs_review` (estados ya existentes, sin enums nuevos) y emite aviso admin-only: "✅ Comprobante CORRECTO (…) — PERO el monto es menor al mínimo ($2.000). NO se cargó automático. 👉 Pedile al cliente que envíe la diferencia y cargá la suma a mano". El movimiento en `needs_review` lo consume la carga manual posterior (`hgcashConsumeOnManualDeposit` ya maneja `needs_review`) → no se pierde plata ni queda colgado.
- **Mínimo configurable:** nuevo `minChargeARS: 2000` en `HGCASH_DEFAULTS` (lo lee `getHgcashConfig`, default 2000 aunque no esté en la config guardada). Editable por DB si algún día cambia el mínimo; no se expuso campo en el panel (se puede agregar si lo piden).
- **Alcance:** solo afecta la AUTO-CARGA (modo auto). En modo sombra/manual no cambia nada (el agente decide). La verificación del comprobante (OCR) sigue igual.
- **Validado:** `node --check` OK (server.js). Sin migraciones. Back necesita redeploy.

### 86. FIX comprobantes: falso "YA UTILIZADO" por leer el CUIT como N° de operación
- **Síntoma (reportado por el owner, varias veces):** comprobantes NUEVOS y verificados salían como "duplicado", y a veces decían "COMPROBANTE YA UTILIZADO POR: @VIPpocha7" atribuyéndolo a un usuario que NO lo había mandado. Captura: vipPaulo427 manda un comprobante de $4.000 y salta "ya utilizado por @VIPpocha7 op. N°30-71876498-6".
- **Causa raíz:** `30-71876498-6` es un **CUIT**, no un N° de operación. La IA (`comprobanteAiService`) lo leía y lo devolvía como `numero_operacion`. La defensa anti-falso-duplicado de `analyzeComprobanteFromMessage` (server.js) descartaba la huella solo si coincidía con el CBU (22 díg) o era de 18+ dígitos → **el CUIT de 11 dígitos se colaba** como `dedupeKey`. Como el CUIT del destino (o procesador) se REPITE en todas las transferencias, cada comprobante nuevo chocaba con el primero que tuviera ese CUIT → falso "ya utilizado", atribuido al primero que lo mandó.
- **Fix (2 capas):**
  - **Servidor (determinístico):** la defensa ahora también descarta el `opKey` si parece CUIT/CUIL — 11 dígitos con prefijo válido (20/23/24/27/30/33/34), con o sin guiones (`/^(20|23|24|27|30|33|34)-?\d{8}-?\d$/`). Al descartarlo, cae al combo `monto|titularOrigen|cbuOrigen|fecha` (que SÍ distingue transferencias de distintas personas) o a `no_key` (verificá a mano) — nunca a un falso duplicado. Probado: agarra CUITs, no toca N° de operación normales (9-10 díg, alfanuméricos).
  - **Prompt IA (fuente):** se le aclara explícitamente que NO use el CUIT/CUIL (formato XX-XXXXXXXX-X) como número de operación, porque identifica a una persona y se repite entre transferencias.
- **Por qué es seguro:** el peor caso de descartar el CUIT es usar el combo de dedup (más débil pero correcto) o pedir verificación manual — JAMÁS marca un falso duplicado. No empeora ningún caso. Sin migración: los comprobantes viejos con CUIT como huella quedan en la DB pero los NUEVOS ya no generan esa huella, así que no vuelven a chocar.
- **Validado:** `node --check` OK (server.js, comprobanteAiService.js). Back necesita redeploy.

## Sesión 2026-06-26

### 85. Alerta de MULTICUENTA en el chat (en el momento, no a posteriori)
- **Pedido del owner:** la sección "Cuentas sospechosas" detecta multicuentas (por IP / dispositivo / teléfono) pero hay que entrar a revisarla a mano, y para cuando lo hacen el usuario ya se llevó el bono y retiró. Quería una ALERTA en el chat, al abrirlo, que avise y explique por qué, para detectar y bloquear en el momento.
- **Backend:** nuevo endpoint `GET /api/admin/users/:userId/fraud-check` (adminMiddleware): para el usuario dado, cuenta cuántas OTRAS cuentas (`role:'user'`, distinto id) comparten su **dispositivo** (token FCM, singular + array `fcmTokens.token`), su **teléfono** (`phoneKey` si existe, si no `phone`) y su **IP de registro** (`registrationIp`). Devuelve `{ suspicious, reasons:[{type,label,strong,count,accounts:[{id,username,isBlocked}]}] }` (hasta 8 nombres por motivo, +N más). `suspicious` = dispositivo/teléfono con 1+ (señal fuerte) **o** IP con 2+ otras cuentas (3+ en total; la IP sola es señal débil por wifi/datos compartidos — decisión owner). Queries con `.limit(50)`, anti-inyección (`String(req.params.userId)`).
- **Panel (`adminprivado2026`):** al abrir un chat, `loadUserInfo` dispara `renderFraudBanner(userId)` (fire-and-forget, con guarda de race por `activeConversationId`, try/catch — NUNCA frena ni rompe el chat). Si es sospechoso → banner ámbar/rojo en el header "⚠️ POSIBLE MULTICUENTA — tocá para ver por qué"; al tocarlo despliega el detalle (📱 dispositivo / ☎️ teléfono / 🌐 IP con qué cuentas, marcando 🚫 las ya bloqueadas) + botón "Bloquear este usuario" que **reusa el flujo existente** `openBlockModal` (modal con motivo). Banner nuevo `#chatFraudBanner` en el header; se oculta al cambiar de chat.
- **Impacto:** el agente ve la alerta JUSTO cuando atiende al cliente (carga/pago), incluido el withdrawer antes de pagar un retiro. Aplica a todos los roles de agente (adminMiddleware). Additivo: no cambia nada de lo existente.
- **Validado:** `node --check` OK (server.js, admin.js). Sin migraciones. Back necesita redeploy; panel, recargar. PROBAR en el panel: abrir el chat de un usuario que aparezca en "Cuentas sospechosas" y verificar que salga el banner. (Posible mejora futura: índice en `fcmTokens.token` si el fraud-check se nota lento con muchos usuarios; y badge en la lista de chats.)

### 84. Seguridad — Batch C: tope de longitud de texto en chat + saneo de filename (anti-DoS/storage)
- **Tope de texto:** el envío de mensajes (HTTP `/api/messages/send` y socket `send_message`) no limitaba la longitud del texto → se podía guardar un blob de varios MB como `type:'text'` (el límite de 5MB solo aplicaba a imagen/video). Ahora rechaza `type:'text'` con `content.length > 8000` (un mensaje de chat real es muy corto; 8000 es holgado). Cero impacto en mensajes legítimos.
- **Saneo de `filename`:** en `/api/upload/presigned-url` el `filename` se concatenaba crudo a la key de S3. Ahora se sanea (`[^\w.\-]→_`, máx 120 chars) antes de armar la key. BAJO, higiene.
- **Validado:** `node --check` OK (server.js). Sin migraciones.
- **NOTA sobre el "10/10":** con esto se cierra prácticamente toda la deuda de seguridad a NIVEL CÓDIGO de bajo riesgo. Los saltos restantes hacia 8-9 son: 2FA para el admin general (mayor valor), acortar la vida de los tokens de usuario (30-90d → afecta UX), sacar `'unsafe-inline'` de la CSP (refactor grande), y endurecer la INFRA (SSM/Atlas/Firebase rules/Cloudflare WAF/monitoreo) — esto último ya NO es código. El "10/10" no es un estado real alcanzable.

### 83. Seguridad — Batch B: endurecimientos de riesgo cero (defensa en profundidad)
- **Pedido:** seguir con la deuda de seguridad sin romper nada. Se hicieron los hallazgos BAJOS de la auditoría que son arreglos chicos y 100% seguros (no cambian comportamiento para flujos legítimos):
  - **JWT con algoritmo fijado:** `verifyAccessToken`/`verifyRefreshToken` en `src/middlewares/auth.js` (usados por las rutas de referidos, que mueven plata) ahora pasan `{ algorithms: ['HS256'] }` — consistente con los `jwt.verify` de server.js, evita confusión de algoritmos. Los tokens ya eran HS256 → sin impacto en sesiones válidas.
  - **`tokenVersion` normalizado:** 2 guards que usaban `user.tokenVersion && ...` (frágil con tokenVersion 0) pasados a `(decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)` — en `/api/admin/me` (L3640) y en la auth del socket (L7326), igual que el authMiddleware principal. Benigno hoy, pero saca la trampa.
  - **`X-XSS-Protection: 0`** (antes `1; mode=block`): recomendación moderna (el header viejo introdujo vulnerabilidades en navegadores antiguos; la CSP es la defensa real).
  - **`User.statics.findByUsername`** (código muerto): regex sin escapar → ahora escapa metacaracteres (anti-ReDoS / inyección de regex). Saca la trampa por si alguien lo usa a futuro.
- **NO hecho (las 3 "grandes" de la deuda, RIESGOSAS o de producto):**
  - **`'unsafe-inline'` en la CSP de scripts:** sacarlo requiere nonces/hashes + refactorizar TODOS los `onclick` inline del `index.html` (243 KB) a `addEventListener` → refactor enorme y riesgoso. Diferido.
  - **`xss-clean` (deprecado):** sacarlo reduciría defensa en profundidad sin ganar (la protección real es el escape en el output, que el front ya hace). No es vuln activa; es deuda para una eventual migración a Express 5. Se deja.
  - **Mínimo de contraseña (6):** subirlo es decisión de producto (fricción/soporte) más que seguridad pura; el brute-force ya está mitigado por rate-limit. A definir con el owner.
- **Validado:** `node --check` OK (server.js, auth.js, User.js). Sin migraciones. Back necesita redeploy.

### 82. Seguridad — rate-limit de login/sensibles (express-rate-limit) a Redis, con fallback a memoria
- **Continuación de #81:** ahora los limiters de `express-rate-limit` que protegen brute-force: `authLimiter` (10/min: login, register, check-username, change-password, login-otp…) y `sensitiveLimiter` (10/15min: reset password, verify-phone, OTP). También vivían en memoria por instancia → ~N× en multi-instancia.
- **Fix:** custom Store `RedisBackedRateStore` (server.js, sección rate limiting) que implementa la interfaz de express-rate-limit v7 (`init`/`increment`/`decrement`/`resetKey`) con backend Redis (`INCR`+`EXPIRE`, contador compartido entre instancias). Reusa `getRedisClient()` (node-redis v4) — sin dependencias nuevas. Se aplica vía `store: makeRateStore('auth'|'sensitive')`.
- **Diseño a prueba de roturas (clave, porque esto envuelve el LOGIN):**
  - El store DELEGA al `MemoryStore` de la propia librería como fallback. Ante NO-Redis o CUALQUIER error de Redis (`try/catch`), usa el MemoryStore → **comportamiento idéntico al de hoy** (memoria por instancia). Nunca crashea ni bloquea login por un problema de infra.
  - `makeRateStore` devuelve `undefined` si la lib no expusiera `MemoryStore` → el limiter usa su store por defecto (= comportamiento actual). Imposible romper el arranque.
  - `authLimiter` NO usa `skipSuccessfulRequests` (es contador simple) → no hay semántica especial que preservar.
- **Decisión de alcance (mínimo radio de impacto):** **`generalLimiter` (envuelve TODO `/api/`) NO se tocó** — no es un gate de brute-force (es DoS general, 300/min) y es el más riesgoso de tocar. Queda en memoria.
- **Limitación honesta:** en este entorno no se puede correr el server (sin node_modules) → `node --check` valida sintaxis pero NO el runtime. El diseño con fallback al MemoryStore de la lib hace que el peor caso sea = comportamiento actual, pero conviene mirar los logs tras el primer deploy (buscar `Redis rate-limit error` o 429 inesperados en login).
- **Validado:** `node --check` OK (server.js). Sin migraciones. Back necesita redeploy. Beneficio multi-instancia activo cuando `REDIS_URL`/`REDIS_HOST` esté seteado.

### 81. Seguridad — rate-limit de SMS/registro a Redis (anti-spam multi-instancia) con fallback a memoria
- **Problema (deuda de #80):** los limiters por IP de SMS/registro (`smsIpLimiter` 5/15min, `bulkSmsIpLimiter` 1/h, `registerIpLimiter` 3/h) vivían en un `Map` EN MEMORIA por instancia. En AWS EB multi-instancia, cada instancia contaba por su lado → el límite efectivo era ~N× → riesgo de **spam de SMS (cuesta plata real, AWS SNS)** y creación masiva de cuentas para abusar del bono.
- **Fix:** `createIpSmsLimiter` ahora usa un **contador compartido en Redis** (`INCR` + `EXPIRE`, ventana fija) cuando Redis está disponible → el límite se respeta entre TODAS las instancias. Reusa el mismo cliente node-redis v4 + `getRedisClient()` que ya usa `acquireRefundLock` (patrón probado).
- **Sin romper nada (clave):** si NO hay Redis (instancia única / Redis no configurado) o si Redis **falla en medio**, cae automáticamente a la lógica EN MEMORIA original (ventana deslizante) vía `try/catch` → comportamiento idéntico al de antes, nunca crashea ni bloquea a un usuario legítimo por un problema de infra. **Los 3 límites quedan idénticos** (5/15min, 1/h, 3/h), así que para el usuario legítimo no cambia nada.
- **Detalle:** clave Redis `rl:<prefijo>:<ip>` (prefijos `sms`/`bulksms`/`register`); `getRedisClient()` solo devuelve el cliente si está `isReady`; el `Map` de memoria se mantiene como fallback (y su cleanup interval sigue válido).
- **NO migrado (queda pendiente):** los limiters de `express-rate-limit` (`authLimiter` login, `generalLimiter`, `sensitiveLimiter`) siguen en memoria. Migrarlos necesita la dep `rate-limit-redis` + resolver el orden de arranque (Redis conecta en el bootstrap, después de crear los limiters) y `authLimiter` tiene `skipSuccessfulRequests` (semántica distinta) → se deja para una tanda dedicada con cuidado.
- **Validado:** `node --check` OK (server.js). Sin migraciones. Back necesita redeploy. (Si no hay Redis configurado en EB, el SMS sigue protegido como hoy por instancia; el beneficio multi-instancia aparece cuando `REDIS_URL`/`REDIS_HOST` esté seteado, que es lo que ya usa el adapter de Socket.IO.)

### 80. Seguridad — Batch A: cierre de escaladas de privilegio + huecos de plata (sin romper flujos legítimos)
- **Pedido del owner:** mejorar la seguridad en general sin romper nada. Se auditó todo (auth, inyección, endpoints públicos/webhooks, config/secrets) con agentes de solo-lectura y se verificó cada hallazgo a mano antes de tocar.
- **Patrón raíz detectado:** `adminMiddleware` deja pasar 4 roles (admin/depositor/withdrawer/comunidad); varios endpoints sensibles se olvidaron de re-chequear `role==='admin'`.
- **Arreglos aplicados (todos verificados como SEGUROS: el front legítimo no usa los 3 primeros, o el cambio solo restringe a quien no debería):**
  - **`/api/movements/deposit` (CRÍTICO):** solo tenía `authMiddleware` → cualquier usuario se autocargaba fichas reales (`jugaygana.depositToUser`) sin pago. El front NO lo usa (ruta legacy). Se gateó con `depositorMiddleware` + validación estricta de monto.
  - **`PUT /api/admin/config/cbu` (CRÍTICO):** sin recheck → un cajero podía cambiar el CBU adonde va la plata de los depósitos. El panel usa `/api/admin/cbu` (otro endpoint), no este. Se agregó guard `role==='admin'`.
  - **`/api/admin/users/:id/reset-password` (CRÍTICO):** sin recheck → un cajero podía resetear la clave del admin general (takeover total). El panel usa `/api/admin/change-password`. Se agregó guard `role==='admin'`.
  - **Degradación de rol no cortaba la sesión (ALTO):** `PUT /api/users/:id` cambia `role` (ya solo admin) pero NO subía `tokenVersion` → admin degradado seguía con poderes hasta vencer el token (30–90d). Ahora hace `$inc tokenVersion` cuando cambia el rol.
  - **`pendingAccessCode` (MEDIO):** código de acceso de 6 díg. generado con `Math.random()` (predecible) → cambiado a `crypto.randomInt`.
  - **Validación de monto débil (MEDIO):** `amount` string/NaN evadía el guard en `movements/deposit`, `admin/deposit`, `admin/withdrawal` → ahora `Number.isFinite(Number(amount))`.
  - **Webhook hgcash fail-open (CRÍTICO condicional):** si faltaba `HGCASH_WEBHOOK_SECRET` procesaba SIN validar firma. Ahora **fail-closed en producción** (rechaza con 503 + `logger.error`). ⚠️ **ACCIÓN OWNER ANTES DE DEPLOYAR:** confirmar que `HGCASH_WEBHOOK_SECRET` esté cargado en SSM, si no los webhooks de pago dejarían de procesarse.
  - **Endurecimiento CSP:** agregado `object-src 'none'`.
- **Decisión owner (NO restringido):** comandos `/sys_*`, `login-without-password`, `verify-phone` y `canal-url` siguen accesibles a cajeros (los usan en su laburo) — riesgo aceptado a cambio de no cambiarles el flujo.
- **NO aplicado (riesgo de romper):** `hpp` (aplastaría arrays legítimos en el body JSON: influencers, premios fueguito, acceptStatuses, pasos, usernames). Deuda pendiente RIESGOSA: reemplazar `xss-clean` (deprecado), quitar `'unsafe-inline'` de la CSP (requiere nonces, index.html con mucho JS inline), rate-limiters a Redis (multi-instancia → SMS spam), password mínimo >6.
- **Validado:** `node --check` OK en server.js. Sin migraciones. Back necesita redeploy (CONFIRMAR el secret de hgcash en SSM primero).

### 79. Optimización VISUAL + limpieza de código muerto (PWA cliente + panel admin) — SIN cambios de comportamiento
- **Pedido del owner:** optimizar vipcargas, arreglar bugs visuales y limpiar código de más, **garantizando que no se rompa ni se pierda ninguna funcionalidad**. Alcance: ambas superficies; profundidad: solo seguro (bugs visuales + limpieza). Se auditó todo el front con agentes de solo-lectura y se verificó cada hallazgo a mano antes de tocar.
- **Bugs visuales arreglados (cliente):**
  - **Ruleta:** los 3 selectores `#rouletteWinnersList .winner-row, ...` en `index.html` estaban mal agrupados (la coma dejaba el modificador `:last-child`/`.is-me` pegado solo al modal) → en el home TODAS las filas salían con fondo dorado de "ganaste vos" y sin separadores. Corregido (cada selector lleva su propio modificador).
  - **Botón notificaciones:** los estados `.active`/`.blocked`/`.compact` apuntaban a `.header-right` (estructura vieja); el botón vive en `.tb-right`. Se reanclaron en el `<style>` inline del toolbar (`.header-toolbar .notification-btn.active/.blocked`) → ahora cambia de color (verde activo / gris bloqueado) en la PWA instalada.
  - **Botón "Instalar app":** heredaba un glow verde pulsante de `.app-install-btn` sobre el botón violeta del toolbar → incoherente. Se neutralizó (`animation/box-shadow/text-shadow: none`) scopeado al toolbar; `.app-install-btn.show` (visibilidad) intacto.
  - **Toasts:** `z-index` 10000 → 26000 (`base.css`) para que no queden detrás de los modales de ruleta (25500)/plataforma (20000).
- **Bugs visuales arreglados (admin):**
  - **12 íconos en blanco** (`icon-edit/trash/gift/star/image/info/list/mobile/undo/balance/exclamation/spinner`): se usaban en el markup pero no tenían `content` en `admin.css`. Agregados los emoji.
  - **Sección Comandos** sin estilo de tarjeta: el JS renderiza `.command-card/.command-info/.command-response` pero el CSS solo tenía `.command-item` (viejo). Renombrado a `.command-card` + agregados `.command-info`/`.command-response`.
- **Limpieza de código muerto (verificada: 0 referencias en HTML/JS/onclick/window.\*):**
  - `header.css`: **−384 líneas**. Bloques de features muertas tras el rediseño del header: drawer móvil completo, promo-banner, fueguito viejo (`.fire-btn`/`fire-pulse`), `platform-section`/`jugaygana-btn`/`plataforma-btn`, `info-btn`/`support-btn`/`header-left`/`header-center`/`user-action-btns`. Se PRESERVÓ todo lo vivo: `.header` (el header actual es `class="header header-toolbar"`), `.header-right`, `#notificationBtn`/`#appInstallBtn` (media queries de visibilidad), `.app-install-btn`, `.refund-btn`, `golden-shimmer` y el `@media (max-width:768px)`.
  - `admin.js`: 6 funciones nunca llamadas (`verifyDatabaseAccess`, `exportDatabaseCSV`, `handleCommandKeydown`, `prefetchFrequentConversations`, `renderMessagesUltraFast`, `smsValidarTelefono`) + `escapeHtml` definido DOS veces (se borró la copia muerta de L4452; gana la de L8182 por hoisting) + bloque CSS de la sección database vieja + `@keyframes spin`/`icon-download` duplicados en `admin.css`.
  - Cliente: 2 stubs vacíos (`handleFindUserByPhone`, `handleResetPasswordByPhone` + exports) y 4 funciones huérfanas (`toggleDrawer` con DOM ya inexistente, `openWinners`, `renderAdSection`, `showPlatformPasswordInfo`/`copyPlatformPassword`) + limpieza de sus listas de export. Se PRESERVARON `copyText` y `showInstallInstructions` (vivas).
  - **94 `console.log` de debug** eliminados (cliente + admin). Se conservaron TODOS los `console.error`/`console.warn` (manejo de errores). Detección previa confirmó 0 casos de `console.log` como cuerpo de `if` sin llaves y 0 multilínea → borrado seguro de sentencias puras.
- **NO tocado a propósito (riesgo/valor):**
  - `responsive.css`: ~29 reglas muertas (mismos elementos inexistentes) PERO dispersas dentro de 20 media queries y una agrupada con una clase viva (`.user-name`). Son no-op (ajustan en breakpoints elementos que no existen) → se dejaron para no arriesgar romper la estructura de los `@media` por limpiar bytes muertos.
  - **A1 — sidebar del admin inaccesible en celular** (no hay botón ☰ que agregue `.sidebar.open`): bug funcional real en móvil, pero el owner pidió dejarlo por ahora.
  - `checkUsernameAvailability` (cliente): el chequeo de "usuario disponible" en el registro existe pero nunca se dispara → es una MEJORA pendiente (reconectarlo), no código muerto; se dejó intacto.
  - `syncPayout` (admin): función del botón "Sincronizar pago colgado" (banner revertido en #66); se dejó por ser útil e inofensiva.
- **Validado:** `node --check` OK en los 10 JS tocados; llaves balanceadas en `base.css`/`header.css`/`admin.css`. Net **−835 líneas** (46 ins / 881 del). Back NO necesita redeploy de lógica; es front → recargar la PWA y el panel (subir `CACHE_VERSION` del SW si se quiere forzar). Sin migraciones.

## Sesión 2026-06-25

### 78. JUGAYGANA lento → "Error de conexión": timeout corto + retry + mensaje claro
- **Causa (logs):** `ShowUsers timeout of 20000ms` 117× → al chequear saldo, JUGAYGANA tardaba 20s y colgaba al
  cliente → "Error de conexión" con el server arriba.
- **Fix:**
  - `lookupUserOrError` (ShowUsers) ahora usa **timeout 12s por-llamada** (antes el global de 20s). Es una LECTURA,
    debe fallar rápido. NO toca el global de login/createUser (que siguen en 20s).
  - El **retiro** (`/api/withdrawal/request`) ahora chequea saldo con `getUserBalanceWithRetry` (2 intentos) en vez
    de `getUserBalance` simple → el reintento entra la mayoría de las veces (JUGAYGANA es flaky).
  - Mensaje claro al cliente si falla: "La plataforma está demorada, esperá unos segundos" (HTTP 503), en vez de
    colgar y mostrar "Error de conexión".
- **No tocado:** los endpoints de DISPLAY de saldo (6436/6455/6919) — ya se benefician del timeout 12s; agregar
  retry ahí duplicaría la espera sin necesidad.
- **Validado:** `node --check` OK (server.js, jugaygana.js).

### 77. 2do bug igual al del retiro: install-bonus/claim `amountFmt is not defined` (376×) + análisis logs
- **Re-análisis de logs a fondo (a pedido del owner):** los 500 "Error del servidor" tenían DOS causas de código
  (mismo patrón: copiar la respuesta de un handler a otro y dejar una variable de otro scope):
  - `withdrawal/request: result is not defined` → **341×** (ya arreglado en #75).
  - `install-bonus/claim: amountFmt is not defined` → **376×** (ARREGLADO acá: usaba `amountFmt`, variable del
    handler de retiro; el correcto es `INSTALL_BONUS_AMOUNT`). El bono ES idempotente (reserva atómica antes de
    acreditar) → los 376 NO dieron bono doble; el usuario recibía el bono pero veía "error" → confusión, no pérdida.
- **"Error de conexión" random SIN deploy (lo aclaró el owner):** NO son reinicios (45 deploys ≈ 48 arranques, casi
  todos deploy). Es **JUGAYGANA lento**: `ShowUsers timeout of 20000ms` **117×** (~10/día) + `unable to verify the
  first certificate` (intermitente). Cuando una acción chequea saldo y JUGAYGANA tarda, el pedido se cuelga y el
  cliente corta → "Error de conexión" con el server arriba. PENDIENTE: bajar timeout + mensaje claro (a definir).
- **Validado:** `node --check` OK (server.js).

### 76. "Error de conexión" intermitente → diagnóstico por logs + graceful shutdown
- **Diagnóstico (logs EB Jun 14–25):** el server reinició **~48 veces en 11 días**. SIN crashes de código (0
  uncaughtException, sin stack traces), SIN errores de SMS/SNS. nginx: solo 6× 502 (durante reinicios). El
  `eb-engine.log` muestra muchísima actividad de deploy. Un deploy falló (Jun 23 19:48, `web.service exit-code 1`).
- **Causa:** los reinicios eran casi todos **deploys** (semana muy pesada de cambios). Como NO había **graceful
  shutdown**, EB mataba el proceso de golpe → los pedidos EN CURSO se cortaban → cliente veía "Error de conexión".
  No es bug de código ni de SMS.
- **Fix (código):** se agregó **apagado ordenado** en server.js (SIGTERM/SIGINT → `io.close()` + `server.close()`
  drena pedidos en curso, salida forzada a los 25s). Reduce muchísimo los "Error de conexión" en cada deploy.
- **Pendiente (config, lo hace el owner en consola EB):** activar **deploys rolling** (una instancia a la vez) para
  cero downtime. Y evitar deploys innecesarios. (Opción futura: reintento suave en el front para send-otp.)
- **Validado:** `node --check` OK (server.js).

### 75. FIX CRÍTICO retiro: 500 "Error del servidor" tras crear el pedido → solicitudes duplicadas + teléfono PY/AR
- **Incidente (moi1/moi2):** al solicitar retiro salía "Error del servidor" PERO la solicitud entraba (se creaba el
  PendingPayout + se mandaba "Recibimos tu solicitud"). El cliente reintentaba y se duplicaban las solicitudes
  (visto: el mismo $37.000 4 veces).
- **Causa (regresión #68):** la respuesta de `/api/withdrawal/request` todavía referenciaba `result.data` (el viejo
  `withdrawFromUser` que se eliminó al pasar a descontar-al-confirmar). `result` quedó undefined → ReferenceError →
  500, PERO DESPUÉS de crear el PendingPayout y mandar el mensaje. `node --check` no lo agarra (es runtime).
- **Fix:** se sacó la referencia a `result.data` de la respuesta. Además, **dedup**: si ya hay un retiro
  `pending_review` del MISMO monto creado hace <10 min, no se crea otro (devuelve éxito idempotente).
- **FIX teléfono PY/AR (mejora del #74):** `normalizePhoneKey` ahora saca el código de país + el "0" inicial
  (trunk PY/AR) + el "9" de móvil AR → el mismo número con 0 de Paraguay o 9 de Argentina cae en la MISMA clave
  (antes "últimos 10" no normalizaba el 0 → se colaba). Se actualizó también el chequeo de `verify-phone/send-otp`
  (faltaba, seguía por string exacto). Migración one-shot V2 (`migration_backfill_phonekey_v2_done`) que recalcula
  phoneKey de TODOS los verificados con la lógica nueva. Probado: PY con/sin 0 y AR con/sin 9 → misma clave.
- **PENDIENTE (#2 del owner):** "Error de conexión" intermitente al verificar teléfono / otras opciones → es un
  TIMEOUT (no un 500), probable lentitud de SMS (AWS SNS) o carga del server. Necesita logs para diagnosticar.
- **Validado:** `node --check` OK (server.js, security.js). Back necesita redeploy (corre la migración V2).

## Sesión 2026-06-24

### 74. Anti-multicuenta: email único + teléfono único robusto (clave normalizada)
- **Problema:** se creaban muchas cuentas con el MISMO email o el MISMO teléfono. Causa: (1) NUNCA se chequeaba
  email duplicado (ni en `register` ni en `register-quick`); (2) el SMS dejó de ser obligatorio al registrarse
  (commit "registro sin SMS") → el teléfono se verifica recién al retirar; y (3) el chequeo de teléfono era por
  STRING EXACTO → el mismo número en otro formato (+54.., 011.., con/sin 9) se colaba.
- **Decisión owner:** el registro queda SIN teléfono (se verifica al retirar, como ahora), PERO un número ya
  verificado por otro usuario NO se puede volver a verificar (números únicos por usuario) + bloquear emails duplicados.
- **Fix:**
  - **`phoneKey`** (nuevo campo en User): clave normalizada del teléfono = solo dígitos, últimos 10 (helper
    `normalizePhoneKey` en `security.js`). El MISMO número en distinto formato → misma clave.
  - Los 4 puntos que verifican teléfono (`register`, `change-password`, `change-password/pending`,
    `verify-phone/confirm`) ahora chequean unicidad por `phoneKey` (no por string exacto) y setean `phoneKey` al verificar.
  - **Email único:** `register` y `register-quick` ahora rechazan si el email (case-insensitive) ya está en otra
    cuenta. Solo valida si el cliente cargó email (es opcional). NO rompe las cuentas existentes que ya compartan email.
  - **Migración one-shot** `migration_backfill_phonekey_done`: rellena `phoneKey` en los usuarios con teléfono ya
    verificado, para que el chequeo funcione contra los existentes.
- **No tocado:** los lookups de login-por-teléfono / reset siguen por `phone` exacto (no son unicidad, y cambiarlos
  arriesgaba romper el login).
- **Validado:** `node --check` OK (server.js, User.js, security.js). Back necesita redeploy (corre la migración).

### 73. Reembolsos: ahora sobre el NETWIN/GGR REAL (no sobre cargas − retiros)
- **Hallazgo:** los reembolsos (diario/semanal/mensual) se calculaban sobre `cargas − retiros` (flujo de caja),
  NO sobre la pérdida real de juego. Pagaban de más (contaban como "pérdida" plata que el cliente tenía en saldo).
  Había un comentario "consultar NETWIN (misma fuente que referidos)" pero NUNCA se conectó: el `jugayganaUserId`
  se usaba solo para validar que la cuenta esté vinculada, y el cálculo seguía siendo depósitos − retiros locales.
- **Fix:** se conectó `referralRevenueService.getUserNetwinForDateRange(username, jgId, fromDate, toDate, label)`
  (ya existía, construida para reembolsos: consulta `royalty-statistics` de JUGAYGANA por rango de fechas y devuelve
  `totalGgr` = apostado − ganado). Ahora `netLoss = max(0, totalGgr)` = **pérdida REAL del juego** en el período.
  - **Status** (`/api/refunds/status`): 3 llamadas netwin en paralelo (daily/weekly/monthly). Si una falla → ese
    netLoss = 0 (no preview de más).
  - **Claims** (`/api/refunds/claim/{daily|weekly|monthly}`): usan netwin; si JUGAYGANA no responde → NO reembolsa
    (mensaje "no pudimos calcular tu pérdida, probá más tarde"), no paga a ciegas.
- **% sin cambios** (20/10/5 editables). El reembolso = % × netwin real.
- **Pendiente conocido (no pedido):** los períodos semanal y mensual se pueden SOLAPAR (semana pasada dentro del
  mes pasado) → doble reembolso (10%+5%) en esa franja. Se mencionó al owner; no se tocó.
- **Nota de carga:** el status ahora hace 3 consultas a JUGAYGANA (antes eran aggregates locales). El front NO
  pollea el status en loop (solo al abrir / tras reclamar / al vencer el contador), así que la carga es ocasional.
- **Validado:** `node --check` OK (server.js). Back necesita redeploy.

### 72. Premios del Fueguito EDITABLES desde el panel (Config['fireMilestones'])
- **Pedido:** poder armar/cambiar los premios del fueguito (días + montos + requisitos) sin tocar código.
- **Backend:** `FIRE_MILESTONES` pasó a ser editable: `getFireMilestones()` lee `Config['fireMilestones']`
  (normaliza/clampea/ordena/dedup por día; todos type:'cash'); si no hay config usa `FIRE_MILESTONES_DEFAULT`
  (10/20/30 días = $10k/$50k/$200k). Los 3 endpoints (status, claim, claim-reward) ahora hacen
  `await getFireMilestones()`. `nextReward` calculado del próximo hito (no hardcodeado).
  - Endpoints admin (solo admin general): `GET/POST /api/admin/fire-milestones`.
- **Panel:** card "🔥 Premios del Fueguito" en COMANDOS (al lado de reembolsos): tabla editable con día, premio $,
  requisito de carga $, en N días, descripción; botones agregar/quitar fila + guardar. `loadFireMilestones`/
  `addFireMilestoneRow`/`saveFireMilestones` en admin.js.
- **Nota:** todos los premios son EFECTIVO (se sacaron los bonos en #71). Requisito 0 = sin requisito de carga.
- **Validado:** `node --check` OK (server.js, admin.js). Back necesita redeploy; panel, recargar.

### 71. Se SACARON todos los bonos automáticos (queda el 100% recuperación Comunidad) + ruleta solo activos
- **Decisión owner:** sacar TODOS los bonos automáticos. Se mantiene SOLO la oferta `/sys_recover_100` (100% de
  recuperación de Comunidad, post-carga). Se mantienen también: premios en efectivo del fueguito (día 10/20/30),
  reembolsos, bono por instalar app.
- **Apagados (kill switches en código, reversibles poniendo el flag en false):**
  - **Estrategia por voto:** `BONUS_STRATEGY_DISABLED = true`.
  - **Inactividad** (bono % + regalo ticket alto): `INACTIVIDAD_DISABLED = true` (early-return en `_runInactividadTick`).
  - **Bonos % de reglas de notificación:** `CHARGE_BONUSES_DISABLED = true` en `notificationRulesService.activateChargeBonuses`
    (las notis de enganche siguen saliendo, pero ya NO crean PromoBonus). La estrategia por voto también lo usaba → doble apagado.
  - **Fueguito día 15** (bono en próxima carga): hito SACADO de `FIRE_MILESTONES` (quedan solo los de efectivo).
    La migración #70 (`migration_clear_fire_nextload_done`) ya limpia los `pendingNextLoadBonus` que quedaron.
  - (encuesta ya estaba apagada desde #57).
- **Ruleta diaria — solo CLIENTES ACTIVOS:** activo = MÁS DE 10 cargas reales (deposits, sin regalos/devoluciones)
  en los últimos 30 días (`_rouletteIsActiveClient`, const `ROULETTE_MIN_CARGAS_30D=10`). El status devuelve
  `eligible=appOk && active` (la card se oculta si no califica) + `needsActive`; el spin bloquea con 403 si no es activo.
  Fail-open ante error de DB (no castiga por un fallo de lectura).
- **Resultado:** ningún motor crea PromoBonus automático. Lo único que "regala" automático es la oferta de Comunidad.
- **Validado:** `node --check` OK (server.js, notificationRulesService.js). Back necesita redeploy.

### 70. El "bono 100% a clientes activos" era el FUEGUITO (hito día 15) → bajado a 30%
- **Diagnóstico:** el owner reportaba bonos del 100% a clientes ACTIVOS. Verificado que NINGÚN motor de bonos los
  crea (inactividad/notificaciones/estrategia/encuesta TODOS capean a ≤30%). El 100% salía del **FUEGUITO**: el hito
  `day:15` (`FIRE_MILESTONES`) era `type:'next_load_bonus'` = "100% en próxima carga", que ganan los clientes que
  mantienen la racha 15 días (activos). El sistema marca `pendingNextLoadBonus` y el agente aplica el 100% a mano.
- **Cambio (decisión owner):** el hito día 15 baja de **100% → 30%**. Es solo texto (el flag es booleano; el agente
  aplica el % manualmente): se cambió el `desc` del milestone, el mensaje de claim (server.js), el banner + confirm
  del agente (admin.js) y los textos del cliente (fire.js). El `/sys_recover_100` (oferta de "100% de recuperación"
  post-carga) es OTRA cosa, no se tocó (es editable desde COMANDOS).
- **Limpieza de pendientes:** migración one-shot `migration_clear_fire_nextload_done` que pone `pendingNextLoadBonus:
  false` a TODOS los que lo tenían pendiente → no se les aplica el 100% viejo. Corre una vez en el próximo deploy.
- **Validado:** `node --check` OK (server.js, admin.js, fire.js). Back necesita redeploy; panel/cliente, recargar.

### 69. FIX "Limpiar pagos viejos": ahora incluye pending_review y descarta TODOS
- **Problema:** el botón "🧹 Limpiar pagos viejos colgados" solo tocaba `paying`/`failed` y NO los `pending_review`,
  que son justo los que aparecen en el banner del chat → "no funciona". Además dejaba sin tocar los PENDING/sin-tx.
- **Fix:** `POST /api/admin/payouts/cleanup-old` ahora barre **pending_review + paying + failed** más viejos que
  `hours` (default 2, `0` = todos) y los **DESCARTA** (`cancelled`/dismissed) — salvo los que tienen transacción
  hgcash confirmada DONE, que quedan `paid` (silencioso). NO mueve plata ni devuelve fichas. El botón refresca el
  banner del chat abierto y avisa el resumen. Script `hgcash-cleanup-old-payouts.js` actualizado igual.
- **Validado:** `node --check` OK (server.js, admin.js, script). Back necesita redeploy; panel, recargar.

### 68. REDISEÑO retiros: descontar fichas al CONFIRMAR el pago (no al solicitar)
- **Problema:** el self-retiro descontaba las fichas al SOLICITAR; al rechazar había que DEVOLVERLAS con la lógica
  bonus/comunes, que fallaba seguido (devolvía mal / acuñaba saldo).
- **Nuevo flujo (decidido con el owner):**
  - **Solicitar (`/api/withdrawal/request`):** ya NO descuenta nada. Crea el `PendingPayout` con `deductAtPay:true`
    (chequea saldo solo como validación de UX). El saldo del cliente NO baja todavía.
  - **Confirmar (`/api/admin/payouts/:id/pay`):** helper nuevo `_deductChipsAtConfirm` descuenta las fichas AHORA
    (lee saldo → `withdrawFromUser` → verifica anti-fantasma que el saldo bajó). Solo si el descuento se CONFIRMA
    sigue el cash-out. Registra la `Transaction` de retiro recién acá.
    - **Saldo insuficiente (se jugó las fichas):** NO se paga; se marca `cancelled`, se manda mensaje EDITABLE al
      cliente (`/sys_withdrawal_insufficient`, vars `${amount}`/`${balance}`) y se CIERRA el chat (si el cliente
      escribe se reabre en "Abiertos"; si pide otro retiro va a Pagos). Helper `_notifyInsufficientAndCloseChat`.
    - **Pago hgcash falla DESPUÉS de descontar:** NO se devuelven fichas; nota interna "las fichas YA se descontaron
      ($X), pagá manual / reintentá". Igual en el webhook de error (`handlePayoutStatusWebhook`) si `deductAtPay+confirmado`.
  - **Rechazar (`/cancel`) con flujo nuevo:** si todavía no se descontó → NO devuelve nada (se acabó el bug). Si ya
    se había descontado (debitConfirmed===true, ej. cash-out falló) → devuelve el monto COMPLETO como fichas
    (devolución SIMPLE, sin split bonus/comunes).
  - **Pagar con otro banco (`/pay-other-bank`) con flujo nuevo:** también descuenta al confirmar antes de marcar pagado.
- **Compatibilidad:** los pagos VIEJOS (creados antes, con fichas ya descontadas) tienen `deductAtPay` falsy →
  mantienen el comportamiento previo (pagar = solo cash-out; rechazar = lógica vieja con split). No se re-descuentan.
- **Modelo:** `PendingPayout.deductAtPay` (Boolean, default false). Comando sembrado `/sys_withdrawal_insufficient`.
- **Panel:** `payPayout`/`payOtherBank` manejan la respuesta `{insufficient:true}` (toast claro + ocultan banner).
- **Validado:** `node --check` OK (server.js, PendingPayout.js, admin.js). Back necesita redeploy; panel, recargar.

## Sesión 2026-06-23

### 67. Botón "Limpiar pagos viejos colgados" en el panel (sin terminal) + script
- **Pedido:** el owner no maneja terminal → necesita limpiar los pagos viejos colgados con un clic.
- **Endpoint `POST /api/admin/payouts/cleanup-old`** (solo admin general): resuelve los PendingPayout viejos
  (paying/failed más viejos que `hours`, default 2h, máx 500): consulta hgcash y marca DONE→`paid` (SILENCIOSO,
  no re-avisa ni re-paga), ERROR/CANCELLED→`cancelled`. Los que siguen realmente pendientes (o sin token/tx) NO se
  tocan (se reportan en `pendingLeft`). NUNCA mueve plata.
- **Panel:** botón **"🧹 Limpiar pagos viejos colgados"** en el header de Movimientos hgcash (sección Comandos,
  admin general). Confirmación + toast con el resumen (pagados/descartados/pendientes). Función `cleanupOldPayouts()`.
- **Script equivalente** (para terminal): `scripts/hgcash-cleanup-old-payouts.js` (dry-run por defecto, `--apply`,
  `--no-verify`, `--hours=N`).
- **Validado:** `node --check` OK (server.js, admin.js). Back necesita redeploy; panel, recargar.

### 66. FIX URGENTE regresión de pagos: el banner resucitaba pagos viejos + pago no se confirmaba solo
- **Incidente:** tras #65, el banner de pago del chat pasó a mostrar pagos `paying`/`failed` (no solo
  `pending_review`). Resultado: aparecían pagos VIEJOS colgados (ej. "PAGO EN PROCESO $29.000") en el chat de un
  cliente, en cascada (al resolver uno aparecía otro viejo). Además el botón **"Reintentar pago"** en `failed`
  podía **RE-PAGAR un retiro viejo** (pérdida de plata). Y los pagos nuevos no se confirmaban solos: quedaban
  `paying` (el webhook de hgcash no llega — probable Cloudflare) y había que tocar "Sincronizar" a mano.
- **Fix:**
  - **Banner revertido a SOLO `pending_review`** (`loadPayoutBanner`): se quitó la rama paying/failed con los
    botones Sincronizar/Reintentar. El banner vuelve a mostrar únicamente el retiro actual a verificar, como antes.
    Elimina el riesgo de re-pago y la cascada de pagos viejos.
  - **Poller `_pollPayingPayouts` (server.js):** cada 45s (1er run a los 90s) consulta el estado real en hgcash
    (`getTransactionStatus`) de los pagos `paying` RECIENTES (últimas 2h) y, si están DONE, los confirma vía
    `handlePayoutStatusWebhook` (marca pagado + avisa + manda comprobante, TODO idempotente). Así los pagos se
    confirman SOLOS aunque no llegue el webhook, sin resucitar pagos viejos (>2h no se tocan).
  - **Re-chequeo rápido:** el endpoint `/payouts/:id/pay`, si el cash-out queda `paying`, dispara un poll a los 7s
    → el pago se confirma casi al instante sin esperar el poller.
- **OJO (acción del owner):** revisar si algún cliente recibió **doble pago** por el botón "Reintentar" (movimientos
  hgcash salientes duplicados al mismo CBU). "Sincronizar" NO movía plata (solo estado); "Reintentar" sí.
- **Causa de fondo (pendiente):** el webhook de estado de pago (`/api/hgcash/webhook` topic TRANSACTION_REQUEST) no
  llega → regla WAF "Skip" en Cloudflare para esa ruta. El poller es el respaldo mientras tanto.
- **Validado:** `node --check` OK (server.js, admin.js). Back necesita redeploy; panel, recargar.

### 65. Panel hgcash en TIEMPO REAL: saldo en vivo + actualización por socket + destrabe de pagos
- **Pedido (paso 3):** control de transacciones hgcash en tiempo real dentro de VipCargas, para que el agente no
  entre más a hg.cash.
- **Saldo en vivo:** endpoint `GET /api/admin/hgcash/balance` (solo admin general, cache 15s) que usa `GET /accounts`
  de hgcash (`balance`/`netBalance`/`status`). Widget "💰 Saldo hgcash" arriba de la tabla de movimientos +
  `loadHgcashBalance()`.
- **Tiempo real:** `_emitHgcashUpdate()` (server) emite `notifyAdmins('hgcash_movement')` cuando entra un movimiento
  nuevo (webhook) o se concreta una auto-carga. El panel escucha `socket.on('hgcash_movement')` → `hgcashLiveRefresh()`
  (throttle 2.5s, solo si el panel está visible; refresca movimientos página 1 + saldo). Además auto-refresco cada 25s
  mientras el panel está abierto (`startHgcashLive`), sin resetear la vista si el agente paginó (`window._hgcashPage`).
- **Destrabe de pagos colgados:** `GET /transaction/{id}/status` (hgcash) vía `hgcashPay.getTransactionStatus`.
  Endpoint `POST /api/admin/payouts/:id/sync` (withdrawer) que consulta el estado real y REUSA
  `handlePayoutStatusWebhook` para mapear (DONE→paid+aviso+comprobante; ERROR/CANCELLED→failed). En el panel, el banner
  de pago del chat ahora también muestra pagos `paying`/`failed` con botones **🔄 Sincronizar estado** (+ Reintentar/
  Otro banco/Rechazar/Descartar según estado). Función `syncPayout()`.
- **Sin romper nada:** el flujo `pending_review` del banner queda igual; solo se agrega la rama paying/failed. El saldo
  cachea 15s. Endpoints admin-only.
- **Validado:** `node --check` OK (server.js, hgcashService.js, admin.js). Back necesita redeploy; panel, recargar.
- **Limitación conocida (API hgcash):** NO hay listado de movimientos ENTRANTES por API (solo webhook) → la
  reconciliación de cargas depende de la confiabilidad del webhook (regla WAF "Skip" en Cloudflare para
  `/api/hgcash/webhook`). El saldo y los pagos salientes sí se consultan por API.

### 64. Comprobante de pago enviado COMO FOTO (rasterizado del PDF) + link al PDF oficial
- **Pedido:** que el comprobante (#63) le llegue al cliente como **foto** en el chat, no solo como link.
- **Cómo:** se baja el PDF (`hgcashPay.fetchReceiptPdf`), se **rasteriza la 1ª página a PNG** y se manda como
  mensaje `type:'image'` (data URL base64). Después se manda el **link al PDF oficial** (#63) como segundo mensaje.
  Si la foto no se puede generar, se manda solo el link (fallback).
- **Dependencia (OPCIONAL, sin riesgo de romper el deploy):** `mupdf@^1.27.0` — WebAssembly, **sin binarios nativos**.
  - Va en `optionalDependencies` → si fallara la instalación en EB, `npm ci` NO se cae (lo saltea).
  - `src/services/pdfImageService.js`: `pdfBufferToPng(buffer)` carga mupdf **lazy** con `import()` dinámico (mupdf es
    ESM) dentro de try/catch; ante cualquier error devuelve `null` → el caller manda el link. Nunca tira.
  - Probado localmente: PDF real → PNG válido; buffer inválido → null (fallback) sin romper. `npm ci --dry-run` OK
    (lockfile en sync). `node_modules` queda gitignoreado.
- **`server.js` `maybeSendPayoutReceipt`:** intenta foto (cap 4MB) y siempre manda el link; `data:image/png;base64`
  se renderiza en el chat del cliente (`public/js/chat.js` ya soporta imágenes data URL).
- **Validado:** `node --check` OK (server.js, pdfImageService.js, hgcashService.js). Back necesita redeploy
  (corre `npm ci` → instala mupdf).

### 63. Comprobante PDF automático al pagar un retiro (API hgcash)
- **Pedido:** cuando se confirma un pago (cash-out hgcash), mandarle al cliente el **comprobante PDF** automáticamente.
- **API:** `GET /transactions/{txId}/receipt` → `{ signedUrl }` (PDF, **vence en 1h**). El `{txId}` es el id de la
  TRANSACCIÓN real (≠ id del REQUEST que devuelve `POST /transactions`). Se resuelve con
  `GET /transaction-requests/{reqId}/transaction-id` → `{ transactionId }`, o viene en el webhook `transaction_associated`.
- **Implementación:**
  - `src/services/hgcashService.js`: nuevas `getTransactionIdForRequest(reqId)` y `getReceiptUrl(txId)`.
  - `PendingPayout`: nuevos `hgTxId` (id de transacción real) y `receiptSentAt` (idempotencia). Aclarado que
    `hgTransactionId` guarda el id del REQUEST.
  - `server.js`:
    - `handlePayoutStatusWebhook`: captura `p.transactionId` → `hgTxId`; en `DONE` dispara `maybeSendPayoutReceipt`.
    - `resolvePayoutTxId(payout)`: devuelve `hgTxId` o lo pide a la API con el reqId y lo cachea.
    - `maybeSendPayoutReceipt(payout)`: resuelve el txId (3 reintentos x4s por si tarda en asociarse), reclama
      atómico `receiptSentAt` (no duplica entre webhook DONE + pago inmediato) y manda al cliente un mensaje con un
      **link PERMANENTE nuestro** `/api/payout-receipt/:id`.
    - Endpoint PÚBLICO `GET /api/payout-receipt/:payoutId` (sin auth, clave = payout.id UUID): en cada visita resuelve
      un **signedUrl fresco** de hgcash y redirige (302). Así el link nunca queda vencido (la URL firmada dura 1h).
    - También se dispara en el camino DONE-inmediato del endpoint `POST /api/admin/payouts/:id/pay`.
  - El link se auto-linkea en el chat del cliente (`public/js/chat.js`). Pago por "otro banco" NO manda PDF (no hay
    transacción hgcash).
- **Validado:** `node --check` OK (server.js, hgcashService.js, PendingPayout.js). Back necesita redeploy.
- **PENDIENTE (paso 3):** panel hgcash en tiempo real (saldo en vivo `GET /accounts` + entrantes/salientes en vivo por
  socket + badge de estados + destrabe de pagos colgados `GET /transaction/{id}/status`).

### 62. FIX CRÍTICO doble/triple carga hgcash: 1 transferencia se acreditaba 2-3 veces
- **Incidente (VipAnto591):** un comprobante de $35.000 generó **3 cargas** (1 manual del agente + 2 automáticas).
  Confirmado en JUGAYGANA (depósitos 13:13:57 manual, 13:16:59 auto, 13:17:51 auto). **No es aislado:** el barrido
  de logs (6 días) mostró ~99 pares sospechosos y al menos otro caso DURO (VipBelen037, $30.000 cargado 3 veces).
- **Causa raíz (2 fallas que se combinan):**
  1. **El claim atómico protege documentos, no la plata real.** El movimiento se reclama por `movementId` y el
     comprobante por su `id`. Eso evita cargar 2 veces el MISMO documento, pero NO la misma TRANSFERENCIA cuando hay
     (a) **varios `BankMovement` de una sola transferencia** (hgcash reenvía con otro `id`, mismo `coelsaCode` — el
     webhook dedupea solo por `movementId`), y/o (b) **varios `Comprobante` matcheables** del mismo recibo (un
     comprobante duplicado igual se guardaba con `bankMatchStatus:'none'` → seguía siendo candidato). Cada movimiento
     agarra un comprobante distinto → ambos cargan, sin disparar el guard de ambigüedad.
  2. **La carga manual antes de que llegue el movimiento no protegía.** `hgcashConsumeOnManualDeposit` sólo mira
     movimientos que YA existen. Cuando el agente carga a mano y el aviso del banco llega después, se auto-carga igual.
- **Fix (idempotencia anclada en `coelsaCode` = el "DNI" único de cada transferencia + red de seguridad):**
  - **Modelo nuevo `HgcashCharge`** (`src/models/HgcashCharge.js`): índice ÚNICO en `chargeKey`. Candado atómico entre
    instancias (AWS EB multi-instancia).
  - **`hgcashAutoCarga` (server.js):** antes de acreditar reclama `chargeKey = coelsaCode || externalId`. Si ya existe
    (11000) → **NO recarga**, marca el movimiento `duplicate` y avisa. Una transferencia = una carga. Si la carga falla
    en JUGAYGANA, el candado se BORRA (deleteOne) para permitir reintento legítimo.
  - **Red de seguridad (mismo `hgcashAutoCarga`):** si ya hubo una carga del MISMO monto a ese usuario hace pocos
    minutos (config `duplicateGuardMinutes`, default 8), **no carga sola → `needs_review`** + aviso "verificá si son 2
    transferencias reales y cargá a mano". Cubre el caso manual-y-después-webhook (VipAnto591) y duplicados sin coelsa.
  - **Comprobantes `duplicate` excluidos de candidatos** en `hgcashMatchFromMovement` (`status: { $ne:'duplicate' }`).
  - **`hgcashConsumeOnManualDeposit`** ahora también consume movimientos `needs_review` (al cargar a mano se limpian).
  - **Estados nuevos** `duplicate` y `needs_review` en `BankMovement.matchStatus` y `Comprobante.bankMatchStatus`;
    badges + filtros en el panel (`admin.js`/`index.html`).
- **Para el agente:** en el 95% NADA cambia (carga automática igual). Sólo aparece un aviso nuevo "⚠️ POSIBLE
  DUPLICADO — revisá y cargá a mano" cuando hay monto repetido en ventana corta. La atribución del usuario sale del
  chat; un movimiento frenado se limpia solo si el agente carga a mano ese monto.
- **Reporte de afectados (one-shot, SOLO LECTURA):** `scripts/hgcash-duplicates-report.js` — agrupa `BankMovement`
  por `coelsaCode` y lista DEFINITIVOS (mismo coelsa cargado 2+ veces, con sobrante total a descontar) vs PROBABLES
  (mismo usuario+monto en ventana, a revisar). Correr: `node scripts/hgcash-duplicates-report.js`.
- **Mitigación inmediata recomendada:** poner hgcash en modo SOMBRA desde el panel hasta desplegar este fix.
- **Validado:** `node --check` OK (server.js, HgcashCharge.js, BankMovement.js, Comprobante.js, admin.js, script).
  Back necesita redeploy; panel, recargar.
- **PENDIENTE (próximos pasos pactados):** (2) comprobante PDF automático al pagar un retiro (API hgcash
  `GET /transactions/{id}/receipt`); (3) panel hgcash en tiempo real (saldo en vivo `GET /accounts` + entrantes/
  salientes en vivo por socket + destrabe de pagos colgados `GET /transaction/{id}/status`). NOTA: la API hgcash NO
  tiene listado de movimientos entrantes (sólo webhook) → la confiabilidad del webhook (regla WAF "Skip" en Cloudflare)
  es clave. Opción de fondo a evaluar: `checkouts` (links de cobro por cliente) eliminaría el matcheo de comprobantes.

### 61. FIX CRÍTICO retiro fantasma: el rechazo dejaba de acuñar saldo que el cliente nunca tuvo
- **Incidente:** un cliente pidió pago automático de $565.000 (lo tenía, se le pagó). Después solicitó
  $200.000 y $92.000 **sin tener fondos** (saldo real $991). Esos retiros igual generaron `PendingPayout`,
  y al darles **"Rechazar"** se le **devolvieron** $200.000 y $92.000 en fichas (DEPOSIT en JUGAYGANA) que
  hubo que sacar a mano. Capturas: JUGAYGANA mostraba DEPOSIT 200k/92k (la devolución) + WITHDRAW 200k/92k
  (la corrección manual), saldo siempre 991 → **no hubo descuento original**.
- **Causa raíz:** tras el pago grande, el saldo del listado **ShowUsers** de JUGAYGANA quedó **desactualizado
  (alto)**. Entonces (1) el chequeo de saldo de `/api/withdrawal/request` pasó con el saldo viejo, y (2)
  `jugaygana.withdrawFromUser` devolvió **falso éxito** (`WithdrawMoney` no chequea saldo; éxito = `success`
  o `transfer_id`) sin descontar nada. Se creó el `PendingPayout` **sin descuento real**. El **cancel
  re-acreditaba el monto completo a ciegas** (`depositToUser`), confiando en "el self-retiro ya descontó" →
  acuñaba fichas.
- **Fix (defensa en ambas puntas + flag de revisión; decisión owner: permitir pero marcar, no bloquear):**
  - **Al solicitar (`/api/withdrawal/request`):** tras `withdrawFromUser`, se relee el saldo
    (`getUserBalanceWithRetry`) y se exige que haya **bajado al menos el monto** (`debitConfirmed`). Se guardan
    `balanceBefore/balanceAfter/debitConfirmed` en el `PendingPayout`. Si no se confirma, **igual se crea** el
    pago pero queda marcado y se deja **nota interna** al agente ("verificá el saldo real antes de pagar; si
    rechazás, no se devuelven fichas solas").
  - **Al rechazar (`/api/admin/payouts/:id/cancel`):** si `debitConfirmed===false` → **NO devuelve fichas**;
    cancela y deja nota para devolver a mano si corresponde (`skippedRefund:true`). Pagos viejos
    (`debitConfirmed` null/undefined) **siguen con el comportamiento previo** (compatibilidad).
  - **Modelo `PendingPayout`:** nuevos campos `balanceBefore`, `balanceAfter`, `debitConfirmed` (default null).
  - **Panel (`adminprivado2026`):** el banner del retiro se pinta **rojo** + cartel "⚠️ Descuento NO confirmado"
    cuando `debitConfirmed===false`; el `confirm()` y el toast del rechazo aclaran que puede no devolver fichas.
- **Nota:** sólo cambia el camino de **rechazo** ante descuento no confirmado; **pagar** un retiro flageado no
  se bloquea (el agente verifica el saldo real). El riesgo de falso flag (lectura lenta) sólo cuesta que, si se
  rechaza ese retiro, la devolución se haga a mano.
- **Validado:** `node --check` OK (server.js, PendingPayout.js, admin.js). Back necesita redeploy; panel, recargar.

## Sesión 2026-06-22

### 60. Estrategia por voto reactivada (≤30%) + regalo ticket alto $3.000 + tablero de reactivación
- **Estrategia por voto (BonusStrategyConfig):** reactivada (estaba apagada en #57). Ahora **escalonada y
  capeada a 30%** (defaults 15% → 30%) y vigencia ≤2h. `BONUS_STRATEGY_DISABLED=false`; validación del POST
  `_step` capea percent ≤30 y duración ≤120min; el GET clampea para mostrar (por si quedó un singleton viejo
  50/100); modelo `BonusStrategyConfig` con `stepSchema` max 30 y defaults 15/30. El runtime ya estaba protegido
  por el cap de `activateChargeBonuses` (#58).
- **Regalo de reactivación TICKET ALTO ($3.000):** nuevo, dentro de `inactividadService`. Para clientes de
  ticket alto (ticket promedio ≥ `minTicketARS`, default $30.000) que dejaron de cargar ≥ `dias` (default 14):
  un **regalo de monto fijo ≤$3.000**, **máximo 1 vez por mes** (fireKey con mes ART), vigencia configurable
  (default 48h, máx 7d). Se entrega por **push** ("reclamá con soporte") y se registra como `PromoBonus`
  (`sourceRuleCode:'regalo_ticket_alto'`, `montoFijoARS`, percent 0). Si un cliente califica para el regalo,
  ese tick recibe el regalo en lugar del bono %. La agregación de inactividad ahora trae también total+cantidad
  de cargas (para el ticket promedio). Config en `inactividadConfig.regaloTicketAlto` (defaults + caps en
  `mergeInactividadConfig`, tope `REGALO_TA_MAX_ARS=3000`). Apagado por defecto.
- **Banner de bono:** `_getActivePromoBonus` ahora filtra `percent > 0` → los regalos (percent 0) no aparecen
  como "0%" en el banner de "% en la carga"; se entregan por push/soporte y se trackean aparte.
- **Tablero de seguimiento de reactivación:** nuevo `GET /api/admin/reactivacion/stats?days=` (solo admin
  general) que agrega TODOS los `PromoBonus` por `sourceRuleCode` y por día: **enviados** (creados),
  **reclamados** (status used), tasa de reclamo, activos, e **ingreso** (cargaMonto de los reclamados). En el
  panel, sección **Inactivos** → card "📊 Seguimiento de estrategias de reactivación" (tarjetas + tabla por
  estrategia + serie por día). Los regalos se reclaman con soporte (no se marcan used solos) → para esos se
  mira "Enviados". La sección Inactivos ahora también tiene la card "💎 Regalo para clientes de ticket alto"
  para activar/configurar; el input de % de la escalera y la vigencia se capean en la UI (30% / 2h).
- **Validado:** `node --check` OK (server.js, inactividadService.js, BonusStrategyConfig.js, admin.js).
  Back necesita redeploy.

### 59. Analítica de historias de influencer: conversión, retención y ranking por score combinado
- **Pedido:** análisis más detallado de historias por influencer — conversión por historia, retención por
  historia, y un **ranking de influencers** (mejor→peor) según retención de clientes fieles, ticket promedio,
  ROAS promedio y costo por click. Clave: una historia de un influencer puede ser rentable y otra del MISMO
  influencer no, así que se necesita ver historia por historia + el influencer agregado + el ranking.
- **Backend (`publisherAnalyticsService.js`):**
  - `getInfluencerStoryAnalysis` enriquecido: por historia (y en totales) ahora calcula **conversión**
    (registros→clientes), **clientes fieles** (≥5 cargas, count + %), **clientes activos** (cargaron ≤7d,
    count + %), **ticket promedio**, **clicks** y **CPC** (costo/clicks). Trackea la última carga por usuario.
  - Clicks: `CampaignClick` es por campaña (no por influencer) y TTL 90d → se atribuyen por ventana horaria
    igual que los usuarios; en historias de +90d puede no haber dato. Aclarado en la UI.
  - Nuevo `getInfluencerStoriesRanking(campaignCode)` + helper `_influencerScore(totals)`: score 0-100
    **combinado balanceado** (decisión owner): ROAS 35% + retención de fieles 30% + ticket 20% + CPC 15%.
    Normaliza cada métrica con topes fijos (`INF_ROAS_CAP=2`, `INF_TICKET_CAP=50000`, `INF_CPC_CAP=2000`);
    CPC sin clicks → neutro 0.5 (no castiga historias viejas). Ordena por score desc (desempate por neto).
- **Endpoint:** `GET /api/admin/influencer-stories/ranking?campaign=CODE` (adminMiddleware).
- **Panel (`adminprivado2026`):**
  - Tabla de historias (modal 📖 Historias) ampliada con columnas Conv. / Fieles / Activos / Ticket / CPC,
    en filas, "antes de la 1ª historia" y total.
  - Pestaña "🎬 Por influencer" → botón **"🏆 Ranking por historias"** que abre `influencerRankingModal`:
    tabla **ordenable** por cualquier columna (score, ROAS, fieles, activos, ticket, CPC, conversión, clientes,
    neto, #historias), con medallas 🥇🥈🥉 y el desglose del score. Funciones `openInfluencerRanking`/
    `rankSortBy`/`renderInfluencerRankingTable`/`closeInfluencerRankingModal`.
- **Validado:** `node --check` OK (server.js, publisherAnalyticsService.js, admin.js). Back necesita redeploy.

## Sesión 2026-06-21

### 58. Reembolsos vueltos a 20/10/5 (editables) + tope global 30% en TODO bono + limpieza de bonos viejos
- **Reembolsos:** el owner pidió **volver a 20% diario / 10% semanal / 5% mensual** (revierte el 8/3/3 de la #56),
  PERO manteniendo la edición desde el panel. Solo se cambió `REFUND_PCT_DEFAULTS` a `{20,10,5}` en server.js
  (+ fallback en refunds.js y placeholders del HTML). El mecanismo de Config `refundPercents` + card del panel
  (solo admin general) queda igual: si el owner nunca toca el panel, rige 20/10/5.
- **Tope global de bono 30%/2h:** `notificationRulesService.activateChargeBonuses` (el 3er punto que crea
  PromoBonus, usado por reglas de notificación con chargeBonus) ahora clampea `percent ≤30` y `durationMinutes ≤120`.
  Con esto, los TRES puntos que crean bonos quedan capeados: inactividad (≤30/2h), encuesta (bono apagado),
  activateChargeBonuses (≤30/2h). No queda ningún motor que pueda dar >30%.
- **Limpieza de bonos viejos (one-shot):** migración en `initializeData` (flag `migration_clear_old_promobonus_done`)
  que VENCE todos los `PromoBonus` activos al arrancar. Como todos los PromoBonus son automáticos (los bonos
  manuales del agente van directo a JUGAYGANA), esto deja la pizarra limpia: se sacan los 50%/100% viejos de
  encuesta/estrategia y el motor capeado de inactividad los repuebla. Corre UNA sola vez; los bonos nuevos no se tocan.
- **Reactivación de gente:** el motor de Inactividad ES la herramienta de reactivación (push + bono al que no
  carga hace ≥7d), ya capeado a 30%/2h. No se agregó otro motor: el tope 30% aplica a cualquier bono automático.
- **Validado:** `node --check` OK (server.js, notificationRulesService.js, refunds.js). Back necesita redeploy.

### 57. Estrategia de bonos reordenada: bono SOLO a inactivos (no carga ≥7d), ≤30% y ≤2h
- **Pedido del owner:** hoy se da mucho bono automático a gente ACTIVA y los bonos duran "miles de minutos"
  (caso visto: 50% · vence en 3774 min · "regla inactividad"). Querían: gente ACTIVA (cargó hace <7d) NO recibe
  bono automático, solo notificaciones de enganche según su plan; gente INACTIVA (no carga hace ≥7d) sí, pero
  bono **≤30%** y reclamable **≤2h** (después desaparece el botón solo).
- **Decisiones (vía preguntas):** escalera **7d → 30%** y **14d → 30%** (sin regalo); **apagar** los bonos de
  los motores que apuntan a gente activa (encuesta + estrategia por voto).
- **Motor de inactividad (`src/services/inactividadService.js`) — reescrito:**
  - Segmenta por **última CARGA real** (Transaction type:'deposit', excluye regalos/devoluciones), NO por último
    ingreso (`lastLogin`) como antes. Inactivo = su última carga fue hace ≥ `minDias`. Una sola agregación.
  - **Topes duros en código:** bono `MAX_BONUS_PERCENT=30`, vigencia `MAX_VIGENCIA_HORAS=2` (clampea aunque la
    config diga más). `fireKey` ahora usa el día de la última carga (si vuelve a cargar y se ausenta, reinicia).
  - Recibe el modelo `Transaction` (server.js `_runInactividadTick` lo pasa). Mensajes cambiados a "hace X días
    que no cargás… dura 2 horas".
- **Defaults/caps de config (`server.js`):** `INACTIVIDAD_DEFAULTS` ahora 7d/14d a 30% y `bonoVigenciaHoras:2`.
  `mergeInactividadConfig` clampea `percent ≤30` y `bonoVigenciaHoras ≤2` (constantes `REFUND_INACT_MAX_PCT=30`,
  `REFUND_INACT_MAX_VIG_HORAS=2`). La card de stats de Inactivos ahora cuenta por **última carga** (coherente).
- **Apagados (bonos a gente activa):**
  - **Encuesta (`encuestaService.cohortWeek`):** se quitaron los slots de BONO (`bDays = []`). La encuesta ahora
    manda SOLO incentivos de enganche ("jugá, divertite, estamos cargando"). Reversible: volver a `bonusDays(bonoN)`.
  - **Estrategia de bonos por voto (`_runBonusStrategy`):** neutralizada con `BONUS_STRATEGY_DISABLED=true`
    (early-return). El panel/endpoints quedan; no dispara bonos.
- **Las "notificaciones normales por plan"** (reglas PLAN-ACTIVO/NORMAL/SUAVE en notificationRulesService) ya eran
  `bonus:none` (puro enganche) → se mantienen como están. No hay otro motor automático de bono.
- **OJO (config existente):** los topes (30%/2h) se aplican solos al leer la config aunque en producción haya
  quedado la vieja (50%/72h). Pero los **pasos** guardados (ej. si había un 3er paso de regalo $5.000 a 30d) se
  conservan hasta que el owner entre a la sección **Inactivos** y guarde, o se fuerce. Los bonos YA creados
  (ej. el de 50%/63h) siguen vigentes hasta vencer/usarse — los NUEVOS ya salen capeados.
- **Validado:** `node --check` OK (server.js, inactividadService.js, encuestaService.js). Back necesita redeploy.

### 56. Reembolsos: bajados a 8/3/3 + porcentajes EDITABLES desde el panel (solo admin general)
- **Pedido:** bajar los reembolsos (eran 20% diario / 10% semanal / 5% mensual) a **8% diario, 3% semanal,
  3% mensual**, y poder cambiarlos fácil desde el panel sin tocar código (solo el admin general).
- **Backend (`server.js`):** los % dejan de estar hardcodeados. Nuevo `Config['refundPercents']` con helper
  `getRefundPercents()` (defaults `{daily:8, weekly:3, monthly:3}`, clamp 0-100). Lo usan `/api/refunds/status`
  y los 3 claims (`/api/refunds/claim/{daily|weekly|monthly}`) → el monto y el campo `percentage` salen del
  config. Nuevos endpoints **`GET/POST /api/admin/refund-percents`** (authMiddleware+adminMiddleware **+ check
  explícito `role==='admin'`** → SOLO admin general; depositor/withdrawer/comunidad reciben 403).
- **Cliente (`public/js/refunds.js` + `index.html`):** los % del modal salen ahora de `status.percentage`
  (no hardcodeados). Se sacaron los "20%/10%/5%" estáticos de los tooltips y los botones del modal unificado
  ahora tienen `<span id="unified*Pct">` que `updateRefundLabels()` actualiza con el valor real.
- **Panel (`adminprivado2026`):** nueva card "🎁 Porcentajes de reembolso" en COMANDOS (se oculta si no sos
  admin general, igual que la card de hgcash). Funciones `loadRefundPercents()`/`saveRefundPercents()`.
- **Nota:** al estar en Config, el valor sobrevive a redeploys. Si nunca se setea, usa los defaults 8/3/3.
- **Validado:** `node --check` OK (server.js, admin.js, refunds.js). Back necesita redeploy; front, recargar.

### 55. FIX Comunidad: re-aviso cuando un cliente derivado vuelve a escribir
- **Síntoma:** al derivar a alguien a Comunidad llega el aviso + badge, pero si el agente lo atiende una vez y
  pasa a "Abiertos", cuando ese cliente responde NO vuelve a avisar → el chat se pierde y se generan demoras
  en Comunidad porque el agente está respondiendo en "Abiertos".
- **Fix backend (`server.js`):** nuevo helper `maybeNotifyComunidadActivity(userId, username)` — cuando un
  cliente cuyo `ChatStatus.status==='comunidad'` manda un mensaje (rama HTTP `/api/messages/send` y socket
  `send_message`), emite `notifyAdmins('comunidad_activity', {userId, username})`. Fire-and-forget, no frena
  la entrega del mensaje.
- **Fix panel (`admin.js`):** nuevo handler `socket.on('comunidad_activity')` → si el agente (admin/comunidad)
  NO está en la pestaña Comunidad, re-avisa (badge + sonido + toast). `bumpComunidadAlert(userId, kind)` ahora
  cuenta **chats distintos** (Set `_comunidadSeenUsers`, no infla con un cliente que escribe mucho) y tiene
  **throttle de 3s** en el aviso sonoro. La derivación pasa `(userId,'derive')`; la re-actividad `(userId,'activity')`.
  Al entrar a la pestaña Comunidad se limpia el set.
- **Validado:** `node --check` OK (server.js, admin.js). Back necesita redeploy; front, recargar el panel.

## Sesión 2026-06-20

### 54. FIX rol comunidad: se deslogueaba al dar F5 / recargar la página
- **Síntoma:** el Admin Comunidad perdía la sesión al refrescar (F5) o reiniciar la página y tenía que
  loguearse de nuevo. Con admin/depositor/withdrawer/publisher_admin NO pasaba (quedaban logueados).
- **Causa raíz:** la persistencia de sesión del panel va por la cookie httpOnly `admin_api_session`. Había
  DOS listas de roles que omitían `comunidad`:
  1. **Login** (server.js L3128 normal y L3870 por OTP): la cookie solo se seteaba para
     `['admin','depositor','withdrawer','publisher_admin']` → comunidad nunca recibía la cookie.
  2. **`GET /api/admin/me`** (L3299, el endpoint que rehidrata la sesión al cargar la página): rechazaba a
     `comunidad` (403) aunque tuviera cookie → logout igual.
- **Fix:** se agregó `'comunidad'` a las 3 listas (login, login-OTP, /api/admin/me). Ahora recibe la cookie
  al loguearse y `/api/admin/me` la acepta → la sesión sobrevive al F5 como el resto de los roles admin.
- **Validado:** `node --check` OK (server.js). Back necesita redeploy.

### 53. FIX pago automático hgcash: 403 "No tienes acceso a esta cuenta" al cambiar de cuenta/token
- **Síntoma:** tras cambiar de cuenta hgcash (token nuevo en `HGCASH_API_TOKEN`), el pago directo
  automático (cash-out) fallaba con `HTTP 403 {"error":"No tienes acceso a esta cuenta"}`.
- **Causa raíz:** el cash-out manda el `accountId` de NUESTRA cuenta a debitar, que vivía cacheado en
  `Config['hgcash'].accountId`. Ese valor era de la cuenta VIEJA y el token nuevo no tiene acceso a ella.
  Trampa que dejaba clavado: (1) `ensureHgcashAccountIdSaved` solo guardaba `if (!cfg.accountId)` → NUNCA
  sobreescribía el viejo, aunque entraran movimientos de la cuenta nueva; (2) el panel NO tiene campo para
  editar/limpiar el `accountId` (solo accountName/cbu/mode/window/enabled) → no se podía corregir desde la UI;
  (3) `resolveHgcashAccountId` priorizaba `cfg.accountId` (viejo) sobre los movimientos recientes.
- **Fix (fuente de verdad = el token):** se usa el endpoint `GET /accounts` de hgcash (lista las cuentas a
  las que el TOKEN actual tiene acceso) para resolver el `accountId`. Así, al cambiar de cuenta/token, se
  actualiza solo y nunca más salta el 403.
  - `src/services/hgcashService.js`: nueva función `getAccounts()` (GET /accounts, Bearer del token).
  - `server.js` `resolveHgcashAccountId({force})`: 1) pregunta a la API y elige la cuenta por moneda
    (`cfg.currency`, default ARS) + estado "Operativa", y la cachea en config; 2) fallback al `accountId`
    cacheado; 3) fallback al último `BankMovement`. `force:true` ignora el cache (para reintentar tras 403).
  - `server.js` `POST /api/admin/payouts/:id/pay`: auto-recuperación — si el cash-out devuelve **403**,
    fuerza re-resolver el accountId desde la API y reintenta UNA vez con la cuenta correcta. El `externalID`
    es el mismo (= payout.id) → idempotente, no paga dos veces aunque el primer intento hubiera entrado.
- **Nota:** no requiere acción manual del owner — con el token nuevo en SSM, el accountId correcto se
  resuelve solo en el próximo pago. (Opcional pendiente: exponer el accountId en el panel para visibilidad.)
- **Validado:** `node --check` OK (server.js, hgcashService.js). Back necesita redeploy.

## Sesión 2026-06-19

### 52. FIX CRÍTICO rol comunidad: faltaba en enum Message.senderRole (rompía responder/cerrar/etc.)
- **Síntoma:** el Admin Comunidad no podía responder mensajes ni operar; error "Validación: `comunidad` is not a
  valid enum value for path `senderRole`" y toasts "[object Object]".
- **Causa raíz:** `Message.senderRole` tenía enum `['user','admin','depositor','withdrawer','system']` SIN `comunidad`.
  Los mensajes se guardan con `senderRole: req.user.role` / `socket.role` (server.js L5340, L7157, L11337), así que
  cualquier acción del comunidad que cree un mensaje (responder por socket/HTTP, cerrar chat) fallaba la validación.
- **Fix:** agregado `'comunidad'` al enum `Message.senderRole`.
- **Auditoría completa (pedida por el owner):** se revisaron TODOS los enums de TODOS los modelos. Los únicos campos
  de ROL son `User.role` (ya con comunidad), `Message.senderRole` (corregido) y `Message.receiverRole`
  (`['user','admin']`: comunidad nunca es receptor → ok). `Transaction.adminRole` no tiene enum. Los 3 únicos
  guardados dinámicos de rol (L5340/L7157/L11337) quedan cubiertos. Verificado a mano cada acción del comunidad
  (responder socket/HTTP, depósito, bonus, cargar saldo/info, cargar mensajes, CBU, cerrar chat, derivar) → todas OK.
- **Validado:** `node --check` OK (server.js, Message.js).

### 51. FIX devolución de bonus suelto + retiro mínimo $4.999
- **Bug (devolución como fichas en vez de bonus):** si el cliente tenía un BONUS SUELTO (botón Bonus / fueguito,
  `type:'bonus'`) y lo quiso retirar, al rechazar volvía como fichas normales. Causa: la detección solo miraba la
  última CARGA (`type:'deposit'` con campo `bonus>0`); un bonus suelto es `type:'bonus'` y además se guarda **sin
  `userId`** (solo `username`).
  - **Fix:** la detección del "último crédito" ahora considera `type` ∈ `['deposit','bonus']` y busca por
    `userId` **O** `username`. Si el último crédito es `type:'bonus'` → todo ese monto es bonus; si es carga con
    bonus → el campo `bonus`. Capeado al monto del retiro. (server.js, endpoint `payouts/:id/cancel`.)
- **Retiro mínimo $4.999:** no se puede solicitar un retiro menor a $4.999.
  - Backend: `/api/withdrawal/request` y `/api/movements/withdraw` ahora exigen `>= 4999`.
  - Frontend (`withdraw.js` + `index.html`): validación del form a $4.999, `min` del input, y el cartel de saldo
    bajo ahora dice "El retiro mínimo es de $4.999". (La carga manual del agente NO tiene este límite.)
- **Nota:** el cliente del caso reportado ya recibió la devolución vieja (como fichas); el fix aplica de acá en más.
- **Validado:** `node --check` OK (server.js, withdraw.js).

### 50. FIX rol comunidad: "Error cargando mensajes" / no veía chats
- **Síntoma:** el Admin Comunidad veía la LISTA de chats pero al abrir uno daba "Error cargando mensajes" (cruz roja)
  y el tiempo real no funcionaba.
- **Causa:** varios chequeos de rol en server.js usaban el array literal `['admin','depositor','withdrawer']` SIN
  `comunidad` → 403 en cargar mensajes y al traer info del usuario, y el socket no lo trataba como agente.
- **Fix:** se reemplazaron TODAS las ocurrencias de `['admin','depositor','withdrawer']` por
  `['admin','depositor','withdrawer','comunidad']` en server.js. Cubre: `GET /api/messages/:userId` (L5171),
  `POST /api/messages/send` (L5326), `GET /api/users/:userId` (info del chat), cookie de panel, protección de
  borrado de admins, conteo de admins, y los 4 handlers de Socket.IO (authenticate/join_admin_room/join_chat_room/
  send_message). Ninguno da acceso a Pagos (eso sigue gateado por withdrawerMiddleware / checks de 'payments').
- **Validado:** `node --check` OK (server.js).

### 49. Oferta "100% recuperación" post-carga + etiqueta "NO Comunidad" + fix SLA auto-carga + fix UI pestañas
- **Mensaje de recuperación tras carga:** después de una carga (manual `/api/admin/deposit` o automática
  `hgcashAutoCarga`) se envía un mensaje ofreciendo el 100% de recuperación para que entre a la Comunidad.
  Editable desde COMANDOS: **`/sys_recover_100`** (si se vacía, no se envía). Helper `maybeSendRecoveryMessage(user)`.
  - **Anti-spam:** NO se envía si el cliente tiene la etiqueta `comunidad` (ya está) o `no comunidad` (ya dijo que no).
    En ese caso solo recibe el mensaje normal de depósito.
- **Etiqueta predefinida "NO Comunidad":** botón rápido **"+ NO Comunidad"** al lado de "+ Comunidad" en el chat,
  para marcar a quien no quiere entrar y dejar de ofrecerle. Chip gris en la lista (vs verde de 'comunidad').
- **Fix SLA (Demoras):** cuando un comprobante se auto-cargaba, el chat quedaba como "sin respuesta" con demoras
  largas (la carga es automática, no la tomaba como respuesta). Ahora `hgcashAutoCarga` llama a `delayClockResolve`
  (responded:true, via:'auto_carga') al acreditar → frena el reloj. La carga manual ya lo hacía (L6205).
- **Fix UI pestañas de Chats:** con 4 pestañas (Abiertos/Comunidad/Cerrados/Pagos) la última quedaba tapada y no se
  podía scrollear. CSS `.tabs` ahora tiene `overflow-x:auto` y `.tab-btn` `flex:0 0 auto` + `white-space:nowrap`
  (cada pestaña a su ancho, la fila scrollea horizontalmente).
- **Validado:** `node --check` OK (server.js, admin.js).

### 48. Botón "Descartar" para limpiar pagos pendientes viejos (sin avisar ni devolver)
- **Caso:** quedaron `PendingPayout` viejos en `pending_review` (de cuando el pago automático no andaba y se
  dio la orden de NO marcarlos). Ya se pagaron en su momento y el cliente siguió jugando. No sirve "Pagar con
  otro banco" (avisaría al cliente) ni "Rechazar" (devolvería fichas que no corresponden).
- **Solución:** botón **🗑️ Descartar** en el banner del retiro, **solo visible para el admin general**. Endpoint
  `POST /api/admin/payouts/:id/dismiss` (withdrawerMiddleware + check `role==='admin'`): marca el payout
  `cancelled` con `paidVia:'dismissed'`, `chipsReturned:false` y nota de auditoría. **NO** devuelve fichas, **NO**
  llama a hgcash, **NO** envía ningún mensaje al cliente. Reclamo atómico desde `pending_review`/`failed`.
- **Uso:** abrir el chat de cada cliente afectado → el banner del retiro muestra "🗑️ Descartar" (solo admin) →
  confirma → el cartel desaparece sin avisar nada. Es para limpieza puntual de pagos viejos ya resueltos.
- **Validado:** `node --check` OK (server.js, admin.js).

### 47. Sección de chat "Comunidad" + rol "comunidad" + etiquetas en la lista de chats
- **Rol nuevo `comunidad`:** clon de `depositor` (mismas funciones: cargas, bonus, fire-bonus) + ve la sección
  Comunidad − NO ve Pagos. Agregado a: enum `User.role`, `ADMIN_ROLES`, `adminMiddleware`, `depositorMiddleware`
  (NO `withdrawerMiddleware`), `validRoles` (x3: crear/editar usuarios), `isAgent` (User.js), y al `<select>` de crear
  admin (index.html). Labels y detección de "rol admin" en el panel (`getMessageType`, `isAdminUser`, `getRoleLabel`).
- **Sección "Comunidad":** nuevo valor `status:'comunidad'` en `ChatStatus`. Pestaña al lado de Abiertos, visible solo
  para `admin` y `comunidad` (`setupRoleBasedUI`). Endpoint `POST /api/admin/send-to-community` (clon de send-to-payments):
  setea `status:'comunidad'`, manda mensaje editable `/sys_community` al cliente, emite `chat_moved → to:'comunidad'`.
  Botón "Derivar a Comunidad" (verde) en Abiertos para admin/depositor/comunidad; en la pestaña Comunidad el botón
  pasa a "Enviar a Abiertos" (sendToOpen).
- **Visibilidad backend** (`GET /api/admin/conversations`): depositor bloqueado de `payments` Y `comunidad`;
  comunidad bloqueado de `payments`; withdrawer solo `payments`. El pipeline ya soporta cualquier status.
- **Alerta visible:** al derivar a Comunidad, el agente comunidad (y admin) recibe sonido + toast + notificación del
  navegador + **badge rojo con contador en la pestaña Comunidad** (se limpia al entrar a la pestaña). Helpers
  `bumpComunidadAlert`/`renderComunidadBadge`/`clearComunidadAlert`. La alerta NO molesta a depositor/withdrawer.
- **Bloqueo de re-derivación:** si el cliente YA tiene la etiqueta `comunidad`, `send-to-community` devuelve 400 (decisión:
  la etiqueta se pone SOLO a mano con "+Comunidad"; derivar NO la agrega).
- **Etiquetas en la lista de chats (#6):** `GET /api/admin/conversations` ahora proyecta `tags`; `renderConversations`
  pinta los chips de etiqueta en cada tarjeta (verde si es 'comunidad', dorado el resto) — sin entrar al chat.
- **Mensaje editable `/sys_community`:** sembrado en `systemCmds` (si se vacía, no se envía, vía renderSystemCommand).
- **Sin romper nada:** un chat en Comunidad NO se reabre solo cuando el cliente escribe (el reopen solo aplica a `closed`);
  `send-to-open` lo devuelve bien a Abiertos. SLA: los chats de comunidad se tratan como cola 'cargas' y NO aparecen en
  "esperando ahora" (no se agregó al `$in`), sin romper el tracking existente.
- **Validado:** `node --check` OK (server.js, ChatStatus.js, User.js, admin.js).
- **Pendiente tuyo:** crear una cuenta con rol "Admin Comunidad" desde el panel; redeploy del back (siembra `/sys_community`
  y activa el endpoint); recargar el panel.



### 44. Movimientos hgcash: mostrar CBU origen + destino + usuario del pago
- **Pedido:** en la tabla de "Movimientos del banco" (sección Comandos/Config), al hacer un pago
  saliente sólo se veía el CBU de origen. Se quería ver origen Y destino, y a qué usuario se le pagó.
- **Back (`GET /api/admin/hgcash/movements`):** los `BankMovement` salientes (`direction:'Outbound'`)
  se enriquecen con el `PendingPayout` correspondiente (match por `externalId == payout.id` o por
  `hgTransactionId`) → se adjunta `payoutUsername` y, si faltan, `toCBU`/`toName` desde el payout.
- **Front (`loadHgcashMovements` + tabla en index.html):** nuevas columnas **Destino** y **CBU destino**;
  la columna **Usuario** ahora usa `matchedUsername` (cargas entrantes) o `payoutUsername` (pagos salientes).
  Tabla pasó de 8 a 10 columnas (colspans y min-width actualizados).

### 43. Comandos vacíos = NO enviar ese mensaje automático
- **Pedido:** hoy los comandos `/sys_*` (mensajes automáticos) sólo se podían editar; ahora, si se
  deja el comando VACÍO desde el panel, ese mensaje no debe enviarse.
- **Antes:** `renderSystemCommand` con respuesta vacía → caía al **fallback hardcodeado** (lo opuesto a lo pedido).
- **Ahora:** `renderSystemCommand(name, fallback, vars)` devuelve **`null`** si el comando EXISTE (activo)
  pero su `response` está vacío → el caller no crea ni emite el mensaje. Si el comando NO existe (instalación
  nueva pre-seed) sigue usando el fallback. Helper gemelo `resolveSysContent(cmd, fallback)` para los flujos
  que hacían `Command.findOne` directo.
- **Cubre:** `/sys_deposit`, `/sys_deposit_bonus`, `/sys_reminder`, `/sys_install_app`, `/sys_withdrawal`,
  `/sys_bonus`, `/sys_cbu` (omite el descriptivo, igual manda el CBU para copiar), `/sys_welcome`,
  `/sys_withdrawal_request` (igual mueve el chat a Pagos), `/sys_install_bonus`, `/sys_payout_paid`, y la
  carga automática hgcash (`/sys_deposit`). El CRUD ya guardaba `response: ''` sin problema.
- **Nota:** desactivar el toggle (isActive:false) sigue cayendo al fallback; lo que apaga el envío es DEJARLO VACÍO.

### 42. Mensaje "pago enviado" automático en el pago por API (hgcash) — editable /sys_payout_paid
- **Pedido:** que el pago automático por hgcash mande el mensaje de "pago enviado" (hoy se mandaba a mano con `/5`).
- **Cómo:** nuevo comando del sistema **`/sys_payout_paid`** (sembrado en `systemCmds`, editable desde Comandos).
  `notifyPayoutPaid` ahora renderiza ese comando (var `${amount}`); si se vacía, no envía nada.
- **Se dispara en:** webhook hgcash `DONE` (`handlePayoutStatusWebhook`), el caso en que el cash-out vuelve
  `DONE` en el acto desde `POST /payouts/:id/pay` (antes NO avisaba), y "Pagar con otro banco" (#41).
- **Migrá tu texto de `/5` a `/sys_payout_paid`** una vez (copiá el contenido en Comandos).

### 41. Rechazar pago = devolver fichas + botón "Pagar con otro banco"
- **Pedido:** al RECHAZAR un pago desde el panel, devolver al cliente las fichas que se le habían
  descontado (el self-retiro ya descuenta en JUGAYGANA). Y, como a veces se paga desde otro banco,
  agregar esa opción aparte (sin devolver fichas).
- **`POST /payouts/:id/cancel` (Rechazar):** reclamo atómico `pending_review|failed → cancelled` (anti doble
  devolución), luego re-acredita el monto en JUGAYGANA (`jugaygana.depositToUser` con `jugayganaUserId`),
  registra `Transaction` (`metadata.source:'payout_refund'`), emite `balance_updated` y nota admin-only. Si la
  devolución falla, deja nota "devolvé el saldo a mano" (no re-intenta para no duplicar). Devuelve `chipsReturned`.
- **`POST /payouts/:id/pay-other-bank` (NUEVO):** marca `paid` con `paidVia:'other_bank'`, SIN tocar hgcash y
  SIN devolver fichas; manda el aviso `/sys_payout_paid`. Botón "🏦 Pagar con otro banco" en el banner del chat.
- **Modelo `PendingPayout`:** nuevos campos `paidVia` ('hgcash'|'other_bank'), `chipsReturned` (bool), `refundTxId`.
- **Panel:** banner de pago ahora tiene 3 acciones: **💸 Pagar** (auto hgcash) · **🏦 Pagar con otro banco** ·
  **↩️ Rechazar (devolver fichas)**. Confirmaciones y toasts actualizados.

### 40. Etiqueta rápida "Comunidad" (1 clic) en el chat del panel
- Botón **"+ Comunidad"** al lado de "Agregar" en la barra de etiquetas del chat → `quickAddChatTag('Comunidad')`
  (carga el input y reusa `addChatTag`). Se normaliza a minúsculas en el back (queda `comunidad`), como el resto.

### 45. Devolución de fichas (#41) NO cuenta como ingreso/carga en reportes
- La devolución por retiro rechazado registra `Transaction type:'deposit'` con `metadata.source:'payout_refund'`
  (para auditoría). Para que esa plata —que nunca entró— no infle los reportes, se excluye `payout_refund` de:
  `publisherAnalyticsService` (agregado a `GIFT_SOURCES`), **Central → Ingresos** (`/api/admin/central/ingresos`)
  y **Estadísticas** (`/api/admin/datos`). El resto de queries de depósitos (reembolsos/fueguito) no se tocó.

### 46. Devolución de fichas dividida: bonus de la última carga vuelve como BONUS
- **Pedido:** al devolver las fichas (rechazo de pago), si la ÚLTIMA carga del cliente incluyó bonus,
  devolver esa porción como BONUS y el resto como fichas comunes.
- **Regla (acordada):** `bonusPart = min(bonus_de_la_última_carga, monto_retiro)` (capeado), `chipsPart = resto`.
  La parte fichas va por `jugaygana.depositToUser`; la parte bonus por `jugaygana.creditUserBalance`
  (mismo camino que un bonus normal → mantiene tratamiento de bonus en JUGAYGANA).
- **Seguridad del monto:** el TOTAL siempre = monto del retiro (no devuelve de más ni de menos).
  Dato del bonus: `Transaction.bonus` de la última `Transaction type:'deposit'` (refleja lo realmente acreditado).
- **Falla parcial (2 llamadas a JUGAYGANA):** cada parte con sus reintentos; si una falla, NO se reintenta a
  ciegas (no duplica) y queda **nota interna admin-only** detallando qué falta devolver a mano. `chipsReturned`
  sólo queda `true` si entraron AMBAS partes.
- **Reportes:** ambas partes se registran como `Transaction type:'deposit'` con `metadata.source:'payout_refund'`
  (+ `refundKind:'bonus'|'chips'`), así siguen excluidas de Ingresos/Estadísticas/analítica (#45).
- **Nota interna al agente:** en éxito detalla el split ("$X como BONUS + $Y en fichas"); en parcial, qué faltó.

- **Validado:** `node --check` OK (server.js, admin.js, PendingPayout.js, publisherAnalyticsService.js).
- **Para activar el pago automático real seguís necesitando `HGCASH_API_TOKEN` en SSM (sin cambios).**
- **Acordate de migrar el texto de tu comando `/5` a `/sys_payout_paid` desde Comandos.**

## Sesión 2026-06-17

### 38. Pago AUTOMÁTICO de retiros (cash-out hgcash), confirmado por el agente
- **Pedido:** que el retiro se pague automático al CBU del cliente, pero SIEMPRE verificado y
  confirmado antes por un agente. El agente confirma → se paga solo.
- **Flujo:** el self-retiro (ya descuenta JUGAYGANA) ahora crea un `PendingPayout` (status
  `pending_review`) con monto + titular + CBU/alias. En el chat del cliente aparece un banner
  "💸 RETIRO PENDIENTE: $X · titular · CBU/alias" con botones **Pagar** / **Rechazar**. Al confirmar:
  resuelve el CBU/CVU de 22 díg. (si vino alias, lo busca con `/alias-lookup`), llama a hgcash
  `POST /transactions` (cash-out) con `externalID = payout.id` (idempotencia) y `webhookUrl`. Estado:
  `paying` → webhook `DONE` → `paid` + aviso al cliente; `ERROR/CANCELLED` → `failed` + aviso admin.
- **Componentes:** `src/services/hgcashService.js` (createCashOut + lookupAlias, axios + Bearer
  `HGCASH_API_TOKEN`), `src/models/PendingPayout.js`, endpoints `GET /api/admin/payouts`,
  `POST /api/admin/payouts/:id/pay`, `/cancel` (withdrawerMiddleware), rama TRANSACTION_REQUEST en
  el webhook `/api/hgcash/webhook` (`handlePayoutStatusWebhook`), auto-captura del `accountId` desde
  los movimientos. Banner + funciones `payPayout`/`cancelPayout` en el panel.
- **Para activar:** cargar `HGCASH_API_TOKEN` (token `cash_...` del dashboard hgcash) en SSM. Sin él,
  el botón avisa "pago automático no configurado, pagá manual" (dormido, no rompe nada). El accountId
  se auto-captura del primer movimiento entrante (o se setea en config).
- **Seguridad:** el AGENTE es el filtro (verifica y confirma cada pago); reclamo atómico
  pending_review→paying (no doble pago); idempotencia por externalID. El saldo en JUGAYGANA ya se
  descontó en el self-retiro.
- **Validado:** `node --check` OK (server.js, hgcashService.js, PendingPayout.js, admin.js).

### 37. hgcash: match por N° de transacción == coelsa (funciona con CUALQUIER banco)
- **Problema:** comprobantes de otros bancos (ej. BNA) no auto-cargaban. Causa: muchos comprobantes
  muestran el DESTINATARIO pero NO el nombre del que ENVÍA → el match por "nombre de origen" fallaba.
  Además la cuenta destino real ("LA DELFI S.R.L." / alias URBANATRADE) no coincidía con la config vieja.
- **Hallazgo clave:** el comprobante trae "Número de transacción" y el movimiento del banco trae el
  MISMO valor en `coelsaCode` (ej. `3D5W612E6Z8WR04Q2GXYWR`). Es un match DEFINITIVO.
- **Fix:** nuevo `_comprobanteMatchesMovement(comprobante, movement, cfg)` con 2 criterios (además del
  monto): (1) **N° de transacción del comprobante == coelsaCode/externalID del movimiento** (definitivo,
  no necesita el nombre del remitente ni la config de cuenta → sirve para cualquier banco); (2) fallback
  por **nombre de origen + destino consistente** (el destino se valida contra el `toName`/`toCBU` REAL del
  movimiento, no contra la config → funciona con cualquier cuenta hgcash). Ambos matchers (desde
  comprobante y desde movimiento) usan este helper. Se quitó la dependencia de la config `accountName`.
- **Limitación:** si un comprobante NO muestra ni el N° de transacción ni el nombre del remitente, queda
  manual (no hay clave común confiable). Cubre la gran mayoría de transferencias por CBU/CVU (traen coelsa).
- **Validado:** `node --check` OK. Para probar: transferencia NUEVA + comprobante (la vieja $174.000 que
  quedó pendiente, cargala manual: reenviar el comprobante lo detecta como duplicado, correctamente).

### 36. Causa raíz de "auto-carga falla pero manual funciona": el lookup flaky
- **Diagnóstico:** el error "JUGAYGANA está respondiendo intermitente — el usuario existe pero no
  podemos confirmarlo" sale en `jugaygana.js:843-850`, en el **lookup** (ShowUsers) que `depositToUser`
  hace ANTES del DepositMoney. O sea: el depósito NUNCA se intentó → reintentar es seguro para ese caso.
  La carga manual usaba el mismo camino; funcionó por timing (JUGAYGANA es intermitente).
- **Fix de raíz:** `depositToUser(username, amount, description, jugayganaUserId=null)` ahora acepta el
  ID guardado y, si está, **saltea el lookup** y va derecho al DepositMoney (igual que ya hacía
  `creditUserBalance`). Auto-carga (hgcash) y carga manual (`/api/admin/deposit`) ahora pasan
  `user.jugayganaUserId` → muchísimas menos fallas por el lookup. Backward-compatible: si no hay ID,
  cae al lookup de siempre.
- **Sobre el re-envío del comprobante:** la dedup (hash de imagen) lo detecta como "ya usado" — eso es
  CORRECTO (anti-fraude). Por eso reenviar NO reintenta. La recuperación ante fallo es **carga manual**
  (que consume el movimiento, #35). Se ajustó el mensaje de fallo para indicar carga manual (sin sugerir
  reenviar el comprobante).
- **Validado:** `node --check` OK (server.js, jugaygana.js).

### 35. hgcash: carga manual consume el movimiento (anti doble-carga si JUGAYGANA falló)
- **Pedido:** si JUGAYGANA falla la auto-carga, el operador carga manual a ese usuario; al hacerlo,
  esa transferencia/foto debe quedar marcada como CARGADA, para que cuando JUGAYGANA se recupere NO
  se auto-cargue de nuevo (evitar doble carga).
- **Cómo:**
  - En `hgcashAutoCarga` ahora se registra en el movimiento `matchedUserId/Username/ComprobanteId`
    apenas matchea (antes solo en éxito/sombra) → el fallo recuerda a quién era.
  - Nuevo `hgcashConsumeOnManualDeposit(userId, username, amount)`: busca un movimiento matcheado a
    ese usuario, en `pending`/`error`, con el MISMO monto; lo marca atómicamente `manual_charged` +
    marca el comprobante `autoCharged`. Enganchado en `POST /api/admin/deposit` (carga manual del
    operador), fire-and-forget.
  - Estado nuevo `manual_charged` en BankMovement y Comprobante; badge en el panel ("Cargado manual ✓").
- **Resultado:** carga manual del mismo monto al mismo usuario → la transferencia hgcash queda
  consumida → la foto no vuelve a auto-cargar. (Requiere monto igual; si el operador carga otro monto,
  no consume — es a propósito, para no marcar mal.)
- **Validado:** `node --check` OK.

### 34. hgcash: fallo de auto-carga REINTENTABLE (no queda trabado en error)
- **Síntoma:** si JUGAYGANA falla al auto-cargar, el movimiento quedaba en `error` para siempre →
  reenviar el comprobante real no podía reintentar (el matcher solo mira `pending`).
- **Aclaración importante:** el matcheo NO usa la hora impresa en el comprobante (sólo monto + nombre
  de origen + cuándo llegó al sistema). El error fue 100% de JUGAYGANA, no del horario.
- **Fix:** helper `hgcashHandleChargeFailure` — ante un fallo de carga cuenta el intento
  (`BankMovement.chargeAttempts`) y, si no superó el tope (`HGCASH_MAX_CHARGE_ATTEMPTS=3`), devuelve el
  movimiento a `pending` (reintentable con el próximo comprobante) y el comprobante a `pending`. Pasado
  el tope → `error` (carga manual). Bandera `charged`: si la excepción ocurre DESPUÉS de acreditar
  (paso local posterior), NO se reintenta (evita doble carga).
- Movimientos viejos ya en `error` (pre-fix) no se auto-recuperan → cargar manual.
- **Validado:** `node --check` OK.

### 33. Dedup de comprobantes robusto: hash de imagen (re-envío detectado 100%)
- **Síntoma:** un comprobante reenviado al día siguiente NO se detectó como duplicado.
- **Causas:** (1) la huella de dedup dependía del N° de operación leído por la IA, y la lectura
  OCR puede VARIAR entre envíos (especialmente códigos largos tipo UUID) → huella distinta → no
  matchea; (2) posible base de datos distinta entre entornos (Render de prueba vs producción).
  **No hay TTL en `Comprobante`** — la verificación NO expira (es permanente).
- **Fix:** nuevo campo `Comprobante.imageHash` (SHA-256 de la imagen base64). El chequeo de
  duplicado ahora busca por **imageHash O dedupeKey** (`$or`), y se hace ANTES de la rama "sin N°
  de operación". Así, reenviar **la misma imagen** se detecta como duplicado al 100%, sin depender
  del OCR. (Sólo para imágenes `data:` base64 — capturas; para URLs https queda null.)
- Si no hay ni dedupeKey ni imageHash → status `no_key` + aviso "verificá a mano".
- **Nota auto-carga (confirmado):** el matcheo desde el comprobante usa `windowMinutes` (default 60):
  si la transferencia (movimiento del banco) tiene más de 60 min, NO matchea → no se auto-carga →
  queda para verificación manual del agente. Configurable.
- **Validado:** `node --check` OK.

## Sesión 2026-06-16

### 30. Fixes hgcash tras prueba real (matcheo por nombre + falso-duplicado + diagnóstico 403)
- **Contexto:** al probar, el comprobante se detectaba pero no cargaba. Los logs de webhook de
  hgcash + el payload real revelaron 3 cosas:
  1. **Webhook 403:** el webhook apuntaba a `vipcargas.com` (producción EB detrás de **Cloudflare**),
     que bloquea el POST del banco antes de llegar a Node. Además el código nuevo estaba en **Render**
     (otra URL). **Redis NO interviene.** → Para probar en Render: apuntar el webhook a la URL de Render
     + setear `HGCASH_WEBHOOK_SECRET`/`ANTHROPIC_API_KEY` en Environment de Render. En EB/producción:
     volver a vipcargas.com + cargar secrets en SSM + **regla WAF "Skip" en Cloudflare para
     `/api/hgcash/webhook`** (si no, 403).
  2. **El payload real de hgcash NO trae CBUs** (solo `fromName`/`toName`/`amount`/`status:"done"`/
     `externalID`/`id`/`direction`). El match por CBU jamás podía funcionar.
  3. **Falso "duplicado":** sin N° de operación, la IA usaba el CBU como N° → el CBU se repite → falsos
     duplicados.
- **Fixes (código):**
  - Dedup: el prompt de la IA aclara que `numero_operacion` NO es el CBU; la huella **ignora** un N° que
    sea un CBU (== CBU origen/destino o ≥18 díg.) y usa fallback `monto|nombre_origen|cbu|fecha`.
  - Matchers hgcash reescritos: match por **monto + NOMBRE de origen + ventana** con **guard de
    ambigüedad** (>1 candidato = no carga, manual) y sólo si el movimiento está **acreditado**
    (`status:"done"`, configurable). Destino confirmado por **nombre de cuenta** (o CBU si está).
    Helpers `_normName`/`_nameMatch`/`_statusAccredited`/`_comprobanteToOurBank`.
  - Config `hgcash`: nuevos `accountName` (toName de tu cuenta, para confirmar destino sin CBU) y
    `acceptStatuses` (default `['done']`). Panel: campo "Nombre de tu cuenta hgcash"; CBU pasa a opcional.
- **Validado:** `node --check` OK. Recomendado: probar en **modo sombra** hasta validar matches, después auto.

### 31. hgcash: match aunque el comprobante no muestre destino + logs de diagnóstico
- **Síntoma (prueba en Render):** webhook llega OK (HTTP 200), el movimiento se guarda pero queda
  "Pendiente" (sin match) → no carga. Causa probable: los comprobantes no traían datos de DESTINO
  (o fueron procesados por código viejo), y el match exigía confirmar el destino.
- **Fix:** nuevo helper `_destOkOrUnknown` — el match acepta cuando el destino confirma nuestra cuenta
  **o cuando el comprobante no muestra destino** (el webhook de hgcash ya prueba que la plata entró a
  NUESTRA cuenta; con monto + nombre de origen + ventana + guard de ambigüedad el riesgo es mínimo).
  Aplicado en ambos matchers. El comprobante-side ya no mal-etiqueta `toApiBank` cuando el destino es
  desconocido.
- **Logs nuevos** `[hgcash] movimiento SIN match...` / `comprobante SIN movimiento aún...` con resumen
  de candidatos (montos/nombres) para diagnosticar en los logs de Render.
- **Nota de entorno:** se prueba en Render (`vipcargasantino.onrender.com`), HTTPS válido y sin
  Cloudflare. La URL cruda de EB daba "fetch failed" (sin HTTPS en el 443). Producción seguirá en
  vipcargas.com + regla WAF "Skip" en Cloudflare.
- **Validado:** `node --check` OK.

### 32. hgcash: el COMPROBANTE es el disparador (no la transferencia sola)
- **Problema reportado:** tras una carga automática, una transferencia nueva cargaba **sin que el
  cliente mande comprobante** — el webhook agarraba un comprobante **viejo/sobrante** (mismo monto+
  nombre, dentro de los 60 min) y cargaba. Riesgo: cargar contra el comprobante de otro momento/usuario.
- **Fix:** el matcheo DESDE el comprobante (`hgcashMatchFromComprobante`) sigue con ventana completa
  (`windowMinutes`, default 60) y es el **disparador principal**. El matcheo DESDE la transferencia
  (`hgcashMatchFromMovement`) pasa a ser solo **red de seguridad** para el caso raro en que el
  comprobante llega segundos ANTES que el webhook: usa una ventana CORTA `raceWindowMinutes`
  (default 10, configurable, máx 120). Así una transferencia nueva NO carga contra comprobantes viejos.
- En la práctica el webhook llega antes que el comprobante (el cliente transfiere → saca captura →
  manda), así que el camino normal es el del comprobante. La carga ocurre cuando el cliente manda el
  comprobante y hay una transferencia pendiente que coincide.
- **Validado:** `node --check` OK.


### 29. Carga AUTOMÁTICA por banco con API (hgcash / Urbana) — NUEVO
- **Caso:** un banco (hgcash) tiene API; cuando un cliente transfiere a ese CBU y manda
  el comprobante, que la carga se haga sola. El otro banco (sin API) sigue manual.
- **API hgcash** (https://docs.hg.cash): webhook `account-movement` (push) firmado con
  HMAC-SHA256 en header `X-HG-Webhook-Signature: sha256=<hex>` sobre el body crudo, secreto
  configurable en el dashboard. Base URL `https://hg.cash/api/v1`, auth `Bearer cash_...`
  (sólo para consultas; el webhook no necesita token). Campos del movimiento: direction
  (Inbound/Outbound), amount, currency, fromCBU/fromCUIT/fromName, toCBU, coelsaCode, date, id.
- **Decisiones (owner):** matcheo por **monto + CBU origen + ventana 60 min**; arranca
  **apagado** y en **modo sombra** (detecta y avisa al admin SIN cargar) hasta habilitar auto.
- **Cómo funciona:**
  - Webhook `POST /api/hgcash/webhook` (sin authMiddleware): valida firma HMAC sobre el body
    crudo (se agregó `verify` en express.json → `req.rawBody`), guarda el movimiento en la
    colección nueva **`BankMovement`** (dedupe por `movementId`), responde 2xx rápido y matchea
    en segundo plano.
  - **Matcheo en cualquier orden:** desde el movimiento (`hgcashMatchFromMovement`) busca el
    comprobante; desde el comprobante (`hgcashMatchFromComprobante`, enganchado en
    `analyzeComprobanteFromMessage`) busca el movimiento. Match exacto = monto en centavos
    igual + `fromCBU`==`cbu_origen` (normalizado a dígitos, ≥18) + dentro de la ventana.
  - **Anti-doble-carga:** se reclama atómicamente el movimiento (pending→claiming) Y el
    comprobante antes de cargar.
  - **Carga (`hgcashAutoCarga`):** modo sombra → mensaje adminOnly "MATCH listo para cargar".
    Modo auto → `jugaygana.depositToUser` + Transaction (metadata.source 'auto_hgcash') +
    mensaje al cliente (/sys_deposit) + emit balance + aviso admin. Si falla, queda manual.
- **Config** en `Config['hgcash']` `{ enabled, cbu, accountId, mode, windowMinutes, currency }`.
  Endpoints admin (solo admin general): `GET/POST /api/admin/hgcash/config`,
  `GET /api/admin/hgcash/movements`. Panel: card "🏦 Banco automático (hgcash)" en la sección
  "Comandos y Configuración CBU" (CBU + modo sombra/auto + ventana + activar; muestra estado de
  firma/IA y la URL del webhook) + **tabla de movimientos del banco** (filtro por estado +
  paginación + badge de estado de match: pendiente/match-sombra/cargado/error) — solo admin general.
- **Para activarlo:** (1) en el dashboard de hgcash: setear webhook URL
  `https://vipcargas.com/api/hgcash/webhook` + generar secreto de firma; (2) cargar
  `HGCASH_WEBHOOK_SECRET` en SSM; (3) en el panel: cargar el CBU de hgcash + activar (arranca
  en sombra) → pasar a auto cuando confíe. Requiere también la IA de comprobantes activa
  (`ANTHROPIC_API_KEY`) porque el matcheo usa el comprobante. **Apagado por defecto: no carga
  nada hasta habilitarlo.**
- **Limitación:** sólo auto-carga si el comprobante muestra un CBU de origen legible (22 díg.).
  Si sólo muestra alias → queda manual (aviso al operador). Movimientos sin comprobante que
  matchee quedan `pending` para reconciliación manual.
- **Validado:** `node --check` OK (server.js, admin.js, modelos). Back necesita redeploy.

### 28. Lectura del CBU/titular de DESTINO en el comprobante (IA)
- La IA del comprobante ahora también extrae `cbu_destino`/`titular_destino` (campos
  `destCbu`/`destHolder` en Comprobante). Necesario para distinguir banco con API vs sin API
  en la carga automática (#28). Cambio aditivo, sin romper lo existente.

### 27. Registro de comprobantes con IA (anti-reutilización/estafa) — NUEVO
- **Caso:** clientes que reusan un comprobante ya usado por otro usuario (el user1
  pasa comprobante y carga; user2 —sin relación aparente— pide cargar con el MISMO
  comprobante). Se quería detectarlo automáticamente.
- **Cómo funciona:** cuando un cliente manda una IMAGEN por el chat, en segundo plano
  (fire-and-forget, cero impacto en la velocidad del chat) se manda a **Claude vision**
  que decide si es comprobante y extrae datos (N° operación, monto, CBU/alias origen,
  banco, fecha). Se guarda en la colección nueva **`Comprobante`** (permanente, sin TTL)
  y se busca duplicado por **huella** (`dedupeKey` = N° operación normalizado; si no hay,
  combo monto|cbu|fecha).
  - Duplicado de OTRO usuario → mensaje **adminOnly** en el chat: `🚨 COMPROBANTE YA
    UTILIZADO POR: @usuario …`. Duplicado del mismo cliente → aviso más suave.
  - No duplicado → aviso adminOnly `✅ Comprobante verificado — no es duplicado`.
  - No es comprobante (captura de error, foto cualquiera) → se registra liviano, SIN avisar.
  - Sin N° de operación legible → aviso "verificá a mano".
- **Modelo de IA:** `claude-haiku-4-5` (default, ~US$0,003 por comprobante). Configurable
  con env `COMPROBANTE_AI_MODEL`. Cliente vía **axios** (mismo patrón que JUGAYGANA, sin
  sumar dependencias nuevas).
- **Activación:** lee `ANTHROPIC_API_KEY` desde `process.env` (cargada por SSM en el
  bootstrap, igual que JWT_SECRET). **Si la key NO está, queda DORMIDO** (no analiza, no
  crea registros, no rompe nada). → Para activarlo: cargar `ANTHROPIC_API_KEY` en el
  SSM_PATH (AWS Parameter Store) y redeploy/restart.
- **Archivos:** `src/models/Comprobante.js` (nuevo), `src/services/comprobanteAiService.js`
  (nuevo), enganches en server.js (helper `analyzeComprobanteFromMessage` + 2 hooks: socket
  `send_message` y HTTP `/api/messages/send`, sólo `senderRole==='user'` && `type==='image'`).
- **Alcance:** sólo cubre imágenes que pasan por el chat de la app. Si el comprobante llega
  por otro canal (WhatsApp directo) no se ve. Pendiente ofrecido: verificación del lado del
  operador en el panel (subir imagen antes de cargar) — NO hecho aún (el owner eligió "solo chat").
- **Validado:** `node --check` OK. Back necesita redeploy + cargar la API key en SSM.

### 26. Etiquetas + notas internas en usuarios (panel admin)
- **Pedido:** poder etiquetar/anotar clientes (ej: `comprobante-duplicado`, `sospechoso`,
  `confiable`, `VIP`), filtrar usuarios por etiqueta y mandar difusiones push por etiqueta.
- **Modelo (`User`):** `tags: [String]` (indexado), `adminNotes` (texto), `tagHistory`
  (auditoría liviana: quién agregó/quitó qué y cuándo). Las etiquetas se normalizan en el
  backend (minúsculas, trim, espacios colapsados, máx 40 chars) para que guardado y filtro coincidan.
- **Backend (server.js):** filtro `?tag=` en `GET /api/admin/users`; `GET /api/admin/tags`
  (lista de etiquetas en uso); `POST /api/admin/users/:userId/tags` (action add|remove,
  atómico con `$addToSet`/`$pull`); `POST /api/admin/users/:userId/notes`. Helper `normalizeTag`.
  `GET /api/users/:userId` ya devuelve tags+adminNotes (full user). Todos con `adminMiddleware`.
- **Difusión por etiqueta (`notificationRoutes.js`):** `POST /api/notifications/send-to-tag`
  → resuelve usernames por etiqueta y reusa `sendNotificationToUsernames`. **Solo admin
  general** (chequeo `req.user.role==='admin'`, no cajeros).
- **Panel (`adminprivado2026`):** barra de etiquetas + nota en el chat del usuario (chips
  con quitar, input con autocompletado, textarea de nota); chips de etiqueta bajo el nombre
  en la tabla de Usuarios; filtro por etiqueta en la sección Usuarios; card "📣 Difusión por
  etiqueta" en Notificaciones. Reusa `authFetch`/`escapeHtml`.
- **Validado:** `node --check` OK (server.js, admin.js, notificationRoutes.js, User.js).
  Back necesita redeploy; front, recargar el panel.

### 25. Fix bug Fueguito: el "100% próxima carga" (día 15) nunca se limpiaba
- **Bug:** el flag `pendingNextLoadBonus` se ponía en `true` al llegar al día 15 pero NUNCA
  se volvía a poner en `false` en ningún lado → el cartel "🎁 Tenés un 100% en tu próxima
  carga" quedaba visible para siempre y era un **bono 100% infinito** explotable (el cliente
  podía pedirlo a un operador en cada carga). (Reportado como "aparece para reclamar el bono"
  estando en día 26; por la captura era el premio del día 15, no el de día 20.)
- **Fix (ambas cosas, como pidió el owner):**
  - **Auto-limpieza:** en `POST /api/admin/deposit`, si la carga incluyó un bonus que se
    acreditó OK, se limpia el flag de forma atómica (`FireStreak.updateOne({userId, pendingNextLoadBonus:true},{false})`).
  - **Botón manual:** `GET /api/users/:userId` ahora expone `fireNextLoadBonus` para el panel;
    nuevo `POST /api/admin/users/:userId/fire-next-load-bonus/apply` (depositorMiddleware) lo
    marca como aplicado. En el chat del panel aparece un cartel "🔥 FUEGUITO: 100% próxima carga"
    con botón "✓ Marcar aplicado".
  - **Front cliente:** `showFireModal` ahora SIEMPRE refresca el estado al abrir (antes usaba
    estado cacheado → podía mostrar un botón de reclamo viejo de un premio ya expirado/consumido).
- **Nota:** el premio en efectivo (días 10/20/30) ya auto-expira el mismo día (sin cambios).
- **Validado:** `node --check` OK (server.js, admin.js, fire.js). Back redeploy; front recargar.

## Sesión 2026-06-10

### 24. Segundos en mensajes del chat + separar Demoras por cola (cargas/pagos)
- **Segundos en el chat:** los timestamps de los mensajes (enviados/recibidos/
  sistema) ahora muestran HH:mm:ss. Se creó `formatChatTime` (con segundos) y se usa
  SOLO en los 3 puntos de render de mensajes (`addMessageToChat`,
  `createMessageElement` regular + sistema). `formatDateTime` (sin segundos) se
  mantiene en la tabla de Transacciones.
- **Demoras separadas por cola cargas/pagos:** pagos tolera demoras largas
  esperadas (~30 min para pagar), cargas no debería pasar de 2 min. Ahora:
  - `ChatDelay.category` ('cargas'|'pagos'). La cola se deriva al resolver el reloj:
    `status==='payments' || category==='pagos'` → pagos. Los cierres resuelven la
    demora ANTES de poner status:'closed' (sino se perdía la cola real).
  - **Umbrales separados y configurables:** `chatDelayThresholdSeconds` (cargas,
    default 2 min) y `chatDelayThresholdPagosSeconds` (pagos, default 30 min). Cada
    demora se registra solo si supera el umbral de SU cola.
  - **Endpoint:** GET acepta `?category=`; "esperando ahora" ahora incluye chats
    open Y payments y compara cada uno contra su umbral; devuelve ambos umbrales.
    POST config acepta ambos.
  - **Panel:** dos inputs de umbral (Cargas/Pagos), filtro de Cola (Todas/Cargas/
    Pagos), columna "Cola" con badge en ambas tablas. Hint muestra los dos umbrales.
  - Nota: registros viejos de ChatDelay (pre-cambio) no tienen `category`.
- **Validado:** `node --check` OK. Back necesita redeploy; front, recargar el panel.

### 24c. Tracking de demoras fire-and-forget (cero impacto en velocidad del chat)
- Las llamadas al tracking en los caminos de mensaje en TIEMPO REAL (socket
  `send_message` normal + comando, HTTP `/api/messages/send` + comando) pasaron de
  `await` a **fire-and-forget** (`.catch(()=>{})`): corren en segundo plano y NO
  frenan la entrega del mensaje. La latencia de enviar/recibir vuelve a ser idéntica
  a antes de la feature (el único `await` pre-emit que queda es el `lastMessageAt` de
  ChatStatus, que ya existía).
- Siguen `await` solo donde NO importa la latencia de chat: CBU/cerrar chat (botón)
  y carga/retiro/bonus (que ya esperan a JUGAYGANA segundos).
- Los helpers ya capturan sus errores internamente; el `.catch` es defensa extra.

### 24b. Ajuste de la cola: señales más fuertes + registros viejos no mienten
- **Problema reportado:** un chat que estaba en pagos aparecía como "Cargas". Causa:
  esos registros eran ANTERIORES al deploy del cambio (sin campo `category`), y el
  badge los mostraba como "Cargas" por default.
- **Fix UI:** registros sin `category` ahora muestran "—" (no "Cargas").
- **Mejora de precisión (back):** `delayClockResolve` acepta `queueHint`. Lógica final
  (confirmada con el flujo del owner): **gana "pagos" si hay CUALQUIER señal de pagos** →
  `queue = (queueHint==='pagos' || deriveChatQueue(cs)==='pagos') ? 'pagos' : 'cargas'`.
  Señales de pagos: chat en `status:'payments'` (pestaña Pagos), operación de retiro,
  o agente `withdrawer`. Señales de cargas (depositor / carga / bonus / CBU) caen a
  cargas por defecto. Helper `roleQueueHint(role)`.
- **Flujo real del owner:** cargas las contesta un admin `depositor` en chat abierto;
  el chat pasa a Pagos cuando el cliente toca "Retirar" (auto) o el depositor toca
  "Enviar a pagos" → `status:'payments'`; ahí se manda el comprobante y se cierra.
  Con la regla "pagos gana", todo lo que pasa en la sección Pagos queda etiquetado pagos.

### 23. Renombrar influencer (con migración de usuarios) + borrar campaña definitivamente
- **Pedido:** poder corregir el nombre de un influencer cargado mal, y poder
  borrar campañas/publicistas definitivamente (además de desactivar, que ya existía).
- **Renombrar influencer:**
  - La analítica por influencer se calcula EN VIVO desde `User.acquisitionInfluencer`,
    así que renombrar SIN migrar los usuarios partiría las stats. Por eso el rename
    arrastra los usuarios del nombre viejo al nuevo.
  - **Front (editor de campaña):** botón ✏️ por influencer → `prompt` de nuevo nombre;
    queda pendiente con indicador "✎ antes: X" y se aplica al **Guardar**. Al cargar
    la campaña se taguea `orig` (nombre original) para detectar renombrados.
  - **Back (`PUT /api/admin/campaigns/:code`):** acepta `renames: [{from,to}]` y hace
    `User.updateMany({acquisitionCampaign, acquisitionInfluencer: /^from$/i}, {to})`
    antes de reemplazar la lista. Devuelve `renamedUsers` (se muestra en el toast).
- **Borrar campaña definitivamente** (lo que faltaba; el "DELETE" viejo era soft =
  isActive:false, igual que "Desactivar"):
  - **Back:** nuevo `DELETE /api/admin/campaigns/:code/permanent` (solo admin general):
    `Campaign.deleteOne` + `InfluencerStory.deleteMany` de esa campaña + invalida la
    sesión del pool. Los usuarios captados se CONSERVAN (quedan sin ref al publicista).
    Devuelve `attributedUsers`/`storiesDeleted`.
  - **Front:** botón "🗑️ Borrar definitivamente" en cada card de campaña, con doble
    confirmación. "Desactivar" (soft) se mantiene como estaba.
- **Pendiente/ofrecido:** las "Cuentas Publicistas" (publisher_admin) ya tienen
  activar/desactivar; si se quiere borrado definitivo de esas cuentas, se agrega aparte.
- **Validado:** `node --check` OK. El back necesita redeploy; el front, recargar el panel.

### 22. Fix 429 con MUCHOS admins a la vez (cupo por admin + no recargar fuera de Chats)
- **Síntoma:** con varios agentes trabajando en simultáneo, aparecía de nuevo
  "Demasiadas solicitudes" (429); ej: un admin en la sección Demoras veía
  "Error cargando closed" mientras otro agente contestaba en Chats.
- **Causa 1 (de fondo):** `generalLimiter` (300 req/min) estaba keyeado por **IP**.
  Varios agentes detrás de la misma IP (oficina/NAT) **comparten el cupo** → se
  429-ean entre todos. El fix anterior (#19) bajó el volumen por-admin pero no
  resuelve el pool compartido por IP con N admins.
- **Causa 2 (desperdicio):** estando en otra sección (Demoras, etc.), el panel
  igual recargaba la lista de conversaciones en background por cada mensaje de
  otros agentes (vía `scheduleConversationsRefresh` disparado por sockets).
- **Fix server (`server.js`):** `generalLimiter` ahora usa `keyGenerator` por
  **cookie de sesión** (`admin_api_session`) → cada admin logueado tiene su PROPIO
  cupo de 300/min, sin importar la IP compartida. Los clientes de la PWA (auth por
  header Bearer, sin esa cookie) siguen limitados por IP. `validate:
  { keyGeneratorIpFallback:false }` para no chocar con la validación IPv6 de la lib.
- **Fix cliente (`admin.js`):** `scheduleConversationsRefresh` corta temprano si la
  sección Chats no está activa (no recarga conversaciones cuando no las estás
  viendo). Al volver a Chats, `switchSection('chats')` recarga la lista una vez.
- **Validado:** `node --check` OK. El fix del cupo por admin requiere redeploy del
  server; el del cliente, recargar el panel.

### 21. Hora de envío visible en los mensajes automáticos (naranja) del chat admin
- **Pedido:** los mensajes automáticos del sistema (naranjas) no mostraban la hora;
  el owner quiere verla para corroborar demoras / horario de envío.
- **Causa:** `createMessageElement` (panel) renderizaba `type==='system'` sin la
  línea `.message-time` (a diferencia de los mensajes normales). En tiempo real,
  `addMessageToChat` los pintaba como burbuja normal (inconsistente).
- **Fix (solo `adminprivado2026/`):** la rama de sistema de `createMessageElement`
  ahora incluye `formatDateTime(timestamp)` (mismo formato "Hoy HH:mm" que el resto);
  `addMessageToChat` delega en `createMessageElement` para `type==='system'` →
  historial y tiempo real quedan idénticos (naranja + hora). CSS menor en `admin.css`.

### 20. Control de demoras de respuesta en chats (SLA de atención)
- **Pedido:** poder controlar cuánto tarda la atención. Si un cliente manda un
  mensaje y se tarda > umbral (default 2 min) en responderle, que quede registrado
  en algún lado con los minutos de demora y el mensaje que esperó.
- **Decisión clave por el TTL:** `Message` se borra a los 3 días, así que el reporte
  NO puede apoyarse en el historial de mensajes. Se creó una colección PERMANENTE
  nueva `ChatDelay` (sin TTL, como Transaction) que guarda un SNAPSHOT del texto.
- **Decisiones de negocio (confirmadas con el owner):** umbral CONFIGURABLE desde el
  panel (default 2 min, en Config `chatDelayThresholdSeconds`) · registrar demoras
  respondidas Y mostrar las "sin responder" · los comandos (/cbu, etc.) cuentan como
  respuesta. Ampliación de exactitud: cargas/retiros/bonus/CBU también cuentan como
  respuesta (atender al cliente sin escribir igual frena el reloj).
- **Modelo del "reloj":** vive en `ChatStatus` (`pendingSince`/`pendingPreview`/
  `pendingType`), en MongoDB → multi-instancia sin estado en memoria.
  - Cliente escribe → si no hay reloj corriendo, se setea `pendingSince` (se mide
    desde el PRIMER mensaje sin responder, no el último).
  - Agente responde (mensaje/comando/carga/retiro/bonus/CBU) → `delayClockResolve`
    limpia el reloj de forma ATÓMICA (findOneAndUpdate con doc previo, sin doble
    conteo si responden dos agentes a la vez) y registra `ChatDelay` si superó el umbral.
  - Chat cerrado con espera en curso → se registra como `unanswered`.
  - Helpers `delayClockOnUserMessage`/`delayClockResolve`/`delayClockClear` van todos
    envueltos en try/catch: una falla acá NUNCA rompe la entrega del mensaje.
- **Enganches:** socket `send_message` (user/agent/comando), HTTP `/api/messages/send`
  (idem), `chats/:userId/close` y `close-chat`, y los endpoints `deposit`/`withdrawal`/
  `bonus`/`send-cbu`. Los mensajes automáticos del sistema (bienvenida, etc.) NO cuentan
  (se crean por otro camino).
- **Endpoints (solo admin general, role==='admin'):**
  - `GET /api/admin/chat-delays?from&to&agent&status&minDelay&page` → `{ thresholdSeconds,
    waiting[] (esperando ahora, en vivo desde ChatStatus, solo status:open), delays[]
    (historial paginado), summary, pagination }`.
  - `POST /api/admin/chat-delays/config` `{ thresholdSeconds }` (10s–24h).
- **Panel:** sección nueva "⏱️ Demoras" (sidebar, oculta salvo admin general). Tarjetas
  de resumen (esperando ahora / cantidad / promedio / peor / sin responder), tabla
  "Esperando ahora", historial con filtros (fecha/estado/agente/demora mín.) + paginación,
  input de umbral en minutos, badge en el nav. Click en una fila abre el chat del cliente.
  Reusa clases existentes (sin CSS nuevo).
- **Sin migración:** colección nueva + campos opcionales nuevos en ChatStatus. Los chats
  abiertos viejos no tienen `pendingSince` hasta el próximo mensaje del cliente (correcto).
- **Validado:** `node --check` OK en server.js, admin.js y los modelos. (No se puede
  correr el server en Tails; sólo syntax check.)

## Sesión 2026-06-08

### 19. Fix 429 "Demasiadas solicitudes" en chats del admin con muchos chats activos
- **Síntoma:** con muchos chats activos, el panel admin tiraba "Demasiadas
  solicitudes. Intenta más tarde." (429) al cargar la lista de chats y al
  enviar mensajes; partes del panel dejaban de funcionar.
- **Causa raíz (confirmada, no corazonada):** el admin está en la sala `admins`
  y el backend hace `notifyAdmins('new_message', …)` por CADA mensaje del
  sistema entero (todos los usuarios, incl. automáticos de Fueguito/reembolso/
  depósito/bono). En el cliente, cada evento de socket disparaba requests SIN
  throttle:
  - mensaje de chat fuera del tab actual → `updateConversationInList` →
    `loadConversations(true)` = **4 requests** (reload forzado que saltea cache
    + 3 prefetch).
  - mensaje del chat seleccionado → `markMessagesAsRead` → `loadStats()` = 2 req.
  Con más chats activos = más throughput de mensajes en TODO el sistema = el
  panel se autobombardeaba hasta agotar el límite global de **300 req/min por
  IP** (`server.js:84`, `app.use('/api/', generalLimiter)`) → 429 en todo.
- **Fix (100% cliente, `public/adminprivado2026/admin.js`):** se eliminó la
  amplificación sin tocar el límite del server (subirlo habría enmascarado el bug):
  - `scheduleConversationsRefresh()`: throttle con **leading edge** — si hace
    >=4s que no hubo recarga refresca al instante (cero lag en uso normal);
    solo bajo ráfaga se limita a 1 cada 4s con recarga trailing (sin starvation).
    Ruteados a él: `updateConversationInList`, handler `chat_updated` (path no
    listado) y `conversation_updated`. Los chats que YA están en la lista se
    actualizan instantáneo en memoria (sin pasar por acá).
  - `loadConversations(force, {prefetch})`: en refrescos de fondo se omite el
    prefetch de mensajes (los 3 fetch extra).
  - `loadStatsThrottled()`: `loadStats()` a **máx 1 cada 5s** en los paths
    disparados por mensajes (`markMessagesAsRead`, handler `messages_read`).
    La insignia de no leídos ya se actualiza optimista + por evento `stats` del
    socket, así que no se pierde exactitud visible.
- **Qué NO cambió:** los updates en vivo de chats que YA están en la lista
  siguen instantáneos (path en memoria, sin HTTP). Solo chats nuevos/no listados
  esperan el refresh coalescido (≤4s). Recargas de baja frecuencia
  (`chat_closed`, `chat_moved`, `reconnect`) quedaron inmediatas.
- **Validado:** `node --check` OK. Sin cambios de backend ni de modelo.

## Sesión 2026-06-06

### 18. Ver usuarios por influencer + reasignar influencer (corregir errores del agente)
- **Caso:** a veces el agente crea un usuario y le asigna el influencer equivocado;
  se dan cuenta después al hacer el conteo (no en el momento, por eso no borran el
  usuario). Querían poder ver los usuarios de cada influencer y reasignarlos.
- **Clave de diseño:** la analítica por influencer/historia se calcula EN VIVO desde
  `User.acquisitionInfluencer`. Con sólo cambiar ese campo, las cargas/retiros/
  conteos del usuario se mueven solos al influencer correcto (no hay contadores
  denormalizados que arreglar).
- **Backend:**
  - `publisherAnalyticsService.getInfluencerUsers(campaign, influencer, page)`:
    lista paginada (20/pág) de los usuarios de ese influencer con sus stats
    (cargas/retiros/neto) + la lista de influencers de la campaña (para el desplegable).
  - `GET /api/admin/influencer-users?campaign=&influencer=&page=`.
  - `POST /api/admin/users/:userId/change-influencer` body `{influencer}`: valida
    que el nuevo influencer exista en la campaña del usuario (vacío = quitar),
    setea `acquisitionInfluencer`. **Sólo admin general** (role==='admin').
- **Frontend (pestaña "Por influencer"):** botón **👥 Usuarios** por fila → modal con
  la lista (username, registrado, cargas, retiros, neto) + **✏️ Cambiar** por fila →
  modal con desplegable de influencers de la campaña (+ "Sin influencer"). Al guardar,
  recarga la lista y refresca el breakdown. Botones de la tabla pasados a índice
  (`openInfluencerStoriesIdx`/`openInfluencerUsersIdx`) para no romper con nombres
  que tengan comillas.

### 17. Formato de fecha unificado a DD/MM/YYYY en todo el panel admin
- Helpers canónicos nuevos en `admin.js`: `fmtFechaAR(d)` → **DD/MM/YYYY** y
  `fmtFechaHoraAR(d)` → **DD/MM/YYYY HH:mm** (ambos en hora ART, día/mes con 2
  dígitos, año con 4). Expuestos en `window`.
- `formatDate`/`formatTime`/`formatDateTime` y los helpers locales `fmtDate` y
  `_centDate` ahora enrutan a los canónicos. Se reemplazaron ~15 usos sueltos que
  mostraban año de 2 dígitos (DD/MM/YY) o sin padding (6/6/2026).
- Las etiquetas relativas "Hoy/Ayer" del chat y los separadores por día de semana
  se mantienen (no son formato de fecha numérica).
- Sólo afecta el panel `adminprivado2026`. La PWA del cliente (`public/js`) no se tocó.

### 16. Performance: paginación server-side en Transacciones y Usuarios
- **Problema:** el panel se trababa al entrar a Transacciones (traía TODO desde el
  inicio de los tiempos, sin límite, y renderizaba todas las filas) y a Usuarios
  (traía TODOS los usuarios y filtraba/renderizaba en el navegador).
- **Transacciones** (`GET /api/admin/transactions`):
  - Ahora pagina (`page`, `limit` default 50). El **resumen de tarjetas** se calcula
    por AGGREGATION sobre el rango (fecha+usuario, TODOS los tipos) → sigue mostrando
    el desglose completo aunque haya un filtro de tipo activo. La **tabla** se filtra
    por tipo+fecha+usuario en el BACKEND (antes el tipo se filtraba en el cliente).
  - Se agregó `referrals` al resumen (antes la tarjeta "Referidos" quedaba en $0).
  - Front: default **HOY** la primera vez que se entra (flag `window._txDefaultsSet`);
    el filtro de tipo recarga server-side; controles de paginación bajo la tabla.
- **Usuarios** (`GET /api/admin/users`):
  - Ahora pagina (`page`, `limit` default 20) + **búsqueda server-side** (`search`)
    sobre username/email/phone/id/accountNumber (mismo criterio que el filtro
    client-side viejo). `allUsersCache` ahora guarda sólo la página actual.
  - Front: el buscador (debounced 300ms) recarga desde el backend; controles de
    paginación bajo la tabla. Columna "ID Cuenta" ahora usa `accountNumber`.
- **Sin cambios de modelo** (los índices de Transaction/User ya cubrían timestamp/
  type/username/role). **No rompe nada**: todas las acciones que recargaban listas
  siguen llamando `loadUsers()`/`loadTransactions()` (vuelven a página 1).
- **Pendiente (otros puntos pesados detectados, NO tocados):** `GET /api/admin/all-chats`
  trae TODOS los mensajes+usuarios+chatStatus; `/api/admin/campaigns` sin límite.
  Optimizar si el owner lo pide.

## Sesión 2026-06-05

### 15. Seguimiento de HISTORIAS por influencer (costo / ROAS por publicación)
- **Caso:** el influencer cobra POR HISTORIA (arranca ~20hs). El owner quiere
  cargar el precio de cada historia y ver cuántos registros/cargas trajo, CPA,
  ROAS, y si conviene repetir; comparar historia 1 vs 2, etc. Solo admin general.
- **Modelo nuevo `InfluencerStory`** (`src/models/InfluencerStory.js`): `{ campaignCode,
  influencer, postedAt (fecha+hora), cost, label }`. Registrado en `src/models/index.js`
  y requerido en server.js. Colección nueva, sin migración.
- **Atribución por VENTANA HORARIA** (no se persiste el vínculo, se calcula a
  demanda): las historias se ordenan por `postedAt` asc y cada una se queda con
  los usuarios (acquisitionCampaign+acquisitionInfluencer) cuyo `createdAt` cae en
  [postedAt_i, postedAt_{i+1}). La última agarra todo hasta ahora. Los usuarios
  creados ANTES de la 1ra historia van a un bucket `before` aparte.
- **Métricas por historia** (`publisherAnalyticsService.getInfluencerStoryAnalysis`):
  registros, clientes (cargaron ≥1), cargas (BRUTO lifetime de la cohorte, sin
  regalos), retiros, neto, FTD; CPA = costo/registros (y costo/cliente), ROAS =
  neto/costo (y bruto/costo). Devuelve filas por historia numeradas + `before` + totales.
- **Umbrales de "rentable" en el FRONT** (ajustables en vivo, no recalcula): ROAS
  objetivo (default 1) Ó CPA objetivo (default $10.000). Verdict 🟢/🔴 por historia.
  - Nota: la cohorte usa cargas LIFETIME, así que el ROAS de una historia sube con
    el tiempo (una historia puede volverse rentable más adelante).
- **Endpoints** (admin): `GET /api/admin/influencer-stories?campaign=&influencer=`
  (lista + métricas), `POST` (crear), `PUT /:id`, `DELETE /:id`.
  `getInfluencerBreakdown` ahora devuelve `campaignCode` por fila (la UI lo necesita).
- **UI:** en la pestaña "Por influencer" del análisis, botón **📖 Historias** por
  fila → modal `influencerStoriesModal`: form de carga (fecha + hora default 20:00 +
  costo + nota), inputs de umbral ROAS/CPA en vivo, tabla de historias (#1, #2…)
  con CPA/ROAS/veredicto + editar/borrar, fila TOTAL y "Antes de la 1ª historia".
  La hora se manda como instante absoluto (ISO) construido en la TZ del navegador.

### 14. Sub-atribución por INFLUENCER dentro de un publicista
- **Caso:** un publicista trabaja con varios influencers y quiere medir cuál
  rinde, sin crear una cuenta/campaña por cada uno. Solución: el influencer es una
  **sub-etiqueta** del publicista (lista fija gestionada), sólo para analítica.
  NO tiene link propio ni creds JUGAYGANA (decisión acordada con el owner).
- **Modelo:**
  - `Campaign.influencers: [{ name, isActive }]` — lista fija por campaña,
    gestionada por el admin general. `name` único case-insensitive (se dedup al
    normalizar en el backend).
  - `User.acquisitionInfluencer` (string, indexado) — guarda el NOMBRE del
    influencer elegido al crear el usuario (lista gestionada → sin typos).
- **Flujo:** el publisher_admin, al crear un usuario, elige un influencer de un
  desplegable. Si la campaña tiene influencers activos → **obligatorio**; si no
  tiene ninguno → el selector se oculta y crea sin influencer (idéntico a antes).
- **Backend:**
  - Helper `normalizeInfluencers(raw)` (server.js) — valida/dedup el array;
    usado por POST y PUT `/api/admin/campaigns` (PUT reemplaza la lista entera).
  - `create-user` valida el influencer contra la lista activa (match
    case-insensitive, guarda el nombre canónico) y lo setea en `acquisitionInfluencer`.
  - `GET /api/admin/publisher-admin/influencers` — lista activa para el desplegable.
  - `GET /api/admin/publisher-admin/users` ahora devuelve `acquisitionInfluencer`
    + acepta `?influencer=` para filtrar.
  - `publisherAnalyticsService.getInfluencerBreakdown(publisher)` — agrupa los
    usuarios del publicista por `acquisitionInfluencer` (bucket "Sin influencer"
    para los no asignados) y calcula las mismas métricas que el análisis general.
    Endpoint `GET /api/admin/publishers/:publisher/influencers`.
- **Frontend (adminprivado2026):**
  - Modal de campaña ("Publicidad"): editor de influencers (input + Agregar →
    chips con toggle activo y borrar). Se manda el array completo al guardar.
  - Panel publisher_admin: desplegable de influencer en crear-usuario + badge
    🎬 en "Mis usuarios".
  - Modal "Dashboard Publicistas": nueva pestaña **🎬 Por influencer** (tabla con
    clientes/cargas/neto/ticket/retención por influencer; se trae a demanda).
- **Nota / pendiente:** si renombrás un influencer, los usuarios viejos quedan con
  el nombre anterior (no hay migración de rename). Agregar si el owner lo pide.

## Features grandes construidas (sesión 2026-05-27 / 28)

### 1. Rol `publisher_admin` + atribución por publicista
- Cuenta dedicada por publicista, atada a una Campaign (`User.publisherCampaignCode`).
  Panel limitado: sólo crea usuarios + ve sus stats. No carga/retira/chatea.
- Usuarios creados quedan atribuidos: `acquisitionCampaign`, `acquisitionSource:'manual'`,
  `createdByEmployeeId/Username`.
- Lockdown en authMiddleware via `PUBLISHER_ADMIN_ALLOWED_PATHS`.
- Panel: sección "Cuentas Publicistas" (CRUD) + "Dashboard Publicistas" (totales).

### 2. Credenciales JUGAYGANA por publicista
- Campaign puede tener `jugayganaUsername` + `jugayganaPassword` (sub-agente). Si están,
  los usuarios que crea su publisher_admin se crean bajo esa cuenta JUGAYGANA (separa la
  venta/comisión). Pool: `src/services/jugayganaPublisherSessions.js`.
- **DECISIÓN:** password en TEXTO PLANO (campo `select:false`), SIN encriptación. Se
  quitó la master key `JUGAYGANA_CREDS_KEY` porque complicaba al owner. Trade-off aceptado.
- Cargas/retiros siguen por la cuenta master (tiene permiso sobre todos los subs).

### 3. Welcome de bienvenida por link de publicista
- Modal pre-auth de 2 pasos (explicación + beneficios + checkbox obligatorio → "Iniciar
  sesión"). Sólo si el visitante llegó por vanity URL (`/CODE` o `/publisher-slug`) o
  `?p=CODE`. localStorage evita repetir. `public/js/publisherwelcome.js`.
- Vanity URL matchea por código O por slug del publisher name.
- **Link genérico `/BIENVENIDO`**: el owner creó una Campaign "BIENVENIDO" y comparte ese
  link a todos los publicistas. Funciona porque la atribución la fija el publisher_admin
  al crear la cuenta (el login NO cambia atribución).
- Login customizado para visitantes de publicista: botón "⚡ Entrá YA y enviá tu
  comprobante", oculta "Registrarse", error pide credenciales de WhatsApp si faltan.
- Referido (`?ref=`) tiene PRIORIDAD: si viene por referido, no se aplica welcome/lockdown
  del publicista (sino no podría registrarse).

### 4. Fixes JUGAYGANA / depósitos
- `lookupUserOrError`: cualquier no-2xx (incl. 4xx) = error, no "not_found" → evita
  CREATEUSER sobre usuarios existentes ("user already existing").
- deposit/withdraw: si CREATEUSER dice "already existing", re-busca en vez de fallar.
- Mensajes "IP bloqueada" → "JUGAYGANA temporalmente no disponible (HTML/Cloudflare)".
- **Bug bonus**: `creditUserBalance` no reintentaba → a veces el bonus no entraba (la carga
  sí). Fix: 3 reintentos + pausa 700ms entre carga y bonus + usar `jugayganaUserId` guardado
  (evita el lookup que fallaba por paginación/sub-agente). Mensaje al cliente refleja
  outcome real; si falla, alerta admin-only en chat + toast al agente.

### 5. mustChangePassword por "asd123": REMOVIDO
- Usuarios con la contraseña default de JUGAYGANA ya NO son forzados a cambiarla.
  Migración one-shot limpió el backlog. Se mantiene el force SÓLO en reset manual de admin.

### 6. Mensajes automáticos como mensajes de ADMIN + editables
- Bienvenida server-side (`POST /api/messages/welcome`) como mensaje de sistema (antes
  salía del lado del usuario). Throttle 24h server-side.
- ChatStatus se crea recién cuando el usuario INGRESA o manda mensaje (no al crear la
  cuenta) → no más chats vacíos. Migración one-shot purgó los vacíos.
- Helper `renderSystemCommand(name, fallback, vars)`. Comandos `/sys_*` editables sembrados:
  deposit, deposit_bonus, bonus, withdrawal, reminder, install_app, welcome, cbu,
  withdrawal_request, install_bonus.

### 7. Fix referidos preview/calcular
- Daba "JSON.parse: unexpected character" = timeout (N llamadas secuenciales a JUGAYGANA,
  1 por referido). Fix: pre-fetch en paralelo (concurrencia 5). Frontend muestra mensaje
  claro si hay timeout.

### 8. Analítica de clientes por publicista (`src/services/publisherAnalyticsService.js`)
- Segmenta por última carga (Transaction): Activo ≤7d · En riesgo 8-21d · Perdido +21d ·
  Nunca cargó · Nuevo ≤7d.
- **UMBRALES ACORDADOS:** ticket alto = promedio ≥ $30.000; fiel = ≥5 cargas.
- Score 0-100 = 40% retención + 30% conversión a carga + 30% fuerza de ticket.
- Endpoints: `GET /api/admin/publishers/ranking`, `/:publisher/analysis`,
  `POST /:publisher/recover` (push a un segmento, solo admin general).
- Panel "Dashboard Publicistas": ranking con score + modal de análisis con segmentos +
  botón "Recuperar" (push FCM a en-riesgo/perdidos).

### 9. Análisis DIARIO por publicista (FTD / ROAS / recargas mismo día)
- `getDailyBreakdown(publisher, from, to)` en publisherAnalyticsService. Por día ART:
  - **FTD** (primera carga histórica de cada cliente): count + monto → para ROAS diario.
  - Total de cargas: count + monto.
  - **Clientes nuevos que recargaron el MISMO día** (ej: cargó 15hs y volvió 20hs):
    count de clientes + count de recargas (2da en adelante) + monto de recargas.
- Endpoint `GET /api/admin/publishers/:publisher/daily?from=&to=` (default últimos 30 días).

### 13. Fix lookup demasiado estricto ("API respondió sin formato esperado")
- En commit 596bf0f endurecí lookupUserOrError: si la respuesta era 2xx + JSON
  pero SIN array `users`/`data` → devolvía error directo. Eso rompía el caso
  legítimo donde JUGAYGANA responde algo tipo `{success:true}` SIN el campo
  `users` cuando la búsqueda no encuentra match.
- Fix: si 2xx + JSON sin array → asumir lista VACÍA → not_found. El caller
  (deposit/withdraw) tiene su propio recovery (CREATEUSER + manejo de
  "already existing"). Mantengo el rechazo a 4xx/5xx y a HTML — esos sí eran
  el bug original que quería evitar. Agregado log con preview de la respuesta
  cuando se cae a este caso, para investigar si pasa seguido.
- También se acepta ahora `data.result[]` además de `users[]`/`data[]`.

### 12. Fix bug "cambié creds JUGAYGANA pero los usuarios siguen yendo al sub-agente viejo"
- Causa: el pool de sesiones JUGAYGANA por publicista (`jugayganaPublisherSessions.js`)
  cachea las sesiones en memoria por 20 min. En deploys multi-instancia (AWS EB
  con auto-scaling), la invalidación tras editar la campaña corría solo en la
  instancia que recibió el PUT — las otras instancias seguían reusando la sesión
  vieja (token del sub-agente anterior) hasta que expirara.
- Fix: en `_ensureSession`, antes de reutilizar la sesión cacheada, cargamos las
  creds actuales de la DB y comparamos `credsSignature` (sha1 sobre user|pass)
  contra la firma que se guardó al loguear. Si cambiaron → descartar la sesión
  y re-loguear con las nuevas. MongoDB es la fuente de verdad compartida entre
  todas las instancias. Costo: 1 query chica por createUser.

### 11. Publisher_admin: buscador + paginación + cambiar contraseña
- Reemplazada la sección "Últimos usuarios creados" por "📋 Mis usuarios" con:
  - Buscador (substring case-insensitive sobre username, Enter o botón Buscar).
  - Tabla paginada: **10 usuarios por página**, orden por createdAt desc (más
    recientes primero), controles Anterior / Página X de N / Siguiente.
  - Botón 🔑 Cambiar contraseña por fila (sólo de usuarios que ÉL creó).
- Endpoints nuevos:
  - `GET /api/admin/publisher-admin/users?page=&search=` (10 por página, sort
    desc, filtra por createdByEmployeeId=mi.id + acquisitionSource=manual).
  - `POST /api/admin/publisher-admin/users/:userId/change-password` con doble
    check de seguridad (target.createdByEmployeeId === mi.id Y role==='user'),
    bumpea tokenVersion (invalida sesiones del cliente), sincroniza la nueva
    contraseña a JUGAYGANA en background vía syncPasswordToJugaygana.
- Refresh automático de la lista tras crear un usuario.

### 10. "Cliente" = sólo los que cargaron + modal de análisis en 3 pestañas
- **DECISIÓN:** un "cliente" ahora es SÓLO quien cargó al menos 1 vez. Los que nunca
  cargaron NO cuentan como clientes (antes "CLIENTES 11" con 5 sin cargar; ahora "6").
  El métrico expone `clients` (depositores), `registered` (todos), `neverDeposited`.
  conversionRate = clients/registered (registrado→cliente).
- Modal de análisis reorganizado en 3 pestañas (más claro/elegante):
  - **✨ Usuarios nuevos**: FTD diario (count+monto para ROAS) + nuevos que recargaron mismo día.
  - **💰 Cargas totales**: total cargado/retirado/neto + tabla diaria de cargas + 💎 ticket alto + 👑 fieles.
  - **🔄 Retención**: activos/en riesgo/perdidos + botón Recuperar (push). Los "nunca cargaron"
    aparecen sólo como nota ("X registrados sin cargar"), no como clientes.
- Ranking: columna Clientes = depositores (muestra "+N sin cargar" en gris).

## Pendientes / ideas mencionadas (NO hechas)
- Mensaje de fueguito editable: hoy se arma del lado del cliente (fire.js →
  sendSystemMessage). Requiere mover la generación al backend.
- Push de recuperación AUTOMÁTICO (cron que detecte clientes que pasan a "en riesgo").
- Gráfico de evolución mes a mes por publicista.
- Bases de referidos MUY grandes: el preview podría seguir acercándose al timeout → subir
  idle timeout del ALB (config AWS) o calcular por referidor específico (ya soportado via
  `referrerUserId`).
- Mensajes operativos NO editables a propósito (alerta bonus fallido, error sync password,
  "comando no encontrado", "chat movido a pagos", "chat cerrado", "contraseña cambiada por
  admin"). Pasar a editables si el owner lo pide.

## Notas operativas
- Reiniciar el server tras deploy → corren las migraciones de startup y se siembran los
  comandos `/sys_*`.
- No hay `node_modules` en el entorno local del owner (Tails) → sólo se puede validar con
  `node --check` (syntax), no correr el server.

## #260e — Soporte con IA: premio / bono reclamado va a una persona (2026-12-23)

Primeros 5 días en modo aprendizaje (19 al 23-dic, capturas del owner): ~3.700 mensajes mirados, 462 respuestas para aprobar,
solo 4 aprobadas solas (los agentes contestan casi todo con frases de un caso puntual o "le facilito los datos": no hay mucho
"general" para aprender), ~60% de los mensajes va a una persona, 0 enviados al cliente. La comparación mostró dos fallas:
"Gane 15%" ⇒ la IA felicitaba y pedía que le cuente más; "El.10 de la ruleta!!!" ⇒ "fuera de tema". En los dos el agente
acreditó. Cambio: `COMPLAINT_RE` suma el reclamo de un premio / bono / % / ruleta (⇒ persona, sin gastar IA) y el prompt lo dice
explícito ("no lo felicites"). Test: `node scripts/test-support-bot.js` (146 OK). Solo `src/services/supportBot.js`.
Sin revisar todavía: qué son los "errores" del día (2 a 27) — pedirle al owner la comparación filtrada por errores.

## #260f — Soporte con IA: revisión final antes de "Responder" + leer varios mensajes juntos (2026-12-23)

Auditor independiente sobre el camino de modo Responder (nunca revisado desde 714e478). Corregido:
- **Varios mensajes seguidos se leen juntos** (pedido del owner: "si un cliente envía 2, 3 mensajes juntos que junte los 3"): antes las
  decisiones sin IA miraban solo el último ("quiero retirar" + "cbu?" mandaba el CBU de carga).
- CBU: pasar SU alias ("alias juan.mp", "cbu mio") ya no dispara el envío; `cbuBlocked` frena también el `send_cbu` de la IA.
- Lo aprobado a mano no sale literal si el cliente agrega plata / "no" / más de una palabra.
- `COMPLAINT_RE`: huecos ("no se acreditó", "y mi carga?", "cuando pagan", "transferí"…) y menos falsos positivos ("salió el sol").
- Promesas en lo que escribe la IA ⇒ no sale, pasa a persona. La IA ya no ve ninguna cuenta en la charla.
- `payoutOpen` cualquier retiro abierto; CBU fuera del tope de respuestas; carrera al cerrar; `admin_typing` sin `support-bot`.
- "Errores" del panel: eran fallos de la IA sin reintento (429 / red) y respuestas vacías ante un "ok". Ahora un reintento y lo vacío no cuenta.
Sin hacer (bajo): el bot no sabe si un agente está TIPEANDO (puede contestar mientras escribe); `textIsSafe` toma "ok.dale" como link.
Tests: `node scripts/test-support-bot.js` (158 OK). No toca `platform.js`.

## #260g — Soporte con IA: ajustes de la segunda revisión del #260f (2026-12-23)

Segundo auditor sobre el diff del #260f: ningún hallazgo ALTO (todo fallaba hacia "lo atiende una persona" o silencio). Corregido:
`cbuBlocked` con regla propia y angosta (`CBU_BLOCK_RE`: un "no", un monto o "mercado pago" ya no frenan el CBU que pide la IA);
el reclamo se mira en el conjunto Y en cada mensaje (un saludo adelante tapaba "mi retiro?"); `PROMISE_RE` ya no frena respuestas
informativas ("se acredita en 5 minutos") y suma "ya te lo acreditan / hoy te lo pagan"; `COMPLAINT_RE` deja pasar preguntas
generales ("cuando pagan los retiros", "como me pagan los referidos"); `_sbHistory` tapa solo el número largo (no el mensaje
entero); la pregunta que se guarda para APRENDER vuelve a ser el último mensaje (el conjunto es solo para decidir); sin reintento
ante un timeout; Probar aplica `cbuBlocked`. Estos ajustes NO tuvieron una tercera auditoría (sí tests: 162 OK).

## #260h — Soporte con IA: "para cargara??" era tomado como reclamo (2026-12-23)

Captura del owner en Probar: "para cargara??" ⇒ "Reclamo → persona" y "quiero cargar" ⇒ CBU (mismo pedido). Causa: la regla "termina
en ??" de `COMPLAINT_RE`. Ahora "??" solo es reclamo si va solo o tras un saludo ("hola??"). Y `wantsCbu` reconoce como frase
entera "para cargar", "kiero cargar", "me cargas" (con saludo y errores de tipeo de una letra). Test: 163 OK. Solo `supportBot.js`.

## #260i — Soporte con IA: dos niveles de reclamo; lo dudoso lo decide la IA (2026-12-23)

Pedido del owner: "no te quiero pasar cada detalle para que lo corrijas… tiene que saber resolver solo". El problema de fondo eran
las listas de frases (regex) decidiendo ANTES que la IA: cada variante con un error de tipeo caía mal. Cambio de diseño:
`HARD_COMPLAINT_RE` (reclamo / plata sin duda ⇒ persona sin IA) y `SOFT_COMPLAINT_RE` (dudoso: "no puedo…", "cuánto tarda",
"reclamar", "error", "??"…) ⇒ va a la IA con un aviso en los datos del cliente; con un dudoso el bot contesta pero NO cierra el
chat. `isComplaint` sigue siendo los dos juntos (cinturones de lo aprendido / CBU sin IA); `cbuBlocked` usa solo el fuerte.
Las listas quedan como cinturón de seguridad, no como el que entiende. Sin auditoría independiente (sí tests: 166 OK).

## #260j — Soporte con IA: la lista del panel abre en "Lo que aprendió solo" (2026-12-23)

El owner creía que tenía que aprobar a mano las pendientes ("por qué debería presionar aceptar yo?"). La lista de 🧠 Respuestas
aprendidas ahora abre en "✅ Lo que aprendió solo"; las pendientes pasan a llamarse "No aprendidas (no las usa; no hace falta
tocarlas)" y el texto de ayuda lo explica. Solo panel (`index.html`, `admin.js`, SW v127).

## #260k — Soporte con IA: modo PROPONER (el agente aprueba cada mensaje) (2026-12-23)

Pedido del owner: antes de que responda solo, que "salte el mensaje que enviaría la IA y el agente dé el ok o no"; activable
ya, sin afectar la velocidad. Tercer modo `suggest` entre Aprendizaje y Responder: al agente le aparece en el chat la respuesta
sugerida con Enviar / Editar / Descartar (el CBU, como "mandarle los datos": Enviar = botón CBU). Nada le llega al cliente sin el
clic. Sale con el nombre del agente por el camino de siempre. Columnas nuevas en la tabla: sugeridas, enviadas tal cual (%),
editadas, no usadas — ese % es la medida para pasar a Responder. Auditor independiente: ningún hallazgo alto; corregido: lo
enviado tal cual NO se aprende (era la IA aprobando su propio texto con un clic), reingreso a la sala del chat al reconectar,
try/catch en el envío, confirmación si había texto a medio escribir, el CBU se anota recién si salió, no sugiere con plata
pendiente. Sin costo extra: el bot ya miraba cada mensaje en aprendizaje; 2 consultas chicas por sugerencia y 1 por apertura de
chat (ninguna si el modo no es Proponer, salvo un GET cada 5 min que no toca la base). Tests 175 OK. SW v128. No toca plata.
Sabido y sin hacer: una sugerencia que se oculta sola (cambió de chat, llegó otro mensaje) no se cuenta en "no usadas".

## #260l / #260m — modo PROPONER: aviso cuando se lo deja al agente, reclamos, cierre al aceptar, y UN solo envío (2026-12-23)

Pedidos del owner tras prender Proponer: (1) "no aparece en todas… que si deja al agente aparezca que deja al agente, y que se
guarde ese contexto como responder en ese caso"; (2) "cuando se pone aceptar un chat de IA, que se cierre el chat automático".
**Incidente en producción (23/12 19:01):** tres agentes con el mismo chat abierto tocaron Enviar en la misma sugerencia y el CBU
le salió tres veces al cliente (el #260k anotaba DESPUÉS de enviar y no borraba la barra de los otros paneles).
- #260m: la sugerencia se RECLAMA en el servidor antes de enviar (uno solo gana, chequeo de vigencia) y `sb_suggestion_done`
  la borra de los demás; también al contestar a mano o con el botón CBU.
- #260l: la barra aparece siempre (sugerencia o motivo); en un reclamo, solo en Proponer, la IA propone el primer paso; de los
  reclamos se aprende marcado `sensitive` (solo para proponer; cinturón propio); cierre automático al enviar tal cual.
- Auditoría del #260l: A1 (un reclamo se mezclaba con una consulta común parecida y podía terminar de ejemplo en modo responder)
  y A2 (el cinturón dejaba pasar resultados con verbo conjugado) corregidos, más M1–M4 y B1–B5.
Tests 180 OK. SW v131. No toca plata ni `platform.js`.
Auditoría del #260m (tercera del día): sin hallazgos altos; el envío triple por la barra quedó cerrado en el servidor. Corregido
del panel: si la reserva falla por red no se culpa a "otro agente" (la barra queda para reintentar), y si la sugerencia se reservó
pero el mensaje no salió, el agente recibe un aviso. SW v132. Sabido: el botón "Enviar CBU" de siempre no tiene freno entre
agentes (ya era así); un panel con el JS viejo en caché envía primero — los agentes tienen que recargar antes de prender Proponer.

## #261 — Botón "Enviar CBU" del panel: freno de 20 s entre agentes (2026-12-23)

A pedido del owner tras el incidente del 23/12 (tres agentes le mandaron el CBU al mismo cliente). `POST /api/admin/send-cbu`
reserva en `ChatStatus.cbuSentAt / cbuSentBy` (escritura condicional, vale entre instancias): si otro agente —o el mismo con
doble clic— lo mandó hace menos de `CBU_AGENT_GAP_MS` (20 s), contesta `skipped:true` y no manda nada; el panel muestra "ya se
lo mandó X hace unos segundos". Sin fila de ChatStatus o si la reserva falla, se manda como siempre. No cambia QUÉ CBU se manda
(`_cbuForUser`). El botón CBU del CLIENTE y el bot no se tocan. SW v133. Sin auditoría independiente (cambio chico; tests
`test-dni-cbu.js` 418 OK, `test-support-bot.js` 180 OK).

## #260n — modo PROPONER: sugiere también con un comprobante / retiro pendiente (2026-12-24)

Video del owner (primeras horas en Proponer): 24/12 → 58 mensajes, 46 "a una persona", 1 IA; casi todo decía "tiene un
comprobante o un retiro pendiente" (hasta un "Gracias" o un "Ok"). El freno del #260l era demasiado ancho para este modo: casi
todo cliente activo tiene algo pendiente. Ahora en Proponer se sugiere igual (decide el agente), con el aviso "Ojo: tiene un
comprobante o un retiro pendiente" y sin cierre automático. En Responder el freno sigue como estaba (el bot no se mete) — OJO:
con esos números, en Responder el bot se quedaría callado en la mayoría de los chats; hay que afinar ese freno (ventanas de
`pendingReceipts` 24 h y `anyOpenPayout` sin límite) ANTES de pasar a Responder. Dato del video: enviadas tal cual 55–56%.

## #260o — "tiene algo pendiente" solo si de verdad espera; el CBU se manda siempre que lo piden (2026-12-24)

Captura del owner: cliente con comprobante cargado solo a las 01:14 que a las 01:21 escribe "Cargame" ⇒ el bot decía "tiene un
comprobante o un retiro pendiente". Estaba mal: contaba la imagen de los últimos 30 min aunque ya se hubiera acreditado.
- `_sbUserFacts`: una imagen / un comprobante solo cuentan si son POSTERIORES a la última carga acreditada; retiro sin terminar =
  solo de los últimos 3 días (antes: en revisión sin límite, fallado 14 días).
- Owner: "si tiene un retiro pendiente, ¿por qué pediría CBU?" ⇒ en RESPONDER el pedido de CBU (`wantsCbu`) va ANTES de los frenos
  de plata pendiente: se manda siempre (no si reclama, habla de un retiro o de su cuenta). Cambia la regla anterior del gotcha.
- "Cargame" a secas (`isLoadAsk`): sin nada pendiente = pide el CBU; con un comprobante esperando = quiere que se lo acrediten ⇒ persona.
Tests 184 OK. Sin auditoría independiente.

## #260p — el bot limpia los pedidos de retiro de más de 3 días cuando el cliente escribe (2026-12-24)

Pedido del owner: "que limpie si aparece y ve que hay un retiro de hace 3 días; los demás que queden, a la larga se limpian todos".
`_sbCleanOldPayouts` (bloque #260, sin await, corre en cualquier modo con la llave `supportBot` prendida): descarta SOLO pedidos
sin plata en juego (en revisión, flujo que descuenta al confirmar y sin descuento hecho, nunca enviados a un banco). Mismo
resultado que el botón "Descartar" (`cancelled` / `dismissed`, sin devolución ni aviso al cliente) + nota interna en el chat.
NO toca: retiros pagándose, fallados, en VERIFICANDO, con fichas ya descontadas o con un envío anotado (ahí puede haber plata:
los resuelve una persona; el bot igual los ignora pasados los 3 días). Tests 187 OK. Sin auditoría independiente.

## #260q — modo PROPONER: la sugerencia de CBU enviada también cierra el chat (2026-12-24)

Pedido del owner. `sugClose` ahora vale también para `kind:'cbu'` (mismas condiciones: tilde "Cerrar el chat", chat abierto, nada
pendiente para una persona). El panel, tras un `sendCBU()` exitoso, cierra a los 2,5 s con `closeChat()` del agente que confirmó
(la nota "Chat cerrado por: <agente>" sale de ahí); si el cliente escribe antes o el agente cambia de chat, no cierra. SW v134.

## #260r — el bot arma SOLO su manual leyendo a los agentes (2026-12-24)

Owner (video del 24/12 + "quiero que aprenda solo y se arme su contexto solo, ya lo hablamos 40 veces… en una semana tiene que ser
experto sin que yo diga nada"). Números de ese día en PROPONER: 502 mensajes, 273 a una persona, 333 sugeridas, 129 enviadas tal cual
(39%, y muchas eran solo "dame un momento"). Por qué no aprendía: lo hacía de a UNA respuesta suelta y el filtro (`autoBeltOk`)
descarta casi todo lo que dice un agente (4 aprobadas solas en 5 días). No sabía los bonos, la carga mínima ni qué hacer con
"no me deja transferir".
- **Manual propio** (`supportBot.buildManual` + `_sbManualRun`, `Config['supportbotmanual']`): cada 10 min mira si hay charlas nuevas
  con respuesta de un agente (300 por pasada; la primera vez, la última semana) y la IA REESCRIBE su manual: `general` (datos, promos
  vigentes, cómo contesta el equipo) y `sensitive` (primer paso de un reclamo). Ese manual viaja a la IA que contesta. Nadie lo carga
  ni lo aprueba. Si los agentes se contradicen vale lo más repetido en lo NUEVO (una promo que termina se corrige sola).
- Va con la tilde que el owner ya prendió ("Aprobar solo lo aprendido"); sin ella no se arma ni se usa. `sensitive` solo en PROPONER.
- Cinturones: las respuestas con una cuenta se tapan antes de que la IA las lea; cada línea pasa `textIsSafe` (sin CBU, alias,
  links, teléfonos, @); un armado que achica el manual a menos del 60% se descarta; lo enviado tal cual desde una sugerencia no
  enseña; un armado a la vez entre instancias; si la base no deja leer el manual, no se arma.
- Panel: tarjeta "📖 Lo que aprendió solo (su manual)" (verlo, "leer ahora", "empezar de cero"). SW v135.
- De paso: las aprobadas solas del #260c (antes del #260d) no llevaban `auto` y salían LITERALES como si las hubiera aprobado una
  persona ("Pasame solo cbu" ⇒ "envíenos su comprobante"): el tick las marca `auto:true` (quedan solo de referencia).
- Tests 206 OK. **Sin auditoría independiente** y sin probar contra la IA real: mirar el primer manual que arme antes de pasar a
  RESPONDER. No toca plata ni `platform.js`.
- **Lo que esto NO arregla (siguiente paso, es código y no aprendizaje):** el bot no ve el estado real de una carga / un retiro
  (solo "tiene algo pendiente"), así que ante "¿y mi carga?" sigue proponiendo "dame un momento". En el video también: marca
  "Gracias" / "?" / un cliente enojado como "Fuera de tema" (en RESPONDER lo dejaría 12 h sin respuesta) y manda el CBU ante
  "tengo un regalo de 10.000, ¿me lo cargás?". NO pasar a RESPONDER sin corregir eso.

## #260s — el manual del bot verifica cada dato entre VARIOS chats y lo temporal vence solo (2026-12-24)

Owner, apenas vio el #260r: "que analice varios chats; si varios clientes reclaman algo de 5000 de fueguito, que lo compare con
varios chats, que no tome el primer chat como real, que vaya recolectando y verificando constantemente la fuente; hay cosas
temporales que duran unos días". En el #260r eso era solo una indicación a la IA (ella reescribía el manual entero). Ahora es una
regla del CÓDIGO.
- El manual pasa a ser una lista de DATOS con sus pruebas: `Config['supportbotmanual'].items = [{ id, text, kind, temp, clients[],
  agents[], first, last }]`. La IA (`buildManual`) ya no escribe el manual: solo devuelve `confirm` / `contradict` / `add` citando
  los NÚMEROS de las charlas. Las cuentas las hace `supportBot.manualApply`.
- **Se usa recién con 3 clientes distintos** (`MANUAL_MIN_CLIENTS`; el mismo cliente en varios chats cuenta una vez). Antes queda
  "en observación" y sigue juntando pruebas entre pasadas. Un dato sin una charla real que lo respalde no entra.
- **Se vuelve a verificar en cada pasada:** si en lo nuevo lo contradicen 2 o más clientes y son más que los que lo apoyan, se cae.
- **Lo temporal vence solo:** un dato `temp` (promo, bono, regalo, falla) sin aparecer 3 días deja de usarse; lo estable, a los 30;
  lo que nunca juntó pruebas, a los 7. La vigencia se mira en cada uso (`manualUsable`), no solo al armar.
- Lo que dice un CLIENTE no es fuente ("me dijeron que hay un bono de 5000"): solo lo que contesta el agente.
- Panel: la tarjeta muestra "Confirmado" (⏳ = temporal), y "En observación (2 de 3)". SW v136. Un manual con la forma del #260r se
  descarta y se rearma releyendo la semana. Tests 218 OK. Auditoría independiente: ver abajo si quedó anotada.

## #260t — el bot VE si una carga entró / un retiro salió + los 3 errores del video + auditoría del manual (2026-12-24)

Owner: "sí, hacé lo pendiente: que el bot pueda ver si una carga entró o un retiro salió y los 3 errores del video".
- **Estado real de la plata** (`_sbUserFacts` → `uf.money`, solo LECTURA): cargas acreditadas de 3 días (`Transaction` deposit),
  comprobantes que siguen esperando y retiros de 7 días (`PendingPayout`, con `paidAt`). Viaja a la IA como "ESTADO DE SU PLATA"
  (`moneyLines`). El pedido ahora dice: si figura ACREDITADA / PAGADO, decíselo con el dato; si figura esperando / en revisión,
  decí el estado y pasalo; si no figura o no coincide, persona. Un envío sin respuesta del banco (#221) nunca va como fallado ni pagado.
- Cinturón: "ya figura acreditada / pagado" solo sale si los datos lo respaldan y todo monto nombrado coincide (`stateBacked`);
  si no, se frena como antes (`replyPromises`). Si la lectura falla (`money:null`) no afirma nada.
- **RESPONDER — única excepción a "reclamo ⇒ persona" (pedida por el owner):** un reclamo con una carga acreditada en las últimas
  3 h o un retiro pagado en el último día, y nada pendiente, lo contesta la IA con ese dato y el chat NO se cierra. Estafa / premio /
  bono / "quiero una persona" siguen yendo directo a una persona.
- **Error 1 (fuera de tema):** `ignoreNotAllowed` — un "gracias" / "ok" no se ignora ni se contesta; un "?", un mensaje corto, un
  cliente enojado o algo de plata ⇒ persona. Y en RESPONDER se silencia recién a la SEGUNDA vez en el día.
- **Error 2 (CBU cuando no va):** regalo / bono / premio / fueguito / ruleta / reembolso frenan el CBU (`WANTS_CBU_NO_RE`,
  `CBU_BLOCK_RE`); si la IA pide mandarlo y el cliente no habló de cargar ni de una cuenta (`cbuAskLike`: "Por favor", "Mail mail") no se manda.
- **Error 3 (PDF):** el pedido dice que por el chat solo van fotos / capturas / videos.
- **Auditoría independiente del #260r/#260s (hecha; 10 hallazgos, todos corregidos):** (1) líneas que DICEN una cuenta / titular /
  clave / otro canal sin dos puntos ya no entran, y toda respuesta de agente que nombra una cuenta llega tapada; (2) un cliente ya
  no puede imitar "AGENTE contestó" (se sacan `|` y las etiquetas) y una charla solo prueba un dato si lo que dijo el agente ahí
  comparte palabras con el dato; (3) las contradicciones se acumulan 7 días entre pasadas y un dato discutido pasa a temporal;
  (4) `sensitive` lo decide el código (`manualIsSensitive`); (5) red / 429 / 5xx no cuentan para saltear la tanda (+1 reintento);
  (6) guardar estricto (`_sbManualSave`); (7) "borrar" toma el candado; (8) índice `agentAt`; (9) respeta el tope diario (80%) y
  "leer ahora" corre de fondo; (10) una sugerencia enviada (con o sin agregado) no es prueba.
- Tests 246 OK. SW v137. **#260t todavía sin auditoría independiente** y nada de esto probado contra la IA real: seguir en PROPONER.

## #260u — el bot no silencia a NADIE; la excepción de "carga acreditada" se achica a 30 minutos (2026-12-24)

- Owner: "que no silencie a nadie aunque spamee; hay que entender el enojo de la gente si pierde". Se quitó el silencio entero:
  `sbMuteUntil` ya no se escribe ni se mira (los silenciados de antes vuelven a ser atendidos), se sacó la nota "dejó de
  contestarle" y la opción "Deja de contestar a quien molesta (horas)" del panel (`muteHours` queda en la config, sin uso). Un
  mensaje fuera de tema recibe, como mucho, una frase de cierre; el chat sigue abierto. SW v138.
- El owner no entendía la excepción del #260t y marcó un caso real: carga acreditada hace 2 h, transfiere de nuevo y reclama ⇒ el
  bot le habría nombrado la carga VIEJA. Ahora la excepción vale solo con una carga acreditada en los últimos **30 minutos** (retiro
  pagado: último día) y el pedido aclara que no confunda cargas y que no nombre cargas anteriores si el cliente no reclama por plata.
- Tests 247 OK. Sin auditoría independiente del #260t / #260u.

## #260v — auditoría independiente del #260t / #260u: 13 hallazgos corregidos (2026-12-24)

Pedida por el owner. Lo grave y lo importante:
1. **GRAVE:** el freno "solo afirma si los datos lo respaldan" se aplicaba solo a las frases que ya cazaba `replyPromises`; "ya figura
   acreditada", "entró hace 10 minutos", "ya salió", "figura pagado" salían SIN ningún dato detrás (incluido el ejemplo del propio
   pedido). Ahora toda frase que afirma algo de plata (`statesMoney`) pasa por `stateBacked`, que además compara montos con o sin
   "$" y "5 mil". Sin dato ⇒ no sale ⇒ persona.
2. Dos transferencias con dos comprobantes y una sola acreditada: el segundo quedaba invisible y el bot podía decir "ya entró".
   Ahora, si en la última hora hay más comprobantes que cargas acreditadas (`money.unmatched`), no hay excepción ⇒ persona.
3. Una devolución de retiro rechazado (`Transaction` deposit con `metadata.source:'payout_refund'`) figuraba como "carga
   acreditada": excluida de las tres lecturas.
4. La excepción de RESPONDER dejaba pasar reclamos de premio / fueguito / reembolso / ruleta (y con tilde no frenaba "gané",
   "robó"): ahora normaliza, excluye todo eso + "la otra" / "menos" / "falta", y exige que reclame por ESO (carga fresca solo si
   habla de una carga; retiro pagado solo si habla de un retiro). Ya no agrega la nota "puede ser un reclamo" (`stateEx`).
- Además: cuentas con mayúsculas / minúsculas / letras+números ya no entran al manual; un retiro descartado (`paidVia:'dismissed'`)
  no se informa como "rechazado"; `cbuAskLike` acepta pedidos mal escritos ("kiero cragar", "a donde te mando la plata",
  "pasamelo"); el que QUIERE CARGAR y nombra un bono recibe el CBU (solo se frena el que pide que le carguen el regalo); un cliente
  que insulta va siempre a una persona y "gracias genia" cuenta como un gracias; fuera de tema sin frase ⇒ nota a una persona (no
  gasta IA en cada mensaje); una sola contradicción ya no vuelve temporal un dato.
- Sin corregir (anotado): "sí por favor" como respuesta a un ofrecimiento del bot no manda el CBU (lo ve una persona).
- Tests 260 OK. Estas correcciones NO tuvieron una segunda auditoría. Seguir en PROPONER.

## #260w — "sí por favor" manda el CBU si se lo ofrecieron; "no me acreditó" se contesta mirando la charla (2026-12-24)

- Owner: "corregí lo del sí por favor también". Si la IA pide mandar el CBU y el cliente solo dijo un sí corto (`isYes`), se manda
  cuando lo último que se le escribió (bot o agente, hasta 30 min) le OFRECÍA los datos (`_sbOfferedData`: una pregunta que nombra
  datos / CBU / cargar). Si ese último mensaje ya era el CBU o traía una cuenta, no se reenvía. "Por favor" sin ofrecimiento sigue sin mandar nada.
- Owner: "en una queja de no me acreditó, que revise el último chat si ya se le acreditó, que vea el contexto y responda en base
  a eso; si no ve nada, ahí sí que intervenga una persona". `uf.money` suma `lastImageMin` (su último comprobante / imagen de 24 h)
  y `afterImage` (la carga acreditada DESPUÉS de esa imagen). La excepción de RESPONDER ya no depende de los 30 minutos cuando hay
  un comprobante en la charla: vale si hay una carga posterior a ese comprobante (aunque hayan pasado horas); si la única carga es
  anterior, o no hay nada, persona. Sin comprobante en la charla sigue la regla de 30 minutos. La IA recibe la línea "su último
  comprobante lo mandó hace X y DESPUÉS se le acreditó $Y" y la orden de mirar la charla.
- Siguen valiendo los frenos del #260v (dos comprobantes y una sola carga, premios / "la otra", monto que coincida).
- Tests 267 OK. Sin auditoría independiente de este cambio. Seguir en PROPONER.

## #260x — control de aceptar / editar / rechazar, aprender de la reacción del cliente, varios mensajes juntos (2026-12-24)

Owner: "si un agente pone aceptar, que ponga que fue respondido por la IA todo interno y quién apretó aceptar; el cliente ve que
respondió la persona. Lo mismo si se rechaza: que muestre qué respuesta daba, que quede en la lista… y que después aprenda con lo
que le responde el cliente. Y a veces de 3 cosas que dijo el cliente juntas toma sola la última y no entiende nada."
- **Nota interna** al resolver una sugerencia (`/suggestion/:id/resolve`): "🤖 Respuesta de la IA, ACEPTADA y enviada por X: «…»" /
  "La IA proponía «…». X la EDITÓ y envió «…»" / "X la RECHAZÓ" / "X no la usó y contestó otra cosa". `adminOnly` (el cliente no la
  ve; a él el mensaje le figura del agente, como ya era: sale por el camino normal del agente). Los números largos van como `[cuenta]`.
- **Lista del panel** (Comparación): columnas nuevas "Qué hizo el agente" (aceptó / editó / rechazó, quién, qué proponía la IA, qué
  envió) y "Después el cliente" (🟢 conforme / 🔴 no conforme). SW v139.
- **Aprende de la reacción:** `_sbNoteClientAfter` anota en la fila (`clientAfter`, `afterKind` ok / bad / other, una vez, hasta
  30 min) lo primero que escribe el cliente después de la respuesta. El manual lo lee: una respuesta ACEPTADA cuenta como prueba
  SOLO si el cliente quedó conforme (antes una aceptada nunca enseñaba); un RECHAZO / EDICIÓN le indica a la IA del manual que
  contradiga el dato que llevó a esa respuesta; "[NO conforme]" = esa respuesta no resolvió, no es prueba.
  **Cambia la regla del #260k** ("lo enviado tal cual no se aprende"): ahora sí, con esa condición, por pedido del owner.
- **Varios mensajes juntos:** la fila guarda TODO lo que escribió junto (antes solo el último: de ahí aprendía y eso veía el
  manual); la ventana para juntar pasa de 5 a 15 min y de 5 a 8 mensajes; el pedido le dice a la IA que son un solo pedido y se le
  avisa cuántos mandó (`joined`).
- Tests 277 OK. Sin auditoría independiente de #260w / #260x. Seguir en PROPONER.

## #260y — memoria de casos + temas dominados: el camino a que conteste sola (2026-12-24)

Owner: "quiero que funcione como la IA en sí, que aprenda en base a lo que ve y vaya mejorando; que se maneje al 99% la IA y lo
que no sepa, ahí sí una persona; quiero reducir personal. Ahora al principio que le pregunte al agente, pero que sirva para
aprender al extremo." Y: "la auditoría se hace siempre, ¿por qué me preguntás?" (regla nueva en CLAUDE.md: auditar siempre, sin preguntar).
- **Memoria de casos** (`_sbCases`, 14 días de `SupportBotLog`, memoria 3 min → `supportBot.caseExamples`): en PROPONER la IA recibe
  como ejemplos los casos PARECIDOS que ya contestaron los agentes (de 2 o más clientes, sin cuentas, sin cliente disconforme).
  Aprende desde el primer día, sin esperar a que el manual confirme un dato con 3 clientes.
- **Temas dominados** (`supportBot.mastered`): un tipo de pregunta está dominado cuando los agentes ACEPTARON la propuesta tal cual
  5 o más veces (3 o más clientes distintos), NINGUNA editada / rechazada / reemplazada en 14 días y casi ningún cliente disconforme;
  para una respuesta escrita, además se parece a las aceptadas. Lo deciden los clics de los agentes, no la IA.
- **Contestar sola en PROPONER** (tilde nueva `autoSolo`, "Que conteste SOLA lo que ya domina", APAGADA de fábrica): con la tilde,
  un tema dominado sale sin esperar al agente (respuesta o CBU), con nota interna "🤖 La IA contestó SOLA…", fila `sugStatus:'solo'`
  y contador `solo` (columna "Contestó sola"). Nunca con reclamo, plata pendiente, chat fuera de Abiertos, algo esperando a una
  persona o un agente que escribió en los últimos 10 min. Se sigue midiendo: si un cliente queda disconforme o un agente corrige una
  parecida, deja de estar dominado y vuelve a pedir confirmación. Como las aceptadas por agentes vencen a los 14 días, cada tema se
  vuelve a confirmar con agentes cada tanto.
- Tests 288 OK. SW v140. Auditoría independiente: se lanza al terminar la del #260w/#260x.

## #260z — correcciones de las dos auditorías (#260w/#260x y #260y) (2026-12-24)

**Auditoría #260w/#260x (12 hallazgos):**
- `afterKind`: primero lo malo ("gracias pero no me llegó", "listo ya transferí y no aparece", "no gracias" ya no cuentan como cliente conforme).
- `statesMoney` rehecho por CLÁUSULAS (`_assertClauses`): ya no frena respuestas comunes ("notificaciones apagadas", "una vez cargado
  el saldo", una pregunta) ni los estados PENDIENTES que sí se pueden decir ("todavía no se acreditó"); y ahora sí caza "ya te llegó",
  "ya entraron", "ya fue enviado", "ya cobraste", "te lo acreditan en un rato", "mañana te lo pagan", "te devolvemos".
- `stateBacked`: no respalda montos que no puede comparar (10k, lucas, "diez mil"), números de 3 cifras, mezclar carga con retiro,
  sumar un regalo, cargas de más de 24 h, ni nada si `money.unmatched`.
- La carga "posterior al comprobante" vale solo si es de las últimas 6 h; "más comprobantes que cargas" se cuenta en 6 h.
- Nota de "editar": al tomarla dice "la tomó para EDITARLA"; lo que el agente envía después queda en `sugText` y en otra nota
  (`_sbOnAgentMessage`). "Editar" sin cambiar nada ya no cuenta como respuesta propia. La reacción del cliente se anota solo en la
  ÚLTIMA fila respondida y desde que la respuesta salió. El manual lee las charlas con 35 min de espera (para tener esa reacción).
- La pregunta guardada = mensajes juntos SIN los saludos sueltos y sin cortar el final. `_sbOfferedData` exige un ofrecimiento de
  verdad ("¿te paso los datos?"); `isYes` y `cbuAskLike` más angostos. Fuera de tema sin frase: no hace nada (ni pase ni pausa).
**Auditoría #260y (10 hallazgos; con la tilde apagada no había nada grave):**
- `mastered` estricto: la pregunta tiene que decir LO MISMO (`_sameAsk`: 2+ palabras en común, a lo sumo una de más y nunca "no",
  un número o una palabra de plata; mismos números) y la respuesta también (`_sameAnswer`: parecido ≥ 0,8, mismo "no", mismos
  números). Solo cuentan las últimas 8 resueltas por un agente (todas aceptadas, 5+, 3 clientes); las que contestó sola no suman.
- Contestar sola: respeta `pauseHours` (una persona escribió) y `aiMaxReplies`, y como mucho una respuesta sola cada 10 min por
  cliente. Si un agente escribe después de una respuesta sola, la fila pasa a `corrected` y el tema deja de estar dominado.
- `caseExamples`: fuera reclamos, casos puntuales ("ya te lo cargué"), promesas, frases de espera, números de 6+ cifras (DNI).
- La nota "contestó SOLA" del CBU sale recién cuando de verdad salió. `_sbCases`: 1500 filas, `maxTimeMS`, tokens en memoria.
- Tests 310 OK. SW v141. Se lanza la auditoría de estas correcciones (regla: siempre).

## #260z2 — correcciones de la auditoría del #260z (2026-12-24)

La auditoría del #260z midió dos problemas graves: 49 de 124 frases del tipo "ya te pagaron / ya te cargaron / listo, ya está"
pasaban sin datos, y "tema dominado" casi no se alcanzaba (o se rompía en el primer uso).
- **Afirmaciones de plata** (`_assertScan`): se sumaron las formas que faltaban (pagaron / pagamos / cargaron / acreditamos /
  transferimos / abonó / se procesó / fue realizado / "entró perfecto" / "tu carga está ok"). La negación o el condicional solo
  descartan si están ANTES del verbo y cerca (`NEG_NEAR_RE`, 25 caracteres); "no te preocupes / sin problema" no cuentan como
  negación. "Ya está / ya lo tenés / listo / hecho" a secas (`ASSERT_BARE_RE`) cuentan solo si el cliente venía reclamando o
  diciendo que ya transfirió (por eso `statesMoney` y `stateBacked` reciben el texto del cliente).
- `stateBacked`: si la respuesta nombra un retiro / pago y no hay ninguno pagado, no sale (aunque haya una carga real). Los montos
  se controlan solo en las frases que afirman (un "podés cargar de nuevo desde $1.500" ya no frena).
- **Dominado alcanzable:** una aceptada con OTRA redacción ya no resta (`_answerRel`: `same` suma, `conflict` — otro "no" u otros
  números — resta, `other` se saltea); parecido de respuesta 0,6; `_sameAsk` ignora palabras de relleno ("cuál", "puedo", "quiero")
  y distingue "cómo" de "cuándo". CBU: misma frase exacta, sin mirar el monto.
- `afterKind`: una reacción normal ("ya transferí", "ok voy a probar", "ah ok", 👍) es conforme; otra pregunta es `other`, no `bad`.
- `corrected` solo si el cliente NO escribió nada después de la respuesta sola (antes, el "listo, cargado" del agente tras el
  comprobante rompía el dominio del CBU). Una fila `corrected` no entra al manual como respuesta de agente.
- Contestar sola: "persona atendiendo" = 15 min (con `pauseHours` no contestaba nunca en PROPONER); si una persona escribió dentro
  de `pauseHours`, contesta pero no cierra el chat. El CBU enviado no cuenta para el freno de 10 min.
- Menores: `HARD_COMPLAINT_RE` tomaba "probar" como "robar"; `isYes`, `_sbOfferedData`, `caseExamples` ("botón CBU", montos de 6 cifras).
- Tests 321 OK. Sin cambios en el panel (SW sigue v141).

## #260z3 — correcciones de la auditoría del #260z2: cambio de ENFOQUE del freno de plata (2026-12-24)

La auditoría del #260z2 midió con frases nuevas que 42–49% de las afirmaciones "ya entró / ya se pagó" seguían pasando: listar
frases no generaliza. Se cambió el enfoque a TRES capas:
1. **La IA lo declara** (`money_claim` en el esquema: none / deposit / payout / both / future). Si declara que afirma algo de plata,
   la respuesta sale solo si `stateBacked` lo respalda con datos reales (aunque el texto no lo delate).
2. **Detector por raíz + tiempo verbal** (`_clauseClaims`, `_C_RULES`): raíz del verbo (acredit / carg / pag / transfer / … y
   genéricos como envi / mand / pas / lleg / entr / sal, que necesitan contexto de plata) + pretérito / participio con auxiliar /
   "ya + estado" / "acabo de" / "debe estar". Negación solo si está pegada al verbo (`_negBefore`); "sí / no + vocativo + ya…" es
   respuesta, no negación; condicional o frase general descartan solo si la cláusula no trae "ya / recién".
3. **"Ya está / ya lo tenés / listo / entró" a secas** (`ASSERT_BARE_RE`): cuenta si el cliente venía preguntando o reclamando por
   el ESTADO de su plata (`_ctxState`: "¿me cargaron?", "ya transferí", "cómo va mi retiro"), no en un "quiero cargar".
- Medido con 86 frases nuevas (las del auditor + 30 propias): 0 fugas con el cliente reclamando o preguntando por su plata; 5 con
  un cliente que dice "hola" (todas "ya está" a secas: las cubre la capa 1). Frenos de más: 1–2 de 70 respuestas normales.
- Se quitó la alternativa de `FUTURE_PROMISE_RE` que frenaba "se acredita en unos minutos" (regresión del #260z2).
- `stateBacked(reply, user, clientText, claim)`: cargas de las últimas 6 h (antes 24); si el CLIENTE pregunta por un retiro y no
  hay ninguno pagado, no respalda; controla todos los montos (salvo frases informativas "desde / mínimo"); "también / las dos /
  tus cargas" ⇒ no respalda.
- `stateEx` y `HARD_COMPLAINT_RE`: `rob[oae]` matcheaba "comprobante" (la excepción #260t nunca se usaba con "mandé el comprobante
  y no me acreditó"). Ahora `\brob(?!ot)\w*`; se sumaron ladr / afan / chore.
- `afterKind`: "ya transferí" es conforme solo A SECAS; con algo más ("…quiero mis fichas", "…dos veces") no.
- `mastered`: `_answerRel` — contradicción = otro "no / nunca / tampoco", palabra polar distinta de CADA lado (siempre / nunca,
  antes / después, día / semana), o números distintos EN ORDEN; número contra sin número = `other`. `_sameAsk` compara palabras de
  contenido (una de diferencia como mucho). CBU: sin saludo, cortesía ni monto.
- `corrected`: tampoco con una pregunta de seguimiento o un mensaje de ≤3 palabras del agente. `keepOpen` también si quedó una
  sugerencia abierta / vencida de ese cliente.
- **Límite conocido (dicho al owner):** "dominado" reconoce bien la misma pregunta con palabras parecidas; paráfrasis lejanas
  ("me olvidé la clave" / "cómo recupero la clave") todavía no. Próximo paso: que la IA devuelva un TEMA canónico por pregunta.
- Tests 332 OK.

## #252b — Carga a clientes conocidos: modo nuevo "ESPERAR EL COMPROBANTE" (2026-12-24)

Pedido del owner: con "cargar de verdad" la carga llega antes de que el cliente mande el comprobante; lo manda igual, la foto tapa
el aviso y se queda esperando. Quiere usar el reconocimiento de otra forma: esperar el comprobante y, si lo manda mal (no se lee) o
manda uno viejo, cargarle igual la transferencia que ya está reconocida como suya.
- `Config['knownSender'].mode` suma `'receipt'` (⚡ Carga sin comprobante → "🧾 Esperar el comprobante"). Mismas reglas y frenos que
  `auto` (`_knownDecide`, `_knownStop`: tope, registro compartido, etc.); la llave `knownSender` sigue APAGADA de fábrica.
- En ese modo `_knownOne` NO carga: deja la transferencia `noReceipt.mode:'espera'` + nota interna. Se carga cuando ESE cliente
  manda una foto que sirva (`_knownImageQuery`): un comprobante que no encontró su transferencia, uno propio repetido (viejo), o
  una imagen que PARECE comprobante pero no se lee (`Comprobante.looksReceipt`). Nunca una foto cualquiera ni el comprobante de
  otro cliente. Ventana: foto desde 15 min antes de la transferencia hasta 2 h después.
- Disparadores: `_knownOnReceipt` (lo llama `analyzeComprobanteFromMessage` en los tres casos, y después de que el matcheo normal
  no cargó) y el ciclo `_knownTick` (foto mandada antes; reintento si la plataforma falló). Al disparar se revisa TODO de nuevo
  (`_knownFromWait`: `_knownDecide` + `_knownStop` + llave releída). Una foto dispara UNA transferencia (`Comprobante.knownUsedFor`,
  reserva atómica); con dos esperando, la del monto leído o la más vieja.
- La carga sigue siendo `chargeSource:'auto_known'` (no sirve de antecedente ni enseña DNI). Nota: "cliente conocido (…): mandó un
  comprobante que no se pudo leer o no era el de esta transferencia".
- Tests: `node scripts/test-shared-ledger.js` 151 OK (18 nuevos). SW v142.

## #260z4 — el estado de la plata lo escribe el CÓDIGO + segundo control (auditoría del #260z3) (2026-12-24)

La auditoría del #260z3 volvió a medir 35–48% de fugas del detector de texto con frases nuevas y concluyó que detectar frases no
generaliza. Además encontró dos fugas graves en `stateBacked`: una carga vieja (hasta 6 h) respaldaba un "ya entró" sobre una
transferencia NUEVA, y con `money_claim:'deposit'` salía cualquier texto. Cambios:
- **`moneyBacking(user, clientText)`**: lo único que respalda es la carga POSTERIOR al último comprobante (o, sin comprobante en la
  charla, de ≤ 30 min) y un retiro pagado; nada si el cliente habla de "otra / de nuevo / la segunda" o hay `unmatched`.
- **`moneyTemplate`**: si la respuesta afirma algo de plata y está respaldado, al cliente le llega la frase que arma el CÓDIGO con
  el monto y el tiempo de la base ("Tu carga de $X ya está acreditada, entró hace N minutos…"), no el texto libre de la IA.
- **`judgeMoney`** (segundo control, otra consulta corta a la IA con solo el mensaje del cliente y la respuesta): corre cuando la
  respuesta puede salir sin que la mire una persona (`judgeMoney:true` = modo RESPONDER, o PROPONER con la tilde de contestar sola)
  y el cliente venía hablando de su plata o la respuesta trae "ya / listo / hecho / saldo". Si dice que afirma algo y no hay dato,
  no sale. Cualquier falla del control cuenta como "afirma" (lado seguro). `r.moneyBy` dice qué capa frenó (ia / texto / control).
- `money_claim:'future'` ya no frena por sí solo (frenaba "las cargas se acreditan en minutos"): solo si el texto promete.
- Menores: corrección corta del agente a una respuesta sola ("No, es $3000") cuenta; `_polarDiff` por pares antónimos reales (las
  paráfrasis ya no dan conflicto); una aceptada con reacción no conforme no suma para "dominado"; `rob…` ya no toma "Roberto";
  `keepOpen` solo por sugerencias sin atender de la última media hora; menos frenos de más (sorteos, "semana pasada", "los que
  cargaron").
- Tests 343 OK. **Nada de esto se probó contra la IA real.**

## #252c — correcciones de la auditoría del #252b (2026-12-24)

La auditoría no encontró camino de pago doble ni de carga al cliente equivocado (todo pasa por el reclamo atómico de
`hgcashAutoCarga`). Corregido:
- `noReceipt.mode:'evaluando'` ya no queda colgada: `_knownFromWait` vuelve a 'espera' ante cualquier falla previa a la plataforma,
  y el ciclo retoma las de más de 5 min (seguro: antes de llamar a la plataforma pasa a 'auto').
- Un comprobante con `bankMatchStatus:'pending'` (el camino normal ya lo intentó y reintenta solo) no dispara el modo conocido
  (antes quemaba los 3 intentos en un minuto).
- Tras un resultado que no se reintenta, la foto se suelta; `manual_in_progress` / `shared_unavailable` vuelven a 'espera'. Un freno
  pasajero del registro compartido (`KNOWN_STOP_RETRY_RE`) deja 'espera' en vez de 'aviso' definitivo.
- Una foto = una transferencia también en el reintento (`_knownTakeImage` acepta `knownUsedFor` ∈ {null, esa transferencia}; el
  ciclo ya no la suelta). Una foto ANTERIOR a la última carga acreditada del cliente no dispara. Un repetido propio cuyo original
  iba a otra cuenta (`other_cbu` / `special_cbu`) tampoco (`_knownImageOk`).
- `_hgManualCandidate` ve la transferencia que espera el comprobante (`noReceipt.userId`): una carga MANUAL del mismo monto la
  reserva y consume, en vez de que después se cargue también sola.
- Queda (preexistente, no del #252b): la carrera de pocos segundos entre una carga manual y una automática ya en curso
  (`claiming`). Dicho al owner.
- Al cambiar de "esperar el comprobante" a otro modo, las que estaban esperando quedan en la bandeja (no se cargan solas).
- Tests `test-shared-ledger.js` 159 OK.

## #260z5 — correcciones de la auditoría del #260z4 (2026-12-24)

La auditoría no encontró ninguna combinación donde la frase del código salga sin dato real. Huecos corregidos:
- **El segundo control (`judgeMoney`) corre SIEMPRE** que la respuesta puede salir sola (`p.judgeMoney`), no solo con palabras clave
  (un "y?" → "Sí, entró." se salteaba en el 88% de los casos medidos). Reintenta una vez; si no contesta (`ok:false`), la respuesta
  no sale y NO se cambia por una frase de plata (`moneyBy:'control-caido'`). Prompt del control aclarado (regla general / cuenta /
  usuario = none; promesa concreta = future).
- **Lo que escribió el cliente manda en `backedInfo`:** otro tema (`GIFT_TALK_RE`: bono, premio, ruleta…), un monto distinto al del
  dato (`_clientAmounts`), "otra" dicha de más formas (`OTHER_ONE_RE` ampliado, y con menos frenos de más: "hace 2 horas",
  "otra consulta"); si pregunta por la carga nunca sale la frase del retiro y al revés; las dos solo si preguntó por las dos.
- **Retiro que respalda:** el ÚLTIMO pedido, pagado, con hora de pago y ≤ 24 h (igual que `payFresh` del servidor).
- **Aprendidas literales:** una respuesta aprobada que afirma o promete plata ya no sale literal (filtro en `_sbRun`).
- Menores: "no entró / no cargaron" es reclamo; `rob…` recupera "robado / robos"; "habla de otros" no aplica si la frase trae
  "te / vos / tu"; `corrected` ya no toma "¿No te llegó el código?" ni "No hay problema"; `_polarDiff` con grupos (día / hora).
- Tests 352 OK. **Sin medir contra la IA real**: antes de pasar a RESPONDER hay que medir el control con ~200 respuestas reales y
  mirar unos días en PROPONER la tasa de `moneyBy`.

## #252d — correcciones de la segunda auditoría de "esperar el comprobante" (2026-12-24)

Sin hallazgos graves (ningún pago doble; ningún "pudo haber salido" se reintenta). Corregido:
- `_hgManualCandidate`: la búsqueda de las que esperan el comprobante va en una consulta aparte (índice de la bandeja), solo con la
  llave `knownSender` prendida y solo las del último día (antes recorría toda la colección en cada carga manual).
- Tras un resultado dudoso / a revisión la foto queda GASTADA (no dispara otra transferencia). Solo se suelta si otro tomó la
  transferencia y esta volvió a la bandeja.
- Una falla antes de reclamar, `exception` (seguro no salió) y `claimed` / `manual_in_progress` con la transferencia de vuelta en
  `pending` vuelven a 'espera' (no quedan en 'auto' sin dueño).
- Una devolución de retiro no cuenta como "carga posterior a la foto"; una foto ya tomada por ESA transferencia se retoma; nota
  única al cajero cuando no carga por un freno pasajero del registro compartido.
- Pendiente menor (probable, sin plata): 'evaluando' sin dueño si una evaluación tarda más de 5 min.
- Tests `test-shared-ledger.js` 163 OK.

## #260z6 — marcar como incorrecta una respuesta que la IA mandó sola (2026-12-24)

Pedido del owner: "las que conteste automático, que se pueda marcar si está mal… y ya quede marcado que no es la correcta".
- Ruta `POST /api/admin/support-bot/solo/:id/bad` (roles `SB_SUG_ROLES`, llave adentro): fila que salió sola (`_sbSoloRowQ`:
  `sugStatus:'solo'`, o enviada por el bot en modo responder) ⇒ `corrected` + `sugText:'marcada como incorrecta'` + nota interna
  con quién la marcó. Solo anota.
- `supportBot.mastered`: una fila `corrected` con la MISMA respuesta bloquea que esa respuesta salga sola, sin importar la ventana
  de 8 (antes, pasados 8 casos nuevos, podía volver). El tema vuelve a pedir confirmación.
- Panel: barra "🤖 La IA contestó SOLA: «…» [👎 Estuvo mal]" arriba del cuadro de escribir al abrir el chat (últimas 24 h) y el
  mismo botón en la tabla de 🤖 Soporte con IA. `GET …/suggestion/:userId` devuelve además `solo`. SW del panel v143.
- El owner preguntó por qué la tilde "conteste SOLA" apagada: era solo hasta cerrar las auditorías; la idea es prenderla.
- Tests 354 OK.

## #260z7 — correcciones de la auditoría del botón "Estuvo mal" (2026-12-24)

- **Modo RESPONDER:** la marca ahora frena de verdad (`supportBot.markedBad`): una aprendida literal marcada no sale, y si la IA
  va a dar la misma respuesta marcada, pasa a una persona sin escribirle al cliente.
- El bloqueo "para siempre" vale SOLO para la marca manual (`sugText === MARK_BAD`); la corrección automática vuelve a contar
  dentro de la ventana de 8 (se cura sola). Las "contestó sola" con mala reacción viejas ya no suman fuera de la ventana.
- Las marcadas se traen todas en `_sbCases` (hasta 500, mientras vivan en el registro: 30 días), aunque queden fuera de las 1500.
- La marca guarda `sugDraft` en la misma escritura; ya no pisa `agentName` / `agentAt`.
- Panel: la barra "contestó sola" aparece EN VIVO (evento `sb_solo`); con la función apagada no consulta por cada chat. SW v144.
- Sin "desmarcar" todavía (un clic equivocado bloquea esa respuesta hasta que la fila venza).
- Tests 357 OK.

## #260z8 + #252e — correcciones de las auditorías del #260z5/#252d y del #260z7 (2026-12-24)

Ninguna de las dos auditorías encontró un camino nuevo de plata mal dicha ni de carga doble.

**Soporte con IA (frenos de más y agujeros):**
- `talksOther` (una sola regla para "otra transferencia", usada por `moneyBacking` y por el `bad` de `stateEx`): los montos se
  sacan antes ("5.000" ya no es "cinco"); ya no frenan "más de 20 minutos", "mi primera carga", "buenas de nuevo", "¿hace falta…?";
  suma "una nueva / la siguiente / la anterior entró pero esta no / también transferí".
- `PAY_TALK_RE` angosto ("desde Mercado Pago", "ya pagué" describen una CARGA); "ya me transfirieron / giraron?" = retiro.
  `GIFT_TALK_RE` suma cashback, promo, reintegro, devolución, giros, cupón, torneo. "te mandé 10", "10 luquitas", "10 000".
- "no entro (con mi usuario)" dejó de ser reclamo fuerte (era lo más común de acceso); "no entró la carga / la plata no entró" sí.
- "entró?" / "llegó?" + "Sí, ya está" con UN solo dato real ⇒ frase del código (antes dependía de qué capa lo veía).
- En PROPONER el segundo control (`judgeMoney`) corre recién cuando la respuesta va a salir SOLA (en `_sbRun`, tras `soloCheck`):
  el agente nunca se queda sin borrador. No se consulta si la respuesta igual no sale (CBU / no sabe).
- `corrected`: cuentan "Son 24 hs", "Es el 10%", "No."; no cuentan "No hay problema, cualquier cosa avisame", "De nada…".
- **Botón "Estuvo mal":** una APRENDIDA marcada se bloquea por la respuesta (todas sus variantes); la misma frase con saludo /
  cierre también (`_containsAnswer`); marcar un envío de CBU cuenta solo dentro de los últimos 8 (no bloquea para siempre) y en
  modo responder no se ofrece; **"↩️ Desmarcar"** en la tabla (solo admin general, `…/solo/:id/unmark`); índice parcial
  `sb_marked`; `_sbCases` devuelve la memoria que hay y refresca atrás (una consulta a la vez), y una falla al leer las marcadas
  conserva las conocidas.
- Tests 365 OK. SW del panel v145.

**Carga a conocidos (#252e):** tras un RECHAZO de la plataforma (`deposit_failed`) o una `exception` con foto ya NO se reintenta
sola: al cajero le llega "la auto-carga falló, cargá manual" y un reintento en paralelo podía ser una segunda carga. Queda en la
bandeja y la carga manual la consume (modo 'auto' es candidata). Solo `migrating` reintenta sola. `waitNoted` se conserva.
Tests 163 OK.

**PENDIENTE — decisión del owner (preexistente, también en la carga normal con comprobante):** si un cajero carga a mano mientras
la carga automática de esa misma transferencia está EN VUELO (`claiming`, puede durar hasta ~45 s con la plataforma lenta), entran
las dos. Arreglo propuesto por la auditoría: en `POST /api/admin/deposit`, escribir `manualChargeAt` antes de `_hgManualPreClaim`
y, si existe un `BankMovement` `claiming` de ese cliente y monto ⇒ 409 "se está cargando sola, esperá" (con forzar). Cambia lo
que ve el cajero: no se hizo sin su OK.

## #262 — aviso interno al cajero: "el sistema la está cargando sola" (2026-12-24)

Owner: "sí, agregá ese aviso en la carga manual, pero que sea interno, que no se vea". Cierra el hueco que marcó la auditoría
(carga manual mientras la automática de esa misma transferencia está en vuelo ⇒ dos cargas).
- `POST /api/admin/deposit`: sin transferencia elegida ni reservada, justo antes de `plat.depositToUser` (y después de la marca
  `manualChargeAt`), busca un `BankMovement` entrante `claiming` de ese cliente (`matchedUserId`), mismo monto, reclamado en los
  últimos 10 min ⇒ **409 `AUTO_IN_FLIGHT`** con `canForce`. No carga nada; limpia la marca `manualChargeAt`.
- Panel: `handleDeposit` muestra el aviso en un `confirm` (Aceptar = cargar igual con `autoForce:true`; Cancelar = esperar). Lo ve
  SOLO el cajero: no hay mensaje al cliente ni nota en el chat. SW del panel v146.
- Límite conocido: si la automática reclama la transferencia DESPUÉS de este chequeo (mientras la manual ya está en la plataforma)
  y no es una carga a "conocido" (esas leen `manualChargeAt`), siguen pudiendo entrar las dos; para eso está la reserva previa
  `_hgManualPreClaim` cuando la transferencia ya es visible.
- Test en `test-shared-ledger.js` (164 OK; es una comprobación sobre el código, no corre la ruta).

## #260z9 — correcciones de la auditoría del #260z8 (2026-12-24)

Sin hallazgos de plata mal dicha ni de carga doble; 4 retrocesos del #260z8 corregidos:
- `talksOther`: los montos se reemplazan por una marca (no por un hueco): vuelven a frenar "transferí 5000 de nuevo", "mandé 5 mil
  más", "5000 y después 5000", "las dos / las 2", "falta plata", "mi última transferencia", "no me cargaron la primera". "y está…"
  ya no frena ("transferí y está acreditado?").
- "no entró" a secas vuelve a ser reclamo DUDOSO (`SOFT_COMPLAINT_RE`): lo contesta la IA pero el chat no se cierra ni sale sola.
- `PAY_TALK_RE`: "ya está mi pago?", "ya está pagado?", "ya me llegó a mi alias / CBU / Mercado Pago?" = pregunta por un pago (no
  recibe la frase de la carga). "transferí DESDE Mercado Pago" y "ya hice el pago" siguen siendo carga.
- `_containsAnswer`: la respuesta corregida (otro número, con / sin, día / semana) ya no queda bloqueada por la marca.
- "¿entró?" + un solo dato real: solo hacia la carga (no contesta con un retiro viejo).
- `corrected`: "Es el 10%" cuenta; "Dale, pero el horario es…" cuenta.
- `_sbCases`: una invalidación hecha durante una lectura no se pierde; con la memoria de más de 10 min se espera la fresca.
- Tests 371 OK.
- Observación de la auditoría para decidir con el owner (preexistente): en modo "Cargar de verdad" (sin foto), tras un rechazo de
  la plataforma se reintenta sola a los ~30 s mientras al cajero le llega "cargá MANUAL". El aviso #262 cubre el caso en vuelo.

## #262b — ajustes de la auditoría del aviso de carga manual (2026-12-24)

Sin hallazgos graves (el 409 no deja nada reservado; al cliente no le llega nada). Ajustes:
- El chequeo corre también cuando la manual reservó OTRA transferencia (una vieja del mismo monto); en ese 409 se suelta lo
  reservado (`_sharedRelease` + `_preRelease`).
- La marca `manualChargeAt` se borra solo si es la propia (`_mk`).
- Texto: "Ya hay una carga EN CURSO… (el sistema la está cargando sola, o la está cargando otro cajero)" — también salta por otra
  carga manual simultánea (doble clic / dos cajeros), que antes pasaba.
- Panel: el botón ya no queda con el giro "Procesando…" tras forzar. SW v147.
- **Fuera de alcance, para decidir con el owner:** (1) si la automática reclama DESPUÉS del chequeo (la manual ya está en la
  plataforma) siguen pudiendo entrar las dos — arreglo: escribir `manualChargeAt` siempre y que TODA carga automática la relea
  antes de enviar (cambia la automática); (2) carga manual segundos DESPUÉS de que la automática terminó: sin aviso; (3) una
  transferencia `needs_review` "AMBIGUO" la consume una carga manual sin pedir confirmación (preexistente).

## #262c — los dos casos que faltaban del aviso de carga manual (2026-12-24)

Owner: "sí, cerrá esos dos casos también".
1. **La automática arranca DESPUÉS de que el cajero mandó la suya.** La marca `User.manualChargeAt` / `manualChargeAmount` ahora
   se escribe SIEMPRE en `POST /api/admin/deposit` (antes solo con la llave de carga a conocidos) y `hgcashAutoCarga` la relee
   pegada a la plataforma en TODA carga automática (`!assign`): con una manual del mismo monto en los últimos 3 min (10 para la
   carga a conocidos, como antes) NO carga — el movimiento queda `needs_review` con el cliente vinculado y una nota interna; la
   carga manual, al terminar, lo consume (`hgcashConsumeOnManualDeposit`). Si la manual no entró, se asigna desde la bandeja.
   La marca se borra (solo la propia, `_mkClear`) si la manual seguro no salió (409, rechazo limpio, excepción antes de enviar).
2. **La automática YA terminó.** La carga manual contesta el mismo 409 con forzar si hay un movimiento `auto_charged` de ese
   cliente y monto en los últimos 10 min ("el sistema YA le cargó SOLO $X hace N min").
- Todo interno: respuesta al panel y notas `adminOnly`. SW del panel v148.
- Efecto a saber: dos transferencias REALES del mismo monto seguidas (una la carga el cajero, la otra llega en esos 3 min) ⇒ la
  segunda queda para revisión en vez de cargarse sola; y una carga manual legítima del mismo monto tras una automática pide
  confirmar. Es el costo de no cargar doble.
- Tests: comprobaciones sobre el código en `test-shared-ledger.js` (167 OK); la ruta y la carrera no se ejecutan en pruebas.

## #260z10 — correcciones de la auditoría de cierre del #260z9 (2026-12-24)

Sin errores de plata, crash ni estados colgados. Corregido:
- `_containsAnswer` comparaba los números contra un conjunto ya filtrado por largo: una marcada "Estuvo mal" con un número de 1–2
  cifras ("24 horas", "2 retiros", "10%") dejaba de bloquearse si la IA le agregaba un cierre. Ahora compara el conjunto completo.
- `PAY_TALK_RE` otra vez angosto: "te mandé el pago", "transferí al alias de ustedes", "mandé al CBU que me pasaron" describen
  una CARGA. Pregunta por un pago = "mi pago", "me hicieron el pago", "pagado", "a / en MI cbu / alias / Mercado Pago".
- `talksOther` sin frenos de más: "son las 3", "más de 2 horas", "5000 más o menos", "más temprano", "falta acreditar mi carga".
- Pendiente menor anotado: `_sbCasesLoad` puede perder una segunda invalidación hecha durante una lectura que ya había empezado
  invalidada (hasta 3 min); un número ajeno en el cierre ("estamos 24/7") desbloquea una marcada.
- Tests 374 OK. El auditor: PROPONER se puede desplegar; la carga manual (#262b) también.

## #262d — ajustes de la auditoría del #262c (2026-12-24)

El auditor ejecutó la ruta y `hgcashAutoCarga` con el arnés: no hay intercalado nuevo donde entren dos cargas. Ajustes:
- La marca `manualChargeAt` se borra cuando la carga manual quedó VINCULADA a su transferencia (elegida en el modal, o
  encontrada / reservada): una segunda transferencia real del mismo monto dentro de los 3 min vuelve a cargarse sola. Si la manual
  no quedó vinculada a nada, la marca sigue (es la que evita la doble carga).
- El movimiento que la automática deja en revisión lleva `chargeError` "AMBIGUO: un cajero estaba cargando a mano…": asignarlo
  desde la bandeja pide confirmar SIEMPRE (antes, pasados 8 min, cargaba sin preguntar). Nota interna reescrita (ya no dice "no
  hacer nada").
- El aviso "YA le cargó SOLO" no salta si esta carga manual reservó OTRA transferencia del cliente.
- Límites conocidos (anotados por el auditor, sin cambio): la marca es un solo casillero por cliente (dos cajeros con montos
  distintos a la vez); si el cajero FUERZA con una automática en vuelo, entra solo la manual y la otra queda para revisión.
- Tests `test-shared-ledger.js` 168 OK (los del #262 son sobre el código; el auditor ejecutó los casos reales).

## #260z11 — tercer control "¿pregunta por ESTE dato?" + correcciones de la auditoría del #260z10 (2026-12-24)

La auditoría del #260z10 mostró que el detector por frases de "otra transferencia" OSCILA: cada ajuste arregla un lado y rompe el
otro (z8 frenaba de más, z9 lo corrigió, z10 volvió a dejar pasar "transferí más de una vez"). Decisión: las frases quedan como
primer filtro y se agrega un control que no depende de ellas.
- **`judgeTopic`** (tercera consulta corta a la IA: mensaje del cliente + el dato real — "carga de $X acreditada hace N min"):
  ¿el cliente pregunta EXACTAMENTE por ese dato? Corre solo cuando la frase del código (`moneyTemplate`) va a salir sin que la
  mire una persona. Solo "yes" la deja salir. En RESPONDER, "no / unsure / sin respuesta" ⇒ persona (`moneyBy:'tema'`). En
  PROPONER con la tilde (`judgeTopic:true` desde `_sbRun`) el agente conserva el borrador pero no sale sola (`moneyBy:'tema-duda'`).
  En PROPONER sin tilde no se consulta (la ve el agente).
- `talksOther`: vuelven a frenar "más de una vez / más de una transferencia", "5000 más temprano y 5000 ahora", "faltan acreditar
  5000", "de las 3 que mandé"; siguen sin frenar "más de 2 horas", "falta acreditar mi carga", "son las 3".
- Pregunta por un pago: "ya enviaron al cbu?", "ya salió el pago?" cuentan como pago SALVO que el cliente describa un envío
  propio ("mandé al cbu", "hice el pago") — `PAY_WIDE_RE` + `PAY_MINE_RE`.
- `_containsAnswer`: los números se comparan en cifras ("2 retiros" = "dos retiros").
- Tests 379 OK. **Ningún control con IA está medido contra la IA real**: antes de prender la tilde o pasar a RESPONDER conviene
  mirar unos días el registro (`moneyBy`) en PROPONER.

## #262e — la marca solo se suelta con una transferencia LIMPIA (auditoría del #262d) (2026-12-24)

La auditoría EJECUTÓ la ruta y encontró que el #262d reabría una doble carga: si al cliente le había quedado una transferencia
vieja del mismo monto en revisión (plata ya cargada), una carga manual sin transferencia elegida la reservaba "por monto", se
borraba la marca por "vinculada", y la transferencia nueva se cargaba sola (2 cargas). Lo mismo salteaba el aviso "ya se cargó sola".
- `_preClean()`: lo reservado cuenta solo si estaba `pending` y sin `chargeError`. La marca se borra al final SOLO en ese caso
  (o con transferencia ELEGIDA por el cajero); si lo vinculado era una vieja en revisión / con error, o se encontró tarde, la
  marca dura sus 3 min. El aviso "YA le cargó SOLO" solo se saltea con una reservada limpia.
- Costo conocido: una segunda transferencia real del mismo monto dentro de 3 min, cuando la primera manual se vinculó a una vieja
  en revisión, queda para revisión.
- Para decidir con el owner (preexistentes): las transferencias frenadas que nadie cierra quedan como candidatas "por monto" sin
  tope de antigüedad; en hgcash, un segundo aviso de la MISMA transferencia con otro id tras una carga manual vinculada puede
  cargarse (la manual no deja `HgcashCharge`).
- Tests `test-shared-ledger.js` 168 OK (de texto; los casos los ejecutó el auditor).

## #260z12 — correcciones de la auditoría del #260z11 (2026-12-24)

El auditor ejecutó la matriz completa de `judgeTopic` (3 formas de marcar × 11 resultados × 3 modos): la frase de plata sale sola
SOLO con "yes"; ningún camino la saltea. Lo que empeoró eran tres ajustes de frases del mismo commit, corregidos:
- `_containsAnswer`: "un / una / uno" ya no cuentan como el número 1 (una marcada "Estuvo mal" volvía a salir si el envoltorio
  traía un artículo); "dos" = "2" ahora en los dos sentidos.
- `PAY_MINE_RE`: describir la carga en plural / participio / por un tercero ("ya les llegó el pago?", "le mandamos al alias",
  "mi señora hizo el pago", "transferencia enviada al cbu") no es preguntar por un retiro (y ya no puede recibir la frase del retiro).
- `talksOther`: dos montos con un "más" cualquiera en el medio ya no frenan (solo "# más temprano / tarde … #"); "falta acreditar
  5000" en singular tampoco ("faltan acreditar 5000" sí).
- `judgeTopic` / `judgeMoney` leen el FINAL del mensaje del cliente (antes los primeros 600 caracteres: lo más nuevo quedaba afuera).
- Prompt de `judgeTopic`: un mensaje corto de espera ("y?", "sigo esperando") es "yes"; con carga Y retiro, "yes" solo si pregunta por las dos.
- `docs/ARCHITECTURE.md`: párrafo #260z11.
- Pendiente menor: en PROPONER el agente no ve el motivo `tema-duda` en la barra (ve la frase como una sugerencia cualquiera).
- Tests 383 OK. Sigue sin medirse contra la IA real.

## #262f — refuerzos de la auditoría del #262e (2026-12-24)

El auditor EJECUTÓ los casos A–E contra el #262e: dan lo esperado (1 carga donde el #262d daba 2; 409 donde no avisaba). Refuerzos:
- La marca vale **10 min** para toda carga automática (antes 3): entre los 3 y los 8 min, si la manual había consumido por monto
  una transferencia vieja, la red "posible duplicado" la daba por "otra" y la nueva se cargaba sola (ya existía antes del #262).
- `_preClean()` exige además que la transferencia reservada sea de la última hora: una reabierta (`…/reopen`) o devuelta a
  `pending` de hace días no cuenta como limpia.
- Costo: si la manual no quedó vinculada a una transferencia limpia, otra transferencia real del mismo monto en esos 10 min va a revisión.
- Sigue pendiente (preexistente, solo hgcash): segundo aviso de la MISMA transferencia con otro id tras una manual vinculada.
- Tests 168 OK (de texto).

## #260z13 — correcciones de la auditoría del #260z12 (2026-12-25)

La auditoría aprobó el #262f (carga manual: todos los casos ejecutados dan bien) y encontró tres retrocesos del #260z12 en las frases:
- **Ambiguo ⇒ persona** (`PAY_WEAK_RE`): "ya está hecho el pago?", "se envió el pago?", "hizo el pago el cajero?", "el pago de mi
  cuenta ya salió?" no dicen si es la carga del cliente o su retiro. Con solo esas palabras (sin nada que nombre la carga ni el
  retiro) `backedInfo` devuelve null: no sale ni la frase de la carga ni la del retiro. `PAY_MINE_RE` volvió a ser solo primera
  persona + "les llegó el pago / la transferencia".
- `_containsAnswer`: "1 retiro" = "un retiro" en los dos sentidos (una marcada con "1" volvía a salir escrita con "un").
- `talksOther`: vuelve el patrón "dos montos con un 'más' en el medio", quitando antes los "más" de duración / espera ("más de una
  hora", "más o menos", "no tengo más saldo"); suma "falta acreditar 5000 que mandé después".
- Prompt de `judgeTopic`: solo un mensaje corto que NOMBRA la carga / el retiro es "yes"; "y?", "??", "hola?" son "unsure".
- Comentarios de `server.js` que decían 3 min (son 10).
- Anotado, sin cambio: si el owner sube `duplicateGuardMinutes` por encima de 10, la marca de 10 min queda corta.
- Tests 387 OK. **Lección de las rondas z8–z13:** las listas de frases no convergen (cada ajuste mueve un borde); son un primer
  filtro. La garantía real es: en PROPONER sin la tilde todo lo ve un agente; con la tilde / en RESPONDER, `judgeTopic`. Antes de
  prender la tilde hay que medir `judgeTopic` y `judgeMoney` con la IA real mirando el registro unos días.

## #260z14 — dos montos en el mensaje ⇒ persona (auditoría del #260z13) (2026-12-25)

El owner desplegó `e076a4f` (PROPONER, tilde `autoSolo` APAGADA). La auditoría del #260z13 no encontró nada nuevo del lado
inseguro y propuso cerrar el agujero de "dos transferencias del mismo monto" con una regla en vez de más frases:
- `talksOther`: si el cliente nombra DOS montos ⇒ true (persona). No cuenta el que solo repite el ya nombrado ("los 5000",
  "esos 5000", "mis 5000", "eran / son 5000"). Reemplaza la lista de "más" entre montos.
- "falta acreditar 5000 que te mandé recién / que envié después / hace un rato" ⇒ true (patrón general, no una redacción exacta).
- Tests 388 OK.
- **Para prender la tilde falta:** medir `judgeTopic` / `judgeMoney` con la IA real sobre el registro (casos de prueba: "ya me
  hicieron la transferencia?", "ya está en mi cuenta?", "ya me llegó?" con solo una carga real — hoy dependen de `judgeTopic`),
  y confirmar que "y?" / "??" dan "unsure".

## #260z15 — la regla de dos montos se suma, no reemplaza (auditoría del #260z14) (2026-12-25)

El #260z14 había QUITADO la regla "dos montos con un 'más' en el medio" y perdido "hoy" en "falta acreditar 5000 que mandé…":
"los 5000 de hoy más los 5000 de ayer" y "falta acreditar 5000 que mandé hoy" respaldaban. Repuestas las dos cosas (la regla
vieja queda AL LADO de la nueva). Tests 389 OK.
- Queda para `judgeTopic` (ya existía, sin arreglo por frases que no frene de más): dos transferencias nombradas con "los / son /
  mis" y sin "más" ("los 5000 de ayer y los 5000 de hoy"), o sin segundo monto ("mandé 5000 y después lo mismo").
- **Regla de trabajo para este detector:** un cambio solo AGREGA frenos o los quita con un test que lo justifique; nunca
  reemplazar un patrón por otro "equivalente" (así se perdieron casos en z10, z12 y z14).


**Cierre del #260z15 (verificación independiente, 2026-12-25):** barrido de 741.421 frases: HEAD (`8ebce54`) frena TODO lo que
frena lo desplegado (`e076a4f`) — 0 pérdidas en `talksOther` y 0 frases que pasen a respaldar "ya entró". Se puede desplegar.
Huecos que ya existían y quedan para `judgeTopic` (sin tocar, para no abrir otra ronda de frases): "falta acreditar 5000" en
singular (puede ser "entró una parte"), y "mandé 5000 hoy y los 5000 de ayer". Estado: PROPONER, tilde `autoSolo` APAGADA hasta
medir `judgeTopic` / `judgeMoney` con la IA real mirando el registro.

## #260z16 — el control de plata APRENDE de los agentes y se mide solo (2026-12-25)

Owner: "pero que no defina cada frase que pueda decir, es imposible; por eso digo que vaya aprendiendo siempre". Tiene razón y es
lo que mostraron las rondas z8–z15. Decisión: **no se agregan más frases** a `talksOther` / `PAY_*_RE` (quedan como piso). Lo nuevo:
- Cada vez que el bot arma la frase de plata ("Tu carga de $X ya está acreditada…") queda en `SupportBotLog` el dato real
  (`moneyDato`: solo monto y tiempo) y lo que opinó el control de tema (`topicSame`: yes / no / unsure / error).
- En PROPONER el control de tema (`judgeTopic`) corre SIEMPRE (también con la tilde apagada): una consulta corta más, solo cuando
  hay frase de plata con dato real. El agente ve el borrador igual.
- **Veredicto del agente** (`supportBot.topicVerdict`): la envió tal cual y el cliente no reclamó = "yes"; la editó / descartó /
  marcó mal / el cliente reclamó = "no".
- **Aprende:** `topicExamples` devuelve los casos reales más nuevos (un cliente una vez, mitad sí y mitad no, sin links / teléfonos /
  números largos) y `judgeTopic` los recibe como `<casos_reales>`.
- **Se mide:** `topicScore` → panel Soporte con IA, debajo de "Últimos 14 días": "🎯 Respuestas de plata: el control pensó igual
  que el agente en X de Y · dijo que sí y el agente no la mandó así: Z". Ese Z es el número que importa para la tilde / RESPONDER.
- NO cambia cuándo una respuesta sale sola (sigue mandando `mastered` + `judgeTopic` "yes"). Dato visto al revisar: la frase de
  plata casi nunca sale sola hoy, porque `mastered` pide la misma respuesta y los montos / tiempos cambian. Queda para decidir con
  el owner: dejar que salga sola cuando el control lleve N aciertos seguidos contra agentes (es aflojar la regla #260y: lo decide él).
- SW del panel v149. Tests 394 OK.

## #260z17 — la respuesta de plata sale SOLA cuando el control ya se ganó la confianza (2026-12-25)

Owner: "¿por qué lo tengo que decir yo? ya te expliqué bien qué es lo que quiero: una IA que no necesite de nadie más que de los
agentes para aprender sola, que sugiera respuestas para ir aprendiendo y a futuro que no tenga que aceptar porque van a estar todas
bien". ⇒ Autorización explícita para que la frase de plata también salga sola (antes no podía: `mastered` pide la MISMA respuesta
y en estas el monto y el tiempo cambian siempre).
- `supportBot.topicTrusted(casos)`: de las últimas 30 veces que el control de tema dijo "yes" y un agente decidió: 15+ enviadas tal
  cual (y sin reclamo del cliente), de 5+ clientes distintos, y NINGUNA que el agente no haya mandado así. Un error dentro de la
  ventana, o una que salió sola y el cliente reclamó, quita la confianza hasta que salga de la ventana.
- `_sbRun` (PROPONER): frase del código + dato real + control "yes" + `topicTrusted` ⇒ `soloCheck('ai', reply, alt)`. Sigue
  exigiendo la tilde `autoSolo`, sin reclamo, sin retiro abierto ni comprobante sin resolver, sin agente escribiendo en 15 min,
  tope de respuestas, una sola cada 10 min, y que no esté marcada "👎". No frena la foto reciente (el dato ya exige una carga
  acreditada DESPUÉS de esa foto). Nunca cierra el chat. Nota interna propia ("contestó SOLA con un dato real de plata").
- Panel: la línea "🎯 Respuestas de plata" dice si ya se ganó la confianza o cuánto le falta. SW v150.
- **Qué falta para la meta del owner (99% sola):** (1) días de uso en PROPONER para que junte casos; (2) prender la tilde; (3) el
  resto de las respuestas ya aprende con `mastered` + manual propio. No hay más trabajo manual del owner.
- Tests 397 OK.


## #260z18 — correcciones de la auditoría del #260z16 (2026-12-25)

Con la tilde apagada el #260z16 no cambiaba nada de lo que le llega al cliente. Reforzado cómo aprende el control de tema:
- **"yes" exige que el cliente haya quedado conforme** (`afterKind:'ok'`): una aceptada sin reacción del cliente no enseña ni suma
  confianza (un agente apurado que acepta todo no alcanza). Una editada que conserva la frase propuesta no cuenta como "no".
- **Al control solo vuelven los casos "no"** (lo que el agente no dejó salir): los "yes" de un agente no lo aflojan. La confianza
  para salir sola se gana aparte, con `topicTrusted`.
- **Privacidad de los ejemplos** (`topicQSafe`): la pregunta de otro cliente no viaja si trae cuenta / alias / titular / usuario,
  nombre propio, números largos, más de 160 caracteres, link, teléfono o @.
- **Inyección:** no viaja una pregunta con comillas, barras o "dato:" / "cliente:" (un cliente no puede fabricar un ejemplo), y
  cada línea se arma con `JSON.stringify`.
- Anotado (ya existía, #260y): `caseExamples` filtra la pregunta solo con `learnIsSafe` + 6 cifras.
- Tests 397 OK.

## #260z19 — lo que manda el agente es lo correcto; ajustes de la auditoría del #260z17 (2026-12-25)

Owner (enojado, con razón): "todo lo que conteste el agente está bien, no podemos esperar que el cliente ponga gracias… no
terminaría nunca de aprender… 1 de 10 puede fallar"; "99% IA, 1% humano que revisa… obviamente incluye la plata"; "quiero que seas
algo como yo, que no te tenga que ir marcando todas las cosas". Las tres cosas quedaron como reglas permanentes en CLAUDE.md.
- **Se saca la exigencia de "cliente conforme"** que el #260z18 había puesto (y la del #260x en el manual): una respuesta que el
  agente envió enseña y suma confianza; solo no vale si el cliente reclamó después. `_sbManualRun`: `sent` ⇒ `afterKind !== 'bad'`.
- `topicTrusted` tolera hasta 2 desacuerdos con agentes en las últimas 30 (antes: ninguno). No tolera una respuesta de plata que
  salió SOLA y estuvo mal (cliente reclamó / agente la marcó o corrigió): confianza perdida hasta que salga de la ventana.
- De la auditoría del #260z17 (con la tilde apagada no cambiaba nada para el cliente):
  - `ignored` (el agente no usó la frase y escribió otra cosa) cuenta como desacuerdo.
  - Cada cliente suma como mucho 2 aciertos (un solo cliente no arma la confianza): hacen falta 8+ clientes.
  - Dato FRESCO: la frase de plata sale sola solo si la carga / el pago es de los últimos 30 min (`r.moneyMin`); más vieja, la ve el agente.
  - Con foto reciente sin acreditar no sale sola aunque haya un retiro pagado.
  - La confianza se decide con los casos releídos en el momento (no con memoria de más de 3 min; sin lectura buena en 5 min no
    confía); una sola que estuvo mal invalida la memoria enseguida; un "no…" del cliente tras una de plata sola = estuvo mal.
- Pendiente conocido: en varias instancias, un 👎 tarda hasta ~3 min en llegar a las otras.
- Tests 398 OK.

## #260z20 — correcciones de la auditoría del #260z19: el manual también aprende de lo aceptado, y trabas del aprendizaje (2026-12-25)

Con la tilde apagada el #260z19 no cambiaba nada para el cliente. Encontró que la regla del owner no regía en todos lados:
- **T1 (importante):** `manualApply` seguía descartando como prueba una sugerencia aceptada sin `afterKind:'ok'` (el manual no
  aprendía de lo aceptado y se gastaba IA por nada). Ahora solo la descarta si el cliente reclamó (`'bad'`).
- **"No gracias" no corta la confianza:** la regla "el cliente contesta 'no…' tras una de plata sola = estuvo mal" vale solo si no
  se entendió la reacción y no es una cortesía ("no gracias", "no, todo bien", "no hay problema").
- **El control no se bloquea solo:** como ejemplo "no" va únicamente lo que un agente DESCARTÓ o CAMBIÓ, y nunca una pregunta que
  otro agente sí dejó pasar ("me cargaron?").
- **La frase de plata sale sola solo por el camino del control** (dato fresco + confianza): `mastered` ya no la deja pasar por
  "respuesta repetida" (se salteaba el tope de 30 min).
- La confianza se calcula con los casos que devuelve la lectura (no con una memoria invalidada); sin dato de tiempo no es
  "fresco"; el excedente de un cliente no gasta la ventana; la frase de plata de un cliente no entra al manual; un saludo con
  mayúsculas no descarta un ejemplo.
- **Pendiente para antes de prender la tilde (trabas, no riesgos):** (1) "ya transferí, entró?", "y la carga?", "mi carga?" se
  tratan como reclamo fuerte ⇒ el control no corre y no suman ni salen solas: extender a PROPONER la excepción `stateEx` (#260t);
  (2) "un agente escribió en los últimos 15 min" bloquea el flujo típico (el agente manda el CBU y el cliente pregunta a los 10 min);
  (3) tras una respuesta sola, un seguimiento del agente de más de 3 palabras la pasa a `corrected` y corta la confianza.
- Tests 402 OK.

## #260z21 — los reclamos también enseñan al control de plata + detalles de la auditoría del #260z20 (2026-12-25)

La auditoría del #260z20 aprobó el despliegue (PROPONER, tilde apagada) y verificó el camino completo del aprendizaje. Mejora pedida
por el owner ("hacelo"):
- **Reclamos:** con un mensaje tipo reclamo ("no me llegó la carga", "ya transferí, me cargaron?") el agente ya veía la frase de
  plata como sugerencia, pero el control de tema no corría y no quedaba dato. Ahora `judgeTopic` corre también con `assist` y
  `endAssist` guarda `moneyDato` / `topicSame`: esos casos cuentan en la medición y en la confianza. (Un reclamo sigue sin salir solo.)
- Una pregunta que otro agente dejó pasar no vuelve como ejemplo "no" aunque esté escrita distinto (comparación por palabras).
- Tomar una sugerencia para editar y no enviar nada no es un "no".
- "Hola Nombre Apellido…" no viaja como ejemplo.
- "no, nada que ver" tras una respuesta sola sí cuenta como que estuvo mal ("no, nada" / "no nada más gracias" no).
- `mastered` sigue sin contar `afterKind:'other'` ("pasame con un humano"): ni suma ni resta (decisión de una auditoría anterior, con test).
- `docs/ARCHITECTURE.md` corregido (el manual: `sent` vale salvo `bad`).
- Tests 404 OK.


**Cierre del #260z21 (auditoría independiente, 2026-12-25):** se puede desplegar en PROPONER con la tilde apagada; nada nuevo le
llega al cliente y el borrador del agente es el mismo. **ESTADO: el owner despliega `478ed06` y lo deja unos días aprendiendo.**
Pendientes para ANTES de prender la tilde (ninguno afecta hoy; no tocar código hasta mirar el medidor del panel):
- B1 `server.js` regla del "no…": "no nada, gracias" / "No, nada 👍" (con coma o emoji) cuentan como que estuvo mal. Arreglo:
  `nada( mas)?[\s,.!]*(gracias|todo bien)?[^a-z0-9]*$`.
- B2 `topicExamples` `_qk`: preguntas sin palabras útiles ("y?") dan clave vacía; los montos chocan. No comparar con clave vacía.
- B3 `_sbManualRun`: excluir por `moneyDato` solo cuando `sugStatus === 'sent'`.
- Observación: en reclamos el agente suele escribir por su cuenta (`ignored` = "no"); si el medidor muestra muchos, que `ignored`
  en una fila `complaint` no cuente.
- Trabas anotadas en #260z20 (reclamo fuerte / agente en 15 min / seguimiento del agente tras una respuesta sola).
- Medir con la IA real: mirar "🎯 Respuestas de plata" del panel tras unos días.

- **#260z22 (2026-12-29):** el cartel "🎯 Respuestas de plata" del panel decía "15 aciertos seguidos… sin ningún error" (texto de #260z17); la regla real desde #260z19 es 15 aciertos entre las últimas 30 con hasta 2 desacuerdos. Solo se corrigió el texto (SW del panel v151). Lectura del panel a 4 días de PROPONER: 36–44% de las sugerencias se envían tal cual, ~130/día quedan sin usar, control de plata 30 de 40 (9 veces frenó de más, 1 vez dijo sí y el agente no). El owner prendió la tilde `autoSolo` (7–21 respuestas solas por día).
- **#260z22b:** auditoría del cartel: el texto ahora dice el tope de 2 por cliente, que solo cuentan como desacuerdo los "dijo que sí y el agente no", y el corte por una respuesta sola de plata que estuvo mal (SW v152). Pendiente menor: el 30 y el 2 están fijos en el panel (el servidor no los manda).
- **Central de apps (2026-12-29):** el owner pidió que esta terminal sirva para trabajar cualquiera de sus apps de `~/Documents` (las demás son copias sin git). Quedó escrito al principio de `CLAUDE.md` ("🧭 ESTA TERMINAL ES LA CENTRAL…"). **Pendiente de otra app — PICAROJA:** la ruleta diaria no deja girar a `picabelen1272` con $7.000 cargados el 26/12; el cartel no muestra "Hoy llevás", o sea la app no le cuenta la carga del día (`_rouletteIsActiveThisWeek`). Falta saber si la carga figura en el historial de la app; sin causa confirmada, nada modificado.

### #260z23 (2026-12-29) — Soporte con IA: si no entiende, PREGUNTA (como haría una persona)
- **Pedido del owner:** "quiero que resuelva más solo… alguien pone sin contexto BONO… ¿qué respondería una persona normal? Hola buenas, ¿qué necesitaría saber respecto a bono? y en base a lo que diga va a tener más contexto" (y después contesta con lo que sabe por varios chats, p. ej. el bono del 50% + CBU).
- **Qué se hizo:** campo nuevo `clarify` en la salida de la IA + sección del prompt "CUANDO NO SE ENTIENDE QUÉ PIDE". `generateReply` devuelve `asks`. Cinturón del código: tiene que ser una pregunta (lleva "?"), ≤220 caracteres, sin nada de plata (`flagged` / `moneyBy`), y una sola vez (si el último mensaje nuestro en la charla termina en pregunta ⇒ `unknown`, lo ve una persona). No se aprende como respuesta (`learn_*` vacío).
- **Servidor:** una pregunta nunca cierra el chat (RESPONDER, PROPONER al aceptar, y sola). Con la tilde `autoSolo` sale SOLA sin pasar por `mastered` (`soloCheck(..., ask)`), con todos los frenos de siempre (reclamo, plata / comprobante / retiro pendiente, agente en los últimos 15 min, una sola cada 10 min, marcada 👎) y nota interna propia ("le preguntó SOLA al cliente qué necesita").
- **Límite conocido:** la respuesta del cliente a esa pregunta llega dentro de los 10 min ⇒ por el tope "una sola cada 10 min" la respuesta siguiente va como sugerencia al agente salvo el CBU. Decidir con datos si se afloja para el turno que sigue a una pregunta.
- Tests: 412 OK. Nada probado con la IA real.
- **#260z23b (auditoría independiente):** el cinturón "lleva un ?" dejaba salir SOLA una respuesta con datos ("hay un bono del 100%… ¿querés cargar?"). Ahora `isPlainAsk` (saludo fijo + una sola oración ¿…?, ≤140, sin cifras / $ / %, `money_claim` none) y el servidor lo revisa otra vez; lo que no lo cumple sigue como respuesta común (antes pasaba a "no sabe" y se perdía el borrador). "Una sola vez" mira lo último que escribió el bot O un agente. Fila marcada `SupportBotLog.ask`: la respuesta del cliente no la cuenta como queja, y un 👎 a la pregunta para ese mismo mensaje impide que vuelva a preguntar sola (`markedBad` no lo veía con palabras como "bono"). Residual aceptado: una pregunta retórica sin cifras ("¿Sabías que hay un bono?") pasa el cinturón; si aparece, el paso siguiente es que la pregunta la arme el código. Pendientes: contador propio para las preguntas (hoy suman en "contestó sola"); "quiero mi bono del 50%" lo toma el detector como reclamo ⇒ ese segundo paso va a un agente (no se arregla con frases: regla del owner). Tests 420 OK.
- **#260z23c (segunda auditoría):** validar "es una pregunta" con una expresión regular seguía dejando pasar afirmaciones disfrazadas ("¿Ya viste que tu carga está acreditada?", "¿Me pasás tu clave?"). Cambio de fondo: la IA solo DECIDE preguntar y el texto lo arma el código (`askTemplate`: "¡Hola! ¿Qué necesitás saber sobre el bono / el retiro / la carga / el reembolso / la ruleta / los sorteos?" o la genérica "¿Me contás un poco más qué necesitás…?"); `isPlainAsk` = es exactamente una de esas frases. Además: se había comentado sin querer `if (!m) return null;` en `soloCheck` (corregido); el 👎 a una pregunta ahora frena también con saludo aparte / plural y en modo RESPONDER (`askMarkedBad`); la respuesta del cliente solo deja de contar como queja si lo enviado FUE la pregunta (`solo` / `sent`); los avisos automáticos no cuentan para "una sola vez". Tests 423 OK.
- **#260z23d (tercera auditoría: #260z23c APROBADA para desplegar; ajustes menores):** `clarify` solo vale si el texto de la IA traía una pregunta (si marcó la casilla por error con una respuesta útil, sigue como respuesta común); `askMarkedBad` no cuenta los saludos (un "hola" marcado ya no apaga todo mensaje que salude; "hola bono" marcado frena "bono"). Pendientes anotados: "una sola vez" frena de más con un "¿algo más?" viejo del agente (24 h de historial); `money_claim:'future'` declarado por la IA se descarta desde #260z19 (depende de `judgeMoney`); falta un test que cubra `if (!m) return null;`; contador propio para las preguntas. Tests 424 OK.

### #260z24 (2026-12-29) — Soporte con IA: comparar por idea + lo que el detector llama "reclamo" también puede salir solo
- **Owner:** "¿por qué tomaría como reclamo un quiero mi bono del 50%, si identifica que hay un bono del 50%?… no quiero explicarte todo… quiero que actúes más solo y lo programes para que funcione la IA sola… 99%". Causa: `HARD_COMPLAINT_RE` (lista de frases congelada: "quiero mi bono", cualquier "%") lo mandaba al camino de reclamo, que nunca salía solo. No se tocó la lista (regla del owner).
- **Qué se hizo:** (1) `judgeSameAsk` + `sameAskCandidates` + `mastered(..., { same })`: lo "dominado" ya no exige casi las mismas palabras; la IA dice qué preguntas piden lo mismo, el código hace las cuentas de siempre. (2) En PROPONER con la tilde, el borrador de un reclamo sale solo si los agentes ya aceptaron esa misma respuesta 5+ veces de 3 clientes para ese pedido (filas de reclamo), sin plata pendiente, sin frase de plata ni de espera, con `judgeMoney` none; chat abierto, nota interna, 👎. (3) Tras la pregunta "¿qué necesitás?" la respuesta siguiente puede salir sola (no cuenta el tope de 10 min).
- **Cómo aprende el caso del owner:** las primeras veces el agente acepta la sugerencia ("para acceder al bono hacé una carga…"); a la 5ª aceptada de 3 clientes, sale sola — también para otras formas de pedirlo (por idea).
- **Costo:** una llamada corta más a la IA solo cuando hay candidatas con la misma respuesta ya aceptada. Tests 440 OK. Nada probado con la IA real.

### #260z25 (2026-12-29) — Panel: 🧭 "¿Qué pasó con cada mensaje?" (la lista de trabajo hacia el 99%)
- **Owner:** "¿por qué todo tengo que decirte yo qué hacer?… que tomes la idea general y vayas actuando y corrigiendo vos". Regla permanente nueva en `CLAUDE.md` ("actuar SOLO hacia el 99%").
- **Qué se hizo:** `GET /api/admin/support-bot` devuelve `why`: los mensajes de los últimos 7 días agrupados por tipo + motivo + qué hizo el agente (solo cuentas; sin texto de clientes). El panel lo muestra bajo la tabla: % que resolvió sola y, de mayor a menor, por qué no el resto. SW del panel v153.
- **Para qué:** hasta ahora los cambios salían de un ejemplo que contaba el owner. Con esta línea, la próxima sesión ve dónde se va el 57% que hoy pasa a una persona y ataca el motivo más grande.
- **PLAN (próximas sesiones, sin que el owner lo pida):** 1) con la captura de 🧭, ordenar los motivos; 2) candidatos ya conocidos por el código: `skipped` por "lo atiende una persona" (`pauseHours` = 2 h: cualquier mensaje de un agente calla al bot dos horas), "ya pasó a una persona" (60 min), "comprobante esperando / imagen reciente"; `unknown` (no sabe ⇒ ahora puede preguntar); `handoff` que decide la IA por el prompt ("dice que ganó / le tocó… handoff") — revisar el prompt contra lo que los agentes realmente contestan (manual); reclamos (`HARD_COMPLAINT_RE`) ⇒ ya pueden salir solos por #260z24; 3) repreguntar más de una vez cuando la primera respuesta del cliente tampoco alcanza (hoy: una sola vez); 4) medir con la IA real.
- **#260z24b (auditoría independiente de #260z24: NO aprobada → corregida):** ALTO: por el camino de reclamo podía salir sola una frase que promete que alguien lo revisa ("lo está viendo el equipo", "tu retiro está en revisión") sin sugerencia ni pase, y con el reloj de demora frenado. Arreglo: control nuevo `judgeSolves` (solo "yes" = la respuesta resuelve sola), `_sbSend(..., { keepClock })` no frena el reloj, cuenta `handoffs`, la nota pide revisar el chat, y el agente que sigue el caso no la "corrige" (`log.kind !== 'complaint'`). MEDIOS: una respuesta marcada 👎 frena lo decidido por idea con cualquier redacción (`markedAnswer`); las `solo` que salieron mal entran como candidatas (restan); lo decidido por idea nunca cierra el chat; la llamada al control por idea va después de los frenos baratos. Pendientes bajos: `costMicro` de los controles extra; el 👎 no cruza entre filas `ai` y `complaint`; tests de mutación que faltan. Tests 444 OK.
- **#260z24c (auditoría: #260z24b + #260z25 APROBADOS para desplegar; ajustes de una línea):** el % de 🧭 salía inflado (los motivos de pase / error son texto libre de la IA y partían los grupos: ahora no se agrupan por motivo ni se muestran; límite 200); las solas que salieron bien ya no ocupan lugar entre las 16 candidatas del control por idea; `judgeSolves` también dice "no" a prometer corregir / acreditar / pagar. Pendientes bajos: costo de los controles extra, tests de mutación.

### #260z26 (2026-12-29) — Soporte con IA: los 7 puntos para acercarse al 99% (owner: "hacé todo para mejorar")
1. **Silencio de 2 h tras un agente:** revisado — es solo del modo RESPONDER (`pauseHours`, configurable en el panel). En PROPONER (el modo en uso) la espera ya era de 15 min. Sin cambio de código; mi suposición era errónea.
2. **Repregunta:** hasta dos preguntas seguidas; la segunda es fija y más concreta ("¿Es por una carga, un retiro, un bono u otra cosa?"). Después, persona.
3. **Con comprobante / retiro pendiente** contesta sola solo información pura (ni la pregunta ni la respuesta hablan de plata, bonos, cuentas, usuario o clave); chat abierto y reloj de demora sin frenar.
4. **Aprender de lo que el agente escribió en lugar de la propuesta:** ese ejemplo va primero y marcado para la IA en la próxima pregunta parecida (ya se usaba como ejemplo; ahora pesa más).
5. **Prompt:** pedir / preguntar por un bono ya no es "reclama un premio ⇒ persona": contesta con lo que figura en los datos o en lo aprendido; si no figura, no sabe.
6. **Limpieza de lo aprobado:** revisión automática de a 8 cada 10 min de las respuestas de agentes ya aprobadas; la que no contesta su pregunta vuelve a pendiente (deja de usarse).
7. **Mínimo para "dominado":** 3 aceptadas (3 clientes, ninguna sola mala) para información pura; 5 para todo lo demás.
- Tests 454 OK. Nada probado con la IA real. Decisiones que cambian reglas anteriores de `CLAUDE.md` (#260y "no bajar esos mínimos", "no sale sola con plata pendiente"): autorizadas por el owner en este pedido, con el alcance acotado de arriba.
- **#260z26b (auditoría de #260z26: NO aprobada → corregida):** ALTO: con algo pendiente y 3 aceptadas salían solas frases como "ya lo estamos viendo", "Listo, ya quedó", "El mínimo es de $2.000", "te damos 2000 de bienvenida" — `plainInfo` solo miraba una lista de palabras. Ahora además: sin cifras / $ / %, sin `statesMoney` / `replyPromises`, sin frases de espera; y con algo pendiente la respuesta pasa por `judgeSolves`. MEDIOS: un tema de información con 5+ aceptadas vuelve a tolerar una mala (regla del owner: no exigir cero errores); la revisión de lo aprobado toca solo lo que aprobó la revisión automática, con más de 3 días, y deja un intento libre para que el tema se vuelva a aprender; el ejemplo "corregido por el equipo" solo se adelanta si es bien parecido (≥ 0,6) y su etiqueta ya no es una orden. Pendientes bajos anotados por la auditoría: los frenos de código no cubren "tenés un bono del 50%" (en PROPONER lo ve un agente o hacen falta 5 aceptadas; en RESPONDER depende del prompt y del manual); la auditoría de atención cuenta la respuesta sola como "contestado" aunque quede un comprobante (el reloj de demora sí sigue); un 👎 a la primera pregunta no frena la segunda; `_sbLearnedRecheck` sin test ejecutado. Tests 457 OK.
- **#260z26c (segunda auditoría de los 7 puntos: faltaba un arreglo):** sin nada pendiente, con el mínimo de 3 salían solas y cerraban el chat frases como "Está pendiente, en un rato sale" o "Ya lo revisamos y te avisamos". Ahora TODO lo que entra por el mínimo de 3 (menos de 5 aceptadas) pasa por `judgeSolves`; con 5+ queda igual que antes de #260z26. Un monto en palabras ("dos mil") tampoco es información pura. Residuo conocido: "el doble" y parecidos dependen del control con IA. Tests 459 OK.
- **Cierre #260z26 (2026-12-29):** tercera auditoría: #260z26c **APROBADA para desplegar** (604 corridas del `_sbRun` real contra la versión anterior). Residual anotado, sin tocar (no sumar listas): montos en palabras fuera de `_NUMW` ("doscientos", "veinte lucas", "el doble") siguen contando como información pura; con menos de 5 aceptadas los frena solo `judgeSolves`. Con 5+ aceptadas y sin nada pendiente una frase de estado ("Está en proceso") sale sin ese control: es el comportamiento anterior a hoy. **Próximo paso:** captura del panel con 🧭 a los 2–3 días de desplegado y atacar el motivo más grande.
- **Estado (2026-12-29, dicho por el owner):** `main` (#260z26c) DESPLEGADO, con la IA más barata (Haiku) a propósito. Plan acordado: 2–3 días así → captura del panel (🧭 + 🎯 + tabla) → atacar el motivo más grande; recién después probar un modelo mejor desde el panel (primero Sonnet, luego Opus si hace falta) y comparar "enviadas tal cual" / "contestó sola" entre períodos. No cambiar modelo y código a la vez. Pendiente ofrecido: sumar las versiones 5.6 de Sonnet / Opus a la lista de modelos (mismo precio).

### #263 (2026-12-29) — El chat se cierra solo a los 3 s de una carga automática
- **Pedido del owner:** "si se hace una carga automática, que no quede el chat abierto, que a los 3 seg se cierre solo (si no fue cerrado por el agente manual)… para que se sepa que hubo una carga pero que desaparezca sola".
- **Qué hace:** al terminar bien `hgcashAutoCarga` (solo la automática; la asignada a mano desde la bandeja no), `_autoChargeCloseSoon` espera 3 s y pasa el chat de Abiertos a Cerrados (`closedBy: 'system (carga automática)'`, aviso `chat_closed` al panel). Sin llave: es el comportamiento pedido.
- **Queda abierto si:** el cliente escribió después de la carga; tiene un retiro sin terminar; hay un pase a una persona o una imagen posterior sin atender (`_sbPendingForHuman`). Si el cliente escribe después, se reabre solo como siempre.
- **Límites:** el temporizador vive en memoria (si el proceso se reinicia en esos 3 s, ese chat queda abierto); un mensaje del cliente ANTERIOR a la carga y sin contestar ("¿y el bono?") no frena el cierre.
- **Sobre el otro pedido del mismo mensaje** (que el mensaje aceptado figure como del agente y por dentro diga que lo generó la IA y quién lo aceptó): ya funcionaba así desde #260x (nota interna "🤖 Respuesta de la IA, ACEPTADA por <agente>"). Sin cambio.
- Test: `node scripts/test-auto-charge-close.js` (9 OK).
- **#263b (auditoría: aprobada, con dos huecos medios tapados):** tampoco cierra si el reloj de demora volvió a correr (`pendingSince`: el cliente escribió después de ver "acreditado") ni si hay otro comprobante suyo sin resolver en la última hora; al cerrar deja una nota interna. Test 12 OK.

### #264 (2026-12-29) — Regalo a un jugador con bono activo: modo nuevo "SUMAR" (jugaygana.io ahora suma los bonos)
- **Contexto (capturas del owner del grupo de soporte de 1girox):** el owner había pedido que un jugador pudiera tener dos bonos sin que el nuevo pise al anterior. Soporte contestó el 20/12 ("ya está resuelto lo de bono sobre bono: ahora se puede sumar un bono nuevo al que el jugador ya tiene activo sin perder el avance…; y si no se suma, el nuevo reemplaza al anterior y el saldo de bono que quedaba no vuelve al agente") y el 29/12 ("los bonos nuevos se suman a un bono que el jugador ya tiene activo, en lugar de reemplazarlo. No tenés que hacer nada especial"). No mandaron manual nuevo; las dos respuestas no dicen exactamente lo mismo y NO lo comprobamos nosotros.
- **Riesgo detectado:** si la plataforma ya suma, el modo UNIFICAR (#222, el de fábrica) le da de más: otorga "viejo + regalo" y el viejo ya no se debita. El control de siempre lo detecta al primer caso con bono anterior > $100 (paga de más esa vez, se apaga y pasa a depósito + Telegram "UNIFICACIÓN DE BONOS APAGADA").
- **Qué se hizo:** modo `stack` en `Config['bonusRolloverGlobal'].fallback` (COMANDOS → Rollover de regalos y bonos → "SUMAR"): `girox.creditGift` otorga el bono SOLO por el regalo. Control: si el saldo sube bastante menos que el regalo (la plataforma pisó el anterior) → hook con `kind:'stack'` → vuelve a `deposit` + Telegram "SUMA DE BONOS APAGADA" pidiendo reponerle a mano. Con un bono cumplido sin reclamar no suma (depósito, como en unificar). NO es el modo de fábrica: lo elige el owner.
- **Sin saber:** si el bono sumado lleva su rollover aparte o comparte la barra; qué pasa con resto de bono entre $50 y $100 (el control no lo ve). Probar con UN jugador antes de confiar.
- Réplica pendiente (no hecha): CARGASGIROXactivo (origen del #236–#239), BUFFALOGIROX y las demás apps que usan jugaygana.io tienen el mismo riesgo con UNIFICAR.
- Test: `node scripts/test-gift-fallback.js` (22 OK). Panel `v155`.
- **#264b (auditoría: aprobado desplegar; pidió reforzar el control antes de prender SUMAR):** el control mira primero el bono bloqueado que devuelve la plataforma (detecta el pisado con bonos chicos y aunque el jugador apueste en el medio); sin saldo ni bloqueado ⇒ también se apaga ("sin comprobar"); el Telegram pide VERIFICAR antes de reponer; el panel manda el modo solo si cambió (una pestaña vieja ya no lo pisa). Dato del owner (captura): UNIFICAR se apagó sola el 04/12 (regalo $2.000, bono anterior $2.000, saldo +$4.000) y desde entonces va por depósito. Residuales: si al "sumar" la plataforma cambia el ROLLOVER (barra, multiplicador) el control no lo ve; el primer jugador de un pisado pierde su bono hasta que se le reponga a mano; el botón Bonificación / lotes con multiplicador explícito van directo a /bonus sin este control (ya era así). Test 24 OK. Panel v156.
- **Cierre #264 (2026-12-29):** revisión de #264b **APROBADA para desplegar** (72 combinaciones + 20 bordes contra API simulada). Para PRENDER SUMAR: jugador en jugaygana.io con bono bloqueado > $50 y nada a reclamar, en un momento sin lotes / reembolsos masivos; mirar el log `[girox] suma de bonos de <user>: bono bloqueado después $X (esperado ~$Y)` — si sale `$?` la plataforma no manda el desglose y el control queda en el respaldo por saldo (no dejarlo prendido en masa). Pendiente bajo: `_playerBalances` toma un saldo ausente como 0. Nada comprobado contra la plataforma real.
- **Estado (2026-12-29, dicho por el owner):** #263 y #264 DESPLEGADOS; el owner va a prender SUMAR y avisar cómo quedó el primer caso (falta saber si jugaygana.io deja dos bonos separados o los junta).

### #265 (2026-12-29) — Multicuenta por banco "dormida": la cuenta activa es la principal
- **Pedido del owner (caso @tigerjose250x / @tigerJose250, mismo titular):** "si es una multicuenta que no carga hace más de 1 semana, que quede como principal la que es activa… hay muchas cuentas que no se les carga el bono automático porque las detecta como multicuenta".
- **Qué hace:** `_bankDupDormant(otrasCuentas)`: si NINGUNA de las otras cuentas del mismo titular cargó en los últimos 7 días (Transaction de carga por id o por nombre, o transferencia vinculada) y ninguna está bloqueada, la carga se trata como de cuenta única: bono general, lote y bono app normales. En la carga automática (`hgcashAutoCarga`) y en la manual. Nota interna "ℹ️ Mismo titular que @X — esa cuenta no carga hace más de 7 días…".
- **Lo que NO vuelve (decisión mía, por seguridad):** el bono de PRIMERA carga (`noFirst` en `_hgcashApplyAppBonus` / `_peekAppBonusAmount` y en el bloque de la carga manual; el cupón no se consume). Sin eso: cuenta nueva cada semana = 100% de primera carga cada semana.
- **No cambia:** los carteles "POSIBLE MULTICUENTA", el chequeo del modal de carga, Alertas de estafa (siguen mostrando el vínculo). Si las dos cuentas cargan en la misma semana, sigue sin bonos como antes. Error de base ⇒ se trata como multicuenta.
- Tests: `node scripts/test-bank-dup-dormant.js` (15 OK); ajustados los textos de `test-general-bonus.js` y `test-dni-cbu.js`.
- **#265b (auditoría: aprobada):** el aviso "instalá la app para el 100% de tu primera carga" ya no sale con multicuenta dormida (no se le iba a dar); la nota interna sale también cuando gana el bono general. Riesgo que queda (decisión de negocio): lo que es "una vez por CUENTA" por el camino de lotes (lote de un solo uso, bono de historia) lo puede volver a cobrar la misma persona con otra cuenta si la primera lleva 7 días sin cargar — conviene que esos lotes duren menos de una semana. El modal de carga sigue mostrando "multicuenta confirmada" aunque después la carga lleve bono (lo aclara la nota interna).
- **Resultado de la prueba real de SUMAR (#264, 2026-12-29, dato del owner):** NO funciona. Bonificación de $1.000 a `argenlia443` con un bono activo de $5.300 (ref `vip-gift-e595026b-548f-458a-bdc8-95f303a4c775`): la plataforma PISÓ el anterior (quedó bloqueado $1.000, el saldo bajó $4.300; en su panel el bono de $5.000 figura "Pisado"). El control lo detectó, apagó SUMAR, volvió a `deposit` y avisó por Telegram. Conclusión: por la Partner API un bono nuevo sigue reemplazando al activo, diga lo que diga soporte (o hace falta un parámetro que no informaron). **No volver a prender SUMAR ni UNIFICAR** hasta tener una respuesta técnica de 1girox y una prueba con una cuenta propia (el 04/12 UNIFICAR mostró lo contrario —no debitó el anterior—: el comportamiento de la plataforma no es consistente). Pendiente del owner: reponerle a ese jugador lo perdido y reclamar a soporte con la referencia.
- **Estado (2026-12-29, dicho por el owner):** #265 (multicuenta dormida) DESPLEGADO; el owner confirmó dejar la regla como está (la principal se decide en cada carga; usar las dos cuentas en la misma semana les saca el bono a las dos). Reclamo a soporte de 1girox por el bono pisado ENVIADO; se espera respuesta. La opción de regalos con bono activo queda en "depósito con rollover".

### #266 (2026-12-29) — Soporte con IA: ahora ve el BONO PROPIO del cliente
- **Lo que mostró el owner (capturas):** con el cartel "BONO AUTOMÁTICO: +100% en su PRÓXIMA carga" a la vista del agente, la IA proponía "¿Me contás un poco más qué necesitás?" a "Hola dice q tengo 100 %", y "Por el momento no hay bonos activos" a "Para pedir el bono". "¿No ve los lotes activos?" — no los veía: ese dato no viajaba al bot.
- **Qué se hizo:** `_sbUserFacts` lee el bono propio del cliente (PromoBonus activo y automático, con las mismas reglas que la carga: franja horaria, historia usable, % efectivo, tope) → `uf.bonus = { pct, cap, hours, blocked }`. `blocked` = multicuenta por banco con otra cuenta activa (#152 / #265): hoy no se le aplicaría solo. La IA recibe la línea "BONO ACTIVO DE ESTE CLIENTE…" y solo marca `bonus_ask`; la respuesta es una frase del CÓDIGO (`supportBot.bonusTemplate`): "Sí, tenés activo un +100% (…) para tu próxima carga. Se suma solo cuando se acredita… Te quedan N horas". Con `blocked` ⇒ a una persona con el motivo, sin prometer nada. De esa respuesta no se aprende nada (no queda un "no hay bonos" aprendido).
- **Límites:** por ahora sale como SUGERENCIA al agente (no sola: la frase cambia con las horas y no se da por dominada); no ve el bono general de carga ni los bonos por código / Telegram (el prompt ahora dice que, si no figura un bono propio, no afirme que no hay: "unknown"). Próximo paso natural: que salga sola con la tilde, y sumar el bono general como dato.
- Tests 466 OK. Sin probar con la IA real.

### #266b (2026-12-29) — correcciones de la auditoría del #266 (no estaba aprobado)
- **A1 (alta):** la frase del bono de UN cliente quedaba en el registro como una respuesta común ⇒ podía volver como "ejemplo del equipo", entrar al manual o darse por dominada y salirle a un cliente SIN bono. Ahora la fila se marca `bonusDato` (modelo + `_mset`) y queda fuera de `caseExamples`, del manual (`_sbManualRun`) y de `mastered`; en PROPONER la frase del bono no sale sola (`if (m && r.bonusBy) m = null`); el prompt dice que sin el dato tampoco afirme que tiene un bono.
- **A2 (alta):** el reemplazo tapaba un pase a persona pedido por la IA ("cargué y no me llegó nada ni el bono"). Cuando la respuesta puede salir sin que nadie la mire (`judgeMoney`), el pase se respeta y al agente le llega el motivo + "tiene activo un +X% sin usar". Cuenta bloqueada: no sale la frase.
- **A3:** bono con franja horaria ⇒ la frase lo dice ("Vale para cargas entre las HH:MM y las HH:MM").
- **A4:** la frase aclara "si a esa carga le toca un bono mayor, va el mayor"; y si el cliente ya cargó DESPUÉS de tener el bono y sigue sin usarse (`blocked:'unused'`, el caso de la captura de RoyalHoracio879) va a una persona con ese motivo.
- B1: con `blocked` la IA ya no recibe el %. Tests 472 OK. Sin probar con la IA real.
- **Queda (dicho al owner):** en modo RESPONDER la frase sale sola con la marca de la IA; un cliente que nunca cargó o transfiere desde otro titular puede no recibir el bono por multicuenta de ESA transferencia (no se puede saber antes).

### #266c (2026-12-29) — segunda revisión del #266 (dos líneas que faltaban)
- `_sbLearnFromLog` no aprende de una fila `bonusDato` (el agente editaba la frase del bono y quedaba como respuesta general); el pase a persona sin texto en el camino de reclamos también deja la marca (`r.reply || r.bonusBy`); un lote para TODAS las cargas (`applyScope:'all'`) no cuenta como "ya cargó y no se aplicó". Verificado con el arnés de la revisión + tests 473 OK. Sin probar con la IA real.
- Residual: en RESPONDER, si la IA escribe por su cuenta "tenés un bono" a un cliente sin bono, solo lo frenan el prompt y el control de plata (riesgo que ya existía). eb2f31d / 1df28c5 nunca se desplegaron.

### #267 (2026-12-29) — Multicuenta: preguntarle al cliente por su otra cuenta (APAGADO de fábrica, llave `dupAsk`)
- **Pedido del owner:** "si no carga automático por la multicuenta, sería ideal preguntarle con la IA si usa su otra cuenta, le das el usuario… si dice que la deshabilitemos le damos de baja la cuenta vieja; si la usa el tío, primo, hermano, queda activa, con la misma función de 7 días".
- **Qué hace:** tras una carga AUTOMÁTICA que quedó sin bonos por multicuenta por banco (una sola otra cuenta, no bloqueada), a los 1,5 s le escribe al cliente una frase del CÓDIGO con el usuario de la otra cuenta (una vez por semana). La respuesta la lee `_sbRun` antes que nada (`_dupAskAnswer`; vale 24 h y solo si la pregunta es lo último que se le escribió): la IA solo CLASIFICA (`judgeDupAnswer`: baja / se usa / no claro).
  - **baja** ⇒ si la otra cuenta no tiene saldo (> $500), retiro sin terminar, comprobante esperando, carga en curso ni mudanza: bloqueo común (reversible desde Usuarios) + marca `dupRetiredAt` / `dupRetiredFor`, nota interna en los dos chats y aviso al cliente. Si tiene algo ⇒ no se toca, se le avisa que lo revisa una persona y nota al agente.
  - **se usa** ⇒ no cambia nada (regla de 7 días).
  - **no claro / IA caída** ⇒ nada al cliente, nota al agente, sigue el flujo normal.
- `_bankDupDormant`: una cuenta bloqueada con `dupRetiredAt` cuenta como cuenta que ya no se usa (antes cualquier bloqueo mantenía la multicuenta dura) ⇒ la que queda lleva los bonos automáticos menos el de primera carga.
- Se prende en COMANDOS → 🧩 Funciones nuevas ("Multicuenta: preguntarle al cliente"); necesita Soporte con IA prendido. Escribe sola en cualquier modo del bot (tiene llave propia).
- Tests: `node scripts/test-dup-ask.js` (24 OK), support-bot 474 OK. Sin probar con la IA real ni con Mongo real.

### #267b (2026-12-29) — correcciones de la auditoría del #267 (aprobado desplegar apagado; NO prender hasta esto)
- **A1:** en modo PROPONER el bot reventaba después de actuar (`end` leía `uf` antes de existir) ⇒ ya no usa `end` en ese punto; la fila queda `skipped` + `bonusDato` (no enseña).
- **A2 (la grave):** se podía bloquear la cuenta de OTRA persona (homónimos, o alguien a quien le transfirió). Ahora se pregunta SOLO con vínculo fuerte (mismo CUIT de 11+ dígitos o mismo CBU / CVU completo, `_dupStrongOr`; nunca por nombre), y la baja sola exige además que a la otra cuenta solo le hayan cargado desde ese mismo CUIT / CBU y que no haya cargado en las últimas 48 h; si no ⇒ persona. El motivo del bloqueo que ve el bloqueado ya no nombra al que lo pidió.
- **A3:** la encuesta ⭐ u otro aviso automático después de la pregunta ya no la anula (solo un mensaje de una persona); la pregunta sale a los 4 s.
- **M1:** si algo falla a mitad de la baja no queda colgado: pasa a una persona con nota. **M2:** la baja a pedido se reconoce por `blockedBy === 'sistema (multicuenta)'` (un bloqueo posterior del panel la vuelve bloqueo común). **M3:** si dijo "se usa", no se le vuelve a preguntar por esa cuenta en 90 días.
- Residual: no mira saldo promocional ni premios sin cobrar de la otra cuenta (bloqueo reversible); el chat queda en Abiertos tras la respuesta; en sorteos la cuenta que queda sigue excluida por multicuenta (igual que #265). Tests: dup-ask 31 OK, support-bot 475 OK.

- **#267c:** 2ª revisión APROBÓ prender. Se agregó el chequeo de que el vínculo por CUIT / CBU siga vigente al momento de la baja. Sabido: un mismo CUIT guardado con y sin guiones según el banco no se reconoce como igual ⇒ en esos casos no pregunta o va a una persona (conservador); una cuenta de un familiar que carga SIEMPRE desde el mismo banco y no cargó en 48 h sí puede darse de baja si el cliente lo pide (reversible, con nota en los dos chats).
