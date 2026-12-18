/*
 * Cofinal · mock/router.js
 * Servidor simulado que corre en el navegador para la demostración sin
 * backend. Responde las mismas rutas, con las mismas formas y los mismos
 * errores { error, code } que backend/src (ver docs/API.md).
 *
 *   window.cofinalMock.fetch(url, init) → Promise<Response>   (lo usa api.js)
 *   window.cofinalMock.reset()                                 (Perfil › Restablecer datos de ejemplo)
 *
 * La base vive en localStorage bajo una sola llave; si el navegador no deja
 * guardar, sigue en memoria mientras la página esté abierta.
 */
(function () {
  'use strict';

  var L = window.cofinalMockLib;
  var D = window.cofinalMockData;
  var KEY = 'cofinal.demo.db.v1';
  var VERSION = 1;
  var TZ = L.TZ;
  var SEC = 1000;
  var MIN = 60 * SEC;
  var H = 60 * MIN;
  var DAY = 24 * H;
  var IDLE_MS = 45 * MIN;
  var MAX_AGE_MS = 10 * H;
  var PENDING_MAX_MS = 30 * MIN;
  var DEVICE_AUTO_APPROVE_MS = 15 * SEC;
  var OFFICE_IP = '181.49.214.37';
  var ALIAS_NEW_DEVICE = 'equipo-nuevo@cofinal.co';
  var ALIAS_USER_EMAIL = 'diana.benavides@cofinal.co';
  var DEMO_ACCOUNTS = ['gerencia@cofinal.co', 'asesora@cofinal.co'];
  var LABELS = L.LABELS;

  var db = null;
  var canStore = true;
  var warnedStore = false;

  /* =======================================================================
   * Base de datos
   * ===================================================================== */
  function nowMs() { return Date.now(); }
  function iso(ms) { return new Date(ms === undefined ? Date.now() : ms).toISOString(); }
  function ms(v) { return v ? Date.parse(v) : 0; }
  var ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

  function load() {
    if (db) return db;
    var raw = null;
    try { raw = window.localStorage.getItem(KEY); } catch (_) { canStore = false; }
    if (raw) {
      try { db = JSON.parse(raw); } catch (_) { db = null; }
    }
    if (!db || db.version !== VERSION) {
      db = D.build(nowMs());
      persist();
    }
    rebase();
    return db;
  }

  function persist() {
    if (!canStore || !db) return;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(db));
    } catch (_) {
      if (!warnedStore) {
        warnedStore = true;
        console.warn('[demo] El navegador no dejó guardar los datos de ejemplo; los cambios duran mientras la página esté abierta.');
      }
    }
  }

  /** Corre todas las fechas en días completos para que los datos se vean de hoy. */
  function rebase() {
    var anchor = ms(db.anchor);
    var days = Math.floor((nowMs() - anchor) / DAY);
    if (!anchor || days < 1) return;
    var shift = days * DAY;
    (function walk(node, top) {
      if (Array.isArray(node)) { node.forEach(function (n) { walk(n, false); }); return; }
      if (!node || typeof node !== 'object') return;
      Object.keys(node).forEach(function (k) {
        if (top && (k === 'session' || k === 'throttle' || k === 'anchor' || k === 'deviceKeys')) return;
        var v = node[k];
        if (typeof v === 'string' && /(At|_at)$/.test(k) && ISO_RE.test(v)) node[k] = iso(Date.parse(v) + shift);
        else if (v && typeof v === 'object') walk(v, false);
      });
    })(db, true);
    db.anchor = iso(anchor + shift);
    persist();
  }

  function reset() {
    try { window.localStorage.removeItem(KEY); } catch (_) { /* nada */ }
    db = null;
  }

  function nextId(table) {
    db.seq[table] = (db.seq[table] || 0) + 1;
    return db.seq[table];
  }

  function byId(list, id) {
    var n = Number(id);
    for (var i = 0; i < list.length; i++) if (list[i].id === n) return list[i];
    return null;
  }
  function userById(id) { return id ? byId(db.users, id) : null; }
  function contactById(id) { return byId(db.contacts, id); }
  function campaignById(id) { return byId(db.campaigns, id); }
  function templateById(id) { return byId(db.templates, id); }
  function deviceById(id) { return byId(db.devices, id); }
  function userName(id) { var u = userById(id); return u ? u.fullName : null; }

  /* =======================================================================
   * Errores (middleware/errors.js)
   * ===================================================================== */
  function HttpError(status, message, code, extra) {
    this.status = status;
    this.message = message;
    this.code = code;
    this.extra = extra || null;
    this.retryAfter = null;
  }
  function bad(message, code) { return new HttpError(400, message, code || 'BAD_REQUEST'); }
  function notFoundError(message) { return new HttpError(404, message || 'No encontrado', 'NOT_FOUND'); }
  function reply(status, body, headers) { return { __reply: true, status: status, body: body, headers: headers || {} }; }

  function lockedError(retryAfter) {
    var minutes = Math.max(1, Math.ceil(retryAfter / 60));
    var err = new HttpError(429, 'Demasiados intentos. Intenta de nuevo en ' + minutes + ' minuto' + (minutes === 1 ? '' : 's') + '.', 'TOO_MANY_ATTEMPTS');
    err.retryAfter = retryAfter;
    return err;
  }

  /* =======================================================================
   * Auditoría y alertas
   * ===================================================================== */
  var FORBIDDEN_META_KEYS = ['password', 'phone', 'document', 'cedula', 'totp', 'code', 'token', 'secret', 'body'];
  function cleanMeta(meta) {
    var out = {};
    Object.keys(meta || {}).forEach(function (k) {
      if (FORBIDDEN_META_KEYS.some(function (b) { return k.toLowerCase().indexOf(b) >= 0; })) return;
      out[k] = meta[k];
    });
    return out;
  }
  function record(action, o) {
    var opts = o || {};
    var s = db.session;
    db.audit.push({
      id: nextId('audit'),
      userId: opts.userId !== undefined ? opts.userId : (s && s.userId) || null,
      action: action,
      entity: opts.entity || null,
      entityId: opts.entityId === null || opts.entityId === undefined ? null : String(opts.entityId),
      ip: opts.userId === null ? null : OFFICE_IP,
      deviceId: opts.userId === null ? null : (s && s.deviceId) || null,
      meta: cleanMeta(opts.meta),
      createdAt: iso(),
    });
  }

  function raiseAlert(a) {
    var fp = String(a.fingerprint || a.code).slice(0, 160);
    var open = db.alerts.find(function (x) { return x.fingerprint === fp && !x.resolvedAt; });
    if (open) {
      open.count += 1;
      open.lastAt = iso();
      open.message = a.message || null;
      if (a.level === 'critico') open.level = 'critico';
      return open;
    }
    var row = {
      id: nextId('alerts'), level: a.level || 'aviso', code: a.code, title: String(a.title).slice(0, 200),
      message: a.message ? String(a.message).slice(0, 1000) : null, fingerprint: fp, count: 1,
      firstAt: iso(), lastAt: iso(), resolvedAt: null, resolvedBy: null,
    };
    db.alerts.push(row);
    return row;
  }

  /* =======================================================================
   * Sesión (middleware/session.js y auth.service.js)
   * ===================================================================== */
  var PASSWORD_CHANGE_ALLOWED = ['/api/auth/session', '/api/auth/logout', '/api/auth/password'];

  function destroySession() { db.session = null; }

  function requireAuth(req) {
    var s = db.session;
    if (!s || !s.userId || s.stage !== 'full') throw new HttpError(401, 'Inicia sesión para continuar.', 'NO_SESSION');
    var t = nowMs();
    if (!s.created || t - s.created > MAX_AGE_MS) { destroySession(); throw new HttpError(401, 'Tu sesión terminó. Vuelve a iniciar sesión.', 'SESSION_EXPIRED'); }
    if (!s.last || t - s.last > IDLE_MS) { destroySession(); throw new HttpError(401, 'Tu sesión se cerró por inactividad.', 'SESSION_IDLE'); }
    var u = userById(s.userId);
    if (!u || !u.isActive || u.deletedAt || u.sessionVersion !== s.sessionVersion) {
      destroySession();
      throw new HttpError(401, 'Tu sesión ya no es válida. Vuelve a iniciar sesión.', 'SESSION_REVOKED');
    }
    var d = s.deviceId ? deviceById(s.deviceId) : null;
    if (!d || d.status !== 'aprobado' || d.userId !== u.id) {
      destroySession();
      throw new HttpError(401, 'Este equipo ya no está autorizado.', 'DEVICE_REVOKED');
    }
    if (u.mustChangePassword && PASSWORD_CHANGE_ALLOWED.indexOf(req.path) < 0) {
      throw new HttpError(403, 'Debes cambiar tu contraseña antes de continuar.', 'MUST_CHANGE_PASSWORD');
    }
    if (t - s.last > MIN) s.last = t;
    req.user = {
      id: u.id, email: u.email, fullName: u.fullName, role: u.role,
      mustChangePassword: u.mustChangePassword, permissions: L.permissionsFor(u.role),
    };
    return req.user;
  }

  function need(req) {
    var perms = Array.prototype.slice.call(arguments, 1);
    if (!perms.some(function (p) { return L.can(req.user.role, p); })) {
      throw new HttpError(403, 'No tienes permiso para esta acción.', 'FORBIDDEN');
    }
  }

  /** Código de 2 pasos (verificación reforzada). En la demostración vale cualquier código de 6 dígitos. */
  function verifyStepUp(req, code) {
    var clean = String(code || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(clean)) {
      record('auth.stepup_failed', { entity: 'user', entityId: req.user.id });
      throw new HttpError(400, 'El código de verificación no es correcto o ya se usó. Espera el siguiente.', 'BAD_CODE');
    }
  }

  /* =======================================================================
   * Utilidades de entrada
   * ===================================================================== */
  function q1(v) { return Array.isArray(v) ? v[0] : v; }
  function plainBody(body) { return body && typeof body === 'object' && !Array.isArray(body) ? body : {}; }
  function formValue(form, key) {
    if (!form) return undefined;
    var v = form.get(key);
    return v === null ? undefined : v;
  }
  function formObject(form) {
    var out = {};
    if (!form) return out;
    form.forEach(function (v, k) { if (typeof v === 'string') out[k] = v; });
    return out;
  }
  function parseLimit(v, def, max) {
    if (v === undefined || v === '') return def;
    var n = Number(v);
    if (!Number.isFinite(n)) return def;
    return Math.min(Math.max(Math.floor(n), 1), max || 100);
  }
  function tsCursor(at, id) { return new Date(at).toISOString() + '_' + id; }
  var CURSOR_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z)_(\d{1,18})$/;
  function parseTsCursor(cursor) {
    if (cursor === undefined || cursor === null || cursor === '') return null;
    var m = CURSOR_RE.exec(String(cursor));
    if (!m || Number.isNaN(Date.parse(m[1]))) throw new HttpError(400, 'El cursor de la página no es válido.', 'BAD_CURSOR');
    return { at: Date.parse(m[1]), id: Number(m[2]) };
  }
  function isRealDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var p = value.split('-').map(Number);
    var dt = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return dt.getUTCFullYear() === p[0] && dt.getUTCMonth() === p[1] - 1 && dt.getUTCDate() === p[2];
  }
  function tz() { return db.settings.report_timezone || TZ; }

  /* =======================================================================
   * Contactos (contacts.service.js)
   * ===================================================================== */
  var CENTRALES_STATUSES = ['sin_consultar', 'al_dia', 'reportado', 'no_autorizo'];
  var CONSENT_KIND = { datos: 'Tratamiento de datos', whatsapp: 'Mensajes por WhatsApp', centrales: 'Consulta en centrales' };
  var CONSENT_CHANNEL = { importacion: 'Importación', whatsapp: 'WhatsApp', web: 'Página web', asesor: 'Asesor' };
  var ASSIGN_REASON = { turno: 'Turno', reasignacion: 'Reasignación', liberado: 'Liberado' };
  var LIMITS = { name: 120, city: 60, tag: 40, tags: 10, creditType: 60, source: 200, search: 100 };
  var STAGES = ['base', 'lead', 'prospecto', 'aprobado', 'descartado'];

  function viewsAll(u) { return L.can(u.role, 'contacts.view_all'); }
  function viewsPhone(u) { return L.can(u.role, 'contacts.view_phone'); }
  function suppressHash(phone) { return String(L.hash('cofinal:' + phone)); }

  function assignedRef(c) { return c.assignedTo ? { id: c.assignedTo, fullName: userName(c.assignedTo) } : null; }

  function toSummary(c, u) {
    var out = {
      id: c.id, fullName: c.fullName, city: c.city, stage: c.stage, stageLabel: LABELS.STAGE[c.stage] || c.stage,
      creditType: c.creditType, tags: c.tags || [], origin: c.origin, originLabel: LABELS.ORIGIN[c.origin] || c.origin,
      assignedTo: assignedRef(c), waOptIn: c.waOptIn, optedOut: c.optedOut, centralesStatus: c.centralesStatus,
      centralesLabel: LABELS.CENTRALES[c.centralesStatus] || c.centralesStatus,
      lastInboundAt: c.lastInboundAt, lastOutboundAt: c.lastOutboundAt, createdAt: c.createdAt,
      phoneMasked: L.maskPhone(c.phone),
    };
    if (viewsPhone(u)) out.phone = L.formatPhone(c.phone);
    return out;
  }

  /** contactoResumen del tablero (sin teléfono completo ni centralesLabel). */
  function dashSummary(c) {
    return {
      id: c.id, fullName: c.fullName, city: c.city, stage: c.stage, stageLabel: LABELS.STAGE[c.stage] || c.stage,
      creditType: c.creditType, tags: c.tags || [], origin: c.origin, originLabel: LABELS.ORIGIN[c.origin] || c.origin,
      assignedTo: assignedRef(c), waOptIn: c.waOptIn, optedOut: c.optedOut, centralesStatus: c.centralesStatus,
      lastInboundAt: c.lastInboundAt, lastOutboundAt: c.lastOutboundAt, createdAt: c.createdAt,
      phoneMasked: L.maskPhone(c.phone),
    };
  }

  function optionalString(src, key, max, label) {
    var value = q1(src[key]);
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value !== 'string') throw bad('El filtro ' + label + ' no es válido.', 'BAD_FILTER');
    if (value.length > max) throw bad('El filtro ' + label + ' es demasiado largo.', 'BAD_FILTER');
    return value;
  }

  /** Filtros de la lista y de la exportación (contacts.service.parseFilters). */
  function parseContactFilters(src, paging) {
    var f = {};
    var q = optionalString(src, 'q', LIMITS.search, 'de búsqueda');
    if (q !== undefined) { var clean = L.cleanText(q, LIMITS.search); if (clean) f.q = clean; }
    var stage = optionalString(src, 'stage', 20, 'de etapa');
    if (stage !== undefined) {
      if (STAGES.indexOf(stage) < 0) throw bad('Etapa no válida.', 'BAD_FILTER');
      f.stage = stage;
    }
    var city = optionalString(src, 'city', LIMITS.city, 'de ciudad');
    if (city !== undefined) f.city = L.cleanText(city, LIMITS.city);
    var tag = optionalString(src, 'tag', LIMITS.tag, 'de etiqueta');
    if (tag !== undefined) f.tag = L.cleanText(tag, LIMITS.tag);
    var assigned = q1(src.assignedTo);
    if (typeof assigned === 'number') assigned = String(assigned);
    assigned = optionalString({ assignedTo: assigned }, 'assignedTo', 20, 'de asesor');
    if (assigned !== undefined) {
      if (assigned === 'none') f.assignedTo = 'none';
      else if (/^[1-9]\d{0,17}$/.test(assigned)) f.assignedTo = Number(assigned);
      else throw bad('El filtro de asesor no es válido.', 'BAD_FILTER');
    }
    var optIn = q1(src.optIn);
    if (typeof optIn === 'boolean') optIn = String(optIn);
    optIn = optionalString({ optIn: optIn }, 'optIn', 5, 'de autorización');
    if (optIn !== undefined) {
      if (optIn !== 'true' && optIn !== 'false') throw bad('El filtro de autorización no es válido.', 'BAD_FILTER');
      f.optIn = optIn === 'true';
    }
    if (paging) {
      var cursor = optionalString(src, 'cursor', 20, 'de página');
      if (cursor !== undefined) {
        if (!/^[1-9]\d{0,17}$/.test(cursor)) throw bad('La página pedida no es válida.', 'BAD_CURSOR');
        f.cursor = Number(cursor);
      }
      var limit = optionalString(src, 'limit', 4, 'de cantidad');
      f.limit = 50;
      if (limit !== undefined) {
        if (!/^\d{1,4}$/.test(limit)) throw bad('La cantidad pedida no es válida.', 'BAD_FILTER');
        f.limit = Math.min(Math.max(Number(limit), 1), 100);
      }
    }
    return f;
  }

  function describeFilters(f) {
    var out = {};
    if (f.q) out.search = true;
    ['stage', 'city', 'tag', 'assignedTo', 'optIn'].forEach(function (k) { if (f[k] !== undefined) out[k] = f[k]; });
    return out;
  }

  function contactMatches(c, f, u) {
    if (c.anonymizedAt) return false;
    if (!viewsAll(u) && c.assignedTo !== u.id) return false;
    if (f.q) {
      var digits = f.q.replace(/\D/g, '');
      var phoneLike = /^[\d\s+().-]+$/.test(f.q) && digits.length >= 3;
      var pattern = phoneLike ? digits : L.fold(f.q);
      var hay = L.fold((c.fullName || '') + ' ' + (c.city || '') + ' ' + c.phone);
      if (hay.indexOf(pattern) < 0) return false;
      if (!viewsPhone(u) && L.fold((c.fullName || '') + ' ' + (c.city || '')).indexOf(pattern) < 0) return false;
    }
    if (f.stage && c.stage !== f.stage) return false;
    if (f.city && String(c.city || '').toLowerCase() !== f.city.toLowerCase()) return false;
    if (f.tag && (c.tags || []).indexOf(f.tag) < 0) return false;
    if (f.assignedTo === 'none' && c.assignedTo) return false;
    if (f.assignedTo && f.assignedTo !== 'none' && c.assignedTo !== f.assignedTo) return false;
    if (f.optIn !== undefined && c.waOptIn !== f.optIn) return false;
    if (f.cursor && !(c.id < f.cursor)) return false;
    return true;
  }

  function queryContacts(u, f) {
    return db.contacts.filter(function (c) { return contactMatches(c, f, u); }).sort(function (a, b) { return b.id - a.id; });
  }

  function findVisible(u, rawId) {
    if (!/^[1-9]\d{0,17}$/.test(String(rawId || ''))) throw notFoundError('Contacto no encontrado.');
    var c = contactById(rawId);
    if (!c || c.anonymizedAt || (!viewsAll(u) && c.assignedTo !== u.id)) throw notFoundError('Contacto no encontrado.');
    return c;
  }

  function changeStage(c, toStage, userId, reason) {
    if (STAGES.indexOf(toStage) < 0) throw bad('Etapa no válida.', 'BAD_STAGE');
    var from = c.stage;
    if (from === toStage) return { changed: false, from: from, to: toStage };
    c.stage = toStage;
    c.updatedAt = iso();
    db.stageEvents.push({ id: nextId('stageEvents'), contactId: c.id, from: from, to: toStage, userId: userId || null, reason: reason || null, createdAt: iso() });
    return { changed: true, from: from, to: toStage };
  }

  /** assignment.service.assignNext: siguiente asesor del turno. */
  function eligibleAdvisors() {
    return db.users.filter(function (u) { return u.role === 'asesor' && u.isActive && !u.deletedAt && u.receivesLeads; })
      .sort(function (a, b) { return a.rrOrder - b.rrOrder || a.id - b.id; });
  }
  function assignNext(c, byUser) {
    var current = userById(c.assignedTo);
    if (c.assignedTo && current && current.isActive && !current.deletedAt) return { id: current.id, fullName: current.fullName, alreadyAssigned: true };
    var advisors = eligibleAdvisors();
    if (!advisors.length) return null;
    var next = advisors[0];
    var last = Number(db.settings.round_robin_last_user) || null;
    if (last) {
      var lu = userById(last);
      if (lu) {
        var after = advisors.find(function (a) { return a.rrOrder > lu.rrOrder || (a.rrOrder === lu.rrOrder && a.id > lu.id); });
        next = after || advisors[0];
      }
    }
    var from = c.assignedTo;
    c.assignedTo = next.id;
    c.assignedAt = iso();
    c.updatedAt = iso();
    db.assignmentEvents.push({ id: nextId('assignmentEvents'), contactId: c.id, fromUser: from || null, toUser: next.id, byUser: byUser || null, reason: 'turno', createdAt: iso() });
    db.settings.round_robin_last_user = next.id;
    return next;
  }

  /** assignment.service.reassign: gerencia asigna o libera. */
  function reassign(c, toUser, byUser) {
    var from = c.assignedTo || null;
    if (toUser !== null) {
      var u = userById(toUser);
      if (!u || u.role !== 'asesor' || !u.isActive || u.deletedAt) throw bad('Ese asesor no existe o está inactivo.', 'BAD_ADVISOR');
    }
    if (from === toUser) return { changed: false };
    c.assignedTo = toUser;
    c.assignedAt = toUser === null ? null : iso();
    c.updatedAt = iso();
    db.assignmentEvents.push({ id: nextId('assignmentEvents'), contactId: c.id, fromUser: from, toUser: toUser, byUser: byUser, reason: toUser === null ? 'liberado' : 'reasignacion', createdAt: iso() });
    return { changed: true, from: from, to: toUser };
  }

  function conversationOf(contactId) { return db.conversations[contactId] || null; }
  function windowOpen(contactId) {
    var v = conversationOf(contactId);
    return Boolean(v && v.windowExpiresAt && ms(v.windowExpiresAt) > nowMs());
  }

  function contactsList(req) {
    need(req, 'contacts.view_all', 'contacts.view_own');
    var f = parseContactFilters(req.query, true);
    var rows = queryContacts(req.user, f);
    var items = rows.slice(0, f.limit).map(function (c) { return toSummary(c, req.user); });
    return { items: items, nextCursor: rows.length > f.limit && items.length ? String(items[items.length - 1].id) : null };
  }

  function contactsFilters(req) {
    need(req, 'contacts.view_all', 'contacts.view_own');
    var u = req.user;
    var visible = db.contacts.filter(function (c) { return !c.anonymizedAt && (viewsAll(u) || c.assignedTo === u.id); });
    var cityMap = {};
    visible.forEach(function (c) {
      if (!c.city) return;
      var k = c.city.toLowerCase();
      if (!cityMap[k] || c.city < cityMap[k]) cityMap[k] = c.city;
    });
    var cities = Object.keys(cityMap).sort().map(function (k) { return cityMap[k]; });
    var tagSet = {};
    visible.forEach(function (c) { (c.tags || []).forEach(function (t) { tagSet[t] = true; }); });
    var tags = Object.keys(tagSet).sort(function (a, b) { return a.localeCompare(b, 'es'); });
    var advisors = [];
    if (L.can(u.role, 'contacts.assign')) {
      advisors = db.users.filter(function (x) { return x.role === 'asesor' && !x.deletedAt; })
        .sort(function (a, b) { return (b.isActive - a.isActive) || a.fullName.localeCompare(b.fullName, 'es'); })
        .map(function (x) { return { id: x.id, fullName: x.fullName, isActive: x.isActive }; });
    }
    var credit = db.settings.bot_credit_types;
    var creditTypes = Array.isArray(credit) ? credit.filter(function (x) { return typeof x === 'string' && x.trim(); }) : [];
    return { cities: cities, tags: tags, advisors: advisors, creditTypes: creditTypes };
  }

  function contactDetail(req, params) {
    need(req, 'contacts.view_all', 'contacts.view_own');
    var u = req.user;
    var c = findVisible(u, params.id);
    var byDateDesc = function (a, b) { return ms(b.createdAt) - ms(a.createdAt) || b.id - a.id; };
    var consents = db.consents.filter(function (k) { return k.contactId === c.id; }).sort(byDateDesc).slice(0, 50);
    var stageEvents = db.stageEvents.filter(function (e) { return e.contactId === c.id; }).sort(byDateDesc).slice(0, 100);
    var assignEvents = db.assignmentEvents.filter(function (e) { return e.contactId === c.id; }).sort(byDateDesc).slice(0, 100);
    var conv = conversationOf(c.id);
    record('contact.view', { entity: 'contact', entityId: c.id });
    var doc = null;
    if (c.document) doc = viewsPhone(u) ? c.document : '•••' + c.document.slice(-3);
    return Object.assign(toSummary(c, u), {
      document: doc,
      consents: consents.map(function (k) {
        return {
          kind: k.kind, kindLabel: CONSENT_KIND[k.kind] || k.kind, granted: k.granted, channel: k.channel,
          channelLabel: CONSENT_CHANNEL[k.channel] || k.channel, text: k.text, createdAt: k.createdAt,
        };
      }),
      stageEvents: stageEvents.map(function (e) {
        return {
          from: e.from, to: e.to, fromLabel: e.from ? LABELS.STAGE[e.from] || e.from : null, toLabel: LABELS.STAGE[e.to] || e.to,
          userName: userName(e.userId), reason: e.reason, createdAt: e.createdAt,
        };
      }),
      assignmentEvents: assignEvents.map(function (e) {
        return {
          fromUser: e.fromUser ? { id: e.fromUser, fullName: userName(e.fromUser) } : null,
          toUser: e.toUser ? { id: e.toUser, fullName: userName(e.toUser) } : null,
          byUserName: userName(e.byUser), reason: e.reason, reasonLabel: ASSIGN_REASON[e.reason] || e.reason, createdAt: e.createdAt,
        };
      }),
      conversation: {
        windowOpen: windowOpen(c.id),
        windowExpiresAt: conv ? conv.windowExpiresAt : null,
        unreadCount: conv ? conv.unreadCount : 0,
      },
    });
  }

  function rejectUnknown(body, allowed, message) {
    if (Object.keys(body).some(function (k) { return allowed.indexOf(k) < 0; })) {
      throw bad(message || 'La petición trae campos que no se pueden cambiar.', 'BAD_FIELD');
    }
  }
  function requiredName(value) {
    if (typeof value !== 'string') throw bad('Escribe el nombre del contacto.');
    if (Array.from(value.trim()).length > LIMITS.name) throw bad('El nombre puede tener máximo ' + LIMITS.name + ' caracteres.');
    var name = L.cleanText(value, LIMITS.name);
    if (!name) throw bad('Escribe el nombre del contacto.');
    return name;
  }
  function optionalCity(value) {
    if (value === null || value === '') return null;
    if (typeof value !== 'string') throw bad('La ciudad no es válida.');
    if (Array.from(value.trim()).length > LIMITS.city) throw bad('La ciudad puede tener máximo ' + LIMITS.city + ' caracteres.');
    return L.cleanText(value, LIMITS.city) || null;
  }
  function tagsInput(value) {
    if (value === null) return [];
    if (!Array.isArray(value)) throw bad('Las etiquetas deben ser una lista.');
    if (value.length > 50) throw bad('Máximo ' + LIMITS.tags + ' etiquetas por contacto.');
    var out = [];
    var seen = {};
    value.forEach(function (raw) {
      if (typeof raw !== 'string') throw bad('Cada etiqueta debe ser un texto.');
      var full = L.cleanText(raw, 1000);
      if (Array.from(full).length > LIMITS.tag) throw bad('Cada etiqueta puede tener máximo ' + LIMITS.tag + ' caracteres.');
      var key = full.toLocaleLowerCase('es-CO');
      if (!full || seen[key]) return;
      seen[key] = true;
      out.push(full);
    });
    if (out.length > LIMITS.tags) throw bad('Máximo ' + LIMITS.tags + ' etiquetas por contacto.');
    return out;
  }
  function consentTexts(source) {
    return {
      datos: L.cleanText('Autorizó el tratamiento de sus datos personales (Ley 1581 de 2012). Fuente: ' + source, 500),
      whatsapp: L.cleanText('Autorizó recibir mensajes de Cofinal por WhatsApp. Fuente: ' + source, 500),
    };
  }
  function addConsent(contactId, kind, granted, text, channel, evidence, createdBy) {
    db.consents.push({ id: nextId('consents'), contactId: contactId, kind: kind, granted: granted, text: text, channel: channel, evidence: evidence || null, createdBy: createdBy || null, createdAt: iso() });
  }

  function newContact(fields) {
    var c = Object.assign({
      id: nextId('contacts'), phone: null, fullName: null, city: null, tags: [], document: null, stage: 'base', creditType: null,
      assignedTo: null, assignedAt: null, origin: 'manual', waOptIn: false, waOptInAt: null, waOptInSource: null,
      optedOut: false, optedOutAt: null, centralesStatus: 'sin_consultar', lastInboundAt: null, lastOutboundAt: null,
      lastCampaignAt: null, importBatchId: null, anonymizedAt: null, createdAt: iso(), updatedAt: iso(),
    }, fields);
    db.contacts.push(c);
    return c;
  }
  function contactByPhone(phone) {
    for (var i = 0; i < db.contacts.length; i++) if (db.contacts[i].phone === phone) return db.contacts[i];
    return null;
  }

  function contactCreate(req) {
    need(req, 'contacts.import');
    var body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('La petición no tiene un formato válido.');
    rejectUnknown(body, ['fullName', 'phone', 'city', 'tags', 'waOptIn', 'optInSource']);
    var fullName = requiredName(body.fullName);
    if (typeof body.phone !== 'string' && typeof body.phone !== 'number') throw bad('Escribe el celular.');
    if (String(body.phone).length > 30) throw bad('El celular no es válido.', 'BAD_PHONE');
    var phone = L.normalizePhone(String(body.phone));
    if (!phone) throw bad('El celular no es válido. Escríbelo con 10 dígitos, por ejemplo 300 123 4567.', 'BAD_PHONE');
    var city = body.city === undefined ? null : optionalCity(body.city);
    var tags = body.tags === undefined ? [] : tagsInput(body.tags);
    if (body.waOptIn !== undefined && typeof body.waOptIn !== 'boolean') throw bad('La autorización de WhatsApp no es válida.');
    var waOptIn = body.waOptIn === true;
    var source = null;
    if (waOptIn) {
      if (typeof body.optInSource !== 'string' || body.optInSource.length > LIMITS.source) {
        throw bad('Cuéntanos cómo autorizó el cliente los mensajes por WhatsApp (máximo 200 caracteres).', 'OPT_IN_SOURCE');
      }
      source = L.cleanText(body.optInSource, LIMITS.source);
      if (!source) throw bad('Cuéntanos cómo autorizó el cliente los mensajes por WhatsApp.', 'OPT_IN_SOURCE');
    }
    if (db.suppressed.indexOf(suppressHash(phone)) >= 0) {
      throw new HttpError(409, 'Ese número pidió que borráramos sus datos. No se puede volver a cargar a mano.', 'SUPPRESSED_PHONE');
    }
    if (contactByPhone(phone)) throw new HttpError(409, 'Ya existe un contacto con ese celular.', 'DUPLICATE_PHONE');
    var c = newContact({
      phone: phone, fullName: fullName, city: city, tags: tags, origin: 'manual', stage: 'base',
      waOptIn: waOptIn, waOptInAt: waOptIn ? iso() : null, waOptInSource: source,
    });
    if (waOptIn) {
      var t = consentTexts(source);
      addConsent(c.id, 'datos', true, t.datos, 'asesor', source, req.user.id);
      addConsent(c.id, 'whatsapp', true, t.whatsapp, 'asesor', source, req.user.id);
    }
    record('contact.create', { entity: 'contact', entityId: c.id, meta: { waOptIn: waOptIn } });
    return reply(201, toSummary(c, req.user));
  }

  var PATCH_FIELDS = ['fullName', 'city', 'creditType', 'tags', 'stage', 'centralesStatus', 'assignedTo'];

  function contactUpdate(req, params) {
    need(req, 'contacts.edit');
    var u = req.user;
    if (!/^[1-9]\d{0,17}$/.test(String(params.id || ''))) throw notFoundError('Contacto no encontrado.');
    var body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('La petición no tiene un formato válido.');
    rejectUnknown(body, PATCH_FIELDS);
    if (!Object.keys(body).length) throw bad('No hay cambios para guardar.');
    var input = {};
    if (body.fullName !== undefined) input.fullName = requiredName(body.fullName);
    if (body.city !== undefined) input.city = optionalCity(body.city);
    if (body.creditType !== undefined) {
      if (body.creditType !== null && (typeof body.creditType !== 'string' || body.creditType.length > LIMITS.creditType)) throw bad('El tipo de crédito no es válido.');
      input.creditType = body.creditType === null ? null : L.cleanText(body.creditType, LIMITS.creditType) || null;
    }
    if (body.tags !== undefined) input.tags = tagsInput(body.tags);
    if (body.stage !== undefined) {
      if (typeof body.stage !== 'string' || STAGES.indexOf(body.stage) < 0) throw bad('Etapa no válida.', 'BAD_STAGE');
      input.stage = body.stage;
    }
    if (body.centralesStatus !== undefined) {
      if (CENTRALES_STATUSES.indexOf(body.centralesStatus) < 0) throw bad('Estado de centrales no válido.', 'BAD_CENTRALES');
      input.centralesStatus = body.centralesStatus;
    }
    if (body.assignedTo !== undefined) {
      if (!L.can(u.role, 'contacts.assign')) throw new HttpError(403, 'No tienes permiso para reasignar contactos.', 'FORBIDDEN');
      if (body.assignedTo !== null && !(Number.isSafeInteger(body.assignedTo) && body.assignedTo > 0)) throw bad('Asesor no válido.', 'BAD_ADVISOR');
      input.assignedTo = body.assignedTo;
    }
    var c = findVisible(u, params.id);
    var changed = [];
    var meta = {};
    var patch = {};
    if (input.fullName !== undefined && input.fullName !== c.fullName) { patch.fullName = input.fullName; changed.push('fullName'); }
    if (input.city !== undefined && input.city !== c.city) { patch.city = input.city; changed.push('city'); }
    if (input.creditType !== undefined && input.creditType !== c.creditType) {
      var credits = db.settings.bot_credit_types;
      if (input.creditType && !(Array.isArray(credits) && credits.indexOf(input.creditType) >= 0)) throw bad('Ese tipo de crédito no está en la lista.', 'BAD_CREDIT_TYPE');
      patch.creditType = input.creditType;
      changed.push('creditType');
    }
    if (input.tags !== undefined && JSON.stringify(input.tags) !== JSON.stringify(c.tags || [])) { patch.tags = input.tags; changed.push('tags'); }
    if (input.centralesStatus !== undefined && input.centralesStatus !== c.centralesStatus) { patch.centralesStatus = input.centralesStatus; changed.push('centralesStatus'); }
    if (input.stage !== undefined && input.stage !== c.stage && input.stage === 'base' && !viewsAll(u)) {
      throw new HttpError(403, 'No puedes devolver un contacto a Base.', 'STAGE_NOT_ALLOWED');
    }
    if (input.assignedTo !== undefined && input.assignedTo !== null) {
      var target = userById(input.assignedTo);
      if (!target || target.role !== 'asesor' || !target.isActive || target.deletedAt) throw bad('Ese asesor no existe o está inactivo.', 'BAD_ADVISOR');
    }
    Object.assign(c, patch);
    if (Object.keys(patch).length) c.updatedAt = iso();
    if (input.stage !== undefined && input.stage !== c.stage) {
      var r = changeStage(c, input.stage, u.id, null);
      if (r.changed) { changed.push('stage'); meta.stageFrom = r.from; meta.stageTo = r.to; }
    }
    if (input.assignedTo !== undefined) {
      var ra = reassign(c, input.assignedTo, u.id);
      if (ra.changed) { changed.push('assignedTo'); meta.assignedFrom = ra.from; meta.assignedTo = ra.to; }
    }
    if (changed.length) record('contact.update', { entity: 'contact', entityId: c.id, meta: Object.assign({ fields: changed }, meta) });
    return toSummary(c, u);
  }

  function contactAnonymize(req, params) {
    need(req, 'contacts.delete');
    if (!/^[1-9]\d{0,17}$/.test(String(params.id || ''))) throw notFoundError('Contacto no encontrado.');
    verifyStepUp(req, plainBody(req.body).code);
    var c = findVisible(req.user, params.id);
    if (/^[0-9]+$/.test(c.phone) && db.suppressed.indexOf(suppressHash(c.phone)) < 0) db.suppressed.push(suppressHash(c.phone));
    Object.assign(c, {
      fullName: 'Contacto eliminado', phone: 'eliminado-' + c.id, document: null, city: null, tags: [], waOptIn: false,
      waOptInSource: null, optedOut: true, optedOutAt: c.optedOutAt || iso(), anonymizedAt: iso(), updatedAt: iso(),
    });
    var msgs = 0;
    db.messages.forEach(function (m) {
      if (m.contactId === c.id && (m.body !== null || m.payload !== null || m.waMessageId !== null)) {
        m.body = null; m.payload = null; m.waMessageId = null; msgs += 1;
      }
    });
    var skipped = 0;
    db.recipients.forEach(function (r) {
      if (r.contactId === c.id && r.status === 'pendiente') { r.status = 'omitido'; r.skipReason = 'contacto_eliminado'; r.updatedAt = iso(); skipped += 1; }
    });
    var conv = conversationOf(c.id);
    if (conv) { conv.botData = {}; conv.updatedAt = iso(); }
    var meta = { messages: msgs, recipientsSkipped: skipped };
    record('contact.anonymize', { entity: 'contact', entityId: c.id, meta: meta });
    return { ok: true, id: c.id, messages: msgs, recipientsSkipped: skipped };
  }

  /* ---- Exportación (export.service.js) ---- */
  var EXPORT_HEADERS = ['Nombre', 'Teléfono', 'Ciudad', 'Etapa', 'Tipo de crédito', 'Etiquetas', 'Asesor', 'Origen', 'Acepta WhatsApp', 'Baja', 'Creado'];
  function csvCell(value) {
    var s = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(s) || /^\s+[=+\-@]/.test(s)) s = "'" + s;
    if (/[;",\r\n]/.test(s) || /^\s|\s$/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function localStamp(value) {
    if (!value) return '';
    var p = L.partsIn(new Date(value), tz());
    return p.year + '-' + L.pad(p.month) + '-' + L.pad(p.day) + ' ' + L.pad(p.hour) + ':' + L.pad(p.minute);
  }
  function contactsExport(req) {
    need(req, 'contacts.export');
    var body = plainBody(req.body);
    var rest = Object.assign({}, body);
    delete rest.code;
    var f = parseContactFilters(rest, false);
    var u = req.user;
    var list = (db.throttle.exports[u.id] || []).filter(function (t) { return nowMs() - t < H; });
    if (list.length >= 5) {
      var retry = Math.ceil((list[0] + H - nowMs()) / 1000);
      var minutes = Math.max(1, Math.ceil(retry / 60));
      var err = new HttpError(429, 'Llegaste al límite de 5 exportaciones por hora. Intenta de nuevo en ' + minutes + ' minuto' + (minutes === 1 ? '' : 's') + '.', 'EXPORT_LIMIT');
      err.retryAfter = retry;
      throw err;
    }
    verifyStepUp(req, body.code);
    list.push(nowMs());
    db.throttle.exports[u.id] = list;
    var rows = queryContacts(u, f);
    record('contact.export', { entity: 'contact', meta: { count: rows.length, filters: describeFilters(f) } });
    var lines = ['\uFEFF' + EXPORT_HEADERS.map(csvCell).join(';')];
    rows.forEach(function (c) {
      var phone = !viewsPhone(u) ? L.maskPhone(c.phone) : /^57\d{10}$/.test(c.phone) ? c.phone.slice(2, 5) + ' ' + c.phone.slice(5, 8) + ' ' + c.phone.slice(8) : L.formatPhone(c.phone);
      lines.push([c.fullName, phone, c.city, LABELS.STAGE[c.stage] || c.stage, c.creditType, (c.tags || []).join(', '),
        userName(c.assignedTo), LABELS.ORIGIN[c.origin] || c.origin, c.waOptIn ? 'Sí' : 'No', c.optedOut ? 'Sí' : 'No', localStamp(c.createdAt)].map(csvCell).join(';'));
    });
    var stamp = localStamp(new Date()).replace(/[-:]/g, '').replace(' ', '-');
    var blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv; charset=utf-8' });
    return reply(200, blob, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="contactos-' + stamp + '.csv"' });
  }

  /* =======================================================================
   * Importación (import.service.js). El .csv se lee de verdad en el
   * navegador; el .xlsx no: se arma una vista previa creíble a partir del
   * nombre del archivo (ver «note» en la respuesta y README.md).
   * ===================================================================== */
  var MAPPING_KEYS = ['fullName', 'lastName', 'phone', 'city', 'document', 'tags', 'optIn'];
  var FIELD_LABELS = { fullName: 'el nombre', lastName: 'los apellidos', phone: 'el celular', city: 'la ciudad', document: 'la cédula', tags: 'las etiquetas', optIn: 'la autorización' };
  var IMPORT_STATUS_LABEL = { procesando: 'Procesando', terminada: 'Terminada', fallida: 'Falló' };
  var MODE_LABEL = { columna: 'Según la columna del archivo', todos: 'Todos autorizaron', ninguno: 'Ninguno autorizó' };
  var MAX_COLUMNS = 60;
  var MAX_IMPORT_BYTES = 20 * 1024 * 1024;
  var MAX_IMPORT_ROWS = 200000;
  var DETECT = [
    { key: 'optIn', words: ['autoriza', 'autorizo', 'acepta', 'acepto', 'habeas', 'consentimiento'], skip: ['fecha'] },
    { key: 'document', words: ['cedula', 'documento', 'cc', 'identificacion'], skip: ['tipo', 'fecha', 'lugar', 'expedicion'] },
    { key: 'phone', words: ['celular', 'movil', 'whatsapp', 'telefono', 'cel', 'tel'], skip: ['fijo'] },
    { key: 'city', words: ['ciudad', 'municipio'], skip: [] },
    { key: 'tags', words: ['etiqueta', 'lote', 'grupo'], skip: [] },
    { key: 'lastName', words: ['apellido'], skip: ['nombre'] },
    { key: 'fullName', words: ['nombre', 'nombres', 'cliente'], skip: ['codigo', 'id', 'tipo'] },
  ];

  function badFile(message, code) { return bad(message, code || 'BAD_FILE'); }

  function parseImportOptions(form) {
    var field = function (key, max) {
      var value = formValue(form, key);
      if (value === undefined) return undefined;
      if (typeof value !== 'string' || value.length > max) throw badFile('El formulario de importación no es válido.', 'BAD_REQUEST');
      return value;
    };
    var dry = field('dryRun', 5);
    if (dry !== undefined && dry !== 'true' && dry !== 'false') throw badFile('El valor de prueba no es válido.', 'BAD_REQUEST');
    var dryRun = dry !== 'false';
    var optInMode = field('optInMode', 20);
    if (optInMode === undefined || optInMode === '') {
      if (!dryRun) throw badFile('Elige cómo se toma la autorización de WhatsApp.', 'OPT_IN_MODE');
      optInMode = 'columna';
    }
    if (['columna', 'todos', 'ninguno'].indexOf(optInMode) < 0) throw badFile('La opción de autorización no es válida.', 'OPT_IN_MODE');
    var rawSource = field('optInSource', 1000);
    if (rawSource !== undefined && Array.from(rawSource.trim()).length > LIMITS.source) {
      throw badFile('La fuente de la autorización puede tener máximo 200 caracteres.', 'OPT_IN_SOURCE');
    }
    var optInSource = rawSource ? L.cleanText(rawSource, LIMITS.source) : '';
    if (optInMode === 'todos' && !optInSource && !dryRun) {
      throw badFile('Cuéntanos dónde autorizaron los clientes los mensajes por WhatsApp (por ejemplo, el formulario de solicitud).', 'OPT_IN_SOURCE');
    }
    var mapping = null;
    var rawMapping = field('mapping', 4000);
    if (rawMapping) {
      try { mapping = JSON.parse(rawMapping); } catch (_) { throw badFile('La selección de columnas no es válida.', 'BAD_MAPPING'); }
      if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) throw badFile('La selección de columnas no es válida.', 'BAD_MAPPING');
      Object.keys(mapping).forEach(function (key) {
        var value = mapping[key];
        var ok = MAPPING_KEYS.indexOf(key) >= 0 && (value === null || (Number.isInteger(value) && value >= 0 && value < MAX_COLUMNS) || (typeof value === 'string' && value.length <= 200));
        if (!ok) throw badFile('La selección de columnas no es válida.', 'BAD_MAPPING');
      });
    }
    return { dryRun: dryRun, optInMode: optInMode, optInSource: optInSource, mapping: mapping };
  }

  function safeFileName(name) {
    var base = String(name || '').split(/[\\/]/).pop();
    return L.cleanText(base, 120) || 'archivo';
  }

  async function readImportFile(file) {
    if (!file || typeof file.arrayBuffer !== 'function') throw badFile('Adjunta el archivo (.xlsx o .csv).', 'NO_FILE');
    if (file.size > MAX_IMPORT_BYTES) throw new HttpError(413, 'El archivo supera el máximo de 20 MB. Divídelo en varios archivos.', 'FILE_TOO_LARGE');
    var buf = new Uint8Array(await file.arrayBuffer());
    if (!buf.length) throw badFile('El archivo está vacío.');
    var name = safeFileName(file.name);
    var ext = ((/\.([a-z0-9]{1,6})$/i.exec(name) || [])[1] || '').toLowerCase();
    var starts = function (bytes) { return buf.length >= bytes.length && bytes.every(function (b, i) { return buf[i] === b; }); };
    var ZIP = [0x50, 0x4b, 0x03, 0x04];
    var OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    var OTHER = [[0x25, 0x50, 0x44, 0x46], [0x89, 0x50, 0x4e, 0x47], [0xff, 0xd8, 0xff], [0x47, 0x49, 0x46, 0x38], [0x1f, 0x8b], [0x52, 0x61, 0x72, 0x21], [0x37, 0x7a, 0xbc, 0xaf]];
    if (starts(OLE) || ext === 'xls') throw badFile('Ese archivo es de Excel antiguo (.xls) o tiene clave. Ábrelo en Excel y guárdalo como .xlsx o .csv.');
    if (ext === 'xlsx') {
      if (!starts(ZIP)) throw badFile('El archivo no es un Excel (.xlsx) válido o está dañado. Ábrelo en Excel y guárdalo de nuevo.');
      return { kind: 'xlsx', name: name, size: file.size, parsed: fakeXlsx(name, file.size) };
    }
    if (ext === 'csv') {
      if (starts(ZIP) || OTHER.some(starts)) throw badFile('El archivo no es un CSV de texto. Guárdalo desde Excel como «CSV UTF-8» o súbelo como .xlsx.');
      return { kind: 'csv', name: name, size: file.size, parsed: parseCsvBytes(buf) };
    }
    throw badFile('Solo se aceptan archivos .xlsx o .csv.');
  }

  function parseCsvBytes(buf) {
    var notText = function () { return badFile('El archivo no es un CSV de texto. Guárdalo desde Excel como «CSV UTF-8» o súbelo como .xlsx.'); };
    if (buf.indexOf(0) >= 0) throw notText();
    var text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (_) { text = new TextDecoder('windows-1252').decode(buf); }
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    var controls = (text.match(/[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/g) || []).length;
    if (controls > 10 + text.length / 1000) throw notText();
    var firstLine = text.slice(0, 10000).split(/\r?\n/).find(function (l) { return l.trim(); }) || '';
    var count = function (ch) { return firstLine.split(ch).length - 1; };
    var delim = count('\t') > count(';') && count('\t') > count(',') ? '\t' : count(';') > count(',') ? ';' : ',';
    var rows = [];
    var row = [];
    var cell = '';
    var quoted = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
        } else cell += ch;
        continue;
      }
      if (ch === '"' && cell === '') { quoted = true; continue; }
      if (ch === delim) { row.push(cell); cell = ''; continue; }
      if (ch === '\r') continue;
      if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
      cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return collectRows(rows);
  }

  function collectRows(rawRows) {
    var columns = null;
    var rows = [];
    for (var i = 0; i < rawRows.length; i++) {
      var cells = rawRows[i];
      if (cells.every(function (c) { return !String(c).trim(); })) continue;
      if (!columns) {
        columns = cells.slice(0, MAX_COLUMNS).map(function (c, k) { return L.cleanText(c, 80) || 'Columna ' + (k + 1); });
        while (columns.length && /^Columna \d+$/.test(columns[columns.length - 1]) && !String(cells[columns.length - 1]).trim()) columns.pop();
        continue;
      }
      if (rows.length >= MAX_IMPORT_ROWS) {
        throw badFile('El archivo tiene más de ' + MAX_IMPORT_ROWS.toLocaleString('es-CO') + ' filas. Divídelo en varios archivos.', 'TOO_MANY_ROWS');
      }
      rows.push(cells.slice(0, MAX_COLUMNS).map(String));
    }
    if (!columns || !columns.length) throw badFile('El archivo no tiene datos.', 'EMPTY_FILE');
    return { columns: columns, rows: rows };
  }

  /** Vista previa creíble de un .xlsx (el navegador de la demostración no lo descomprime). */
  function fakeXlsx(name, size) {
    var R = L.prng(L.hash(name + ':' + size));
    var N = D.names;
    var base = name.replace(/\.[^.]+$/, '').replace(/[_\-.]+/g, ' ').trim();
    var tag = L.cleanText(L.titleCase(base), 24) || 'Importación';
    var count = 40 + (L.hash(name) % 140);
    var existing = db.contacts.filter(function (c) { return /^57\d{10}$/.test(c.phone); });
    var cities = ['PASTO', 'Pasto', 'Ipiales', 'IPIALES', 'Túquerres', 'Tumaco', 'Cali', 'pasto', ''];
    var rows = [];
    for (var i = 0; i < count; i++) {
      var female = R.chance(0.55);
      var first = female ? R.pick(N.FEMALE) : R.pick(N.MALE);
      var full = first + ' ' + R.pick(N.SURN_NARINO) + ' ' + R.pick(N.SURN_NARINO);
      if (R.chance(0.3)) full = full.toUpperCase();
      var phone = '3' + R.pick(['00', '10', '15', '20']) + String(R.int(1000000, 9999999));
      var fmt = R.int(0, 3);
      var shown = fmt === 0 ? phone : fmt === 1 ? phone.slice(0, 3) + ' ' + phone.slice(3, 6) + ' ' + phone.slice(6) : fmt === 2 ? '+57 ' + phone : phone + '.0';
      var roll = R();
      if (roll < 0.04) shown = phone.slice(0, 6);
      else if (roll < 0.06 && rows.length) shown = rows[R.int(0, rows.length - 1)][1];
      else if (roll < 0.11 && existing.length) shown = R.pick(existing).phone.slice(2);
      rows.push([full, shown, R.pick(cities), R.chance(0.85) ? String(R.int(10000000, 1099999999)) : '', tag, R.chance(0.74) ? R.pick(['Sí', 'SI', 'x', 'Si']) : R.pick(['No', ''])]);
    }
    return { columns: ['Nombre completo', 'Celular', 'Ciudad', 'Cédula', 'Etiqueta', 'Autoriza WhatsApp'], rows: rows, generated: true };
  }

  function headerWords(h) { return L.fold(h).replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean); }
  function wordMatch(word, kw) { return word === kw || (kw.length >= 4 && word.indexOf(kw) === 0); }
  function hasAny(words, list) { return words.some(function (w) { return list.some(function (kw) { return wordMatch(w, kw); }); }); }

  function detectMapping(columns, rows) {
    var mapping = {};
    MAPPING_KEYS.forEach(function (k) { mapping[k] = null; });
    var words = columns.map(headerWords);
    var claimed = {};
    DETECT.forEach(function (field) {
      for (var k = 0; k < field.words.length; k++) {
        var kw = field.words[k];
        var idx = words.findIndex(function (w, i) { return !claimed[i] && !hasAny(w, field.skip) && w.some(function (x) { return wordMatch(x, kw); }); });
        if (idx >= 0) { mapping[field.key] = idx; claimed[idx] = true; break; }
      }
    });
    if (mapping.phone === null && rows.length) {
      var probe = rows.slice(0, 50);
      var best = null;
      var bestScore = 0;
      for (var i = 0; i < columns.length; i++) {
        if (claimed[i]) continue;
        var score = probe.filter(function (r) { return L.normalizePhone(r[i]); }).length / probe.length;
        if (score > bestScore) { best = i; bestScore = score; }
      }
      if (best !== null && bestScore >= 0.6) mapping.phone = best;
    }
    return mapping;
  }

  function resolveMapping(parsed, override) {
    var mapping = detectMapping(parsed.columns, parsed.rows);
    if (!override) return mapping;
    Object.keys(override).forEach(function (key) {
      var value = override[key];
      var idx = null;
      if (value !== null) {
        idx = typeof value === 'string' ? parsed.columns.indexOf(value) : value;
        if (!(idx >= 0 && idx < parsed.columns.length)) throw badFile('La columna elegida para ' + FIELD_LABELS[key] + ' no está en el archivo.', 'BAD_MAPPING');
        MAPPING_KEYS.forEach(function (other) { if (other !== key && mapping[other] === idx && !(other in override)) mapping[other] = null; });
      }
      mapping[key] = idx;
    });
    var used = Object.keys(mapping).map(function (k) { return mapping[k]; }).filter(function (v) { return v !== null; });
    if (used.some(function (v, i) { return used.indexOf(v) !== i; })) throw badFile('Una misma columna no puede usarse para dos datos.', 'BAD_MAPPING');
    return mapping;
  }

  function requireMapping(mapping, optInMode) {
    if (mapping.phone === null) return 'No encontramos la columna del celular. Elige cuál es antes de importar.';
    if (optInMode === 'columna' && mapping.optIn === null) return 'Elegiste tomar la autorización de una columna, pero no encontramos esa columna en el archivo.';
    return null;
  }

  function isYes(value) {
    var v = L.fold(L.cleanText(value, 60));
    return /^(si|s|x|1|true|verdadero|yes|y|ok|acepta|acepto|autoriza|autorizo|autorizado)\b/.test(v);
  }

  function normalizeRow(cells, mapping, optInMode) {
    var cell = function (idx) { return idx === null || idx === undefined ? '' : cells[idx] || ''; };
    var phone = L.normalizePhone(L.cleanText(cell(mapping.phone), 40));
    var name = L.cleanText(cell(mapping.fullName), 300);
    if (mapping.lastName !== null) name = L.cleanText(name + ' ' + cell(mapping.lastName), 300);
    var fullName = name ? L.cleanText(L.titleCase(name), LIMITS.name) : null;
    var rawCity = L.cleanText(cell(mapping.city), 200);
    var city = rawCity ? L.cleanText(L.titleCase(rawCity), LIMITS.city) : null;
    var rawDoc = L.cleanText(cell(mapping.document), 60);
    if (/^\d+[.,]0+$/.test(rawDoc)) rawDoc = rawDoc.replace(/[.,]0+$/, '');
    var docDigits = rawDoc.replace(/\D/g, '');
    var document = docDigits.length >= 4 && docDigits.length <= 15 ? docDigits : null;
    var tagsCell = L.cleanText(cell(mapping.tags), 1000);
    var tags = tagsCell ? L.cleanTags(tagsCell.split(/[,;|/]/)) : [];
    var optIn = false;
    if (optInMode === 'todos') optIn = true;
    else if (optInMode === 'columna' && mapping.optIn !== null) optIn = isYes(cell(mapping.optIn));
    return { phone: phone, fullName: fullName, city: city, document: document, tags: tags, optIn: optIn };
  }

  function prepareImport(rows, mapping, optInMode) {
    var byPhone = {};
    var order = [];
    var sample = [];
    var invalid = 0;
    var duplicates = 0;
    rows.forEach(function (cells) {
      var rec = normalizeRow(cells, mapping, optInMode);
      if (sample.length < 5) {
        sample.push({
          fullName: rec.fullName, city: rec.city, phoneMasked: rec.phone ? L.maskPhone(rec.phone) : '', valid: Boolean(rec.phone),
          document: rec.document ? '•••' + rec.document.slice(-3) : null, tags: rec.tags, optIn: rec.optIn,
        });
      }
      if (!rec.phone) { invalid += 1; return; }
      var prev = byPhone[rec.phone];
      if (!prev) { byPhone[rec.phone] = rec; order.push(rec.phone); return; }
      duplicates += 1;
      prev.fullName = prev.fullName || rec.fullName;
      prev.city = prev.city || rec.city;
      prev.document = prev.document || rec.document;
      prev.tags = L.cleanTags(prev.tags.concat(rec.tags));
      prev.optIn = prev.optIn || rec.optIn;
    });
    var records = order.map(function (p) { return byPhone[p]; });
    var before = records.length;
    records = records.filter(function (r) { return db.suppressed.indexOf(suppressHash(r.phone)) < 0; });
    return {
      records: records,
      sample: sample,
      stats: {
        rows: rows.length, valid: records.length, invalid: invalid, duplicatesInFile: duplicates,
        optIn: records.filter(function (r) { return r.optIn; }).length, suppressed: before - records.length,
      },
    };
  }

  async function contactsImport(req) {
    need(req, 'contacts.import');
    var opts = parseImportOptions(req.form);
    var file = formValue(req.form, 'file');
    if (!file || typeof file === 'string') throw badFile('Adjunta el archivo (.xlsx o .csv).', 'NO_FILE');
    var read = await readImportFile(file);
    var mapping = resolveMapping(read.parsed, opts.mapping);
    var prep = prepareImport(read.parsed.rows, mapping, opts.optInMode);
    if (opts.dryRun) {
      var existing = prep.records.filter(function (r) { return contactByPhone(r.phone); }).length;
      var out = {
        fileName: read.name, kind: read.kind, columns: read.parsed.columns, mapping: mapping, sample: prep.sample,
        stats: Object.assign({}, prep.stats, { existing: existing }),
      };
      if (read.parsed.generated) {
        out.note = 'Demostración: el navegador no descomprime archivos .xlsx, así que estas filas se generaron a partir del nombre del archivo. Los .csv sí se leen de verdad.';
      }
      return out;
    }
    var busy = db.importBatches.some(function (b) { return b.status === 'procesando'; });
    if (busy) throw new HttpError(409, 'Ya hay una importación en curso. Espera a que termine para subir otra.', 'IMPORT_BUSY');
    var batchId = nextId('importBatches');
    var problem = requireMapping(mapping, opts.optInMode);
    var source = opts.optInSource || L.cleanText('columna «' + (read.parsed.columns[mapping.optIn] || '') + '» del archivo', LIMITS.source);
    var total = prep.records.length;
    db.importBatches.push({
      id: batchId, fileName: read.name, createdBy: req.user.id, status: 'procesando', optInMode: opts.optInMode,
      optInSource: opts.optInSource || null, totalRows: problem ? 0 : prep.stats.rows, processed: 0, inserted: 0, updated: 0,
      invalid: problem ? 0 : prep.stats.invalid, duplicated: problem ? 0 : prep.stats.duplicatesInFile, suppressed: problem ? 0 : prep.stats.suppressed,
      error: null, createdAt: iso(), finishedAt: null,
      job: {
        startedMs: nowMs(), durationMs: problem ? 1200 : Math.min(9000, 1800 + total * 18), applied: 0, fail: problem,
        records: problem ? [] : prep.records, source: source, optedIn: 0, userId: req.user.id, deviceId: db.session.deviceId,
      },
    });
    return reply(202, { batchId: batchId });
  }

  /** Avanza las importaciones en curso según el tiempo que pasó (carga por lotes). */
  function advanceImports() {
    db.importBatches.forEach(function (b) {
      if (b.status !== 'procesando' || !b.job) return;
      var job = b.job;
      var fraction = Math.min(1, (nowMs() - job.startedMs) / job.durationMs);
      if (job.fail) {
        if (fraction < 1) return;
        b.status = 'fallida';
        b.error = job.fail;
        b.finishedAt = iso();
        delete b.job;
        raiseAlert({ level: 'aviso', code: 'importacion_fallida', title: 'Falló la importación de contactos #' + b.id, message: job.fail, fingerprint: 'importacion_fallida:' + b.id });
        record('contact.import', { userId: job.userId, entity: 'import_batch', entityId: b.id, meta: { status: 'fallida', optInMode: b.optInMode } });
        return;
      }
      var target = Math.floor(job.records.length * fraction);
      var texts = consentTexts(job.source);
      var evidence = L.cleanText('Lote #' + b.id + ' · ' + b.fileName, 300);
      for (var i = job.applied; i < target; i++) {
        var r = job.records[i];
        var c = contactByPhone(r.phone);
        if (!c) {
          newContact({
            phone: r.phone, fullName: r.fullName, city: r.city, document: r.document, tags: r.tags, origin: 'importacion', stage: 'base',
            waOptIn: r.optIn, waOptInAt: r.optIn ? iso() : null, waOptInSource: r.optIn ? job.source : null, importBatchId: b.id,
          });
          var created = db.contacts[db.contacts.length - 1];
          if (r.optIn) {
            addConsent(created.id, 'datos', true, texts.datos, 'importacion', evidence, job.userId);
            addConsent(created.id, 'whatsapp', true, texts.whatsapp, 'importacion', evidence, job.userId);
            job.optedIn += 1;
          }
          b.inserted += 1;
        } else {
          var changed = false;
          if (!c.fullName && r.fullName) { c.fullName = r.fullName; changed = true; }
          if (!c.city && r.city) { c.city = r.city; changed = true; }
          if (!c.document && r.document) { c.document = r.document; changed = true; }
          var lower = (c.tags || []).map(function (t) { return t.toLowerCase(); });
          var add = r.tags.filter(function (t) { return lower.indexOf(t.toLowerCase()) < 0; });
          if (add.length && (c.tags || []).length < 10) { c.tags = L.cleanTags((c.tags || []).concat(add)); changed = true; }
          if (r.optIn && !c.waOptIn && !c.optedOut) {
            c.waOptIn = true; c.waOptInAt = iso(); c.waOptInSource = job.source; changed = true;
            addConsent(c.id, 'datos', true, texts.datos, 'importacion', evidence, job.userId);
            addConsent(c.id, 'whatsapp', true, texts.whatsapp, 'importacion', evidence, job.userId);
            job.optedIn += 1;
          }
          if (changed) { c.updatedAt = iso(); b.updated += 1; }
        }
      }
      job.applied = Math.max(job.applied, target);
      b.processed = job.applied;
      if (fraction >= 1) {
        b.status = 'terminada';
        b.finishedAt = iso();
        record('contact.import', {
          userId: job.userId, entity: 'import_batch', entityId: b.id,
          meta: {
            status: 'terminada', rows: b.totalRows, inserted: b.inserted, updated: b.updated,
            unchanged: job.records.length - b.inserted - b.updated, invalid: b.invalid, duplicated: b.duplicated,
            suppressed: b.suppressed, optedIn: job.optedIn, optInMode: b.optInMode,
          },
        });
        delete b.job;
      }
    });
  }

  function batchOut(b) {
    return {
      id: b.id, fileName: b.fileName, status: b.status, statusLabel: IMPORT_STATUS_LABEL[b.status] || b.status,
      optInMode: b.optInMode, optInModeLabel: MODE_LABEL[b.optInMode] || b.optInMode, optInSource: b.optInSource,
      totalRows: b.totalRows, processed: b.processed, inserted: b.inserted, updated: b.updated,
      unchanged: Math.max(0, b.processed - b.inserted - b.updated), invalid: b.invalid, duplicated: b.duplicated,
      suppressed: b.suppressed, error: b.error, createdBy: b.createdBy ? { id: b.createdBy, fullName: userName(b.createdBy) } : null,
      createdAt: b.createdAt, finishedAt: b.finishedAt,
    };
  }

  function importsList(req) {
    need(req, 'contacts.import');
    var cursor = q1(req.query.cursor);
    if (cursor !== undefined && !/^[1-9]\d{0,17}$/.test(String(cursor))) throw bad('La página pedida no es válida.', 'BAD_CURSOR');
    var rawLimit = q1(req.query.limit);
    if (rawLimit !== undefined && !/^\d{1,4}$/.test(String(rawLimit))) throw bad('La cantidad pedida no es válida.');
    var limit = rawLimit === undefined ? 20 : Math.min(Math.max(Number(rawLimit), 1), 100);
    var rows = db.importBatches.filter(function (b) { return cursor === undefined || b.id < Number(cursor); }).sort(function (a, b) { return b.id - a.id; });
    var items = rows.slice(0, limit).map(batchOut);
    return { items: items, nextCursor: rows.length > limit && items.length ? String(items[items.length - 1].id) : null };
  }

  function importGet(req, params) {
    need(req, 'contacts.import');
    if (!/^[1-9]\d{0,17}$/.test(String(params.id || ''))) throw notFoundError('Importación no encontrada.');
    var b = byId(db.importBatches, params.id);
    if (!b) throw notFoundError('Importación no encontrada.');
    return batchOut(b);
  }

  /* =======================================================================
   * Mensajería (messaging.service.js) en modo simulado
   * ===================================================================== */
  var WINDOW_CLOSED = 'La conversación está cerrada: pasaron más de 24 horas desde el último mensaje del cliente. Solo se puede escribir con una plantilla.';

  function addMessage(fields) {
    var m = Object.assign({
      id: nextId('messages'), contactId: null, direction: 'out', kind: 'text', body: null, payload: null, templateName: null,
      waMessageId: null, status: 'en_cola', errorCode: null, errorTitle: null, campaignId: null, sentBy: null, fromBot: false,
      businessInitiated: false, sentAt: null, deliveredAt: null, readAt: null, failedAt: null, createdAt: iso(),
    }, fields);
    db.messages.push(m);
    return m;
  }

  function touchConversation(contactId) {
    var v = db.conversations[contactId];
    if (!v) {
      v = { contactId: contactId, windowExpiresAt: null, lastMessageAt: iso(), lastInboundAt: null, unreadCount: 0, botStep: 'inicio', botData: {}, botUpdatedAt: null, updatedAt: iso() };
      db.conversations[contactId] = v;
    } else {
      v.lastMessageAt = iso();
      v.updatedAt = iso();
    }
    return v;
  }

  function loadMessagingContact(contactId) {
    var c = contactById(contactId);
    if (!c) throw notFoundError('Contacto no encontrado.');
    if (c.anonymizedAt || String(c.phone).indexOf('eliminado-') === 0) {
      throw new HttpError(409, 'Este contacto fue eliminado y ya no se le pueden enviar mensajes.', 'CONTACT_ANONYMIZED');
    }
    return c;
  }

  function deliver(c, fields) {
    var t = iso();
    var m = addMessage(Object.assign({ contactId: c.id, direction: 'out', createdAt: t }, fields, {
      status: 'enviado', waMessageId: 'wamid.SIMULADO.' + L.uuid(), sentAt: t,
    }));
    c.lastOutboundAt = t;
    if (fields.campaignId) c.lastCampaignAt = t;
    touchConversation(c.id);
    return m;
  }

  function cleanOutText(text) {
    if (typeof text !== 'string' || !text.trim() || text.length > 4096) throw bad('El mensaje debe tener entre 1 y 4.096 caracteres.', 'BAD_TEXT');
    return text;
  }

  function sendText(o) {
    var body = cleanOutText(o.text);
    var c = loadMessagingContact(o.contactId);
    if (!windowOpen(c.id)) throw new HttpError(409, WINDOW_CLOSED, 'WINDOW_CLOSED');
    return deliver(c, { kind: 'text', body: body, sentBy: o.sentBy || null, fromBot: Boolean(o.fromBot) });
  }

  function sendList(o) {
    var text = L.cutSafe(cleanOutText(o.body), 1024);
    var seen = {};
    var items = [];
    (o.rows || []).slice(0, 10).forEach(function (r) {
      var id = L.cutSafe(String((r && r.id) || '').trim(), 200);
      var title = L.cutSafe(String((r && r.title) || '').trim(), 24, { ellipsis: true });
      if (!id || !title || seen[id]) return;
      seen[id] = true;
      items.push({ id: id, title: title });
    });
    if (!items.length) throw bad('La lista necesita al menos una opción.', 'BAD_LIST');
    var button = L.cutSafe(String(o.button || 'Ver opciones').trim() || 'Ver opciones', 20);
    var c = loadMessagingContact(o.contactId);
    if (!windowOpen(c.id)) throw new HttpError(409, WINDOW_CLOSED, 'WINDOW_CLOSED');
    return deliver(c, { kind: 'list', body: text, payload: JSON.stringify({ button: button, rows: items }), fromBot: true });
  }

  function sendTemplate(o) {
    var tpl = o.template;
    var c = loadMessagingContact(o.contactId);
    if (c.optedOut) throw new HttpError(409, 'Este cliente pidió no recibir más mensajes; no se le pueden enviar plantillas.', 'OPTED_OUT');
    var open = windowOpen(c.id);
    var params = (o.bodyParams || []).map(function (p) { return L.cutSafe(String(p || '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim(), 1024); });
    var payloads = o.payloads || [];
    var shown = (tpl.buttons || []).map(function (b, index) {
      var type = String((b && b.type) || '').toUpperCase();
      var custom = typeof payloads[index] === 'string' && payloads[index] ? payloads[index] : null;
      return { index: index, type: type, text: (b && b.text) || '', payload: type === 'QUICK_REPLY' ? custom || (b && b.text) || null : null };
    });
    var bodyText = String(tpl.bodyText || '').replace(/\{\{(\d+)\}\}/g, function (m, n) { return params[Number(n) - 1] !== undefined ? params[Number(n) - 1] : m; });
    return deliver(c, {
      kind: 'template', body: L.cutSafe(bodyText, 4096) || null, payload: shown.length ? JSON.stringify({ buttons: shown }) : null,
      templateName: tpl.name, businessInitiated: !open, campaignId: o.campaignId || null,
    });
  }

  /* =======================================================================
   * Chats e historial (chats.service.js)
   * ===================================================================== */
  function phoneFields(u, phone) {
    var out = { phoneMasked: L.maskPhone(phone) };
    if (L.can(u.role, 'contacts.view_phone')) out.phone = String(phone || '').indexOf('eliminado-') === 0 ? '' : L.formatPhone(phone);
    return out;
  }
  function parseJson(text) {
    if (!text || typeof text !== 'string' || text.charAt(0) !== '{') return null;
    try { return JSON.parse(text); } catch (_) { return null; }
  }
  function sortMsgDesc(a, b) { return ms(b.createdAt) - ms(a.createdAt) || b.id - a.id; }

  function lastMessageIndex() {
    var map = {};
    db.messages.forEach(function (m) {
      var cur = map[m.contactId];
      if (!cur || ms(m.createdAt) > ms(cur.createdAt) || (ms(m.createdAt) === ms(cur.createdAt) && m.id > cur.id)) map[m.contactId] = m;
    });
    return map;
  }

  function serializeChat(u, c, v, last) {
    var preview = last && last.body ? L.cutSafe(String(last.body).replace(/\s+/g, ' '), 80, { ellipsis: true }) : '';
    return Object.assign({ contactId: c.id, contactName: c.fullName || '' }, phoneFields(u, c.phone), {
      city: c.city, stage: c.stage, stageLabel: LABELS.STAGE[c.stage] || c.stage, assignedTo: assignedRef(c),
      lastMessageAt: v ? v.lastMessageAt : null, lastMessagePreview: preview, lastDirection: last ? last.direction : null,
      unreadCount: v ? Number(v.unreadCount) || 0 : 0, windowOpen: windowOpen(c.id), windowExpiresAt: v ? v.windowExpiresAt : null,
      optedOut: Boolean(c.optedOut),
    });
  }

  function serializeChatMessage(m) {
    var camp = m.campaignId ? campaignById(m.campaignId) : null;
    var item = {
      id: m.id, direction: m.direction, kind: m.kind, body: m.body, templateName: m.templateName, status: m.status,
      statusLabel: LABELS.MESSAGE_STATUS[m.status] || m.status, errorCode: m.errorCode, errorTitle: m.errorTitle,
      fromBot: m.fromBot, sentByName: userName(m.sentBy), campaignId: m.campaignId || null, campaignName: camp ? camp.name : null,
      createdAt: m.createdAt, sentAt: m.sentAt, deliveredAt: m.deliveredAt, readAt: m.readAt,
    };
    var extra = parseJson(m.payload);
    if (m.direction === 'out' && extra) {
      if (Array.isArray(extra.rows)) item.listRows = extra.rows.map(function (x) { return { id: x.id, title: x.title }; });
      if (Array.isArray(extra.buttons)) item.buttons = extra.buttons.map(function (b) { return b.text; }).filter(Boolean);
    }
    return item;
  }

  function chatsList(req) {
    need(req, 'chats.reply');
    var u = req.user;
    var all = L.can(u.role, 'contacts.view_all');
    var scope = q1(req.query.scope);
    var sc = scope === undefined || scope === '' ? (all ? 'all' : 'mine') : scope;
    if (['mine', 'all'].indexOf(sc) < 0) throw bad('El filtro scope debe ser mine o all.', 'BAD_SCOPE');
    if (sc === 'all' && !all) throw new HttpError(403, 'No tienes permiso para ver todos los chats.', 'FORBIDDEN');
    var limitRaw = q1(req.query.limit);
    if (limitRaw !== undefined && limitRaw !== '' && !(Number.isInteger(Number(limitRaw)) && Number(limitRaw) >= 1)) {
      throw bad('El límite debe ser un número entre 1 y 100.', 'BAD_LIMIT');
    }
    var lim = parseLimit(limitRaw, 50, 100);
    var cur = parseTsCursor(q1(req.query.cursor));
    var unread = q1(req.query.unread) === 'true';
    var lastIdx = lastMessageIndex();
    var rows = [];
    Object.keys(db.conversations).forEach(function (k) {
      var v = db.conversations[k];
      var c = contactById(v.contactId);
      if (!c || c.anonymizedAt || !v.lastMessageAt) return;
      if (sc === 'mine' && c.assignedTo !== u.id) return;
      if (unread && !(v.unreadCount > 0)) return;
      var at = ms(v.lastMessageAt);
      if (cur && !(at < cur.at || (at === cur.at && c.id < cur.id))) return;
      rows.push({ c: c, v: v, at: at });
    });
    rows.sort(function (a, b) { return b.at - a.at || b.c.id - a.c.id; });
    var page = rows.slice(0, lim);
    var last = page[page.length - 1];
    return {
      items: page.map(function (r) { return serializeChat(u, r.c, r.v, lastIdx[r.c.id]); }),
      nextCursor: rows.length > lim && last ? tsCursor(last.at, last.c.id) : null,
    };
  }

  function accessibleChat(u, raw) {
    if (!/^\d{1,18}$/.test(String(raw)) || !(Number(raw) > 0)) throw notFoundError('Chat no encontrado.');
    var c = contactById(raw);
    if (!c || c.anonymizedAt) throw notFoundError('Chat no encontrado.');
    if (!L.can(u.role, 'contacts.view_all') && c.assignedTo !== u.id) throw notFoundError('Chat no encontrado.');
    return c;
  }

  function chatMessages(req, params) {
    need(req, 'chats.reply');
    var c = accessibleChat(req.user, params.id);
    var limitRaw = q1(req.query.limit);
    var lim = parseLimit(limitRaw, 50, 100);
    var cur = parseTsCursor(q1(req.query.cursor));
    var rows = db.messages.filter(function (m) {
      if (m.contactId !== c.id) return false;
      if (!cur) return true;
      var at = ms(m.createdAt);
      return at < cur.at || (at === cur.at && m.id < cur.id);
    }).sort(sortMsgDesc);
    var page = rows.slice(0, lim);
    var last = page[page.length - 1];
    var v = conversationOf(c.id);
    var lastAll = db.messages.filter(function (m) { return m.contactId === c.id; }).sort(sortMsgDesc)[0];
    var chat = serializeChat(req.user, c, v, lastAll);
    chat.lastMessagePreview = '';
    chat.lastDirection = null;
    return {
      chat: chat,
      items: page.map(serializeChatMessage),
      nextCursor: rows.length > lim && last ? tsCursor(ms(last.createdAt), last.id) : null,
    };
  }

  function chatRead(req, params) {
    need(req, 'chats.reply');
    var c = accessibleChat(req.user, params.id);
    var v = conversationOf(c.id);
    if (v && v.unreadCount > 0) {
      v.unreadCount = 0;
      v.updatedAt = iso();
      record('chat.read', { entity: 'contact', entityId: c.id });
    }
    return { ok: true };
  }

  function chatReply(req, params) {
    need(req, 'chats.reply');
    var text = plainBody(req.body).text;
    if (typeof text !== 'string' || !text.trim() || text.length > 4096) throw bad('El mensaje debe tener entre 1 y 4.096 caracteres.', 'BAD_TEXT');
    var c = accessibleChat(req.user, params.id);
    var m = sendText({ contactId: c.id, text: text, sentBy: req.user.id, fromBot: false });
    var v = conversationOf(c.id);
    if (v) { v.unreadCount = 0; v.botStep = 'listo'; v.botUpdatedAt = iso(); }
    record('chat.reply', { entity: 'contact', entityId: params.id, meta: { messageId: m.id, status: m.status } });
    return reply(201, { message: serializeChatMessage(m) });
  }

  function serializeHistory(u, m, c, full) {
    var camp = m.campaignId ? campaignById(m.campaignId) : null;
    var item = Object.assign({ id: m.id, contactId: m.contactId, contactName: c.fullName || '' }, phoneFields(u, c.phone), {
      city: c.city, direction: m.direction, kind: m.kind, body: full ? m.body : m.body ? String(m.body).slice(0, 300) : m.body,
      templateName: m.templateName, status: m.status, statusLabel: LABELS.MESSAGE_STATUS[m.status] || m.status,
      errorCode: m.errorCode, errorTitle: m.errorTitle, campaignId: m.campaignId || null, campaignName: camp ? camp.name : null,
      sentByName: userName(m.sentBy), fromBot: m.fromBot, createdAt: m.createdAt, sentAt: m.sentAt,
      deliveredAt: m.deliveredAt, readAt: m.readAt,
    });
    if (full) {
      item.payload = m.payload;
      item.businessInitiated = m.businessInitiated;
      item.failedAt = m.failedAt;
      if (L.can(u.role, 'contacts.view_phone')) item.waMessageId = m.waMessageId;
      item.sentBy = m.sentBy || null;
    }
    return item;
  }

  function badFilter(message) { return bad(message, 'BAD_FILTER'); }

  function messagesList(req) {
    need(req, 'messages.view_all', 'messages.view_own');
    var u = req.user;
    var q = {};
    ['campaignId', 'direction', 'status', 'city', 'sentBy', 'from', 'to', 'q', 'cursor', 'limit'].forEach(function (k) { q[k] = q1(req.query[k]); });
    var own = !L.can(u.role, 'messages.view_all');
    var f = {};
    if (q.campaignId !== undefined && q.campaignId !== '') {
      if (!/^\d{1,18}$/.test(q.campaignId) || !(Number(q.campaignId) > 0)) throw badFilter('La campaña no es válida.');
      f.campaignId = Number(q.campaignId);
    }
    if (q.direction !== undefined && q.direction !== '') {
      if (['in', 'out'].indexOf(q.direction) < 0) throw badFilter('La dirección debe ser in u out.');
      f.direction = q.direction;
    }
    if (q.status !== undefined && q.status !== '') {
      if (!Object.prototype.hasOwnProperty.call(LABELS.MESSAGE_STATUS, q.status)) throw badFilter('El estado no es válido.');
      f.status = q.status;
    }
    if (q.city !== undefined && q.city !== '') {
      if (q.city.length > 60) throw badFilter('La ciudad no es válida.');
      f.city = q.city.trim().toLowerCase();
    }
    if (q.sentBy !== undefined && q.sentBy !== '') {
      if (q.sentBy === 'bot') f.bot = true;
      else if (/^\d{1,18}$/.test(q.sentBy) && Number(q.sentBy) > 0) f.sentBy = Number(q.sentBy);
      else throw badFilter('El usuario no es válido.');
    }
    if (q.from !== undefined && q.from !== '') {
      if (!isRealDate(q.from)) throw badFilter('La fecha inicial no es válida.');
      f.from = L.localDateStart(q.from, tz()).getTime();
    }
    if (q.to !== undefined && q.to !== '') {
      if (!isRealDate(q.to)) throw badFilter('La fecha final no es válida.');
      f.to = L.localDateStart(q.to, tz()).getTime() + DAY;
    }
    if (q.q !== undefined && q.q !== '') {
      if (q.q.length > 80) throw badFilter('La búsqueda debe tener máximo 80 caracteres.');
      f.q = q.q.trim().toLowerCase();
    }
    var lim = parseLimit(q.limit, 50, 100);
    var cur = parseTsCursor(q.cursor);
    var contactsIdx = {};
    db.contacts.forEach(function (c) { contactsIdx[c.id] = c; });
    var rows = db.messages.filter(function (m) {
      var c = contactsIdx[m.contactId];
      if (!c || c.anonymizedAt) return false;
      if (own && c.assignedTo !== u.id) return false;
      if (f.campaignId && m.campaignId !== f.campaignId) return false;
      if (f.direction && m.direction !== f.direction) return false;
      if (f.status && m.status !== f.status) return false;
      if (f.city && String(c.city || '').toLowerCase() !== f.city) return false;
      if (f.bot && !m.fromBot) return false;
      if (f.sentBy && m.sentBy !== f.sentBy) return false;
      var at = ms(m.createdAt);
      if (f.from && at < f.from) return false;
      if (f.to && at >= f.to) return false;
      if (f.q) {
        var hay = L.can(u.role, 'contacts.view_phone')
          ? ((c.fullName || '') + ' ' + (c.city || '') + ' ' + c.phone).toLowerCase()
          : ((c.fullName || '') + ' ' + (c.city || '')).toLowerCase();
        if (hay.indexOf(f.q) < 0) return false;
      }
      if (cur && !(at < cur.at || (at === cur.at && m.id < cur.id))) return false;
      return true;
    }).sort(sortMsgDesc);
    var page = rows.slice(0, lim);
    var last = page[page.length - 1];
    return {
      items: page.map(function (m) { return serializeHistory(u, m, contactsIdx[m.contactId], false); }),
      nextCursor: rows.length > lim && last ? tsCursor(ms(last.createdAt), last.id) : null,
    };
  }

  function messageGet(req, params) {
    need(req, 'messages.view_all', 'messages.view_own');
    if (!/^\d{1,18}$/.test(String(params.id)) || !(Number(params.id) > 0)) throw notFoundError('Mensaje no encontrado.');
    var m = byId(db.messages, params.id);
    var c = m ? contactById(m.contactId) : null;
    if (!m || !c || c.anonymizedAt) throw notFoundError('Mensaje no encontrado.');
    if (!L.can(req.user.role, 'messages.view_all') && c.assignedTo !== req.user.id) throw notFoundError('Mensaje no encontrado.');
    return serializeHistory(req.user, m, c, true);
  }

  /* =======================================================================
   * Plantillas (templates.service.js)
   * ===================================================================== */
  var TEMPLATE_STATUS = {
    APPROVED: 'Aprobada', PENDING: 'En revisión', IN_APPEAL: 'En apelación', REJECTED: 'Rechazada', PAUSED: 'Pausada por Meta',
    DISABLED: 'Desactivada por Meta', LIMIT_EXCEEDED: 'Límite superado', ELIMINADA: 'Ya no existe en Meta',
  };
  var CATEGORY_LABELS = { MARKETING: 'Mercadeo', UTILITY: 'Servicio', AUTHENTICATION: 'Autenticación' };

  function usableProblem(t) {
    if (!t) return 'La plantilla elegida no existe.';
    if (t.status !== 'APPROVED') return 'La plantilla no está aprobada por Meta.';
    if (['NONE', 'TEXT', 'IMAGE'].indexOf(t.headerFormat) < 0) return 'Solo se pueden usar plantillas sin encabezado, con texto o con imagen.';
    if (t.bodyVariables > 1) return 'La plantilla tiene ' + t.bodyVariables + ' variables y solo se admite una: el nombre del cliente.';
    return null;
  }

  function templateDto(t) {
    return {
      id: t.id, name: t.name, language: t.language, category: t.category, categoryLabel: CATEGORY_LABELS[t.category] || t.category,
      status: t.status, statusLabel: TEMPLATE_STATUS[t.status] || t.status, headerFormat: t.headerFormat, bodyText: t.bodyText,
      bodyVariables: t.bodyVariables, buttons: t.buttons || [], rejectedReason: t.rejectedReason, isExample: t.isExample,
      usableForCampaigns: usableProblem(t) === null, syncedAt: t.syncedAt, createdAt: t.createdAt,
    };
  }

  function templatesQuery(query) {
    var status = q1(query.status);
    var list = db.templates.slice();
    if (status) {
      var st = String(status).toUpperCase();
      if (!TEMPLATE_STATUS[st]) throw bad('Estado de plantilla no válido.', 'BAD_STATUS');
      list = list.filter(function (t) { return t.status === st; });
    } else {
      list = list.filter(function (t) { return t.status !== 'ELIMINADA'; });
    }
    var cursor = q1(query.cursor);
    if (cursor !== undefined && cursor !== '') {
      if (!/^\d{1,15}$/.test(String(cursor))) throw bad('Cursor no válido.', 'BAD_CURSOR');
      list = list.filter(function (t) { return t.id < Number(cursor); });
    }
    list.sort(function (a, b) { return b.id - a.id; });
    var lim = Math.min(Math.max(parseInt(q1(query.limit), 10) || 100, 1), 100);
    var items = list.slice(0, lim).map(templateDto);
    return { items: items, nextCursor: list.length > lim ? String(items[items.length - 1].id) : null };
  }

  function templatesList(req) {
    need(req, 'templates.view');
    return templatesQuery(req.query);
  }

  function templatesSync(req) {
    need(req, 'templates.manage');
    var created = 0;
    D.TEMPLATES.forEach(function (ex) {
      var t = db.templates.find(function (x) { return x.name === ex.name && x.language === ex.language; });
      if (!t) {
        t = { id: nextId('templates'), metaId: null, rejectedReason: null, isExample: false, createdAt: iso() };
        db.templates.push(t);
        created += 1;
      }
      Object.assign(t, JSON.parse(JSON.stringify(ex)), { syncedAt: iso() });
    });
    var result = { mode: 'simulado', total: D.TEMPLATES.length, created: created, updated: D.TEMPLATES.length - created, removed: 0 };
    record('template.sync', { entity: 'template', meta: { mode: result.mode, total: result.total, created: result.created, removed: result.removed } });
    return Object.assign(result, { items: templatesQuery({}).items });
  }

  /* =======================================================================
   * Campañas (campaigns.service.js)
   * ===================================================================== */
  var CAMPAIGN_STATUSES = Object.keys(LABELS.CAMPAIGN_STATUS);
  var RECIPIENT_STATUSES = Object.keys(LABELS.RECIPIENT_STATUS);
  var RED_QUALITY = ['RED', 'ROJA', 'ROJO', 'FLAGGED'];
  var BLOCKED_ACCOUNT = ['marcada', 'restringida', 'deshabilitada'];
  var MAX_FLYER = 5 * 1024 * 1024;

  function campaignNotFound() { return notFoundError('No encontramos esa campaña.'); }

  function textList(value, label) {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) throw bad('El filtro de ' + label + ' debe ser una lista.', 'BAD_FILTERS');
    if (value.length > 50) throw bad('El filtro de ' + label + ' admite máximo 50 valores.', 'BAD_FILTERS');
    var out = [];
    value.forEach(function (item) {
      if (typeof item !== 'string') throw bad('Cada valor del filtro de ' + label + ' debe ser un texto.', 'BAD_FILTERS');
      var clean = item.trim();
      if (!clean) return;
      if (clean.length > 60) throw bad('Cada valor del filtro de ' + label + ' puede tener máximo 60 caracteres.', 'BAD_FILTERS');
      if (!out.some(function (o) { return o.toLowerCase() === clean.toLowerCase(); })) out.push(clean);
    });
    return out;
  }

  function parseCampaignFilters(raw) {
    var value = raw;
    if (value === undefined || value === null || value === '') value = {};
    if (typeof value === 'string') {
      if (value.length > 20000) throw bad('Los filtros son demasiado largos.', 'BAD_FILTERS');
      try { value = JSON.parse(value); } catch (_) { throw bad('Los filtros no tienen un formato válido.', 'BAD_FILTERS'); }
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad('Los filtros no tienen un formato válido.', 'BAD_FILTERS');
    if (Object.keys(value).some(function (k) { return ['cities', 'tags', 'stages'].indexOf(k) < 0; })) {
      throw bad('Solo se puede filtrar por ciudades, etiquetas y etapas.', 'BAD_FILTERS');
    }
    var cities = textList(value.cities, 'ciudades');
    var tags = textList(value.tags, 'etiquetas');
    var stagesRaw = value.stages === undefined || value.stages === null ? [] : value.stages;
    if (!Array.isArray(stagesRaw) || stagesRaw.some(function (s) { return STAGES.indexOf(s) < 0; })) throw bad('Alguna de las etapas elegidas no existe.', 'BAD_FILTERS');
    return { cities: cities, tags: tags, stages: stagesRaw.filter(function (s, i, a) { return a.indexOf(s) === i; }) };
  }

  function toInt(value) {
    if (typeof value === 'number' && Number.isInteger(value)) return value;
    if (typeof value === 'string' && /^\s*\d{1,9}\s*$/.test(value)) return parseInt(value, 10);
    return NaN;
  }

  function capLimits() {
    var limit = Number(db.settings.whatsapp_daily_limit) || 0;
    var margin = Number(db.settings.whatsapp_daily_margin) || 0;
    return { limit: limit, margin: margin, max: Math.max(0, limit - margin) };
  }
  function capError(caps) {
    if (caps.max < 1) return bad('El límite diario de WhatsApp menos el margen no deja cupo para campañas. Ajusta la configuración.', 'CAP_TOO_HIGH');
    return bad('El tope diario no puede pasar de ' + caps.max + ' mensajes. Meta solo deja escribirle primero a ' + caps.limit
      + ' personas nuevas cada 24 horas con el nivel actual de la cuenta, y dejamos ' + caps.margin + ' libres para otros mensajes del equipo.', 'CAP_TOO_HIGH');
  }

  function parseStartAt(value) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || value.length > 40) throw bad('La fecha de inicio no es válida.', 'BAD_START');
    var date;
    var local = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
    if (local) {
      var day = L.localDateStart(local[1], tz());
      var h = Number(local[2]); var m = Number(local[3]); var s = Number(local[4] || 0);
      if (!day || h > 23 || m > 59 || s > 59) throw bad('La fecha de inicio no es válida.', 'BAD_START');
      date = new Date(day.getTime() + ((h * 60 + m) * 60 + s) * 1000);
    } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})$/.test(value.trim())) {
      date = new Date(value.trim());
    } else {
      throw bad('La fecha de inicio no es válida.', 'BAD_START');
    }
    if (Number.isNaN(date.getTime())) throw bad('La fecha de inicio no es válida.', 'BAD_START');
    if (date.getTime() > nowMs() + 365 * DAY) throw bad('La fecha de inicio no puede estar a más de un año.', 'BAD_START');
    return date;
  }

  function parseCampaignInput(b) {
    var out = {};
    if (b.name !== undefined) {
      if (typeof b.name !== 'string') throw bad('El nombre de la campaña no es válido.', 'BAD_NAME');
      var name = b.name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
      if (name.length < 1 || name.length > 80) throw bad('El nombre debe tener entre 1 y 80 caracteres.', 'BAD_NAME');
      out.name = name;
    }
    if (b.templateId !== undefined) {
      var id = toInt(b.templateId);
      if (!Number.isInteger(id) || id < 1) throw bad('Elige una plantilla.', 'BAD_TEMPLATE');
      out.templateId = id;
    }
    if (b.filters !== undefined) out.filters = parseCampaignFilters(b.filters);
    if (b.dailyCap !== undefined) {
      var cap = toInt(b.dailyCap);
      if (!Number.isInteger(cap) || cap < 1) throw bad('El tope diario debe ser un número entero mayor que cero.', 'BAD_CAP');
      out.dailyCap = cap;
    }
    ['sendFromHour', 'sendToHour'].forEach(function (key) {
      if (b[key] === undefined) return;
      var hh = toInt(b[key]);
      if (!Number.isInteger(hh) || hh < 0 || hh > 24) throw bad('Las horas de envío van de 0 a 24.', 'BAD_HOURS');
      out[key] = hh;
    });
    if (b.startAt !== undefined) out.startAt = parseStartAt(b.startAt);
    return out;
  }

  async function sniffImage(file) {
    var buf = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    var png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (buf.length >= 8 && png.every(function (b, i) { return buf[i] === b; })) return 'image/png';
    return null;
  }

  function readAsDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsDataURL(blob);
    });
  }

  /**
   * Flyer: se guarda como data URL reducida (máx. 1080 px) para que quepa en
   * el navegador. El servidor real guarda los bytes y los sirve en flyerUrl.
   */
  async function parseFlyer(file) {
    if (!file || typeof file === 'string') return null;
    if (!file.size) throw bad('El flyer está vacío.', 'BAD_FLYER');
    if (file.size > MAX_FLYER) throw new HttpError(413, 'El flyer pesa más de 5 MB. Redúcelo e intenta de nuevo.', 'FLYER_TOO_LARGE');
    var mime = await sniffImage(file);
    if (!mime) throw bad('El flyer debe ser una imagen JPG o PNG.', 'BAD_FLYER');
    var url = null;
    try {
      var bmp = await createImageBitmap(file);
      var scale = Math.min(1, 1080 / Math.max(bmp.width, bmp.height));
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bmp.width * scale));
      canvas.height = Math.max(1, Math.round(bmp.height * scale));
      var g = canvas.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      if (bmp.close) bmp.close();
      url = canvas.toDataURL('image/jpeg', 0.84);
    } catch (_) {
      url = file.size < 1.5 * 1024 * 1024 ? await readAsDataUrl(file) : URL.createObjectURL(file);
    }
    return { url: url, mime: mime };
  }

  function checkCombined(state, template, caps) {
    if (!template) throw bad('La plantilla elegida no existe.', 'BAD_TEMPLATE');
    var problem = usableProblem(template);
    if (problem) throw bad(problem, 'BAD_TEMPLATE');
    if (state.dailyCap > caps.max) throw capError(caps);
    if (!(state.sendToHour > state.sendFromHour) || state.sendFromHour > 23 || state.sendToHour < 1) {
      throw bad('La hora final de envío debe ser mayor que la hora inicial.', 'BAD_HOURS');
    }
    if (template.headerFormat === 'IMAGE' && !state.hasFlyer) throw bad('Esta plantilla lleva imagen: sube el flyer (JPG o PNG, máximo 5 MB).', 'FLYER_REQUIRED');
    if (template.headerFormat !== 'IMAGE' && state.hasFlyer) throw bad('Esta plantilla no lleva imagen. Quita el flyer o elige una plantilla con imagen.', 'FLYER_NOT_ALLOWED');
  }

  function cooldownDays() {
    var days = Number(db.settings.campaign_cooldown_days);
    return Number.isInteger(days) && days >= 0 ? Math.min(days, 365) : 7;
  }

  /** Condiciones de audiencia (campaigns.service.audienceSql). */
  function audienceCheck(filters) {
    var days = cooldownDays();
    var t = nowMs();
    var cities = filters.cities.map(function (x) { return x.toLowerCase(); });
    var pendingElsewhere = {};
    db.recipients.forEach(function (r) {
      if (r.status !== 'pendiente' && r.status !== 'enviando') return;
      var camp = campaignById(r.campaignId);
      if (camp && (camp.status === 'enviando' || camp.status === 'pausada')) pendingElsewhere[r.contactId] = true;
    });
    return function (c) {
      if (cities.length && cities.indexOf(String(c.city || '').toLowerCase()) < 0) return null;
      if (filters.tags.length && !(c.tags || []).some(function (x) { return filters.tags.indexOf(x) >= 0; })) return null;
      if (filters.stages.length && filters.stages.indexOf(c.stage) < 0) return null;
      if (c.anonymizedAt) return 'anonymized';
      if (c.optedOut) return 'optedOut';
      if (!c.waOptIn) return 'noOptIn';
      if (String(c.phone).indexOf('eliminado-') === 0) return 'anonymized';
      var rested = (!c.lastCampaignAt || ms(c.lastCampaignAt) < t - days * DAY) && !pendingElsewhere[c.id];
      return rested ? 'eligible' : 'cooldown';
    };
  }

  function audienceCount(filters) {
    var check = audienceCheck(filters);
    var out = { count: 0, excluded: { optedOut: 0, noOptIn: 0, cooldown: 0, anonymized: 0 } };
    db.contacts.forEach(function (c) {
      var k = check(c);
      if (!k) return;
      if (k === 'eligible') out.count += 1;
      else out.excluded[k] += 1;
    });
    return out;
  }

  function campaignAudience(req) {
    need(req, 'campaigns.view');
    need(req, 'campaigns.manage');
    var filters = parseCampaignFilters(plainBody(req.body).filters);
    return audienceCount(filters);
  }

  function isRedQuality(account) { return RED_QUALITY.indexOf(String((account && account.quality) || '').toUpperCase()) >= 0; }
  function isBlockedAccount(account) { return BLOCKED_ACCOUNT.indexOf(String((account && account.status) || '').toLowerCase()) >= 0; }

  function campaignDto(c) {
    var t = templateById(c.templateId) || {};
    return {
      id: c.id, name: c.name, status: c.status, statusLabel: LABELS.CAMPAIGN_STATUS[c.status] || c.status, pauseReason: c.pauseReason,
      template: {
        id: t.id, name: t.name, language: t.language, category: t.category, status: t.status, statusLabel: TEMPLATE_STATUS[t.status] || t.status,
        headerFormat: t.headerFormat, bodyText: t.bodyText, bodyVariables: t.bodyVariables, buttons: t.buttons || [],
      },
      filters: c.filters || { cities: [], tags: [], stages: [] }, dailyCap: c.dailyCap, sendFromHour: c.sendFromHour, sendToHour: c.sendToHour,
      startAt: c.startAt, totalRecipients: c.totalRecipients, hasFlyer: Boolean(c.flyerUrl), flyerMime: c.flyerUrl ? c.flyerMime : null,
      flyerUrl: c.flyerUrl || null, createdBy: c.createdBy ? { id: c.createdBy, fullName: userName(c.createdBy) } : null,
      launchedAt: c.launchedAt, finishedAt: c.finishedAt, createdAt: c.createdAt, updatedAt: c.updatedAt,
    };
  }

  function todayStart() { return L.startOfDay(new Date(), tz()).getTime(); }

  function metricsFor(c) {
    var t0 = todayStart();
    var m = { total: 0, pendiente: 0, enviado: 0, entregado: 0, leido: 0, respondio: 0, fallido: 0, omitido: 0, interesados: 0, bajas: 0, sentToday: 0, estimatedDaysLeft: 0 };
    var byStatus = {};
    RECIPIENT_STATUSES.forEach(function (s) { byStatus[s] = 0; });
    db.recipients.forEach(function (r) {
      if (r.campaignId !== c.id) return;
      m.total += 1;
      byStatus[r.status] = (byStatus[r.status] || 0) + 1;
      if (r.status === 'pendiente' || r.status === 'enviando') m.pendiente += 1;
      if (['enviado', 'entregado', 'leido', 'respondio'].indexOf(r.status) >= 0) m.enviado += 1;
      if (['entregado', 'leido', 'respondio'].indexOf(r.status) >= 0) m.entregado += 1;
      if (['leido', 'respondio'].indexOf(r.status) >= 0) m.leido += 1;
      if (r.status === 'respondio') m.respondio += 1;
      if (r.status === 'fallido') m.fallido += 1;
      if (r.status === 'omitido') m.omitido += 1;
      if (r.replyPayload === 'INTERESADO') m.interesados += 1;
      if (r.replyPayload === 'BAJA') m.bajas += 1;
      if (r.sentAt && ms(r.sentAt) >= t0) m.sentToday += 1;
    });
    m.estimatedDaysLeft = m.pendiente > 0 ? Math.ceil(m.pendiente / Math.max(1, c.dailyCap)) : 0;
    return { metrics: m, byStatus: byStatus };
  }

  function campaignGetDto(c) {
    var mm = metricsFor(c);
    return Object.assign(campaignDto(c), { metrics: mm.metrics, byStatus: mm.byStatus });
  }

  function findCampaign(raw) {
    if (!/^\d{1,15}$/.test(String(raw))) throw campaignNotFound();
    var c = campaignById(raw);
    if (!c) throw campaignNotFound();
    return c;
  }

  function campaignsList(req) {
    need(req, 'campaigns.view');
    var status = q1(req.query.status);
    var list = db.campaigns.slice();
    if (status !== undefined && status !== '') {
      if (CAMPAIGN_STATUSES.indexOf(status) < 0) throw bad('Estado de campaña no válido.', 'BAD_STATUS');
      list = list.filter(function (c) { return c.status === status; });
    }
    var cursor = q1(req.query.cursor);
    if (cursor !== undefined && cursor !== '') {
      if (!/^\d{1,15}$/.test(String(cursor))) throw bad('Cursor no válido.', 'BAD_CURSOR');
      list = list.filter(function (c) { return c.id < Number(cursor); });
    }
    list.sort(function (a, b) { return b.id - a.id; });
    var lim = Math.min(Math.max(parseInt(q1(req.query.limit), 10) || 50, 1), 100);
    var page = list.slice(0, lim);
    return {
      items: page.map(function (c) { return Object.assign(campaignDto(c), { metrics: metricsFor(c).metrics }); }),
      nextCursor: list.length > lim ? String(page[page.length - 1].id) : null,
    };
  }

  function campaignGet(req, params) {
    need(req, 'campaigns.view');
    return campaignGetDto(findCampaign(params.id));
  }

  function campaignRecipients(req, params) {
    need(req, 'campaigns.view');
    var c = findCampaign(params.id);
    var status = q1(req.query.status);
    var list = db.recipients.filter(function (r) { return r.campaignId === c.id; });
    if (status !== undefined && status !== '') {
      if (RECIPIENT_STATUSES.indexOf(status) < 0) throw bad('Estado de destinatario no válido.', 'BAD_STATUS');
      list = list.filter(function (r) { return r.status === status; });
    }
    var cursor = q1(req.query.cursor);
    if (cursor !== undefined && cursor !== '') {
      if (!/^\d{1,15}$/.test(String(cursor))) throw bad('Cursor no válido.', 'BAD_CURSOR');
      list = list.filter(function (r) { return r.id > Number(cursor); });
    }
    list.sort(function (a, b) { return a.id - b.id; });
    var lim = Math.min(Math.max(parseInt(q1(req.query.limit), 10) || 50, 1), 100);
    var viewPhone = L.can(req.user.role, 'contacts.view_phone');
    var page = list.slice(0, lim).map(function (r) {
      var ct = contactById(r.contactId) || {};
      var item = {
        id: r.id, contactId: r.contactId, contactName: ct.fullName, city: ct.city, status: r.status,
        statusLabel: LABELS.RECIPIENT_STATUS[r.status] || r.status, skipReason: r.skipReason, errorCode: r.errorCode,
        errorTitle: r.errorTitle, replyPayload: r.replyPayload, sentAt: r.sentAt, updatedAt: r.updatedAt,
        phoneMasked: L.maskPhone(ct.phone),
      };
      if (viewPhone) item.phone = L.formatPhone(ct.phone);
      return item;
    });
    return { items: page, nextCursor: list.length > lim ? String(page[page.length - 1].id) : null };
  }

  function dataUrlToBlob(url) {
    var m = /^data:([^;,]+)(;base64)?,(.*)$/.exec(url);
    if (!m) return null;
    var bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: m[1] });
  }

  async function campaignFlyer(req, params) {
    need(req, 'campaigns.view');
    var c = findCampaign(params.id);
    if (!c.flyerUrl) throw notFoundError('Esta campaña no tiene flyer.');
    var blob = null;
    if (c.flyerUrl.indexOf('data:') === 0) blob = dataUrlToBlob(c.flyerUrl);
    else {
      var res = await window.fetch(new URL(c.flyerUrl, window.location.origin).href, { credentials: 'same-origin' });
      if (res.ok) blob = await res.blob();
    }
    if (!blob) throw notFoundError('Esta campaña no tiene flyer.');
    return reply(200, blob, {
      'Content-Type': c.flyerMime || blob.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=300',
      'Content-Disposition': 'inline; filename="flyer-' + c.id + '.' + (c.flyerMime === 'image/png' ? 'png' : 'jpg') + '"',
    });
  }

  async function campaignCreate(req) {
    need(req, 'campaigns.view');
    need(req, 'campaigns.manage');
    var b = req.form ? formObject(req.form) : plainBody(req.body);
    var input = parseCampaignInput(b);
    if (input.name === undefined) throw bad('Escribe un nombre para la campaña.', 'BAD_NAME');
    if (input.templateId === undefined) throw bad('Elige una plantilla.', 'BAD_TEMPLATE');
    if (input.dailyCap === undefined) throw bad('Escribe el tope diario de mensajes.', 'BAD_CAP');
    var flyer = await parseFlyer(formValue(req.form, 'flyer'));
    var state = {
      dailyCap: input.dailyCap, sendFromHour: input.sendFromHour === undefined ? 8 : input.sendFromHour,
      sendToHour: input.sendToHour === undefined ? 19 : input.sendToHour, hasFlyer: Boolean(flyer),
    };
    checkCombined(state, templateById(input.templateId), capLimits());
    var c = {
      id: nextId('campaigns'), name: input.name, templateId: input.templateId, flyerUrl: flyer ? flyer.url : null,
      flyerMime: flyer ? flyer.mime : null, filters: input.filters || { cities: [], tags: [], stages: [] }, dailyCap: state.dailyCap,
      sendFromHour: state.sendFromHour, sendToHour: state.sendToHour, startAt: iso(input.startAt ? input.startAt.getTime() : nowMs()),
      status: 'borrador', pauseReason: null, totalRecipients: 0, createdBy: req.user.id, launchedAt: null, finishedAt: null,
      createdAt: iso(), updatedAt: iso(),
    };
    db.campaigns.push(c);
    record('campaign.create', { entity: 'campaign', entityId: c.id, meta: { templateId: c.templateId, dailyCap: c.dailyCap, hasFlyer: state.hasFlyer } });
    return reply(201, campaignGetDto(c));
  }

  async function campaignUpdate(req, params) {
    need(req, 'campaigns.view');
    need(req, 'campaigns.manage');
    if (!/^\d{1,15}$/.test(String(params.id))) throw campaignNotFound();
    var b = req.form ? formObject(req.form) : plainBody(req.body);
    var input = parseCampaignInput(b);
    var removeFlyer = b.removeFlyer === true || b.removeFlyer === 'true';
    var flyer = await parseFlyer(formValue(req.form, 'flyer'));
    var c = findCampaign(params.id);
    if (c.status !== 'borrador') throw new HttpError(409, 'Solo se puede editar una campaña en borrador.', 'NOT_DRAFT');
    var state = {
      dailyCap: input.dailyCap === undefined ? c.dailyCap : input.dailyCap,
      sendFromHour: input.sendFromHour === undefined ? c.sendFromHour : input.sendFromHour,
      sendToHour: input.sendToHour === undefined ? c.sendToHour : input.sendToHour,
      hasFlyer: flyer ? true : removeFlyer ? false : Boolean(c.flyerUrl),
    };
    checkCombined(state, templateById(input.templateId === undefined ? c.templateId : input.templateId), capLimits());
    var fields = Object.keys(input);
    if (input.name !== undefined) c.name = input.name;
    if (input.templateId !== undefined) c.templateId = input.templateId;
    if (input.filters !== undefined) c.filters = input.filters;
    if (input.dailyCap !== undefined) c.dailyCap = input.dailyCap;
    if (input.sendFromHour !== undefined) c.sendFromHour = input.sendFromHour;
    if (input.sendToHour !== undefined) c.sendToHour = input.sendToHour;
    if (input.startAt !== undefined) c.startAt = iso(input.startAt ? input.startAt.getTime() : nowMs());
    if (flyer) { c.flyerUrl = flyer.url; c.flyerMime = flyer.mime; } else if (removeFlyer) { c.flyerUrl = null; c.flyerMime = null; }
    if (flyer || removeFlyer) fields.push('flyer');
    if (fields.length) {
      c.updatedAt = iso();
      record('campaign.update', { entity: 'campaign', entityId: c.id, meta: { fields: fields } });
    }
    return campaignGetDto(c);
  }

  function campaignDelete(req, params) {
    need(req, 'campaigns.view');
    need(req, 'campaigns.manage');
    var c = findCampaign(params.id);
    if (c.status !== 'borrador') throw new HttpError(409, 'Solo se puede eliminar una campaña en borrador. Si ya salió, cancélala.', 'NOT_DRAFT');
    db.campaigns = db.campaigns.filter(function (x) { return x.id !== c.id; });
    record('campaign.delete', { entity: 'campaign', entityId: c.id });
    return { ok: true };
  }

  function campaignLaunch(req, params) {
    need(req, 'campaigns.view');
    need(req, 'campaigns.manage');
    var c = findCampaign(params.id);
    if (c.status !== 'borrador') throw new HttpError(409, 'Esta campaña ya se lanzó.', 'ALREADY_LAUNCHED');
    var account = db.settings.whatsapp_account;
    if (isRedQuality(account) || isBlockedAccount(account)) {
      throw new HttpError(409, 'Meta tiene la cuenta de WhatsApp en rojo, marcada o restringida. Resuélvelo en Meta antes de lanzar campañas.', 'ACCOUNT_BLOCKED');
    }
    var code = plainBody(req.body).code;
    if (typeof code !== 'string' || !code.trim()) throw bad('Escribe el código de verificación en dos pasos para lanzar la campaña.', 'CODE_REQUIRED');
    verifyStepUp(req, code);
    checkCombined({ dailyCap: c.dailyCap, sendFromHour: c.sendFromHour, sendToHour: c.sendToHour, hasFlyer: Boolean(c.flyerUrl) }, templateById(c.templateId), capLimits());
    var check = audienceCheck(parseCampaignFilters(c.filters));
    var chosen = db.contacts.filter(function (x) { return check(x) === 'eligible'; }).sort(function (a, b) { return a.id - b.id; });
    if (!chosen.length) throw new HttpError(409, 'Ningún contacto cumple los filtros y tiene autorización para recibir la campaña.', 'NO_RECIPIENTS');
    chosen.forEach(function (x) {
      db.recipients.push({
        id: nextId('recipients'), campaignId: c.id, contactId: x.id, status: 'pendiente', messageId: null, errorCode: null,
        errorTitle: null, skipReason: null, replyPayload: null, sentAt: null, updatedAt: iso(),
      });
    });
    Object.assign(c, { status: 'enviando', totalRecipients: chosen.length, launchedAt: iso(), pauseReason: null, updatedAt: iso() });
    record('campaign.launch', { entity: 'campaign', entityId: c.id, meta: { recipients: chosen.length, templateId: c.templateId } });
    return { campaign: campaignGetDto(c), recipients: chosen.length };
  }

  function campaignPause(req, params) {
    need(req, 'campaigns.view');
    need(req, 'campaigns.manage');
    var c = findCampaign(params.id);
    if (c.status !== 'enviando') throw new HttpError(409, 'Solo se puede pausar una campaña que se está enviando.', 'NOT_SENDING');
    Object.assign(c, { status: 'pausada', pauseReason: 'Pausada por ' + String(req.user.fullName || 'gerencia').slice(0, 80) + '.', updatedAt: iso() });
    record('campaign.pause', { entity: 'campaign', entityId: c.id });
    return campaignGetDto(c);
  }

  function campaignResume(req, params) {
    need(req, 'campaigns.view');
    need(req, 'campaigns.manage');
    var c = findCampaign(params.id);
    if (c.status !== 'pausada') throw new HttpError(409, 'Solo se puede reanudar una campaña pausada.', 'NOT_PAUSED');
    var account = db.settings.whatsapp_account;
    if (isRedQuality(account)) throw new HttpError(409, 'La calidad de la cuenta de WhatsApp está en rojo. Espera a que Meta la recupere antes de reanudar campañas.', 'QUALITY_RED');
    if (isBlockedAccount(account)) throw new HttpError(409, 'Meta tiene la cuenta de WhatsApp marcada o restringida. Resuélvelo en Meta antes de reanudar campañas.', 'ACCOUNT_BLOCKED');
    var t = templateById(c.templateId);
    if (!t || t.status !== 'APPROVED') throw new HttpError(409, 'La plantilla de esta campaña ya no está aprobada por Meta.', 'TEMPLATE_NOT_APPROVED');
    Object.assign(c, { status: 'enviando', pauseReason: null, updatedAt: iso() });
    record('campaign.resume', { entity: 'campaign', entityId: c.id });
    return campaignGetDto(c);
  }

  function campaignCancel(req, params) {
    need(req, 'campaigns.view');
    need(req, 'campaigns.manage');
    var c = findCampaign(params.id);
    if (['enviando', 'pausada'].indexOf(c.status) < 0) {
      throw new HttpError(409, c.status === 'borrador' ? 'Una campaña en borrador no se cancela: elimínala.' : 'Esta campaña ya terminó.', 'NOT_CANCELLABLE');
    }
    var omitted = 0;
    db.recipients.forEach(function (r) {
      if (r.campaignId === c.id && r.status === 'pendiente') { r.status = 'omitido'; r.skipReason = 'Campaña cancelada.'; r.updatedAt = iso(); omitted += 1; }
    });
    Object.assign(c, { status: 'cancelada', finishedAt: iso(), updatedAt: iso() });
    record('campaign.cancel', { entity: 'campaign', entityId: c.id, meta: { omitted: omitted } });
    return campaignGetDto(c);
  }

  /* =======================================================================
   * Bot y webhook (bot.service.js, webhook.service.js), versión simplificada
   * ===================================================================== */
  var TEMPLATE_PAYLOADS = /^(INTERESADO|NO_POR_AHORA|BAJA)$/;

  function optOut(c, evidence, source) {
    if (!c.optedOut) {
      c.optedOut = true;
      c.optedOutAt = iso();
      c.updatedAt = iso();
      addConsent(c.id, 'whatsapp', false, source === 'meta'
        ? 'Meta informó que el cliente dejó de aceptar mensajes de marketing de Cofinal.'
        : 'El cliente pidió por WhatsApp no recibir más mensajes de campañas.', 'whatsapp', evidence, null);
    }
    if (source !== 'meta') {
      var r = latestRecipient(c.id, ['enviado', 'entregado', 'leido', 'respondio']);
      if (r) { r.status = 'respondio'; r.replyPayload = 'BAJA'; r.updatedAt = iso(); }
    }
  }

  function latestRecipient(contactId, statuses) {
    var since = nowMs() - 30 * DAY;
    var best = null;
    db.recipients.forEach(function (r) {
      if (r.contactId !== contactId || !r.sentAt || ms(r.sentAt) <= since || statuses.indexOf(r.status) < 0) return;
      if (!best || ms(r.sentAt) > ms(best.sentAt) || (ms(r.sentAt) === ms(best.sentAt) && r.id > best.id)) best = r;
    });
    return best;
  }

  /** Mensaje entrante (webhook.handleInbound). */
  function receiveInbound(input) {
    var at = nowMs();
    var c = contactByPhone(input.phone);
    var created = false;
    if (!c) {
      var name = typeof input.name === 'string' ? input.name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
      c = newContact({ phone: input.phone, fullName: name || null, origin: 'whatsapp', stage: 'base', waOptIn: false });
      created = true;
    }
    var recipient = latestRecipient(c.id, ['enviado', 'entregado', 'leido', 'respondio']);
    var m = addMessage({
      contactId: c.id, direction: 'in', kind: input.kind, body: input.body, payload: input.payload, waMessageId: 'wamid.SIMIN.' + L.uuid(),
      status: 'recibido', campaignId: recipient ? recipient.campaignId : null, sentAt: iso(at), createdAt: iso(at),
    });
    if (recipient) {
      recipient.status = 'respondio';
      // El servidor real hace COALESCE con cualquier payload (también «ciudad:0» de las listas del bot);
      // aquí solo se guardan las respuestas de la plantilla. Ver docs/API.md.
      if (input.payload && TEMPLATE_PAYLOADS.test(input.payload)) recipient.replyPayload = input.payload;
      recipient.updatedAt = iso();
    }
    var v = db.conversations[c.id];
    var expires = at + DAY;
    if (!v) {
      v = { contactId: c.id, windowExpiresAt: iso(expires), lastMessageAt: iso(at), lastInboundAt: iso(at), unreadCount: 1, botStep: 'inicio', botData: {}, botUpdatedAt: null, updatedAt: iso() };
      db.conversations[c.id] = v;
    } else {
      v.windowExpiresAt = iso(Math.max(ms(v.windowExpiresAt), expires));
      v.lastMessageAt = iso(at);
      v.lastInboundAt = iso(Math.max(ms(v.lastInboundAt), at));
      v.unreadCount = (v.unreadCount || 0) + 1;
      v.updatedAt = iso();
    }
    c.lastInboundAt = iso(Math.max(ms(c.lastInboundAt), at));
    c.updatedAt = iso();
    return { created: created, contactId: c.id, messageId: m.id, kind: input.kind, body: input.body, payload: input.payload };
  }

  /** Bot: inicio → ciudad → credito → nombre → listo (bot.service.handleInbound). */
  function botHandle(input) {
    var intent = L.detectIntent(input);
    if (intent === 'ignorar') return [];
    var s = db.settings;
    var texts = Object.assign({}, D.DEFAULT_BOT_TEXTS, s.bot_texts || {});
    var cities = (s.bot_cities || []).filter(function (x) { return typeof x === 'string' && x.trim(); });
    var credits = (s.bot_credit_types || []).filter(function (x) { return typeof x === 'string' && x.trim(); });
    var policy = typeof s.privacy_policy_url === 'string' ? s.privacy_policy_url : '';
    var inHours = L.withinHours(new Date(), s.business_hours, tz());
    var hoursTxt = L.hoursText(s.business_hours);
    var c = contactById(input.contactId);
    var v = c ? db.conversations[c.id] : null;
    if (!c || !v || c.anonymizedAt) return [];
    var data = JSON.parse(JSON.stringify(v.botData || {}));
    data.retries = data.retries || {};
    data.skipped = data.skipped || {};
    var step = v.botStep;
    var out = [];
    var say = function (key, vars) {
      out.push({ type: 'text', text: L.fill(texts[key], Object.assign({ nombre: L.botFirstName(c.fullName), politica: policy, horario: hoursTxt }, vars || {})) });
    };
    var adv = userById(c.assignedTo);
    var assigned = Boolean(adv && adv.isActive && !adv.deletedAt);
    var save = function () { v.botStep = step; v.botData = data; v.botUpdatedAt = iso(); v.updatedAt = iso(); };
    var finish = function () {
      if (c.stage === 'base') changeStage(c, 'lead', null, 'bot');
      var advisor = assignNext(c, null);
      step = 'listo';
      data.finishedAt = iso();
      if (advisor) say('asignado', { asesor: L.botFirstName(advisor.fullName) });
      else say('sin_asesor');
      if (!inHours) say('fuera_de_horario');
    };
    var askNext = function () {
      if (!c.city && !data.skipped.ciudad && cities.length) {
        step = 'ciudad';
        out.push({ type: 'list', body: texts.pregunta_ciudad, rows: L.optionRows(cities, 'ciudad') });
      } else if (!c.creditType && !data.skipped.credito && credits.length) {
        step = 'credito';
        out.push({ type: 'list', body: texts.pregunta_credito, rows: L.optionRows(credits, 'credito') });
      } else if ((!L.botFirstName(c.fullName) || (c.origin === 'whatsapp' && !data.nameConfirmed)) && !data.skipped.nombre) {
        step = 'nombre';
        say('pregunta_nombre');
      } else {
        finish();
      }
    };
    var retry = function (key) {
      data.retries[key] = (data.retries[key] || 0) + 1;
      if (data.retries[key] > 2) { data.skipped[key] = true; askNext(); }
      else if (key === 'ciudad') out.push({ type: 'list', body: texts.pregunta_ciudad, rows: L.optionRows(cities, 'ciudad') });
      else if (key === 'credito') out.push({ type: 'list', body: texts.pregunta_credito, rows: L.optionRows(credits, 'credito') });
      else say('pregunta_nombre');
    };

    if (intent === 'baja') {
      optOut(c, input.messageId ? 'mensaje:' + input.messageId : null, 'cliente');
      say('baja');
      step = 'listo';
      data.optedOutAt = iso();
      save();
      return deliverBot(c, out, texts);
    }
    if (c.optedOut && step === 'listo' && ['asesor', 'interesado'].indexOf(intent) < 0) return [];
    if (c.optedOut && step === 'listo') step = 'inicio';
    if (step === 'listo') {
      if (assigned || intent === 'no_por_ahora') return [];
      var again = assignNext(c, null);
      if (again) {
        say('asignado', { asesor: L.botFirstName(again.fullName) });
        if (!inHours) say('fuera_de_horario');
      }
      return deliverBot(c, out, texts);
    }
    if (intent === 'no_por_ahora') {
      say('no_por_ahora');
      step = 'inicio';
      data.retries = {};
      save();
      return deliverBot(c, out, texts);
    }
    if (data.avisoAt && !data.datosOk) {
      addConsent(c.id, 'datos', true, L.noticeText(texts.aviso_datos, data.avisoPolicy || policy), 'whatsapp', 'aviso:' + data.avisoAt + ';mensaje:' + (input.messageId || ''), null);
      data.datosOk = true;
    }
    if (intent === 'asesor') {
      finish();
    } else if (step === 'inicio') {
      say('saludo');
      if (c.origin === 'whatsapp' && !data.greetedAt) {
        out.push({ type: 'text', text: L.noticeText(texts.aviso_datos, policy) });
        data.avisoAt = iso();
        data.avisoPolicy = policy;
      }
      data.greetedAt = data.greetedAt || iso();
      data.retries = {};
      askNext();
    } else if (step === 'ciudad') {
      var city = L.matchOption(cities, input, 'ciudad');
      if (city) { c.city = city; c.updatedAt = iso(); askNext(); } else retry('ciudad');
    } else if (step === 'credito') {
      var credit = L.matchOption(credits, input, 'credito');
      if (credit) { c.creditType = credit; c.updatedAt = iso(); askNext(); } else retry('credito');
    } else if (step === 'nombre') {
      var name = input.kind === 'text' ? L.parseName(input.text) : null;
      if (name) { c.fullName = name; c.updatedAt = iso(); data.nameConfirmed = true; askNext(); } else retry('nombre');
    }
    save();
    return deliverBot(c, out, texts);
  }

  function deliverBot(c, actions, texts) {
    var sent = [];
    actions.forEach(function (a) {
      if (a.type === 'text' && !a.text) return;
      sent.push(a.type === 'list'
        ? sendList({ contactId: c.id, body: a.body, button: texts.boton_lista, rows: a.rows })
        : sendText({ contactId: c.id, text: a.text, fromBot: true }));
    });
    return sent;
  }

  /* ---- Simulador ---- */
  function simOptional(value, max, label) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || value.length > max) throw bad(label + ' debe ser un texto de máximo ' + max + ' caracteres.', 'BAD_INPUT');
    return value.trim() || null;
  }
  function simPhone(value) {
    var phone = typeof value === 'string' && value.length <= 30 ? L.normalizePhone(value) : null;
    if (!phone) throw bad('Escribe un celular válido, por ejemplo 300 123 4567.', 'BAD_PHONE');
    return phone;
  }

  function simulatorInbound(req) {
    need(req, 'simulator.use');
    var b = plainBody(req.body);
    var phone = simPhone(b.phone);
    var input = {
      phone: phone,
      name: simOptional(b.name, 80, 'El nombre'),
      text: simOptional(b.text, 4096, 'El mensaje'),
      buttonPayload: simOptional(b.buttonPayload, 256, 'El payload del botón'),
      buttonText: simOptional(b.buttonText, 60, 'El texto del botón'),
      listReplyId: simOptional(b.listReplyId, 200, 'La opción de la lista'),
      listReplyTitle: simOptional(b.listReplyTitle, 60, 'El título de la opción'),
    };
    if (!input.text && !input.buttonPayload && !input.buttonText && !input.listReplyId) throw bad('Escribe un mensaje o elige una opción.', 'BAD_INPUT');
    var kind;
    var body;
    var payload = null;
    if (input.listReplyId) { kind = 'interactive'; body = input.listReplyTitle || input.listReplyId; payload = input.listReplyId; }
    else if (input.buttonPayload || input.buttonText) { kind = 'button'; body = input.buttonText || input.buttonPayload; payload = input.buttonPayload || input.buttonText; }
    else { kind = 'text'; body = input.text; }
    var inbound = receiveInbound({ phone: phone, name: input.name, kind: kind, body: body, payload: payload });
    var sent = botHandle({ contactId: inbound.contactId, messageId: inbound.messageId, kind: kind, text: body, payload: payload });
    var replies = sent.map(serializeChatMessage);
    record('simulator.inbound', { entity: 'contact', entityId: inbound.contactId, meta: { messageId: inbound.messageId, replies: replies.length } });
    return reply(201, { contactId: inbound.contactId, messageId: inbound.messageId, created: inbound.created, replies: replies });
  }

  var STATUS_MAP = { sent: 'enviado', delivered: 'entregado', read: 'leido', failed: 'fallido' };
  var MESSAGE_FROM = {
    enviado: ['en_cola'], entregado: ['en_cola', 'enviado'], leido: ['en_cola', 'enviado', 'entregado'], fallido: ['en_cola', 'enviado', 'entregado'],
  };
  var RECIPIENT_FROM = {
    enviado: ['enviando'], entregado: ['enviando', 'enviado'], leido: ['enviando', 'enviado', 'entregado'], fallido: ['enviando', 'enviado', 'entregado'],
  };
  var PAUSE_CODES = {
    131048: 'Meta frenó los envíos por calidad: muchos clientes bloquearon o reportaron los mensajes (error 131048).',
    131056: 'Se enviaron demasiados mensajes seguidos al mismo número (error 131056).',
    368: 'Meta bloqueó temporalmente la cuenta por incumplir sus políticas (error 368).',
    130429: 'Se superó el límite de velocidad de envío de Meta (error 130429).',
  };

  function pauseAllCampaigns(reason, key) {
    var ids = [];
    db.campaigns.forEach(function (c) {
      if (c.status !== 'enviando') return;
      c.status = 'pausada';
      c.pauseReason = String('Pausada automáticamente. ' + reason).slice(0, 500);
      c.updatedAt = iso();
      ids.push(c.id);
    });
    if (ids.length) record('campaign.auto_pause', { userId: null, entity: 'campaign', meta: { campaignIds: ids, reason: key } });
    raiseAlert({
      level: 'critico', code: 'whatsapp_pausa', title: 'Se pausaron las campañas de WhatsApp',
      message: reason + ' Campañas pausadas: ' + ids.length + '. Revisa la cuenta en Meta antes de reanudar.', fingerprint: 'whatsapp:pausa:' + key,
    });
    return ids;
  }

  /** Estado de entrega (webhook.handleStatus). */
  function applyStatus(m, status, code, title) {
    if (MESSAGE_FROM[status].indexOf(m.status) < 0) return false;
    var t = iso();
    m.status = status;
    if (status !== 'fallido') m.sentAt = m.sentAt || t;
    if (status === 'entregado' || status === 'leido') m.deliveredAt = m.deliveredAt || t;
    if (status === 'leido') m.readAt = m.readAt || t;
    if (status === 'fallido') { m.failedAt = t; m.errorCode = code; m.errorTitle = title; }
    if (m.campaignId) {
      db.recipients.forEach(function (r) {
        if (r.campaignId !== m.campaignId || r.contactId !== m.contactId || RECIPIENT_FROM[status].indexOf(r.status) < 0) return;
        r.status = status;
        r.updatedAt = t;
        if (status !== 'fallido') r.sentAt = r.sentAt || t;
        if (status === 'fallido') { r.errorCode = code; r.errorTitle = title; }
      });
    }
    return true;
  }

  function simulatorStatus(req) {
    need(req, 'simulator.use');
    var b = plainBody(req.body);
    var wamid = simOptional(b.waMessageId, 255, 'El id del mensaje');
    if (!wamid) throw bad('Falta el id del mensaje.', 'BAD_INPUT');
    if (['delivered', 'read', 'failed'].indexOf(b.status) < 0) throw bad('El estado debe ser delivered, read o failed.', 'BAD_INPUT');
    var errorCode = null;
    if (b.status === 'failed' && b.errorCode !== undefined && b.errorCode !== null && b.errorCode !== '') {
      errorCode = Number(b.errorCode);
      if (!Number.isInteger(errorCode) || errorCode < 1 || errorCode > 9999999) throw bad('El código de error no es válido.', 'BAD_INPUT');
    }
    var m = db.messages.find(function (x) { return x.waMessageId === wamid && x.direction === 'out'; });
    if (!m) throw notFoundError('No existe un mensaje enviado con ese id.');
    var status = STATUS_MAP[b.status];
    var code = status === 'fallido' ? errorCode || 131000 : null;
    var changed = applyStatus(m, status, code, status === 'fallido' ? 'Error simulado' : null);
    if (changed && status === 'fallido' && code !== null) {
      if (PAUSE_CODES[code]) pauseAllCampaigns(PAUSE_CODES[code], 'error_' + code);
      if (code === 131050) optOut(contactById(m.contactId), 'estado:' + m.id, 'meta');
    }
    record('simulator.status', { entity: 'message', entityId: m.id, meta: { status: m.status } });
    return { messageId: m.id, status: m.status, statusLabel: LABELS.MESSAGE_STATUS[m.status], errorCode: m.errorCode, errorTitle: m.errorTitle };
  }

  function simulatorOutbox(req) {
    need(req, 'simulator.use');
    var phone = simPhone(q1(req.query.phone));
    var c = contactByPhone(phone);
    if (!c) return { contactId: null, items: [] };
    var items = db.messages.filter(function (m) { return m.contactId === c.id && m.direction === 'out'; }).sort(sortMsgDesc).slice(0, 50).reverse();
    return {
      contactId: c.id,
      items: items.map(function (m) { return Object.assign(serializeChatMessage(m), { sentByName: null, waMessageId: m.waMessageId }); }),
    };
  }

  /* ---- Tarea de campañas (jobs/campaign.job.js) ---- */
  var MAX_PER_TICK = 60;
  // En la demostración una pasada envía al menos 12 (la tarea real reparte el
  // cupo del día en los minutos que quedan y corre cada 20 s).
  var DEMO_MIN_BATCH = 12;

  function finishIfDone(c) {
    if (c.status !== 'enviando') return false;
    var open = db.recipients.some(function (r) { return r.campaignId === c.id && (r.status === 'pendiente' || r.status === 'enviando'); });
    if (open) return false;
    Object.assign(c, { status: 'terminada', finishedAt: iso(), updatedAt: iso() });
    return true;
  }

  /** Simula los avisos de Meta (entregado, leído) de los mensajes de campaña ya enviados. */
  function progressCampaignStatuses() {
    var t = nowMs();
    db.messages.forEach(function (m) {
      if (m.direction !== 'out' || m.kind !== 'template' || !m.campaignId) return;
      if (m.status === 'enviado' && t - ms(m.sentAt) > 20 * SEC && Math.random() < 0.9) applyStatus(m, 'entregado');
      else if (m.status === 'entregado' && t - ms(m.deliveredAt) > 60 * SEC && Math.random() < 0.3) applyStatus(m, 'leido');
    });
  }

  function campaignTick() {
    var nowD = new Date();
    var t = nowD.getTime();
    var s = db.settings;
    var limit = Number(s.whatsapp_daily_limit) || 0;
    var margin = Number(s.whatsapp_daily_margin) || 0;
    var summary = { sent: 0, skipped: 0, failed: 0, requeued: 0, finished: [], paused: [], stopped: null };
    progressCampaignStatuses();
    var camps = db.campaigns.filter(function (c) { return c.status === 'enviando' && ms(c.startAt) <= t; })
      .sort(function (a, b) { return ms(a.startAt) - ms(b.startAt) || a.id - b.id; });
    var account = s.whatsapp_account || {};
    if (camps.length && (isRedQuality(account) || isBlockedAccount(account))) {
      camps.forEach(function (c) {
        Object.assign(c, { status: 'pausada', pauseReason: 'Meta tiene la cuenta de WhatsApp en rojo, marcada o restringida. Resuélvelo en Meta antes de reanudar.', updatedAt: iso() });
        summary.paused.push(c.id);
      });
      raiseAlert({ level: 'critico', code: 'campanas_pausadas', title: 'Se pausaron todas las campañas por el estado de la cuenta de WhatsApp', message: 'Cuenta en rojo, marcada o restringida.', fingerprint: 'campanas_pausadas:cuenta' });
      summary.stopped = 'cuenta';
      return summary;
    }
    var lm = L.localHourMinute(nowD, tz());
    var minuteOfDay = lm.hour * 60 + lm.minute;
    var t0 = L.startOfDay(nowD, tz()).getTime();
    var legalWindow = L.marketingWindow(nowD, tz());
    summary.legalWindow = legalWindow;
    camps.forEach(function (c) {
      if (finishIfDone(c)) { summary.finished.push(c.id); return; }
      if (!legalWindow) return;
      var from = Math.max(c.sendFromHour * 60, legalWindow.from);
      var to = Math.min(c.sendToHour * 60, legalWindow.to);
      if (minuteOfDay < from || minuteOfDay >= to) return;
      var tpl = templateById(c.templateId);
      var problem = usableProblem(tpl);
      if (problem) {
        Object.assign(c, { status: 'pausada', pauseReason: 'No se puede enviar la plantilla «' + (tpl ? tpl.name : '') + '»: ' + problem + ' Revísala antes de reanudar.', updatedAt: iso() });
        raiseAlert({ level: 'aviso', code: 'plantilla_no_usable', title: 'Se pausó una campaña porque su plantilla ya no se puede usar', message: c.pauseReason, fingerprint: 'plantilla_no_usable:' + c.templateId });
        summary.paused.push(c.id);
        return;
      }
      if (tpl.headerFormat === 'IMAGE' && !c.flyerUrl) {
        Object.assign(c, { status: 'pausada', pauseReason: 'No se pudo subir el flyer a Meta. Revisa la imagen (JPG o PNG, máximo 5 MB) y reanuda.', updatedAt: iso() });
        raiseAlert({ level: 'aviso', code: 'flyer_fallido', title: 'Se pausó una campaña porque Meta no recibió el flyer', message: c.pauseReason, fingerprint: 'flyer_fallido:' + c.id });
        summary.paused.push(c.id);
        return;
      }
      var mine = db.recipients.filter(function (r) { return r.campaignId === c.id; });
      var usedToday = mine.filter(function (r) { return (r.sentAt && ms(r.sentAt) >= t0) || r.status === 'enviando'; }).length;
      var business = {};
      db.messages.forEach(function (m) {
        if (m.businessInitiated && m.direction === 'out' && ms(m.createdAt) > t - DAY && !(m.status === 'fallido' && !m.waMessageId)) business[m.contactId] = true;
      });
      var capLeft = c.dailyCap - usedToday;
      var globalLeft = limit - margin - Object.keys(business).length;
      var allowance = Math.min(capLeft, globalLeft);
      if (allowance <= 0) return;
      var minutesLeft = to - minuteOfDay;
      var batch = Math.min(MAX_PER_TICK, allowance, Math.max(DEMO_MIN_BATCH, Math.ceil(allowance / Math.max(1, minutesLeft))));
      var payloads = L.payloadsFor(tpl.buttons);
      mine.filter(function (r) { return r.status === 'pendiente'; }).sort(function (a, b) { return a.id - b.id; }).slice(0, batch).forEach(function (r) {
        var ct = contactById(r.contactId);
        var skip = !ct ? 'El contacto ya no existe.' : ct.anonymizedAt ? 'Contacto eliminado.' : ct.optedOut ? 'Pidió no recibir más mensajes.' : !ct.waOptIn ? 'No tiene autorización para WhatsApp.' : null;
        if (skip) { r.status = 'omitido'; r.skipReason = skip; r.updatedAt = iso(); summary.skipped += 1; return; }
        var m = sendTemplate({
          contactId: ct.id, template: tpl, bodyParams: tpl.bodyVariables === 1 ? [L.templateFirstName(ct.fullName)] : [],
          campaignId: c.id, payloads: payloads,
        });
        r.status = 'enviado';
        r.messageId = m.id;
        r.sentAt = m.sentAt;
        r.updatedAt = m.sentAt;
        r.errorCode = null;
        r.errorTitle = null;
        summary.sent += 1;
      });
      if (finishIfDone(c)) summary.finished.push(c.id);
    });
    return summary;
  }

  function simulatorTick(req) {
    need(req, 'simulator.use');
    var summary = campaignTick();
    record('simulator.campaign_tick', { entity: 'campaign' });
    return { ok: true, summary: summary };
  }

  /* =======================================================================
   * Tablero (dashboard.service.js)
   * ===================================================================== */
  var OPEN_STAGES = ['base', 'lead', 'prospecto'];

  function funnelOf(filter) {
    var out = {};
    STAGES.forEach(function (s) { out[s] = 0; });
    db.contacts.forEach(function (c) { if (!c.anonymizedAt && filter(c) && c.stage in out) out[c.stage] += 1; });
    return out;
  }

  function dashboard(req) {
    need(req, 'dashboard.view');
    var u = req.user;
    var unreadOf = function (userId) {
      var n = 0;
      Object.keys(db.conversations).forEach(function (k) {
        var v = db.conversations[k];
        var c = contactById(v.contactId);
        if (c && c.assignedTo === userId && v.unreadCount > 0 && !c.anonymizedAt) n += 1;
      });
      return n;
    };
    if (!viewsAll(u)) {
      var mine = db.contacts.filter(function (c) { return c.assignedTo === u.id && !c.anonymizedAt; })
        .sort(function (a, b) { return (ms(b.assignedAt) - ms(a.assignedAt)) || b.id - a.id; });
      return {
        role: u.role,
        funnel: funnelOf(function (c) { return c.assignedTo === u.id; }),
        recentLeads: mine.slice(0, 10).map(dashSummary),
        unreadChats: unreadOf(u.id),
      };
    }
    var t = nowMs();
    var zone = tz();
    var today = L.startOfDay(new Date(t), zone).getTime();
    var p = L.partsIn(new Date(t), zone);
    var tomorrow = today + DAY;
    var month = L.localDateStart(p.year + '-' + L.pad(p.month) + '-01', zone).getTime();
    var activeIds = {};
    db.campaigns.forEach(function (c) {
      if (c.launchedAt && ms(c.launchedAt) < tomorrow && (!c.finishedAt || ms(c.finishedAt) >= today)) activeIds[c.id] = true;
    });
    var sent = 0; var delivered = 0; var read = 0; var replies = 0;
    db.recipients.forEach(function (r) {
      if (!activeIds[r.campaignId] || !r.sentAt) return;
      var at = ms(r.sentAt);
      if (at < today || at >= tomorrow) return;
      sent += 1;
      if (['entregado', 'leido', 'respondio'].indexOf(r.status) >= 0) delivered += 1;
      if (['leido', 'respondio'].indexOf(r.status) >= 0) read += 1;
      if (r.status === 'respondio') replies += 1;
    });
    var business = {};
    db.messages.forEach(function (m) { if (m.businessInitiated && ms(m.createdAt) > t - DAY && ms(m.createdAt) <= t) business[m.contactId] = true; });
    var leads = {};
    db.stageEvents.forEach(function (e) { var at = ms(e.createdAt); if (e.to === 'lead' && at >= today && at < tomorrow) leads[e.contactId] = true; });
    var campaigns = db.campaigns.filter(function (c) {
      return c.status === 'enviando' || c.status === 'pausada' || ((c.status === 'terminada' || c.status === 'cancelada') && c.finishedAt && ms(c.finishedAt) >= today && ms(c.finishedAt) < tomorrow);
    }).sort(function (a, b) { return b.id - a.id; }).slice(0, 20).map(function (c) {
      var mine = db.recipients.filter(function (r) { return r.campaignId === c.id; });
      return {
        id: c.id, name: c.name, status: c.status, statusLabel: LABELS.CAMPAIGN_STATUS[c.status] || c.status, total: c.totalRecipients,
        sent: mine.filter(function (r) { return r.sentAt; }).length,
        pending: mine.filter(function (r) { return r.status === 'pendiente' || r.status === 'enviando'; }).length,
        sentToday: mine.filter(function (r) { return r.sentAt && ms(r.sentAt) >= today && ms(r.sentAt) < tomorrow; }).length,
        dailyCap: c.dailyCap,
      };
    });
    var advisors = db.users.filter(function (x) { return x.role === 'asesor' && x.isActive && !x.deletedAt; })
      .sort(function (a, b) { return a.rrOrder - b.rrOrder || a.id - b.id; }).slice(0, 100).map(function (a) {
        var inMonth = function (e) { var at = ms(e.createdAt); return at >= month && at < tomorrow; };
        var distinct = function (list) { var o = {}; list.forEach(function (e) { o[e.contactId] = true; }); return Object.keys(o).length; };
        var stageMonth = function (stage) {
          return distinct(db.stageEvents.filter(function (e) {
            var c = contactById(e.contactId);
            return e.to === stage && inMonth(e) && c && c.assignedTo === a.id;
          }));
        };
        return {
          id: a.id, fullName: a.fullName, receivesLeads: a.receivesLeads,
          openLeads: db.contacts.filter(function (c) { return c.assignedTo === a.id && OPEN_STAGES.indexOf(c.stage) >= 0 && !c.anonymizedAt; }).length,
          leadsMonth: distinct(db.assignmentEvents.filter(function (e) { return e.toUser === a.id && inMonth(e); })),
          prospectosMonth: stageMonth('prospecto'),
          aprobadosMonth: stageMonth('aprobado'),
          unread: unreadOf(a.id),
        };
      });
    return {
      role: u.role,
      funnel: funnelOf(function () { return true; }),
      today: {
        campaignSent: sent, businessInitiated24h: Object.keys(business).length, dailyLimit: db.settings.whatsapp_daily_limit,
        dailyMargin: db.settings.whatsapp_daily_margin, delivered: delivered, read: read, replies: replies, newLeads: Object.keys(leads).length,
      },
      campaigns: campaigns,
      advisors: advisors,
      whatsappAccount: db.settings.whatsapp_account,
      whatsappMode: 'simulado',
      alertsOpen: db.alerts.filter(function (x) { return !x.resolvedAt; }).length,
      devicesPending: db.devices.filter(function (d) { var du = userById(d.userId); return d.status === 'pendiente' && du && du.isActive && !du.deletedAt; }).length,
    };
  }

  /* =======================================================================
   * Usuarios (users.service.js)
   * ===================================================================== */
  var TEMP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var CONTROL_RE = /[\u0000-\u001f\u007f]/;

  function temporaryPassword() {
    for (;;) {
      var bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      var value = Array.prototype.map.call(bytes, function (b) { return TEMP_ALPHABET[b % TEMP_ALPHABET.length]; }).join('');
      if (/[A-Z]/.test(value) && /[a-z]/.test(value) && /[2-9]/.test(value)) return value;
    }
  }
  function parseUserId(raw) {
    if (!/^[1-9]\d{0,14}$/.test(String(raw || ''))) throw notFoundError('Usuario no encontrado.');
    return Number(raw);
  }
  function cleanUserName(value) {
    if (typeof value !== 'string') throw bad('Escribe el nombre completo.');
    var name = value.trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 120 || CONTROL_RE.test(name)) throw bad('El nombre debe tener entre 2 y 120 caracteres.');
    return name;
  }
  function cleanEmail(value) {
    if (typeof value !== 'string') throw bad('Escribe un correo válido.');
    var email = value.trim().toLowerCase();
    if (email.length > 200 || !EMAIL_RE.test(email) || CONTROL_RE.test(email)) throw bad('Escribe un correo válido.');
    return email;
  }
  function cleanRole(value) {
    if (typeof value !== 'string' || L.ROLES.indexOf(value) < 0) throw bad('El rol no es válido.');
    return value;
  }
  function cleanBool(value, label) {
    if (typeof value !== 'boolean') throw bad('El campo ' + label + ' debe ser sí o no.');
    return value;
  }
  function requireStepUp(req, code) {
    if (typeof code !== 'string' || !code.trim()) throw bad('Escribe el código de verificación de 2 pasos.', 'STEP_UP_REQUIRED');
    verifyStepUp(req, code);
  }
  function selfError(message) { return bad(message, 'SELF_ACTION'); }

  function mapUser(u) {
    return {
      id: u.id, fullName: u.fullName, email: u.email, role: u.role, roleLabel: L.ROLE_LABELS[u.role] || u.role, isActive: u.isActive,
      receivesLeads: u.receivesLeads, rrOrder: u.rrOrder, totpEnabled: u.totpEnabled, mustChangePassword: u.mustChangePassword,
      lastLoginAt: u.lastLoginAt, createdAt: u.createdAt,
      devices: {
        approved: db.devices.filter(function (d) { return d.userId === u.id && d.status === 'aprobado'; }).length,
        pending: db.devices.filter(function (d) { return d.userId === u.id && d.status === 'pendiente'; }).length,
      },
      openLeads: db.contacts.filter(function (c) { return c.assignedTo === u.id && OPEN_STAGES.indexOf(c.stage) >= 0 && !c.anonymizedAt; }).length,
    };
  }
  function liveUser(id) {
    var u = userById(id);
    if (!u || u.deletedAt) throw notFoundError('Usuario no encontrado.');
    return u;
  }
  function activeAdmins() { return db.users.filter(function (x) { return x.role === 'super_admin' && x.isActive && !x.deletedAt; }); }
  function releaseOpenContacts(userId, byUser) {
    var n = 0;
    db.contacts.filter(function (c) { return c.assignedTo === userId && OPEN_STAGES.indexOf(c.stage) >= 0 && !c.anonymizedAt; })
      .sort(function (a, b) { return a.id - b.id; }).forEach(function (c) { if (reassign(c, null, byUser).changed) n += 1; });
    return n;
  }

  function usersList(req) {
    need(req, 'users.view');
    var cursor = q1(req.query.cursor);
    var after = cursor === undefined || cursor === '' ? null : parseUserId(cursor);
    var lim = Math.min(Math.max(parseInt(q1(req.query.limit), 10) || 100, 1), 100);
    var rows = db.users.filter(function (u) { return !u.deletedAt && (after === null || u.id > after); }).sort(function (a, b) { return a.id - b.id; });
    var items = rows.slice(0, lim).map(mapUser);
    return { items: items, nextCursor: rows.length > lim ? String(items[items.length - 1].id) : null };
  }

  function userCreate(req) {
    need(req, 'users.manage');
    var body = plainBody(req.body);
    rejectUnknown(body, ['fullName', 'email', 'role', 'code']);
    var fullName = cleanUserName(body.fullName);
    var email = cleanEmail(body.email);
    var role = cleanRole(body.role);
    if (db.users.some(function (u) { return !u.deletedAt && u.email.toLowerCase() === email; })) throw new HttpError(409, 'Ya existe un usuario con ese correo.', 'EMAIL_TAKEN');
    if (role === 'super_admin') requireStepUp(req, body.code);
    var maxOrder = db.users.filter(function (u) { return !u.deletedAt; }).reduce(function (m, u) { return Math.max(m, u.rrOrder); }, 0);
    var u = {
      id: nextId('users'), email: email, fullName: fullName, role: role, isActive: true, receivesLeads: true, rrOrder: maxOrder + 1,
      totpEnabled: false, mustChangePassword: true, lastLoginAt: null, createdAt: iso(), updatedAt: iso(), deletedAt: null, sessionVersion: 1,
    };
    db.users.push(u);
    record('user.created', { entity: 'user', entityId: u.id, meta: { fields: ['fullName', 'email', 'role'] } });
    if (role === 'super_admin') record('user.super_admin_granted', { entity: 'user', entityId: u.id });
    return reply(201, { user: mapUser(u), temporaryPassword: temporaryPassword() });
  }

  function userUpdate(req, params) {
    need(req, 'users.manage');
    var targetId = parseUserId(params.id);
    var body = plainBody(req.body);
    rejectUnknown(body, ['fullName', 'role', 'isActive', 'receivesLeads', 'rrOrder', 'releaseLeads', 'code']);
    var input = {};
    if (body.fullName !== undefined) input.fullName = cleanUserName(body.fullName);
    if (body.role !== undefined) input.role = cleanRole(body.role);
    if (body.isActive !== undefined) input.isActive = cleanBool(body.isActive, 'activo');
    if (body.receivesLeads !== undefined) input.receivesLeads = cleanBool(body.receivesLeads, 'recibe leads');
    if (body.rrOrder !== undefined) {
      if (!Number.isInteger(body.rrOrder) || body.rrOrder < 0 || body.rrOrder > 100000) throw bad('El orden del turno debe ser un número entero entre 0 y 100.000.');
      input.rrOrder = body.rrOrder;
    }
    if (body.releaseLeads !== undefined) input.releaseLeads = cleanBool(body.releaseLeads, 'liberar leads');
    if (!Object.keys(input).length) throw bad('No hay cambios para guardar.');
    var self = targetId === req.user.id;
    if (self && input.isActive === false) throw selfError('No puedes desactivar tu propia cuenta.');
    if (self && input.role !== undefined && input.role !== req.user.role) throw selfError('No puedes cambiar tu propio rol.');
    var target = liveUser(targetId);
    if (input.role === 'super_admin' && target.role !== 'super_admin') requireStepUp(req, body.code);
    var fields = [];
    if (input.fullName !== undefined && input.fullName !== target.fullName) fields.push('fullName');
    if (input.role !== undefined && input.role !== target.role) fields.push('role');
    if (input.isActive !== undefined && input.isActive !== target.isActive) fields.push('isActive');
    if (input.receivesLeads !== undefined && input.receivesLeads !== target.receivesLeads) fields.push('receivesLeads');
    if (input.rrOrder !== undefined && input.rrOrder !== target.rrOrder) fields.push('rrOrder');
    var wasActiveAdmin = target.role === 'super_admin' && target.isActive;
    var losesAdmin = wasActiveAdmin && (fields.indexOf('role') >= 0 || (fields.indexOf('isActive') >= 0 && !input.isActive));
    if (losesAdmin && activeAdmins().filter(function (a) { return a.id !== target.id; }).length === 0) {
      throw new HttpError(409, 'Debe quedar al menos un super administrador activo.', 'LAST_ADMIN');
    }
    var revokes = fields.indexOf('role') >= 0 || (fields.indexOf('isActive') >= 0 && !input.isActive);
    fields.forEach(function (f) { target[f] = input[f]; });
    if (fields.length) { if (revokes) target.sessionVersion += 1; target.updatedAt = iso(); }
    var released = input.releaseLeads ? releaseOpenContacts(targetId, req.user.id) : 0;
    if (fields.length || released) {
      var meta = { fields: fields };
      if (input.releaseLeads) meta.released = released;
      record('user.updated', { entity: 'user', entityId: targetId, meta: meta });
    }
    if (fields.indexOf('role') >= 0 && input.role === 'super_admin') record('user.super_admin_granted', { entity: 'user', entityId: targetId });
    return { user: mapUser(target), changed: fields, released: released };
  }

  function loadTarget(req, raw, selfMessage) {
    var id = parseUserId(raw);
    if (id === req.user.id) throw selfError(selfMessage);
    return liveUser(id);
  }

  function userResetPassword(req, params) {
    need(req, 'users.manage');
    var t = loadTarget(req, params.id, 'Para cambiar tu propia contraseña usa la opción de tu perfil.');
    t.mustChangePassword = true;
    t.sessionVersion += 1;
    t.updatedAt = iso();
    record('user.password_reset', { entity: 'user', entityId: t.id });
    return { temporaryPassword: temporaryPassword() };
  }

  function userReset2fa(req, params) {
    need(req, 'users.manage');
    var t = loadTarget(req, params.id, 'No puedes reiniciar tu propia verificación en 2 pasos.');
    requireStepUp(req, plainBody(req.body).code);
    t.totpEnabled = false;
    t.totpSecret = null;
    t.sessionVersion += 1;
    t.updatedAt = iso();
    record('user.2fa_reset', { entity: 'user', entityId: t.id });
    return { ok: true };
  }

  function userForceLogout(req, params) {
    need(req, 'users.manage');
    var t = loadTarget(req, params.id, 'Para cerrar tu sesión usa el botón Salir.');
    t.sessionVersion += 1;
    t.updatedAt = iso();
    record('user.force_logout', { entity: 'user', entityId: t.id });
    return { ok: true };
  }

  function userDelete(req, params) {
    need(req, 'users.manage');
    var id = parseUserId(params.id);
    if (id === req.user.id) throw selfError('No puedes eliminar tu propia cuenta.');
    var t = liveUser(id);
    if (t.role === 'super_admin' && t.isActive && activeAdmins().filter(function (a) { return a.id !== t.id; }).length === 0) {
      throw new HttpError(409, 'Debe quedar al menos un super administrador activo.', 'LAST_ADMIN');
    }
    var released = releaseOpenContacts(id, req.user.id);
    Object.assign(t, {
      deletedAt: iso(), isActive: false, receivesLeads: false, email: t.email + '__del_' + t.id, totpEnabled: false,
      sessionVersion: t.sessionVersion + 1, updatedAt: iso(),
    });
    var revoked = 0;
    db.devices.forEach(function (d) { if (d.userId === id && d.status !== 'revocado') { d.status = 'revocado'; revoked += 1; } });
    record('user.deleted', { entity: 'user', entityId: id, meta: { released: released, devicesRevoked: revoked } });
    return { ok: true, released: released };
  }

  /* =======================================================================
   * Equipos (devices.service.js)
   * ===================================================================== */
  function mapDevice(d) {
    var u = userById(d.userId) || {};
    return {
      id: d.id, userId: d.userId, userName: u.fullName, userActive: u.isActive, label: d.label, status: d.status,
      statusLabel: LABELS.DEVICE_STATUS[d.status] || d.status, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt, lastIp: d.lastIp,
      approvedByName: userName(d.approvedBy), approvedAt: d.approvedAt,
      current: Boolean(db.session && db.session.deviceId === d.id),
    };
  }
  function parseDeviceId(raw) {
    if (!/^[1-9]\d{0,14}$/.test(String(raw || ''))) throw notFoundError('Equipo no encontrado.');
    return Number(raw);
  }

  function devicesList(req) {
    need(req, 'devices.manage');
    var status = q1(req.query.status);
    var filter = status === undefined || status === '' ? 'todos' : status;
    if (['pendiente', 'aprobado', 'revocado', 'todos'].indexOf(filter) < 0) throw bad('El filtro de estado no es válido.');
    var cursor = q1(req.query.cursor);
    var before = cursor === undefined || cursor === '' ? null : parseDeviceId(cursor);
    var lim = Math.min(Math.max(parseInt(q1(req.query.limit), 10) || 100, 1), 100);
    var rows = db.devices.filter(function (d) {
      var u = userById(d.userId);
      return u && !u.deletedAt && (filter === 'todos' || d.status === filter) && (before === null || d.id < before);
    }).sort(function (a, b) { return b.id - a.id; });
    var items = rows.slice(0, lim).map(mapDevice);
    return { items: items, nextCursor: rows.length > lim ? String(items[items.length - 1].id) : null };
  }

  function approveDevice(d, byUser) {
    d.status = 'aprobado';
    d.approvedBy = byUser;
    d.approvedAt = iso();
  }

  function deviceApprove(req, params) {
    need(req, 'devices.manage');
    var id = parseDeviceId(params.id);
    var d = deviceById(id);
    var u = d ? userById(d.userId) : null;
    if (!d || !u || u.deletedAt) throw notFoundError('Equipo no encontrado.');
    if (!u.isActive) throw new HttpError(409, 'El usuario de este equipo está desactivado. Actívalo primero.', 'USER_INACTIVE');
    if (d.status === 'aprobado') throw new HttpError(409, 'Este equipo ya está aprobado.', 'BAD_STATUS');
    approveDevice(d, req.user.id);
    record('device.approved', { entity: 'device', entityId: id, meta: { userId: d.userId } });
    return { ok: true, id: id, userId: d.userId };
  }

  function deviceRevoke(req, params) {
    need(req, 'devices.manage');
    var id = parseDeviceId(params.id);
    if (db.session && db.session.deviceId === id) throw bad('No puedes bloquear el equipo desde el que estás conectado.', 'SELF_ACTION');
    var d = deviceById(id);
    var u = d ? userById(d.userId) : null;
    if (!d || !u || u.deletedAt) throw notFoundError('Equipo no encontrado.');
    if (d.status === 'revocado') throw new HttpError(409, 'Este equipo ya está bloqueado.', 'BAD_STATUS');
    d.status = 'revocado';
    record('device.revoked', { entity: 'device', entityId: id, meta: { userId: d.userId } });
    return { ok: true, id: id, userId: d.userId };
  }

  /* =======================================================================
   * Ajustes (routes/admin/settings.routes.js)
   * ===================================================================== */
  var EDITABLE = ['whatsapp_daily_limit', 'whatsapp_daily_margin', 'campaign_cooldown_days', 'business_hours', 'bot_cities', 'bot_credit_types', 'bot_texts', 'privacy_policy_url'];
  var READ_ONLY = ['report_timezone', 'round_robin_last_user', 'whatsapp_account'];
  var HIDDEN = ['round_robin_last_user', 'whatsapp_account'];
  var SETTING_LABELS = {
    whatsapp_daily_limit: 'El límite diario', whatsapp_daily_margin: 'El margen diario', campaign_cooldown_days: 'La espera entre campañas',
    bot_cities: 'Las ciudades', bot_credit_types: 'Los tipos de crédito',
  };
  var PLACEHOLDER_RE = /\{([^{}]*)\}/g;
  var BOT_TEXT_KEYS = Object.keys(D.DEFAULT_BOT_TEXTS);
  var BOT_PLACEHOLDERS = {};
  BOT_TEXT_KEYS.forEach(function (k) {
    var found = [];
    String(D.DEFAULT_BOT_TEXTS[k]).replace(PLACEHOLDER_RE, function (m, name) { if (found.indexOf('{' + name + '}') < 0) found.push('{' + name + '}'); return m; });
    BOT_PLACEHOLDERS[k] = found;
  });
  var TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  var TEXT_CONTROL_RE = /[\u0000-\u0009\u000b-\u001f\u007f]/;

  function invalidSetting(message) { return bad(message, 'INVALID_SETTING'); }
  function settingInt(key, value, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw invalidSetting(SETTING_LABELS[key] + ' debe ser un número entero entre ' + min.toLocaleString('es-CO') + ' y ' + max.toLocaleString('es-CO') + '.');
    }
    return value;
  }
  function hhmm(v) { if (v === '24:00') return 1440; var p = v.split(':').map(Number); return p[0] * 60 + p[1]; }
  function businessHours(value) {
    var msg = 'El horario no es válido: elige al menos un día y una hora de inicio menor que la de cierre.';
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidSetting(msg);
    if (Object.keys(value).some(function (k) { return ['days', 'from', 'to'].indexOf(k) < 0; })) throw invalidSetting(msg);
    var days = value.days;
    if (!Array.isArray(days) || days.length < 1 || days.length > 7) throw invalidSetting(msg);
    if (days.some(function (d) { return !Number.isInteger(d) || d < 0 || d > 6; }) || days.some(function (d, i) { return days.indexOf(d) !== i; })) throw invalidSetting(msg);
    if (typeof value.from !== 'string' || !TIME_RE.test(value.from)) throw invalidSetting(msg);
    if (typeof value.to !== 'string' || !(TIME_RE.test(value.to) || value.to === '24:00')) throw invalidSetting(msg);
    if (hhmm(value.from) >= hhmm(value.to)) throw invalidSetting(msg);
    return { days: days.slice().sort(function (a, b) { return a - b; }), from: value.from, to: value.to };
  }
  function settingTextList(key, value) {
    var msg = SETTING_LABELS[key] + ' deben ser entre 1 y 10 opciones distintas de máximo 24 caracteres.';
    if (!Array.isArray(value) || value.length < 1 || value.length > 10) throw invalidSetting(msg);
    var out = [];
    var seen = {};
    value.forEach(function (item) {
      if (typeof item !== 'string') throw invalidSetting(msg);
      var text = item.trim().replace(/\s+/g, ' ');
      if (!text || text.length > 24 || CONTROL_RE.test(text)) throw invalidSetting(msg);
      var norm = text.toLocaleLowerCase('es');
      if (seen[norm]) throw invalidSetting(msg);
      seen[norm] = true;
      out.push(text);
    });
    return out;
  }
  function botTexts(value, current) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length) throw invalidSetting('Los textos del bot no son válidos.');
    var out = Object.assign({}, D.DEFAULT_BOT_TEXTS, current || {});
    var changed = [];
    Object.keys(value).forEach(function (k) {
      var raw = value[k];
      if (BOT_TEXT_KEYS.indexOf(k) < 0) throw invalidSetting('Uno de los textos del bot no existe.');
      if (typeof raw !== 'string') throw invalidSetting('El texto «' + k + '» no es válido.');
      var text = raw.replace(/\r\n?/g, '\n').trim();
      var max = k === 'boton_lista' ? 20 : 1000;
      if (!text || text.length > max) throw invalidSetting('El texto «' + k + '» debe tener entre 1 y ' + max.toLocaleString('es-CO') + ' caracteres.');
      if (TEXT_CONTROL_RE.test(text)) throw invalidSetting('El texto «' + k + '» tiene caracteres no permitidos.');
      var allowed = BOT_PLACEHOLDERS[k];
      var used = [];
      text.replace(PLACEHOLDER_RE, function (m, name) { used.push('{' + name + '}'); return m; });
      var extra = used.find(function (p) { return allowed.indexOf(p) < 0; });
      if (extra) throw invalidSetting(allowed.length ? 'El texto «' + k + '» solo admite ' + allowed.join(', ') + '.' : 'El texto «' + k + '» no admite variables entre llaves.');
      var missing = allowed.filter(function (p) { return used.indexOf(p) < 0; });
      if (missing.length) throw invalidSetting('El texto «' + k + '» debe incluir ' + missing.join(', ') + '.');
      if (out[k] !== text) changed.push(k);
      out[k] = text;
    });
    return { value: out, changed: changed };
  }
  function privacyUrl(value) {
    var msg = 'El enlace de la política de datos debe empezar por https:// (o quedar vacío).';
    if (typeof value !== 'string') throw invalidSetting(msg);
    var text = value.trim();
    if (!text) return '';
    if (text.length > 500 || /\s/.test(text)) throw invalidSetting(msg);
    var url;
    try { url = new URL(text); } catch (_) { throw invalidSetting(msg); }
    if (url.protocol !== 'https:' || url.username || url.password || url.hostname.indexOf('.') < 0) throw invalidSetting(msg);
    return text;
  }
  function settingsSnapshot() {
    var values = {};
    Object.keys(db.settings).forEach(function (k) { if (HIDDEN.indexOf(k) < 0) values[k] = db.settings[k]; });
    return { values: JSON.parse(JSON.stringify(values)), whatsappAccount: db.settings.whatsapp_account, whatsappMode: 'simulado', editableKeys: EDITABLE };
  }
  function settingsGet(req) {
    need(req, 'settings.view');
    return settingsSnapshot();
  }
  function settingsPut(req) {
    need(req, 'settings.manage');
    var body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length) throw bad('No hay ajustes para guardar.');
    Object.keys(body).forEach(function (key) {
      if (READ_ONLY.indexOf(key) >= 0) throw bad('Ese ajuste no se puede cambiar desde aquí.', 'READ_ONLY_SETTING');
      if (EDITABLE.indexOf(key) < 0) throw bad('Hay un ajuste que no existe.', 'UNKNOWN_SETTING');
    });
    var current = db.settings;
    var next = {};
    var botChanged = [];
    if ('whatsapp_daily_limit' in body) next.whatsapp_daily_limit = settingInt('whatsapp_daily_limit', body.whatsapp_daily_limit, 1, 1000000);
    if ('whatsapp_daily_margin' in body) next.whatsapp_daily_margin = settingInt('whatsapp_daily_margin', body.whatsapp_daily_margin, 0, 1000000);
    if ('campaign_cooldown_days' in body) next.campaign_cooldown_days = settingInt('campaign_cooldown_days', body.campaign_cooldown_days, 0, 60);
    if ('business_hours' in body) next.business_hours = businessHours(body.business_hours);
    if ('bot_cities' in body) next.bot_cities = settingTextList('bot_cities', body.bot_cities);
    if ('bot_credit_types' in body) next.bot_credit_types = settingTextList('bot_credit_types', body.bot_credit_types);
    if ('bot_texts' in body) { var r = botTexts(body.bot_texts, current.bot_texts); next.bot_texts = r.value; botChanged = r.changed; }
    if ('privacy_policy_url' in body) next.privacy_policy_url = privacyUrl(body.privacy_policy_url);
    var limit = 'whatsapp_daily_limit' in next ? next.whatsapp_daily_limit : Number(current.whatsapp_daily_limit);
    var margin = 'whatsapp_daily_margin' in next ? next.whatsapp_daily_margin : Number(current.whatsapp_daily_margin);
    if (margin * 2 > limit) throw invalidSetting('El margen diario debe estar entre 0 y la mitad del límite (' + Math.floor(limit / 2).toLocaleString('es-CO') + ').');
    var keys = Object.keys(next).filter(function (k) { return JSON.stringify(next[k]) !== JSON.stringify(current[k]); });
    keys.forEach(function (k) { db.settings[k] = next[k]; });
    if (keys.length) {
      var meta = { keys: keys };
      if (keys.indexOf('bot_texts') >= 0) meta.botTexts = botChanged;
      record('settings.updated', { entity: 'settings', meta: meta });
    }
    return Object.assign(settingsSnapshot(), { changed: keys });
  }

  /* =======================================================================
   * Registro y alertas (routes/admin/audit.routes.js, alerts.routes.js)
   * ===================================================================== */
  function auditList(req) {
    need(req, 'audit.view');
    var q = req.query;
    var str = function (v) { v = q1(v); return typeof v === 'string' && v !== '' ? v : undefined; };
    var userId = str(q.userId);
    if (userId !== undefined && !/^[1-9]\d{0,14}$/.test(userId)) throw bad('El usuario del filtro no es válido.');
    var action = str(q.action);
    if (action !== undefined && !/^[a-z0-9_.]{1,60}$/.test(action)) throw bad('La acción del filtro no es válida.');
    var entity = str(q.entity);
    if (entity !== undefined && !/^[a-z0-9_]{1,40}$/.test(entity)) throw bad('El tipo de registro del filtro no es válido.');
    var entityId = str(q.entityId);
    if (entityId !== undefined && !/^[A-Za-z0-9_-]{1,40}$/.test(entityId)) throw bad('El id del filtro no es válido.');
    var from = str(q.from);
    var to = str(q.to);
    if ((from !== undefined && !isRealDate(from)) || (to !== undefined && !isRealDate(to))) throw bad('Las fechas deben tener el formato AAAA-MM-DD.');
    if (from !== undefined && to !== undefined && from > to) throw bad('La fecha inicial no puede ser mayor que la final.');
    var fromMs = from !== undefined ? L.localDateStart(from, tz()).getTime() : null;
    var toMs = to !== undefined ? L.localDateStart(to, tz()).getTime() + DAY : null;
    var cursor = str(q.cursor);
    if (cursor !== undefined && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z_[1-9]\d{0,17}$/.test(cursor)) throw bad('El cursor no es válido.');
    var cur = cursor ? parseTsCursor(cursor) : null;
    var limit = str(q.limit);
    var lim = 50;
    if (limit !== undefined) {
      var n = Number(limit);
      if (!Number.isInteger(n) || n < 1 || n > 200) throw bad('El límite debe estar entre 1 y 200.');
      lim = n;
    }
    var rows = db.audit.filter(function (a) {
      var at = ms(a.createdAt);
      if (userId !== undefined && a.userId !== Number(userId)) return false;
      if (action !== undefined && a.action.indexOf(action) !== 0) return false;
      if (entity !== undefined && a.entity !== entity) return false;
      if (entityId !== undefined && a.entityId !== entityId) return false;
      if (fromMs !== null && at < fromMs) return false;
      if (toMs !== null && at >= toMs) return false;
      if (cur && !(at < cur.at || (at === cur.at && a.id < cur.id))) return false;
      return true;
    }).sort(function (a, b) { return ms(b.createdAt) - ms(a.createdAt) || b.id - a.id; });
    var page = rows.slice(0, lim);
    var last = page[page.length - 1];
    return {
      items: page.map(function (a) {
        return {
          id: a.id, action: a.action, entity: a.entity, entityId: a.entityId, userId: a.userId, userName: userName(a.userId),
          ip: a.ip, deviceId: a.deviceId, meta: a.meta || {}, createdAt: a.createdAt,
        };
      }),
      nextCursor: rows.length > lim && last ? tsCursor(ms(last.createdAt), last.id) : null,
    };
  }

  var LEVEL_LABELS = { info: 'Información', aviso: 'Aviso', critico: 'Crítico' };
  function alertsList(req) {
    need(req, 'alerts.view');
    var raw = q1(req.query.open);
    if (raw !== undefined && raw !== 'true' && raw !== 'false') throw bad('El filtro open debe ser true o false.');
    var open = raw !== 'false';
    var rows = db.alerts.filter(function (a) { return !open || !a.resolvedAt; })
      .sort(function (a, b) { return ((b.level === 'critico') - (a.level === 'critico')) || ms(b.lastAt) - ms(a.lastAt); }).slice(0, 100);
    return {
      items: rows.map(function (a) {
        return {
          id: a.id, level: a.level, levelLabel: LEVEL_LABELS[a.level] || a.level, code: a.code, title: a.title, message: a.message,
          count: a.count, firstAt: a.firstAt, lastAt: a.lastAt, resolvedAt: a.resolvedAt,
        };
      }),
      nextCursor: null,
    };
  }
  function alertResolve(req, params) {
    need(req, 'alerts.view');
    if (!/^[1-9]\d{0,14}$/.test(String(params.id))) throw notFoundError('Alerta no encontrada.');
    var a = byId(db.alerts, params.id);
    if (!a || a.resolvedAt) throw notFoundError('La alerta no existe o ya estaba resuelta.');
    a.resolvedAt = iso();
    a.resolvedBy = req.user.id;
    record('alert.resolved', { entity: 'alert', entityId: a.id });
    return { ok: true };
  }

  /* =======================================================================
   * Inicio de sesión (auth.service.js)
   * ===================================================================== */
  function sessionUserForLogin(email) {
    var target = email === ALIAS_NEW_DEVICE ? ALIAS_USER_EMAIL : email;
    return db.users.find(function (u) { return !u.deletedAt && u.email.toLowerCase() === target; }) || null;
  }

  /** Equipo de este navegador para el usuario (la cookie del servidor real). */
  function ensureDevice(user, forceNew) {
    var label = L.deviceLabel(navigator.userAgent);
    if (forceNew) {
      db.devices = db.devices.filter(function (d) { return !(d.userId === user.id && d.aliasDevice); });
    } else {
      var known = db.deviceKeys[user.id] ? deviceById(db.deviceKeys[user.id]) : null;
      if (known && known.userId === user.id) { known.lastIp = OFFICE_IP; return known; }
    }
    var demoAccount = DEMO_ACCOUNTS.indexOf(user.email) >= 0 && !forceNew;
    if (demoAccount) {
      // Las cuentas de la demostración «ya habían entrado» desde un equipo así.
      var same = db.devices.find(function (x) { return x.userId === user.id && x.label === label && x.status === 'aprobado' && !x.aliasDevice; });
      if (same) { db.deviceKeys[user.id] = same.id; same.lastIp = OFFICE_IP; return same; }
    }
    var d = {
      id: nextId('devices'), userId: user.id, label: label, status: demoAccount ? 'aprobado' : 'pendiente',
      approvedBy: demoAccount ? 1 : null, approvedAt: demoAccount ? iso(nowMs() - 21 * DAY) : null,
      lastSeenAt: null, lastIp: OFFICE_IP, createdAt: iso(demoAccount ? nowMs() - 21 * DAY : nowMs()),
    };
    if (forceNew) d.aliasDevice = true;
    db.devices.push(d);
    if (!forceNew) db.deviceKeys[user.id] = d.id;
    return d;
  }

  function authLogin(req) {
    var b = plainBody(req.body);
    var email = String(b.email || '').trim().toLowerCase();
    var password = b.password;
    if (!email || !password || String(password).length > 128 || email.length > 200) throw bad('Escribe tu correo y tu contraseña.');
    var u = sessionUserForLogin(email);
    if (!u || String(password).length < 10 || !u.isActive) {
      record('auth.login_failed', { userId: u ? u.id : null, entity: 'user', entityId: u ? u.id : null, meta: { reason: !u ? 'usuario_desconocido' : !u.isActive ? 'inactivo' : 'clave' } });
      throw new HttpError(401, 'Correo o contraseña incorrectos.', 'BAD_CREDENTIALS');
    }
    var d = ensureDevice(u, email === ALIAS_NEW_DEVICE);
    db.session = {
      userId: u.id, role: u.role, sessionVersion: u.sessionVersion, stage: 'password', created: nowMs(), last: nowMs(),
      csrf: L.randomToken(24), deviceId: d.id, pendingSince: null,
    };
    return { next: u.totpEnabled ? 'verify_2fa' : 'setup_2fa', csrf: db.session.csrf };
  }

  function pendingUser() {
    var s = db.session;
    if (!s || !s.userId || ['password', 'device_pending'].indexOf(s.stage) < 0) throw new HttpError(401, 'Vuelve a iniciar sesión.', 'NO_SESSION');
    if (nowMs() - s.created > PENDING_MAX_MS) { destroySession(); throw new HttpError(401, 'Pasó demasiado tiempo. Vuelve a iniciar sesión.', 'SESSION_EXPIRED'); }
    var u = userById(s.userId);
    if (!u || !u.isActive || u.deletedAt || u.sessionVersion !== s.sessionVersion) { destroySession(); throw new HttpError(401, 'Vuelve a iniciar sesión.', 'SESSION_REVOKED'); }
    return u;
  }

  function deviceGate(u) {
    var s = db.session;
    var d = deviceById(s.deviceId);
    if (!d || d.userId !== u.id || d.status === 'revocado') {
      record('auth.device_blocked', { userId: u.id, entity: 'device', entityId: s.deviceId });
      destroySession();
      throw new HttpError(403, 'Este equipo fue bloqueado. Habla con gerencia.', 'DEVICE_REVOKED');
    }
    if (d.status === 'aprobado') {
      s.stage = 'full';
      s.last = nowMs();
      u.lastLoginAt = iso();
      d.lastSeenAt = iso();
      d.lastIp = OFFICE_IP;
      record('auth.login', { entity: 'user', entityId: u.id });
      return { next: 'done', csrf: s.csrf };
    }
    if (s.stage !== 'device_pending') {
      s.stage = 'device_pending';
      s.pendingSince = nowMs();
      record('device.pending', { entity: 'device', entityId: d.id });
    }
    return { next: 'device_pending', csrf: s.csrf };
  }

  /** En la demostración gerencia «aprueba» el equipo nuevo a los 15 segundos. */
  function autoApproveDevice() {
    var s = db && db.session;
    if (!s || s.stage !== 'device_pending' || !s.pendingSince) return;
    if (nowMs() - s.pendingSince < DEVICE_AUTO_APPROVE_MS) return;
    var d = deviceById(s.deviceId);
    if (!d || d.status !== 'pendiente') return;
    approveDevice(d, 1);
    record('device.approved', { userId: 1, entity: 'device', entityId: d.id, meta: { userId: d.userId } });
  }

  function auth2faSetup() {
    var u = pendingUser();
    if (db.session.stage !== 'password') throw new HttpError(409, 'Este paso ya está hecho.', 'BAD_STAGE');
    if (u.totpEnabled) throw new HttpError(409, 'La verificación en dos pasos ya está activa.', 'TOTP_ALREADY');
    if (!u.totpSecret) {
      var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
      var bytes = new Uint8Array(32);
      window.crypto.getRandomValues(bytes);
      u.totpSecret = Array.prototype.map.call(bytes, function (x) { return alphabet[x % 32]; }).join('');
    }
    return {
      otpauthUrl: 'otpauth://totp/Cofinal:' + encodeURIComponent(u.email) + '?secret=' + u.totpSecret + '&issuer=Cofinal',
      qr: null,
      secret: u.totpSecret,
    };
  }

  function auth2faVerify(req) {
    var u = pendingUser();
    if (db.session.stage !== 'password') throw new HttpError(409, 'Este paso ya está hecho.', 'BAD_STAGE');
    var code = String(plainBody(req.body).code || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) {
      record('auth.2fa_failed', { userId: u.id, entity: 'user', entityId: u.id });
      throw new HttpError(401, 'El código no es correcto o ya se usó. Espera el siguiente.', 'BAD_CODE');
    }
    if (!u.totpEnabled) {
      u.totpEnabled = true;
      record('auth.2fa_enabled', { userId: u.id, entity: 'user', entityId: u.id });
    }
    return deviceGate(u);
  }

  function authDeviceContinue() {
    var u = pendingUser();
    if (db.session.stage !== 'device_pending') throw new HttpError(409, 'Este paso no aplica.', 'BAD_STAGE');
    return deviceGate(u);
  }

  function authLogout() {
    if (db.session && db.session.userId) record('auth.logout', { entity: 'user', entityId: db.session.userId });
    destroySession();
    return { ok: true };
  }

  function authSession(req) {
    var s = db.session;
    var base = { appName: 'Cofinal · Plataforma WhatsApp', whatsappMode: 'simulado' };
    if (!s || !s.userId || !s.stage) return Object.assign(base, { stage: null });
    if (s.stage !== 'full') {
      var u0 = userById(s.userId);
      var nextStep = s.stage === 'device_pending' ? 'device_pending' : u0 && u0.totpEnabled ? 'verify_2fa' : 'setup_2fa';
      return Object.assign(base, { stage: s.stage, next: nextStep, csrf: s.csrf });
    }
    var u = requireAuth(req);
    return Object.assign(base, {
      stage: 'full', csrf: s.csrf, idleMinutes: Math.round(IDLE_MS / MIN),
      user: { id: u.id, fullName: u.fullName, email: u.email, role: u.role, roleLabel: L.ROLE_LABELS[u.role] || u.role, permissions: L.permissionsFor(u.role), mustChangePassword: u.mustChangePassword },
    });
  }

  function validatePassword(value, email) {
    var v = String(value || '');
    if (v.length < 10) throw bad('La contraseña debe tener al menos 10 caracteres.', 'WEAK_PASSWORD');
    if (v.length > 128) throw bad('La contraseña es demasiado larga.', 'WEAK_PASSWORD');
    var local = String(email || '').trim().toLowerCase().split('@')[0];
    if (local && local.length >= 4 && v.toLowerCase().indexOf(local) >= 0) throw bad('La contraseña no puede contener tu correo.', 'WEAK_PASSWORD');
    if (/^(.)\1+$/.test(v) || /^(0123456789|1234567890|contraseña|password)/i.test(v)) throw bad('Esa contraseña es muy fácil de adivinar.', 'WEAK_PASSWORD');
  }

  function authPassword(req) {
    var b = plainBody(req.body);
    var u = userById(req.user.id);
    // La demostración no guarda contraseñas: la actual vale si tiene 10 caracteres o más.
    if (String(b.current || '').length < 10) throw bad('La contraseña actual no es correcta.', 'BAD_CREDENTIALS');
    validatePassword(b.next, u.email);
    if (String(b.next) === String(b.current)) throw bad('La nueva contraseña debe ser distinta.', 'WEAK_PASSWORD');
    u.mustChangePassword = false;
    u.sessionVersion += 1;
    u.updatedAt = iso();
    db.session.sessionVersion = u.sessionVersion;
    record('auth.password_changed', { entity: 'user', entityId: u.id });
    return { ok: true };
  }

  /* =======================================================================
   * Rutas
   * ===================================================================== */
  var ROUTES = [];
  function route(method, pattern, handler, opts) {
    var keys = [];
    var re = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, function (m, k) { keys.push(k); return '([^/]+)'; }) + '/?$');
    ROUTES.push({ method: method, re: re, keys: keys, handler: handler, auth: !(opts && opts.public) });
  }

  route('POST', '/api/auth/login', authLogin, { public: true });
  route('POST', '/api/auth/2fa/setup', auth2faSetup, { public: true });
  route('POST', '/api/auth/2fa/verify', auth2faVerify, { public: true });
  route('POST', '/api/auth/device/continue', authDeviceContinue, { public: true });
  route('POST', '/api/auth/logout', authLogout, { public: true });
  route('GET', '/api/auth/session', authSession, { public: true });
  route('POST', '/api/auth/password', authPassword);

  route('GET', '/api/dashboard', dashboard);

  route('GET', '/api/contacts', contactsList);
  route('GET', '/api/contacts/filters', contactsFilters);
  route('GET', '/api/contacts/imports', importsList);
  route('GET', '/api/contacts/imports/:id', importGet);
  route('POST', '/api/contacts/import', contactsImport);
  route('POST', '/api/contacts/export', contactsExport);
  route('POST', '/api/contacts', contactCreate);
  route('GET', '/api/contacts/:id', contactDetail);
  route('PATCH', '/api/contacts/:id', contactUpdate);
  route('DELETE', '/api/contacts/:id', contactAnonymize);

  route('GET', '/api/chats', chatsList);
  route('GET', '/api/chats/:id/messages', chatMessages);
  route('POST', '/api/chats/:id/read', chatRead);
  route('POST', '/api/chats/:id/messages', chatReply);

  route('GET', '/api/messages', messagesList);
  route('GET', '/api/messages/:id', messageGet);

  route('GET', '/api/templates', templatesList);
  route('POST', '/api/templates/sync', templatesSync);

  route('GET', '/api/campaigns', campaignsList);
  route('POST', '/api/campaigns/audience', campaignAudience);
  route('POST', '/api/campaigns', campaignCreate);
  route('GET', '/api/campaigns/:id', campaignGet);
  route('GET', '/api/campaigns/:id/recipients', campaignRecipients);
  route('GET', '/api/campaigns/:id/flyer', campaignFlyer);
  route('PATCH', '/api/campaigns/:id', campaignUpdate);
  route('DELETE', '/api/campaigns/:id', campaignDelete);
  route('POST', '/api/campaigns/:id/launch', campaignLaunch);
  route('POST', '/api/campaigns/:id/pause', campaignPause);
  route('POST', '/api/campaigns/:id/resume', campaignResume);
  route('POST', '/api/campaigns/:id/cancel', campaignCancel);

  route('POST', '/api/simulator/inbound', simulatorInbound);
  route('POST', '/api/simulator/status', simulatorStatus);
  route('GET', '/api/simulator/outbox', simulatorOutbox);
  route('POST', '/api/simulator/campaign-tick', simulatorTick);

  route('GET', '/api/admin/users', usersList);
  route('POST', '/api/admin/users', userCreate);
  route('PATCH', '/api/admin/users/:id', userUpdate);
  route('POST', '/api/admin/users/:id/reset-password', userResetPassword);
  route('POST', '/api/admin/users/:id/reset-2fa', userReset2fa);
  route('POST', '/api/admin/users/:id/force-logout', userForceLogout);
  route('DELETE', '/api/admin/users/:id', userDelete);

  route('GET', '/api/admin/devices', devicesList);
  route('POST', '/api/admin/devices/:id/approve', deviceApprove);
  route('POST', '/api/admin/devices/:id/revoke', deviceRevoke);

  route('GET', '/api/admin/settings', settingsGet);
  route('PUT', '/api/admin/settings', settingsPut);

  route('GET', '/api/admin/audit', auditList);

  route('GET', '/api/admin/alerts', alertsList);
  route('POST', '/api/admin/alerts/:id/resolve', alertResolve);

  async function handle(req) {
    load();
    advanceImports();
    autoApproveDevice();
    for (var i = 0; i < ROUTES.length; i++) {
      var r = ROUTES[i];
      if (r.method !== req.method) continue;
      var m = r.re.exec(req.path);
      if (!m) continue;
      var params = {};
      r.keys.forEach(function (k, idx) { params[k] = decodeURIComponent(m[idx + 1]); });
      if (r.auth) requireAuth(req);
      var out = await r.handler(req, params);
      if (out && out.__reply) return out;
      return { status: 200, body: out, headers: {} };
    }
    console.warn('[demo] Ruta sin simular:', req.method, req.path);
    throw notFoundError('No encontrado');
  }

  /* =======================================================================
   * Transporte: imita fetch() y devuelve un Response de verdad
   * ===================================================================== */
  function wait(msDelay, signal) {
    return new Promise(function (resolve, reject) {
      if (signal && signal.aborted) { reject(new DOMException('Petición cancelada', 'AbortError')); return; }
      var t = setTimeout(function () {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, msDelay);
      function onAbort() { clearTimeout(t); reject(new DOMException('Petición cancelada', 'AbortError')); }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  function toResponse(r) {
    var headers = new Headers(r.headers || {});
    if (typeof Blob !== 'undefined' && r.body instanceof Blob) {
      if (!headers.has('Content-Type')) headers.set('Content-Type', r.body.type || 'application/octet-stream');
      return new Response(r.body, { status: r.status, headers: headers });
    }
    headers.set('Content-Type', 'application/json; charset=utf-8');
    return new Response(JSON.stringify(r.body === undefined ? null : r.body), { status: r.status, headers: headers });
  }

  async function mockFetch(input, init) {
    var opts = init || {};
    var url = new URL(typeof input === 'string' ? input : input.url, window.location.origin);
    var method = String(opts.method || 'GET').toUpperCase();
    // Latencia de red simulada para que se vean los estados de carga.
    await wait(150 + Math.floor(Math.random() * 200), opts.signal);
    var query = {};
    url.searchParams.forEach(function (v, k) {
      if (Object.prototype.hasOwnProperty.call(query, k)) query[k] = [].concat(query[k], v);
      else query[k] = v;
    });
    var req = { method: method, path: url.pathname, query: query, body: undefined, form: null, user: null };
    var result;
    try {
      if (typeof FormData !== 'undefined' && opts.body instanceof FormData) req.form = opts.body;
      else if (typeof opts.body === 'string' && opts.body) {
        try { req.body = JSON.parse(opts.body); } catch (_) { throw bad('La petición no tiene un formato válido.'); }
      }
      result = await handle(req);
    } catch (err) {
      if (err instanceof HttpError) {
        var headers = {};
        if (err.retryAfter) headers['Retry-After'] = String(err.retryAfter);
        result = { status: err.status, body: Object.assign({ error: err.message, code: err.code }, err.extra || {}), headers: headers };
      } else {
        console.error('[demo] Falla en el servidor simulado:', method, url.pathname, err);
        result = { status: 500, body: { error: 'Error interno del servidor. Ya se avisó al administrador.' }, headers: {} };
      }
    }
    persist();
    if (opts.signal && opts.signal.aborted) throw new DOMException('Petición cancelada', 'AbortError');
    return toResponse(result);
  }

  /* =======================================================================
   * Aviso de cuentas de demostración en la tarjeta de inicio de sesión
   * ===================================================================== */
  var LOGIN_SHORTCUTS = [
    { email: 'gerencia@cofinal.co', name: 'Gerencia', role: 'Ve todo el panel' },
    { email: 'asesora@cofinal.co', name: 'Andrea Muñoz', role: 'Asesora: solo sus clientes y chats' },
    { email: 'equipo-nuevo@cofinal.co', name: 'Equipo nuevo', role: 'Muestra la aprobación de un equipo' },
  ];
  var DEMO_PASSWORD = 'demo-cofinal';
  var DEMO_CODE = '123456';

  /** Escribe en un campo como si lo hubiera hecho la persona (dispara sus eventos). */
  function typeInto(input, value) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /**
   * Aviso de la demostración en la tarjeta de inicio de sesión. Cambia según el paso:
   * con correo y contraseña muestra las cuentas (un toque las llena); con el código,
   * un botón que pone uno de prueba y sigue solo.
   */
  function demoHint() {
    var card = document.querySelector('.login-card');
    var stepEl = document.getElementById('step');
    if (!card || !stepEl || !window.ui || card.querySelector('.login-demo')) return;
    var h = ui.h;
    var box = h('div', { class: 'note note--plain login-demo', role: 'note', hidden: true });
    card.appendChild(box);
    var mode = null;

    function accountsView(emailInput) {
      var form = emailInput.form;
      var passwordInput = form ? form.querySelector('input[type="password"]') : null;
      return h('div', { class: 'login-demo__body' },
        h('p', { class: 'login-demo__title', text: 'Cuentas de prueba' }),
        h('p', { text: 'Toca una para llenar el correo y la contraseña.' }),
        h('div', { class: 'login-demo__accounts' }, LOGIN_SHORTCUTS.map(function (acc) {
          return h('button', {
            type: 'button',
            class: 'login-demo__account',
            aria: { label: 'Usar la cuenta de ' + acc.name + ' (' + acc.email + ')' },
            onClick: function () {
              typeInto(emailInput, acc.email);
              if (passwordInput) typeInto(passwordInput, DEMO_PASSWORD);
              var submit = form ? form.querySelector('button[type="submit"]') : null;
              if (submit) submit.focus();
            },
          },
          h('span', { class: 'login-demo__name', text: acc.name }),
          h('span', { class: 'login-demo__email', text: acc.email }),
          h('span', { class: 'login-demo__role', text: acc.role }));
        })));
    }

    function codeView(codeInput) {
      return h('div', { class: 'login-demo__body' },
        h('p', { class: 'login-demo__title', text: 'Código de prueba' }),
        h('p', { text: 'Sirve cualquier número de 6 dígitos.' }),
        h('div', { class: 'login-demo__accounts' },
          h('button', {
            type: 'button',
            class: 'btn btn--sm login-demo__code',
            onClick: function () { typeInto(codeInput, DEMO_CODE); },
          }, 'Usar ' + DEMO_CODE)));
    }

    function update() {
      var emailInput = stepEl.querySelector('input[type="email"]');
      var codeInput = stepEl.querySelector('input[name="code"]');
      var next = emailInput ? 'cuentas' : codeInput ? 'codigo' : 'nada';
      if (next === mode) return;
      mode = next;
      ui.clear(box);
      box.hidden = next === 'nada';
      if (next === 'nada') return;
      if (ui.icon) box.appendChild(ui.icon('info'));
      box.appendChild(next === 'cuentas' ? accountsView(emailInput) : codeView(codeInput));
    }

    new MutationObserver(update).observe(stepEl, { childList: true, subtree: true });
    update();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demoHint);
  else demoHint();

  window.cofinalMock = {
    fetch: mockFetch,
    reset: reset,
    /** Solo para pruebas en consola: la base actual. */
    db: function () { return load(); },
  };
})();
