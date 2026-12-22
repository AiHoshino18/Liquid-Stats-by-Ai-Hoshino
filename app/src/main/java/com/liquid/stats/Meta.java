package com.liquid.stats;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Uri;

import java.io.File;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Details from the internet for the pages (Settings > Details from the internet, on by default): covers, genre, release date, a 30 second preview
 * (iTunes Search API) and tempo in BPM plus artist photos (Deezer API). Both are free and need no account. Only the song / artist / album name is sent.
 * Every answer is kept (Store.meta), so each name is looked up once; a miss is asked again after a week.
 */
final class Meta {
    private Meta() {}
    private static final ExecutorService Q = Executors.newSingleThreadExecutor();
    private static final java.util.Set<String> asked = java.util.Collections.synchronizedSet(new java.util.HashSet<>());
    private static long lastCall;

    static boolean allowed(Context c) {
        if (!P.b("online")) return false;
        if (!P.b("wifiOnly")) return true;
        try { ConnectivityManager cm = c.getSystemService(ConnectivityManager.class); return !cm.isActiveNetworkMetered(); } catch (Throwable e) { return false; }
    }

    /** kind: song / artist / album. Answer: Main.event("meta", {kind, k, data}) */
    static void ask(final Context c, final String kind, final String artist, final String title, final String album) {
        final String k = key(kind, artist, title, album); if (k == null || !asked.add(k)) return;
        String have = Store.get(c).meta(k);
        if (have != null && !(have.contains("\"none\":1") && System.currentTimeMillis() - (long) Json.num(Json.parse(have), 0, "at") > 7 * 864e5)) { send(kind, k, have); return; }
        if (!allowed(c)) { asked.remove(k); return; }
        Q.execute(() -> {
            String j;
            try {
                pace();
                j = "song".equals(kind) ? song(c, artist, title, album) : "artist".equals(kind) ? artist(c, artist) : album(c, artist, album);
            } catch (Throwable e) { j = null; }
            if (j == null) j = "{\"none\":1,\"at\":" + System.currentTimeMillis() + "}";
            Store.get(c).meta(k, j, System.currentTimeMillis());
            send(kind, k, j);
        });
    }
    static String key(String kind, String artist, String title, String album) {
        if ("song".equals(kind)) return "s:" + Rules.key(Rules.mainArtist(artist)) + "|" + Rules.key(title);
        if ("artist".equals(kind)) return "a:" + Rules.key(artist);
        if ("album".equals(kind)) return "al:" + Rules.key(artist) + "|" + Rules.key(album);
        return null;
    }
    private static void send(String kind, String k, String j) { Main.event("meta", "{\"kind\":" + Json.quote(kind) + ",\"k\":" + Json.quote(k) + ",\"data\":" + j + "}"); }
    private static synchronized void pace() { long w = 1200 - (System.currentTimeMillis() - lastCall); if (w > 0) try { Thread.sleep(w); } catch (InterruptedException ignored) { } lastCall = System.currentTimeMillis(); }

    private static String enc(String s) { return Uri.encode(s == null ? "" : s); }
    private static String clean(String t) { return Rules.squash(String.valueOf(t).replaceAll("\\s*[\\(\\[].*?[\\)\\]]", "").replaceAll("\\s+-\\s+.*$", "")); }
    private static boolean sameArtist(String a, String b) { String x = Rules.squash(Rules.mainArtist(a)), y = Rules.squash(b); return !x.isEmpty() && (x.equals(y) || y.startsWith(x) || x.startsWith(y) || y.contains(x)); }

