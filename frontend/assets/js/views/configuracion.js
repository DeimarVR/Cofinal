/*
 * Cofinal · views/configuracion.js
 * Ajustes generales (GET/PUT /api/admin/settings, contrato 5.1). Cada tarjeta
 * guarda solo sus llaves. Sin settings.manage todo queda en solo lectura.
 */
(function () {
  'use strict';

  var h = ui.h;
  var META_LIMITS_URL = 'https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits';
  var DAYS = [
    { value: 1, short: 'Lun', long: 'lunes' },
    { value: 2, short: 'Mar', long: 'martes' },
    { value: 3, short: 'Mié', long: 'miércoles' },
    { value: 4, short: 'Jue', long: 'jueves' },
    { value: 5, short: 'Vie', long: 'viernes' },
    { value: 6, short: 'Sáb', long: 'sábado' },
    { value: 0, short: 'Dom', long: 'domingo' },
  ];
  var PLACEHOLDERS = {
    nombre: 'nombre del cliente, si ya lo sabemos',
    asesor: 'nombre del asesor asignado',
    politica: 'enlace a la política de datos',
    horario: 'días y horas de atención, como «de lunes a sábado de 8:00 a. m. a 6:00 p. m.»',
    embajador: 'nombre del embajador que va a contactar al cliente',
    agencia: 'agencia del embajador',
    numero: 'celular del embajador',
    apertura: 'cuándo vuelve a abrir la agencia, como «mañana a las 8:00 a. m.»',
  };
  // Orden y explicación de cada texto del bot.
  var BOT_TEXTS = [
    { key: 'saludo', label: 'Saludo inicial', when: 'Primer mensaje cuando alguien escribe.' },
    { key: 'aviso_datos', label: 'Aviso de tratamiento de datos', when: 'Solo a quien escribe por primera vez por WhatsApp y solo si hay política configurada abajo.' },
    { key: 'pregunta_ciudad', label: 'Pregunta por la ciudad', when: 'Va con la lista de ciudades.' },
    { key: 'pregunta_credito', label: 'Pregunta qué le interesa', when: 'Va con los botones de «Qué le interesa» (Ahorro o Crédito).' },
    { key: 'pregunta_nombre', label: 'Pregunta por el nombre', when: 'El cliente responde escribiendo.' },
    { key: 'asignado_embajador', label: 'Cuando se pasa a un embajador', when: 'Al terminar: le dice al cliente qué embajador lo va a contactar y desde qué número.' },
    { key: 'ya_asignado', label: 'Si el cliente vuelve a escribir', when: 'Una sola vez después de pasarlo al embajador; luego el bot no responde más.' },
    { key: 'asignado', label: 'Cuando se asigna un asesor', when: 'Al terminar, solo si no hay embajadores cargados.' },
    { key: 'sin_asesor', label: 'Cuando no hay asesor disponible', when: 'Al terminar, si nadie está recibiendo leads.' },
    { key: 'fuera_de_horario', label: 'Fuera del horario de atención', when: 'Se agrega al final si escriben fuera del horario. {horario} se reemplaza por los días y horas de «Horario de atención».' },
    { key: 'agencia_cerrada', label: 'Si la agencia del cliente está cerrada', when: 'Se agrega al final, según el horario de esa agencia.' },
    { key: 'pregunta_sin_respuesta', label: 'Cuando preguntan algo que el bot no sabe', when: 'Después sigue con la pregunta que iba.' },
    { key: 'no_por_ahora', label: 'Cuando responde «No por ahora»', when: 'Botón de la plantilla de campaña.' },
    { key: 'baja', label: 'Cuando pide no recibir más mensajes', when: 'Botón «No recibir más» o frases como «no me escriban».' },
    { key: 'boton_lista', label: 'Texto del botón de opciones', when: 'El botón que abre las listas de ciudades y créditos.', max: 20 },
  ];

  function tierText(tier) {
    if (!tier) return 'Sin datos';
    var t = String(tier).toUpperCase();
    if (t.indexOf('UNLIMITED') >= 0) return 'Sin límite';
    var m = t.match(/(\d+)\s*(K)?/);
    if (m) return ui.formatNumber(Number(m[1]) * (m[2] ? 1000 : 1)) + ' personas nuevas al día';
    return String(tier);
  }

  function placeholdersIn(text) {
    var found = [];
    String(text || '').replace(/\{([a-z_]+)\}/g, function (_, name) {
      if (found.indexOf(name) < 0) found.push(name);
      return _;
    });
    return found;
  }

  function sectionCard(opts) {
    var titleId = ui.uid('cfg');
    var save = opts.canEdit && opts.collect ? ui.button(opts.saveText || 'Guardar', { variant: 'primary', icon: 'check' }) : null;
    var card = h('section', { class: 'card', aria: { labelledby: titleId } },
      h('div', { class: 'card__head' },
        h('div', null,
          h('h2', { class: 'card__title', id: titleId, text: opts.title }),
          opts.sub ? h('p', { class: 'card__sub', text: opts.sub }) : null),
        opts.badge || null),
      h('div', { class: 'stack' }, opts.body),
      save ? h('div', { class: 'card__foot' }, save) : null);
    if (save) {
      save.addEventListener('click', function () {
        ui.withBusy(save, async function () {
          var payload = opts.collect();
          if (!payload) return;
          var res = await api.put('/api/admin/settings', payload);
          if (opts.onSaved) opts.onSaved(res, payload);
          ui.toast(opts.savedText || 'Cambios guardados.', 'ok');
        });
      });
    }
    return card;
  }

  function numberField(o) {
    return ui.field(Object.assign({ type: 'number', inputmode: 'numeric', step: 1 }, o));
  }

  /** Zonas que reciben clientes. Solo la ve la cuenta de desarrollo. */
  function zonesCard(agencies) {
    var fold = function (s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); };
    var host = h('ul', { class: 'ent-list', role: 'list' });
    var summary = h('p', { class: 'text-strong', aria: { live: 'polite' } });
    var only = h('select', { class: 'input', aria: { label: 'Zona que queda habilitada' } });
    var allBtn = ui.button('Habilitar todas', { variant: 'primary', icon: 'check' });
    var noneBtn = ui.button('Deshabilitar todas', { variant: 'secondary' });
    var onlyBtn = ui.button('Dejar solo esta', { variant: 'secondary' });
    var controls = h('div', { class: 'stack', hidden: true },
      h('div', { class: 'cluster' }, allBtn, noneBtn),
      h('div', { class: 'cluster zone-only' }, only, onlyBtn));

    async function change(body, message) {
      paint((await api.put('/api/ambassadors/zones', body)).items);
      ui.toast(message, 'ok');
    }
    function ask(btn, title, message, body, done) {
      btn.addEventListener('click', async function () {
        var b = typeof body === 'function' ? body() : body;
        var ok = await ui.confirm({ title: title(b), message: message, confirmText: 'Sí, cambiar' });
        if (ok) ui.withBusy(btn, function () { return change(b, done); });
      });
    }
    ask(allBtn, function () { return '¿Habilitar todas las zonas?'; }, 'Cada cliente nuevo le llega al embajador de su municipio, desde este momento.', { all: true }, 'Todas las zonas quedaron habilitadas.');
    ask(noneBtn, function () { return '¿Deshabilitar todas las zonas?'; }, 'Ningún embajador recibe clientes nuevos. Los que escriban quedan en Embajadores como «Sin embajador».', { all: false }, 'Ninguna zona recibe clientes.');
    ask(onlyBtn, function (b) { return '¿Dejar solo ' + b.only + '?'; }, 'Todos los clientes nuevos, de cualquier municipio, les llegan por turnos a los embajadores de esa zona.', function () { return { only: only.value }; }, 'Quedó habilitada solo esa zona.');

    function row(z) {
      var t = ui.toggle({ label: z.agency, hint: null, checked: z.enabled });
      t.input.addEventListener('change', async function () {
        var want = t.input.checked;
        t.input.disabled = true;
        try {
          await change({ agency: z.agency, enabled: want }, z.agency + (want ? ' quedó habilitada.' : ' quedó deshabilitada.'));
        } catch (err) {
          t.input.checked = !want;
          t.input.disabled = false;
          ui.showError(err);
        }
      });
      var info = agencies.filter(function (a) { return fold(a.city) === fold(z.agency); });
      var lines = [z.active ? ui.formatNumber(z.active) + (z.active === 1 ? ' embajador' : ' embajadores') : 'Sin embajadores: sus clientes pasan a la zona habilitada más cercana'];
      info.forEach(function (a) { lines.push((info.length > 1 ? a.name + ': ' : '') + entrenamiento.weekText(a).join('; ')); });
      return h('li', { class: 'ent-item' }, h('div', { class: 'ent-item__text' }, t,
        lines.map(function (l) { return h('p', { class: 'text-soft text-sm', text: l }); })));
    }
    function paint(items) {
      var on = items.filter(function (z) { return z.enabled; });
      summary.textContent = on.length === items.length ? 'Todas las zonas están habilitadas.'
        : !on.length ? 'Ninguna zona está habilitada.'
        : on.length === 1 ? 'Solo está habilitada ' + on[0].agency + '.'
        : ui.formatNumber(on.length) + ' de ' + ui.formatNumber(items.length) + ' zonas habilitadas.';
      var chosen = only.value || 'Pasto';
      ui.clear(only);
      items.filter(function (z) { return z.active; }).forEach(function (z) { only.appendChild(h('option', { value: z.agency, text: z.agency, selected: z.agency === chosen })); });
      onlyBtn.disabled = !only.options.length;
      ui.clear(host);
      items.forEach(function (z) { host.appendChild(row(z)); });
      controls.hidden = false;
    }
    async function load() {
      try {
        paint((await api.get('/api/ambassadors/zones')).items);
      } catch (err) {
        ui.clear(host);
        host.appendChild(h('li', null, ui.errorState(err, load)));
      }
    }
    load();
    return sectionCard({
      title: 'Zonas de embajadores',
      sub: 'Qué zonas reciben clientes nuevos. Esta parte solo la ve la cuenta de desarrollo. El horario de cada zona se cambia abajo, en «Agencias y horarios».',
      badge: ui.badge('Desarrollo', 'info'),
      body: [summary, controls, h('div', { class: 'ent-scroll zones', tabindex: '0', role: 'region', aria: { label: 'Zonas de embajadores' } }, host)],
    });
  }

  function render(container, params, ctx) {
    var canEdit = ctx.can('settings.manage');
    var host = h('div', { class: 'settings' });
    container.appendChild(host);

    async function load() {
      ui.clear(host);
      host.appendChild(ui.skeleton({ kind: 'cards', count: 3 }));
      var data;
      try {
        data = await api.get('/api/admin/settings', { signal: ctx.signal });
      } catch (err) {
        if (err.handled || !ctx.isActive()) return;
        ui.clear(host);
        host.appendChild(ui.errorState(err, load));
        return;
      }
      if (!ctx.isActive()) return;
      ui.clear(host);
      build(data || {});
    }

    function build(data) {
      var values = data.values || {};
      var account = data.whatsappAccount || values.whatsapp_account || {};
      var mode = data.whatsappMode || ctx.session.whatsappMode;

      if (!canEdit) {
        host.appendChild(h('div', { class: 'note note--plain' }, ui.icon('lock'), h('p', { text: 'Puedes ver la configuración, pero solo gerencia puede cambiarla.' })));
      }

      /* Cuenta de WhatsApp (solo lectura) */
      var q = String(account.quality || '').toLowerCase();
      var qLabel = /green|verde|high|alta/.test(q) ? ['Buena', 'ok'] : /yellow|amarill|medium|media/.test(q) ? ['Media', 'warn'] : /red|roja|low|baja/.test(q) ? ['Baja', 'danger'] : ['Sin datos', 'neutral'];
      var updated = account.updated_at || account.updatedAt;
      host.appendChild(sectionCard({
        title: 'Cuenta de WhatsApp',
        sub: 'Información que reporta Meta. No se edita aquí.',
        badge: mode === 'simulado' ? ui.badge('Modo simulado', 'warn') : ui.badge('Modo real', 'ok'),
        body: [
          h('dl', { class: 'kv' },
            h('dt', { text: 'Modo' }), h('dd', { text: mode === 'simulado' ? 'Simulado: nada sale a WhatsApp. Sirve para probar.' : 'Real: los mensajes salen por la API de Meta.' }),
            h('dt', { text: 'Calidad' }), h('dd', null, ui.badge(qLabel[0], qLabel[1])),
            h('dt', { text: 'Nivel' }), h('dd', { text: tierText(account.tier) }),
            h('dt', { text: 'Actualizado' }), h('dd', { text: updated ? ui.formatDateTime(updated) : 'Sin datos' })),
        ],
      }));

      /* Límite diario */
      var limit = numberField({ label: 'Límite de Meta', name: 'limit', min: 1, max: 1000000, value: values.whatsapp_daily_limit, disabled: !canEdit, hint: 'Personas nuevas por 24 horas que Meta le permite hoy a tu número.' });
      var margin = numberField({ label: 'Margen libre', name: 'margin', min: 0, value: values.whatsapp_daily_margin, disabled: !canEdit, hint: 'Cupo que las campañas no tocan, para las plantillas que mandan los asesores ese día.' });
      var calcValue = h('strong');
      var calc = h('p', { class: 'calc', aria: { live: 'polite' } }, 'Las campañas pueden usar hasta ', calcValue, ' personas por día.');
      function paintCalc() {
        var l = Number(limit.input.value) || 0;
        var m = Number(margin.input.value) || 0;
        calcValue.textContent = ui.formatNumber(Math.max(0, l - m));
        margin.input.max = String(Math.floor(l / 2));
      }
      limit.input.addEventListener('input', paintCalc);
      margin.input.addEventListener('input', paintCalc);
      paintCalc();
      host.appendChild(sectionCard({
        title: 'Límite diario de WhatsApp',
        canEdit: canEdit,
        body: [
          h('p', { class: 'explain', text: 'Meta solo deja que la empresa le escriba primero (con una plantilla) a cierto número de personas distintas cada 24 horas. Empieza en 250 y sube a 2.000, 10.000, 100.000 y sin límite a medida que el número envía con buena calidad.' }),
          h('p', { class: 'explain', text: 'Escribe aquí el límite que Meta le da hoy a tu número. Las campañas nunca lo pasan, y si un cliente te escribe primero no cuenta.' }),
          h('div', { class: 'form-row' }, limit, margin),
          calc,
          h('p', { class: 'text-sm' }, h('a', { href: META_LIMITS_URL, target: '_blank', rel: 'noopener noreferrer', class: 'link link-ext' },
            'Ver los límites de mensajes en la documentación de Meta', ui.icon('external', { size: 16 }),
            h('span', { class: 'sr-only', text: ' (se abre en otra pestaña)' }))),
        ],
        collect: function () {
          limit.setError(null);
          margin.setError(null);
          var l = Number(limit.input.value);
          var m = Number(margin.input.value);
          if (!Number.isInteger(l) || l < 1 || l > 1000000) { limit.setError('Usa un número entero entre 1 y 1.000.000.'); limit.input.focus(); return null; }
          if (!Number.isInteger(m) || m < 0 || m > Math.floor(l / 2)) { margin.setError('Usa un número entre 0 y ' + ui.formatNumber(Math.floor(l / 2)) + ' (la mitad del límite).'); margin.input.focus(); return null; }
          return { whatsapp_daily_limit: l, whatsapp_daily_margin: m };
        },
      }));

      /* Campañas */
      var cooldown = numberField({ label: 'Días de descanso entre campañas', name: 'cooldown', min: 0, max: 60, value: values.campaign_cooldown_days, disabled: !canEdit, hint: 'A quien recibió una campaña no se le incluye en otra durante estos días. Así no te reportan por insistente.' });
      host.appendChild(sectionCard({
        title: 'Campañas',
        canEdit: canEdit,
        body: [cooldown],
        collect: function () {
          cooldown.setError(null);
          var d = Number(cooldown.input.value);
          if (!Number.isInteger(d) || d < 0 || d > 60) { cooldown.setError('Usa un número entre 0 y 60.'); cooldown.input.focus(); return null; }
          return { campaign_cooldown_days: d };
        },
      }));

      /* Horario */
      var hours = values.business_hours || { days: [], from: '08:00', to: '18:00' };
      var selected = (hours.days || []).map(Number);
      var dayBtns = DAYS.map(function (d) {
        var b = h('button', {
          type: 'button',
          class: 'toggle-btn',
          disabled: !canEdit,
          aria: { pressed: String(selected.indexOf(d.value) >= 0), label: d.long },
          text: d.short,
        });
        b.addEventListener('click', function () { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); daysError.hidden = true; });
        b._day = d.value;
        return b;
      });
      var daysError = h('p', { class: 'field__error', hidden: true });
      var from = ui.field({ label: 'Abre', name: 'from', type: 'time', value: hours.from, disabled: !canEdit });
      var to = ui.field({ label: 'Cierra', name: 'to', type: 'time', value: hours.to, disabled: !canEdit });
      host.appendChild(sectionCard({
        title: 'Horario de atención',
        sub: 'Hora de Colombia.',
        canEdit: canEdit,
        body: [
          h('div', { class: 'field' },
            h('span', { class: 'field__label', id: 'cfg-days', text: 'Días' }),
            h('div', { class: 'toggle-group', role: 'group', aria: { labelledby: 'cfg-days' } }, dayBtns),
            daysError),
          h('div', { class: 'form-row' }, from, to),
          h('p', { class: 'explain', text: 'Fuera de este horario el bot igual registra al cliente y le avisa que un asesor le responde apenas abran.' }),
          h('p', { class: 'explain', text: 'El bot les dice a los clientes este mismo horario: el texto «Fuera del horario de atención» lo toma de aquí.' }),
        ],
        collect: function () {
          from.setError(null);
          to.setError(null);
          daysError.hidden = true;
          var days = dayBtns.filter(function (b) { return b.getAttribute('aria-pressed') === 'true'; }).map(function (b) { return b._day; });
          if (!days.length) { ui.clear(daysError); ui.append(daysError, [ui.icon('alert'), h('span', { text: 'Elige al menos un día.' })]); daysError.hidden = false; return null; }
          var f = from.input.value;
          var t = to.input.value;
          if (!/^\d{2}:\d{2}$/.test(f)) { from.setError('Escribe la hora de apertura.'); return null; }
          if (!/^\d{2}:\d{2}$/.test(t)) { to.setError('Escribe la hora de cierre.'); return null; }
          if (t <= f) { to.setError('Debe ser después de la hora de apertura.'); to.input.focus(); return null; }
          days.sort();
          return { business_hours: { days: days, from: f, to: t } };
        },
      }));

      if (ctx.user.isDeveloper) host.appendChild(zonesCard(values.agency_info || []));
      entrenamiento.cards({ values: values, canEdit: canEdit, sectionCard: sectionCard }).forEach(function (c) { host.appendChild(c); });

      /* Opciones del bot */
      var cities = ui.chipsInput({ label: 'Ciudades', placeholder: 'Nueva ciudad', values: values.bot_cities || [], max: 10, maxLength: 24, disabled: !canEdit, hint: 'Máximo 10 opciones de hasta 24 caracteres (límite de WhatsApp).' });
      var credits = ui.chipsInput({ label: 'Qué le interesa', placeholder: 'Nueva opción', values: values.bot_credit_types || [], max: 10, maxLength: 24, disabled: !canEdit, hint: 'Con 3 opciones o menos salen como botones (hoy: Ahorro y Crédito). Máximo 10, de hasta 24 caracteres.' });
      host.appendChild(sectionCard({
        title: 'Opciones del bot',
        sub: 'Lo que el bot ofrece en las listas.',
        canEdit: canEdit,
        body: [
          h('div', { class: 'note note--warn' }, ui.icon('alert'), h('p', { text: 'Estas opciones son de ejemplo. COFINAL debe confirmar las ciudades y los tipos de crédito reales antes de usar el bot con clientes.' })),
          cities,
          credits,
        ],
        collect: function () {
          cities.setError(null);
          credits.setError(null);
          var c = cities.getValues();
          var k = credits.getValues();
          if (!c.length) { cities.setError('Agrega al menos una ciudad.'); return null; }
          if (!k.length) { credits.setError('Agrega al menos un tipo de crédito.'); return null; }
          return { bot_cities: c, bot_credit_types: k };
        },
      }));

      /* Textos del bot */
      var texts = values.bot_texts || {};
      var known = BOT_TEXTS.map(function (t) { return t.key; });
      var extra = Object.keys(texts).filter(function (k) { return known.indexOf(k) < 0; }).map(function (k) { return { key: k, label: k.replace(/_/g, ' '), when: '' }; });
      var textFields = BOT_TEXTS.concat(extra).filter(function (t) { return t.key in texts || known.indexOf(t.key) >= 0; }).map(function (t) {
        var used = placeholdersIn(texts[t.key]);
        var hint = t.when + (used.length ? ' Usa: ' + used.map(function (p) { return '{' + p + '}'; }).join(', ') + '.' : '');
        var f = ui.field({
          label: t.label,
          name: t.key,
          type: t.max ? 'text' : 'textarea',
          rows: 3,
          maxlength: t.max || 1000,
          counter: !t.max,
          value: texts[t.key] || '',
          disabled: !canEdit,
          hint: hint.trim(),
        });
        f._key = t.key;
        return f;
      });
      var legend = h('div', { class: 'stack stack--sm' },
        h('p', { class: 'explain', text: 'Los textos entre llaves se cambian solos al enviar el mensaje. Escríbelos tal cual:' }),
        h('ul', { class: 'placeholder-list', role: 'list' }, Object.keys(PLACEHOLDERS).map(function (k) {
          return h('li', { class: 'text-sm' }, h('span', { class: 'ph', text: '{' + k + '}' }), h('span', { class: 'text-soft', text: ' ' + PLACEHOLDERS[k] }));
        })));
      host.appendChild(sectionCard({
        title: 'Textos del bot',
        sub: 'Lo que el bot le escribe al cliente en cada paso.',
        canEdit: canEdit,
        saveText: 'Guardar textos',
        body: [legend, h('div', { class: 'bot-texts' }, textFields)],
        collect: function () {
          var out = {};
          var bad = null;
          textFields.forEach(function (f) {
            f.setError(null);
            var v = f.input.value.trim();
            if (!v && !bad) { f.setError('Este texto no puede quedar vacío.'); bad = f; }
            var unknown = placeholdersIn(v).filter(function (p) { return !PLACEHOLDERS[p]; });
            if (unknown.length && !bad) { f.setError('No conocemos {' + unknown[0] + '}. Usa solo {nombre}, {asesor}, {politica} o {horario}.'); bad = f; }
            out[f._key] = v;
          });
          if (bad) { bad.input.focus(); return null; }
          return { bot_texts: out };
        },
        savedText: 'Textos del bot guardados.',
      }));

      /* Política de datos */
      var policy = ui.field({ label: 'Enlace a la política de tratamiento de datos', name: 'privacy', type: 'url', inputmode: 'url', maxlength: 500, value: values.privacy_policy_url || '', placeholder: 'https://', disabled: !canEdit, hint: 'Ley 1581 de 2012. Si lo dejas vacío, el bot no muestra el aviso de datos a quien escribe por primera vez.' });
      host.appendChild(sectionCard({
        title: 'Política de datos',
        canEdit: canEdit,
        body: [policy],
        collect: function () {
          policy.setError(null);
          var v = policy.input.value.trim();
          if (v && !/^https:\/\/[^\s]+\.[^\s]+/.test(v)) { policy.setError('Debe empezar por https:// o quedar vacío.'); policy.input.focus(); return null; }
          return { privacy_policy_url: v };
        },
      }));
    }

    var refreshBtn = ui.button('Recargar', { variant: 'secondary', icon: 'refresh', iconOnly: true, onClick: load });
    ctx.setActions(refreshBtn);
    return load();
  }

  if (window.cofinal) {
    cofinal.register('configuracion', { title: 'Configuración', icon: 'sliders', permission: 'settings.view', nav: true, render: render });
  }
})();
