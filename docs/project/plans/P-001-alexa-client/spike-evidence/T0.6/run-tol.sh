#!/usr/bin/env bash
export PATH=~/.nvm/versions/node/v22.23.4/bin:$PATH
cd ~/workspace/.alexactl-spikes/T0.6/hey
cp ../oas/openapi.yaml ../oas/openapi-ts.tolerant.config.ts .
npx openapi-ts -f openapi-ts.tolerant.config.ts 2>&1 | tail -15
cat out-hey-tolerant/zod.gen.ts
