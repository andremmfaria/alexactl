# Install

alexactl is published to GitHub Packages as `@andremmfaria/alexactl`. You can install the published build or build from a clone. Either way you also need Node, `pass` and a GPG key, because the captured Amazon session is stored only in `pass`. After installing, follow [login.md](login.md) to capture a session.

## Requirements

- **Node 22.18 or newer** (`engines.node` in package.json). `alexactl doctor` checks it.
- **`pass` and `gpg`** on your PATH, with `pass` initialised with a GPG key. Session storage shells out to the `pass` CLI (`pass show` and `pass insert`), and there is no other store today.
- Network access to Amazon from the machine that runs alexactl. Login also needs a browser on the same network, and the login proxy listens on port 3350 by default.

Because session storage needs the `pass` CLI, native Windows is unsupported for now. Windows users run alexactl inside WSL2 (install a Linux distribution, then follow the Linux steps there). Native cross-platform support is planned in [plans/cross-platform.md](plans/cross-platform.md) and tracked in [todo.md](todo.md).

Install the prerequisites with your package manager:

| Platform | Command |
|---|---|
| macOS (Homebrew) | `brew install pass gnupg node` |
| Debian, Ubuntu (apt) | `sudo apt install pass gnupg nodejs npm` |
| Fedora (dnf) | `sudo dnf install pass gnupg2 nodejs npm` |
| Arch (pacman) | `sudo pacman -S pass gnupg nodejs npm` |

Distribution repositories often ship an older Node. Check with `node --version`, and if it is below 22.18 install a current release from nodejs.org, a NodeSource-style repository, or a version manager such as nvm.

## Install from GitHub Packages

The repository is private, so GitHub Packages requires authentication even to read. Create a classic personal access token with the `read:packages` scope (GitHub, Settings, Developer settings, Personal access tokens) for an account that can read the repository. Then add the scope mapping and the token to `~/.npmrc`:

```
@andremmfaria:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=<your GitHub token>
```

Keep the token in `~/.npmrc` only. Never commit it, and never put it in a `.npmrc` that lives inside a repository. Restrict the file with `chmod 600 ~/.npmrc`.

Then install:

```
npm install -g @andremmfaria/alexactl
alexactl --version
```

The same `.npmrc` setup is described from the publishing side in [releasing.md](releasing.md).

## Install from source

```
git clone https://github.com/andremmfaria/alexactl.git
cd alexactl
npm ci
npm run build
node dist/index.js --version
```

`node dist/index.js <command>` runs the CLI. To get an `alexactl` command on your PATH, run `npm link` in the clone. Rebuild with `npm run build` after any source change, because `dist/` is what runs. For tests, linting and the rest of the toolchain, see [development.md](development.md).

## Create a GPG key and initialise pass

Skip this if `pass ls` already works.

1. Create a key: `gpg --full-generate-key`. Accept the defaults and set a passphrase.
2. Find its id: `gpg --list-secret-keys --keyid-format long`. Use the long key id or the email address you gave.
3. Initialise the store: `pass init <key id or email>`.
4. Check it: `pass ls` should print `Password Store` with no error.

alexactl creates the entry itself on first login. The default entry name is `alexactl/session`, set by `passEntryName` (`ALEXACTL_PASS_ENTRY_NAME`).

## Config directory

alexactl keeps its files in `~/.config/alexactl`. Set `ALEXACTL_CONFIG_DIR` to use another directory. It holds `config.json` (optional, a missing file is fine), `snapshots/` and `audit.jsonl`. The session itself is not there, it is in `pass`. All keys are listed in [usage.md](usage.md).

## Verify

```
alexactl --version
alexactl doctor
```

`--version` prints the package version. `doctor` runs offline checks and prints one line per check as `[status] name: detail`, then `No problems found.` or `Problems found.`. It exits 1 if any check fails.

