package com.liquid.stats;

import java.util.Locale;
import java.util.Map;

/** The two small files the app reads from your repo: update/latest.json (a new version) and <folder>/latest.json (your newest picture). */
final class Parse {
    private Parse() {}
    static final class Update { long code; String name = "", apk = "", sha256 = "", notes = ""; long size; }
    static Update update(String json) {
        Object o = Json.parse(json); if (!(o instanceof Map)) return null;
        Update u = new Update(); u.code = (long) Json.num(o, 0, "versionCode"); u.name = Json.str(o, "versionName");
        u.apk = Json.str(o, "apk"); u.sha256 = Json.str(o, "sha256").toLowerCase(Locale.US); u.notes = Json.str(o, "notes"); u.size = (long) Json.num(o, 0, "size");
        if (u.code <= 0 || !u.apk.startsWith("https://") || !u.sha256.matches("[0-9a-f]{64}")) return null;
        return u;
    }
    static final class Pic { String file = "", message = ""; long stamp; }
    static Pic pic(String json) { return picOf(Json.parse(json)); }
    static Pic picOf(Object o) {
        if (!(o instanceof Map)) return null;
        Pic p = new Pic(); p.file = Json.str(o, "file"); p.stamp = (long) Json.num(o, 0, "stamp"); p.message = Json.str(o, "message");
        if (p.file.isEmpty() || p.file.contains("/") || p.file.contains("..") || p.stamp <= 0) return null;
        return p;
    }
}