    private static String song(Context c, String artist, String title, String album) {
        StringBuilder o = new StringBuilder("{\"at\":").append(System.currentTimeMillis());
        String cover = null; boolean any = false;
        // iTunes: genre, release, preview, cover
        Object r = Json.parse(Net.get("https://itunes.apple.com/search?media=music&entity=song&limit=10&term=" + enc(Rules.mainArtist(artist) + " " + title)));
        Object best = null;
        for (Object x : Json.list(r, "results")) {
            if (!sameArtist(artist, Json.str(x, "artistName"))) continue;
            if (!clean(Json.str(x, "trackName")).equals(clean(title))) continue;
            if (best == null || (album != null && !album.isEmpty() && Rules.key(Json.str(x, "collectionName")).equals(Rules.key(album)))) best = x;
        }
        if (best != null) {
            any = true;
            o.append(",\"genre\":").append(Json.quote(Json.str(best, "primaryGenreName"))).append(",\"release\":").append(Json.quote(Json.str(best, "releaseDate")))
             .append(",\"preview\":").append(Json.quote(Json.str(best, "previewUrl"))).append(",\"album\":").append(Json.quote(Json.str(best, "collectionName")))
             .append(",\"len\":").append((long) Json.num(best, 0, "trackTimeMillis")).append(",\"explicit\":").append("explicit".equals(Json.str(best, "trackExplicitness")))
             .append(",\"itunes\":").append(Json.quote(Json.str(best, "trackViewUrl")));
            cover = Json.str(best, "artworkUrl100").replace("100x100bb", "600x600bb");
        }
        // Deezer: BPM and loudness (and a cover / preview when iTunes had none)
        pace();
        Object d = Json.parse(Net.get("https://api.deezer.com/search?limit=8&q=" + enc("artist:\"" + Rules.mainArtist(artist) + "\" track:\"" + title + "\"")));
        Object dz = null;
        for (Object x : Json.list(d, "data")) if (sameArtist(artist, Json.str(x, "artist", "name")) && clean(Json.str(x, "title")).equals(clean(title))) { dz = x; break; }
        if (dz != null) {
            any = true;
            pace();
            Object t = Json.parse(Net.get("https://api.deezer.com/track/" + Json.str(dz, "id")));
            double bpm = Json.num(t, 0, "bpm"), gain = Json.num(t, 0, "gain");
            if (bpm > 0) o.append(",\"bpm\":").append(Math.round(bpm));
            if (gain != 0) o.append(",\"gain\":").append(gain);
            o.append(",\"rank\":").append((long) Json.num(dz, 0, "rank")).append(",\"deezer\":").append(Json.quote(Json.str(dz, "link")));
            if (best == null) { o.append(",\"preview\":").append(Json.quote(Json.str(dz, "preview"))).append(",\"release\":").append(Json.quote(Json.str(t, "release_date"))); cover = Json.str(dz, "album", "cover_xl"); }
        }
        if (!any) return null;
        String art = Rules.artKey(artist, album, title);
        if (cover != null && !cover.isEmpty()) fetchArt(c, art, cover);
        return o.append(",\"art\":").append(Json.quote(art)).append('}').toString();
    }

    private static String artist(Context c, String name) {
        Object d = Json.parse(Net.get("https://api.deezer.com/search/artist?limit=6&q=" + enc(name)));
        Object best = null; for (Object x : Json.list(d, "data")) if (Rules.squash(Json.str(x, "name")).equals(Rules.squash(name))) { best = x; break; }
        pace();
        Object it = Json.parse(Net.get("https://itunes.apple.com/search?media=music&entity=musicArtist&limit=5&term=" + enc(name)));
        String genre = ""; for (Object x : Json.list(it, "results")) if (Rules.squash(Json.str(x, "artistName")).equals(Rules.squash(name))) { genre = Json.str(x, "primaryGenreName"); break; }
        if (best == null && genre.isEmpty()) return null;
        String art = Rules.artKey(name, "\u0001artist", "");
        StringBuilder o = new StringBuilder("{\"at\":").append(System.currentTimeMillis()).append(",\"genre\":").append(Json.quote(genre)).append(",\"art\":").append(Json.quote(art));
        if (best != null) {
            o.append(",\"fans\":").append((long) Json.num(best, 0, "nb_fan")).append(",\"deezer\":").append(Json.quote(Json.str(best, "link")));
            String pic = Json.str(best, "picture_xl"); if (!pic.isEmpty() && !pic.contains("/images/artist//")) fetchArt(c, art, pic);
        }
        return o.append('}').toString();
    }

    private static String album(Context c, String artist, String album) {
        Object r = Json.parse(Net.get("https://itunes.apple.com/search?media=music&entity=album&limit=10&term=" + enc(Rules.mainArtist(artist) + " " + album)));
        Object best = null;
        for (Object x : Json.list(r, "results")) if (sameArtist(artist, Json.str(x, "artistName")) && clean(Json.str(x, "collectionName")).equals(clean(album))) { best = x; break; }
        if (best == null) return null;
        String art = Rules.artKey(artist, album, "");
        fetchArt(c, art, Json.str(best, "artworkUrl100").replace("100x100bb", "600x600bb"));
        return "{\"at\":" + System.currentTimeMillis() + ",\"genre\":" + Json.quote(Json.str(best, "primaryGenreName")) + ",\"release\":" + Json.quote(Json.str(best, "releaseDate"))
                + ",\"tracks\":" + (long) Json.num(best, 0, "trackCount") + ",\"art\":" + Json.quote(art) + ",\"itunes\":" + Json.quote(Json.str(best, "collectionViewUrl")) + "}";
    }

    /** a cover from the internet, kept only when the music app gave none */
    private static void fetchArt(Context c, String key, String url) {
        if (url == null || !url.startsWith("https://")) return;
        File f = Art.web(c, key); if (Art.file(c, key).exists() || (f.exists() && f.length() > 0)) return;
        Net.download(url, f, null);
    }

    /** look up many at once (the app asks for the covers of a top list); each one only once */
    static void askMany(Context c, List<?> items) {
        for (Object x : items) if (x instanceof Map) ask(c, Json.str(x, "kind"), Json.str(x, "a"), Json.str(x, "t"), Json.str(x, "al"));
    }
}
