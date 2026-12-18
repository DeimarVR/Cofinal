/*
 * Cofinal · mock/lib.js
 * Utilidades del servidor simulado que corre en el navegador (solo para la
 * demostración sin backend). Son copias fieles de backend/src/lib:
 *   time.js (zona America/Bogota), legal.js (Ley 2300), phone.js, labels.js,
 *   permissions.js y los limpiadores de texto de contacts.service.js.
 * Expone window.cofinalMockLib. Lo usan mock/data.js y mock/router.js.
 */
(function () {
  'use strict';

  var TZ = 'America/Bogota';
  var DAY_MS = 86400000;

  /* ---- time.js ------------------------------------------------------------ */
  var partsFmt = {};
  function partsIn(date, timeZone) {
    var tz = timeZone || TZ;
    if (!partsFmt[tz]) {
      partsFmt[tz] = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short',
      });
    }
    var out = {};
    partsFmt[tz].formatToParts(date instanceof Date ? date : new Date(date)).forEach(function (p) { out[p.type] = p.value; });
    var weekdays = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return {
      year: Number(out.year), month: Number(out.month), day: Number(out.day),
      hour: Number(out.hour) % 24, minute: Number(out.minute), second: Number(out.second),
      weekday: weekdays[out.weekday],
    };
  }

  function offsetMinutes(date, timeZone) {
    var d = date instanceof Date ? date : new Date(date);
    var p = partsIn(d, timeZone);
    var asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return Math.round((asUtc - d.getTime()) / 60000);
  }

  /** Inicio del día local (00:00) que contiene a date, como Date. */
  function startOfDay(date, timeZone) {
    var p = partsIn(date, timeZone);
    var guess = new Date(Date.UTC(p.year, p.month - 1, p.day));
    return new Date(guess.getTime() - offsetMinutes(guess, timeZone) * 60000);
  }

  /** 'YYYY-MM-DD' local → Date del inicio de ese día. */
  function localDateStart(isoDate, timeZone) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''));
    if (!m) return null;
    var guess = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return new Date(guess.getTime() - offsetMinutes(guess, timeZone) * 60000);
  }

  function localHourMinute(date, timeZone) {
    var p = partsIn(date, timeZone);
    return { hour: p.hour, minute: p.minute, weekday: p.weekday };
  }

  /** ¿Está la fecha dentro del horario { days, from: 'HH:MM', to: 'HH:MM' }? */
  function withinHours(date, hours, timeZone) {
    if (!hours) return true;
    var lm = localHourMinute(date, timeZone);
    if (Array.isArray(hours.days) && hours.days.indexOf(lm.weekday) < 0) return false;
    var now = lm.hour * 60 + lm.minute;
    var f = String(hours.from || '00:00').split(':').map(Number);
    var t = String(hours.to || '24:00').split(':').map(Number);
    return now >= f[0] * 60 + f[1] && now < t[0] * 60 + t[1];
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  /** 'YYYY-MM-DD' de la fecha en la zona dada. */
  function localDate(date, timeZone) {
    var p = partsIn(date, timeZone);
    return p.year + '-' + pad(p.month) + '-' + pad(p.day);
  }

  /* ---- legal.js (Ley 2300 de 2023) ---------------------------------------- */
  var WINDOWS = {
    1: { from: 7 * 60, to: 19 * 60 },
    2: { from: 7 * 60, to: 19 * 60 },
    3: { from: 7 * 60, to: 19 * 60 },
    4: { from: 7 * 60, to: 19 * 60 },
    5: { from: 7 * 60, to: 19 * 60 },
    6: { from: 8 * 60, to: 15 * 60 },
  };

  function isoUtc(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function addDays(date, days) { return new Date(date.getTime() + days * DAY_MS); }

  /** Domingo de Pascua (algoritmo gregoriano anónimo), en UTC. */
  function easter(year) {
    var a = year % 19; var b = Math.floor(year / 100); var c = year % 100;
    var d = Math.floor(b / 4); var e = b % 4; var f = Math.floor((b + 8) / 25);
    var g = Math.floor((b - f + 1) / 3); var h = (19 * a + b - d - g + 15) % 30;
    var i = Math.floor(c / 4); var k = c % 4; var l = (32 + 2 * e + 2 * i - h - k) % 7;
    var m = Math.floor((a + 11 * h + 22 * l) / 451);
    var month = Math.floor((h + l - 7 * m + 114) / 31);
    var day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(year, month - 1, day));
  }

  /** Ley Emiliani: el festivo se corre al lunes siguiente si no cae en lunes. */
  function toMonday(date) {
    var wd = date.getUTCDay();
    return wd === 1 ? date : addDays(date, (8 - wd) % 7);
  }

  var holidayMemo = {};
  /** Festivos de Colombia del año: objeto { 'YYYY-MM-DD': true }. */
  function colombianHolidays(year) {
    if (holidayMemo[year]) return holidayMemo[year];
    var d = function (m, day) { return new Date(Date.UTC(year, m - 1, day)); };
    var e = easter(year);
    var list = [
      d(1, 1), d(5, 1), d(7, 20), d(8, 7), d(12, 8), d(12, 25),
      toMonday(d(1, 6)), toMonday(d(3, 19)), toMonday(d(6, 29)), toMonday(d(8, 15)),
      toMonday(d(10, 12)), toMonday(d(11, 1)), toMonday(d(11, 11)),
      addDays(e, -3), addDays(e, -2),
      toMonday(addDays(e, 39)), toMonday(addDays(e, 60)), toMonday(addDays(e, 68)),
    ];
    var set = {};
    list.forEach(function (x) { set[isoUtc(x)] = true; });
    holidayMemo[year] = set;
    return set;
  }

  /** Franja legal del día local de date: { from, to } en minutos, o null (domingo o festivo). */
  function marketingWindow(date, timeZone) {
    var p = partsIn(date, timeZone);
    var key = p.year + '-' + pad(p.month) + '-' + pad(p.day);
    if (colombianHolidays(p.year)[key]) return null;
    return WINDOWS[p.weekday] || null;
  }

  /** ¿Se puede enviar publicidad en este instante? */
  function canSendMarketing(date, timeZone) {
    var w = marketingWindow(date, timeZone);
    if (!w) return false;
    var p = partsIn(date, timeZone);
    var minute = p.hour * 60 + p.minute;
    return minute >= w.from && minute < w.to;
  }

  /* ---- phone.js --------------------------------------------------------- */
  function normalizePhone(input, opts) {
    var defaultCountry = (opts && opts.defaultCountry) || '57';
    if (input === null || input === undefined) return null;
    var raw = String(input).trim();
    if (!raw) return null;
    if (/^\d+\.0+$/.test(raw)) raw = raw.replace(/\.0+$/, '');
    if (/^\d(\.\d+)?e\+\d+$/i.test(raw)) raw = Number(raw).toFixed(0);
    var hasPlus = raw.charAt(0) === '+';
    var digits = raw.replace(/\D/g, '');
    if (digits.indexOf('00') === 0) digits = digits.slice(2);
    if (!digits) return null;
    if (!hasPlus && digits.length === 10 && digits.charAt(0) === '3') return defaultCountry + digits;
    if (digits.length === 12 && digits.indexOf('573') === 0) return digits;
    if (digits.indexOf('57') === 0) return null;
    if ((hasPlus || raw.indexOf('00') === 0) && digits.length >= 8 && digits.length <= 15) return digits;
    return null;
  }

  /** Solo los últimos 4 dígitos. */
  function maskPhone(phone) {
    if (!phone) return '';
    var digits = String(phone);
    if (digits.indexOf('eliminado-') === 0) return 'Eliminado';
    return '••• ••• ' + digits.slice(-4);
  }

  /** +57 300 123 4567 para mostrar completo. */
  function formatPhone(phone) {
    if (!phone) return '';
    var d = String(phone);
    if (d.indexOf('57') === 0 && d.length === 12) return '+57 ' + d.slice(2, 5) + ' ' + d.slice(5, 8) + ' ' + d.slice(8);
    return '+' + d;
  }

  /* ---- labels.js ------------------------------------------------------------ */
  var LABELS = {
    STAGE: { base: 'Base', lead: 'Lead', prospecto: 'Prospecto', aprobado: 'Aprobado', descartado: 'Descartado' },
    MESSAGE_STATUS: { en_cola: 'En cola', enviado: 'Enviado', entregado: 'Entregado', leido: 'Leído', fallido: 'Falló', recibido: 'Recibido' },
    CAMPAIGN_STATUS: { borrador: 'Borrador', enviando: 'Enviando', pausada: 'Pausada', terminada: 'Terminada', cancelada: 'Cancelada' },
    RECIPIENT_STATUS: {
      pendiente: 'Pendiente', enviando: 'Enviando', enviado: 'Enviado', entregado: 'Entregado', leido: 'Leído',
      respondio: 'Respondió', fallido: 'Falló', omitido: 'Omitido',
    },
    ORIGIN: { importacion: 'Importación', whatsapp: 'WhatsApp', web: 'Página web', manual: 'Manual' },
    CENTRALES: { sin_consultar: 'Sin consultar', al_dia: 'Al día', reportado: 'Reportado', no_autorizo: 'No autorizó' },
    DEVICE_STATUS: { pendiente: 'Pendiente', aprobado: 'Aprobado', revocado: 'Bloqueado' },
  };

  /* ---- permissions.js ------------------------------------------------------- */
  var PERMISSIONS = {
    super_admin: [
      'dashboard.view',
      'contacts.view_all', 'contacts.view_own', 'contacts.edit', 'contacts.assign', 'contacts.import',
      'contacts.export', 'contacts.delete', 'contacts.view_phone',
      'chats.reply',
      'campaigns.view', 'campaigns.manage',
      'templates.view', 'templates.manage',
      'messages.view_all', 'messages.view_own',
      'users.view', 'users.manage', 'devices.manage',
      'settings.view', 'settings.manage',
      'audit.view', 'alerts.view',
      'simulator.use',
    ],
    asesor: [
      'dashboard.view',
      'contacts.view_own', 'contacts.edit',
      'chats.reply',
      'messages.view_own',
    ],
  };
  var ROLES = Object.keys(PERMISSIONS);
  var ROLE_LABELS = { super_admin: 'Super administrador', asesor: 'Asesor' };
  function permissionsFor(role) { return PERMISSIONS[role] ? PERMISSIONS[role].slice() : []; }
  function can(role, permission) { return Boolean(PERMISSIONS[role] && PERMISSIONS[role].indexOf(permission) >= 0); }

  /* ---- Textos (contacts.service.js) ----------------------------------------- */
  var PARTICLES = { de: 1, del: 1, la: 1, las: 1, los: 1, y: 1, e: 1, da: 1, do: 1, van: 1, von: 1 };

  /** Quita caracteres de control e invisibles, une espacios y recorta a max. */
  function cleanText(value, max) {
    if (value === null || value === undefined) return '';
    var text = String(value)
      .normalize('NFC')
      .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    var chars = Array.from(text);
    return chars.length > max ? chars.slice(0, max).join('').trim() : text;
  }

  /** «JUAN DE LA CRUZ» → «Juan de la Cruz». */
  function titleCase(value) {
    return String(value || '')
      .toLocaleLowerCase('es-CO')
      .split(' ')
      .map(function (word, i) {
        return i > 0 && PARTICLES[word]
          ? word
          : word.replace(/(^|[-'’.])(\p{L})/gu, function (m, sep, ch) { return sep + ch.toLocaleUpperCase('es-CO'); });
      })
      .join(' ');
  }

  /** Etiquetas: textos limpios, sin repetir (sin importar mayúsculas), máx. 10. */
  function cleanTags(list) {
    var out = [];
    var seen = {};
    (list || []).forEach(function (raw) {
      var tag = cleanText(raw, 40);
      var key = tag.toLocaleLowerCase('es-CO');
      if (!tag || seen[key]) return;
      seen[key] = true;
      out.push(tag);
    });
    return out.slice(0, 10);
  }

  /** Minúsculas y sin tildes, igual que cofinal_fold() en la base. */
  function fold(value) {
    return String(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  }

  /** Corta sin partir emojis. Con ellipsis agrega «…» (messaging.service.cutSafe). */
  function cutSafe(value, max, opts) {
    var ellipsis = Boolean(opts && opts.ellipsis);
    var s = String(value === null || value === undefined ? '' : value);
    if (s.length <= max) return s;
    var limit = ellipsis ? max - 1 : max;
    var out = '';
    for (var ch of s) {
      if (out.length + ch.length > limit) break;
      out += ch;
    }
    return ellipsis ? out.replace(/\s+$/, '') + '…' : out;
  }

  /* ---- Azar con semilla (datos de ejemplo siempre iguales) ------------------- */
  function prng(seed) {
    var a = seed >>> 0;
    function next() {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    next.int = function (min, max) { return min + Math.floor(next() * (max - min + 1)); };
    next.pick = function (list) { return list[Math.floor(next() * list.length)]; };
    next.chance = function (p) { return next() < p; };
    next.weighted = function (pairs) {
      var total = pairs.reduce(function (acc, p) { return acc + p[1]; }, 0);
      var r = next() * total;
      for (var i = 0; i < pairs.length; i++) {
        r -= pairs[i][1];
        if (r < 0) return pairs[i][0];
      }
      return pairs[pairs.length - 1][0];
    };
    return next;
  }

  /** Huella corta (FNV-1a de 32 bits) para textos. No es criptográfica. */
  function hash(text) {
    var h = 0x811c9dc5;
    var s = String(text);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    var b = new Uint8Array(16);
    window.crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var hex = Array.prototype.map.call(b, function (x) { return x.toString(16).padStart(2, '0'); }).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
  }

  /** Token al azar en base64url (como crypto.randomToken del servidor). */
  function randomToken(bytes) {
    var b = new Uint8Array(bytes || 24);
    window.crypto.getRandomValues(b);
    return btoa(String.fromCharCode.apply(null, b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /** «Chrome en Android», igual que auth.service.deviceLabel. */
  function deviceLabel(userAgent) {
    var ua = String(userAgent || '');
    var browser = 'Navegador';
    if (/Edg\//.test(ua)) browser = 'Edge';
    else if (/OPR\//.test(ua)) browser = 'Opera';
    else if (/Chrome\//.test(ua)) browser = 'Chrome';
    else if (/Firefox\//.test(ua)) browser = 'Firefox';
    else if (/Safari\//.test(ua)) browser = 'Safari';
    var os = 'equipo';
    if (/iPhone|iPad/.test(ua)) os = /iPad/.test(ua) ? 'iPad' : 'iPhone';
    else if (/Android/.test(ua)) os = 'Android';
    else if (/Windows/.test(ua)) os = 'Windows';
    else if (/Mac OS X/.test(ua)) os = 'Mac';
    else if (/Linux/.test(ua)) os = 'Linux';
    return browser + ' en ' + os;
  }

  /* ---- bot.service.js: textos e intenciones --------------------------------- */
  var GREETINGS = ['hola', 'si', 'no', 'ok', 'gracias', 'buenas', 'buenos dias', 'buenas tardes', 'buenas noches', 'hi'];
  var OPT_OUT_EXACT = /^(stop|baja|de baja|dar de baja|darme de baja|no recibir mas|no mas|detener|cancelar)( por favor| porfa| gracias)?$/;
  var OPT_OUT_PHRASES = [
    'no me escriban', 'no me escribas', 'no me escriba', 'no quiero recibir', 'no recibir mas', 'no me envien',
    'no me manden', 'dejen de escribir', 'deja de escribir', 'darme de baja', 'no mas mensajes', 'no quiero mas mensajes',
    'detener promociones', 'stop promotions', 'cancelar suscripcion', 'no me vuelvan a escribir', 'no me vuelva a escribir',
    'no me contacten', 'no me llamen ni me escriban', 'eliminen mi numero', 'borren mi numero',
  ];
  var NOT_NOW_PHRASES = ['no me interesa', 'no estoy interesado', 'no estoy interesada', 'ahora no', 'no por ahora', 'no gracias'];

  /** Minúsculas, sin tildes ni signos, espacios simples. */
  function botNormalize(text) {
    return String(text || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function detectIntent(input) {
    if (input.kind === 'reaction') return 'ignorar';
    var p = String(input.payload || '').trim().toUpperCase();
    if (p === 'BAJA') return 'baja';
    if (p === 'NO_POR_AHORA') return 'no_por_ahora';
    if (p === 'INTERESADO') return 'interesado';
    var candidates = [botNormalize(input.payload), botNormalize(input.text)];
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      if (!c) continue;
      if (c === 'no recibir mas' || c === 'detener promociones') return 'baja';
      if (c === 'no por ahora' || c === 'no me interesa') return 'no_por_ahora';
      if (c === 'me interesa') return 'interesado';
    }
    var t = botNormalize(input.text);
    if (OPT_OUT_EXACT.test(t) || OPT_OUT_PHRASES.some(function (ph) { return (' ' + t + ' ').indexOf(' ' + ph + ' ') >= 0; })) return 'baja';
    if (NOT_NOW_PHRASES.some(function (ph) { return (' ' + t + ' ').indexOf(' ' + ph + ' ') >= 0; })) return 'no_por_ahora';
    if (/\b(asesor|asesora|humano)\b/.test(t)) return 'asesor';
    return 'otro';
  }

  /** Primer nombre legible (sin emojis ni números). */
  function botFirstName(fullName) {
    var tokens = String(fullName || '').split(/\s+/);
    for (var i = 0; i < tokens.length; i++) {
      var clean = tokens[i].replace(/[^\p{L}'-]/gu, '');
      if (/\p{L}/u.test(clean)) return clean.slice(0, 30);
    }
    return '';
  }

  var DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

  function clockText(hhmm) {
    var parts = String(hhmm || '00:00').split(':').map(Number);
    var h = parts[0];
    var m = parts[1];
    if (h === 24 || (h === 0 && m === 0 && hhmm === '24:00')) return 'medianoche';
    if (h === 12 && !m) return '12:00 m.';
    var suffix = h < 12 ? 'a. m.' : 'p. m.';
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + String(m || 0).padStart(2, '0') + ' ' + suffix;
  }

  /** «de lunes a sábado de 8:00 a. m. a 6:00 p. m.» a partir de business_hours. */
  function hoursText(hours) {
    if (!hours || !Array.isArray(hours.days) || !hours.days.length) return 'en nuestro horario de atención';
    var days = hours.days.map(Number).filter(function (d, i, a) { return d >= 0 && d <= 6 && a.indexOf(d) === i; }).sort(function (a, b) { return a - b; });
    var order = days.filter(function (d) { return d !== 0; }).concat(days.indexOf(0) >= 0 ? [0] : []);
    var idx = function (d) { return d === 0 ? 7 : d; };
    var contiguous = order.every(function (d, i) { return i === 0 || idx(d) === idx(order[i - 1]) + 1; });
    var daysText;
    if (order.length === 7) daysText = 'todos los días';
    else if (order.length === 1) daysText = ('los ' + DAY_NAMES[order[0]]).replace(/sábados?$/, 'sábados').replace(/domingos?$/, 'domingos');
    else if (contiguous) daysText = 'de ' + DAY_NAMES[order[0]] + ' a ' + DAY_NAMES[order[order.length - 1]];
    else daysText = 'los ' + order.slice(0, -1).map(function (d) { return DAY_NAMES[d]; }).join(', ') + ' y ' + DAY_NAMES[order[order.length - 1]];
    return daysText + ' de ' + clockText(hours.from) + ' a ' + clockText(hours.to);
  }

  /** Llena {nombre}, {asesor}, {politica} y {horario} sin dejar comas ni espacios sueltos. */
  function fill(template, vars) {
    var v = vars || {};
    var out = String(template || '');
    if (v.nombre) {
      out = out.replace(/(\p{L})\{nombre\}/gu, '$1 {nombre}').split('{nombre}').join(v.nombre);
    } else {
      out = out.replace(/^\{nombre\}[\s,]*/, '').replace(/[ \t]*,?[ \t]*\{nombre\}/g, '');
    }
    out = out.split('{asesor}').join(v.asesor || 'Un asesor').split('{politica}').join(v.politica || '')
      .split('{horario}').join(v.horario || 'en nuestro horario de atención');
    return out.replace(/\.\.(\s|$)/g, '.$1').replace(/[ \t]{2,}/g, ' ').trim();
  }

  /** Aviso de datos: sin enlace a la política se quita la frase que lo menciona. */
  function noticeText(template, policy) {
    var t = String(template || '');
    if (!policy) t = t.replace(/\s*[^.]*\{politica\}[^.]*\.?/, '');
    return fill(t, { politica: policy });
  }

  function titleCaseName(name) {
    var lowerOrUpper = name === name.toLowerCase() || name === name.toUpperCase();
    if (!lowerOrUpper) return name;
    return name.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, function (m, sep, ch) { return sep + ch.toUpperCase(); });
  }

  /** Valida un nombre escrito por el cliente. Devuelve el nombre o null. */
  function parseName(text) {
    var s = String(text || '').replace(/\s+/g, ' ').trim();
    if (s.length < 2 || s.length > 60) return null;
    if (!/^\p{L}[\p{L} .'-]*$/u.test(s)) return null;
    if (s.split(' ').length > 6 || GREETINGS.indexOf(botNormalize(s)) >= 0) return null;
    return titleCaseName(s);
  }

  /** Opción elegida: por título (lista o texto) y luego por id 'prefijo:N'. */
  function matchOption(options, input, prefix) {
    var t = botNormalize(input.text);
    if (t) {
      for (var i = 0; i < options.length; i++) {
        var o = options[i];
        if (botNormalize(o) === t || botNormalize(cutSafe(o, 24, { ellipsis: true })) === t) return o;
      }
    }
    var m = new RegExp('^' + prefix + ':(\\d{1,2})$').exec(String(input.payload || ''));
    if (m && options[Number(m[1])]) return options[Number(m[1])];
    return null;
  }

  function optionRows(options, prefix) {
    return options.slice(0, 10).map(function (title, i) { return { id: prefix + ':' + i, title: title }; });
  }

  /** Payload de cada botón de la plantilla (campaign.job.payloadsFor). */
  function payloadsFor(buttons) {
    return (Array.isArray(buttons) ? buttons : []).map(function (b) {
      if (String(b.type || '').toUpperCase() !== 'QUICK_REPLY') return null;
      var t = String(b.text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      if (/no recibir|no quiero|detener|stop|cancelar|baja|no mas/.test(t)) return 'BAJA';
      if (t.indexOf('no me interesa') >= 0 || t.indexOf('no por ahora') >= 0 || t.indexOf('ahora no') >= 0) return 'NO_POR_AHORA';
      if (t.indexOf('me interesa') >= 0 || t.indexOf('quiero saber') >= 0) return 'INTERESADO';
      return null;
    });
  }

  /** Primer nombre para la variable {{1}}; «cliente» si no hay uno usable (campaign.job.firstName). */
  function templateFirstName(fullName) {
    var first = String(fullName || '').trim().split(/\s+/)[0] || '';
    var clean = first.replace(/[^\p{L}\p{M}'-]/gu, '').slice(0, 30);
    if (clean.replace(/['-]/g, '').length < 2) return 'cliente';
    var lower = clean.toLocaleLowerCase('es-CO');
    return lower.charAt(0).toLocaleUpperCase('es-CO') + lower.slice(1);
  }

  window.cofinalMockLib = {
    botNormalize: botNormalize,
    detectIntent: detectIntent,
    botFirstName: botFirstName,
    hoursText: hoursText,
    fill: fill,
    noticeText: noticeText,
    parseName: parseName,
    matchOption: matchOption,
    optionRows: optionRows,
    payloadsFor: payloadsFor,
    templateFirstName: templateFirstName,
    TZ: TZ,
    DAY_MS: DAY_MS,
    pad: pad,
    partsIn: partsIn,
    offsetMinutes: offsetMinutes,
    startOfDay: startOfDay,
    localDateStart: localDateStart,
    localHourMinute: localHourMinute,
    withinHours: withinHours,
    localDate: localDate,
    colombianHolidays: colombianHolidays,
    marketingWindow: marketingWindow,
    canSendMarketing: canSendMarketing,
    normalizePhone: normalizePhone,
    maskPhone: maskPhone,
    formatPhone: formatPhone,
    LABELS: LABELS,
    ROLES: ROLES,
    ROLE_LABELS: ROLE_LABELS,
    permissionsFor: permissionsFor,
    can: can,
    cleanText: cleanText,
    titleCase: titleCase,
    cleanTags: cleanTags,
    fold: fold,
    cutSafe: cutSafe,
    prng: prng,
    hash: hash,
    uuid: uuid,
    randomToken: randomToken,
    deviceLabel: deviceLabel,
  };
})();
