#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
echo "== peerDependenciesMeta of openapi3"
node -e 'const p=require("./node_modules/@typespec/openapi3/package.json");console.log(JSON.stringify(p.peerDependenciesMeta));console.log(JSON.stringify(p.dependencies))'
echo "== sizes (bytes, apparent)"
du -sb node_modules | cut -f1
du -sb node_modules/@typespec/* | sort -rn
echo "== file count"
find node_modules -type f | wc -l
echo "== package dirs (unique name@version)"
find node_modules -name package.json -not -path '*/test/*' -maxdepth 4 | xargs -n1 node -e 'try{const p=require(require("path").resolve(process.argv[1]));if(p.name&&p.version)console.log(p.name+"@"+p.version)}catch{}' | sort -u | wc -l
echo "== audit summary"
npm audit --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(JSON.stringify(j.metadata.vulnerabilities))})'
echo "== fresh install timing"
rm -rf node_modules package-lock.json
s=$(date +%s%N)
npm install --silent >/dev/null 2>&1 || true
e=$(date +%s%N)
echo "reinstall_ms=$(( (e - s) / 1000000 ))"
ls node_modules | wc -l
