import { z } from "zod";
import {
  RoutineStatus,
  type PortableNode,
  type PortableRoutine,
  type PortableTrigger,
} from "../../utils/types.js";

// Conversion between Amazon's routine shapes and alexactl's PortableRoutine. UNVERIFIED against a
// live account: the write shape follows snordquist/alexa-mcp (src/routines.ts, ARCHITECTURE.md,
// "Routine write API") and the read shape follows what that project's setRoutineEnabled reads from
// GET /api/behaviors/v2/automations. Only the offline round trip tests exercise it.

const T_JAVA = "com.amazon.alexa.behaviors.model.Trigger";
const SEQUENCE = "com.amazon.alexa.behaviors.model.Sequence";
const SERIAL_NODE = "com.amazon.alexa.behaviors.model.SerialNode";
const PARALLEL_NODE = "com.amazon.alexa.behaviors.model.ParallelNode";
const AUTOMATION = "com.amazon.alexa.behaviors.model.Automation";
const OP_NODE = "com.amazon.alexa.behaviors.model.OpaquePayloadOperationNode";

// Copied from alexa-mcp, which reads it from the Alexa Android app and from alexa-remote.js. A stale
// value is the first suspect when Amazon answers a write with "Input failed to validate".
export const ROUTINES_VERSION = "3.0.264101";

// Top level read fields that are bookkeeping and safe to leave out of a write. `@type` and `type`
// are validated first, `owner` is checked to be the customer, `clientAlias` and `tags` are dropped
// (see docs/project/archive/decisions-legacy/routine-read-fields.md).
const IGNORED_READ_KEYS = new Set([
  "automationId",
  "name",
  "status",
  "triggers",
  "sequence",
  "creationTimeEpochMillis",
  "lastUpdatedTimeEpochMillis",
  "lastUpdateTimeEpochMillis",
  "@type",
  "type",
  "owner",
  "clientAlias",
  "tags",
]);
// `primitiveId` is a server assigned id and `nodeState` carries only a display name on the real
// routines; neither is part of the write shape.
const IGNORED_NODE_KEYS = new Set([
  "@type",
  "type",
  "skillId",
  "operationPayload",
  "context",
  "primitiveId",
  "nodeState",
]);
// Trigger fields that are server assigned or display only. Anything else that has a value is
// refused instead of dropped.
const KNOWN_TRIGGER_KEYS = new Set(["skillId", "type", "payload", "id", "imageUrl", "primitiveId"]);

export type ConvertResult = { ok: true; routine: PortableRoutine } | { ok: false; reason: string };

const readRoutineSchema = z.looseObject({
  name: z.string().nullish(),
  status: z.string().nullish(),
  triggers: z.array(
    z.looseObject({
      skillId: z.string().nullish(),
      type: z.string().min(1),
      payload: z.unknown(),
    }),
  ),
  sequence: z.looseObject({ name: z.string().nullish(), startNode: z.unknown() }),
});

const readNodeSchema = z.looseObject({
  "@type": z.string(),
  type: z.string().nullish(),
  skillId: z.string().nullish(),
  operationPayload: z.unknown().optional(),
  nodesToExecute: z.array(z.unknown()).nullish(),
});

const hasValue = (value: unknown): boolean =>
  value !== null &&
  value !== undefined &&
  !(Array.isArray(value) && value.length === 0) &&
  !(typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0);

function decodePayload(payload: unknown): unknown {
  if (typeof payload !== "string") return payload;
  try {
    return JSON.parse(payload) as unknown;
  } catch {
    return payload;
  }
}

