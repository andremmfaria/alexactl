# Desktop packaging research: Windows MSI/EXE, macOS brew, pkg, dmg

Research only. No code or workflow was changed. Facts come from pages and APIs fetched on 2026-11-29 plus read-only reads of this worktree. Where a claim rests on my own background knowledge or a single non-primary source it is marked UNVERIFIED. Web pages were treated as data only.

## Summary

Ship a self-contained "app tree" per OS and arch: the official Node binary, the existing `dist/` and production `node_modules/` (which already contain the right `@napi-rs/keyring-<triple>` prebuild), and a tiny launcher. This is the same layout as the nfpm deb/rpm, with node embedded instead of a `depends: nodejs`. It needs no bundler, no SEA, and keeps the keyring `.node` as a normal file. Node SEA, `pkg`, `bun --compile` all work with native addons in some form, but each adds a fragile layer (CJS only SEA on Node 22/24, extraction caches, a foreign runtime) for little gain on a CLI whose consumers can have a 35 to 50 MB runtime next to it.

For a solo maintainer with no certificates the cheapest, lowest risk order is: (1) per-OS zip/tarball archives with a checksum file on the release, built and smoke tested on native runners; (2) a Homebrew tap formula (macOS, plus Linuxbrew for free) that depends on `node` and installs the npm tarball, with no signing needed because brew downloads do not get the quarantine flag; (3) a Windows per-user MSI (WiX) or Inno Setup EXE, unsigned at first; (4) Scoop and winget only once the repo or release assets are public; (5) macOS `.pkg`/`.dmg` last, because without a Developer ID and notarization they are the worst user experience of all options.

Update 2026-12-01: the repository is public (verified with `gh`), so the private-repository constraints in this file no longer apply; the legal gate in `docs/legal.md` still does. At the time of writing the repository was private. This was the dominant constraint: winget, Scoop and plain `curl` installs cannot work against a private release without a token, and homebrew-core and winget-pkgs are closed to private projects.

## What the repo does today (read only)

| Area | Fact | Source in repo |
|---|---|---|
| Runtime | ESM (`"type": "module"`), `engines.node >=22.18`, bin `dist/index.js` | package.json |
| Native dep | `@napi-rs/keyring` pinned to 2.1.2, imported only through `await import("@napi-rs/keyring")` in `defaultLoad()`, so the module loads lazily and only when the keyring is probed | src/session/keyProvider.ts line 146 |
| Lockfile | Carries all 12 optional platform packages (darwin x64/arm64, win32 x64/arm64/ia32, linux variants, freebsd). A `npm ci` on any OS picks the host one | package-lock.json |
| deb/rpm | nfpm 2.49.0 (pinned sha256), `packaging/build.sh` stages `npm ci --omit=dev --ignore-scripts` into `build/pkg`, copies `dist/`, installs under `/usr/lib/alexactl`, wrapper `/usr/bin/alexactl` runs `exec node /usr/lib/alexactl/dist/index.js`. Depends on `nodejs (>= 22.18)` and `pass` | packaging/ |
| Default config in packages | `packaging/config.json` selects `{"secretBackend": "pass"}`. **Windows and macOS packages must not ship this**, because pass is not available there and keyring/file is the right default | packaging/config.json, docs/install.md |
| Smoke | `packaging/smoke.sh` runs inside a container: install, `alexactl --version`, `session keygen`, `doctor` expecting exit 1 with only `session present` failing | packaging/smoke.sh |
| CI | `ci.yml`: `gates` matrix ubuntu/macos/windows (latest) x Node 22/24 incl. `npm pack` + global install smoke; `package` job builds deb/rpm on `ubuntu-latest` and `ubuntu-24.04-arm`, uploads `packages-<arch>` artifacts | .github/workflows/ci.yml |
| Release | `release.yml` on push to any branch: tag from package.json, CI runs on main only, `publish` job on main publishes to GitHub Packages, creates the release if missing, downloads `packages-*`, checks counts (exactly 2 deb and 2 rpm), writes `sha256sums.txt`, `gh release upload --clobber` | .github/workflows/release.yml |
| Paths | Windows config dir `%LOCALAPPDATA%\alexactl`, others `~/.config/alexactl`, override `ALEXACTL_CONFIG_DIR` | src/utils/paths.ts |
| Docs | install.md says Windows/macOS support is new and manual checks M1 to M18 are open; Windows install is via npm today | docs/install.md, docs/research/cross-platform.md |

Consequence for release.yml: its count checks (`ls ... | wc -l` equals 2) and `sha256sum ./*.deb ./*.rpm` are written for Linux only. New assets need their own count checks and must be added to the checksum file, or published with a second checksum file to avoid disturbing the working path.

## 1. How to distribute a Node ESM CLI with native addons

### 1.1 Options compared

