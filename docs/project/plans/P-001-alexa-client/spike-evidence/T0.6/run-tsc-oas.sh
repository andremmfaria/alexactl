#!/usr/bin/env bash
export PATH=~/.nvm/versions/node/v22.23.4/bin:$PATH
for d in oat-override hey; do
 cd ~/workspace/.alexactl-spikes/T0.6/$d
 echo "== $d"; npm ls typescript openapi-typescript @hey-api/openapi-ts 2>&1 | head -12; echo "npm ls exit ${PIPESTATUS[0]}"
 f=out-oat.ts; [ $d = hey ] && f="out-hey/*.ts out-hey-tolerant/*.ts"
 cat > tsconfig.json <<J
{"extends":"@tsconfig/node26/tsconfig.json","compilerOptions":{"strict":true,"noEmit":true,"skipLibCheck":false,"lib":["es2025","ESNext.Collection"]},"files":[$(for x in $f; do printf '"%s",' $x; done | sed 's/,$//')]}
J
 npx tsc -p tsconfig.json 2>&1 | head; echo "tsc exit ${PIPESTATUS[0]}"
done
