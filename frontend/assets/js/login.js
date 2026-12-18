/*
 * Cofinal · login.js
 * Flujo de entrada: correo y contraseña → configurar o escribir el código de
 * 2 pasos → equipo pendiente de aprobación → /app.
 * Siempre empieza con GET /api/auth/session para retomar el paso correcto.
 */
(function () {
  'use strict';

  var h = ui.h;
  var stepEl;
  var stepsEl;
  var poll = { timer: null, startedAt: 0, inFlight: false, stop: null };
  var POLL_EVERY_MS = 10000;
  var POLL_MAX_MS = 30 * 60 * 1000;

  var REASONS = {
    SESSION_IDLE: { kind: 'warn', text: 'Tu sesión se cerró por inactividad. Vuelve a entrar.' },
    inactividad: { kind: 'warn', text: 'Cerramos tu sesión porque no hubo actividad. Vuelve a entrar.' },
    SESSION_EXPIRED: { kind: 'warn', text: 'Tu sesión terminó. Vuelve a entrar.' },
    SESSION_REVOKED: { kind: 'warn', text: 'Tu sesión se cerró porque cambió tu contraseña o tu acceso. Vuelve a entrar.' },
    DEVICE_REVOKED: { kind: 'danger', text: 'Este equipo ya no está autorizado. Habla con gerencia.' },
    salida: { kind: 'ok', text: 'Cerraste sesión. Hasta pronto.' },
  };

  /* ---- Utilidades -------------------------------------------------------- */
  function setStep(n, opts) {
    var o = opts || {};
    var items = stepsEl.querySelectorAll('.steps__item');
    Array.prototype.forEach.call(items, function (li, i) {
      var idx = i + 1;
      li.classList.toggle('is-done', idx < n || (o.allDone === true));
      li.classList.toggle('is-current', idx === n && !o.allDone && !o.blocked);
      li.classList.toggle('is-blocked', idx === n && Boolean(o.blocked));
      var name = li.querySelector('.steps__name');
      var label = name.getAttribute('data-label') || name.textContent;
      name.setAttribute('data-label', label);
      ui.clear(name);
      if (idx < n || o.allDone) name.appendChild(ui.icon('check'));
      name.appendChild(document.createTextNode(label));
      var sr = idx < n || o.allDone ? ' (listo)' : idx === n ? ' (paso actual)' : '';
      if (sr) name.appendChild(h('span', { class: 'sr-only', text: sr }));
      if (idx === n && !o.allDone) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
  }

  function render(nodes, opts) {
    stopPolling();
    ui.clear(stepEl);
    ui.append(stepEl, nodes);
    if (!opts || opts.focus !== false) {
      var first = stepEl.querySelector('[data-autofocus]');
      if (first) setTimeout(function () { first.focus(); }, 30);
      else stepEl.focus({ preventScroll: true });
    }
  }

  function head(title, lead, iconName, tone) {
    return h('div', { class: 'login-step__head stack stack--sm' },
      iconName ? h('div', { class: ['state-icon', tone ? 'state-icon--' + tone : null] }, ui.icon(iconName)) : null,
      h('h1', { id: 'step-title', text: title }),
      lead ? h('p', { class: 'lead' }, lead) : null);
  }

  function note(kind, text) {
    var iconName = kind === 'danger' ? 'alert' : kind === 'warn' ? 'lock' : kind === 'ok' ? 'checkCircle' : 'info';
    return h('div', { class: 'note note--' + kind, role: kind === 'danger' || kind === 'warn' ? 'alert' : 'status' },
      ui.icon(iconName), h('p', { text: text }));
  }

  function errorSlot() {
    var slot = h('div', { aria: { live: 'assertive' } });
    slot.show = function (kind, text) {
      ui.clear(slot);
      if (text) slot.appendChild(note(kind, text));
    };
    return slot;
  }

  function codeInput(onComplete) {
    var f = ui.field({
      label: 'Código de 6 dígitos',
      name: 'code',
      type: 'text',
      inputmode: 'numeric',
      autocomplete: 'one-time-code',
      maxlength: 6,
      placeholder: '······',
      className: 'input--code',
      attrs: { 'data-autofocus': 'true', enterkeyhint: 'go' },
    });
    var lastAuto = '';
    f.input.addEventListener('input', function () {
      var clean = f.input.value.replace(/\D/g, '').slice(0, 6);
      if (clean !== f.input.value) f.input.value = clean;
      f.setError(null);
      if (clean.length === 6 && clean !== lastAuto && onComplete) {
        lastAuto = clean;
        onComplete();
      }
    });
    return f;
  }

  function goToApp() {
    setStep(3, { allDone: true });
    render([head('Listo, ya puedes entrar', 'Abriendo el panel…', 'checkCircle', 'ok')], { focus: false });
    setTimeout(function () { window.location.replace('/app'); }, 450);
  }

  /** Maneja errores comunes de los pasos 2 y 3. Devuelve true si ya lo resolvió. */
  function handleFlowError(err) {
    if (!err) return false;
    if (err.status === 403 && err.code === 'DEVICE_REVOKED') { showBlocked(err.message); return true; }
    if (err.status === 401 && err.code !== 'BAD_CODE') {
      showPassword({ kind: 'warn', text: err.message || 'Vuelve a iniciar sesión.' });
      return true;
    }
    if (err.status === 409 && err.code === 'BAD_STAGE') { resume(); return true; }
    return false;
  }

  function startOver() {
    api.post('/api/auth/logout', {}).catch(function () { return null; }).then(function () {
      api.setCsrf(null);
      showPassword();
    });
  }

  function startOverLink(text) {
    return h('div', { class: 'login-alt' },
      h('button', { type: 'button', class: 'btn btn--ghost btn--sm', onClick: startOver }, ui.icon('arrowLeft'), h('span', { text: text || 'Usar otra cuenta' })));
  }

  /* ---- Paso 1: correo y contraseña --------------------------------------- */
  function showPassword(message) {
    setStep(1);
    var email = ui.field({
      label: 'Correo',
      name: 'email',
      type: 'email',
      autocomplete: 'username',
      inputmode: 'email',
      maxlength: 200,
      required: true,
      attrs: { 'data-autofocus': 'true' },
    });
    var password = ui.field({
      label: 'Contraseña',
      name: 'password',
      type: 'password',
      autocomplete: 'current-password',
      maxlength: 128,
      required: true,
    });
    var errors = errorSlot();
    var submit = ui.button('Continuar', { variant: 'primary', type: 'submit', block: true });
    var form = h('form', { novalidate: true, autocomplete: 'on', method: 'post', action: '/login' }, email, password, errors, submit);

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      email.setError(null);
      password.setError(null);
      errors.show();
      var emailValue = email.input.value.trim();
      var pwd = password.input.value;
      var bad = false;
      if (!emailValue || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue)) { email.setError('Escribe tu correo completo, por ejemplo ana@cofinal.co.'); bad = true; }
      if (!pwd) { password.setError('Escribe tu contraseña.'); bad = true; }
      if (bad) { (email.input.getAttribute('aria-invalid') ? email.input : password.input).focus(); return; }
      ui.setBusy(submit, true);
      try {
        var res = await api.post('/api/auth/login', { email: emailValue, password: pwd });
        if (res.next === 'setup_2fa') showSetup();
        else showVerify();
      } catch (err) {
        ui.setBusy(submit, false);
        if (err.status === 429) errors.show('warn', err.message);
        else if (err.code === 'BAD_CREDENTIALS') {
          errors.show('danger', err.message || 'Correo o contraseña incorrectos.');
          password.input.value = '';
          password.input.focus();
        } else errors.show('danger', err.message);
      }
    });

    render([
      head('Entra a Cofinal', 'Usa el correo y la contraseña que te dio gerencia.'),
      message ? note(message.kind, message.text) : null,
      form,
    ]);
  }

  /* ---- Paso 2a: activar la verificación en dos pasos --------------------- */
  async function showSetup() {
    setStep(2);
    render([head('Activa la verificación en dos pasos', 'Preparando tu código…'), ui.skeleton({ lines: 4 })], { focus: false });
    var data;
    try {
      data = await api.post('/api/auth/2fa/setup', {});
    } catch (err) {
      if (err.code === 'TOTP_ALREADY') { showVerify(); return; }
      if (handleFlowError(err)) return;
      render([head('Activa la verificación en dos pasos'), note('danger', err.message), ui.button('Reintentar', { variant: 'primary', icon: 'refresh', onClick: showSetup }), startOverLink()]);
      return;
    }

    var grouped = String(data.secret || '').replace(/\s/g, '').replace(/(.{4})/g, '$1 ').trim();
    var errors = errorSlot();
    var submit = ui.button('Activar y continuar', { variant: 'primary', type: 'submit', block: true });
    var code = codeInput(function () { form.requestSubmit ? form.requestSubmit(submit) : submit.click(); });
    var form = h('form', { novalidate: true }, code, errors, submit);
    form.addEventListener('submit', function (e) { e.preventDefault(); verify(code, submit, errors); });

    var openApp = data.otpauthUrl
      ? h('a', { class: 'btn btn--secondary btn--sm', href: data.otpauthUrl }, ui.icon('external'), h('span', { text: 'Abrir en la aplicación' }))
      : null;

    var steps = h('ol', { class: 'setup', role: 'list' },
      h('li', { class: 'setup__item' }, h('div', { class: 'setup__body' },
        h('p', { class: 'setup__title', text: 'Instala una aplicación de autenticación' }),
        h('p', { class: 'setup__text', text: 'En tu celular, desde la tienda de aplicaciones. Cualquiera de estas sirve:' }),
        h('div', { class: 'apps' }, ui.badge('Google Authenticator', 'info', { dot: false }), ui.badge('Microsoft Authenticator', 'info', { dot: false })))),
      h('li', { class: 'setup__item' }, h('div', { class: 'setup__body' },
        h('p', { class: 'setup__title', text: 'Agrega tu cuenta de Cofinal' }),
        h('p', { class: 'setup__text', text: 'En la aplicación toca «+» y escanea este código. Si estás en el mismo celular, usa el botón o escribe la clave.' }),
        data.qr ? h('div', { class: 'qr' }, h('img', { src: data.qr, alt: 'Código QR para agregar Cofinal a tu aplicación de autenticación', width: '188', height: '188' })) : null,
        openApp,
        h('details', { class: 'manual' },
          h('summary', null, ui.icon('key'), h('span', { text: '¿No puedes escanear? Escribe la clave' })),
          h('div', { class: 'stack stack--sm' },
            h('p', { class: 'text-soft', text: 'En la aplicación elige «Ingresar una clave de configuración». Nombre de la cuenta: Cofinal. Tipo: basada en el tiempo.' }),
            ui.secretBox(grouped, { copyValue: String(data.secret || '').replace(/\s/g, ''), copyLabel: 'Copiar clave', label: 'Clave para la aplicación' }))))),
      h('li', { class: 'setup__item' }, h('div', { class: 'setup__body' },
        h('p', { class: 'setup__title', text: 'Escribe el código que aparece' }),
        h('p', { class: 'setup__text', text: 'Son 6 dígitos y cambian cada 30 segundos.' }),
        form)));

    render([
      head('Activa la verificación en dos pasos', 'Es obligatoria para todo el equipo: aunque alguien conozca tu contraseña, no puede entrar sin tu celular.'),
      steps,
      note('plain', 'Si se cierra esta página antes de terminar, vuelve a entrar: verás el mismo código y no tendrás que escanearlo otra vez.'),
      startOverLink(),
    ], { focus: false });
    stepEl.focus({ preventScroll: true });
  }

  /* ---- Paso 2b: escribir el código --------------------------------------- */
  function showVerify(message) {
    setStep(2);
    var errors = errorSlot();
    var submit = ui.button('Verificar', { variant: 'primary', type: 'submit', block: true });
    var code = codeInput(function () { form.requestSubmit ? form.requestSubmit(submit) : submit.click(); });
    var form = h('form', { novalidate: true }, code, errors, submit);
    form.addEventListener('submit', function (e) { e.preventDefault(); verify(code, submit, errors); });
    render([
      head('Escribe tu código', 'Abre tu aplicación de autenticación (Google o Microsoft Authenticator) y escribe el código de 6 dígitos de Cofinal.'),
      message ? note(message.kind, message.text) : null,
      form,
      h('p', { class: 'text-soft text-sm', text: '¿Cambiaste de celular o borraste la aplicación? Pídele a gerencia que reinicie tu verificación en dos pasos.' }),
      startOverLink(),
    ]);
  }

  async function verify(code, submit, errors) {
    var value = code.input.value.replace(/\D/g, '');
    errors.show();
    if (!/^\d{6}$/.test(value)) {
      code.setError('Escribe los 6 dígitos del código.');
      code.input.focus();
      return;
    }
    if (submit.disabled) return;
    ui.setBusy(submit, true);
    try {
      var res = await api.post('/api/auth/2fa/verify', { code: value });
      if (res.next === 'done') goToApp();
      else showDevicePending();
    } catch (err) {
      ui.setBusy(submit, false);
      if (handleFlowError(err)) return;
      if (err.status === 429) errors.show('warn', err.message);
      else code.setError(err.message || 'El código no es correcto.');
      code.input.value = '';
      code.input.focus();
    }
  }

  /* ---- Paso 3: equipo pendiente de aprobación ---------------------------- */
  function showDevicePending() {
    setStep(3);
    var isPhone = /Android|iPhone|iPad|Mobile/.test(navigator.userAgent);
    var status = h('p', { class: 'polling', role: 'status', aria: { live: 'polite' } });
    var check = ui.button('Revisar ahora', { variant: 'secondary', icon: 'refresh', block: true });

    function setStatus(text, spinning) {
      ui.clear(status);
      if (spinning) status.appendChild(h('span', { class: 'spinner', aria: { hidden: 'true' } }));
      status.appendChild(h('span', { text: text }));
    }

    async function tick(manual) {
      if (poll.inFlight) return;
      if (Date.now() - poll.startedAt > POLL_MAX_MS) { expired(); return; }
      poll.inFlight = true;
      if (manual) ui.setBusy(check, true);
      try {
        var res = await api.post('/api/auth/device/continue', {});
        if (res.next === 'done') { goToApp(); return; }
        setStatus('Todavía pendiente. Última revisión: ' + ui.formatTime(new Date()) + '. Seguimos revisando cada 10 segundos.', true);
      } catch (err) {
        if (handleFlowError(err)) return;
        setStatus(err.message + ' Volvemos a intentar en 10 segundos.', false);
      } finally {
        poll.inFlight = false;
        if (manual) ui.setBusy(check, false);
      }
    }

    function expired() {
      stopPolling();
      render([
        head('La solicitud venció', 'Pasaron 30 minutos sin aprobación. Vuelve a iniciar sesión cuando gerencia esté disponible.', 'clock', 'warn'),
        ui.button('Volver a iniciar sesión', { variant: 'primary', block: true, onClick: startOver }),
      ]);
    }

    check.addEventListener('click', function () { tick(true); });

    render([
      head('Gerencia debe aprobar este equipo', 'Por seguridad, cada celular o computador nuevo necesita aprobación antes de entrar a la plataforma.', 'shieldCheck'),
      h('div', { class: 'device-box' },
        h('div', { class: 'device-box__icon' }, ui.icon(isPhone ? 'phone' : 'laptop')),
        h('div', null,
          h('span', { class: 'device-box__name', text: ui.deviceLabel() }),
          h('span', { class: 'device-box__meta', text: 'Solicitud enviada hoy, ' + ui.formatTime(new Date()) }))),
      h('p', { class: 'text-sm', text: 'Avísale a gerencia que estás entrando desde este equipo. Apenas lo aprueben, esta pantalla entra sola. Puedes dejarla abierta.' }),
      status,
      check,
      startOverLink('Cancelar y salir'),
    ]);
    setStatus('Esperando aprobación. Revisamos cada 10 segundos.', true);

    poll.startedAt = Date.now();
    poll.timer = setInterval(function () { tick(false); }, POLL_EVERY_MS);
    var onVisible = function () { if (document.visibilityState === 'visible') tick(false); };
    document.addEventListener('visibilitychange', onVisible);
    poll.stop = function () { document.removeEventListener('visibilitychange', onVisible); };
  }

  function stopPolling() {
    if (poll.timer) clearInterval(poll.timer);
    poll.timer = null;
    if (poll.stop) poll.stop();
    poll.stop = null;
  }

  /* ---- Equipo bloqueado -------------------------------------------------- */
  function showBlocked(message) {
    setStep(3, { blocked: true });
    render([
      head('Este equipo está bloqueado', message || 'Gerencia bloqueó el acceso desde este equipo.', 'ban', 'danger'),
      h('p', { class: 'text-sm text-soft', text: 'Desde otro equipo que ya esté aprobado sí puedes entrar.' }),
      ui.button('Volver al inicio', { variant: 'secondary', block: true, onClick: function () { showPassword(); } }),
    ]);
  }

  /* ---- Retomar el paso según la sesión ----------------------------------- */
  async function resume(message) {
    var s;
    try {
      s = await api.get('/api/auth/session');
    } catch (err) {
      showPassword({ kind: 'danger', text: err.message });
      return;
    }
    if (!s || !s.stage) { showPassword(message); return; }
    if (s.stage === 'full') { window.location.replace('/app'); return; }
    if (s.next === 'device_pending') showDevicePending();
    else if (s.next === 'setup_2fa') showSetup();
    else showVerify(message);
  }

  function readReason() {
    var params = new URLSearchParams(window.location.search);
    var motivo = params.get('motivo');
    if (motivo !== null) {
      try { window.history.replaceState(null, '', '/login'); } catch (_) { /* nada */ }
    }
    return motivo && REASONS[motivo] ? REASONS[motivo] : null;
  }

  function init() {
    stepEl = document.getElementById('step');
    stepsEl = document.getElementById('steps');
    api.configure({ redirectOnAuthError: false });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () { return null; });
    }
    resume(readReason());
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
