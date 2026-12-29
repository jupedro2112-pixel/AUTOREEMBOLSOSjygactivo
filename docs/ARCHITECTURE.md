# ARCHITECTURE — Cómo funciona VIPCARGASANTINO

> Mapa arquitectónico para entender el repo y modificarlo sin romper nada.
> **No reemplaza leer el código** del área puntual que vayas a tocar — el código es la
> verdad y este doc puede quedar viejo. Si encontrás algo desactualizado acá, corregilo
> (regla permanente en CLAUDE.md: este doc se actualiza junto con WORKLOG.md).
>
> Última actualización integral: **2026-07-09** (lectura de punta a punta de todo el
> repo: server.js completo, clientes JUGAYGANA, 28 modelos, servicios, PWA y panel).
> Actualización parcial 2026-11-19: §11 nueva — Finpro como segundo banco, hasta 3 cuentas, y "Bancos automáticos" (#202). §10.3 paso 8 — cierre de la cuenta vieja al mudar (#198). 2026-11-18: §10 nueva — mudanza PLANEADA a jugaygana.io / Partner API, material en `docs/1girox/` (#196; nada implementado). Antes, 2026-11-04: **sección propia "🏛️ Bancos — Configuración" en el panel (#195, réplica #224 de CARGASGIROXactivo: todo lo de bancos salió de COMANDOS; mismos ids/endpoints)** y **hasta 3 CUENTAS hgcash con cuenta ACTIVA rotable (#194, réplica #223/#223b de
> CARGASGIROXactivo)** — ver "Cuentas hgcash múltiples" en la auto-carga del banco.
> Los números de línea derivan con cada cambio — usalos como referencia aproximada y
> confirmá con grep.

Índice:
1. Visión general del negocio
2. Modelos de datos y relaciones
3. Ciclo de request / autenticación / roles
4. Integración JUGAYGANA (4 clientes)
5. Flujos principales (paso a paso)
6. Front-end: PWA cliente y panel admin
7. Motores automáticos / crons
8. Convenciones importantes
9. Trampas / "no rompas esto"
10. Mudanza planeada a jugaygana.io (Partner API) — no implementada

---

## 1. Visión general del negocio

Sala de juegos para Argentina que es un **wrapper sobre JUGAYGANA** (plataforma de
juego externa, `admin.agentesadmin.bet`; la web del jugador es `jugaygana44.bet`).
El sistema VIPCARGAS:
- Capta jugadores (pauta/publicistas/referidos/orgánico) y los crea en JUGAYGANA por API.
- Gestiona **cargas** (manuales por agente, o AUTOMÁTICAS vía banco hgcash + IA de
  comprobantes) y **retiros** (self-service con confirmación de agente y pago
  automático por hgcash).
- Da **reembolsos** sobre la pérdida real/NETWIN (**diario, semanal y mensual**, los
  tres con el % del **rango** 🥉🥈🥇 según la pérdida del mes; el diario se eliminó el
  2026-07-28 y se restauró el 2026-08-14), **ruleta diaria**,
  **fueguito** (racha), **bono instalación** (cupón 100% próxima carga; antes $5.000),
  **referidos** (% por NIVEL según referidos activos desde #171: 3→1%, 5→2%, 10→3%, editable en
  panel→COMANDOS `Config['referralMilestones']`; `Config['referralRate']` es el % plano que rige
  sólo con los niveles apagados; antes 7% fijo) y
  **campañas/publicistas** con sub-atribución
  por influencer.
- El "saldo real" del jugador vive en JUGAYGANA; VIPCARGAS guarda atribución, bonos,
  reclamos y el registro permanente de transacciones.

