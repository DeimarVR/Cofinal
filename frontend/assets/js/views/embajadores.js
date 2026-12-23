/*
 * Cofinal · views/embajadores.js
 * Solicitudes de la página (GET /api/ambassadors/leads, reintentar aviso) y
 * embajadores digitales por agencia (GET/POST/PATCH/DELETE /api/ambassadors,
 * POST /api/ambassadors/import con el Excel).
 */
(function () {
  'use strict';

  var h = ui.h;
  var FORM_PATH = '/solicitud';
  var STATUS_TONE = { pendiente: 'info', avisada: 'ok', sin_embajador: 'warn', fallo_aviso: 'danger' };

  function plural(n, one, many) {
    return ui.formatNumber(n) + ' ' + (Number(n) === 1 ? one : many);
  }

  function templateNote(t) {
    if (!t || t.ready) return null;
    var status = t.status === 'PENDING' ? 'está en revisión de Meta'
      : t.status === 'REJECTED' ? 'fue rechazada por Meta'
        : t.status ? 'no está aprobada (' + t.status + ')' : 'aún no se ha creado en Meta';
    return h('div', { class: 'note note--warn', role: 'note' }, ui.icon('clock'),
      h('p', null, h('strong', { text: 'El aviso a los embajadores todavía no sale. ' }),
        'La plantilla «' + (t.name || 'nueva_solicitud_web') + '» ' + status + '. ' +
        'Las solicitudes quedan guardadas y el aviso se manda solo apenas Meta la apruebe.'));
  }

  /* ---- Solicitudes --------------------------------------------------------- */
  function leadsPanel(ctx, pane) {
    var canManage = ctx.can('ambassadors.manage');
    var cursor = null;
    var rows = [];
    var noteHost = h('div');
    var summary = h('p', { class: 'text-soft text-sm' });
    var tableHost = h('div');
    var moreBtn = ui.button('Ver más', { variant: 'secondary', icon: 'chevronDown' });
    moreBtn.hidden = true;
    var formUrl = window.location.origin + FORM_PATH;
    var openForm = ui.button('Abrir formulario', { variant: 'secondary', icon: 'external', href: FORM_PATH });
    openForm.setAttribute('target', '_blank');
    openForm.setAttribute('rel', 'noopener');

    pane.appendChild(noteHost);
    pane.appendChild(h('section', { class: 'card emb-form' },
      h('div', { class: 'emb-form__text' },
        h('p', { class: 'text-strong', text: 'Formulario de la página' }),
        h('p', { class: 'text-soft text-sm', text: 'La persona deja nombre, celular, municipio y qué necesita. Le llega por turno al embajador de esa agencia por WhatsApp. Cuando se conecte cofinal.com.co, este mismo formulario va en la página.' })),
      h('div', { class: 'cluster' },
        ui.copyButton(formUrl, { label: 'Copiar enlace' }),
        openForm)));
    pane.appendChild(summary);
    pane.appendChild(h('section', { class: 'card card--flush', aria: { label: 'Solicitudes de la página' } }, tableHost));
    pane.appendChild(h('div', { class: 'cluster cluster--center' }, moreBtn));

    function personCell(l) {
      return h('span', null,
        h('span', { class: 'text-strong', text: l.fullName || 'Sin nombre' }),
        h('span', { class: 'cell-sub', text: l.phone }));
    }
    function needCell(l) {
      return h('span', null,
        h('span', { text: l.need || '—' }),
        l.message ? h('span', { class: 'cell-sub', text: l.message }) : null);
    }
    function ambassadorCell(l) {
      if (!l.ambassador) return h('span', { class: 'text-soft', text: 'Sin embajador activo' });
      return h('span', null,
        h('span', { text: l.ambassador.fullName }),
        h('span', { class: 'cell-sub', text: l.ambassador.phone }));
    }
    function statusCell(l) {
      return h('span', null,
        ui.badge(l.statusLabel, STATUS_TONE[l.status] || 'muted'),
        (l.status === 'fallo_aviso' || l.status === 'pendiente') && l.notifyError ? h('span', { class: 'cell-sub', text: l.notifyError }) : null,
        l.status === 'avisada' && l.notifiedAt ? h('span', { class: 'cell-sub', text: ui.relativeTime(l.notifiedAt) }) : null);
    }
    function actionsCell(l) {
      var bits = [ui.button('Ver contacto', { variant: 'ghost', size: 'sm', icon: 'user', href: '#/contactos/' + l.contactId })];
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
      return h('span', { class: 'cluster cluster--end' }, bits);
    }

    var tbl = ui.table({
      caption: 'Solicitudes de la página',
      hideEmptyOnPhone: true,
      columns: [
        { key: 'createdAt', label: 'Llegó', render: function (l) { return h('span', { title: ui.formatDateTime(l.createdAt), text: ui.relativeTime(l.createdAt) }); } },
        { key: 'fullName', label: 'Persona', primary: true, render: personCell },
        { key: 'agency', label: 'Municipio' },
        { key: 'need', label: 'Necesita', render: needCell },
        { key: 'ambassador', label: 'Embajador', render: ambassadorCell },
        { key: 'status', label: 'Aviso', render: statusCell },
        { key: 'actions', label: 'Acciones', actions: true, render: actionsCell },
      ],
      empty: ui.empty({
        icon: 'inbox',
        title: 'Aún no hay solicitudes',
        message: 'Cuando alguien llene el formulario de la página, aparece aquí con el embajador al que le llegó.',
      }),
    });

    async function load(reset) {
      if (reset) { cursor = null; rows = []; }
      if (!rows.length) {
        ui.clear(tableHost);
        tableHost.appendChild(h('div', { class: 'card' }, ui.skeleton({ kind: 'text', lines: 4 })));
      }
      try {
        var data = await api.get('/api/ambassadors/leads', { query: { cursor: cursor }, signal: ctx.signal });
        if (!ctx.isActive()) return;
        rows = rows.concat(data.items || []);
        cursor = data.nextCursor;
        var c = data.last30 || {};
        var total = Object.keys(c).reduce(function (acc, k) { return acc + c[k]; }, 0);
        summary.textContent = total
          ? 'Últimos 30 días: ' + plural(total, 'solicitud', 'solicitudes') + ', ' + plural(c.avisada || 0, 'avisada', 'avisadas')
            + ((c.pendiente || 0) ? ', ' + plural(c.pendiente, 'por avisar', 'por avisar') : '')
            + ((c.fallo_aviso || 0) ? ', ' + plural(c.fallo_aviso, 'con error', 'con error') : '')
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
      setTemplate: function (t) { ui.clear(noteHost); ui.append(noteHost, templateNote(t)); },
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
        h('span', { class: 'cell-sub', text: a.knownAgency ? a.department : 'No está en la lista de agencias de Cofinal' }));
    }
    function statusCell(a) {
      if (!canManage) return a.isActive ? ui.badge('Recibe', 'ok') : ui.badge('Pausado', 'muted');
      var t = ui.toggle({ label: a.isActive ? 'Recibe' : 'Pausado', checked: a.isActive });
      t.input.addEventListener('change', async function () {
        var want = t.input.checked;
        t.input.disabled = true;
        try {
          await api.patch('/api/ambassadors/' + encodeURIComponent(a.id), { isActive: want });
          a.isActive = want;
          ui.toast(want ? a.fullName + ' vuelve a recibir solicitudes.' : a.fullName + ' queda en pausa.', 'ok');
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
      { key: 'leads30', label: 'Solicitudes (30 días)', align: 'end', render: function (a) { return ui.formatNumber(a.leads30 || 0); } },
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
      items.forEach(function (a) { agencies[a.agency] = true; if (a.isActive) active += 1; });
      summary.textContent = items.length
        ? plural(items.length, 'embajador', 'embajadores') + ' en ' + plural(Object.keys(agencies).length, 'agencia', 'agencias')
          + '; ' + plural(active, 'recibe', 'reciben') + ' solicitudes. Dentro de cada agencia les llegan por turnos.'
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
        if (onTemplate) onTemplate(data.template);
        paint();
      } catch (err) {
        if (err.handled || !ctx.isActive()) return;
        ui.clear(tableHost);
        tableHost.appendChild(ui.errorState(err, load));
      }
    }

    function ambassadorForm(a) {
      var name = ui.field({ label: 'Nombre', name: 'fullName', maxlength: 80, value: a ? a.fullName : '', autocomplete: 'off' });
      var phone = ui.field({ label: 'Celular corporativo', name: 'phone', type: 'tel', inputmode: 'tel', maxlength: 20, value: a ? a.phone : '', hint: 'Al que le llega el WhatsApp con cada solicitud.' });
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
                message: 'Deja de recibir solicitudes de ' + a.agency + '. Sus solicitudes anteriores se conservan, pero sin su nombre.',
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
      if (r.invalidCount) {
        lines.push(h('div', { class: 'note note--warn' }, ui.icon('alert'),
          h('div', null,
            h('p', { text: plural(r.invalidCount, 'fila no se cargó', 'filas no se cargaron') + ':' }),
            h('ul', { class: 'text-sm' }, (r.invalid || []).map(function (x) { return h('li', { text: x.name + ': ' + x.reason }); })))));
      }
      if (r.unknownAgencies && r.unknownAgencies.length) {
        lines.push(h('div', { class: 'note note--plain' }, ui.icon('info'),
          h('p', { text: 'Estas agencias no están en la lista de municipios de Cofinal; revisa que estén bien escritas: ' + r.unknownAgencies.join(', ') + '.' })));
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
      ui.modal({
        title: 'Cargar embajadores desde Excel',
        icon: 'upload',
        content: h('div', { class: 'stack' },
          h('p', { class: 'text-soft', text: 'Sirve el mismo Excel de los celulares corporativos: buscamos en todas sus hojas las columnas de celular, responsable (o nombre) y agencia. Si un celular ya está, se actualiza su nombre y su agencia.' }),
          h('label', { class: 'field' }, h('span', { class: 'field__label', text: 'Archivo .xlsx o .csv' }), input),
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

    return { load: load, openCreate: openCreate, openImport: openImport };
  }

  function render(container, params, ctx) {
    var active = params.query.tab === 'embajadores' ? 'embajadores' : 'solicitudes';
    var panelId = 'embajadores-panel';
    var panel = h('div', { id: panelId, role: 'tabpanel', class: 'stack', tabindex: '-1' });
    var leadsPane = h('div', { class: 'stack' });
    var ambPane = h('div', { class: 'stack' });
    panel.appendChild(leadsPane);
    panel.appendChild(ambPane);
    var loaded = {};

    var leadsCtl = leadsPanel(ctx, leadsPane);
    var ambCtl = ambassadorsPanel(ctx, ambPane, leadsCtl.setTemplate);

    var canManage = ctx.can('ambassadors.manage');
    var importBtn = canManage ? ui.button('Cargar Excel', { variant: 'secondary', icon: 'upload' }) : null;
    var addBtn = canManage ? ui.button('Agregar embajador', { variant: 'primary', icon: 'userPlus' }) : null;
    var refreshBtn = ui.button('Actualizar', { variant: 'secondary', icon: 'refresh', iconOnly: true });
    if (importBtn) importBtn.addEventListener('click', ambCtl.openImport);
    if (addBtn) addBtn.addEventListener('click', ambCtl.openCreate);

    var tabsEl = ui.tabs({
      label: 'Solicitudes y embajadores',
      panelId: panelId,
      active: active,
      items: [{ id: 'solicitudes', label: 'Solicitudes' }, { id: 'embajadores', label: 'Embajadores' }],
      onChange: function (id) { show(id); window.history.replaceState(null, '', '#/embajadores' + (id === 'embajadores' ? '?tab=embajadores' : '')); },
    });

    function show(id) {
      active = id;
      leadsPane.hidden = id !== 'solicitudes';
      ambPane.hidden = id !== 'embajadores';
      panel.setAttribute('aria-labelledby', 'tab-' + id);
      ctx.setActions(id === 'embajadores' ? [refreshBtn, importBtn, addBtn] : [refreshBtn]);
      if (!loaded[id]) {
        loaded[id] = true;
        if (id === 'solicitudes') leadsCtl.load();
        else ambCtl.load();
      }
    }
    refreshBtn.addEventListener('click', function () {
      if (active === 'solicitudes') { leadsCtl.load(); ambCtl.load(); } else ambCtl.load();
    });

    container.appendChild(h('p', { class: 'view__intro', text: 'Las personas que dejan sus datos en la página le llegan por turnos al embajador digital de la agencia de su municipio, por WhatsApp, para que las llame o les escriba.' }));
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
