# Review 2 of 3 (safety, legal, privacy, live verification): alexa-client implementation plan

Plan: `docs/plans/alexa-client-implementation.md` as amended by Review 1. Reviewer: Plan Reviewer persona, round 2. Not redone: technical review (round 1). Left to round 3: wording and cross document consistency. Nothing was committed and Amazon was not contacted. Inputs: the plan, review 1, `docs/legal.md`, `docs/safety.md`, the spec, `docs/plans/app-spec-adoption.md`, `docs/todo.md`, and the code under `src/gateway` (decorators `dryRunGuard`, `snapshot`, `audit`, `verifyAfterWrite`, `retry`, `createGateway`, `OPERATIONS` in `src/utils/types.ts`, `deviceTarget.ts`, `privateFs.ts`, `paths.ts`).

## Verdict

APPROVE WITH CHANGES. The structure is sound: reads before writes, one target per call, no retry, no ladder on writes, owner gates per write, `OPERATIONS satisfies Record<...>` forcing classification. Counts: BLOCKER 1, MAJOR 13, MINOR 10 (3 applied, 7 reported only). The blocker and all majors are fixed in the plan with minimal edits (ids stable, new ids T0.7, OG-ACCT, OG-LADDER, OG-W6). The owner decision to keep probing user agents is kept; its legal tension is stated, not hidden (R2-03). No owner question was answered by the reviewer.

## BLOCKER

### R2-01 The live write runner could bypass every safety layer (plan D12, T8.3, T10.3)
Evidence: D12 describes standalone scripts under `tests/live-write/` that call the library. The dry run guard, snapshot, audit log and double verification exist only inside `createGateway` (`src/gateway/createGateway.ts`: Logging, Audit, DryRunGuard, Snapshot, VerifyAfterDelete, Retry, RateLimit). `snapshot.ts` and `audit.ts` are decorators of the gateway, so a script that sends `setEndpointEnablement` through the library would write with no snapshot file, no audit line and no re-read, while the plan's acceptance criteria and `safety.md` say every write passes through them. A second hole: the "typed confirmation" and `live-approvals.json` can be produced by an agent with shell access (`safety.md` says `--yes` is not proof a human decided).
Fix applied (D12): the runner builds writes through `createGateway` with real flags, snapshot dir, audit file and verify layer; confirmation on an interactive TTY including the write count and the last 6 characters of each target id, refused when stdin is not a TTY; approvals are single use (`usedAt`); both files must be 0600 and user owned; plus a `live-halt` marker, abort conditions and exactly one inverse write (R2-02).

## MAJOR

### R2-02 Abort conditions, rollback and failed write states were not concrete (D12, T8.3)
A failed or half done write could leave a lamp disabled, a changed group, or a restore that cannot find its target. Fix applied: abort list (unknown snapshot or state read, missing target, non empty `error`, echoed id mismatch, verify mismatch, 429, CAPTCHA, HTML, unexpected state of another allowlisted device, security email); at most one inverse write, none after a block signal, never a loop; `live-halt` kill switch written by the runner on a failed restore; owner written recovery step recorded before the first write; no second target within the 2 write cap.

