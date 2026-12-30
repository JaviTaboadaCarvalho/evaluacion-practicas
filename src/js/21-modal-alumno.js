/* ------------------------ Modal alumno ------------------------- */

function openStudentModal(id) {
  const s = id ? studentById(id) : null;
  if (id && !s) return;
  const title = s ? 'Editar alumno' : 'Nuevo alumno';
  openModal(
    '<div class="modal-head"><h2>' + title + '</h2>' +
    '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x') + '</button></div>' +
    '<form id="student-form" data-id="' + (s ? esc(s.id) : '') + '">' +
    '<label class="field"><span>Nombre completo *</span><input type="text" id="student-name" name="name" required maxlength="120" placeholder="Ej. Lucía Fernández" value="' + esc(s ? s.name : '') + '" autocomplete="off"></label>' +
    '<div class="form-grid">' +
    '<label class="field"><span>Teléfono</span><input type="tel" name="phone" maxlength="40" placeholder="612 345 678" value="' + esc(s ? s.phone : '') + '"></label>' +
    '<label class="field"><span>Permiso</span><select name="permit">' +
    permitOptions(s ? s.permit : 'B').map((p) => '<option value="' + esc(p) + '"' + (s && s.permit === p ? ' selected' : '') + '>' + esc(p) + '</option>').join('') +
    '</select></label>' +
    '</div>' +
    '<label class="field"><span>DNI / NIE <em>(opcional)</em></span><input type="text" name="dni" maxlength="12" placeholder="12345678Z" value="' + esc(s ? s.dni || '' : '') + '" autocomplete="off" autocapitalize="characters"></label>' +
    '<label class="field"><span>Email <em>(opcional)</em></span><input type="email" name="email" maxlength="120" placeholder="alumno@ejemplo.com" value="' + esc(s ? s.email : '') + '" autocomplete="off"></label>' +
    '<label class="field"><span>Fecha de nacimiento <em>(opcional)</em></span><input type="date" name="birthDate" min="1900-01-01" max="' + todayISO() + '" value="' + esc(s ? s.birthDate || '' : '') + '"></label>' +
    '<label class="field"><span>Fecha de inicio</span><input type="date" name="startDate" max="' + todayISO() + '" value="' + esc(s ? s.startDate : todayISO()) + '"></label>' +
    '<label class="field"><span>Fecha de examen <em>(opcional)</em></span><input type="date" name="examDate" value="' + esc(s ? s.examDate || '' : '') + '"></label>' +
    '<label class="field"><span>Notas <em>(opcional)</em></span><textarea name="notes" rows="3" maxlength="2000" placeholder="Observaciones generales del alumno…">' + esc(s ? s.notes : '') + '</textarea></label>' +
    '<div class="modal-actions">' +
    (s ? '<button type="button" class="btn ghost danger-text" data-action="delete-student" data-id="' + esc(s.id) + '">' + icon('trash') + 'Eliminar</button>' : '') +
    '<span class="spacer"></span>' +
    '<button type="button" class="btn ghost" data-action="close-modal">Cancelar</button>' +
    '<button type="submit" class="btn primary">' + (s ? 'Guardar cambios' : 'Crear alumno') + '</button>' +
    '</div>' +
    (s ? '<div class="modal-foot"><button type="button" class="link-btn" data-action="toggle-archive" data-id="' + esc(s.id) + '">' + icon('archive') + (s.archived ? 'Restaurar alumno' : 'Archivar alumno') + '</button></div>' : '') +
    '</form>'
  );
}


/* ============================================================
   EVALUACIÓN PRÁCTICAS — Router, eventos e inicio
   ============================================================ */

function parseRoute() {
  const raw = String(location.hash || '').replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean);
  const path = parts[0] || 'inicio';
  const route = { path, id: parts[1] || '', action: parts[2] || '', valid: true };
  if (path === 'inicio' || path === 'alumnos' || path === 'ajustes' || path === 'lugares' || path === 'examinadores') {
    route.valid = parts.length === 1;
  } else if (path === 'alumno') {
    route.valid = parts.length === 2;
  } else if (path === 'evaluar') {
    route.valid = parts.length <= 2;
  } else if (path === 'evaluacion') {
    route.valid = parts.length === 3 && parts[2] === 'editar';
  } else if (path === 'simulacion') {
    if (parts.length === 1) {
      route.valid = true;
    } else if (parts.length === 3 && (parts[1] === 'nueva' || parts[1] === 'resultado')) {
      route.valid = true;
      route.action = parts[1];
      route.id = parts[2];
    } else {
      route.valid = false;
    }
  } else {
    route.valid = false;
  }
  return route;
}

function navigate(hash) {
  // Si un modal está cerrando su entrada del historial, espera al popstate
  // para que el history.back() pendiente no deshaga la navegación.
  if (pendingModalPops > 0) {
    queuedNavigation = hash;
    if (!queuedNavTimer) {
      queuedNavTimer = setTimeout(() => {
        queuedNavTimer = null;
        if (!queuedNavigation) return;
        const target = queuedNavigation;
        queuedNavigation = null;
        pendingModalPops = 0;
        navigate(target);
      }, 800);
    }
    return;
  }
  if (location.hash === hash) render();
  else location.hash = hash;
}

function render() {
  applyTheme();
  const route = parseRoute();
  let view;

  if (!route.valid) view = { title: 'No encontrado', html: notFoundView() };
  else if (route.path === 'inicio') view = viewHome();
  else if (route.path === 'alumnos') view = viewStudents();
  else if (route.path === 'alumno') view = viewStudent(route.id);
  else if (route.path === 'evaluar') view = route.id ? viewEvalForm(route.id, null) : viewEvalPicker();
  else if (route.path === 'evaluacion' && route.action === 'editar') {
    const evaluation = evaluationById(route.id);
    view = evaluation
      ? viewEvalForm(evaluation.studentId, evaluation.id)
      : { title: 'Evaluación no encontrada', html: notFoundView('La evaluación que intentas editar ya no existe.') };
  } else if (route.path === 'simulacion') {
    if (route.action === 'nueva') view = viewSimulationForm(route.id);
    else if (route.action === 'resultado') view = viewSimulationResult(route.id);
    else view = viewSimulationHub();
  } else if (route.path === 'ajustes') view = viewSettings();
  else if (route.path === 'lugares') view = viewLugares();
  else if (route.path === 'examinadores') view = viewExaminadores();
  else view = { title: 'No encontrado', html: notFoundView() };

  const app = $('#app');
  app.innerHTML = shell(view.html, route);
  document.title = view.title + ' · Evaluación Prácticas';

  const key = route.path + '/' + route.id + '/' + route.action;
  if (key !== lastRouteKey) {
    window.scrollTo(0, 0);
    lastRouteKey = key;
  }

  updateEvalSummary();
  paintRecordingPill();
  lastRenderedHash = location.hash || '#/inicio';
}

