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

function shouldAppendRoutePoint(points, point) {
  if (!point || !Number.isFinite(Number(point.lat)) || !Number.isFinite(Number(point.lng))) return false;
  if (!Array.isArray(points) || !points.length) return true;
  const last = points[points.length - 1];
  if (!last) return true;
  const moved = routeDistanceM([
    { lat: Number(last.lat), lng: Number(last.lng) },
    { lat: Number(point.lat), lng: Number(point.lng) }
  ]);
  if (moved >= ROUTE_MIN_POINT_DISTANCE_M) return true;
  if (moved < ROUTE_STATIONARY_DISTANCE_M) return false;
  const lastT = Number(last.t);
  const nextT = Number(point.t);
  if (!Number.isFinite(lastT) || !Number.isFinite(nextT) || nextT < lastT) return false;
  return nextT - lastT >= ROUTE_MIN_POINT_INTERVAL_MS;
}

function formatRouteDistance(meters) {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters >= 1000) return (meters / 1000).toFixed(1).replace('.', ',') + ' km';
  return Math.round(meters) + ' m';
}

function formatRouteSummary(route) {
  const points = routePointsOf(route);
  if (!points.length) return 'Sin puntos GPS';
  return plural(points.length, 'punto', 'puntos') + ' · ' + formatRouteDistance(routeDistanceM(points));
}

function pickRouteWaypoints(points, max) {
  const limit = Math.max(0, Math.floor(Number(max) || 0));
  if (!limit || !Array.isArray(points) || points.length < 3) return [];
  const seen = new Set();
  const candidates = [];
  for (let i = 1; i < points.length - 1; i += 1) {
    const p = points[i];
    if (!p) continue;
    const lat = Number(p.lat);
    const lng = Number(p.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const coord = formatRouteCoord({ lat, lng });
    if (seen.has(coord)) continue;
    seen.add(coord);
    candidates.push(coord);
  }
  if (candidates.length <= limit) return candidates;
  const picked = [];
  for (let i = 0; i < limit; i += 1) {
    const idx = limit === 1 ? 0 : Math.round((i * (candidates.length - 1)) / (limit - 1));
    const coord = candidates[idx];
    if (picked.indexOf(coord) === -1) picked.push(coord);
  }
  return picked;
}

function buildRouteGoogleUrl(route) {
  const points = routePointsOf(route).filter((p) => {
    if (!p) return false;
    const lat = Number(p.lat);
    const lng = Number(p.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  });
  if (!points.length) return '';
  const origin = formatRouteCoord(points[0]);
  const destination = formatRouteCoord(points[points.length - 1]);
  let url = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + encodeURIComponent(origin) + '&destination=' + encodeURIComponent(destination);
  const waypoints = pickRouteWaypoints(points, ROUTE_MAX_WAYPOINTS);
  if (waypoints.length) url += '&waypoints=' + encodeURIComponent(waypoints.join('|'));
  return url;
}

function buildRouteGeoUri(route) {
  const points = routePointsOf(route);
  if (!points.length) return '';
  const coord = formatRouteCoord(points[0]);
  return 'geo:' + coord + '?q=' + coord + '&z=16';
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

async function copyTextToClipboard(text) {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    /* Se intenta el método clásico si el portapapeles moderno falla. */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
    area.remove();
    return Boolean(copied);
  } catch (err) {
    return false;
  }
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
  const tone = routeLive.state === 'recording' ? 'recording' : routeLive.state === 'error' ? 'error' : routeLive.state === 'paused' ? 'paused' : '';
  const ic = routeLive.state === 'error' ? 'alert' : 'route';
  return '<div class="route-status-badge ' + tone + '">' + icon(ic) + '<span>' + esc(routeLive.message) + '</span></div>';
}

function routePanelHtml() {
  if (!draft || !draft.route) return '';
  const points = routePointsOf(draft.route);
  if (!points.length) return '';
  const googleUrl = buildRouteGoogleUrl(draft.route);
  const geoUri = buildRouteGeoUri(draft.route);
  const startLabel = fmtRouteTime(draft.route.startedAt);
  const endLabel = fmtRouteTime(draft.route.endedAt);
  const timeText = (startLabel ? 'Inicio ' + startLabel : '') + (endLabel ? (startLabel ? ' · Fin ' : 'Fin ') + endLabel : (startLabel ? ' · En curso' : ''));
  return '<div class="route-summary">' +
    '<div class="route-summary-main"><strong>' + esc(formatRouteSummary(draft.route)) + '</strong>' +
    (timeText ? '<span>' + esc(timeText) + '</span>' : '') +
    '</div></div>' +
    '<div class="route-actions">' +
    '<a class="btn soft sm" data-route-open href="' + esc(googleUrl) + '" target="_blank" rel="noopener noreferrer">' + icon('mapPin') + 'Google Maps</a>' +
    '<a class="btn ghost sm" data-route-geo href="' + esc(geoUri) + '">' + icon('route') + 'Otra app de mapas</a>' +
    '<button type="button" class="btn ghost sm" data-action="copy-route-link">' + icon('copy') + 'Copiar enlace</button>' +
    '<button type="button" class="btn ghost sm" data-action="download-route-gpx">' + icon('download') + 'Descargar GPX</button>' +
    '<button type="button" class="btn ghost sm danger-text" data-action="clear-route">' + icon('trash') + 'Quitar ruta</button>' +
    '</div>';
}

function refreshRoutePanel() {
  const toggle = $('[data-route-toggle]');
  if (toggle) toggle.checked = Boolean(draft && draft.route && draft.route.enabled && routeWatch !== null && routeWatch !== undefined);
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

function stopRouteTracking(opts) {
  const options = opts || {};
  stopRoutePolling();
  if (routeWatch !== null && routeWatch !== undefined) {
    if (routeWatch === NATIVE_GPS_WATCH) {
      routeWatch = null;
      stopNativeGpsIfUnused();
    } else {
      try {
        const geo = navigator.geolocation;
        if (geo && typeof geo.clearWatch === 'function') geo.clearWatch(routeWatch);
      } catch (err) {
        /* Si el navegador ya no permite clearWatch, la grabación queda detenida igualmente. */
      }
      routeWatch = null;
    }
  }
  if (draft && draft.route) {
    draft.route.enabled = false;
    if (!draft.route.endedAt) draft.route.endedAt = Date.now();
  }
  if (routeLive.state === 'recording') {
    const hasPoints = Boolean(draft && draft.route && routePointsOf(draft.route).length);
    routeLive = hasPoints
      ? { state: 'paused', message: 'Ruta en pausa. Puedes reanudar la grabación o guardar la evaluación.' }
      : { state: 'idle', message: '' };
  }
  if (options.refresh !== false) refreshRoutePanel();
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
  routeLive = { state: 'recording', message: 'Grabando ruta GPS en segundo plano' };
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

