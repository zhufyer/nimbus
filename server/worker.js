/**
 * Nimbus — encrypted WebSocket tunnel on Cloudflare Workers.
 *
 * Wire protocol is unchanged (tun/v1), so existing app profiles keep working.
 *
 *   wss://<host>/nimbus/            tunnel (base path set by BASE_PATHS, default /nimbus)
 *   GET  /nimbus/panel?key=         profile panel
 *   GET  /nimbus/config.json?key=   profile file for the app
 *   GET  /nimbus/test?key=&t=       connectivity test (direct vs relay)
 *   GET  /nimbus/pubkey             server identity public key
 *   POST /nimbus/dns-query          DNS (wire format)
 *   GET  /nimbus/health             liveness
 *
 * Handshake: client ECDH P-256 + nonce, authenticated with HMAC(PSK); server answers with
 * its own ephemeral key + nonce, signed by IDENTITY_KEY (ECDSA P-256). HKDF-SHA256 derives
 * two AES-256-GCM keys; every frame carries a 64-bit sequence number used as IV + AAD.
 *
 * Egress: cloudflare:sockets connect(). Cloudflare's own IP ranges (and hosts that fail
 * direct) go through an optional TCP relay (RELAY_URL, e.g. the Supabase function in /relay). Unknown hosts race direct vs
 * relay after a short head start ("happy eyeballs"), and the winner is remembered.
 *
 * Secrets: IDENTITY_KEY (JWK), PSK (hex), PANEL_TOKEN, RELAY_TOKEN
 * Vars:    RELAY_URL (optional TCP relay), BASE_PATHS, DIRECT_HEADSTART_MS, CONNECT_TIMEOUT_MS
 * Binding: DNS (optional service binding to a DoH worker; otherwise DNS-over-TCP to public resolvers)
 */
import { connect } from "cloudflare:sockets";
import { PANEL_HTML, HOME_HTML } from "./ui.js";

const enc = new TextEncoder();
const INFO_TUN = enc.encode("tun/v1");
const HELLO = enc.encode("hello");
const basesOf = env => String(env.BASE_PATHS || "/nimbus").split(",").map(s => "/" + s.trim().replace(/^\/+|\/+$/g, "")).filter(s => s.length > 1);

// Frame types (outer)            Commands (inner, encrypted)
const F_HELLO = 1, F_SERVER = 2, F_DATA = 3;
const C_CONNECT = 1, C_DATA = 2, C_CLOSE = 3, C_PING = 4, C_PONG = 5;

// ───────────── byte helpers ─────────────
const hex = b => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
const unhex = s => { const o = new Uint8Array(s.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16); return o; };
function concat(...parts) { let n = 0; for (const p of parts) n += p.length; const o = new Uint8Array(n); let off = 0; for (const p of parts) { o.set(p, off); off += p.length; } return o; }
function u64(n) { const o = new Uint8Array(8); new DataView(o.buffer).setBigUint64(0, BigInt(n)); return o; }
function frame(type, body) { const o = new Uint8Array(5 + body.length); o[0] = type; new DataView(o.buffer).setUint32(1, body.length); o.set(body, 5); return o; }
function unframe(b) {
  if (b.length < 5) throw new Error("frame too short");
  if (new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(1) !== b.length - 5) throw new Error("frame length mismatch");
  return [b[0], b.subarray(5)];
}
function ctEqual(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }
function derInt(b) { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; let o = b.slice(i); if (o[0] & 0x80) o = concat(new Uint8Array([0]), o); return o; }
function rawSigToDer(sig) { const r = derInt(sig.slice(0, 32)), s = derInt(sig.slice(32, 64)); const seq = concat(new Uint8Array([2, r.length]), r, new Uint8Array([2, s.length]), s); return concat(new Uint8Array([0x30, seq.length]), seq); }
const withTimeout = (p, ms, msg = "timeout") => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error(msg)), ms); p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }); });

// ───────────── crypto ─────────────
async function hmac(key, data) { const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return new Uint8Array(await crypto.subtle.sign("HMAC", k, data)); }
async function hkdf(ikm, salt, info, len) { const k = await crypto.subtle.importKey("raw", ikm, { name: "HKDF" }, false, ["deriveBits"]); return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, 8 * len)); }
const aesKey = raw => crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
const seal = async (k, iv, aad, pt) => new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, k, pt));
const open = async (k, iv, aad, ct) => new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad }, k, ct));

