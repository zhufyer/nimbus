package app.nimbus.tunnel;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.VpnService;

/** Reconnects after boot / app update when the user enabled auto-connect. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        Store s = new Store(c);
        boolean auto = s.settings().optBoolean("autoConnect", false);
        boolean resume = Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction()) && s.wantConnected();
        if ((auto || resume) && s.selectedProfile() != null && VpnService.prepare(c) == null) {
            try { NimbusVpnService.start(c); } catch (Exception ignored) { }
        }
    }
}
