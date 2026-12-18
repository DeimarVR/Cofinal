/*
 * Cofinal · ui.js
 * Componentes compartidos del panel. Expone window.ui.
 * Nunca usa innerHTML: todo se construye con nodos y textContent.
 * Firmas, ejemplos y reglas en docs/FRONTEND.md.
 *
 * Se carga en el <head> (sin defer) para aplicar el tema antes de pintar;
 * no toca document.body hasta que se llama una función.
 */
(function () {
  'use strict';

  var TZ = 'America/Bogota';
  var LOCALE = 'es-CO';
  var uidCounter = 0;

  /* ---------------------------------------------------------------------
   * Tema: claro por defecto. 'light' | 'dark' | 'auto' (según el equipo).
   * ------------------------------------------------------------------- */
  var THEME_KEY = 'cofinal.theme';
  function getTheme() {
    try {
      var t = window.localStorage.getItem(THEME_KEY);
      return t === 'dark' || t === 'auto' ? t : 'light';
    } catch (_) {
      return 'light';
    }
  }
  function setTheme(value) {
    var t = value === 'dark' || value === 'auto' ? value : 'light';
    try { window.localStorage.setItem(THEME_KEY, t); } catch (_) { /* modo privado */ }
    document.documentElement.setAttribute('data-theme', t);
  }
  document.documentElement.setAttribute('data-theme', getTheme());

  /* ---------------------------------------------------------------------
   * Constructor de nodos
   * ------------------------------------------------------------------- */
  var BOOL_PROPS = ['checked', 'disabled', 'selected', 'readOnly', 'readonly', 'required', 'multiple', 'hidden', 'open', 'autofocus'];
  var URL_ATTRS = ['href', 'src', 'action', 'formaction', 'xlink:href'];

  function uid(prefix) {
    uidCounter += 1;
    return (prefix || 'ui') + '-' + uidCounter;
  }

  function safeUrl(value) {
    var v = String(value).trim();
    if (v === '' || v.charAt(0) === '/' || v.charAt(0) === '#' || v.charAt(0) === '?' || v.charAt(0) === '.') {
      return v.indexOf('//') !== 0;
    }
    var lower = v.toLowerCase();
    return /^(https?:|mailto:|tel:|blob:|otpauth:)/.test(lower) || /^data:image\/(png|jpeg|gif|webp);/.test(lower);
  }

  function append(parent, child) {
    if (child === null || child === undefined || child === false || child === true) return;
    if (Array.isArray(child)) {
      child.forEach(function (c) { append(parent, c); });
      return;
    }
    if (child instanceof Node) {
      parent.appendChild(child);
      return;
    }
    parent.appendChild(document.createTextNode(String(child)));
  }

  function applyAttrs(el, attrs) {
    Object.keys(attrs).forEach(function (key) {
      var v = attrs[key];
      if (v === undefined || v === null || v === false) return;
      if (key === 'html' || key === 'innerHTML' || key === 'outerHTML') {
        throw new Error('ui.h no acepta HTML: usa text o nodos hijos');
      }
      if (key === 'class' || key === 'className') {
        var cls = Array.isArray(v) ? v.filter(Boolean).join(' ') : String(v);
        if (cls) el.setAttribute('class', cls);
        return;
      }
      if (key === 'text') { el.textContent = String(v); return; }
      if (key === 'style') {
        if (typeof v !== 'object') throw new Error('ui.h: style debe ser un objeto (la CSP no deja usar style="")');
        Object.keys(v).forEach(function (prop) {
          if (prop.indexOf('--') === 0) el.style.setProperty(prop, v[prop]);
          else el.style[prop] = v[prop];
        });
        return;
      }
      if (key === 'dataset') {
        Object.keys(v).forEach(function (k) { if (v[k] !== undefined && v[k] !== null) el.dataset[k] = String(v[k]); });
        return;
      }
      if (key === 'aria') {
        Object.keys(v).forEach(function (k) {
          if (v[k] !== undefined && v[k] !== null && v[k] !== false) el.setAttribute('aria-' + k, String(v[k]));
        });
        return;
      }
      if (/^on[A-Z]/.test(key)) {
        if (typeof v === 'function') el.addEventListener(key.slice(2).toLowerCase(), v);
        return;
      }
      if (key === 'value') { el.value = v; return; }
      if (key === 'for') { el.htmlFor = String(v); return; }
      if (BOOL_PROPS.indexOf(key) >= 0) {
        if (key === 'readonly') el.readOnly = Boolean(v);
        else el[key] = Boolean(v);
        if (v) el.setAttribute(key.toLowerCase(), '');
        return;
      }
      if (URL_ATTRS.indexOf(key) >= 0 && !safeUrl(v)) return;
      if (v === true) { el.setAttribute(key, ''); return; }
      el.setAttribute(key, String(v));
    });
  }

  /**
   * h(tag, attrs, ...children) → HTMLElement
   * attrs: class (texto o lista), text, on* (onClick…), dataset, aria, style (objeto),
   * value, for, booleanos (disabled, checked…), y cualquier atributo normal.
   */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    var value;
    if (attrs) {
      if (tag === 'select' && 'value' in attrs) {
        value = attrs.value;
        attrs = Object.assign({}, attrs);
        delete attrs.value;
      }
      applyAttrs(el, attrs);
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    if (value !== undefined && value !== null) el.value = String(value);
    return el;
  }

  function clear(el) {
    while (el && el.firstChild) el.removeChild(el.firstChild);
    return el;
  }

  /** Escapa texto para el caso raro en que necesites una cadena HTML. Prefiere h(). */
  function escape(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ---------------------------------------------------------------------
   * Íconos (trazos propios, 24×24, línea de 1,8)
   * 'M…' = path, 'c:x,y,r' = círculo, 'f:x,y,r' = círculo relleno, 'r:x,y,w,h,rx' = rectángulo
   * ------------------------------------------------------------------- */
  var ICONS = {
    home: ['M3.5 10.5 12 3.5l8.5 7', 'M5.5 9v10.5a1 1 0 0 0 1 1H10v-6h4v6h3.5a1 1 0 0 0 1-1V9'],
    chat: ['M20.5 11.5a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.4-4.3A8.5 8.5 0 1 1 20.5 11.5Z', 'M8.5 10h7', 'M8.5 13.5h4.5'],
    users: ['c:9,8,3.5', 'M2.5 20a6.5 6.5 0 0 1 13 0', 'M15.5 4.6a3.5 3.5 0 0 1 0 6.8', 'M18 14a6.5 6.5 0 0 1 3.5 6'],
    megaphone: ['M3.5 10v4a1 1 0 0 0 1 1H7l8 4.5V5.5L7 10H4.5a1 1 0 0 0-1 1', 'M18.5 9.5a3.5 3.5 0 0 1 0 5', 'M7.5 15.5 9 20.5h2.5'],
    history: ['M3.5 12a8.5 8.5 0 1 0 2.6-6.1', 'M3.5 4.5V9H8', 'M12 7.5V12l3 2'],
    shieldUser: ['M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6L12 3Z', 'c:12,10,2.4', 'M8.2 16.4a4.4 4.4 0 0 1 7.6 0'],
    sliders: ['M4 6.5h9', 'M18.5 6.5H20', 'c:16,6.5,2.2', 'M4 12h3', 'M12.5 12H20', 'c:10,12,2.2', 'M4 17.5h10', 'M19.5 17.5H20', 'c:17,17.5,2.2'],
    scroll: ['M7 3h7.5L19 7.5V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z', 'M14 3v5h5', 'M9 12.5h6.5', 'M9 16.5h6.5'],
    flask: ['M9 3.5h6', 'M10 3.5V9l-5.6 9.4A1.7 1.7 0 0 0 5.9 21h12.2a1.7 1.7 0 0 0 1.5-2.6L14 9V3.5', 'M7.3 15h9.4'],
    user: ['c:12,8,4', 'M4 21a8 8 0 0 1 16 0'],
    userPlus: ['c:10,8,4', 'M2.5 21a7.5 7.5 0 0 1 15 0', 'M19 8v6', 'M16 11h6'],
    more: ['r:4,4,6.5,6.5,1.8', 'r:13.5,4,6.5,6.5,1.8', 'r:4,13.5,6.5,6.5,1.8', 'r:13.5,13.5,6.5,6.5,1.8'],
    dots: ['f:12,5.5,1.6', 'f:12,12,1.6', 'f:12,18.5,1.6'],
    check: ['M5 12.5l4.5 4.5L19 7.5'],
    checkCircle: ['c:12,12,9', 'M8 12.3l2.8 2.8L16.2 9.5'],
    x: ['M6 6l12 12', 'M18 6 6 18'],
    xCircle: ['c:12,12,9', 'M9 9l6 6', 'M15 9l-6 6'],
    alert: ['M12 3.5 2.5 20h19L12 3.5Z', 'M12 10v4.5', 'f:12,17.4,1.1'],
    info: ['c:12,12,9', 'M12 11v5.5', 'f:12,7.8,1.1'],
    copy: ['r:9,9,11.5,11.5,2', 'M5 15H4.5A1 1 0 0 1 3.5 14V4.5a1 1 0 0 1 1-1H14a1 1 0 0 1 1 1V5'],
    eye: ['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z', 'c:12,12,3'],
    eyeOff: ['M3 3l18 18', 'M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1', 'M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a9.8 9.8 0 0 0 5.4-1.6', 'M9.9 9.9a3 3 0 0 0 4.2 4.2'],
    logout: ['M14.5 4H18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3.5', 'M9.5 16.5 5 12l4.5-4.5', 'M5 12h10.5'],
    lock: ['r:5,10.5,14,10.5,2', 'M8 10.5V7.5a4 4 0 0 1 8 0v3', 'M12 14.5v2.5'],
    laptop: ['r:4,5,16,11,1.5', 'M2 19.5h20'],
    phone: ['r:7,2.5,10,19,2.2', 'M11 18h2'],
    refresh: ['M20 12a8 8 0 1 1-2.4-5.7', 'M20 4v5h-5'],
    chevronRight: ['M9 5l7 7-7 7'],
    chevronLeft: ['M15 5l-7 7 7 7'],
    chevronDown: ['M6 9l6 6 6-6'],
    arrowLeft: ['M19.5 12h-15', 'M10.5 6l-6 6 6 6'],
    plus: ['M12 5v14', 'M5 12h14'],
    search: ['c:11,11,6.5', 'M20 20l-4.2-4.2'],
    download: ['M12 4v11', 'M7 10.5l5 5 5-5', 'M5 20h14'],
    upload: ['M12 20V9', 'M7 13.5l5-5 5 5', 'M5 4h14'],
    trash: ['M4 7h16', 'M9.5 7V4.5h5V7', 'M6 7l1 13h10l1-13', 'M10 11v5.5', 'M14 11v5.5'],
    edit: ['M4 20h4L19 9l-4-4L4 16v4Z', 'M13.5 6.5l4 4'],
    key: ['c:8,15,4', 'M11 12l8.5-8.5', 'M16 7l2.5 2.5', 'M18.5 4.5 21 7'],
    shield: ['M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6L12 3Z'],
    shieldCheck: ['M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6L12 3Z', 'M8.5 12l2.5 2.5 4.5-5'],
    clock: ['c:12,12,9', 'M12 7v5l3 2'],
    send: ['M21 3 10 14', 'M21 3l-6.5 18-4.5-7-7-4.5L21 3Z'],
    bell: ['M6 16v-5a6 6 0 0 1 12 0v5l2 2H4l2-2Z', 'M10 20.5a2 2 0 0 0 4 0'],
    calendar: ['r:3.5,5,17,15.5,2', 'M3.5 10h17', 'M8 3v4', 'M16 3v4'],
    filter: ['M4 5h16l-6 8v6l-4-2v-4L4 5Z'],
    external: ['M14 4h6v6', 'M20 4l-9 9', 'M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5'],
    signal: ['M5 20v-4', 'M10 20v-8', 'M15 20v-12', 'M20 20V4'],
    ban: ['c:12,12,9', 'M5.6 5.6l12.8 12.8'],
    inbox: ['M3.5 13.5 6.5 5h11l3 8.5V19a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-5.5Z', 'M3.5 13.5H8.5l1 2h5l1-2h5'],
    cone: ['M10 3.5h4L19 19H5L10 3.5Z', 'M7.6 11.5h8.8', 'M6.4 15.5h11.2', 'M3 20.5h18'],
    qr: ['r:3.5,3.5,7,7,1', 'r:13.5,3.5,7,7,1', 'r:3.5,13.5,7,7,1', 'M14 14h2.5v2.5H14z', 'M18 18h2.5v2.5H18z', 'M18 14h2.5', 'M14 18v2.5'],
    sun: ['c:12,12,4', 'M12 2.5v2', 'M12 19.5v2', 'M2.5 12h2', 'M19.5 12h2', 'M5.3 5.3l1.4 1.4', 'M17.3 17.3l1.4 1.4', 'M5.3 18.7l1.4-1.4', 'M17.3 6.7l1.4-1.4'],
    wifiOff: ['M3 3l18 18', 'M8.5 16.5a5 5 0 0 1 7 0', 'M5 12.5a10 10 0 0 1 5.2-2.6', 'M15.8 10.2A10 10 0 0 1 19 12.5', 'M2 9a15 15 0 0 1 4.2-2.6', 'M11 4.6A15 15 0 0 1 22 9', 'f:12,20,1.1'],
  };

  var SVG_NS = 'http://www.w3.org/2000/svg';
  function svgEl(name, attrs) {
    var el = document.createElementNS(SVG_NS, name);
    Object.keys(attrs).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    return el;
  }

  /** icon(nombre, { size, label }) → <svg>. Sin label es decorativo (aria-hidden). */
  function icon(name, opts) {
    var o = opts || {};
    var parts = ICONS[name] || ICONS.info;
    var size = String(o.size || 20);
    var svg = svgEl('svg', {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      class: 'icon icon--' + name + (o.className ? ' ' + o.className : ''),
      focusable: 'false',
    });
    if (o.label) {
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', o.label);
    } else {
      svg.setAttribute('aria-hidden', 'true');
    }
    parts.forEach(function (p) {
      var n;
      if (p.indexOf('c:') === 0 || p.indexOf('f:') === 0) {
        n = p.slice(2).split(',');
        var circle = svgEl('circle', { cx: n[0], cy: n[1], r: n[2] });
        if (p.charAt(0) === 'f') { circle.setAttribute('fill', 'currentColor'); circle.setAttribute('stroke', 'none'); }
        svg.appendChild(circle);
      } else if (p.indexOf('r:') === 0) {
        n = p.slice(2).split(',');
        svg.appendChild(svgEl('rect', { x: n[0], y: n[1], width: n[2], height: n[3], rx: n[4] || 0 }));
      } else {
        svg.appendChild(svgEl('path', { d: p }));
      }
    });
    return svg;
  }

  /** Marca de Cofinal en SVG (la misma de assets/img/logo.svg). */
  function logoMark(opts) {
    var o = opts || {};
    var svg = svgEl('svg', { viewBox: '0 0 48 48', class: 'brand__mark' + (o.className ? ' ' + o.className : ''), focusable: 'false' });
    if (o.label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', o.label); } else svg.setAttribute('aria-hidden', 'true');
    svg.appendChild(svgEl('path', { d: 'M15 5h18a11 11 0 0 1 11 11v10a11 11 0 0 1-11 11H21.5L12 44.5V36.4A11 11 0 0 1 4 26V16A11 11 0 0 1 15 5Z', fill: '#13242e' }));
    svg.appendChild(svgEl('rect', { x: '13', y: '23', width: '5.5', height: '7', rx: '1.5', fill: '#bfe3ee' }));
    svg.appendChild(svgEl('rect', { x: '21.25', y: '18.5', width: '5.5', height: '11.5', rx: '1.5', fill: '#bfe3ee' }));
    svg.appendChild(svgEl('rect', { x: '29.5', y: '13', width: '5.5', height: '17', rx: '1.5', fill: '#d6127e' }));
    return svg;
  }

  /* ---------------------------------------------------------------------
   * Avisos flotantes
   * ------------------------------------------------------------------- */
  var toastRegion = null;
  function ensureToastRegion() {
    if (toastRegion && document.body.contains(toastRegion)) return toastRegion;
    toastRegion = h('div', { class: 'toast-region', aria: { live: 'polite', relevant: 'additions' } });
    document.body.appendChild(toastRegion);
    return toastRegion;
  }

  /** toast(mensaje, tipo = 'info' | 'ok' | 'warn' | 'error', { timeout }) */
  function toast(message, kind, opts) {
    var k = kind || 'info';
    var o = opts || {};
    var region = ensureToastRegion();
    var iconName = k === 'ok' ? 'checkCircle' : k === 'error' ? 'xCircle' : k === 'warn' ? 'alert' : 'info';
    var el = h('div', { class: 'toast toast--' + k, role: k === 'error' ? 'alert' : 'status' });
    var timer = null;
    function dismiss() {
      if (!el.parentNode) return;
      el.classList.add('is-leaving');
      setTimeout(function () { el.remove(); }, 200);
    }
    function arm() {
      clearTimeout(timer);
      timer = setTimeout(dismiss, o.timeout || (k === 'error' ? 7000 : k === 'warn' ? 6000 : 4000));
    }
    append(el, [
      icon(iconName),
      h('div', { class: 'toast__text', text: String(message || '') }),
      h('button', { type: 'button', class: 'toast__close', aria: { label: 'Cerrar aviso' }, onClick: dismiss }, icon('x')),
    ]);
    el.addEventListener('mouseenter', function () { clearTimeout(timer); });
    el.addEventListener('mouseleave', arm);
    while (region.children.length >= 3) region.firstChild.remove();
    region.appendChild(el);
    arm();
    return { dismiss: dismiss };
  }

  /** Muestra el mensaje de un error de api.js (si no se manejó ya). */
  function showError(err, fallback) {
    if (err && err.handled) return;
    var msg = (err && err.message) || fallback || 'Algo falló. Intenta de nuevo.';
    toast(msg, 'error');
  }

  /* ---------------------------------------------------------------------
   * Botón ocupado
   * ------------------------------------------------------------------- */
  function setBusy(button, busy) {
    if (!button) return;
    button.classList.toggle('is-busy', Boolean(busy));
    button.disabled = Boolean(busy);
    if (busy) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  }

  /** Ejecuta fn() con el botón ocupado; muestra el error si falla. Devuelve el resultado o undefined. */
  async function withBusy(button, fn) {
    setBusy(button, true);
    try {
      return await fn();
    } catch (err) {
      showError(err);
      return undefined;
    } finally {
      setBusy(button, false);
    }
  }

  function button(label, opts) {
    var o = opts || {};
    var cls = ['btn'];
    if (o.variant) cls.push('btn--' + o.variant);
    if (o.size) cls.push('btn--' + o.size);
    if (o.block) cls.push('btn--block');
    if (o.iconOnly) cls.push('btn--icon');
    if (o.className) cls.push(o.className);
    var tag = o.href ? 'a' : 'button';
    var attrs = { class: cls, onClick: o.onClick, aria: { label: o.iconOnly ? label : o.ariaLabel } };
    if (o.href) attrs.href = o.href;
    else attrs.type = o.type || 'button';
    if (o.disabled) attrs.disabled = true;
    if (o.title) attrs.title = o.title;
    return h(tag, attrs, o.icon ? icon(o.icon) : null, o.iconOnly ? null : h('span', { class: 'btn__text', text: label }));
  }

  /* ---------------------------------------------------------------------
   * Diálogos
   * ------------------------------------------------------------------- */
  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function focusables(root) {
    return Array.prototype.filter.call(root.querySelectorAll(FOCUSABLE), function (el) {
      return el.offsetParent !== null || el === document.activeElement;
    });
  }

  /**
   * modal({ title, icon, tone, content, actions, size, dismissible, initialFocus, onClose, className })
   *   actions: [{ label, variant, icon, submit, value, onClick(ctx) }]
   *     onClick puede devolver una promesa; si devuelve false el diálogo no se cierra.
   *     submit: true → es la acción de Enter (el cuerpo va dentro de un <form>).
   * Devuelve { el, body, foot, close(valor), closed: Promise<valor>, setBusy(bool) }.
   * Escape y el fondo cierran con valor null (salvo dismissible: false).
   */
  function modal(opts) {
    var o = opts || {};
    var titleId = uid('dlg-title');
    var dismissible = o.dismissible !== false;
    var previous = document.activeElement;
    var resolveClosed;
    var closed = new Promise(function (resolve) { resolveClosed = resolve; });
    var isClosed = false;
    var busy = false;

    var dialog = h('dialog', {
      class: ['dialog', o.size ? 'dialog--' + o.size : null, o.className],
      aria: { labelledby: o.title ? titleId : null, label: o.title ? null : o.ariaLabel || 'Diálogo' },
    });
    var form = h('form', { method: 'dialog', novalidate: true, class: 'dialog__form' });
    form.style.display = 'contents';
    var head = h('div', { class: 'dialog__head' });
    if (o.icon) {
      head.appendChild(h('div', { class: ['dialog__icon', o.tone ? 'dialog__icon--' + o.tone : null] }, icon(o.icon)));
    }
    head.appendChild(h('h2', { class: 'dialog__title', id: titleId, text: o.title || '' }));
    if (dismissible) {
      head.appendChild(h('button', {
        type: 'button',
        class: 'btn btn--ghost btn--icon dialog__close',
        aria: { label: 'Cerrar' },
        onClick: function () { close(null); },
      }, icon('x')));
    }
    var body = h('div', { class: 'dialog__body' });
    append(body, typeof o.content === 'string' ? h('p', { text: o.content }) : o.content);
    var foot = h('div', { class: 'dialog__foot' });
    var actionButtons = [];
    var submitAction = null;

    (o.actions || []).forEach(function (action) {
      var btn = button(action.label, {
        variant: action.variant || 'secondary',
        icon: action.icon,
        type: action.submit ? 'submit' : 'button',
      });
      if (action.submit) submitAction = { action: action, btn: btn };
      else btn.addEventListener('click', function () { run(action, btn); });
      actionButtons.push(btn);
      foot.appendChild(btn);
    });

    async function run(action, btn) {
      if (busy) return;
      if (!action.onClick) { close(action.value === undefined ? null : action.value); return; }
      setBusyAll(true, btn);
      var result;
      try {
        result = await action.onClick(ctx);
      } catch (err) {
        setBusyAll(false, btn);
        showError(err);
        return;
      }
      setBusyAll(false, btn);
      if (result === false) return;
      close(result === undefined ? (action.value === undefined ? true : action.value) : result);
    }

    function setBusyAll(state, active) {
      busy = state;
      actionButtons.forEach(function (b) {
        if (b === active) setBusy(b, state);
        else b.disabled = state;
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (submitAction) run(submitAction.action, submitAction.btn);
    });

    // Teclado en pantalla (iPhone y Android lo ponen encima de la página): la hoja
    // inferior sube para que el campo y los botones queden a la vista.
    var vv = window.visualViewport;
    function fitToKeyboard() {
      if (!vv) return;
      var hidden = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      if (hidden > 80 && window.matchMedia('(max-width: 599px)').matches) {
        dialog.style.marginBottom = Math.round(hidden) + 'px';
        dialog.style.maxHeight = Math.round(vv.height * 0.96) + 'px';
      } else {
        dialog.style.marginBottom = '';
        dialog.style.maxHeight = '';
      }
    }
    if (vv) {
      vv.addEventListener('resize', fitToKeyboard);
      vv.addEventListener('scroll', fitToKeyboard);
    }

    function close(value) {
      if (isClosed) return;
      isClosed = true;
      if (vv) {
        vv.removeEventListener('resize', fitToKeyboard);
        vv.removeEventListener('scroll', fitToKeyboard);
      }
      try { dialog.close(); } catch (_) { /* ya cerrado */ }
      dialog.remove();
      if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
        try { previous.focus({ preventScroll: true }); } catch (_) { /* nada */ }
      }
      if (typeof o.onClose === 'function') o.onClose(value);
      resolveClosed(value);
    }

    dialog.addEventListener('cancel', function (e) {
      e.preventDefault();
      if (dismissible && !busy) close(null);
    });
    dialog.addEventListener('click', function (e) {
      if (e.target !== dialog || !dismissible || busy) return;
      var r = dialog.getBoundingClientRect();
      var inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) close(null);
    });
    // Trampa de foco: Tab no sale del diálogo.
    dialog.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var list = focusables(dialog);
      if (!list.length) { e.preventDefault(); return; }
      var first = list[0];
      var last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });

    form.appendChild(head);
    form.appendChild(body);
    if (actionButtons.length) form.appendChild(foot);
    dialog.appendChild(form);
    document.body.appendChild(dialog);
    dialog.showModal();

    var target = null;
    if (o.initialFocus instanceof Element) target = o.initialFocus;
    else if (typeof o.initialFocus === 'string') target = dialog.querySelector(o.initialFocus);
    if (!target) target = body.querySelector('input:not([type="hidden"]):not([disabled]), select, textarea');
    if (!target) target = submitAction ? submitAction.btn : actionButtons[actionButtons.length - 1] || head.querySelector('button');
    if (target) setTimeout(function () { target.focus(); }, 30);

    var ctx = {
      el: dialog,
      body: body,
      foot: foot,
      close: close,
      closed: closed,
      setBusy: function (state) { setBusyAll(state, submitAction ? submitAction.btn : null); },
    };
    return ctx;
  }

  /** confirm({ title, message, confirmText, cancelText, danger, icon }) → Promise<boolean> */
  function confirmDialog(opts) {
    var o = opts || {};
    var dlg = modal({
      title: o.title || '¿Confirmas?',
      icon: o.icon || (o.danger ? 'alert' : 'info'),
      tone: o.danger ? 'danger' : null,
      size: 'sm',
      content: typeof o.message === 'string' ? h('p', { text: o.message }) : o.message,
      initialFocus: o.danger ? '.dialog__foot .btn--secondary' : null,
      actions: [
        { label: o.cancelText || 'Cancelar', variant: 'secondary', value: false },
        { label: o.confirmText || 'Confirmar', variant: o.danger ? 'danger' : 'primary', submit: true, value: true },
      ],
    });
    return dlg.closed.then(function (v) { return v === true; });
  }

  /**
   * askCode({ title, message, confirmText, danger, onSubmit }) → Promise<string|null|resultado>
   * Pide el código de 6 dígitos de la app de autenticación (verificación reforzada).
   * Sin onSubmit: resuelve con el código o null si cancela.
   * Con onSubmit(code): lo llama dentro del diálogo; si el servidor responde
   * BAD_CODE o 429, muestra el error ahí mismo y deja reintentar. Resuelve con
   * lo que devuelva onSubmit (o true), o null si cancela.
   */
  function askCode(opts) {
    var o = opts || {};
    var f = field({
      label: 'Código de 6 dígitos',
      name: 'code',
      type: 'text',
      inputmode: 'numeric',
      autocomplete: 'one-time-code',
      maxlength: 6,
      placeholder: '······',
      className: 'input--code',
      hint: 'Ábrelo en Google Authenticator o Microsoft Authenticator. Cambia cada 30 segundos.',
    });
    f.input.addEventListener('input', function () {
      var clean = f.input.value.replace(/\D/g, '').slice(0, 6);
      if (clean !== f.input.value) f.input.value = clean;
      f.setError(null);
    });
    var content = h('div', { class: 'stack' },
      h('p', { class: 'text-soft', text: o.message || 'Para seguir, escribe el código que muestra tu aplicación de autenticación.' }),
      f);
    var dlg = modal({
      title: o.title || 'Confirma que eres tú',
      icon: 'shieldCheck',
      tone: o.danger ? 'danger' : null,
      size: 'sm',
      content: content,
      initialFocus: f.input,
      actions: [
        { label: 'Cancelar', variant: 'secondary', value: null },
        {
          label: o.confirmText || 'Confirmar',
          variant: o.danger ? 'danger' : 'primary',
          submit: true,
          onClick: async function () {
            var code = f.input.value.replace(/\D/g, '');
            if (!/^\d{6}$/.test(code)) {
              f.setError('Escribe los 6 dígitos del código.');
              f.input.focus();
              return false;
            }
            if (typeof o.onSubmit !== 'function') return code;
            try {
              var result = await o.onSubmit(code);
              return result === undefined ? true : result;
            } catch (err) {
              if (err && err.handled) return null;
              f.setError((err && err.message) || 'No se pudo verificar el código.');
              f.input.value = '';
              f.input.focus();
              return false;
            }
          },
        },
      ],
    });
    return dlg.closed;
  }

  /** actionSheet({ title, actions: [{ label, hint, icon, danger, onClick, href }] }) */
  function actionSheet(opts) {
    var o = opts || {};
    var dlg;
    var list = h('ul', { class: 'action-list', role: 'list' });
    (o.actions || []).filter(Boolean).forEach(function (a) {
      if (a.hidden) return;
      var content = [
        a.icon ? icon(a.icon) : null,
        h('span', { class: 'grow' }, a.label, a.hint ? h('span', { class: 'action-item__hint', text: a.hint }) : null),
      ];
      var item = a.href
        ? h('a', { class: ['action-item', a.danger ? 'action-item--danger' : null], href: a.href, onClick: function () { dlg.close(null); } }, content)
        : h('button', {
          type: 'button',
          class: ['action-item', a.danger ? 'action-item--danger' : null],
          onClick: function () {
            dlg.close(null);
            if (typeof a.onClick === 'function') setTimeout(a.onClick, 0);
          },
        }, content);
      list.appendChild(h('li', null, item));
    });
    var body = h('div', null, o.message ? h('p', { class: 'text-soft text-sm', text: o.message }) : null, list);
    dlg = modal({ title: o.title || 'Opciones', size: 'sm', content: body, className: 'dialog--actions' });
    dlg.body.style.paddingLeft = '0';
    dlg.body.style.paddingRight = '0';
    if (o.message) {
      body.firstChild.style.padding = '0 20px 8px';
    }
    return dlg;
  }

  /* ---------------------------------------------------------------------
   * Formularios
   * ------------------------------------------------------------------- */
  function normalizeOptions(options) {
    return (options || []).map(function (opt) {
      if (opt && typeof opt === 'object') return opt;
      return { value: String(opt), label: String(opt) };
    });
  }

  /**
   * field({ label, name, type, value, hint, placeholder, required, optional, options,
   *         rows, maxlength, minlength, min, max, step, autocomplete, inputmode,
   *         pattern, readonly, disabled, counter, className, attrs, id })
   * type: text | email | password | number | date | time | url | tel | search | select | textarea
   * Devuelve el contenedor .field con: .input (el control), .setError(msg|null), .getValue()
   */
  function field(opts) {
    var o = opts || {};
    var id = o.id || uid('f');
    var hintId = id + '-hint';
    var errorId = id + '-error';
    var control;
    var common = {
      id: id,
      name: o.name,
      class: ['input', o.className],
      required: o.required,
      disabled: o.disabled,
      readonly: o.readonly,
      autocomplete: o.autocomplete,
      placeholder: o.placeholder,
      aria: { describedby: [o.hint ? hintId : null, errorId].filter(Boolean).join(' ') },
    };
    if (o.type === 'select') {
      control = h('select', common, normalizeOptions(o.options).map(function (opt) {
        return h('option', { value: opt.value, disabled: opt.disabled, text: opt.label });
      }));
      if (o.value !== undefined && o.value !== null) control.value = String(o.value);
    } else if (o.type === 'textarea') {
      control = h('textarea', Object.assign({}, common, { rows: o.rows || 4, maxlength: o.maxlength, minlength: o.minlength }));
      if (o.value !== undefined && o.value !== null) control.value = String(o.value);
    } else {
      control = h('input', Object.assign({}, common, {
        type: o.type || 'text',
        maxlength: o.maxlength,
        minlength: o.minlength,
        min: o.min,
        max: o.max,
        step: o.step,
        inputmode: o.inputmode,
        pattern: o.pattern,
        spellcheck: o.type === 'password' || o.type === 'email' ? 'false' : undefined,
        autocapitalize: o.type === 'email' || o.type === 'password' ? 'off' : undefined,
      }));
      if (o.value !== undefined && o.value !== null) control.value = String(o.value);
    }
    if (o.attrs) applyAttrs(control, o.attrs);

    var label = h('label', { class: 'field__label', for: id }, o.label, o.optional ? h('span', { class: 'opt', text: ' (opcional)' }) : null);
    var hint = o.hint ? h('p', { class: 'field__hint', id: hintId }, o.hint) : null;
    var error = h('p', { class: 'field__error', id: errorId, hidden: true });
    var wrap = h('div', { class: ['field', o.fieldClass] }, label);

    if (o.type === 'password' && o.toggle !== false) {
      wrap.appendChild(h('div', { class: 'input-group' }, control, passwordToggle(control)));
    } else {
      wrap.appendChild(control);
    }
    if (o.counter && o.maxlength) {
      var counter = h('span', { class: 'field__count', aria: { hidden: 'true' } });
      var update = function () { counter.textContent = formatNumber(control.value.length) + ' / ' + formatNumber(o.maxlength); };
      control.addEventListener('input', update);
      update();
      wrap.appendChild(h('div', { class: 'field__foot' }, hint || h('span'), counter));
    } else if (hint) {
      wrap.appendChild(hint);
    }
    wrap.appendChild(error);

    wrap.input = control;
    wrap.setError = function (msg) {
      clear(error);
      if (msg) {
        append(error, [icon('alert'), h('span', { text: msg })]);
        error.hidden = false;
        control.setAttribute('aria-invalid', 'true');
      } else {
        error.hidden = true;
        control.removeAttribute('aria-invalid');
      }
    };
    wrap.getValue = function () {
      if (o.type === 'number') return control.value === '' ? null : Number(control.value);
      return control.value;
    };
    return wrap;
  }

  /** Botón de mostrar/ocultar para un input de contraseña. */
  function passwordToggle(input) {
    var btn = h('button', {
      type: 'button',
      class: 'input-group__btn',
      aria: { label: 'Mostrar contraseña', pressed: 'false', controls: input.id || null },
    }, icon('eye'));
    btn.addEventListener('click', function () {
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      btn.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
      clear(btn);
      btn.appendChild(icon(show ? 'eyeOff' : 'eye'));
      input.focus();
    });
    return btn;
  }

  /** toggle({ label, hint, checked, disabled, name, onChange }) → <label class="switch"> con .input */
  function toggle(opts) {
    var o = opts || {};
    var id = o.id || uid('sw');
    var input = h('input', { type: 'checkbox', role: 'switch', id: id, name: o.name, checked: o.checked, disabled: o.disabled });
    if (o.onChange) input.addEventListener('change', function () { o.onChange(input.checked); });
    var hintId = o.hint ? id + '-hint' : null;
    if (hintId) input.setAttribute('aria-describedby', hintId);
    var el = h('label', { class: 'switch', for: id },
      h('span', { class: 'switch__text' },
        h('span', { class: 'switch__label', text: o.label }),
        o.hint ? h('span', { class: 'switch__hint', id: hintId, text: o.hint }) : null),
      input);
    el.input = input;
    return el;
  }

  /** checkbox({ label, hint, checked, name, onChange }) → <label class="check"> con .input */
  function checkbox(opts) {
    var o = opts || {};
    var id = o.id || uid('cb');
    var input = h('input', { type: 'checkbox', id: id, name: o.name, checked: o.checked, disabled: o.disabled });
    if (o.onChange) input.addEventListener('change', function () { o.onChange(input.checked); });
    var el = h('label', { class: 'check', for: id }, input,
      h('span', null, h('span', { class: 'switch__label', text: o.label }), o.hint ? h('span', { class: 'switch__hint', text: o.hint }) : null));
    el.input = input;
    return el;
  }

  /** segmented({ label, name, options: [{value, label}], value, onChange }) → grupo de opciones con .getValue() */
  function segmented(opts) {
    var o = opts || {};
    var name = o.name || uid('seg');
    var group = h('div', { class: 'segmented', role: 'radiogroup', aria: { label: o.label } });
    normalizeOptions(o.options).forEach(function (opt) {
      var input = h('input', { type: 'radio', name: name, value: opt.value, checked: String(o.value) === String(opt.value) });
      input.addEventListener('change', function () { if (input.checked && o.onChange) o.onChange(opt.value); });
      group.appendChild(h('label', null, input, h('span', { text: opt.label })));
    });
    group.getValue = function () {
      var c = group.querySelector('input:checked');
      return c ? c.value : null;
    };
    return group;
  }

  /**
   * chipsInput({ label, values, max = 10, maxLength = 24, hint, disabled, placeholder })
   * Editor de lista de textos cortos (ciudades, tipos de crédito). Devuelve .field con
   * .getValues() y .setError(msg).
   */
  function chipsInput(opts) {
    var o = opts || {};
    var max = o.max || 10;
    var maxLength = o.maxLength || 24;
    var values = (o.values || []).slice();
    var id = uid('chips');
    var list = h('ul', { class: 'chips', role: 'list', aria: { label: o.label } });
    var input = h('input', {
      id: id,
      class: 'input',
      type: 'text',
      maxlength: maxLength,
      placeholder: o.placeholder || 'Escribe y presiona Agregar',
      disabled: o.disabled,
      aria: { describedby: id + '-hint ' + id + '-error' },
    });
    var addBtn = button('Agregar', { icon: 'plus', variant: 'secondary', disabled: o.disabled });
    var counter = h('span');
    var hint = h('p', { class: 'field__hint', id: id + '-hint' }, o.hint ? o.hint + ' ' : '', counter);
    var error = h('p', { class: 'field__error', id: id + '-error', hidden: true, aria: { live: 'polite' } });
    var wrap = h('div', { class: 'field chips-input' },
      h('label', { class: 'field__label', for: id, text: o.label }),
      list,
      o.disabled ? null : h('div', { class: 'chips-input__add' }, input, addBtn),
      hint,
      error);

    function setError(msg) {
      clear(error);
      if (msg) { append(error, [icon('alert'), h('span', { text: msg })]); error.hidden = false; input.setAttribute('aria-invalid', 'true'); }
      else { error.hidden = true; input.removeAttribute('aria-invalid'); }
    }
    function render() {
      clear(list);
      values.forEach(function (v, i) {
        list.appendChild(h('li', { class: ['chip', o.disabled ? 'chip--static' : null] },
          h('span', { text: v }),
          o.disabled ? null : h('button', {
            type: 'button',
            class: 'chip__x',
            aria: { label: 'Quitar ' + v },
            onClick: function () { values.splice(i, 1); render(); setError(null); input.focus(); },
          }, icon('x'))));
      });
      counter.textContent = formatNumber(values.length) + ' de ' + max + '.';
      addBtn.disabled = o.disabled || values.length >= max;
    }
    function add() {
      var v = input.value.trim().replace(/\s+/g, ' ');
      if (!v) { setError('Escribe un texto para agregar.'); return; }
      if (v.length > maxLength) { setError('Máximo ' + maxLength + ' caracteres.'); return; }
      if (values.length >= max) { setError('Máximo ' + max + ' opciones.'); return; }
      var dup = values.some(function (x) { return x.toLowerCase() === v.toLowerCase(); });
      if (dup) { setError('«' + v + '» ya está en la lista.'); return; }
      values.push(v);
      input.value = '';
      setError(null);
      render();
      input.focus();
    }
    addBtn.addEventListener('click', add);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); add(); }
    });
    render();
    wrap.getValues = function () { return values.slice(); };
    wrap.setValues = function (next) { values = (next || []).slice(); render(); };
    wrap.setError = setError;
    wrap.input = input;
    return wrap;
  }

  /* ---------------------------------------------------------------------
   * Tabla que se vuelve tarjetas en el celular
   * ------------------------------------------------------------------- */
  /**
   * table({ columns, rows, caption, empty, onRowClick, rowClass, compact, hideEmptyOnPhone })
   *   compact: true → en el celular las celdas van en dos columnas (cifras cortas).
   *   hideEmptyOnPhone: true → en el celular no se muestran las celdas vacías («Etiqueta —»).
   *   columns: [{ key, label, render(row) → Node|texto, primary, actions, align: 'end', hideOnPhone, className }]
   * Devuelve .table-wrap con .setRows(rows), .appendRows(rows), .table, .tbody
   */
  function table(opts) {
    var o = opts || {};
    var cols = o.columns || [];
    var tbl = h('table', { class: ['table', 'table--cards', o.compact ? 'table--grid' : null], role: 'table' });
    if (o.caption) tbl.appendChild(h('caption', { class: 'sr-only', text: o.caption }));
    var thead = h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, cols.map(function (c) {
      return h('th', {
        scope: 'col',
        role: 'columnheader',
        class: [c.align === 'end' ? 'is-end' : null, c.actions ? 'is-actions' : null, c.hideOnPhone ? 'hide-phone' : null],
      }, c.actions ? h('span', { class: 'sr-only', text: c.label || 'Acciones' }) : c.label);
    })));
    var tbody = h('tbody', { role: 'rowgroup' });
    tbl.appendChild(thead);
    tbl.appendChild(tbody);
    var emptyHolder = h('div', { hidden: true });
    var wrap = h('div', { class: 'table-wrap' }, tbl, emptyHolder);

    function rowEl(row) {
      var tr = h('tr', { role: 'row', class: [o.onRowClick ? 'is-clickable' : null, o.rowClass ? o.rowClass(row) : null] });
      cols.forEach(function (c) {
        var content = c.render ? c.render(row) : row[c.key];
        var isEmpty = content === null || content === undefined || content === '';
        tr.appendChild(h('td', {
          role: 'cell',
          dataset: { label: c.label || '' },
          class: [
            c.primary ? 'is-primary' : null,
            c.actions ? 'is-actions' : null,
            c.align === 'end' ? 'is-end' : null,
            c.hideOnPhone ? 'hide-phone' : null,
            isEmpty && o.hideEmptyOnPhone && !c.primary && !c.actions ? 'is-empty-cell' : null,
            c.className,
          ],
        }, isEmpty ? (c.actions ? null : '—') : content));
      });
      if (o.onRowClick) {
        tr.addEventListener('click', function (e) {
          if (e.target.closest('a, button, input, select, textarea, label')) return;
          o.onRowClick(row, e);
        });
      }
      return tr;
    }
    function syncEmpty() {
      var none = !tbody.children.length;
      tbl.hidden = none && Boolean(o.empty);
      emptyHolder.hidden = !(none && o.empty);
    }
    wrap.setRows = function (rows) {
      clear(tbody);
      (rows || []).forEach(function (r) { tbody.appendChild(rowEl(r)); });
      if (o.empty && !emptyHolder.firstChild) emptyHolder.appendChild(o.empty);
      syncEmpty();
    };
    wrap.appendRows = function (rows) {
      (rows || []).forEach(function (r) { tbody.appendChild(rowEl(r)); });
      syncEmpty();
    };
    wrap.table = tbl;
    wrap.tbody = tbody;
    wrap.setRows(o.rows || []);
    return wrap;
  }

  /* ---------------------------------------------------------------------
   * Paginación por cursor
   * ------------------------------------------------------------------- */
  /**
   * pager({ fetchPage(cursor) → Promise<{ items, nextCursor }>, onPage(items, { first, data }),
   *         onError(err, { first }), moreLabel, endText })
   * Devuelve { el, reload(), loadMore(), hasMore() }. Llama reload() para cargar la primera página.
   */
  function pager(opts) {
    var o = opts || {};
    var cursor = null;
    var seq = 0;
    var loading = false;
    var more = h('button', { type: 'button', class: 'btn btn--secondary' }, icon('chevronDown'), h('span', { class: 'btn__text', text: o.moreLabel || 'Cargar más' }));
    var status = h('p', { class: 'pager__end', aria: { live: 'polite' } });
    var el = h('div', { class: 'pager' }, more, status);
    more.hidden = true;

    async function load(first) {
      var mySeq = first ? ++seq : seq;
      if (first) cursor = null;
      loading = true;
      more.hidden = first;
      setBusy(more, true);
      status.textContent = '';
      try {
        var data = await o.fetchPage(cursor);
        if (mySeq !== seq) return;
        var items = (data && data.items) || [];
        cursor = (data && data.nextCursor) || null;
        o.onPage(items, { first: first, data: data });
        more.hidden = !cursor;
        if (!cursor && !first && o.endText !== false) status.textContent = o.endText || 'No hay más resultados.';
      } catch (err) {
        if (mySeq !== seq) return;
        if (err && err.handled) return;
        if (typeof o.onError === 'function') o.onError(err, { first: first });
        else showError(err);
        more.hidden = first;
      } finally {
        if (mySeq === seq) { loading = false; setBusy(more, false); }
      }
    }
    more.addEventListener('click', function () { if (!loading) load(false); });
    return {
      el: el,
      reload: function () { return load(true); },
      loadMore: function () { return load(false); },
      hasMore: function () { return Boolean(cursor); },
    };
  }

  /* ---------------------------------------------------------------------
   * Estados: vacío, error, carga
   * ------------------------------------------------------------------- */
  /** empty({ icon, title, message, action: { label, onClick, href, icon, variant }, tone, compact }) */
  function empty(opts) {
    var o = opts || {};
    var action = null;
    if (o.action) {
      action = button(o.action.label, { variant: o.action.variant || 'primary', icon: o.action.icon, href: o.action.href, onClick: o.action.onClick });
    }
    return h('div', { class: ['empty', o.tone ? 'empty--' + o.tone : null, o.compact ? 'empty--compact' : null], role: o.tone === 'danger' ? 'alert' : null },
      h('div', { class: 'empty__icon' }, icon(o.icon || 'inbox')),
      o.title ? h('p', { class: 'empty__title', text: o.title }) : null,
      o.message ? h('p', { class: 'empty__text' }, o.message) : null,
      action);
  }

  /** errorState(err, retry) → estado de error con botón Reintentar */
  function errorState(err, retry) {
    var offline = err && (err.status === 0 || err.code === 'NETWORK');
    var notFound = err && err.status === 404;
    return empty({
      icon: offline ? 'wifiOff' : notFound ? 'search' : 'alert',
      tone: notFound ? null : 'danger',
      title: offline ? 'Sin conexión' : notFound ? 'No lo encontramos' : 'No se pudo cargar',
      message: notFound ? 'Puede que ya no exista o que no tengas acceso.' : (err && err.message) || 'Algo falló. Intenta de nuevo.',
      action: retry ? { label: 'Reintentar', icon: 'refresh', variant: 'secondary', onClick: retry } : null,
    });
  }

  /** skeleton({ kind: 'text'|'cards'|'table', lines, count }) */
  function skeleton(opts) {
    var o = opts || {};
    var kind = o.kind || 'text';
    var el;
    if (kind === 'cards') {
      el = h('div', { class: 'skeleton skeleton--cards' });
      for (var i = 0; i < (o.count || 3); i++) el.appendChild(h('div', { class: 'skeleton__block' }));
    } else {
      el = h('div', { class: 'skeleton' + (kind === 'table' ? ' card' : '') });
      var n = o.lines || (kind === 'table' ? 6 : 3);
      for (var j = 0; j < n; j++) el.appendChild(h('div', { class: 'skeleton__line' }));
    }
    el.setAttribute('aria-busy', 'true');
    el.setAttribute('aria-label', o.label || 'Cargando');
    el.setAttribute('role', 'status');
    return el;
  }

  /* ---------------------------------------------------------------------
   * Insignias de estado
   * ------------------------------------------------------------------- */
  var LABELS = {
    stage: { base: 'Base', lead: 'Lead', prospecto: 'Prospecto', aprobado: 'Aprobado', descartado: 'Descartado' },
    message: { en_cola: 'En cola', enviado: 'Enviado', entregado: 'Entregado', leido: 'Leído', fallido: 'Falló', recibido: 'Recibido' },
    campaign: { borrador: 'Borrador', enviando: 'Enviando', pausada: 'Pausada', terminada: 'Terminada', cancelada: 'Cancelada' },
    recipient: { pendiente: 'Pendiente', enviando: 'Enviando', enviado: 'Enviado', entregado: 'Entregado', leido: 'Leído', respondio: 'Respondió', fallido: 'Falló', omitido: 'Omitido' },
    device: { pendiente: 'Pendiente', aprobado: 'Aprobado', revocado: 'Bloqueado' },
    alert: { info: 'Info', aviso: 'Aviso', critico: 'Crítico' },
    role: { super_admin: 'Super administrador', asesor: 'Asesor' },
    import: { procesando: 'Procesando', terminada: 'Terminada', fallida: 'Falló' },
    template: { APPROVED: 'Aprobada', PENDING: 'En revisión', REJECTED: 'Rechazada', PAUSED: 'Pausada', DISABLED: 'Desactivada' },
  };
  var TONES = {
    stage: { base: 'neutral', lead: 'info', prospecto: 'accent', aprobado: 'ok', descartado: 'muted' },
    message: { en_cola: 'neutral', enviado: 'info', entregado: 'info', leido: 'ok', fallido: 'danger', recibido: 'neutral' },
    campaign: { borrador: 'neutral', enviando: 'ok', pausada: 'warn', terminada: 'info', cancelada: 'muted' },
    recipient: { pendiente: 'neutral', enviando: 'info', enviado: 'info', entregado: 'info', leido: 'ok', respondio: 'accent', fallido: 'danger', omitido: 'muted' },
    device: { pendiente: 'warn', aprobado: 'ok', revocado: 'danger' },
    alert: { info: 'info', aviso: 'warn', critico: 'danger' },
    role: { super_admin: 'ink', asesor: 'neutral' },
    import: { procesando: 'info', terminada: 'ok', fallida: 'danger' },
    template: { APPROVED: 'ok', PENDING: 'warn', REJECTED: 'danger', PAUSED: 'warn', DISABLED: 'muted' },
  };

  /** badge(texto, tono = 'neutral'|'info'|'ok'|'warn'|'danger'|'accent'|'muted'|'ink', { dot }) */
  function badge(text, tone, opts) {
    var o = opts || {};
    return h('span', { class: ['badge', tone && tone !== 'neutral' ? 'badge--' + tone : null, o.dot === false ? 'badge--plain' : null], text: text });
  }

  /** statusBadge(tipo, valor, etiqueta?) tipo: stage|message|campaign|recipient|device|alert|role|import|template */
  function statusBadge(kind, value, label) {
    var labels = LABELS[kind] || {};
    var tones = TONES[kind] || {};
    var text = label || labels[value] || (value === null || value === undefined ? '—' : String(value));
    return badge(text, tones[value] || 'neutral', { dot: kind !== 'role' });
  }

  /* ---------------------------------------------------------------------
   * Formatos (zona horaria America/Bogota)
   * ------------------------------------------------------------------- */
  var fmtCache = {};
  function dtf(key, options) {
    if (!fmtCache[key]) fmtCache[key] = new Intl.DateTimeFormat(LOCALE, Object.assign({ timeZone: TZ }, options));
    return fmtCache[key];
  }
  function toDate(value) {
    if (value === null || value === undefined || value === '') return null;
    var d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  function tidy(text) {
    // Intl en algunos motores deja «a. m.» con espacios finos; se normaliza.
    return text.replace(/\u202f|\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }
  /** formatDate(fecha) → «18 dic 2026» */
  function formatDate(value) {
    var d = toDate(value);
    if (!d) return '—';
    return tidy(dtf('date', { day: 'numeric', month: 'short', year: 'numeric' }).format(d)).replace('.', '');
  }
  /** formatTime(fecha) → «3:45 p. m.» */
  function formatTime(value) {
    var d = toDate(value);
    if (!d) return '—';
    return tidy(dtf('time', { hour: 'numeric', minute: '2-digit', hour12: true }).format(d));
  }
  /** formatDateTime(fecha) → «18 dic 2026, 3:45 p. m.» */
  function formatDateTime(value) {
    var d = toDate(value);
    if (!d) return '—';
    return formatDate(d) + ', ' + formatTime(d);
  }
  /** Fecha local YYYY-MM-DD (para filtros from/to) */
  function localDate(value) {
    var d = toDate(value) || new Date();
    var parts = dtf('iso', { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
    var get = function (t) { return (parts.find(function (p) { return p.type === t; }) || {}).value; };
    return get('year') + '-' + get('month') + '-' + get('day');
  }
  function dayNumber(d) {
    var s = localDate(d).split('-');
    return Date.UTC(Number(s[0]), Number(s[1]) - 1, Number(s[2])) / 86400000;
  }
  /** relativeTime(fecha) → «hace 5 min», «ayer, 3:45 p. m.», «lun, 9:10 a. m.», «18 dic 2026» */
  function relativeTime(value) {
    var d = toDate(value);
    if (!d) return '—';
    var now = new Date();
    var diff = (now.getTime() - d.getTime()) / 1000;
    var future = diff < 0;
    var abs = Math.abs(diff);
    if (abs < 45) return future ? 'en un momento' : 'hace un momento';
    if (abs < 3600) {
      var m = Math.max(1, Math.round(abs / 60));
      return future ? 'en ' + m + ' min' : 'hace ' + m + ' min';
    }
    var days = dayNumber(now) - dayNumber(d);
    if (days === 0) {
      var hrs = Math.round(abs / 3600);
      return future ? 'en ' + hrs + ' h' : 'hace ' + hrs + ' h';
    }
    if (days === 1) return 'ayer, ' + formatTime(d);
    if (days === -1) return 'mañana, ' + formatTime(d);
    if (days > 1 && days < 7) {
      return tidy(dtf('wd', { weekday: 'short' }).format(d)).replace('.', '') + ', ' + formatTime(d);
    }
    return formatDate(d);
  }
  /** Fecha larga para saludos: «jueves 18 de diciembre» */
  function formatLongDate(value) {
    var d = toDate(value) || new Date();
    return tidy(dtf('long', { weekday: 'long', day: 'numeric', month: 'long' }).format(d)).replace(',', '');
  }

  var numFmt = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
  /** formatNumber(1234567) → «1.234.567» */
  function formatNumber(value, opts) {
    if (value === null || value === undefined || value === '' || isNaN(Number(value))) return '—';
    if (opts) return new Intl.NumberFormat(LOCALE, opts).format(Number(value));
    return numFmt.format(Number(value));
  }
  /** formatPercent(parte, total) → «45 %» (o «—» si total es 0) */
  function formatPercent(part, total, digits) {
    var p = Number(part);
    var t = total === undefined ? 1 : Number(total);
    if (!t || isNaN(p)) return '—';
    var ratio = total === undefined ? p : p / t;
    return tidy(new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: digits === undefined ? 0 : digits }).format(ratio));
  }

  function debounce(fn, ms) {
    var timer = null;
    var wait = ms === undefined ? 300 : ms;
    var wrapped = function () {
      var args = arguments;
      var self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, wait);
    };
    wrapped.cancel = function () { clearTimeout(timer); };
    return wrapped;
  }

  /* ---------------------------------------------------------------------
   * Pestañas
   * ------------------------------------------------------------------- */
  /**
   * tabs({ items: [{ id, label, count }], active, onChange(id), label, panelId })
   * Devuelve el elemento .tabs con .setActive(id, silent) y .setCount(id, n)
   */
  function tabs(opts) {
    var o = opts || {};
    var el = h('div', { class: 'tabs', role: 'tablist', aria: { label: o.label } });
    var buttons = {};
    var active = o.active || (o.items[0] && o.items[0].id);
    o.items.forEach(function (it) {
      var count = h('span', { class: 'count count--muted', hidden: !it.count });
      if (it.count) count.textContent = formatNumber(it.count);
      var btn = h('button', {
        type: 'button',
        role: 'tab',
        class: 'tab',
        id: 'tab-' + it.id,
        aria: { controls: o.panelId || null, selected: String(it.id === active) },
        tabindex: it.id === active ? '0' : '-1',
        onClick: function () { setActive(it.id); },
      }, h('span', { text: it.label }), count);
      btn._count = count;
      buttons[it.id] = btn;
      el.appendChild(btn);
    });
    el.addEventListener('keydown', function (e) {
      var ids = o.items.map(function (i) { return i.id; });
      var idx = ids.indexOf(active);
      var next = null;
      if (e.key === 'ArrowRight') next = ids[(idx + 1) % ids.length];
      else if (e.key === 'ArrowLeft') next = ids[(idx - 1 + ids.length) % ids.length];
      else if (e.key === 'Home') next = ids[0];
      else if (e.key === 'End') next = ids[ids.length - 1];
      if (next) { e.preventDefault(); setActive(next); buttons[next].focus(); }
    });
    function setActive(id, silent) {
      if (!buttons[id]) return;
      var changed = id !== active;
      active = id;
      Object.keys(buttons).forEach(function (k) {
        buttons[k].setAttribute('aria-selected', String(k === id));
        buttons[k].tabIndex = k === id ? 0 : -1;
      });
      if (changed && !silent && o.onChange) o.onChange(id);
    }
    el.setActive = setActive;
    el.setCount = function (id, n) {
      var b = buttons[id];
      if (!b) return;
      b._count.hidden = !n;
      b._count.textContent = n ? formatNumber(n) : '';
    };
    el.getActive = function () { return active; };
    return el;
  }

  /* ---------------------------------------------------------------------
   * Gráficos simples
   * ------------------------------------------------------------------- */
  /**
   * funnel(items, { rates }) items: [{ key, label, value, separate }]
   * Barras horizontales de una sola serie con el valor escrito al lado. rates: true
   * agrega el % frente al paso anterior. separate: true pone la fila aparte (descartados).
   */
  function funnel(items, opts) {
    var o = opts || {};
    var list = h('ol', { class: 'funnel', role: 'list' });
    var max = Math.max.apply(null, items.map(function (i) { return Number(i.value) || 0; }).concat([1]));
    var prev = null;
    items.forEach(function (it) {
      var value = Number(it.value) || 0;
      if (it.separate) list.appendChild(h('li', { class: 'funnel__sep', aria: { hidden: 'true' } }));
      var bar = h('span', { class: 'funnel__bar' });
      var ratio = value / max;
      bar.style.width = 'calc((100% - 7.5rem) * ' + ratio.toFixed(4) + ')';
      var rate = null;
      if (o.rates && !it.separate && prev !== null && prev.value > 0) {
        rate = h('span', { class: 'funnel__rate', text: formatPercent(value, prev.value) + ' de ' + prev.label.toLowerCase() });
      }
      var row = h('li', { class: 'funnel__row funnel__row--' + (it.key || 'x') },
        h('span', { class: 'funnel__label', text: it.label }),
        h('span', { class: 'funnel__track' }, bar,
          h('span', { class: 'funnel__value', text: formatNumber(value) }),
          rate));
      row.title = it.label + ': ' + formatNumber(value);
      list.appendChild(row);
      if (!it.separate) prev = { value: value, label: it.label };
    });
    return list;
  }

  /**
   * progress({ value, max, label, valueText, tone, reserve, size: 'lg', ariaLabel })
   * reserve: cantidad apartada al final de la barra (se ve rayada), p. ej. el margen diario.
   * Devuelve .progress con .set(value, max).
   */
  function progress(opts) {
    var o = opts || {};
    var bar = h('div', { class: 'progress__bar' });
    var reserve = h('div', { class: 'progress__reserve', hidden: !o.reserve });
    var track = h('div', { class: 'progress__track', role: 'progressbar', aria: { label: o.ariaLabel || o.label || 'Progreso', valuemin: '0' } }, reserve, bar);
    var valueEl = h('span', { class: 'progress__value' });
    var top = (o.label || o.valueText !== false)
      ? h('div', { class: 'progress__top' }, h('span', { class: 'progress__label', text: o.label || '' }), valueEl)
      : null;
    var el = h('div', { class: ['progress', o.tone ? 'progress--' + o.tone : null, o.size ? 'progress--' + o.size : null] }, top, track);
    function set(value, max) {
      var v = Math.max(0, Number(value) || 0);
      var m = Math.max(0, Number(max) || 0);
      var pct = m ? Math.min(100, (v / m) * 100) : 0;
      bar.style.width = pct.toFixed(2) + '%';
      if (o.reserve && m) reserve.style.width = Math.min(100, (o.reserve / m) * 100).toFixed(2) + '%';
      track.setAttribute('aria-valuemax', String(m));
      track.setAttribute('aria-valuenow', String(Math.min(v, m || v)));
      var text = typeof o.valueText === 'function' ? o.valueText(v, m) : formatNumber(v) + ' de ' + formatNumber(m);
      valueEl.textContent = o.valueText === false ? '' : text;
      track.setAttribute('aria-valuetext', text);
    }
    set(o.value, o.max);
    el.set = set;
    return el;
  }

  /** stat({ label, value, hint, box }) → cifra con etiqueta */
  function stat(opts) {
    var o = opts || {};
    return h('div', { class: ['stat', o.box ? 'stat--box' : null] },
      h('span', { class: 'stat__label', text: o.label }),
      h('span', { class: 'stat__value', text: typeof o.value === 'number' ? formatNumber(o.value) : (o.value === null || o.value === undefined ? '—' : String(o.value)) }),
      o.hint ? h('span', { class: 'stat__hint', text: o.hint }) : null);
  }

  /* ---------------------------------------------------------------------
   * Copiar
   * ------------------------------------------------------------------- */
  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) { /* se intenta el método antiguo */ }
    var ta = h('textarea', { readonly: true, aria: { hidden: 'true' } });
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    ta.remove();
    return ok;
  }

  /** copyButton(texto | () => texto, { label = 'Copiar', done = 'Copiado', variant, size }) */
  function copyButton(text, opts) {
    var o = opts || {};
    var btn = button(o.label || 'Copiar', { icon: 'copy', variant: o.variant || 'secondary', size: o.size, iconOnly: o.iconOnly });
    btn.addEventListener('click', async function () {
      var value = typeof text === 'function' ? text() : text;
      var ok = await copyText(String(value));
      toast(ok ? (o.done || 'Copiado') : 'No se pudo copiar. Selecciona el texto y cópialo a mano.', ok ? 'ok' : 'warn');
    });
    return btn;
  }

  /** secretBox(valor, { label }) → caja con el texto y botón de copiar */
  function secretBox(value, opts) {
    var o = opts || {};
    return h('div', { class: 'secret' },
      h('span', { class: 'secret__value', text: value, aria: { label: o.label || null } }),
      copyButton(o.copyValue || value, { iconOnly: true, label: o.copyLabel || 'Copiar', size: 'sm', variant: 'ghost' }));
  }

  /* ---------------------------------------------------------------------
   * Varios
   * ------------------------------------------------------------------- */
  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    var first = parts[0].charAt(0);
    var last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
    return (first + last).toUpperCase();
  }
  function avatar(name, opts) {
    var o = opts || {};
    return h('span', { class: ['avatar', o.size === 'sm' ? 'avatar--sm' : null], aria: { hidden: 'true' }, text: initials(name) });
  }
  /** Toma el primer campo definido: pick(row, 'createdAt', 'created_at') */
  function pick(obj) {
    if (!obj) return undefined;
    for (var i = 1; i < arguments.length; i++) {
      var v = obj[arguments[i]];
      if (v !== undefined && v !== null) return v;
    }
    return undefined;
  }
  /** Descripción corta del equipo actual («Chrome en Android»), igual a la del servidor. */
  function deviceLabel(userAgent) {
    var ua = String(userAgent || navigator.userAgent || '');
    var browser = 'Navegador';
    if (/Edg\//.test(ua)) browser = 'Edge';
    else if (/OPR\//.test(ua)) browser = 'Opera';
    else if (/Chrome\//.test(ua)) browser = 'Chrome';
    else if (/Firefox\//.test(ua)) browser = 'Firefox';
    else if (/Safari\//.test(ua)) browser = 'Safari';
    var os = 'equipo';
    if (/iPhone|iPad/.test(ua)) os = /iPad/.test(ua) ? 'iPad' : 'iPhone';
    else if (/Android/.test(ua)) os = 'Android';
    else if (/Windows/.test(ua)) os = 'Windows';
    else if (/Mac OS X/.test(ua)) os = 'Mac';
    else if (/Linux/.test(ua)) os = 'Linux';
    return browser + ' en ' + os;
  }

  window.ui = {
    h: h,
    clear: clear,
    append: append,
    escape: escape,
    uid: uid,
    icon: icon,
    logoMark: logoMark,
    button: button,
    toast: toast,
    showError: showError,
    setBusy: setBusy,
    withBusy: withBusy,
    modal: modal,
    confirm: confirmDialog,
    askCode: askCode,
    actionSheet: actionSheet,
    field: field,
    passwordToggle: passwordToggle,
    toggle: toggle,
    checkbox: checkbox,
    segmented: segmented,
    chipsInput: chipsInput,
    table: table,
    pager: pager,
    empty: empty,
    errorState: errorState,
    skeleton: skeleton,
    badge: badge,
    statusBadge: statusBadge,
    labels: LABELS,
    formatDate: formatDate,
    formatTime: formatTime,
    formatDateTime: formatDateTime,
    formatLongDate: formatLongDate,
    relativeTime: relativeTime,
    localDate: localDate,
    formatNumber: formatNumber,
    formatPercent: formatPercent,
    debounce: debounce,
    tabs: tabs,
    funnel: funnel,
    progress: progress,
    stat: stat,
    copyText: copyText,
    copyButton: copyButton,
    secretBox: secretBox,
    initials: initials,
    avatar: avatar,
    pick: pick,
    deviceLabel: deviceLabel,
    getTheme: getTheme,
    setTheme: setTheme,
    timeZone: TZ,
  };
})();
