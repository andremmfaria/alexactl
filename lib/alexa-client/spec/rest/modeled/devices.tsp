import "@typespec/http";
import "@typespec/openapi";

using TypeSpec.Http;
using TypeSpec.OpenAPI;

// Hand written modeled tier (plan P-001 D2): Devices (R-011 section 5).
// Bodies and responses stay unknown until a live fixture backs a model.
// Convention read by tools/gen-rest: one route, one verb decorator and one op per block.
namespace AlexaClient.Modeled;

@route("/api/devices-v2/device")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("ListDevices")
op ListDevices(@query cached?: boolean): unknown;

@route("/api/devices/device/{serialNumber}")
@delete
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "method CONFIRMED, body INFERRED none" })
@operationId("DeregisterDevice_delete1")
op DeregisterDevice_delete1(@path serialNumber: string, @query deviceType: string): unknown;

@route("/api/devices/device")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "SoftAP register, body not decoded" })
@operationId("RegisterDevice")
op RegisterDevice(@body body: unknown): unknown;
