# Install

alexactl is published to GitHub Packages as `@andremmfaria/alexactl`. You can install the published build or build from a clone. It runs natively on Windows 11, macOS and Linux and needs only Node (the Windows and macOS installers from a release bundle their own). The captured Amazon session is stored encrypted, with the key in your OS keyring, so `pass` and GPG are optional (see "Legacy: pass and GPG" below). After installing, follow [login.md](login.md) to capture a session.

## Requirements

- **Node 22.18 or newer** (`engines.node` in package.json). `alexactl doctor` checks it.
- Network access to Amazon from the machine that runs alexactl. Login also needs a browser, and the login proxy listens on port 3350 by default (on this machine only unless you pass `--lan`, see [login.md](login.md)).
- A place for the session key: the OS keyring (Windows Credential Manager, macOS Keychain, or a Secret Service such as GNOME Keyring or KWallet on Linux), or a key you supply yourself. See "Where the session is stored" below.

Native Windows and macOS support is new and has not yet been run on real machines. The steps that depend on it are tracked as manual checks M1 to M18 in [todo.md](../../todo.md). Windows users who prefer a Linux environment can still use WSL2 and follow the Linux steps there, with or without `pass`, but it is an option and not a requirement.

Check Node first with `node --version`. If it is below 22.18, install a current release from nodejs.org, your package manager, or a version manager such as nvm. Distribution repositories often ship an older Node.

## Install from GitHub Packages

The repository is public, but the GitHub Packages npm registry still requires authentication even to read. Create a classic personal access token with the `read:packages` scope (GitHub, Settings, Developer settings, Personal access tokens) for an account that can read the repository. Then add the scope mapping and the token to your user `.npmrc` (`~/.npmrc` on Linux and macOS, `%USERPROFILE%\.npmrc` on Windows):

```
@andremmfaria:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=<your GitHub token>
```

Keep the token in the user `.npmrc` only. Never commit it, and never put it in a `.npmrc` that lives inside a repository. On Linux and macOS restrict the file with `chmod 600 ~/.npmrc`.

Then install:

```
npm install -g @andremmfaria/alexactl
alexactl --version
```

The same `.npmrc` setup is described from the publishing side in [releasing.md](releasing.md).

### Windows notes

Open PowerShell (or a normal Windows Terminal tab) and run the same commands. Two details differ from Linux and macOS.

- The token file is `%USERPROFILE%\.npmrc`, for example `C:\Users\you\.npmrc`. In PowerShell you can open it with `notepad $env:USERPROFILE\.npmrc`. Windows does not use `chmod`, so the file is protected only by your profile's permissions. A user name with a space, such as `C:\Users\First Last`, is expected to work and is on the manual checklist (M13).
- npm installs a `.cmd` shim named `alexactl` into the global npm prefix. If `alexactl` is not found after install, run `npm config get prefix` and make sure that folder is on your PATH, then open a new terminal.

None of this has been run on a real Windows machine yet (manual checks M1, M13 and M15). If antivirus software blocks the native keyring module on first run, doctor reports the key source as failed and the key file route below still works.

## Install from a .deb or .rpm

Each GitHub Release (for example `0.3.0`) carries `alexactl_<version>_<arch>.deb` and `alexactl-<version>-1.<arch>.rpm` for amd64 (`x86_64`) and arm64 (`aarch64`), plus `sha256sums.txt`. The packages are unsigned and there is no apt or yum repository yet, so you download and install the file by hand. The repository is public (verified with `gh` on 2026-12-01), so the assets can be downloaded without a token, and the legal gate in `docs/project/research/R-012-legal.md` (OG-LEGAL) applies to every release. The GitHub CLI is used below:

```
gh release download 0.3.0 -R andremmfaria/alexactl -p 'alexactl_*_amd64.deb' -p sha256sums.txt
sha256sum --ignore-missing -c sha256sums.txt
sudo dpkg -i alexactl_0.3.0_amd64.deb
```

For Fedora, RHEL and derivatives use the rpm and install it with the package manager so that dependencies resolve: `sudo dnf install ./alexactl-0.3.0-1.x86_64.rpm` (`sudo rpm -i` also works when `nodejs`, `pass` and `util-linux` are already installed, because rpm checks the same dependencies). On Debian and Ubuntu `sudo apt install ./alexactl_0.3.0_amd64.deb` also resolves dependencies, where `dpkg -i` only reports a missing one. Without the GitHub CLI, call the API with a token: `curl -L -H "Authorization: Bearer $TOKEN" -H "Accept: application/octet-stream" https://api.github.com/repos/andremmfaria/alexactl/releases/assets/<asset id>` (list ids with `gh release view <tag> --json assets`).

