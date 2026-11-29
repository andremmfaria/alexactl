# alexactl

An unofficial command-line tool for managing an Amazon Alexa account: Echo and smart home device inventory, groups, automation routines, and per-device settings (volume, Do Not Disturb, speak/announce, alarms and timers).

It is built on `alexa-remote2` and `alexa-cookie2`, the same unofficial libraries used by Home Assistant's `alexa_media_player` integration. There is no official Amazon API for most of this, and this tool has never been run against a live Amazon account; see Risks below before using it.

## Install

The package is published to GitHub Packages as `@andremmfaria/alexactl`. GitHub Packages needs the scope mapped to its registry and a token with `read:packages`, so add this to your `~/.npmrc`:

```
@andremmfaria:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=<your GitHub token>
```

Then install it:

```
npm install -g @andremmfaria/alexactl
```

Requirements: Node 22.18 or newer, and the `pass` password manager (`pass` CLI backed by GPG) on your PATH. The captured session is stored there and nowhere else.

To run from a clone instead, run `npm install` and `npm run build`, then `node dist/index.js <command>`. Rebuild after any source change.

## Quick start

```
alexactl doctor
alexactl login
alexactl inventory
alexactl inventory stale
alexactl rename-device G090LF0000000000 "Living Room Echo"
alexactl rename-device G090LF0000000000 "Living Room Echo" --yes
```

`login` starts a local proxy and prints a URL; sign in to Amazon in a browser there. Every command is read-only until you pass `--yes`: without it you get a dry run that shows what would happen. Deletes also need `--confirm <id>`. Add `--json` before the subcommand for machine-readable output.

## Documentation

- [docs/README.md](docs/README.md): index of the docs and a status summary.
- [docs/usage.md](docs/usage.md): every command, flags, config, exit codes and worked examples.
- [docs/architecture.md](docs/architecture.md): layers, the gateway, decorators, errors and the write path.
- [docs/safety.md](docs/safety.md): what can go wrong, experimental commands and the order to test them.
- [docs/development.md](docs/development.md): build, test, lint, and adding operations or adapters.
- [docs/releasing.md](docs/releasing.md): CI, tagging, and publishing to GitHub Packages.
- [docs/todo.md](docs/todo.md): what is done and what remains.

## Login

`alexactl` never asks for, sees, or stores your Amazon email, password, or one-time passcode. Instead:

1. Run `alexactl login`.
2. It starts a local HTTP proxy (default port 3350) and prints an exact URL, such as `http://192.168.50.253:3350/`, built from a LAN-reachable address on the machine running alexactl.
3. Open that URL in a browser on the same network and sign in to Amazon normally, including any 2FA Amazon asks for.
4. Amazon redirects back through the proxy. `alexactl` captures the resulting session (cookie, CSRF token, refresh token) and stores it as JSON in the `pass` entry `alexactl/session` (configurable via `passEntryName` in the config file).
5. The proxy shuts down once the session is captured.

The session records the Amazon region it was captured for; alexactl refuses to use it under a different `--region` (older sessions without a recorded region still work and log a warning until you log in again).

Run `alexactl login check` at any time to see whether a session is stored and when it was captured, without ever printing the session's contents. It exits non-zero and prints "Run \"alexactl login\"" when no session exists yet.

If Amazon shows a CAPTCHA during the proxy flow, alexactl will not attempt to solve or bypass it; it surfaces an error and asks you to retry later or sign in through the official Alexa app first.

## Usage

All commands are read-only by default. Any command that changes Alexa account state requires `--yes` to actually apply; without it, the command prints what it would have done (a dry run). A dry run makes no Alexa write and does not rewrite the stored session, but it still connects to Amazon to read. Deleting something (`delete-smarthome-device`, `groups delete`, `routines delete`, `settings alarms-timers delete`) additionally always requires `--yes` and `--confirm <id>`, where the value is the exact id of the target you are deleting (for example `groups delete <id> --yes --confirm <id>`). Without both, nothing is sent and the output says which is missing. `--dry-run` always wins.

