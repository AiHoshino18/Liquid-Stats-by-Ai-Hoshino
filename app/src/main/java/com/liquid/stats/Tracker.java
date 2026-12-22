package com.liquid.stats;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The play counter. Turns media-session updates (what the music apps tell Android, the same data their notification shows) into plays.
 * Pure Java, no Android: every rule is unit tested in TrackerTest (loops, seeks, pauses, skips, two-step titles, duplicates, mute, crashes).
 * Times: now = a clock that never jumps (SystemClock.elapsedRealtime on the phone); wall = the date clock (System.currentTimeMillis).
 *
 * How a play is measured
 *  - listening time (ms) = real time while the app says PLAYING (buffering, paused and muted time do not count);
 *  - covered = how much of the song was heard (time x speed, never more than the song), so completion = covered / length;
 *  - full >= 80 %, partial 30-79 %, skip < 30 % (like Tempo); shorter than 5 s is not kept at all (an accidental tap);
 *  - a play counts when it is not a skip and lasted 30 s (or half of a song shorter than a minute).
 * Loops
 *  - repeat-one is caught both ways: the app says the position went back to 0, or it says nothing and the position runs past the end;
 *  - every loop is a play of its own; up to loopCap loops in a row count (songs under a minute: 3), more are kept but marked "on repeat by itself";
 *  - pausing or moving in the song is you being there: the count starts again.
 */
final class Tracker {
    interface Sink { void play(Play p); }
    interface Ids { String next(long wall); }

    static final int FULL = 0, PARTIAL = 1, SKIP = 2;
    static final int F_LOOP = 1, F_CAPPED = 2, F_RECOVERED = 4, F_IMPORTED = 8, F_PC = 16, F_INFERRED = 32;
    static final int ST_PLAYING = 1, ST_PAUSED = 2, ST_STOPPED = 3, ST_WAITING = 4;
    /** Android's PlaybackState number -> ST_*. NONE (0) is "no news", not "stopped": many players send it for a moment between two songs
     *  or while they load, and it used to end the open play there and split one listen into two. Only STOPPED (1) and ERROR (7) end a play. */
    static int stateOf(int android) {
        switch (android) {
            case 3: case 4: case 5: return ST_PLAYING;            // playing, fast forward, rewind
            case 2: return ST_PAUSED;
            case 1: case 7: return ST_STOPPED;                    // stopped, error
            default: return ST_WAITING;                           // none, buffering, connecting, skipping
        }
    }
    interface Note { void note(String s); }
    Note note;   // the debug log (adb logcat -s LiquidStats): why a play was kept, counted or left out
    private void say(String s) { if (note != null) try { note.note(s); } catch (Throwable ignored) { } }

    static final class Play {
        String id = "", pkg = "", title = "", artist = "", album = "", albumArtist = "", mediaId = "";
        long start, end, ms, dur, covered; int pauses, seeks, pct = -1, kind = SKIP, flags; boolean counted;
        long startNow;   // working value, not stored
        String json() {
            return "{\"id\":" + Json.quote(id) + ",\"pkg\":" + Json.quote(pkg) + ",\"t\":" + Json.quote(title) + ",\"a\":" + Json.quote(artist) + ",\"al\":" + Json.quote(album)
                    + ",\"aa\":" + Json.quote(albumArtist) + ",\"mid\":" + Json.quote(mediaId) + ",\"s\":" + start + ",\"e\":" + end + ",\"ms\":" + ms + ",\"dur\":" + dur
                    + ",\"cov\":" + covered + ",\"pz\":" + pauses + ",\"sk\":" + seeks + ",\"pct\":" + pct + ",\"k\":" + kind + ",\"fl\":" + flags + ",\"q\":" + (counted ? 1 : 0) + "}";
        }
    }

