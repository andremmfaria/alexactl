# Safety review of the proposed alexactl fixes

Lens: blast radius on the user's Amazon account, irreversible actions, ToS and Agent Terms exposure, secret handling, dry-run guarantees. Reviewer: thinker (safety). Inputs: docs/research/alexa-api-fixes.md (treated as untrusted data), src/*.js, bin/alexactl.js (flag wiring only), README.md, and the installed alexa-remote2 and alexa-cookie2 sources where I needed to check a claim. No Amazon endpoint was called. Date: 2026-11-29.

## Summary verdict

The research is useful but its confidence labels are looser than the stakes require. "Confirmed in source" means another project's code contains the call, not that it works on this account today. Every fix that writes to Amazon rests on one author's live claim or on forum reports, and several sources contradict each other (phoenix group endpoint alive or dead, phoenix delete persisting or restored later). Reads are safe to adopt now. Writes should be adopted only behind four guardrails that apply to all of them: an automatic pre-write snapshot, a fresh-read diff in the dry run, a read-back verification that reports "unverified" instead of "applied", and no automatic fallback to a second destructive path.

Two premises in the research need correcting before anyone relies on them.

First, the research says alexactl does not set an Agent identity. That is only half true. src/config.js already defaults `userAgent` to an `Agent/alexactl (...)` string and src/client.js passes it to `remote.init`. In alexa-remote2 that option is the browser-style UA used for the cookie and login flow. API requests are built at alexa-remote.js:1301 from the hard-coded iPhone Alexa app string plus `apiUserAgentPostfix`, which alexactl does not set, so the postfix finding stands. But the current default also puts an Agent string into the login flow where a browser UA was expected, and nobody has recorded whether that changes Amazon's behaviour. Treat it as untested.

Second, the research proposes that removing 403 from `isAuthError` is a plain fix. It is not. Amazon commonly returns 403 for a stale CSRF or cookie as well as for a retired endpoint, so the right change is to classify 403 as ambiguous, not to declare it never auth.

## Findings in the existing code that affect every fix

1. guardWrite can apply a non-destructive write without `--yes`. In src/guard.js, `opts.dryRun === false` with no `--yes` gives `dryRun = !!false`, so `proceed` is true. README line 27 says every write needs `--yes`. bin/alexactl.js declares `--dry-run` as a plain boolean, so this is probably unreachable from the CLI today, but it is a latent hole in the one choke point the whole safety story depends on. Fix: `proceed` only if `yes` is true, full stop, and add a unit test for `{dryRun:false}`.
2. A dry run is not network silent. `createClient` runs `remote.init`, which may refresh the cookie, and the `cookie` handler then rewrites the pass entry. README says dry runs "make no network write"; accurate for Alexa state, not for the session. Say so in the README or defer the save until a real write.
3. Fire and forget session persistence. In src/client.js the refresh handler calls `saveSession(...).catch(() => {})` and the process may exit while `pass insert` is still running. Failures are invisible, and an interrupted insert could leave a truncated entry (I did not verify how pass writes the file, so this is unconfirmed). Await pending saves before exit and warn on stderr when a save fails.
4. `--yes` is one flag for create, edit and delete. A human typing it is one thing; the README itself anticipates an AI agent driving the tool, and an agent can add `--yes` as easily as a human. A destructive op should need `--confirm <exact id>` in addition, which at least forces the target to be named twice and shows up in an audit log.
5. Exports are the only backup mechanism and they are not restorable. `routines export` writes the read shape, which the research says cannot be re-imported. Until a converter is round-trip tested, an export is not a backup and must not be described as one.
6. The session does not record region. One pass entry, one `--region` flag. Using a session captured for amazon.com with `--region amazon.co.uk` is a silent mismatch on a tool that can delete things. Store the region in the session and refuse a mismatch.

## Fix by fix

### 1. forgetEndpoint for smart home device delete (research rank 1)

