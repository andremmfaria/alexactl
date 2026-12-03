# Where the unofficial Alexa API knowledge comes from

Research date: 2026-12-01. Scope: open source clients of the unofficial Amazon Alexa web/app API (device list, smart home, routines/behaviors, groups, GraphQL, login/cookie/token auth), where each got its API knowledge, and what alexactl could reuse. Method: web_search and web_extract on READMEs, plus raw source of alexa-cookie (`alexa-cookie.js`), alexa-remote (`alexa-remote.js`) and alexapy (`const.py`, `alexalogin.py`) fetched with curl, and GitHub, GitLab, npm and PyPI metadata via `gh`, `curl` and `npm view`. Claims are tagged **[confirmed]** (stated in the cited source text or visible in fetched source) or **[inferred]** (my deduction from evidence). Existing alexactl findings in `docs/todo.md` and `docs/research/alexa-api-fixes.md` were read and are not repeated in full; they are cited where they matter.

## Summary

No project publishes a first-hand, reproducible method for how the API was learned. Every README or source header I read credits other projects, not a capture session. The lineage is a single chain: thorsten-gehrig's shell script (2017 blog) inspired the openHAB binding, soef's ioBroker adapter and then Apollon77's alexa-remote and alexa-cookie, and almost everything else (alexapy, alexa_media_player, node-red, MQTT bridges, Go and Rust CLIs) is built on those. So independent verification of the spec is thin: most clients converge because they copy each other, not because they captured traffic independently. The one explicit statement of method is that the app login flow was reproduced by proxying the login "very similar to how a mobile app would", with the user agents and constants in the source pointing at the iOS Alexa app (inferred, no source says APK decompilation or mitmproxy). The GraphQL surface (`/nexus/v1/graphql`) has no documented origin anywhere I found. For alexactl, keep alexa-remote2 and alexa-cookie2 as the runtime reference, treat alexapy as the best readable spec for GraphQL mutations, and port only small, well understood pieces (login registration and GraphQL documents) if an in-house client is built. Do not copy long query text blindly: licenses are permissive, but the shapes drift and are undocumented.

## 1. Library table

Last activity is the latest push or release date observed on 2026-12-01 (GitHub `pushed_at` can include non-code pushes; where I checked the last commit it is noted).

