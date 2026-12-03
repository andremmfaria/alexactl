# I-001 CI red on the skeleton branch (packed tarball smoke)

Status: resolved
Detected: 2026-12-03 09:30 UTC. Detected by: review (orchestrator audit of CI runs during the docs migration).
Impact: the branch `lib/alexa-client-skeleton` cannot pass CI on 4 of 6 cells, so the package, smoke, desktop and Homebrew jobs are skipped and P-001-T1.5 is unproven. `main` is green and no release is affected.

## Timeline

- 2026-12-02: branch pushed (58ec5f3), CI run 46930498240 starts; this also created the permanent tag `lib-alexa-client-skeleton-0.3.0`.
- 2026-12-02: ubuntu and windows cells (Node 22 and 24) fail at the step "Smoke test the packed tarball"; macOS cells pass.

## Cause

Hypothesis, matching the ubuntu log (`tar: stdout: write error`, exit 2; windows exit 141): `tar -tzf <tgz> | grep -q ...` under bash pipefail. `grep -q` exits at the first match, tar receives SIGPIPE and the pipeline fails. macOS bsdtar tolerates it. The same pattern is in the Homebrew job. Proven by the rerun on 2026-12-03 (below).

## Fix and prevention

Fixed in c88210b (P-001-T1.5): the listing is captured to a variable before grepping, in the gates smoke step and the Homebrew job. Reproduced on devel first (old pattern exit 141, new pattern passes, negative grep fails). Rerun after the push of 96d840d: CI run 47082577317 passed every job.

## Follow-ups

P-001-T1.5, P-001-T12.9 (the T1.5 verdict in the plan Answers section is provisional), D-008 (provisional), Q-002.
