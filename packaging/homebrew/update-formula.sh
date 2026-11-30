#!/usr/bin/env bash
# Rewrites url, version and sha256 of Formula/alexactl.rb for one release, or writes a local test
# formula that downloads from a file:// URL.
#
# Release mode (needs gh and a token that can read the repository):
#   packaging/homebrew/update-formula.sh --tag 0.2.2 --file alexactl-0.2.2.tgz
#     looks up the id of the asset named like the file on release <tag> and points the formula at
#     https://api.github.com/repos/<repo>/releases/assets/<id>, with the sha256 of the local file.
# Local mode (CI check of the install block, no network, no token):
#   packaging/homebrew/update-formula.sh --local --file alexactl-0.2.2.tgz --version 0.2.2 --out alexactl.rb
#     file:// URL and no custom download strategy.
# Options: --repo owner/name (default andremmfaria/alexactl), --out path (default Formula/alexactl.rb),
#          --version v (default: tag, else package.json).
set -euo pipefail
cd "$(dirname "$0")/../.."

repo=andremmfaria/alexactl
tag="" file="" version="" out=Formula/alexactl.rb local=0
while [ $# -gt 0 ]; do
  case "$1" in
    --tag) tag="$2"; shift 2 ;;
    --file) file="$2"; shift 2 ;;
    --version) version="$2"; shift 2 ;;
    --repo) repo="$2"; shift 2 ;;
    --out) out="$2"; shift 2 ;;
    --local) local=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -f "$file" ] || { echo "--file must name an existing asset" >&2; exit 2; }
[ -n "$version" ] || version="${tag:-$(node -p "require('./package.json').version")}"

if command -v sha256sum > /dev/null 2>&1; then
  sha="$(sha256sum "$file" | cut -d' ' -f1)"
else
  sha="$(shasum -a 256 "$file" | cut -d' ' -f1)"
fi

if [ "$local" -eq 1 ]; then
  abs="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
  url_block="  url \"file://${abs}\""
else
  [ -n "$tag" ] || { echo "--tag is required unless --local" >&2; exit 2; }
  id="$(gh api "repos/${repo}/releases/tags/${tag}" --jq ".assets[] | select(.name == \"$(basename "$file")\") | .id")"
  [ -n "$id" ] || { echo "asset $(basename "$file") not found on release $tag" >&2; exit 1; }
  url_block="  url \"https://api.github.com/repos/${repo}/releases/assets/${id}\",
      using: GitHubPrivateReleaseAssetDownloadStrategy"
fi

src=Formula/alexactl.rb
[ "$out" = "$src" ] || cp "$src" "$out"
LOCAL="$local" URL_BLOCK="$url_block" VERSION="$version" SHA="$sha" python3 - "$out" <<'PY'
import os, re, sys
path = sys.argv[1]
text = open(path).read()
text, n = re.subn(r'  url "[^\n]*"(,\n      using: \w+)?', lambda m: os.environ["URL_BLOCK"], text, count=1)
assert n == 1, "url line not found"
if os.environ["LOCAL"] == "1":
    # The file:// URL ends in alexactl-<version>.tgz, so brew audit --strict flags an explicit version as redundant.
    text, n = re.subn(r'  version "[^"]*"\n', '', text, count=1)
else:
    text, n = re.subn(r'  version "[^"]*"', '  version "%s"' % os.environ["VERSION"], text, count=1)
assert n == 1, "version line not found"
text, n = re.subn(r'  sha256 "[0-9a-f]{64}"', '  sha256 "%s"' % os.environ["SHA"], text, count=1)
assert n == 1, "sha256 line not found"
open(path, "w").write(text)
PY
grep -nE '^  (url|using|version|sha256)|using:' "$out"
