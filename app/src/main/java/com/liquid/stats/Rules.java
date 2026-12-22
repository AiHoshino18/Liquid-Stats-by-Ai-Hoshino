package com.liquid.stats;

import java.text.Normalizer;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Which apps count, what is a song (not a podcast, an ad or a video), and tidy names. Pure Java (no Android): unit tested in RulesTest. */
final class Rules {
    private Rules() {}

    /** Music players that are tracked from the start (package, name). Every other app is "found" first and you choose. */
    static final String[][] MUSIC = {
        {"com.liquid.flacplayer", "Liquid Dark"}, {"com.spotify.music", "Spotify"}, {"com.spotify.lite", "Spotify Lite"},
        {"com.google.android.apps.youtube.music", "YouTube Music"}, {"app.revanced.android.apps.youtube.music", "YT Music ReVanced"},
        {"com.vanced.android.apps.youtube.music", "YT Music Vanced"}, {"com.apple.android.music", "Apple Music"}, {"com.amazon.mp3", "Amazon Music"},
        {"deezer.android.app", "Deezer"}, {"com.aspiro.tidal", "TIDAL"}, {"com.soundcloud.android", "SoundCloud"}, {"com.qobuz.music", "Qobuz"},
        {"com.pandora.android", "Pandora"}, {"com.audiomack", "Audiomack"}, {"com.bandcamp.android", "Bandcamp"}, {"com.anghami", "Anghami"},
        {"com.jio.media.jiobeats", "JioSaavn"}, {"com.gaana", "Gaana"}, {"com.bsbportal.music", "Wynk Music"}, {"com.moonvideo.android.resso", "Resso"},
        {"com.hungama.myplay.activity", "Hungama"}, {"com.sec.android.app.music", "Samsung Music"}, {"com.miui.player", "Mi Music"},
        {"com.heytap.music", "HeyTap Music"}, {"com.oppo.music", "OPPO Music"}, {"com.huawei.music", "Huawei Music"}, {"com.sonyericsson.music", "Sony Music"},
        {"com.maxmpz.audioplayer", "Poweramp"}, {"in.krosbits.musicolet", "Musicolet"}, {"com.piyush.music", "Oto Music"}, {"org.oxycblt.auxio", "Auxio"},
        {"code.name.monkey.retromusic", "Retro Music"}, {"com.simplemobiletools.musicplayer", "Simple Music Player"}, {"org.fossify.musicplayer", "Fossify Music"},
        {"com.namidaco.namida", "Namida"}, {"com.neutroncode.mp", "Neutron"}, {"com.foobar2000.foobar2000", "foobar2000"}, {"com.rhmsoft.pulsar", "Pulsar"},
        {"com.kabouzeid.gramophone", "Phonograph"}, {"player.phonograph.plus", "Phonograph Plus"}, {"com.frolo.musp", "Frolomuse"},
        {"com.jetappfactory.jetaudio", "jetAudio"}, {"com.kodarkooperativet.blackplayerex", "BlackPlayer EX"}, {"com.kodarkooperativet.blackplayerfree", "BlackPlayer"},
        {"com.awedea.nyx", "Nyx Music"}, {"com.hiby.music", "HiBy Music"}, {"com.fiio.music", "FiiO Music"}, {"com.extreamsd.usbaudioplayerpro", "USB Audio Player PRO"},
        {"it.vfsfitvnm.vimusic", "ViMusic"}, {"app.vitune.android", "ViTune"}, {"com.zionhuang.music", "InnerTune"}, {"com.dd3boh.outertune", "OuterTune"},
        {"com.metrolist.music", "Metrolist"}, {"oss.krtirtho.spotube", "Spotube"}, {"org.schabi.newpipe", "NewPipe"}, {"ru.yandex.music", "Yandex Music"},
        {"com.zvooq.openplay", "Zvuk"}, {"com.afmobi.boomplayer", "Boomplay"}, {"com.tencent.ibg.joox", "JOOX"}, {"com.skysoft.kkbox.android", "KKBOX"},
        {"com.iloen.melon", "Melon"}, {"com.ktmusic.geniemusic", "Genie"}, {"skplanet.musicmate", "FLO"}, {"com.tencent.qqmusic", "QQ Music"},
        {"com.netease.cloudmusic", "NetEase Cloud Music"}, {"com.kugou.android", "KuGou"}, {"com.napster.android", "Napster"},
        {"com.shaiban.audioplayer.mplayer", "Music Player (Shaiban)"}, {"media.music.musicplayer", "Music Player"}, {"musicplayer.musicapps.music.mp3player", "Music Player MP3"},
        {"com.google.android.music", "Google Play Music"}, {"com.nhn.android.vibe", "VIBE"},
        {"com.innertube.android", "InnerTube"}, {"com.github.anrimian.musicplayer", "Compositions"}, {"com.musicolet", "Musicolet"},
    };
    /** Apps that are NOT tracked unless you allow them: videos, browsers, chats (voice notes), podcasts, audiobooks, maps. */
    static final String[] BLOCKED = {
        "com.google.android.youtube", "app.revanced.android.youtube", "com.vanced.android.youtube", "com.google.android.apps.youtube.kids", "com.google.android.apps.youtube.creator",
        "com.android.chrome", "com.chrome.beta", "com.chrome.dev", "org.mozilla.firefox", "org.mozilla.firefox_beta", "com.microsoft.emmx", "com.sec.android.app.sbrowser",
        "com.brave.browser", "com.opera.browser", "com.opera.mini.native", "com.duckduckgo.mobile.android", "com.vivaldi.browser", "com.kiwibrowser.browser", "com.UCMobile.intl",
        "com.netflix.mediaclient", "com.amazon.avod.thirdpartyclient", "in.startv.hotstar", "com.disney.disneyplus", "com.hbo.hbonow", "com.wbd.stream", "tv.twitch.android.app",
        "com.jio.jioplay.tv", "com.mxtech.videoplayer.ad", "com.mxtech.videoplayer.pro", "com.google.android.videos", "com.zhiliaoapp.musically", "com.ss.android.ugc.trill",
        "com.instagram.android", "com.facebook.katana", "com.snapchat.android", "com.twitter.android", "com.reddit.frontpage", "com.whatsapp", "com.whatsapp.w4b",
        "org.telegram.messenger", "org.thunderdog.challegram", "com.discord", "com.Slack", "com.google.android.apps.messaging", "com.samsung.android.messaging",
        "com.google.android.apps.podcasts", "au.com.shiftyjelly.pocketcasts", "com.bambuna.podcastaddict", "fm.castbox.audiobook.radio.podcast", "com.podcast.podcasts",
        "app.podcast.cosmos", "de.danoeh.antennapod",
        "com.audible.application", "com.overdrive.mobile.android.libby", "com.google.android.apps.books", "com.storytel", "com.bookmate", "com.scribd.app.reader0",
        "com.google.android.apps.maps", "com.waze", "com.google.android.googlequicksearchbox", "com.google.android.apps.photos", "com.sec.android.gallery3d",
        "com.android.systemui", "com.google.android.apps.recorder", "com.sec.android.app.voicenote", "com.google.android.apps.tachyon", "com.google.android.dialer",
        "com.android.soundrecorder", "com.duolingo", "com.google.android.apps.youtube.unplugged", "com.plexapp.android", "org.jellyfin.mobile", "com.amazon.avod",
    };

