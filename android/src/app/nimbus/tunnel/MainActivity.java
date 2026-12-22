package app.nimbus.tunnel;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.net.VpnService;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

public class MainActivity extends Activity implements Bus.Listener {
    private static final int REQ_VPN = 11;
    private WebView web;
    private Store store;
    private boolean ready = false;
    private String pendingImport = null;
    private float density = 1f;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        store = new Store(this);
        density = getResources().getDisplayMetrics().density;
        Window w = getWindow();
        w.setStatusBarColor(0x00000000);
        w.setNavigationBarColor(0x00000000);
        if (Build.VERSION.SDK_INT >= 30) w.setDecorFitsSystemWindows(false);
        else w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);

        web = new WebView(this);
        web.setBackgroundColor(0xFF050B1A);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setTextZoom(100);
        ws.setMediaPlaybackRequiresUserGesture(true);
        web.addJavascriptInterface(new Bridge(), "NimbusNative");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("https".equals(u.getScheme())) { startActivity(new Intent(Intent.ACTION_VIEW, u)); return true; }
                return false;
            }
            @Override public void onPageFinished(WebView v, String url) {
                ready = true;
                pushInsets();
                emit(Bus.snapshot());
                if (pendingImport != null) { emitImport(pendingImport); pendingImport = null; }
            }
        });
        web.setOnApplyWindowInsetsListener((v, insets) -> { lastInsets = insets; pushInsets(); return insets; });
        setContentView(web);
        web.loadUrl("file:///android_asset/ui/index.html");
        handleIntent(getIntent());
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 3);
    }

    private WindowInsets lastInsets;

    private void pushInsets() {
        if (!ready || lastInsets == null) return;
        int top, bottom;
        if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets i = lastInsets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            top = i.top; bottom = i.bottom;
        } else { top = lastInsets.getSystemWindowInsetTop(); bottom = lastInsets.getSystemWindowInsetBottom(); }
        js("window.NimbusUI&&NimbusUI.insets(" + Math.round(top / density) + "," + Math.round(bottom / density) + ")");
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); handleIntent(i); }

    private void handleIntent(Intent i) {
        if (i == null) return;
        String data = null;
        if (Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null) {
            Uri u = i.getData();
            if ("nimbus".equals(u.getScheme())) data = u.getQueryParameter("url") != null ? u.getQueryParameter("url") : u.toString();
            else if ("content".equals(u.getScheme())) {
                try (InputStream in = getContentResolver().openInputStream(u)) { data = readAll(in, 65536); } catch (Exception ignored) { }
            }
        } else if (Intent.ACTION_SEND.equals(i.getAction())) {
            data = i.getStringExtra(Intent.EXTRA_TEXT);
        }
        if (data != null) { if (ready) emitImport(data); else pendingImport = data; }
    }

    private void emitImport(String data) {
        try { emit(new JSONObject().put("t", "import").put("data", data)); } catch (Exception ignored) { }
    }

    @Override protected void onResume() { super.onResume(); Bus.add(this); if (ready) emit(Bus.snapshot()); }
    @Override protected void onPause() { Bus.remove(this); super.onPause(); }

    @Override public void onEvent(JSONObject ev) { emit(ev); }

    @Override public void onBackPressed() {
        js("window.NimbusUI&&NimbusUI.back()?0:NimbusNative.exit()");
    }

    private void emit(JSONObject ev) { js("window.NimbusUI&&NimbusUI.event(" + ev.toString() + ")"); }

    private void js(String code) { runOnUiThread(() -> { if (web != null) web.evaluateJavascript(code, null); }); }

    private void reply(String cb, Object value) {
        String v = value == null ? "null" : (value instanceof String ? JSONObject.quote((String) value) : value.toString());
        js("window.NimbusUI&&NimbusUI.reply(" + JSONObject.quote(cb) + "," + v + ")");
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_VPN) {
            if (res == RESULT_OK) NimbusVpnService.start(this);
            else { Bus.state = "disconnected"; Bus.message = "VPN permission denied"; emit(Bus.snapshot()); }
        }
    }

    static String readAll(InputStream in, int max) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] b = new byte[8192];
        int n;
        while ((n = in.read(b)) > 0 && bo.size() < max) bo.write(b, 0, n);
        return bo.toString("UTF-8");
    }

    // ───────── JS bridge ─────────

    final class Bridge {
        @JavascriptInterface public String state() { return Bus.snapshot().toString(); }

        @JavascriptInterface public void connect() {
            runOnUiThread(() -> {
                Intent p = VpnService.prepare(MainActivity.this);
                if (p != null) startActivityForResult(p, REQ_VPN);
                else NimbusVpnService.start(MainActivity.this);
            });
        }

        @JavascriptInterface public void disconnect() { NimbusVpnService.stop(MainActivity.this); }

        @JavascriptInterface public String profiles() { return store.profiles().toString(); }

        @JavascriptInterface public String selected() { return store.selectedId(); }

        @JavascriptInterface public void select(String id) {
            boolean was = "connected".equals(Bus.state) || "connecting".equals(Bus.state);
            store.select(id);
            if (was) NimbusVpnService.start(MainActivity.this); // reconnect to the new profile
        }

        @JavascriptInterface public void saveProfiles(String json) {
            try { store.saveProfiles(new JSONArray(json)); } catch (Exception ignored) { }
        }

        @JavascriptInterface public String settings() { return store.settings().toString(); }

        @JavascriptInterface public void saveSettings(String json) {
            try { store.saveSettings(new JSONObject(json)); } catch (Exception ignored) { }
        }

        @JavascriptInterface public String splitApps() { return new JSONArray(store.splitApps()).toString(); }

        @JavascriptInterface public void saveSplitApps(String json) {
            try {
                JSONArray a = new JSONArray(json);
                Set<String> s = new HashSet<>();
                for (int i = 0; i < a.length(); i++) s.add(a.getString(i));
                store.saveSplitApps(s);
            } catch (Exception ignored) { }
        }

        @JavascriptInterface public String totals() {
            try { return new JSONObject().put("total", store.totalBytes()).toString(); } catch (Exception e) { return "{}"; }
        }

        @JavascriptInterface public void resetTotals() { store.addBytes(-store.totalBytes()); getSharedPreferences("nimbus", MODE_PRIVATE).edit().putLong("total", 0).apply(); }

        /** Validates and normalises a profile (JSON text or config URL). Async: reply(cb, {ok, profile|error}). */
        @JavascriptInterface public void importProfile(String input, String cb) {
            new Thread(() -> {
                JSONObject out = new JSONObject();
                try {
                    String text = input.trim();
                    if (text.startsWith("nimbus://")) {
                        Uri u = Uri.parse(text);
                        if (u.getQueryParameter("url") != null) text = u.getQueryParameter("url");
                    }
                    if (text.startsWith("https://")) text = fetch(text);
                    JSONObject p = new JSONObject(text.trim());
                    String url = p.optString("url"), pub = p.optString("pub"), psk = p.optString("psk");
                    if (!url.startsWith("wss://") && !url.startsWith("ws://")) throw new Exception("bad_url");
                    if (!pub.matches("^04[0-9a-fA-F]{128}$")) throw new Exception("bad_key");
                    if (!psk.matches("^([0-9a-fA-F]{2}){8,}$")) throw new Exception("bad_psk");
                    JSONObject n = new JSONObject();
                    n.put("id", UUID.randomUUID().toString());
                    n.put("name", p.optString("name", "Nimbus").replaceAll("[^\\p{L}\\p{N} _-]", "").trim());
                    n.put("url", url); n.put("pub", pub.toLowerCase()); n.put("psk", psk.toLowerCase());
                    n.put("cleanIp", p.optString("cleanIp", "")); n.put("sni", p.optString("sni", ""));
                    n.put("added", System.currentTimeMillis());
                    out.put("ok", true).put("profile", n);
                } catch (Exception e) {
                    try { out.put("ok", false).put("error", e.getMessage() == null ? "invalid" : e.getMessage()); } catch (Exception ignored) { }
                }
                reply(cb, out);
            }).start();
        }

        @JavascriptInterface public void probe(String profileJson, String cb) { runCore("probe", profileJson, 25, cb); }

        @JavascriptInterface public void selftest(String profileJson, String cb) { runCore("selftest", profileJson, 40, cb); }

        @JavascriptInterface public void scan(String profileJson, String cb) { runCore("scan", profileJson, 120, cb); }

        private void runCore(String mode, String profileJson, long timeout, String cb) {
            try {
                JSONObject p = new JSONObject(profileJson);
                Core.oneShot(MainActivity.this, mode, p, store.settings(), timeout, o -> {
                    String t = o.optString("t");
                    if ("progress".equals(t)) emit(withCb(o, cb));
                    else if ("result".equals(t)) reply(cb, o);
                });
            } catch (Exception e) {
                reply(cb, "{\"ok\":false}");
            }
        }

        private JSONObject withCb(JSONObject o, String cb) { try { o.put("cb", cb); } catch (Exception ignored) { } return o; }

        @JavascriptInterface public void apps(String cb) {
            new Thread(() -> {
                PackageManager pm = getPackageManager();
                List<ApplicationInfo> list = pm.getInstalledApplications(0);
                List<JSONObject> out = new ArrayList<>();
                for (ApplicationInfo ai : list) {
                    if (ai.packageName.equals(getPackageName())) continue;
                    if (pm.getLaunchIntentForPackage(ai.packageName) == null) continue; // user-facing apps only
                    try {
                        out.add(new JSONObject().put("pkg", ai.packageName).put("name", String.valueOf(pm.getApplicationLabel(ai)))
                                .put("system", (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0));
                    } catch (Exception ignored) { }
                }
                Collections.sort(out, (a, b) -> a.optString("name").compareToIgnoreCase(b.optString("name")));
                reply(cb, new JSONArray(out));
            }).start();
        }

        @JavascriptInterface public void appIcon(String pkg, String cb) {
            new Thread(() -> {
                try {
                    Drawable d = getPackageManager().getApplicationIcon(pkg);
                    int s = Math.round(40 * density);
                    Bitmap bm = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
                    Canvas c = new Canvas(bm);
                    d.setBounds(0, 0, s, s);
                    d.draw(c);
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    bm.compress(Bitmap.CompressFormat.PNG, 90, bo);
                    reply(cb, "data:image/png;base64," + Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP));
                } catch (Exception e) { reply(cb, ""); }
            }).start();
        }

        @JavascriptInterface public String clipboard() {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                ClipData d = cm.getPrimaryClip();
                if (d != null && d.getItemCount() > 0) return String.valueOf(d.getItemAt(0).coerceToText(MainActivity.this));
            } catch (Exception ignored) { }
            return "";
        }

        @JavascriptInterface public void copy(String text) {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            cm.setPrimaryClip(ClipData.newPlainText("Nimbus", text));
        }

        @JavascriptInterface public void share(String text) {
            Intent s = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            startActivity(Intent.createChooser(s, "Share"));
        }

        @JavascriptInterface public void haptic() {
            if (!store.settings().optBoolean("haptics", true)) return;
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v == null) return;
            if (Build.VERSION.SDK_INT >= 29) v.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK));
            else v.vibrate(VibrationEffect.createOneShot(12, 80));
        }

        @JavascriptInterface public void openVpnSettings() {
            try { startActivity(new Intent(Settings.ACTION_VPN_SETTINGS)); } catch (Exception ignored) { }
        }

        @JavascriptInterface public void openUrl(String url) {
            if (url.startsWith("https://")) startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        }

        @JavascriptInterface public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "1.0"; }
        }

        @JavascriptInterface public void exit() { runOnUiThread(() -> moveTaskToBack(true)); }
    }

    private static String fetch(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(10000);
        c.setRequestProperty("Accept", "application/json");
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new Exception("http_" + code);
            try (InputStream in = c.getInputStream()) { return readAll(in, 65536); }
        } finally { c.disconnect(); }
    }

}
