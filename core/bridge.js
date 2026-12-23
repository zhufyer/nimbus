// Windows bridge: exposes the same NimbusNative API the Android app provides, over the local API.
(function () {
  function sync(name, args) {
    var x = new XMLHttpRequest();
    x.open("POST", "/api/" + name, false);
    x.setRequestHeader("X-Nimbus", "1");
    x.setRequestHeader("Content-Type", "application/json");
    x.send(JSON.stringify(args));
    try { return JSON.parse(x.responseText).v; } catch (e) { return null; }
  }
  function call(name, args, cb) {
    fetch("/api/" + name, { method: "POST", headers: { "X-Nimbus": "1", "Content-Type": "application/json" }, body: JSON.stringify(args) })
      .then(function (r) { return r.json(); })
      .then(function (j) { window.NimbusUI && NimbusUI.reply(cb, j.v); })
      .catch(function () { window.NimbusUI && NimbusUI.reply(cb, null); });
  }
  var N = {};
  ["platform", "version", "state", "connect", "disconnect", "profiles", "selected", "select", "saveProfiles", "settings", "saveSettings",
   "splitApps", "saveSplitApps", "totals", "resetTotals", "clipboard", "openUrl", "haptic", "openVpnSettings", "update", "installKind"].forEach(function (n) {
    N[n] = function () { var v = sync(n, Array.prototype.slice.call(arguments)); return v == null ? "" : v; };
  });
  ["importProfile", "probe", "selftest", "scan", "apps", "appIcon"].forEach(function (n) {
    N[n] = function () { var a = Array.prototype.slice.call(arguments), cb = a.pop(); call(n, n === "scan" ? [a[0], cb] : a, cb); };
  });
  N.copy = function (t) { navigator.clipboard && navigator.clipboard.writeText(t); };
  N.share = function (t) { N.copy(t); window.NimbusUI && NimbusUI.event({ t: "toast", k: "copied" }); };
  N.exit = function () {};
  window.NimbusNative = N;
  var es = new EventSource("/events");
  es.onmessage = function (e) { try { window.NimbusUI && NimbusUI.event(JSON.parse(e.data)); } catch (_) {} };
})();
