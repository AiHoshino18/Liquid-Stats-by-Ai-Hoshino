package com.liquid.stats;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** "Stay alive" (Settings > Background protection): a quiet notification that keeps Liquid Stats running on phones that close apps in the background. Off by default. */
public class Keep extends Service {
    static final String CH = "tracking";
    static void start(Context c) {
        try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(new Intent(c, Keep.class)); } catch (Throwable e) { Log.w("keep: " + e); }
    }
    static void stop(Context c) { try { c.stopService(new Intent(c, Keep.class)); } catch (Throwable ignored) { } }

    @Override public int onStartCommand(Intent i, int f, int id) {
        P.init(this);
        if (!P.b("keepAlive")) { stopSelf(); return START_NOT_STICKY; }
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CH, "Tracking (stay alive)", NotificationManager.IMPORTANCE_MIN));
        PendingIntent pi = PendingIntent.getActivity(this, 3, new Intent(this, Main.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(this, CH).setSmallIcon(android.R.drawable.ic_media_play).setContentTitle("Liquid Stats is listening along")
                .setContentText("Every song you play is counted ♡").setContentIntent(pi).setOngoing(true).setShowWhen(false).build();
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(7, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE); else startForeground(7, n);
        } catch (Throwable e) { Log.w("keep start: " + e); stopSelf(); return START_NOT_STICKY; }
        Watch.rebind(this);
        return START_STICKY;
    }
    @Override public IBinder onBind(Intent i) { return null; }
}
