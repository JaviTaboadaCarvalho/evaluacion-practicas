# Publicar una versión

Numeración: los arreglos suben el tercer número (2.3.1, 2.3.2…); las funciones nuevas suben el segundo (2.4, 2.5…). `versionCode` sube siempre de uno en uno.

1. Sube `versionCode` y `versionName` en `version.json`, `package.json`, `android/app/build.gradle.kts` y `android/app/src/main/AndroidManifest.xml` (y el número esperado en `tests/unit.test.js`).
2. Añade el apartado `## X.Y` en `CHANGELOG.md`: esas líneas son las notas de la Release.
3. En el PC, doble clic en `PUBLICAR.bat`. Prueba, firma el APK con tu clave, sube el código y crea la Release.
   `PROBAR-APK.bat` hace lo mismo sin publicar.

La clave de firma está en `.rumbo-practicas`, en tu carpeta de usuario. No se sube nunca al repositorio. Guarda una copia: sin ella los móviles no pueden actualizar.

## Dónde se publican los APK

La app (desde la 2.4.1) consulta sin contraseña las Releases de `evaluacion-practicas-releases`, que es público y no lleva el código. `PUBLICAR.bat` lo crea si no existe.

Mientras este repositorio sea público, `PUBLICAR.bat` publica en los dos para que las apps 2.4 o anteriores se puedan actualizar. Cuando todos los móviles tengan la 2.4.1 o posterior, se puede poner en privado: a partir de ahí publica solo en el de descargas. Quien siga con una versión anterior tendrá que instalar el APK a mano encima (los datos se conservan).
