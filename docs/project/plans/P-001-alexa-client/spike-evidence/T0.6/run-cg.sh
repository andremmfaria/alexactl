#!/usr/bin/env bash
# usage: run-cg.sh <g16|g17> <22|24>
set -u
d=$1; n=$2
case $n in 22) NB=~/.nvm/versions/node/v22.23.4/bin;; 24) NB=~/.local/share/mise/installs/node/24.22.2/bin;; esac
export PATH=$NB:$PATH
cd ~/workspace/.alexactl-spikes/T0.6/$d
echo "### $d node $(node -v) npm $(npm -v)"
cp -r ../gql/. . 2>/dev/null
rm -rf node_modules out
if [ ! -f package-lock.json ]; then echo "--- npm install (lock)"; npm install --no-audit --no-fund 2>&1 | tail -15; echo "install exit ${PIPESTATUS[0]}"; rm -rf node_modules; fi
echo "--- npm ci"; npm ci --no-audit --no-fund 2>&1 | tail -15; echo "ci exit ${PIPESTATUS[0]}"
npm ls graphql @graphql-codegen/cli @graphql-codegen/client-preset typescript 2>&1 | head -30
echo "--- codegen"; npx graphql-codegen --config codegen.ts 2>&1 | tail -20; echo "codegen exit ${PIPESTATUS[0]}"
ls out
echo "--- grep graphql runtime import in out"; grep -nE "from ['\"]graphql['\"]|require\(['\"]graphql" out/* || echo "none"
echo "--- tsc"; cat > tsconfig.json <<'J'
{"extends":"@tsconfig/node26/tsconfig.json","compilerOptions":{"strict":true,"noEmit":true,"lib":["es2025","ESNext.Collection"]},"include":["out/**/*.ts","use.ts"]}
J
npx tsc -p tsconfig.json 2>&1 | head -20; echo "tsc exit ${PIPESTATUS[0]}"
mkdir -p ../results; rm -rf ../results/out-$d-node$n; cp -r out ../results/out-$d-node$n
