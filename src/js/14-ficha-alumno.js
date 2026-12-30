/* -------------------------- Ficha alumno -------------------------- */

function viewStudent(id) {
  const s = studentById(id);
  if (!s) return { title: 'Alumno no encontrado', html: notFoundView('Este alumno ya no existe.') };

  const evals = evaluationsFor(id);
  const progress = studentProgress(id);
  const hours = studentHours(id);
  const last = evals[0];
  const weak = topWeaknesses(id, 3);
  const trend = studentTrend(id);
  const delta = trendDelta(trend);
  const catStats = categoryStats(id);
  const weakCat = catStats.filter((c) => c.pct !== null).sort((a, b) => a.pct - b.pct)[0];

  const header =
    '<a class="back-link" href="#/alumnos">' + icon('back') + 'Alumnos</a>' +
    '<section class="profile">' +
    avatar(s.name, 'xl') +
    '<div class="profile-main">' +
    '<div class="profile-title"><h1>' + esc(s.name) + '</h1><span class="badge gray">' + esc(s.permit) + '</span>' +
    (s.archived ? '<span class="badge amber">Archivado</span>' : '') + '</div>' +
    '<div class="profile-meta">' +
    (s.phone ? '<a class="meta-link" href="tel:' + esc(phoneDigits(s.phone)) + '">' + icon('phone') + esc(formatPhone(s.phone)) + '</a>' : '<span class="meta-link muted">' + icon('phone') + 'Sin teléfono</span>') +
    (s.email ? '<a class="meta-link" href="mailto:' + esc(s.email) + '">' + icon('message') + esc(s.email) + '</a>' : '') +
    (s.dni ? '<span class="meta-link private-data">' + icon('user') + 'DNI ' + esc(s.dni) + '</span>' : '') +
    (s.birthDate ? '<span class="meta-link private-data">' + icon('user') + 'Nacido el ' + esc(fmtDate(s.birthDate, 'full')) + '</span>' : '') +
    '<span class="meta-link">' + icon('calendar') + 'Desde ' + esc(s.startDate ? fmtDate(s.startDate, 'full') : '—') + '</span>' +
    '</div>' +
    (s.notes ? '<p class="profile-notes">' + esc(s.notes) + '</p>' : '') +
    '</div>' +
    '<div class="profile-actions">' +
    (s.archived ? '' : '<a class="btn primary" href="#/evaluar/' + esc(s.id) + '">' + icon('plus') + 'Nueva evaluación</a>') +
    (s.archived ? '' : '<a class="btn soft" href="#/simulacion/nueva/' + esc(s.id) + '">' + icon('clipboard') + 'Simulación de examen</a>') +
    examNotesButtonHtml(s.id) +
    (whatsappHref(s.phone) ? '<a class="btn ghost" href="' + whatsappHref(s.phone) + '" target="_blank" rel="noopener">' + icon('whatsapp') + 'WhatsApp</a>' : '') +
    '<button type="button" class="btn ghost" data-action="profile-png" data-id="' + esc(s.id) + '" title="Enviar un informe de esta ficha por WhatsApp">' + icon('whatsapp') + 'Informe</button>' +
    '<button type="button" class="btn ghost" data-action="edit-student" data-id="' + esc(s.id) + '">' + icon('edit') + 'Editar</button>' +
    '</div>' +
    '</section>';

  const stats =
    '<div class="stats-grid four">' +
    '<div class="stat-card"><div class="stat-ring">' + ring(progress, 62, 6) + '</div><div class="stat-body"><div class="stat-label">Progreso global</div><div class="stat-meta">' + (progress == null ? 'Sin datos' : progress >= 75 ? 'Buen nivel' : progress >= 50 ? 'En progreso' : 'Necesita refuerzo') + '</div></div></div>' +
    statCard('clipboard', String(evals.length), 'Clases evaluadas', evals.length ? 'Desde ' + fmtDate(evals[evals.length - 1].date, 'full') : 'Aún ninguna', 'blue') +
    statCard('clock', fmtHours(hours), 'Tiempo de práctica', 'Suma de clases registradas', 'amber') +
    statCard('calendar', last ? fmtRelative(last.date) : '—', 'Última clase', last ? fmtDuration(last.duration) : 'Sin registrar', 'green') +
    '</div>';

  const placeStats = studentPlaceStats(id);
  const placesBlock =
    '<details class="panel place-counts-panel">' +
    '<summary class="place-counts-summary">' +
    '<span class="place-counts-summary-icon" aria-hidden="true">' + icon('mapPin') + '</span>' +
    '<h2>Lugares</h2>' +
    '<span class="place-counts-summary-sub">' + esc(placeStats.length ? 'Veces que ha estado en cada lugar' : 'Sin lugares guardados') + '</span>' +
    '<span class="place-counts-chev" aria-hidden="true">' + icon('chevronDown') + '</span>' +
    '</summary>' +
    '<div class="place-counts-body">' +
    '<div class="place-counts-head"><span class="place-counts-order">' + (placeStats.length ? 'Ordenados de menos a más visitas' : '') + '</span>' +
    '<a class="text-link" href="#/lugares">Gestionar' + icon('chevron') + '</a></div>' +
    (placeStats.length
      ? '<div class="place-count-grid">' + placeStats.map((row) =>
          '<div class="place-count-card' + (row.count ? '' : ' zero') + '" data-place-id="' + esc(row.place.id) + '">' +
          '<span class="place-count-icon" aria-hidden="true">' + icon('mapPin') + '</span>' +
          '<div class="place-count-main"><strong>' + esc(row.place.name) + '</strong>' +
          '<span class="place-count-times">' + plural(row.count, 'vez', 'veces') + '</span></div>' +
          '</div>'
        ).join('') + '</div>'
      : '<div class="calm">' + icon('mapPin') + '<div><strong>Aún no hay lugares guardados</strong><span>Añádelos en la sección Lugares para contar las clases practicadas en cada uno.</span></div></div>') +
    '</div>' +
    '</details>';

  let focusBlock;
  if (!evals.length) {
    focusBlock =
      '<section class="panel focus-card">' +
      sectionHead('Dónde centrarte', '', '', 'Aún no hay evaluaciones') +
      emptyState('target', 'Primera clase pendiente', 'Registra la primera evaluación y Evaluación Prácticas calculará los puntos fuertes y débiles de ' + (s.name.split(/\s+/)[0]) + '.',
        s.archived ? '' : '<a class="btn primary" href="#/evaluar/' + esc(s.id) + '">' + icon('plus') + 'Evaluar primera clase</a>') +
      '</section>';
  } else if (!weak.length) {
    focusBlock =
      '<section class="panel focus-card">' +
      sectionHead('Dónde centrarte', '', '', 'Sin fallos repetidos en las últimas clases') +
      '<div class="calm positive">' + icon('sparkles') + '<div><strong>Va muy bien</strong><span>Mantén la observación y la anticipación. Puedes subir exigencia con un examen simulado.</span></div></div>' +
      (s.archived ? '' : '<div class="focus-actions"><a class="btn soft" href="#/evaluar/' + esc(s.id) + '">' + icon('clipboard') + 'Registrar otra clase</a></div>') +
      '</section>';
  } else {
    focusBlock =
      '<section class="panel focus-card">' +
      sectionHead('Dónde centrarte', '', '', 'Basado en ' + plural(evals.length, 'clase evaluada', 'clases evaluadas') + (weakCat ? ' · Área más floja: ' + weakCat.cat.name : '')) +
      '<ol class="focus-list">' +
      weak.map((row, i) =>
        '<li>' +
        '<div class="focus-top"><span class="rank">' + (i + 1) + '</span><div class="focus-title"><strong>' + esc(row.skill.name) + '</strong><span>' + esc(row.skill.catName) + '</span></div>' +
        '<span class="focus-count">' + plural(row.falla, 'fallo', 'fallos') + (row.mejorable ? ' · ' + row.mejorable + ' por pulir' : '') + '</span></div>' +
        '<p class="focus-detail">' + row.count + ' ' + (row.count === 1 ? 'clase evaluada' : 'clases evaluadas') + ' · ' + row.bien + ' bien · ' + row.mejorable + ' mejorable · ' + row.falla + ' fallo' + (row.falla === 1 ? '' : 's') + '</p>' +
        '<p class="tip">' + icon('info') + esc(row.skill.tip) + '</p>' +
        '</li>'
      ).join('') +
      '</ol>' +
      (s.archived ? '' : '<div class="focus-actions"><a class="btn soft" href="#/evaluar/' + esc(s.id) + '">' + icon('target') + 'Preparar la próxima clase</a></div>') +
      '</section>';
  }

  const deltaText = delta == null ? '' : delta >= 2 ? '+' + Math.round(delta) + ' pts' : delta <= -2 ? Math.round(delta) + ' pts' : 'Estable';
  const deltaTone = delta == null ? 'gray' : delta >= 2 ? 'green' : delta <= -2 ? 'red' : 'gray';
  const evolution =
    '<section class="panel">' +
    sectionHead('Evolución', '', '', 'Porcentaje de acierto en cada clase') +
    (trend.length ? '<div class="evolution-head"><div><span class="big-number">' + fmtPct(trend[trend.length - 1].value) + '</span><span class="muted">última clase</span></div>' +
      (deltaText ? '<span class="badge ' + deltaTone + '">' + deltaText + '</span>' : '') + '</div>' + sparkline(trend.slice(-10)) : '') +
    (!trend.length ? emptyState('chart', 'Sin evolución todavía', 'Necesitas al menos una evaluación para empezar a medir el progreso.', '') : '') +
    '</section>';

  const simulations = simulationsFor(s.id);
  const simsCount = simulations.length;

  const simBlock =
    '<section class="panel" style="margin-top: 14px;">' +
    sectionHead('Simulaciones de examen', '', '', simsCount ? plural(simsCount, 'simulación', 'simulaciones') : '') +
    (simsCount
      ? '<div class="exam-sim-list">' + simulations.map((sim) => {
          const simTotals = examTotals(sim.faults);
          const simResult = examResultFromTotals(simTotals);
          const stud = studentById(sim.studentId);
          return (
            '<div class="exam-sim-item">' +
            '<span class="exam-sim-date">' + esc(fmtDate(sim.date, 'short')) + '</span>' +
            '<a class="exam-sim-link ' + (simResult === 'apto' ? 'apto' : 'no-apto') + '" href="#/simulacion/resultado/' + esc(sim.id) + '">' +
            '<span class="badge ' + (simResult === 'apto' ? 'green' : 'red') + '">' + examResultLabel(simResult) + '</span>' +
            '</a>' +
            '</div>'
          );
        }).join('')
      : '<div class="calm positive">' + icon('check') + '<span>Sin simulaciones de examen. Realiza una desde la pantalla de evaluación.</span></div>') +
    '</section>';

  const areas =
    '<section class="panel">' +
    sectionHead('Por áreas', '', '', 'Toca un área para ver el detalle por habilidad') +
    '<div class="areas">' +
    catStats.map((cat) => areaBlock(cat, weakCat && weakCat.cat.id === cat.cat.id)).join('') +
    '</div>' +
    '</section>';

  const history =
    '<section class="panel">' +
    sectionHead('Historial de clases', '', '', evals.length ? plural(evals.length, 'registro', 'registros') : '') +
    (evals.length ? '<div class="history-list">' + evals.map(historyItem).join('') + '</div>' :
      emptyState('clipboard', 'Sin clases registradas', 'Cuando evalúes una clase aparecerá aquí con sus notas y resultados.', '')) +
    '</section>';

  return {
    title: s.name,
    html:
      header + readinessPanelHtml(s) + stats +
      (s.archived ? '<div class="banner subtle">' + icon('archive') + '<div class="banner-text"><strong>Alumno archivado</strong><span>No aparece en el listado de activos ni en las alertas. Puedes restaurarlo desde Editar.</span></div></div>' : '') +
      placesBlock +
      '<div class="detail-grid">' + focusBlock + evolution + simBlock + '</div>' +
      areas + history +
      '<div class="profile-danger">' +
      '<button type="button" class="btn ghost" data-action="toggle-archive" data-id="' + esc(s.id) + '">' + icon('archive') + (s.archived ? 'Restaurar alumno' : 'Archivar alumno') + '</button>' +
      '<button type="button" class="btn ghost danger-text" data-action="delete-student" data-id="' + esc(s.id) + '">' + icon('trash') + 'Eliminar alumno</button>' +
      '</div>'
  };
}