    private static final Map<String, String> NAMES = new HashMap<>();
    private static final Set<String> BLOCK = new HashSet<>();
    static {
        for (String[] m : MUSIC) NAMES.put(m[0], m[1]);
        for (String b : BLOCKED) BLOCK.add(b);
    }
    static boolean knownMusic(String pkg) { return NAMES.containsKey(pkg); }
    static boolean knownBlocked(String pkg) { return BLOCK.contains(pkg); }
    static String knownName(String pkg) { String n = NAMES.get(pkg); return n == null ? "" : n; }

    static final int TRACK = 0, BLOCKED_APP = 1, ASK = 2;
    /** allow / block: your own choices (they win). trackUnknown: "Track apps I have not chosen". */
    static int decide(String pkg, Set<String> allow, Set<String> block, boolean trackUnknown) {
        if (pkg == null || pkg.isEmpty()) return ASK;
        if (block.contains(pkg)) return BLOCKED_APP;
        if (allow.contains(pkg)) return TRACK;
        if (BLOCK.contains(pkg)) return BLOCKED_APP;
        if (NAMES.containsKey(pkg)) return TRACK;
        return trackUnknown ? TRACK : ASK;
    }

    // ---------------- what is a song ----------------
    private static final Pattern JUNK_TITLE = Pattern.compile("^(?:scan(?:ning)?|applying changes|building the song library\u2026?|downloading(?:\u2026|\\.\\.\\.)?|updating library\u2026?|(?:loading|buffering|connecting|preparing)(?:\u2026|\\.\\.\\.)|"
            + "a little something extra for you!?|hear more\\. feel more\\.?|advertisement|spotify|ad|sponsored|your ad will end soon|no title|unknown|<unknown>|nothing playing)$"
            + "|^\\d+ (?:likes?|person|people)\\b|=tmp$", Pattern.CASE_INSENSITIVE);
    private static final Pattern JUNK_ARTIST = Pattern.compile("audio-files? found|updating library|premium rewards|brand offers|elevate the way you listen|<unknown>|missed message|"
            + "^\\d[\\d.,]*\\s?[kmb]?\\s+views$|=tmp$|^advertisement$|^sponsored$", Pattern.CASE_INSENSITIVE);
    /** text that is not a song: library scans, notifications, ads, view counts */
    static boolean junk(String title, String artist) {
        String t = title == null ? "" : title.trim(), a = artist == null ? "" : artist.trim();
        if (t.isEmpty()) return true;
        return JUNK_TITLE.matcher(t).find() || JUNK_ARTIST.matcher(a).find();
    }