Before any delete applies (`--yes` given), alexactl writes a JSON snapshot of the target, plus its group memberships or routine definition where relevant, to `snapshots/` under the config directory (mode 0600) and prints its path on stderr. If the snapshot cannot be written or the target cannot be found, nothing is deleted. A snapshot is a record, not an automatic restore point. Editing a routine and changing a group's members are snapshotted the same way.

Every applied write (and every write whose verification failed or whose outcome is unknown) is appended to `audit.jsonl` under the config directory, mode 0600, one JSON object per line. Entries hold the time, the operation, target ids, names and an outcome (`applied`, `verification_failed` or `error`); they never hold session data, spoken text or routine bodies. Dry runs and refused writes are not logged. The file is only ever appended to.

Pass `--json` (global flag, before the subcommand) for machine-readable output.

Examples:

```
alexactl inventory
alexactl inventory --json
alexactl inventory stale
alexactl doctor
alexactl doctor --online
alexactl rename-device G090LF... "Living Room Echo" --yes
alexactl groups list
alexactl delete-smarthome-device amzn1.alexa.endpoint.<id> --yes --confirm amzn1.alexa.endpoint.<id>
alexactl groups create Office amzn1.alexa.endpoint.<id1>,amzn1.alexa.endpoint.<id2> --yes
alexactl groups set-members <groupId> amzn1.alexa.endpoint.<id> --yes
alexactl groups set-members <groupId> amzn1.alexa.endpoint.<id> --operation remove --yes
alexactl groups delete <groupId> --yes --confirm <groupId>
alexactl routines list
alexactl routines export my-routines.json --yes
alexactl routines import my-routines.json --routine "Good Morning" --yes
alexactl routines delete <routineId> --yes --confirm <routineId>
alexactl routines trigger "Good Morning" G090LF... --yes
alexactl settings volume G090LF... 40 --yes
alexactl settings dnd G090LF... on --yes
alexactl settings speak G090LF... "Dinner is ready" --yes
alexactl settings alarms-timers list
alexactl settings alarms-timers create G090LF... Alarm "Wake up" 1735689600000 --yes
```

`routines export` writes an `alexactl-routines-export` version 2 document in alexactl's own format (name, status, triggers with decoded payloads, and a node tree of actions), not Amazon's raw shape. `importable` is `true` because the conversion to Amazon's write shape is covered by offline round trip tests; that proves the format is self consistent, not that Amazon accepts it. A routine the converter cannot write back faithfully (an unknown node type, or fields it would drop) is listed with `convertible: false` and a reason, and import refuses it. The file is not a backup: an imported routine gets a new id and is created `DISABLED`. `routines import` and `routines edit` accept only this format.

`alexactl inventory stale` is a read-only report of duplicate and possibly stale smart home devices, each row with its reasons and a confidence; it is a heuristic, never a deletion list. `alexactl doctor` checks config, `pass`, the session (age and region) and the Node version offline; `--online` additionally runs read-only probes (inventory, groups, routines) that validate Amazon's responses against the expected schemas and report drift.

Region defaults to `amazon.co.uk`. Override per-invocation with `--region amazon.com` or `--region amazon.ie`, or persist it in `~/.config/alexactl/config.json` (override the directory with `ALEXACTL_CONFIG_DIR`).

## EXPERIMENTAL commands

`alexa-remote2` exposes real, tested methods for device inventory, renaming, listing and executing routines, listing groups, volume/DND/speak/announce, and alarms/timers/reminders. Those commands are considered stable for this tool.

These commands write to Amazon through request shapes taken from other projects' source code. They have only ever been run against an offline simulator and are **not confirmed against a live Amazon account**; they may fail, do nothing, or behave unexpectedly. Each prints an `EXPERIMENTAL` line on stderr when it runs, and `alexactl doctor` lists them:

