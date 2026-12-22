package com.liquid.stats;

import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.Assert.*;

/** Every counting rule of the tracker, with a fake clock: plays, skips, pauses, seeks, loops (told and silent), caps, two-step titles, duplicates, mute, crashes. */
public class TrackerTest {
    static final long S = 1000, M = 60000, W0 = 1_765_000_000_000L;
    final List<Tracker.Play> out = new ArrayList<>();
    long now = 100_000;   // the monotonic clock
    int n;
    Tracker t = new Tracker(out::add, wall -> "p" + (++n));

    long wall() { return W0 + now; }
    void meta(String key, String title, String artist, long dur) { t.meta(key, "com.spotify.music", true, title, artist, "Album", "", dur, "", now, wall()); }
    void play(String key, long pos) { t.state(key, "com.spotify.music", Tracker.ST_PLAYING, pos, now, 1f, now, wall()); }
    void pause(String key, long pos) { t.state(key, "com.spotify.music", Tracker.ST_PAUSED, pos, now, 1f, now, wall()); }
    /** time passes with a tick every 5 s (as on the phone) */
    void pass(long ms) { long end = now + ms; while (now < end) { now = Math.min(end, now + 5 * S); t.tick(now, wall()); } }
    Tracker.Play last() { return out.get(out.size() - 1); }

    @Test public void fullPlayThenNextSong() {
        meta("a", "Blinding Lights", "The Weeknd", 200 * S); play("a", 0); pass(200 * S);
        meta("a", "Save Your Tears", "The Weeknd", 215 * S); play("a", 0);
        assertEquals(1, out.size()); Tracker.Play p = out.get(0);
        assertEquals("Blinding Lights", p.title); assertEquals(200 * S, p.ms); assertEquals(100, p.pct); assertEquals(Tracker.FULL, p.kind); assertTrue(p.counted);
        assertEquals(W0 + 100_000, p.start); assertEquals(p.start + 200 * S, p.end);
    }

    @Test public void skipIsKeptButNotCounted() {
        meta("a", "One", "X", 180 * S); play("a", 0); pass(10 * S); meta("a", "Two", "X", 180 * S); play("a", 0);
        assertEquals(1, out.size()); assertEquals(Tracker.SKIP, out.get(0).kind); assertFalse(out.get(0).counted);
    }

    @Test public void accidentalTapIsNotKept() {
        meta("a", "One", "X", 180 * S); play("a", 0); pass(3 * S); meta("a", "Two", "X", 180 * S); play("a", 0); pass(10 * S); t.gone("a", now, wall());
        assertEquals(1, out.size()); assertEquals("Two", out.get(0).title);
    }

    @Test public void partialPlay() {
        meta("a", "One", "X", 200 * S); play("a", 0); pass(100 * S); meta("a", "Two", "X", 200 * S);
        assertEquals(50, out.get(0).pct); assertEquals(Tracker.PARTIAL, out.get(0).kind); assertTrue(out.get(0).counted);
    }

    @Test public void lastfmRuleNeedsHalfOrFourMinutes() {
        t.countRule = 1;
        meta("a", "One", "X", 200 * S); play("a", 0); pass(80 * S); meta("a", "Two", "X", 600 * S); play("a", 0); pass(250 * S); meta("a", "Three", "X", 200 * S);
        assertFalse("40 % is not enough for Last.fm", out.get(0).counted); assertTrue("4 minutes counts", out.get(1).counted);
    }

    @Test public void pausesAreNotListening() {
        meta("a", "One", "X", 300 * S); play("a", 0); pass(60 * S); pause("a", 60 * S); pass(120 * S); play("a", 60 * S); pass(60 * S);
        meta("a", "Two", "X", 100 * S);
        Tracker.Play p = out.get(0); assertEquals(120 * S, p.ms); assertEquals(1, p.pauses); assertEquals(0, p.seeks);
        assertEquals(p.start + 240 * S, p.end);
    }

    @Test public void longPauseEndsThePlayAtThePause() {
        meta("a", "One", "X", 300 * S); play("a", 0); pass(90 * S); pause("a", 90 * S); pass(31 * M);
        assertEquals(1, out.size()); assertEquals(90 * S, out.get(0).ms); assertEquals(out.get(0).start + 90 * S, out.get(0).end);
    }

