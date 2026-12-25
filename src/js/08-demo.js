/* --------------------------- Demo ---------------------------- */

function demoRouteFor(seedKey, startMs) {
  const key = String(seedKey || 'demo');
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const h = hash >>> 0;
  const startLat = 28.118 + (h % 1500) / 100000;
  const startLng = -15.446 + ((h >>> 11) % 1500) / 100000;
  const numericStart = Number(startMs);
  const baseTime = Number.isFinite(numericStart) && numericStart > 0 ? numericStart : Date.now() - 1800000;
  /* Recorrido urbano ficticio: tramos rectos, giros a ambos lados y una rotonda. */
  const points = [];
  let north = 0;
  let east = 0;
  let heading = (h % 8) * Math.PI / 4;
  const drive = (steps, turn) => {
    for (let i = 0; i < steps; i += 1) {
      heading += turn;
      north += Math.cos(heading) * 22;
      east += Math.sin(heading) * 22;
      points.push({
        lat: roundTo(startLat + north / 111320, 6),
        lng: roundTo(startLng + east / (111320 * Math.cos(startLat * Math.PI / 180)), 6),
        acc: roundTo(6 + (points.length % 4) * 1.3, 1),
        t: baseTime + points.length * 4000
      });
    }
  };
  const side = h % 2 ? 1 : -1;
  for (let block = 0; block < 8; block += 1) {
    drive(10 + ((h >>> block) % 6), (block % 3 - 1) * 0.02);
    if (block === 4) drive(9, side * Math.PI / 5);
    else drive(3, (block % 4 < 2 ? side : -side) * Math.PI / 6);
  }
  return { points, startedAt: baseTime, endedAt: baseTime + (points.length - 1) * 4000 };
}

