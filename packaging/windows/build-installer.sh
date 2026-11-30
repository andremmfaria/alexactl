#!/usr/bin/env bash
# Builds build/desktop/out/alexactl-<version>-win32-x64-setup.exe with Inno Setup from the staged
# tree made by packaging/desktop/bundle.sh win32-x64. Windows only (Git bash on windows-latest).
# Inno Setup is preinstalled on the windows-2025 image; if ISCC.exe cannot be found, 6.7.1 is
# installed from Chocolatey. Any 6.x found is used, the exact version is not enforced.
set -euo pipefail
cd "$(dirname "$0")/../.."

INNO_VERSION=6.7.1
# Looks for ISCC.exe on PATH and in the standard install dirs.
find_iscc() {
  local c d
  if c="$(command -v iscc 2> /dev/null || command -v ISCC.exe 2> /dev/null)" && [ -n "$c" ]; then
    echo "$c"
    return 0
  fi
  for d in "/c/Program Files (x86)" "/c/Program Files" "$(cygpath -u "${LOCALAPPDATA:-C:/}" 2> /dev/null)/Programs"; do
    for c in "$d"/Inno\ Setup*/ISCC.exe; do
      if [ -f "$c" ]; then
        echo "$c"
        return 0
      fi
    done
  done
  return 1
}

iscc="$(find_iscc || true)"
if [ -z "$iscc" ]; then
  echo "Inno Setup not found, installing ${INNO_VERSION} from Chocolatey"
  choco install innosetup --version "${INNO_VERSION}" --no-progress -y --force || true
  iscc="$(find_iscc || true)"
fi
if [ -z "$iscc" ]; then
  echo "ISCC.exe not found. Candidates under Program Files:" >&2
  find "/c/Program Files (x86)" "/c/Program Files" -maxdepth 3 -iname 'ISCC.exe' 2> /dev/null >&2 || true
  exit 1
fi
echo "Using $iscc"

version="$(node -p "require('./package.json').version")"
stage="build/desktop/stage/alexactl-${version}-win32-x64"
[ -d "$stage" ] || { echo "$stage missing: run packaging/desktop/bundle.sh win32-x64 first" >&2; exit 1; }
mkdir -p build/desktop/out

# MSYS would rewrite the /D switches as paths.
export MSYS2_ARG_CONV_EXCL='*'
"$iscc" "/DAppVersion=${version}" "/DSourceDir=$(cygpath -w "$PWD/$stage")" \
  "/DOutDir=$(cygpath -w "$PWD/build/desktop/out")" /DArch=win32-x64 \
  "$(cygpath -w "$PWD/packaging/windows/alexactl.iss")"
ls -l "build/desktop/out/alexactl-${version}-win32-x64-setup.exe"