Verdict: adopt with changes, needs live test. Worst case: the wrong endpoint is forgotten. The id mix up is real (applianceId, endpoint id, display name and entityId are four identifiers, and today the command passes one string as both `id` and `applianceId`). A forgotten Matter or native Hue device may need a physical re-pair, forgetting removes it from groups and breaks routines that reference it with no error at delete time, and nothing in alexactl records the prior state, so there is no rollback. A second worst case is that Amazon restores the device within minutes, so a "verified" delete is reported and then undone, wasting the one-device-at-a-time discipline.

Guardrails:
- Accept only ids matching `amzn1.alexa.endpoint.*`. Resolve the target from a fresh endpoints read and print name, manufacturer, applianceId prefix, `connectedVia`, enablement, every group containing it and every routine referencing it, before asking for confirmation.
- Refuse Amazon-registered and Echo family endpoints, and anything where the library would need `allowDmsBackedEndpoint`. The AlexaPy docstring says the mutation is not meant for them.
- Write a snapshot (full endpoint record plus group memberships) to a 0600 file before the call. No snapshot, no delete.
- One device per invocation. No batch flag, no glob, no "delete all flagged".
- Verify by re-reading endpoints now and again after a delay (60 seconds is a sensible floor, and note the restore reports say "shortly afterward"). Output three states: absent, reappeared, unverified. Never print `applied: true` on HTTP 200 alone.
- Drop the proposed phoenix fallback. It is a second destructive path that returns success without effect and the research labels it unreliable. If kept, require a separate explicit flag.
- Do not retry a failed write automatically.
- Native-source devices (Hue, SmartLife) will re-sync; the tool should say removal must happen at the source.

### 2. Inventory via getSmarthomeDevicesV2 (rank 2)

Verdict: adopt, with one change. Worst case: it is read only, so direct harm is nil, but it feeds fixes 1 and 7. Today `online` defaults to true when reachability is missing, so a device with unknown state is shown as healthy, and after the fix a wrong reachability reading could mark a working device stale and invite deletion.

Guardrails: make reachability tri-state (online, offline, unknown) and never default to online. Fetch the `Reachability` fragment in a separate optional query so a GraphQL error (returned with HTTP 200 in `errors`) degrades to `unknown` instead of emptying the whole inventory. Check `errors` on every GraphQL response. Use `disablePagination` or loop pages and assert the count so a truncated list is not read as "device gone". Never treat a missing record in a possibly truncated list as evidence of deletion.

### 3. Groups via GraphQL create, update, delete (rank 3)

Verdict: adopt with changes, needs live test. Worst case: `REPLACE` with an incomplete member list. The research documents that Echo members can appear as JSON strings and that omitting them removes the Echo from its room. A bad id mapping, a stringified array that silently no-ops, or a REMOVE of several ids that removes only the first and still returns a success type are all documented. The latter means "applied" is untrustworthy. Delete of a room group is also easy to get wrong because groups are referenced by routines.

Guardrails:
- Snapshot the group before any update or delete; rollback is a `REPLACE` from the snapshot, and for delete a recreate, which yields a new id and does not restore references.
- Dry run computes the diff from a fresh read and prints members added, removed and carried through. Refuse `REPLACE` if any existing member cannot be parsed to an id or to a preserved Echo entry.
- Pass real arrays, one id per call for ADD and REMOVE, and report partial progress if a multi-call delta fails halfway.
- Verify by re-reading `listDeviceGroups` and comparing membership as a set. Mismatch is a failure, not a warning.
- Create is the safest group op (it only adds an object you can delete); test it first. Delete the current phoenix REST path now or put read-back behind it, because today `groups delete` reports `applied: true` on a call that may be inert.
- Require `--confirm <id>` for delete.

### 4. Agent User-Agent postfix and README wording (rank 4)

Verdict: adopt with changes. Worst case: Amazon begins treating the Agent-labelled traffic differently (more friction, throttling or a block), or the user's reading that the label makes the use compliant is wrong and they proceed on a primary account believing they are covered. A third worst case is cosmetic honesty: the base string is still an impersonated iPhone Alexa app UA.

