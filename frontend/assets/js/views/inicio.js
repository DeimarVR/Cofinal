/*
 * Cofinal · views/inicio.js
 * Tablero (GET /api/dashboard, contrato 5.1).
 * Gerencia: pendientes, envíos de hoy frente al límite de Meta, embudo,
 * campañas en curso, cuenta de WhatsApp y asesores.
 * Asesor: chats sin leer, sus leads recientes y su embudo.
 */
(function () {
  'use strict';

  var h = ui.h;
  var REFRESH_MS = 60000;
  var timer = null;

  var STAGES = [
    { key: 'base', label: 'Base' },
    { key: 'lead', label: 'Lead' },
    { key: 'prospecto', label: 'Prospecto' },
    { key: 'aprobado', label: 'Aprobado' },
    { key: 'descartado', label: 'Descartado', separate: true },
  ];

  function plural(n, one, many) {
    return ui.formatNumber(n) + ' ' + (Number(n) === 1 ? one : many);
  }

  function countOf(value) {
    if (Array.isArray(value)) return value.length;
    return Number(value) || 0;
  }

  function firstName(name) {
    return String(name || '').trim().split(/\s+/)[0] || '';
  }

  /** Calidad que informa Meta (GREEN/YELLOW/RED u otros nombres). */
  function quality(q) {
    var v = String(q || '').toLowerCase();
    if (['green', 'verde', 'high', 'alta'].indexOf(v) >= 0) {
      return { key: 'green', label: 'Buena', tone: 'ok', text: 'Meta califica bien tus mensajes. Sigue escribiendo solo a quien autorizó.' };
    }
    if (['yellow', 'amarilla', 'medium', 'media'].indexOf(v) >= 0) {
      return { key: 'yellow', label: 'Media', tone: 'warn', text: 'Algunas personas están bloqueando o reportando. Revisa a quién le llegan las campañas.' };
    }
    if (['red', 'roja', 'low', 'baja'].indexOf(v) >= 0) {
      return { key: 'red', label: 'Baja', tone: 'danger', text: 'Meta puede limitar el número. Las campañas se pausan solas hasta que mejore.' };
    }
    return { key: null, label: 'Sin datos', tone: 'neutral', text: 'Meta todavía no ha informado la calidad del número.' };
  }

  function tierText(tier) {
    if (!tier) return 'Sin datos';
    var t = String(tier).toUpperCase();
    if (t.indexOf('UNLIMITED') >= 0) return 'Sin límite';
    var m = t.match(/(\d+)\s*(K)?/);
    if (m) return ui.formatNumber(Number(m[1]) * (m[2] ? 1000 : 1)) + ' personas nuevas al día';
    return String(tier);
  }

  function qualityLights(q) {
    return h('span', { class: 'quality__lights', aria: { hidden: 'true' } },
      ['green', 'yellow', 'red'].map(function (k) {
        return h('span', { class: ['quality__light', 'is-' + k, q.key === k ? 'is-on' : null] });
      }));
  }

  function callout(opts) {
    return h('a', { class: ['callout', opts.tone ? 'callout--' + opts.tone : null], href: opts.href },
      h('span', { class: 'callout__icon' }, ui.icon(opts.icon)),
      h('span', { class: 'callout__text' },
        h('span', { class: 'callout__title', text: opts.title }),
        opts.meta ? h('span', { class: 'callout__meta', text: opts.meta }) : null),
      ui.icon('chevronRight'));
  }

  function cardHead(title, sub, extra) {
    return h('div', { class: 'card__head card__head--stack' },
      h('div', { class: 'card__head-row' }, h('h2', { class: 'card__title', text: title }), extra || null),
      sub ? h('p', { class: 'card__sub', text: sub }) : null);
  }

  function funnelCard(funnel, title, sub, own) {
    var f = funnel || {};
    var total = STAGES.reduce(function (acc, s) { return acc + (Number(f[s.key]) || 0); }, 0);
    var body = total
      ? ui.funnel(STAGES.map(function (s) { return { key: s.key, label: s.label, value: f[s.key] || 0, separate: s.separate }; }), { rates: true })
      : own
        ? ui.empty({ icon: 'users', compact: true, title: 'Aún no tienes clientes', message: 'Cuando te asignen clientes, aquí ves en qué etapa va cada uno.' })
        : ui.empty({ icon: 'users', compact: true, title: 'Aún no hay contactos', message: 'Cuando importes la base o lleguen clientes por WhatsApp, aquí ves cómo avanzan.' });
    return h('section', { class: 'card', aria: { label: title } }, cardHead(title, sub), body);
  }

  /* ---- Gerencia ----------------------------------------------------------- */
  function sendingCard(today, canSettings) {
    var t = today || {};
    var limit = Number(t.dailyLimit) || 0;
    var margin = Number(t.dailyMargin) || 0;
    var used = Number(t.businessInitiated24h) || 0;
    var free = Math.max(0, limit - used);
    var pct = limit ? used / limit : 0;
    var tone = pct >= 1 ? 'danger' : used >= limit - margin ? 'warn' : null;

    var big = h('div', { class: 'sending__head' },
      h('div', null,
        h('div', { class: 'sending__big' },
          h('span', { class: 'sending__num', text: ui.formatNumber(used) }),
          h('span', { class: 'sending__of', text: 'de ' + ui.formatNumber(limit) })),
        h('p', { class: 'text-sm text-soft', text: 'personas nuevas contactadas en las últimas 24 horas' })),
      tone === 'danger'
        ? ui.badge('Límite de Meta alcanzado', 'danger')
        : tone === 'warn' ? ui.badge('Usando el margen', 'warn') : ui.badge('Quedan ' + ui.formatNumber(free), 'ok'));

    var bar = ui.progress({
      value: used,
      max: limit,
      reserve: margin,
      size: 'lg',
      tone: tone,
      ariaLabel: 'Personas contactadas frente al límite diario de Meta',
      valueText: false,
    });

    var legend = h('div', { class: 'progress__legend' },
      h('span', { class: 'legend-key', text: 'Contactadas: ' + ui.formatNumber(used) }),
      h('span', { class: 'legend-key legend-key--reserve', text: 'Margen para asesores: ' + ui.formatNumber(margin) }));

    var stats = h('div', { class: 'grid grid--stats sending__stats' },
      ui.stat({ label: 'Enviados', value: Number(t.campaignSent) || 0, box: true }),
      ui.stat({ label: 'Entregados', value: Number(t.delivered) || 0, box: true }),
      ui.stat({ label: 'Leídos', value: Number(t.read) || 0, box: true }),
      ui.stat({ label: 'Respuestas', value: Number(t.replies) || 0, box: true }),
      ui.stat({ label: 'Leads nuevos', value: Number(t.newLeads) || 0, box: true }));

    return h('section', { class: 'card', aria: { label: 'Envíos de hoy' } },
      cardHead('Envíos de hoy', 'Meta limita cuántas personas distintas puede contactar la empresa primero en 24 horas.',
        canSettings ? h('a', { class: 'btn btn--ghost btn--sm', href: '#/configuracion' }, h('span', { class: 'btn__text', text: 'Ajustar límite' })) : null),
      big, h('div', { class: 'stack stack--sm' }, bar, legend), stats);
  }

  function campaignsCard(campaigns, canManage) {
    var list = (campaigns || []);
    var body;
    if (!list.length) {
      body = ui.empty({
        icon: 'megaphone',
        compact: true,
        title: 'Ninguna campaña enviando',
        message: 'Las campañas activas aparecen aquí con su avance del día.',
        action: canManage ? { label: 'Nueva campaña', icon: 'plus', href: '#/campanas/nueva', variant: 'secondary' } : null,
      });
    } else {
      body = h('ul', { class: 'rows', role: 'list' }, list.map(function (c) {
        var total = Number(c.total) || 0;
        var sent = Number(c.sent) || 0;
        return h('li', null, h('a', { class: 'row', href: '#/campanas/' + encodeURIComponent(c.id) },
          h('span', { class: 'row__main stack stack--sm' },
            h('span', { class: 'split' },
              h('span', { class: 'row__title', text: c.name }),
              ui.statusBadge('campaign', c.status, c.statusLabel)),
            ui.progress({
              value: sent,
              max: total,
              tone: c.status === 'pausada' ? 'warn' : 'ok',
              ariaLabel: 'Avance de ' + c.name,
              valueText: function (v, m) { return ui.formatNumber(v) + ' de ' + ui.formatNumber(m) + ' (' + ui.formatPercent(v, m) + ')'; },
            }),
            h('span', { class: 'row__meta meta-list' },
              h('span', { text: 'Hoy: ' + ui.formatNumber(c.sentToday || 0) + ' de ' + ui.formatNumber(c.dailyCap || 0) }),
              h('span', { text: 'Pendientes: ' + ui.formatNumber(c.pending || 0) }))),
          ui.icon('chevronRight', { className: 'row__chev' })));
      }));
    }
    return h('section', { class: 'card', aria: { label: 'Campañas en curso' } },
      cardHead('Campañas en curso', null, list.length ? h('a', { class: 'btn btn--ghost btn--sm', href: '#/campanas' }, h('span', { class: 'btn__text', text: 'Ver todas' })) : null),
      body);
  }

  function accountCard(account, mode) {
    var a = account || {};
    var q = quality(a.quality);
    var updated = a.updated_at || a.updatedAt;
    return h('section', { class: 'card', aria: { label: 'Cuenta de WhatsApp' } },
      cardHead('Cuenta de WhatsApp', null, mode === 'simulado' ? ui.badge('Simulado', 'warn') : ui.badge('Real', 'ok')),
      h('div', { class: 'stack' },
        h('div', { class: 'quality' }, qualityLights(q),
          h('div', null,
            h('span', { class: 'text-strong', text: 'Calidad: ' + q.label }),
            h('p', { class: 'text-sm text-soft', text: q.text }))),
        h('dl', { class: 'kv' },
          h('dt', { text: 'Nivel de envío' }), h('dd', { text: tierText(a.tier) }),
          h('dt', { text: 'Actualizado' }), h('dd', { text: updated ? ui.relativeTime(updated) : 'Sin datos' }))));
  }

  function advisorsCard(advisors) {
    var rows = advisors || [];
    var tbl = ui.table({
      caption: 'Asesores y sus resultados del mes',
      compact: true,
      columns: [
        {
          key: 'fullName', label: 'Asesor', primary: true, render: function (a) {
            return h('span', { class: 'person' }, ui.avatar(a.fullName, { size: 'sm' }),
              h('span', { class: 'person__text' },
                h('span', { class: 'person__name', text: a.fullName }),
                h('span', { class: 'person__mail', text: a.receivesLeads ? 'Recibe leads por turno' : 'No recibe leads' })));
          },
        },
        { key: 'openLeads', label: 'Abiertos', align: 'end', render: function (a) { return ui.formatNumber(a.openLeads || 0); } },
        { key: 'leadsMonth', label: 'Leads del mes', align: 'end', render: function (a) { return ui.formatNumber(a.leadsMonth || 0); } },
        { key: 'prospectosMonth', label: 'Prospectos', align: 'end', render: function (a) { return ui.formatNumber(a.prospectosMonth || 0); } },
        { key: 'aprobadosMonth', label: 'Aprobados', align: 'end', render: function (a) { return ui.formatNumber(a.aprobadosMonth || 0); } },
        {
          key: 'unread', label: 'Sin leer', align: 'end', render: function (a) {
            var n = Number(a.unread) || 0;
            return n ? ui.badge(ui.formatNumber(n), 'accent') : '0';
          },
        },
      ],
      rows: rows,
      empty: ui.empty({ icon: 'users', compact: true, title: 'No hay asesores activos', message: 'Crea usuarios con rol Asesor para repartir los leads.', action: { label: 'Ir a Usuarios', href: '#/usuarios', variant: 'secondary' } }),
    });
    return h('section', { class: 'card card--flush dash__wide', aria: { label: 'Asesores' } },
      cardHead('Asesores', 'Resultados de este mes.'), tbl);
  }

  function renderAdmin(root, data, ctx) {
    var callouts = h('div', { class: 'callouts' });
    var devices = countOf(data.devicesPending);
    var alerts = countOf(data.alertsOpen);
    if (devices && ctx.can('devices.manage')) {
      callouts.appendChild(callout({ tone: 'warn', icon: 'shieldCheck', href: '#/usuarios?tab=equipos', title: plural(devices, 'equipo espera aprobación', 'equipos esperan aprobación'), meta: 'Revisa quién está intentando entrar.' }));
    }
    if (alerts && ctx.can('alerts.view')) {
      callouts.appendChild(callout({ tone: 'danger', icon: 'bell', href: '#/registro?tab=alertas', title: plural(alerts, 'alerta abierta', 'alertas abiertas'), meta: 'Problemas que el sistema detectó.' }));
    }
    if (window.cofinal) {
      cofinal.setBadge('usuarios', ctx.can('devices.manage') ? devices : 0);
      cofinal.setBadge('registro', ctx.can('alerts.view') ? alerts : 0);
    }

    root.appendChild(callouts);
    if (!callouts.children.length) callouts.remove();
    root.appendChild(h('div', { class: 'dash' },
      sendingCard(data.today, ctx.can('settings.view')),
      funnelCard(data.funnel, 'Embudo de clientes', 'Todos los contactos según su etapa.'),
      campaignsCard(data.campaigns, ctx.can('campaigns.manage')),
      accountCard(data.whatsappAccount, data.whatsappMode || ctx.session.whatsappMode),
      advisorsCard(data.advisors)));
  }

  /* ---- Asesor --------------------------------------------------------------- */
  function renderAdvisor(root, data) {
    var unread = countOf(data.unreadChats);
    if (window.cofinal) cofinal.setBadge('chats', unread);
    root.appendChild(h('div', { class: 'callouts' }, unread
      ? callout({ tone: 'accent', icon: 'chat', href: '#/chats', title: unread === 1 ? 'Tienes 1 chat sin leer' : 'Tienes ' + ui.formatNumber(unread) + ' chats sin leer', meta: 'Responde pronto: la ventana de WhatsApp dura 24 horas.' })
      : callout({ icon: 'checkCircle', href: '#/chats', title: 'Estás al día con tus chats', meta: 'Abre Chats para ver tus conversaciones.' })));

    var leads = data.recentLeads || [];
    var leadsBody = leads.length
      ? h('ul', { class: 'rows', role: 'list' }, leads.map(function (c) {
        var meta = [c.city, c.creditType].filter(Boolean).join(', ');
        var when = c.lastInboundAt || c.createdAt;
        return h('li', null, h('a', { class: 'row', href: '#/contactos/' + encodeURIComponent(c.id) },
          ui.avatar(c.fullName || '?', { size: 'sm' }),
          h('span', { class: 'row__main' },
            h('span', { class: 'row__title', text: c.fullName || 'Sin nombre' }),
            h('span', { class: 'row__meta meta-list' }, meta ? h('span', { text: meta }) : null, h('span', { text: ui.relativeTime(when) }))),
          h('span', { class: 'row__end' }, ui.statusBadge('stage', c.stage, c.stageLabel)),
          ui.icon('chevronRight', { className: 'row__chev' })));
      }))
      : ui.empty({ icon: 'users', compact: true, title: 'Aún no tienes leads asignados', message: 'Cuando el bot termine con un cliente, te llega aquí por turno.' });

    root.appendChild(h('div', { class: 'dash' },
      h('section', { class: 'card', aria: { label: 'Mis leads recientes' } },
        cardHead('Mis leads recientes', 'Los últimos clientes que te asignaron.', h('a', { class: 'btn btn--ghost btn--sm', href: '#/contactos' }, h('span', { class: 'btn__text', text: 'Ver todos' }))),
        leadsBody),
      funnelCard(data.funnel, 'Mi embudo', 'Tus contactos según su etapa.', true)));
  }

  /* ---- Vista ----------------------------------------------------------------- */
  function render(container, params, ctx) {
    var user = ctx.user;
    var greeting = h('div', { class: 'greeting' },
      h('p', { class: 'greeting__hello', text: 'Hola, ' + firstName(user.fullName) }),
      h('p', { class: 'greeting__date', text: ui.formatLongDate(new Date()) }));
    var body = h('div', { class: 'stack' });
    var refresh = ui.button('Actualizar', { variant: 'secondary', icon: 'refresh', size: 'sm' });
    ctx.setActions(refresh);
    container.appendChild(greeting);
    container.appendChild(body);

    async function load(silent) {
      if (!silent) {
        ui.clear(body);
        body.appendChild(ui.skeleton({ kind: 'cards', count: 4 }));
      }
      try {
        var data = await api.get('/api/dashboard', { signal: ctx.signal });
        if (!ctx.isActive()) return;
        ui.clear(body);
        var isAdmin = data && (data.advisors || data.today || data.role === 'super_admin');
        if (isAdmin) renderAdmin(body, data, ctx);
        else renderAdvisor(body, data || {});
      } catch (err) {
        if (err.handled || !ctx.isActive()) return;
        if (silent) return; // en la actualización automática no se interrumpe lo que se ve
        ui.clear(body);
        body.appendChild(ui.errorState(err, function () { load(false); }));
      }
    }
    refresh.addEventListener('click', function () { ui.withBusy(refresh, function () { return load(true); }); });
    clearInterval(timer);
    timer = setInterval(function () { if (document.visibilityState === 'visible') load(true); }, REFRESH_MS);
    return load(false);
  }

  if (window.cofinal) {
    cofinal.register('inicio', {
      title: 'Inicio',
      icon: 'home',
      nav: true,
      render: render,
      destroy: function () { clearInterval(timer); timer = null; },
    });
  }
})();
