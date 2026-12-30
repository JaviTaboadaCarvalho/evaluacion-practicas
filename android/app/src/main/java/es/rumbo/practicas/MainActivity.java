package es.rumbo.practicas;

import android.util.AtomicFile;
import android.app.KeyguardManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;
import android.provider.DocumentsContract;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.Collections;
import java.util.Comparator;
import java.util.regex.Pattern;
import java.io.FileNotFoundException;
import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import java.io.FileInputStream;
import java.io.ByteArrayInputStream;
import java.net.URL;
import java.net.HttpURLConnection;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

/**
 * Contenedor WebView de Evaluación Prácticas.
 *
 * Puentes JavaScript expuestos a la web:
 *  - AndroidBackup.saveBackup(filename, json)  -> guarda copia JSON vía SAF.
 *  - AndroidBackup.pickBackup()                -> lee una copia JSON vía SAF.
 *  - AndroidBackup.saveFile(filename, mime, base64) -> guarda GPX/PNG vía SAF.
 *  - AndroidApp.openUrl(url)                   -> abre un enlace https fuera de la app.
 *  - AndroidApp.shareWhatsApp(filename, base64, phone) -> abre WhatsApp con el informe adjunto.
 *  - AndroidGps.start() / AndroidGps.stop()    -> grabación GPS en segundo plano.
 *  - AndroidUpdater.check(manual)              -> comprueba/descarga/instala APK de GitHub Releases.
 *  - AndroidVoice.isAvailable() / startListening() / stopListening() / destroy()
 *                                              -> reconocimiento de voz puntual en Android (desactivado en la UI).
 *
 * Contrato de vuelta hacia la web (nombres que no deben cambiarse):
 *  - window.rumboBackupResult('ok' | 'cancel')
 *  - window.rumboBackupRead('ok' | 'cancel' | 'error', filename, base64, message)
 *  - window.rumboFileResult('ok' | 'cancel', filename)
 *  - window.rumboGpsUpdate({ latitude, longitude, accuracy, timestamp })
 *  - window.rumboGpsError(code, message)
 *  - window.rumboUpdateStatus(state, message, progress)
 *  - window.rumboVoiceResult(text)
 *  - window.rumboVoiceError(code, message)
 */
public class MainActivity extends Activity {
    private static final int REQ_IMPORT_FILE = 1001;
    private static final int REQ_SAVE_BACKUP = 1002;
    private static final int REQ_LOCATION_PERMISSION = 1003;
    private static final int REQ_SAVE_FILE = 1004;
    private static final int REQ_PICK_BACKUP = 1006;
    private static final int REQ_VOICE_PERMISSION = 1007;
    private static final int MAX_BACKUP_BYTES = 32 * 1024 * 1024;
    private static final String VOICE_LOCALE = "es-ES";
    private static final int MAX_REPORT_BASE64 = 30 * 1024 * 1024;

    private static final String[] LOCATION_PERMISSIONS = new String[]{
        Manifest.permission.ACCESS_FINE_LOCATION,
        Manifest.permission.ACCESS_COARSE_LOCATION
    };

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingBackup;
    private String pendingFileName;
    private byte[] pendingFileBytes;
    private String pendingGeoOrigin;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private boolean pendingGpsStart;
    /** Dos pulsaciones de "atrás" dentro de este margen piden cerrar la app. */
    private static final long BACK_DOUBLE_PRESS_MS = 2000;
    private long lastBackPressMs;
    private boolean receiverRegistered;
    private AppUpdater updater;
    private SpeechRecognizer speechRecognizer;
    private boolean voiceListening;
    private boolean pendingVoiceStart;

    private static final int REQ_BACKUP_FOLDER = 1008;
    private static final int REQ_CREDENTIAL = 1009;
    private static final String PREFS = "seguridad";
    private static final long LOCK_GRACE_MS = 60000;
    private static final int AUTO_BACKUPS_KEPT = 8;
    private static final Pattern AUTO_BACKUP_NAME =
        Pattern.compile("evaluacion-practicas-auto-\\d{4}-\\d{2}-\\d{2}-\\d{4}( \\(\\d+\\))?\\.json");
    private View lockOverlay;
    private long stoppedAt;
    private boolean authInProgress;
    /** null = desbloquear; true/false = activar o desactivar tras identificarse. */
    private Boolean pendingLockSetting;

    private final RecognitionListener voiceListener = new RecognitionListener() {
        @Override
        public void onReadyForSpeech(Bundle params) {
            /* La WebView ya conoce el estado; no hace falta avisar. */
        }

        @Override
        public void onBeginningOfSpeech() {
            /* Sin acción. */
        }

        @Override
        public void onRmsChanged(float rmsdB) {
            /* Sin acción. */
        }

        @Override
        public void onBufferReceived(byte[] buffer) {
            /* Sin acción. */
        }

        @Override
        public void onEndOfSpeech() {
            /* Sin acción. */
        }

        @Override
        public void onError(int error) {
            boolean wasListening = voiceListening;
            voiceListening = false;
            if (!wasListening) return;
            dispatchVoiceError(error, voiceErrorMessage(error));
        }

        @Override
        public void onResults(Bundle results) {
            voiceListening = false;
            if (results == null) return;
            ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (matches == null || matches.isEmpty()) {
                dispatchVoiceError(SpeechRecognizer.ERROR_NO_MATCH, voiceErrorMessage(SpeechRecognizer.ERROR_NO_MATCH));
                return;
            }
            String text = matches.get(0);
            if (text == null) text = "";
            dispatchVoiceResult(text);
        }

        @Override
        public void onPartialResults(Bundle partialResults) {
            /* Solo se usa el resultado final. */
        }

        @Override
        public void onEvent(int eventType, Bundle params) {
            /* Sin acción. */
        }
    };

