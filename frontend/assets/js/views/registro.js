/*
 * Cofinal · views/registro.js
 * Registro de actividad (GET /api/admin/audit con filtros y cursor) y
 * alertas del sistema (GET /api/admin/alerts, POST /:id/resolve).
 */
(function () {
  'use strict';

  var h = ui.h;
  var pick = ui.pick;

  var ACTIONS = {
    'auth.login': 'Inició sesión',
    'auth.login_failed': 'Intento fallido de inicio de sesión',
    'auth.logout': 'Cerró sesión',
    'auth.2fa_enabled': 'Activó la verificación en dos pasos',
    'auth.2fa_failed': 'Escribió mal el código de dos pasos',
    'auth.stepup_failed': 'Escribió mal el código de confirmación',
    'auth.password_changed': 'Cambió su contraseña',
    'auth.device_blocked': 'Intentó entrar desde un equipo bloqueado',
    'device.pending': 'Pidió aprobación para un equipo nuevo',
    'device.bootstrap_approved': 'Primer equipo de gerencia aprobado automáticamente',
    'device.approve': 'Aprobó un equipo',
    'device.approved': 'Aprobó un equipo',
    'device.revoke': 'Bloqueó un equipo',
    'device.revoked': 'Bloqueó un equipo',
    'user.seed_admin_created': 'Se creó el primer super administrador',
    'user.create': 'Creó un usuario',
    'user.created': 'Creó un usuario',
    'user.update': 'Editó un usuario',
    'user.updated': 'Editó un usuario',
    'user.reset_password': 'Restableció la contraseña de un usuario',
    'user.password_reset': 'Restableció la contraseña de un usuario',
    'user.reset_2fa': 'Reinició los dos pasos de un usuario',
    'user.2fa_reset': 'Reinició los dos pasos de un usuario',
    'user.force_logout': 'Cerró las sesiones de un usuario',
    'user.delete': 'Eliminó un usuario',
    'user.deleted': 'Eliminó un usuario',
    'settings.update': 'Cambió la configuración',
    'settings.updated': 'Cambió la configuración',
    'contact.view': 'Abrió el detalle de un contacto',
    'contact.create': 'Creó un contacto',
    'contact.update': 'Editó un contacto',
    'contact.delete': 'Eliminó (anonimizó) un contacto',
    'contact.export': 'Exportó contactos',
    'contact.import': 'Importó contactos',
    'contact.assign': 'Reasignó un contacto',
    'campaign.create': 'Creó una campaña',
    'campaign.update': 'Editó una campaña',
    'campaign.delete': 'Eliminó una campaña',
    'campaign.launch': 'Lanzó una campaña',
    'campaign.pause': 'Pausó una campaña',
    'campaign.resume': 'Reanudó una campaña',
    'campaign.cancel': 'Canceló una campaña',
    'template.sync': 'Sincronizó las plantillas',
    'chat.send': 'Respondió un chat',
    'chat.reply': 'Respondió un chat',
    'alert.resolve': 'Resolvió una alerta',
    'alert.resolved': 'Resolvió una alerta',
    'user.super_admin_granted': 'Dio rol de super administrador',
    'contact.anonymize': 'Eliminó (anonimizó) un contacto',
    'campaign.auto_pause': 'La campaña se pausó sola',
    'chat.read': 'Leyó un chat',
    'chat.service_message': 'Envió un mensaje de servicio',
    'ambassador.zones': 'Cambió las zonas habilitadas',
    'ambassador.welcome': 'Pidió confirmar celulares de embajadores',
    'user.developer': 'Cambió la cuenta de desarrollo',
    'simulator.inbound': 'Simuló un mensaje entrante',
    'simulator.status': 'Simuló un estado de mensaje',
    'simulator.campaign_tick': 'Forzó un turno de envío de campañas',
  };
  var ENTITIES = {
    user: 'usuario', device: 'equipo', contact: 'contacto', campaign: 'campaña', template: 'plantilla',
    settings: 'configuración', alert: 'alerta', message: 'mensaje', import: 'importación', chat: 'chat',
  };
  var VERBS = { create: 'Creó', created: 'Creó', update: 'Editó', updated: 'Editó', delete: 'Eliminó', deleted: 'Eliminó', view: 'Vio', export: 'Exportó', import: 'Importó' };
  var META_KEYS = {
    reason: 'motivo', count: 'cantidad', fields: 'campos', keys: 'ajustes', role: 'rol', status: 'estado',
    total: 'total', rows: 'filas', filters: 'filtros', name: 'nombre', from: 'de', to: 'a', userId: 'usuario',
  };
  var FIELD_NAMES = {
    fullName: 'nombre', email: 'correo', role: 'rol', isActive: 'activo', receivesLeads: 'recibe leads',
    rrOrder: 'turno', city: 'ciudad', tags: 'etiquetas', stage: 'etapa', creditType: 'tipo de crédito',
    assignedTo: 'asesor', centralesStatus: 'centrales',
    whatsapp_daily_limit: 'límite diario', whatsapp_daily_margin: 'margen', campaign_cooldown_days: 'descanso entre campañas',
    business_hours: 'horario', bot_cities: 'ciudades del bot', bot_credit_types: 'opciones de interés del bot',
    bot_texts: 'textos del bot', privacy_policy_url: 'política de datos',
  };
  var META_VALUES = { usuario_desconocido: 'correo que no existe', clave: 'contraseña incorrecta', inactivo: 'usuario inactivo' };
  var ACTION_GROUPS = [
    { value: '', label: 'Todas' },
    { value: 'auth', label: 'Inicios de sesión y seguridad' },
    { value: 'device', label: 'Equipos' },
    { value: 'user', label: 'Usuarios' },
    { value: 'settings', label: 'Configuración' },
    { value: 'contact', label: 'Contactos' },
    { value: 'campaign', label: 'Campañas' },
    { value: 'chat', label: 'Chats' },
    { value: 'template', label: 'Plantillas' },
    { value: 'alert', label: 'Alertas' },
    { value: 'simulator', label: 'Simulador' },
  ];

  function actionLabel(code) {
    if (ACTIONS[code]) return ACTIONS[code];
    var parts = String(code || '').split('.');
    var entity = ENTITIES[parts[0]];
    var verb = VERBS[parts[1]];
    if (entity && verb) return verb + ' ' + (entity === 'configuración' ? 'la configuración' : 'un ' + entity);
    return String(code || 'Acción');
  }

  function metaText(meta) {
    if (!meta || typeof meta !== 'object') return '';
    return Object.keys(meta).slice(0, 4).map(function (k) {
      var v = meta[k];
      if (Array.isArray(v)) v = v.map(function (x) { return FIELD_NAMES[x] || x; }).join(', ');
      else if (v && typeof v === 'object') v = JSON.stringify(v).slice(0, 60);
      v = META_VALUES[v] || v;
      return (META_KEYS[k] || k.replace(/_/g, ' ')) + ': ' + v;
    }).join('; ');
  }

  function personOf(r) {
    return pick(r, 'userName', 'user_name') || (pick(r, 'userId', 'user_id') ? 'Usuario #' + pick(r, 'userId', 'user_id') : 'Sistema');
  }

  function itemsOf(data) {
    if (Array.isArray(data)) return data;
    return (data && data.items) || [];
  }

  /* ---- Actividad ------------------------------------------------------------ */
  function activityPanel(ctx, host) {
    var userSel = ui.field({ label: 'Persona', name: 'userId', type: 'select', options: [{ value: '', label: 'Todas' }], fieldClass: 'field--wide' });
    var actionSel = ui.field({ label: 'Tipo de acción', name: 'action', type: 'select', options: ACTION_GROUPS });
    var from = ui.field({ label: 'Desde', name: 'from', type: 'date', fieldClass: 'field--half', attrs: { max: ui.localDate() } });
    var to = ui.field({ label: 'Hasta', name: 'to', type: 'date', fieldClass: 'field--half', attrs: { max: ui.localDate() } });
    var apply = ui.button('Filtrar', { variant: 'primary', icon: 'filter', type: 'submit' });
    var reset = ui.button('Limpiar', { variant: 'ghost' });
    var form = h('form', { class: 'toolbar', novalidate: true, role: 'search', aria: { label: 'Filtrar el registro' } },
      userSel, actionSel, from, to, h('div', { class: 'toolbar__actions' }, reset, apply));

    var tbl = ui.table({
      caption: 'Registro de actividad',
      columns: [
        {
          key: 'action', label: 'Acción', primary: true, render: function (r) {
            var code = pick(r, 'action');
            return h('span', null,
              h('span', { class: 'audit-action', text: actionLabel(code) }),
              h('span', { class: 'audit-meta hide-phone', text: code }),
              // En el celular, persona y fecha van aquí para no alargar cada tarjeta.
              h('span', { class: 'audit-meta meta-list only-phone' },
                h('span', { text: personOf(r) }),
                h('span', { text: ui.formatDateTime(pick(r, 'createdAt', 'created_at')) })));
          },
        },
        { key: 'user', label: 'Persona', hideOnPhone: true, render: personOf },
        { key: 'createdAt', label: 'Fecha', hideOnPhone: true, className: 'nowrap', render: function (r) { return ui.formatDateTime(pick(r, 'createdAt', 'created_at')); } },
        {
          key: 'detail', label: 'Detalle', render: function (r) {
            var entity = pick(r, 'entity');
            var id = pick(r, 'entityId', 'entity_id');
            var main = entity ? (ENTITIES[entity] || entity) + (id ? ' #' + id : '') : '';
            var meta = metaText(pick(r, 'meta'));
            if (!main && !meta) return null;
            return h('span', null, main ? h('span', { text: main }) : null, meta ? h('span', { class: 'audit-meta', text: meta }) : null);
          },
        },
        { key: 'ip', label: 'IP', hideOnPhone: true, render: function (r) { return pick(r, 'ip') || null; } },
      ],
      empty: ui.empty({ icon: 'scroll', compact: true, title: 'No hay actividad con estos filtros', message: 'Prueba con otras fechas o con «Todas».' }),
    });
    var listCard = h('section', { class: 'card card--flush', aria: { label: 'Actividad' } });
    var pgr = ui.pager({
      fetchPage: function (cursor) {
        return api.get('/api/admin/audit', {
          signal: ctx.signal,
          query: {
            userId: userSel.input.value,
            action: actionSel.input.value,
            from: from.input.value,
            to: to.input.value,
            cursor: cursor,
            limit: 50,
          },
        });
      },
      onPage: function (items, info) {
        if (info.first) {
          ui.clear(listCard);
          listCard.appendChild(tbl);
          tbl.setRows(items);
        } else {
          tbl.appendRows(items);
        }
      },
      onError: function (err, info) {
        if (info.first) {
          ui.clear(listCard);
          listCard.appendChild(ui.errorState(err, function () { load(); }));
        } else ui.showError(err);
      },
    });

    function load() {
      from.setError(null);
      if (from.input.value && to.input.value && from.input.value > to.input.value) {
        from.setError('La fecha «Desde» debe ser antes de «Hasta».');
        return;
      }
      ui.clear(listCard);
      listCard.appendChild(h('div', { class: 'card' }, ui.skeleton({ lines: 6 })));
      pgr.reload();
    }

    form.addEventListener('submit', function (e) { e.preventDefault(); load(); });
    reset.addEventListener('click', function () { form.reset(); load(); });

    // En el celular los filtros quedan plegados para que la actividad se vea primero.
    var filtersCard = h('section', { class: 'card audit-filters', aria: { label: 'Filtros' } });
    var toggle = ui.button('Filtros', { icon: 'filter', variant: 'secondary', className: 'only-phone audit-filters__toggle' });
    toggle.setAttribute('aria-expanded', 'false');
    toggle.addEventListener('click', function () {
      var open = !filtersCard.classList.contains('is-open');
      filtersCard.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      if (open) userSel.input.focus();
    });
    filtersCard.appendChild(toggle);
    filtersCard.appendChild(form);
    host.appendChild(filtersCard);
    host.appendChild(listCard);
    host.appendChild(pgr.el);

    // Personas para el filtro (si se puede ver la lista de usuarios).
    if (ctx.can('users.view')) {
      api.get('/api/admin/users', { signal: ctx.signal }).then(function (data) {
        itemsOf(data).sort(function (a, b) { return String(a.fullName).localeCompare(String(b.fullName), 'es'); }).forEach(function (u) {
          userSel.input.appendChild(h('option', { value: u.id, text: u.fullName }));
        });
      }).catch(function () { return null; });
    }
    return { load: load };
  }

  /* ---- Alertas -------------------------------------------------------------- */
  function alertsPanel(ctx, host, onCount) {
    var showAll = false;
    var filter = ui.segmented({
      label: 'Qué alertas ver',
      name: 'alertas-ver',
      value: 'abiertas',
      options: [{ value: 'abiertas', label: 'Abiertas' }, { value: 'todas', label: 'Todas' }],
      onChange: function (v) { showAll = v === 'todas'; load(); },
    });
    var list = h('div', { class: 'stack' });
    host.appendChild(h('div', { class: 'split' }, h('p', { class: 'text-sm text-soft', text: 'Problemas que el sistema detectó solo. Resuélvelas cuando las revises.' }), filter));
    host.appendChild(list);

    function card(a) {
      var level = pick(a, 'level') || 'info';
      var resolvedAt = pick(a, 'resolvedAt', 'resolved_at');
      var count = Number(pick(a, 'count')) || 1;
      var first = pick(a, 'firstAt', 'first_at');
      var last = pick(a, 'lastAt', 'last_at');
      var resolve = !resolvedAt && ctx.can('alerts.view') ? ui.button('Marcar como resuelta', { variant: 'secondary', icon: 'check', size: 'sm' }) : null;
      var el = h('article', { class: ['card', 'alert-card', 'alert-card--' + level, resolvedAt ? 'is-resolved' : null] },
        h('div', { class: 'alert-card__head' },
          h('p', { class: 'alert-card__title', text: pick(a, 'title') || 'Alerta' }),
          h('span', { class: 'cluster' },
            ui.statusBadge('alert', level),
            resolvedAt ? ui.badge('Resuelta', 'muted') : null)),
        pick(a, 'message') ? h('p', { class: 'alert-card__msg', text: pick(a, 'message') }) : null,
        h('p', { class: 'meta-list text-xs text-soft' },
          count > 1 ? h('span', { text: 'Pasó ' + ui.formatNumber(count) + ' veces' }) : null,
          h('span', { text: (count > 1 ? 'Primera: ' : '') + ui.formatDateTime(first || last) }),
          count > 1 ? h('span', { text: 'Última: ' + ui.relativeTime(last) }) : null,
          resolvedAt ? h('span', { text: 'Resuelta: ' + ui.formatDateTime(resolvedAt) }) : null),
        resolve ? h('div', null, resolve) : null);
      if (resolve) {
        resolve.addEventListener('click', function () {
          ui.withBusy(resolve, async function () {
            await api.post('/api/admin/alerts/' + encodeURIComponent(pick(a, 'id')) + '/resolve', {});
            ui.toast('Alerta resuelta.', 'ok');
            load();
          });
        });
      }
      return el;
    }

    async function load() {
      ui.clear(list);
      list.appendChild(ui.skeleton({ kind: 'cards', count: 2 }));
      try {
        var data = await api.get('/api/admin/alerts', { query: { open: showAll ? 'false' : 'true' }, signal: ctx.signal });
        if (!ctx.isActive()) return;
        var items = itemsOf(data);
        ui.clear(list);
        var openCount = items.filter(function (a) { return !pick(a, 'resolvedAt', 'resolved_at'); }).length;
        if (!showAll || openCount) onCount(openCount);
        if (!items.length) {
          list.appendChild(ui.empty({ icon: 'checkCircle', title: showAll ? 'No hay alertas' : 'Todo en orden', message: showAll ? 'El sistema no ha registrado alertas.' : 'No hay alertas abiertas en este momento.' }));
          return;
        }
        items.forEach(function (a) { list.appendChild(card(a)); });
      } catch (err) {
        if (err.handled || !ctx.isActive()) return;
        ui.clear(list);
        list.appendChild(ui.errorState(err, load));
      }
    }
    return { load: load };
  }

  /* ---- Vista ------------------------------------------------------------------ */
  function render(container, params, ctx) {
    var canAlerts = ctx.can('alerts.view');
    var active = params.query.tab === 'alertas' && canAlerts ? 'alertas' : 'actividad';
    var panelId = 'registro-panel';
    var activityPane = h('div', { class: 'stack' });
    var alertsPane = h('div', { class: 'stack' });
    var panel = h('div', { id: panelId, role: 'tabpanel', class: 'stack', tabindex: '-1' }, activityPane, alertsPane);
    var loaded = {};
    var tabsEl;

    var activity = activityPanel(ctx, activityPane);
    var alerts = canAlerts ? alertsPanel(ctx, alertsPane, function (n) {
      if (tabsEl) tabsEl.setCount('alertas', n);
      cofinal.setBadge('registro', n);
    }) : null;

    function show(id) {
      active = id;
      activityPane.hidden = id !== 'actividad';
      alertsPane.hidden = id !== 'alertas';
      if (tabsEl) panel.setAttribute('aria-labelledby', 'tab-' + id);
      if (!loaded[id]) {
        loaded[id] = true;
        if (id === 'actividad') activity.load();
        else alerts.load();
      }
    }

    if (canAlerts) {
      tabsEl = ui.tabs({
        label: 'Registro y alertas',
        panelId: panelId,
        active: active,
        items: [{ id: 'actividad', label: 'Actividad' }, { id: 'alertas', label: 'Alertas' }],
        onChange: function (id) { show(id); window.history.replaceState(null, '', '#/registro' + (id === 'alertas' ? '?tab=alertas' : '')); },
      });
    }
    var refresh = ui.button('Actualizar', { variant: 'secondary', icon: 'refresh', iconOnly: true, onClick: function () {
      if (active === 'actividad') activity.load();
      else alerts.load();
    } });
    ctx.setActions(refresh);

    container.appendChild(h('p', { class: 'view__intro', text: 'Todo lo que se hace en la plataforma queda anotado aquí. Nadie puede editarlo ni borrarlo.' }));
    if (tabsEl) container.appendChild(tabsEl);
    container.appendChild(panel);
    show(active);
    // El contador de alertas se muestra aunque se abra la pestaña de actividad.
    if (canAlerts && active !== 'alertas') {
      api.get('/api/admin/alerts', { query: { open: 'true' }, signal: ctx.signal }).then(function (data) {
        var n = itemsOf(data).length;
        if (tabsEl) tabsEl.setCount('alertas', n);
        cofinal.setBadge('registro', n);
      }).catch(function () { return null; });
    }
  }

  if (window.cofinal) {
    cofinal.register('registro', { title: 'Registro', icon: 'scroll', permission: 'audit.view', nav: true, render: render });
  }
})();
