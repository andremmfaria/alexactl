# Usage

alexactl manages an Amazon Alexa account from the command line: Echo and smart home inventory, groups, routines, and per-device settings. It uses Amazon's private Alexa web API through alexa-remote2. Read safety.md before running a write against an account you care about.

## Requirements

Node 22.18 or newer and an installed or built copy of alexactl, on Windows 11, macOS or Linux. The session is stored encrypted, with its key in the OS keyring or supplied by you. The `pass` password manager is optional and only for the legacy store. See [install.md](install.md).

## Login

```
alexactl login
alexactl login check
```

`login` starts a local proxy on `127.0.0.1`, prints the URL to open, and stores the session after you sign in to Amazon in a browser. `login --lan` listens on one LAN address instead, so you can sign in from another device, over plain HTTP. `login check` reports whether a session exists without printing it. The full flow, the exact URL rule, region handling, refresh, CAPTCHA behaviour and troubleshooting are in [login.md](login.md).

| Flag | Meaning |
|---|---|
| `--session-file <path>` | Import a complete session from a file instead of running the proxy. See "Login without the proxy" below. |
| `--session-stdin` | Import a complete session from stdin (a hidden prompt on a terminal). Cannot be combined with `--session-file` or `--lan`. |
| `--lan` | Bind and print one LAN IPv4 address (`proxyOwnIp` if set and local, else the first non loopback, non link local address) instead of `127.0.0.1`. Never `0.0.0.0`. Prints a cleartext warning. Needed whenever `proxyOwnIp` is not a loopback address. |

### Login without the proxy

For a machine where the proxy flow cannot run, export the session on one where it works and import it on the other. Full details, the format and the handling rules are in [login.md](login.md).

```
alexactl login
(umask 077; alexactl session export --yes > session.json)
alexactl login --session-file session.json
alexactl login --session-stdin < session.json
shred -u session.json
```

The input is the full JSON written by `session export`: `localCookie`, `refreshToken`, `loginCookie` and `macDms` must all be present, or nothing is stored. A bare cookie string or refresh token cannot work, because alexa-remote2 needs `macDms`, which only the proxy login produces. `--session-file` refuses a file that group or others can read on Linux and macOS. If the session records a region that differs from the active one, nothing is stored and the error says to rerun with `--region <that region>`. The session is a credential: never pass it as an argument, and delete the file after importing.

### Session commands

These work on the session store and key files only. They never call Amazon and never construct a gateway.

| Command | Behavior |
|---|---|
| `session migrate [--overwrite] [--remove-source --confirm <entry>] [--yes]` | Copies the session from the legacy `pass` entry to the encrypted file store. A dry run without `--yes` prints the plan and creates no key and no file. With `--yes` it creates or reads the key first, writes `session.enc`, reads it back and compares it, and leaves the `pass` entry alone. It refuses to replace an existing `session.enc` without `--overwrite`. `--remove-source` then runs `pass rm -f` on the old entry, and is refused unless `--confirm` repeats the exact entry name, even with `--yes`. One way only. On Windows it fails with `There is no pass session to migrate on Windows.` |
| `session export [--yes]` | Prints the stored session as one line of JSON on stdout, for `login --session-file` or `--session-stdin` on another machine. A dry run without `--yes` prints nothing but a description. With `--yes` the session goes to stdout and a credential warning to stderr, so redirect stdout into a private file (`umask 077`). Refuses a session that is missing `localCookie`, `refreshToken`, `loginCookie` or `macDms`, and exits 2 when no session is stored. Never calls Amazon. |
| `session keygen --out <file>` | Writes 32 random bytes as base64 to a new file (mode 0600 on Linux and macOS) for `ALEXACTL_SESSION_KEY_FILE`. `--out` is required. Refuses to overwrite. Prints the path and the variable to set, never the key. Warns on stderr when the file is inside the config directory, because key and ciphertext would then travel together. |

## Global flags

Put these before the subcommand.

| Flag | Meaning |
|---|---|
| `--json` | Machine-readable output on stdout. Notices and warnings stay on stderr. |
| `--wide` | Do not truncate table columns to the terminal width. Tables are only fitted when stdout is a terminal; piped output is never truncated and never coloured. |
| `--region <region>` | `amazon.co.uk` (default), `amazon.ie` or `amazon.com`. Overrides the config file and environment. |
| `-v`, `--verbose` | Log to stderr at info. `-vv` for debug. Without it the level comes from `logLevel` (default `warn`). |
| `-V`, `--version` | Print the version. |

