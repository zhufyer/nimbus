#!/usr/bin/env python3
"""Generates docs/index.html (English) and docs/fa/index.html (Persian) from one template."""
import html, pathlib

REPO = "https://github.com/zhufyer/nimbus"
RAW = REPO + "/raw/main/dist/"
V = "1.0.0"

T = {
 "en": dict(dir="ltr", root="", other="fa/", other_label="فارسی", title="Nimbus — your own VPN on Cloudflare",
   desc="Self-hosted VPN on Cloudflare Workers with apps for Android and Windows.",
   nav=["Features", "Download", "Deploy", "FAQ"],
   badge="Open source · Free to host",
   h1="Your own VPN,<br><em>on Cloudflare's edge.</em>",
   lead="Deploy one Worker on your Cloudflare account and connect every device through it. No VPS, no shared servers, no accounts: it's all yours.",
   cta1=("Download for Android", "Universal APK"), cta2=("Download for Windows", "x64 · 13 MB"),
   shots=["e_home_on", "e_set"], gallery=["e_home_on", "e_loc", "e_tools", "e_set", "s_home_on"],
   f_h="Built like a real VPN", f_sub="Everything you expect from a commercial client, running on infrastructure you control.",
   feats=[("⚡","Fast by design","A warm connection pool, many streams per WebSocket and Cloudflare's global edge make pages open instantly."),
          ("🛡️","Strong encryption","ECDH P-256 + pre-shared key, pinned server identity, AES-256-GCM on every frame."),
          ("🧩","Anti-censorship","Browser TLS fingerprints, ClientHello fragmentation, custom SNI and clean Cloudflare IPs."),
          ("📡","Clean IP scanner","Finds the fastest Cloudflare IPs for your network and applies them in one tap."),
          ("🎯","Split tunneling","Choose which apps use the tunnel on Android; bypass your local network."),
          ("🔒","No leaks","Encrypted DNS through the tunnel, IPv6 blocking and Android always-on kill switch."),
          ("🪟","Windows, two ways","System-proxy mode without admin, or full-system VPN through Wintun."),
          ("🌐","Persian & English","A polished dark UI in both languages, right-to-left done right."),
          ("💸","Free to run","Cloudflare's free Workers plan is enough for personal use.")],
   d_h="Download", d_sub=f"Version {V}. Checksums in SHA256SUMS.txt.",
   dls=[("Android", "Android 8 and newer · all CPUs", "Nimbus-%s-universal.apk" % V, "Download APK"),
        ("Windows", "Windows 10/11 · x64 and ARM64", "Nimbus-%s-windows-x64.exe" % V, "Download x64"),
        ("Linux", "Command line · SOCKS5/HTTP proxy", "nimbus-%s-linux-amd64" % V, "Download amd64")],
   alt="Other builds:",
   s_h="Deploy your server", s_sub="About ten minutes. You need a free Cloudflare account and a domain on Cloudflare (workers.dev works too, but it's blocked on many networks).",
   steps=[("Get the code and log in", "Needs Node.js 18 or newer.", "git clone https://github.com/zhufyer/nimbus.git\ncd nimbus/server\nnpm install\nnpx wrangler login"),
          ("Generate your keys", "Prints IDENTITY_KEY, PSK, PANEL_TOKEN and RELAY_TOKEN. Keep them private.", "npm run keygen"),
          ("Point it at your domain", "In <code>wrangler.jsonc</code>, replace <code>your-domain.com</code> with your domain.", '"routes": [{ "pattern": "example.com/nimbus/*", "zone_name": "example.com" }]'),
          ("Deploy and add the secrets", "Paste each value from step 2 when asked.", "npx wrangler deploy\nnpx wrangler secret put IDENTITY_KEY\nnpx wrangler secret put PSK\nnpx wrangler secret put PANEL_TOKEN"),
          ("Activate your devices", "Open your private panel. On a phone with Nimbus installed tap <b>Open in app</b>; anywhere else tap <b>Copy link</b> and paste it in <b>Profiles → +</b>. Then press the big button.", "https://example.com/nimbus/panel?key=<PANEL_TOKEN>")],
   q_h="Questions",
   faq=[("Can I deploy without a terminal?", "Yes. In the Cloudflare dashboard create a Worker named nimbus, paste server/dist/worker.js into Edit code, add the secrets IDENTITY_KEY, PSK and PANEL_TOKEN under Settings → Variables and Secrets, and add the route your-domain.com/nimbus/* under Settings → Domains & Routes."),
        ("Why don't some Cloudflare-hosted sites open?", "Workers can't open TCP connections to Cloudflare's own IPs. Deploy the optional relay in relay/supabase (a free Supabase Edge Function), then set RELAY_URL and the RELAY_TOKEN secret on the Worker. The README has the exact commands."),
        ("Connecting is slow or fails on my network.", "Open Tools → Clean IP scanner and apply the fastest IP, then try Settings → TLS fragmentation and a different TLS fingerprint."),
        ("How do I turn on the kill switch on Android?", "Settings → Kill switch opens Android's VPN settings. Turn on Always-on VPN and Block connections without VPN for Nimbus."),
        ("Does TUN mode on Windows need admin?", "Yes, creating a network adapter needs administrator rights. Nimbus asks when you connect. System-proxy mode doesn't need admin."),
        ("Is anything logged?", "Nimbus has no analytics or accounts and the Worker logs no destinations. Cloudflare's normal request logs apply to your own account.")],
   foot="MIT licensed · Not affiliated with Cloudflare", src="Source on GitHub", copy="Copy", copied="Copied"),
 "fa": dict(dir="rtl", root="../", other="../", other_label="English", title="Nimbus — VPN شخصی روی Cloudflare",
   desc="VPN شخصی روی Cloudflare Workers با برنامه برای اندروید و ویندوز.",
   nav=["امکانات", "دانلود", "راه‌اندازی", "سؤالات"],
   badge="متن‌باز · میزبانی رایگان",
   h1="VPN شخصی خودت،<br><em>روی لبهٔ Cloudflare.</em>",
   lead="یک Worker روی حساب Cloudflare خودت بساز و همهٔ دستگاه‌هایت را از آن وصل کن. نه سرور مجازی، نه سرور مشترک، نه حساب کاربری: همه‌چیز مال خودت.",
   cta1=("دانلود برای اندروید", "APK یونیورسال"), cta2=("دانلود برای ویندوز", "x64 · ۱۳ مگابایت"),
   shots=["s_home_on", "s_set"], gallery=["s_home_on", "s_loc", "s_tools", "s_set", "e_home_on"],
   f_h="مثل یک VPN حرفه‌ای", f_sub="هر چیزی که از یک برنامهٔ تجاری انتظار داری، روی زیرساختی که در اختیار خودت است.",
   feats=[("⚡","سریع از پایه","اتصال‌های آماده، چند جریان روی هر WebSocket و شبکهٔ جهانی Cloudflare صفحه‌ها را آنی باز می‌کنند."),
          ("🛡️","رمزنگاری قوی","ECDH P-256 به‌همراه کلید پیش‌اشتراکی، هویت سرور تثبیت‌شده و AES-256-GCM روی هر فریم."),
          ("🧩","ضدفیلتر","اثر انگشت TLS مرورگرها، تکه‌تکه کردن ClientHello، SNI دلخواه و IP تمیز Cloudflare."),
          ("📡","اسکنر IP تمیز","سریع‌ترین IPهای Cloudflare را برای شبکهٔ تو پیدا می‌کند و با یک لمس اعمال می‌کند."),
          ("🎯","تونل انتخابی","در اندروید انتخاب کن کدام برنامه‌ها از تونل رد شوند؛ شبکهٔ محلی مستقیم بماند."),
          ("🔒","بدون نشتی","DNS رمزنگاری‌شده از داخل تونل، مسدود کردن IPv6 و کیل‌سوییچ Always-on اندروید."),
          ("🪟","ویندوز، دو حالت","پروکسی سیستم بدون نیاز به ادمین، یا VPN کامل کل سیستم با Wintun."),
          ("🌐","فارسی و انگلیسی","رابط تیرهٔ تمیز به هر دو زبان، با راست‌به‌چپ درست."),
          ("💸","اجرای رایگان","پلن رایگان Workers برای استفادهٔ شخصی کافی است.")],
   d_h="دانلود", d_sub=f"نسخهٔ {V}. هش فایل‌ها در SHA256SUMS.txt.",
   dls=[("اندروید", "اندروید ۸ به بالا · همهٔ پردازنده‌ها", "Nimbus-%s-universal.apk" % V, "دانلود APK"),
        ("ویندوز", "ویندوز ۱۰ و ۱۱ · x64 و ARM64", "Nimbus-%s-windows-x64.exe" % V, "دانلود x64"),
        ("لینوکس", "خط فرمان · پروکسی SOCKS5/HTTP", "nimbus-%s-linux-amd64" % V, "دانلود amd64")],
   alt="نسخه‌های دیگر:",
   s_h="راه‌اندازی سرور", s_sub="حدود ده دقیقه. یک حساب رایگان Cloudflare و یک دامنه روی Cloudflare لازم داری (workers.dev هم کار می‌کند ولی در خیلی از شبکه‌ها فیلتر است).",
   steps=[("دریافت کد و ورود", "به Node.js نسخهٔ ۱۸ یا بالاتر نیاز دارد.", "git clone https://github.com/zhufyer/nimbus.git\ncd nimbus/server\nnpm install\nnpx wrangler login"),
          ("ساخت کلیدها", "IDENTITY_KEY، PSK، PANEL_TOKEN و RELAY_TOKEN را چاپ می‌کند. آن‌ها را امن نگه دار.", "npm run keygen"),
          ("تنظیم دامنه", "در <code>wrangler.jsonc</code> به‌جای <code>your-domain.com</code> دامنهٔ خودت را بنویس.", '"routes": [{ "pattern": "example.com/nimbus/*", "zone_name": "example.com" }]'),
          ("انتشار و وارد کردن کلیدها", "هر بار که پرسید، مقدار همان کلید از مرحلهٔ ۲ را بچسبان.", "npx wrangler deploy\nnpx wrangler secret put IDENTITY_KEY\nnpx wrangler secret put PSK\nnpx wrangler secret put PANEL_TOKEN"),
          ("فعال‌سازی دستگاه‌ها", "پنل خصوصی‌ات را باز کن. روی گوشی‌ای که Nimbus دارد <b>Open in app</b> را بزن؛ در غیر این صورت <b>Copy link</b> را بزن و در <b>پروفایل‌ها ← +</b> بچسبان. بعد دکمهٔ بزرگ وسط را بزن.", "https://example.com/nimbus/panel?key=<PANEL_TOKEN>")],
   q_h="سؤالات",
   faq=[("بدون ترمینال هم می‌شود راه انداخت؟", "بله. در داشبورد Cloudflare یک Worker به نام nimbus بساز، محتوای server/dist/worker.js را در Edit code بچسبان، در Settings ← Variables and Secrets سه Secret به نام IDENTITY_KEY، PSK و PANEL_TOKEN اضافه کن و در Settings ← Domains & Routes مسیر your-domain.com/nimbus/* را اضافه کن."),
        ("چرا بعضی سایت‌هایی که پشت Cloudflare هستند باز نمی‌شوند؟", "Worker نمی‌تواند به IPهای خود Cloudflare وصل شود. رلهٔ اختیاری در relay/supabase (یک Supabase Edge Function رایگان) را راه بینداز و روی Worker مقدار RELAY_URL و Secret به نام RELAY_TOKEN را تنظیم کن. دستورها در README هست."),
        ("روی شبکهٔ من کند وصل می‌شود یا وصل نمی‌شود.", "ابزارها ← اسکنر IP تمیز را بزن و سریع‌ترین IP را اعمال کن، بعد تنظیمات ← تکه‌تکه کردن TLS و یک اثر انگشت دیگر را امتحان کن."),
        ("کیل‌سوییچ اندروید را چطور روشن کنم؟", "تنظیمات ← کیل‌سوییچ تنظیمات VPN اندروید را باز می‌کند. برای Nimbus گزینه‌های Always-on VPN و Block connections without VPN را روشن کن."),
        ("حالت TUN ویندوز ادمین می‌خواهد؟", "بله، ساختن آداپتور شبکه دسترسی ادمین می‌خواهد و Nimbus موقع اتصال می‌پرسد. حالت پروکسی سیستم ادمین نمی‌خواهد."),
        ("چیزی ثبت می‌شود؟", "Nimbus آمارگیر و حساب کاربری ندارد و Worker هیچ مقصدی را ثبت نمی‌کند. فقط لاگ‌های عادی Cloudflare روی حساب خودت هست.")],
   foot="مجوز MIT · وابسته به Cloudflare نیست", src="کد منبع در GitHub", copy="کپی", copied="کپی شد"),
}

