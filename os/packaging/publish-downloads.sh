#!/bin/sh
# Puts the DoodleOS ISOs on the public Hugging Face repository named in release.conf (DOWNLOADS_REPO). The
# website and the no-USB install scripts download them from there. Run it on the Mac after build/build-all.sh.
#
#   packaging/publish-downloads.sh          take the ISOs from the build VM and upload them
#   packaging/publish-downloads.sh DIR      upload the ISOs in DIR (doodleos-1.0-amd64.iso, …-arm64.iso and
#                                           their .sha256 files)
#
# Needs the Hugging Face command (pip install huggingface_hub), logged in as the repository's owner:
# hf auth login. Uploading 3.4 GB takes a while; files that are already there aren't sent again.
# Then run website/publish-site.sh, so the website shows the new checksums.
set -eu
OS=$(cd "$(dirname "$0")/.." && pwd)
. "$OS/packaging/release.conf"
VM=${DOODLE_BUILD_VM:-doodle-build}
die() { echo "publish-downloads: $*" >&2; exit 1; }

[ -n "${DOWNLOADS_REPO:-}" ] && [ -n "${RELEASE:-}" ] || die "set DOWNLOADS_REPO and RELEASE in packaging/release.conf first."
command -v hf >/dev/null || die "the Hugging Face command isn't installed: pip install huggingface_hub, then hf auth login"
hf auth whoami >/dev/null 2>&1 || die "not logged in to Hugging Face: hf auth login"

case ${1:-} in -*) die "unknown option: $1 (nothing was uploaded; the top of this file explains it)" ;; esac
if [ -n "${1:-}" ]; then
  SRC=$(cd "$1" && pwd)
else
  SRC=$HOME/.cache/doodleos-downloads
  mkdir -p "$SRC"
  VHOME=$(limactl shell "$VM" sh -c 'echo $HOME') || die "the build VM ($VM) isn't running: limactl start $VM"
  for a in amd64 arm64; do
    for f in "doodleos-$RELEASE-$a.iso" "doodleos-$RELEASE-$a.iso.sha256"; do
      limactl copy "$VM:$VHOME/doodle/out/$f" "$SRC/$f" || die "the build VM has no $f: run build/build-all.sh"
    done
  done
fi

for a in amd64 arm64; do
  iso=doodleos-$RELEASE-$a.iso
  [ -s "$SRC/$iso" ] && [ -s "$SRC/$iso.sha256" ] || die "$SRC needs $iso and $iso.sha256"
  echo "Checking ${iso}…"
  (cd "$SRC" && shasum -a 256 -c "$iso.sha256" >/dev/null) || die "$iso doesn't match $iso.sha256"
done

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT INT TERM
size_gb() { awk -v b="$(wc -c < "$1")" 'BEGIN { printf "%.1f GB", b / 1e9 }'; }
row() {
  iso=doodleos-$RELEASE-$1.iso
  printf '| [%s](https://huggingface.co/%s/resolve/main/%s) | %s | %s | `%s` |\n' \
    "$iso" "$DOWNLOADS_REPO" "$iso" "$2" "$(size_gb "$SRC/$iso")" "$(cut -d' ' -f1 "$SRC/$iso.sha256")"
}
for a in amd64 arm64; do
  for f in "doodleos-$RELEASE-$a.iso" "doodleos-$RELEASE-$a.iso.sha256"; do
    ln "$SRC/$f" "$STAGE/$f" 2>/dev/null || ln -s "$SRC/$f" "$STAGE/$f"
  done
done
cp "$OS/install/from-windows.ps1" "$OS/install/from-linux.sh" "$STAGE/"
SITE=${SITE_URL:-}
SITE=${SITE%/}

cat > "$STAGE/README.md" <<EOF
---
pretty_name: DoodleOS
tags:
- operating-system
- linux
- debian
- iso
---

# DoodleOS $RELEASE

A friendly desktop operating system built on Debian 13: Spotlight search, Launchpad, Control Center,
an App Store, built-in virus protection and an optional AI that runs on your own computer.
${SITE:+Website and install guide: [$SITE]($SITE)}

| File | For | Size | SHA-256 |
|---|---|---|---|
$(row amd64 "PCs and laptops with Intel or AMD (x86_64)")
$(row arm64 "ARM64 computers and virtual machines on Apple-silicon Macs")

Needs a UEFI computer with 4 GB of memory (8 GB for the AI) and 32 GB of disk space. Secure Boot can stay on.

## Install

* **USB stick:** write the ISO with [balenaEtcher](https://etcher.balena.io) or Rufus (in DD mode), start
  the computer from it, and choose *Try or install DoodleOS*. Nothing changes until you press **Install**.
* **From Windows, no USB stick:** in PowerShell (as administrator), run
  [from-windows.ps1](https://huggingface.co/$DOWNLOADS_REPO/resolve/main/from-windows.ps1). It downloads the
  right ISO, checks it and sets up the installer.
* **From Linux, no USB stick:** \`sudo sh from-linux.sh\` with
  [from-linux.sh](https://huggingface.co/$DOWNLOADS_REPO/resolve/main/from-linux.sh).

## Checking a download

* Windows (PowerShell): \`Get-FileHash doodleos-$RELEASE-amd64.iso\`
* macOS: \`shasum -a 256 doodleos-$RELEASE-amd64.iso\`
* Linux: \`sha256sum -c doodleos-$RELEASE-amd64.iso.sha256\`

## Licences

DoodleOS is made of Debian 13 and other free software. Each package keeps its own licence: on an installed
system, see /usr/share/doc/<package>/copyright. The source code of Debian's packages is at
[sources.debian.org](https://sources.debian.org) and [snapshot.debian.org](https://snapshot.debian.org).
EOF

echo "Uploading to https://huggingface.co/$DOWNLOADS_REPO …"
hf repos create "$DOWNLOADS_REPO" --public --exist-ok >/dev/null
hf upload "$DOWNLOADS_REPO" "$STAGE" . --commit-message "DoodleOS $RELEASE, $(date -u +%Y-%m-%d)"

BASE=https://huggingface.co/$DOWNLOADS_REPO/resolve/main
for a in amd64 arm64; do
  iso=doodleos-$RELEASE-$a.iso
  curl -fsSL "$BASE/$iso.sha256" | cmp -s - "$SRC/$iso.sha256" || die "$BASE/$iso.sha256 doesn't match what was uploaded"
  n=$(curl -fsSI "$BASE/$iso" | awk 'tolower($1) == "x-linked-size:" { print $2 + 0 }')
  [ "$n" = "$(wc -c < "$SRC/$iso" | tr -d ' ')" ] || die "$BASE/$iso isn't the right size online ($n bytes)"
done
echo "Published: $BASE/doodleos-$RELEASE-amd64.iso and …-arm64.iso"
