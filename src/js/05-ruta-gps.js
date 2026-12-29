/* ------------------------- Ruta GPS --------------------------- */

function cloneRoute(route) {
  if (!route || !Array.isArray(route.points) || !route.points.length) return null;
  return {
    points: route.points.map((p) => Object.assign({}, p)),
    startedAt: route.startedAt,
    endedAt: route.endedAt
  };
}

function routePointsOf(route) {
  return route && Array.isArray(route.points) ? route.points : [];
}

function formatRouteCoord(point) {
  return point.lat.toFixed(6) + ',' + point.lng.toFixed(6);
}

function routeDistanceM(points) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadius = 6371000;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng) || !Number.isFinite(b.lat) || !Number.isFinite(b.lng)) continue;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const h = Math.pow(Math.sin(dLat / 2), 2) +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.pow(Math.sin(dLng / 2), 2);
    total += 2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  return total;
}

function routePointAccuracyOk(point) {
  if (!point) return false;
  if (point.acc === null || point.acc === undefined || point.acc === '') return false;
  const acc = Number(point.acc);
  return Number.isFinite(acc) && acc >= 0 && acc <= ROUTE_MAX_ACCURACY_M;
}

function shouldAppendRoutePoint(points, point) {
  if (!point) return false;
  const lat = Number(point.lat);
  const lng = Number(point.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return false;
  if (!routePointAccuracyOk(point)) return false;
  if (!Array.isArray(points) || !points.length) return true;
  const last = points[points.length - 1];
  if (!last) return true;
  const lastLat = Number(last.lat);
  const lastLng = Number(last.lng);
  if (!Number.isFinite(lastLat) || !Number.isFinite(lastLng)) return true;
  const hasLastT = last.t !== null && last.t !== undefined && Number.isFinite(Number(last.t));
  const hasNextT = point.t !== null && point.t !== undefined && Number.isFinite(Number(point.t));
  const lastT = Number(last.t);
  const nextT = Number(point.t);
  if (hasLastT && hasNextT && nextT <= lastT) return false;
  const moved = routeDistanceM([
    { lat: lastLat, lng: lastLng },
    { lat, lng }
  ]);
  /* Exige al menos 10 m de desplazamiento real: el jitter submétrico no se acumula. */
  if (moved < ROUTE_MIN_POINT_DISTANCE_M) return false;
  if (hasLastT && hasNextT) {
    const speed = moved / ((nextT - lastT) / 1000);
    if (speed > ROUTE_MAX_SPEED_MPS) return false;
  }
  return true;
}

function formatRouteDistance(meters) {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters >= 1000) return (meters / 1000).toFixed(1).replace('.', ',') + ' km';
  return Math.round(meters) + ' m';
}

function formatRouteSummary(route) {
  const points = cleanRoutePoints(routePointsOf(route));
  if (!points.length) return 'Sin puntos GPS';
  return points.length + ' ' + (points.length === 1 ? 'punto' : 'puntos') + ' · ' + formatRouteDistance(routeDistanceM(points));
}

function cleanRoutePoints(points) {
  const clean = [];
  if (!Array.isArray(points)) return clean;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    if (!p) continue;
    const lat = Number(p.lat);
    const lng = Number(p.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    if (!routePointAccuracyOk(p)) continue;
    const t = Number(p.t);
    const hasT = p.t !== null && p.t !== undefined && Number.isFinite(t) && t > 0;
    const point = { lat, lng, acc: Number(p.acc), t: hasT ? Math.round(t) : null };
    const last = clean.length ? clean[clean.length - 1] : null;
    if (last) {
      const moved = routeDistanceM([last, point]);
      if (moved < ROUTE_MIN_POINT_DISTANCE_M) continue;
      if (last.t !== null && point.t !== null) {
        if (point.t <= last.t) continue;
        const speed = moved / ((point.t - last.t) / 1000);
        if (speed > ROUTE_MAX_SPEED_MPS) continue;
      }
    }
    clean.push(point);
  }
  return clean;
}

