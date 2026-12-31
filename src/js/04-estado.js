/* --------------------------- Estado --------------------------- */

function freshState() {
  return {
    version: APP_VERSION,
    settings: { schoolName: '', instructorName: '', theme: 'auto', lastBackupAt: null, autoBackupDays: 7 },
    students: [],
    evaluations: [],
    places: [],
    examiners: [],
    simulations: [],
    examinerRoutes: []
  };
}

function sanitizeScores(scores) {
  const out = {};
  if (!scores || typeof scores !== 'object') return out;
  Object.keys(scores).forEach((key) => {
    const val = Number(scores[key]);
    if (!(val === 0 || val === 1 || val === 2)) return;
    if (SKILL_MAP.has(key)) {
      out[key] = val;
      return;
    }
    const mapped = LEGACY_SKILLS[key];
    if (mapped && SKILL_MAP.has(mapped) && out[mapped] === undefined) out[mapped] = val;
  });
  return out;
}

function sanitizeKmValue(value) {
  if (value === null || value === undefined) return '';
  const raw = String(value).trim().replace(',', '.');
  if (!raw) return '';
  const km = Number(raw);
  if (!Number.isFinite(km) || km < 0) return '';
  return Math.round(Math.min(km, 999999) * 100) / 100;
}

function sanitizeExamFaults(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  Object.keys(raw).forEach((id) => {
    const fault = EXAM_MAP.get(id);
    if (!fault) return;
    const source = raw[id] && typeof raw[id] === 'object' ? raw[id] : {};
    const counts = {};
    fault.sev.forEach((sev) => {
      const n = Number(source[sev]);
      if (Number.isFinite(n) && n > 0) counts[sev] = Math.min(99, Math.floor(n));
    });
    if (Object.keys(counts).length) out[id] = counts;
  });
  return out;
}

/* Aquí, y no en 05: loadState() la usa antes de que se ejecuten los archivos siguientes. */
const MAX_ROUTE_TIMESTAMP_MS = 8640000000000000;
const ROUTE_MIN_POINT_DISTANCE_M = 10;
const ROUTE_MIN_POINT_INTERVAL_MS = 5000;
const ROUTE_STATIONARY_DISTANCE_M = 2;
/* Google Maps admite como maximo 10 puntos por ruta: origen + 8 intermedios + destino. */
const ROUTE_MAX_WAYPOINTS = 8;
/* Descarta lecturas de red o saltos de GPS que deforman el trazado. */
const ROUTE_MAX_ACCURACY_M = 30;
const ROUTE_MAX_SPEED_MPS = 35;
/* Los visores externos reciben una muestra por distancia para no superar su limite de URL. */
const ROUTE_GPXSTUDIO_MAX_POINTS = 900;

function roundTo(value, decimals) {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function sanitizeRoutePoint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const acc = Number(raw.acc);
  const t = Number(raw.t);
  return {
    lat: roundTo(lat, 6),
    lng: roundTo(lng, 6),
    acc: raw.acc != null && Number.isFinite(acc) && acc >= 0 ? roundTo(acc, 1) : null,
    t: raw.t != null && Number.isFinite(t) && t > 0 ? Math.round(t) : null
  };
}

/* Las rutas se guardan comprimidas (diferencias en base 36): mismos puntos en una quinta parte del espacio. */
function encodeRoutePoints(points) {
  let lat = 0;
  let lng = 0;
  let t = 0;
  return points.map((p) => {
    const nextLat = Math.round(p.lat * 1e6);
    const nextLng = Math.round(p.lng * 1e6);
    const row = [(nextLat - lat).toString(36), (nextLng - lng).toString(36),
      p.acc == null ? '' : Math.round(p.acc * 10).toString(36),
      p.t == null ? '' : (p.t - t).toString(36)].join(',');
    lat = nextLat;
    lng = nextLng;
    if (p.t != null) t = p.t;
    return row;
  }).join(';');
}

function decodeRoutePoints(text) {
  let lat = 0;
  let lng = 0;
  let t = 0;
  const points = [];
  String(text || '').split(';').forEach((row) => {
    const parts = row.split(',');
    if (parts.length !== 4) return;
    lat += parseInt(parts[0], 36);
    lng += parseInt(parts[1], 36);
    if (parts[3] !== '') t += parseInt(parts[3], 36);
    points.push({
      lat: lat / 1e6,
      lng: lng / 1e6,
      acc: parts[2] === '' ? null : parseInt(parts[2], 36) / 10,
      t: parts[3] === '' ? null : t
    });
  });
  return points;
}

