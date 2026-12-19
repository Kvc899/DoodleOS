#!/bin/sh
# Publishes the two DoodleOS websites from packaging/release.conf, each a Cloudflare Worker serving static files:
#   SITE_URL      website/public: the main site. Download sizes and checksums are filled in from what is actually
#                 at DOWNLOADS_URL (run packaging/publish-github.sh downloads first); the no-USB install scripts go in install/.
#   DEV_SITE_URL  website/dev: the developer site (App Check, Doodle Signature, SDK, AI API). It shares the main
#                 site's styles, fonts, logo and App Check demo. The two link to each other. Its sdk/ folder holds the
#                 SDK for Mac, Windows and Linux (built here by sdk/build-wheel.py) and the scripts that install it.
#
#   website/publish-site.sh            build both and upload both
#   website/publish-site.sh --local D  build into D/main and D/dev only (to look: python3 -m http.server -d D/main)
#
# Needs: wrangler logged in to the Cloudflare account that has the domain (npx wrangler login).
set -eu
OS=$(cd "$(dirname "$0")/.." && pwd)
. "${DOODLE_RELEASE_CONF:-$OS/packaging/release.conf}"
die() { echo "publish-site: $*" >&2; exit 1; }
[ -n "${SITE_URL:-}" ] && [ -n "${CF_SITE_WORKER:-}" ] && [ -n "${DOWNLOADS_URL:-}" ] && [ -n "${DOWNLOADS_PAGE:-}" ] && [ -n "${DEV_SITE_URL:-}" ] && [ -n "${CF_DEV_WORKER:-}" ] && [ -n "${SDK_VERSION:-}" ] && [ -n "${SOURCE_URL:-}" ] ||
  die "set SITE_URL, CF_SITE_WORKER, DEV_SITE_URL, CF_DEV_WORKER, SDK_VERSION, SOURCE_URL, DOWNLOADS_URL and DOWNLOADS_PAGE in packaging/release.conf first."

LOCAL=
case ${1:-} in
  '') ;;
  --local) LOCAL=${2:?folder} ;;
  -h|--help) sed -n '2,/^set -eu/{/^#/s/^# \{0,1\}//p;}' "$0"; exit 0 ;;
  *) die "unknown option: $1 (nothing was published; see --help)" ;;
