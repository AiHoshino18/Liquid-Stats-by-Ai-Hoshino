package com.liquid.stats;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteStatement;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Your listening history (SQLite, on the phone only). One row = one play, exactly as the tracker measured it (or as an imported file had it).
 * uid is unique: a play is never stored twice (an import of the same file again adds nothing, a PC sync sends only what is new).
 * seq grows with every change, so the PC sync asks "what changed since seq N".
 */
final class Store extends SQLiteOpenHelper {
    private static Store I;
    static synchronized Store get(Context c) { if (I == null) I = new Store(c.getApplicationContext()); return I; }
    /** every write happens on this one thread, in order */
    static final ExecutorService W = Executors.newSingleThreadExecutor();

    private Store(Context c) { super(c, "listening.db", null, 1); setWriteAheadLoggingEnabled(true); }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE plays (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE, s INTEGER NOT NULL, e INTEGER NOT NULL, ms INTEGER NOT NULL, dur INTEGER NOT NULL DEFAULT 0,"
                + " cov INTEGER NOT NULL DEFAULT 0, pct INTEGER NOT NULL DEFAULT -1, t TEXT NOT NULL, a TEXT NOT NULL, al TEXT NOT NULL DEFAULT '', aa TEXT NOT NULL DEFAULT '', src TEXT NOT NULL DEFAULT '',"
                + " pz INTEGER NOT NULL DEFAULT 0, sk INTEGER NOT NULL DEFAULT 0, k INTEGER NOT NULL DEFAULT 2, q INTEGER NOT NULL DEFAULT 0, fl INTEGER NOT NULL DEFAULT 0, dev TEXT NOT NULL DEFAULT '',"
                + " art TEXT NOT NULL DEFAULT '', del INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL DEFAULT 0)");
        db.execSQL("CREATE INDEX plays_s ON plays(s)");
        db.execSQL("CREATE INDEX plays_seq ON plays(seq)");
        db.execSQL("CREATE TABLE apps (pkg TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', first INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, song TEXT NOT NULL DEFAULT '')");
        db.execSQL("CREATE TABLE meta (k TEXT PRIMARY KEY, json TEXT NOT NULL, at INTEGER NOT NULL)");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int o, int n) { }

    private long seq = -1;
    private synchronized long nextSeq(SQLiteDatabase db) {
        if (seq < 0) { try (Cursor c = db.rawQuery("SELECT COALESCE(MAX(seq),0) FROM plays", null)) { seq = c.moveToFirst() ? c.getLong(0) : 0; } }
        return ++seq;
    }

    /** a play from the tracker (or the PC): true when it was new */
    boolean add(Tracker.Play p, String dev, String art) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues v = new ContentValues();
        v.put("uid", p.id); v.put("s", p.start); v.put("e", p.end); v.put("ms", p.ms); v.put("dur", p.dur); v.put("cov", p.covered); v.put("pct", p.pct);
        v.put("t", p.title); v.put("a", p.artist); v.put("al", p.album); v.put("aa", p.albumArtist); v.put("src", p.pkg); v.put("pz", p.pauses); v.put("sk", p.seeks);
        v.put("k", p.kind); v.put("q", p.counted ? 1 : 0); v.put("fl", p.flags); v.put("dev", dev == null ? "" : dev); v.put("art", art == null ? "" : art); v.put("seq", nextSeq(db));
        return db.insertWithOnConflict("plays", null, v, SQLiteDatabase.CONFLICT_IGNORE) != -1;
    }

    /** many plays at once (an import, or a PC sync): rows are JSON-like maps with the play's short keys. Returns how many were new. */
    int addMany(List<?> rows, String dev) {
        SQLiteDatabase db = getWritableDatabase(); int added = 0;
        db.beginTransaction();
        try {
            SQLiteStatement st = db.compileStatement("INSERT OR IGNORE INTO plays (uid,s,e,ms,dur,cov,pct,t,a,al,aa,src,pz,sk,k,q,fl,dev,art,seq) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
            for (Object r : rows) {
                if (!(r instanceof Map)) continue;
                String uid = Json.str(r, "id"), t = Json.str(r, "t"), a = Json.str(r, "a"); long s = (long) Json.num(r, 0, "s"), ms = (long) Json.num(r, 0, "ms");
                if (uid.isEmpty() || t.isEmpty() || s <= 0 || ms < 0) continue;
                st.clearBindings();
                st.bindString(1, uid); st.bindLong(2, s); st.bindLong(3, (long) Json.num(r, s + ms, "e")); st.bindLong(4, ms); st.bindLong(5, (long) Json.num(r, 0, "dur"));
                st.bindLong(6, (long) Json.num(r, 0, "cov")); st.bindLong(7, (long) Json.num(r, -1, "pct")); st.bindString(8, t); st.bindString(9, a); st.bindString(10, Json.str(r, "al"));
                st.bindString(11, Json.str(r, "aa")); st.bindString(12, Json.str(r, "src")); st.bindLong(13, (long) Json.num(r, 0, "pz")); st.bindLong(14, (long) Json.num(r, 0, "sk"));
                st.bindLong(15, (long) Json.num(r, 2, "k")); st.bindLong(16, (long) Json.num(r, 0, "q")); st.bindLong(17, (long) Json.num(r, 0, "fl"));
                String d = Json.str(r, "dev"); st.bindString(18, d.isEmpty() ? (dev == null ? "" : dev) : d); st.bindString(19, Rules.artKey(a, Json.str(r, "al"), t)); st.bindLong(20, nextSeq(db));
                if (st.executeInsert() != -1) added++;
            }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
        return added;
    }

    /** edit one play (title, artist, album, album artist): your corrections */
    boolean edit(String uid, Map<?, ?> f) {
        ContentValues v = new ContentValues();
        for (String k : new String[]{"t", "a", "al", "aa"}) if (f.containsKey(k)) v.put(k, Json.str(f, k));
        if (v.size() == 0) return false;
        SQLiteDatabase db = getWritableDatabase(); v.put("seq", nextSeq(db));
        if (v.containsKey("t") || v.containsKey("a") || v.containsKey("al")) {
            try (Cursor c = db.rawQuery("SELECT t,a,al FROM plays WHERE uid=?", new String[]{uid})) {
                if (c.moveToFirst()) v.put("art", Rules.artKey(v.containsKey("a") ? v.getAsString("a") : c.getString(1), v.containsKey("al") ? v.getAsString("al") : c.getString(2), v.containsKey("t") ? v.getAsString("t") : c.getString(0)));
            }
        }
        return db.update("plays", v, "uid=?", new String[]{uid}) > 0;
    }
    /** delete plays (kept as "deleted" so a PC sync deletes them there too) */
    int delete(List<?> uids) {
        SQLiteDatabase db = getWritableDatabase(); int n = 0; db.beginTransaction();
        try { for (Object u : uids) { ContentValues v = new ContentValues(); v.put("del", 1); v.put("seq", nextSeq(db)); n += db.update("plays", v, "uid=? AND del=0", new String[]{String.valueOf(u)}); } db.setTransactionSuccessful(); }
        finally { db.endTransaction(); }
        return n;
    }
    void deleteAll() { SQLiteDatabase db = getWritableDatabase(); db.delete("plays", null, null); seq = 0; }

    long count() { try (Cursor c = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM plays WHERE del=0", null)) { return c.moveToFirst() ? c.getLong(0) : 0; } }

    // ---------------- the whole history for the app's pages ----------------
    /**
     * Writes every play as compact JSON: {"v":1,"seq":N,"S":[strings...],"P":[[uid,s,e,ms,dur,pct,ti,ai,ali,aai,srci,pz,sk,k,q,fl,devi,arti],...]}
     * Repeated texts (an artist on 900 plays) are written once in S. Streamed: a 200,000-play history never sits in memory twice.
     */
    void dump(OutputStream out, long sinceSeq) throws IOException {
        SQLiteDatabase db = getReadableDatabase();
        Map<String, Integer> idx = new HashMap<>(); StringBuilder strs = new StringBuilder(); StringBuilder rows = new StringBuilder(1 << 16);
        long maxSeq = 0; int n = 0;
        out.write("{\"v\":1,\"P\":[".getBytes(StandardCharsets.UTF_8));
        String where = sinceSeq > 0 ? "seq>" + sinceSeq : "del=0";
        try (Cursor c = db.rawQuery("SELECT uid,s,e,ms,dur,pct,t,a,al,aa,src,pz,sk,k,q,fl,dev,art,seq,del FROM plays WHERE " + where + " ORDER BY s", null)) {
            while (c.moveToNext()) {
                if (n++ > 0) rows.append(',');
                rows.append('[').append(Json.quote(c.getString(0))).append(',').append(c.getLong(1)).append(',').append(c.getLong(2)).append(',').append(c.getLong(3)).append(',').append(c.getLong(4)).append(',').append(c.getInt(5));
                for (int i = 6; i <= 10; i++) rows.append(',').append(si(idx, strs, c.getString(i)));
                rows.append(',').append(c.getInt(11)).append(',').append(c.getInt(12)).append(',').append(c.getInt(13)).append(',').append(c.getInt(14)).append(',').append(c.getInt(15));
                rows.append(',').append(si(idx, strs, c.getString(16))).append(',').append(si(idx, strs, c.getString(17))).append(',').append(c.getInt(19)).append(']');
                maxSeq = Math.max(maxSeq, c.getLong(18));
                if (rows.length() > 60000) { out.write(rows.toString().getBytes(StandardCharsets.UTF_8)); rows.setLength(0); }
            }
        }
        out.write(rows.toString().getBytes(StandardCharsets.UTF_8));
        if (sinceSeq <= 0) { try (Cursor c = db.rawQuery("SELECT COALESCE(MAX(seq),0) FROM plays", null)) { if (c.moveToFirst()) maxSeq = Math.max(maxSeq, c.getLong(0)); } }
        out.write(("],\"seq\":" + maxSeq + ",\"S\":[" + strs + "]}").getBytes(StandardCharsets.UTF_8));
    }
    private static int si(Map<String, Integer> idx, StringBuilder strs, String s) {
        if (s == null) s = ""; Integer i = idx.get(s);
        if (i == null) { i = idx.size(); idx.put(s, i); if (i > 0) strs.append(','); strs.append(Json.quote(s)); }
        return i;
    }

    /** plays changed after seq (for the PC sync): full JSON objects, deleted ones as {"id":..,"del":1} */
    String since(long sinceSeq, String exceptDev, int max) {
        StringBuilder b = new StringBuilder("["); int n = 0;
        try (Cursor c = getReadableDatabase().rawQuery("SELECT uid,s,e,ms,dur,cov,pct,t,a,al,aa,src,pz,sk,k,q,fl,dev,del,seq FROM plays WHERE seq>? ORDER BY seq LIMIT ?", new String[]{String.valueOf(sinceSeq), String.valueOf(max)})) {
            while (c.moveToNext()) {
                if (exceptDev != null && exceptDev.equals(c.getString(17)) && c.getInt(18) == 0) continue;   // the PC's own plays go back to it only when deleted here
                if (n++ > 0) b.append(',');
                b.append("{\"id\":").append(Json.quote(c.getString(0))).append(",\"seq\":").append(c.getLong(19));
                if (c.getInt(18) == 1) { b.append(",\"del\":1}"); continue; }
                b.append(",\"s\":").append(c.getLong(1)).append(",\"e\":").append(c.getLong(2)).append(",\"ms\":").append(c.getLong(3)).append(",\"dur\":").append(c.getLong(4)).append(",\"cov\":").append(c.getLong(5))
                 .append(",\"pct\":").append(c.getInt(6)).append(",\"t\":").append(Json.quote(c.getString(7))).append(",\"a\":").append(Json.quote(c.getString(8))).append(",\"al\":").append(Json.quote(c.getString(9)))
                 .append(",\"aa\":").append(Json.quote(c.getString(10))).append(",\"src\":").append(Json.quote(c.getString(11))).append(",\"pz\":").append(c.getInt(12)).append(",\"sk\":").append(c.getInt(13))
                 .append(",\"k\":").append(c.getInt(14)).append(",\"q\":").append(c.getInt(15)).append(",\"fl\":").append(c.getInt(16)).append(",\"dev\":").append(Json.quote(c.getString(17))).append('}');
            }
        }
        return b.append(']').toString();
    }
    /** the whole history as a Liquid Stats backup file (lossless: every measured value), streamed */
    void backup(OutputStream out) throws IOException {
        out.write(("{\"app\":\"liquid-stats\",\"kind\":\"listening-stats\",\"version\":1,\"exported\":" + System.currentTimeMillis() + ",\"plays\":[").getBytes(StandardCharsets.UTF_8));
        long seqFrom = 0; boolean first = true;
        while (true) {
            String chunk = since(seqFrom, null, 5000); Object l = Json.parse(chunk); List<Object> rows = Json.list(l);
            if (rows.isEmpty()) break;
            StringBuilder b = new StringBuilder();
            for (Object r : rows) { seqFrom = Math.max(seqFrom, (long) Json.num(r, 0, "seq")); if (Json.num(r, 0, "del") == 1) continue; if (!first) b.append(','); first = false; b.append(Json.write(r)); }
            out.write(b.toString().getBytes(StandardCharsets.UTF_8));
            if (rows.size() < 5000) break;
        }
        out.write("]}".getBytes(StandardCharsets.UTF_8));
    }
    long maxSeq() { try (Cursor c = getReadableDatabase().rawQuery("SELECT COALESCE(MAX(seq),0) FROM plays", null)) { return c.moveToFirst() ? c.getLong(0) : 0; } }

    // ---------------- media apps seen (for "Apps": track or block each one) ----------------
    void seen(String pkg, String name, String song, long wall) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues v = new ContentValues(); v.put("pkg", pkg); v.put("name", name); v.put("first", wall); v.put("last", wall); v.put("n", 1); v.put("song", song);
        if (db.insertWithOnConflict("apps", null, v, SQLiteDatabase.CONFLICT_IGNORE) == -1)
            db.execSQL("UPDATE apps SET last=?, n=n+1, song=?, name=CASE WHEN ?<>'' THEN ? ELSE name END WHERE pkg=?", new Object[]{wall, song, name, name, pkg});
    }
    String appsJson() {
        StringBuilder b = new StringBuilder("[");
        try (Cursor c = getReadableDatabase().rawQuery("SELECT a.pkg,a.name,a.first,a.last,a.n,a.song,(SELECT COUNT(*) FROM plays p WHERE p.src=a.pkg AND p.del=0 AND p.q=1) FROM apps a ORDER BY a.last DESC", null)) {
            while (c.moveToNext()) {
                if (b.length() > 1) b.append(',');
                b.append("{\"p\":").append(Json.quote(c.getString(0))).append(",\"n\":").append(Json.quote(c.getString(1))).append(",\"first\":").append(c.getLong(2)).append(",\"last\":").append(c.getLong(3))
                 .append(",\"seen\":").append(c.getInt(4)).append(",\"song\":").append(Json.quote(c.getString(5))).append(",\"plays\":").append(c.getLong(6)).append('}');
            }
        }
        return b.append(']').toString();
    }

    // ---------------- details from the internet (cache) ----------------
    String meta(String k) { try (Cursor c = getReadableDatabase().rawQuery("SELECT json FROM meta WHERE k=?", new String[]{k})) { return c.moveToFirst() ? c.getString(0) : null; } }
    void meta(String k, String json, long at) { ContentValues v = new ContentValues(); v.put("k", k); v.put("json", json); v.put("at", at); getWritableDatabase().insertWithOnConflict("meta", null, v, SQLiteDatabase.CONFLICT_REPLACE); }
    String allMeta() {
        StringBuilder b = new StringBuilder("{");
        try (Cursor c = getReadableDatabase().rawQuery("SELECT k,json FROM meta", null)) { while (c.moveToNext()) { if (b.length() > 1) b.append(','); b.append(Json.quote(c.getString(0))).append(':').append(c.getString(1)); } }
        return b.append('}').toString();
    }

    // ---------------- widgets ----------------
    /** [minutes, plays, top song title, top song artist] for [from, to) */
    String[] summary(long from, long to) {
        SQLiteDatabase db = getReadableDatabase(); String[] r = {"0", "0", "", ""};
        try (Cursor c = db.rawQuery("SELECT COALESCE(SUM(ms),0), COALESCE(SUM(q),0) FROM plays WHERE del=0 AND s>=? AND s<?", new String[]{String.valueOf(from), String.valueOf(to)})) { if (c.moveToFirst()) { r[0] = String.valueOf(Math.round(c.getLong(0) / 60000.0)); r[1] = String.valueOf(c.getLong(1)); } }
        try (Cursor c = db.rawQuery("SELECT t,a,COUNT(*) n FROM plays WHERE del=0 AND q=1 AND s>=? AND s<? GROUP BY lower(t),lower(a) ORDER BY n DESC, SUM(ms) DESC LIMIT 1", new String[]{String.valueOf(from), String.valueOf(to)})) { if (c.moveToFirst()) { r[2] = c.getString(0); r[3] = c.getString(1); } }
        return r;
    }
    /** top artists for [from, to): name, plays */
    String[][] topArtists(long from, long to, int n) {
        java.util.ArrayList<String[]> l = new java.util.ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT a,COUNT(*) n FROM plays WHERE del=0 AND q=1 AND s>=? AND s<? GROUP BY lower(a) ORDER BY n DESC LIMIT ?", new String[]{String.valueOf(from), String.valueOf(to), String.valueOf(n)})) { while (c.moveToNext()) l.add(new String[]{c.getString(0), String.valueOf(c.getLong(1))}); }
        return l.toArray(new String[0][]);
    }
}