### R2-03 User agent ladder: bounds, scope and legal tension (D6, acceptance criterion, Risks)
Checked against `docs/legal.md` 5.2 and 5.4 and `safety.md` "Agent Terms position". The plan already had a good base: reads only, `Agent/alexactl` kept, no invented headers, no TLS work, 2 s spacing, attempt cap 10, 24 h marker, first rung an identical retry, 0600 attempt log without headers. Gaps found and fixed:
- Per run cap only: repeated runs could probe without limit. Added one ladder run per host per 24 h and an owner mailbox check recorded before the next (rule 5, T5.7).
- Writes "use the profile that last worked on reads" (old rule 6): a write under a non `P0` identity is the highest risk call. Withdrawn; writes use `P0` only, otherwise refused and an OG-ID decision.
- The verdict file made every normal read adopt a non `P0` profile, which is a default on identity change the plan itself called an owner decision (challenge 1). Verdict is now a recommendation until the owner records acceptance (rule 7).
- `P3-android-bridge` could not be built from documented values: the spec documents the bracket keys but no real values, so "fixed constants chosen once" meant invented values, which contradicts "never spoofs beyond documented values". `P3` is defined but disabled until a real documented example is recorded or the owner supplies values (OG-ID, open question 4). `P1` and `P2` constants must be copied from the strings alexa-remote2 or alexa-cookie2 ship.
- The "Amazon security email" stop was not detectable. Added the owner mailbox check and a stop on a block page naming automated access, robots or the Agent terms.
- Bounds are counted at the port; over the bridge the wire can carry more (hidden `checkAuthentication`, possible `init`). The attempt log now records the `httpsGet` call count.
- The attempt log lived in a "data dir" that does not exist in the code. Now the config dir through `appendPrivateLine` (0600, 0700 dir; Windows relies on profile ACLs as for the audit log).
- `safety.md` still says a burst of 403s is a stop signal and the earlier plan said no user agent variants. Rule 10 requires the orchestrator to apply the ladder paragraph before any live ladder run.
Residual tension, stated honestly in D6 rule 9 and not removable: the Agent Terms forbid circumventing "any measure intended to block, limit, modify, or control whether and how Agents access" a service, and the AUP has a "No Circumvention" term. Answering a 403 or HTML block page by changing the user agent can be argued to be avoiding a block. Art 8 of the Software Directive does not void these terms (legal 5.4). `Agent/alexactl` plus the base app identity is also not full self identification (`safety.md` admits the base string cannot be removed). Account termination exposure is real. Mitigation is the bounds plus the new gate OG-LADDER (written acknowledgment, 30 day expiry, after reading D6 rule 9 and legal 5.2 and 5.4). Whether alexactl is an "Agent" and whether this is circumvention is solicitor questions 5 and 6 and stays open. Nothing in the owner's decision was weakened.

### R2-04 No account gate despite `safety.md` advice (gates table)
`safety.md` ("Safe order") and legal 5.5 and 10 advise a secondary account for writes. The plan ran lamp, socket, Echo removal and group writes with no statement of which account. New gate OG-ACCT before the first live write and first live read: the owner picks the account, or acknowledges primary account termination risk in writing. New open question 13.

### R2-05 Snapshot and audit coverage for new writes (T8.2, T9.1, T10.2)
Verified in code: `snapshot.ts` throws "No snapshot collector for X; refusing to run it" for any destructive or `snapshot: true` operation without a `COLLECTORS` entry (fail closed, good), but the plan never listed the collectors. `audit.ts` `describe()` records a target only for a string first argument or a draft id, so `setEndpointFeatures` (object or list argument) and `setEndpointEnablement` (needs the new value) would log a bare or empty target. `decideWrite` compares `--confirm` with `String(args[0])`, which for an object is `[object Object]`. Fix: each task now requires a collector (enablement: fresh probe read, containing groups and referencing routines; features: current feature state, the source of the inverse write; deregister as forget), an audit branch (ids, enablement value, feature and operation names, no payload values) and `args[0]` as the endpoint id string.

### R2-06 A disabled endpoint may be unreachable for its own restore (T8.3, T8.4)
`devices enable` was specified as "resolved through the inventory like `devices delete`". A disabled endpoint may disappear from the inventory (UNKNOWN), leaving the CLI unable to re-enable it, and the runner's inverse write would fail the same way. Fix: first read after the disable is the visibility check, restore uses the endpoint id from the snapshot, `enable` accepts an exact endpoint id not in the inventory via a by id read, and a failed restore stops with the owner recovery step.

### R2-07 Enablement and features lacked the category deny list (T8.2, T8.4, D11)
Disabling a lock, camera, security panel, thermostat or an Echo class endpoint removes it from the app, which is a safety reduction, but the deny list was written for `setEndpointFeatures` only. Applied to `setEndpointEnablement`, `devices disable` and `deregisterEndpoint`. The future `devices power` CLI note (power off of a plug needs a per device confirm) is in the minor items.

### R2-08 Moved group and forget writes would become default with no live proof (T8.1)
Only `groups set-members --operation remove` has run live, on the old code (`todo.md`). T8.1 said "no live write in this task" and moved all group writes and `forgetEndpoint` behind the library with a kill switch, default on. Fix: legacy stays default until one owner run of the `safety.md` step 7 sequence passed through the library path, and the default flip is a separate commit; `forgetEndpoint` stays legacy until its own throwaway run.

