#!/usr/bin/env bash
cd "$(dirname "$0")"
src="${1:-main.tsp}"
out="${2:-tsp-output/main}"
s=$(date +%s%N)
npx --no-install tsp compile "$src" --output-dir "$out" 2>&1 | tail -40
rc=${PIPESTATUS[0]}
e=$(date +%s%N)
echo "exit=$rc compile_ms=$(( (e - s) / 1000000 ))"