function demoState() {
  const demo = freshState();
  demo.settings.schoolName = 'Autoescuela El Volante';
  demo.settings.instructorName = 'Carlos';
  const demoPlaces = [
    { id: 'demo-place-glorieta', name: 'Glorieta de Colón' },
    { id: 'demo-place-parking', name: 'Parking en batería' },
    { id: 'demo-place-obras', name: 'Calle con obras' },
    { id: 'demo-place-incorp', name: 'Incorporación a autovía' },
    { id: 'demo-place-colegio', name: 'Zona escolar' },
    { id: 'demo-place-puente', name: 'Rotonda del puente' }
  ];
  demo.places = demoPlaces.map((p) => ({ id: p.id, name: p.name, createdAt: new Date().toISOString() }));

  const demoExaminers = [
    { id: 'demo-examiner-ana', name: 'Ana Torres' },
    { id: 'demo-examiner-luis', name: 'Luis Prado' },
    { id: 'demo-examiner-marta', name: 'Marta Ibáñez' }
  ];
  demo.examiners = demoExaminers.map((x) => ({ id: x.id, name: x.name, createdAt: new Date().toISOString() }));

  const profiles = [
    {
      id: 'demo-lucia',
      name: 'Lucía Fernández',
      phone: '612 345 678',
      email: 'lucia.fernandez@example.com',
      permit: 'B',
      startDate: isoDaysAgo(64),
      notes: 'Muy constante. Le cuesta decidir en glorietas y revisar espejos antes de maniobrar.',
      weak: ['glo_observacion', 'glo_anticipacion', 'car_observacion'],
      strong: ['doc', 'seguridad', 'cambios'],
      days: [38, 31, 24, 17, 9, 3],
      typeCycle: ['circulacion', 'maniobras', 'circulacion', 'maniobras', 'circulacion', 'maniobras']
    },
    {
      id: 'demo-marcos',
      name: 'Marcos Gil',
      phone: '699 112 233',
      email: 'marcos.gil@example.com',
      permit: 'B',
      startDate: isoDaysAgo(48),
      notes: 'Va bien en carretera, pero se bloquea en maniobras. Trabajar referencias y calma.',
      weak: ['eli_ejecucion', 'eba_ejecucion', 'marchaatras'],
      strong: ['doc', 'seguridad', 'pro_vel_adaptada'],
      days: [35, 27, 20, 13, 6, 1],
      typeCycle: ['maniobras', 'maniobras', 'circulacion', 'maniobras', 'maniobras', 'circulacion']
    },
    {
      id: 'demo-ainhoa',
      name: 'Ainhoa Ruiz',
      phone: '677 889 900',
      email: 'ainhoa.ruiz@example.com',
      permit: 'B',
      startDate: isoDaysAgo(85),
      notes: 'Alumna madura y segura. Perfilar velocidad y distancia de seguridad.',
      weak: ['pro_vel_adaptada', 'pro_sep_frontal', 'pro_observacion'],
      strong: ['cambios', 'car_observacion', 'glo_posicion'],
      days: [40, 33, 25, 18, 11, 4],
      typeCycle: ['circulacion', 'circulacion', 'maniobras', 'circulacion', 'maniobras', 'circulacion']
    },
    {
      id: 'demo-javier',
      name: 'Javier Soto',
      phone: '655 443 322',
      email: 'javier.soto@example.com',
      permit: 'A2',
      startDate: isoDaysAgo(30),
      notes: 'Motero. Buena lectura, pero frenada brusca y trazadas irregulares.',
      weak: ['direccion', 'frenos', 'cs_ejecucion'],
      strong: ['doc', 'arranque', 'obs_stops'],
      days: [22, 16, 10, 5, 2],
      typeCycle: ['circulacion', 'maniobras', 'circulacion', 'maniobras', 'circulacion']
    },
    {
      id: 'demo-sofia',
      name: 'Sofía Navarro',
      phone: '688 101 202',
      email: 'sofia.navarro@example.com',
      permit: 'B',
      startDate: isoDaysAgo(2),
      notes: 'Primera clase el jueves. Sin evaluaciones todavía.',
      weak: [],
      strong: [],
      days: [],
      typeCycle: []
    }
  ];

  let seed = 20240517;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  profiles.forEach((profile) => {
    demo.students.push({
      id: profile.id,
      name: profile.name,
      phone: profile.phone,
      email: profile.email,
      permit: profile.permit,
      startDate: profile.startDate,
      notes: profile.notes,
      archived: false,
      createdAt: new Date(profile.startDate + 'T09:00:00').toISOString()
    });

    profile.days.forEach((daysAgo, index) => {
      const scores = {};
      const neutral = SKILLS.map((s) => s.id).filter((id) => !profile.weak.includes(id) && !profile.strong.includes(id));
      const chosenNeutral = neutral.sort(() => rnd() - 0.5).slice(0, 11);
      const chosen = profile.weak.concat(profile.strong, chosenNeutral);
      chosen.forEach((id) => {
        let val;
        if (profile.weak.includes(id)) {
          const improve = index * 0.035;
          const r = rnd() - improve;
          val = r < 0.42 ? 0 : r < 0.78 ? 1 : 2;
        } else if (profile.strong.includes(id)) {
          const r = rnd();
          val = r < 0.05 ? 0 : r < 0.2 ? 1 : 2;
        } else {
          const r = rnd();
          val = r < 0.12 ? 0 : r < 0.36 ? 1 : 2;
        }
        scores[id] = clamp(val, 0, 2);
      });

      const notesPool = {
        circulacion: [
          'Buena clase en general. Hay que insistir en mirar antes de decidir.',
          'Más suelta que la última vez. En glorietas sigue dudando al entrar.',
          'Mejor anticipación. Repetir cruces con poca visibilidad.',
          'Clase exigente en ciudad. Ha aguantado bien la presión.'
        ],
        maniobras: [
          'Le cuesta la referencia de giro. Repetir despacio al principio.',
          'Mejor en batería que en paralelo. Trabajar espejos y puntos de referencia.',
          'Ha salido bien a la tercera. Necesita repetirlo sin ayuda.',
          'Se pone nerviosa al corregir. Practicar correcciones pequeñas.'
        ]
      };
      const pool = notesPool[profile.typeCycle[index]] || notesPool.circulacion;
      const demoEvalId = 'demo-eval-' + profile.id + '-' + index;
      const hasDemoRoute = (profile.id === 'demo-lucia' && index === 5) ||
        (profile.id === 'demo-marcos' && index === 5) ||
        (profile.id === 'demo-ainhoa' && index === 3);
      const demoRoute = hasDemoRoute
        ? demoRouteFor(demoEvalId, new Date(isoDaysAgo(daysAgo) + 'T10:00:00').getTime())
        : null;

      demo.evaluations.push({
        id: demoEvalId,
        studentId: profile.id,
        date: isoDaysAgo(daysAgo),
        type: profile.typeCycle[index],
        duration: index === 3 ? 90 : 45,
        notes: pool[index % pool.length],
        scores,
        placeIds: demoPlaces.slice(index % 3, (index % 3) + 2).map((p) => p.id),
        route: demoRoute,
        createdAt: new Date(isoDaysAgo(daysAgo) + 'T10:00:00').toISOString()
      });
    });
  });

  const demoSimulations = [
    { id: 'demo-sim-ana-lucia', studentId: 'demo-lucia', examinerId: 'demo-examiner-ana', daysAgo: 22, isRealExam: true, notes: 'Examen real en ciudad. Insistió en la observación en glorietas.', faults: { '3.1': { leve: 2 }, '4.6': { deficiente: 1 }, '11.3': { leve: 1 } } },
    { id: 'demo-sim-ana-ainhoa', studentId: 'demo-ainhoa', examinerId: 'demo-examiner-ana', daysAgo: 15, isRealExam: true, notes: 'Examen real. Señalización bien, velocidad mejorable.', faults: { '11.4': { deficiente: 1 }, '4.5': { leve: 2 } } },
    { id: 'demo-sim-ana-marcos', studentId: 'demo-marcos', examinerId: 'demo-examiner-ana', daysAgo: 9, isRealExam: true, notes: 'Examen real. Maniobra insegura en el estacionamiento.', faults: { '8.4': { eliminatoria: 1 }, '3.3': { deficiente: 1 } } },
    { id: 'demo-sim-luis-lucia', studentId: 'demo-lucia', examinerId: 'demo-examiner-luis', daysAgo: 18, isRealExam: true, notes: 'Examen real. Muy buen control general.', faults: { '1.2': { leve: 1 }, '2.2': { leve: 1 } } },
    { id: 'demo-sim-luis-javier', studentId: 'demo-javier', examinerId: 'demo-examiner-luis', daysAgo: 12, isRealExam: true, notes: 'Examen real. Frenada algo brusca.', faults: { '13.1.3': { leve: 1 } } },
    { id: 'demo-sim-luis-ainhoa', studentId: 'demo-ainhoa', examinerId: 'demo-examiner-luis', daysAgo: 6, isRealExam: true, notes: 'Examen real. Aprobada con margen.', faults: { '4.4': { deficiente: 1 }, '4.2': { leve: 2 } } },
    { id: 'demo-sim-marta-marcos', studentId: 'demo-marcos', examinerId: 'demo-examiner-marta', daysAgo: 20, isRealExam: true, notes: 'Examen real. No respetó la prioridad en una incorporación.', faults: { '9.4': { eliminatoria: 1 }, '9.2': { leve: 2 } } },
    { id: 'demo-sim-marta-javier', studentId: 'demo-javier', examinerId: 'demo-examiner-marta', daysAgo: 4, isRealExam: true, notes: 'Examen real. Velocidad y señalización mejorables.', faults: { '7.4': { deficiente: 2 }, '7.2': { leve: 3 } } },
    { id: 'demo-sim-practice-lucia', studentId: 'demo-lucia', examinerId: null, daysAgo: 2, isRealExam: false, notes: 'Simulacro de clase, no cuenta para examinadores.', faults: { '3.2': { leve: 1 } } }
  ];
  demoSimulations.forEach((row) => {
    const faults = {};
    Object.keys(row.faults).forEach((fid) => {
      faults[fid] = Object.assign({}, row.faults[fid]);
    });
    demo.simulations.push({
      id: row.id,
      studentId: row.studentId,
      date: isoDaysAgo(row.daysAgo),
      notes: row.notes || '',
      faults,
      isRealExam: Boolean(row.isRealExam),
      examinerId: row.examinerId || null,
      result: examResultFromTotals(examTotals(faults)),
      createdAt: new Date(isoDaysAgo(row.daysAgo) + 'T11:00:00').toISOString()
    });
  });

  demo.examinerRoutes = [
    {
      id: 'demo-examiner-route-ana',
      examinerId: 'demo-examiner-ana',
      date: isoDaysAgo(1),
      route: demoRouteFor('demo-examiner-route-ana', new Date(isoDaysAgo(1) + 'T10:00:00').getTime()),
      createdAt: new Date(isoDaysAgo(1) + 'T10:05:00').toISOString()
    },
    {
      id: 'demo-examiner-route-luis',
      examinerId: 'demo-examiner-luis',
      date: isoDaysAgo(3),
      route: demoRouteFor('demo-examiner-route-luis', new Date(isoDaysAgo(3) + 'T11:00:00').getTime()),
      createdAt: new Date(isoDaysAgo(3) + 'T11:05:00').toISOString()
    }
  ];

  return normalizeState(demo);
}


