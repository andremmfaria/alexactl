# TODO

Updated: 2026-12-03 09:45 UTC by orchestrator. Last handover: [2026-12-03-0939](handovers/2026-12-03-0939.md).

Functional means: the CLI reads the real account reliably on all six CI cells, writes only through the verified gateway path, and the generated client library backs the reads. A tick means verified live, with evidence in a handover. Done work lives in handovers and `ledger.md`; the old changelog style todo is `archive/todo-legacy-2026-12-03.md`.

## Now (max 5, in order)

- [ ] P-001-T1.5 Fix the packed tarball smoke (tar piped to grep -q under pipefail, also in the Homebrew job) and get the branch CI green. [agent] [none] plan: [remaining-tasks](plans/P-001-alexa-client/remaining-tasks.md)
- [ ] P-001-T1.3 Add the CI gen:check stub step. [agent] [none]
- [ ] P-002-T1 Add the tools tsc to `npm run typecheck` and the library moduleNameMapper aliases. [agent] [none] plan: [P-002](plans/P-002-misc-open-work/implementation.md)
- [ ] P-001-T0.3 Live baseline on vermelho: `login check`, `doctor --online`, `groups check`; expect 17 Echo, 96 smart home, 7 groups, 12 routines. [owner-gate] [none]
- [ ] P-001-T12.6 Researcher coverage map of the unverified review items. [agent] [none]

## Next (ordered)

- [ ] P-001-T12.9 Re-record the spike verdicts in the plan and copy the spike evidence into the repo. [blocked by P-001-T1.5]
- [ ] P-001-T2.1 Spec data model. [blocked by P-001-T12.9]
- [ ] P-001-T2.2 Extractor for call-site rows and Appendix B. [blocked by P-001-T2.1]
- [ ] P-001-T2.3 Identity facts and hosts. [blocked by P-001-T2.2]
- [ ] P-001-T2.5 GraphQL seeding. [blocked by P-001-T2.1]
- [ ] P-001-T2.4 REST catalog and modeled tier. [blocked by P-001-T2.2]
- [ ] P-001-T2.6 SDL reconstruction tool. [blocked by P-001-T2.5]
- [ ] P-001-T2.7 Real gen:check. [blocked by P-001-T2.4, P-001-T2.6, P-001-T1.3]
- [ ] P-001-T3.1 Phase 3 start: GraphQL codegen, then T3.2 to T3.9 per remaining-tasks. [blocked by P-001-T2.7]
- [ ] P-001-T4.1 remoteLibTransport and errorMap. [blocked by P-001-T3.5]
- [ ] P-001-T5.0 Live harness. [blocked by P-001-T4.1]
- [ ] P-001-T5.1 Live reads on vermelho, introspection first. [owner-gate] [blocked by P-001-T5.0, P-001-T0.10]
- [ ] P-001-T6.1 First read migrations with kill switch. [blocked by P-001-T5.6]
- [ ] P-001-T8.1 Move group writes into the library. [blocked by P-001-T6.3]
- [ ] P-001-T8.3 Live lamp disable and enable. [owner-gate] [blocked by P-001-T8.2, P-001-T0.9, P-001-T0.10]
- [ ] P-001-T11.3 Legal gate check. [owner-gate] [blocked by P-001-T11.2]
- [ ] P-002-T2 Tighten the scanner allowlist (file level entries have no pinned value).
- [ ] P-002-T12 Fix stale private wording in R-006 lines 159 to 164.
- [ ] P-002-T13 Repeat the unchecked commands live on the current release. [owner-gate]

Phases 7 to 12 beyond the lines above are in the P-001 remaining-tasks table, in dependency order.

## Waiting on owner

