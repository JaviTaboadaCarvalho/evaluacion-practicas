/* ---------------------------- Alumnos ----------------------------- */

function filteredStudents() {
  let list = state.students.slice();
  if (ui.studentFilter === 'active') list = list.filter((s) => !s.archived);
  if (ui.studentFilter === 'archived') list = list.filter((s) => s.archived);
  const q = normalizeText(ui.studentSearch);
  if (q) list = list.filter((s) => normalizeText(s.name + ' ' + (s.phone || '') + ' ' + (s.email || '') + ' ' + (s.permit || '') + ' ' + (s.dni || '')).includes(q));
  return list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

function viewStudents() {
  const activeCount = state.students.filter((s) => !s.archived).length;
  const archivedCount = state.students.filter((s) => s.archived).length;
  return {
    title: 'Alumnos',
    html:
      pageHead(
        'Alumnos',
        plural(activeCount, 'alumno activo', 'alumnos activos') + (archivedCount ? ' · ' + plural(archivedCount, 'archivado', 'archivados') : ''),
        '<button type="button" class="btn primary" data-action="add-student">' + icon('plus') + 'Nuevo alumno</button>'
      ) +
      '<div class="toolbar">' +
      '<label class="search">' + icon('search') + '<input type="search" id="student-search" placeholder="Buscar por nombre, DNI, teléfono o email…" value="' + esc(ui.studentSearch) + '" autocomplete="off"></label>' +
      '<div class="filters" role="group" aria-label="Filtrar alumnos">' +
      filterBtn('active', 'Activos', activeCount) +
      filterBtn('archived', 'Archivados', archivedCount) +
      filterBtn('all', 'Todos', state.students.length) +
      '</div>' +
      '</div>' +
      '<div id="student-list">' + studentListHtml() + '</div>'
  };
}

function filterBtn(value, label, count) {
  return '<button type="button" class="filter-btn' + (ui.studentFilter === value ? ' active' : '') + '" data-filter="' + value + '">' +
    label + '<span>' + count + '</span></button>';
}

function studentListHtml() {
  const list = filteredStudents();
  if (!list.length) {
    if (state.students.length === 0) {
      return emptyState('users', 'Aún no hay alumnos', 'Crea la primera ficha para empezar a registrar clases y evaluaciones.',
        '<button type="button" class="btn primary" data-action="add-student">' + icon('plus') + 'Añadir alumno</button>');
    }
    return emptyState('search', 'Sin resultados', 'Prueba con otro nombre, teléfono o cambia el filtro.',
      '<button type="button" class="btn ghost" data-filter="all">Ver todos los alumnos</button>');
  }
  return '<div class="student-grid">' + list.map(studentCard).join('') + '</div>';
}

function studentCard(s) {
  const evals = evaluationsFor(s.id);
  const progress = studentProgress(s.id);
  const last = evals[0];
  const weak = topWeaknesses(s.id, 1)[0];
  return (
    '<article class="student-card' + (s.archived ? ' archived' : '') + '">' +
    '<div class="student-top">' + avatar(s.name, 'lg') +
    '<div class="student-id"><h3><a class="stretch-link" href="#/alumno/' + esc(s.id) + '">' + esc(s.name) + '</a></h3>' +
    '<p><span class="badge gray">' + esc(s.permit) + '</span>' + (s.phone ? '<span class="muted">' + esc(formatPhone(s.phone)) + '</span>' : '<span class="muted">Sin teléfono</span>') + '</p></div>' +
    ring(progress, 52, 5) +
    '</div>' +
    '<div class="student-meta">' +
    '<span>' + (last ? 'Última clase: ' + esc(fmtRelative(last.date)) : 'Sin clases todavía') + '</span>' +
    '<span>' + plural(evals.length, 'clase', 'clases') + '</span>' +
    '</div>' +
    (weak
      ? '<div class="student-weak">' + icon('target') + '<span>Refuerza <strong>' + esc(weak.skill.name.toLowerCase()) + '</strong></span></div>'
      : '<div class="student-weak muted">' + icon('sparkles') + '<span>' + (evals.length ? 'Sin puntos débiles repetidos' : 'Pendiente de primera evaluación') + '</span></div>') +
    (s.examDate && daysUntil(s.examDate) >= 0
      ? '<div class="student-exam"><span>' + esc(examCountdown(s.examDate)) + '</span><span class="badge ' + examReadiness(s.id).level + '">' + esc(examReadiness(s.id).label) + '</span></div>'
      : '') +
    (s.archived ? '<span class="archived-flag">Archivado</span>' : '') +
    '</article>'
  );
}

