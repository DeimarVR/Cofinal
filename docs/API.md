# API del panel de Cofinal

Contrato entre el panel (`frontend/`) y el servidor. Es exactamente lo que el panel llama y lo que espera recibir; sale del backend original (`backend/src/routes`, `services`, `lib`) y de las vistas. El servidor simulado del navegador (`frontend/assets/js/mock/router.js`) responde lo mismo, así que cualquier diferencia entre este documento y el simulador es un error de uno de los dos.

## 1. Convenciones

- Todo bajo `/api`, mismo origen que el panel, JSON en UTF-8 (`Content-Type: application/json`). Excepciones: la importación (multipart), crear o editar campañas (multipart), la exportación (CSV) y el flyer (imagen).
- Fechas en ISO 8601 UTC (`2026-12-18T15:04:05.000Z`). Los filtros `from`/`to` llegan como `YYYY-MM-DD` en hora de Colombia (`report_timezone`, America/Bogota) y `to` es inclusivo.
- Cada valor de estado viaja con su texto: `stage` + `stageLabel`, `status` + `statusLabel`, etc. (`lib/labels.js`). El panel no traduce.
- Listas: `{ items: [...], nextCursor }`. `nextCursor` es `null` cuando no hay más. Se pide la siguiente página con `?cursor=<nextCursor>&limit=N` (máx. 100; 200 en auditoría). El cursor es opaco para el panel:
  - por id (`"296"`): contactos, campañas, destinatarios (ascendente), plantillas, usuarios (ascendente), equipos, importaciones;
  - por fecha e id (`"2026-12-18T15:00:26.701123Z_280"`): chats, mensajes de un chat, historial, auditoría.
- Los ids son números.

### 1.1 Errores

Todo error responde `{ "error": "Texto en español para mostrar", "code": "CODIGO" }` con el estado HTTP que corresponde. El panel muestra `error` tal cual y decide por `code`.

| Estado | Cuándo | Códigos frecuentes |
|---|---|---|
| 400 | Dato inválido | `BAD_REQUEST`, `BAD_FILTER`, `BAD_FIELD`, `BAD_PHONE`, `BAD_CODE` (código de 2 pasos mal escrito en una acción con verificación reforzada), `CODE_REQUIRED`, `STEP_UP_REQUIRED`, `WEAK_PASSWORD`, `BAD_CREDENTIALS` (contraseña actual mal escrita al cambiarla), `INVALID_SETTING`, `SELF_ACTION`, `CAP_TOO_HIGH`, `FLYER_REQUIRED`… |
| 401 | Sin sesión o sesión inválida | `NO_SESSION`, `SESSION_EXPIRED`, `SESSION_IDLE`, `SESSION_REVOKED`, `DEVICE_REVOKED`. En el inicio de sesión: `BAD_CREDENTIALS` y `BAD_CODE` (no cierran nada) |
| 403 | Sin permiso | `FORBIDDEN`, `MUST_CHANGE_PASSWORD`, `STAGE_NOT_ALLOWED`, `CSRF`, `DEVICE_REVOKED` (en el paso del equipo) |
| 404 | No existe **o no es suyo** (un asesor nunca recibe 403 por un contacto ajeno) | `NOT_FOUND` |
| 409 | La acción ya no aplica | `WINDOW_CLOSED`, `DUPLICATE_PHONE`, `SUPPRESSED_PHONE`, `IMPORT_BUSY`, `NOT_DRAFT`, `ALREADY_LAUNCHED`, `NO_RECIPIENTS`, `NOT_SENDING`, `NOT_PAUSED`, `NOT_CANCELLABLE`, `LAST_ADMIN`, `EMAIL_TAKEN`, `BAD_STAGE`… |
| 413 | Archivo grande | `FILE_TOO_LARGE`, `FLYER_TOO_LARGE` |
| 429 | Demasiados intentos | `TOO_MANY_ATTEMPTS`, `EXPORT_LIMIT`, `RATE_LIMIT`. Con cabecera `Retry-After` (segundos) |
| 500 | Falla interna | Sin `code`; mensaje genérico |

Ruta inexistente bajo `/api`: `404 { "error": "No encontrado", "code": "NOT_FOUND" }`.

Errores 401 con códigos de sesión → el panel va a `/login?motivo=CODIGO`. `403 MUST_CHANGE_PASSWORD` → el panel muestra la pantalla de cambio de contraseña.

### 1.2 Sesión y CSRF

