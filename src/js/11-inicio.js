/* ----------------------------- Inicio ----------------------------- */

function viewHome() {
  if (!state.students.length) {
    return { title: 'Inicio', html: welcomeView() };
  }

  const active = activeStudents();
  const week = weekEvaluations();
  const activeEvals = activeEvaluations();
  const progresses = active.map((s) => studentProgress(s.id)).filter((v) => v !== null);
  const avg = mean(progresses);
  const attention = attentionList();
  const common = activeEvals.length ? globalWeaknesses(4) : [];
  const recent = sortedEvaluations().slice(0, 5);
  const firstName = String(state.settings.instructorName || '').trim().split(/\s+/)[0];

  const hero =
    '<section class="hero">' +
    '<div class="hero-copy">' +
    '<span class="eyebrow">' + esc(capFirst(DATE_LONG.format(new Date()))) + '</span>' +
    '<h1>Hola' + (firstName ? ', ' + esc(firstName) : '') + '.</h1>' +
    '<p>' + (week.length
      ? 'Llevas ' + plural(week.length, 'clase registrada', 'clases registradas') + ' esta semana. ' + plural(active.length, 'alumno activo', 'alumnos activos') + ' en marcha.'
      : 'Tienes ' + plural(active.length, 'alumno activo', 'alumnos activos') + '. Registra una clase para empezar a ver su evolución.') + '</p>' +
    '<div class="hero-actions">' +
    '<a class="btn amber" href="#/evaluar">' + icon('plus') + 'Nueva evaluación</a>' +
    '<a class="btn ghost-light" href="#/alumnos">Ver alumnos</a>' +
    '</div>' +
    '</div>' +
    '<div class="hero-figure">' + ring(avg, 128, 11) + '<span>Progreso medio</span></div>' +
    '</section>';

  const stats =
    '<div class="stats-grid">' +
    statCard('users', String(active.length), 'Alumnos activos', active.length === 1 ? '1 ficha en seguimiento' : active.length + ' fichas en seguimiento', 'blue') +
    statCard('calendar', String(week.length), 'Clases esta semana', week.length ? 'Últimos 7 días' : 'Sin clases en 7 días', 'amber') +
    statCard('chart', avg == null ? '—' : Math.round(avg) + '%', 'Progreso medio', progresses.length ? 'Media de todos los alumnos' : 'Aún sin evaluaciones', 'green') +
    '</div>';

  const attentionBlock =
    '<section class="panel">' +
    sectionHead('Necesitan atención', attention.length ? 'Ver alumnos' : '', '#/alumnos', 'Según progreso y tiempo sin clase') +
    (attention.length
      ? '<div class="attention-list">' + attention.map(attentionItem).join('') + '</div>'
      : '<div class="calm">' + icon('check') + '<div><strong>Todo al día</strong><span>Ningún alumno requiere atención inmediata.</span></div></div>') +
    '</section>';

  const commonBlock =
    '<section class="panel">' +
    sectionHead('Focos comunes', '', '', 'En qué falla más tu grupo') +
    (common.length
      ? '<div class="weak-list">' + common.map(weakItem).join('') + '</div>'
      : '<div class="calm">' + icon('target') + '<div><strong>' + (activeEvals.length ? 'Sin fallos repetidos' : 'Aún no hay datos') + '</strong><span>' +
        (activeEvals.length ? 'Las evaluaciones no muestran puntos débiles comunes.' : 'Evalúa una clase y aquí verás los patrones del grupo.') + '</span></div></div>') +
    '</section>';

  const recentBlock =
    '<section class="panel">' +
    sectionHead('Últimas clases', '', '', recent.length ? 'Actividad reciente' : '') +
    (recent.length
      ? '<div class="recent-list">' + recent.map(recentItem).join('') + '</div>'
      : '<div class="calm">' + icon('clipboard') + '<div><strong>Sin clases registradas</strong><span>Cuando guardes una evaluación aparecerá aquí.</span></div></div>') +
    '</section>';

  return {
    title: 'Inicio',
    html:
      backupBanner() +
      hero +
      stats +
      upcomingExamsHtml() +
      '<div class="columns">' +
      '<div class="column-stack">' + attentionBlock + weekPanel() + '</div>' +
      commonBlock +
      '</div>' +
      recentBlock
  };
}

function attentionItem(item) {
  const s = item.student;
  return (
    '<a class="attention-item" href="#/alumno/' + esc(s.id) + '">' +
    avatar(s.name) +
    '<div class="attention-main">' +
    '<strong>' + esc(s.name) + '</strong>' +
    '<div class="chip-row">' + item.reasons.map((r) => '<span class="chip">' + esc(r) + '</span>').join('') + '</div>' +
    '</div>' +
    ring(item.progress, 46, 5) +
    '</a>'
  );
}

function weekPanel() {
  const days = [];
  const labels = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
  const activeEvals = activeEvaluations();
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const iso = localISO(d);
    days.push({ iso, label: labels[d.getDay()], count: activeEvals.filter((e) => e.date === iso).length, today: i === 0 });
  }
  const max = Math.max(1, ...days.map((d) => d.count));
  const total = days.reduce((a, d) => a + d.count, 0);
  return (
    '<section class="panel week-panel">' +
    sectionHead('Tu semana', '', '', 'Clases registradas por día') +
    '<div class="week-chart">' +
    days.map((d) =>
      '<div class="week-day' + (d.today ? ' today' : '') + '" title="' + d.count + ' clase' + (d.count === 1 ? '' : 's') + '">' +
      '<div class="week-bar-wrap"><span class="week-bar' + (d.count ? ' has' : '') + '" style="height:' + (d.count ? Math.max(10, (d.count / max) * 100) : 4) + '%"></span></div>' +
      '<span class="week-label">' + d.label + '</span>' +
      '</div>'
    ).join('') +
    '</div>' +
    '<p class="week-foot">' + (total ? plural(total, 'clase registrada', 'clases registradas') + ' en los últimos 7 días.' : 'Sin clases registradas esta semana.') + '</p>' +
    '</section>'
  );
}

function weakItem(row, index) {
  return (
    '<div class="weak-item">' +
    '<span class="rank">' + (index + 1) + '</span>' +
    '<div class="weak-main">' +
    '<div class="weak-title"><strong>' + esc(row.skill.name) + '</strong><span class="mini-count">' + plural(row.falla, 'fallo', 'fallos') + ' · ' + plural(row.students, 'alumno', 'alumnos') + '</span></div>' +
    '<span class="weak-cat">' + esc(row.skill.catName) + '</span>' +
    '<p class="tip-small">' + esc(row.skill.tip) + '</p>' +
    '</div>' +
    '</div>'
  );
}

function recentItem(e) {
  const student = studentById(e.studentId);
  if (!student) return '';
  const pct = evalPercent(e);
  return (
    '<a class="recent-item" href="#/alumno/' + esc(student.id) + '">' +
    avatar(student.name) +
    '<div class="recent-main"><strong>' + esc(student.name) + '</strong><span>' + typeBadge(e.type) + '<span class="muted">' + esc(fmtRelative(e.date)) + '</span></span></div>' +
    scorePill(pct) +
    '</a>'
  );
}

