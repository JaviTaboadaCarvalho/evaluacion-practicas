/* ------------- Revisión de rutas de examen (mapa OSM) ------------- */

const AUTONOMOUS_MS = 10 * 60000;
const REVIEW_W = 360;
const REVIEW_H = 320;
const OSM_TILE_HOST = 'https://tile.openstreetmap.org/';

let routeReview = null;

function timedRoutePoints(route) {
  return cleanRoutePoints(routePointsOf(route)).filter((p) => p.t !== null && p.t !== undefined);
}

/** Inicio del examen y fin de la conducción autónoma; si no se han corregido, se estiman. */
function examMarks(row) {
  const points = timedRoutePoints(row.route);
  if (!points.length) return null;
  const first = points[0].t;
  const last = points[points.length - 1].t;
  const clamp = (value) => Math.min(last, Math.max(first, value));
  const startT = row.startT ? clamp(row.startT) : first;
  const estimated = !row.cutT;
  const cutT = Math.max(startT, clamp(estimated ? startT + AUTONOMOUS_MS : row.cutT));
  return { points, first, last, startT, cutT, estimated };
}

function pendingExamRoutes() {
  return state.examinerRoutes
    .filter((row) => row && row.route && !row.reviewedAt)
    .slice()
    .sort((a, b) => (Number(a.route.startedAt) || 0) - (Number(b.route.startedAt) || 0));
}

function routeRowLabel(row) {
  const examiner = examinerById(row.examinerId);
  return [fmtRouteTime(row.route.startedAt), examiner ? examiner.name : '', row.studentName || ''].filter(Boolean).join(' · ');
}

/** Rutas revisadas para analizarlas fuera. Sin alumnos ni nombres de examinadores. */
function examRoutesPayload() {
  const routes = [];
  state.examinerRoutes.forEach((row) => {
    if (!row || !row.route || !row.reviewedAt) return;
    const marks = examMarks(row);
    if (!marks || marks.points.length < 2) return;
    routes.push({
      id: row.id,
      examiner: row.examinerId,
      date: row.date,
      startT: marks.startT,
      cutT: marks.cutT,
      cutEstimated: marks.estimated,
      destination: row.destination || '',
      points: marks.points.map((p) => [p.lat, p.lng, p.t, p.acc])
    });
  });
  return { app: 'evaluacion-practicas', type: 'rutas-examen', format: 1, routes };
}

function exportExamRoutes() {
  const payload = examRoutesPayload();
  if (!payload.routes.length) {
    toast('No hay rutas revisadas para exportar', 'error');
    return;
  }
  const saved = downloadFile('rutas-examen-' + todayISO() + '.json', JSON.stringify(payload), 'application/json');
  if (!(saved && hasNativeFileSave())) toast(plural(payload.routes.length, 'ruta exportada', 'rutas exportadas'));
}

function exportRoutesPanelHtml() {
  const count = examRoutesPayload().routes.length;
  if (!count) return '';
  return '<section class="panel" id="export-routes">' +
    sectionHead('Exportar rutas', '', '', plural(count, 'ruta revisada', 'rutas revisadas')) +
    '<div class="btn-row"><button type="button" class="btn ghost" data-action="export-exam-routes">Exportar rutas</button></div>' +
    '<p class="hint">Incluye recorrido, horas, fin de la autónoma y destino. No lleva nombres de alumnos ni de examinadores.</p></section>';
}

function pendingRoutesPanelHtml() {
  const rows = pendingExamRoutes();
  if (!rows.length) return '';
  return '<section class="panel" id="pending-routes">' +
    sectionHead('Rutas pendientes de revisar', '', '', plural(rows.length, 'ruta', 'rutas') + ' sin ajustar') +
    '<div class="review-list">' + rows.map((row) =>
      '<div class="review-row"><span><strong>' + esc(routeRowLabel(row)) + '</strong><small>' + esc(fmtDate(row.date, 'full')) + '</small></span>' +
      '<button type="button" class="btn soft sm" data-action="adjust-route" data-id="' + esc(row.id) + '">Revisar</button></div>'
    ).join('') + '</div></section>';
}

