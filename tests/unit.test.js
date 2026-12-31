'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const crypto = require('crypto');
const { buildCsp } = require('../scripts/build.js');

const ROOT = path.resolve(__dirname, '..');
let passed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('PASS - ' + name);
  } catch (err) {
    console.error('FAIL - ' + name + ' :: ' + err.message);
    process.exitCode = 1;
  }
}

function sha256Base64(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('base64');
}

test('buildCsp hashes inline scripts and blocks network', () => {
  const html = '<script>console.log(1)</script><script src="x.js"></script><script>console.log(2)</script>';
  const csp = buildCsp(html);
  assert.ok(csp.includes("default-src 'none'"));
  assert.ok(csp.includes("script-src 'sha256-" + sha256Base64('console.log(1)') + "' 'sha256-" + sha256Base64('console.log(2)') + "'"));
  assert.ok(csp.includes("connect-src 'none'"));
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes("base-uri 'none'"));
  assert.ok(csp.includes("form-action 'none'"));
  assert.ok(csp.includes("style-src 'unsafe-inline'"));
  assert.ok(csp.includes("img-src 'self' data: blob:"));
  assert.ok(csp.includes("worker-src 'self'"));
});

test('index.html CSP matches its inline scripts', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(meta, 'CSP meta missing');
  const hashes = [];
  const re = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (m[1].length) hashes.push("'sha256-" + sha256Base64(m[1]) + "'");
  }
  assert.strictEqual(hashes.length, 2);
  hashes.forEach((h) => assert.ok(meta[1].includes(h), 'missing hash ' + h));
});

test('utf8ToBase64 encodes UTF-8 text', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'js', '03-utilidades.js'), 'utf8');
  const context = vm.createContext({ window: {}, document: {}, TextEncoder, btoa, Uint8Array });
  vm.runInContext(source, context, { filename: '03-utilidades.js' });
  const b64 = vm.runInContext("utf8ToBase64('Evaluación Prácticas')", context);
  assert.strictEqual(Buffer.from(b64, 'base64').toString('utf8'), 'Evaluación Prácticas');
  assert.strictEqual(vm.runInContext("hasNativeFileSave()", context), false);
  context.window.AndroidBackup = { saveFile() {} };
  assert.strictEqual(vm.runInContext("hasNativeFileSave()", context), true);
});

test('backup bytes decode UTF-8, BOM and UTF-16 without corrupting data', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'js', '03-utilidades.js'), 'utf8');
  const context = vm.createContext({ window: {}, document: {}, TextEncoder, TextDecoder, atob, btoa, Uint8Array });
  vm.runInContext(source, context, { filename: '03-utilidades.js' });
  const text = '{"app":"evaluacion-practicas","name":"Evaluación Prácticas ñ"}';
  const utf8 = Buffer.from(text, 'utf8');
  const withBom = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), utf8]);
  const utf16le = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(text, 'utf16le')]);
  const utf16be = Buffer.concat([Buffer.from([0xFE, 0xFF]), Buffer.from(text, 'utf16le').swap16()]);
  const decode = (buf) => vm.runInContext('decodeBackupBytes(base64ToBytes(' + JSON.stringify(buf.toString('base64')) + '))', context);
  assert.strictEqual(decode(utf8), text);
  assert.strictEqual(decode(withBom), text);
  assert.strictEqual(decode(utf16le), text);
  assert.strictEqual(decode(utf16be), text);
  assert.strictEqual(vm.runInContext('decodeBackupBytes(new Uint8Array(0))', context), '');
  assert.strictEqual(vm.runInContext("base64ToUtf8(utf8ToBase64('Copia ñ'))", context), 'Copia ñ');
});

test('backup parser tolerates BOM and rejects empty or corrupt JSON', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'js', '25-acciones.js'), 'utf8');
  const context = vm.createContext({ window: {}, console, Uint8Array, TextDecoder, atob });
  vm.runInContext(source, context, { filename: '25-acciones.js' });
  assert.strictEqual(vm.runInContext("parseBackupText('\\uFEFF{\"a\":1}\\n').a", context), 1);
  assert.throws(() => vm.runInContext("parseBackupText('')", context), /vacío/);
  assert.throws(() => vm.runInContext("parseBackupText('{roto')", context), /JSON dañado/);
});

test('root and assets HTML are byte-identical', () => {
  const a = fs.readFileSync(path.join(ROOT, 'index.html'));
  const b = fs.readFileSync(path.join(ROOT, 'assets', 'www', 'index.html'));
  assert.ok(a.equals(b));
});

test('version.json is synced with manifest, Gradle, package.json and built HTML', () => {
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  assert.ok(Number.isInteger(version.versionCode) && version.versionCode >= 1);
  assert.ok(/^\d+(\.\d+){0,3}$/.test(version.versionName));
  const manifest = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  assert.ok(manifest.includes('android:versionCode="' + version.versionCode + '"'));
  assert.ok(manifest.includes('android:versionName="' + version.versionName + '"'));
  const gradle = fs.readFileSync(path.join(ROOT, 'android', 'app', 'build.gradle.kts'), 'utf8');
  assert.ok(new RegExp('versionCode\\s*=\\s*' + version.versionCode + '\\b').test(gradle));
  assert.ok(gradle.includes('versionName = "' + version.versionName + '"'));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.version === version.versionName || pkg.version.startsWith(version.versionName + '.'));
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes("const APP_VERSION_NAME = '" + version.versionName + "'"));
  assert.ok(html.includes("const APP_VERSION_CODE = Number('" + version.versionCode + "')"));
  assert.ok(!html.includes('@@APP_VERSION'));
});