esac
if [ -n "$LOCAL" ]; then DEST=$LOCAL/main DEVDEST=$LOCAL/dev; else DEST=$HOME/.cache/doodleos-site DEVDEST=$HOME/.cache/doodleos-dev; fi
SITE=${SITE_URL%/} DEV=${DEV_SITE_URL%/}
host() { h=${1#https://}; echo "${h%%/*}"; }
BASE=${DOWNLOADS_URL%/}

case $DOWNLOADS_PAGE in https://github.com/*) FILES_AT=GitHub ;; *) FILES_AT='Hugging Face' ;; esac

# what's online: checksum and size of each image
for a in amd64 arm64; do
  iso=doodleos-$RELEASE-$a.iso
  if [ -n "${DOODLE_ISO_DIR:-}" ]; then     # for a launch: the ISOs aren't public yet, so take what's in that folder
    sha=$(cut -d' ' -f1 "$DOODLE_ISO_DIR/$iso.sha256") && [ "$(shasum -a 256 "$DOODLE_ISO_DIR/$iso" | cut -d' ' -f1)" = "$sha" ] ||
      die "$DOODLE_ISO_DIR/$iso doesn't match its .sha256"
    size=$(awk -v b="$(wc -c < "$DOODLE_ISO_DIR/$iso")" 'BEGIN { printf "%.1f GB", b / 1e9 }')
    eval "SHA_$a=\$sha SIZE_$a=\$size"
    continue
  fi
  sha=$(curl -fsSL "$BASE/$iso.sha256" | cut -d' ' -f1) || die "$BASE/$iso.sha256 isn't online: run packaging/publish-github.sh downloads first"
  case $sha in *[!0-9a-f]*|'') die "$BASE/$iso.sha256 doesn't hold a checksum" ;; esac
  [ ${#sha} = 64 ] || die "$BASE/$iso.sha256 doesn't hold a checksum"
  bytes=$(curl -fsSL -r 0-0 -o /dev/null -D - "$BASE/$iso" | awk 'tolower($1) == "content-range:" { sub(".*/", ""); n = $0 + 0 } END { print n }')
  [ -n "$bytes" ] && [ "$bytes" -gt 0 ] || die "$BASE/$iso isn't online"
  size=$(awk -v b="$bytes" 'BEGIN { printf "%.1f GB", b / 1e9 }')
  eval "SHA_$a=\$sha SIZE_$a=\$size"
done

# The developer site says whether the Doodle Signature notary is open: only once release.conf has its address, and
# only if it really answers there with a key that DoodleOS ships (it can need a minute to wake up).
NOTARY=${NOTARY_URL:-}; NOTARY=${NOTARY%/}
if [ -n "$NOTARY" ]; then
  keys=$(curl -fsS -m 120 "$NOTARY/v1/keys" 2>/dev/null || curl -fsS -m 120 --doh-url https://1.1.1.1/dns-query "$NOTARY/v1/keys") ||
    die "NOTARY_URL is set in packaging/release.conf, but $NOTARY doesn't answer"
  ok=
  for k in "$OS"/sdk/notary-keys/*.pub; do
    [ -s "$k" ] && case $keys in *"\"$(cut -d' ' -f1 "$k" | tr -d '\n')\""*) ok=1 ;; esac
  done
  [ -n "$ok" ] || die "$NOTARY signs with a key that isn't in sdk/notary-keys/"
  HIDE=closed
else
  HIDE=open
fi

# The SDK for other systems. A version that people already have never changes: new bytes need a new SDK_VERSION.
SDKTMP=$(mktemp -d); trap 'rm -rf "$SDKTMP"' EXIT
WHEEL=$(basename "$(python3 "$OS/sdk/build-wheel.py" "$SDKTMP")")
WHEEL_SHA=$(shasum -a 256 "$SDKTMP/$WHEEL" | cut -d' ' -f1)
get_dev() { curl -sS -m 60 -o "$2" -w '%{http_code}' "$DEV/$1" 2>/dev/null || curl -sS -m 60 --doh-url https://1.1.1.1/dns-query -o "$2" -w '%{http_code}' "$DEV/$1"; }
code=$(get_dev "sdk/$WHEEL" "$SDKTMP/online") || die "couldn't see which SDK is online at $DEV"
case $code in
  404) ;;
  200) [ "$(shasum -a 256 "$SDKTMP/online" | cut -d' ' -f1)" = "$WHEEL_SHA" ] ||
         { [ -n "$LOCAL" ] && echo "note: SDK $SDK_VERSION is online with different contents; raise SDK_VERSION before publishing" >&2; } ||
         die "SDK $SDK_VERSION is already online with different contents: raise SDK_VERSION in packaging/release.conf" ;;
  *) die "$DEV/sdk/$WHEEL answered $code" ;;
esac

# The home page has a block for before the 2.0 launch (the countdown and teaser) and one for after (the film).
# DOODLE_LAUNCHED=1 builds the "after" page early, to stage it (website/launch/stage.sh).
if [ "${DOODLE_LAUNCHED:-}" = 1 ] || [ "$(date -u +%Y%m%d%H%M)" -ge 202612232100 ]; then NOT_NOW=before; else NOT_NOW=after; fi

fill() {   # fill in the placeholders of the given pages, and make sure none is left
  for f in "$@"; do
    sed -e "/<!--notary:$HIDE-->/,/<!--\\/notary-->/d" -e '/^<!--notary:[a-z]*-->$/d' -e '/^<!--\/notary-->$/d' \
        -e "/<!--launch:$NOT_NOW-->/,/<!--\\/launch-->/d" -e '/^<!--launch:[a-z]*-->$/d' -e '/^<!--\/launch-->$/d' -e "s|%%SWITCH%%|${SWITCH_URL%/}|g" \
        -e "s|%%NOTARY%%|$NOTARY|g" -e "s|%%SITE%%|$SITE|g" -e "s|%%DEV%%|$DEV|g" -e "s|%%BASE%%|$BASE|g" -e "s|%%FILES%%|${DOWNLOADS_PAGE%/}|g" -e "s|%%FILES_AT%%|$FILES_AT|g" -e "s|%%SOURCE%%|${SOURCE_URL%/}|g" -e "s|%%RELEASE%%|$RELEASE|g" -e "s|%%VERSION%%|$VERSION|g" \
        -e "s|%%SDK_WHEEL%%|$WHEEL|g" -e "s|%%SDK_SHA%%|$WHEEL_SHA|g" -e "s|%%SDK_VERSION%%|$SDK_VERSION|g" \
        -e "s|%%AMD64_SHA%%|$SHA_amd64|g" -e "s|%%AMD64_SIZE%%|$SIZE_amd64|g" \
        -e "s|%%ARM64_SHA%%|$SHA_arm64|g" -e "s|%%ARM64_SIZE%%|$SIZE_arm64|g" "$f" > "$f.new"
    mv "$f.new" "$f"
  done
  ! grep -l '%%[A-Z0-9_]*%%' "$@" || die "a placeholder in the page wasn't filled in"
}

# the main site
rm -rf "$DEST"; mkdir -p "$DEST"
cp -R "$OS/website/public/." "$DEST/"
mkdir -p "$DEST/install"
cp "$OS/install/from-windows.ps1" "$OS/install/from-linux.sh" "$DEST/install/"
python3 "$OS/website/make-guide.py" docs "$DEST" "$DEV" "$SOURCE_URL"     # the documentation, from docs/*.md
python3 "$OS/website/make-guide.py" news "$DEST/index.html"            # the newest versions, from docs/CHANGELOG.md
fill "$DEST/index.html" "$DEST/hardware.html" "$DEST/phone-connect.html" "$DEST/phone-connect-support.html" "$DEST/help.html" "$DEST/press.html" "$DEST/404.html" "$DEST"/docs/*.html "$DEST"/blog/*.html
# a sitemap, so search engines find every page (and robots.txt says where it is)
python3 - "$DEST" "$SITE" <<'PY'
import sys, datetime
from pathlib import Path
dest, site = Path(sys.argv[1]), sys.argv[2].rstrip("/")
day = datetime.date.today().isoformat()
urls = []
for f in sorted(dest.rglob("*.html")):
    rel = f.relative_to(dest).as_posix()
    if rel.startswith(("_", "phone/")) or rel == "404.html" or "noindex" in f.read_text(encoding="utf-8", errors="ignore")[:3000]:
        continue
    path = "/" + (rel[:-len("index.html")] if rel.endswith("index.html") else rel[:-5])
    urls.append(f"  <url><loc>{site}{path}</loc><lastmod>{day}</lastmod></url>")
(dest / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(urls) + "\n</urlset>\n", encoding="utf-8")
print(f"sitemap.xml: {len(urls)} pages")
PY
printf '\nSitemap: %s/sitemap.xml\n' "$SITE" >> "$DEST/robots.txt"

# the developer site: its own pages, plus what it shares with the main site
P=$OS/website/public
rm -rf "$DEVDEST"; mkdir -p "$DEVDEST/img" "$DEVDEST/js"
cp -R "$OS/website/dev/." "$DEVDEST/"
cp -R "$P/fonts" "$DEVDEST/"
cp "$P/style.css" "$P/motion.css" "$P/favicon.svg" "$P/robots.txt" "$P/404.html" "$DEVDEST/"
cp "$P/img/logo.svg" "$P/img/og.jpg" "$DEVDEST/img/"
cp "$P/js/appcheck.js" "$DEVDEST/js/"
# The page for addresses that don't exist is the main site's: here its links and the files it needs go to the main site
python3 - "$DEVDEST/404.html" <<'PY'
import re, sys
from pathlib import Path
p = Path(sys.argv[1]); here = ("/style.css", "/motion.css", "/favicon.svg", "/fonts/", "/img/logo.svg", "/img/og.jpg", "/js/appcheck.js")
p.write_text(re.sub(r'((?:href|src)=")(/[^"/][^"]*|/)(")', lambda m: m.group(0) if m.group(2).startswith(here) else m.group(1) + "%%SITE%%" + m.group(2) + m.group(3), p.read_text(encoding="utf-8")), encoding="utf-8")
PY
sed -n '1,/^$/p' "$P/_headers" | sed '/^$/d' > "$DEVDEST/_headers"     # the security headers, not the install/ rules
mkdir "$DEVDEST/sdk"
cp "$SDKTMP/$WHEEL" "$OS/sdk/install/install.sh" "$OS/sdk/install/install.ps1" "$DEVDEST/sdk/"
cat >> "$DEVDEST/_headers" <<'EOF'

/sdk/*
  Cache-Control: public, max-age=300
/sdk/install.sh
  Content-Type: text/plain; charset=utf-8
/sdk/install.ps1
  Content-Type: text/plain; charset=utf-8
EOF
cp "$OS/docs/front/todo.png" "$DEVDEST/img/"
python3 "$OS/website/make-guide.py" learn "$DEVDEST/learn.html" "$SOURCE_URL"     # the beginner's guide, from docs/CODING.md
fill "$DEVDEST/index.html" "$DEVDEST/learn.html" "$DEVDEST/404.html" "$DEVDEST/sdk/install.sh" "$DEVDEST/sdk/install.ps1"

if [ -n "$LOCAL" ]; then echo "Websites built in $DEST and $DEVDEST (not uploaded)."; exit 0; fi

# Until the 2.0 launch, the sites hold the launch, staged (website/launch/stage.sh): publishing as usual would take it away.
if [ "$(date -u +%Y%m%d%H%M)" -lt 202612232100 ] && [ -z "${DOODLE_LAUNCH_DIR+x}" ]; then
  die "the 2.0 launch is staged on the sites until 2026-12-23 21:00 UTC; publishing now would remove it. Use website/launch/stage.sh."
fi
deploy() {   # deploy WORKER DIR URL [LAUNCH_DIR]: through launch/build.py (videos in parts, and the files that wait for the launch)
  out=$(dirname "$2")/$1-deploy
  python3 "$OS/website/launch/build.py" --name "$1" --host "$(host "$3")" "$2" ${4:+"$4"} "$out"
  npx --yes wrangler deploy --config "$out/wrangler.json"
  echo "Published: $3/"
}
deploy "$CF_SITE_WORKER" "$DEST" "$SITE" "${DOODLE_LAUNCH_DIR:-}"
deploy "$CF_DEV_WORKER" "$DEVDEST" "$DEV" "${DOODLE_LAUNCH_DEV_DIR:-}"
