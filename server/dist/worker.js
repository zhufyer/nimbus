// worker.js
import { connect } from "cloudflare:sockets";

// ui.js
var MARK = `<svg viewBox="0 0 64 64" width="40" height="40" aria-hidden="true"><defs><linearGradient id="ng" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#21C9FF"/><stop offset=".5" stop-color="#287BFF"/><stop offset="1" stop-color="#793CFF"/></linearGradient></defs><path d="M18 44a12 12 0 0 1 1.6-23.9A16 16 0 0 1 50 26a9 9 0 0 1-2 17.8z" fill="none" stroke="url(#ng)" stroke-width="4.5" stroke-linejoin="round"/><path d="M22 35h20M26 28h14" stroke="#21C9FF" stroke-width="3.5" stroke-linecap="round"/></svg>`;
var CSS = `:root{--bg:#050B1A;--sf:#0D1732;--line:rgba(137,154,200,.16);--tx:#F4F6FF;--tx2:#899AC8;--blue:#287BFF;--cy:#21C9FF;--ok:#00D99B;--err:#FF4545;--warn:#FFB020}
*{box-sizing:border-box;margin:0;padding:0}html,body{background:var(--bg);color:var(--tx);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
body{min-height:100vh;background:radial-gradient(700px 420px at 85% -10%,rgba(121,60,255,.18),transparent 60%),radial-gradient(600px 400px at 10% 0,rgba(40,123,255,.14),transparent 60%),var(--bg);padding:28px 16px calc(40px + env(safe-area-inset-bottom))}
.w{max-width:620px;margin:0 auto}header{display:flex;align-items:center;gap:12px;margin-bottom:22px}h1{font-size:22px;letter-spacing:.2em}header p{color:var(--tx2);font-size:13px}
.c{background:linear-gradient(180deg,rgba(17,30,64,.85),rgba(13,23,50,.85));border:1px solid var(--line);border-radius:18px;padding:18px;margin-bottom:14px}
.lab{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--tx2);font-weight:600;margin-bottom:8px}
input{width:100%;padding:12px 14px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--tx);font-size:15px;min-height:46px}
.row{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
button,a.b{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 16px;border-radius:12px;border:1px solid var(--line);background:#111E40;color:var(--tx);font:600 14px inherit;font-family:inherit;cursor:pointer;text-decoration:none}
.pri{background:linear-gradient(135deg,#21C9FF,#287BFF 50%,#793CFF);border:0}
pre,.m{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
pre{background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:12px;margin-top:12px;font-size:12.5px;color:#C9D4F5;white-space:pre-wrap;word-break:break-all;max-height:280px;overflow:auto}
.kv{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--line);font-size:13.5px}.kv:last-child{border:0}.kv span{color:var(--tx2)}.kv b{font-weight:600;text-align:right;word-break:break-all}
.t{display:grid;grid-template-columns:1fr auto auto;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line);font-size:13.5px}.t:last-child{border:0}
.pill{font-size:11.5px;font-weight:700;padding:3px 10px;border-radius:999px;background:rgba(137,154,200,.14);color:var(--tx2)}.ok{background:rgba(0,217,155,.14);color:var(--ok)}.er{background:rgba(255,69,69,.14);color:var(--err)}.rl{background:rgba(33,201,255,.14);color:var(--cy)}
.hint{color:var(--tx2);font-size:12.5px;margin-top:10px}`;
var HOME_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nimbus</title><meta name="theme-color" content="#050B1A"><style>${CSS}.h{display:grid;place-items:center;min-height:70vh;text-align:center;gap:10px}</style></head>
<body><div class="w h"><div>${MARK}<h1 style="margin-top:10px">NIMBUS</h1><p style="color:var(--tx2)">Service online.</p></div></div></body></html>`;
var PANEL_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Nimbus \u2014 Panel</title><meta name="theme-color" content="#050B1A"><style>${CSS}</style></head>
<body><div class="w">
<header>${MARK}<div><h1>NIMBUS</h1><p>Encrypted tunnel on Cloudflare</p></div></header>

<div class="c"><div class="lab">Profile</div>
<input id="n" value="Nimbus" maxlength="32" placeholder="Profile name">
<div class="row"><button onclick="gen()">Preview</button><button class="pri" id="dl">Download profile</button><button id="cp">Copy link</button><a class="b" id="oa" href="#">Open in app</a></div>
<pre id="out" class="m">Profile JSON appears here.</pre>
<div class="hint">Nimbus app: tap Open in app, or Profiles \u2192 + \u2192 paste the copied link.</div></div>

<div class="c"><div class="lab">Connection</div>
<div class="kv"><span>Tunnel</span><b class="m" id="ep"></b></div>
<div class="kv"><span>Relay (Cloudflare sites)</span><b id="rl">\u2026</b></div>
<div class="kv"><span>DNS</span><b id="dn">\u2026</b></div></div>

<div class="c"><div class="lab">Connectivity test</div>
<div id="tests"></div>
<div class="row"><button class="pri" onclick="runTests()">Run test</button></div></div>
</div>
<script>
const key=new URLSearchParams(location.search).get("key")||"";
const base=location.pathname.replace(/\\/panel$/,"");
const cfgUrl=()=>new URL(base+"/config.json?key="+encodeURIComponent(key)+"&name="+encodeURIComponent(document.getElementById("n").value||"Nimbus"),location.href).href;
document.getElementById("ep").textContent="wss://"+location.host+base+"/";
document.getElementById("dl").onclick=()=>location.href=cfgUrl();
document.getElementById("oa").onclick=e=>{e.preventDefault();location.href="nimbus://import?url="+encodeURIComponent(cfgUrl())};
document.getElementById("cp").onclick=async e=>{try{await navigator.clipboard.writeText(cfgUrl());e.target.textContent="Copied"}catch{e.target.textContent="Copy failed"}setTimeout(()=>e.target.textContent="Copy link",1400)};
async function gen(){const o=document.getElementById("out");try{const r=await fetch(cfgUrl());o.textContent=r.ok?await r.text():"Error "+r.status+" \u2014 check the key."}catch(e){o.textContent="Error: "+e}}
fetch(base+"/health").then(r=>r.json()).then(h=>{document.getElementById("rl").textContent=h.relay?"Relay on":"Off";document.getElementById("dn").textContent=h.dns==="dot"?"DOT gateway (DoH)":"TCP resolvers"}).catch(()=>{});
const T=[["Cloudflare site","104.18.36.146:443"],["Google","www.google.com:443"],["Telegram","149.154.167.51:443"],["GitHub","github.com:443"]];
function rowHtml(n,t,p,cl){return '<div class="t"><div>'+n+'<div class="m" style="color:var(--tx2);font-size:12px">'+t+'</div></div><span class="pill '+cl+'">'+p+'</span><span class="m" id="ms'+btoa(t).replace(/=/g,"")+'"></span></div>'}
function runTests(){const box=document.getElementById("tests");box.innerHTML=T.map(([n,t])=>rowHtml(n,t,"Testing\u2026","")).join("");
T.forEach(async([n,t],i)=>{let res;try{res=await (await fetch(base+"/test?key="+encodeURIComponent(key)+"&t="+encodeURIComponent(t))).json()}catch(e){res={ok:false}}
const el=box.children[i];el.outerHTML=rowHtml(n,t,res.ok?(res.via==="relay"?"Relay":"Direct"):"Failed",res.ok?(res.via==="relay"?"rl":"ok"):"er").replace('"></span></div>','">'+(res.ms!=null?res.ms+" ms":"")+'</span></div>')})}
runTests();
<\/script></body></html>`;