function pickRouteWaypoints(points, max) {
  const limit = Math.max(0, Math.floor(Number(max) || 0));
  const clean = cleanRoutePoints(points);
  if (!limit || clean.length < 3) return [];
  const cumulative = [0];
  for (let i = 1; i < clean.length; i += 1) {
    cumulative.push(cumulative[i - 1] + routeDistanceM([clean[i - 1], clean[i]]));
  }
  const total = cumulative[cumulative.length - 1];
  if (!(total > 0)) return [];
  const intermediateCount = clean.length - 2;
  if (intermediateCount <= limit) {
    const seen = new Set();
    const all = [];
    for (let i = 1; i < clean.length - 1; i += 1) {
      const coord = formatRouteCoord(clean[i]);
      if (seen.has(coord)) continue;
      seen.add(coord);
      all.push(coord);
    }
    return all;
  }
  /* Reparte los waypoints por distancia recorrida para que Google Maps no corte el trazado. */
  const picked = [];
  const usedIdx = new Set();
  const usedCoords = new Set();
  for (let k = 1; k <= limit; k += 1) {
    const target = (total * k) / (limit + 1);
    let bestIdx = -1;
    let bestDiff = Infinity;
    for (let i = 1; i < clean.length - 1; i += 1) {
      if (usedIdx.has(i)) continue;
      const diff = Math.abs(cumulative[i] - target);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    usedIdx.add(bestIdx);
    const coord = formatRouteCoord(clean[bestIdx]);
    if (usedCoords.has(coord)) continue;
    usedCoords.add(coord);
    picked.push({ idx: bestIdx, coord });
  }
  picked.sort((a, b) => a.idx - b.idx);
  return picked.map((item) => item.coord);
}

function buildRouteGoogleUrl(route) {
  const points = cleanRoutePoints(routePointsOf(route));
  if (!points.length) return '';
  const origin = formatRouteCoord(points[0]);
  const destination = formatRouteCoord(points[points.length - 1]);
  let url = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + encodeURIComponent(origin) + '&destination=' + encodeURIComponent(destination);
  const waypoints = pickRouteWaypoints(points, ROUTE_MAX_WAYPOINTS);
  if (waypoints.length) url += '&waypoints=' + encodeURIComponent(waypoints.join('|'));
  return url;
}

function sampleRoutePointsForLink(points, max) {
  const limit = Math.max(0, Math.floor(Number(max) || 0));
  if (!Array.isArray(points) || !points.length || !limit) return [];
  if (points.length <= limit) return points.slice();
  if (limit === 1) return [points[0]];
  const cumulative = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumulative.push(cumulative[i - 1] + routeDistanceM([points[i - 1], points[i]]));
  }
  const total = cumulative[cumulative.length - 1];
  if (!(total > 0)) {
    const step = (points.length - 1) / (limit - 1);
    const fallback = [];
    for (let k = 0; k < limit; k += 1) fallback.push(points[Math.round(k * step)]);
    return fallback;
  }
  /* Reparte la muestra por distancia recorrida y conserva siempre inicio y fin. */
  const pickedIdx = [0];
  let cursor = 1;
  for (let k = 1; k < limit - 1; k += 1) {
    const target = (total * k) / (limit - 1);
    const maxIdx = points.length - 1 - (limit - 1 - k);
    while (cursor < maxIdx && Math.abs(cumulative[cursor + 1] - target) < Math.abs(cumulative[cursor] - target)) {
      cursor += 1;
    }
    pickedIdx.push(cursor);
    cursor += 1;
  }
  pickedIdx.push(points.length - 1);
  return pickedIdx.map((idx) => points[idx]);
}

function buildRouteGpxNoTime(points) {
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<gpx version="1.1" creator="Evaluación Prácticas" xmlns="http://www.topografix.com/GPX/1/1">\n' +
    '<trk><name>Ruta GPS · Evaluación Prácticas</name><trkseg>\n';
  points.forEach((p) => {
    xml += '<trkpt lat="' + Number(p.lat).toFixed(6) + '" lon="' + Number(p.lng).toFixed(6) + '"/>\n';
  });
  xml += '</trkseg></trk>\n</gpx>\n';
  return xml;
}

function buildRouteGpxStudioUrl(route) {
  const points = sampleRoutePointsForLink(cleanRoutePoints(routePointsOf(route)), ROUTE_GPXSTUDIO_MAX_POINTS);
  if (!points.length) return '';
  const dataUrl = 'data:application/gpx+xml;base64,' + utf8ToBase64(buildRouteGpxNoTime(points));
  return 'https://gpx.studio/app?files=' + encodeURIComponent(JSON.stringify([dataUrl]));
}

