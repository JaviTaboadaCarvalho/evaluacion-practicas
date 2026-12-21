/* ------------------- Rutas GPS de examinadores ------------------- */

function stopExaminerRoutePolling() {
  if (examinerRoutePollTimer !== null && examinerRoutePollTimer !== undefined) {
    clearInterval(examinerRoutePollTimer);
    examinerRoutePollTimer = null;
  }
}

function stopExaminerRouteWatch() {
  stopExaminerRoutePolling();
  if (examinerRouteWatch !== null && examinerRouteWatch !== undefined) {
    if (examinerRouteWatch === NATIVE_GPS_WATCH) {
      examinerRouteWatch = null;
      stopNativeGpsIfUnused();
    } else {
      try {
        const geo = navigator.geolocation;
        if (geo && typeof geo.clearWatch === 'function') geo.clearWatch(examinerRouteWatch);
      } catch (err) {
        /* Si el navegador ya no permite clearWatch, la grabación queda detenida igualmente. */
      }
      examinerRouteWatch = null;
    }
  }
}

function addExaminerRoutePoint(position) {
  if (!examinerRouteSession || !position || !position.coords) return;
  const route = examinerRouteSession.route;
  if (!route || !Array.isArray(route.points)) return;
  const lat = Number(position.coords.latitude);
  const lng = Number(position.coords.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
  const acc = Number(position.coords.accuracy);
  const timestamp = Number(position.timestamp);
  const point = {
    lat: roundTo(lat, 6),
    lng: roundTo(lng, 6),
    acc: Number.isFinite(acc) && acc >= 0 ? roundTo(acc, 1) : null,
    t: Number.isFinite(timestamp) && timestamp > 0 ? Math.round(timestamp) : Date.now()
  };
  if (!shouldAppendRoutePoint(route.points, point)) return;
  route.points.push(point);
  examinerRouteLive = { state: 'recording', message: 'Grabando ruta GPS del examinador' };
  refreshExaminerRoutePanel();
}

function handleExaminerRouteError(err) {
  const code = err && Number(err.code);
  stopExaminerRouteWatch();
  examinerRouteSession = null;
  const messages = {
    1: 'Permiso de ubicación denegado. Activa el permiso y vuelve a intentarlo.',
    2: 'Ubicación no disponible en este momento. Comprueba que el GPS esté activado.',
    3: 'Se agotó el tiempo de espera del GPS. Vuelve a intentarlo.'
  };
  const message = messages[code] || 'No se pudo obtener la ubicación del examinador. Vuelve a intentarlo.';
  examinerRouteLive = { state: 'error', message };
  refreshExaminerRoutePanel();
  toast(message, 'error');
}

function startExaminerRoute(examinerId) {
  const examiner = examinerById(examinerId || ui.examinerView);
  if (!examiner) {
    toast('Elige o añade un examinador para grabar su ruta', 'error');
    return false;
  }
  const nativeGps = hasNativeGps();
  const geo = navigator.geolocation;
  if (!nativeGps && (!geo || typeof geo.watchPosition !== 'function')) {
    examinerRouteLive = { state: 'error', message: 'Este dispositivo o navegador no permite obtener la ubicación (GPS no disponible).' };
    refreshExaminerRoutePanel();
    toast('Este dispositivo no permite grabar la ruta GPS (ubicación no disponible)', 'error');
    return false;
  }
  if (examinerRouteSession) cancelExaminerRouteSession({ refresh: false });
  examinerRouteSession = {
    examinerId: examiner.id,
    route: { points: [], startedAt: Date.now(), endedAt: null }
  };
  examinerRouteLive = { state: 'recording', message: 'Grabando ruta GPS del examinador' };
  try {
    stopExaminerRoutePolling();
    if (nativeGps) {
      examinerRouteWatch = NATIVE_GPS_WATCH;
      if (window.AndroidGps.start() === false) throw new Error('El GPS nativo no está disponible');
    } else {
      examinerRouteWatch = geo.watchPosition(
        (position) => addExaminerRoutePoint(position),
        (err) => handleExaminerRouteError(err),
        ROUTE_GPS_OPTIONS
      );
      examinerRoutePollTimer = startRoutePolling((position) => addExaminerRoutePoint(position));
    }
  } catch (err) {
    examinerRouteWatch = null;
    stopExaminerRoutePolling();
    stopNativeGpsIfUnused();
    examinerRouteSession = null;
    examinerRouteLive = { state: 'error', message: 'No se pudo iniciar la grabación GPS del examinador. Revisa el permiso de ubicación.' };
    refreshExaminerRoutePanel();
    toast(examinerRouteLive.message, 'error');
    return false;
  }
  refreshExaminerRoutePanel();
  return true;
}

function finishExaminerRoute() {
  if (!examinerRouteSession) return;
  const session = examinerRouteSession;
  stopExaminerRouteWatch();
  examinerRouteSession = null;
  examinerRouteLive = { state: 'idle', message: '' };
  const route = sanitizeRoute(session.route);
  const examiner = examinerById(session.examinerId);
  let row = null;
  if (route && route.points.length && examiner) {
    row = {
      id: uid('exr'),
      examinerId: examiner.id,
      date: todayISO(),
      route,
      createdAt: new Date().toISOString()
    };
    state.examinerRoutes.push(row);
    if (!commitState(() => {
      state.examinerRoutes = state.examinerRoutes.filter((r) => r !== row);
      row = null;
    })) {
      /* row ya es null tras la reversión */
    }
  }
  if ($('#examiner-analytics')) paintExaminerAnalytics();
  else refreshExaminerRoutePanel();
  if (row) toast('Ruta del examinador guardada');
  else if (!route || !route.points.length) toast('No hay puntos GPS suficientes para guardar la ruta', 'error');
  else toast('No se pudo guardar la ruta GPS del examinador', 'error');
}

function cancelExaminerRouteSession(opts) {
  const options = opts || {};
  stopExaminerRouteWatch();
  examinerRouteSession = null;
  examinerRouteLive = { state: 'idle', message: '' };
  if (options.refresh !== false) refreshExaminerRoutePanel();
}

function examinerRoutePanelBodyHtml(examinerId) {
  const active = Boolean(examinerRouteSession && examinerRouteSession.examinerId === examinerId);
  const route = active && examinerRouteSession.route ? examinerRouteSession.route : null;
  const count = route && Array.isArray(route.points) ? route.points.length : 0;
  let status = '';
  let tone = '';
  if (active) {
    status = 'Grabando ruta GPS del examinador' + (count ? ' · ' + plural(count, 'punto', 'puntos') : '');
    tone = ' recording';
  } else if (examinerRouteLive.state === 'error' && examinerRouteLive.message) {
    status = examinerRouteLive.message;
    tone = ' error';
  }
  return '<div class="examiner-route-head">' +
    '<div><h3 class="mini-title">Ruta GPS del examinador</h3>' +
    '<p class="hint">Graba el recorrido GPS de este examinador sin crear una evaluación ni una simulación. Se guarda en su historial de rutas.</p></div>' +
    '<span class="route-status-badge' + tone + '" data-examiner-route-status>' + esc(status) + '</span>' +
    '</div>' +
    '<div class="route-actions">' +
    (active
      ? '<button type="button" class="btn primary sm" data-action="stop-examiner-route">' + icon('check') + 'Detener y guardar ruta</button>'
      : '<button type="button" class="btn soft sm" data-action="start-examiner-route">' + icon('route') + 'Grabar ruta GPS del examinador</button>') +
    '</div>';
}

function examinerRoutePanelHtml(examinerId) {
  return '<div class="examiner-route-panel" data-examiner-route-panel data-examiner-id="' + esc(examinerId) + '">' +
    examinerRoutePanelBodyHtml(examinerId) +
    '</div>';
}

function refreshExaminerRoutePanel() {
  const panel = $('[data-examiner-route-panel]');
  if (!panel) return;
  const examinerId = panel.dataset.examinerId || ui.examinerView;
  panel.innerHTML = examinerRoutePanelBodyHtml(examinerId);
}

function examinerRouteRowHtml(row) {
  const url = buildRouteGoogleUrl(row.route);
  const geo = buildRouteGeoUri(row.route);
  const startLabel = fmtRouteTime(row.route.startedAt);
  const endLabel = fmtRouteTime(row.route.endedAt);
  const timeText = (startLabel ? 'Inicio ' + startLabel : '') + (endLabel ? (startLabel ? ' · Fin ' : 'Fin ') + endLabel : '');
  return '<div class="examiner-route-row" data-examiner-route-id="' + esc(row.id) + '">' +
    '<div class="examiner-route-row-main"><strong>' + esc(formatRouteSummary(row.route)) + '</strong>' +
    (timeText ? '<span>' + esc(timeText) + '</span>' : '') +
    '</div>' +
    '<div class="route-actions">' +
    '<a class="btn soft sm" data-examiner-route-open href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + icon('mapPin') + 'Google Maps</a>' +
    '<a class="btn ghost sm" data-examiner-route-geo href="' + esc(geo) + '">' + icon('route') + 'Otra app de mapas</a>' +
    '<button type="button" class="btn ghost sm" data-action="copy-examiner-route-link" data-id="' + esc(row.id) + '">' + icon('copy') + 'Copiar enlace</button>' +
    '<button type="button" class="btn ghost sm" data-action="download-examiner-route-gpx" data-id="' + esc(row.id) + '">' + icon('download') + 'Descargar GPX</button>' +
    '<button type="button" class="btn ghost sm danger-text" data-action="delete-examiner-route" data-id="' + esc(row.id) + '">' + icon('trash') + 'Eliminar</button>' +
    '</div>' +
    '</div>';
}

function examinerRoutesHistoryHtml(examinerId) {
  const rows = state.examinerRoutes
    .filter((row) => row && row.examinerId === examinerId && row.route)
    .slice()
    .sort((a, b) => {
      const byDate = String(b.date || '').localeCompare(String(a.date || ''));
      if (byDate) return byDate;
      const byCreated = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      if (byCreated) return byCreated;
      return (Number(b.route && b.route.startedAt) || 0) - (Number(a.route && a.route.startedAt) || 0);
    });
  const groups = [];
  rows.forEach((row) => {
    const date = String(row.date || '');
    let group = groups.length ? groups[groups.length - 1] : null;
    if (!group || group.date !== date) {
      group = { date, rows: [] };
      groups.push(group);
    }
    group.rows.push(row);
  });
  const body = groups.length
    ? groups.map((group) =>
        '<div class="examiner-route-group" data-examiner-route-date="' + esc(group.date) + '">' +
        '<div class="examiner-route-date-head"><strong>' + esc(fmtRelativeOrDate(group.date)) + '</strong><span>' + esc(plural(group.rows.length, 'ruta', 'rutas')) + '</span></div>' +
        group.rows.map(examinerRouteRowHtml).join('') +
        '</div>'
      ).join('')
    : '<p class="examiner-routes-empty">Todavía no hay rutas GPS grabadas para este examinador.</p>';
  return '<details class="examiner-routes-history" data-examiner-routes>' +
    '<summary>' + icon('route') + '<span>Historial de rutas</span>' +
    '<span class="route-history-count">' + (rows.length ? esc(plural(rows.length, 'ruta', 'rutas')) : 'Sin rutas') + '</span>' +
    '<span class="route-history-chev" aria-hidden="true">' + icon('chevronDown') + '</span>' +
    '</summary>' +
    '<div class="examiner-routes-body">' + body + '</div>' +
    '</details>';
}

function placeNamesFor(evaluation) {
  if (!evaluation || !Array.isArray(evaluation.placeIds)) return [];
  return evaluation.placeIds.map((id) => placeById(id)).filter(Boolean).map((p) => p.name);
}

function studentPlaceStats(studentId) {
  const counts = new Map();
  evaluationsFor(studentId).forEach((e) => {
    const seen = new Set(Array.isArray(e.placeIds) ? e.placeIds : []);
    seen.forEach((pid) => counts.set(pid, (counts.get(pid) || 0) + 1));
  });
  return state.places
    .map((place) => ({ place, count: counts.get(place.id) || 0 }))
    .sort((a, b) => a.count - b.count || a.place.name.localeCompare(b.place.name, 'es'));
}

function activeStudents() {
  return state.students.filter((s) => !s.archived);
}

function activeEvaluations() {
  const ids = new Set(activeStudents().map((s) => s.id));
  return state.evaluations.filter((e) => ids.has(e.studentId));
}

function evaluationsFor(studentId) {
  return state.evaluations
    .filter((e) => e.studentId === studentId)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
}

function sortedEvaluations() {
  return activeEvaluations().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
}

function simulationById(id) {
  return state.simulations.find((e) => e.id === id) || null;
}

function simulationsFor(studentId) {
  return state.simulations
    .filter((e) => e.studentId === studentId)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
}

function sortedSimulations() {
  return state.simulations
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
}

