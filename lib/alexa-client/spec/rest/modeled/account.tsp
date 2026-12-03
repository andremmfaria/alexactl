import "@typespec/http";
import "@typespec/openapi";

using TypeSpec.Http;
using TypeSpec.OpenAPI;

// Hand written modeled tier (plan P-001 D2): Notifications, do not disturb, bootstrap, smarthome and GraphQL transport (R-011 section 5).
// Bodies and responses stay unknown until a live fixture backs a model.
// Convention read by tools/gen-rest: one route, one verb decorator and one op per block.
namespace AlexaClient.Modeled;

@route("/api/notifications")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("GetNotifications")
op GetNotifications(@query cached?: boolean): unknown;

@route("/api/notifications/{notificationId}")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("GetNotification")
op GetNotification(@path notificationId: string): unknown;

@route("/api/notifications/{notificationId}")
@put
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "body not decoded" })
@operationId("UpdateNotification")
op UpdateNotification(@path notificationId: string, @body body: unknown): unknown;

@route("/api/notifications/{notificationId}")
@delete
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("DeleteNotification")
op DeleteNotification(@path notificationId: string): unknown;

@route("/api/dnd/status")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("DoNotDisturbGetStatus")
op DoNotDisturbGetStatus(@query deviceType: string, @query deviceSerialNumber: string): unknown;

@route("/api/dnd/status")
@put
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "body not decoded" })
@operationId("DoNotDisturbPutStatus")
op DoNotDisturbPutStatus(@body body: unknown): unknown;

@route("/api/dnd/schedule")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("DoNotDisturbGetSchedule")
op DoNotDisturbGetSchedule(@query deviceType: string, @query deviceSerialNumber: string): unknown;

@route("/api/dnd/schedule")
@put
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "body not decoded" })
@operationId("DoNotDisturbPutSchedule")
op DoNotDisturbPutSchedule(@body body: unknown): unknown;

@route("/api/dnd/device-status-list")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("DoNotDisturbGetDeviceStatusList")
op DoNotDisturbGetDeviceStatusList(): unknown;

@route("/api/bootstrap")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("BootstrapApp")
op BootstrapApp(): unknown;

@route("/api/smarthome/v2/endpoints")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "body not decoded" })
@operationId("FindEndpoints")
op FindEndpoints(@body body: unknown): unknown;

@route("/api/smarthome/v1/presentation/devices/control")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("GetBatchControlLayouts")
op GetBatchControlLayouts(): unknown;

@route("/nexus/v1/graphql")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "GraphQL transport; query text in the body, documents live in spec/graphql" })
@operationId("PostGraphql")
op PostGraphql(@body body: unknown): unknown;