The examples put the global flags before the subcommand. Commander also accepts them after it (`login check --json` was accepted without an unknown option error), but only the form before the subcommand is the documented one.

## Write flags

Every gateway command that changes state accepts `--dry-run` and `--yes`. Delete commands also accept `--confirm <id>`. The local `session` commands are the exception: `session migrate` and `session export` take `--yes` but no `--dry-run` (without `--yes` they are dry runs), and `session keygen` takes neither.

| Situation | Result |
|---|---|
| no `--yes` | Nothing is sent. Prints what it would do, and for adapter-backed writes the exact request. The reason reads `Dry run (pass --yes to apply).` for writes and `Destructive operation requires --yes.` for deletes. |
| `--yes` | The write is applied. |
| `--yes --dry-run` | Dry run. `--dry-run` always wins. |
| delete with `--yes` and no matching `--confirm <id>` | Nothing is sent. `Destructive operation requires --confirm <id>, typing the exact target id.` |
| delete with `--yes --confirm <id>` where the id equals the target | Applied. |

A skipped write exits 0. The output has `"applied": false` and a `reason`. A dry run still connects to Amazon to read, so a command that resolves its target first (for example `devices delete`) refuses a bad id even without `--yes`. It does not rewrite the stored session: the session is saved back only for read-only commands and for writes given `--yes` without `--dry-run`.

The delete commands are `devices delete`, `groups delete`, `routines delete` and `settings alarms-timers delete`. The confirm value is the same id you pass as the argument, for example `groups delete <id> --yes --confirm <id>`.

## Filter expressions

The list commands take `--filter <expression>` (wired up per command in the Commands section). An expression is one or more terms combined with `|` (OR) and `&` (AND). `&` binds tighter than `|`, so `a&b|c` means `(a AND b) OR c`. There is no grouping with parentheses and no negation. Whitespace around a term is ignored, and whitespace inside a term is kept.

| Term | Meaning |
|---|---|
| `field:value` | Case-insensitive substring match on that field. `name:kitchen` matches `Kitchen Echo`. |
| `field:{regex}` | Case-insensitive regular expression (JavaScript syntax, unanchored, so use `^` and `$` to anchor) on that field. One pair of matching single or double quotes inside the braces is stripped, so `type:{'^T.*'}` and `type:{^T.*}` are the same. |
| `value` (no field) | Matches against id, name, type, manufacturer and model. Treated as a regex when it contains any of `\ ^ $ . * + ? ( ) [ ] { }`, otherwise as a case-insensitive substring. `{regex}` with no field is always a regex. |

Fields: `id`, `name`, `type`, `status` (`online`, `offline` or `unknown`), `manufacturer`, `model`, `kind` (`echo`, `smarthome`, or `group` for a group), and `groups` (the names of the groups the device belongs to; a term matches when any one of them matches, so `groups:Bed` matches a device in `Bedroom` and `groups:{^Bed}` one in any group whose name starts with `Bed`; a group is in its own `groups`). There is no `room` field and no `group` field. `type` matches the label shown in the table, so an Alexa app entry matches both `app` and `VOX`. Field names are case-insensitive. A field that a listed item does not have (for example `model` on a routine) never matches. Routines have the fields `id`, `name` and `status`; groups have `id`, `name`, `kind` and `groups`.

A `|` or `&` inside braces belongs to the regex, so `name:{^(kitchen|office)}` is one term. Braces inside a regex may nest if they balance, for example `{a{1,2}}`. A colon in a bare term is read as a field separator; to search text that contains a colon, put it in braces: `{a:b}`.

Examples:

```
alexactl devices list --filter 'type:{^T.*}|amzn1.alexa.endpoint.*'
alexactl devices list --filter 'kind:smarthome&status:offline'
alexactl devices list --filter 'groups:office|name:lamp'
alexactl devices list --filter 'groups:{^Bed}&kind:smarthome'
alexactl groups list --filter 'office'
alexactl routines list --filter 'status:disabled'
```

The first example lists devices whose type starts with `T`, plus any device whose id matches `amzn1.alexa.endpoint.*`. The quotes inside the braces are optional, so `type:{'^T.*'}|amzn1.alexa.endpoint.*` is the same expression.

Errors: an unknown field, an empty term, an unbalanced brace or an invalid regular expression is a usage error (exit 64) with a one line message, never a stack trace. Limits against catastrophic patterns: the whole expression may be at most 1000 characters, a pattern at most 200, and there may be at most 32 terms. Patterns with a nested quantifier such as `(a+)+` and backreferences are refused. Regular expressions are compiled with the case-insensitive flag only; there is no way to pass other flags.

