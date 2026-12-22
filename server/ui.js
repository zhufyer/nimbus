const MARK = `<svg viewBox="0 0 64 64" width="40" height="40" aria-hidden="true"><defs><linearGradient id="ng" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#21C9FF"/><stop offset=".5" stop-color="#287BFF"/><stop offset="1" stop-color="#793CFF"/></linearGradient></defs><path d="M18 44a12 12 0 0 1 1.6-23.9A16 16 0 0 1 50 26a9 9 0 0 1-2 17.8z" fill="none" stroke="url(#ng)" stroke-width="4.5" stroke-linejoin="round"/><path d="M22 35h20M26 28h14" stroke="#21C9FF" stroke-width="3.5" stroke-linecap="round"/></svg>`;

const CSS = `:root{--bg:#050B1A;--sf:#0D1732;--line:rgba(137,154,200,.16);--tx:#F4F6FF;--tx2:#899AC8;--blue:#287BFF;--cy:#21C9FF;--ok:#00D99B;--err:#FF4545;--warn:#FFB020}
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

export const HOME_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nimbus</title><meta name="theme-color" content="#050B1A"><style>${CSS}.h{display:grid;place-items:center;min-height:70vh;text-align:center;gap:10px}</style></head>
<body><div class="w h"><div>${MARK}<h1 style="margin-top:10px">NIMBUS</h1><p style="color:var(--tx2)">Service online.</p></div></div></body></html>`;

export const PANEL_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Nimbus — Panel</title><meta name="theme-color" content="#050B1A"><style>${CSS}</style></head>
<body><div class="w">
<header>${MARK}<div><h1>NIMBUS</h1><p>Encrypted tunnel on Cloudflare</p></div></header>

<div class="c"><div class="lab">Profile</div>
<input id="n" value="Nimbus" maxlength="32" placeholder="Profile name">
<div class="row"><button onclick="gen()">Preview</button><button class="pri" id="dl">Download profile</button><button id="cp">Copy link</button><a class="b" id="oa" href="#">Open in app</a></div>
<pre id="out" class="m">Profile JSON appears here.</pre>
<div class="hint">Nimbus app: tap Open in app, or Profiles → + → paste the copied link.</div></div>

<div class="c"><div class="lab">Connection</div>
<div class="kv"><span>Tunnel</span><b class="m" id="ep"></b></div>
<div class="kv"><span>Relay (Cloudflare sites)</span><b id="rl">…</b></div>
<div class="kv"><span>DNS</span><b id="dn">…</b></div></div>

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
async function gen(){const o=document.getElementById("out");try{const r=await fetch(cfgUrl());o.textContent=r.ok?await r.text():"Error "+r.status+" — check the key."}catch(e){o.textContent="Error: "+e}}
fetch(base+"/health").then(r=>r.json()).then(h=>{document.getElementById("rl").textContent=h.relay?"Relay on":"Off";document.getElementById("dn").textContent=h.dns==="dot"?"DOT gateway (DoH)":"TCP resolvers"}).catch(()=>{});
const T=[["Cloudflare site","104.18.36.146:443"],["Google","www.google.com:443"],["Telegram","149.154.167.51:443"],["GitHub","github.com:443"]];
function rowHtml(n,t,p,cl){return '<div class="t"><div>'+n+'<div class="m" style="color:var(--tx2);font-size:12px">'+t+'</div></div><span class="pill '+cl+'">'+p+'</span><span class="m" id="ms'+btoa(t).replace(/=/g,"")+'"></span></div>'}
function runTests(){const box=document.getElementById("tests");box.innerHTML=T.map(([n,t])=>rowHtml(n,t,"Testing…","")).join("");
T.forEach(async([n,t],i)=>{let res;try{res=await (await fetch(base+"/test?key="+encodeURIComponent(key)+"&t="+encodeURIComponent(t))).json()}catch(e){res={ok:false}}
const el=box.children[i];el.outerHTML=rowHtml(n,t,res.ok?(res.via==="relay"?"Relay":"Direct"):"Failed",res.ok?(res.via==="relay"?"rl":"ok"):"er").replace('"></span></div>','">'+(res.ms!=null?res.ms+" ms":"")+'</span></div>')})}
runTests();
</script></body></html>`;
