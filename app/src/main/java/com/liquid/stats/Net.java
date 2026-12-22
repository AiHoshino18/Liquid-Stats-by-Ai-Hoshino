package com.liquid.stats;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/** Small HTTP helpers (always called off the main thread). */
final class Net {
    private Net() {}
    interface Progress { void on(long done, long total); }

    private static HttpURLConnection open(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(12000); c.setReadTimeout(20000); c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", "LiquidStats/10 (Android)"); c.setUseCaches(false);
        return c;
    }

    /** the page as text, or null */
    static String get(String url) {
        HttpURLConnection c = null;
        try {
            c = open(url); if (c.getResponseCode() != 200) return null;
            ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n;
            try (InputStream in = c.getInputStream()) { while ((n = in.read(b)) > 0) { o.write(b, 0, n); if (o.size() > 8_000_000) return null; } }
            return o.toString("UTF-8");
        } catch (Throwable e) { return null; } finally { if (c != null) c.disconnect(); }
    }

    /** downloads to file (via a .part file); true when complete */
    static boolean download(String url, File out, Progress p) {
        HttpURLConnection c = null; File part = new File(out.getPath() + ".part");
        try {
            c = open(url); c.setReadTimeout(60000); if (c.getResponseCode() != 200) return false;
            long total = c.getContentLengthLong(), done = 0; byte[] b = new byte[65536]; int n;
            try (InputStream in = c.getInputStream(); FileOutputStream fo = new FileOutputStream(part)) {   // closed even when the download breaks
                while ((n = in.read(b)) > 0) { fo.write(b, 0, n); done += n; if (p != null) p.on(done, total); }
                fo.getFD().sync();
            }
            if (total > 0 && done != total) { part.delete(); return false; }
            return part.renameTo(out);
        } catch (Throwable e) { part.delete(); return false; } finally { if (c != null) c.disconnect(); }
    }

    static String sha256(File f) {
        try (InputStream in = new FileInputStream(f)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256"); byte[] b = new byte[65536]; int n;
            while ((n = in.read(b)) > 0) md.update(b, 0, n);
            StringBuilder s = new StringBuilder(); for (byte x : md.digest()) s.append(String.format("%02x", x)); return s.toString();
        } catch (Throwable e) { return ""; }
    }
}
