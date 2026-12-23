package com.liquid.stats;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/** All settings, with their defaults in ONE table (the pages and the tracker read the same values). Everything is free. */
final class P {
    private P() {}
    static SharedPreferences sp;
    private static final Map<String, Object> DEF = new HashMap<>();
    private static void d(Object... kv) { for (int i = 0; i < kv.length; i += 2) DEF.put((String) kv[i], kv[i + 1]); }
    static {
        // tracking: which apps, what counts
        d("track", true, "trackUnknown", false, "allow", "", "block", "", "podcasts", false, "tidy", true,
          "countRule", 0, "minPlay", 30, "keepSec", 5, "loopCap", 10, "muteStop", true, "batteryStop", false, "keepAlive", true);   // kept only for old backups: the tracking note is always on now
        // you and the look
        d("name", "", "accent", 0, "gami", true, "weekStart", 1, "sortBy", "plays", "period", "week", "hour24", false, "reduceMotion", false, "haptic", true, "hapticStrength", 1);
        // v10.1: Details from the internet were removed (kept off only so old backups restore cleanly)
        d("online", false, "wifiOnly", false, "previews", false);
        // library tidying (your own renames / merges are kept here, as JSON)
        d("aliases", "{}", "hidden", "[]", "mergeVersions", true, "mergeLive", false, "splitArtists", true);
        // PC sync and backups
        d("syncOn", false, "syncCode", "", "syncPort", 8765, "autoBackup", 0, "lastBackup", 0L);
        // app
        d("setupDone", false, "seenPopup", 0L, "seenSplash", 0L, "lastUpdateCheck", 0L, "photo", false, "firstRun", 0L);
    }

    static void init(Context c) { if (sp == null) sp = c.getApplicationContext().getSharedPreferences("liquid_stats", Context.MODE_PRIVATE); }

    // Never crash on a setting saved with another type by an older version (that made Liquid Notch close right after an update):
    // the stored value is converted, or the default is used.
    static boolean b(String k) { Object d = DEF.get(k), v = raw(k); return v instanceof Boolean ? (Boolean) v : v instanceof String ? "true".equals(v) : v instanceof Number ? ((Number) v).intValue() != 0 : d instanceof Boolean && (Boolean) d; }
    static int i(String k) { Object d = DEF.get(k), v = raw(k); if (v instanceof Number) return ((Number) v).intValue(); if (v instanceof String) try { return Integer.parseInt(((String) v).trim()); } catch (Exception ignored) { } return d instanceof Integer ? (Integer) d : d instanceof Long ? (int) (long) (Long) d : 0; }
    static long l(String k) { Object d = DEF.get(k), v = raw(k); if (v instanceof Number) return ((Number) v).longValue(); if (v instanceof String) try { return Long.parseLong(((String) v).trim()); } catch (Exception ignored) { } return d instanceof Long ? (Long) d : d instanceof Integer ? (Integer) d : 0L; }
    static String s(String k) { Object d = DEF.get(k), v = raw(k); return v instanceof String ? (String) v : v != null && !(v instanceof java.util.Set) ? String.valueOf(v) : d instanceof String ? (String) d : ""; }
    private static Object raw(String k) { try { return sp.getAll().get(k); } catch (Throwable e) { return null; } }

    static void put(String k, Object v) {
        SharedPreferences.Editor e = sp.edit();
        if (v instanceof Boolean) e.putBoolean(k, (Boolean) v);
        else if (v instanceof Integer) e.putInt(k, (Integer) v);
        else if (v instanceof Long) e.putLong(k, (Long) v);
        else e.putString(k, v == null ? "" : String.valueOf(v));
        e.apply();
    }
    static void reset(String... keys) { SharedPreferences.Editor e = sp.edit(); for (String k : keys) e.remove(k); e.apply(); }

    static Set<String> set(String k) { Set<String> r = new LinkedHashSet<>(); for (String s : s(k).split(",")) if (!s.trim().isEmpty()) r.add(s.trim()); return r; }
    static void toggleSet(String k, String v, boolean on) { Set<String> r = set(k); if (on) r.add(v); else r.remove(v); put(k, join(r)); }
    static String join(Iterable<String> it) { StringBuilder b = new StringBuilder(); for (String s : it) { if (b.length() > 0) b.append(','); b.append(s); } return b.toString(); }

    /** Every setting (defaults included) for the pages, as JSON */
    static String allJson() {
        StringBuilder b = new StringBuilder("{");
        for (Map.Entry<String, Object> e : DEF.entrySet()) {
            String k = e.getKey(); Object d = e.getValue(); if (b.length() > 1) b.append(',');
            b.append(Json.quote(k)).append(':');
            if (d instanceof Boolean) b.append(b(k)); else if (d instanceof Integer) b.append(i(k)); else if (d instanceof Long) b.append(l(k)); else b.append(Json.quote(s(k)));
        }
        return b.append('}').toString();
    }
    /** One value from the page (JSON text), saved with the setting's own type */
    static void putJson(String k, String json) {
        if (k == null || k.isEmpty()) return;
        Object v = Json.parse(json), d = DEF.get(k);
        if (d == null) return;
        if (d instanceof Boolean && v instanceof Boolean) put(k, v);
        else if (d instanceof Integer && v instanceof Double) put(k, (int) (long) (double) (Double) v);
        else if (d instanceof Long && v instanceof Double) put(k, (long) (double) (Double) v);
        else if (d instanceof String && v instanceof String) put(k, v);
    }

    /** Settings backup: every key we know, as JSON text */
    static String export() {
        StringBuilder b = new StringBuilder("{");
        for (Map.Entry<String, ?> e : sp.getAll().entrySet()) {
            Object v = e.getValue(); if (v instanceof Set || !DEF.containsKey(e.getKey())) continue;
            String k = e.getKey(); if (k.equals("syncCode") || k.startsWith("seen") || k.equals("lastUpdateCheck")) continue;
            if (b.length() > 1) b.append(',');
            b.append(Json.quote(k)).append(':');
            if (v instanceof String) b.append(Json.quote((String) v)); else if (v instanceof Long) b.append('"').append("L").append(v).append('"'); else b.append(v);
        }
        return b.append('}').toString();
    }
    /** @return number of values restored */
    static int restore(String json) {
        Object o = Json.parse(json); if (!(o instanceof Map)) return 0;
        int n = 0; SharedPreferences.Editor e = sp.edit();
        for (Map.Entry<?, ?> en : ((Map<?, ?>) o).entrySet()) {
            String k = String.valueOf(en.getKey()); Object v = en.getValue();
            if (k.equals("setupDone") || k.startsWith("seen") || k.equals("lastUpdateCheck") || k.equals("syncCode")) continue;
            Object d = DEF.get(k);
            if (d instanceof Boolean && v instanceof Boolean) e.putBoolean(k, (Boolean) v);
            else if (d instanceof Integer && v instanceof Double) e.putInt(k, (int) (long) (double) (Double) v);
            else if (d instanceof Long && v instanceof String && ((String) v).startsWith("L")) { try { e.putLong(k, Long.parseLong(((String) v).substring(1))); } catch (Exception x) { continue; } }
            else if (d instanceof String && v instanceof String) e.putString(k, (String) v);
            else continue;
            n++;
        }
        e.apply(); return n;
    }
}
