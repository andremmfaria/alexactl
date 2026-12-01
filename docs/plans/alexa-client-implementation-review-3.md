# Review 3 of 3 (cohesion): alexa-client implementation plan

Plan: `docs/plans/alexa-client-implementation.md` as amended by Reviews 1 and 2. Reviewer: Plan Reviewer persona, round 3. Not redone: technical review (round 1), safety, legal and privacy review (round 2). Scope: internal consistency of the plan, consistency with the neighbouring documents, and whether Craftsman can execute it task by task. Nothing was committed and Amazon was not contacted. The plan was edited (minimal edits, ids stable, a "Review 3 changes" section added). The other docs were not edited; their exact proposed edits are at the end of this file.

## Verdict

READY FOR EXECUTION WITH CONDITIONS. Phases 0 to 4 (offline) can start now. Live phases (5 onward) are ready once these conditions hold: (1) the owner has answered or accepted the defaults of the consolidated questions needed before Phase 1 (7 and 8) and before T5.1 (2, 10, 11, 13); (2) T0.7 part a and c are done (the `rev/` line committed, the real endpoint id and the third party name scrubbed from the files listed in R3-04) before anything under `docs/plans`, `docs/research` or `lib/alexa-client/spec` is first committed; (3) the "required before live" edits to `docs/safety.md` (S1 to S3 and S10 below) are applied and OG-ACCT and OG-LADDER are recorded before the first live read that may climb the ladder or any live write; (4) OG-LEGAL stays open, so no public step. One BLOCKER was found and fixed (the library boundary contradicted three tasks that put alexactl code in the library). Counts: BLOCKER 1, MAJOR 11 (9 applied in the plan, 2 reported as proposed edits to other docs), MINOR 12 (9 applied in the plan, 3 reported only).

## Mechanical checks run

A script over the plan (before and after the edits, on the final file): 64 task ids defined once each (T0.1 to T0.7, T1.1 to T1.5, T2.1 to T2.7, T3.1 to T3.9, T4.1 to T4.4, T5.0 to T5.7, T6.1 to T6.4, T7.1 to T7.4, T8.1 to T8.5, T9.1 to T9.3, T10.1 to T10.4, T11.1 to T11.4); every T token used resolves to a defined task; the dependency graph built from the Depends column has no cycle; D1 to D14 are all defined and used; the 12 OG gates (OG-LEGAL, OG-READ, OG-ACCT, OG-LADDER, OG-ID, OG-W1 to OG-W6, OG-REL) are all defined in the gates table and no used OG token is undefined; question numbers 1 to 13 resolve to the list; no em or en dash anywhere in the plan or this file. Leaf tasks after the edits are all intentional (end of a chain or conditional or optional: T1.2 and T1.4 now gate T2.1, T1.3 gates T2.7, T0.1 gates T11.3). Task sizes sum to 60.5 days for the 62 unconditional tasks and 65.0 with T4.4 and T10.1.

## BLOCKER (applied)

### R3-01 The library boundary contradicted the identity store, the live harness and the live write runner (plan D6 rule 7, D8, D10, D12, T3.6, T5.0)
Evidence: D8 forbids any import of alexactl modules or alexa-remote2 inside `lib/alexa-client` (ESLint `no-restricted-imports` plus a grep of the built output). Yet D6 rule 7 has the ladder write `identity-attempts.jsonl` through `appendPrivateLine` and `resolvePaths` (both in alexactl `src/utils`), T3.6 tests those file modes inside the library, D12 puts the write runner in `lib/alexa-client/tests/live-write/` while requiring it to build writes through `createGateway` (alexactl `src/gateway`), and T5.0 puts the live harness in `lib/alexa-client/tests/live` although it needs the bridge and the config dir. As written, lint fails or the safety layers cannot be used, so T3.6, T5.0 and T8.3 are not executable. Fix applied: the library defines an `IdentityStore` port (attempt log, verdict, 24 hour marker, halt check) and the file backed implementation is `src/gateway/client/identityStore.ts` in alexactl (T4.2, tested with `expectPrivateMode`); the live harness moves to `tests/live/alexa-client/` and the runner to `tests/live-write/` in the alexactl root (still matched by the existing `test:live` glob, typechecked by the root tsconfig, may import the bridge, `createGateway` and `resolvePaths`); `tools/redact` receives the denylist path from its caller. D8 tree, D10, D12, T1.4, T3.6, T4.2, T5.0 and the new pieces list updated.

## MAJOR

Applied in the plan:

### R3-02 Stale status and effort totals (Status line, Effort, Phase 0)
Status said "Draft rev 1" and the owner gates were not visible in it; T0.1 required OG-LEGAL to be "recorded as open in the plan status line" and it was not. The Effort table summed to 52 days while the task tables sum to 65 (60.5 without the two conditional tasks), left T0.7 out of Phase 0, and put a conditional task into the Phase 10 base. Fix: status line now says Rev 4, amended by three rounds, waiting for answers, OG-LEGAL open; the Effort table is recomputed (S 0.5, M 1.5, L 3 days) with a per phase sum, the conditional tasks named and a total row.