### R2-09 Migrated reads feed write preflights and verifiers (T6.3)
`snapshot.ts` collectors and `verifyAfterWrite.ts` verifiers (`DeviceAbsent`, `GroupAbsent`, `GroupMembership`) call `gateway.listDevices` and `listGroups`. A library read that returns a short list reads as "absent", so a verification passes wrongly. Fix: migrated reads used by those layers fail closed on `unknown` or short results, with tests for the collector and each verifier, after the shadow comparison passed live.

### R2-10 Legal gate and publication path (OG-LEGAL, T0.1, T11.3, D3)
- `docs/legal.md` now exists and is research only (no owner decision, ends in solicitor questions). T0.1 was stale ("write the handoff"). Rewritten: add an owner decision section; OG-LEGAL lists what the decision must contain (publication path, ladder export, name, disclaimer, solicitor, checklist items).
- Publication path: a visibility flip of this repository exposes all history. Default is a fresh export unless T11.3 history checks pass. Question 7 gets the reviewer view (private phases 1 to 9 are defensible for own account use if everything stays private, `rev/` is never committed, spec is trimmed, and the APKPure copy and "confined to necessary parts" weak points are acknowledged as not improved by waiting).
- Releases: every release artefact contains generated GraphQL documents, so a release is a distribution; assets must stay in the private repository until OG-LEGAL.
- The committed `operations.yaml` index of all 357 GraphQL names is wider than alexactl's use; legal 4 rates "confined to the necessary parts" as the weakest condition. `scope.yaml` now filters the GraphQL index too.
- Ladder module in a published package: default not exported (new question 12).
- README disclaimer, trademark and name: legal.md checks that the README has no non affiliation disclaimer (verified by it); the library name `@andremmfaria/alexa-client` also contains "alexa". Both are now explicit OG-LEGAL and T11.3 items.
- T11.3 "no APK-derived raw artefact in history" was not executable. Concrete checks added over every revision: `rev` paths, large and binary blobs, structural scan and denylist per revision, a 20 string sample of long verbatim documents, README disclaimer, name, ladder exclusion, release assets and the Homebrew formula.
- The uncommitted `rev/` line in `.gitignore` (verified: ` M .gitignore`) must be committed first. New T0.7.

### R2-11 Privacy: scans that cannot run in CI, and real data already in history (D10, T0.7)
- The only fixture leak check was a denylist at `~/.config/alexactl/live-denylist.txt`, which exists only on the owner's host and cannot run on a CI cell or another machine. Added a structural scan in the repo (endpoint ids not `TEST-n`, serial, MAC, email and token shapes, `amzn1.account`, home paths) over spec, fixtures, tests and docs.
- Verified: `docs/todo.md` is tracked and carries a real endpoint id (the dangling Portal TV member) and a third party's name in text, both in git history already. At the time of the review the repository was believed private; it is public (verified 2026-12-01), so the values are exposed in history, and the history scan in T11.3 will fail on them. Listed in T0.7, scrub proposed in the doc changes (the plan does not edit `todo.md`).
- Raw answers: the harness must not print bodies (`safety.md` says dry run previews and `redactText` are pattern based and unredacted bodies are a known gap), raw files live in a 0700 `live-scratch` dir under the config dir and are deleted after redaction. All paths use `resolvePaths`, not a hard coded `~/.config` (Windows and `ALEXACTL_CONFIG_DIR` honoured).
- Marketplace and account type: rows say `private` until question 11 is answered.

### R2-12 `VERIFIED-live` could be earned weakly (T5.6, acceptance criterion)
The label test only checked that a fixture exists. A hand edit of a verified document would keep the label, and a fixture might not contain the claimed path. Fix: records carry the fixture id and hash, the sent document hash (`documentHash`), the run date and profile; the test fails when the current document hash differs, the fixture is missing, or the named response path is absent; a failed call never verifies absence or an error class.

### R2-13 T9.2 could deregister the session's own device (T9.2)
`todo.md` notes "Alexa App for PC" (REAVER, offline) may be a companion of a login. The plan treats it as a stale cleanup. Deregistering the wrong entry could revoke the stored session. Added pre-checks against `deviceAppName` and `login check` before and after, and OG-W4 now states that this step precedes the throwaway `forgetEndpoint` run that `safety.md` step 9 prescribes and that the REST route has never run live; the owner acknowledges the deviation (his decision 4 stands).

### R2-14 T8.5 sent a routines validate call with no gate (T8.5)
Validate is believed, not known, to be non persisting (plan and `app-spec-adoption.md`). It reaches the real account with a real action. New gate OG-W6, `routines list` check afterwards kept.