test('updater repo and bridge contract are present in sources', () => {
  const js = fs.readFileSync(path.join(ROOT, 'src', 'js', '03b-actualizacion.js'), 'utf8');
  assert.ok(js.includes("JaviTaboadaCarvalho/evaluacion-practicas"));
  assert.ok(js.includes('window.AndroidUpdater.check'));
  assert.ok(js.includes('window.rumboUpdateStatus'));
  const java = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'es', 'rumbo', 'practicas', 'AppUpdater.java'), 'utf8');
  assert.ok(java.includes('JaviTaboadaCarvalho/evaluacion-practicas'));
  assert.ok(java.includes('https://api.github.com/repos/'));
  assert.ok(java.includes('archive.versionName'));
  assert.ok(java.includes('no coincide con la versión del release'));
  assert.ok(java.includes('no es más reciente que la versión instalada'));
  assert.ok(java.includes('onHostPause'));
  const mainActivity = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'es', 'rumbo', 'practicas', 'MainActivity.java'), 'utf8');
  assert.ok(mainActivity.includes('updater.onHostPause()'));
  const manifest = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  assert.ok(manifest.includes('android.permission.INTERNET'));
  assert.ok(manifest.includes('android.permission.REQUEST_INSTALL_PACKAGES'));
  assert.ok(manifest.includes('UpdateFileProvider'));
});

test('Android activity request codes are unique across bridges and updater', () => {
  const javaDir = path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'es', 'rumbo', 'practicas');
  const seen = new Map();
  for (const file of fs.readdirSync(javaDir).filter((name) => name.endsWith('.java'))) {
    const source = fs.readFileSync(path.join(javaDir, file), 'utf8');
    const regex = /REQ_[A-Z0-9_]+\s*=\s*(\d+)/g;
    let match;
    while ((match = regex.exec(source)) !== null) {
      const code = Number(match[1]);
      const label = file + ':' + match[0].split('=')[0].trim();
      assert.ok(!seen.has(code), 'Código de petición duplicado ' + code + ': ' + seen.get(code) + ' y ' + label);
      seen.set(code, label);
    }
  }
  assert.ok(seen.size >= 5, 'Deben existir los códigos de petición esperados');
});

test('backup restore uses native SAF reader and tolerant decoding', () => {
  const actions = fs.readFileSync(path.join(ROOT, 'src', 'js', '25-acciones.js'), 'utf8');
  assert.ok(actions.includes('window.rumboBackupRead'));
  assert.ok(actions.includes('function restoreBackupText'));
  assert.ok(actions.includes('window.AndroidBackup.pickBackup'));
  const utils = fs.readFileSync(path.join(ROOT, 'src', 'js', '03-utilidades.js'), 'utf8');
  assert.ok(utils.includes('function decodeBackupBytes'));
  assert.ok(utils.includes('function base64ToBytes'));
  const java = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'es', 'rumbo', 'practicas', 'MainActivity.java'), 'utf8');
  assert.ok(java.includes('REQ_PICK_BACKUP'));
  assert.ok(java.includes('pickBackup'));
  assert.ok(java.includes('ACTION_OPEN_DOCUMENT'));
  assert.ok(java.includes('OpenableColumns'));
  assert.ok(java.includes('rumboBackupRead'));
});

test('GPS route service is unlimited, high accuracy and filters stationary duplicates', () => {
  const java = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'es', 'rumbo', 'practicas', 'RouteLocationService.java'), 'utf8');
  assert.ok(java.includes('LocationManager.GPS_PROVIDER'));
  assert.ok(/MIN_POINT_INTERVAL_MS\s*=\s*5000L/.test(java));
  assert.ok(/MIN_POINT_DISTANCE_M\s*=\s*10f/.test(java));
  assert.ok(/STATIONARY_DISTANCE_M\s*=\s*2f/.test(java));
  assert.ok(/MAX_ACCURACY_M\s*=\s*30f/.test(java), 'la precisión máxima debe ser estricta');
  assert.ok(/MAX_SPEED_MPS\s*=\s*35f/.test(java), 'debe descartar saltos de velocidad imposibles');
  assert.ok(java.includes('activeProvider'), 'debe usar un único proveedor activo');
  assert.ok(java.includes('requestProvider'), 'debe cambiar de proveedor sin escuchar GPS y red a la vez');
  assert.ok(java.includes('getProvider()'), 'debe comprobar el proveedor de cada lectura');
  assert.ok(!/requestLocationUpdates\(LocationManager\.NETWORK_PROVIDER/.test(java), 'no debe registrar red y GPS simultáneamente');
  assert.ok(java.includes('shouldSendLocation'));
  assert.ok(java.includes('distanceBetween'));
  assert.ok(!java.includes('ROUTE_MAX_POINTS'));
});

function loadRouteContext() {
  const util = fs.readFileSync(path.join(ROOT, 'src', 'js', '03-utilidades.js'), 'utf8');
  const estado = fs.readFileSync(path.join(ROOT, 'src', 'js', '04-estado.js'), 'utf8');
  const route = fs.readFileSync(path.join(ROOT, 'src', 'js', '05-ruta-gps.js'), 'utf8');
  const top = estado.slice(0, estado.indexOf('let startupWarning'));
  assert.ok(top.includes('function sanitizeRoutePoint'), 'no se pudo aislar la parte pura de 04-estado.js');
  const context = vm.createContext({ window: {}, document: {}, console, URL, Intl, TextEncoder, TextDecoder, btoa, atob, Uint8Array });
  vm.runInContext(util, context, { filename: '03-utilidades.js' });
  vm.runInContext(top, context, { filename: '04-estado.js' });
  vm.runInContext(route, context, { filename: '05-ruta-gps.js' });
  return context;
}

