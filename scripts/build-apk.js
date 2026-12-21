'use strict';

/**
 * Compila y firma el APK de Evaluación Prácticas usando directamente las
 * herramientas del SDK de Android (sin Gradle):
 *   aapt2 compile/link -> javac -> d8 -> jar (classes.dex) -> zipalign -> apksigner
 *
 * Uso:
 *   node scripts/build-apk.js            (firma debug o RUMBO_KEYSTORE)
 *   node scripts/build-apk.js --release  (firma con el keystore de release)
 *
 * Variables opcionales:
 *   ANDROID_HOME / ANDROID_SDK_ROOT  Ruta del SDK de Android.
 *   JAVA_HOME                        JDK (por defecto el JBR de Android Studio).
 *   RUMBO_KEYSTORE / RUMBO_KS_PASS / RUMBO_KEY_ALIAS / RUMBO_KEY_PASS
 *                                    Firma personalizada para el build normal.
 *   RUMBO_RELEASE_DIR                Carpeta del keystore de release (por
 *                                    defecto ~/.rumbo-practicas).
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { readVersion } = require('./version.js');
const { releasePaths } = require('./release-keystore.js');

const ROOT = path.resolve(__dirname, '..');
const ANDROID = path.join(ROOT, 'android');
const APP_MAIN = path.join(ANDROID, 'app', 'src', 'main');
const BUILD = path.join(ANDROID, 'build', 'cli');
const DIST = path.join(ROOT, 'dist');
const OUT_APK = path.join(DIST, 'evaluacion-practicas.apk');

function fail(message) {
  console.error('ERROR: ' + message);
  process.exit(1);
}

function exists(p) {
  return Boolean(p) && fs.existsSync(p);
}

/**
 * Resuelve la firma del APK.
 * - release: lee la configuración creada por `npm run keystore:release`.
 * - normal: usa RUMBO_KEYSTORE o, por defecto, el debug.keystore.
 * Lanza un Error con un mensaje claro si falta algo.
 */
function resolveSigningOptions(options) {
  const opts = options || {};
  if (opts.release) {
    const configPath = path.resolve(opts.configPath || releasePaths().config);
    if (!exists(configPath)) {
      throw new Error(
        'No se encontró la configuración del keystore de release (' + configPath +
        '). Ejecuta primero: npm run keystore:release'
      );
    }
    let config;
    try {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (err) {
      throw new Error('No se pudo leer la configuración del keystore de release (' + configPath + '): ' + err.message);
    }
    const keystoreRaw = config && typeof config.keystore === 'string' ? config.keystore.trim() : '';
    const ksPass = config && typeof config.storePassword === 'string' ? config.storePassword : '';
    const keyAlias = config && typeof config.keyAlias === 'string' ? config.keyAlias.trim() : '';
    const keyPass = config && typeof config.keyPassword === 'string' ? config.keyPassword : ksPass;
    if (!keystoreRaw || !ksPass || !keyAlias || !keyPass) {
      throw new Error(
        'La configuración del keystore de release está incompleta (' + configPath +
        '). Restaura tu copia de seguridad o vuelve a ejecutar: npm run keystore:release'
      );
    }
    const keystore = path.isAbsolute(keystoreRaw) ? keystoreRaw : path.resolve(path.dirname(configPath), keystoreRaw);
    if (!exists(keystore)) {
      throw new Error(
        'No se encontró el keystore de release (' + keystore +
        '). Restaura tu copia de seguridad o ejecuta: npm run keystore:release'
      );
    }
    return { mode: 'release', keystore, keyAlias, ksPass, keyPass, configPath };
  }

  const custom = Boolean(process.env.RUMBO_KEYSTORE);
  const keystore = process.env.RUMBO_KEYSTORE || path.join(os.homedir(), '.android', 'debug.keystore');
  if (!exists(keystore)) {
    throw new Error(
      'No se encontró el keystore: ' + keystore +
      '. Define RUMBO_KEYSTORE o, para firmar en release, ejecuta: npm run keystore:release'
    );
  }
  const ksPass = process.env.RUMBO_KS_PASS || 'android';
  const keyAlias = process.env.RUMBO_KEY_ALIAS || 'androiddebugkey';
  const keyPass = process.env.RUMBO_KEY_PASS || ksPass;
  return { mode: custom ? 'custom' : 'debug', keystore, keyAlias, ksPass, keyPass };
}

function parseArgs(argv) {
  let release = false;
  let configPath = '';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--release') {
      release = true;
    } else if (arg === '--debug') {
      release = false;
    } else if (arg === '--config') {
      configPath = argv[++i] || '';
      if (!configPath) throw new Error('Falta la ruta después de --config.');
    } else if (arg.startsWith('--config=')) {
      configPath = arg.slice('--config='.length);
      if (!configPath) throw new Error('Falta la ruta después de --config=.');
    } else {
      throw new Error('Opción no reconocida: ' + arg);
    }
  }
  return { release, configPath };
}

function findSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'),
    path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk'),
    path.join(os.homedir(), 'Android', 'Sdk')
  ].filter(Boolean);
  for (const dir of candidates) {
    if (exists(path.join(dir, 'platforms')) && exists(path.join(dir, 'build-tools'))) return dir;
  }
  fail('No se encontró el SDK de Android (define ANDROID_HOME).');
  return '';
}

function findBuildTools(sdk) {
  const dir = path.join(sdk, 'build-tools');
  const versions = fs.readdirSync(dir).sort().reverse();
  const preferred = ['36.0.0', '35.0.0', '34.0.0'];
  const ordered = preferred.filter((v) => versions.includes(v)).concat(versions);
  for (const v of ordered) {
    const base = path.join(dir, v);
    if (exists(path.join(base, 'aapt2.exe')) || exists(path.join(base, 'aapt2'))) return base;
  }
  fail('No se encontró aapt2 en build-tools.');
  return '';
}

function findPlatform(sdk) {
  const dir = path.join(sdk, 'platforms');
  const versions = fs.readdirSync(dir);
  const preferred = ['android-34', 'android-35', 'android-36'];
  const ordered = preferred.filter((v) => versions.includes(v)).concat(versions.sort().reverse());
  for (const v of ordered) {
    const jar = path.join(dir, v, 'android.jar');
    if (exists(jar)) return jar;
  }
  fail('No se encontró android.jar en platforms.');
  return '';
}

function findJdk() {
  const candidates = [
    process.env.JAVA_HOME,
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    'C:\\Program Files\\Android\\Android Studio\\jre',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Android Studio', 'jbr')
  ].filter(Boolean);
  for (const home of candidates) {
    const javac = path.join(home, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac');
    if (exists(javac)) return home;
  }
  fail('No se encontró un JDK (define JAVA_HOME).');
  return '';
}

function tool(base, name) {
  const win = path.join(base, name + '.exe');
  if (exists(win)) return win;
  const bat = path.join(base, name + '.bat');
  if (exists(bat)) return bat;
  const plain = path.join(base, name);
  if (exists(plain)) return plain;
  fail('Herramienta no encontrada: ' + name + ' en ' + base);
  return '';
}

function run(label, cmd, args, options) {
  const opts = Object.assign({ cwd: ROOT, stdio: 'inherit', env: process.env }, options || {});
  const res = spawnSync(cmd, args, opts);
  if (res.error) fail(label + ': ' + res.error.message);
  if (res.status !== 0) fail(label + ' terminó con código ' + res.status);
}

function walk(dir, filter, out) {
  const list = out || [];
  if (!exists(dir)) return list;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, filter, list);
    else if (!filter || filter(full)) list.push(full);
  }
  return list;
}

// aapt2 en Windows guarda las rutas de assets con "\" si recibe rutas nativas;
// se le pasan siempre con "/" para que el APK use rutas válidas de Android.
function posix(p) {
  return p.replace(/\\/g, '/');
}