    private static final Pattern EPISODE = Pattern.compile("\\b(?:ep\\.?|episode|folge|ép\\.?|épisode|episodio|afl\\.?|aflevering)\\s*#?\\d+|\\bpodcast\\b|^#\\d{1,4}\\b|\\bchapter\\s+\\d+|\\bkapitel\\s+\\d+", Pattern.CASE_INSENSITIVE);
    /** podcasts and audiobooks (filtered out by default, like Tempo): the player's own id says so, or the words plus a long length do */
    static boolean podcast(String mediaId, String title, String album, long durMs) {
        String id = mediaId == null ? "" : mediaId.toLowerCase(Locale.ROOT);
        if (id.contains(":episode:") || id.contains(":show:") || id.contains("podcast") || id.contains(":audiobook:") || id.contains("/episode/")) return true;
        String al = album == null ? "" : album.toLowerCase(Locale.ROOT);
        if (al.contains("podcast") || al.contains("audiobook") || al.contains("hörbuch")) return true;
        return durMs >= 15 * 60000L && title != null && EPISODE.matcher(title).find();
    }

    // ---------------- tidy names (YouTube style titles, "- Topic" artists) ----------------
    private static final Pattern DECOR = Pattern.compile("\\s*[\\(\\[\u3010](?:official\\s*)?(?:music\\s*)?(?:video|audio|lyric(?:s)?(?:\\s*video)?|visuali[sz]er|mv|m/v|hd|hq|4k|full\\s*(?:song|audio)|video\\s*oficial|clip\\s*officiel|offizielles\\s*video|performance\\s*video|color\\s*coded\\s*lyrics)[^\\)\\]\u3011]*[\\)\\]\u3011]", Pattern.CASE_INSENSITIVE);
    private static final Pattern PIPE = Pattern.compile("\\s+[|\uFF5C]\\s+.*$");
    private static final Pattern ARTIST_SUFFIX = Pattern.compile("\\s*(?:-\\s*topic|\\s+\u2022\\s+.*|\\s*vevo|\\s*official)$", Pattern.CASE_INSENSITIVE);

    /** [title, artist] made tidy: "(Official Video)" and "| …" go, "Artist - Title" is split when the artist is only a channel name, "- Topic" goes. */
    static String[] tidy(String title, String artist, boolean on) {
        String t = title == null ? "" : title.trim(), a = artist == null ? "" : artist.trim();
        if (!on) return new String[]{t, a};
        a = ARTIST_SUFFIX.matcher(a).replaceAll("").trim();
        String t2 = DECOR.matcher(t).replaceAll("").trim(); if (!t2.isEmpty()) t = t2;
        t2 = PIPE.matcher(t).replaceAll("").trim(); if (!t2.isEmpty()) t = t2;
        int dash = t.indexOf(" - ");
        if (dash > 0 && dash < t.length() - 3) {
            String left = t.substring(0, dash).trim(), right = t.substring(dash + 3).trim();
            String sl = squash(left), sa = squash(a);
            if (a.isEmpty() || sl.equals(sa) || (!sa.isEmpty() && (sl.startsWith(sa) || sa.startsWith(sl)))) { a = a.isEmpty() || left.length() >= a.length() ? left : a; t = right; }
        }
        return new String[]{t, a};
    }

    /** comparison key: same letters, any case / accents / width / extra spaces */
    static String key(String s) {
        if (s == null) return "";
        String n = Normalizer.normalize(s, Normalizer.Form.NFKD).replaceAll("\\p{M}+", "");
        return n.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
    }
    /** letters and digits only ("TheWeeknd" = "The Weeknd") */
    static String squash(String s) { return key(s).replaceAll("[^\\p{L}\\p{N}]+", ""); }
    /** same song? (title + artist, keys) */
    static boolean same(String t1, String a1, String t2, String a2) { return key(t1).equals(key(t2)) && key(a1).equals(key(a2)); }

    /** the art cache key for a song's cover: artist + album (or the title for a single without an album) */
    static String artKey(String artist, String album, String title) {
        String base = key(artist) + "|" + (album == null || album.trim().isEmpty() ? "t:" + key(title) : key(album));
        long h = 1125899906842597L; for (int i = 0; i < base.length(); i++) h = 31 * h + base.charAt(i);
        long h2 = 0xcbf29ce484222325L; for (int i = 0; i < base.length(); i++) { h2 ^= base.charAt(i); h2 *= 0x100000001b3L; }
        return Long.toHexString(h & 0xffffffffffffL) + Long.toHexString(h2 & 0xffffffL);
    }

    private static final Pattern FEAT = Pattern.compile("\\s+(?:feat\\.?|ft\\.?|featuring|with)\\s+", Pattern.CASE_INSENSITIVE);
    /** the main artist ("A feat. B" -> "A") */
    static String mainArtist(String a) { if (a == null) return ""; Matcher m = FEAT.matcher(a); return (m.find() ? a.substring(0, m.start()) : a).trim(); }
}