### R3-03 Supersession table pointed at wrong ids and left gaps (section "What this plan replaces")
Evidence: the row for the earlier T4.1 sent the `Routines-Version` probe to "T8.1", which is the group write move; the probe is T8.5. The kept list named D2, D3, D4, D7, D8, D9 but the earlier D1 (by-id read, adopted first) is also kept and implemented by T5.2 and T7.1. The earlier T5.1 to T5.3 mapping hid that the live run (T8.3) now precedes the CLI (T8.4), the reverse of the earlier T5.2, T5.3 order. The T2.5 and D6 rows did not say the ladder needs OG-LADDER. Fix: all four corrected. Every other row was checked against `app-spec-adoption.md` and is accurate: T1.x moved to T4.x and T6.x, T2.x to T5.x, T3.x to T7.x, T4.2 to T5.5, T6.x to T9.x, T7.1 to T6.4, T7.2 to T10.1, D5 and D10 replaced, final criteria replaced.

### R3-04 T0.7 hit list was incomplete (T0.7 part c, Start here)
Evidence (grep over `docs`): the real endpoint id of the dangling Portal TV member and a third party's name occur in `docs/todo.md` (tracked, so in history), and also a partial id prefix in `docs/plans/app-spec-adoption.md` (line 38) and the third party's name in `docs/plans/alexa-client-implementation-review-2.md` (line 62), both still untracked. The structural scanner scans `docs`, so it would fail on them, and committing them would add to the history that T11.3 must clear. Fix: T0.7 part c names all three files and says the untracked ones are scrubbed before their first commit; the scrub texts are in the proposed edits (T1, P2, R2 below), without repeating the values here.

### R3-05 Dependency graph gaps (Depends columns and the overview block)
Evidence and fix, each applied: T0.7 had no dependents and was only prose in the overview; now T0.7 part b depends on T1.1 and T2.1 waits for it ("before the first commit under spec"). D8 says T1.5 is "before any generator work" but nothing depended on it; T2.1 now depends on T1.1, T1.2, T1.4, T1.5, T0.7. T2.7 now waits for T1.3 (the CI step it fills) and T3.1 for T2.7 (it claims the drift check covers codegen). T5.0 uses `--identity-probe`, so it and T5.7 now depend on T3.6. The overview chained T5.1 to T5.2 while the table said T5.2 depends on T5.0; the table now says T5.1. T7.1 claims an e2e test and now depends on T4.3. T9.2 said "scheduled after the reversible write proof" but depended on neither T8.3 nor anything of Phase 8; it now depends on T8.3 as a scheduling default the owner may waive in OG-W4. T0.2 gates T1.3 (question 8) and T5.1. T11.3 depends on T0.1. T4.3's acceptance named read operations that do not exist until T6.1; it now checks recognition of a library read document in the sandbox and leaves the CLI e2e to T7.1.

### R3-06 Owner decisions were referenced by number but never listed, and open questions were scattered (Open questions)
The plan says "owner decision N" repeatedly with no table, so traceability had to be reconstructed from the brief. Fix: a table "Owner decisions and where this plan honors them" (decisions 1 to 7 as the plan already numbers them, 8 to 10 for legality research, the generated client and the three review rounds), all honored: test devices (D11, D12, OG-W1, OG-W2, T8.3, T10.3), introspection (T5.1), disable and enable (T8.2 to T8.4), PC entry by REST first then `deregisterEndpoint` only on failure (T9.2, T9.3, OG-W4, OG-W5), unplug (T5.4, OG-W3), keep probing user agents (D6, OG-LADDER), control later (D11, Phase 10, no CLI), legal research (OG-LEGAL, T11.3), `lib/alexa-client` (D8), three rounds. The section "Consolidated owner questions" lists all 13 with default and blocking tasks (also below).

### R3-07 The "Review 2 changes" list used different ids from the review 2 file
The plan listed R2-01 to R2-10 as groupings; the review file defines R2-01 to R2-24 with other meanings (for example plan R2-02 was "gates", file R2-02 is "abort conditions"). A reader cross checking would find the wrong finding. Fix: the section is rewritten with the review file's ids.

### R3-08 Reading quality: no summary, ambiguous responsibility (top of plan, T0.1, T7.4)
The plan is 570 lines of dense tables with no index and no starting point. Fix: a "Start here" section (roles, six step first moves, phase index table with executor, prerequisites and whether Amazon traffic starts, private files list with every name used by round 2, owner decisions table). Ambiguities fixed: T0.1 had owner "P" (Planner), a role with no executor after planning and a task that edits `docs/legal.md`; now O. T7.4 listed `docs/safety.md` among docs Craftsman edits while the plan says safety changes go to the orchestrator; now Craftsman edits `usage.md`, `architecture.md`, `development.md` and hands over a `safety.md` proposal. The role rule (an agent never writes an approval or the allowlist and never runs a live write) is stated once.

