(() => {
"use strict";
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

// ───────── native bridge (with an in-browser mock for previews) ─────────
const N = window.NimbusNative || (() => {
  const mem = { profiles: [{ id: "p1", name: "My Edge", url: "wss://example.com/nimbus/", pub: "04" + "a".repeat(128), psk: "b".repeat(64), cleanIp: "104.18.36.146" }, { id: "p2", name: "Backup", url: "wss://example.org/nimbus/", pub: "04" + "a".repeat(128), psk: "b".repeat(64) }], sel: "p1", settings: {}, apps: [] };
  let st = "disconnected", t0 = 0;
  const later = (cb, v, ms = 700) => setTimeout(() => UI.reply(cb, v), ms);
  return {
    state: () => JSON.stringify({ t: "state", s: st, since: t0, rtt: 38, profile: "My Edge" }),
    connect() { st = "connecting"; UI.event(JSON.parse(this.state())); setTimeout(() => { st = "connected"; t0 = Date.now(); UI.event(JSON.parse(this.state())); }, 1400);
      let up = 0, dn = 0; clearInterval(this._iv); this._iv = setInterval(() => { if (st !== "connected") return; const r = Math.random(); up += 20000 * r; dn += 900000 * r + 200000; UI.event({ t: "stats", up, down: dn, rateUp: 20000 * r, rateDown: 900000 * r + 200000, conns: 7 + (r * 9 | 0), total: dn * 3 }); }, 1000); },
    disconnect() { st = "disconnected"; t0 = 0; UI.event(JSON.parse(this.state())); },
    profiles: () => JSON.stringify(mem.profiles), selected: () => mem.sel, select(id) { mem.sel = id; },
    saveProfiles(j) { mem.profiles = JSON.parse(j); }, settings: () => JSON.stringify(Object.assign({ fingerprint: "chrome", fragment: false, poolSize: 3, mtu: 1500, doh: "", ipv6: false, bypassLan: true, autoConnect: false, autoReconnect: true, splitMode: "off", lang: "fa", haptics: true }, mem.settings)),
    saveSettings(j) { mem.settings = JSON.parse(j); }, splitApps: () => JSON.stringify(mem.apps), saveSplitApps(j) { mem.apps = JSON.parse(j); },
    totals: () => '{"total":5368709120}', resetTotals() {},
    importProfile(i, cb) { later(cb, { ok: true, profile: { id: "p" + Date.now(), name: "Imported", url: "wss://example.com/nimbus/", pub: "04" + "c".repeat(128), psk: "d".repeat(64) } }); },
    probe(p, cb) { const q = JSON.parse(p), e = (window.NIMBUS_LOCS || []).find(x => x[0] === q.loc), cc = e ? e[1].toUpperCase() : "DE";
      later(cb, Object.assign({ ok: true, rtt: (q.loc ? 40 : 12) + (Math.random() * 90 | 0) }, q.trace || q.loc ? { ip: "104.28." + (100 + Math.random() * 120 | 0) + "." + (Math.random() * 250 | 0), country: cc } : {}), 400 + Math.random() * 900); },
    platform: () => new URLSearchParams(location.search).get("os") || "android",
    selftest(p, cb) { later(cb, { ok: true, tests: ["Google", "Cloudflare", "Telegram", "YouTube", "Instagram", "X"].map((n, i) => ({ name: n, ok: i !== 5, ms: 120 + i * 90, status: "HTTP/1.1 200 OK" })) }, 1500); },
    scan(p, cb) { let d = 0; const iv = setInterval(() => { d += 10; UI.event({ t: "progress", cb, done: d, total: 120, found: d / 4 | 0 }); if (d >= 120) { clearInterval(iv); UI.reply(cb, { ok: true, ips: [{ ip: "104.17.212.33", tls: 61, rtt: 9, ok: true }, { ip: "172.66.40.12", tls: 74, rtt: 11, ok: true }, { ip: "162.159.135.42", tls: 98, ok: false }] }); } }, 150); },
    apps(cb) { later(cb, [{ pkg: "org.telegram.messenger", name: "Telegram" }, { pkg: "com.instagram.android", name: "Instagram" }, { pkg: "com.google.android.youtube", name: "YouTube" }, { pkg: "com.whatsapp", name: "WhatsApp" }], 300); },
    appIcon(p, cb) { later(cb, "", 50); }, clipboard: () => "", copy() {}, share() {}, haptic() {}, openVpnSettings() {}, openUrl() {}, version: () => "1.1.0", exit() {}
  };
})();

const OS = N.platform ? N.platform() : "android";
// Exit locations come from locs.js: [id, country code, city (en), city (fa)]. "best" = nearest edge.
const CC_NAMES = window.NIMBUS_COUNTRIES || {};
const LOCS = (window.NIMBUS_LOCS || []).map(([id, cc, ce, cf]) => ({ id, cc, city: { en: ce, fa: cf || ce },
  country: { en: (CC_NAMES[cc.toUpperCase()] || [cc])[0], fa: (CC_NAMES[cc.toUpperCase()] || [cc, cc])[1] } }));
document.documentElement.dataset.os = OS;

// ───────── state ─────────
const S = {
  state: "disconnected", since: 0, rtt: -1, msg: "",
  profiles: [], sel: "", settings: {}, lat: {}, rates: [], session: 0, total: 0,
  tab: "home", sheet: null, callbacks: {}, cbSeq: 0, apps: null, lping: {}, exit: null, tried: "",
};
const L = () => I18N[S.settings.lang === "en" ? "en" : "fa"];
const t = k => L()[k] ?? I18N.en[k] ?? k;
const lang = () => (S.settings.lang === "en" ? "en" : "fa");
const locOf = id => LOCS.find(l => l.id === id) || null;
const curLoc = () => locOf(S.settings.location) ;
const flagImg = cc => FLAGS[cc] ? `<img class="fl" src="${FLAGS[cc]}" alt="">` : `<span class="fl best"><svg viewBox="0 0 24 24" width="14" height="14"><use href="#i-bolt"/></svg></span>`;
const ccName = cc => { const n = CC_NAMES[(cc || "").toUpperCase()]; return n ? n[lang() === "en" ? 0 : 1] : (cc || ""); };
const call = (fn, ...args) => new Promise(res => { const id = "cb" + (++S.cbSeq); S.callbacks[id] = res; N[fn](...args, id); });
const haptic = () => { try { N.haptic(); } catch (e) {} };

function fmtBytes(b) { if (b < 1024) return [Math.round(b), "B"]; const u = ["KB", "MB", "GB", "TB"]; let i = -1; do { b /= 1024; i++; } while (b >= 1024 && i < 3); return [b >= 100 ? b.toFixed(0) : b >= 10 ? b.toFixed(1) : b.toFixed(2), u[i]]; }
const size = b => fmtBytes(b).join(" ");
const host = u => { try { return new URL(u.replace(/^wss?:/, "https:")).host; } catch (e) { return u; } };
const latClass = ms => ms == null ? "" : ms < 0 ? "r" : ms < 120 ? "g" : ms < 300 ? "y" : "r";
const latQ = ms => ms == null || ms < 0 ? 0 : ms < 80 ? 4 : ms < 160 ? 3 : ms < 320 ? 2 : 1;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function toast(m) { const el = $("#toast"); el.textContent = m; el.classList.add("on"); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove("on"), 2200); }

// ───────── i18n / direction ─────────
function applyLang() {
  const fa = S.settings.lang !== "en";
  document.documentElement.lang = fa ? "fa" : "en";
  document.documentElement.dir = fa ? "rtl" : "ltr";
  $$("[data-t]").forEach(el => { el.textContent = t(el.dataset.t); });
  $$("[data-tp]").forEach(el => { el.placeholder = t(el.dataset.tp); });
  $(".inp[data-key=doh]").placeholder = "https://" + (host((current() || {}).url || "") || "your-domain") + "/dns-query";
  renderState(); renderSettings(); renderProfiles(); renderUsage(); renderLocations();
}

// ───────── navigation ─────────
function go(tab) {
  if (OS !== "android" && tab === "srv") tab = "home";
  document.body.classList.toggle("dual", OS !== "android" && tab === "home");
  if (OS !== "android" && tab === "home" && !S.pinged) { S.pinged = true; setTimeout(pingLocations, 400); }
  if (S.tab === tab) return;
  S.tab = tab;
  $$(".view").forEach(v => v.classList.toggle("active", v.id === "v-" + tab));
  $$(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.go === tab));
  haptic();
  if (tab === "tools") renderUsage();
  if (tab === "srv") { renderLocations(); if (!S.pinged) { S.pinged = true; pingLocations(); } }
}
document.addEventListener("click", e => { const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go); });

