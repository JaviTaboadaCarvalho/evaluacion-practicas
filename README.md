# Evaluación Prácticas

App offline para autoescuelas: evaluación de prácticas de conducir, asistencias por lugar, analítica de examinadores, rutas GPS, informes PNG y copias de seguridad. Funciona como web instalable (PWA) y como APK Android con WebView nativo.

Cambios de cada versión: [CHANGELOG.md](CHANGELOG.md). Cómo publicar: [docs/publicar.md](docs/publicar.md).

## Estructura

```
src/                      Código fuente web (se concatena; no editar index.html a mano)
  index.template.html     Plantilla HTML con placeholders (@@STYLES@@, @@CSP@@, ...)
  manifest.json           Orden de módulos CSS y JS
  styles/                 Hojas de estilo por bloques (01-base ... 04-overlays)
  js/                     Módulos JS (01 ... 28) + safety.js
scripts/
  build.js                Genera index.html, sincroniza assets/www y sw.js; inyecta CSP y versión
  version.js              Lee y valida version.json (fuente única de versión)
  build-apk.js            Compila y firma el APK con las herramientas del SDK (sin Gradle)
  verify-apk.js           Verifica firma, badging, permisos y contenido del APK
  make-e2e.js             Genera tests/e2e-full.js (suite base + extendida)
version.json              Versión de la app: versionCode y versionName
index.html                Salida generada (copia idéntica en assets/www/index.html)
sw.js                     Service Worker (caché evaluacion-practicas-v18; copia en assets/www)
assets/www/               Copia web publicable (index.html + sw.js)
android/                  Proyecto Android (Gradle + fuentes Java nativas)
  app/src/main/           AndroidManifest.xml, res/, assets/www/, java/es/rumbo/practicas/
  gradlew / gradlew.bat   Wrapper de Gradle (9.6.0)
dist/                     APK generado: dist/evaluacion-practicas.apk
tests/                    Validador estático, comprobación de copias, unitarios y E2E
legacy-apk/               Restos extraídos del APK original (referencia histórica)
```

## Desarrollo web

Requisitos: Node.js 18+.

```bash
npm run build         # regenera index.html + assets/www + copia Android de assets
npm run bump:sw       # igual, subiendo antes la versión de caché de sw.js
npm run validate      # validador estático sobre index.html
npm run check:copies  # comprueba que raíz, assets/www y Android son idénticos
npm run test:unit     # tests unitarios (CSP, base64, manifest, copias)
npm run test:e2e      # suite E2E con Edge headless vía CDP (puerto 9333)
npm test              # build + unit + validate + copies + E2E completa
```

No editar `index.html` ni `assets/www/index.html` a mano: se generan desde `src/` con `node scripts/build.js`. La CSP se recalcula en cada build con los hashes SHA-256 de los scripts inline.

La app web es 100 % offline: sin CDN, sin librerías externas y sin peticiones de red (`connect-src 'none'` en la CSP).

## APK Android

### Compilación directa con el SDK (recomendada)

Requisitos:
- Android SDK con `platforms/android-34` y `build-tools` (se usa 36.0.0, 35.0.0 o 34.0.0; hace falta `aapt2`, `zipalign` y `lib/d8.jar` / `lib/apksigner.jar`).
- JDK 17+ (por defecto se usa el JBR de Android Studio en `C:\Program Files\Android\Android Studio\jbr`).
- Variables opcionales: `ANDROID_HOME` / `ANDROID_SDK_ROOT` y `JAVA_HOME`.

```bash
npm run build:apk          # APK de desarrollo (debug.keystore o RUMBO_KEYSTORE)
npm run keystore:release   # crea una sola vez el keystore de release propio
npm run build:apk:release  # APK firmado con el keystore de release
npm run verify:apk         # verifica firma, package, versión, permisos, assets y clases
```

`scripts/build-apk.js` ejecuta: `aapt2 compile/link` → `javac --release 8` → `d8` → `jar` (añade `classes.dex` y `assets/www` con rutas `/`) → `zipalign` → `apksigner`.

### Compilación con Gradle (alternativa)

```bash
cd android
gradlew.bat assembleDebug     # Windows (en Linux/macOS: ./gradlew assembleDebug)
```

