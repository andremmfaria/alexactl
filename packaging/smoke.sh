#!/bin/sh
# Runs INSIDE a container: installs the package given as $1 and checks it. $2 is the expected version.
# deb: node comes from the image (official node image), so the nodejs dependency is ignored.
# rpm: node comes from the distro (dnf), so dependency resolution is exercised for real.
set -eu
pkg="$1"
want="$2"

case "$pkg" in
  *.deb) dpkg -i --ignore-depends=nodejs "$pkg" ;;
  *.rpm) dnf install -y "$pkg" ;;
  *) echo "unknown package type: $pkg" >&2; exit 2 ;;
esac

echo "node: $(node --version)"
got="$(alexactl --version)"
echo "alexactl --version: $got"
[ "$got" = "$want" ] || { echo "version mismatch: want $want" >&2; exit 1; }
ls /usr/share/doc/alexactl/README.md /usr/share/doc/alexactl/docs/install.md

# No keyring in a container, so give doctor a key file; only the missing session should fail.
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
[ "$fails" -eq 1 ] && grep -q '^\[fail\] session present' "$HOME/doctor.txt" ||
  { echo "unexpected doctor failures" >&2; exit 1; }
echo "smoke OK"