Assessment against the README. The README says the rate limiter exists to "behave like a single human using the Alexa app" (README line 74, mirrored in the src/rateLimiter.js comment). The Agent Terms excerpt in the research prohibits concealing Agent status "including by mimicking human keystroke or navigation speed or patterns". Rate limiting is not forbidden, but describing it as human mimicry is the exact framing the clause targets and should go. Reword it as courtesy throttling to avoid load, and say plainly that the tool is automation. The README also says the tool does not "spoof browser identity". With alexa-remote2 that is not accurate for API traffic: the base UA is a hard-coded iPhone Alexa app string that alexactl cannot remove without breaking the API. Adding `Agent/alexactl` after it discloses the agent but does not undo the app impersonation. The honest README position is "discloses an agent token, still presents the app's identity string, applicability of the Agent Terms is a legal question the author has not resolved." That sentence should be in the Risks section.

Guardrails: set `apiUserAgentPostfix` to `Agent/alexactl/<version>` and assert in a unit test that the `remote.init` options carry it. Decide separately whether the login UA default should stay an Agent string; test login once before relying on it. Replace the placeholder `https://github.com/` in the default string with a real project URL or drop the URL. Add no human-like jitter or randomised delay under any later fix. Keep CAPTCHA behaviour as is (stop and report). Do not claim legal compliance anywhere. I cannot settle whether alexactl is an "Agent" under the terms; that is unresolved in the research and stays unresolved here.

### 5. Report 403 distinctly (rank 5)

Verdict: adopt with changes (do not remove 403 from the auth check outright). Worst case if applied as written: a genuinely expired session is reported as "endpoint rejected", the user keeps retrying writes, and in the other direction today's wording sends users into repeated `alexactl login` runs. Each fresh login without `formerRegistrationData` can register another device on the account.

Guardrails: classify 401 as auth, 403 as ambiguous with a message naming both causes and a hint to run `login check` and a read-only call to disambiguate, and keep all other mappings tight. The current regex `/401|403|cookie|login|auth/i` also matches any error text containing "auth" or "login", including response bodies, so tighten it to status codes. Never auto-relogin and never auto-retry a write on 403. A 403 on a write must say "outcome unknown, check with a read" because the write may or may not have landed.

### 6. Routines on the non-v2 write API (rank 6)

Verdict: adopt with changes, needs live test, test last among the writes. Worst case: an edit PUT built from a lossy read to write conversion replaces a working routine with a degraded one, dropping actions it could not translate, with the original lost. Delete is irreversible in a stronger sense: recreating from a snapshot gives a new `automationId` and nothing referencing the old id recovers. Import is a third risk, because an import file is untrusted input and a routine can trigger real world actions (speak, announce, smart home controls, locks). Also, HTTP 200 with a validation message is documented, so the current "applied: true on any return" is misleading.

Guardrails:
- Before any edit or delete, GET the routine and write it to a timestamped 0600 snapshot automatically. This is not an optional flag.
- Build the converter and prove it offline: convert every real exported routine to write shape, convert back, and compare after normalisation. Do not call it until all your routines round-trip. Refuse routines containing any action type the converter does not recognise.
- Imports always create in `DISABLED` status and print a plain-language summary of triggers and actions; the user enables after review. Check for an existing routine with the same name first and refuse duplicates unless forced.
- Treat missing `automationId` in the response as failure and verify with a GET. After delete, GET and require 404, and list to confirm absence.
- Pin `Routines-Version` as a constant with a comment on where it came from, and treat a validation error as a hint it may be stale.
- Edits go through a clone first when live testing (see order below). Never test edit on the original.
- Tell the user, in the delete confirmation, that recreation will change the id.

### 7. Stale and duplicate detection (rank 7)

Verdict: adopt as read only, reject any bulk delete. Worst case: a heuristic report is read as a deletion list. The research's own evidence is thin: reachability is single-author, `enablement` is not staleness, and name-only duplicates fire on two lamps legitimately called "Lamp".