// ───────── home ─────────
const current = () => S.profiles.find(p => p.id === S.sel) || S.profiles[0];

function renderState() {
  const st = S.state;
  document.body.classList.remove("s-disconnected", "s-connecting", "s-reconnecting", "s-connected", "s-error"); document.body.classList.add("s-" + st);
  $("#stTxt").textContent = t("st_" + st); { const ss = document.getElementById("sideState"); if (ss) ss.textContent = t("st_" + st); }
  $("#stSub").textContent = st === "error" ? "" : t("sub_" + st);
  const p = current(), L0 = curLoc();
  $("#locFlag").innerHTML = flagImg(L0 ? L0.cc : "");
  $("#locName").textContent = !p ? t("addProfile") : L0 ? L0.city[lang()] : t("bestLoc");
  $("#locHost").textContent = !p ? "" : (L0 ? L0.country[lang()] + " · " : "") + p.name;
  const ms = st === "connected" && S.rtt >= 0 ? S.rtt : L0 ? S.lping[L0.id] : p ? S.lat[p.id] : null;
  const ex = $("#exitTxt");
  ex.innerHTML = st === "connected" && S.exit ? `${FLAGS[S.exit.country.toLowerCase()] ? `<img class="fl" src="${FLAGS[S.exit.country.toLowerCase()]}" alt="">` : ""}<span>${t("exitIp")}</span><b>${esc(S.exit.ip)}</b><em>${esc(ccName(S.exit.country))}</em>` : "";
  $("#locBars").dataset.q = latQ(ms);
  $("#rttTxt").textContent = st === "connected" ? (S.rtt >= 0 ? S.rtt + " ms" : "•") : st === "connecting" || st === "reconnecting" ? "…" : "OFF";
  document.documentElement.style.setProperty("--acc", st === "connected" ? "#22C55E" : st === "error" ? "#EF4444" : st === "disconnected" ? "#71717A" : "#F5B400");
  const showErr = st === "error" && S.msg;
  $("#errBanner").classList.toggle("hide", !showErr);
  if (showErr) { $("#errTitle").textContent = t("errTitle"); $("#errMsg").textContent = S.msg; }
  if (st !== "connected") { S.rates = []; drawSpark(); setRate("#dlTxt", "#dlU", 0); setRate("#ulTxt", "#ulU", 0); }
}

