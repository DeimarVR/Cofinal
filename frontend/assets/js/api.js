/*
 * Cofinal · api.js
 * Cliente HTTP del panel. Expone window.api y window.ApiError.
 *
 *   const data = await api.get('/api/contacts', { query: { q: 'ana', limit: 50 } });
 *   await api.post('/api/admin/users', { fullName, email, role });
 *   await api.upload('/api/contacts/import', formData);
 *   await api.download('/api/contacts/export', { body: { code }, filename: 'contactos.csv' });
 *
 * Reglas que aplica siempre:
 *  - Solo rutas del mismo origen que empiezan por /api/.
 *  - credentials: 'same-origin' y cabecera X-CSRF-Token en todo lo que no sea GET.
 *  - Guarda el token CSRF de cualquier respuesta JSON que traiga { csrf }.
 *  - 401 de sesión (NO_SESSION, SESSION_*, DEVICE_REVOKED) → va a /login?motivo=CODIGO.
 *    401 BAD_CODE / BAD_CREDENTIALS no cierran nada: son un código o una clave mal escrita.
 *  - 403 MUST_CHANGE_PASSWORD → llama al manejador configurado (el panel muestra
 *    la pantalla de cambio de contraseña).
 *  - 429 → ApiError con el mensaje del servidor y retryAfter (segundos).
 *  - Cualquier error → lanza ApiError { status, code, message, data, retryAfter }.
 *    err.handled === true si ya se redirigió o se mostró algo: no muestres otro aviso.
 * Documentación completa en docs/FRONTEND.md.
 */
