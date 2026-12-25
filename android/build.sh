#!/bin/bash
# Builds the signed Android app with the SDK tools only: no Gradle, nothing to download.
#   android/build.sh <host> [version code]     e.g. android/build.sh erp.example.com 3
set -euo pipefail
HOST=${1:?host name of the deployed web app}; ROOT=$(cd "$(dirname "$0")/.." && pwd); CODE=${2:-$(git -C "$ROOT" rev-list --count HEAD)}
[[ $HOST =~ ^[a-z0-9.-]+$ ]] || { echo "bad host"; exit 1; }
SDK=${ANDROID_HOME:-$HOME/Library/Android/sdk}; BT=$(ls -d "$SDK"/build-tools/* | sort -V | tail -1); JAR=$SDK/platforms/android-36/android.jar
export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home}; export PATH=$JAVA_HOME/bin:$PATH
VER=$(sed -n 's/.*"version": "\(.*\)".*/\1/p' "$ROOT/package.json"); KS=$ROOT/data/android.p12; PW=$ROOT/data/android.pass
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT; cp -R "$ROOT/android/res" "$ROOT/android/src" "$ROOT/android/AndroidManifest.xml" "$W"; cd "$W"
grep -rl '@HOST@' . | while read -r f; do sed -i.bak "s/@HOST@/$HOST/g" "$f"; rm "$f.bak"; done
# The signing key identifies the app for ever. Losing it means nobody can update an installed app, so it lives in data/ and must be backed up.
if [ ! -f "$KS" ]; then umask 077; mkdir -p "$ROOT/data"; openssl rand -hex 24 > "$PW"; keytool -genkeypair -keystore "$KS" -storetype PKCS12 -storepass:file "$PW" -alias app -keyalg RSA -keysize 3072 -validity 10950 -dname "CN=Dawith ONE" 2>/dev/null; echo "new signing key: $KS"; fi
"$BT/aapt2" compile --dir res -o res.zip; mkdir gen cls dex
"$BT/aapt2" link -I "$JAR" --manifest AndroidManifest.xml --java gen --version-code "$CODE" --version-name "$VER" --auto-add-overlay -o app.apk res.zip
for f in src/android/support/customtabs/*.aidl; do "$BT/aidl" -p"$SDK/platforms/android-36/framework.aidl" -Isrc -ogen "$f"; done
javac -nowarn --release 11 -Xlint:-options -cp "$JAR" -d cls $(find src gen -name '*.java') 2> javac.log || { cat javac.log; exit 1; }
"$BT/d8" --release --min-api 26 --lib "$JAR" --output dex $(find cls -name '*.class'); (cd dex && zip -q ../app.apk classes.dex)
"$BT/zipalign" -f -P 16 4 app.apk out.apk; "$BT/apksigner" sign --ks "$KS" --ks-pass "file:$PW" --out "$ROOT/public/dawith-one.apk" out.apk; rm -f "$ROOT/public/dawith-one.apk.idsig"
FP=$(keytool -list -v -keystore "$KS" -storepass:file "$PW" -alias app | sed -n 's/.*SHA256: //p'); mkdir -p "$ROOT/public/.well-known"
printf '[{ "relation": ["delegate_permission/common.handle_all_urls"], "target": { "namespace": "android_app", "package_name": "kr.dawith.one", "sha256_cert_fingerprints": ["%s"] } }]\n' "$FP" > "$ROOT/public/.well-known/assetlinks.json"
"$BT/apksigner" verify --min-sdk-version 26 "$ROOT/public/dawith-one.apk" && ls -l "$ROOT/public/dawith-one.apk"