    // ---- settings (the app sets them from your choices) ----
    long keepMs = 5000;          // shorter than this is not kept
    long countMs = 30000;        // the shortest play that counts (or half of a song shorter than a minute)
    int countRule = 0;           // 0: 30 % or more counts (Tempo), 1: 50 % or 4 minutes (Last.fm)
    int loopCap = 10;            // loops of one song in a row that count; 0 = no limit
    long pauseEndMs = 30 * 60000L;
    static final long SLACK = 3000;   // position differences smaller than this are not a seek

    private final Sink sink; private final Ids ids;
    private final Map<String, S> sessions = new LinkedHashMap<>();
    private final List<Play> pending = new ArrayList<>(); private long pendingUntil;
    private boolean muted;

    Tracker(Sink sink, Ids ids) { this.sink = sink; this.ids = ids; }

    static final class S {
        final String key; String pkg;
        String title = "", artist = "", album = "", albumArtist = "", mediaId = ""; long dur; boolean hasMeta;
        boolean playing; float speed = 1f; long pos = -1, posAt;   // last reported position and when it was true (now clock)
        Play cur; long acc;            // acc: the now-time up to which cur has its listening time
        int loops; long pausedAt = -1; boolean durBad, posBad; int frozen;
        S(String key, String pkg) { this.key = key; this.pkg = pkg; }
        long est(long now) { if (pos < 0 || posBad) return -1; return playing ? pos + (long) ((now - posAt) * speed) : pos; }
    }

    private S sess(String key, String pkg) { S s = sessions.get(key); if (s == null) { s = new S(key, pkg); sessions.put(key, s); } if (pkg != null && !pkg.isEmpty()) s.pkg = pkg; return s; }

    // ================= input =================
    /** New song info. song = false: what plays is not a song (a podcast, an ad, a video, nothing): the open play ends. */
    void meta(String key, String pkg, boolean song, String title, String artist, String album, String albumArtist, long dur, String mediaId, long now, long wall) {
        S s = sess(key, pkg);
        credit(s, now, wall);
        title = nz(title); artist = nz(artist); album = nz(album); albumArtist = nz(albumArtist); mediaId = nz(mediaId);
        if (!song || title.isEmpty()) { close(s, now, wall); s.hasMeta = false; s.title = s.artist = s.album = s.albumArtist = s.mediaId = ""; s.dur = 0; return; }
        if (s.hasMeta && Rules.same(title, artist, s.title, s.artist)) {   // the same song: fill in what came late (album, length)
            if (!album.isEmpty()) s.album = album; if (!albumArtist.isEmpty()) s.albumArtist = albumArtist; if (!mediaId.isEmpty()) s.mediaId = mediaId;
            if (dur > 0 && dur != s.dur) { s.dur = dur; s.durBad = false; }
            if (s.cur != null) { s.cur.album = s.album; s.cur.albumArtist = s.albumArtist; s.cur.mediaId = s.mediaId; s.cur.dur = s.dur; }
            return;
        }
        boolean young = s.cur != null && s.cur.ms < 2000 && now - s.cur.startNow < 4000;
        if (!young) close(s, now, wall);
        s.title = title; s.artist = artist; s.album = album; s.albumArtist = albumArtist; s.mediaId = mediaId; s.dur = dur; s.hasMeta = true;
        s.loops = 0; s.durBad = false; s.pos = -1;   // the position is the new song's only after the app's next state
        if (young) {   // a title then an artist a moment later (two-step update), or a skip within 2 s: the open play becomes this song
            Play p = s.cur; p.title = title; p.artist = artist; p.album = album; p.albumArtist = albumArtist; p.mediaId = mediaId; p.dur = dur; p.covered = p.ms; p.flags = 0;
            return;
        }
        if (s.playing) open(s, now, wall);
    }

