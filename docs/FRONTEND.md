# Panel · Contrato del frontend

Guía para construir pantallas del panel de Cofinal. Complementa la sección 6 de `ARCHITECTURE.md`. Si algo de aquí no te alcanza, agrégalo al componente compartido (`ui.js`) en vez de resolverlo a mano en tu vista, y avísalo en tu informe.

## 1. Archivos

```
frontend/pages/login.html      Entrada: contraseña → 2 pasos → equipo aprobado
frontend/pages/app.html        Panel (una sola página, rutas por hash)
frontend/pages/404.html        Página no encontrada
frontend/manifest.webmanifest  PWA (íconos en assets/img/)
frontend/sw.js                 Service worker: solo /assets/*, /app y /login. NUNCA /api
frontend/assets/css/base.css        Tokens, reset, tipografía, foco
frontend/assets/css/components.css  Componentes (botones, campos, tablas, diálogos…)
frontend/assets/css/app.css         Estructura del panel y estilos de las vistas de gerencia
frontend/assets/css/login.css       Inicio de sesión y 404
frontend/assets/js/api.js      window.api  (HTTP, CSRF, errores)
frontend/assets/js/mock/       Servidor simulado de la demostración (sin backend). Ver README.md y docs/API.md
frontend/assets/js/ui.js       window.ui   (componentes)
frontend/assets/js/app.js      window.cofinal (sesión, menú, rutas, inactividad)
frontend/assets/js/login.js
frontend/assets/js/views/*.js  Una vista por sección
frontend/assets/fonts/         Overpass 400, 600 y 800 (latin, woff2, propias)
```

`app.html` ya carga `views/contactos.js`, `chats.js`, `campanas.js`, `historial.js` y `simulador.js`. Mientras no existan, la sección muestra «en construcción». Si tu vista necesita estilos propios, agrégalos al final de `app.css` en un bloque con el nombre de la vista (`/* ---- Chats ---- */`) o pide crear `assets/css/<vista>.css` y su `<link>` en `app.html`.

## 2. Reglas fijas

1. **CSP** `script-src 'self'; style-src 'self'`: nada de `<script>` en línea, nada de `style=""` en HTML ni en cadenas. Estilos dinámicos con `el.style.prop = valor` o `ui.h('div', { style: { width: '40%' } })`, que usa `el.style` por dentro.
2. **Nunca `innerHTML` con datos.** Construye nodos con `ui.h()` (pone el texto con `textContent`). `ui.h` lanza error si le pasas `html`/`innerHTML`, y descarta `href`/`src` con `javascript:` o `data:` que no sea imagen. `ui.escape()` existe solo para casos raros.
3. **Peticiones solo con `api.*`**: mismo origen, `credentials: 'same-origin'`, `X-CSRF-Token`, manejo de 401/403/429. No uses `fetch` directo.
4. **Celular primero.** Todo funciona a 360 px de ancho sin desplazamiento horizontal. Prueba en 390×844 y en 1366×800. Objetivos táctiles de 44 px como mínimo (`--tap`).
5. **Accesibilidad**: cada campo con su `<label>` (`ui.field` lo hace), foco visible (no quites `outline`), contraste AA (usa los tokens), los diálogos de `ui.modal` atrapan el foco y cierran con Escape, los avisos (`ui.toast`) se anuncian.
6. **Español de Colombia, tuteo, frases cortas.** Botones con verbo: «Guardar cambios», «Lanzar campaña». El aviso usa el mismo verbo: «Campaña lanzada».
7. **Sin datos personales en `console.*`.** Ni teléfonos ni textos de mensajes.
8. **Tema claro por defecto.** El oscuro existe (Perfil › Apariencia). Usa solo tokens y se verá bien en ambos.

## 3. Tokens (`base.css`)

