// Offline stand-in for an alexa-remote2 instance that keeps state, so the whole gateway stack can be
// exercised without Amazon. Every answer shape here is UNVERIFIED, hand-written to match the
// documented shapes. `behaviour` switches the mutation answers: "applies" changes the state,
// "noop" answers success and changes nothing (the failure mode verification exists for), and
// "graphql-error" answers HTTP 200 with an errors list.
import { routineFromWriteBody } from "../gateway/wire/routineConvert.js";
import type { RemoteLike } from "../gateway/adapters/remoteLib.js";

export type Behaviour = "applies" | "noop" | "graphql-error";
type Cb = (err: unknown, result?: unknown) => void;

interface Vars {
  input: { endpointId: string };
  in: {
    friendlyName: string;
    memberDeviceIds: string[];
    deviceGroupId: string;
    memberDeviceIdsUpdateOperation: string;
  };
}

export interface StatefulRemote {
  remote: RemoteLike;
  endpoints: string[];
  echoes: Array<{ serial: string; name: string; deviceType: string }>;
  groups: Array<{ id: string; name: string; members: string[] }>;
  routines: Array<{ automationId: string; name: string; status: string }>;
  // Every non-read request: [method, path, parsed body].
  writes: Array<[string, string, unknown]>;
  behaviour: Behaviour;
}

export function statefulRemote(behaviour: Behaviour = "applies"): StatefulRemote {
  const state: StatefulRemote = {
    remote: undefined as unknown as RemoteLike,
    endpoints: [],
    echoes: [],
    groups: [],
    routines: [],
    writes: [],
    behaviour,
  };
  const errors = { errors: [{ message: "Not authorized" }], data: null };
  const mutate = (apply: () => void, field: string, ok: unknown) => {
    if (state.behaviour === "graphql-error") return errors;
    if (state.behaviour === "applies") apply();
    return { data: { [field]: ok } };
  };

  const httpsGet = (path: string, cb: Cb, flags: { method?: string; data?: string } = {}) => {
    const body: unknown = flags.data ? JSON.parse(flags.data) : undefined;
    const method = flags.method ?? "GET";
    if (path === "/nexus/v1/graphql") {
      const { query, variables } = body as { query: string; variables: Vars };
      if (query.includes("listDeviceGroups")) {
        return cb(null, {
          data: {
            listDeviceGroups: {
              deviceGroups: state.groups.map((g) => ({
                id: g.id,
                friendlyName: { value: { text: g.name } },
                memberDevices: { items: g.members.map((id) => ({ id })) },
              })),
            },
          },
        });
      }
      state.writes.push([method, path, variables]);
      if (query.includes("forgetEndpoint")) {
        const id = variables.input.endpointId as string;
        return cb(
          null,
          mutate(
            () => void (state.endpoints = state.endpoints.filter((e) => e !== id)),
            "forgetEndpoint",
            { endpointId: id },
          ),
        );
      }
      if (query.includes("createDeviceGroup")) {
        const input = variables.in;
        return cb(
          null,
          mutate(
            () =>
              void state.groups.push({
                id: `amzn1.alexa.endpointGroup.${state.groups.length + 1}`,
                name: input.friendlyName,
                members: input.memberDeviceIds,
              }),
            "createDeviceGroup",
            { __typename: "x" },
          ),
        );
      }
      if (query.includes("updateDeviceGroup")) {
        const input = variables.in;
        return cb(
          null,
          mutate(
            () => {
              const g = state.groups.find((x) => x.id === input.deviceGroupId)!;
              const ids = input.memberDeviceIds as string[];
              if (input.memberDeviceIdsUpdateOperation === "ADD") g.members.push(...ids);
              else if (input.memberDeviceIdsUpdateOperation === "REMOVE")
                g.members = g.members.filter((m) => !ids.includes(m));
              else g.members = [...ids];
            },
            "updateDeviceGroup",
            { __typename: "x" },
          ),
        );
      }
      if (query.includes("deleteDeviceGroup")) {
        const id = variables.in.deviceGroupId as string;
        return cb(
          null,
          mutate(
            () => void (state.groups = state.groups.filter((g) => g.id !== id)),
            "deleteDeviceGroup",
            { __typename: "x" },
          ),
        );
      }
    }
    const deregister = /^\/api\/devices\/device\/([^?]+)\?deviceType=(.+)$/.exec(path);
    if (method === "DELETE" && deregister) {
      state.writes.push([method, path, body]);
      if (state.behaviour === "graphql-error") return cb(new Error("403 Forbidden"));
      const serial = decodeURIComponent(deregister[1]!);
      if (state.behaviour === "applies") {
        state.echoes = state.echoes.filter((e) => e.serial !== serial);
      }
      return cb(null, {});
    }
    if (path === "/api/behaviors/operation/validate") {
      const b = body as { operationPayload: string };
      return cb(null, { result: "VALID", operationPayload: JSON.parse(b.operationPayload) });
    }
    if (path.startsWith("/api/behaviors/automations")) {
      state.writes.push([method, path, body]);
      if (state.behaviour === "graphql-error")
        return cb(null, { message: "Input failed to validate." });
      const id = decodeURIComponent(path.split("/")[4] ?? "");
      if (method === "POST") {
        const routine = routineFromWriteBody(body);
        const automationId = `amzn1.alexa.automation.${state.routines.length + 1}`;
        if (state.behaviour === "applies") {
          state.routines.push({ automationId, name: routine.name, status: routine.status });
        }
        return cb(null, { automationId });
      }
      if (method === "DELETE") {
        if (state.behaviour === "applies")
          state.routines = state.routines.filter((r) => r.automationId !== id);
        return cb(null, { success: true });
      }
      if (method === "PUT" && state.behaviour === "applies") {
        const routine = routineFromWriteBody(body);
        const found = state.routines.find((r) => r.automationId === id);
        if (found) Object.assign(found, { name: routine.name, status: routine.status });
      }
      return cb(null, { success: true });
    }
    cb(new Error(`unexpected request ${method} ${path}`));
  };

  state.remote = {
    init: (_c: unknown, cb: (e?: unknown) => void) => cb(),
    on: () => undefined,
    httpsGet,
    getDevices: (cb: Cb) =>
      cb(null, {
        devices: state.echoes.map((e) => ({
          serialNumber: e.serial,
          accountName: e.name,
          deviceFamily: "ECHO",
          deviceType: e.deviceType,
          online: true,
        })),
      }),
    getSmarthomeDevicesV2: (cb: Cb) =>
      cb(
        null,
        state.endpoints.map((id) => ({
          id,
          friendlyName: id,
          legacyAppliance: { applianceId: `SKILL_${id}` },
        })),
      ),
    getAutomationRoutines: (cb: Cb) => cb(null, state.routines),
  } as unknown as RemoteLike;
  return state;
}