function routeLinkHtml(url, attr, cls, ic, label) {
  if (!url) return '<button type="button" class="' + cls + '" ' + attr + ' disabled>' + icon(ic) + label + '</button>';
  return '<a class="' + cls + '" ' + attr + ' data-external-link href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + icon(ic) + label + '</a>';
}

/* Los dos visores externos: gpx.studio (recorrido real) y Google Maps (aproximación). */
/* Generar el GPX de cada ruta en cada repintado es caro: se recuerda el resultado. */
const routeLinkCache = new Map();

function routeUrls(route) {
  if (!route) return { studio: '', google: '' };
  const points = routePointsOf(route);
  const key = points.length ? JSON.stringify([points.length, route.startedAt, points[0], points[points.length - 1]]) : '';
  let urls = routeLinkCache.get(key);
  if (!urls) {
    urls = { studio: buildRouteGpxStudioUrl(route), google: buildRouteGoogleUrl(route) };
    if (routeLinkCache.size > 200) routeLinkCache.clear();
    if (key) routeLinkCache.set(key, urls);
  }
  return urls;
}

function routeLinksHtml(route, cls) {
  const className = cls || 'btn soft sm';
  return routeLinkHtml(routeUrls(route).studio, 'data-route-gpxstudio', className, 'route', 'Abrir en gpx.studio') +
    routeLinkHtml(routeUrls(route).google, 'data-route-google', className, 'mapPin', 'Abrir en Google Maps (aprox.)');
}

/* Barra única de 4 botones, compartida por evaluaciones y examinadores. */
function routeControlsHtml(options) {
  const recording = Boolean(options.recording);
  return '<div class="route-actions route-controls">' +
    '<button type="button" class="btn primary sm" data-action="' + options.startAction + '"' + (recording ? ' disabled' : '') + '>' + icon('route') + 'Iniciar grabación</button>' +
    '<button type="button" class="btn soft sm" data-action="' + options.stopAction + '"' + (recording ? '' : ' disabled') + '>' + icon('check') + 'Parar grabación</button>' +
    routeLinksHtml(options.linkRoute) +
    '</div>';
}

const ROUTE_LINKS_HINT = 'gpx.studio muestra el recorrido real (simplificado si supera 900 puntos). Google Maps es solo una aproximación: recalcula por carretera con un máximo de 10 puntos. Ambos necesitan conexión.';

/* En Android los enlaces se abren por el puente nativo; en la web, con el enlace normal. */
function openExternalLink(link, event) {
  const app = window.AndroidApp;
  if (!link || !app || typeof app.openUrl !== 'function') return false;
  event.preventDefault();
  if (app.openUrl(link.getAttribute('href')) === false) toast('No se pudo abrir el enlace', 'error');
  return true;
}

function buildRouteSvg(route) {
  const points = cleanRoutePoints(routePointsOf(route));
  const width = 320;
  const height = 220;
  const pad = 24;
  const head = '<svg viewBox="0 0 ' + width + ' ' + height + '" class="route-map" role="img" aria-label="Recorrido real">';
  if (!points.length) {
    return head + '<text x="' + (width / 2) + '" y="' + (height / 2) + '" text-anchor="middle" class="route-map-empty">Sin puntos GPS</text></svg>';
  }
  if (points.length === 1) {
    return head +
      '<circle class="route-map-start" cx="' + (width / 2) + '" cy="' + (height / 2) + '" r="6"/>' +
      '<circle class="route-map-end" cx="' + (width / 2) + '" cy="' + (height / 2) + '" r="2.5"/>' +
      '</svg>';
  }
  const avgLatRad = (points.reduce((sum, p) => sum + p.lat, 0) / points.length) * Math.PI / 180;
  const cosLat = Math.cos(avgLatRad);
  const projected = points.map((p) => ({ x: p.lng * cosLat, y: -p.lat }));
  const xs = projected.map((p) => p.x);
  const ys = projected.map((p) => p.y);
  const minX = Math.min.apply(null, xs);
  const maxX = Math.max.apply(null, xs);
  const minY = Math.min.apply(null, ys);
  const maxY = Math.max.apply(null, ys);
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  let scale = 1;
  if (spanX > 0 && spanY > 0) scale = Math.min(innerW / spanX, innerH / spanY);
  else if (spanX > 0) scale = innerW / spanX;
  else if (spanY > 0) scale = innerH / spanY;
  const offsetX = (width - spanX * scale) / 2 - minX * scale;
  const offsetY = (height - spanY * scale) / 2 - minY * scale;
  const coords = projected.map((p) => {
    const x = Math.round((p.x * scale + offsetX) * 10) / 10;
    const y = Math.round((p.y * scale + offsetY) * 10) / 10;
    return x.toFixed(1) + ',' + y.toFixed(1);
  });
  const first = coords[0].split(',');
  const last = coords[coords.length - 1].split(',');
  return head +
    '<path class="route-map-line" d="M' + coords.join(' L') + '"/>' +
    '<circle class="route-map-start" cx="' + first[0] + '" cy="' + first[1] + '" r="5"/>' +
    '<circle class="route-map-end" cx="' + last[0] + '" cy="' + last[1] + '" r="5"/>' +
    '</svg>';
}

