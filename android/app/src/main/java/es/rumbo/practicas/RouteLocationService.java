package es.rumbo.practicas;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

/**
 * Servicio en primer plano que mantiene la ubicación activa con la pantalla
 * apagada o la app en segundo plano y envía las lecturas a MainActivity.
 */
public class RouteLocationService extends Service implements LocationListener {
    public static final String ACTION_GPS_UPDATE = "es.rumbo.practicas.GPS_UPDATE";
    public static final String ACTION_GPS_ERROR = "es.rumbo.practicas.GPS_ERROR";
    public static final String EXTRA_LAT = "latitude";
    public static final String EXTRA_LNG = "longitude";
    public static final String EXTRA_ACC = "accuracy";
    public static final String EXTRA_TIME = "timestamp";
    public static final String EXTRA_ERROR_CODE = "error_code";
    public static final String EXTRA_ERROR_MESSAGE = "error_message";

    private static final String CHANNEL_ID = "rumbo_gps";
    private static final int NOTIFICATION_ID = 41;
    private static final long LOCATION_REQUEST_INTERVAL_MS = 1000L;
    private static final float LOCATION_REQUEST_DISTANCE_M = 0f;
    private static final long MIN_POINT_INTERVAL_MS = 5000L;
    private static final float MIN_POINT_DISTANCE_M = 10f;
    private static final float STATIONARY_DISTANCE_M = 2f;
    private static final float MAX_ACCURACY_M = 30f;
    private static final float MAX_SPEED_MPS = 35f;
    private static final long MAX_LAST_KNOWN_AGE_MS = 10000L;

    private LocationManager locationManager;
    private PowerManager.WakeLock wakeLock;
    private boolean listening;
    private String activeProvider;
    private Location lastSentLocation;
    private long lastSentTime;