| Token | Claro | Uso |
|---|---|---|
| `--paper` / `--bg` | `#fbfbf2` | Fondo |
| `--card` | `#ffffff` | Tarjetas, campos |
| `--card-alt` | `#f3f4ea` | Bloques dentro de tarjetas, campos de solo lectura |
| `--sea` | `#bfe3ee` | Menú lateral, seleccionado, barra de login |
| `--sea-soft` / `--sea-ink` | `#e6f4f8` / `#1d5f74` | Información, chips, barras del embudo |
| `--ink` / `--text` / `--primary` | `#13242e` | Texto y botón principal |
| `--ink-soft` / `--text-soft` | `#4a5d66` | Texto secundario |
| `--line` | `#d9dccd` | Divisores y bordes de tarjeta |
| `--line-strong` | `#7c8780` | Bordes de campos (3:1) |
| `--magenta` / `--magenta-ink` / `--magenta-soft` | `#d6127e` / `#b0126c` / `#fbe3f0` | Acento de marca: activo, foco, contadores, «sin leer» |
| `--brown` / `--brown-ink` / `--brown-soft` | `#a8551b` / `#7a3d12` / `#f8ecdf` | Avisos, modo simulado, margen |
| `--green` / `--green-ink` | `#d9f2e3` / `#1f6b45` | Éxito y **burbuja de chat** |
| `--danger` / `--danger-soft` | `#b42318` / `#fde8e6` | Errores y acciones destructivas |
| `--focus` | magenta | Anillo de foco |

Tipografía: `--font` (Overpass). Escala `--fs-xs` 12,5 · `--fs-sm` 14 · `--fs-md` 16 (texto y campos; evita el zoom de iOS) · `--fs-lg` 18 · `--fs-xl` 22 · `--fs-2xl` 28 · `--fs-3xl` 40. Pesos: 400 texto, 600 etiquetas y botones, 800 títulos y cifras.

Espacios `--s1`…`--s10` (4, 8, 12, 16, 20, 24, 32, 40). Radios por jerarquía: `--r-sm` 6 (marcas), `--r-md` 10 (botones, campos), `--r-lg` 14 (tarjetas), `--r-xl` 20 (diálogos), `--r-pill`.

Cifras en tablas y contadores: clase `.num` o `font-variant-numeric: tabular-nums`.

## 4. Clases de maquetación

| Clase | Qué hace |
|---|---|
| `.view` | Contenedor de la vista (lo pone el panel). Columna con espacio de 20 px. |
| `.view__intro` | Párrafo corto bajo el título. |
| `.stack`, `.stack--sm`, `.stack--lg` | Columna con espacio 16 / 8 / 24 px. |
| `.cluster`, `.cluster--end` | Fila que se parte, espacio 8 px. |
| `.split` | Fila con extremos separados. |
| `.grid`, `.grid--2`, `.grid--stats` | Cuadrículas que se adaptan (tarjetas ≥300 px, ≥340 px, cifras). |
| `.form-row` | Campos lado a lado que bajan en el celular. |
| `.form-actions` | Botones de formulario a la derecha (ocupan todo el ancho en celular). |
| `.toolbar` (+ `.toolbar__actions`, `.field--half`) | Barra de filtros sobre una lista. |
| `.card`, `.card--flush`, `.card--tint`, `.card__head`, `.card__title`, `.card__sub`, `.card__foot` | Tarjetas. `--flush` sin relleno (para tablas). |
| `.rows` + `.row`, `.row__main`, `.row__title`, `.row__meta`, `.row__end`, `.row__chev` | Lista de filas con enlace (leads, campañas). |
| `.meta-list` | Metadatos en línea separados por una barra fina (no uses « · »). |
| `.kv` (`<dl>`) | Pares etiqueta/valor. |
| `.note`, `--warn`, `--danger`, `--ok`, `--plain` | Avisos dentro de la página (con `ui.icon` como primer hijo). |
| `.callout`, `--warn`, `--danger`, `--accent` | Enlace destacado a un pendiente (ver Inicio). |
| `.person`, `.person__name`, `.person__mail` | Avatar + nombre + correo. |
| `.section-title` | Subtítulo de sección dentro de la vista. |
| `.hide-phone`, `.only-phone` | Ocultar por debajo / por encima de 720 px. |
| `.text-soft`, `.text-sm`, `.text-xs`, `.text-strong`, `.text-danger`, `.text-ok`, `.sr-only` | Texto. |

Cortes: **720 px** (tablas → tarjetas, `hide-phone`), **960 px** (menú lateral en vez de barra inferior), **600 px** (diálogos como hoja inferior).

Para chats: la burbuja entrante puede usar `--card` con borde `--line`, la saliente `--green` con texto `--ink`; la hora en `--fs-xs` `--text-soft`.

## 5. `window.cofinal` (app.js)

### Registrar una vista

