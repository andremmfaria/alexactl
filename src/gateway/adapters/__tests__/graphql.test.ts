import { expect, test } from "@jest/globals";
import {
  AlexaError,
  RateLimitedError,
  ResponseShapeError,
  UsageError,
} from "../../../utils/errors.js";
import type { Group, Transport, TransportRequest } from "../../../utils/types.js";
import {
  FORGOTTEN_ID,
  createGroupOk,
  deleteGroupOk,
  updateGroupErrorsOn200,
  updateGroupOk,
  forgetEndpointNull,
  forgetEndpointOk,
  forgetEndpointOtherId,
  graphqlErrorsOn200,
  graphqlThrottled,
} from "../../wire/__fixtures__/mutations.js";
import { GraphqlAdapter } from "../graphql.js";

const E = (n: number) => `amzn1.alexa.endpoint.0000000${n}`;
const ECHO = '{"dsn":"G000","deviceType":"A0000"}';
const group = (memberIds: string[], source: Group["source"] = "graphql"): Group => ({
  id: "g1",
  name: "Office",
  memberIds,
  source,
});
const adapterOf = (transport: Transport, groups: Group[] = []) =>
  new GraphqlAdapter(transport, async () => groups);
const vars = (req: TransportRequest) => JSON.parse(req.body!).variables.in;

function fakeTransport(reply: unknown) {
  const sent: TransportRequest[] = [];
  const transport: Transport = {
    request: async (req) => {
      sent.push(req);
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
  return { transport, sent };
}

test("forgetEndpoint sends the documented mutation with the endpoint id and no phoenix call", async () => {
  const { transport, sent } = fakeTransport(forgetEndpointOk);
  const outcome = await adapterOf(transport).forgetEndpoint(FORGOTTEN_ID);
  expect(outcome).toEqual({ applied: true, result: undefined });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ method: "POST", path: "/nexus/v1/graphql" });
  const body = JSON.parse(sent[0]!.body!);
  expect(body.query).toContain("forgetEndpoint(forgetEndpointInput: $input) { endpointId }");
  expect(body.variables).toEqual({ input: { endpointId: FORGOTTEN_ID } });
});

test("a GraphQL errors list on HTTP 200 is a failure, not success", async () => {
  const { transport } = fakeTransport(graphqlErrorsOn200);
  const err = await adapterOf(transport)
    .forgetEndpoint(FORGOTTEN_ID)
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ResponseShapeError);
  expect((err as Error).message).toMatch(/GraphQL errors on HTTP 200: Not authorized/);
});

test("throttling inside the errors list becomes RateLimitedError", async () => {
  const { transport } = fakeTransport(graphqlThrottled);
  await expect(adapterOf(transport).forgetEndpoint(FORGOTTEN_ID)).rejects.toBeInstanceOf(
    RateLimitedError,
  );
});

test("a null mutation result or an acknowledgement for another id is not applied", async () => {
  for (const reply of [forgetEndpointNull, forgetEndpointOtherId, {}, "oops", null]) {
    const { transport } = fakeTransport(reply);
    await expect(adapterOf(transport).forgetEndpoint(FORGOTTEN_ID)).rejects.toBeInstanceOf(
      ResponseShapeError,
    );
  }
});

test("an applianceId or other non endpoint id is refused before any request", async () => {
  const { transport, sent } = fakeTransport(forgetEndpointOk);
  const adapter = adapterOf(transport);
  await expect(adapter.forgetEndpoint("SKILL_abc_light#desk")).rejects.toBeInstanceOf(UsageError);
  await expect(adapter.forgetEndpoint("")).rejects.toBeInstanceOf(UsageError);
  expect(sent).toEqual([]);
});

test("transport errors propagate and the request is sent exactly once", async () => {
  const { transport, sent } = fakeTransport(new Error("socket hang up"));
  await expect(adapterOf(transport).forgetEndpoint(FORGOTTEN_ID)).rejects.toThrow("socket hang up");
  expect(sent).toHaveLength(1);
});

