# CLAUDE.md — Contexto del proyecto VIPCARGASANTINO

> ⚠️ **LEER PRIMERO (continuidad entre sesiones).** El owner trabaja en **Tails sin
> almacenamiento persistente**: al reiniciar la PC se borra TODO lo local y vuelve a
> clonar este repo desde GitHub. Por eso el contexto vive ACÁ (en el repo), no en la
> memoria local del asistente.
>
> **REGLA PERMANENTE (los 3 docs vivos):** tras cada cambio significativo (feature,
> fix importante, decisión de diseño) mantené actualizados:
>   1. `WORKLOG.md` — QUÉ se hizo y por qué (diario de sesiones, entrada numerada).
>   2. `docs/ARCHITECTURE.md` — CÓMO funciona (si el cambio altera un flujo, modelo,
>      endpoint o agrega una trampa nueva, reflejalo ahí; corregí lo que quede stale).
>   3. `CLAUDE.md` (este archivo) — solo si cambió algo del CONTEXTO de arranque
>      (estructura, gotchas de primer nivel, reglas de trabajo).
> Commiteá y pusheá a GitHub para que la próxima sesión pueda seguir donde se dejó.
> Esta regla aplica siempre, sin que el owner tenga que pedirlo cada vez. El objetivo:
> que una sesión nueva en Tails sepa TODO leyendo estos docs, sin re-analizar el repo.
>
> Al iniciar una sesión nueva: leé `WORKLOG.md` (estado actual) y `docs/ARCHITECTURE.md`
> (mapa completo de modelos, flujos, front y trampas — actualizado 2026-07-09 tras una
> lectura de punta a punta del repo). Antes de modificar un flujo central, leé además
> el código puntual del área. El código es la verdad; los docs son el mapa.

---

## 🧭 ESTA TERMINAL ES LA CENTRAL DE TODAS LAS APPS (owner, 2026-12-29)

El owner abre **solo esta terminal** (la de `AUTOREEMBOLSOSjygactivo`) y desde acá pide cosas de **cualquiera** de sus apps. Tras
reiniciar Tails vuelve a bajar todo; lo único que es un clon de git con el que se puede hacer `git push` es ESTE repo. Las demás
carpetas de `~/Documents` son **copias sueltas, sin `.git`**: sirven para LEER, pero desde ellas no se puede commitear ni pushear, y
pueden estar viejas respecto de lo que hay en GitHub / producción.

**Las otras carpetas NO siempre están.** Muchas veces el owner baja solo este repo para trabajar SOLO en AUTOREEMBOLSOS: es lo
normal y no hay que pedirle las demás, ni mencionarlas, ni clonarlas por las dudas. Todo esto se usa únicamente cuando él pide algo
de otra app. Si lo pide y la carpeta no está, clonarla de GitHub (punto 3); si no se puede, decírselo.

**Carpetas de `~/Documents` (el repo de GitHub se llama igual que la carpeta, cuenta `jupedro2112-pixel`):**

| Carpeta | Estado local habitual |
|---|---|
| `AUTOREEMBOLSOSjygactivo` | clon de git (este). Acá sí commit + push. |
| `PICAROJAoficial` | copia suelta |
| `BUFFALOGIROX` | copia suelta |
| `CARGASGIROXactivo` | copia suelta |
| `giroxNARDOnuevoo` | copia suelta |
| `PAUTANUEVAsantino` | copia suelta |
| `SANTINOGANAMOS` | copia suelta |
| `VIPCARGASANTINOagostonuevo` | copia suelta |
| `PRUEBAFABIO` | el 29/12 estaba clonado con git (puede no estar tras reiniciar) |

Verificar siempre el estado real al empezar: `for d in ~/Documents/*/; do [ -d "$d/.git" ] && echo "git: $d" || echo "suelta: $d"; done`.

**Cómo trabajar un pedido sobre OTRA app (sin preguntarle al owner cómo):**

1. **Leer primero el `CLAUDE.md` y el `WORKLOG.md` de ESA app** (cada una tiene los suyos, con reglas y trampas propias) y el código
   del área. Las "Reglas permanentes del owner" de este archivo valen en todas.
2. **Para diagnosticar** alcanza con leer la copia suelta, pero avisar que puede no ser lo que está en producción. Si importa la
   versión exacta, comparar con GitHub (`git ls-remote https://github.com/jupedro2112-pixel/<repo>.git refs/heads/main`) o clonar.
3. **Para CAMBIAR algo:** nunca editar la copia suelta dando el trabajo por hecho (no llega a GitHub). Clonar el repo desde GitHub
   en una carpeta aparte — `git clone https://github.com/jupedro2112-pixel/<repo>.git ~/Documents/_git/<repo>` — y trabajar, commitear
   y pushear AHÍ, con los docs vivos de esa app actualizados (su `WORKLOG.md`, etc.) y la auditoría independiente de siempre.
   El 29/12 la sesión de git de esta terminal alcanzaba a leer los demás repos de la cuenta; el login de git se pierde al reiniciar.
4. **Si el clon o el push piden usuario / clave o fallan por permisos:** no insistir ni inventar otra vía. Decírselo al owner en
   simple ("no puedo subir a <repo> desde acá; necesito que inicies sesión de git o lo clones vos") y, mientras tanto, dejar el
   diagnóstico hecho. Si él prefiere subirlo a mano, hacer el cambio en la copia y pasarle la lista exacta de archivos tocados.
5. **Qué se anota dónde:** lo que es de otra app va en los docs de ESA app (cuando se puede pushear ahí). En el `WORKLOG.md` de
   este repo solo una línea de puntero si quedó algo pendiente de otra app que la próxima sesión deba retomar desde esta terminal.