```js
(function () {
  'use strict';
  var h = ui.h;

  function render(container, params, ctx) {
    // #/contactos/123?tab=historial → params = { id: '123', segments: ['123'], query: { tab: 'historial' }, path }
    if (params.id) return renderDetail(container, params.id, ctx);
    ctx.setActions(ui.button('Importar', { icon: 'upload', variant: 'secondary', onClick: openImport }));
    ...
    return api.get('/api/contacts', { signal: ctx.signal }).then(...);   // puede ser async
  }

  function renderDetail(container, id, ctx) {
    ctx.setTitle('Contacto');
    ctx.setBack('#/contactos');            // flecha «volver» en el encabezado
    ...
  }

  cofinal.register('contactos', {
    title: 'Contactos',
    icon: 'users',
    permission: 'contacts.view_own',       // texto o lista (basta con uno). Opcional.
    nav: true,                             // false: ruta sin entrada en el menú
    render: render,
    destroy: function () { /* parar temporizadores, sondeos */ },
  });
})();
```

- El id es el primer segmento del hash. Las secciones del menú y su permiso ya están en `app.js` (`ROUTES`); `register` puede cambiar título e ícono.
- `render(container, params, ctx)` recibe el contenedor vacío. Si lanza o rechaza, el panel muestra un error con «Reintentar».
- `ctx`: `{ session, user, can(perm), signal, setTitle(t), setBack(href|null), setActions(nodos|null), navigate(ruta), isActive() }`.
  - `signal` (AbortSignal) se cancela al salir de la vista: pásalo a `api.get(..., { signal })`.
  - Antes de pintar algo tras un `await`, revisa `if (!ctx.isActive()) return;`.
  - `setActions` pone botones en el encabezado. En celulares menores de 480 px los botones con texto se ven solo con su ícono (el texto queda para lectores de pantalla), así que dales `icon`.
- `destroy()` se llama al cambiar de ruta. Limpia `setInterval`, sondeos y escuchas globales.
- Para cambiar de ruta usa enlaces `href="#/campanas/5"` o `cofinal.navigate('campanas/5')`. Para cambiar solo la consulta sin volver a pintar: `history.replaceState(null, '', '#/usuarios?tab=equipos')`.

### Otras funciones

| Función | Uso |
|---|---|
| `cofinal.can('contacts.assign')` | ¿Tiene el permiso? (solo para mostrar u ocultar; el servidor decide) |
| `cofinal.session` / `cofinal.user` | Respuesta de `GET /api/auth/session` / `{ id, fullName, email, role, roleLabel, permissions, mustChangePassword }` |
| `cofinal.setBadge('chats', 3)` | Contador en el menú (0 lo oculta). Si la sección está en «Más», aparece un punto en ese botón. |
| `cofinal.refreshSession()` | Vuelve a pedir la sesión. |
| `cofinal.confirmLogout()` / `cofinal.logout(motivo)` | Salir (con o sin confirmar). |
| `cofinal.passwordForm({ forced, onDone })` | Formulario de cambio de contraseña (lo define `perfil.js`). |

El panel muestra la cinta «Modo simulado: no se envía nada a WhatsApp» cuando `session.whatsappMode === 'simulado'`; el Simulador solo aparece en ese modo. El menú del celular muestra las 4 secciones más importantes que el rol puede ver (Inicio, Chats, Contactos, Campañas o Historial) y «Más» con el resto.

**Inactividad:** el panel avisa 2 minutos antes de `session.idleMinutes` sin uso y cierra la sesión al llegar al límite. Cuenta toques, teclas, rueda y desplazamiento (en todas las pestañas). Si el usuario está activo y no ha habido peticiones en 5 minutos, el panel renueva la sesión solo. Un sondeo en segundo plano **no** cuenta como actividad del usuario.

## 6. `window.api` (api.js)

```js
await api.get('/api/contacts', { query: { q: 'ana', stage: 'lead', limit: 50, cursor }, signal: ctx.signal });
await api.post('/api/contacts', { fullName, phone });
await api.put('/api/admin/settings', { campaign_cooldown_days: 5 });
await api.patch('/api/contacts/' + id, { stage: 'prospecto' });
await api.del('/api/contacts/' + id, { code });                 // DELETE con cuerpo
await api.upload('/api/contacts/import', formData);             // multipart, 120 s
await api.download('/api/contacts/export', { body: { code, ...filtros }, filename: 'contactos.csv' });
```