(function () {
  'use strict';

  /*
   * Transporte. En esta demostración no hay backend: las peticiones las
   * responde el servidor simulado del navegador (assets/js/mock/router.js),
   * que imita fetch() y devuelve un Response con las mismas formas y errores
   * del servidor real. Para usar el backend real cambia esta línea por
   *   var transport = window.fetch.bind(window);
   * y quita los <script> de assets/js/mock/ en login.html y app.html (README.md).
   */
  var transport = window.cofinalMock && typeof window.cofinalMock.fetch === 'function'
    ? window.cofinalMock.fetch
    : window.fetch.bind(window);

  var SESSION_CODES = ['NO_SESSION', 'SESSION_EXPIRED', 'SESSION_IDLE', 'SESSION_REVOKED', 'DEVICE_REVOKED'];
  var NOT_SESSION_401 = ['BAD_CODE', 'BAD_CREDENTIALS'];

  var DEFAULT_MESSAGES = {
    0: 'No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.',
    400: 'Revisa los datos e intenta de nuevo.',
    401: 'Inicia sesión para continuar.',
    403: 'No tienes permiso para esta acción.',
    404: 'No encontramos lo que buscas.',
    408: 'El servidor tardó demasiado en responder. Intenta de nuevo.',
    409: 'Esta acción ya no aplica. Recarga la página.',
    413: 'El archivo es demasiado grande.',
    429: 'Demasiados intentos. Espera un momento e intenta de nuevo.',
    500: 'Algo falló en el servidor. Intenta de nuevo en un momento.',
  };

  function ApiError(status, code, message, data) {
    var err = new Error(message || DEFAULT_MESSAGES[status] || DEFAULT_MESSAGES[500]);
    Object.setPrototypeOf(err, ApiError.prototype);
    err.name = 'ApiError';
    err.status = status;
    err.code = code || null;
    err.data = data || null;
    err.retryAfter = null;
    err.handled = false;
    return err;
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;

  var state = {
    csrf: null,
    redirectOnAuthError: true,
    onUnauthorized: null,
    onMustChangePassword: null,
    lastRequestAt: 0,
    redirecting: false,
    holdUntil: 0,
  };

  function buildUrl(path, query) {
    if (typeof path !== 'string' || path.charAt(0) !== '/' || path.charAt(1) === '/') {
      throw new Error('api: la ruta debe empezar por "/" y ser del mismo sitio');
    }
    var url = new URL(path, window.location.origin);
    if (url.origin !== window.location.origin) throw new Error('api: origen no permitido');
    if (query) {
      Object.keys(query).forEach(function (key) {
        var value = query[key];
        if (value === undefined || value === null || value === '') return;
        if (Array.isArray(value)) {
          value.forEach(function (v) { url.searchParams.append(key, String(v)); });
        } else {
          url.searchParams.set(key, String(value));
        }
      });
    }
    return url.pathname + url.search;
  }

  function goToLogin(code) {
    if (state.redirecting) return;
    state.redirecting = true;
    var motivo = SESSION_CODES.indexOf(code) >= 0 ? code : 'NO_SESSION';
    window.location.replace('/login?motivo=' + encodeURIComponent(motivo));
  }

  async function parseBody(response, as) {
    if (as === 'blob') return response.blob();
    var type = response.headers.get('content-type') || '';
    if (type.indexOf('application/json') >= 0) {
      try {
        return await response.json();
      } catch (_) {
        return null;
      }
    }
    if (as === 'text' || type.indexOf('text/') === 0) return response.text();
    return null;
  }

  /**
   * request(method, path, options)
   * options: { body, query, form (FormData), as: 'json'|'blob'|'text', timeout (ms), signal, headers }
   */
  async function request(method, path, options) {
    var opts = options || {};
    // Pausa pedida con api.holdRequests(): las peticiones esperan en silencio.
    var hold = state.holdUntil - Date.now();
    if (hold > 0) await new Promise(function (r) { setTimeout(r, hold); });
    var url = buildUrl(path, opts.query);
    var headers = { Accept: 'application/json' };
    var body;
    if (opts.form) {
      body = opts.form;
    } else if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
    if (method !== 'GET' && method !== 'HEAD' && state.csrf) headers['X-CSRF-Token'] = state.csrf;
    if (opts.headers) {
      Object.keys(opts.headers).forEach(function (k) { headers[k] = opts.headers[k]; });
    }

    var controller = new AbortController();
    var timeoutMs = opts.timeout || (opts.form ? 120000 : 30000);
    var timedOut = false;
    var timer = setTimeout(function () { timedOut = true; controller.abort(); }, timeoutMs);
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener('abort', function () { controller.abort(); }, { once: true });
    }

    var response;
    try {
      response = await transport(url, {
        method: method,
        headers: headers,
        body: body,
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      if (opts.signal && opts.signal.aborted) {
        var aborted = ApiError(0, 'ABORTED', 'Petición cancelada.');
        aborted.handled = true;
        throw aborted;
      }
      throw ApiError(timedOut ? 408 : 0, timedOut ? 'TIMEOUT' : 'NETWORK');
    }
    clearTimeout(timer);
    state.lastRequestAt = Date.now();

    if (response.ok) {
      var data = await parseBody(response, response.ok ? opts.as : 'json');
      if (data && typeof data === 'object' && !(data instanceof Blob) && typeof data.csrf === 'string') {
        state.csrf = data.csrf;
      }
      return data;
    }

    var errData = await parseBody(response, 'json');
    var code = errData && typeof errData.code === 'string' ? errData.code : null;
    var message = errData && typeof errData.error === 'string' && errData.error ? errData.error : null;
    var err = ApiError(response.status, code, message, errData);
    var retry = response.headers.get('Retry-After');
    if (retry && /^\d+$/.test(retry)) err.retryAfter = Number(retry);

    if (response.status === 401 && NOT_SESSION_401.indexOf(code) < 0) {
      if (typeof state.onUnauthorized === 'function') {
        state.onUnauthorized(err);
        err.handled = true;
      } else if (state.redirectOnAuthError) {
        err.handled = true;
        goToLogin(code);
      }
    } else if (response.status === 403 && code === 'MUST_CHANGE_PASSWORD') {
      if (typeof state.onMustChangePassword === 'function') {
        state.onMustChangePassword(err);
        err.handled = true;
      }
    }
    throw err;
  }

  /** Descarga un archivo (CSV, imagen…) y lo guarda con el nombre dado. */
  async function download(path, options) {
    var opts = options || {};
    var method = opts.method || (opts.body !== undefined ? 'POST' : 'GET');
    var blob = await request(method, path, { body: opts.body, query: opts.query, as: 'blob', timeout: opts.timeout || 120000 });
    var href = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = href;
    a.download = opts.filename || 'descarga';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(href); }, 4000);
    return blob;
  }

  window.ApiError = ApiError;
  window.api = {
    get: function (path, options) { return request('GET', path, options); },
    post: function (path, body, options) { return request('POST', path, Object.assign({}, options, { body: body === undefined ? {} : body })); },
    put: function (path, body, options) { return request('PUT', path, Object.assign({}, options, { body: body === undefined ? {} : body })); },
    patch: function (path, body, options) { return request('PATCH', path, Object.assign({}, options, { body: body === undefined ? {} : body })); },
    del: function (path, body, options) { return request('DELETE', path, Object.assign({}, options, { body: body })); },
    upload: function (path, formData, options) {
      if (!(formData instanceof FormData)) throw new Error('api.upload espera un FormData');
      var opts = options || {};
      return request(opts.method || 'POST', path, Object.assign({}, opts, { form: formData }));
    },
    download: download,
    request: request,
    /** Cambia el comportamiento ante errores de sesión. */
    configure: function (cfg) {
      if (!cfg) return;
      if ('redirectOnAuthError' in cfg) state.redirectOnAuthError = Boolean(cfg.redirectOnAuthError);
      if ('onUnauthorized' in cfg) state.onUnauthorized = cfg.onUnauthorized;
      if ('onMustChangePassword' in cfg) state.onMustChangePassword = cfg.onMustChangePassword;
    },
    /**
     * Retiene todas las peticiones durante ms milisegundos. Se usa tras cambiar la
     * contraseña: el servidor guarda el usuario en memoria 15 s y, si llega una
     * petición antes, ve la versión vieja de la sesión y la cierra. Se puede quitar
     * cuando auth.service.changePassword llame a invalidateUser (ver FRONTEND.md).
     */
    holdRequests: function (ms) { state.holdUntil = Math.max(state.holdUntil, Date.now() + (Number(ms) || 0)); },
    setCsrf: function (token) { state.csrf = typeof token === 'string' ? token : null; },
    getCsrf: function () { return state.csrf; },
    /** Momento (ms) de la última respuesta del servidor; lo usa el temporizador de inactividad. */
    lastRequestAt: function () { return state.lastRequestAt; },
    isSessionError: function (err) {
      return Boolean(err && err.status === 401 && NOT_SESSION_401.indexOf(err.code) < 0);
    },
    ApiError: ApiError,
  };
})();
