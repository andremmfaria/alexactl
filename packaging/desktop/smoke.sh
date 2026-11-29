#!/usr/bin/env bash
# Smoke test for an unpacked or installed desktop build, run from a clean job.
# Usage: packaging/desktop/smoke.sh <launcher> <version> [expected node version|-]
# Checks --version, then an offline doctor that must exit 1 with only "session present" failing
# and the encrypted file backend selected (the desktop builds ship no pass default config).
set -euo pipefail

launcher="${1:?launcher path}"
want="${2:?version}"
want_node="${3:--}"

# Hide any Node on PATH so only the bundled one can run. SMOKE_KEEP_NODE=1 keeps it, for the
# Homebrew install, whose launcher uses the Node from brew.
if [ "${SMOKE_KEEP_NODE:-0}" != 1 ]; then
  while node_path="$(command -v node 2> /dev/null)"; do
    dir="$(dirname "$node_path")"
    PATH="$(printf '%s' "$PATH" | tr ':' '\n' | grep -vxF "$dir" | paste -sd: -)"
  done
  export PATH
  if command -v node > /dev/null 2>&1; then echo "node is still on PATH" >&2; exit 1; fi
fi

tmp="$(mktemp -d)"
if command -v cygpath > /dev/null 2>&1; then tmp="$(cygpath -m "$tmp")"; fi
export ALEXACTL_CONFIG_DIR="$tmp/config"
export ALEXACTL_SESSION_KEY_FILE="$tmp/key"
unset ALEXACTL_SYSTEM_CONFIG ALEXACTL_SECRET_BACKEND ALEXACTL_SESSION_KEY || true

got="$("$launcher" --version)"
echo "alexactl --version: $got"
[ "$got" = "$want" ] || { echo "version mismatch: want $want" >&2; exit 1; }

"$launcher" session keygen --out "$ALEXACTL_SESSION_KEY_FILE" > /dev/null
set +e
"$launcher" doctor > "$tmp/doctor.txt" 2>&1
status=$?
set -e
cat "$tmp/doctor.txt"
[ "$status" -eq 1 ] || { echo "doctor exit $status, want 1" >&2; exit 1; }
fails="$(grep -c '^\[fail\]' "$tmp/doctor.txt" || true)"
if [ "$fails" -ne 1 ] || ! grep -q '^\[fail\] session present' "$tmp/doctor.txt"; then
  echo "unexpected doctor failures" >&2
  exit 1
fi
grep -q '^\[ok\] secret backend: file' "$tmp/doctor.txt" || { echo "doctor does not report the file backend" >&2; exit 1; }
if [ "$want_node" != "-" ]; then
  grep -q "^\[ok\] platform: .*node ${want_node}" "$tmp/doctor.txt" ||
    { echo "doctor does not report node ${want_node}" >&2; exit 1; }
fi
echo "smoke OK"