### R3-09 D10 contradicted D6, T5.1 and OG-LADDER on what a 403 does (D10, live protocol item 3, D6 rule 5 and steelman)
D10 said "a single 403 on a read triggers the D6 ladder, not a stop" while T5.1 says a 403 triggers the ladder only when OG-LADDER is recorded and D6 rule 5 stops after two consecutive 403s on two operations. D6 rule 5 said "3 attempts total, 4 if P3 is enabled" and the steelman said "counts as one of the four". Fix: D10 and the protocol item now say the ladder needs OG-LADDER and identity probe mode and the D6 stops apply inside it; rule 5 names the three attempts (the identical `P0` retry, `P1`, `P2`); the steelman says "one of the three ladder attempts of rule 5". The acceptance criterion and risk row for the ladder now mention OG-LADDER, `live-halt`, cross run budget and the disabled `P3`.

### R3-10 Definition of Done did not cover all phases
It covered writes, legal and wire types in general but not Phase 5 deliverables, Phase 7 docs, Phase 9 outcome record, Phase 10 fixtures and proposal, the ladder evidence, or the owner answers. Fix: one bullet per phase group plus an answers bullet.

Reported (other docs, see the proposed edits):

### R3-11 `docs/safety.md` contradicts the amended plan in four places
Exact sentences: the Agent Terms list says "Treat a CAPTCHA, a burst of 403s or an Amazon security email as a signal to stop"; the "Safe order for live tests" intro says "Stop everything on a CAPTCHA, a burst of 403s, or an Amazon security email"; the self identification bullet says requests present the base app identity "as well as the agent token" without saying that the ladder profiles `P1` and `P2` present other app identities; step 9 of the safe order says `devices delete` last on a sacrificial endpoint, which the owner's decision 4 and T9.2 reverse for the first removal. Also missing: the live write runner rules, the new operations rows, the `Routines-Version` finding, the group integrity paragraph after T7.1. Edits S1 to S11 below, S1 to S3 and S10 are required before live use.

### R3-12 `docs/plans/app-spec-adoption.md` still reads as current (status, D6, final criteria, protocol)
Its status line is "draft rev 1, awaiting the owner's answers", its D6 row and risk row say "No rotation through user agents", its protocol says "Do not try other user agents to get past a 403", its final criteria say "a 403 never triggers a user agent variant", and its open question 6 asks the owner to accept that. The new plan's table says these are REPLACED, but the old file carries no pointer, so a reader of the old plan gets the opposite rule. Edits P1 to P4 below.

## MINOR

Applied in the plan:
- R3-13 Out of scope said control commands come "after Phase 9" (control writes are Phase 10) and "about 202 of the 615 verb rows", which round 1 had said is not the plan's scope. Both corrected, and T2.4 no longer says "about 202".
- R3-14 D3 item 3 promised "about 20" seed documents from spec sections 6.1 to 6.6. Counted in the spec: 7 fenced `graphql` blocks in 6.1 to 6.5 holding 16 documents; 6.6 has no fenced block (the `automations` query is inline). The extractor's count check would have had nothing to check. D3 and T2.5 state 16 plus the inline `automations` query as INFERRED. The by-id probe uses the `endpoint(id:)` document of 6.4.
- R3-15 T2.3 said the spec has 16 hosts; the spec text says "15 production hosts" and also "16 distinct" (13 allowed plus CN, ID, RU); the table has 16. T2.3 now says the table count wins (the spec line itself is in proposed edit SP2).
- R3-16 D5 said "Phase 1 transport" (it is built in Phase 4) and "the one file that may import alexa-remote2" (two files, `remoteLib.ts` and `remoteLibTransport.ts`); the D5 steelman cited T4.2 for the recording fake test (it is T4.1). D12 sent the owner to "open question 4" for what is plugged into a socket (question 1; 4 is the bracket values). All corrected.
- R3-17 Risk rows: the bridge row said "medium" and "T0.4 resolves it" although Review 1 showed per request headers work; the fixture row did not mention the structural scan; one row said "Hermes-derived". Planning lessons repeated the bridge assumption Review 1 disproved. Corrected.
- R3-18 T5.6 did not record OG-READ (the gate table says it is recorded once in the live results file) or the OG-ACCT choice; added.
- R3-19 The migration order item 9 said Echo removal "does not depend on the library" while T9.1 adds a library operation; it now says T9.2 and puts it after T8.3.
- R3-20 Phase 5 "Needs" line lacked OG-ACCT although the gate says "the first live read of Phase 5"; added. The plan said answers go in an "Answers" section that did not exist; created.
- R3-21 The "Useful stopping points" sentence called Phases 9 and 10 independent; T9.1 and T10.2 depend on Phase 8 tasks. Reworded, and the conditional and optional tasks are named.

Reported only:
- R3-22 The same library API is called "typed" in the acceptance criteria while its SDL is reconstructed until T5.1; D4 and the risk table already carry the caveat, no edit.
- R3-23 `docs/research/alexa-app-api-spec.md` is internally inconsistent on the host count (line 61: "15 production" and "16 distinct") and on `Routines-Version` (lines 89 and 241 say INFERRED drift and "this build does not contain" the string; `alexa-app-rest-callsites.md` 4.3 and 6 confirm `3.0.286155`). The plan follows the later, more specific document. Proposed edits SP1 and SP2.
- R3-24 `docs/architecture.md` says `classifyHttpFailure` and `classifyLibError` "do the mapping"; Review 1 showed `classifyHttpFailure` has no production caller. Proposed edit A3.

## Checks that passed

