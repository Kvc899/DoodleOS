#!/bin/bash
# The App Store pictures for Doodle Phone Connect: 1320×2868 (6.9-inch iPhone), 1206×2622 (6.3-inch), 1284×2778 (6.5-inch)
# 2064×2752 (13-inch iPad) and 1398×2034 / 2007×2853 (iPhone duo, opened),
# plus the header (3840×1646), universal (5244×2950) and search-result (3840×2560) pictures, into OUT.
#   phone/appstore/make.sh OUT
set -euo pipefail
cd "$(dirname "$0")"; OUT=$(mkdir -p "$1" && cd "$1" && pwd)
CH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
q() { python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))' "$1"; }
n=0
while IFS='|' read -r shot title sub; do
  n=$((n+1)); f="$OUT/6.9-inch/$n-$shot.png"; mkdir -p "$OUT/6.9-inch" "$OUT/6.5-inch"
  "$CH" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files --user-data-dir="$OUT/.chrome" \
    --force-device-scale-factor=3 --window-size=440,956 --virtual-time-budget=3000 --screenshot="$f" \
    "file://$PWD/frame.html?shot=$shot&t=$(q "$title")&s=$(q "$sub")" >/dev/null 2>&1
  sips -s format png -s formatOptions best -z 2778 1284 "$f" --out "$OUT/6.5-inch/$n-$shot.png" >/dev/null   # same picture, the other sizes
  mkdir -p "$OUT/6.3-inch" "$OUT/ipad-13-inch"; sips -s format png -z 2622 1206 "$f" --out "$OUT/6.3-inch/$n-$shot.png" >/dev/null
  "$CH" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files --user-data-dir="$OUT/.chrome" \
    --force-device-scale-factor=2 --window-size=1032,1376 --virtual-time-budget=3000 --screenshot="$OUT/ipad-13-inch/$n-$shot.png" \
    "file://$PWD/frame-ipad.html?shot=$shot&t=$(q "$title")&s=$(q "$sub")" >/dev/null 2>&1
  for d in "2 699,1017 iphone-duo-1398x2034" "3 669,951 iphone-duo-2007x2853"; do set -- $d; mkdir -p "$OUT/$3"
    "$CH" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files --user-data-dir="$OUT/.chrome" \
      --force-device-scale-factor=$1 --window-size=$2 --virtual-time-budget=3000 --screenshot="$OUT/$3/$n-$shot.png" \
      "file://$PWD/frame-duo.html?shot=$shot&t=$(q "$title")&s=$(q "$sub")" >/dev/null 2>&1
  done
  echo "$f"
done <<'LIST'
home|Your phone and your computer, together|Files, clipboard and what you were doing, on whichever one is in your hand.
pad|A trackpad and keyboard in your pocket|Run a presentation or a film from the couch.
ai|Ask your computer’s own AI|It answers from your computer. Nothing goes to the cloud.
media|The music on your computer, from here|Play, skip and turn it up from anywhere in the room.
settings|You choose what they share|Every switch is yours. No account, no ads, no tracking.
pair|Connect safely in seconds|Compare the letters on both screens, then say yes.
LIST
# Header and search-result pictures to Apple's creative-asset templates (key art inside each art safe area)
for d in "1920,823 header-3840x1646.png 1097,493,1646,661" "2622,1475 universal-5244x2950.png 1921,660,1402,962" \
         "1920,1280 search-result-3840x2560.png 836,765,2168,1030"; do set -- $d
  "$CH" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files --user-data-dir="$OUT/.chrome" \
    --force-device-scale-factor=2 --window-size=$1 --virtual-time-budget=4000 --screenshot="$OUT/$2" \
    "file://$PWD/hero.html?w=${1%,*}&h=${1#*,}&safe=$3" >/dev/null 2>&1
done
rm -rf "$OUT/.chrome"