- Sesión por cookie `httpOnly`, `SameSite=Lax`, `Secure` en producción. El panel manda `credentials: 'same-origin'`.
- Toda petición que no sea `GET`/`HEAD` lleva la cabecera `X-CSRF-Token` con el token que entregó la última respuesta que traía `csrf` (`POST /api/auth/login`, `POST /api/auth/2fa/verify`, `GET /api/auth/session`…). Si no coincide con el de la sesión: `403 { code: 'CSRF' }`. Antes de tener sesión solo se permite `POST /api/auth/login`. Además, si llega la cabecera `Origin` debe ser el mismo sitio.
- Inactividad: 45 min (`idleMinutes` en la sesión). Duración máxima: 10 h. El panel avisa 2 min antes y renueva con `GET /api/auth/session` si el usuario sigue activo.
- Un usuario con `mustChangePassword` solo puede usar `GET /api/auth/session`, `POST /api/auth/logout` y `POST /api/auth/password`; todo lo demás responde `403 MUST_CHANGE_PASSWORD`.

### 1.3 Roles y permisos (`lib/permissions.js`)

Cada ruta exige un permiso, nunca un rol. Sin el permiso: `403 FORBIDDEN`.

| Permiso | super_admin | asesor |
|---|:-:|:-:|
| `dashboard.view` | ✓ | ✓ |
| `contacts.view_all` | ✓ | |
| `contacts.view_own` | ✓ | ✓ |
| `contacts.edit` | ✓ | ✓ |
| `contacts.assign`, `contacts.import`, `contacts.export`, `contacts.delete`, `contacts.view_phone` | ✓ | |
| `chats.reply` | ✓ | ✓ |
| `campaigns.view`, `campaigns.manage`, `templates.view`, `templates.manage` | ✓ | |
| `messages.view_all` | ✓ | |
| `messages.view_own` | ✓ | ✓ |
| `users.view`, `users.manage`, `devices.manage`, `settings.view`, `settings.manage`, `audit.view`, `alerts.view`, `simulator.use` | ✓ | |

**Aislamiento del asesor:** quien no tiene `contacts.view_all` solo ve contactos con `assignedTo` = su id, y solo los chats y mensajes de esos contactos. Un id ajeno responde **404**.

### 1.4 Teléfonos y cédula (`lib/phone.js`)

- Se guardan normalizados: `573001234567` (57 + celular de 10 dígitos que empieza por 3). Se aceptan `300 123 4567`, `3001234567`, `+57 300…`, `3001234567.0` (Excel).
- Toda respuesta con teléfono trae `phoneMasked` = `••• ••• 4567` (o `Eliminado` si se anonimizó).
- Solo con `contacts.view_phone` llega además `phone` = `+57 300 123 4567`. Sin el permiso el campo **no existe** (no viene vacío). Aplica a contactos, chats, historial, destinatarios y tablero (el tablero nunca trae `phone`).
- Sin `contacts.view_phone` la búsqueda `q` no compara contra el número (evitaría la máscara).
- Cédula (`document`): completa con `contacts.view_phone`; si no, `•••` + últimos 3 dígitos.

### 1.5 Verificación reforzada

Exportar contactos, eliminar (anonimizar) un contacto, lanzar una campaña, dar rol de super administrador y reiniciar los 2 pasos de otro usuario exigen `code` (6 dígitos de la aplicación de autenticación) en el cuerpo. Código mal escrito: `400 BAD_CODE` (la sesión sigue válida). 5 fallos en 15 min: `429`.

## 2. Inicio de sesión (`/api/auth`)

