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

    private LocationManager locationManager;
    private PowerManager.WakeLock wakeLock;
    private boolean listening;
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
        boolean any = false;
        lastSentLocation = null;
        lastSentTime = 0L;
        try {
            /* GPS_PROVIDER es el proveedor de alta precisión; el filtro de envío aplica 5 s o 10 m. */
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, LOCATION_REQUEST_INTERVAL_MS, LOCATION_REQUEST_DISTANCE_M, this, Looper.getMainLooper());
                any = true;
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, LOCATION_REQUEST_INTERVAL_MS, LOCATION_REQUEST_DISTANCE_M, this, Looper.getMainLooper());
                any = true;
            }
        } catch (SecurityException e) {
            sendError(1, "Permiso de ubicación denegado. Activa el permiso y vuelve a intentarlo.");
            stopSelf();
            return;
        } catch (Exception e) {
            sendError(2, "Ubicación no disponible en este momento. Comprueba que el GPS esté activado.");
            stopSelf();
            return;
        }
        if (!any) {
            sendError(2, "Ubicación no disponible en este momento. Comprueba que el GPS esté activado.");
            stopSelf();
            return;
        }
        listening = true;
        sendLastKnown();
    }

    private void sendLastKnown() {
        if (locationManager == null) return;
        try {
            Location best = null;
            Location gps = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
            Location network = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            if (gps != null && network != null) {
                best = gps.getTime() >= network.getTime() ? gps : network;
            } else if (gps != null) {
                best = gps;
            } else {
                best = network;
            }
            if (best != null && System.currentTimeMillis() - best.getTime() <= 120000L) {
                sendUpdate(best);
            }
        } catch (SecurityException e) {
            /* Sin permiso: se esperarán las lecturas en directo. */
        } catch (Exception e) {
            /* Última ubicación no disponible. */
        }
    }

    private boolean shouldSendLocation(Location location) {
        if (location == null) return false;
        double lat = location.getLatitude();
        double lng = location.getLongitude();
        if (Double.isNaN(lat) || Double.isInfinite(lat) || Double.isNaN(lng) || Double.isInfinite(lng)) return false;
        if (Math.abs(lat) > 90d || Math.abs(lng) > 180d) return false;
        long time = location.getTime() > 0 ? location.getTime() : System.currentTimeMillis();
        if (lastSentLocation == null) return true;
        float[] results = new float[1];
        Location.distanceBetween(lastSentLocation.getLatitude(), lastSentLocation.getLongitude(), lat, lng, results);
        float moved = results[0];
        if (moved >= MIN_POINT_DISTANCE_M) return true;
        if (moved < STATIONARY_DISTANCE_M) return false;
        return time - lastSentTime >= MIN_POINT_INTERVAL_MS;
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
        sendUpdate(location);
    }

    @Override
    public void onProviderEnabled(String provider) {
        if (!listening) return;
        if (locationManager != null) {
            try {
                locationManager.requestLocationUpdates(provider, LOCATION_REQUEST_INTERVAL_MS, LOCATION_REQUEST_DISTANCE_M, this, Looper.getMainLooper());
            } catch (Exception e) {
                /* Proveedor no disponible. */
            }
        }
    }

    @Override
    public void onProviderDisabled(String provider) {
        if (!listening || locationManager == null) return;
        boolean any = false;
        try {
            any = locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)
                || locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
        } catch (Exception e) {
            any = false;
        }
        if (!any) {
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
