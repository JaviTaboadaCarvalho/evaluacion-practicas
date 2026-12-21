/* ------------------- Simulación de examen --------------------- */

function examHubCard() {
  return (
    '<a class="exam-hub-card" href="#/simulacion">' +
    '<span class="exam-hub-icon">' + icon('clipboard') + '</span>' +
    '<span class="exam-hub-main"><strong>Simulación Examen</strong><span>Registra cada falta y obtén APTO o NO APTO al terminar</span></span>' +
    icon('chevron') +
    '</a>'
  );
}

function examResultLabel(result) {
  return result === 'apto' ? 'APTO' : 'NO APTO';
}

function examResultBadge(result) {
  return '<span class="badge ' + (result === 'apto' ? 'green' : 'red') + '">' + examResultLabel(result) + '</span>';
}

function examResultReason(totals) {
  if (totals.eliminatoria > 0) return 'Incluye al menos una falta eliminatoria.';
  if (totals.deficiente === 0 && totals.leve <= 9) return 'Dentro del máximo de 9 faltas leves.';
  if (totals.deficiente <= 1 && totals.leve <= 4) return 'Dentro del margen de 4 faltas leves y 1 deficiente.';
  return 'Supera los máximos permitidos.';
}

function examTotalsChips(totals) {
  return EXAM_SEVERITIES.map((sev) => {
    const count = totals[sev.id] || 0;
    const label = count === 1 ? sev.label.toLowerCase() : sev.plural;
    return '<span class="exam-total ' + sev.id + (count ? ' has' : ' dim') + '">' + count + ' ' + label + '</span>';
  }).join('');
}

function examRules(compact) {
  return (
    '<div class="exam-rule' + (compact ? ' compact' : '') + '">' +
    '<span class="ok">APTO: hasta 9 faltas leves</span>' +
    '<span class="ok">APTO: hasta 4 leves + 1 deficiente</span>' +
    '<span class="no">Cualquier eliminatoria: NO APTO</span>' +
    '</div>'
  );
}

function examinerOptionsHtml(selectedId) {
  return '<option value="">Selecciona un examinador…</option>' + state.examiners.map((x) =>
    '<option value="' + esc(x.id) + '"' + (x.id === selectedId ? ' selected' : '') + '>' + esc(x.name) + '</option>'
  ).join('');
}

function viewSimulationHub() {
  const active = activeStudents().sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const saved = sortedSimulations();
  const pickerOptions = active.map((s) => '<option value="' + esc(s.id) + '">' + esc(s.name) + ' · ' + esc(s.permit) + '</option>').join('');
  const hasExaminers = state.examiners.length > 0;

  const startBlock =
    '<section class="panel">' +
    sectionHead('Nueva simulación', '', '', 'Elige el alumno y empieza a registrar faltas') +
    (active.length
      ? '<form id="exam-start-form">' +
        '<div class="exam-start">' +
        '<label class="field"><span>Alumno</span><select name="studentId" required>' + pickerOptions + '</select></label>' +
        '<label class="field"><span>Fecha</span><input type="date" name="date" value="' + todayISO() + '" max="' + todayISO() + '" required></label>' +
        '<button type="submit" class="btn primary">' + icon('plus') + 'Empezar</button>' +
        '</div>' +
        '<div class="exam-real-row">' +
        '<label class="check-line' + (hasExaminers ? '' : ' disabled') + '">' +
        '<input type="checkbox" name="isRealExam" data-exam-real-start' + (hasExaminers ? '' : ' disabled') + '>' +
        '<span>Es un examen real</span>' +
        '</label>' +
        (hasExaminers
          ? '<label class="field exam-real-select" data-exam-start-examiner hidden><span>Examinador</span><select name="examinerId">' + examinerOptionsHtml('') + '</select></label>'
          : '<p class="hint">Añade examinadores en <a href="#/examinadores">Examinadores</a> para marcar exámenes reales.</p>') +
        '</div>' +
        '</form>' +
        examRules(false)
      : '<div class="banner subtle">' + icon('alert') + '<div class="banner-text"><strong>No hay alumnos activos</strong><span>Añade o restaura un alumno para comenzar una simulación.</span></div></div>') +
    '</section>';

  const savedBlock =
    '<section class="panel">' +
    sectionHead('Resultados guardados', '', '', saved.length ? plural(saved.length, 'simulación', 'simulaciones') : '') +
    (saved.length
      ? '<div class="exam-list">' + saved.map(simulationListItem).join('') + '</div>'
      : emptyState('clipboard', 'Todavía no hay simulaciones', 'Cuando termines una prueba con «Fin de examen», el resultado se guardará aquí para consultarlo cuando quieras.', '')) +
    '</section>';

  return {
    title: 'Simulación Examen',
    html:
      '<a class="back-link" href="#/evaluar">' + icon('back') + 'Evaluación</a>' +
      pageHead('Simulación Examen', 'Marca las faltas que cometa el alumno durante una prueba completa.', '') +
      startBlock +
      savedBlock
  };
}