## Commands

IDs: `inventory` prints Echo serials and smart home endpoint ids (`amzn1.alexa.endpoint.*`). Device arguments marked `serial or name` are handed to alexa-remote2, which accepts a serial number or a device name.

### Inventory

| Command | Behavior |
|---|---|
| `inventory [--filter <expression>]` | Prints one aligned table per kind (Echo devices, smart home devices, groups). Echo columns are id, name, type, status and groups (comma separated group names, `-` for none). Smart home columns are id, name, type, manufacturer, model, status and groups. The groups table has id, name and members (a count, also in `--json`; `groups list --json` gives `memberIds` instead). The groups come from one extra read-only groups call; if that call fails the groups column shows `-` and a warning line is printed, the command does not fail. On a terminal, long ids and names are cut with an ellipsis to fit the width; `--wide` disables that, and `--json` is never truncated. Entries of the Alexa phone app (device family `VOX`, or named `This Device`) are labelled `VOX (Alexa app)` in the type column instead of looking like speakers; in `--json` each Echo entry gains `appDevice` (true for those) and `typeLabel`, while `type` keeps the raw family. `VOX_ACCESSORY` is a different family and is not labelled. Smart home reachability comes from `applianceNetworkState.reachability` (only `REACHABLE` has been observed; the `UNREACHABLE` to offline mapping is an unverified guess; any other value is `unknown`). `--filter` keeps matching devices and matching groups (a group has the fields `id`, `name`, `kind` = `group` and `groups`), also in `--json`. |
| `inventory stale` | Read-only heuristic report of duplicate and possibly stale smart home devices. Table columns: confidence (`likely`, `possible`, `info`), id, name, source, status, enablement, reasons. `--json` returns `{ scanned, findings, capped, warnings }`. Capped at 50 rows. Never a deletion list. Takes no `--filter`. |

### Devices

Noun first: one command word for everything about a single device. `devices <idOrName>` is shorthand for `devices show <idOrName>`. A device whose name is exactly `list`, `show`, `rename` or `delete` must be shown with `devices show`.

| Command | Behavior |
|---|---|
| `devices list [--filter <expression>]` | The Echo and smart home tables of `inventory` without the groups table. `--json` returns `{ echoDevices, smarthomeDevices }` with the same fields as `inventory`, including `groups: string[]` on every device. `--filter` is described under Filter expressions. |
| `devices show <idOrName>`, `devices <idOrName>` | Read-only. Prints the full record of one device: id, kind, name, type, status and `groups`, the names of the groups that list it as a member (comma separated; an Echo is matched through its own endpoint). `<idOrName>` is an exact id (Echo serial or endpoint id), a smart home applianceId, or a device name (case-insensitive); a name shared by several devices is refused with the candidate ids. Echo devices add serial, device type code (`deviceType`, which an Echo delete needs), software version, MAC address, cluster members, parent clusters and capabilities from `getDevices`; fields Amazon leaves out show as `-`. Smart home devices add appliance id, manufacturer, model, connected via, enablement and whether Amazon itself registered the endpoint (`amazon registered`). `--json` returns `{ device }`, where `device.groups` is a `string[]`. Current smart home state (on or off, open or closed) is not shown: it needs a GraphQL state query that has never run against a live account, so there is no `--state` option yet. |
| `devices rename <device> <newName>` | Renames an Echo device. `<device>` is a serial or a device name, handed to alexa-remote2. Dry run unless `--yes`. |
| `devices delete <device>` | EXPERIMENTAL, destructive. `<device>` is an id or a name and must match exactly one device of the inventory (names compare case-insensitively); an ambiguous name is refused with every candidate id, and an applianceId is refused with a pointer to the endpoint id. The kind comes from the inventory record, never from the shape of the id. A smart home device is forgotten with GraphQL `forgetEndpoint` (an Amazon-registered Echo class endpoint is refused). An Echo or app device is deregistered by serial with `DELETE /api/devices/device/<serial>?deviceType=<type>`, using the device type code of its record (the library call is `deleteDevice`); a record without a type code is refused. Dry run unless `--yes`, and `--yes` also needs `--confirm <id>` with the exact id of the resolved device (the serial or endpoint id that `devices show` prints, also when you passed a name). A snapshot of the record and its groups is written first and the result is verified by re-reading the inventory. |

### Groups