/* ---- Mapa ---- */

function mercator(point, zoom) {
  const size = 256 * Math.pow(2, zoom);
  const sin = Math.sin(Math.max(-85, Math.min(85, point.lat)) * Math.PI / 180);
  return {
    x: (point.lng + 180) / 360 * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size
  };
}

function reviewFitZoom(points) {
  for (let zoom = 17; zoom > 2; zoom -= 1) {
    const xy = points.map((p) => mercator(p, zoom));
    const xs = xy.map((p) => p.x);
    const ys = xy.map((p) => p.y);
    if (Math.max.apply(null, xs) - Math.min.apply(null, xs) <= REVIEW_W - 40 &&
        Math.max.apply(null, ys) - Math.min.apply(null, ys) <= REVIEW_H - 40) return zoom;
  }
  return 2;
}

function pointAtTime(points, t) {
  return points.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best), points[0]);
}

function reviewView() {
  const review = routeReview;
  const zoom = Math.max(2, Math.min(19, review.fitZoom + review.zoomStep));
  let center;
  if (review.zoomStep > 0) {
    /* Al acercar, el mapa se centra en la marca que se está moviendo. */
    center = mercator(pointAtTime(review.points, review.target === 'start' ? review.startT : review.cutT), zoom);
  } else {
    const xy = review.points.map((p) => mercator(p, zoom));
    const xs = xy.map((p) => p.x);
    const ys = xy.map((p) => p.y);
    center = {
      x: (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2,
      y: (Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2
    };
  }
  return { zoom, left: center.x - REVIEW_W / 2, top: center.y - REVIEW_H / 2 };
}

function reviewMapSvg() {
  const review = routeReview;
  const view = reviewView();
  const count = Math.pow(2, view.zoom);
  const project = (p) => {
    const xy = mercator(p, view.zoom);
    return { x: xy.x - view.left, y: xy.y - view.top };
  };
  let tiles = '';
  for (let tx = Math.floor(view.left / 256); tx <= Math.floor((view.left + REVIEW_W) / 256); tx += 1) {
    for (let ty = Math.floor(view.top / 256); ty <= Math.floor((view.top + REVIEW_H) / 256); ty += 1) {
      if (tx < 0 || ty < 0 || tx >= count || ty >= count) continue;
      tiles += '<image href="' + OSM_TILE_HOST + view.zoom + '/' + tx + '/' + ty + '.png" x="' + (tx * 256 - view.left).toFixed(1) +
        '" y="' + (ty * 256 - view.top).toFixed(1) + '" width="256" height="256"/>';
    }
  }
  const line = (from, to, cls) => {
    const part = review.points.filter((p) => p.t >= from && p.t <= to);
    if (part.length < 2) return '';
    return '<polyline class="review-line ' + cls + '" points="' + part.map((p) => {
      const xy = project(p);
      return xy.x.toFixed(1) + ',' + xy.y.toFixed(1);
    }).join(' ') + '"/>';
  };
  const mark = (t, cls) => {
    const xy = project(pointAtTime(review.points, t));
    return '<circle class="review-mark ' + cls + '" cx="' + xy.x.toFixed(1) + '" cy="' + xy.y.toFixed(1) + '" r="8"/>';
  };
  return '<svg class="review-map" viewBox="0 0 ' + REVIEW_W + ' ' + REVIEW_H + '" role="img" aria-label="Recorrido sobre el mapa">' +
    tiles +
    line(review.first, review.startT, 'before') +
    line(review.startT, review.cutT, 'auto') +
    line(review.cutT, review.last, 'guided') +
    mark(review.startT, 'start') + mark(review.cutT, 'cut') +
    '<text class="review-credit" x="' + (REVIEW_W - 4) + '" y="' + (REVIEW_H - 5) + '" text-anchor="end">© OpenStreetMap</text>' +
    '</svg>';
}

function reviewTimeLabel(t) {
  return new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function paintRouteReviewMap() {
  if (!routeReview) return;
  const wrap = $('#review-map-wrap');
  if (!wrap) return;
  wrap.innerHTML = reviewMapSvg();
  const t = routeReview.target === 'start' ? routeReview.startT : routeReview.cutT;
  const slider = $('#review-slider');
  if (slider) slider.value = String(Math.round((t - routeReview.first) / 1000));
  const label = $('#review-times');
  if (label) {
    const minutes = Math.round((routeReview.cutT - routeReview.startT) / 60000);
    label.textContent = 'Inicio ' + reviewTimeLabel(routeReview.startT) + ' · Fin autónoma ' + reviewTimeLabel(routeReview.cutT) +
      ' (' + minutes + ' min' + (routeReview.estimated ? ', estimado' : '') + ')';
  }
  $$('[data-review-target]').forEach((btn) => {
    const on = btn.dataset.reviewTarget === routeReview.target;
    btn.classList.toggle('primary', on);
    btn.classList.toggle('ghost', !on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function setReviewMark(t) {
  const review = routeReview;
  if (!review) return;
  const value = pointAtTime(review.points, t).t;
  if (review.target === 'start') {
    review.startT = value;
    review.startMoved = true;
    /* Mientras el corte sea estimado, sigue a diez minutos del inicio. */
    if (review.estimated) review.cutT = pointAtTime(review.points, Math.min(review.last, value + AUTONOMOUS_MS)).t;
    if (review.cutT < value) review.cutT = value;
  } else {
    review.cutT = Math.max(review.startT, value);
    review.estimated = false;
  }
  paintRouteReviewMap();
}

function openRouteReview(id) {
  const row = state.examinerRoutes.find((r) => r && r.id === id);
  if (!row) return;
  const marks = examMarks(row);
  if (!marks || marks.points.length < 2) {
    toast('Esta ruta no tiene suficientes puntos con hora para ajustarla', 'error');
    return;
  }
  routeReview = Object.assign({ id, target: 'cut', zoomStep: 0, startMoved: Boolean(row.startT) }, marks);
  routeReview.fitZoom = reviewFitZoom(marks.points);
  const names = state.students.map((s) => '<option value="' + esc(s.name) + '"></option>').join('');
  openModal(
    '<div class="modal-head"><h2>' + esc(routeRowLabel(row)) + '</h2>' +
    '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x') + '</button></div>' +
    '<div class="review-legend"><span class="auto">Autónoma</span><span class="guided">Guiada</span></div>' +
    '<div id="review-map-wrap"></div>' +
    '<p class="hint" id="review-times"></p>' +
    '<div class="btn-row"><button type="button" class="btn sm" data-review-target="start">Mover inicio</button>' +
    '<button type="button" class="btn sm" data-review-target="cut">Mover fin de autónoma</button></div>' +
    '<input type="range" id="review-slider" class="review-slider" min="0" max="' + Math.round((marks.last - marks.first) / 1000) + '" step="5" aria-label="Momento del recorrido">' +
    '<div class="btn-row"><button type="button" class="btn ghost sm" data-review-nudge="-15">−15 s</button>' +
    '<button type="button" class="btn ghost sm" data-review-nudge="15">+15 s</button>' +
    '<button type="button" class="btn ghost sm" data-review-zoom="-1" aria-label="Alejar">Alejar</button>' +
    '<button type="button" class="btn ghost sm" data-review-zoom="1" aria-label="Acercar">Acercar</button></div>' +
    '<label class="field"><span>Destino de la conducción autónoma</span><input type="text" id="review-destination" maxlength="200" value="' + esc(row.destination || '') + '" placeholder="Ej. Estación de tren"></label>' +
    '<label class="field"><span>Alumno (opcional)</span><input type="text" id="review-student" maxlength="120" list="review-students" value="' + esc(row.studentName || '') + '"><datalist id="review-students">' + names + '</datalist></label>' +
    '<div class="modal-actions"><button type="button" class="btn ghost" data-review-save="close">Guardar</button>' +
    '<button type="button" class="btn primary" data-review-save="next">Guardar y siguiente</button></div>' +
    '<p class="hint">Puedes tocar el recorrido para colocar la marca. El mapa necesita conexión. La ruta original no se modifica.</p>',
    { label: 'Revisar ruta de examen' }
  );
  paintRouteReviewMap();
}

function saveRouteReview(goNext) {
  const review = routeReview;
  if (!review) return;
  const row = state.examinerRoutes.find((r) => r && r.id === review.id);
  if (!row) return;
  const previous = Object.assign({}, row);
  row.startT = review.startMoved ? review.startT : null;
  row.cutT = review.estimated ? null : review.cutT;
  row.destination = String(($('#review-destination') || {}).value || '').trim().slice(0, 200);
  row.studentName = String(($('#review-student') || {}).value || '').trim().slice(0, 120);
  row.reviewedAt = new Date().toISOString();
  if (!commitState(() => { Object.assign(row, previous); })) return;
  const next = goNext ? pendingExamRoutes()[0] : null;
  routeReview = null;
  if ($('#examiner-analytics')) {
    paintExaminerAnalytics();
  }
  if (next) {
    openRouteReview(next.id);
    toast('Ruta guardada');
  } else {
    closeModal(false);
    toast(goNext ? 'Ruta guardada. No quedan pendientes' : 'Ruta guardada');
  }
}

document.addEventListener('click', (event) => {
  if (!routeReview || !$('#review-map-wrap')) return;
  const target = event.target.closest('[data-review-target], [data-review-nudge], [data-review-zoom], [data-review-save], .review-map');
  if (!target) return;
  event.preventDefault();
  if (target.dataset.reviewTarget) {
    routeReview.target = target.dataset.reviewTarget;
    paintRouteReviewMap();
  } else if (target.dataset.reviewNudge) {
    /* Avanza al menos un punto aunque estén separados más de 15 s. */
    const step = Number(target.dataset.reviewNudge);
    const t = routeReview.target === 'start' ? routeReview.startT : routeReview.cutT;
    const points = routeReview.points;
    const found = step > 0
      ? points.find((p) => p.t >= t + step * 1000) || points[points.length - 1]
      : points.slice().reverse().find((p) => p.t <= t + step * 1000) || points[0];
    setReviewMark(found.t);
  } else if (target.dataset.reviewZoom) {
    routeReview.zoomStep = Math.max(-2, Math.min(4, routeReview.zoomStep + Number(target.dataset.reviewZoom)));
    paintRouteReviewMap();
  } else if (target.dataset.reviewSave) {
    saveRouteReview(target.dataset.reviewSave === 'next');
  } else {
    const box = target.getBoundingClientRect();
    const view = reviewView();
    const x = (event.clientX - box.left) / box.width * REVIEW_W;
    const y = (event.clientY - box.top) / box.height * REVIEW_H;
    let best = null;
    let bestDistance = 30;
    routeReview.points.forEach((p) => {
      const xy = mercator(p, view.zoom);
      const distance = Math.hypot(xy.x - view.left - x, xy.y - view.top - y);
      if (distance < bestDistance) { best = p; bestDistance = distance; }
    });
    if (best) setReviewMark(best.t);
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'review-slider' && routeReview) {
    setReviewMark(routeReview.first + Number(event.target.value) * 1000);
  } else if (event.target.id === 'next-exam-student') {
    nextExamStudent = event.target.value;
    if (examinerRouteSession) {
      examinerRouteSession.studentName = nextExamStudent;
      storeExaminerSession();
    }
  }
});

/* Sin conexión, una tesela que no carga se quita para que no tape el recorrido. */
document.addEventListener('error', (event) => {
  const el = event.target;
  if (el && el.closest && el.closest('.review-map')) el.remove();
}, true);
