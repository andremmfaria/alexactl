import "@typespec/http";
import "@typespec/openapi";
import "@typespec/openapi3";

using TypeSpec.Http;
using TypeSpec.OpenAPI;

@service(#{ title: "Spike API" })
@server("https://example.invalid", "placeholder host")
namespace Spike;

model ErrorEnvelope {
  code: string;
  message: string;
}

model Paged<T> {
  items: T[];
  nextCursor?: string;
}

model Widget {
  id: string;
  name: string;
  enabled: boolean;
}

model RuleInput {
  name: string;
  widgetIds: string[];
}

model Rule {
  ...RuleInput;
  id: string;
}

// Part A: three modeled operations (shared models, templates, comments next to models).

@route("/api/widgets")
@get
@extension("x-provenance", #{ status: "VERIFIED-live", evidence: "fixture-001" })
op ListWidgets(@query limit?: int32, @query cursor?: string): Paged<Widget> | (ErrorEnvelope & { @statusCode _: 400 | 500 });

@route("/api/widgets/{id}")
@delete
@extension("x-provenance", #{ status: "VERIFIED-live", evidence: "fixture-002" })
op DeleteWidget(@path id: string): { @statusCode _: 204 } | (ErrorEnvelope & { @statusCode _: 400 | 500 });

@route("/api/rules")
@post
@extension("x-provenance", #{ status: "INFERRED", evidence: "fn-0003" })
op CreateRule(@body body: RuleInput): Rule | (ErrorEnvelope & { @statusCode _: 400 | 500 });

// Part B: awkward catalog cases (D3 item 1).

// B1: query string with the ";" joiner, rewritten to "&" and declared as @query parameters.
@route("/api/things")
@get
@extension("x-provenance", #{ status: "CONFIRMED-static", evidence: "fn-0010", note: "joiner ; rewritten to &" })
op ListThings(@query alpha?: string, @query beta?: string): unknown;

// B2: repeated label on two different paths, operationId suffixed with verb and ordinal.
@route("/api/things/{id}/deregister")
@delete
@operationId("DeregisterThing_delete_1")
@extension("x-provenance", #{ status: "CONFIRMED-static", evidence: "fn-0020", label: "DeregisterThing" })
op DeregisterThing1(@path id: string): unknown;

@route("/api/things/deregister")
@delete
@operationId("DeregisterThing_delete_2")
@extension("x-provenance", #{ status: "CONFIRMED-static", evidence: "fn-0020", label: "DeregisterThing" })
op DeregisterThing2(@query id: string): unknown;

// B3: repeated verb and path under two labels, collapsed to one operation recording both labels.
@route("/api/things/sync")
@post
@extension("x-provenance", #{ status: "CONFIRMED-static", evidence: "fn-0030", labels: #["SyncThings", "RefreshThings"] })
op SyncThings(@body body: unknown): unknown;