function setRate(v, u, bps) { const [n, unit] = fmtBytes(bps); $(v).textContent = n; $(u).textContent = unit + "/s"; }

function tick() {
  if (S.state === "connected" && S.since) {
    const s = Math.max(0, (Date.now() - S.since) / 1000 | 0);
    $("#timer").textContent = [s / 3600 | 0, (s / 60 | 0) % 60, s % 60].map(x => String(x).padStart(2, "0")).join(":");
  }
}
setInterval(tick, 1000);

function drawSpark() {
  const c = $("#spark"), dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  if (!w) return;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext("2d"); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  const pts = S.rates.slice(-60); const n = 60;
  const max = Math.max(64 * 1024, ...pts.map(p => Math.max(p[0], p[1]))) * 1.15;
  const line = (idx, color, fill) => {
    if (pts.length < 2) return;
    g.beginPath();
    pts.forEach((p, i) => { const x = w - (pts.length - 1 - i) * (w / (n - 1)), y = h - 2 - (p[idx] / max) * (h - 6); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.strokeStyle = color; g.lineWidth = 2; g.lineJoin = "round"; g.stroke();
    if (fill) { g.lineTo(w, h); g.lineTo(w - (pts.length - 1) * (w / (n - 1)), h); g.closePath(); const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, fill); gr.addColorStop(1, "rgba(34,197,94,0)"); g.fillStyle = gr; g.fill(); }
  };
  g.strokeStyle = "rgba(137,154,200,.08)"; g.lineWidth = 1;
  for (let i = 1; i < 3; i++) { g.beginPath(); g.moveTo(0, h * i / 3); g.lineTo(w, h * i / 3); g.stroke(); }
  line(1, "#22C55E", "rgba(34,197,94,.22)");
  line(0, "rgba(245,245,247,.75)", null);
}

$("#power").addEventListener("click", () => {
  haptic();
  if (S.state === "connected" || S.state === "connecting" || S.state === "reconnecting") { N.disconnect(); return; }
  if (!S.profiles.length) { toast(t("connectFirst")); go("loc"); setTimeout(openImport, 300); return; }
  doConnect();
});
function doConnect() { S.state = "connecting"; S.msg = ""; S.exit = null; S.tried = S.settings.location || "best"; renderState(); N.connect(); }

// ───────── locations ─────────
function renderLocations() {
  const q = ($("#locSearch").value || "").trim().toLowerCase(), sel = S.settings.location || "best", lg = lang();
  const favs = S.settings.favs || [], recent = S.settings.recent || [], lt = S.ltab || "all";
  $$("#locTabs button").forEach(b => b.classList.toggle("on", b.dataset.lt === lt));
  $("#bestLoc").classList.toggle("sel", sel === "best");
  const bl = S.lping.best; $("#bestLat").textContent = bl == null ? "" : bl < 0 ? "—" : bl + " ms"; $("#bestLat").className = "lat " + latClass(bl);
  const match = l => !q || [l.city.en, l.city.fa, l.country.en, l.country.fa, l.cc].some(x => x.toLowerCase().includes(q));
  let pool = LOCS.filter(match);
  if (lt === "fav") pool = pool.filter(l => favs.includes(l.id));
  if (lt === "recent") pool = recent.map(locOf).filter(l => l && match(l));
  const byCc = new Map();
  pool.forEach(l => { if (!byCc.has(l.cc)) byCc.set(l.cc, []); byCc.get(l.cc).push(l); });
  const ccs = [...byCc.keys()];
  if (lt === "all") ccs.sort((x, y) => byCc.get(x)[0].country[lg].localeCompare(byCc.get(y)[0].country[lg], lg));
  const city = l => { const ms = S.lping[l.id];
    return `<div class="city${sel === l.id ? " sel" : ""}" role="button" data-loc="${l.id}"><span class="nm">${esc(l.city[lg])}${lg === "fa" && l.city.en !== l.city.fa ? `<small>${esc(l.city.en)}</small>` : ""}</span>` +
      `<span class="lat ${latClass(ms)}">${ms == null ? "" : ms < 0 ? "—" : ms + " ms"}</span><span class="bars" data-q="${latQ(ms)}"><i></i><i></i><i></i><i></i></span>` +
      `<button class="star${favs.includes(l.id) ? " on" : ""}" data-fav="${l.id}" aria-label="favorite"><svg viewBox="0 0 24 24"><use href="#i-star${favs.includes(l.id) ? "-f" : ""}"/></svg></button></div>`; };
  const open = S.openCc || new Set();
  $("#locList").innerHTML = ccs.map(cc => { const ls = byCc.get(cc), on = open.has(cc) || !!q || lt !== "all", hasSel = ls.some(l => l.id === sel);
    return `<div class="cty${on ? " open" : ""}${hasSel ? " sel" : ""}" data-cc="${cc}"><button class="crow">${flagImg(cc)}<span class="lt"><b>${esc(ls[0].country[lg])}</b><small class="cnt">${ls.length} ${t(ls.length === 1 ? "city1" : "cityN")}</small></span><svg class="tw" viewBox="0 0 24 24"><use href="#i-down2"/></svg></button>` +
      `<div class="cities">${ls.map(city).join("")}</div></div>`; }).join("") || `<p class="note">${esc(t(lt === "fav" ? "noFavs" : "noResults"))}</p>`;
  $$("#locList .cty").forEach(c => { $(".crow", c).onclick = () => toggleCountry(c.dataset.cc); });
  $$("#locList .city").forEach(b => b.onclick = e => { if (e.target.closest("[data-fav]")) return; chooseLocation(b.dataset.loc); });
  $$("#locList [data-fav]").forEach(b => b.onclick = e => { e.stopPropagation(); toggleFav(b.dataset.fav); });
  renderQuick();
}
function toggleCountry(cc) {
  haptic(); S.openCc = S.openCc || new Set();
  if (S.openCc.has(cc)) S.openCc.delete(cc); else { S.openCc.add(cc); pingLocs(LOCS.filter(l => l.cc === cc && S.lping[l.id] == null).map(l => l.id)); }
  renderLocations();
}
function toggleFav(id) {
  haptic(); const f = new Set(S.settings.favs || []); f.has(id) ? f.delete(id) : f.add(id);
  S.settings.favs = [...f]; N.saveSettings(JSON.stringify(S.settings)); renderLocations();
}
$$("#locTabs button").forEach(b => b.onclick = () => { S.ltab = b.dataset.lt; haptic(); renderLocations(); });
function renderQuick() {
  const sel = S.settings.location || "best", lg = lang();
  const ids = ["best", ...(S.settings.recent || []).filter(id => locOf(id)).slice(0, 4)];
  $("#quickLocs").innerHTML = ids.map(id => { const l = locOf(id);
    return `<button class="qc${sel === id ? " on" : ""}" data-q="${id}">${flagImg(l ? l.cc : "")}<span>${esc(l ? l.city[lg] : t("bestLoc"))}</span></button>`; }).join("");
  $$("#quickLocs [data-q]").forEach(b => b.onclick = () => chooseLocation(b.dataset.q, true));
}
$("#bestLoc").onclick = () => chooseLocation("best");
$("#locSearch").addEventListener("input", renderLocations);
function chooseLocation(id, stay) {
  haptic();
  const prev = S.settings.location || "best";
  S.settings.location = id;
  if (id !== "best") S.settings.recent = [id, ...(S.settings.recent || []).filter(x => x !== id)].slice(0, 8);
  N.saveSettings(JSON.stringify(S.settings));
  renderLocations(); renderState();
  if (!stay && OS === "android") setTimeout(() => go("home"), 200);
  if (prev === id) return;
  if (S.state === "connected" || S.state === "connecting" || S.state === "reconnecting") {
    toast(t("locChanged")); S.reconnectTo = true; N.disconnect();
  }
}
async function pingLocs(ids) {
  const p = current(); if (!p || !ids.length) return;
  ids.forEach(id => { S.lping[id] = null; });
  let i = 0;
  const worker = async () => { while (i < ids.length) { const id = ids[i++];
    const r = await call("probe", JSON.stringify(Object.assign({}, p, id === "best" ? { trace: true } : { loc: id })));
    S.lping[id] = r && r.ok ? r.rtt : -1; renderLocations(); } };
  await Promise.all([worker(), worker(), worker()]);
  renderState();
}
function pingLocations() { pingLocs(["best", ...[...(S.openCc || [])].flatMap(cc => LOCS.filter(l => l.cc === cc).map(l => l.id)), ...(S.settings.favs || [])].filter((x, i, a) => a.indexOf(x) === i)); }
$("#pingLocs").addEventListener("click", () => { haptic(); pingLocations(); });
async function fetchExit() {
  const p = current(); if (!p) return;
  const L0 = curLoc();
  const r = await call("probe", JSON.stringify(Object.assign({}, p, L0 ? { loc: L0.id } : { trace: true })));
  if (S.state === "connected" && r && r.ok && r.ip) { S.exit = { ip: r.ip, country: r.country || "" }; renderState(); }
}
function askFallback() {
  const L0 = locOf(S.tried); if (!L0 || S.sheet) return;
  openSheet(`<h2>${esc(t("failTitle").replace("{0}", L0.city[lang()]))}</h2><p class="sub">${esc(t("failSub"))}</p>
    <div class="fb">${flagImg(L0.cc)}<b>${esc(L0.city[lang()])}</b><em>${esc(L0.country[lang()])}</em></div>
    <div class="btns col"><button class="btn pri" data-best>${flagImg("")}<span>${esc(t("useBest"))}</span></button><button class="btn" data-retry>${esc(t("retry"))}</button></div>`, b => {
    $("[data-retry]", b).onclick = () => { closeSheet(); doConnect(); };
    $("[data-best]", b).onclick = () => { closeSheet(); S.settings.location = "best"; N.saveSettings(JSON.stringify(S.settings)); renderLocations(); doConnect(); };
  });
}

// ───────── profiles ─────────
function loadProfiles() {
  try { S.profiles = JSON.parse(N.profiles()) || []; } catch (e) { S.profiles = []; }
  S.sel = N.selected() || (S.profiles[0] && S.profiles[0].id) || "";
}
function saveProfiles() { N.saveProfiles(JSON.stringify(S.profiles)); }

function renderProfiles() {
  const list = $("#profList");
  $("#profEmpty").classList.toggle("hide", S.profiles.length > 0);
  list.innerHTML = S.profiles.map(p => {
    const ms = S.lat[p.id];
    const lat = ms === undefined ? "" : ms === null ? '<span class="spin"></span>' : ms < 0 ? "✕" : ms + " ms";
    return `<div class="pi ${p.id === S.sel ? "sel" : ""}" data-id="${esc(p.id)}">
      <span class="radio"><svg viewBox="0 0 24 24"><use href="#i-check"/></svg></span>
      <span class="lt"><b>${esc(p.name)}</b><em>${esc(host(p.url))}</em>
        <span class="tags">${p.cleanIp ? `<span class="tag cy">IP ${esc(p.cleanIp.split(",")[0])}</span>` : ""}${p.sni ? `<span class="tag">SNI</span>` : ""}<span class="tag">tun/v1</span></span></span>
      <span class="lat ${latClass(ms)}">${lat}</span>
      <button class="more" data-more="${esc(p.id)}" aria-label="more"><svg viewBox="0 0 24 24"><use href="#i-dots"/></svg></button></div>`;
  }).join("");
  const scored = S.profiles.filter(p => S.lat[p.id] > 0).sort((a, b) => S.lat[a.id] - S.lat[b.id]);
  $("#bestBox").classList.toggle("hide", scored.length < 2);
  if (scored.length >= 2) { $("#bestName").textContent = scored[0].name + " · " + S.lat[scored[0].id] + " ms"; $("#useBest").dataset.id = scored[0].id; }
}

$("#profList").addEventListener("click", e => {
  const more = e.target.closest("[data-more]");
  if (more) { e.stopPropagation(); profileMenu(more.dataset.more); return; }
  const pi = e.target.closest(".pi");
  if (pi) selectProfile(pi.dataset.id);
});
$("#useBest").addEventListener("click", e => selectProfile(e.currentTarget.dataset.id));

function selectProfile(id) {
  if (id === S.sel) { go("home"); return; }
  haptic();
  S.sel = id; N.select(id);
  renderProfiles(); renderState();
  setTimeout(() => go("home"), 220);
}

async function probe(p) {
  S.lat[p.id] = null; renderProfiles();
  const r = await call("probe", JSON.stringify(p));
  S.lat[p.id] = r && r.ok ? r.rtt : -1;
  renderProfiles(); renderState();
}
$("#pingAll").addEventListener("click", () => { haptic(); S.profiles.forEach(probe); });

function profileMenu(id) {
  const p = S.profiles.find(x => x.id === id); if (!p) return;
  openSheet(`<h2>${esc(p.name)}</h2><p class="sub" dir="ltr">${esc(host(p.url))}</p>
    <button class="opt" data-a="ping"><svg viewBox="0 0 24 24"><use href="#i-bolt"/></svg>${t("ping")}</button>
    <button class="opt" data-a="edit"><svg viewBox="0 0 24 24"><use href="#i-tools"/></svg>${t("edit")}</button>
    <button class="opt" data-a="share"><svg viewBox="0 0 24 24"><use href="#i-paste"/></svg>${t("share")}</button>
    <button class="opt danger" data-a="del"><svg viewBox="0 0 24 24"><use href="#i-alert"/></svg>${t("del")}</button>`, body => {
    body.addEventListener("click", e => {
      const a = e.target.closest("[data-a]"); if (!a) return;
      if (a.dataset.a === "ping") { closeSheet(); probe(p); }
      if (a.dataset.a === "edit") editProfile(p);
      if (a.dataset.a === "share") { closeSheet(); const { id, added, ...pub } = p; N.share(JSON.stringify(Object.assign({ type: "nimbus-profile" }, pub))); }
      if (a.dataset.a === "del") confirmDelete(p);
    });
  });
}

function confirmDelete(p) {
  openSheet(`<h2>${t("delConfirm")}</h2><p class="sub">${esc(p.name)}</p><div class="btns"><button class="btn" data-x>${t("cancel")}</button><button class="btn danger" data-y>${t("del")}</button></div>`, b => {
    $("[data-x]", b).onclick = closeSheet;
    $("[data-y]", b).onclick = () => {
      S.profiles = S.profiles.filter(x => x.id !== p.id); saveProfiles();
      if (S.sel === p.id) { S.sel = S.profiles[0] ? S.profiles[0].id : ""; N.select(S.sel); }
      closeSheet(); renderProfiles(); renderState(); toast(t("deleted"));
    };
  });
}

function editProfile(p) {
  openSheet(`<h2>${t("edit")}</h2>
    <div class="field"><label>${t("name")}</label><input class="inp" id="eName" value="${esc(p.name)}" maxlength="32"></div>
    <div class="field"><label>${t("cleanIp")}</label><input class="inp" id="eIp" dir="ltr" value="${esc(p.cleanIp || "")}" placeholder="104.17.x.x"></div>
    <div class="field"><label>${t("sni")}</label><input class="inp" id="eSni" dir="ltr" value="${esc(p.sni || "")}" placeholder="${esc(host(p.url))}"></div>
    <div class="btns"><button class="btn" data-x>${t("cancel")}</button><button class="btn pri" data-y>${t("save")}</button></div>`, b => {
    $("[data-x]", b).onclick = closeSheet;
    $("[data-y]", b).onclick = () => {
      p.name = $("#eName").value.trim() || p.name;
      p.cleanIp = $("#eIp").value.replace(/[^0-9a-fA-F.:,]/g, "");
      p.sni = $("#eSni").value.trim().replace(/[^a-zA-Z0-9.-]/g, "");
      saveProfiles(); closeSheet(); renderProfiles(); renderState();
      toast(S.state === "connected" && p.id === S.sel ? t("reconnectNeeded") : t("saved"));
    };
  });
}

function openImport(prefill = "") {
  openSheet(`<h2>${t("importTitle")}</h2><p class="sub">${t("importSub")}</p>
    <textarea class="inp" id="impTxt" placeholder="https://your-domain/nimbus/config.json?key=…">${esc(prefill)}</textarea>
    <div class="btns"><button class="btn" id="impPaste"><svg viewBox="0 0 24 24" width="18" height="18"><use href="#i-paste"/></svg>${t("paste")}</button><button class="btn pri" id="impGo">${t("importBtn")}</button></div>`, b => {
    $("#impPaste").onclick = () => { const c = N.clipboard(); if (c) $("#impTxt").value = c; };
    $("#impGo").onclick = async () => {
      const v = $("#impTxt").value.trim(); if (!v) return;
      const btn = $("#impGo"); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
      const r = await call("importProfile", v);
      btn.disabled = false; btn.textContent = t("importBtn");
      if (!r || !r.ok) { toast(t("err_" + ((r && r.error) || "invalid")) || t("err_invalid")); return; }
      S.profiles.push(r.profile); saveProfiles();
      if (!S.sel) { S.sel = r.profile.id; N.select(S.sel); }
      closeSheet(); renderProfiles(); renderState(); toast(t("importOk")); haptic();
      probe(r.profile);
    };
  });
}
$("#addBtn").addEventListener("click", () => openImport());
$("#addBtn2").addEventListener("click", () => openImport());

// ───────── tools ─────────
$("#scanBtn").addEventListener("click", async () => {
  const p = current(); if (!p) { toast(t("connectFirst")); return; }
  const btn = $("#scanBtn"); btn.disabled = true; btn.textContent = t("scanning");
  $("#scanProg").classList.remove("hide"); $("#scanBar").style.width = "0%"; $("#scanTxt").textContent = ""; $("#scanRes").innerHTML = "";
  const r = await call("scan", JSON.stringify(p));
  btn.disabled = false; btn.textContent = t("startScan"); $("#scanProg").classList.add("hide");
  const ips = (r && r.ips) || [];
  if (!ips.length) { $("#scanRes").innerHTML = `<div class="rr"><span class="n" style="color:var(--tx2)">${t("scanNone")}</span></div>`; return; }
  $("#scanRes").innerHTML = ips.map(x => `<div class="rr"><span class="ip">${esc(x.ip)}</span>
    <span class="tag ${x.ok ? "ok" : ""}">${x.ok ? t("tunnelOk") : t("tlsOnly")}</span>
    <span class="lat ${latClass(x.tls)}">${x.tls} ms</span><button class="mini" data-ip="${esc(x.ip)}">${t("use")}</button></div>`).join("");
});
$("#scanRes").addEventListener("click", e => {
  const b = e.target.closest("[data-ip]"); if (!b) return;
  const p = current(); if (!p) return;
  p.cleanIp = b.dataset.ip; saveProfiles(); renderProfiles(); renderState(); haptic();
  toast(S.state === "connected" ? t("reconnectNeeded") : t("applied"));
});

$("#diagBtn").addEventListener("click", async () => {
  const p = current(); if (!p) { toast(t("connectFirst")); return; }
  const btn = $("#diagBtn"); btn.disabled = true; btn.innerHTML = `<span class="spin"></span>${t("testing")}`;
  $("#diagRes").innerHTML = "";
  const r = await call("selftest", JSON.stringify(p));
  btn.disabled = false; btn.textContent = t("runDiag");
  const tests = (r && r.tests) || [];
  if (!tests.length) { $("#diagRes").innerHTML = `<div class="rr"><span class="n">${esc((r && r.m) || t("failed"))}</span></div>`; return; }
  $("#diagRes").innerHTML = tests.map(x => `<div class="rr"><span class="n">${esc(x.name)}<small>${esc(x.ok ? x.status : (x.err || t("failed")))}</small></span>
    <span class="tag ${x.ok ? "ok" : "err"}">${x.ok ? "OK" : "✕"}</span><span class="lat ${x.ok ? latClass(x.ms / 4) : "r"}">${x.ms ? x.ms + " ms" : ""}</span></div>`).join("");
});

function renderUsage() {
  let tot = 0; try { tot = JSON.parse(N.totals()).total || 0; } catch (e) {}
  S.total = Math.max(S.total, tot);
  $("#usageTxt").textContent = t("usageOf") + size(S.total);
  $("#totTxt").textContent = size(S.total);
}
$("#resetUsage").addEventListener("click", () => { N.resetTotals(); S.total = 0; renderUsage(); toast(t("done")); });

// ───────── settings ─────────
function loadSettings() { try { S.settings = JSON.parse(N.settings()); } catch (e) { S.settings = {}; } }
function saveSettings(k, v, live) {
  S.settings[k] = v; N.saveSettings(JSON.stringify(S.settings)); haptic();
  if (k === "lang") applyLang();
  if (!live && S.state === "connected") toast(t("reconnectNeeded"));
}
const LIVE = new Set(["lang", "haptics", "autoConnect", "autoReconnect", "autostart"]);

function renderSettings() {
  $$(".sw[data-key]").forEach(el => { el.checked = !!S.settings[el.dataset.key]; });
  $$(".seg[data-key]").forEach(seg => $$("button", seg).forEach(b => b.classList.toggle("on", String(S.settings[seg.dataset.key]) === b.dataset.v)));
  $$(".step[data-key]").forEach(st => { $("b", st).textContent = S.settings[st.dataset.key]; });
  $(".inp[data-key=doh]").value = S.settings.doh || "";
  $("#splitSub").textContent = t("split_" + (S.settings.splitMode || "off"));
  let n = 0; try { n = JSON.parse(N.splitApps()).length; } catch (e) {}
  $("#appsCount").textContent = n + " " + t("appsSel");
  $("#appsBtn").style.opacity = S.settings.splitMode === "off" ? .45 : 1;
  renderUpdate(); { const sv = document.getElementById("sideVer"); if (sv) sv.textContent = "v" + N.version(); }
  if (OS !== "android") {
    if (OS === "linux") $("#autostartLbl").textContent = t("autostartLinux");
    $("#modeSub").textContent = t(S.settings.mode === "tun" ? "modeTunSub" : "modeProxySub");
    $("#portTxt").textContent = "127.0.0.1:" + (S.settings.proxyPort || 10808);
  }
}
$$(".sw[data-key]").forEach(el => el.addEventListener("change", () => saveSettings(el.dataset.key, el.checked, LIVE.has(el.dataset.key))));
$$(".seg[data-key]").forEach(seg => seg.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const v = seg.dataset.num ? +b.dataset.v : b.dataset.v;
  saveSettings(seg.dataset.key, v, LIVE.has(seg.dataset.key)); renderSettings();
}));
$$(".step[data-key]").forEach(st => st.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const k = st.dataset.key, v = Math.min(+st.dataset.max, Math.max(+st.dataset.min, (+S.settings[k] || 0) + +b.dataset.d));
  saveSettings(k, v); renderSettings();
}));
$(".inp[data-key=doh]").addEventListener("change", e => { const v = e.target.value.trim(); if (v && !/^https:\/\/[^\s]+$/.test(v)) { toast("https://…"); return; } saveSettings("doh", v); });
$("#killBtn").addEventListener("click", () => N.openVpnSettings());
$("#appsBtn").addEventListener("click", openApps);

