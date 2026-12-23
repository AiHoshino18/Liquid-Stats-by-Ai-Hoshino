package com.liquid.stats;

import android.app.Notification;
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
import android.media.session.MediaSession;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.BatteryManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.provider.Settings;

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
 * The tracker's home (v10.1). Like Liquid Dark, whose tracker lives inside its always-running playback service, the Liquid Stats tracker no longer lives
 * inside the notification listener (Android and phone makers unbind that one whenever they like, and every song played meanwhile was lost).
 * It lives for as long as the app's process does, and the always-on tracking note (Keep) keeps that process alive.
 * It finds players three ways, so one missing door is not enough to stop it:
 *  1. Android's list of media sessions (needs Notification access to be switched on; the listener does NOT have to be connected),
 *  2. a music app's notification, which carries its session: from the notification listener, and
 *  3. the same notification seen by the Accessibility service, which works even when Notification access is off.
 * A song's position is saved every 5 seconds while something plays, so a stopped app loses at most a few seconds.
 * Apps you blocked (or did not choose yet) are only listed under Apps, never recorded. No notification text is ever read.
 */
final class Hub implements MediaSessionManager.OnActiveSessionsChangedListener {
    private static volatile Hub I;
    final Context c;
    private final HandlerThread thread; final Handler h;
    private MediaSessionManager msm; private final ComponentName me;
    private boolean sessionsOk;           // Android's session list is being followed
    private Tracker tracker;
    private final Map<String, MediaController> ctrls = new HashMap<>();
    private final Map<String, MediaController.Callback> cbs = new HashMap<>();
    private final Map<String, String> lastSeen = new HashMap<>(); private String lastWhy = "";
    private final Set<String> viaNote = new HashSet<>();   // players found through their notification: Android's list may leave them out, so only their own "session ended" removes them
    private final SecureRandom rnd = new SecureRandom();
    private ContentObserver vol; private BroadcastReceiver batt; private boolean low;
    private int ticks;

    private Hub(Context ctx) {
        c = ctx.getApplicationContext(); P.init(c);
        me = new ComponentName(c, Listener.class);
        thread = new HandlerThread("tracker"); thread.start(); h = new Handler(thread.getLooper());
        h.post(this::start);
    }
    /** start (or just wake) the tracker; safe to call from anywhere, any number of times */
    static Hub get(Context ctx) {
        Hub x = I;
        if (x == null) synchronized (Hub.class) { if (I == null) I = new Hub(ctx); x = I; }
        return x;
    }
    static void wake(Context ctx) { Hub x = get(ctx); x.h.post(x::attach); }
    static boolean running() { Hub x = I; return x != null && (x.sessionsOk || Access.on || Listener.connected()); }

    private void start() {
        if (tracker == null) {
            tracker = new Tracker(this::stored, wall -> devId() + "-" + Long.toString(wall, 36) + "-" + Integer.toString(rnd.nextInt(1 << 30), 36));
            tracker.note = Log::w;   // adb logcat -s LiquidStats: every play kept / counted / left out, and why
            settings();
            String open = P.s("open"); if (!open.isEmpty() && !open.equals("[]")) tracker.restore(open, SystemClock.elapsedRealtime());
        }
        attach();
        if (vol == null) {
            vol = new ContentObserver(h) { @Override public void onChange(boolean self) { volume(); } };
            try { c.getContentResolver().registerContentObserver(Settings.System.CONTENT_URI, true, vol); } catch (Throwable ignored) { }
        }
        if (batt == null) {
            batt = new BroadcastReceiver() { @Override public void onReceive(Context x, Intent i) {
                int lv = i.getIntExtra(BatteryManager.EXTRA_LEVEL, 100) * 100 / Math.max(1, i.getIntExtra(BatteryManager.EXTRA_SCALE, 100));
                boolean plugged = i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0; low = lv < 20 && !plugged; volume(); } };
            try { c.registerReceiver(batt, new IntentFilter(Intent.ACTION_BATTERY_CHANGED), null, h); } catch (Throwable ignored) { }
        }
        volume();
        if (P.b("syncOn")) Sync.start(c);
        h.removeCallbacks(tick); h.post(tick);
        Keep.start(c);   // always on, no switch: the tracker stops on many phones without it
    }

