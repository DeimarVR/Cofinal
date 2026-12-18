# Cofinal · Panel de WhatsApp (demostración)

Panel de la plataforma de WhatsApp de Cofinal funcionando **sin backend**, con datos de ejemplo. Todo corre en el navegador: un servidor simulado responde las mismas rutas que el servidor real y guarda los cambios en el navegador. Nada sale a WhatsApp.

## Cómo correrlo

Necesitas Node 18 o más reciente. No hace falta `npm install`.

```
npm run dev
```

Abre http://localhost:3000.

## Cuentas de demostración

| Correo | Quién es |
|---|---|
| `gerencia@cofinal.co` | Gerencia (super administrador): ve todo |
| `asesora@cofinal.co` | Andrea Muñoz, asesora: solo sus clientes y chats |
| `equipo-nuevo@cofinal.co` | Diana Benavides entrando desde un equipo nuevo: muestra la pantalla «Gerencia debe aprobar este equipo», que se aprueba sola a los 15 segundos |

En la pantalla de entrada basta con tocar una de las cuentas de prueba: se llenan el correo y la contraseña, y en el paso del código hay un botón «Usar 123456». Si prefieres escribir, sirve cualquier contraseña de 10 caracteres o más y cualquier código de 6 dígitos (también para exportar, lanzar campañas o eliminar datos).

## Publicarlo en Vercel

Ya está configurado (`vercel.json` y `scripts/build-vercel.js`, sin dependencias):

1. En Vercel: **Add New… › Project** e importa este repositorio de GitHub.
2. Deja todo como viene (Framework Preset: **Other**; Vercel toma el comando de build y la carpeta `dist` de `vercel.json`) y toca **Deploy**.

`/` lleva a `/app`, `/login` y `/app` sirven las páginas del panel, y se aplican las mismas cabeceras de seguridad (CSP) que en `server.js`. Cada `git push` a la rama principal vuelve a publicar solo. Los datos de la demostración viven en el navegador de cada persona que la abra.

## Qué probar

- **Simulador** (gerencia): escríbele «Hola» al bot como si fueras un cliente, elige ciudad y tipo de crédito, escribe tu nombre y mira cómo te asigna un asesor. «Avanzar campañas» hace salir el siguiente lote de la campaña de Navidad (solo dentro del horario de la Ley 2300).
- **Campañas**: la de Navidad va en ~60 %; abre su detalle, páusala y reanúdala. Crea una nueva con «Nueva campaña» (sube un flyer, mira a cuántas personas llega) y lánzala.
- **Chats en el celular**: entra como `asesora@cofinal.co` desde el teléfono (o con la vista de celular del navegador) y responde un chat sin leer.
- **Contactos**: busca, filtra, cambia la etapa de un cliente, importa un CSV (se lee de verdad) y exporta.
- **Inicio**, **Historial**, **Usuarios › Equipos**, **Configuración** y **Registro** (ahí queda todo lo que hagas).

Los datos viven en este navegador (localStorage) y las fechas se corren solas para que siempre se vean de hoy. Para empezar de cero: **Perfil › Restablecer datos de ejemplo**.

## Para quien haga el backend

El panel llama la API documentada en [`docs/API.md`](docs/API.md): rutas, entradas, formas de respuesta, errores `{ error, code }`, flujo de inicio de sesión, CSRF, permisos y enmascarado de teléfonos. El servidor simulado (`frontend/assets/js/mock/`) es una referencia que se puede ejecutar: responde exactamente eso.

Para conectar el panel al servidor real:

1. En `frontend/assets/js/api.js` cambia la línea del transporte por
   `var transport = window.fetch.bind(window);`
2. En `frontend/pages/login.html` y `frontend/pages/app.html` borra las tres etiquetas `<script src="/assets/js/mock/…">` (las que están antes de `api.js`).
3. En `frontend/sw.js` quita de `SHELL` las tres rutas `/assets/js/mock/…` y `/assets/img/demo/flyer-navidad-2026.png`, y sube `VERSION`.
4. Borra `frontend/assets/js/mock/` y `frontend/assets/img/demo/`.

El aviso de cuentas demo del inicio de sesión y el botón «Restablecer datos de ejemplo» de Perfil desaparecen solos sin el simulador. El servidor real debe servir `/login`, `/app`, `/assets/*`, `/sw.js` y `/manifest.webmanifest` con la misma CSP de `server.js` (`script-src 'self'; style-src 'self'`; imágenes `data:` y `blob:`), y la API bajo `/api` en el mismo origen.
