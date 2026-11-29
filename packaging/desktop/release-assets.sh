#!/usr/bin/env bash
# Validates the release assets in a directory and writes sha256sums.txt for all of them.
# Usage: packaging/desktop/release-assets.sh <dir> <version>
# The directory must hold the deb/rpm packages and the desktop assets. Set
# DESKTOP_REQUIRE_WIN_ARM64=1 to also require the win32-arm64 zip.
set -euo pipefail
dir="${1:?directory}"
v="${2:?version}"
cd "$dir"

required=(
  "alexactl_${v}_amd64.deb" "alexactl_${v}_arm64.deb"
  "alexactl-${v}-1.x86_64.rpm" "alexactl-${v}-1.aarch64.rpm"
  "alexactl-${v}-darwin-arm64.tar.gz" "alexactl-${v}-darwin-x64.tar.gz"
  "alexactl-${v}-darwin-arm64.pkg" "alexactl-${v}-darwin-x64.pkg"
  "alexactl-${v}-win32-x64.zip" "alexactl-${v}-win32-x64-setup.exe"
  "alexactl-${v}.tgz"
)
[ "${DESKTOP_REQUIRE_WIN_ARM64:-0}" != 1 ] || required+=("alexactl-${v}-win32-arm64.zip")

missing=0
for f in "${required[@]}"; do
  if [ ! -s "$f" ]; then echo "missing or empty: $f" >&2; missing=1; fi
done
[ "$missing" -eq 0 ] || exit 1

assets=("${required[@]}")
[ -f "alexactl-${v}-win32-arm64.zip" ] && [ "${DESKTOP_REQUIRE_WIN_ARM64:-0}" != 1 ] && assets+=("alexactl-${v}-win32-arm64.zip")

if command -v sha256sum > /dev/null 2>&1; then
  sha256sum "${assets[@]}" > sha256sums.txt
else
  shasum -a 256 "${assets[@]}" > sha256sums.txt
fi
cat sha256sums.txt
