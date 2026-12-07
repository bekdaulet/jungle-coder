#!/bin/bash
# Build JungleCoder.apk without Gradle, straight from the Android SDK tools.
#   VC=5 VN=3.1 ./build.sh        (raise VC for every new version you install over an old one)
# Runs the level checks first (tests/verify.mjs) and refuses to build if any fail.
set -euo pipefail
cd "$(dirname "$0")"

export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"; export PATH="$JAVA_HOME/bin:$PATH"
SDK="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
BT="$SDK/build-tools/36.0.0"; PJ="$SDK/platforms/android-36/android.jar"
VC=${VC:-5}; VN=${VN:-3.1}; B=build; APK=JungleCoder.apk

# Signing key: pass your own with KS_FILE + KS_PASS_FILE (a file holding the password),
# otherwise a new local key is made on the first build. Keys are never committed (.gitignore).
KS="${KS_FILE:-jungle-coder.jks}"; PW="${KS_PASS_FILE:-signing.pass}"

out=$(node tests/verify.mjs 2>&1) || { echo "$out" | tail -25; echo "Level checks FAILED, not building."; exit 1; }
echo "$out" | tail -1

rm -rf "$B"; mkdir -p "$B/classes" "$B/dex"
"$BT/aapt2" compile --dir app/res -o "$B/res.zip"
javac -nowarn --release 11 -classpath "$PJ" -d "$B/classes" $(find app/java -name '*.java')
"$BT/d8" --release --min-api 24 --lib "$PJ" --output "$B/dex" $(find "$B/classes" -name '*.class')
"$BT/aapt2" link -o "$B/base.apk" -I "$PJ" --manifest app/AndroidManifest.xml -R "$B/res.zip" -A app/assets \
  --min-sdk-version 24 --target-sdk-version 36 --version-code "$VC" --version-name "$VN" --replace-version
(cd "$B/dex" && zip -q -j ../base.apk classes.dex)
"$BT/zipalign" -p -f 4 "$B/base.apk" "$B/aligned.apk"

if [ ! -f "$KS" ]; then
  [ -f "$PW" ] || { openssl rand -hex 16 > "$PW"; chmod 600 "$PW"; }
  keytool -genkeypair -keystore "$KS" -alias jungle -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$(cat "$PW")" -keypass "$(cat "$PW")" -dname "CN=Jungle Coder"
fi
"$BT/apksigner" sign --ks "$KS" --ks-pass "file:$PW" --out "$APK" "$B/aligned.apk"
"$BT/apksigner" verify "$APK"
rm -rf "$B"
echo "Built: $(pwd)/$APK (version $VN, code $VC)"
