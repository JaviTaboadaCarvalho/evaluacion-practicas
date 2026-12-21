/* ----------------------- Elegir alumno ----------------------- */

function filteredEvalStudents() {
  const q = normalizeText(ui.evalSearch);
  return activeStudents()
    .filter((s) => !q || normalizeText(s.name + ' ' + (s.permit || '')).includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

function viewEvalPicker() {
  return {
    title: 'Nueva evaluación',
    html:
      pageHead('Nueva evaluación', 'Elige el alumno y marca lo que hayas observado en la clase.', '') +
      examHubCard() +
      '<div class="toolbar">' +
      '<label class="search">' + icon('search') + '<input type="search" id="eval-search" placeholder="Buscar alumno…" value="' + esc(ui.evalSearch) + '" autocomplete="off"></label>' +
      '</div>' +
      '<div id="eval-picker-list">' + evalPickerListHtml() + '</div>'
  };
}

function evalPickerListHtml() {
  const list = filteredEvalStudents();
  if (!state.students.length) {
    return emptyState('users', 'Aún no hay alumnos', 'Añade un alumno antes de registrar su primera clase.',
      '<button type="button" class="btn primary" data-action="add-student">' + icon('plus') + 'Añadir alumno</button>');
  }
  if (!list.length) {
    return emptyState('search', 'Sin resultados', 'No hay alumnos activos que coincidan con la búsqueda.', '');
  }
  return (
    '<div class="picker-grid">' +
    list.map((s) => {
      const evals = evaluationsFor(s.id);
      const progress = studentProgress(s.id);
      const weak = topWeaknesses(s.id, 1)[0];
      return (
        '<a class="picker-card" href="#/evaluar/' + esc(s.id) + '">' +
        avatar(s.name, 'lg') +
        '<div class="picker-main"><strong>' + esc(s.name) + '</strong>' +
        '<span class="muted">' + esc(s.permit) + ' · ' + (evals.length ? 'Última: ' + fmtRelative(evals[0].date) : 'Sin clases') + '</span>' +
        '<span class="picker-weak">' + (weak ? 'Refuerza ' + esc(weak.skill.name.toLowerCase()) : (evals.length ? 'Sin puntos débiles repetidos' : 'Primera evaluación')) + '</span></div>' +
        ring(progress, 48, 5) +
        icon('chevron', 'picker-chev') +
        '</a>'
      );
    }).join('') +
    '</div>'
  );
}