test('GPS route URL keeps the Google Maps 10-stop limit and samples waypoints by distance', () => {
  const context = loadRouteContext();
  const info = vm.runInContext(`(() => {
    const points = [];
    for (let i = 0; i <= 40; i += 1) {
      points.push({ lat: 28 + i * 0.000025, lng: -15.4, acc: 5, t: 1000 + i * 5000 });
    }
    for (let i = 1; i <= 9; i += 1) {
      points.push({ lat: 28.001 + i * 0.001, lng: -15.4, acc: 5, t: 1000 + (40 + i) * 5000 });
    }
    const route = { points, startedAt: 1000, endedAt: 1000 + 49 * 5000 };
    const url = buildRouteGoogleUrl(route);
    const parsed = new URL(url);
    const waypoints = (parsed.searchParams.get('waypoints') || '').split('|').filter(Boolean);
    return {
      max: ROUTE_MAX_WAYPOINTS,
      origin: parsed.searchParams.get('origin'),
      destination: parsed.searchParams.get('destination'),
      waypoints,
      lats: waypoints.map((coord) => Number(coord.split(',')[0])),
      urlLen: url.length
    };
  })()`, context);
  assert.ok(info.max > 0 && info.max <= 8, 'Google Maps admite como maximo 10 puntos: origen + 8 intermedios + destino');
  assert.strictEqual(info.waypoints.length, info.max);
  assert.strictEqual(info.origin, '28.000000,-15.400000');
  assert.strictEqual(info.destination, '28.010000,-15.400000');
  assert.ok(info.urlLen < 1200, 'la URL debe quedar muy por debajo del limite de longitud');
  assert.ok(info.lats.every((lat, i) => i === 0 || lat > info.lats[i - 1]), 'los waypoints deben ir en orden de recorrido');
  assert.ok(info.lats.filter((lat) => lat > 28.001).length >= 7, 'los waypoints deben repartirse por distancia, no por indice');
});

test('GPS sampling rejects low-accuracy fixes, stale timestamps and impossible jumps', () => {
  const context = loadRouteContext();
  const info = vm.runInContext(`(() => {
    const mk = (lat, lng, t, acc) => ({ lat, lng, acc: acc === undefined ? 5 : acc, t });
    const first = mk(28.1, -15.4, 1000);
    const moved = mk(28.1005, -15.4002, 9000);
    const jump = mk(28.1025, -15.402, 9400);
    const noisy = mk(28.1006, -15.4003, 15000, 120);
    const older = mk(28.10055, -15.40025, 8000);
    const slowEarly = mk(28.10055, -15.40025, 11200);
    const slowLater = mk(28.10055, -15.40025, 14400);
    const badRange = mk(428, 0, 20000);
    return {
      first: shouldAppendRoutePoint([], first),
      moved: shouldAppendRoutePoint([first], moved),
      jump: shouldAppendRoutePoint([first, moved], jump),
      noisy: shouldAppendRoutePoint([first, moved], noisy),
      older: shouldAppendRoutePoint([first, moved], older),
      slowEarly: shouldAppendRoutePoint([first, moved], slowEarly),
      slowLater: shouldAppendRoutePoint([first, moved], slowLater),
      badRange: shouldAppendRoutePoint([first], badRange)
    };
  })()`, context);
  assert.strictEqual(JSON.stringify(info), JSON.stringify({
    first: true,
    moved: true,
    jump: false,
    noisy: false,
    older: false,
    slowEarly: false,
    slowLater: false,
    badRange: false
  }));
});

test('GPS sampling rejects sub-10 m jitter, duplicate coordinates and same-time jumps', () => {
  const context = loadRouteContext();
  const info = vm.runInContext(`(() => {
    const mk = (lat, lng, t, acc) => ({ lat, lng, acc: acc === undefined ? 5 : acc, t });
    const first = mk(28.1, -15.4, 1000);
    return {
      jitterLater: shouldAppendRoutePoint([first], mk(28.10005, -15.40005, 6000)),
      duplicate: shouldAppendRoutePoint([first], mk(28.1, -15.4, 11000)),
      equalTime: shouldAppendRoutePoint([first], mk(28.1005, -15.4, 1000)),
      fast: shouldAppendRoutePoint([first], mk(28.1015, -15.4, 3000)),
      ok: shouldAppendRoutePoint([first], mk(28.1005, -15.4, 7000))
    };
  })()`, context);
  assert.strictEqual(JSON.stringify(info), JSON.stringify({
    jitterLater: false,
    duplicate: false,
    equalTime: false,
    fast: false,
    ok: true
  }));
});

test('GPS route cleaning removes jitter, duplicates and spikes before measuring distance', () => {
  const context = loadRouteContext();
  const info = vm.runInContext(`(() => {
    const points = [
      { lat: 28.1, lng: -15.4, acc: 5, t: 1000 },
      { lat: 28.1, lng: -15.4, acc: 5, t: 6000 },
      { lat: 28.1005, lng: -15.4, acc: 5, t: 9000 },
      { lat: 28.2, lng: -15.4, acc: 200, t: 14000 },
      { lat: 28.104, lng: -15.4, acc: 5, t: 19000 },
      { lat: 28.101, lng: -15.4, acc: 5, t: 24000 }
    ];
    const clean = cleanRoutePoints(points);
    return {
      count: clean.length,
      lats: clean.map((p) => p.lat),
      raw: routeDistanceM(points),
      cleanDist: routeDistanceM(clean),
      summary: formatRouteSummary({ points, startedAt: 1000, endedAt: 24000 })
    };
  })()`, context);
  assert.strictEqual(info.count, 3);
  assert.strictEqual(JSON.stringify(info.lats), JSON.stringify([28.1, 28.1005, 28.101]));
  assert.ok(info.raw > 10000, 'los puntos crudos inflan la distancia');
  assert.ok(info.cleanDist > 100 && info.cleanDist < 130, 'la distancia limpia refleja el recorrido real');
  assert.ok(/^3 puntos · 1\d\d m$/.test(info.summary), info.summary);
});

