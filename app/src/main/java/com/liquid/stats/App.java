package com.liquid.stats;

import android.app.Application;

public class App extends Application {
    @Override public void onCreate() {
        super.onCreate();
        P.init(this);
        if (P.l("firstRun") == 0) P.put("firstRun", System.currentTimeMillis());
        Watch.schedule(this);
        Hub.get(this);   // the tracker starts with the app, whichever door woke it (note, listener, Accessibility, a job, a restart)
        // after "clear all" Android restarts the app: ask for the tracker at once and a few more times (1 s, 3 s, 8 s), so no song is missed
        final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        for (long d : new long[]{0, 1000, 3000, 8000}) h.postDelayed(() -> Watch.rebind(this), d);
    }
}