| Option | State (fetched 2026-11-29) | ESM | Native `.node` | Verdict for alexactl |
|---|---|---|---|---|
| App tree plus bundled official Node (nfpm style) | Nothing to maintain beyond a Node version pin. Node 22.23.5 (Jod LTS, 2026-11-11) and 24.22.3 (Krypton) are current. Official archives exist: win-x64 zip 35.6 MB, win-arm64 zip, darwin-arm64 tar.gz 50.0 MB, darwin-x64 tar.gz, plus `SHASUMS256.txt` and `.sig` (HTTP 200 on all, nodejs.org/dist/v22.23.5/) | native | normal file, loaded by `require` from `node_modules`, no extraction | **Recommended base layer** |
| Node SEA (`node --experimental-sea-config`, postject) | Stability 1.1 "Active development" on v22 and v24 docs. v22 and v24 docs describe the injected main script as CommonJS only (no `mainFormat`), no `useVfs`, no `--build-sea`. Those arrived on newer lines: `--build-sea` in v25.5.0, `mainFormat: "module"` and the VFS in the current main docs (v26/v27 alpha). Platform CI: macOS arm64 only, x64 is not tested | needs esbuild to CJS on Node 22/24 | assets plus write to tmp and `process.dlopen` (documented pattern); VFS loading only on newer Node; known postject crash for Linux arm64 docker builds | Possible later on Node 26 LTS, not now |
| `@yao-pkg/pkg` 6.26.1 (2026-11-27), 934 stars, MIT, active fork | `vercel/pkg` is archived (last push 2024-01-03, npm `pkg` last release 5.8.1 from 2023). yao-pkg has an "Enhanced SEA" mode on stock Node and a "Standard" mode on patched Node | yes in SEA mode (top-level await on every target); standard mode transforms ESM to CJS | extracted at first launch to `$HOME/.cache/pkg-native/` or `%LOCALAPPDATA%` (override `PKG_NATIVE_CACHE_PATH`) | Viable plan B if one `.exe` is wanted, adds a tool and a cache dir |
| `bun build --compile` (Bun 1.4.5, 2026-11-19, 97k stars) | Runs your code on Bun, not Node. Docs: N-API `.node` files can be embedded via `require("./addon.node")`; `--target=node` unsupported. Supabase CLI ships a Bun single file executable (an example, see 5.4) | yes | embeds; bundlers that hide the path (node-pre-gyp style) need care | Not recommended: runtime swap risks the keyring and `fetch`/TLS behaviour alexactl depends on |
| `nexe` | v5.0.0-beta.4 on npm (modified 2025-03-08), repo pushed 2026-03-05, 13.6k stars, but the GitHub "latest release" is v3.3.3 from 2017 | CJS oriented | needs the addon beside the exe | Skip |
| `caxa` | npm 3.0.1; repo `leafac/caxa` archived, last release 2021, last npm change 2023-11-21 | works (it extracts your tree plus node to a temp dir, a self-extracting zip) | normal files | Skip, unmaintained, and this is roughly option 1 with extra moving parts |
| esbuild 0.28.2 or `@vercel/ncc` 0.45.0 bundle | active | ok | `.node` must stay external | Only useful as a front end for SEA or pkg. Not needed for option 1 |
| Depend on system Node | what deb/rpm do now | | | See 1.4 |

Sources: https://nodejs.org/api/single-executable-applications.html (v26.13.1 doc), raw docs of `v22.x-staging` and `v24.x-staging` branches of nodejs/node at doc/api/single-executable-applications.md, https://github.com/yao-pkg/pkg and https://yao-pkg.github.io/pkg/guide/sea-vs-standard , /guide/native-addons , /guide/esm , https://bun.com/docs/compiler/executables , https://bun.com/docs/runtime/node-api , GitHub and npm registry APIs for versions, dates and stars.

### 1.2 Recommended layout: app tree plus embedded node

Per target (win32-x64, win32-arm64, darwin-arm64, darwin-x64), on a runner of the same OS and arch so `npm ci` selects the right keyring prebuild:

```
alexactl-<version>-<os>-<arch>/
  bin/alexactl.cmd        (Windows)   or   bin/alexactl  (sh launcher, macOS)
  node/node.exe or node/bin/node      (official binary, sha256 checked against SHASUMS256.txt)
  app/dist/...
  app/node_modules/...    (production only; includes @napi-rs/keyring-<triple>/keyring.<triple>.node)
  app/package.json
  LICENSE, README.md, docs/
```

Launchers: the existing wrapper pattern becomes `exec "$DIR/../node/bin/node" "$DIR/../app/dist/index.js" "$@"` on macOS, and on Windows `@"%~dp0..\node\node.exe" "%~dp0..\app\dist\index.js" %*` in a `.cmd` file. A `.cmd` is enough for PATH use from cmd.exe and PowerShell. A compiled `.exe` shim is only needed for things that do not resolve `.cmd` (some tooling, winget `portable` type wants an exe) (UNVERIFIED for the winget portable detail).

How it differs from packaging/build.sh: reuse its staging steps (`npm ci --omit=dev --ignore-scripts`, copy `dist`) and replace the nfpm step with "download node, verify, assemble, archive". `--ignore-scripts` is safe because `@napi-rs/keyring` ships prebuilt `.node` files as optional dependency packages and has no install script that builds anything (repo already relies on this for deb/rpm).

Size: roughly 40 to 55 MB compressed per target, dominated by node itself. UNVERIFIED for the final tree size (no `node_modules` installed in this worktree to measure).

Why the node binary, not SEA, wins here: the keyring prebuild stays a plain file next to the code, so Windows Defender, Gatekeeper and AMFI treat it like any other dependency, and `alexactl doctor`'s `platform` and `node version` lines keep reporting the real runtime. Upgrading Node means changing one pinned version and checksum.

Node binaries are signed by the OpenJS Foundation on macOS and Windows (UNVERIFIED, not fetched; check `codesign -dv` and `Get-AuthenticodeSignature` in the first build). Do not re-sign or modify the node binary unless you have your own identity, and never strip its signature.

### 1.3 `@napi-rs/keyring` prebuilds

Verified from the npm registry and the 2.1.2 tarball (published 2026-10-19):

| Package | Version | Unpacked size |
|---|---|---|
| `@napi-rs/keyring-win32-x64-msvc` | 2.1.2 | 2.01 MB |
| `@napi-rs/keyring-win32-arm64-msvc` | 2.1.2 | 1.76 MB |
| `@napi-rs/keyring-darwin-arm64` | 2.1.2 | 0.62 MB |
| `@napi-rs/keyring-darwin-x64` | 2.1.2 | 0.64 MB |

`index.js` is the napi-rs loader: for each platform and arch it first tries `require('./keyring.<triple>.node')` beside the package, then `require('@napi-rs/keyring-<triple>')`. It also honours `NAPI_RS_NATIVE_LIBRARY_PATH`. There is also a `darwin-universal` branch in the loader but no published universal package in `optionalDependencies`. The package is CJS; alexactl imports it with dynamic `import()` which Node handles through CJS interop (already in use on Linux, and tested in CI on all three OS by `npm run test:e2e` where applicable).

