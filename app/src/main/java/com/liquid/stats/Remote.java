package com.liquid.stats;

import android.content.Context;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.graphics.drawable.AnimatedImageDrawable;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.os.Build;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;

/** Pictures and GIFs you upload to the repo folders (shown to every user), and app updates from the GitHub release. */
final class Remote {
    private Remote() {}
    static final String POPUP = "notification-popup-gif-pic", UPDATE = "update-popup-gif-pic", SPLASH = "splash-pic", BGALLOW = "background-allow-gif-pic",
            CREDIT = "credit-gif-pic", LOGO = "app-logo-pic", STATS = "stats-banner-gif-pic", BGACT = "background-activity-gif-pic",
            NACCESS = "notification-access-gif-pic";   // shown before the setup steps
    static final String[] ALL = {SPLASH, POPUP, UPDATE, BGALLOW, BGACT, CREDIT, LOGO, NACCESS, STATS};

    static String base() {
        String r = BuildConfig.REPO; if (r == null || r.isEmpty() || !r.contains("/")) return null;
        return "https://raw.githubusercontent.com/" + r + "/" + BuildConfig.BRANCH + "/";
    }

    /** The newest picture of a folder, downloaded once and kept. Blocking: call from a background thread. */
    static File fetch(Context c, String folder) {
        P.init(c); String b = base(); if (b == null) return cached(c, folder);
        Parse.Pic p = Parse.pic(Net.get(b + folder + "/latest.json?t=" + System.currentTimeMillis()));
        if (p == null) return cached(c, folder);
        return store(c, b, folder, p);
    }
    private static File store(Context c, String b, String folder, Parse.Pic p) {
        File dir = new File(c.getFilesDir(), "remote"); dir.mkdirs();
        String ext = p.file.contains(".") ? p.file.substring(p.file.lastIndexOf('.')).toLowerCase() : ".gif";
        File f = new File(dir, folder + "-" + p.stamp + ext);
        if (!f.exists()) {
            String url = b + folder + "/" + android.net.Uri.encode(p.file);
            if (!Net.download(url, f, null)) return cached(c, folder);
            File[] old = dir.listFiles(); if (old != null) for (File o : old) if (o.getName().startsWith(folder + "-") && !o.equals(f)) o.delete();
        }
        P.put("pic:" + folder, f.getName()); P.put("picStamp:" + folder, p.stamp); P.put("picMsg:" + folder, p.message);
        return f;
    }
    private static final java.util.concurrent.atomic.AtomicBoolean SYNCING = new java.util.concurrent.atomic.AtomicBoolean();
    /** Every second while the app is open: one small file (pics.json) lists every folder's newest picture. A folder whose picture
     *  changed downloads it now; an emptied folder stops showing. Returns the folders that changed (empty when nothing did). */
    static java.util.List<String> sync(Context c) {
        java.util.List<String> changed = new java.util.ArrayList<>();
        if (!SYNCING.compareAndSet(false, true)) return changed;   // the last check is still running
        try {
            P.init(c); String b = base(); if (b == null) return changed;
            String js = Net.get(b + "pics.json?v=" + System.currentTimeMillis()); if (js == null) return changed;   // offline, or the workflow has not made it yet
            Object o = Json.parse(js); if (!(o instanceof java.util.Map)) return changed;
            Object fo = ((java.util.Map<?, ?>) o).get("folders"); java.util.Map<?, ?> folders = fo instanceof java.util.Map ? (java.util.Map<?, ?>) fo : new java.util.HashMap<>();
            for (String folder : ALL) {
                Parse.Pic p = Parse.picOf(folders.get(folder));
                if (p == null) {   // nothing in the folder any more
                    if (!P.sp.getString("pic:" + folder, "").isEmpty()) { File f = cached(c, folder); if (f != null) f.delete(); P.sp.edit().remove("pic:" + folder).remove("picStamp:" + folder).remove("picMsg:" + folder).apply(); changed.add(folder); }
                    continue;
                }
                if (p.stamp == stamp(folder) && cached(c, folder) != null) continue;
                if (store(c, b, folder, p) != null && p.stamp == stamp(folder)) changed.add(folder);
            }
        } catch (Throwable ignored) { } finally { SYNCING.set(false); }
        return changed;
    }
    static File cached(Context c, String folder) {
        P.init(c); String n = P.sp.getString("pic:" + folder, ""); if (n.isEmpty()) return null;
        File f = new File(new File(c.getFilesDir(), "remote"), n); return f.exists() ? f : null;
    }
    static long stamp(String folder) { return P.l("picStamp:" + folder); }
    static String message(String folder) { return P.s("picMsg:" + folder); }

    /** A GIF plays (Android 9+), other pictures show still */
    static Drawable drawable(Context c, File f) {
        if (f == null) return null;
        try {
            if (Build.VERSION.SDK_INT >= 28) {
                Drawable d = ImageDecoder.decodeDrawable(ImageDecoder.createSource(f));
                if (d instanceof AnimatedImageDrawable) { ((AnimatedImageDrawable) d).setRepeatCount(AnimatedImageDrawable.REPEAT_INFINITE); ((AnimatedImageDrawable) d).start(); }
                return d;
            }
            return new BitmapDrawable(c.getResources(), BitmapFactory.decodeFile(f.getPath()));
        } catch (Throwable e) { return null; }
    }

