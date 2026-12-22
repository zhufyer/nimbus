package app.nimbus.tunnel;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.LocalSocket;
import android.net.LocalSocketAddress;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.VpnService;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.service.quicksettings.TileService;
import android.content.ComponentName;

import org.json.JSONObject;

import java.io.File;
import java.io.FileDescriptor;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;
import java.util.Set;

public class NimbusVpnService extends VpnService {
    static final String ACTION_CONNECT = "app.nimbus.tunnel.CONNECT";
    static final String ACTION_DISCONNECT = "app.nimbus.tunnel.DISCONNECT";
    private static final String CH = "nimbus_vpn";
    private static final int NID = 7;

    private static final String[] PUBLIC_V4 = {"1.0.0.0/8","2.0.0.0/7","4.0.0.0/6","8.0.0.0/7","11.0.0.0/8","12.0.0.0/6","16.0.0.0/4","32.0.0.0/3","64.0.0.0/3","96.0.0.0/6","100.0.0.0/10","100.128.0.0/9","101.0.0.0/8","102.0.0.0/7","104.0.0.0/5","112.0.0.0/5","120.0.0.0/6","124.0.0.0/7","126.0.0.0/8","128.0.0.0/3","160.0.0.0/5","168.0.0.0/8","169.0.0.0/9","169.128.0.0/10","169.192.0.0/11","169.224.0.0/12","169.240.0.0/13","169.248.0.0/14","169.252.0.0/15","169.255.0.0/16","170.0.0.0/7","172.0.0.0/12","172.32.0.0/11","172.64.0.0/10","172.128.0.0/9","173.0.0.0/8","174.0.0.0/7","176.0.0.0/4","192.0.0.0/9","192.128.0.0/11","192.160.0.0/13","192.169.0.0/16","192.170.0.0/15","192.172.0.0/14","192.176.0.0/12","192.192.0.0/10","193.0.0.0/8","194.0.0.0/7","196.0.0.0/6","200.0.0.0/5","208.0.0.0/4"};

    private final Handler main = new Handler(Looper.getMainLooper());
    private Store store;
    private ParcelFileDescriptor tun;
    private volatile Process core;
    private volatile boolean userStop = false;
    private int retries = 0;
    private volatile boolean everConnected = false;
    private long lastUp = 0, lastDown = 0, sessionUp = 0, sessionDown = 0;
    private long rateUp = 0, rateDown = 0;
    private ConnectivityManager.NetworkCallback netCb;
    private Network currentNet;

    @Override public void onCreate() {
        super.onCreate();
        store = new Store(this);
        createChannel();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_CONNECT : intent.getAction();
        if (ACTION_DISCONNECT.equals(action)) {
            userStop = true;
            store.setWantConnected(false);
            shutdown("disconnected", "");
            stopSelf();
            return START_NOT_STICKY;
        }
        userStop = false;
        everConnected = false;
        retries = 0;
        store.setWantConnected(true);
        startFg("connecting");
        new Thread(this::connect, "nimbus-connect").start();
        return START_STICKY;
    }

    @Override public void onRevoke() { // another VPN took over or user revoked
        userStop = true;
        store.setWantConnected(false);
        shutdown("disconnected", "VPN permission revoked");
        stopSelf();
    }

    @Override public void onDestroy() {
        userStop = true;
        shutdown(Bus.state.equals("error") ? "error" : "disconnected", Bus.message);
        super.onDestroy();
    }

    // ───────── connect ─────────

    private synchronized void connect() {
        stopCore();
        JSONObject profile = store.selectedProfile();
        JSONObject settings = store.settings();
        if (profile == null) { fail("No profile — import one first"); return; }
        Bus.profileName = profile.optString("name", "Nimbus");
        setState("connecting", "");
        try {
            File cfg = Core.writeConfig(this, profile, settings, "run.json");
            Process p = Core.start(this, "run", cfg);
            core = p;
            final Process proc = p;
            new Thread(() -> {
                Core.pump(proc, this::onCore);
                onCoreExit(proc);
            }, "nimbus-core").start();
            new Thread(() -> drainErr(proc), "nimbus-err").start();
        } catch (Exception e) {
            fail("Core failed to start: " + e.getMessage());
        }
    }