function packRoute(route) {
  if (!route || !Array.isArray(route.points)) return route;
  const packed = Object.assign({}, route, { p: encodeRoutePoints(route.points) });
  delete packed.points;
  return packed;
}

/** Texto JSON para guardar o exportar, con las rutas comprimidas. */
function serializeData(data) {
  return JSON.stringify(data, (key, value) => (key === 'route' && value ? packRoute(value) : value));
}

function sanitizeRoute(raw) {
  if (raw && typeof raw === 'object' && typeof raw.p === 'string') {
    raw = Object.assign({}, raw, { points: decodeRoutePoints(raw.p) });
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.points)) return null;
  const points = [];
  for (let i = 0; i < raw.points.length; i += 1) {
    const point = sanitizeRoutePoint(raw.points[i]);
    if (point) points.push(point);
  }
  if (!points.length) return null;
  const times = points.map((p) => p.t).filter((t) => t !== null);
  const firstT = times.length ? Math.min.apply(null, times) : Date.now();
  const lastT = times.length ? Math.max.apply(null, times) : firstT;
  const rawStart = raw.startedAt == null ? NaN : Number(raw.startedAt);
  const rawEnd = raw.endedAt == null ? NaN : Number(raw.endedAt);
  const startedAt = Number.isFinite(rawStart) && rawStart > 0 ? Math.round(rawStart) : firstT;
  let endedAt = Number.isFinite(rawEnd) && rawEnd > 0 ? Math.round(rawEnd) : lastT;
  if (endedAt < startedAt) endedAt = startedAt;
  return { points, startedAt, endedAt };
}

function normalizeSettings(raw) {
  const base = freshState().settings;
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    schoolName: String(src.schoolName == null ? '' : src.schoolName).trim().slice(0, 80),
    instructorName: String(src.instructorName == null ? '' : src.instructorName).trim().slice(0, 60),
    theme: ['auto', 'light', 'dark'].indexOf(src.theme) !== -1 ? src.theme : base.theme,
    autoBackupDays: Number(src.autoBackupDays) === 1 ? 1 : 7,
    lastBackupAt: src.lastBackupAt && parseDate(src.lastBackupAt) ? String(src.lastBackupAt) : null
  };
}