Flujo: `login` → (`2fa/setup` la primera vez) → `2fa/verify` → si el equipo está pendiente, `device/continue` cada 10 s hasta `done` → `/app`.

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/auth/session` | — | Nunca 401 sin sesión. Sin sesión: `{ appName, whatsappMode, stage: null }`. A medio camino: `{ appName, whatsappMode, stage: 'password'\|'device_pending', next: 'setup_2fa'\|'verify_2fa'\|'device_pending', csrf }`. Completa: `{ appName, whatsappMode, stage: 'full', csrf, idleMinutes, user: { id, fullName, email, role, roleLabel, permissions: [..], mustChangePassword } }`. Con sesión completa inválida responde los 401 de sesión |
| `POST /api/auth/login` | `{ email, password }` | `{ next: 'setup_2fa'\|'verify_2fa', csrf }`. Error: `401 BAD_CREDENTIALS` «Correo o contraseña incorrectos.», `400` si falta algo, `429 TOO_MANY_ATTEMPTS` (5 por correo o 30 por IP en 15 min) |
| `POST /api/auth/2fa/setup` | `{}` | `{ otpauthUrl, qr (data URL PNG), secret }`. `409 TOTP_ALREADY` si ya está activa; `409 BAD_STAGE` |
| `POST /api/auth/2fa/verify` | `{ code }` | `{ next: 'done'\|'device_pending', csrf }`. `401 BAD_CODE`, `403 DEVICE_REVOKED` (equipo bloqueado), `401 SESSION_EXPIRED` (más de 30 min a medio camino) |
| `POST /api/auth/device/continue` | `{}` | `{ next: 'done'\|'device_pending', csrf }`. `409 BAD_STAGE` si no aplica |
| `POST /api/auth/logout` | `{}` | `{ ok: true }` |
| `POST /api/auth/password` | `{ current, next }` | `{ ok: true }`. `400 BAD_CREDENTIALS` (actual incorrecta), `400 WEAK_PASSWORD` (menos de 10 caracteres, contiene el correo, muy obvia o igual a la actual). Cierra las demás sesiones del usuario; esta sigue |

El equipo se identifica con una cookie propia (`cofinal.dev`). Un equipo nuevo queda `pendiente` hasta que gerencia lo aprueba (salvo el primero del primer super administrador).

## 3. Tablero

`GET /api/dashboard` (`dashboard.view`)

Super administrador (o cualquiera con `contacts.view_all`):

```
{ role,
  funnel: { base, lead, prospecto, aprobado, descartado },          // contactos no anonimizados por etapa
  today: { campaignSent, businessInitiated24h, dailyLimit, dailyMargin, delivered, read, replies, newLeads },
  campaigns: [{ id, name, status, statusLabel, total, sent, pending, sentToday, dailyCap }],   // enviando, pausadas y las que terminaron hoy
  advisors: [{ id, fullName, receivesLeads, openLeads, leadsMonth, prospectosMonth, aprobadosMonth, unread }],
  whatsappAccount: { quality, tier, updated_at, ... }, whatsappMode: 'real'|'simulado',
  alertsOpen, devicesPending }
```

- `campaignSent`, `delivered`, `read`, `replies`: destinatarios enviados hoy (hora de Colombia) en campañas activas en el día; los demás cuentan sobre esos.
- `businessInitiated24h`: personas distintas a las que la empresa escribió primero (plantilla con la ventana cerrada) en las últimas 24 h; es lo que limita Meta.
- `newLeads`: contactos distintos que pasaron a Lead hoy.

Asesor: `{ role, funnel (solo los suyos), recentLeads: [contactoResumen ×10 por assignedAt desc, sin phone], unreadChats }`.

## 4. Contactos (`/api/contacts`)

**contactoResumen**

```
{ id, fullName, city, stage, stageLabel, creditType, tags: [..], origin, originLabel,
  assignedTo: { id, fullName } | null, waOptIn, optedOut, centralesStatus, centralesLabel,
  lastInboundAt, lastOutboundAt, createdAt, phoneMasked, phone? }
