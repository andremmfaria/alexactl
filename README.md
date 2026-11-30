# alexactl

An unofficial command-line tool for an Amazon Alexa account: Echo and smart home devices, groups, routines and per-device Echo settings. Every write is a dry run unless you pass `--yes`. It is written in TypeScript (ESM) and built on `alexa-remote2`, the same unofficial library family used by Home Assistant's `alexa_media_player`.

## Features

- Inventory of Echo and smart home devices and groups, plus a stale and duplicate report (`inventory stale`).
- Devices: `devices list`, `devices show <id|name>` (or `devices <id|name>`), `devices rename`, `devices delete`. Each device lists the groups it belongs to.
- Groups: list, create, change members, delete.
- Routines: list, export, import, edit, delete, trigger.
- Echo settings: volume, Do Not Disturb, speak, announce, alarms and timers.
- `--filter` on `inventory`, `devices list`, `groups list` and `routines list`, `--json` for machine-readable output and `--wide` for untruncated tables.
- Login with a local proxy, or without it by importing a session (`login --session-file`, `login --session-stdin`, `session export`).
- Dry-run by default, snapshots before deletes, an audit log, and a `doctor` health check.

## Install

```
npm install -g @andremmfaria/alexactl
alexactl login
alexactl inventory
```

The package is on GitHub Packages and needs an `.npmrc` scope line and Node 22.18 or newer. It runs natively on Windows 11, macOS and Linux, and no longer needs `pass` or GPG. See [docs/install.md](docs/install.md).

Each GitHub Release also carries unsigned `.deb` and `.rpm` packages for amd64 and arm64 plus Windows and macOS desktop builds, see [docs/install.md](docs/install.md). Note: the packages depend on `pass` and default to the `pass` backend through `/etc/alexactl/config.json`, so set up GPG and `pass init` before login.

## Risk

alexactl uses Amazon's private, undocumented Alexa web API, which Amazon can change or block at any time. The login and the read commands have been checked once against a live account (amazon.co.uk, 2026-11-30, per [docs/todo.md](docs/todo.md)); the write commands have not, and the seven EXPERIMENTAL ones use request shapes copied from other projects. Use a secondary account and read [docs/safety.md](docs/safety.md) before any write.

## Documentation

- [docs/README.md](docs/README.md): index of the docs and a status summary.
- [docs/install.md](docs/install.md): requirements, GitHub Packages setup, Windows notes, session key sources, building from source, optional legacy pass setup, verifying and troubleshooting.
- [docs/login.md](docs/login.md): the proxy login flow, login without the proxy (session export and import), region, refresh, CAPTCHA behaviour and troubleshooting.
- [docs/usage.md](docs/usage.md): every command, flags, config, exit codes and worked examples.
- [docs/architecture.md](docs/architecture.md): layers, the gateway, decorators, errors and the write path.
- [docs/safety.md](docs/safety.md): threat model, experimental commands and the order to test them.
- [docs/development.md](docs/development.md): build, test, lint, and adding operations or adapters.
- [docs/releasing.md](docs/releasing.md): CI, tagging, and publishing to GitHub Packages.
- [docs/todo.md](docs/todo.md): what is done and what remains.
- [docs/decisions/](docs/decisions/): architecture and review decision records.
- [docs/research/](docs/research/): research notes behind the design.

## License

MIT, see [LICENSE](LICENSE).
