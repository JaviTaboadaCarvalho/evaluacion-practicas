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
  assert.ok(/wakeLock\.acquire\(\)/.test(java));
  assert.ok(!/wakeLock\.acquire\(\s*4\s*\*\s*60\s*\*\s*60\s*\*\s*1000L\s*\)/.test(java));
  assert.ok(!/4\s*\*\s*60\s*\*\s*60/.test(java));
  assert.ok(java.includes('shouldSendLocation'));
  assert.ok(java.includes('distanceBetween'));
  assert.ok(!java.includes('ROUTE_MAX_POINTS'));
});

test('version code is bumped past the published 1.4 (code 4) APK', () => {
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  assert.ok(version.versionCode > 4, 'versionCode debe ser mayor que 4 para instalar sobre la 1.4');
  assert.ok(version.versionName === '1.5', 'versionName debe ser 1.5 para la corrección del selector de copia');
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