DL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12m-5-5 5 5 5-5M5 20h14"/></svg>'

def page(lang):
    t = T[lang]; r = t["root"]
    a = lambda p: r + "assets/" + p
    feats = "".join(f'<div class="card"><div class="ic">{i}</div><h3>{h}</h3><p>{p}</p></div>' for i, h, p in t["feats"])
    gallery = "".join(f'<img src="{a(s)}.webp" alt="" loading="lazy">' for s in t["gallery"])
    dls = "".join(f'<div class="card"><b>{n}</b><span style="color:var(--tx2)">{s}</span><a class="btn pri" href="{RAW}{f}">{DL_ICON}<span>{l}</span></a></div>' for n, s, f, l in t["dls"])
    alt = " · ".join(f'<a href="{RAW}{f}">{l}</a>' for f, l in [(f"Nimbus-{V}-windows-arm64.exe", "Windows ARM64"), (f"nimbus-{V}-linux-arm64", "Linux arm64"), ("SHA256SUMS.txt", "SHA256SUMS")])
    steps = "".join(f'<div class="step"><h3>{h}</h3><p>{p}</p><pre><code>{html.escape(c)}</code></pre></div>' for h, p, c in t["steps"])
    faq = "".join(f"<details><summary>{q}</summary><p>{x}</p></details>" for q, x in t["faq"])
    n = t["nav"]
    return f'''<!doctype html>
<html lang="{lang}" dir="{t["dir"]}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{t["title"]}</title>
<meta name="description" content="{t["desc"]}">
<meta property="og:title" content="{t["title"]}"><meta property="og:description" content="{t["desc"]}"><meta property="og:image" content="{a("icon.png")}">
<link rel="icon" href="{a("favicon.png")}"><link rel="stylesheet" href="{r}style.css">
<link rel="alternate" hreflang="en" href="https://zhufyer.github.io/nimbus/"><link rel="alternate" hreflang="fa" href="https://zhufyer.github.io/nimbus/fa/">
</head>
<body>
<div class="glow"></div>
<div class="wrap">
<nav><a class="logo" href="{r if lang == "en" else "./"}"><img src="{a("icon.png")}" alt="">NIMBUS</a>
<div class="nav"><a href="#features">{n[0]}</a><a href="#download">{n[1]}</a><a href="#deploy">{n[2]}</a><a href="#faq">{n[3]}</a><a href="{REPO}">GitHub</a><a class="lang" href="{t["other"]}">{t["other_label"]}</a></div></nav>

<header class="hero">
<div><span class="badge">{t["badge"]}</span><h1>{t["h1"]}</h1><p class="lead">{t["lead"]}</p>
<div class="cta"><a class="btn pri" href="{RAW}Nimbus-{V}-universal.apk">{DL_ICON}<span>{t["cta1"][0]}<small>{t["cta1"][1]}</small></span></a>
<a class="btn" href="{RAW}Nimbus-{V}-windows-x64.exe">{DL_ICON}<span>{t["cta2"][0]}<small>{t["cta2"][1]}</small></span></a></div></div>
<div class="phones"><img src="{a(t["shots"][1])}.webp" alt=""><img src="{a(t["shots"][0])}.webp" alt=""></div>
</header>

<section id="features"><h2>{t["f_h"]}</h2><p class="sub">{t["f_sub"]}</p><div class="grid">{feats}</div>
<div class="shots" style="margin-top:34px">{gallery}</div></section>

<section id="download"><h2>{t["d_h"]}</h2><p class="sub">{t["d_sub"]}</p><div class="dl">{dls}</div>
<p style="margin-top:16px;color:var(--tx2);font-size:14.5px">{t["alt"]} {alt}</p></section>

<section id="deploy"><h2>{t["s_h"]}</h2><p class="sub">{t["s_sub"]}</p><div class="steps">{steps}</div></section>

<section id="faq"><h2>{t["q_h"]}</h2>{faq}</section>

<footer><span>Nimbus {V} · {t["foot"]}</span><a href="{REPO}">{t["src"]}</a></footer>
</div>
<script>
document.querySelectorAll("pre").forEach(function(p){{var b=document.createElement("button");b.className="copy";b.textContent="{t["copy"]}";
b.onclick=function(){{navigator.clipboard.writeText(p.innerText.replace(/{t["copy"]}$|{t["copied"]}$/,"").trim());b.textContent="{t["copied"]}";setTimeout(function(){{b.textContent="{t["copy"]}"}},1500)}};p.appendChild(b)}});
</script>
</body>
</html>
'''

root = pathlib.Path(__file__).parent
(root / "index.html").write_text(page("en"), encoding="utf-8")
(root / "fa").mkdir(exist_ok=True)
(root / "fa" / "index.html").write_text(page("fa"), encoding="utf-8")
(root / ".nojekyll").write_text("")
print("ok")
