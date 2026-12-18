// Prepara la carpeta dist/ que publica Vercel: copia frontend/ tal cual y deja
// la página 404 en la raíz, que es donde Vercel la busca. Sin dependencias.
// Las rutas /login y /app y las cabeceras de seguridad están en vercel.json.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'frontend');
const out = path.join(root, 'dist');

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true });
fs.copyFileSync(path.join(out, 'pages', '404.html'), path.join(out, '404.html'));
console.log('Listo: dist/ con ' + fs.readdirSync(out).length + ' elementos en la raíz.');
