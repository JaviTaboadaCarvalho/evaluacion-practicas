/* --------------------------- Acciones -------------------------- */

function backupPayload() {
  return {
    app: 'evaluacion-practicas',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    students: state.students,
    evaluations: state.evaluations,
    places: state.places,
    examiners: state.examiners,
    simulations: state.simulations,
    examinerRoutes: state.examinerRoutes
  };
}

async function onExport() {
  const payload = backupPayload();
  const filename = 'evaluacion-practicas-copia-' + todayISO() + '.json';
  const json = serializeData(payload);

  // En la app Android, el puente nativo abre el selector de archivos del sistema.
  if (window.AndroidBackup && typeof window.AndroidBackup.saveBackup === 'function') {
    try {
      window.AndroidBackup.saveBackup(filename, json);
      return;
    } catch (err) {
      console.warn('El guardado nativo no está disponible; se usa la descarga web.', err);
    }
  }

  downloadFile(filename, json, 'application/json');
  state.settings.lastBackupAt = new Date().toISOString();
  saveState();
  render();
  toast('Copia de seguridad descargada');
}

/* Contrato con el puente nativo Android: no cambiar este nombre. */
window.rumboBackupResult = function (status) {
  if (status === 'ok') {
    state.settings.lastBackupAt = new Date().toISOString();
    saveState();
    render();
    toast('Copia de seguridad guardada');
  } else {
    toast('No se guardó la copia', 'error');
  }
};

/* Contrato con el puente nativo Android: resultado de guardar GPX/PNG u otros archivos. */
window.rumboFileResult = function (status, filename) {
  if (status === 'ok') {
    toast(filename ? 'Archivo guardado: ' + filename : 'Archivo guardado');
  } else {
    toast('No se guardó el archivo', 'error');
  }
};

function parseBackupText(text) {
  let clean = String(text == null ? '' : text)
    .replace(/^\uFEFF/, '')
    .replace(/\u0000+$/g, '')
    .trim();
  if (!clean) throw new Error('el archivo está vacío');
  try {
    return JSON.parse(clean);
  } catch (parseError) {
    throw new Error('el archivo no es una copia válida (JSON dañado)');
  }
}

function toastBackupError(err) {
  const detail = err && err.message ? err.message : 'error desconocido';
  toast('No se pudo leer la copia: ' + detail, 'error');
}

async function restoreBackupText(text) {
  const data = parseBackupText(text);
  if (!data || !Array.isArray(data.students) || !Array.isArray(data.evaluations)) {
    throw new Error('el archivo no es una copia de Evaluación Prácticas');
  }
  const restored = normalizeState(data);
  const ok = await confirmDialog({
    title: 'Restaurar copia',
    message: 'Se sustituirán los datos actuales (' + plural(state.students.length, 'alumno', 'alumnos') + ' y ' + plural(state.evaluations.length, 'evaluación', 'evaluaciones') + ') por los de la copia (' + plural(restored.students.length, 'alumno', 'alumnos') + ' y ' + plural(restored.evaluations.length, 'evaluación', 'evaluaciones') + ').',
    confirmText: 'Restaurar',
    danger: true
  });
  if (!ok) return false;
  stopRouteTracking({ silent: true, refresh: false });
  routeLive = { state: 'idle', message: '' };
  cancelExaminerRouteSession({ refresh: false });
  examinerRouteLive = { state: 'idle', message: '' };
  const previous = state;
  state = restored;
  if (!commitState(() => { state = previous; })) return false;
  resetDrafts();
  closeModal(false);
  navigate('#/inicio');
  toast('Copia restaurada correctamente');
  return true;
}

async function onImportFile(file) {
  if (!file) return;
  try {
    let text;
    if (typeof file.arrayBuffer === 'function') {
      const buffer = await file.arrayBuffer();
      text = decodeBackupBytes(new Uint8Array(buffer));
    } else {
      text = await file.text();
    }
    await restoreBackupText(text);
  } catch (err) {
    toastBackupError(err);
  } finally {
    const input = $('#import-file');
    if (input) input.value = '';
  }
}

function onImportAction() {
  if (window.AndroidBackup && typeof window.AndroidBackup.pickBackup === 'function') {
    try {
      window.AndroidBackup.pickBackup();
      return;
    } catch (err) {
      console.warn('La lectura nativa no está disponible; se usa el selector web.', err);
    }
  }
  const input = $('#import-file');
  if (input) input.click();
}