UX del cliente: PWA (`public/`) con chat en vivo (Socket.IO) + push (FCM). En este
repo (gemelo de vipcargas, dominio autoreembolsos.com) la app instalada se llama
**AUTOREEMBOLSOS** (manifest + `apple-mobile-web-app-title`, #124); los textos de
marketing internos siguen diciendo VIPCARGAS. Los
agentes operan desde `public/adminprivado2026/`. Deploy: AWS Elastic Beanstalk
(posible multi-instancia → Redis para socket.io adapter, rate-limits y locks).
Secrets desde AWS SSM cargados async en el bootstrap (final de server.js).

## 2. Modelos de datos y relaciones (`src/models/`)

Todos los modelos canónicos viven en `src/models/`. `config/database.js` los
re-exporta (NO los redefine, salvo **ExternalUser** y **UserActivity** que son
exclusivos suyos) y es el `connectDB` REAL que usa server.js (TTL de mensajes con
autorreparación de índice). `src/models/index.js` tiene OTRO connectDB con las
migraciones de índices de referidos — **NO se usa desde server.js** (solo exporta
modelos); sus migraciones corren únicamente si algo llamara a ese connectDB.

### Núcleo
- **User** — jugadores y staff. Claves: `id` (uuid string — casi todo el código usa
  `id`, NO `_id`), `username` + **`usernameLower`** (copia indexada para búsquedas
  case-insensitive; la mantiene un pre-save + backfill en cada arranque — ver
  `findUserByUsernameCI`), `password` (bcrypt vía pre-save), `role`, `phone` +
  **`phoneKey`** (clave normalizada para unicidad — quita país/0/9 AR), `phoneVerified`,
  `phoneVerificationPending` (bloquea SOLO retiros), `mustChangePassword` (bloquea casi
  todo vía authMiddleware), `tokenVersion` (revocación de sesiones), `isBlocked`/
  `blockReason`. JUGAYGANA: `jugayganaUserId` (numérico — clave para operar sin lookup),
  `jugayganaSyncStatus`, `source`. FCM: `fcmToken` legacy + `fcmTokens[]`
  (multi-dispositivo, `context:'standalone'` = PWA instalada). Atribución:
  `acquisitionCampaign/Source/Influencer/Utm`, `createdByEmployeeId`. Referidos:
  `referralCode`, `referredByUserId`. Meta: `metaFbc/metaFbp/landingUrl`.
  Anti-multicuenta: `registrationIp/UserAgent`. Panel: `tags[]`, `adminNotes`,
  `tagHistory`. Otros: `installBonusClaimed` + cupón `installBonus100Pending/
  GrantedAt/UsedAt/UsedBy` (100% próxima carga por instalar la app), `notificationPlan`,
  `notifMonthlyCounts`, `loginWithoutPassword`, `withdrawalAccount`, `pendingAccessCode`.
- **Transaction** — registro PERMANENTE (sin TTL). `type`: deposit|withdrawal|bonus|
  refund|transfer|referral_commission|fire_reward. `metadata.source` distingue regalos
  ('install_bonus','welcome_gift') y devoluciones ('payout_refund') que se EXCLUYEN de
  los reportes de carga real. **Fuente de toda la analítica.**
- **Message** — chat. **TTL 3 días** (índice sobre `timestamp`, autorreparado en
  connectDB). `senderRole` define el lado; `adminOnly:true` = solo lo ven admins;
  `metadata.kind:'welcome'` = throttle de bienvenida.
- **ChatStatus** — estado de conversación (open/closed/payments/comunidad + category
  cargas/pagos). Se crea recién con ACTIVIDAD del usuario (welcome o primer mensaje),
  no al crear la cuenta. Lleva el reloj SLA (`pendingSince/Preview/Type`).
- **ChatDelay** — snapshot permanente de demoras de atención que superaron el umbral
  (sobrevive al TTL de Message). Umbrales: cargas 2min / pagos 30min (configurables).
- **ChatAudit** (#132) — auditoría PERMANENTE de atención por conversación: `source`
  'ai' (puntaje 1-10 + banderas + resumen + agente responsable) o 'rules' (insulto/queja
  del cliente, mensaje repetido, sin respuesta, cerrado sin responder). `agents[]` para el
  ranking; `alerted` (Telegram), `reviewed`. **ChatRating** (#132) — 👍👎 del cliente tras
  una carga/pago (+ motivo si 👎). ChatStatus lleva `lastAuditMsgAt`/`auditLockAt`/
  `lastRuleAlertAt`/`ratingRequestedAt`.

### Plata / banco automático (hgcash)
- **BankMovement** — cada movimiento que hgcash notifica por webhook. `matchStatus`:
  pending→claiming→shadow_matched|auto_charged|manual_charged|needs_review|duplicate|
  error|ignored. Dedupe por `movementId` único. **`fromKey`** (#152) = titular de
  origen normalizado (`_normName`), indexado; es la IDENTIDAD BANCARIA del candado
  anti-multicuenta (backfill idempotente en cada arranque).
- **Comprobante** — cada imagen que la IA (Claude vision, `claude-opus-5` con salida
  estructurada json_schema desde #126; configurable desde el panel → "🔐 Config
  privada" = `Config['aiconfig']`, prioridad panel > env > default, #128) clasificó como
  comprobante. `dedupeKey` (N° operación normalizado, descartando CBU/CUIT/alias/pedazos
  de CBU/etiqueta sospechosa → `operationNumberRejected`; fallback
  `monto|origen|cbu|fecha|hora` que EXIGE fecha) + `imageHash` (SHA-256) para detectar
  reutilización. Aviso de duplicado en 3 niveles (imagen / N° / solo datos = "posible").
  `bankMatchStatus` para la auto-carga.
- **BankSweep** (#155) — BAJADAS: salidas de hgcash a un CBU externo (financiera) para no
  acumular capital; solo admin general / pagos; externalID `sweep-<id>`; registro permanente.
- **DailyClose** (#155) — cierre diario por `dateKey` ART: `summary`, `cashier` (cruce con
  el cajero JUGAYGANA), `bank` (saldo hgcash), `diffs[]` con `key` estable y `resolved`.
- **CashierSnapshot** (#155) — saldo del cajero de JUGAYGANA tras cada operación de plata
  (`parent_balance`/100) + `opAmount` con signo; TTL 120 d. Base del cruce sistema↔JUGAYGANA.
- **HgcashCharge** — candado de idempotencia de la carga automática: índice único por
  `chargeKey` (coelsaCode) — la MISMA transferencia se acredita UNA sola vez entre
  instancias. Si la carga falla en JUGAYGANA, el registro se BORRA para permitir retry.
- **PendingPayout** — retiro self-service pendiente de que un agente confirme.
  `deductAtPay:true` (flujo actual) = las fichas se descuentan AL CONFIRMAR, no al
  solicitar. `debitConfirmed` = verificación anti-retiro-fantasma (el saldo tiene que
  haber bajado de verdad). `status`: pending_review→paying→paid|failed|cancelled.

### Captación / marketing
- **Campaign** — publicista/pauta. `code` inmutable (va en la URL). Creds JUGAYGANA
  opcionales del sub-agente (`jugayganaPassword` con `select:false`, texto plano) +
  `influencers[]` (lista fija para sub-atribución analítica).
- **CampaignClick** (TTL 90 días), **InfluencerStory** (placement con costo; la
  atribución de registros es por VENTANA HORARIA calculada a demanda en
  publisherAnalyticsService).
- **Referral**: ReferralEvent (atribución, 1 por referido), ReferralCommission
  (cálculo por período `YYYY-MM`, con liquidación INCREMENTAL/delta —
  `settledOwnerRevenue`), ReferralPayout (pagos, soporta múltiples por período).

### Notificaciones / retención
- **NotificationRule** (+ Suggestion con approval-gate 48h, + NotificationHistory con
  tracking de ROI), **NotifTemplate** (tipos: invitacion|regalo|reembolso — bono_50/100
  ELIMINADOS), **ScheduledNotif** (once/daily/weekly, worker cada 60s), **PromoBonus**
  (bono de carga vigente ≤30%, 1 sola carga, cap de LECTURA a 30% en
  `_getActivePromoBonus`), **BonusStrategyConfig** + **StrategyEnrollment** (estrategia
  por voto de encuesta — APAGADA), **EncuestaVote/EncuestaFire** (motor encuesta —
  bonos apagados), **InactividadFire** (motor inactivos — APAGADO).
- **NotifBatch** (#149) — "Lote con regalo": notificación a una lista con % en la carga
  (AUTOMÁTICO en carga manual sin bonus / hgcash, 1ª carga o todas, franja horaria) o
  fichas; modo código (canje exclusivo `POST /api/gift-code/claim`) o ventana. El bono
  es un PromoBonus `sourceRuleCode:'lote'` (`autoApply/applyScope/applyFromMin`);
  `claimAutoPromoPercent` lo reserva atómico en la carga (`/api/admin/deposit`,
  `hgcashAutoCarga`). Motor de envío reanudable (cron 45 s).
- **ScheduledCampaign** (#190, #191) — campaña PROGRAMADA (`kind:'lote'` = body exacto del POST de
  lotes; `kind:'push'` = aviso del compositor `{title, body, segment, batchSize, usernames}`, enviado
  por `notificationRoutes.sendBatchPush` en chunks; `manual:true` = registro de un envío a mano del
  compositor para el calendario). `GET /api/admin/cronograma` suma además lotes enviados a mano y
  ocurrencias de ScheduledNotif como ítems de sólo lectura. Campaña de lote: `payload` = body exacto del POST de lotes,
  `parts[]` (tandas con `runAt`/`status`/`usernames`/`batchId`), `paused/cancelled`. El
  programador `_schedTick` (60 s) la dispara vía `_createNotifBatchFromBody`; la audiencia de
  las tandas se resuelve una vez y se reparte sin repetir. Rutas `/api/admin/cronograma*`.
- **DailyRouletteSpin** — 1 giro/día (índices únicos userId+dateKey y
  username+dateKey). Auto-crédito por `plat.creditUserBalance`; `credit_failed` → retry desde panel (uno a la vez:
  `retryLockAt`, reserva de 30 min, #235 / #235b). Desde el #235 el premio EN PLATA deja además una Transaction `bonus` `daily_roulette` (id `rlt-<giro>`).
- **Review** (1 por user, moderada), **OtpCode** (TTL 5 min, hash bcrypt, 3 intentos),
  **FbAdsWebhookQueue** (cola de reintentos al sistema externo fb-ads),
  **RefundClaim** (índice único userId+type+periodKey contra doble cobro),
  **FireStreak** (racha fueguito + premios pendientes), **Config** (key/value: cbu,
  hgcash, refundTiers (rangos 🥉🥈🥇; refundPercents quedó huérfana en DB),
  fireMilestones, flags de migración one-shot, etc.),
  **Command** (comandos `/...` y mensajes automáticos `/sys_*`, `isSystem:true`).

## 3. Ciclo de request / autenticación / roles

- `authMiddleware` (server.js ~L2477): JWT del header `Authorization: Bearer` o de la
  cookie httpOnly `admin_api_session` (el panel usa cookie). Valida firma HS256, busca
  el User por `id` con select mínimo (`AUTH_USER_FIELDS` — ⚠️ si un chequeo nuevo
  necesita otro campo, sumarlo ahí), chequea isActive/isBlocked/`tokenVersion`.
  publisher_admin: lockdown contra `PUBLISHER_ADMIN_ALLOWED_PATHS`. mustChangePassword:
  solo deja pasar `MUST_CHANGE_PASSWORD_ALLOWED_PATHS` (admins se auto-limpian).
- **Cambio de contraseña (`POST /api/auth/change-password`) — el celular es OPCIONAL (#229):** en el obligatorio (ya lo
  era) y en el voluntario. **La contraseña actual es obligatoria en TODO cambio voluntario (#230):** si
  `mustChangePassword !== true` el server exige `currentPassword` (401 `BAD_CURRENT_PASSWORD`) ANTES de mirar el SMS, haya o
  no teléfono nuevo (el OTP prueba el teléfono nuevo, no al dueño de la cuenta). La PWA muestra "Contraseña actual" en todo
  cambio voluntario y el botón "⏭ Omitir por ahora" (`VIP.auth.skipPhoneAndContinue`) cuando no hay celular verificado. Quien
  no lo verifica no puede RETIRAR (`PHONE_VERIFICATION_REQUIRED`). "Cerrar todas las sesiones" devuelve un `token` nuevo para
  la sesión que pide el cambio.
  **Entrada temporal (`POST /api/auth/change-password/pending`, cuando el SMS no llega):** misma regla de la contraseña actual
  (#230). Sin celular verificado: guarda el del pedido como NO verificado, `phoneVerificationPending:true` y un
  `pendingAccessCode` de 6 dígitos (sirve para entrar mientras siga pendiente). Con celular YA verificado: cambia solo la clave
  y NO toca `phone` / `phoneVerified` / `phoneKey` (`phoneKept:true`). ⚠️ Toda ruta nueva que cambie la clave o el celular con
  solo el JWT tiene que pedir la contraseña actual (o un OTP al celular YA verificado), salvo el cambio obligatorio.
- Middlewares de rol: `adminMiddleware` (admin/depositor/withdrawer/comunidad),
  `depositorMiddleware` (admin/depositor/comunidad), `withdrawerMiddleware`
  (admin/withdrawer), `publisherAdminMiddleware`. Acciones sensibles re-chequean
  `req.user.role === 'admin'` explícito (patrón obligatorio — ver #80).
  ⚠️ **Trampa (#236):** un chequeo de rol dentro de una ruta se escribe como lista de PERMITIDOS, nunca de prohibidos:
  `POST /api/admin/change-password` prohibía `withdrawer` y limitaba `depositor`, y el rol `comunidad` (agregado después) quedó
  pudiendo cambiar la contraseña de cualquier cuenta, admin general incluido. Hoy: solo admin / depositor / comunidad, y una
  cuenta que no es `role:'user'` solo la cambia el admin general. Test: `node scripts/test-admin-change-password.js`. Rutas del
  panel que hoy NO tienen chequeo de rol (deuda, listadas en WORKLOG #236): `/api/admin/cbu`, `login-without-password`,
  `verify-phone`, presupuesto / test-spin / retry-credit de la ruleta, campañas, bonus-strategy, reglas de notificación, etc.
- **`src/middlewares/auth.js` es OTRO sistema de auth** (access 15m + refresh 7d,
  blacklist EN MEMORIA no compartida entre instancias) usado SOLO por las rutas de
  referidos. Lazy getters de JWT_SECRET (SSM carga después del require).
- Secrets: `loadSecretsFromSSM()` en el bootstrap async → NUNCA leer secrets al
  require; leerlos en runtime.
- Cookies admin: `admin_session` (Path=/adminprivado2026) + `admin_api_session`
  (Path=/api), 8h, SameSite=Strict. `GET /api/admin/me` revalida la cookie contra DB
  y devuelve un token fresco para Socket.IO.
- Rate limiting: `generalLimiter` 300/min (keyed por cookie de sesión admin o IP; en
  memoria), `authLimiter` 10/min y `sensitiveLimiter` 10/15min (Redis compartido con
  fallback a memoria — `RedisBackedRateStore`), `smsIpLimiter`/`bulkSmsIpLimiter`/
  `registerIpLimiter` (Redis INCR+EXPIRE con fallback).
- Socket.IO (~L7325): `authenticate` revalida contra DB (isActive/isBlocked/
  tokenVersion). Rooms: `admins`, `user_<id>`, `chat_<id>`. Maps `connectedUsers`/
  `connectedAdmins`. Entrega con ack-timeout 3s → fallback push FCM (socket fantasma).

## 4. Integración JUGAYGANA (4 clientes, cada uno con SU sesión)

| Cliente | Usa | Para qué |
|---|---|---|
| `jugaygana.js` (raíz) | server.js | **Cargas/retiros/bonos/reembolsos.** `ensureSession` (mutex+retry), `lookupUserOrError` (tri-estado found/not_found/error — NO interpretar timeout como "no existe"), `depositToUser`/`withdrawFromUser` (con recovery CREATEUSER si not_found), `creditUserBalance` (bonus, 3 intentos, acepta `jugayganaUserId` para saltear el lookup), `syncUserToPlatform`, `changeUserPassword`, `getUserNet*`, rangos de fecha ART. **Montos ×100 (centavos).** |
| `jugaygana-movements.js` (raíz) | server.js | `getUserBalance(WithRetry)` y `makeBonus` (delega en el anterior). ⚠️ Sus `makeDeposit`/`makeWithdrawal` mandan el monto SIN ×100 y con recovery inferior — **no usarlos para mover plata** (hoy no los usa ningún flujo de plata). |
| `src/services/jugayganaService.js` | referidos, passwords, platform-login | `bonus()` (DepositMoney+childid — NO CREDITBALANCE, regresión PR#189/190), `changeUserPasswordAsAdmin`, `loginAsUser`, `getUserInfo`. |
| `src/services/jugayganaPublisherSessions.js` | publisher_admin create-user | Pool de sesiones por Campaign (creds propias del sub-agente). Firma sha1 de creds → re-login si cambian en DB. |

Además `src/services/referralRevenueService.js` consulta `royalty-statistics`
(**header `X-Token`**, no Bearer) con **`child_user_id` OBLIGATORIO** (sin él devuelve
el agregado GLOBAL del agente → números inflados). ⚠️ **Formato de fecha (#148):** con
"iso" (YYYY-MM-DD en UTC, el histórico) JUGAYGANA corta el día a medianoche UTC =
21:00 ART → el reembolso diario tomaba el día corrido. Formato configurable en runtime
desde 🔐 Config privada (`Config['refundsconfig'].revenueDateFormat`; `datetime_art`,
`epoch_s`, …) con diagnóstico lado a lado para elegir el que coincide con el panel. Es la fuente del NETWIN de
reembolsos Y del revenue de referidos. `jugayganaUserLinkService.resolveJugayganaUserId`
hace backfill al vuelo del id faltante.

**Comportamiento clave:** JUGAYGANA es flaky — responde HTML (Cloudflare) de forma
intermitente. ⚠️ **Plata (#151): NUNCA reenviar un DepositMoney/WithdrawMoney "por las
dudas".** JUGAYGANA puede procesar y aun así responder HTML/timeout. Los tres métodos de
plata verifican por saldo ante un resultado ambiguo y devuelven `{success:false,
ambiguous:true}` cuando no pueden confirmar; el caller debe frenar y alertar
(`_alertMoneyAmbiguous`), nunca reintentar ni liberar la reserva. **#240:** en `creditUserBalance` la respuesta se clasifica en
orden fijo — HTML ⇒ ambiguo (se verifica por saldo) · `success` · cuerpo vacío / texto plano / JSON sin `success` ni `error` ⇒
ambiguo · JSON de rechazo por sesión ⇒ renovar y reintentar (único reintento sin verificar) · otro rechazo JSON ⇒ fallo común. Antes
miraba la sesión primero (`isSessionError` da true para HTML) y reenviaba a ciegas = regalo doble. Pendiente (decisión del owner):
`depositToUser` / `withdrawFromUser` informan como fallo limpio un cuerpo vacío / texto plano (salvo `strictUnclear`), y
`jugayganaService.bonus` (comisión de referidos en la vieja) no verifica por saldo. **#240b:** un regalo tiene PRESUPUESTO de ~45 s de punta a
punta (`CREDIT_BUDGET_MS`; agotado con un intento dudoso ⇒ `ambiguous`, nunca fallo limpio; pasados 30 s no se reenvía) y el login
tiene ENFRIAMIENTO (`LOGIN_COOLING`: tras 3 fallos, 30 s en los que `ensureSession()` devuelve false al instante — vale para todo el
cliente). Límites sin corregir: "aplicado tarde" (solo lo cubre `noRetryAfterAmbiguous`) y los falsos positivos / negativos de
verificar por saldo (WORKLOG #240b). Test: `node scripts/test-credit-no-blind-resend.js`.
Todos los clientes tienen auto-retry + detección de HTML + renovación de
sesión. Montos en **centavos** (×100) al API. Fechas en hora Argentina (ART, UTC-3).
NUNCA asumir respuesta inmediata; reusar estos clientes.

## 5. Flujos principales

- **Registro**: `POST /api/auth/register` — desde #166 (2026-09-18) **SMS OBLIGATORIO**:
  `phone` + `otpCode` (de `send-register-otp`), número único por `phoneKey` entre
  verificados, la cuenta nace `phoneVerified:true`. `register-quick` (sin SMS) responde 410.
  **Sólo con invitación (#231, apagado de fábrica):** `Config['registrationMode']` = `open` | `invite` (COMANDOS → 👤 Registro de
  clientes, solo admin general; cache 30 s, ante un corte de la base conserva el último valor). Con `invite`,
  `_inviteOnlyBlocks(referralCode, campaignCode)` corta `send-register-otp` y `register` (antes del SMS) con `403 INVITE_ONLY`
  salvo código de referido de un cliente real o campaña activa. Aviso: `/sys_register_invite` (vacío ⇒ texto de fábrica, nunca
  "dejar pasar"). La PWA lo lee de `GET /api/config/access` y esconde "Registrarse" (`body.reg-invite`). ⚠️ Un camino NUEVO de
  alta pública tiene que llamar a `_inviteOnlyBlocks` antes de gastar un SMS o crear nada.
  La atribución de pauta va por `campaignCode` en `/register`. Crea en JUGAYGANA
  PRIMERO; guarda atribución, fbc/fbp, registrationIp. Crea ChatStatus solo el flujo
  público (los usuarios creados por admin/publisher NO — evita chats vacíos).
  - `syncUserToPlatform` usa el lookup TRI-ESTADO y devuelve
    `{success, alreadyExists?, jugayganaUserId, jugayganaUsername}` o
    `{success:false, error:<STRING>, code, transient}`. `code` ∈ `LOOKUP_UNAVAILABLE` ·
    `EXISTS_UNCONFIRMED` · `PLATFORM_UNAVAILABLE` · `CREATE_FAILED`; `transient:true`
    = caída de la plataforma, NO culpa del nombre elegido (el front muestra el mensaje
    tal cual, sin el prefijo "No se pudo crear el usuario en JUGAYGANA:").
  - Si CREATEUSER responde "already existing", se re-busca (3× cada 1,5 s) y se VINCULA
    la cuenta existente en vez de fallar — misma red de seguridad que
    `depositToUser`/`withdrawFromUser`.
  - ⚠️ **Vincular una cuenta preexistente de JUGAYGANA es potestad del ADMIN.** El
    registro PÚBLICO (`/api/auth/register` y `register-quick`) rechaza con 400
    `USERNAME_TAKEN` cuando `syncUserToPlatform` devuelve `alreadyExists`: ahí el
    username es la única prueba de identidad, así que vincular permitiría quedarse con
    la cuenta y el saldo de otro. Las altas por admin (`POST /api/users` y
    `POST /api/admin/users`) SÍ vinculan — ya validan que el username no exista local.
    **#248 (réplica #279c de BUFFALOGIROX):** vale para las dos plataformas (en jugaygana.io, `createPlatformUser` con
    `alreadyExists` cae en el mismo rechazo) y el rechazo va ANTES de crear User/ChatStatus/ReferralEvent. El login es el único
    camino público que importa un jugador existente, y solo tras validar su clave en JUGAYGANA. Test: `node scripts/test-signup-no-link.js`.
- **Link de autologin** (alta por agente / migración): `POST /api/admin/users/:id/autologin-link`
  (admin general, nunca sobre staff) genera un token de **un solo uso** con TTL
  `AUTOLOGIN_TTL_HOURS` (72 h) y devuelve `<PUBLIC_BASE_URL>/?al=<token>`.
  ⚠️ El dominio sale de `PUBLIC_BASE_URL` y NO del host del request: el panel se
  sirve desde `ADMIN_HOST` (otro dominio), y como `localStorage` es por ORIGEN,
  un link con el dominio del panel dejaba al usuario logueado en el lugar
  equivocado. Sin `PUBLIC_BASE_URL` seteada, cae al host del request; en la DB va solo
  el SHA-256 (`autologinTokenHash`). Setea `mustChangePassword:true`. El canje es
  `POST /api/auth/autologin` — **POST y no GET porque la vista previa de WhatsApp
  quemaría el token**; el un-solo-uso se garantiza con reserva atómica
  (`findOneAndUpdate` con `autologinUsedAt:null` en el filtro). En la PWA lo consume
  `VIP.auth.consumeAutologinFromUrl()` (auth.js), llamado desde `app.js` ANTES de
  `verifyToken`; limpia el token de la URL con `replaceState` antes de canjearlo.
  **Para el equipo (#234, llave `accessLinkStaff`, APAGADA de fábrica):** prendida, la misma ruta acepta al `depositor` (solo
  cuentas `role:'user'`; `autologinCreatedBy` = `depositor:<nombre>`) y existe
  `POST /api/admin/publisher-admin/users/:userId/autologin-link` para el publicista, SOLO sobre usuarios con
  `createdByEmployeeId` = él y `role:'user'` (ajeno = inexistente = 404; apagada = 404 `FEATURE_OFF`). Las dos usan
  `_issueAutologinLink(req, user, createdBy)`: el token solo sale en la respuesta a quien lo pidió, nunca en el log. El front del
  publicista se entera por `accessLinkEnabled` (lista `…/publisher-admin/users` y respuesta de `create-user`), porque su lockdown no
  lo deja leer `/api/admin/features`; el del depositor, por `_featuresCache.accessLinkStaff`. No hay segundo sistema de links
  (no existe `accessLinkHash` ni `?acceso=`). Test: `node scripts/test-access-link-staff.js`.
  **#234b (auditoría):** `_issueAutologinLink(req, user, createdBy, staff)` — con `staff` (quien no es el admin general) marca el
  token (`User.autologinStaffIssued`), deja el rastro `User.accessLinkBy` / `accessLinkAt` (solo lo escribe la generación; el
  token de instalación de la PWA pisa `autologinCreatedBy` pero NO esos dos), una nota interna en el chat del cliente
  (`_emitAdminOnlyChatNote`) y un `logger.warn`. Antes de emitir, `_accessLinkRateTake(id)`: 20 por hora de reloj por persona
  (`Config['alrate_<id>']` = `{ hour, n }`, vale entre instancias; sin base ⇒ no se emite; 429 `ACCESS_LINK_RATE`). El canje
  (`/api/auth/autologin`) rechaza un token con `autologinStaffIssued` si la llave está apagada (401 genérico, token quemado):
  apagar la llave corta los links ya emitidos por el equipo. La sesión del link no puede hacer nada hasta cambiar la contraseña
  (`MUST_CHANGE_PASSWORD`).
- **Traspaso de sesión a la PWA instalada (solo iOS)**: en iOS la web app de la pantalla de
  inicio tiene su PROPIO storage, separado de Safari → no hereda `userToken` y abre pidiendo
  login (en Android/escritorio sí lo hereda: mismo origen). Fix: `POST /api/auth/pwa-session-token`
  (autenticado, TTL 30 min, NO toca `mustChangePassword`) + `GET /manifest.json?al=TOKEN`
  (ruta ANTES de `express.static`, devuelve el manifest con `start_url: "/?al=TOKEN"`;
  `id`/`scope` intactos o el navegador lo tomaría como otra app). Lo dispara
  `primePwaSessionHandoff()` en ui.js al mostrar las instrucciones de iOS.
  ⚠️ **El `start_url` se abre en CADA arranque de la app**, así que del 2º en adelante el
  token ya está usado: `_runAutologin` falla en SILENCIO cuando ya hay sesión (si avisara,
  el usuario vería un error cada vez que abre la app).
- **Login**: `POST /api/auth/login` (~L3341). `findUserByUsernameCI` con
  `critical:true` (fallback regex SIEMPRE disponible — nadie queda afuera). Importa de
  JUGAYGANA si no existe local, **validando la contraseña contra la plataforma**
  (`jugayganaService.loginAsUser`) y guardando ESA contraseña — nunca una fija. Si la
  plataforma no responde (`transient`), devuelve 503 `PLATFORM_UNAVAILABLE`, NO
  "credenciales inválidas". ⚠️ El atajo histórico que aceptaba `asd123` fue eliminado
  (2026-08-13); pero las cuentas que creamos NOSOTROS en JUGAYGANA todavía nacen allá con
  `asd123`, así que para ésas esa contraseña sigue siendo válida en la plataforma. Soporta login por teléfono, OTP y `temporaryCode`.
  Roles staff reciben las cookies admin. JWT 30d (registro: 90d).
- **Pauta / vanity URL**: `GET /:code` matchea Campaign.code exacto (DB directa) o slug
  del publisher (cache 30s). Setea cookie httpOnly `vip_campaign` (60 días) → el server
  reinyecta el código en CADA carga SPA (`renderIndexHtml`) para que "registro sin SMS"
  sea determinístico (las webviews de Meta rompen localStorage).
- **Bienvenida**: `POST /api/messages/welcome` — mensajes de SISTEMA + upsert de
  ChatStatus. Throttle 24h server-side. Guard `_isStaleClientWelcome` descarta
  bienvenidas-fantasma de PWA cacheadas viejas.
- **Chat**: HTTP `POST /api/messages/send` + socket `send_message` (misma lógica
  duplicada: validaciones, comandos `/`, SLA, comprobantes). Imagen de cliente →
  `analyzeComprobanteFromMessage` (IA, fire-and-forget) → aviso adminOnly
  (duplicado/verificado/manual) → `hgcashMatchFromComprobante`.
- **Carga manual**: `POST /api/admin/deposit` → `jugaygana.depositToUser` (+bonus
  separado tras pausa 700ms; el mensaje al cliente refleja el resultado REAL; si el
  bonus falla → alerta adminOnly). Consume PromoBonus vigente y movimiento hgcash
  pendiente del mismo monto: sin transferencia elegida, se RESERVA (`claiming`, `_hgManualPreClaim`) ANTES de
  `plat.depositToUser` (#246b); confirmada ⇒ `manual_charged` (`_hgManualMarkCharged`); ambigua o excepción después de
  llamar a la plataforma ⇒ `needs_review`; solo vuelve a la bandeja si la carga seguro no salió (`platformNotSent`).
  Sin candidato ⇒ `hgcashConsumeOnManualDeposit` apenas entra la plata + un 2º intento tras el create (#246). El vínculo
  `metadata.movementId` se anota después del `Transaction.create`. Excepción con la carga acreditada ⇒ "ENTRÓ, no la
  repitas"; sin confirmación ⇒ `_alertMoneyAmbiguous` + 502 (#246c). Toda reserva `claiming` guarda `claimingAt`; el
  barrido `_bankStaleClaimSweep` (5 min) pasa a `needs_review` las de más de 30 min (nunca a `pending`, nunca acredita).
  Mensajes `/sys_deposit*`,
  `/sys_reminder`, `/sys_install_app`, `/sys_recover_100`.
- **AUTO-CARGA hgcash** (`POST /api/hgcash/webhook`, firma HMAC sobre rawBody,
  fail-closed en prod; **#181: la firma se acepta con el secreto del PANEL o el de SSM**,
  `_hgcashWebhookSecrets()`): guarda BankMovement → matching contra Comprobantes por
  monto + (N° operación==coelsa/externalID, o nombre de origen + destino consistente)
  dentro de una ventana (60min desde comprobante / 10min desde movimiento). Ambigüedad
  → NO carga. ⚠️ **Si el comprobante muestra un CBU destino, ese CBU tiene que ser
  el nuestro** (`ownCbus` = hgcash.cbu + Config.cbu.number + toCBU del movimiento,
  comparación por sufijo ≥6 dígitos; si muestra ALIAS se compara con
  `Config.cbu.alias`): el titular NO alcanza porque es el mismo en
  todos los proyectos → comprobante a otro CBU queda `bankMatchStatus:'other_cbu'`
  con nota ⛔ al agente y nunca se auto-carga (#125). Al terminar bien (automática o asignada desde la bandeja, hgcash o
  Finpro) manda el `Purchase` a Meta (`content_name:'deposit_hgcash'`, IP / navegador del REGISTRO del jugador, URL de su
  landing) y el aviso a fb-ads — sin esperar respuesta, después de acreditar; un movimiento = un Purchase (#228). `hgcashAutoCarga`: claims atómicos de movimiento y comprobante → modo
  sombra o real → **mínimo $1.500** (menor → needs_review + aviso; era $2.000 hasta
  2026-08-19) → candado
  HgcashCharge por coelsa → guard anti-duplicado (misma carga <8min → needs_review, salvo
  que la carga anterior esté ligada a OTRA transferencia — #131) →
  lectura del saldo PREVIO (sólo si el 20% está en juego) →
  `depositToUser` → Transaction + mensaje + SLA. Fallo → reintentable hasta 3 veces.
  **Bono automático app+notifs** (`_hgcashApplyAppBonus`): 100% primera carga
  **hasta `firstCapARS` ($5.000) + `firstExcessPct` (20%) sobre el excedente** (#164,
  `_hgcashFirstBonusAmount`) / 20% todas (config panel, hasta 31/08). ⚠️ Desde 2026-08-19 el 20% NO se da si el
  cliente tenía **más de $500 de saldo ANTES de la carga**
  (`HGCASH_APP_BONUS_SKIP_BALANCE_ARS`; se le avisa con
  `/sys_deposit_no_bonus_saldo`, editable — vaciarlo lo apaga; si la lectura de
  saldo falla, el bono sale igual, fail-open). El 100% NO tiene esta condición.
  **BANDEJA DEL BANCO (#155):** manda el MOVIMIENTO, no la foto. Todo entrante `done`
  termina en un estado: cargado auto (foto matcheó) · **asignado** por un agente desde
  panel→🏦 Banco (`POST /api/admin/bank/movements/:id/assign` → `hgcashAutoCarga` con
  `assign`, mismo candado/bonos, sin comprobante) · **manual anclado** (el modal Depositar
  manda `movementId`: monto exacto, claim atómico antes de acreditar, `chargeSource:
  'manual_link'`) · vinculado a una carga manual ya hecha (`/link`) · "no corresponde"
  (admin, con motivo). El panel se actualiza por socket `bank_movement` (doc entero) sin
  recargar. `BankMovement.chargeSource/transactionId` y `Transaction.metadata.{movementId,
  origin}` son los vínculos en las dos direcciones que el cierre cruza.
  **Anti-multicuenta por BANCO** (#152): antes de los bonos, `_findBankMultiAccount`
  busca si el titular de origen (fromCUIT > fromCBU > fromKey) ya fondeó a OTRA
  cuenta (estados `BANK_IDENTITY_STATES`). Si sí: la carga entra igual, pero SIN
  bono de app (el cupón install-100 NO se consume), SIN lote y SIN aviso
  "instalá la app"; nota interna "🚨 MULTICUENTA CONFIRMADA POR BANCO". Fail-open.
  La carga MANUAL sólo bloquea el lote automático (`_bankMultiAccountForUser`); el
  bonus del agente es su decisión, y el modal Depositar (`app-bonus-hint`:
  `bankDup` confirmada / `bankPossible` por IA) se lo avisa. `fraud-check` suma la
  razón `bank` (strong).
  **Credenciales hgcash desde el panel (#181, espec #320 del hermano):** card "🔐 Cuenta
  hgcash conectada" en Banco automático (admin general): token de API + secreto del webhook
  cifrados AES-256-GCM con clave derivada de `JWT_SECRET` en `Config['hgcashCredentials']`
  (`_credEncrypt/_credDecrypt`), cargados en memoria al arrancar (+8 s) y cada 60 s
  (`_loadHgcashCredentials` → `hgcashPay.setTokenOverride`, `_hgcashPanelSecret`).
  **Prioridad panel > SSM**; el token se prueba con `getAccounts(token)` antes de guardar y
  al cambiarlo se limpia `hgcash.accountId`. `GET/POST/DELETE /api/admin/hgcash/credentials`.
  Si cambia `JWT_SECRET`, lo guardado no se descifra → cae a SSM y la card avisa.
  **Fan-out** (#94 → #181, espec #326): reenvía el webhook crudo+firma a las OTRAS páginas
  que comparten la cuenta hgcash. Destinos desde el panel (`Config['hgcashFanout'].urls`,
  hasta 5, card "🔁 Reenviar los avisos…", `GET/POST/DELETE /api/admin/hgcash/fanout`, cache
  30 s, estadísticas por destino en memoria); sin ese Config vale `HGCASH_FANOUT_URL`
  ('off' para apagar; ⚠️ el default histórico apunta a autoreembolsos.com = este clon).
  ⚠️ **Guard anti-bucle** (#117, incidente 2026-08-20): NO se reenvía si el webhook ya
  trae `X-Forwarded-By` (es un reenvío de otra página) ni si el destino es la URL propia
  (`getPublicBaseUrl()` = `PUBLIC_BASE_URL` o default del clon) o el host del request — sin
  ese guard, este código corriendo EN autoreembolsos.com se reenviaba a sí mismo en bucle
  infinito hasta tumbar el entorno (504 en todo).
- **Webhook hgcash — secreto exclusivo (#182, 2026-10-13):** si hay secreto cargado en el panel,
  `_hgcashWebhookSecrets()` devuelve SOLO ese: el `HGCASH_WEBHOOK_SECRET` de SSM deja de valer y
  los avisos de la cuenta hgcash vieja se rechazan. Sin secreto en el panel vale el de SSM. ⚠️ Si
  las dos cuentas comparten usuario/secreto de hgcash esto no alcanza (no hay filtro por CBU destino).
- **Retiro self-service**: `POST /api/withdrawal/request` — exige phoneVerified, lock
  anti-doble, chequeo de saldo (UX), dedup 10min → crea PendingPayout
  (`deductAtPay:true`, SIN descontar) → mueve el chat a Pagos. El AGENTE confirma:
  `POST /api/admin/payouts/:id/pay` → `_deductChipsAtConfirm` (saldo CON retry
  3× —#124; si JUGAYGANA no responde el payout queda `failed` sin descontar y se
  re-paga desde el panel— → withdraw → verificación anti-fantasma de que bajó) → cash-out hgcash (externalID=payout.id =
  idempotencia; retry con accountId fresco ante 403) → webhook/poller confirma DONE →
  aviso `/sys_payout_paid` + comprobante PDF (foto vía mupdf + link permanente
  `/api/payout-receipt/:id`). Rechazo (`/cancel`): si NO se descontó → nada que
  devolver; si se descontó → devolución (split bonus/fichas para pagos legacy).
  `pay-other-bank` = pago manual (descuenta igual). Poller `_pollPayingPayouts` cada
  45s (últimas 2h) cubre webhooks perdidos.
- **Bajadas** (#155): `POST /api/admin/bank/sweeps` (admin|withdrawer) → cash-out hgcash a
  un CBU externo (destino guardado en `Config['sweepDestinations']`, CBU o alias resuelto),
  externalID `sweep-<id>`; el webhook de estado (`_handleSweepStatusWebhook`) y el movimiento
  saliente (`outKind:'sweep'`) se vinculan solos. Telegram "🏦 BAJADA". Registro en BankSweep.
- **Cierre diario** (#155, `src/services/bankCloseService.js`): 3 cruces del día ART —
  banco↔sistema (entrantes sin acreditar / cargas sin transferencia ni origen / salidas sin
  pago ni bajada; vincula y PERSISTE pares inequívocos usuario+monto ±3 h), cajero JUGAYGANA
  (Σ opAmount de CashierSnapshot vs delta de saldo, tolerancia $5) y errores (pago sin
  `debitConfirmed`, pago hgcash sin movimiento, ambiguos 🛑 sin resolver). Cron
  `_runDailyCloseTick` a la hora de `Config['bankcontrol']` (default 00:30 ART; claim
  `Config['dailyclose_last']`) → recalcula antes D-2 (limpia lo que cruzó la medianoche) →
  Telegram con arrastre. **24 h (#157):** lo abierto de los últimos `graceMinutes` (60) del
  día no es diferencia sino `summary.arrastre`. `bankcontrol.startAt` = inicio del control
  (lo fija el archivo masivo `/api/admin/bank/movements/archive-old`); lo anterior no cuenta
  en la bandeja ni en el badge. Panel→🏦 Banco→Cierre: recalcular, resolver diffs con nota,
  hora/gracia (admin).
- **Reembolsos** (rangos desde 2026-07-28 #97; el DIARIO volvió el 2026-08-14 #102):
  **DIARIO, semanal y mensual**. El RANGO (🥉🥈🥇, por pérdida NETWIN del mes) es el mismo
  para los tres, pero desde #163 **cada tipo tiene su propio %** dentro del rango
  (`Config['refundTiers'].{bronce,plata,oro}.{daily,weekly,monthly}`; `computeRefundTier(loss,
  tiers, type)`).
  `POST /api/refunds/claim/{daily|weekly|monthly}` — lock Redis, ventanas de
  `models/refunds.js` (diario: uno por día; semanal: lunes/martes; mensual: desde
  día 7). ⚠️ **Las ventanas se evalúan en día ARGENTINO** (`_artParts` en
  models/refunds.js), NO con `getDay()`/`getDate()`: el server corre en UTC y ART
  es UTC−3, así que el día del proceso arranca a las 21:00 de acá — con el reloj
  del server, el martes 22:30 (último día válido del semanal) quedaba afuera.
  Las 3 funciones `canClaim*` reciben el **período** que se va a reembolsar y
  consultan el `periodKey` exacto, así la puerta de UX coincide 1:1 con el candado
  del índice único. NETWIN real de
  `referralRevenueService.getUserNetwinForDateRange`. El **% sale del RANGO** del
  cliente (`Config['refundTiers']`, editable panel→COMANDOS, solo admin general;
  defaults: 🥉 bronce hasta $30.000, 🥈 plata hasta $100.000, 🥇 oro; % por tipo
  diario/semanal/mensual, defaults 3/3/3, 5/5/5, 10/10/10),
  calculado sobre la pérdida NETWIN mensual: el MENSUAL usa el netwin del propio mes
  reembolsado; el SEMANAL usa el mes al que pertenece el LUNES de la semana (mes en
  curso a hoy, o el mes anterior completo si la semana arrancó allá — decidir por el
  domingo era un bug de arranque de mes); el DIARIO usa el mes al que pertenece AYER
  (sólo difiere el día 1, donde ayer cayó en el mes anterior → ese mes completo).
  ⚠️ **Los tres SE SOLAPAN a propósito** (decisión del owner 2026-08-14): ayer también
  cae dentro de la semana y del mes reembolsados, y NO se descuentan entre sí.
  `GET /api/refunds/status` devuelve además `tier` (rango en vivo del mes en curso +
  nextTier + tabla) y los 3 períodos con su `potentialAmount`/`percentage`/`period`.
  Guard `refundAmount <= 0` ANTES de reservar (no quemar el período por $0).
  **El RefundClaim se CREA antes de acreditar** (el índice único `userId+type+periodKey`
  es el candado atómico contra doble cobro; si el crédito falla se borra la reserva;
  ver #96). RefundClaim guarda `tier`. Config admin: `GET/POST /api/admin/refund-tiers`
  (reemplazó a refund-percents).
  **#247 lecturas del netwin (réplica #278 de BUFFALOGIROX; SOLO lecturas, no es el motor de mudanza):**
  `plat.getUserNetwinForDateRange(..., label, opts)` acepta `opts` al final. La PANTALLA (`/api/refunds/status`) pasa
  `_refundScreenReadOpts` = `{staleOk:true}`: jugaygana.io contesta con la última lectura buena al instante (refresco de fondo de
  50 s si tiene > 10 min, 3 min de enfriamiento si falla; sin lectura guardada, UNA lectura larga de fondo por clave que la
  pantalla espera ~18 s → `code:'pending'`), y la JUGAYGANA vieja usa la memoria `_oldNetLastGood` de la fachada (< 10 min sin
  llamar; si la lectura falla, la última buena marcada `stale`). Un status con alguna lectura fallida no entra en el cache de 3 min.
  Los RECLAMOS pasan `_refundClaimReadOpts` = UN intento de `REFUND_CLAIM_STATS_TIMEOUT_MS` (35 s, 5–40) con ≤ 5 s de cola hacia
  jugaygana.io (la vieja ya es UN intento de 30 s); el diario y el semanal leen el período y el mes del rango EN PARALELO, y la
  fachada lee las dos partes de un mudado en paralelo. ⚠️ **Un valor `stale` nunca llega a un pago:** `staleOk` + `fresh` = lectura
  normal, y ningún reclamo pasa `staleOk`. Las memorias son por instancia (se pierden al desplegar). Test: `node scripts/test-refund-slow.js`.
- **Referidos**: preview/calculate (delta incremental sobre ledger de payouts) /
  payout (acredita con `jugayganaService.bonus`). Ver §4 y gotchas. **#168:** tablero vivo
  `GET /api/referrals/dashboard` (server.js; NETWIN del mes por referido con cache 15 min),
  popup + card del home en la PWA, link `PUBLIC_BASE_URL/?ref=` (`/linkreferido` redirige),
  código de referido fijo si vino por link. **#171:** la tasa del referidor la resuelve
  `src/services/referralTierService.resolveReferralRate(user)` (override > niveles por cantidad
  de referidos activos = cargas reales ≥ `minChargedARS` > % plano). La usan el cálculo mensual
  (`referralCalculationService`), el dashboard (`level{}`) y el controller. Los premios en plata
  por hitos (#168) se discontinuaron: `POST /api/referrals/milestones/claim` → 410;
  `ReferralMilestoneClaim` es sólo historial. **Base de la comisión (#171): NETWIN** =
  `total_ggr` de royalty-statistics (apuestas − premios), igual que muestra el tablero; el campo
  `totalOwnerRevenue` de ReferralCommission/ReferralPayout guarda ese netwin (nombre heredado de
  cuando se pagaba sobre GGR × owner_commission). **#174 (admin):** `GET /api/referrals/admin/activity
  ?months=N` (`referralController.adminGetReferralActivity`) = actividad y evolución SIN JUGAYGANA:
  totales (referidos / con carga / activos ≥ `minChargedARS` / sin carga / referidores / por nivel),
  ventanas 7 y 30 días vs. la anterior, serie diaria (30 d), tabla mensual (nuevos referidos, nuevos
  referidores, primeras cargas, cargaron en el mes, $ cargado, con netwin y comisión de
  ReferralCommission, pagado de ReferralPayout), `referrers[]` con activos/nivel/nuevos 30 d y
  `trend` up|flat|down|none. Día argentino = UTC-3 fijo (`_artDayKey`, y en los aggregates
  `$dateToString` sobre `timestamp − 3 h`). El panel (card "📈 Actividad y evolución") lo usa
  también para las columnas Con carga / Activos / Nivel / Nuevos 30d de la tabla de referidores.
  `GET /api/referrals/admin/users/:id` suma por referido `charges/totalCharged/lastChargeAt/qualified`
  + `netwinHist/commissionHist/periodsCalculated` (ReferralCommission) y un bloque `activity`
  (activos, nivel hoy, netwin/comisión históricos). **#175:** `referrers[]` de /activity trae
  `netwinHist/commissionHist/netwinCurrent` para el ranking "🏆 Mejores referidores" del panel;
  `GET /api/admin/referrals/:userId/netwin` (server.js, admin) = netwin del mes EN VIVO por
  referido vía `_referralNetwinMonth` (cache 15 min, concurrencia 4, tope 80), que el panel pide
  después de pintar el detalle y rellena en la tabla de referidos.
- **Tope del % de lote (#172 → #189):** `_loteBonusAmount(amount, pct, cfg)` con `cfg =
  _loteCfgFor(claimOrBatch, global)`: el tope propio del lote (`capARS`/`capExcessPct`, copiados al
  PromoBonus al activar) manda; si es null rige el global de `Config['hgcashAppBonus']`. Vale en
  la carga hgcash y en la manual; los textos (`_giftLabelOf`, `capTxt` del cartel) usan el mismo.
- **Vigencia de los lotes (#186):** el PromoBonus de un lote 'window' vence `validHours` desde que
  el motor le entrega el aviso a ESE cliente; `NotifBatch.expiresAt` se va extendiendo mientras se
  envía (= último aviso + validHours). El motor corre `NOTIF_BATCH_WORKERS` (4) workers por
  instancia sobre el claim atómico por destinatario. Nunca volver a calcular la validez de un bono
  desde la creación del lote: con miles de destinatarios el envío tarda más que la validez.
- **Avisos de lote y la pestaña Abiertos (#184):** el motor, tras crear el `Message` del aviso,
  llama `_closeStaleChatForSystemNotice(userId, 'lote')`: chat 'open' con `lastMessageAt` > 24 h
  → 'closed' por `system (lote)` (los mensajes del sistema no actualizan `lastMessageAt`). El
  cliente que escribe lo reabre (send_message). Cualquier aviso automático nuevo que cree un
  Message de sistema masivo tiene que llamar ese helper o vuelve a inundar Abiertos.
- **Lotes de FICHAS por tiempo con RECLAMO (#177, obligatorio desde #183):** `NotifBatch.claimRequired`
  siempre `true` para fichas 'window' (el tilde "acreditar directo" se eliminó; owner 2026-10-14:
  nunca cargar directo en JUGAYGANA, es pérdida de plata). El motor no acredita: manda el aviso y
  el cliente reclama desde la PWA (`GET /api/gift/pending`, `POST /api/gift/claim {batchId}`,
  server.js junto a `/api/gift-code/claim`): reserva atómica `recipients.$.claimedAt` → 
  `_notifBatchFichasAfterClaim` (mismo helper que el canje por código: crédito JUGAYGANA, ambiguo =
  no liberar + 🛑, fallo = liberar). Lo no reclamado antes de `expiresAt` no se paga. PWA:
  `promobonus.js` (card `#giftClaimCard` + `#giftPendingBox` del modal 🎁, refresco por socket).
- **Lotes con código (#173):** el PromoBonus creado al canjear vence a `canje + NotifBatch.useHours`
  (24 h default), independiente de la vigencia del lote; el detalle del lote (`/:id`) devuelve
  `outcome` por destinatario y `summary` (canjearon / usaron / activos / vencidos).
- **Cronograma / campañas programadas (#190):** el POST de lotes vive en
  `_createNotifBatchFromBody(body, user)` (stub de `res` → `{http, body}`); el endpoint y el
  programador llaman a la misma función. Segmentos con RANGO: `audienceDaysMax` o
  `dateFrom/dateTo` (hora AR) en `_resolveNotifBatchSegment`. Comparativo del mes en
  `GET /api/admin/cronograma-report` (conversión = cargaron en 48 h / avisados; costo = bono $ +
  fichas). Panel: sección 📅 Cronograma + bloque "📅 Cuándo sale" en el formulario del lote.
- **Lotes con regalo (% automático):** el monto del bono sale de `_loteBonusAmount` con el tope
  del bono app (`Config['hgcashAppBonus'].firstCapARS/firstExcessPct`, #172): % del lote hasta el
  tope + excedente al % menor. Franja horaria diaria en hora ART con minuto final inclusive.
- **Ruleta diaria**: requiere PWA instalada (token FCM standalone) — salvo que se destilde "Exigir la app" (#235). **Premios editables
  (#164, `Config['roulettePrizes']`)**: `money` (fichas, auto-crédito, cuenta contra el tope),
  `bonus_pct` (% en la próxima carga → PromoBonus `sourceRuleCode:'ruleta'` autoApply, se
  aplica solo al cargar; no consume tope) o `none`; sin config rige la tabla por defecto. **Gate
  de "cliente activo" (#179, `Config['rouletteGate']` = {enabled, minDeposits, days}; default ON,
  10 cargas en 30 días; editable en panel → 🎰 Ruleta diaria → "Quién puede girar"):** cargas
  reales = deposit completed fuera de `referralTiers.NON_BANK_SOURCES`; `count >= minDeposits`;
  fail-open ante error de DB. Status/spin devuelven `needsActive + minCargas + gateDays +
  cargasCount`; la PWA muestra la card 🔒 "Faltan N cargas" y el modal con "CARGAR AHORA".
  (Historia: fijo ">10/30d" desde #71, apagado 2026-08-20, configurable desde 2026-10-06.)
  **Stats del panel (#180):** `/api/admin/roulette/stats` cuenta ganadores en $ y en bono por
  separado y cruza los giros `bonus_pct` con su PromoBonus (usado / activo / vencido / fallido);
  `/history` trae `bonusOutcome` por giro.
  Pick ponderado + **budget pacing** (distribuye el presupuesto diario por hora
  ART; si excede → fuerza SIN PREMIO; el total del día nunca supera el tope).
  ⚠️ **Fail-closed desde 2026-08-20:** sin tope activo (checkbox apagado o $0) o
  ante error de DB en el pacing → TODOS los giros salen SIN PREMIO (con la ruleta
  abierta a toda la base, un descuido de config no puede regalar sin límite).
  Auto-crédito.
  **#235 (lo que faltaba del #113 de VIPCARGAS):**
  · **Transaction del premio en plata:** después de anotar el giro `credited`, `_rouletteRecordPrizeTx` crea UNA Transaction
    `type:'bonus'`, `metadata.source:'daily_roulette'` + `spinId` + `platform` + `_giftMetaFields(credit)`, id fijo `rlt-<giro>`
    (también en el reintento del panel, con `retry:true` y quién lo hizo). Es SOLO registro: si no se puede guardar, el pago no
    cambia (queda en el log). **Los que suman regalos siguen leyendo el premio desde los giros y EXCLUYEN esa source**
    (`_sorteoLocalGifts`, Datos IA `PROMO_TX`, `fraudRadar`): así cuentan igual los premios viejos (sin Transaction) y ninguno
    se cuenta doble. La devolución de un retiro rechazado (`lastCredit`) también la ignora (reparte bonus / fichas como antes).
    Sí la ven: el listado y el total "bonos" de Transacciones, las tarjetas del #222 (regalos anotados como Carga / bonos
    unificados) y `summary.transacciones.bonus` del cierre diario (informativo, nadie lo cruza).
  · **Pago:** una excepción de `plat.creditUserBalance` solo es fallo limpio si trae `platformNotSent`; cualquier otra queda
    `VERIFICAR:` + `_alertMoneyAmbiguous` (con la plataforma como 6º parámetro). `retry-credit`: un reintento a la vez
    (`retryLockAt`, **30 min** — `ROULETTE_RETRY_LOCK_MS`, no acortar: un crédito a la vieja puede tardar minutos), y un giro `won`
    (sin resultado anotado) o `VERIFICAR` exige `force:true`.
  · **#235b — quién suelta la reserva y qué pasa si el premio entró y no se anotó:** la reserva se suelta SOLO con
    `{ id, retryLockAt: <mi valor> }` y SOLO en un fallo limpio (rechazo explícito / `platformNotSent`) o en una excepción anterior
    al envío; un resultado ambiguo la deja puesta hasta vencer. Antes de pagar, `retry-credit` busca la Transaction `rlt-<giro>`
    (antes y después de reservar): si existe, el premio YA entró ⇒ anota `credited` y no paga, ni con `force`. Después de un crédito
    exitoso, el giro se anota con `_rouletteMarkCredited` (3 escrituras); si no se puede, queda `credit_failed` +
    `VERIFICAR: el premio SE ACREDITÓ…` + `_alertMoneyAmbiguous` — **nunca** un `credit_failed` reintentable ni un `.catch` mudo.
    La Transaction se intenta igual (es la marca que frena el reintento siguiente). ⚠️ Todo camino nuevo que pague un premio de
    ruleta anota con `_rouletteMarkCredited` y deja la Transaction con `_rouletteRecordPrizeTx`.
  · **`reset-daily` (#235b):** cualquier rol del panel, como siempre; borra los giros de hoy (también los ya pagados: todos
    vuelven a girar) SALVO los que tienen plata en tránsito — en curso (`won`), para `VERIFICAR` o con un reintento reservado
    (responde `deleted` y `kept`).
  · **Interruptor y "exigir app":** dos campos más en `Config['rouletteGate']` — `on` y `requireApp`, los dos nacen `true` (un
    valor que falta = `true`). `on:false` ⇒ status `eligible:false` sin `needsAppNotifs` / `needsActive` (la PWA esconde la tarjeta
    sin cambios de front) y el giro contesta 403 `rouletteOff` antes de escribir nada. El PUT solo los cambia si vienen como
    booleano (un panel viejo en caché no los pisa); el panel no los manda si la config no se pudo leer.
  · **`POST /api/admin/roulette/reset-user`** (solo admin general): borra el giro de HOY de un usuario (borrado condicional al
    estado leído) y da de baja su PromoBonus `ruleta` sin usar. NO borra un giro con premio en plata `credited` (cuenta en el tope
    del día y en los informes), `won` (en curso) ni `VERIFICAR`. No mueve plata.
  Test: `node scripts/test-roulette-prize-tx.js`.
- **Fueguito**: reclamo diario sin requisitos; premios de hitos (editables en panel,
  Config['fireMilestones']) exigen actividad de cargas y expiran el mismo día.
- **Bono instalación** (desde 2026-07-28 = **cupón 100% EXTRA en la próxima carga**,
  ya NO acredita $5.000): exige standalone real (token FCM), teléfono verificado,
  anti-multicuenta por token FCM compartido. La reserva atómica del claim setea
  `installBonusClaimed` + `installBonus100Pending/GrantedAt` en un solo update (sin
  plata → sin rollback). El AGENTE lo ve como banner verde en el chat del panel
  (patrón fueguito), aplica el +100% a mano en el modal de carga y lo marca usado con
  `POST /api/admin/users/:id/install-bonus-100/apply` (update atómico con guard).
  Mensaje `/sys_install_bonus_100`. Reporte: sección "Bono App (100%)" del panel
  (`/api/admin/central/welcome-bonus` distingue legacy $5.000 vs cupón).
- **Auditoría de atención** (#132): capa 1 reglas en vivo sobre cada mensaje del cliente
  (`_auditRulesOnUserMessage`, hook junto a `delayClockOnUserMessage`) y al cerrar con
  espera en curso; capa 2 IA por conversación quieta (`_auditConversation`, cron 5 min,
  `chatAuditAiService`); capa 3 panel 🕵️ Auditoría + Telegram (`telegramAlertService`,
  `_auditAlert`, link `?chat=<userId>&u=` que el panel abre solo). 👍👎 al cliente
  (`_scheduleRatingRequest` desde `recordUserActivity('deposit')` y `notifyPayoutPaid`;
  Message `metadata.kind:'rating_request'`; `POST /api/chat/rating`). Config en
  🔐 Config privada (`Config['auditconfig']`). El prompt de auditoría recibe 4 bloques:
  criterio base (código) + hechos del sistema (`_systemFactsForAi`, de la config) +
  contexto aprendido (`Config['auditlearned']`, propuesto por la IA desde chats ≥8 y
  confirmado por el owner, #146) + reglas del dueño (`auditconfig.extraRules`, a mano o
  vía "🧠 Enseñarle a la IA" #145). El aprendizaje diario (#156) recibe además la MEMORIA
  de todo lo ya preguntado/respondido/rechazado (`Config['auditproposals']`, hasta 2000
  ítems), tiene cupo GLOBAL por día (`learnMaxProposalsPerDay`/`learnMaxQuestionsPerDay`) y
  dedupe por similitud (`_learnSimilar`).
- **SLA demoras**: reloj en ChatStatus (`delayClockOnUserMessage`/`delayClockResolve`);
  responder (mensaje/comando/carga/retiro/CBU) o cerrar lo resuelve; sobre-umbral →
  ChatDelay. Reporte `GET /api/admin/chat-delays` (solo admin).

  **Cuentas hgcash múltiples (#194, réplica #223/#223b de CARGASGIROXactivo):** `Config['hgcashAccounts'] = { accounts: [{ key, label,
  tokenEnc, secretEnc, …Last4, accountId, accountName, cbu, alias, bank, titular, incomingEnabled }], activeKey, switchedBy/At, incomingMode }`,
  cifrado igual que antes; cada instancia lo descifra en memoria a los 8 s y cada **15 s** (`_hgAccounts`, `_hgActiveKey`, `_hgIncomingMode`).
  `Config['hgcashCredentials']` (una sola cuenta) se migra solo a `a1` la primera vez; panel > SSM (`HGCASH_API_TOKEN` / `HGCASH_WEBHOOK_SECRET`
  valen solo sin cuentas en el panel). La **ACTIVA** paga (`hgcashPay.setTokenOverride`), responde el saldo y define lo que ve el cliente
  (`_hgApplyActiveToConfigs` → `hgcash.accountName/cbu/accountId` y `Config['cbu']`). **TODAS reciben:** `_hgcashWebhookSecretEntries()` → el
  webhook acepta la firma de cualquiera y guarda por cuál entró en `BankMovement.accountKey`; `_comprobanteToOurBank` reconoce el CBU/titular
  de cualquiera que RECIBA. **Qué cuentas cargan solas:** `incomingMode 'all'|'active'` + `accounts[].incomingEnabled` → `_hgAccountReceives(a)`;
  `_hgMovementAutoOff(m)` da el motivo y el movimiento queda `pending` con `chargeError` (`hgcashMatchFromMovement` lo saltea,
  `hgcashMatchFromComprobante` no lo toma de candidato). **Cada pago recuerda su cuenta** (`PendingPayout.hgAccountKey`, `BankSweep.hgAccountKey`):
  `hgcashService` acepta `token` opcional en todas las llamadas y las consultas de estado/recibo pasan `_hgTokenFor(key)`; el pago recarga las
  cuentas antes de resolver (`_loadHgcashCredentials()`). Endpoints: `GET/POST /api/admin/hgcash/accounts`, `DELETE /:key`, `POST /:key/activate`,
  `POST /accounts/incoming-mode`, `POST /:key/incoming` (ver/rotar/modo/pausa: admin, depositor, withdrawer; credenciales: solo admin); legacy
  `POST/DELETE /api/admin/hgcash/credentials` siguen (escriben sobre la activa / borran todas). Panel: card "🏦 Cuentas hgcash (hasta 3)" en
  sección **🏛️ Bancos — Configuración** del panel (#195, debajo de Comandos, solo admin general; antes en Comandos → Banco automático) + barra "Cuenta hgcash en uso" en 🏦 Banco; movimientos y bandeja llevan `hgAccount {key,label,active}`.

## 6. Front-end: PWA cliente y panel admin

### PWA (`public/`)
- Namespace global `window.VIP` (`VIP.config`/`VIP.state` en config.js; módulos IIFE:
  auth, socket, chat, ui, refunds, fire, roulette, reviews, promobonus, notifications,
  withdraw, installbonus, notifsurvey, publisherwelcome, campaign, meta-pixel, apptest,
  app). El orden real de carga está en index.html (el comentario de app.js está viejo).
- **SW único**: `firebase-messaging-sw.js` (CACHE_VERSION v82 al #229) — FCM + caché:
  `/js/` y `/css/` stale-while-revalidate (deploy llega en la SIGUIENTE carga sin
  bumpear versión), `/app.js` y manifest network-first, API/socket nunca. `user-sw.js`
  es un stub de auto-desregistro (no volver a registrarlo).
  ⚠️ **Los script/link de index.html llevan `?v=N`** (desde v51): sin la query, un
  deploy que cambia HTML y JS JUNTOS corre UNA carga con HTML nuevo + JS viejo del
  caché SWR (TypeError si el HTML cambió el DOM — casi pasó con el botón del
  reembolso diario). Al cambiar HTML+JS juntos: bumpear `?v` y CACHE_VERSION al
  mismo número. Cambios de JS solo (sin DOM nuevo) siguen sin necesitar bump.
- **Dashboard del cliente** (bloque `.home-dash` de index.html, CSS inline ~L534-660):
  la card `.dash-user` es CLICKEABLE → `VIP.refunds.showMyMonthModal()` abre
  `#myMonthModal` ("MI MES": rango, % , pérdida del mes, tabla 🥉🥈🥇, cuánto falta para
  subir y una tarjeta por cada uno de los 3 reembolsos). El chip dorado "VER MI MES ›"
  está para que se note que se puede tocar. Los 3 botones de reembolso viven en
  `.dash-refunds-sticky` (FUERA de `#homePanel`, así ocultar el menú no los esconde).
- **EQUIPOS por prefijo de usuario** (`Config['teams']`, panel→COMANDOS): el proyecto lo
  operan varios equipos y cada cliente se asigna al suyo por el **INICIO de su username**
  (`resolveTeamForUsername` en server.js; gana el prefijo MÁS LARGO, case-insensitive).
  Se calcula al vuelo — NO hay campo en User. Cada equipo tiene su **Telegram** (el canal
  que ve dentro de la app) y su **WhatsApp** (el del cartel de acceso en el login).
  ⚠️ **El SOPORTE NO se divide por equipo**: `communityConfig.supportUrl` es único para
  todos. `GET /api/config/team?username=` es **público** (lo usa el login sin sesión) y
  sólo compara prefijos contra la config: no toca la base ni revela si el usuario existe.
- **Tarjetas de Telegram** (`#communitySection`): el canal sale del equipo del usuario
  (fallback: general de `teams` → `communityConfig.channelUrl`); el soporte, siempre de
  `communityConfig.supportUrl`. Las URLs salen de
  `Config['communityConfig']` (`channelUrl`/`supportUrl`), editables en el panel →
  COMANDOS; cada tarjeta se muestra sólo si su URL está cargada. Las pinta
  `VIP.ui.loadCommunityLinks()` desde `initializeSession` (antes era un script inline
  con polling de 25 s que se rendía si el login tardaba).
  ⚠️ **El CANAL se configura en UN SOLO lugar**: la card "👥 Equipos" del panel
  (uno por equipo + el general). El botón 📢 de la barra superior
  (`GET /api/config/canal-url`) resuelve con el MISMO criterio desde 2026-08-14.
  `Config['canalInformativoUrl']` y `communityConfig.channelUrl` quedaron como
  fallback legacy y ya NO se editan desde el panel; el único campo que sigue ahí
  es el **soporte**, que es general para todos los equipos.
- **Soporte del LOGIN** (#153): los botones "Soporte WhatsApp/Telegram" de la pantalla
  de login y el 💬 de la barra (`#topbarSupportBtn`) leen el endpoint PÚBLICO
  `GET /api/config/soporte-vip` (`Config['soporteVipTelegram']`, card "📲 Soporte del
  LOGIN" en panel→COMANDOS). Vacío → cae al Soporte general (`communityConfig.supportUrl`)
  y al WhatsApp general de Equipos. Sin nada → el botón avisa (no hay links fijos).
- **FCM**: todo el manejo real (getToken 3 tiers, refresh, register-token) está en el
  INLINE de index.html; `window.sendFcmTokenAfterLogin` del inline pisa a propósito la
  de notifications.js. Firebase config duplicada en index.html Y en el SW (cambiar
  ambas). iOS: push solo en PWA instalada.
- SPA sin router: `#loginScreen`/`#chatScreen` + modales. Estado de login en globals
  `window._loginMode` etc. Interceptor global de fetch (auth.js) reabre el modal
  obligatorio ante 403 MUST_CHANGE_PASSWORD.
- Server-side rendering mínimo: `renderIndexHtml` reemplaza placeholders
  (`__META_PIXEL_ID_PLACEHOLDER__`, `__VIP_PUBLIC_BASE_URL_PLACEHOLDER__`,
  `__VIP_CAMPAIGN_CODE_PLACEHOLDER__`) con cache en memoria por proceso.
- Duplicados front/back a mantener sincronizados: mínimo retiro $4.999, URL
  jugaygana44.bet, copys de rangos de reembolso (3/5/10% y umbrales en infoModal/
  adServiceModal/welcome — el badge y el panel del modal unificado sí son dinámicos).

### Panel admin (`public/adminprivado2026/`)
- `admin.js` (~12k líneas), auth mixta: login → Bearer en memoria + cookies httpOnly;
  `checkAdminSession()` (`GET /api/admin/me`) restaura sesión al recargar.
- Roles: admin ve todo; depositor (abiertos/cerrados); withdrawer (solo Pagos);
  comunidad (abiertos/cerrados/comunidad); **publisher_admin tiene vista propia**
  (`#publisherAdminSection`, early-return en setupRoleBasedUI, funciones `pa*`).
- Chat: `renderConversations` con coalescing rAF + delegación de eventos (#91);
  `selectConversation` → `loadUserInfo` → banners (bloqueo, fraude/multicuenta,
  fueguito 30%, tags/notas, payout pendiente con botones pay/other-bank/cancel/
  dismiss/sync, promo bonus). Races protegidas por `activeConversationId` +
  AbortController — **no romper ese patrón**.
- `admin-sw.js` (v24, scope /adminprivado2026/): network-first no-store para el shell.
- Servido por handlers propios con cache en memoria (`readFileCached`) + ADMIN_HOST
  check opcional; el catch-all bloquea todo otro path bajo /adminprivado2026/.
- **"🔐 Config privada"** (#128): sector solo admin general con clave PROPIA (hash bcrypt
  en `Config['privateconfigpass']`, definida desde el panel la primera vez; olvido =
  borrar ese doc en Atlas). Cada escritura manda la clave (`/api/admin/private-config/*`,
  `sensitiveLimiter`). Hoy contiene la config de la IA de comprobantes; es el lugar para
  futuras configs sensibles sin pasar por SSM. **SMS Masivo usa esta misma clave** (#129;
  `SMS_MASIVO_PASSWORD` de SSM solo es fallback mientras no haya clave definida) y la
  exige del lado server en `bulk-sms` y `bulk-sms/preview` (#130).
- **🏦 Banco** (#155): nav para admin/depositor/withdrawer (badge = pendientes). Tabs
  Pendientes/Hoy/Otro día (filas en vivo por socket), Bajadas (modal + destinos guardados;
  crear solo admin|withdrawer), Cierre (tiles + diffs resolubles). El modal Depositar tiene
  el bloque "¿De dónde viene la plata?" (transferencia pendiente / otro banco / sin
  transferencia) que alimenta `movementId`/`origin` de `/api/admin/deposit`.
- Secciones "Automatización" y "Estrategia de bonos" están marcadas "No se usa" en el
  sidebar pero siguen funcionales (candidatas a limpieza con el owner).
- La sección "Base de Datos" fue ELIMINADA por completo (2026-07-09): era inalcanzable.

## 7. Motores automáticos / crons (todos `setInterval` en server.js — corren en CADA instancia)

| Motor | Frecuencia | Estado | Idempotencia |
|---|---|---|---|
| `_runNotifRulesEvaluator` (reglas push) | 5 min | activo si `featureFlags.legacyNotifs` (#231, PRENDIDO de fábrica) (reglas refund/tier inertes: PlayerStats no portado) | lastFiredAt + ventana |
| `_runEncuestaTick` | 5 min | activo si `featureFlags.legacyNotifs`; pushes sí, **bonos apagados** (`bDays=[]`) | EncuestaFire.slotKey único |
| `_runInactividadTick` | 6 h | **APAGADO** (`INACTIVIDAD_DISABLED=true`) | InactividadFire.fireKey único |
| `_runBonusStrategy` | 10 min | **APAGADO** (`BONUS_STRATEGY_DISABLED=true`) | step en StrategyEnrollment |
| `_runDueSchedules` (ScheduledNotif) | 60 s | activo si `featureFlags.legacyNotifs` (una "once" vencida con la llave apagada sale al prenderla) | lastRunAt |
| `_schedTick` (campañas programadas / tandas, #190) | 60 s | activo | claim posicional `parts.$.status scheduled→sending`; colgada >15 min → error |
| `_pollPayingPayouts` | 45 s | activo (confirma pagos si el webhook no llegó) | handlePayoutStatusWebhook idempotente |
| `_runFcmPrune` | 24 h | activo | flag anti-overlap en memoria |
| `fbAdsWebhook.startWorker` | 5 min | activo | nextRetryAt |
| Limpieza mensajes >3d | 6 h | activo (red de seguridad del TTL) | deleteMany |
| `_runChatAuditTick` (auditoría IA de chats quietos, #132) | 5 min | activo si `auditconfig.enabled` | claim `ChatStatus.auditLockAt` + `lastAuditMsgAt` |
| `_runAuditLearnTick` (aprendizaje diario de chats bien evaluados, #146) | 10 min (dispara 1×/día a `learnHourART`) | activo si `auditconfig.learnEnabled` | `Config['auditlearnlast']` = fecha ART |
| `_runDailyCloseTick` (cierre diario del banco, #155) | 5 min (corre 1×/día desde las 00:05 ART) | activo | claim `Config['dailyclose_last']` + DailyClose único por dateKey |

Migraciones one-shot: patrón flag en Config (`migration_*_done`) en `initializeData()`.
El backfill de `usernameLower` corre en CADA arranque (idempotente) y setea
`_usernameLowerReady`.

## 8. Convenciones importantes

- **Mensajes automáticos al usuario** → `renderSystemCommand(name, fallback, vars)` y
  sembrar el comando en `systemCmds` de `initializeData()`. Respuesta VACÍA en el panel
  = "no enviar" (null). Variables: montos como `${amount}` en el template y se
  reemplaza `{amount}` (el `$` queda como signo); texto como `{username}` sin `$`.
- **Identidad**: `user.id` (uuid), no `_id`. Username case-insensitive →
  `findUserByUsernameCI` (indexado + fallback), NUNCA regex nuevo.
- **periodKey**: `YYYY-MM` (referidos). `getPeriodRange(periodKey)` (`src/utils/periodKey.js`) devuelve el mes en hora
  ARGENTINA (día 1 00:00:00 -03:00 → último día 23:59:59 -03:00), corra donde corra el proceso (#227; antes usaba la hora
  local del server = UTC en AWS y el mes quedaba corrido 3 h). `getCurrentPeriodKey` / `getPreviousPeriodKey` también
  van en hora de Argentina (#227). RefundClaim usa `weekly:YYYY-MM-DD` /
  `monthly:YYYY-MM` (`daily:YYYY-MM-DD` solo en filas históricas — el diario se
  eliminó 2026-07-28).
- **Montos JUGAYGANA**: centavos (×100) al enviar; balances vuelven /100.
- **Todo lo fire-and-forget** (tracking, comprobantes, fanout, SLA) va en try/catch y
  JAMÁS frena la respuesta al cliente — mantener ese patrón.
- **Crédito de plata al cliente = RESERVAR ATÓMICO ANTES de acreditar** (nunca acreditar
  y limpiar el flag después → TOCTOU/doble cobro). Patrón: `findOneAndUpdate` con guard
  del flag (ruleta, bono instalación, fueguito claim-reward) o `create` con índice único
  (reembolsos). Si el crédito falla, revertir la reserva. Ver #96.
- **Endpoints muertos**: se eliminan con comentario-lápida y rollback `git revert`.
- **Validación local**: sólo `node --check` (no hay node_modules en Tails).

## 9. Trampas / "no rompas esto"

- **Página del casino (#193, 2026-10-29):** sale de COMANDOS → `/sys_casino_url` (`getCasinoPlayUrl()` en server.js: comando →
  `JUGAYGANA_PLAY_URL` → `https://www.jugaygana44.bet`; `_refreshCasinoUrl` al arrancar / cada 60 s / al guardar). La PWA la pide en
  `GET /api/config/casino-url` (público) al cargar y al abrir el modal; "Abrir Casino" (`VIP.ui.goToPlatform`) abre `VIP.ui._casinoUrl`.
  No hay login automático al casino en JUGAYGANA: solo cambia el link. Solo el admin general guarda ese comando. No volver a escribir el
  dominio fijo en código. Test: `node scripts/test-casino-url.js`.

- **DOS `connectDB`**: el real es `config/database.js`; el de `src/models/index.js` NO
  se usa. No definir schemas en config/database.js.
- **Secrets por SSM**: no leer `process.env.X` al require; lazy getters.
- **JUGAYGANA flaky**: manejar HTML/timeout; `lookupUserOrError` distingue error de
  not_found — un timeout NO es "no existe" (dispararía CREATEUSER duplicado).
  ⚠️ `getUserInfoByName` es el wrapper de 2 estados (user|null) que COLAPSA
  error+not_found: no usarlo para decidir si crear algo. Usar `lookupUserOrError`.
- **Los `.error` de JUGAYGANA pueden ser OBJETOS**, no strings. Todo `.error` que
  devuelvan estos clientes debe pasar por `errToString()` (exportado por
  `jugaygana.js`); concatenar el objeto directo imprime `[object Object]` y tapa el
  error real, tanto en pantalla como en los logs y en `User.jugayganaSyncError`.
- **`jugaygana-movements.js`**: makeDeposit/makeWithdrawal NO multiplican ×100 — no
  usarlos para plata (ver §4).
- **Message TTL 3 días; Transaction permanente.** Snapshot en ChatDelay por eso.
- **ChatStatus se crea con actividad**, no al crear el usuario.
- **Atribución de publicista** se fija al registrar; el login NO la cambia. El referido
  (`?ref=`) tiene prioridad sobre publicista en el front.
- **publisher_admin**: endpoint nuevo para ese rol ⇒ sumarlo a
  `PUBLISHER_ADMIN_ALLOWED_PATHS`.
- **`adminMiddleware` deja pasar 4 roles** — todo endpoint sensible re-chequea
  `role==='admin'` explícito (patrón #80; los CRÍTICOS ya están cerrados).
- **Tope 30% en bonos automáticos** (owner 2026-07-08): cap de lectura en
  `_getActivePromoBonus`, validaciones ≤30 en configs, plantillas bono_50/100
  eliminadas + guard en `_runStrategyLaunch`. Los botones manuales +50/+100 del modal
  de depósito QUEDAN (herramienta del agente).
- **Multi-instancia**: crons corren en cada instancia — la idempotencia vive en los
  índices únicos (slotKey, fireKey, chargeKey, userId+dateKey). No dropearlos. La
  blacklist JWT de src/middlewares/auth.js y `generalLimiter` son por-instancia.
- **USERS_LIST_FIELDS** (`GET /api/admin/users`) y la proyección de
  `AUTH_USER_FIELDS` (authMiddleware): campo nuevo consumido ⇒ sumarlo al select.
- **onclick inline** en panel y PWA dependen de `window.*` — no renombrar exports sin
  actualizar los strings. En `renderUsers` las comillas SIMPLES del onclick con JSON
  son a propósito.
- **CACHE de assets por proceso** (`readFileCached`, `_indexHtmlBase`,
  `_adminHtmlRendered`): index.html/admin.js/css se leen 1 vez por proceso — cambios
  llegan con el redeploy (que reinicia). No agregar contenido dinámico por-request al
  HTML sin pasar por `renderIndexHtml`.
- **Firebase config duplicada** (index.html + firebase-messaging-sw.js) y VAPID key en
  el inline: cambiar en ambos lados.
- **Vínculos banco↔carga (#155):** una acreditación por transferencia. Cualquier flujo
  nuevo que acredite plata que entró por hgcash tiene que dejar `BankMovement.transactionId`
  + `chargeSource` y `Transaction.metadata.movementId` (o `origin:'otro_banco'`), o el cierre
  diario lo marca como diferencia. La carga asignada SIEMPRE va por `hgcashAutoCarga`
  (nunca un `depositToUser` suelto). `_emitHgcashUpdate(kind, movementId)` con movementId
  para que la bandeja se actualice en vivo.
- **`X-Token` en royalty-statistics** y **`child_user_id` obligatorio** — cambiarlos
  rompe referidos Y reembolsos.
- **`_communityRecommendCard` (roulette.js)**: feature pedida por el owner que nunca
  se conectó — lee `VIP.state.communityLink*` que nadie setea (el wiring real de
  comunidad es `loadCommunity()` inline → `/api/config/community`). Es MEJORA
  PENDIENTE (reconectar seteando VIP.state desde loadCommunity), no código muerto.
- **`checkUsernameAvailability` (PWA)**: existe pero no se dispara — mejora pendiente.
- **vercel.json es un artefacto** de un deploy anterior; el deploy real es AWS EB.
- **Env DB_PASSWORD ya no se usa** (sección Base de Datos eliminada 2026-07-09).

## 10. Mudanza a jugaygana.io (Partner API) — implementada usuario por usuario, APAGADA por defecto (#197, 2026-11-18)

Todo lo de §4 describe JUGAYGANA y sigue vigente: **las dos plataformas conviven**. Qué plataforma usa cada usuario lo dice
`User.platform` (`'jugaygana'` default | `'partner'` = jugaygana.io). Material de la API en `docs/1girox/` (manual v1.20, lo aprendido
en el gemelo, y §15 de `CONOCIMIENTO-EN-PRODUCCION.md` con lo medido en jugaygana.io).

### 10.1 Piezas

| Pieza | Qué es |
|---|---|
| `src/services/giroxService.js` | cliente de la Partner API (copia del gemelo). Lee `GIROX_API_URL` / `GIROX_API_KEY` / `GIROX_PLAY_URL` de `process.env` en cada request. Agregados propios: `lookupPlayer` (found / not_found / error) y `no_bonus:true` en el alta |
| `src/services/platform.js` (`plat`) | **fachada + motor de mudanza**. Mismos nombres y firmas que los clientes viejos + un `opts` final (`reference`, `description`, `ignoreGlobalRollover`, `noAutoMigrate`) |
| `src/models/PlatformMigration.js` | libro de la mudanza, uno por usuario |
| `User.platform`, `platformMigratedAt`, `platformMigrating(At)`, `partnerPasswordSynced` | marca y candado por usuario |
| `User.partnerTeam` | equipo de jugaygana.io bajo el que existe el jugador (`'default'` = key general). Se fija al crearlo/encontrarlo allá |
| `Config['platformMigration']` | `{ mode: off/list/all, usernames[], capARS: 200000, paused, pausedReason, createMissing (default true), newUsersOnPartner, pausedTeams{teamId: motivo} }` (cache 10 s) |
| `Config['platformPartner']` | `{ apiUrl, apiKeyEnc, apiKeyLast4, playUrl, teams[{ id, name, prefixes[], apiKeyEnc, apiKeyLast4 }] }` — keys cifradas con `_credEncrypt`; las de equipos se pasan descifradas con `plat.setTeams`; `_loadPartnerCredentials` (8 s + cada 30 s) la vuelca a `process.env.GIROX_*`. Panel > env |
| `Config['bonusRolloverGlobal']` | `{ enabled, x }` default prendido x3; `getGlobalBonusRollover()` lo ajusta a los multiplicadores que permite la plataforma y se inyecta con `girox.setRolloverResolver` |

### 10.2 La fachada

- Usuario en `'jugaygana'` → llamada idéntica al cliente viejo (`jugaygana.depositToUser`, `jugaygana.withdrawFromUser`,
  `jugaygana.creditUserBalance`, `jugayganaMovements.getUserBalance(WithRetry)` / `makeBonus` / `getUserMovements`,
  `referralRevenueService.getUserNetwinForDateRange`, `jugayganaService.changeUserPasswordAsAdmin`).
- Usuario en `'partner'` → `giroxService`, montos en pesos, siempre con `reference` (la del caller o una generada). Error transitorio
  (sin status, 429, 5xx) ⇒ `{ success:false, ambiguous:true }`; rechazo de negocio ⇒ fallo común con `code`.
- Usuario con candado ⇒ `{ success:false, code:'migrating' }` sin tocar ninguna plataforma. El saldo, mientras la carga en la nueva
  está pendiente, devuelve el monto debido.
- Saldo de un usuario en la nueva trae además `available` (lo retirable con rollover): usar `plat.withdrawable(res)` para validar retiros.
- Netwin de un usuario mudado = JUGAYGANA (solo si el rango empieza antes de `platformMigratedAt`) + `GET /stats` de la nueva. Si una de
  las dos partes falla, falla todo (no se paga con la mitad de los datos).
- Siguen directo contra JUGAYGANA (no pasan por la fachada): altas (`syncUserToPlatform`), `loginAsUser`, import en el login,
  `lookupUserOrError`, pool de publicistas, rangos de fecha.

### 10.2b Equipos (una API key por equipo)

- `plat.teamForUsername(u)`: el inicio más largo que coincida (sin distinguir mayúsculas) elige el equipo; sin coincidencia → `'default'`.
- `plat.keyResolver(username)` está inyectado en `girox.setKeyResolver`: TODA operación por username firma con la key del equipo del
  usuario (`User.partnerTeam` si ya está fijado; si no, el del inicio). Cache 60 s por username. `null` = key general.
- Equipo sin key o imposible de resolver → devuelve una key inválida a propósito: 401, no se opera con la key de otro equipo.
- Recién arrancado el server, la primera operación espera a `_loadPartnerCredentials` (hook `loadTeams`).
- Un equipo con usuarios (`User.partnerTeam`) no se puede borrar: sin su key esos jugadores quedan inoperables.

### 10.3 Mudanza de un usuario (`plat.migrateUser(userId, {trigger, force, by})`)

1. Elegibilidad: rol `user`, modo y lista, no pausada, plataforma nueva configurada. `force` (admin) saltea modo/lista/pausa/tope.
2. Candado atómico (`findOneAndUpdate` sobre `platformMigrating`); uno colgado se pisa a los 10 min. El libro nace `running` +
   `phase:'check'` + `lockedAt` (latido) en el mismo upsert (#226): no existe un `running` sin latido.
3. Equipo por inicio (sin key → `held:team_no_key`). `lookupPlayer` en la nueva con esa key: no existe → se CREA con clave provisoria
   (`createMissing`, default; apagado → `held:not_in_new`); nombre tomado con otra key → `held:foreign`; nombre fuera de la regla del manual (punto, guion, hasta 30 — #254) → se prueba igual, se
   re-busca tras crearlo y un rechazo / nombre distinto → `held:invalid_username` (reintento cada 6 h), siempre antes del retiro; saldo ≥ $1 →
   `held:new_has_balance`. Confirmado que existe → `User.partnerTeam` queda fijo.
   **No existe en la vieja (#258):** si la vieja lo confirma en claro dos veces (`_oldConfirmsAbsent`, `lookupUserOrError().explicit`) y no hay
   rastro local de vida ahí (`_oldLifeEvidence`), se muda con $0 (`oldAbsent`); el control de residuos lo sigue mirando y le saca la marca si aparece.
   **Referido de un equipo (#257):** en el registro público, el código de referido de un cliente de un equipo antepone el prefijo de ese
   equipo al username (`_referralTeamFor` / `_referralTeamUsername`), así el jugador nace bajo el agente del equipo que lo trajo.
   **Altas con `newUsersOnPartner` (#255):** registro público Y altas del personal (`_staffCreateOnPartner`: panel admin y publicistas) crean
   primero en jugaygana.io y el `User` nace `platform:'partner'`; nunca queda un usuario local sin plataforma.
4. Saldo en la vieja; mayor al tope → `held:cap` + Telegram.
5. Se persiste `phase:'withdrawing'` con una escritura CONDICIONAL a `running`+`check` (#226: el que no matchea NO retira) y recién
   ahí se retira todo en la vieja (`strictUnclear`: una respuesta 200 que no es ni éxito ni rechazo explícito se verifica por saldo
   en vez de darse por rechazada). Ambiguo → `review`. Rechazo → `failed` con memoria `wdFail*` (con memoria el reintento es rápido: `_wdFailWaitMs`, 10 s por falla seguida hasta 60 s; sin memoria, `_failedWaitMs` desde 2 min).
6. `phase:'withdrawn'` → carga en la nueva (`vip-mig-<userId>-r<round>`, `noBonus`). Falla → `deposit_pending` con candado;
   `insufficient_funds` además frena ESE equipo (`pausedTeams`).
7. `User.platform='partner'`, `status:'done'`, recheck del saldo viejo a la hora y al día.
8. **#198 Cierre de la cuenta vieja** (`lockOldAccount`, `Config['platformMigration'].lockOldAccount`, default true): en segundo plano,
   `jugayganaService.changeUserPasswordAsAdmin` con una clave al azar que NO se guarda. Solo con `status:'done'`. Fallo → reintento
   en el tick (`oldLockNextAt`, backoff 2 min→6 h, Telegram al 6º, tope 30); nunca deshace la mudanza. El login ya no hace
   `loginAsUser` en JUGAYGANA para usuarios `partner`. Lo que la app hace sobre la vieja (recheck, residuos, netwin) usa la sesión del agente.

`plat.migrationTick()` (cada 60 s, cada instancia, claims atómicos): reintenta `deposit_pending`, destraba `running` colgadas
(`withdrawing` → `review`; `withdrawn` → `deposit_pending`) y hace el recheck. Los pasos completos y el invariante están en §10.3g (#226). Disparos: `/api/auth/verify`, login,
`/api/platform/info` (segundo plano, throttle 60 s por usuario) y `plat.depositToUser` (espera la mudanza y relee la ruta).
⚠️ Estar en la lista del modo "list" NO dispara nada solo: el tick no busca usuarios para mudar, solo reintenta/destraba/rechequea/cierra
cuentas viejas. Para mudar ya: "Mudar a un usuario ahora" (`…/migrate-user`, force).

### 10.3b Blindaje (#201) — qué pasa cuando algo falla

| Momento de la falla | Qué hace |
|---|---|
| Antes de mover plata (lookup/alta en la nueva, saldo en la vieja, retiro rechazado) | `failed`, sin candado, reintento con espera creciente (`_failedWaitMs`); 3 fallas seguidas abren el cortacorriente 2 min; Telegram al 5º fallo |
| Retiro en la vieja DUDOSO (ambiguo / proceso muerto en `withdrawing`) | `review` CON candado + `reviewAutoUntil` 15 min; tick b0: DOS lecturas de saldo intacto separadas por 5 min (#226, `reviewIntactAt`) → `failed` con memoria `wdFail*` (se cancela sola); si no → `_reviewToHuman` |
| Retiro "rechazado" que en realidad se hizo | memo `wdFailBalance/wdFailAmount` (#226: la deja TODA cancelación y se mantiene al día con lo que la app mueve en la vieja, `_memAdjust`); al reintentar, si el saldo bajó ese monto → `review` (no se muda el resto); si bajó menos → se muda y queda la marca `wdGap*` ("para mirar") |
| Libro `failed`/`held` con fase `withdrawn`/`depositing` (daño de la carrera anterior al #226) | SANACIÓN (`_healInTransit`, al entrar el usuario y tick b2): con `withdrawnAt` y sin memoria `wdFail*` → `deposit_pending` + se termina la carga con la reference de siempre; si falta `withdrawnAt` o hay memoria (libro viejo ambiguo) → `review` para una persona, sin mover plata |
| Plata retirada y la nueva no responde | `deposit_pending` con candado; tick reintenta con la MISMA reference (20/vuelta); `_finishDeposit` tiene claim propio (`depositClaimAt`) |
| Plata que aparece en la vieja después | recheck 10 min / 1 h / 1 d / 7 d / 30 d → `moveOldResidual` automático (`residualPhase`), tope → manual |

Reglas: el candado del usuario solo se suelta en estados donde NO hay plata en tránsito. `plat.getUserBalance*` devuelve `migrating:true`
durante una mudanza: quien valide un retiro tiene que tratarlo como "reintentar", no como saldo insuficiente. Mudanzas en segundo plano:
máximo `BG_MAX_CONCURRENT` (4) por instancia. `migrateUser` no decide equipo sin la tabla de equipos cargada.

### 11.9 Rotación automática de cuentas de banco (#207)
`Config['bankRotation']` + `_bankRotationTick` (server.js, cada 2 min). Rota la cuenta EN USO del banco mostrado al cliente por CAÍDA
(`_rotProbe`, N controles seguidos) o por TOPE diario/mensual de plata entrante (`_rotUsage`). Candidatas: `_rotSlots()` filtradas por
`_rotSlotBlocked`, tope y probe; otro banco solo con `crossBank`. Cambia con `_hgActivateAccount`/`_fpActivateAccount`; candado
`Config['bankRotationLock']`. Endpoints `GET/POST /api/admin/bank-rotation` (`?probe=1` prueba las cuentas). Test `scripts/test-bank-rotation.js`.

### 10.3c Corte fijo de la lectura de la vieja (#204)
`OLD_NETWIN_CUTOFF_MS` (`platform.js`) = 1-ene-2027 00:00 ART, **hardcodeado a propósito** (owner: "programado e irremovible"). Desde ahí
`getUserNetwinForDateRange` / `getUserRevenueForPeriod` de un `partner` no suman el tramo de la vieja anterior a la mudanza. No toca a los no
mudados ni al motor de mudanza (que necesita la vieja para pasar saldos).

### 10.3d Rollover por tipo de regalo (#205)
`Config['giftRollover']` (COMANDOS → 🔒 Rollover de regalos y bonos; `GET/POST /api/admin/gift-rollover`). Flujos en `GIFT_ROLLOVER_FLOWS`
(server.js): `refund`, `fire`, `roulette` (def. 0) · `bonoAuto`, `bonoManual` (def. = rollover global). El caller pasa `opts.rolloverFlow`
(o `opts.rolloverX` explícito, que manda) a `plat.creditUserBalance/makeBonus` → `girox.creditGift`. Sin flujo → rollover global.
Solo jugaygana.io; en la vieja no hay rollover.

### 10.3e Regalo con rollover a un jugador que ya tiene un bono activo (#222, réplica #236–#239 de CARGASGIROXactivo)

> **#264 (2026-12-29) — modo `stack` ("SUMAR").** El soporte de jugaygana.io informó que un bono nuevo ya no pisa al activo: se suma. Con `fallback:'stack'`, `creditGift` otorga el bono SOLO por el regalo. Control posterior: `wagering.breakdown.bonus_locked` de la respuesta tiene que quedar ~viejo + regalo (si falta, se mira el saldo; si faltan los dos, no se pudo comprobar); ante anomalía el hook pasa a `deposit` y avisa por Telegram (`kind:'stack'`). No es el modo de fábrica. En el panel de producción `merge` se había apagado sola el 04/12/2026 (la plataforma ya no debitaba el bono anterior): con la plataforma sumando, `merge` paga de más el bono anterior. El panel solo manda `fallback` si el radio cambió.

Otorgar un bono con rollover a quien ya tiene uno PISA el anterior. `girox.creditGift` (por donde pasa todo regalo de un `partner`) decide
según `Config['bonusRolloverGlobal'].fallback` (`girox.setGiftFallbackResolver`; radios en COMANDOS → 🔒 Rollover de regalos y bonos,
`GET/POST /api/admin/gift-rollover` devuelven/aceptan `fallback`):
- `'merge'` (default) — **UNIFICAR:** `bonus_locked` > $50 y `claimable_total` = 0 ⇒ `/bonus` por `bonus_locked + regalo` con el rollover
  del regalo y la misma reference. Resultado: `mergedOld`, `mergedTotal`, `giftAmount` (no en un `duplicate`). Control: si el saldo de la
  respuesta subió más que `regalo + max(100, 50% del viejo)` → `girox.setGiftMergeAnomalyHook` (server.js) guarda `fallback:'deposit'` +
  `mergeOffAt/mergeOffWhy`, alerta por Telegram y el panel lo muestra. Lo que no se puede unificar va por depósito con rollover.
- `'deposit'` — depósito con multiplier (figura como **Carga** en la plataforma). `'bonus0'` — bono sin rollover (retirable).
- Todo regalo que cae a `/deposit` viaja con `_giftAsDepositDesc` ("BONO (contar como BONO, NO como carga): …").
- **Contabilidad local:** el monto es SIEMPRE el pedido, nunca `mergedTotal`. `_giftMeta(r)` (spread en la Transaction) o
  `_giftMetaFields(r)` (dentro de un `metadata` existente) guardan `creditedAs:'deposit'` + `giftFallback`, o `mergedBonus`; con un
  resultado de la vieja devuelven `{}`. `GET /api/admin/transactions` suma `summary.giftsAsDeposit(+Count)` y `summary.mergedBonus(+Count)`.
- **Descripciones:** `opts.description` de `plat.creditUserBalance/makeBonus` solo viaja a jugaygana.io (la vieja no la recibe; en
  `makeBonus` la vieja usa el argumento posicional). Formato: TIPO en mayúsculas + detalle (`REEMBOLSO …`, `REGALO — …`, `BONO …`,
  `COMISIÓN de referidos — …`, `DEVOLUCIÓN …`).
- Trampas: el bono unificado queda entero con el rollover del regalo NUEVO; desde el #235 el premio en plata de la ruleta SÍ deja Transaction
  (`daily_roulette`, con `_giftMetaFields`), así que sus casos ya salen en las tarjetas; `POST /api/admin/platform/rollover` conserva `fallback` (todo el que escriba `bonusRolloverGlobal` tiene que conservarlo).
  Test: `node scripts/test-gift-fallback.js`.

### 10.3f Bono general de carga (#224, réplica #267/#268/#270 de BUFFALOGIROX)
`Config['generalDepositBonus'] = { enabled, pct (1–200), capArs, excessPct (≤ pct), untilDate, rolloverX, maxBalanceArs }`
(COMANDOS → 🎉 Bono general de carga; `GET/POST /api/admin/general-deposit-bonus`, POST solo admin general). Activo = `enabled` + fecha de fin
(23:59:59 ART inclusive, máx ~3 meses) no vencida: se apaga solo. Piezas (server.js, junto a `_hgcashApplyAppBonus`):
- `_generalBonusDecide(user, monto, { others })` — se llama ANTES de acreditar la carga y no escribe nada. Va el MAYOR: si el general (tras
  los límites `bonus.fixed_min/fixed_max` de jugaygana.io para un `partner`) no supera a `others`, no va (empate = lo de siempre). Con
  `maxBalanceArs` > 0 lee el saldo previo con tope de 3 s; ilegible / timeout / `migrating` ⇒ va con nota "SIN revisar". Devuelve las notas
  (`skippedNote`, `belowMinNote`, `clipNote`, `uncheckedNote`) que el llamador emite con la carga ya acreditada.
- `others` en `hgcashAutoCarga` (banco y asignada desde la bandeja) = `_peekAppBonusAmount` (bono app 1ª carga / 20%, sin consumir el cupón)
  o, si es 0, `_peekLoteBonusAmount` (lote / ruleta automáticos, sin reservar). En `/api/admin/deposit` = `_generalBonusOthersManual` = el que
  REALMENTE se daría: bono app de 1ª carga (pisa al del cajero) > bono del cajero > lote (#224b). Multicuenta por banco (#152) ⇒ sin general;
  en la manual con transferencia elegida también `_findBankMultiAccount(movimiento, userId)` (solo frena el general, #224b).
- Carga manual: la respuesta trae `bonusAmbiguous` / `bonusAmount` / `bonusKind`. Bono (general, cajero o app) ambiguo ⇒
  `_alertMoneyAmbiguous` + "NO lo repitas" en el panel, nunca "reintentá"; el cupón de 1ª carga ambiguo no se devuelve (#224b).
- Si gana: `_creditGeneralBonus` (operación aparte, `plat.creditUserBalance` con `rolloverFlow:'bonoAuto'` + `rolloverX` propio ajustado al
  permitido; reference `vip-hggen-<coelsa|mov>` / `vip-genbono-<txId>`; description `BONO general de carga — …`; Transaction `type:'bonus'`
  `metadata.source:'general_deposit_bonus'` + `_giftMetaFields`). No corren el bono app ni el lote; en la manual tampoco se marcan usados
  promo / fueguito / cupón 100% (`_genGo`). Ambiguo ⇒ `_alertMoneyAmbiguous`; fallo ⇒ nota "aplicalo a mano" sin caer a otro bono.
- Cliente: línea `/sys_deposit_general_bonus` sumada al mensaje de la carga.
- **Trampas:** un bono automático NUEVO de la carga tiene que entrar en el cálculo de `others` (o se sumaría con el general) y respetar `_genGo`.
  El general NO tiene el tope de 30% de los automáticos (decisión del owner 2026-12-04: el % lo elige él, 1–200%). Test: `node scripts/test-general-bonus.js`.

### 10.3g Invariante del motor, tick y marcas (#226 — réplica de las rondas 129d/129e/129f de VIPCARGASANTINOagostonuevo)

**El defecto que lo motivó (motor del #197/#201):** dos entradas casi simultáneas del mismo usuario (botón del casino dos veces, o
botón + abrir la app; con UNA instancia alcanza). La primera creaba el libro `running` SIN latido; la segunda lo tomaba por colgado y
`_recoverStale` escribía `failed` + soltaba el candado sin mirar el estado actual. La primera retiraba igual en la vieja y después
`_finishDeposit` (claim por `status`, #201) no encontraba su libro: NO cargaba. Quedaba `failed`+`withdrawn`; la entrada siguiente
arrancaba de cero, leía $0 en la vieja y terminaba `done` por $0. **Plata retirada de JUGAYGANA y nunca cargada en jugaygana.io.**

**Invariante (comentario "INVARIANTE DEL MOTOR" en `platform.js`; leerlo antes de tocar el motor):**
1. **Soltar.** El candado del usuario solo se suelta, y el libro solo pasa a `failed`/`held`, desde un estado SIN plata en tránsito, y
   con una ESCRITURA CONDICIONAL sobre lo que se leyó (`_migIf`). El candado se suelta con su ficha (`platformMigratingAt`, `_readLock`
   / `_unlockUserAs`): si ya es de otro intento no se toca. `_unlockUser` sin ficha existe pero no suelta nada (avisa por log).
2. **Poner.** El candado solo se pone/renueva si el libro (recién escrito con condición que matcheó, o releído) dice que hay mudanza
   viva o plata en tránsito (`_lockIfTransit`). Nunca tras una escritura condicional que no matcheó. `_lockUser` no le pone candado a un `partner`.
3. **Dueño.** Todo candado tiene un dueño que el tick levanta en tiempo acotado (tabla de abajo); ninguno depende de que el usuario vuelva a entrar.
4. **Memoria.** Ninguna cancelación con retiro dudoso o rechazado se hace sin dejar `wdFailBalance`/`wdFailAmount`. Solo se borra al
   pasar a `withdrawing`. **Toda operación de plata que la app haga en la plataforma VIEJA para un usuario con memoria llama a
   `_memAdjust(route, delta, result)`** (lo hacen `depositToUser`, `withdrawFromUser`, `creditUserBalance`, `makeBonus` de la fachada):
   si no, una carga a la vieja tapa la baja de un retiro que aterriza tarde.

"Plata en tránsito" = fase `withdrawing` / `withdrawn` / `depositing`, o estado `deposit_pending` / `review`.

**Pasos del tick (`migrationTick`, 60 s, cada instancia):**

| Paso | Qué toma | Qué hace |
|---|---|---|
| a | `deposit_pending` | termina la carga con la MISMA reference y suelta |
| b | `running` con latido vencido (10 min) | lo RECLAMA (condicional al latido leído; uno solo gana) y `_recoverStale` relee la fase: `withdrawing` → `review`; `withdrawn`/`depositing` → termina la carga; `check` → `failed` |
| b0 | `review` con ventana (`reviewAutoUntil`) | saldo de la vieja: intacto DOS veces separadas por `REVIEW_INTACT_GAP_MS` (5 min) → cancela con memoria; bajó → persona (`_reviewToHuman`) |
| b2 | `failed`/`held` con fase de tránsito | SANACIÓN (`_healInTransit`, hasta 20 por pasada) — ver la política de libros viejos abajo |
| b2' | `failed`/`held` en `check` con `withdrawnAt` + (monto o `oldTransferId`) y sin `healSeenAt` | libro RESETEADO con un retiro ya anotado (`_healResetBook`): revisión "RESOLVER A MANO", nunca carga sola; usuario ya `partner` ⇒ solo se marca |
| c · c2 · c3 · c4 | plata que aparece en la vieja (recheck) · residuo retirado sin cargar · retiro de residuo colgado · residuo en `claiming` vencido | `moveOldResidual` · reintenta la carga con la misma reference · avisa una vez · lo libera con su ficha (`residualAt`) |
| d | cierre de la cuenta vieja pendiente | `lockOldAccount` |
| e | usuarios con candado de más de 10 min SIN dueño (sin libro · `failed`/`held` en `check` · `review` ya pasada a una persona · `done` de un `partner`) | se sueltan con su ficha (20 por pasada, cursor; índice parcial `users {platformMigratingAt:1}`) |

**Libros dañados ANTES del #226 (política de este repo, que estuvo en producción con el motor anterior):** la sanación automática solo
termina la carga cuando el libro prueba que el retiro se hizo y no hay nada dudoso: fase `withdrawn`/`depositing`, `withdrawnAt`
presente y sin memoria `wdFailAmount`. Con esas condiciones la carga va con `vip-mig-<userId>-r<round>` (si ya había entrado,
jugaygana.io contesta `duplicate`: no se paga dos veces). Si falta `withdrawnAt` o hay memoria ⇒ `review` sin ventana automática
(texto "RESOLVER A MANO"), sin mover plata; fase `withdrawing` ⇒ `review` siempre. Los usuarios que YA quedaron `done` por $0 no los
puede reparar el motor (no sabe el monto): salen en `plat.migrationSuspects()` (FUERTE = el libro conserva `oldTransferId`; débil =
más de 60 s entre inicio y fin; `débil-monto` = terminó CON monto y más de 60 s: el cliente pudo volver a cargar antes del reintento)
y hay que buscarlos a mano en las dos plataformas (WORKLOG #226). **La lista no es exhaustiva** (`exhaustive:false`; `attempts` se
pone en 0 al terminar).

**Libro reseteado (`_healResetBook`, H2):** la otra cara de la carrera — `failed`/`held` + `check` con `withdrawnAt` y monto o id de
retiro. También a mano. **Revisión "RESOLVER A MANO"** (las dos sanaciones): `review` sin ventana ni candado, `lastError` empieza con
`HEAL_MANUAL` ('Sanación a mano:') y el libro lleva `healSeenAt` (no se vuelve a mandar; ya terminado no es sospecha: `resolvedByHand`).
Tiene textos propios (`_healManualSteps`, y el `BALANCE_DROPPED` con `healManual` + `confirmText`): monto igual ⇒ "sí se hizo"; otro
monto ⇒ "no se hizo" → "Mudar ahora" → carga manual; un texto nuevo de esa revisión tiene que mantener ESE orden en los dos lados.

**Marcas "para mirar" (`wdGap*`):** si al mudar había memoria y el saldo es menor al esperado sin llegar al monto del retiro, se muda
lo que hay y el libro queda con `wdGapOpen/wdGapExpected/wdGapBalance/wdGapAmount`. `plat.listWdGaps()` / `plat.ackWdGap(userId, by)`.

**Atención (`plat.migrationAttention()`):** `{ total, review, depositPending, held, heldCap, residual, wdGap, pausedTeams, paused, idle }`;
el server le suma `fireHolds` (`_fireHoldsIntoAttention`). Es el contador del ítem 🚚 Mudanza del panel (los avisos por Telegram siguen igual).

**Fueguito — premio en plata con reference estable y FRENADO (`FireStreak`):** cada premio tiene id propio (`pendingCashRewardId`,
guardado ANTES de llamar a la plataforma) y viaja como `vip-fire-<id>`. `ambiguous` o excepción con envío posible ⇒ el premio NO vuelve
a pendiente: pasa a `cashRewardHolds[]` (`id, ref, amount, platform, at, error`) + `_alertMoneyAmbiguous` + 409 `{held:true}`.
Excepción marcada `platformNotSent` por la fachada (falló el ruteo: no salió nada) ⇒ se restaura. Reintento del cliente
(`_fireRetryHeldReward`, claim atómico `retryAt` 2 min): solo en jugaygana.io (misma reference ⇒ `duplicate` = ya pagado); en la
JUGAYGANA vieja un frenado lo resuelve una persona. `POST /api/admin/fire/holds/resolve` `{ userId, holdId, entered }`: "ya entró" ⇒
pagado y Transaction `fire_reward` sin acreditar; "no entró" ⇒ vuelve a pendiente con el mismo id (espera mínima desde el último
intento: 2 min en jugaygana.io, `FIRE_HOLD_FRESH_MS` = 20 min en la vieja; con otro premio pendiente ⇒ 409 `HAS_PENDING`).
El bloque del server (el que recorta el test) va entre `// #226 FUEGUITO — premio FRENADO` y `// ===== fin #226 FUEGUITO frenados =====`
(adentro, las rutas del panel empiezan en `// ===== #226 FUEGUITO — premios FRENADOS`). La plataforma del frenado ante una EXCEPCIÓN
es la leída ANTES del envío, y solo si después sigue igual y sin mudanza en curso; si no, `'unknown'` (trato de la vieja: 20 min y persona).

**Excepciones de la fachada:** `_routeStrict` marca `e.platformNotSent = true` cuando la excepción ocurre ANTES de enviar nada. Un
`catch` de un flujo de plata solo puede liberar la reserva / restaurar el premio con esa marca; cualquier otra excepción es AMBIGUA
(reembolsos diario/semanal/mensual, fueguito y el regalo de fichas de un lote —`_creditNotifBatchGift`— ya lo hacen así).
`RefundClaim.verifyPending` recién se guarda desde el #226 (el campo estaba mal ubicado en el modelo): los ambiguos anteriores se
reconocen por `transactionId:'VERIFICAR'`.

**Retiro estricto (`jugaygana.withdrawFromUser(..., { strictUnclear:true })`):** opción que SOLO usa el motor (retiro de la mudanza y
de residuos). Los retiros de clientes (`plat.withdrawFromUser`) siguen exactamente como antes.

### 10.4 Endpoints

- Jugador: `GET /api/platform/info` → `{ sso, url }` (`sso` también si le toca mudarse); `POST /api/platform/session` → muda si
  hace falta, espera (`plat.prepareCasino`, ~20 s) y devuelve `{ url }` (link de un solo uso) o `{ pending:true }`.
  ⚠️ **#200:** la PWA con sesión SIEMPRE pasa por `/session` y abre solo su `url`; sin url (error/pending) no abre nada. `/session`
  devuelve la página vieja solo si el usuario sigue de verdad en la vieja; ante error, `{error}` sin url. `info` ya no decide el botón
  (solo arranca la mudanza en segundo plano al abrir el modal); si se le agrega lógica, el select tiene que traer `username` (`_eligible`).
- Equipos (admin general): `POST /api/admin/platform/teams` (alta/edición, prueba la key), `DELETE …/teams/:id`, `POST …/teams/:id/resume`.
- Admin general: `GET /api/admin/platform/status`; `POST …/partner`, `…/partner/test`, `…/migration/config`, `…/migrate-user`,
  `…/migrations/:userId/resolve`, `…/migrations/:userId/residual`, `…/migrations/:userId/lock-old` (#198), `…/rollover`; `GET …/migrations`.
- #226 (admin general): `GET /api/admin/platform/status?only=attention` (solo el contador); `GET …/migration/suspects` (solo lectura);
  `GET …/migration/gaps` y `POST …/migrations/:userId/gap-ack` ("ya lo miré"); `…/resolve` con `{ withdrawn:false }` responde 409
  `BALANCE_DROPPED` (con `balance` / `amount`) si el saldo de la vieja ya bajó ese monto: hay que repetir con `confirmDropped:true`;
  `GET /api/admin/fire/holds` y `POST /api/admin/fire/holds/resolve`. `POST /api/users/:id/sync-jugaygana` responde 400 para un
  usuario `partner` o mudándose (le guardaba el id de una cuenta ajena de la vieja).
- Registro: con `newUsersOnPartner` el alta va a `girox.createPlatformUser` y el usuario nace con `platform:'partner'`.

### 10.5 Trampas

- Panel (#199): `platformBadgeHtml(user)` pinta 🚚 MUDADO / ⏳ MUDÁNDOSE en la cabecera del chat y en Usuarios (`USERS_LIST_FIELDS`
  incluye `platform platformMigrating platformMigratedAt`). La cabecera `#chatUsername` ya no es solo el username: no leer el username
  de su texto (usar el id/estado del chat).

- Todo flujo NUEVO de plata usa `plat.*`, nunca los clientes directo, y pasa una `reference` estable si tiene un id natural.
- `giroxService.getUserInfoByName` devuelve `null` también cuando falla la API: para decidir usar `lookupPlayer`.
- `_deductChipsAtConfirm` compara contra el saldo total (`balBefore`) para el anti-fantasma y contra `available` para "¿le alcanza?";
  en la nueva, `duplicate:true` cuenta como descuento confirmado.
- Los períodos de referidos de la nueva se anclan a `-03:00` dentro de `plat.getUserRevenueForPeriod`; desde el #227 el
  `getPeriodRange` que usa la parte de la JUGAYGANA vieja da el MISMO mes argentino (antes iba 3 h corrido), así que las dos
  mitades de un usuario mudado cubren el mismo rango (el comentario de `platform.js` que dice "usa la hora del proceso" quedó viejo).
- La API no tiene historial de movimientos ni saldo del agente: `getUserMovements` devuelve `not_supported` y el cierre diario no cruza
  el cajero de la nueva.
- Tests: `node scripts/test-platform-migration.js` (motor en frío) y `node scripts/check-tdz.js`.
- #226 — panel 🚚 Mudanza: los botones de la tabla llevan el usuario en `data-*` y los despacha `mudAct(this)` (nunca el nombre
  dentro del `onclick`: un nombre con comillas se ejecutaba como código). `POST /api/admin/users` valida con `validateUsername`.
- #226 — `_deductChipsAtConfirm`: para un MUDADO la respuesta OK de jugaygana.io ya confirma el descuento (si ganaba una apuesta
  entre las dos lecturas quedaba "no confirmado" con las fichas descontadas). En la vieja siguen el anti-fantasma por saldo y la regla #161.
- #226 — bono general: el plan se arma ANTES de la carga y la carga puede MUDAR al usuario; `_creditGeneralBonus` relee la plataforma
  y aplica mínimo / máximo de bono de jugaygana.io (`_generalBonusPartnerAdjust`). Un bono general que no quedó aplicado deja
  `metadata.generalBonus { status, amount, reference, at }` en la Transaction de la carga (`_generalBonusTrace`).
- #226 — reembolsos: el id de la vieja sale de `_refundJgId` (un NACIDO en jugaygana.io no se busca por nombre en la vieja: le
  guardaría el id de una cuenta ajena) y puede reclamar sin id (`_isPartnerUser`).

---

## 11. Finpro: segundo banco con API (hasta 3 cuentas) + "Bancos automáticos" (#202)

Réplica de los #217–#220 de CARGASGIROXactivo (una cuenta) extendida a varias cuentas con el mismo modelo que las de hgcash (#194).
Finpro convive con hgcash: comparten bandeja, cierre diario, candados y `hgcashAutoCarga`.

### 11.1 Las tres llaves generales (panel 🏛️ Bancos — Configuración → 🏦 Bancos automáticos)
| Llave | Config | Lee | Valores |
|---|---|---|---|
| Por dónde ENTRAN las cargas | `hgcash.enabled` + `Config['finpro'] = {enabled, mode}` | `getHgcashConfig()` / `getFinproConfig()` | hgcash / finpro / both / none |
| Por dónde SALEN los retiros | `Config['bankProvider']` | `getBankProvider()` | `'hgcash'` (default) \| `'finpro'` |
| Qué cuenta VE el cliente | `Config['bankShown']` | `getBankShown()` | `'hgcash'` (default) \| `'finpro'` \| `'manual'` |

`bankShown` decide QUIÉN puede reescribir `Config['cbu']`: `_hgApplyActiveToConfigs` solo lo toca si es `'hgcash'`, `_fpApplyShownToCbu` solo si
es `'finpro'`; con `'manual'` nadie (queda lo de la card de CBU). `_bankLabel(provider)` da el nombre para textos; `_bankCfgForMovement(m)`
devuelve la config (enabled/mode/umbrales) del banco de ESE movimiento.

### 11.2 Cuentas (`Config['finproAccounts']`)
`{ accounts: [{ key:'f1'…, label, apiKeyEnc, apiSecretEnc, webhookSecretEnc, …Last4, bankId, account, fromCvu, extraCvus, baseUrl, alias, bank,
titular, cuit, incomingEnabled }], activeKey, incomingMode:'all'|'active', switchedBy/At }`. Cifrado con `_credEncrypt` (clave derivada de
JWT_SECRET). Cada instancia lo descifra a los 9 s y cada 15 s (`_loadFinproCredentials` → `_fpAccounts`, `_fpActiveKey`, `_fpIncomingMode`) y
pone la cuenta EN USO como estado global de `finproService` (`setOverrides`). Sin cuentas en el panel valen las env/SSM
(`FINPRO_API_KEY/SECRET/ACCOUNT/FROM_CVU/WEBHOOK_SECRET/API_URL`) como pseudo-cuenta `key:null` (`_fpEnvAccount`, se guarda como `'env'`).
- **EN USO** = paga retiros (si `bankProvider='finpro'`) y es lo que ve el cliente (si `bankShown='finpro'`). Las demás = **respaldo**.
- **Quién recibe:** `_fpAccountReceives(a)` = tiene credenciales + CVU o n° de cuenta, no está pausada y (modo `all` o es la en uso).
  `_fpMovementAutoOff(m)` da el motivo si la cuenta del movimiento no carga sola (lo usa `_hgMovementAutoOff`, que cubre los DOS bancos).
- **Contexto por cuenta:** toda operación de `finproService` acepta `ctx` (`{key, creds, baseUrl, bankId, account, fromCvu}`); token cacheado por
  cuenta. `_fpCtx(a)` lo arma; **`_fpCtxFor(key)`** lo resuelve para un pago existente y devuelve `{ok:false}` si esa cuenta ya no está (nunca
  cae en otra cuenta).

### 11.3 Cargas entrantes
1. **Webhook secundario** `POST /api/finpro/webhook` (público, firmado HMAC-SHA256 de `timestamp.body` con `X-Webhook-Signature` /
   `X-Webhook-Timestamp`; fail-closed en producción sin secreto). `_finproCheckWebhookSignature` prueba el secreto de cada cuenta. La cuenta
   sale del **CVU destino** (`_fpAccountForCvu`), si no del secreto que firmó, si no la en uso. → `_finproIngestIncoming` crea el
   `BankMovement` (`movementId 'fp:<notification_id>'`, `provider:'finpro'`, `accountKey`; dedupe por id y por coelsa) → `hgcashMatchFromMovement`.
   Entrante a un CVU no cargado, o saliente → `_finproIngestLedger` (`matchStatus 'ignored'`, para la bandeja y el cierre).
2. **Verificación del comprobante** (respaldo si el webhook no llegó): `hgcashMatchFromComprobante` → `_finproVerifyComprobante` →
   `_finproVerifyAcross` pregunta a todas las cuentas que reciben (`transfers/verify/incoming` por coelsa, o monto+fecha con ventana de
   180 min). Confirmada → ingesta + match. No encontrada → `Comprobante.finproVerifyStatus='pending'` y `_finproReverifyTick` reintenta cada
   2 min hasta 90 min. Dos cuentas confirmando transferencias distintas → `ambiguous` (no se carga).
3. El matcheo/carga es el de hgcash (`hgcashAutoCarga`), con el modo (sombra/auto) del banco del movimiento.

### 11.4 Retiros
`/api/admin/payouts/:id/pay` → si `getBankProvider()==='finpro'` → `_payPayoutViaFinpro`: cuenta en uso fresca, resuelve alias
(`accounts/information`), reclamo atómico → `paying`, guarda `fpProcessId` (uuid), `fpTransactionId`, `fpAccountKey`, y manda UN lote
(`transfers/cvu`, `withCvuLock` por CVU de origen). `0201` = aceptado. Sin respuesta (red / 5xx sin código) → queda `paying` con
`fpAccepted:null`: `_finproSyncPayout` (poll cada minuto hasta 24 h, botón sincronizar, callback) pregunta `processes/status` →
`processes/{id}/result` con la cuenta que pagó y aplica vía `handlePayoutStatusWebhook(p, 'finpro')`. **Webhook principal**
`POST /api/finpro/callback`: decide desde el payload solo si la firma es válida Y habla del `fpProcessId` vigente; si no, es una pista y se
consulta. `handlePayoutStatusWebhook` ignora avisos de un banco distinto a `payout.paidVia`.

### 11.4b De qué cuenta sale cada retiro (#223)
`_payoutPickSource(body, monto)` → `{ provider, key }` (key `null` = la cuenta en uso de ese banco). Prioridad: `body.source`
(cuenta elegida para ESE retiro, botón "🏦 Elegir cuenta") > `body.provider` (#213) > `Config['payoutSource'].mode`:
`active` (default) · `fixed` · `richest` (mayor saldo entre `_paySlots()`, las cuentas de los dos bancos que pueden pagar;
saldos por `_paySlotInfo`, caché 20 s). La ruta `/pay` lo deja en `req._paySrc` y los dos caminos pagan con esa cuenta.
En hgcash, la cuenta REAL que debita un perfil la decide `_hgPickApiAccount` (fijada a mano `payAccountId` > CBU > titular >
id guardado > adivinar): un token puede ver varias cuentas. `_hgLastApiPick` recuerda lo último resuelto (para la nota interna).
**Candado por cuenta REAL (#223c):** el envío guarda `lastSendAccountId` (id de la cuenta del banco) y `_payoutResendGuard(…, realAccountId)`
trata como "otra ruta" al mismo perfil con otra cuenta real. `resolveHgcashAccountId({ acct })` (pago) no usa el respaldo "último
movimiento". `richest` en un reintento no rechazado vuelve por la misma cuenta; una cuenta hgcash sin secreto de webhook no se elige sola.
Titulares: `_hgNameKey` (compacto, igualdad) y `_hgNameContains` (palabras enteras); `_normName` es OTRA cosa (identidad bancaria #152).
**Trampas:** la rotación #207 y "USAR ESTA" no cambian de dónde salen los retiros si el modo es `fixed` / `richest`; las bajadas
siguen por la cuenta en uso; un flujo nuevo que pague no debe leer `_hgActiveKey` / `_fpActiveAccount()` directo si corre
dentro de `/pay` (usar `req._paySrc`). Test: `node scripts/test-payout-source.js`.

### 11.5 Endpoints (después de `authMiddleware`; credenciales = solo admin general)
`GET/POST /api/admin/banks` · `GET/POST /api/admin/bank-provider` · `GET/POST /api/admin/finpro/config` (modo) ·
`GET/POST /api/admin/finpro/accounts` · `DELETE /api/admin/finpro/accounts/:key` · `POST …/:key/activate` · `POST …/:key/incoming` ·
`POST …/accounts/incoming-mode` (ver/rotar/pausar/modo: admin, depositor, withdrawer) · `GET /api/admin/finpro/balance` ·
`GET /api/admin/finpro/diag` · `POST /api/admin/finpro/verify`. `GET /api/admin/hgcash/movements?provider=hgcash|finpro`; movimientos y
bandeja traen `hgAccount {key,label,active,bank}` también para Finpro; `GET /api/admin/payouts` trae `bankProvider` y `bankAccount`.

### 11.6 Trampas
- La URL base por defecto (`finpro.DEFAULT_BASE_URL` = `mw-dev.finpro.com.ar`) dice "dev" pero es la que funciona en PRODUCCIÓN (owner lo confirmó con cargas y retiros reales, #209). El panel ya no lo avisa.
- Finpro **no informa reversiones**: una transferencia confirmada se da por firme.
- Un pago existente se consulta con `_fpCtxFor(p.fpAccountKey)`, nunca con la cuenta en uso. Un flujo nuevo que pague guarda `fpAccountKey`.
- No reusar un `process_id` salvo que el lote anterior haya sido ACEPTADO por la misma cuenta; nunca reenviar un lote sin respuesta.
- **Rechazo seguro de un envío** = 4xx (salvo 408/429) o código de la tabla de errores con respuesta < 500. Todo lo demás es "no se sabe": queda
  `paying` y lo resuelve `_finproSyncPayout`. Un lote `hgStatus 'enviando'` (en cola / viajando: `_finproInFlight`, tope 15 min) NO se consulta.
- Después del envío, todo `updateOne` del pago va con `{ id, fpProcessId: processId, status: 'paying' }` (no pisar lo que otro resolvió).
- **Cambio de banco con un intento previo:** `PendingPayout.hgSendUnknown` (envío a hgcash sin respuesta) frena el pago por Finpro hasta que el
  agente confirme (`confirmOtherBank` en el body; el panel muestra el cartel con `needsConfirm`). hgcash consulta a Finpro antes de pagar un
  retiro con `fpProcessId` no rechazado. `handlePayoutStatusWebhook`: ERROR solo actúa sobre `paying`; DONE del banco que NO pagó → alerta.
- No se pueden cambiar credenciales/URL/bankId/CVU de una cuenta con pagos `paying` hechos por ella (ni borrarla).
- La verificación carga el monto que CONFIRMA Finpro, nunca el de la imagen; sin monto informado → revisión.
- `BankMovement.provider` puede faltar en documentos viejos (= hgcash): filtrar con `{ $in: ['hgcash', null] }`.
- El HTML del panel NO debe repetir ids (el bloque de hgcash estuvo duplicado entre COMANDOS y Bancos — Configuración: #202 lo sacó).
- Tests: `node scripts/test-finpro-accounts.js` (corre los bloques reales de server.js recortados por marcadores de texto: si se renombra
  `const FINPRO_DEFAULTS`, `async function _banksPayload` o `const _finproLastProcessByCvu`, actualizar el test) y `node scripts/test-finpro-webhook.js`.

### Candado anti pago doble entre cuentas / bancos (#219)
La idempotencia de cada banco solo vale DENTRO de una cuenta (hgcash: `externalID`; Finpro: `process_id`). Todo camino que mande un retiro
llama, antes de reclamar el `PendingPayout`, a **`_payoutResendGuard(payout, banco, cuenta, cbuDestino, confirmado)`** (devuelve `null` o
`{ http, body }` para responder tal cual): (1) salida del banco ya registrada con el id del retiro → `alreadySent`, nunca se paga otra vez;
(2) desde el primer envío salió el mismo monto al mismo CBU/CVU sin ligar a otro retiro → `needsConfirm`; (3) reintento por otra cuenta u otro
banco → `wait` durante `PAYOUT_RESEND_COOLDOWN_MS` (2 min) y después `needsConfirm` si el envío anterior no quedó `rejected`.
Justo antes del POST al banco: **`_payoutNoteSend(id, banco, cuenta, quién)`**; con la respuesta: **`_payoutNoteResult(id, 'accepted' |
'rejected' | 'unknown', detalle)`** (`PendingPayout.lastSend*` + `sendLog`). En hgcash la cuenta que paga se fija al empezar el pedido
(`_hgAcctPay` / `_hgTokPay`) y el token viaja explícito (`createCashOut({ token })`, `resolveHgcashAccountId({ acct })`): nunca el global.
El panel muestra `wait` / `alreadySent` con un cartel fijo y `needsConfirm` con la confirmación de siempre (`confirmOtherBank`).
Test: `node scripts/test-payout-guard.js` (recorta el bloque entre `const PAYOUT_RESEND_COOLDOWN_MS` y `async function _payPayoutViaFinpro`).

### Retiro "VERIFICANDO" y cartel del chat (#221)
- **Estados que ve el operador** (cartel `loadPayoutBanner`, `GET /api/admin/payouts?status=chat`): `pending_review` → RETIRO PENDIENTE;
  `failed` con `verifyLeftSec>0` → 🛑 VERIFICANDO (sin botones); `paying` → ⏳ EN PROCESO (solo "Consultar estado"); `failed` → PAGO FALLADO
  (botones). `status=chat` solo trae `paying`/`failed` con `lastSendAt` de las últimas 24 h. El listado agrega `verifyLeftSec` y `sendLabel`.
- **Ventana de verificación (solo hgcash):** `PendingPayout.verifyUntil` + `hgSendUnknown`; `_payoutVerifyLeft/_payoutVerifyBlock` (junto al
  candado #219). La abre la rama de fallo de `/pay` cuando hgcash no responde claro; la cierran `handlePayoutStatusWebhook` (`_wasUnknown`:
  el banco lo tiene → `paying`/pagado; ERROR → liberado) y el webhook de movimientos (salida `outKind:'payout'` done → DONE).
  ⚠️ Trampa: toda ruta nueva que cambie el estado de un `PendingPayout` desde `failed` tiene que llamar a `_payoutVerifyBlock` antes.
- **Evento de socket `payout_update`** `{ userId, id, status }` a la sala de admins: refresca el cartel.

### Pagos por fuera de la app y comprobante Finpro (#220)
- **Saliente externo:** un `BankMovement` `Outbound` con `outKind:'unknown'` es una transferencia que la app no originó (alguien la cargó
  en el panel del banco). `_alertUnknownOutbound(movementId)` se dispara al registrarlo (webhook hgcash y `_finproIngestLedger`): espera
  20/60/120 s por si se vincula a un pago nuestro (`hgTxId`/`hgTransactionId`, `fpCoelsaId`, `BankSweep`), reclama `raw._extAlertAt` (una
  alerta por movimiento) y avisa por Telegram; si hay un `PendingPayout` de 48 h con mismo monto (±1) y CBU, nota adminOnly en el chat
  (POSIBLE PAGO DOBLE si está `paying`/`paid`; PAGADO POR FUERA si `pending_review`/`failed`). `_payoutResendGuard` paso 1b usa lo mismo
  para pedir confirmación antes del primer envío. ⚠️ Trampa: todo saliente NUEVO que origine la app tiene que quedar vinculado
  (externalID / payoutId / sweepId) o va a disparar esta alerta.
- **Comprobante Finpro:** `maybeSendFinproReceipt(payout, coelsaId)` en la rama DONE de `handlePayoutStatusWebhook` (hgcash sigue con
  `maybeSendPayoutReceipt`, PDF + foto). Texto por `renderSystemCommand('/sys_payout_receipt_finpro')`, idempotente por `receiptSentAt`.

### Código COELSA del comprobante (#219)
La IA devuelve `codigo_coelsa` además de `numero_operacion` (`comprobanteAiService`, `normCoelsa`: 22 alfanuméricos con letras y números) →
`Comprobante.coelsaCode`. Lo usan `_comprobanteMatchesMovement` (regla 1b: == `BankMovement.coelsaCode`) y `_finproVerifyInputFor` (consulta
por código; si no confirma, se prueba por monto + fecha y solo se adopta si confirma una única transferencia). Una verificación por MONTO que
no alcanza para decidir NO pone el comprobante en `needs_review`: sigue matcheable para el aviso del banco que llega después.

### Rotación: cuenta fuera de la rotación (#219)
`bankRotation.limits[id].skip === true` → nunca es destino de `_bankRotate` y, si está en uso, `_bankRotationTick` no hace nada con ella.

### Cuenta en uso: cambio manual y registro (#218)
Cualquier rol del panel menos `comunidad` cambia la cuenta que ve el cliente con el botón fijo "🏦" (`bankQuickChip`, `admin.js`) →
`POST /api/admin/bank-in-use` (`_bankCanSwitch`). Todo cambio MANUAL (ese botón, la barra, o "USAR ESTA" en las cards de hgcash/Finpro)
queda en `Config['bankSwitchLog']` vía `_bankSwitchLog` (quién, rol, hora, de cuál a cuál); se lee con `GET /api/admin/bank-in-use/log`.
Un camino nuevo que cambie la cuenta en uso a mano tiene que llamar a `_bankSwitchLog`.

---

## 12. Sorteos (#225, réplica del #271 → #271d de BUFFALOGIROX) + interruptores de funciones nuevas — APAGADO de fábrica

### 12.1 Interruptores (`src/services/featureFlags.js`)
`Config['features'] = { sorteos, legacyNotifs }`. `DEFAULTS` + `LABELS`; `getAll()` con cache de 30 s por proceso (cada instancia de EB
relee sola), `isOn(nombre)`, `set(patch, quién)` (lee la base fresca, solo flags conocidos y booleanos), sin base ⇒ valores de fábrica.
Las funciones NUEVAS nacen en `false` (`sorteos`). **`legacyNotifs` (#231) es la excepción: nace en `true`** porque es el sistema de
notificaciones automáticas que ya corría (reglas + encuesta + plantillas programadas, ver §7); apagarlo frena esos tres motores y no
toca lo manual. No copiar ese patrón para una función nueva.
Rutas: `GET /api/admin/features` (todo el staff; el panel esconde del menú los ítems `data-feature` apagados con `applyFeatureNav`),
`POST /api/admin/features` (solo `_isGeneralAdminReq` = rol `admin`; al cambiar algo llama a los hooks de `onFeaturesChanged(fn)`, solo
en la instancia que guardó — hoy sin usos), `GET /api/config/access` (público, sin caché:
`{registrationMode, registerInviteText, features:{sorteos}}`; la PWA lo pide al arrancar desde `auth.js`).
Panel: COMANDOS → "🧩 Funciones nuevas — prender / apagar" (salvo las de BANCO, `featureFlags.BANK_KEYS`: esas en 🏛️ Bancos — Configuración → 🔌, #245) (`loadFeaturesCard` / `saveFeatures`; `_featureOnOrToast` frena la entrada a
una sección apagada). Para sumar una función: `DEFAULTS` + `LABELS`, y que sus rutas/motores consulten `isOn`.

### 12.2 Piezas
- `src/services/sorteos.js` (`sorteosRules`): reglas puras — `normalize`, períodos (`periodOf` / `prevPeriod` / `periodOfKey`),
  `computePoints`, tickets, `commitBlock` / `revealBlock` (cuándo se puede publicar la huella / revelar), `drawIndex`, `extraShuffle`,
  `prizeRef` (reference fija `vip-srt-…`), textos de las Bases.
- Modelos: `SorteoEntry` (inscripción), `SorteoScore` (puntaje por período; `cum` = acumulado apostado por día, **`stat`** = estado de
  lectura por plataforma), `SorteoTicket` (números correlativos; índices únicos `n` y `userId+seq`), `SorteoCounter`, `SorteoImage`.
- `server.js`, bloque entre `// ===== #271 SORTEOS` y `// ===== fin #271 SORTEOS =====` (después de las rutas de funciones, antes del
  fallback de la SPA). Los tests recortan el bloque por esos comentarios.
- Config: `sorteos` (config), `sorteodraws` (acta de los sorteos, escrita POR CAMPO con condiciones), `srtfrz:*` (listas congeladas en
  partes), `sorteoactivated`, `sorteodiag`, `srtlock_*` (locks con dueño), `sorteonudgelast` / `sorteonudgesent` (aviso semanal).
- PWA: `public/js/sorteos.js` (`VIP.sorteos`: `init`, `load`, `open`, `step`, `join`, `terms`) pinta `[data-srt-cards]` del inicio y arma
  la ventana; `html.srt-on` muestra el botón del chat (`metadata.action === 'sorteos'`); abre con `/?open=sorteos` o con el mensaje
  `vip-open` que manda el SW al tocar una push con `data.url`.
- Panel: sección `sorteosSection` (`loadSorteos`, `_srtRender`, `_srtPayCell`, `sorteosPay`, `sorteosPayResolve`, …) y botón
  `btnSorteoExplain` en el header del chat.

### 12.3 Motor (`_sorteoTick`, cada hora, con lock `srtlock_tick`)
Por sorteo y por período (el actual y el que cerró): candidatos = quienes tienen una carga REAL en el período (`SORTEO_REAL_DEP`: sin
regalos ni devoluciones) → `_sorteoStats` → `computePoints` → emisión de tickets (diferencia contra lo ya emitido) → `SorteoScore` →
`_sorteoDrawsAuto` (huellas y revelados automáticos).

**Lo apostado por plataforma (`_sorteoStats`)** — `SorteoScore.stat = { plat, oldWag, oldAt, oldDay, oldTryAt, oldFails, oldEmpty,
oldEmptyC, oldFinal, newWag, noId, final }`:
- jugaygana.io (`User.platform === 'partner'`): `plat.getPartnerPlayStats` de a 100 en cada pasada. Si un lote falla, la pasada de ese
  período TIRA y no se toca ningún puntaje. `newWag` nunca baja (`max(guardado, leído)`).
- JUGAYGANA vieja: `plat.getOldWagered(username, jugayganaUserId, desde, hasta)` (→ `totalBets`), de a un jugador, solo si le toca
  (nunca leído, hace más de `SORTEO_OLD_REFRESH_MS` = 6 h, o falta su lectura final). `SORTEO_OLD_PARALLEL` = 2,
  `SORTEO_OLD_BUDGET_MS` = 15 min por pasada. **Cola (#225b):** ordenada por el último INTENTO (`max(oldAt, oldTryAt)`), no por la
  última lectura buena; cada falla anota `oldTryAt` + `oldFails` y ese jugador espera `SORTEO_OLD_BACKOFF_MS` (30 min) × 2^(fallas−1)
  (tope 24 h; 2 h con el período cerrado) antes de volver a intentarse, así los que fallan siempre no tapan a los demás.
  `plat.getOldWagered` devuelve `kind`: `'net'` (HTML / 5xx / 401 / 403 / 408 / 429 / sin status / excepción) o `'player'` (4xx propio
  del jugador, sin id, sin totales); **solo las `'net'` cuentan para el corte por `SORTEO_OLD_FAIL_STOP` = 8 seguidas.**
  Una falla no tira: ese jugador sigue con su último valor. Sin `jugayganaUserId` ⇒ 0 apostado (`noId`).
- **Lo apostado en la vieja NUNCA baja (#225b):** `oldWag = max(guardado, leído)`. Una lectura MENOR a la guardada (incluido un 0) es
  una lectura fallida: no se guarda, no cuenta como final ni como la lectura única del mudado. Una respuesta 200 SIN `totals.ARS`
  (`parseRoyaltyResponse` → `totalsFound:false`; para reembolsos / referidos sigue siendo `success` con 0, no se tocó) llega como
  `code:'empty'`: con algo guardado = falla; sin nada guardado = "0 probable" (se anota `oldEmpty`, no rompe la racha ni espera) y recién
  cuenta como lectura final a la `SORTEO_OLD_EMPTY_OK` = 2ª vez seguida con el período cerrado (`oldEmptyC`). **Mudado (#225c):** su
  lectura es única y para siempre, así que las dos lecturas vacías tienen que estar separadas por `SORTEO_OLD_EMPTY_GAP_MS` = 24 h
  (`oldEmptyAt`); una lectura con dato en el medio reinicia la cuenta.
- **Días sin leer (#225b / #225c):** si un jugador ANOTADO de la vieja pasó al menos un día ART completo sin leerse (`oldDay` < ayer),
  después de la lectura normal se pide el acumulado al fin de cada día faltante (hasta `SORTEO_OLD_FILL_DAYS` = 7) y `_sorteoTickOne`
  los mete en `cum` (`row.cumFill`): el techo diario se aplica día por día. El "hasta" de cada día es **`plat.oldDayEnd(d)`** = 23:59:59
  de ARGENTINA en el formato de fechas activo (`referralRevenueService.getDateFormat()`; con `iso` manda 23:59:59Z para que siga siendo
  el día `d`) — no armar ese instante a mano. Todo o nada, con salida: cada falla suma `oldFillFails` y a la
  `SORTEO_OLD_FILL_TRIES` = 2ª se guarda la lectura buena SIN repartir (queda sumada al día de hoy, como dicen las Bases). Tope de
  `SORTEO_OLD_FILL_MAX` = 300 consultas "día por día" por pasada (pasado el tope también se guarda sin repartir: `stats.oldLumped`) y
  el tiempo de la pasada se mira entre consulta y consulta. Los no anotados y la lectura única del mudado NO se reparten.
- Mudado: jugaygana.io + lo apostado en la vieja dentro del período, leído una vez y solo si `plat.readsOldPlay` (respeta
  `OLD_NETWIN_CUTOFF_MS`). `platformMigrating` ⇒ no se lee nada en esa pasada.
- `final` = leído hasta el cierre. **La huella del 1° premio y la del SORTEO EXTRA no se publican (ni solas ni desde el panel) mientras
  `_sorteoPendingFinal` > 0**, salvo que hayan pasado 3 días del cierre (`_sorteoFinalBlock`).
- `bonusGranted` = máx(lo que informa jugaygana.io − Σ `metadata.mergedBonus` de los regalos locales [lo que UNIFICAR contó de más,
  #222], regalos locales del período). `_sorteoLocalGifts` suma las Transactions de regalo **y los premios de ruleta acreditados**
  (`DailyRouletteSpin` `status:'credited'`). Desde el #235 ese premio también deja una Transaction `daily_roulette`: el `$match` la
  EXCLUYE (se cuenta una sola vez, desde el giro; `mergedBonus` de esa Transaction tampoco se suma — igual que antes del #235).
- Lo apostado POR DÍA es la diferencia entre acumulados guardados (`cum`).
- Diagnóstico (`Config['sorteodiag'].runs[...].stats`): `oldDue / oldOk / oldFail / oldNet / oldEmpty / oldLeft / oldBackoff /
  oldFailing / noId / oldErr / pendingFinal`; el panel lo muestra.
- **"Recalcular ahora" (#225b)** no espera la pasada: `POST /api/admin/sorteos/recalc` la larga (`_sorteoKick`) y responde
  `{started:true}` (409 si ya corre en esta instancia); el panel consulta `GET /api/admin/sorteos` cada 5 s (`engine.running` sale del
  lock `srtlock_tick`, así vale entre instancias). #225c: el sondeo va contra **`GET /api/admin/sorteos/engine`** (solo motor + diag) y
  actualiza SOLO el renglón `#srtEngineLine`; al terminar recarga la sección una vez (si hay un campo en uso deja "tocá para
  actualizar") y se corta al salir de la sección. Los avisos de la sección salen por `_srtToast` (escapa: `showToast` usa innerHTML).
- **Multicuenta por banco (`_sorteoBankMulti`, #225c):** se excluye SOLO si (a) el mismo CUIT de origen (comparado por dígitos; se
  busca como vino, solo dígitos y con guiones) cargó a dos cuentas, o (b) el mismo nombre normalizado (`fromKey`) cargó a dos cuentas
  en movimientos SIN CUIT (lo que se hacía antes de tener CUIT). Un lado con CUIT y el otro sin = duda ⇒ no se excluye. Los titulares
  PROPIOS no cuentan (`_sorteoOurHolders`: cuentas hgcash y Finpro del panel y de SSM, `Config['cbu'].titular`, y
  `Config['ourHolders']` = lista opcional de nombres / CUIT a mano), con `_nameMatch` (uno contiene al otro, ≥ 5 letras).

### 12.4 Sorteos verificables
Huella (`commit`): con el período cerrado + `FREEZE_H`, se guarda `seedHash` y la lista congelada de tickets que pueden ganar (anotados
antes del cierre, sin bloqueados / staff / multicuenta por banco). Revelado (`reveal`): ≥ `MIN_GAP_H` después y desde la hora
publicada; ganador = `lista[sha256(semilla|sorteo) mod cantidad]`. El SORTEO EXTRA mezcla la lista con `sha256(semilla|sorteo|shuffle)`.
La semilla nunca viaja al panel antes de revelar. Una vez publicada la huella no se repite.

### 12.5 Pago de premios en plata (`POST /api/admin/sorteos/:key/pay`, solo admin general)
Lock `pay-<ref>` de `SORTEO_PAY_LOCK_MS` = 30 min, **renovado cada minuto por un latido mientras la llamada está en vuelo** y soltado al
final → si ya hay `credited` se termina el registro (se evalúa ANTES que `payHold`, y lo limpia) → `payTry.<userId>` con `tryId` (ANTES
de llamar) → `plat.creditUserBalance(usuario, monto, jugayganaUserId, { reference: 'vip-srt-…', description: 'REGALO — Premio del
sorteo — …', rolloverFlow: 'sorteo' })` → `credited.<userId>` → Transaction `srt-<ref>` (`type:'bonus'`,
`metadata.source:'sorteo_prize'`, `_giftMeta`) → `paid.<userId>` condicional (sigue siendo el ganador) → aviso al cliente
(`/sys_sorteo_paid` + `_rollNote` real).
- Falla clara ⇒ se borra `payTry`, `payErr`, 502: se puede reintentar.
- `code:'migrating'` / `platformMigrating` ⇒ 502 `code:'migrating'`, no se movió nada.
- **`ambiguous`, excepción en la llamada o `payTry` huérfano ⇒ `payHold` (con `tryAt` y `platform` del intento) + `payErr` "VERIFICAR"
  + `_alertMoneyAmbiguous` (el contexto dice en qué plataforma fue), 409 `PAY_HOLD`.** El camino del `payTry` huérfano solo TRABA:
  nunca libera. Ese premio no se vuelve a acreditar hasta `POST /api/admin/sorteos/:key/pay-resolve { kind, periodKey, date, userId,
  entered }`: `true` = "ya entró" (anota `credited`, crea la Transaction y marca `paid` sin mandar plata); `false` = "no entró" (borra
  `payHold` / `payTry`). Cada resolución se AGREGA a `payResolvedLog.<userId>` (array; `payResolved` fue el nombre anterior, como
  objeto: no se escribe más) y queda en nota interna del chat.
- **"No entró" es lo único que libera, así que se RECHAZA (#225b):** si ya hay `credited`; si el intento tiene menos de
  `SORTEO_PAY_SETTLE_MS` = 30 min (409 `PAY_SETTLING` + `waitMin`: puede seguir en curso en la plataforma); si existe la Transaction
  `srt-<ref>`; o si la plataforma CONFIRMÓ el ingreso (`payHold.entered === true` o la marca aparte `_sorteoEnteredGet(ref)`).
- **Anotar `credited` (#225b / #225c):** se mira `matchedCount`; si no anotó se relee: mismo `tryId` = ya estaba; `credited` de OTRO
  intento = segunda acreditación ⇒ `payDouble.<userId>` (array, queda en el acta y en rojo en el panel) + `_alertMoneyAmbiguous`
  "POSIBLE PAGO DOBLE", se termina el registro una sola vez y responde 409 `PAY_DOUBLE`; si no, se insiste con `_sorteoRetry` durante
  `SORTEO_PAY_SAVE_MS` = 90 s (aguanta un failover de Atlas; el latido del lock sigue vivo hasta que el pedido termina).
- **La plataforma confirmó y no se pudo anotar (#225c):** primero sale el aviso "ENTRÓ (confirmado por la plataforma) — no se pudo
  anotar" (siempre) y la marca queda en memoria (`_sorteoEnteredMem`); después se insiste 90 s con `payHold` `entered:true`; si tampoco,
  la marca va a un doc APARTE `Config['srtentered_<ref>']` (`_sorteoEnteredPut`, otros 90 s) y, de última, se sigue intentando en
  segundo plano cada 30 s hasta 1 h (`_sorteoEnteredLater`). Responde 502 `CREDITED_UNSAVED`. **El camino del intento huérfano, la
  traba genérica y "No entró" consultan `_sorteoEnteredGet(ref)`** (lectura estricta: si falla, 500 y no se libera nada): con la marca,
  el premio queda trabado como ENTRÓ y solo vale "Ya entró". El doc de la marca no se borra (uno por caso, no molesta).
- **Tope de la llamada (#225c):** `plat.creditUserBalance` corre contra `SORTEO_PAY_DEADLINE_MS` = 25 min (los clientes tienen timeout
  por pedido: 20 s jugaygana.js y giroxService, 30 s jugaygana-movements; pero verifican saldo y reintentan lecturas). Pasado el tope:
  resultado "no se sabe" ⇒ `payHold` + aviso, se apaga el latido y el lock NO se suelta (vence solo). Si la respuesta llega después y
  dice que entró, se guarda la marca "entró" y se avisa. Un latido que no puede renovar el lock queda en el log.
- **Traba + mudanza (#225b):** el GET del panel manda `holdUsers` (plataforma ACTUAL de quien tiene `payHold` / `payTry`) y
  `paySettleMin`; si el intento fue en una plataforma y el cliente ya está en la otra, el panel avisa que el saldo de la vieja se
  trasladó y que hay que mirar el HISTORIAL de movimientos de la plataforma del intento, no el saldo.
- La reference solo deduplica en jugaygana.io: el pago único lo dan el lock + `payTry` / `credited` / `paid`. El monto es siempre el
  del acta.
- Rollover: flujo `sorteo` de `GIFT_ROLLOVER_FLOWS` (COMANDOS). `_sorteoCfgForUser` pone en las Bases el que le toca a ESE cliente; a
  quien sigue en la vieja pero se va a mudar (`platformMigrating` o `plat.wouldMigrate`) y el flujo es > 0 le pasa `rolloverIf` y las
  Bases lo dicen en condicional (`prizeRolloverText(x, ifX)`).

### 12.6 Aviso semanal y lotes "solo aviso"
`_sorteoNudgeTick` (lunes 12 h y 19 h ART, `Config['sorteos'].nudge.enabled`): a quien cargó en 30 días y no se anotó al mensual, por
`_createNotifBatchFromBody` con `giftType:'none'`, `amount:0`, `mode:'window'`, `link:'/?open=sorteos'`; una vez por día por cliente
(`sorteonudgesent`, guardado tanda por tanda; #225c: si no se puede guardar tras 3 intentos, el envío se corta). No va a quien eligió `notificationPlan:'solo_reembolsos'` (#225b). Para eso el sistema de lotes acepta `giftType:'none'` (sin PromoBonus; el mensaje del chat es el texto tal cual) y
`link` (`/^\/\?open=[a-z]{2,20}$/`): va como `data.url` en la push y como `metadata.action` del mensaje (botón del chat).

### 12.7 Tests
`node scripts/test-sorteos-rules.js` (reglas + featureFlags, incluido que `set` no escribe con la base caída),
`node scripts/test-sorteos-server.js` (bloque del server en un `vm`: función apagada, motor, huellas, espera por lectura final, pago en
las dos plataformas, ambiguo / huérfano / migrating y resolución, aviso; #225b: dos pagos a la vez con el lock y el latido, "No entró"
rechazado, pago doble, "entró sin anotar" (también con la base caída: marca aparte y en memoria), cola de la vieja con backoff, sin totales / valor menor, día por día, ruleta y bono
unificado, multicuenta por CUIT y titulares propios), `node scripts/test-sorteos-platform.js` (`platform.js` REAL sobre clientes
falsos: `getPartnerPlayStats` / `getOldWagered` / `readsOldPlay` con el corte fijo; `parseRoyaltyResponse` y `_createNotifBatchFromBody`
reales recortados del código), `node scripts/test-sorteos-front.js` (módulo de la app con un DOM simulado).

---

## 13. Alertas de estafa (#232, réplica del #116a de VIPCARGASANTINOagostonuevo) — APAGADO de fábrica

**Llave:** `featureFlags.fraudRadar` (`false`). **Solo lectura:** no bloquea, no frena plata, no manda avisos, sin cron.

### 13.1 Piezas
- `src/services/fraudRadar.js` — `scan(deps, {days})`, `caseFile(deps, userId)` y `evaluate(u, d, x, opts)` (PURA: recibe los datos
  del cliente y los mapas de valores compartidos, devuelve `{score, level, reasons[]}`). `RULES` = puntos y textos. No escribe nada.
- `server.js`, bloque `// ===== #232 ALERTAS DE ESTAFA` … `// ===== fin #232 ALERTAS DE ESTAFA =====` (el test lo recorta por esos
  comentarios): `_fraudGate` (llave apagada → 404 `FEATURE_OFF`; no admin general → 403), `_fraudDeps()`, memoria `_fraudCache`
  (5 min por período) y `_fraudBusy` (un escaneo a la vez por instancia).
- `User.fraudReview` (`{status:'legit'|'watch'|null, by, at, note}`) y `User.fraudNotes` (últimas 50): lo ÚNICO que se escribe.
  `User.deviceIds` / `User.lastDevice` los llena el medidor (§14.4).
- Panel: `#fraudSection` + `#frCaseModal`; `loadFraud` / `renderFraud` / `openFraudCase` / `fraudReview` / `fraudBlock` / `fraudUnblock`.
  Botones por `data-fr-act|uid|un` + listener `_frOnClick` (nada del cliente dentro de un `onclick`).

### 13.2 Escaneo
1. Candidatos: `Transaction.distinct('userId')` por `timestamp` + `PendingPayout.distinct('userId')` del período; tope
   `MAX_CANDIDATES` = 5.000 (`truncated:true` si hubo más). Solo `role:'user'`.
2. Plata por cliente (180 días): cargas reales (sin regalos ni fallidas), regalos (+ ruleta en plata desde `DailyRouletteSpin`),
   retiros pedidos, transferencias del banco que lo fondearon (`BankMovement.matchStatus ∈ BANK_IDENTITY_STATES`).
3. Cruces agrupados en Mongo (solo vuelven valores compartidos por 2+ cuentas): CUIT / CBU / `fromKey` de origen (identidad #152),
   CBU de retiro (últimos 10 dígitos), token de avisos, `deviceIds`, `phoneKey`, referidos.
4. `evaluate` por cliente; se listan los de 30+ puntos; los bloqueados van al final. Un cliente marcado `legit` va aparte
   (`legit[]`, filtro "Marcados legítimos") y vuelve a `alerts[]` con `wasLegit:true` + `newEvidence{rules,accounts}` solo si hay
   evidencia NUEVA respecto de `fraudReview.seenKeys` / `seenLinked` (lo que el panel mandó al marcarlo): `freshEvidence()`.
   Sin ese registro (marca vieja) no vuelve solo.
5. Regalos y dueño de una Transaction: los reembolsos y el botón Bonus se guardan SOLO con `username` ⇒ toda consulta de regalos
   usa `ownedBy(ids, names)` (`userId` O `userId` vacío + `username`). `wd_other_person` usa solo `PendingPayout.lookupName`.
6. Todas las consultas van con `maxTimeMS` (`MAX_MS` = 60 s, envoltorio `timed()`); si vence, la ruta contesta `503 QUERY_TIMEOUT`
   (`_queryFail`). El cruce de CBU de retiro va acotado a 180 días por `createdAt` (indexado).

### 13.3 Endpoints (después de `authMiddleware`; todos `authMiddleware, adminMiddleware, _fraudGate`)
`GET /api/admin/fraud/alerts?days=&fresh=1` · `GET /api/admin/fraud/case/:id` · `POST /api/admin/fraud/review/:id` (`legit|watch|clear`).

### 13.4 Trampas
- **No hay datos de juego.** La regla `no_play_withdraw` solo corre si alguien inyecta `deps.stats` (hoy nadie): la JUGAYGANA vieja
  no tiene consulta por lote y jugaygana.io comparte el cupo con las operaciones de plata. No inyectarla sin medir ese cupo.
- Desde el #235 la ruleta en plata deja Transaction (`metadata.source:'daily_roulette'`): está excluida de los regalos (se cuenta
  desde los giros): no sacar esa exclusión o se cuenta doble.
- Una regla nueva va en `RULES` + `evaluate` (pura, con su caso en `scripts/test-fraud-radar.js`). Si necesita un cruce nuevo,
  agruparlo en Mongo como los demás (`_sharedBy`), no traer colecciones enteras.
- Esto es una ALERTA para que mire una persona: no colgarle bloqueos ni frenos automáticos sin que el owner lo pida (y, si lo pide,
  detrás de otra llave apagada).
- Test: `node scripts/test-fraud-radar.js`.

## 14. Datos IA + medidor de uso (#233, réplica del #116b de VIPCARGASANTINOagostonuevo) — APAGADO de fábrica

**Llave:** `featureFlags.datosIa` (`false`). **No usa inteligencia artificial** ni `Config['aiconfig']`: agregaciones + reglas.

### 14.1 Piezas
- `src/services/datosIaService.js` — `analyze` (por fechas, día / semana / mes), `compare` (contra "la otra página"), `project`
  (panorama de inversión), `dailyRetained` (cierre diario de la base retenida), `review` (proyección vs. real). Solo lee; los
  modelos le llegan por parámetro (`_datosIaModels()`).
- `server.js`, bloque `// ===== #233 DATOS IA` … `// ===== fin #233 DATOS IA =====`.
- Modelos nuevos: `AppSession` (una por sesión de uso, TTL 180 d sobre `startedAt`) y `DatosIaSnapshot` (historial de cálculos,
  TTL 2 años sobre `createdAt`). ⚠️ El campo del TTL NO lleva `index: true`: con los dos, Mongo deja el índice simple y el TTL no
  se crea (pasó en la primera versión; verificado en mongod que ahora quedan con `expireAfterSeconds`).
- Config propias (claves en minúsculas): `usdtrate`, `adspend`, `adspendtotal`, `otherpagestats`, `projectioncalibration`,
  `datosiapin`. Se leen / escriben con **`_diaGet` / `_diaSet` (estrictos: tiran si la base falla)**, no con `getConfig` / `setConfig`.
- Panel: `#datosIaSection` (clase `.dia`, estilos propios bajo `.dia`), funciones `dia*` / `_dia*`. `_diaKpi(label, val, sub, delta)`
  es UNA sola definición compartida con Sorteos.

### 14.2 Permisos
`app.use('/api/admin/datos-ia', authMiddleware, adminMiddleware, compuerta)`: llave apagada → 404 `FEATURE_OFF`; no admin general →
403; con clave cargada y sin `x-datos-pin` correcto → 423 `PIN_REQUIRED`; 6 fallos → 429 `PIN_LOCKED` 15 min (por usuario del panel,
por proceso). Las rutas de adentro NO repiten middlewares. `GET/POST /api/admin/datos-ia-pin` queda FUERA de esa compuerta (otro
path) y lleva la suya: cargar / cambiar / quitar la clave exige llave prendida, admin general y la clave ACTUAL si ya hay una.
La clave se guarda como hash bcrypt (`Config['datosiapin']`); `''` = sin clave.

### 14.3 Endpoints
`/usdt` (GET, `?fetch=1` = criptoya; POST manual) · `/analysis` · `/spend` · `/spend-total` · `/other` · `/compare` (solo `otherId`) ·
`/projection` · `/daily` · `/history` · `/history/:id` · `/history/:id/review` · `/history/:id/note` · `/calibration`.

### 14.4 Medidor (`POST /api/activity/ping`, `public/js/activity.js`)
- Corre con `datosIa` **o** `fraudRadar`. Con las dos apagadas `_pingOff` responde `{ok:false, off:true}` ANTES del login (ni una
  consulta) y la app no llama: `GET /api/config/access` devuelve `features.activity` y `activity.js` solo avisa si es `true`.
- Cadena de la ruta: `_pingOff` → `_pingIpLimiter` (900/min por IP) → `authMiddleware` → `_pingUserLimiter` (4/min por usuario) →
  ruta. Está EXCLUIDA del `generalLimiter` (`skip`): no gasta el cupo general por IP. Los límites son por instancia (memoria).
- Solo `role:'user'`. Guarda `User.lastDevice` y `User.deviceIds` (últimos 6; índice sparse). `AppSession` solo con `datosIa`
  (pausa > 3 min = sesión nueva). La sesión nueva se crea con id determinístico `s-<userId>-<tramo de 3 min>`: dos avisos
  simultáneos chocan con el índice único de `id` (E11000) y el segundo solo suma un ping. El usuario se escribe UNA vez, con un
  update de pipeline y `$literal` (lo que manda el celular es dato: un modelo que empiece con `$` no se interpreta como campo).
- Bonos vigentes del informe: `_diaPromoConfig()` (bono app hgcash, bono general #224 "va el mayor", reembolsos, ruleta).

### 14.5 Trampas
- La ruleta en plata se cuenta desde `DailyRouletteSpin` (`status:'credited'`), no desde su Transaction (que existe desde el #235);
  `PROMO_TX` excluye `metadata.source:'daily_roulette'`. No sacar esa exclusión: se contaría doble.
- **Fechas:** toda fecha que llega de afuera (panel o config guardada) pasa por `_diaDay` (= `datosIa.parseDay`): `YYYY-MM-DD` =
  mediodía ARGENTINO de ese día. **Nunca `new Date('YYYY-MM-DD')`** (medianoche UTC = 21:00 del día anterior en Argentina: la
  primera versión calculaba el día anterior). `dateKeyART('YYYY-MM-DD')` devuelve el texto tal cual.
- **Retiros devueltos:** "retiros" excluye el retiro cuyo `metadata.payoutId` tiene una devolución (`payout_refund`):
  `refundedPayoutIds()` + `notRefunded()`. No se resta el total de devoluciones. Un flujo nuevo que devuelva un retiro tiene que
  dejar `metadata.source:'payout_refund'` + `metadata.payoutId`, o ese retiro seguirá contando.
- **Regalos sin `userId`** (reembolsos, botón Bonus): se buscan con `ownedBy(ids, names)`; no volver a filtrar solo por `userId`.
- **Memoria y tope:** `_shared(key, fn)` = 5 min de memoria + un solo cálculo a la vez por clave. La MONEDA no entra en la clave
  (los números son en pesos; los textos se arman al devolver). Toda consulta va con `maxTimeMS` 60 s (`timed()`); vencida ⇒
  `503 QUERY_TIMEOUT` (`_queryFail`). Una consulta nueva de estos servicios tiene que usar los modelos envueltos, no `models.X` directo.
- Los tests corren el servicio real sobre `scripts/_mini-mongo.js` (mini Mongo en memoria: tira si se usa un operador que no
  conoce ⇒ si se agrega uno al servicio, sumarlo ahí).
- `adspend` / `otherpagestats` son listas que se leen, modifican y guardan enteras: dos admins guardando a la vez pueden pisarse
  (solo el admin general escribe ahí).
- Un bono automático NUEVO de la carga tiene que sumarse a `_diaPromoConfig` si se quiere que el panorama lo considere.
- Los comentarios marcadores de los dos bloques y el orden (Funciones → #232 → #233 → Sorteos) los usan los tests: no renombrarlos.
- Test: `node scripts/test-datos-ia.js`.

## 15. Historias (#237, réplica adaptada del #117 de VIPCARGASANTINOagostonuevo) — APAGADO de fábrica

**Llave:** `featureFlags.stories`. Bloque de `server.js` entre `// ===== #237 HISTORIAS` y `// ===== fin #237 HISTORIAS =====`
(después de Datos IA, antes de Sorteos; `scripts/test-stories.js` lo recorta por esos comentarios: no renombrarlos).

### 15.1 Modelos
- `Story` (`stories`): documento liviano. `id`, `title`, `text`, `mediaType` (`image`|`none`), `mediaUrl` (ruta propia o `https:`),
  `linkUrl` (`https:` o `app:<sección>`), `hours`, `publishedAt`, `expiresAt`, `isActive`, `repeatWeekly`, `bonusPct` (≤ tope vigente, §15.3b; el modelo admite hasta 100),
  `bonusHours`, `bonusUntil`, `bonusClaims`, `views`, `clicks`, `reactions`, `notifyAll`, `pushStats`, y para las automáticas
  `autoKey` (único, `sa-<día>-<horario>`), `autoKind`, `autoImg` (datos de la foto, `select:false`).
- `StoryMedia` (`storymedias`): los bytes de una imagen subida (`storyId` único, `mime` de lista cerrada, `data` Buffer).
- `StoryView` (`storyviews`): `key` única `<storyId>:<userId>`, `clicked`, `reaction`, TTL 45 días en `createdAt`.
- Config: `storiesConfig` (horas / segundos por defecto), `storyAuto` (`enabled`, llave propia de las automáticas), `storyAutoDiag`.

### 15.2 Rutas (todas con `_storiesGate` → 404 `FEATURE_OFF`; las del panel piden antes sesión y rol: sin sesión 401)
- App: `GET /api/stories/public` (sin sesión, lista corta), `GET /api/stories/active` (+ `claimed`), `POST /api/stories/:id/view|click|react`
  (solo `role:'user'`, límite 90/min por cliente), `POST /api/stories/:id/claim-bonus`, `GET /api/stories/:id/media`, `GET /api/stories/:id/auto.svg`.
- Panel (`_storiesAdminMw` = sesión → rol de panel → llave → solo admin general): `GET|POST /api/admin/stories`, `POST …/config`,
  `GET|POST /api/admin/stories/bonus-cap` (#241), `PATCH|DELETE /api/admin/stories/:id`, `GET /api/admin/stories-autopilot`, `POST …/enabled`, `…/remove`, `…/republish-today`.

### 15.3 Bono de una historia (PLATA)
El bloque no acredita nada. `claim-bonus` crea un `PromoBonus` con `sourceRuleCode:'historia'`, `sourceRuleId:<story.id>`,
`autoApply:true`, `applyScope:'first'`, `expiresAt = story.bonusUntil`, `id = 'st-<storyId>-<userId>'` (único ⇒ una vez por cliente
por historia, también después de usarlo). Desde ahí es un bono de lote: lo toma `claimAutoPromoPercent` en `hgcashAutoCarga` y en
`/api/admin/deposit` (ver §"Bonos automáticos en la carga"), con `_generalBonusDecide` / `_peekLoteBonusAmount`, `_genGo`,
anti-multicuenta y tope global de lotes. Consecuencias que hay que conocer:
- En las notas de la carga y en la Transaction figura como "bono de lote automático … Historia "<título>"" (fuente `notif_batch_auto`).
- La carga manual acredita el bono de lote SIN `reference` (ya era así en `main`); la del banco con `vip-hglote-<chargeKey>`.
- Un bono AMBIGUO queda `used` con alerta `_alertMoneyAmbiguous` y no se reintenta solo; uno RECHAZADO vuelve a `active`.
- Reclamo rechazado (`_storyBonusBlocker`) si el cliente tiene un regalo de fichas pendiente (`HAS_GIFT`) o, con `HAS_BONUS`: un
  cartel que aplica el cajero (`autoApply:false`), un bono "todas las cargas", uno con tope propio (`capARS` / `capExcessPct`) o un
  % ≥. Solo se reemplaza un % automático, de una carga, sin tope propio y menor.
- **Reconciliación (#237b):** después de crear, `_storyBonusReconcile(uname, id)` relee los activos y deja UNO: entre bonos de
  historia gana el mayor % (empate: menor id); el perdedor borra el suyo y contesta 409. Segunda pasada a los 4 s (en memoria) por
  un lote / ruleta % creado en el medio (`_activateBatchPromoBonus` / `_activateRoulettePromoBonus` no reconcilian).
- **La llave para la plata se lee SIN memoria** (`featureFlags.isOnFresh`): en el reclamo y en el cinturón `_storyBonusUsable(pb)`,
  que llaman `claimAutoPromoPercent` y `_peekLoteBonusAmount` solo si el bono es de historia: llave apagada o historia pausada /
  borrada / con `bonusUntil` vencido ⇒ se da de baja y la carga entra sin él (cubre otra instancia, un bono revivido por un
  rechazo de la plataforma y un barrido que no llegó a correr).
- Pausar una historia con bono pone `bonusUntil = ahora`: reanudar o extender NO reabre el bono.

### 15.3b Tope del bono de historia — configurable (#241, decisión del dueño 2026-12-06)
`Config['storyBonusCap'] = { pct, updatedBy, updatedAt }`: entero **1 a 100, de fábrica 30**. Lo cambia SOLO el admin general
(📽️ Historias → 🎚️ Tope del bono de historia; `POST /api/admin/stories/bonus-cap { pct, confirmOver30 }`, detrás de `_storiesGate`).
- **Validación estricta** (`_storyBonusCapParse`): número entero (o texto de 1 a 3 dígitos) dentro del rango; decimales, NaN, textos
  raros, objetos, listas ⇒ 400 `BONUS_CAP`. Más de 30 exige `confirmOver30:true` exacto (400 `CONFIRM_OVER_30`); el panel lo manda
  después de un `confirm`.
- **Lectura** (`getStoryBonusCap` → `_storyBonusCapRead`): directo a la base, SIN memoria (vale al instante en todas las instancias).
  Solo vale un `pct` guardado como NÚMERO entero en rango; falta / inválido / la base no contesta ⇒ **30** (nunca el máximo).
- **Dónde manda** (siempre el valor de ESE momento):
  1. Alta de la historia: `bonusPct` de 1 al tope (fuera ⇒ 400 `BONUS_PCT`, no se recorta en silencio).
  2. Reclamo: el PromoBonus nace con `min(% de la historia, tope)`; "ya lo tenés" contesta lo que rinde hoy.
  3. Aplicación en la carga: `_storyBonusEffPct(pb)` = `min(pb.percent, tope)` para un bono de historia (código `historia` + id
     `st-…`) y `pb.percent` tal cual para cualquier otro. Lo usan `_peekLoteBonusAmount` (la previa que compite con el bono
     general #224) y `claimAutoPromoPercent` (la reserva): **las dos ven el mismo %**. El `claim.pct` que devuelve ya viene recortado
     (y el `label` lo dice), así que los dos caminos de carga no cambiaron.
  4. Lectura para carteles: `_getActivePromoBonus` (cartel del chat y `/api/promo-bonus/mine`). Para lo que NO es historia sigue
     exactamente igual: lote y ruleta sin recorte, cualquier otro código a 30.
  5. Lo que ve la app (`_storyPublic(s, cap)`) y el panel (`bonusPct` publicado + `bonusPctNow`).
- **Bajar el tope:** no reescribe nada. Los PromoBonus ya reclamados conservan su % guardado y se aplican recortados; las historias
  publicadas con más % quedan (la ruta avisa cuántas: `overCap`) y se reclaman / aplican recortadas — su texto, su imagen "en 1 toque"
  y el aviso que ya salió siguen diciendo el % viejo (pausarlas y publicar una nueva). Volver a subirlo devuelve el % guardado.
- **`_storyBonusBlocker` / `_storyBonusReconcile` con % > 30:** misma regla (solo reemplaza un % automático menor, de una carga y sin
  tope propio). El reclamo compara con el % ya recortado; la reconciliación compara contra los que NO son de historia lo que el
  propio rinde hoy (`pctEff`) y entre bonos de historia el % guardado (los dos pedidos de una carrera deciden lo mismo).
- **Tope en pesos (sin regla nueva):** un bono de historia no tiene `capARS` propio ⇒ le rige el tope global de los bonos de lote
  (#172, `_loteBonusAmount` + `Config['hgcashAppBonus']`: el % completo hasta `firstCapARS` — de fábrica $5.000 — y el resto de la
  carga al `firstExcessPct` — 20%). Ej.: historia 50%, carga $10.000 ⇒ $2.500 + $1.000 = $3.500. Igual que un lote de 50%.
- **Lo que NO cambió:** el tope de 30% de los demás bonos automáticos; los lotes (nunca tuvieron el de 30: van hasta 200% porque los
  arma una persona); rollover `bonoAuto` y `_giftMeta`; "va el mayor, nunca se suman"; las historias AUTOMÁTICAS siguen sin bono.
- Carrera conocida: si el tope cambia entre la previa y la reserva de UNA carga (milisegundos), la previa pudo comparar con el %
  viejo. Nunca se suman dos bonos; a lo sumo esa carga lleva el bono menor de los dos.
- `_storyBonusSweep(storyId|null)` = `_storyBonusCancel` ahora + a los ~35 s y ~70 s (timers en memoria). `_storiesFlagWatch`
  (cada 20 s en cada instancia) barre cuando ve pasar la llave de prendida a apagada.
- `_storyBonusCancel(storyId|null)` da de baja los `active` con `usesCount` 0, código `historia` e id `st-…`: al pausar, al borrar y al apagar la llave
  (`onFeaturesChanged`). Extender una historia NO extiende su bono.
- Las métricas del bono en el panel se LEEN de los PromoBonus (`usesCount`, `usesTotalBonus`, `cargaMonto`).

### 15.4 Archivos e imágenes
Nada en disco. Subida: data URL → `_storyDecodeImage` (tipo por primeros bytes, ≤ 4 MB) → `StoryMedia`; se sirve con
`Content-Security-Policy: default-src 'none'; sandbox` y memoria de las últimas 6 por instancia. URL: `_storyMediaUrlOk` (cualquier
`https://…`, sin exigir extensión — la pide el teléfono con `<img>` y ese sitio ve la IP del cliente — o `/img|/icons/…` con
extensión de imagen); el server nunca la pide. La imagen subida de una historia manual vencida hace más de 30 días se borra sola. Automáticas / "bono en 1 toque":
`storyImage.renderSvg(autoImg)` a pedido (`auto.svg`, CSP cerrada). Sin video (la CSP de la app tampoco deja `media-src` externo).

### 15.5 Motores (con la llave apagada solo leen la llave; son 3 `setInterval`, contando el vigía `_storiesFlagWatch`)
La llave tiene 30 s de memoria por instancia: apagarla corta al instante en la instancia que la apaga y en hasta 30 s en las demás
para MOSTRAR historias; la plata (reclamo y aplicación del bono) la lee sin memoria.
- `_storyAutoTick` (cada 5 min, arranca a los 2 min): exige además `Config['storyAuto'].enabled`. Publica las del día según
  `storyAutopilot.planDay(día ART)` (5 horarios 00:05–00:09; "soporte" fijo + 4 que rotan sin repetir el día anterior), apaga las
  de días anteriores y borra las vencidas hace más de 30 días. `autoKey` único ⇒ una sola por horario con varias instancias.
- `_storiesRepeatTick` (cada hora): republica las manuales con `repeatWeekly` a los 7 días (escritura condicional a `publishedAt`).

### 15.6 Front
- PWA `public/js/stories.js` (`VIP.stories`): no pide nada salvo `features.stories === true`; `init()` lo llama `ui.js` al entrar,
  `onAccess()` lo llama `auth.js` cuando llega `/api/config/access`, `reset()` al salir. Todo se pinta con `textContent`; el link
  externo solo si es `https:`; la imagen solo de rutas propias o `https:`. Notificación → `/?story=<id>` (el SW ya reenvía `vip-open`).
- Panel: secciones `stories` y `cronohist` (`data-feature="stories" data-admin-only="1"`), funciones `loadAppStories`,
  `publishAppStory`, `publishQuickBonusStory`, `loadStoriesAuto`, … Botones de fila con `data-*` y un solo listener.

### 15.7 Trampas
- No agregar un hook del bono de historia en las cargas ni un `User.storyBonus`: se sumaría con el PromoBonus.
- El tope del bono de historia es configurable (§15.3b): de fábrica 30, máximo absoluto 100 (`STORY_BONUS_CAP_DEFAULT` /
  `STORY_BONUS_CAP_MAX` + `max` del modelo). Cambiar cualquiera de los dos es decisión del owner. Un lector nuevo de un PromoBonus
  de historia usa `_storyBonusEffPct(pb)`, nunca `pb.percent` directo; y no cachear `getStoryBonusCap()` en caminos de plata (alta, reclamo, carga); para MOSTRAR en la app está `_storyBonusCapShown()` (memoria de 20 s por instancia, #241b).
- No reemplazar `featureFlags.isOnFresh` por `isOn` en el reclamo ni en `_storyBonusUsable`, ni sacar la reconciliación de
  después del `create`: son los dos arreglos de plata de #237b.
- `StoryView.createdAt` no lleva `index:true` (anularía el TTL). No guardar bytes de imagen dentro de `Story`.
- Test: `node scripts/test-stories.js`.

## 16. Centro de avisos y Piloto automático (#238 / #239, réplica RECORTADA del #118 de VIPCARGASANTINOagostonuevo) — APAGADO de fábrica

Dos llaves: `notifCenter` (🧭 Centro de avisos + 📏 Revisión semanal) y `autopilot` (🤖 tarjeta del Cronograma). Todo vive en UN
bloque de `server.js` entre `// ===== #238 CENTRO DE AVISOS + #239 PILOTO AUTOMÁTICO …` y `// ===== fin #238 CENTRO DE AVISOS +
#239 PILOTO AUTOMÁTICO =====` (el test recorta por esos comentarios: no renombrarlos).

### 16.1 Regla de fondo: NADA con regalo sale ni se crea solo
`_anSend` es el ÚNICO punto del bloque que crea lotes y arma el body con `giftType:'none', amount:0, mode:'window',
audienceType:'list'` fijos (lo que le pasen no pisa esos campos). El bloque no llama a `plat.*`, no crea `PromoBonus`, no escribe
`Transaction`, `User` ni `ScheduledCampaign`. Los regalos del recorrido y de los días especiales son TEXTO (sugerencia ≤ 30%).

### 16.2 Piezas
- `src/models/AutoNoticeLog.js` — registro y candado. `key` única: `ap-<día>` (piloto), `nc-<día>` (recorrido), `wr-<lunes>`
  (revisión). Estados `claimed → sent | skipped | cut | error | done`. TTL 180 días sobre `at`.
- `src/services/autopilotPlan.js` (puro) — plan del día (`dayItem`), grupos (`groupsFor` = días del mes / tope; `rotGroupOf`),
  horarios (`inSendWindow`), fechas en hora argentina. `src/utils/arCalendar.js` — feriados y fechas comerciales.
- `src/services/retentionJourney.js` (puro) — segmentos, 14 pasos (`auto:true` solo los 2 sin regalo), `batchBody` (tira si el
  paso tiene regalo). `src/services/weeklyReview.js` (puro) — veredicto y texto del informe.
- Config: `Config['notifcenter'] = { monthlyCap (2–31, 8), journeyAuto (false) }`, `Config['weeklyreview']` (último informe).

### 16.3 Envío (común a los dos motores)
1. Llave con memoria (`isOn`) → horario → ¿ya existe la fila del día? → **turno de envío** (`_anSlotTake`, fila única `slot-send`:
   a lo sumo UN envío automático en curso entre las dos funciones y todas las instancias; el que no lo consigue sale con `busy`
   SIN tomar su día y prueba en el próximo pase; latido cada ~20 s, vencido a los 5 min) → candado del día (`_anClaim`: insertar la
   fila; E11000 = lo tiene otra instancia). El turno se devuelve al terminar (`_anSlotFree`).
2. Llave SIN memoria (`isOnFresh`) → configuración estricta (`_anCfgStrict`, tira si la base no contesta) → audiencia.
3. `_anSend` — GOTEO: lotes de `AN_CHUNK` (1.000) DE A UNO. Antes de cada lote: espera a que el anterior tenga `sendDone`
   (`_anWaitBatchDone`, sondeo cada 3 s, máximo 15 min; si no termina, no sigue), relee la llave sin memoria y el horario / tilde;
   crea el lote con `_createNotifBatchFromBody` firmado `sistema:piloto` / `sistema:centro-avisos`; anota `batchIds` y destinatarios.
   Lo que todavía no salió no está en ningún lote: ese es el freno que no depende de ganarle una escritura al motor de lotes.
   Las rutas "mandar ahora" esperan el resultado 8 s (`_anRouteWait`) y si sigue contestan `{ started:true }`.
   Antes de CADA lote, en este orden: sostener el turno (`_anSlotHold`) → releer la FILA (si ya no está `claimed`, el día terminó:
   apagar y volver a prender no reanuda) → llave sin memoria → horario / tilde → **recontar** `_anLoteCounts` y sacar de la tanda a
   quien ya figura en un lote de hoy o llegó al tope del mes → `_anListSafe` (usernames que solo difieren en mayúsculas). Después de
   crear el lote se relee la fila y el tilde: si el corte llegó en el medio, se corta ese lote ya. Cualquier lectura que falle frena
   con su propio texto (no dice "la llave se apagó").
4. `_anEnd` cierra la fila solo si sigue `claimed` (no pisa un corte) y devuelve lo que la fila dice.
La entrega (push, chat) la hace el motor de lotes existente, sin cambios.

**Topes por cliente** (`_anLoteCounts`, una agregación sobre `NotifBatch` desde el 1° del mes): 1 lote por día y `monthlyCap` por
mes, contando todos los lotes con destinatarios. No cuentan los push de "Redactar" ni las reglas viejas (`legacyNotifs`).
**Piloto:** su grupo del día → app instalada + avisos permitidos → topes → máximo `NOTIF_BATCH_MAX_RECIPIENTS`. No manda si
`_apHumanToday` encuentra una campaña / push masivo de una persona ese día. 19:00–20:59 (a mano 10:00–20:59).
**Recorrido:** `_ncScan` (usuarios + cargas reales de 181 días + lotes); solo `step.auto`; excluye al que recibió un lote en los
últimos 3 días; 17:00–18:59; exige `journeyAuto`.

### 16.4 Freno de mano
`_anCut(feature)` hace dos cosas. (1) **Definitivo:** pasa a `cut` las filas `claimed` de la función (escritura atómica sobre un
documento chico) — `_anSend` relee la fila, así que ese día no se reanuda aunque la llave o el tilde vuelvan a prenderse. (2) Pone
`recipients.delivery:'cut'` a los pendientes (`delivery:null`) y a los `sending` de los lotes ANOTADOS en las filas de la función y
firmados por ella (los dos filtros: un lote de una persona no se corta aunque se llame igual que el sistema). Un `sending` que de
verdad está saliendo termina igual y el motor de lotes pisa el valor con el resultado real; uno huérfano de una instancia caída
queda cortado (sin esto el motor lo reenviaba a los 10 min). Después `_anCutStats` anota en la fila (`cut`) cuántos se procesaron,
cuántos se cortaron y cuántos no llegaron a un lote. Sobre los pendientes: el motor de lotes solo reclama `delivery:null`, así que corta en TODAS las instancias. Lo disparan: el hook
`onFeaturesChanged` al apagar la llave (ya, +35 s, +70 s, +3 min, solo si sigue apagada leída sin memoria), el vigía `_anFlagWatch` de
cada instancia (20 s, cuando ve pasar la llave de prendida a apagada), apagar el tilde `journeyAuto` (con las mismas repeticiones, solo si sigue apagado) y `_anSend` cuando ve la fila cortada, la llave apagada o el tilde apagado.
Se hace lote por lote con `maxTimeMS` 4 s y 4 intentos: esa escritura compite con el motor de lotes sobre el mismo documento y
puede perder muchas veces seguidas (medido: 41–46 s con lotes de 5.000). Por eso NO es la única defensa: el goteo de §16.3
limita lo que puede salir después de apagar al lote en curso (≤ 1.000). El panel muestra esos destinatarios como "✋ cortado".

### 16.5 Endpoints (después de `authMiddleware`; todos `authMiddleware, adminMiddleware, _anGate(llave[, sin memoria])`)
`_anGate`: no admin general → 403; llave ilegible → 503; apagada → 404 `FEATURE_OFF`. Las que mandan o guardan leen sin memoria.
- `GET /api/admin/cronograma-autopilot` · `POST …/skip` `{dayKey, skip}` · `POST …/run-today`
- `GET /api/admin/notif-center[?refresh=1]` · `GET …/step-users?step=` · `PUT /api/admin/notif-center` `{monthlyCap, journeyAuto}` · `POST …/run`
- `GET /api/admin/weekly-review` · `POST …/run`

### 16.6 Trampas
- No reemplazar `isOnFresh` por `isOn` en `_anSend` / `_anGate(…, true)` ni sacar el candado: son el freno y la no-duplicación.
- Un motor nuevo que mande solo: fila única en `AutoNoticeLog` + `_anSend` (nunca un lote armado aparte) + horario + sumarlo a `AN_FEATURES` / `AN_SENDER` para que el freno lo alcance.
- No hacer que un paso con regalo salga solo ni guardar "propuestas" que alguien apruebe con un clic sin que el owner lo pida.
- Una fila `claimed` vieja (instancia caída a mitad) NO se reintenta: es a propósito.
- No volver a crear todos los lotes juntos ni agrandar `AN_CHUNK` sin medir el freno con dos instancias: el corte en la base solo no alcanza.
- `'cut'` es un valor nuevo de `recipients.delivery`: quien cuente entregas tiene que tratarlo como "no enviado".
- Se leen hasta `AN_SCAN_MAX` (60.000) clientes por pasada, en orden de `_id`; con más, el registro lo marca (`scanTruncated`) y la
  pasada siguiente arranca donde terminó esta (`scanLast` de la fila) y da la vuelta (`_anScanUsers`).
- **Qué garantiza el tope de 1 por día:** un lote AUTOMÁTICO nunca incluye a quien ya figura en otro lote de ese día. No cubre un lote
  que una persona manda después, ni uno creado en el instante entre el recuento y la creación, ni los push de "Redactar" / reglas viejas.
- Las filas llevan `kind`: `send` (un día de envío), `review` (revisión semanal), `lock` (el turno). Todo listado o corte filtra `kind:'send'`.
- El recorrido NO mira las Alertas de estafa (#232 no guarda marcas por cliente).
- Revisión semanal: semanas por día calendario argentino (hoy no entra); "regalado" usa `SORTEO_GIFT_TYPES` / `SORTEO_GIFT_SOURCES`
  (definidas más abajo en `server.js`: se usan solo dentro de funciones) + giros de ruleta acreditados, sin la Transaction
  `daily_roulette`; los lotes del mismo nombre y día se miden como uno.
- Test: `node scripts/test-auto-notices.js` (con control de mutación).

---

## 17. CBU por DNI (#242) — APAGADO de fábrica

A los clientes cuyo DNI cae en un rango se les muestra un **CBU especial** (cuenta sin carga automática); al resto, el de siempre.

- **Dónde (#245, pedido del owner: "todo lo de BANCO / CBU se activa desde Bancos — Configuración"):** la llave y la tarjeta 🪪 viven en
  🏛️ Bancos — Configuración (bloque "🔌 Funciones de banco", `loadBankFeatures` / `saveBankFeatures`, debajo de "Datos de pago"), NO en
  COMANDOS. Misma llave `Config['features']` y misma ruta `/api/admin/features` (manda solo `featureFlags.BANK_KEYS` = dniCbu, pepepay;
  el server mezcla). COMANDOS → 🧩 Funciones nuevas las filtra con `bankKeys`. Una llave NUEVA de banco se suma a `BANK_KEYS`.
- **Llaves:** `featureFlags.dniCbu` + `Config['dniCbu']` (`enabled, desde, hasta, cbu, alias, titular, banco, ownDocs`). `dniCbu.normalizeConfig`
  solo da `active:true` con todo completo y válido. `_dniCbuActive()` devuelve la config activa o `null`.
- **Archivos:** `src/services/dniCbu.js` (reglas puras), bloque `// ===== #242 CBU POR DNI` de `server.js`, bloque `#242` de `admin.js`.
- **Decisión:** `_cbuForUser(userId)` → `{ cbu, special, why }`. Sin función activa devuelve `getConfig('cbu')` sin leer al usuario. Con
  función: `dniCbu.decide(user, cfg)` — `cbuMode:'special'` ⇒ especial; `'normal'` ⇒ el de todos; si no, DNI con fuente conocida dentro de
  `[desde, hasta]` (comparación numérica) ⇒ especial. Solo `role:'user'`. Cualquier error ⇒ el de todos.
- **Salidas que pasan por la función:** `GET /api/config/cbu`, `POST /api/cbu/request`, `POST /api/messages/welcome`, `POST /api/admin/send-cbu`.
  Los lectores de `Config['cbu']` que quedan son del panel / bancos (no le hablan al cliente).
- **Modelo `User` (todos `select:false`, sin default):** `dni, dniSource ('manual'|'bank'|'comprobante'), dniAt, dniRef (mov:<id> / comp:<id> /
  admin:<user>)`, `dniPrev*` (el anterior al reemplazo), `dniOther*` + `dniOtherCount` (documento distinto que NO pisó; el contador es
  de ESE documento), `dniSharedSeen`, `cbuMode, cbuModeBy, cbuModeAt`. Quien los necesite los pide con `+campo`. Índices parciales
  `dni_exists_1` / `cbuMode_exists_1` (`$exists:true`).
- **Lo NUESTRO (`_dniCbuOwn`)**: documentos (`ownDocs` + CUIT de cuentas Finpro + `_dniCbuOwnAuto`: `toCUIT` de entrantes y `fromCUIT` de
  salientes de los últimos 120 días, memoria 15 min, `maxTimeMS`), nombres de titulares (config, hgcash, Finpro, los que informa el
  banco) y CBU/alias (el de todos, cuentas con API, la especial).
- **Sin la lista automática no se aprende (#242c / #242d):** `_dniCbuOwn` devuelve `autoOk` (= `_dniCbuOwnAuto` pudo leer el banco
  al menos una vez en esta instancia; lista vacía también vale) y `autoFailSince`. Con `autoOk:false` ni
  `_dniCbuLearnFromComprobante` ni `_dniCbuLearnFromMovement` aprenden (`skip:'own_unknown'`), la recorrida contesta 503
  `OWN_UNKNOWN` antes de buscar la tanda y sin avanzar, y la tarjeta lo avisa. Un fallo se reintenta al minuto y conserva lo leído
  antes; `failSince` guarda el primer fallo de la racha y pasada 1 hora (`DNI_CBU_OWN_STALE_MS`) la tarjeta avisa que se sigue
  usando la última lista (`autoOk` no cambia). La lectura en curso es UNA por instancia (`_dniCbuOwnAutoBusy`).
  **Recuperación:** lo salteado del BANCO vuelve con la recorrida (camina `BankMovement`); lo salteado de un COMPROBANTE no lo
  recupera nadie (ese cliente sigue con el CBU de todos; DNI a mano si hace falta).
  **Límite conocido:** `autoOk` / `failSince` y sus avisos son de la instancia que atiende la tarjeta, no de todas.
- **Aprender el DNI** (todo termina en `_dniCbuApply`: plan de `dniCbu.planApply` + escritura condicional + chequeo cruzado):
  - **Banco** — `_dniCbuLearnFromMovement(movementId, userId)`, un solo enganche: `hgcashAutoCarga` cuando NO es `assign`. Reglas en
    `dniCbu.docFromMovement`: entrante, `auto_charged` + `chargeSource:'auto'`, vinculado a ese usuario. hgcash: `fromCUIT`. Finpro:
    clave de `FP_ORIGIN_KEYS` en `raw` (anidada; se saltean objetos cuyo nombre indica destino / cuenta; dos valores distintos ⇒ nada), o
    `fromCUIT` con `fromCUITSource === 'coelsa:<ese documento>'`, o consulta a Coelsa (`needLookup`).
  - **Comprobante** — `_dniCbuLearnFromComprobante`, reglas en `dniCbu.docFromComprobante(r, own)`: destino nuestro leído
    (`accountIn`: sufijo de ≥ 6 dígitos o alias), origen no nuestro, nombre del ordenante presente y `nameLike` falso contra los
    nuestros y contra el destinatario, documento válido, distinto del destinatario y no nuestro.
  - Descartes comunes: empresa, verificador malo, igual a `toCUIT` / documento del destinatario, documento nuestro.
- **Comprobantes — orden en `analyzeComprobanteFromMessage`:** `_dniCbuComprobanteDest` (solo configuración) → `Comprobante.create`
  (con `special_cbu` si va a la especial) → `_dniCbuAfterComprobante(...)` SIN await (notas + DNI) → matcheo del banco (salvo especial).
- **Finpro — marca:** `_finproIngestIncoming` guarda `fromCUITSource` si el aviso trae `fromCuitSource:'coelsa'` (solo lo pone el webhook
  tras `lookupPayerCached`, con la llave prendida). Un aviso posterior que cambia `fromCUIT` pone su marca o la quita en la misma escritura.
- **Rutas (`/api/admin/dni-cbu/*`, 404 `FEATURE_OFF` con la llave apagada):** `GET|POST config` (admin), `GET user/:userId` (admin, depositor,
  withdrawer), `POST user/:userId/mode` (admin, depositor), `POST user/:userId/dni` (admin), `POST backfill` (admin).
- **Notas internas del chat:** las reciben todos los roles del panel (incluida `comunidad`) ⇒ no llevan el DNI, ni enmascarado.
- **Varias cuentas especiales con tope y rotación (#244):** `Config['dniCbu'].accounts[]` (hasta 3, clave fija por fila `s1`–`s3`,
  `limitDay` / `limitMonth` en pesos o null, `paused`) + `onAllFull` (`normal` = todas llenas ⇒ el CBU de todos; `restart` = otra
  vuelta: tope DIARIO × vuelta, el MENSUAL es duro). Forma vieja de una cuenta ⇒ `s1`. `dniCbu.pickAccount(cfg, usage)` elige SIN
  estado la primera sin pausar que no llegó al tope; `_cbuForUser` la muestra y la anota en `User.cbuShownKey` / `cbuShownCbu` /
  `cbuShownAt`. Lo cargado: `_dniCbuDepositAcct` (en la carga manual, antes del `Transaction.create`) marca `metadata.dniCbuAcct` +
  `dniCbuCbu` según el comprobante especial reciente (`Comprobante.dniCbuAcct` / `dniCbuCbu`) o la cuenta mostrada, SIEMPRE por CBU
  (las filas se pueden reordenar); no marca las elegidas de la bandeja ni origen `hgcash`. Después del create, `_dniCbuUsageTouch()`.
  `_dniCbuUsage` agrega hoy / mes argentino (`dniCbu.artBounds`) las marcadas sin `metadata.movementId` (índice parcial
  `dniCbuAcct_ts`); `usageForCfg` las asigna a cada cuenta por su CBU. Memoria 20 s (con generación), 5 s sin reintentar tras un
  fallo; sin lectura ⇒ la primera cuenta. Despliegue por tandas: no tocar la tarjeta mientras convivan instancias viejas.

**Trampas:**
- Todo lugar NUEVO que muestre o valide el CBU frente al cliente pasa por `_cbuForUser`; no leer `Config['cbu']` directo.
- No guardar nunca un CUIT/CUIL en `User.dni`, ni sacar el DNI de texto libre: siempre `dniFromIdDoc` sobre un campo de ORIGEN.
- No ampliar `LINK_SOURCES` / `LINK_STATES` (vínculos a mano) ni aflojar "destino nuestro leído" del comprobante sin que el owner lo
  pida: son las defensas contra anotar el documento de un tercero o el NUESTRO (incidente de la auditoría: comprobante de un pago nuestro).
- Un documento de Finpro sin marca o sin clave inequívoca no se usa; no volver a deducir "vino de Coelsa" por descarte.
- No poner `await` a `_dniCbuAfterComprobante` / `_dniCbuLearnFromMovement` en los flujos de carga.
- Toda fuente NUEVA de DNI automático mira `own.autoOk` antes de aprender (y devuelve `skip:'own_unknown'`); no dar por leída una lectura fallida.
- No sumar el CBU especial a `Config['cbu']`, `ownCbus`, la rotación ni las cuentas de un banco: dejaría de ser "sin carga automática".
- `special_cbu` es un valor nuevo de `Comprobante.bankMatchStatus`: quien liste comprobantes "sin matchear" tiene que saber que existe.
- El DNI no va en claro a logs, notas, webhooks, exports ni respuestas a la app. Nunca escribir `dni: null` (usar `$unset`).
- Límite: el DNI "por el banco" es el de quien pagó (ver WORKLOG #242, límites conocidos).
- #244: un flujo NUEVO de carga manual que pueda recibir plata de una cuenta especial tiene que marcar la Transaction con
  `_dniCbuDepositAcct` (si no, esa plata no cuenta para el tope y la rotación se queda corta). La marca solo sirve SIN
  `metadata.movementId`. La clave de cuenta es la fila del panel: no reordenar las filas en el código.
- Test: `node scripts/test-dni-cbu.js` (con control de mutación).

## 18. PEPEPAY: tercer banco con API (#243) — APAGADO de fábrica, ETAPA 1 (solo cargas entrantes)

- **Llaves:** `featureFlags.pepepay` (sin ella PEPEPAY no existe: cuentas fuera de memoria, webhook 503, rutas 404 `FEATURE_OFF`) +
  `Config['pepepay'] = { enabled, mode: 'shadow'|'auto' }` leída con `getPepepayConfig()` (con la llave apagada `enabled` es false).
- **Archivos:** `src/services/pepepayService.js` (cliente sin estado global, recibe el `ctx` de una cuenta), bloques de `server.js`
  `// ===== #243 PEPEPAY — núcleo` / `— webhook` / `— endpoints del panel` (cada uno con su `fin`), bloque `#243` de `admin.js`.
- **Cuentas:** `Config['pepepayAccounts'] = { accounts:[{ key 'p1'…'p3', label, clientId/clientSecret/webhookSecret (Enc + Last4),
  baseUrl, cvu, alias, holder, titular, cuit, bank, incomingEnabled }], activeKey, incomingMode 'all'|'active' }`, cifradas con
  `_credEncrypt` y solo desde el panel. En memoria: `_ppAccounts` (recarga cada 15 s). Helpers: `_ppAccountByKey`, `_ppCtxFor(key)`
  (una operación se consulta con LA cuenta que la hizo), `_ppAccountReceives`, `_ppMovementAutoOff`, `_ppAccountLabelFor`, `_ppHolderOf`.
- **Entrantes:** webhook `POST /api/pepepay/webhook` (evento `TRANSFER`). Firma `X-Webhook-Signature-V2` obligatoria; la cuenta sale del
  secreto que firmó (frases distintas por cuenta). `APPROVED` + `sign '+'` → `_pepepayIngestIncoming` (`movementId 'pp:<data.id>'`,
  dedupe por COELSA, `fromKey` #152) ANTES del 200 → `hgcashMatchFromMovement`. El resto (salientes, subcuentas, desde cuentas nuestras,
  monto ilegible) → `_pepepayIngestLedger` (`matchStatus 'ignored'`; saliente con `outKind 'unknown'` → `_alertUnknownOutbound`).
- **Matcheo:** un movimiento `provider:'pepepay'` usa `enabled/mode` de PEPEPAY y los parámetros compartidos de la card de hgcash
  (`_ppCfgMerge`), tanto desde el movimiento (`_bankCfgForMovement`) como desde el comprobante (`_cfgOf`). Sin cuenta identificada no
  carga solo.
- **Lo que NO hace todavía:** pagar retiros, ser "la cuenta que ve el cliente" (no reescribe `Config['cbu']`), entrar en la rotación
  (#207) ni en las llaves de "🏦 Bancos automáticos". Tampoco enseña DNIs al #242 (`dniCbu.rawDocFromMovement` → banco desconocido).
- **Trampa:** todo punto NUEVO que decida por banco (`provider === 'finpro' ? … : hgcash`) tiene que tener su rama `pepepay`; si no, un
  movimiento de PEPEPAY se trata como de hgcash (cuentas, modo, etiquetas). Test: `node scripts/test-pepepay.js`.
- **Etapa 2 (retiros), según la doc:** `GET /api/transfers/verify-account/{cbu|alias}` + `POST /api/transfers/execute` con `origin_id`
  (≤ 22 alfanuméricos, idempotente: repetido = 409 `E_ORIGIN_ID_DUPLICATE`); ante timeout/5xx NO reintentar a ciegas: consultar
  `/api/users/historical?origin_id=`. `GET /api/transfers/{bank_reference}` está deprecado (410). Resultado final por webhook
  `TRANSFER_OUTCOME` (COMPLETED / REJECTED).

## 19. Pedir solo el comprobante completo (#250) — APAGADO de fábrica

- **Llave:** `featureFlags.receiptAsk` (COMANDOS → 🧩 Funciones nuevas).
- **Flujo:** `analyzeComprobanteFromMessage` → la IA lee la imagen (con la llave prendida suma `parece_comprobante` → `looksReceipt`) →
  `_receiptMissing(lectura)` → `_receiptAskMaybe` sin `await`: espera 20 s, vuelve a mirar la llave, el comprobante, las cargas, el chat, los
  agentes y las imágenes posteriores, toma el turno en `ChatStatus.receiptAskAt` (escritura condicional) y manda el mensaje.
- **Tres entradas:** comprobante leído incompleto; imagen que parece comprobante y no se lee; la misma imagen incompleta reenviada.
- **No es durable:** si la instancia se reinicia durante los 20 s, ese pedido se pierde y el chat queda como siempre, para el equipo.

## 20. Registro compartido entre apps (#251) — APAGADO de fábrica

**👥 Lista de repetidos (solo lectura):** `sharedLedger.event()` copia a `repeats` (TTL 180 días) los avisos de `REPEAT_KINDS`; `repeats()` los junta con
`events` y `groupRepeats` une cuentas por comprobante. Ruta `GET /api/admin/shared-ledger/repeats`. No bloquea ni marca a nadie.

`src/services/sharedLedger.js` (acceso a la base común; ninguna función tira, contesta `{unavailable}`) + bloque
`// ===== #251 REGISTRO COMPARTIDO` … `fin` de `server.js`. Segunda conexión de mongoose, perezosa, `BANK_SHARED_URI`.

- **Colecciones:** `transfers` (`_id` = clave; `app`, `state` `claimed` → `charged`, `token`; TTL 180 d), `receipts` (imagen / COELSA),
  `unlinked` (cargas a mano sin transferencia, 3 d), `people` (hash de titular → apps donde cargó), `apps` (latido), `events`.
  Titulares, CUIT y CBU van como sha256 (un CUIT se puede adivinar probando: es minimización, no anonimato). Los usuarios van en claro.
- **Claves:** `c:<COELSA>` y `m:<banco>:<movementId>`. Se reclaman todas o ninguna. El candado es el `_id` único de Mongo.
- **Reclamo:** `_sharedClaim` justo antes de la plataforma, en `hgcashAutoCarga` (automática, asignada, sin comprobante) y en la carga
  manual. `_sharedRelease` solo si la carga seguro no salió; lo ambiguo queda tomado y la otra app la manda a revisión.
- **`_sharedSyncTick` (1 min):** anota lo cargado acá en los últimos 3 días (`BankMovement.sharedSync`: `ok` | `conflict` = POSIBLE CARGA
  DOBLE, chat + Telegram), marca lo pendiente que cargó otra app (`sharedTakenBy`; en `block` pasa a `duplicate`, salvo una carga propia
  en duda) y lee el historial de titulares (`Config['sharedledgerpeople']`).
- **Carga manual:** con transferencia reclamada por otra app, 409 (`SHARED_TAKEN`); si el cajero la eligió no se puede forzar. Sin
  transferencia se miran los comprobantes del cliente (COELSA, o titular + monto en 24 h) y se puede confirmar con `sharedForce`.
- **Reclamo sin terminar de otra app:** 🏦 Banco → "🔓 Soltar" (admin general; más de 30 min y nunca algo ya cargado).

**#251d.** `_hgManualCandidate` / `_hgManualPreClaim` / `hgcashConsumeOnManualDeposit` reciben `excludeIds` (lista): al forzar, la carga
manual vuelve a buscar y reclama la siguiente transferencia igual. `shadow_matched` (24 h) cuenta como candidata SOLO con el registro
prendido. `_sharedNoteUnlinked` anota `c:<COELSA>` como cargada si hay un único comprobante que coincide y no se forzó.

## 21. Carga sin comprobante a un cliente conocido (#252) — APAGADO de fábrica

Bloque `// ===== #252 CARGA SIN COMPROBANTE` … `fin`. `_knownTick` (30 s) mira entrantes `pending` de entre 1 y 30 min; cada una se
evalúa una vez (`BankMovement.noReceipt`). `_knownDecide` exige un solo usuario para ese titular, antecedente `auto_charged` con
comprobante (`chargeSource:'auto'`) en 6 meses, nombre coincidente y CUIT de persona o CBU; solo por nombre pide `allowName` y 2 cargas.
Carga por `hgcashAutoCarga({ known })` (`chargeSource:'auto_known'`: no enseña DNI ni sirve de antecedente). El comprobante que llega
después se ata en `_knownLateReceipt`; si lo mandó otro cliente, alerta. hgcash suele informar solo el nombre: ahí casi todo cae en
"solo por nombre".
Frenos completos (#252b): ver `_knownDecide` (empresa, aviso atrasado, titular en duda, asignada a otro, CUIT distinto, carga manual en
curso) y `_knownOne` (todas las apps del registro con señal de menos de 5 min, en `block` y con historial leído; comprobante visto en otra
app). Un titular en duda (`noReceipt.disputed`) no se vuelve a cargar solo nunca: se limpia a mano en la base.

## 22. Soporte con IA (#260, adaptación del #1042 de PICAROJAoficial) — APAGADO de fábrica, PILOTO

Piezas: `src/services/supportBot.js` (pedido a la IA, reglas, comparación de preguntas; sin Mongo), `src/models/SupportBotLearned.js` ·
`SupportBotLog.js` (TTL 30 días, `messageId` único = turno entre instancias) · `SupportBotStat.js` (por día ART), `ChatStatus.sbHandoffAt` /
`sbMuteUntil`, bloque `// ===== #260 SOPORTE CON IA` … `// ===== fin #260 SOPORTE CON IA =====` de `server.js`, sección 🤖 del panel.

Llaves: `featureFlags.supportBot` + `Config['supportBot'].mode` (`learn` de fábrica | `reply`). La clave de la IA es la de
`Config['aiconfig']` (`supportBot.applyConfig` en `_loadAiConfigIntoService`).

Enganches (SIN await): `_sbOnUserMessage` junto a `_auditRulesOnUserMessage` (REST y socket; solo texto, no comandos ni avisos
automáticos; espera 3,5 s y contesta el último) y `_sbOnAgentMessage` junto a `delayClockResolve(... via:'message')`.

`_sbRun`: llave → mensaje sigue siendo el último → turno (`SupportBotLog.create`) → [solo `reply`: chat `open`, sin silencio, sin pase
reciente, sin persona en `pauseHours`, sin imagen en 30 min] → reclamo / bloqueado ⇒ `_sbHandoff` → tope de respuestas ⇒ `_sbHandoff` →
aprendida aprobada (`bestLearned`, ≥ 0,7) → IA (`generateReply`, JSON con esquema) ⇒ respuesta | pase | silencio. En `learn` nunca se
llama a `_sbSend` ni a `_sbHandoff`.

`_sbSend`: "escribiendo…" (`admin_typing`), demora, y ANTES de crear el mensaje relee la llave sin memoria (`isOnFresh`) y el modo, y
corta si el cliente escribió de nuevo o una persona contestó. Mensaje: `senderId:'support-bot'`, `senderRole:'admin'`, `type:'text'`,
`metadata.bot:true` (el panel lo marca 🤖). Con `close` cierra el chat (`closedBy:'support-bot'`) y frena el reloj de demoras.

Datos que recibe la IA: `_sbFacts` (marca, mínimo de retiro, reembolsos, ruleta, referidos, respuestas rápidas del equipo SIN las que
traen CBU / links, texto extra del panel) y `_sbUserFacts` (días de cuenta, cargas, celular verificado, mudanza, imagen reciente,
comprobantes esperando, último retiro, bloqueado). Nunca el CBU, el DNI ni notas internas.

Guardas duras de `reply` (además de las de arriba): comprobante esperando, retiro `pending_review` / `paying` / `failed`, y
`_sbPendingForHuman` (pase del bot sin atender; imagen de 24 h posterior a la última persona y sin carga después) ⇒ no contesta ni cierra.
Topes: `_sbAiBudget` (día: `dailyAiMax`; 15 por cliente por hora, por instancia), `SB_PENDING_MAX` 500.

**#260l / #260m (mandan sobre el #260k donde difieran):** en PROPONER la barra aparece SIEMPRE: con sugerencia (`sugStatus:'open'`) o solo con el motivo por el que el bot se lo deja al agente (`'note'`, textos en `SB_SUG_NOTES`; con comprobante / retiro pendiente no se sugiere texto ni se llama a la IA, sí el CBU). Un reclamo fuerte, SOLO en PROPONER, va a la IA en modo asistente (`assist`, `ASSIST_NOTE`): propone el primer paso y el agente decide; en aprendizaje y responder sigue yendo a una persona sin IA. De un reclamo se aprende marcado `SupportBotLearned.sensitive` (cinturón propio `autoBeltOk(…, {sensitive:true})` + `SENS_RESULT_RE` + `JUDGE_SENSITIVE`: solo el primer paso general, nunca un resultado): esas entradas se usan de ejemplo ÚNICAMENTE con `assist`, nunca salen literales, no se mezclan con una consulta común (`near` compara `sensitive`) y tienen cupo propio (200). **Una sugerencia la envía UN solo agente:** el panel la RECLAMA antes de enviar (`POST …/resolve` con `sent` / `edited`, escritura condicional a `open` + chequeo de vigencia) y el servidor avisa `sb_suggestion_done` a la sala para borrarla de los demás paneles (incidente 23/12: tres agentes con el mismo chat mandaron tres veces el CBU). Al enviar TAL CUAL una respuesta común (`sugClose`: tilde `closeOnReply`, chat en Abiertos, nada pendiente para una persona, no dudoso) el panel cierra el chat a los 2,5 s, salvo que el cliente escriba, cambie de chat o esté en Pagos.

**#260k MODO PROPONER (`mode:'suggest'`):** igual que aprendizaje (el bot NO le escribe al cliente: `reply` es false y `_sbSend` exige `reply`), pero cuando habría contestado (`ai` / `learned`) o mandado el CBU, `end()` marca la fila `SupportBotLog.sugStatus:'open'` y `_sbSuggestEmit` manda `sb_suggestion` SOLO a la sala del panel `chat_<userId>` (si el cliente ya escribió de nuevo o una persona contestó ⇒ `stale`, no se muestra; con plata pendiente no sugiere). El panel (`sbSuggest*` en `admin.js`, barra `#sbSuggestBar`) ofrece Enviar / Editar / Descartar: el mensaje sale por el camino NORMAL del agente (`sendMessage` / `sendCBU`) y después avisa `POST /api/admin/support-bot/suggestion/:id/resolve` (solo anota: `sent` / `edited` / `discarded` / `ignored`, una vez). Al abrir un chat pide `GET …/suggestion/:userId` (`on:false` ⇒ no pregunta por 5 min). Las dos rutas van con lista de roles `SB_SUG_ROLES` (no `_sbGate`, que es solo admin general). Una sugerencia enviada TAL CUAL no se aprende (`_sbLearnFromLog` compara `agentAnswer` con `draft`): solo se aprende de respuestas de agentes. Contadores `sug*` en `SupportBotStat`.

**#260i:** el reclamo tiene DOS niveles — `isHardComplaint` (sin duda ⇒ persona, sin IA) y dudoso (`isComplaint` sin ser fuerte ⇒ lo decide la IA, con un aviso en `platformNote`, y esa respuesta no cierra el chat). Quien entiende la intención es la IA; las listas de frases son cinturón.

**#260f (revisión antes de pasar a Responder, 2026-12-23):** `_sbRun` lee JUNTOS los textos seguidos del cliente (desde lo último que se le escribió, hasta 5 min / 6 mensajes): `text` es ese conjunto y es lo que miran `wantsCbu` y `bestLearned`; el reclamo se mira en el conjunto y en cada mensaje; la pregunta que se guarda para aprender es el ÚLTIMO mensaje (#260g). El CBU de carga no sale si `supportBot.cbuBlocked(text)` (retiro / cobro / su propia cuenta / reclamo), tampoco cuando lo pide la IA (`send_cbu`) ⇒ pase silencioso. El atajo corto del CBU exige que todas las palabras sean de `CBU_SHORT_WORDS`. `bestLearned` descarta si el cliente dice más de una palabra fuera de la aprendida o una de plata / "no". Una respuesta de la IA que promete (`replyPromises`) no sale ⇒ pase con la frase fija. `_sbHistory` tapa todo mensaje con una cuenta (la IA no la ve). `payoutOpen` = cualquier retiro sin terminar. El CBU no cuenta para `aiMaxReplies`. Tras cerrar el chat se relee si el cliente escribió (reabre). Un reintento ante 429 / 5xx / red; respuesta vacía = `skipped`, no error.

**#260d (manda sobre lo de abajo donde difiera):** una aprobada SOLA (`auto:true`) nunca sale literal — `bestLearned` recibe solo las
`auto !== true`; las demás van a `generateReply({examples})` vía `pickExamples`. La revisión se dispara con la PRIMERA respuesta de un
agente (`_sbLearnFromLog` → `_sbLearnSave` → `_sbAutoReview(id, context)`), hasta `SB_AUTO_TRIES`, con `autoBeltOk` antes de la IA.
Par: `_sbOnAgentMessage` escribe / junta en el último `SupportBotLog` del cliente y agenda `_sbLearnFromLog` (turno `learnedAt`).
CBU: `_sbCbu` (`wantsCbu` o `send_cbu`) usa `_cbuForUser` + `/sys_cbu` y `_sbSend(..., {trusted:true})` — único uso permitido de
`trusted`. No sabe: `unknown` ⇒ `_sbHandoff(..., {silent:true})`. Ruta `POST /api/admin/support-bot/auto-reset`.

**Aprobación automática (#260c, `autoApprove`, apagada de fábrica):** `_sbLearnSave` → `_sbAutoReview(id)` cuando una pendiente de
`source:'agent'` llega a `count >= SB_AUTO_MIN_COUNT` (2). Turno entre instancias: `autoChecked` se marca antes de llamar a
`supportBot.judgeLearned` (prompt estricto + `learnIsSafe` + `isComplaint` en código). Aprobada ⇒ `status:'approved'` con el texto que
devolvió la IA. Rechazada ⇒ sigue pendiente con `autoNote`. Fallo de la IA ⇒ `autoChecked:false` (se reintenta en la próxima aparición).
Las aprobadas más usadas van al prompt (`teamAnswers`).

Trampas: el bot NO es un agente (`_isAgentMsg` lo excluye: ni auditoría ni encuesta) y su frase de espera (`metadata.kind:'handoff'`)
no cuenta como respuesta. Al cliente el mensaje le viaja por `_sbPublicMsg` (sin `senderId:'support-bot'` ni `metadata`): toda ruta o
evento NUEVO que le entregue mensajes al cliente tiene que pasar por ahí. Lo aprendido solo se usa `approved`; `_sbLearnSave` nunca pisa
una respuesta ni cambia su estado, y no le agrega variantes a una aprobada. Prender la llave fuerza `mode:'learn'` (`onFeaturesChanged`).
`bestLearned` exige 2 palabras con sentido en común: no volver a vaciar `STOP` con "como / ya / me / cuando".

**#260o / #260p — qué es "tiene algo pendiente" y la limpieza de retiros viejos.** `_sbUserFacts` cuenta un comprobante o una imagen
solo si son POSTERIORES a la última carga acreditada, y un retiro sin terminar solo si es de los últimos 3 días. El pedido de CBU va
ANTES de esos frenos (se manda siempre). Cuando el cliente escribe, `_sbCleanOldPayouts` (sin `await`) descarta sus pedidos de retiro
de más de 3 días que cumplan TODO: `pending_review`, `deductAtPay:true`, `debitConfirmed` ≠ true, sin `lastSendAt` /
`hgTransactionId` / `fpProcessId`, sin `hgSendUnknown` ni `verifyUntil` vigente. Quedan `cancelled` + `paidVia:'dismissed'` +
`paidBy:'support-bot'` (igual que el botón Descartar: sin devolución ni aviso al cliente) y deja una nota interna en el chat. Es la
única escritura del bot fuera del chat; los demás retiros viejos los resuelve una persona.

**#260r MANUAL PROPIO (el bot se arma su contexto solo).** `Config['supportbotmanual'] = { general[], sensitive[], cursor, ranAt,
updatedAt, runs, pairs, changes, lastError, fails, prev }`. `_sbManualTick` (10 min, cada instancia) → `_sbManualRun(force)`: exige
la llave y la tilde `autoApprove`; cuenta los `SupportBotLog` con `agentAnswer` posteriores a `cursor` (máx. 7 días atrás, dejando
3 min); corre con ≥ 300 (cada 15 min), ≥ 40 (cada hora) o ≥ 5 (cada 6 h); candado `supportbotmanuallock` (10 min) y relectura
ESTRICTA del manual con `Config.findOne` (no `getConfig`, que ante un fallo devuelve "vacío"); `supportBot.buildManual({ prev, pairs })`
devuelve el manual COMPLETO nuevo. Se descarta si viene vacío o con menos del 60% de las líneas (con 10 o más); un fallo no avanza el
cursor (a la 3ª vez seguida, sí). Uso: `_sbManualFacts(cfg)` → `facts.manual` (siempre) y `facts.manualSens` (solo `mode:'suggest'`),
que `serviceFactsText` agrega a los datos de la IA; `judgeLearned` no lo ve. Filtros: `manualClean` (cada línea por `textIsSafe`,
sin `alias:` / `cbu:` / claves, tope 70 + 30 líneas) y `manualAgentText` (una respuesta con una cuenta llega tapada a la IA). Ruta
`POST /api/admin/support-bot/manual { action: 'run' | 'reset' }`; el GET de la sección trae `manual`. Trampas: no pasar `manualSens`
en modo responder; no leer el manual con `getConfig` al armar; las claves de `Config` van en minúsculas (el modelo las baja).

**#260s (reemplaza la forma del manual del #260r).** `Config['supportbotmanual'] = { items[], cursor, ranAt, updatedAt, runs, pairs,
changes, lastError, fails }`, con `items[] = { id, text, kind: general|sensitive, temp, clients[] (userId distintos, máx. 40),
agents[], first, last }`. `buildManual({ items, pairs })` devuelve `ops = { confirm:[{id,talks}], contradict:[{id,talks}],
add:[{text,kind,temp,talks}] }` (la charla N es `pairs[N-1]`: no filtrar ni reordenar `pairs` entre el pedido y `manualApply`).
`manualApply(items, ops, rows, now)` suma clientes, tira lo desmentido (≥ 2 clientes en contra y más que a favor en esa pasada),
agrega candidatos y vence lo viejo. `manualUsable(items, now)` = confirmados (≥ `MANUAL_MIN_CLIENTS` = 3) y vigentes
(`MANUAL_TEMP_DAYS` 3 / `MANUAL_STABLE_DAYS` 30; candidatos `MANUAL_CAND_DAYS` 7): es lo ÚNICO que llega a la IA que contesta
(`_sbManualFacts`). Ya no existe el descarte "menos del 60%": una pasada no puede borrar nada salvo por contradicción o vencimiento.

**#260t ESTADO DE LA PLATA y cinturones.** `_sbUserFacts` agrega `money = { deposits[{amount,min}], receipts[{amount,min}],
payouts[{amount,min,status,paidMin}], imageWaiting }` (o `null` si falló la lectura) y `moneyFresh`. `supportBot.userFactsText` lo
escribe con `moneyLines`; `generateReply` deja pasar una frase de "ya está" solo con `stateBacked(reply, user)`. `generateReply`
recibe `clientText` (lo que escribió el cliente, junto) para `ignoreNotAllowed`. En `_sbRun`: reclamo + `moneyFresh` en modo
`reply` ⇒ lo decide la IA con `soft` (no cierra); `send_cbu` de la IA pasa por `cbuBlocked` y `cbuAskLike`; el silencio
(`sbMuteUntil`) exige un `ignore` previo en 24 h. Manual tras la auditoría: cada dato guarda además `recent[[cliente, ts]]` y
`against[[cliente, ts]]`; `manualApply` exige que la charla citada respalde el texto (`qCommon` ≥ 2 con la respuesta del agente).

**#260u.** No existe más el silencio del bot (`ChatStatus.sbMuteUntil` y `cfg.muteHours` quedan sin uso). `moneyFresh` = carga
acreditada en los últimos 30 min o retiro pagado en el último día.

**#260v.** `generateReply`: `(replyPromises(reply) || statesMoney(reply)) && !stateBacked(reply, user)` ⇒ la respuesta no sale
(persona). `uf` suma `depFresh` / `payFresh` y `money.unmatched` (más comprobantes que cargas en la última hora). La excepción de
`_sbRun` usa `stateEx` (no `soft`) y exige tema: `depFresh` + habla de carga, o `payFresh` + habla de retiro, sin palabras de
premio / bono / "otra". Las lecturas de `Transaction` deposit del bot excluyen `metadata.source:'payout_refund'`.

**#260w.** `money.lastImageMin` / `money.afterImage`; `depFresh = !unmatched && (hay imagen en 24 h ? hay carga posterior a ella :
carga de ≤ 30 min)`. `send_cbu` de la IA pasa si `cbuAskLike(text)` o (`isYes(text)` y `_sbOfferedData(userId, msg)`).

**#260x.** `SupportBotLog.clientAfter` / `afterKind` (lo escribe `_sbNoteClientAfter`, enganchado en `_sbOnUserMessage`, sin await).
`SupportBotLog.question` = todos los mensajes seguidos del cliente juntos. La ruta `…/suggestion/:id/resolve` deja una nota
`adminOnly` con la acción, el agente y la propuesta. `_sbManualRun`: una fila `sugStatus:'sent'` entra como prueba salvo
`afterKind:'bad'` (owner 25/12, #260z19/z20); `buildManual` le pasa a la IA la acción del agente y la reacción del cliente.

**#260y.** `_sbCases()` (14 días, hasta 4000 filas, memoria 3 min) alimenta `supportBot.caseExamples(text, cases, n)` (ejemplos
extra en modo `suggest`) y `supportBot.mastered(text, cases, kind, draft)`. `cfg.autoSolo` (apagada): en `_sbRun`, `soloCheck` deja
salir sola una respuesta `ai` o el CBU en modo `suggest`; `_sbSend` acepta `opts.solo` solo si la config releída sigue en `suggest`
con `autoSolo`. `end()` marca `sugStatus:'solo'` (no emite sugerencia). `_sbNoteClientAfter` también mide las `solo`.

**#260z.** `statesMoney` = `_assertClauses(reply).length > 0 || FUTURE_PROMISE_RE`; `stateBacked` exige `!money.unmatched`, cargas
≤ 24 h / retiros pagados ≤ 48 h y montos comparables. `mastered` usa `_sameAsk` / `_sameAnswer` y la ventana `MASTER_WINDOW` (8).
`SupportBotLog.sugStatus` suma `corrected` (una respuesta sola seguida de un mensaje de agente). `_sbNoteClientAfter` anota solo en
la última fila respondida. `_sbManualRun` lee filas con `agentAt` ≤ ahora − 35 min.

**#260z2.** `statesMoney(reply, clientText)` / `stateBacked(reply, user, clientText)` salen de `_assertScan` (cláusulas + frases
que afirman). `mastered` usa `_answerRel` (`same` / `conflict` / `other`) y, para `cbu`, `_cbuPhrase`. `soloCheck` devuelve
`keepOpen` (no cierra el chat si una persona escribió dentro de `pauseHours`).

**#260z3.** Freno de plata en tres capas: `money_claim` (lo declara la IA, en `REPLY_SCHEMA`), `_clauseClaims` (raíz + tiempo
verbal, por cláusula) y `ASSERT_BARE_RE` con `_ctxState(clientText)`. `stateBacked(reply, user, clientText, claim)` usa cargas de
≤ 6 h y retiros pagados de ≤ 48 h. `mastered` → `_sameAsk` (palabras de contenido) + `_answerRel` (`same` / `conflict` / `other`).

**#252b (§21) — modo `receipt` de la carga a clientes conocidos.** `knownSender.mode`: `shadow` | `receipt` | `auto`. En `receipt` la
transferencia reconocida queda `noReceipt.mode:'espera'` hasta que ese cliente manda una foto válida (`_knownImageQuery`); entonces
`_knownFromWait` revisa todo de nuevo y carga por `_knownFire` → `hgcashAutoCarga({ known: { receipt:true } })`. Campos nuevos:
`Comprobante.looksReceipt`, `Comprobante.knownUsedFor`; `BankMovement.noReceipt.{mode:'espera'|'evaluando', via, trigger, retry}`.

**#260z11 — tercer control `judgeTopic`.** Cuando hay respaldo (`info`) y la frase del código puede salir sin que la mire una
persona (`p.judgeMoney` = modo RESPONDER, o `p.judgeTopic` = PROPONER con la tilde `autoSolo`), se le pregunta aparte a la IA si
el cliente pregunta EXACTAMENTE por ese dato (viajan solo el final del mensaje del cliente, monto y tiempo). Solo `yes` deja salir:
en RESPONDER lo demás ⇒ persona (`moneyBy:'tema'`); en PROPONER el agente conserva el borrador y no sale sola (`'tema-duda'`).
Las listas de frases (`talksOther`, `PAY_TALK_RE` / `PAY_WIDE_RE` / `PAY_MINE_RE`) son solo el primer filtro.

**#260z16 — el control de tema aprende y se mide.** `SupportBotLog.moneyDato` / `topicSame` guardan el dato y la opinión del
control cada vez que se arma la frase de plata (`_mset(r)` en `_sbRun`). En PROPONER `judgeTopic` corre siempre. `topicVerdict(fila)`
= lo que hizo el agente; `topicExamples(casos)` ⇒ `<casos_reales>` del prompt; `topicScore(casos)` ⇒ `GET /api/admin/support-bot`
`.topic` ⇒ línea "🎯 Respuestas de plata" del panel. No cambia cuándo algo sale solo.

**#260z23 — si no entiende, pregunta.** Ante un mensaje sin contexto ("bono" suelto) la IA puede marcar `clarify`. `generateReply` devuelve `asks` y REEMPLAZA su texto por una frase del código (`askTemplate`: tema de una lista fija o la genérica); `isPlainAsk` = es exactamente una de esas frases. Una sola vez: si lo último que le escribió el bot o un agente traía una pregunta ⇒ `unknown` (persona). En `_sbRun` la pregunta nunca cierra el chat; con la tilde `autoSolo` sale sola sin `mastered` (`soloCheck(..., ask)`) con todos sus frenos; la fila queda con `SupportBotLog.ask`, la respuesta del cliente no la cuenta como queja, y una fila `ask` + `corrected` (👎 o corrección del agente) frena la pregunta para ese mensaje en los dos modos (`askMarkedBad`, sin contar saludos).

**#260z24 — comparar por idea y reclamos que ya domina.** `soloCheck` (PROPONER + tilde): si `mastered` no alcanza por palabras, arma candidatas (`sameAskCandidates`: resueltas del mismo tipo, una palabra en común, mismos números, `topicQSafe`, y al menos una aceptada con la respuesta de ahora), le pregunta a `judgeSameAsk` cuáles piden lo mismo y vuelve a correr `mastered` con ese conjunto (`m.idea`). En el camino asistente (reclamo en PROPONER) se intenta `soloCheck('complaint', borrador)` antes de `endAssist`: cuenta solo filas `kind:'complaint'`, exige `judgeMoney` = none, no frase de plata ni de espera, sin plata pendiente; la fila queda `complaint` + `sugStatus:'solo'` (👎 disponible) y el chat abierto.

**#260z26 — más autonomía.** `generateReply`: segunda pregunta fija (`ASK_AGAIN`) si la primera fue nuestra y sigue sin entenderse. `mastered`: `MASTER_MIN_INFO` = 3 para información pura (`plainInfo`). `soloCheck`: `_info` deja contestar información pura aunque haya algo pendiente (`m.pend` ⇒ chat abierto + `keepClock`). `_sbLearnedRecheck` (tick de 10 min, 8 por pasada, campo `SupportBotLearned.recheckedAt`) demuele a pendiente lo aprobado de agentes que `judgeLearned` ya no aprueba. `caseExamples` marca `fixed` lo que el agente escribió en lugar de la propuesta.

**#260z4.** Freno de plata de `generateReply`: `flagged` = `money_claim` (deposit / payout / both) ∨ `replyPromises` ∨ `statesMoney`
∨ `judgeMoney` (solo con `p.judgeMoney` y contexto de plata). Con `flagged`: `backedInfo` (usa `moneyBacking`) ⇒ `reply =
moneyTemplate(info)`; sin respaldo ⇒ handoff. `stateBacked` = `!!backedInfo`.



### Nota #265 (2026-12-29) — multicuenta por banco "dormida" (complemento del #152)
En `hgcashAutoCarga` y en `POST /api/admin/deposit`, una multicuenta confirmada por banco deja de quitar los bonos automáticos si `_bankDupDormant(otras)` da true: ninguna de las otras cuentas del titular cargó en 7 días (Transaction de carga por id o nombre, o `BankMovement` vinculado) y ninguna está bloqueada. Queda `_dupSoft` / `_dupSoftManual`: general, lote y bono app normales; el bono de PRIMERA carga sigue negado (`noFirst`, sin consumir el cupón, y sin el aviso que lo promete). Fail-closed. Los lectores informativos (modal de carga, fraud-check, Alertas de estafa) siguen mostrando el vínculo. Riesgo conocido: lo que es "una vez por cuenta" por el camino de lotes (lote de un uso, bono de historia) lo puede cobrar la misma persona con otra cuenta tras 7 días sin cargar en la primera.


### Nota #266 (2026-12-29) — Soporte con IA: bono propio del cliente
`_sbUserFacts` agrega `bonus` (PromoBonus activo + automático, % efectivo, tope, horas, `blocked` por multicuenta activa). `userFactsText` lo pasa a la IA; el schema suma `bonus_ask`; `generateReply` reemplaza la respuesta por `bonusTemplate(bonus)` (`bonusBy:'dato'`, salta el freno de plata porque el texto es del código) o deriva a una persona (`bonusBy:'revisar'`). No se aprende de esa respuesta.


### Nota #267 (2026-12-29) — Multicuenta: pregunta al cliente
Llave `dupAsk`. `hgcashAutoCarga` (con `_dupBank`, sin `assign`) → `_dupAskMaybe(user, movement)` (reclama `User.dupAsk*`, una vez cada 7 días, manda `supportBot.dupAskTemplate`). `_sbRun` llama primero a `_dupAskAnswer` (ventana 24 h; la pregunta tiene que ser lo último escrito al cliente) → `judgeDupAnswer` → `retire` (chequeos + bloqueo con `dupRetiredAt`), `keep` o `unclear` (persona). `_bankDupDormant` ignora las cuentas bloqueadas con `dupRetiredAt`.