| Command | Behavior |
|---|---|
| `groups list [--filter <expression>]` | Table of groups with id, name, member count and source (`phoenix-legacy` shows as `legacy phoenix`). `--json` is a list of `{ id, name, memberIds, source }`. Prints `No groups.` when empty. `--filter` fields: `id`, `name`, `kind` (always `group`) and `groups` (the group itself, by name or else id). |
| `groups check [--probe] [--filter <expression>]` | Read-only integrity scan, no `--yes` needed and nothing is ever written. It makes the two reads `inventory` already makes (groups and devices) and reports per group: dangling members (an endpoint id that no smart home device in the inventory carries), duplicate member ids, an empty group, and unresolved Echo entries (a bare serial or a JSON string with `dsn` and `deviceType` that matches no Echo device). Devices that sit in more than one group are listed after the table as informational only: that is normal and does not count as a finding. Human output is a table (id, name, members, dangling, duplicates, unresolved, empty) plus a summary line. `--json` prints `{ groups: [{ id, name, members, dangling, duplicates, unresolved, empty }], summary: { groups, members, emptyGroups, danglingMembers, duplicateMembers, unresolvedMembers, shared: [{ id, name, groups }], clean } }`, with a `probes` list added by `--probe`. Exit code 0 when clean, 1 when any finding exists (dangling, duplicate, unresolved or empty), in human and `--json` output alike. `--filter` limits the reported groups (same fields as `groups list`); sharing is still judged against all groups. `--probe` is meant to ask Amazon why a dangling member is missing, with one read-only request per member. No read-only by-id read can be derived from the code this tool has (the endpoints query it sends takes no id filter, and the entities read lists everything and has an unverified response shape), and an invented request would be worse than none, so today each dangling member gets the answer `unsupported` and no request is sent. `doctor --online` shows the same scan as a `group integrity` line (warn on findings), built from the groups and inventory reads it already makes. |
| `groups create <name> <deviceIds>` | EXPERIMENTAL. `deviceIds` is comma-separated endpoint ids. Each must be an endpoint id that a fresh read knows. Duplicates are dropped. |
| `groups set-members <groupId> <deviceIds>` | EXPERIMENTAL. Default operation adds. `--operation add\|remove\|replace`. ADD and REMOVE go one id per call. `replace` is refused if it would drop a current member (Echo members included) unless `--allow-removal`. The dry run shows what would be added, removed and kept. A change that does nothing prints `Nothing to change.` and sends nothing. |
| `groups delete <groupId>` | EXPERIMENTAL, destructive. |

### Routines

| Command | Behavior |
|---|---|
| `routines list [--filter <expression>]` | Table of routines with id, name and status (`ENABLED` or `DISABLED`); `--json` is a list of `{ id, name, status }`. Prints `No routines.` when empty. `--filter` fields: `id`, `name` and `status`. |
| `routines export <filePath>` | Writes every routine to a file in alexactl's own `alexactl-routines-export` version 2 format, mode 0600. Needs `--yes` because it writes a file; the result lists `filePath`, `count`, `convertible` and `notConvertible`. Routines the converter cannot write back faithfully are listed with `convertible: false` and a reason. |
| `routines import <filePath>` | EXPERIMENTAL. Creates a routine, always `DISABLED`, from an export file. `--routine <nameOrId>` picks one entry from a multi-routine file (required when the file holds more than one). `--allow-duplicate` allows a name that already exists. `--allow-sensitive` allows actions that look like they touch locks, doors or security. |
| `routines edit <routineId> <filePath>` | EXPERIMENTAL. Full replace of an existing routine from an export file. Accepts `--routine` and `--allow-sensitive`. The routine is snapshotted first. Test on a clone. |
| `routines delete <routineId>` | EXPERIMENTAL, destructive. Recreating from a snapshot gives a new id. |
| `routines trigger <routineIdOrName> <deviceSerialOrName>` | Runs a routine as if spoken to the device. |

The export file is not a backup. An imported routine gets a new id and is created `DISABLED`. The `importable: true` field means the offline conversion round-trips, not that Amazon accepts it. Amazon's raw routine JSON is rejected by import and edit.

### Settings