test("plan describes the forget request as experimental without sending anything", () => {
  const { transport, sent } = fakeTransport(forgetEndpointOk);
  const planned = adapterOf(transport).plan("forgetEndpoint", [FORGOTTEN_ID]);
  expect(planned).toHaveLength(1);
  expect(planned[0]).toMatchObject({
    method: "POST",
    path: "/nexus/v1/graphql",
    experimental: true,
  });
  expect(JSON.parse(planned[0]!.data!).variables).toEqual({ input: { endpointId: FORGOTTEN_ID } });
  expect(adapterOf(transport).plan("renameDevice", [])).toEqual([]);
  expect(sent).toEqual([]);
});

test("createGroup sends friendlyName and memberDeviceIds as a real array, never associatedUnitIds", async () => {
  const { transport, sent } = fakeTransport(createGroupOk);
  const outcome = await adapterOf(transport).createGroup("Office", [E(1), E(2)]);
  expect(outcome).toEqual({ applied: true, result: { __typename: "CreateDeviceGroupResponse" } });
  expect(sent).toHaveLength(1);
  expect(JSON.parse(sent[0]!.body!).query).toContain(
    "createDeviceGroup(createDeviceGroupInput:$in)",
  );
  expect(vars(sent[0]!)).toEqual({ friendlyName: "Office", memberDeviceIds: [E(1), E(2)] });
  expect(Array.isArray(vars(sent[0]!).memberDeviceIds)).toBe(true);
  expect(sent[0]!.body).not.toContain("associatedUnitIds");
});

test("createGroup refuses an empty name, no members and non endpoint ids before any request", async () => {
  const { transport, sent } = fakeTransport(createGroupOk);
  const adapter = adapterOf(transport);
  await expect(adapter.createGroup(" ", [E(1)])).rejects.toBeInstanceOf(UsageError);
  await expect(adapter.createGroup("x", [])).rejects.toBeInstanceOf(UsageError);
  await expect(adapter.createGroup("x", ["SKILL_abc#lamp"])).rejects.toBeInstanceOf(UsageError);
  expect(sent).toEqual([]);
});

test("a GraphQL errors list on HTTP 200 fails group writes too", async () => {
  const { transport } = fakeTransport(updateGroupErrorsOn200);
  await expect(
    adapterOf(transport, [group([E(1)])]).setGroupMembers("g1", {
      operation: "ADD",
      members: [E(2)],
    }),
  ).rejects.toBeInstanceOf(ResponseShapeError);
  const create = fakeTransport(updateGroupErrorsOn200);
  await expect(adapterOf(create.transport).createGroup("x", [E(1)])).rejects.toBeInstanceOf(
    ResponseShapeError,
  );
});

test("ADD is sent one id per call, each with a one element array", async () => {
  const { transport, sent } = fakeTransport(updateGroupOk);
  const outcome = await adapterOf(transport, [group([E(1)])]).setGroupMembers("g1", {
    operation: "ADD",
    members: [E(2), E(3), E(4)],
  });
  expect(outcome).toMatchObject({ applied: true, result: { calls: 3 } });
  expect(sent.map(vars)).toEqual([
    { deviceGroupId: "g1", memberDeviceIds: [E(2)], memberDeviceIdsUpdateOperation: "ADD" },
    { deviceGroupId: "g1", memberDeviceIds: [E(3)], memberDeviceIdsUpdateOperation: "ADD" },
    { deviceGroupId: "g1", memberDeviceIds: [E(4)], memberDeviceIdsUpdateOperation: "ADD" },
  ]);
});

test("REMOVE is sent one id per call and only for current members", async () => {
  const { transport, sent } = fakeTransport(updateGroupOk);
  const adapter = adapterOf(transport, [group([E(1), E(2), E(3)])]);
  await adapter.setGroupMembers("g1", { operation: "REMOVE", members: [E(1), E(2)] });
  expect(sent.map((r) => vars(r).memberDeviceIds)).toEqual([[E(1)], [E(2)]]);
  expect(sent.every((r) => vars(r).memberDeviceIdsUpdateOperation === "REMOVE")).toBe(true);
  await expect(
    adapter.setGroupMembers("g1", { operation: "REMOVE", members: [E(9)] }),
  ).rejects.toThrow(/Not a member/);
});

