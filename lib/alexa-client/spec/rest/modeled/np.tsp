import "@typespec/http";
import "@typespec/openapi";

using TypeSpec.Http;
using TypeSpec.OpenAPI;

// Hand written modeled tier (plan P-001 D2): Now playing (R-011 section 5).
// Bodies and responses stay unknown until a live fixture backs a model.
// Convention read by tools/gen-rest: one route, one verb decorator and one op per block.
namespace AlexaClient.Modeled;

@route("/api/np/list-targets")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "query params via addParameterToURL, not decoded" })
@operationId("NPListTargets")
op NPListTargets(): unknown;

@route("/api/np/list-media-sessions")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "query params via addParameterToURL, not decoded" })
@operationId("NPListMediaSessions")
op NPListMediaSessions(): unknown;

@route("/api/np/media-session")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "query params via addParameterToURL, not decoded" })
@operationId("NPGetMediaSession")
op NPGetMediaSession(): unknown;

@route("/api/np/command")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5", note: "body not decoded" })
@operationId("NPExecuteCommand")
op NPExecuteCommand(@query deviceSerialNumber: string, @query deviceType: string, @body body: unknown): unknown;

@route("/api/np/player")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("NPGetPlayerInfo")
op NPGetPlayerInfo(@query deviceSerialNumber: string, @query deviceType: string, @query screenWidth?: string, @query lemurId?: string, @query lemurDeviceType?: string): unknown;

@route("/api/np/queue")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", tier: "modeled", evidence: "R-011#5" })
@operationId("NPGetPlayQueue")
op NPGetPlayQueue(@query deviceSerialNumber: string, @query deviceType: string, @query lemurId?: string, @query lemurDeviceType?: string, @query offset?: string, @query size?: string, @query pagingToken?: string): unknown;
