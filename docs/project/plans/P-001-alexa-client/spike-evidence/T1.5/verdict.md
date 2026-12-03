# T1.5 verdict: packaging the lib/alexa-client workspace package (answers question 6)

Worktree `alexactl-wt/packaging`, branch `cp/packaging`, local commit only, nothing pushed. Local run on devel with Node 22.23.4 and npm 10.9.9 (CI uses Node 22 and 24, so npm 10 and 11).

## Decision

Take the workspace route, no subpath fallback. Root `package.json` gets `"@andremmfaria/alexa-client": "*"` in `dependencies` (npm resolves it to the workspace link, the lockfile records `link: true` with no registry URL) plus `"bundleDependencies": ["@andremmfaria/alexa-client"]`.

- Root tarball (CI gate cells, Homebrew, `release.yml` publish): `bundleDependencies` works with a workspace link. `npm pack` replaces the link by a real directory, `package/node_modules/@andremmfaria/alexa-client/{package.json,dist/*}` (7 files, 138 files in total). A global install of that tarball into a temp prefix leaves a real directory, not a link.
- Staged trees (deb, rpm, desktop): copy step, not a link. `packaging/stage-lib.mjs prepare <stage>` puts `lib/alexa-client/package.json` in the staging dir so `npm ci --omit=dev` accepts the workspace entry in the lockfile (constraint c), `finalize <stage>` replaces the created link by a copy of `package.json` plus `dist` and removes the staged `lib/` (constraint b). It is Node, not shell, so `rmSync` removes a Windows junction without touching its target. Wired into `packaging/build.sh` and `packaging/desktop/bundle.sh`. The Homebrew formula installs the root tarball, so it rides on the bundled copy.
- Registry: nothing resolves the lib from a registry. The lock entry has no `resolved` URL, the tarball carries the files, the staged trees copy from the repo. Constraint (a) holds.

Why not the others: the subpath fallback (`#alexa-client`) was not needed because bundling and the copy step both work locally, and the fallback gives up the package boundary that the owner chose on question 6. A plain `dependencies` entry without bundling would make the published root tarball uninstallable (private registry copy absent), so `bundleDependencies` is required, not optional.

Steelman against: `bundleDependencies` with a workspace link is relied on from npm behaviour, not from documentation. Verified on npm 10.9.9 only. npm 11 (Node 24 cells) and Windows are CI-only. If npm 11 stops packing a bundled link, the fallback is a `prepack` copy or the subpath import, both small.

## Evidence (all local)

- `npm pack` then `tar tzf`: lib files listed under `package/node_modules/@andremmfaria/alexa-client/`.
- `npm i -g <tgz> --prefix <tmp>`: `alexactl --version` prints `0.3.0`; installed lib is a real directory; a temp script (scratch dir, not committed) resolved and imported `@andremmfaria/alexa-client` and `/spec` from the installed package (`SPEC_VERSION` exported).
- `packaging/build.sh amd64`: deb and rpm built; `build/pkg/node_modules/@andremmfaria/alexa-client` is a real dir; `dpkg-deb -x` of the deb: lib present at `usr/lib/alexactl/node_modules/@andremmfaria/alexa-client`, `node usr/lib/alexactl/dist/index.js --version` prints `0.3.0`, lib import works from the extracted tree. The staged tree was also run after being moved.
- Desktop staging emulated on Linux (the real `bundle.sh` refuses a host that is not its target): `prepare`, `npm ci --omit=dev --ignore-scripts`, `finalize`, copy of the tree to another path, `--version` and lib import both work.
- `npm publish --dry-run` of the lib: passes (7 files). Of the root: passes (138 files, includes the bundled lib). Root `prepublishOnly` (typecheck, lint, test, build) ran green in that dry run.
- Gates in the worktree: typecheck, lint, format:check, test, build, test:e2e all pass.

## Needs CI on a pushed branch (owner pushes)

- Gate cells on all six (ubuntu, macos, windows x Node 22, 24): `npm ci`, the tarball smoke step (new checks: tar lists the lib, `packaging/verify-lib.mjs` imports it from the global install). Windows and npm 11 are the unproven parts.
- Package job (amd64, arm64): `packaging/build.sh`, the container smoke runs of `packaging/smoke.sh` (deb Node 22 and 24, rpm on Fedora). New check there: the lib is a real directory under `/usr/lib/alexactl`. The local docker smoke of the deb stalled on pulling `node:24-bookworm` on devel (no layer extraction after 15 minutes), so no container smoke ran locally; the smoke snippet logic was run directly against the extracted deb instead.
- Desktop jobs (win32-x64, win32-arm64, darwin-x64, darwin-arm64): `bundle.sh` (new `verify-lib.mjs` step under the bundled Node), zip and tar.gz, Inno Setup install, macOS pkg, `packaging/desktop/smoke.sh`.
- Homebrew job: tarball pack (new tar check), local formula install, `brew test`.
- Release publish: `npm publish` to GitHub Packages of the root tarball with the bundled lib. Publishing the lib itself is T12.11 (OG-LEGAL), only dry-run proven here.

## Open items

- Nothing in `src` imports the lib yet, so a runtime failure of the bundled copy in a real command path is not exercised until the first import lands (T2.x onward). `verify-lib.mjs` closes that gap meanwhile.
- `npm pack` of the root needs `lib/alexa-client/dist` built first (`npm run build` does it). A pack on a clean checkout without a build ships the lib without `dist`. `prepublishOnly` and CI both build first, so no `prepack` hook was added.
- When the lib gains its own dependencies, recheck with `npm pack` that they are present in the tarball or resolvable; the lib has none today, so this is untested.
- The `docs/` mentions (install, releasing) were not edited; no user-visible change.
