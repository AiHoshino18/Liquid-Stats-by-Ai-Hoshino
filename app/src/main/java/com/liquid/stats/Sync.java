package com.liquid.stats;

import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.Build;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * PC sync (Settings > Sync with PC, off by default). The Liquid Stats Windows app finds the phone on the same Wi-Fi (a small "who is there"
 * message on UDP 8766), then both swap only what is new over HTTP on port 8765. Every message is signed with your pairing code (HMAC-SHA256),
 * so nothing is accepted from a computer that does not know the code. No internet, no server: only your Wi-Fi.
 */
final class Sync {
    private Sync() {}
    static final int PORT = 8765, FIND = 8766;
    private static volatile ServerSocket server; private static volatile DatagramSocket finder; private static WifiManager.MulticastLock lock;
    private static Context app;

    static synchronized void start(Context c) {
        app = c.getApplicationContext(); P.init(app);
        if (P.s("syncCode").isEmpty()) newCode();
        if (server != null) return;
        try {
            ServerSocket ss = new ServerSocket(); ss.setReuseAddress(true); ss.bind(new java.net.InetSocketAddress(P.i("syncPort") > 0 ? P.i("syncPort") : PORT)); server = ss;
            Thread t = new Thread(() -> { while (!ss.isClosed()) { try { final Socket s = ss.accept(); new Thread(() -> serve(s), "sync-conn").start(); } catch (Throwable e) { if (ss.isClosed()) break; } } }, "sync"); t.setDaemon(true); t.start();
        } catch (Throwable e) { Log.w("sync server: " + e); server = null; }
        try {
            WifiManager wm = app.getSystemService(WifiManager.class);
            if (wm != null) { lock = wm.createMulticastLock("liquid-stats-find"); lock.setReferenceCounted(false); lock.acquire(); }
            DatagramSocket ds = new DatagramSocket(null); ds.setReuseAddress(true); ds.setBroadcast(true); ds.bind(new java.net.InetSocketAddress(FIND)); finder = ds;
            Thread t = new Thread(() -> {
                byte[] buf = new byte[512];
                while (!ds.isClosed()) {
                    try {
                        DatagramPacket p = new DatagramPacket(buf, buf.length); ds.receive(p);
                        String q = new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8);
                        if (!q.startsWith("LIQUIDSTATS?")) continue;
                        byte[] a = ("LIQUIDSTATS!" + hello()).getBytes(StandardCharsets.UTF_8);
                        ds.send(new DatagramPacket(a, a.length, p.getAddress(), p.getPort()));
                    } catch (Throwable e) { if (ds.isClosed()) break; }
                }
            }, "sync-find"); t.setDaemon(true); t.start();
        } catch (Throwable e) { Log.w("sync find: " + e); }
    }
    static synchronized void stop() {
        try { if (server != null) server.close(); } catch (Throwable ignored) { } server = null;
        try { if (finder != null) finder.close(); } catch (Throwable ignored) { } finder = null;
        try { if (lock != null) lock.release(); } catch (Throwable ignored) { } lock = null;
    }
    static boolean running() { return server != null; }

    static void newCode() {
        String al = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; SecureRandom r = new SecureRandom(); StringBuilder b = new StringBuilder();
        for (int i = 0; i < 8; i++) b.append(al.charAt(r.nextInt(al.length())));
        P.put("syncCode", b.toString());
    }

    static String hello() {
        return "{\"app\":\"liquid-stats\",\"v\":1,\"name\":" + Json.quote(Build.MANUFACTURER + " " + Build.MODEL) + ",\"id\":" + Json.quote(P.s("devId")) + ",\"port\":" + (server != null ? server.getLocalPort() : PORT) + "}";
    }

    /** this phone's Wi-Fi address (for typing it in on the PC when the PC can not find the phone by itself) */
    static String ip() {
        try {
            String best = "";
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                    String n = ni.getName().toLowerCase(Locale.US), s = a.getHostAddress();
                    if (n.startsWith("wlan") || n.startsWith("ap") || n.startsWith("swlan")) return s;
                    if (best.isEmpty()) best = s;
                }
            }
            return best;
        } catch (Throwable e) { return ""; }
    }

    static String info() {
        return "{\"on\":" + P.b("syncOn") + ",\"running\":" + running() + ",\"ip\":" + Json.quote(ip()) + ",\"port\":" + (server != null ? server.getLocalPort() : PORT)
                + ",\"code\":" + Json.quote(P.s("syncCode")) + ",\"last\":" + P.l("syncLast") + ",\"dev\":" + Json.quote(P.s("syncDev")) + ",\"got\":" + P.i("syncGot") + ",\"sent\":" + P.i("syncSent") + "}";
    }

    static String sign(String code, byte[] body) throws Exception {
        Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(code.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        StringBuilder s = new StringBuilder(); for (byte x : m.doFinal(body)) s.append(String.format(Locale.US, "%02x", x)); return s.toString();
    }

    // ---------------- one HTTP request ----------------
    private static void serve(Socket s) {
        try (Socket sock = s) {
            sock.setSoTimeout(20000);
            InputStream in = new BufferedInputStream(sock.getInputStream()); OutputStream out = sock.getOutputStream();
            String line = readLine(in); if (line == null) return;
            String[] rq = line.split(" "); if (rq.length < 2) return;
            String method = rq[0], path = rq[1]; int len = 0; String sig = "";
            for (String h; (h = readLine(in)) != null && !h.isEmpty(); ) {
                int c = h.indexOf(':'); if (c < 0) continue; String k = h.substring(0, c).trim().toLowerCase(Locale.US), v = h.substring(c + 1).trim();
                if (k.equals("content-length")) len = Integer.parseInt(v); else if (k.equals("x-ls-sig")) sig = v;
            }
            if (len < 0 || len > 64 * 1024 * 1024) { reply(out, 413, "{\"error\":\"too big\"}", null); return; }
            byte[] body = new byte[len]; int got = 0; while (got < len) { int n = in.read(body, got, len - got); if (n < 0) break; got += n; }
            if (method.equals("GET") && path.startsWith("/api/hello")) { reply(out, 200, hello(), null); return; }
            if (method.equals("POST") && path.startsWith("/api/sync")) {
                String code = P.s("syncCode");
                if (code.isEmpty() || !MessageDigest.isEqual(sign(code, body).getBytes(StandardCharsets.UTF_8), sig.toLowerCase(Locale.US).getBytes(StandardCharsets.UTF_8))) { reply(out, 401, "{\"error\":\"wrong code\"}", null); return; }
                Object o = Json.parse(new String(body, StandardCharsets.UTF_8)); if (!(o instanceof Map)) { reply(out, 400, "{\"error\":\"bad\"}", null); return; }
                String dev = Json.str(o, "dev"); if (dev.isEmpty()) dev = "pc";
                long since = (long) Json.num(o, 0, "since");
                Store st = Store.get(app);
                List<Object> plays = Json.list(o, "plays"); List<Object> del = Json.list(o, "del");
                int added = plays.isEmpty() ? 0 : st.addMany(plays, dev); int removed = del.isEmpty() ? 0 : st.delete(del);
                String back = st.since(since, dev, 3000); long seq = st.maxSeq();
                int sent = Json.list(Json.parse(back)).size();
                String res = "{\"ok\":1,\"seq\":" + seq + ",\"added\":" + added + ",\"more\":" + (sent >= 3000) + ",\"name\":" + Json.quote(Build.MANUFACTURER + " " + Build.MODEL) + ",\"plays\":" + back + "}";
                P.put("syncLast", System.currentTimeMillis()); P.put("syncDev", Json.str(o, "name")); P.put("syncGot", P.i("syncGot") + added); P.put("syncSent", P.i("syncSent") + sent);
                reply(out, 200, res, code);
                if (added > 0 || removed > 0) { Main.event("reload", "{}"); Widgets.changed(app); }
                Main.event("sync", info());
                return;
            }
            reply(out, 404, "{\"error\":\"not found\"}", null);
        } catch (Throwable e) { Log.w("sync: " + e); }
    }
    private static void reply(OutputStream out, int code, String json, String signWith) throws Exception {
        byte[] b = json.getBytes(StandardCharsets.UTF_8);
        String head = "HTTP/1.1 " + code + (code == 200 ? " OK" : " Error") + "\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: " + b.length + "\r\nConnection: close\r\n"
                + (signWith != null ? "X-LS-Sig: " + sign(signWith, b) + "\r\n" : "") + "\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8)); out.write(b); out.flush();
    }
    private static String readLine(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream(); int c;
        while ((c = in.read()) >= 0) { if (c == '\n') break; if (c != '\r') b.write(c); if (b.size() > 8192) return null; }
        if (c < 0 && b.size() == 0) return null;
        return b.toString("UTF-8");
    }
}
