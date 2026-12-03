# P-001 remaining tasks

Live task list for the legacy plan. The original plan is `implementation.md` in this folder and stays untouched; where the two differ in acceptance text the original wins, where they differ in status this file wins. IDs are the plan task numbers prefixed with `P-001-`. Verified against git (branch tip 58ec5f3) and CI run 46930498240 on 2026-12-03. Acts: C is Craftsman, O is the owner. Sizes: S is 0.5 day, M 1.5, L 3. T12.12 to T12.16 moved to P-002 (one owner plan per outcome).

| ID | Old T | Title | Size | Deps | Acts | Gate | Status | Evidence or note |
|---|---|---|---|---|---|---|---|---|
| P-001-T0.1 | T0.1 | Owner decision section in legal.md | S | none | O | OG-LEGAL (stays open) | done, verified | docs/legal.md section "Owner decision" (line 226 of baseline), dated 2026-12-01; OG-LEGAL stays open |
| P-001-T0.7 | T0.7 | Publication hygiene baseline (parts a, b, c) | S | T1.1 (part b only; parts a and c none) | C | none | done, verified | a: .gitignore line 6 rev/, git ls-files rev = 0, git log --all -- rev = 0; b: 49d3147 (tools/redact, 46 allowlist entries, CI step Identifier hygiene scan green on run 46930498240 all 6 cells); c: working tree scrub 2026-12-01, supported by green scan |
| P-001-T0.2 | T0.2 | Owner answers gating questions, record OG-ACCT | S | none | O | OG-ACCT (satisfied) | done, verified | plan section Answers: all 13 owner answers, OG-ACCT satisfied 2026-12-01. Spike verdicts added in 58ec5f3. Q9 outcome still pending (T0.9). Unblocks T1.3 and T0.10 |
| P-001-T0.3 | T0.3 | Live baseline on vermelho | S | none | O | none | open, verified | no baseline recorded anywhere; owner on vermelho |
| P-001-T0.4 | T0.4 | Spike: what remote.httpsGet can do | S | none | C | none | done, verified | verdict in plan Answers (commit 58ec5f3); spike evidence copied to docs/project/plans/P-001-alexa-client/spike-evidence/T0.4/ (verdict.md, httpsget-spike.cjs; not a committed test, only src/gateway/adapters/__tests__/remoteLib.test.ts exists) |
| P-001-T0.5 | T0.5 | Spike: TypeSpec go or no-go | S | none | C | none | done, verified | verdict GO in plan Answers (58ec5f3); evidence in docs/project/plans/P-001-alexa-client/spike-evidence/T0.5/ |
| P-001-T0.6 | T0.6 | Spike: toolchain compatibility | S | none | C | none | done, verified | pinned set and own emitter verdict in plan Answers (58ec5f3); evidence in docs/project/plans/P-001-alexa-client/spike-evidence/T0.6/ |
| P-001-T0.8 | T0.8 | Pin alexa-remote2 and alexa-cookie2 | S | none | Craftsman | none | done, verified | 76cbad6 on main and origin/main: package.json alexa-cookie2 5.0.6, alexa-remote2 8.1.1 exact; docs/development.md paragraph |
| P-001-T0.9 | T0.9 | Q9 APKMirror fingerprint check | S | none | owner | none | done, verified | 2026-12-03: APKMirror page for 2.2.734327.0 shows cert SHA-256 2f19adeb...6d7625, equal to the APKPure base APK cert; recorded in R-009 and D-034 |
| P-001-T0.10 | T0.10 | Create live allowlist and approvals files | S | T0.2 | owner | none | open, unverified | private files live outside the repo; cannot be checked from here; handovers say none exists |
| P-001-T0.11 | T0.11 | Fix stale private statements in docs | S | none | Craftsman | none | done, verified | 7a44e02 on main and origin/main. Caveat: research/desktop-packaging.md lines 159-164 still say GitHub Packages is a private npm registry (see P-002-T12) |
| P-001-T1.1 | T1.1 | Workspace package skeleton | M | T0.4, T0.5, T0.6 | C | none | done, verified | 60dc132 (lib/alexa-client package.json, src/index.ts SPEC_VERSION, tsconfigs, root workspaces); typecheck, lint, build green in CI 46930498240. Gap: no moduleNameMapper alias for @andremmfaria/alexa-client yet (P-002-T1) |
| P-001-T1.2 | T1.2 | Lint and format boundaries | S | T1.1 | C | none | done, verified | cda39f2 (eslint.config.js boundaries, .prettierignore); lint and format green in CI. No committed negative test of a deliberate bad import |
| P-001-T1.3 | T1.3 | CI six cells plus gen:check stub | M | T1.1, T0.2 | C | none | done, verified | c88210b, step ran green on ubuntu Node 24 in run 47082577317 |
| P-001-T1.4 | T1.4 | Test layout and scripts | S | T1.1 | C | none | done, verified | 24335cd: package.json test:live:write -> tests/live-write/run.mjs (prints nothing to do, exit 0); test:live glob is **/tests/live/**; tests/live/alexa-client dir does not exist yet; npm test excludes live |
| P-001-T1.5 | T1.5 | Packaging spike and fix | M | T1.1 | C | none | done, verified | CI run 47082577317 on 96d840d: all 7 gate cells (incl. Node 26), Package amd64 and arm64, Bundle x4, Smoke x4 and Homebrew formula green |
| P-001-T2.1 | T2.1 | Spec data model | M | T1.1, T1.2, T1.4, T1.5, T0.7, T12.9 | C | none | done, verified | f8cb8d8: spec data model, validator and JSON schema, 19 tests; specVersion 0.0.0 until first import |
| P-001-T2.2 | T2.2 | Extractor for call-site rows and Appendix B | M | T2.1 | C | none | done, verified | 2a7854a: tools/extract, counts verified 615 = 606 emitted + 8 collapsed + 1 rejected, 357 names; full lists gitignored |
| P-001-T2.3 | T2.3 | Identity facts and hosts | S | T2.2 | C | none | done, verified | c588c05: profiles.yaml (P0 to P3, Agent/alexactl postfix) and 16 hosts verified from the spec table, deterministic extractor |
| P-001-T2.4 | T2.4 | REST catalog and modeled tier | M | T2.2, T0.5 | C | none | done, verified | a11dc9f: TypeSpec catalog (46) plus modeled tier (44) compiled to 90 OpenAPI operations with x-provenance; scope.yaml now holds the 14 REST families; T0.6 toolchain re-run on real output passed |
| P-001-T2.5 | T2.5 | GraphQL seeding | M | T2.1 | C | none | done, verified | 876f01f: 17 documents seeded (16 plus automations), idempotent, graphql-js parses all |
| P-001-T2.6 | T2.6 | SDL reconstruction tool | M | T2.5 | C | none | done, verified | 5af8da2: tools/infer-sdl, 152 types and 314 fields inferred, all 17 documents validate, RECONSTRUCTED header, --check passes |
| P-001-T2.7 | T2.7 | Real gen:check | S | T2.4, T2.6, T1.3 | C | none | done, verified | 0e5c0d4: gen:check chains extract, identity, gen-rest, infer-sdl and codegen-rest checks; fails on a hand edit, about 6 s |
| P-001-T3.1 | T3.1 | GraphQL codegen | M | T2.6, T2.7, T0.6 | C | none | done, verified | 9ea1d30: client-preset string mode, 17 operations, scalars mapped to unknown, no runtime graphql import (test greps dist), codegen-graphql --check in gen:check |
| P-001-T3.2 | T3.2 | REST codegen | M | T2.4, T0.6 | C | none | done, verified | 4c62d37: openapi-typescript types plus 90 row operation table, deprecated GetState and SetState excluded from the runtime surface, drift check |
| P-001-T3.3 | T3.3 | tools/emit-zod and generated validators | L | T3.1, T3.2 | C | none | done, verified | cad4aef: tools/emit-zod (278 lines), 107 validators (17 GraphQL, 90 REST), tolerant policy tests, gen:check covers it |
| P-001-T3.4 | T3.4 | Runtime core | M | T3.3 | C | none | done, verified | 0d69aaf: HttpTransport, Credentials, GraphqlClient, RestClient, header provider hook, 20 tests; Cookie and csrf are transport owned (D5) |
| P-001-T3.5 | T3.5 | classifyResponse and golden table | M | T3.4 | C | none | done, verified | d3b15cf: classifyResponse, 28 row golden table shared with an alexactl test, 10 rows carry alexactl override notes |
| P-001-T3.6 | T3.6 | Identity module (D6) | M | T3.4, T2.3 | C | OG-LADDER, OG-ID for live use | done, verified | 3f65fec: profiles P0 to P3, IdentityStore port, ladder state machine with all bounds, 28 tests; not exported from the barrel (D-026) |
| P-001-T3.7 | T3.7 | Typed read wrappers | S | T3.4, T3.3 | C | none | done, verified | f11f53b: listEndpoints, endpointState, listDeviceGroups, customerSmartHome with ok or unknown results; listEndpoints filters ids client side (confirm live in T5.2) |
| P-001-T3.8 | T3.8 | Typed setEndpointFeatures client (D11) | M | T3.4, T3.3 | C | none | done, verified | 94c39a9: setEndpointFeatures builder and parser, deny list, UnverifiedPayload brand, no consumer |
| P-001-T3.9 | T3.9 | Library README, CHANGELOG, coverage report | S | T3.1 to T3.8 | C | none | done, verified | 3d21a2a: library README (unofficial, OG-LEGAL open), CHANGELOG, generated COVERAGE.md with --check in gen:check |
| P-001-T4.1 | T4.1 | remoteLibTransport.ts and errorMap.ts | M | T3.4, T3.5, T0.8 | C | none | done, verified | b57549d: remoteLibTransport (4 argument httpsGet, isRetry always, Cookie and csrf stripped) and errorMap, 22 tests; no behavior change yet |
| P-001-T4.2 | T4.2 | Barrel, identityStore.ts, doctor self check | S | T4.1 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T4.3 | T4.3 | e2e mock and sandbox for library reads | S | T4.1 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T4.4 | T4.4 | Conditional: FetchTransport pulled forward | M | T0.4 (only if the spike says so) | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T5.0 | T5.0 | Live harness in tests/live/alexa-client | S | T3.7, T3.6, T4.1 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T5.1 | T5.1 | Introspection (D4 path 1) | S | T5.0, T0.2 | O | OG-READ, OG-ACCT, OG-LADDER if 403 | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T5.2 | T5.2 | By id reads | S | T5.1 | O | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T5.3 | T5.3 | State reads | S | T5.2 | O | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T5.4 | T5.4 | Unplug test | S | T5.3, OG-W3, T0.10 | O | OG-W3 | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T5.5 | T5.5 | GraphQL automations read | S | T5.2 | O | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T5.6 | T5.6 | Record fixtures, flip labels, live verification file | M | T5.1 to T5.5 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T5.7 | T5.7 | Identity verdict (conditional) | S | T5.0, T3.6 | O | OG-LADDER, OG-ID | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T6.1 | T6.1 | graphqlReads adapter and new read operations | M | T5.6 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T6.2 | T6.2 | listGroups through library with shadow comparison | M | T6.1 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T6.3 | T6.3 | Switch listGroups to library by default | S | T6.2 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T6.4 | T6.4 | Optional shadow inventory | M | T6.1, T5.6 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T7.1 | T7.1 | groups check --probe | M | T6.1, T5.2, T4.3 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T7.2 | T7.2 | devices show --state | M | T6.1, T5.3, T5.4 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T7.3 | T7.3 | doctor --online state and by id probes | S | T6.1 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T7.4 | T7.4 | Docs for the new commands | S | T7.1 to T7.3 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T8.1 | T8.1 | Move group writes and forgetEndpoint into library | M | T6.3 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T8.2 | T8.2 | setEndpointEnablement operation | M | T5.6, T8.1 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T8.3 | T8.3 | Live: disable and enable the bedside lamp | S | T8.2, OG-W1, T0.9, T0.10 | O | OG-W1, OG-ACCT, Q9 | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T8.4 | T8.4 | CLI devices disable and enable | M | T8.3 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T8.5 | T8.5 | Routines-Version and TimezoneId check | S | T8.3, OG-W6 | O | OG-W6 | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T9.1 | T9.1 | deregisterEndpoint in the library | S | T8.1 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T9.2 | T9.2 | Live: remove stale Alexa App for PC entry | S | T0.3, T8.3, OG-W4, T0.9 | O | OG-W4, OG-ACCT, Q9 | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T9.3 | T9.3 | Conditional: deregisterEndpoint on second entry | S | T9.2 failed or no-op, T9.1, OG-W5 | O | OG-W5 | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T10.1 | T10.1 | Conditional: FetchTransport | L | T3.4, T0.4 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T10.2 | T10.2 | Gateway operation setEndpointFeatures | M | T8.3, T3.8 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T10.3 | T10.3 | Live payload discovery on test devices | M | T10.2, OG-W2, T0.9, T0.10 | O | OG-W2, OG-ACCT, Q9 | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T10.4 | T10.4 | Docs proposal for control | S | T10.3 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T11.1 | T11.1 | Migration cleanup per completed family | M | T6.3, T8.1, T12.1, T12.2, optionally T6.4 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T11.2 | T11.2 | Remove D14 kill switches | S | T11.1 | C | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T11.3 | T11.3 | Legal gate check | S | T11.2, T0.1, OG-LEGAL | O | OG-LEGAL | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T11.4 | T11.4 | Release | S | T11.2, T12.11 | C | OG-REL (+OG-LEGAL) | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T12.1 | T12.1 | Owner run of safety.md step 7 via library path | M | T8.1, T0.10 | owner, then Craftsman for the flip commit when the owner asks | owner approval entries | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T12.2 | T12.2 | Throwaway forgetEndpoint run | S | T12.1, T9.2 | owner | owner approval entry | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T12.3 | T12.3 | Live checks: group replace and rename, device rename | M | T12.1, T0.10 | owner | owner approval entries | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T12.4 | T12.4 | Live checks: routine writes, ParallelNode, keywords | M | T8.5, T0.10 | owner | owner approval entries | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T12.5 | T12.5 | Live checks: Echo to group join, group type marker | S | T5.2, T5.6 | owner | OG-READ | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T12.6 | T12.6 | Researcher: open items coverage map | S | none | Researcher | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T12.7 | T12.7 | Reviewer: write path review, pass 1 | M | T8.2 | Reviewer | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T12.8 | T12.8 | Reviewer: control write review, pass 2 | S | T10.2 | Reviewer | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T12.9 | T12.9 | Record spike verdicts in Answers section | S | T0.4, T0.5, T0.6, T1.5 | Craftsman | none | done, verified | T0.4, T0.5, T0.6 and T1.5 paragraphs in plan Answers (T1.5 confirmed with CI run 47082577317), evidence copied to docs/project/plans/P-001-alexa-client/spike-evidence/; commit ee83224 |
| P-001-T12.10 | T12.10 | Apply architecture note A6 | S | T6.1, T8.2, T9.1, T10.2 | Craftsman | none | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T12.11 | T12.11 | Publish the library package | M | T3.9, T1.5, T11.3 | owner | OG-LEGAL | open, verified | not started: no files in the repo for it (checked tree of 58ec5f3) |
| P-001-T12.12 | T12.12 | Deferred: package hosting and signing | L | T11.4, OG-LEGAL | owner and Craftsman | OG-LEGAL | moved, verified | moved to P-002-T3 (one owner plan) |
| P-001-T12.13 | T12.13 | Deferred: Windows and macOS signing | L | T11.4, OG-LEGAL | owner and Craftsman | OG-LEGAL | moved, verified | moved to P-002-T4 (one owner plan) |
| P-001-T12.14 | T12.14 | Deferred: winget, Scoop, Homebrew tap | M | T11.4, OG-LEGAL | owner and Craftsman | OG-LEGAL | moved, verified | moved to P-002-T5 (one owner plan) |
| P-001-T12.15 | T12.15 | Deferred: real Windows, macOS, deb host checks | L | T11.4 | owner | none | moved, verified | moved to P-002-T6 and P-002-T7 (one owner plan) |
| P-001-T12.16 | T12.16 | Deferred: Node 26 test | S | none | Craftsman | none | moved, verified | moved to P-002-T8 (one owner plan) |
