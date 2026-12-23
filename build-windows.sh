#!/usr/bin/env bash
# Builds Nimbus for Windows (x64 + ARM64). The UI is shared with Android and embedded into the exe.
set -euo pipefail
cd "$(dirname "$0")/core"
export GOTOOLCHAIN=local
rm -rf winui && cp -r ../android/assets/ui winui && cp bridge.js winui/
sed -i 's|<script src="i18n.js"></script>|<script src="bridge.js"></script>\n<script src="i18n.js"></script>|' winui/index.html
mkdir -p ../dist
for a in amd64 arm64; do
  n=x64; [[ $a == arm64 ]] && n=arm64
  CGO_ENABLED=0 GOOS=windows GOARCH=$a go build -trimpath -ldflags="-s -w -H windowsgui -buildid=" -o "../dist/Nimbus-windows-$n.exe" .
done
ls -la ../dist
