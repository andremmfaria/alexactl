# P-002 Implementation

Status: ready
Plan: [plan.md](plan.md)
Review: pending (no reviewer pass yet; every task here is small or owner gated)

## Tasks

| ID | Title | Size | Deps | Acts | Gate | Deploy | Source |
|---|---|---|---|---|---|---|---|
| P-002-T1 | Add tsc -p tools/tsconfig.json to npm run typecheck; add moduleNameMapper aliases for @andremmfaria/alexa-client and /spec (D8); tools/tsconfig includes tools which has little to check (TS18003 if run alone) | S | none | agent | none | none | 2026-12-02 handover section 7 |
| P-002-T2 | Tighten scanner allowlist: 46 entries, prose docs and routines.json allowlisted by file and kind without a pinned value | S | none | agent | none | none | 2026-12-02 handover section 3 |
| P-002-T3 | Package hosting and signing: apt and yum repository, GPG signing of deb and rpm (old T12.12) | L (plan) | P-001-T11.4, OG-LEGAL | owner and agent | OG-LEGAL | none | todo Remaining, plan T12.12 |
| P-002-T4 | Windows and macOS code signing and notarization, MSI via WiX if required, universal2 macOS build (old T12.13) | L (plan) | P-001-T11.4, OG-LEGAL | owner and agent | OG-LEGAL | none | plan T12.13 |
| P-002-T5 | winget, Scoop, Homebrew tap decision (old T12.14); unblocked on visibility, legal gate still applies | M (plan) | P-001-T11.4, OG-LEGAL | owner and agent | OG-LEGAL | none | plan T12.14 |
| P-002-T6 | Manual checks M1 to M18 of cross-platform.md on real Windows and macOS machines, secondary account (old T12.15 first half) | L (plan) | P-001-T11.4 | owner | none | none | plan T12.15, todo Remaining |
| P-002-T7 | Manual check of the deb on a real host: gpg, pass init, alexactl login, doctor; rpm only smoke tested on Fedora in a container (old T12.15 second half) | S | none | owner | none | none | todo Remaining |
| P-002-T8 | Test on Node 26: @tsconfig/node26 base, Jest ESM, --experimental-vm-modules, engines untested; record result only (old T12.16) | S (plan) | none | agent | none | none | plan T12.16, ADR risk R3 |
| P-002-T9 | Decide cosmiconfig versus hand rolled loader (Q-014; only an explicit path is loaded) | S | Q-014 | owner then agent | owner-gate | none | todo Remaining, ADR R9 |
| P-002-T10 | Consider ESLint recommendedTypeChecked (Q-015; a dropped await on a write path can skip or apply a call) | M | Q-015 | owner then agent | owner-gate | none | todo Remaining, ADR R7 |
| P-002-T11 | Cleanup deletes after owner agreement: Living room echo duplicate, 6 third party Echo Buds, 6 Echo Buds (2nd Generation), 2 amzn1.dgroup, duplicate SHIELD (4 copies) and Living Room Display (2); try devices disable first (P-001-T8.4) | M | Q-012, P-001-T9.2, P-001-T8.4 | owner | owner-gate (single use approvals) | none (account state changes) | todo Remaining and Done (cleanup review 2026-11-30) |
| P-002-T12 | Fix stale private wording left in research/desktop-packaging.md lines 159-164 (GitHub Packages described as private npm registry, private release download strategies); verify against the public facts first | S | none | agent | none | none | audit finding, T0.11 follow-up |
| P-002-T13 | Repeat on the current release: session export and import round trip, routines export and import, dry runs of group set-members, group delete, routine delete, routine trigger; also run doctor --online once more with the fixed build | S | none | owner on vermelho | none | none | todo release 0.3.0 line |
| P-002-T14 | Control CLI commands (devices power, brightness), --confirm <id> to turn a plug off. Parked | L | P-001-T10.3, P-001-T10.4 | agent | owner request | none | todo Remaining |

## Task detail

Detail for each task lives in the Source column. P-002-T3 to T5 and T14 are parked until their revive condition in todo.md is met.

## Verification

A task is done with a command and its output recorded in a handover.

## Monitoring tasks

None; this plan adds no runtime behavior.
