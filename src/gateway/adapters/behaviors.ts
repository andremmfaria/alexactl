import { actionsOf, mapActions } from "../../domain/routineNodes.js";
import { assertNotSensitive } from "../../domain/routineSensitivity.js";
import {
  type OperationName,
  type PlannedRequest,
  type RawResult,
  type RoutineDraft,
  type Transport,
  type TransportRequest,
  type WriteOutcome,
} from "../../utils/types.js";
import {
  BEHAVIORS_AUTOMATIONS_PATH,
  BEHAVIORS_VALIDATE_PATH,
  parseRoutineWriteResponse,
  parseValidateResponse,
} from "../wire/behaviors.js";
import { ROUTINES_VERSION, routineToWriteBody } from "../wire/routineConvert.js";

const HEADERS = { "Content-Type": "application/json", "Routines-Version": ROUTINES_VERSION };

const automationPath = (id: string) => `${BEHAVIORS_AUTOMATIONS_PATH}/${encodeURIComponent(id)}`;

const validateRequest = (
  type: string,
  operationPayload: Record<string, unknown>,
): TransportRequest => ({
  method: "POST",
  path: BEHAVIORS_VALIDATE_PATH,
  // The payload travels as a JSON string inside the body.
  body: JSON.stringify({ type, operationPayload: JSON.stringify(operationPayload) }),
  headers: HEADERS,
});

function writeRequest(draft: RoutineDraft, body: Record<string, unknown>): TransportRequest {
  return {
    method: draft.id ? "PUT" : "POST",
    path: draft.id ? automationPath(draft.id) : BEHAVIORS_AUTOMATIONS_PATH,
    body: JSON.stringify(body),
    headers: HEADERS,
  };
}

// Routine writes against the NON-v2 /api/behaviors/automations paths (the v2 path is read only).
// EXPERIMENTAL: shapes follow snordquist/alexa-mcp, whose author reports one live round trip; they
// have never been run against Amazon from here. A create is never retried (a lost answer after a
// successful write would duplicate the routine) and a 200 is not success.
export class BehaviorsAdapter {
  constructor(private readonly transport: Transport) {}

  async saveRoutine(draft: RoutineDraft): Promise<WriteOutcome<RawResult>> {
    assertNotSensitive(draft.routine, Boolean(draft.allowSensitive));

    // Each action is normalized by the server first; the node must carry the returned payload.
    const sequence = await mapActions(draft.routine.sequence, async (action) =>
      parseValidateResponse(
        await this.transport.request(validateRequest(action.type, action.operationPayload)),
        action.type,
        action.operationPayload,
      ),
    );
    const body = routineToWriteBody(
      { ...draft.routine, sequence },
      draft.id ? { behaviorId: draft.id } : {},
    );
    const request = writeRequest(draft, body);
    const raw = await this.transport.request(request);
    const id = parseRoutineWriteResponse(raw, request.path, !draft.id);
    return { applied: true, result: { automationId: draft.id ?? id } };
  }

  async deleteRoutine(id: string): Promise<WriteOutcome<RawResult>> {
    const request: TransportRequest = {
      method: "DELETE",
      path: automationPath(id),
      headers: HEADERS,
    };
    // An empty body on DELETE is a success to alexa-remote2 ({success:true}); failure text is not.
    parseRoutineWriteResponse(await this.transport.request(request), request.path, false);
    return { applied: true, result: undefined };
  }

  // Pure description of what a write would send. The validate step is a network call and is
  // listed, not made; the write body shows each operationPayload as given, before normalization.
  plan(op: OperationName, args: unknown[]): PlannedRequest[] {
    const planned = (req: TransportRequest, note?: string): PlannedRequest => ({
      method: req.method,
      path: req.path,
      ...(req.body === undefined ? {} : { data: req.body }),
      experimental: true,
      ...(note ? { note } : {}),
    });
    if (op === "deleteRoutine") {
      return [
        planned({ method: "DELETE", path: automationPath(String(args[0])), headers: HEADERS }),
      ];
    }
    if (op !== "saveRoutine") return [];
    const draft = args[0] as RoutineDraft;
    const validations = actionsOf(draft.routine.sequence).map((action) =>
      planned(
        validateRequest(action.type, action.operationPayload),
        "validate step, sent before the write",
      ),
    );
    const body = routineToWriteBody(draft.routine, draft.id ? { behaviorId: draft.id } : {});
    return [
      ...validations,
      planned(
        writeRequest(draft, body),
        "operationPayload is shown as given; Amazon's validate step normalizes it before this is sent",
      ),
    ];
  }
}