function simulationListItem(e) {
  const student = studentById(e.studentId);
  const totals = examTotals(e.faults);
  const examiner = e.isRealExam ? examinerById(e.examinerId) : null;
  const meta = esc(fmtDate(e.date, 'long')) + ' · ' + esc(examTotalsLabel(totals)) +
    (e.isRealExam ? ' · Examen real' + (examiner ? ' · ' + esc(examiner.name) : '') : '');
  return (
    '<a class="exam-list-item" href="#/simulacion/resultado/' + esc(e.id) + '">' +
    '<div class="exam-list-main">' +
    '<div class="exam-list-title"><strong>' + esc(student ? student.name : 'Alumno eliminado') + '</strong></div>' +
    '<span class="exam-list-meta">' + meta + '</span>' +
    '</div>' +
    '<span class="exam-list-pill">' + examResultBadge(e.result) + '</span>' +
    '<div class="exam-review-counts">' + examTotalsChips(totals) + '</div>' +
    '<span class="exam-list-chev" aria-hidden="true">' + icon('chevron') + '</span>' +
    '</a>'
  );
}

function ensureExamDraft(studentId) {
  if (examDraft && examDraft.studentId === studentId) return true;
  const student = studentById(studentId);
  if (!student) return false;
  examDraft = {
    studentId,
    date: todayISO(),
    notes: '',
    faults: {},
    isRealExam: false,
    examinerId: ''
  };
  examDirty = false;
  return true;
}

function examDraftCount(faults) {
  let total = 0;
  Object.keys(faults || {}).forEach((id) => {
    const row = faults[id] || {};
    EXAM_SEVERITIES.forEach((sev) => {
      const n = Number(row[sev.id]);
      if (Number.isFinite(n) && n > 0) total += Math.floor(n);
    });
  });
  return total;
}