test('Route trace viewer builds an offline SVG of the exact cleaned track', () => {
  const context = loadRouteContext();
  const info = vm.runInContext(`(() => {
    const route = { points: [
      { lat: 28.1, lng: -15.4, acc: 5, t: 1000 },
      { lat: 28.1005, lng: -15.4, acc: 5, t: 6000 },
      { lat: 28.1005, lng: -15.3995, acc: 5, t: 11000 },
      { lat: 28.101, lng: -15.3995, acc: 5, t: 16000 }
    ], startedAt: 1000, endedAt: 16000 };
    return {
      svg: buildRouteSvg(route),
      single: buildRouteSvg({ points: [{ lat: 28.1, lng: -15.4, acc: 5, t: 1000 }] }),
      empty: buildRouteSvg({ points: [] })
    };
  })()`, context);
  assert.ok(info.svg.startsWith('<svg '), 'debe devolver un SVG');
  assert.ok(info.svg.includes('viewBox="0 0 320 220"'));
  assert.ok(/class="route-map-line"[^>]*d="M[^"]* L/.test(info.svg), info.svg.slice(0, 320));
  assert.ok(info.svg.includes('route-map-start'));
  assert.ok(info.svg.includes('route-map-end'));
  assert.ok(!/https?:\/\//.test(info.svg));
  assert.ok(!/NaN|undefined/.test(info.svg));
  assert.ok(info.single.startsWith('<svg ') && !/NaN|undefined/.test(info.single));
  assert.ok(info.empty.startsWith('<svg ') && /Sin puntos GPS/.test(info.empty));
});

test('Google Maps route URL excludes inaccurate points from origin, destination and waypoints', () => {
  const context = loadRouteContext();
  const info = vm.runInContext(`(() => {
    const route = { points: [
      { lat: 28.1, lng: -15.4, acc: 5, t: 1000 },
      { lat: 28.105, lng: -15.4, acc: 200, t: 6000 },
      { lat: 28.101, lng: -15.4, acc: 5, t: 11000 }
    ], startedAt: 1000, endedAt: 11000 };
    const url = buildRouteGoogleUrl(route);
    const parsed = new URL(url);
    return {
      origin: parsed.searchParams.get('origin'),
      destination: parsed.searchParams.get('destination'),
      waypoints: parsed.searchParams.get('waypoints'),
      gpxCount: (buildRouteGpx(route).match(/<trkpt /g) || []).length
    };
  })()`, context);
  assert.strictEqual(info.origin, '28.100000,-15.400000');
  assert.strictEqual(info.destination, '28.101000,-15.400000');
  assert.strictEqual(info.waypoints, null);
  assert.strictEqual(info.gpxCount, 3, 'el GPX conserva todos los puntos grabados');
});

test('Native GPS service ignores stale or inaccurate last-known fixes', () => {
  const java = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'es', 'rumbo', 'practicas', 'RouteLocationService.java'), 'utf8');
  assert.ok(/MAX_ACCURACY_M\s*=\s*30f/.test(java), 'falta el limite de precision en el servicio nativo');
  assert.ok(/MAX_LAST_KNOWN_AGE_MS\s*=\s*10000L/.test(java), 'la ultima ubicacion conocida debe ser reciente');
  assert.ok(/getAccuracy\(\)\s*>\s*MAX_ACCURACY_M/.test(java), 'debe descartar lecturas imprecisas');
});

const readSrc = (name) => fs.readFileSync(path.join(ROOT, 'src', 'js', name), 'utf8');
const readJava = (name) => fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'es', 'rumbo', 'practicas', name), 'utf8');

const SAMPLE_ROUTE = `{ points: [
  { lat: 28.1, lng: -15.4, acc: 5, t: 1000 },
  { lat: 28.1005, lng: -15.4005, acc: 5, t: 6000 }
], startedAt: 1000, endedAt: 6000 }`;

/* Contexto con la UI de ruta y un GPS web simulado. */
function loadGpsContext() {
  const context = loadRouteContext();
  vm.runInContext(readSrc('06-rutas-gps-de-examinadores.js'), context, { filename: '06.js' });
  vm.runInContext(`
    var watchers = new Set(), watchCalls = 0, nativeStarts = 0, nativeStops = 0, nextWatch = 1, onFix = null;
    var navigator = { geolocation: {
      watchPosition(ok) { watchCalls += 1; onFix = ok; const id = nextWatch++; watchers.add(id); return id; },
      clearWatch(id) { watchers.delete(id); }
    } };
    var setInterval = () => 1, clearInterval = () => {};
    var routeWatch = null, routePollTimer = null, routeLive = { state: 'idle', message: '' };
    var examinerRouteWatch = null, examinerRoutePollTimer = null, examinerRouteSession = null;
    var examinerRouteLive = { state: 'idle', message: '' };
    var NATIVE_GPS_WATCH = 'native';
    var draft = { route: null }, draftDirty = false;
    var state = { examinerRoutes: [], examiners: [{ id: 'x1', name: 'Ana' }] };
    var ui = { examinerView: 'x1' };
    icon = () => ''; toast = () => {}; document.querySelector = () => null;
    examinerById = (id) => state.examiners.find((e) => e.id === id) || null;
  `, context);
  return context;
}

