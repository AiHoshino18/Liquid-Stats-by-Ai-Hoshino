package com.liquid.stats;

import android.content.Context;

import java.io.File;

/** Covers: the one the music app showed is kept as art/KEY.jpg (art/KEY.web.jpg are old ones found online, still shown).
 *  An artist picture you chose (a photo, a GIF or the cover inside a song file) is art/KEY.me and always wins. */
final class Art {
    private Art() {}
    static File dir(Context c) { File d = new File(c.getFilesDir(), "art"); d.mkdirs(); return d; }
    static File file(Context c, String key) { return new File(dir(c), key + ".jpg"); }
    static File web(Context c, String key) { return new File(dir(c), key + ".web.jpg"); }
    static File mine(Context c, String key) { return new File(dir(c), key + ".me"); }
    static boolean okKey(String key) { return key != null && key.matches("[0-9a-zA-Z_.-]{4,80}"); }
    static File any(Context c, String key) {
        if (!okKey(key)) return null;
        File f = mine(c, key); if (f.exists() && f.length() > 0) return f;
        f = file(c, key); if (f.exists() && f.length() > 0) return f;
        f = web(c, key); return f.exists() && f.length() > 0 ? f : null;
    }
}
