# Login

alexactl never asks for, sees, or stores your Amazon email, password, or one-time passcode. It runs a local proxy so you sign in to Amazon in your own browser, and it keeps only the session Amazon hands back. Install first: see [install.md](install.md).

## The proxy login flow

1. Run `alexactl login`.
2. alexactl starts a local HTTP proxy (default port 3350) and prints an exact URL, `http://127.0.0.1:3350/` by default (loopback only). Use exactly that URL, same host and port: `localhost` does not work. To sign in from another device, run `alexactl login --lan`, which binds and prints one LAN IPv4 address instead.
3. Open that URL in a browser and sign in to Amazon normally, including any 2FA Amazon asks for. Do not open it from a phone that has the Alexa app installed.
4. Amazon redirects back through the proxy. alexactl captures the resulting session (cookie, CSRF token, refresh token) and stores it as JSON in the `pass` entry `alexactl/session`.
5. The proxy shuts down once the session is captured.

The proxy listens over plain HTTP on one address only (loopback by default, the single `--lan` address otherwise, never all interfaces) and has no timeout. Press Ctrl+C if you change your mind. With `--lan`, your Amazon password and passcode cross the LAN in cleartext between your browser and the proxy, so use a trusted network; this is why [safety.md](safety.md) recommends a dedicated secondary account.

Two config keys change the flow: `proxyPort` (`ALEXACTL_PROXY_PORT`) and `proxyOwnIp` (`ALEXACTL_PROXY_OWN_IP`), the address printed in the URL. It must be an IPv4 literal. The default is `127.0.0.1`; a non loopback value needs `--lan` and must be an address of this machine, and with `--lan` alone the first non loopback, non link local IPv4 address is used. The `pass` entry name is `passEntryName` (`ALEXACTL_PASS_ENTRY_NAME`). See the config table in [usage.md](usage.md).

## Region

The session records the Amazon region it was captured for. The region defaults to `amazon.co.uk`. Choose another with `--region amazon.com` or `--region amazon.ie`, or persist it in `~/.config/alexactl/config.json` (or `$ALEXACTL_CONFIG_DIR/config.json`), then run `alexactl login` under that region.

alexactl refuses to use a session under a different region and exits 7 with a hint naming the right `--region`. A session stored before regions were recorded still works. It logs a warning and `doctor` reports a `warn` until you log in again.

## Refresh

Amazon cookies expire, so alexactl refreshes the session through alexa-cookie2 using the stored refresh token. A refreshed session is written back to the same `pass` entry with its region carried over. This happens only for read-only commands and for writes given `--yes` without `--dry-run`, so a dry run never rewrites the stored session. If saving the refreshed session fails, the command fails instead of continuing silently.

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
| `login check` says no session | Run `alexactl login`. Check that `pass` works with `alexactl doctor`. |
| The printed URL is not reachable from your browser | By default the proxy is reachable only at `http://127.0.0.1:<proxyPort>/` on this machine. Use `--lan` (optionally with `proxyOwnIp` set to the interface address) to reach it from another device. Check `proxyPort` is free and not blocked by a firewall. |
| `pass` errors during login or check | Make sure `pass` is installed, initialised and that gpg-agent can unlock the key. `alexactl doctor` shows whether `pass` answers. |
| CAPTCHA | See above. Do not retry in a loop. |

`alexactl doctor` is the first thing to run for any of these. It checks the config, `pass`, whether a session exists, its age and its region, all offline. `alexactl doctor --online` also runs read-only probes against Amazon.
