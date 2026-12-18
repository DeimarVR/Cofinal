/*
 * Cofinal · mock/data.js
 * Datos de ejemplo de la demostración. build(ahora) arma una base completa,
 * siempre igual (azar con semilla), con fechas relativas a «ahora»:
 *   - 4 usuarios (gerencia y 3 asesores) con sus equipos.
 *   - ~300 contactos de Nariño y Cali: 3 importaciones, una fallida, altas
 *     manuales y clientes que escribieron al WhatsApp.
 *   - Campaña terminada «Libre inversión noviembre», campaña en curso
 *     «Navidad 2026» (~60 % enviada) y borrador «Año Nuevo 2027».
 *   - Conversaciones con el bot y los asesores, estados de entrega, alertas
 *     y registro de actividad.
 * Los nombres de campos son los del servidor real (ver docs/API.md); las
 * fechas se guardan como texto ISO, igual que las responde la API.
 */
(function () {
  'use strict';

  var L = window.cofinalMockLib;
  var SEC = 1000;
  var MIN = 60 * SEC;
  var H = 60 * MIN;
  var DAY = 24 * H;

  /* ---- Ajustes por defecto (db/migrations/v1_core.js) ----------------------- */
  var DEFAULT_BOT_TEXTS = {
    saludo: '¡Hola{nombre}! Soy el asistente de Cofinal. Te hago un par de preguntas rápidas para pasarte con un asesor.',
    pregunta_ciudad: '¿En qué ciudad estás?',
    pregunta_credito: '¿Qué tipo de crédito te interesa?',
    pregunta_nombre: '¿Con quién tengo el gusto? Escríbeme tu nombre, por favor.',
    asignado: 'Listo, {nombre}. {asesor} te va a escribir por aquí para ayudarte con tu crédito.',
    sin_asesor: 'Listo, {nombre}. Un asesor de Cofinal te va a escribir por aquí.',
    fuera_de_horario: 'Te escribimos apenas abramos: atendemos {horario}.',
    no_por_ahora: 'Entendido. Si más adelante necesitas un crédito, escríbenos por aquí.',
    baja: 'Listo, no te enviaremos más mensajes de campañas. Si algún día quieres retomar, escríbenos.',
    boton_lista: 'Ver opciones',
    aviso_datos: 'Al responder aceptas que Cofinal trate tus datos para estudiar tu solicitud. Política: {politica}',
  };
  var DEFAULT_SETTINGS = {
    report_timezone: 'America/Bogota',
    whatsapp_daily_limit: 250,
    whatsapp_daily_margin: 30,
    campaign_cooldown_days: 7,
    business_hours: { days: [1, 2, 3, 4, 5, 6], from: '08:00', to: '18:00' },
    bot_cities: ['Pasto', 'Cali', 'Otra ciudad'],
    bot_credit_types: ['Libre inversión', 'Compra de cartera', 'Otro'],
    bot_texts: DEFAULT_BOT_TEXTS,
    privacy_policy_url: '',
    round_robin_last_user: null,
    whatsapp_account: { quality: 'desconocida', tier: null, updated_at: null },
  };

  /* ---- Plantillas (templates.service.EXAMPLES) ------------------------------ */
  var TEMPLATE_BUTTONS = [
    { type: 'QUICK_REPLY', text: 'Me interesa' },
    { type: 'QUICK_REPLY', text: 'No por ahora' },
    { type: 'QUICK_REPLY', text: 'No recibir más' },
  ];
  var TEMPLATES = [
    {
      name: 'navidad_cofinal',
      language: 'es',
      category: 'MARKETING',
      status: 'APPROVED',
      headerFormat: 'IMAGE',
      bodyText: '¡Feliz Navidad, {{1}}! 🎄 En Cofinal queremos ser tu aliado para cumplir tus sueños en 2027. '
        + 'Si tienes un proyecto en mente, te ayudamos con un crédito a tu medida.',
      bodyVariables: 1,
      buttons: TEMPLATE_BUTTONS,
    },
    {
      name: 'oferta_credito',
      language: 'es',
      category: 'MARKETING',
      status: 'APPROVED',
      headerFormat: 'NONE',
      bodyText: 'Hola, {{1}}. En Cofinal tenemos un crédito de libre inversión con cuotas fijas y respuesta rápida. '
        + '¿Quieres que un asesor te cuente las condiciones sin compromiso?',
      bodyVariables: 1,
      buttons: TEMPLATE_BUTTONS,
    },
  ];

  var FLYER_NAVIDAD = '/assets/img/demo/flyer-navidad-2026.png';

  /* ---- Nombres -------------------------------------------------------------- */
  var FEMALE = ['María', 'Luz Marina', 'Ana Lucía', 'Rosa', 'Carmen', 'Gloria', 'Martha', 'Sandra', 'Claudia', 'Paola',
    'Lorena', 'Yolanda', 'Patricia', 'Liliana', 'Mónica', 'Ximena', 'Daniela', 'Valentina', 'Camila', 'Natalia',
    'Jessica', 'Leidy', 'Yuli', 'Marcela', 'Adriana', 'Viviana', 'Olga', 'Nubia', 'Esperanza', 'Fanny', 'Aura', 'Doris',
    'Érika', 'Johana', 'Karen', 'Tatiana', 'Alejandra', 'Mercedes', 'Blanca', 'Teresa', 'Isabel', 'Sofía', 'Lucía',
    'Carolina', 'Diana Marcela', 'Ángela', 'Maribel', 'Yenny', 'Rocío', 'Amparo'];
  var MALE = ['José', 'Luis', 'Jorge', 'Juan Carlos', 'Jairo', 'Édgar', 'Fernando', 'Hernán', 'Óscar', 'Álvaro', 'Javier',
    'Diego', 'Andrés', 'Felipe', 'Mauricio', 'Ricardo', 'Germán', 'Wilson', 'Fabio', 'Hugo', 'Jhon', 'Milton',
    'Robinson', 'Sebastián', 'Camilo', 'Julián', 'Santiago', 'Mario', 'Héctor', 'Orlando', 'Gustavo', 'Rubén',
    'Armando', 'Nelson', 'Freddy', 'Libardo', 'Segundo', 'Franco', 'Iván', 'Jesús', 'Byron', 'Edison', 'Harold'];
  var SURN_NARINO = ['Muñoz', 'Rosero', 'Bastidas', 'Erazo', 'Burbano', 'Guerrero', 'Ortiz', 'Delgado', 'Narváez',
    'Insuasty', 'Chamorro', 'Paz', 'Enríquez', 'Villota', 'Cabrera', 'Jojoa', 'Ceballos', 'Córdoba', 'Pantoja', 'Mora',
    'Revelo', 'Rosales', 'Zambrano', 'Arteaga', 'Santacruz', 'Moncayo', 'Hidalgo', 'Coral', 'Eraso', 'Portilla',
    'Martínez', 'Gómez', 'López', 'Rodríguez', 'Meneses', 'Obando', 'Cerón', 'Bravo', 'Torres', 'Díaz', 'Rivera',
    'Salazar', 'Estrada', 'Pinchao', 'Tulcán', 'Getial', 'Yépez', 'Ruano', 'Benítez', 'Montenegro'];
  var SURN_PACIFIC = ['Riascos', 'Cortés', 'Angulo', 'Valencia', 'Quiñones', 'Castillo', 'Montaño', 'Caicedo', 'Hurtado',
    'Preciado', 'Estupiñán', 'Banguera', 'Sinisterra', 'Arboleda', 'Mosquera'];
  var SURN_CALI = ['García', 'Hernández', 'Ramírez', 'Sánchez', 'Vargas', 'Jiménez', 'Moreno', 'Castro', 'Rojas',
    'Ospina', 'Arango', 'Londoño', 'Cárdenas', 'Mejía', 'Restrepo', 'Valencia', 'Muñoz', 'Gómez'];
  var NICKNAMES = { 'María': 'Mafe', 'Luis': 'Lucho', 'José': 'Pepe', 'Carolina': 'Caro', 'Alejandra': 'Aleja',
    'Fernando': 'Fercho', 'Daniela': 'Dani', 'Valentina': 'Vale', 'Sebastián': 'Sebas', 'Francisco': 'Pacho',
    'Johana': 'Joha', 'Camila': 'Cami', 'Natalia': 'Nata', 'Jessica': 'Jessi', 'Andrés': 'Andrés F.' };

  var CITY_WEIGHTS = [['Pasto', 46], ['Ipiales', 15], ['Tumaco', 9], ['Túquerres', 8], ['Cali', 12], [null, 10]];

  function build(nowMs) {
    var R = L.prng(18122026);
    var TZ = L.TZ;
    var NOW = nowMs;
    var LIMIT = NOW - 25 * SEC; // nada en el futuro
    var today0 = L.startOfDay(new Date(NOW), TZ).getTime();
    function at(daysAgo, hh, mm) { return today0 - daysAgo * DAY + (hh * 60 + (mm || 0)) * MIN; }
    function dayStart(ms) { return L.startOfDay(new Date(ms), TZ).getTime(); }
    function minuteOf(ms) { var p = L.partsIn(new Date(ms), TZ); return p.hour * 60 + p.minute; }
    function hexId(n) { var s = ''; for (var i = 0; i < n; i++) s += R.int(0, 15).toString(16); return s; }
    function fakeWamid() { return 'wamid.SIMULADO.' + hexId(8) + '-' + hexId(4) + '-4' + hexId(3) + '-a' + hexId(3) + '-' + hexId(12); }

    var settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    settings.bot_cities = ['Pasto', 'Ipiales', 'Tumaco', 'Túquerres', 'Cali', 'Otra ciudad'];
    settings.bot_credit_types = ['Libre inversión', 'Compra de cartera', 'Vehículo', 'Educación', 'Otro'];
    settings.whatsapp_account = { quality: 'verde', tier: 'TIER_250', event: null, updated_at: NOW - 3 * H - 12 * MIN };
    var TEXTS = settings.bot_texts;
    var HOURS_TEXT = L.hoursText(settings.business_hours);

    function inHours(ms) { return L.withinHours(new Date(ms), settings.business_hours, TZ); }
    /** Próximo momento de trabajo de un asesor (lunes a sábado 8:00–18:00). */
    function toWorkTime(ms) {
      var t = ms;
      for (var i = 0; i < 9; i++) {
        if (inHours(t)) return t;
        var p = L.partsIn(new Date(t), TZ);
        var d0 = dayStart(t);
        if (settings.business_hours.days.indexOf(p.weekday) >= 0 && p.hour < 8) t = d0 + 8 * H + R.int(3, 30) * MIN;
        else t = d0 + DAY + 8 * H + R.int(3, 30) * MIN;
      }
      return t;
    }
    /** Los clientes escriben entre las 6:40 a. m. y las 10:15 p. m. */
    function toAwake(ms) {
      var m = minuteOf(ms);
      var d0 = dayStart(ms);
      if (m < 6 * 60 + 40) return d0 + 6 * H + 40 * MIN + R.int(0, 90) * MIN;
      if (m >= 22 * 60 + 15) return d0 + DAY + 6 * H + 50 * MIN + R.int(0, 100) * MIN;
      return ms;
    }

    /* ---- Tablas ---- */
    var users = [];
    var devices = [];
    var contacts = [];
    var consents = [];
    var stageEvents = [];
    var assignEvents = [];
    var messages = [];
    var recipients = [];
    var audit = [];
    var phones = {};
    var msgSeq = 0;

    /* ---- Usuarios y equipos ---- */
    function user(id, fullName, email, role, rrOrder, createdDaysAgo) {
      var u = {
        id: id, email: email, fullName: fullName, role: role, isActive: true, receivesLeads: true, rrOrder: rrOrder,
        totpEnabled: true, mustChangePassword: false, lastLoginAt: null, createdAt: at(createdDaysAgo, 9, 30),
        updatedAt: at(createdDaysAgo, 9, 30), deletedAt: null, sessionVersion: 1,
      };
      users.push(u);
      return u;
    }
    var GER = user(1, 'Gerencia Cofinal', 'gerencia@cofinal.co', 'super_admin', 0, 128);
    var ANDREA = user(2, 'Andrea Muñoz', 'asesora@cofinal.co', 'asesor', 1, 120);
    var CARLOS = user(3, 'Carlos Rosero', 'carlos.rosero@cofinal.co', 'asesor', 2, 118);
    var DIANA = user(4, 'Diana Benavides', 'diana.benavides@cofinal.co', 'asesor', 3, 41);
    var ADVISORS = [ANDREA, CARLOS, DIANA];
    GER.lastLoginAt = at(0, 7, 48) < LIMIT ? at(0, 7, 48) : at(1, 7, 51);
    ANDREA.lastLoginAt = at(0, 7, 56) < LIMIT ? at(0, 7, 56) : at(1, 8, 2);
    CARLOS.lastLoginAt = NOW - DAY - 20 * MIN;
    DIANA.lastLoginAt = at(0, 8, 11) < LIMIT ? at(0, 8, 11) : at(1, 8, 14);

    function device(userId, label, status, createdMs, lastSeenMs, ip, approvedBy) {
      var d = {
        id: devices.length + 1, userId: userId, label: label, status: status, createdAt: createdMs,
        lastSeenAt: lastSeenMs, lastIp: ip, approvedBy: approvedBy || null,
        approvedAt: approvedBy ? createdMs + R.int(4, 40) * MIN : null,
      };
      devices.push(d);
      return d;
    }
    device(1, 'Chrome en Windows', 'aprobado', at(128, 9, 42), GER.lastLoginAt, '181.49.214.37', 1);
    device(1, 'Safari en iPhone', 'aprobado', at(96, 19, 5), at(2, 20, 14), '191.156.48.102', 1);
    device(2, 'Chrome en Android', 'aprobado', at(119, 10, 3), ANDREA.lastLoginAt, '191.95.23.180', 1);
    device(2, 'Chrome en Windows', 'aprobado', at(119, 10, 21), at(3, 17, 40), '181.49.214.37', 1);
    device(3, 'Chrome en Windows', 'aprobado', at(117, 8, 50), CARLOS.lastLoginAt, '181.49.214.37', 1);
    device(4, 'Edge en Windows', 'aprobado', at(40, 8, 35), DIANA.lastLoginAt, '181.49.214.37', 1);
    var lostPhone = device(4, 'Chrome en Android', 'revocado', at(39, 12, 10), at(16, 18, 30), '191.95.120.9', 1);
    var carlosNew = device(3, 'Chrome en Android', 'pendiente', NOW - 26 * MIN, null, '191.95.77.214', null);

    /* ---- Plantillas ---- */
    var templates = TEMPLATES.map(function (t, i) {
      return Object.assign({ id: i + 1, metaId: null, rejectedReason: null, isExample: false, syncedAt: at(34, 11, 2), createdAt: at(34, 11, 2) }, JSON.parse(JSON.stringify(t)));
    });
    var TPL_NAVIDAD = templates[0];
    var TPL_OFERTA = templates[1];

    /* ---- Personas ---- */
    function cityPick() { return R.weighted(CITY_WEIGHTS); }
    function surname(city) {
      if (city === 'Tumaco' && R.chance(0.75)) return R.pick(SURN_PACIFIC);
      if (city === 'Cali' && R.chance(0.6)) return R.pick(SURN_CALI);
      return R.pick(SURN_NARINO);
    }
    function person(city) {
      var female = R.chance(0.55);
      var first = female ? R.pick(FEMALE) : R.pick(MALE);
      var s1 = surname(city);
      var s2 = surname(city);
      if (s2 === s1) s2 = R.pick(SURN_NARINO);
      return { first: first, full: first + ' ' + s1 + (R.chance(0.82) ? ' ' + s2 : ''), female: female, s1: s1 };
    }
    function newPhone() {
      for (;;) {
        var p = '57' + R.pick(['300', '310', '315', '320']) + String(R.int(1, 9)) + String(R.int(0, 999999)).padStart(6, '0');
        if (!phones[p]) { phones[p] = true; return p; }
      }
    }
    function cedula(female) {
      var r = R();
      if (r < 0.4) return '1085' + String(R.int(0, 999999)).padStart(6, '0');
      if (female) return (R.chance(0.6) ? '27' : '59') + String(R.int(0, 999999)).padStart(6, '0');
      return (R.chance(0.5) ? '12' : '98') + String(R.int(0, 999999)).padStart(6, '0');
    }

    function contact(fields) {
      var c = Object.assign({
        id: 0, phone: newPhone(), fullName: null, city: null, tags: [], document: null, stage: 'base', creditType: null,
        assignedTo: null, assignedAt: null, origin: 'importacion', waOptIn: false, waOptInAt: null, waOptInSource: null,
        optedOut: false, optedOutAt: null, centralesStatus: 'sin_consultar', lastInboundAt: null, lastOutboundAt: null,
        lastCampaignAt: null, importBatchId: null, anonymizedAt: null, createdAt: 0, updatedAt: 0,
      }, fields);
      c.updatedAt = c.createdAt;
      c._order = contacts.length;
      contacts.push(c);
      return c;
    }
    function consentTexts(source) {
      return {
        datos: L.cleanText('Autorizó el tratamiento de sus datos personales (Ley 1581 de 2012). Fuente: ' + source, 500),
        whatsapp: L.cleanText('Autorizó recibir mensajes de Cofinal por WhatsApp. Fuente: ' + source, 500),
      };
    }
    function grantConsents(c, source, channel, evidence, byUser, when) {
      var t = consentTexts(source);
      consents.push({ contactId: c, kind: 'datos', granted: true, text: t.datos, channel: channel, evidence: evidence, createdBy: byUser, createdAt: when });
      consents.push({ contactId: c, kind: 'whatsapp', granted: true, text: t.whatsapp, channel: channel, evidence: evidence, createdBy: byUser, createdAt: when });
    }
    function logAudit(userId, action, when, entity, entityId, meta, deviceId, ip) {
      audit.push({ userId: userId, action: action, entity: entity || null, entityId: entityId === undefined ? null : entityId, ip: ip || (userId ? '181.49.214.37' : null), deviceId: deviceId || null, meta: meta || {}, createdAt: when });
    }

    /* ---- Importaciones ---- */
    var batches = [];
    function batch(fields) { var b = Object.assign({ id: batches.length + 1, createdBy: 1, status: 'terminada', error: null }, fields); batches.push(b); return b; }

    // 1. Base de clientes de octubre (Excel con columna de autorización).
    var b1At = at(45, 10, 12);
    var b1 = batch({ fileName: 'base_clientes_octubre.xlsx', optInMode: 'columna', optInSource: null, createdAt: b1At, finishedAt: b1At + 19 * SEC });
    var b1Source = 'columna «Autoriza WhatsApp» del archivo';
    var b1List = [];
    for (var i = 0; i < 150; i++) {
      var city = cityPick();
      var p = person(city);
      var tags = ['Base octubre'];
      if (R.chance(0.14)) tags.push('Pensionados');
      if (R.chance(0.1)) tags.push('Clientes 2025');
      var c = contact({
        fullName: p.full, city: city, tags: tags, document: R.chance(0.85) ? cedula(p.female) : null,
        origin: 'importacion', importBatchId: b1.id, createdAt: b1At, _female: p.female,
      });
      if (R.chance(0.78)) {
        c.waOptIn = true; c.waOptInAt = b1At; c.waOptInSource = b1Source;
        grantConsents(c, b1Source, 'importacion', 'Lote #1 · base_clientes_octubre.xlsx', 1, b1At);
      }
      b1List.push(c);
    }
    Object.assign(b1, { totalRows: 158, processed: 150, inserted: 150, updated: 0, invalid: 5, duplicated: 3, suppressed: 0 });
    logAudit(1, 'contact.import', b1.finishedAt, 'import_batch', b1.id, { status: 'terminada', rows: 158, inserted: 150, updated: 0, unchanged: 0, invalid: 5, duplicated: 3, suppressed: 0, optedIn: b1List.filter(function (x) { return x.waOptIn; }).length, optInMode: 'columna' }, 1);

    // 2. Inscritos en la feria de vivienda (todos autorizaron en el formulario).
    var b2At = at(30, 15, 40);
    var b2Source = 'Formulario de inscripción de la Feria de Vivienda de Pasto';
    var b2 = batch({ fileName: 'feria_vivienda_pasto.csv', optInMode: 'todos', optInSource: b2Source, createdAt: b2At, finishedAt: b2At + 6 * SEC });
    var b2List = [];
    for (i = 0; i < 45; i++) {
      var city2 = R.chance(0.85) ? 'Pasto' : 'Ipiales';
      var p2 = person(city2);
      var c2 = contact({
        fullName: p2.full, city: city2, tags: ['Feria Pasto'], document: R.chance(0.4) ? cedula(p2.female) : null,
        origin: 'importacion', importBatchId: b2.id, createdAt: b2At, waOptIn: true, waOptInAt: b2At, waOptInSource: b2Source, _female: p2.female,
      });
      grantConsents(c2, b2Source, 'importacion', 'Lote #2 · feria_vivienda_pasto.csv', 1, b2At);
      b2List.push(c2);
    }
    Object.assign(b2, { totalRows: 47, processed: 45, inserted: 45, updated: 0, invalid: 2, duplicated: 0, suppressed: 0 });
    logAudit(1, 'contact.import', b2.finishedAt, 'import_batch', b2.id, { status: 'terminada', rows: 47, inserted: 45, updated: 0, unchanged: 0, invalid: 2, duplicated: 0, suppressed: 0, optedIn: 45, optInMode: 'todos' }, 1);

    // 3. Importación que falló: el archivo no traía columna de celular.
    var b3At = at(28, 9, 5);
    var b3 = batch({
      fileName: 'referidos_noviembre.csv', optInMode: 'columna', optInSource: null, createdAt: b3At, finishedAt: b3At + 2 * SEC,
      status: 'fallida', error: 'No encontramos la columna del celular. Elige cuál es antes de importar.',
      totalRows: 0, processed: 0, inserted: 0, updated: 0, invalid: 0, duplicated: 0, suppressed: 0,
    });
    logAudit(1, 'contact.import', b3.finishedAt, 'import_batch', b3.id, { status: 'fallida', optInMode: 'columna' }, 1);

    /* ---- Mensajes ---- */
    function msg(fields) {
      var m = Object.assign({
        contactId: null, direction: 'out', kind: 'text', body: null, payload: null, templateName: null, waMessageId: null,
        status: 'enviado', errorCode: null, errorTitle: null, campaignId: null, sentBy: null, fromBot: false,
        businessInitiated: false, sentAt: null, deliveredAt: null, readAt: null, failedAt: null, createdAt: 0,
      }, fields);
      m._seq = msgSeq++;
      if (m.direction === 'in') { m.status = 'recibido'; m.sentAt = m.createdAt; m.waMessageId = 'wamid.SIMIN.' + hexId(24); } else if (!m.waMessageId) m.waMessageId = fakeWamid();
      if (m.direction === 'out' && !m.sentAt) m.sentAt = m.createdAt + SEC;
      messages.push(m);
      return m;
    }

    /**
     * Hilo de conversación. Avanza el reloj con cada mensaje y se detiene
     * solo si el siguiente quedaría en el futuro.
     */
    /** «buenos días», «buenas tardes» o «buenas noches» según la hora local del mensaje. */
    function greeting(ms) {
      var hh = L.partsIn(new Date(ms), TZ).hour;
      return hh < 12 ? 'buenos días' : hh < 19 ? 'buenas tardes' : 'buenas noches';
    }
    function withGreeting(text, ms) {
      var g = greeting(ms);
      return String(text).replace(/\{Saludo\}/g, g.charAt(0).toUpperCase() + g.slice(1)).replace(/\{saludo\}/g, g);
    }
    function Thread(c, start) { this.c = c; this.t = start; this.done = false; }
    Thread.prototype.cin = function (delayMs, body, kind, payload, campaignId) {
      if (this.done) return null;
      var t = toAwake(this.t + delayMs);
      if (t > LIMIT) { this.done = true; return null; }
      this.t = t;
      return msg({ contactId: this.c, direction: 'in', kind: kind || 'text', body: withGreeting(body, t), payload: payload || null, campaignId: campaignId || null, createdAt: t });
    };
    Thread.prototype.bot = function (body, extra) {
      if (this.done) return null;
      var t = this.t + R.int(1, 3) * SEC;
      if (t > LIMIT) { this.done = true; return null; }
      this.t = t;
      return msg(Object.assign({ contactId: this.c, kind: 'text', body: body, fromBot: true, createdAt: t }, extra || {}));
    };
    Thread.prototype.list = function (body, rows) {
      return this.bot(body, { kind: 'list', payload: JSON.stringify({ button: TEXTS.boton_lista, rows: rows }) });
    };
    Thread.prototype.adv = function (delayMs, userId, body) {
      if (this.done) return null;
      var t = toWorkTime(this.t + delayMs);
      if (t > LIMIT) { this.done = true; return null; }
      this.t = t;
      return msg({ contactId: this.c, kind: 'text', body: withGreeting(body, t), sentBy: userId, createdAt: t });
    };
    Thread.prototype.stage = function (delayMs, to, userId, reason) {
      if (this.done) return false;
      var t = this.t + delayMs;
      if (t > LIMIT) { this.done = true; return false; }
      this.t = t;
      changeStage(this.c, to, userId, reason || null, t);
      return true;
    };

    function changeStage(c, to, userId, reason, when) {
      if (c.stage === to) return;
      stageEvents.push({ contactId: c, from: c.stage, to: to, userId: userId, reason: reason, createdAt: when });
      c.stage = to;
      c.updatedAt = Math.max(c.updatedAt, when);
    }

    var conv = new Map(); // contacto → datos del bot
    function botData(c) {
      if (!conv.has(c)) conv.set(c, { step: 'inicio', data: {}, updatedAt: null });
      return conv.get(c);
    }

    var cities = settings.bot_cities;
    var credits = settings.bot_credit_types;

    /**
     * Flujo del bot hasta asignar asesor. Devuelve el plan del lead con la hora
     * en que terminó (el asesor se reparte después, por turno y en orden).
     */
    function botFlow(c, first, opts) {
      var o = opts || {};
      var th = new Thread(c, first.at);
      var inbound = th.cin(0, first.body, first.kind, first.payload, o.campaignId);
      if (!inbound) return null;
      var b = botData(c);
      var plan = { contact: c, start: first.at, thread: th, source: o.source, finished: false };
      // «Quiero hablar con un asesor»: el bot salta directo a asignar.
      var direct = L.detectIntent({ text: first.body, payload: first.payload, kind: first.kind }) === 'asesor';
      if (!direct) {
        th.bot(L.fill(TEXTS.saludo, { nombre: L.botFirstName(c.fullName), horario: HOURS_TEXT }));
        if (c.origin === 'whatsapp' && !b.data.greetedAt) {
          th.bot(L.noticeText(TEXTS.aviso_datos, settings.privacy_policy_url));
          b.data.avisoAt = th.t;
        }
        b.data.greetedAt = b.data.greetedAt || first.at;
      }
      if (!direct && !c.city) {
        th.list(TEXTS.pregunta_ciudad, L.optionRows(cities, 'ciudad'));
        b.step = 'ciudad';
        var cityIdx = R.weighted([[0, 50], [1, 16], [2, 9], [3, 8], [4, 12], [5, 5]]);
        var typed = R.chance(0.22);
        var picked = th.cin(R.int(25, 200) * SEC, typed ? cities[cityIdx].toLowerCase() : cities[cityIdx], typed ? 'text' : 'interactive', typed ? null : 'ciudad:' + cityIdx);
        if (!picked) return plan;
        if (b.data.avisoAt && !b.data.datosOk) {
          consents.push({ contactId: c, kind: 'datos', granted: true, text: L.noticeText(TEXTS.aviso_datos, ''), channel: 'whatsapp', evidence: null, createdBy: null, createdAt: picked.createdAt });
          b.data.datosOk = true;
        }
        c.city = cities[cityIdx];
      }
      if (!direct && !c.creditType) {
        th.list(TEXTS.pregunta_credito, L.optionRows(credits, 'credito'));
        b.step = 'credito';
        var creditIdx = o.credit !== undefined ? o.credit : R.weighted([[0, 44], [1, 22], [2, 14], [3, 12], [4, 8]]);
        var pickedCredit = th.cin(R.int(15, 140) * SEC, credits[creditIdx], 'interactive', 'credito:' + creditIdx);
        if (!pickedCredit) return plan;
        if (b.data.avisoAt && !b.data.datosOk) {
          consents.push({ contactId: c, kind: 'datos', granted: true, text: L.noticeText(TEXTS.aviso_datos, ''), channel: 'whatsapp', evidence: null, createdBy: null, createdAt: pickedCredit.createdAt });
          b.data.datosOk = true;
        }
        c.creditType = credits[creditIdx];
      }
      if (!direct && c.origin === 'whatsapp' && !b.data.nameConfirmed) {
        th.bot(TEXTS.pregunta_nombre);
        b.step = 'nombre';
        var typedName = th.cin(R.int(20, 160) * SEC, o.realName, 'text');
        if (!typedName) return plan;
        c.fullName = o.realName;
        b.data.nameConfirmed = true;
      }
      // Termina: Base → Lead y asignación por turno (el asesor se elige después).
      th.t += R.int(1, 2) * SEC;
      if (th.t > LIMIT) return plan;
      plan.finished = true;
      plan.finishAt = th.t;
      changeStage(c, 'lead', null, 'bot', th.t);
      b.step = 'listo';
      b.data.finishedAt = th.t;
      plan.assignedMsg = th.bot('{asesor}');
      if (!inHours(th.t)) th.bot(L.fill(TEXTS.fuera_de_horario, { horario: HOURS_TEXT }));
      return plan;
    }

    var plans = [];

    /* ---- Campañas: envío por franjas ---- */
    function legalSlots(dayMs, fromHour, toHour) {
      var w = L.marketingWindow(new Date(dayMs + 12 * H), TZ);
      if (!w) return null;
      var from = Math.max(w.from, fromHour * 60);
      var to = Math.min(w.to, toHour * 60);
      return to > from ? { from: from, to: to } : null;
    }
    /** Horas de envío de n mensajes desde launch, con tope diario (repartidos en la franja). */
    function schedule(launchMs, cap, fromHour, toHour, n) {
      var out = [];
      var day = dayStart(launchMs);
      for (var d = 0; d < 60 && out.length < n; d++, day += DAY) {
        var w = legalSlots(day, fromHour, toHour);
        if (!w) continue;
        var startMin = d === 0 ? Math.max(w.from, minuteOf(launchMs) + 1) : w.from;
        if (startMin >= w.to) continue;
        var spacing = (w.to - w.from) / cap;
        var k = 0;
        for (var m = startMin; m < w.to && k < cap && out.length < n; m += spacing, k++) {
          out.push(day + Math.round(m * MIN) + R.int(0, Math.max(1, Math.floor(spacing * 40))) * SEC);
        }
      }
      return out;
    }

    function templateMessage(c, tpl, campaignId, sentAt) {
      var first = L.templateFirstName(c.fullName);
      var payloads = L.payloadsFor(tpl.buttons);
      var shown = tpl.buttons.map(function (b, index) { return { index: index, type: b.type, text: b.text, payload: payloads[index] || b.text }; });
      var m = msg({
        contactId: c, kind: 'template', body: tpl.bodyText.replace(/\{\{1\}\}/g, first), templateName: tpl.name,
        payload: JSON.stringify({ buttons: shown }), campaignId: campaignId, businessInitiated: true,
        createdAt: sentAt - R.int(1, 2) * SEC, sentAt: sentAt,
      });
      c.lastOutboundAt = Math.max(c.lastOutboundAt || 0, sentAt);
      c.lastCampaignAt = Math.max(c.lastCampaignAt || 0, sentAt);
      return m;
    }

    /** Envía una campaña y simula entregas, lecturas y respuestas. */
    function runCampaign(camp, tpl, list, times, mix) {
      list.forEach(function (c, idx) {
        var r = { campaignId: camp, contactId: c, status: 'pendiente', messageId: null, errorCode: null, errorTitle: null, skipReason: null, replyPayload: null, sentAt: null, updatedAt: camp.launchedAt };
        recipients.push(r);
        var sentAt = times[idx];
        if (sentAt === undefined || sentAt > LIMIT) return;
        var m = templateMessage(c, tpl, camp, sentAt);
        r.message = m;
        r.sentAt = sentAt;
        r.updatedAt = sentAt;
        botData(c);
        if (R.chance(mix.failed)) {
          var err = R.chance(0.5) ? [131049, 'This message was not delivered to maintain healthy ecosystem engagement.'] : [131026, 'Message undeliverable'];
          m.status = 'fallido'; m.failedAt = sentAt + R.int(2, 30) * SEC; m.errorCode = err[0]; m.errorTitle = err[1];
          r.status = 'fallido'; r.errorCode = err[0]; r.errorTitle = err[1]; r.updatedAt = m.failedAt;
          return;
        }
        var delivered = sentAt + (R.chance(0.92) ? R.int(2, 40) * SEC : R.int(20, 420) * MIN);
        if (delivered > LIMIT) { m.status = 'enviado'; r.status = 'enviado'; return; }
        m.status = 'entregado'; m.deliveredAt = delivered; r.status = 'entregado'; r.updatedAt = delivered;
        var age = NOW - sentAt;
        var readP = age < 6 * H ? mix.read * 0.55 : age < 30 * H ? mix.read * 0.85 : mix.read;
        if (!R.chance(readP)) return;
        var read = toAwake(delivered + (age < 6 * H ? R.int(1, 35) * MIN : R.chance(0.6) ? R.int(1, 50) * MIN : R.int(1, 9) * H));
        if (read > LIMIT) return;
        m.status = 'leido'; m.readAt = read; r.status = 'leido'; r.updatedAt = read;
        var reply = R.weighted([['INTERESADO', mix.interested], ['NO_POR_AHORA', mix.notNow], ['BAJA', mix.optOut], ['TEXTO', mix.text], [null, 1 - mix.interested - mix.notNow - mix.optOut - mix.text]]);
        if (!reply) return;
        var replyAt = toAwake(read + R.int(1, 25) * MIN);
        if (replyAt > LIMIT) return;
        r.replyAt = replyAt;
        r.reply = reply;
      });
    }

    /** Lo que hace el bot con cada respuesta a una campaña. */
    function handleReplies(camp, onlyBase) {
      recipients.filter(function (r) { return r.campaignId === camp && r.reply; }).sort(function (a, b) { return a.replyAt - b.replyAt; }).forEach(function (r) {
        var c = r.contactId;
        var BTN = { INTERESADO: 'Me interesa', NO_POR_AHORA: 'No por ahora', BAJA: 'No recibir más' };
        if (onlyBase && (c.stage !== 'base' || c.optedOut)) {
          // Ya lo atiende un asesor: el bot no responde, le llega al asesor.
          if (r.reply === 'BAJA' || c.optedOut) { r.reply = null; return; }
          var th0 = new Thread(c, r.replyAt);
          var said = th0.cin(0, r.reply === 'TEXTO' ? R.pick(['¡Feliz Navidad para ustedes también! 🎄', 'Gracias, igualmente 🙏', 'Feliz Navidad, ¿todavía está vigente lo que hablamos?']) : BTN[r.reply], r.reply === 'TEXTO' ? 'text' : 'button', r.reply === 'TEXTO' ? null : r.reply, camp);
          if (said) { r.status = 'respondio'; r.replyPayload = r.reply === 'TEXTO' ? null : r.reply; r.updatedAt = said.createdAt; }
          return;
        }
        r.status = 'respondio';
        r.updatedAt = r.replyAt;
        if (r.reply === 'INTERESADO' || r.reply === 'TEXTO') {
          r.replyPayload = r.reply === 'INTERESADO' ? 'INTERESADO' : null;
          var first = r.reply === 'INTERESADO'
            ? { at: r.replyAt, body: 'Me interesa', kind: 'button', payload: 'INTERESADO' }
            : { at: r.replyAt, body: R.pick(['¿Qué tasa manejan?', 'Buenas, ¿de cuánto es el préstamo?', 'Hola, me interesa, ¿qué necesito?', 'Información por favor']), kind: 'text' };
          var plan = botFlow(c, first, { campaignId: camp, source: camp.name });
          if (plan) plans.push(plan);
          return;
        }
        var th = new Thread(c, r.replyAt);
        var tapped = th.cin(0, BTN[r.reply], 'button', r.reply, camp);
        if (!tapped) return;
        r.replyPayload = r.reply;
        if (r.reply === 'NO_POR_AHORA') {
          th.bot(TEXTS.no_por_ahora);
          botData(c).step = 'inicio';
        } else {
          th.bot(TEXTS.baja);
          c.optedOut = true;
          c.optedOutAt = tapped.createdAt;
          consents.push({ contactId: c, kind: 'whatsapp', granted: false, text: 'El cliente pidió por WhatsApp no recibir más mensajes de campañas.', channel: 'whatsapp', evidence: null, createdBy: null, createdAt: tapped.createdAt });
          botData(c).step = 'listo';
          botData(c).data.optedOutAt = tapped.createdAt;
        }
      });
    }

    function legalDayBack(fromDaysAgo, weekdaysOnly) {
      for (var d = fromDaysAgo; d < fromDaysAgo + 10; d++) {
        var w = L.marketingWindow(new Date(at(d, 12, 0)), TZ);
        if (w && (!weekdaysOnly || w.to > 15 * 60)) return d;
      }
      return fromDaysAgo;
    }

    /* ---- Campaña 1: Libre inversión noviembre (terminada) ---- */
    var c1Day = legalDayBack(25, true);
    var camp1 = {
      id: 1, name: 'Libre inversión noviembre', templateId: TPL_OFERTA.id, flyerUrl: null, flyerMime: null,
      filters: { cities: [], tags: ['Base octubre', 'Feria Pasto'], stages: ['base'] }, dailyCap: 45, sendFromHour: 8, sendToHour: 18,
      startAt: at(c1Day, 7, 52), status: 'terminada', pauseReason: null, totalRecipients: 0, createdBy: 1,
      launchedAt: at(c1Day, 7, 52), finishedAt: null, createdAt: at(c1Day + 2, 16, 20), updatedAt: null,
    };
    var c1List = b1List.concat(b2List).filter(function (c) { return c.waOptIn && !c.optedOut; }).sort(function (a, b) { return a._order - b._order; });
    camp1.totalRecipients = c1List.length;
    var c1Times = schedule(camp1.launchedAt, camp1.dailyCap, 8, 18, c1List.length);
    camp1.finishedAt = c1Times[c1Times.length - 1] + 20 * SEC;
    camp1.updatedAt = camp1.finishedAt;
    runCampaign(camp1, TPL_OFERTA, c1List, c1Times, { failed: 0.03, read: 0.72, interested: 0.18, notNow: 0.07, optOut: 0.035, text: 0.03 });
    // La historia necesita al menos dos bajas (una pidió además borrar sus datos).
    var c1Read = recipients.filter(function (r) { return r.campaignId === camp1 && r.status === 'leido' && !r.reply; });
    for (var nb = recipients.filter(function (r) { return r.campaignId === camp1 && r.reply === 'BAJA'; }).length; nb < 2 && c1Read.length; nb++) {
      var forced = c1Read.splice(Math.floor(c1Read.length / 2), 1)[0];
      forced.reply = 'BAJA';
      forced.replyAt = toAwake(forced.message.readAt + R.int(2, 20) * MIN);
    }
    handleReplies(camp1, false);
    logAudit(1, 'campaign.create', camp1.createdAt, 'campaign', 1, { templateId: TPL_OFERTA.id, dailyCap: 45, hasFlyer: false }, 1);
    logAudit(1, 'campaign.launch', camp1.launchedAt - 40 * SEC, 'campaign', 1, { recipients: c1List.length, templateId: TPL_OFERTA.id }, 1);

    /* ---- 4. Docentes de Ipiales y Túquerres (Excel) ---- */
    var b4At = at(12, 11, 30);
    var b4 = batch({ fileName: 'docentes_ipiales.xlsx', optInMode: 'columna', optInSource: null, createdAt: b4At, finishedAt: b4At + 7 * SEC });
    var b4List = [];
    for (i = 0; i < 40; i++) {
      var city4 = R.weighted([['Ipiales', 60], ['Túquerres', 30], ['Pasto', 10]]);
      var p4 = person(city4);
      var c4 = contact({
        fullName: p4.full, city: city4, tags: ['Docentes'], document: R.chance(0.95) ? cedula(p4.female) : null,
        origin: 'importacion', importBatchId: b4.id, createdAt: b4At, _female: p4.female,
      });
      if (R.chance(0.72)) {
        c4.waOptIn = true; c4.waOptInAt = b4At; c4.waOptInSource = 'columna «Acepta mensajes» del archivo';
        grantConsents(c4, 'columna «Acepta mensajes» del archivo', 'importacion', 'Lote #4 · docentes_ipiales.xlsx', 1, b4At);
      }
      b4List.push(c4);
    }
    // Dos docentes ya estaban en la base: se les sumó la etiqueta.
    b1List.filter(function (c) { return c.city === 'Ipiales' && !c.optedOut; }).slice(0, 2).forEach(function (c) { c.tags.push('Docentes'); c.updatedAt = b4At; });
    Object.assign(b4, { totalRows: 44, processed: 42, inserted: 40, updated: 2, invalid: 2, duplicated: 0, suppressed: 0 });
    logAudit(1, 'contact.import', b4.finishedAt, 'import_batch', b4.id, { status: 'terminada', rows: 44, inserted: 40, updated: 2, unchanged: 0, invalid: 2, duplicated: 0, suppressed: 0, optedIn: b4List.filter(function (x) { return x.waOptIn; }).length, optInMode: 'columna' }, 1);

    /* ---- Clientes que escribieron por WhatsApp ---- */
    var FIRST_MESSAGES = ['Hola', '{Saludo}', 'Hola, {saludo}', 'Buenas, quiero información de un crédito',
      'Hola, vi la publicidad en Facebook', 'Información por favor', '{Saludo}, ¿cuáles son los requisitos para un préstamo?',
      'Hola, ¿prestan a pensionados?', 'Necesito un préstamo', 'Hola 👋', 'Buen día, ¿manejan compra de cartera?',
      'Hola, me pasaron este número para un crédito'];
    var waAges = [];
    for (i = 0; i < 6; i++) waAges.push(R.int(4, 23 * 60) * MIN);
    for (i = 0; i < 9; i++) waAges.push(DAY + R.int(0, 2 * 24 * 60) * MIN);
    for (i = 0; i < 12; i++) waAges.push(3 * DAY + R.int(0, 5 * 24 * 60) * MIN);
    for (i = 0; i < 18; i++) waAges.push(8 * DAY + R.int(0, 12 * 24 * 60) * MIN);
    waAges.sort(function (a, b) { return b - a; });
    waAges.forEach(function (age, k) {
      var startAt = toAwake(NOW - age);
      if (startAt > LIMIT) startAt = NOW - R.int(3, 20) * MIN;
      var city = cityPick() || 'Pasto';
      var pw = person(city);
      var wantsAdvisor = k % 9 === 4;
      var profile = wantsAdvisor ? 'full' : R.weighted([['first', 55], ['full', 25], ['nick', 12], ['none', 8]]);
      var firstOnly = pw.first.split(' ')[0];
      var profileName = profile === 'first' ? pw.first : profile === 'full' ? pw.full : profile === 'nick' ? (NICKNAMES[firstOnly] || firstOnly) + ' ' + R.pick(['🌻', '✨', '🙏', '']) : null;
      var c = contact({ fullName: profileName ? L.cleanText(profileName, 80) : null, origin: 'whatsapp', createdAt: startAt, _female: pw.female });
      // Los más recientes pueden ir a mitad del cuestionario.
      var plan = botFlow(c, { at: startAt, body: wantsAdvisor ? 'Buenas, quiero hablar con un asesor' : R.pick(FIRST_MESSAGES), kind: 'text' }, { source: 'whatsapp', realName: pw.full });
      if (plan) plans.push(plan);
    });

    /* ---- Altas manuales (gerencia) ---- */
    var manualList = [];
    for (i = 0; i < 20; i++) {
      var cityM = R.weighted([['Pasto', 70], ['Cali', 20], ['Ipiales', 10]]);
      var pm = person(cityM);
      var createdM = toWorkTime(at(R.int(2, 40), R.int(8, 16), R.int(0, 59)));
      if (createdM > LIMIT) createdM = at(3, 10, 15);
      var cm = contact({ fullName: pm.full, city: cityM, tags: R.chance(0.6) ? ['Referidos'] : [], origin: 'manual', createdAt: createdM, _female: pm.female });
      if (R.chance(0.5)) {
        var src = 'Formato de autorización firmado en la oficina de Pasto';
        cm.waOptIn = true; cm.waOptInAt = createdM; cm.waOptInSource = src;
        grantConsents(cm, src, 'asesor', src, 1, createdM);
      }
      logAudit(1, 'contact.create', createdM, 'contact', cm, { waOptIn: cm.waOptIn }, 1);
      manualList.push(cm);
    }

    /* ---- Campaña 2: Navidad 2026 (en curso, ~60 %) ---- */
    var eligibleAt = function (c, when) {
      return c.createdAt < when && c.waOptIn && !(c.optedOut && c.optedOutAt < when) && (!c.lastCampaignAt || c.lastCampaignAt < when - 7 * DAY);
    };
    // Días legales de envío hasta hoy: 3 completos antes de hoy y lo que va de hoy.
    var sendDays = [];
    for (var d = 1; sendDays.length < 3 && d < 15; d++) {
      if (legalSlots(at(d, 0, 0), 8, 18)) sendDays.push(d);
    }
    var launchDay = sendDays[sendDays.length - 1];
    var c2Launch = at(launchDay, 7, 46);
    var NARINO = ['Pasto', 'Ipiales', 'Túquerres', 'Tumaco'];
    var c2List = contacts.filter(function (c) { return NARINO.indexOf(c.city) >= 0 && eligibleAt(c, c2Launch); }).sort(function (a, b) { return a._order - b._order; });
    var todayW = legalSlots(today0, 8, 18);
    var nowMin = minuteOf(NOW);
    var todayFrac = !todayW ? 0 : nowMin <= todayW.from ? 0 : nowMin >= todayW.to ? 1 : (nowMin - todayW.from) / (todayW.to - todayW.from);
    var cap2 = Math.max(20, Math.min(180, Math.round((c2List.length * 0.6) / (3 + todayFrac))));
    var camp2 = {
      id: 2, name: 'Navidad 2026', templateId: TPL_NAVIDAD.id, flyerUrl: FLYER_NAVIDAD, flyerMime: 'image/png',
      filters: { cities: NARINO, tags: [], stages: [] }, dailyCap: cap2, sendFromHour: 8, sendToHour: 18,
      startAt: c2Launch, status: 'enviando', pauseReason: null, totalRecipients: c2List.length, createdBy: 1,
      launchedAt: c2Launch, finishedAt: null, createdAt: at(launchDay + 1, 17, 5), updatedAt: c2Launch,
    };
    var c2Times = schedule(c2Launch, cap2, 8, 18, c2List.length).filter(function (t) { return t <= LIMIT; });
    runCampaign(camp2, TPL_NAVIDAD, c2List, c2Times, { failed: 0.02, read: 0.66, interested: 0.11, notNow: 0.05, optOut: 0.02, text: 0.04 });
    logAudit(1, 'campaign.create', camp2.createdAt, 'campaign', 2, { templateId: TPL_NAVIDAD.id, dailyCap: cap2, hasFlyer: true }, 1);
    logAudit(1, 'campaign.update', camp2.createdAt + 6 * MIN, 'campaign', 2, { fields: ['flyer'] }, 1);
    logAudit(1, 'campaign.launch', c2Launch - 30 * SEC, 'campaign', 2, { recipients: c2List.length, templateId: TPL_NAVIDAD.id }, 1);

    /* ---- Reparto por turnos (en orden de llegada) ---- */
    // Los leads de la Navidad se resuelven antes del reparto: el bot los
    // atiende solo si siguen en Base.
    function assignRoundRobin() {
      var done = plans.filter(function (p) { return p.finished; }).sort(function (a, b) { return a.finishAt - b.finishAt; });
      var idx = -1;
      done.forEach(function (p) {
        if (p.advisor) return;
        idx = (idx + 1) % ADVISORS.length;
        var a = ADVISORS[idx];
        p.advisor = a;
        p.contact.assignedTo = a.id;
        p.contact.assignedAt = p.finishAt;
        assignEvents.push({ contactId: p.contact, fromUser: null, toUser: a.id, byUser: null, reason: 'turno', createdAt: p.finishAt });
        if (p.assignedMsg) p.assignedMsg.body = L.fill(TEXTS.asignado, { nombre: L.botFirstName(p.contact.fullName), asesor: L.botFirstName(a.fullName) });
        settings.round_robin_last_user = a.id;
      });
    }
    // Primero las respuestas de la Navidad de quien seguía en Base a esa hora.
    handleReplies(camp2, true);
    assignRoundRobin();

    /* ---- Trabajo de los asesores ---- */
    var SCRIPTS = {
      greet: [
        ['a', [4, 40], 'Hola {first}, {saludo}. Te saluda {adv} de Cofinal 😊 ¿Me cuentas para qué necesitas el crédito y de cuánto sería más o menos?'],
        ['c', [6, 70], 'Hola {adv}, buenas. Es para ponerme al día con unas deudas, como 5 millones'],
        ['a', [2, 15], 'Listo {first}. ¿Trabajas como empleado, pensionado o eres independiente?'],
      ],
      'Libre inversión': [
        ['a', [4, 40], 'Hola {first}, {saludo}. Te saluda {adv} de Cofinal. ¿Para qué necesitas el crédito y de cuánto más o menos?'],
        ['c', [8, 90], 'Hola, {saludo}. Es para arreglar la casa, unos 8 millones'],
        ['a', [2, 15], 'Perfecto. ¿Eres empleado, pensionado o independiente?'],
        ['c', [5, 60], 'Soy docente, nombrado en propiedad'],
        ['a', [2, 12], 'Excelente, por libranza te queda una cuota cómoda. ¿Me regalas foto de la cédula por ambos lados y el último desprendible de pago?'],
        ['c', [20, 240], '[Imagen]', 'image'],
        ['c', [0.3, 1], '[Imagen]', 'image'],
        ['c', [0.5, 2], 'Ese es el desprendible de noviembre'],
        ['stage', [3, 20], 'prospecto'],
        ['a', [0.5, 3], 'Recibido, gracias {first}. Ya lo paso a estudio y mañana te cuento cómo nos fue.'],
      ],
      'Compra de cartera': [
        ['c', [3, 30], 'Buenas, ¿ustedes compran cartera? Tengo dos tarjetas y un crédito con otro banco'],
        ['a', [3, 35], 'Hola {first}, claro que sí. Unificamos todo en una sola cuota, normalmente más baja que lo que pagas hoy. ¿Cuánto debes en total, más o menos?'],
        ['c', [10, 120], 'Como 15 millones entre todo'],
        ['a', [2, 15], 'Listo. Para el estudio necesito tu autorización para consultar centrales de riesgo. ¿Me la confirmas?'],
        ['c', [3, 50], 'Sí, autorizo la consulta'],
        ['centrales', [20, 180], 'al_dia'],
        ['stage', [1, 5], 'prospecto'],
        ['a', [1, 5], 'Gracias {first}. Revisé y estás al día 👍 Te armo la propuesta y te la mando hoy mismo.'],
      ],
      'Vehículo': [
        ['c', [3, 30], 'Hola, quiero sacar una moto, ¿financian?'],
        ['a', [3, 35], '¡Hola {first}! Sí, financiamos moto nueva y usada. ¿Ya tienes la cotización del concesionario?'],
        ['c', [10, 180], 'Sí, es una moto de 6.900.000'],
        ['a', [2, 15], 'Muy bien. ¿Quieres dar cuota inicial o la financiamos completa?'],
        ['c', [5, 60], 'Puedo dar 1 millón de inicial'],
        ['stage', [2, 10], 'prospecto'],
        ['a', [0.5, 3], 'Perfecto, con eso la cuota baja bastante. Mándame la cotización y tu cédula y arranco el estudio.'],
        ['c', [30, 300], '[Documento]', 'document'],
      ],
      'Educación': [
        ['c', [3, 30], '{Saludo}, necesito financiar el semestre de mi hija'],
        ['a', [3, 35], 'Hola {first}, con gusto. El crédito educativo lo pagas en cuotas mensuales durante el semestre. ¿De cuánto es la matrícula?'],
        ['c', [10, 120], '2.800.000'],
        ['a', [4, 25], 'Te puede quedar en 6 cuotas de unos $520.000. ¿Te mando la simulación?'],
        ['c', [3, 40], 'Sí porfa'],
        ['stage', [2, 10], 'prospecto'],
        ['a', [1, 6], 'Listo, ya te la envié al correo. Si te sirve, me mandas el recibo de matrícula y tu cédula.'],
      ],
      aprobado: [
        ['a', [18 * 60, 50 * 60], '{first}, buenas noticias: tu crédito quedó aprobado ✅ El desembolso sale mañana antes del mediodía.'],
        ['stage', [0.2, 1], 'aprobado'],
        ['c', [5, 90], '¡Qué bien! Muchas gracias {adv} 🙏'],
        ['a', [2, 20], 'Con mucho gusto. Cualquier cosa me escribes por aquí.'],
      ],
      reportado: [
        ['c', [5, 60], '¿Me pueden prestar aunque esté reportado?'],
        ['a', [4, 40], 'Hola {first}, gracias por escribir. Con un reporte vigente por ahora no podemos aprobar el crédito. Cuando te pongas al día, escríbenos y lo estudiamos de nuevo.'],
        ['centrales', [0.5, 2], 'reportado'],
        ['stage', [0.5, 2], 'descartado'],
        ['c', [5, 120], 'Ok, gracias'],
      ],
      yaNo: [
        ['a', [4, 40], 'Hola {first}, te saluda {adv} de Cofinal. ¿Todavía necesitas el crédito? Te puedo ayudar con la simulación.'],
        ['c', [60, 600], 'Ya no lo necesito, gracias. Me salió por otro lado'],
        ['a', [3, 30], 'Entendido {first}, gracias por avisar. Aquí estamos si más adelante lo necesitas.'],
        ['stage', [1, 5], 'descartado'],
      ],
    };
    var WAITING = {
      lead: ['¿A qué hora me pueden llamar?', 'Soy independiente, tengo un negocio de ropa en el centro', 'Trabajo como empleada en un almacén, con contrato fijo',
        '¿Cuánto me quedaría la cuota a 24 meses?', 'Hola {adv}, ¿sigue en pie lo del crédito?'],
      prospecto: ['{Saludo}, ¿ya revisaron mis papeles?', 'Hola {adv}, ¿cómo va el estudio?', '¿Ya hay respuesta?', 'Ok, quedo atento',
        '¿Necesitan algún otro documento?'],
    };

    function runScript(th, steps, a) {
      var c = th.c;
      var first = L.botFirstName(c.fullName) || 'cliente';
      var adv = L.botFirstName(a.fullName);
      for (var s = 0; s < steps.length && !th.done; s++) {
        var st = steps[s];
        var delay = Math.round((st[1][0] + R() * (st[1][1] - st[1][0])) * MIN);
        var text = String(st[2]).replace(/\{first\}/g, first).replace(/\{adv\}/g, adv);
        if (st[0] === 'a') th.adv(delay, a.id, text);
        else if (st[0] === 'c') th.cin(delay, text, st[3] || 'text');
        else if (st[0] === 'stage') th.stage(delay, st[2], a.id);
        else if (st[0] === 'centrales') { th.t += delay; if (th.t > LIMIT) th.done = true; else c.centralesStatus = st[2]; }
      }
      return th;
    }

    plans.filter(function (p) { return p.finished && p.advisor; }).sort(function (a, b) { return a.finishAt - b.finishAt; }).forEach(function (p) {
      var c = p.contact;
      var a = p.advisor;
      var th = p.thread;
      var age = NOW - p.finishAt;
      var outcome;
      if (age < 5 * H) outcome = R.weighted([['wait', 60], ['greet', 40]]);
      else if (age < 2 * DAY) outcome = R.weighted([['greet', 70], ['prospecto', 30]]);
      else if (age < 7 * DAY) outcome = R.weighted([['greet', 48], ['prospecto', 28], ['aprobado', 8], ['reportado', 7], ['yaNo', 9]]);
      else outcome = R.weighted([['greet', 38], ['prospecto', 26], ['aprobado', 16], ['reportado', 9], ['yaNo', 11]]);
      if (outcome === 'wait') {
        th.cin(R.int(1, 25) * MIN, R.pick(['Gracias 🙏', 'Listo, quedo pendiente', 'Ok gracias', 'Bueno, espero entonces']));
        return;
      }
      if (outcome === 'greet') { runScript(th, SCRIPTS.greet, a); }
      else if (outcome === 'reportado') { runScript(th, SCRIPTS.reportado, a); }
      else if (outcome === 'yaNo') { runScript(th, SCRIPTS.yaNo, a); }
      else {
        runScript(th, SCRIPTS[c.creditType] || SCRIPTS['Libre inversión'], a);
        if (outcome === 'aprobado' && c.stage === 'prospecto') runScript(th, SCRIPTS.aprobado, a);
        if (c.stage === 'aprobado') c.centralesStatus = 'al_dia';
      }
      // Algunos clientes vuelven a escribir hoy: chat sin leer y ventana abierta.
      if (!th.done && (c.stage === 'lead' || c.stage === 'prospecto') && R.chance(age < 3 * DAY ? 0.35 : 0.14)) {
        var back = Math.max(th.t + 10 * MIN, NOW - R.int(8, 20 * 60) * MIN);
        var th2 = new Thread(c, back);
        th2.cin(0, R.pick(WAITING[c.stage]).replace(/\{adv\}/g, L.botFirstName(a.fullName)));
      }
    });

    // Algunos asesores hacen seguimiento de clientes asignados a mano.
    manualList.slice(0, 8).forEach(function (cm, k) {
      var a = ADVISORS[k % 3];
      var when = toWorkTime(cm.createdAt + R.int(10, 90) * MIN);
      if (when > LIMIT) return;
      cm.assignedTo = a.id;
      cm.assignedAt = when;
      assignEvents.push({ contactId: cm, fromUser: null, toUser: a.id, byUser: 1, reason: 'reasignacion', createdAt: when });
      changeStage(cm, 'lead', 1, null, when);
      logAudit(1, 'contact.update', when, 'contact', cm, { fields: ['stage', 'assignedTo'], stageFrom: 'base', stageTo: 'lead', assignedFrom: null, assignedTo: a.id }, 1);
      var later = toWorkTime(when + R.int(1, 4) * DAY);
      if (k % 4 === 1 && later < LIMIT) changeStage(cm, 'prospecto', a.id, null, later);
      if (k === 5 && later + 2 * DAY < LIMIT) { changeStage(cm, 'aprobado', a.id, null, toWorkTime(later + 2 * DAY)); cm.centralesStatus = 'al_dia'; }
    });

    // Un cliente le escribió a Carlos y el mensaje no se pudo entregar.
    var carlosLead = plans.find(function (p) { return p.advisor === CARLOS && p.finished && NOW - p.finishAt > 4 * DAY && p.contact.stage === 'lead'; });
    if (carlosLead) {
      var fm = new Thread(carlosLead.contact, Math.max(carlosLead.thread.t, NOW - 3 * DAY)).adv(20 * MIN, CARLOS.id, 'Hola {first}, ¿pudiste revisar la simulación que te envié?'.replace('{first}', L.botFirstName(carlosLead.contact.fullName)));
      if (fm) { fm.status = 'fallido'; fm.failedAt = fm.sentAt + 3 * SEC; fm.errorCode = 131026; fm.errorTitle = 'Message undeliverable'; fm._fixed = true; }
    }

    /* ---- Ley 1581: un cliente pidió borrar sus datos ---- */
    var toForget = recipients.find(function (r) { return r.campaignId === camp1 && r.replyPayload === 'BAJA'; });
    var anonymized = null;
    if (toForget) {
      anonymized = toForget.contactId;
      var when1581 = at(legalDayBack(8, true), 10, 37);
      anonymized.suppressedPhone = anonymized.phone;
      anonymized.fullName = 'Contacto eliminado';
      anonymized.document = null; anonymized.city = null; anonymized.tags = []; anonymized.waOptIn = false; anonymized.waOptInSource = null;
      anonymized.optedOut = true; anonymized.anonymizedAt = when1581; anonymized.updatedAt = when1581;
      messages.forEach(function (m) { if (m.contactId === anonymized) { m.body = null; m.payload = null; m.waMessageId = null; } });
      logAudit(1, 'contact.anonymize', when1581, 'contact', anonymized, { messages: messages.filter(function (m) { return m.contactId === anonymized; }).length, recipientsSkipped: 0 }, 1);
    }

    /* ---- Borrador: Año Nuevo 2027 ---- */
    var newYear = Date.UTC(2027, 0, 4, 13, 0); // 4 de enero de 2027, 8:00 a. m. en Bogotá
    var draftStart = newYear > NOW + 2 * DAY ? newYear : toWorkTime(NOW + 4 * DAY);
    var camp3 = {
      id: 3, name: 'Año Nuevo 2027', templateId: TPL_OFERTA.id, flyerUrl: null, flyerMime: null,
      filters: { cities: ['Cali'], tags: [], stages: ['base', 'lead'] }, dailyCap: 60, sendFromHour: 8, sendToHour: 17,
      startAt: draftStart, status: 'borrador', pauseReason: null, totalRecipients: 0, createdBy: 1,
      launchedAt: null, finishedAt: null, createdAt: at(1, 16, 45), updatedAt: at(1, 16, 52),
    };
    logAudit(1, 'campaign.create', camp3.createdAt, 'campaign', 3, { templateId: TPL_OFERTA.id, dailyCap: 60, hasFlyer: false }, 1);
    logAudit(1, 'campaign.update', camp3.updatedAt, 'campaign', 3, { fields: ['filters', 'startAt'] }, 1);

    /* ---- Estados de los mensajes de bot y asesores ---- */
    var byContact = new Map();
    messages.forEach(function (m) {
      if (!byContact.has(m.contactId)) byContact.set(m.contactId, []);
      byContact.get(m.contactId).push(m);
    });
    byContact.forEach(function (list) {
      list.sort(function (a, b) { return a.createdAt - b.createdAt || a._seq - b._seq; });
      list.forEach(function (m, k) {
        if (m.direction !== 'out' || m.kind === 'template' || m._fixed) return;
        var next = list.slice(k + 1).find(function (x) { return x.direction === 'in'; });
        var delivered = m.sentAt + R.int(1, 6) * SEC;
        if (delivered > LIMIT) { m.status = 'enviado'; return; }
        m.deliveredAt = delivered;
        if (next) {
          m.status = 'leido';
          m.readAt = Math.min(next.createdAt - R.int(5, 40) * SEC, m.sentAt + R.int(10, 240) * SEC);
          if (m.readAt < delivered) m.readAt = delivered + SEC;
        } else if (NOW - m.sentAt > 40 * MIN && R.chance(0.7)) {
          m.status = 'leido';
          m.readAt = Math.min(LIMIT, toAwake(m.sentAt + R.int(1, 120) * MIN));
        } else {
          m.status = 'entregado';
        }
      });
    });

    /* ---- Respuestas atribuidas a la campaña más reciente (30 días) ---- */
    var sendsBy = new Map();
    recipients.forEach(function (r) {
      if (!r.sentAt || r.status === 'fallido') return;
      if (!sendsBy.has(r.contactId)) sendsBy.set(r.contactId, []);
      sendsBy.get(r.contactId).push(r);
    });
    messages.forEach(function (m) {
      if (m.direction !== 'in') return;
      var best = null;
      (sendsBy.get(m.contactId) || []).forEach(function (r) {
        if (r.sentAt <= m.createdAt && m.createdAt - r.sentAt <= 30 * DAY && (!best || r.sentAt > best.sentAt)) best = r;
      });
      if (!best) return;
      m.campaignId = best.campaignId;
      if (['enviado', 'entregado', 'leido', 'respondio'].indexOf(best.status) >= 0) {
        best.status = 'respondio';
        if (/^(INTERESADO|NO_POR_AHORA|BAJA)$/.test(m.payload || '')) best.replyPayload = m.payload;
        best.updatedAt = Math.max(best.updatedAt || 0, m.createdAt);
      }
    });

    /* ---- Ids en orden de llegada ---- */
    contacts.sort(function (a, b) { return a.createdAt - b.createdAt || a._order - b._order; });
    contacts.forEach(function (c, k) { c.id = k + 1; });
    messages.sort(function (a, b) { return a.createdAt - b.createdAt || a._seq - b._seq; });
    messages.forEach(function (m, k) { m.id = k + 1; });
    if (anonymized) anonymized.phone = 'eliminado-' + anonymized.id;
    recipients.sort(function (a, b) { return a.campaignId.id - b.campaignId.id || a.contactId.id - b.contactId.id; });
    recipients.forEach(function (r, k) { r.id = k + 1; if (r.message) r.messageId = r.message.id; });

    /* ---- Conversaciones ---- */
    var conversations = {};
    byContact.forEach(function (list, c) {
      var lastAt = 0; var lastIn = 0; var unread = 0; var lastHumanOrRead = 0;
      list.forEach(function (m) {
        lastAt = Math.max(lastAt, m.createdAt);
        if (m.direction === 'in') lastIn = Math.max(lastIn, m.createdAt);
        if (m.direction === 'out' && m.sentBy) lastHumanOrRead = Math.max(lastHumanOrRead, m.createdAt);
        if (m.direction === 'out') c.lastOutboundAt = Math.max(c.lastOutboundAt || 0, m.sentAt || m.createdAt);
      });
      list.forEach(function (m) { if (m.direction === 'in' && m.createdAt > lastHumanOrRead) unread += 1; });
      if (!lastIn || NOW - lastIn > 3 * DAY) unread = 0;
      if (c.anonymizedAt) unread = 0;
      var b = conv.get(c) || { step: 'inicio', data: {} };
      if (c.anonymizedAt) b.data = {};
      conversations[c.id] = {
        contactId: c.id,
        windowExpiresAt: lastIn ? lastIn + DAY : null,
        lastMessageAt: lastAt || null,
        lastInboundAt: lastIn || null,
        unreadCount: unread,
        botStep: b.step,
        botData: b.data,
        botUpdatedAt: lastAt || null,
        updatedAt: lastAt || null,
      };
      c.lastInboundAt = lastIn || null;
      c.updatedAt = Math.max(c.updatedAt, lastAt);
    });

    /* ---- Registro de actividad ---- */
    logAudit(1, 'device.bootstrap_approved', at(128, 9, 43), 'device', 1, {}, 1);
    logAudit(1, 'user.created', at(41, 9, 30), 'user', 4, { fields: ['fullName', 'email', 'role'] }, 1);
    logAudit(4, 'auth.2fa_enabled', at(40, 8, 33), 'user', 4, {}, null, '181.49.214.37');
    logAudit(4, 'device.pending', at(40, 8, 35), 'device', 6, {}, 6);
    logAudit(1, 'device.approved', at(40, 8, 52), 'device', 6, { userId: 4 }, 1);
    logAudit(1, 'device.approved', lostPhone.approvedAt, 'device', lostPhone.id, { userId: 4 }, 1);
    logAudit(1, 'device.revoked', at(16, 18, 44), 'device', lostPhone.id, { userId: 4 }, 1);
    logAudit(1, 'template.sync', at(34, 11, 2), 'template', null, { mode: 'simulado', total: 2, created: 2, removed: 0 }, 1);
    logAudit(1, 'settings.updated', at(33, 16, 10), 'settings', null, { keys: ['bot_cities', 'bot_credit_types'] }, 1);
    logAudit(1, 'settings.updated', at(33, 16, 14), 'settings', null, { keys: ['bot_texts'], botTexts: ['saludo'] }, 1);
    logAudit(1, 'alert.resolved', at(27, 11, 0), 'alert', 1, {}, 1);
    logAudit(1, 'contact.export', at(legalDayBack(6, true), 15, 22), 'contact', null, { count: 162, filters: { stage: 'lead' } }, 1);
    for (var f = 0; f < 3; f++) logAudit(3, 'auth.login_failed', NOW - DAY - (40 - f * 6) * MIN, 'user', 3, { reason: 'clave' }, null, '191.95.77.214');
    logAudit(3, 'auth.login', NOW - DAY - 20 * MIN, 'user', 3, {}, 5, '181.49.214.37');
    logAudit(3, 'auth.2fa_failed', NOW - 31 * MIN, 'user', 3, {}, null, '191.95.77.214');
    logAudit(3, 'device.pending', carlosNew.createdAt, 'device', carlosNew.id, {}, carlosNew.id, '191.95.77.214');
    [[1, 1, GER.lastLoginAt], [2, 3, ANDREA.lastLoginAt], [4, 6, DIANA.lastLoginAt]].forEach(function (x) {
      logAudit(x[0], 'auth.login', x[2], 'user', x[0], {}, x[1]);
    });

    /* ---- Alertas ---- */
    var alerts = [
      {
        id: 1, level: 'aviso', code: 'importacion_fallida', title: 'Falló la importación de contactos #3',
        message: b3.error, fingerprint: 'importacion_fallida:3', count: 1, firstAt: b3.finishedAt, lastAt: b3.finishedAt,
        resolvedAt: at(27, 11, 0), resolvedBy: 1,
      },
      {
        id: 2, level: 'aviso', code: 'login_fallidos', title: 'Muchos intentos fallidos de inicio de sesión en una misma cuenta',
        message: 'Usuario #3', fingerprint: 'login_fallidos:3', count: 2, firstAt: NOW - DAY - 40 * MIN, lastAt: NOW - DAY - 28 * MIN,
        resolvedAt: null, resolvedBy: null,
      },
    ];

    /* ---- Salida: referencias → ids, fechas → ISO ---- */
    var refId = function (x) { return x && typeof x === 'object' ? x.id : x; };
    function clean(obj) {
      var out = {};
      Object.keys(obj).forEach(function (k) {
        if (k.charAt(0) === '_' || k === 'message' || k === 'reply' || k === 'replyAt') return;
        var v = obj[k];
        if (k === 'contactId' || k === 'campaignId') v = refId(v);
        if (k === 'entityId') v = v === null || v === undefined ? null : String(refId(v));
        if (/At$|_at$/.test(k) && typeof v === 'number') v = new Date(v).toISOString();
        out[k] = v;
      });
      return out;
    }
    var suppressed = anonymized ? [String(L.hash('cofinal:' + anonymized.suppressedPhone))] : [];
    var tidy = function (list) { return list.map(clean); };
    var outContacts = contacts.map(function (c) { var x = clean(c); delete x.suppressedPhone; return x; });
    audit.sort(function (a, b) { return a.createdAt - b.createdAt; });
    var outAudit = audit.map(function (a, k) { var x = clean(a); x.id = k + 1; return x; });
    var outSettings = JSON.parse(JSON.stringify(settings));
    outSettings.whatsapp_account.updated_at = new Date(settings.whatsapp_account.updated_at).toISOString();
    var conversationsOut = {};
    Object.keys(conversations).forEach(function (k) {
      var v = clean(conversations[k]);
      var bd = {};
      Object.keys(v.botData || {}).forEach(function (key) {
        var val = v.botData[key];
        bd[key] = typeof val === 'number' && /At$/.test(key) ? new Date(val).toISOString() : val;
      });
      v.botData = bd;
      conversationsOut[k] = v;
    });
    var withIds = function (list) { return list.map(function (x, k) { var y = clean(x); y.id = k + 1; return y; }); };

    var db = {
      version: 1,
      anchor: new Date(NOW).toISOString(),
      settings: outSettings,
      users: tidy(users),
      devices: tidy(devices),
      templates: tidy(templates),
      contacts: outContacts,
      consents: withIds(consents.slice().sort(function (a, b) { return a.createdAt - b.createdAt; })),
      stageEvents: withIds(stageEvents.slice().sort(function (a, b) { return a.createdAt - b.createdAt; })),
      assignmentEvents: withIds(assignEvents.slice().sort(function (a, b) { return a.createdAt - b.createdAt; })),
      conversations: conversationsOut,
      messages: tidy(messages),
      campaigns: tidy([camp1, camp2, camp3]),
      recipients: tidy(recipients),
      importBatches: tidy(batches),
      suppressed: suppressed,
      audit: outAudit,
      alerts: tidy(alerts),
      session: null,
      deviceKeys: {},
      throttle: { exports: {} },
      seq: {},
    };
    ['users', 'devices', 'templates', 'contacts', 'consents', 'stageEvents', 'assignmentEvents', 'messages', 'campaigns', 'recipients', 'importBatches', 'audit', 'alerts'].forEach(function (t) {
      db.seq[t] = db[t].reduce(function (m, x) { return Math.max(m, x.id); }, 0);
    });
    return db;
  }

  window.cofinalMockData = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    DEFAULT_BOT_TEXTS: DEFAULT_BOT_TEXTS,
    TEMPLATES: TEMPLATES,
    FLYER_NAVIDAD: FLYER_NAVIDAD,
    names: { FEMALE: FEMALE, MALE: MALE, SURN_NARINO: SURN_NARINO, SURN_PACIFIC: SURN_PACIFIC, SURN_CALI: SURN_CALI },
    build: build,
  };
})();