    /** follow Android's list of media sessions. It needs Notification access switched on (not the listener connected), so it is tried again every minute until it works. */
    private void attach() {
        if (msm == null) msm = (MediaSessionManager) c.getSystemService(Context.MEDIA_SESSION_SERVICE);
        if (msm == null || !Watch.access(c)) { if (sessionsOk) Log.w("Notification access is off: following players through their notifications only"); sessionsOk = false; return; }
        try {
            try { msm.removeOnActiveSessionsChangedListener(this); } catch (Throwable ignored) { }   // one listener, not two
            msm.addOnActiveSessionsChangedListener(this, me, h);
            if (!sessionsOk) Log.w("tracker connected: listening to the music apps");
            sessionsOk = true;
            onActiveSessionsChanged(msm.getActiveSessions(me));
        } catch (Throwable e) { sessionsOk = false; Log.w("sessions: " + e); }
    }

    /** A music app's notification carries its session. From the notification listener or the Accessibility service; only the session token is used, never the text. */
    static void fromNotification(Context ctx, String pkg, Notification n) {
        if (n == null || pkg == null) return;
        final Hub x = get(ctx);
        if (pkg.equals(x.c.getPackageName())) return;
        Bundle e = n.extras; if (e == null) return;
        final Object tok; try { tok = e.getParcelable(Notification.EXTRA_MEDIA_SESSION); } catch (Throwable t) { return; }
        if (!(tok instanceof MediaSession.Token)) return;
        x.h.post(() -> x.fromToken((MediaSession.Token) tok));
    }
    private void fromToken(MediaSession.Token tok) {
        try {
            if (tracker == null) return;
            MediaController mc = new MediaController(c, tok);
            String k = key(mc);
            if (cbs.containsKey(k)) return;
            Log.w("player found through its notification: " + mc.getPackageName());
            hook(k, mc); viaNote.add(k); changed();
        } catch (Throwable e) { Log.w("notification session: " + e); }
    }
    private static String key(MediaController mc) { return mc.getPackageName() + "@" + Integer.toHexString(mc.getSessionToken().hashCode()); }

    // ---------------- sessions ----------------
    @Override public void onActiveSessionsChanged(List<MediaController> list) {
        if (tracker == null) return;
        Set<String> live = new HashSet<>();
        if (list != null) for (MediaController mc : list) {
            String k = key(mc); live.add(k);
            if (cbs.containsKey(k)) continue;
            hook(k, mc);
        }
        for (String k : new ArrayList<>(cbs.keySet())) if (!live.contains(k) && !viaNote.contains(k)) { unhook(k); tracker.gone(k, SystemClock.elapsedRealtime(), System.currentTimeMillis()); }
        changed();
    }

    private void hook(final String k, final MediaController mc) {
        MediaController.Callback cb = new MediaController.Callback() {
            @Override public void onMetadataChanged(MediaMetadata m) { meta(k, mc, m); }
            @Override public void onPlaybackStateChanged(PlaybackState s) { state(k, mc, s); }
            @Override public void onSessionDestroyed() { unhook(k); tracker.gone(k, SystemClock.elapsedRealtime(), System.currentTimeMillis()); changed(); }
        };
        try { mc.registerCallback(cb, h); } catch (Throwable e) { Log.w("could not follow " + mc.getPackageName() + ": " + e); return; }
        cbs.put(k, cb); ctrls.put(k, mc);
        String pk = mc.getPackageName(); int d = Rules.decide(pk, P.set("allow"), P.set("block"), P.b("trackUnknown"));
        Log.w("player: " + pk + (!P.b("track") ? " (tracking is off)" : d == Rules.TRACK ? " (tracked)" : d == Rules.BLOCKED_APP ? " (not tracked: More › Apps)" : " (found: choose Track in More › Apps)"));
        meta(k, mc, mc.getMetadata()); state(k, mc, mc.getPlaybackState());
    }
    private void unhook(String k) { viaNote.remove(k); MediaController mc = ctrls.remove(k); MediaController.Callback cb = cbs.remove(k); if (mc != null && cb != null) try { mc.unregisterCallback(cb); } catch (Throwable ignored) { } }

