/*
 * Cofinal · views/usuarios.js
 * Usuarios (crear, editar, restablecer contraseña, reiniciar 2 pasos, cerrar
 * sesiones, eliminar) y Equipos (aprobar o bloquear). Contrato 5.1.
 */
(function () {
  'use strict';

  var h = ui.h;
  var ROLE_OPTIONS = [
    { value: 'asesor', label: 'Asesor' },
    { value: 'super_admin', label: 'Super administrador' },
  ];

  function itemsOf(data) {
    if (Array.isArray(data)) return data;
    return (data && data.items) || [];
  }

  /** Trae todas las páginas (máx. 5 × 100) de una lista con cursor. */
  async function fetchAll(path, query, signal) {
    var all = [];
    var cursor = null;
    for (var i = 0; i < 5; i++) {
      var data = await api.get(path, { query: Object.assign({ limit: 100, cursor: cursor }, query), signal: signal });
      all = all.concat(itemsOf(data));
      cursor = data && data.nextCursor;
      if (!cursor) break;
    }
    return all;
  }

  function isPhoneLabel(label) {
    return /Android|iPhone|iPad/i.test(String(label || ''));
  }

  /* ---- Contraseña temporal (se muestra una sola vez) ------------------------ */
  function showTemporaryPassword(user, password, isReset) {
    var name = (user && user.fullName) || 'la persona';
    var content = h('div', { class: 'stack' },
      h('p', { class: 'text-soft', text: isReset
        ? 'Esta es la nueva contraseña temporal de ' + name + '. Sus sesiones abiertas se cerraron.'
        : 'Listo, ' + name + ' ya tiene usuario. Esta es su contraseña temporal:' }),
      ui.secretBox(password, { copyLabel: 'Copiar contraseña', label: 'Contraseña temporal' }),
      h('div', { class: 'note note--warn', role: 'note' }, ui.icon('alert'),
        h('p', null, h('strong', { text: 'Cópiala ahora: no se vuelve a mostrar. ' }),
          'Entrégasela en persona o por un chat privado, nunca en un grupo.')),
      h('div', { class: 'stack stack--sm' },
        h('p', { class: 'text-strong text-sm', text: 'Qué sigue para ' + name + ':' }),
        h('ol', { class: 'text-sm text-soft stack stack--sm' },
          h('li', { text: 'Entra a ' + window.location.origin + '/login con su correo y esta contraseña.' }),
          h('li', { text: 'Activa la verificación en dos pasos con Google o Microsoft Authenticator.' }),
          h('li', { text: 'Espera a que apruebes su equipo en Usuarios › Equipos.' }),
          h('li', { text: 'Elige una contraseña nueva.' }))));
    var dlg = ui.modal({
      title: isReset ? 'Contraseña restablecida' : 'Usuario creado',
      icon: 'key',
      tone: 'ok',
      content: content,
      dismissible: false,
      actions: [{ label: 'Listo, ya la copié', variant: 'primary', submit: true, value: true }],
    });
    return dlg.closed;
  }

  /* ---- Usuarios ------------------------------------------------------------ */
  function usersPanel(ctx, panel, onDevicesCount) {
    var me = ctx.user;
    var canManage = ctx.can('users.manage');
    var users = [];

    var tableHost = h('div');
    var card = h('section', { class: 'card card--flush', aria: { label: 'Lista de usuarios' } }, tableHost);
    panel.appendChild(card);

    function personCell(u) {
      var self = Number(u.id) === Number(me.id);
      return h('span', { class: 'person' }, ui.avatar(u.fullName, { size: 'sm' }),
        h('span', { class: 'person__text' },
          h('span', { class: 'person__name' }, u.fullName, self ? h('span', { class: 'text-soft', text: ' (tú)' }) : null),
          h('span', { class: 'person__mail', text: u.email })));
    }

    function statusCell(u) {
      return h('span', { class: 'cluster' },
        u.isActive ? ui.badge('Activo', 'ok') : ui.badge('Inactivo', 'muted'),
        u.isDeveloper ? ui.badge('Desarrollo', 'info') : null,
        u.mustChangePassword ? ui.badge('Clave temporal', 'warn') : null);
    }

    function devicesCell(u) {
      var d = u.devices || {};
      var approved = Number(d.approved) || 0;
      var pending = Number(d.pending) || 0;
      return h('span', { class: 'cluster' },
        h('span', { text: approved === 1 ? '1 aprobado' : ui.formatNumber(approved) + ' aprobados' }),
        pending ? ui.badge(pending === 1 ? '1 pendiente' : ui.formatNumber(pending) + ' pendientes', 'warn') : null);
    }

    function leadsCell(u) {
      if (u.role !== 'asesor') return h('span', { class: 'text-soft', text: 'No aplica' });
      return h('span', null,
        h('span', { text: u.receivesLeads ? 'Sí, turno ' + (u.rrOrder || 0) : 'No' }),
        h('span', { class: 'cell-sub', text: ui.formatNumber(u.openLeads || 0) + ' abiertos' }));
    }

    var columns = [
      { key: 'fullName', label: 'Persona', primary: true, render: personCell },
      { key: 'role', label: 'Rol', render: function (u) { return ui.statusBadge('role', u.role, u.roleLabel); } },
      { key: 'isActive', label: 'Estado', render: statusCell },
      { key: 'totpEnabled', label: 'Dos pasos', render: function (u) { return u.totpEnabled ? ui.badge('Activa', 'ok') : ui.badge('Sin configurar', 'warn'); } },
      { key: 'lastLoginAt', label: 'Último ingreso', render: function (u) { return u.lastLoginAt ? ui.relativeTime(u.lastLoginAt) : 'Nunca'; } },
      { key: 'devices', label: 'Equipos', render: devicesCell },
      { key: 'receivesLeads', label: 'Recibe leads', render: leadsCell },
    ];
    if (canManage) {
      columns.push({
        key: 'actions', label: 'Acciones', actions: true, render: function (u) {
          return ui.button('Opciones de ' + u.fullName, { iconOnly: true, icon: 'dots', variant: 'ghost', size: 'sm', onClick: function () { openActions(u); } });
        },
      });
    }
    var tbl = ui.table({
      caption: 'Usuarios de la plataforma',
      columns: columns,
      onRowClick: canManage ? function (u) { openEdit(u); } : null,
      empty: ui.empty({ icon: 'users', title: 'No hay usuarios', message: 'Crea el primero con el botón «Crear usuario».' }),
    });

    async function load() {
      ui.clear(tableHost);
      tableHost.appendChild(h('div', { class: 'card' }, ui.skeleton({ kind: 'text', lines: 5 })));
      try {
        users = await fetchAll('/api/admin/users', {}, ctx.signal);
        if (!ctx.isActive()) return;
        users.sort(function (a, b) {
          if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
          return String(a.fullName).localeCompare(String(b.fullName), 'es');
        });
        ui.clear(tableHost);
        tbl.setRows(users);
        tableHost.appendChild(tbl);
        var pending = users.reduce(function (acc, u) { return acc + ((u.devices && Number(u.devices.pending)) || 0); }, 0);
        if (onDevicesCount) onDevicesCount(pending);
      } catch (err) {
        if (err.handled || !ctx.isActive()) return;
        ui.clear(tableHost);
        tableHost.appendChild(ui.errorState(err, load));
      }
    }

    /* Crear */
    function openCreate() {
      var name = ui.field({ label: 'Nombre completo', name: 'fullName', maxlength: 120, autocomplete: 'off', required: true });
      var email = ui.field({ label: 'Correo', name: 'email', type: 'email', maxlength: 200, autocomplete: 'off', required: true, hint: 'Con este correo entrará a la plataforma.' });
      var role = ui.field({ label: 'Rol', name: 'role', type: 'select', options: ROLE_OPTIONS, value: 'asesor', hint: ' ' });
      var roleHint = role.querySelector('.field__hint');
      function paintRole() {
        roleHint.textContent = role.input.value === 'super_admin'
          ? 'Puede ver todo y cambiar la configuración. Te pediremos tu código de verificación.'
          : 'Atiende sus leads y chats. Solo ve los contactos que le asignan.';
      }
      role.input.addEventListener('change', paintRole);
      paintRole();

      ui.modal({
        title: 'Crear usuario',
        icon: 'userPlus',
        content: h('div', { class: 'stack' },
          name, email, role,
          h('div', { class: 'note note--plain' }, ui.icon('info'),
            h('p', { text: 'Le crearemos una contraseña temporal. Al entrar deberá activar la verificación en dos pasos, esperar a que apruebes su equipo y elegir una contraseña nueva.' }))),
        actions: [
          { label: 'Cancelar', variant: 'secondary', value: null },
          {
            label: 'Crear usuario',
            variant: 'primary',
            submit: true,
            onClick: async function () {
              name.setError(null);
              email.setError(null);
              var body = { fullName: name.input.value.trim(), email: email.input.value.trim(), role: role.input.value };
              if (body.fullName.length < 3) { name.setError('Escribe el nombre completo.'); name.input.focus(); return false; }
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) { email.setError('Escribe un correo válido.'); email.input.focus(); return false; }
              var res;
              try {
                if (body.role === 'super_admin') {
                  res = await ui.askCode({
                    title: 'Confirma el nuevo super administrador',
                    message: 'Vas a darle acceso total a ' + body.fullName + '. Escribe tu código para confirmar.',
                    onSubmit: function (code) { return api.post('/api/admin/users', Object.assign({ code: code }, body)); },
                  });
                  if (!res) return false;
                } else {
                  res = await api.post('/api/admin/users', body);
                }
              } catch (err) {
                if (err.status === 400 || err.status === 409) { email.setError(err.message); return false; }
                throw err;
              }
              setTimeout(function () {
                showTemporaryPassword(res.user || body, res.temporaryPassword, false).then(load);
              }, 0);
              return true;
            },
          },
        ],
      });
    }

    /* Editar */
    function openEdit(u) {
      var self = Number(u.id) === Number(me.id);
      var name = ui.field({ label: 'Nombre completo', name: 'fullName', maxlength: 120, value: u.fullName });
      var role = ui.field({ label: 'Rol', name: 'role', type: 'select', options: ROLE_OPTIONS, value: u.role, disabled: self, hint: self ? 'No puedes cambiar tu propio rol.' : null });
      var active = ui.toggle({ label: 'Activo', hint: self ? 'No puedes desactivarte a ti mismo.' : 'Si lo apagas, se cierran sus sesiones y no puede entrar.', checked: u.isActive, disabled: self });
      var leads = ui.toggle({ label: 'Recibe leads por turno', hint: 'El bot le asigna clientes nuevos en orden.', checked: u.receivesLeads });
      var order = ui.field({ label: 'Orden en el turno', name: 'rrOrder', type: 'number', min: 0, max: 999, step: 1, value: u.rrOrder || 0, inputmode: 'numeric', hint: 'Número menor, recibe primero.' });
      var openLeads = Number(u.openLeads) || 0;
      var release = ui.checkbox({
        label: openLeads === 1 ? 'Liberar su contacto abierto' : 'Liberar sus ' + ui.formatNumber(openLeads) + ' contactos abiertos',
        hint: 'Quedan sin asesor para que los reasignes. Si no lo marcas, siguen a su nombre.',
      });
      release.hidden = true;
      active.input.addEventListener('change', function () { release.hidden = active.input.checked || !openLeads; });
      var advisorBits = h('div', { class: 'stack stack--sm' }, leads, order);
      function paintRole() { advisorBits.hidden = role.input.value !== 'asesor'; }
      role.input.addEventListener('change', paintRole);
      paintRole();

      ui.modal({
        title: 'Editar a ' + u.fullName,
        icon: 'edit',
        content: h('div', { class: 'stack' }, name, role, active, release, advisorBits),
        actions: [
          { label: 'Cancelar', variant: 'secondary', value: null },
          {
            label: 'Guardar cambios',
            variant: 'primary',
            submit: true,
            onClick: async function () {
              name.setError(null);
              order.setError(null);
              var patch = {};
              var fullName = name.input.value.trim();
              if (fullName.length < 3) { name.setError('Escribe el nombre completo.'); return false; }
              if (fullName !== u.fullName) patch.fullName = fullName;
              if (!self && role.input.value !== u.role) patch.role = role.input.value;
              if (!self && active.input.checked !== Boolean(u.isActive)) patch.isActive = active.input.checked;
              if (patch.isActive === false && release.input.checked) patch.releaseLeads = true;
              if (leads.input.checked !== Boolean(u.receivesLeads)) patch.receivesLeads = leads.input.checked;
              var rr = Number(order.input.value);
              if (!Number.isInteger(rr) || rr < 0 || rr > 999) { order.setError('Usa un número entre 0 y 999.'); return false; }
              if (rr !== Number(u.rrOrder || 0)) patch.rrOrder = rr;
              if (!Object.keys(patch).length) return true;
              var path = '/api/admin/users/' + encodeURIComponent(u.id);
              if (patch.role === 'super_admin') {
                var ok = await ui.askCode({
                  title: 'Confirma el cambio de rol',
                  message: 'Vas a darle acceso total a ' + u.fullName + '. Escribe tu código para confirmar.',
                  onSubmit: function (code) { return api.patch(path, Object.assign({ code: code }, patch)); },
                });
                if (!ok) return false;
              } else {
                await api.patch(path, patch);
              }
              ui.toast('Cambios guardados.', 'ok');
              load();
              return true;
            },
          },
        ],
      });
    }

    /* Acciones */
    function hasDeveloper() { return users.some(function (x) { return x.isDeveloper && x.isActive; }); }

    function openActions(u) {
      var self = Number(u.id) === Number(me.id);
      var path = '/api/admin/users/' + encodeURIComponent(u.id);
      ui.actionSheet({
        title: u.fullName,
        message: u.email,
        actions: [
          { label: 'Editar', icon: 'edit', onClick: function () { openEdit(u); } },
          {
            label: u.isDeveloper ? 'Quitar marca de desarrollo' : 'Marcar como cuenta de desarrollo',
            hint: 'La cuenta que maneja las zonas de los embajadores.',
            icon: 'sliders',
            // La primera se marca a sí misma; después solo una cuenta ya marcada decide.
            hidden: u.role !== 'super_admin' || u.isDeveloper === undefined || !(me.isDeveloper || (self && !hasDeveloper())),
            onClick: async function () {
              var done = await ui.askCode({
                title: u.isDeveloper ? 'Quitar la marca de desarrollo' : 'Marcar como cuenta de desarrollo',
                message: u.isDeveloper
                  ? u.fullName + ' dejará de manejar las zonas en Configuración.'
                  : u.fullName + ' podrá habilitar y deshabilitar las zonas en Configuración. Los demás administradores no verán esa parte.',
                confirmText: u.isDeveloper ? 'Quitar marca' : 'Marcar',
                onSubmit: function (code) { return api.post(path + '/developer', { enabled: !u.isDeveloper, code: code }); },
              });
              if (!done) return;
              if (self) me.isDeveloper = !u.isDeveloper;
              ui.toast('Listo.', 'ok');
              load();
            },
          },
          {
            label: 'Restablecer contraseña',
            hint: 'Crea una temporal nueva y cierra sus sesiones.',
            icon: 'key',
            hidden: self,
            onClick: async function () {
              var ok = await ui.confirm({
                title: '¿Restablecer la contraseña?',
                message: 'Le crearemos a ' + u.fullName + ' una contraseña temporal nueva y se cerrarán sus sesiones abiertas. Deberá cambiarla al entrar.',
                confirmText: 'Restablecer',
                icon: 'key',
              });
              if (!ok) return;
              try {
                var res = await api.post(path + '/reset-password', {});
                await showTemporaryPassword(u, res.temporaryPassword, true);
                load();
              } catch (err) { ui.showError(err); }
            },
          },
          {
            label: 'Reiniciar verificación en dos pasos',
            hint: 'Si cambió o perdió el celular.',
            icon: 'shield',
            hidden: self,
            onClick: async function () {
              var done = await ui.askCode({
                title: 'Reiniciar dos pasos de ' + u.fullName,
                message: 'Tendrá que configurar de nuevo su aplicación de autenticación la próxima vez que entre, y se cierran sus sesiones. Escribe tu código para confirmar.',
                confirmText: 'Reiniciar',
                onSubmit: function (code) { return api.post(path + '/reset-2fa', { code: code }); },
              });
              if (done) { ui.toast('Listo. Configurará los dos pasos al volver a entrar.', 'ok'); load(); }
            },
          },
          {
            label: 'Cerrar sus sesiones',
            hint: 'En todos sus equipos.',
            icon: 'logout',
            hidden: self,
            onClick: async function () {
              var ok = await ui.confirm({
                title: '¿Cerrar las sesiones de ' + u.fullName + '?',
                message: 'Tendrá que volver a entrar con su contraseña y su código en todos sus equipos.',
                confirmText: 'Cerrar sesiones',
                icon: 'logout',
              });
              if (!ok) return;
              try {
                await api.post(path + '/force-logout', {});
                ui.toast('Sesiones cerradas.', 'ok');
              } catch (err) { ui.showError(err); }
            },
          },
          {
            label: 'Eliminar usuario',
            icon: 'trash',
            danger: true,
            hidden: self,
            onClick: async function () {
              var openLeads = Number(u.openLeads) || 0;
              var ok = await ui.confirm({
                title: '¿Eliminar a ' + u.fullName + '?',
                message: 'No podrá volver a entrar. Su historial se conserva' +
                  (openLeads ? ' y sus ' + ui.formatNumber(openLeads) + ' contactos abiertos quedan sin asesor para reasignarlos.' : '.') +
                  ' Esto no se puede deshacer desde el panel.',
                confirmText: 'Eliminar usuario',
                danger: true,
              });
              if (!ok) return;
              try {
                await api.del(path);
                ui.toast(u.fullName + ' fue eliminado.', 'ok');
                load();
              } catch (err) { ui.showError(err); }
            },
          },
        ],
      });
    }

    return { load: load, openCreate: openCreate };
  }

  /* ---- Equipos ------------------------------------------------------------- */
  function devicesPanel(ctx, panel, onPendingCount) {
    var host = h('div', { class: 'stack' });
    panel.appendChild(host);

    function deviceCard(d) {
      var pending = d.status === 'pendiente';
      var approve = ui.button(d.status === 'revocado' ? 'Volver a aprobar' : 'Aprobar', { variant: pending ? 'primary' : 'secondary', icon: 'check' });
      var block = ui.button('Bloquear', { variant: pending ? 'danger-ghost' : 'secondary', icon: 'ban' });
      approve.addEventListener('click', function () { act(d, 'approve', approve); });
      block.addEventListener('click', function () { act(d, 'revoke', block); });
      var actions = h('div', { class: 'device-card__actions' });
      if (d.status !== 'aprobado') actions.appendChild(approve);
      if (d.status !== 'revocado' && !d.current) actions.appendChild(block);
      if (d.current) actions.appendChild(h('p', { class: 'text-sm text-soft', text: 'Es el equipo que estás usando ahora.' }));

      var kv = h('dl', { class: 'kv' },
        h('dt', { text: 'Solicitado' }), h('dd', { text: ui.relativeTime(d.createdAt), title: ui.formatDateTime(d.createdAt) }),
        h('dt', { text: 'Último uso' }), h('dd', { text: d.lastSeenAt ? ui.relativeTime(d.lastSeenAt) : 'Todavía no' }),
        h('dt', { text: 'Dirección IP' }), h('dd', { text: d.lastIp || '—' }));
      if (d.approvedByName) {
        kv.appendChild(h('dt', { text: d.status === 'revocado' ? 'Revisado por' : 'Aprobado por' }));
        kv.appendChild(h('dd', { text: d.approvedByName + (d.approvedAt ? ', ' + ui.relativeTime(d.approvedAt) : '') }));
      }
      return h('article', { class: ['card', 'device-card', pending ? 'device-card--pending' : null] },
        h('div', { class: 'device-card__head' },
          h('div', { class: 'device-card__icon' }, ui.icon(isPhoneLabel(d.label) ? 'phone' : 'laptop')),
          h('div', { class: 'grow' },
            h('p', { class: 'device-card__title', text: d.label || 'Equipo' }),
            h('p', { class: 'device-card__who', text: d.userName || '' })),
          h('div', { class: 'cluster cluster--end' },
            d.current ? ui.badge('Este equipo', 'ink', { dot: false }) : null,
            ui.statusBadge('device', d.status, d.statusLabel))),
        kv, actions.children.length ? actions : null);
    }

    async function act(d, action, btn) {
      var approve = action === 'approve';
      var ok = await ui.confirm(approve ? {
        title: '¿Aprobar este equipo?',
        message: (d.userName || 'La persona') + ' podrá entrar desde «' + (d.label || 'este equipo') + '». Apruébalo solo si te confirmó que es suyo.',
        confirmText: 'Aprobar equipo',
        icon: 'shieldCheck',
      } : {
        title: '¿Bloquear este equipo?',
        message: 'Se cierra de inmediato cualquier sesión abierta desde «' + (d.label || 'este equipo') + '» y ' + (d.userName || 'la persona') + ' no podrá volver a entrar desde ahí.',
        confirmText: 'Bloquear equipo',
        danger: true,
      });
      if (!ok) return;
      await ui.withBusy(btn, async function () {
        await api.post('/api/admin/devices/' + encodeURIComponent(d.id) + '/' + action, {});
        ui.toast(approve ? 'Equipo aprobado. ' + (d.userName || 'La persona') + ' ya puede entrar.' : 'Equipo bloqueado.', 'ok');
        load();
      });
    }

    function group(title, sub, list) {
      if (!list.length) return null;
      return h('section', { class: 'stack stack--sm', aria: { label: title } },
        h('div', null, h('h2', { class: 'section-title', text: title + ' (' + list.length + ')' }), sub ? h('p', { class: 'text-sm text-soft', text: sub }) : null),
        h('div', { class: 'grid' }, list.map(deviceCard)));
    }

    async function load() {
      ui.clear(host);
      host.appendChild(ui.skeleton({ kind: 'cards', count: 3 }));
      try {
        var items = await fetchAll('/api/admin/devices', { status: 'todos' }, ctx.signal);
        if (!ctx.isActive()) return;
        var pending = items.filter(function (d) { return d.status === 'pendiente'; });
        var approved = items.filter(function (d) { return d.status === 'aprobado'; });
        var revoked = items.filter(function (d) { return d.status === 'revocado'; });
        var byRecent = function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); };
        pending.sort(byRecent);
        approved.sort(function (a, b) { return new Date(b.lastSeenAt || 0) - new Date(a.lastSeenAt || 0); });
        revoked.sort(byRecent);
        if (onPendingCount) onPendingCount(pending.length);
        ui.clear(host);
        if (!items.length) {
          host.appendChild(ui.empty({ icon: 'laptop', title: 'No hay equipos registrados', message: 'Cada vez que alguien entra desde un equipo nuevo, aparece aquí para que lo apruebes.' }));
          return;
        }
        if (!pending.length) {
          host.appendChild(h('div', { class: 'note note--ok' }, ui.icon('checkCircle'), h('p', { text: 'No hay equipos esperando aprobación.' })));
        }
        ui.append(host, [
          group('Por aprobar', 'Personas intentando entrar desde un equipo nuevo.', pending),
          group('Aprobados', null, approved),
          group('Bloqueados', null, revoked),
        ]);
      } catch (err) {
        if (err.handled || !ctx.isActive()) return;
        ui.clear(host);
        host.appendChild(ui.errorState(err, load));
      }
    }
    return { load: load };
  }

  /* ---- Vista ------------------------------------------------------------------ */
  function render(container, params, ctx) {
    var canDevices = ctx.can('devices.manage');
    var active = params.query.tab === 'equipos' && canDevices ? 'equipos' : 'usuarios';
    var panelId = 'usuarios-panel';
    var panel = h('div', { id: panelId, role: 'tabpanel', class: 'stack', tabindex: '-1' });
    var loaded = {};
    var usersCtl;
    var devicesCtl;

    function setPending(n) {
      if (tabsEl) tabsEl.setCount('equipos', n);
      cofinal.setBadge('usuarios', n);
    }

    var tabsEl = canDevices ? ui.tabs({
      label: 'Usuarios y equipos',
      panelId: panelId,
      active: active,
      items: [{ id: 'usuarios', label: 'Usuarios' }, { id: 'equipos', label: 'Equipos' }],
      onChange: function (id) { show(id); window.history.replaceState(null, '', '#/usuarios' + (id === 'equipos' ? '?tab=equipos' : '')); },
    }) : null;

    var usersPane = h('div', { class: 'stack' });
    var devicesPane = h('div', { class: 'stack' });
    panel.appendChild(usersPane);
    panel.appendChild(devicesPane);

    var createBtn = ctx.can('users.manage') ? ui.button('Crear usuario', { variant: 'primary', icon: 'userPlus' }) : null;
    var refreshBtn = ui.button('Actualizar', { variant: 'secondary', icon: 'refresh', iconOnly: true });

    function show(id) {
      active = id;
      usersPane.hidden = id !== 'usuarios';
      devicesPane.hidden = id !== 'equipos';
      if (tabsEl) panel.setAttribute('aria-labelledby', 'tab-' + id);
      ctx.setActions([refreshBtn, id === 'usuarios' ? createBtn : null]);
      if (!loaded[id]) {
        loaded[id] = true;
        if (id === 'usuarios') usersCtl.load();
        else devicesCtl.load();
      }
    }

    usersCtl = usersPanel(ctx, usersPane, function (n) { if (canDevices) setPending(n); });
    devicesCtl = canDevices ? devicesPanel(ctx, devicesPane, setPending) : null;
    if (createBtn) createBtn.addEventListener('click', usersCtl.openCreate);
    refreshBtn.addEventListener('click', function () {
      if (active === 'usuarios') usersCtl.load();
      else devicesCtl.load();
    });

    container.appendChild(h('p', { class: 'view__intro', text: canDevices
      ? 'Quién puede entrar a la plataforma y desde qué equipos.'
      : 'Personas con acceso a la plataforma.' }));
    if (tabsEl) container.appendChild(tabsEl);
    container.appendChild(panel);
    show(active);
  }

  if (window.cofinal) {
    cofinal.register('usuarios', { title: 'Usuarios', icon: 'shieldUser', permission: 'users.view', nav: true, render: render });
  }
})();