const ROUTE_GPS_OPTIONS = { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 };
const MAX_ROUTE_TIMESTAMP_MS = 8640000000000000;

function validRouteTimestamp(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= MAX_ROUTE_TIMESTAMP_MS ? Math.round(n) : null;
}

function startRoutePolling(onPosition) {
  const geo = navigator.geolocation;
  if (!geo || typeof geo.getCurrentPosition !== 'function') return null;
  let pending = false;
  return setInterval(() => {
    if (pending) return;
    pending = true;
    try {
      geo.getCurrentPosition(
        (position) => {
          pending = false;
          onPosition(position);
        },
        () => {
          pending = false;
        },
        ROUTE_GPS_OPTIONS
      );
    } catch (err) {
      pending = false;
    }
  }, ROUTE_MIN_POINT_INTERVAL_MS);
}

function stopRoutePolling() {
  if (routePollTimer !== null && routePollTimer !== undefined) {
    clearInterval(routePollTimer);
    routePollTimer = null;
  }
}

function buildRouteGpx(route) {
  const points = routePointsOf(route).map(sanitizeRoutePoint).filter(Boolean);
  const routeStart = validRouteTimestamp(route && route.startedAt);
  const routeEnd = validRouteTimestamp(route && route.endedAt);
  const firstPointTime = points.reduce((found, p) => (found !== null ? found : validRouteTimestamp(p.t)), null);
  const baseTime = firstPointTime !== null ? firstPointTime : (routeStart !== null ? routeStart : (routeEnd !== null ? routeEnd : Date.now()));
  let lastTime = baseTime;
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<gpx version="1.1" creator="Evaluación Prácticas" xmlns="http://www.topografix.com/GPX/1/1">\n' +
    '<trk><name>Ruta GPS · Evaluación Prácticas</name><trkseg>\n';
  points.forEach((p, index) => {
    let time = validRouteTimestamp(p.t);
    if (time === null) time = index === 0 ? baseTime : lastTime + ROUTE_MIN_POINT_INTERVAL_MS;
    if (time > MAX_ROUTE_TIMESTAMP_MS) time = MAX_ROUTE_TIMESTAMP_MS;
    lastTime = time;
    xml += '<trkpt lat="' + Number(p.lat).toFixed(6) + '" lon="' + Number(p.lng).toFixed(6) + '">';
    xml += '<time>' + new Date(time).toISOString() + '</time>';
    xml += '</trkpt>\n';
  });
  xml += '</trkseg></trk>\n</gpx>\n';
  return xml;
}

function fmtRouteTime(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '';
  try {
    return new Date(n).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  } catch (err) {
    return '';
  }
}

function routeStatusHtml() {
  if (!routeLive || !routeLive.message) return '';
  const tone = routeLive.state === 'recording' || routeLive.state === 'starting' ? 'recording' : routeLive.state === 'error' ? 'error' : routeLive.state === 'paused' ? 'paused' : '';
  const ic = routeLive.state === 'error' ? 'alert' : 'route';
  return '<div class="route-status-badge ' + tone + '">' + icon(ic) + '<span>' + esc(routeLive.message) + '</span></div>';
}