async function openApps() {
  let sel = new Set(); try { sel = new Set(JSON.parse(N.splitApps())); } catch (e) {}
  openSheet(`<h2>${t("chooseApps")}</h2><p class="sub">${t("split_" + (S.settings.splitMode === "off" ? "include" : S.settings.splitMode))}</p>
    <div class="search"><svg viewBox="0 0 24 24"><use href="#i-search"/></svg><input class="inp" id="appQ" placeholder="${t("searchApps")}"></div>
    <div id="appList"><div style="display:grid;place-items:center;padding:40px"><span class="spin"></span></div></div>
    <div class="btns"><button class="btn pri" id="appsDone">${t("done")}</button></div>`, async b => {
    if (!S.apps) S.apps = await call("apps");
    const list = $("#appList", b);
    const draw = q => {
      const items = S.apps.filter(a => !q || a.name.toLowerCase().includes(q) || a.pkg.includes(q))
        .sort((a, c) => (sel.has(c.pkg) - sel.has(a.pkg)));
      list.innerHTML = items.map(a => `<label class="app"><img data-icon="${esc(a.pkg)}" alt=""><span class="n"><b>${esc(a.name)}</b><small>${esc(a.pkg)}</small></span><input type="checkbox" data-pkg="${esc(a.pkg)}" ${sel.has(a.pkg) ? "checked" : ""}></label>`).join("");
      loadIcons(list);
    };
    draw("");
    $("#appQ", b).addEventListener("input", e => draw(e.target.value.trim().toLowerCase()));
    list.addEventListener("change", e => { const p = e.target.dataset.pkg; if (!p) return; e.target.checked ? sel.add(p) : sel.delete(p); haptic(); });
    $("#appsDone", b).onclick = () => { N.saveSplitApps(JSON.stringify([...sel])); closeSheet(); renderSettings(); if (S.state === "connected") toast(t("reconnectNeeded")); };
  });
}
const iconCache = {};
function loadIcons(root) {
  const io = new IntersectionObserver(ents => ents.forEach(async en => {
    if (!en.isIntersecting) return; io.unobserve(en.target);
    const pkg = en.target.dataset.icon;
    if (!(pkg in iconCache)) iconCache[pkg] = await call("appIcon", pkg);
    if (iconCache[pkg]) en.target.src = iconCache[pkg];
  }), { root: $("#sheet") });
  $$("img[data-icon]", root).forEach(i => io.observe(i));
}

