package app.nimbus.tunnel;

import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.util.concurrent.CopyOnWriteArrayList;

/** In-process event bus between the VPN service and the UI. Always delivers on the main thread. */
final class Bus {
    interface Listener { void onEvent(JSONObject ev); }

    private static final CopyOnWriteArrayList<Listener> listeners = new CopyOnWriteArrayList<>();
    private static final Handler main = new Handler(Looper.getMainLooper());

    // Last known state so a freshly opened UI can render immediately.
    static volatile String state = "disconnected";
    static volatile String message = "";
    static volatile long connectedAt = 0;
    static volatile long rtt = -1;
    static volatile String profileName = "";

    static void add(Listener l) { listeners.add(l); }
    static void remove(Listener l) { listeners.remove(l); }

    static void post(JSONObject ev) {
        main.post(() -> { for (Listener l : listeners) l.onEvent(ev); });
    }

    static JSONObject snapshot() {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "state");
            o.put("s", state);
            o.put("m", message);
            o.put("since", connectedAt);
            o.put("rtt", rtt);
            o.put("profile", profileName);
        } catch (Exception ignored) { }
        return o;
    }
}
