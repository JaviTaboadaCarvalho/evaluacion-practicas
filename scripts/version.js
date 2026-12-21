'use strict';

/**
 * Fuente única de la versión de la app (versionCode / versionName).
 * La usan build.js (web), build-apk.js (aapt2) y los tests de sincronía.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const VERSION_FILE = path.join(ROOT, 'version.json');

function readVersion() {
  const data = JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'));
  const versionCode = Number(data.versionCode);
  const versionName = String(data.versionName == null ? '' : data.versionName).trim();
  if (!Number.isInteger(versionCode) || versionCode < 1) {
    throw new Error('versionCode inválido en version.json');
  }
  if (!/^\d+(\.\d+){0,3}$/.test(versionName)) {
    throw new Error('versionName inválido en version.json (formato X.Y)');
  }
  return { versionCode, versionName };
}

module.exports = { readVersion, VERSION_FILE };
