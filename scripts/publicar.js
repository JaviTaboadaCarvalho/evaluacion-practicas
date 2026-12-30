'use strict';

/**
 * Prueba, genera el APK firmado, sube el código a GitHub y publica la Release.
 * Uso: node scripts/publicar.js                 (todo)
 *      node scripts/publicar.js --sin-publicar  (solo pruebas y APK firmado)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SLUG = 'JaviTaboadaCarvalho/evaluacion-practicas';
/* Repositorio público con los APK: es el que consulta la app desde la 2.4.1. */
const RELEASES_SLUG = 'JaviTaboadaCarvalho/evaluacion-practicas-releases';
const APK = path.join(ROOT, 'dist', 'evaluacion-practicas.apk');
/* Certificado de la Release 1.5: con otro, los móviles no podrían actualizar. */
const CERT_SHA256 = '4bb4b99abdce9bc561869327df4efe15e2ad131657f04e4ce35a7404e5d53616';

/* Lista cerrada de lo que se publica. Nada fuera de aquí sale del equipo. */
const PUBLIC_FILES = ['.gitignore', 'README.md', 'index.html', 'package.json', 'sw.js', 'version.json', 'PUBLICAR.bat', 'CHANGELOG.md'];
const PUBLIC_DIRS = ['.github', 'android', 'assets', 'docs', 'scripts', 'src', 'tests'];
const PRIVATE = /^(build|\.gradle|\.idea|\.tmp|\.shots|node_modules|local\.properties|release\.json|keystore\.properties|\.env.*)$|\.(keystore|jks|p12|pem|log|apk)$/i;

function copyProject(from, to) {
  fs.mkdirSync(to, { recursive: true });
  PUBLIC_FILES.forEach((name) => {
    const source = path.join(from, name);
    if (fs.existsSync(source)) fs.copyFileSync(source, path.join(to, name));
  });
  PUBLIC_DIRS.forEach((name) => {
    const source = path.join(from, name);
    if (!fs.existsSync(source)) return;
    fs.rmSync(path.join(to, name), { recursive: true, force: true });
    fs.cpSync(source, path.join(to, name), { recursive: true, filter: (file) => !PRIVATE.test(path.basename(file)) });
  });
}

/* SHA-256 del certificado del bloque de firma v2/v3 del APK. */
function certSha256(file) {
  const data = fs.readFileSync(file);
  const eocd = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const central = data.readUInt32LE(eocd + 16);
  if (data.toString('latin1', central - 16, central) !== 'APK Sig Block 42') throw new Error('El APK no tiene firma v2');
  let pos = central - Number(data.readBigUInt64LE(central - 24));
  const first = (buf, at) => buf.subarray(at + 4, at + 4 + buf.readUInt32LE(at));
  while (pos < central - 24) {
    const size = Number(data.readBigUInt64LE(pos));
    const id = data.readUInt32LE(pos + 8);
    if (id === 0x7109871a || id === 0xf05368c0) {
      const signer = first(first(data.subarray(pos + 12, pos + 8 + size), 0), 0);
      const signed = first(signer, 0);
      const certs = first(signed, 4 + signed.readUInt32LE(0));
      return crypto.createHash('sha256').update(first(certs, 0)).digest('hex');
    }
    pos += 8 + size;
  }
  throw new Error('No se encontró el certificado del APK');
}

function run(command, args, options) {
  const result = spawnSync(command, args, Object.assign({ cwd: ROOT, stdio: 'inherit' }, options));
  if (result.error || result.status !== 0) throw new Error('Falló: ' + command + ' ' + args.join(' '));
  return result;
}

function ok(command, args) {
  return spawnSync(command, args, { cwd: ROOT, stdio: 'ignore' }).status === 0;
}

/* El repositorio de descargas solo lleva un README y las Releases. */
function ensureReleasesRepo() {
  if (!ok('gh', ['repo', 'view', RELEASES_SLUG])) {
    run('gh', ['repo', 'create', RELEASES_SLUG, '--public', '--description', 'Descargas de la app Evaluación Prácticas (Android)']);
  }
  if (ok('gh', ['api', 'repos/' + RELEASES_SLUG + '/contents/README.md'])) return;
  const readme = fs.readFileSync(path.join(ROOT, 'docs', 'releases-README.md'));
  run('gh', ['api', '-X', 'PUT', 'repos/' + RELEASES_SLUG + '/contents/README.md',
    '-f', 'message=README', '-f', 'content=' + readme.toString('base64'), '--silent']);
}