const controlsOf = (html) => (html.match(/<(button|a)\b[^>]*>[^<]*/g) || []).map((tag) => tag.replace(/^<[^>]*>/, '').trim());
const FOUR = ['Iniciar grabación', 'Parar grabación', 'Abrir en gpx.studio', 'Abrir en Google Maps (aprox.)'];

test('evaluation route panel always shows exactly the four buttons', () => {
  const context = loadGpsContext();
  const empty = vm.runInContext('routePanelHtml()', context);
  assert.deepStrictEqual(Array.from(controlsOf(empty)), FOUR);
  assert.strictEqual((empty.match(/ disabled/g) || []).length, 3, 'sin puntos solo se puede iniciar');
  const full = vm.runInContext('draft = { route: ' + SAMPLE_ROUTE + ' }; routePanelHtml()', context);
  assert.deepStrictEqual(Array.from(controlsOf(full)), FOUR);
  assert.strictEqual((full.match(/ disabled/g) || []).length, 1, 'con puntos y parado solo se bloquea Parar');
  assert.strictEqual((full.match(/data-external-link/g) || []).length, 2);
  assert.ok(full.includes('class="route-map"'), 'el trazado real exacto se dibuja en el propio panel');
  assert.ok(/Google Maps[^<]*aproxima/i.test(full), 'falta el aviso de aproximación');
});

test('examiner route panel shows the same four buttons', () => {
  const context = loadGpsContext();
  const empty = vm.runInContext("examinerRoutePanelHtml('x1')", context);
  assert.deepStrictEqual(Array.from(controlsOf(empty)), FOUR);
  const saved = vm.runInContext("state.examinerRoutes = [{ id: 'r1', examinerId: 'x1', date: '2026-01-02', route: " + SAMPLE_ROUTE + " }]; examinerRoutePanelHtml('x1')", context);
  assert.strictEqual((saved.match(/data-external-link/g) || []).length, 2, 'enlaces a la última ruta guardada');
});

test('removed route actions, uMap and KML are gone from the app', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  [/umap/i, /buildRouteKml/, /data-route-toggle/, /view-route/, /view-eval-route/, /view-examiner-route/, /copy-route-link/,
    /copy-examiner-route-link/, /download-route-gpx/, /download-examiner-route-gpx/, /clear-route/, /data-route-geo/,
    /data-examiner-route-geo/, /routeViewerHtml/, /buildRouteGeoUri/].forEach((re) => assert.ok(!re.test(html), 'queda ' + re));
});

test('gpx.studio receives the real track without times and samples only above 900 points', () => {
  const context = loadRouteContext();
  const decode = (n) => vm.runInContext(`(() => {
    const points = [];
    for (let i = 0; i < ${n}; i += 1) points.push({ lat: 28 + i * 0.0002, lng: -15.4, acc: 5, t: 1000 + i * 5000 });
    const url = new URL(buildRouteGpxStudioUrl({ points }));
    return url.origin + url.pathname + '|' + base64ToUtf8(JSON.parse(url.searchParams.get('files'))[0].split(',')[1]);
  })()`, context);
  const small = decode(300);
  const big = decode(3000);
  assert.ok(small.startsWith('https://gpx.studio/app|'));
  assert.strictEqual((small.match(/<trkpt /g) || []).length, 300);
  assert.ok((big.match(/<trkpt /g) || []).length <= 900);
  assert.ok(!small.includes('<time>'));
});

test('start and stop are idempotent and the state waits for a real fix', () => {
  const context = loadGpsContext();
  const info = vm.runInContext(`(() => {
    startRouteTracking();
    const before = routeLive.state;
    startRouteTracking();
    const calls = watchCalls, active = watchers.size;
    onFix({ coords: { latitude: 28.1, longitude: -15.4, accuracy: 5 }, timestamp: 1000 });
    const after = routeLive.state;
    stopRouteTracking();
    const ended = draft.route.endedAt;
    draft.route.endedAt = 123;
    stopRouteTracking();
    return { before, calls, active, after, left: watchers.size, ended: ended > 0, kept: draft.route.endedAt, state: routeLive.state };
  })()`, context);
  assert.strictEqual(JSON.stringify(info), JSON.stringify({ before: 'starting', calls: 1, active: 1, after: 'recording', left: 0, ended: true, kept: 123, state: 'paused' }));
});

test('stopRouteTracking silent leaves no status message', () => {
  const context = loadGpsContext();
  const info = vm.runInContext(`(() => {
    startRouteTracking();
    onFix({ coords: { latitude: 28.1, longitude: -15.4, accuracy: 5 }, timestamp: 1000 });
    stopRouteTracking({ silent: true });
    return routeLive;
  })()`, context);
  assert.strictEqual(JSON.stringify(info), JSON.stringify({ state: 'idle', message: '' }));
});

test('resuming the app re-arms an active recording without duplicating watches', () => {
  const context = loadGpsContext();
  const info = vm.runInContext(`(() => {
    resumeRouteTracking();
    const idle = watchCalls;
    startRouteTracking();
    resumeRouteTracking();
    const web = { calls: watchCalls, active: watchers.size };
    stopRouteTracking({ silent: true });
    window.AndroidGps = { start() { nativeStarts += 1; return true; }, stop() { nativeStops += 1; } };
    draft = { route: null };
    startRouteTracking();
    resumeRouteTracking();
    const whileStarting = nativeStarts;
    window.rumboGpsUpdate({ latitude: 28.1, longitude: -15.4, accuracy: 5, timestamp: 1000 });
    resumeRouteTracking();
    return { idle, web, whileStarting, afterFix: nativeStarts };
  })()`, context);
  assert.strictEqual(JSON.stringify(info), JSON.stringify({ idle: 0, web: { calls: 2, active: 1 }, whileStarting: 1, afterFix: 2 }));
});