// ───────── sheet ─────────
function openSheet(html, init) {
  $("#sheetBody").innerHTML = html;
  $("#scrim").classList.add("on"); $("#sheet").classList.add("on"); $("#sheet").scrollTop = 0;
  S.sheet = true; haptic();
  if (init) init($("#sheetBody"));
}
function closeSheet() { $("#scrim").classList.remove("on"); $("#sheet").classList.remove("on"); S.sheet = null; }
$("#scrim").addEventListener("click", closeSheet);
(() => { // drag down to dismiss
  let y0 = null, dy = 0; const sh = $("#sheet");
  sh.addEventListener("touchstart", e => { if (sh.scrollTop <= 0) { y0 = e.touches[0].clientY; dy = 0; sh.style.transition = "none"; } }, { passive: true });
  sh.addEventListener("touchmove", e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 0) sh.style.transform = `translateY(${dy}px)`; }, { passive: true });
  sh.addEventListener("touchend", () => { if (y0 == null) return; sh.style.transition = ""; sh.style.transform = ""; if (dy > 110) closeSheet(); y0 = null; });
})();

// ───────── public API used by the native side ─────────
const UI = window.NimbusUI = {
  event(ev) {
    if (!ev) return;
    if (ev.t === "state") {
      const prev = S.state;
      S.state = ev.s || "disconnected"; S.msg = ev.m || ""; if (ev.since) S.since = ev.since; if (ev.rtt >= 0) S.rtt = ev.rtt;
      if (S.state !== "connected") S.session = 0;
      if (prev !== S.state && (S.state === "connected" || S.state === "error")) haptic();
      if (prev !== "connected" && S.state === "connected") { S.exit = null; setTimeout(fetchExit, 600); }
      if (S.state === "error" && S.tried && S.tried !== "best") askFallback();
      if (S.state === "disconnected" && S.reconnectTo) { S.reconnectTo = false; setTimeout(doConnect, 300); }
      renderState(); tick();
    } else if (ev.t === "stats") {
      S.rates.push([ev.rateUp || 0, ev.rateDown || 0]); if (S.rates.length > 90) S.rates.shift();
      setRate("#dlTxt", "#dlU", ev.rateDown || 0); setRate("#ulTxt", "#ulU", ev.rateUp || 0);
      S.session = (ev.up || 0) + (ev.down || 0);
      $("#sessTxt").textContent = size(S.session); $("#connTxt").textContent = ev.conns || 0;
      if (ev.total) { S.total = ev.total; $("#totTxt").textContent = size(S.total); }
      if (S.tab === "home") drawSpark();
    } else if (ev.t === "progress") {
      $("#scanBar").style.width = Math.round(100 * ev.done / ev.total) + "%";
      $("#scanTxt").textContent = `${ev.done}/${ev.total} · ${ev.found} ✓`;
    } else if (ev.t === "update") {
      S.updState = ev.s === "download" ? t("updDl").replace("{0}", ev.p) : ev.s === "installing" ? t("updInst") : ev.s === "restart" ? t("updRestart") : ev.s === "error" ? t("updErr") + " " + (ev.m || "") : "";
      renderUpdate();
    } else if (ev.t === "toast") {
      toast(t(ev.k));
    } else if (ev.t === "import") {
      go("loc"); setTimeout(() => openImport(ev.data), 250);
    }
  },
  reply(id, v) { const f = S.callbacks[id]; if (f) { delete S.callbacks[id]; f(v); } },
  insets(top, bottom) { const r = document.documentElement.style; r.setProperty("--top", Math.max(top, 12) + "px"); r.setProperty("--bot", bottom + "px"); },
  back() { if (S.sheet) { closeSheet(); return true; } if (S.tab !== "home") { go("home"); return true; } return false; },
};

