// UNVERIFIED: hand-written. The read shape follows what snordquist/alexa-mcp reads from
// GET /api/behaviors/v2/automations (triggers with object payloads, sequence.startNode with
// OpaquePayloadOperationNode and SerialNode); the write answers follow its documentation. Not
// recorded from a live account. Ids, serials and text are made up.
const OP = "com.amazon.alexa.behaviors.model.OpaquePayloadOperationNode";
const SERIAL = "com.amazon.alexa.behaviors.model.SerialNode";
const SEQ = "com.amazon.alexa.behaviors.model.Sequence";

const utterance = {
  skillId: null,
  type: "CustomUtterance",
  payload: {
    "@type": "com.amazon.alexa.behaviors.model.CustomUtteranceTriggerPayload",
    locale: "en-GB",
    marketplaceId: "A1F83G8C2ARO7P",
    utterance: "good evening",
    utterances: ["good evening"],
    customerId: "A0000FAKECUSTOMER",
    person: null,
  },
};

const speak = {
  "@type": OP,
  type: "Alexa.Speak",
  skillId: "amzn1.ask.1p.saysomething",
  operationPayload: {
    deviceType: "A0000",
    deviceSerialNumber: "G000FAKE1",
    locale: "en-GB",
    customerId: "A0000FAKECUSTOMER",
    textToSpeak: "Good evening",
  },
  context: null,
};
const lights = {
  "@type": OP,
  type: "Alexa.SmartHome.Batch",
  skillId: "amzn1.ask.1p.smarthome",
  operationPayload: {
    customerId: "A0000FAKECUSTOMER",
    target: "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000001",
    directive: "turnOff",
  },
  context: null,
};

export const routineDetailFixture: Record<string, unknown> = {
  automationId: "amzn1.alexa.automation.00000000-0000-0000-0000-0000000000a1",
  name: "Good evening",
  status: "ENABLED",
  creationTimeEpochMillis: 1700000000000,
  triggers: [utterance],
  sequence: {
    "@type": SEQ,
    startNode: { "@type": SERIAL, nodesToExecute: [speak, lights] },
  },
};

export const singleActionRoutineFixture: Record<string, unknown> = {
  automationId: "amzn1.alexa.automation.00000000-0000-0000-0000-0000000000a2",
  name: "Say hi",
  status: "DISABLED",
  triggers: [utterance],
  sequence: { "@type": SEQ, startNode: speak },
};

export const unsupportedNodeRoutineFixture: Record<string, unknown> = {
  automationId: "amzn1.alexa.automation.00000000-0000-0000-0000-0000000000a3",
  name: "Branching thing",
  status: "ENABLED",
  triggers: [utterance],
  sequence: {
    "@type": SEQ,
    startNode: {
      "@type": "com.amazon.alexa.behaviors.model.ConditionalNode",
      nodesToExecute: [speak, lights],
    },
  },
};

export const conditionRoutineFixture: Record<string, unknown> = {
  ...singleActionRoutineFixture,
  automationId: "amzn1.alexa.automation.00000000-0000-0000-0000-0000000000a4",
  name: "Only when home",
  conditions: [{ type: "presence", value: "home" }],
};

export const lockRoutineFixture: Record<string, unknown> = {
  automationId: "amzn1.alexa.automation.00000000-0000-0000-0000-0000000000a5",
  name: "Lock up",
  status: "ENABLED",
  triggers: [utterance],
  sequence: {
    "@type": SEQ,
    startNode: {
      "@type": OP,
      type: "Alexa.TextCommand",
      skillId: "amzn1.ask.1p.tellalexa",
      operationPayload: { customerId: "A0000FAKECUSTOMER", text: "lock the front door" },
      context: null,
    },
  },
};

// ---- write answers ----
export const validateOk = (operationPayload: Record<string, unknown>): unknown => ({
  result: "VALID",
  operationPayload: { ...operationPayload, normalized: true },
});
export const validateOkWithoutPayload: unknown = { result: "VALID" };
export const validateRejected: unknown = { result: "INVALID", message: "Unsupported action" };
export const routineCreated: unknown = {
  automationId: "amzn1.alexa.automation.00000000-0000-0000-0000-0000000000b1",
};
// HTTP 200 with a failure text: documented as what a wrong body gets.
export const inputFailedToValidate: unknown = { message: "Input failed to validate." };
export const routineCreatedWithoutId: unknown = { success: true };
