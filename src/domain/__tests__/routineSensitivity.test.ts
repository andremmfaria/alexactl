import { expect, test } from "@jest/globals";
import { UsageError } from "../../utils/errors.js";
import type { PortableRoutine } from "../../utils/types.js";
import { assertNotSensitive, findSensitiveActions } from "../routineSensitivity.js";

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
