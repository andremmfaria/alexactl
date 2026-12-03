# Releasing

alexactl is published as `@andremmfaria/alexactl` to GitHub Packages (`https://npm.pkg.github.com`). Two workflows live in `.github/workflows/`: `ci.yml` and `release.yml`. Both have run on GitHub, and releases up to `0.2.4` were produced by them. All packages and installers are unsigned. No MSI and no dmg are built, and nothing is notarized.

## CI (`ci.yml`)

Runs on every push and pull request, and when another workflow calls it (`workflow_call`). It is a matrix of three operating systems (`ubuntu-latest`, `macos-latest`, `windows-latest`) times Node 22 and Node 24, six cells. Each job is named `Gates (<os>, Node <version>)`, for example `Gates (ubuntu-latest, Node 22)`. Every cell runs `npm ci`, `npm test`, `npm run build`, `node dist/index.js --version` as a smoke test, `npm run test:e2e` (the built CLI against a mocked Amazon, see [development.md](../dev/development.md)), and a pack and global install of the tarball followed by `alexactl --version`. Only the ubuntu cells also run `npm run typecheck`, `npm run lint` and `npm run format:check`. `npm test` does not typecheck, which is why typecheck is its own step. Steps use bash on every OS. Permissions are `contents: read`. A newer push to the same ref cancels the older run.

All six cells block: there is no `continue-on-error`, so a red macOS or Windows cell fails the run, and because `release.yml` calls this workflow on `main`, it also holds back the tag and the publish. The opt-in live tests (`npm run test:live`, real account, read only) are never part of CI. If you add a branch protection rule, require the two ubuntu names, `Gates (ubuntu-latest, Node 22)` and `Gates (ubuntu-latest, Node 24)`. The old names `Gates (Node 22)` and `Gates (Node 24)` no longer report, so a rule that requires them must be updated first.

### Package job

`ci.yml` also has a `Package (<arch>)` job that needs the gates, so it runs on every push and pull request and through `workflow_call`. It runs on `ubuntu-latest` for amd64 and `ubuntu-24.04-arm` for arm64, because the production `node_modules` contain native modules and are installed per architecture. Each leg runs `npm ci`, `npm run build`, `packaging/build.sh <arch>` (nfpm 2.49.0 pinned by sha256 inside the script, config in `packaging/nfpm.yaml`), prints `dpkg-deb --info/--contents` and `rpm -qpi/-qpl/-qpR`, then smoke tests in containers: the deb on `node:22-bookworm` and `node:24-bookworm` (node comes from the image, so `dpkg -i --ignore-depends=nodejs`), and the rpm on `fedora:latest` with `dnf install`, so the `nodejs >= 22.18` dependency is resolved from Fedora's repository. Each smoke test checks `alexactl --version` against package.json and that offline `doctor` exits 1 with only the `session present` line failing. The deb smoke script first runs `apt-get install pass`, because `dpkg -i` does not resolve dependencies. The files go up as the artifacts `packages-amd64` and `packages-arm64`.

### Desktop jobs

Three more jobs run after the gates and block the run like the gate cells. `Bundle (<target>)` builds on a runner of the matching OS and architecture (`darwin-arm64` on `macos-latest`, `darwin-x64` on `macos-15-intel`, `win32-x64` on `windows-latest`, `win32-arm64` on `windows-11-arm`) with `packaging/desktop/bundle.sh`, which bundles the Node version pinned in `packaging/desktop/node.env`. It also builds the Inno Setup installer (`packaging/windows/build-installer.sh`, `win32-x64` only) and the macOS `.pkg` (`packaging/macos/build-pkg.sh`), and uploads the artifact `desktop-<target>`. `Smoke (<target>)` unpacks or installs the result on a clean runner with no Node on PATH (zip, tar.gz, `sudo installer -pkg`, silent Windows install and uninstall) and runs `packaging/desktop/smoke.sh`. `Homebrew formula` (macOS) packs the npm tarball, writes a local tap with `packaging/homebrew/update-formula.sh --local`, runs `brew audit --strict`, `brew install`, `brew test`, and checks the private download strategy against a real asset of release 0.2.1. It uploads the artifact `desktop-npm-tarball`.