    private void drainErr(Process p) {
        try (InputStream in = p.getErrorStream()) { byte[] b = new byte[4096]; while (in.read(b) > 0) { } } catch (Exception ignored) { }
    }

    private void onCore(JSONObject o) {
        String t = o.optString("t");
        if ("state".equals(t)) {
            String s = o.optString("s");
            if ("connecting".equals(s)) {
                // core verified nothing yet; once its first handshake succeeds it waits for the TUN fd
                new Thread(this::establishAndHandOff, "nimbus-tun").start();
            } else if ("connected".equals(s)) {
                retries = 0;
                everConnected = true;
                Bus.rtt = o.optLong("rtt", -1);
                Bus.connectedAt = System.currentTimeMillis();
                sessionUp = sessionDown = lastUp = lastDown = 0;
                setState("connected", "");
                watchNetwork();
            } else if ("error".equals(s)) {
                fail(o.optString("m", "Connection failed"));
            }
        } else if ("stats".equals(t)) {
            long up = o.optLong("up"), down = o.optLong("down");
            rateUp = Math.max(0, up - lastUp);
            rateDown = Math.max(0, down - lastDown);
            store.addBytes(rateUp + rateDown);
            lastUp = up; lastDown = down; sessionUp = up; sessionDown = down;
            try {
                o.put("rateUp", rateUp).put("rateDown", rateDown).put("total", store.totalBytes());
            } catch (Exception ignored) { }
            Bus.post(o);
            updateNotification();
        } else if ("log".equals(t)) {
            Bus.post(o);
        }
    }

    /** Builds the TUN interface and passes its fd to the core over a unix socket. */
    private void establishAndHandOff() {
        JSONObject s = store.settings();
        try {
            // wait for the core's socket to appear (it opens it after the first successful handshake)
            File sock = new File(getFilesDir(), "tun.sock");
            long deadline = System.currentTimeMillis() + 25000;
            Process p = core;
            while (System.currentTimeMillis() < deadline && p != null && p.isAlive()) {
                if (sock.exists() && sock.lastModified() > 0 && trySend(sock, s)) return;
                Thread.sleep(150);
            }
        } catch (Exception e) {
            fail("TUN: " + e.getMessage());
        }
    }

    private boolean trySend(File sock, JSONObject s) {
        LocalSocket ls = new LocalSocket();
        try {
            ls.connect(new LocalSocketAddress(sock.getAbsolutePath(), LocalSocketAddress.Namespace.FILESYSTEM));
        } catch (Exception e) {
            try { ls.close(); } catch (Exception ignored) { }
            return false;
        }
        try {
            ParcelFileDescriptor pfd = buildTun(s);
            if (pfd == null) { fail("VPN permission missing"); return true; }
            if (tun != null) try { tun.close(); } catch (Exception ignored) { }
            tun = pfd;
            ls.setFileDescriptorsForSend(new FileDescriptor[]{pfd.getFileDescriptor()});
            OutputStream out = ls.getOutputStream();
            out.write(1);
            out.flush();
            InputStream in = ls.getInputStream();
            in.read(); // ack
            return true;
        } catch (Exception e) {
            fail("TUN: " + e.getMessage());
            return true;
        } finally {
            try { ls.close(); } catch (Exception ignored) { }
        }
    }

