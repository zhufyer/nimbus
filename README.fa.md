<div dir="rtl">

<p align="center"><img src="docs/assets/icon.png" width="96" alt="Nimbus"></p>
<h1 align="center">Nimbus</h1>
<p align="center"><b>VPN شخصی خودت روی Cloudflare Workers.</b> میزبانی رایگان، سرعت لبهٔ Cloudflare، با برنامه برای اندروید و ویندوز.</p>
<p align="center"><a href="https://dev.staffwind.ir/nimbus/fa/">وب‌سایت</a> · <a href="README.md">English</a> · <a href="#دانلود">دانلود</a> · <a href="#راه‌اندازی-سرور-روی-cloudflare">راه‌اندازی</a></p>

---

Nimbus یک تونل شخصی است. یک Worker کوچک روی حساب Cloudflare خودت می‌سازی و برنامه‌های Nimbus ترافیک دستگاهت را از طریق یک WebSocket رمزنگاری‌شده از آن عبور می‌دهند. نه سرور مجازی لازم است و نه سرور مشترکی وجود دارد: هر نصب مال خود توست.

<p align="center">
<img src="docs/assets/s_home_on.webp" width="200"> <img src="docs/assets/s_loc.webp" width="200"> <img src="docs/assets/s_tools.webp" width="200"> <img src="docs/assets/s_set.webp" width="200">
</p>

## امکانات

**برنامه‌ها**
- اندروید ۸ به بالا: VPN کامل کل گوشی، کاشی تنظیمات سریع، اتصال خودکار با روشن شدن، پشتیبانی Always-on و کیل‌سوییچ، سرعت زنده در اعلان
- ویندوز ۱۰ و ۱۱: حالت پروکسی سیستم (بدون ادمین) یا VPN کامل با آداپتور Wintun (حالت TUN)، اجرا با شروع ویندوز
- لینوکس دسکتاپ: همان رابط کاربری، پروکسی سیستم GNOME/KDE یا VPN کامل با TUN، آیکن در منوی برنامه‌ها و اجرای خودکار
- لینوکس خط فرمان: برای سرورها، پروکسی محلی SOCKS5/HTTP
- ۵۵ لوکیشن در ۳۱ کشور، دسته‌بندی‌شده بر اساس کشور مثل Windscribe: کشور را باز کن و شهر را انتخاب کن. هر خروجی یک دیتاسنتر Cloudflare با IP واقعی همان کشور است (پوشهٔ exit). اگر لوکیشنی وصل نشود، برنامه می‌پرسد دوباره تلاش کند یا به بهترین لوکیشن برود
- به‌روزرسانی درجا در همهٔ پلتفرم‌ها؛ بدون نصب دوباره
- تونل انتخابی برای هر برنامه (اندروید)، دور زدن شبکهٔ محلی، جلوگیری از نشتی IPv6، MTU دلخواه
- ضدفیلتر: اثر انگشت TLS مرورگرها (Chrome، Firefox، Safari، Edge)، تکه‌تکه کردن TLS، SNI دلخواه، IP تمیز Cloudflare برای هر پروفایل
- اسکنر IP تمیز داخلی، تست تأخیر همهٔ پروفایل‌ها، عیب‌یابی سایت‌های پرکاربرد
- DNS رمزنگاری‌شده از داخل تونل (DoH) با کش
- اتصال‌های آماده برای باز شدن آنی صفحه‌ها
- رابط فارسی و انگلیسی، تم تیره

**پروتکل (tun/v1)**
- تبادل کلید ECDH P-256 به‌همراه کلید پیش‌اشتراکی، هویت سرور با ECDSA تثبیت‌شده
- HKDF-SHA256 و AES-256-GCM برای هر فریم با IV مبتنی بر شمارنده (مقاوم در برابر تکرار)
- چندین اتصال TCP روی هر WebSocket

**سرور**
- فقط یک Cloudflare Worker؛ پلن رایگان کافی است
- پنل خصوصی برای دریافت پروفایل یا باز کردن مستقیمش در برنامه
- رله‌ٔ اختیاری TCP (Supabase Edge Function) تا سایت‌هایی که پشت Cloudflare هستند هم کار کنند

## دانلود

