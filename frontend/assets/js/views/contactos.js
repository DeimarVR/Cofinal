/*
 * Cofinal · views/contactos.js
 * Contactos (contrato 5.2):
 *   #/contactos            lista con búsqueda, filtros y «Cargar más»
 *   #/contactos/:id        detalle: etapa, chat, datos, historial, autorizaciones, Ley 1581
 *   #/contactos/importar   asistente de importación (gerencia)
 * Alta manual, edición, reasignación y exportación con código van en diálogos.
 */
(function () {
  'use strict';

  var h = ui.h;

  var STAGES = [
    { value: 'base', label: 'Base' },
    { value: 'lead', label: 'Lead' },
    { value: 'prospecto', label: 'Prospecto' },
    { value: 'aprobado', label: 'Aprobado' },
    { value: 'descartado', label: 'Descartado' },
  ];
  var STAGE_KEYS = STAGES.map(function (s) { return s.value; });
  var RAIL = ['base', 'lead', 'prospecto', 'aprobado'];
  var CENTRALES = [
    { value: 'sin_consultar', label: 'Sin consultar' },
    { value: 'al_dia', label: 'Al día' },
    { value: 'reportado', label: 'Reportado' },
    { value: 'no_autorizo', label: 'No autorizó' },
  ];
  // Lista por defecto del servidor (v1_core). Solo gerencia puede leer la de Configuración.
  var DEFAULT_CREDIT_TYPES = ['Libre inversión', 'Compra de cartera', 'Otro'];
  // config.uploads por defecto (IMPORT_MAX_MB, IMPORT_MAX_ROWS). El servidor no los publica.
  var MAX_IMPORT_MB = 20;
  var MAX_IMPORT_ROWS = 200000;
  var POLL_MS = 1000;
  var ORIGIN_EVENT = {
    importacion: 'Llegó a la base en una importación',
    whatsapp: 'Escribió por primera vez al WhatsApp',
    web: 'Llegó desde la página web',
    manual: 'Lo crearon a mano en el panel',
    redes: 'Llegó de Facebook o Instagram, enviado desde SmartPost',
  };
  var CONSENT_CHANNEL = {
    importacion: 'En una importación',
    whatsapp: 'Por WhatsApp',
    web: 'En la página web',
    asesor: 'Registrada a mano en el panel',
  };

  var timers = [];
  var lastListHref = '#/contactos';

  /* ---- Ayudas ------------------------------------------------------------- */
  function plural(n, one, many) {
    return ui.formatNumber(n) + ' ' + (Number(n) === 1 ? one : many);
  }
  function nameOf(c) { return (c && c.fullName) || 'Sin nombre'; }
  function phoneOf(c) { return (c && (c.phone || c.phoneMasked)) || ''; }
  function telHref(phone) {
    var d = String(phone || '').replace(/[^\d+]/g, '');
    return d.length >= 8 ? 'tel:' + d : null;
  }
  function stageLabel(key) {
    var s = STAGES.find(function (x) { return x.value === key; });
    return s ? s.label : key;
  }
  function itemsOf(data) { return (data && data.items) || []; }
  function later(fn, ms) {
    var t = setTimeout(function () {
      timers = timers.filter(function (x) { return x !== t; });
      fn();
    }, ms);
    timers.push(t);
    return t;
  }

  /** «hace 5 min», «ayer, 3:45 p. m.», «el 18 dic 2026». */
  function when(iso) {
    var r = ui.relativeTime(iso);
    return /^\d/.test(r) ? 'el ' + r : r;
  }

  /** Hora de cierre de la ventana de 24 h: «hasta las 3:45 p. m.» o «hasta mañana a las…». */
  function until(iso) {
    if (!iso) return '';
    var today = ui.localDate(new Date());
    var day = ui.localDate(iso);
    var time = ui.formatTime(iso);
    if (day === today) return 'hasta las ' + time;
    var tomorrow = ui.localDate(new Date(Date.now() + 86400000));
    if (day === tomorrow) return 'hasta mañana a las ' + time;
    return 'hasta el ' + ui.formatDateTime(iso);
  }

  function activity(c) {
    var inAt = c.lastInboundAt ? new Date(c.lastInboundAt).getTime() : 0;
    var outAt = c.lastOutboundAt ? new Date(c.lastOutboundAt).getTime() : 0;
    if (!inAt && !outAt) return { text: 'Sin mensajes', at: null };
    if (inAt >= outAt) return { text: 'Escribió ' + when(c.lastInboundAt), at: c.lastInboundAt };
    return { text: 'Le escribimos ' + when(c.lastOutboundAt), at: c.lastOutboundAt };
  }

  /** Marca de autorización de WhatsApp (texto + ícono, no depende del color). */
  function waMark(c, opts) {
    var o = opts || {};
    var kind = c.optedOut ? 'out' : c.waOptIn ? 'ok' : 'none';
    var long = { out: 'Pidió no recibir mensajes', ok: 'Autorizó WhatsApp', none: 'Sin autorización de WhatsApp' }[kind];
    var short = { out: 'No escribirle', ok: 'Autorizó', none: 'Sin autorización' }[kind];
    var mark = kind === 'none' ? h('span', { class: 'ct-wa__dot', aria: { hidden: 'true' } }) : ui.icon(kind === 'ok' ? 'checkCircle' : 'ban', { size: 16 });
    return h('span', { class: ['ct-wa', 'ct-wa--' + kind], title: long }, mark, h('span', { text: o.short ? short : long }));
  }

  /** Opciones de filtros (ciudades, etiquetas y asesores) para el usuario. */
  function loadOptions(ctx) {
    return api.get('/api/contacts/filters', { signal: ctx.signal }).catch(function (err) {
      if (!err.handled) console.warn('[contactos] no se cargaron las opciones de filtro', err.status);
      return { cities: [], tags: [], advisors: [] };
    });
  }

  /** Llena un <select> conservando el valor (si no está en la lista, lo agrega). */
  function fillSelect(select, first, list, value) {
    ui.clear(select);
    first.forEach(function (o) { select.appendChild(h('option', { value: o.value, text: o.label })); });
    var seen = {};
    list.forEach(function (o) {
      seen[String(o.value)] = true;
      select.appendChild(h('option', { value: o.value, text: o.label, disabled: o.disabled }));
    });
    var isFirst = first.some(function (o) { return String(o.value) === String(value); });
    if (value && !seen[String(value)] && !isFirst) select.appendChild(h('option', { value: value, text: value }));
    select.value = value || '';
  }

  function cityList(id, cities) {
    return h('datalist', { id: id }, (cities || []).map(function (c) { return h('option', { value: c }); }));
  }

  function filtersText(f, opts) {
    var parts = [];
    if (f.q) parts.push('búsqueda «' + f.q + '»');
    if (f.stage) parts.push('etapa ' + stageLabel(f.stage));
    if (f.city) parts.push('ciudad ' + f.city);
    if (f.tag) parts.push('etiqueta ' + f.tag);
    if (f.assignedTo === 'none') parts.push('sin asesor');
    else if (f.assignedTo) {
      var a = (opts.advisors || []).find(function (x) { return String(x.id) === String(f.assignedTo); });
      parts.push('asesor ' + (a ? a.fullName : '#' + f.assignedTo));
    }
    if (f.optIn === 'true') parts.push('con autorización de WhatsApp');
    if (f.optIn === 'false') parts.push('sin autorización de WhatsApp');
    return parts.join(', ');
  }

  /* ======================================================================
   * Lista
   * ==================================================================== */
  function renderList(container, params, ctx) {
    var all = ctx.can('contacts.view_all');
    var q = params.query || {};
    var opts = { cities: [], tags: [], advisors: [] };
    var f = {
      q: (q.q || '').slice(0, 100),
      stage: STAGE_KEYS.indexOf(q.stage) >= 0 ? q.stage : '',
      city: q.city || '',
      tag: q.tag || '',
      assignedTo: all && /^(none|\d{1,18})$/.test(q.assignedTo || '') ? q.assignedTo : '',
      optIn: q.optIn === 'true' || q.optIn === 'false' ? q.optIn : '',
    };

    ctx.setTitle(all ? 'Contactos' : 'Mis clientes');
    var actions = [];
    if (ctx.can('contacts.import')) {
      actions.push(ui.button('Importar', { icon: 'upload', variant: 'secondary', href: '#/contactos/importar' }));
    }
    if (ctx.can('contacts.export')) {
      actions.push(ui.button('Exportar', { icon: 'download', variant: 'secondary', onClick: function () { exportContacts(f, opts); } }));
    }
    if (ctx.can('contacts.import')) {
      actions.push(ui.button('Nuevo contacto', { icon: 'plus', variant: 'primary', onClick: function () { openCreate(ctx, opts); } }));
    }
    ctx.setActions(actions);

    container.appendChild(h('p', { class: 'view__intro', text: all
      ? 'Todos los clientes de Cofinal: la base importada, los que llegan por WhatsApp y los que creas a mano.'
      : 'Los clientes que te asignaron. Ábrelos para cambiar su etapa o seguir la conversación.' }));

    /* Filtros */
    var phoneSearch = ctx.can('contacts.view_phone');
    var search = ui.field({
      label: all ? 'Buscar contactos' : 'Buscar en mis clientes',
      name: 'q',
      type: 'search',
      value: f.q,
      maxlength: 100,
      autocomplete: 'off',
      placeholder: phoneSearch ? 'Nombre o celular' : 'Nombre o ciudad',
      fieldClass: 'ct-filters__search',
      attrs: { enterkeyhint: 'search' },
    });
    var stageSel = ui.field({ label: 'Etapa', name: 'stage', type: 'select', options: [{ value: '', label: 'Todas' }].concat(STAGES), value: f.stage });
    var citySel = ui.field({ label: 'Ciudad', name: 'city', type: 'select', options: [{ value: '', label: 'Todas' }] });
    var tagSel = ui.field({ label: 'Etiqueta', name: 'tag', type: 'select', options: [{ value: '', label: 'Todas' }] });
    var advSel = all ? ui.field({ label: 'Asesor', name: 'assignedTo', type: 'select', options: [{ value: '', label: 'Todos' }] }) : null;
    var optSel = ui.field({
      label: 'WhatsApp',
      name: 'optIn',
      type: 'select',
      value: f.optIn,
      options: [{ value: '', label: 'Todos' }, { value: 'true', label: 'Autorizaron' }, { value: 'false', label: 'Sin autorización' }],
    });
    fillSelect(citySel.input, [{ value: '', label: 'Todas' }], [], f.city);
    fillSelect(tagSel.input, [{ value: '', label: 'Todas' }], [], f.tag);
    if (advSel) fillSelect(advSel.input, [{ value: '', label: 'Todos' }, { value: 'none', label: 'Sin asignar' }], [], f.assignedTo);

    var gridId = ui.uid('ct-filtros');
    var toggleCount = h('span', { class: 'count count--muted', hidden: true });
    var toggle = h('button', {
      type: 'button',
      class: 'btn btn--secondary ct-filters__toggle only-phone',
      aria: { expanded: 'false', controls: gridId },
    }, ui.icon('filter'), h('span', { class: 'btn__text', text: 'Filtros' }), toggleCount);
    var clearBtn = ui.button('Limpiar filtros', { variant: 'ghost', icon: 'x', size: 'sm', className: 'ct-filters__clear' });
    var grid = h('div', { class: 'ct-filters__grid', id: gridId },
      stageSel, citySel, tagSel, advSel, optSel);
    var panel = h('section', { class: 'card ct-filters', aria: { label: 'Buscar y filtrar' } },
      h('div', { class: 'ct-filters__top' }, search, toggle),
      grid,
      h('div', { class: 'ct-filters__foot' }, clearBtn));

    toggle.addEventListener('click', function () {
      var open = !panel.classList.contains('is-open');
      panel.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
    });

    function activeCount() {
      return ['stage', 'city', 'tag', 'assignedTo', 'optIn'].filter(function (k) { return f[k]; }).length;
    }
    function syncChrome() {
      var n = activeCount();
      toggleCount.hidden = !n;
      toggleCount.textContent = n ? String(n) : '';
      clearBtn.parentNode.hidden = !(n || f.q);
      var qs = new URLSearchParams();
      Object.keys(f).forEach(function (k) { if (f[k]) qs.set(k, f[k]); });
      var s = qs.toString();
      lastListHref = '#/contactos' + (s ? '?' + s : '');
      if (ctx.isActive() && window.location.hash !== lastListHref) history.replaceState(null, '', lastListHref);
    }
    function readFilters() {
      f.q = search.input.value.trim();
      f.stage = stageSel.input.value;
      f.city = citySel.input.value;
      f.tag = tagSel.input.value;
      f.assignedTo = advSel ? advSel.input.value : '';
      f.optIn = optSel.input.value;
    }
    function apply() {
      readFilters();
      syncChrome();
      reload();
    }
    var onSearch = ui.debounce(apply, 300);
    timers.push({ cancel: onSearch.cancel });
    search.input.addEventListener('input', onSearch);
    search.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); onSearch.cancel(); apply(); }
    });
    [stageSel, citySel, tagSel, advSel, optSel].forEach(function (s) { if (s) s.input.addEventListener('change', apply); });
    clearBtn.addEventListener('click', function () {
      search.input.value = '';
      stageSel.input.value = '';
      citySel.input.value = '';
      tagSel.input.value = '';
      if (advSel) advSel.input.value = '';
      optSel.input.value = '';
      apply();
      search.input.focus();
    });

    /* Resultados: tabla en escritorio, tarjetas en el celular */
    var columns = [
      {
        key: 'fullName', label: 'Cliente', primary: true, render: function (c) {
          return h('span', { class: 'person' }, ui.avatar(nameOf(c), { size: 'sm' }),
            h('span', { class: 'person__text' },
              h('a', { class: 'row-link person__name', href: '#/contactos/' + encodeURIComponent(c.id), text: nameOf(c) }),
              h('span', { class: 'person__mail num', text: phoneOf(c) })));
        },
      },
      { key: 'city', label: 'Ciudad', render: function (c) { return c.city || null; } },
      { key: 'stage', label: 'Etapa', render: function (c) { return ui.statusBadge('stage', c.stage, c.stageLabel); } },
      all ? {
        key: 'assignedTo', label: 'Asesor', render: function (c) {
          return c.assignedTo ? c.assignedTo.fullName : h('span', { class: 'text-soft', text: 'Sin asignar' });
        },
      } : null,
      { key: 'wa', label: 'WhatsApp', className: 'nowrap', render: function (c) { return waMark(c, { short: true }); } },
      {
        key: 'activity', label: 'Última actividad', render: function (c) {
          var a = activity(c);
          return h('span', { class: a.at ? null : 'text-soft', title: a.at ? ui.formatDateTime(a.at) : null, text: a.text });
        },
      },
    ].filter(Boolean);
    var tbl = ui.table({
      caption: all ? 'Contactos' : 'Mis clientes',
      columns: columns,
      onRowClick: function (c) { ctx.navigate('contactos/' + c.id); },
    });
    tbl.classList.add('hide-phone');
    var cards = h('ul', { class: 'ct-cards only-phone', role: 'list', aria: { label: all ? 'Contactos' : 'Mis clientes' } });
    var emptyHost = h('div', { hidden: true });
    var results = h('section', { class: 'card card--flush ct-results', aria: { label: 'Resultados' } }, tbl, cards, emptyHost);
    var loading = h('div', { class: 'card' }, ui.skeleton({ kind: 'text', lines: 8 }));

    function card(c) {
      var a = activity(c);
      return h('li', null, h('a', { class: 'ct-card', href: '#/contactos/' + encodeURIComponent(c.id) },
        h('span', { class: 'ct-card__top' },
          h('span', { class: 'ct-card__name', text: nameOf(c) }),
          ui.statusBadge('stage', c.stage, c.stageLabel)),
        h('span', { class: 'ct-card__meta meta-list' },
          h('span', { class: 'num', text: phoneOf(c) }),
          c.city ? h('span', { text: c.city }) : null,
          all ? h('span', { text: c.assignedTo ? c.assignedTo.fullName : 'Sin asignar' }) : null),
        h('span', { class: 'ct-card__foot' },
          waMark(c, { short: true }),
          h('span', { class: 'ct-card__when', text: a.text }))));
    }

    function emptyState() {
      var filtered = activeCount() || f.q;
      if (filtered) {
        return ui.empty({
          icon: 'search',
          title: 'Ningún contacto coincide',
          message: 'Revisa cómo escribiste la búsqueda o quita algún filtro.',
          action: { label: 'Limpiar filtros', icon: 'x', variant: 'secondary', onClick: function () { clearBtn.click(); } },
        });
      }
      if (!all) {
        return ui.empty({
          icon: 'users',
          title: 'Todavía no tienes clientes',
          message: 'Cuando el bot termine de atender a un cliente nuevo, te llega aquí por turno. Gerencia también puede asignarte contactos.',
        });
      }
      return ui.empty({
        icon: 'users',
        title: 'Aún no hay contactos',
        message: 'Sube tu base de clientes desde Excel o crea un contacto a mano. Los que escriban al WhatsApp aparecen solos.',
        action: ctx.can('contacts.import') ? { label: 'Importar desde Excel', icon: 'upload', href: '#/contactos/importar' } : null,
      });
    }

    var pager = ui.pager({
      fetchPage: function (cursor) {
        var query = { cursor: cursor, limit: 50 };
        Object.keys(f).forEach(function (k) { if (f[k]) query[k] = f[k]; });
        return api.get('/api/contacts', { query: query, signal: ctx.signal });
      },
      onPage: function (items, info) {
        if (info.first) {
          loading.hidden = true;
          results.hidden = false;
          ui.clear(cards);
          tbl.setRows(items);
          ui.clear(emptyHost);
          emptyHost.hidden = items.length > 0;
          tbl.hidden = !items.length;
          cards.hidden = !items.length;
          if (!items.length) emptyHost.appendChild(emptyState());
        } else {
          tbl.appendRows(items);
        }
        items.forEach(function (c) { cards.appendChild(card(c)); });
      },
      onError: function (err, info) {
        if (!info.first) { ui.showError(err); return; }
        loading.hidden = true;
        results.hidden = false;
        tbl.hidden = true;
        cards.hidden = true;
        ui.clear(emptyHost);
        emptyHost.hidden = false;
        emptyHost.appendChild(ui.errorState(err, reload));
      },
    });

    function reload() {
      loading.hidden = false;
      results.hidden = true;
      pager.reload();
    }

    container.appendChild(panel);
    container.appendChild(loading);
    container.appendChild(results);
    container.appendChild(pager.el);
    syncChrome();
    reload();

    loadOptions(ctx).then(function (o) {
      if (!ctx.isActive()) return;
      opts = o;
      fillSelect(citySel.input, [{ value: '', label: 'Todas' }], (o.cities || []).map(function (c) { return { value: c, label: c }; }), f.city);
      fillSelect(tagSel.input, [{ value: '', label: 'Todas' }], (o.tags || []).map(function (t) { return { value: t, label: t }; }), f.tag);
      tagSel.hidden = !(o.tags || []).length && !f.tag;
      if (advSel) {
        fillSelect(advSel.input, [{ value: '', label: 'Todos' }, { value: 'none', label: 'Sin asignar' }],
          (o.advisors || []).map(function (a) { return { value: String(a.id), label: a.fullName + (a.isActive ? '' : ' (inactivo)') }; }), f.assignedTo);
      }
    });
  }

  /* ---- Exportar ------------------------------------------------------------ */
  async function exportContacts(f, opts) {
    var desc = filtersText(f, opts);
    var body = {};
    Object.keys(f).forEach(function (k) { if (f[k]) body[k] = k === 'optIn' ? f[k] === 'true' : f[k]; });
    var filename = 'contactos-cofinal-' + ui.localDate(new Date()) + '.csv';
    var done = await ui.askCode({
      title: 'Exportar contactos',
      message: (desc ? 'Vas a descargar los contactos con estos filtros: ' + desc + '.' : 'Vas a descargar todos los contactos.') +
        ' El archivo trae nombres y celulares completos: guárdalo en un lugar seguro. La descarga queda en el registro de actividad con tu nombre y la cantidad. Máximo 5 por hora.',
      confirmText: 'Descargar CSV',
      onSubmit: function (code) {
        return api.download('/api/contacts/export', { body: Object.assign({ code: code }, body), filename: filename });
      },
    });
    if (done) ui.toast('Archivo descargado: ' + filename, 'ok');
  }

  /* ---- Nuevo contacto -------------------------------------------------------- */
  function openCreate(ctx, opts) {
    var listId = ui.uid('ct-ciudades');
    var name = ui.field({ label: 'Nombre completo', name: 'fullName', maxlength: 120, autocomplete: 'off', required: true });
    var phone = ui.field({
      label: 'Celular', name: 'phone', type: 'tel', inputmode: 'tel', maxlength: 20, autocomplete: 'off', required: true,
      hint: 'Celular de 10 dígitos, por ejemplo 300 123 4567. Si es de otro país, empieza con +.',
    });
    var city = ui.field({ label: 'Ciudad', name: 'city', maxlength: 60, optional: true, autocomplete: 'off', attrs: { list: listId } });
    var tags = ui.chipsInput({ label: 'Etiquetas (opcional)', max: 10, maxLength: 40, placeholder: 'Ej.: Feria Pasto', hint: 'Sirven para filtrar y armar campañas.' });
    var source = ui.field({
      label: '¿Cómo lo autorizó?', name: 'optInSource', maxlength: 200, autocomplete: 'off',
      placeholder: 'Ej.: Formulario de solicitud de crédito firmado',
      hint: 'Queda guardado como soporte de la autorización (Ley 1581).',
    });
    source.hidden = true;
    var optIn = ui.toggle({
      label: 'Autorizó mensajes por WhatsApp',
      hint: 'Solo actívalo si tienes el soporte. Sin autorización se guarda, pero no recibe campañas.',
      onChange: function (on) { source.hidden = !on; if (on) source.input.focus(); },
    });
    var formError = h('div', { class: 'note note--danger', role: 'alert', hidden: true });

    ui.modal({
      title: 'Nuevo contacto',
      icon: 'userPlus',
      content: h('div', { class: 'stack' }, formError, name, phone, city, cityList(listId, opts.cities), tags, optIn, source),
      actions: [
        { label: 'Cancelar', variant: 'secondary', value: null },
        {
          label: 'Crear contacto',
          variant: 'primary',
          submit: true,
          onClick: async function () {
            [name, phone, city, source].forEach(function (x) { x.setError(null); });
            formError.hidden = true;
            var body = { fullName: name.input.value.trim(), phone: phone.input.value.trim() };
            if (!body.fullName) { name.setError('Escribe el nombre del cliente.'); name.input.focus(); return false; }
            if (String(body.phone).replace(/\D/g, '').length < 8) { phone.setError('Escribe el celular completo.'); phone.input.focus(); return false; }
            if (city.input.value.trim()) body.city = city.input.value.trim();
            var t = tags.getValues();
            if (t.length) body.tags = t;
            if (optIn.input.checked) {
              body.waOptIn = true;
              body.optInSource = source.input.value.trim();
              if (!body.optInSource) { source.setError('Cuéntanos dónde o cómo lo autorizó.'); source.input.focus(); return false; }
            }
            var created;
            try {
              created = await api.post('/api/contacts', body);
            } catch (err) {
              if (err.handled) return false;
              if (err.code === 'DUPLICATE_PHONE' || err.code === 'SUPPRESSED_PHONE' || err.code === 'BAD_PHONE') {
                phone.setError(err.message); phone.input.focus(); return false;
              }
              if (err.code === 'OPT_IN_SOURCE') { source.setError(err.message); return false; }
              if (err.status === 400) {
                ui.clear(formError);
                ui.append(formError, [ui.icon('alert'), h('p', { text: err.message })]);
                formError.hidden = false;
                return false;
              }
              throw err;
            }
            ui.toast('Contacto creado.', 'ok');
            ctx.navigate('contactos/' + created.id);
            return true;
          },
        },
      ],
    });
  }

  /* ======================================================================
   * Detalle
   * ==================================================================== */
  function renderDetail(container, id, ctx) {
    var all = ctx.can('contacts.view_all');
    ctx.setTitle(all ? 'Contacto' : 'Cliente');
    ctx.setBack(lastListHref);
    var root = h('div', { class: 'ct-detail' });
    container.appendChild(root);
    var data = null;
    var options = null;

    async function load(silent) {
      if (!silent) {
        ui.clear(root);
        root.appendChild(ui.skeleton({ kind: 'cards', count: 3 }));
      }
      try {
        data = await api.get('/api/contacts/' + encodeURIComponent(id), { signal: ctx.signal });
      } catch (err) {
        if (err.handled || !ctx.isActive()) return;
        if (silent && err.status !== 404) { ui.showError(err); if (data) paint(); return; }
        ui.clear(root);
        if (err.status === 404) {
          ctx.setTitle('No encontrado');
          ctx.setActions(null);
          root.appendChild(ui.empty({
            icon: 'search',
            title: 'No encontramos este contacto',
            message: all
              ? 'No existe o sus datos se eliminaron por solicitud del cliente.'
              : 'No existe o no está asignado a ti. Si crees que debería estar en tus clientes, pregúntale a gerencia.',
            action: { label: all ? 'Ver contactos' : 'Ver mis clientes', href: '#/contactos', variant: 'secondary', icon: 'arrowLeft' },
          }));
          return;
        }
        root.appendChild(ui.errorState(err, function () { load(false); }));
        return;
      }
      if (!ctx.isActive()) return;
      paint();
    }

    function merge(summary) {
      if (!summary) return;
      Object.keys(summary).forEach(function (k) { data[k] = summary[k]; });
    }

    function getOptions() {
      if (!options) options = loadOptions(ctx);
      return options;
    }

    function paint() {
      ctx.setTitle(nameOf(data));
      ctx.setActions(ctx.can('contacts.edit')
        ? ui.button('Editar datos', { icon: 'edit', variant: 'secondary', onClick: openEdit })
        : null);
      ui.clear(root);
      root.appendChild(headCard());
      root.appendChild(h('div', { class: 'ct-detail__grid' },
        h('div', { class: 'ct-detail__col' }, dataCard(), ambassadorCard(), timelineCard()),
        h('div', { class: 'ct-detail__col' }, consentsCard(), dangerCard())));
    }

    /* Encabezado: identidad, ventana de chat y etapa */
    function headCard() {
      var c = data;
      var phone = c.phone
        ? h('a', { class: 'ct-head__phone num', href: telHref(c.phone), text: c.phone, aria: { label: 'Llamar al ' + c.phone } })
        : h('span', { class: 'ct-head__phone num', text: c.phoneMasked, title: 'Tu rol no ve el celular completo' });
      var meta = [c.city, c.creditType].filter(Boolean);
      return h('section', { class: 'card ct-head', aria: { label: 'Resumen del contacto' } },
        h('div', { class: 'ct-head__id' },
          ui.avatar(nameOf(c)),
          h('div', { class: 'ct-head__text' },
            h('p', { class: 'ct-head__name', text: nameOf(c) }),
            h('div', { class: 'ct-head__line' },
              phone,
              c.phone ? ui.copyButton(c.phone, { iconOnly: true, label: 'Copiar celular', size: 'sm', variant: 'ghost', done: 'Celular copiado.' }) : null))),
        h('div', { class: 'ct-head__more' },
          meta.length ? h('p', { class: 'ct-head__meta meta-list' }, meta.map(function (t) { return h('span', { text: t }); })) : null,
          h('div', { class: 'ct-head__marks' },
            waMark(c),
            (c.tags || []).map(function (t) { return h('span', { class: 'ct-tag', text: t }); }))),
        chatStrip(),
        stageRail());
    }

    function chatStrip() {
      var conv = data.conversation || {};
      var open = Boolean(conv.windowOpen);
      var unread = Number(conv.unreadCount) || 0;
      var title = open ? 'Ventana abierta ' + until(conv.windowExpiresAt) : 'Ventana de 24 horas cerrada';
      var sub = open
        ? 'Puedes escribirle mensajes normales desde el chat.'
        : 'Solo se le puede escribir con una plantilla aprobada. Se abre otra vez cuando el cliente escriba.';
      var canChat = ctx.can('chats.reply');
      return h('div', { class: ['ct-chat', open ? 'is-open' : 'is-closed'] },
        h('span', { class: 'ct-chat__icon' }, ui.icon(open ? 'chat' : 'clock')),
        h('span', { class: 'ct-chat__text' },
          h('span', { class: 'ct-chat__title' }, title, unread ? ui.badge(plural(unread, 'sin leer', 'sin leer'), 'accent') : null),
          h('span', { class: 'ct-chat__sub', text: sub })),
        canChat ? ui.button('Abrir chat', { href: '#/chats/' + encodeURIComponent(data.id), icon: 'chat', variant: unread ? 'accent' : 'primary', className: 'ct-chat__btn' }) : null);
    }

    function stageRail() {
      var current = data.stage;
      var canEdit = ctx.can('contacts.edit');
      var curIdx = RAIL.indexOf(current);
      var buttons = [];
      var hintEl = h('p', { class: 'ct-stage__hint', id: ui.uid('ct-etapa-ayuda') });

      function step(s) {
        var idx = RAIL.indexOf(s.value);
        var state = s.value === current ? 'current' : (idx >= 0 && curIdx >= 0 && idx < curIdx) ? 'done' : 'todo';
        var lockedBase = s.value === 'base' && !all && current !== 'base';
        var btn = h('button', {
          type: 'button',
          class: ['ct-stage__step', 'ct-stage__step--' + s.value, 'is-' + state],
          aria: { pressed: String(s.value === current), describedby: hintEl.id },
          disabled: !canEdit || lockedBase,
          title: lockedBase ? 'Solo gerencia puede devolver un contacto a Base.' : null,
        },
        state === 'done' ? ui.icon('check', { size: 16 }) : null,
        h('span', { text: s.label }));
        btn.addEventListener('click', function () { choose(s, btn); });
        buttons.push(btn);
        return btn;
      }

      async function choose(s, btn) {
        if (s.value === current) return;
        buttons.forEach(function (b) { b.disabled = true; });
        btn.classList.add('is-busy');
        try {
          var summary = await api.patch('/api/contacts/' + encodeURIComponent(data.id), { stage: s.value });
          merge(summary);
          ui.toast(s.value === 'descartado' ? 'Contacto marcado como descartado.' : 'Etapa cambiada a ' + s.label + '.', 'ok');
          await load(true);
        } catch (err) {
          ui.showError(err);
          if (ctx.isActive()) paint();
        }
      }

      var track = h('ol', { class: 'ct-stage__track', role: 'list' },
        STAGES.slice(0, 4).map(function (s) { return h('li', null, step(s)); }));
      var drop = step(STAGES[4]);
      hintEl.textContent = !canEdit
        ? 'Tu rol no puede cambiar la etapa.'
        : all
          ? 'Toca otra etapa para mover al cliente. El cambio queda en su historial.'
          : 'Toca otra etapa para mover al cliente. Solo gerencia puede devolverlo a Base.';
      return h('div', { class: 'ct-stage', role: 'group', aria: { label: 'Etapa del cliente' } },
        h('p', { class: 'ct-stage__title', text: 'Etapa' }),
        h('div', { class: 'ct-stage__row' }, track, h('div', { class: 'ct-stage__drop' }, drop)),
        hintEl);
    }

    /* Datos */
    function dataCard() {
      var c = data;
      var canEdit = ctx.can('contacts.edit');
      var kv = h('dl', { class: 'kv ct-kv' });
      function row(label, value) {
        kv.appendChild(h('dt', { text: label }));
        kv.appendChild(h('dd', null, value === null || value === undefined || value === '' ? h('span', { class: 'text-soft', text: '—' }) : value));
      }
      row('Celular', c.phone || c.phoneMasked);
      row('Cédula', c.document);
      row('Ciudad', c.city);
      row('Le interesa', c.creditType);
      row('Etiquetas', (c.tags || []).length ? h('span', { class: 'ct-tags' }, c.tags.map(function (t) { return h('span', { class: 'ct-tag', text: t }); })) : null);
      row('Origen', c.originLabel);
      var advisor = c.assignedTo ? c.assignedTo.fullName : h('span', { class: 'text-soft', text: 'Sin asignar' });
      row('Asesor', ctx.can('contacts.assign')
        ? h('span', { class: 'ct-kv__with-btn' }, h('span', null, advisor),
          ui.button(c.assignedTo ? 'Reasignar' : 'Asignar', { size: 'sm', variant: 'secondary', icon: 'users', onClick: openReassign }))
        : advisor);

      var centrales = h('select', { class: 'input ct-select', aria: { label: 'Estado en centrales de riesgo' }, disabled: !canEdit },
        CENTRALES.map(function (o) { return h('option', { value: o.value, text: o.label }); }));
      centrales.value = c.centralesStatus || 'sin_consultar';
      centrales.addEventListener('change', async function () {
        var value = centrales.value;
        var prev = data.centralesStatus;
        centrales.disabled = true;
        try {
          merge(await api.patch('/api/contacts/' + encodeURIComponent(data.id), { centralesStatus: value }));
          var label = (CENTRALES.find(function (o) { return o.value === value; }) || {}).label;
          ui.toast('Centrales de riesgo: ' + label + '.', 'ok');
        } catch (err) {
          ui.showError(err);
          centrales.value = prev || 'sin_consultar';
        } finally {
          centrales.disabled = !canEdit;
        }
      });
      row('Centrales de riesgo', centrales);
      row('En la base desde', ui.formatDate(c.createdAt));
      row('Último mensaje del cliente', c.lastInboundAt ? h('span', { title: ui.formatDateTime(c.lastInboundAt), text: ui.relativeTime(c.lastInboundAt) }) : 'Nunca ha escrito');
      row('Último mensaje enviado', c.lastOutboundAt ? h('span', { title: ui.formatDateTime(c.lastOutboundAt), text: ui.relativeTime(c.lastOutboundAt) }) : 'Ninguno');
      return h('section', { class: 'card', aria: { label: 'Datos del cliente' } },
        h('div', { class: 'card__head' }, h('h2', { class: 'card__title', text: 'Datos' })),
        kv);
    }

    /* Historial: etapas y asignaciones en una sola línea de tiempo */
    function timelineCard() {
      var items = [];
      (data.stageEvents || []).forEach(function (e) {
        var text = e.from
          ? [h('span', { text: 'Pasó de ' }), h('strong', { text: e.fromLabel || stageLabel(e.from) }), h('span', { text: ' a ' }), h('strong', { text: e.toLabel || stageLabel(e.to) })]
          : [h('span', { text: 'Entró como ' }), h('strong', { text: e.toLabel || stageLabel(e.to) })];
        items.push({ at: e.createdAt, kind: 'stage', tone: e.to, text: text, who: e.userName || 'Automático', extra: e.reason });
      });
      (data.assignmentEvents || []).forEach(function (e) {
        var to = e.toUser && e.toUser.fullName;
        var from = e.fromUser && e.fromUser.fullName;
        var text;
        if (e.reason === 'turno' && to) text = [h('span', { text: 'Asignado por turno a ' }), h('strong', { text: to })];
        else if (to && from) text = [h('span', { text: 'Reasignado de ' }), h('strong', { text: from }), h('span', { text: ' a ' }), h('strong', { text: to })];
        else if (to) text = [h('span', { text: 'Asignado a ' }), h('strong', { text: to })];
        else text = [h('span', { text: 'Quedó sin asesor' }), from ? h('span', { text: ' (lo tenía ' + from + ')' }) : null];
        items.push({ at: e.createdAt, kind: 'assign', text: text, who: e.byUserName || (e.reason === 'turno' ? 'Reparto automático' : 'Automático') });
      });
      items.sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
      items.push({ at: data.createdAt, kind: 'created', text: h('span', { text: ORIGIN_EVENT[data.origin] || 'Llegó a la base' }) });

      var list = h('ol', { class: 'ct-tl', role: 'list' }, items.map(function (it) {
        return h('li', { class: ['ct-tl__item', 'ct-tl__item--' + it.kind, it.tone ? 'is-' + it.tone : null] },
          h('span', { class: 'ct-tl__dot', aria: { hidden: 'true' } }),
          h('div', { class: 'ct-tl__body' },
            h('p', { class: 'ct-tl__text' }, it.text),
            h('p', { class: 'ct-tl__meta meta-list' },
              it.who ? h('span', { text: it.who }) : null,
              h('span', { title: ui.formatDateTime(it.at), text: ui.relativeTime(it.at) }),
              it.extra ? h('span', { text: it.extra }) : null)));
      }));
      return h('section', { class: 'card', aria: { label: 'Historial del cliente' } },
        h('div', { class: 'card__head card__head--stack' },
          h('h2', { class: 'card__title', text: 'Historial' }),
          h('p', { class: 'card__sub', text: 'Cambios de etapa y de asesor, del más reciente al más antiguo.' })),
        list);
    }

    /* Embajador: a quién se lo pasó el bot y qué respondió */
    function ambassadorCard() {
      var list = data.ambassadorLeads || [];
      if (!list.length) return null;
      var TONE = { atendido: 'ok', solicitud: 'ok', no_contesta: 'warn', no_interesa: 'muted' };
      var FTONE = { pendiente: 'muted', preguntado: 'info', respondido: 'ok', sin_respuesta: 'danger' };
      return h('section', { class: 'card', aria: { label: 'Embajador' } },
        h('div', { class: 'card__head card__head--stack' },
          h('h2', { class: 'card__title', text: 'Embajador' }),
          h('p', { class: 'card__sub', text: 'A quién se le pasó el cliente y qué respondió el embajador.' })),
        h('div', { class: 'stack stack--sm' }, list.map(function (l) {
          var who = l.ambassador ? l.ambassador.fullName : 'Sin embajador activo';
          var place = l.nearest && l.requestedCity ? l.requestedCity + ' → agencia ' + l.agency : l.agency;
          var ups = (l.updates || []).slice().reverse();
          return h('div', { class: 'emb-up' },
            h('p', { class: 'emb-up__head' },
              l.outcome ? ui.badge(l.outcomeLabel, TONE[l.outcome] || 'muted') : ui.badge(l.followupLabel, FTONE[l.followupStatus] || 'muted'),
              h('span', { class: 'text-strong', text: who }),
              l.ambassador ? h('span', { class: 'text-soft text-sm', text: l.ambassador.phone }) : null),
            h('p', { class: 'text-soft text-sm meta-list' },
              h('span', { text: place }),
              l.source === 'smartpost' && l.page ? h('span', { text: 'Vino de ' + l.page }) : null,
              l.need ? h('span', { text: l.need }) : null,
              h('span', { title: ui.formatDateTime(l.createdAt), text: 'Pasado ' + ui.relativeTime(l.createdAt) }),
              h('span', { text: l.statusLabel })),
            l.conversation ? h('details', { class: 'emb-conv text-sm' },
              h('summary', { text: 'Ver la conversación' }),
              h('p', { class: 'emb-conv__text', text: l.conversation })) : null,
            ups.length ? h('ol', { class: 'emb-ups', role: 'list' }, ups.map(function (u) {
              return h('li', null,
                h('p', { class: 'text-sm' },
                  u.outcomeLabel ? h('strong', { text: u.outcomeLabel + (u.comment ? ': ' : '') }) : null,
                  u.comment ? h('span', { text: u.comment }) : null),
                h('p', { class: 'text-soft text-xs', title: ui.formatDateTime(u.createdAt), text: ui.relativeTime(u.createdAt) }));
            })) : null);
        })));
    }

    /* Autorizaciones */
    function consentsCard() {
      var list = data.consents || [];
      var body = [];
      if (data.optedOut) {
        body.push(h('div', { class: 'note note--danger' }, ui.icon('ban'),
          h('p', null, h('strong', { text: 'Pidió no recibir más mensajes. ' }), 'No le llegan campañas aunque haya autorizado antes.')));
      }
      if (!list.length) {
        body.push(ui.empty({
          icon: 'shield',
          compact: true,
          title: 'Sin autorizaciones registradas',
          message: 'Mientras no autorice, no recibe campañas por WhatsApp. Si escribe al WhatsApp de Cofinal, el bot le pide la autorización.',
        }));
      } else {
        body.push(h('ul', { class: 'ct-consents', role: 'list' }, list.map(function (k) {
          var by = CONSENT_CHANNEL[k.channel] || k.channelLabel || null;
          return h('li', { class: ['ct-consent', k.granted ? 'is-granted' : 'is-revoked'] },
            h('span', { class: 'ct-consent__icon' }, ui.icon(k.granted ? 'shieldCheck' : 'xCircle', { size: 20 })),
            h('div', { class: 'ct-consent__body' },
              h('p', { class: 'ct-consent__title' }, k.kindLabel || k.kind, h('span', { class: 'ct-consent__state', text: k.granted ? 'Autorizó' : 'Retiró la autorización' })),
              h('p', { class: 'ct-consent__meta meta-list' },
                by ? h('span', { text: by }) : null,
                h('span', { text: ui.formatDateTime(k.createdAt) })),
              k.text ? h('p', { class: 'ct-consent__text', text: k.text }) : null));
        })));
      }
      return h('section', { class: 'card', aria: { label: 'Autorizaciones' } },
        h('div', { class: 'card__head card__head--stack' },
          h('h2', { class: 'card__title', text: 'Autorizaciones' }),
          h('p', { class: 'card__sub', text: 'Qué autorizó el cliente, cuándo y por qué medio.' })),
        h('div', { class: 'stack stack--sm' }, body));
    }

    /* Ley 1581 */
    function dangerCard() {
      if (!ctx.can('contacts.delete')) return null;
      var btn = ui.button('Eliminar datos', { variant: 'danger-ghost', icon: 'trash', className: 'ct-danger__btn' });
      btn.addEventListener('click', confirmDelete);
      return h('section', { class: 'card ct-danger', aria: { label: 'Eliminar datos personales' } },
        h('div', { class: 'card__head card__head--stack' },
          h('h2', { class: 'card__title', text: 'Eliminar datos (Ley 1581)' }),
          h('p', { class: 'card__sub', text: 'Úsalo solo cuando el cliente pida que borremos sus datos.' })),
        h('ul', { class: 'ct-danger__list' },
          h('li', { text: 'Su nombre pasa a «Contacto eliminado» y se borran celular, cédula, ciudad, etiquetas y el texto de sus mensajes.' }),
          h('li', { text: 'Su número queda bloqueado: no se vuelve a cargar en importaciones ni a mano.' }),
          h('li', { text: 'Queda un registro de auditoría con tu nombre. No se puede deshacer.' })),
        btn);
    }

    async function confirmDelete() {
      var ok = await ui.confirm({
        title: '¿Eliminar los datos de ' + nameOf(data) + '?',
        message: h('div', { class: 'stack stack--sm' },
          h('p', { text: 'El contacto queda anónimo para siempre: no podrás ver su nombre, su celular ni sus mensajes, y sus campañas pendientes se omiten.' }),
          h('p', { class: 'text-strong', text: 'Esto no se puede deshacer.' })),
        confirmText: 'Sí, eliminar datos',
        danger: true,
      });
      if (!ok) return;
      var done = await ui.askCode({
        title: 'Confirma la eliminación',
        message: 'Escribe tu código de 6 dígitos para eliminar los datos de ' + nameOf(data) + '. Quedará registrado con tu nombre.',
        confirmText: 'Eliminar datos',
        danger: true,
        onSubmit: function (code) { return api.del('/api/contacts/' + encodeURIComponent(data.id), { code: code }); },
      });
      if (!done) return;
      ui.toast('Datos eliminados. El contacto quedó anónimo.', 'ok');
      ctx.navigate(lastListHref);
    }

    /* Editar */
    async function openEdit() {
      var c = data;
      var o = await getOptions();
      // Los tipos de crédito del bot llegan con los filtros (también para el asesor).
      var creditTypes = (o && Array.isArray(o.creditTypes) && o.creditTypes.length) ? o.creditTypes : DEFAULT_CREDIT_TYPES;
      if (!ctx.isActive()) return;
      var creditOptions = [{ value: '', label: 'Sin definir' }].concat(creditTypes.map(function (t) { return { value: t, label: t }; }));
      if (c.creditType && creditTypes.indexOf(c.creditType) < 0) creditOptions.push({ value: c.creditType, label: c.creditType });
      var listId = ui.uid('ct-ciudades');
      var name = ui.field({ label: 'Nombre completo', name: 'fullName', maxlength: 120, value: c.fullName || '', autocomplete: 'off' });
      var city = ui.field({ label: 'Ciudad', name: 'city', maxlength: 60, value: c.city || '', optional: true, autocomplete: 'off', attrs: { list: listId } });
      var credit = ui.field({ label: 'Le interesa', name: 'creditType', type: 'select', options: creditOptions, value: c.creditType || '' });
      var tags = ui.chipsInput({ label: 'Etiquetas', values: c.tags || [], max: 10, maxLength: 40, placeholder: 'Ej.: Feria Pasto' });
      var formError = h('div', { class: 'note note--danger', role: 'alert', hidden: true });

      ui.modal({
        title: 'Editar datos',
        icon: 'edit',
        content: h('div', { class: 'stack' }, formError, name, city, cityList(listId, o.cities), credit, tags),
        actions: [
          { label: 'Cancelar', variant: 'secondary', value: null },
          {
            label: 'Guardar cambios',
            variant: 'primary',
            submit: true,
            onClick: async function () {
              name.setError(null);
              formError.hidden = true;
              var patch = {};
              var fullName = name.input.value.trim();
              if (!fullName) { name.setError('Escribe el nombre del cliente.'); name.input.focus(); return false; }
              if (fullName !== (c.fullName || '')) patch.fullName = fullName;
              var cityVal = city.input.value.trim();
              if (cityVal !== (c.city || '')) patch.city = cityVal || null;
              var creditVal = credit.input.value;
              if (creditVal !== (c.creditType || '')) patch.creditType = creditVal || null;
              var t = tags.getValues();
              if (JSON.stringify(t) !== JSON.stringify(c.tags || [])) patch.tags = t;
              if (!Object.keys(patch).length) return true;
              try {
                merge(await api.patch('/api/contacts/' + encodeURIComponent(c.id), patch));
              } catch (err) {
                if (err.handled) return false;
                if (err.status === 400) {
                  ui.clear(formError);
                  ui.append(formError, [ui.icon('alert'), h('p', { text: err.message })]);
                  formError.hidden = false;
                  return false;
                }
                throw err;
              }
              ui.toast('Cambios guardados.', 'ok');
              if (ctx.isActive()) paint();
              return true;
            },
          },
        ],
      });
    }

    /* Reasignar */
    async function openReassign() {
      var o = await getOptions();
      if (!ctx.isActive()) return;
      var current = data.assignedTo ? String(data.assignedTo.id) : '';
      var advisors = (o.advisors || []).slice();
      var options = [{ value: '', label: 'Sin asesor' }].concat(advisors.map(function (a) {
        return { value: String(a.id), label: a.fullName + (a.isActive ? '' : ' (inactivo)'), disabled: !a.isActive && String(a.id) !== current };
      }));
      var sel = ui.field({
        label: 'Asesor', name: 'assignedTo', type: 'select', options: options, value: current,
        hint: 'El asesor nuevo verá el contacto y su chat; el anterior deja de verlos. Queda en el historial.',
      });
      ui.modal({
        title: 'Asignar a ' + nameOf(data),
        icon: 'users',
        size: 'sm',
        content: h('div', { class: 'stack' }, sel),
        actions: [
          { label: 'Cancelar', variant: 'secondary', value: null },
          {
            label: 'Guardar',
            variant: 'primary',
            submit: true,
            onClick: async function () {
              var value = sel.input.value;
              if (value === current) return true;
              await api.patch('/api/contacts/' + encodeURIComponent(data.id), { assignedTo: value ? Number(value) : null });
              var a = advisors.find(function (x) { return String(x.id) === value; });
              ui.toast(a ? 'Contacto asignado a ' + a.fullName + '.' : 'El contacto quedó sin asesor.', 'ok');
              load(true);
              return true;
            },
          },
        ],
      });
    }

    return load(false);
  }

  /* ======================================================================
   * Importar
   * ==================================================================== */
  var MAP_FIELDS = [
    { key: 'fullName', label: 'Nombre', hint: 'O nombre completo.',
      help: 'El nombre de la persona. Si el archivo trae los nombres y los apellidos en columnas separadas, elige aquí la de nombres y en «Apellidos» la otra.' },
    { key: 'lastName', label: 'Apellidos', hint: 'Si vienen aparte, se unen al nombre.',
      help: 'Solo si los apellidos vienen en otra columna. Se pegan al nombre. Si el nombre ya viene completo en una sola columna, deja «No usar».' },
    { key: 'phone', label: 'Celular', hint: 'Obligatorio.',
      help: 'El número de WhatsApp. Puede venir con o sin +57, con espacios o guiones: el sistema lo arregla. Los teléfonos fijos y los números mal escritos se dejan por fuera.' },
    { key: 'city', label: 'Ciudad',
      help: 'Sirve para mandar campañas por municipio. Se compara con los municipios de Cofinal sin importar tildes ni mayúsculas. Si el archivo no la trae, deja «No usar».' },
    { key: 'document', label: 'Cédula', hint: 'Se guarda cifrada.',
      help: 'Para saber quién es el asociado. Se guarda cifrada y en el panel solo se ven los últimos números.' },
    { key: 'tags', label: 'Etiquetas', hint: 'Lote o grupo. Varias, separadas por coma.',
      help: 'Sirven para agrupar a las personas y escoger después a quién le llega una campaña. Elige la columna que diga a qué grupo pertenece cada uno, por ejemplo «CALIDAD DE» (Delegado, Consejo Admin., Junta Vigilancia) o un lote como «Feria Pasto». Cada valor de esa columna queda como una etiqueta.' },
    { key: 'optIn', label: 'Autorización de WhatsApp', hint: 'Sí, X o 1 cuenta como autorizado.',
      help: 'La columna que dice si la persona aceptó recibir mensajes de Cofinal por WhatsApp (Sí, X o 1). Solo se usa si arriba elegiste «El archivo trae una columna de autorización». Sin autorización no le llegan las campañas.' },
  ];

  /** Botón «?» junto al título de un campo: muestra u oculta para qué sirve. */
  function addHelp(wrap, label, text) {
    var lab = wrap.querySelector('label');
    if (!lab || !text) return;
    var note = h('p', { class: 'field__help', hidden: true, text: text });
    note.id = ui.uid('help');
    var btn = h('button', {
      type: 'button',
      class: 'help-btn',
      text: '?',
      title: '¿Para qué sirve?',
      aria: { label: '¿Para qué sirve ' + label + '?', expanded: 'false', controls: note.id },
      onClick: function (e) {
        e.preventDefault();
        var open = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', String(open));
        note.hidden = !open;
      },
    });
    var row = h('div', { class: 'field__labelrow' });
    wrap.insertBefore(row, lab);
    row.appendChild(lab);
    row.appendChild(btn);
    wrap.insertBefore(note, row.nextSibling);
  }
  var MODES = [
    {
      value: 'columna',
      title: 'El archivo trae una columna de autorización',
      text: 'Usamos la columna «Autoriza», «Acepta» o «Habeas data». Las filas con Sí, X o 1 quedan autorizadas; las demás se cargan sin autorización.',
    },
    {
      value: 'todos',
      title: 'Todos autorizaron',
      text: 'Elígelo solo si cada persona firmó o aceptó recibir mensajes de Cofinal por WhatsApp. Debes decir dónde lo autorizaron.',
    },
    {
      value: 'ninguno',
      title: 'No autorizaron',
      text: 'Se cargan para tenerlos en la base, pero no reciben campañas hasta que autoricen (por ejemplo, cuando escriban al WhatsApp).',
    },
  ];

  function fileSize(bytes) {
    if (bytes < 1024 * 1024) return ui.formatNumber(Math.max(1, Math.round(bytes / 1024))) + ' KB';
    return ui.formatNumber(bytes / (1024 * 1024), { maximumFractionDigits: 1 }) + ' MB';
  }

  /** Fila de libro: etiqueta, explicación y cifra. */
  function ledgerRow(label, value, opts) {
    var o = opts || {};
    return h('div', { class: ['ct-ledger__row', o.kind ? 'ct-ledger__row--' + o.kind : null] },
      h('dt', null, h('span', { class: 'ct-ledger__label', text: label }), o.hint ? h('span', { class: 'ct-ledger__hint', text: o.hint }) : null),
      h('dd', { class: 'num', text: (o.minus && value ? '−' : '') + ui.formatNumber(value || 0) }));
  }

  /** Resultado de una importación terminada (lote). */
  function batchLedger(b) {
    var omitted = (b.invalid || 0) + (b.duplicated || 0) + (b.suppressed || 0);
    return h('dl', { class: 'ct-ledger' },
      ledgerRow('Filas en el archivo', b.totalRows),
      ledgerRow('Nuevos', b.inserted, { kind: 'strong', hint: 'Entraron a la base en etapa Base.' }),
      ledgerRow('Actualizados', b.updated, { hint: 'Ya existían: se llenaron datos vacíos o se sumaron etiquetas.' }),
      ledgerRow('Sin cambios', b.unchanged, { hint: 'Ya existían con todos sus datos.' }),
      omitted ? ledgerRow('Omitidos', omitted, { kind: 'group' }) : null,
      b.invalid ? ledgerRow('Sin celular válido', b.invalid, { kind: 'sub' }) : null,
      b.duplicated ? ledgerRow('Repetidos en el archivo', b.duplicated, { kind: 'sub', hint: 'Se unieron con la primera fila de ese celular.' }) : null,
      b.suppressed ? ledgerRow('Pidieron borrar sus datos', b.suppressed, { kind: 'sub', hint: 'Ley 1581: nunca se vuelven a cargar.' }) : null);
  }

  function renderImport(container, params, ctx) {
    ctx.setTitle('Importar contactos');
    ctx.setBack('#/contactos');
    if (!ctx.can('contacts.import')) {
      container.appendChild(ui.empty({
        icon: 'lock', tone: 'warn', title: 'No puedes importar contactos',
        message: 'Solo gerencia carga la base de clientes. Si necesitas subir una lista, pídeselo.',
        action: { label: 'Volver a contactos', href: '#/contactos', variant: 'secondary' },
      }));
      return;
    }

    var state = { step: 1, file: null, mode: 'columna', source: '', preview: null, mapping: null, touched: false, batchId: null };
    var stepNames = ['Archivo', 'Revisión', 'Carga'];
    var stepper = h('ol', { class: 'ct-steps', role: 'list', aria: { label: 'Pasos de la importación' } });
    var stage = h('div', { class: 'ct-import__stage' });
    var recentHost = h('div', { class: 'stack stack--sm' });
    var recentCard = h('section', { class: 'card ct-recent', aria: { label: 'Importaciones recientes' } },
      h('div', { class: 'card__head card__head--stack' },
        h('h2', { class: 'card__title', text: 'Importaciones recientes' }),
        h('p', { class: 'card__sub', text: 'Las últimas cargas y su resultado.' })),
      recentHost);

    container.appendChild(h('p', { class: 'view__intro', text: 'Sube la base de clientes desde Excel o CSV. Primero revisamos el archivo y te mostramos qué va a pasar; nada se guarda hasta que confirmes.' }));
    container.appendChild(h('div', { class: 'ct-import' },
      h('div', { class: 'ct-import__main' }, stepper, stage),
      recentCard));

    function paintSteps() {
      ui.clear(stepper);
      stepNames.forEach(function (name, i) {
        var n = i + 1;
        var st = n < state.step ? 'done' : n === state.step ? 'current' : 'todo';
        stepper.appendChild(h('li', { class: ['ct-steps__item', 'is-' + st], aria: { current: st === 'current' ? 'step' : null } },
          h('span', { class: 'ct-steps__num', aria: { hidden: 'true' } }, st === 'done' ? ui.icon('check', { size: 16 }) : String(n)),
          h('span', { class: 'ct-steps__name' }, h('span', { class: 'sr-only', text: 'Paso ' + n + ': ' }), name)));
      });
    }

    function go(step, initial) {
      state.step = step;
      paintSteps();
      ui.clear(stage);
      if (step === 1) stage.appendChild(stepFile());
      if (step === 2) stage.appendChild(stepReview());
      if (step === 3) stage.appendChild(stepRun());
      if (initial) return;
      var focusEl = stage.querySelector('h2');
      if (focusEl) { focusEl.setAttribute('tabindex', '-1'); focusEl.focus({ preventScroll: true }); }
      stepper.scrollIntoView({ block: 'nearest' });
    }

    /* Paso 1: archivo y autorización */
    function stepFile() {
      var errorEl = h('p', { class: 'field__error', hidden: true, role: 'alert' });
      var input = h('input', {
        type: 'file',
        class: 'ct-drop__input',
        id: ui.uid('ct-archivo'),
        accept: '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv',
        aria: { describedby: 'ct-drop-help' },
      });
      var chosen = h('div', { class: 'ct-file', hidden: true });
      var drop = h('label', { class: 'ct-drop', for: input.id },
        input,
        h('span', { class: 'ct-drop__icon' }, ui.icon('upload', { size: 28 })),
        h('span', { class: 'ct-drop__title', text: 'Elige el archivo de Excel o CSV' }),
        h('span', { class: 'ct-drop__help', id: 'ct-drop-help', text: 'Archivos .xlsx o .csv de máximo ' + MAX_IMPORT_MB + ' MB y ' + ui.formatNumber(MAX_IMPORT_ROWS) + ' filas. La primera fila debe tener los títulos de las columnas (Nombre, Celular, Ciudad…).' }),
        h('span', { class: 'ct-drop__cta btn btn--secondary', aria: { hidden: 'true' } }, ui.icon('search'), h('span', { class: 'btn__text', text: 'Buscar archivo' })));

      function setFile(file) {
        errorEl.hidden = true;
        if (!file) return;
        var ext = (/\.([a-z0-9]+)$/i.exec(file.name) || [])[1];
        ext = ext ? ext.toLowerCase() : '';
        var problem = null;
        if (ext === 'xls') problem = 'Ese es un Excel antiguo (.xls). Ábrelo en Excel y guárdalo como .xlsx o como CSV.';
        else if (ext !== 'xlsx' && ext !== 'csv') problem = 'Solo se aceptan archivos .xlsx o .csv.';
        else if (file.size > MAX_IMPORT_MB * 1024 * 1024) problem = 'El archivo pesa ' + fileSize(file.size) + '. El máximo es ' + MAX_IMPORT_MB + ' MB: divídelo en varios.';
        else if (!file.size) problem = 'El archivo está vacío.';
        if (problem) {
          ui.clear(errorEl);
          ui.append(errorEl, [ui.icon('alert'), h('span', { text: problem })]);
          errorEl.hidden = false;
          input.value = '';
          return;
        }
        state.file = file;
        state.mapping = null;
        state.touched = false;
        paintChosen();
      }
      function paintChosen() {
        ui.clear(chosen);
        chosen.hidden = !state.file;
        drop.hidden = Boolean(state.file);
        if (!state.file) return;
        var change = ui.button('Cambiar archivo', { variant: 'ghost', size: 'sm', icon: 'refresh' });
        change.addEventListener('click', function () {
          state.file = null;
          input.value = '';
          paintChosen();
          input.focus();
        });
        ui.append(chosen, [
          h('span', { class: 'ct-file__icon' }, ui.icon('scroll', { size: 22 })),
          h('span', { class: 'ct-file__text' },
            h('span', { class: 'ct-file__name', text: state.file.name }),
            h('span', { class: 'ct-file__size', text: fileSize(state.file.size) })),
          change,
        ]);
      }
      input.addEventListener('change', function () { setFile(input.files && input.files[0]); });
      ['dragenter', 'dragover'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('is-over'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('is-over'); });
      });
      drop.addEventListener('drop', function (e) {
        var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        setFile(file);
      });

      var sourceField = ui.field({
        label: '¿Dónde autorizaron?',
        name: 'optInSource',
        maxlength: 200,
        value: state.source,
        placeholder: 'Ej.: Formulario de solicitud de crédito',
        hint: 'Queda guardado en cada contacto como soporte de la autorización (Ley 1581).',
      });
      var group = h('div', { class: 'ct-modes', role: 'radiogroup', aria: { label: 'Autorización de WhatsApp' } });
      var radioName = ui.uid('ct-modo');
      MODES.forEach(function (m) {
        var radio = h('input', { type: 'radio', name: radioName, value: m.value, checked: state.mode === m.value, class: 'ct-mode__radio' });
        radio.addEventListener('change', function () {
          if (!radio.checked) return;
          state.mode = m.value;
          sourceField.hidden = m.value !== 'todos';
          if (m.value === 'todos') sourceField.input.focus();
        });
        var label = h('label', { class: 'ct-mode' }, radio,
          h('span', { class: 'ct-mode__text' },
            h('span', { class: 'ct-mode__title', text: m.title }),
            h('span', { class: 'ct-mode__desc', text: m.text })));
        group.appendChild(label);
        if (m.value === 'todos') group.appendChild(sourceField);
      });
      sourceField.hidden = state.mode !== 'todos';
      sourceField.classList.add('ct-modes__source');

      var next = ui.button('Revisar archivo', { variant: 'primary', icon: 'search' });
      next.addEventListener('click', function () {
        errorEl.hidden = true;
        sourceField.setError(null);
        if (!state.file) {
          ui.clear(errorEl);
          ui.append(errorEl, [ui.icon('alert'), h('span', { text: 'Elige primero el archivo.' })]);
          errorEl.hidden = false;
          input.focus();
          return;
        }
        state.source = sourceField.input.value.trim();
        if (state.mode === 'todos' && !state.source) {
          sourceField.setError('Escribe dónde autorizaron, por ejemplo «Formulario de solicitud de crédito».');
          sourceField.input.focus();
          return;
        }
        ui.withBusy(next, async function () {
          await dryRun();
          if (ctx.isActive()) go(2);
        });
      });

      paintChosen();
      return h('section', { class: 'card stack', aria: { label: 'Paso 1: archivo' } },
        h('h2', { class: 'card__title', text: 'Elige el archivo' }),
        drop, chosen, errorEl,
        h('fieldset', { class: 'ct-fieldset' },
          h('legend', { class: 'ct-fieldset__legend', text: '¿Los clientes autorizaron mensajes por WhatsApp?' }),
          h('p', { class: 'text-sm text-soft', text: 'Por ley, solo se envían campañas a quien autorizó. Esto no se puede adivinar desde el archivo: elige la opción que corresponde.' }),
          group),
        h('div', { class: 'form-actions' }, next));
    }

    function formData(dry) {
      var fd = new FormData();
      fd.append('optInMode', state.mode);
      if (state.mode === 'todos') fd.append('optInSource', state.source);
      fd.append('dryRun', dry ? 'true' : 'false');
      if (state.mapping && state.touched) fd.append('mapping', JSON.stringify(state.mapping));
      fd.append('file', state.file, state.file.name);
      return fd;
    }

    async function dryRun() {
      var res = await api.upload('/api/contacts/import', formData(true), { signal: ctx.signal });
      state.preview = res;
      state.mapping = Object.assign({}, res.mapping);
      return res;
    }

    /* Paso 2: revisión */
    function stepReview() {
      var p = state.preview;
      var wrap = h('div', { class: 'stack' });
      var statusEl = h('p', { class: 'ct-review__status', role: 'status', aria: { live: 'polite' } });
      function setStatus(text) { statusEl.textContent = text; statusEl.classList.toggle('is-empty', !text); }
      setStatus('');
      var mapError = h('div', { class: 'note note--danger', role: 'alert', hidden: true });
      var summaryHost = h('div');
      var sampleHost = h('div');
      var importBtn = ui.button('Cargar contactos', { variant: 'primary', icon: 'upload' });
      var back = ui.button('Volver', { variant: 'secondary', icon: 'arrowLeft' });
      back.addEventListener('click', function () { go(1); });

      function paintSummary() {
        var s = p.stats || {};
        var newOnes = Math.max(0, (s.valid || 0) - (s.existing || 0));
        var removed = (s.invalid || 0) + (s.duplicatesInFile || 0) + (s.suppressed || 0);
        var warnings = [];
        if (state.mapping.phone === null || state.mapping.phone === undefined) {
          warnings.push(h('div', { class: 'note note--danger' }, ui.icon('alert'),
            h('p', null, h('strong', { text: 'No encontramos la columna del celular. ' }), 'Elígela abajo en «Columnas del archivo».')));
        }
        if (state.mode === 'columna' && (state.mapping.optIn === null || state.mapping.optIn === undefined)) {
          warnings.push(h('div', { class: 'note note--warn' }, ui.icon('alert'),
            h('p', null, h('strong', { text: 'No encontramos la columna de autorización. ' }), 'Elígela abajo o vuelve al paso anterior y cambia la opción de autorización.')));
        }
        if (s.suppressed) {
          warnings.push(h('div', { class: 'note note--plain' }, ui.icon('shield'),
            h('p', { text: plural(s.suppressed, 'número pidió', 'números pidieron') + ' que borráramos sus datos (Ley 1581). No se cargan, aunque estén en el archivo.' })));
        }
        var ledger = h('dl', { class: 'ct-ledger' },
          ledgerRow('Filas con datos en el archivo', s.rows),
          s.invalid ? ledgerRow('Sin un celular válido', s.invalid, { minus: true, kind: 'sub', hint: 'Se omiten. Revisa que tengan 10 dígitos.' }) : null,
          s.duplicatesInFile ? ledgerRow('Celular repetido en el archivo', s.duplicatesInFile, { minus: true, kind: 'sub', hint: 'Se unen en un solo contacto.' }) : null,
          s.suppressed ? ledgerRow('Pidieron borrar sus datos', s.suppressed, { minus: true, kind: 'sub', hint: 'Ley 1581: nunca se vuelven a cargar.' }) : null,
          ledgerRow('Contactos para cargar', s.valid, { kind: 'total' }),
          ledgerRow('Nuevos', newOnes, { kind: 'sub', hint: 'Entran en etapa Base, sin asesor.' }),
          ledgerRow('Ya existen', s.existing, { kind: 'sub', hint: 'Solo se llenan sus datos vacíos y se suman etiquetas. Nunca se quita una baja.' }));
        var optBar = ui.progress({
          value: s.optIn || 0,
          max: s.valid || 0,
          label: 'Con autorización de WhatsApp',
          tone: 'ok',
          valueText: function (v, m) { return ui.formatNumber(v) + ' de ' + ui.formatNumber(m); },
        });
        ui.clear(summaryHost);
        ui.append(summaryHost, h('div', { class: 'stack' }, warnings, ledger, s.valid ? optBar : null,
          removed && !s.valid ? h('div', { class: 'note note--danger' }, ui.icon('alert'), h('p', { text: 'Ninguna fila tiene un celular válido. Revisa que elegiste bien la columna del celular.' })) : null));
        var canImport = s.valid > 0 && state.mapping.phone !== null && state.mapping.phone !== undefined &&
          !(state.mode === 'columna' && (state.mapping.optIn === null || state.mapping.optIn === undefined));
        importBtn.disabled = !canImport;
        importBtn.querySelector('.btn__text').textContent = s.valid ? 'Cargar ' + plural(s.valid, 'contacto', 'contactos') : 'Cargar contactos';
      }

      function paintSample() {
        var rows = p.sample || [];
        var tbl = ui.table({
          caption: 'Primeras filas del archivo, como quedarían',
          compact: true,
          columns: [
            { key: 'fullName', label: 'Nombre', primary: true, render: function (r) { return r.fullName || h('span', { class: 'text-soft', text: 'Sin nombre' }); } },
            {
              key: 'phone', label: 'Celular', className: 'nowrap', render: function (r) {
                return r.valid ? h('span', { class: 'num', text: r.phoneMasked }) : h('span', { class: 'text-danger text-strong', text: 'No válido' });
              },
            },
            { key: 'city', label: 'Ciudad', render: function (r) { return r.city || null; } },
            { key: 'document', label: 'Cédula', render: function (r) { return r.document || null; } },
            { key: 'tags', label: 'Etiquetas', render: function (r) { return (r.tags || []).join(', ') || null; } },
            { key: 'optIn', label: 'WhatsApp', render: function (r) { return r.optIn ? 'Sí' : 'No'; } },
          ],
          rows: rows,
          empty: ui.empty({ compact: true, icon: 'inbox', title: 'El archivo no tiene filas con datos' }),
        });
        ui.clear(sampleHost);
        sampleHost.appendChild(tbl);
      }

      var mapSelects = {};
      var refresh = ui.debounce(async function () {
        setStatus('Revisando de nuevo…');
        wrap.classList.add('is-loading');
        mapError.hidden = true;
        try {
          var res = await api.upload('/api/contacts/import', formData(true), { signal: ctx.signal });
          if (!ctx.isActive()) return;
          p = res;
          state.preview = res;
          state.mapping = Object.assign({}, res.mapping);
          syncSelects();
          paintSummary();
          paintSample();
          setStatus('Listo: revisamos el archivo con las columnas que elegiste.');
        } catch (err) {
          if (err.handled) return;
          ui.clear(mapError);
          ui.append(mapError, [ui.icon('alert'), h('p', { text: err.message })]);
          mapError.hidden = false;
          setStatus('');
        } finally {
          wrap.classList.remove('is-loading');
        }
      }, 250);
      timers.push({ cancel: refresh.cancel });

      function syncSelects() {
        MAP_FIELDS.forEach(function (fld) {
          var v = state.mapping[fld.key];
          mapSelects[fld.key].input.value = v === null || v === undefined ? '' : String(v);
        });
      }

      var mapGrid = h('div', { class: 'ct-map' });
      var colOptions = [{ value: '', label: 'No usar' }].concat((p.columns || []).map(function (c, i) { return { value: String(i), label: c }; }));
      MAP_FIELDS.forEach(function (fld) {
        var sel = ui.field({ label: fld.label, name: 'map-' + fld.key, type: 'select', options: colOptions, hint: fld.hint });
        addHelp(sel, fld.label, fld.help);
        sel.input.addEventListener('change', function () {
          var v = sel.input.value === '' ? null : Number(sel.input.value);
          // Una columna sirve para un solo dato: si ya estaba en otro, se libera.
          if (v !== null) {
            MAP_FIELDS.forEach(function (other) {
              if (other.key !== fld.key && state.mapping[other.key] === v) state.mapping[other.key] = null;
            });
          }
          state.mapping[fld.key] = v;
          state.touched = true;
          syncSelects();
          refresh();
        });
        mapSelects[fld.key] = sel;
        mapGrid.appendChild(sel);
      });
      syncSelects();

      importBtn.addEventListener('click', async function () {
        var s = p.stats || {};
        if (state.mode === 'todos') {
          var ok = await ui.confirm({
            title: '¿Todos autorizaron?',
            message: 'Vas a marcar ' + plural(s.valid, 'contacto', 'contactos') + ' como autorizados para recibir campañas por WhatsApp, con la fuente «' + state.source + '». Hazlo solo si tienes ese soporte de cada persona.',
            confirmText: 'Sí, tengo el soporte',
            icon: 'shieldCheck',
          });
          if (!ok) return;
        }
        ui.withBusy(importBtn, async function () {
          try {
            var res = await api.upload('/api/contacts/import', formData(false), { signal: ctx.signal });
            state.batchId = res.batchId;
            if (ctx.isActive()) go(3);
          } catch (err) {
            if (err.code === 'IMPORT_BUSY') {
              ui.toast(err.message, 'warn');
              loadRecent();
              return;
            }
            throw err;
          }
        });
      });

      paintSummary();
      paintSample();

      ui.append(wrap, [
        h('section', { class: 'card stack', aria: { label: 'Paso 2: revisión' } },
          h('div', { class: 'card__head card__head--stack' },
            h('h2', { class: 'card__title', text: 'Revisa antes de cargar' }),
            h('p', { class: 'card__sub' },
              h('span', { class: 'ct-review__file', text: p.fileName || (state.file && state.file.name) }),
              h('span', { class: 'ct-review__mode', text: 'Autorización: ' + ((MODES.find(function (m) { return m.value === state.mode; }) || {}).title || '').toLowerCase() + '.' }))),
          summaryHost,
          h('div', { class: 'form-actions' }, back, importBtn)),
        h('section', { class: 'card stack', aria: { label: 'Columnas del archivo' } },
          h('div', { class: 'card__head card__head--stack' },
            h('h3', { class: 'card__title', text: 'Columnas del archivo' }),
            h('p', { class: 'card__sub', text: 'Las reconocimos por el título. Si alguna quedó mal, cámbiala y volvemos a revisar.' })),
          mapError, mapGrid, statusEl),
        h('section', { class: 'card card--flush', aria: { label: 'Muestra' } },
          h('div', { class: 'card__head card__head--stack' },
            h('h3', { class: 'card__title', text: 'Así quedan las primeras filas' }),
            h('p', { class: 'card__sub', text: 'Nombres y ciudades con mayúscula inicial; celulares y cédulas ocultos en parte.' })),
          sampleHost),
      ]);
      return wrap;
    }

    /* Paso 3: carga con avance */
    function stepRun() {
      var title = h('h2', { class: 'card__title', text: 'Cargando contactos…' });
      var sub = h('p', { class: 'card__sub', text: 'Puedes seguir usando el panel: la carga sigue aunque salgas de esta pantalla.' });
      var bar = ui.progress({
        value: 0,
        max: 0,
        label: 'Leyendo el archivo…',
        size: 'lg',
        tone: 'ok',
        ariaLabel: 'Avance de la importación',
        valueText: function (v, m) { return m ? ui.formatNumber(v) + ' de ' + ui.formatNumber(m) : ''; },
      });
      var body = h('div', { class: 'stack' }, bar);
      var foot = h('div', { class: 'form-actions', hidden: true });
      var live = h('p', { class: 'sr-only', role: 'status', aria: { live: 'polite' } });
      var section = h('section', { class: 'card stack', aria: { label: 'Paso 3: carga' } },
        h('div', { class: 'card__head card__head--stack' }, title, sub, live), body, foot);

      function expected(b) {
        var n = (b.totalRows || 0) - (b.invalid || 0) - (b.duplicated || 0) - (b.suppressed || 0);
        return Math.max(n, b.processed || 0);
      }

      function finish(b) {
        if (b.status === 'terminada') { state.step = 4; paintSteps(); }
        ui.clear(body);
        ui.clear(foot);
        foot.hidden = false;
        if (b.status === 'terminada') {
          title.textContent = 'Importación terminada';
          sub.textContent = plural(b.inserted, 'contacto nuevo', 'contactos nuevos') + ' y ' + plural(b.updated, 'actualizado', 'actualizados') + '. Archivo: ' + b.fileName + '.';
          live.textContent = 'Importación terminada.';
          body.appendChild(batchLedger(b));
          foot.appendChild(ui.button('Importar otro archivo', { variant: 'secondary', icon: 'upload', onClick: restart }));
          foot.appendChild(ui.button('Ver contactos', { variant: 'primary', href: '#/contactos?stage=base' }));
          ui.toast('Importación terminada.', 'ok');
        } else {
          title.textContent = 'La importación falló';
          sub.textContent = 'Archivo: ' + b.fileName + '.';
          live.textContent = 'La importación falló.';
          body.appendChild(h('div', { class: 'note note--danger', role: 'alert' }, ui.icon('xCircle'),
            h('p', { text: b.error || 'Algo falló al cargar el archivo. Los contactos que alcanzaron a entrar no se duplican si lo vuelves a subir.' })));
          if (b.processed) body.appendChild(batchLedger(b));
          foot.appendChild(ui.button('Intentar de nuevo', { variant: 'primary', icon: 'refresh', onClick: restart }));
        }
        loadRecent();
      }

      async function poll() {
        if (!ctx.isActive()) return;
        if (document.visibilityState !== 'visible') { later(poll, POLL_MS); return; }
        var b;
        try {
          b = await api.get('/api/contacts/imports/' + encodeURIComponent(state.batchId), { signal: ctx.signal });
        } catch (err) {
          if (err.handled || !ctx.isActive()) return;
          later(poll, POLL_MS * 3);
          return;
        }
        if (!ctx.isActive()) return;
        if (b.status !== 'procesando') { finish(b); return; }
        var max = expected(b);
        if (b.totalRows) {
          bar.querySelector('.progress__label').textContent = 'Contactos procesados';
          bar.set(b.processed || 0, max);
        }
        later(poll, POLL_MS);
      }

      later(poll, 300);
      later(loadRecent, 600);
      return section;
    }

    function restart() {
      state = { step: 1, file: null, mode: state.mode, source: state.source, preview: null, mapping: null, touched: false, batchId: null };
      go(1);
    }

    /* Importaciones recientes */
    function batchRow(b) {
      var omitted = (b.invalid || 0) + (b.duplicated || 0) + (b.suppressed || 0);
      var summary = b.status === 'procesando'
        ? 'Cargando: ' + ui.formatNumber(b.processed || 0) + ' listos'
        : b.status === 'deshecha'
          ? 'Deshecha: ' + plural(b.removed || 0, 'contacto borrado', 'contactos borrados') + (b.kept ? ', ' + plural(b.kept, 'se quedó', 'se quedaron') + ' por tener historial' : '')
        : b.status === 'fallida'
          ? (b.error || 'Falló')
          : [plural(b.inserted, 'nuevo', 'nuevos'), plural(b.updated, 'actualizado', 'actualizados'), omitted ? plural(omitted, 'omitido', 'omitidos') : null].filter(Boolean).join(', ');
      var btn = h('button', { type: 'button', class: 'ct-batch' },
        h('span', { class: 'ct-batch__top' },
          h('span', { class: 'ct-batch__name', text: b.fileName }),
          ui.statusBadge('import', b.status, b.statusLabel)),
        h('span', { class: 'ct-batch__meta meta-list' },
          h('span', { text: ui.relativeTime(b.createdAt) }),
          b.createdBy ? h('span', { text: b.createdBy.fullName }) : null),
        b.optInModeLabel ? h('span', { class: 'ct-batch__meta', text: 'Autorización: ' + b.optInModeLabel.toLowerCase() }) : null,
        h('span', { class: ['ct-batch__sum', b.status === 'fallida' ? 'text-danger' : null], text: summary }));
      btn.addEventListener('click', function () {
        if (b.status === 'procesando') {
          state.batchId = b.id;
          go(3);
          return;
        }
        ui.modal({
          title: b.fileName,
          icon: b.status === 'fallida' ? 'xCircle' : 'checkCircle',
          tone: b.status === 'fallida' ? 'danger' : 'ok',
          content: h('div', { class: 'stack' },
            h('p', { class: 'meta-list text-sm text-soft' },
              h('span', { text: ui.formatDateTime(b.createdAt) }),
              b.createdBy ? h('span', { text: b.createdBy.fullName }) : null),
            h('dl', { class: 'kv' },
              h('dt', { text: 'Autorización' }), h('dd', { text: b.optInModeLabel || '—' }),
              b.optInSource ? h('dt', { text: 'Fuente' }) : null, b.optInSource ? h('dd', { text: b.optInSource }) : null),
            b.error ? h('div', { class: 'note note--danger' }, ui.icon('alert'), h('p', { text: b.error })) : null,
            b.status === 'deshecha' ? h('div', { class: 'note' }, ui.icon('info'), h('p', { text: 'Se deshizo' + (b.undoneBy ? ' por ' + b.undoneBy.fullName : '') + (b.undoneAt ? ' el ' + ui.formatDateTime(b.undoneAt) : '') + ': ' + plural(b.removed || 0, 'contacto borrado', 'contactos borrados') + (b.kept ? '; ' + plural(b.kept, 'se quedó', 'se quedaron') + ' porque ya tenían mensajes o campañas' : '') + '.' })) : null,
            batchLedger(b)),
          actions: [
            b.status === 'terminada' && ctx.can('contacts.delete') ? {
              label: 'Deshacer importación',
              variant: 'danger',
              icon: 'trash',
              onClick: function () { setTimeout(function () { undoBatch(b); }, 0); },
            } : null,
            { label: 'Cerrar', variant: 'secondary', value: null },
          ].filter(Boolean),
        });
      });
      return h('li', null, btn);
    }

    async function undoBatch(b) {
      var ok = await ui.confirm({
        title: '¿Deshacer esta importación?',
        message: 'Se borran los ' + plural(b.inserted || 0, 'contacto nuevo', 'contactos nuevos') + ' que trajo «' + b.fileName + '», menos los que ya tengan mensajes o campañas. Los que ya existían antes no se tocan. Los números no quedan bloqueados: puedes volver a subir el archivo.',
        confirmText: 'Sí, deshacer',
        danger: true,
        icon: 'trash',
      });
      if (!ok) return;
      try {
        var res = await api.post('/api/contacts/imports/' + b.id + '/undo', {});
        ui.toast('Importación deshecha: ' + plural(res.removed || 0, 'contacto borrado', 'contactos borrados') + (res.kept ? ', ' + plural(res.kept, 'se quedó', 'se quedaron') + ' por tener historial' : '') + '.', 'ok');
        loadRecent(false);
      } catch (err) {
        if (!err.handled) ui.toast(err.message || 'No se pudo deshacer.', 'danger');
      }
    }

    async function loadRecent(first) {
      if (first) {
        ui.clear(recentHost);
        recentHost.appendChild(ui.skeleton({ lines: 4 }));
      }
      try {
        var data = await api.get('/api/contacts/imports', { query: { limit: 8 }, signal: ctx.signal });
        if (!ctx.isActive()) return;
        var items = itemsOf(data);
        ui.clear(recentHost);
        if (!items.length) {
          recentHost.appendChild(ui.empty({ compact: true, icon: 'inbox', title: 'Aún no hay importaciones', message: 'Cuando subas un archivo, aquí ves su resultado.' }));
        } else {
          recentHost.appendChild(h('ul', { class: 'ct-batches', role: 'list' }, items.map(batchRow)));
        }
        if (first && items[0] && items[0].status === 'procesando' && state.step === 1 && !state.file) {
          state.batchId = items[0].id;
          go(3);
        }
      } catch (err) {
        if (err.handled || !ctx.isActive()) return;
        ui.clear(recentHost);
        recentHost.appendChild(ui.errorState(err, function () { loadRecent(true); }));
      }
    }

    go(1, true);
    loadRecent(true);
  }

  /* ======================================================================
   * Registro
   * ==================================================================== */
  function render(container, params, ctx) {
    if (params.id === 'importar') return renderImport(container, params, ctx);
    if (params.id) {
      if (!/^\d{1,18}$/.test(params.id)) {
        ctx.setTitle('No encontrado');
        ctx.setBack('#/contactos');
        container.appendChild(ui.empty({
          icon: 'search', title: 'No encontramos este contacto', message: 'Revisa el enlace.',
          action: { label: 'Ver contactos', href: '#/contactos', variant: 'secondary' },
        }));
        return null;
      }
      return renderDetail(container, params.id, ctx);
    }
    return renderList(container, params, ctx);
  }

  function destroy() {
    timers.forEach(function (t) {
      if (t && typeof t.cancel === 'function') t.cancel();
      else clearTimeout(t);
    });
    timers = [];
  }

  if (window.cofinal) {
    cofinal.register('contactos', {
      // El asesor ve «Mis clientes»; gerencia, «Contactos».
      get title() { return window.cofinal && cofinal.can('contacts.view_all') ? 'Contactos' : 'Mis clientes'; },
      icon: 'users',
      nav: true,
      render: render,
      destroy: destroy,
    });
  }
})();
