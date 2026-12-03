# alexactl project docs

alexactl is an unofficial TypeScript command-line tool for an Amazon Alexa account. This directory holds the project management docs and the reference pages, laid out as described in the project-docs-workflow. The reference pages describe the code as built (version 0.3.0); where an archived record disagrees with the code, the code and the reference pages win. [MOVE-MAP.md](archive/MOVE-MAP.md) translates the old `docs/` paths used by archived text.

## Reference

| Page | Read it when |
|---|---|
| [reference/ops/install.md](reference/ops/install.md) | You want to install alexactl from GitHub Packages or build it from source, choose where the session key lives, and know the requirements. |
| [reference/ops/login.md](reference/ops/login.md) | You want to log in, understand the region and refresh behaviour, or fix a login problem. |
| [reference/ops/usage.md](reference/ops/usage.md) | You want to run a command, set config, or understand `--yes`, `--confirm`, snapshots, the audit log and exit codes. |
| [reference/ops/safety.md](reference/ops/safety.md) | You want to know what can go wrong, which commands are experimental, and the order to test them on a real account. |
| [reference/ops/releasing.md](reference/ops/releasing.md) | You want to know how CI, tagging and publishing to GitHub Packages work, or how to cut a release. |
| [reference/architecture/architecture.md](reference/architecture/architecture.md) | You want the layers, the `AlexaGateway` facade, the decorator order, errors, the login and session flow, and how a write travels. |
| [reference/dev/development.md](reference/dev/development.md) | You want to build, test, lint, or add a gateway operation or an adapter. |

## Project

| Path | What it is |
|---|---|
| [todo.md](todo.md) | Open work only: Now, Next, Waiting on owner, Parked. |
| [ledger.md](ledger.md) | What exists and whether it is proven live. |
| [decisions.md](decisions.md) | Lasting decisions D-001 to D-028. |
| [archive/todo-legacy-2026-12-03.md](archive/todo-legacy-2026-12-03.md) | The old changelog style todo, frozen. |
| [plans/P-001-alexa-client/](plans/P-001-alexa-client/implementation.md) | The generated Alexa client plan: `implementation.md` (the original plan file, untouched) and `review-notes/review-1.md` to `review-3.md`. `plan.md` and `remaining-tasks.md` hold the live plan and task list. [plans/P-002-misc-open-work/](plans/P-002-misc-open-work/plan.md) holds the open work outside the library. |
| [handovers/INDEX.md](handovers/INDEX.md) | One line per session handover. |
| [incidents/](incidents/) | Incident records: I-001 CI red on the skeleton branch. |
| [templates/](templates/) | Templates for research, plans, todo, ledger, handovers, incidents and decisions. |

## Research

| File | Topic |
|---|---|
| [R-001](research/R-001-cross-platform.md) | Native Windows and macOS support. |
| [R-002](research/R-002-alexa-api-fixes.md) | Alexa endpoints and fixes. Single-source claims, none run from this repo. |
| [R-003](research/R-003-patterns-and-libs.md) | Patterns and libraries. |
| [R-004](research/R-004-npm-audit.md) | npm audit findings. |
| [R-005](research/R-005-routine-recordings.md) | Routine recordings. |
| [R-006](research/R-006-desktop-packaging.md) | Desktop packaging. |
| [R-007](research/R-007-room-data.md) | Room data. |
| [R-008](research/R-008-alexa-api-sources.md) | Sources for the Alexa app API. |
| [R-009](research/R-009-alexa-apk-provenance.md) | Provenance of the Alexa APK. |
| [R-010](research/R-010-alexa-app-api-spec.md) | Alexa app API spec. |
| [R-011](research/R-011-alexa-app-rest-callsites.md) | Alexa app REST call sites. |
| [R-012](research/R-012-legal.md) | Legal position and the OG-LEGAL gate. |

## Archive

| Path | What it is |
|---|---|
| [archive/plans/](archive/plans/) | The cross-platform plan, its two reviews, and the app-spec adoption plan. Written before the work, so check the code for the final state. |
| [archive/decisions-legacy/](archive/decisions-legacy/) | ADR 0001, the three fix reviews and the routine read fields note. History, not edited. |
| [archive/MOVE-MAP.md](archive/MOVE-MAP.md) | Old path to new path table for this migration. |
