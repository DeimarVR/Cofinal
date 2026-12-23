/*
 * Cofinal · views/campanas.js
 * Campañas por lotes (contrato 5.3).
 *   #/campanas                lista con estado y avance; pestaña Plantillas (sincronizar)
 *   #/campanas/nueva          asistente: mensaje, flyer, audiencia, ritmo, revisar y lanzar
 *   #/campanas/:id            detalle: estado, avance, métricas, vista previa, destinatarios
 *   #/campanas/:id/editar     el mismo asistente para un borrador
 *
 * Las campañas solo salen dentro de la franja de la Ley 2300 de 2023 cruzada
 * con el horario de cada campaña. Esa regla se calcula aquí también para
 * explicarla en pantalla (window.cofinalLegal, lo usa el Simulador).
 */
(function () {
  'use strict';

  var h = ui.h;
  var TZ = 'America/Bogota';
  var MAX_FLYER = 5 * 1024 * 1024;
  var REFRESH_MS = 20000;
  var PREVIEW_NAME = 'María';

  var timers = [];
  var blobUrls = [];
  var cleanups = [];

  /* =======================================================================
   * Ley 2300 de 2023: franja para mensajes comerciales (igual que lib/legal.js)
   *   lunes a viernes 7:00 a. m. a 7:00 p. m., sábados 8:00 a. m. a 3:00 p. m.,
   *   nunca domingos ni festivos de Colombia.
   * ===================================================================== */
  var LEGAL = {
    1: { from: 420, to: 1140 }, 2: { from: 420, to: 1140 }, 3: { from: 420, to: 1140 },
    4: { from: 420, to: 1140 }, 5: { from: 420, to: 1140 }, 6: { from: 480, to: 900 },
  };
  var WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  var partsFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23', weekday: 'short',
  });

  function partsIn(date) {
    var o = {};
    partsFmt.formatToParts(date).forEach(function (p) { o[p.type] = p.value; });
    return { year: Number(o.year), month: Number(o.month), day: Number(o.day), hour: Number(o.hour) % 24, minute: Number(o.minute), weekday: WEEKDAY[o.weekday] };
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function isoDay(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function addDays(date, n) { return new Date(date.getTime() + n * 86400000); }
  function easter(year) {
    var a = year % 19; var b = Math.floor(year / 100); var c = year % 100; var d = Math.floor(b / 4); var e = b % 4;
    var f = Math.floor((b + 8) / 25); var g = Math.floor((b - f + 1) / 3); var hh = (19 * a + b - d - g + 15) % 30;
    var i = Math.floor(c / 4); var k = c % 4; var l = (32 + 2 * e + 2 * i - hh - k) % 7; var m = Math.floor((a + 11 * hh + 22 * l) / 451);
    var month = Math.floor((hh + l - 7 * m + 114) / 31); var day = ((hh + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(year, month - 1, day));
  }
  function toMonday(date) { var wd = date.getUTCDay(); return wd === 1 ? date : addDays(date, (8 - wd) % 7); }
  var holidayMemo = {};
  function holidays(year) {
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
    list.forEach(function (x) { set[isoDay(x)] = true; });
    holidayMemo[year] = set;
    return set;
  }
  /** Franja legal del día (UTC a medianoche), o null (domingo o festivo). */
  function legalFor(dayUtc) {
    if (holidays(dayUtc.getUTCFullYear())[isoDay(dayUtc)]) return null;
    return LEGAL[dayUtc.getUTCDay()] || null;
  }
  function intersect(w, fromHour, toHour) {
    if (!w) return null;
    var from = Math.max(w.from, fromHour * 60);
    var to = Math.min(w.to, toHour * 60);
    return to > from ? { from: from, to: to } : null;
  }
  /** Fecha del minuto `minute` del día local (Bogotá es UTC−5 todo el año). */
  function bogotaDate(dayUtc, minute) {
    return new Date(Date.UTC(dayUtc.getUTCFullYear(), dayUtc.getUTCMonth(), dayUtc.getUTCDate(), 5, 0) + minute * 60000);
  }
  /**
   * Próximo envío posible con el horario de la campaña.
   * → { now: bool (está dentro de la franja ya), at: Date|null, holiday: bool }
   */
  function nextSend(fromHour, toHour, startAt, nowDate) {
    var now = nowDate || new Date();
    var start = startAt ? new Date(startAt) : null;
    var begin = start && start > now ? start : now;
    var p = partsIn(begin);
    var base = new Date(Date.UTC(p.year, p.month - 1, p.day));
    var minuteNow = p.hour * 60 + p.minute;
    for (var i = 0; i < 60; i++) {
      var day = addDays(base, i);
      var w = intersect(legalFor(day), fromHour, toHour);
      if (!w) continue;
      var startMin = i === 0 ? Math.max(w.from, minuteNow) : w.from;
      if (startMin >= w.to) continue;
      return { now: i === 0 && begin === now && minuteNow >= w.from, at: bogotaDate(day, startMin) };
    }
    return { now: false, at: null };
  }
  /** Días de envío (con franja) desde el próximo envío, para estimar el final. */
  function sendDayAfter(fromHour, toHour, startAt, days) {
    var first = nextSend(fromHour, toHour, startAt);
    if (!first.at || days < 1) return null;
    var p = partsIn(first.at);
    var day = new Date(Date.UTC(p.year, p.month - 1, p.day));
    var count = 0;
    for (var i = 0; i < 400; i++) {
      var d = addDays(day, i);
      if (intersect(legalFor(d), fromHour, toHour)) {
        count += 1;
        if (count >= days) return bogotaDate(d, 12 * 60);
      }
    }
    return null;
  }
  function minuteLabel(minute) {
    return ui.formatTime(bogotaDate(new Date(Date.UTC(2026, 0, 1)), minute));
  }
  function hourLabel(hour) {
    if (hour >= 24) return 'Medianoche';
    return minuteLabel(hour * 60);
  }
  function atTime(date) {
    var t = ui.formatTime(date);
    return (/^1:/.test(t) ? 'a la ' : 'a las ') + t;
  }
  function dayIdx(key) {
    var s = key.split('-');
    return Date.UTC(Number(s[0]), Number(s[1]) - 1, Number(s[2])) / 86400000;
  }
  /** «hoy a las 8:00 a. m.», «mañana…», «el lunes 21 de diciembre…» */
  function whenText(date) {
    var diff = dayIdx(ui.localDate(date)) - dayIdx(ui.localDate(new Date()));
    if (diff === 0) return 'hoy ' + atTime(date);
    if (diff === 1) return 'mañana ' + atTime(date);
    return 'el ' + ui.formatLongDate(date) + ' ' + atTime(date);
  }
  /** Franjas reales de la campaña en palabras. */
  function windowsInfo(fromHour, toHour) {
    var wk = intersect(LEGAL[1], fromHour, toHour);
    var sat = intersect(LEGAL[6], fromHour, toHour);
    var range = function (w) { return 'de ' + minuteLabel(w.from) + ' a ' + minuteLabel(w.to); };
    if (!wk && !sat) return { none: true, text: null, days: null };
    if (wk && sat) {
      var same = wk.from === sat.from && wk.to === sat.to;
      return {
        none: false,
        days: 'de lunes a sábado',
        text: same ? 'de lunes a sábado ' + range(wk) : 'de lunes a viernes ' + range(wk) + ' y los sábados ' + range(sat),
      };
    }
    return { none: false, days: 'de lunes a viernes', text: 'solo de lunes a viernes ' + range(wk) + ' (los sábados la franja legal termina a las 3:00 p. m.)' };
  }
  /** Cierra la frase con un punto sin duplicar el de «a. m.» o «p. m.». */
  function dot(text) {
    var t = String(text);
    return /\.$/.test(t) ? t : t + '.';
  }
  var LEGAL_TEXT = 'La Ley 2300 de 2023 solo permite mensajes comerciales de lunes a viernes de 7:00 a. m. a 7:00 p. m. y los sábados de 8:00 a. m. a 3:00 p. m., nunca domingos ni festivos.';

  window.cofinalLegal = {
    nextSend: nextSend,
    whenText: whenText,
    windowsInfo: windowsInfo,
    canSendNow: function () { return nextSend(0, 24).now; },
    dot: dot,
    text: LEGAL_TEXT,
  };

  /* =======================================================================
   * Ayudas
   * ===================================================================== */
  function plural(n, one, many) { return ui.formatNumber(n) + ' ' + (Number(n) === 1 ? one : many); }
  function num(v) { return Number(v) || 0; }
  function itemsOf(data) { return (data && data.items) || []; }
  /** Minúsculas y sin tildes, para buscar «tuquerres» y encontrar «Túquerres». */
  function fold(v) { return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
  function searchBox(placeholder, onInput) {
    var input = h('input', { type: 'search', class: 'input pick-search__input', placeholder: placeholder, autocomplete: 'off', aria: { label: placeholder } });
    input.addEventListener('input', function () { onInput(fold(input.value)); });
    return h('label', { class: 'pick-search' }, ui.icon('search', { size: 16 }), input);
  }

  function every(fn, ms) {
    var t = setInterval(function () { if (document.visibilityState === 'visible') fn(); }, ms);
    timers.push(t);
    return t;
  }

  function stroke(paths) {
    return window.cofinalWa ? cofinalWa.strokeIcon(paths) : null;
  }
  function withIcon(btn, paths) {
    var svg = stroke(paths);
    if (svg) { svg.setAttribute('width', '20'); svg.setAttribute('height', '20'); btn.insertBefore(svg, btn.firstChild); }
    return btn;
  }
  var PAUSE = ['M9 5.5v13', 'M15 5.5v13'];
  var PLAY = ['M8 5.5v13l10.5-6.5L8 5.5Z'];

  var HEADER_LABEL = {
    NONE: 'Sin encabezado', TEXT: 'Encabezado de texto', IMAGE: 'Con imagen', VIDEO: 'Con video', DOCUMENT: 'Con documento', LOCATION: 'Con ubicación',
  };
  var REPLY_LABEL = { INTERESADO: 'Le interesa', NO_POR_AHORA: 'No por ahora', BAJA: 'Pidió no recibir más' };
  var VAR_RE = /\{\{\s*[A-Za-z0-9_]+\s*\}\}/g;

  /** Por qué una plantilla no sirve para campañas (espejo de templates.usableProblem). */
  function unusableReason(t) {
    if (!t || t.usableForCampaigns) return null;
    if (t.name === 'hello_world') return 'Es la plantilla de prueba de Meta (en inglés): no es para clientes.';
    if (t.status !== 'APPROVED') {
      if (t.status === 'REJECTED') return 'Meta la rechazó' + (t.rejectedReason ? ': ' + t.rejectedReason : '.');
      return 'Todavía no está aprobada por Meta (' + String(t.statusLabel || t.status).toLowerCase() + ').';
    }
    if (['NONE', 'TEXT', 'IMAGE'].indexOf(t.headerFormat) < 0) {
      return 'Lleva ' + (HEADER_LABEL[t.headerFormat] || 'otro encabezado').replace('Con ', '').toLowerCase() + ' en el encabezado: las campañas solo usan plantillas sin encabezado, con texto o con imagen.';
    }
    if (num(t.bodyVariables) > 1) return 'Tiene ' + t.bodyVariables + ' variables y solo se admite una: el nombre del cliente.';
    return 'No se puede usar en campañas.';
  }

  /** Texto de la plantilla con las variables como fichas. */
  function bodyWithVars(text, cls) {
    var out = h('p', { class: cls || 'tpl__body' });
    var str = String(text || '');
    var last = 0;
    str.replace(VAR_RE, function (match, offset) {
      if (offset > last) out.appendChild(document.createTextNode(str.slice(last, offset)));
      out.appendChild(h('span', { class: 'tpl-var', title: 'Aquí va el nombre del cliente', text: 'nombre' }));
      last = offset + match.length;
      return match;
    });
    if (last < str.length) out.appendChild(document.createTextNode(str.slice(last)));
    return out;
  }

  /** Vista previa en un teléfono: flyer, texto con {{1}} = María y botones. */
  function messagePreview(t, opts) {
    var o = opts || {};
    if (!window.cofinalWa) return ui.empty({ icon: 'info', compact: true, title: 'Vista previa no disponible' });
    var body = String((t && t.bodyText) || '').replace(VAR_RE, PREVIEW_NAME);
    var media = null;
    if (t && t.headerFormat === 'IMAGE') {
      media = o.flyerSrc
        ? { src: o.flyerSrc, alt: 'Flyer de la campaña' }
        : h('div', { class: 'wa-media-slot' }, ui.icon('upload'), h('span', { text: o.slotText || 'Aquí va el flyer' }));
    }
    var msg = {
      id: 'vista-previa',
      direction: 'in',
      kind: 'template',
      body: body || 'Elige una plantilla para ver el mensaje.',
      buttons: ((t && t.buttons) || []).map(function (b) { return b && b.text; }).filter(Boolean),
      createdAt: o.at || new Date().toISOString(),
    };
    var list = h('ol', { class: 'wa-thread', role: 'list', aria: { label: 'Mensaje de ejemplo' } },
      cofinalWa.daySeparator(msg.createdAt),
      cofinalWa.bubble(msg, { side: function () { return 'left'; }, media: media, noTags: true, showStatus: function () { return false; } }));
    return cofinalWa.phoneFrame({
      title: 'Cofinal',
      subtitle: 'Cuenta de empresa',
      body: list,
      className: 'wa-phone--preview',
      label: 'Vista previa del mensaje en WhatsApp',
    });
  }

  function filtersText(f) {
    var parts = [];
    var x = f || {};
    if (x.cities && x.cities.length) parts.push('Municipios: ' + x.cities.join(', '));
    if (x.tags && x.tags.length) parts.push('Etiquetas: ' + x.tags.join(', '));
    if (x.stages && x.stages.length) parts.push('Etapas: ' + x.stages.map(function (s) { return ui.labels.stage[s] || s; }).join(', '));
    return parts;
  }

  /** Frase de estado de una campaña en curso (franja legal, programada, tope del día). */
  function sendingState(c) {
    var m = c.metrics || {};
    if (c.status !== 'enviando') return null;
    var start = c.startAt && new Date(c.startAt) > new Date() ? c.startAt : null;
    var next = nextSend(c.sendFromHour, c.sendToHour, start);
    if (start && next.at) return { tone: 'info', icon: 'calendar', text: dot('Programada: empieza ' + whenText(next.at)) };
    if (next.now && num(m.sentToday) >= num(c.dailyCap) && num(c.dailyCap) > 0) {
      var p = partsIn(new Date());
      var tomorrow = bogotaDate(addDays(new Date(Date.UTC(p.year, p.month - 1, p.day)), 1), 0);
      var after = nextSend(c.sendFromHour, c.sendToHour, tomorrow.toISOString());
      return { tone: 'info', icon: 'checkCircle', text: 'Ya salió el tope de hoy (' + ui.formatNumber(c.dailyCap) + '). Sigue ' + dot(after.at ? whenText(after.at) : 'el próximo día hábil') };
    }
    if (next.now) return { tone: 'ok', icon: 'send', text: 'Enviando ahora: hoy van ' + ui.formatNumber(m.sentToday || 0) + ' de ' + ui.formatNumber(c.dailyCap) + '.' };
    if (next.at) return { tone: 'warn', icon: 'clock', text: dot('Esperando la franja legal: sigue ' + whenText(next.at)), waiting: true };
    return { tone: 'warn', icon: 'alert', text: 'Con este horario no hay ningún momento permitido para enviar.' };
  }

  function stateLine(c, inDetail) {
    var s = sendingState(c);
    if (s) return s;
    if (c.status === 'borrador') {
      return { tone: 'muted', icon: 'edit', text: inDetail ? 'Borrador: todavía no sale. Revisa el mensaje y la audiencia, y lánzala cuando esté lista.' : 'Borrador: todavía no sale. Ábrela para terminarla y lanzarla.' };
    }
    if (c.status === 'pausada') {
      var reason = String(c.pauseReason || '').trim();
      return { tone: 'warn', icon: 'alert', text: !reason ? 'Pausada.' : /^pausad/i.test(reason) ? dot(reason) : dot('Pausada: ' + reason) };
    }
    if (c.status === 'terminada') return { tone: 'muted', icon: 'checkCircle', text: c.finishedAt ? dot('Terminó el ' + ui.formatDateTime(c.finishedAt)) : 'Terminó.' };
    if (c.status === 'cancelada') return { tone: 'muted', icon: 'ban', text: (c.finishedAt ? dot('Cancelada el ' + ui.formatDateTime(c.finishedAt)) : 'Cancelada.') + ' Los pendientes no se enviaron.' };
    return null;
  }

  async function loadSettings(ctx) {
    if (!ctx.can('settings.view')) return null;
    try {
      var s = await api.get('/api/admin/settings', { signal: ctx.signal });
      return (s && s.values) || null;
    } catch (err) {
      if (err.handled) throw err;
      return null;
    }
  }

  function capInfo(values) {
    if (!values) return null;
    var limit = num(values.whatsapp_daily_limit);
    var margin = num(values.whatsapp_daily_margin);
    return { limit: limit, margin: margin, max: Math.max(0, limit - margin), cooldown: num(values.campaign_cooldown_days) };
  }

  /* =======================================================================
   * Lista
   * ===================================================================== */
  function campaignRow(c) {
    var m = c.metrics || {};
    var total = num(m.total) || num(c.totalRecipients);
    var line = stateLine(c);
    var bar = null;
    if (c.status !== 'borrador') {
      bar = ui.progress({
        value: num(m.enviado),
        max: total,
        tone: c.status === 'pausada' ? 'warn' : c.status === 'cancelada' ? null : 'ok',
        ariaLabel: 'Avance de ' + c.name,
        label: 'Enviados',
        valueText: function (v, mx) { return ui.formatNumber(v) + ' de ' + ui.formatNumber(mx) + ' (' + ui.formatPercent(v, mx) + ')'; },
      });
    }
    return h('li', null, h('a', { class: 'camp-row', href: '#/campanas/' + c.id },
      h('span', { class: 'camp-row__main' },
        h('span', { class: 'camp-row__top' },
          h('span', { class: 'camp-row__name', text: c.name }),
          ui.statusBadge('campaign', c.status, c.statusLabel)),
        h('span', { class: 'camp-row__meta meta-list meta-list--wrap' },
          h('span', { text: 'Plantilla ' + ((c.template && c.template.name) || '') }),
          c.status === 'borrador' ? h('span', { text: 'Creada ' + ui.formatDate(c.createdAt) }) : h('span', { text: 'Lanzada ' + ui.formatDate(c.launchedAt) }),
          h('span', { text: 'Tope de ' + ui.formatNumber(c.dailyCap) + ' al día' })),
        line ? h('span', { class: 'camp-row__note camp-row__note--' + line.tone }, ui.icon(line.icon, { size: 16 }), h('span', { text: line.text })) : null),
      h('span', { class: 'camp-row__bar' }, bar),
      ui.icon('chevronRight', { className: 'row__chev' })));
  }

  function campaignsPanel(panel, ctx) {
    var canManage = ctx.can('campaigns.manage');
    var status = '';
    var list = h('ul', { class: 'camp-list', role: 'list', aria: { label: 'Campañas' } });
    var emptyHost = h('div');
    var select = ui.field({
      label: 'Estado',
      name: 'estado',
      type: 'select',
      options: [
        { value: '', label: 'Todas' },
        { value: 'enviando', label: 'Enviando' },
        { value: 'pausada', label: 'Pausadas' },
        { value: 'borrador', label: 'Borradores' },
        { value: 'terminada', label: 'Terminadas' },
        { value: 'cancelada', label: 'Canceladas' },
      ],
      value: '',
      fieldClass: 'camp-filter',
    });
    select.input.addEventListener('change', function () { status = select.input.value; pg.reload(); });

    var pg = ui.pager({
      fetchPage: function (cursor) {
        return api.get('/api/campaigns', { query: { status: status, cursor: cursor, limit: 20 }, signal: ctx.signal });
      },
      onPage: function (items, info) {
        if (!ctx.isActive()) return;
        if (info.first) ui.clear(list);
        items.forEach(function (c) { list.appendChild(campaignRow(c)); });
        ui.clear(emptyHost);
        list.hidden = !list.children.length;
        if (!list.children.length) {
          emptyHost.appendChild(status
            ? ui.empty({ icon: 'filter', title: 'No hay campañas con este estado', message: 'Prueba con otro estado o mira todas.', action: { label: 'Ver todas', variant: 'secondary', onClick: function () { select.input.value = ''; status = ''; pg.reload(); } } })
            : ui.empty({
              icon: 'megaphone',
              title: 'Aún no hay campañas',
              message: canManage
                ? 'Una campaña le envía una plantilla aprobada a los contactos que autorizaron WhatsApp, poco a poco y dentro del horario legal.'
                : 'Cuando gerencia cree campañas, las verás aquí con su avance.',
              action: canManage ? { label: 'Nueva campaña', icon: 'plus', href: '#/campanas/nueva' } : null,
            }));
        }
      },
      onError: function (err, info) {
        if (!info.first) { ui.showError(err); return; }
        ui.clear(list);
        list.hidden = true;
        ui.clear(emptyHost);
        emptyHost.appendChild(ui.errorState(err, function () { pg.reload(); }));
      },
      moreLabel: 'Cargar más campañas',
      endText: 'Esas son todas las campañas.',
    });

    ui.clear(panel);
    panel.appendChild(h('div', { class: 'toolbar camp-toolbar' }, select));
    panel.appendChild(h('section', { class: 'card card--flush', aria: { label: 'Lista de campañas' } }, list, emptyHost));
    panel.appendChild(pg.el);
    list.hidden = true;
    emptyHost.appendChild(h('div', { class: 'card' }, ui.skeleton({ kind: 'text', lines: 5 })));
    pg.reload();
  }

  /* ---- Plantillas -------------------------------------------------------------- */
  function templateCard(t) {
    var reason = unusableReason(t);
    var buttons = (t.buttons || []).map(function (b) { return b && b.text; }).filter(Boolean);
    return h('article', { class: 'card tpl' },
      h('div', { class: 'tpl__head' },
        h('h3', { class: 'tpl__name', text: t.name }),
        h('span', { class: 'cluster' },
          t.isExample ? ui.badge('Ejemplo', 'warn', { dot: false }) : null,
          ui.statusBadge('template', t.status, t.statusLabel))),
      h('p', { class: 'tpl__meta meta-list meta-list--wrap' },
        h('span', { text: t.categoryLabel || t.category }),
        h('span', { text: HEADER_LABEL[t.headerFormat] || t.headerFormat }),
        h('span', { text: 'Idioma ' + t.language })),
      bodyWithVars(t.bodyText),
      buttons.length ? h('ul', { class: 'tpl__buttons', role: 'list', aria: { label: 'Botones' } },
        buttons.map(function (b) { return h('li', { text: b }); })) : null,
      reason
        ? h('p', { class: 'note note--warn tpl__reason' }, ui.icon('ban'), h('span', { text: 'No sirve para campañas. ' + reason }))
        : h('p', { class: 'tpl__ok' }, ui.icon('checkCircle', { size: 16 }), h('span', { text: 'Lista para campañas' })));
  }

  function templatesPanel(panel, ctx) {
    var canSync = ctx.can('templates.manage');
    var simulated = ctx.session.whatsappMode === 'simulado';
    var grid = h('div', { class: 'tpl-grid' });
    var syncBtn = canSync ? ui.button('Sincronizar plantillas', { icon: 'refresh', variant: 'primary' }) : null;

    function paint(items) {
      ui.clear(grid);
      if (!items.length) {
        grid.appendChild(h('div', { class: 'card tpl-grid__empty' }, ui.empty({
          icon: 'scroll',
          title: 'Aún no hay plantillas',
          message: simulated
            ? 'En modo simulado, sincronizar crea dos plantillas de ejemplo para probar campañas de punta a punta.'
            : 'Las plantillas se crean y aprueban en el administrador de WhatsApp de Meta. Sincroniza para traerlas aquí.',
          action: canSync ? { label: 'Sincronizar plantillas', icon: 'refresh', onClick: function (e) { sync(e.currentTarget); } } : null,
        })));
        return;
      }
      items.forEach(function (t) { grid.appendChild(templateCard(t)); });
    }

    async function sync(btn) {
      await ui.withBusy(btn, async function () {
        var res = await api.post('/api/templates/sync', {});
        if (!ctx.isActive()) return;
        var created = num(res.created);
        var updated = num(res.updated);
        var msg = res.mode === 'simulado'
          ? 'Plantillas de ejemplo listas: ' + plural(created, 'nueva', 'nuevas') + ', ' + plural(updated, 'actualizada', 'actualizadas') + '.'
          : 'Plantillas sincronizadas con Meta: ' + plural(created, 'nueva', 'nuevas') + ', ' + plural(updated, 'actualizada', 'actualizadas')
            + (num(res.removed) ? ', ' + plural(res.removed, 'ya no existe', 'ya no existen') + ' en Meta' : '') + '.';
        ui.toast(msg, 'ok');
        paint(itemsOf(res));
      });
    }
    if (syncBtn) syncBtn.addEventListener('click', function () { sync(syncBtn); });

    ui.clear(panel);
    panel.appendChild(h('div', { class: 'tpl-intro' },
      h('p', { class: 'view__intro', text: simulated
        ? 'Modo simulado: sincronizar crea dos plantillas de ejemplo (marcadas «Ejemplo»). Con WhatsApp real se leen las de Meta.'
        : 'Las plantillas se crean y se aprueban en Meta. Aquí ves cuáles puedes usar en campañas: aprobadas, con una sola variable (el nombre) y sin encabezado o con texto o imagen.' }),
      syncBtn));
    panel.appendChild(grid);
    grid.appendChild(ui.skeleton({ kind: 'cards', count: 2 }));
    api.get('/api/templates', { signal: ctx.signal }).then(function (data) {
      if (ctx.isActive()) paint(itemsOf(data));
    }).catch(function (err) {
      if (err.handled || !ctx.isActive()) return;
      ui.clear(grid);
      grid.appendChild(ui.errorState(err, function () { templatesPanel(panel, ctx); }));
    });
  }

  function renderList(container, params, ctx) {
    ctx.setTitle('Campañas');
    if (ctx.can('campaigns.manage')) {
      ctx.setActions(ui.button('Nueva campaña', { icon: 'plus', variant: 'primary', href: '#/campanas/nueva' }));
    }
    var canTemplates = ctx.can('templates.view');
    var active = canTemplates && params.query.tab === 'plantillas' ? 'plantillas' : 'campanas';
    var panel = h('div', { id: 'campanas-panel', role: canTemplates ? 'tabpanel' : null, class: 'stack' });
    function show(id) {
      if (id === 'plantillas') templatesPanel(panel, ctx);
      else campaignsPanel(panel, ctx);
      if (canTemplates) panel.setAttribute('aria-labelledby', 'tab-' + id);
    }
    if (canTemplates) {
      container.appendChild(ui.tabs({
        label: 'Campañas y plantillas',
        items: [{ id: 'campanas', label: 'Campañas' }, { id: 'plantillas', label: 'Plantillas' }],
        active: active,
        panelId: 'campanas-panel',
        onChange: function (id) {
          history.replaceState(null, '', '#/campanas' + (id === 'plantillas' ? '?tab=plantillas' : ''));
          show(id);
        },
      }));
    }
    container.appendChild(panel);
    show(active);
  }

  /* =======================================================================
   * Asistente (nueva y editar borrador)
   * ===================================================================== */
  function toggleChips(o) {
    var selected = (o.selected || []).slice();
    var expanded = false;
    var labelId = ui.uid('chips');
    var group = h('div', { class: 'toggle-chips', role: 'group', aria: { labelledby: labelId } });
    var more = h('button', { type: 'button', class: 'link toggle-chips__more' });
    var options = (o.options || []).slice();
    selected.forEach(function (v) {
      if (!options.some(function (x) { return x.value.toLowerCase() === v.toLowerCase(); })) options.push({ value: v, label: v });
    });
    function isOn(v) { return selected.some(function (s) { return s.toLowerCase() === v.toLowerCase(); }); }
    function paint() {
      ui.clear(group);
      var limit = o.collapseAfter || 999;
      var collapsed = !expanded && options.length > limit + 2;
      var visible = collapsed ? options.filter(function (x, i) { return i < limit || isOn(x.value); }) : options;
      visible.forEach(function (x) {
        group.appendChild(h('button', {
          type: 'button',
          class: 'toggle-chip',
          aria: { pressed: String(isOn(x.value)) },
          onClick: function (e) {
            if (isOn(x.value)) selected = selected.filter(function (s) { return s.toLowerCase() !== x.value.toLowerCase(); });
            else selected.push(x.value);
            e.currentTarget.setAttribute('aria-pressed', String(isOn(x.value)));
            o.onChange(selected.slice());
          },
        }, ui.icon('check', { size: 14 }), h('span', { text: x.label })));
      });
      more.hidden = options.length <= limit + 2;
      more.textContent = expanded ? 'Ver menos' : 'Ver las ' + ui.formatNumber(options.length);
    }
    more.addEventListener('click', function () { expanded = !expanded; paint(); });
    paint();
    var wrap = h('div', { class: 'field' },
      h('span', { class: 'field__label', id: labelId, text: o.label }),
      options.length ? group : h('p', { class: 'field__hint', text: o.emptyText || 'No hay opciones.' }),
      more,
      o.hint ? h('p', { class: 'field__hint', text: o.hint }) : null);
    wrap.getValues = function () { return selected.slice(); };
    return wrap;
  }

  async function sniffImage(file) {
    try {
      var buf = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
      var png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      if (png.every(function (b, i) { return buf[i] === b; })) return 'image/png';
    } catch (_) { /* se trata como no válido */ }
    return null;
  }

  function sizeText(bytes) {
    if (bytes >= 1024 * 1024) return ui.formatNumber(bytes / (1024 * 1024), { maximumFractionDigits: 1 }) + ' MB';
    return ui.formatNumber(Math.max(1, Math.round(bytes / 1024))) + ' KB';
  }

  function stepCard(title, intro, body, cls) {
    var numEl = h('span', { class: 'wz-step__num', aria: { hidden: 'true' } });
    var titleEl = h('h2', { class: 'wz-step__title' }, numEl, h('span', { text: title }));
    var el = h('section', { class: ['card', 'wz-step', cls], aria: { label: title } },
      h('div', { class: 'wz-step__head' }, titleEl, intro ? h('p', { class: 'wz-step__intro', text: intro }) : null),
      body);
    el.numEl = numEl;
    return el;
  }

  /**
   * Municipios de Cofinal por departamento (con cuántos contactos hay en
   * cada uno), buscador y «elegir todo el departamento». Aparte, las ciudades
   * de contactos que no están en la lista de Cofinal.
   */
  function placePicker(o) {
    var selected = (o.selected || []).slice();
    var query = '';
    var labelId = ui.uid('places');
    var groups = [];
    var byDep = {};
    (o.places || []).forEach(function (p) {
      if (!byDep[p.department]) { byDep[p.department] = []; groups.push(p.department); }
      byDep[p.department].push({ value: p.name, count: num(p.count) });
    });
    var others = (o.otherCities || []).map(function (c) { return { value: c.name, count: num(c.count) }; });
    var allValues = [];
    groups.forEach(function (g) { byDep[g].forEach(function (x) { allValues.push(fold(x.value)); }); });
    others.forEach(function (x) { allValues.push(fold(x.value)); });
    selected.forEach(function (v) { if (allValues.indexOf(fold(v)) < 0) { others.push({ value: v, count: 0 }); allValues.push(fold(v)); } });
    if (others.length) { groups.push('__otras'); byDep.__otras = others; }

    function isOn(v) { return selected.some(function (x) { return fold(x) === fold(v); }); }
    function set(v, on) {
      selected = selected.filter(function (x) { return fold(x) !== fold(v); });
      if (on) selected.push(v);
    }
    var summary = h('p', { class: 'place-pick__summary', aria: { live: 'polite' } });
    var list = h('div', { class: 'place-pick__list', role: 'group', aria: { labelledby: labelId } });
    function changed() { paint(); o.onChange(selected.slice()); }
    function paintSummary() {
      ui.clear(summary);
      if (!selected.length) { summary.appendChild(h('span', { text: 'Ninguno elegido: le llega a todos los municipios.' })); return; }
      summary.appendChild(h('span', { class: 'text-strong', text: plural(selected.length, 'municipio elegido', 'municipios elegidos') + ': ' }));
      summary.appendChild(h('span', { text: selected.slice(0, 6).join(', ') + (selected.length > 6 ? ' y ' + (selected.length - 6) + ' más' : '') }));
      summary.appendChild(h('button', { type: 'button', class: 'link place-pick__clear', text: 'Quitar todos', onClick: function () { selected = []; changed(); } }));
    }
    function paint() {
      ui.clear(list);
      var any = false;
      groups.forEach(function (g) {
        var items = byDep[g].filter(function (x) { return !query || fold(x.value).indexOf(query) >= 0; });
        if (!items.length) return;
        any = true;
        var allOn = items.every(function (x) { return isOn(x.value); });
        var title = g === '__otras' ? 'Otras ciudades de los contactos' : g;
        var head = h('div', { class: 'place-pick__head' },
          h('span', { class: 'place-pick__dep', text: title }),
          h('span', { class: 'place-pick__n', text: plural(items.length, 'municipio', 'municipios') }),
          items.length > 1 ? h('button', {
            type: 'button',
            class: 'link place-pick__all',
            text: allOn ? 'Quitar todos' : 'Elegir todos',
            onClick: function () { items.forEach(function (x) { set(x.value, !allOn); }); changed(); },
          }) : null);
        var chips = h('div', { class: 'toggle-chips' }, items.map(function (x) {
          return h('button', {
            type: 'button',
            class: 'toggle-chip',
            aria: { pressed: String(isOn(x.value)) },
            title: x.count ? plural(x.count, 'contacto', 'contactos') + ' en ' + x.value : 'Sin contactos todavía',
            onClick: function () { set(x.value, !isOn(x.value)); changed(); },
          }, ui.icon('check', { size: 14 }), h('span', { text: x.value }),
            x.count ? h('span', { class: 'toggle-chip__count', text: ui.formatNumber(x.count) }) : null);
        }));
        list.appendChild(h('section', { class: 'place-pick__group' }, head, chips));
      });
      if (!any) list.appendChild(h('p', { class: 'field__hint', text: groups.length ? 'Ningún municipio coincide con la búsqueda.' : (o.emptyText || 'No hay municipios configurados.') }));
      paintSummary();
    }
    var search = searchBox('Buscar municipio', function (q) { query = q; paint(); });
    paint();
    var wrap = h('div', { class: 'field place-pick' },
      h('span', { class: 'field__label', id: labelId, text: o.label }),
      o.hint ? h('p', { class: 'field__hint', text: o.hint }) : null,
      search, summary, list);
    wrap.getValues = function () { return selected.slice(); };
    return wrap;
  }

  async function renderWizard(container, ctx, id) {
    var editing = Boolean(id);
    ctx.setTitle(editing ? 'Editar campaña' : 'Nueva campaña');
    ctx.setBack(editing ? '#/campanas/' + id : '#/campanas');
    if (!ctx.can('campaigns.manage')) {
      container.appendChild(ui.empty({ icon: 'lock', tone: 'warn', title: 'No puedes crear campañas', message: 'Pídele a gerencia que la cree o que te dé acceso.', action: { label: 'Volver a campañas', href: '#/campanas', variant: 'secondary' } }));
      return;
    }
    container.appendChild(ui.skeleton({ kind: 'cards', count: 3 }));

    var results = await Promise.all([
      api.get('/api/templates', { signal: ctx.signal }).catch(function (err) { if (err.handled) throw err; return { items: [], error: err }; }),
      loadSettings(ctx),
      api.get('/api/contacts/filters', { signal: ctx.signal }).catch(function (err) { if (err.handled) throw err; return { cities: [], tags: [] }; }),
      editing ? api.get('/api/campaigns/' + id, { signal: ctx.signal }) : Promise.resolve(null),
    ]).catch(function (err) {
      if (err.handled || !ctx.isActive()) return null;
      ui.clear(container);
      container.appendChild(err.status === 404
        ? ui.empty({ icon: 'search', title: 'No encontramos esta campaña', message: 'Puede que la hayan eliminado.', action: { label: 'Ver campañas', href: '#/campanas', variant: 'secondary' } })
        : ui.errorState(err, function () { ctx.navigate(window.location.hash); }));
      return null;
    });
    if (!results || !ctx.isActive()) return;
    ui.clear(container);

    var templates = itemsOf(results[0]);
    var caps = capInfo(results[1]);
    var filterOpts = results[2] || { cities: [], tags: [] };
    var camp = results[3];

    if (camp && camp.status !== 'borrador') {
      container.appendChild(ui.empty({ icon: 'lock', title: 'Esta campaña ya se lanzó', message: 'Solo se pueden editar los borradores. Desde el detalle puedes pausarla o cancelarla.', action: { label: 'Ver la campaña', href: '#/campanas/' + camp.id, variant: 'secondary' } }));
      return;
    }

    /* ---- Estado del formulario ---- */
    var defaultCap = caps ? Math.min(caps.max, 200) || 1 : 100;
    var s = {
      id: camp ? camp.id : null,
      templateId: camp ? camp.template.id : null,
      flyerFile: null,
      flyerSrc: camp && camp.hasFlyer ? camp.flyerUrl : null,
      hadFlyer: Boolean(camp && camp.hasFlyer),
      removeFlyer: false,
      filters: camp ? { cities: (camp.filters.cities || []).slice(), tags: (camp.filters.tags || []).slice(), stages: (camp.filters.stages || []).slice() } : { cities: [], tags: [], stages: [] },
      count: null,
      excluded: null,
    };
    if (!s.templateId) {
      var firstOk = templates.find(function (t) { return t.usableForCampaigns && t.name !== 'hello_world'; });
      if (firstOk) s.templateId = firstOk.id;
    }
    function tpl() {
      var found = templates.find(function (t) { return t.id === s.templateId; });
      if (found) return found;
      // La plantilla del borrador ya no aparece en la lista (p. ej. Meta la eliminó).
      if (camp && camp.template && camp.template.id === s.templateId) {
        return Object.assign({ usableForCampaigns: false, statusLabel: camp.template.statusLabel }, camp.template);
      }
      return null;
    }
    function needsFlyer() { var t = tpl(); return Boolean(t && t.headerFormat === 'IMAGE'); }

    /* ---- 1. Mensaje ---- */
    var nameField = ui.field({ label: 'Nombre de la campaña', name: 'name', maxlength: 80, required: true, value: camp ? camp.name : '', placeholder: 'Por ejemplo: Navidad 2026 Pasto', hint: 'Solo lo ve el equipo, no los clientes.' });
    var tplHost = h('div', { class: 'tpl-picker' });
    var tplError = h('p', { class: 'field__error', hidden: true });

    var tplQuery = '';
    var tplSearch = searchBox('Buscar plantilla por nombre o texto', function (q) { tplQuery = q; paintTemplates(); });
    function tplRow(t, reason) {
      var buttons = (t.buttons || []).length;
      var meta = h('span', { class: 'tpl-opt__meta meta-list' },
        h('span', { text: t.categoryLabel || t.category }),
        h('span', { text: HEADER_LABEL[t.headerFormat] || t.headerFormat }),
        h('span', { text: buttons ? plural(buttons, 'botón', 'botones') : 'Sin botones' }));
      var text = String(t.bodyText || '').replace(VAR_RE, '[nombre]');
      var body = h('span', { class: 'tpl-opt__body', text: text });
      // «Ver más»: el texto completo sin salir de la lista (no cambia la elegida).
      var toggle = text.length > 70 ? h('button', {
        type: 'button',
        class: 'link tpl-opt__more',
        text: 'Ver más',
        aria: { expanded: 'false' },
        onClick: function (e) {
          e.preventDefault();
          e.stopPropagation();
          var open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
          e.currentTarget.setAttribute('aria-expanded', String(open));
          e.currentTarget.textContent = open ? 'Ver menos' : 'Ver más';
          body.classList.toggle('is-open', open);
        },
      }) : null;
      if (reason) {
        return h('div', { class: 'tpl-opt tpl-opt--compact is-disabled' },
          h('span', { class: 'tpl-opt__main' },
            h('span', { class: 'tpl-opt__top' }, h('span', { class: 'tpl-opt__name', text: t.name }), ui.statusBadge('template', t.status, t.statusLabel)),
            body, toggle,
            h('span', { class: 'tpl-opt__reason' }, ui.icon('ban', { size: 14 }), h('span', { text: reason }))));
      }
      var input = h('input', { type: 'radio', name: 'templateId', value: String(t.id), class: 'tpl-opt__radio', checked: t.id === s.templateId });
      input.addEventListener('change', function () {
        if (!input.checked) return;
        s.templateId = t.id;
        tplError.hidden = true;
        onTemplateChange();
      });
      return h('label', { class: 'tpl-opt tpl-opt--compact' }, input,
        h('span', { class: 'tpl-opt__main' },
          h('span', { class: 'tpl-opt__top' },
            h('span', { class: 'tpl-opt__name', text: t.name }),
            t.isExample ? ui.badge('Ejemplo', 'warn', { dot: false }) : null,
            meta),
          body, toggle));
    }
    function paintTemplates() {
      ui.clear(tplHost);
      if (!templates.length) {
        tplSearch.hidden = true;
        var canSync = ctx.can('templates.manage');
        tplHost.appendChild(ui.empty({
          icon: 'scroll',
          compact: true,
          title: 'No hay plantillas todavía',
          message: ctx.session.whatsappMode === 'simulado'
            ? 'Sincroniza para crear las dos plantillas de ejemplo del modo simulado.'
            : 'Sincroniza para traer las plantillas aprobadas en Meta.',
          action: canSync ? { label: 'Sincronizar plantillas', icon: 'refresh', variant: 'secondary', onClick: function (e) {
            ui.withBusy(e.currentTarget, async function () {
              var res = await api.post('/api/templates/sync', {});
              templates = itemsOf(res);
              var ok = templates.find(function (t) { return t.usableForCampaigns && t.name !== 'hello_world'; });
              if (ok && !s.templateId) s.templateId = ok.id;
              ui.toast('Plantillas sincronizadas.', 'ok');
              paintTemplates();
              onTemplateChange();
            });
          } } : null,
        }));
        return;
      }
      var usable = templates.filter(function (t) { return !unusableReason(t); });
      var blocked = templates.filter(function (t) { return unusableReason(t); });
      tplSearch.hidden = usable.length < 5;
      var match = function (t) { return !tplQuery || fold(t.name + ' ' + (t.bodyText || '')).indexOf(tplQuery) >= 0; };
      var shown = usable.filter(function (t) { return match(t) || t.id === s.templateId; });
      var box = h('div', { class: 'tpl-list', role: 'radiogroup', aria: { label: 'Plantillas que se pueden usar' } });
      if (!usable.length) {
        box.appendChild(h('p', { class: 'tpl-list__empty', text: 'Ninguna plantilla se puede usar todavía. Revisa abajo por qué.' }));
      } else if (!shown.length) {
        box.appendChild(h('p', { class: 'tpl-list__empty', text: 'Ninguna plantilla coincide con la búsqueda.' }));
      }
      shown.forEach(function (t) { box.appendChild(tplRow(t, null)); });
      tplHost.appendChild(box);
      if (blocked.length) {
        var more = h('details', { class: 'tpl-blocked' },
          h('summary', { text: plural(blocked.length, 'plantilla no se puede usar', 'plantillas no se pueden usar') + ' en campañas: ver por qué' }),
          h('div', { class: 'tpl-list tpl-list--blocked' }, blocked.map(function (t) { return tplRow(t, unusableReason(t)); })));
        tplHost.appendChild(more);
      }
    }

    var step1 = stepCard('Mensaje', 'Ponle un nombre y elige la plantilla aprobada que se va a enviar.',
      h('div', { class: 'stack' }, nameField,
        h('div', { class: 'field' }, h('span', { class: 'field__label', text: 'Plantilla' }), tplSearch, tplHost, tplError)));

    /* ---- 2. Flyer ---- */
    var fileInput = h('input', { type: 'file', accept: 'image/jpeg,image/png', class: 'sr-only', id: ui.uid('flyer') });
    var flyerBox = h('div', { class: 'flyer-drop' });
    var flyerError = h('p', { class: 'field__error', hidden: true, aria: { live: 'polite' } });
    function setFlyerError(msg) {
      ui.clear(flyerError);
      if (msg) { flyerError.appendChild(ui.icon('alert')); flyerError.appendChild(h('span', { text: msg })); }
      flyerError.hidden = !msg;
    }
    function paintFlyer() {
      ui.clear(flyerBox);
      var pick = h('label', { class: 'btn btn--secondary', for: fileInput.id }, ui.icon('upload'), h('span', { class: 'btn__text', text: s.flyerSrc ? 'Cambiar imagen' : 'Elegir imagen' }));
      flyerBox.classList.toggle('has-file', Boolean(s.flyerSrc));
      if (s.flyerSrc) {
        var info = s.flyerFile
          ? [h('span', { class: 'flyer-drop__name', text: s.flyerFile.name }), h('span', { class: 'flyer-drop__size', text: sizeText(s.flyerFile.size) })]
          : [h('span', { class: 'flyer-drop__name', text: 'Flyer guardado' }), h('span', { class: 'flyer-drop__size', text: 'Ya está en la campaña' })];
        flyerBox.appendChild(h('img', { class: 'flyer-drop__thumb', src: s.flyerSrc, alt: 'Flyer elegido' }));
        flyerBox.appendChild(h('div', { class: 'flyer-drop__info' }, info,
          h('div', { class: 'cluster' }, pick,
            ui.button('Quitar', { icon: 'trash', variant: 'danger-ghost', onClick: function () {
              s.flyerFile = null;
              s.flyerSrc = null;
              s.removeFlyer = s.hadFlyer;
              fileInput.value = '';
              paintFlyer();
              paintPreview();
              paintSummary();
            } }))));
      } else {
        flyerBox.appendChild(h('div', { class: 'flyer-drop__empty' },
          h('span', { class: 'flyer-drop__icon' }, ui.icon('upload')),
          h('p', { class: 'flyer-drop__title', text: 'Sube el flyer de la campaña' }),
          h('p', { class: 'field__hint', text: 'JPG o PNG de máximo 5 MB. Se ve mejor cuadrado o vertical. También puedes arrastrarlo aquí.' }),
          pick));
      }
    }
    async function takeFile(file) {
      setFlyerError(null);
      if (!file) return;
      if (file.size > MAX_FLYER) { setFlyerError('La imagen pesa ' + sizeText(file.size) + '. El máximo es 5 MB: redúcela e intenta de nuevo.'); return; }
      var type = await sniffImage(file);
      if (!type) { setFlyerError('El archivo no es una imagen JPG o PNG.'); return; }
      var url = URL.createObjectURL(file);
      blobUrls.push(url);
      s.flyerFile = file;
      s.flyerSrc = url;
      s.removeFlyer = false;
      paintFlyer();
      paintPreview();
      paintSummary();
    }
    fileInput.addEventListener('change', function () { takeFile(fileInput.files && fileInput.files[0]); });
    flyerBox.addEventListener('dragover', function (e) { e.preventDefault(); flyerBox.classList.add('is-over'); });
    flyerBox.addEventListener('dragleave', function () { flyerBox.classList.remove('is-over'); });
    flyerBox.addEventListener('drop', function (e) {
      e.preventDefault();
      flyerBox.classList.remove('is-over');
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) takeFile(f);
    });
    var step2 = stepCard('Flyer', 'Esta plantilla lleva una imagen arriba del texto.', h('div', { class: 'stack stack--sm' }, fileInput, flyerBox, flyerError));

    /* ---- Vista previa ---- */
    var previewHost = h('div', { class: 'wz-preview__phone' });
    function paintPreview() {
      ui.clear(previewHost);
      previewHost.appendChild(messagePreview(tpl(), { flyerSrc: s.flyerSrc }));
    }
    /* ---- Prueba: el mensaje real a un solo número del equipo ---- */
    var TEST_KEY = 'cofinal.testPhone';
    var savedTestPhone = '';
    try { savedTestPhone = window.localStorage.getItem(TEST_KEY) || ''; } catch (e) { savedTestPhone = ''; }
    var testField = ui.field({
      label: 'Celular de prueba',
      name: 'testPhone',
      type: 'tel',
      autocomplete: 'tel',
      maxlength: 20,
      placeholder: 'Por ejemplo: 316 353 5347',
      value: savedTestPhone,
      hint: 'Le llega igual que a los clientes, con el flyer. Úsalo solo con celulares del equipo.',
    });
    var testResult = h('p', { class: 'wz-test__result', aria: { live: 'polite' }, hidden: true });
    var testBtn = ui.button('Enviar prueba', {
      variant: 'secondary',
      icon: 'send',
      onClick: function (e) {
        var btn = e.currentTarget;
        testResult.hidden = true;
        testField.setError('');
        var t = tpl();
        if (!t || unusableReason(t)) {
          testField.setError('Elige primero una plantilla que se pueda usar.');
          return;
        }
        var phone = testField.input.value.trim();
        if (!phone) { testField.setError('Escribe el celular para la prueba.'); testField.input.focus(); return; }
        var fd = new FormData();
        fd.append('templateId', String(t.id));
        fd.append('phone', phone);
        if (t.headerFormat === 'IMAGE') {
          if (s.flyerFile) fd.append('flyer', s.flyerFile, s.flyerFile.name);
          else if (s.id && s.hadFlyer && !s.removeFlyer) fd.append('campaignId', String(s.id));
          else { setFlyerError('Sube el flyer para mandar la prueba.'); flyerBox.scrollIntoView({ block: 'center' }); return; }
        }
        ui.withBusy(btn, async function () {
          try {
            var res = await api.upload('/api/campaigns/test', fd);
            try { window.localStorage.setItem(TEST_KEY, phone); } catch (e2) { /* sin almacenamiento */ }
            testResult.textContent = 'Listo: la prueba salió a ' + res.to + '. Revisa ese WhatsApp en un momento.';
            testResult.hidden = false;
            ui.toast('Prueba enviada a ' + res.to + '.', 'ok');
          } catch (err) {
            var c = err && err.code;
            if (c === 'BAD_PHONE' || c === 'OPTED_OUT' || c === 'SUPPRESSED') { testField.setError(err.message); testField.input.focus(); return; }
            if (c === 'FLYER_REQUIRED' || c === 'BAD_FLYER' || c === 'FLYER_TOO_LARGE' || c === 'FLYER_NOT_ALLOWED') { setFlyerError(err.message); flyerBox.scrollIntoView({ block: 'center' }); return; }
            throw err;
          }
        });
      },
    });
    var testBox = h('section', { class: 'wz-test', aria: { label: 'Probar antes de lanzar' } },
      h('h3', { class: 'wz-test__title', text: 'Probar antes de lanzar' }),
      h('p', { class: 'wz-test__text', text: 'Mándate el mensaje a tu WhatsApp para ver cómo llega. No cuenta como campaña.' }),
      testField, testBtn, testResult);

    var preview = h('aside', { class: 'wz-preview', aria: { label: 'Vista previa' } },
      h('h2', { class: 'wz-preview__title', text: 'Así lo verá ' + PREVIEW_NAME }),
      previewHost,
      h('p', { class: 'wz-preview__note', text: 'El nombre cambia por el primer nombre de cada cliente. Los botones le permiten responder con un toque: «No recibir más» lo saca de futuras campañas.' }),
      testBox);

    /* ---- 3. Audiencia ---- */
    var countHost = h('div', { class: 'aud-count', aria: { live: 'polite' } });
    var audError = h('p', { class: 'field__error', hidden: true });
    var cityChips = filterOpts.places ? placePicker({
      label: 'Municipios',
      hint: 'Los municipios donde Cofinal tiene agencia. El número es cuántos contactos hay en cada uno.',
      places: filterOpts.places,
      otherCities: filterOpts.otherCities,
      selected: s.filters.cities,
      onChange: function (v) { s.filters.cities = v; recount(); },
    }) : toggleChips({
      label: 'Ciudades',
      options: (filterOpts.cities || []).map(function (c) { return { value: c, label: c }; }),
      selected: s.filters.cities,
      collapseAfter: 12,
      emptyText: 'Ningún contacto tiene ciudad registrada.',
      onChange: function (v) { s.filters.cities = v; recount(); },
    });
    var tagChips = toggleChips({
      label: 'Etiquetas',
      options: (filterOpts.tags || []).map(function (c) { return { value: c, label: c }; }),
      selected: s.filters.tags,
      collapseAfter: 12,
      emptyText: 'Ningún contacto tiene etiquetas.',
      onChange: function (v) { s.filters.tags = v; recount(); },
    });
    var stageChips = toggleChips({
      label: 'Etapas',
      options: ['base', 'lead', 'prospecto', 'aprobado', 'descartado'].map(function (k) { return { value: k, label: ui.labels.stage[k] }; }),
      selected: s.filters.stages,
      onChange: function (v) { s.filters.stages = v; recount(); },
    });
    var audSeq = 0;
    var cooldownDays = caps ? caps.cooldown : null;
    function paintCount(loading) {
      ui.clear(countHost);
      if (s.count === null) {
        countHost.appendChild(h('div', { class: 'aud-count__loading' }, h('span', { class: 'spinner', aria: { hidden: 'true' } }), h('span', { text: 'Contando personas…' })));
        return;
      }
      countHost.classList.toggle('is-loading', Boolean(loading));
      var x = s.excluded || {};
      var reasons = [];
      if (num(x.optedOut)) reasons.push(plural(x.optedOut, 'pidió no recibir más mensajes', 'pidieron no recibir más mensajes'));
      if (num(x.noOptIn)) reasons.push(plural(x.noOptIn, 'no ha autorizado mensajes por WhatsApp', 'no han autorizado mensajes por WhatsApp'));
      if (num(x.cooldown)) {
        reasons.push(plural(x.cooldown, 'recibió', 'recibieron') + ' otra campaña ' + (cooldownDays !== null ? 'en los últimos ' + plural(cooldownDays, 'día', 'días') : 'hace poco') + ' o ya ' + (num(x.cooldown) === 1 ? 'está' : 'están') + ' en otra campaña en curso');
      }
      if (num(x.anonymized)) reasons.push(plural(x.anonymized, 'fue eliminado', 'fueron eliminados') + ' por solicitud de datos');
      countHost.appendChild(h('p', { class: 'aud-count__big' },
        h('span', { class: 'aud-count__num', text: ui.formatNumber(s.count) }),
        h('span', { text: num(s.count) === 1 ? ' persona recibiría la campaña' : ' personas recibirían la campaña' })));
      if (reasons.length) {
        countHost.appendChild(h('div', { class: 'aud-count__out' },
          h('p', { class: 'text-sm text-strong', text: 'Quedan por fuera:' }),
          h('ul', { class: 'aud-count__list' }, reasons.map(function (r) { return h('li', { text: r }); }))));
      } else {
        countHost.appendChild(h('p', { class: 'text-sm text-soft', text: 'Nadie queda por fuera: todos los que cumplen los filtros autorizaron WhatsApp.' }));
      }
      if (!num(s.count)) {
        countHost.appendChild(h('p', { class: 'note note--warn' }, ui.icon('alert'), h('span', { text: 'Con estos filtros nadie recibiría la campaña. Quita alguno para ampliar la audiencia.' })));
      }
      paintPace();
      paintSummary();
    }
    var recount = ui.debounce(async function () {
      var my = ++audSeq;
      paintCount(true);
      try {
        var res = await api.post('/api/campaigns/audience', { filters: s.filters }, { signal: ctx.signal });
        if (my !== audSeq || !ctx.isActive()) return;
        s.count = num(res.count);
        s.excluded = res.excluded || {};
        audError.hidden = true;
        paintCount(false);
      } catch (err) {
        if (err.handled || my !== audSeq || !ctx.isActive()) return;
        countHost.classList.remove('is-loading');
        ui.showError(err);
      }
    }, 350);
    cleanups.push(function () { recount.cancel(); });
    var step3 = stepCard('A quién le llega', 'Sin filtros le llega a todos los contactos que autorizaron WhatsApp. Si eliges varias opciones en un grupo, basta con que cumpla una.',
      h('div', { class: 'wz-aud' },
        h('div', { class: 'stack' }, cityChips, tagChips, stageChips),
        h('div', { class: 'stack stack--sm' }, countHost, audError,
          h('p', { class: 'field__hint', text: 'La lista se congela al lanzar: los contactos que lleguen después no se suman.' }))));

    /* ---- 4. Ritmo y horario ---- */
    var capField = ui.field({
      label: 'Tope diario',
      name: 'dailyCap',
      type: 'number',
      min: 1,
      max: caps ? caps.max : undefined,
      step: 1,
      inputmode: 'numeric',
      value: camp ? camp.dailyCap : defaultCap,
      hint: caps ? 'Máximo ' + ui.formatNumber(caps.max) + ' mensajes al día.' : 'Mensajes máximos por día.',
      fieldClass: 'wz-cap',
    });
    var capExplain = h('p', { class: 'explain' });
    if (caps) {
      capExplain.textContent = 'Meta deja que la empresa le escriba primero a ' + plural(caps.limit, 'persona distinta', 'personas distintas')
        + ' cada 24 horas. Dejamos ' + ui.formatNumber(caps.margin) + ' libres para los asesores, así que una campaña puede enviar máximo '
        + ui.formatNumber(caps.max) + ' al día. Si hay otras campañas enviando, comparten ese mismo cupo.';
    } else {
      capExplain.textContent = 'El tope no puede pasar del límite diario de Meta menos el margen que fijó gerencia.';
    }
    var paceHost = h('p', { class: 'calc wz-pace', aria: { live: 'polite' } });
    var hourOpts = function (fromList) {
      var list = [];
      for (var i = fromList ? 0 : 1; i <= (fromList ? 23 : 24); i++) list.push({ value: String(i), label: hourLabel(i) });
      return list;
    };
    var fromField = ui.field({ label: 'Desde', name: 'sendFromHour', type: 'select', options: hourOpts(true), value: String(camp ? camp.sendFromHour : 8) });
    var toField = ui.field({ label: 'Hasta', name: 'sendToHour', type: 'select', options: hourOpts(false), value: String(camp ? camp.sendToHour : 19) });
    var hoursError = h('p', { class: 'field__error', hidden: true });
    var hoursInfo = h('div', { class: 'note wz-legal', aria: { live: 'polite' } });

    var scheduled = Boolean(camp && camp.startAt && new Date(camp.startAt) > new Date());
    var startParts = camp && camp.startAt ? partsIn(new Date(camp.startAt)) : null;
    var startMode = ui.segmented({
      label: 'Cuándo empieza',
      name: 'start-mode',
      options: [{ value: 'now', label: 'Apenas la lance' }, { value: 'later', label: 'Programar' }],
      value: scheduled ? 'later' : 'now',
      onChange: function (v) { scheduled = v === 'later'; startFields.hidden = !scheduled; if (scheduled && !dateField.input.value) dateField.input.value = ui.localDate(new Date()); paintHours(); paintSummary(); },
    });
    var dateField = ui.field({ label: 'Fecha', name: 'startDate', type: 'date', min: ui.localDate(new Date()), value: startParts && scheduled ? startParts.year + '-' + pad(startParts.month) + '-' + pad(startParts.day) : '' });
    var timeField = ui.field({ label: 'Hora', name: 'startTime', type: 'time', step: 300, value: startParts && scheduled ? pad(startParts.hour) + ':' + pad(startParts.minute) : '08:00' });
    var startError = h('p', { class: 'field__error', hidden: true });
    var startFields = h('div', { class: 'form-row' }, dateField, timeField);
    startFields.hidden = !scheduled;
    var startInfo = h('p', { class: 'field__hint wz-start-info', aria: { live: 'polite' } });

    function hours() { return { from: Number(fromField.input.value), to: Number(toField.input.value) }; }
    function startAtValue() {
      if (!scheduled) return '';
      var d = dateField.input.value;
      var t = timeField.input.value || '08:00';
      return d ? d + 'T' + t : '';
    }
    function startAtIso() {
      var v = startAtValue();
      if (!v) return null;
      var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v);
      if (!m) return null;
      return bogotaDate(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))), Number(m[4]) * 60 + Number(m[5])).toISOString();
    }
    function paintHours() {
      var hr = hours();
      ui.clear(hoursInfo);
      hoursError.hidden = true;
      var info = windowsInfo(hr.from, hr.to);
      if (hr.to <= hr.from) {
        hoursInfo.className = 'note note--danger wz-legal';
        hoursInfo.appendChild(ui.icon('alert'));
        hoursInfo.appendChild(h('p', { text: 'La hora final debe ser después de la inicial.' }));
      } else if (info.none) {
        hoursInfo.className = 'note note--danger wz-legal';
        hoursInfo.appendChild(ui.icon('alert'));
        hoursInfo.appendChild(h('p', { text: 'Con este horario la campaña nunca saldría. ' + LEGAL_TEXT }));
      } else {
        hoursInfo.className = 'note wz-legal';
        hoursInfo.appendChild(ui.icon('info'));
        hoursInfo.appendChild(h('div', { class: 'stack stack--sm' },
          h('p', { text: LEGAL_TEXT + ' La campaña envía solo donde se cruzan tu horario y esa franja.' }),
          h('p', null, h('strong', { text: dot('Con tu horario sale ' + info.text) }))));
      }
      var next = nextSend(hr.from, hr.to, startAtIso());
      startInfo.textContent = next.at ? dot('Primer envío posible: ' + whenText(next.at)) : '';
      paintPace();
      paintSummary();
    }
    fromField.input.addEventListener('change', paintHours);
    toField.input.addEventListener('change', paintHours);
    dateField.input.addEventListener('change', paintHours);
    timeField.input.addEventListener('change', paintHours);

    function capValue() { return Number(capField.input.value); }
    function daysNeeded() {
      var cap = capValue();
      return s.count && cap > 0 ? Math.ceil(s.count / cap) : 0;
    }
    function paintPace() {
      ui.clear(paceHost);
      var cap = capValue();
      if (!cap || cap < 1 || s.count === null) { paceHost.hidden = true; return; }
      paceHost.hidden = false;
      if (!s.count) { paceHost.appendChild(document.createTextNode('Cuando haya personas en la audiencia, aquí verás cuántos días tarda.')); return; }
      var days = daysNeeded();
      var hr = hours();
      var info = windowsInfo(hr.from, hr.to);
      var end = sendDayAfter(hr.from, hr.to, startAtIso(), days);
      ui.append(paceHost, [
        'Con ', h('strong', { text: ui.formatNumber(s.count) }), num(s.count) === 1 ? ' persona y ' : ' personas y ',
        h('strong', { text: ui.formatNumber(cap) }), ' al día, tarda ',
        h('strong', { text: days === 1 ? '1 día' : 'unos ' + days + ' días' }), ' de envío',
        info.days ? ' (' + info.days + ')' : '',
        end ? '; terminaría hacia el ' + ui.formatLongDate(end) + '.' : '.',
      ]);
    }
    capField.input.addEventListener('input', function () { capField.setError(null); paintPace(); paintSummary(); });

    var step4 = stepCard('Ritmo y horario', 'Las campañas salen poco a poco para cuidar la calidad del número.',
      h('div', { class: 'stack' },
        h('div', { class: 'stack stack--sm' }, capField, capExplain, paceHost),
        h('div', { class: 'stack stack--sm' },
          h('span', { class: 'field__label', text: 'Horario de envío' }),
          h('div', { class: 'form-row wz-hours' }, fromField, toField),
          hoursError,
          hoursInfo),
        h('div', { class: 'stack stack--sm' },
          h('span', { class: 'field__label', text: 'Cuándo empieza' }),
          startMode, startFields, startError, startInfo)));

    /* ---- 5. Revisar y lanzar ---- */
    var summary = h('dl', { class: 'kv wz-summary' });
    var saveBtn = ui.button('Guardar borrador', { icon: 'check', variant: 'secondary' });
    var launchBtn = ui.button('Lanzar campaña', { icon: 'send', variant: 'primary' });
    function paintSummary() {
      ui.clear(summary);
      var t = tpl();
      var hr = hours();
      var info = windowsInfo(hr.from, hr.to);
      var next = nextSend(hr.from, hr.to, startAtIso());
      var add = function (k, v) { summary.appendChild(h('dt', { text: k })); summary.appendChild(h('dd', { text: v })); };
      add('Plantilla', t ? t.name : 'Sin elegir');
      if (needsFlyer()) add('Flyer', s.flyerSrc ? 'Listo' : 'Falta subirlo');
      var f = filtersText(s.filters);
      add('Audiencia', (s.count === null ? 'Contando…' : plural(s.count, 'persona', 'personas')) + (f.length ? ' (' + f.join('; ') + ')' : ', sin filtros'));
      add('Ritmo', capValue() > 0 ? 'Máximo ' + ui.formatNumber(capValue()) + ' por día' + (daysNeeded() ? (daysNeeded() === 1 ? ', 1 día de envío' : ', unos ' + daysNeeded() + ' días de envío') : '') : 'Falta el tope diario');
      add('Horario', info.none || hr.to <= hr.from ? 'Revisa el horario' : capitalize(info.text));
      add('Inicio', next.at ? capitalize(whenText(next.at)) : '—');
    }
    var step5 = stepCard('Revisar y lanzar', 'Puedes guardarla como borrador y lanzarla después. Al lanzar te pediremos tu código de verificación.',
      h('div', { class: 'stack' }, summary, h('div', { class: 'form-actions' }, saveBtn, launchBtn)), 'wz-step--final');

    /* ---- Armado ---- */
    var steps = [step1, step2, step3, step4, step5];
    var wizard = h('form', { class: 'wizard', novalidate: true },
      step1, step2, preview, step3, step4, step5);
    wizard.addEventListener('submit', function (e) { e.preventDefault(); });
    container.appendChild(wizard);

    function renumber() {
      var n = 0;
      steps.forEach(function (st) { if (!st.hidden) { n += 1; st.numEl.textContent = String(n); } });
    }
    function onTemplateChange() {
      step2.hidden = !needsFlyer();
      renumber();
      paintPreview();
      paintSummary();
    }

    paintTemplates();
    paintFlyer();
    onTemplateChange();
    paintHours();
    paintCount(false);
    recount();

    /* ---- Validar, guardar, lanzar ---- */
    function setFieldError(el, msg) {
      ui.clear(el);
      if (msg) { el.appendChild(ui.icon('alert')); el.appendChild(h('span', { text: msg })); }
      el.hidden = !msg;
    }
    function validate() {
      var problems = [];
      nameField.setError(null); capField.setError(null);
      setFieldError(tplError, null); setFieldError(hoursError, null); setFieldError(startError, null);
      var name = nameField.input.value.trim();
      if (!name) { nameField.setError('Escribe un nombre para la campaña.'); problems.push(nameField.input); }
      var t = tpl();
      if (!t) { setFieldError(tplError, 'Elige una plantilla aprobada.'); problems.push(tplHost); }
      else if (unusableReason(t)) { setFieldError(tplError, unusableReason(t)); problems.push(tplHost); }
      if (needsFlyer() && !s.flyerSrc) { setFlyerError('Esta plantilla lleva imagen: sube el flyer (JPG o PNG, máximo 5 MB).'); problems.push(flyerBox); }
      var cap = capValue();
      if (!Number.isInteger(cap) || cap < 1) { capField.setError('Escribe un número entero mayor que cero.'); problems.push(capField.input); }
      else if (caps && cap > caps.max) { capField.setError('El máximo es ' + ui.formatNumber(caps.max) + ' al día (límite de Meta menos el margen).'); problems.push(capField.input); }
      var hr = hours();
      if (hr.to <= hr.from) { setFieldError(hoursError, 'La hora final debe ser después de la inicial.'); problems.push(fromField.input); }
      else if (windowsInfo(hr.from, hr.to).none) { setFieldError(hoursError, 'Ese horario no se cruza con la franja legal: la campaña nunca saldría.'); problems.push(fromField.input); }
      if (scheduled && !dateField.input.value) { setFieldError(startError, 'Elige la fecha de inicio.'); problems.push(dateField.input); }
      if (problems.length) {
        var first = problems[0];
        if (first.focus) { first.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(function () { if (first.focus) first.focus({ preventScroll: true }); }, 250); }
        ui.toast(problems.length === 1 ? 'Revisa el dato marcado.' : 'Revisa los ' + problems.length + ' datos marcados.', 'warn');
      }
      return !problems.length;
    }

    function showServerError(err) {
      var c = err && err.code;
      if (c === 'BAD_NAME') { nameField.setError(err.message); nameField.input.focus(); return; }
      if (c === 'BAD_TEMPLATE') { setFieldError(tplError, err.message); tplHost.scrollIntoView({ block: 'center' }); return; }
      if (c === 'FLYER_REQUIRED' || c === 'BAD_FLYER' || c === 'FLYER_TOO_LARGE' || c === 'FLYER_NOT_ALLOWED') { setFlyerError(err.message); flyerBox.scrollIntoView({ block: 'center' }); return; }
      if (c === 'CAP_TOO_HIGH' || c === 'BAD_CAP') { capField.setError(err.message); capField.input.focus(); return; }
      if (c === 'BAD_HOURS') { setFieldError(hoursError, err.message); fromField.input.focus(); return; }
      if (c === 'BAD_START') { setFieldError(startError, err.message); dateField.input.focus(); return; }
      if (c === 'BAD_FILTERS') { setFieldError(audError, err.message); return; }
      ui.showError(err);
    }

    async function save() {
      var t = tpl();
      var hr = hours();
      var fd = new FormData();
      fd.append('name', nameField.input.value.trim());
      fd.append('templateId', String(s.templateId));
      fd.append('filters', JSON.stringify(s.filters));
      fd.append('dailyCap', String(capValue()));
      fd.append('sendFromHour', String(hr.from));
      fd.append('sendToHour', String(hr.to));
      fd.append('startAt', startAtValue());
      var image = t && t.headerFormat === 'IMAGE';
      if (s.id && s.hadFlyer && !s.flyerFile && (s.removeFlyer || !image)) fd.append('removeFlyer', 'true');
      if (image && s.flyerFile) fd.append('flyer', s.flyerFile, s.flyerFile.name);
      var res = s.id
        ? await api.upload('/api/campaigns/' + s.id, fd, { method: 'PATCH' })
        : await api.upload('/api/campaigns', fd);
      s.id = res.id;
      s.hadFlyer = Boolean(res.hasFlyer);
      s.flyerFile = null;
      s.removeFlyer = false;
      if (res.hasFlyer && !s.flyerSrc) s.flyerSrc = res.flyerUrl;
      return res;
    }

    saveBtn.addEventListener('click', async function () {
      if (!validate()) return;
      ui.setBusy(saveBtn, true);
      try {
        var res = await save();
        if (!ctx.isActive()) return;
        ui.toast('Borrador guardado.', 'ok');
        ctx.navigate('campanas/' + res.id);
      } catch (err) {
        if (!err.handled) showServerError(err);
      } finally {
        ui.setBusy(saveBtn, false);
      }
    });

    launchBtn.addEventListener('click', async function () {
      if (!validate()) return;
      if (s.count === 0) {
        setFieldError(audError, 'Con estos filtros nadie recibiría la campaña. Quita alguno o guárdala como borrador.');
        countHost.scrollIntoView({ block: 'center', behavior: 'smooth' });
        ui.toast('Nadie recibiría la campaña: revisa «A quién le llega».', 'warn');
        return;
      }
      ui.setBusy(launchBtn, true);
      var saved;
      try {
        saved = await save();
      } catch (err) {
        ui.setBusy(launchBtn, false);
        if (!err.handled) showServerError(err);
        return;
      }
      if (!ctx.isActive()) return;
      history.replaceState(null, '', '#/campanas/' + saved.id + '/editar');
      ctx.setTitle('Editar campaña');
      ctx.setBack('#/campanas/' + saved.id);
      ui.setBusy(launchBtn, false);
      var result = await launchFlow(saved, ctx, s.count);
      if (!ctx.isActive()) return;
      if (result) ctx.navigate('campanas/' + saved.id);
      else ui.toast('La campaña quedó guardada como borrador. Lánzala cuando quieras.', 'info');
    });
  }

  /** Confirma con resumen y código de 2 pasos. Devuelve la respuesta o null. */
  async function launchFlow(c, ctx, knownCount) {
    var count = knownCount;
    try {
      var aud = await api.post('/api/campaigns/audience', { filters: c.filters }, { signal: ctx.signal });
      count = num(aud.count);
    } catch (err) {
      if (err.handled) return null;
    }
    if (count === 0) {
      ui.toast('Con estos filtros nadie recibiría la campaña. Edítala para ampliar la audiencia.', 'warn');
      return null;
    }
    var info = windowsInfo(c.sendFromHour, c.sendToHour);
    var days = count ? Math.ceil(count / Math.max(1, c.dailyCap)) : 0;
    var start = c.startAt && new Date(c.startAt) > new Date() ? c.startAt : null;
    var next = nextSend(c.sendFromHour, c.sendToHour, start);
    var msg = (count === null || count === undefined ? 'Se enviará a los contactos que cumplan los filtros' : 'Se enviará a ' + plural(count, 'persona', 'personas'))
      + ', máximo ' + ui.formatNumber(c.dailyCap) + ' por día, ' + (info.days || 'de lunes a sábado') + ' en la franja legal'
      + (days > 1 ? ' (unos ' + days + ' días de envío)' : '') + '. '
      + (next.at ? (next.now ? 'Empieza a salir ahora mismo. ' : dot('El primer envío sale ' + whenText(next.at)) + ' ') : '')
      + 'Escribe el código de tu aplicación de autenticación para lanzarla.';
    var res = await ui.askCode({
      title: 'Lanzar «' + c.name + '»',
      message: msg,
      confirmText: 'Lanzar campaña',
      onSubmit: function (code) { return api.post('/api/campaigns/' + c.id + '/launch', { code: code }); },
    });
    if (!res) return null;
    ui.toast('Campaña lanzada a ' + plural(res.recipients, 'persona', 'personas') + '.', 'ok');
    return res;
  }

  /* =======================================================================
   * Detalle
   * ===================================================================== */
  async function renderDetail(container, id, ctx) {
    ctx.setTitle('Campaña');
    ctx.setBack('#/campanas');
    var canManage = ctx.can('campaigns.manage');
    var c = null;
    var recipientsReady = false;

    var head = h('section', { class: 'card camp-head', aria: { label: 'Estado de la campaña' } });
    var progressCard = h('section', { class: 'card', aria: { label: 'Avance' } });
    var metricsCard = h('section', { class: 'card', aria: { label: 'Resultados' } });
    var previewCard = h('section', { class: 'card camp-preview', aria: { label: 'Mensaje' } });
    var configCard = h('section', { class: 'card', aria: { label: 'Configuración' } });
    var recipientsCard = h('section', { class: 'card card--flush', aria: { label: 'Destinatarios' } });

    container.appendChild(ui.skeleton({ kind: 'cards', count: 3 }));

    async function load(silent) {
      try {
        var data = await api.get('/api/campaigns/' + id, { signal: ctx.signal });
        if (!ctx.isActive()) return;
        var first = !c;
        var statusChanged = c && c.status !== data.status;
        c = data;
        if (first) {
          ui.clear(container);
          container.appendChild(head);
          container.appendChild(h('div', { class: 'camp-grid camp-grid--stats' }, progressCard, metricsCard));
          container.appendChild(h('div', { class: 'camp-grid camp-grid--preview' }, previewCard, configCard));
          container.appendChild(recipientsCard);
        }
        ctx.setTitle(c.name);
        // Un borrador no tiene avance ni resultados: no se muestran tarjetas vacías.
        progressCard.parentNode.hidden = c.status === 'borrador';
        paintHead();
        paintProgress();
        paintMetrics();
        if (first || statusChanged) { paintPreview(); paintConfig(); }
        if (first || statusChanged || !recipientsReady) paintRecipients();
      } catch (err) {
        if (err.handled || !ctx.isActive()) return;
        if (silent) return;
        ui.clear(container);
        container.appendChild(err.status === 404
          ? ui.empty({ icon: 'search', title: 'No encontramos esta campaña', message: 'Puede que la hayan eliminado o que el enlace esté incompleto.', action: { label: 'Ver campañas', href: '#/campanas', variant: 'secondary' } })
          : ui.errorState(err, function () { load(false); }));
      }
    }

    function act(label, fn) {
      return async function (e) {
        var btn = e.currentTarget;
        await ui.withBusy(btn, async function () {
          var res = await fn();
          if (res === false || !ctx.isActive()) return;
          if (res && res.id) { c = res; }
          await load(true);
          paintPreview();
          paintConfig();
          paintRecipients();
          if (label) ui.toast(label, 'ok');
        });
      };
    }

    function paintHead() {
      ui.clear(head);
      var m = c.metrics || {};
      var line = stateLine(c, true);
      var when = c.status === 'borrador'
        ? 'Creada el ' + ui.formatDateTime(c.createdAt) + (c.createdBy ? ' por ' + c.createdBy.fullName : '')
        : 'Lanzada el ' + ui.formatDateTime(c.launchedAt) + (c.createdBy ? ' (creada por ' + c.createdBy.fullName + ')' : '');
      head.appendChild(h('div', { class: 'camp-head__top' },
        h('div', { class: 'stack stack--sm' },
          h('div', { class: 'cluster' }, ui.statusBadge('campaign', c.status, c.statusLabel), h('span', { class: 'text-sm text-soft', text: when }))),
        canManage ? actionsFor() : null));
      if (line) {
        var tone = line.tone === 'ok' ? 'note--ok' : line.tone === 'warn' ? 'note--warn' : line.tone === 'muted' ? 'note--plain' : '';
        var extra = null;
        if (line.waiting) extra = h('p', { text: 'Esta campaña sale ' + windowsInfo(c.sendFromHour, c.sendToHour).text + ': su horario dentro de la franja que permite la Ley 2300 de 2023. Nunca sale domingos ni festivos.' });
        if (c.status === 'pausada') extra = h('p', { text: 'Mientras esté pausada no sale nada. Al reanudar sigue con los ' + plural(m.pendiente, 'pendiente', 'pendientes') + '.' });
        head.appendChild(h('div', { class: ['note', tone, 'camp-head__note'], role: 'status' }, ui.icon(line.icon),
          h('div', { class: 'stack stack--sm' }, h('p', null, h('strong', { text: line.text })), extra)));
      }
    }

    function actionsFor() {
      var box = h('div', { class: 'cluster camp-head__actions' });
      if (c.status === 'borrador') {
        box.appendChild(ui.button('Eliminar borrador', { icon: 'trash', variant: 'danger-ghost', onClick: async function (e) {
          var ok = await ui.confirm({ title: '¿Eliminar este borrador?', message: '«' + c.name + '» se borra por completo. No se puede deshacer.', confirmText: 'Eliminar borrador', danger: true });
          if (!ok) return;
          await ui.withBusy(e.currentTarget, async function () {
            await api.del('/api/campaigns/' + c.id);
            ui.toast('Borrador eliminado.', 'ok');
            ctx.navigate('campanas');
          });
        } }));
        box.appendChild(ui.button('Editar', { icon: 'edit', variant: 'secondary', href: '#/campanas/' + c.id + '/editar' }));
        box.appendChild(ui.button('Lanzar campaña', { icon: 'send', variant: 'primary', onClick: async function () {
          var res = await launchFlow(c, ctx, null);
          if (res && ctx.isActive()) { c = res.campaign || c; await load(true); paintPreview(); paintConfig(); paintRecipients(); }
        } }));
      }
      if (c.status === 'enviando') {
        box.appendChild(ui.button('Cancelar campaña', { icon: 'x', variant: 'danger-ghost', onClick: cancelFlow }));
        box.appendChild(withIcon(ui.button('Pausar', { variant: 'secondary', onClick: act('Campaña pausada.', async function () {
          var ok = await ui.confirm({ title: '¿Pausar la campaña?', message: 'Deja de enviar ya mismo. Los pendientes esperan hasta que la reanudes.', confirmText: 'Pausar campaña' });
          if (!ok) return false;
          return api.post('/api/campaigns/' + c.id + '/pause', {});
        }) }), PAUSE));
      }
      if (c.status === 'pausada') {
        box.appendChild(ui.button('Cancelar campaña', { icon: 'x', variant: 'danger-ghost', onClick: cancelFlow }));
        box.appendChild(withIcon(ui.button('Reanudar', { variant: 'primary', onClick: act('Campaña reanudada.', async function () {
          var info = windowsInfo(c.sendFromHour, c.sendToHour);
          var next = nextSend(c.sendFromHour, c.sendToHour, null);
          var ok = await ui.confirm({
            title: '¿Reanudar la campaña?',
            message: 'Sigue con los ' + plural((c.metrics || {}).pendiente, 'pendiente', 'pendientes') + ', ' + dot(info.text || '') + ' '
              + (next.at ? (next.now ? 'Empieza a salir ahora mismo.' : dot('El próximo envío sale ' + whenText(next.at))) : ''),
            confirmText: 'Reanudar campaña',
          });
          if (!ok) return false;
          return api.post('/api/campaigns/' + c.id + '/resume', {});
        }) }), PLAY));
      }
      return box.children.length ? box : null;
    }

    async function cancelFlow(e) {
      var btn = e.currentTarget;
      var pending = num((c.metrics || {}).pendiente);
      var ok = await ui.confirm({
        title: '¿Cancelar la campaña?',
        message: (pending ? plural(pending, 'persona pendiente no la recibirá', 'personas pendientes no la recibirán') + '. ' : '') + 'Lo que ya salió no se puede recoger. No se puede deshacer.',
        confirmText: 'Cancelar campaña',
        cancelText: 'Volver',
        danger: true,
      });
      if (!ok) return;
      await ui.withBusy(btn, async function () {
        await api.post('/api/campaigns/' + c.id + '/cancel', {});
        if (!ctx.isActive()) return;
        await load(true);
        paintPreview();
        paintConfig();
        paintRecipients();
        ui.toast('Campaña cancelada.', 'ok');
      });
    }

    function paintProgress() {
      ui.clear(progressCard);
      var m = c.metrics || {};
      var total = num(m.total);
      progressCard.appendChild(h('div', { class: 'card__head card__head--stack' }, h('h2', { class: 'card__title', text: 'Avance' })));
      if (c.status === 'borrador') {
        progressCard.appendChild(ui.empty({ icon: 'send', compact: true, title: 'Todavía no sale', message: 'Los destinatarios se fijan al lanzar. Aquí verás cuántos van y cuánto falta.' }));
        return;
      }
      progressCard.appendChild(h('div', { class: 'sending__head' },
        h('div', null,
          h('div', { class: 'sending__big' },
            h('span', { class: 'sending__num', text: ui.formatNumber(m.enviado) }),
            h('span', { class: 'sending__of', text: 'de ' + plural(total, 'persona', 'personas') })),
          h('p', { class: 'text-sm text-soft', text: 'ya recibieron el mensaje (enviados)' })),
        ui.badge(ui.formatPercent(m.enviado, total), c.status === 'pausada' ? 'warn' : 'ok', { dot: false })));
      progressCard.appendChild(ui.progress({ value: num(m.enviado), max: total, size: 'lg', tone: c.status === 'pausada' ? 'warn' : 'ok', valueText: false, ariaLabel: 'Enviados de ' + c.name }));
      var cap = num(c.dailyCap);
      var active = c.status === 'enviando' || c.status === 'pausada';
      var stats = h('div', { class: 'grid grid--stats camp-progress__stats' },
        active ? ui.stat({ label: 'Pendientes', value: num(m.pendiente), box: true }) : ui.stat({ label: 'Destinatarios', value: total, hint: c.status === 'cancelada' ? ui.formatNumber(m.omitido) + ' no salieron' : null, box: true }),
        active
          ? ui.stat({ label: 'Hoy', value: ui.formatNumber(m.sentToday) + ' de ' + ui.formatNumber(cap), hint: 'tope diario', box: true })
          : ui.stat({ label: 'Tope diario', value: cap, box: true }),
        active
          ? ui.stat({
            label: 'Faltan',
            value: num(m.pendiente) ? plural(m.estimatedDaysLeft, 'día', 'días') : 'Nada',
            hint: num(m.pendiente) ? 'de envío, aprox.' : 'ya salió todo',
            box: true,
          })
          : ui.stat({ label: c.status === 'cancelada' ? 'Cancelada' : 'Terminó', value: c.finishedAt ? ui.formatDate(c.finishedAt) : '—', box: true }));
      progressCard.appendChild(stats);
    }

    function paintMetrics() {
      ui.clear(metricsCard);
      var m = c.metrics || {};
      var total = num(m.total);
      var sent = num(m.enviado);
      metricsCard.appendChild(h('div', { class: 'card__head card__head--stack' },
        h('h2', { class: 'card__title', text: 'Resultados' }),
        h('p', { class: 'card__sub', text: 'Cifras acumuladas: un mensaje leído también cuenta como entregado y enviado.' })));
      if (c.status === 'borrador') {
        metricsCard.appendChild(ui.empty({ icon: 'signal', compact: true, title: 'Sin resultados todavía', message: 'Cuando la campaña salga verás entregados, leídos, respuestas y bajas.' }));
        return;
      }
      var ofSent = function (v) { return sent ? ui.formatPercent(v, sent) + ' de los enviados' : 'Sin envíos aún'; };
      var ofTotal = function (v) { return total ? ui.formatPercent(v, total) + ' del total' : ''; };
      var box = function (label, v, hint, tone) {
        var el = ui.stat({ label: label, value: num(v), hint: hint, box: true });
        if (tone) el.classList.add('stat--' + tone);
        return el;
      };
      metricsCard.appendChild(h('div', { class: 'grid grid--stats camp-metrics' },
        box('Enviados', m.enviado, ofTotal(m.enviado)),
        box('Entregados', m.entregado, ofSent(m.entregado)),
        box('Leídos', m.leido, ofSent(m.leido)),
        box('Respondieron', m.respondio, ofSent(m.respondio)),
        box('Interesados', m.interesados, ofSent(m.interesados), 'accent'),
        box('Bajas', m.bajas, ofSent(m.bajas)),
        box('Fallidos', m.fallido, ofTotal(m.fallido), num(m.fallido) ? 'danger' : null),
        box('Omitidos', m.omitido, ofTotal(m.omitido))));
    }

    function paintPreview() {
      ui.clear(previewCard);
      previewCard.appendChild(h('div', { class: 'card__head card__head--stack' },
        h('h2', { class: 'card__title', text: 'Mensaje' }),
        h('p', { class: 'card__sub', text: 'Plantilla ' + c.template.name + '. Así le llega a cada cliente, con su primer nombre.' })));
      previewCard.appendChild(h('div', { class: 'camp-preview__phone' }, messagePreview(c.template, {
        flyerSrc: c.hasFlyer ? c.flyerUrl : null,
        slotText: 'Falta el flyer',
        at: c.launchedAt || c.createdAt,
      })));
    }

    function paintConfig() {
      ui.clear(configCard);
      var f = filtersText(c.filters);
      var info = windowsInfo(c.sendFromHour, c.sendToHour);
      var dl = h('dl', { class: 'kv camp-config' });
      var add = function (k, v) { dl.appendChild(h('dt', { text: k })); dl.appendChild(h('dd', null, v)); };
      add('Plantilla', c.template.name + ' (' + (c.template.statusLabel || c.template.status) + ')');
      add('Audiencia', f.length ? h('span', { class: 'stack stack--sm' }, f.map(function (x) { return h('span', { text: x }); })) : 'Todos los contactos con autorización');
      var recipientsValue = h('span', { text: c.status === 'borrador' ? 'Se fijan al lanzar' : plural(c.totalRecipients, 'persona', 'personas') });
      add('Destinatarios', recipientsValue);
      add('Tope diario', ui.formatNumber(c.dailyCap) + ' mensajes');
      add('Horario', hourLabel(c.sendFromHour) + ' a ' + hourLabel(c.sendToHour));
      add('Sale', info.none ? 'Nunca: el horario no se cruza con la franja legal' : capitalize(info.text));
      var futureStart = c.startAt && new Date(c.startAt) > new Date();
      add('Inicio', c.status === 'borrador' && !futureStart ? 'Apenas la lances' : ui.formatDateTime(c.startAt));
      if (c.launchedAt) add('Lanzada', ui.formatDateTime(c.launchedAt));
      if (c.finishedAt) add(c.status === 'cancelada' ? 'Cancelada' : 'Terminó', ui.formatDateTime(c.finishedAt));
      if (c.createdBy) add('Creada por', c.createdBy.fullName);
      configCard.appendChild(h('div', { class: 'card__head card__head--stack' }, h('h2', { class: 'card__title', text: 'Configuración' })));
      configCard.appendChild(dl);
      if (c.status === 'borrador') {
        api.post('/api/campaigns/audience', { filters: c.filters }, { signal: ctx.signal }).then(function (res) {
          if (!ctx.isActive()) return;
          recipientsValue.textContent = 'Se fijan al lanzar. Hoy serían ' + plural(res.count, 'persona', 'personas') + '.';
        }).catch(function () { /* se queda el texto general */ });
      }
    }

    function paintRecipients() {
      recipientsReady = true;
      ui.clear(recipientsCard);
      var byStatus = c.byStatus || {};
      var total = Object.keys(byStatus).reduce(function (acc, k) { return acc + num(byStatus[k]); }, 0);
      var headEl = h('div', { class: 'card__head' },
        h('div', null,
          h('h2', { class: 'card__title', text: 'Destinatarios' }),
          h('p', { class: 'card__sub', text: c.status === 'borrador' ? 'Se fijan al lanzar la campaña.' : plural(total, 'persona', 'personas') + ' en la lista congelada.' })));
      recipientsCard.appendChild(headEl);
      if (c.status === 'borrador') {
        recipientsCard.appendChild(h('div', { class: 'camp-recipients__empty' }, ui.empty({ icon: 'users', compact: true, title: 'Aún no hay destinatarios', message: 'Al lanzar, la plataforma toma los contactos que cumplen los filtros y tienen autorización.' })));
        return;
      }
      var status = '';
      var opts = [{ value: '', label: 'Todos (' + ui.formatNumber(total) + ')' }];
      Object.keys(ui.labels.recipient).forEach(function (k) {
        if (num(byStatus[k])) opts.push({ value: k, label: ui.labels.recipient[k] + ' (' + ui.formatNumber(byStatus[k]) + ')' });
      });
      var sel = ui.field({ label: 'Estado', name: 'estado-destinatario', type: 'select', options: opts, value: '', fieldClass: 'camp-recipients__filter' });
      headEl.appendChild(sel);
      var canContacts = ctx.can('contacts.view_all');
      var tbl = ui.table({
        caption: 'Destinatarios de la campaña',
        hideEmptyOnPhone: true,
        columns: [
          { key: 'contactName', label: 'Contacto', primary: true, render: function (r) {
            var name = r.contactName || 'Sin nombre';
            return h('span', null,
              canContacts ? h('a', { class: 'row-link', href: '#/contactos/' + r.contactId, text: name }) : h('span', { text: name }),
              r.city ? h('span', { class: 'cell-sub', text: r.city }) : null);
          } },
          { key: 'phone', label: 'Celular', className: 'nowrap', render: function (r) { return h('span', { class: 'num', text: r.phone || r.phoneMasked || '—' }); } },
          { key: 'status', label: 'Estado', render: function (r) { return ui.statusBadge('recipient', r.status, r.statusLabel); } },
          { key: 'detail', label: 'Detalle', render: function (r) {
            if (r.replyPayload && REPLY_LABEL[r.replyPayload]) return h('span', { class: r.replyPayload === 'INTERESADO' ? 'text-strong' : null, text: REPLY_LABEL[r.replyPayload] });
            if (r.errorTitle || r.errorCode) return h('span', { class: 'text-danger', text: (r.errorTitle || 'Error') + (r.errorCode ? ' (código ' + r.errorCode + ')' : '') });
            if (r.skipReason) return h('span', { class: 'text-soft', text: r.skipReason });
            return '';
          } },
          { key: 'sentAt', label: 'Enviado', className: 'nowrap', render: function (r) { return r.sentAt ? ui.formatDateTime(r.sentAt) : ''; } },
        ],
        empty: ui.empty({ icon: 'users', compact: true, title: 'Nadie en este estado', message: 'Elige otro estado para ver más destinatarios.' }),
      });
      var pg = ui.pager({
        fetchPage: function (cursor) {
          return api.get('/api/campaigns/' + c.id + '/recipients', { query: { status: status, cursor: cursor, limit: 25 }, signal: ctx.signal });
        },
        onPage: function (items, info) { if (info.first) tbl.setRows(items); else tbl.appendRows(items); },
        onError: function (err, info) {
          if (!info.first) { ui.showError(err); return; }
          tbl.setRows([]);
          ui.showError(err);
        },
        moreLabel: 'Cargar más destinatarios',
        endText: 'Esos son todos.',
      });
      sel.input.addEventListener('change', function () { status = sel.input.value; pg.reload(); });
      recipientsCard.appendChild(tbl);
      recipientsCard.appendChild(pg.el);
      pg.reload();
    }

    every(function () { if (c && (c.status === 'enviando')) load(true); }, REFRESH_MS);
    await load(false);
  }

  /* =======================================================================
   * Rutas
   * ===================================================================== */
  function capitalize(text) { return text ? text.charAt(0).toUpperCase() + text.slice(1) : text; }

  function render(container, params, ctx) {
    var seg = params.segments || [];
    if (seg[0] === 'nueva') return renderWizard(container, ctx, null);
    if (seg[0] && !/^\d{1,15}$/.test(seg[0])) {
      container.appendChild(ui.empty({ icon: 'search', title: 'Esta página no existe', message: 'Revisa el enlace o vuelve a la lista de campañas.', action: { label: 'Ver campañas', href: '#/campanas', variant: 'secondary' } }));
      return null;
    }
    if (seg[0] && seg[1] === 'editar') return renderWizard(container, ctx, seg[0]);
    if (seg[0]) return renderDetail(container, seg[0], ctx);
    renderList(container, params, ctx);
    return null;
  }

  function destroy() {
    timers.forEach(clearInterval);
    timers = [];
    cleanups.forEach(function (fn) { try { fn(); } catch (_) { /* nada */ } });
    cleanups = [];
    blobUrls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (_) { /* nada */ } });
    blobUrls = [];
  }

  if (window.cofinal) {
    cofinal.register('campanas', {
      title: 'Campañas',
      icon: 'megaphone',
      permission: 'campaigns.view',
      nav: true,
      render: render,
      destroy: destroy,
    });
  }
})();