How to ship: `npm ci --omit=dev` on the matching runner installs exactly one optional package, so the tree is correct by construction. Never build the win32 tree on Linux or copy `node_modules` across OS. Add a post-assemble check that fails the job if `require("@napi-rs/keyring")` throws inside the assembled tree, using the embedded node (not the runner's node), e.g. `node/node -e "require('./app/node_modules/@napi-rs/keyring')"`. On macOS, the keyring binary is reported as signed and notarized since 2.1.2 (stated in docs/research/cross-platform.md, from the package's own notes; UNVERIFIED here). Check with `codesign -dv --verbose=4` in CI and log the result, do not gate on it.

Two ABI notes: N-API is ABI stable across Node majors, so one prebuild serves Node 22 and 24. Windows ia32 and the Linux variants are not relevant to the desktop channels.

### 1.4 System Node dependency instead

Trade-off table:

| | Embedded node | System node (brew `depends_on "node"`, winget dependency, README) |
|---|---|---|
| User effort | none | needs Node 22.18 or newer installed and on PATH |
| Size | +35 to 50 MB | small |
| Security patches | maintainer must rebuild and ship | user's package manager |
| Gatekeeper/AMFI | node signed by upstream | brew-built node |
| Fits | zip, MSI, EXE, pkg, dmg | Homebrew formula, npm |

Rule: system Node for Homebrew (brew supplies it and it is the expected pattern) and for npm; embedded Node for every direct-download Windows and macOS artifact. A Windows MSI that needs a pre-installed Node would be a poor product, because Node 22.18 is rarely present by default (docs/install.md already has to tell users how to upgrade Node).

## 2. Windows

### 2.1 Installer technologies

| | WiX (MSI) | Inno Setup (EXE) | NSIS (EXE) | MSIX |
|---|---|---|---|---|
| Tool state | `wixtoolset/wix` v7.0.1 released 2026-10-26, 1.18k stars, pushed 2026-11-29. v7.0.0 on 2026-04-06. `wix3` repo archived 2025-02-14 | `jrsoftware/issrc` is-7_1_1 released 2026-10-28, 5.8k stars | Not checked (GitHub org lookup failed; project is on SourceForge) UNVERIFIED | Microsoft format |
| Cost and licence | Free for under US$10,000 annual revenue from projects using WiX. Above that, sponsorship of the `wixtoolset` GitHub org is required (OSMF). v7 requires explicit EULA acceptance: `wix build -acceptEula wix7` or `<AcceptEula>wix7</AcceptEula>` in the `.wixproj` | free | free | free to build |
| Runs on windows-latest | yes: `dotnet tool install --global wix --version 7.0.1`, `wix build` (UNVERIFIED that the runner image ships the .NET SDK version wix 7 needs; windows-latest is Windows Server 2025 with VS 2026 per runner-images README) | yes (Chocolatey `innosetup` or direct download) UNVERIFIED | yes | needs signing even for sideload |
| Silent install | `msiexec /i alexactl.msi /qn` (standard, UNVERIFIED in this session) | `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART` (Inno switches listed by Microsoft winget docs as `/SILENT` or `/VERYSILENT`) | `/S` (listed by the same winget doc) | `Add-AppxPackage` |
| Uninstall | Add/Remove Programs, `msiexec /x {ProductCode}` or by upgrade code | generated `unins000.exe /VERYSILENT` | generated uninstaller | Remove-AppxPackage |
| PATH | WiX `Environment` element with `Part="last" Action="set" System="yes|no"` (UNVERIFIED, from background knowledge of WiX schema) | `[Registry]` or `ChangesEnvironment=yes` plus code section | EnVar plugin or manual registry write | not applicable, uses App Execution Alias |
| Per-user vs per-machine | WiX v7 added dual-purpose MSI in bundles: user chooses (release notes). A plain MSI can be per-user (`Scope="perUser"`, installs under `%LOCALAPPDATA%\Programs`) with no UAC (UNVERIFIED detail) | `PrivilegesRequired=lowest` plus `PrivilegesRequiredOverridesAllowed=dialog commandline` gives both | similar by script | per-user by default |
| Upgrades | stable `UpgradeCode` GUID in the wxs and `MajorUpgrade`, ProductCode regenerated per build | `AppId` GUID | script | package family name |
| Learning cost | high, verbose XML | low, one script | medium | medium, plus signing |

Sources: https://docs.firegiant.com/wix/osmf/ , https://docs.firegiant.com/wix/whatsnew/releasenotes/ , GitHub API for releases and stars, https://learn.microsoft.com/en-us/windows/package-manager/package/manifest (silent switch table), https://github.com/actions/runner-images (windows-latest label map).

Take: Inno Setup is the lowest effort EXE and gives a per-user, no admin install with a built-in uninstaller. WiX gives a real MSI (preferred for enterprise, GPO and winget `msi`/`wix` types) at higher cost and with the OSMF EULA step; the personal project is under the US$10,000 threshold, but confirm the threshold applies to "revenue from projects that use WiX" (OSMF EULA v1.1 text, read the page above before committing). MSIX is a poor fit: it must be signed to install, and winget requires MSIX signatures in manifests (winget-pkgs schema doc).