| Library | Language | Maintenance | Last activity | License | Covers |
|---|---|---|---|---|---|
| [alexa-remote2 (repo Apollon77/alexa-remote)](https://github.com/Apollon77/alexa-remote) | JS (Node) | Active, 8.1.1 | npm modified 2026-08-15; last commit 2026-08-15 | MIT | Devices, TTS, sequences, notifications, lists, smart home (phoenix plus GraphQL list), groups (phoenix), behaviors/routines, HTTP/2 push, DND, cookie refresh |
| [alexa-cookie2 (repo Apollon77/alexa-cookie)](https://github.com/Apollon77/alexa-cookie) | JS | Active, 5.0.6 | npm modified 2026-08-15; repo push 2026-11-01 | MIT | Login proxy, app device registration, refresh token, cookie exchange, macDms |
| [soef/alexa-cookie](https://github.com/soef/alexa-cookie) | JS | Dead | 2024-01-25 | MIT | Original cookie library that Apollon77 forked |
| [adn77/alexa-cookie-cli](https://github.com/adn77/alexa-cookie-cli) | JS binary | Maintained lightly | 2026-07-07 | None declared | Wraps alexa-cookie, prints refresh token |
| [thorsten-gehrig/alexa-remote-control](https://github.com/thorsten-gehrig/alexa-remote-control) | Shell, curl, jq | Maintained | 2026-09-05 | Apache-2.0 | Device list, TTS, sequences, music, bluetooth, multiroom, routines by name, refresh token auth |
| [ioBroker.alexa2](https://github.com/Apollon77/ioBroker.alexa2) | JS | Active | 2026-09-19 | MIT | ioBroker adapter over alexa-remote2: echo states, smart home, routines, lists, contacts |
| [node-red-contrib-alexa-remote2](https://github.com/586837r/node-red-contrib-alexa-remote2) | JS | Stale | 2022-12-10 (npm 3.10.4, 2022-05-11) | MIT | Node-RED nodes over alexa-remote2 |
| [alexa-remote-mqtt](https://github.com/hobbyquaker/alexa-remote-mqtt) | JS | Active (per README, version 2.x) | not checked | not checked | MQTT bridge over alexa-remote2 |
| [alexa_media_player](https://github.com/alandtse/alexa_media_player) | Python (Home Assistant) | Active, 5.23.0 | 2026-12-01 | Apache-2.0 | Media players, TTS, announcements, alarms, lists, DND, smart home discovery via alexapy, GraphQL migration in progress |
| [alexapy](https://gitlab.com/keatontaylor/alexapy) (PyPI alexapy 1.40.0) | Python | Active | GitLab activity 2026-11-30; PyPI upload 2026-11-30 | Apache-2.0 (PyPI metadata, file header SPDX) | Login (proxy and refresh), devices, GraphQL queries and mutations (`forgetEndpoint`, endpoint enablement, groups), push |
| [openHAB Amazon Echo Control binding](https://github.com/openhab/openhab-addons/tree/main/bundles/org.openhab.binding.amazonechocontrol) | Java | Active | 2026-11-29 | EPL-2.0 (repo level) | Devices, TTS, routines, smart home, push, own login servlet |
| [buddyh/alexa-cli](https://github.com/buddyh/alexa-cli) | Go | Active | 2026-10-22 | MIT | CLI: devices, speak, text command, announce; auth through alexa-cookie-cli token |
| [xeb/alexa-cli](https://github.com/xeb/alexa-cli) | Rust | New, small | 2026-11-02 | MIT | AVS ask path plus unofficial devices, announce, say, history with its own login |
| [Shereef/Python-Delete-Alexa-Devices](https://github.com/Shereef/Python-Delete-Alexa-Devices) | Python | Small | 2026-09-25 | MIT | Phoenix delete and GraphQL device listing |
| [sfnis/AlexaRemoveDevices](https://github.com/sfnis/AlexaRemoveDevices) | PowerShell | Small | 2026-08-12 | MIT | `forgetEndpoint` deletion, routine delete notes |
| [jonwilliams84/cli-anything-alexa](https://github.com/jonwilliams84/cli-anything-alexa) | Python | New | 2026-11-28 | MIT | Group GraphQL, endpoints, routines over alexapy |
| noelportugal/alexa-reminders | JS | Retired | per README | MIT | Reminders only, now points to alexa-remote2 |

Not found: no maintained Java client outside openHAB, no standalone Go or Rust library with its own independent spec (buddyh and xeb are CLIs that shell out or reuse the same auth lineage). The old "amazon-alexa-shell" name did not resolve to a distinct project in my searches; the closest is thorsten-gehrig's shell script and its adn77 fork. Marked unknown. The `alexa-remote` npm name (pre alexa-remote2) is the same repo as alexa-remote2 (the npm package of the same repo is named alexa-remote2). The ioBroker.alexa2 and node-red projects add no API knowledge of their own beyond alexa-remote2 as far as I could see (inferred).

Official Amazon docs exist but do not cover this: the [Alexa Smart Home Skill and add-ons docs](https://developer.amazon.com/en-US/docs/alexa/smarthome/understand-the-smart-home-skill-api.html) are for device makers who run a cloud and expose devices to Alexa, not for a customer controlling their own account. Login with Amazon, the Alexa Voice Service and the Alexa Skills Kit are likewise built around vendor-registered security profiles and skills. None of them offers account-level device inventory, group editing, deregistration or routine CRUD for the customer's own Alexa account (inferred from the doc scope and from the fact that every client below goes around them). I could not retrieve the Login with Amazon and AVS overview pages (404 on the guessed URLs), so that part rests on the Smart Home page I did read plus general knowledge; mark as medium confidence.

## 2. Provenance of the API knowledge, per library

### thorsten-gehrig/alexa-remote-control (the root)

- The 2017 blog post is the origin cited by others. The openHAB binding README: "The idea for writing this binding came from this blog: https://blog.loetzimmer.de/2017/10/amazon-alexa-hort-auf-die-shell-echo.html" **[confirmed]**. Source: https://raw.githubusercontent.com/openhab/openhab-addons/main/bundles/org.openhab.binding.amazonechocontrol/README.md
- How the author found the endpoints: the blog text I could extract does not state it. It mentions looking at what the Alexa web app does implicitly (routine "Töne" entries to discover sound names) but gives no capture method. **Unknown.** Source: https://blog.loetzimmer.de/2017/10/amazon-alexa-hort-auf-die-shell-echo.html
- The 2021 update says the new login flow was found by others: "Michael Geramb of openHAB and Ingo Fischer of ioBroker came up with the idea to proxy the login to Amazon very similar to how a mobile app would", producing alexa-cookie2, and "some inner workings have been discovered by people smarter than me" **[confirmed]**. Source: https://blog.loetzimmer.de/2021/09/alexa-remote-control-shell-script.html
- The repo README documents the `REFRESH_TOKEN` setting and points to adn77/alexa-cookie-cli **[confirmed]**. Source: https://github.com/thorsten-gehrig/alexa-remote-control

### openHAB Amazon Echo Control binding

- Idea from the loetzimmer blog; websocket push technical information "came from Ingo" (Apollon77) **[confirmed]**; "This binding uses the same API as the Web-Browser-Based Alexa site... it simulates a user which is using the web page" **[confirmed]**. Source: openHAB README URL above.
- alexa-remote's changelog credits the openHAB binding's `Connection.java` as the source for `createNotification`/delete, and the "Proxy idea from OpenHab-Addon" **[confirmed]**. Sources: https://github.com/Apollon77/alexa-remote and https://github.com/Apollon77/alexa-cookie (README "Partly based on...").
- Capture method (devtools, proxy, APK): not stated. **Unknown.**

### alexa-cookie / alexa-cookie2 (Apollon77, from soef)

- README: "Partly based on Amazon Alexa Remote Control (PLAIN shell) and alexa-remote-control and the Proxy idea from OpenHab-Addon. Also the new way to refresh cookie and all needed changes were developed in close cooperation with @mgeramb" **[confirmed]**. Source: https://github.com/Apollon77/alexa-cookie
- README: since 2.0 the proxy approach was changed to be "more 'as the Amazon mobile Apps' which registers a device at Amazon and uses OAuth tokens to handle the automatic refresh" **[confirmed]**. `macDms` returned since 4.0.0 "needed to use the Push Connection (alexa-remote library)" **[confirmed]**. Changelog lines: "adn77 Update Login Flow to use match to most current Alexa App flow using code auth"; "Update some request meta data to match current Alexa Apps"; "Update some version details to sync with Alexa App" **[confirmed]**. Source: same README.
- Source constants in `alexa-cookie.js` (fetched from raw GitHub): `apiCallUserAgent = 'AmazonWebView/Amazon Alexa/2.2.651540.0/iOS/18.3.1/iPhone'`, `device_type: 'A2IVLV5VM2W81'`, `client_domain: 'DeviceLegacy'`, `code_verifier` (PKCE), `POST /auth/register`, `/ap/exchangetoken/cookies`, `/ap/signin` **[confirmed]**. Source: https://raw.githubusercontent.com/Apollon77/alexa-cookie/master/alexa-cookie.js
- Inference: the constants mirror the iOS Alexa app's requests, so the flow was most likely reproduced from observed app traffic or an app-flow emulation. No source says how (no mention of mitmproxy, APK or decompilation in the README or the `alexa-cookie.js` and `proxy.js` comments I grepped) **[inferred]**. The proxy itself is a man-in-the-middle of Amazon's web login that rewrites hosts and captures the OAuth code, so the user types credentials into Amazon's real page through the proxy.
- Ongoing maintenance is reactive: version strings are bumped when Amazon changes behavior, with community reports in issues (for example Sentry IDs in the changelog). Source: README changelog.

### alexa-remote / alexa-remote2 (Apollon77, from soef)

- README: "Partly based on Amazon Alexa Remote Control (PLAIN shell) and alexa-remote-control and OpenHab-Addon" **[confirmed]**; `noelportugal/alexa-reminders` is credited as the source for `createNotification` (the README links the exact line) **[confirmed]**; "Versions by soef" precede Apollon77's. Source: https://github.com/Apollon77/alexa-remote
- Source header: `officialUserAgent = 'AppleWebKit PitanguiBridge/2.2.595606.0-[HARDWARE=iPhone14_7][SOFTWARE=17.4.1][DEVICE=iPhone]'`, which is the iOS app's WebView bridge user agent **[confirmed]** in source; clients and marketplace id `A1PA6795UKMFR9` with `clientId: 'AlexaApp'` appear in list calls **[confirmed]**. The inference that the app traffic was observed is **[inferred]**. Source: https://raw.githubusercontent.com/Apollon77/alexa-remote/master/alexa-remote.js
- The v8 changelog states that the lists and smart home APIs were moved to "the latest Amazon changes" and added `getSmarthomeDevicesV2`, `getListsV2` and so on, with deprecated V1 methods mapped on a best effort basis **[confirmed]**. The GraphQL query for endpoints sits in the source as a template literal (`SmartHomeEndpointsGraphQlQuery`, posted to `/nexus/v1/graphql`) **[confirmed]**, with no comment on where the schema came from. How the schema was discovered: **unknown**; the natural reading is that the Alexa web app and mobile app call it, so it could be read from browser devtools or JS bundles **[inferred, not stated]**.
- Behaviors/routines: `executeAutomationRoutine` and the `Routines-Version` header are in source; the header value matches alexactl's findings in `docs/research/alexa-api-fixes.md`. No provenance for the routine JSON format is stated.

### alexapy (Keaton Taylor, now alandtse) and alexa_media_player

- `alexalogin.py` header: "This file could not have been written without referencing MIT code from https://github.com/Apollon77/alexa-remote." **[confirmed]**. Source: https://gitlab.com/keatontaylor/alexapy/-/raw/dev/alexapy/alexalogin.py
- alexa_media_player README: "unofficial Alexa API... this mimics the Alexa app but Amazon may cut off access at anytime" and "Originally inspired and created by Keaton Taylor" **[confirmed]**. Source: https://raw.githubusercontent.com/alandtse/alexa_media_player/dev/README.md
- `const.py` contains GraphQL documents including `GQL_FORGET_ENDPOINT` (`mutation ForgetEndpoint($input: ForgetEndpointInput!) { forgetEndpoint(forgetEndpointInput: $input) { endpointId } }`) and `setEndpointEnablement` **[confirmed]**. No comment attributes the origin. Source: https://gitlab.com/keatontaylor/alexapy/-/raw/dev/alexapy/const.py
- The current GraphQL migration is driven by users and contributors debugging Amazon breakage. Issue 3705 (titled with "[Amazon User-Agent bump] [Amazon /api/phoenix deprecation]") shows a contributor posting a patched integration ("AMP-5.23.0-GraphQL-Patch.zip") tested on amazon.ca, and reports `POST /nexus/v1/graphql` returning 403 text/html when the modern "AmazonWebView" identity flags are off **[confirmed]** from the issue text. Source: https://github.com/alandtse/alexa_media_player/issues/3705 and https://github.com/alandtse/alexa_media_player/issues/3710. Provenance of the queries themselves (devtools capture vs app traffic) is not stated. **Unknown.**
- Login: alexa_media_player depends on `authcaptureproxy` (manifest `loggers`) for the browser based login capture **[confirmed]** from `manifest.json`; alexapy also implements refresh using the app registration data seen in `alexalogin.py` (large file, I only grepped it). Source: https://github.com/alandtse/alexa_media_player (manifest).

### Go and Rust CLIs

- buddyh/alexa-cli (Go): "uses Amazon's unofficial API (the same one the Alexa app uses)"; `alexacli auth` downloads adn77/alexa-cookie-cli; credits alexa-cookie-cli, alexa-cookie2, alexa-remote-control ("Bash implementation that documented the API") and alexa_media_player **[confirmed]**. So its API knowledge is second hand. Source: https://github.com/buddyh/alexa-cli
- xeb/alexa-cli (Rust): the README snippet says the device path "uses the unofficial alexa.amazon.com behaviors API (the same one Home Assistant's Alexa Media Player uses)" and a separate one-time login that mints a durable refresh token **[confirmed]** (search result excerpt; I did not read the full README or source). How it implements login: **not verified**. Source: https://github.com/xeb/alexa-cli

### Delete and groups side projects (via existing alexactl research)

- Shereef/Python-Delete-Alexa-Devices, sfnis/AlexaRemoveDevices and jonwilliams84/cli-anything-alexa are summarized in `docs/research/alexa-api-fixes.md` (read in this task, not re-fetched). That doc states `cli-anything-alexa` `groups.py` is the source for the GraphQL group documents and carries the author's "live-learned gotchas" in comments, so its provenance is trial and error against a live account **[confirmed in that doc, not re-verified here]**.

### node-red-contrib-alexa-remote2

- Wraps alexa-remote2; no API knowledge of its own (inferred from its name and npm repository; I did not read its source). Last npm release 3.10.4 on 2022-05-11.

## 3. Reuse versus reference

- **Reuse directly (as dependency)**: alexa-remote2 and alexa-cookie2 (MIT). Already used. Risk: both are callback-style CJS without types, and alexa-remote2 still routes smart home state through `/api/phoenix/state` (see `alexa-api-fixes.md`).
- **Port candidates (small, license compatible)**: the alexa-cookie2 registration and token exchange (PKCE code flow, `/auth/register`, `/ap/exchangetoken/cookies`, refresh by `refreshAlexaCookie`) is a few hundred lines and the most valuable thing to own, since it is the part nothing officially documents. MIT allows porting with the copyright notice kept. GraphQL documents from alexapy `const.py` (Apache-2.0, needs license notice and NOTICE handling if copied verbatim) are better re-derived as small typed queries validated against live responses, which also avoids copying long text. [inferred; this is not legal advice]
- **Reference only**: thorsten-gehrig shell script (Apache-2.0, documents the sequence command catalog and header requirements), openHAB Java binding (EPL-2.0, copyleft style weak, do not copy code; useful for read of endpoint behavior and push), alexa_media_player (Apache-2.0, issue threads are the best early warning for Amazon breakages), buddyh and xeb CLIs (second hand knowledge).
- **Little value**: node-red-contrib-alexa-remote2, ioBroker.alexa2 (thin layers; the ioBroker README is useful as a feature checklist of what alexa-remote2 exposes), noelportugal/alexa-reminders (retired).

## 4. Legal and ToS notes

- Amazon sources (not the projects) are what matter. The [Alexa Terms of Use](https://www.amazon.com/gp/help/customer/display.html?nodeId=201809740) limit use to personal and non-commercial use and point to the Conditions of Use and the Acceptable Use Policy **[confirmed]**. The [Conditions of Use](https://www.amazon.com/gp/help/customer/display.html?nodeId=GLSBYFE9MGKKQXXM) prohibit "data mining, robots, or similar data gathering and extraction tools" and, for Amazon Software, reverse engineering or bypassing security **[confirmed, from the search excerpt]**. The [Developer Services Agreement](https://developer.amazon.com/support/legal/da) also bars reverse engineering of Program binaries and unauthorized access to Amazon systems **[confirmed, excerpt]**, but it applies to enrolled developers.
- Whether a customer driving their own account through the app API breaches these terms is a legal question I did not resolve; I found no case law or Amazon statement on it. Treat it as a ToS risk (account action), not as a criminal risk (inferred; unverified).
- Project disclaimers: alexa-cookie and alexa-remote READMEs say names are trademarks, "no affiliation", "personal project... spare time"; the openHAB README says the binding "can break if Amazon changes the web site"; buddyh says it "may break at any time" and "use at your own risk"; alexa_media_player says "Amazon may cut off access at anytime" **[confirmed]**. None cites a specific Amazon ToS clause or reports an enforcement action. I found no source in this pass reporting account bans specifically from these libraries (not searched exhaustively). A rate limit signal exists: alexa_media_player issue 3064 reports GraphQL "Too many requests" when two integrations share an account (cited from `patterns-and-libs.md`, not re-fetched).
- The login flow requires the user's real credentials entered on Amazon's page through a local MITM proxy. Anything that stores refresh tokens or cookies is storing a long lived account credential (macDms, refresh token); alexactl already treats them as secrets.
- Why official routes do not substitute: see the note under the table (device vendor APIs, vendor registered security profiles). Alexa+ also changes the assistant model; a 2026 discussion on alexa_media_player reports mixed compatibility of cookie based tools with Alexa+ accounts (https://github.com/alandtse/alexa_media_player/discussions/3264, a summary of unclear authorship, flag as less certain).

## 5. Recommendations for alexactl

1. Keep alexa-remote2 and alexa-cookie2 behind the existing adapter boundary and pin exact versions (already in `todo.md`). They remain the only maintained, documented-by-use implementation of the login and push stacks.
2. If an in-house client is built, start with the narrow, stable-by-evidence pieces and own them: (a) GraphQL over HTTPS with the stored cookie, CSRF and a configurable app-like User-Agent (the 403 reports in issues 3705 and 3710 tie success to the "AmazonWebView"/app identity), (b) the registration and refresh flow ported from alexa-cookie2 under MIT, (c) typed zod wire schemas recorded from live responses. Leave push (HTTP/2) and the sequence command catalog to the libraries.
3. Do not treat any source as ground truth for write shapes. Provenance is mostly second hand and copied between projects, so each write needs a live check on a throwaway as `todo.md` already plans. A write that two projects agree on may simply be the same copy.
4. Watch alexa_media_player issues 3705, 3710 and PR 3761, alexapy merge request !526 and alexa-remote issue 319 as the leading indicators of Amazon changes; the GraphQL state query text is still unretrieved here and in `alexa-api-fixes.md`.
5. Do not copy long GraphQL documents verbatim from alexapy; rewrite the minimal selection set you need and test against your account. If something is copied, carry the Apache-2.0 notice.
6. Record your own provenance for any new endpoint (how captured, date, marketplace, account type) in a doc such as this one. No upstream project does, which is the main gap in the ecosystem.
7. Open question for the owner: ToS risk is accepted but unquantified. Keep the safety features (dry runs, rate limiting, audit log) and avoid anything that looks like bulk or commercial use.

## Confidence

- High: lineage and credits (README text of openHAB, alexa-cookie, alexa-remote, alexapy header, buddyh); registration constants in alexa-cookie.js; licenses and last activity numbers (GitHub, npm, PyPI, GitLab APIs on 2026-12-01).
- Medium: iOS app origin of constants (inferred from user agent strings); official docs do not cover account level control (read one Smart Home page, others 404).
- Could not verify: how any project originally captured the traffic (devtools, mitmproxy, APK, JS bundles); origin of the `/nexus/v1/graphql` schema and the `forgetEndpoint` mutation; xeb/alexa-cli login internals; alexa-remote-mqtt license and activity; Amazon enforcement history; the "amazon-alexa-shell" candidate; Login with Amazon and AVS doc pages; whether the Alexa Terms of Use schedule or Acceptable Use Policy mention third party clients.

## Sources

- https://github.com/Apollon77/alexa-cookie (README, changelog), https://raw.githubusercontent.com/Apollon77/alexa-cookie/master/alexa-cookie.js
- https://github.com/Apollon77/alexa-remote (README, changelog), https://raw.githubusercontent.com/Apollon77/alexa-remote/master/alexa-remote.js
- https://github.com/Apollon77/ioBroker.alexa2 and its raw README
- https://github.com/thorsten-gehrig/alexa-remote-control, https://blog.loetzimmer.de/2017/10/amazon-alexa-hort-auf-die-shell-echo.html, https://blog.loetzimmer.de/2021/09/alexa-remote-control-shell-script.html
- https://raw.githubusercontent.com/openhab/openhab-addons/main/bundles/org.openhab.binding.amazonechocontrol/README.md
- https://gitlab.com/keatontaylor/alexapy (raw `alexapy/const.py`, `alexapy/alexalogin.py`), https://pypi.org/pypi/alexapy/json
- https://raw.githubusercontent.com/alandtse/alexa_media_player/dev/README.md, https://github.com/alandtse/alexa_media_player/issues/3705, /issues/3710, /discussions/3264
- https://github.com/buddyh/alexa-cli, https://github.com/xeb/alexa-cli, https://github.com/hobbyquaker/alexa-remote-mqtt, https://github.com/noelportugal/alexa-reminders (search excerpts)
- https://github.com/adn77/alexa-cookie-cli, https://github.com/soef/alexa-cookie, https://github.com/586837r/node-red-contrib-alexa-remote2 (GitHub metadata)
- https://www.amazon.com/gp/help/customer/display.html?nodeId=201809740, https://www.amazon.com/gp/help/customer/display.html?nodeId=GLSBYFE9MGKKQXXM, https://developer.amazon.com/support/legal/da, https://developer.amazon.com/en-US/docs/alexa/smarthome/understand-the-smart-home-skill-api.html
- Local: `docs/todo.md`, `docs/research/alexa-api-fixes.md`, `docs/research/patterns-and-libs.md` (second hand citations of Shereef, sfnis, cli-anything-alexa, alexa-mcp)