    private ParcelFileDescriptor buildTun(JSONObject s) throws Exception {
        Builder b = new Builder();
        b.setSession(Bus.profileName.isEmpty() ? "Nimbus" : Bus.profileName);
        b.setMtu(s.optInt("mtu", 1500));
        b.addAddress("10.111.0.2", 32);
        b.addDnsServer("10.111.0.53");
        if (s.optBoolean("bypassLan", true)) {
            for (String c : PUBLIC_V4) { String[] x = c.split("/"); b.addRoute(x[0], Integer.parseInt(x[1])); }
            b.addRoute("10.111.0.53", 32);
        } else {
            b.addRoute("0.0.0.0", 0);
        }
        // IPv6: either tunneled, or captured and dropped so nothing leaks around the VPN
        b.addAddress("fd00:111::2", 128);
        b.addRoute("::", 0);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) b.setMetered(false);
        b.setBlocking(false);

        String mode = s.optString("splitMode", "off");
        Set<String> apps = store.splitApps();
        PackageManager pm = getPackageManager();
        if ("include".equals(mode) && !apps.isEmpty()) {
            for (String a : apps) { if (a.equals(getPackageName())) continue; try { pm.getPackageInfo(a, 0); b.addAllowedApplication(a); } catch (Exception ignored) { } }
        } else {
            b.addDisallowedApplication(getPackageName()); // the core itself must bypass the tunnel
            if ("exclude".equals(mode)) for (String a : apps) { try { pm.getPackageInfo(a, 0); b.addDisallowedApplication(a); } catch (Exception ignored) { } }
        }
        Intent open = new Intent(this, MainActivity.class);
        b.setConfigureIntent(PendingIntent.getActivity(this, 1, open, PendingIntent.FLAG_IMMUTABLE));
        if (currentNet != null) b.setUnderlyingNetworks(new Network[]{currentNet});
        return b.establish();
    }

    private void onCoreExit(Process p) {
        if (p != core) return; // replaced by a newer core
        if (userStop) return;
        boolean auto = store.settings().optBoolean("autoReconnect", true);
        if (auto && store.wantConnected() && retries < 30) {
            long delay = Math.min(30000, 1000L << Math.min(retries, 5));
            retries++;
            setState("reconnecting", Bus.message);
            main.postDelayed(() -> { if (!userStop) new Thread(this::connect, "nimbus-reconnect").start(); }, delay);
        } else if (!"error".equals(Bus.state)) {
            shutdown("disconnected", "");
            stopSelf();
        }
    }

    private void fail(String m) {
        Bus.message = m;
        boolean auto = store.settings().optBoolean("autoReconnect", true);
        if (auto && store.wantConnected() && everConnected) {
            Process p = core; // keep `core` set so onCoreExit recognises it and schedules a reconnect
            if (p != null) p.destroy();
            else if (retries++ < 30) { setState("reconnecting", m); main.postDelayed(() -> { if (!userStop) new Thread(this::connect).start(); }, 3000); }
            return;
        }
        setState("error", m);
        stopCore();
        closeTun();
        stopForegroundCompat();
        stopSelf();
    }

    // ───────── network changes: reconnect quickly on a new network ─────────

    private void watchNetwork() {
        if (netCb != null) return;
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        NetworkRequest req = new NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build();
        netCb = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) {
                Network prev = currentNet;
                currentNet = n;
                try { setUnderlyingNetworks(new Network[]{n}); } catch (Exception ignored) { }
                if (prev != null && !prev.equals(n) && "connected".equals(Bus.state)) {
                    // sockets bound to the old network are dead: restart the core, keep the TUN
                    new Thread(NimbusVpnService.this::connect, "nimbus-netchange").start();
                }
            }
            @Override public void onLost(Network n) { if (n.equals(currentNet)) currentNet = null; }
        };
        try { cm.registerNetworkCallback(req, netCb); } catch (Exception ignored) { }
    }

    // ───────── teardown ─────────

    private void stopCore() {
        Process p = core;
        core = null;
        if (p != null) {
            try { p.getOutputStream().close(); } catch (Exception ignored) { }
            try { if (!p.waitFor(1500, java.util.concurrent.TimeUnit.MILLISECONDS)) p.destroy(); } catch (Exception ignored) { p.destroy(); }
        }
    }

    private void closeTun() {
        if (tun != null) { try { tun.close(); } catch (Exception ignored) { } tun = null; }
    }

    private void shutdown(String state, String msg) {
        stopCore();
        closeTun();
        if (netCb != null) {
            try { ((ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE)).unregisterNetworkCallback(netCb); } catch (Exception ignored) { }
            netCb = null;
        }
        Bus.connectedAt = 0;
        setState(state, msg);
        stopForegroundCompat();
    }

    private void setState(String s, String m) {
        Bus.state = s;
        Bus.message = m == null ? "" : m;
        Bus.post(Bus.snapshot());
        updateNotification();
        try { TileService.requestListeningState(this, new ComponentName(this, NimbusTile.class)); } catch (Exception ignored) { }
    }

    // ───────── notification ─────────

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH, "VPN status", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            ch.setLightColor(Color.CYAN);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(ch);
        }
    }

    private Notification buildNotification() {
        boolean fa = "fa".equals(store.settings().optString("lang", "fa"));
        String title;
        switch (Bus.state) {
            case "connected": title = (fa ? "متصل · " : "Connected · ") + Bus.profileName; break;
            case "connecting": title = fa ? "در حال اتصال…" : "Connecting…"; break;
            case "reconnecting": title = fa ? "اتصال دوباره…" : "Reconnecting…"; break;
            default: title = "Nimbus";
        }
        String text = "connected".equals(Bus.state)
                ? "↓ " + rate(rateDown) + "   ↑ " + rate(rateUp) + "   ·   " + size(sessionUp + sessionDown)
                : (Bus.message.isEmpty() ? (fa ? "تونل امن روی Cloudflare" : "Secure tunnel on Cloudflare") : Bus.message);
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent stop = new Intent(this, NimbusVpnService.class).setAction(ACTION_DISCONNECT);
        PendingIntent ps = PendingIntent.getService(this, 2, stop, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder nb = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        nb.setSmallIcon(R.drawable.ic_tile).setContentTitle(title).setContentText(text)
                .setContentIntent(pi).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
                .setColor(0xFF287BFF)
                .addAction(new Notification.Action.Builder(null, fa ? "قطع اتصال" : "Disconnect", ps).build());
        if ("connected".equals(Bus.state) && Bus.connectedAt > 0) nb.setUsesChronometer(true).setWhen(Bus.connectedAt).setShowWhen(true);
        return nb.build();
    }

    private void startFg(String s) {
        Bus.state = s;
        Notification n = buildNotification();
        if (Build.VERSION.SDK_INT >= 34) startForeground(NID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(NID, n);
    }

    private long lastNotif = 0;
    private void updateNotification() {
        if (core == null && !"connecting".equals(Bus.state) && !"reconnecting".equals(Bus.state)) return;
        long now = System.currentTimeMillis();
        if (now - lastNotif < 950 && "connected".equals(Bus.state)) return;
        lastNotif = now;
        try { ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NID, buildNotification()); } catch (Exception ignored) { }
    }

    private void stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= 24) stopForeground(Service.STOP_FOREGROUND_REMOVE); else stopForeground(true);
    }

    static String rate(long b) { return size(b) + "/s"; }

    static String size(long b) {
        if (b < 1024) return b + " B";
        if (b < 1024 * 1024) return String.format(Locale.US, "%.1f KB", b / 1024.0);
        if (b < 1024L * 1024 * 1024) return String.format(Locale.US, "%.1f MB", b / 1048576.0);
        return String.format(Locale.US, "%.2f GB", b / 1073741824.0);
    }

    // ───────── helpers for callers ─────────

    static void start(Context c) {
        Intent i = new Intent(c, NimbusVpnService.class).setAction(ACTION_CONNECT);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }

    static void stop(Context c) {
        c.startService(new Intent(c, NimbusVpnService.class).setAction(ACTION_DISCONNECT));
    }
}