| Command | Behavior |
|---|---|
| `settings volume <deviceSerialOrName> <level>` | Sets volume. The help says 0 to 100, but the command does not range-check the number. |
| `settings dnd <deviceSerialOrName> <onOrOff>` | `on` turns Do Not Disturb on. Any other value turns it off, so spell it exactly. |
| `settings speak <deviceSerialOrName> <text>` | Makes the device speak. |
| `settings announce <deviceSerialOrName> <text>` | Sends a household announcement from the device. |
| `settings alarms-timers list` | Lists alarms, timers and reminders, one line each (`[type] id  device=...  status=...  label=...`; raw objects in `--json`). Takes no write flags. |
| `settings alarms-timers create <deviceSerialOrName> <type> <label> <epochMillis>` | `type` is `Alarm`, `Timer` or `Reminder`. The value is an epoch in milliseconds, or a duration in milliseconds for a Timer. |
| `settings alarms-timers delete <notificationId>` | Destructive. Verified by re-listing. |

### Doctor

```
alexactl doctor
alexactl doctor --online
```

Offline checks (always): config loads (`config`), the User-Agent values (`user agent`), which config files exist (`config files`, paths only), `platform`, the config directory and its permissions (`config dir`, `permissions`), Node version, the experimental command list (always a `warn`), which secret backend is in use and where it is (`secret backend`), where its key comes from (`key source`, file backend), a session is present (`session present`), its age (`session age`, informational, age alone does not mean expired), and its region matches (`session region`). `--json` prints the report as `{ online, checks, ok }`. Doctor never prints the key or the session. `--online` additionally connects with the stored session and runs three read-only probes, validating each response against the zod wire schemas: inventory (`getDevices` plus `getSmarthomeDevicesV2`), groups, routines. A fourth line, `online: group integrity`, runs the `groups check` scan on the inventory and groups already read (no extra request): `ok` when clean, `warn` with the counts otherwise, `skipped` when either read failed. Statuses: `ok`, `warn`, `fail`, `skipped`, `drift` (response no longer matches the schema), `auth`, `rejected` (retired endpoint or ambiguous 403) and `error`. The command exits 1 if any check is not ok, warn or skipped. Doctor never calls a write.

## Snapshots

Before a destructive operation applies, and before `groups set-members` and `routines edit`, alexactl writes a JSON snapshot to `<config dir>/snapshots/<timestamp>-<operation>-<target>.json` (directory 0700, file 0600, created exclusively) and prints its path on stderr. It holds the target as freshly read, plus its group memberships (device delete) or full definition (routine). If the snapshot cannot be written, or the target cannot be found, nothing is sent. A snapshot is a record, not a restore point: a recreated object gets a new id and references to the old one are not restored. Creating a routine has nothing to snapshot.

## Audit log

Every applied write, and every write that was sent and then failed verification or ended in an error, is appended to `<config dir>/audit.jsonl` (mode 0600, one JSON object per line, append only). Fields: `format` (`alexactl-audit`), `at`, `operation`, target ids, names and member ids where relevant, `outcome` (`applied`, `verification_failed` or `error`) and an `error` string. It never holds session data, spoken text or routine bodies. Dry runs, refused writes and usage errors are not logged. An `error` entry means the outcome is unknown: check with the matching list command.

## Verification

For group, device, routine and alarm writes that carry a verifier, the result is checked by re-reading the account once immediately and once after `verifyDelayMs` (default 3 seconds). A disagreement fails the command with `VERIFICATION_FAILED` (exit 6). An HTTP 200 is never treated as success on its own: a GraphQL `errors` list, or a validation failure text inside a 200, is an error.

## Config file

Path, by OS:

| OS | Config directory |
|---|---|
| Linux | `~/.config/alexactl` |
| macOS | `~/.config/alexactl` |
| Windows | `%LOCALAPPDATA%\alexactl` (falls back to `<home>\AppData\Local\alexactl` if `LOCALAPPDATA` is unset or not absolute) |

`ALEXACTL_CONFIG_DIR` overrides all of them and must be an absolute path; a relative value is a `ConfigError` (`ALEXACTL_CONFIG_DIR must be an absolute path, got "<value>".`). `XDG_CONFIG_HOME` is not read. The config file is `config.json` in that directory, and the same directory holds `snapshots/`, `audit.jsonl` and `session.enc`. A missing file is fine. Unknown keys fail on purpose (typo protection). The file must contain a JSON object.

Precedence, lowest to highest: built-in defaults, region bundle, system config file, user config file, environment, command-line flags.

The system config file is `/etc/alexactl/config.json` on Linux and is not read on macOS or Windows. The deb and rpm install it with `{"secretBackend": "pass"}`. It follows the same rules as the user file: a missing file is fine, unknown keys and bad values fail, and the error names the file. `ALEXACTL_SYSTEM_CONFIG` replaces its path (an empty value counts as unset).