function viewSimulationForm(studentId) {
  const student = studentById(studentId);
  if (!student) {
    return { title: 'Alumno no encontrado', html: notFoundView('Este alumno ya no existe.') };
  }
  if (student.archived) {
    return { title: 'Alumno archivado', html: notFoundView('Este alumno está archivado. Restáuralo para registrar simulaciones.') };
  }
  if (!ensureExamDraft(studentId)) {
    return { title: 'Simulación no encontrada', html: notFoundView('No se ha podido preparar la simulación.') };
  }

  const totals = examTotals(examDraft.faults);
  const result = examResultFromTotals(totals);
  const hasExaminers = state.examiners.length > 0;
  const examinerBlock =
    '<div class="exam-real-row">' +
    '<label class="check-line' + (hasExaminers ? '' : ' disabled') + '">' +
    '<input type="checkbox" data-exam-real' + (examDraft.isRealExam ? ' checked' : '') + (hasExaminers ? '' : ' disabled') + '>' +
    '<span>Es un examen real</span>' +
    '</label>' +
    (hasExaminers
      ? '<div class="exam-real-fields" data-exam-examiner-wrap' + (examDraft.isRealExam ? '' : ' hidden') + '>' +
        '<label class="field"><span>Examinador</span><select data-exam-field="examinerId">' + examinerOptionsHtml(examDraft.examinerId || '') + '</select></label>' +
        '</div>' +
        '<p class="hint">Solo los exámenes reales cuentan para el análisis de tendencias de cada examinador.</p>'
      : '<p class="hint">Añade examinadores en <a href="#/examinadores">Examinadores</a> para marcar un examen como real.</p>') +
    '</div>';
  const sections = EXAM_CATEGORIES.map((cat, index) => {
    const count = examDraftCount(
      Object.keys(examDraft.faults).reduce((acc, id) => {
        if (EXAM_MAP.get(id) && EXAM_MAP.get(id).cat === cat.id) acc[id] = examDraft.faults[id];
        return acc;
      }, {})
    );
    const open = index === 0 || count > 0;
    return (
      '<details class="exam-section" ' + (open ? 'open' : '') + ' data-exam-cat="' + cat.id + '">' +
      '<summary>' +
      '<span class="exam-sec-num">' + cat.id + '</span>' +
      '<span class="exam-sec-name">' + esc(cat.name) + '</span>' +
      '<span class="group-badge" data-exam-cat-count="' + cat.id + '">' + count + '</span>' +
      icon('chevronDown', 'group-chev') +
      '</summary>' +
      '<div class="exam-rows">' +
      cat.groups.map((group) =>
        (group.label ? '<div class="exam-subhead"><span>' + esc(group.label) + '</span></div>' : '') +
        group.faults.map(examFaultRow).join('')
      ).join('') +
      '</div>' +
      '</details>'
    );
  }).join('');

  return {
    title: 'Simulación Examen',
    html:
      '<a class="back-link" href="#/simulacion" data-action="discard-exam">' + icon('back') + 'Simulación Examen</a>' +
      pageHead('Simulación Examen', 'Pulsa + cada vez que se repita una falta. Elige el nivel que corresponda.', '') +
      '<div class="eval-student">' +
      avatar(student.name, 'lg') +
      '<div><strong>' + esc(student.name) + '</strong><span>' + esc(student.permit) + ' · ' + plural(simulationsFor(student.id).length, 'simulación guardada', 'simulaciones guardadas') + '</span></div>' +
      '<span class="badge ' + (result === 'apto' ? 'green' : 'red') + '" data-exam-preview-badge>' + examResultLabel(result) + '</span>' +
      '</div>' +
      '<form id="exam-form" novalidate>' +
      '<section class="panel form-panel">' +
      '<div class="meta-grid">' +
      '<label class="field"><span>Fecha</span><input type="date" data-exam-field="date" value="' + esc(examDraft.date) + '" max="' + todayISO() + '" required></label>' +
      '<label class="field"><span>Alumno</span><input type="text" value="' + esc(student.name) + '" readonly></label>' +
      '</div>' +
      examinerBlock +
      '</section>' +
      '<div class="skills-head"><h2>Faltas</h2><button type="button" class="link-btn muted" data-action="clear-exam">Vaciar todo</button></div>' +
      '<div class="exam-sections">' + sections + '</div>' +
      '<section class="panel form-panel">' +
      '<label class="field"><span>Observaciones <em>(opcional)</em></span>' +
      '<textarea data-exam-field="notes" rows="3" placeholder="Incidencias, condiciones de la prueba…">' + esc(examDraft.notes) + '</textarea></label>' +
      '</section>' +
      '<div class="eval-dock exam-dock">' +
      '<div class="exam-dock-main">' +
      '<div class="exam-summary" data-exam-totals>' + examTotalsChips(totals) + '</div>' +
      '<div class="exam-preview">Resultado previsto: <strong class="' + (result === 'apto' ? 'apto' : 'no') + '" data-exam-result>' + examResultLabel(result) + '</strong></div>' +
      '</div>' +
      '<div class="eval-dock-actions exam-dock-actions">' +
      '<a class="btn ghost" href="#/simulacion" data-action="discard-exam">Descartar</a>' +
      '<button type="submit" class="btn primary">' + icon('check') + 'Fin de examen</button>' +
      '</div>' +
      '</div>' +
      '</form>'
  };
}

function examFaultRow(fault) {
  const row = (examDraft && examDraft.faults[fault.id]) || {};
  return (
    '<div class="exam-row" data-exam-fault="' + fault.id + '">' +
    '<div class="exam-skill"><span class="exam-num">' + fault.id + '</span><span class="exam-name">' + esc(fault.name) + '</span>' +
    (fault.hint ? '<span class="exam-hint">' + esc(fault.hint) + '</span>' : '') + '</div>' +
    '<div class="exam-marks" role="group" aria-label="' + esc(fault.id + ' ' + fault.name) + '">' +
    fault.sev.map((sev) => {
      const count = Number(row[sev] || 0);
      const label = EXAM_SEVERITIES.find((s) => s.id === sev).label;
      return (
        '<div class="exam-mark sev-' + sev + (count ? ' has' : '') + '" data-exam-mark="' + sev + '">' +
        '<button type="button" data-exam-step="-1" data-fault="' + fault.id + '" data-sev="' + sev + '" aria-label="Quitar ' + label + ' en ' + esc(fault.name) + '">−</button>' +
        '<span class="exam-mark-label">' + label + '</span>' +
        '<b data-exam-count>' + count + '</b>' +
        '<button type="button" data-exam-step="1" data-fault="' + fault.id + '" data-sev="' + sev + '" aria-label="Añadir ' + label + ' en ' + esc(fault.name) + '">+</button>' +
        '</div>'
      );
    }).join('') +
    '</div>' +
    '</div>'
  );
}

