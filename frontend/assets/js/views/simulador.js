/*
 * Cofinal · views/simulador.js
 * Simulador (solo en modo simulado, contrato 5.3). Gerencia escribe como si
 * fuera un cliente y ve lo que la plataforma le contesta:
 *   POST /api/simulator/inbound          mensaje, botón de plantilla u opción de lista
 *   GET  /api/simulator/outbox?phone=    lo que la plataforma le envió (con waMessageId)
 *   POST /api/simulator/status           marcar el último mensaje entregado, leído o fallido
 *   POST /api/simulator/campaign-tick    avanzar las campañas una pasada
 * La conversación completa (entrantes y salientes) sale de /api/chats/:id/messages.
 * Usa window.cofinalWa (chats.js) y window.cofinalLegal (campanas.js).
 */
(function () {
  'use strict';

  var h = ui.h;
  var POLL_MS = 10000;
  var st = null;
  // El número de prueba sigue mientras el panel esté abierto (no se guarda en el equipo).
  var memory = { phone: '', name: '' };

  var SUGGESTIONS = ['Hola', 'Quiero un crédito', 'Quiero hablar con un asesor', 'No me escriban más'];
  var ERROR_CODES = [
    { value: '131026', label: '131026: no se pudo entregar' },
    { value: '131000', label: '131000: error general' },
    { value: '131048', label: '131048: freno por spam' },
    { value: '130429', label: '130429: demasiados envíos' },
  ];
  var STATUS_DONE = { delivered: 'Marcado como entregado.', read: 'Marcado como leído.', failed: 'Marcado como fallido.' };

  function plural(n, one, many) { return ui.formatNumber(n) + ' ' + (Number(n) === 1 ? one : many); }
  function num(v) { return Number(v) || 0; }

  function normalize(text) {
    return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }
  /** Payload del botón de la plantilla, como lo arma la tarea de campañas. */
  function payloadFor(text) {
    var t = normalize(text);
    if (t.indexOf('me interesa') >= 0) return 'INTERESADO';
    if (t.indexOf('no por ahora') >= 0) return 'NO_POR_AHORA';
    if (t.indexOf('no recibir') >= 0 || t.indexOf('no quiero') >= 0) return 'BAJA';
    return null;
  }

  function finish(text) { var t = String(text); return /\.$/.test(t) ? t : t + '.'; }
  function digits(v) { return String(v || '').replace(/\D/g, ''); }
  function validPhone(v) {
    var d = digits(v);
    return (d.length === 10 && d.charAt(0) === '3') || (d.length === 12 && d.indexOf('573') === 0);
  }
  function prettyPhone(v) {
    var d = digits(v);
    if (d.length === 12 && d.indexOf('57') === 0) d = d.slice(2);
    if (d.length !== 10) return String(v || '');
    return d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6);
  }
  function randomPhone() {
    var rest = '';
    for (var i = 0; i < 8; i++) rest += String(Math.floor(Math.random() * 10));
    return prettyPhone('31' + rest);
  }

  /* ---- Conversación ---------------------------------------------------------- */
  function paintThread() {
    var screen = st.els.screen;
    var keepBottom = screen.scrollHeight - screen.scrollTop - screen.clientHeight < 96;
    ui.clear(screen);
    var items = st.messages.concat(st.pending);
    if (!items.length) {
      screen.appendChild(h('div', { class: 'sim-empty' },
        h('p', { class: 'sim-empty__title', text: st.contactId ? 'Sin mensajes con este número' : 'Número sin conversación' }),
        h('p', { text: 'Escribe como si fueras el cliente. Por ejemplo «Hola» para que el bot empiece, o toca una sugerencia.' })));
    } else {
      screen.appendChild(cofinalWa.thread(items, function (m) {
        return {
          side: function (x) { return x.direction === 'in' ? 'right' : 'left'; },
          showStatus: function (x) { return x.direction === 'out'; },
          selfName: st.ctx.user.fullName,
          pending: Boolean(m.tmp),
          onListPick: m.direction === 'out' ? function (row) { sendInbound({ listReplyId: row.id, listReplyTitle: row.title }, row.title, 'interactive'); } : null,
          onQuickReply: m.direction === 'out' ? function (text) { sendInbound({ buttonPayload: payloadFor(text) || text, buttonText: text }, text, 'button'); } : null,
        };
      }));
    }
    st.els.suggest.hidden = Boolean(items.length);
    if (keepBottom || st.forceBottom) {
      screen.scrollTop = screen.scrollHeight;
      Array.prototype.forEach.call(screen.querySelectorAll('img.wa-media'), function (img) {
        if (!img.complete) img.addEventListener('load', function () { screen.scrollTop = screen.scrollHeight; }, { once: true });
      });
    }
    st.forceBottom = false;
    paintContact();
    paintLast();
  }

  function paintContact() {
    var box = st.els.contact;
    ui.clear(box);
    if (!st.contactId) {
      box.appendChild(h('p', { class: 'text-sm text-soft', text: 'Este número todavía no existe en la plataforma: el primer mensaje crea el contacto, como pasaría con un cliente nuevo.' }));
      return;
    }
    var c = st.chat || {};
    var w = c.windowOpen && c.windowExpiresAt ? Math.max(0, new Date(c.windowExpiresAt).getTime() - Date.now()) : 0;
    box.appendChild(h('div', { class: 'sim-contact' },
      h('div', { class: 'sim-contact__who' },
        ui.avatar(c.contactName || '?', { size: 'sm' }),
        h('div', { class: 'stack stack--sm' },
          h('span', { class: 'text-strong', text: c.contactName || 'Sin nombre todavía' }),
          h('span', { class: 'cluster' },
            c.stage ? ui.statusBadge('stage', c.stage, c.stageLabel) : null,
            h('span', { class: 'text-sm text-soft', text: c.assignedTo ? 'Asesor: ' + c.assignedTo.fullName : 'Sin asesor' }),
            h('span', { class: 'text-sm text-soft', text: w ? 'Ventana abierta: ' + (w >= 3600000 ? Math.floor(w / 3600000) + ' h' : Math.ceil(w / 60000) + ' min') : 'Ventana cerrada' })))),
      h('div', { class: 'cluster' },
        st.ctx.can('chats.reply') ? ui.button('Ver en Chats', { icon: 'chat', variant: 'secondary', size: 'sm', href: '#/chats/' + st.contactId + (st.ctx.can('contacts.view_all') ? '?ver=todos' : '') }) : null,
        ui.button('Ver contacto', { icon: 'user', variant: 'ghost', size: 'sm', href: '#/contactos/' + st.contactId }))));
  }

  function lastOutgoing() {
    for (var i = st.outbox.length - 1; i >= 0; i--) {
      if (st.outbox[i].waMessageId) return st.outbox[i];
    }
    return null;
  }

  function paintLast() {
    var last = lastOutgoing();
    var box = st.els.last;
    ui.clear(box);
    st.els.statusBtns.forEach(function (b) { b.disabled = !last; });
    if (!last) {
      box.appendChild(h('p', { class: 'text-sm text-soft', text: 'Todavía no hay un mensaje de la plataforma para este número.' }));
      return;
    }
    var text = String(last.body || (last.kind === 'template' ? 'Plantilla ' + (last.templateName || '') : 'Mensaje')).replace(/\s+/g, ' ');
    if (text.length > 110) text = text.slice(0, 108) + '…';
    box.appendChild(h('div', { class: 'sim-last' },
      h('p', { class: 'sim-last__text', text: '«' + text + '»' }),
      h('p', { class: 'sim-last__meta meta-list meta-list--wrap' },
        h('span', { text: last.fromBot ? 'Bot' : last.kind === 'template' ? 'Campaña' : (last.sentByName || 'Asesor') }),
        h('span', { text: ui.formatTime(last.createdAt) }),
        h('span', { class: 'sim-last__status' }, cofinalWa.statusMark(last.status, last.statusLabel), h('span', { text: last.statusLabel || last.status })))));
  }

  async function refresh(opts) {
    var o = opts || {};
    var my = st;
    var phone = my.phone;
    if (!phone) return;
    try {
      var box = await api.get('/api/simulator/outbox', { query: { phone: digits(phone) }, signal: my.ctx.signal });
      if (st !== my || my.phone !== phone) return;
      my.contactId = box.contactId || null;
      my.outbox = box.items || [];
      if (my.contactId && my.ctx.can('chats.reply')) {
        var data = await api.get('/api/chats/' + my.contactId + '/messages', { query: { limit: 60 }, signal: my.ctx.signal });
        if (st !== my || my.phone !== phone) return;
        my.chat = data.chat || null;
        var known = {};
        my.messages.forEach(function (m) { if (m.campaignName) known[m.id] = m; });
        my.messages = (data.items || []).slice().reverse();
        my.messages.forEach(function (m) {
          var k = known[m.id];
          if (k) { m.campaignId = k.campaignId; m.campaignName = k.campaignName; m.flyerUrl = k.flyerUrl; }
        });
      } else {
        my.chat = null;
        my.messages = my.outbox.slice();
      }
      if (o.bottom) my.forceBottom = true;
      paintThread();
      if (my.contactId) {
        if (!my.tried || my.triedFor !== my.contactId) { my.tried = {}; my.triedFor = my.contactId; }
        var found = await cofinalWa.campaignInfo({ messages: my.messages, tried: my.tried, contactId: my.contactId, q: digits(phone), signal: my.ctx.signal, flyer: true });
        if (found && st === my && my.phone === phone) paintThread();
      }
    } catch (err) {
      if (err.handled || st !== my) return;
      if (err.status === 404) { notAvailable(); return; }
      if (!o.silent) ui.showError(err);
    }
  }

  async function sendInbound(payload, label, kind) {
    if (!ensurePhone()) return;
    if (st.sending) return;
    st.sending = true;
    var tmp = { id: 'tmp-' + Date.now(), tmp: true, direction: 'in', kind: kind || 'text', body: label, status: 'recibido', createdAt: new Date().toISOString() };
    st.pending.push(tmp);
    st.forceBottom = true;
    paintThread();
    var my = st;
    try {
      var res = await api.post('/api/simulator/inbound', Object.assign({ phone: digits(my.phone), name: my.name || undefined }, payload), { signal: my.ctx.signal });
      if (st !== my) return;
      my.contactId = res.contactId || my.contactId;
      if (res.created) ui.toast('Se creó el contacto de prueba.', 'info');
    } catch (err) {
      if (err.handled || st !== my) return;
      ui.showError(err);
    } finally {
      if (st === my) {
        my.pending = my.pending.filter(function (x) { return x !== tmp; });
        my.sending = false;
        await refresh({ bottom: true });
      }
    }
  }

  function ensurePhone() {
    st.els.phoneField.setError(null);
    var v = st.els.phoneField.input.value;
    if (!validPhone(v)) {
      st.els.phoneField.setError('Escribe un celular de Colombia, por ejemplo 300 123 4567.');
      st.els.phoneField.input.focus();
      return false;
    }
    if (digits(v) !== digits(st.phone)) useNumber(v);
    return true;
  }

  function useNumber(value) {
    st.phone = prettyPhone(value);
    st.name = st.els.nameField.input.value.trim();
    memory.phone = st.phone;
    memory.name = st.name;
    st.els.phoneField.input.value = st.phone;
    st.contactId = null;
    st.chat = null;
    st.messages = [];
    st.outbox = [];
    st.pending = [];
    st.els.phoneTitle.textContent = st.phone;
    paintThread();
    return refresh({ bottom: true });
  }

  async function markStatus(status, btn) {
    var last = lastOutgoing();
    if (!last) return;
    var body = { waMessageId: last.waMessageId, status: status };
    if (status === 'failed') body.errorCode = Number(st.els.errorField.input.value);
    await ui.withBusy(btn, async function () {
      if (status === 'failed' && ['131048', '130429'].indexOf(st.els.errorField.input.value) >= 0) {
        var ok = await ui.confirm({
          title: '¿Simular este error?',
          message: 'Con este código la plataforma pausa todas las campañas que estén enviando y abre una alerta, igual que con WhatsApp real.',
          confirmText: 'Simular error',
          danger: true,
        });
        if (!ok) return;
      }
      await api.post('/api/simulator/status', body, { signal: st.ctx.signal });
      ui.toast(STATUS_DONE[status], 'ok');
      await refresh({});
    });
  }

  /* ---- Campañas ---------------------------------------------------------------- */
  async function snapshot() {
    if (!st.ctx.can('campaigns.view')) return null;
    try {
      var data = await api.get('/api/campaigns', { query: { limit: 100 }, signal: st.ctx.signal });
      var map = {};
      (data.items || []).forEach(function (c) { map[c.id] = c; });
      return map;
    } catch (err) {
      if (err.handled) throw err;
      return null;
    }
  }

  function legalLine() {
    var L = window.cofinalLegal;
    if (!L) return null;
    var next = L.nextSend(0, 24, null);
    if (next.now) return { ok: true, text: 'Ahora estás dentro de la franja legal: las campañas pueden salir.' };
    return { ok: false, text: L.dot('Ahora no se puede enviar publicidad (Ley 2300). La franja vuelve ' + (next.at ? L.whenText(next.at) : 'el próximo día hábil')) };
  }

  function paintLegal() {
    var line = legalLine();
    ui.clear(st.els.legal);
    if (!line) return;
    st.els.legal.className = 'note ' + (line.ok ? 'note--ok' : 'note--warn');
    st.els.legal.appendChild(ui.icon(line.ok ? 'checkCircle' : 'clock'));
    st.els.legal.appendChild(h('p', { text: line.text }));
  }

  /** Por qué una campaña en curso no envió nada en esta pasada. */
  function whyIdle(c) {
    var L = window.cofinalLegal;
    var m = c.metrics || {};
    if (!num(m.pendiente)) return 'no le quedan pendientes.';
    if (c.startAt && new Date(c.startAt) > new Date()) return finish('está programada para ' + (L ? L.whenText(new Date(c.startAt)) : ui.formatDateTime(c.startAt)));
    if (L) {
      var next = L.nextSend(c.sendFromHour, c.sendToHour, null);
      if (!next.now) return finish('esperando la franja legal: sigue ' + (next.at ? L.whenText(next.at) : 'el próximo día hábil'));
    }
    if (num(m.sentToday) >= num(c.dailyCap)) return 'ya llegó a su tope de hoy (' + ui.formatNumber(c.dailyCap) + ').';
    return 'no hubo cupo: puede que se haya llegado al límite diario de Meta.';
  }

  function paintTick(res, before, after) {
    var out = st.els.tickOut;
    ui.clear(out);
    var lines = [];
    var totals = { sent: 0, skipped: 0, failed: 0 };
    var hasSummary = res && typeof res.sent === 'number';
    if (hasSummary) {
      totals = { sent: num(res.sent), skipped: num(res.skipped), failed: num(res.failed) };
    }
    if (after) {
      Object.keys(after).forEach(function (id) {
        var a = after[id];
        var b = before && before[id];
        var am = a.metrics || {};
        var bm = (b && b.metrics) || {};
        var sent = num(am.enviado) + num(am.fallido) - num(bm.enviado) - num(bm.fallido);
        var failed = num(am.fallido) - num(bm.fallido);
        var skipped = num(am.omitido) - num(bm.omitido);
        sent -= failed;
        if (!hasSummary) { totals.sent += Math.max(0, sent); totals.failed += Math.max(0, failed); totals.skipped += Math.max(0, skipped); }
        var changed = b && b.status !== a.status;
        if (sent > 0 || failed > 0 || skipped > 0 || changed) {
          var bits = [];
          if (sent > 0) bits.push(plural(sent, 'enviado', 'enviados'));
          if (failed > 0) bits.push(plural(failed, 'fallido', 'fallidos'));
          if (skipped > 0) bits.push(plural(skipped, 'omitido', 'omitidos'));
          if (changed) bits.push('pasó a ' + String(a.statusLabel || a.status).toLowerCase() + (a.status === 'pausada' && a.pauseReason ? ': ' + a.pauseReason : ''));
          lines.push({ name: a.name, id: a.id, text: bits.join(', ') + '.' });
        } else if (a.status === 'enviando') {
          lines.push({ name: a.name, id: a.id, text: whyIdle(a), idle: true });
        }
      });
    }
    var any = totals.sent + totals.failed + totals.skipped;
    out.appendChild(h('p', { class: 'sim-tick__head' },
      h('strong', { text: any ? 'Pasada lista: ' + plural(totals.sent, 'mensaje enviado', 'mensajes enviados') : 'Pasada lista: no salió nada' }),
      h('span', { class: 'text-soft', text: ' (' + ui.formatTime(new Date()) + ')' })));
    if (totals.failed || totals.skipped) {
      out.appendChild(h('p', { class: 'text-sm text-soft', text: [totals.failed ? plural(totals.failed, 'falló', 'fallaron') : null, totals.skipped ? plural(totals.skipped, 'se omitió', 'se omitieron') + ' (baja, sin autorización o eliminado)' : null].filter(Boolean).join('; ') + '.' }));
    }
    if (lines.length) {
      out.appendChild(h('ul', { class: 'sim-tick__list', role: 'list' }, lines.map(function (l) {
        return h('li', { class: l.idle ? 'is-idle' : null },
          h('a', { href: '#/campanas/' + l.id, text: l.name }), h('span', { text: ': ' + l.text }));
      })));
    } else if (after) {
      out.appendChild(h('p', { class: 'text-sm text-soft', text: 'No hay campañas enviando. Lanza una en Campañas y vuelve a avanzar.' }));
    }
    out.hidden = false;
  }

  async function tick(btn) {
    await ui.withBusy(btn, async function () {
      var before = await snapshot();
      var res = await api.post('/api/simulator/campaign-tick', {}, { signal: st.ctx.signal });
      var after = await snapshot();
      if (!st) return;
      paintTick(res, before, after);
      paintLegal();
      await refresh({ bottom: true });
    });
  }

  /* ---- Vista ---------------------------------------------------------------------- */
  function notAvailable() {
    var c = st.container;
    ui.clear(c);
    c.appendChild(ui.empty({
      icon: 'flask',
      tone: 'warn',
      title: 'Solo disponible en modo simulado',
      message: 'La plataforma está conectada a WhatsApp real, así que el simulador está apagado.',
      action: { label: 'Ir al inicio', href: '#/inicio', variant: 'secondary' },
    }));
  }

  function render(container, params, ctx) {
    st = {
      ctx: ctx,
      container: container,
      phone: '',
      name: memory.name || '',
      contactId: null,
      chat: null,
      messages: [],
      outbox: [],
      pending: [],
      els: {},
    };
    if (ctx.session.whatsappMode !== 'simulado') { notAvailable(); return null; }

    ctx.setActions(ui.button('Actualizar', { icon: 'refresh', variant: 'secondary', size: 'sm', onClick: function (e) {
      ui.withBusy(e.currentTarget, function () { return refresh({}); });
    } }));

    /* Identidad del cliente de prueba */
    var phoneField = ui.field({ label: 'Celular del cliente', name: 'phone', type: 'tel', inputmode: 'tel', autocomplete: 'off', maxlength: 20, placeholder: '300 123 4567' });
    var nameField = ui.field({ label: 'Nombre en WhatsApp', name: 'name', optional: true, maxlength: 80, autocomplete: 'off', placeholder: 'María Pérez', value: st.name, hint: 'Es el nombre de perfil que Meta manda con cada mensaje.' });
    st.els.phoneField = phoneField;
    st.els.nameField = nameField;
    var openBtn = ui.button('Abrir chat', { icon: 'chat', variant: 'primary', type: 'submit' });
    var newBtn = ui.button('Número nuevo', { icon: 'plus', variant: 'secondary', onClick: function () {
      phoneField.input.value = randomPhone();
      phoneField.setError(null);
      useNumber(phoneField.input.value);
      st.els.input.focus();
    } });
    var idForm = h('form', { class: 'sim-id__form', novalidate: true }, phoneField, nameField, h('div', { class: 'sim-id__actions' }, newBtn, openBtn));
    idForm.addEventListener('submit', function (e) {
      e.preventDefault();
      phoneField.setError(null);
      if (!validPhone(phoneField.input.value)) {
        phoneField.setError('Escribe un celular de Colombia, por ejemplo 300 123 4567.');
        phoneField.input.focus();
        return;
      }
      ui.withBusy(openBtn, function () { return useNumber(phoneField.input.value); });
    });
    nameField.input.addEventListener('change', function () { st.name = nameField.input.value.trim(); memory.name = st.name; });
    st.els.contact = h('div', { class: 'sim-id__contact', aria: { live: 'polite' } });
    var idCard = h('section', { class: 'card sim-id', aria: { label: 'Cliente de prueba' } },
      h('div', { class: 'card__head card__head--stack' },
        h('h2', { class: 'card__title', text: 'Cliente de prueba' }),
        h('p', { class: 'card__sub', text: 'Usa un número inventado. Con uno nuevo el bot arranca desde el saludo.' })),
      idForm,
      st.els.contact);

    /* Teléfono */
    st.els.screen = h('div', { class: 'sim-screen', tabindex: '0', aria: { label: 'Mensajes', live: 'polite' } });
    st.els.input = h('input', { class: 'sim-compose__input', type: 'text', maxlength: 4096, autocomplete: 'off', placeholder: 'Escribe como cliente', aria: { label: 'Mensaje del cliente' }, enterkeyhint: 'send' });
    var sendBtn = ui.button('Enviar', { icon: 'send', variant: 'primary', iconOnly: true, type: 'submit', className: 'sim-compose__send' });
    var compose = h('form', { class: 'sim-compose', novalidate: true }, st.els.input, sendBtn);
    compose.addEventListener('submit', function (e) {
      e.preventDefault();
      var text = st.els.input.value.trim();
      if (!text) { st.els.input.focus(); return; }
      st.els.input.value = '';
      sendInbound({ text: text }, text, 'text');
    });
    st.els.suggest = h('div', { class: 'sim-suggest', role: 'group', aria: { label: 'Mensajes sugeridos' } },
      SUGGESTIONS.map(function (s) {
        return h('button', { type: 'button', class: 'sim-suggest__btn', onClick: function () { sendInbound({ text: s }, s, 'text'); } }, s);
      }));
    st.els.phoneTitle = h('span');
    var phone = cofinalWa.phoneFrame({
      title: 'Cofinal',
      subtitle: 'Así lo ve el cliente en WhatsApp',
      body: st.els.screen,
      footer: h('div', null, st.els.suggest, compose),
      className: 'sim-phone__frame',
      label: 'Teléfono simulado',
    });
    var phoneWrap = h('div', { class: 'sim-phone' },
      h('p', { class: 'sim-phone__label' }, ui.icon('phone', { size: 16 }), h('span', { text: 'Celular ' }), st.els.phoneTitle),
      phone);

    /* Estados de entrega */
    st.els.last = h('div', { class: 'sim-last-host' });
    st.els.errorField = ui.field({ label: 'Error para «Falló»', name: 'errorCode', type: 'select', options: ERROR_CODES, value: '131026', hint: 'Con 131048 o 130429 la plataforma pausa todas las campañas, como con WhatsApp real.' });
    var delivered = ui.button('Entregado', { variant: 'secondary', onClick: function (e) { markStatus('delivered', e.currentTarget); } });
    var read = ui.button('Leído', { variant: 'secondary', onClick: function (e) { markStatus('read', e.currentTarget); } });
    var failed = ui.button('Falló', { variant: 'danger-ghost', onClick: function (e) { markStatus('failed', e.currentTarget); } });
    delivered.insertBefore(cofinalWa.strokeIcon(['M1.5 12.5l4.5 4.5L16 7', 'M11.2 16.2l.8.8L22 7']), delivered.firstChild);
    read.insertBefore(cofinalWa.strokeIcon(['M1.5 12.5l4.5 4.5L16 7', 'M11.2 16.2l.8.8L22 7'], 'is-read'), read.firstChild);
    failed.insertBefore(ui.icon('alert'), failed.firstChild);
    st.els.statusBtns = [delivered, read, failed];
    var statusCard = h('section', { class: 'card', aria: { label: 'Estados de entrega' } },
      h('div', { class: 'card__head card__head--stack' },
        h('h2', { class: 'card__title', text: 'Estados de entrega' }),
        h('p', { class: 'card__sub', text: 'Meta avisa si el mensaje llegó o se leyó. Aquí lo marcas tú para el último mensaje que la plataforma le envió a este número.' })),
      h('div', { class: 'stack' },
        st.els.last,
        h('div', { class: 'sim-status-btns' }, delivered, read, failed),
        st.els.errorField));

    /* Campañas */
    st.els.legal = h('div', { class: 'note', role: 'status' });
    st.els.tickOut = h('div', { class: 'sim-tick', hidden: true, aria: { live: 'polite' } });
    var tickBtn = ui.button('Avanzar campañas', { icon: 'send', variant: 'primary', onClick: function (e) { tick(e.currentTarget); } });
    var campaignCard = h('section', { class: 'card', aria: { label: 'Campañas' } },
      h('div', { class: 'card__head card__head--stack' },
        h('h2', { class: 'card__title', text: 'Campañas' }),
        h('p', { class: 'card__sub', text: 'En la plataforma real las campañas avanzan solas cada 20 segundos. Aquí corres una pasada cuando quieras: respeta el tope diario, el límite de Meta y la franja legal.' })),
      h('div', { class: 'stack' }, st.els.legal, h('div', null, tickBtn), st.els.tickOut));

    container.appendChild(h('div', { class: 'note note--warn sim-intro', role: 'note' }, ui.icon('flask'),
      h('p', null, h('strong', { text: 'Nada de esto llega a WhatsApp. ' }),
        'Escribe como si fueras un cliente y mira qué le contestaría la plataforma: el bot, los asesores y las campañas. Los contactos y mensajes de prueba sí quedan guardados.')));
    container.appendChild(h('div', { class: 'sim' }, idCard, phoneWrap, h('div', { class: 'sim-tools stack' }, statusCard, campaignCard)));

    paintLegal();
    var start = memory.phone || randomPhone();
    phoneField.input.value = start;
    st.timer = setInterval(function () {
      if (document.visibilityState === 'visible' && st && st.contactId && !st.sending) refresh({ silent: true });
    }, POLL_MS);
    return useNumber(start);
  }

  function destroy() {
    if (st && st.timer) clearInterval(st.timer);
    st = null;
  }

  if (window.cofinal) {
    cofinal.register('simulador', {
      title: 'Simulador',
      icon: 'flask',
      permission: 'simulator.use',
      nav: true,
      render: render,
      destroy: destroy,
    });
  }
})();