Salida: `android/app/build/outputs/apk/debug/app-debug.apk`. Requiere `ANDROID_HOME` o `android/local.properties` con `sdk.dir`. El wrapper usa Gradle 9.6.0 y AGP 8.5.0. Las compilaciones debug habilitan la inspección remota de la WebView (solo si `android:debuggable` está activo); el APK de `dist/` no es depurable.

### Firma de release (recomendada para distribuir)

Para que Android trate la app como una build normal (y no como un APK de depuración), usa un keystore propio de release:

1. Genera el keystore una sola vez:

   ```bash
   npm run keystore:release
   ```

   Se crea en `~/.rumbo-practicas/` (o en la carpeta indicada con `RUMBO_RELEASE_DIR` o `--dir <carpeta>`):
   - `release.keystore`: clave privada.
   - `release.json`: configuración (incluye la contraseña) que lee el build.

   **Guarda una copia de seguridad de ambos archivos en un lugar seguro y privado.** Si los pierdes no podrás publicar actualizaciones que se instalen sobre la app; si los compartes, otros podrían firmar APKs suplantándola. El script no sobrescribe un keystore existente.

2. Compila y verifica el APK firmado:

   ```bash
   npm run build:apk:release
   npm run verify:apk
   ```

   La salida es `dist/evaluacion-practicas.apk`. La verificación debe mostrar el certificado `CN=Evaluacion Practicas, OU=Release, O=Rumbo, C=ES` (no `CN=Android Debug`).

3. La primera vez que pases de la app firmada en debug a la firmada en release hay que desinstalar e instalar una vez (Android rechaza cambiar de firma sobre una app instalada):

   1. Exportar una copia de seguridad desde la app antigua.
   2. Desinstalar la app antigua (se pierden los datos locales).
   3. Instalar el nuevo APK e importar la copia.

   A partir de ahí, todas las versiones deben firmarse con el mismo keystore de release para que las actualizaciones se instalen encima. El APK original antiguo (`META-INF/RUMBO.RSA`) también tenía otra firma no disponible, así que el mismo paso aplica a dispositivos que aún lo tengan.

El build normal (`npm run build:apk`) sigue usando `~/.android/debug.keystore` o las variables `RUMBO_KEYSTORE`, `RUMBO_KS_PASS`, `RUMBO_KEY_ALIAS` y `RUMBO_KEY_PASS`; es solo para pruebas locales.

### Actualizaciones automáticas desde GitHub

La app Android comprueba al arrancar si hay un APK más reciente publicado en GitHub Releases del repositorio `JaviTaboadaCarvalho/evaluacion-practicas`. En **Ajustes → Actualizaciones** se muestra la versión instalada, el enlace al repositorio y el botón **Buscar actualización** para comprobarlo manualmente.

Flujo:

1. La parte nativa (`AppUpdater`, puente `AndroidUpdater`) consulta `https://api.github.com/repos/JaviTaboadaCarvalho/evaluacion-practicas-releases/releases/latest`; la WebView sigue sin acceso a red (`connect-src 'none'`).
2. Localiza el asset `.apk` del release (prefiere un nombre que contenga `evaluacion-practicas`) y compara la etiqueta de versión con la instalada. Si no hay novedades, termina en silencio.
3. Si hay una versión nueva, descarga el APK en la caché privada, comprueba que el paquete es `es.rumbo.practicas`, que la versión del APK coincide con la del release y que tanto su `versionName` como su `versionCode` son mayores que los instalados, y pide permiso para instalar apps desconocidas si hace falta (`REQUEST_INSTALL_PACKAGES`).
4. Abre el instalador del sistema mediante `UpdateFileProvider` (`content://es.rumbo.practicas.updates/...` con permiso temporal de lectura). La instalación siempre la confirma el usuario en Android.
5. Los estados se reflejan en la web con `window.rumboUpdateStatus(estado, mensaje, progreso)` (`checking`, `downloading`, `up-to-date`, `error`, `permission`, `installing`, `installed`, `cancelled`). En la web normal (sin puente nativo) el botón explica que la actualización solo está disponible en Android y enlaza a GitHub Releases.

**Publicar una versión nueva:**

