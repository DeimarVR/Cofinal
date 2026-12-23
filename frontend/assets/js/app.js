/*
 * Cofinal · app.js
 * Estructura del panel: sesión, menú según permisos, enrutador por hash,
 * cinta de modo simulado y cierre por inactividad. Expone window.cofinal.
 *
 * Una vista se registra así (ver docs/FRONTEND.md):
 *
 *   cofinal.register('contactos', {
 *     title: 'Contactos',
 *     icon: 'users',
 *     permission: 'contacts.view_own',     // opcional; por defecto el de la ruta
 *     nav: true,
 *     render: async function (container, params, ctx) { ... },
 *     destroy: function () { ... },
 *   });
 *
 * params = { id, segments, query, path }   (#/contactos/123?x=1 → id '123', query { x: '1' })
 * ctx    = { session, user, can, signal, setTitle, setBack, setActions, navigate, isActive }
 */
(function () {
  'use strict';

  var h = ui.h;

  // Catálogo fijo de secciones: el menú existe aunque la vista aún no haya llegado.
  var ROUTES = [
    { id: 'inicio', label: 'Inicio', icon: 'home', permission: 'dashboard.view' },
    { id: 'contactos', label: 'Contactos', icon: 'users', permission: 'contacts.view_own' },
    { id: 'chats', label: 'Chats', icon: 'chat', permission: 'chats.reply' },
    { id: 'campanas', label: 'Campañas', icon: 'megaphone', permission: 'campaigns.view' },
    { id: 'embajadores', label: 'Embajadores', icon: 'mapPin', permission: 'ambassadors.view' },
    { id: 'historial', label: 'Historial', icon: 'history', permission: 'messages.view_own' },
    { id: 'usuarios', label: 'Usuarios', icon: 'shieldUser', permission: 'users.view' },
    { id: 'configuracion', label: 'Configuración', icon: 'sliders', permission: 'settings.view' },
    { id: 'registro', label: 'Registro', icon: 'scroll', permission: 'audit.view' },
    { id: 'simulador', label: 'Simulador', icon: 'flask', permission: 'simulator.use', simulatedOnly: true },
    { id: 'perfil', label: 'Perfil', icon: 'user', permission: null },
  ];
  // Orden para la barra inferior del celular: se toman las 4 primeras permitidas.
  var BOTTOM_PRIORITY = ['inicio', 'chats', 'contactos', 'campanas', 'historial'];

  var IDLE_WARN_MS = 2 * 60 * 1000;
  var KEEPALIVE_MS = 5 * 60 * 1000;
  var LAST_ACTIVE_KEY = 'cofinal.lastActive';

  var session = null;
  var views = {};
  var badges = {};
  var els = {};
  var current = { id: null, view: null, controller: null };
  var routeToken = 0;
  var started = false;
  var firstRoute = true;
  var moreSheet = null;

  /* ---- Permisos ----------------------------------------------------------- */
  function can(permission) {
    if (!permission) return true;
    var perms = (session && session.user && session.user.permissions) || [];
    if (Array.isArray(permission)) return permission.some(function (p) { return perms.indexOf(p) >= 0; });
    return perms.indexOf(permission) >= 0;
  }

  function findRoute(id) {
    for (var i = 0; i < ROUTES.length; i++) if (ROUTES[i].id === id) return ROUTES[i];
    if (views[id]) return { id: id, label: views[id].title || id, icon: views[id].icon || 'info', permission: views[id].permission || null, extra: true };
    return null;
  }

  function routeAllowed(route) {
    if (!route) return false;
    var view = views[route.id];
    var perm = view && view.permission !== undefined ? view.permission : route.permission;
    if (route.simulatedOnly && session && session.whatsappMode !== 'simulado') return false;
    return can(perm);
  }

  function navRoutes() {
    var list = ROUTES.filter(function (r) {
      var view = views[r.id];
      if (view && view.nav === false) return false;
      return routeAllowed(r);
    });
    Object.keys(views).forEach(function (id) {
      if (!ROUTES.some(function (r) { return r.id === id; }) && views[id].nav) {
        var r = findRoute(id);
        if (routeAllowed(r)) list.splice(list.length - 1, 0, r);
      }
    });
    return list;
  }

  function defaultRoute() {
    var list = navRoutes();
    return list.length ? list[0].id : 'perfil';
  }

  function labelOf(route) {
    var view = views[route.id];
    return (view && view.title) || route.label;
  }
  function iconOf(route) {
    var view = views[route.id];
    return (view && view.icon) || route.icon;
  }

  /* ---- Menú --------------------------------------------------------------- */
  function countEl(id) {
    var n = badges[id] || 0;
    var el = h('span', { class: 'count', dataset: { badge: id }, hidden: !n, aria: { hidden: 'true' } });
    if (n) el.textContent = n > 99 ? '99+' : String(n);
    return el;
  }

  function srCount(id) {
    var n = badges[id] || 0;
    return h('span', { class: 'sr-only', dataset: { badgeSr: id }, text: n ? ' (' + n + ' pendientes)' : '' });
  }

  function buildNav() {
    var routes = navRoutes();
    ui.clear(els.navSide);
    routes.forEach(function (r, i) {
      if (r.id === 'perfil' && i > 0) return; // Perfil va abajo, junto al usuario.
      els.navSide.appendChild(h('li', null,
        h('a', { class: 'nav__link', href: '#/' + r.id, dataset: { route: r.id } },
          ui.icon(iconOf(r)),
          h('span', { class: 'nav__label', text: labelOf(r) }),
          srCount(r.id),
          countEl(r.id))));
    });

    // Pie del menú lateral: usuario y salir.
    ui.clear(els.sidebarFoot);
    var user = session.user;
    els.sidebarFoot.appendChild(h('a', { class: 'user-chip', href: '#/perfil', dataset: { route: 'perfil' } },
      ui.avatar(user.fullName),
      h('span', { class: 'grow' },
        h('span', { class: 'user-chip__name', text: user.fullName }),
        h('span', { class: 'user-chip__role', text: user.roleLabel || ui.labels.role[user.role] || user.role }))));
    els.sidebarFoot.appendChild(ui.button('Cerrar sesión', { variant: 'ghost', icon: 'logout', className: 'sidebar__logout', onClick: confirmLogout }));

    // Barra inferior: 4 principales + «Más».
    ui.clear(els.navBottom);
    var main = [];
    BOTTOM_PRIORITY.forEach(function (id) {
      var r = routes.find(function (x) { return x.id === id; });
      if (r && main.length < 4) main.push(r);
    });
    var rest = routes.filter(function (r) { return main.indexOf(r) < 0; });
    if (rest.length === 1) { main.push(rest[0]); rest = []; }
    main.forEach(function (r) {
      els.navBottom.appendChild(h('li', null,
        h('a', { class: 'tabbar-btn', href: '#/' + r.id, dataset: { route: r.id } },
          h('span', { class: 'tabbar-btn__icon' }, ui.icon(iconOf(r)), countEl(r.id)),
          h('span', { class: 'tabbar-btn__label', text: labelOf(r) }),
          srCount(r.id))));
    });
    els.moreRoutes = rest;
    if (rest.length) {
      els.moreBtn = h('button', { type: 'button', class: 'tabbar-btn', aria: { haspopup: 'dialog' }, onClick: openMore },
        h('span', { class: 'tabbar-btn__icon' }, ui.icon('more'), h('span', { class: 'dot', hidden: true, aria: { hidden: 'true' } })),
        h('span', { class: 'tabbar-btn__label', text: 'Más' }));
      els.navBottom.appendChild(h('li', null, els.moreBtn));
    } else {
      els.moreBtn = null;
    }
    syncMoreDot();
    markActive(current.id);
  }

  function openMore() {
    var grid = h('ul', { class: 'more-grid', role: 'list' });
    els.moreRoutes.forEach(function (r) {
      grid.appendChild(h('li', null,
        h('a', {
          class: 'more-link',
          href: '#/' + r.id,
          aria: { current: r.id === current.id ? 'page' : null },
          onClick: function () { if (moreSheet) moreSheet.close(null); },
        }, ui.icon(iconOf(r)), h('span', { text: labelOf(r) }), srCount(r.id), countEl(r.id))));
    });
    var user = session.user;
    var foot = h('div', { class: 'more-foot' },
      h('div', { class: 'person' }, ui.avatar(user.fullName),
        h('span', { class: 'person__text' },
          h('span', { class: 'person__name', text: user.fullName }),
          h('span', { class: 'person__mail', text: user.email }))),
      ui.button('Cerrar sesión', { variant: 'secondary', icon: 'logout', block: true, onClick: function () { moreSheet.close(null); confirmLogout(); } }));
    moreSheet = ui.modal({ title: 'Más opciones', content: [grid, foot], className: 'dialog--more' });
    moreSheet.body.style.padding = '0';
    moreSheet.closed.then(function () { moreSheet = null; });
  }

  function markActive(id) {
    var links = document.querySelectorAll('[data-route]');
    Array.prototype.forEach.call(links, function (a) {
      if (a.getAttribute('data-route') === id) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (els.moreBtn) {
      var inMore = els.moreRoutes.some(function (r) { return r.id === id; });
      if (inMore) els.moreBtn.setAttribute('aria-current', 'page');
      else els.moreBtn.removeAttribute('aria-current');
    }
  }

  function syncMoreDot() {
    if (!els.moreBtn) return;
    var any = els.moreRoutes.some(function (r) { return (badges[r.id] || 0) > 0; });
    els.moreBtn.querySelector('.dot').hidden = !any;
  }

  /** setBadge(idRuta, número): contador en el menú (0 lo oculta). */
  function setBadge(id, n) {
    var value = Math.max(0, Number(n) || 0);
    badges[id] = value;
    Array.prototype.forEach.call(document.querySelectorAll('[data-badge="' + id + '"]'), function (el) {
      el.hidden = !value;
      el.textContent = value ? (value > 99 ? '99+' : String(value)) : '';
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-badge-sr="' + id + '"]'), function (el) {
      el.textContent = value ? ' (' + value + ' pendientes)' : '';
    });
    syncMoreDot();
  }

  /* ---- Encabezado ---------------------------------------------------------- */
  function setTitle(text) {
    els.title.textContent = text || 'Cofinal';
    document.title = (text ? text + ' · ' : '') + 'Cofinal';
  }
  function setBack(href) {
    if (href) {
      els.back.setAttribute('href', href);
      els.back.hidden = false;
      els.mark.hidden = true;
    } else {
      els.back.hidden = true;
      els.mark.hidden = false;
    }
  }
  function setActions(nodes) {
    ui.clear(els.actions);
    ui.append(els.actions, nodes);
  }

  /* ---- Enrutador ------------------------------------------------------------ */
  function parseHash() {
    var raw = window.location.hash.replace(/^#\/?/, '');
    var qIndex = raw.indexOf('?');
    var pathPart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
    var queryPart = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
    var segments = pathPart.split('/').filter(Boolean).map(function (s) {
      try { return decodeURIComponent(s); } catch (_) { return s; }
    });
    var query = {};
    new URLSearchParams(queryPart).forEach(function (v, k) { query[k] = v; });
    return {
      id: segments[0] || null,
      params: { id: segments[1] || null, segments: segments.slice(1), query: query, path: raw },
    };
  }

  function navigate(path, opts) {
    var target = path.charAt(0) === '#' ? path : '#/' + path.replace(/^\//, '');
    if (opts && opts.replace) {
      window.history.replaceState(null, '', target);
      route();
    } else if (window.location.hash === target) {
      route();
    } else {
      window.location.hash = target;
    }
  }

  function teardown() {
    if (current.controller) current.controller.abort();
    if (current.view && typeof current.view.destroy === 'function') {
      try { current.view.destroy(); } catch (err) { console.error('[panel] error al cerrar la vista', current.id, err); }
    }
    current = { id: null, view: null, controller: null };
  }

  function stateNode(kind, route) {
    var label = route ? labelOf(route) : '';
    if (kind === 'construccion') {
      return ui.empty({
        icon: 'cone',
        title: 'Esta sección está en construcción',
        message: 'Muy pronto vas a poder usar ' + label + ' desde aquí. Mientras tanto, sigue con lo demás.',
        action: { label: 'Ir al inicio', href: '#/' + defaultRoute(), variant: 'secondary' },
      });
    }
    if (kind === 'sin-acceso') {
      var simOnly = route && route.simulatedOnly && session.whatsappMode !== 'simulado';
      return ui.empty({
        icon: 'lock',
        tone: 'warn',
        title: simOnly ? 'Solo disponible en modo simulado' : 'No tienes acceso a esta sección',
        message: simOnly ? 'La plataforma está conectada a WhatsApp real, así que el simulador está apagado.' : 'Si la necesitas para tu trabajo, pídele acceso a gerencia.',
        action: { label: 'Ir al inicio', href: '#/' + defaultRoute(), variant: 'secondary' },
      });
    }
    return ui.empty({
      icon: 'search',
      title: 'Esta página no existe',
      message: 'Puede que el enlace esté incompleto o que la sección haya cambiado de lugar.',
      action: { label: 'Ir al inicio', href: '#/' + defaultRoute(), variant: 'secondary' },
    });
  }

  async function route() {
    if (!started) return;
    var parsed = parseHash();
    if (!parsed.id) {
      window.history.replaceState(null, '', '#/' + defaultRoute());
      parsed = parseHash();
    }
    var token = ++routeToken;
    teardown();
    if (moreSheet) moreSheet.close(null);

    var r = findRoute(parsed.id);
    current = { id: r ? r.id : null, view: null, controller: null };
    var container = els.view;
    ui.clear(container);
    container.className = 'view view--' + (r ? r.id : 'desconocida');
    setActions(null);
    setBack(null);
    markActive(r ? r.id : null);
    window.scrollTo(0, 0);

    if (!r) {
      setTitle('No encontrada');
      container.appendChild(stateNode('404'));
    } else if (!routeAllowed(r)) {
      setTitle(labelOf(r));
      container.appendChild(stateNode('sin-acceso', r));
    } else if (!views[r.id] || typeof views[r.id].render !== 'function') {
      setTitle(labelOf(r));
      container.appendChild(stateNode('construccion', r));
    } else {
      var view = views[r.id];
      var controller = new AbortController();
      current = { id: r.id, view: view, controller: controller };
      setTitle(labelOf(r));
      var ctx = {
        session: session,
        user: session.user,
        can: can,
        signal: controller.signal,
        setTitle: function (t) { if (token === routeToken) setTitle(t); },
        setBack: function (href) { if (token === routeToken) setBack(href); },
        setActions: function (nodes) { if (token === routeToken) setActions(nodes); },
        navigate: navigate,
        isActive: function () { return token === routeToken; },
      };
      try {
        await view.render(container, parsed.params, ctx);
      } catch (err) {
        if (token !== routeToken || (err && err.handled)) return;
        console.error('[panel] la vista falló', r.id, err);
        ui.clear(container);
        container.appendChild(ui.errorState(err && err.name === 'ApiError' ? err : { message: 'Esta pantalla tuvo un problema al abrir. Intenta de nuevo.' }, function () { route(); }));
      }
    }
    if (!firstRoute && token === routeToken) els.title.focus({ preventScroll: true });
    firstRoute = false;
  }

  /** register(id, definición). Ver el encabezado de este archivo. */
  function register(id, def) {
    if (!id || !def || typeof def.render !== 'function') {
      console.error('[panel] cofinal.register necesita un id y render()', id);
      return;
    }
    views[id] = def;
    if (started) {
      buildNav();
      if (parseHash().id === id) route();
    }
  }

  /* ---- Sesión y salida ------------------------------------------------------ */
  async function refreshSession() {
    var s = await api.get('/api/auth/session');
    if (s && s.stage === 'full') {
      session = s;
      cofinal.session = s;
      cofinal.user = s.user;
    }
    return s;
  }

  async function logout(reason) {
    stopIdle();
    try { await api.post('/api/auth/logout', {}); } catch (_) { /* igual salimos */ }
    try { window.localStorage.removeItem(LAST_ACTIVE_KEY); } catch (_) { /* nada */ }
    window.location.replace('/login?motivo=' + encodeURIComponent(reason || 'salida'));
  }

  async function confirmLogout() {
    var ok = await ui.confirm({
      title: '¿Cerrar sesión?',
      message: 'Para volver a entrar necesitarás tu contraseña y el código de tu aplicación de autenticación.',
      confirmText: 'Cerrar sesión',
      icon: 'logout',
    });
    if (ok) logout('salida');
  }

  /* ---- Inactividad ------------------------------------------------------------ */
  var idle = { last: Date.now(), timer: null, warn: null, countdown: null, limit: 45 * 60000, keepAliveBusy: false };

  function storedActive() {
    try { return Number(window.localStorage.getItem(LAST_ACTIVE_KEY)) || 0; } catch (_) { return 0; }
  }
  function lastActive() { return Math.max(idle.last, storedActive()); }

  function markActivity() {
    if (idle.warn) return; // con el aviso abierto se decide con los botones
    var now = Date.now();
    if (now - idle.last < 1000) return;
    idle.last = now;
    try { window.localStorage.setItem(LAST_ACTIVE_KEY, String(now)); } catch (_) { /* nada */ }
    keepAlive();
  }

  function keepAlive() {
    if (idle.keepAliveBusy || Date.now() - api.lastRequestAt() < KEEPALIVE_MS) return;
    idle.keepAliveBusy = true;
    api.get('/api/auth/session').catch(function () { return null; }).then(function () { idle.keepAliveBusy = false; });
  }

  function checkIdle() {
    var idleFor = Date.now() - lastActive();
    if (idleFor >= idle.limit) { logout('inactividad'); return; }
    if (idleFor >= idle.limit - IDLE_WARN_MS) {
      if (!idle.warn) showIdleWarning();
    } else if (idle.warn) {
      // Hubo actividad en otra pestaña.
      idle.warn.close('otra');
    }
  }

  function showIdleWarning() {
    var timeLeft = h('strong', { class: 'num' });
    function update() {
      var left = Math.max(0, idle.limit - (Date.now() - lastActive()));
      var m = Math.floor(left / 60000);
      var s = Math.floor((left % 60000) / 1000);
      timeLeft.textContent = m + ':' + (s < 10 ? '0' : '') + s;
      if (left <= 0) logout('inactividad');
    }
    update();
    idle.countdown = setInterval(update, 1000);
    idle.warn = ui.modal({
      title: '¿Sigues ahí?',
      icon: 'clock',
      tone: 'warn',
      size: 'sm',
      content: h('div', { class: 'stack stack--sm' },
        h('p', null, 'Por seguridad, tu sesión se cierra tras ' + Math.round(idle.limit / 60000) + ' minutos sin actividad. Se cerrará en ', timeLeft, '.'),
        h('p', { class: 'text-sm', text: 'Lo que no hayas guardado se perderá.' })),
      actions: [
        { label: 'Cerrar sesión', variant: 'secondary', value: 'salir' },
        { label: 'Seguir conectado', variant: 'primary', submit: true, value: 'seguir' },
      ],
    });
    idle.warn.closed.then(function (choice) {
      clearInterval(idle.countdown);
      idle.warn = null;
      if (choice === 'salir') { logout('salida'); return; }
      if (choice === 'otra') return;
      idle.last = Date.now();
      try { window.localStorage.setItem(LAST_ACTIVE_KEY, String(idle.last)); } catch (_) { /* nada */ }
      api.get('/api/auth/session').catch(function (err) { ui.showError(err); });
    });
  }

  function startIdle() {
    idle.limit = Math.max(5, Number(session.idleMinutes) || 45) * 60000;
    idle.last = Date.now();
    try { window.localStorage.setItem(LAST_ACTIVE_KEY, String(idle.last)); } catch (_) { /* nada */ }
    ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(function (ev) {
      window.addEventListener(ev, markActivity, { passive: true, capture: true });
    });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') checkIdle(); });
    idle.timer = setInterval(checkIdle, 10000);
  }

  function stopIdle() {
    clearInterval(idle.timer);
    clearInterval(idle.countdown);
  }

  /* ---- Cambio de contraseña obligatorio ---------------------------------------- */
  function showPasswordGate() {
    teardown();
    els.shell.hidden = true;
    els.boot.hidden = true;
    document.body.classList.remove('has-bottombar');
    var gate = els.gate;
    ui.clear(gate);
    gate.hidden = false;
    document.title = 'Cambia tu contraseña · Cofinal';
    var formHost = h('div');
    gate.appendChild(h('main', { class: 'gate', id: 'main', tabindex: '-1' },
      h('div', { class: 'brand' }, h('img', { class: 'brand__logo', src: '/assets/img/logo-cofinal.png', alt: 'Cofinal', width: 180, height: 43 }), h('span', { class: 'brand__sub', text: 'Plataforma WhatsApp' })),
      h('section', { class: 'card gate__card stack', aria: { labelledby: 'gate-title' } },
        h('div', { class: 'stack stack--sm' },
          h('h1', { id: 'gate-title', text: 'Cambia tu contraseña' }),
          h('p', { class: 'text-soft', text: 'Estás entrando con una contraseña temporal. Antes de seguir, elige una nueva que solo tú conozcas.' })),
        formHost),
      ui.button('Cerrar sesión', { variant: 'ghost', icon: 'logout', onClick: function () { logout('salida'); } })));
    if (window.cofinal.passwordForm) {
      formHost.appendChild(window.cofinal.passwordForm({
        forced: true,
        onDone: async function () {
          ui.toast('Contraseña cambiada. Ya puedes usar el panel.', 'ok');
          // El servidor guarda el usuario en memoria unos segundos: se reintenta
          // hasta que la sesión ya no pida el cambio (máx. ~20 s).
          for (var i = 0; i < 8; i++) {
            try { await refreshSession(); } catch (_) { /* se reintenta */ }
            if (session && session.user && !session.user.mustChangePassword) break;
            await new Promise(function (r) { setTimeout(r, 1500); });
          }
          ui.clear(gate);
          gate.hidden = true;
          if (session && session.user && !session.user.mustChangePassword) startShell();
          else window.location.reload();
        },
      }));
    } else {
      formHost.appendChild(ui.errorState({ message: 'No se pudo cargar el formulario. Recarga la página.' }, function () { window.location.reload(); }));
    }
    var firstInput = gate.querySelector('input');
    if (firstInput) setTimeout(function () { firstInput.focus(); }, 50);
  }

  /* ---- Arranque ------------------------------------------------------------------- */
  function startShell() {
    els.boot.hidden = true;
    els.gate.hidden = true;
    els.shell.hidden = false;
    document.body.classList.add('has-bottombar');
    els.simTape.hidden = session.whatsappMode !== 'simulado';
    buildNav();
    if (!started) {
      started = true;
      window.addEventListener('hashchange', route);
      startIdle();
      window.addEventListener('scroll', function () {
        els.topbar.classList.toggle('is-scrolled', window.scrollY > 4);
      }, { passive: true });
      window.addEventListener('offline', function () { ui.toast('Sin conexión. Lo que hagas no se guardará hasta que vuelva el internet.', 'warn'); });
      window.addEventListener('online', function () { ui.toast('Conexión restablecida.', 'ok'); });
    }
    route();
  }

  function bootError(err) {
    var msg = document.getElementById('boot-msg');
    ui.clear(msg);
    msg.appendChild(document.createTextNode((err && err.message) || 'No se pudo abrir el panel.'));
    msg.appendChild(h('br'));
    msg.appendChild(ui.button('Reintentar', { variant: 'secondary', icon: 'refresh', size: 'sm', onClick: function () { window.location.reload(); } }));
  }

  async function boot() {
    await new Promise(function (resolve) {
      if (document.readyState !== 'loading') resolve();
      else document.addEventListener('DOMContentLoaded', resolve);
    }).then(function () { return null; });
    els = {
      boot: document.getElementById('boot'),
      shell: document.getElementById('shell'),
      gate: document.getElementById('gate'),
      view: document.getElementById('view'),
      title: document.getElementById('page-title'),
      actions: document.getElementById('page-actions'),
      back: document.getElementById('page-back'),
      mark: document.getElementById('topbar-mark'),
      navSide: document.getElementById('nav-side'),
      navBottom: document.getElementById('nav-bottom'),
      sidebarFoot: document.getElementById('sidebar-foot'),
      simTape: document.getElementById('sim-tape'),
      topbar: document.getElementById('topbar'),
    };
    api.configure({ onMustChangePassword: function () { showPasswordGate(); } });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () { return null; });
    }
    var s;
    try {
      s = await api.get('/api/auth/session');
    } catch (err) {
      if (!err.handled) bootError(err);
      return;
    }
    if (!s || s.stage !== 'full' || !s.user) {
      window.location.replace('/login');
      return;
    }
    await domReady;
    session = s;
    cofinal.session = s;
    cofinal.user = s.user;
    if (s.user.mustChangePassword) showPasswordGate();
    else startShell();
  }

  var cofinal = window.cofinal = {
    register: register,
    navigate: navigate,
    can: can,
    setBadge: setBadge,
    refreshSession: refreshSession,
    logout: logout,
    confirmLogout: confirmLogout,
    routes: ROUTES,
    session: null,
    user: null,
  };

  // Las vistas se cargan con defer después de este archivo: se pide la sesión
  // de una vez, pero el panel arranca cuando todas ya se registraron.
  var domReady = new Promise(function (resolve) {
    if (document.readyState === 'complete') resolve();
    else {
      document.addEventListener('DOMContentLoaded', resolve);
      window.addEventListener('load', resolve);
    }
  });
  boot();
})();
