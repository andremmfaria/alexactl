#!/usr/bin/env bash
export PATH=~/.nvm/versions/node/v22.23.4/bin:$PATH
cd ~/workspace/.alexactl-spikes/T0.6/hey
DBG=1 npx openapi-ts -f openapi-ts.tolerant.config.ts 2>&1 | grep -E "PATH|✓" | head -20
node rt.mjs