```

`stage`: `base|lead|prospecto|aprobado|descartado`. `origin`: `importacion|whatsapp|web|manual`. `centralesStatus`: `sin_consultar|al_dia|reportado|no_autorizo`.

| Método y ruta | Permiso | Entrada | Respuesta |
|---|---|---|---|
| `GET /api/contacts` | `contacts.view_all` o `view_own` | `?q&stage&city&tag&assignedTo(id\|none)&optIn(true\|false)&cursor&limit` | `{ items: [contactoResumen], nextCursor }` orden `id DESC`. `q` busca sin tildes en nombre, ciudad y (con `view_phone`) celular; con 3 o más dígitos busca por número. Filtro inválido: `400 BAD_FILTER` |
| `GET /api/contacts/filters` | idem | — | `{ cities: [..], tags: [..], advisors: [{ id, fullName, isActive }] (vacío sin contacts.assign), creditTypes: [..] (bot_credit_types) }` de los contactos que el usuario puede ver |
| `GET /api/contacts/:id` | idem | — | contactoResumen + `{ document, consents: [{ kind, kindLabel, granted, channel, channelLabel, text, createdAt }], stageEvents: [{ from, to, fromLabel, toLabel, userName, reason, createdAt }], assignmentEvents: [{ fromUser, toUser, byUserName, reason, reasonLabel, createdAt }], conversation: { windowOpen, windowExpiresAt, unreadCount } }`. Listas de la más nueva a la más vieja. Audita `contact.view` |
| `POST /api/contacts` | `contacts.import` | `{ fullName, phone, city?, tags?, waOptIn?, optInSource? }` (`optInSource` obligatorio si `waOptIn`) | `201` contactoResumen. `409 DUPLICATE_PHONE`, `409 SUPPRESSED_PHONE` (pidió borrar sus datos), `400 BAD_PHONE`, `400 OPT_IN_SOURCE`. Con `waOptIn` guarda los consentimientos `datos` y `whatsapp` (canal `asesor`) |
| `PATCH /api/contacts/:id` | `contacts.edit` | `{ fullName?, city?, creditType?, tags?, stage?, centralesStatus?, assignedTo? }` | contactoResumen actualizado. Campos desconocidos: `400 BAD_FIELD`. `creditType` debe estar en `bot_credit_types` (`400 BAD_CREDIT_TYPE`). `assignedTo` (id de asesor activo o `null`) exige `contacts.assign` (`403`). Un asesor no puede volver a `base` (`403 STAGE_NOT_ALLOWED`). Cada cambio de etapa queda en `stageEvents`; cada asignación en `assignmentEvents` (`reasignacion` o `liberado`) |
| `DELETE /api/contacts/:id` | `contacts.delete` | `{ code }` | `{ ok, id, messages, recipientsSkipped }`. Anonimiza (Ley 1581): nombre `Contacto eliminado`, teléfono `eliminado-<id>`, sin cédula, ciudad ni etiquetas, textos de sus mensajes en `null`, baja, sus destinatarios pendientes pasan a `omitido`. Guarda la huella del número para no volverlo a cargar. Desaparece de listas, chats e historial |
| `POST /api/contacts/export` | `contacts.export` | `{ code, q?, stage?, city?, tag?, assignedTo?, optIn? }` | Archivo CSV (`text/csv; charset=utf-8`, `Content-Disposition: attachment`), BOM UTF-8, separador `;`, columnas `Nombre;Teléfono;Ciudad;Etapa;Tipo de crédito;Etiquetas;Asesor;Origen;Acepta WhatsApp;Baja;Creado`. Celdas que empiezan por `= + - @` llevan `'` delante. Máx. 5 por hora por usuario (`429 EXPORT_LIMIT`; un código equivocado no gasta cupo). Audita conteo y filtros |
| `POST /api/contacts/import` | `contacts.import` | multipart: `file` (.xlsx o .csv, máx. 20 MB y 200.000 filas), `optInMode` (`columna\|todos\|ninguno`), `optInSource` (obligatorio con `todos`), `dryRun` (`true\|false`), `mapping` (JSON opcional) | Prueba: `{ fileName, kind, columns: [..], mapping: { fullName, lastName, phone, city, document, tags, optIn } (índice o null), sample: [5 × { fullName, city, phoneMasked, valid, document, tags, optIn }], stats: { rows, valid, invalid, duplicatesInFile, optIn, suppressed, existing } }`. Real: `202 { batchId }` y carga en segundo plano. `409 IMPORT_BUSY` si hay otra en curso. Tipo por los primeros bytes (`.xls` o con clave: `400`) |
| `GET /api/contacts/imports` | `contacts.import` | `?cursor&limit` (20 por defecto) | `{ items: [lote], nextCursor }` |
| `GET /api/contacts/imports/:id` | `contacts.import` | — | lote: `{ id, fileName, status: 'procesando'\|'terminada'\|'fallida', statusLabel, optInMode, optInModeLabel, optInSource, totalRows, processed, inserted, updated, unchanged, invalid, duplicated, suppressed, error, createdBy: { id, fullName }, createdAt, finishedAt }`. El panel lo consulta cada segundo mientras dice `procesando` |

Importación: columnas reconocidas por encabezado sin tildes (`nombre|nombres|cliente`, `apellido`, `celular|móvil|whatsapp|teléfono|cel|tel`, `ciudad|municipio`, `cédula|documento|cc`, `etiqueta|lote|grupo`, `autoriza|acepta|habeas|consentimiento`). Nombres y ciudades en mayúscula inicial. Nuevos entran en `base`, origen `importacion`, con consentimientos `datos` y `whatsapp` si autorizaron. Existentes: solo se llenan campos vacíos, se suman etiquetas (máx. 10) y se gana la autorización si no hay baja; nunca se quita una baja. Si falta la columna del celular (o la de autorización con `columna`) el lote termina `fallida` con `error` y se abre una alerta.

