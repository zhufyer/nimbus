// Nimbus TCP relay — Supabase Edge Function (Deno).
//
// Cloudflare Workers cannot open TCP sockets to Cloudflare's own IP ranges, so sites hosted on
// Cloudflare are unreachable from the worker directly. The worker hands those connections to this
// relay: a WebSocket that carries one raw TCP stream to the host in the `x-target` header.
//
// Deploy:  supabase functions deploy tcp-relay --no-verify-jwt
// Secret:  supabase secrets set RELAY_TOKEN=<long random string>   (same value as the worker's RELAY_TOKEN)

const TOKEN = Deno.env.get("RELAY_TOKEN") ?? "";
const MAX_QUEUE = 4 * 1024 * 1024;

function blocked(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [+m[1], +m[2]];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  return h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80");
}

function equal(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve((req) => {
  if ((req.headers.get("upgrade") ?? "").toLowerCase() !== "websocket") {
    return new Response("ok", { headers: { "content-type": "text/plain" } });
  }
  if (!TOKEN || !equal(req.headers.get("x-relay-auth") ?? "", TOKEN)) return new Response("forbidden", { status: 403 });
  const target = req.headers.get("x-target") ?? "";
  const m = target.match(/^\[?([^\]]+?)\]?:(\d{1,5})$/);
  if (!m || +m[2] < 1 || +m[2] > 65535 || blocked(m[1])) return new Response("bad target", { status: 400 });

  const { socket, response } = Deno.upgradeWebSocket(req);
  socket.binaryType = "arraybuffer";
  let conn: Deno.TcpConn | null = null;
  let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  const queue: Uint8Array[] = [];
  let queued = 0;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    try { conn?.close(); } catch { /* already closed */ }
    try { socket.close(); } catch { /* already closed */ }
  };

  socket.onopen = async () => {
    try {
      conn = await Deno.connect({ hostname: m[1], port: +m[2] });
      conn.setNoDelay(true);
      writer = conn.writable.getWriter();
      for (const chunk of queue.splice(0)) await writer.write(chunk);
      queued = 0;
      for await (const chunk of conn.readable) {
        if (socket.readyState !== WebSocket.OPEN) break;
        socket.send(chunk);
      }
    } catch { /* connect or read failed */ }
    close();
  };
  socket.onmessage = async (e) => {
    const data = typeof e.data === "string" ? new TextEncoder().encode(e.data) : new Uint8Array(e.data as ArrayBuffer);
    if (!writer) {
      queued += data.length;
      if (queued > MAX_QUEUE) return close();
      queue.push(data);
      return;
    }
    try { await writer.write(data); } catch { close(); }
  };
  socket.onclose = close;
  socket.onerror = close;
  return response;
});