- Opciones: `query` (omite vacíos; listas se repiten), `signal`, `timeout` (ms, 30 s por defecto), `headers`, `as: 'blob'|'text'`.
- Devuelve el JSON ya leído. Guarda el `csrf` que traiga cualquier respuesta.
- Error → `ApiError { status, code, message, data, retryAfter, handled }`. `message` es el texto del servidor (o uno genérico en español). Sin red: `status 0, code 'NETWORK'`; tiempo agotado: `408 'TIMEOUT'`.
- **401** de sesión (`NO_SESSION`, `SESSION_*`, `DEVICE_REVOKED`) → va a `/login?motivo=CODIGO` y marca `err.handled = true`. **400 `BAD_CODE`** (código de 2 pasos de verificación reforzada mal escrito; en el inicio de sesión llega como 401) y `BAD_CREDENTIALS` **no** cierran sesión: muéstralos.
- **403 `MUST_CHANGE_PASSWORD`** → el panel muestra la pantalla de cambio de contraseña (`handled = true`).
- **429** → `message` trae el texto del servidor («Demasiados intentos… en 15 minutos») y `retryAfter` en segundos. Muéstralo.
- Para mostrar cualquier error: `ui.showError(err)` (no hace nada si `err.handled`).
- `api.holdRequests(ms)`: retiene las peticiones (ver sección 10).

## 7. `window.ui` (ui.js)

### Nodos e íconos

```js
var h = ui.h;
h('a', { class: ['row', active && 'is-active'], href: '#/contactos/' + c.id, onClick: fn,
         dataset: { id: c.id }, aria: { label: 'Abrir ' + c.fullName }, style: { width: pct + '%' } },
  ui.icon('users'), h('span', { text: c.fullName }), 'texto suelto', [otrosNodos], null);
ui.clear(el); ui.append(el, nodos);
ui.icon('chat', { size: 20, label: 'Chats' })   // sin label es decorativo
ui.logoMark()
```

Íconos: `home chat users megaphone history shieldUser sliders scroll flask user userPlus more dots check checkCircle x xCircle alert info copy eye eyeOff logout lock laptop phone refresh chevronRight chevronLeft chevronDown arrowLeft plus search download upload trash edit key shield shieldCheck clock send bell calendar filter external signal ban inbox cone qr sun wifiOff`. Para agregar uno, súmalo a `ICONS` en `ui.js` (trazos de 24×24, línea 1,8).

### Botones y estados

```js
ui.button('Guardar', { variant: 'primary', icon: 'check', type: 'submit', size: 'sm', block: true, href, iconOnly, onClick, disabled })
// variant: primary | secondary (por defecto) | ghost | accent (magenta) | danger | danger-ghost
ui.setBusy(btn, true|false)                     // spinner + disabled
await ui.withBusy(btn, async () => { ... })     // ocupado mientras corre; muestra el error si falla
```

### Avisos y diálogos

```js
ui.toast('Contacto guardado.', 'ok')            // 'info' | 'ok' | 'warn' | 'error'; región aria-live
ui.showError(err)

if (await ui.confirm({ title: '¿Eliminar la campaña?', message: 'No se puede deshacer.', confirmText: 'Eliminar', danger: true })) { ... }

// Verificación reforzada (exportar, eliminar contacto, lanzar campaña, dar rol de super administrador, reiniciar 2 pasos):
var result = await ui.askCode({
  title: 'Lanzar campaña',
  message: 'Escribe tu código para confirmar el envío a 1.240 personas.',
  confirmText: 'Lanzar campaña',
  onSubmit: function (code) { return api.post('/api/campaigns/' + id + '/launch', { code: code }); },
});
if (result) ui.toast('Campaña lanzada.', 'ok');   // null si canceló
// Sin onSubmit devuelve el código (string) o null. Con onSubmit, si el servidor responde
// BAD_CODE o 429 el error se muestra dentro del diálogo y se puede reintentar.

var dlg = ui.modal({
  title: 'Editar contacto', icon: 'edit', tone: null /* danger|warn|ok */, size: 'sm'|'lg',
  content: nodos, dismissible: true, initialFocus: '#campo',
  actions: [
    { label: 'Cancelar', variant: 'secondary', value: null },
    { label: 'Guardar', variant: 'primary', submit: true, onClick: async function (ctx) {
        if (!valido) return false;          // false = no cerrar
        await api.patch(...);
        return true;                        // valor con que se resuelve dlg.closed
    } },
  ],
});
var valor = await dlg.closed;   // null si cerró con Escape, la X o el fondo
dlg.close(valor); dlg.body; dlg.setBusy(true);

ui.actionSheet({ title: 'Ana Gómez', message: 'ana@…', actions: [
  { label: 'Editar', icon: 'edit', onClick: fn },
  { label: 'Eliminar', icon: 'trash', danger: true, hint: 'No se puede deshacer', onClick: fn, hidden: !puede },
] });
```