- Names introduced by round 2 are consistent where used: `live-halt` (D6, D12, D14, T3.6, T5.0, T8.3), `live-approvals.json` and `live-test-devices.json` (D12; the other places say "the approvals file"), `live-denylist.txt` and `live-scratch` (D10), `identity-attempts.jsonl` (D6 rule 7), `documentHash` (T5.6), OG-ACCT (gates, T0.2, T5.1 needs line, T8.3 through OG-W1, T9.2 through OG-W4, T10.3 through OG-W2), OG-LADDER (gates, D6 rule 9 and 10, T3.6, T5.1, T5.7), OG-W6 (gate and T8.5), T0.7 (T0.1, T0.2 context, D10, T11.3, gates, now the dependency graph), questions 12 and 13 (T0.1, T0.2, OG-LEGAL, OG-ACCT). They are now all listed once in "Start here". The verdict and 24 hour marker file names are intentionally left to T3.6.
- Device types: the plan uses iOS `A2IVLV5VM2W81` only through the existing registration and treats Android `A2TF17PFR55MTB` as out of scope; `P3` is a user agent only and is disabled. This matches spec 3 "Correction on device types" (spec lines 14, 73, 74, 240, 306). No contradiction.
- `Routines-Version`: plan 3.0.286155 (static) versus alexactl 3.0.264101, with `x-amzn-TimezoneId`, matches callsites 4.3 and 6; the plan says the spec called it INFERRED drift, which is true of spec lines 89 and 241 (R3-23).
- Section references into the research docs exist and say what is cited: spec 3 hosts, 4.2 user agents, 4.3 CSRF and headers, 6.4 state, 6.5 control, 6.7 error shape, callsites 3, 4.2, 4.3, 4.5, 5, 7, Appendix A (615 verb rows).
- legal.md: OG-LEGAL correctly says the file is research only (it has no "Owner decision" section; verified by grep); D6 rule 9 cites 5.2 and 5.4 (they exist); section 10 and 11 items cited exist (solicitor items 5 and 6).
- The owner choices of the brief (lamp and sockets, introspection, disable and enable, PC entry first by REST, unplug, user agent probing, control later) are all in the plan and none was weakened by rounds 1 and 2: the ladder is bounded and gated but kept (decision 6), `P3` disabled is the only narrowing and is documented.

## Consolidated open owner questions (also in the plan)

Defaults are the plan's assumption, not an answer given for the owner.

| # | Question in short | Default | Blocks |
|---|---|---|---|
| 1 | Test devices (lamp, sockets, what is plugged in, private allowlist) | lamp only, no socket, no id recorded | T5.4, T8.3, T10.3 |
| 2 | Ladder opt in or default on for reads | opt in, verdict applied only after owner acceptance | T3.6 defaults, T5.7 |
| 3 | `Agent/alexactl` removable from any profile | no | nothing by default, a yes needs OG-ID and a `safety.md` edit |
| 4 | `P1`, `P2` constants acceptable, or own phone values for `P3` | `P1`, `P2` from shipped strings, `P3` disabled | T2.3, T3.6 |
| 5 | TypeSpec still wanted if heavier | T0.5 verdict decides | T2.4 |
| 6 | Workspace or subpath import fallback | T1.5 verdict decides | T1.5, T2.1 |
| 7 | Who completes `docs/legal.md` owner decision, private Phases 1 to 9 first | proceed privately, all assets private | T0.1, T0.2, T11.3, any public step |
| 8 | "6 OS" means six CI cells | six CI cells | T1.3 |
| 9 | APKMirror comparison before Phase 8 | not required | T8.3, T9.2, T10.3 if yes |
| 10 | Marketplace host to pin | `alexa.amazon.co.uk`, observation only | T5.0, T5.6 |
| 11 | Marketplace and account type in git | no, `private` | T5.6 |
| 12 | Ladder module in a published package | not exported | T11.3, OG-LEGAL |
| 13 | Which Amazon account runs live steps | none chosen, so no live step | T5.1 and later live tasks, T8.3, T9.2, T10.3 |

## Proposed edits to other docs

Not applied. For the orchestrator, after owner approval. "Required before live" edits gate the first ladder run or live write. All new text is written without dashes. Edits that depend on a later task are marked "after T..".

### docs/safety.md

S1 (required before live). Section "Agent Terms position", fourth bullet.

Old:
```
- A CAPTCHA is never solved or bypassed. Treat a CAPTCHA, a burst of 403s or an Amazon security email as a signal to stop and sign in manually through the official app.
```
New:
```
- A CAPTCHA is never solved or bypassed. Treat a CAPTCHA, an Amazon security email, a block page that names automated access, or two 403s in a row on two different operations as a signal to stop and sign in manually through the official app. A single 403 on a read is handled only by the bounded identity ladder described below, and only after the owner has recorded the acknowledgment gate OG-LADDER.
```

S2 (required before live). Same section, second bullet.

Old:
```
- The base app User-Agent is built into alexa-remote2 and cannot be removed, so requests still present the app's identity as well as the agent token.
```
New:
```
- The base app User-Agent is built into alexa-remote2 and cannot be removed, so requests still present the app's identity as well as the agent token. The ladder profiles `P1` (iOS bridge format) and `P2` (iOS web view format) present other documented app identities together with the agent token. Every profile keeps the `Agent/alexactl` postfix, no value is invented, randomized or rotated, and there is no TLS, HTTP/2, proxy or source address manipulation.
```