// Per-isolate caches (survive across requests in the same isolate)
let IDENTITY = null, PSK_CACHE = null;
async function identity(env) {
  if (IDENTITY) return IDENTITY;
  const jwk = JSON.parse(env.IDENTITY_KEY);
  const priv = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const pub = await crypto.subtle.importKey("jwk", { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, { name: "ECDSA", namedCurve: "P-256" }, true, []);
  IDENTITY = { priv, pubRaw: new Uint8Array(await crypto.subtle.exportKey("raw", pub)) };
  return IDENTITY;
}
const psk = env => (PSK_CACHE ??= unhex(env.PSK || ""));

// ───────────── egress: direct, relay, race ─────────────
// Cloudflare IPv4 ranges: Workers' connect() cannot reach these, so they go straight to the relay.
const CF_V4 = ["173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22"]
  .map(c => { const [ip, bits] = c.split("/"); return [ip4num(ip), bits === "0" ? 0 : (~0 << (32 - +bits)) >>> 0]; });
function ip4num(ip) { const p = ip.split("."); if (p.length !== 4) return null; let n = 0; for (const x of p) { const v = +x; if (!(v >= 0 && v <= 255) || x === "") return null; n = n * 256 + v; } return n >>> 0; }
function isCloudflareIp(host) { const n = ip4num(host); return n !== null && CF_V4.some(([net, mask]) => ((n & mask) >>> 0) === net); }
function isCloudflareV6(host) { const h = host.replace(/^\[|\]$/g, "").toLowerCase(); return /^2606:4700:|^2803:f800:|^2405:b500:|^2405:8100:|^2a06:98c[0-7]:|^2c0f:f248:|^2400:cb00:/.test(h); }

const ROUTE_MEMO = new Map(); // host -> { via: "relay"|"direct", until }
const MEMO_TTL = 10 * 60 * 1000;
const memoGet = h => { const m = ROUTE_MEMO.get(h); if (m && m.until > Date.now()) return m.via; ROUTE_MEMO.delete(h); return null; };
const memoSet = (h, via) => { if (ROUTE_MEMO.size > 2000) ROUTE_MEMO.clear(); ROUTE_MEMO.set(h, { via, until: Date.now() + MEMO_TTL }); };

function acceptWs(ws) { if (typeof ws.accept === "function") ws.accept(); try { ws.binaryType = "arraybuffer"; } catch {} }
async function openRelayWs(url, headers) {
  const h = Object.assign({ Upgrade: "websocket" }, headers);
  let res = await fetch(url, { headers: h });
  if (res.status === 503) { // cold start: wait as told, once
    const wait = Math.min(Number(res.headers.get("Retry-After") || "5"), 45);
    await new Promise(r => setTimeout(r, wait * 1000));
    res = await fetch(url, { headers: h });
  }
  if (!res.webSocket) throw new Error("relay upgrade failed: HTTP " + res.status);
  acceptWs(res.webSocket);
  return res.webSocket;
}
// Wraps a relay WebSocket as a socket-like {readable, writable, close}.
function wsAsSocket(ws) {
  return {
    via: "relay",
    readable: new ReadableStream({
      start(c) {
        ws.addEventListener("message", async e => { try { const d = e.data; c.enqueue(typeof d === "string" ? enc.encode(d) : d instanceof Blob ? new Uint8Array(await d.arrayBuffer()) : new Uint8Array(d)); } catch {} });
        ws.addEventListener("close", () => { try { c.close(); } catch {} });
        ws.addEventListener("error", () => { try { c.error(new Error("relay closed")); } catch {} });
      },
    }),
    writable: new WritableStream({
      write(chunk) { if (ws.readyState !== 1) throw new Error("relay not open"); ws.send(chunk); },
      close() { try { ws.close(1000, "bye"); } catch {} },
      abort(r) { try { ws.close(1011, String(r).slice(0, 100)); } catch {} },
    }),
    close() { try { ws.close(); } catch {} },
  };
}
async function viaRelay(target, env) {
  if (!env.RELAY_URL) throw new Error("no relay configured");
  return wsAsSocket(await openRelayWs(env.RELAY_URL, { "x-target": target, "x-relay-auth": env.RELAY_TOKEN || "" }));
}
async function viaDirect(hostname, port, timeoutMs) {
  const s = connect({ hostname, port });
  await withTimeout(s.opened, timeoutMs, "connect timeout");
  s.via = "direct";
  return s;
}

async function dial(host, port, env) {
  const target = `${host.includes(":") ? `[${host}]` : host}:${port}`;
  const timeout = +env.CONNECT_TIMEOUT_MS || 6000;
  const headstart = +env.DIRECT_HEADSTART_MS || 1200;
  const known = memoGet(host);
  if (isCloudflareIp(host) || isCloudflareV6(host) || known === "relay") {
    try { return await viaRelay(target, env); }
    catch (e) { if (known !== "relay") throw e; ROUTE_MEMO.delete(host); }
  }
  if (known === "direct" || !env.RELAY_URL) return viaDirect(host, port, timeout);

  // Race: direct first, relay joins after a head start or as soon as direct fails.
  return new Promise((resolve, reject) => {
    let done = false, fails = 0, relayStarted = false;
    const win = (sock, via) => { if (done) { try { sock.close(); } catch {} return; } done = true; memoSet(host, via); resolve(sock); };
    const lose = err => { if (++fails === 2 && !done) { done = true; reject(err); } };
    const startRelay = () => { if (relayStarted) return; relayStarted = true; viaRelay(target, env).then(s => win(s, "relay"), lose); };
    const t = setTimeout(startRelay, headstart);
    viaDirect(host, port, timeout).then(s => { clearTimeout(t); win(s, "direct"); }, e => { clearTimeout(t); startRelay(); lose(e); });
  });
}

// ───────────── DNS (for the app's DNS frames / endpoint) ─────────────
const TCP_RESOLVERS = ["8.8.8.8:53", "9.9.9.9:53", "208.67.222.222:53"];
function qname(msg) {
  try {
    const labels = []; let i = 12;
    for (;;) { const l = msg[i]; if (l === 0) { i++; break; } if ((l & 0xc0) === 0xc0) { i += 2; break; } if (l > 63 || i + 1 + l > msg.length) return null; labels.push(String.fromCharCode(...msg.subarray(i + 1, i + 1 + l))); i += 1 + l; }
    if (i + 4 > msg.length) return null;
    return { name: labels.join(".").toLowerCase(), type: (msg[i] << 8) | msg[i + 1], cls: (msg[i + 2] << 8) | msg[i + 3] };
  } catch { return null; }
}
function minTtl(msg) {
  let i = 12; const skip = () => { for (;;) { const l = msg[i]; if (l === 0) { i++; return; } if ((l & 0xc0) === 0xc0) { i += 2; return; } i += 1 + l; } };
  try { skip(); i += 4; const an = (msg[6] << 8) | msg[7]; let m = Infinity; for (let k = 0; k < an && (skip(), i + 10 <= msg.length); k++) { const ttl = ((msg[i + 4] << 24) | (msg[i + 5] << 16) | (msg[i + 6] << 8) | msg[i + 7]) >>> 0; const rd = (msg[i + 8] << 8) | msg[i + 9]; i += 10 + rd; if (ttl < m) m = ttl; } return m === Infinity ? 60 : m; } catch { return 60; }
}
async function dnsOverTcp(server, query, deadline) {
  const left = deadline - Date.now(); if (left < 300) return null;
  let s;
  try {
    s = connect(server); await withTimeout(s.opened, left);
    const w = s.writable.getWriter(), r = s.readable.getReader(); let buf = new Uint8Array(0);
    const need = async n => { while (buf.length < n) { const { done, value } = await r.read(); if (done) return null; if (value?.length) buf = concat(buf, value); } const o = buf.subarray(0, n); buf = buf.subarray(n); return o; };
    await w.write(concat(new Uint8Array([query.length >> 8, query.length & 255]), query));
    const lenB = await withTimeout(need(2), left); if (!lenB) return null;
    const len = (lenB[0] << 8) | lenB[1]; if (len < 12) return null;
    const body = await withTimeout(need(len), left);
    try { s.close(); } catch {}
    return body ? new Uint8Array(body) : null;
  } catch { try { s?.close(); } catch {} return null; }
}
function servfail(q) { const o = new Uint8Array(q); o[2] = 0x80 | (q[2] & 0x79); o[3] = 0x82; for (let i = 6; i < 12; i++) o[i] = 0; return o; }
async function resolveDns(query, env) {
  const q = qname(query);
  const key = q?.name ? new Request(`https://dns.nimbus/${encodeURIComponent(q.name)}/${q.type}/${q.cls}`) : null;
  if (key) { try { const hit = await caches.default.match(key); if (hit) { const a = new Uint8Array(await hit.arrayBuffer()); a[0] = query[0]; a[1] = query[1]; return a; } } catch {} }
  let ans = null;
  if (env.DNS) { // in-Cloudflare DoH via the DOT gateway (fastest path)
    try {
      const r = await withTimeout(env.DNS.fetch("https://dns.internal/dns-query", { method: "POST", headers: { "content-type": "application/dns-message", accept: "application/dns-message" }, body: query }), 3000);
      if (r.ok) ans = new Uint8Array(await r.arrayBuffer());
    } catch {}
  }
  if (!ans) { const dl = Date.now() + 4000; ans = (await Promise.all(TCP_RESOLVERS.map(s => dnsOverTcp(s, query, dl)))).find(Boolean) || null; }
  if (!ans) return servfail(query);
  if (key && !(ans[3] & 15) && ((ans[6] << 8) | ans[7]) > 0) {
    const ttl = Math.min(Math.max(minTtl(ans), 30), 300);
    try { await caches.default.put(key, new Response(ans, { headers: { "content-type": "application/dns-message", "cache-control": "public, max-age=" + ttl } })); } catch {}
  }
  return ans;
}

// ───────────── tunnel session ─────────────
function queue() { const items = []; let waiter = null; return { push(x) { if (waiter) { const w = waiter; waiter = null; w(x); } else items.push(x); }, pop: () => items.length ? Promise.resolve(items.shift()) : new Promise(r => (waiter = r)) }; }
function parseAddr(b) {
  const t = b[0];
  if (t === 1) return { host: `${b[1]}.${b[2]}.${b[3]}.${b[4]}`, port: (b[5] << 8) | b[6] };
  if (t === 3) { const l = b[1]; return { host: new TextDecoder().decode(b.subarray(2, 2 + l)), port: (b[2 + l] << 8) | b[3 + l] }; }
  if (t === 4) { const g = []; for (let i = 0; i < 8; i++) g.push(((b[1 + 2 * i] << 8) | b[2 + 2 * i]).toString(16)); return { host: g.join(":"), port: (b[17] << 8) | b[18] }; }
  throw new Error("bad address type");
}

async function tunnel(ws, env) {
  try {
    const inbox = queue();
    ws.addEventListener("message", e => inbox.push(e.data));
    ws.addEventListener("close", () => inbox.push(null));
    ws.addEventListener("error", () => inbox.push(null));

    const [id, key] = [await identity(env), psk(env)];
    const first = await inbox.pop(); if (!first) return;
    const [ft, hello] = unframe(new Uint8Array(first));
    if (ft !== F_HELLO || hello.length !== 113) return;
    const cPub = hello.subarray(0, 65), cNonce = hello.subarray(65, 81), cMac = hello.subarray(81, 113);
    if (!ctEqual(await hmac(key, concat(HELLO, cPub, cNonce)), cMac)) { ws.close(1008, "authentication failed"); return; }

    const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const sPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
    const sNonce = crypto.getRandomValues(new Uint8Array(16));
    const transcript = concat(hello, sPub, sNonce);
    const sig = rawSigToDer(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, id.priv, transcript)));
    ws.send(frame(F_SERVER, concat(sPub, sNonce, sig)));

    const peer = await crypto.subtle.importKey("raw", cPub, { name: "ECDH", namedCurve: "P-256" }, true, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, eph.privateKey, 256));
    const okm = await hkdf(shared, new Uint8Array(await crypto.subtle.digest("SHA-256", transcript)), INFO_TUN, 64);
    const kIn = await aesKey(okm.subarray(0, 32)), kOut = await aesKey(okm.subarray(32, 64));

    let sendSeq = 0, recvSeq = 0, sock = null, writer = null, pumping = false;
    // Serialize outgoing frames so sequence numbers stay in order even with concurrent senders.
    let sendChain = Promise.resolve();
    const send = pt => (sendChain = sendChain.then(async () => {
      const seq = sendSeq++; const n = u64(seq);
      const ct = await seal(kOut, concat(n, new Uint8Array(4)), n, pt);
      ws.send(frame(F_DATA, concat(n, ct)));
    }));
    const recv = async raw => {
      const [t, body] = unframe(raw);
      if (t !== F_DATA) throw new Error("unexpected frame");
      const seq = Number(new DataView(body.buffer, body.byteOffset, 8).getBigUint64(0));
      if (seq !== recvSeq) throw new Error("bad sequence");
      const n = u64(seq); recvSeq++;
      return open(kIn, concat(n, new Uint8Array(4)), n, body.subarray(8));
    };
    const pump = async s => {
      pumping = true;
      const reader = s.readable.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          await send(concat(new Uint8Array([C_DATA]), value));
        }
      } catch {} finally {
        try { await send(new Uint8Array([C_CLOSE])); } catch {}
        try { ws.close(1000, "done"); } catch {}
      }
    };

    for (;;) {
      const raw = await inbox.pop(); if (!raw) break;
      let pt; try { pt = await recv(new Uint8Array(raw)); } catch { break; }
      const cmd = pt[0], data = pt.subarray(1);
      if (cmd === C_CONNECT) {
        if (sock) { try { sock.close(); } catch {} }
        try { const { host, port } = parseAddr(data); sock = await dial(host, port, env); writer = sock.writable.getWriter(); if (!pumping) pump(sock); }
        catch { sock = null; writer = null; }
      } else if (cmd === C_DATA) {
        if (writer) { try { await writer.write(data); } catch {} }
        else await send(concat(new Uint8Array([C_DATA]), data)); // echo when no upstream (client probe)
      } else if (cmd === C_PING) await send(concat(new Uint8Array([C_PONG]), data));
      else if (cmd === C_CLOSE) break;
    }
    if (sock) { try { sock.close(); } catch {} }
  } catch (e) {
    console.log("tunnel error", e && e.stack || String(e));
    try { ws.close(1011, "error"); } catch {}
  }
}

