# Login

alexactl never asks for, sees, or stores your Amazon email, password, or one-time passcode. It runs a local proxy so you sign in to Amazon in your own browser, and it keeps only the session Amazon hands back. Install first: see [install.md](install.md).

## The proxy login flow

1. Run `alexactl login`.
2. alexactl starts a local HTTP proxy (default port 3350) and prints an exact URL, `http://127.0.0.1:3350/` by default (loopback only). Use exactly that URL, same host and port: `localhost` does not work. To sign in from another device, run `alexactl login --lan`, which binds and prints one LAN IPv4 address instead.
3. Open that URL in a browser and sign in to Amazon normally, including any 2FA Amazon asks for. Do not open it from a phone that has the Alexa app installed.
4. Amazon redirects back through the proxy. alexactl captures the resulting session (cookie, CSRF token, refresh token) and stores it encrypted in the active secret store (see "Where the session is stored" below). Before it asks you to sign in, login prints one line on stderr, `alexactl: storing the session in the <backend> backend: <location>`, where the backend is `file` or `pass` and the location is the `session.enc` path or the `pass` entry name.
5. The proxy shuts down once the session is captured.

The proxy listens over plain HTTP on one address only (loopback by default, the single `--lan` address otherwise, never all interfaces) and gives up after `proxyTimeoutMs` (`ALEXACTL_PROXY_TIMEOUT_MS`, default 600000 ms, 10 minutes): it stops the proxy, frees the port and exits with a `Login timed out` error, and nothing is stored. Press Ctrl+C sooner if you change your mind. With `--lan`, your Amazon password and passcode cross the LAN in cleartext between your browser and the proxy, so use a trusted network; this is why [safety.md](safety.md) recommends a dedicated secondary account.

The proxy accepts one concrete IPv4 host address and nothing else. `0.0.0.0` (all interfaces), the broadcast address `255.255.255.255` and multicast addresses (`224.0.0.0` to `239.255.255.255`) are rejected, and so is any non loopback address unless `--lan` is given. `--lan` together with a loopback `proxyOwnIp` is plain loopback: it is not treated as a LAN listener.

Two config keys change the flow: `proxyPort` (`ALEXACTL_PROXY_PORT`) and `proxyOwnIp` (`ALEXACTL_PROXY_OWN_IP`), the address printed in the URL. It must be an IPv4 literal. The default is `127.0.0.1`; a non loopback value needs `--lan` and must be an address of this machine, and with `--lan` alone the first non loopback, non link local IPv4 address is used. The session store is chosen by `secretBackend` (`ALEXACTL_SECRET_BACKEND`) and, for the legacy store, `passEntryName` (`ALEXACTL_PASS_ENTRY_NAME`). See the config table in [usage.md](usage.md).

## Which URL works

The proxy only answers a browser whose `Host` header is exactly the address it was started with, written as `<ip>:<port>`. Anything else falls through to a page that looks like Amazon but is wrong, not to an error. So:

- Default: open `http://127.0.0.1:<proxyPort>/` on the same machine. `localhost`, `[::1]` and the machine's host name all fail.
- `--lan`: open `http://<the printed IP>:<proxyPort>/` from the other device. A host name, an mDNS name (`machine.local`) or a second address of the machine fails the same way. The first time, your OS firewall may ask whether to allow incoming connections.
- A `proxyOwnIp` that is set to something other than a loopback address needs `--lan`, otherwise login stops with an error naming the flag. A hostname or an IPv6 value is rejected.
- If the port is already in use, login fails with a message naming the port instead of waiting. On a shared host another local user could take the port first, so do not treat loopback as a boundary between users.

### From a machine with no browser, over SSH

Forward a local port on the laptop to the loopback proxy on the server. The local port must be the same number as `proxyPort`, because the browser sends that port in its `Host` header and the proxy compares it to its own:

```
ssh -L 3350:127.0.0.1:3350 user@server
```

Then run `alexactl login` on the server and open `http://127.0.0.1:3350/` in the browser on the laptop. If port 3350 is busy on the laptop, free it rather than choosing another local port. A different local port still connects but silently misroutes to the wrong page. If you changed `proxyPort`, use that number on both sides.

## Where the session is stored

The session is stored by one of two backends, chosen once per run by `secretBackend` (`auto`, `file` or `pass`, default `auto`, also `ALEXACTL_SECRET_BACKEND`). `file` and `pass` never fall back to each other.

| Backend | Where | Notes |
|---|---|---|
| `file` | `session.enc` in the config directory (`~/.config/alexactl` on Linux and macOS, `%LOCALAPPDATA%\alexactl` on Windows) | AES-256-GCM. The key comes from `ALEXACTL_SESSION_KEY`, then `ALEXACTL_SESSION_KEY_FILE`, then the OS keyring (service `alexactl`). See [install.md](install.md). Works on every platform. |
| `pass` | The `pass` entry named by `passEntryName` (default `alexactl/session`) | Legacy, Linux and macOS only, never Windows. An existing entry keeps working and is refreshed in place. |