function nodeFromRead(raw: unknown, path: string): PortableNode | string {
  const parsed = readNodeSchema.safeParse(raw);
  if (!parsed.success) return `${path}: not a routine node`;
  const node = parsed.data;
  const dropped = Object.keys(node).filter(
    (k) => !IGNORED_NODE_KEYS.has(k) && k !== "nodesToExecute" && hasValue(node[k]),
  );
  if (node["@type"].endsWith("OpaquePayloadOperationNode")) {
    if (dropped.length > 0) return `${path}: node fields that would be lost: ${dropped.join(", ")}`;
    if (hasValue(node["context"])) return `${path}: node has a context that would be lost`;
    const payload = decodePayload(node.operationPayload);
    if (!node.type || typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      return `${path}: action without a type or an object operationPayload`;
    }
    return {
      kind: "action",
      type: node.type,
      skillId: node.skillId ?? null,
      operationPayload: payload as Record<string, unknown>,
    };
  }
  const container = node["@type"].endsWith("SerialNode")
    ? "serial"
    : node["@type"].endsWith("ParallelNode")
      ? "parallel"
      : null;
  if (container && node.nodesToExecute) {
    if (dropped.length > 0) return `${path}: node fields that would be lost: ${dropped.join(", ")}`;
    const nodes: PortableNode[] = [];
    for (const [index, child] of node.nodesToExecute.entries()) {
      const converted = nodeFromRead(child, `${path}.${index}`);
      if (typeof converted === "string") return converted;
      nodes.push(converted);
    }
    if (nodes.length === 0) return `${path}: empty ${container} node`;
    return { kind: container, nodes };
  }
  return `${path}: unsupported node type ${node["@type"]}`;
}

// Read shape (an item of GET /api/behaviors/v2/automations) to PortableRoutine. Refuses, with the
// reason, anything it could not write back faithfully: an unknown node type, a node or routine
// field that would be dropped, a missing name.
export function routineFromRead(raw: unknown): ConvertResult {
  const parsed = readRoutineSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "not the expected routine read shape" };
  const r = parsed.data;
  if (r["@type"] !== undefined && r["@type"] !== AUTOMATION) {
    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- value is only used in a diagnostic reason
    return { ok: false, reason: `unsupported automation @type ${String(r["@type"])}` };
  }
  if (r["type"] !== undefined && r["type"] !== "ROUTINE") {
    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- value is only used in a diagnostic reason
    return { ok: false, reason: `unsupported automation type ${String(r["type"])}` };
  }
  const ownerType = (r["owner"] as { ownerType?: unknown } | null | undefined)?.ownerType;
  if (hasValue(r["owner"]) && ownerType !== "CUSTOMER") {
    return { ok: false, reason: "routine is not owned by the customer" };
  }
  const lostTriggerKeys = [
    ...new Set(
      r.triggers.flatMap((t) =>
        Object.keys(t).filter((k) => !KNOWN_TRIGGER_KEYS.has(k) && hasValue(t[k])),
      ),
    ),
  ];
  if (lostTriggerKeys.length > 0) {
    return {
      ok: false,
      reason: `trigger fields that would be lost: ${lostTriggerKeys.join(", ")}`,
    };
  }
  const dropped = Object.keys(r).filter((k) => !IGNORED_READ_KEYS.has(k) && hasValue(r[k]));
  if (dropped.length > 0) {
    return { ok: false, reason: `routine fields that would be lost: ${dropped.join(", ")}` };
  }
  const name = r.name || r.sequence.name;
  if (!name) return { ok: false, reason: "routine has no name" };
  if (r.triggers.length === 0) return { ok: false, reason: "routine has no triggers" };
  const sequence = nodeFromRead(r.sequence.startNode, "sequence");
  if (typeof sequence === "string") return { ok: false, reason: sequence };
  return {
    ok: true,
    routine: {
      name,
      status: r.status === RoutineStatus.Disabled ? RoutineStatus.Disabled : RoutineStatus.Enabled,
      triggers: r.triggers.map((t): PortableTrigger => ({
        skillId: t.skillId ?? null,
        type: t.type,
        payload: decodePayload(t.payload),
      })),
      sequence,
    },
  };
}

const encodePayload = (payload: unknown): string =>
  typeof payload === "string" ? payload : JSON.stringify(payload);

function nodeToWrite(node: PortableNode): Record<string, unknown> {
  return node.kind === "action"
    ? {
        "@type": OP_NODE,
        type: node.type,
        skillId: node.skillId,
        // An object, not a string: the one sub field of the sequence that is not double encoded.
        operationPayload: node.operationPayload,
        context: null,
      }
    : {
        "@type": node.kind === "parallel" ? PARALLEL_NODE : SERIAL_NODE,
        nodesToExecute: node.nodes.map(nodeToWrite),
      };
}