function routeTimeText(route) {
  const start = fmtRouteTime(route && route.startedAt);
  const end = fmtRouteTime(route && route.endedAt);
  if (!start) return end ? 'Fin ' + end : '';
  return 'Inicio ' + start + (end ? ' · Fin ' + end : ' · En curso');
}

function routeTraceHtml(route) {
  if (!cleanRoutePoints(routePointsOf(route)).length) return '';
  const timeText = routeTimeText(route);
  return '<div class="route-summary">' +
    '<div class="route-summary-main"><strong>' + esc(formatRouteSummary(route)) + '</strong>' +
    (timeText ? '<span>' + esc(timeText) + '</span>' : '') +
    '</div></div>' +
    buildRouteSvg(route);
}

function routePanelHtml() {
  if (!draft) return '';
  const route = draft.route;
  return routeTraceHtml(route) +
    routeControlsHtml({
      recording: routeWatch !== null && routeWatch !== undefined,
      startAction: 'start-route',
      stopAction: 'stop-route',
      linkRoute: route
    }) +
    '<p class="hint route-hint">' + ROUTE_LINKS_HINT + '</p>';
}

function refreshRoutePanel() {
  const status = $('[data-route-status]');
  if (status) status.innerHTML = routeStatusHtml();
  const panel = $('[data-route-panel]');
  if (panel) panel.innerHTML = routePanelHtml();
}

function addRoutePoint(position) {
  if (!draft || !draft.route || !position || !position.coords) return;
  const route = draft.route;
  if (route.enabled !== true) return;
  if (!Array.isArray(route.points)) route.points = [];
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
  route.enabled = true;
  route.endedAt = null;
  draftDirty = true;
  if (typeof persistDrafts === 'function') persistDrafts();
  routeLive = { state: 'recording', message: 'Grabando ruta GPS en segundo plano' };
  refreshRoutePanel();
}

function hasNativeGps() {
  return Boolean(window.AndroidGps && typeof window.AndroidGps.start === 'function' && typeof window.AndroidGps.stop === 'function');
}

function stopNativeGpsIfUnused() {
  if (routeWatch === NATIVE_GPS_WATCH || examinerRouteWatch === NATIVE_GPS_WATCH) return;
  if (!window.AndroidGps || typeof window.AndroidGps.stop !== 'function') return;
  try {
    window.AndroidGps.stop();
  } catch (err) {
    /* El servicio nativo ya no está activo. */
  }
}

