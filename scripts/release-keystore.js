'use strict';

/**
 * Genera un keystore de release propio para firmar los APK de Evaluación
 * Prácticas y guarda su configuración junto a él.
 *
 * Por defecto se guarda fuera del proyecto, en ~/.rumbo-practicas/:
 *   release.keystore  clave privada (¡no compartir!)
 *   release.json      configuración que lee scripts/build-apk.js --release
 *
 * Uso:
 *   node scripts/release-keystore.js [--dir <carpeta>]
 *
 * Variables opcionales:
 *   RUMBO_RELEASE_DIR  Carpeta alternativa para el keystore y su configuración.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const KEY_ALIAS = 'rumbo';
const KEY_SIZE = 4096;
const VALIDITY_DAYS = 10000;
const PASSWORD_LENGTH = 32;
// Sin caracteres ambiguos (0/O, 1/l/I) para que la contraseña se pueda copiar sin errores.
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function fail(message) {
  console.error('ERROR: ' + message);
  process.exit(1);
}

function exists(p) {
  return Boolean(p) && fs.existsSync(p);
}

function findJdk() {
  const candidates = [
    process.env.JAVA_HOME,
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    'C:\\Program Files\\Android\\Android Studio\\jre',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Android Studio', 'jbr')
  ].filter(Boolean);
  for (const home of candidates) {
    const keytool = path.join(home, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');
    if (exists(keytool)) return home;
  }
  throw new Error('No se encontró un JDK con keytool (define JAVA_HOME).');
}

function tool(base, name) {
  const win = path.join(base, name + '.exe');
  if (exists(win)) return win;
  const plain = path.join(base, name);
  if (exists(plain)) return plain;
  throw new Error('Herramienta no encontrada: ' + name + ' en ' + base);
}

function defaultReleaseDir() {
  return process.env.RUMBO_RELEASE_DIR
    ? path.resolve(process.env.RUMBO_RELEASE_DIR)
    : path.join(os.homedir(), '.rumbo-practicas');
}

function releasePaths(dir) {
  const base = path.resolve(dir || defaultReleaseDir());
  return {
    dir: base,
    keystore: path.join(base, 'release.keystore'),
    config: path.join(base, 'release.json')
  };
}

function generatePassword(length) {
  const size = Number.isInteger(length) && length > 0 ? length : PASSWORD_LENGTH;
  const alphabet = PASSWORD_ALPHABET;
  const limit = 256 - (256 % alphabet.length);
  const chars = [];
  while (chars.length < size) {
    const bytes = crypto.randomBytes(size * 2);
    for (const byte of bytes) {
      if (byte >= limit) continue;
      chars.push(alphabet[byte % alphabet.length]);
      if (chars.length === size) break;
    }
  }
  return chars.join('');
}

function createReleaseKeystore(options) {
  const opts = options || {};
  const paths = releasePaths(opts.dir);
  const hasConfig = exists(paths.config);
  const hasKeystore = exists(paths.keystore);

  if (hasConfig && hasKeystore) {
    return { created: false, dir: paths.dir, keystore: paths.keystore, config: paths.config, alias: KEY_ALIAS };
  }
  if (hasConfig || hasKeystore) {
    throw new Error(
      'El keystore de release está incompleto en ' + paths.dir +
      '. Restaura tu copia de seguridad o elimina ambos archivos antes de generar uno nuevo.'
    );
  }

  const jdk = findJdk();
  const keytool = tool(path.join(jdk, 'bin'), 'keytool');
  const password = generatePassword(PASSWORD_LENGTH);

  fs.mkdirSync(paths.dir, { recursive: true });
  const args = [
    '-genkeypair',
    '-keystore', paths.keystore,
    '-storetype', 'PKCS12',
    '-alias', KEY_ALIAS,
    '-keyalg', 'RSA',
    '-keysize', String(KEY_SIZE),
    '-validity', String(VALIDITY_DAYS),
    '-storepass', password,
    '-keypass', password,
    '-dname', 'CN=Evaluacion Practicas, OU=Release, O=Rumbo, C=ES'
  ];
  const result = spawnSync(keytool, args, { encoding: 'utf8', env: process.env });
  if (result.error) {
    throw new Error('No se pudo ejecutar keytool: ' + result.error.message);
  }
  if (result.status !== 0) {
    try {
      fs.rmSync(paths.keystore, { force: true });
    } catch (err) {
      /* Limpieza best-effort. */
    }
    const detail = String(result.stderr || result.stdout || '').trim();
    throw new Error('keytool falló al generar el keystore' + (detail ? ': ' + detail : '.'));
  }

  const config = {
    keystore: paths.keystore,
    storePassword: password,
    keyAlias: KEY_ALIAS,
    keyPassword: password
  };
  try {
    fs.writeFileSync(paths.config, JSON.stringify(config, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(paths.config, 0o600);
    } catch (err) {
      /* En Windows el modo POSIX no aplica. */
    }
  } catch (err) {
    for (const file of [paths.keystore, paths.config]) {
      try {
        fs.rmSync(file, { force: true });
      } catch (cleanupErr) {
        /* Limpieza best-effort. */
      }
    }
    throw new Error('No se pudo guardar la configuración del keystore: ' + err.message);
  }

  return { created: true, dir: paths.dir, keystore: paths.keystore, config: paths.config, alias: KEY_ALIAS };
}

function parseArgs(argv) {
  let dir = '';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dir') {
      dir = argv[++i] || '';
      if (!dir) throw new Error('Falta la ruta después de --dir.');
    } else if (arg.startsWith('--dir=')) {
      dir = arg.slice('--dir='.length);
      if (!dir) throw new Error('Falta la ruta después de --dir=.');
    } else {
      throw new Error('Opción no reconocida: ' + arg);
    }
  }
  return { dir };
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    fail(err.message);
    return;
  }
  let result;
  try {
    result = createReleaseKeystore({ dir: args.dir || undefined });
  } catch (err) {
    fail(err.message);
    return;
  }
  if (result.created) {
    console.log('Keystore de release creado: ' + result.keystore);
    console.log('Configuración guardada en: ' + result.config);
    console.log('Alias: ' + result.alias);
    console.log('');
    console.log('IMPORTANTE: guarda una copia de seguridad de los dos archivos en un lugar seguro.');
    console.log('Sin ellos no podrás publicar actualizaciones que instalen sobre esta app.');
    console.log('No compartas el keystore ni la configuración: permiten firmar APKs como esta app.');
    console.log('');
    console.log('Siguiente paso: npm run build:apk:release');
  } else {
    console.log('Ya existe un keystore de release en: ' + result.keystore);
    console.log('Configuración: ' + result.config);
    console.log('No se ha modificado. Si quieres otro, usa --dir <carpeta>.');
  }
}

if (require.main === module) main();

module.exports = {
  KEY_ALIAS,
  generatePassword,
  createReleaseKeystore,
  releasePaths,
  defaultReleaseDir
};
