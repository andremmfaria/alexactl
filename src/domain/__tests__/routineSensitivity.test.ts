import { expect, test } from "@jest/globals";
import { UsageError } from "../../utils/errors.js";
import { routineFromRead } from "../../gateway/wire/routineConvert.js";
import { readFixture } from "../../gateway/wire/__fixtures__/recorded.js";
import type { PortableRoutine } from "../../utils/types.js";
import { assertNotSensitive, findSensitiveActions } from "../routineSensitivity.js";
import { actionsOf } from "../routineNodes.js";

const routine = (...actions: Array<[string, Record<string, unknown>]>): PortableRoutine => ({
  name: "R",
  status: "DISABLED",
  triggers: [{ skillId: null, type: "CustomUtterance", payload: {} }],
  sequence: {
    kind: "serial",
    nodes: actions.map(([type, operationPayload]) => ({
      kind: "action" as const,
      type,
      skillId: null,
      operationPayload,
    })),
  },
});

test("actions on locks, doors and security are found, in nested payloads too", () => {
  expect(
    findSensitiveActions(routine(["Alexa.TextCommand", { text: "unlock the front door" }])),
  ).toHaveLength(1);
  expect(
    findSensitiveActions(
      routine(["Alexa.SmartHome.Batch", { directive: { name: "Alexa.LockController" } }]),
    ),
  ).toHaveLength(1);
  expect(
    findSensitiveActions(routine(["Alexa.TextCommand", { text: "disarm the alarm" }])),
  ).toHaveLength(1);
  expect(
    findSensitiveActions(routine(["Alexa.TextCommand", { text: "open the garage" }])),
  ).toHaveLength(1);
  expect(findSensitiveActions(routine(["Alexa.Security.Arm", {}]))).toHaveLength(1);
});

test("ordinary actions are not flagged, including words that merely contain lock", () => {
  expect(findSensitiveActions(routine(["Alexa.Speak", { textToSpeak: "good evening" }]))).toEqual(
    [],
  );
  expect(
    findSensitiveActions(routine(["Alexa.TextCommand", { text: "what is the clock time" }])),
  ).toEqual([]);
});

test("assertNotSensitive refuses unless allowSensitive is set", () => {
  const risky = routine(["Alexa.TextCommand", { text: "lock the door" }]);
  expect(() => assertNotSensitive(risky, false)).toThrow(UsageError);
  expect(() => assertNotSensitive(risky, false)).toThrow(/--allow-sensitive/);
  expect(() => assertNotSensitive(risky, true)).not.toThrow();
  expect(() =>
    assertNotSensitive(routine(["Alexa.Speak", { textToSpeak: "hi" }]), false),
  ).not.toThrow();
});

// The recordings are redacted: free text (utterances, announcement text, names) and ids are
// placeholders, so a keyword in real text cannot show up here. What these tests pin down is the
// real structure of the payloads and that none of the 12 routines, as recorded, trips the scan.
const recorded = (readFixture("recorded/routines.json") as unknown[]).map((raw) => {
  const result = routineFromRead(raw);
  if (!result.ok) throw new Error(result.reason);
  return result.routine;
});

test("recorded routines: no action of the 12 is flagged, and every smart home action is a Batch on an opaque target", () => {
  expect(recorded.flatMap(findSensitiveActions)).toEqual([]);
  const actions = recorded.flatMap((r) => actionsOf(r.sequence));
  expect(actions).toHaveLength(32);
  const batches = actions.filter((a) => a.type === "Alexa.SmartHome.Batch");
  expect(batches).toHaveLength(17);
  for (const batch of batches) {
    expect(Object.keys(batch.operationPayload).sort()).toEqual([
      "customerId",
      "operations",
      "target",
    ]);
    expect(typeof batch.operationPayload["target"]).toBe("string");
  }
  const operations = new Set(
    batches.flatMap((b) =>
      (b.operationPayload["operations"] as Array<{ type: string }>).map((o) => o.type),
    ),
  );
  expect([...operations].sort()).toEqual(["setBrightness", "turnOff", "turnOn"]);
});

test("a lock or unlock operation in the real Batch shape is flagged, but the target id alone is not inspected", () => {
  const batch = (type: string, target: string): [string, Record<string, unknown>] => [
    "Alexa.SmartHome.Batch",
    { customerId: "c", target, operations: [{ type }] },
  ];
  expect(findSensitiveActions(routine(batch("lock", "amzn1.alexa.endpoint.1")))).toHaveLength(1);
  expect(findSensitiveActions(routine(batch("unlock", "amzn1.alexa.endpoint.1")))).toHaveLength(1);
  // A turnOff aimed at the endpoint id of a lock or a garage door opener looks like any other
  // device: the scan cannot see device categories.
  expect(findSensitiveActions(routine(batch("turnOff", "amzn1.alexa.endpoint.1")))).toEqual([]);
});
