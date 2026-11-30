import { expect, test } from "@jest/globals";
import { parseJson, withSandbox } from "../../../support/sandbox.js";

// --filter on the read commands, against the redacted recordings of one real account.
const RECORDED = { ALEXACTL_E2E_FIXTURES: "recorded" };
const EXAMPLE = "type:{'^T.*'}|amzn1.alexa.endpoint.*";

interface Row {
  id: string;
  name?: string;
  type?: string;
  reachability?: string;
  groups: string[];
}
interface Inventory {
  echoDevices: Row[];
  smarthomeDevices: Row[];
  groups: Array<{ id: string; name?: string; members: number }>;
}

test("the example expression on devices list --json keeps endpoint ids and T types", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const all = parseJson<Inventory>(
      (await sb.run(["devices", "list", "--json"], RECORDED)).stdout,
    );
    const run = await sb.run(["devices", "list", "--filter", EXAMPLE, "--json"], RECORDED);
    expect(run.code).toBe(0);
    const out = parseJson<Inventory>(run.stdout);
    expect(Object.keys(out)).toEqual(["echoDevices", "smarthomeDevices"]);
    // Every recorded smart home endpoint id matches the pattern, no Echo serial does and no Echo
    // type starts with T.
    expect(out.smarthomeDevices).toEqual(all.smarthomeDevices);
    expect(out.smarthomeDevices).toHaveLength(11);
    expect(out.echoDevices).toEqual(all.echoDevices.filter((d) => /^T/i.test(d.type ?? "")));
    expect(out.echoDevices).toEqual([]);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("type:{regex} alone keeps exactly the devices whose type starts with T", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const all = parseJson<Inventory>(
      (await sb.run(["devices", "list", "--json"], RECORDED)).stdout,
    );
    const run = await sb.run(["devices", "list", "--filter", "type:{'^T.*'}", "--json"], RECORDED);
    expect(run.code).toBe(0);
    const out = parseJson<Inventory>(run.stdout);
    const wanted = all.smarthomeDevices.filter((d) => /^T/i.test(d.type ?? ""));
    expect(wanted.length).toBeGreaterThan(0);
    expect(wanted.length).toBeLessThan(all.smarthomeDevices.length);
    expect(out.smarthomeDevices).toEqual(wanted);
    expect(out.echoDevices).toEqual([]);
  });
});

test("inventory --filter applies to devices and groups, in --json too", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const all = parseJson<Inventory>((await sb.run(["inventory", "--json"], RECORDED)).stdout);
    const echo = await sb.run(
      ["inventory", "--filter", "kind:echo&status:offline", "--json"],
      RECORDED,
    );
    expect(echo.code).toBe(0);
    const out = parseJson<Inventory>(echo.stdout);
    expect(out.echoDevices).toEqual(all.echoDevices.filter((d) => d.reachability === "offline"));
    expect(out.echoDevices.length).toBeGreaterThan(0);
    expect(out.smarthomeDevices).toEqual([]);
    expect(out.groups).toEqual([]);

    const groups = await sb.run(["inventory", "--filter", "kind:group", "--json"], RECORDED);
    const onlyGroups = parseJson<Inventory>(groups.stdout);
    expect(onlyGroups.groups).toEqual(all.groups);
    expect(onlyGroups.echoDevices).toEqual([]);
    expect(onlyGroups.smarthomeDevices).toEqual([]);
    sb.expectReadOnly(groups);
  });
});

test("the human tables honour the filter and the counts follow it", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(
      ["devices", "list", "--filter", "name:{^echo-8$}&status:online"],
      RECORDED,
    );
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("Echo devices: 1");
    expect(run.stdout).toContain("Smart home devices: 0");
    expect(run.stdout).toContain("ECHO-SERIAL-11");
    expect(run.stdout).not.toContain("ECHO-SERIAL-8");
  });
});

