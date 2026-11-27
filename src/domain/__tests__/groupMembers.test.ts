import { expect, test } from "@jest/globals";
import { UsageError } from "../../utils/errors.js";
import type { Group } from "../../utils/types.js";
import { membershipMismatch, planMemberChange } from "../groupMembers.js";

const E = (n: number) => `amzn1.alexa.endpoint.0000000${n}`;
const ECHO = '{"dsn":"G000","deviceType":"A0000"}';
const group = (memberIds: string[]): Group => ({
  id: "g1",
  name: "Office",
  memberIds,
  source: "graphql",
});

test("ADD sends only the ids that are not members yet and is a no-op when nothing is new", () => {
  expect(
    planMemberChange(group([E(1)]), { operation: "ADD", members: [E(1), E(2), E(2)] }),
  ).toMatchObject({
    send: [E(2)],
    added: [E(2)],
    noop: false,
  });
  expect(planMemberChange(group([E(1)]), { operation: "ADD", members: [E(1)] }).noop).toBe(true);
});

test("ADD refuses ids that are not endpoint ids, including an Echo JSON string", () => {
  expect(() => planMemberChange(group([]), { operation: "ADD", members: ["SKILL_x#a"] })).toThrow(
    UsageError,
  );
  expect(() => planMemberChange(group([]), { operation: "ADD", members: [ECHO] })).toThrow(
    /endpoint ids/,
  );
  expect(() => planMemberChange(group([]), { operation: "ADD", members: [" "] })).toThrow(/empty/);
});

test("REMOVE needs current members and never removes an Echo entry", () => {
  expect(
    planMemberChange(group([E(1), E(2)]), { operation: "REMOVE", members: [E(2)] }),
  ).toMatchObject({
    send: [E(2)],
    removed: [E(2)],
  });
  expect(() => planMemberChange(group([E(1)]), { operation: "REMOVE", members: [E(9)] })).toThrow(
    /Not a member/,
  );
  expect(() =>
    planMemberChange(group([E(1), ECHO]), { operation: "REMOVE", members: [ECHO] }),
  ).toThrow(/Echo/);
});

test("REPLACE that keeps every current member passes the superset check", () => {
  const plan = planMemberChange(group([E(1), ECHO]), {
    operation: "REPLACE",
    members: [E(1), ECHO, E(2)],
  });
  expect(plan).toMatchObject({
    send: [E(1), ECHO, E(2)],
    added: [E(2)],
    removed: [],
    kept: [E(1), ECHO],
  });
});

test("REPLACE that drops a member is refused, naming Echo members, unless allowRemoval is set", () => {
  const current = group([E(1), E(2), ECHO]);
  const err = (() => {
    try {
      return planMemberChange(current, { operation: "REPLACE", members: [E(1)] });
    } catch (e) {
      return e as Error;
    }
  })();
  expect(err).toBeInstanceOf(UsageError);
  expect((err as Error).message).toContain(E(2));
  expect((err as Error).message).toMatch(/removes the Echo from the room/);
  const allowed = planMemberChange(current, {
    operation: "REPLACE",
    members: [E(1)],
    allowRemoval: true,
  });
  expect(allowed.removed).toEqual([E(2), ECHO]);
});

test("REPLACE refuses a new id that is neither an endpoint id nor already a member", () => {
  expect(() =>
    planMemberChange(group([E(1)]), { operation: "REPLACE", members: [E(1), ECHO] }),
  ).toThrow(/endpoint ids/);
});

test("an empty REPLACE would empty the group and needs allowRemoval", () => {
  expect(() => planMemberChange(group([E(1)]), { operation: "REPLACE", members: [] })).toThrow(
    /REPLACE would remove/,
  );
});

test("membershipMismatch compares as a set and reports what differs", () => {
  expect(
    membershipMismatch(group([E(1), E(2)]), { operation: "ADD", members: [E(2)] }),
  ).toBeUndefined();
  expect(membershipMismatch(group([E(1)]), { operation: "ADD", members: [E(2)] })).toMatch(
    /missing members: .*2/,
  );
  expect(membershipMismatch(group([E(1)]), { operation: "REMOVE", members: [E(1)] })).toMatch(
    /still members/,
  );
  expect(
    membershipMismatch(group([E(2), E(1)]), { operation: "REPLACE", members: [E(1), E(2)] }),
  ).toBeUndefined();
  expect(
    membershipMismatch(group([E(1), E(3)]), { operation: "REPLACE", members: [E(1), E(2)] }),
  ).toMatch(/missing.*unexpected/);
  expect(membershipMismatch(undefined, { operation: "ADD", members: [E(1)] })).toBe(
    "group not found",
  );
});
