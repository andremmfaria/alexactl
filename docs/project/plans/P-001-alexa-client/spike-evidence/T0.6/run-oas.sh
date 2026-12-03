#!/usr/bin/env bash
# usage: run-oas.sh <oat-plain|oat-override|hey> <22|24> [ci-only]
set -u
d=$1; n=$2
case $n in 22) NB=~/.nvm/versions/node/v22.23.4/bin;; 24) NB=~/.local/share/mise/installs/node/24.22.2/bin;; esac
export PATH=$NB:$PATH
cd ~/workspace/.alexactl-spikes/T0.6/$d
echo "### $d node $(node -v) npm $(npm -v)"
cp ../oas/openapi.yaml ../oas/openapi-ts.config.ts . ; cp ../gql/use.ts /dev/null
rm -rf node_modules
if [ ! -f package-lock.json ]; then echo "--- npm install (lock)"; npm install --no-audit --no-fund 2>&1 | grep -v deprecated | head -25; echo "install exit ${PIPESTATUS[0]}"; rm -rf node_modules; fi
if [ ! -f package-lock.json ]; then echo "no lockfile, npm ci impossible"; echo "--- npm ci (no lock)"; npm ci --no-audit --no-fund 2>&1 | head -5; exit 0; fi
echo "--- npm ci"; npm ci --no-audit --no-fund 2>&1 | grep -v deprecated | tail -12; echo "ci exit ${PIPESTATUS[0]}"
case $d in
 oat-*) echo "--- openapi-typescript"; npx openapi-typescript openapi.yaml -o out-oat.ts 2>&1 | tail -5; echo "gen exit ${PIPESTATUS[0]}"; mkdir -p ../results; cp out-oat.ts ../results/oat-$d-node$n.ts ;;
 hey) echo "--- hey-api"; npx openapi-ts 2>&1 | tail -8; echo "gen exit ${PIPESTATUS[0]}"; rm -rf ../results/hey-node$n; cp -r out-hey ../results/hey-node$n ;;
esac
