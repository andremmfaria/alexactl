#!/usr/bin/env bash
# Builds an unsigned build/desktop/out/alexactl-<version>-darwin-<arch>.pkg from the staged tree
# made by packaging/desktop/bundle.sh. macOS only (pkgbuild and productbuild).
# Installs to /usr/local/lib/alexactl with /usr/local/bin/alexactl linking to the launcher.
# Usage: packaging/macos/build-pkg.sh <darwin-arm64|darwin-x64>
set -euo pipefail
cd "$(dirname "$0")/../.."
target="${1:?usage: build-pkg.sh <darwin-arm64|darwin-x64>}"
case "$target" in
  darwin-arm64) host_arch=arm64 ;;
  darwin-x64) host_arch="" ;; # x64 also installs on Apple silicon through Rosetta
  *) echo "unsupported target: $target" >&2; exit 2 ;;
esac

version="$(node -p "require('./package.json').version")"
stage="build/desktop/stage/alexactl-${version}-${target}"
[ -d "$stage" ] || { echo "$stage missing: run packaging/desktop/bundle.sh $target first" >&2; exit 1; }

id=io.github.andremmfaria.alexactl
work="build/desktop/pkg-${target}"
rm -rf "$work"
mkdir -p "$work/root/lib/alexactl" "$work/root/bin"
cp -R "$stage/." "$work/root/lib/alexactl/"
ln -s ../lib/alexactl/bin/alexactl "$work/root/bin/alexactl"

pkgbuild --root "$work/root" --identifier "$id" --version "$version" \
  --install-location /usr/local --ownership recommended "$work/component.pkg"

hosts=""
[ -z "$host_arch" ] || hosts=" hostArchitectures=\"$host_arch\""
cat > "$work/distribution.xml" <<XML
<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="2">
  <title>alexactl ${version}</title>
  <options customize="never" require-scripts="false"${hosts}/>
  <domains enable_anywhere="false" enable_currentUserHome="false" enable_localSystem="true"/>
  <choices-outline>
    <line choice="default">
      <line choice="${id}"/>
    </line>
  </choices-outline>
  <choice id="default"/>
  <choice id="${id}" visible="false">
    <pkg-ref id="${id}"/>
  </choice>
  <pkg-ref id="${id}" version="${version}" onConclusion="none">component.pkg</pkg-ref>
</installer-gui-script>
XML

mkdir -p build/desktop/out
productbuild --distribution "$work/distribution.xml" --package-path "$work" \
  "build/desktop/out/alexactl-${version}-${target}.pkg"
pkgutil --check-signature "build/desktop/out/alexactl-${version}-${target}.pkg" || true
ls -l "build/desktop/out/alexactl-${version}-${target}.pkg"
