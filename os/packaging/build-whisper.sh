#!/usr/bin/env bash
# Builds the speech engine (whisper.cpp's whisper-cli) as doodleos-whisper_<version>_<arch>.deb, for voice control.
# Installs into /usr/lib/doodle/whisper/, where services/doodled/voice.py looks for it. It runs on the processor only
# (a short sentence takes about a second) and, like the AI engine, has a code path for every processor generation.
#
# Run as root on Debian 13 of the architecture you want.   Usage: build-whisper.sh [OUTDIR]     WHISPER_REF=v1.9.6
set -euo pipefail
REF=${WHISPER_REF:-v1.9.6}
OUT=$(realpath -m "${1:-$(dirname "$0")/../out}")
ARCH=$(dpkg --print-architecture)
W=${WHISPER_WORK:-/var/tmp/doodle-whisper}
mkdir -p "$OUT" "$W"

export DEBIAN_FRONTEND=noninteractive
apt-get install -y -q --no-install-recommends build-essential cmake ninja-build git ca-certificates pkgconf dpkg-dev >/dev/null

if [ ! -d "$W/src/.git" ] || [ "$(git -C "$W/src" describe --tags --exact-match 2>/dev/null)" != "$REF" ]; then
  rm -rf "$W/src"
  git clone -q --depth 1 --branch "$REF" https://github.com/ggml-org/whisper.cpp "$W/src"
fi

cmake -S "$W/src" -B "$W/build" -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON -DGGML_VULKAN=OFF \
  -DBUILD_SHARED_LIBS=ON -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DWHISPER_BUILD_SERVER=OFF -DWHISPER_SDL2=OFF \
  -DCMAKE_INSTALL_RPATH='$ORIGIN' -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON >/dev/null
# whisper-cli plus every backend it can load (those aren't link dependencies, so build them by name)
targets=$(ninja -C "$W/build" -t targets all | sed -n 's/^\(ggml-[a-z0-9_-]*\): phony$/\1/p' | sort -u | tr '\n' ' ')
ninja -C "$W/build" whisper-cli $targets

P=$W/pkg; rm -rf "$P"; mkdir -p "$P/DEBIAN" "$P/usr/lib/doodle/whisper"
install -m755 "$W/build/bin/whisper-cli" "$P/usr/lib/doodle/whisper/"
find "$W/build" -name '*.so*' -exec cp -a {} "$P/usr/lib/doodle/whisper/" \;
strip --strip-unneeded "$P/usr/lib/doodle/whisper/whisper-cli" "$P"/usr/lib/doodle/whisper/*.so* 2>/dev/null || true
# Which system libraries it needs, worked out from the binaries themselves
mkdir -p "$W/shlibs/debian"; printf "Source: doodleos-whisper\n\nPackage: doodleos-whisper\nArchitecture: any\n" > "$W/shlibs/debian/control"
deps=$(cd "$W/shlibs" && dpkg-shlibdeps -O --ignore-missing-info -l"$P/usr/lib/doodle/whisper" \
  "$P/usr/lib/doodle/whisper/whisper-cli" "$P"/usr/lib/doodle/whisper/*.so 2>/dev/null | sed -n 's/^shlibs:Depends=//p')
# The release and the build time, like DoodleOS's other packages. Without the time, an engine you build yourself has the same
# version as the one on the update server but other contents, and making an ISO stops ("Packages were downgraded").
STAMP=${DOODLE_VERSION:-}; STAMP=${STAMP##*.}
VERSION="${REF#v}.${STAMP:-$(date -u +%Y%m%d%H%M)}"
cat > "$P/DEBIAN/control" <<EOF
Package: doodleos-whisper
Version: $VERSION
Architecture: $ARCH
Maintainer: DoodleOS <packages@doodleos.invalid>
Section: misc
Priority: optional
Depends: ${deps:-libc6, libstdc++6, libgomp1}
Description: on-device speech recognition for DoodleOS
 whisper.cpp's whisper-cli ($REF) with CPU code paths for every processor
 generation, chosen when it starts. Used by voice control. It works offline.
EOF
dpkg-deb --root-owner-group -Zxz --build "$P" "$OUT/doodleos-whisper_${VERSION}_${ARCH}.deb" >/dev/null
echo "$OUT/doodleos-whisper_${VERSION}_${ARCH}.deb"