S3 (required before live). New subsection directly after the bullet list of "Agent Terms position".

New:
```
### Identity ladder (reads only, opt in, bounded)

After an HTTP 403 or an HTML body where JSON was expected on a read, and only in identity probe mode after the owner recorded OG-LADDER (a written acknowledgment, valid 30 days, that a user agent variant after a 403 may breach the Agent Terms and the Alexa and Amazon Devices Acceptable Use Policy no circumvention term, and that Amazon may limit or terminate the account), the library may try documented identity profiles in a fixed order: one identical retry of the current identity `P0`, then `P1`, then `P2`. The Android style profile `P3` is disabled until a real documented example exists. Bounds: one attempt per profile per operation per run, at least 2 seconds between attempts on top of the 600 ms limiter, at most 10 ladder attempts per run, at most one ladder run per host per 24 hours (the next only after the owner read the attempt log and confirmed that no Amazon security or account email arrived), and an immediate stop with a 24 hour lock on a 429, a CAPTCHA, a login redirect, a block page that names automated access, robots or the Agent terms, two consecutive 403s or non JSON bodies on two different operations, or a security email. Writes never use the ladder and never use a profile other than `P0`; a write that gets a 403 is reported as ambiguous and nothing else is sent. Every attempt is appended to `identity-attempts.jsonl` in the config directory (mode 0600, no headers, bodies or user agent text). The verdict is a recommendation: normal commands keep using `P0` until the owner records acceptance. A `live-halt` file in the config directory stops the ladder and every live harness. Residual risk, not removed: answering a block with a different identity can be read as circumventing a measure that limits agent access (see legal.md section 5.2). Whether alexactl is an Agent is open (legal.md section 11).
```

S4. "Safe order for live tests", intro paragraph.

Old:
```
Run each step only when the previous one is clean, on a secondary account for the writes. Stop everything on a CAPTCHA, a burst of 403s, or an Amazon security email.
```
New:
```
Run each step only when the previous one is clean, on a secondary account for the writes (the owner records the account choice as OG-ACCT). Stop everything on a CAPTCHA, two 403s in a row on different operations, a block page naming automated access, or an Amazon security email.
```

S5. "Safe order", step 9, append.

Old (end of step 9):
```
Only then consider one real stale device, with a snapshot and with removal at the source for native devices.
```
New:
```
Only then consider one real stale device, with a snapshot and with removal at the source for native devices. Exception by owner decision: the first live removal is the offline "Alexa App for PC" Echo entry by the existing REST route (plan alexa-client-implementation T9.2, gate OG-W4), after checking it is not the device alexactl's own session registered, and before any throwaway `forgetEndpoint` run. `deregisterEndpoint` is tried only if that fails, on a second entry.
```

S6 (after T8.2, T9.1, T10.2 ship). "Experimental operations" table, new rows after `groups delete`.

New rows:
```
| `devices disable`, `devices enable` | `setEndpointEnablement` | GraphQL `setEndpointEnablement` (after T8.4) |
| none (gateway operation only, no CLI) | `setEndpointFeatures` | GraphQL `setEndpointFeatures`, one target per call, category deny list (after T10.2) |
| none (not wired to `devices delete`) | `deregisterEndpoint` | GraphQL `deregisterEndpoint` (after T9.1) |
```

S7. "Experimental operations", paragraph "Also unverified".

Old:
```
the `Routines-Version` header value `3.0.264101` (the recordings hold no headers; reads do not send it, see [research/routine-recordings.md](research/routine-recordings.md))
```
New:
```
the `Routines-Version` header value `3.0.264101` (the recordings hold no headers; reads do not send it, see [research/routine-recordings.md](research/routine-recordings.md); the Android app sends the literal `3.0.286155` and an `x-amzn-TimezoneId` header according to the call-site report, a static finding, and whether the server enforces either is unknown, see plan T8.5)
```

S8 (after T7.1). "Group integrity scan", first paragraph.

Old:
```
`--probe` never sends a request today, because no read-only by-id endpoint read is derivable from existing code with reasonable confidence; each dangling member is reported as `unsupported` instead of guessing a request shape.
```
New:
```
`--probe` sends a read only by id endpoint read for each dangling member and reports it as present (not in the inventory), absent or unknown; any error or malformed answer is unknown, never absent.
```

S9. Threat model table, row "Duplicated write", first cell sentence.

Old:
```
Writes are never retried by alexactl, and every non-GET request sets `isRetry` so alexa-remote2 does not replay it.
```
New:
```
Writes are never retried by alexactl, and every non-GET request sets `isRetry` so alexa-remote2 does not replay it. The client library bridge sets `isRetry` on every request it sends, GET included, so alexa-remote2's hidden retry after 10 to 60 seconds never runs for library calls.
```

S10 (required before live). New section after "Safe order for live tests".

