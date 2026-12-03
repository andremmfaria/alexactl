import "@typespec/http";
import "@typespec/openapi";

using TypeSpec.Http;
using TypeSpec.OpenAPI;

// Hand written modeled tier (plan P-001 D2): Phoenix smart home state and groups (R-011 section 5).
// Bodies and responses stay unknown until a live fixture backs a model.
// Convention read by tools/gen-rest: one route, one verb decorator and one op per block.
namespace AlexaClient.Modeled;

@route("/api/phoenix")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("GetNetworkDetail")
op GetNetworkDetail(): unknown;

@route("/api/phoenix/state")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "state read" })
@operationId("GetState")
op GetState(@body body: unknown): unknown;

@route("/api/phoenix/state")
@put
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "state write" })
@operationId("SetState")
op SetState(@body body: unknown): unknown;

@route("/api/phoenix/appliance/{applianceId}")
@delete
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("DeleteAppliance")
op DeleteAppliance(@path applianceId: string): unknown;

@route("/api/phoenix/group/")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("ListApplianceGroups")
op ListApplianceGroups(): unknown;

@route("/api/phoenix/group/")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("CreateApplianceGroup")
op CreateApplianceGroup(@body body: unknown): unknown;

@route("/api/phoenix/group/{groupId}")
@put
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("UpdateApplianceGroup")
op UpdateApplianceGroup(@path groupId: string, @body body: unknown): unknown;

@route("/api/phoenix/group/{groupId}")
@delete
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("DeleteApplianceGroup")
op DeleteApplianceGroup(@path groupId: string): unknown;
