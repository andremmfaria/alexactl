#!/usr/bin/env bash
export PATH=~/.nvm/versions/node/v22.23.4/bin:$PATH
for p in @graphql-codegen/cli @graphql-codegen/client-preset openapi-typescript @hey-api/openapi-ts graphql @graphql-codegen/typescript @graphql-codegen/typescript-operations @graphql-codegen/gql-tag-operations @graphql-typed-document-node/core zod @typespec/openapi3; do
 echo "== $p"; npm view $p version peerDependencies engines --json 2>&1 | head -30
done
npm view @graphql-codegen/cli@8 version | tail -3
npm view @graphql-codegen/client-preset@7 version | tail -3
npm view @graphql-codegen/cli@8.0.0 dependencies --json | head -40
npm view @graphql-codegen/client-preset@7.0.1 dependencies peerDependencies --json
npm view graphql dist-tags --json
npm view openapi-typescript@7 version peerDependencies --json | tail -20
