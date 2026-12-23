#!/usr/bin/env python3
"""Generates docs/index.html (English) and docs/fa/index.html (Persian) from one template."""
import html, pathlib

REPO = "https://github.com/zhufyer/nimbus"
V = "1.1.0"
SITE = "https://dev.staffwind.ir/nimbus/"
DL = "download/"   # served next to the site
import re as _re
def icon(name, cls="os"):
    svg = (pathlib.Path(__file__).parent / "assets" / f"os_{name}.svg").read_text()
    d = "".join(_re.findall(r'<path d="([^"]+)"', svg))
    return f'<svg class="{cls}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="{d}"/></svg>'


T = {
 "en": dict(dir="ltr", root="", other="fa/", other_label="فارسی", title="Nimbus — your own VPN on Cloudflare",
   desc="Self-hosted VPN on Cloudflare Workers with apps for Android, Windows and Linux.",
   nav=["Features", "Download", "Deploy", "FAQ"],
   badge="Open source · Free to host",
   h1="Your own VPN,<br><em>on Cloudflare's edge.</em>",
   lead="Deploy one Worker on your Cloudflare account and connect every device through it. No VPS, no shared servers, no accounts: it's all yours.",
   
   shots=["e_home_on", "e_loc"], gallery=["e_home_on", "e_loc", "e_set", "s_home_on", "s_loc"],
   f_h="Built like a real VPN", f_sub="Everything you expect from a commercial client, running on infrastructure you control.",
   feats=[("globe","55 locations, 31 countries","Pick a country, open it and choose a city. Every exit is a Cloudflare data center with a real IP from that country, or let Best Location choose."),
          ("bolt","Fast by design","A warm connection pool, many streams per WebSocket and Cloudflare's global edge make pages open instantly."),
          ("shield","Strong encryption","ECDH P-256 + pre-shared key, pinned server identity, AES-256-GCM on every frame."),
          ("puzzle","Anti-censorship","Browser TLS fingerprints, ClientHello fragmentation, custom SNI and clean Cloudflare IPs."),
          ("radar","Clean IP scanner","Finds the fastest Cloudflare IPs for your network and applies them in one tap."),
          ("split","Split tunneling","Choose which apps use the tunnel on Android; bypass your local network."),
          ("lock","No leaks","Encrypted DNS through the tunnel, IPv6 blocking and Android always-on kill switch."),
          ("monitor","Desktop, two ways","On Windows and Linux: system-proxy mode without admin, or full-system VPN through TUN."),
          ("update","Updates in place","The app checks for new versions and updates itself. No reinstall, your profiles and settings stay."),
          ("refresh","Smart fallback","If a location doesn't answer, Nimbus asks whether to try again or switch to the best location.")],
   d_h="Download", d_sub=f"Version {V}. Pick your platform. Checksums in SHA256SUMS.txt.",
   plat=dict(
     windows=("Windows", "Windows 10 and 11", "Native window, system-proxy mode without admin, or full-system VPN through Wintun. Starts with Windows if you like.",
              [("Nimbus-%s-windows-x64-setup.exe" % V, "Installer x64", "4.6 MB", True), ("Nimbus-%s-windows-arm64-setup.exe" % V, "Installer ARM64", "4 MB", False), ("Nimbus-%s-windows-x64.exe" % V, "Portable x64", "", False)], "scene_windows"),
     android=("Android", "Android 8 and newer", "One universal APK for every phone. Split tunneling per app, always-on kill switch and a quick-settings tile.",
              [("Nimbus-%s-android-universal.apk" % V, "Download APK", "13.6 MB", True)], "e_home_on"),
     linux=("Linux", "Desktop app and command line", "The desktop app has the same interface, system proxy for GNOME and KDE and full VPN through TUN. The command-line build is for servers.",
              [("Nimbus-%s-linux-x64.deb" % V, "Debian/Ubuntu x64", "4.1 MB", True), ("Nimbus-%s-linux-arm64.deb" % V, ".deb ARM64", "", False), ("Nimbus-%s-linux-x64.tar.gz" % V, "tar.gz x64", "", False), ("Nimbus-%s-linux-arm64.tar.gz" % V, "tar.gz ARM64", "", False),
               ("nimbus-cli-%s-linux-x64" % V, "CLI x64", "11.5 MB", False), ("nimbus-cli-%s-linux-arm64" % V, "CLI ARM64", "", False)], "scene_linux")),
   inst=dict(windows="Run Nimbus Setup. Start menu and desktop shortcuts are added; updates install from inside the app.", android="Open the APK and allow installing from this source. New versions install over it.", linux="sudo apt install ./Nimbus-*-linux-x64.deb"),
   dl_for="Download for", other_plat="Other platforms",
   dls=[("Android", "Android 8 and newer · all CPUs", "Nimbus-%s-universal.apk" % V, "Download APK"),
        ("Windows", "Windows 10/11 · x64 and ARM64", "Nimbus-%s-windows-x64.exe" % V, "Download x64"),
        ("Linux", "Command line · SOCKS5/HTTP proxy", "nimbus-%s-linux-amd64" % V, "Download amd64")],
   alt="Other builds:",
   s_h="Deploy your server", s_sub="About ten minutes. You need a free Cloudflare account and a domain on Cloudflare (workers.dev works too, but it's blocked on many networks).",
   steps=[("Get the code and log in", "Needs Node.js 18 or newer.", "git clone https://github.com/zhufyer/nimbus.git\ncd nimbus/server\nnpm install\nnpx wrangler login"),
          ("Generate your keys", "Prints IDENTITY_KEY, PSK, PANEL_TOKEN and RELAY_TOKEN. Keep them private.", "npm run keygen"),
          ("Point it at your domain", "In <code>wrangler.jsonc</code>, replace <code>your-domain.com</code> with your domain.", '"routes": [{ "pattern": "example.com/nimbus/*", "zone_name": "example.com" }]'),
          ("Deploy and add the secrets", "Paste each value from step 2 when asked.", "npx wrangler deploy\nnpx wrangler secret put IDENTITY_KEY\nnpx wrangler secret put PSK\nnpx wrangler secret put PANEL_TOKEN"),
          ("Activate your devices", "Open your private panel. On a phone with Nimbus installed tap <b>Open in app</b>; anywhere else tap <b>Copy link</b> and paste it in <b>Profiles → +</b>. Then press the big button.", "https://example.com/nimbus/panel?key=<PANEL_TOKEN>"),
          ("Add locations (optional)", "Deploys 55 small exit Workers, one per Cloudflare data center, then prints the values for the main Worker. Details in exit/README.md.", "EXIT_TOKEN=$(openssl rand -hex 24) ZONE=example.com ./exit/deploy.sh")],
   q_h="Questions",
   faq=[("Can I deploy without a terminal?", "Yes. In the Cloudflare dashboard create a Worker named nimbus, paste server/worker.js into Edit code, add the secrets IDENTITY_KEY, PSK and PANEL_TOKEN under Settings → Variables and Secrets, and add the route your-domain.com/nimbus/* under Settings → Domains & Routes."),

        ("Why don't some Cloudflare-hosted sites open?", "Workers can't open TCP connections to Cloudflare's own IPs. Deploy the optional relay in relay/supabase (a free Supabase Edge Function), then set RELAY_URL and the RELAY_TOKEN secret on the Worker. The README has the exact commands."),
        ("Connecting is slow or fails on my network.", "Open Settings → Tools → Clean IP scanner and apply the fastest IP, then try Settings → TLS fragmentation and a different TLS fingerprint."),
        ("How do I turn on the kill switch on Android?", "Settings → Kill switch opens Android's VPN settings. Turn on Always-on VPN and Block connections without VPN for Nimbus."),
        ("Does TUN mode need admin?", "On Windows yes, Nimbus asks when you connect. On Linux the .deb grants the network permission during install. System-proxy mode needs neither."),
        ("What is the Linux command-line build for?", "Servers and machines without a desktop: nimbus-cli connect profile.json starts a local SOCKS5/HTTP proxy."),
        ("How do locations work?", "Each location is a small exit Worker pinned near a region with Cloudflare placement hints, so sites see a Cloudflare IP from that country. The exit folder has the code and the region list. Best Location uses the edge nearest to you, which is usually the fastest."),
        ("Is anything logged?", "Nimbus has no analytics or accounts and the Worker logs no destinations. Cloudflare's normal request logs apply to your own account.")],
   foot="MIT licensed · Not affiliated with Cloudflare", src="Source on GitHub", copy="Copy", copied="Copied"),
 "fa": dict(dir="rtl", root="../", other="../", other_label="English", title="Nimbus — VPN شخصی روی Cloudflare",
   desc="VPN شخصی روی Cloudflare Workers با برنامه برای اندروید، ویندوز و لینوکس.",
   nav=["امکانات", "دانلود", "راه‌اندازی", "سؤالات"],
   badge="متن‌باز · میزبانی رایگان",
   h1="VPN شخصی خودت،<br><em>روی لبهٔ Cloudflare.</em>",
   lead="یک Worker روی حساب Cloudflare خودت بساز و همهٔ دستگاه‌هایت را از آن وصل کن. نه سرور مجازی، نه سرور مشترک، نه حساب کاربری: همه‌چیز مال خودت.",
   
   shots=["s_home_on", "s_loc"], gallery=["s_home_on", "s_loc", "s_fail", "s_set", "e_home_on"],
   f_h="مثل یک VPN حرفه‌ای", f_sub="هر چیزی که از یک برنامهٔ تجاری انتظار داری، روی زیرساختی که در اختیار خودت است.",
   feats=[("globe","۵۵ لوکیشن در ۳۱ کشور","کشور را باز کن و شهر را انتخاب کن. هر خروجی یک دیتاسنتر Cloudflare با IP واقعی همان کشور است؛ یا بگذار «بهترین لوکیشن» انتخاب کند."),
          ("bolt","سریع از پایه","اتصال‌های آماده، چند جریان روی هر WebSocket و شبکهٔ جهانی Cloudflare صفحه‌ها را آنی باز می‌کنند."),
          ("shield","رمزنگاری قوی","ECDH P-256 به‌همراه کلید پیش‌اشتراکی، هویت سرور تثبیت‌شده و AES-256-GCM روی هر فریم."),
          ("puzzle","ضدفیلتر","اثر انگشت TLS مرورگرها، تکه‌تکه کردن ClientHello، SNI دلخواه و IP تمیز Cloudflare."),
          ("radar","اسکنر IP تمیز","سریع‌ترین IPهای Cloudflare را برای شبکهٔ تو پیدا می‌کند و با یک لمس اعمال می‌کند."),
          ("split","تونل انتخابی","در اندروید انتخاب کن کدام برنامه‌ها از تونل رد شوند؛ شبکهٔ محلی مستقیم بماند."),
          ("lock","بدون نشتی","DNS رمزنگاری‌شده از داخل تونل، مسدود کردن IPv6 و کیل‌سوییچ Always-on اندروید."),
          ("monitor","دسکتاپ، دو حالت","در ویندوز و لینوکس: پروکسی سیستم بدون ادمین، یا VPN کامل کل سیستم با TUN."),
          ("update","به‌روزرسانی درجا","برنامه خودش نسخهٔ جدید را پیدا و نصب می‌کند. بدون نصب دوباره؛ پروفایل‌ها و تنظیمات می‌مانند."),
          ("refresh","جایگزین هوشمند","اگر لوکیشنی جواب ندهد، Nimbus می‌پرسد دوباره تلاش کند یا به بهترین لوکیشن وصل شود.")],
   d_h="دانلود", d_sub=f"نسخهٔ {V}. سیستم‌عاملت را انتخاب کن. هش فایل‌ها در SHA256SUMS.txt.",
   plat=dict(
     windows=("ویندوز", "ویندوز ۱۰ و ۱۱", "پنجرهٔ بومی، حالت پروکسی سیستم بدون ادمین، یا VPN کامل کل سیستم با Wintun. اگر بخواهی با ویندوز اجرا می‌شود.",
              [("Nimbus-%s-windows-x64-setup.exe" % V, "نصب‌کنندهٔ x64", "۴٫۶ مگ", True), ("Nimbus-%s-windows-arm64-setup.exe" % V, "نصب‌کنندهٔ ARM64", "۴ مگ", False), ("Nimbus-%s-windows-x64.exe" % V, "نسخهٔ پرتابل x64", "", False)], "scene_windows"),
     android=("اندروید", "اندروید ۸ به بالا", "یک APK یونیورسال برای همهٔ گوشی‌ها. تونل انتخابی برای هر برنامه، کیل‌سوییچ همیشگی و کاشی تنظیمات سریع.",
              [("Nimbus-%s-android-universal.apk" % V, "دانلود APK", "۱۳٫۶ مگ", True)], "s_home_on"),
     linux=("لینوکس", "برنامهٔ دسکتاپ و خط فرمان", "برنامهٔ دسکتاپ همان رابط را دارد، پروکسی سیستم برای GNOME و KDE و VPN کامل با TUN. نسخهٔ خط فرمان برای سرورهاست.",
              [("Nimbus-%s-linux-x64.deb" % V, "دبیان/اوبونتو x64", "۴٫۱ مگ", True), ("Nimbus-%s-linux-arm64.deb" % V, "deb ARM64", "", False), ("Nimbus-%s-linux-x64.tar.gz" % V, "tar.gz x64", "", False), ("Nimbus-%s-linux-arm64.tar.gz" % V, "tar.gz ARM64", "", False),
               ("nimbus-cli-%s-linux-x64" % V, "خط فرمان x64", "۱۱٫۵ مگ", False), ("nimbus-cli-%s-linux-arm64" % V, "خط فرمان ARM64", "", False)], "scene_linux")),
   inst=dict(windows="Nimbus Setup را اجرا کن. میان‌بر منوی استارت و دسکتاپ ساخته می‌شود و به‌روزرسانی‌ها از داخل برنامه نصب می‌شوند.", android="APK را باز کن و نصب از این منبع را اجازه بده. نسخه‌های بعدی روی همین نصب می‌شوند.", linux="sudo apt install ./Nimbus-*-linux-x64.deb"),
   dl_for="دانلود برای", other_plat="سیستم‌عامل‌های دیگر",
   dls=[("اندروید", "اندروید ۸ به بالا · همهٔ پردازنده‌ها", "Nimbus-%s-universal.apk" % V, "دانلود APK"),
        ("ویندوز", "ویندوز ۱۰ و ۱۱ · x64 و ARM64", "Nimbus-%s-windows-x64.exe" % V, "دانلود x64"),
        ("لینوکس", "خط فرمان · پروکسی SOCKS5/HTTP", "nimbus-%s-linux-amd64" % V, "دانلود amd64")],
   alt="نسخه‌های دیگر:",
   s_h="راه‌اندازی سرور", s_sub="حدود ده دقیقه. یک حساب رایگان Cloudflare و یک دامنه روی Cloudflare لازم داری (workers.dev هم کار می‌کند ولی در خیلی از شبکه‌ها فیلتر است).",
   steps=[("دریافت کد و ورود", "به Node.js نسخهٔ ۱۸ یا بالاتر نیاز دارد.", "git clone https://github.com/zhufyer/nimbus.git\ncd nimbus/server\nnpm install\nnpx wrangler login"),
          ("ساخت کلیدها", "IDENTITY_KEY، PSK، PANEL_TOKEN و RELAY_TOKEN را چاپ می‌کند. آن‌ها را امن نگه دار.", "npm run keygen"),
          ("تنظیم دامنه", "در <code>wrangler.jsonc</code> به‌جای <code>your-domain.com</code> دامنهٔ خودت را بنویس.", '"routes": [{ "pattern": "example.com/nimbus/*", "zone_name": "example.com" }]'),
          ("انتشار و وارد کردن کلیدها", "هر بار که پرسید، مقدار همان کلید از مرحلهٔ ۲ را بچسبان.", "npx wrangler deploy\nnpx wrangler secret put IDENTITY_KEY\nnpx wrangler secret put PSK\nnpx wrangler secret put PANEL_TOKEN"),
          ("فعال‌سازی دستگاه‌ها", "پنل خصوصی‌ات را باز کن. روی گوشی‌ای که Nimbus دارد <b>Open in app</b> را بزن؛ در غیر این صورت <b>Copy link</b> را بزن و در <b>پروفایل‌ها ← +</b> بچسبان. بعد دکمهٔ بزرگ وسط را بزن.", "https://example.com/nimbus/panel?key=<PANEL_TOKEN>"),
          ("افزودن لوکیشن‌ها (اختیاری)", "۵۵ Worker خروجی کوچک، هرکدام روی یک دیتاسنتر Cloudflare، می‌سازد و مقدارهای Worker اصلی را چاپ می‌کند. جزئیات در exit/README.md.", "EXIT_TOKEN=$(openssl rand -hex 24) ZONE=example.com ./exit/deploy.sh")],
   q_h="سؤالات",
   faq=[("بدون ترمینال هم می‌شود راه انداخت؟", "بله. در داشبورد Cloudflare یک Worker به نام nimbus بساز، محتوای server/worker.js را در Edit code بچسبان، در Settings ← Variables and Secrets سه Secret به نام IDENTITY_KEY، PSK و PANEL_TOKEN اضافه کن و در Settings ← Domains & Routes مسیر your-domain.com/nimbus/* را اضافه کن."),

        ("چرا بعضی سایت‌هایی که پشت Cloudflare هستند باز نمی‌شوند؟", "Worker نمی‌تواند به IPهای خود Cloudflare وصل شود. رلهٔ اختیاری در relay/supabase (یک Supabase Edge Function رایگان) را راه بینداز و روی Worker مقدار RELAY_URL و Secret به نام RELAY_TOKEN را تنظیم کن. دستورها در README هست."),
        ("روی شبکهٔ من کند وصل می‌شود یا وصل نمی‌شود.", "تنظیمات ← ابزارها ← اسکنر IP تمیز را بزن و سریع‌ترین IP را اعمال کن، بعد تنظیمات ← تکه‌تکه کردن TLS و یک اثر انگشت دیگر را امتحان کن."),
        ("کیل‌سوییچ اندروید را چطور روشن کنم؟", "تنظیمات ← کیل‌سوییچ تنظیمات VPN اندروید را باز می‌کند. برای Nimbus گزینه‌های Always-on VPN و Block connections without VPN را روشن کن."),
        ("حالت TUN ادمین می‌خواهد؟", "در ویندوز بله، Nimbus موقع اتصال می‌پرسد. در لینوکس install.sh یک‌بار با sudo دسترسی شبکه را می‌دهد. حالت پروکسی سیستم در هر دو ادمین نمی‌خواهد."),
        ("نسخهٔ خط فرمان لینوکس به چه درد می‌خورد؟", "برای سرور و سیستم‌های بدون محیط گرافیکی: nimbus-cli connect profile.json یک پروکسی SOCKS5/HTTP محلی می‌سازد."),
        ("لوکیشن‌ها چطور کار می‌کنند؟", "هر لوکیشن یک Worker خروجی کوچک است که با placement کلادفلر کنار یک منطقه اجرا می‌شود، پس سایت‌ها IP کلادفلر همان کشور را می‌بینند. کد و فهرست مناطق در پوشهٔ exit است. «بهترین لوکیشن» از نزدیک‌ترین سرور وصل می‌شود که معمولاً سریع‌ترین است."),
        ("چیزی ثبت می‌شود؟", "Nimbus آمارگیر و حساب کاربری ندارد و Worker هیچ مقصدی را ثبت نمی‌کند. فقط لاگ‌های عادی Cloudflare روی حساب خودت هست.")],
   foot="مجوز MIT · وابسته به Cloudflare نیست", src="کد منبع در GitHub", copy="کپی", copied="کپی شد"),
}


