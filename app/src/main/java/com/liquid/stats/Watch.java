package com.liquid.stats;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;

/**
 * Every 15 minutes (also after a restart): if Android stopped the tracker, it is brought back (requestRebind), the widgets are refreshed
 * and a daily / weekly backup is written when it is due. Phones that close background apps (Xiaomi, OPPO, OnePlus, Samsung) are the reason.
 */
public class Watch extends JobService {
    static void schedule(Context c) {
        try {
            JobScheduler js = c.getSystemService(JobScheduler.class);
            if (js.getPendingJob(41) != null) return;
            js.schedule(new JobInfo.Builder(41, new ComponentName(c, Watch.class)).setPeriodic(15 * 60000L).setPersisted(true).build());
        } catch (Throwable e) { Log.w("watch: " + e); }
    }
    static boolean access(Context c) { String s = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners"); return s != null && s.contains(c.getPackageName()); }
    static void rebind(Context c) {
        if (Listener.connected() || !access(c)) return;
        try { NotificationListenerService.requestRebind(new ComponentName(c, Listener.class)); Log.w("tracker was stopped: asked Android to start it again"); } catch (Throwable e) { Log.w("rebind: " + e); }
    }
    @Override public boolean onStartJob(JobParameters p) {
        P.init(this); Hub.wake(this); rebind(this); Widgets.changed(this);
        Keep.start(this);   // always on: the tracker stops on many phones without it
        new Thread(() -> { Backup.auto(this); jobFinished(p, false); }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return false; }
}
