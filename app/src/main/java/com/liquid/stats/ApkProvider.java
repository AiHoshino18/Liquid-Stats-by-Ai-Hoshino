package com.liquid.stats;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Hands the downloaded update to Android's own installer, the way Liquid Dark does (a content:// link that the installer may read once).
 * It serves only files/update/liquid-stats-*.apk, read only, and only to the app it was granted to. Nothing else can be read through it.
 */
public final class ApkProvider extends ContentProvider {
    static final String AUTH_SUFFIX = ".apk";
    static Uri uriFor(Context c, File apk) { return Uri.parse("content://" + c.getPackageName() + AUTH_SUFFIX + "/" + Uri.encode(apk.getName())); }

    private File fileOf(Uri u) throws FileNotFoundException {
        String name = u == null ? null : u.getLastPathSegment();
        if (name == null || !name.matches("liquid-stats-[0-9A-Za-z-]+\\.apk")) throw new FileNotFoundException("not an update file");
        File f = new File(new File(getContext().getFilesDir(), "update"), name);
        if (!f.isFile()) throw new FileNotFoundException("no such update file");
        return f;
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri u) { return "application/vnd.android.package-archive"; }
    @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        if (mode != null && mode.contains("w")) throw new FileNotFoundException("read only");
        return ParcelFileDescriptor.open(fileOf(u), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri u, String[] proj, String sel, String[] args, String sort) {
        File f; try { f = fileOf(u); } catch (FileNotFoundException e) { return null; }
        MatrixCursor c = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
        c.addRow(new Object[]{f.getName(), f.length()}); return c;
    }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
