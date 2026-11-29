#!/usr/bin/env bash
# Builds build/desktop/out/alexactl-<version>-win32-x64-setup.exe with Inno Setup from the staged
# tree made by packaging/desktop/bundle.sh win32-x64. Windows only (Git bash on windows-latest).
# Inno Setup 6.7.1 is preinstalled on the windows-2025 image; if it is missing or another version
# is found, 6.7.1 is installed from Chocolatey.
set -euo pipefail
cd "$(dirname "$0")/../.."

INNO_VERSION=6.7.1
iscc="/c/Program Files (x86)/Inno Setup 6/ISCC.exe"
have_version() { [ -x "$iscc" ] && powershell.exe -NoProfile -Command "(Get-Item '$(cygpath -w "$iscc")').VersionInfo.ProductVersion" | tr -d '\r' | grep -q "^${INNO_VERSION}"; }
if ! have_version; then
  echo "Inno Setup ${INNO_VERSION} not found, installing from Chocolatey"
  choco install innosetup --version "${INNO_VERSION}" --no-progress -y
fi
have_version || { echo "Inno Setup ${INNO_VERSION} is not available" >&2; exit 1; }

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
