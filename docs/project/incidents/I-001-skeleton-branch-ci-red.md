# I-001 CI red on the skeleton branch (packed tarball smoke)

Status: open
Detected: 2026-12-03 09:30 UTC. Detected by: review (orchestrator audit of CI runs during the docs migration).
Impact: the branch `lib/alexa-client-skeleton` cannot pass CI on 4 of 6 cells, so the package, smoke, desktop and Homebrew jobs are skipped and P-001-T1.5 is unproven. `main` is green and no release is affected.

## Timeline

- 2026-12-02: branch pushed (58ec5f3), CI run 46930498240 starts; this also created the permanent tag `lib-alexa-client-skeleton-0.3.0`.
- 2026-12-02: ubuntu and windows cells (Node 22 and 24) fail at the step "Smoke test the packed tarball"; macOS cells pass.

## Cause

Hypothesis, matching the ubuntu log (`tar: stdout: write error`, exit 2; windows exit 141): `tar -tzf <tgz> | grep -q ...` under bash pipefail. `grep -q` exits at the first match, tar receives SIGPIPE and the pipeline fails. macOS bsdtar tolerates it. The same pattern is in the Homebrew job. Not yet proven by a rerun.

## Fix and prevention

Planned under P-001-T1.5: capture the listing to a variable or file before grepping. Add the same fix to the Homebrew job.

## Follow-ups

P-001-T1.5, P-001-T12.9 (the T1.5 verdict in the plan Answers section is provisional), D-008 (provisional), Q-002.