- `delete-smarthome-device <endpointId>`: GraphQL `forgetEndpoint` with the endpoint id that `inventory` prints (not the applianceId). Echo devices and Amazon registered endpoints are refused. There is no fallback to the phoenix REST delete.
- `groups create`, `groups set-members`, `groups delete`: GraphQL `createDeviceGroup`, `updateDeviceGroup`, `deleteDeviceGroup` on `/nexus/v1/graphql`. Members are endpoint ids sent as real arrays. `set-members` adds by default; `--operation remove` removes; ADD and REMOVE go one id per call. `--operation replace` exists only on request and is refused if it would drop a current member (Echo members in a room included) unless `--allow-removal` is given.
- `routines import`, `routines edit`, `routines delete`: `POST`, `PUT` and `DELETE` on `/api/behaviors/automations` with the `Routines-Version` header and a body converted from the alexactl export format, each action normalized through `/api/behaviors/operation/validate`. Import creates the routine `DISABLED`, refuses a name that already exists (`--allow-duplicate`) and refuses actions that look like they touch locks, doors or security (`--allow-sensitive`). A create is never retried, because a lost answer after a successful write would duplicate the routine.

For all of them, an HTTP 200 is not treated as success: a GraphQL `errors` list or a validation failure text in a 200 is an error, and the result is checked by re-reading the account (once at once and once after a delay). If the re-read disagrees, the command fails with `VERIFICATION_FAILED` instead of reporting the change as applied. Every one prints the exact requests it would send before you pass `--yes`. Try them on a secondary account first, and check the result with `inventory`, `groups list` or `routines list`.

## Risks

This tool talks to Amazon's private, undocumented Alexa web API, not an official, supported API. Amazon can change or block it at any time, and in August 2026 Amazon introduced new Agent Terms covering automated/agentic access to its services; review those terms for your account before running this against a household's primary account.

Because of that, and because this stores a live session cookie capable of acting as you on Alexa:

- Use a secondary household account dedicated to automation, not your primary Amazon account, so a mistake or a revoked session does not affect the account you actually shop or stream with.
- Never type or paste your Amazon password or a one-time passcode into this tool, into any prompt that claims to be collecting it on this tool's behalf, or into chat with an AI agent operating this tool. The login flow only ever needs a browser you control.
- The captured session lives only in the `pass` entry `alexactl/session` (GPG-encrypted). Treat that entry like a password: nothing in this codebase logs, prints, or transmits it elsewhere, and `login check` deliberately only reports presence and capture time, never contents.
- Self-imposed rate limiting (`minRequestIntervalMs`, default 600ms between calls) is courtesy throttling to avoid loading Amazon's servers. It is not an attempt to look like a human, and alexactl is automation.
- The tool self-identifies as an agent. API requests send `alexa-remote2`'s own Alexa app User-Agent string followed by the postfix `Agent/alexactl` (`apiUserAgentPostfix`), and the login flow uses `Agent/alexactl` as its User-Agent (`userAgent`). The base app User-Agent string is built into `alexa-remote2` and cannot be removed, so the requests still present the app's identity as well as the agent token. Whether the login flow behaves differently with the agent User-Agent has not been tested; override `userAgent` in the config if it does not work for you.
- Whether Amazon's Agent Terms apply to this tool's use of the Alexa web API, and whether the agent token makes that use compliant, is unresolved. Compliance is your responsibility as the account owner; nothing here is a statement that using alexactl is permitted.
- This tool makes no attempt to solve CAPTCHAs. If Amazon blocks the login flow, that is a signal to stop and sign in manually through the official app, not to route around it.

## Tests

Run `npm test` (Jest, tests live in `__tests__` directories next to the code). Other scripts: `npm run typecheck`, `npm run lint`, `npm run format`, `npm run build`. Tests use fake gateways and adapters; no network calls, no real Alexa account, and no `pass` interaction are needed to run them.
