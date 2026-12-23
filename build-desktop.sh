#!/usr/bin/env bash
# Builds the desktop apps: Windows (setup + portable exe) and Linux (.deb, .tar.gz, raw binary for in-app updates) for x64 and ARM64,
# plus the headless Linux CLI. The UI is shared with Android and embedded into the binary.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd); cd "$ROOT/core"
VERSION=$(grep -oP 'const version = "\K[^"]+' desktop.go)
export GOTOOLCHAIN=local
rm -rf winui && cp -r ../android/assets/ui winui && cp bridge.js winui/
sed -i 's|<script src="i18n.js"></script>|<script src="bridge.js"></script>\n<script src="i18n.js"></script>|' winui/index.html
D="$ROOT/dist"; mkdir -p "$D"; rm -f "$D"/Nimbus-* "$D"/nimbus-*
LD="-s -w -buildid="
for a in amd64 arm64; do
  n=x64; [[ $a == arm64 ]] && n=arm64
  # Windows: portable exe (also what the app updates itself from) + per-user installer
  CGO_ENABLED=0 GOOS=windows GOARCH=$a go build -trimpath -ldflags="$LD -H windowsgui" -o "$D/Nimbus-$VERSION-windows-$n.exe" .
  (cd "$ROOT/windows" && makensis -V2 -DARCH=$n -DVERSION=$VERSION -DEXE="$D/Nimbus-$VERSION-windows-$n.exe" installer.nsi)
  # Linux desktop + CLI
  CGO_ENABLED=0 GOOS=linux GOARCH=$a go build -tags gui -trimpath -ldflags="$LD" -o "$D/Nimbus-$VERSION-linux-$n" .
  CGO_ENABLED=0 GOOS=linux GOARCH=$a go build -trimpath -ldflags="$LD" -o "$D/nimbus-cli-$VERSION-linux-$n" .
  # .deb (installs to /opt/nimbus, updates in place through apt)
  P=$(mktemp -d); mkdir -p "$P/DEBIAN" "$P/opt/nimbus" "$P/usr/bin" "$P/usr/share/applications" "$P/usr/share/icons/hicolor/256x256/apps"
  install -m 755 "$D/Nimbus-$VERSION-linux-$n" "$P/opt/nimbus/nimbus"; ln -s /opt/nimbus/nimbus "$P/usr/bin/nimbus"
  sed "s|@BIN@|/opt/nimbus/nimbus|" "$ROOT/linux/nimbus.desktop" > "$P/usr/share/applications/nimbus.desktop"
  install -m 644 "$ROOT/linux/nimbus.png" "$P/usr/share/icons/hicolor/256x256/apps/nimbus.png"
  cat > "$P/DEBIAN/control" <<C
Package: nimbus
Version: $VERSION
Section: net
Priority: optional
Architecture: $a
Maintainer: zhufyer
Homepage: https://dev.staffwind.ir/nimbus/
Recommends: chromium | chromium-browser | google-chrome-stable | microsoft-edge-stable | brave-browser, libcap2-bin
Description: Nimbus — encrypted tunnel on Cloudflare Workers
 Desktop client with system proxy and full VPN (TUN) modes.
C
  printf '#!/bin/sh\nset -e\ncommand -v setcap >/dev/null && setcap cap_net_admin,cap_net_raw+ep /opt/nimbus/nimbus || true\ncommand -v update-desktop-database >/dev/null && update-desktop-database -q || true\n' > "$P/DEBIAN/postinst"
  chmod 755 "$P/DEBIAN/postinst"
  dpkg-deb --root-owner-group -Zxz --build "$P" "$D/Nimbus-$VERSION-linux-$n.deb" >/dev/null; rm -rf "$P"
  # .tar.gz (per-user install script)
  T=$(mktemp -d)/Nimbus-$VERSION-linux-$n; mkdir -p "$T"
  cp "$D/Nimbus-$VERSION-linux-$n" "$T/nimbus"; cp "$ROOT"/linux/{install.sh,uninstall.sh,nimbus.desktop,nimbus.png} "$T/"
  printf "Nimbus $VERSION for Linux\n\nInstall:   ./install.sh\nRun:       nimbus   (or from your app menu)\nHeadless:  nimbus --no-window\nRemove:    ./uninstall.sh\n\nUpdates install in place from inside the app.\n" > "$T/README.txt"
  tar -C "$(dirname "$T")" -czf "$D/Nimbus-$VERSION-linux-$n.tar.gz" "$(basename "$T")"; rm -rf "$(dirname "$T")"
done
cd "$D" && sha256sum Nimbus-* nimbus-* > SHA256SUMS.txt && ls -la
