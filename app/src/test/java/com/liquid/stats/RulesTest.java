package com.liquid.stats;

import org.junit.Test;

import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

import static org.junit.Assert.*;

public class RulesTest {
    final Set<String> none = Collections.emptySet();

    @Test public void appsAreDecided() {
        assertEquals(Rules.TRACK, Rules.decide("com.spotify.music", none, none, false));
        assertEquals(Rules.TRACK, Rules.decide("com.liquid.flacplayer", none, none, false));
        assertEquals(Rules.BLOCKED_APP, Rules.decide("com.google.android.youtube", none, none, false));
        assertEquals(Rules.BLOCKED_APP, Rules.decide("com.android.chrome", none, none, true));
        assertEquals(Rules.ASK, Rules.decide("com.example.player", none, none, false));
        assertEquals(Rules.TRACK, Rules.decide("com.example.player", none, none, true));
        Set<String> allow = new HashSet<>(); allow.add("com.android.chrome");
        assertEquals("your choice wins", Rules.TRACK, Rules.decide("com.android.chrome", allow, none, false));
        Set<String> block = new HashSet<>(); block.add("com.spotify.music");
        assertEquals(Rules.BLOCKED_APP, Rules.decide("com.spotify.music", none, block, false));
        assertEquals("Spotify", Rules.knownName("com.spotify.music"));
    }

    @Test public void junkIsNotASong() {
        assertTrue(Rules.junk("Advertisement", "Spotify")); assertTrue(Rules.junk("", "X")); assertTrue(Rules.junk("Scanning", ""));
        assertTrue(Rules.junk("Song", "1.2M views")); assertFalse(Rules.junk("Advertising Space", "Robbie Williams")); assertFalse(Rules.junk("Loading", "Seether"));
    }

    @Test public void podcastsAndAudiobooks() {
        assertTrue(Rules.podcast("spotify:episode:4rOoJ6Egrf8K2IrywzwOMk", "Anything", "", 0));
        assertTrue(Rules.podcast("", "Episode 112: The return", "", 50 * 60000L));
        assertTrue(Rules.podcast("", "Intro", "My Podcast", 0));
        assertFalse(Rules.podcast("spotify:track:1", "Episode 1", "", 200000));
        assertFalse(Rules.podcast("", "Chapter 1", "", 180000));
        assertFalse(Rules.podcast("", "Bohemian Rhapsody", "A Night at the Opera", 355000));
    }

    @Test public void tidyNames() {
        String[] r = Rules.tidy("The Weeknd - Blinding Lights (Official Video)", "TheWeekndVEVO", true);
        assertEquals("Blinding Lights", r[0]); assertEquals("The Weeknd", r[1]);
        r = Rules.tidy("Pink + White", "Frank Ocean - Topic", true); assertEquals("Pink + White", r[0]); assertEquals("Frank Ocean", r[1]);
        r = Rules.tidy("IRIS OUT (Lyric Video) | Chainsaw Man", "Kenshi Yonezu", true); assertEquals("IRIS OUT", r[0]);
        r = Rules.tidy("Song 2 - 2012 Remaster", "Blur", true); assertEquals("a dash in a real title stays", "Song 2 - 2012 Remaster", r[0]);
        r = Rules.tidy("X - Y", "Z", false); assertEquals("X - Y", r[0]);
        r = Rules.tidy("Love Story (Taylor's Version)", "Taylor Swift", true); assertEquals("Love Story (Taylor's Version)", r[0]);
    }

    @Test public void keysIgnoreCaseAndAccents() {
        assertTrue(Rules.same("Beyoncé", "Halo", "BEYONCE", "halo  "));
        assertEquals(Rules.artKey("A", "B", "t"), Rules.artKey("a", "b", "other"));
        assertNotEquals(Rules.artKey("A", "", "t1"), Rules.artKey("A", "", "t2"));
        assertEquals("Drake", Rules.mainArtist("Drake feat. Rihanna"));
    }
}