    @Test public void bufferingIsNotCountedAndNotAPause() {
        meta("a", "One", "X", 300 * S); play("a", 0); pass(30 * S);
        t.state("a", "com.spotify.music", Tracker.ST_WAITING, 30 * S, now, 1f, now, wall()); pass(20 * S); play("a", 30 * S); pass(30 * S);
        meta("a", "Two", "X", 300 * S);
        assertEquals(60 * S, out.get(0).ms); assertEquals(0, out.get(0).pauses);
    }

    @Test public void repeatOneToldByTheApp() {
        meta("a", "Loop", "X", 200 * S); play("a", 0); pass(200 * S); play("a", 0); pass(200 * S); play("a", 0); pass(50 * S);
        meta("a", "Next", "X", 200 * S);
        assertEquals(3, out.size());
        assertEquals(200 * S, out.get(0).ms); assertEquals(100, out.get(0).pct); assertTrue(out.get(0).counted);
        assertTrue((out.get(1).flags & Tracker.F_LOOP) != 0); assertTrue(out.get(1).counted); assertEquals(200 * S, out.get(1).ms);
        assertEquals(50 * S, out.get(2).ms);
        for (Tracker.Play p : out) assertEquals(0, p.flags & Tracker.F_INFERRED);
    }

    @Test public void repeatOneTheAppDoesNotMention() {
        meta("a", "Loop", "X", 200 * S); play("a", 0); pass(650 * S);   // 3 full loops and 50 s of the 4th, not one word from the app
        meta("a", "Next", "X", 200 * S);
        assertEquals(4, out.size());
        long total = 0; for (Tracker.Play p : out) total += p.ms; assertEquals(650 * S, total);
        assertEquals(Tracker.FULL, out.get(0).kind); assertTrue((out.get(1).flags & Tracker.F_INFERRED) != 0); assertTrue((out.get(2).flags & Tracker.F_LOOP) != 0);
        for (int i = 0; i < 3; i++) { assertTrue(out.get(i).counted); assertEquals(200, out.get(i).ms / S); }
        assertEquals(out.get(0).end, out.get(1).start);   // back to back, no gap and no overlap
    }

    @Test public void loopCapStopsCountingASongLeftOnRepeat() {
        t.loopCap = 2;
        meta("a", "Loop", "X", 200 * S); play("a", 0); pass(1000 * S); meta("a", "Next", "X", 200 * S);
        assertEquals(5, out.size());
        assertTrue(out.get(0).counted); assertTrue(out.get(1).counted); assertTrue(out.get(2).counted);
        assertFalse("third loop in a row is capped", out.get(3).counted); assertTrue((out.get(3).flags & Tracker.F_CAPPED) != 0);
        assertFalse(out.get(4).counted);
    }

    @Test public void shortSongsAreCappedAtThreeLoops() {
        meta("a", "Jingle", "X", 30 * S); play("a", 0); pass(30 * S * 6); meta("a", "Next", "X", 200 * S);
        int counted = 0; for (Tracker.Play p : out) if (p.counted) counted++;
        assertEquals(6, out.size()); assertEquals(4, counted);   // the song + 3 loops
    }

    @Test public void pausingStartsTheLoopCountAgain() {
        t.loopCap = 1;
        meta("a", "Loop", "X", 100 * S); play("a", 0); pass(200 * S);   // song + 1 loop
        pause("a", 0); pass(10 * S); play("a", 0); pass(200 * S);        // you are there: the next loops count again
        meta("a", "Next", "X", 100 * S);
        for (Tracker.Play p : out) assertTrue("every play counts after the pause", p.counted);
    }

    @Test public void seekForwardDoesNotCountTheJumpedPart() {
        meta("a", "One", "X", 200 * S); play("a", 0); pass(20 * S); play("a", 150 * S); pass(50 * S); meta("a", "Two", "X", 200 * S);
        Tracker.Play p = out.get(0); assertEquals(70 * S, p.ms); assertEquals(35, p.pct); assertEquals(1, p.seeks); assertEquals(Tracker.PARTIAL, p.kind);
    }

    @Test public void seekBackEarlyIsTheSamePlay() {
        meta("a", "One", "X", 200 * S); play("a", 0); pass(60 * S); play("a", 0); pass(200 * S); meta("a", "Two", "X", 200 * S);
        assertEquals(1, out.size()); assertEquals(260 * S, out.get(0).ms); assertEquals(100, out.get(0).pct); assertEquals(1, out.get(0).seeks);
    }

