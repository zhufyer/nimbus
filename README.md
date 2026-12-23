<p align="center"><img src="docs/assets/icon.png" width="96" alt="Nimbus"></p>
<h1 align="center">Nimbus</h1>
<p align="center"><b>Your own VPN on Cloudflare Workers.</b> Free to host, fast on Cloudflare's edge, with apps for Android and Windows.</p>
<p align="center"><a href="https://dev.staffwind.ir/nimbus/">Website</a> · <a href="README.fa.md">فارسی</a> · <a href="#download">Download</a> · <a href="#deploy-your-server-on-cloudflare">Deploy</a></p>

---

Nimbus is a self-hosted tunnel. You deploy a small Worker on your own Cloudflare account, and the Nimbus apps carry your device's traffic through it over an encrypted WebSocket. Nothing runs on a VPS, and there is no shared server: every install is yours.

<p align="center">
<img src="docs/assets/e_home_on.webp" width="200"> <img src="docs/assets/e_loc.webp" width="200"> <img src="docs/assets/e_tools.webp" width="200"> <img src="docs/assets/e_set.webp" width="200">
</p>

## Features

**Apps**
- Android 8+: full-device VPN (VpnService), Quick Settings tile, connect on boot, always-on/kill-switch support, live speed in the notification
- Windows 10/11: System-proxy mode (no admin) or full VPN through a Wintun adapter (TUN mode), start with Windows
- Linux desktop app: same interface, GNOME/KDE system proxy or full VPN through TUN, app menu entry and autostart
- Linux CLI: for servers, local SOCKS5/HTTP proxy
- 55 exit locations in 31 countries, grouped by country like Windscribe: open a country, pick a city. Each exit is a Cloudflare data center with a real IP from that country (see [exit/](exit/)). Best Location picks the nearest edge; if a location fails, the app asks to retry or switch to Best Location
- In-place updates on every platform
- Split tunneling per app (Android), bypass LAN, IPv6 leak blocking, custom MTU
- Anti-censorship: browser TLS fingerprints (Chrome, Firefox, Safari, Edge), TLS ClientHello fragmentation, custom SNI, clean Cloudflare IP per profile
- Built-in clean IP scanner, latency test for every profile, diagnostics for popular sites
- Encrypted DNS through the tunnel (DoH), with caching
- Warm connection pool for instant page loads
- Persian and English UI, dark theme

**Protocol (tun/v1)**
- ECDH P-256 key exchange + pre-shared key, server identity pinned with ECDSA
- HKDF-SHA256, AES-256-GCM per frame with sequence-number IVs (replay-safe)
- Many TCP streams per WebSocket

**Server**
- One Cloudflare Worker, free plan works
- Private panel to download profiles or open them straight in the app
- Optional TCP relay (Supabase Edge Function) so Cloudflare-hosted sites work through the tunnel too

## Download