function nativeGpsPosition(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const lat = Number(payload.latitude);
  const lng = Number(payload.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const acc = Number(payload.accuracy);
  const timestamp = Number(payload.timestamp);
  return {
    coords: {
      latitude: lat,
      longitude: lng,
      accuracy: Number.isFinite(acc) && acc >= 0 ? acc : null
    },
    timestamp: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : Date.now()
  };
}

/* Contrato con el puente nativo Android: no cambiar estos nombres. */
window.rumboGpsUpdate = function (payload) {
  const position = nativeGpsPosition(payload);
  if (!position) return;
  if (routeWatch === NATIVE_GPS_WATCH) addRoutePoint(position);
  if (examinerRouteWatch === NATIVE_GPS_WATCH) addExaminerRoutePoint(position);
};

window.rumboGpsError = function (code, message) {
  const err = { code: Number(code) || 0, message: String(message || '') };
  if (routeWatch === NATIVE_GPS_WATCH) handleRouteError(err);
  if (examinerRouteWatch === NATIVE_GPS_WATCH) handleExaminerRouteError(err);
};

function clearWebWatch(id) {
  try {
    const geo = navigator.geolocation;
    if (geo && typeof geo.clearWatch === 'function') geo.clearWatch(id);
  } catch (err) {
    /* Si el navegador ya no permite clearWatch, la grabación queda detenida igualmente. */
  }
}

/* Parar es idempotente: sin grabación activa no toca la ruta. Con silent no deja aviso en pantalla. */
function stopRouteTracking(opts) {
  const options = opts || {};
  stopRoutePolling();
  if (routeWatch !== null && routeWatch !== undefined) {
    const watch = routeWatch;
    routeWatch = null;
    if (watch === NATIVE_GPS_WATCH) stopNativeGpsIfUnused();
    else clearWebWatch(watch);
    if (draft && draft.route) {
      draft.route.enabled = false;
      draft.route.endedAt = Date.now();
    }
    const hasPoints = Boolean(draft && draft.route && routePointsOf(draft.route).length);
    routeLive = hasPoints && !options.silent
      ? { state: 'paused', message: 'Grabación parada. Puedes iniciarla de nuevo o guardar la evaluación.' }
      : { state: 'idle', message: '' };
  }
  if (options.refresh !== false) refreshRoutePanel();
}

/* Al volver a primer plano se rearma la grabación activa (el sistema puede haberla suspendido). */
function resumeRouteTracking() {
  const resume = (watch, live, onPosition, onError) => {
    if (watch === null || watch === undefined) return watch;
    if (watch === NATIVE_GPS_WATCH) {
      /* Mientras no hay señal puede haber un permiso pendiente: no se vuelve a pedir. */
      if (live.state === 'recording' && window.AndroidGps) window.AndroidGps.start();
      return watch;
    }
    clearWebWatch(watch);
    return navigator.geolocation.watchPosition(onPosition, onError, ROUTE_GPS_OPTIONS);
  };
  routeWatch = resume(routeWatch, routeLive, addRoutePoint, handleRouteError);
  examinerRouteWatch = resume(examinerRouteWatch, examinerRouteLive, addExaminerRoutePoint, handleExaminerRouteError);
}

function handleRouteError(err) {
  const code = err && Number(err.code);
  stopRouteTracking({ silent: true });
  if (draft && draft.route && !routePointsOf(draft.route).length) draft.route = null;
  const messages = {
    1: 'Permiso de ubicación denegado. Activa el permiso y vuelve a intentarlo.',
    2: 'Ubicación no disponible en este momento. Comprueba que el GPS esté activado.',
    3: 'Se agotó el tiempo de espera del GPS. Vuelve a intentarlo.'
  };
  const message = messages[code] || 'No se pudo obtener la ubicación. Vuelve a intentarlo.';
  routeLive = { state: 'error', message };
  refreshRoutePanel();
  toast(message, 'error');
}

function startRouteTracking() {
  if (!draft) return false;
  if (routeWatch !== null && routeWatch !== undefined) return true;
  const nativeGps = hasNativeGps();
  const geo = navigator.geolocation;
  if (!nativeGps && (!geo || typeof geo.watchPosition !== 'function')) {
    routeLive = { state: 'error', message: 'Este dispositivo o navegador no permite obtener la ubicación (GPS no disponible).' };
    refreshRoutePanel();
    toast('Este dispositivo no permite grabar la ruta GPS (ubicación no disponible)', 'error');
    return false;
  }
  if (!draft.route || !Array.isArray(draft.route.points)) {
    draft.route = { points: [], startedAt: Date.now(), endedAt: null };
  }
  if (!Number.isFinite(Number(draft.route.startedAt)) || Number(draft.route.startedAt) <= 0) draft.route.startedAt = Date.now();
  draft.route.enabled = true;
  draft.route.endedAt = null;
  draftDirty = true;
  routeLive = { state: 'starting', message: 'Buscando señal GPS…' };
  try {
    stopRoutePolling();
    if (nativeGps) {
      routeWatch = NATIVE_GPS_WATCH;
      if (window.AndroidGps.start() === false) throw new Error('El GPS nativo no está disponible');
    } else {
      routeWatch = geo.watchPosition(
        (position) => addRoutePoint(position),
        (err) => handleRouteError(err),
        ROUTE_GPS_OPTIONS
      );
      routePollTimer = startRoutePolling((position) => addRoutePoint(position));
    }
  } catch (err) {
    routeWatch = null;
    stopRoutePolling();
    stopNativeGpsIfUnused();
    draft.route.enabled = false;
    if (!routePointsOf(draft.route).length) draft.route = null;
    routeLive = { state: 'error', message: 'No se pudo iniciar la grabación GPS. Revisa el permiso de ubicación.' };
    refreshRoutePanel();
    toast(routeLive.message, 'error');
    return false;
  }
  refreshRoutePanel();
  return true;
}

