// Nimbus exit: runs pinned near one region (placement hint), so outbound TCP leaves from that city.
import { connect } from "cloudflare:sockets";
const enc = new TextEncoder();
function blocked(h) {
  h = h.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) { const a = +m[1], b = +m[2]; return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224; }
  return h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80");
}
const same = (a, b) => { if (!a || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.endsWith("/whoami")) {
      if (!same(url.searchParams.get("k") || "", env.EXIT_TOKEN || "")) return new Response("not found", { status: 404 });
      const ip = await (await fetch("http://ip-api.com/line/?fields=countryCode,city,query")).text();
      const tr = await (await fetch("https://www.cloudflare.com/cdn-cgi/trace")).text();
      return new Response(ip.trim().split("\n").join("|") + "|" + ((tr.match(/colo=(\w+)/) || [])[1] || ""));
    }
    if ((req.headers.get("upgrade") || "").toLowerCase() !== "websocket") return new Response("not found", { status: 404 });
    if (!same(req.headers.get("x-relay-auth") || "", env.EXIT_TOKEN || "")) return new Response("forbidden", { status: 403 });
    const m = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(req.headers.get("x-target") || "");
    if (!m || +m[2] < 1 || +m[2] > 65535 || blocked(m[1])) return new Response("bad target", { status: 400 });
    let sock;
    try { sock = connect({ hostname: m[1], port: +m[2] }); await sock.opened; }
    catch (e) { return new Response("connect failed", { status: 502 }); }
    const [client, server] = Object.values(new WebSocketPair());
    server.accept(); server.binaryType = "arraybuffer";
    const w = sock.writable.getWriter();
    let closed = false;
    const close = () => { if (closed) return; closed = true; try { sock.close(); } catch {} try { server.close(1000, "bye"); } catch {} };
    server.addEventListener("message", e => { const d = e.data; w.write(typeof d === "string" ? enc.encode(d) : new Uint8Array(d)).catch(close); });
    server.addEventListener("close", close); server.addEventListener("error", close);
    (async () => { try { const r = sock.readable.getReader(); for (;;) { const { value, done } = await r.read(); if (done) break; server.send(value); } } catch {} close(); })();
    return new Response(null, { status: 101, webSocket: client });
  },
};