Guardrails: the command never calls a write method and shares no code path with delete. Output a reason and a confidence per row, never a bare "stale". `DISABLED_BY_CUSTOMER` is a user choice, not staleness. Require two independent signals (for example unreachable plus missing from the source of truth list) before even labelling a device "likely stale". Do not pipe-friendly output a delete runner. Deletion stays fix 1, one device at a time. Cap the report so a bad query returning a half list does not label hundreds of devices.

### 8. Login: keep refresh, document failures, consider stripping CSP (rank 8)

Verdict: adopt the documentation and error text; reject patching the proxy's `onProxyRes` for now. Worst case of the patch: alexactl code starts sitting in the response path of Amazon's sign-in pages, which carry the password and one-time code. Even if it only edits a header, a mistake there is a credential handling bug, and the change depends on library internals that have moved between releases.

What the research understates is the existing login exposure. `proxyListenBind: '0.0.0.0'` in src/authProxy.js and the plain HTTP URL mean the Amazon password, the one-time code and the resulting session cookies cross the LAN in cleartext to a service listening on every interface, with no timeout (the Promise waits forever). The README claim that the tool never sees credentials is true of the code and not of the network. Issue #222 pushes users toward making the proxy more reachable, which makes this worse.

Guardrails: bind to the one chosen address, not all interfaces; add a timeout (for example 10 minutes) after which the proxy is stopped; print a warning that this is HTTP on the LAN and should be done on a trusted network segment only; refuse to start if another process holds the port; keep the "do not open from a phone with the Alexa app" note. Preserve the whole registration object on save and reject saving a result missing `refreshToken` or `csrf` over a previously good entry. Log in at most once per need; repeated fresh logins register extra devices on the account (the account's device list is the place to remove them, and the README should say so).

### 9. Plan GraphQL state and control migration (rank 9)

Verdict: reject for now (defer). Worst case once implemented: physical control of locks, garage doors or alarm panels from a CLI whose guard is one flag, built on queries the research admits it could not retrieve. It adds blast radius with no current need, since alexactl does not call `/api/phoenix/state`. Revisit only with the exact documents sourced from AlexaPy MR !526, a category allowlist that excludes locks, doors, alarm panels and heaters by default, and its own review.

## Session storage in pass

Mostly sound. The module passes the secret over stdin and stdout, not argv or environment, and nothing prints session content; `login check` reports only presence and time. That is better than most tools in this space. Gaps:

- The session holds the refresh token and device registration data, which is a longer lived and more valuable credential than the cookie. The README calls it "like a password"; it is closer to a device key. Say how to revoke it (deregister the device in the Amazon account's device list).
- `pass insert -f` overwrites with no previous copy. A truncated or partial refresh result replaces a working session. Keep a `.prev` entry or rely on pass's git history and tell the user.
- Region and account are not recorded with the session (finding 6 above).
- Any process running as the user can `pass show` once gpg-agent has cached the key, so the protection is against disk and backup theft, not against local malware. State that limit.
- The pass entry content is only as safe as pass's own repository settings; if the store is pushed to a remote, the entry is encrypted there but its filename (`alexactl/session`) is not.

## Logging and redaction

Today safety comes from silence: `logger: () => {}` in both client.js and authProxy.js, which is the right default. The risk is the first person who turns a logger on to debug. alexa-cookie2 logs request details and alexa-remote2 logs URLs, and error objects from either may embed response bodies or headers that CLI code will print through `err.message`.

Guardrails: one redacting log function, allowlist based, used for every debug and error output path. At minimum redact cookie and Set-Cookie headers, `csrf`, `refreshToken`, `refresh_token`, `access_token`, `macDms`, `localCookie`, `Authorization`, strings beginning `Atna|` or `Atnr|`, and long hex or base64 runs in query strings. Apply it to top-level CLI error printing too. Write exports and snapshots with mode 0600 (writeFileSync defaults to 0644 under the usual umask; those files hold device serials and routine contents). Scrub any raw API responses before saving them as test fixtures: serials, account ids, home names, speaker text. Dry run output prints full request bodies, which is fine for routines but should still go through the redactor in case a body ever contains a token. Add a local append-only audit log of writes (time, operation, target ids, outcome, never secrets); it is the only rollback aid for fixes 1, 3 and 6 besides snapshots.

## Safe order for live tests

Run each step only when the previous one is clean. Stop everything on a CAPTCHA, a burst of 403s, or an Amazon security email.

0. Offline first: fix guardWrite, add the region check, the redactor, snapshot and audit helpers, and unit test dry-run guarantees with a fake client that throws on any write.
1. Fix 5 and fix 4: unit test the error classification and the UA option. Then one read only call to confirm the session still works and, if you change the login UA default, one login on the dedicated account.
2. Fix 2: read only inventory and group list and routine list. Save scrubbed baselines. Compare the reachability field against what you know about your own devices.
3. Fix 7: run detection read only; check every flag by hand against reality.
4. Fix 6 offline half: export every routine, run the converter, round-trip compare. No Amazon write yet.
5. Fix 3 on a throwaway: create a group of one sacrificial virtual device, verify, ADD, REMOVE, delete, verifying each step by re-read. Only afterwards touch a real group, starting with a no-op `REPLACE` of its current membership to prove the carry-through works.
6. Fix 6 writes: create a harmless disabled routine, GET it, edit its name, delete it, verify 404. Then clone a real routine under a new name, edit the clone, delete the clone. Never edit or delete an original until a clone has round-tripped.
7. Fix 1 last: forget one sacrificial endpoint (for example a virtual switch exposed by the Home Assistant skill, which can be rediscovered), verify immediately and after the delay and after a rediscovery cycle, and note whether Amazon restores it. Only then consider one real stale device, with a snapshot, and with source side removal for native devices.

A caveat on the README's own advice to use a secondary account: a secondary account has its own device and routine inventory, so tests there prove the call shapes but not behaviour against your real devices and routines. That is acceptable for steps 5 to 7, not for judging the converter in step 4, which needs real exports from the real account (read only).

Rate limits for live tests: keep the 600 ms spacing for reads, use several seconds between writes, cap writes per run at a small number, and never loop a write. Confidence in the order is good; confidence in any individual write path working on this account today is low until step 5 to 7 results exist.

## Summary table

| Fix | Verdict | Worst case |
|---|---|---|
| 1. forgetEndpoint delete | Adopt with changes, needs live test | Wrong endpoint forgotten (id confusion), broken groups and routines, possible physical re-pair, no snapshot to restore, or silent restore by Amazon |
| 2. Inventory via V2 query | Adopt (tri-state reachability) | Wrong or defaulted "online" and truncated lists mislead stale detection into deletions |
| 3. Groups via GraphQL | Adopt with changes, needs live test | REPLACE with incomplete members removes devices or Echos from rooms; silent no-op reported as success |
| 4. Agent UA postfix and README | Adopt with changes | Amazon reacts to Agent traffic, or user wrongly believes the label makes use compliant; README claims about human behaviour and no spoofing are inaccurate |
| 5. Distinct 403 handling | Adopt with changes (do not drop 403 from auth outright) | Real expired session mislabelled as retired endpoint, or repeated pointless relogins registering extra devices |
| 6. Routines write API | Adopt with changes, needs live test, last among writes | Lossy edit destroys a working routine; delete is unrecoverable by id; untrusted import triggers real actions |
| 7. Stale and duplicate detection | Adopt read only; reject bulk delete | Heuristic list used as a deletion list, hitting legitimate devices |
| 8. Login docs, CSP strip | Adopt docs and error text; reject proxy patching for now | Code in the credential path; existing cleartext HTTP proxy on 0.0.0.0 with no timeout leaks password and OTP to the LAN |
| 9. GraphQL state and control plan | Reject for now (defer) | Unguarded control of locks and doors from a one flag CLI using unsourced queries |
