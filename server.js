// Servidor estático para ver el panel sin backend. Sin dependencias.
// Uso: npm run dev  →  http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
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

http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (url === '/') { res.writeHead(302, { Location: '/app' }); res.end(); return; }
  if (url === '/login') return send(res, 200, path.join(ROOT, 'pages', 'login.html'));
  if (url === '/app') return send(res, 200, path.join(ROOT, 'pages', 'app.html'));
  if (url === '/manifest.webmanifest') return send(res, 200, path.join(ROOT, 'manifest.webmanifest'));
  if (url === '/sw.js') return send(res, 200, path.join(ROOT, 'sw.js'));
  if (url.startsWith('/assets/')) {
    const file = path.normalize(path.join(ROOT, url));
    if (!file.startsWith(path.join(ROOT, 'assets'))) return send(res, 404, '');
    return send(res, 200, file);
  }
  return send(res, 404, path.join(ROOT, 'pages', '404.html'));
}).listen(PORT, () => {
  console.log(`Panel de Cofinal (demo) en http://localhost:${PORT}`);
});