Default install design for either: per-user to `%LOCALAPPDATA%\Programs\alexactl`, add `bin` to the user PATH only (never the machine PATH), do not touch `%LOCALAPPDATA%\alexactl` (config dir) on uninstall (matches the doc's current stance that uninstall leaves config and keyring entries), registry or MSI table lists a version for upgrades.

A real PATH gotcha: processes started before install do not see the new PATH, so the smoke test must start a fresh process (or call by full path). UNVERIFIED but standard.

### 2.2 Optional channels

winget (https://github.com/microsoft/winget-pkgs, 11.4k stars; `winget-create` 1.28.1.0 released 2026-11-11):
- Policies (winget-pkgs doc/Policies.md): installers must install without user interaction, URLs must come from the publisher's official release location, HTTPS, hash must match, scripts as installers are disallowed, MSIX must be signed. The validation labels also reject indirect URLs (redirectors).
- Needs an installer URL anyone can download. The repository is public (verified with `gh` on 2026-12-01), so release asset URLs need no token and the earlier private-repo block no longer applies. winget has not been tried, and OG-LEGAL in `docs/legal.md` applies to every release before any submission.
- Manifest installer types include `msi`, `wix`, `inno`, `nullsoft`, `portable`, `zip` with nested portable. A zip with a nested portable exe is the unsigned friendly route; a `.cmd` launcher likely does not qualify as `portable` (UNVERIFIED).
- Unsigned installers can be submitted, but SmartScreen warns and Defender false positives are likely. The doc says the installer must be virus free and "may be identified as malware by mistake".

Scoop (https://github.com/ScoopInstaller/Scoop, 24.8k stars): a bucket is a Git repo with a JSON manifest (`url`, `hash`, `bin`, `checkver`, `autoupdate`). A personal bucket `scoop-alexactl` works with `scoop bucket add alexactl <git url>`. A zip archive plus `bin` works with no installer and no admin rights, which is the cleanest unsigned Windows channel. The repository is public (verified with `gh` on 2026-12-01), so release URLs need no auth headers. A bucket has not been tried, and OG-LEGAL in `docs/legal.md` applies to every release.

### 2.3 Code signing

| Option | Cost | Notes |
|---|---|---|
| Unsigned | 0 | SmartScreen "Windows protected your PC" on first run of a downloaded `.exe`/`.msi` ("More info", "Run anyway"). `winget`/`scoop` installs avoid the Mark of the Web on downloaded zips in many cases (UNVERIFIED). Defender false positives possible. |
| Azure Artifact Signing (formerly Trusted Signing) | Basic US$9.99 per month (5,000 signatures), Premium US$99.99 per month. Fetched from Microsoft Learn and azure.microsoft.com | Public Trust available to organizations in US, Canada, EU, UK, Australia, NZ, Japan, South Korea, Singapore, Switzerland, Norway, Israel. **Individual developers must be located in the US or Canada** (quickstart page). Individual validation uses the Azure billing account (type Individual) and a government ID. Microsoft's own table says SmartScreen "reputation builds over time; initial warnings expected". GitHub Action `Azure/artifact-signing-action` v2.0.0 (2026-05-14, repo `trusted-signing-action` redirects to it), 142 stars |
| OV code signing certificate from a CA | commonly 100 to 400 USD per year (UNVERIFIED, no source fetched) | Since 2023 private keys must live on hardware or cloud HSM, so CI signing needs a cloud service or a USB token; awkward for GitHub-hosted runners |
| EV certificate | higher | Used to give instant SmartScreen reputation; Microsoft's page now says reputation builds over time for Artifact Signing and the EV advantage is UNVERIFIED here |
| Self-signed | 0 | Does not remove SmartScreen, only useful for a private trust store (Intune, enterprise) |

Source: https://learn.microsoft.com/en-us/azure/artifact-signing/overview , /quickstart , /how-to-change-sku , https://azure.microsoft.com/en-us/products/artifact-signing , https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options .

What can be done unsigned in CI: build the zip, MSI or EXE; run a silent install in a clean `windows-latest` job; run `alexactl --version` and `alexactl doctor` against the installed copy; verify uninstall removes files and PATH entry; publish SHA-256 checksums (and optionally a GitHub artifact attestation, UNVERIFIED for private repos on the free plan). Signing then drops into one extra step (`signtool` or the Azure action) before upload, so design the workflow with a "sign" step that no-ops when secrets are absent.

## 3. macOS

### 3.1 Homebrew

Homebrew changed a lot in 6.0 (2026-06-11): non-official taps need explicit trust, `brew trust --formula user/repo/formula` or `brew install user/repo/formula` (a fully qualified name trusts only that item) (docs/Tap-Trust.md, last review 2026-10-25). The README of the tap must say this.

Own tap `andremmfaria/homebrew-alexactl` (a repo named `homebrew-<name>`, formulae in `Formula/`):
- Install: `brew install andremmfaria/alexactl/alexactl` (taps implicitly; qualified name trusts it).
- Formula pattern from the Homebrew docs (Language-Specific-Formulae, Node.js section): prefer the npm registry tarball, `depends_on "node"`, `system "npm", "install", *std_npm_args`, `bin.install_symlink libexec.glob("bin/*")`. `std_npm_args` installs globally into `libexec`, passes `--build-from-source`, and **ignores lifecycle scripts by default** (verified in `Library/Homebrew/language/node.rb`). For alexactl the keyring prebuilds are optional dependency packages, not install scripts, so no `ignore_scripts: false` is needed. Docs also say native addons are tied to a Node ABI and recommend a test that exposes an incompatible Node major; N-API makes that low risk (UNVERIFIED for this module in practice).
- The source tarball problem: the package lives on **GitHub Packages (private npm registry)**, not registry.npmjs.org. `url` would be `https://npm.pkg.github.com/@andremmfaria/alexactl/-/...tgz` or a release asset, both needing authentication.
- Private downloads: Homebrew's FAQ ("How do I authenticate private Git source downloads?") says built-in handling covers **Git** clones over HTTPS with the `gh` token, and `HOMEBREW_GITHUB_API_TOKEN` can override the token; **"Automatic retrieval is not used for custom download strategies or other hosts."** I could not find a built-in private release asset strategy in the current `Library/Homebrew/download_strategy/` directory (the old `GitHubPrivateRepositoryReleaseDownloadStrategy` did not appear; UNVERIFIED that it is gone, but it was not in the listing). Practical routes for a private repo, in order of simplicity:
  1. Formula with `url "https://github.com/andremmfaria/alexactl.git", tag: "0.2.1", revision: "<sha>"` and Git download (uses the `gh` helper token handoff), then `npm install` from the checkout with `tsc` build: needs `depends_on "node"` and a build step, drops the "prebuilt" benefit but works with tokens. The repo is now public (verified with `gh` on 2026-12-01), so this route may no longer need a token; UNVERIFIED.
  2. A custom download strategy in the tap (`using: PrivateReleaseStrategy`) that adds `Authorization: Bearer $HOMEBREW_GITHUB_API_TOKEN` and `Accept: application/octet-stream` to the asset API URL (the API call pattern is already in docs/install.md). Each tap user needs a read token in the environment. Custom code runs in the tap, which now requires trust anyway.
  3. Make the repo, or only the tap plus a public release repo, public.
- Tap repo must be readable by users: if the **tap** repo is private, `brew tap` needs git credentials (Homebrew docs link: "Publish internal tools through private taps" with `gh` or SSH). That is fine for the maintainer alone.
- Updates: a workflow in the main repo (or the tap) that, on release, recomputes the sha256 and edits `Formula/alexactl.rb`, then pushes to the tap with a token. Needs a PAT or GitHub App token with write on the tap repo (a user secret).
- Bottles: unnecessary. The formula is pure JS plus prebuilt `.node` files from npm, so there is nothing to compile. `brew test-bot` in the tap is optional.

homebrew-core eligibility (docs/Package-Acceptance-Policy.md and Acceptable-Formulae.md): needs public interest beyond the author: at least 30 forks, 30 watchers or 75 stars, and for a self-submission by the repo owner 90 forks, 90 watchers or 225 stars; a repo under 30 days old is normally not eligible. It must be open source, public and have an unauthenticated source URL. alexactl is unofficial software for the Amazon Alexa account, so **homebrew-core is out**. It would also have to build from source on Homebrew's CI. Do not pursue it unless the project becomes public and popular.

Cask (`brew install --cask`): Homebrew states casks "install prebuilt applications and installers supplied directly by the upstream developer" and apply the quarantine attribute so Gatekeeper checks them. Official casks must pass Gatekeeper (Acceptable-Casks, "Gatekeeper checks"; casks failing it are deprecated and removed). Casks in your own tap are not audited that way, but users get the Gatekeeper prompt for an unsigned `.pkg` or `.app` (Homebrew sets quarantine on cask downloads; `--no-quarantine` was mentioned by a third party source, UNVERIFIED that it is still current). For a CLI, a formula is the better fit; a cask only makes sense once a signed and notarized `.pkg`/`.dmg` exists.

Sources: https://docs.brew.sh files fetched from the Homebrew/brew repo (docs/Language-Specific-Formulae.md, Tap-Trust.md, FAQ.md, Package-Acceptance-Policy.md, Acceptable-Formulae.md, Acceptable-Casks.md, Homebrew-Security-and-Supply-Chain.md, Homebrew-Fleet-Management.md) and `Library/Homebrew/language/node.rb`, `formula.rb`.

### 3.2 .pkg, .dmg, arch

- `.pkg`: `pkgbuild --root stage --identifier io.github.andremmfaria.alexactl --version X --install-location /usr/local/lib/alexactl alexactl-component.pkg`, then `productbuild --package ... alexactl-X-arm64.pkg`. A postinstall script (or a shipped symlink payload) puts `alexactl` on `/usr/local/bin`. A flat component pkg needs root at install; per-user install into `~/Library` via `choices` is possible but fiddly (UNVERIFIED). Both tools exist on the stock macOS runners (Xcode command line tools). `productsign` or `pkgbuild --sign` needs a "Developer ID Installer" certificate (Apple doc). Uninstall: pkg has no uninstaller; document `rm -rf` plus `pkgutil --forget`.
- `.dmg`: `hdiutil create -srcfolder stage -volname alexactl -format UDZO out.dmg` is dependency free. `create-dmg/create-dmg` v1.3.0 (2026-07-02, 2.7k stars, MIT) is a shell script that adds window layout; `sindresorhus/create-dmg` 8.1.0 (2026-03-21, 5.4k stars) is a Node tool that needs a signed `.app` identity to be useful (UNVERIFIED). A dmg for a CLI has nothing to drag into Applications, so the user would copy files by hand. **A dmg is the wrong format for a CLI.** Prefer `.pkg` if a macOS installer is wanted, and `.tar.gz` otherwise.
- Universal2 vs separate: keyring ships separate `darwin-x64` and `darwin-arm64` packages, node ships separate tarballs, and there is no `darwin-universal` keyring package in `optionalDependencies`. A fat binary would require `lipo` on node and the `.node`, and re-signing after (UNVERIFIED but standard). **Build two artifacts, arm64 on `macos-latest` (macOS 26 arm64 per the runner-images README) or `macos-15`, x64 on `macos-15-intel` or `macos-26-intel`.** The runner-images README lists `macos-15-intel`, `macos-26-intel`, `macos-latest-large` for x64; `macos-13` is no longer in the list, so do not use it. Intel runners are likely to be retired during 2027; the doc was not checked for a date (UNVERIFIED). On macOS Apple silicon with Rosetta, the x64 build also runs, so if x64 is dropped later, arm64 users and Rosetta are covered.

### 3.3 Signing, notarization, Gatekeeper

- Apple Developer Program: US$99 per year, individual or organization (https://developer.apple.com/programs/enroll/). Developer ID Application and Developer ID Installer certificates, up to five each, created by the Account Holder (https://developer.apple.com/help/account/certificates/create-developer-id-certificates/). Notarization uses `xcrun notarytool submit ... --wait` with an App Store Connect API key or app-specific password (UNVERIFIED in this session, standard). The hardened runtime is required for notarization (Xcode help page). Stapling works for `.pkg` and `.dmg` (not a bare binary) (UNVERIFIED).
- Gatekeeper and unsigned CLI downloads: Gatekeeper only evaluates files carrying `com.apple.quarantine`, which browsers, mail clients and other apps set; `curl`, `scp`, `git` do not set it, and the user can clear it with `xattr -d com.apple.quarantine`. Sources: a Rust forum answer (single source for the curl point) and two project write-ups (OpenSysML macos-distribution doc, Supabase CLI ADR 0014), which agree. Homebrew applies quarantine only to casks, not formulae, so `brew install` of an unsigned CLI shows no prompt. A tarball downloaded in Safari and unpacked in Finder or `tar` from Terminal: the extracted binary inherits quarantine if the archive utility propagates it (the OpenSysML doc says archive utilities propagate it). So a browser downloaded unsigned tarball is blocked until `xattr -dr com.apple.quarantine <dir>` is run. A `.pkg` downloaded by a browser unsigned shows "cannot be opened because it is from an unidentified developer", with an override via System Settings, Privacy and Security, "Open Anyway" (UNVERIFIED wording on the current macOS).
- Ad-hoc signing, `codesign --force -s - <file>`: gives no identity, does not pass Gatekeeper for quarantined files (OpenSysML doc: "an ad-hoc signature carries no Developer ID and no notarization ticket"). What it buys: Apple silicon will not run unsigned arm64 code, and ad-hoc is sufficient to satisfy that. Supabase ADR 0014 found that a *linker-signed* ad-hoc stub (flags 0x20002) is rejected on macOS 26+ and a full `codesign --force -s -` fixes it, which matters for any binary you modify after the fact (SEA injection, Bun compile). The official node binary is already properly signed, and modifying it (SEA) breaks that signature; `codesign --remove-signature` then `codesign --sign -` is exactly the documented SEA step in the Node docs. This is another reason to avoid SEA and ship node untouched.
- `rcodesign` (apple-platform-rs, 896 stars, pushed 2026-10-17) can sign and notarize from Linux, useful if macOS runner minutes are a concern, UNVERIFIED for this use.

## 4. CI design on GitHub Actions

Runner labels (https://github.com/actions/runner-images README, fetched): `windows-latest` = Windows Server 2025 (VS 2026, x64), `windows-11-arm` for Windows arm64, `macos-latest` = macOS 26 arm64, `macos-15` arm64, `macos-15-intel` and `macos-26-intel` x64, `ubuntu-latest` maps to Ubuntu 26.04 in the runner-images README but the docs.github.com table links it to the Ubuntu 24.04 readme (the two sources disagree, so pin `ubuntu-24.04` explicitly where it matters). Standard runners are free and unlimited for public repositories (docs.github.com runners reference). **For a private repository, minutes are metered and macOS and Windows multipliers apply** (UNVERIFIED in this session; check the billing page before running intel mac and arm Windows on every push).

Proposed new workflow `desktop.yml` (or new jobs in ci.yml's `package` stage) shape:

| Job | Runner | Output |
|---|---|---|
| `bundle-win-x64` | `windows-latest` | `alexactl-<v>-win-x64.zip`, optionally `.msi` or `-setup.exe` |
| `bundle-win-arm64` | `windows-11-arm` | same for arm64 (optional; arm64 Windows is rare, keep behind a flag) |
| `bundle-mac-arm64` | `macos-latest` | `alexactl-<v>-darwin-arm64.tar.gz`, optionally `.pkg` |
| `bundle-mac-x64` | `macos-15-intel` | same for x64 |

Each bundle job: checkout, `setup-node` (to run the build and `npm ci`), `npm ci`, `npm run build`, run `packaging/bundle.sh` (new, bash works on windows-latest since `defaults.run.shell: bash` is already in use), download Node from nodejs.org for the target with the `SHASUMS256.txt` check, assemble, archive, then a **separate clean smoke job** (`needs: bundle-*`, same OS, no `setup-node` so the runner's preinstalled Node is not used, or explicitly remove it from PATH) that downloads the artifact, unpacks or silently installs it, and runs:

```
alexactl --version                      # equals package.json version
alexactl session keygen --out "$RUNNER_TEMP/key"
ALEXACTL_SESSION_KEY_FILE=... alexactl doctor   # exit 1, only "session present" fails (same contract as packaging/smoke.sh)
```

Reuse the doctor contract in packaging/smoke.sh (one `[fail] session present`, exit 1). On Windows the secret backend line differs (`file`), so write a small `packaging/smoke-desktop.sh` instead of reusing smoke.sh (which is deb/rpm and pass specific). Also run `node -e "require('@napi-rs/keyring')"` through the embedded node to prove the prebuild loads. Hosted runners have no unlocked keyring on macOS CI (login keychain may be locked in headless sessions, UNVERIFIED) and no Secret Service on Linux, so keep the doctor test on the key file route and treat a keyring round trip as optional.

Attaching to the release in release.yml: the existing `publish` job downloads `packages-*` with `merge-multiple` and uploads `./*.deb ./*.rpm`. Add `desktop-*` artifact names and a second upload step (or extend the globs) with per-extension count checks, e.g. exactly 4 `.zip`/`.tar.gz` (win x64, win arm64, mac arm64, mac x64) and `sha256sums.txt` rebuilt from every file in the directory (so the single checksum file covers everything). The desktop jobs must `needs: gates` as `package` does and be required by `publish` (`needs: [tag, ci]` becomes the CI workflow call that already contains `package`, since `ci.yml` is the called workflow, so adding the desktop jobs to `ci.yml` makes them gate the release automatically; this is the lowest-diff route).

Private repo constraints (historical: the repository is public as of 2026-12-01, verified with `gh`; OG-LEGAL in `docs/legal.md` still applies to every release):
- Artifacts and release assets of a private repo need authentication to download. `gh release download <tag> -R andremmfaria/alexactl` with a token that can read the repo works (already documented in docs/install.md). Anyone without a read token cannot install, so Scoop, winget and curl one-liners fail.
- `GITHUB_TOKEN` in `publish` already has `contents: write`. No extra secret is needed to upload.
- Cross-repo writes (tap repository) need a PAT or GitHub App token, because `GITHUB_TOKEN` is scoped to the current repo. That is a user-supplied secret.
- Smoke test of the *published* asset in a later job needs `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` and `gh release download`, which works inside the same repo.

Checksums: `sha256sums.txt` already exists; extend it. For Windows, `sha256sum` is available in Git bash on the runner. For a verification story on macOS and Windows, use `shasum -a 256 -c` and `Get-FileHash` in the doc.

Cost control: the `package` job already builds deb and rpm on both arches for every push to any branch (release.yml tags every branch). The new jobs should run only on main and `workflow_call`, or on tags, to save macOS minutes (UNVERIFIED metering multipliers).

## 5. Recommended approach for a solo maintainer with no certificates

### 5.1 Ranked options

| Rank | Option | Effort | Risk | Needs from you |
|---|---|---|---|---|
| 1 | Per-OS archives (win zip, mac tar.gz) with embedded node, built and smoke tested in CI, attached to the release with checksums | 1 to 2 days: `packaging/bundle.sh`, three or four jobs, smoke script, release.yml globs | Low. SmartScreen and Gatekeeper warn only when downloaded in a browser; `gh release download` and `curl` avoid macOS quarantine | nothing |
| 2 | Homebrew tap formula (macOS, Linux) using system `node` | 0.5 to 1 day plus a release-bump workflow | Medium: the source download route is untried now the repo is public; Homebrew 6 tap trust step for users | create repo `andremmfaria/homebrew-alexactl`; PAT or GitHub App token with write on the tap, stored as a secret in this repo |
| 3 | Windows Inno Setup EXE, per-user, no admin, unsigned | 1 day | Medium: SmartScreen warning, Defender false positives possible | nothing (Inno is free) |
| 3b | Windows MSI via WiX 7 | 2 to 3 days | Medium: OSMF EULA step, XML complexity, PATH/upgrade edge cases | accept the OSMF EULA (free under US$10k revenue) |
| 4 | Scoop bucket with the win zip | 0.5 day | Not tried; the repo is public (verified 2026-12-01), OG-LEGAL applies | create `scoop-alexactl` repo |
| 5 | winget manifest | 0.5 day plus review wait | Not tried; the repo is public (verified 2026-12-01), OG-LEGAL applies, SmartScreen if unsigned | public release URLs; a PR to microsoft/winget-pkgs from your account |
| 6 | macOS `.pkg` unsigned | 1 day | High friction: Gatekeeper "unidentified developer" blocks a browser-downloaded pkg | none to build, Apple Developer ID Installer to be good |
| 7 | macOS `.dmg` | 0.5 day | Wrong format for a CLI | skip |
| 8 | Single-file exe (yao-pkg SEA) | 2 days | Medium: tool churn, native extraction cache | skip until needed |

### 5.2 Build order

1. Bundler script and per-OS archives plus clean-job smoke test (win-x64, mac-arm64 first; add mac-x64 and win-arm64 after).
2. Release.yml upload step, count checks and extended `sha256sums.txt`.
3. Homebrew tap and a bump workflow.
4. Windows installer (Inno first; WiX only if an MSI is required for managed environments).
5. Public-only channels (Scoop, winget) after a decision on visibility.
6. Signed pkg/MSI only after you acquire certificates.

### 5.3 What needs secrets or accounts from the user

| Item | Why | Where it lands |
|---|---|---|
| New GitHub repo `homebrew-alexactl` (private is fine for the maintainer, public to share) | Homebrew tap | account action by the user |
| Token for tap pushes (fine-grained PAT with contents write on the tap, or GitHub App) | release workflow updates the formula in another repo | Actions secret, e.g. `TAP_GITHUB_TOKEN` |
| Read token for formula downloads on each user's Mac | private release assets or npm.pkg.github.com | user's env, `HOMEBREW_GITHUB_API_TOKEN` or `gh auth login` |
| Apple Developer Program membership (US$99 per year) | Developer ID Application and Installer certs, notarization | Secrets: `.p12` certificates, p12 password, notary API key or Apple ID app-specific password, team id. Not needed for steps 1 to 5 |
| Windows signing: Azure subscription with an Artifact Signing account (US$9.99 per month Basic; individuals only in US or Canada, organizations in more regions) or an OV cert with cloud HSM | Authenticode | Secrets: Entra tenant, client id, secret (or OIDC federated credential, UNVERIFIED), endpoint, account and profile names. Not needed for steps 1 to 5 |
| `scoop-alexactl` repo and, for winget, a public release location | optional Windows channels | account actions |
| Decision on repo visibility | gates Scoop, winget, homebrew-core, anonymous downloads | the user |
| WiX OSMF EULA acceptance (only if WiX is chosen) | `-acceptEula wix7` | a flag in the workflow, a legal decision for the user |

### 5.4 Other practical notes

- Keep the secret backend default off `pass` on desktop. Ship no `/etc`-style `config.json` on Windows and macOS; the default `auto` selection (keyring then file) is the intended behaviour (src/session/selectStore.ts). The Homebrew formula on macOS should also not set `pass`.
- Doctor and keyring: on Windows the installed `alexactl` runs under the user's session, so Credential Manager works; the 2560 byte credential limit discussed in docs/research/cross-platform.md is avoided because only the 32 byte key is stored.
- Antivirus: the keyring `.node` may be quarantined on some Windows systems (already noted in docs/install.md). The bundle should not hide the `.node` file inside an archive format that extracts at run time (another point against pkg/SEA on Windows).
- Uninstall behaviour to document: remove the app dir and PATH entry; leave `%LOCALAPPDATA%\alexactl`, `session.enc` and the keyring entry (same text as docs/install.md "Uninstall").
- A real-world precedent for unsigned plus ad-hoc first, Developer ID later: Supabase CLI ADR 0014 (github.com/supabase/cli, docs/adr/0014-macos-code-signing-and-notarization.md), which also records that Homebrew, npm and Scoop fetch without quarantine so they work unsigned.

## Confidence assessment

- High confidence (primary source, fetched this session): Node SEA limits on v22/v24/main docs; yao-pkg and vercel/pkg states, caxa archived, nexe release state; Bun native addon embedding docs; keyring prebuild packages and loader behaviour; WiX versions, OSMF terms and EULA flag; Azure Artifact Signing pricing and geographic limits; Apple Developer Program fee and Developer ID cert facts; winget policy and manifest rules; Homebrew `std_npm_args` behaviour, tap trust, core notability thresholds, private download FAQ; runner label list; Node dist file availability and sizes; repo facts.
- Medium confidence (one source or consistent secondary): curl and Gatekeeper quarantine behaviour (Rust forum, OpenSysML doc, Supabase ADR agree, no Apple primary page fetched); ad-hoc signing semantics on macOS 26; archive utilities propagating quarantine.
- Could not verify: see the list below.

## Unverified list

1. Final size of the assembled app tree (no `node_modules` installed in the worktree).
2. OpenJS Foundation signing of the official macOS and Windows node binaries.
3. WiX element details for PATH (`Environment`), per-user MSI scope and `MajorUpgrade`, the `msiexec /qn` silent flags and UAC behaviour (background knowledge, not fetched).
4. That windows-latest has the .NET SDK needed by `dotnet tool install wix` 7.0.1.
5. NSIS maintenance state (GitHub org lookup returned 404); Inno and NSIS switches beyond the winget table.
6. SmartScreen behaviour details (zip vs exe, Mark of the Web through winget/Scoop), OV and EV certificate prices, whether EV still gives instant reputation.
7. Whether Scoop supports authenticated private URLs and how; whether winget validation can ever fetch an authenticated URL.
8. Whether the old Homebrew private release download strategy is truly gone, and whether `brew install --cask --no-quarantine` is still current.
9. `notarytool` flow, stapling support per artifact type, and the `.pkg` per-user install options.
10. `rcodesign` suitability for notarizing from Linux.
11. Metering multipliers and quotas for macOS and Windows minutes in private repos; retirement date for intel macOS runners.
12. Whether keyring tests can round trip on hosted macOS and Windows runners (headless login keychain state).
13. Whether artifact attestations are available for private repos on the user's plan.
14. Whether the `@napi-rs/keyring` darwin binaries are signed and notarized as claimed in docs/research/cross-platform.md.
15. User's country for Artifact Signing eligibility (individual only in US or Canada); not known to me.

## Sources

- https://nodejs.org/api/single-executable-applications.html : SEA limits, native addon recipe, platform support (v26.13.1 text).
- https://raw.githubusercontent.com/nodejs/node/v22.x-staging/doc/api/single-executable-applications.md and v24.x-staging : CJS only main script, macOS arm64 only CI on those lines.
- https://nodejs.org/dist/index.json and https://nodejs.org/dist/v22.23.5/ : Node versions, archive names, sizes.
- https://github.com/yao-pkg/pkg ; https://yao-pkg.github.io/pkg/guide/sea-vs-standard ; /guide/native-addons ; /guide/esm : pkg state, modes, native addon extraction, ESM.
- GitHub REST API and npm registry (repos `vercel/pkg`, `yao-pkg/pkg`, `nexe/nexe`, `leafac/caxa`, `oven-sh/bun`, `wixtoolset/wix`, `jrsoftware/issrc`, `Azure/artifact-signing-action`, `microsoft/winget-create`, `microsoft/winget-pkgs`, `ScoopInstaller/Scoop`, `create-dmg/create-dmg`, `sindresorhus/create-dmg`, `Brooooooklyn/keyring-node`, `indygreg/apple-platform-rs`): versions, dates, stars, archived flags.
- https://bun.com/docs/compiler/executables ; https://bun.com/docs/runtime/node-api : Bun compile and N-API.
- npm tarball `@napi-rs/keyring@2.1.2` (index.js loader, optionalDependencies); https://github.com/Brooooooklyn/keyring-node .
- https://docs.firegiant.com/wix/osmf/ ; https://docs.firegiant.com/wix/whatsnew/releasenotes/ : WiX OSMF, v7 changes.
- https://learn.microsoft.com/en-us/azure/artifact-signing/overview ; /quickstart ; /how-to-change-sku ; https://azure.microsoft.com/en-us/products/artifact-signing ; https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options : signing service, pricing, geography.
- https://github.com/microsoft/winget-pkgs/blob/master/doc/Policies.md ; https://learn.microsoft.com/en-us/windows/package-manager/package/manifest ; https://github.com/microsoft/winget-cli/blob/master/doc/windows/package-manager/package/winget-validation.md ; winget-pkgs schema 1.28.0 installer.md : winget rules.
- https://github.com/Homebrew/brew/tree/HEAD/docs : Language-Specific-Formulae.md, Tap-Trust.md, FAQ.md, Package-Acceptance-Policy.md, Acceptable-Formulae.md, Acceptable-Casks.md, Homebrew-Security-and-Supply-Chain.md, Homebrew-Fleet-Management.md, How-to-Create-and-Maintain-a-Tap.md; plus Library/Homebrew/language/node.rb and formula.rb.
- https://developer.apple.com/programs/ ; /programs/enroll/ ; https://developer.apple.com/help/account/certificates/create-developer-id-certificates/ ; https://help.apple.com/xcode/mac/current/en.lproj/dev033e997ca.html : Apple fee, Developer ID, notarization overview.
- https://users.rust-lang.org/t/distributing-cli-apps-on-macos/70223/5 ; https://github.com/Open-MBEE/OpenSysML/blob/main/docs/project/macos-distribution.md ; https://github.com/supabase/cli/blob/develop/docs/adr/0014-macos-code-signing-and-notarization.md : quarantine and ad-hoc signing behaviour (secondary).
- https://github.com/actions/runner-images ; https://docs.github.com/en/actions/reference/runners/github-hosted-runners : runner labels and free-for-public note.
- Repo files: package.json, packaging/*, .github/workflows/ci.yml and release.yml, docs/install.md, docs/research/cross-platform.md, src/utils/paths.ts, src/session/keyProvider.ts, src/session/selectStore.ts, package-lock.json.