| Platform | File |
|---|---|
| Android (all CPUs) | [Nimbus-1.1.0-android-universal.apk](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-android-universal.apk) |
| Windows installer | [x64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-windows-x64-setup.exe) · [ARM64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-windows-arm64-setup.exe) |
| Windows portable | [x64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-windows-x64.exe) · [ARM64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-windows-arm64.exe) |
| Linux .deb | [x64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-linux-x64.deb) · [ARM64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-linux-arm64.deb) |
| Linux tar.gz | [x64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-linux-x64.tar.gz) · [ARM64](https://dev.staffwind.ir/nimbus/download/Nimbus-1.1.0-linux-arm64.tar.gz) |
| Linux CLI | [x64](https://dev.staffwind.ir/nimbus/download/nimbus-cli-1.1.0-linux-x64) · [ARM64](https://dev.staffwind.ir/nimbus/download/nimbus-cli-1.1.0-linux-arm64) |

The apps check for new versions and update in place: Windows and Linux swap the program file and restart, Android installs the new APK over the old one. Profiles and settings stay.

Checksums: [SHA256SUMS.txt](dist/SHA256SUMS.txt). Windows needs the Microsoft Edge WebView2 Runtime (built into Windows 11 and current Windows 10).

## Deploy your server on Cloudflare

You need a free Cloudflare account and a domain whose DNS is on Cloudflare. A `workers.dev` address also works, but it is blocked on many networks, so a domain is recommended.

### 1. Get the code and log in

```bash
git clone https://github.com/zhufyer/nimbus.git
cd nimbus/server
npm install
npx wrangler login
```

### 2. Generate your keys

```bash
npm run keygen
```

This prints `IDENTITY_KEY`, `PSK`, `PANEL_TOKEN` and `RELAY_TOKEN`. Keep them private.

### 3. Set your domain

Open `wrangler.jsonc` and replace `your-domain.com` with your domain:

```jsonc
"routes": [{ "pattern": "example.com/nimbus/*", "zone_name": "example.com" }]
```

### 4. Deploy and add the secrets

```bash
npx wrangler deploy
npx wrangler secret put IDENTITY_KEY   # paste the value from step 2
npx wrangler secret put PSK
npx wrangler secret put PANEL_TOKEN
```

### 5. Activate your devices

Open `https://your-domain.com/nimbus/panel?key=<PANEL_TOKEN>` in a browser.

- On a phone with Nimbus installed: tap **Open in app**.
- Anywhere else: tap **Copy link**, then in the app go to **Profiles → + → Paste → Add**.

Press the big button. Done.

### Deploy from the dashboard (no terminal)

1. Cloudflare dashboard → **Workers & Pages → Create → Worker**, name it `nimbus`, Deploy.
2. **Edit code**, replace everything with [`server/worker.js`](server/worker.js), Deploy.
3. **Settings → Variables and Secrets**: add the secrets `IDENTITY_KEY`, `PSK`, `PANEL_TOKEN` (generate them with `node server/tools/keygen.mjs`, or any machine with Node 18+).
4. **Settings → Domains & Routes → Add route**: `your-domain.com/nimbus/*`.
5. Open the panel as in step 5.

### Optional: relay for Cloudflare-hosted sites

Workers cannot open TCP connections to Cloudflare's own IP ranges, so sites behind Cloudflare would fail. A tiny relay fixes that:

```bash
cd relay/supabase
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase secrets set RELAY_TOKEN=<RELAY_TOKEN from step 2>
npx supabase functions deploy tcp-relay --no-verify-jwt
```

Then in `server/wrangler.jsonc` set `"RELAY_URL": "https://<your-project-ref>.supabase.co/functions/v1/tcp-relay"`, add the secret with `npx wrangler secret put RELAY_TOKEN`, and deploy again.

### Settings reference

| Name | Kind | Purpose |
|---|---|---|
| `IDENTITY_KEY` | secret | Server signing key (JWK). Profiles pin its public half. |
| `PSK` | secret | Pre-shared key mixed into every session. |
| `PANEL_TOKEN` | secret | Opens the profile panel. |
| `RELAY_TOKEN` | secret | Shared with the optional relay. |
| `BASE_PATHS` | var | Tunnel paths, comma separated. Default `/nimbus`. |
| `RELAY_URL` | var | Optional relay URL. |
| `DIRECT_HEADSTART_MS` | var | How long a direct connection gets before the relay races it. |
| `CONNECT_TIMEOUT_MS` | var | Outbound connect timeout. |
| `DNS` | service binding | Optional DoH Worker for faster DNS. |

Changing `IDENTITY_KEY` or `PSK` invalidates existing profiles; download them again from the panel.

## Using the apps

**Android:** install the APK, add a profile, press connect and allow the VPN. For a kill switch, open **Settings → Kill switch** and turn on *Always-on VPN* and *Block connections without VPN*. If connecting is slow or fails on your network, try **Tools → Clean IP scanner** and **Settings → TLS fragmentation**.

**Windows:** run `Nimbus-…-windows-x64-setup.exe` (per-user install, no admin; Start menu and desktop shortcuts, uninstall from Settings → Apps). *System proxy* mode needs no admin and covers browsers and most apps. *Full VPN (TUN)* captures all traffic; Nimbus asks for administrator rights when you connect. The local proxy (SOCKS5 + HTTP) listens on `127.0.0.1:10808`.

**Linux desktop:**

```bash
sudo apt install ./Nimbus-1.1.0-linux-x64.deb      # installs to /opt/nimbus, enables TUN mode
# or, per user without a package:
tar xzf Nimbus-1.1.0-linux-x64.tar.gz && cd Nimbus-1.1.0-linux-x64 && ./install.sh
```

The window uses Chromium, Chrome, Edge or Brave when one is installed, otherwise your default browser. `nimbus --no-window` runs it headless and prints the local UI address.

**Linux CLI (servers):**

```bash
chmod +x nimbus-cli-1.1.0-linux-x64
./nimbus-cli-1.1.0-linux-x64 proxy profile.json 127.0.0.1:10808     # SOCKS5/HTTP proxy
./nimbus-cli-1.1.0-linux-x64 selftest profile.json                    # check the tunnel
```

`profile.json` is `{"profile": <the JSON from your panel>, "settings": {}}`.

## Build from source

```bash
# Android (Go 1.27+, JDK 17+, aapt, zipalign, Android platform 34/35 jars, build-tools 35)
SDK=/path/to/android-sdk ./build.sh

# Linux desktop app / CLI
cd core && go build -tags gui -o nimbus . && go build -o nimbus-cli .

# Windows (exe + NSIS installer) and Linux (.deb, tar.gz, CLI), x64 and ARM64
./build-desktop.sh
```

Layout: `server/` Worker · `exit/` location exits · `relay/` optional relay · `core/` Go engine shared by every client · `android/` Android app · `docs/` website.

## Privacy

Nimbus has no analytics and no accounts. The Worker keeps no logs of destinations or traffic; Cloudflare's own request logs apply to your account. Profiles contain your keys, so share them only with people you trust.

## License

MIT. Wintun is © WireGuard LLC and distributed under its own license (`core/wintun/LICENSE.txt`).
