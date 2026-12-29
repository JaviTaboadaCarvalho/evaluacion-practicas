/* ----------------------- ¿Listo para examen? ----------------------- */

const READY_SIMS = 3;

/* Semáforo según las tres últimas simulaciones (o exámenes) del alumno. */
function examReadiness(studentId) {
  const sims = simulationsFor(studentId).slice(0, READY_SIMS);
  const results = sims.map((sim) => examResultFromTotals(examTotals(sim.faults)));
  const passed = results.filter((r) => r === 'apto').length;
  let level = 'red';
  let label = 'Todavía no';
  if (sims.length < READY_SIMS) {
    level = 'gray';
    label = 'Faltan simulaciones';
  } else if (passed === READY_SIMS) {
    level = 'green';
    label = 'Listo para examen';
  } else if (passed === READY_SIMS - 1 && results[0] === 'apto') {
    level = 'amber';
    label = 'Casi listo';
  }
  const counts = new Map();
  sims.forEach((sim) => {
    Object.keys(sim.faults || {}).forEach((id) => {
      const row = sim.faults[id] || {};
      const times = EXAM_SEVERITIES.reduce((sum, sev) => sum + (Number(row[sev.id]) > 0 ? Math.floor(Number(row[sev.id])) : 0), 0);
      if (times && EXAM_MAP.has(id)) counts.set(id, (counts.get(id) || 0) + times);
    });
  });
  const faults = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id, times]) => ({ fault: EXAM_MAP.get(id), times }));
  return { level, label, passed, total: sims.length, faults };
}

function daysUntil(date) {
  const days = relDays(date);
  return days === null ? null : -days;
}

function examCountdown(date) {
  const days = daysUntil(date);
  if (days === null) return '';
  if (days === 0) return 'Examen hoy';
  if (days === 1) return 'Examen mañana';
  if (days > 1) return 'Examen en ' + days + ' días';
  return 'Examen el ' + fmtDate(date, 'short');
}

function readinessDetail(r) {
  if (r.total < READY_SIMS) return 'Lleva ' + r.total + ' de las ' + READY_SIMS + ' simulaciones necesarias.';
  return r.passed + ' de las últimas ' + r.total + ' simulaciones aptas.';
}

/* Uso interno del profesor: no sale en el informe que se envía al alumno. */
function readinessPanelHtml(s) {
  const r = examReadiness(s.id);
  return '<section class="panel private-data" id="readiness-panel">' +
    sectionHead('¿Listo para examen?', '', '', s.examDate ? examCountdown(s.examDate) + ' · ' + fmtDate(s.examDate, 'full') : 'Sin fecha de examen') +
    '<p class="readiness-line"><span class="badge ' + r.level + '">' + esc(r.label) + '</span> <span>' + esc(readinessDetail(r)) + '</span></p>' +
    (r.faults.length
      ? '<p class="hint">Faltas más repetidas: ' + r.faults.map((f) => esc(f.fault.name) + ' (' + f.times + ')').join(' · ') + '</p>'
      : '') +
    '</section>';
}

/* Alumnos con examen de hoy en adelante, para el inicio. */
function upcomingExamsHtml() {
  const list = activeStudents()
    .filter((s) => s.examDate && daysUntil(s.examDate) !== null && daysUntil(s.examDate) >= 0)
    .sort((a, b) => a.examDate.localeCompare(b.examDate))
    .slice(0, 5);
  if (!list.length) return '';
  return '<section class="panel" id="upcoming-exams">' +
    sectionHead('Próximos exámenes', '', '', '¿Están preparados?') +
    '<div class="attention-list">' + list.map((s) => {
      const r = examReadiness(s.id);
      return '<a class="attention-item" href="#/alumno/' + esc(s.id) + '">' + avatar(s.name) +
        '<div class="attention-main"><strong>' + esc(s.name) + '</strong><small class="muted">' + esc(examCountdown(s.examDate)) + '</small></div>' +
        '<span class="badge ' + r.level + '">' + esc(r.label) + '</span></a>';
    }).join('') + '</div></section>';
}