New:
```
## Live write runner

Live writes of the client library are never Jest tests and never call the library directly. They are scripts under `tests/live-write/` run by the owner on the host that has the session, and they build every write through `createGateway` with the real flags, snapshot directory, audit file and verify layer, so the dry run guard, snapshot, audit line and double verification apply exactly as for the CLI. A run starts only when `CI` is unset, `ALEXACTL_LIVE_WRITE` equals an unused approval id in `live-approvals.json`, every target is listed in `live-test-devices.json`, both files are owned by the user and not group or other readable (Linux and macOS), a state snapshot of every target exists, and a typed confirmation read from an interactive terminal names the number of writes and the last 6 characters of each target id. Stdin that is not a terminal is refused, because an approvals file and an environment variable can be written by an agent. Approvals are single use. At most 2 writes per run for enablement (the write and its inverse) and 6 for control, at least 5 seconds between writes. A snapshot or state read that is unknown, a missing target, a non empty `error`, an echoed id that differs, a verification mismatch, a 429, a CAPTCHA or HTML body, an unexpected state of another allowlisted device or a security email ends the run; after a write was sent the runner makes exactly one inverse write to the recorded original state, unless the abort was a 429, CAPTCHA or HTML block, then verifies and audits it, and never loops. A failed restore writes `live-halt` and prints the owner's recovery step, which the owner wrote down before the first write. The category deny list (lock, door, garage, gate, security panel, camera, thermostat, siren, and Echo class endpoints for enablement) applies to every control and enablement write regardless of the CLI.
```

S11. Threat model row "Amazon blocks or changes the API", second cell, append: "A bounded identity ladder exists for reads, see Agent Terms position." And bullet "Use a secondary household account": append "The plan records the owner's choice as OG-ACCT."

### docs/todo.md

T1 (required before any commit of docs). Scrub, by location, so the real values are not repeated here. In "In progress", the bullet that starts "Finding from that run": replace the full endpoint id in backticks (line 34) with `amzn1.alexa.endpoint.<redacted>`. In "Remaining", the bullet "Third-party Echo Buds registrations": replace the quoted name of the third party in "6 '...' (ECHO)" with "6 Echo Buds registrations named after a third party (ECHO)". Both values are already in git history; T11.3 decides whether the publication path is a fresh export.

T2. "Remaining" bullet "By-id endpoint read for `groups check --probe`".
Add at the end: " Planned: plan alexa-client-implementation T5.2 (read verification) and T7.1 (command). The `getFireTVEntities` lead is dropped: the name does not occur in the app (spec section 1)."

T3. Bullet "Per-device detail for smart home devices".
Add at the end: " Planned as T7.2 after the live state read (T5.3)."

T4. Bullet "Verify the `Routines-Version` header (`3.0.264101`) and the sensitive keyword list against real routines."
Add: " The app sends `3.0.286155` plus `x-amzn-TimezoneId` (call-site report, static). The header half becomes plan task T8.5 (needs gate OG-W6); the keyword list and `ParallelNode` stay open."

T5. Bullet "Echo delete live test".
Add: " Plan T9.2 (offline \"Alexa App for PC\" entry by this REST route, after checking it is not alexactl's own session device, gate OG-W4); `deregisterEndpoint` only on failure (T9.3)."

T6. Bullet "Unobserved value: `applianceNetworkState.reachability`".
Add: " Plan T5.4: the owner briefly unplugs one smart plug while the tool reads state; a finding of \"not observed in 10 minutes\" is valid and keeps the mapping unverified."

T7. Bullet "Watch alexa-remote2 upgrades (issue 319, the phoenix 403, the GraphQL migration), pin ... and prepare a drop-in GraphQL adapter for device state."
Add: " The adapter half is covered by plan Phases 4 to 6 (`lib/alexa-client` plus the bridge). The pin stays open."

T8. Bullet "Decide repository visibility".
Add: " Gated by plan OG-LEGAL: the owner decision section of `docs/legal.md` must exist first, the default publication path is a fresh export (T11.3)."

T9. Bullet "Groups probe: a live read-only GraphQL probe for `memberDevices.items[].associatedUnits`...".
Add: " Partly answered by plan T5.2 (the by id read can include `associatedUnits`); the group type marker stays open."

T10. Bullets "Record fixtures for the write paths" and "Live test in the safe order".
Add to each: " Write fixtures come from the plan's gated live runs (T8.3, T9.2, T10.3) through `tests/live-write`, see safety.md."

T11. Third-party Echo Buds bullet: add " The owner may try `devices disable` first (plan T8.4)."

T12. New Remaining items (append at the end, before "Accepted risks"):
```
- [ ] Generated Alexa client `lib/alexa-client` and its integration, plan `docs/plans/alexa-client-implementation.md` (14 decisions, 12 owner gates, phases 0 to 11). Next: T0.1, T0.2, T0.7, spikes T0.4 to T0.6.
- [ ] Owner decision section in `docs/legal.md` (plan T0.1, gate OG-LEGAL) before any public repository, package or release. Includes the solicitor questions.
- [ ] Commit the `rev/` line of `.gitignore` and add the structural identifier scanner to CI (plan T0.7).
- [ ] APKMirror fingerprint comparison for the base APK is still open (`docs/research/alexa-apk-provenance.md`); decide whether it must close before the first live write (plan question 9).
- [ ] Control commands (`devices power`, brightness) as a CLI: only after the client proves control live in plan Phase 10; separate owner request, `--confirm <id>` to turn a plug off.
- [ ] Choose the Amazon account for live steps (gate OG-ACCT): secondary household account advised.
```

