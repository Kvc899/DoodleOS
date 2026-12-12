#!/usr/bin/env bash
# Builds the AI engine (llama.cpp's llama-server) as doodleos-llama_<version>_<arch>.deb.
# Installs into /usr/lib/doodle/llama/, where doodlerunner looks for it.
#
#   * Vulkan for the GPU (Intel, AMD, NVIDIA, Raspberry Pi 5, Apple via Asahi), CPU otherwise.
#   * Every CPU code path is built (GGML_CPU_ALL_VARIANTS) and the best one is picked when it starts,
#     so one package is fast on a 2012 laptop and on a new workstation alike.
#
# Run as root on Debian 13 of the architecture you want (build-all.sh builds the amd64 one in an
# amd64 chroot).   Usage: build-llama.sh [OUTDIR]        LLAMA_REF=b13099 to pick another release
set -euo pipefail
REF=${LLAMA_REF:-b13099}
OUT=$(realpath -m "${1:-$(dirname "$0")/../out}")
ARCH=$(dpkg --print-architecture)
W=${LLAMA_WORK:-/var/tmp/doodle-llama}
mkdir -p "$OUT" "$W"

export DEBIAN_FRONTEND=noninteractive
apt-get install -y -q --no-install-recommends build-essential cmake ninja-build git ca-certificates \
  libvulkan-dev glslc spirv-headers pkgconf dpkg-dev >/dev/null

if [ ! -d "$W/src/.git" ] || [ "$(git -C "$W/src" describe --tags --exact-match 2>/dev/null)" != "$REF" ]; then
  rm -rf "$W/src"
  git clone -q --depth 1 --branch "$REF" https://github.com/ggml-org/llama.cpp "$W/src"
fi

cmake -S "$W/src" -B "$W/build" -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON -DGGML_VULKAN=ON \
  -DBUILD_SHARED_LIBS=ON -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF \
  -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_TOOLS=ON -DLLAMA_BUILD_SERVER=ON \
  -DCMAKE_INSTALL_RPATH='$ORIGIN' -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON >/dev/null
# llama-server plus every backend it can load (those aren't link dependencies, so build them by name)
targets=$(ninja -C "$W/build" -t targets all | sed -n 's/^\(ggml-[a-z0-9_-]*\): phony$/\1/p' | sort -u | tr '\n' ' ')
ninja -C "$W/build" llama-server $targets

P=$W/pkg; rm -rf "$P"; mkdir -p "$P/DEBIAN" "$P/usr/lib/doodle/llama"
install -m755 "$W/build/bin/llama-server" "$P/usr/lib/doodle/llama/"
find "$W/build/bin" -maxdepth 1 -name '*.so*' -exec cp -a {} "$P/usr/lib/doodle/llama/" \;
strip --strip-unneeded "$P/usr/lib/doodle/llama/llama-server" "$P"/usr/lib/doodle/llama/*.so* 2>/dev/null || true
# Which system libraries it needs, worked out from the binaries themselves
mkdir -p "$W/shlibs/debian"; printf "Source: doodleos-llama\n\nPackage: doodleos-llama\nArchitecture: any\n" > "$W/shlibs/debian/control"
deps=$(cd "$W/shlibs" && dpkg-shlibdeps -O --ignore-missing-info -l"$P/usr/lib/doodle/llama" \
  "$P/usr/lib/doodle/llama/llama-server" "$P"/usr/lib/doodle/llama/*.so 2>/dev/null | sed -n 's/^shlibs:Depends=//p')
# The release and the build time, like DoodleOS's other packages. Without the time, an engine you build yourself has the same
# version as the one on the update server but other contents, and making an ISO stops ("Packages were downgraded").
STAMP=${DOODLE_VERSION:-}; STAMP=${STAMP##*.}
VERSION="0.${REF#b}.${STAMP:-$(date -u +%Y%m%d%H%M)}"
cat > "$P/DEBIAN/control" <<EOF
Package: doodleos-llama
Version: $VERSION
Architecture: $ARCH
Maintainer: DoodleOS <packages@doodleos.invalid>
Section: misc
Priority: optional
Depends: ${deps:-libc6, libstdc++6, libgomp1, libvulkan1}
Recommends: mesa-vulkan-drivers
Description: on-device AI engine for DoodleOS
 llama.cpp's llama-server ($REF) with Vulkan GPU support and CPU code paths for
 every processor generation, chosen when it starts. Used by doodlerunner.
EOF
dpkg-deb --root-owner-group -Zxz --build "$P" "$OUT/doodleos-llama_${VERSION}_${ARCH}.deb" >/dev/null
echo "$OUT/doodleos-llama_${VERSION}_${ARCH}.deb"