| سیستم | فایل |
|---|---|
| اندروید (همهٔ پردازنده‌ها) | [Nimbus-1.1.0-android-universal.apk](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-android-universal.apk) |
| نصب‌کنندهٔ ویندوز | [x64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-windows-x64-setup.exe) · [ARM64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-windows-arm64-setup.exe) |
| ویندوز پرتابل x64 | [Nimbus-1.1.0-windows-x64.exe](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-windows-x64.exe) |
| ویندوز ARM64 | [Nimbus-1.1.0-windows-arm64.exe](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-windows-arm64.exe) |
| لینوکس deb | [x64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-linux-x64.deb) · [ARM64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-linux-arm64.deb) |
| لینوکس tar.gz | [x64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-linux-x64.tar.gz) · [ARM64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-linux-arm64.tar.gz) |
| لینوکس خط فرمان | [x64](https://dev.staffwind.ir/nimbus/download/nimbus-cli-1.1.0-linux-x64) · [ARM64](https://dev.staffwind.ir/nimbus/download/nimbus-cli-1.1.0-linux-arm64) |

هش فایل‌ها: [SHA256SUMS.txt](dist/SHA256SUMS.txt). ویندوز به WebView2 مایکروسافت نیاز دارد که روی ویندوز ۱۱ و ویندوز ۱۰ به‌روز از قبل نصب است.

## راه‌اندازی سرور روی Cloudflare

یک حساب رایگان Cloudflare و یک دامنه که DNS آن روی Cloudflare باشد لازم داری. آدرس `workers.dev` هم کار می‌کند ولی در خیلی از شبکه‌ها فیلتر است، پس دامنهٔ شخصی پیشنهاد می‌شود.

### ۱. دریافت کد و ورود

</div>

```bash
git clone https://github.com/zhufyer/nimbus.git
cd nimbus/server
npm install
npx wrangler login
```

<div dir="rtl">

### ۲. ساخت کلیدها

</div>

```bash
npm run keygen
```

<div dir="rtl">

این دستور `IDENTITY_KEY`، `PSK`، `PANEL_TOKEN` و `RELAY_TOKEN` را چاپ می‌کند. آن‌ها را جایی امن نگه دار و به کسی نده.

### ۳. تنظیم دامنه

فایل `wrangler.jsonc` را باز کن و به‌جای `your-domain.com` دامنهٔ خودت را بنویس:

</div>

```jsonc
"routes": [{ "pattern": "example.com/nimbus/*", "zone_name": "example.com" }]
```

<div dir="rtl">

### ۴. انتشار و وارد کردن کلیدها

</div>

```bash
npx wrangler deploy
npx wrangler secret put IDENTITY_KEY   # مقدار مرحلهٔ ۲ را بچسبان
npx wrangler secret put PSK
npx wrangler secret put PANEL_TOKEN
```

<div dir="rtl">

### ۵. فعال‌سازی دستگاه‌ها

آدرس `https://your-domain.com/nimbus/panel?key=<PANEL_TOKEN>` را در مرورگر باز کن.

- روی گوشی‌ای که Nimbus نصب است: دکمهٔ **Open in app** را بزن.
- در غیر این صورت: **Copy link** را بزن، بعد در برنامه برو به **پروفایل‌ها ← + ← چسباندن ← افزودن**.

دکمهٔ بزرگ وسط را بزن. تمام.

### راه‌اندازی از داشبورد (بدون ترمینال)

۱. داشبورد Cloudflare ← **Workers & Pages ← Create ← Worker**، اسمش را `nimbus` بگذار و Deploy کن.
۲. **Edit code** را بزن، همه‌چیز را با محتوای [`server/worker.js`](server/worker.js) جایگزین کن و Deploy کن.
۳. **Settings ← Variables and Secrets**: سه Secret به نام‌های `IDENTITY_KEY`، `PSK` و `PANEL_TOKEN` اضافه کن (با `node server/tools/keygen.mjs` روی هر سیستمی با Node 18 به بالا بساز).
۴. **Settings ← Domains & Routes ← Add route**: `your-domain.com/nimbus/*`.
۵. پنل را مثل مرحلهٔ ۵ باز کن.

### اختیاری: رله برای سایت‌های پشت Cloudflare

Worker نمی‌تواند به IPهای خود Cloudflare اتصال TCP باز کند، پس سایت‌هایی که پشت Cloudflare هستند باز نمی‌شوند. یک رلهٔ کوچک این را حل می‌کند:

</div>

```bash
cd relay/supabase
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase secrets set RELAY_TOKEN=<RELAY_TOKEN مرحلهٔ ۲>
npx supabase functions deploy tcp-relay --no-verify-jwt
```

<div dir="rtl">

بعد در `server/wrangler.jsonc` مقدار `"RELAY_URL": "https://<your-project-ref>.supabase.co/functions/v1/tcp-relay"` را بگذار، Secret را با `npx wrangler secret put RELAY_TOKEN` اضافه کن و دوباره Deploy کن.

### مرجع تنظیمات

| نام | نوع | کاربرد |
|---|---|---|
| `IDENTITY_KEY` | Secret | کلید امضای سرور (JWK). پروفایل‌ها نیمهٔ عمومی‌اش را تثبیت می‌کنند. |
| `PSK` | Secret | کلید پیش‌اشتراکی که در هر نشست استفاده می‌شود. |
| `PANEL_TOKEN` | Secret | کلید باز کردن پنل پروفایل. |
| `RELAY_TOKEN` | Secret | کلید مشترک با رلهٔ اختیاری. |
| `BASE_PATHS` | Var | مسیرهای تونل، جدا با کاما. پیش‌فرض `/nimbus`. |
| `RELAY_URL` | Var | آدرس رلهٔ اختیاری. |
| `DIRECT_HEADSTART_MS` | Var | مهلت اتصال مستقیم قبل از اینکه رله وارد رقابت شود. |
| `CONNECT_TIMEOUT_MS` | Var | مهلت اتصال خروجی. |
| `DNS` | Service binding | Worker اختیاری DoH برای DNS سریع‌تر. |

اگر `IDENTITY_KEY` یا `PSK` را عوض کنی، پروفایل‌های قبلی از کار می‌افتند و باید دوباره از پنل بگیری.

## استفاده از برنامه‌ها

**اندروید:** APK را نصب کن، پروفایل اضافه کن، اتصال را بزن و اجازهٔ VPN بده. برای کیل‌سوییچ به **تنظیمات ← کیل‌سوییچ** برو و *Always-on VPN* و *Block connections without VPN* را روشن کن. اگر روی شبکه‌ات اتصال کند است یا وصل نمی‌شود، **ابزارها ← اسکنر IP تمیز** و **تنظیمات ← تکه‌تکه کردن TLS** را امتحان کن.

**ویندوز:** `Nimbus-…-windows-x64-setup.exe` را اجرا کن (نصب برای همین کاربر، بدون ادمین، با میان‌بر منوی استارت و دسکتاپ). حالت *پروکسی سیستم* ادمین نمی‌خواهد و مرورگرها و بیشتر برنامه‌ها را پوشش می‌دهد. حالت *VPN کامل (TUN)* همهٔ ترافیک را می‌گیرد و موقع اتصال دسترسی ادمین می‌خواهد. پروکسی محلی (SOCKS5 و HTTP) روی `127.0.0.1:10808` است.

**لینوکس دسکتاپ:** `sudo apt install ./Nimbus-1.1.0-linux-x64.deb` (در /opt/nimbus نصب می‌شود و حالت TUN را فعال می‌کند). یا tar.gz را باز کن و `./install.sh` را بزن.

برنامه‌ها خودشان نسخهٔ جدید را پیدا و درجا نصب می‌کنند؛ پروفایل‌ها و تنظیمات می‌مانند.

**لینوکس خط فرمان (سرور):**

</div>

```bash
chmod +x nimbus-cli-1.1.0-linux-x64
./nimbus-cli-1.1.0-linux-x64 proxy profile.json 127.0.0.1:10808
./nimbus-cli-1.1.0-linux-x64 selftest profile.json
```

<div dir="rtl">

`profile.json` این شکلی است: `{"profile": <JSON پنل>, "settings": {}}`.

## حریم خصوصی

Nimbus هیچ آمارگیر و حساب کاربری ندارد. Worker هیچ لاگی از مقصدها یا ترافیک نگه نمی‌دارد؛ فقط لاگ‌های عادی Cloudflare روی حساب خودت هست. پروفایل‌ها کلیدهای تو را دارند، پس فقط با افراد مورد اعتماد به اشتراک بگذار.

## مجوز

MIT. حق Wintun متعلق به WireGuard LLC است و با مجوز خودش منتشر می‌شود.

</div>
