package app.nimbus.tunnel;

import android.content.Intent;
import android.net.VpnService;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

import org.json.JSONObject;

/** Quick Settings tile: one tap to connect / disconnect. */
public class NimbusTile extends TileService implements Bus.Listener {
    @Override public void onStartListening() { Bus.add(this); render(); }
    @Override public void onStopListening() { Bus.remove(this); }
    @Override public void onEvent(JSONObject ev) { render(); }

    @Override public void onClick() {
        String s = Bus.state;
        if ("connected".equals(s) || "connecting".equals(s) || "reconnecting".equals(s)) { NimbusVpnService.stop(this); return; }
        if (VpnService.prepare(this) != null || new Store(this).selectedProfile() == null) {
            Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (android.os.Build.VERSION.SDK_INT >= 34) {
                startActivityAndCollapse(android.app.PendingIntent.getActivity(this, 0, i, android.app.PendingIntent.FLAG_IMMUTABLE));
            } else startActivityAndCollapse(i);
            return;
        }
        NimbusVpnService.start(this);
    }

    private void render() {
        Tile t = getQsTile();
        if (t == null) return;
        String s = Bus.state;
        boolean on = "connected".equals(s);
        boolean busy = "connecting".equals(s) || "reconnecting".equals(s);
        t.setState(on || busy ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        t.setLabel("Nimbus");
        if (android.os.Build.VERSION.SDK_INT >= 29) t.setSubtitle(on ? Bus.profileName : busy ? "…" : "Off");
        t.updateTile();
    }
}
