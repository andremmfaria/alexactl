#!/usr/bin/env bash
# Builds the desktop archive for one target: the official Node binary, dist/, the production
# node_modules and a launcher. Run after `npm run build`, on a machine of the target's own OS and
# architecture, because npm installs the matching @napi-rs/keyring prebuild for the host.
# Usage: packaging/desktop/bundle.sh <win32-x64|win32-arm64|darwin-arm64|darwin-x64>
# Output: build/desktop/out/alexactl-<version>-<target>.(zip|tar.gz) and the staged tree in
# build/desktop/stage/alexactl-<version>-<target>/ (used by the installers).
set -euo pipefail

cd "$(dirname "$0")/../.."
target="${1:?usage: bundle.sh <win32-x64|win32-arm64|darwin-arm64|darwin-x64>}"
# shellcheck disable=SC1091
. packaging/desktop/node.env

case "$target" in
  win32-x64 | win32-arm64)
    node_dir="node-v${NODE_VERSION}-win-${target#win32-}"
    node_archive="${node_dir}.zip"
    keyring_pkg="keyring-${target}-msvc"
    ext=zip
    ;;
  darwin-x64 | darwin-arm64)
    node_dir="node-v${NODE_VERSION}-${target}"
    node_archive="${node_dir}.tar.gz"
    keyring_pkg="keyring-${target}"
    ext=tar.gz
    ;;
  *)
    echo "unsupported target: $target" >&2
    exit 2
    ;;
esac

host="$(node -p 'process.platform + "-" + process.arch')"
[ "$host" = "$target" ] || { echo "host is $host but target is $target: build on the target platform" >&2; exit 1; }
[ -f dist/index.js ] || { echo "dist/index.js missing: run npm run build first" >&2; exit 1; }

sha256_of() {
  if command -v sha256sum > /dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

version="$(node -p "require('./package.json').version")"
name="alexactl-${version}-${target}"
stage="build/desktop/stage/${name}"
out=build/desktop/out
mkdir -p build/desktop/tools "$out"

# Official Node archive, cached, always verified against the pinned hash.
sha_var="NODE_SHA256_${target//-/_}"
want_sha="${!sha_var}"
node_file="build/desktop/tools/${node_archive}"
if ! [ -f "$node_file" ] || [ "$(sha256_of "$node_file")" != "$want_sha" ]; then
  curl -fsSL -o "$node_file" "https://nodejs.org/dist/v${NODE_VERSION}/${node_archive}"
fi
got_sha="$(sha256_of "$node_file")"
[ "$got_sha" = "$want_sha" ] || { echo "sha256 mismatch for ${node_archive}: got $got_sha, want $want_sha" >&2; exit 1; }
echo "node ${NODE_VERSION} ${node_archive} sha256 ok"

rm -rf "$stage" build/desktop/node-extract
mkdir -p "$stage/bin" "$stage/app" build/desktop/node-extract

# Application: production dependencies only. --ignore-scripts is safe because the keyring ships as
# a prebuilt optional package for this platform and nothing needs a build step.
cp package.json package-lock.json "$stage/app/"
# The lib/alexa-client workspace package is copied in, never resolved from a registry (D8, T1.5).
node packaging/stage-lib.mjs prepare "$stage/app"
(cd "$stage/app" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
node packaging/stage-lib.mjs finalize "$stage/app"
cp -R dist "$stage/app/dist"

# Node: keep only the runtime binary and its licence (no npm, corepack or headers).
if [ "$ext" = zip ]; then
  if command -v unzip > /dev/null 2>&1; then
    unzip -q "$node_file" -d build/desktop/node-extract
  elif command -v 7z > /dev/null 2>&1; then
    7z x -y -bd "-obuild/desktop/node-extract" "$node_file" > /dev/null
  else
    powershell.exe -NoProfile -Command "Expand-Archive -Force -Path '$node_file' -DestinationPath 'build/desktop/node-extract'"
  fi
  mkdir -p "$stage/node"
  cp "build/desktop/node-extract/${node_dir}/node.exe" "$stage/node/node.exe"
  cp "build/desktop/node-extract/${node_dir}/LICENSE" "$stage/node/LICENSE"
  cp packaging/desktop/alexactl.cmd "$stage/bin/alexactl.cmd"
  launcher="$stage/bin/alexactl.cmd"
  node_bin="$stage/node/node.exe"
else
  tar -xzf "$node_file" -C build/desktop/node-extract
  mkdir -p "$stage/node/bin"
  cp "build/desktop/node-extract/${node_dir}/bin/node" "$stage/node/bin/node"
  cp "build/desktop/node-extract/${node_dir}/LICENSE" "$stage/node/LICENSE"
  cp packaging/desktop/alexactl "$stage/bin/alexactl"
  chmod 755 "$stage/bin/alexactl" "$stage/node/bin/node"
  launcher="$stage/bin/alexactl"
  node_bin="$stage/node/bin/node"
fi
rm -rf build/desktop/node-extract

cp LICENSE README.md "$stage/"
mkdir -p "$stage/docs"
cp docs/project/reference/*/*.md "$stage/docs/"

# The tree must carry exactly the keyring prebuild of this target, and it must load under the
# bundled Node, not the Node that ran npm.
found=""
for d in "$stage"/app/node_modules/@napi-rs/keyring-*; do found="${found:+$found }$(basename "$d")"; done
[ "$found" = "$keyring_pkg" ] || { echo "keyring prebuild: found '$found', want '$keyring_pkg'" >&2; exit 1; }
(cd "$stage" && "./${node_bin#"$stage"/}" -e "require('./app/node_modules/@napi-rs/keyring'); console.log('keyring loads under the bundled node')")
[ "$("$launcher" --version)" = "$version" ] || { echo "launcher --version is not $version" >&2; exit 1; }
# The workspace library must resolve from the staged copy, under the bundled Node.
"$node_bin" packaging/verify-lib.mjs "$stage/app"

# Signature facts, logged only: the Node binary stays exactly as the OpenJS Foundation shipped it.
if [ "${target%%-*}" = darwin ]; then
  codesign -dv --verbose=2 "$node_bin" 2>&1 | sed 's/^/node codesign: /' || true
  codesign -dv --verbose=2 "$stage/app/node_modules/@napi-rs/${keyring_pkg}/${keyring_pkg}.node" 2>&1 | sed 's/^/keyring codesign: /' || true
fi

rm -f "$out/${name}.${ext}"
if [ "$ext" = zip ]; then
  if command -v 7z > /dev/null 2>&1; then
    (cd build/desktop/stage && 7z a -tzip -mx=9 -bd "../../../$out/${name}.zip" "$name" > /dev/null)
  elif command -v zip > /dev/null 2>&1; then
    (cd build/desktop/stage && zip -qr -9 "../../../$out/${name}.zip" "$name")
  else
    powershell.exe -NoProfile -Command "Compress-Archive -Path 'build/desktop/stage/${name}' -DestinationPath '$out/${name}.zip'"
  fi
else
  COPYFILE_DISABLE=1 tar -czf "$out/${name}.tar.gz" -C build/desktop/stage "$name"
fi
ls -l "$out/${name}.${ext}"
echo "$stage"