    @Test public void replayAfterHearingMostIsANewPlay() {
        t.loopCap = 1;
        meta("a", "One", "X", 200 * S); play("a", 0); pass(150 * S); play("a", 0); pass(200 * S); play("a", 0); pass(200 * S); meta("a", "Two", "X", 200 * S);
        assertEquals(3, out.size()); assertTrue((out.get(1).flags & Tracker.F_LOOP) != 0);
        assertTrue("a replay you chose is never capped", out.get(1).counted); assertTrue(out.get(2).counted);
    }

    @Test public void twoStepTitleMakesOnePlay() {
        meta("a", "One", "X", 200 * S); play("a", 0); pass(200 * S);
        t.meta("a", "com.spotify.music", true, "Two", "X", "Album", "", 0, "", now, wall()); now += 300;   // title first (old artist, no length)
        meta("a", "Two", "Y", 180 * S); play("a", 0); pass(180 * S); meta("a", "Three", "Y", 100 * S);
        assertEquals(2, out.size()); assertEquals("Two", out.get(1).title); assertEquals("Y", out.get(1).artist); assertEquals(180 * S, out.get(1).dur); assertEquals(100, out.get(1).pct);
    }

    @Test public void lengthThatComesLateIsUsed() {
        meta("a", "One", "X", 0); play("a", 0); pass(5 * S); meta("a", "One", "X", 100 * S); pass(95 * S); meta("a", "Two", "X", 100 * S);
        assertEquals(1, out.size()); assertEquals(100 * S, out.get(0).dur); assertEquals(100, out.get(0).pct);
    }

    @Test public void sameSongInTwoSessionsCountsOnce() {
        meta("a", "One", "X", 200 * S); play("a", 0);
        t.meta("b", "com.google.android.apps.youtube.music", true, "One", "X", "", "", 200 * S, "", now, wall()); t.state("b", "com.google.android.apps.youtube.music", Tracker.ST_PLAYING, 0, now, 1f, now, wall());
        pass(200 * S); t.gone("a", now, wall()); t.gone("b", now, wall());
        assertEquals(1, out.size());
    }

    @Test public void mutedTimeDoesNotCount() {
        meta("a", "One", "X", 300 * S); play("a", 0); pass(60 * S); t.mute(true, now, wall()); pass(60 * S); t.mute(false, now, wall()); pass(60 * S); meta("a", "Two", "X", 100 * S);
        assertEquals(120 * S, out.get(0).ms);
    }

    @Test public void speedCountsTheSongHeard() {
        meta("a", "One", "X", 200 * S); t.state("a", "p", Tracker.ST_PLAYING, 0, now, 2f, now, wall()); pass(100 * S); meta("a", "Two", "X", 100 * S);
        assertEquals(100 * S, out.get(0).ms); assertEquals(100, out.get(0).pct);
    }

    @Test public void notASongEndsThePlay() {
        meta("a", "One", "X", 200 * S); play("a", 0); pass(60 * S);
        t.meta("a", "com.spotify.music", false, "Episode 12", "Podcast", "", "", 3600 * S, "spotify:episode:1", now, wall()); pass(600 * S);
        assertEquals(1, out.size()); assertEquals(60 * S, out.get(0).ms);
    }

    @Test public void crashRecoveryEndsWhereItWasSaved() {
        meta("a", "One", "X", 300 * S); play("a", 0); pass(90 * S);
        String snap = t.snapshot(now, wall());
        Tracker t2 = new Tracker(out::add, wall -> "q"); now += 60 * S; t2.restore(snap, now);
        t2.tick(now, wall()); assertEquals(0, out.size());
        now += 16 * S; t2.tick(now, wall());
        assertEquals(1, out.size()); assertEquals(90 * S, out.get(0).ms); assertTrue((out.get(0).flags & Tracker.F_RECOVERED) != 0); assertEquals("p1", out.get(0).id);
    }

    @Test public void crashRecoveryGoesOnWhenTheSongStillPlays() {
        meta("a", "One", "X", 300 * S); play("a", 0); pass(90 * S);
        String snap = t.snapshot(now, wall());
        t = new Tracker(out::add, wall -> "q"); now += 5 * S; t.restore(snap, now);
        meta("a2", "One", "X", 300 * S); play("a2", 95 * S); pass(100 * S); meta("a2", "Two", "X", 200 * S);
        assertEquals(1, out.size()); assertEquals("p1", out.get(0).id); assertEquals(190 * S, out.get(0).ms); assertEquals(0, out.get(0).flags & Tracker.F_RECOVERED);
    }

