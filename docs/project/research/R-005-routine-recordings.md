# Routine recordings: what they say about the keyword list and the Routines-Version header

Source: the 12 redacted routines in `tests/support/fixtures/recorded/routines.json`, recorded 2026-11-30 from one amazon.co.uk account with alexa-remote2 8.1.1. Redaction replaced ids, names and all free text with placeholders, so this is evidence about structure only. Conversion decisions are in [../archive/decisions-legacy/routine-read-fields.md](../archive/decisions-legacy/routine-read-fields.md).

## What the recordings contain

- 32 action nodes in 12 routines, 11 trigger type `CustomUtterance` and 1 `Alexa.Trigger.Event.Sunset`.
- Action types: `Alexa.SmartHome.Batch` (17), `Alexa.FlashBriefing.Play` (4), `Alexa.Music.PlaySearchPhrase` (2), `Alexa.GoodMorning.Play` (2), and one each of `Alexa.DeviceControls.Volume`, `Alexa.Operation.FireTV.TurnOn`, `AlexaAnnouncement`, `Alexa.Sound`, `Alexa.Operation.Video.PlaySearchPhrase`, `Alexa.Weather.Play`, `Alexa.Traffic.Play`. No `Alexa.TextCommand` action occurs.
- Every smart home action is `Alexa.SmartHome.Batch` with the payload keys `customerId`, `target` (an endpoint id) and `operations`. The operation types seen are `turnOn`, `turnOff` and `setBrightness`.

## Sensitive keyword list

Checked offline (unit tests in `src/domain/__tests__/routineSensitivity.test.ts`):

- None of the 12 routines is flagged. There are no false positives on the structural keys and values of the real payloads (`deviceType: ALEXA_AUDIO_ACTION_DEVICE_TYPE`, `ALEXA_CURRENT_DEVICE_TYPE`, `operations`, `skillId` placeholders).
- The existing unit tests assumed a smart home shape with a `directive.name` of `Alexa.LockController`. That shape does not occur. Real smart home actions carry only an operation type and an opaque endpoint id.
- A `lock` or `unlock` operation type in the real Batch shape is still flagged (the pattern matches the bare words).

Not verifiable offline, and now known gaps:

- The scan cannot tell that a `turnOn` or `turnOff` Batch targets a lock, a garage door opener or a security panel, because the target is an endpoint id and the payload names no category. Catching it needs the endpoint inventory (device category per id) at import time. Not built.
- The real operation names for locks (`lock`, `unlock`, or something else) were never observed, because no recorded routine touches a lock. The words `lock` and `unlock` are a guess.
- Free text was redacted, so the keyword scan over utterances, announcement text and search phrases has not been tried on real wording.
- Whether `Alexa.TextCommand` actions exist on real accounts is unknown; none was recorded.

## Routines-Version header

- The header is sent only by the write adapter (`src/gateway/adapters/behaviors.ts`: validate, create, edit). Routine reads go through alexa-remote2 `getAutomationRoutines`, which sends no `Routines-Version` header, and the live read on 2026-11-30 returned all 12 routines. So reads do not need it.
- The value `3.0.264101` matches the constant in alexa-remote2 8.1.1 (`alexa-remote.js`, five places) and alexa-mcp. That is one lineage, not independent confirmation.
- The recordings hold response bodies only, no request or response headers, so nothing in them can confirm or refute the value, and no response field reports a routines version.
- Unverified: whether Amazon still accepts `3.0.264101` on a write. The only symptom of a stale value would be HTTP 200 with `Input failed to validate` on the first validate or create call, which cannot be reproduced offline. Verifying needs one write against a secondary account (see [../reference/ops/safety.md](../reference/ops/safety.md), safe order for live tests).

## Also unverified after this work

- `ParallelNode` in `sequenceJson` on write (read from 8 real routines, never written).
- Whether dropping `nodeState`, `tags`, `clientAlias` and the server assigned ids on write loses anything Amazon needs.
- Whether Amazon returns the same shapes for other trigger types (the sunset trigger converts, but only one was recorded).
