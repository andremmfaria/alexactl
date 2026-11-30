# ADR: real routine read fields in routineFromRead

Status: accepted, 2026-11-30. Ground truth: the 12 redacted routines in `tests/support/fixtures/recorded/routines.json` (one amazon.co.uk account). Everything below about what Amazon accepts on write is still UNVERIFIED.

## Context

`routineFromRead` refused every real routine because it treated any top level field with a value as one that "would be lost". Real routines carry `@type`, `owner`, `clientAlias`, `type` and `tags` at the top level, so routine export marked all 12 as not convertible. Checking the recordings further showed three more things that blocked conversion: `ParallelNode` containers (8 of 12 routines, one node each, each holding only action nodes), a server assigned `primitiveId` on every node and trigger, and a `nodeState` object (`{ name }`) on 4 action nodes. Trigger objects also carry `id`, `imageUrl` and `primitiveId`, and the sequence carries `sequenceId`.

## Decision

Per field, the rule is: validate what changes the meaning of the routine, drop what the write shape cannot carry and the server assigns, refuse anything else that has a value.

| Field | Seen | Decision | Why |
| --- | --- | --- | --- |
| `@type` | `com.amazon.alexa.behaviors.model.Automation` on all 12 | validate, then drop | A different type is a different object we have not seen. Absent is accepted so hand written fixtures keep working. |
| `type` | `ROUTINE` on all 12 | validate, then drop | Same reason; other automation kinds (timers, guards) are not routines. |
| `owner` | `{ @type: OwnerId, ownerType: CUSTOMER, id }` | validate `ownerType` is `CUSTOMER`, then drop | The write assigns the owner server side, and a customer id has no place in an export file. A non customer owner (shared or household) is refused: we would silently re-create it as ours. |
| `clientAlias` | one constant string | drop | Client bookkeeping, not in the write shape. |
| `tags` | empty or a few strings | drop | Not in the write shape (per the alexa-mcp write API), and the redacted values give no hint of what they mean. Dropping is lossy for export; if tags turn out to matter, add an optional field to the export format then. |
| `ParallelNode` | 8 nodes in 8 routines | preserve as `kind: "parallel"` | Dropping it would change execution order (parallel became serial or lost). The write shape mirrors `SerialNode` (`nodesToExecute`). Whether Amazon accepts it on write is unverified. |
| node `primitiveId`, sequence `sequenceId`, trigger `id`, `imageUrl`, `primitiveId` | all | drop | Server assigned ids and a display icon. The write body sends `id: null` for triggers. |
| node `nodeState` | `{ name }` on 4 action nodes | drop | Only a display name was seen. Unverified: it might be the label the app shows for a device. |
| trigger fields other than the above | `timeLapse`, `clientData`, `context`, `presentationDataList`, all null | refuse when they have a value | They were never checked before; a non null value would be silently lost. |
| other top level and node fields (`person`, `condition`, `experience`, `groupId`, `identifiers`, `nlDescription`, `presentationDataList`, node `name`, `tag`, `clientData`, `context`) | all null | unchanged: refuse when they have a value | Keeps the existing "refuse rather than lose" rule. |

## Alternatives considered

- Preserve every unknown field in a `raw` blob in the export: rules out itself, because the write shape is explicit and an import would either send unknown fields to Amazon or ignore them, so the blob would only mislead.
- Drop everything unknown without checking: rejected, the converter's value is that a routine that comes through is faithful.
- Bump the export version for `parallel`: not done. The change is additive, existing version 2 files stay valid, and an older build reading a new file fails the schema with the usual "not a version 2 file" error.

## Consequences

- All 12 recorded routines convert and round trip through the export file and the write body (unit tests in `routineConvert.test.ts`, e2e in `tests/e2e/cli/commands/recorded.test.ts`).
- A routine exported from a real account can contain device targets and spoken text; the file stays 0600.
- Risk to check on the first live import: Amazon may reject `ParallelNode` in `sequenceJson`, or require fields we dropped. Import stays experimental and creates the routine DISABLED.