## 5. Chats e historial

| Método y ruta | Permiso | Entrada | Respuesta |
|---|---|---|---|
| `GET /api/chats` | `chats.reply` | `?scope=mine\|all&unread=true&cursor&limit` | `{ items: [chat], nextCursor }` por `lastMessageAt DESC`. `scope=all` exige `contacts.view_all` (`403`); por defecto `all` para gerencia y `mine` para asesores. Solo contactos con al menos un mensaje |
| `GET /api/chats/:contactId/messages` | `chats.reply` | `?cursor&limit` (50) | `{ chat, items: [mensajeChat] (del más nuevo al más viejo), nextCursor }`. Contacto ajeno o anonimizado: `404` |
| `POST /api/chats/:contactId/read` | `chats.reply` | `{}` | `{ ok: true }`. Pone `unreadCount` en 0 |
| `POST /api/chats/:contactId/messages` | `chats.reply` | `{ text }` (1–4.096 caracteres) | `201 { message: mensajeChat }`. Con la ventana de 24 h cerrada: `409 WINDOW_CLOSED`. Si WhatsApp lo rechaza: `502 { error, code: 'SEND_FAILED', message: mensajeChat }`. El bot deja de preguntar a ese cliente |
| `GET /api/messages` | `messages.view_all` o `view_own` | `?campaignId&direction(in\|out)&status&city&sentBy(id\|bot)&from&to&q&cursor&limit` | `{ items: [mensajeHistorial], nextCursor }` por `createdAt DESC`. Sin contactos anonimizados |
| `GET /api/messages/:id` | idem | — | mensajeHistorial completo + `{ payload, businessInitiated, failedAt, sentBy, waMessageId (solo con view_phone) }` |

```
chat = { contactId, contactName, phoneMasked, phone?, city, stage, stageLabel, assignedTo: { id, fullName } | null,
         lastMessageAt, lastMessagePreview (≤80), lastDirection: 'in'|'out'|null, unreadCount,
         windowOpen, windowExpiresAt, optedOut }

mensajeChat = { id, direction: 'in'|'out', kind, body, templateName, status, statusLabel, errorCode, errorTitle,
                fromBot, sentByName, campaignId, campaignName, createdAt, sentAt, deliveredAt, readAt,
                listRows?: [{ id, title }],      // salientes tipo lista (bot)
                buttons?: ['Me interesa', ...] }  // plantillas con botones

mensajeHistorial = { id, contactId, contactName, phoneMasked, phone?, city, direction, kind, body (≤300),
                     templateName, status, statusLabel, errorCode, errorTitle, campaignId, campaignName,
                     sentByName, fromBot, createdAt, sentAt, deliveredAt, readAt }
```

`kind`: `text`, `template`, `list` (bot), `button` (tocó un botón de plantilla), `interactive` (eligió una opción de lista), `image`, `document`, `audio`, `video`, `sticker`, `location`, `contacts`, `reaction`, `otro`. `status`: `en_cola|enviado|entregado|leido|fallido|recibido`. Ventana de 24 h: se abre (o extiende) con cada mensaje entrante; `windowExpiresAt` = último entrante + 24 h.

## 6. Plantillas y campañas

