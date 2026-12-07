package com.netneedle.netmonitor;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.net.TrafficStats;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.drawable.IconCompat;
import java.util.Locale;

/**
 * Shows the live download speed as the status-bar icon, and both speeds in the
 * notification, updated every second. Runs only while the user has it switched on.
 */
public class SpeedMeterService extends Service {

    // DEFAULT importance (with sound and vibration off): Android hides the status-bar icon of
    // LOW-importance "silent" notifications, and that icon is the whole point of the meter.
    private static final String CHANNEL_ID = "live_speed";
    private static final int NOTIFICATION_ID = 7310;
    private static final String PREFS = "netneedle_monitor";
    private static final String KEY_ENABLED = "status_bar_meter";
    static final String ACTION_STOP = "com.netneedle.netmonitor.STOP";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private NotificationManager manager;
    private long lastRx = -1, lastTx = -1, lastT = 0;
    private int iconPx;

    // ---- Control from the plugin / boot receiver --------------------------------------

    static void start(Context context) {
        ContextCompat.startForegroundService(context, new Intent(context, SpeedMeterService.class));
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, SpeedMeterService.class));
    }

    static void setEnabled(Context context, boolean enabled) {
        context.getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(KEY_ENABLED, enabled).apply();
    }

    static boolean isEnabled(Context context) {
        return context.getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(KEY_ENABLED, false);
    }

    // ---- Service ---------------------------------------------------------------------

    @Override
    public void onCreate() {
        super.onCreate();
        manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        iconPx = Math.round(24 * getResources().getDisplayMetrics().density);
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Live speed in status bar", NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("Shows your live internet speed in the status bar.");
        channel.setShowBadge(false);
        channel.setSound(null, null);
        channel.enableVibration(false);
        manager.createNotificationChannel(channel);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            setEnabled(this, false);
            stopSelf();
            return START_NOT_STICKY;
        }
        int type = Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0;
        ServiceCompat.startForeground(this, NOTIFICATION_ID, build(0, 0), type);
        handler.removeCallbacks(tick);
        lastRx = -1;
        handler.post(tick);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(tick);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            long rx = TrafficStats.getTotalRxBytes();
            long tx = TrafficStats.getTotalTxBytes();
            long t = SystemClock.elapsedRealtime();
            if (lastRx >= 0 && t > lastT && rx >= lastRx && tx >= lastTx) {
                double seconds = (t - lastT) / 1000.0;
                manager.notify(NOTIFICATION_ID, build((rx - lastRx) / seconds, (tx - lastTx) / seconds));
            }
            lastRx = rx;
            lastTx = tx;
            lastT = t;
            handler.postDelayed(this, 1000);
        }
    };

    // ---- Notification ----------------------------------------------------------------

    private Notification build(double down, double up) {
        String[] d = split(down);
        String title = "↓ " + d[0] + " " + d[1] + "   ↑ " + join(split(up));

        PendingIntent open = null;
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch != null) {
            launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
            open = PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        }
        PendingIntent turnOff = PendingIntent.getService(
            this, 1, new Intent(this, SpeedMeterService.class).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(IconCompat.createWithBitmap(icon(d[0], d[1])))
            .setContentTitle(title)
            .setContentText("Live internet speed · NetNeedle")
            .setContentIntent(open)
            .addAction(0, "Turn off", turnOff)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSound(null)
            .setVibrate(null)
            .setShowWhen(false)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();
    }

    /** Two lines of white text, the way speed meters usually look in the status bar. */
    private Bitmap icon(String value, String unit) {
        int s = iconPx;
        Bitmap bmp = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.WHITE);
        p.setTextAlign(Paint.Align.CENTER);
        p.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));

        // Big number on top, unit underneath, using as much of the icon as possible:
        // the status bar shrinks icons, so small text quickly becomes unreadable.
        p.setTextSize(s * 0.70f);
        fit(p, value, s);
        c.drawText(value, s / 2f, s * 0.60f, p);

        p.setTextSize(s * 0.42f);
        fit(p, unit, s);
        c.drawText(unit, s / 2f, s * 0.98f, p);
        return bmp;
    }

    private static void fit(Paint p, String text, int width) {
        float w = p.measureText(text);
        if (w > width) p.setTextSize(p.getTextSize() * width / w);
    }

    /** Bytes per second → { "1.2", "MB/s" }, using 1 KB = 1000 bytes like the rest of the app. */
    static String[] split(double bytesPerSec) {
        String[] units = { "B/s", "KB/s", "MB/s", "GB/s" };
        int i = 0;
        double v = Math.max(0, bytesPerSec);
        while (v >= 999.5 && i < units.length - 1) {
            v /= 1000;
            i++;
        }
        String num = (v < 10 && i > 0) ? String.format(Locale.US, "%.1f", v) : String.valueOf(Math.round(v));
        return new String[] { num, units[i] };
    }

    private static String join(String[] parts) {
        return parts[0] + " " + parts[1];
    }
}