// worker.js
var enc = new TextEncoder();
var INFO_TUN = enc.encode("tun/v1");
var HELLO = enc.encode("hello");
var basesOf = (env) => String(env.BASE_PATHS || "/nimbus").split(",").map((s) => "/" + s.trim().replace(/^\/+|\/+$/g, "")).filter((s) => s.length > 1);
var F_HELLO = 1;
var F_SERVER = 2;
var F_DATA = 3;
var C_CONNECT = 1;
var C_DATA = 2;
var C_CLOSE = 3;
var C_PING = 4;
var C_PONG = 5;
var hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
var unhex = (s) => {
  const o = new Uint8Array(s.length / 2);
  for (let i = 0; i < o.length; i++) o[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return o;
};
function concat(...parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const o = new Uint8Array(n);
  let off = 0;
  for (const p of parts) {
    o.set(p, off);
    off += p.length;
  }
  return o;
}
function u64(n) {
  const o = new Uint8Array(8);
  new DataView(o.buffer).setBigUint64(0, BigInt(n));
  return o;
}
function frame(type, body) {
  const o = new Uint8Array(5 + body.length);
  o[0] = type;
  new DataView(o.buffer).setUint32(1, body.length);
  o.set(body, 5);
  return o;
}
function unframe(b) {
  if (b.length < 5) throw new Error("frame too short");
  if (new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(1) !== b.length - 5) throw new Error("frame length mismatch");
  return [b[0], b.subarray(5)];
}
function ctEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
function derInt(b) {
  let i = 0;
  while (i < b.length - 1 && b[i] === 0) i++;
  let o = b.slice(i);
  if (o[0] & 128) o = concat(new Uint8Array([0]), o);
  return o;
}
function rawSigToDer(sig) {
  const r = derInt(sig.slice(0, 32)), s = derInt(sig.slice(32, 64));
  const seq = concat(new Uint8Array([2, r.length]), r, new Uint8Array([2, s.length]), s);
  return concat(new Uint8Array([48, seq.length]), seq);
}
var withTimeout = (p, ms, msg = "timeout") => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error(msg)), ms);
  p.then((v) => {
    clearTimeout(t);
    res(v);
  }, (e) => {
    clearTimeout(t);
    rej(e);
  });
});
async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}
async function hkdf(ikm, salt, info, len) {
  const k = await crypto.subtle.importKey("raw", ikm, { name: "HKDF" }, false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, 8 * len));
}
var aesKey = (raw) => crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
var seal = async (k, iv, aad, pt) => new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, k, pt));
var open = async (k, iv, aad, ct) => new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad }, k, ct));
var IDENTITY = null;
var PSK_CACHE = null;
async function identity(env) {
  if (IDENTITY) return IDENTITY;
  const jwk = JSON.parse(env.IDENTITY_KEY);
  const priv = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const pub = await crypto.subtle.importKey("jwk", { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, { name: "ECDSA", namedCurve: "P-256" }, true, []);
  IDENTITY = { priv, pubRaw: new Uint8Array(await crypto.subtle.exportKey("raw", pub)) };
  return IDENTITY;
}
var psk = (env) => PSK_CACHE ??= unhex(env.PSK || "");
var CF_V4 = ["173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22"].map((c) => {
  const [ip, bits] = c.split("/");
  return [ip4num(ip), bits === "0" ? 0 : ~0 << 32 - +bits >>> 0];
});
function ip4num(ip) {
  const p = ip.split(".");
  if (p.length !== 4) return null;
  let n = 0;
  for (const x of p) {
    const v = +x;
    if (!(v >= 0 && v <= 255) || x === "") return null;
    n = n * 256 + v;
  }
  return n >>> 0;
}
function isCloudflareIp(host) {
  const n = ip4num(host);
  return n !== null && CF_V4.some(([net, mask]) => (n & mask) >>> 0 === net);
}
function isCloudflareV6(host) {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  return /^2606:4700:|^2803:f800:|^2405:b500:|^2405:8100:|^2a06:98c[0-7]:|^2c0f:f248:|^2400:cb00:/.test(h);
}
var ROUTE_MEMO = /* @__PURE__ */ new Map();
var MEMO_TTL = 10 * 60 * 1e3;
var memoGet = (h) => {
  const m = ROUTE_MEMO.get(h);
  if (m && m.until > Date.now()) return m.via;
  ROUTE_MEMO.delete(h);
  return null;
};
var memoSet = (h, via) => {
  if (ROUTE_MEMO.size > 2e3) ROUTE_MEMO.clear();
  ROUTE_MEMO.set(h, { via, until: Date.now() + MEMO_TTL });
};
function acceptWs(ws) {
  if (typeof ws.accept === "function") ws.accept();
  try {
    ws.binaryType = "arraybuffer";
  } catch {
  }
}
async function openRelayWs(url, headers) {
  const h = Object.assign({ Upgrade: "websocket" }, headers);
  let res = await fetch(url, { headers: h });
  if (res.status === 503) {
    const wait = Math.min(Number(res.headers.get("Retry-After") || "5"), 45);
    await new Promise((r) => setTimeout(r, wait * 1e3));
    res = await fetch(url, { headers: h });
  }
  if (!res.webSocket) throw new Error("relay upgrade failed: HTTP " + res.status);
  acceptWs(res.webSocket);
  return res.webSocket;
}
function wsAsSocket(ws) {
  return {
    via: "relay",
    readable: new ReadableStream({
      start(c) {
        ws.addEventListener("message", async (e) => {
          try {
            const d = e.data;
            c.enqueue(typeof d === "string" ? enc.encode(d) : d instanceof Blob ? new Uint8Array(await d.arrayBuffer()) : new Uint8Array(d));
          } catch {
          }
        });
        ws.addEventListener("close", () => {
          try {
            c.close();
          } catch {
          }
        });
        ws.addEventListener("error", () => {
          try {
            c.error(new Error("relay closed"));
          } catch {
          }
        });
      }
    }),
    writable: new WritableStream({
      write(chunk) {
        if (ws.readyState !== 1) throw new Error("relay not open");
        ws.send(chunk);
      },
      close() {
        try {
          ws.close(1e3, "bye");
        } catch {
        }
      },
      abort(r) {
        try {
          ws.close(1011, String(r).slice(0, 100));
        } catch {
        }
      }
    }),
    close() {
      try {
        ws.close();
      } catch {
      }
    }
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
  const timeout = +env.CONNECT_TIMEOUT_MS || 6e3;
  const headstart = +env.DIRECT_HEADSTART_MS || 1200;
  const known = memoGet(host);
  if (isCloudflareIp(host) || isCloudflareV6(host) || known === "relay") {
    try {
      return await viaRelay(target, env);
    } catch (e) {
      if (known !== "relay") throw e;
      ROUTE_MEMO.delete(host);
    }
  }
  if (known === "direct" || !env.RELAY_URL) return viaDirect(host, port, timeout);
  return new Promise((resolve, reject) => {
    let done = false, fails = 0, relayStarted = false;
    const win = (sock, via) => {
      if (done) {
        try {
          sock.close();
        } catch {
        }
        return;
      }
      done = true;
      memoSet(host, via);
      resolve(sock);
    };
    const lose = (err) => {
      if (++fails === 2 && !done) {
        done = true;
        reject(err);
      }
    };
    const startRelay = () => {
      if (relayStarted) return;
      relayStarted = true;
      viaRelay(target, env).then((s) => win(s, "relay"), lose);
    };
    const t = setTimeout(startRelay, headstart);
    viaDirect(host, port, timeout).then((s) => {
      clearTimeout(t);
      win(s, "direct");
    }, (e) => {
      clearTimeout(t);
      startRelay();
      lose(e);
    });
  });
}
var TCP_RESOLVERS = ["8.8.8.8:53", "9.9.9.9:53", "208.67.222.222:53"];
function qname(msg) {
  try {
    const labels = [];
    let i = 12;
    for (; ; ) {
      const l = msg[i];
      if (l === 0) {
        i++;
        break;
      }
      if ((l & 192) === 192) {
        i += 2;
        break;
      }
      if (l > 63 || i + 1 + l > msg.length) return null;
      labels.push(String.fromCharCode(...msg.subarray(i + 1, i + 1 + l)));
      i += 1 + l;
    }
    if (i + 4 > msg.length) return null;
    return { name: labels.join(".").toLowerCase(), type: msg[i] << 8 | msg[i + 1], cls: msg[i + 2] << 8 | msg[i + 3] };
  } catch {
    return null;
  }
}
function minTtl(msg) {
  let i = 12;
  const skip = () => {
    for (; ; ) {
      const l = msg[i];
      if (l === 0) {
        i++;
        return;
      }
      if ((l & 192) === 192) {
        i += 2;
        return;
      }
      i += 1 + l;
    }
  };
  try {
    skip();
    i += 4;
    const an = msg[6] << 8 | msg[7];
    let m = Infinity;
    for (let k = 0; k < an && (skip(), i + 10 <= msg.length); k++) {
      const ttl = (msg[i + 4] << 24 | msg[i + 5] << 16 | msg[i + 6] << 8 | msg[i + 7]) >>> 0;
      const rd = msg[i + 8] << 8 | msg[i + 9];
      i += 10 + rd;
      if (ttl < m) m = ttl;
    }
    return m === Infinity ? 60 : m;
  } catch {
    return 60;
  }
}
async function dnsOverTcp(server, query, deadline) {
  const left = deadline - Date.now();
  if (left < 300) return null;
  let s;
  try {
    s = connect(server);
    await withTimeout(s.opened, left);
    const w = s.writable.getWriter(), r = s.readable.getReader();
    let buf = new Uint8Array(0);
    const need = async (n) => {
      while (buf.length < n) {
        const { done, value } = await r.read();
        if (done) return null;
        if (value?.length) buf = concat(buf, value);
      }
      const o = buf.subarray(0, n);
      buf = buf.subarray(n);
      return o;
    };
    await w.write(concat(new Uint8Array([query.length >> 8, query.length & 255]), query));
    const lenB = await withTimeout(need(2), left);
    if (!lenB) return null;
    const len = lenB[0] << 8 | lenB[1];
    if (len < 12) return null;
    const body = await withTimeout(need(len), left);
    try {
      s.close();
    } catch {
    }
    return body ? new Uint8Array(body) : null;
  } catch {
    try {
      s?.close();
    } catch {
    }
    return null;
  }
}
function servfail(q) {
  const o = new Uint8Array(q);
  o[2] = 128 | q[2] & 121;
  o[3] = 130;
  for (let i = 6; i < 12; i++) o[i] = 0;
  return o;
}
async function resolveDns(query, env) {
  const q = qname(query);
  const key = q?.name ? new Request(`https://dns.nimbus/${encodeURIComponent(q.name)}/${q.type}/${q.cls}`) : null;
  if (key) {
    try {
      const hit = await caches.default.match(key);
      if (hit) {
        const a = new Uint8Array(await hit.arrayBuffer());
        a[0] = query[0];
        a[1] = query[1];
        return a;
      }
    } catch {
    }
  }
  let ans = null;
  if (env.DNS) {
    try {
      const r = await withTimeout(env.DNS.fetch("https://dns.internal/dns-query", { method: "POST", headers: { "content-type": "application/dns-message", accept: "application/dns-message" }, body: query }), 3e3);
      if (r.ok) ans = new Uint8Array(await r.arrayBuffer());
    } catch {
    }
  }
  if (!ans) {
    const dl = Date.now() + 4e3;
    ans = (await Promise.all(TCP_RESOLVERS.map((s) => dnsOverTcp(s, query, dl)))).find(Boolean) || null;
  }
  if (!ans) return servfail(query);
  if (key && !(ans[3] & 15) && (ans[6] << 8 | ans[7]) > 0) {
    const ttl = Math.min(Math.max(minTtl(ans), 30), 300);
    try {
      await caches.default.put(key, new Response(ans, { headers: { "content-type": "application/dns-message", "cache-control": "public, max-age=" + ttl } }));
    } catch {
    }
  }
  return ans;
}
function queue() {
  const items = [];
  let waiter = null;
  return { push(x) {
    if (waiter) {
      const w = waiter;
      waiter = null;
      w(x);
    } else items.push(x);
  }, pop: () => items.length ? Promise.resolve(items.shift()) : new Promise((r) => waiter = r) };
}
function parseAddr(b) {
  const t = b[0];
  if (t === 1) return { host: `${b[1]}.${b[2]}.${b[3]}.${b[4]}`, port: b[5] << 8 | b[6] };
  if (t === 3) {
    const l = b[1];
    return { host: new TextDecoder().decode(b.subarray(2, 2 + l)), port: b[2 + l] << 8 | b[3 + l] };
  }
  if (t === 4) {
    const g = [];
    for (let i = 0; i < 8; i++) g.push((b[1 + 2 * i] << 8 | b[2 + 2 * i]).toString(16));
    return { host: g.join(":"), port: b[17] << 8 | b[18] };
  }
  throw new Error("bad address type");
}
async function tunnel(ws, env) {
  try {
    const inbox = queue();
    ws.addEventListener("message", (e) => inbox.push(e.data));
    ws.addEventListener("close", () => inbox.push(null));
    ws.addEventListener("error", () => inbox.push(null));
    const [id, key] = [await identity(env), psk(env)];
    const first = await inbox.pop();
    if (!first) return;
    const [ft, hello] = unframe(new Uint8Array(first));
    if (ft !== F_HELLO || hello.length !== 113) return;
    const cPub = hello.subarray(0, 65), cNonce = hello.subarray(65, 81), cMac = hello.subarray(81, 113);
    if (!ctEqual(await hmac(key, concat(HELLO, cPub, cNonce)), cMac)) {
      ws.close(1008, "authentication failed");
      return;
    }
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
    let sendChain = Promise.resolve();
    const send = (pt) => sendChain = sendChain.then(async () => {
      const seq = sendSeq++;
      const n = u64(seq);
      const ct = await seal(kOut, concat(n, new Uint8Array(4)), n, pt);
      ws.send(frame(F_DATA, concat(n, ct)));
    });
    const recv = async (raw) => {
      const [t, body] = unframe(raw);
      if (t !== F_DATA) throw new Error("unexpected frame");
      const seq = Number(new DataView(body.buffer, body.byteOffset, 8).getBigUint64(0));
      if (seq !== recvSeq) throw new Error("bad sequence");
      const n = u64(seq);
      recvSeq++;
      return open(kIn, concat(n, new Uint8Array(4)), n, body.subarray(8));
    };
    const pump = async (s) => {
      pumping = true;
      const reader = s.readable.getReader();
      try {
        for (; ; ) {
          const { done, value } = await reader.read();
          if (done) break;
          await send(concat(new Uint8Array([C_DATA]), value));
        }
      } catch {
      } finally {
        try {
          await send(new Uint8Array([C_CLOSE]));
        } catch {
        }
        try {
          ws.close(1e3, "done");
        } catch {
        }
      }
    };
    for (; ; ) {
      const raw = await inbox.pop();
      if (!raw) break;
      let pt;
      try {
        pt = await recv(new Uint8Array(raw));
      } catch {
        break;
      }
      const cmd = pt[0], data = pt.subarray(1);
      if (cmd === C_CONNECT) {
        if (sock) {
          try {
            sock.close();
          } catch {
          }
        }
        try {
          const { host, port } = parseAddr(data);
          sock = await dial(host, port, env);
          writer = sock.writable.getWriter();
          if (!pumping) pump(sock);
        } catch {
          sock = null;
          writer = null;
        }
      } else if (cmd === C_DATA) {
        if (writer) {
          try {
            await writer.write(data);
          } catch {
          }
        } else await send(concat(new Uint8Array([C_DATA]), data));
      } else if (cmd === C_PING) await send(concat(new Uint8Array([C_PONG]), data));
      else if (cmd === C_CLOSE) break;
    }
    if (sock) {
      try {
        sock.close();
      } catch {
      }
    }
  } catch (e) {
    console.log("tunnel error", e && e.stack || String(e));
    try {
      ws.close(1011, "error");
    } catch {
    }
  }
}
var SEC = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store" };
var html = (body, status = 200) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...SEC, "x-robots-tag": "noindex" } });
var notFound = () => new Response("Not found", { status: 404, headers: SEC });
var authed = (url, env) => {
  const k = url.searchParams.get("key");
  return !!k && (!!env.PANEL_TOKEN && k === env.PANEL_TOKEN);
};
var profileName = (s) => String(s || "").replace(/[^A-Za-z0-9 _-]/g, "").trim().slice(0, 32) || "Nimbus";
var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const base = basesOf(env).find((b) => url.pathname === b || url.pathname.startsWith(b + "/"));
    if (!base) return notFound();
    const sub = url.pathname.slice(base.length) || "/";
    if ((request.headers.get("Upgrade") || "").toLowerCase() === "websocket") {
      if (sub !== "/") return notFound();
      const [client, server] = Object.values(new WebSocketPair());
      server.accept();
      server.binaryType = "arraybuffer";
      tunnel(server, env);
      return new Response(null, { status: 101, webSocket: client });
    }
    switch (sub) {
      case "/":
        return html(HOME_HTML);
      case "/health":
        return Response.json({ ok: true, relay: !!env.RELAY_URL, dns: env.DNS ? "dot" : "tcp" }, { headers: SEC });
      case "/panel":
        return authed(url, env) ? html(PANEL_HTML) : notFound();
      case "/config.json": {
        if (!authed(url, env)) return notFound();
        try {
          const id = await identity(env);
          const p = { type: "nimbus-profile", name: profileName(url.searchParams.get("name")), url: `wss://${url.host}${base}/`, pub: hex(id.pubRaw), psk: env.PSK || "" };
          return new Response(JSON.stringify(p, null, 2), { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="nimbus-${p.name}.json"`, ...SEC } });
        } catch {
          return new Response("config error", { status: 500, headers: SEC });
        }
      }
      case "/test":
      case "/_t": {
        if (!authed(url, env)) return notFound();
        const t = url.searchParams.get("t") || "104.18.36.146:443";
        const m = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(t);
        if (!m) return Response.json({ ok: false, err: "bad target" }, { status: 400 });
        const t0 = Date.now();
        try {
          const s = await dial(m[1], +m[2], env);
          const via = s.via;
          try {
            s.close();
          } catch {
          }
          return Response.json({ ok: true, target: t, via, ms: Date.now() - t0 }, { headers: SEC });
        } catch (e) {
          return Response.json({ ok: false, target: t, err: String(e?.message || e), ms: Date.now() - t0 }, { headers: SEC });
        }
      }
      case "/pubkey":
        try {
          return Response.json({ pubkey: hex((await identity(env)).pubRaw), note: "pin this in the client" }, { headers: SEC });
        } catch (e) {
          return Response.json({ error: "identity not configured" }, { status: 500 });
        }
      case "/dns-query": {
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST", ...SEC } });
        const q = new Uint8Array(await request.arrayBuffer());
        if (q.length < 12 || q.length > 4096) return new Response("bad query", { status: 400, headers: SEC });
        return new Response(await resolveDns(q, env), { headers: { "content-type": "application/dns-message", ...SEC } });
      }
    }
    return notFound();
  }
};
export {
  worker_default as default
};
