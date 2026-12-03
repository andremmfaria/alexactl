# Move map

Old path to new path for the docs migration into `docs/project/` (working tree, not committed). Archived and handover text keeps the old paths; use this table to translate them.

| Old path | New path or STAYS |
|---|---|
| `docs/README.md` | `docs/project/README.md` |
| `docs/architecture.md` | `docs/project/reference/architecture/architecture.md` |
| `docs/decisions/architecture.md` | `docs/project/archive/decisions-legacy/architecture.md` |
| `docs/decisions/fix-review-correctness.md` | `docs/project/archive/decisions-legacy/fix-review-correctness.md` |
| `docs/decisions/fix-review-maintainability.md` | `docs/project/archive/decisions-legacy/fix-review-maintainability.md` |
| `docs/decisions/fix-review-safety.md` | `docs/project/archive/decisions-legacy/fix-review-safety.md` |
| `docs/decisions/routine-read-fields.md` | `docs/project/archive/decisions-legacy/routine-read-fields.md` |
| `docs/development.md` | `docs/project/reference/dev/development.md` |
| `docs/handovers/2026-12-01.md` | `docs/project/handovers/2026-12-01-2345.md` |
| `docs/handovers/2026-12-02.md` | `docs/project/handovers/2026-12-02-1659.md` |
| `docs/handovers/README.md` | `docs/project/handovers/INDEX.md` |
| `docs/install.md` | `docs/project/reference/ops/install.md` |
| `docs/legal.md` | `docs/project/research/R-012-legal.md` |
| `docs/login.md` | `docs/project/reference/ops/login.md` |
| `docs/plans/alexa-client-implementation-review-1.md` | `docs/project/plans/P-001-alexa-client/review-notes/review-1.md` |
| `docs/plans/alexa-client-implementation-review-2.md` | `docs/project/plans/P-001-alexa-client/review-notes/review-2.md` |
| `docs/plans/alexa-client-implementation-review-3.md` | `docs/project/plans/P-001-alexa-client/review-notes/review-3.md` |
| `docs/plans/alexa-client-implementation.md` | `docs/project/plans/P-001-alexa-client/implementation.md` |
| `docs/plans/app-spec-adoption.md` | `docs/project/archive/plans/app-spec-adoption.md` |
| `docs/plans/cross-platform-review-design.md` | `docs/project/archive/plans/cross-platform-review-design.md` |
| `docs/plans/cross-platform-review-exec.md` | `docs/project/archive/plans/cross-platform-review-exec.md` |
| `docs/plans/cross-platform.md` | `docs/project/archive/plans/cross-platform.md` |
| `docs/releasing.md` | `docs/project/reference/ops/releasing.md` |
| `docs/research/alexa-api-fixes.md` | `docs/project/research/R-002-alexa-api-fixes.md` |
| `docs/research/alexa-api-sources.md` | `docs/project/research/R-008-alexa-api-sources.md` |
| `docs/research/alexa-apk-provenance.md` | `docs/project/research/R-009-alexa-apk-provenance.md` |
| `docs/research/alexa-app-api-spec.md` | `docs/project/research/R-010-alexa-app-api-spec.md` |
| `docs/research/alexa-app-rest-callsites.md` | `docs/project/research/R-011-alexa-app-rest-callsites.md` |
| `docs/research/cross-platform.md` | `docs/project/research/R-001-cross-platform.md` |
| `docs/research/desktop-packaging.md` | `docs/project/research/R-006-desktop-packaging.md` |
| `docs/research/npm-audit.md` | `docs/project/research/R-004-npm-audit.md` |
| `docs/research/patterns-and-libs.md` | `docs/project/research/R-003-patterns-and-libs.md` |
| `docs/research/room-data.md` | `docs/project/research/R-007-room-data.md` |
| `docs/research/routine-recordings.md` | `docs/project/research/R-005-routine-recordings.md` |
| `docs/safety.md` | `docs/project/reference/ops/safety.md` |
| `docs/usage.md` | `docs/project/reference/ops/usage.md` |
| `docs/todo.md` | STAYS (owner archives it; README.md and tools/redact/allowlist.json still point at it) |

New files: `docs/project/templates/*.md` (8 copies from the skill), `docs/project/incidents/.gitkeep`, `docs/project/archive/MOVE-MAP.md`. `docs/project/handovers/INDEX.md` is the old `handovers/README.md` with new names. Handover renames use the UTC time of the last commit touching each file (2026-12-01T23:45Z, 2026-12-02T16:59Z).

Root files left in place: `README.md` (links rewired), `LICENSE`.
