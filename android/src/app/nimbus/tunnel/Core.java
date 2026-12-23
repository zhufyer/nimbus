package app.nimbus.tunnel;

import android.content.Context;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/** Launches the native core (libnimbus.so) and streams its JSON-lines output. */
final class Core {
    interface Sink { void line(JSONObject o); }

    static File binary(Context c) {
        return new File(c.getApplicationInfo().nativeLibraryDir, "libnimbus.so");
    }

    static JSONObject coreProfile(JSONObject p) throws Exception {
        JSONObject o = new JSONObject();
        o.put("name", p.optString("name"));
        o.put("url", p.optString("url"));
        o.put("pub", p.optString("pub"));
        o.put("psk", p.optString("psk"));
        o.put("cleanIp", p.optString("cleanIp", ""));
        o.put("sni", p.optString("sni", ""));
        o.put("hostHeader", p.optString("hostHeader", ""));
        o.put("loc", p.optString("loc", ""));
        o.put("trace", p.optBoolean("trace", false));
        return o;
    }

    static File writeConfig(Context c, JSONObject profile, JSONObject settings, String name) throws Exception {
        JSONObject cfg = new JSONObject();
        cfg.put("profile", coreProfile(profile));
        JSONObject s = new JSONObject();
        s.put("fingerprint", settings.optString("fingerprint", "chrome"));
        s.put("fragment", settings.optBoolean("fragment", false));
        s.put("poolSize", settings.optInt("poolSize", 3));
        s.put("mtu", settings.optInt("mtu", 1500));
        s.put("doh", settings.optString("doh", ""));
        s.put("ipv6", settings.optBoolean("ipv6", false));
        s.put("scanCount", settings.optInt("scanCount", 120));
        s.put("location", settings.optString("location", ""));
        cfg.put("settings", s);
        cfg.put("sock", new File(c.getFilesDir(), "tun.sock").getAbsolutePath());
        File f = new File(c.getFilesDir(), name);
        try (FileOutputStream out = new FileOutputStream(f)) { out.write(cfg.toString().getBytes(StandardCharsets.UTF_8)); }
        f.setReadable(false, false);
        f.setReadable(true, true);
        return f;
    }

    static Process start(Context c, String mode, File cfg) throws Exception {
        ProcessBuilder pb = new ProcessBuilder(binary(c).getAbsolutePath(), mode, cfg.getAbsolutePath());
        pb.directory(c.getFilesDir());
        pb.redirectErrorStream(false);
        pb.environment().put("GODEBUG", "madvdontneed=1");
        return pb.start();
    }

    static void pump(Process p, Sink sink) {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
            String l;
            while ((l = r.readLine()) != null) {
                l = l.trim();
                if (!l.startsWith("{")) continue;
                try { sink.line(new JSONObject(l)); } catch (Exception ignored) { }
            }
        } catch (Exception ignored) { }
    }

    /** One-shot mode (probe/scan/selftest) on a background thread; delivers every line, then a final "done". */
    static void oneShot(Context c, String mode, JSONObject profile, JSONObject settings, long timeoutSec, Sink sink) {
        new Thread(() -> {
            Process p = null;
            try {
                File cfg = writeConfig(c, profile, settings, mode + "-" + System.nanoTime() + ".json");
                p = start(c, mode, cfg);
                final Process proc = p;
                Thread t = new Thread(() -> pump(proc, sink));
                t.start();
                if (!p.waitFor(timeoutSec, TimeUnit.SECONDS)) p.destroy();
                t.join(2000);
                cfg.delete();
            } catch (Exception e) {
                try { sink.line(new JSONObject().put("t", "result").put("ok", false).put("m", String.valueOf(e.getMessage()))); } catch (Exception ignored) { }
            } finally {
                if (p != null) p.destroy();
                try { sink.line(new JSONObject().put("t", "done")); } catch (Exception ignored) { }
            }
        }, "nimbus-" + mode).start();
    }
}