| Line | Meaning |
|---|---|
| `config` | The config file and environment loaded. Detail is the active region. `fail` shows why it did not load, for example an unknown key. |
| `user agent` | The User-Agent values used for API calls and login. Informational. |
| `node version` | Your Node version against the required minimum. `fail` if it is older than 22.18. |
| `experimental commands` | Always `warn`. Lists the commands that use request shapes never run against a live account. A `warn` does not make doctor fail. |
| `pass available` | `pass` ran and answered. |
| `pass / session` | Replaces the session lines when reading `pass` failed, for example `pass` is not installed or GPG cannot unlock the key. `fail`. |
| `session present` | A session exists in the `pass` entry. |
| `session age` | When it was captured. Informational, age alone does not mean it expired. |
| `session region` | The stored session matches the active region. `warn` if no region was recorded, `fail` on a mismatch. |
| `online: ...` | Skipped unless you run `alexactl doctor --online`, which runs read-only probes against Amazon. |

On a first run with `pass` working but no login yet, expect `ok` for config, user agent, node version and `pass available`, a `warn` for experimental commands, and `[fail] session present: no session in pass entry "alexactl/session"; run "alexactl login"`. Doctor then prints `Problems found.` and exits 1. That is the expected state before login. A `fail` on `pass / session` instead means fix `pass` and GPG first.

## First login

Run `alexactl login` and follow [login.md](login.md).

## Upgrade

```
npm install -g @andremmfaria/alexactl@latest
```

From a source clone, run `git pull`, `npm ci` and `npm run build`. The stored session and config are kept.

## Uninstall

```
npm uninstall -g @andremmfaria/alexactl
```

If you used `npm link`, run `npm unlink -g @andremmfaria/alexactl` instead. To remove local state, delete the `~/.config/alexactl` directory (or `$ALEXACTL_CONFIG_DIR`) and the session with `pass rm alexactl/session`. Also revoke the device that login registered (default name `alexactl`) in your Amazon account's device list, as described in [login.md](login.md).

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `EACCES` on `npm install -g` | npm cannot write to the global prefix. Do not use `sudo`. Set a user prefix with `npm config set prefix ~/.local` and add `~/.local/bin` to PATH, or use a Node version manager. |
| `401 Unauthorized` or `403` from `npm.pkg.github.com` | Token missing, expired, or lacking `read:packages`, or the account cannot read the private repository. Check the `~/.npmrc` scope line and token line, and make a new token if needed. |
| `404 Not Found` for `@andremmfaria/alexactl` | The `@andremmfaria:registry=` line is missing, so npm asks the public registry. Add it. GitHub Packages also returns 404 when the token has no access. |
| `Failed to run pass: spawn pass ENOENT` or `pass` not found | `pass` is not installed or not on PATH. Install it as above. `doctor` shows this as `[fail] pass / session`. |
| `pass` says the store is not initialised or `gpg: decryption failed: No secret key` | Run the GPG key and `pass init` steps above, and confirm `pass ls` works in the same shell. |
| `gpg: public key decryption failed` or `Inappropriate ioctl for device` over SSH, in a container or without a desktop | gpg-agent has no usable pinentry. Run `export GPG_TTY=$(tty)`, then `gpgconf --kill gpg-agent`. Install a terminal pinentry (`pinentry-curses`, or `pinentry-tty`) and set `pinentry-program` in `~/.gnupg/gpg-agent.conf`. For unattended use, a key without a passphrase avoids the prompt but weakens the store. |
| `doctor` says `node version` fails, or syntax errors on start | Node is older than 22.18. Check `node --version` and upgrade. |
| Login URL does not load, or the proxy cannot bind port 3350 | Another process uses the port or a firewall blocks it. Open the port on the local firewall, or set `proxyPort` or `ALEXACTL_PROXY_PORT` to a free one. Set `proxyOwnIp` if the printed address is not reachable from your browser. In WSL2, use an address your Windows browser can reach. |