function areaBlock(cat, open) {
  const pct = cat.pct;
  return (
    '<details class="area" ' + (open ? 'open' : '') + '>' +
    '<summary>' +
    '<span class="area-name">' + esc(cat.cat.name) + '</span>' +
    '<span class="area-bar">' + (cat.count ? scoreBar(cat.falla, cat.mejorable, cat.bien, true) : '<span class="segbar-empty"></span>') + '</span>' +
    '<span class="area-pct">' + fmtPct(pct) + '</span>' +
    icon('chevronDown', 'area-chev') +
    '</summary>' +
    '<div class="area-rows">' +
    cat.cat.skills.map((skill) => {
      const row = cat.rows.find((r) => r.skill.id === skill.id);
      if (!row) {
        return '<div class="area-row dim"><span class="area-skill">' + esc(skill.name) + '</span><span class="area-detail">Sin evaluar</span></div>';
      }
      return '<div class="area-row">' +
        '<div class="area-skill-wrap"><span class="area-skill">' + esc(skill.name) + '</span>' +
        '<span class="area-detail">' + row.falla + ' fallo' + (row.falla === 1 ? '' : 's') + ' · ' + row.mejorable + ' mejorable' + (row.mejorable === 1 ? '' : 's') + ' · ' + row.bien + ' bien</span></div>' +
        '<span class="area-mini">' + scoreBar(row.falla, row.mejorable, row.bien, true) + '</span>' +
        '<span class="area-score">' + fmtPct((row.bien + row.mejorable * 0.5) / row.count * 100) + '</span>' +
        '</div>';
    }).join('') +
    '</div>' +
    '</details>'
  );
}

