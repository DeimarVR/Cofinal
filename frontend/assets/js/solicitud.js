/*
 * Cofinal · solicitud.js
 * Formulario público: GET /api/public/solicitudes/opciones (municipios con
 * embajador y qué necesita) y POST /api/public/solicitudes.
 */
(function () {
  'use strict';

  var API = '/api/public/solicitudes';
  var $ = function (id) { return document.getElementById(id); };
  var form = $('sol-form');
  var send = $('sol-send');
  var fields = ['nombre', 'celular', 'municipio', 'necesidad', 'datos'];
  var CODE_FIELD = { BAD_NAME: 'nombre', BAD_PHONE: 'celular', BAD_PLACE: 'municipio', BAD_NEED: 'necesidad', NO_CONSENT: 'datos' };

  function setError(name, text) {
    var el = $('sol-' + name + '-error');
    var input = $('sol-' + name);
    if (el) { el.textContent = text || ''; el.hidden = !text; }
    if (input) {
      if (text) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', 'sol-' + name + '-error'); }
      else { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); }
    }
  }
  function general(text) { var el = $('sol-error'); el.textContent = text || ''; el.hidden = !text; }
  function clearErrors() { fields.forEach(function (f) { setError(f, null); }); general(null); }

  function option(value, label) {
    var o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    return o;
  }

  async function loadOptions() {
    var sel = $('sol-municipio');
    var need = $('sol-necesidad');
    try {
      var res = await fetch(API + '/opciones', { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error('opciones');
      var data = await res.json();
      sel.textContent = '';
      sel.appendChild(option('', (data.municipios || []).length ? 'Elija su municipio' : 'Aún no hay municipios disponibles'));
      var groups = {};
      (data.municipios || []).forEach(function (m) {
        if (!groups[m.department]) {
          groups[m.department] = document.createElement('optgroup');
          groups[m.department].label = m.department;
          sel.appendChild(groups[m.department]);
        }
        groups[m.department].appendChild(option(m.name, m.name));
      });
      (data.necesidades || []).forEach(function (n) { need.appendChild(option(n, n)); });
      if (data.politica && /^https:\/\//.test(data.politica)) $('sol-politica').href = data.politica;
    } catch (_) {
      sel.textContent = '';
      sel.appendChild(option('', 'No pudimos cargar los municipios'));
      general('No pudimos cargar el formulario. Revise su conexión y recargue la página.');
    }
  }

  function validate(body) {
    var ok = true;
    if (body.nombre.length < 3) { setError('nombre', 'Escriba su nombre y apellido.'); ok = false; }
    if (body.celular.replace(/\D/g, '').length < 10) { setError('celular', 'Escriba su celular de 10 dígitos.'); ok = false; }
    if (!body.municipio) { setError('municipio', 'Elija su municipio.'); ok = false; }
    if (!body.necesidad) { setError('necesidad', 'Elija qué necesita.'); ok = false; }
    if (!body.autorizaDatos) { setError('datos', 'Para que lo contactemos, marque la autorización de datos.'); ok = false; }
    return ok;
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    clearErrors();
    var body = {
      nombre: $('sol-nombre').value.trim(),
      celular: $('sol-celular').value.trim(),
      municipio: $('sol-municipio').value,
      necesidad: $('sol-necesidad').value,
      mensaje: $('sol-mensaje').value.trim(),
      autorizaDatos: $('sol-datos').checked,
      autorizaWhatsapp: $('sol-promos').checked,
      empresa: $('sol-empresa').value,
    };
    var page = document.referrer || window.location.href;
    if (/^https?:\/\//.test(page)) body.pagina = page.slice(0, 300);
    if (!validate(body)) {
      var first = form.querySelector('[aria-invalid="true"]');
      if (first) first.focus();
      return;
    }
    send.disabled = true;
    send.querySelector('.btn__text').textContent = 'Enviando…';
    try {
      var res = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
      });
      var data = null;
      try { data = await res.json(); } catch (_) { data = null; }
      if (!res.ok) {
        var field = data && CODE_FIELD[data.code];
        var msg = (data && data.error) || 'No pudimos enviar su solicitud. Intente de nuevo.';
        if (field) { setError(field, msg); var el = $('sol-' + field); if (el) el.focus(); } else general(msg);
        return;
      }
      form.hidden = true;
      $('sol-done-text').textContent = (data && data.message) || '¡Gracias! Un embajador de Cofinal se comunicará con usted muy pronto.';
      $('sol-done').hidden = false;
      $('sol-done').focus();
    } catch (_) {
      general('No hay conexión. Revise su internet e intente de nuevo.');
    } finally {
      send.disabled = false;
      send.querySelector('.btn__text').textContent = 'Enviar solicitud';
    }
  });

  loadOptions();
})();