The packages depend on `nodejs (>= 22.18)` and `pass`, and recommend `gnupg`. The rpm also depends on `util-linux`, because Fedora's `pass` script needs `getopt` and hangs without it on minimal installs. The distribution's own nodejs is often older than that. Debian 12 ships Node 18 and Ubuntu 22.04 ships Node 12, so the dependency cannot be satisfied from their repositories. On those, install Node 22 or newer from NodeSource or with nvm first. A Node from nvm or a tarball is not known to dpkg, so install with `sudo dpkg -i --ignore-depends=nodejs <file>` (deb) or `sudo rpm -i --nodeps <file>` (rpm), and make sure `node` is on the PATH that runs `/usr/bin/alexactl`. Fedora's `nodejs` package is new enough, which is how CI tests the rpm.

Files installed:

| Path | Contents |
|---|---|
| `/usr/bin/alexactl` | Shell wrapper that runs `node /usr/lib/alexactl/dist/index.js` |
| `/usr/lib/alexactl/` | `dist/`, production `node_modules/` (including the native keyring module for the package's architecture) and `package.json` |
| `/usr/share/doc/alexactl/` | `LICENSE`, `README.md` and the reference pages (flat, under `docs/`) |
| `/etc/alexactl/config.json` | System default config, `{"secretBackend": "pass"}`. A conffile (deb) and `%config(noreplace)` (rpm): your edits are kept on upgrade |

> **Notice: the deb and rpm default to the `pass` backend.** Unlike an npm or source install, the packages depend on `pass` and `gnupg` and ship `/etc/alexactl/config.json` containing `{"secretBackend": "pass"}`, so the session is kept in a GPG encrypted `pass` entry (`alexactl/session`) and not in `session.enc`. Before `alexactl login` you must have a GPG key and an initialised store. On a headless host: `gpg --quick-generate-key "you@example.com" default default never` (use a passphrase when the key will guard a real account), find the id with `gpg --list-secret-keys --keyid-format long`, run `pass init <key id or email>`, and check that `pass ls` prints `Password Store`. The steps are the same as in "Legacy: pass and GPG" below.
>
> The system file is the lowest layer (read by default on Linux only; on macOS and Windows only when `ALEXACTL_SYSTEM_CONFIG` is set): defaults, then `/etc/alexactl/config.json`, then `~/.config/alexactl/config.json`, then `ALEXACTL_*` variables, then flags. To switch to the encrypted file store for one user, put `{"secretBackend": "file"}` (or `"auto"`) in `~/.config/alexactl/config.json`, or set `ALEXACTL_SECRET_BACKEND=file`; for the whole machine, edit the system file. See "Where the session is stored" for the key sources the file store needs. `alexactl doctor` shows which config files were loaded (the `config files` line) and the backend in use. The `ALEXACTL_SYSTEM_CONFIG` variable points at a different system file.

Upgrade by installing the newer file the same way. Uninstall with `sudo apt remove alexactl` or `sudo dpkg -r alexactl` (deb) and `sudo dnf remove alexactl` or `sudo rpm -e alexactl` (rpm). Your config directory, `session.enc` and keyring entry are left alone, see Uninstall below.


## Install on Windows and macOS from a release

Each release also carries unsigned desktop builds that bundle the Node runtime, so no Node install is needed: `alexactl-<version>-win32-x64-setup.exe` (Inno Setup installer, per-user and without admin rights, installs to `%LOCALAPPDATA%\Programs\alexactl` and adds its `bin` folder to your user PATH; open a new terminal afterwards), `alexactl-<version>-win32-x64.zip` and `alexactl-<version>-win32-arm64.zip`, `alexactl-<version>-darwin-arm64.pkg` and `alexactl-<version>-darwin-x64.pkg` (install to `/usr/local/lib/alexactl` with a link at `/usr/local/bin/alexactl`), and `alexactl-<version>-darwin-<arch>.tar.gz`. There is no MSI or dmg. Because the builds are unsigned, Windows SmartScreen and macOS Gatekeeper warn on first run. The repository is public (OG-LEGAL in `docs/project/research/R-012-legal.md` applies to every release). Download with `gh release download <tag> -R andremmfaria/alexactl -p '<asset>' -p sha256sums.txt` and check with `sha256sum --ignore-missing -c sha256sums.txt` (`shasum -a 256 -c` on macOS).

Homebrew: the release also carries the formula as `alexactl.rb` (the same file is committed as `Formula/alexactl.rb`). Tap the repository by URL. The formula as written downloads the npm tarball through the GitHub API and reads a token, so export one: `export HOMEBREW_GITHUB_API_TOKEN=$(gh auth token)`, `brew tap andremmfaria/alexactl https://github.com/andremmfaria/alexactl`, `brew install andremmfaria/alexactl/alexactl`. The formula reads the token from `HOMEBREW_GITHUB_API_TOKEN` (or `GH_TOKEN`) and fails with a message naming the variable when neither is set. It installs the npm tarball with Homebrew's own `node`, which the formula depends on, so this route does not bundle Node. The formula in `main` is updated by the release workflow after the assets are uploaded, so it points at the newest release. UNVERIFIED: whether your Homebrew version asks you to run `brew trust --formula andremmfaria/alexactl/alexactl` for a tap added by URL (CI needs that step for its local test tap), and no Homebrew install from this tap has been run on a real machine since the repository became public, so whether the token is still needed is also UNVERIFIED.

## Install from source

```
git clone https://github.com/andremmfaria/alexactl.git
cd alexactl
npm ci
npm run build
node dist/index.js --version
```

`node dist/index.js <command>` runs the CLI. To get an `alexactl` command on your PATH, run `npm link` in the clone. Rebuild with `npm run build` after any source change, because `dist/` is what runs. For tests, linting and the rest of the toolchain, see [development.md](../dev/development.md).

## Where the session is stored

By default the session is encrypted with AES-256-GCM into `session.enc` in the config directory (see below). The 32 byte key is not in that file. alexactl looks for the key in this order and uses the first one that is set:

1. The `ALEXACTL_SESSION_KEY` environment variable, base64 of exactly 32 bytes. Any process of your user can read it from the environment, so prefer the file variant.
2. The file named by `ALEXACTL_SESSION_KEY_FILE`, holding the same base64 text.
3. The OS keyring: service `alexactl`, account `session-key` (or `session-key:` plus eight hex characters derived from the config directory when `ALEXACTL_CONFIG_DIR` is set, so profiles do not share a key). On first save alexactl creates a random key there. On Linux it needs a running Secret Service and a D-Bus session, so a bare SSH session or a container usually has none. A scheduled task that is not logged on, or a Windows service, cannot reach Credential Manager either.

There is no plaintext mode. If no source is available on a new install, `login` stops before it asks you to sign in, with an error that lists these options, and writes nothing. With `secretBackend` set to `file` the first save fails with that error instead. A key file kept next to `session.enc` is equivalent to plaintext, because key and ciphertext travel together in a backup, so keep it somewhere else and expect `doctor` to warn if it sits inside the config directory. See [safety.md](safety.md) for the threat model.

### Create a key file for a headless host

Use this on a server with no keyring, or whenever you want the key outside the OS keyring. `session keygen` writes 32 random bytes as base64 to a new file with owner-only permissions on Linux and macOS, refuses to overwrite an existing file, and never prints the key. Put the file outside the config directory and outside anything you back up with it:

```
alexactl session keygen --out ~/.alexactl-session-key
export ALEXACTL_SESSION_KEY_FILE=~/.alexactl-session-key
alexactl doctor
alexactl login
```

Set `ALEXACTL_SESSION_KEY_FILE` in the environment of every later run (a shell profile, a systemd unit `Environment=` line, or a scheduled task). On Windows use `$env:ALEXACTL_SESSION_KEY_FILE = "$env:USERPROFILE\.alexactl-session-key"` for the current PowerShell, or `setx` to persist it. The login step needs a browser, so on a host with no desktop use the SSH port forward described in [login.md](login.md). If you lose the key, `session.enc` cannot be read. Run `alexactl login` again to replace it, which is expected to register one more device on the Amazon account (not verified against a live account).

## Config directory

| Platform | Default config directory |
|---|---|
| Linux | `~/.config/alexactl` |
| macOS | `~/.config/alexactl` |
| Windows | `%LOCALAPPDATA%\alexactl` (for example `C:\Users\you\AppData\Local\alexactl`), never the roaming profile |

`XDG_CONFIG_HOME` is not read. Set `ALEXACTL_CONFIG_DIR` to an absolute path to use another directory, and everything lives there. A relative value is a `ConfigError`: commands that need the directory stop with `ALEXACTL_CONFIG_DIR must be an absolute path` and exit code 7, while `--version` still works and `doctor` shows a failed `config dir` line with the same message. A trailing slash is stripped, so `/x/y` and `/x/y/` are the same directory. It holds `config.json` (optional, a missing file is fine), `snapshots/`, `audit.jsonl` and `session.enc`. All keys are listed in [usage.md](usage.md). On Windows file permissions are not enforced by alexactl, so `snapshots/` and exports rely on your profile's default access rules. The session file itself is encrypted.

## Legacy: pass and GPG

Earlier versions stored the session only in the `pass` password manager, and that still works on Linux and macOS (never on native Windows). If you already have the entry (default `alexactl/session`), alexactl keeps reading and refreshing it in place with no action from you. `alexactl session migrate` copies it to the encrypted file store when you want to move.

You only need `pass` and `gpg` if you want to keep using that store, or to start with it (set `passEntryName` explicitly, or `secretBackend` to `pass`). Install them with your package manager:

| Platform | Command |
|---|---|
| macOS (Homebrew) | `brew install pass gnupg` |
| Debian, Ubuntu (apt) | `sudo apt install pass gnupg` |
| Fedora (dnf) | `sudo dnf install pass gnupg2` |
| Arch (pacman) | `sudo pacman -S pass gnupg` |

Then create a key and initialise pass, skipping this if `pass ls` already works:

1. Create a key: `gpg --full-generate-key`. Accept the defaults and set a passphrase.
2. Find its id: `gpg --list-secret-keys --keyid-format long`. Use the long key id or the email address you gave.
3. Initialise the store: `pass init <key id or email>`.
4. Check it: `pass ls` should print `Password Store` with no error.

alexactl creates the entry itself on first login. The default entry name is `alexactl/session`, set by `passEntryName` (`ALEXACTL_PASS_ENTRY_NAME`).

## Verify

```
alexactl --version
alexactl doctor
```

`--version` prints the package version. `doctor` runs offline checks and prints one line per check as `[status] name: detail`, then `No problems found.` or `Problems found.`. It exits 1 if any check fails.

| Line | Meaning |
|---|---|
| `config files` | The system and user config files and whether each is present or absent. Paths only, never contents. |
| `config` | The config files and environment loaded. Detail is the active region. `fail` shows why it did not load, for example an unknown key. |
| `user agent` | The User-Agent values used for API calls and login. Informational. |
| `platform` | Operating system, architecture and Node version, for example `linux x64, node 22.22.1`. |
| `config dir` | The directory in use. On Windows it is a `warn` if the directory is not under your home directory, with a note that file permissions are not enforced there. |
| `permissions` | Linux and macOS only, and only when some of these exist. `warn` if the config directory or `snapshots/` is wider than 700, or `session.enc` or `audit.jsonl` is wider than 600, with the `chmod` to run. Nothing is changed. |
| `node version` | Your Node version against the required minimum. `fail` if it is older than 22.18. |
| `experimental commands` | Always `warn`. Lists the commands that use request shapes never run against a live account. A `warn` does not make doctor fail. |
| `secret backend` | Which store holds the session and where, for example `file, <path>\session.enc`, or `pass, entry alexactl/session (legacy, existing entry kept; run "alexactl session migrate" to use the encrypted file store)`. A legacy `pass` store is `ok`, not a defect. If no backend can be chosen it is a `fail` carrying the list of options. |
| `key source` | File backend only. Names where the key comes from: `env (ALEXACTL_SESSION_KEY)`, `key file (<path>)` or `keyring (service alexactl)`. `fail` with the option list when no key is reachable. `warn` when `ALEXACTL_SESSION_KEY` is set and a keyring key also exists (the environment wins), when the key file is inside the config directory, or on Linux and macOS when the key file is readable by its group or others. |
| `session present` | A session exists in the active store. |
| `session age` | When it was captured. Informational, age alone does not mean it expired. |
| `session region` | The stored session matches the active region. `warn` if no region was recorded, `fail` on a mismatch. |
| `online: ...` | Skipped unless you run `alexactl doctor --online`, which runs read-only probes against Amazon. |

On a first run with a key source working but no login yet, expect `ok` for config, user agent, platform, config dir, node version and secret backend, a `warn` for experimental commands, and `[fail] session present: no session in <location>; run "alexactl login"`. Doctor then prints `Problems found.` and exits 1. That is the expected state before login. A `fail` on `secret backend` or `key source` instead means fix the key source first, using the options in the error text.

## First login

Run `alexactl login` and follow [login.md](login.md).

## Upgrade

```
npm install -g @andremmfaria/alexactl@latest
```

From a source clone, run `git pull`, `npm ci` and `npm run build`. For a deb, rpm, Windows setup, macOS pkg or Homebrew install, install the newer release file or run `brew upgrade alexactl` the same way as the first install. The stored session and config are kept. An existing `pass` entry keeps working after an upgrade.

## Uninstall

```
npm uninstall -g @andremmfaria/alexactl
```

If you used `npm link`, run `npm unlink -g @andremmfaria/alexactl` instead. For the Windows setup exe use "Installed apps" or its `unins000.exe` in the install folder (the CI smoke job checks that a silent uninstall removes the files and the PATH entry). For Homebrew run `brew uninstall alexactl`. For the macOS pkg, UNVERIFIED: no uninstaller is shipped, so remove `/usr/local/bin/alexactl` and `/usr/local/lib/alexactl` by hand and, if you want, `sudo pkgutil --forget io.github.andremmfaria.alexactl`. For a zip or tar.gz, delete the folder you unpacked. To remove local state, delete the config directory (see the table above, or `$ALEXACTL_CONFIG_DIR`), which holds `session.enc`. Remove the keyring entry named `alexactl` with your OS keyring tool (Credential Manager on Windows, Keychain Access on macOS, your Secret Service client on Linux), and the key file if you made one. If you used the legacy store, also run `pass rm alexactl/session`. Also revoke the device that login registered (default name `alexactl`) in your Amazon account's device list, as described in [login.md](login.md).

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `EACCES` on `npm install -g` | npm cannot write to the global prefix. Do not use `sudo`. Set a user prefix with `npm config set prefix ~/.local` and add `~/.local/bin` to PATH, or use a Node version manager. On Windows the default prefix is in your profile and this does not normally happen. |
| `401 Unauthorized` or `403` from `npm.pkg.github.com` | Token missing, expired, or lacking `read:packages`, or the token belongs to an account that GitHub does not accept for the package. Check the `.npmrc` scope line and token line (`~/.npmrc`, or `%USERPROFILE%\.npmrc` on Windows), and make a new token if needed. |
| `404 Not Found` for `@andremmfaria/alexactl` | The `@andremmfaria:registry=` line is missing, so npm asks the public registry. Add it. GitHub Packages also returns 404 when the token has no access. |
| `alexactl` is not recognised after install on Windows | The global npm prefix is not on PATH. Run `npm config get prefix`, add that folder to PATH and open a new terminal. |
| `doctor` shows `[fail] key source` or `[fail] secret backend` | No key is reachable. Unlock or start the OS keyring, or create a key file with `alexactl session keygen --out <file>` and set `ALEXACTL_SESSION_KEY_FILE`. Over SSH, in a container or in a scheduled task there is often no keyring. |
| `session.enc` exists but decrypting fails with a key mismatch | The active key source is not the one that wrote the file. Check for a stale `ALEXACTL_SESSION_KEY`, or restore the right key file or keyring entry. The file is not touched. Run `alexactl login` to replace it only if the key is truly gone. |
| `Failed to run pass: spawn pass ENOENT` or `pass` not found | You use the legacy `pass` store and `pass` is not installed or not on PATH. Install it as above, or move to the file store with `alexactl session migrate`. `doctor` shows this as a failed `session present` line. |
| `pass` says the store is not initialised or `gpg: decryption failed: No secret key` | Legacy store only. Run the GPG key and `pass init` steps above, and confirm `pass ls` works in the same shell. |
| `gpg: public key decryption failed` or `Inappropriate ioctl for device` over SSH, in a container or without a desktop | Legacy store only. gpg-agent has no usable pinentry. Run `export GPG_TTY=$(tty)`, then `gpgconf --kill gpg-agent`. Install a terminal pinentry (`pinentry-curses`, or `pinentry-tty`) and set `pinentry-program` in `~/.gnupg/gpg-agent.conf`. For unattended use, the file store with a key file avoids GPG entirely. |
| `doctor` says `node version` fails, or syntax errors on start | Node is older than 22.18. Check `node --version` and upgrade. |
| Login URL does not load, or the proxy cannot bind port 3350 | Another process uses the port or a firewall blocks it. Set `proxyPort` or `ALEXACTL_PROXY_PORT` to a free one. Open exactly the URL that login prints, same host and port, and not `localhost`. To reach it from another device use `--lan` or an SSH forward, see [login.md](login.md). |