With `auto`, an existing `session.enc` wins, then an existing `pass` entry (on Linux and macOS), then a `pass` store when `ALEXACTL_PASS_ENTRY_NAME` is set in the environment and the `pass` command answers (a `passEntryName` in `config.json` does not count as explicit), and otherwise a new install uses the file store. If no key source works, login stops before you sign in, writes nothing and lists the options. With `secretBackend` set to `file` there is no such check up front, so the first save fails instead. `alexactl doctor` reports the chosen backend and its location.

### Move a `pass` session to the file store

`session migrate` is an explicit, one way copy. It does nothing without `--yes`, it never touches Amazon, and it is not part of login:

```
alexactl session migrate
alexactl session migrate --yes
alexactl session migrate --yes --remove-source --confirm alexactl/session
```

The first line is a dry run that prints what would happen and creates no key. The second reads the `pass` entry, encrypts it into `session.enc` (creating the key first when the key source can, which only the keyring can), reads it back and compares it, and leaves the `pass` entry in place. It refuses to replace an existing `session.enc` unless you add `--overwrite`. The third also runs `pass rm -f` on the old entry after verification, but only with `--confirm` followed by the exact entry name. That removal is effectively irreversible, although a pass git history may still hold a copy.

## Region

The session records the Amazon region it was captured for. The region defaults to `amazon.co.uk`. Choose another with `--region amazon.com` or `--region amazon.ie`, or persist it in `config.json` in the config directory (`~/.config/alexactl` on Linux and macOS, `%LOCALAPPDATA%\alexactl` on Windows, or `$ALEXACTL_CONFIG_DIR`, which must be absolute; a trailing slash is stripped), then run `alexactl login` under that region.

alexactl refuses to use a session under a different region and exits 7 with a hint naming the right `--region`. A session stored before regions were recorded still works. It logs a warning and `doctor` reports a `warn` until you log in again.

## Refresh

Amazon cookies expire, so alexactl refreshes the session through alexa-cookie2 using the stored refresh token. A refreshed session is written back to the same store with its region carried over. This happens only for read-only commands and for writes given `--yes` without `--dry-run`, so a dry run never rewrites the stored session and never creates a key. If saving the refreshed session fails, the command fails instead of continuing silently. Two alexactl processes that refresh at the same moment can each save, and the last writer wins, so an older refresh token can land on disk. If that happens, log in again.

Log in once and reuse the session. Each fresh login can register another device on the account, named by `deviceAppName` (default `alexactl`). To revoke a session, deregister that device in the Amazon account's device list.

## Check the session

```
alexactl login check
```

This reports whether a session is stored and when it was captured. It never prints the session's contents. With no session it exits 1 and prints `Run "alexactl login"`. Session age alone does not mean the session has expired.

## CAPTCHA

If Amazon shows a CAPTCHA during the proxy flow, alexactl does not attempt to solve or bypass it. The command fails, is not retried, and tells you to retry later or sign in through the official Alexa app first. Treat a CAPTCHA as a signal to stop.

## Troubleshooting

| Symptom | What to do |
|---|---|
| Exit 2, `AUTH_EXPIRED` | No session, or Amazon rejected it. Run `alexactl login`. |
| Exit 3, `ENDPOINT_RETIRED` | A retired endpoint, or an ambiguous 403 that may also mean an expired session. Run `alexactl login check` and a read-only command such as `alexactl inventory` to tell them apart. |
| Exit 7, `CONFIG` | Bad config, an unknown region, or a session captured for another region. Use the `--region` the hint names, or log in again under the active region. |
| `login check` says no session | Run `alexactl login`. Check the secret backend and key with `alexactl doctor`. |
| The printed URL is not reachable from your browser | By default the proxy is reachable only at `http://127.0.0.1:<proxyPort>/` on this machine. Use `--lan` (optionally with `proxyOwnIp` set to the interface address) to reach it from another device, or forward the port over SSH with the same local port. Check `proxyPort` is free and not blocked by a firewall. |
| The page after opening the URL looks like Amazon but is wrong | The host or port in the address bar is not exactly the printed one (`localhost`, a host name, or an SSH forward on a different local port). Use the printed URL unchanged. |
| An error about the session key, keyring or `session.enc` | The file store cannot get its key. Run `alexactl doctor`, then see the key sources in [install.md](install.md). A key mismatch means a stale `ALEXACTL_SESSION_KEY` or the wrong key file, and the file is left untouched. |
| `pass` errors during login or check | Legacy store only. Make sure `pass` is installed, initialised and that gpg-agent can unlock the key, or move to the file store with `session migrate`. |
| `Login timed out after 600 seconds` | Nobody finished the sign-in in time. Run `alexactl login` again, or raise `proxyTimeoutMs`. |
| CAPTCHA | See above. Do not retry in a loop. |

`alexactl doctor` is the first thing to run for any of these. It checks the config, the secret backend and key source, whether a session exists, its age and its region, all offline. `alexactl doctor --online` also runs read-only probes against Amazon.
