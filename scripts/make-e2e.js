'use strict';

/**
 * Genera tests/e2e-full.js a partir de la suite base y las pruebas extendidas.
 * Uso: node scripts/make-e2e.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TESTS = path.join(ROOT, 'tests');
const base = fs.readFileSync(path.join(TESTS, 'e2e-test.js'), 'utf8');
const extended = fs.readFileSync(path.join(TESTS, 'e2e-extended.js'), 'utf8');
const marker = '    // Console errors check';
const idx = base.indexOf(marker);
if (idx === -1) throw new Error('No se encontró el marcador de pruebas extendidas');
const wrapped = '\n    {\n' + extended + '\n    }\n\n';
const out = base.slice(0, idx) + wrapped + base.slice(idx);
fs.writeFileSync(path.join(TESTS, 'e2e-full.js'), out, 'utf8');
console.log('e2e-full.js generado:', out.length, 'caracteres');
