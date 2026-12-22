package com.liquid.stats;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

import java.util.Calendar;

/** Home screen widgets: "Today" (minutes, plays, the song of the day) and "This week" (your top 3 artists). They change after every play (at most once a minute). */
public final class Widgets {
    private Widgets() {}
    private static volatile long last;

    static void changed(final Context c) {
        long now = System.currentTimeMillis(); if (now - last < 60000) return; last = now;
        Store.W.execute(() -> { try { update(c.getApplicationContext()); } catch (Throwable e) { Log.w("widgets: " + e); } });
    }

    static void update(Context c) {
        AppWidgetManager wm = AppWidgetManager.getInstance(c);
        int[] today = wm.getAppWidgetIds(new ComponentName(c, Today.class)), week = wm.getAppWidgetIds(new ComponentName(c, Week.class));
        if (today.length == 0 && week.length == 0) return;
        Calendar cal = Calendar.getInstance(); cal.set(Calendar.HOUR_OF_DAY, 0); cal.set(Calendar.MINUTE, 0); cal.set(Calendar.SECOND, 0); cal.set(Calendar.MILLISECOND, 0);
        long day = cal.getTimeInMillis();
        PendingIntent open = PendingIntent.getActivity(c, 5, new Intent(c, Main.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        if (today.length > 0) {
            String[] s = Store.get(c).summary(day, day + 86400000L);
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_today);
            v.setTextViewText(R.id.w_min, s[0]); v.setTextViewText(R.id.w_plays, s[1] + (s[1].equals("1") ? " play" : " plays") + " today");
            v.setTextViewText(R.id.w_song, s[2].isEmpty() ? "Play some music ♡" : s[2]); v.setTextViewText(R.id.w_artist, s[3]);
            v.setOnClickPendingIntent(R.id.w_root, open);
            wm.updateAppWidget(today, v);
        }
        if (week.length > 0) {
            String[][] a = Store.get(c).topArtists(day - 6 * 86400000L, day + 86400000L, 3);
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_week);
            int[] ids = {R.id.w_a1, R.id.w_a2, R.id.w_a3};
            for (int i = 0; i < 3; i++) v.setTextViewText(ids[i], i < a.length ? (i + 1) + "  " + a[i][0] + "  ·  " + a[i][1] : (i == 0 ? "Your top artists show here" : ""));
            v.setOnClickPendingIntent(R.id.w_root, open);
            wm.updateAppWidget(week, v);
        }
    }

    public static class Today extends AppWidgetProvider { @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { P.init(c); last = 0; changed(c); } }
    public static class Week extends AppWidgetProvider { @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { P.init(c); last = 0; changed(c); } }
}
