#!/usr/bin/env bash
# Nimbus desktop installer for Linux (per-user; sudo only for the optional TUN permission).
set -e
DIR=$(cd "$(dirname "$0")" && pwd)
BIN="$HOME/.local/bin"; APPS="$HOME/.local/share/applications"; ICONS="$HOME/.local/share/icons/hicolor/256x256/apps"
mkdir -p "$BIN" "$APPS" "$ICONS"
install -m 755 "$DIR/nimbus" "$BIN/nimbus"
install -m 644 "$DIR/nimbus.png" "$ICONS/nimbus.png"
sed "s|@BIN@|$BIN/nimbus|" "$DIR/nimbus.desktop" > "$APPS/nimbus.desktop"
command -v update-desktop-database >/dev/null && update-desktop-database "$APPS" 2>/dev/null || true
echo "Nimbus installed. Open it from your app menu, or run: nimbus"
if [ "${1:-}" != "--no-tun" ] && command -v setcap >/dev/null; then
  echo
  echo "Full VPN (TUN) mode needs network permissions. Granting them now (sudo):"
  sudo setcap cap_net_admin,cap_net_raw+ep "$BIN/nimbus" && echo "TUN mode enabled." || echo "Skipped. System proxy mode works without it."
fi
case ":$PATH:" in *":$BIN:"*) ;; *) echo; echo "Add $BIN to your PATH to run 'nimbus' from a terminal.";; esac
echo
echo "Nimbus uses Chromium, Chrome, Edge or Brave for its window if one is installed; otherwise it opens in your browser."