/* ============================================================
   EVALUACIÓN PRÁCTICAS — Iconos y componentes de interfaz
   ============================================================ */

const ICONS = {
  home: '<path d="M3 10.7 12 3l9 7.7"/><path d="M5.5 9.5V21h13V9.5"/><path d="M9.5 21v-6h5v6"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.14.61.68 1.05 1.31 1.05H21a2 2 0 1 1 0 4h-.09A1.65 1.65 0 0 0 19.4 15Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8 10a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2Z"/>',
  whatsapp: '<path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.5L3 21l2-5.2A8.5 8.5 0 1 1 21 11.5Z"/><path d="M8.7 8.8c.2-.5.5-.5.8-.5h.6c.2 0 .5 0 .7.5l.8 1.7c.1.2.1.4 0 .6l-.6.8c-.1.2-.2.3 0 .6.6 1 1.4 1.8 2.5 2.3.3.1.4.1.6-.1l.8-.9c.2-.2.4-.2.6-.1l1.7.8c.3.1.4.3.4.5 0 .5-.1 1.4-.7 1.9-.5.5-1.3.8-2.2.6-1.1-.2-2.6-.8-4.3-2.3-1.4-1.2-2.3-2.7-2.6-3.7-.3-1-.1-1.9.3-2.4Z"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  car: '<path d="m5 17-1.5-6L6 6h12l2.5 5L19 17"/><path d="M4 17h16v3H4z"/><circle cx="7.5" cy="17" r="1.5"/><circle cx="16.5" cy="17" r="1.5"/>',
  mapPin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9"/><path d="M10 13h4"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  sparkles: '<path d="m12 3 1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8Z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z"/>',
  road: '<path d="M9 21 5 3M15 21l4-18"/><path d="M12 5v3M12 11v3M12 17v3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6Z"/><path d="m9 12 2 2 4-4"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
  message: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z"/>',
  route: '<circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="6" r="2.5"/><path d="M7.5 18h6a3 3 0 0 0 3-3v-2a3 3 0 0 0-3-3h-3a3 3 0 0 1-3-3V6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'
};