/* Contrato con el puente nativo Android: bytes de la copia leídos vía SAF. */
window.rumboBackupRead = function (status, filename, base64, message) {
  if (status === 'cancel') return;
  if (status !== 'ok') {
    toast('No se pudo leer la copia: ' + (message || 'no se pudo abrir el archivo'), 'error');
    return;
  }
  let text;
  try {
    text = decodeBackupBytes(base64ToBytes(base64));
  } catch (err) {
    toastBackupError(new Error('no se pudo decodificar el archivo'));
    return;
  }
  restoreBackupText(text).catch(toastBackupError);
};

async function onDeleteStudent(id, fromEditor) {
  const student = studentById(id);
  if (!student) return;
  const count = evaluationsFor(id).length;
  closeModal(false);
  const ok = await confirmDialog({
    title: 'Eliminar alumno',
    message: 'Se eliminará la ficha de ' + student.name + (count ? ' y sus ' + plural(count, 'evaluación', 'evaluaciones') : '') + (simulationsFor(id).length ? ' y sus ' + plural(simulationsFor(id).length, 'simulación', 'simulaciones') : '') + '. Esta acción no se puede deshacer.',
    confirmText: 'Eliminar alumno',
    danger: true
  });
  if (!ok) {
    if (fromEditor) openStudentModal(id);
    return;
  }
  const previousStudents = state.students;
  const previousEvaluations = state.evaluations;
  const previousSimulations = state.simulations;
  stopRouteTracking({ silent: true, refresh: false });
  routeLive = { state: 'idle', message: '' };
  state.students = state.students.filter((s) => s.id !== id);
  state.evaluations = state.evaluations.filter((e) => e.studentId !== id);
  state.simulations = state.simulations.filter((e) => e.studentId !== id);
  if (!commitState(() => {
    state.students = previousStudents;
    state.evaluations = previousEvaluations;
    state.simulations = previousSimulations;
  })) return;
  resetDrafts();
  navigate('#/alumnos');
  toast('Alumno eliminado');
}

async function onDeleteEvaluation(id) {
  const evaluation = evaluationById(id);
  if (!evaluation) return;
  const student = studentById(evaluation.studentId);
  const ok = await confirmDialog({
    title: 'Eliminar evaluación',
    message: 'Se eliminará la clase del ' + fmtDate(evaluation.date, 'full') + (student ? ' de ' + student.name : '') + '. Esta acción no se puede deshacer.',
    confirmText: 'Eliminar',
    danger: true
  });
  if (!ok) return;
  stopRouteTracking({ silent: true, refresh: false });
  routeLive = { state: 'idle', message: '' };
  const previous = state.evaluations;
  state.evaluations = state.evaluations.filter((e) => e.id !== id);
  if (!commitState(() => { state.evaluations = previous; })) return;
  if (draft && draft.id === id) {
    draft = null;
    draftDirty = false;
  }
  render();
  toast('Evaluación eliminada');
}

async function onLoadDemo() {
  const hasData = state.students.length || state.evaluations.length;
  if (hasData) {
    const ok = await confirmDialog({
      title: 'Cargar datos de ejemplo',
      message: 'Se sustituirán todos los datos actuales por una autoescuela ficticia con 5 alumnos y evaluaciones. Descarga antes una copia si quieres conservarlos.',
      confirmText: 'Cargar ejemplo',
      danger: true
    });
    if (!ok) return;
  }
  const previous = state;
  stopRouteTracking({ silent: true, refresh: false });
  routeLive = { state: 'idle', message: '' };
  cancelExaminerRouteSession({ refresh: false });
  examinerRouteLive = { state: 'idle', message: '' };
  state = demoState();
  if (!commitState(() => { state = previous; })) return;
  resetDrafts();
  navigate('#/inicio');
  toast('Datos de ejemplo cargados');
}

async function onClearData() {
  const ok = await confirmDialog({
    title: 'Borrar todos los datos',
    message: 'Se eliminarán todos los alumnos, evaluaciones y ajustes de este dispositivo. Si no tienes una copia, no podrás recuperarlos.',
    confirmText: 'Borrar todo',
    danger: true
  });
  if (!ok) return;
  const sure = await confirmDialog({
    title: 'Confirma otra vez',
    message: '¿Seguro que quieres borrar todos los datos de la app? Las copias de seguridad que hayas guardado no se borran.',
    confirmText: 'Sí, borrar definitivamente',
    danger: true
  });
  if (!sure) return;
  const previous = state;
  stopRouteTracking({ silent: true, refresh: false });
  routeLive = { state: 'idle', message: '' };
  cancelExaminerRouteSession({ refresh: false });
  examinerRouteLive = { state: 'idle', message: '' };
  state = freshState();
  if (!commitState(() => { state = previous; })) return;
  resetDrafts();
  navigate('#/inicio');
  toast('Todos los datos han sido borrados');
}