| Método y ruta | Permiso | Entrada | Respuesta |
|---|---|---|---|
| `GET /api/templates` | `templates.view` | `?status&cursor&limit` | `{ items: [plantilla], nextCursor }` sin las `ELIMINADA` |
| `POST /api/templates/sync` | `templates.manage` | `{}` | `{ mode: 'real'\|'simulado', total, created, updated, removed, items: [plantilla] }`. Real: lee Meta (`502 META_ERROR` si falla). Simulado: crea `navidad_cofinal` (MARKETING, encabezado IMAGE, `{{1}}` = nombre, botones Me interesa / No por ahora / No recibir más) y `oferta_credito` |
| `GET /api/campaigns` | `campaigns.view` | `?status&cursor&limit` | `{ items: [campaña + metrics], nextCursor }` por id desc |
| `GET /api/campaigns/:id` | `campaigns.view` | — | campaña + `metrics` + `byStatus: { pendiente, enviando, enviado, entregado, leido, respondio, fallido, omitido }` |
| `GET /api/campaigns/:id/recipients` | `campaigns.view` | `?status&cursor&limit` | `{ items: [{ id, contactId, contactName, city, status, statusLabel, skipReason, errorCode, errorTitle, replyPayload, sentAt, updatedAt, phoneMasked, phone? }], nextCursor }` por id ascendente |
| `GET /api/campaigns/:id/flyer` | `campaigns.view` | — | Imagen JPEG o PNG (`404` si no tiene) |
| `POST /api/campaigns/audience` | `campaigns.manage` | `{ filters: { cities: [], tags: [], stages: [] } }` | `{ count, excluded: { optedOut, noOptIn, cooldown, anonymized } }` |
| `POST /api/campaigns` | `campaigns.manage` | multipart: `name`, `templateId`, `filters` (JSON), `dailyCap`, `sendFromHour` (8), `sendToHour` (19), `startAt` (`''` = al lanzar, o `YYYY-MM-DDTHH:mm` hora de Colombia), `flyer` (archivo) | `201` campaña completa (como `GET /:id`), estado `borrador` |
| `PATCH /api/campaigns/:id` | `campaigns.manage` | multipart con los mismos campos (opcionales) + `removeFlyer=true` | campaña completa. Solo en borrador (`409 NOT_DRAFT`) |
| `DELETE /api/campaigns/:id` | `campaigns.manage` | — | `{ ok: true }`. Solo en borrador |
| `POST /api/campaigns/:id/launch` | `campaigns.manage` | `{ code }` | `{ campaign, recipients }`. Congela los destinatarios. `400 CODE_REQUIRED`/`BAD_CODE`, `409 ALREADY_LAUNCHED`, `409 NO_RECIPIENTS`, `409 ACCOUNT_BLOCKED` |
| `POST /api/campaigns/:id/pause` | `campaigns.manage` | `{}` | campaña completa (`pauseReason` «Pausada por <nombre>.»). `409 NOT_SENDING` |
| `POST /api/campaigns/:id/resume` | `campaigns.manage` | `{}` | campaña completa. `409 NOT_PAUSED`, `QUALITY_RED`, `ACCOUNT_BLOCKED`, `TEMPLATE_NOT_APPROVED` |
| `POST /api/campaigns/:id/cancel` | `campaigns.manage` | `{}` | campaña completa; los pendientes pasan a `omitido`. `409 NOT_CANCELLABLE` |

```
plantilla = { id, name, language, category, categoryLabel, status (APPROVED|PENDING|REJECTED|PAUSED|DISABLED|ELIMINADA…),
              statusLabel, headerFormat (NONE|TEXT|IMAGE|VIDEO|DOCUMENT|LOCATION), bodyText, bodyVariables,
              buttons: [{ type, text }], rejectedReason, isExample, usableForCampaigns, syncedAt, createdAt }

campaña = { id, name, status (borrador|enviando|pausada|terminada|cancelada), statusLabel, pauseReason,
            template: { id, name, language, category, status, statusLabel, headerFormat, bodyText, bodyVariables, buttons },
            filters: { cities, tags, stages }, dailyCap, sendFromHour, sendToHour, startAt, totalRecipients,
            hasFlyer, flyerMime, flyerUrl ('/api/campaigns/<id>/flyer' o null),
            createdBy: { id, fullName }, launchedAt, finishedAt, createdAt, updatedAt,
            metrics: { total, pendiente, enviado, entregado, leido, respondio, fallido, omitido,
                       interesados, bajas, sentToday, estimatedDaysLeft } }
```

Reglas: plantilla `APPROVED`, encabezado `NONE|TEXT|IMAGE` y máx. 1 variable (`400 BAD_TEMPLATE`); flyer obligatorio si el encabezado es IMAGE y prohibido si no (`FLYER_REQUIRED`/`FLYER_NOT_ALLOWED`; JPG o PNG por sus bytes, máx. 5 MB, `413 FLYER_TOO_LARGE`); `dailyCap ≤ whatsapp_daily_limit − whatsapp_daily_margin` (`CAP_TOO_HIGH`); `sendToHour > sendFromHour` (`BAD_HOURS`). Audiencia: autorizó WhatsApp, sin baja, no anonimizado, sin campaña en los últimos `campaign_cooldown_days` y sin estar pendiente en otra campaña activa. Métricas acumuladas: «enviado» incluye entregados, leídos y respondidos; `interesados`/`bajas` cuentan `replyPayload` `INTERESADO`/`BAJA`.