### docs/architecture.md

A1. Layers code block, after the `src/gateway/` line.

Old:
```
src/gateway/               facade composition, decorators, adapters, wire schemas
```
New:
```
src/gateway/               facade composition, decorators, adapters, wire schemas, client barrel and bridge
lib/alexa-client/          generated Alexa client library (npm workspace), imported only by src/gateway/client
```

A2. Dependency rules, first bullet pair.

Old:
```
- Only `gateway/adapters/remoteLib.ts` imports alexa-remote2. Only `session/authProxy.ts` imports alexa-cookie2.
```
New:
```
- Only `gateway/adapters/remoteLib.ts` and its sibling `remoteLibTransport.ts` import alexa-remote2. Only `session/authProxy.ts` imports alexa-cookie2. `lib/alexa-client` imports nothing from `src`, alexa-remote2 or alexa-cookie2 (an ESLint rule and a test on the built output enforce it), and alexactl imports it only through `src/gateway/client/index.ts`.
```

A3 (correction of an existing inaccuracy). Errors section, last paragraph.

Old:
```
`classifyHttpFailure(status, contentType, path, cause, body)` in `utils/errors.ts` and `classifyLibError` in `remoteLib.ts` do the mapping.
```
New:
```
`classifyLibError` in `remoteLib.ts` does the mapping for every call that goes through alexa-remote2 (status-less, from the message and the body). `classifyHttpFailure(status, contentType, path, cause, body)` in `utils/errors.ts` is status based and has no production caller today, only its tests.
```

A4. Transport port paragraph, after "Every non-GET request sets `isRetry: true` so alexa-remote2 does not replay it on a 503 or throttle answer."
Append: " The library bridge (`RemoteLibTransport`, plan Phase 4) sets it on every request, GET included."

A5 (after Phase 4, extend after each phase). New section after "Wire layer": "### Client library and bridge". Content: the library owns generated operation documents, schemas, validators, the HTTP identity ladder and `classifyResponse`; it defines the ports `HttpTransport`, `Credentials` and `IdentityStore`; alexactl supplies `RemoteLibTransport` (over `httpsGet` and `cookieData`, `isRetry` on every request, status and headers not observable), `errorMap.ts` (`ClientError.kind` to the existing error classes), `identityStore.ts` (attempt log, verdict, 24 hour marker, `live-halt`, files 0600 in the config directory) and the barrel. A table of migrated families and their state (legacy default or library default, kill switch variable `ALEXACTL_LEGACY_<FAMILY>` until T11.2) is updated after each phase.

A6 (after T6.1, T8.2, T9.1, T10.2). "Current classification": add `probeEndpoints` and `getEndpointState` to read, `setEndpointEnablement` and `setEndpointFeatures` to write (both `snapshot` and `experimental`), `deregisterEndpoint` to destructive; add the new `VerifyKind` entries and the experimental list.

### docs/development.md

D1. Scripts table.

Old rows:
```
| `npm run build` | `tsc -p tsconfig.build.json`, emits `dist/`; `postbuild` then runs chmod 755 on `dist/index.js` |
| `npm run typecheck` | `tsc --noEmit` over `src` and `tests`, unit tests included |
```
New rows (final form depends on T1.1):
```
| `npm run build` | builds the library workspace (`npm run build -w @andremmfaria/alexa-client`), then `tsc -p tsconfig.build.json`, emits `dist/`; `postbuild` then runs chmod 755 on `dist/index.js` |
| `npm run typecheck` | builds the library declarations, then `tsc --noEmit` over `src` and `tests`, unit tests included |
| `npm run gen:check` | regenerates the library's spec derived artefacts and fails on any diff (runs on one ubuntu Node 24 cell in CI) |
| `npm run test:live:write` | approval gated live write scripts under `tests/live-write` (not Jest, never in CI, plan D12) |
```

D2. Toolchain notes, ESLint bullet: replace "ignores `dist`, `build`, `node_modules` and `docs`" with "ignores `**/dist/**`, `build`, `node_modules`, `docs` and `lib/alexa-client/src/generated/**`". Prettier bullet: add "generated library output is formatted at generation time and ignored by the check". Add bullet: "`lib/alexa-client` is an npm workspace with its own tsconfigs and a `tsconfig.tools.json` for the generator tools (run by Node, `.ts` specifiers, erasable syntax only); Jest maps `@andremmfaria/alexa-client` and `@andremmfaria/alexa-client/spec` to the library source."

D3. "End to end and live tests", after the `tests/live` bullet, new bullet: "`tests/live/alexa-client/` holds the library read harness: it sends one named query document, refuses any document that does not parse as a query and any non GET REST request, honours `live-halt`, writes raw answers to a private scratch directory and prints classes and counts only. It is a different mechanism from `tests/support/live.ts`, whose allow list is not extended. `tests/live-write/` holds the approval gated write runner (`npm run test:live:write`)."

D4. CI matrix paragraph: append "One ubuntu Node 24 step runs `npm run gen:check`. The structural identifier scanner runs on every cell."