    private final BroadcastReceiver gpsReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            String action = intent.getAction();
            if (RouteLocationService.ACTION_GPS_UPDATE.equals(action)) {
                dispatchGpsUpdate(intent);
            } else if (RouteLocationService.ACTION_GPS_ERROR.equals(action)) {
                int code = intent.getIntExtra(RouteLocationService.EXTRA_ERROR_CODE, 2);
                String message = intent.getStringExtra(RouteLocationService.EXTRA_ERROR_MESSAGE);
                dispatchGpsError(code, message);
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(0xFF0F3F66);
        window.setNavigationBarColor(0xFFF3F6F9);

        // Solo en compilaciones depurables (Gradle debug): inspección remota de la WebView.
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        web = new WebView(this);
        web.setBackgroundColor(0xFFF3F6F9);
        setContentView(web);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        // file:///android_asset sigue cargando aunque el acceso a archivos esté desactivado.
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            settings.setForceDark(WebSettings.FORCE_DARK_OFF);
        }

        updater = new AppUpdater(this, new AppUpdater.Listener() {
            @Override
            public void onStatus(String state, String message, int progress) {
                dispatchUpdateStatus(state, message, progress);
            }
        });
        web.addJavascriptInterface(new BackupBridge(), "AndroidBackup");
        web.addJavascriptInterface(new GpsBridge(), "AndroidGps");
        web.addJavascriptInterface(new AppBridge(), "AndroidApp");
        web.addJavascriptInterface(new UpdaterBridge(), "AndroidUpdater");
        web.addJavascriptInterface(new VoiceBridge(), "AndroidVoice");
        web.addJavascriptInterface(new StoreBridge(), "AndroidStore");
        web.addJavascriptInterface(new AutoBackupBridge(), "AndroidAutoBackup");
        web.addJavascriptInterface(new LockBridge(), "AndroidLock");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request != null && request.getUrl() != null ? request.getUrl().toString() : null);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url);
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return mapTile(request != null ? request.getUrl() : null);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (callback == null) return false;
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                try {
                    startActivityForResult(intent, REQ_IMPORT_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    Toast.makeText(MainActivity.this, "No hay un selector de archivos disponible", Toast.LENGTH_SHORT).show();
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (callback == null) return;
                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false);
                    return;
                }
                if (pendingGeoCallback != null) {
                    pendingGeoCallback.invoke(pendingGeoOrigin, false, false);
                }
                pendingGeoOrigin = origin;
                pendingGeoCallback = callback;
                requestLocationPermissions();
            }
        });

        IntentFilter filter = new IntentFilter();
        filter.addAction(RouteLocationService.ACTION_GPS_UPDATE);
        filter.addAction(RouteLocationService.ACTION_GPS_ERROR);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(gpsReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(gpsReceiver, filter);
        }
        receiverRegistered = true;

        web.loadUrl("file:///android_asset/www/index.html");

        applyRecentsPrivacy();
        if (isLockEnabled() && isDeviceSecure()) {
            showLock();
            authenticate(null);
        }
    }

    private boolean handleUrl(String url) {
        if (url == null) return false;
        if (url.startsWith("file:") || url.startsWith("about:") || url.startsWith("data:")
            || url.startsWith("blob:") || url.startsWith("javascript:")) {
            return false;
        }
        if (url.startsWith("http:") || url.startsWith("https:") || url.startsWith("tel:")
            || url.startsWith("mailto:") || url.startsWith("sms:") || url.startsWith("whatsapp:")) {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (ActivityNotFoundException e) {
                Toast.makeText(this, "No hay una aplicación para abrir este enlace", Toast.LENGTH_SHORT).show();
            }
            return true;
        }
        // Cualquier otro esquema se bloquea sin salir de la app.
        return true;
    }

    /** WhatsApp o WhatsApp Business, el que esté instalado. */
    private String installedWhatsApp() {
        for (String name : new String[]{"com.whatsapp", "com.whatsapp.w4b"}) {
            try {
                getPackageManager().getPackageInfo(name, 0);
                return name;
            } catch (PackageManager.NameNotFoundException e) {
                /* Se prueba el siguiente. */
            }
        }
        return null;
    }

    private boolean hasLocationPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void requestLocationPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requestPermissions(new String[]{
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION,
                Manifest.permission.POST_NOTIFICATIONS
            }, REQ_LOCATION_PERMISSION);
        } else {
            requestPermissions(LOCATION_PERMISSIONS, REQ_LOCATION_PERMISSION);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_VOICE_PERMISSION) {
            boolean granted = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            if (pendingVoiceStart) {
                pendingVoiceStart = false;
                if (granted) {
                    startVoiceListeningInternal();
                } else {
                    dispatchVoiceError(1, "Permiso de micrófono denegado. Actívalo para usar el control por voz.");
                }
            }
            return;
        }
        if (requestCode != REQ_LOCATION_PERMISSION) return;
        boolean granted = hasLocationPermission();
        if (pendingGeoCallback != null) {
            GeolocationPermissions.Callback cb = pendingGeoCallback;
            String origin = pendingGeoOrigin;
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
            cb.invoke(origin, granted, false);
        }
        if (pendingGpsStart) {
            pendingGpsStart = false;
            if (granted) {
                if (!startGpsService()) {
                    dispatchGpsError(2, "No se pudo iniciar el GPS. Comprueba que la ubicación esté activada.");
                }
            } else {
                dispatchGpsError(1, "Permiso de ubicación denegado. Activa el permiso y vuelve a intentarlo.");
            }
        }
    }

    private boolean startGpsService() {
        try {
            Intent intent = new Intent(this, RouteLocationService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent);
            } else {
                startService(intent);
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void stopGpsService() {
        try {
            stopService(new Intent(this, RouteLocationService.class));
        } catch (Exception e) {
            /* El servicio ya no estaba activo. */
        }
    }

    private void dispatchGpsUpdate(Intent intent) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("latitude", intent.getDoubleExtra(RouteLocationService.EXTRA_LAT, 0d));
            payload.put("longitude", intent.getDoubleExtra(RouteLocationService.EXTRA_LNG, 0d));
            payload.put("accuracy", intent.getDoubleExtra(RouteLocationService.EXTRA_ACC, -1d));
            payload.put("timestamp", intent.getLongExtra(RouteLocationService.EXTRA_TIME, System.currentTimeMillis()));
            evaluateJavascript("window.rumboGpsUpdate && window.rumboGpsUpdate(" + payload.toString() + ")");
        } catch (Exception e) {
            /* Si el payload no se puede serializar se descarta la lectura. */
        }
    }

    private void dispatchGpsError(int code, String message) {
        String safeMessage = message == null ? "No se pudo obtener la ubicación." : message;
        evaluateJavascript("window.rumboGpsError && window.rumboGpsError(" + code + "," + JSONObject.quote(safeMessage) + ")");
    }

    private void dispatchUpdateStatus(String state, String message, int progress) {
        String safeState = state == null ? "error" : state;
        String safeMessage = message == null ? "" : message;
        int safeProgress = Math.max(0, Math.min(100, progress));
        evaluateJavascript("window.rumboUpdateStatus && window.rumboUpdateStatus("
            + JSONObject.quote(safeState) + "," + JSONObject.quote(safeMessage) + "," + safeProgress + ")");
    }

    private void dispatchVoiceResult(String text) {
        String safeText = text == null ? "" : text;
        evaluateJavascript("window.rumboVoiceResult && window.rumboVoiceResult(" + JSONObject.quote(safeText) + ")");
    }

    private void dispatchVoiceError(int code, String message) {
        String safeMessage = message == null ? "No se pudo usar el reconocimiento de voz." : message;
        evaluateJavascript("window.rumboVoiceError && window.rumboVoiceError(" + code + "," + JSONObject.quote(safeMessage) + ")");
    }

    private static String voiceErrorMessage(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "Permiso de micrófono denegado. Actívalo para usar el control por voz.";
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "No te he entendido. Inténtalo de nuevo.";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
            case SpeechRecognizer.ERROR_SERVER:
            case SpeechRecognizer.ERROR_SERVER_DISCONNECTED:
                return "El reconocimiento de voz sin conexión no está disponible. Instala el paquete de idioma español en el dispositivo.";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                return "El dispositivo no tiene el paquete de idioma español sin conexión.";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "El reconocimiento de voz está ocupado. Espera un momento.";
            default:
                return "No se pudo usar el reconocimiento de voz.";
        }
    }

    private boolean isVoiceAvailable() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
                return true;
            }
            return SpeechRecognizer.isRecognitionAvailable(this);
        } catch (Exception e) {
            return false;
        }
    }

    private SpeechRecognizer ensureVoiceRecognizer() {
        if (speechRecognizer != null) return speechRecognizer;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
                speechRecognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
            } else {
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
            }
            speechRecognizer.setRecognitionListener(voiceListener);
        } catch (Exception e) {
            speechRecognizer = null;
        }
        return speechRecognizer;
    }

    private void startVoiceListeningInternal() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingVoiceStart = true;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_VOICE_PERMISSION);
            return;
        }
        SpeechRecognizer recognizer = ensureVoiceRecognizer();
        if (recognizer == null) {
            dispatchVoiceError(2, "El reconocimiento de voz no está disponible en este dispositivo.");
            return;
        }
        if (voiceListening) {
            try {
                recognizer.cancel();
            } catch (Exception e) {
                /* Se reinicia igualmente. */
            }
            voiceListening = false;
        }
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, VOICE_LOCALE);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, VOICE_LOCALE);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        try {
            voiceListening = true;
            recognizer.startListening(intent);
        } catch (Exception e) {
            voiceListening = false;
            dispatchVoiceError(3, "No se pudo iniciar el reconocimiento de voz.");
        }
    }

    private void stopVoiceListeningInternal() {
        if (speechRecognizer == null) return;
        if (!voiceListening) return;
        try {
            speechRecognizer.stopListening();
        } catch (Exception e) {
            voiceListening = false;
        }
    }

    private void destroyVoiceRecognizer() {
        pendingVoiceStart = false;
        voiceListening = false;
        if (speechRecognizer != null) {
            try {
                speechRecognizer.cancel();
            } catch (Exception e) {
                /* Nada que cancelar. */
            }
            try {
                speechRecognizer.destroy();
            } catch (Exception e) {
                /* Nada que liberar. */
            }
            speechRecognizer = null;
        }
    }

    private void evaluateJavascript(final String script) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (web != null) {
                    web.evaluateJavascript(script, null);
                }
            }
        });
    }

    private void finishBackup(final boolean saved) {
        pendingBackup = null;
        if (web == null) return;
        web.post(new Runnable() {
            @Override
            public void run() {
                if (web != null) {
                    web.evaluateJavascript("window.rumboBackupResult && window.rumboBackupResult('" + (saved ? "ok" : "cancel") + "')", null);
                }
            }
        });
    }

    private void finishFile(final boolean saved, final String filename) {
        pendingFileBytes = null;
        if (web == null) return;
        web.post(new Runnable() {
            @Override
            public void run() {
                if (web != null) {
                    String quoted = filename == null ? "null" : JSONObject.quote(filename);
                    web.evaluateJavascript("window.rumboFileResult && window.rumboFileResult('" + (saved ? "ok" : "cancel") + "'," + quoted + ")", null);
                }
            }
        });
    }

    private void dispatchBackupRead(String status, String filename, String base64, String message) {
        String safeStatus = status == null ? "error" : status;
        String safeName = filename == null ? "" : filename;
        String safeData = base64 == null ? "" : base64;
        String safeMessage = message == null ? "" : message;
        evaluateJavascript("window.rumboBackupRead && window.rumboBackupRead("
            + JSONObject.quote(safeStatus) + "," + JSONObject.quote(safeName) + ","
            + JSONObject.quote(safeData) + "," + JSONObject.quote(safeMessage) + ")");
    }

    private String displayNameFor(Uri uri) {
        ContentResolver resolver = getContentResolver();
        Cursor cursor = null;
        try {
            cursor = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) {
                    String name = cursor.getString(index);
                    if (name != null && !name.trim().isEmpty()) return sanitizeFileName(name, "copia.json");
                }
            }
        } catch (Exception e) {
            /* Se usa el nombre por defecto. */
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Exception e) {
                    /* Nada que cerrar. */
                }
            }
        }
        return "copia.json";
    }

    private byte[] readBackupBytes(Uri uri) throws IOException {
        InputStream in = getContentResolver().openInputStream(uri);
        if (in == null) throw new IOException("no se pudo abrir el archivo");
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        try {
            int read;
            while ((read = in.read(buffer)) != -1) {
                total += read;
                if (total > MAX_BACKUP_BYTES) throw new IOException("el archivo es demasiado grande");
                out.write(buffer, 0, read);
            }
        } finally {
            try {
                in.close();
            } catch (Exception e) {
                /* Nada que cerrar. */
            }
        }
        return out.toByteArray();
    }

    private void readBackupAndDispatch(final Uri uri) {
        final String name = displayNameFor(uri);
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    byte[] bytes = readBackupBytes(uri);
                    if (bytes.length == 0) {
                        dispatchBackupRead("error", name, "", "el archivo está vacío (0 bytes)");
                        return;
                    }
                    String encoded = Base64.encodeToString(bytes, Base64.NO_WRAP);
                    dispatchBackupRead("ok", name, encoded, "");
                } catch (Exception e) {
                    String detail = e.getMessage();
                    if (detail == null || detail.trim().isEmpty()) detail = "no se pudo leer el archivo";
                    dispatchBackupRead("error", name, "", detail);
                }
            }
        }).start();
    }

    private static void closeQuietly(OutputStream out) {
        if (out == null) return;
        try {
            out.close();
        } catch (Exception e) {
            /* Nada que hacer. */
        }
    }

    private OutputStream openOutput(Uri uri) throws Exception {
        try {
            return getContentResolver().openOutputStream(uri, "wt");
        } catch (Exception e) {
            return getContentResolver().openOutputStream(uri, "w");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == AppUpdater.REQ_INSTALL_PERMISSION) {
            if (updater != null) updater.onInstallPermissionResult();
            return;
        }

        if (requestCode == REQ_CREDENTIAL) {
            onAuthFinished(resultCode == RESULT_OK);
            return;
        }

        if (requestCode == REQ_BACKUP_FOLDER) {
            onBackupFolderPicked(resultCode == RESULT_OK && data != null ? data.getData() : null);
            return;
        }

        if (requestCode == REQ_PICK_BACKUP) {
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                dispatchBackupRead("cancel", "", "", "");
                return;
            }
            readBackupAndDispatch(data.getData());
            return;
        }

        if (requestCode == REQ_IMPORT_FILE) {
            ValueCallback<Uri[]> callback = fileCallback;
            fileCallback = null;
            if (callback == null) return;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                callback.onReceiveValue(new Uri[]{data.getData()});
            } else {
                callback.onReceiveValue(null);
            }
            return;
        }

        if (requestCode == REQ_SAVE_BACKUP) {
            String json = pendingBackup;
            boolean saved = false;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && json != null) {
                OutputStream out = null;
                try {
                    out = openOutput(data.getData());
                    if (out != null) {
                        out.write(json.getBytes(StandardCharsets.UTF_8));
                        out.flush();
                        saved = true;
                    }
                } catch (Exception e) {
                    Toast.makeText(this, "No se pudo guardar la copia", Toast.LENGTH_SHORT).show();
                } finally {
                    closeQuietly(out);
                }
            }
            finishBackup(saved);
            return;
        }

        if (requestCode == REQ_SAVE_FILE) {
            String name = pendingFileName;
            byte[] bytes = pendingFileBytes;
            pendingFileName = null;
            boolean saved = false;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && bytes != null) {
                OutputStream out = null;
                try {
                    out = openOutput(data.getData());
                    if (out != null) {
                        out.write(bytes);
                        out.flush();
                        saved = true;
                    }
                } catch (Exception e) {
                    Toast.makeText(this, "No se pudo guardar el archivo", Toast.LENGTH_SHORT).show();
                } finally {
                    closeQuietly(out);
                }
            }
            finishFile(saved, name);
        }
    }

    private static String sanitizeFileName(String name, String fallback) {
        if (name == null) return fallback;
        String cleaned = name.replace('\\', '_').replace('/', '_').replace('\0', '_').trim();
        if (cleaned.isEmpty() || cleaned.equals(".") || cleaned.equals("..")) return fallback;
        if (cleaned.length() > 120) cleaned = cleaned.substring(0, 120);
        return cleaned;
    }

    @Override
    protected void onPause() {
        if (updater != null) updater.onHostPause();
        if (voiceListening && speechRecognizer != null) {
            try {
                speechRecognizer.cancel();
            } catch (Exception e) {
                /* Sin acción. */
            }
            voiceListening = false;
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (updater != null) updater.onHostResume();
    }

    /**
     * Teselas de OpenStreetMap: su norma de uso exige identificar la app y guardar en caché,
     * y una página file:// no envía Referer. Se ejecuta fuera del hilo principal.
     */
    private WebResourceResponse mapTile(Uri uri) {
        if (uri == null || !"https".equals(uri.getScheme()) || !"tile.openstreetmap.org".equals(uri.getHost())) return null;
        String path = uri.getPath();
        if (path == null || !path.matches("/\\d{1,2}/\\d{1,7}/\\d{1,7}\\.png")) return null;
        File dir = new File(getCacheDir(), "osm-tiles");
        File cached = new File(dir, path.substring(1).replace('/', '_'));
        boolean fresh = cached.isFile() && System.currentTimeMillis() - cached.lastModified() < 30L * 86400000L;
        if (!fresh) {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL("https://tile.openstreetmap.org" + path).openConnection();
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(8000);
                connection.setRequestProperty("User-Agent",
                        "EvaluacionPracticas (+https://github.com/JaviTaboadaCarvalho/evaluacion-practicas-releases)");
                if (connection.getResponseCode() == 200) {
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    try (InputStream in = connection.getInputStream()) {
                        byte[] buffer = new byte[8192];
                        int read;
                        while ((read = in.read(buffer)) != -1) bytes.write(buffer, 0, read);
                    }
                    if (dir.isDirectory() || dir.mkdirs()) {
                        try (FileOutputStream out = new FileOutputStream(cached)) {
                            bytes.writeTo(out);
                        }
                    }
                    return new WebResourceResponse("image/png", null, new ByteArrayInputStream(bytes.toByteArray()));
                }
            } catch (IOException ignored) {
                // Sin conexión: se usa la copia antigua si la hay.
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
        try {
            if (cached.isFile()) return new WebResourceResponse("image/png", null, new FileInputStream(cached));
        } catch (IOException ignored) {
            // La caché se ha borrado entretanto.
        }
        return new WebResourceResponse("image/png", null, new ByteArrayInputStream(new byte[0]));
    }

    @Override
    public void onBackPressed() {
        if (lockOverlay != null) {
            moveTaskToBack(true);
            return;
        }
        long now = SystemClock.elapsedRealtime();
        if (lastBackPressMs != 0 && now - lastBackPressMs <= BACK_DOUBLE_PRESS_MS) {
            lastBackPressMs = 0;
            confirmExit();
            return;
        }
        lastBackPressMs = now;
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            Toast.makeText(this, "Pulsa atrás otra vez para salir", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        boolean away = stoppedAt > 0 && SystemClock.elapsedRealtime() - stoppedAt > LOCK_GRACE_MS;
        stoppedAt = 0;
        if (away && lockOverlay == null && isLockEnabled() && isDeviceSecure()) {
            showLock();
            authenticate(null);
        }
    }

    @Override
    protected void onStop() {
        if (lockOverlay == null) stoppedAt = SystemClock.elapsedRealtime();
        super.onStop();
    }

    // ---------------------------------------------------------------- Bloqueo

    private boolean isLockEnabled() {
        return getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("bloqueo", false);
    }

    private boolean isDeviceSecure() {
        KeyguardManager keyguard = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        return keyguard != null && keyguard.isDeviceSecure();
    }

    /** Oculta los datos también en la vista de apps recientes. */
    private void applyRecentsPrivacy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            setRecentsScreenshotEnabled(!isLockEnabled());
        }
    }

    private void showLock() {
        if (lockOverlay != null) return;
        float dp = getResources().getDisplayMetrics().density;
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(0xFF0F3F66);
        layout.setClickable(true);
        layout.setPadding((int) (24 * dp), (int) (24 * dp), (int) (24 * dp), (int) (24 * dp));
        TextView title = new TextView(this);
        title.setText("Evaluación Prácticas está bloqueada");
        title.setTextColor(0xFFFFFFFF);
        title.setTextSize(18);
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, 0, 0, (int) (20 * dp));
        layout.addView(title);
        Button unlock = new Button(this);
        unlock.setText("Desbloquear");
        unlock.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                authInProgress = false;
                authenticate(null);
            }
        });
        layout.addView(unlock, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        lockOverlay = layout;
        web.setVisibility(View.INVISIBLE);
        addContentView(layout, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void hideLock() {
        if (lockOverlay == null) return;
        ((ViewGroup) lockOverlay.getParent()).removeView(lockOverlay);
        lockOverlay = null;
        if (web != null) web.setVisibility(View.VISIBLE);
    }

    /** Pide la huella, el PIN o el patrón del móvil. */
    @SuppressWarnings("deprecation")
    private void authenticate(Boolean lockSetting) {
        if (authInProgress) return;
        pendingLockSetting = lockSetting;
        authInProgress = true;
        String title = "Desbloquea Evaluación Prácticas";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            BiometricPrompt.Builder builder = new BiometricPrompt.Builder(this).setTitle(title);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK
                    | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
            } else {
                builder.setDeviceCredentialAllowed(true);
            }
            builder.build().authenticate(new CancellationSignal(), getMainExecutor(),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        onAuthFinished(true);
                    }

                    @Override
                    public void onAuthenticationError(int code, CharSequence message) {
                        onAuthFinished(false);
                    }
                });
            return;
        }
        KeyguardManager keyguard = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        Intent intent = keyguard == null ? null : keyguard.createConfirmDeviceCredentialIntent(title, null);
        if (intent == null) {
            onAuthFinished(false);
            return;
        }
        startActivityForResult(intent, REQ_CREDENTIAL);
    }

    private void onAuthFinished(boolean ok) {
        authInProgress = false;
        Boolean setting = pendingLockSetting;
        pendingLockSetting = null;
        if (ok) stoppedAt = 0;
        if (setting == null) {
            if (ok) hideLock();
            return;
        }
        if (ok) {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean("bloqueo", setting).apply();
            applyRecentsPrivacy();
        }
        String message = !ok ? "No se ha cambiado el bloqueo" : setting ? "Bloqueo activado" : "Bloqueo desactivado";
        evaluateJavascript("window.rumboLockResult && window.rumboLockResult(" + ok + "," + JSONObject.quote(message) + ")");
    }

    private class LockBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return isDeviceSecure();
        }

        @JavascriptInterface
        public boolean isEnabled() {
            return isLockEnabled();
        }

        @JavascriptInterface
        public void setEnabled(final boolean enabled) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    authInProgress = false;
                    authenticate(enabled);
                }
            });
        }
    }

    // ------------------------------------------------------- Copia automática

    private Uri backupFolder() {
        String value = getSharedPreferences(PREFS, MODE_PRIVATE).getString("carpetaCopias", null);
        return value == null ? null : Uri.parse(value);
    }

    private void onBackupFolderPicked(Uri tree) {
        String status = "cancel";
        if (tree != null) {
            try {
                getContentResolver().takePersistableUriPermission(tree,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                    .putString("carpetaCopias", tree.toString()).remove("ultimaCopia").apply();
                status = "ok";
            } catch (SecurityException e) {
                status = "error";
            }
        }
        evaluateJavascript("window.rumboAutoBackupFolder && window.rumboAutoBackupFolder('" + status + "')");
    }

    /** Solo borra copias automáticas antiguas; las manuales tienen otro nombre. */
    private void pruneAutoBackups(Uri tree) {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        ArrayList<String[]> copies = new ArrayList<>();
        try (Cursor cursor = getContentResolver().query(children, new String[]{
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            while (cursor != null && cursor.moveToNext()) {
                String name = cursor.getString(1);
                if (name != null && AUTO_BACKUP_NAME.matcher(name).matches()) {
                    copies.add(new String[]{cursor.getString(0), name});
                }
            }
        }
        Collections.sort(copies, new Comparator<String[]>() {
            @Override
            public int compare(String[] a, String[] b) {
                return b[1].compareTo(a[1]);
            }
        });
        for (int i = AUTO_BACKUPS_KEPT; i < copies.size(); i++) {
            try {
                DocumentsContract.deleteDocument(getContentResolver(),
                    DocumentsContract.buildDocumentUriUsingTree(tree, copies.get(i)[0]));
            } catch (Exception e) {
                /* Se intentará en la próxima copia. */
            }
        }
    }

    private class AutoBackupBridge {
        @JavascriptInterface
        public String status() {
            JSONObject json = new JSONObject();
            Uri tree = backupFolder();
            try {
                if (tree != null) {
                    String id = DocumentsContract.getTreeDocumentId(tree);
                    json.put("folder", id.substring(id.indexOf(':') + 1).isEmpty() ? id : id.substring(id.indexOf(':') + 1));
                }
                json.put("lastAt", getSharedPreferences(PREFS, MODE_PRIVATE).getLong("ultimaCopia", 0));
            } catch (Exception e) {
                return "{}";
            }
            return json.toString();
        }

        @JavascriptInterface
        public void chooseFolder() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), REQ_BACKUP_FOLDER);
                    } catch (ActivityNotFoundException e) {
                        evaluateJavascript("window.rumboAutoBackupFolder && window.rumboAutoBackupFolder('error')");
                    }
                }
            });
        }

        @JavascriptInterface
        public void disable() {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().remove("carpetaCopias").remove("ultimaCopia").apply();
        }

        @JavascriptInterface
        public synchronized boolean write(String name, String text) {
            Uri tree = backupFolder();
            if (tree == null || text == null || name == null || !AUTO_BACKUP_NAME.matcher(name).matches()) return false;
            try {
                Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                Uri file = DocumentsContract.createDocument(getContentResolver(), parent, "application/json", name);
                if (file == null) return false;
                try (OutputStream out = openOutput(file)) {
                    out.write(text.getBytes(StandardCharsets.UTF_8));
                }
                getSharedPreferences(PREFS, MODE_PRIVATE).edit().putLong("ultimaCopia", System.currentTimeMillis()).apply();
                pruneAutoBackups(tree);
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }

    private void confirmExit() {
        if (isFinishing()) return;
        new AlertDialog.Builder(this)
                .setTitle("¿Cerrar la aplicación?")
                .setMessage("Las evaluaciones y simulaciones a medias se recuperan al volver a abrir. Si estás grabando una ruta GPS, se detendrá.")
                .setNegativeButton("Cancelar", null)
                .setPositiveButton("Cerrar", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialog, int which) {
                        finish();
                    }
                })
                .show();
    }

    @Override
    protected void onDestroy() {
        destroyVoiceRecognizer();
        if (updater != null) {
            updater.destroy();
            updater = null;
        }
        if (receiverRegistered) {
            try {
                unregisterReceiver(gpsReceiver);
            } catch (Exception e) {
                /* Receptor ya no registrado. */
            }
            receiverRegistered = false;
        }
        stopGpsService();
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** Datos de la app en un archivo privado: sin el límite de espacio de localStorage. */
    private class StoreBridge {
        private final AtomicFile file = new AtomicFile(new File(getFilesDir(), "estado.json"));

        /** Devuelve "" si todavía no hay datos y null si no se pueden leer. */
        @JavascriptInterface
        public synchronized String load() {
            try {
                return new String(file.readFully(), StandardCharsets.UTF_8);
            } catch (FileNotFoundException e) {
                return "";
            } catch (IOException e) {
                return null;
            }
        }

        /** Escritura atómica: si falla, se conserva la versión anterior. */
        @JavascriptInterface
        public synchronized boolean save(String json) {
            if (json == null) return false;
            FileOutputStream out = null;
            try {
                out = file.startWrite();
                out.write(json.getBytes(StandardCharsets.UTF_8));
                file.finishWrite(out);
                return true;
            } catch (IOException e) {
                if (out != null) file.failWrite(out);
                return false;
            }
        }
    }

    private class BackupBridge {
        @JavascriptInterface
        public void saveBackup(final String filename, final String json) {
            if (json == null) return;
            pendingBackup = json;
            final Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/json");
            intent.putExtra(Intent.EXTRA_TITLE, sanitizeFileName(filename, "evaluacion-practicas-copia.json"));
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivityForResult(intent, REQ_SAVE_BACKUP);
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "No se pudo abrir el selector de archivos", Toast.LENGTH_SHORT).show();
                        finishBackup(false);
                    }
                }
            });
        }

        @JavascriptInterface
        public void pickBackup() {
            final Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivityForResult(intent, REQ_PICK_BACKUP);
                    } catch (ActivityNotFoundException e) {
                        dispatchBackupRead("error", "", "", "No hay un selector de archivos disponible");
                    }
                }
            });
        }

        @JavascriptInterface
        public void saveFile(final String filename, final String mimeType, final String base64) {
            final String safeName = sanitizeFileName(filename, "archivo");
            final String safeMime = (mimeType == null || mimeType.trim().isEmpty()) ? "application/octet-stream" : mimeType.trim();
            byte[] decoded;
            try {
                decoded = Base64.decode(base64 == null ? "" : base64, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                finishFile(false, safeName);
                return;
            }
            final byte[] bytes = decoded;
            final Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(safeMime);
            intent.putExtra(Intent.EXTRA_TITLE, safeName);
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pendingFileName = safeName;
                    pendingFileBytes = bytes;
                    try {
                        startActivityForResult(intent, REQ_SAVE_FILE);
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "No se pudo abrir el selector de archivos", Toast.LENGTH_SHORT).show();
                        pendingFileName = null;
                        finishFile(false, safeName);
                    }
                }
            });
        }
    }

    private class GpsBridge {
        @JavascriptInterface
        public boolean start() {
            if (!hasLocationPermission()) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        pendingGpsStart = true;
                        requestLocationPermissions();
                    }
                });
                return true;
            }
            return startGpsService();
        }

        @JavascriptInterface
        public void stop() {
            pendingGpsStart = false;
            stopGpsService();
        }
    }

    /** Abre enlaces web (gpx.studio, Google Maps) en la app externa del sistema. */
    private class AppBridge {
        /** Abre la consulta de notas de la DGT con los datos del alumno. */
        @JavascriptInterface
        public boolean openDgtNotes(final String url, final String script, final String summary) {
            if (url == null || !url.startsWith("https://" + DgtNotesActivity.FORM_HOST + "/")) return false;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent intent = new Intent(MainActivity.this, DgtNotesActivity.class);
                    intent.putExtra(DgtNotesActivity.EXTRA_URL, url);
                    intent.putExtra(DgtNotesActivity.EXTRA_SCRIPT, script);
                    intent.putExtra(DgtNotesActivity.EXTRA_SUMMARY, summary);
                    startActivity(intent);
                }
            });
            return true;
        }

        /**
         * Abre WhatsApp con la imagen adjunta, en el chat del teléfono indicado si
         * lo hay. El usuario tiene que pulsar "enviar" en WhatsApp.
         */
        @JavascriptInterface
        public boolean shareWhatsApp(final String filename, final String base64, final String phone) {
            final String target = installedWhatsApp();
            if (target == null || base64 == null || base64.length() > MAX_REPORT_BASE64) return false;
            String safeName = sanitizeFileName(filename, "informe.png");
            if (!safeName.endsWith(".png") || safeName.contains("..")) safeName = "informe.png";
            File dir = new File(getCacheDir(), "updates");
            if (!dir.isDirectory() && !dir.mkdirs()) return false;
            // Solo se conserva el último informe en la caché.
            File[] old = dir.listFiles();
            if (old != null) {
                for (File previous : old) {
                    if (previous.getName().endsWith(".png")) previous.delete();
                }
            }
            File image = new File(dir, safeName);
            try (OutputStream out = new FileOutputStream(image)) {
                out.write(Base64.decode(base64, Base64.DEFAULT));
            } catch (Exception e) {
                return false;
            }
            final Uri uri = UpdateFileProvider.uriForFile(image);
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent intent = new Intent(Intent.ACTION_SEND);
                    intent.setPackage(target);
                    intent.setType("image/png");
                    intent.putExtra(Intent.EXTRA_STREAM, uri);
                    intent.setClipData(ClipData.newRawUri("informe", uri));
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    if (phone != null && phone.matches("[0-9]{8,15}")) {
                        intent.putExtra("jid", phone + "@s.whatsapp.net");
                    }
                    try {
                        startActivity(intent);
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "No se pudo abrir WhatsApp", Toast.LENGTH_SHORT).show();
                    }
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean openUrl(final String url) {
            if (url == null || !url.startsWith("https://")) return false;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    handleUrl(url);
                }
            });
            return true;
        }
    }

    private class UpdaterBridge {
        @JavascriptInterface
        public String getVersionName() {
            AppUpdater current = updater;
            return current != null ? current.getInstalledVersionName() : "";
        }

        @JavascriptInterface
        public int getVersionCode() {
            AppUpdater current = updater;
            return current != null ? current.getInstalledVersionCode() : 0;
        }

        @JavascriptInterface
        public void check(final boolean manual) {
            AppUpdater current = updater;
            if (current != null) current.check(manual);
        }
    }

    private class VoiceBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return isVoiceAvailable();
        }

        @JavascriptInterface
        public void startListening() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    startVoiceListeningInternal();
                }
            });
        }

        @JavascriptInterface
        public void stopListening() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    stopVoiceListeningInternal();
                }
            });
        }

        @JavascriptInterface
        public void destroy() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    destroyVoiceRecognizer();
                }
            });
        }
    }
}
