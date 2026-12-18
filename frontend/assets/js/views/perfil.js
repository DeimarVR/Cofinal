/*
 * Cofinal · views/perfil.js
 * Perfil: datos de la cuenta, sesión, cambio de contraseña, apariencia y salir.
 * También expone cofinal.passwordForm({ forced, onDone }) para la pantalla
 * obligatoria de cambio de contraseña del primer ingreso.
 */
(function () {
  'use strict';

  var h = ui.h;
  var MIN = 10;

  function emailLocal() {
    var email = (window.cofinal && cofinal.user && cofinal.user.email) || '';
    return email.toLowerCase().split('@')[0] || '';
  }

  /** Formulario de cambio de contraseña. onDone() se llama al terminar bien. */
  function passwordForm(opts) {
    var o = opts || {};
    var current = ui.field({
      label: o.forced ? 'Contraseña temporal' : 'Contraseña actual',
      name: 'current',
      type: 'password',
      autocomplete: 'current-password',
      maxlength: 128,
      required: true,
    });
    var next = ui.field({
      label: 'Nueva contraseña',
      name: 'next',
      type: 'password',
      autocomplete: 'new-password',
      maxlength: 128,
      required: true,
      hint: 'Una frase de varias palabras es fácil de recordar y difícil de adivinar, por ejemplo «el bus de las 7 sale lleno».',
    });
    var again = ui.field({
      label: 'Repite la nueva contraseña',
      name: 'again',
      type: 'password',
      autocomplete: 'new-password',
      maxlength: 128,
      required: true,
    });

    var RULES = [
      { id: 'len', text: 'Al menos ' + MIN + ' caracteres', test: function (v) { return v.length >= MIN; } },
      { id: 'mail', text: 'No incluye tu correo', test: function (v) { var l = emailLocal(); return !(l && l.length >= 4 && v.toLowerCase().indexOf(l) >= 0); } },
      { id: 'diff', text: 'Es distinta de la actual', test: function (v) { return v !== current.input.value; } },
      { id: 'same', text: 'Las dos coinciden', test: function (v) { return v === again.input.value; } },
    ];
    var ruleEls = {};
    var rulesList = h('ul', { class: 'rules', role: 'list', aria: { label: 'Requisitos de la contraseña' } }, RULES.map(function (r) {
      var li = h('li', { class: 'rule' });
      ruleEls[r.id] = li;
      return li;
    }));

    function paintRules(strict) {
      var value = next.input.value;
      var allOk = true;
      RULES.forEach(function (r) {
        var ok = value.length > 0 && r.test(value);
        if (r.id === 'same' && !again.input.value) ok = false;
        if (!ok) allOk = false;
        var li = ruleEls[r.id];
        li.className = 'rule' + (ok ? ' is-ok' : strict ? ' is-bad' : '');
        ui.clear(li);
        li.appendChild(ui.icon(ok ? 'checkCircle' : strict ? 'xCircle' : 'info'));
        li.appendChild(h('span', { text: r.text }));
        li.appendChild(h('span', { class: 'sr-only', text: ok ? ' (cumple)' : ' (falta)' }));
      });
      return allOk;
    }
    [current, next, again].forEach(function (f) {
      f.input.addEventListener('input', function () { f.setError(null); paintRules(false); });
    });
    paintRules(false);

    var errors = h('div', { aria: { live: 'assertive' } });
    var submit = ui.button(o.forced ? 'Guardar y entrar' : 'Cambiar contraseña', { variant: 'primary', type: 'submit', block: o.forced });
    var form = h('form', { class: 'stack', novalidate: true },
      current, next, again, rulesList, errors,
      o.forced ? null : h('p', { class: 'text-sm text-soft', text: 'Al cambiarla se cierran tus sesiones en otros equipos. Esta sigue abierta.' }),
      h('div', { class: o.forced ? null : 'form-actions' }, submit));

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      ui.clear(errors);
      if (!current.input.value) { current.setError('Escribe tu contraseña ' + (o.forced ? 'temporal.' : 'actual.')); current.input.focus(); return; }
      if (!paintRules(true)) {
        if (next.input.value !== again.input.value && next.input.value.length >= MIN) again.setError('Las contraseñas no coinciden.');
        else next.setError('La nueva contraseña no cumple los requisitos.');
        next.input.focus();
        return;
      }
      ui.setBusy(submit, true);
      try {
        await api.post('/api/auth/password', { current: current.input.value, next: next.input.value });
        form.reset();
        paintRules(false);
        if (o.forced) {
          errors.appendChild(h('div', { class: 'note note--ok', role: 'status' }, ui.icon('checkCircle'),
            h('p', { text: 'Contraseña guardada. Estamos asegurando tu sesión, tarda unos segundos…' })));
        } else {
          ui.toast('Contraseña cambiada. Cerramos tus otras sesiones.', 'ok');
        }
        if (typeof o.onDone === 'function') await o.onDone();
      } catch (err) {
        if (err.handled) return;
        if (err.code === 'BAD_CREDENTIALS') { current.setError(err.message); current.input.focus(); }
        else if (err.code === 'WEAK_PASSWORD') { next.setError(err.message); next.input.focus(); }
        else errors.appendChild(h('div', { class: 'note ' + (err.status === 429 ? 'note--warn' : 'note--danger'), role: 'alert' }, ui.icon('alert'), h('p', { text: err.message })));
      } finally {
        ui.setBusy(submit, false);
      }
    });
    return form;
  }

  function render(container, params, ctx) {
    var user = ctx.user;
    var session = ctx.session;

    var head = h('section', { class: 'card profile__wide' },
      h('div', { class: 'profile-head' },
        ui.avatar(user.fullName),
        h('div', { class: 'grow stack stack--sm' },
          h('h2', { class: 'profile-head__name', text: user.fullName }),
          h('div', { class: 'cluster' },
            h('span', { class: 'text-soft text-sm', text: user.email }),
            ui.statusBadge('role', user.role, user.roleLabel)))));

    var isPhone = /Android|iPhone|iPad|Mobile/.test(navigator.userAgent);
    var sessionCard = h('section', { class: 'card', aria: { labelledby: 'perfil-sesion' } },
      h('div', { class: 'card__head' }, h('div', null,
        h('h2', { class: 'card__title', id: 'perfil-sesion', text: 'Tu sesión' }),
        h('p', { class: 'card__sub', text: 'Así está protegida tu cuenta.' }))),
      h('dl', { class: 'kv' },
        h('dt', { text: 'Este equipo' }), h('dd', { class: 'cluster' }, ui.icon(isPhone ? 'phone' : 'laptop', { size: 18 }), h('span', { text: ui.deviceLabel() })),
        h('dt', { text: 'Verificación' }), h('dd', null, ui.badge('Dos pasos activa', 'ok')),
        h('dt', { text: 'Inactividad' }), h('dd', { text: 'Se cierra tras ' + (session.idleMinutes || 45) + ' minutos sin uso' }),
        h('dt', { text: 'WhatsApp' }), h('dd', null, session.whatsappMode === 'simulado' ? ui.badge('Modo simulado', 'warn') : ui.badge('Conectado a Meta', 'ok'))),
      h('div', { class: 'card__foot' },
        ui.button('Cerrar sesión', { variant: 'secondary', icon: 'logout', onClick: function () { cofinal.confirmLogout(); } })));

    // Solo en la demostración sin backend (assets/js/mock/): vuelve a los datos de ejemplo.
    var demoReset = window.cofinalMock && typeof window.cofinalMock.reset === 'function'
      ? h('p', { class: 'profile__demo' }, ui.button('Restablecer datos de ejemplo', {
        variant: 'ghost',
        size: 'sm',
        icon: 'refresh',
        onClick: async function () {
          var ok = await ui.confirm({
            title: '¿Restablecer los datos de ejemplo?',
            message: 'Se borran los cambios hechos en este navegador (contactos, campañas, mensajes y ajustes) y vuelven los datos iniciales. Tendrás que entrar de nuevo.',
            confirmText: 'Restablecer datos',
            icon: 'refresh',
          });
          if (!ok) return;
          window.cofinalMock.reset();
          try { window.localStorage.removeItem('cofinal.lastActive'); } catch (_) { /* nada */ }
          window.location.replace('/login');
        },
      }))
      : null;

    var theme = ui.segmented({
      label: 'Tema de colores',
      name: 'tema',
      value: ui.getTheme(),
      options: [{ value: 'light', label: 'Claro' }, { value: 'dark', label: 'Oscuro' }, { value: 'auto', label: 'Según el equipo' }],
      onChange: function (v) { ui.setTheme(v); },
    });
    var looks = h('section', { class: 'card', aria: { labelledby: 'perfil-apariencia' } },
      h('div', { class: 'card__head' }, h('div', null,
        h('h2', { class: 'card__title', id: 'perfil-apariencia', text: 'Apariencia' }),
        h('p', { class: 'card__sub', text: 'Solo cambia en este equipo.' }))),
      theme);

    var pwd = h('section', { class: 'card', aria: { labelledby: 'perfil-clave' } },
      h('div', { class: 'card__head' }, h('div', null,
        h('h2', { class: 'card__title', id: 'perfil-clave', text: 'Cambiar contraseña' }),
        h('p', { class: 'card__sub', text: 'Úsala solo en Cofinal y no la compartas con nadie.' }))),
      passwordForm({ forced: false }));

    container.appendChild(h('div', { class: 'profile' }, head, pwd, h('div', { class: 'stack' }, sessionCard, looks, demoReset)));
  }

  if (window.cofinal) {
    cofinal.passwordForm = passwordForm;
    cofinal.register('perfil', { title: 'Perfil', icon: 'user', permission: null, nav: true, render: render });
  }
})();