- Q-001 Public documents finding (research, plan and legal docs already on origin/main). Default if no answer: accept, no rewrite, no force push; scanner hits get fixed forward. Links: D-018, D-019.
- Q-002 Skeleton branch and tag `lib-alexa-client-skeleton-0.3.0` already pushed. Default: keep both, allow further pushes of this branch only, never main without a go. Link: P-001-T1.5.
- Q-003 OG-LEGAL project and package name (both contain "alexa"). Default: keep the name, no package publish or distribution until answered. Link: R-012 section 8.
- Q-004 OG-LEGAL README non affiliation and risk disclaimer. Default: agent drafts it on a branch, owner approves before it lands on main.
- Q-005 OG-LEGAL solicitor consultation. Default: no solicitor, ladder stays opt in and unexported (D-026), not used live until OG-LADDER is recorded.
- Q-006 Q9 APKMirror fingerprint for 2.2.734327.0 (P-001-T0.9). Default: not done, so T8.3, T9.2 and T10.3 stay blocked.
- Q-007 Create `live-test-devices.json` and `live-approvals.json` by hand and confirm what is on sockets 3 and 4 (P-001-T0.10). Default: no files, all live writes stay blocked, reads proceed under OG-READ.
- Q-008 Write single use approval entries per gate as each step comes up. Default: none exist, the runner refuses every write.
- Q-009 Name an OG id for group writes (T12.1) and routine writes (T12.4). Default: no, single use approvals only.
- Q-010 Keep the read cap of 60 requests at 600 ms. Default: keep. Link: P-001-T5.0.
- Q-011 Waive the reviewer passes T12.7 and T12.8. Default: do not waive.
- Q-012 Cleanup deletes (stale Echo and duplicates, Echo Buds, dgroup entries). Default: delete nothing except the P-001-T9.2 entry after its gates. Link: P-002-T11.
- Q-013 Is "Alexa App for PC" alexactl's own session device, and are the two "This Device" entries phones. Default: treat it as possibly ours, T9.2 compares serial and type first.
- Q-014 cosmiconfig versus a hand rolled loader. Default: keep cosmiconfig. Link: P-002-T9.
- Q-015 ESLint recommendedTypeChecked. Default: park, keep recommended. Link: P-002-T10.
- Q-016 Node 26: change engines or add an allowed to fail CI cell. Default: record a test result only. Link: P-002-T8.
- Q-017 Distribution channels (hosting and GPG custody, signing purchases, Homebrew tap location). Default: nothing starts before OG-LEGAL and P-001-T11.4. Link: P-002-T3.

## Parked (each has a revive condition)

- P-001-T4.4 Conditional FetchTransport pull forward. Revive when: a 403 depends on a header the bridge cannot set, or an alexa-remote2 upgrade breaks httpsGet.
- P-001-T10.1 Conditional FetchTransport. Revive when: same trigger as P-001-T4.4, or a per request user agent is needed.
- P-001-T5.7 Identity verdict ladder. Revive when: a read returns 403 or HTML over the bridge in T5.1 to T5.3 and OG-LADDER is recorded.
- P-001-T9.3 Conditional deregisterEndpoint. Revive when: P-001-T9.2 failed or was a no-op and OG-W5 is recorded.
- P-001-T6.4 Optional shadow inventory. Revive when: P-001-T6.1 and P-001-T5.6 are done and the owner wants the comparison.
- P-002-T14 Control CLI commands (devices power, brightness). Revive when: P-001-T10.3 proves control live and the owner asks.
- P-002-T10 ESLint recommendedTypeChecked. Revive when: Q-015 is answered yes.
- P-002-T3 Package hosting and signing. Revive when: P-001-T11.4 is released and OG-LEGAL is complete.
- P-002-T4 Windows and macOS signing. Revive when: P-001-T11.4 is released and OG-LEGAL is complete.
- P-002-T5 winget, Scoop, Homebrew tap. Revive when: P-001-T11.4 is released and OG-LEGAL is complete.
- P-002-T6 Real Windows and macOS machine checks. Revive when: P-001-T11.4 is released or the owner has the machines and a secondary account.
- P-002-T7 Real host deb check. Revive when: P-001-T11.4 is released or the owner has a clean host.

## Open incidents and anomalies

- I-001 CI red on branch lib/alexa-client-skeleton (packed tarball smoke fails on 4 of 6 cells). Handled by P-001-T1.5.

---
Rules: one or two lines per item. No commit shas, no narrative, no done items, no superseded text. Every item has an ID that resolves to a plan task or an incident. Detail lives in the linked plan.
