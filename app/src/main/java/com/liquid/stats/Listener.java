package com.liquid.stats;

import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.ContentObserver;
import android.graphics.Bitmap;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.BatteryManager;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.io.File;
import java.io.FileOutputStream;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Reads what the music apps tell Android (their media session: the same title, artist, album, cover and position their notification shows)
 * and hands it to the Tracker, which turns it into plays. Needs "Notification access". Reads no notification text of any other app.
 * Apps you blocked (or did not choose yet) are only listed under Apps, never recorded.
 */
public class Listener extends NotificationListenerService implements MediaSessionManager.OnActiveSessionsChangedListener {
    static volatile Listener I;
    private HandlerThread thread; Handler h;
    private MediaSessionManager msm; private ComponentName me;
    private Tracker tracker;
    private final Map<String, MediaController> ctrls = new HashMap<>();
    private final Map<String, MediaController.Callback> cbs = new HashMap<>();
    private final Map<String, Bitmap> art = new HashMap<>();          // the newest cover of each session
    private final Map<String, String> lastSeen = new HashMap<>(); private String lastWhy = "";
    private final Set<String> viaNote = new HashSet<>();   // players found through their notification: Android's list may leave them out, so only their own "session ended" removes them
    private final SecureRandom rnd = new SecureRandom();
    private ContentObserver vol; private BroadcastReceiver batt; private boolean low, quiet;
    private int ticks;

    // ---------------- connect ----------------
    @Override public void onListenerConnected() {
        super.onListenerConnected();
        P.init(this); I = this;
        if (thread == null) { thread = new HandlerThread("tracker"); thread.start(); h = new Handler(thread.getLooper()); }
        h.post(this::start);
    }
    @Override public void onListenerDisconnected() {
        super.onListenerDisconnected(); if (h != null) h.post(this::saveOpen); Log.w("tracker disconnected by Android: asking to come back");
        try { requestRebind(new android.content.ComponentName(this, Listener.class)); } catch (Throwable ignored) { }   // ask to come back at once (OEMs drop listeners; we lose plays while it is away)
    }