// ───────────── HTTP ─────────────
const SEC = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store" };
const html = (body, status = 200) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...SEC, "x-robots-tag": "noindex" } });
const notFound = () => new Response("Not found", { status: 404, headers: SEC });
const authed = (url, env) => { const k = url.searchParams.get("key"); return !!k && ((!!env.PANEL_TOKEN && k === env.PANEL_TOKEN) ); };
const profileName = s => String(s || "").replace(/[^A-Za-z0-9 _-]/g, "").trim().slice(0, 32) || "Nimbus";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const base = basesOf(env).find(b => url.pathname === b || url.pathname.startsWith(b + "/"));
    if (!base) return notFound();
    const sub = url.pathname.slice(base.length) || "/";

    if ((request.headers.get("Upgrade") || "").toLowerCase() === "websocket") {
      if (sub !== "/") return notFound();
      const [client, server] = Object.values(new WebSocketPair());
      server.accept();
      server.binaryType = "arraybuffer"; // newer compat dates default to Blob
      tunnel(server, env);
      return new Response(null, { status: 101, webSocket: client });
    }

    switch (sub) {
      case "/": return html(HOME_HTML);
      case "/health": return Response.json({ ok: true, relay: !!env.RELAY_URL, dns: env.DNS ? "dot" : "tcp" }, { headers: SEC });
      case "/panel": return authed(url, env) ? html(PANEL_HTML) : notFound();
      case "/config.json": {
        if (!authed(url, env)) return notFound();
        try {
          const id = await identity(env);
          const p = { type: "nimbus-profile", name: profileName(url.searchParams.get("name")), url: `wss://${url.host}${base}/`, pub: hex(id.pubRaw), psk: env.PSK || "" };
          return new Response(JSON.stringify(p, null, 2), { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="nimbus-${p.name}.json"`, ...SEC } });
        } catch { return new Response("config error", { status: 500, headers: SEC }); }
      }
      case "/test": case "/_t": {
        if (!authed(url, env)) return notFound();
        const t = url.searchParams.get("t") || "104.18.36.146:443";
        const m = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(t); if (!m) return Response.json({ ok: false, err: "bad target" }, { status: 400 });
        const t0 = Date.now();
        try { const s = await dial(m[1], +m[2], env); const via = s.via; try { s.close(); } catch {} return Response.json({ ok: true, target: t, via, ms: Date.now() - t0 }, { headers: SEC }); }
        catch (e) { return Response.json({ ok: false, target: t, err: String(e?.message || e), ms: Date.now() - t0 }, { headers: SEC }); }
      }
      case "/pubkey":
        try { return Response.json({ pubkey: hex((await identity(env)).pubRaw), note: "pin this in the client" }, { headers: SEC }); }
        catch (e) { return Response.json({ error: "identity not configured" }, { status: 500 }); }
      case "/dns-query": {
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST", ...SEC } });
        const q = new Uint8Array(await request.arrayBuffer());
        if (q.length < 12 || q.length > 4096) return new Response("bad query", { status: 400, headers: SEC });
        return new Response(await resolveDns(q, env), { headers: { "content-type": "application/dns-message", ...SEC } });
      }
    }
    return notFound();
  },
};
