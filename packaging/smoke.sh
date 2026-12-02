#!/bin/sh
# Runs INSIDE a container: installs the package given as $1 and checks it. $2 is the expected version.
# deb: node comes from the image (official node image), so the nodejs dependency is ignored.
# rpm: node comes from the distro (dnf), so dependency resolution is exercised for real.
# The packages depend on pass. dpkg does not resolve dependencies, so on deb pass is installed
# with apt first; dnf resolves it for the rpm.
set -eu
pkg="$1"
want="$2"

case "$pkg" in
  *.deb)
    apt-get update -qq
    apt-get install -y -qq pass
    dpkg -i --ignore-depends=nodejs "$pkg" ;;
  *.rpm) dnf install -y "$pkg" ;;
  *) echo "unknown package type: $pkg" >&2; exit 2 ;;
esac

echo "node: $(node --version)"
got="$(alexactl --version)"
echo "alexactl --version: $got"
[ "$got" = "$want" ] || { echo "version mismatch: want $want" >&2; exit 1; }
ls /usr/share/doc/alexactl/README.md /usr/share/doc/alexactl/docs/install.md

# The workspace library ships as a real copy, not a link that dangles (D8, T1.5).
lib=/usr/lib/alexactl/node_modules/@andremmfaria/alexa-client
[ -f "$lib/dist/index.js" ] && [ ! -L "$lib" ] || { echo "$lib is missing or a link" >&2; exit 1; }
node --input-type=module -e "await import('$lib/dist/index.js'); console.log('alexa-client loads from $lib')"

# The system default config selects the pass backend and pass is installed as a dependency.
[ -f /etc/alexactl/config.json ] || { echo "/etc/alexactl/config.json missing" >&2; exit 1; }
command -v pass > /dev/null || { echo "pass is not installed" >&2; exit 1; }

# Pass is uninitialised in a container, so only the missing session should fail. The key file is
# unused by the pass backend.
export HOME="$(mktemp -d)"
export ALEXACTL_SESSION_KEY_FILE="$HOME/key"
alexactl session keygen --out "$ALEXACTL_SESSION_KEY_FILE" > /dev/null
set +e
alexactl doctor > "$HOME/doctor.txt" 2>&1
status=$?
set -e
cat "$HOME/doctor.txt"
[ "$status" -eq 1 ] || { echo "doctor exit $status, want 1" >&2; exit 1; }
fails="$(grep -c '^\[fail\]' "$HOME/doctor.txt" || true)"
grep -q '^\[ok\] secret backend: pass' "$HOME/doctor.txt" ||
  { echo "doctor does not report the pass backend" >&2; exit 1; }
[ "$fails" -eq 1 ] && grep -q '^\[fail\] session present' "$HOME/doctor.txt" ||
  { echo "unexpected doctor failures" >&2; exit 1; }
echo "smoke OK"