    /** what the app says it plays */
    private void meta(String k, MediaController mc, MediaMetadata m) {
        long now = SystemClock.elapsedRealtime(), wall = System.currentTimeMillis();
        String pkg = mc.getPackageName();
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
        if (song) { Bitmap b = bitmap(m); if (b != null) saveArt(Rules.artKey(artist, album, title), b); }
        changed();
    }
    private void state(String k, MediaController mc, PlaybackState s) {
        long now = SystemClock.elapsedRealtime(), wall = System.currentTimeMillis();
        int st = Tracker.ST_STOPPED; long pos = -1, at = now; float sp = 1f;
        if (s != null) {
            st = Tracker.stateOf(s.getState());   // NONE is "no news" (between songs, loading), not "stopped"
            pos = s.getPosition(); at = s.getLastPositionUpdateTime(); sp = s.getPlaybackSpeed();
            if (st == Tracker.ST_PLAYING && Math.abs(sp) < 0.01f) sp = 1f;
        }
        tracker.state(k, mc.getPackageName(), st, pos, at, sp, now, wall);
        changed();
    }

    /** the heartbeat: every 5 s while something plays (like Liquid Dark), every 30 s otherwise */
    private final Runnable tick = new Runnable() { @Override public void run() {
        long now = SystemClock.elapsedRealtime(), wall = System.currentTimeMillis();
        tracker.tick(now, wall);
        ticks++;
        if (tracker.busy() || ticks % 3 == 0 || !tracker.open()) saveOpen();   // what is open is saved, so a play is not lost if Android stops the app
        // the players are polled too: a phone that forgets to send "playing" / "next song" does not stop the counting
        for (Map.Entry<String, MediaController> e : new ArrayList<>(ctrls.entrySet())) {
            try { PlaybackState s = e.getValue().getPlaybackState(); if (s != null && s.getState() == PlaybackState.STATE_PLAYING) { meta(e.getKey(), e.getValue(), e.getValue().getMetadata()); state(e.getKey(), e.getValue(), s); } } catch (Throwable ignored) { }
        }
        if (!sessionsOk || ticks % 12 == 0) attach();   // Notification access just switched on, or a player Android forgot to announce
        if (Main.visible()) Main.event("now", nowJson());
        h.removeCallbacks(this); h.postDelayed(this, tracker.busy() ? 5000 : 30000);
    } };
    private void saveOpen() { if (tracker == null) return; P.sp.edit().putString("open", tracker.snapshot(SystemClock.elapsedRealtime(), System.currentTimeMillis())).apply(); }
    private void changed() { if (Main.visible()) Main.event("now", nowJson()); h.removeCallbacks(tick); h.postDelayed(tick, 5000); }
    /** the app is being closed for good: every open play is finished and stored now */
    static void flush() { Hub x = I; if (x == null || x.tracker == null) return; x.h.post(x::saveOpen); }

    /** a finished play: stored (with its cover key), then the app and the widgets hear about it */
    private void stored(final Tracker.Play p) {
        final String key = Rules.artKey(p.artist, p.album, p.title);
        Store.W.execute(() -> {
            if (!Store.get(c).add(p, "phone", key)) return;
            Main.event("play", p.json().substring(0, p.json().length() - 1) + ",\"art\":" + Json.quote(key) + ",\"dev\":\"phone\"}");
            Widgets.changed(c);
        });
    }

