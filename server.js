// Servidor local del panel. Sin dependencias.
// Uso: API_URL=http://localhost:4000 npm run dev  →  http://localhost:3000
// Reenvía /api al backend (API_URL), como hace Vercel con Railway en producción.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const API_URL = (process.env.API_URL || 'https://cofinal-whatsap-backend-cofinal.up.railway.app').replace(/\/$/, '');
const ROOT = path.join(__dirname, 'frontend');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.woff2': 'font/woff2',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
};
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; "
  + "connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'";

function send(res, status, file) {
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('No encontrado');
      return;
    }
    res.writeHead(status, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    res.end(data);
  });
}

/** Reenvía /api al backend con el cuerpo, las cookies y el origen intactos. */
function proxy(req, res) {
  const target = new URL(req.url, API_URL);
  const lib = target.protocol === 'https:' ? require('https') : http;
  const headers = { ...req.headers, host: target.host };
  const up = lib.request(target, { method: req.method, headers }, (r) => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  up.on('error', () => {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'No hay conexión con el backend.', code: 'BAD_GATEWAY' }));
  });
  req.pipe(up);
}

http.createServer((req, res) => {
  if (req.url === '/api' || req.url.startsWith('/api/')) return proxy(req, res);
  const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (url === '/') { res.writeHead(302, { Location: '/app' }); res.end(); return; }
  if (url === '/login') return send(res, 200, path.join(ROOT, 'pages', 'login.html'));
  if (url === '/app') return send(res, 200, path.join(ROOT, 'pages', 'app.html'));
  if (url === '/solicitud') return send(res, 200, path.join(ROOT, 'pages', 'solicitud.html'));
  if (url === '/manifest.webmanifest') return send(res, 200, path.join(ROOT, 'manifest.webmanifest'));
  if (url === '/sw.js') return send(res, 200, path.join(ROOT, 'sw.js'));
  if (url.startsWith('/assets/')) {
    const file = path.normalize(path.join(ROOT, url));
    if (!file.startsWith(path.join(ROOT, 'assets'))) return send(res, 404, '');
    return send(res, 200, file);
  }
  return send(res, 404, path.join(ROOT, 'pages', '404.html'));
}).listen(PORT, () => {
  console.log(`Panel de Cofinal en http://localhost:${PORT} (API: ${API_URL})`);
});
