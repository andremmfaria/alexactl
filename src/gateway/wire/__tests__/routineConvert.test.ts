import { expect, test } from "@jest/globals";
import {
  conditionRoutineFixture,
  parallelRoutineFixture,
  routineDetailFixture,
  singleActionRoutineFixture,
} from "../__fixtures__/routineDetail.js";
import {
  ROUTINES_EXPORT_FORMAT,
  ROUTINES_EXPORT_VERSION,
  routineFromRead,
  routineFromWriteBody,
  routineToWriteBody,
  routinesExportSchema,
} from "../routineConvert.js";
import type { PortableRoutine } from "../../../utils/types.js";

function portable(raw: unknown): PortableRoutine {
  const result = routineFromRead(raw);
  if (!result.ok) throw new Error(result.reason);
  return result.routine;
}

test("a read routine converts to the alexactl shape with decoded payloads", () => {
  const routine = portable(routineDetailFixture);
  expect(routine.name).toBe("Good evening");
  expect(routine.status).toBe("ENABLED");
  expect(routine.triggers).toHaveLength(1);
  expect(routine.triggers[0]!.payload).toMatchObject({ utterance: "good evening" });
  expect(routine.sequence.kind).toBe("serial");
  expect(routine.sequence.kind === "serial" && routine.sequence.nodes.map((n) => n.kind)).toEqual([
    "action",
    "action",
  ]);
});

test("the write body is flat with JSON string fields and a double encoded trigger payload", () => {
  const body = routineToWriteBody(portable(routineDetailFixture));
  expect(Object.keys(body).sort()).toEqual([
    "name",
    "sequenceJson",
    "status",
    "triggerJson",
    "triggerJsonList",
  ]);
  expect(body["behaviorId"]).toBeUndefined();
  expect(typeof body["triggerJson"]).toBe("string");
  expect(body["triggerJsonList"]).toEqual([body["triggerJson"]]);
  const trigger = JSON.parse(body["triggerJson"] as string);
  expect(trigger).toMatchObject({
    "@type": "com.amazon.alexa.behaviors.model.Trigger",
    id: null,
    skillId: null,
    type: "CustomUtterance",
  });
  // double encoded: the payload is itself a JSON string
  expect(typeof trigger.payload).toBe("string");
  expect(JSON.parse(trigger.payload).utterance).toBe("good evening");
  const sequence = JSON.parse(body["sequenceJson"] as string);
  expect(sequence["@type"]).toBe("com.amazon.alexa.behaviors.model.Sequence");
  expect(sequence.startNode["@type"]).toBe("com.amazon.alexa.behaviors.model.SerialNode");
  // operationPayload is an object, not a string
  expect(typeof sequence.startNode.nodesToExecute[0].operationPayload).toBe("object");
});

test("a single action is the start node itself, and an edit carries behaviorId", () => {
  const body = routineToWriteBody(portable(singleActionRoutineFixture), { behaviorId: "amzn1.x" });
  expect(body["behaviorId"]).toBe("amzn1.x");
  expect(body["status"]).toBe("DISABLED");
  const sequence = JSON.parse(body["sequenceJson"] as string);
  expect(sequence.startNode["@type"]).toMatch(/OpaquePayloadOperationNode$/);
});

test("round trip: read shape -> alexactl -> write body -> alexactl is lossless", () => {
  for (const raw of [routineDetailFixture, singleActionRoutineFixture]) {
    const first = portable(raw);
    const second = routineFromWriteBody(routineToWriteBody(first));
    expect(second).toEqual(first);
  }
});

test("round trip through JSON text, as the export file and the request body travel", () => {
  const first = portable(routineDetailFixture);
  const viaFile = JSON.parse(JSON.stringify(first)) as PortableRoutine;
  const viaWire = JSON.parse(JSON.stringify(routineToWriteBody(viaFile)));
  expect(routineFromWriteBody(viaWire)).toEqual(first);
});

test("a string trigger payload from the read shape is decoded and re-encoded once", () => {
  const raw = {
    ...singleActionRoutineFixture,
    triggers: [
      { skillId: null, type: "CustomUtterance", payload: JSON.stringify({ utterance: "x" }) },
    ],
  };
  const routine = portable(raw);
  expect(routine.triggers[0]!.payload).toEqual({ utterance: "x" });
  const trigger = JSON.parse(routineToWriteBody(routine)["triggerJson"] as string);
  expect(JSON.parse(trigger.payload)).toEqual({ utterance: "x" });
});

test("unsupported node types and fields that would be lost make a routine non convertible", () => {
  const parallel = routineFromRead(parallelRoutineFixture);
  expect(parallel).toMatchObject({ ok: false });
  expect(!parallel.ok && parallel.reason).toMatch(/unsupported node type .*ParallelNode/);
  const conditional = routineFromRead(conditionRoutineFixture);
  expect(!conditional.ok && conditional.reason).toMatch(/would be lost: conditions/);
  expect(routineFromRead({ name: "x" })).toMatchObject({ ok: false });
  expect(routineFromRead({ ...singleActionRoutineFixture, name: null })).toMatchObject({
    ok: false,
    reason: "routine has no name",
  });
});

test("the export file schema accepts our format and rejects unknown shapes and versions", () => {
  const entry = {
    convertible: true,
    sourceId: "a",
    name: "n",
    routine: portable(singleActionRoutineFixture),
  };
  const doc = {
    format: ROUTINES_EXPORT_FORMAT,
    version: ROUTINES_EXPORT_VERSION,
    routines: [entry],
  };
  expect(routinesExportSchema.safeParse(doc).success).toBe(true);
  expect(routinesExportSchema.safeParse({ ...doc, version: 1 }).success).toBe(false);
  expect(routinesExportSchema.safeParse({ ...doc, format: "other" }).success).toBe(false);
  const badNode = {
    ...entry,
    routine: { ...entry.routine, sequence: { kind: "parallel", nodes: [] } },
  };
  expect(routinesExportSchema.safeParse({ ...doc, routines: [badNode] }).success).toBe(false);
  const extra = { ...entry, routine: { ...entry.routine, smuggled: true } };
  expect(routinesExportSchema.safeParse({ ...doc, routines: [extra] }).success).toBe(false);
});