    @Override
    public void onCreate() {
        super.onCreate();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        createChannel();
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Rumbo:RouteGps");
                wakeLock.setReferenceCounted(false);
                /* Sin límite de tiempo: se mantiene hasta que el usuario detiene la grabación (onDestroy). */
                wakeLock.acquire();
            }
        } catch (Exception e) {
            wakeLock = null;
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, getString(R.string.gps_channel_name), NotificationManager.IMPORTANCE_LOW);
        channel.setDescription(getString(R.string.gps_channel_desc));
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pending = PendingIntent.getActivity(this, 0, open, flags);

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder = new Notification.Builder(this, CHANNEL_ID);
        } else {
            builder = new Notification.Builder(this);
            builder.setPriority(Notification.PRIORITY_LOW);
        }
        builder.setSmallIcon(R.drawable.ic_stat_route)
            .setContentTitle(getString(R.string.gps_notification_title))
            .setContentText(getString(R.string.gps_notification_text))
            .setContentIntent(pending)
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setOnlyAlertOnce(true);
        return builder.build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        if (!listening) {
            startListening();
        }
        return START_NOT_STICKY;
    }

    private void startListening() {
        if (locationManager == null) {
            sendError(2, "Ubicación no disponible en este momento. Comprueba que el GPS esté activado.");
            stopSelf();
            return;
        }
        lastSentLocation = null;
        lastSentTime = 0L;
        activeProvider = null;
        String provider = chooseProvider();
        if (provider == null) {
            sendError(2, "Ubicación no disponible en este momento. Comprueba que el GPS esté activado.");
            stopSelf();
            return;
        }
        try {
            requestProvider(provider);
        } catch (SecurityException e) {
            sendError(1, "Permiso de ubicación denegado. Activa el permiso y vuelve a intentarlo.");
            stopSelf();
            return;
        } catch (Exception e) {
            sendError(2, "Ubicación no disponible en este momento. Comprueba que el GPS esté activado.");
            stopSelf();
            return;
        }
        if (activeProvider == null) {
            sendError(2, "Ubicación no disponible en este momento. Comprueba que el GPS esté activado.");
            stopSelf();
            return;
        }
        listening = true;
        sendLastKnown();
    }

    /* Prefiere GPS (alta precisión) y usa la red solo como respaldo si el GPS no está disponible. */
    private String chooseProvider() {
        if (locationManager == null) return null;
        try {
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) return LocationManager.GPS_PROVIDER;
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) return LocationManager.NETWORK_PROVIDER;
        } catch (Exception e) {
            return null;
        }
        return null;
    }

    /* Mantiene un único proveedor activo: nunca escucha GPS y red a la vez. */
    private void requestProvider(String provider) {
        if (locationManager == null || provider == null) return;
        try {
            locationManager.removeUpdates(this);
        } catch (Exception e) {
            /* Sin actualizaciones previas. */
        }
        activeProvider = null;
        lastSentLocation = null;
        lastSentTime = 0L;
        locationManager.requestLocationUpdates(provider, LOCATION_REQUEST_INTERVAL_MS, LOCATION_REQUEST_DISTANCE_M, this, Looper.getMainLooper());
        activeProvider = provider;
    }

    private boolean isFreshAccurate(Location location) {
        if (location == null) return false;
        if (location.getTime() <= 0L) return false;
        if (System.currentTimeMillis() - location.getTime() > MAX_LAST_KNOWN_AGE_MS) return false;
        if (!location.hasAccuracy() || location.getAccuracy() > MAX_ACCURACY_M) return false;
        return true;
    }

    private void sendLastKnown() {
        if (locationManager == null || activeProvider == null) return;
        try {
            Location last = locationManager.getLastKnownLocation(activeProvider);
            if (isFreshAccurate(last)) {
                sendUpdate(last);
            }
        } catch (SecurityException e) {
            /* Sin permiso: se esperarán las lecturas en directo. */
        } catch (Exception e) {
            /* Última ubicación no disponible. */
        }
    }

    private boolean shouldSendLocation(Location location) {
        if (location == null) return false;
        if (activeProvider != null && location.getProvider() != null && !activeProvider.equals(location.getProvider())) return false;
        double lat = location.getLatitude();
        double lng = location.getLongitude();
        if (Double.isNaN(lat) || Double.isInfinite(lat) || Double.isNaN(lng) || Double.isInfinite(lng)) return false;
        if (Math.abs(lat) > 90d || Math.abs(lng) > 180d) return false;
        if (!location.hasAccuracy() || location.getAccuracy() > MAX_ACCURACY_M) return false;
        long time = location.getTime() > 0 ? location.getTime() : System.currentTimeMillis();
        if (lastSentLocation == null) return true;
        if (time <= lastSentTime) return false;
        float[] results = new float[1];
        Location.distanceBetween(lastSentLocation.getLatitude(), lastSentLocation.getLongitude(), lat, lng, results);
        float moved = results[0];
        if (moved < MIN_POINT_DISTANCE_M) return false;
        double seconds = (time - lastSentTime) / 1000.0d;
        if (seconds > 0d && (moved / seconds) > MAX_SPEED_MPS) return false;
        return true;
    }

    private void sendUpdate(Location location) {
        if (!shouldSendLocation(location)) return;
        long now = System.currentTimeMillis();
        long time = location.getTime() > 0 ? location.getTime() : now;
        lastSentLocation = new Location(location);
        lastSentTime = time;
        Intent update = new Intent(ACTION_GPS_UPDATE);
        update.setPackage(getPackageName());
        update.putExtra(EXTRA_LAT, location.getLatitude());
        update.putExtra(EXTRA_LNG, location.getLongitude());
        update.putExtra(EXTRA_ACC, location.hasAccuracy() ? (double) location.getAccuracy() : -1d);
        update.putExtra(EXTRA_TIME, time);
        sendBroadcast(update);
    }

    private void sendError(int code, String message) {
        Intent error = new Intent(ACTION_GPS_ERROR);
        error.setPackage(getPackageName());
        error.putExtra(EXTRA_ERROR_CODE, code);
        error.putExtra(EXTRA_ERROR_MESSAGE, message);
        sendBroadcast(error);
    }

    @Override
    public void onLocationChanged(Location location) {
        if (location == null) return;
        if (activeProvider == null || !activeProvider.equals(location.getProvider())) return;
        sendUpdate(location);
    }

    @Override
    public void onProviderEnabled(String provider) {
        if (!listening || locationManager == null) return;
        /* Si se activa el GPS, pasa a él y deja de escuchar la red. */
        if (LocationManager.GPS_PROVIDER.equals(provider) && !LocationManager.GPS_PROVIDER.equals(activeProvider)) {
            try {
                requestProvider(LocationManager.GPS_PROVIDER);
            } catch (SecurityException e) {
                sendError(1, "Permiso de ubicación denegado. Activa el permiso y vuelve a intentarlo.");
                stopSelf();
            } catch (Exception e) {
                /* Proveedor no disponible. */
            }
        }
    }

    @Override
    public void onProviderDisabled(String provider) {
        if (!listening || locationManager == null) return;
        if (activeProvider != null && !activeProvider.equals(provider)) return;
        String next = chooseProvider();
        if (next == null) {
            sendError(2, "Ubicación no disponible en este momento. Comprueba que el GPS esté activado.");
            stopSelf();
            return;
        }
        try {
            requestProvider(next);
        } catch (SecurityException e) {
            sendError(1, "Permiso de ubicación denegado. Activa el permiso y vuelve a intentarlo.");
            stopSelf();
        } catch (Exception e) {
            sendError(2, "Ubicación no disponible en este momento. Comprueba que el GPS esté activado.");
            stopSelf();
        }
    }

    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {
        /* Método obsoleto: se mantiene por compatibilidad. */
    }

    @Override
    public void onDestroy() {
        listening = false;
        activeProvider = null;
        if (locationManager != null) {
            try {
                locationManager.removeUpdates(this);
            } catch (Exception e) {
                /* Sin actualizaciones activas. */
            }
        }
        if (wakeLock != null) {
            try {
                if (wakeLock.isHeld()) wakeLock.release();
            } catch (Exception e) {
                /* WakeLock ya liberado. */
            }
            wakeLock = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