function main() {
  let args;
  let signing;
  try {
    args = parseArgs(process.argv.slice(2));
    signing = resolveSigningOptions({ release: args.release, configPath: args.configPath || undefined });
  } catch (err) {
    fail(err.message);
    return;
  }
  console.log('Firma: ' + signing.mode + ' (' + signing.keystore + ')');

  const sdk = findSdk();
  const buildTools = findBuildTools(sdk);
  const androidJar = findPlatform(sdk);
  const jdk = findJdk();
  const jdkBin = path.join(jdk, 'bin');
  process.env.JAVA_HOME = jdk;
  process.env.PATH = jdkBin + path.delimiter + (process.env.PATH || '');

  // 1) Regenera index.html y sincroniza assets web (raíz, assets/www y Android).
  const version = readVersion();
  const { build } = require('./build.js');
  build({});

  // 2) Prepara directorios limpios.
  fs.rmSync(BUILD, { recursive: true, force: true });
  fs.mkdirSync(BUILD, { recursive: true });
  const genDir = path.join(BUILD, 'gen');
  const classesDir = path.join(BUILD, 'classes');
  const dexDir = path.join(BUILD, 'dex');
  const resZip = path.join(BUILD, 'compiled-res.zip');
  const unsignedApk = path.join(BUILD, 'unsigned.apk');
  const withDexApk = path.join(BUILD, 'with-dex.apk');
  const alignedApk = path.join(BUILD, 'aligned.apk');
  fs.mkdirSync(genDir, { recursive: true });
  fs.mkdirSync(classesDir, { recursive: true });
  fs.mkdirSync(dexDir, { recursive: true });
  fs.mkdirSync(DIST, { recursive: true });

  // 3) Recursos con aapt2.
  const aapt2 = tool(buildTools, 'aapt2');
  run('aapt2 compile', aapt2, ['compile', '--dir', posix(path.join(APP_MAIN, 'res')), '-o', posix(resZip)]);

  run('aapt2 link', aapt2, [
    'link',
    '-o', posix(unsignedApk),
    '-I', posix(androidJar),
    '--manifest', posix(path.join(APP_MAIN, 'AndroidManifest.xml')),
    '--java', posix(genDir),
    '--min-sdk-version', '24',
    '--target-sdk-version', '34',
    '--version-code', String(version.versionCode),
    '--version-name', version.versionName,
    '--auto-add-overlay',
    posix(resZip)
  ]);

  // 4) Compila Java (fuentes propias + R.java).
  const sources = walk(path.join(APP_MAIN, 'java'), (f) => f.endsWith('.java'))
    .concat(walk(genDir, (f) => f.endsWith('.java')));
  const sourcesFile = path.join(BUILD, 'sources.txt');
  fs.writeFileSync(sourcesFile, sources.map((f) => '"' + f.replace(/\\/g, '\\\\') + '"').join('\n'), 'utf8');
  const javac = tool(jdkBin, 'javac');
  run('javac', javac, [
    '--release', '8',
    '-Xlint:-options',
    '-encoding', 'UTF-8',
    '-classpath', androidJar,
    '-d', classesDir,
    '@' + sourcesFile
  ]);

  // 5) DEX con d8 (se invoca el jar con java para evitar problemas con .bat).
  const classFiles = walk(classesDir, (f) => f.endsWith('.class'));
  if (!classFiles.length) fail('javac no generó clases.');
  const java = tool(jdkBin, 'java');
  const d8Jar = path.join(buildTools, 'lib', 'd8.jar');
  if (!exists(d8Jar)) fail('No se encontró d8.jar en ' + buildTools);
  run('d8', java, [
    '-Xmx1024m',
    '-cp', d8Jar,
    'com.android.tools.r8.D8',
    '--release',
    '--lib', androidJar,
    '--min-api', '24',
    '--output', dexDir
  ].concat(classFiles));

  // 6) Añade classes.dex y los assets web al APK. Se usa `jar` (y no `-A` de
  //    aapt2) porque en Windows aapt2 mete los assets con "\" en la ruta, lo
  //    que rompe file:///android_asset/...; `jar` siempre usa "/".
  const jar = tool(jdkBin, 'jar');
  const stageDir = path.join(BUILD, 'stage');
  const assetsSrc = path.join(APP_MAIN, 'assets');
  const assetFiles = walk(assetsSrc, null).map((f) => path.relative(assetsSrc, f).replace(/\\/g, '/'));
  if (!assetFiles.length) fail('No hay assets web en ' + assetsSrc);
  for (const rel of assetFiles) {
    const dest = path.join(stageDir, 'assets', rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(assetsSrc, rel), dest);
  }
  fs.copyFileSync(unsignedApk, withDexApk);
  run('jar (classes.dex + assets)', jar, ['--update', '--file', withDexApk, '-C', dexDir, 'classes.dex', '-C', stageDir, 'assets'].concat([]));

  // 7) Alinea y firma.
  const zipalign = tool(buildTools, 'zipalign');
  run('zipalign', zipalign, ['-f', '4', withDexApk, alignedApk]);

  const apksignerJar = path.join(buildTools, 'lib', 'apksigner.jar');
  if (!exists(apksignerJar)) fail('No se encontró apksigner.jar en ' + buildTools);
  run('apksigner sign', java, [
    '-jar', apksignerJar,
    'sign',
    '--ks', signing.keystore,
    '--ks-pass', 'pass:' + signing.ksPass,
    '--key-pass', 'pass:' + signing.keyPass,
    '--ks-key-alias', signing.keyAlias,
    '--min-sdk-version', '24',
    '--v4-signing-enabled', 'false',
    '--out', OUT_APK,
    alignedApk
  ]);

  // 8) Verificación.
  run('apksigner verify', java, ['-jar', apksignerJar, 'verify', '--verbose', '--print-certs', OUT_APK]);
  const stat = fs.statSync(OUT_APK);
  console.log('\nAPK generado (' + signing.mode + '): ' + OUT_APK + ' (' + stat.size + ' bytes)');
}

if (require.main === module) main();

module.exports = { resolveSigningOptions, parseArgs };