| Key | Default | Environment | Notes |
|---|---|---|---|
| `region` | `amazon.co.uk` | `ALEXACTL_REGION` | Also `--region`. Must be `amazon.co.uk`, `amazon.ie` or `amazon.com`. |
| `amazonPage`, `baseAmazonPage`, `alexaServiceHost`, `acceptLanguage`, `amazonPageProxyLanguage` | from the region bundle | none | Set together by the region. `amazon.ie` uses the `alexa.amazon.co.uk` service host. Override only if you know why. |
| `proxyPort` | 3350 | `ALEXACTL_PROXY_PORT` | Login proxy port, 1 to 65535. |
| `proxyOwnIp` | `null` | `ALEXACTL_PROXY_OWN_IP` | Address the login proxy uses and prints. Unset means `127.0.0.1`. Must be an IPv4 literal. A non loopback value needs `--lan` and must belong to this host. With `--lan` and no value, the first non loopback, non link local IPv4 address. The browser must type exactly this host and port. |
| `proxyTimeoutMs` | 600000 | `ALEXACTL_PROXY_TIMEOUT_MS` | How long `login` waits for the browser sign-in before it stops the proxy and exits with a `Login timed out` error. Default 10 minutes, minimum 1000. |
| `secretBackend` | `auto` | `ALEXACTL_SECRET_BACKEND` | `auto`, `file` or `pass`. `auto` uses an existing `session.enc`, then an existing `pass` entry (Linux and macOS), then `pass` if `ALEXACTL_PASS_ENTRY_NAME` is set and `pass` answers, else the file store. `file` and `pass` never fall back. The deb and rpm set `pass` in the system config file. |
| `passEntryName` | `alexactl/session` | `ALEXACTL_PASS_ENTRY_NAME` | The `pass` entry for the legacy store. Setting it explicitly through `ALEXACTL_PASS_ENTRY_NAME` (a value in `config.json` does not count) also makes `auto` choose `pass` for a first login when the `pass` command answers, even if the entry does not exist yet. |
| `deviceAppName` | `alexactl` | none | Name the login registers for the device. |
| `minRequestIntervalMs` | 600 | `ALEXACTL_MIN_REQUEST_INTERVAL_MS` | Minimum gap between Amazon calls. Floor 100, so a typo cannot disable throttling. |
| `userAgent` | `Agent/alexactl` | `ALEXACTL_USER_AGENT` | Used for the login flow. |
| `apiUserAgentPostfix` | `Agent/alexactl` | `ALEXACTL_API_USER_AGENT_POSTFIX` | Appended to alexa-remote2's own User-Agent on API calls. |
| `logLevel` | `warn` | `ALEXACTL_LOG_LEVEL` | `silent`, `fatal`, `error`, `warn`, `info`, `debug`, `trace`. `-v` and `-vv` override. |
| `retryAttempts` | 3 | none | Read retries, 1 to 10. |
| `retryBaseMs` | 500 | none | Backoff base for read retries. |
| `verifyDelayMs` | 3000 | none | Wait before the second verification read. 0 skips the delay. |

Environment variables with no config key:

| Variable | Meaning |
|---|---|
| `ALEXACTL_SYSTEM_CONFIG` | Path of the system config file, instead of `/etc/alexactl/config.json`. Mainly for tests. |
| `ALEXACTL_CONFIG_DIR` | Absolute path that replaces the default config directory. A relative path is a `ConfigError`. |
| `ALEXACTL_SESSION_KEY` | The session key itself, base64 of 32 bytes. Wins over the key file and the keyring. Visible to other processes of your user, so prefer the file variable. |
| `ALEXACTL_SESSION_KEY_FILE` | Path of a file holding the same base64 key, made with `session keygen`. Used when `ALEXACTL_SESSION_KEY` is not set, and before the keyring. |

Example:

