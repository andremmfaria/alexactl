# P-002 Miscellaneous open work

Status: in progress
Approved by owner: pending
Related: P-001, Q-014 to Q-017, D-008

## Problem

Open work that does not belong to the generated client library: packaging gaps, signing and distribution channels, real machine checks, config and lint choices, account cleanup and stale wording.

## Outcome

Each item either ships, is decided against by the owner, or stays parked with a revive condition.

## Non-goals

The generated client library and its integration (P-001). Anything that publishes before OG-LEGAL is complete.

## Approach

Small agent tasks first (P-002-T1, T2, T8, T12), owner checks on real machines and the real account (T6, T7, T11, T13) when the owner has time, distribution work (T3 to T5) only after the first library release and the legal gate.

## Acceptance

- [ ] Every task in implementation.md is done, dropped by owner answer, or parked with a revive condition.

## Monitoring

None needed: no runtime behavior is added. CI jobs named in the tasks are their own proof.

## Risks and safety

T11 deletes entries on the real Alexa account and needs single use approvals and the P-001 write gates. Distribution tasks are publications and wait for OG-LEGAL.

## Owner questions

Q-012 (cleanup deletes), Q-014 (cosmiconfig), Q-015 (typed ESLint), Q-016 (Node 26), Q-017 (distribution channels). Defaults are in todo.md.