## Release (`release.yml`)

Runs on a push to any branch. It has three jobs: `tag`, `ci` (only on `main`) and `publish` (only on `main`).

### Tag job (every branch)

The tag job declares `needs: ci`, so it waits for the CI job of `release.yml`. That job only runs on `main`; on every other branch it is skipped, and the tag job's condition accepts both `success` and `skipped` (never `failure`, never a cancelled run). The result: on `main` a tag is created only after the CI matrix passed, and feature branches stay taggable straight away without running the matrix a second time (the regular `ci.yml` run on the push still tests them).

The rule is: the tag follows the version in `package.json` at the tip of each branch.

| Branch | Version in package.json | Tag |
|---|---|---|
| `main` | `0.1.0` | `0.1.0` |
| `ts-rewrite` | `0.1.0` | `ts-rewrite-0.1.0` |
| `feature/login-fix` | `0.2.0` | `feature-login-fix-0.2.0` |

Slashes in the branch name become dashes. The job then asks the remote whether the tag exists:

- It does not exist: an annotated tag is created at the pushed commit and pushed (no force).
- It exists: the job logs that fact and does nothing. A tag is never moved or deleted. If you push more commits without bumping the version, the tag stays on the commit where it was first created.

To get a new tag, bump `version` in `package.json` (and `VERSION` in `src/utils/types.ts`, which `--version` prints). If two runs race to create the same tag, the second push is rejected and that run fails instead of moving the tag.

The job needs `contents: write`. Tags pushed with the built-in `GITHUB_TOKEN` do not start other workflows, which is intended here.

### Publish job (`main` only)

Runs only when the ref is `refs/heads/main`, after both the tag job (`Tag the pushed commit`) and a `CI` job. The `CI` job calls `ci.yml` through `workflow_call`, so the full matrix runs again on `main` and a version is never published while the ubuntu gates are red. The cost is that CI runs twice on a push to `main`. All six gate cells and the desktop and Homebrew jobs block it. Branches other than `main` publish nothing, create no GitHub Release and skip the `CI` job. Steps:

1. `npm ci` on Node 24 with the registry and scope set by `actions/setup-node`.
2. Download the `packages-*` (deb, rpm) and `desktop-*` (archives, `.pkg`, setup `.exe`, npm tarball) artifacts of the `CI` job (same run) and run `packaging/desktop/release-assets.sh` on them. It fails the job unless two `.deb`, two `.rpm`, two macOS archives and `.pkg` files, the Windows x64 zip and setup exe, the Windows arm64 zip and the npm tarball exist for the version, and it writes `sha256sums.txt`. This happens before anything is published.
3. `npm view @andremmfaria/alexactl@<version>`. If the version is already published, the publish step is skipped.
4. `npm publish` with `GITHUB_TOKEN` as `NODE_AUTH_TOKEN`. `prepublishOnly` runs typecheck, lint, test and build first, so a red gate blocks the upload. Permissions are `packages: write` and `contents: write`.
5. `gh release create <tag> --verify-tag --generate-notes`, unless a release for that tag already exists.
6. `gh release upload <tag> --clobber` for all assets and `sha256sums.txt`. This runs on every pass, including a re-run where the release already exists, and only when the tag points at the pushed commit, so a push that leaves the version unchanged never modifies an older release (the check is `git rev-list -n1 <tag>` against the run's commit). Releases of older versions are never modified.
7. Only if step 6 uploaded: `packaging/homebrew/update-formula.sh --tag <tag>` points `Formula/alexactl.rb` at the uploaded npm tarball asset (private download strategy, asset looked up by id through the GitHub API). The formula is attached to the release as `alexactl.rb` (its hash is appended to `sha256sums.txt`) and committed to `main` as `(chore): update the Homebrew formula for <version>`. If the push to `main` fails (protection, or `main` moved), the job warns and the attached copy is still correct.

Assets of release `0.2.4`, as listed by `gh release view`: `alexactl_0.2.4_amd64.deb`, `alexactl_0.2.4_arm64.deb`, `alexactl-0.2.4-1.x86_64.rpm`, `alexactl-0.2.4-1.aarch64.rpm`, `alexactl-0.2.4-win32-x64-setup.exe`, `alexactl-0.2.4-win32-x64.zip`, `alexactl-0.2.4-win32-arm64.zip`, `alexactl-0.2.4-darwin-arm64.pkg`, `alexactl-0.2.4-darwin-x64.pkg`, `alexactl-0.2.4-darwin-arm64.tar.gz`, `alexactl-0.2.4-darwin-x64.tar.gz`, `alexactl-0.2.4.tgz` (the npm tarball), `alexactl.rb` and `sha256sums.txt`.

Not produced: MSI, dmg, code signing or notarization. Every package and installer is unsigned, so Windows SmartScreen and macOS Gatekeeper warn on first run.

If `npm view` fails for a reason other than "not found" (for example a network error), the job treats the version as unpublished and `npm publish` then fails loudly with a conflict if it was in fact published. Nothing is overwritten either way, because GitHub Packages does not allow republishing a version.

## Cutting a release

1. Bump `version` in `package.json` and `VERSION` in `src/utils/types.ts` together, and the root entries of `package-lock.json` (`npm install --package-lock-only` does that).
2. Commit and merge to `main`, once the branch matrix is green.
3. On the push, the release workflow runs in this order: the CI matrix (gates, Package, desktop Bundle and Smoke, Homebrew formula), then the tag job creates the annotated tag `<version>`, then the publish job validates all assets, runs `npm publish`, creates the GitHub Release, uploads the assets and `sha256sums.txt`, and finally attaches the Homebrew formula and commits `Formula/alexactl.rb` to `main`.
4. Check the result by reading it, not the job status: `gh release view <version> -R andremmfaria/alexactl --json assets --jq '.assets[].name'`, and pull the formula commit the workflow pushed to `main`.

A tag never moves, and a released version cannot be re-released. A push to `main` at a version that already has a tag changes nothing in that release, so a missing or wrong asset needs a version bump and a new release. Moving a published tag and overwriting assets would leave npm out of sync with the release, so do not do that unless you deliberately choose it.

Version bump rule: bump the minor version for a change that adds a runtime dependency, changes a default, or renames something users see, such as doctor check names, and bump `package.json` and `VERSION` in the same commit. Put the bump last on a feature branch, after the docs, so the branch tag matches the final version.

Stray branch tags: the tag job creates `<branch>-<version>` the first time a branch is pushed at a given version, for example `cp-docs-0.1.0`, and never moves or deletes it. These tags are harmless. Delete one with `git push origin :refs/tags/<tag>` if it bothers you. Pushing `main` is what publishes, so do not push `main` until the whole feature branch has landed and its matrix is green.

## Installing a published build

GitHub Packages needs an `.npmrc` line that maps the scope to its registry, and a token with `read:packages` for installs even of public packages.

```
@andremmfaria:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

Then `npm install -g @andremmfaria/alexactl`. The deb, rpm, Windows, macOS and Homebrew routes are described in [install.md](install.md).

## Local checks before pushing

```
npm run build
node dist/index.js --version
npm pack --dry-run
```

`npm pack --dry-run` lists what the tarball would contain: `dist/`, `README.md`, `LICENSE`, `docs/project/reference/**/*.md` and `package.json` (the `files` list in `package.json`). Tests, fixtures and `src/` are not shipped.

## Not verified

- Action versions (`actions/checkout@v5`, `actions/setup-node@v5`, `actions/download-artifact@v8`, `actions/upload-artifact@v7`) are pinned to a major and were not checked against the current releases from here.
- The default branch is assumed to be `main`. Publishing is wired to that name.
- UNVERIFIED: whether branch protection on `main` would reject the formula commit pushed by the workflow. The workflow only warns in that case, and the formula attached to the release stays correct.
- Windows and macOS installers are exercised only by the CI smoke jobs, not on real user machines (manual checks in [todo.md](../../todo.md)).
