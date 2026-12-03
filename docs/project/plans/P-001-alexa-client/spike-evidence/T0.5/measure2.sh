#!/usr/bin/env bash
cd "$(dirname "$0")"
echo "== audit detail"
npm audit 2>&1 | grep -E "^[^ ].* +(<|>=)|^[a-z@].*  *[<>]|Severity|^\S+$" | head -30
echo "== fresh install timing (cold cache entries may be warm)"
rm -rf node_modules package-lock.json
s=$(date +%s%N)
npm install --silent >/dev/null 2>&1
e=$(date +%s%N)
echo "reinstall_ms=$(( (e - s) / 1000000 ))"
echo "top-level dirs: $(ls node_modules | wc -l)"
echo "== cache-cleared install"
rm -rf node_modules package-lock.json
s=$(date +%s%N)
npm install --silent --cache "$PWD/.npmcache-cold" >/dev/null 2>&1
e=$(date +%s%N)
echo "cold_install_ms=$(( (e - s) / 1000000 ))"
rm -rf .npmcache-cold