test("the groups field selects the devices of a group by name, and a group is in its own groups", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const all = parseJson<Inventory>((await sb.run(["inventory", "--json"], RECORDED)).stdout);
    const target = all.groups.find((g) => g.name && g.members > 1)!;
    const byName = await sb.run(
      ["groups", "list", "--filter", `groups:{^${target.name}$}`, "--json"],
      RECORDED,
    );
    const listed = parseJson<Array<{ id: string; name: string }>>(byName.stdout);
    expect(listed.map((g) => g.id)).toContain(target.id);
    expect(listed.every((g) => g.name === target.name)).toBe(true);

    const members = await sb.run(
      ["devices", "list", "--filter", `groups:{^${target.name}$}`, "--json"],
      RECORDED,
    );
    expect(members.code).toBe(0);
    const out = parseJson<Inventory>(members.stdout);
    const count = out.echoDevices.length + out.smarthomeDevices.length;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(target.members);
    for (const d of [...out.echoDevices, ...out.smarthomeDevices]) {
      expect(d.groups).toContain(target.name);
    }
    // The old field names are refused outright.
    for (const expression of [`group:${target.name}`, "room:hall"]) {
      const old = await sb.run(["devices", "list", "--filter", expression], RECORDED);
      expect(old.code).toBe(64);
    }
  });
});

test("groups:{.} keeps exactly the devices that are in some group, substring and regex agree", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const all = parseJson<Inventory>(
      (await sb.run(["devices", "list", "--json"], RECORDED)).stdout,
    );
    const inAGroup = all.smarthomeDevices.filter((d) => d.groups.length > 0);
    // The recorded groups and endpoints give real matches, and some devices stay ungrouped.
    expect(inAGroup.length).toBeGreaterThan(0);
    expect(inAGroup.length).toBeLessThan(all.smarthomeDevices.length);
    const regex = await sb.run(["devices", "list", "--filter", "groups:{.}", "--json"], RECORDED);
    expect(regex.code).toBe(0);
    expect(parseJson<Inventory>(regex.stdout).smarthomeDevices).toEqual(inAGroup);
    const substring = await sb.run(
      ["devices", "list", "--filter", "groups:group-", "--json"],
      RECORDED,
    );
    expect(parseJson<Inventory>(substring.stdout).smarthomeDevices).toEqual(inAGroup);
    sb.expectReadOnly(regex);
    sb.expectClean(regex);
  });
});

test("groups list and routines list take --filter", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const allGroups = parseJson<Array<{ id: string; name: string }>>(
      (await sb.run(["groups", "list", "--json"], RECORDED)).stdout,
    );
    const firstGroup = allGroups[0]!;
    const one = await sb.run(
      ["groups", "list", "--filter", `id:${firstGroup.id}`, "--json"],
      RECORDED,
    );
    expect(parseJson<Array<{ id: string }>>(one.stdout).map((g) => g.id)).toEqual([firstGroup.id]);

    const allRoutines = parseJson<Array<{ id: string; name: string; status: string }>>(
      (await sb.run(["routines", "list", "--json"], RECORDED)).stdout,
    );
    expect(allRoutines).toHaveLength(12);
    const disabled = await sb.run(
      ["routines", "list", "--filter", "status:disabled", "--json"],
      RECORDED,
    );
    expect(disabled.code).toBe(0);
    const out = parseJson<Array<{ id: string; status: string }>>(disabled.stdout);
    expect(out).toHaveLength(3);
    expect(out.every((r) => r.status === "DISABLED")).toBe(true);
    const byId = await sb.run(
      ["routines", "list", "--filter", `id:${allRoutines[0]!.id}|name:{^no such$}`, "--json"],
      RECORDED,
    );
    expect(parseJson<Array<{ id: string }>>(byId.stdout).map((r) => r.id)).toEqual([
      allRoutines[0]!.id,
    ]);
    sb.expectReadOnly(disabled);
    sb.expectClean(disabled);
  });
});

test("a bad filter is a usage error (exit 64), never a stack trace, and sends nothing", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    for (const [args, message] of [
      [["devices", "list", "--filter", "colour:red"], /unknown field "colour"/],
      [["inventory", "--filter", "name:{[}"], /not a valid regular expression/],
      [["groups", "list", "--filter", "a||b"], /empty term/],
      [["routines", "list", "--filter", "name:{(a+)+$}"], /refused/],
    ] as const) {
      const run = await sb.run([...args], RECORDED);
      expect(run.code).toBe(64);
      expect(run.stderr).toMatch(message);
      expect(run.stderr).not.toMatch(/\n\s+at /);
      expect(run.requests.filter((r) => r.kind !== "auth")).toEqual([]);
    }
  });
});