function onStartSimulation(form) {
  const fd = new FormData(form);
  const studentId = String(fd.get('studentId') || '');
  const student = studentById(studentId);
  if (!student || student.archived) {
    toast('Elige un alumno activo para empezar', 'error');
    return;
  }
  const date = String(fd.get('date') || '').slice(0, 10);
  if (!parseDate(date)) {
    toast('Indica una fecha válida', 'error');
    return;
  }
  if (relDays(date) < 0) {
    toast('La fecha no puede ser futura', 'error');
    return;
  }
  const isRealExam = Boolean(fd.get('isRealExam'));
  let examinerId = '';
  if (isRealExam) {
    examinerId = String(fd.get('examinerId') || '');
    if (!examinerById(examinerId)) {
      toast('Elige un examinador para el examen real', 'error');
      return;
    }
  }
  examDraft = { studentId, date, notes: '', faults: {}, isRealExam, examinerId };
  examDirty = false;
  navigate('#/simulacion/nueva/' + studentId);
}

function onSaveSimulation() {
  if (!examDraft) return;
  const student = studentById(examDraft.studentId);
  if (!student) {
    toast('El alumno ya no existe', 'error');
    navigate('#/simulacion');
    return;
  }
  if (student.archived) {
    toast('El alumno está archivado. Restáuralo para registrar simulaciones.', 'error');
    return;
  }
  const date = String(examDraft.date || '').slice(0, 10);
  if (!parseDate(date)) {
    toast('Indica una fecha válida', 'error');
    return;
  }
  if (relDays(date) < 0) {
    toast('La fecha no puede ser futura', 'error');
    return;
  }
  const faults = sanitizeExamFaults(examDraft.faults);
  const isRealExam = Boolean(examDraft.isRealExam);
  const examinerId = isRealExam ? String(examDraft.examinerId || '') : '';
  if (isRealExam && !examinerById(examinerId)) {
    toast('Elige un examinador para el examen real', 'error');
    return;
  }
  const simulation = {
    id: uid('sim'),
    studentId: student.id,
    date,
    notes: String(examDraft.notes || '').trim().slice(0, 4000),
    faults,
    isRealExam,
    examinerId: isRealExam ? examinerId : null,
    result: examResultFromTotals(examTotals(faults)),
    createdAt: new Date().toISOString()
  };
  state.simulations.push(simulation);
  if (!commitState(() => { state.simulations = state.simulations.filter((e) => e !== simulation); })) return;
  clearExamDraft();
  persistDrafts();
  navigate('#/simulacion/resultado/' + simulation.id);
  toast('Simulación guardada: ' + examResultLabel(simulation.result));
}

async function onDeleteSimulation(id) {
  const simulation = simulationById(id);
  if (!simulation) return;
  const student = studentById(simulation.studentId);
  const ok = await confirmDialog({
    title: 'Eliminar simulación',
    message: 'Se eliminará la simulación del ' + fmtDate(simulation.date, 'full') + (student ? ' de ' + student.name : '') + '. Esta acción no se puede deshacer.',
    confirmText: 'Eliminar',
    danger: true
  });
  if (!ok) return;
  const previous = state.simulations;
  state.simulations = state.simulations.filter((e) => e.id !== id);
  if (!commitState(() => { state.simulations = previous; })) return;
  navigate('#/simulacion');
  toast('Simulación eliminada');
}

