/*
 * Cofinal · sw.js
 * Service worker mínimo para poder instalar el panel y abrirlo sin conexión.
 * Solo guarda recursos estáticos (/assets/*) y las páginas /app y /login.
 * NUNCA guarda nada de /api: los datos de clientes no quedan en el equipo.
 * Estrategia: primero la red (siempre lo más nuevo) y, si no hay conexión,
 * la copia guardada.
 */
'use strict';

var VERSION = 'cofinal-v5';
var SHELL = [
  '/app',
  '/login',
  '/manifest.webmanifest',
  '/assets/css/base.css',
  '/assets/css/components.css',
  '/assets/css/app.css',
  '/assets/css/login.css',
  '/assets/js/mock/lib.js',
  '/assets/js/mock/data.js',
  '/assets/js/mock/router.js',
  '/assets/js/api.js',
  '/assets/js/ui.js',
  '/assets/js/app.js',
  '/assets/js/login.js',
  '/assets/js/views/inicio.js',
  '/assets/js/views/usuarios.js',
  '/assets/js/views/configuracion.js',
  '/assets/js/views/registro.js',
  '/assets/js/views/perfil.js',
  '/assets/js/views/contactos.js',
  '/assets/js/views/chats.js',
  '/assets/js/views/campanas.js',
  '/assets/js/views/historial.js',
  '/assets/js/views/simulador.js',
  '/assets/css/contactos.css',
  '/assets/css/chats.css',
  '/assets/css/campanas.css',
  '/assets/css/historial.css',
  '/assets/css/simulador.css',
  '/assets/fonts/overpass-latin-400-normal.woff2',
  '/assets/fonts/overpass-latin-600-normal.woff2',
  '/assets/fonts/overpass-latin-800-normal.woff2',
  '/assets/img/logo-cofinal.png',
  '/assets/img/icono-cofinal.png',
  '/assets/img/favicon.png',
  '/assets/img/icon-192.png',
  '/assets/img/demo/flyer-navidad-2026.png',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(VERSION).then(function (cache) {
      // Uno por uno: si falta un archivo, los demás igual quedan guardados.
      return Promise.all(SHELL.map(function (url) {
        return cache.add(new Request(url, { credentials: 'same-origin', cache: 'no-store' })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function cacheable(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.indexOf('/api/') === 0 || url.pathname === '/api') return false;
  if (url.pathname.indexOf('/assets/') === 0) return true;
  return url.pathname === '/app' || url.pathname === '/login' || url.pathname === '/manifest.webmanifest';
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (!cacheable(url)) return; // /api y todo lo demás va directo a la red, sin copia.

  // La clave no lleva la consulta (?motivo=…) para no guardar variantes.
  var key = url.origin + url.pathname;
  event.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'basic') {
        var copy = res.clone();
        caches.open(VERSION).then(function (cache) { cache.put(key, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(key).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') {
          return new Response(
            '<!doctype html><html lang="es"><meta charset="utf-8"><title>Sin conexión</title>' +
            '<body><p>No hay conexión. Revisa tu internet y vuelve a intentarlo.</p></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
        return Response.error();
      });
    })
  );
});
