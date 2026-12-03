#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
cat > package.json <<'EOF'
{ "name": "t05-spike", "private": true, "version": "0.0.0", "type": "module" }
EOF
start=$(date +%s.%N)
npm install --save-exact @typespec/compiler@1.18.0 @typespec/openapi3@1.18.0 2>&1 | tail -5
end=$(date +%s.%N)
echo "install_seconds=$(echo "$end - $start" | bc)"
echo "node_modules size:"; du -sh node_modules
echo "package dirs:"; ls node_modules/@typespec
echo "per package:"; du -sm node_modules/@typespec/* | sort -rn
echo "total packages:"; find node_modules -name package.json -path '*node_modules/*' -maxdepth 3 | wc -l
npm ls --all 2>/dev/null | grep -c . || true
npm ls @typespec/http @typespec/openapi @typespec/events @typespec/sse @typespec/streams @typespec/versioning @typespec/json-schema 2>&1 | head -30