6. Soporte con IA (#260) es un piloto SOLO de este repo: que se trabaje otra app desde acá no es permiso para replicarlo.

## Qué es

Backend de una **sala de juegos** (mercado argentino) que opera como wrapper sobre la
plataforma externa **JUGAYGANA** (`admin.agentesadmin.bet`). Capta usuarios, los crea
en JUGAYGANA por API, gestiona cargas/retiros vía CBU, reembolsos, ruleta, fueguito,
referidos y campañas/publicistas. UX en PWA con notificaciones push (FCM).

**Stack:** Node 20 · Express · MongoDB (Atlas) · Mongoose · Socket.IO (+ Redis adapter
para multi-instancia en AWS EB) · Firebase Admin (FCM) · AWS SNS (SMS OTP).
**Deploy — DOS entornos:**
- **AWS Elastic Beanstalk = PRODUCCIÓN** (vipcargas.com). Secrets por SSM (`SSM_PATH`).
- **Render = PRUEBAS** (`vipcargasantinobackupviejo.onrender.com`). Se prueba ahí y recién
  después va a EB. Sin `SSM_PATH` → los secrets salen de las env vars del dashboard de
  Render (ver `loadSecrets.js:19`). Plan gratis: la instancia se duerme sin uso (primera
  visita ~50 s) y corre en una sola instancia (Socket.IO sin Redis, avisa por log).

⚠️ Las vars que se leen al `require()` (**`PROXY_URL`, `PUBLIC_BASE_URL`**) NO pueden ir en
SSM: se leen ANTES del bootstrap async. En EB van como *environment properties*.

Git remote de ESTE clon: `github.com/jupedro2112-pixel/AUTOREEMBOLSOSjygactivo` (gemelo de
vipcargas para autoreembolsos.com; el hermano vive en `VIPCARGASANTINOactivo`, ex
`VIPCARGASANTINObackupviejo`). Confirmar con `git remote -v`. Git user: jupedro2112-pixel.

> **MUDANZA a jugaygana.io (#197, 2026-11-18) — IMPLEMENTADA usuario por usuario, APAGADA por defecto.** Las dos plataformas
> conviven: `User.platform` (`'jugaygana'` | `'partner'`) dice cuál usa cada usuario y **`src/services/platform.js` (`plat` en
> server.js)** rutea. La mudanza de un usuario (retiro total en la vieja → carga en jugaygana.io, tope $200.000) se dispara al abrir la
> app o cargar, y se controla desde el panel **🚚 Mudanza** (solo admin general). Con el modo en "Apagada" nada cambia. Detalle en
> `docs/ARCHITECTURE.md` §10 y WORKLOG #197; la API en `docs/1girox/` (lo medido en jugaygana.io: `CONOCIMIENTO-EN-PRODUCCION.md` §15).
> La app CREA al jugador en jugaygana.io al mudarlo, con la **key del equipo** que le toca por el inicio de su username (sin
> coincidencia → key general); `User.partnerTeam` lo deja fijo y `plat.keyResolver` firma todo lo suyo con esa key.
> Al terminar la mudanza se **cierra la cuenta vieja** de JUGAYGANA con una clave al azar que no se guarda (#198,
> `plat.lockOldAccount`): nada que necesite la clave del JUGADOR en la vieja puede asumir que un usuario `partner` la tiene.
> Las API keys NO van en ningún archivo del repo: se cargan desde el panel.

## Estructura

- `docs/1girox/` — documentación y código de referencia de la Partner API (1girox / jugaygana.io).
  No lo importa nadie; es el mapa de la mudanza (ver la nota de arriba).
- `src/models/Story*.js`, `src/services/storyAutopilot.js` · `storyImage.js`, `public/js/stories.js` — 📽️ Historias (#237, llave `stories`, APAGADA de fábrica). Detalle en `docs/ARCHITECTURE.md` §15.
- `src/models/AutoNoticeLog.js`, `src/services/autopilotPlan.js` · `retentionJourney.js` · `weeklyReview.js`, `src/utils/arCalendar.js` — 🧭 Centro de avisos + 📏 Revisión semanal (#238, llave `notifCenter`) y 🤖 Piloto automático (#239, llave `autopilot`), APAGADOS de fábrica. Detalle en `docs/ARCHITECTURE.md` §16.
- `src/services/supportBot.js` + `src/models/SupportBot{Learned,Log,Stat}.js` + bloque `#260 SOPORTE CON IA` de `server.js` — 🤖 Soporte con IA (#260, llave `supportBot`, APAGADA de fábrica, PILOTO). Detalle en `docs/ARCHITECTURE.md` §22.
- `src/services/dniCbu.js` + bloque `#242 CBU POR DNI` de `server.js` — 🪪 CBU por DNI (#242, llave `dniCbu`, APAGADA de fábrica). Detalle en `docs/ARCHITECTURE.md` §17.
- `src/services/featureFlags.js` — interruptores (#225): `sorteos` (función nueva, APAGADA de fábrica) y `legacyNotifs` (#231: las notificaciones
  automáticas de siempre — reglas, encuesta y plantillas programadas —, **PRENDIDA de fábrica**; no copiar ese patrón para una función nueva).
  `src/services/sorteos.js` — reglas de los sorteos.
- `src/services/fraudRadar.js` — Alertas de estafa (#232, llave `fraudRadar`, APAGADA de fábrica). `src/services/datosIaService.js` +
  `src/models/{AppSession,DatosIaSnapshot}.js` — Datos IA y medidor de uso (#233, llave `datosIa`, APAGADA de fábrica). Detalle en
  `docs/ARCHITECTURE.md` §13 y §14.
- `src/services/finproService.js` — cliente de Finpro, el SEGUNDO banco con API (#202; hgcash es el primero). Detalle en `docs/ARCHITECTURE.md` §11.
- `src/services/pepepayService.js` + bloques `#243 PEPEPAY` de `server.js` — PEPEPAY, el TERCER banco con API (#243, llave `pepepay`, APAGADA de fábrica). Detalle en `docs/ARCHITECTURE.md` §18.
- `src/services/platform.js` — fachada de plataforma + motor de mudanza (#197). `src/services/giroxService.js` — cliente de la
  Partner API (jugaygana.io). `src/models/PlatformMigration.js` — libro de la mudanza.
- `server.js` (~23k líneas) — entry point. ~180 rutas, authMiddleware inline (~L2477),
  Socket.IO (~L7325), motores cron por setInterval (~L14100+), bootstrap async con SSM
  (final del archivo). Comentario dice "en migración" pero en la práctica sigue
  creciendo acá. (Los números de línea derivan con cada cambio — usar grep.)
- `config/database.js` — el `connectDB` que server.js realmente usa (TTL de mensajes,
  proxy a /src/models). **OJO: hay DOS connectDB** (este y `src/models/index.js`); el
  segundo NO se usa desde server.js. No tocar schemas en config/database.js (sólo
  define ExternalUser y UserActivity; el resto es proxy a /src/models).
- `jugaygana.js` — cliente principal a JUGAYGANA (sesión auto-renovable, proxy opcional).
- `jugaygana-movements.js` — endpoint alterno (deposit/withdraw/balance).
- `src/services/jugayganaService.js` — cliente refactorizado (lo usa referidos).
- `src/services/jugayganaPublisherSessions.js` — pool de sesiones por publicista.
- `src/models/` — schemas Mongoose canónicos (fuente de verdad). Banco: BankMovement,
  BankSweep (bajadas), DailyClose (cierre), CashierSnapshot (saldo cajero JUGAYGANA).
- `src/services/` — lógica (referidos, notificaciones, otp, metaCapi, fbAds, hgcash,
  comprobantes IA, analítica publicistas…).
- `public/` — PWA del cliente (namespace global `window.VIP`, SW único
  `firebase-messaging-sw.js`). `public/adminprivado2026/` — panel admin (~12k líneas
  de admin.js, cookie httpOnly, SW propio `admin-sw.js` con scope /adminprivado2026/).

## Cosas que NO hay que romper (gotchas)

- **CBU por DNI (#242; APAGADO de fábrica, llave `dniCbu` + `Config['dniCbu']`):** todo lugar NUEVO que le muestre o le valide el CBU
  a un cliente pasa por la función central `_cbuForUser(userId)` (nunca `getConfig('cbu')` directo). El especial vive solo en
  `Config['dniCbu']`: no sumarlo a `Config['cbu']`, a la rotación ni a las cuentas de un banco (es una cuenta SIN carga automática).
  `User.dni` guarda SIEMPRE el DNI (nunca CUIT/CUIL), sale solo de `dniCbu.dniFromIdDoc` sobre un campo de ORIGEN, jerarquía manual >
  banco > comprobante, sin pisar. **Defensas que no se aflojan sin el owner:** el banco enseña solo con la carga AUTOMÁTICA de una
  entrante (`LINK_SOURCES` / `LINK_STATES`; nunca lo asignado a mano ni un saliente); el comprobante solo si el DESTINO leído es una
  cuenta nuestra y el origen / ordenante no somos nosotros; Finpro solo con clave de origen inequívoca o la marca `fromCUITSource`.
  Sin la lista automática de documentos NUESTROS (`own.autoOk === false`) ninguna fuente automática aprende (`own_unknown`, #242c/d).
  Aprender el DNI va SIN `await` en los flujos de carga. Los campos `dni*` / `cbuMode*` son `select:false`: no mandarlos a la app, a
  publicistas ni a un log en claro (`maskDni`); las notas internas del chat no llevan el DNI (las ve `comunidad`). No renombrar
  `// ===== #242 CBU POR DNI` / `// ===== fin #242 CBU POR DNI =====`. **#244:** hasta 3 cuentas especiales con tope diario / mensual que
  rotan (`dniCbu.pickAccount`, sin estado); lo cargado sale de las cargas MANUALES marcadas con `_dniCbuDepositAcct`
  (`metadata.dniCbuAcct`): un flujo nuevo de carga manual tiene que marcarlas. Detalle en `docs/ARCHITECTURE.md` §17. Test: `node scripts/test-dni-cbu.js`.

- **Página del casino (#193):** se cambia en COMANDOS → `/sys_casino_url` (solo admin general; vacío = jugaygana44.bet). La PWA la pide en
  `GET /api/config/casino-url`. JUGAYGANA no tiene login automático al casino: solo cambia el link. Usar `getCasinoPlayUrl()`, nunca el
  dominio fijo. Test: `node scripts/test-casino-url.js`.

- **Plata SIEMPRE por `plat.*` (#197):** `plat.depositToUser / withdrawFromUser / creditUserBalance / makeBonus /
  getUserBalance(WithRetry) / getUserNetwinForDateRange` (misma firma que los clientes viejos + `opts` al final). No llamar a
  `jugaygana.depositToUser` ni a `girox.*` directo desde un flujo: se le manda plata a la plataforma equivocada. Si el flujo tiene un
  id natural, pasar `opts.reference` estable (`vip-<flujo>-<id>`); devolución o comisión → `ignoreGlobalRollover:true`. Un resultado
  `code:'migrating'` = la cuenta se está mudando: no se movió nada, tratarlo como fallo común. Para validar un retiro usar
  `plat.withdrawable(saldo)`, no `saldo.balance`; si el saldo viene con `migrating:true` es "reintentá en un minuto", nunca "saldo
  insuficiente" (#201). El candado `User.platformMigrating` solo se suelta donde no hay plata en tránsito (ver ARCHITECTURE §10.3b).
  Test: `node scripts/test-platform-migration.js`.
- **Motor de mudanza — escrituras CONDICIONALES (#226, plata real: la carrera del motor anterior dejó saldo retirado de JUGAYGANA y
  nunca cargado en jugaygana.io):** en `src/services/platform.js` nada "lee, decide y después escribe sin condición". Todo cambio de
  estado del libro va por `_migIf` (condicional a lo que se leyó); el candado del usuario se suelta SOLO con su ficha
  (`_readLock` / `_unlockUserAs`) y desde un estado sin plata en tránsito; se pone SOLO si el libro releído lo justifica
  (`_lockIfTransit`); un libro `failed`/`held` con fase `withdrawing`/`withdrawn`/`depositing` nunca se arranca de cero (`_healInTransit`).
  Leer el comentario "INVARIANTE DEL MOTOR" antes de tocar el motor y correr el explorador de intercalados si se cambia algo
  (ARCHITECTURE §10.3g). No acortar `LOCK_STALE_MS`, `REVIEW_AUTO_MS` ni `REVIEW_INTACT_GAP_MS`.
  La sanación de libros del motor anterior que no asegura el monto va a la revisión "RESOLVER A MANO" (`HEAL_MANUAL`, marca
  `healSeenAt`): **nunca carga sola**, y sus textos (aviso + `BALANCE_DROPPED`) dicen lo mismo en el mismo orden — no tocar uno sin el otro.
- **Desplegar un cambio del MOTOR de mudanza (#226):** pausar NO alcanza (el tick y "Mudar ahora" siguen). Orden: pausar → esperar a
  que no haya libros `running`, revisiones con ventana ni residuos en movimiento (consulta en WORKLOG 226.10) → desplegar TODO DE UNA
  (no por tandas: no pueden convivir dos motores) → no tocar botones de 🚚 Mudanza durante el despliegue → revisar → reanudar.
  Decírselo al owner cada vez que un cambio toque `platform.js`.
- **Toda operación de plata NUEVA hacia la plataforma VIEJA dentro de la fachada llama a `_memAdjust(route, delta, result)` (#226):**
  mantiene al día la memoria `wdFailBalance` de un retiro de mudanza dudoso/rechazado. Sin eso, una carga a la vieja tapa la baja de
  un retiro que aterriza tarde y esa plata no se traslada. Hoy lo hacen `depositToUser`, `withdrawFromUser`, `creditUserBalance` y `makeBonus`.
- **Excepción en un flujo de plata (#226):** un `catch` solo puede liberar la reserva / devolver el premio si la excepción trae
  `platformNotSent === true` (la fachada la marca cuando falló ANTES de enviar). Cualquier otra excepción es AMBIGUA: reserva
  conservada + `_alertMoneyAmbiguous(ctx, userId, username, monto, err, plataforma)` (el 6º parámetro nombra la plataforma en el aviso).
- **Fueguito con reference ESTABLE (#226):** el premio en plata viaja como `vip-fire-<pendingCashRewardId>` (id guardado ANTES de
  llamar a la plataforma). Un resultado ambiguo NO devuelve el premio a pendiente: queda FRENADO en `FireStreak.cashRewardHolds` hasta
  que una persona lo resuelva (`/api/admin/fire/holds/resolve`, "ya entró" / "no entró") o, solo en jugaygana.io, el reintento con la
  misma reference conteste `duplicate`. **Nunca volver a generar la reference por llamada ni reintentar solo un frenado de la JUGAYGANA
  vieja** (ahí nada deduplica). No renombrar los comentarios `// #226 FUEGUITO — premio FRENADO` y `// ===== fin #226 FUEGUITO frenados =====`
  de `server.js` (el test recorta el bloque por esos textos).
- **Retiro estricto solo para el motor (#226):** `jugaygana.withdrawFromUser(..., { strictUnclear:true })` verifica por saldo una
  respuesta que no es ni éxito ni rechazo explícito. Lo usa SOLO la mudanza (y sus residuos); no prenderlo en los retiros de clientes
  sin que el owner lo pida (cambia cuándo un retiro queda "ambiguo").
- **Rollover por tipo de regalo (#205):** todo regalo/bono nuevo pasa `opts.rolloverFlow` (`refund`/`fire`/`roulette`/`bonoAuto`/`bonoManual`,
  o uno nuevo sumado a `GIFT_ROLLOVER_FLOWS` en server.js) a `plat.creditUserBalance/makeBonus`; el owner lo prende/apaga en COMANDOS.
  Sin flujo cae al rollover global. Plata del cliente (devolución, comisión) sigue con `ignoreGlobalRollover:true`.
- **Regalo a un jugador con bono activo = UNIFICAR (#222, réplica #236–#239 de CARGASGIROXactivo; solo jugaygana.io):** con rollover > 0,
  `girox.creditGift` otorga un bono por `bonus_locked + regalo` (`result.mergedOld` / `mergedTotal`); modo en
  `Config['bonusRolloverGlobal'].fallback` (`merge` | `deposit` | `bonus0` | `stack`, COMANDOS → Rollover de regalos y bonos). **#264:** `stack` = SUMAR (la plataforma dice que desde el 20/12/2026 suma el bono nuevo al activo; sin comprobar): el bono sale solo por el regalo, con control de saldo que lo apaga si la plataforma pisó el anterior — no quitar ese control ni hacerlo el modo de fábrica sin que el owner lo confirme con un caso real; todo validador nuevo de `fallback` tiene que aceptar los cuatro valores (uno que no conozca `stack` lo convierte en `merge` = paga de más). **Nunca usar
  `mergedTotal` como monto del regalo** en la contabilidad local. Todo regalo nuevo guarda `..._giftMeta(result)` (o `_giftMetaFields`
  dentro de su `metadata`) y manda `opts.description` empezando por el TIPO en mayúsculas (`REEMBOLSO…`, `REGALO — …`, `BONO…`,
  `COMISIÓN…`, `DEVOLUCIÓN…`): ese texto solo viaja a jugaygana.io. Quien escriba `bonusRolloverGlobal` conserva `fallback`.
  Detalle en `docs/ARCHITECTURE.md` §10.3e. Test: `node scripts/test-gift-fallback.js`.
- **Sorteos (#225, réplica #271 de BUFFALOGIROX; APAGADO de fábrica):** dos llaves — `featureFlags.sorteos` (COMANDOS → 🧩 Funciones
  nuevas, solo admin general) y `Config['sorteos'].enabled`. Toda ruta/motor nuevo de sorteos pasa por `_sorteoGate` / `_sorteosOn()`.
  El bloque de `server.js` va entre `// ===== #271 SORTEOS` y `// ===== fin #271 SORTEOS =====` (los tests lo recortan por esos
  comentarios: no renombrarlos). Premios en plata SOLO por `plat.creditUserBalance` con reference fija `vip-srt-…`, `rolloverFlow:'sorteo'`
  y en pasos (`payTry` → `credited` → Transaction `srt-<ref>` → `paid`); la reference no deduplica en la JUGAYGANA vieja, así que un
  resultado `ambiguous` o un `payTry` huérfano deja el premio FRENADO (`payHold` + `_alertMoneyAmbiguous`) hasta `…/pay-resolve`
  ("ya entró" / "no entró"): **nunca agregar un reintento automático ni borrar `payTry` / `payHold` por otro camino.** #225b: el lock
  del pago dura 30 min y se renueva con un latido mientras la plataforma no contesta; "No entró" se rechaza si el intento tiene menos
  de 30 min, si existe la Transaction o si la plataforma confirmó — **no acortar esas esperas**; `credited` se anota mirando
  `matchedCount` (otro intento ya anotado = "POSIBLE PAGO DOBLE" en `payDouble`). #225c: si la plataforma confirmó y la base no deja
  anotar, queda la marca aparte `_sorteoEnteredGet(ref)` (`Config['srtentered_<ref>']` + memoria): **todo camino nuevo que libere o
  reintente un premio la consulta primero.** El "día por día" de la vieja pide cada día con `plat.oldDayEnd(d)` (fin del día
  ARGENTINO según el formato de fechas activo), nunca con `d + 'T23:59:59Z'`. Lo apostado sale de `_sorteoStats` (jugaygana.io por
  lote; la vieja cada 6 h por jugador, cola por último intento con espera creciente) y **nunca baja**: una lectura menor o sin totales
  (`plat.getOldWagered` → `code:'empty'`) es una lectura fallida, no un 0. La huella del 1° premio espera la lectura final de todos
  (`stat.final`). Detalle en `docs/ARCHITECTURE.md` §12. Tests: `node scripts/test-sorteos-{rules,server,platform,front}.js`.
- **Alertas de estafa (#232) y Datos IA (#233) — réplica del #116 de VIPCARGAS, APAGADAS de fábrica:** llaves `fraudRadar` /
  `datosIa`. Las dos son de SOLO LECTURA: no mueven plata, no bloquean, no frenan cargas ni retiros, no tienen motor. **No colgarles
  acciones automáticas sin que el owner lo pida** (y entonces, detrás de otra llave apagada). "Datos IA" NO usa inteligencia
  artificial ni `Config['aiconfig']`. Sus Config se leen / escriben con `_diaGet` / `_diaSet` (estrictos), no con `getConfig` /
  `setConfig`. **Fechas de Datos IA: siempre por `_diaDay` (= `datosIa.parseDay`), nunca `new Date('YYYY-MM-DD')`** (es medianoche UTC =
  el día ANTERIOR en Argentina; la primera versión calculaba un día corrido). Regalos: los reembolsos y el botón Bonus guardan la
  Transaction SIN `userId` ⇒ usar `ownedBy(ids, names)`. Toda consulta de estos dos servicios va por los modelos envueltos (`timed()`,
  `maxTimeMS` 60 s). Un índice TTL no lleva además `index: true` en el campo (el TTL no se crea). El medidor (`POST /api/activity/ping`) corre con cualquiera de las dos llaves y la app solo avisa si
  `/api/config/access` dice `features.activity:true`. La ruleta en plata se cuenta desde `DailyRouletteSpin`, no desde Transaction
  (`metadata.source:'daily_roulette'` está excluida: no sacarlo). Los bloques de `server.js` van entre `// ===== #232 ALERTAS DE ESTAFA`
  … `// ===== fin #232 ALERTAS DE ESTAFA =====` y `// ===== #233 DATOS IA` … `// ===== fin #233 DATOS IA =====` (los tests los recortan
  por esos comentarios: no renombrarlos). En el panel, los botones de Alertas de estafa van por `data-fr-*` (nada del cliente dentro
  de un `onclick`) y `_diaKpi` es UNA sola función compartida con Sorteos. Detalle en `docs/ARCHITECTURE.md` §13 y §14.
  Tests: `node scripts/test-fraud-radar.js` y `node scripts/test-datos-ia.js`.
- **Historias (#237; APAGADO de fábrica, llave `stories`):** el bono de una historia es un `PromoBonus` (`sourceRuleCode:'historia'`,
  id fijo `st-<historia>-<usuario>`; **tope configurable 1–100, de fábrica 30**, decisión del dueño 2026-12-06, #241) que aplica el camino de los lotes: **no agregar un hook propio en las cargas ni un
  `User.storyBonus`** (se sumarían). El bloque de `server.js` (entre `// ===== #237 HISTORIAS` y `// ===== fin #237 HISTORIAS =====`,
  no renombrar) no acredita plata. El reclamo y el cinturón `_storyBonusUsable` (lo llaman `claimAutoPromoPercent` y
  `_peekLoteBonusAmount`) leen la llave SIN memoria (`featureFlags.isOnFresh`) y el reclamo reconcilia después de crear
  (`_storyBonusReconcile`): no quitar ninguna de las dos cosas (#237b). Imágenes: a la base (`StoryMedia`), nunca a disco, nunca SVG subido ni video; el server no baja
  URLs. Toda ruta nueva de historias pasa por `_storiesGate`; las automáticas tienen llave propia (`Config['storyAuto']`) y van SIN bono.
  **Tope del bono (#241):** `Config['storyBonusCap'].pct` (📽️ Historias → 🎚️ Tope, solo admin general; inválido / sin dato / base caída ⇒ 30,
  nunca el máximo). Se lee SIN memoria con `getStoryBonusCap()` y manda SIEMPRE al aplicar: todo lector nuevo de un PromoBonus de
  historia usa `_storyBonusEffPct(pb)` (hoy: `claimAutoPromoPercent`, `_peekLoteBonusAmount`, `_getActivePromoBonus`), nunca `pb.percent`
  directo — la previa y la reserva tienen que ver el mismo %. Es SOLO del bono de historia: no tocar el 30% de los demás automáticos
  ni ponerle tope a los lotes (los arma una persona; nunca tuvieron el de 30). Detalle en `docs/ARCHITECTURE.md` §15. Test: `node scripts/test-stories.js`.
- **Centro de avisos y Piloto automático (#238 / #239; APAGADOS de fábrica, llaves `notifCenter` y `autopilot`):** mandan SOLOS
  únicamente avisos **sin regalo**. `_anSend` es el único punto que crea sus lotes y fija `giftType:'none'`: **nunca hacer que un
  motor cree algo con bono / fichas ni "propuestas" de un clic sin que el owner lo pida** (los bonos automáticos están apagados).
  Un envío automático nuevo va con fila única en `AutoNoticeLog` (una vez entre instancias; una fila `claimed` vieja no se
  reintenta), lotes de a uno (goteo: el siguiente se crea cuando el anterior terminó — no crear todos juntos, el corte en la base solo no alcanza), llave leída con `isOnFresh` antes de cada uno, horario argentino y dentro de `AN_FEATURES` / `AN_SENDER` (así lo
  alcanza el freno `_anCut`, que pone `recipients.delivery:'cut'`). #238b/#239b: un solo envío automático a la vez (turno `slot-send`:
  el que no lo consigue sale, no espera), topes recontados antes de CADA lote, y el corte es DEFINITIVO para el día (se relee la
  fila, no solo la llave): no sacar ninguna de las tres cosas ni cortar lotes por firma sola. No renombrar los comentarios `// ===== #238 CENTRO DE AVISOS` /
  `// ===== fin #238 CENTRO DE AVISOS + #239 PILOTO AUTOMÁTICO =====`. La Revisión semanal solo recomienda: no aplica cambios.
  Detalle en `docs/ARCHITECTURE.md` §16. Test: `node scripts/test-auto-notices.js`.
- **Bono general de carga (#224, réplica #267/#268/#270 de BUFFALOGIROX):** `Config['generalDepositBonus']` (COMANDOS, fecha de fin
  obligatoria) compite en la carga manual y en `hgcashAutoCarga`: `_generalBonusDecide` (ANTES de acreditar) contra el bono app / lote /
  bono del cajero; **va el mayor, nunca se suman** y si gana el general los otros no se consumen (`_genGo`). Un bono automático NUEVO de
  la carga tiene que sumarse al cálculo de `others` y respetar `_genGo`. Sin el tope de 30% (decisión del owner 2026-12-04: el % lo elige él). Detalle en
  `docs/ARCHITECTURE.md` §10.3f. Test: `node scripts/test-general-bonus.js`.
- **Premio de ruleta en plata = giro + Transaction (#235):** el premio se sigue contando desde `DailyRouletteSpin` (`credited`) y además
  deja una Transaction `type:'bonus'`, `metadata.source:'daily_roulette'`, id `rlt-<giro>`. Todo lector NUEVO que sume regalos
  (`type:'bonus'`) y también lea los giros tiene que excluir esa source (como `_sorteoLocalGifts`, Datos IA y Alertas), o cuenta
  doble; y no sacar las exclusiones que ya están. `reset-user` no borra un giro que ya pagó (`reset-daily` sí, como siempre: solo conserva los que tienen plata en tránsito) (cuenta en el tope del
  día); el reintento de un premio es uno a la vez (reserva de 30 min, `ROULETTE_RETRY_LOCK_MS`: **no acortar**; se suelta solo la
  propia y solo en un fallo limpio) y `won` / `VERIFICAR` exigen `force`. Todo camino que pague un premio de ruleta mira antes la
  Transaction `rlt-<giro>` (si existe, ya entró: no pagar) y anota con `_rouletteMarkCredited` (#235b), nunca con un
  `updateOne(...).catch(() => {})`. Test: `node scripts/test-roulette-prize-tx.js`.
- **Link de acceso (`autologin*`, `?al=`) — un solo sistema (#234):** el admin general siempre; `depositor` y publicistas solo con la
  llave `accessLinkStaff` (apagada de fábrica), el publicista SOLO sobre usuarios con `createdByEmployeeId` = él. Todo emisor nuevo
  usa `_issueAutologinLink` (pasándole `staff` si no es el admin general: marca el token, deja nota en el chat y el rastro
  `accessLinkBy`, #234b) y antes `_accessLinkRateTake` (20/hora por persona); el token nunca va al log ni a la base en claro. Nada
  que no sea la generación escribe `accessLinkBy` / `accessLinkAt`. Test: `node scripts/test-access-link-staff.js`.
- **Chequeos de rol = lista de PERMITIDOS (#236):** `adminMiddleware` deja pasar a `comunidad`; una ruta que decide "quién no puede"
  se olvida del rol siguiente (así `comunidad` podía cambiarle la contraseña al admin general). En una ruta nueva o tocada:
  `if (rol no está en la lista) → 403`. Test: `node scripts/test-admin-change-password.js`.
- **Corte fijo 1-ene-2027 (#204):** desde esa fecha un usuario mudado NO suma lo jugado en la JUGAYGANA vieja (reembolsos / referidos):
  `OLD_NETWIN_CUTOFF_MS` en `platform.js`, hardcodeado a pedido del owner ("irremovible"). No convertirlo en config ni moverlo sin que lo pida.
- **JWT_SECRET y otros secrets** se cargan desde AWS SSM en el bootstrap async, NO al
  `require()`. Por eso hay lazy getters en `src/middlewares/auth.js` y rutas.
- **"No existe en la vieja" (#258):** el motor solo da por inexistente a un usuario con `_oldConfirmsAbsent` + `_oldLifeEvidence` (respuesta
  EXPLÍCITA de la plataforma, dos veces, y sin rastro local). No aflojar `explicit` en `lookupUserOrError` ni saltear esos dos chequeos: un
  "no encontrado" a secas también es una vieja que no respondió.
- **La JUGAYGANA vieja se alcanza por un PROXY con plan de datos (`PROXY_URL`, #256):** si se agota contesta 402 y cae TODO lo de la vieja
  (cargas / retiros de los no mudados, mudanza, lecturas). Ante "no encontrado" / "sin sesión" masivo, mirar primero el proxy. Hay aviso por Telegram.
- **JUGAYGANA es flaky** (Cloudflare → responde HTML). Hay auto-retry + manejo de HTML
  en los clientes. No asumir respuestas inmediatas; reusar los clientes existentes.
- **Referido de un equipo (#257):** el equipo de un jugador lo decide el INICIO de su username; el registro con el código de un cliente de un
  equipo le antepone ese prefijo. Toda ruta que revise / cree el usuario en el registro usa el nombre FINAL (`_referralTeamUsername`), nunca el tipeado.
- **Alta de un jugador desde el panel (#255):** toda ruta nueva de alta hecha por el personal llama a `_staffCreateOnPartner` ANTES de `User.create`
  y corta si falla (con la tilde `newUsersOnPartner` todo jugador nuevo nace en jugaygana.io; nada nuevo se crea en la JUGAYGANA vieja).
  Vincular una cuenta existente con saldo: solo el admin general. Test: `node scripts/test-staff-create-partner.js`.
- **Alta pública = nunca vincular (#248, réplica #279c de BUFFALOGIROX):** un alta sin staff que recibe `alreadyExists` de la plataforma
  (JUGAYGANA vieja o jugaygana.io) rechaza ANTES de crear nada local; vincular sin la clave del jugador = robarle la cuenta. Solo vinculan
  el login (tras validar la clave) y las altas del panel. Test: `node scripts/test-signup-no-link.js`.
- **Login sin clave fija (#249):** importar a un jugador de la JUGAYGANA vieja desde el login exige que JUGAYGANA confirme su clave
  (`jugayganaService.loginAsUser`, `transient` ⇒ 503) y se guarda la REAL; una cuenta importada antes con "asd123" solo entra con esa
  clave si JUGAYGANA la confirma. No volver a crear usuarios con una clave fija ni a aceptar "asd123" como atajo. Test: `node scripts/test-login-no-default.js`.
- **Registro con SMS obligatorio (#166):** `/api/auth/register` exige phone+otpCode; un celular
  = una cuenta (`phoneKey`). `register-quick` está cerrado (410). No reabrir "sin SMS" sin el owner.
- **Registro sólo con invitación (#231, apagado de fábrica):** `Config['registrationMode']` (COMANDOS → 👤 Registro de clientes). Todo camino
  NUEVO de alta pública llama a `_inviteOnlyBlocks(referralCode, campaignCode)` ANTES de mandar un SMS o crear algo (403 `INVITE_ONLY`).
  Es un filtro anterior al SMS, no lo reemplaza. Test: `node scripts/test-registration-mode.js`.
- **Cambiar la clave o el celular con solo el JWT (#230):** fuera del cambio obligatorio (`mustChangePassword`), `/api/auth/change-password`
  y `/change-password/pending` exigen `currentPassword` SIEMPRE (también con teléfono nuevo + OTP: ese código no prueba quién es el dueño),
  y `/pending` no toca un celular ya verificado. No agregar una ruta que cambie clave/celular sin esa prueba. Test: `node scripts/test-change-password-guard.js`.
- **Roles:** `user`, `admin` (todo), `depositor` (solo cargas), `withdrawer` (solo
  retiros), `publisher_admin` (solo crea usuarios de su publicista — lockdown via
  `PUBLISHER_ADMIN_ALLOWED_PATHS`).
- **Auth:** JWT por header Authorization O por cookie httpOnly `admin_api_session`
  (el panel admin usa cookie).
- **Credenciales hgcash (#181):** el token de API y el secreto del webhook pueden venir del
  PANEL (Banco automático → "🔐 Cuenta hgcash conectada", cifrados con `JWT_SECRET` en
  `Config['hgcashCredentials']`) y MANDAN sobre `HGCASH_API_TOKEN`/`HGCASH_WEBHOOK_SECRET` de
  SSM. Toda llamada a hgcash usa `hgcashPay.getToken()`, nunca `process.env` directo; el
  webhook valida con `_hgcashWebhookSecrets()` (panel y/o SSM). Destinos del reenvío de
  webhooks también desde el panel (`Config['hgcashFanout']`).
- **Cuentas hgcash (hasta 3, #194 — réplica #223/#223b de CARGASGIROXactivo):** hasta 3 cuentas cargadas desde el
  panel (cifradas en `Config['hgcashAccounts']` con clave derivada de JWT_SECRET; panel > SSM; lo de una sola cuenta de antes se
  migra solo a `a1`) y UNA activa que se rota con el botón "USAR ESTA" (card "🏦 Cuentas hgcash" de la sección **🏛️ Bancos — Configuración** del panel, #195, debajo de Comandos, solo admin general; también la barra de 🏦 Banco;
  la pueden tocar admin/depositor/withdrawer). La activa paga y es lo que ve el cliente (al activar se reescribe `Config['cbu']`);
  **las cargas entran por TODAS** (el webhook acepta cualquiera de los secretos y etiqueta `BankMovement.accountKey`) salvo que el
  panel diga "solo la en uso" o pause una cuenta (`incomingMode` / `incomingEnabled` → `_hgAccountReceives`; lo pausado queda en la bandeja,
  no se carga solo — todo matcheo automático nuevo tiene que respetar `_hgMovementAutoOff(m)`). Un pago recuerda su cuenta
  (`hgAccountKey`): toda consulta nueva a hgcash sobre un pago existente tiene que pasar `_hgTokenFor(x.hgAccountKey)`, y todo
  flujo nuevo que pague tiene que guardar `hgAccountKey: _hgActiveKey`. No volver a leer `process.env.HGCASH_API_TOKEN` directo:
  usar `hgcashPay.getToken()` / `_hgcashWebhookSecretEntries()`.
- **Dos bancos con API: hgcash y Finpro (#202, réplica #217–#220 de CARGASGIROXactivo + hasta 3 cuentas Finpro):** tres llaves en
  **🏛️ Bancos — Configuración → 🏦 Bancos automáticos**: por dónde ENTRAN las cargas (`hgcash.enabled` / `Config['finpro'].enabled`), por dónde
  SALEN los retiros (`getBankProvider()`) y qué cuenta VE el cliente (`getBankShown()`: solo ese banco reescribe `Config['cbu']`). Las cuentas
  Finpro (`Config['finproAccounts']`, cifradas, panel > SSM) funcionan como las de hgcash: una EN USO, las otras de respaldo. Reglas: un pago
  existente se consulta con **`_fpCtxFor(p.fpAccountKey)`**, nunca con la cuenta en uso; todo flujo nuevo que pague por Finpro guarda
  `fpAccountKey`; `_hgMovementAutoOff(m)` ya cubre los dos bancos (seguir usándolo); un `BankMovement` sin `provider` es de hgcash; nunca se
  reenvía un lote de Finpro sin respuesta (se consulta con `_finproSyncPayout`); un texto nuevo sobre una carga usa `_bankLabel(m.provider)`.
  Las credenciales NO van en el repo. Tests: `node scripts/test-finpro-accounts.js` y `node scripts/test-finpro-webhook.js`.
- **PEPEPAY, tercer banco (#243; APAGADO de fábrica, llave `pepepay` + `Config['pepepay']`, ETAPA 1 = solo cargas entrantes):** todo
  punto que decide por banco (`provider === 'finpro' ? … : hgcash`) necesita su rama `pepepay` o el movimiento se trata como de hgcash
  (cuentas, modo sombra/auto, etiquetas). La cuenta de un aviso sale de la frase que lo firmó (frases distintas por cuenta); sin cuenta
  identificada no carga solo (`_ppMovementAutoOff`). Todavía NO paga retiros, no es "la cuenta que ve el cliente", no rota y no enseña
  DNIs al #242: abrir cualquiera de esas cosas es una etapa nueva con el owner. Credenciales solo desde el panel. Detalle en
  `docs/ARCHITECTURE.md` §18. Test: `node scripts/test-pepepay.js`.
- **Pedir solo el comprobante completo (#250; APAGADO de fábrica, llave `receiptAsk` en COMANDOS → 🧩 Funciones nuevas):** `_receiptAskMaybe`
  solo escribe en el chat; no tocarle plata ni estados de comprobantes, y llamarla SIN `await`. `_receiptMissing` sigue las condiciones
  fuertes de `_comprobanteMatchesMovement` (monto + titular o COELSA): si cambia una, revisar la otra. Textos en `/sys_receipt_incomplete` y `_2`. No renombrar
  `// ===== #250 PEDIR COMPROBANTE COMPLETO` / su `fin`. Test: `node scripts/test-receipt-ask.js`.
- **Registro compartido entre apps (#251; APAGADO de fábrica, llave `sharedLedger` + `Config['sharedLedger'].mode` `warn`|`block`):** todo camino
  NUEVO que acredite una transferencia del banco llama a `_sharedClaim` justo antes de `plat.depositToUser` y suelta (`_sharedRelease`) SOLO
  si la carga seguro no salió. El registro decide solo ENTRE apps: no reemplaza a `claiming` ni a `HgcashCharge`. `BANK_SHARED_URI` va en
  los secrets, nunca en el repo, el panel ni un log. Cada app necesita un nombre distinto. No renombrar `// ===== #251 REGISTRO COMPARTIDO` / su
  `fin`. Detalle en `docs/ARCHITECTURE.md` §20. Test: `node scripts/test-shared-ledger.js`.
- **Carga sin comprobante (#252; APAGADO de fábrica, llave `knownSender`, nace en modo aviso = NO carga):** es plata sin comprobante: no aflojar
  `_knownDecide` (un solo cliente posible, antecedente con comprobante, nombre coincidente) ni los frenos de `_knownOne` sin el owner. Una
  `auto_known` nunca sirve de antecedente ni enseña DNI. **#252b:** modo `receipt` ("esperar el comprobante"): la reconocida se carga recién cuando ESE cliente
  manda una foto que parece comprobante (ilegible, vieja o mal leída); no aceptar una foto cualquiera ni la de otro cliente, una foto = una
  transferencia (`knownUsedFor`), y al disparar se revisa todo de nuevo (`_knownFromWait`). Tras un resultado dudoso la foto queda gastada (no soltarla); volver a 'espera' solo con la transferencia en `pending` (#252d). Con foto, solo `migrating` reintenta sola; un rechazo de la plataforma queda para la carga manual (#252e: no volver a reintentar en paralelo con la nota "cargá manual"). No renombrar `// ===== #252 CARGA SIN COMPROBANTE` / su `fin`. Detalle en
  `docs/ARCHITECTURE.md` §21. Mismo test.
- **Soporte con IA (#260; APAGADO de fábrica, llave `supportBot`, nace en modo APRENDIZAJE = no le escribe a nadie; modo PROPONER #260k = le sugiere la respuesta al agente en el panel y tampoco le escribe al cliente — no hacer que una sugerencia salga sin el clic del agente lo que el agente ENVÍA enseña siempre, salvo que después el cliente reclame (`afterKind:'bad'`; owner 25/12, #260z19 — no volver a exigir `afterKind:'ok'`); cada aceptar / editar / rechazar deja una nota INTERNA con quién fue y qué proponía la IA (no quitarla: es el control del owner); cada sugerencia se RECLAMA en el servidor antes de enviarla (un solo agente, #260m: no volver a enviar primero y anotar después); lo aprendido de reclamos va marcado `sensitive` y solo se usa para proponerle a un agente, nunca en modo responder, #260l):** el bot solo escribe
  en el chat: no tocarle plata ni estados de cargas / retiros / comprobantes. Única excepción, pedida por el owner (24/12, #260p): `_sbCleanOldPayouts` saca de la cola los PEDIDOS de retiro de más de 3 días sin plata en juego (en revisión, sin descuento hecho, nunca enviados a un banco) — no ampliarla a `paying` / `failed` ni a retiros con fichas descontadas. Todo mensaje suyo sale por `_sbSend` (relee la llave sin
  memoria y corta si escribió una persona o el cliente de nuevo) y todo pase a una persona por `_sbHandoff` (el chat queda ABIERTO). No
  aflojar sin el owner: reclamo / plata ⇒ persona (única excepción, pedida por el owner el 24/12, #260t: con una carga ACREDITADA después de su último comprobante (sin comprobante en la charla: en los últimos 30 min) o un retiro recién PAGADO en `uf.money` la IA lo contesta con ese dato, sin cerrar el chat; toda frase que afirma algo de plata (`statesMoney`, o lo que la IA declara en `money_claim`) sale solo si `stateBacked` lo respalda — el detector va por raíz del verbo + tiempo (`_clauseClaims`), no volver a una lista de frases; y cuando está respaldado, lo que sale es la frase del CÓDIGO (`moneyTemplate`), no el texto de la IA; no quitar el segundo control `judgeMoney` (corre siempre que la respuesta puede salir sola; si no contesta, la respuesta no sale) ni aflojar `moneyBacking` / lo que manda el texto del cliente en `backedInfo` (#260z4/z5); una aprendida que afirma plata no sale literal; y antes de que la frase del código salga SOLA corre `judgeTopic` (¿el cliente pregunta por ESE dato?: solo "yes" la deja salir, #260z11) — las listas de frases de `talksOther` son solo el primer filtro: no confiar en ellas ni quitar ese control; toda lectura de cargas del bot excluye `metadata.source:'payout_refund'` — no ampliar esa excepción ni quitar ese cinturón); la IA nunca escribe ni ve un CBU (`_sbHistory` tapa todo mensaje con una cuenta); el CBU de carga no sale si `cbuBlocked` (habla de un retiro o de su cuenta) y los mensajes seguidos del cliente se leen juntos (#260f). Si lo piden lo manda `_sbCbu` con `_cbuForUser` (único uso de `trusted` en `_sbSend`); nada con
  link, teléfono ni @ sale ni se aprueba (`textIsSafe`); una aprobada SOLA (`auto:true`) nunca sale literal, es referencia para la IA;
  si no sabe (`unknown`) no le escribe al cliente; lo aprendido se usa
  solo `approved` (lo aprueba una persona, o la revisión automática `_sbAutoReview` si el owner prendió la tilde `autoApprove`, #260c:
  solo respuestas de AGENTES, nunca lo que propone la IA, y siempre pasando `judgeLearned` + `learnIsSafe`); si le preguntan en serio si es un bot, no lo niega; con un comprobante esperando, un retiro sin terminar o un pase sin
  atender no contesta ni cierra el chat (`_sbPendingForHuman`) — salvo el pedido de CBU, que se manda siempre (owner 24/12, #260o); "pendiente" = posterior a la última carga acreditada. Toda ruta / evento nuevo que le entregue mensajes al CLIENTE pasa por
  `_sbPublicMsg` (no le viaja la marca del bot). Un mensaje nuevo de "persona del equipo" que no sea de un rol del
  panel tiene que entrar en `_sbHumanQuery`, o el bot contesta encima. **#260z6 (owner 24/12):** toda respuesta que el bot manda SOLA se puede marcar "👎 Estuvo mal" (`…/support-bot/solo/:id/bad`); una marcada / corregida no vuelve a salir sola (`mastered` la bloquea sin ventana) — no quitar el botón ni ese bloqueo. **#260y:** en PROPONER una respuesta solo sale sin el clic del agente con la tilde `autoSolo` (apagada de fábrica; la prende el owner) y si `supportBot.mastered` lo da por dominado (de las últimas 8 resueltas: 5+ aceptadas tal cual, 3 clientes, ninguna corregida; pregunta y respuesta tienen que decir LO MISMO — `_sameAsk` / `_sameAnswer`, no aflojarlos) — no bajar esos mínimos ni dejar que salga sola con reclamo / plata pendiente / un agente atendiendo. **#260z17 (owner 25/12):** la frase de plata del código (`moneyTemplate`) también puede salir sola con la tilde, por otro camino: control de tema "yes" + `supportBot.topicTrusted` (15 aciertos del control contra agentes en las últimas 30, máx. 2 por cliente, hasta 2 desacuerdos tolerados; una que salió SOLA y estuvo mal corta la confianza; dato de los últimos 30 min, #260z19) — no bajar esos mínimos, no saltear `judgeTopic`, y nunca con retiro abierto / comprobante sin resolver. **#260r:** el bot arma SOLO su manual leyendo las respuestas de los agentes (`_sbManualRun` → `Config['supportbotmanual']`, con la tilde `autoApprove`): no pedirle al owner que cargue datos a mano ni que apruebe nada; la parte `sensitive` del manual solo va en modo PROPONER; no aflojar `manualClean` / `manualAgentText` (ninguna cuenta entra al manual) ni leerlo con `getConfig` al armarlo. **#260s:** cada dato del manual lleva sus pruebas y las cuentas las hace el CÓDIGO (`supportBot.manualApply` / `manualUsable`), no la IA: se usa con 3 clientes distintos, se cae si lo nuevo lo contradice, lo temporal vence a los 3 días sin aparecer — no volver a dejar que la IA reescriba el manual ni bajar `MANUAL_MIN_CLIENTS` sin el owner. **#260z24 (owner 29/12: "¿por qué lo toma como reclamo?… que actúes más solo, que sea todo IA 99%"):** (1) COMPARAR POR IDEA — si `mastered` no da por palabras, un control con IA (`judgeSameAsk`) dice cuáles de las preguntas ya resueltas piden lo mismo y `mastered(..., { same })` hace las MISMAS cuentas (5 aceptadas tal cual, 3 clientes, ninguna corregida, misma respuesta comparada por el código, mismos números): no dejar que la IA haga las cuentas ni mandarle preguntas que no pasen `topicQSafe`; (2) lo que el detector de frases toma como RECLAMO ("quiero mi bono del 50%") también puede salir solo en PROPONER con la tilde, por `soloCheck('complaint', …)` contando SOLO filas de reclamo — nunca una frase de plata, nunca una frase de espera (`isFiller`), nunca con comprobante / retiro pendiente, pasa por `judgeMoney` y por `judgeSolves` (solo sale si RESUELVE sola: nada de "lo revisa el equipo" ni del estado de su plata — no quitar ese control), no frena el reloj de demora (`keepClock`), cuenta como pase y el chat queda abierto; lo decidido por idea nunca cierra el chat y una respuesta marcada 👎 lo frena con cualquier redacción (`markedAnswer`); en RESPONDER un reclamo sigue yendo a una persona; (3) la respuesta que sigue a la pregunta "¿qué necesitás?" no cuenta para el tope de una sola cada 10 min. No arreglar `HARD_COMPLAINT_RE` con más frases: este es el camino. **#266 (owner 29/12):** el bot ve el bono PROPIO del cliente (`uf.bonus`, leído con las reglas de la carga) y la respuesta a "¿y mi bono?" es una frase del código (`bonusTemplate`), nunca el texto de la IA; con `blocked` (multicuenta activa) va a una persona — no prometerle un bono que la carga no le va a dar: si cambia una regla que decide si el lote se aplica, revisar `uf.bonus`. **#260z26 (owner 29/12: "hacé todo para mejorar"):** (a) repregunta: hasta DOS preguntas seguidas del código (`ASK_AGAIN` es la segunda y última; no agregar una tercera sin datos); (b) información pura (`supportBot.plainInfo` en la pregunta Y en la respuesta: sin palabras de plata / bonos / cuentas, sin cifras, $ ni %, sin afirmar ni prometer nada, sin frases de espera ni forma de reclamo — no aflojarlo) se da por dominada con 3 aceptadas de 3 clientes y ninguna sola mala (`MASTER_MIN_INFO`), y todo lo que sale con menos de 5 aceptadas pasa antes por `judgeSolves` (no quitarlo: sin eso salía "ya lo revisamos y te avisamos" con 3 clics); todo lo demás sigue en 5 — no extender el 3 a nada que hable de plata; (c) con comprobante / retiro / pase pendiente la IA igual contesta SOLA información pura (`_info` en `soloCheck`): nunca cierra el chat ni frena el reloj de demora, pasa además por `judgeSolves`, y nada que hable de plata sale en ese estado; (d) `_sbLearnedRecheck` vuelve a revisar de a 8 lo que aprobó la revisión AUTOMÁTICA hace más de 3 días y lo que no contesta la pregunta vuelve a pendiente con un intento libre (no toca lo aprobado por una persona, `manual` ni `sensitive`); (e) en los ejemplos del equipo, lo que el agente escribió en lugar de la propuesta va primero y marcado (`fixed`); (f) el prompt distingue PEDIR un bono de reclamar un premio. El silencio de 2 h tras un agente (`pauseHours`) es solo del modo RESPONDER y lo configura el owner en el panel: en PROPONER la espera es de 15 min. **#260z23 (owner 29/12):** ante un mensaje sin contexto ("bono" suelto) la IA PREGUNTA qué necesita (`clarify` → `r.asks`) en vez de dejarlo a una persona; con la tilde `autoSolo` esa pregunta sale sola sin haberla dominado (no da datos) — la IA solo DECIDE que hay que preguntar: el texto que sale es SIEMPRE una frase del código (`supportBot.askTemplate`, como `moneyTemplate`; no volver a mandar el texto de la IA ni a validar "preguntas" con expresiones regulares), una sola vez (si lo último que le escribió el bot o un agente ya traía una pregunta ⇒ persona), y un 👎 a esa pregunta la frena en los dos modos (`askMarkedBad`); la fila queda marcada `ask` y lo que el cliente contesta no cuenta como queja, nunca cierra el chat y respeta todos los frenos de `soloCheck`: no aflojarlos. No renombrar `// ===== #260 SOPORTE CON IA` / su `fin`. Es un PILOTO
  en esta app: no replicar sin que el owner lo pida. Test: `node scripts/test-support-bot.js`.
- **Carga manual con una automática EN CURSO (#262):** `POST /api/admin/deposit` contesta 409 `AUTO_IN_FLIGHT` (con forzar) si hay un movimiento `claiming` de ese cliente y monto. El aviso es INTERNO (owner 24/12: "que no se vea"): solo al cajero, nunca un mensaje al cliente. Un camino nuevo de carga manual sin transferencia elegida tiene que hacer el mismo chequeo, pegado a la plataforma. **#262c:** la marca `User.manualChargeAt` se escribe SIEMPRE en la carga manual y `hgcashAutoCarga` (sin `assign`) la relee pegada a la plataforma: con una manual del mismo monto en curso no carga sola (`needs_review` + nota interna). No quitar esa relectura ni volver a condicionar la marca a una llave; la marca vale 10 min y se borra antes SOLO si la manual quedó vinculada a una transferencia limpia (`_preClean`: `pending`, sin `chargeError`, de la última hora) o elegida por el cajero (#262e/f: no volver a borrarla por "vinculada" a secas); también avisa si la automática terminó en los últimos 10 min.
- **Cierre del chat tras una carga automática (#263, owner 29/12):** a los 3 s de una carga automática el chat sale de Abiertos (`_autoChargeCloseChat`). Solo cambia el estado del chat; no cerrar si el cliente escribió después, hay un retiro sin terminar o un pase / imagen sin atender. No aplica a la carga asignada a mano. No renombrar `// ===== #263 CIERRE TRAS CARGA AUTOMÁTICA` / su `fin`. Test: `node scripts/test-auto-charge-close.js`.
- **Excepción en `hgcashAutoCarga` (#253):** solo se suelta el candado y se reintenta si la carga SEGURO no salió (`!_sent` o `platformNotSent`);
  después de llamar a la plataforma va a revisión con aviso, y si la plataforma confirmó (`_entered`) queda cargada. No volver a un
  `catch` que reintente todo.
- **Reservas de transferencias (`matchStatus:'claiming'`) — #246b/#246c:** la carga manual sin transferencia elegida la RESERVA
  antes de `plat.depositToUser` (`_hgManualPreClaim`). Todo reclamo NUEVO a `claiming` guarda `claimingAt: new Date()` (sin eso el
  barrido `_bankStaleClaimSweep` no lo ve). El barrido manda a `needs_review` (nunca a `pending`, nunca acredita) a los 30 min:
  no acortar `BANK_STALE_CLAIM_MS`. En el catch de una carga: solo se devuelve a la bandeja si la carga seguro no salió
  (`!_platSent` o `platformNotSent`). No renombrar `// ===== #246c RESERVAS COLGADAS` / `// ===== fin #246c RESERVAS COLGADAS =====`.
  Test: `node scripts/test-dni-cbu.js` (§13–§14).
- **Retiro "VERIFICANDO" (#221):** un envío a hgcash sin respuesta clara deja el retiro `failed` + `hgSendUnknown` + `verifyUntil` (3 min):
  el pago pudo haber salido. Toda ruta que pague, marque pagado, rechace o descarte un `PendingPayout` llama a `_payoutVerifyBlock(payout)`
  primero. El cartel del chat (`?status=chat`) muestra también EN PROCESO y FALLADO: no volver a esconderlos.
- **Salientes del banco SIEMPRE vinculados (#220):** una salida que el banco informa sin vínculo a un retiro o bajada (`outKind:'unknown'`)
  dispara `_alertUnknownOutbound` (Telegram + "POSIBLE PAGO DOBLE" en el chat). Todo flujo nuevo que saque plata del banco tiene que mandar
  su `externalID` / dejar `payoutId` o `sweepId`, o va a alertar en falso. Un pago confirmado por Finpro manda `maybeSendFinproReceipt`
  (comprobante en texto con COELSA, `/sys_payout_receipt_finpro`).
- **Pagos de retiros: candado anti pago doble (#219, incidente 2026-11-20 de $2,4M):** la idempotencia del banco solo vale dentro de UNA
  cuenta. Todo camino que mande un retiro llama a `_payoutResendGuard(...)` antes de reclamarlo, `_payoutNoteSend(...)` justo antes del POST
  al banco y `_payoutNoteResult(...)` con la respuesta. En hgcash el token va EXPLÍCITO (`createCashOut({ token })`, cuenta fijada al empezar
  el pedido), nunca el global de "la cuenta en uso". No aflojar la espera de 2 minutos ni dar por "rechazado" un envío sin respuesta clara.
  Test: `node scripts/test-payout-guard.js`.
- **De qué cuenta sale un retiro (#223):** lo decide `_payoutPickSource` (elegida para ese retiro > `Config['payoutSource']`:
  en uso / fija / la de más saldo) y queda en `req._paySrc`; los dos caminos de pago usan ESA cuenta, no "la que está en uso".
  Un token de hgcash puede ver varias cuentas: la de un perfil la resuelve `_hgPickApiAccount` (fijada a mano > CBU > titular);
  nunca volver a tomar "la primera de la lista". Todo envío pasa la cuenta REAL del banco a `_payoutNoteSend` / `_payoutResendGuard` (`lastSendAccountId`, #223c). Detalle en `docs/ARCHITECTURE.md` §11.4b. Test: `node scripts/test-payout-source.js`.
- **Rotación automática de cuentas (#207):** `_bankRotationTick` puede cambiar SOLA la cuenta en uso (y, entre bancos, `bankShown` /
  `bankProvider`). Nada debe asumir que la cuenta en uso es la misma que hace un rato: seguir usando `hgAccountKey` / `fpAccountKey` del pago.
  Un banco o cuenta nuevos se suman a `_rotSlots()` / `_rotProbe` / `_rotSlotBlocked`. Test: `node scripts/test-bank-rotation.js`.
- **Config sensible desde el panel:** sección "🔐 Config privada" (clave propia hasheada
  en `Config['privateconfigpass']`; hoy: IA de comprobantes en `Config['aiconfig']`,
  prioridad panel > env/SSM > default; SMS Masivo usa esa misma clave). Para una
  config nueva que el owner quiera editar sin SSM, sumarla AHÍ (endpoints
  `/api/admin/private-config/*`).
- **Auditoría de atención (#132):** cada mensaje del cliente pasa por reglas
  (`_auditRulesOnUserMessage`) y cada conversación quieta por la IA (`_auditConversation`);
  resultados en `ChatAudit`, panel 🕵️ Auditoría y Telegram. Un hook nuevo de "mensaje del
  cliente" o de "carga/pago acreditado" tiene que respetar esos puntos de enganche.
- **PLATA y reintentos (incidente #151):** ninguna operación de plata contra JUGAYGANA
  se reenvía a ciegas. `creditUserBalance/depositToUser/withdrawFromUser` verifican por
  saldo ante HTML/timeout y devuelven `ambiguous:true` si no pueden confirmar; todo
  caller nuevo tiene que tratar `ambiguous` como "frenar + `_alertMoneyAmbiguous`",
  nunca como "reintentar" ni "liberar la reserva". **#240:** en un cliente de plata el HTML y toda respuesta sin formato (vacía,
  texto plano, JSON sin `success` ni `error`) se evalúan ANTES que `isSessionError` (que da true para HTML): solo un JSON de rechazo
  por sesión permite renovar y reenviar sin mirar el saldo. No volver a poner "sesión inválida → renovar y reenviar" primero.
  **#240b:** `creditUserBalance` tiene un presupuesto de ~45 s (`CREDIT_BUDGET_MS`; agotado con un intento dudoso ⇒ `ambiguous`) y
  `ensureSession()` un enfriamiento de 30 s tras 3 logins fallidos (devuelve false al instante): no quitarlos ni alargar el
  presupuesto sin medir (sin ellos: 150 s y 54 logins por regalo con Cloudflare sostenido).
  Test: `node scripts/test-credit-no-blind-resend.js`.
- **Bonos automáticos en la carga (#149):** una carga (manual sin bonus o hgcash)
  puede sumar el % de un "Lote con regalo" vía `claimAutoPromoPercent` (reserva
  atómica en PromoBonus). Un flujo de carga nuevo tiene que llamarlo y hacer
  settle/revert; nunca sumar dos bonos automáticos entre sí.
- **Bandeja del banco / cierre diario (#155):** una transferencia hgcash = UNA acreditación.
  Toda carga que venga del banco tiene que dejar el vínculo en las dos direcciones
  (`BankMovement.transactionId`+`chargeSource` y `Transaction.metadata.movementId`), y la
  carga asignada desde la bandeja va SIEMPRE por `hgcashAutoCarga({assign})`. Si no, el
  cierre diario (`src/services/bankCloseService.js`, Telegram 00:05 ART) lo marca.
- **Anti-multicuenta por BANCO (#152):** el titular de origen del movimiento hgcash
  (`BankMovement.fromKey`) es la identidad real. Un flujo de bono automático nuevo
  ligado a una carga tiene que respetar `_findBankMultiAccount` /
  `_bankMultiAccountForUser` (si hay dup → sin bono automático, la carga entra igual).
- **Multicuenta dormida (#265, owner 29/12):** si las otras cuentas del mismo titular no cargan hace más de 7 días y ninguna está bloqueada (`_bankDupDormant`), la que carga lleva los bonos automáticos — MENOS el de primera carga (`noFirst`: no quitarlo, o una cuenta nueva por semana cobra el 100% cada semana). Un bono automático nuevo ligado a la carga usa el mismo criterio (`_dupBank` / `_dupSoft`). No acortar los 7 días sin el owner. No renombrar `// ===== #265 MULTICUENTA DORMIDA` / su `fin`. Test: `node scripts/test-bank-dup-dormant.js`.
- **Multicuenta: pregunta al cliente (#267; APAGADO de fábrica, llave `dupAsk`, owner 29/12):** tras una carga automática sin bonos por multicuenta se le pregunta al cliente por la otra cuenta; si pide la baja, la otra se BLOQUEA sola (segunda excepción a "el bot solo escribe en el chat", pedida por el owner). No aflojar sin él: textos del código (la IA solo clasifica `judgeDupAnswer`, ante la duda `unclear`), una sola otra cuenta, baja solo sin saldo / retiro / comprobante / carga en curso (`DUP_RETIRE_MAX_BALANCE`), nunca mueve plata, nota interna en los dos chats. `dupRetiredAt` es lo que distingue esa baja de un bloqueo por abuso en `_bankDupDormant`: no escribirlo desde otro lado. No renombrar `// ===== #267 MULTICUENTA: PREGUNTA AL CLIENTE` / su `fin`. Test: `node scripts/test-dup-ask.js`.
- **Mensajes automáticos al usuario** son editables desde la sección COMANDOS
  (comandos `/sys_*`). Usar el helper `renderSystemCommand(name, fallback, vars)` para
  cualquier mensaje automático nuevo.
- **Transaction** (cargas/retiros) es permanente (sin TTL). **Message** tiene TTL de 3
  días. La analítica de clientes se basa en Transaction.
- **Hay 4 clientes JUGAYGANA**: `jugaygana.js` (cargas/
  retiros/reembolsos, montos ×100 centavos), `jugaygana-movements.js` (balance +
  makeBonus; ⚠️ sus makeDeposit/makeWithdrawal NO multiplican ×100 — no usarlos para
  plata), `src/services/jugayganaService.js` (referidos/bonus/passwords) y
  `jugayganaPublisherSessions.js` (pool por publicista). Reusar el que use el flujo.
  Sesión: `jugaygana-movements.js` NO tiene sesión propia — usa la de `jugaygana.js`
  (`jugaygana.ensureSession`); los otros dos tienen la suya. Por eso el enfriamiento del login
  (#240b: 30 s tras 3 logins fallidos, `ensureSession()` devuelve false al instante) alcanza
  también a las lecturas de saldo y al motor de mudanza, no solo a los regalos.
  ⚠️ Sus `.error` pueden venir como **objeto**: pasarlos SIEMPRE por `errToString()`
  (exportado por `jugaygana.js`) antes de concatenar/loguear, o sale `[object Object]`.
  Para decidir "existe / no existe" usar `lookupUserOrError` (tri-estado), nunca
  `getUserInfoByName` (colapsa "falló la API" con "no existe").
- **% de referidos por NIVEL (#171):** la tasa de un referidor NO es fija: sale de
  `referralTierService.resolveReferralRate(user)` (override > niveles por referidos activos >
  % plano). Todo cálculo/copy nuevo que muestre o pague comisión usa ESE resolver, no
  `getReferralRateForUser` (sync, sólo conoce el % plano). Nada de premios en plata por
  cantidad de referidos: se estafaban con cuentas falsas (owner 2026-09-29).
- **Bonos automáticos APAGADOS por flags** (owner 2026-06-24): `INACTIVIDAD_DISABLED`
  y `BONUS_STRATEGY_DISABLED` (server.js) + `CHARGE_BONUSES_DISABLED`
  (notificationRulesService) + bonos de encuesta con `bDays=[]`. Tope 30% en TODO lo
  automático (cap de lectura en `_getActivePromoBonus` incluido; el bono de HISTORIA tiene su tope propio
  configurable, de fábrica 30 — #241). **EXCEPCIÓN
  (owner 2026-08-15):** el bono automático de las cargas hgcash con app+notifs
  (100% primera carga / 20% hasta 31-08) — ver WORKLOG #110.
- **Multi-instancia (AWS EB):** los crons son `setInterval` en CADA instancia; su
  idempotencia depende de índices únicos (EncuestaFire.slotKey, InactividadFire.fireKey,
  HgcashCharge.chargeKey, DailyRouletteSpin userId+dateKey). No quitar esos índices.
- **Front frágil:** cientos de `onclick` inline dependen de funciones en `window.*`
  (no renombrar exports sin actualizar el HTML/strings). Tabla de usuarios del panel
  acoplada a `USERS_LIST_FIELDS` del backend (columna nueva ⇒ sumar campo al select).
  Los script/link de `public/index.html` llevan `?v=N`: al cambiar HTML y JS JUNTOS,
  bumpear `?v` y `CACHE_VERSION` del SW al mismo número (sin eso, una carga corre
  HTML nuevo + JS viejo cacheado). Detalle completo en `docs/ARCHITECTURE.md` §7.

- **Lotes y Cronograma (#190):** el POST `/api/admin/notif-batches` es un wrapper de
  `_createNotifBatchFromBody(body, user)`; cualquier validación/efecto nuevo del lote va en esa
  función (así lo heredan las campañas programadas). Las rutas del cronograma son
  `/api/admin/cronograma*` porque `/api/admin/campaigns` YA es de publicistas: no reusar ese path.
  El compositor push (`/api/notifications/send-batch`) es un wrapper de `sendBatchPush` en
  `notificationRoutes.js` (misma regla: lo nuevo del envío va en la función).

- **TDZ en server.js (incidente #133):** `authMiddleware`, `adminMiddleware`, etc. son
  `const` definidos en ~L3270-3400. **Toda ruta `app.get/post(...)` que los use tiene que
  estar DESPUÉS de esa línea** (las funciones sí pueden ir antes: hoisting). Si no, el
  server muere al arrancar con "Cannot access 'X' before initialization" y `node --check`
  NO lo avisa. Ante una ruta nueva, ubicarla cerca de rutas existentes similares.

## Flujo de trabajo del asistente

1. Leer `WORKLOG.md` al iniciar.
2. Hacer el cambio. Validar sintaxis (`node --check` en archivos tocados — no hay
   node_modules local, así que no se puede correr el server; sólo syntax check).
3. Actualizar `WORKLOG.md`.
4. Commitear y pushear a `main` cuando el owner lo pida (o si pidió "todo seguido").

## Reglas permanentes del owner (valen en TODOS sus repos)

- **AUDITORÍA SIEMPRE, SIN PREGUNTAR (owner, 2026-12-24):** "la auditoría se hace siempre… ¿por qué me preguntás siempre?". Después de
  CADA cambio de código (no solo antes de replicar) se lanza un subagente auditor independiente, sin pedirle permiso al owner, y se
  corrige lo que encuentre antes de decirle que despliegue. No preguntarle "¿lanzo la auditoría?": se lanza.
- **Meta del Soporte con IA (owner, 2026-12-24):** "quiero que se maneje al 99% todo la IA, y lo que no sepa responder que ahí sí
  intervenga una persona… quiero reducir personal… que vaya aprendiendo todo solo y mejorando solo, que todo se encamine solo. Ahora al
  principio que pregunte al agente confirmar, pero que esto sirva para aprender al extremo". Todo cambio del bot se mide contra eso:
  que aprenda de verdad de lo que ve, que no se quede trabado, y que cada vez necesite menos a una persona.
- **Soporte con IA: actuar SOLO hacia el 99% (owner, 2026-12-29):** "¿por qué todo tengo que decirte yo qué hacer? Quiero que funcione el
  chat con el cliente 99% con la IA… que tomes la idea general y vayas actuando y corrigiendo vos; ya sabés cómo funciona el negocio y
  qué errores / quejas hay; si la IA no entiende, que repregunte hasta encontrar la solución y dé una respuesta, y si ya no encuentra,
  ahí sí intervenga la persona". Cómo se trabaja desde ahora: (1) al abrir una sesión sobre el bot, pedirle UNA captura del panel
  (la tabla de 14 días + la línea 🧭 "¿Qué pasó con cada mensaje?" + 🎯) y, con eso, atacar el motivo más grande por el que NO resolvió
  sola, sin esperar que él lo señale; (2) no preguntarle decisiones de diseño del bot: decidir, auditar, contarle en simple qué
  cambió; (3) todo freno que manda a una persona tiene que justificarse por plata real en juego, por seguridad o porque de verdad no
  hay respuesta — "es una frase de la lista" no es motivo; (4) ante un mensaje que no se entiende, preguntar antes que derivar; (5) lo
  que no se afloja nunca sigue siendo lo de plata y datos (ver gotcha #260).
- **Lo que manda el agente es lo correcto (owner, 2026-12-25):** "todo lo que conteste el agente está bien, no podemos esperar que encima
  el cliente ponga gracias para que aprenda; no terminaría nunca de aprender… 1 de 10 puede fallar, pero lo normal es que sea así".
  Ningún aprendizaje del bot exige una confirmación extra del cliente: una respuesta que el agente envió enseña, y solo deja de valer
  si el cliente reclamó después. Las medidas de confianza toleran algún error de agente; no exigir "cero errores".
- **99% IA incluye la plata; no preguntarle lo que ya dijo (owner, 2026-12-25):** "quiero que funcione 99% IA, 1% humano que revisa el
  día a día que la IA no se vuelva loca; es más un seguimiento lo que quiero del lado humano… obviamente incluye cuando se relaciona con
  plata, si no queda todo a medias… quiero que seas algo como yo, que no te tenga que ir marcando todas las cosas". No preguntarle si
  algo "puede salir solo": la respuesta es sí, cuando haya un dato real y la confianza esté ganada contra los agentes. Decidir como
  decidiría él y contarle qué se hizo; el humano queda para SEGUIR (panel, 👎), no para aprobar.
- **El bot no se arregla agregando frases (owner, 2026-12-25):** "que no defina cada frase que pueda decir, es imposible; por eso digo
  que vaya aprendiendo siempre". Ante una falla del detector de plata del bot NO sumar ni reescribir expresiones regulares
  (`talksOther`, `PAY_*_RE` son un piso congelado: cada ajuste movía un borde, rondas #260z8–z15). El camino es el control con IA que
  aprende de lo que deciden los agentes (`judgeTopic` + `topicExamples` + la medición `topicScore` del panel, #260z16).
- **El bot no silencia a nadie (owner, 2026-12-24):** "que no silencie a nadie aunque spamee; hay que entender el enojo de la gente si
  pierde". No volver a agregar un silencio / bloqueo de atención por mensajes repetidos, insultos o enojo (#260u).
- **El bot no cree en un solo chat (owner, 2026-12-24):** "que analice varios chats… que no tome como real el primer chat, que vaya
  recolectando y verificando constantemente la fuente; hay cosas temporales que duran unos días". Todo lo que el bot aprenda solo
  tiene que estar visto en varios clientes distintos, volver a verificarse y vencer si deja de aparecer.
- **El bot aprende SOLO (owner, 2026-12-24):** "quiero que aprenda solo y se arme su contexto solo… en una semana tiene que ser experto
  sin necesidad de que yo diga nada" (lo repitió muchas veces). Ante una falla del bot, primero buscar que lo aprenda solo de los agentes
  (manual propio, #260r) o darle el dato desde la configuración que ya existe; no proponerle al owner cargar textos, aprobar o descartar a mano.
- **Soporte con IA sin revisión (owner, 2026-12-19):** "quiero q corra solo, no chequear ni desp corroborar, q aprenda con las respuestas
  del agente y aprenda netamente con eso". Por eso existe la tilde "Aprobar solo lo aprendido" (apagada de fábrica; la prende él). No
  quitarla ni volver a exigir aprobación a mano con la tilde prendida; tampoco aflojar los filtros de esa revisión sin que lo pida.
- **Todo lo de BANCO / CBU se activa desde 🏛️ Bancos — Configuración (owner, 2026-12-15):** "quiero que todo lo que sea BANCO, CBU,
  etc. se active desde BANCOS CONFIGURACION así está todo separado correctamente". Una llave o tarjeta nueva de banco / CBU va en esa
  sección (llaves: sumar a `featureFlags.BANK_KEYS`, bloque "🔌 Funciones de banco"), nunca en COMANDOS. Hoy: CBU por DNI, PEPEPAY (#245) y el registro compartido (#251). Excepción pedida por el owner: la carga sin comprobante (#252) va en COMANDOS.
- **Tope del bono de historia (owner, 2026-12-06):** "máximo 30, pero se puede subir hasta 100% en el panel, obvio todo modificable, pero de base q este tope 30%". El % máximo del bono de una historia es configurable desde el panel (solo admin general), de fábrica 30, entre 1 y 100 — nunca más de 100. Vale SOLO para el bono de historia: el tope de 30% del resto de lo automático no se toca. No cambiar el valor de fábrica ni el máximo sin que lo pida.
- **CBU por DNI (owner, 2026-12-06):** el DNI del cliente se guarda SIEMPRE como DNI (nunca CUIT/CUIL) y solo del documento de QUIEN
  ENVÍA (nunca del titular / banco que recibe); ante la duda no se guarda nada. El comprobante es fuente válida y activa el CBU especial
  por sí solo ("no va a pasar nunca q fingan un dni falso"). Sin DNI conocido ⇒ el CBU de todos. No cambiarlo sin que el owner lo pida. Y nunca
  se le anota a un cliente el documento de una cuenta NUESTRA ni el de un tercero por un vínculo hecho a mano ("que no sea un descontrol").
- **Sorteos — quién ve y quién toca (owner, 2026-12-05):** la sección Sorteos del panel la pueden VER todos los roles del panel; configurar y acreditar premios, solo el admin general (sea o no el owner). No restringir la lectura ni abrir la escritura sin que lo pida.
- **Reenvío de webhooks de hgcash (owner, 2026-12-05):** el destino por defecto del reenvío (a otra app) es INTENCIONAL: sirve para usar la misma cuenta hgcash en dos apps. No quitarlo ni cambiarlo sin que el owner lo pida.

- **Bono general de carga: el % lo elige el owner (owner, 2026-12-04):** el bono general NO lleva el tope de 30% de los bonos
  automáticos ni ningún otro tope de % fuera del rango del panel (1–200%): se configura el bono que el owner quiera. Y va en TODA carga
  manual (también correcciones/devoluciones hechas desde el modal de carga): NO agregar un tilde "sin bono general". No cambiar ninguna
  de las dos cosas sin que el owner lo pida.
- **AUDITAR ANTES DE REPLICAR (owner, 2026-11-25):** cuando un cambio se va a replicar a los demás repos con subagentes,
  ANTES se lanza un subagente auditor independiente que revise errores al detalle y en profundidad sobre lo implementado en el
  repo de origen (se le da el diff y el código, no la conclusión). Recién con sus hallazgos corregidos se replica — y conviene
  hacerlo también antes de decirle al owner que despliegue. Motivo: un subagente que replicaba encontró un error ya desplegado
  (una `function` nueva con el mismo nombre que otra existente, que la pisaba por hoisting). Chequeo mínimo propio antes de cerrar
  un cambio en `server.js`: buscar declaraciones `function` duplicadas
  (`grep -oE '^(async )?function [A-Za-z0-9_$]+' server.js | awk '{print $NF}' | sort | uniq -d` tiene que salir vacío);
  ni `node --check` ni los tests lo avisan.
- **El "reembolso en vivo" (cashback acumulativo) NO se usa (owner, 2026-11-25):** está apagado en todas las apps y no se va a
  usar. No plantear riesgos, pendientes ni trabajo sobre ese flujo salvo que el owner lo pida.
- **NADA SOLO EN LA MEMORIA LOCAL (owner, 2026-11-25):** el owner trabaja en Tails y al reiniciar se borra todo lo local,
  incluida la memoria del asistente (`~/.claude/...`). Toda regla, preferencia o dato que el owner pida recordar se escribe
  en ESTE archivo (sección "Reglas permanentes del owner"), se commitea y se pushea en el momento — y si vale para todas sus
  apps, en el `CLAUDE.md` de TODOS sus repos. La memoria local sirve, a lo sumo, de copia dentro de la misma sesión.