function historyItem(e) {
  const counts = evalCounts(e);
  const pct = evalPercent(e);
  const placeNames = placeNamesFor(e);
  const savedRoute = sanitizeRoute(e.route);
  const savedRoutePoints = savedRoute ? cleanRoutePoints(savedRoute.points) : [];
  return (
    '<article class="history-item">' +
    '<div class="history-date"><strong>' + esc(parseDate(e.date) ? String(parseDate(e.date).getDate()) : '—') + '</strong><span>' + esc(parseDate(e.date) ? DATE_SHORT.format(parseDate(e.date)).split(' ')[1] || '' : '') + '</span></div>' +
    '<div class="history-main">' +
    '<div class="history-top">' + typeBadge(e.type) + '<span class="muted">' + esc(fmtDuration(e.duration)) + '</span>' + scorePill(pct) + '</div>' +
    '<div class="history-counts">' + counts.falla + ' fallo' + (counts.falla === 1 ? '' : 's') + ' · ' + counts.mejorable + ' mejorable' + (counts.mejorable === 1 ? '' : 's') + ' · ' + counts.bien + ' bien</div>' +
    ((e.kmInicio === '' || e.kmInicio == null) && (e.kmFin === '' || e.kmFin == null)
      ? ''
      : '<div class="history-places history-km">' + icon('road') + '<span>km ' + esc(e.kmInicio == null || e.kmInicio === '' ? '—' : e.kmInicio) + ' → ' + esc(e.kmFin == null || e.kmFin === '' ? '—' : e.kmFin) + '</span></div>') +
    (placeNames.length ? '<div class="history-places">' + icon('mapPin') + '<span>' + esc(placeNames.join(' · ')) + '</span></div>' : '') +
    (savedRoutePoints.length
      ? '<div class="history-route">' + icon('route') + '<span>Ruta GPS · ' +
        esc(formatRouteSummary(savedRoute)) + '</span>' +
        routeLinksHtml(savedRoute, 'history-route-link') + '</div>'
      : '') +
    (e.notes ? '<p class="history-notes">' + esc(e.notes) + '</p>' : '') +
    '</div>' +
    '<div class="history-actions">' +
    '<a class="icon-btn" href="#/evaluacion/' + esc(e.id) + '/editar" aria-label="Editar evaluación" title="Editar">' + icon('edit') + '</a>' +
    '<button type="button" class="icon-btn danger" data-action="delete-eval" data-id="' + esc(e.id) + '" aria-label="Eliminar evaluación" title="Eliminar">' + icon('trash') + '</button>' +
    '</div>' +
    '</article>'
  );
}

function notFoundView(message) {
  return emptyState('search', 'No encontrado', message || 'La página que buscas no existe.',
    '<a class="btn primary" href="#/inicio">Volver al inicio</a>');
}


/* ============================================================
   EVALUACIÓN PRÁCTICAS — Evaluaciones, ajustes y modales
   ============================================================ */

