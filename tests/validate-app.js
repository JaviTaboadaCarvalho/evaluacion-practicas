const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '..');
const htmlPath = path.join(root, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

// 1) Extract all <script> blocks without src and syntax-check them.
const scripts = [];
const re = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi;
let m;
while ((m = re.exec(html))) {
  if (/src\s*=/.test(m[0].slice(0, m[0].indexOf('>')))) continue;
  scripts.push({ index: scripts.length, code: m[1] });
}
let ok = true;
scripts.forEach((s) => {
  try {
    new vm.Script(s.code, { filename: 'inline-script-' + s.index + '.js' });
    console.log('script', s.index, 'syntax OK, length', s.code.length);
  } catch (err) {
    ok = false;
    console.error('script', s.index, 'SYNTAX ERROR:', err.message, err.stack.split('\n').slice(0, 4).join('\n'));
  }
});

// 2) Basic structural assertions on added features.
const checks = {
  freshStateHasPlaces: /function freshState\(\)[\s\S]*?places: \[\]/.test(html),
  normalizePlaces: /data\.places[\s\S]*?placeIdMap/.test(html),
  navLugares: /path: 'lugares', label: 'Lugares'/.test(html),
  routeLugares: /path === 'lugares'/.test(html),
  placesForm: /id="places-form"/.test(html),
  placesGrid: /class="places-grid"/.test(html),
  reportPng: /async function onProfilePng/.test(html),
  exportPlaces: /places: state\.places/.test(html),
  examSimulationButton: /href="#\/simulacion\/nueva\/' \+ esc\(s\.id\)[\s\S]*?Simulación de examen/.test(html),
  glorietasPartidas: /id: 'acondicionamientos',\s*name: 'Glorietas Partidas'/.test(html) && !/name: 'Acondicionamientos'/.test(html),
  gloReanudacion: /id: 'glo_reanudacion', name: 'Reanudación'/.test(html),
  placeAttendance: /function studentPlaceStats/.test(html) && /class="panel place-counts-panel"/.test(html),
  placesCollapsible: /<details class="panel place-counts-panel">[\s\S]{0,700}?<summary[\s\S]{0,500}?<h2>Lugares<\/h2>[\s\S]{0,500}?chevronDown/.test(html) && /\.place-counts-summary/.test(html) && /\.place-counts-panel\[open\] \.place-counts-chev/.test(html),
  placesAscending: /function studentPlaceStats[\s\S]{0,700}?\.sort\(\(a, b\) => a\.count - b\.count \|\| a\.place\.name\.localeCompare\(b\.place\.name, 'es'\)\)/.test(html),
  weaknessesByFaults: /function topWeaknesses[\s\S]{0,600}?return b\.falla - a\.falla/.test(html) && /function globalWeaknesses[\s\S]{0,500}?\.sort\(\(a, b\) => b\.falla - a\.falla/.test(html),
  examListMobile: /\.exam-list-item \{[\s\S]{0,1200}?display: grid;/.test(html) && /\.exam-list-title/.test(html) && /\.exam-list-meta/.test(html) && /\.exam-list-chev/.test(html) && /class="exam-list-title"><strong>/.test(html) && /class="exam-list-meta"/.test(html) && /class="exam-list-chev"/.test(html),
  severityPalette: /--sev-leve: #f2c94c;/.test(html) && /--sev-deficiente: #c62828;/.test(html) && /--sev-eliminatoria: #6b7280;/.test(html) && /\.sev-mix \.sev-leve[\s\S]*?--sev-leve/.test(html) && /\.sev-mix \.sev-deficiente[\s\S]*?--sev-deficiente/.test(html) && /\.sev-mix \.sev-eliminatoria[\s\S]*?--sev-eliminatoria/.test(html),
  gpsButtons: !/data-route-toggle/.test(html) && /startAction: 'start-route'/.test(html) && /stopAction: 'stop-route'/.test(html) && /data-route-panel/.test(html),
  gpsNormalize: /route: sanitizeRoute\(e\.route\)/.test(html) && /function sanitizeRoute/.test(html),
  gpsGoogleLink: /function buildRouteGoogleUrl/.test(html) && /https:\/\/www\.google\.com\/maps\/dir\/\?api=1/.test(html),
  gpsGpx: /function buildRouteGpx\b/.test(html) && /<gpx /.test(html),
  gpsGpxTrack: /<trk><name>/.test(html) && /<trkseg>/.test(html) && /<trkpt lat="/.test(html) && /<time>/.test(html) && !/<wpt\b/.test(html) && !/<rtept\b/.test(html),
  gpsExternalViewers: /function buildRouteGpxStudioUrl/.test(html) && /ROUTE_GPXSTUDIO_MAX_POINTS = 900/.test(html) && /data-route-gpxstudio/.test(html) && /data-route-google/.test(html) && /function openExternalLink/.test(html) && !/umap/i.test(html),
  gpsHistoryLink: /function historyItem[\s\S]*?routeLinksHtml[\s\S]*?history-route/.test(html),
  gpsCleanup: /function stopRouteTracking/.test(html) && /addEventListener\('pagehide'/.test(html) && /stopRouteTracking\(\{ silent: true \}\)/.test(html),
  gpsDemoRoute: /function demoRouteFor/.test(html) && /demoRouteFor\(/.test(html),
  gpsBackupHint: /La copia incluye[^<]*rutas GPS/.test(html),
  gpsSparseSampling: /ROUTE_MIN_POINT_DISTANCE_M = 10/.test(html) && /ROUTE_MIN_POINT_INTERVAL_MS = 5000/.test(html) && /ROUTE_STATIONARY_DISTANCE_M = 2/.test(html) && /function shouldAppendRoutePoint/.test(html) && /shouldAppendRoutePoint\(route\.points, point\)/.test(html),
  gpsUnlimited: !/ROUTE_MAX_POINTS/.test(html) && !/route\.points\.shift\(\)/.test(html) && /function sanitizeRoute[\s\S]{0,500}?raw\.points\.length; i \+= 1/.test(html),
  gpsPollingLoop: /function startRoutePolling/.test(html) && /setInterval\([\s\S]{0,1200}?ROUTE_MIN_POINT_INTERVAL_MS\)/.test(html),
  gpsHighAccuracy: /enableHighAccuracy: true/.test(html),
  gpsGoogleUrlCap: /ROUTE_MAX_WAYPOINTS/.test(html) && /function pickRouteWaypoints/.test(html),
  examinerRoutesState: /examinerRoutes: \[\]/.test(html) && /examinerRoutes,/.test(html),
  examinerRoutesNormalize: /data\.examinerRoutes/.test(html) && /sanitizeRoute\(row\.route\)/.test(html),
  examinerRoutesExport: /examinerRoutes: state\.examinerRoutes/.test(html),
  examinerRoutesUi: /function examinerRoutePanelHtml/.test(html) && /data-examiner-route-panel/.test(html) && /data-examiner-routes/.test(html),
  examinerRoutesRecording: /startAction: 'start-examiner-route'/.test(html) && /stopAction: 'stop-examiner-route'/.test(html) && /function startExaminerRoute/.test(html) && /function finishExaminerRoute/.test(html),
  examinerRoutesHistory: /function examinerRoutesHistoryHtml/.test(html) && /data-examiner-route-date/.test(html) && /data-action="delete-examiner-route"/.test(html),
  examinerRoutesCleanup: /function cancelExaminerRouteSession/.test(html) && /cancelExaminerRouteSession\(\{ refresh: false \}\)/.test(html) && /function onDeleteExaminer[\s\S]*?state\.examinerRoutes/.test(html),
  studentEmailField: /id="student-form"[\s\S]*?name="email"[\s\S]*?value="' \+ esc\(s \? s\.email : ''\)/.test(html) && /email: String\(s\.email \|\| ''\)\.trim\(\)\.slice\(0, 120\)/.test(html) && /email: String\(fd\.get\('email'\) \|\| ''\)/.test(html),
  classTypeNoExam: !/examen:\s*\{\s*label:\s*'Examen simulado'/.test(html) && /const TYPES = \{[\s\S]*?circulacion[\s\S]*?maniobras[\s\S]*?\};/.test(html) && !/examen/.test((html.match(/const TYPES = \{[\s\S]*?\n\};/) || [''])[0]) && /type: TYPES\[e\.type\] \? e\.type : 'circulacion'/.test(html),
  kmFields: /data-eval-field="kmInicio"/.test(html) && /data-eval-field="kmFin"/.test(html) && /<span>km Inicio<\/span>/.test(html) && /<span>km fin<\/span>/.test(html) && /function sanitizeKmValue/.test(html) && /kmInicio: sanitizeKmValue\(e\.kmInicio\)/.test(html) && /kmFin: sanitizeKmValue\(e\.kmFin\)/.test(html) && /Object\.assign\(evaluation, \{ date, type, duration, notes, scores, placeIds, route, kmInicio, kmFin \}\)/.test(html),
  skillsOrder: (() => {
    const start = html.indexOf('const CATEGORIES = [');
    const end = html.indexOf('const SKILLS = [];', start);
    if (start === -1 || end === -1) return false;
    const block = html.slice(start, end);
    const ids = Array.from(block.matchAll(/^    id: '([^']+)',$/gm)).map((m) => m[1]);
    const names = Array.from(block.matchAll(/^    name: '([^']+)',$/gm)).map((m) => m[1]);
    const expectedIds = ['preparacion', 'control', 'mandos', 'incorporacion', 'senales', 'progresion', 'intersecciones', 'glorietas', 'acondicionamientos', 'carriles', 'laterales', 'sentido', 'inca_aceleracion', 'adelantamientos', 'peatones', 'ciclistas', 'est_linea', 'est_bateria', 'est_oblicuo'];
    const expectedNames = ['Preparación y Seguridad', 'Control del vehículo', 'Uso de los mandos del vehículo', 'Incorporación a la circulación', 'Obediencia de Señales', 'Progresión Normal', 'Intersecciones', 'Glorietas', 'Glorietas Partidas', 'Cambios de Carril', 'Desplazamientos Laterales', 'Cambios de Sentido', 'Incorporaciones Aceleración', 'Adelantamientos', 'Paso de Peatones', 'Ciclistas y Peatones', 'Estacionamiento en Línea', 'Estacionamiento en Batería', 'Estacionamiento en Oblicuo'];
    const incaBlock = block.slice(block.indexOf("id: 'inca_aceleracion'"), block.indexOf("id: 'adelantamientos'"));
    return JSON.stringify(ids) === JSON.stringify(expectedIds) && JSON.stringify(names) === JSON.stringify(expectedNames) && /id: 'inca_observacion',\s*name: 'Observación'/.test(incaBlock) && /id: 'inca_senalizacion',\s*name: 'Señalización'/.test(incaBlock) && /id: 'inca_velocidad',\s*name: 'Velocidad'/.test(incaBlock) && /id: 'inca_ejecucion',\s*name: 'Ejecución'/.test(incaBlock);
  })(),
  examFaultsUpdated: !/examFault\('2\.5'/.test(html) && /examFault\('2\.6', 'Otros sistemas de seguridad', \['leve'\]\)/.test(html) && /examFault\('4\.2', 'Separación Frontal', \['leve', 'deficiente'\]\)/.test(html) && /examFault\('4\.6', 'Observación y valoración del entorno', \['leve', 'deficiente'\]\)/.test(html) && /examFault\('11\.5\.1', 'Marcas longitudinales'/.test(html) && /examFault\('11\.5\.2', 'Marcas transversales'/.test(html) && /examFault\('11\.5\.4', 'Flechas y cebreados', \['deficiente', 'eliminatoria'\]\)/.test(html) && /examFault\('11\.5\.5', 'Otras marcas'/.test(html) && /examFault\('14\.2', 'Señales Acústicas', \['leve', 'eliminatoria'\]\)/.test(html) && !/Tacógrafo/.test(html) && !/Marcas blancas/.test(html) && !/Otras marcas e inscripciones blancas/.test(html) && !/Marcas de otros colores/.test(html),
  updaterPanel: /id="update-panel"/.test(html) && /data-action="check-update"/.test(html) && /Buscar actualización/.test(html) && /Versión instalada/.test(html),
  updaterRepo: /JaviTaboadaCarvalho\/evaluacion-practicas-releases/.test(html) && /https:\/\/github\.com\/JaviTaboadaCarvalho\/evaluacion-practicas-releases\/releases\/latest/.test(html),
  updaterBridge: /function hasNativeUpdater/.test(html) && /window\.AndroidUpdater\.check/.test(html) && /window\.rumboUpdateStatus\s*=/.test(html) && /function checkForAppUpdate/.test(html) && /function startAutoUpdateCheck/.test(html) && /function paintUpdateStatus/.test(html),
  updaterAutoCheck: /setTimeout\(startAutoUpdateCheck/.test(html),
  updaterOffline: !/fetch\(/.test(html) && !/XMLHttpRequest/.test(html) && /connect-src 'none'/.test(html),
  updaterVersionInjected: !/@@APP_VERSION/.test(html) && /const APP_VERSION_NAME = '\d+(\.\d+){1,2}'/.test(html) && /const APP_VERSION_CODE = Number\('\d+'\)/.test(html),
  sw: fs.readFileSync(path.join(root, 'sw.js'), 'utf8').includes("evaluacion-practicas-v19") && fs.readFileSync(path.join(root, 'assets', 'www', 'sw.js'), 'utf8').includes("evaluacion-practicas-v19")
};
console.log(JSON.stringify(checks, null, 2));
if (!ok || Object.values(checks).some((v) => !v)) process.exit(1);
console.log('ALL CHECKS PASSED');
