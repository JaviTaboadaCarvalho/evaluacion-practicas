package es.rumbo.practicas;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Actualizador nativo: consulta el último Release de GitHub, compara versiones,
 * descarga el APK y abre el instalador del sistema.
 *
 * La red se hace aquí (no en la WebView) para mantener la CSP offline de la web.
 * Los estados se comunican a JavaScript con window.rumboUpdateStatus(estado, mensaje, progreso).
 */
public class AppUpdater {
    public interface Listener {
        void onStatus(String state, String message, int progress);
    }

    public static final int REQ_INSTALL_PERMISSION = 1005;

    private static final String REPO = "JaviTaboadaCarvalho/evaluacion-practicas-releases";
    private static final String API_URL = "https://api.github.com/repos/" + REPO + "/releases/latest";
    private static final String USER_AGENT = "EvaluacionPracticas-Android";
    private static final long MAX_APK_BYTES = 200L * 1024L * 1024L;
    private static final int MAX_JSON_BYTES = 512 * 1024;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 20000;

    private final Activity activity;
    private final Listener listener;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicBoolean running = new AtomicBoolean(false);

    private volatile boolean destroyed = false;
    private File pendingApk;
    private long previousVersionCode = -1;
    private boolean awaitingPermission = false;
    private boolean awaitingInstall = false;
    private boolean hostPausedSinceInstall = false;

    public AppUpdater(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
    }

    public String getInstalledVersionName() {
        PackageInfo info = getInstalledPackageInfo();
        if (info != null && info.versionName != null) return info.versionName;
        return "";
    }

    public int getInstalledVersionCode() {
        PackageInfo info = getInstalledPackageInfo();
        if (info == null) return 0;
        return (int) versionCodeOf(info);
    }

    private PackageInfo getInstalledPackageInfo() {
        try {
            return activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
        } catch (Exception e) {
            return null;
        }
    }

    @SuppressWarnings("deprecation")
    private static long versionCodeOf(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return info.getLongVersionCode();
        return info.versionCode;
    }

    /** Llamado desde el puente JavaScript (hilo de JavaBridge). */
    public void check(final boolean manual) {
        if (destroyed) return;
        if (!running.compareAndSet(false, true)) return;
        Thread thread = new Thread(new Runnable() {
            @Override
            public void run() {
                doCheck();
            }
        }, "rumbo-updater");
        thread.setDaemon(true);
        thread.start();
    }

