package com.liquid.stats;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.util.LruCache;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PipedInputStream;
import java.io.PipedOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** The app: the liquid glass pages (assets/ui, a web page) in a WebView, talking to the phone through window.LN. */
public class Main extends Activity {
    static final String HOST = "ls.app", BASE = "https://" + HOST + "/";
    static volatile Main live; private static volatile boolean shown;
    final Handler h = new Handler(Looper.getMainLooper());
    private WebView web;
    private final LruCache<String, byte[]> icons = new LruCache<>(200);
    private volatile File updateApk; private volatile Parse.Update update;
    private String insets = "{\"top\":24,\"bottom\":16}";
    private final List<File> picked = new ArrayList<>(); private byte[] pendingSave; private String pendingName; private volatile String pendingArt;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        P.init(this); live = this;
        Keep.start(this);   // the tracking note is always on
        new Thread(() -> {   // after an update: its APK files go, and the "update ready" note too
            Remote.cleanInstalled(this);
            try { ((android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(42); } catch (Throwable ignored) { }
        }, "clean").start();
        getWindow().setStatusBarColor(0xFF000000); getWindow().setNavigationBarColor(0xFF000000);
        web = new WebView(this);
        web.setBackgroundColor(0xFF000000);
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true); ws.setDomStorageEnabled(true); ws.setAllowFileAccess(false); ws.setAllowContentAccess(false);
        ws.setTextZoom(100); ws.setMediaPlaybackRequiresUserGesture(true);
        web.setVerticalScrollBarEnabled(false); web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new Bridge(), "LN");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return serve(r.getUrl()); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl(); if (HOST.equals(u.getHost())) return false;
                open(new Intent(Intent.ACTION_VIEW, u)); return true;
            }
        });
        web.setOnApplyWindowInsetsListener((v, ins) -> {
            int t, bt;
            if (Build.VERSION.SDK_INT >= 30) { android.graphics.Insets i = ins.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()); t = i.top; bt = i.bottom; }
            else { t = ins.getSystemWindowInsetTop(); bt = ins.getSystemWindowInsetBottom(); }
            float d = getResources().getDisplayMetrics().density; insets = "{\"top\":" + Math.round(t / d) + ",\"bottom\":" + Math.round(bt / d) + "}";
            send("insets", insets);
            return ins;
        });
        setContentView(web);
        web.loadUrl(BASE + "ui/index.html");
        if ("update".equals(getIntent().getStringExtra("page"))) h.postDelayed(() -> checkUpdate(true), 1500);
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); if ("update".equals(i.getStringExtra("page"))) checkUpdate(true); }
    @Override protected void onResume() { super.onResume(); shown = true; live = this; Watch.rebind(this);
        if (update != null && Remote.installedCode(this) >= update.code) { update = null; updateApk = null; }   // back from the installer with the new version
        send("resume", "{}"); }
    @Override protected void onPause() { shown = false; super.onPause(); }
    @Override protected void onDestroy() { if (live == this) live = null; if (web != null) { web.removeJavascriptInterface("LN"); web.destroy(); } super.onDestroy(); }
    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("window.lnBack?String(window.lnBack()):'false'", v -> { if (!"\"true\"".equals(v) && !"true".equals(v)) finish(); });
    }

    static boolean visible() { return shown && live != null; }
    /** an event for the page from anywhere (the tracker, the sync, the details lookup) */
    static void event(String name, String json) { Main m = live; if (m != null) m.send(name, json); }
    void send(final String name, final String json) {
        h.post(() -> { if (web != null) web.evaluateJavascript("window.lnEvent&&window.lnEvent(" + Json.quote(name) + "," + (json == null ? "null" : json) + ")", null); });
    }
    void toast(String s) { send("toast", Json.quote(s)); }
    void open(Intent i) { h.post(() -> { try { startActivity(i); } catch (Throwable e) { toast("Could not open that screen on this phone"); } }); }
    boolean tryOpen(Intent i) { try { startActivity(i); return true; } catch (Throwable e) { return false; } }

    // ---------------- the app's own files for the page ----------------
    private WebResourceResponse serve(Uri u) {
        if (!HOST.equals(u.getHost())) return null;
        String p = u.getPath() == null ? "" : u.getPath();
        try {
            if (p.startsWith("/ui/")) { String f = p.substring(4); if (f.isEmpty() || f.contains("..")) f = "index.html"; return res(mime(f), getAssets().open("ui/" + f)); }
            if (p.equals("/db/dump")) {   // the whole history, streamed while it is read from the database
                final long since = parseLong(u.getQueryParameter("since"));
                final PipedInputStream in = new PipedInputStream(1 << 16); final PipedOutputStream out = new PipedOutputStream(in);
                new Thread(() -> { try (OutputStream o = out) { Store.get(this).dump(o, since); } catch (Throwable e) { Log.w("dump: " + e); } }, "dump").start();
                return res("application/json", in);
            }
            if (p.startsWith("/art/")) { File f = Art.any(this, p.substring(5)); if (f != null) return res(photoType(f), new FileInputStream(f)); }
            if (p.startsWith("/icon/")) {
                String pkg = Uri.decode(p.substring(6)); byte[] png = icons.get(pkg);
                if (png == null) { Bitmap bm = icon(getPackageManager().getApplicationIcon(pkg)); ByteArrayOutputStream o = new ByteArrayOutputStream(); bm.compress(Bitmap.CompressFormat.PNG, 100, o); png = o.toByteArray(); icons.put(pkg, png); }
                return res("image/png", new ByteArrayInputStream(png));
            }
            if (p.startsWith("/pic/")) { File f = Remote.cached(this, p.substring(5)); if (f != null) return res(mime(f.getName()), new FileInputStream(f)); }
            if (p.startsWith("/picked/")) { int i = Integer.parseInt(p.substring(8)); if (i >= 0 && i < picked.size()) return res("application/octet-stream", new FileInputStream(picked.get(i))); }
            if (p.equals("/photo.png")) { File f = new File(getFilesDir(), "photo.png"); if (f.exists()) return res(photoType(f), new FileInputStream(f)); }
            if (p.equals("/meta/all")) return res("application/json", new ByteArrayInputStream(Store.get(this).allMeta().getBytes(StandardCharsets.UTF_8)));
        } catch (Throwable ignored) { }
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
    }
    private static long parseLong(String s) { try { return s == null ? 0 : Long.parseLong(s); } catch (Exception e) { return 0; } }
    private static WebResourceResponse res(String mime, InputStream in) {
        Map<String, String> hd = new HashMap<>(); hd.put("Cache-Control", "no-cache"); hd.put("Access-Control-Allow-Origin", BASE.substring(0, BASE.length() - 1));
        return new WebResourceResponse(mime, mime.startsWith("text") || mime.contains("javascript") || mime.contains("json") ? "UTF-8" : null, 200, "OK", hd, in);
    }
    private static String mime(String f) {
        String e = f.contains(".") ? f.substring(f.lastIndexOf('.') + 1).toLowerCase(Locale.US) : "";
        switch (e) { case "html": return "text/html"; case "css": return "text/css"; case "js": case "mjs": return "application/javascript"; case "json": return "application/json"; case "gif": return "image/gif"; case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg"; case "webp": return "image/webp"; case "svg": return "image/svg+xml"; default: return "application/octet-stream"; }
    }
    private static Bitmap icon(android.graphics.drawable.Drawable d) {
        Bitmap b = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888); android.graphics.Canvas c = new android.graphics.Canvas(b); d.setBounds(0, 0, 96, 96); d.draw(c); return b;
    }

    // ---------------- state for the page ----------------
    boolean has(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }
    /** Android 13+: "Allow restricted settings" (an app installed from a file is locked out of Notification access until it is) */
    String restricted() {
        if (Build.VERSION.SDK_INT < 33) return "allowed";
        try {
            android.app.AppOpsManager am = (android.app.AppOpsManager) getSystemService(APP_OPS_SERVICE);
            int mode = am.unsafeCheckOpNoThrow("android:access_restricted_settings", android.os.Process.myUid(), getPackageName());
            return mode == android.app.AppOpsManager.MODE_ALLOWED ? "allowed" : mode == android.app.AppOpsManager.MODE_ERRORED ? "restricted" : "unknown";
        } catch (Throwable e) { return "unknown"; }
    }
    String status() {
        StringBuilder s = new StringBuilder("{");
        kv(s, "access", Access.enabled(this)); kv(s, "listener", Watch.access(this)); kv(s, "running", Hub.running());
        kv(s, "version", BuildConfig.VERSION_NAME); kv(s, "build", BuildConfig.VERSION_CODE); kv(s, "updCheck", Remote.lastCheck); kv(s, "updErr", Remote.lastErr); kv(s, "updAt", Remote.lastCheckAt); kv(s, "repo", BuildConfig.REPO); kv(s, "maker", Build.MANUFACTURER); kv(s, "model", Build.MODEL); kv(s, "sdk", Build.VERSION.SDK_INT);
        kv(s, "notif", Build.VERSION.SDK_INT < 33 || has(Manifest.permission.POST_NOTIFICATIONS));
        kv(s, "battery", ((PowerManager) getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName()));
        kv(s, "install", getPackageManager().canRequestPackageInstalls()); kv(s, "restricted", restricted());
        kv(s, "photo", new File(getFilesDir(), "photo.png").exists()); kv(s, "base", BASE); kv(s, "count", Store.get(this).count());
        kv(s, "backups", Build.VERSION.SDK_INT >= 29); kv(s, "autostart", autostart(false)); kv(s, "dev", P.s("devId"));
        s.append("\"pics\":{"); boolean first = true;
        for (String f : Remote.ALL) { if (Remote.cached(this, f) == null) continue; if (!first) s.append(','); first = false; s.append(Json.quote(f)).append(':').append(Remote.stamp(f)); }
        return s.append("}}").toString();
    }
    private static void kv(StringBuilder s, String k, Object v) { s.append(Json.quote(k)).append(':').append(v instanceof String ? Json.quote((String) v) : String.valueOf(v)).append(','); }

    // ---------------- actions from the page ----------------
    public final class Bridge {
        @JavascriptInterface public String get() { return P.allJson(); }
        @JavascriptInterface public void put(String k, String json) { P.putJson(k, json); Listener.refresh(); }
        @JavascriptInterface public String status() { return Main.this.status(); }
        @JavascriptInterface public String action(String name, String arg) { try { return act(name, arg == null ? "" : arg); } catch (Throwable e) { Log.w(name + ": " + e); return ""; } }
    }

    String act(String a, String arg) {
        switch (a) {
            case "ready":
                send("insets", insets);
                new Thread(() -> {   // your pictures from the repo, refreshed in the background
                    for (String f : Remote.ALL) Remote.fetch(this, f);
                    long st = Remote.stamp(Remote.POPUP);
                    if (st > P.l("seenPopup") && Remote.cached(this, Remote.POPUP) != null) send("popup", "{\"stamp\":" + st + ",\"message\":" + Json.quote(Remote.message(Remote.POPUP)) + "}");
                }).start();
                h.postDelayed(() -> checkUpdate(false), 3000);   // every start looks for a new version (it was once an hour)
                return "";
            case "now": return Hub.nowJson();
            case "tracker": return Hub.statusJson(this);
            case "open":
                switch (arg) {
                    case "access": open(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)); break;
                    case "listener":
                        if (Build.VERSION.SDK_INT >= 30) open(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, new ComponentName(this, Listener.class).flattenToString()));
                        else open(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)); break;
                    case "appinfo": open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); break;
                    case "battery": open(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); break;
                    case "batterylist": open(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); break;
                    case "autostart": h.post(() -> { if (!autostart(true)) open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); }); break;
                    case "notifications": open(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())); break;
                    case "install": open(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))); break;
                    case "downloads": open(new Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS)); break;
                    case "bgactivity": new Thread(this::openBackgroundActivity).start(); break;   // the phone's own page: Allow background activity + Allow auto launch (like Liquid Dark)
                }
                return "";
            case "finish": h.post(this::goHomeAndClose); return "";   // "Allow restricted settings" only shows when you open App info yourself
            case "guide": if (!arg.isEmpty()) h.postDelayed(() -> android.widget.Toast.makeText(this, arg, android.widget.Toast.LENGTH_LONG).show(), 700); return "";   // what to switch on, shown over Settings
            case "ask": if ("notif".equals(arg) && Build.VERSION.SDK_INT >= 33) h.post(() -> requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 11)); return "";
            case "pollPics": {   // every second while the app is open: a picture you upload shows right away, a new version is found right away
                if (update != null && updateApk == null && !downloading.get() && System.currentTimeMillis() - failedAt > 60000) update = null;   // a failed download is tried again a minute later (it used to wait for an app restart)
                if (!checking && update == null) { checking = true; new Thread(() -> {
                    Parse.Update u = Remote.checkUpdate(); checking = false; if (u == null) return; P.put("lastUpdateCheck", System.currentTimeMillis());
                    if (update != null && update.code == u.code) return;
                    update = u; send("update", "{\"name\":" + Json.quote(u.name) + ",\"notes\":" + Json.quote(u.notes) + "}"); download(u);
                }).start(); }
                new Thread(() -> {
                    List<String> ch = Remote.sync(this); if (ch.isEmpty()) return;
                    StringBuilder j = new StringBuilder("["); for (String f : ch) { if (j.length() > 1) j.append(','); j.append(Json.quote(f)); }
                    send("pics", j.append(']').toString());
                    long st = Remote.stamp(Remote.POPUP);
                    if (ch.contains(Remote.POPUP) && st > P.l("seenPopup") && Remote.cached(this, Remote.POPUP) != null) send("popup", "{\"stamp\":" + st + ",\"message\":" + Json.quote(Remote.message(Remote.POPUP)) + "}");
                }).start();
                return "";
            }
            case "checkUpdate": checkUpdate(true); return "";
            case "retryUpdate": if (update != null) download(update); return "";
            case "install": h.post(this::install); return "";
            case "installAuto": h.post(() -> { if (shown && updateApk != null && (Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls())) install(); }); return "";
            case "seenPopup": try { P.put("seenPopup", Long.parseLong(arg)); } catch (Exception ignored) { } return "";
            case "url": if (arg.startsWith("https://")) open(new Intent(Intent.ACTION_VIEW, Uri.parse(arg))); return "";

            // apps: which ones are tracked
            case "apps": new Thread(this::sendApps).start(); return "";
            case "setApp": {
                Object o = Json.parse(arg); String pkg = Json.str(o, "p"), mode = Json.str(o, "mode"); if (pkg.isEmpty()) return "";
                P.toggleSet("allow", pkg, "track".equals(mode)); P.toggleSet("block", pkg, "block".equals(mode)); Listener.refresh();
                return String.valueOf(Rules.decide(pkg, P.set("allow"), P.set("block"), P.b("trackUnknown")));
            }

            // the history
            case "importRows": { Object o = Json.parse(arg); List<Object> rows = Json.list(o, "rows"); int n = Store.get(this).addMany(rows, Json.str(o, "dev")); Widgets.changed(this); return String.valueOf(n); }
            case "editPlay": { Object o = Json.parse(arg); boolean ok = o instanceof Map && Store.get(this).edit(Json.str(o, "id"), (Map<?, ?>) o); return ok ? "1" : "0"; }
            case "deletePlays": { int n = Store.get(this).delete(Json.list(Json.parse(arg))); Widgets.changed(this); return String.valueOf(n); }
            case "deleteAll": Store.get(this).deleteAll(); P.put("open", "[]"); Widgets.changed(this); return "";
            case "pickFiles": h.post(() -> { try { startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), 21); } catch (Throwable e) { toast("No file picker on this phone"); } }); return "";
            case "saveFile": {   // {name, mime, text | b64}: you choose where it goes
                Object o = Json.parse(arg); pendingName = Json.str(o, "name"); String t = Json.str(o, "text"), b64 = Json.str(o, "b64");
                pendingSave = !b64.isEmpty() ? Base64.decode(b64, Base64.DEFAULT) : t.getBytes(StandardCharsets.UTF_8);
                final String mime = Json.str(o, "mime").isEmpty() ? "application/octet-stream" : Json.str(o, "mime");
                h.post(() -> { try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, pendingName), 22); } catch (Throwable e) { toast("No file saver on this phone"); } });
                return "";
            }
            case "shareImage": {   // {name, b64}: a picture (Wrapped, a stats card) saved to Pictures/Liquid Stats and shared
                if (Build.VERSION.SDK_INT < 29) { toast("Needs Android 10 or newer"); return ""; }
                Object o = Json.parse(arg); final byte[] png = Base64.decode(Json.str(o, "b64"), Base64.DEFAULT); final String name = Json.str(o, "name");
                new Thread(() -> {
                    try {
                        android.content.ContentValues v = new android.content.ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, "image/png"); v.put(MediaStore.MediaColumns.RELATIVE_PATH, "Pictures/Liquid Stats/");
                        Uri u = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v); if (u == null) throw new Exception("no space");
                        try (OutputStream out = getContentResolver().openOutputStream(u)) { out.write(png); }
                        if (Json.str(o, "share").equals("1")) open(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Share"));
                        else toast("Saved to Pictures › Liquid Stats");
                    } catch (Throwable e) { toast("Could not save the picture"); }
                }).start();
                return "";
            }
            case "backupNow": new Thread(() -> { String n = Backup.run(this); if (n != null) { P.put("lastBackup", System.currentTimeMillis()); toast("Saved " + n + " in Downloads › Liquid Stats"); send("resume", "{}"); } else toast("Could not write the backup"); }).start(); return "";

            // details from the internet
            case "artistPics": {   // the artists that have a picture you chose
                StringBuilder j = new StringBuilder("["); File[] fs = Art.dir(this).listFiles();
                if (fs != null) for (File f : fs) { String n = f.getName(); if (!n.endsWith(".me") || f.length() == 0) continue; if (j.length() > 1) j.append(','); j.append(Json.quote(n.substring(0, n.length() - 3))); }
                return j.append(']').toString();
            }
            case "artistPic": {   // {key, mode: image | song | remove}: your photo or GIF, or the cover inside a song file you pick
                Object o = Json.parse(arg); final String key = Json.str(o, "key"), mode = Json.str(o, "mode");
                if (!Art.okKey(key)) return "";
                if ("remove".equals(mode)) { Art.mine(this, key).delete(); send("artChanged", "{\"key\":" + Json.quote(key) + ",\"has\":false}"); return ""; }
                pendingArt = key;
                h.post(() -> { try {
                    if ("song".equals(mode)) startActivityForResult(Intent.createChooser(new Intent(Intent.ACTION_GET_CONTENT).setType("audio/*").addCategory(Intent.CATEGORY_OPENABLE), "A song with a cover"), 32);
                    else startActivityForResult(Intent.createChooser(new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE), "Artist picture or GIF"), 31);
                } catch (Throwable e) { toast("No app found to pick a file"); } });
                return "";
            }

            // you
            case "pickPhoto": h.post(() -> { try { startActivityForResult(Intent.createChooser(new Intent(Intent.ACTION_GET_CONTENT).setType("image/*"), "Your photo"), 12); } catch (Throwable e) { toast("No gallery app found"); } }); return "";
            case "removePhoto": new File(getFilesDir(), "photo.png").delete(); send("resume", "{}"); return "";

            // PC sync
            case "syncInfo": return Sync.info();
            case "syncNewCode": Sync.newCode(); return Sync.info();

            // settings
            case "copySettings": h.post(() -> ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Liquid Stats settings", P.export()))); return "";
            case "restore": { int n = P.restore(arg); Listener.refresh(); return String.valueOf(n); }
            case "reset": P.reset(arg.split(",")); Listener.refresh(); return "";
            case "log": return Log.all();
            case "buzz": buzz(arg); return "";   // haptics for the page (taps, switches, swipes): Settings › Haptics
            case "copy": { final String t = arg; h.post(() -> ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Liquid Stats", t))); return ""; }
        }
        return "";
    }

    /** apps that played something on this phone (tracked or not), plus the known music apps you have installed; d = how each one is decided now */
    private void sendApps() {
        String seen = Store.get(this).appsJson();
        PackageManager pm = getPackageManager(); Set<String> have = new HashSet<>(); StringBuilder inst = new StringBuilder("[");
        Set<String> allow = P.set("allow"), block = P.set("block"); boolean unk = P.b("trackUnknown");
        for (ResolveInfo ri : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) {
            String p = ri.activityInfo.packageName; if (!have.add(p) || p.equals(getPackageName())) continue;
            if (inst.length() > 1) inst.append(',');
            inst.append("{\"p\":").append(Json.quote(p)).append(",\"n\":").append(Json.quote(Rules.knownName(p).isEmpty() ? ri.loadLabel(pm).toString() : Rules.knownName(p)))
                .append(",\"music\":").append(Rules.knownMusic(p)).append(",\"video\":").append(Rules.knownBlocked(p)).append(",\"d\":").append(Rules.decide(p, allow, block, unk)).append('}');
        }
        StringBuilder sd = new StringBuilder("{");
        for (Object o : Json.list(Json.parse(seen))) { String p = Json.str(o, "p"); if (sd.length() > 1) sd.append(','); sd.append(Json.quote(p)).append(':').append(Rules.decide(p, allow, block, unk)); }
        send("apps", "{\"seen\":" + seen + ",\"installed\":" + inst.append(']') + ",\"decided\":" + sd.append('}') + ",\"unknown\":" + unk + "}");
    }

    /** the phone maker's own "auto-start" / "background" page (Xiaomi, OPPO, Realme, OnePlus, Vivo, Huawei, Samsung); false when there is none */
    boolean autostart(boolean go) {
        String[][] pages = {
            {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
            {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"}, {"com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"},
            {"com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity"}, {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
            {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"}, {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
            {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"}, {"com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"},
            {"com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"}, {"com.letv.android.letvsafe", "com.letv.android.letvsafe.AutobootManageActivity"},
            {"com.asus.mobilemanager", "com.asus.mobilemanager.MainActivity"}, {"com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"},
        };
        for (String[] pg : pages) {
            Intent i = new Intent().setComponent(new ComponentName(pg[0], pg[1])).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (getPackageManager().resolveActivity(i, 0) == null) continue;
            if (!go) return true;
            if (tryOpen(i)) return true;
        }
        return false;
    }

    // ---------------- updates: found, downloaded by itself, then OK ----------------
    private volatile boolean checking; private volatile long failedAt;
    void checkUpdate(final boolean user) {
        if (checking) return; checking = true;
        new Thread(() -> {
            Parse.Update u = Remote.checkUpdate(); P.put("lastUpdateCheck", System.currentTimeMillis()); checking = false;
            if (u == null) { if (user) send("noUpdate", "{}"); return; }
            update = u; send("update", "{\"name\":" + Json.quote(u.name) + ",\"notes\":" + Json.quote(u.notes) + "}");
            download(u);
        }).start();
    }
    /** one download at a time (the check every second, the hourly check and OK must never start several at once: they broke each other's file in Liquid Notch) */
    private final java.util.concurrent.atomic.AtomicBoolean downloading = new java.util.concurrent.atomic.AtomicBoolean();
    private void download(final Parse.Update u) {
        if (updateApk != null && update != null && update.code == u.code) { send("updateReady", "{}"); return; }
        if (!downloading.compareAndSet(false, true)) return;
        new Thread(() -> {
            try {
                final int[] last = {-1};
                File f = Remote.downloadApk(this, u, (done, total) -> { if (total > 0) { int pc = (int) Math.min(99, done * 100 / total); if (pc != last[0]) { last[0] = pc; send("updateProgress", String.valueOf(pc)); } } });
                updateApk = f; if (f == null) failedAt = System.currentTimeMillis(); send(f == null ? "updateFailed" : "updateReady", f == null ? "{\"why\":" + Json.quote(Remote.lastErr) + "}" : "{}");
            } catch (Throwable e) { updateApk = null; failedAt = System.currentTimeMillis(); send("updateFailed", "{}"); }
            finally { downloading.set(false); }
        }, "update").start();
    }
    /** OK: every check again, then Android's own installer screen (like Liquid Dark). Your history and settings stay. */
    private volatile boolean installing;
    private void install() {
        if (update == null) return;
        if (updateApk == null) { download(update); return; }
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) { toast("Allow Liquid Stats to install updates, then tap OK again"); open(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))); return; }
        if (installing) return; installing = true;
        final File f = updateApk; final Parse.Update u = update;
        new Thread(() -> {
            String err = Remote.verify(this, f, u);
            h.post(() -> {
                installing = false;
                if (err != null) { updateApk = null; f.delete(); toast("Downloading the update again (" + err + ")"); send("updateProgress", "0"); download(u); return; }
                try { Remote.install(this, f); } catch (Throwable e) { toast("Could not open the installer: " + e.getMessage()); send("updateReady", "{}"); }
            });
        }, "verify").start();
    }

    private static byte[] readAll(InputStream in, int max) throws java.io.IOException {
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); byte[] b = new byte[16384]; int n;
        while ((n = in.read(b)) > 0) { o.write(b, 0, n); if (o.size() > max) throw new java.io.IOException("too big"); }
        return o.toByteArray();
    }
    /** a moving picture: a GIF, or a WebP with an animation chunk */
    static boolean moving(byte[] b) {
        if (b == null || b.length < 16) return false;
        if (b[0] == 'G' && b[1] == 'I' && b[2] == 'F' && b[3] == '8') return true;
        if (b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') { for (int i = 12; i < Math.min(b.length - 4, 64); i++) if (b[i] == 'A' && b[i + 1] == 'N' && b[i + 2] == 'I' && b[i + 3] == 'M') return true; }
        return false;
    }
    private static String photoType(File f) {
        byte[] h = new byte[16]; try (InputStream in = new java.io.FileInputStream(f)) { if (in.read(h) < 12) return "image/png"; } catch (Throwable e) { return "image/png"; }
        if (h[0] == 'G' && h[1] == 'I' && h[2] == 'F') return "image/gif";
        if (h[0] == 'R' && h[1] == 'I' && h[2] == 'F' && h[3] == 'F') return "image/webp";
        if ((h[0] & 0xff) == 0xFF && (h[1] & 0xff) == 0xD8) return "image/jpeg";
        return "image/png";
    }

    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) { super.onRequestPermissionsResult(code, p, r); send("resume", "{}"); }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == 12 && res == RESULT_OK && data != null && data.getData() != null) {
            try (InputStream in = getContentResolver().openInputStream(data.getData())) {
                byte[] raw = readAll(in, 12 << 20);
                if (moving(raw)) {   // a GIF (or a moving WebP) is kept as it is, so it keeps moving; the page shows it round and cropped to fit
                    try (FileOutputStream o = new FileOutputStream(new File(getFilesDir(), "photo.png"))) { o.write(raw); }
                    toast("GIF saved ♡"); send("resume", "{}"); return;
                }
                Bitmap b = BitmapFactory.decodeByteArray(raw, 0, raw.length); if (b == null) throw new Exception("not a picture");
                int s = Math.min(b.getWidth(), b.getHeight()); Bitmap sq = Bitmap.createBitmap(b, (b.getWidth() - s) / 2, (b.getHeight() - s) / 2, s, s);
                try (FileOutputStream o = new FileOutputStream(new File(getFilesDir(), "photo.png"))) { Bitmap.createScaledBitmap(sq, 384, 384, true).compress(Bitmap.CompressFormat.PNG, 100, o); }
                toast("Photo saved ♡");
            } catch (Throwable e) { toast("Could not use that picture (GIFs up to 12 MB)"); }
        }
        if ((req == 31 || req == 32) && pendingArt != null) {   // an artist picture: a photo / GIF (31) or the cover inside a song file (32)
            final String key = pendingArt; pendingArt = null;
            if (res != RESULT_OK || data == null || data.getData() == null) return;
            final Uri u = data.getData();
            new Thread(() -> {
                try {
                    byte[] b;
                    if (req == 32) {
                        android.media.MediaMetadataRetriever mr = new android.media.MediaMetadataRetriever();
                        try { mr.setDataSource(this, u); b = mr.getEmbeddedPicture(); } finally { try { mr.release(); } catch (Throwable ignored) { } }
                        if (b == null || b.length == 0) { toast("That song has no cover inside. Pick another one, or a photo."); return; }
                    } else { try (InputStream in = getContentResolver().openInputStream(u)) { b = readAll(in, 12 << 20); } }
                    if (!moving(b)) {   // a still picture: made square-ish and at most 768 px, so it stays small
                        Bitmap bm = BitmapFactory.decodeByteArray(b, 0, b.length); if (bm == null) throw new Exception("not a picture");
                        float k = Math.min(1f, 768f / Math.max(bm.getWidth(), bm.getHeight()));
                        Bitmap sc = k < 1f ? Bitmap.createScaledBitmap(bm, Math.max(1, Math.round(bm.getWidth() * k)), Math.max(1, Math.round(bm.getHeight() * k)), true) : bm;
                        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); sc.compress(Bitmap.CompressFormat.JPEG, 90, o); b = o.toByteArray();
                    }
                    File f = Art.mine(this, key), tmp = new File(f.getPath() + ".tmp");
                    try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(b); }
                    if (!tmp.renameTo(f)) { f.delete(); if (!tmp.renameTo(f)) throw new Exception("could not save"); }
                    send("artChanged", "{\"key\":" + Json.quote(key) + ",\"has\":true}");
                } catch (Throwable e) { toast("Could not use that file (pictures and GIFs up to 12 MB)"); }
            }, "artist-pic").start();
            return;
        }
        if (req == 21) {   // files to import: copied here, then the page reads them from /picked/N
            if (res != RESULT_OK || data == null) { send("picked", "[]"); return; }
            final List<Uri> uris = new ArrayList<>();
            if (data.getClipData() != null) for (int i = 0; i < data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri());
            else if (data.getData() != null) uris.add(data.getData());
            new Thread(() -> {
                File dir = new File(getCacheDir(), "picked"); File[] old = dir.listFiles(); if (old != null) for (File f : old) f.delete(); dir.mkdirs();
                picked.clear(); StringBuilder j = new StringBuilder("[");
                for (Uri u : uris) {
                    String name = "file"; long size = 0;
                    try (android.database.Cursor c = getContentResolver().query(u, null, null, null, null)) { if (c != null && c.moveToFirst()) { int ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (ni >= 0) name = c.getString(ni); } } catch (Throwable ignored) { }
                    File f = new File(dir, picked.size() + ".bin");
                    try (InputStream in = getContentResolver().openInputStream(u); FileOutputStream o = new FileOutputStream(f)) { byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) { o.write(b, 0, n); size += n; } } catch (Throwable e) { continue; }
                    if (j.length() > 1) j.append(',');
                    j.append("{\"i\":").append(picked.size()).append(",\"name\":").append(Json.quote(name)).append(",\"size\":").append(size).append('}'); picked.add(f);
                }
                send("picked", j.append(']').toString());
            }).start();
            return;
        }
        if (req == 22) {
            if (res == RESULT_OK && data != null && data.getData() != null && pendingSave != null) {
                final byte[] b = pendingSave; final Uri u = data.getData();
                new Thread(() -> { try (OutputStream o = getContentResolver().openOutputStream(u, "wt")) { o.write(b); toast("Saved ♡"); } catch (Throwable e) { toast("Could not save the file"); } }).start();
            }
            pendingSave = null; return;
        }
        send("resume", "{}");
    }

    private void openBackgroundActivity() {
        String pkg = getPackageName(); Uri u = Uri.parse("package:" + pkg); String via = "";
        if (oplusFamily()) { if (openOplusPage(pkg)) via = "oplus"; else if (tryStart(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, u))) via = "app-info"; }
        if (via.isEmpty()) {
            if (tryStart(new Intent("android.settings.VIEW_ADVANCED_POWER_USAGE_DETAIL", u))) via = "battery-usage";
            else if (openOemPage(pkg)) via = "oem";
            else { android.content.ComponentName f = null; try { f = powerPageScan(); } catch (Throwable ignored) { } if (f != null && bgStart(f, pkg)) via = "scan"; }
            if (via.isEmpty()) { Intent mi = new Intent(); mi.setClassName("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"); mi.putExtra("package_name", pkg); mi.putExtra("package_label", "Liquid Stats"); if (tryStart(mi)) via = "miui"; }
            if (via.isEmpty() && tryStart(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, u))) via = "app-info";
        }
        if ("app-info".equals(via)) h.post(() -> android.widget.Toast.makeText(this, "Tap Battery usage, then turn on Allow background activity and Allow auto launch.", android.widget.Toast.LENGTH_LONG).show());
        if (via.isEmpty()) toast("Could not open that screen on this phone");
    }
    private boolean tryStart(Intent i) { try { i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(i); return true; } catch (Throwable e) { return false; } }
    private static boolean oplusFamily() { String m = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase(Locale.ROOT); return m.contains("oneplus") || m.contains("oppo") || m.contains("realme"); }
    private boolean bgStart(android.content.ComponentName c, String pkg) {
        Intent i = new Intent(); i.setComponent(c); i.setData(Uri.parse("package:" + pkg));
        i.putExtra("package_name", pkg); i.putExtra("packageName", pkg); i.putExtra("pkg_name", pkg); i.putExtra("android.intent.extra.PACKAGE_NAME", pkg);
        return tryStart(i);
    }
    private volatile android.content.ComponentName oplusCache;
    private boolean openOplusPage(String pkg) {
        if (oplusCache != null && bgStart(oplusCache, pkg)) return true;
        String[][] known = {{"com.oplus.battery", "com.oplus.powermanager.fuelgaue.PowerControlActivity"}, {"com.oplus.battery", "com.oplus.powermanager.fuelgaue.PowerConsumptionActivity"}, {"com.coloros.oppoguardelf", "com.coloros.powermanager.fuelgaue.PowerConsumptionActivity"}};
        for (String[] k : known) { android.content.ComponentName c = new android.content.ComponentName(k[0], k[1]); if (bgStart(c, pkg)) { oplusCache = c; return true; } }
        android.content.ComponentName f = null; try { f = powerPageScan(); } catch (Throwable ignored) { }
        if (f != null && bgStart(f, pkg)) { oplusCache = f; return true; }
        return false;
    }
    /** an exported page of a pre-installed battery / power app that looks like the per-app power page ("power consumption", then "app battery detail") */
    @SuppressWarnings("deprecation")
    private android.content.ComponentName powerPageScan() {
        PackageManager pm = getPackageManager(); android.content.ComponentName best = null; int bestRank = 99;
        for (android.content.pm.PackageInfo pi : pm.getInstalledPackages(PackageManager.GET_ACTIVITIES)) {
            if (pi.activities == null || pi.applicationInfo == null || (pi.applicationInfo.flags & android.content.pm.ApplicationInfo.FLAG_SYSTEM) == 0) continue;
            String pk = pi.packageName.toLowerCase(Locale.ROOT);
            if (pk.startsWith("com.android.settings") || pk.startsWith("com.google.android.settings")) continue;
            if (!(pk.contains("battery") || pk.contains("power") || pk.contains("oppoguard") || pk.contains("oplus") || pk.contains("coloros") || pk.contains("oneplus") || pk.contains("settings"))) continue;
            for (android.content.pm.ActivityInfo ai : pi.activities) {
                if (ai.name == null || !ai.exported || !ai.enabled) continue;
                String n = ai.name.toLowerCase(Locale.ROOT); if (n.contains("advancedpowerusage")) continue;
                int r = (n.contains("powerconsumption") || n.endsWith("powercontrolactivity")) ? 0 : (n.contains("appbatterydetail") || n.contains("appbatteryusage") || n.contains("appbatterymanage")) ? 1
                        : (n.contains("batterydetail") || n.contains("powerdetail") || n.contains("powerusagedetail") || (n.contains("fuelgaue") && n.contains("detail"))) ? 2 : -1;
                if (r >= 0 && r < bestRank) { bestRank = r; best = new android.content.ComponentName(ai.packageName, ai.name); }
            }
        }
        return best;
    }
    /** the phone maker's page with the background / auto-start switch (Vivo, Samsung, Huawei, Xiaomi, Asus, Tecno) */
    private boolean openOemPage(String pkg) {
        String m = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase(Locale.ROOT); java.util.List<String[]> c = new java.util.ArrayList<>();
        if (m.contains("oppo") || m.contains("realme") || m.contains("oneplus")) { c.add(new String[]{"com.oplus.battery", "com.oplus.powermanager.fuelgaue.PowerUsageModelActivity"}); c.add(new String[]{"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"}); }
        if (m.contains("vivo") || m.contains("iqoo")) { c.add(new String[]{"com.vivo.abe", "com.vivo.applicationbehaviorengine.ui.ExcessivePowerManagerActivity"}); c.add(new String[]{"com.iqoo.powersaving", "com.iqoo.powersaving.PowerSavingManagerActivity"}); c.add(new String[]{"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"}); }
        if (m.contains("samsung")) { c.add(new String[]{"com.samsung.android.lool", "com.samsung.android.sm.battery.ui.usage.CheckableAppListActivity"}); c.add(new String[]{"com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity"}); }
        if (m.contains("huawei") || m.contains("honor")) { c.add(new String[]{"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"}); c.add(new String[]{"com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"}); }
        if (m.contains("xiaomi") || m.contains("redmi") || m.contains("poco")) c.add(new String[]{"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"});
        if (m.contains("asus")) c.add(new String[]{"com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity"});
        if (m.contains("tecno") || m.contains("infinix") || m.contains("itel")) c.add(new String[]{"com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"});
        for (String[] x : c) { Intent i = new Intent(); i.setClassName(x[0], x[1]); i.putExtra("package_name", pkg); i.putExtra("packageName", pkg); if (tryStart(i)) return true; }
        return false;
    }

    // Restricted settings step 2 ("OK"): show the HOME SCREEN first, then close. Closing alone makes Android show the previous app (e.g. YouTube) instead of home.
    void goHomeAndClose() {
        try {
            Intent home = new Intent(Intent.ACTION_MAIN);
            home.addCategory(Intent.CATEGORY_HOME);
            home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(home);
        } catch (Throwable ignored) { }
        try { finishAndRemoveTask(); } catch (Throwable t) { try { moveTaskToBack(true); } catch (Throwable ignored) { } }
    }
    /** a small vibration from the vibrator itself (felt even with the phone's touch vibration off). "tick", "tap", "ok", "no" */
    private void buzz(String kind) {
        if (!P.b("haptic")) return;
        try {
            android.os.Vibrator v = (android.os.Vibrator) getSystemService(VIBRATOR_SERVICE); if (v == null || !v.hasVibrator()) return;
            int st = P.i("hapticStrength"); int amp = st == 0 ? 110 : st == 2 ? 255 : 180;
            long ms = "tick".equals(kind) ? 8 : "ok".equals(kind) ? 22 : "no".equals(kind) ? 34 : 14;
            if (Build.VERSION.SDK_INT >= 29 && st < 2 && ("tick".equals(kind) || "tap".equals(kind))) v.vibrate(android.os.VibrationEffect.createPredefined("tick".equals(kind) ? android.os.VibrationEffect.EFFECT_TICK : android.os.VibrationEffect.EFFECT_CLICK));
            else v.vibrate(android.os.VibrationEffect.createOneShot(ms, v.hasAmplitudeControl() ? amp : android.os.VibrationEffect.DEFAULT_AMPLITUDE));
        } catch (Throwable ignored) { }
    }
}