function icon(name, cls) {
  const body = ICONS[name] || '';
  return '<svg class="icon ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
}

function logoMark(cls) {
  return (
    '<span class="logo-mark ' + (cls || '') + '" aria-hidden="true">' +
    '<svg viewBox="0 0 44 44" fill="none">' +
    '<rect x="1.5" y="1.5" width="41" height="41" rx="10" fill="#ffffff" stroke="#d7e2ec"/>' +
    '<rect x="13" y="9.5" width="7.2" height="25" fill="#0f3f66"/>' +
    '<rect x="13" y="29.3" width="17.4" height="5.2" fill="#1d6a96"/>' +
    '</svg></span>'
  );
}

function ring(value, size, stroke) {
  const s = size || 64;
  const sw = stroke || 7;
  const v = value == null ? 0 : clamp(value, 0, 100);
  const tone = value == null ? 'empty' : v >= 75 ? 'good' : v >= 50 ? 'ok' : 'low';
  const r = (s - sw) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - v / 100);
  return (
    '<div class="ring ' + tone + '" style="--ring-size:' + s + 'px">' +
    '<svg viewBox="0 0 ' + s + ' ' + s + '" aria-hidden="true">' +
    '<circle class="ring-track" cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + r + '" stroke-width="' + sw + '" fill="none"/>' +
    '<circle class="ring-value" cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + r + '" stroke-width="' + sw + '" fill="none" ' +
    'stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '" ' +
    'transform="rotate(-90 ' + s / 2 + ' ' + s / 2 + ')" stroke-linecap="round"/>' +
    '</svg>' +
    '<span class="ring-text">' + (value == null ? '—' : Math.round(v) + '%') + '</span>' +
    '</div>'
  );
}

