/*
 * Cofinal · views/chats.js
 * Bandeja de chats de los asesores (contrato 5.3).
 *   #/chats          lista de conversaciones (Mis chats; gerencia también Todos)
 *   #/chats/:id      conversación: burbujas, marcas de estado, ventana de 24 h, respuesta
 * En el celular la lista y la conversación son pantallas separadas; desde
 * 960 px van lado a lado. Sondeo: lista cada 20 s, conversación cada 10 s,
 * solo con la pestaña visible; destroy() lo detiene todo.
 *
 * También expone window.cofinalWa: piezas de WhatsApp (burbuja, separador de
 * día, marcas de estado, marco de teléfono) que usan campanas.js y
 * simulador.js. Sus estilos (.wa-*) están en chats.css.
 */
(function () {
  'use strict';

  var h = ui.h;
  var LIST_POLL_MS = 20000;
  var THREAD_POLL_MS = 10000;
  var MAX_TEXT = 4096;
  var DESKTOP_MQ = '(min-width: 960px)';
  var SVG_NS = 'http://www.w3.org/2000/svg';

  /* =======================================================================
   * Piezas de WhatsApp (compartidas)
   * ===================================================================== */

  // Palomitas propias: ui.js no trae la doble (ver informe).
  var TICK_ONE = ['M4.5 12.5l4.5 4.5L19.5 7'];
  var TICK_TWO = ['M1.5 12.5l4.5 4.5L16 7', 'M11.2 16.2l.8.8L22 7'];

  function strokeIcon(paths, cls) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    if (cls) svg.setAttribute('class', cls);
    paths.forEach(function (d) {
      var p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  }

  var STATUS_TEXT = { en_cola: 'Enviando', enviado: 'Enviado', entregado: 'Entregado', leido: 'Leído', fallido: 'Falló' };

  /** Marca de estado de un mensaje saliente (reloj, una o dos palomitas, alerta). */
  function statusMark(status, label) {
    var icon = null;
    if (status === 'en_cola') icon = ui.icon('clock', { size: 14 });
    else if (status === 'enviado') icon = strokeIcon(TICK_ONE);
    else if (status === 'entregado' || status === 'leido') icon = strokeIcon(TICK_TWO);
    else if (status === 'fallido') icon = ui.icon('alert', { size: 14 });
    if (!icon) return null;
    var text = label || STATUS_TEXT[status] || status;
    return h('span', { class: 'wa-tick wa-tick--' + status, title: text }, icon, h('span', { class: 'sr-only', text: text }));
  }

  function dayIndex(key) {
    var p = key.split('-');
    return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2])) / 86400000;
  }

  function capitalize(text) {
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  }

  /** «Hoy», «Ayer», «Jueves 17 de diciembre» (con año si no es el actual). */
  function dayLabel(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var key = ui.localDate(d);
    var today = ui.localDate(new Date());
    var diff = dayIndex(today) - dayIndex(key);
    if (diff === 0) return 'Hoy';
    if (diff === 1) return 'Ayer';
    var text = capitalize(ui.formatLongDate(d));
    if (key.slice(0, 4) !== today.slice(0, 4)) text += ' de ' + key.slice(0, 4);
    return text;
  }

  function daySeparator(iso) {
    return h('li', { class: 'wa-day', role: 'presentation' }, h('span', { text: dayLabel(iso) }));
  }

  /** Quién mandó un mensaje saliente, o qué hizo el cliente en uno entrante. */
  function senderTag(m, o) {
    if (o.noTags) return null;
    if (m.direction !== 'out') {
      if (m.kind === 'button') return { text: 'Tocó un botón', tone: 'muted' };
      if (m.kind === 'interactive') return { text: 'Eligió una opción', tone: 'muted' };
      return null;
    }
    if (m.fromBot) return { text: 'Bot', tone: 'bot' };
    if (m.kind === 'template') {
      if (m.campaignName) return { text: 'Campaña «' + m.campaignName + '»', tone: 'campaign' };
      return { text: m.templateName ? 'Plantilla ' + m.templateName : 'Plantilla', tone: 'campaign' };
    }
    if (m.sentByName && m.sentByName !== o.selfName) return { text: m.sentByName, tone: 'person' };
    return null;
  }

  var FILE_KIND = { image: 'Foto', video: 'Video', audio: 'Audio', document: 'Documento', sticker: 'Sticker' };

  function fileSize(bytes) {
    if (!bytes) return '';
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
  }

  /** Archivo del cliente: foto en línea, enlace de descarga o aviso de su estado. */
  function clientFile(f) {
    var kind = FILE_KIND[f.kind] || 'Archivo';
    if (f.url && f.inline) {
      return h('a', { class: 'wa-media-link', href: f.url, target: '_blank', rel: 'noopener', aria: { label: 'Abrir la foto en tamaño completo' } },
        h('img', { class: 'wa-media', src: f.url, alt: kind + ' que mandó el cliente', loading: 'lazy' }));
    }
    if (f.url) {
      return h('a', { class: 'wa-file', href: f.url, download: f.name || '' },
        ui.icon('download', { size: 18 }),
        h('span', { class: 'wa-file__text' },
          h('span', { class: 'wa-file__name', text: f.name || kind }),
          h('span', { class: 'wa-file__meta', text: [kind, fileSize(f.size)].filter(Boolean).join(' · ') })));
    }
    var note = f.status === 'pendiente' ? kind + ': guardando el archivo…'
      : f.status === 'muy_grande' ? kind + ': pesa más de lo permitido y no se guardó'
        : kind + ': no se pudo guardar el archivo';
    return h('p', { class: 'wa-file wa-file--note' }, ui.icon(f.status === 'pendiente' ? 'clock' : 'alert', { size: 16 }), h('span', { text: note }));
  }

  /**
   * bubble(mensaje, opciones) → <li class="wa-msg">
   *   side(m) → 'right' | 'left'          (por defecto: saliente a la derecha)
   *   selfName                             no marca los mensajes propios con el nombre
   *   media: { src, alt } | nodo           imagen de encabezado (flyer)
   *   onListPick(row), onQuickReply(text)  opciones tocables (simulador)
   *   showStatus(m) → bool                 por defecto: solo salientes
   *   noTags, pending
   */
  function bubble(m, opts) {
    var o = opts || {};
    var side = o.side ? o.side(m) : (m.direction === 'out' ? 'right' : 'left');
    var tag = senderTag(m, o);
    var failed = m.status === 'fallido';
    var showStatus = o.showStatus ? o.showStatus(m) : m.direction === 'out';

    var media = null;
    var mediaSpec = o.media || (m.flyerUrl ? { src: m.flyerUrl, alt: 'Flyer de la campaña' + (m.campaignName ? ' ' + m.campaignName : '') } : null);
    if (mediaSpec) {
      media = mediaSpec instanceof Node
        ? mediaSpec
        : h('img', { class: 'wa-media', src: mediaSpec.src, alt: mediaSpec.alt || 'Imagen del mensaje', loading: 'lazy' });
    }

    // Foto, documento, audio o video que mandó el cliente (guardado en el bucket).
    var file = !media && m.media ? clientFile(m.media) : null;
    // «[Imagen]», «[Documento]»… sobran cuando ya se ve el archivo.
    var labelOnly = file && /^\[[^\]]+\]$/.test(String(m.body || ''));

    var body = labelOnly ? null : m.body === null || m.body === undefined || m.body === ''
      ? h('p', { class: 'wa-text wa-text--void', text: m.kind === 'template' ? 'Plantilla sin texto' : 'Mensaje sin texto' })
      : h('p', { class: 'wa-text', text: String(m.body) });

    var options = null;
    if (Array.isArray(m.listRows) && m.listRows.length) {
      options = h('ul', { class: 'wa-options', role: 'list', aria: { label: 'Opciones de la lista' } },
        m.listRows.map(function (r) {
          if (typeof o.onListPick === 'function') {
            return h('li', null, h('button', {
              type: 'button',
              class: 'wa-option',
              onClick: function () { o.onListPick(r); },
            }, h('span', { text: r.title }), ui.icon('chevronRight', { size: 16 })));
          }
          return h('li', { class: 'wa-option wa-option--static', text: r.title });
        }));
    }

    var meta = h('span', { class: 'wa-meta' },
      h('time', { datetime: m.createdAt || '', text: m.createdAt ? ui.formatTime(m.createdAt) : '' }),
      showStatus ? statusMark(o.pending ? 'en_cola' : m.status, o.pending ? 'Enviando' : m.statusLabel) : null);

    var quick = null;
    if (Array.isArray(m.buttons) && m.buttons.length) {
      quick = h('div', { class: 'wa-quick', role: typeof o.onQuickReply === 'function' ? 'group' : null, aria: { label: 'Botones de respuesta' } },
        m.buttons.map(function (text) {
          if (typeof o.onQuickReply === 'function') {
            return h('button', { type: 'button', class: 'wa-quick__btn', onClick: function () { o.onQuickReply(text); } }, text);
          }
          return h('span', { class: 'wa-quick__btn wa-quick__btn--static', text: text });
        }));
    }

    var error = null;
    if (failed) {
      var reason = 'No se entregó';
      if (m.errorTitle) reason += ': ' + m.errorTitle;
      if (m.errorCode) reason += ' (código ' + m.errorCode + ')';
      error = h('p', { class: 'wa-error' }, ui.icon('alert', { size: 16 }), h('span', { text: reason }));
    }

    return h('li', {
      class: ['wa-msg', 'wa-msg--' + side, failed ? 'is-failed' : null, o.pending ? 'is-pending' : null, m.kind === 'template' ? 'wa-msg--template' : null],
      dataset: { id: m.id },
    },
    h('div', { class: 'wa-bubble' },
      tag ? h('span', { class: 'wa-tag wa-tag--' + tag.tone, text: tag.text }) : null,
      media,
      file,
      body,
      options,
      meta),
    quick,
    error);
  }

  /** Marco de teléfono con la barra del chat (vista previa, simulador). */
  function phoneFrame(o) {
    var avatar = o.avatar || h('span', { class: 'wa-phone__avatar wa-phone__avatar--marca' }, ui.logoMark());
    return h('section', { class: ['wa-phone', o.className], aria: { label: o.label || o.title } },
      h('header', { class: 'wa-phone__bar' },
        avatar,
        h('span', { class: 'wa-phone__who' },
          h('span', { class: 'wa-phone__name', text: o.title }),
          o.subtitle ? h('span', { class: 'wa-phone__sub', text: o.subtitle }) : null),
        o.barEnd || null),
      h('div', { class: 'wa-phone__screen' }, o.body),
      o.footer ? h('div', { class: 'wa-phone__foot' }, o.footer) : null);
  }

  /** Lista ordenada de burbujas con separadores de día. items: del más viejo al más nuevo. */
  function thread(items, bubbleOpts) {
    var list = h('ol', { class: 'wa-thread', role: 'list', aria: { label: 'Mensajes' } });
    var lastDay = null;
    items.forEach(function (m) {
      var key = m.createdAt ? ui.localDate(m.createdAt) : lastDay;
      if (key && key !== lastDay) {
        list.appendChild(daySeparator(m.createdAt));
        lastDay = key;
      }
      list.appendChild(bubble(m, typeof bubbleOpts === 'function' ? bubbleOpts(m) : bubbleOpts));
    });
    return list;
  }

  /*
   * Los mensajes del chat no traen la campaña de una plantilla (ver informe).
   * Si hay plantillas sin campaignName, se buscan una vez en el historial
   * (GET /api/messages trae campaignId y campaignName) y, si el usuario ve
   * campañas, se agrega el flyer. Es una mejora: si falla, queda el nombre
   * de la plantilla.
   */
  var campaignDetail = {};
  function templatesWithoutCampaign(messages, tried) {
    return messages.filter(function (m) {
      return m.kind === 'template' && m.direction === 'out' && !m.tmp && !m.campaignName && !(tried && tried[m.id]);
    });
  }
  async function campaignInfo(o) {
    var need = templatesWithoutCampaign(o.messages, o.tried);
    if (!need.length || !o.q || !cofinal.can(['messages.view_own', 'messages.view_all'])) return 0;
    need.forEach(function (m) { if (o.tried) o.tried[m.id] = true; });
    var found = 0;
    try {
      var data = await api.get('/api/messages', { query: { direction: 'out', q: String(o.q).slice(0, 80), limit: 100 }, signal: o.signal });
      var byId = {};
      ((data && data.items) || []).forEach(function (x) {
        if (Number(x.contactId) === Number(o.contactId) && x.campaignId) byId[x.id] = x;
      });
      for (var i = 0; i < need.length; i++) {
        var hit = byId[need[i].id];
        if (!hit) continue;
        need[i].campaignId = hit.campaignId;
        need[i].campaignName = hit.campaignName;
        found += 1;
        if (o.flyer && cofinal.can('campaigns.view')) {
          if (!campaignDetail[hit.campaignId]) {
            campaignDetail[hit.campaignId] = api.get('/api/campaigns/' + hit.campaignId, { signal: o.signal }).catch(function () { return null; });
          }
          var c = await campaignDetail[hit.campaignId];
          if (c && c.hasFlyer && c.template && c.template.headerFormat === 'IMAGE') need[i].flyerUrl = c.flyerUrl;
        }
      }
    } catch (err) {
      /* Mejora opcional: se queda el nombre de la plantilla. */
    }
    return found;
  }

  window.cofinalWa = {
    campaignInfo: campaignInfo,
    bubble: bubble,
    thread: thread,
    daySeparator: daySeparator,
    dayLabel: dayLabel,
    statusMark: statusMark,
    phoneFrame: phoneFrame,
    strokeIcon: strokeIcon,
  };

  /* =======================================================================
   * Vista de chats
   * ===================================================================== */

  var st = null;                // estado de la vista abierta
  var listCache = {};           // por filtro: lista ya vista, para no parpadear al volver

  function plural(n, one, many) {
    return ui.formatNumber(n) + ' ' + (Number(n) === 1 ? one : many);
  }

  /** Hora corta para la lista: hoy la hora, ayer «Ayer», la semana el día, si no la fecha. */
  function listTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    var diff = dayIndex(ui.localDate(new Date())) - dayIndex(ui.localDate(d));
    if (diff <= 0) return ui.formatTime(d);
    if (diff === 1) return 'Ayer';
    if (diff < 7) return capitalize(ui.formatLongDate(d).split(' ')[0]);
    return ui.formatDate(d).replace(/ \d{4}$/, '');
  }

  /** Estado de la ventana de 24 h de un chat. */
  function windowInfo(chat) {
    var exp = chat && chat.windowExpiresAt ? new Date(chat.windowExpiresAt).getTime() : 0;
    var ms = exp - Date.now();
    if (chat && chat.windowOpen && ms > 0) {
      var hours = Math.floor(ms / 3600000);
      var mins = Math.max(1, Math.ceil(ms / 60000));
      var short = ms >= 3600000 ? hours + ' h' : mins + ' min';
      var longLeft = ms >= 3600000 ? (hours === 1 ? '1 hora' : hours + ' horas') : (mins === 1 ? '1 minuto' : mins + ' minutos');
      return { open: true, soon: ms < 2 * 3600000, short: short, text: 'Ventana abierta: quedan ' + longLeft + ' para responder' };
    }
    return { open: false, soon: false, short: 'Cerrada', text: 'Ventana de 24 horas cerrada', everOpened: Boolean(exp) };
  }

  function windowChip(chat, compact) {
    var w = windowInfo(chat);
    return h('span', {
      class: ['win-chip', w.open ? (w.soon ? 'win-chip--soon' : 'win-chip--open') : 'win-chip--closed'],
      title: w.text,
    },
    ui.icon(w.open ? 'clock' : 'lock', { size: 14 }),
    h('span', { aria: { hidden: compact ? 'true' : null }, text: compact ? w.short : w.text }),
    compact ? h('span', { class: 'sr-only', text: w.text }) : null);
  }

  function qs() {
    var parts = [];
    if (st && st.scope === 'clients') parts.push('ver=todos');
    if (st && st.scope === 'ambassadors') parts.push('ver=embajadores');
    if (st && st.unread) parts.push('filtro=sin-leer');
    return parts.length ? '?' + parts.join('&') : '';
  }

  function isDesktop() {
    return st && st.mq ? st.mq.matches : window.matchMedia(DESKTOP_MQ).matches;
  }

  function addListener(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    st.listeners.push(function () { target.removeEventListener(type, fn, opts); });
  }

  /* ---- Lista ------------------------------------------------------------- */

  function chatRow(c) {
    var active = st.thread && st.thread.id === c.contactId;
    var unread = Number(c.unreadCount) || 0;
    var preview = c.lastMessagePreview || '';
    var link = h('a', {
      class: ['chat-row', unread ? 'is-unread' : null],
      href: '#/chats/' + c.contactId + qs(),
      aria: { current: active ? 'true' : null },
      dataset: { id: c.contactId },
      onClick: function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
        e.preventDefault();
        openThread(c.contactId, { push: true });
      },
    },
    ui.avatar(c.contactName || '?'),
    h('span', { class: 'chat-row__main' },
      h('span', { class: 'chat-row__top' },
        h('span', { class: 'chat-row__name', text: c.contactName || c.phone || c.phoneMasked || 'Sin nombre' }),
        h('time', { class: 'chat-row__time', datetime: c.lastMessageAt || '', text: listTime(c.lastMessageAt) })),
      h('span', { class: 'chat-row__mid' },
        h('span', { class: 'chat-row__preview' },
          c.lastDirection === 'out' ? h('span', { class: 'chat-row__who', text: 'COFINAL: ' }) : null,
          preview || h('span', { class: 'text-soft', text: 'Sin mensajes' })),
        unread ? h('span', { class: 'count', aria: { hidden: 'true' }, text: unread > 99 ? '99+' : String(unread) }) : null,
        unread ? h('span', { class: 'sr-only', text: plural(unread, 'mensaje sin leer', 'mensajes sin leer') }) : null),
      h('span', { class: 'chat-row__meta' },
        // La etapa y el asesor son de clientes: de un embajador interesa su agencia.
        c.ambassador ? h('span', { class: 'chat-row__owner', text: 'Agencia ' + c.ambassador.agency }) : ui.statusBadge('stage', c.stage, c.stageLabel),
        windowChip(c, true),
        st.scope === 'clients'
          ? h('span', { class: 'chat-row__owner', text: c.assignedTo ? c.assignedTo.fullName : 'Sin asesor' })
          : null)));
    return h('li', { dataset: { id: c.contactId } }, link);
  }

  function paintList() {
    var ul = st.els.list;
    ui.clear(ul);
    st.els.listEmpty.hidden = true;
    if (!st.items.length) {
      ul.hidden = true;
      ui.clear(st.els.listEmpty);
      st.els.listEmpty.appendChild(listEmptyState());
      st.els.listEmpty.hidden = false;
    } else {
      ul.hidden = false;
      st.items.forEach(function (c) { ul.appendChild(chatRow(c)); });
    }
    st.els.more.hidden = !st.nextCursor;
  }

  function listEmptyState() {
    var canAll = st.ctx.can('contacts.view_all');
    if (st.unread) {
      return ui.empty({
        icon: 'checkCircle',
        compact: true,
        title: 'Estás al día',
        message: st.scope === 'ambassadors' ? 'No hay mensajes de embajadores sin leer.' : st.scope === 'clients' ? 'Nadie del equipo tiene chats sin leer.' : 'No tienes chats sin leer. Cuando un cliente te escriba, aparece aquí.',
        action: { label: 'Ver todos los chats', variant: 'secondary', onClick: function () { setUnread(false); } },
      });
    }
    if (st.scope === 'mine') {
      return ui.empty({
        icon: 'chat',
        compact: true,
        title: 'Aún no tienes chats',
        message: canAll
          ? 'Ningún contacto está asignado a ti. Mira los chats de todo el equipo.'
          : 'Cuando el bot termine con un cliente y te lo asigne por turno, su conversación aparece aquí.',
        action: canAll ? { label: 'Ver chats del equipo', variant: 'secondary', onClick: function () { setScope('clients'); } } : null,
      });
    }
    if (st.scope === 'ambassadors') {
      return ui.empty({
        icon: 'mapPin',
        compact: true,
        title: 'Todavía no hay chats con embajadores',
        message: 'Cuando el bot le avise a un embajador de un cliente, su conversación aparece aquí.',
      });
    }
    return ui.empty({
      icon: 'chat',
      compact: true,
      title: 'Todavía no hay conversaciones',
      message: 'Cuando un cliente escriba por WhatsApp o responda una campaña, su chat aparece aquí.',
    });
  }

  function syncBadge() {
    var n = st.items.filter(function (c) { return Number(c.unreadCount) > 0; }).length;
    if (st.unread && st.nextCursor) n = Math.max(n, st.items.length);
    cofinal.setBadge('chats', n);
  }

  async function loadList(opts) {
    var o = opts || {};
    var my = st;
    var key = my.scope + (my.unread ? ':u' : '');
    var limit = o.more ? 50 : Math.min(100, Math.max(50, o.silent ? my.items.length : 0));
    if (!o.silent && !o.more) {
      var cached = listCache[key];
      if (cached) {
        my.items = cached.items.slice();
        my.nextCursor = cached.nextCursor;
        paintList();
      } else {
        ui.clear(my.els.list);
        my.els.list.hidden = true;
        my.els.listEmpty.hidden = false;
        ui.clear(my.els.listEmpty);
        my.els.listEmpty.appendChild(ui.skeleton({ kind: 'text', lines: 6, label: 'Cargando chats' }));
        my.els.more.hidden = true;
      }
    }
    try {
      var data = await api.get('/api/chats', {
        query: {
          scope: my.scope === 'mine' ? 'mine' : 'all',
          kind: my.scope === 'mine' ? '' : my.scope,
          unread: my.unread ? 'true' : '', limit: limit, cursor: o.more ? my.nextCursor : '',
        },
        signal: my.ctx.signal,
      });
      if (st !== my || !my.ctx.isActive() || key !== my.scope + (my.unread ? ':u' : '')) return;
      var items = (data && data.items) || [];
      if (o.more) {
        var seen = {};
        my.items.forEach(function (c) { seen[c.contactId] = true; });
        my.items = my.items.concat(items.filter(function (c) { return !seen[c.contactId]; }));
      } else {
        my.items = items;
      }
      my.nextCursor = (data && data.nextCursor) || null;
      // La conversación abierta ya se marcó como leída.
      if (my.thread) {
        my.items.forEach(function (c) { if (c.contactId === my.thread.id && my.thread.readUpTo) c.unreadCount = 0; });
      }
      listCache[key] = { items: my.items.slice(), nextCursor: my.nextCursor };
      var listScroll = my.els.listScroll.scrollTop;
      paintList();
      my.els.listScroll.scrollTop = listScroll;
      syncBadge();
      my.listError = false;
    } catch (err) {
      if (err.handled || st !== my || !my.ctx.isActive()) return;
      if (o.silent) return;
      if (o.more) { ui.showError(err); return; }
      if (listCache[key]) { ui.showError(err); return; }
      my.listError = true;
      my.els.list.hidden = true;
      ui.clear(my.els.listEmpty);
      my.els.listEmpty.hidden = false;
      my.els.listEmpty.appendChild(ui.errorState(err, function () { loadList(); }));
    }
  }

  function setScope(scope) {
    if (st.scope === scope) return;
    st.scope = scope;
    if (st.scopeControl) {
      var input = st.scopeControl.querySelector('input[value="' + scope + '"]');
      if (input) input.checked = true;
    }
    history.replaceState(null, '', '#/chats' + (st.thread ? '/' + st.thread.id : '') + qs());
    loadList();
  }

  function setUnread(on) {
    st.unread = Boolean(on);
    st.els.unreadBtn.setAttribute('aria-pressed', String(st.unread));
    history.replaceState(null, '', '#/chats' + (st.thread ? '/' + st.thread.id : '') + qs());
    loadList();
  }

  function patchListItem(contactId, patch) {
    st.items.forEach(function (c) { if (c.contactId === contactId) Object.assign(c, patch); });
    var key = st.scope + (st.unread ? ':u' : '');
    if (listCache[key]) listCache[key].items = st.items.slice();
    var li = st.els.list.querySelector('li[data-id="' + contactId + '"]');
    var item = st.items.find(function (c) { return c.contactId === contactId; });
    if (li && item) li.replaceWith(chatRow(item));
    syncBadge();
  }

  function markActiveRow() {
    Array.prototype.forEach.call(st.els.list.querySelectorAll('.chat-row'), function (a) {
      if (st.thread && Number(a.dataset.id) === st.thread.id) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  }

  /* ---- Conversación -------------------------------------------------------- */

  function threadPlaceholder() {
    ui.clear(st.els.threadPane);
    st.els.threadPane.appendChild(h('div', { class: 'chat-idle' },
      ui.empty({
        icon: 'chat',
        title: 'Elige un chat',
        message: 'Abre una conversación de la lista para leerla y responder. Los chats con mensajes sin leer tienen un contador.',
      })));
  }

  function openThread(id, opts) {
    var o = opts || {};
    var contactId = Number(id);
    if (!contactId) return;
    if (o.push) {
      var target = '#/chats/' + contactId + qs();
      if (window.location.hash !== target) history.pushState(null, '', target);
    }
    stopThreadPoll();
    st.thread = {
      id: contactId,
      chat: null,
      messages: [],
      byId: {},
      cursor: null,
      loaded: false,
      readUpTo: false,
      tmpSeq: 0,
      draft: '',
    };
    st.root.classList.add('is-thread');
    document.body.classList.add('chat-thread-open');
    markActiveRow();
    buildThreadShell();
    syncHeader();
    if (!isDesktop()) window.scrollTo(0, 0);
    fit();
    loadThread({ first: true });
  }

  function syncHeader() {
    var ctx = st.ctx;
    if (st.thread && !isDesktop()) {
      var name = st.thread.chat ? (st.thread.chat.contactName || 'Chat') : 'Chat';
      ctx.setTitle(name);
      ctx.setBack('#/chats' + qs());
      ctx.setActions(ui.button('Ver contacto', { icon: 'user', variant: 'ghost', iconOnly: true, href: '#/contactos/' + st.thread.id }));
    } else {
      ctx.setTitle('Chats');
      ctx.setBack(null);
      ctx.setActions(null);
    }
  }

  function buildThreadShell() {
    var t = st.thread;
    var pane = st.els.threadPane;
    ui.clear(pane);
    t.els = {};
    t.els.head = h('header', { class: 'thread-head' });
    t.els.scroller = h('div', { class: 'thread-scroll', tabindex: '0', aria: { label: 'Mensajes de la conversación' } });
    t.els.olderHost = h('div', { class: 'thread-older' });
    t.els.listHost = h('div', { class: 'thread-msgs' }, ui.skeleton({ kind: 'text', lines: 5, label: 'Cargando mensajes' }));
    t.els.newPill = h('button', { type: 'button', class: 'thread-new', hidden: true, onClick: function () { scrollToBottom(true); } },
      ui.icon('chevronDown', { size: 18 }), h('span', { text: 'Mensajes nuevos' }));
    t.els.scroller.appendChild(t.els.olderHost);
    t.els.scroller.appendChild(t.els.listHost);
    t.els.foot = h('div', { class: 'thread-foot' });
    t.els.scroller.addEventListener('scroll', function () {
      if (nearBottom()) t.els.newPill.hidden = true;
    }, { passive: true });
    pane.appendChild(t.els.head);
    pane.appendChild(h('div', { class: 'thread-body' }, t.els.scroller, t.els.newPill));
    pane.appendChild(t.els.foot);
  }

  function paintThreadHead() {
    var t = st.thread;
    var c = t.chat || {};
    var head = t.els.head;
    ui.clear(head);
    var phone = c.phone || c.phoneMasked;
    head.appendChild(h('div', { class: 'thread-head__who' },
      ui.avatar(c.contactName || '?'),
      h('div', { class: 'thread-head__text' },
        h('h2', { class: 'thread-head__name', text: c.contactName || 'Sin nombre' }),
        h('p', { class: 'thread-head__sub meta-list meta-list--wrap' },
          phone ? h('span', { class: 'num', text: phone }) : null,
          c.city ? h('span', { text: c.city }) : null,
          c.ambassador
            ? h('span', { text: 'Embajador, agencia ' + c.ambassador.agency })
            : st.scope !== 'mine' || (c.assignedTo && c.assignedTo.id !== st.ctx.user.id)
            ? h('span', { text: c.assignedTo ? 'Asesor: ' + c.assignedTo.fullName : 'Sin asesor' })
            : null))));
    head.appendChild(h('div', { class: 'thread-head__end' },
      c.ambassador ? null : ui.statusBadge('stage', c.stage, c.stageLabel),
      windowChip(c, true),
      ui.button('Ver contacto', { icon: 'user', variant: 'secondary', size: 'sm', href: '#/contactos/' + t.id, className: 'thread-head__contact' })));
  }

  function nearBottom() {
    var s = st.thread && st.thread.els.scroller;
    if (!s) return true;
    return s.scrollHeight - s.scrollTop - s.clientHeight < 96;
  }

  function scrollToBottom(smooth) {
    var s = st.thread && st.thread.els.scroller;
    if (!s) return;
    if (smooth && typeof s.scrollTo === 'function') s.scrollTo({ top: s.scrollHeight, behavior: 'smooth' });
    else s.scrollTop = s.scrollHeight;
    st.thread.els.newPill.hidden = true;
  }

  function sortMessages(list) {
    return list.sort(function (a, b) {
      var ta = new Date(a.createdAt).getTime();
      var tb = new Date(b.createdAt).getTime();
      if (ta !== tb) return ta - tb;
      if (a.tmp || b.tmp) return a.tmp ? 1 : -1;
      return Number(a.id) - Number(b.id);
    });
  }

  function paintMessages(mode) {
    var t = st.thread;
    var s = t.els.scroller;
    var before = s.scrollHeight;
    var top = s.scrollTop;
    var wasBottom = nearBottom();
    ui.clear(t.els.listHost);
    if (!t.messages.length) {
      t.els.listHost.appendChild(ui.empty({
        icon: 'chat',
        compact: true,
        title: 'Sin mensajes todavía',
        message: 'Cuando el cliente escriba o le llegue una campaña, lo verás aquí.',
      }));
    } else {
      t.els.listHost.appendChild(cofinalWa.thread(t.messages, function (m) {
        return { selfName: st.ctx.user.fullName, pending: Boolean(m.tmp) && m.status === 'en_cola' };
      }));
    }
    ui.clear(t.els.olderHost);
    if (t.cursor) {
      t.els.olderHost.appendChild(ui.button('Ver mensajes anteriores', {
        icon: 'chevronDown', variant: 'ghost', size: 'sm', className: 'thread-older__btn',
        onClick: function (e) { loadOlder(e.currentTarget); },
      }));
    }
    if (mode === 'bottom' || (mode === 'auto' && wasBottom)) {
      s.scrollTop = s.scrollHeight;
      // Un flyer que termina de cargar cambia el alto: se sigue al final.
      Array.prototype.forEach.call(t.els.listHost.querySelectorAll('img.wa-media'), function (img) {
        if (!img.complete) img.addEventListener('load', function () { if (st && st.thread === t) s.scrollTop = s.scrollHeight; }, { once: true });
      });
    } else if (mode === 'older') {
      s.scrollTop = top + (s.scrollHeight - before);
    } else {
      s.scrollTop = top;
    }
  }

  function paintComposer() {
    var t = st.thread;
    var foot = t.els.foot;
    var c = t.chat || {};
    var w = windowInfo(c);
    ui.clear(foot);
    t.els.composer = null;
    if (!w.open) {
      var first = String(c.contactName || '').trim().split(/\s+/)[0] || 'el cliente';
      var when = '';
      if (w.everOpened) {
        var rel = ui.relativeTime(c.windowExpiresAt);
        when = 'Se cerró ' + (/^(hace|ayer)/.test(rel) ? '' : 'el ') + rel + '. ';
      }
      foot.appendChild(h('div', { class: 'composer-closed', role: 'note' },
        h('span', { class: 'composer-closed__icon' }, ui.icon('lock')),
        h('div', { class: 'composer-closed__text' },
          h('p', { class: 'composer-closed__title', text: w.everOpened ? 'La ventana de 24 horas se cerró' : first + ' todavía no ha escrito' }),
          h('p', {
            text: when + 'WhatsApp solo deja responder dentro de las 24 horas siguientes al último mensaje del cliente. '
              + 'Podrás contestar apenas ' + first + ' escriba o toque un botón.',
          }),
          c.ambassador ? null : ui.button('Enviar un mensaje de servicio', { icon: 'send', variant: 'secondary', size: 'sm', onClick: function (e) {
            var btn = e.currentTarget;
            ui.withBusy(btn, function () { return openService(t); });
          } }))));
      return;
    }
    var coarse = window.matchMedia('(pointer: coarse)').matches;
    var hintId = ui.uid('composer-hint');
    var ta = h('textarea', {
      class: 'composer__input',
      rows: 1,
      maxlength: MAX_TEXT,
      placeholder: 'Escribe un mensaje',
      enterkeyhint: coarse ? 'enter' : 'send',
      aria: { label: 'Mensaje para ' + (c.contactName || 'el cliente'), describedby: hintId },
      autocomplete: 'off',
    });
    ta.value = t.draft || '';
    var send = ui.button('Enviar', { icon: 'send', variant: 'primary', iconOnly: true, type: 'submit', className: 'composer__send' });
    var counter = h('span', { class: 'composer__count', aria: { live: 'polite' } });
    var hint = h('span', { class: 'sr-only', id: hintId, text: coarse ? 'Usa el botón Enviar para mandar el mensaje.' : 'Enter envía el mensaje. Mayúscula más Enter hace un salto de línea.' });
    var form = h('form', { class: 'composer', novalidate: true }, ta, send, counter, hint);

    function grow() {
      ta.style.height = 'auto';
      ta.style.height = Math.min(ta.scrollHeight + 2, 168) + 'px';
      var n = ta.value.length;
      counter.textContent = n > MAX_TEXT - 200 ? ui.formatNumber(MAX_TEXT - n) + ' caracteres disponibles' : '';
      send.disabled = !ta.value.trim();
      t.draft = ta.value;
    }
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !window.matchMedia('(pointer: coarse)').matches) {
        e.preventDefault();
        if (ta.value.trim()) sendMessage(ta);
      }
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (ta.value.trim()) sendMessage(ta);
    });
    foot.appendChild(h('p', { class: ['composer__window', w.soon ? 'is-soon' : null], aria: { live: 'polite' } },
      ui.icon('clock', { size: 14 }), h('span', { text: w.text + '.' })));
    foot.appendChild(form);
    t.els.composer = ta;
    grow();
  }

  /** Mensajes ya aprobados por Meta: los únicos que salen con la ventana cerrada. */
  async function openService(t) {
    var url = '/api/chats/' + t.id + '/service-messages';
    var data = await api.get(url);
    if (!st || st.thread !== t) return;
    if (!data.items.length) {
      ui.toast('No hay mensajes para este cliente: aún no tiene una solicitud o pidió no recibir más.', 'warn');
      return;
    }
    var first = data.items.filter(function (m) { return m.ready; })[0] || data.items[0];
    var pick = ui.field({
      label: 'Mensaje', name: 'service', type: 'select', value: first.name,
      options: data.items.map(function (m) { return { value: m.name, label: m.title + (m.ready ? '' : ' (en revisión de Meta)') }; }),
    });
    var detail = ui.field({ label: 'Qué falta', name: 'detail', maxlength: data.detailMax, placeholder: 'copia de la cédula' });
    var preview = h('p', { class: 'service-preview' });
    var current = function () { return data.items.filter(function (m) { return m.name === pick.input.value; })[0]; };
    function paint() {
      var m = current();
      detail.hidden = !m.needsDetail;
      preview.textContent = m.text.replace('…', detail.input.value.trim() || '…') + (m.buttons.length ? '\n\n[ ' + m.buttons.join(' ]  [ ') + ' ]' : '');
    }
    pick.input.addEventListener('change', paint);
    detail.input.addEventListener('input', paint);
    paint();
    ui.modal({
      title: 'Enviar mensaje de servicio',
      icon: 'send',
      content: h('div', { class: 'stack' }, pick, detail, preview),
      actions: [
        { label: 'Cancelar', variant: 'secondary', value: null },
        {
          label: 'Enviar', variant: 'primary', submit: true, onClick: async function () {
            var m = current();
            pick.setError(null);
            detail.setError(null);
            if (!m.ready) { pick.setError('Meta aún no aprueba este mensaje.'); return false; }
            var body = { name: m.name };
            if (m.needsDetail) {
              body.detail = detail.input.value.trim();
              if (!body.detail) { detail.setError('Escribe qué falta.'); return false; }
            }
            try {
              await api.post(url, body);
            } catch (err) {
              if (err.status === 400 || err.status === 409 || err.status === 502) { pick.setError(err.message); return false; }
              throw err;
            }
            ui.toast('Mensaje enviado.', 'ok');
            if (st && st.thread === t) loadThread({});
            return true;
          },
        },
      ],
    });
  }

  function mergeMessages(items) {
    var t = st.thread;
    var added = 0;
    var newInbound = 0;
    items.forEach(function (m) {
      if (t.byId[m.id]) {
        Object.assign(t.byId[m.id], m);
      } else {
        t.byId[m.id] = m;
        t.messages.push(m);
        added += 1;
        if (m.direction === 'in') newInbound += 1;
      }
    });
    sortMessages(t.messages);
    return { added: added, newInbound: newInbound };
  }

  async function loadThread(opts) {
    var o = opts || {};
    var my = st;
    var t = my.thread;
    if (!t) return;
    try {
      var data = await api.get('/api/chats/' + t.id + '/messages', { query: { limit: 50 }, signal: my.ctx.signal });
      if (st !== my || my.thread !== t || !my.ctx.isActive()) return;
      var items = (data && data.items) || [];
      var prevWindow = t.chat ? windowInfo(t.chat).open : null;
      var prevUnread = t.chat ? Number(t.chat.unreadCount) || 0 : 0;
      t.chat = data.chat || t.chat || {};
      if (o.first) {
        t.messages = [];
        t.byId = {};
        mergeMessages(items);
        t.cursor = data.nextCursor || null;
        t.loaded = true;
        paintThreadHead();
        paintMessages('bottom');
        paintComposer();
        syncHeader();
        fit();
        scrollToBottom(false);
      } else {
        // Sin traslape con lo que ya se ve: hubo muchos mensajes, se reemplaza.
        var overlap = items.some(function (m) { return t.byId[m.id]; });
        var res;
        if (!overlap && t.messages.length && items.length) {
          t.messages = t.messages.filter(function (m) { return m.tmp; });
          t.byId = {};
          res = mergeMessages(items);
          t.cursor = data.nextCursor || null;
        } else {
          res = mergeMessages(items);
        }
        var wasBottom = nearBottom();
        paintThreadHead();
        paintMessages('auto');
        if (res.added && !wasBottom) t.els.newPill.hidden = false;
        if (prevWindow !== windowInfo(t.chat).open) paintComposer();
        else updateWindowLine();
        if (res.newInbound || Number(t.chat.unreadCount) > prevUnread) t.readUpTo = false;
      }
      enrichThread(t);
      if (Number(t.chat.unreadCount) > 0 && document.visibilityState === 'visible') markRead(t);
      else if (!t.readUpTo) t.readUpTo = true;
      patchListItem(t.id, {
        windowOpen: t.chat.windowOpen,
        windowExpiresAt: t.chat.windowExpiresAt,
        stage: t.chat.stage,
        stageLabel: t.chat.stageLabel,
        unreadCount: 0,
      });
      if (o.first) startThreadPoll();
    } catch (err) {
      if (err.handled || st !== my || my.thread !== t || !my.ctx.isActive()) return;
      if (!o.first) return; // el sondeo no interrumpe lo que se ve
      ui.clear(t.els.head);
      ui.clear(t.els.foot);
      ui.clear(t.els.olderHost);
      ui.clear(t.els.listHost);
      if (err.status === 404) {
        if (!isDesktop()) my.ctx.setActions(null);
        t.els.listHost.appendChild(ui.empty({
          icon: 'search',
          title: 'No encontramos este chat',
          message: 'Puede que el contacto ya no esté asignado a ti o que el enlace esté incompleto.',
          action: { label: 'Volver a mis chats', variant: 'secondary', href: '#/chats' + qs() },
        }));
      } else {
        t.els.listHost.appendChild(ui.errorState(err, function () { openThread(t.id); }));
      }
    }
  }

  /** Nombre de la campaña (y flyer) de las plantillas del chat. */
  function enrichThread(t) {
    if (!t.tried) t.tried = {};
    var c = t.chat || {};
    var digitsOnly = c.phone ? String(c.phone).replace(/\D/g, '') : '';
    var q = digitsOnly.length >= 8 ? digitsOnly : String(c.contactName || '').trim();
    cofinalWa.campaignInfo({ messages: t.messages, tried: t.tried, contactId: t.id, q: q, signal: st.ctx.signal, flyer: true })
      .then(function (n) { if (n && st && st.thread === t) paintMessages('auto'); });
  }

  function updateWindowLine() {
    var t = st.thread;
    var line = t.els.foot.querySelector('.composer__window');
    if (!line) return;
    var w = windowInfo(t.chat);
    line.classList.toggle('is-soon', w.soon);
    var span = line.querySelector('span');
    if (span) span.textContent = w.text + '.';
  }

  async function markRead(t) {
    if (t.marking) return;
    t.marking = true;
    try {
      await api.post('/api/chats/' + t.id + '/read', {}, { signal: st.ctx.signal });
      t.readUpTo = true;
      if (t.chat) t.chat.unreadCount = 0;
      patchListItem(t.id, { unreadCount: 0 });
    } catch (err) {
      /* Se reintenta en el siguiente sondeo. */
    } finally {
      t.marking = false;
    }
  }

  async function loadOlder(btn) {
    var t = st.thread;
    if (!t || !t.cursor) return;
    ui.setBusy(btn, true);
    try {
      var data = await api.get('/api/chats/' + t.id + '/messages', { query: { cursor: t.cursor, limit: 50 }, signal: st.ctx.signal });
      if (!st || st.thread !== t) return;
      mergeMessages((data && data.items) || []);
      t.cursor = (data && data.nextCursor) || null;
      paintMessages('older');
    } catch (err) {
      ui.setBusy(btn, false);
      ui.showError(err);
    }
  }

  async function sendMessage(ta) {
    var t = st.thread;
    var text = ta.value;
    if (!text.trim() || t.sending) return;
    if (text.length > MAX_TEXT) { ui.toast('El mensaje pasa de 4.096 caracteres. Divídelo en dos.', 'warn'); return; }
    t.sending = true;
    t.tmpSeq += 1;
    var tmp = {
      id: 'tmp-' + t.tmpSeq,
      tmp: true,
      direction: 'out',
      kind: 'text',
      body: text,
      status: 'en_cola',
      statusLabel: 'Enviando',
      createdAt: new Date().toISOString(),
      sentByName: st.ctx.user.fullName,
    };
    t.messages.push(tmp);
    t.byId[tmp.id] = tmp;
    ta.value = '';
    t.draft = '';
    ta.dispatchEvent(new Event('input'));
    paintMessages('bottom');
    var my = st;
    try {
      var res = await api.post('/api/chats/' + t.id + '/messages', { text: text }, { signal: my.ctx.signal });
      if (st !== my || my.thread !== t) return;
      replaceTmp(tmp, res && res.message);
      patchListItem(t.id, { lastMessagePreview: text.replace(/\s+/g, ' ').slice(0, 80), lastDirection: 'out', lastMessageAt: (res && res.message && res.message.createdAt) || tmp.createdAt });
    } catch (err) {
      if (err.handled || st !== my || my.thread !== t) return;
      if (err.code === 'SEND_FAILED' && err.data && err.data.message) {
        replaceTmp(tmp, err.data.message);
        ui.toast(err.message, 'error');
      } else {
        removeTmp(tmp);
        if (!ta.value) { ta.value = text; t.draft = text; ta.dispatchEvent(new Event('input')); }
        if (err.code === 'WINDOW_CLOSED') {
          ui.toast('La ventana de 24 horas se cerró: ya no se le puede escribir a este cliente.', 'warn');
          loadThread({});
        } else {
          ui.showError(err);
        }
      }
    } finally {
      t.sending = false;
    }
  }

  function replaceTmp(tmp, real) {
    var t = st.thread;
    var idx = t.messages.indexOf(tmp);
    delete t.byId[tmp.id];
    if (real && real.id && !t.byId[real.id]) {
      t.byId[real.id] = real;
      if (idx >= 0) t.messages[idx] = real; else t.messages.push(real);
    } else if (idx >= 0) {
      t.messages.splice(idx, 1);
    }
    sortMessages(t.messages);
    paintMessages('bottom');
  }

  function removeTmp(tmp) {
    var t = st.thread;
    var idx = t.messages.indexOf(tmp);
    if (idx >= 0) t.messages.splice(idx, 1);
    delete t.byId[tmp.id];
    paintMessages('bottom');
  }

  /* ---- Sondeo y tamaño ----------------------------------------------------------- */

  function startThreadPoll() {
    stopThreadPoll();
    st.threadTimer = setInterval(function () {
      if (document.visibilityState === 'visible' && st && st.thread && st.thread.loaded) loadThread({});
    }, THREAD_POLL_MS);
  }

  function stopThreadPoll() {
    if (st && st.threadTimer) clearInterval(st.threadTimer);
    if (st) st.threadTimer = null;
  }

  /** Alto fijo para el modo de dos paneles y para la conversación en el celular. */
  function fit() {
    if (!st || !st.root) return;
    var desktop = isDesktop();
    var fixed = desktop || Boolean(st.thread);
    st.root.classList.toggle('is-fixed', fixed);
    if (!fixed) { st.root.style.removeProperty('--chats-h'); return; }
    var vv = window.visualViewport;
    var vh = vv ? vv.height : window.innerHeight;
    var top = st.root.getBoundingClientRect().top + (desktop ? window.scrollY : 0);
    // En escritorio deja el mismo espacio que el relleno inferior de la página, para
    // que los dos paneles quepan justos y la página no se desplace.
    var mainEl = st.root.closest('.main');
    var pad = mainEl ? parseFloat(getComputedStyle(mainEl).paddingBottom) || 0 : 0;
    var gap = desktop ? Math.max(24, Math.ceil(pad)) : 0;
    var height = Math.max(desktop ? 440 : 320, Math.floor(vh - top - gap));
    st.root.style.setProperty('--chats-h', height + 'px');
  }

  /* ---- Render ------------------------------------------------------------------- */

  function render(container, params, ctx) {
    var canAll = ctx.can('contacts.view_all');
    var q = params.query || {};
    st = {
      ctx: ctx,
      scope: canAll && q.ver === 'embajadores' ? 'ambassadors' : canAll && q.ver === 'todos' ? 'clients' : 'mine',
      unread: q.filtro === 'sin-leer',
      items: [],
      nextCursor: null,
      thread: null,
      listeners: [],
      mq: window.matchMedia(DESKTOP_MQ),
      els: {},
    };

    // Filtros
    var filters = h('div', { class: 'chat-filters' });
    if (canAll) {
      st.scopeControl = ui.segmented({
        label: 'Qué chats ver',
        name: 'chat-scope',
        options: [{ value: 'mine', label: 'Mis chats' }, { value: 'clients', label: 'Clientes' }, { value: 'ambassadors', label: 'Embajadores' }],
        value: st.scope,
        onChange: function (v) { setScope(v); },
      });
      filters.appendChild(st.scopeControl);
    }
    st.els.unreadBtn = h('button', {
      type: 'button',
      class: 'filter-chip',
      aria: { pressed: String(st.unread) },
      onClick: function () { setUnread(!st.unread); },
    }, ui.icon('check', { size: 16 }), h('span', { text: 'Solo sin leer' }));
    filters.appendChild(st.els.unreadBtn);

    st.els.list = h('ul', { class: 'chat-list', role: 'list', aria: { label: 'Conversaciones' } });
    st.els.listEmpty = h('div', { class: 'chat-list__empty' });
    st.els.more = ui.button('Cargar más chats', { icon: 'chevronDown', variant: 'secondary', size: 'sm' });
    st.els.more.hidden = true;
    st.els.more.addEventListener('click', function () {
      ui.withBusy(st.els.more, function () { return loadList({ more: true }); });
    });
    st.els.listScroll = h('div', { class: 'chats__list-scroll' }, st.els.list, st.els.listEmpty, h('div', { class: 'chat-list__more' }, st.els.more));
    st.els.listPane = h('section', { class: 'chats__list', aria: { label: 'Lista de chats' } }, filters, st.els.listScroll);
    st.els.threadPane = h('section', { class: 'chats__thread', aria: { label: 'Conversación' } });
    st.root = h('div', { class: 'chats' }, st.els.listPane, st.els.threadPane);
    container.appendChild(st.root);

    // Escuchas
    var onMq = function () { syncHeader(); fit(); };
    if (st.mq.addEventListener) {
      st.mq.addEventListener('change', onMq);
      st.listeners.push(function (mq) { return function () { mq.removeEventListener('change', onMq); }; }(st.mq));
    }
    var refit = ui.debounce(fit, 60);
    addListener(window, 'resize', refit);
    if (window.visualViewport) addListener(window.visualViewport, 'resize', refit);
    addListener(document, 'visibilitychange', function () {
      if (document.visibilityState !== 'visible' || !st) return;
      loadList({ silent: true });
      if (st.thread && st.thread.loaded) loadThread({});
    });

    st.listTimer = setInterval(function () {
      if (document.visibilityState === 'visible' && st && !st.listError) loadList({ silent: true });
    }, LIST_POLL_MS);

    var listReady = loadList();
    if (params.id) {
      openThread(params.id);
    } else {
      threadPlaceholder();
      syncHeader();
      fit();
    }
    return listReady;
  }

  function destroy() {
    if (!st) return;
    clearInterval(st.listTimer);
    stopThreadPoll();
    st.listeners.forEach(function (off) { try { off(); } catch (_) { /* nada */ } });
    document.body.classList.remove('chat-thread-open');
    st = null;
  }

  if (window.cofinal) {
    cofinal.register('chats', {
      title: 'Chats',
      icon: 'chat',
      permission: 'chats.reply',
      nav: true,
      render: render,
      destroy: destroy,
    });
  }
})();