    // ---------------- updates ----------------
    /** what the last update check found, shown in More › About (so a stuck update says why) */
    static volatile String lastCheck = "", lastErr = ""; static volatile long lastCheckAt, lastSeenCode;
    static Parse.Update checkUpdate() {
        String b = base(); lastCheckAt = System.currentTimeMillis();
        if (b == null) { lastCheck = "This build has no GitHub repo (built outside GitHub Actions), so it cannot look for updates"; return null; }
        String raw = Net.get(b + "update/latest.json?t=" + System.currentTimeMillis());   // always the newest file, never a cached copy
        if (raw == null) { lastCheck = "Could not read update/latest.json from GitHub (no internet, or the build has not published one yet)"; return null; }
        Parse.Update u = Parse.update(raw);
        if (u == null) { lastCheck = "update/latest.json is not a valid update file"; return null; }
        lastSeenCode = u.code;
        if (u.code <= installedCode0()) { lastCheck = "Up to date (newest published build " + u.code + ")"; return null; }
        lastCheck = "New version found: " + u.name + " (build " + u.code + ")";
        return u;
    }
    private static long installedCode0() { return BuildConfig.VERSION_CODE; }

    /** downloads and checks the APK; null when it failed */
    // ---------------- updates (like Liquid Dark: one download at a time, every check before installing, Android's own installer) ----------------
    private static final Object DL = new Object();
    private static String fileId(Parse.Update u) { return u.code + "-" + (u.sha256.length() >= 12 ? u.sha256.substring(0, 12) : "x"); }
    static File apkFile(Context c, Parse.Update u) { File d = new File(c.getFilesDir(), "update"); d.mkdirs(); return new File(d, "liquid-stats-" + fileId(u) + ".apk"); }

    /** downloads the APK (only one download at a time: a second caller waits and gets the same file) and checks it; null when it failed */
    static File downloadApk(Context c, Parse.Update u, Net.Progress p) {
        synchronized (DL) {
            File f = apkFile(c, u);
            if (f.isFile() && verify(c, f, u) == null) return f;
            File[] old = f.getParentFile().listFiles();   // other builds' files only: never the file being written for this one
            if (old != null) for (File o : old) if (!o.getName().startsWith("liquid-stats-" + fileId(u))) o.delete();
            f.delete();
            if (!Net.download(u.apk, f, p)) { lastErr = "the download from the GitHub release did not finish"; return null; }
            String err = verify(c, f, u);
            if (err != null) { android.util.Log.w("LiquidStats", "update: " + err); lastErr = err; f.delete(); return null; }
            lastErr = "";
            return f;
        }
    }

    /** Liquid Dark's checks: null when the file is the complete, exact, newer Liquid Stats APK signed with the same key; otherwise what is wrong */
    @SuppressWarnings("deprecation")
    static String verify(Context c, File apk, Parse.Update u) {
        try {
            if (!apk.isFile() || apk.length() < 100_000L) return "the download is missing or incomplete";
            if (!u.sha256.isEmpty() && !u.sha256.equalsIgnoreCase(Net.sha256(apk))) return "the download failed its SHA-256 check";
            android.content.pm.PackageManager pm = c.getPackageManager();
            android.content.pm.PackageInfo a = pm.getPackageArchiveInfo(apk.getAbsolutePath(), 0);
            if (a == null || !c.getPackageName().equals(a.packageName)) return "the download is not a Liquid Stats APK";
            long build = Build.VERSION.SDK_INT >= 28 ? a.getLongVersionCode() : a.versionCode;
            if (u.code > 0 && build != u.code) return "the APK is build " + build + ", the update is " + u.code;
            if (build <= installedCode(c)) return "the APK is not newer than the installed app";
            if (!sameSigner(c, apk)) return "the APK is signed with a different key, so Android would refuse it";
            return null;
        } catch (Throwable e) { return "could not check the download: " + e.getMessage(); }
    }
    @SuppressWarnings("deprecation")
    static long installedCode(Context c) {
        try { android.content.pm.PackageInfo i = c.getPackageManager().getPackageInfo(c.getPackageName(), 0); return Build.VERSION.SDK_INT >= 28 ? i.getLongVersionCode() : i.versionCode; }
        catch (Throwable e) { return BuildConfig.VERSION_CODE; }
    }
    /** same signing certificate as the installed app (unreadable = no objection: Android still decides, as in Liquid Dark) */
    @SuppressWarnings("deprecation")
    private static boolean sameSigner(Context c, File apk) {
        try {
            android.content.pm.PackageManager pm = c.getPackageManager(); int flag = android.content.pm.PackageManager.GET_SIGNATURES;
            android.content.pm.Signature[] sa = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flag).signatures, si = pm.getPackageInfo(c.getPackageName(), flag).signatures;
            if (sa == null || si == null || sa.length == 0 || si.length == 0) return true;
            for (android.content.pm.Signature x : sa) for (android.content.pm.Signature y : si) if (x.equals(y)) return true;
            return false;
        } catch (Throwable e) { return true; }
    }
    /** after an update: the APKs of this build or older (and their half downloads) are deleted */
    static void cleanInstalled(Context c) {
        try {
            long inst = installedCode(c); File[] fs = new File(c.getFilesDir(), "update").listFiles(); if (fs == null) return;
            for (File f : fs) { String n = f.getName(); if (!n.startsWith("liquid-stats-")) { f.delete(); continue; } long b; try { b = Long.parseLong(n.substring(13).split("[-.]")[0]); } catch (Exception e) { f.delete(); continue; } if (b <= inst) f.delete(); }
        } catch (Throwable ignored) { }
    }

    /** Android's own installer screen for the checked APK, opened from the app you are looking at (never blocked like a background start) */
    static void install(android.app.Activity a, File apk) {
        Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(ApkProvider.uriFor(a, apk), "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true).putExtra(Intent.EXTRA_RETURN_RESULT, false);
        a.startActivity(i);
    }
}
