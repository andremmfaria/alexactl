# alexactl documentation

alexactl is an unofficial TypeScript command-line tool for an Amazon Alexa account. These docs describe the code as built on branch `ts-rewrite`. Where an older decision record disagrees with the code, the code and these pages win, and the record carries a short status note.

## Start here

| Page | Read it when |
|---|---|
| [install.md](install.md) | You want to install alexactl from GitHub Packages or build it from source, choose where the session key lives (OS keyring or key file), optionally set up legacy `pass`, and know the requirements. It runs on Windows, macOS and Linux. |
| [login.md](login.md) | You want to log in, understand the region and refresh behaviour, or fix a login problem. |
| [usage.md](usage.md) | You want to run a command, set config, or understand `--yes`, `--confirm`, snapshots, the audit log and exit codes. |
| [safety.md](safety.md) | You want to know what can go wrong, which commands are experimental, and the order to test them on a real account. |
| [architecture.md](architecture.md) | You want the layers, the `AlexaGateway` facade, the decorator order, errors, the login and session flow, and how a write travels. |
| [development.md](development.md) | You want to build, test, lint, or add a gateway operation or an adapter. |
| [releasing.md](releasing.md) | You want to know how CI, tagging and publishing to GitHub Packages work, or how to cut a release. |
| [todo.md](todo.md) | You want to know what is done and what remains, in order. |

## Inputs kept as history

These were written before the code and stay as the record of why things are shaped this way. They describe plans, not the final state, so check the code when a detail matters.

| File | What it is |
|---|---|
| [decisions/architecture.md](decisions/architecture.md) | ADR 0001, the architecture plan for the rewrite. Has a status note listing where the build differs. |
| [decisions/fix-review-safety.md](decisions/fix-review-safety.md) | Safety review of the nine proposed fixes. Source of the live test order in safety.md. |
| [decisions/fix-review-correctness.md](decisions/fix-review-correctness.md) | Correctness review of the same fixes against alexa-remote2 8.1.1 and the cited projects. |
| [decisions/fix-review-maintainability.md](decisions/fix-review-maintainability.md) | Maintainability review: the seam, fixtures, and the doctor canary. |
| [research/alexa-api-fixes.md](research/alexa-api-fixes.md) | Research notes on the Alexa endpoints and fixes. Single-source claims, none run from this repo. |
| [research/patterns-and-libs.md](research/patterns-and-libs.md) | Research notes on patterns and libraries. |
| [research/cross-platform.md](research/cross-platform.md) | Research notes on native Windows and macOS support. |

## Plans

Plans describe work that is not built yet. Check [todo.md](todo.md) for status.

| File | What it is |
|---|---|
| [plans/cross-platform.md](plans/cross-platform.md) | Plan for native Windows and macOS support, in phases 0 to 5. |
| [plans/cross-platform-review-design.md](plans/cross-platform-review-design.md) | Design and security review of the cross-platform plan. |
| [plans/cross-platform-review-exec.md](plans/cross-platform-review-exec.md) | Executability, testing and CI review of the cross-platform plan. |

## Status in one paragraph

Everything reads and writes through one gateway with write safety enforced in one place, and 263 tests pass offline. No request has ever been sent to a live Amazon account from this code. The reads (`getDevices`, `getSmarthomeDevicesV2`, `getAutomationRoutines`, notifications) go through alexa-remote2 methods that other projects use daily. The seven experimental commands use request shapes copied from other projects and are unverified until recorded live. Every fixture under `src/gateway/wire/__fixtures__/` is hand-written and UNVERIFIED.
