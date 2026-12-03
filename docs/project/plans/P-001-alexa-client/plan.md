# P-001 Generated Alexa client library and its integration

Status: in progress
Approved by owner: 2026-12-01 (UTC), plan Rev 6 and the 13 answers in its Answers section
Related: R-009, R-010, R-011, R-012, D-001 to D-014, D-022 to D-028, Q-001 to Q-011, ledger rows for lib/alexa-client

## Problem

alexactl reaches Amazon through alexa-remote2 and hand written wire code. Every new read or write needs hand research, and the request shapes come from third party projects. The app API research (R-010, R-011) now describes the app's own REST and GraphQL surface, but nothing in the code is typed or checked against it.

## Outcome

A package `lib/alexa-client` (`@andremmfaria/alexa-client`) generated from a committed machine spec, with tolerant zod validators, an error classifier and a transport port. alexactl reads (and later writes) through it, each migrated family verified live and guarded by a temporary kill switch, with no new CLI beyond `groups check --probe`, `devices show --state` and `devices disable|enable`.

## Non-goals

Control CLI commands (parked as P-002-T14), publishing before OG-LEGAL, any use of the identity ladder outside the gated verdict task, writes to anything beyond the allowlisted test devices.

## Approach

Fourteen decisions are recorded in decisions.md (D-001 to D-014): spec in the repo as source of truth, TypeSpec for REST, GraphQL documents plus SDL, a bridge over alexa-remote2 first, identity as data, one error classifier, an npm workspace bundled into the root tarball, one tolerant zod emitter, live verification protocol, typed control writes without a CLI, an owner approved live write runner, spec versioning and a migration kill switch. The full design, phases 0 to 12 and the review rounds are in `implementation.md` (the original plan, untouched) and `review-notes/`. The live task list is `remaining-tasks.md`.

## Acceptance

- [ ] Library generated from the spec with `gen:check` green in CI (proof: CI run on the plan branch).
- [ ] Verified reads migrated with fail closed behavior (proof: live verification file from P-001-T5.6, recorded fixtures).
- [ ] Group writes moved and one reversible new write proven live on the lamp (proof: handover with the live run output, P-001-T8.3).
- [ ] Legal gate check recorded and release published (proof: P-001-T11.3 answer, release assets, P-001-T11.4).

The plan's own Definition of Done in `implementation.md` is the long form.

## Monitoring

alexactl is a CLI with no runtime service. Health is `alexactl doctor --online`, which gains a library self check (P-001-T4.2) and by id and state probes (P-001-T7.3), plus the six CI cells on every push. No alert or dashboard is needed.

## Risks and safety

Amazon traffic runs on the owner's real account with the limits in `reference/ops/safety.md`. Every live write needs a single use approval entry written by the owner (OG-W1 to OG-W6). OG-LEGAL stays open: the repository is public and every release or package publish is a publication. A branch push creates a permanent tag.

## Owner questions

Q-001 to Q-011 in todo.md, each with a default.
