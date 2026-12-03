import "@typespec/http";
import "@typespec/openapi";

using TypeSpec.Http;
using TypeSpec.OpenAPI;

// Hand written modeled tier (plan P-001 D2): Routines group endpoints (R-011 section 5, not in the descriptor table).
// Bodies and responses stay unknown until a live fixture backs a model.
// Convention read by tools/gen-rest: one route, one verb decorator and one op per block.
namespace AlexaClient.Modeled;

@route("/api/routines/routinesandgroups")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("GetRoutinesAndGroups")
op GetRoutinesAndGroups(): unknown;

@route("/api/routines/group")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("CreateRoutineGroup")
op CreateRoutineGroup(@body body: unknown): unknown;

@route("/api/routines/group/{groupId}")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("GetRoutineGroup")
op GetRoutineGroup(@path groupId: string): unknown;

@route("/api/routines/group/{groupId}")
@put
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("UpdateRoutineGroup")
op UpdateRoutineGroup(@path groupId: string, @body body: unknown): unknown;

@route("/api/routines/routine/{routineId}/status")
@put
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("SetRoutineStatus")
op SetRoutineStatus(@path routineId: string, @body body: unknown): unknown;
