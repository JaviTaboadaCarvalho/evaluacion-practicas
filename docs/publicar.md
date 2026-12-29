# Publicar una versión

Numeración: los arreglos suben el tercer número (2.3.1, 2.3.2…); las funciones nuevas suben el segundo (2.4, 2.5…). `versionCode` sube siempre de uno en uno.

1. Sube `versionCode` y `versionName` en `version.json`, `package.json`, `android/app/build.gradle.kts` y `android/app/src/main/AndroidManifest.xml` (y el número esperado en `tests/unit.test.js`).
2. Añade el apartado `## X.Y` en `CHANGELOG.md`: esas líneas son las notas de la Release.
3. En el PC, doble clic en `PUBLICAR.bat`. Prueba, firma el APK con tu clave, sube el código y crea la Release.
   `PROBAR-APK.bat` hace lo mismo sin publicar.

La clave de firma está en `.rumbo-practicas`, en tu carpeta de usuario. No se sube nunca al repositorio. Guarda una copia: sin ella los móviles no pueden actualizar.

## Para que la app instalada se actualice sola

La app consulta las Releases de este repositorio sin contraseña. Con el repositorio privado GitHub responde que no existen, así que hay dos opciones:

- Hacer el repositorio público.
- Dejarlo privado e instalar cada APK a mano sobre el anterior (con la misma firma, los datos se conservan).
