'use strict';

/**
 * Verifica el APK firmado de Evaluación Prácticas:
 *  - firma válida (apksigner verify)
 *  - badging (paquete, versión, SDK, permisos, actividad lanzadora)
 *  - presencia de assets/www/index.html y classes.dex
 *
 * Uso: node scripts/verify-apk.js [ruta-al-apk]
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const APK = path.resolve(ROOT, process.argv[2] || path.join('dist', 'evaluacion-practicas.apk'));

function findSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'),
    path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk')
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'build-tools'))) return dir;
  }
  return '';
}

function tool(base, name) {
  for (const candidate of [name + '.exe', name + '.bat', name]) {
    const full = path.join(base, candidate);
    if (fs.existsSync(full)) return full;
  }
  throw new Error('Herramienta no encontrada: ' + name);
}

function jdkHome() {
  const candidates = [
    process.env.JAVA_HOME,
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    'C:\\Program Files\\Android\\Android Studio\\jre'
  ].filter(Boolean);
  for (const home of candidates) {
    if (fs.existsSync(path.join(home, 'bin'))) return home;
  }
  return '';
}

function main() {
  if (!fs.existsSync(APK)) {
    console.error('No existe el APK: ' + APK);
    process.exit(1);
  }
  const sdk = findSdk();
  if (!sdk) {
    console.error('No se encontró el SDK de Android.');
    process.exit(1);
  }
  const jdk = jdkHome();
  if (jdk) {
    process.env.JAVA_HOME = jdk;
    process.env.PATH = path.join(jdk, 'bin') + path.delimiter + (process.env.PATH || '');
  }
  const versions = fs.readdirSync(path.join(sdk, 'build-tools')).sort().reverse();
  const preferred = ['36.0.0', '35.0.0', '34.0.0'].filter((v) => versions.includes(v));
  const buildTools = path.join(sdk, 'build-tools', (preferred[0] || versions[0]));
  const java = jdk ? tool(path.join(jdk, 'bin'), 'java') : 'java';
  const jarTool = jdk ? tool(path.join(jdk, 'bin'), 'jar') : 'jar';
  const apksignerJar = path.join(buildTools, 'lib', 'apksigner.jar');
  const aapt2 = tool(buildTools, 'aapt2');
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));

  let ok = true;
  const verify = spawnSync(java, ['-jar', apksignerJar, 'verify', '--verbose', '--print-certs', APK], { encoding: 'utf8' });
  process.stdout.write(verify.stdout || '');
  if (verify.status !== 0) {
    ok = false;
    console.error(verify.stderr || 'Firma inválida');
  }

  const badging = spawnSync(aapt2, ['dump', 'badging', APK], { encoding: 'utf8' });
  if (badging.status !== 0) {
    ok = false;
    console.error(badging.stderr || 'No se pudo leer el badging');
  } else {
    const lines = badging.stdout.split(/\r?\n/).filter((l) => /^(package|sdkVersion|targetSdkVersion|application-label|uses-permission|launchable-activity):/.test(l));
    console.log(lines.join('\n'));
    const text = badging.stdout;
    const checks = {
      package: /package: name='es\.rumbo\.practicas'/.test(text),
      versionCode: text.includes("versionCode='" + version.versionCode + "'"),
      versionName: text.includes("versionName='" + version.versionName + "'"),
      minSdk: /minSdkVersion:'24'|sdkVersion:'24'/.test(text),
      targetSdk: /targetSdkVersion:'34'/.test(text),
      launcher: /launchable-activity: name='es\.rumbo\.practicas\.MainActivity'/.test(text),
      locationPermission: /android\.permission\.ACCESS_FINE_LOCATION/.test(text),
      foregroundLocation: /android\.permission\.FOREGROUND_SERVICE_LOCATION/.test(text),
      internetPermission: /android\.permission\.INTERNET/.test(text),
      installPermission: /android\.permission\.REQUEST_INSTALL_PACKAGES/.test(text),
      noCleartext: !/usesCleartextTraffic='true'/.test(text)
    };
    Object.keys(checks).forEach((key) => {
      console.log((checks[key] ? 'OK   ' : 'FAIL ') + key);
      if (!checks[key]) ok = false;
    });

    const xmltree = spawnSync(aapt2, ['dump', 'xmltree', '--file', 'AndroidManifest.xml', APK], { encoding: 'utf8' });
    const providerOk = xmltree.status === 0 && /UpdateFileProvider/.test(xmltree.stdout) && /es\.rumbo\.practicas\.updates/.test(xmltree.stdout) && /grantUriPermissions/.test(xmltree.stdout);
    console.log((providerOk ? 'OK   ' : 'FAIL ') + 'updateFileProvider');
    if (!providerOk) ok = false;
  }

  const entries = spawnSync(jarTool, ['tf', APK], { encoding: 'utf8', env: process.env });
  if (entries.status !== 0) {
    ok = false;
    console.error('No se pudo listar el contenido del APK con jar.');
  } else {
    const list = entries.stdout.split(/\r?\n/);
    const checks = {
      manifest: list.includes('AndroidManifest.xml'),
      dex: list.includes('classes.dex'),
      webIndex: list.includes('assets/www/index.html'),
      webSw: list.includes('assets/www/sw.js'),
      noBackslashEntries: !list.some((n) => n.includes('\\')),
      launcherIcon: list.some((n) => /^res\/drawable\/ic_launcher\.png$/.test(n) || /ic_launcher/.test(n)),
      statIcon: list.some((n) => /ic_stat_route/.test(n))
    };
    Object.keys(checks).forEach((key) => {
      console.log((checks[key] ? 'OK   ' : 'FAIL ') + key);
      if (!checks[key]) ok = false;
    });
  }

  console.log(ok ? '\nAPK VERIFICADO' : '\nVERIFICACIÓN FALLIDA');
  if (!ok) process.exit(1);
}

main();