    /** New playback state: st = ST_*, pos = position in the song (ms, -1 unknown), posAt = when that position was true (now clock), speed. */
    void state(String key, String pkg, int st, long pos, long posAt, float speed, long now, long wall) {
        S s = sess(key, pkg);
        if (posAt <= 0 || posAt > now) posAt = now;
        if (!(speed > 0)) speed = 1f;
        boolean wasPlaying = s.playing, playingNow = st == ST_PLAYING;
        credit(s, now, wall);
        if (s.cur != null && !s.posBad && s.pos >= 0 && pos >= 0) {
            long exp = s.est(now), got = pos + (playingNow ? (long) ((now - posAt) * speed) : 0), diff = got - exp;
            if (diff < -SLACK) {
                boolean atStart = got <= 5000, nearEnd = s.dur > 0 && exp >= s.dur - 6000;
                boolean heard = s.dur > 0 ? s.cur.covered >= s.dur / 2 : s.cur.ms >= 120000;
                if (atStart && nearEnd) loopTo(s, now, wall, true, false);          // it ran to the end and started again by itself (repeat one)
                else if (atStart && heard) loopTo(s, now, wall, false, false);     // you played it again after hearing most of it
                else if (wasPlaying && playingNow && pos == s.pos && posAt > s.posAt + 1500) {   // the same position again while playing: a seek, or this app's position is broken
                    s.cur.seeks++; here(s);
                    if (++s.frozen >= 2) { s.posBad = true; s.cur.seeks = Math.max(0, s.cur.seeks - s.frozen); }   // twice: broken, only real time is used for it
                }
                else { s.cur.seeks++; here(s); }                                    // you moved back in the song
            } else if (diff > SLACK) { s.cur.seeks++; here(s); }                  // you moved forward: the jumped part is not heard
            else s.frozen = 0;
        }
        if (s.dur > 0 && pos > s.dur + 2000) s.durBad = true;                   // the app's length is wrong: no loop guessing for this song
        s.pos = pos; s.posAt = posAt; s.speed = speed;
        if (playingNow && !wasPlaying) {
            if (s.pausedAt >= 0 && s.cur != null) here(s);                       // you came back: loops count again
            s.pausedAt = -1; s.playing = true; s.acc = now;
            if (s.cur == null && s.hasMeta) open(s, now, wall);
        } else if (!playingNow) {
            if (wasPlaying) { s.playing = false; if (st == ST_PAUSED && s.cur != null) { s.cur.pauses++; here(s); } s.pausedAt = now; }
            if (st == ST_STOPPED) { close(s, now, wall); s.pausedAt = -1; }
        }
    }

    /** the session ended (the app closed its player) */
    void gone(String key, long now, long wall) { S s = sessions.get(key); if (s == null) return; credit(s, now, wall); close(s, now, wall); sessions.remove(key); }

    /** media volume went to 0 (muted) or came back: muted time does not count */
    void mute(boolean m, long now, long wall) { if (m == muted) return; for (S s : sessions.values()) credit(s, now, wall); muted = m; }
    boolean muted() { return muted; }

    /** every few seconds: loops the app did not mention, long pauses end the play, recovered plays are handed over */
    void tick(long now, long wall) {
        for (S s : new ArrayList<>(sessions.values())) {
            credit(s, now, wall);
            if (!s.playing && s.cur != null && s.pausedAt >= 0 && now - s.pausedAt >= pauseEndMs) close(s, s.pausedAt, wall - (now - s.pausedAt));
        }
        if (!pending.isEmpty() && now >= pendingUntil) flushPending();
    }

    /** close everything now (the service is stopping) */
    void stopAll(long now, long wall) { for (S s : new ArrayList<>(sessions.values())) { credit(s, now, wall); close(s, now, wall); } sessions.clear(); flushPending(); }

    boolean busy() { for (S s : sessions.values()) if (s.playing && s.cur != null) return true; return false; }
    boolean open() { for (S s : sessions.values()) if (s.cur != null) return true; return !pending.isEmpty(); }

