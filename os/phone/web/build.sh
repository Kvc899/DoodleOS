#!/bin/bash
# Puts the browser version together: the shared pages of ../android/assets and what's here.   ./build.sh OUT-FOLDER
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p "$1"; O=$(cd "$1"; pwd)
cp index.html web.js web.css manifest.webmanifest icon-*.png ../android/assets/app.js ../android/assets/app.css "$O/"
V=$(cat index.html web.js web.css manifest.webmanifest ../android/assets/app.js ../android/assets/app.css sw.js | (sha256sum 2>/dev/null || shasum -a 256) | cut -c1-12)
sed "s/VERSION/doodle-phone-$V/" sw.js > "$O/sw.js"
echo "$O: doodle-phone-$V"
