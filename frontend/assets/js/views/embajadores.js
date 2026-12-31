/*
 * Cofinal · views/embajadores.js
 * Clientes que el bot pasó a un embajador y cómo le fue (GET
 * /api/ambassadors/leads, reintentar aviso) y embajadores digitales por agencia
 * (GET/POST/PATCH/DELETE /api/ambassadors, POST /api/ambassadors/import).
 */
(function () {
  'use strict';

  var h = ui.h;
  var STATUS_TONE = { pendiente: 'info', avisada: 'ok', sin_embajador: 'warn', fallo_aviso: 'danger' };
  var FOLLOWUP_TONE = { pendiente: 'muted', preguntado: 'info', respondido: 'ok', sin_respuesta: 'danger' };
  var TEMPLATE_WHAT = { solicitud_asignada: 'el aviso del cliente nuevo', resultado_solicitud: 'la pregunta de cómo le fue' };

  function plural(n, one, many) {
    return ui.formatNumber(n) + ' ' + (Number(n) === 1 ? one : many);
  }

  function templateNote(list) {
    var waiting = (list || []).filter(function (t) { return !t.ready; });
    if (!waiting.length) return null;
    var parts = waiting.map(function (t) {
      var st = t.status === 'PENDING' ? 'en revisión' : t.status === 'REJECTED' ? 'rechazada' : t.status ? t.status : 'sin crear';
      return (TEMPLATE_WHAT[t.name.replace(/_2$/, '')] || t.name) + ' («' + t.name + '», ' + st + ')';
    });
    return h('div', { class: 'note note--warn', role: 'note' }, ui.icon('clock'),
      h('p', null, h('strong', { text: 'Meta aún no aprueba ' + (waiting.length === 1 ? 'una plantilla' : 'las plantillas') + ' de los embajadores: ' }),
        parts.join(' y ') + '. Mientras tanto el bot igual pasa los clientes y usa la plantilla anterior si ya estaba aprobada.'));
  }

  function outcomeView(l) {
    if (l.outcome) return ui.badge(l.outcomeLabel, l.outcomeTone || 'muted');
    return ui.badge(l.followupLabel, FOLLOWUP_TONE[l.followupStatus] || 'muted');
  }

  function showUpdates(l) {
    var items = (l.updates || []).slice().reverse().map(function (u) {
      return h('li', { class: 'emb-up' },
        h('p', { class: 'emb-up__head' },
          u.outcomeLabel ? ui.badge(u.outcomeLabel, u.outcomeTone || 'muted') : null,
          h('span', { class: 'text-soft text-sm', title: ui.formatDateTime(u.createdAt), text: ui.relativeTime(u.createdAt) })),
        u.comment ? h('p', { class: 'emb-up__text', text: u.comment }) : null);
    });
    ui.modal({
      title: 'Cómo le fue con ' + (l.fullName || 'el cliente'),
      icon: 'chat',
      content: h('div', { class: 'stack' },
        h('p', { class: 'text-soft', text: (l.ambassador ? l.ambassador.fullName + ' · ' : '') + l.agency }),
        items.length ? h('ol', { class: 'emb-ups', role: 'list' }, items) : h('p', { text: 'El embajador aún no ha respondido.' })),
      actions: [{ label: 'Cerrar', variant: 'primary', submit: true, value: true }],
    });
  }

  /* ---- Clientes pasados a embajadores ------------------------------------- */
  function leadsPanel(ctx, pane, ambassadorId) {
    var canManage = ctx.can('ambassadors.manage');
    var cursor = null;
    var rows = [];
    var noteHost = h('div');
    var filterHost = h('div');
    var summary = h('p', { class: 'text-soft text-sm' });
    var tableHost = h('div');
    var moreBtn = ui.button('Ver más', { variant: 'secondary', icon: 'chevronDown' });
    moreBtn.hidden = true;

    pane.appendChild(noteHost);
    pane.appendChild(filterHost);
    pane.appendChild(summary);
    pane.appendChild(h('section', { class: 'card card--flush', aria: { label: 'Clientes pasados a embajadores' } }, tableHost));
    pane.appendChild(h('div', { class: 'cluster cluster--center' }, moreBtn));

    function personCell(l) {
      return h('span', null,
        h('span', { class: 'text-strong', text: l.fullName || 'Sin nombre' }),
        h('span', { class: 'cell-sub', text: l.phone }),
        l.need ? h('span', { class: 'cell-sub', text: 'Le interesa: ' + l.need }) : null,
        l.page && (l.source === 'smartpost' || l.source === 'web') ? h('span', { class: 'cell-sub', text: 'Vino de ' + l.page }) : null);
    }
    function placeCell(l) {
      var asked = l.requestedCity || l.agency;
      return h('span', null,
        h('span', { text: asked }),
        l.nearest ? h('span', { class: 'cell-sub', text: 'Agencia más cercana: ' + l.agency }) : null);
    }
    function ambassadorCell(l) {
      var aviso = h('span', { class: 'emb-aviso' },
        ui.badge(l.statusLabel, STATUS_TONE[l.status] || 'muted'),
        l.status === 'avisada' && l.notifiedAt ? h('span', { class: 'text-soft text-xs', text: ui.relativeTime(l.notifiedAt) }) : null);
      if (!l.ambassador) return h('span', null, h('span', { class: 'text-soft', text: 'Sin embajador activo' }), aviso);
      return h('span', null,
        h('span', { text: l.ambassador.fullName }),
        h('span', { class: 'cell-sub', text: l.ambassador.phone }),
        aviso,
        (l.status === 'fallo_aviso' || l.status === 'pendiente') && l.notifyError ? h('span', { class: 'cell-sub', text: l.notifyError }) : null);
    }
    function resultCell(l) {
      var n = (l.updates || []).length;
      return h('span', null,
        outcomeView(l),
        l.lastComment ? h('span', { class: 'cell-sub emb-comment', text: '«' + l.lastComment + '»' }) : null,
        n > 1 ? h('span', { class: 'cell-sub', text: plural(n, 'respuesta', 'respuestas') }) : null);
    }
    function actionsCell(l) {
      var bits = [];
      if ((l.updates || []).length) {
        bits.push(ui.button('Respuestas', { variant: 'ghost', size: 'sm', icon: 'chat', onClick: function () { showUpdates(l); } }));
      }
      bits.push(ui.button('Cliente', { variant: 'ghost', size: 'sm', icon: 'user', href: '#/contactos/' + l.contactId }));
      if (canManage && (l.status === 'fallo_aviso' || l.status === 'pendiente') && l.ambassador) {
        var b = ui.button('Reintentar aviso', { variant: 'secondary', size: 'sm', icon: 'send' });
        b.addEventListener('click', function () {
          ui.withBusy(b, async function () {
            var updated = await api.post('/api/ambassadors/leads/' + encodeURIComponent(l.id) + '/notify', {});
            if (updated && updated.status === 'avisada') ui.toast('Aviso enviado a ' + updated.ambassador.fullName + '.', 'ok');
            else ui.toast((updated && updated.notifyError) || 'No se pudo avisar.', 'warn');
            load(true);
          });
        });
        bits.push(b);
      }
      return h('span', { class: 'emb-actions' }, bits);
    }

    var tbl = ui.table({
      caption: 'Clientes pasados a embajadores',
      hideEmptyOnPhone: true,
      columns: [
        { key: 'createdAt', label: 'Llegó', render: function (l) { return h('span', { title: ui.formatDateTime(l.createdAt), text: ui.relativeTime(l.createdAt) }); } },
        { key: 'fullName', label: 'Cliente', primary: true, render: personCell },
        { key: 'requestedCity', label: 'Municipio', render: placeCell },
        { key: 'ambassador', label: 'Embajador y aviso', render: ambassadorCell },
        { key: 'outcome', label: 'Cómo le fue', render: resultCell },
        { key: 'actions', label: 'Acciones', actions: true, className: 'is-actions--inline', render: actionsCell },
      ],
      empty: ui.empty({
        icon: 'inbox',
        title: ambassadorId ? 'Este embajador aún no tiene clientes' : 'Aún no hay clientes pasados',
        message: ambassadorId ? 'Cuando el bot le pase uno, aparece aquí.' : 'Cuando el bot tenga los datos de alguien, se lo pasa al embajador de su agencia y aparece aquí.',
      }),
    });

    async function load(reset) {
      if (reset) { cursor = null; rows = []; }
      if (!rows.length) {
        ui.clear(tableHost);
        tableHost.appendChild(h('div', { class: 'card' }, ui.skeleton({ kind: 'text', lines: 4 })));
      }
      try {
        var data = await api.get('/api/ambassadors/leads', { query: { cursor: cursor, ambassador: ambassadorId }, signal: ctx.signal });
        if (!ctx.isActive()) return;
        rows = rows.concat(data.items || []);
        cursor = data.nextCursor;
        ui.clear(filterHost);
        if (data.ambassador) {
          filterHost.appendChild(h('div', { class: 'emb-filter' },
            h('h2', { class: 'emb-filter__title', text: 'Clientes de ' + data.ambassador.fullName }),
            h('span', { class: 'text-soft', text: 'Agencia ' + data.ambassador.agency }),
            ui.button('Ver todos los clientes', { variant: 'secondary', size: 'sm', icon: 'users', href: '#/embajadores' })));
        }
        var c = data.last30 || {};
        var total = Object.keys(c).reduce(function (acc, k) { return acc + c[k]; }, 0);
        summary.textContent = total
          ? 'Últimos 30 días: ' + plural(total, 'cliente pasado', 'clientes pasados') + ', '
            + plural(c.respondido || 0, 'con respuesta', 'con respuesta') + ', '
            + plural((c.pendiente || 0) + (c.preguntado || 0), 'esperando', 'esperando')
            + ((c.sin_respuesta || 0) ? ', ' + plural(c.sin_respuesta, 'sin respuesta del embajador', 'sin respuesta del embajador') : '') + '.'
          : '';
        ui.clear(tableHost);
        tbl.setRows(rows);
        tableHost.appendChild(tbl);
        moreBtn.hidden = !cursor;
      } catch (err) {
        if (err.handled || !ctx.isActive()) return;
        ui.clear(tableHost);
        tableHost.appendChild(ui.errorState(err, function () { load(true); }));
      }
    }
    moreBtn.addEventListener('click', function () { ui.withBusy(moreBtn, function () { return load(false); }); });

    return {
      load: function () { return load(true); },
      setTemplates: function (t) { ui.clear(noteHost); ui.append(noteHost, templateNote(t)); },
    };
  }

  /* ---- Embajadores --------------------------------------------------------- */
  function ambassadorsPanel(ctx, pane, onTemplate) {
    var canManage = ctx.can('ambassadors.manage');
    var items = [];
    var summary = h('p', { class: 'text-soft text-sm' });
    var tableHost = h('div');
    pane.appendChild(summary);
    pane.appendChild(h('section', { class: 'card card--flush', aria: { label: 'Embajadores por agencia' } }, tableHost));

    function personCell(a) {
      return h('span', null,
        h('span', { class: 'text-strong', text: a.fullName }),
        h('span', { class: 'cell-sub', text: a.phone }));
    }
    function agencyCell(a) {
      return h('span', null,
        h('span', { text: a.agency }),
        h('span', { class: 'cell-sub', text: a.knownAgency ? a.department : 'No está en la lista de agencias de COFINAL' }));
    }
    function clientsCell(a) {
      var n = a.leadsTotal || 0;
      if (!n) return h('span', { class: 'text-soft', text: 'Ninguno aún' });
      return h('span', null,
        h('a', { class: 'emb-count', href: '#/embajadores?embajador=' + a.id, aria: { label: 'Ver ' + plural(n, 'cliente', 'clientes') + ' de ' + a.fullName }, text: plural(n, 'cliente', 'clientes') }),
        h('span', { class: 'cell-sub', text: ui.formatNumber(a.leads30 || 0) + ' en los últimos 30 días' }));
    }
    function statusCell(a) {
      var state = stateToggle(a);
      var note = a.isActive && a.zoneEnabled === false ? 'Zona deshabilitada'
        : a.confirmedAt ? 'Celular confirmado'
        : a.welcomeFailed ? 'No le llegó la confirmación'
        : a.welcomeAt ? 'Falta que confirme' : '';
      return note ? h('span', null, state, h('span', { class: 'cell-sub', text: note })) : state;
    }
    function stateToggle(a) {
      if (!canManage) return a.isActive ? ui.badge('Recibe', 'ok') : ui.badge('Pausado', 'muted');
      var t = ui.toggle({ label: !a.isActive ? 'Pausado' : a.zoneEnabled === false ? 'En espera' : 'Recibe', checked: a.isActive });
      t.input.addEventListener('change', async function () {
        var want = t.input.checked;
        t.input.disabled = true;
        try {
          await api.patch('/api/ambassadors/' + encodeURIComponent(a.id), { isActive: want });
          a.isActive = want;
          ui.toast(want ? a.fullName + ' vuelve a recibir clientes.' : a.fullName + ' queda en pausa.', 'ok');
          paint();
        } catch (err) {
          t.input.checked = !want;
          ui.showError(err);
        } finally {
          t.input.disabled = false;
        }
      });
      return t;
    }
    var columns = [
      { key: 'fullName', label: 'Embajador', primary: true, render: personCell },
      { key: 'agency', label: 'Agencia', render: agencyCell },
      { key: 'leadsTotal', label: 'Clientes', render: clientsCell },
      { key: 'isActive', label: 'Estado', render: statusCell },
    ];
    if (canManage) {
      columns.push({
        key: 'actions', label: 'Acciones', actions: true, render: function (a) {
          return ui.button('Opciones de ' + a.fullName, { iconOnly: true, icon: 'dots', variant: 'ghost', size: 'sm', onClick: function () { openActions(a); } });
        },
      });
    }
    var tbl = ui.table({
      caption: 'Embajadores por agencia',
      columns: columns,
      empty: ui.empty({
        icon: 'users',
        title: 'Aún no hay embajadores',
        message: 'Carga el Excel de embajadores (con celular, responsable y agencia) o agrégalos uno por uno.',
      }),
    });

    function paint() {
      var agencies = {};
      var active = 0;
      items.forEach(function (a) { agencies[a.agency] = true; if (a.isActive && a.zoneEnabled !== false) active += 1; });
      summary.textContent = items.length
        ? plural(items.length, 'embajador', 'embajadores') + ' en ' + plural(Object.keys(agencies).length, 'agencia', 'agencias')
          + '; ' + plural(active, 'recibe', 'reciben') + ' clientes. Dentro de cada agencia les llegan por turnos.'
        : '';
      ui.clear(tableHost);
      tbl.setRows(items);
      tableHost.appendChild(tbl);
    }

    async function load() {
      ui.clear(tableHost);
      tableHost.appendChild(h('div', { class: 'card' }, ui.skeleton({ kind: 'text', lines: 5 })));
      try {
        var data = await api.get('/api/ambassadors', { signal: ctx.signal });
        if (!ctx.isActive()) return;
        items = data.items || [];
        if (onTemplate) onTemplate(data.templates);
        paint();
      } catch (err) {
        if (err.handled || !ctx.isActive()) return;
        ui.clear(tableHost);
        tableHost.appendChild(ui.errorState(err, load));
      }
    }

    function ambassadorForm(a) {
      var name = ui.field({ label: 'Nombre', name: 'fullName', maxlength: 80, value: a ? a.fullName : '', autocomplete: 'off' });
      var phone = ui.field({ label: 'Celular corporativo', name: 'phone', type: 'tel', inputmode: 'tel', maxlength: 20, value: a ? a.phone : '', hint: 'Al que le llega el WhatsApp con cada cliente.' });
      var agency = ui.field({ label: 'Agencia', name: 'agency', maxlength: 60, value: a ? a.agency : '', hint: 'Municipio de la agencia, por ejemplo Sandoná o San José de Albán.' });
      return { name: name, phone: phone, agency: agency, el: h('div', { class: 'stack' }, name, phone, agency) };
    }

    function save(f, existing) {
      return async function () {
        [f.name, f.phone, f.agency].forEach(function (x) { x.setError(null); });
        var body = { fullName: f.name.input.value.trim(), phone: f.phone.input.value.trim(), agency: f.agency.input.value.trim() };
        if (body.fullName.length < 3) { f.name.setError('Escribe el nombre.'); return false; }
        if (!body.phone) { f.phone.setError('Escribe el celular.'); return false; }
        if (!body.agency) { f.agency.setError('Escribe la agencia.'); return false; }
        try {
          if (existing) await api.patch('/api/ambassadors/' + encodeURIComponent(existing.id), body);
          else await api.post('/api/ambassadors', body);
        } catch (err) {
          if (err.status === 400 || err.status === 409) {
            (err.code === 'BAD_PHONE' || err.code === 'DUPLICATE_PHONE' ? f.phone : f.name).setError(err.message);
            return false;
          }
          throw err;
        }
        ui.toast(existing ? 'Cambios guardados.' : 'Embajador agregado.', 'ok');
        load();
        return true;
      };
    }

    function openCreate() {
      var f = ambassadorForm(null);
      ui.modal({
        title: 'Agregar embajador',
        icon: 'userPlus',
        content: f.el,
        actions: [
          { label: 'Cancelar', variant: 'secondary', value: null },
          { label: 'Agregar', variant: 'primary', submit: true, onClick: save(f, null) },
        ],
      });
    }

    function openEdit(a) {
      var f = ambassadorForm(a);
      ui.modal({
        title: 'Editar a ' + a.fullName,
        icon: 'edit',
        content: f.el,
        actions: [
          { label: 'Cancelar', variant: 'secondary', value: null },
          { label: 'Guardar cambios', variant: 'primary', submit: true, onClick: save(f, a) },
        ],
      });
    }

    async function confirmPhones() {
      var waiting = items.filter(function (a) { return a.isActive && !a.confirmedAt; }).length;
      if (!waiting) { ui.toast('No hay celulares por confirmar.', 'ok'); return; }
      var ok = await ui.confirm({
        title: '¿Mandar el mensaje de confirmación?',
        message: 'Les llega un WhatsApp a ' + plural(waiting, 'embajador que falta', 'embajadores que faltan') + ' por confirmar su celular. No se repite a quien ya se le mandó hoy.',
        confirmText: 'Enviar',
        icon: 'send',
      });
      if (!ok) return;
      try {
        var r = await api.post('/api/ambassadors/welcome', {});
        ui.toast(plural(r.sent, 'mensaje enviado', 'mensajes enviados') + (r.failed ? '; ' + plural(r.failed, 'falló', 'fallaron') : '') + '.', r.failed ? 'warn' : 'ok');
        load();
      } catch (err) { ui.showError(err); }
    }

    function openActions(a) {
      ui.actionSheet({
        title: a.fullName,
        message: a.agency + ' · ' + a.phone,
        actions: [
          { label: 'Editar', icon: 'edit', onClick: function () { openEdit(a); } },
          {
            label: 'Quitar de la lista',
            hint: 'Si solo sale por un tiempo, mejor ponlo en pausa.',
            icon: 'trash',
            danger: true,
            onClick: async function () {
              var ok = await ui.confirm({
                title: '¿Quitar a ' + a.fullName + '?',
                message: 'Deja de recibir clientes de ' + a.agency + '. Los clientes que ya tenía se conservan, pero sin su nombre.',
                confirmText: 'Quitar',
                danger: true,
              });
              if (!ok) return;
              try {
                await api.del('/api/ambassadors/' + encodeURIComponent(a.id));
                ui.toast('Embajador quitado.', 'ok');
                load();
              } catch (err) { ui.showError(err); }
            },
          },
        ],
      });
    }

    function showImportResult(r) {
      var lines = [
        h('p', null, h('strong', { text: plural(r.created, 'embajador nuevo', 'embajadores nuevos') }),
          ' y ' + plural(r.updated, 'actualizado', 'actualizados') + ', en ' + plural(r.agencies, 'agencia', 'agencias') + '.'),
      ];
      if (r.keptDisabled) lines.push(h('div', { class: 'note note--plain' }, ui.icon('info'), h('p', { text: 'Sus zonas quedaron deshabilitadas: todavía no les llegan clientes.' })));
      if (r.invalidCount) {
        lines.push(h('div', { class: 'note note--warn' }, ui.icon('alert'),
          h('div', null,
            h('p', { text: plural(r.invalidCount, 'fila no se cargó', 'filas no se cargaron') + ':' }),
            h('ul', { class: 'text-sm' }, (r.invalid || []).map(function (x) { return h('li', { text: x.name + ': ' + x.reason }); })))));
      }
      if (r.unknownAgencies && r.unknownAgencies.length) {
        lines.push(h('div', { class: 'note note--plain' }, ui.icon('info'),
          h('p', { text: 'Estas agencias no están en la lista de municipios de COFINAL; revisa que estén bien escritas: ' + r.unknownAgencies.join(', ') + '.' })));
      }
      ui.modal({
        title: 'Embajadores cargados',
        icon: 'checkCircle',
        tone: 'ok',
        content: h('div', { class: 'stack' }, lines),
        actions: [{ label: 'Listo', variant: 'primary', submit: true, value: true }],
      });
    }

    function openImport() {
      var input = h('input', { type: 'file', accept: '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv', class: 'emb-file' });
      var err = h('p', { class: 'field__error', hidden: true, role: 'alert' });
      var hold = ui.toggle({ label: 'Cargar sin habilitar todavía', checked: true });
      ui.modal({
        title: 'Cargar embajadores desde Excel',
        icon: 'upload',
        content: h('div', { class: 'stack' },
          h('p', { class: 'text-soft', text: 'Sirve el mismo Excel de los celulares corporativos: buscamos en todas sus hojas las columnas de celular, responsable (o nombre) y agencia. Si un celular ya está, se actualiza su nombre y su agencia.' }),
          h('label', { class: 'field' }, h('span', { class: 'field__label', text: 'Archivo .xlsx o .csv' }), input),
          h('div', null, hold, h('p', { class: 'field__hint', text: 'Quedan en la lista, pero no les llega ningún cliente hasta que se habilite su zona en Configuración.' })),
          err),
        actions: [
          { label: 'Cancelar', variant: 'secondary', value: null },
          {
            label: 'Cargar',
            variant: 'primary',
            submit: true,
            onClick: async function () {
              err.hidden = true;
              var file = input.files && input.files[0];
              if (!file) { err.textContent = 'Elige el archivo.'; err.hidden = false; return false; }
              var fd = new FormData();
              fd.append('keepDisabled', String(hold.input.checked));
              fd.append('file', file, file.name);
              var res;
              try {
                res = await api.upload('/api/ambassadors/import', fd);
              } catch (e) {
                if (e.status === 400 || e.status === 413) { err.textContent = e.message; err.hidden = false; return false; }
                throw e;
              }
              setTimeout(function () { showImportResult(res); }, 0);
              load();
              return true;
            },
          },
        ],
      });
    }

    return { load: load, openCreate: openCreate, openImport: openImport, confirmPhones: confirmPhones };
  }

  function render(container, params, ctx) {
    var active = params.query.tab === 'embajadores' ? 'embajadores' : 'clientes';
    var panelId = 'embajadores-panel';
    var panel = h('div', { id: panelId, role: 'tabpanel', class: 'stack', tabindex: '-1' });
    var leadsPane = h('div', { class: 'stack' });
    var ambPane = h('div', { class: 'stack' });
    panel.appendChild(leadsPane);
    panel.appendChild(ambPane);
    var loaded = {};

    var leadsCtl = leadsPanel(ctx, leadsPane, /^\d{1,15}$/.test(params.query.embajador || '') ? params.query.embajador : undefined);
    var ambCtl = ambassadorsPanel(ctx, ambPane, leadsCtl.setTemplates);

    var canManage = ctx.can('ambassadors.manage');
    var importBtn = canManage ? ui.button('Cargar Excel', { variant: 'secondary', icon: 'upload' }) : null;
    var confirmBtn = canManage ? ui.button('Confirmar celulares', { variant: 'secondary', icon: 'send' }) : null;
    if (confirmBtn) confirmBtn.addEventListener('click', function () { ui.withBusy(confirmBtn, ambCtl.confirmPhones); });
    var addBtn = canManage ? ui.button('Agregar embajador', { variant: 'primary', icon: 'userPlus' }) : null;
    var refreshBtn = ui.button('Actualizar', { variant: 'secondary', icon: 'refresh', iconOnly: true });
    if (importBtn) importBtn.addEventListener('click', ambCtl.openImport);
    if (addBtn) addBtn.addEventListener('click', ambCtl.openCreate);

    var tabsEl = ui.tabs({
      label: 'Clientes y embajadores',
      panelId: panelId,
      active: active,
      items: [{ id: 'clientes', label: 'Clientes' }, { id: 'embajadores', label: 'Embajadores' }],
      onChange: function (id) { show(id); window.history.replaceState(null, '', '#/embajadores' + (id === 'embajadores' ? '?tab=embajadores' : '')); },
    });

    function show(id) {
      active = id;
      leadsPane.hidden = id !== 'clientes';
      ambPane.hidden = id !== 'embajadores';
      panel.setAttribute('aria-labelledby', 'tab-' + id);
      ctx.setActions(id === 'embajadores' ? [refreshBtn, confirmBtn, importBtn, addBtn] : [refreshBtn]);
      if (!loaded[id]) {
        loaded[id] = true;
        if (id === 'clientes') leadsCtl.load();
        else ambCtl.load();
      }
    }
    refreshBtn.addEventListener('click', function () {
      if (active === 'clientes') { leadsCtl.load(); ambCtl.load(); } else ambCtl.load();
    });

    container.appendChild(h('p', { class: 'view__intro', text: 'Cuando el bot tiene los datos de un cliente, se lo pasa por turnos al embajador digital de la agencia de su municipio (o de la más cercana) por WhatsApp. A la media hora, con la agencia abierta, le pregunta cómo le fue, y lo que responda queda aquí y en la ficha del cliente.' }));
    container.appendChild(tabsEl);
    container.appendChild(panel);
    // El estado de la plantilla viene con la lista de embajadores.
    loaded.embajadores = true;
    ambCtl.load();
    show(active);
  }

  if (window.cofinal) {
    cofinal.register('embajadores', { title: 'Embajadores', icon: 'mapPin', permission: 'ambassadors.view', nav: true, render: render });
  }
})();
