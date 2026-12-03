import "@typespec/http";
import "@typespec/openapi";

using TypeSpec.Http;
using TypeSpec.OpenAPI;

// Hand written modeled tier (plan P-001 D2): Behaviors and routines execution (R-011 section 5).
// Bodies and responses stay unknown until a live fixture backs a model.
// Convention read by tools/gen-rest: one route, one verb decorator and one op per block.
namespace AlexaClient.Modeled;

@route("/api/behaviors/automations")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("GetBehaviors")
op GetBehaviors(@query limit?: string, @query nextToken?: string): unknown;

@route("/api/behaviors/automations")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("CreateBehavior")
op CreateBehavior(@body body: unknown): unknown;

@route("/api/behaviors/automations/{automationId}")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("GetBehavior")
op GetBehavior(@path automationId: string): unknown;

@route("/api/behaviors/automations/{automationId}")
@put
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("UpdateBehavior")
op UpdateBehavior(@path automationId: string, @body body: unknown): unknown;

@route("/api/behaviors/automations/{automationId}")
@delete
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("DeleteBehavior")
op DeleteBehavior(@path automationId: string): unknown;

@route("/api/behaviors/v2/automations")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "method CONFIRMED, shape INFERRED" })
@operationId("ListBehaviorsV2")
op ListBehaviorsV2(): unknown;

@route("/api/behaviors/executeRoutine")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("ExecuteRoutine")
op ExecuteRoutine(@body body: unknown): unknown;

@route("/api/behaviors/preview")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5 fn32531", note: "body not traced" })
@operationId("PreviewBehavior")
op PreviewBehavior(@body body: unknown): unknown;

@route("/api/behaviors/operation/validate")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "body not traced" })
@operationId("BehaviorsValidateOperation")
op BehaviorsValidateOperation(@body body: unknown): unknown;