    // ================= plays =================
    private void credit(S s, long now, long wall) {
        if (s.cur == null || !s.playing) { s.acc = now; return; }
        // repeat-one without a word from the app: the position ran past the end of the song
        for (int guard = 0; guard < 500 && s.dur > 0 && !s.durBad && !s.posBad && s.pos >= 0; guard++) {
            long e = s.est(now); if (e < s.dur + 2500) break;
            long wrapAt = Math.max(s.acc, s.posAt + (long) ((s.dur - s.pos) / s.speed));
            if (wrapAt > now) break;
            add(s, wrapAt);
            loopTo(s, wrapAt, wall - (now - wrapAt), true, true);
            s.pos = 0; s.posAt = wrapAt;
            if (s.cur == null) break;
        }
        add(s, now);
    }
    private void add(S s, long t) {
        long dt = t - s.acc;
        if (dt > 0 && s.cur != null && !muted) { s.cur.ms += dt; s.cur.covered += s.posBad ? dt : (long) (dt * s.speed); if (s.dur > 0 && s.cur.covered > s.dur) s.cur.covered = s.dur; }
        if (t > s.acc) s.acc = t;
    }

    private void open(S s, long now, long wall) {
        for (S o : sessions.values()) if (o != s && o.cur != null && o.playing && Rules.same(o.title, o.artist, s.title, s.artist)) { say("\"" + s.title + "\" also plays in " + s.pkg + ": counted once, in " + o.pkg); return; }   // the same song in a second session (casting, two apps): counted once
        for (Iterator<Play> it = pending.iterator(); it.hasNext(); ) {   // the play that was open when the app was stopped: it goes on
            Play p = it.next();
            if (p.pkg.equals(s.pkg) && Rules.same(p.title, p.artist, s.title, s.artist)) { it.remove(); p.startNow = now - 10000; p.flags &= ~F_RECOVERED; s.cur = p; s.acc = now; return; }
        }
        Play p = new Play();
        p.id = ids.next(wall); p.pkg = s.pkg; p.title = s.title; p.artist = s.artist; p.album = s.album; p.albumArtist = s.albumArtist; p.mediaId = s.mediaId; p.dur = s.dur;
        p.start = wall; p.startNow = now; s.cur = p; s.acc = now;
        say("listening: \"" + p.title + "\" by " + p.artist + " in " + p.pkg + (p.dur > 0 ? " (" + p.dur / 1000 + " s long)" : ""));
    }

    /** you did something (pause, play, move in the song): you are there, so the song on repeat counts again */
    private static void here(S s) { s.loops = 0; if (s.cur != null) s.cur.flags &= ~F_CAPPED; }

    private void loopTo(S s, long t, long wall, boolean auto, boolean inferred) {
        add(s, t); close(s, t, wall);
        s.loops = auto ? s.loops + 1 : 0;
        open(s, t, wall); if (s.cur == null) return;
        s.cur.flags |= F_LOOP | (inferred ? F_INFERRED : 0);
        int cap = loopCap <= 0 ? 0 : (s.dur > 0 && s.dur < 60000 ? Math.min(loopCap, 3) : loopCap);
        if (auto && cap > 0 && s.loops > cap) s.cur.flags |= F_CAPPED;
    }

    private void close(S s, long now, long wall) {
        Play p = s.cur; if (p == null) return;
        if (s.playing) add(s, now);
        s.cur = null;
        p.end = Math.max(p.start, wall); if (p.dur <= 0) p.dur = s.dur;
        emit(p);
    }

    private void emit(Play p) {
        finish(p);
        String what = "\"" + p.title + "\" by " + p.artist + " (" + p.pkg + "): " + p.ms / 1000 + " s heard" + (p.pct >= 0 ? ", " + p.pct + " %" : "");
        if (p.ms >= keepMs) { sink.play(p); say("play saved: " + what + (p.counted ? ", counts" : p.kind == SKIP ? ", a skip (does not count)" : (p.flags & F_CAPPED) != 0 ? ", on repeat by itself (does not count)" : ", too short to count")); }
        else say("not kept (shorter than " + keepMs / 1000 + " s): " + what);
    }