function onSaveEvaluation() {
  if (!draft) return;
  const student = studentById(draft.studentId);
  if (!student) {
    toast('El alumno ya no existe', 'error');
    navigate('#/alumnos');
    return;
  }
  if (student.archived && !draft.id) {
    toast('El alumno está archivado. Restáuralo para registrar clases.', 'error');
    return;
  }
  const scores = sanitizeScores(draft.scores);
  if (!Object.keys(scores).length) {
    toast('Marca al menos una habilidad antes de guardar', 'error');
    const first = $('.skill-group');
    if (first) first.open = true;
    return;
  }
  const date = String(draft.date || '').slice(0, 10);
  if (!parseDate(date)) {
    toast('Indica una fecha válida', 'error');
    return;
  }
  if (relDays(date) < 0) {
    toast('La fecha no puede ser futura', 'error');
    return;
  }
  const duration = clamp(Number(draft.duration) || 45, 5, 300);
  const kmInicio = sanitizeKmValue(draft.kmInicio);
  const kmFin = sanitizeKmValue(draft.kmFin);
  if (kmInicio !== '' && kmFin !== '' && kmFin < kmInicio) {
    toast('El km final no puede ser menor que el inicial', 'error');
    return;
  }
  const notes = String(draft.notes || '').trim().slice(0, 4000);
  const type = TYPES[draft.type] ? draft.type : 'circulacion';
  const validPlaceIds = new Set(state.places.map((p) => p.id));
  const placeIds = [];
  (Array.isArray(draft.placeIds) ? draft.placeIds : []).forEach((id) => {
    if (validPlaceIds.has(id) && placeIds.indexOf(id) === -1) placeIds.push(id);
  });
  const route = sanitizeRoute(draft.route);

  let previous = null;
  let created = null;
  if (draft.id) {
    const evaluation = evaluationById(draft.id);
    if (!evaluation) {
      toast('La evaluación ya no existe', 'error');
      return;
    }
    previous = Object.assign({}, evaluation);
    Object.assign(evaluation, { date, type, duration, notes, scores, placeIds, route, kmInicio, kmFin });
  } else {
    created = {
      id: uid('ev'),
      studentId: student.id,
      date,
      type,
      duration,
      kmInicio,
      kmFin,
      notes,
      scores,
      placeIds,
      route,
      createdAt: new Date().toISOString()
    };
    state.evaluations.push(created);
  }
  if (!commitState(() => {
    if (previous) {
      const evaluation = evaluationById(previous.id);
      if (evaluation) Object.assign(evaluation, previous);
    } else if (created) {
      state.evaluations = state.evaluations.filter((e) => e !== created);
    }
  })) return;
  const wasEdit = Boolean(draft.id);
  stopRouteTracking({ silent: true, refresh: false });
  resetDrafts();
  routeLive = { state: 'idle', message: '' };
  navigate('#/alumno/' + student.id);
  toast(wasEdit ? 'Evaluación actualizada' : 'Evaluación guardada');
}

function onSaveStudent(form) {
  const id = form.dataset.id || '';
  const fd = new FormData(form);
  const name = String(fd.get('name') || '').trim();
  if (!name) {
    toast('El nombre es obligatorio', 'error');
    const input = $('#student-name');
    if (input) input.focus();
    return;
  }
  const startDate = String(fd.get('startDate') || '').slice(0, 10);
  if (startDate && (!parseDate(startDate) || relDays(startDate) < 0)) {
    toast('La fecha de inicio no puede ser futura', 'error');
    return;
  }
  const birthDate = String(fd.get('birthDate') || '').slice(0, 10);
  if (birthDate && (!parseDate(birthDate) || relDays(birthDate) < 0)) {
    toast('La fecha de nacimiento no puede ser futura', 'error');
    return;
  }
  const dni = normalizeDni(fd.get('dni'));
  if (String(fd.get('dni') || '').trim() && !isValidDni(dni)) {
    toast('Revisa el DNI / NIE: 8 números y una letra, o X/Y/Z, 7 números y una letra.', 'error');
    return;
  }
  const examDate = String(fd.get('examDate') || '').slice(0, 10);
  const payload = {
    birthDate,
    dni,
    examDate: parseDate(examDate) ? examDate : '',
    name: name.slice(0, 120),
    phone: String(fd.get('phone') || '').trim().slice(0, 40),
    email: String(fd.get('email') || '').trim().slice(0, 120),
    permit: String(fd.get('permit') || 'B').slice(0, 12),
    startDate,
    notes: String(fd.get('notes') || '').trim().slice(0, 2000)
  };
  let student;
  let previous = null;
  if (id) {
    student = studentById(id);
    if (!student) {
      toast('El alumno ya no existe', 'error');
      closeModal(false);
      render();
      return;
    }
    previous = Object.assign({}, student);
    Object.assign(student, payload);
  } else {
    student = Object.assign({ id: 'st_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), archived: false, createdAt: new Date().toISOString() }, payload);
    state.students.push(student);
  }
  if (!commitState(() => {
    if (previous) Object.assign(student, previous);
    else state.students = state.students.filter((s) => s !== student);
  })) return;
  closeModal(false);
  if (id) {
    render();
  } else {
    navigate('#/alumno/' + student.id);
  }
  toast(id ? 'Alumno actualizado' : 'Alumno creado');
}

function onSaveSettings(form) {
  const fd = new FormData(form);
  const previous = Object.assign({}, state.settings);
  state.settings.schoolName = String(fd.get('schoolName') || '').trim().slice(0, 80);
  state.settings.instructorName = String(fd.get('instructorName') || '').trim().slice(0, 60);
  state.settings.theme = ['auto', 'light', 'dark'].indexOf(fd.get('theme')) !== -1 ? fd.get('theme') : 'auto';
  if (!commitState(() => { state.settings = previous; })) return;
  applyTheme();
  render();
  toast('Ajustes guardados');
}

