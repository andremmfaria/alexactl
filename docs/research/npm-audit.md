# npm audit triage

Date: 2026-11-30. Source: `npm audit` and `npm audit --omit=dev` on 0.2.3 (lockfile as committed, branch `wv/hardening`). No dependency was changed. No Amazon endpoint was called.

## Result

`npm audit` reports 21 vulnerable package entries (3 low, 18 moderate). They come from only 3 distinct advisories, and none is reachable at runtime in a way that matters.

| Group | Entries | Severity | Runtime or dev | Reachable |
| --- | --- | --- | --- | --- |
| `cookie` < 0.7.0 (GHSA-pxg6-pf52-xh8x), plus the packages that depend on it: `alexa-cookie2`, `alexa-remote2` | 3 | low | runtime (`npm audit --omit=dev` lists exactly these 3) | No, see below |
| `glob` 9.0.0 to 14.0.1 (GHSA-3g3m-2fjr-6pw4), under `@jest/reporters` and `test-exclude` | 1 | moderate | dev only | No (test tooling) |
| `minimatch` 7.0.0 to 11.0.0 (GHSA-g3hv-75wg-m249), under the same glob copies | 1 | moderate | dev only | No (test tooling) |
| Jest 30 packages that depend on those two: `jest`, `jest-cli`, `jest-config`, `jest-circus`, `jest-runner`, `jest-runtime`, `jest-snapshot`, `jest-resolve-dependencies`, `@jest/core`, `@jest/reporters`, `@jest/transform`, `@jest/expect`, `@jest/globals`, `babel-jest`, `babel-plugin-istanbul`, `test-exclude` | 16 | moderate | dev only | No (test tooling) |

## Runtime: cookie (low)

The advisory is about `cookie.serialize` accepting a name, path or domain with out of bounds characters, so it matters when an application builds a `Set-Cookie` header from untrusted input. `alexa-cookie2@5.0.6` pins `cookie@0.6.0` and uses only `cookieTools.parse` (in `alexa-cookie.js` and `lib/proxy.js`), on cookie strings it reads from Amazon responses and from the local login proxy request. It never serializes. Its `express@4.22.3` already uses `cookie@0.7.2`, which is fixed. So the vulnerable code path is not called. The login proxy is also loopback only by default, and `--lan` is an explicit opt in.

## Dev only: glob and minimatch

Both come in through Jest 30's coverage and reporting helpers (`@jest/reporters`, `test-exclude`). They process the repository's own file names during `npm test`. They are not in `dependencies`, are not bundled into `dist/` and are not in the deb, rpm or npm package. The ESLint and typescript-eslint copy of minimatch is 11.0.9 and is not flagged. The glob advisory needs an attacker controlled `AbortSignal` and pattern, and the minimatch one needs an attacker controlled pattern, and neither exists in a local test run.

## Why nothing was changed

The only fix `npm audit fix` offers is `--force`, and it is a downgrade: `alexa-cookie2@1.0.3` (the current line is 5.x, so this goes four major versions backwards) and `jest@29.7.0` (the project is on Jest 30 with ESM). There is no clean, non breaking fix, so the lockfile is untouched.

## Follow up

- Re-run `npm audit` after each `alexa-cookie2` and Jest upgrade. A new `alexa-cookie2` that depends on `cookie@>=0.7.0` clears the 3 runtime entries, and a Jest release that moves to patched `glob` and `minimatch` clears the 18 dev entries. Watching alexa-cookie2 is already a todo item.
- If a stricter policy is wanted, add `npm audit --omit=dev --audit-level=moderate` to CI. It passes today (only low severity is reported) and would flag any new runtime issue without the dev noise.