Los diálogos son `<dialog>` modales: atrapan el foco, cierran con Escape y en celulares salen como hoja inferior. Enter en un campo ejecuta la acción `submit`.

### Formularios

```js
var nombre = ui.field({ label: 'Nombre', name: 'fullName', maxlength: 120, required: true, hint: '…', value });
// type: text | email | password (con botón mostrar) | number | date | time | url | tel | search | select | textarea
// también: placeholder, optional, options (select: ['A','B'] o [{value,label,disabled}]), rows, counter (textarea con contador),
//          min, max, step, inputmode, autocomplete, pattern, readonly, disabled, className, fieldClass, attrs
nombre.input          // el control
nombre.setError('Escribe el nombre.')  /  nombre.setError(null)
nombre.getValue()     // number → Number o null

ui.toggle({ label: 'Recibe leads', hint: '…', checked, onChange })     // .input
ui.checkbox({ label, hint, checked, onChange })                         // .input
ui.segmented({ label: 'Ver', name, options: [{value,label}], value, onChange })   // .getValue()
ui.chipsInput({ label: 'Etiquetas', values, max: 10, maxLength: 24, placeholder, hint, disabled })   // .getValues(), .setValues(), .setError()
ui.passwordToggle(input)
```

### Listas

```js
var tabla = ui.table({
  caption: 'Contactos',
  columns: [
    { key: 'fullName', label: 'Nombre', primary: true, render: function (c) { return h('a', { class: 'row-link', href: '#/contactos/' + c.id, text: c.fullName }); } },
    { key: 'stage', label: 'Etapa', render: function (c) { return ui.statusBadge('stage', c.stage, c.stageLabel); } },
    { key: 'city', label: 'Ciudad', hideOnPhone: true },
    { key: 'unread', label: 'Sin leer', align: 'end', className: 'nowrap' },
    { key: 'acciones', label: 'Acciones', actions: true, render: function (c) { return ui.button('Opciones', { iconOnly: true, icon: 'dots', variant: 'ghost', size: 'sm', onClick: … }); } },
  ],
  empty: ui.empty({ icon: 'users', title: 'No hay contactos', message: '…' }),
  onRowClick: function (c) { cofinal.navigate('contactos/' + c.id); },   // opcional
  compact: false,   // true: en celular las celdas van en 2 columnas (cifras cortas)
});
tabla.setRows(items); tabla.appendRows(items);
```

En celulares (<720 px) cada fila es una tarjeta: la columna `primary` es el título, las demás «etiqueta … valor», la de `actions` va arriba a la derecha. Una `<a class="row-link">` en la columna principal hace clicable toda la tarjeta.

```js
// Paginación por cursor («Cargar más»)
var pg = ui.pager({
  fetchPage: function (cursor) { return api.get('/api/messages', { query: Object.assign({ cursor: cursor, limit: 50 }, filtros), signal: ctx.signal }); },
  onPage: function (items, info) { info.first ? tabla.setRows(items) : tabla.appendRows(items); },
  onError: function (err, info) { … },   // opcional
});
container.append(tabla, pg.el);
pg.reload();   // primera página (también al cambiar filtros)
```

```js
ui.empty({ icon, title, message, action: { label, href|onClick, icon, variant }, tone: 'danger'|'warn', compact })
ui.errorState(err, reintentar)
ui.skeleton({ kind: 'text'|'cards'|'table', lines, count })
```

### Insignias y formatos