// PortableRoutine to the flat write body. Sub fields are JSON strings and each trigger payload is a
// JSON string inside its trigger JSON (double encoded). `behaviorId` is present only for an edit;
// create omits it and the server assigns the id. The caller must already have replaced each
// operationPayload with the validate-normalized object.
export function routineToWriteBody(
  routine: PortableRoutine,
  options: { behaviorId?: string } = {},
): Record<string, unknown> {
  const triggerJsons = routine.triggers.map((t) =>
    JSON.stringify({
      "@type": T_JAVA,
      id: null,
      skillId: t.skillId,
      type: t.type,
      payload: encodePayload(t.payload),
    }),
  );
  return {
    ...(options.behaviorId ? { behaviorId: options.behaviorId } : {}),
    name: routine.name,
    status: routine.status,
    triggerJson: triggerJsons[0],
    triggerJsonList: triggerJsons,
    sequenceJson: JSON.stringify({ "@type": SEQUENCE, startNode: nodeToWrite(routine.sequence) }),
  };
}

const writeBodySchema = z.looseObject({
  name: z.string(),
  status: z.string(),
  triggerJsonList: z.array(z.string()).min(1),
  sequenceJson: z.string(),
});

function nodeFromWrite(raw: unknown): PortableNode {
  const node = readNodeSchema.parse(raw);
  if (node["@type"] === OP_NODE) {
    return {
      kind: "action",
      type: node.type ?? "",
      skillId: node.skillId ?? null,
      operationPayload: node.operationPayload as Record<string, unknown>,
    };
  }
  return {
    kind: node["@type"] === PARALLEL_NODE ? "parallel" : "serial",
    nodes: (node.nodesToExecute ?? []).map(nodeFromWrite),
  };
}

// The inverse of routineToWriteBody. It exists so the converter can be proven by a round trip, and
// so a body about to be sent can be checked against what it was built from.
export function routineFromWriteBody(body: unknown): PortableRoutine {
  const b = writeBodySchema.parse(body);
  const sequence = z.looseObject({ startNode: z.unknown() }).parse(JSON.parse(b.sequenceJson));
  return {
    name: b.name,
    status: b.status === RoutineStatus.Disabled ? RoutineStatus.Disabled : RoutineStatus.Enabled,
    triggers: b.triggerJsonList.map((json): PortableTrigger => {
      const t = z
        .looseObject({ skillId: z.string().nullish(), type: z.string(), payload: z.unknown() })
        .parse(JSON.parse(json));
      return { skillId: t.skillId ?? null, type: t.type, payload: decodePayload(t.payload) };
    }),
    sequence: nodeFromWrite(sequence.startNode),
  };
}

// ---- the alexactl export file ----

export const ROUTINES_EXPORT_FORMAT = "alexactl-routines-export";
export const ROUTINES_EXPORT_VERSION = 2;

// The export file is untrusted input, so the portable sequence is validated structurally on read.
const portableNodeSchema: z.ZodType<PortableNode> = z.lazy(() =>
  z.union([
    z.strictObject({
      kind: z.literal("action"),
      type: z.string().min(1),
      skillId: z.string().nullable(),
      operationPayload: z.record(z.string(), z.unknown()),
    }),
    z.strictObject({
      kind: z.enum(["serial", "parallel"]),
      nodes: z.array(portableNodeSchema).min(1),
    }),
  ]),
);

const exportedRoutineSchema = z.discriminatedUnion("convertible", [
  z.strictObject({
    convertible: z.literal(true),
    sourceId: z.string(),
    name: z.string(),
    routine: z.strictObject({
      name: z.string().min(1),
      status: z.enum([RoutineStatus.Enabled, RoutineStatus.Disabled]),
      triggers: z
        .array(
          z.strictObject({
            skillId: z.string().nullable(),
            type: z.string(),
            payload: z.unknown(),
          }),
        )
        .min(1),
      sequence: portableNodeSchema,
    }),
  }),
  z.strictObject({
    convertible: z.literal(false),
    sourceId: z.string(),
    name: z.string().nullable(),
    reason: z.string(),
  }),
]);

export const routinesExportSchema = z.looseObject({
  format: z.literal(ROUTINES_EXPORT_FORMAT),
  version: z.literal(ROUTINES_EXPORT_VERSION),
  routines: z.array(exportedRoutineSchema),
});

export type ExportedRoutine = z.infer<typeof exportedRoutineSchema>;