1. Edita `version.json` y sube `versionCode` (entero creciente) y `versionName` (por ejemplo `1.2`). Mantén sincronizados `android/app/src/main/AndroidManifest.xml`, `android/app/build.gradle.kts` y `package.json`; el test unitario comprueba la sincronía.
2. Ejecuta `npm test`, `npm run build:apk:release` y `npm run verify:apk` (el APK toma la versión de `version.json`; la web la recibe inyectada en `APP_VERSION_NAME` / `APP_VERSION_CODE`).
3. Crea un tag (por ejemplo `1.3`) y publica un GitHub Release con el APK adjunto (nombre recomendado `evaluacion-practicas.apk`). La etiqueta del release debe coincidir con el `versionName` del APK (`version.json`); si no, la app rechaza la actualización con un error. El APK debe estar firmado con el **mismo keystore de release** que la versión instalada o Android rechazará la actualización.

## Integración nativa Android

`MainActivity` (`es.rumbo.practicas`) aloja un `WebView` que carga `file:///android_asset/www/index.html` con las mismas opciones del APK original (JavaScript, DOM Storage, sin acceso universal desde file://, sin zoom, mixed content bloqueado, `FORCE_DARK_OFF` en API 29+).

Puentes JavaScript expuestos:

| Puente | Método | Uso |
|--------|--------|-----|
| `AndroidApp` | `openUrl(url)` | Abre un enlace `https` (gpx.studio, Google Maps) fuera de la app. |
| `AndroidBackup` | `saveBackup(filename, json)` | Guarda la copia JSON con el selector SAF (`ACTION_CREATE_DOCUMENT`). Devuelve `window.rumboBackupResult('ok' \| 'cancel')`. |
| `AndroidBackup` | `saveFile(filename, mimeType, base64)` | Guarda GPX o PNG con el selector SAF. Devuelve `window.rumboFileResult('ok' \| 'cancel', filename)`. |
| `AndroidGps` | `start()` / `stop()` | Arranca o detiene la grabación GPS en segundo plano. |
| `AndroidStore` | `load()` / `save(json)` | Lee y escribe los datos en un archivo privado de la app (`estado.json`). |
| `AndroidUpdater` | `getVersionName()`, `getVersionCode()`, `check(manual)` | Comprueba, descarga y lanza la instalación de un APK nuevo desde GitHub Releases. Devuelve el estado con `window.rumboUpdateStatus(estado, mensaje, progreso)`. |

- **Importar copia:** `WebChromeClient.onShowFileChooser` abre `ACTION_GET_CONTENT` (`*/*`, `CATEGORY_OPENABLE`) y entrega el `Uri` al `ValueCallback` del `<input type="file">`.
- **GPS en segundo plano:** `RouteLocationService` es un servicio en primer plano (`foregroundServiceType="location"`, canal de notificación `rumbo_gps`, `WakeLock` parcial) que escucha GPS y red y envía las lecturas a la WebView mediante `window.rumboGpsUpdate({ latitude, longitude, accuracy, timestamp })` o `window.rumboGpsError(code, message)`. Pide permisos en tiempo de ejecución (`ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` y `POST_NOTIFICATIONS` en Android 13+).
- **Enlaces externos:** `http/https/tel/mailto/sms/whatsapp` se abren con un Intent externo; `file/about/data/blob/javascript` se cargan en la WebView; el resto de esquemas se bloquean.
- **Atrás:** el botón Atrás navega por el historial de la WebView si existe.

Permisos declarados: `INTERNET`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `WAKE_LOCK`, `POST_NOTIFICATIONS`, `REQUEST_INSTALL_PACKAGES`.

## Tests

- `tests/validate-app.js`: comprobaciones estáticas sobre el HTML generado (funciones, textos, CSP, caché del SW).
- `tests/check-copies.js`: `index.html`, `assets/www/index.html` y `android/.../assets/www/index.html` deben ser idénticos; `sw.js` y su copia también.
- `tests/unit.test.js`: build reproducible, hashes CSP, helpers base64, manifest.
- `tests/e2e-test.js` + `tests/e2e-extended.js`: suite E2E en Edge headless (CDP 9333). Variables opcionales: `RUMBO_CDP_PORT`, `RUMBO_TMP`, `EDGE_PATH`. `scripts/make-e2e.js` fusiona ambas en `tests/e2e-full.js`.

## Notas

- `sw.js` mantiene la caché `evaluacion-practicas-v18`; no cambiar sin subir versión (`npm run bump:sw`).
- `legacy-apk/` conserva los archivos del APK original extraídos (manifest, dex, recursos, icono) solo como referencia; el proyecto Android actual está en `android/`.