function normalizeState(data) {
  const base = freshState();
  if (!data || typeof data !== 'object') return base;
  const usedStudentIds = new Set();
  const idMap = new Map();
  const students = Array.isArray(data.students)
    ? data.students
        .filter((s) => s && s.id && s.name)
        .map((s) => {
          const rawId = String(s.id);
          const id = uniqueId(safeId(rawId), usedStudentIds);
          if (!idMap.has(rawId)) idMap.set(rawId, id);
          return {
            id,
            name: String(s.name).slice(0, 120),
            phone: String(s.phone || '').slice(0, 40),
            email: String(s.email || '').trim().slice(0, 120),
            permit: String(s.permit || 'B').slice(0, 12),
            dni: normalizeDni(s.dni),
            birthDate: /^\d{4}-\d{2}-\d{2}$/.test(String(s.birthDate || '')) ? String(s.birthDate) : '',
            startDate: s.startDate ? String(s.startDate).slice(0, 10) : '',
            examDate: /^\d{4}-\d{2}-\d{2}$/.test(String(s.examDate || '')) ? String(s.examDate) : '',
            notes: String(s.notes || '').slice(0, 2000),
            archived: Boolean(s.archived),
            createdAt: s.createdAt || new Date().toISOString()
          };
        })
    : [];
  const usedPlaceIds = new Set();
  const placeIdMap = new Map();
  const places = [];
  if (Array.isArray(data.places)) {
    data.places.forEach((p) => {
      if (!p || typeof p !== 'object') return;
      const name = String(p.name == null ? '' : p.name).trim().slice(0, 120);
      if (!name) return;
      const rawId = p.id == null ? '' : String(p.id);
      const id = uniqueId(safeId(rawId), usedPlaceIds);
      if (rawId && !placeIdMap.has(rawId)) placeIdMap.set(rawId, id);
      places.push({
        id,
        name,
        createdAt: p.createdAt || new Date().toISOString()
      });
    });
  }
  const sanitizePlaceIds = (raw) => {
    const out = [];
    if (!Array.isArray(raw)) return out;
    raw.forEach((value) => {
      const key = String(value == null ? '' : value);
      const id = placeIdMap.get(key);
      if (id && out.indexOf(id) === -1) out.push(id);
    });
    return out;
  };
  const usedExaminerIds = new Set();
  const examinerIdMap = new Map();
  const examinerNameIds = new Map();
  const examiners = [];
  if (Array.isArray(data.examiners)) {
    data.examiners.forEach((x) => {
      if (!x || typeof x !== 'object') return;
      const name = String(x.name == null ? '' : x.name).trim().slice(0, 120);
      if (!name) return;
      const rawId = x.id == null ? '' : String(x.id);
      const nameKey = name.toLocaleLowerCase('es');
      if (examinerNameIds.has(nameKey)) {
        if (rawId && !examinerIdMap.has(rawId)) examinerIdMap.set(rawId, examinerNameIds.get(nameKey));
        return;
      }
      const id = uniqueId(safeId(rawId), usedExaminerIds);
      if (rawId && !examinerIdMap.has(rawId)) examinerIdMap.set(rawId, id);
      examinerNameIds.set(nameKey, id);
      examiners.push({
        id,
        name,
        createdAt: x.createdAt || new Date().toISOString()
      });
    });
  }
  const usedEvalIds = new Set();
  const evaluations = Array.isArray(data.evaluations)
    ? data.evaluations
        .filter((e) => e && e.id && e.studentId && e.date && idMap.has(String(e.studentId)))
        .map((e) => ({
          id: uniqueId(safeId(String(e.id)), usedEvalIds),
          studentId: idMap.get(String(e.studentId)),
          date: String(e.date).slice(0, 10),
          type: TYPES[e.type] ? e.type : 'circulacion',
          duration: clamp(Number(e.duration) || 45, 5, 300),
          kmInicio: sanitizeKmValue(e.kmInicio),
          kmFin: sanitizeKmValue(e.kmFin),
          notes: String(e.notes || '').slice(0, 4000),
          scores: sanitizeScores(e.scores),
          placeIds: sanitizePlaceIds(e.placeIds),
          route: sanitizeRoute(e.route),
          createdAt: e.createdAt || new Date().toISOString()
        }))
    : [];
  const usedSimIds = new Set();
  const simulations = Array.isArray(data.simulations)
    ? data.simulations
        .filter((e) => e && e.id && e.studentId && e.date && idMap.has(String(e.studentId)))
        .map((e) => {
          const faults = sanitizeExamFaults(e.faults);
          const examinerId = e.isRealExam && examinerIdMap.has(String(e.examinerId)) ? examinerIdMap.get(String(e.examinerId)) : null;
          const isRealExam = Boolean(e.isRealExam) && Boolean(examinerId);
          return {
            id: uniqueId(safeId(String(e.id)), usedSimIds),
            studentId: idMap.get(String(e.studentId)),
            date: String(e.date).slice(0, 10),
            notes: String(e.notes || '').slice(0, 4000),
            faults,
            isRealExam,
            examinerId,
            result: examResultFromTotals(examTotals(faults)),
            createdAt: e.createdAt || new Date().toISOString()
          };
        })
    : [];
  const usedExaminerRouteIds = new Set();
  const examinerRoutes = [];
  if (Array.isArray(data.examinerRoutes)) {
    data.examinerRoutes.forEach((row) => {
      if (!row || typeof row !== 'object') return;
      const examinerId = row.examinerId == null ? '' : examinerIdMap.get(String(row.examinerId));
      if (!examinerId) return;
      const route = sanitizeRoute(row.route);
      if (!route || !route.points.length) return;
      const rawId = row.id == null ? '' : String(row.id);
      const id = uniqueId(safeId(rawId), usedExaminerRouteIds);
      const startedAt = Number.isFinite(Number(route.startedAt)) && Number(route.startedAt) > 0 ? Number(route.startedAt) : Date.now();
      const date = row.date && parseDate(row.date) ? String(row.date).slice(0, 10) : localISO(new Date(startedAt));
      const rawCreated = row.createdAt == null ? '' : String(row.createdAt);
      const createdAt = rawCreated && !isNaN(new Date(rawCreated).getTime()) ? rawCreated : new Date(startedAt).toISOString();
      examinerRoutes.push({
        id,
        examinerId,
        date,
        route,
        points: route.points.length,
        createdAt,
        studentName: String(row.studentName || '').slice(0, 120),
        destination: String(row.destination || '').slice(0, 200),
        startT: validRouteTimestamp(row.startT),
        cutT: validRouteTimestamp(row.cutT),
        reviewedAt: typeof row.reviewedAt === 'string' ? row.reviewedAt.slice(0, 40) : null
      });
    });
  }
  return {
    version: APP_VERSION,
    settings: normalizeSettings(data.settings),
    students,
    evaluations,
    places,
    examiners,
    simulations,
    examinerRoutes,
  };
}