    private void doCheck() {
        try {
            final String installedName = getInstalledVersionName();
            final long installedCode = getInstalledVersionCode();
            ReleaseInfo release = fetchLatestRelease();
            if (destroyed) return;

            int[] remoteVersion = parseVersion(release.tagName);
            int[] installedVersion = parseVersion(installedName);
            if (remoteVersion != null && installedVersion != null && compareVersions(remoteVersion, installedVersion) <= 0) {
                emitTerminal("up-to-date", "Ya tienes la última versión (v" + installedName + ").", 0);
                return;
            }

            File dir = new File(activity.getCacheDir(), "updates");
            if (!dir.exists() && !dir.mkdirs()) {
                throw new UpdateException("No se pudo preparar la carpeta de actualizaciones.");
            }
            File tmp = new File(dir, "evaluacion-practicas-update.apk.part");
            File apk = new File(dir, "evaluacion-practicas-update.apk");
            if (tmp.exists()) tmp.delete();

            downloadApk(release.apkUrl, tmp, release.apkSize);
            if (destroyed) {
                tmp.delete();
                return;
            }

            PackageInfo archive = activity.getPackageManager().getPackageArchiveInfo(tmp.getAbsolutePath(), 0);
            if (archive == null || !activity.getPackageName().equals(archive.packageName)) {
                tmp.delete();
                emitTerminal("error", "El APK publicado no es válido o no corresponde a esta aplicación.", 0);
                return;
            }
            int[] archiveVersion = parseVersion(archive.versionName);
            if (archiveVersion != null && remoteVersion != null && compareVersions(archiveVersion, remoteVersion) != 0) {
                tmp.delete();
                String archiveName = archive.versionName != null ? archive.versionName : "desconocida";
                emitTerminal("error", "El APK publicado (v" + archiveName + ") no coincide con la versión del release (" + release.tagName + ").", 0);
                return;
            }
            long archiveCode = versionCodeOf(archive);
            if (archiveCode <= installedCode || (archiveVersion != null && installedVersion != null && compareVersions(archiveVersion, installedVersion) <= 0)) {
                tmp.delete();
                String archiveName = archive.versionName != null ? archive.versionName : installedName;
                emitTerminal("error", "La actualización publicada (v" + archiveName + ") no es más reciente que la versión instalada (v" + installedName + ").", 0);
                return;
            }
            if (apk.exists()) apk.delete();
            if (!tmp.renameTo(apk)) {
                tmp.delete();
                emitTerminal("error", "No se pudo preparar el archivo de actualización.", 0);
                return;
            }
            pendingApk = apk;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !activity.getPackageManager().canRequestPackageInstalls()) {
                requestInstallPermission();
                return;
            }
            activity.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    installApk();
                }
            });
        } catch (UpdateException e) {
            if (!destroyed) emitTerminal("error", e.getMessage(), 0);
        } catch (Exception e) {
            if (!destroyed) emitTerminal("error", "No se pudo comprobar si hay actualizaciones. Inténtalo de nuevo más tarde.", 0);
        }
    }

    private void requestInstallPermission() {
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (destroyed) return;
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName())
                );
                awaitingPermission = true;
                emit("permission", "Activa la instalación de apps desconocidas para actualizar la app.", 0);
                try {
                    activity.startActivityForResult(intent, REQ_INSTALL_PERMISSION);
                } catch (Exception e) {
                    awaitingPermission = false;
                    clearPending();
                    emitTerminal("error", "No se pudo abrir los ajustes de instalación de apps desconocidas.", 0);
                }
            }
        });
    }

    /** Llamado por MainActivity.onActivityResult para REQ_INSTALL_PERMISSION. */
    public void onInstallPermissionResult() {
        if (destroyed) return;
        if (!awaitingPermission) return;
        awaitingPermission = false;
        boolean granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
            || activity.getPackageManager().canRequestPackageInstalls();
        if (!granted) {
            clearPending();
            emitTerminal("error", "Permiso denegado: activa la instalación de apps desconocidas y vuelve a intentarlo.", 0);
            return;
        }
        if (pendingApk != null && pendingApk.exists()) {
            installApk();
        } else {
            clearPending();
            emitTerminal("error", "No se encontró el archivo de actualización. Vuelve a intentarlo.", 0);
        }
    }

    /** Llamado por MainActivity.onPause. */
    public void onHostPause() {
        if (awaitingInstall) hostPausedSinceInstall = true;
    }

    /** Llamado por MainActivity.onResume. */
    public void onHostResume() {
        if (destroyed) return;
        if (awaitingPermission) {
            // Algunos fabricantes no devuelven resultado desde los ajustes: se comprueba al volver.
            mainHandler.postDelayed(new Runnable() {
                @Override
                public void run() {
                    if (destroyed || !awaitingPermission) return;
                    // Si el fabricante no devolvió resultado, se resuelve aquí según el permiso actual.
                    onInstallPermissionResult();
                }
            }, 500);
            return;
        }
        if (awaitingInstall) {
            // Evita resolver la instalación en un onResume transitorio antes de que el instalador cubra la app.
            if (!hostPausedSinceInstall) return;
            awaitingInstall = false;
            hostPausedSinceInstall = false;
            final long before = previousVersionCode;
            mainHandler.postDelayed(new Runnable() {
                @Override
                public void run() {
                    if (destroyed) return;
                    long now = getInstalledVersionCode();
                    if (now > before) {
                        emitTerminal("installed", "App actualizada a la versión " + getInstalledVersionName() + ".", 0);
                    } else {
                        emitTerminal("cancelled", "Actualización cancelada.", 0);
                    }
                }
            }, 700);
        }
    }

    private void installApk() {
        if (destroyed) return;
        final File apk = pendingApk;
        if (apk == null || !apk.exists()) {
            clearPending();
            emitTerminal("error", "No se encontró el archivo de actualización. Vuelve a intentarlo.", 0);
            return;
        }
        previousVersionCode = getInstalledVersionCode();
        Uri uri = UpdateFileProvider.uriForFile(apk);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        intent.setClipData(ClipData.newRawUri("apk", uri));
        try {
            awaitingInstall = true;
            hostPausedSinceInstall = false;
            activity.startActivity(intent);
            emit("installing", "Instalador abierto. Confirma la instalación para terminar la actualización.", 0);
        } catch (ActivityNotFoundException e) {
            awaitingInstall = false;
            hostPausedSinceInstall = false;
            clearPending();
            emitTerminal("error", "No se pudo abrir el instalador de Android.", 0);
        } catch (Exception e) {
            awaitingInstall = false;
            hostPausedSinceInstall = false;
            clearPending();
            emitTerminal("error", "No se pudo abrir el instalador de Android.", 0);
        }
    }

    private void clearPending() {
        if (pendingApk != null) {
            try {
                if (pendingApk.exists()) pendingApk.delete();
            } catch (Exception e) {
                /* Nada que hacer. */
            }
            pendingApk = null;
        }
    }

    public void destroy() {
        destroyed = true;
        mainHandler.removeCallbacksAndMessages(null);
        if (!awaitingInstall && !awaitingPermission) clearPending();
    }

    private void emit(String state, String message, int progress) {
        if (destroyed || listener == null) return;
        final String safeState = state == null ? "error" : state;
        final String safeMessage = message == null ? "" : message;
        final int safeProgress = Math.max(0, Math.min(100, progress));
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                if (!destroyed) listener.onStatus(safeState, safeMessage, safeProgress);
            }
        });
    }

    private void emitTerminal(String state, String message, int progress) {
        running.set(false);
        emit(state, message, progress);
    }

    // ------------------------------------------------------------------
    // Red: GitHub Releases
    // ------------------------------------------------------------------

    private static class ReleaseInfo {
        String tagName;
        String apkUrl;
        long apkSize;
    }

    private static class UpdateException extends Exception {
        UpdateException(String message) {
            super(message);
        }
    }

    private ReleaseInfo fetchLatestRelease() throws UpdateException {
        HttpURLConnection conn = null;
        try {
            conn = openFollowingRedirects(API_URL, "application/vnd.github+json", true);
            int code = conn.getResponseCode();
            if (code == 404) throw new UpdateException("No se encuentra ninguna versión en GitHub (no la habrá si el repositorio es privado).");
            if (code == 403 || code == 429) {
                throw new UpdateException("GitHub ha limitado la comprobación de actualizaciones. Inténtalo de nuevo más tarde.");
            }
            if (code != HttpURLConnection.HTTP_OK) {
                throw new UpdateException("No se pudo comprobar si hay actualizaciones (error HTTP " + code + ").");
            }
            String body = readLimited(conn.getInputStream(), MAX_JSON_BYTES);
            JSONObject json = new JSONObject(body);
            ReleaseInfo info = new ReleaseInfo();
            info.tagName = json.optString("tag_name", "");
            JSONArray assets = json.optJSONArray("assets");
            String firstUrl = null;
            long firstSize = 0;
            String preferredUrl = null;
            long preferredSize = 0;
            if (assets != null) {
                for (int i = 0; i < assets.length(); i++) {
                    JSONObject asset = assets.optJSONObject(i);
                    if (asset == null) continue;
                    String name = asset.optString("name", "");
                    String lower = name.toLowerCase(Locale.US);
                    if (!lower.endsWith(".apk")) continue;
                    String url = asset.optString("browser_download_url", "");
                    if (!url.startsWith("https://")) continue;
                    long size = asset.optLong("size", 0);
                    if (firstUrl == null) {
                        firstUrl = url;
                        firstSize = size;
                    }
                    if (lower.contains("evaluacion-practicas")) {
                        preferredUrl = url;
                        preferredSize = size;
                    }
                }
            }
            info.apkUrl = preferredUrl != null ? preferredUrl : firstUrl;
            info.apkSize = preferredUrl != null ? preferredSize : firstSize;
            if (info.apkUrl == null) {
                throw new UpdateException("La última versión publicada no incluye ningún archivo APK.");
            }
            return info;
        } catch (UpdateException e) {
            throw e;
        } catch (Exception e) {
            throw new UpdateException("No se pudo conectar con GitHub. Comprueba tu conexión a internet.");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void downloadApk(String urlStr, File dest, long expectedSize) throws UpdateException {
        HttpURLConnection conn = null;
        InputStream in = null;
        FileOutputStream out = null;
        try {
            conn = openFollowingRedirects(urlStr, "application/octet-stream", false);
            int code = conn.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) {
                throw new UpdateException("No se pudo descargar la actualización (error HTTP " + code + ").");
            }
            long headerLength = -1;
            String cl = conn.getHeaderField("Content-Length");
            if (cl != null) {
                try {
                    headerLength = Long.parseLong(cl.trim());
                } catch (NumberFormatException e) {
                    headerLength = -1;
                }
            }
            if (headerLength > MAX_APK_BYTES || expectedSize > MAX_APK_BYTES) {
                throw new UpdateException("El archivo de actualización es demasiado grande.");
            }
            long total = headerLength > 0 ? headerLength : expectedSize;
            in = conn.getInputStream();
            out = new FileOutputStream(dest);
            byte[] buffer = new byte[16384];
            long downloaded = 0;
            int lastPercent = -1;
            long lastEmit = 0;
            int read;
            while ((read = in.read(buffer)) != -1) {
                if (destroyed) throw new UpdateException("Actualización cancelada.");
                out.write(buffer, 0, read);
                downloaded += read;
                if (downloaded > MAX_APK_BYTES) {
                    throw new UpdateException("El archivo de actualización es demasiado grande.");
                }
                if (total > 0) {
                    int percent = (int) Math.min(100, (downloaded * 100) / total);
                    long now = SystemClock.elapsedRealtime();
                    if (percent != lastPercent && (percent == 100 || percent >= lastPercent + 2 || now - lastEmit > 300)) {
                        lastPercent = percent;
                        lastEmit = now;
                        emit("downloading", "Nueva versión disponible: descargando actualización…", percent);
                    }
                }
            }
            out.flush();
            if (downloaded <= 0) {
                throw new UpdateException("La descarga de la actualización está vacía. Inténtalo de nuevo.");
            }
            if (total > 0 && downloaded != total) {
                throw new UpdateException("La descarga se interrumpió antes de terminar. Inténtalo de nuevo.");
            }
            emit("downloading", "Nueva versión disponible: descargando actualización…", 100);
        } catch (UpdateException e) {
            dest.delete();
            throw e;
        } catch (Exception e) {
            dest.delete();
            throw new UpdateException("No se pudo descargar la actualización. Comprueba tu conexión a internet.");
        } finally {
            closeQuietly(in);
            closeQuietly(out);
            if (conn != null) conn.disconnect();
        }
    }

    private HttpURLConnection openFollowingRedirects(String urlStr, String accept, boolean api) throws UpdateException {
        String current = urlStr;
        for (int i = 0; i < 6; i++) {
            HttpURLConnection conn = null;
            try {
                if (current == null || !current.startsWith("https://")) {
                    throw new UpdateException("La dirección de descarga no es segura.");
                }
                URL url = new URL(current);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
                conn.setReadTimeout(READ_TIMEOUT_MS);
                conn.setRequestMethod("GET");
                conn.setRequestProperty("User-Agent", USER_AGENT + "/" + getInstalledVersionName());
                conn.setRequestProperty("Accept", accept);
                if (api) conn.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String location = conn.getHeaderField("Location");
                    conn.disconnect();
                    if (location == null || location.trim().isEmpty()) {
                        throw new UpdateException("No se pudo seguir la redirección de GitHub.");
                    }
                    current = new URL(url, location.trim()).toString();
                    continue;
                }
                return conn;
            } catch (UpdateException e) {
                if (conn != null) conn.disconnect();
                throw e;
            } catch (Exception e) {
                if (conn != null) conn.disconnect();
                if (api) throw new UpdateException("No se pudo conectar con GitHub. Comprueba tu conexión a internet.");
                throw new UpdateException("No se pudo descargar la actualización. Comprueba tu conexión a internet.");
            }
        }
        throw new UpdateException("Demasiadas redirecciones al conectar con GitHub.");
    }

    private static String readLimited(InputStream in, int maxBytes) throws IOException {
        if (in == null) throw new IOException("Respuesta vacía");
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        int read;
        while ((read = in.read(buffer)) != -1) {
            total += read;
            if (total > maxBytes) throw new IOException("Respuesta demasiado grande");
            out.write(buffer, 0, read);
        }
        return out.toString("UTF-8");
    }

    private static void closeQuietly(java.io.Closeable closeable) {
        if (closeable == null) return;
        try {
            closeable.close();
        } catch (Exception e) {
            /* Nada que hacer. */
        }
    }

    // ------------------------------------------------------------------
    // Comparación de versiones
    // ------------------------------------------------------------------

    static int[] parseVersion(String value) {
        if (value == null) return null;
        Matcher matcher = Pattern.compile("(\\d+(?:\\.\\d+)*)").matcher(value.trim());
        if (!matcher.find()) return null;
        String[] parts = matcher.group(1).split("\\.");
        int[] numbers = new int[parts.length];
        for (int i = 0; i < parts.length; i++) {
            try {
                numbers[i] = Integer.parseInt(parts[i]);
            } catch (NumberFormatException e) {
                return null;
            }
        }
        return numbers;
    }

    static int compareVersions(int[] a, int[] b) {
        int length = Math.max(a.length, b.length);
        for (int i = 0; i < length; i++) {
            int av = i < a.length ? a[i] : 0;
            int bv = i < b.length ? b[i] : 0;
            if (av < bv) return -1;
            if (av > bv) return 1;
        }
        return 0;
    }
}