function viewSimulationResult(id) {
  const sim = simulationById(id);
  if (!sim) {
    return { title: 'Simulación no encontrada', html: notFoundView('La simulación que intentas ver ya no existe.') };
  }
  const student = studentById(sim.studentId);
  const totals = examTotals(sim.faults);
  const result = examResultFromTotals(totals);
  const examiner = sim.isRealExam ? examinerById(sim.examinerId) : null;
  const recorded = EXAM_FAULTS.filter((fault) => sim.faults[fault.id]);
  const sections = EXAM_CATEGORIES.map((cat) => {
    const rows = [];
    cat.groups.forEach((group) => {
      group.faults.forEach((fault) => {
        if (sim.faults[fault.id]) rows.push(fault);
      });
    });
    if (!rows.length) return '';
    return (
      '<details class="exam-section" open>' +
      '<summary><span class="exam-sec-num">' + cat.id + '</span><span class="exam-sec-name">' + esc(cat.name) + '</span>' +
      '<span class="group-badge">' + rows.length + '</span>' + icon('chevronDown', 'group-chev') + '</summary>' +
      '<div class="exam-rows">' + rows.map((fault) => {
        const row = sim.faults[fault.id] || {};
        return (
          '<div class="exam-row review marked">' +
          '<div class="exam-skill"><span class="exam-num">' + fault.id + '</span><span class="exam-name">' + esc(fault.name) + '</span></div>' +
          '<div class="exam-marks">' +
          EXAM_SEVERITIES.filter((sev) => Number(row[sev.id]) > 0).map((sev) =>
            '<span class="exam-total ' + sev.id + ' has">' + Number(row[sev.id]) + ' ' + (Number(row[sev.id]) === 1 ? sev.label.toLowerCase() : sev.plural) + '</span>'
          ).join('') +
          '</div></div>'
        );
      }).join('') + '</div></details>'
    );
  }).join('');

  return {
    title: 'Simulación · ' + (student ? student.name : 'Alumno eliminado'),
    html:
      '<a class="back-link" href="#/simulacion">' + icon('back') + 'Simulación Examen</a>' +
      pageHead('Resultado de la simulación', 'Guardada el ' + esc(fmtDate(sim.date, 'long')) + '.', '') +
      '<section class="panel">' +
      '<div class="exam-review-head">' +
      '<div class="exam-result ' + (result === 'apto' ? 'apto' : 'no') + '">' + examResultLabel(result) + '</div>' +
      '<div class="exam-review-meta"><strong>' + esc(student ? student.name : 'Alumno eliminado') + '</strong>' +
      '<span>' + esc(fmtDate(sim.date, 'full')) + ' · ' + esc(examTotalsLabel(totals)) + '</span>' +
      (sim.isRealExam ? '<span><span class="badge blue">Examen real</span>' + (examiner ? ' · Examinador: <strong>' + esc(examiner.name) + '</strong>' : '') + '</span>' : '') +
      '<span>' + esc(examResultReason(totals)) + '</span></div>' +
      '<div class="exam-review-totals">' + examTotalsChips(totals) + '</div>' +
      '</div>' +
      examRules(true) +
      (sim.notes ? '<p class="history-notes">' + esc(sim.notes) + '</p>' : '') +
      '</section>' +
      '<section class="panel">' +
      sectionHead('Faltas registradas', '', '', recorded.length ? plural(recorded.length, 'tipo de falta', 'tipos de falta') : 'Sin faltas') +
      (recorded.length
        ? '<div class="exam-sections">' + sections + '</div>'
        : '<div class="calm positive">' + icon('check') + '<div><strong>Sin faltas registradas</strong><span>La prueba terminó sin incidencias.</span></div></div>') +
      '</section>' +
      '<div class="btn-row">' +
      '<a class="btn ghost" href="#/simulacion">' + icon('back') + 'Volver a simulaciones</a>' +
      '<button type="button" class="btn ghost danger-text" data-action="delete-simulation" data-id="' + esc(sim.id) + '">' + icon('trash') + 'Eliminar simulación</button>' +
      '</div>'
  };
}

