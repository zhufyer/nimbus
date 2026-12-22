package app.nimbus.tunnel;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/** Persistent state: profiles, settings, split-tunnel apps. JSON in SharedPreferences. */
final class Store {
    private static final String P = "nimbus";
    private final SharedPreferences sp;

    Store(Context c) { sp = c.getApplicationContext().getSharedPreferences(P, Context.MODE_PRIVATE); }

    static JSONObject defaultSettings() {
        JSONObject s = new JSONObject();
        try {
            s.put("fingerprint", "chrome");
            s.put("fragment", false);
            s.put("poolSize", 3);
            s.put("mtu", 1500);
            s.put("doh", "");
            s.put("ipv6", false);
            s.put("bypassLan", true);
            s.put("autoConnect", false);
            s.put("autoReconnect", true);
            s.put("splitMode", "off"); // off | include | exclude
            s.put("lang", "fa");
            s.put("scanCount", 120);
            s.put("haptics", true);
        } catch (JSONException ignored) { }
        return s;
    }

    JSONObject settings() {
        JSONObject d = defaultSettings();
        try {
            JSONObject s = new JSONObject(sp.getString("settings", "{}"));
            JSONArray names = s.names();
            if (names != null) for (int i = 0; i < names.length(); i++) d.put(names.getString(i), s.get(names.getString(i)));
        } catch (JSONException ignored) { }
        return d;
    }

    void saveSettings(JSONObject s) { sp.edit().putString("settings", s.toString()).apply(); }

    JSONArray profiles() {
        try { return new JSONArray(sp.getString("profiles", "[]")); } catch (JSONException e) { return new JSONArray(); }
    }

    void saveProfiles(JSONArray a) { sp.edit().putString("profiles", a.toString()).apply(); }

    String selectedId() { return sp.getString("selected", ""); }

    void select(String id) { sp.edit().putString("selected", id).apply(); }

    JSONObject selectedProfile() {
        JSONArray a = profiles();
        String id = selectedId();
        JSONObject first = null;
        for (int i = 0; i < a.length(); i++) {
            JSONObject p = a.optJSONObject(i);
            if (p == null) continue;
            if (first == null) first = p;
            if (id.equals(p.optString("id"))) return p;
        }
        return first;
    }

    Set<String> splitApps() { return new HashSet<>(sp.getStringSet("apps", new HashSet<>())); }

    void saveSplitApps(Set<String> apps) { sp.edit().putStringSet("apps", apps).apply(); }

    long totalBytes() { return sp.getLong("total", 0); }

    void addBytes(long n) { if (n > 0) sp.edit().putLong("total", totalBytes() + n).apply(); }

    boolean wantConnected() { return sp.getBoolean("want", false); }

    void setWantConnected(boolean v) { sp.edit().putBoolean("want", v).apply(); }
}
