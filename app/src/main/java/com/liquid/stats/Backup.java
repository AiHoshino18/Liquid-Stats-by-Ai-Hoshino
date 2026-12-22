package com.liquid.stats;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;

import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Automatic backups (Settings > Backup: off, daily or weekly): the whole history as a Liquid Stats file in Downloads/Liquid Stats, one per day (the newest of a day replaces the older). */
final class Backup {
    private Backup() {}
    static void auto(Context c) {
        P.init(c); int mode = P.i("autoBackup"); if (mode <= 0) return;
        long every = mode == 1 ? 86400000L : 7 * 86400000L;
        if (System.currentTimeMillis() - P.l("lastBackup") < every - 3600000L) return;
        if (Store.get(c).count() == 0) return;
        if (run(c) != null) P.put("lastBackup", System.currentTimeMillis());
    }
    /** writes the backup; returns its name, or null */
    static String run(Context c) {
        if (Build.VERSION.SDK_INT < 29) return null;
        String name = "liquid-stats-backup-" + new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date()) + ".json";
        try {
            ContentResolver cr = c.getContentResolver();
            Uri col = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            cr.delete(col, MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + "=?", new String[]{name, "Download/Liquid Stats/"});
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/Liquid Stats/"); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri u = cr.insert(col, v); if (u == null) return null;
            try (OutputStream o = cr.openOutputStream(u)) { Store.get(c).backup(o); }
            v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING, 0); cr.update(u, v, null, null);
            return name;
        } catch (Throwable e) { Log.w("backup: " + e); return null; }
    }
}