    @Test public void frozenPositionAppsDoNotMakeFakeLoops() {
        meta("a", "One", "X", 100 * S);
        for (int i = 0; i < 60; i++) { play("a", 0); now += 5 * S; t.tick(now, wall()); }   // says position 0 every 5 s while playing
        meta("a", "Two", "X", 100 * S);
        long total = 0; for (Tracker.Play p : out) total += p.ms; assertEquals(300 * S, total);
        assertTrue("a broken position must not invent many loops", out.size() <= 2);
    }

    @Test public void wrongLengthDoesNotInventLoops() {
        meta("a", "One", "X", 60 * S); play("a", 0); pass(10 * S); play("a", 70 * S); pass(200 * S); meta("a", "Two", "X", 60 * S);
        assertEquals(1, out.size());
    }

    @Test public void lateNextSongDoesNotAddAPlayOfTheOldOne() {
        meta("a", "One", "X", 200 * S); play("a", 0); pass(203 * S);   // the app tells the next song 3 s late
        meta("a", "Two", "X", 200 * S); play("a", 0); pass(200 * S); meta("a", "Three", "X", 200 * S);
        assertEquals(2, out.size()); assertEquals("One", out.get(0).title); assertEquals("Two", out.get(1).title);
        assertEquals(100, out.get(0).pct);
    }

    @Test public void stopEndsThePlayAndTheTimesAddUp() {
        meta("a", "One", "X", 300 * S); play("a", 0); pass(45 * S);
        t.state("a", "com.spotify.music", Tracker.ST_STOPPED, 45 * S, now, 1f, now, wall());
        pass(60 * S); assertEquals(1, out.size()); assertEquals(45 * S, out.get(0).ms); assertFalse(t.open());
    }

    @Test public void playJsonIsValid() {
        meta("a", "Say \"hi\"", "Ä & B", 100 * S); play("a", 0); pass(100 * S); t.gone("a", now, wall());
        Object o = Json.parse(out.get(0).json());
        assertEquals("Say \"hi\"", Json.str(o, "t")); assertEquals("Ä & B", Json.str(o, "a")); assertEquals(1.0, Json.num(o, 0, "q"), 0);
    }

    @Test public void androidStatesMapRight() {
        assertEquals(Tracker.ST_PLAYING, Tracker.stateOf(3)); assertEquals(Tracker.ST_PAUSED, Tracker.stateOf(2));
        assertEquals(Tracker.ST_STOPPED, Tracker.stateOf(1)); assertEquals(Tracker.ST_STOPPED, Tracker.stateOf(7));
        assertEquals(Tracker.ST_WAITING, Tracker.stateOf(0)); assertEquals(Tracker.ST_WAITING, Tracker.stateOf(6)); assertEquals(Tracker.ST_WAITING, Tracker.stateOf(10));
    }

    @Test public void aMomentOfNoneDoesNotSplitAPlay() {
        meta("a", "Blinding Lights", "The Weeknd", 200 * S); play("a", 0); pass(60 * S);
        t.state("a", "com.spotify.music", Tracker.stateOf(0), 60 * S, now, 1f, now, wall());   // the player says NONE for a moment
        pass(1 * S); play("a", 61 * S); pass(139 * S);
        meta("a", "Save Your Tears", "The Weeknd", 215 * S); play("a", 0);
        assertEquals(1, out.size()); assertTrue(out.get(0).counted); assertEquals(Tracker.FULL, out.get(0).kind);
    }

    @Test public void theDebugLogSaysWhatHappened() {
        List<String> log = new ArrayList<>(); t.note = log::add;
        meta("a", "One", "X", 180 * S); play("a", 0); pass(3 * S); meta("a", "Two", "X", 180 * S); play("a", 0); pass(100 * S); t.gone("a", now, wall());
        String all = String.join("\n", log);
        assertTrue(all, all.contains("listening: \"One\""));
        assertTrue(all, all.contains("not kept (shorter than 5 s): \"One\""));
        assertTrue(all, all.contains("play saved: \"Two\""));
        assertTrue(all, all.contains("counts"));
    }
}