test('external links open through the native bridge on Android and normally on the web', () => {
  const context = loadRouteContext();
  const info = vm.runInContext(`(() => {
    const opened = [], toasts = [];
    let prevented = 0;
    toast = (m) => toasts.push(m);
    const link = { getAttribute: () => 'https://gpx.studio/app?files=x' };
    const event = { preventDefault: () => { prevented += 1; } };
    const web = openExternalLink(link, event);
    window.AndroidApp = { openUrl: (u) => { opened.push(u); return true; } };
    const native = openExternalLink(link, event);
    window.AndroidApp = { openUrl: () => false };
    openExternalLink(link, event);
    return { web, native, opened, prevented, toasts: toasts.length };
  })()`, context);
  assert.strictEqual(JSON.stringify(info), JSON.stringify({ web: false, native: true, opened: ['https://gpx.studio/app?files=x'], prevented: 2, toasts: 1 }));
  assert.ok(/openExternalLink\(/.test(readSrc('26-eventos.js')), 'los clics deben pasar por openExternalLink');
});

test('Android exposes AndroidApp.openUrl for https only and cancels a pending GPS start on stop', () => {
  const java = readJava('MainActivity.java');
  assert.ok(/addJavascriptInterface\(new AppBridge\(\), "AndroidApp"\)/.test(java));
  assert.ok(/public boolean openUrl\(final String url\)[\s\S]{0,200}?startsWith\("https:\/\/"\)[\s\S]{0,300}?handleUrl\(url\)/.test(java));
  assert.ok(/public void stop\(\) \{\s*pendingGpsStart = false;\s*stopGpsService\(\);/.test(java), 'parar antes de conceder el permiso no debe arrancar el servicio');
});

test('demo routes are long, winding and survive the route filters', () => {
  const context = loadRouteContext();
  vm.runInContext(readSrc('08-demo.js'), context, { filename: '08-demo.js' });
  ['a', 'b', 'demo-examiner-route-ana', 'demo-examiner-route-luis'].forEach((key) => {
    const info = vm.runInContext(`(() => {
      const r = demoRouteFor('${key}', 1700000000000);
      const clean = cleanRoutePoints(r.points);
      const first = clean[0];
      const last = clean[clean.length - 1];
      return { n: r.points.length, clean: clean.length, m: routeDistanceM(clean), straight: routeDistanceM([first, last]), same: JSON.stringify(r) === JSON.stringify(demoRouteFor('${key}', 1700000000000)) };
    })()`, context);
    assert.ok(info.n >= 100 && info.n <= 300 && info.clean === info.n, key + ' puntos: ' + info.n + '/' + info.clean);
    assert.ok(info.m > 2000 && info.m > info.straight * 1.5, key + ' debe ser larga y con giros: ' + Math.round(info.m));
    assert.ok(info.same, 'la demo debe ser determinista');
  });
});

function loadVoiceContext() {
  const files = ['03-utilidades.js', '01-catalogo-de-habilidades.js', '02-simulacion-de-examen.js', '28-voz.js'];
  const context = vm.createContext({ window: {}, document: {}, console, Intl, TextEncoder, btoa, Uint8Array });
  files.forEach((name) => {
    const source = fs.readFileSync(path.join(ROOT, 'src', 'js', name), 'utf8');
    vm.runInContext(source, context, { filename: name });
  });
  return context;
}

test('voice control module is registered, disabled and keeps draft safety', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'manifest.json'), 'utf8'));
  const index = manifest.js.indexOf('28-voz.js');
  assert.ok(index > 0, '28-voz.js debe estar registrado en src/manifest.json');
  assert.strictEqual(manifest.js[index + 1], '27-init.js', '28-voz.js debe ir justo antes de 27-init.js');
  const source = fs.readFileSync(path.join(ROOT, 'src', 'js', '28-voz.js'), 'utf8');
  assert.ok(/const VOICE_ENABLED = false;/.test(source), 'el control por voz debe estar desactivado');
  assert.ok(source.includes('window.rumboVoiceResult'));
  assert.ok(source.includes('window.rumboVoiceError'));
  assert.ok(source.includes('unsavedDraftMessage'), 'la navegación por voz debe respetar los borradores sin guardar');
  assert.ok(source.includes('discardUnsavedDrafts'));
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('const VOICE_ENABLED = false;'));
  assert.ok(/data-action="voice-listen"/.test(html), 'debe existir el botón del micrófono');
});