// ───────── updates (in place: the app swaps itself, settings stay) ─────────
const UPDATE_URL = "https://dev.staffwind.ir/nimbus/version.json";
const newer = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkUpdate(manual) {
  try {
    const r = await fetch(UPDATE_URL + "?t=" + Date.now(), { cache: "no-store" }); const j = await r.json();
    const mine = N.version ? N.version() : "0";
    const kind = OS === "android" ? "android" : (N.installKind ? N.installKind() : "");
    const f = j.files && j.files[kind];
    if (f && newer(j.version, mine)) { S.update = { v: j.version, url: f.url, sha: f.sha256, notes: (j.notes || {})[lang()] || "" }; }
    else { S.update = null; if (manual) toast(t("upToDate")); }
  } catch (e) { if (manual) toast(t("updErr")); }
  renderUpdate();
}
function renderUpdate() {
  const u = S.update, bar = $("#updBar");
  bar.classList.toggle("hide", !u);
  if (u) { $("#updTitle").textContent = t("updAvail").replace("{0}", u.v); $("#updSub").textContent = S.updState || u.notes || t("updSub"); }
  $("#updRowSub").textContent = u ? t("updAvail").replace("{0}", u.v) : t("verCur").replace("{0}", N.version ? N.version() : "");
}
function startUpdate() {
  const u = S.update; if (!u) { checkUpdate(true); return; }
  haptic();
  if (OS === "android") { N.openUrl(u.url); return; }
  S.updState = t("updDl").replace("{0}", "0"); renderUpdate(); N.update(u.url, u.sha);
}
$("#updGo").onclick = startUpdate;
$("#updRow").onclick = startUpdate;
setTimeout(checkUpdate, 2500); setInterval(checkUpdate, 6 * 3600 * 1000);

// ───────── boot ─────────
loadSettings(); loadProfiles();
try { UI.event(JSON.parse(N.state())); } catch (e) {}
applyLang();
if (OS !== "android") { S.tab = ""; go("home"); }
document.fonts && document.fonts.ready.then(() => drawSpark());
addEventListener("resize", drawSpark);
if (!window.NimbusNative) { UI.insets(28, 0); }
})();
