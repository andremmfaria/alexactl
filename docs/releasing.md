# Releasing

alexactl is published as `@andremmfaria/alexactl` to GitHub Packages (`https://npm.pkg.github.com`). Two workflows live in `.github/workflows/`. Neither has been run yet: they were written and syntax checked offline, so the first push to GitHub is also their first test.

## CI (`ci.yml`)

Runs on every push and pull request, on Node 22 and Node 24: `npm ci`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run build`, then `node dist/index.js --version` as a smoke test. `npm test` does not typecheck, which is why typecheck is its own step. Permissions are `contents: read`. A newer push to the same ref cancels the older run.

## Release (`release.yml`)

Runs on a push to any branch. It has two jobs.

### Tag job (every branch)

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

Runs after the tag job and only when the ref is `refs/heads/main`. Branches other than `main` publish nothing and create no GitHub Release. Steps:

1. `npm ci` on Node 24 with the registry and scope set by `actions/setup-node`.
2. `npm view @andremmfaria/alexactl@<version>`. If the version is already published, the publish step is skipped.
3. `npm publish` with `GITHUB_TOKEN` as `NODE_AUTH_TOKEN`. `prepublishOnly` runs typecheck, lint, test and build first, so a red gate blocks the upload. Permissions are `packages: write` and `contents: write`.
4. `gh release create <tag> --verify-tag --generate-notes`, unless a release for that tag already exists.

If `npm view` fails for a reason other than "not found" (for example a network error), the job treats the version as unpublished and `npm publish` then fails loudly with a conflict if it was in fact published. Nothing is overwritten either way, because GitHub Packages does not allow republishing a version.

## Cutting a release

1. Bump `version` in `package.json` and `VERSION` in `src/utils/types.ts` together, and the root entries of `package-lock.json` (`npm install --package-lock-only` does that).
2. Commit and merge to `main`.
3. The release workflow tags `<version>`, publishes, and creates the Release.

## Installing a published build

GitHub Packages needs an `.npmrc` line that maps the scope to its registry, and a token with `read:packages` for installs even of public packages.

```
@andremmfaria:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

Then `npm install -g @andremmfaria/alexactl`.

## Local checks before pushing

```
npm run build
node dist/index.js --version
npm pack --dry-run
```

`npm pack --dry-run` lists what the tarball would contain: `dist/`, `README.md`, `docs/*.md` and `package.json`. Tests, fixtures and `src/` are not shipped.

## Not verified

- No workflow has run on GitHub. Action versions (`actions/checkout@v5`, `actions/setup-node@v5`) are pinned to a major and were not checked against the current releases from here.
- The default branch is assumed to be `main`. Publishing is wired to that name.
- The repository must allow Actions to write contents and packages (Settings, Actions, General, Workflow permissions), and the package must be linkable to the repository, or the first publish can be denied.