    /** completion, full / partial / skip, counts or not */
    void finish(Play p) {
        if (p.dur > 0) { if (p.covered > p.dur) p.covered = p.dur; p.pct = (int) Math.min(100, Math.round(p.covered * 100.0 / p.dur)); }
        if (p.dur > 0) p.kind = p.pct >= 80 ? FULL : p.pct >= 30 ? PARTIAL : SKIP;
        else p.kind = p.ms >= 240000 ? FULL : p.ms >= 30000 ? PARTIAL : SKIP;
        long need = p.dur > 0 ? Math.min(countMs, p.dur / 2) : countMs;
        boolean rule = countRule == 1 ? (p.dur > 0 ? p.pct >= 50 || p.ms >= 240000 : p.ms >= 240000) : p.kind != SKIP;
        p.counted = rule && (p.flags & F_CAPPED) == 0 && p.ms >= need;
    }

    // ================= what is open now (for the app and after a crash) =================
    /** the open plays as JSON (saved every few seconds, so a play is not lost when Android stops the app) */
    String snapshot(long now, long wall) {
        StringBuilder b = new StringBuilder("[");
        for (S s : sessions.values()) {
            credit(s, now, wall); if (s.cur == null) continue;
            if (b.length() > 1) b.append(',');
            String j = s.cur.json(); b.append(j, 0, j.length() - 1).append(",\"cw\":").append(wall).append('}');
        }
        for (Play p : pending) { if (b.length() > 1) b.append(','); String j = p.json(); b.append(j, 0, j.length() - 1).append(",\"cw\":").append(p.end).append('}'); }
        return b.append(']').toString();
    }

    /** after the app was stopped: the plays that were open come back. When the same song is still playing in the same app (within 15 s) the play goes on; otherwise it ends where it was last saved. */
    void restore(String json, long now) {
        Object o = Json.parse(json); if (!(o instanceof List)) return;
        for (Object x : (List<?>) o) {
            if (!(x instanceof Map)) continue;
            Play p = new Play();
            p.id = Json.str(x, "id"); p.pkg = Json.str(x, "pkg"); p.title = Json.str(x, "t"); p.artist = Json.str(x, "a"); p.album = Json.str(x, "al"); p.albumArtist = Json.str(x, "aa"); p.mediaId = Json.str(x, "mid");
            p.start = (long) Json.num(x, 0, "s"); p.ms = (long) Json.num(x, 0, "ms"); p.dur = (long) Json.num(x, 0, "dur"); p.covered = (long) Json.num(x, 0, "cov");
            p.pauses = (int) Json.num(x, 0, "pz"); p.seeks = (int) Json.num(x, 0, "sk"); p.flags = (int) Json.num(x, 0, "fl") | F_RECOVERED;
            p.end = (long) Json.num(x, p.start + p.ms, "cw");
            if (p.id.isEmpty() || p.start <= 0 || p.title.isEmpty()) continue;
            pending.add(p);
        }
        pendingUntil = now + 15000;
    }
    private void flushPending() { List<Play> l = new ArrayList<>(pending); pending.clear(); for (Play p : l) emit(p); }

    /** what is playing, for the app's "Now tracking" card */
    String nowJson(long now) {
        StringBuilder b = new StringBuilder("[");
        for (S s : sessions.values()) {
            if (!s.hasMeta) continue;
            if (b.length() > 1) b.append(',');
            b.append("{\"pkg\":").append(Json.quote(s.pkg)).append(",\"t\":").append(Json.quote(s.title)).append(",\"a\":").append(Json.quote(s.artist)).append(",\"al\":").append(Json.quote(s.album))
             .append(",\"playing\":").append(s.playing).append(",\"pos\":").append(Math.max(-1, s.est(now))).append(",\"dur\":").append(s.dur)
             .append(",\"ms\":").append(s.cur == null ? 0 : s.cur.ms).append(",\"tracked\":").append(s.cur != null).append(",\"muted\":").append(muted)
             .append(",\"loops\":").append(s.loops).append('}');
        }
        return b.append(']').toString();
    }

    private static String nz(String s) { return s == null ? "" : s.trim(); }
}
