/*
 * Cofinal · entrenamiento.js
 * Lo que el bot sabe responder, dentro de Configuración: agencias con su
 * horario, días especiales, preguntas frecuentes y el formulario que se le
 * manda al embajador. Cada cambio se guarda al aceptar su ventana.
 */
(function () {
  'use strict';

  var h = ui.h;
  // Lunes primero, domingo al final (0 = domingo, como en el servidor).
  var DAYS = [[1, 'Lunes'], [2, 'Martes'], [3, 'Miércoles'], [4, 'Jueves'], [5, 'Viernes'], [6, 'Sábado'], [0, 'Domingo']];

  function clock(t) {
    var p = t.split(':').map(Number);
    if (p[0] === 12 && !p[1]) return '12:00 m.';
    return (p[0] % 12 || 12) + ':' + String(p[1]).padStart(2, '0') + (p[0] < 12 ? ' a. m.' : ' p. m.');
  }
  function slotsText(slots) {
    return slots.map(function (s) { return clock(s[0]) + ' a ' + clock(s[1]); }).join(' y ');
  }
  /** «Martes a viernes: 8:00 a. m. a 12:00 m.», juntando los días iguales. */
  function weekText(a) {
    var groups = [];
    DAYS.forEach(function (d) {
      var slots = a.hours[d[0]] || [];
      var key = JSON.stringify(slots);
      var last = groups[groups.length - 1];
      if (last && last.key === key && d[0] !== 6) last.to = d[1];
      else groups.push({ key: key, slots: slots, from: d[1], to: null });
    });
    return groups.filter(function (g) { return g.slots.length; }).map(function (g) {
      var name = g.from + (g.to ? ' a ' + g.to.toLowerCase() : '');
      if (g.from === 'Sábado' && a.lastSaturday) name = 'Último sábado del mes';
      return name + ': ' + slotsText(g.slots);
    });
  }
  function dateText(iso) {
    var p = iso.split('-').map(Number);
    var text = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(Date.UTC(p[0], p[1] - 1, p[2])));
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function timeInput(label, value) {
    return h('input', { class: 'input', type: 'time', value: value || '', aria: { label: label } });
  }
  /** Dos franjas (mañana y tarde). read() devuelve las horas o lanza un texto de error. */
  function slotsEditor(name, slots) {
    var ins = [0, 1].map(function (i) {
      var part = i ? 'segunda franja' : 'primera franja';
      return [timeInput(name + ', ' + part + ', abre', slots[i] && slots[i][0]), timeInput(name + ', ' + part + ', cierra', slots[i] && slots[i][1])];
    });
    return {
      el: h('div', { class: 'ent-slots' }, ins.map(function (p) { return h('span', { class: 'ent-slot' }, p[0], h('span', { text: 'a' }), p[1]); })),
      read: function () {
        var last = '';
        return ins.map(function (p) { return [p[0].value, p[1].value]; }).filter(function (s) { return s[0] || s[1]; }).map(function (s) {
          if (!s[0] || !s[1]) throw name + ': falta una hora.';
          if (s[1] <= s[0] || s[0] <= last) throw name + ': revisa las horas, cada franja abre antes de cerrar.';
          last = s[1];
          return s;
        });
      },
    };
  }

  function editor(opts) {
    var error = h('p', { class: 'field__error', role: 'alert', hidden: true });
    ui.modal({
      title: opts.title,
      size: opts.size,
      content: h('div', { class: 'stack' }, opts.body, error),
      actions: [
        { label: 'Cancelar', value: null },
        {
          label: 'Guardar', variant: 'primary', icon: 'check', submit: true, onClick: async function () {
            var value;
            error.hidden = true;
            try {
              value = opts.read();
            } catch (err) {
              if (typeof err !== 'string') throw err;
              error.textContent = err;
              error.hidden = false;
              return false;
            }
            await opts.save(value);
            return true;
          },
        },
      ],
    });
  }

  /**
   * Tarjeta con una lista que se edita por partes. Guarda la lista completa.
   */
  function listCard(o) {
    var items = o.items.slice();
    var host = h('ul', { class: 'ent-list', role: 'list' });
    async function save(next, message) {
      var body = {};
      body[o.key] = next;
      var res = await api.put('/api/admin/settings', body);
      items = ((res && res.values && res.values[o.key]) || next).slice();
      paint();
      ui.toast(message, 'ok');
    }
    function edit(index) {
      o.edit(index === null ? null : items[index], function (value) {
        var next = items.slice();
        if (index === null) next.push(value); else next[index] = value;
        return save(next, 'Guardado. El bot ya lo tiene en cuenta.');
      });
    }
    function paint() {
      ui.clear(host);
      items.forEach(function (it, i) {
        var remove = ui.button('Quitar ' + o.name(it), { variant: 'ghost', size: 'sm', icon: 'trash', iconOnly: true });
        remove.addEventListener('click', async function () {
          var ok = await ui.confirm({ title: '¿Quitar ' + o.name(it) + '?', message: 'El bot dejará de responder con esta información.', confirmText: 'Quitar', danger: true });
          if (ok) ui.withBusy(remove, function () { return save(items.filter(function (_, j) { return j !== i; }), 'Quitado.'); });
        });
        host.appendChild(h('li', { class: 'ent-item' },
          h('div', { class: 'ent-item__text' }, h('p', { class: 'text-strong', text: o.name(it) }),
            o.lines(it).map(function (l) { return h('p', { class: 'text-soft text-sm', text: l }); })),
          o.canEdit ? h('div', { class: 'ent-item__actions' },
            ui.button('Editar ' + o.name(it), { variant: 'ghost', size: 'sm', icon: 'edit', iconOnly: true, onClick: function () { edit(i); } }), remove) : null));
      });
      if (!items.length) host.appendChild(h('li', { class: 'text-soft text-sm', text: o.empty }));
    }
    paint();
    return o.sectionCard({
      title: o.title,
      sub: o.sub,
      body: [
        o.scroll ? h('div', { class: 'ent-scroll', tabindex: '0', role: 'region', aria: { label: o.title } }, host) : host,
        o.canEdit ? h('div', null, ui.button(o.addText, { variant: 'secondary', icon: 'plus', onClick: function () { edit(null); } })) : null,
      ],
    });
  }

  function need(field, message) {
    var v = field.input.value.trim();
    if (!v) { field.input.focus(); throw message; }
    return v;
  }

  function editAgency(a, save) {
    var cur = a || { name: '', city: '', address: '', hours: {}, lastSaturday: false };
    var name = ui.field({ label: 'Nombre', name: 'name', value: cur.name, maxlength: 60 });
    var city = ui.field({ label: 'Municipio', name: 'city', value: cur.city, maxlength: 60 });
    var address = ui.field({ label: 'Dirección', name: 'address', value: cur.address, maxlength: 160 });
    var days = DAYS.map(function (d) { return { day: d[0], name: d[1], ed: slotsEditor(d[1], cur.hours[d[0]] || []) }; });
    var lastSat = ui.toggle({ label: 'El sábado solo abre el último del mes', checked: cur.lastSaturday });
    editor({
      title: a ? 'Agencia ' + a.name : 'Nueva agencia',
      size: 'lg',
      body: [
        h('div', { class: 'form-row' }, name, city), address,
        h('p', { class: 'explain', text: 'Deja vacíos los días que no abre. Si hay jornada continua, llena solo la primera franja.' }),
        h('div', { class: 'ent-days' }, days.map(function (d) { return h('div', { class: 'ent-day' }, h('span', { text: d.name }), d.ed.el); })),
        lastSat,
      ],
      read: function () {
        var hours = {};
        var out = { name: need(name, 'Escribe el nombre.'), city: need(city, 'Escribe el municipio.'), address: address.input.value.trim(), lastSaturday: lastSat.input.checked };
        days.forEach(function (d) { var s = d.ed.read(); if (s.length) hours[d.day] = s; });
        out.hours = hours;
        return out;
      },
      save: save,
    });
  }

  function editSpecial(s, save) {
    var cur = s || { date: '', label: '', hours: [] };
    var date = ui.field({ label: 'Fecha', name: 'date', type: 'date', value: cur.date });
    var label = ui.field({ label: 'Motivo', name: 'label', value: cur.label, maxlength: 40, placeholder: 'Carnavales' });
    var slots = slotsEditor('Ese día', cur.hours);
    editor({
      title: s ? 'Día especial' : 'Nuevo día especial',
      body: [date, label, h('p', { class: 'explain', text: 'Deja las horas vacías si ese día no se atiende.' }), slots.el],
      read: function () { return { date: need(date, 'Elige la fecha.'), label: label.input.value.trim(), hours: slots.read() }; },
      save: save,
    });
  }

  function editFaq(f, save) {
    var cur = f || { question: '', keywords: [], answer: '' };
    var question = ui.field({ label: 'Pregunta', name: 'question', value: cur.question, maxlength: 150, placeholder: '¿Qué requisitos piden?' });
    var keywords = ui.field({
      label: 'Palabras clave, separadas por comas', name: 'keywords', value: cur.keywords.join(', '), maxlength: 600,
      hint: 'Si el mensaje trae alguna de estas palabras o frases, el bot da esta respuesta. No importan las tildes.',
    });
    var answer = ui.field({ label: 'Respuesta del bot', name: 'answer', type: 'textarea', rows: 5, value: cur.answer, maxlength: 700, counter: true });
    editor({
      title: f ? 'Pregunta frecuente' : 'Nueva pregunta frecuente',
      body: [question, keywords, answer],
      read: function () {
        var out = { question: need(question, 'Escribe la pregunta.') };
        out.keywords = need(keywords, 'Escribe al menos una palabra clave.').split(',').map(function (k) { return k.trim(); }).filter(Boolean);
        out.answer = need(answer, 'Escribe la respuesta.');
        return out;
      },
      save: save,
    });
  }

  /** Tarjetas para Configuración. Vacío si el servidor aún no las conoce. */
  function cards(o) {
    var v = o.values;
    if (!Array.isArray(v.agency_info)) return [];
    var base = { canEdit: o.canEdit, sectionCard: o.sectionCard };
    var form = ui.field({
      label: 'Enlace del formulario', name: 'followup_form', type: 'url', inputmode: 'url', maxlength: 500, placeholder: 'https://',
      value: v.followup_form_url || '', disabled: !o.canEdit, hint: 'Vacío: no se manda nada.',
    });
    return [
      listCard(Object.assign({
        key: 'agency_info', items: v.agency_info, title: 'Agencias y horarios', scroll: true,
        sub: 'El bot responde con esto cuando preguntan horario o dirección, y no le pregunta al embajador los días que su agencia no abre.',
        name: function (a) { return a.name; },
        lines: function (a) { return [a.address].concat(weekText(a)).filter(Boolean); },
        empty: 'Aún no hay agencias.', addText: 'Agregar agencia', edit: editAgency,
      }, base)),
      listCard(Object.assign({
        key: 'agency_special_days', items: v.agency_special_days || [], title: 'Días especiales',
        sub: 'Valen para todas las agencias. Los festivos de Colombia ya se cuentan como cerrados.',
        name: function (s) { return dateText(s.date); },
        lines: function (s) { return [(s.label ? s.label + ': ' : '') + (s.hours.length ? slotsText(s.hours) : 'no se atiende')]; },
        empty: 'No hay días especiales.', addText: 'Agregar día', edit: editSpecial,
      }, base)),
      listCard(Object.assign({
        key: 'bot_faqs', items: v.bot_faqs || [], title: 'Preguntas frecuentes',
        sub: 'Lo que no esté aquí ni en los horarios, el bot lo deja para el asesor.',
        name: function (f) { return f.question; },
        lines: function (f) { return [f.answer, 'Palabras clave: ' + f.keywords.join(', ')]; },
        empty: 'Aún no hay preguntas.', addText: 'Agregar pregunta', edit: editFaq,
      }, base)),
      o.sectionCard({
        title: 'Seguimiento al embajador',
        sub: 'Al otro día se le pregunta cómo le fue. Si no le contestaron, se le pregunta otra vez al día siguiente; si ya lo atendió, a los tres días. Cuando cuenta el resultado, recibe este formulario.',
        canEdit: o.canEdit,
        body: [form],
        collect: function () {
          form.setError(null);
          var url = form.input.value.trim();
          if (url && !/^https:\/\/[^\s]+\.[^\s]+/.test(url)) { form.setError('Debe empezar por https:// o quedar vacío.'); form.input.focus(); return null; }
          return { followup_form_url: url };
        },
      }),
    ];
  }

  window.entrenamiento = { cards: cards };
})();
