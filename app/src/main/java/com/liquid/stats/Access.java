package com.liquid.stats;

import android.accessibilityservice.AccessibilityService;
import android.app.Notification;
import android.content.Context;
import android.provider.Settings;
import android.view.accessibility.AccessibilityEvent;

/**
 * The Accessibility switch (v10.1, the first setup step). It does two things and nothing else:
 *  - it keeps Liquid Stats running: Android keeps an Accessibility service alive, so strict phones cannot stop the tracker, and
 *  - it sees when a music app posts its notification and passes on the media session that notification carries (never its text, never the screen),
 *    so songs are counted even before Notification access is switched on.
 * It listens only to notification events (res/xml/access.xml) and cannot read windows.
 */
public class Access extends AccessibilityService {
    static volatile boolean on;

    @Override protected void onServiceConnected() {
        super.onServiceConnected();
        on = true; P.init(this);
        Log.w("accessibility on: the tracker is kept running and follows music notifications");
        Hub.wake(this); Keep.start(this);
    }
    @Override public void onAccessibilityEvent(AccessibilityEvent e) {
        if (e == null || e.getEventType() != AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED) return;
        Object d = e.getParcelableData();
        if (d instanceof Notification && e.getPackageName() != null) Hub.fromNotification(this, e.getPackageName().toString(), (Notification) d);
    }
    @Override public void onInterrupt() { }
    @Override public void onDestroy() { on = false; Hub.flush(); super.onDestroy(); }

    /** is the switch on in Settings › Accessibility (even if Android has not connected it yet) */
    static boolean enabled(Context c) {
        String s = Settings.Secure.getString(c.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        return s != null && s.toLowerCase(java.util.Locale.US).contains((c.getPackageName() + "/").toLowerCase(java.util.Locale.US));
    }
}
