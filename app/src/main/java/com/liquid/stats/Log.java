package com.liquid.stats;

/** A short log you can copy from Settings > Help (the last 200 lines, in memory only). */
final class Log {
    private Log() {}
    private static final java.util.ArrayDeque<String> L = new java.util.ArrayDeque<>();
    static synchronized void w(String s) {
        String line = new java.text.SimpleDateFormat("MM-dd HH:mm:ss", java.util.Locale.US).format(new java.util.Date()) + " " + s;
        L.addLast(line); while (L.size() > 200) L.removeFirst();
        android.util.Log.w("LiquidStats", s);
    }
    static synchronized String all() { StringBuilder b = new StringBuilder(); for (String s : L) b.append(s).append('\n'); return b.toString(); }
}
