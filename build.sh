#!/usr/bin/env bash
# Builds Nimbus.apk without Gradle: Go core -> aapt -> javac -> d8 -> zipalign -> apksigner
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
SDK=${SDK:-/workspace/work/android-sdk}
AJAR=$SDK/android-35/android.jar
AJAR_RES=$SDK/x_platform-34-ext7_r03.zip/android-34/android.jar  # aapt v1 cannot read the 35 sparse table
BT=$SDK/android-15
OUT=$ROOT/out
APP=$ROOT/android
export PATH=${GOROOT_BIN:-/workspace/work/go/bin}:/usr/local/go/bin:$PATH GOTOOLCHAIN=local GOPATH=${GOPATH:-/workspace/work/gopath} GOMODCACHE=${GOMODCACHE:-/workspace/work/gopath/mod} GOFLAGS=-mod=mod

if [[ "${SKIP_CORE:-0}" != 1 ]]; then
  echo "▸ core"
  (cd "$ROOT/core" && for a in "arm64-v8a arm64 " "armeabi-v7a arm 7" "x86_64 amd64 "; do set -- $a
     mkdir -p "$APP/lib/$1"
     CGO_ENABLED=0 GOOS=linux GOARCH=$2 GOARM=${3:-} go build -trimpath -ldflags="-s -w -buildid=" -o "$APP/lib/$1/libnimbus.so" .
   done)
fi

rm -rf "$OUT/build" && mkdir -p "$OUT/build/gen" "$OUT/build/classes" "$OUT/build/dex" "$OUT/build/pkg"
echo "▸ resources"
aapt package -f -m -J "$OUT/build/gen" -M "$APP/AndroidManifest.xml" -S "$APP/res" -A "$APP/assets" -I "$AJAR_RES" \
  --min-sdk-version 26 --target-sdk-version 35 -F "$OUT/build/res.apk"

echo "▸ java"
javac -nowarn -Xlint:-options -source 17 -target 17 -encoding UTF-8 -cp "$AJAR" -d "$OUT/build/classes" \
  $(find "$APP/src" "$OUT/build/gen" -name '*.java')

echo "▸ dex"
java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib "$AJAR" --output "$OUT/build/dex" \
  $(find "$OUT/build/classes" -name '*.class')

echo "▸ package"
cp "$OUT/build/res.apk" "$OUT/build/unsigned.apk"
(cd "$OUT/build/dex" && zip -q -X "$OUT/build/unsigned.apk" classes.dex)
(cd "$APP" && zip -q -X -r "$OUT/build/unsigned.apk" lib)
zipalign -f -p 4 "$OUT/build/unsigned.apk" "$OUT/build/aligned.apk"

echo "▸ sign"
KS=${KEYSTORE:-$ROOT/keys/nimbus-release.jks}
if [[ ! -f "$KS" ]]; then
  mkdir -p "$(dirname "$KS")"
  keytool -genkeypair -keystore "$KS" -storepass "${KS_PASS:-nimbus-release}" -keypass "${KS_PASS:-nimbus-release}" -alias nimbus \
    -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=Nimbus, O=Nimbus" >/dev/null 2>&1
fi
java -jar "$BT/lib/apksigner.jar" sign --ks "$KS" --ks-pass pass:"${KS_PASS:-nimbus-release}" --ks-key-alias nimbus \
  --min-sdk-version 26 --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out "$OUT/Nimbus.apk" "$OUT/build/aligned.apk"
java -jar "$BT/lib/apksigner.jar" verify --min-sdk-version 26 "$OUT/Nimbus.apk"
ls -la "$OUT/Nimbus.apk"
