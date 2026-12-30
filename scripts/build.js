'use strict';

/**
 * Build de la app web:
 *   src/styles/*.css + src/js/*.js + src/index.template.html -> index.html
 * y sincroniza assets/www/index.html (copia byte a byte) y sw.js.
 *
 * Uso:
 *   node scripts/build.js            (build normal)
 *   node scripts/build.js --bump-sw  (sube la versión de caché del SW antes de copiar)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readVersion } = require('./version.js');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const TEMPLATE_PATH = path.join(SRC, 'index.template.html');
const MANIFEST_PATH = path.join(SRC, 'manifest.json');
const OUT_PATH = path.join(ROOT, 'index.html');
const ASSET_PATH = path.join(ROOT, 'assets', 'www', 'index.html');
const SW_ROOT = path.join(ROOT, 'sw.js');
const SW_ASSET = path.join(ROOT, 'assets', 'www', 'sw.js');
const ANDROID_ASSET_HTML = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'www', 'index.html');
const ANDROID_ASSET_SW = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'www', 'sw.js');

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function sha256Base64(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('base64');
}

function bumpServiceWorkerCache() {
  if (!fs.existsSync(SW_ROOT)) return '';
  const sw = read(SW_ROOT);
  const match = sw.match(/evaluacion-practicas-v(\d+)/);
  if (!match) throw new Error('No se encontró la versión de caché en sw.js');
  const next = 'evaluacion-practicas-v' + (Number(match[1]) + 1);
  const updated = sw.replace(/evaluacion-practicas-v\d+/g, next);
  write(SW_ROOT, updated);
  return next;
}

function buildCsp(html) {
  // CSP estricta: sin conexiones externas, sin recursos remotos y scripts inline
  // autorizados por hash SHA-256 (se recalcula en cada build).
  const scriptHashes = [];
  const re = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (m[1].length) scriptHashes.push("'sha256-" + sha256Base64(m[1]) + "'");
  }
  return [
    "default-src 'none'",
    "script-src " + scriptHashes.join(' '),
    "style-src 'unsafe-inline'",
    "img-src 'self' data: blob: https://tile.openstreetmap.org",
    "font-src 'self' data:",
    "connect-src 'none'",
    "media-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "worker-src 'self'",
    "manifest-src 'self'"
  ].join('; ');
}

function build(options) {
  const opts = options || {};
  const version = readVersion();
  const manifest = JSON.parse(read(MANIFEST_PATH));
  const css = manifest.css.map((name) => read(path.join(SRC, 'styles', name))).join('');
  const safety = read(path.join(SRC, 'js', 'safety.js'));
  const scripts = manifest.js.map((name) => read(path.join(SRC, 'js', name))).join('');

  let template = read(TEMPLATE_PATH);
  if (!template.includes('@@STYLES@@') || !template.includes('@@SAFETY@@') || !template.includes('@@SCRIPTS@@')) {
    throw new Error('La plantilla no contiene los marcadores esperados');
  }
  template = template
    .replace('@@STYLES@@', () => css)
    .replace('@@SAFETY@@', () => safety)
    .replace('@@SCRIPTS@@', () => scripts);

  // Versión inyectada desde version.json (única fuente de verdad).
  template = template
    .replace(/@@APP_VERSION_NAME@@/g, () => version.versionName)
    .replace(/@@APP_VERSION_CODE@@/g, () => String(version.versionCode));
  if (template.includes('@@APP_VERSION')) {
    throw new Error('Quedan marcadores de versión sin sustituir en la plantilla');
  }

  if (template.includes('@@CSP@@')) {
    template = template.replace('@@CSP@@', () => {
      const csp = buildCsp(template);
      return '<meta http-equiv="Content-Security-Policy" content="' + csp + '">';
    });
  }

  if (opts.bumpSw) {
    const next = bumpServiceWorkerCache();
    if (next) console.log('Service Worker cache ->', next);
  }

  write(OUT_PATH, template);
  write(ASSET_PATH, template);
  write(ANDROID_ASSET_HTML, template);
  if (fs.existsSync(SW_ROOT)) {
    const sw = read(SW_ROOT);
    if (!fs.existsSync(SW_ASSET) || read(SW_ASSET) !== sw) write(SW_ASSET, sw);
    if (!fs.existsSync(ANDROID_ASSET_SW) || read(ANDROID_ASSET_SW) !== sw) write(ANDROID_ASSET_SW, sw);
  }

  const hash = crypto.createHash('sha256').update(template, 'utf8').digest('hex');
  console.log('index.html:', Buffer.byteLength(template, 'utf8'), 'bytes, sha256', hash);
  console.log('assets/www/index.html sincronizado (web + Android).');
  return { bytes: Buffer.byteLength(template, 'utf8'), sha256: hash };
}

if (require.main === module) {
  build({ bumpSw: process.argv.includes('--bump-sw') });
}

module.exports = { build, buildCsp };
