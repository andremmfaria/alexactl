#!/bin/sh
# Build alexactl_<version>_<arch>.deb and .rpm into build/out. Run from anywhere, after `npm run build`.
# Usage: packaging/build.sh [amd64|arm64]   (default: this machine)
# Production node_modules hold native modules, so build on the architecture you package for.
set -eu

NFPM_VERSION=2.49.0
NFPM_SHA256_amd64=2afaa5ffb5e3493402e31e7c67a5a1fb42133e3f66fc315ca0051934125561c7
NFPM_SHA256_arm64=d4eee71839e92c68cbd3b101640bad32d2856fc551acae0635be9118e48c9d9c

cd "$(dirname "$0")/.."

case "${1:-$(uname -m)}" in
  amd64 | x86_64) arch=amd64 nfpm_arch=x86_64 sha=$NFPM_SHA256_amd64 ;;
  arm64 | aarch64) arch=arm64 nfpm_arch=arm64 sha=$NFPM_SHA256_arm64 ;;
  *) echo "unsupported architecture: ${1:-$(uname -m)}" >&2; exit 2 ;;
esac

[ -f dist/index.js ] || { echo "dist/index.js missing: run npm run build first" >&2; exit 1; }

version="$(node -p "require('./package.json').version")"
mkdir -p build/tools build/out

nfpm=build/tools/nfpm-$NFPM_VERSION-$arch/nfpm
if ! [ -x "$nfpm" ]; then
  tarball="nfpm_${NFPM_VERSION}_Linux_${nfpm_arch}.tar.gz"
  curl -fsSL -o "build/tools/$tarball" \
    "https://github.com/goreleaser/nfpm/releases/download/v${NFPM_VERSION}/${tarball}"
  echo "$sha  build/tools/$tarball" | sha256sum -c -
  mkdir -p "build/tools/nfpm-$NFPM_VERSION-$arch"
  tar -xzf "build/tools/$tarball" -C "build/tools/nfpm-$NFPM_VERSION-$arch" nfpm
fi

rm -rf build/pkg
mkdir -p build/pkg
cp package.json package-lock.json build/pkg/
# The lib/alexa-client workspace package is copied in, never resolved from a registry (D8, T1.5).
node packaging/stage-lib.mjs prepare build/pkg
# --ignore-scripts: nothing here needs a build step, and the prebuilt native binaries come as
# optional packages for this platform.
(cd build/pkg && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
node packaging/stage-lib.mjs finalize build/pkg
cp -R dist build/pkg/dist

export PKG_VERSION="$version" PKG_ARCH="$arch"
for fmt in deb rpm; do
  "$nfpm" package --config packaging/nfpm.yaml --packager "$fmt" --target build/out/
done
(cd build/out && ls -1 ./*.deb ./*.rpm)