    private void start() {
        if (tracker == null) {
            tracker = new Tracker(this::stored, wall -> devId() + "-" + Long.toString(wall, 36) + "-" + Integer.toString(rnd.nextInt(1 << 30), 36));
            tracker.note = Log::w;   // adb logcat -s LiquidStats: every play kept / counted / left out, and why
            settings();
            String open = P.s("open"); if (!open.isEmpty() && !open.equals("[]")) tracker.restore(open, SystemClock.elapsedRealtime());
        }
        me = new ComponentName(this, Listener.class);
        msm = (MediaSessionManager) getSystemService(Context.MEDIA_SESSION_SERVICE);
        try { msm.removeOnActiveSessionsChangedListener(this); } catch (Throwable ignored) { }   // connected again (after a rebind): one listener, not two
        try { msm.addOnActiveSessionsChangedListener(this, me, h); onActiveSessionsChanged(msm.getActiveSessions(me)); Log.w("tracker connected: listening to the music apps"); } catch (Throwable e) { Log.w("sessions: " + e); }
        try { StatusBarNotification[] a = getActiveNotifications(); if (a != null) for (StatusBarNotification n : a) fromNotification(n); } catch (Throwable ignored) { }   // players that are already playing
        if (vol == null) {
            vol = new ContentObserver(h) { @Override public void onChange(boolean self) { volume(); } };
            getContentResolver().registerContentObserver(Settings.System.CONTENT_URI, true, vol);
        }
        if (batt == null) {
            batt = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) {
                int lv = i.getIntExtra(BatteryManager.EXTRA_LEVEL, 100) * 100 / Math.max(1, i.getIntExtra(BatteryManager.EXTRA_SCALE, 100));
                boolean plugged = i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0; low = lv < 20 && !plugged; volume(); } };
            registerReceiver(batt, new IntentFilter(Intent.ACTION_BATTERY_CHANGED), null, h);
        }
        volume();
        if (P.b("syncOn")) Sync.start(this);
        h.removeCallbacks(tick); h.post(tick);
        if (P.b("keepAlive")) Keep.start(this);
    }

    @Override public void onDestroy() {
        // the service is stopping: every open play is finished and stored NOW (not later on another thread that may never run)
        try {
            if (tracker != null) { final Tracker t = tracker; Runnable r = () -> { t.stopAll(SystemClock.elapsedRealtime(), System.currentTimeMillis()); P.sp.edit().putString("open", "[]").commit(); };
                if (h != null && thread.getLooper().getThread() != Thread.currentThread()) { final Object lock = new Object(); synchronized (lock) { h.post(() -> { r.run(); synchronized (lock) { lock.notifyAll(); } }); try { lock.wait(1500); } catch (InterruptedException ignored) { } } }
                else r.run(); }
        } catch (Throwable ignored) { }
        try { if (msm != null) msm.removeOnActiveSessionsChangedListener(this); } catch (Throwable ignored) { }
        for (String k : new ArrayList<>(cbs.keySet())) unhook(k);
        try { if (vol != null) getContentResolver().unregisterContentObserver(vol); } catch (Throwable ignored) { }
        try { if (batt != null) unregisterReceiver(batt); } catch (Throwable ignored) { }
        Sync.stop();
        if (I == this) I = null;
        if (thread != null) thread.quitSafely();
        super.onDestroy();
    }

    /** The media sessions say everything, more exactly; but some phones (ColorOS / OxygenOS, MIUI, One UI builds) do not always tell us when a new
     *  player starts. A music app's notification carries its session, so a player we were not told about is picked up from it. No notification text is read. */
    @Override public void onNotificationPosted(StatusBarNotification sbn) { if (h != null) h.post(() -> fromNotification(sbn)); }
    private void fromNotification(StatusBarNotification sbn) {
        try {
            if (tracker == null || sbn == null || sbn.getPackageName().equals(getPackageName())) return;
            android.os.Bundle x = sbn.getNotification().extras; if (x == null) return;
            Object tok = x.getParcelable(android.app.Notification.EXTRA_MEDIA_SESSION);
            if (!(tok instanceof android.media.session.MediaSession.Token)) return;
            MediaController c = new MediaController(this, (android.media.session.MediaSession.Token) tok);
            String k = c.getPackageName() + "@" + Integer.toHexString(c.getSessionToken().hashCode());
            if (cbs.containsKey(k)) return;
            Log.w("player found through its notification (Android did not announce it): " + c.getPackageName());
            hook(k, c); viaNote.add(k); changed();
        } catch (Throwable e) { Log.w("notification session: " + e); }
    }

    // ---------------- sessions ----------------
    @Override public void onActiveSessionsChanged(List<MediaController> list) {
        Set<String> live = new HashSet<>();
        if (list != null) for (MediaController c : list) {
            String k = c.getPackageName() + "@" + Integer.toHexString(c.getSessionToken().hashCode()); live.add(k);
            if (cbs.containsKey(k)) continue;
            hook(k, c);
        }
        for (String k : new ArrayList<>(cbs.keySet())) if (!live.contains(k) && !viaNote.contains(k)) { unhook(k); tracker.gone(k, SystemClock.elapsedRealtime(), System.currentTimeMillis()); }
        changed();
    }

    private void hook(final String k, final MediaController c) {
        MediaController.Callback cb = new MediaController.Callback() {
            @Override public void onMetadataChanged(MediaMetadata m) { meta(k, c, m); }
            @Override public void onPlaybackStateChanged(PlaybackState s) { state(k, c, s); }
            @Override public void onSessionDestroyed() { unhook(k); tracker.gone(k, SystemClock.elapsedRealtime(), System.currentTimeMillis()); changed(); }
        };
        try { c.registerCallback(cb, h); } catch (Throwable e) { Log.w("could not follow " + c.getPackageName() + ": " + e); return; }
        cbs.put(k, cb); ctrls.put(k, c);
        String pk = c.getPackageName(); int d = Rules.decide(pk, P.set("allow"), P.set("block"), P.b("trackUnknown"));
        Log.w("player: " + pk + (!P.b("track") ? " (tracking is off)" : d == Rules.TRACK ? " (tracked)" : d == Rules.BLOCKED_APP ? " (not tracked: More › Apps)" : " (found: choose Track in More › Apps)"));
        meta(k, c, c.getMetadata()); state(k, c, c.getPlaybackState());
    }
    private void unhook(String k) { viaNote.remove(k); MediaController c = ctrls.remove(k); MediaController.Callback cb = cbs.remove(k); art.remove(k); if (c != null && cb != null) try { c.unregisterCallback(cb); } catch (Throwable ignored) { } }

    /** what the app says it plays */
    private void meta(String k, MediaController c, MediaMetadata m) {
        long now = SystemClock.elapsedRealtime(), wall = System.currentTimeMillis();
        String pkg = c.getPackageName();
        if (m == null) { tracker.meta(k, pkg, false, null, null, null, null, 0, null, now, wall); changed(); return; }
        String title = str(m, MediaMetadata.METADATA_KEY_TITLE, MediaMetadata.METADATA_KEY_DISPLAY_TITLE);
        String artist = str(m, MediaMetadata.METADATA_KEY_ARTIST, MediaMetadata.METADATA_KEY_ALBUM_ARTIST, MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, MediaMetadata.METADATA_KEY_AUTHOR);
        String album = str(m, MediaMetadata.METADATA_KEY_ALBUM), albumArtist = str(m, MediaMetadata.METADATA_KEY_ALBUM_ARTIST), mid = str(m, MediaMetadata.METADATA_KEY_MEDIA_ID);
        long dur = m.getLong(MediaMetadata.METADATA_KEY_DURATION); if (dur < 0 || dur > 6 * 3600000L) dur = 0;
        String[] td = Rules.tidy(title, artist, P.b("tidy")); title = td[0]; artist = td[1];
        if (!title.isEmpty()) noteApp(pkg, title + (artist.isEmpty() ? "" : " — " + artist), wall);
        boolean song = tracked(pkg) && !Rules.junk(title, artist) && (P.b("podcasts") || !Rules.podcast(mid, title, album, dur));
        if (!song && tracked(pkg) && !title.isEmpty()) { String why = Rules.junk(title, artist) ? "not a song (an ad, a scan, a notice)" : "a podcast or audiobook (More › Settings to count them)"; String sig = pkg + "|" + title; if (!sig.equals(lastWhy)) { lastWhy = sig; Log.w("left out: \"" + title + "\" in " + pkg + ": " + why); } }
        tracker.meta(k, pkg, song, title, artist, album, albumArtist, dur, mid, now, wall);
        if (song) { Bitmap b = bitmap(m); if (b != null) { art.put(k, b); saveArt(Rules.artKey(artist, album, title), b); } }
        changed();
    }
    private void state(String k, MediaController c, PlaybackState s) {
        long now = SystemClock.elapsedRealtime(), wall = System.currentTimeMillis();
        int st = Tracker.ST_STOPPED; long pos = -1, at = now; float sp = 1f;
        if (s != null) {
            st = Tracker.stateOf(s.getState());   // NONE is "no news" (between songs, loading), not "stopped"
            pos = s.getPosition(); at = s.getLastPositionUpdateTime(); sp = s.getPlaybackSpeed();
            if (st == Tracker.ST_PLAYING && Math.abs(sp) < 0.01f) sp = 1f;
        }
        tracker.state(k, c.getPackageName(), st, pos, at, sp, now, wall);
        changed();
    }

    private final Runnable tick = new Runnable() { @Override public void run() {
        long now = SystemClock.elapsedRealtime(), wall = System.currentTimeMillis();
        tracker.tick(now, wall);
        if (++ticks % 3 == 0 || !tracker.open()) saveOpen();   // every 15 s: what is open is saved, so a play is not lost if Android stops the app
        if (ticks % 12 == 0 && msm != null) try { onActiveSessionsChanged(msm.getActiveSessions(me)); } catch (Throwable ignored) { }   // about every minute: a player Android forgot to announce (or one that ended quietly) is caught
        if (Main.visible()) Main.event("now", nowJson());
        h.postDelayed(this, tracker.busy() ? 5000 : 30000);
    } };
    private void saveOpen() { if (tracker == null) return; P.sp.edit().putString("open", tracker.snapshot(SystemClock.elapsedRealtime(), System.currentTimeMillis())).apply(); }
    private void changed() { if (Main.visible()) Main.event("now", nowJson()); h.removeCallbacks(tick); h.postDelayed(tick, 5000); }

    /** a finished play: stored (with its cover key), then the app and the widgets hear about it */
    private void stored(final Tracker.Play p) {
        final String key = Rules.artKey(p.artist, p.album, p.title);
        Store.W.execute(() -> {
            if (!Store.get(this).add(p, "phone", key)) return;
            Main.event("play", p.json().substring(0, p.json().length() - 1) + ",\"art\":" + Json.quote(key) + ",\"dev\":\"phone\"}");
            Widgets.changed(this);
        });
    }

    // ---------------- your choices ----------------
    private boolean tracked(String pkg) { return P.b("track") && Rules.decide(pkg, P.set("allow"), P.set("block"), P.b("trackUnknown")) == Rules.TRACK; }
    private void settings() {
        tracker.keepMs = Math.max(1, P.i("keepSec")) * 1000L; tracker.countMs = Math.max(5, P.i("minPlay")) * 1000L;
        tracker.countRule = P.i("countRule"); tracker.loopCap = P.i("loopCap");
    }
    /** a setting changed in the app: the rules and the app choices apply right away (a blocked app's open play ends) */
    static void refresh() { final Listener l = I; if (l == null || l.h == null) return; l.h.post(() -> {
        if (l.tracker == null) return; l.settings(); l.volume();
        for (Map.Entry<String, MediaController> e : new ArrayList<>(l.ctrls.entrySet())) { l.meta(e.getKey(), e.getValue(), e.getValue().getMetadata()); l.state(e.getKey(), e.getValue(), e.getValue().getPlaybackState()); }
        if (P.b("syncOn")) Sync.start(l); else Sync.stop();
    }); }

    private void volume() {
        if (tracker == null) return;
        AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
        boolean muted = false; try { muted = am.getStreamVolume(AudioManager.STREAM_MUSIC) == 0 || am.isStreamMute(AudioManager.STREAM_MUSIC); } catch (Throwable ignored) { }
        quiet = (P.b("muteStop") && muted) || (P.b("batteryStop") && low);
        tracker.mute(quiet, SystemClock.elapsedRealtime(), System.currentTimeMillis());
    }

    // ---------------- apps seen ----------------
    private void noteApp(String pkg, String song, long wall) {
        if (song.equals(lastSeen.get(pkg))) return; lastSeen.put(pkg, song);
        final String name = label(pkg);
        Store.W.execute(() -> Store.get(this).seen(pkg, name, song, wall));
    }
    String label(String pkg) {
        String n = Rules.knownName(pkg); if (!n.isEmpty()) return n;
        try { PackageManager pm = getPackageManager(); ApplicationInfo ai = pm.getApplicationInfo(pkg, 0); return String.valueOf(pm.getApplicationLabel(ai)); } catch (Throwable e) { return pkg; }
    }

    // ---------------- what plays now ----------------
    static String nowJson() {
        Listener l = I; if (l == null || l.tracker == null) return "[]";
        return l.tracker.nowJson(SystemClock.elapsedRealtime());
    }
    static boolean connected() { return I != null; }

    // ---------------- covers ----------------
    private static Bitmap bitmap(MediaMetadata m) {
        for (String k : new String[]{MediaMetadata.METADATA_KEY_ALBUM_ART, MediaMetadata.METADATA_KEY_ART, MediaMetadata.METADATA_KEY_DISPLAY_ICON}) {
            try { Bitmap b = m.getBitmap(k); if (b != null && b.getWidth() > 8) return b; } catch (Throwable ignored) { }
        }
        return null;
    }
    private void saveArt(final String key, final Bitmap b) {
        final File f = Art.file(this, key); if (f.exists() && f.length() > 0) return;
        final Bitmap copy; try { copy = b.copy(Bitmap.Config.ARGB_8888, false); } catch (Throwable e) { return; }
        Store.W.execute(() -> {
            try {
                int s = Math.min(512, Math.max(copy.getWidth(), copy.getHeight())); float k = s / (float) Math.max(copy.getWidth(), copy.getHeight());
                Bitmap sc = Bitmap.createScaledBitmap(copy, Math.max(1, Math.round(copy.getWidth() * k)), Math.max(1, Math.round(copy.getHeight() * k)), true);
                File tmp = new File(f.getPath() + ".tmp");
                try (FileOutputStream o = new FileOutputStream(tmp)) { sc.compress(Bitmap.CompressFormat.JPEG, 88, o); }
                if (!tmp.renameTo(f)) tmp.delete();
            } catch (Throwable ignored) { }
        });
    }

    private static String str(MediaMetadata m, String... keys) {
        for (String k : keys) { try { CharSequence v = m.getText(k); if (v != null && v.toString().trim().length() > 0) return v.toString().trim(); } catch (Throwable ignored) { } }
        return "";
    }
    private String id;
    private String devId() { if (id == null) { id = P.s("devId"); if (id.isEmpty()) { id = Long.toString(System.currentTimeMillis(), 36).substring(3) + Integer.toString(rnd.nextInt(1296), 36); P.put("devId", id); } } return id; }
}