## MINOR

Applied:
- R2-15 T5.0: the read only guard was a substring test for `mutation`. Replaced by a parse based operation type check, fail closed, plus refusal of non GET REST.
- R2-16 T5.4 unplug test had no observable bounds. Added 60 s polling for at most 10 minutes, at most 12 reads, "not observed" as a valid finding, and a recovery rule.
- R2-17 T0.2 now includes the legal and account questions.

Reported only:
- R2-18 `isRetry: true` on GETs (Review 1 R1-02) also stops alexa-remote2 from retrying on 503 or throttling. That removes a hidden replay, which is the safe direction, but also its re-init path on a dead cookie is not verified. Confirm in T0.4 that a 401 still ends cleanly.
- R2-19 A future `devices power` CLI should require `--confirm <id>` for turning a plug off even though it is reversible, because a plug can power a freezer. Belongs in T10.4.
- R2-20 The plan's risk table row for Amazon action says "secondary account advice stays", but no task enforces it. OG-ACCT now does; the row text was left alone.
- R2-21 Windows: the attempt log, approvals files and scratch dir inherit profile ACLs only, as the audit log does. Accepted, same as `safety.md`.
- R2-22 Plan text mentions counts of the owner's devices (17 Echo, 96 smart home, 7 groups, 12 routines). Low sensitivity, fingerprinting only; keep out of any public export.
- R2-23 The ladder first rung (identical retry of `P0`) counts as one of three; with a disabled `P3` the third rung is the last `P2`. Fine, noted so tests assert 3 attempts.
- R2-24 Provenance (APKMirror comparison, question 9) still gates the trust placed in writes. Not changed; it is the owner's call.

## Aspect summary
- (a) Safety: gates now complete (ACCT, LADDER, W6 added), order read only then throwaway then real is kept, with one documented deviation (T9.2 before throwaway forget, by owner decision). Lamp and socket protocol, rollback and abort conditions are concrete. Snapshot and audit coverage now listed per new write. `--yes` and dry run semantics reuse `decideWrite`; the runner goes through them.
- (b) Ladder: bounded, logged, rate limited, owner account only, documented identities only (P3 disabled). Residual tension with the Agent Terms stated, owner acknowledgment gate added.
- (c) Legal: gate and path fixed (R2-10).
- (d) Privacy: R2-11.
- (e) Live verification: R2-12, R2-16, kill switch `live-halt`, behaviour when Amazon blocks (stop, marker, no variants on writes).
- (f) Rollback: D14 now says code revert does not restore account state; default flips are separate commits.

## Could not verify
- Whether `setEndpointEnablement` or disable removes an endpoint from the inventory, groups or routines (UNKNOWN in the spec); handled as an assumption in T8.3.
- Whether alexa-remote2 `init` runs after a 403 over the bridge (read only, source level, round 1 covers it partly).
- Whether the `Alexa App for PC` entry is the alexactl session device (todo says open).
- Legal conclusions rest on `docs/legal.md`, which is research and not legal advice; nothing was checked against primary law by this review.
- `git log` history was checked with `git grep` on the current tree and `git ls-files`; a full scan of every revision with a tool was not run.
- No CI, no live call, no test run.

## Handoff to round 3
- New names to keep consistent: T0.7, OG-ACCT, OG-LADDER, OG-W6, `live-halt`, `live-approvals.json`, `live-test-devices.json`, `live-denylist.txt`, `live-scratch`, `identity-attempts.jsonl` (all in the config dir), open questions 12 and 13, `documentHash`.
- Review 1 text still says "3 profiles beyond P0" and "4 attempts" in its own changes list and in the D6 challenge 1 phrase "persists only the verdict"; consistent now with rules 5 and 7 but worth a read.
- The Status line still says "Draft rev 1"; Objective, Acceptance criteria (identity criterion mentions "bounds") and Risk table row for the ladder do not yet mention OG-LADDER.
- `docs/safety.md`, `docs/todo.md` and `docs/legal.md` need the orchestrator edits listed under "Doc changes to hand to the orchestrator" plus a legal.md owner decision section.

Files: plan `docs/plans/alexa-client-implementation.md` (edited, gained "Review 2 changes"), this review `docs/plans/alexa-client-implementation-review-2.md`.