D5. "Build the .deb and .rpm locally" paragraph: after T1.5 decides, add the staging of `lib/alexa-client` (or the subpath import fallback) to the description of what `build.sh` stages.

D6. "Doctor and fixtures policy", new bullets: "Library fixtures live in `lib/alexa-client/fixtures/recorded`, redacted by `tools/redact` with deterministic placeholders. Two scans guard them: a structural scan in the repository that runs in CI (endpoint ids that are not placeholders, serial, MAC, email and token shapes, home paths) and a private denylist kept in the config directory. A `VERIFIED-live` label needs the fixture id and hash, the hash of the sent document (`documentHash`), the run date and the profile id, and drops to `INFERRED` when the document text changes."

D7. "Add an adapter": add a sentence that an adapter for a library family calls generated operations through `src/gateway/client` and keeps only the domain mapper by hand.

### docs/legal.md

L1 (T0.1, required before any public step). New section after section 10 "Practical checklist", to be filled by the owner only.
New:
```
## Owner decision

Not decided yet. To be completed by the owner, dated. It must state: the publication path (a fresh export or squashed history, not a visibility flip of this repository, unless the T11.3 history checks of docs/plans/alexa-client-implementation.md pass); whether the identity ladder module ships in a published package (default: not exported); the project and package name given that both contain "alexa"; the README non affiliation and risk disclaimer; whether a solicitor was consulted; which items of section 10 are done; and the account used for live steps. Until this section is filled the repository stays private, the workspace package stays private and no release asset leaves the private repository.
```

L2. Section 2, after the "Use:" bullet, add: "- Planned scope control: the machine readable spec committed under `lib/alexa-client/spec` is trimmed by a scope file to the operations alexactl calls; the full 357 name table, raw documents and call-site dumps stay in the ignored `rev/` area (plan D3)."

L3. Section 10, item 5.

Old:
```
5. Check what user agent alexactl and alexa-remote2 send. Decide with advice whether to identify as an agent per the Agent Terms.
```
New:
```
5. Check what user agent alexactl and alexa-remote2 send (done: every request carries `Agent/alexactl`, see safety.md). Decide with advice whether to identify as an agent per the Agent Terms, and whether the bounded user agent ladder after a 403 (plan D6 rule 9, gate OG-LADDER) is acceptable.
```

L4. Section 11, append two items.
New:
```
11. Is a bounded, logged change of the user agent to another documented app identity after an HTTP 403 on a read, with `Agent/alexactl` always present, circumvention of a measure that limits agent access under the Agent Terms or the Acceptable Use Policy no circumvention term?
12. Does shipping that identity ladder in a published package change the answer to 11 or to 5?
```

### docs/plans/app-spec-adoption.md

P1. Line 3, start of the status line.
Old: `Status: draft rev 1, awaiting the owner's answers to the open questions at the end.`
New: `Status: superseded in part by docs/plans/alexa-client-implementation.md (see its section "What this plan replaces"). Items it marks REPLACED no longer apply, namely D5, D6, D10, the "no user agent" rules and the task ids T1.x to T7.x. Kept as the record of the first analysis.`

P2 (before first commit). Line 38, in the second Challenge item: replace the endpoint id prefix inside the parentheses with `amzn1.alexa.endpoint.<redacted>`.

P3. Mark superseded: at the end of the D6 table row, the "Risk" row about the user agent (line 231), the protocol sentence "Do not try other user agents to get past a 403" (line 94), the final criterion "a 403 never triggers a user agent variant" (line 262), and open question 6 (line 272), append "(superseded by plan alexa-client-implementation D6: a bounded, logged ladder, reads only, gate OG-LADDER)".

P4. D5 table row and the "Deferred, not scheduled: device control" paragraph: append "(replaced: plan alexa-client-implementation D11 and Phase 10 design the client now and prove it live on test devices, CLI later)".

### docs/plans/alexa-client-implementation-review-2.md

R2. Line 62: replace the quoted third party name with "a third party's name" (the T0.7 scanner scans `docs`, and the file is untracked).

### docs/research (spec files)

SP1. `docs/research/alexa-app-api-spec.md` lines 89 and 241 (`Routines-Version` statements): append "Superseded by `alexa-app-rest-callsites.md` sections 4.3 and 6: the app constant is `3.0.286155` (CONFIRMED-static); server enforcement is still UNKNOWN." Add under the title paragraph: "After plan Phase 2 the machine readable source of truth is `lib/alexa-client/spec`; this document is research input."

SP2. Same file, line 61: replace "Hosts counted: 15 production `alexa.amazon.<tld>` web API hosts (13 in the allowed set plus CN, ID, RU in BuildConfig makes 16 distinct, see table)" with "Hosts counted: 16 distinct `alexa.amazon.<tld>` web API hosts (13 in the allowed set plus CN, ID, RU in BuildConfig, see table)".

SP3. `docs/research/alexa-app-rest-callsites.md`: same pointer to `lib/alexa-client/spec` under the title paragraph after T2.x.

## Files

- Plan (edited): `docs/plans/alexa-client-implementation.md`
- This review: `docs/plans/alexa-client-implementation-review-3.md`
- No other file was edited, nothing committed, no Amazon contact.
