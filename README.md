# Cofinal · Panel de WhatsApp

Panel de la plataforma de WhatsApp de Cofinal. Vive en Vercel y habla con el backend de Railway (`juan-moncayo/Cofinal-Whatsap-Backend`): `vercel.json` reenvía `/api/*` a `https://cofinal-whatsap-backend-cofinal.up.railway.app`, así que para el navegador panel y API son un solo sitio (cookies propias, CSRF y CSP sin cambios).

## Cómo correrlo en tu equipo

Necesitas Node 18 o más reciente. No hace falta `npm install`.

```
npm run dev
```

Abre http://localhost:3000. Las llamadas a `/api` van al backend de Railway; para usar uno local: `API_URL=http://localhost:4000 npm run dev`.

## Entrar

El primer usuario es el super administrador que se define en Railway (`ADMIN_EMAIL` y `ADMIN_PASSWORD`). Al entrar la primera vez activa la verificación en dos pasos con Google o Microsoft Authenticator y cambia la contraseña. Los demás usuarios se crean en **Usuarios**.

## Publicarlo en Vercel

Ya está configurado (`vercel.json` y `scripts/build-vercel.js`, sin dependencias). Cada `git push` a la rama principal vuelve a publicar solo. Si cambia el dominio del backend, cámbialo en la primera regla de `rewrites` de `vercel.json`.

## API

El panel llama la API documentada en [`docs/API.md`](docs/API.md): rutas, entradas, formas de respuesta, errores `{ error, code }`, flujo de inicio de sesión, CSRF, permisos y enmascarado de teléfonos.
