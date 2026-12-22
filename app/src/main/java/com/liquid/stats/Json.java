package com.liquid.stats;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** A tiny JSON reader (objects -> Map, arrays -> List, numbers -> Double, true/false, null) and helpers.
 *  Plain Java, so the feeds (weather, scores, updates, pictures) are tested on any computer. */
final class Json {
    private final String s; private int i;
    private Json(String s) { this.s = s; }

    static Object parse(String text) {
        if (text == null) return null;
        try { Json j = new Json(text); j.ws(); Object v = j.value(); return v; } catch (RuntimeException e) { return null; }
    }

    private void ws() { while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++; }

    private Object value() {
        ws(); if (i >= s.length()) throw new RuntimeException("end");
        char c = s.charAt(i);
        if (c == '{') return obj();
        if (c == '[') return arr();
        if (c == '"') return str();
        if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
        if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
        if (s.startsWith("null", i)) { i += 4; return null; }
        return num();
    }

    private Map<String, Object> obj() {
        Map<String, Object> m = new LinkedHashMap<>(); i++; ws();
        if (i < s.length() && s.charAt(i) == '}') { i++; return m; }
        while (true) {
            ws(); String k = str(); ws();
            if (s.charAt(i) != ':') throw new RuntimeException(":"); i++;
            m.put(k, value()); ws();
            char c = s.charAt(i++);
            if (c == '}') return m;
            if (c != ',') throw new RuntimeException(",");
        }
    }

    private List<Object> arr() {
        List<Object> l = new ArrayList<>(); i++; ws();
        if (i < s.length() && s.charAt(i) == ']') { i++; return l; }
        while (true) {
            l.add(value()); ws();
            char c = s.charAt(i++);
            if (c == ']') return l;
            if (c != ',') throw new RuntimeException(",");
        }
    }

    private String str() {
        if (s.charAt(i) != '"') throw new RuntimeException("\"");
        StringBuilder b = new StringBuilder(); i++;
        while (true) {
            char c = s.charAt(i++);
            if (c == '"') return b.toString();
            if (c == '\\') {
                char e = s.charAt(i++);
                switch (e) {
                    case 'n': b.append('\n'); break; case 't': b.append('\t'); break; case 'r': b.append('\r'); break;
                    case 'b': b.append('\b'); break; case 'f': b.append('\f'); break;
                    case 'u': b.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; break;
                    default: b.append(e);
                }
            } else b.append(c);
        }
    }

    private Double num() {
        int st = i;
        while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
        if (st == i) throw new RuntimeException("value");
        return Double.parseDouble(s.substring(st, i));
    }

    // ---- path helpers: get(o, "a", 0, "b") walks maps by key and lists by index ----
    static Object get(Object o, Object... path) {
        for (Object p : path) {
            if (o instanceof Map && p instanceof String) o = ((Map<?, ?>) o).get(p);
            else if (o instanceof List && p instanceof Integer) { List<?> l = (List<?>) o; int k = (Integer) p; o = k >= 0 && k < l.size() ? l.get(k) : null; }
            else return null;
        }
        return o;
    }
    static String str(Object o, Object... path) { Object v = get(o, path); if (v == null) return ""; if (v instanceof Double) { double d = (Double) v; return d == Math.rint(d) && Math.abs(d) < 1e15 ? String.valueOf((long) d) : String.valueOf(d); } return v instanceof String ? (String) v : String.valueOf(v); }
    static double num(Object o, double def, Object... path) { Object v = get(o, path); if (v instanceof Double) return (Double) v; if (v instanceof String) { try { return Double.parseDouble((String) v); } catch (Exception e) { return def; } } return def; }
    @SuppressWarnings("unchecked") static List<Object> list(Object o, Object... path) { Object v = get(o, path); return v instanceof List ? (List<Object>) v : new ArrayList<>(); }

    static String quote(String v) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : (v == null ? "" : v).toCharArray()) {
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c == '\n') b.append("\\n");
            else if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('"').toString();
    }

    /** a parsed value back to JSON text (whole numbers stay whole) */
    static String write(Object o) {
        if (o == null) return "null";
        if (o instanceof String) return quote((String) o);
        if (o instanceof Boolean) return o.toString();
        if (o instanceof Number) { double d = ((Number) o).doubleValue(); return d == Math.rint(d) && Math.abs(d) < 9e15 ? String.valueOf((long) d) : String.valueOf(d); }
        StringBuilder b = new StringBuilder();
        if (o instanceof java.util.Map) {
            b.append('{'); boolean f = true;
            for (java.util.Map.Entry<?, ?> e : ((java.util.Map<?, ?>) o).entrySet()) { if (!f) b.append(','); f = false; b.append(quote(String.valueOf(e.getKey()))).append(':').append(write(e.getValue())); }
            return b.append('}').toString();
        }
        if (o instanceof java.util.List) {
            b.append('['); boolean f = true;
            for (Object x : (java.util.List<?>) o) { if (!f) b.append(','); f = false; b.append(write(x)); }
            return b.append(']').toString();
        }
        return quote(String.valueOf(o));
    }
}
