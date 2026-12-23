package com.liquid.stats;

import android.content.ComponentName;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/**
 * Notification access. The tracker itself lives in Hub (v10.1), for as long as the app runs, so it keeps counting when Android unbinds this listener.
 * This listener only passes on the media session a music app's notification carries (never its text) and lets Android's session list be read.
 */
public class Listener extends NotificationListenerService {
    private static volatile boolean bound;

    @Override public void onListenerConnected() {
        super.onListenerConnected();
        bound = true; P.init(this);
        Hub.wake(this);
        try { StatusBarNotification[] a = getActiveNotifications(); if (a != null) for (StatusBarNotification n : a) onNotificationPosted(n); } catch (Throwable ignored) { }   // players that are already playing
    }
    @Override public void onListenerDisconnected() {
        super.onListenerDisconnected(); bound = false;
        Log.w("notification listener disconnected by Android (the tracker keeps running): asking to come back");
        try { requestRebind(new ComponentName(this, Listener.class)); } catch (Throwable ignored) { }
    }
    @Override public void onDestroy() { bound = false; Hub.flush(); super.onDestroy(); }

    /** some phones (ColorOS / OxygenOS, MIUI, One UI builds) do not always announce a new player: its notification carries the session */
    @Override public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        try { Hub.fromNotification(this, sbn.getPackageName(), sbn.getNotification()); } catch (Throwable ignored) { }
    }

    static boolean connected() { return bound; }
    static String nowJson() { return Hub.nowJson(); }
    static void refresh() { Hub.refresh(); }
}