test("REPLACE is one call with the full list and carries an Echo member through", async () => {
  const { transport, sent } = fakeTransport(updateGroupOk);
  const adapter = adapterOf(transport, [group([E(1), ECHO])]);
  await adapter.setGroupMembers("g1", { operation: "REPLACE", members: [E(1), ECHO, E(2)] });
  expect(sent).toHaveLength(1);
  expect(vars(sent[0]!)).toEqual({
    deviceGroupId: "g1",
    memberDeviceIds: [E(1), ECHO, E(2)],
    memberDeviceIdsUpdateOperation: "REPLACE",
  });
});

test("REPLACE that would drop a member, an Echo member included, is refused without allowRemoval", async () => {
  const { transport, sent } = fakeTransport(updateGroupOk);
  const adapter = adapterOf(transport, [group([E(1), ECHO])]);
  const err = await adapter
    .setGroupMembers("g1", { operation: "REPLACE", members: [E(1)] })
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(UsageError);
  expect((err as Error).message).toMatch(/not endpoint ids.*Echo/);
  expect(sent).toEqual([]);
  await adapter.setGroupMembers("g1", {
    operation: "REPLACE",
    members: [E(1)],
    allowRemoval: true,
  });
  expect(sent).toHaveLength(1);
});

test("a change that is already in place sends nothing", async () => {
  const { transport, sent } = fakeTransport(updateGroupOk);
  const outcome = await adapterOf(transport, [group([E(1)])]).setGroupMembers("g1", {
    operation: "ADD",
    members: [E(1)],
  });
  expect(outcome).toMatchObject({ applied: true, result: { calls: 0 } });
  expect(sent).toEqual([]);
});

test("a multi call change that fails half way reports how far it got and is not retried", async () => {
  const replies = [updateGroupOk, updateGroupErrorsOn200];
  const sent: TransportRequest[] = [];
  const transport: Transport = {
    request: async (req) => {
      sent.push(req);
      return replies[sent.length - 1];
    },
  };
  const err = await adapterOf(transport, [group([])])
    .setGroupMembers("g1", { operation: "ADD", members: [E(1), E(2), E(3)] })
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AlexaError);
  expect((err as Error).message).toMatch(/ADD stopped after 1 of 3 calls/);
  expect((err as Error).message).toContain(E(1));
  expect(sent).toHaveLength(2);
});

test("a group read from the legacy phoenix route and an unknown group are refused", async () => {
  const { transport, sent } = fakeTransport(updateGroupOk);
  await expect(
    adapterOf(transport, [group(["a1"], "phoenix-legacy")]).setGroupMembers("g1", {
      operation: "ADD",
      members: [E(1)],
    }),
  ).rejects.toThrow(/legacy phoenix/);
  await expect(
    adapterOf(transport, []).setGroupMembers("g1", { operation: "ADD", members: [E(1)] }),
  ).rejects.toThrow(/No group found/);
  expect(sent).toEqual([]);
});

test("deleteGroup sends deleteDeviceGroup with the group id and fails on an errors list", async () => {
  const ok = fakeTransport(deleteGroupOk);
  await expect(adapterOf(ok.transport).deleteGroup("g1")).resolves.toEqual({
    applied: true,
    result: undefined,
  });
  expect(JSON.parse(ok.sent[0]!.body!).query).toContain(
    "deleteDeviceGroup(deleteDeviceGroupInput:$in)",
  );
  expect(vars(ok.sent[0]!)).toEqual({ deviceGroupId: "g1" });
  const bad = fakeTransport(graphqlErrorsOn200);
  await expect(adapterOf(bad.transport).deleteGroup("g1")).rejects.toBeInstanceOf(
    ResponseShapeError,
  );
});

test("plan lists every request a group write would send without reading or sending", () => {
  const { transport, sent } = fakeTransport(updateGroupOk);
  const adapter = adapterOf(transport);
  expect(adapter.plan("createGroup", ["Office", [E(1)]])).toHaveLength(1);
  const add = adapter.plan("setGroupMembers", ["g1", { operation: "ADD", members: [E(1), E(2)] }]);
  expect(add.map((r) => JSON.parse(r.data!).variables.in.memberDeviceIds)).toEqual([
    [E(1)],
    [E(2)],
  ]);
  expect(
    adapter.plan("setGroupMembers", ["g1", { operation: "REPLACE", members: [E(1), E(2)] }]),
  ).toHaveLength(1);
  expect(adapter.plan("deleteGroup", ["g1"])[0]).toMatchObject({ experimental: true });
  expect(sent).toEqual([]);
});