**Ley 2300 de 2023** (`lib/legal.js`): los mensajes de campaña solo salen de lunes a viernes de 7:00 a. m. a 7:00 p. m. y sábados de 8:00 a. m. a 3:00 p. m., nunca domingos ni festivos de Colombia (Ley Emiliani y Semana Santa), cruzado con el horario de cada campaña. La tarea `campanas` (cada 20 s) reparte el cupo del día y se detiene apenas sale de la franja.

## 7. Simulador (solo con `whatsappMode = 'simulado'`; en real responde 404)

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `POST /api/simulator/inbound` | `{ phone, name?, text? \| buttonPayload?+buttonText? \| listReplyId?+listReplyTitle? }` | `201 { contactId, messageId, created, replies: [mensajeChat] }`. Mismo camino que el webhook: crea el contacto (origen `whatsapp`) si no existe, abre la ventana, suma no leídos, marca `respondio` en la campaña más reciente (30 días) y corre el bot |
| `POST /api/simulator/status` | `{ waMessageId, status: 'delivered'\|'read'\|'failed', errorCode? }` | `{ messageId, status, statusLabel, errorCode, errorTitle }`. Nunca baja de estado. Con 131048, 131056, 368 o 130429 pausa todas las campañas y abre una alerta crítica; con 131050 da de baja al cliente |
| `GET /api/simulator/outbox?phone=` | — | `{ contactId, items: [mensajeChat + waMessageId] }` (últimos 50 salientes, del más viejo al más nuevo) |
| `POST /api/simulator/campaign-tick` | `{}` | `{ ok: true, summary: { sent, skipped, failed, requeued, finished, paused, stopped, legalWindow } }` |

Permiso `simulator.use` en todas.

**Bot** (`bot.service.js`): `inicio → ciudad → credito → nombre → listo` con listas interactivas (`ciudad:<i>`, `credito:<i>`; títulos ≤ 24). Se salta los datos que ya tiene. Al terminar: Base → Lead (`reason: 'bot'`), reparto por turno (`assignmentEvents.reason = 'turno'`), texto `asignado` o `sin_asesor` y `fuera_de_horario` si aplica. «asesor»/«humano» salta al final; `BAJA` o «no me escriban» da de baja; `NO_POR_AHORA` responde y vuelve a `inicio`. En `listo` el bot calla. El aviso de datos (`aviso_datos`) va solo a contactos de origen WhatsApp en su primer saludo. Textos y opciones: `settings.bot_texts`, `bot_cities`, `bot_credit_types`.

## 8. Administración