let startupWarning = '';
let storageBlocked = false;
let state = loadState();
let draft = null;
let draftDirty = false;
let examDraft = null;
let examDirty = false;
let routeWatch = null;
let routePollTimer = null;
let routeLive = { state: 'idle', message: '' };
let examinerRouteSession = null;
let examinerRouteWatch = null;
let examinerRoutePollTimer = null;
const NATIVE_GPS_WATCH = 'native';
let examinerRouteLive = { state: 'idle', message: '' };
let confirmResolver = null;
let toastTimer = null;
let lastRouteKey = '';
let lastRenderedHash = location.hash || '#/inicio';
let ui = { studentSearch: '', studentFilter: 'active', evalSearch: '', examinerView: '' };

/* En Android los datos van a un archivo privado de la app, sin el límite de espacio del navegador. */
function hasNativeStore() {
  return Boolean(window.AndroidStore && typeof window.AndroidStore.load === 'function' && typeof window.AndroidStore.save === 'function');
}

function readStoredState() {
  if (hasNativeStore()) {
    const stored = window.AndroidStore.load();
    if (stored === null || stored === undefined) {
      /* El archivo existe pero no se puede leer: no se sobrescribe. */
      storageBlocked = true;
      throw new Error('No se pudo leer el archivo de datos');
    }
    if (stored) return String(stored);
  }
  return localStorage.getItem(STORAGE_KEY);
}

function loadState() {
  let raw = null;
  try {
    raw = readStoredState();
    if (!raw) return freshState();
    return normalizeState(JSON.parse(raw));
  } catch (err) {
    console.warn('No se pudo leer el estado guardado.', err);
    try {
      if (raw && !localStorage.getItem(RECOVERY_KEY)) localStorage.setItem(RECOVERY_KEY, raw);
      startupWarning = raw
        ? 'No se pudo leer el estado guardado. Se conservó una copia: puedes exportarla en Ajustes.'
        : 'No se pudo acceder al almacenamiento del dispositivo.';
    } catch (inner) {
      /* Sin copia de recuperación posible, no se pisa el original. */
      storageBlocked = true;
      startupWarning = 'No se pudo acceder al almacenamiento del dispositivo.';
    }
    return freshState();
  }
}

function saveState() {
  try {
    if (storageBlocked) throw new Error('Almacenamiento bloqueado para no perder datos');
    const json = serializeData(state);
    if (hasNativeStore()) {
      if (window.AndroidStore.save(json) !== true) throw new Error('No se pudo escribir el archivo de datos');
      /* La copia antigua del navegador ya no hace falta. */
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, json);
    }
    return true;
  } catch (err) {
    console.error('No se pudo guardar.', err);
    if (typeof toast === 'function') toast('No se pudo guardar. Exporta una copia y revisa el espacio del dispositivo.', 'error');
    return false;
  }
}

/**
 * Otra pestaña ha guardado: se adoptan sus datos para que el próximo guardado
 * de esta no los borre. El borrador en curso vive aparte y no se toca.
 */
function onExternalSave(event) {
  if (event.key !== STORAGE_KEY || !event.newValue || hasNativeStore()) return;
  try {
    state = normalizeState(JSON.parse(event.newValue));
  } catch (err) {
    console.warn('No se pudieron leer los datos guardados en otra pestaña.', err);
    return;
  }
  /* No se repinta encima de algo que se está escribiendo. */
  const editing = document.activeElement && document.activeElement.matches('input, textarea, select');
  if (!isModalOpen() && !draftDirty && !examDirty && !editing) render();
}

/**
 * Guarda el estado y, si falla, ejecuta la función de reversión indicada.
 * Centraliza el rollback que antes se repetía en cada acción.
 */
function commitState(rollback) {
  if (saveState()) return true;
  if (typeof rollback === 'function') rollback();
  return false;
}

/** Limpia los borradores activos (evaluación y simulación) sin tocar el estado guardado. */
function resetDrafts() {
  draft = null;
  draftDirty = false;
  clearExamDraft();
  persistDrafts();
}

function studentById(id) {
  return state.students.find((s) => s.id === id) || null;
}

function placeById(id) {
  return state.places.find((p) => p.id === id) || null;
}

function examinerById(id) {
  return state.examiners.find((x) => x.id === id) || null;
}

function evaluationById(id) {
  return state.evaluations.find((e) => e.id === id) || null;
}

