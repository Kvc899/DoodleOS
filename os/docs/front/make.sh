#!/bin/sh
# Draws the GitHub page's pictures from art.html with Chrome: docs/front/make.sh
set -eu
D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
CHROME=${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}
for x in hero-light:640 hero-dark:640 steps-light:300 cards-light:544 cards-dark:544 check-light:430 check-dark:430; do
  "$CHROME" --headless=new --disable-gpu --no-first-run --user-data-dir="$T" --allow-file-access-from-files --hide-scrollbars \
    --default-background-color=00000000 --force-device-scale-factor=1.5 --window-size="1280,${x#*:}" --virtual-time-budget=3000 \
    --screenshot="$D/${x%:*}.png" "file://$D/art.html#${x%:*}" 2>/dev/null
done