test('voice parser navigates, picks students and marks places', () => {
  const context = loadVoiceContext();
  const info = vm.runInContext(`(() => {
    const students = [
      { id: 's1', name: 'Lucía Fernández' },
      { id: 's2', name: 'Mario Gil' },
      { id: 's3', name: 'Lucía Pérez' }
    ];
    const places = [
      { id: 'p1', name: 'Explanada del puerto' },
      { id: 'p2', name: 'Polígono industrial' }
    ];
    const run = (text) => interpretVoiceCommand(text, { students, places });
    return {
      home: run('ir al inicio'),
      settings: run('ajustes'),
      placesNav: run('ir a lugares'),
      sim: run('simulación'),
      back: run('volver atrás'),
      evalStudent: run('evaluar a Mario'),
      simStudent: run('simulación de Mario'),
      studentFile: run('ficha de Mario'),
      ambiguous: run('evaluar a Lucía'),
      placeAdd: run('marcar lugar Explanada'),
      placeRemove: run('quitar lugar polígono'),
      placeMissing: run('marcar lugar inexistente')
    };
  })()`, context);
  assert.strictEqual(info.home.type, 'navigate');
  assert.strictEqual(info.home.hash, '#/inicio');
  assert.strictEqual(info.settings.hash, '#/ajustes');
  assert.strictEqual(info.placesNav.hash, '#/lugares');
  assert.strictEqual(info.sim.hash, '#/simulacion');
  assert.strictEqual(info.back.type, 'back');
  assert.strictEqual(info.evalStudent.hash, '#/evaluar/s2');
  assert.strictEqual(info.simStudent.hash, '#/simulacion/nueva/s2');
  assert.strictEqual(info.studentFile.hash, '#/alumno/s2');
  assert.strictEqual(info.ambiguous.ok, false);
  assert.strictEqual(info.ambiguous.type, 'ambiguous');
  assert.strictEqual(info.placeAdd.ok, true);
  assert.strictEqual(info.placeAdd.type, 'place');
  assert.strictEqual(info.placeAdd.action, 'add');
  assert.strictEqual(info.placeAdd.placeId, 'p1');
  assert.strictEqual(info.placeRemove.action, 'remove');
  assert.strictEqual(info.placeRemove.placeId, 'p2');
  assert.strictEqual(info.placeMissing.ok, false);
});

test('voice parser dictates evaluation scores with category disambiguation', () => {
  const context = loadVoiceContext();
  const info = vm.runInContext(`(() => {
    const run = (text) => interpretVoiceCommand(text, { students: [], places: [] });
    return {
      bien: run('observación en glorietas bien'),
      mejorable: run('señalización en intersecciones mejorable'),
      falla: run('carril adecuado falla'),
      clear: run('quitar carril adecuado'),
      notFound: run('habilidad inventada bien')
    };
  })()`, context);
  assert.strictEqual(info.bien.ok, true);
  assert.strictEqual(info.bien.type, 'score');
  assert.strictEqual(info.bien.skillId, 'glo_observacion');
  assert.strictEqual(info.bien.value, 2);
  assert.strictEqual(info.mejorable.skillId, 'int_senalizacion');
  assert.strictEqual(info.mejorable.value, 1);
  assert.strictEqual(info.falla.skillId, 'pro_carril');
  assert.strictEqual(info.falla.value, 0);
  assert.strictEqual(info.clear.skillId, 'pro_carril');
  assert.strictEqual(info.clear.value, null);
  assert.strictEqual(info.notFound.ok, false);
});

test('voice parser dictates simulation faults and severities', () => {
  const context = loadVoiceContext();
  const info = vm.runInContext(`(() => {
    const run = (text) => interpretVoiceCommand(text, { students: [], places: [] });
    return {
      add: run('carril adecuado leve'),
      cat: run('velocidad en intersecciones deficiente'),
      elim: run('separación lateral eliminatoria'),
      remove: run('quitar carril adecuado leve'),
      spokenId: run('cuatro punto uno leve'),
      singleSev: run('utilizacion de los mandos'),
      needSev: run('senalizacion variable'),
      ambiguous: run('observación leve'),
      unknown: run('bla bla')
    };
  })()`, context);
  assert.strictEqual(info.add.ok, true);
  assert.strictEqual(info.add.type, 'fault');
  assert.strictEqual(info.add.faultId, '4.1');
  assert.strictEqual(info.add.severity, 'leve');
  assert.strictEqual(info.add.action, 'add');
  assert.strictEqual(info.cat.faultId, '7.4');
  assert.strictEqual(info.cat.severity, 'deficiente');
  assert.strictEqual(info.elim.faultId, '4.3');
  assert.strictEqual(info.elim.severity, 'eliminatoria');
  assert.strictEqual(info.remove.action, 'remove');
  assert.strictEqual(info.remove.faultId, '4.1');
  assert.strictEqual(info.spokenId.faultId, '4.1');
  assert.strictEqual(info.singleSev.faultId, '12.1');
  assert.strictEqual(info.singleSev.severity, 'eliminatoria');
  assert.strictEqual(info.needSev.ok, false);
  assert.strictEqual(info.needSev.type, 'need-severity');
  assert.ok(/leve/.test(info.needSev.message) && /eliminatoria/.test(info.needSev.message));
  assert.strictEqual(info.ambiguous.ok, false);
  assert.strictEqual(info.ambiguous.type, 'ambiguous');
  assert.strictEqual(info.unknown.ok, false);
});

test('Android voice control is enabled and can reach the recognition service', () => {
  const java = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'es', 'rumbo', 'practicas', 'MainActivity.java'), 'utf8');
  ['AndroidVoice', 'SpeechRecognizer', 'EXTRA_PREFER_OFFLINE', 'RECORD_AUDIO', 'REQ_VOICE_PERMISSION',
    'rumboVoiceResult', 'rumboVoiceError', 'startListening', 'stopListening', 'destroy', 'isAvailable',
    'createOnDeviceSpeechRecognizer'].forEach((token) => {
    assert.ok(java.includes(token), 'falta ' + token + ' en MainActivity.java');
  });
  assert.ok(/REQ_VOICE_PERMISSION\s*=\s*1007/.test(java));
  const manifest = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  assert.ok(manifest.includes('android.permission.RECORD_AUDIO'));
  assert.ok(manifest.includes('android.speech.RecognitionService'), 'falta <queries> del reconocimiento');
  const voice = fs.readFileSync(path.join(ROOT, 'src', 'js', '28-voz.js'), 'utf8');
  assert.ok(voice.includes('const VOICE_ENABLED = false;'));
});