| Método y ruta | Permiso | Entrada | Respuesta |
|---|---|---|---|
| `GET /api/admin/users` | `users.view` | `?cursor&limit` | `{ items: [{ id, fullName, email, role, roleLabel, isActive, receivesLeads, rrOrder, totpEnabled, mustChangePassword, lastLoginAt, createdAt, devices: { approved, pending }, openLeads }], nextCursor }` sin eliminados, por id |
| `POST /api/admin/users` | `users.manage` | `{ fullName, email, role, code? }` (`code` si es `super_admin`) | `201 { user, temporaryPassword }` (16 caracteres, se muestra una sola vez; debe cambiarla al entrar). `409 EMAIL_TAKEN`, `400 STEP_UP_REQUIRED` |
| `PATCH /api/admin/users/:id` | `users.manage` | `{ fullName?, role?, isActive?, receivesLeads?, rrOrder?, releaseLeads?, code? }` | `{ user, changed: [..], released }`. No sobre uno mismo (`400 SELF_ACTION`); nunca sin super administrador activo (`409 LAST_ADMIN`); dar `super_admin` exige `code`. Desactivar o cambiar el rol cierra sus sesiones; `releaseLeads` deja sin asesor sus contactos abiertos |
| `POST /api/admin/users/:id/reset-password` | `users.manage` | `{}` | `{ temporaryPassword }` |
| `POST /api/admin/users/:id/reset-2fa` | `users.manage` | `{ code }` | `{ ok: true }` |
| `POST /api/admin/users/:id/force-logout` | `users.manage` | `{}` | `{ ok: true }` |
| `DELETE /api/admin/users/:id` | `users.manage` | — | `{ ok: true, released }` (borrado lógico; bloquea sus equipos) |
| `GET /api/admin/devices` | `devices.manage` | `?status=pendiente\|aprobado\|revocado\|todos&cursor&limit` | `{ items: [{ id, userId, userName, userActive, label ('Chrome en Android'), status, statusLabel, createdAt, lastSeenAt, lastIp, approvedByName, approvedAt, current }], nextCursor }` |
| `POST /api/admin/devices/:id/approve` | `devices.manage` | `{}` | `{ ok, id, userId }`. `409 BAD_STATUS`, `409 USER_INACTIVE` |
| `POST /api/admin/devices/:id/revoke` | `devices.manage` | `{}` | `{ ok, id, userId }`. No el equipo de la sesión actual (`400 SELF_ACTION`) |
| `GET /api/admin/settings` | `settings.view` | — | `{ values: { report_timezone, whatsapp_daily_limit, whatsapp_daily_margin, campaign_cooldown_days, business_hours: { days: [0-6], from: 'HH:MM', to: 'HH:MM' }, bot_cities, bot_credit_types, bot_texts: {..}, privacy_policy_url }, whatsappAccount: { quality, tier, updated_at }, whatsappMode, editableKeys }` |
| `PUT /api/admin/settings` | `settings.manage` | Solo las llaves que cambian | Lo mismo que `GET` + `changed: [llaves]`. Validación: límite 1–1.000.000; margen 0 a la mitad del límite; espera 0–60 días; horario con al menos un día y `from < to`; ciudades y tipos de crédito 1–10 textos únicos de máx. 24; textos del bot con sus mismas variables (`{nombre}`, `{asesor}`, `{politica}`, `{horario}`), 1–1.000 caracteres (`boton_lista` máx. 20); política vacía o `https://`. Error: `400 INVALID_SETTING`; llaves internas: `400 READ_ONLY_SETTING`; desconocidas: `400 UNKNOWN_SETTING` |
| `GET /api/admin/audit` | `audit.view` | `?userId&action (prefijo: 'campaign')&entity&entityId&from&to&cursor&limit (≤200)` | `{ items: [{ id, action, entity, entityId, userId, userName, ip, deviceId, meta, createdAt }], nextCursor }` del más reciente al más antiguo. `meta` nunca trae teléfonos, nombres de clientes, textos ni códigos |
| `GET /api/admin/alerts` | `alerts.view` | `?open=true\|false` | `{ items: [{ id, level (info\|aviso\|critico), levelLabel, code, title, message, count, firstAt, lastAt, resolvedAt }], nextCursor: null }` (críticas primero) |
| `POST /api/admin/alerts/:id/resolve` | `alerts.view` | `{}` | `{ ok: true }`. `404` si no existe o ya estaba resuelta |

Acciones que quedan en auditoría (el panel las traduce en Registro): `auth.login`, `auth.login_failed`, `auth.logout`, `auth.2fa_enabled`, `auth.2fa_failed`, `auth.stepup_failed`, `auth.password_changed`, `auth.device_blocked`, `device.pending`, `device.approved`, `device.revoked`, `device.bootstrap_approved`, `user.created`, `user.updated`, `user.password_reset`, `user.2fa_reset`, `user.force_logout`, `user.deleted`, `user.super_admin_granted`, `settings.updated`, `contact.view`, `contact.create`, `contact.update`, `contact.anonymize`, `contact.export`, `contact.import`, `campaign.create|update|delete|launch|pause|resume|cancel|auto_pause`, `template.sync`, `chat.read`, `chat.reply`, `alert.resolved`, `simulator.inbound|status|campaign_tick`.

## 9. Diferencias del servidor simulado (solo la demostración)

- Cualquier contraseña de 10 caracteres o más y cualquier código de 6 dígitos valen; `2fa/setup` devuelve `qr: null` (el panel muestra la clave para escribirla).
- `equipo-nuevo@cofinal.co` entra como Diana Benavides desde un equipo nuevo, que «gerencia» aprueba sola a los 15 s.
- `flyerUrl` apunta a una imagen estática o a una data URL reducida (el real sirve `/api/campaigns/:id/flyer` con la sesión).
- El `.xlsx` no se descomprime en el navegador: la prueba arma filas creíbles a partir del nombre del archivo y agrega `note`. El `.csv` sí se lee.
- `campaign-tick` envía al menos 12 por pasada y simula los avisos de entregado y leído de Meta.
- `replyPayload` de un destinatario solo guarda `INTERESADO`, `NO_POR_AHORA` o `BAJA` (los botones de la plantilla). Lo que el cliente elige después en las listas del bot (`ciudad:0`, `credito:1`…) no lo cambia.
