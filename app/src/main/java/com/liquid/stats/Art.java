package com.liquid.stats;

import android.content.Context;

import java.io.File;

/** Covers: the one the music app showed (exact) is kept as art/KEY.jpg; one found on the internet as art/KEY.web.jpg (used only when the app gave none). */
final class Art {
    private Art() {}
    static File dir(Context c) { File d = new File(c.getFilesDir(), "art"); d.mkdirs(); return d; }
    static File file(Context c, String key) { return new File(dir(c), key + ".jpg"); }
    static File web(Context c, String key) { return new File(dir(c), key + ".web.jpg"); }
    static File any(Context c, String key) {
        if (key == null || !key.matches("[0-9a-zA-Z_.-]{4,80}")) return null;
        File f = file(c, key); if (f.exists() && f.length() > 0) return f;
        f = web(c, key); return f.exists() && f.length() > 0 ? f : null;
    }
}