test('version code is bumped past the previous 1.6 (code 6) APK', () => {
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  assert.ok(version.versionCode > 6, 'versionCode debe ser mayor que 6 para instalar sobre la 1.6');
  assert.ok(version.versionName === '2.4.2', 'versionName debe ser 2.4.2');
});

test('release APK signing uses a dedicated keystore config instead of the debug key', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.scripts['keystore:release'], 'falta script keystore:release');
  assert.ok(pkg.scripts['build:apk:release'], 'falta script build:apk:release');
  const keystoreScript = path.join(ROOT, 'scripts', 'release-keystore.js');
  assert.ok(fs.existsSync(keystoreScript), 'falta scripts/release-keystore.js');
  const buildSource = fs.readFileSync(path.join(ROOT, 'scripts', 'build-apk.js'), 'utf8');
  assert.ok(buildSource.includes('resolveSigningOptions'));
  assert.ok(buildSource.includes('require.main === module'));

  const buildApk = require('../scripts/build-apk.js');
  assert.strictEqual(typeof buildApk.resolveSigningOptions, 'function');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rumbo-signing-'));
  try {
    const ks = path.join(tmp, 'release.keystore');
    fs.writeFileSync(ks, 'x');
    const cfg = path.join(tmp, 'release.json');
    fs.writeFileSync(cfg, JSON.stringify({
      keystore: ks,
      storePassword: 'secret',
      keyAlias: 'rumbo',
      keyPassword: 'secret'
    }));
    const release = buildApk.resolveSigningOptions({ release: true, configPath: cfg });
    assert.strictEqual(release.mode, 'release');
    assert.strictEqual(release.keystore, ks);
    assert.strictEqual(release.keyAlias, 'rumbo');
    assert.strictEqual(release.ksPass, 'secret');
    assert.strictEqual(release.keyPass, 'secret');
    assert.throws(
      () => buildApk.resolveSigningOptions({ release: true, configPath: path.join(tmp, 'missing.json') }),
      /keystore:release/
    );
    const debug = buildApk.resolveSigningOptions({ release: false });
    assert.strictEqual(debug.mode, 'debug');
    assert.ok(debug.keystore.endsWith(path.join('.android', 'debug.keystore')));

    const releaseScript = require('../scripts/release-keystore.js');
    assert.strictEqual(typeof releaseScript.generatePassword, 'function');
    const pass = releaseScript.generatePassword();
    assert.ok(pass.length >= 24 && /^[A-Za-z0-9]+$/.test(pass));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('publishing copies only public files and never keys or build output', () => {
  const { copyProject } = require('../scripts/publicar.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rumbo-publish-'));
  try {
    const from = path.join(tmp, 'from');
    const to = path.join(tmp, 'to');
    ['src/a.js', 'android/app/b.java', 'android/build/x.txt', 'android/release.json', 'scripts/release.keystore', '_copia/c.js', 'dist/d.apk', 'README.md', 'notas.txt'].forEach((name) => {
      fs.mkdirSync(path.dirname(path.join(from, name)), { recursive: true });
      fs.writeFileSync(path.join(from, name), 'x');
    });
    copyProject(from, to);
    const list = fs.readdirSync(to, { recursive: true }).filter((n) => fs.statSync(path.join(to, n)).isFile()).map((n) => n.split(path.sep).join('/')).sort();
    assert.deepStrictEqual(list, ['README.md', 'android/app/b.java', 'src/a.js']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Android keeps a single copy of the app open', () => {
  const manifest = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  assert.ok(/android:name="\.MainActivity"[^>]*android:launchMode="singleTask"/.test(manifest));
});

test('Android back button asks for confirmation when pressed twice in a row', () => {
  const java = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/java/es/rumbo/practicas/MainActivity.java'), 'utf8');
  assert.ok(java.includes('BACK_DOUBLE_PRESS_MS'));
  assert.ok(java.includes('¿Cerrar la aplicación?'));
  assert.ok(java.includes('Pulsa atrás otra vez para salir'));
});

test('exam notes screen is private, limited to the DGT and exposes no bridge', () => {
  const dir = path.join(__dirname, '..', 'android/app/src/main');
  const java = fs.readFileSync(path.join(dir, 'java/es/rumbo/practicas/DgtNotesActivity.java'), 'utf8');
  assert.ok(!java.includes('addJavascriptInterface'));
  assert.ok(java.includes('.dgt.gob.es'));
  const manifest = fs.readFileSync(path.join(dir, 'AndroidManifest.xml'), 'utf8');
  assert.ok(/android:name=".DgtNotesActivity"[^>]*android:exported="false"/.test(manifest));
});

test('src manifest lists existing files and build is reproducible', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'manifest.json'), 'utf8'));
  manifest.css.forEach((name) => assert.ok(fs.existsSync(path.join(ROOT, 'src', 'styles', name)), name));
  manifest.js.forEach((name) => assert.ok(fs.existsSync(path.join(ROOT, 'src', 'js', name)), name));
  const { build } = require('../scripts/build.js');
  const before = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const result = build({});
  const after = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.strictEqual(before, after);
  assert.strictEqual(result.bytes, Buffer.byteLength(after, 'utf8'));
});

if (!process.exitCode) console.log('\nUNIT SUMMARY: ' + passed + '/' + passed + ' passed');
