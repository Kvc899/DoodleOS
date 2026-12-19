#!/bin/bash
# Builds Doodle Phone Connect for Android, without Android Studio or Gradle.
#   TOOLS=DIR KEYSTORE=FILE KEYPASS=FILE ./build.sh OUT.apk
# TOOLS has: android.jar (Android's own classes, from the open-source project), aapt2, r8.jar, apksig.jar. Needs a JDK (17 or newer).
# KEYSTORE (PKCS12): the key the app is signed with. Phones only take an update that's signed with the same key, so keep it safe and out of the source.
set -euo pipefail
cd "$(dirname "$0")"; OUT=$(realpath -m "$1"); W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
if [ -n "${LINKED:-}" ]; then cp -r "$LINKED/." "$W/"                       # a folder with app.apk and gen/, when aapt2 ran on another computer
else
  "$TOOLS/aapt2" compile --dir res -o "$W/res.zip"
  "$TOOLS/aapt2" link -o "$W/app.apk" -I "$TOOLS/android.jar" --manifest AndroidManifest.xml --java "$W/gen" -A assets --auto-add-overlay "$W/res.zip"
fi
mkdir "$W/classes"; javac -encoding UTF-8 -nowarn --release 17 -proc:none -classpath "$TOOLS/android.jar" -d "$W/classes" $(find src "$W/gen" -name '*.java')
(cd "$W/classes" && jar cf "$W/classes.jar" .)
java -cp "$TOOLS/r8.jar" com.android.tools.r8.D8 --release --min-api 29 --lib "$TOOLS/android.jar" --lib "$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")" --output "$W" "$W/classes.jar"
(cd "$W" && jar uf app.apk classes.dex 2>/dev/null || zip -qj app.apk classes.dex)
java -cp "$TOOLS/apksig.jar" sign/Sign.java "$KEYSTORE" "$KEYPASS" "$W/app.apk" "$OUT"
echo "$OUT: $(stat -c %s "$OUT") bytes"