    // ---------------- your choices ----------------
    private boolean tracked(String pkg) { return P.b("track") && Rules.decide(pkg, P.set("allow"), P.set("block"), P.b("trackUnknown")) == Rules.TRACK; }
    private void settings() {
        tracker.keepMs = Math.max(1, P.i("keepSec")) * 1000L; tracker.countMs = Math.max(5, P.i("minPlay")) * 1000L;
        tracker.countRule = P.i("countRule"); tracker.loopCap = P.i("loopCap");
    }
    /** a setting changed in the app: the rules and the app choices apply right away (a blocked app's open play ends) */
    static void refresh() { final Hub x = I; if (x == null) return; x.h.post(() -> {
        if (x.tracker == null) return; x.settings(); x.volume();
        for (Map.Entry<String, MediaController> e : new ArrayList<>(x.ctrls.entrySet())) { x.meta(e.getKey(), e.getValue(), e.getValue().getMetadata()); x.state(e.getKey(), e.getValue(), e.getValue().getPlaybackState()); }
        if (P.b("syncOn")) Sync.start(x.c); else Sync.stop();
    }); }

    private void volume() {
        if (tracker == null) return;
        AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        boolean muted = false; try { muted = am.getStreamVolume(AudioManager.STREAM_MUSIC) == 0 || am.isStreamMute(AudioManager.STREAM_MUSIC); } catch (Throwable ignored) { }
        boolean quiet = (P.b("muteStop") && muted) || (P.b("batteryStop") && low);
        tracker.mute(quiet, SystemClock.elapsedRealtime(), System.currentTimeMillis());
    }

    // ---------------- apps seen ----------------
    private void noteApp(String pkg, String song, long wall) {
        if (song.equals(lastSeen.get(pkg))) return; lastSeen.put(pkg, song);
        final String name = label(pkg);
        Store.W.execute(() -> Store.get(c).seen(pkg, name, song, wall));
    }
    private String label(String pkg) {
        String n = Rules.knownName(pkg); if (!n.isEmpty()) return n;
        try { PackageManager pm = c.getPackageManager(); ApplicationInfo ai = pm.getApplicationInfo(pkg, 0); return String.valueOf(pm.getApplicationLabel(ai)); } catch (Throwable e) { return pkg; }
    }

    // ---------------- what plays now ----------------
    /** for the Stats page: is the tracker on, through which doors, and which players it follows right now (app, playing or not, counted or not) */
    static String statusJson(Context ctx) {
        Hub x = I; StringBuilder j = new StringBuilder("{\"on\":").append(running()).append(",\"access\":").append(Access.on || Access.enabled(ctx))
            .append(",\"listener\":").append(Watch.access(ctx)).append(",\"players\":[");
        if (x != null) { boolean first = true;
            for (Map.Entry<String, MediaController> e : new ArrayList<>(x.ctrls.entrySet())) {
                MediaController mc = e.getValue(); String pk = mc.getPackageName(); boolean pl = false;
                try { PlaybackState s = mc.getPlaybackState(); pl = s != null && s.getState() == PlaybackState.STATE_PLAYING; } catch (Throwable ignored) { }
                if (!first) j.append(','); first = false;
                j.append("{\"pkg\":").append(Json.quote(pk)).append(",\"name\":").append(Json.quote(x.label(pk))).append(",\"playing\":").append(pl).append(",\"tracked\":").append(x.tracked(pk)).append('}');
            }
        }
        return j.append("]}").toString();
    }
    static String nowJson() {
        Hub x = I; if (x == null || x.tracker == null) return "[]";
        return x.tracker.nowJson(SystemClock.elapsedRealtime());
    }

    // ---------------- covers ----------------
    private static Bitmap bitmap(MediaMetadata m) {
        for (String k : new String[]{MediaMetadata.METADATA_KEY_ALBUM_ART, MediaMetadata.METADATA_KEY_ART, MediaMetadata.METADATA_KEY_DISPLAY_ICON}) {
            try { Bitmap b = m.getBitmap(k); if (b != null && b.getWidth() > 8) return b; } catch (Throwable ignored) { }
        }
        return null;
    }
    private void saveArt(final String key, final Bitmap b) {
        final File f = Art.file(c, key); if (f.exists() && f.length() > 0) return;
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