function scoreBar(falla, mejorable, bien, slim) {
  const total = falla + mejorable + bien || 1;
  return (
    '<div class="segbar' + (slim ? ' slim' : '') + '" aria-hidden="true">' +
    '<span class="s-falla" style="width:' + (falla / total) * 100 + '%"></span>' +
    '<span class="s-mejorable" style="width:' + (mejorable / total) * 100 + '%"></span>' +
    '<span class="s-bien" style="width:' + (bien / total) * 100 + '%"></span>' +
    '</div>'
  );
}

function avatar(name, size) {
  return '<span class="avatar ' + avatarClass(name) + (size ? ' ' + size : '') + '" aria-hidden="true">' + esc(initials(name)) + '</span>';
}

function typeBadge(type) {
  const t = TYPES[type] || TYPES.circulacion;
  return '<span class="badge ' + t.color + '">' + icon(t.icon) + esc(t.label) + '</span>';
}

function scorePill(value) {
  if (value == null) return '<span class="score-pill empty">—</span>';
  const tone = value >= 75 ? 'good' : value >= 50 ? 'ok' : 'low';
  return '<span class="score-pill ' + tone + '">' + fmtPct(value) + '</span>';
}

function backupBanner() {
  if (!state.students.length && !state.evaluations.length) return '';
  const last = state.settings.lastBackupAt;
  const days = last ? relDays(last) : null;
  if (last && days !== null && days <= 7) return '';
  let text;
  if (!last) text = 'Todavía no has descargado ninguna copia de seguridad.';
  else if (days === null) text = 'No se pudo leer la fecha de tu última copia de seguridad.';
  else text = 'Tu última copia de seguridad tiene ' + days + ' días.';
  return (
    '<div class="banner">' +
    icon('shield') +
    '<div class="banner-text"><strong>Protege tus datos</strong><span>' + esc(text) + ' Se guardan solo en este dispositivo.</span></div>' +
    '<button type="button" class="btn sm soft" data-action="export">' + icon('download') + 'Descargar copia</button>' +
    '</div>'
  );
}

function emptyState(iconName, title, text, action) {
  return (
    '<div class="empty">' +
    '<div class="empty-icon">' + icon(iconName) + '</div>' +
    '<h3>' + esc(title) + '</h3>' +
    '<p>' + esc(text) + '</p>' +
    (action || '') +
    '</div>'
  );
}

function sectionHead(title, linkLabel, linkHref, subtitle) {
  return (
    '<div class="section-head">' +
    '<div><h2>' + esc(title) + '</h2>' + (subtitle ? '<p class="muted">' + esc(subtitle) + '</p>' : '') + '</div>' +
    (linkLabel && linkHref ? '<a class="text-link" href="' + linkHref + '">' + esc(linkLabel) + icon('chevron') + '</a>' : '') +
    '</div>'
  );
}

function sparkline(points) {
  if (!points || points.length < 2) {
    return '<div class="spark-empty">' + icon('chart') + '<span>Con dos clases ya podrás ver la evolución.</span></div>';
  }
  const w = 320;
  const h = 96;
  const pad = 8;
  const values = points.map((p) => p.value);
  const min = Math.max(0, Math.min.apply(null, values) - 12);
  const max = Math.min(100, Math.max.apply(null, values) + 12);
  const x = (i) => pad + (i * (w - pad * 2)) / (points.length - 1);
  const y = (v) => h - pad - ((v - min) / (max - min || 1)) * (h - pad * 2);
  const line = points.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.value).toFixed(1)).join(' ');
  const area = line + ' L' + x(points.length - 1).toFixed(1) + ',' + h + ' L' + x(0).toFixed(1) + ',' + h + ' Z';
  const dots = points
    .map((p, i) => '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(p.value).toFixed(1) + '" r="' + (i === points.length - 1 ? 4 : 2.4) + '"/>')
    .join('');
  return (
    '<div class="spark">' +
    '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Evolución del progreso">' +
    '<path class="spark-area" d="' + area + '"/>' +
    '<path class="spark-line" d="' + line + '"/>' +
    dots +
    '</svg>' +
    '<div class="spark-labels"><span>' + esc(fmtDate(points[0].date)) + '</span><span>' + esc(fmtDate(points[points.length - 1].date)) + '</span></div>' +
    '</div>'
  );
}

function resolvedTheme() {
  const t = state.settings.theme || 'auto';
  if (t === 'auto') {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return t === 'dark' ? 'dark' : 'light';
}

function applyTheme() {
  const theme = resolvedTheme();
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b1220' : '#0f2a43');
}

