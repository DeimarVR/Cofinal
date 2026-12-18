/*
 * Cofinal · views/historial.js
 * Historial de mensajes (GET /api/messages con filtros y cursor; GET /api/messages/:id).
 * Lista agrupada por día; al tocar un mensaje se abre su detalle con el texto
 * completo y el recorrido de estados (enviado, entregado, leído o falló).
 */
(function () {
  'use strict';

  var h = ui.h;

  var KIND = {
    text: 'Texto', template: 'Plantilla', list: 'Lista de opciones', button: 'Botón de plantilla',
    interactive: 'Respuesta de lista', image: 'Imagen', document: 'Documento', audio: 'Audio', video: 'Video',
    sticker: 'Sticker', location: 'Ubicación', contacts: 'Contacto compartido', reaction: 'Reacción', otro: 'Otro',
  };
  var STATUS = [
    { value: '', label: 'Todos' },
    { value: 'recibido', label: 'Recibido' },
    { value: 'en_cola', label: 'En cola' },
    { value: 'enviado', label: 'Enviado' },
    { value: 'entregado', label: 'Entregado' },
    { value: 'leido', label: 'Leído' },
    { value: 'fallido', label: 'Falló' },
  ];
  var FILTER_KEYS = ['q', 'direction', 'status', 'campaignId', 'city', 'sentBy', 'from', 'to'];
  var cancels = [];

  /* ---- Ayudas ----------------------------------------------------------------- */
  function capitalize(text) { return text ? text.charAt(0).toUpperCase() + text.slice(1) : text; }

  function dayTitle(iso) {
    var key = ui.localDate(iso);
    var today = ui.localDate(new Date());
    var yesterday = ui.localDate(new Date(Date.now() - 86400000));
    var long = ui.formatLongDate(iso);
    if (key === today) return 'Hoy, ' + long;
    if (key === yesterday) return 'Ayer, ' + long;
    return capitalize(long) + (key.slice(0, 4) !== today.slice(0, 4) ? ' de ' + key.slice(0, 4) : '');
  }

  /** Hora corta: solo la hora si es el mismo día que ref; si no, «19 dic, 3:50 p. m.». */
  function shortWhen(at, ref) {
    if (!at) return '';
    if (ref && ui.localDate(at) === ui.localDate(ref)) return ui.formatTime(at);
    var date = ui.formatDate(at);
    if (ui.localDate(at).slice(0, 4) === ui.localDate(new Date()).slice(0, 4)) date = date.replace(/\s\d{4}$/, '');
    return date + ', ' + ui.formatTime(at);
  }

  function kindText(m) {
    if (m.kind === 'template') return m.templateName ? 'Plantilla ' + m.templateName : 'Plantilla';
    return KIND[m.kind] || m.kind || 'Mensaje';
  }

  function originText(m) {
    if (m.direction === 'in') return 'Cliente';
    if (m.campaignId) return m.campaignName ? 'Campaña «' + m.campaignName + '»' : 'Campaña';
    if (m.fromBot) return 'Bot';
    if (m.sentByName) return m.sentByName;
    return 'Plataforma';
  }

  function bodyText(m) {
    if (m.body) return m.body;
    if (m.contactName === 'Contacto eliminado') return 'Texto borrado por solicitud del cliente (Ley 1581).';
    return 'Sin texto';
  }

  /** Último estado con hora, para mostrar junto a la insignia. */
  function lastStatusAt(m) {
    if (m.status === 'leido') return m.readAt;
    if (m.status === 'entregado') return m.deliveredAt;
    if (m.status === 'enviado') return m.sentAt;
    if (m.status === 'fallido') return m.failedAt || null;
    return null;
  }

  function statusTitle(m) {
    var parts = [];
    if (m.direction === 'in') parts.push('Recibido: ' + ui.formatDateTime(m.createdAt));
    if (m.sentAt) parts.push('Enviado: ' + ui.formatDateTime(m.sentAt));
    if (m.deliveredAt) parts.push('Entregado: ' + ui.formatDateTime(m.deliveredAt));
    if (m.readAt) parts.push('Leído: ' + ui.formatDateTime(m.readAt));
    if (m.status === 'fallido') parts.push('Falló' + (m.errorTitle ? ': ' + m.errorTitle : ''));
    return parts.join('. ');
  }

  function ticks(kind) {
    if (kind === 'double') {
      return h('span', { class: 'hist-ticks', aria: { hidden: 'true' } }, ui.icon('check', { size: 16 }), ui.icon('check', { size: 16 }));
    }
    return h('span', { class: 'hist-ticks', aria: { hidden: 'true' } }, ui.icon(kind, { size: 16 }));
  }

  /* ---- Detalle del mensaje ------------------------------------------------------- */
  function receipt(m) {
    var steps;
    if (m.direction === 'in') {
      steps = [{ key: 'recibido', label: 'Recibido', at: m.createdAt, icon: 'inbox', reached: true }];
    } else {
      steps = [
        { key: 'cola', label: 'Creado', at: m.createdAt, icon: 'clock', reached: true },
        { key: 'enviado', label: 'Enviado a WhatsApp', at: m.sentAt, icon: 'check', reached: Boolean(m.sentAt) },
      ];
      if (m.status === 'fallido') {
        steps.push({ key: 'fallido', label: 'Falló', at: m.failedAt, icon: 'xCircle', reached: true, error: m.errorTitle, code: m.errorCode });
      } else {
        steps.push({ key: 'entregado', label: 'Entregado en el celular', at: m.deliveredAt, icon: 'double', reached: Boolean(m.deliveredAt) });
        steps.push({ key: 'leido', label: 'Leído', at: m.readAt, icon: 'double', reached: Boolean(m.readAt) });
      }
    }
    return h('ol', { class: 'hist-receipt', role: 'list', aria: { label: 'Recorrido del mensaje' } }, steps.map(function (s) {
      return h('li', { class: ['hist-receipt__step', 'hist-receipt__step--' + s.key, s.reached ? 'is-reached' : 'is-pending'] },
        h('span', { class: 'hist-receipt__mark' }, ticks(s.icon)),
        h('span', { class: 'hist-receipt__text' },
          h('span', { class: 'hist-receipt__label', text: s.label }),
          s.error ? h('span', { class: 'hist-receipt__error', text: s.error + (s.code ? ' (código ' + s.code + ')' : '') }) : null),
        h('span', { class: 'hist-receipt__at num', text: s.reached ? (s.at ? shortWhen(s.at, m.createdAt) : '—') : 'Todavía no' }));
    }));
  }

  function payloadInfo(m) {
    if (m.direction !== 'out' || typeof m.payload !== 'string' || m.payload.charAt(0) !== '{') return null;
    var data;
    try { data = JSON.parse(m.payload); } catch (_) { return null; }
    var items = [];
    if (data && Array.isArray(data.rows)) items = data.rows.map(function (r) { return r && r.title; });
    else if (data && Array.isArray(data.buttons)) items = data.buttons.map(function (b) { return b && (b.text || b.title); });
    items = items.filter(function (x) { return typeof x === 'string' && x; });
    if (!items.length) return null;
    return h('div', { class: 'hist-options' },
      h('p', { class: 'hist-options__title', text: Array.isArray(data.rows) ? 'Opciones de la lista' : 'Botones' }),
      h('ul', { class: 'hist-options__list', role: 'list' }, items.map(function (t) { return h('li', { text: t }); })));
  }

  function openDetail(summary, ctx) {
    var out = summary.direction === 'out';
    var body = h('div', { class: 'stack' }, ui.skeleton({ lines: 5 }));
    var actions = [{ label: 'Cerrar', variant: 'secondary', value: null }];
    if (ctx.can('chats.reply')) {
      actions.push({ label: 'Abrir chat', variant: 'secondary', icon: 'chat', onClick: function () { setTimeout(function () { ctx.navigate('chats/' + summary.contactId); }, 0); return true; } });
    }
    actions.push({ label: 'Ver contacto', variant: 'primary', icon: 'user', onClick: function () { setTimeout(function () { ctx.navigate('contactos/' + summary.contactId); }, 0); return true; } });
    var dlg = ui.modal({
      title: out ? 'Mensaje enviado' : 'Mensaje recibido',
      icon: out ? 'send' : 'inbox',
      tone: summary.status === 'fallido' ? 'danger' : null,
      content: body,
      className: 'hist-dialog',
      actions: actions,
    });

    api.get('/api/messages/' + encodeURIComponent(summary.id), { signal: ctx.signal }).then(function (m) {
      ui.clear(body);
      var phone = m.phone || m.phoneMasked;
      var bubble = h('div', { class: ['hist-bubble', out ? 'hist-bubble--out' : 'hist-bubble--in', m.body ? null : 'is-empty'] },
        m.kind !== 'text' ? h('p', { class: 'hist-bubble__kind', text: kindText(m) }) : null,
        h('p', { class: 'hist-bubble__text', text: bodyText(m) }),
        h('p', { class: 'hist-bubble__time num', text: ui.formatDateTime(m.createdAt) }));
      var kv = h('dl', { class: 'kv hist-kv' });
      function row(label, value) {
        if (value === null || value === undefined || value === '') return;
        kv.appendChild(h('dt', { text: label }));
        kv.appendChild(h('dd', null, value));
      }
      if (!m.campaignId) row('Origen', originText(m));
      if (m.campaignId) {
        row('Campaña', ctx.can('campaigns.view')
          ? h('a', { href: '#/campanas/' + encodeURIComponent(m.campaignId), text: m.campaignName || 'Campaña #' + m.campaignId, onClick: function () { dlg.close(null); } })
          : m.campaignName);
      }
      if (out) {
        row('Iniciado por la empresa', m.businessInitiated
          ? 'Sí: cuenta para el límite diario de Meta'
          : 'No: el cliente había escrito en las últimas 24 horas');
      }
      ui.append(body, [
        h('div', { class: 'person hist-person' },
          ui.avatar(m.contactName || '?', { size: 'sm' }),
          h('span', { class: 'person__text' },
            h('a', { class: 'person__name', href: '#/contactos/' + encodeURIComponent(m.contactId), text: m.contactName || 'Sin nombre', onClick: function () { dlg.close(null); } }),
            h('span', { class: 'person__mail meta-list hist-person__meta' }, h('span', { class: 'num', text: phone }), m.city ? h('span', { text: m.city }) : null))),
        bubble,
        payloadInfo(m),
        h('div', { class: 'stack stack--sm' }, h('h3', { class: 'hist-dialog__sub', text: out ? 'Recorrido' : 'Llegada' }), receipt(m)),
        kv.children.length ? kv : null,
      ]);
    }).catch(function (err) {
      if (err.handled) return;
      ui.clear(body);
      body.appendChild(err.status === 404
        ? ui.empty({ icon: 'search', compact: true, title: 'No encontramos este mensaje', message: 'Puede que ya no tengas acceso a ese cliente.' })
        : ui.errorState(err));
    });
  }

  /* ---- Vista --------------------------------------------------------------------- */
  function render(container, params, ctx) {
    var all = ctx.can('messages.view_all');
    var q = params.query || {};
    var f = {};
    FILTER_KEYS.forEach(function (k) { f[k] = typeof q[k] === 'string' ? q[k] : ''; });
    if (['in', 'out'].indexOf(f.direction) < 0) f.direction = '';
    if (!STATUS.some(function (s) { return s.value === f.status; })) f.status = '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.from)) f.from = '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.to)) f.to = '';
    if (!all) { f.sentBy = ''; }
    if (!ctx.can('campaigns.view') && !/^\d{1,18}$/.test(f.campaignId)) f.campaignId = '';

    ctx.setTitle('Historial');
    var refresh = ui.button('Actualizar', { variant: 'secondary', icon: 'refresh', iconOnly: true });
    ctx.setActions(refresh);

    container.appendChild(h('p', { class: 'view__intro', text: all
      ? 'Cada mensaje que entra o sale por WhatsApp: del bot, de los asesores y de las campañas. Toca uno para ver su texto completo y si se entregó y se leyó.'
      : 'Los mensajes con tus clientes. Toca uno para ver su texto completo y si se entregó y se leyó.' }));

    /* Filtros */
    var phoneSearch = ctx.can('contacts.view_phone');
    var search = ui.field({
      label: 'Buscar por cliente',
      name: 'q',
      type: 'search',
      value: f.q,
      maxlength: 80,
      autocomplete: 'off',
      placeholder: phoneSearch ? 'Nombre o celular' : 'Nombre o ciudad',
      fieldClass: 'hist-filters__search',
      attrs: { enterkeyhint: 'search' },
    });
    var dirSel = ui.field({ label: 'Dirección', name: 'direction', type: 'select', value: f.direction,
      options: [{ value: '', label: 'Todos' }, { value: 'in', label: 'Recibidos' }, { value: 'out', label: 'Enviados' }] });
    var statusSel = ui.field({ label: 'Estado', name: 'status', type: 'select', options: STATUS, value: f.status });
    var campSel = ctx.can('campaigns.view') ? ui.field({ label: 'Campaña', name: 'campaignId', type: 'select', options: [{ value: '', label: 'Todas' }] }) : null;
    var citySel = ui.field({ label: 'Ciudad', name: 'city', type: 'select', options: [{ value: '', label: 'Todas' }] });
    var sentSel = all ? ui.field({ label: 'Quién lo envió', name: 'sentBy', type: 'select', options: [{ value: '', label: 'Todos' }] }) : null;
    var today = ui.localDate(new Date());
    var fromF = ui.field({ label: 'Desde', name: 'from', type: 'date', value: f.from, attrs: { max: today } });
    var toF = ui.field({ label: 'Hasta', name: 'to', type: 'date', value: f.to, attrs: { max: today } });

    function setOptions(sel, first, list, value) {
      if (!sel) return;
      ui.clear(sel.input);
      first.concat(list).forEach(function (o) { sel.input.appendChild(h('option', { value: o.value, text: o.label })); });
      if (value && !first.concat(list).some(function (o) { return String(o.value) === String(value); })) {
        sel.input.appendChild(h('option', { value: value, text: value }));
      }
      sel.input.value = value || '';
    }
    setOptions(citySel, [{ value: '', label: 'Todas' }], [], f.city);
    setOptions(campSel, [{ value: '', label: 'Todas' }], [], f.campaignId ? f.campaignId : '');
    var me = ctx.user;
    var sentFirst = [{ value: '', label: 'Todos' }, { value: 'bot', label: 'El bot' }, { value: String(me.id), label: 'Yo (' + me.fullName + ')' }];
    setOptions(sentSel, sentFirst, [], f.sentBy);

    var gridId = ui.uid('hist-filtros');
    var toggleCount = h('span', { class: 'count count--muted', hidden: true });
    var toggle = h('button', { type: 'button', class: 'btn btn--secondary hist-filters__toggle only-phone', aria: { expanded: 'false', controls: gridId } },
      ui.icon('filter'), h('span', { class: 'btn__text', text: 'Filtros' }), toggleCount);
    var clearBtn = ui.button('Limpiar filtros', { variant: 'ghost', icon: 'x', size: 'sm' });
    var foot = h('div', { class: 'hist-filters__foot' }, clearBtn);
    var panel = h('section', { class: 'card hist-filters', aria: { label: 'Buscar y filtrar' } },
      h('div', { class: 'hist-filters__top' }, search, toggle),
      h('div', { class: 'hist-filters__grid', id: gridId }, dirSel, statusSel, campSel, citySel, sentSel,
        h('div', { class: 'hist-filters__dates' }, fromF, toF)),
      foot);
    toggle.addEventListener('click', function () {
      var open = !panel.classList.contains('is-open');
      panel.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
    });

    function activeCount() {
      return ['direction', 'status', 'campaignId', 'city', 'sentBy', 'from', 'to'].filter(function (k) { return f[k]; }).length;
    }
    function syncChrome() {
      var n = activeCount();
      toggleCount.hidden = !n;
      toggleCount.textContent = n ? String(n) : '';
      foot.hidden = !(n || f.q);
      var qs = new URLSearchParams();
      FILTER_KEYS.forEach(function (k) { if (f[k]) qs.set(k, f[k]); });
      var s = qs.toString();
      var href = '#/historial' + (s ? '?' + s : '');
      if (ctx.isActive() && window.location.hash !== href) history.replaceState(null, '', href);
    }
    function apply() {
      fromF.setError(null);
      var from = fromF.input.value;
      var to = toF.input.value;
      if (from && to && from > to) {
        fromF.setError('«Desde» debe ser antes de «Hasta».');
        return;
      }
      f.q = search.input.value.trim();
      f.direction = dirSel.input.value;
      f.status = statusSel.input.value;
      f.campaignId = campSel ? campSel.input.value : f.campaignId;
      f.city = citySel.input.value;
      f.sentBy = sentSel ? sentSel.input.value : '';
      f.from = from;
      f.to = to;
      syncChrome();
      reload();
    }
    var onSearch = ui.debounce(apply, 300);
    cancels.push(onSearch.cancel);
    search.input.addEventListener('input', onSearch);
    search.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); onSearch.cancel(); apply(); }
    });
    [dirSel, statusSel, campSel, citySel, sentSel, fromF, toF].forEach(function (s) { if (s) s.input.addEventListener('change', apply); });
    clearBtn.addEventListener('click', function () {
      search.input.value = '';
      [dirSel, statusSel, campSel, citySel, sentSel, fromF, toF].forEach(function (s) { if (s) s.input.value = ''; });
      f.campaignId = '';
      apply();
      search.input.focus();
    });

    /* Lista agrupada por día */
    var head = h('div', { class: 'hist-head', aria: { hidden: 'true' } },
      h('span', { class: 'hist-head__time', text: 'Hora' }),
      h('span', { class: 'hist-head__who', text: 'Cliente' }),
      h('span', { class: 'hist-head__msg', text: 'Mensaje' }),
      h('span', { class: 'hist-head__status', text: 'Estado' }),
      h('span', { class: 'hist-head__origin', text: 'Origen' }));
    var groups = h('div', { class: 'hist-groups' });
    var emptyHost = h('div', { hidden: true });
    var results = h('section', { class: 'card card--flush hist-results', aria: { label: 'Mensajes' } }, head, groups, emptyHost);
    var loading = h('div', { class: 'card' }, ui.skeleton({ lines: 8 }));
    var currentDay = null;
    var currentList = null;

    function item(m) {
      var out = m.direction === 'out';
      var at = lastStatusAt(m);
      var atText = at ? shortWhen(at, m.createdAt) : '';
      if (atText === ui.formatTime(m.createdAt)) atText = '';
      var open = h('button', { type: 'button', class: 'hist-item__open' },
        m.kind !== 'text' ? h('span', { class: 'hist-item__kind', text: kindText(m) }) : null,
        h('span', { class: ['hist-item__body', m.body ? null : 'is-empty'], text: bodyText(m) }),
        m.status === 'fallido' && (m.errorTitle || m.errorCode)
          ? h('span', { class: 'hist-item__error' }, ui.icon('alert', { size: 14 }), h('span', { text: m.errorTitle || 'Error ' + m.errorCode }))
          : null);
      open.addEventListener('click', function () { openDetail(m, ctx); });
      return h('li', { class: ['hist-item', out ? 'is-out' : 'is-in', m.status === 'fallido' ? 'is-failed' : null] },
        h('span', { class: 'hist-item__dir' }, ui.icon(out ? 'send' : 'inbox', { size: 16, label: out ? 'Enviado' : 'Recibido' })),
        h('time', { class: 'hist-item__time num', datetime: m.createdAt, text: ui.formatTime(m.createdAt) }),
        h('span', { class: 'hist-item__who' },
          h('a', { class: 'hist-item__contact', href: '#/contactos/' + encodeURIComponent(m.contactId), text: m.contactName || 'Sin nombre' }),
          h('span', { class: 'hist-item__phone num', text: m.phone || m.phoneMasked })),
        open,
        h('span', { class: 'hist-item__foot' },
          h('span', { class: 'hist-item__status', title: statusTitle(m) },
            ui.statusBadge('message', m.status, m.statusLabel),
            atText ? h('span', { class: 'hist-item__at num', text: atText }) : null),
          h('span', { class: 'hist-item__origin', text: originText(m) })));
    }

    function addItems(items) {
      items.forEach(function (m) {
        var key = ui.localDate(m.createdAt);
        if (key !== currentDay) {
          currentDay = key;
          currentList = h('ul', { class: 'hist-list', role: 'list' });
          groups.appendChild(h('section', { class: 'hist-day', aria: { label: dayTitle(m.createdAt) } },
            h('h2', { class: 'hist-day__title', text: dayTitle(m.createdAt) }),
            currentList));
        }
        currentList.appendChild(item(m));
      });
    }

    function emptyState() {
      if (activeCount() || f.q) {
        return ui.empty({
          icon: 'search',
          title: 'Ningún mensaje coincide',
          message: 'Prueba con otras fechas o quita algún filtro.',
          action: { label: 'Limpiar filtros', icon: 'x', variant: 'secondary', onClick: function () { clearBtn.click(); } },
        });
      }
      var sim = ctx.session && ctx.session.whatsappMode === 'simulado' && ctx.can('simulator.use');
      return ui.empty({
        icon: 'history',
        title: 'Aún no hay mensajes',
        message: all
          ? 'Aquí aparece cada mensaje que entra o sale por WhatsApp. Lanza una campaña o espera a que los clientes escriban.'
          : 'Cuando hables con tus clientes por WhatsApp, los mensajes aparecen aquí.',
        action: sim ? { label: 'Probar con el simulador', icon: 'flask', href: '#/simulador', variant: 'secondary' }
          : all && ctx.can('campaigns.manage') ? { label: 'Crear una campaña', icon: 'megaphone', href: '#/campanas/nueva', variant: 'secondary' } : null,
      });
    }

    var pager = ui.pager({
      fetchPage: function (cursor) {
        var query = { cursor: cursor, limit: 50 };
        FILTER_KEYS.forEach(function (k) { if (f[k]) query[k] = f[k]; });
        return api.get('/api/messages', { query: query, signal: ctx.signal });
      },
      onPage: function (items, info) {
        if (info.first) {
          loading.hidden = true;
          results.hidden = false;
          ui.clear(groups);
          ui.clear(emptyHost);
          currentDay = null;
          currentList = null;
          emptyHost.hidden = items.length > 0;
          head.hidden = !items.length;
          if (!items.length) emptyHost.appendChild(emptyState());
        }
        addItems(items);
      },
      onError: function (err, info) {
        if (!info.first) { ui.showError(err); return; }
        loading.hidden = true;
        results.hidden = false;
        ui.clear(groups);
        head.hidden = true;
        ui.clear(emptyHost);
        emptyHost.hidden = false;
        emptyHost.appendChild(ui.errorState(err, reload));
      },
    });

    function reload() {
      loading.hidden = false;
      results.hidden = true;
      return pager.reload();
    }
    refresh.addEventListener('click', function () { ui.withBusy(refresh, reload); });

    container.appendChild(panel);
    container.appendChild(loading);
    container.appendChild(results);
    container.appendChild(pager.el);
    syncChrome();
    reload();

    /* Opciones de los filtros */
    api.get('/api/contacts/filters', { signal: ctx.signal }).then(function (o) {
      if (!ctx.isActive()) return;
      setOptions(citySel, [{ value: '', label: 'Todas' }], (o.cities || []).map(function (c) { return { value: c, label: c }; }), f.city);
      if (sentSel) {
        var advisors = (o.advisors || []).filter(function (a) { return String(a.id) !== String(me.id); });
        setOptions(sentSel, sentFirst, advisors.map(function (a) { return { value: String(a.id), label: a.fullName + (a.isActive ? '' : ' (inactivo)') }; }), f.sentBy);
      }
    }).catch(function () { return null; });
    if (campSel) {
      api.get('/api/campaigns', { query: { limit: 100 }, signal: ctx.signal }).then(function (data) {
        if (!ctx.isActive()) return;
        var list = ((data && data.items) || []).map(function (c) { return { value: String(c.id), label: c.name }; });
        setOptions(campSel, [{ value: '', label: 'Todas' }], list, f.campaignId);
      }).catch(function () { return null; });
    }
  }

  function destroy() {
    cancels.forEach(function (c) { try { c(); } catch (_) { /* nada */ } });
    cancels = [];
  }

  if (window.cofinal) {
    cofinal.register('historial', { title: 'Historial', icon: 'history', nav: true, render: render, destroy: destroy });
  }
})();