```json
{
  "region": "amazon.ie",
  "minRequestIntervalMs": 1000,
  "logLevel": "info"
}
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Success, including a skipped write (dry run or missing consent). |
| 1 | Unclassified error. Also `login check` with no session (only in human output; with `--json` it prints `{"present": false}` and exits 0), `doctor` with a failing check, and `groups check` when it finds anything. Commander's own argument errors also exit 1. |
| 2 | `AUTH_EXPIRED`: no session, or the session was rejected. Run `alexactl login`. |
| 3 | `ENDPOINT_RETIRED`: a retired endpoint, or an ambiguous 403 that may be either that or an expired session. Run `login check` and a read-only command to tell them apart. |
| 4 | `RATE_LIMITED`. |
| 5 | `RESPONSE_SHAPE`: Amazon's answer did not match the expected schema, or a write answered 200 with failure text. |
| 6 | `VERIFICATION_FAILED`: the write reported success and the re-read disagrees. |
| 7 | `CONFIG`: bad config, unknown region, the stored session is for another region, or no usable place for the session key (no keyring, key file or key variable; this also stops `login check` with exit 7 before it can report a session). |
| 64 | `USAGE`: bad arguments or a refused target. |

Errors print as `alexactl: <message>` on stderr, followed by `hint: <advice>` when there is one.

A reader that closes the pipe early (`alexactl session export --yes | head -1`) ends the command quietly with exit code 0 and no further output, since the reader chose to stop; a failure status that was already set is kept.

## Worked examples

Each example is a sequence you can follow on a secondary account. Placeholders in angle brackets are ids you read from `inventory`, `groups list` or `routines list`. None of the output below is quoted from a live account: the shapes come from the code and the offline tests. Only the login and the read commands have been run live (see todo.md), never a write. Examples marked EXPERIMENTAL use unverified request shapes, so read safety.md first.

### First login and a first read

```
alexactl doctor
alexactl login
alexactl login check
alexactl inventory
```

`doctor` runs offline checks first and tells you if the secret backend, its key or the Node version is the problem. `login` prints a URL; open exactly that URL in a browser on the same machine and sign in (use `login --lan` for another device). `login check` confirms a session exists without printing it. `inventory` is the first command that talks to Amazon. Run `login` once and reuse the session, because each fresh login can register another device on the account.

### Find a device id

```
alexactl inventory
alexactl --json inventory | jq -r '.echoDevices[] | "\(.id)\t\(.name)"'
alexactl --json inventory | jq -r '.smarthomeDevices[] | "\(.id)\t\(.name)\t\(.type)"'
```

Echo devices are identified by serial (for example `G090LF...`), smart home devices by endpoint id (`amzn1.alexa.endpoint.*`). Commands that target a smart home device need the endpoint id, not an applianceId.

### Stale and duplicate report

```
alexactl inventory stale
alexactl --json inventory stale | jq -r '.findings[] | select(.confidence == "likely") | "\(.id)\t\(.name)\t\(.reasons | join("; "))"'
```

Read-only. Each row has reasons and a confidence of `likely`, `possible` or `info`, capped at 50 rows. Smart home reachability is read from `applianceNetworkState.reachability`, where only `REACHABLE` has been observed live and the offline mapping is an unverified guess, so treat the report as a list of leads to check in the Alexa app, not as a list of things to delete.

### Dry run, then apply

Every write is a dry run until you pass `--yes`.

```
alexactl devices rename G090LF0000000000 "Living Room Echo"
alexactl devices rename G090LF0000000000 "Living Room Echo" --yes
alexactl inventory
```

The first command prints `"applied": false` with the reason `Dry run (pass --yes to apply).` and sends nothing. The second applies it. The last confirms the new name. A dry run still connects to Amazon to read, but it does not write and does not rewrite the stored session. `--yes --dry-run` together is a dry run.

For an EXPERIMENTAL write the dry run also prints the exact request that `--yes` would send, so you can read it first:

```
alexactl groups create Office amzn1.alexa.endpoint.<id1>,amzn1.alexa.endpoint.<id2>
alexactl groups create Office amzn1.alexa.endpoint.<id1>,amzn1.alexa.endpoint.<id2> --yes
alexactl groups list
```

### Groups (EXPERIMENTAL)

```
alexactl groups list
alexactl groups set-members <groupId> amzn1.alexa.endpoint.<id> --yes
alexactl groups set-members <groupId> amzn1.alexa.endpoint.<id> --operation remove --yes
alexactl groups delete <groupId> --yes --confirm <groupId>
```

`set-members` adds by default, one id per call. `--operation replace` is refused if it would drop a current member unless you add `--allow-removal`. A change that does nothing prints `Nothing to change.` and sends nothing. The result is verified by re-reading the group, and a disagreement exits 6. A delete needs both `--yes` and `--confirm` with the exact group id.

### Delete a device (EXPERIMENTAL, destructive)

```
alexactl inventory stale
alexactl devices delete amzn1.alexa.endpoint.<id>
alexactl devices delete amzn1.alexa.endpoint.<id> --yes --confirm amzn1.alexa.endpoint.<id>
alexactl devices delete "Old Echo Dot"
alexactl devices delete "Old Echo Dot" --yes --confirm G090LF0000000000
```

The first command picks a candidate. The second is a dry run that already refuses an ambiguous name, an applianceId or an Amazon-registered endpoint, and prints the request it would send. The third deletes, after writing a snapshot of the device and its group memberships (see Snapshots below). Omit `--confirm` and nothing is sent. When the device is given by name, `--confirm` still takes its id, the serial of an Echo device or the endpoint id of a smart home device.

Which route runs depends on the kind in the inventory record, never on the id: a smart home device is forgotten with `forgetEndpoint`, an Echo or Alexa app device is deregistered with `DELETE /api/devices/device/<serial>?deviceType=<type>`. Both routes are EXPERIMENTAL and have never run against a live account.

### Routines: list, export, import

```
alexactl routines list
alexactl routines export my-routines.json --yes
alexactl routines import my-routines.json --routine "Good Morning"
alexactl routines import my-routines.json --routine "Good Morning" --yes
alexactl routines list
```

`export` needs `--yes` because it writes a file (mode 0600). `import` is EXPERIMENTAL: it creates the routine `DISABLED`, refuses a name that already exists unless `--allow-duplicate`, and refuses actions that look like they touch locks, doors or security unless `--allow-sensitive`. Enable the new routine in the Alexa app after you have checked it. The export file is not a backup, because an imported routine gets a new id.

Run a routine as if spoken to a device:

```
alexactl routines trigger "Good Morning" G090LF0000000000 --yes
```

### Settings

```
alexactl settings volume G090LF0000000000 40 --yes
alexactl settings dnd G090LF0000000000 on --yes
alexactl settings dnd G090LF0000000000 off --yes
alexactl settings speak G090LF0000000000 "Dinner is ready" --yes
alexactl settings announce G090LF0000000000 "Dinner is ready" --yes
alexactl settings alarms-timers list
alexactl settings alarms-timers create G090LF0000000000 Alarm "Wake up" 1735689600000 --yes
alexactl settings alarms-timers delete <notificationId> --yes --confirm <notificationId>
```

Volume is not range-checked, so keep it between 0 and 100. For `dnd`, anything other than `on` turns it off, so spell it exactly. The alarm time is an epoch in milliseconds; for a Timer it is a duration in milliseconds.

### Health check and drift

```
alexactl doctor
alexactl doctor --online
```

`--online` runs read-only probes (inventory, groups, routines) and validates each answer against the expected schemas. A `drift` status means Amazon changed a response shape. Doctor exits 1 if any check is not `ok`, `warn` or `skipped`.

### Snapshots and the audit log

Snapshots and the audit log live in the config directory (`~/.config/alexactl` on Linux and macOS, `%LOCALAPPDATA%\alexactl` on Windows, or `$ALEXACTL_CONFIG_DIR`). The examples below use the Linux and macOS path.

```
ls ~/.config/alexactl/snapshots
jq . ~/.config/alexactl/snapshots/<file>.json
jq -c '{at, operation, outcome}' ~/.config/alexactl/audit.jsonl
jq -c 'select(.outcome != "applied")' ~/.config/alexactl/audit.jsonl
```

A snapshot is written before every applied delete, `groups set-members` and `routines edit`, and its path is printed on stderr. It is a record, not a restore point. The audit log has one line per applied write, and per write that failed verification or ended in an error. An `error` entry means the outcome is unknown, so run the matching list command to see what happened.

### JSON output and piping

`--json` is a global flag and goes before the subcommand. Only the command result goes to stdout. Notices, warnings and snapshot paths go to stderr, so a pipe stays parseable.

```
alexactl --json inventory | jq '.groups'
alexactl --json groups list | jq -r '.[] | "\(.id)\t\(.name)\t\(.memberIds | length)"'
alexactl --json routines list | jq -r '.[] | select(.status == "ENABLED") | .name'
alexactl --json devices rename G090LF0000000000 "Kitchen Echo" | jq '{applied, reason}'
alexactl --json inventory 2>/dev/null | jq '.smarthomeDevices | length'
```

A skipped write exits 0 with `"applied": false`, so a script that needs to know a write really happened must check `.applied`:

```
alexactl --json devices rename G090LF0000000000 "Kitchen Echo" --yes | jq -e '.applied' > /dev/null || echo "not applied"
```

Exit codes are documented above. A script can branch on `2` (log in again), `4` (rate limited) and `6` (verification failed).