/*
 * Mientras el repositorio del código siga siendo público se publica en los dos,
 * para que las apps 2.4 o anteriores puedan actualizarse. Al hacerlo privado, solo en el de descargas.
 */
function releaseTargets() {
  const result = spawnSync('gh', ['repo', 'view', SLUG, '--json', 'visibility', '--jq', '.visibility'], { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) throw new Error('No se pudo consultar el repositorio ' + SLUG);
  return result.stdout.trim().toUpperCase() === 'PUBLIC' ? [RELEASES_SLUG, SLUG] : [RELEASES_SLUG];
}

/* Las notas de la Release salen del apartado de esa versión en CHANGELOG.md. */
function releaseNotes(version) {
  const file = path.join(ROOT, 'CHANGELOG.md');
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r/g, '') : '';
  const section = text.split(/^## /m).find((part) => part.split('\n')[0].trim() === version);
  if (!section) throw new Error('Añade en CHANGELOG.md el apartado "## ' + version + '" antes de publicar.');
  return section.slice(section.indexOf('\n') + 1).trim();
}

function main() {
  const publish = !process.argv.includes('--sin-publicar');
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8')).versionName;
  const notes = releaseNotes(version);

  if (publish) {
    if (!ok('git', ['--version'])) throw new Error('Falta Git. Instálalo con: winget install Git.Git');
    if (!ok('gh', ['--version'])) throw new Error('Falta GitHub CLI. Instálalo con: winget install GitHub.cli  (y abre de nuevo este archivo)');
    if (!ok('gh', ['auth', 'status'])) run('gh', ['auth', 'login', '--web', '--git-protocol', 'https']);
    if (!ok('git', ['config', 'user.email'])) throw new Error('Configura Git: git config --global user.name "TuNombre"  y  git config --global user.email "tu@correo"');
  }
  /* Si un intento anterior se quedó a medias, solo se publica donde falta. */
  const pending = publish
    ? releaseTargets().filter((slug) => !ok('gh', ['release', 'view', version, '--repo', slug]))
    : [];
  if (publish && !pending.length) throw new Error('La Release ' + version + ' ya existe.');

  ['tests/unit.test.js', 'tests/validate-app.js', 'tests/check-copies.js'].forEach((test) => run(process.execPath, [test]));
  run(process.execPath, ['scripts/build-apk.js', '--release']);
  run(process.execPath, ['scripts/verify-apk.js']);
  if (certSha256(APK) !== CERT_SHA256) throw new Error('El APK no está firmado con el mismo keystore que la Release 1.5. No se publica.');
  console.log('\nAPK ' + version + ' firmado correctamente: ' + APK);
  if (!publish) return;

  const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'publicar-'));
  const git = ['-c', 'core.autocrlf=false', '-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential'];
  run('git', git.concat(['clone', '--depth', '1', 'https://github.com/' + SLUG + '.git', clone]));
  copyProject(ROOT, clone);
  run('git', git.concat(['add', '-A']), { cwd: clone });
  if (spawnSync('git', ['diff', '--cached', '--quiet'], { cwd: clone }).status !== 0) {
    run('git', git.concat(['commit', '-m', 'Version ' + version]), { cwd: clone });
    run('git', git.concat(['push', 'origin', 'HEAD:main']), { cwd: clone });
  }
  ensureReleasesRepo();
  pending.forEach((slug) => {
    const target = slug === SLUG ? ['--target', 'main'] : [];
    run('gh', ['release', 'create', version, APK, '--repo', slug].concat(target, ['--latest',
      '--title', 'Version ' + version,
      '--notes', notes]));
  });

  const localCopy = path.join(ROOT, '..', 'evaluacion-practicas-repo');
  if (fs.existsSync(localCopy)) copyProject(ROOT, localCopy);
  console.log('\nPublicada la versión ' + version + ': https://github.com/' + RELEASES_SLUG + '/releases/latest');
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error('\nERROR: ' + err.message);
    process.exitCode = 1;
  }
}

module.exports = { copyProject, certSha256, releaseNotes, CERT_SHA256 };
