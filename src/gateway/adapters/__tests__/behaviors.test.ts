import { expect, test } from "@jest/globals";
import { ResponseShapeError, UsageError } from "../../../utils/errors.js";
import type { PortableRoutine, Transport, TransportRequest } from "../../../utils/types.js";
import {
  inputFailedToValidate,
  routineCreated,
  routineCreatedWithoutId,
  validateOk,
  validateRejected,
} from "../../wire/__fixtures__/routineDetail.js";
import { routineFromWriteBody } from "../../wire/routineConvert.js";
import { BehaviorsAdapter } from "../behaviors.js";

const routine = (text = "hi"): PortableRoutine => ({
  name: "Say hi",
  status: "DISABLED",
  triggers: [{ skillId: null, type: "CustomUtterance", payload: { utterance: "hi" } }],
  sequence: {
    kind: "serial",
    nodes: [
      {
        kind: "action",
        type: "Alexa.Speak",
        skillId: null,
        operationPayload: { textToSpeak: text },
      },
      { kind: "action", type: "Alexa.Sound", skillId: null, operationPayload: { sound: "x" } },
    ],
  },
});

function fake(writeReply: unknown, validateReply?: (b: Record<string, unknown>) => unknown) {
  const sent: TransportRequest[] = [];
  const transport: Transport = {
    request: async (req) => {
      sent.push(req);
      if (req.path.endsWith("/operation/validate")) {
        const body = JSON.parse(req.body!);
        const payload = JSON.parse(body.operationPayload) as Record<string, unknown>;
        return validateReply ? validateReply(payload) : validateOk(payload);
      }
      return writeReply;
    },
  };
  return { adapter: new BehaviorsAdapter(transport), sent };
}

test("create: validate per action (payload as a JSON string), then one POST with normalized payloads", async () => {
  const { adapter, sent } = fake(routineCreated);
  const outcome = await adapter.saveRoutine({ routine: routine() });
  expect(outcome).toMatchObject({
    applied: true,
    result: { automationId: expect.stringContaining("automation") },
  });
  expect(sent.map((r) => [r.method, r.path])).toEqual([
    ["POST", "/api/behaviors/operation/validate"],
    ["POST", "/api/behaviors/operation/validate"],
    ["POST", "/api/behaviors/automations"],
  ]);
  expect(JSON.parse(sent[0]!.body!)).toEqual({
    type: "Alexa.Speak",
    operationPayload: JSON.stringify({ textToSpeak: "hi" }),
  });
  expect(sent[2]!.headers).toMatchObject({
    "Content-Type": "application/json",
    "Routines-Version": "3.0.264101",
  });
  const body = JSON.parse(sent[2]!.body!);
  expect(body.behaviorId).toBeUndefined();
  const back = routineFromWriteBody(body);
  expect(back.sequence.kind === "serial" && back.sequence.nodes[0]).toMatchObject({
    operationPayload: { textToSpeak: "hi", normalized: true },
  });
});

test("edit: PUT to the encoded id path with behaviorId in the body", async () => {
  const { adapter, sent } = fake({ success: true });
  const outcome = await adapter.saveRoutine({
    id: "amzn1.alexa.automation.a b",
    routine: routine(),
  });
  expect(outcome).toMatchObject({ result: { automationId: "amzn1.alexa.automation.a b" } });
  const write = sent.at(-1)!;
  expect(write.method).toBe("PUT");
  expect(write.path).toBe("/api/behaviors/automations/amzn1.alexa.automation.a%20b");
  expect(JSON.parse(write.body!).behaviorId).toBe("amzn1.alexa.automation.a b");
});

test("a 200 carrying Input failed to validate is a failure, and nothing is retried", async () => {
  const { adapter, sent } = fake(inputFailedToValidate);
  const err = await adapter.saveRoutine({ routine: routine() }).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ResponseShapeError);
  expect((err as Error).message).toMatch(/Input failed to validate/);
  expect(sent.filter((r) => r.path === "/api/behaviors/automations")).toHaveLength(1);
});

test("a create whose answer has no automationId is not confirmed", async () => {
  const { adapter } = fake(routineCreatedWithoutId);
  await expect(adapter.saveRoutine({ routine: routine() })).rejects.toThrow(/no automationId/);
});

test("a rejected validate stops before any write", async () => {
  const { adapter, sent } = fake(routineCreated, () => validateRejected);
  await expect(adapter.saveRoutine({ routine: routine() })).rejects.toBeInstanceOf(
    ResponseShapeError,
  );
  expect(sent.some((r) => r.path === "/api/behaviors/automations")).toBe(false);
});

test("a sensitive routine is refused before any request unless allowed", async () => {
  const { adapter, sent } = fake(routineCreated);
  await expect(
    adapter.saveRoutine({ routine: routine("unlock the front door") }),
  ).rejects.toBeInstanceOf(UsageError);
  expect(sent).toEqual([]);
  await adapter.saveRoutine({ routine: routine("unlock the front door"), allowSensitive: true });
  expect(sent.length).toBeGreaterThan(0);
});

test("delete: DELETE on the non-v2 path; failure text on 200 is a failure", async () => {
  const ok = fake({ success: true });
  await expect(ok.adapter.deleteRoutine("r 1")).resolves.toEqual({
    applied: true,
    result: undefined,
  });
  expect(ok.sent[0]).toMatchObject({ method: "DELETE", path: "/api/behaviors/automations/r%201" });
  const bad = fake(inputFailedToValidate);
  await expect(bad.adapter.deleteRoutine("r1")).rejects.toBeInstanceOf(ResponseShapeError);
});