```js
ui.badge('Activo', 'ok')               // tonos: neutral info ok warn danger accent muted ink
ui.statusBadge('stage', 'lead', c.stageLabel)
// tipos: stage, message, campaign, recipient, device, alert, role, import, template (ui.labels tiene los textos)

ui.formatDate(iso)        // 17 de dic de 2026
ui.formatTime(iso)        // 3:45 p. m.
ui.formatDateTime(iso)    // 17 de dic de 2026, 3:45 p. m.
ui.relativeTime(iso)      // hace 5 min · ayer, 3:45 p. m. · lun, 9:10 a. m. · fecha
ui.formatLongDate(fecha)  // jueves 17 de diciembre
ui.localDate(fecha)       // 2026-12-17 (para filtros from/to)
ui.formatNumber(1234567)  // 1.234.567
ui.formatPercent(45, 100) // 45 %
```

Todo en America/Bogota (`ui.timeZone`).

### Otros

```js
ui.tabs({ label, items: [{ id, label, count }], active, panelId, onChange })   // .setActive(id), .setCount(id, n), .getActive()
ui.funnel([{ key, label, value, separate }], { rates: true })                  // barras horizontales de una serie
ui.progress({ value, max, label, valueText: fn|false, tone, reserve, size: 'lg', ariaLabel })   // .set(value, max)
ui.stat({ label, value, hint, box })
ui.copyButton(texto | fn, { label, done, iconOnly, size, variant })
ui.secretBox(valor, { copyLabel, copyValue })     // contraseña temporal, clave de 2 pasos
ui.avatar(nombre, { size: 'sm' }); ui.initials(nombre)
ui.pick(obj, 'createdAt', 'created_at')           // primer campo definido
ui.debounce(fn, 300)                              // .cancel()
ui.deviceLabel()                                  // «Chrome en Android», como lo guarda el servidor
ui.getTheme() / ui.setTheme('light'|'dark'|'auto')
```

## 8. Patrones

- **Carga:** pinta `ui.skeleton`, pide con `signal`, revisa `ctx.isActive()`, limpia y pinta. Error → `ui.errorState(err, recargar)` (sin red, 404 «No lo encontramos» u otro error con el mensaje del servidor).
- **Detalle:** `#/contactos/123` → `ctx.setTitle(nombre)`, `ctx.setBack('#/contactos')`. Un 404 del servidor (contacto ajeno) se muestra como «No encontramos este contacto», sin decir si existe.
- **Filtros:** `.toolbar` dentro de una `.card`; «Filtrar» y «Limpiar»; `pager.reload()` al aplicar. Búsqueda con `ui.debounce` de 300 ms.
- **Acciones peligrosas:** `ui.confirm({ danger: true })` con el efecto real en palabras («Se enviará a 1.240 personas»). Las que el servidor pide con `code` van con `ui.askCode({ onSubmit })`.
- **Sondeo (chats):** `setInterval` solo con `document.visibilityState === 'visible'`, cancelado en `destroy()`. Actualiza contadores con `cofinal.setBadge('chats', n)`.
- **Teléfonos:** muestra `phone` si viene; si no, `phoneMasked`. Nunca lo armes en el cliente.
- **Textos del servidor:** siempre por `text`/nodos. Para mensajes multilínea usa `white-space: pre-wrap` en CSS, no `<br>` armados con cadenas.

## 9. Lista de revisión para cada pantalla

- [ ] Sin `innerHTML`, sin `style=""`, sin `<script>` en línea; la consola no muestra violaciones de CSP.
- [ ] Todas las peticiones con `api.*` y `signal: ctx.signal`; errores con `ui.showError` o `ui.errorState`.
- [ ] Probada en 390×844 y 1366×800 (y revisada a 360 px): sin desplazamiento horizontal, nada tapado por la barra inferior.
- [ ] Estados: cargando, vacío (con acción), error con reintento, sin permiso.
- [ ] Cada campo con etiqueta; errores junto al campo; Enter envía; foco visible.
- [ ] Botones de 44 px en táctil; íconos solos con `aria-label` (`iconOnly`).
- [ ] Textos en español de Colombia, tuteo, verbos claros; mismo verbo en botón y aviso.
- [ ] `destroy()` detiene temporizadores y sondeos.
- [ ] Datos de otros asesores: la vista confía en el servidor (404 = «no encontrado»).

## 10. Pendientes conocidos del backend

- Ninguno por ahora. (El de `reply_payload` que pisaba el «Me interesa» ya está corregido en el backend de referencia.)

Si encuentras otro, anótalo aquí con archivo y descripción.