FI = {  # feature icons (24px line icons)
 "globe": '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.5 4 5.6 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.6-4-9s1.4-6.5 4-9z"/>',
 "bolt": '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
 "shield": '<path d="M12 3 5 6v5.5c0 4.3 2.9 8.2 7 9.5 4.1-1.3 7-5.2 7-9.5V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
 "puzzle": '<path d="M4 7h4a2 2 0 1 1 4 0h4v4a2 2 0 1 1 0 4v4h-4a2 2 0 1 0-4 0H4v-4a2 2 0 1 0 0-4z"/>',
 "radar": '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12 18 6"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
 "split": '<path d="M6 3v6a6 6 0 0 0 6 6h6M6 21v-6"/><path d="m15 12 3 3-3 3"/>',
 "lock": '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
 "monitor": '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
 "update": '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/><path d="M12 8v4l3 2"/>',
 "refresh": '<path d="M4 12a8 8 0 0 1 14-5.3L20 9"/><path d="M20 4v5h-5"/><path d="M20 12a8 8 0 0 1-14 5.3L4 15"/><path d="M4 20v-5h5"/>',
}
def fi(k): return f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{FI[k]}</svg>'

DL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12m-5-5 5 5 5-5M5 20h14"/></svg>'

def page(lang):
    t = T[lang]; r = t["root"]
    a = lambda p: r + "assets/" + p
    dl = lambda f: r + DL + f
    feats = "".join(f'<div class="card"><div class="ic">{fi(i)}</div><h3>{h}</h3><p>{p}</p></div>' for i, h, p in t["feats"])
    gallery = "".join(f'<img src="{a(s)}.webp?v={V}" alt="" loading="lazy">' for s in t["gallery"])
    order = ["windows", "android", "linux"]
    tabs = "".join(f'<button role="tab" data-os="{k}" aria-selected="{str(k == "windows").lower()}">{icon(k)}<span>{t["plat"][k][0]}</span></button>' for k in order)
    panels = ""
    for k in order:
        name, sub, text, files, shot = t["plat"][k]
        btns = "".join(f'<a class="btn{" pri" if pri else ""}" href="{dl(f)}" download>{DL_ICON}<span>{l}{f"<small>{sz}</small>" if sz else ""}</span></a>' for f, l, sz, pri in files)
        wide = "wide" if shot.startswith("scene") else "phone"
        hid = "" if k == "windows" else " hidden"
        panels += (f'<div class="plat" role="tabpanel" data-os="{k}"{hid}>'
                   f'<div class="pinfo"><div class="ph">{icon(k, "osbig")}<div><h3>{name}</h3><span>{sub}</span></div></div><p>{text}</p>'
                   f'<div class="pbtns">{btns}</div><pre><code>{html.escape(t["inst"][k])}</code></pre></div>'
                   f'<div class="pshot {wide}"><img src="{a(shot)}.webp?v={V}" alt="Nimbus on {k}" loading="lazy"></div></div>\n')
    steps = "".join(f'<div class="step"><h3>{h}</h3><p>{p}</p><pre><code>{html.escape(c)}</code></pre></div>' for h, p, c in t["steps"])
    faq = "".join(f"<details><summary>{q}</summary><p>{x}</p></details>" for q, x in t["faq"])
    plats = "".join(f'<span title="{t["plat"][k][0]}">{icon(k)}</span>' for k in ["android", "windows", "linux"]) + f'<span title="Cloudflare">{icon("cloudflare")}</span>'
    n = t["nav"]
    P = ",".join(f'{k}:["{t["plat"][k][0]}","{t["plat"][k][1]}","{dl(t["plat"][k][3][0][0])}"]' for k in order)
    canon = SITE + ("" if lang == "en" else "fa/")
    home = r if lang == "en" else "./"
    w = t["plat"]["windows"]
    return f'''<!doctype html>
<html lang="{lang}" dir="{t["dir"]}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{t["title"]}</title>
<meta name="description" content="{t["desc"]}">
<meta property="og:title" content="{t["title"]}"><meta property="og:description" content="{t["desc"]}"><meta property="og:image" content="{SITE}assets/icon.png">
<link rel="icon" href="{a("favicon.png")}"><link rel="stylesheet" href="{r}style.css?v={V}">
<link rel="canonical" href="{canon}"><link rel="alternate" hreflang="en" href="{SITE}"><link rel="alternate" hreflang="fa" href="{SITE}fa/">
</head>
<body>
<div class="glow"></div>
<div class="wrap">
<nav><a class="logo" href="{home}"><img src="{a("icon.png")}" alt="">NIMBUS</a>
<div class="nav"><a href="#features">{n[0]}</a><a href="#download">{n[1]}</a><a href="#deploy">{n[2]}</a><a href="#faq">{n[3]}</a><a href="{REPO}">GitHub</a><a class="lang" href="{t["other"]}">{t["other_label"]}</a></div></nav>

<header class="hero">
<div><span class="badge">{t["badge"]}</span><h1>{t["h1"]}</h1><p class="lead">{t["lead"]}</p>
<div class="cta"><a class="btn pri" id="auto" href="#download">{DL_ICON}<span>{t["dl_for"]} <b id="autoName">{w[0]}</b><small id="autoSub">{w[1]}</small></span></a>
<a class="btn" href="#download">{t["other_plat"]}</a></div>
<div class="plats">{plats}</div></div>
<div class="phones"><img src="{a(t["shots"][1])}.webp?v={V}" alt=""><img src="{a(t["shots"][0])}.webp?v={V}" alt=""></div>
</header>

<section id="features"><h2>{t["f_h"]}</h2><p class="sub">{t["f_sub"]}</p><div class="grid">{feats}</div>
<div class="shots" style="margin-top:34px">{gallery}</div></section>

<section id="download"><h2>{t["d_h"]}</h2><p class="sub">{t["d_sub"]}</p>
<div class="tabs" role="tablist">{tabs}</div>
{panels}<p class="sums"><a href="{dl("SHA256SUMS.txt")}">SHA256SUMS.txt</a></p></section>

<section id="deploy"><h2>{t["s_h"]}</h2><p class="sub">{t["s_sub"]}</p><div class="steps">{steps}</div></section>

<section id="faq"><h2>{t["q_h"]}</h2>{faq}</section>

<footer><span>Nimbus {V} &middot; {t["foot"]}</span><a href="{REPO}">{t["src"]}</a></footer>
</div>
<script>
var P={{{P}}};
function show(k){{document.querySelectorAll(".tabs button").forEach(function(b){{b.setAttribute("aria-selected",b.dataset.os==k)}});document.querySelectorAll(".plat").forEach(function(p){{p.hidden=p.dataset.os!=k}})}}
document.querySelectorAll(".tabs button").forEach(function(b){{b.onclick=function(){{show(b.dataset.os)}}}});
var ua=navigator.userAgent,os=/Android/i.test(ua)?"android":/Linux|X11|CrOS/i.test(ua)?"linux":"windows";
show(os);var A=document.getElementById("auto");document.getElementById("autoName").textContent=P[os][0];document.getElementById("autoSub").textContent=P[os][1];
if(!/iPhone|iPad|Mac/i.test(ua)){{A.href=P[os][2];A.setAttribute("download","")}}
document.querySelectorAll("pre").forEach(function(p){{var b=document.createElement("button");b.className="copy";b.textContent="{t["copy"]}";
b.onclick=function(){{navigator.clipboard.writeText(p.querySelector("code").innerText.trim());b.textContent="{t["copied"]}";setTimeout(function(){{b.textContent="{t["copy"]}"}},1500)}};p.appendChild(b)}});
</script>
</body>
</html>
'''

REDIRECT = """<!doctype html><html><head><meta charset="utf-8"><title>Nimbus</title>
<meta http-equiv="refresh" content="0; url={u}"><link rel="canonical" href="{u}"></head>
<body style="background:#060914;color:#cfd8ff;font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0">
<a style="color:#6ea8ff" href="{u}">{u}</a><script>location.replace("{u}")</script></body></html>
"""

import sys, shutil
root = pathlib.Path(__file__).parent
out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else root / "_site"
out.mkdir(parents=True, exist_ok=True)
(out / "index.html").write_text(page("en"), encoding="utf-8")
(out / "fa").mkdir(exist_ok=True)
(out / "fa" / "index.html").write_text(page("fa"), encoding="utf-8")
shutil.copy(root / "style.css", out / "style.css")
shutil.copytree(root / "assets", out / "assets", dirs_exist_ok=True)
# GitHub Pages: send visitors to the main site
(root / "index.html").write_text(REDIRECT.format(u=SITE), encoding="utf-8")
(root / "fa").mkdir(exist_ok=True)
(root / "fa" / "index.html").write_text(REDIRECT.format(u=SITE + "fa/"), encoding="utf-8")
(root / ".nojekyll").write_text("")
print("ok", out)
