import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@jest/globals";
import { parseJson, withSandbox } from "../../../support/sandbox.js";

const RECORDED = { ALEXACTL_E2E_FIXTURES: "recorded" };

test("devices list --json holds the device tables and no groups, and is read-only", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["devices", "list", "--json"]);
    expect(run.code).toBe(0);
    const out = parseJson<{ echoDevices: Array<{ id: string }>; smarthomeDevices: unknown[] }>(
      run.stdout,
    );
    expect(Object.keys(out)).toEqual(["echoDevices", "smarthomeDevices"]);
    expect(out.echoDevices.map((d) => d.id)).toEqual(["G000FAKE1", "G000FAKE2"]);
    expect(out.smarthomeDevices).toHaveLength(3);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("devices <name> is shorthand for devices show", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const short = await sb.run(["--json", "devices", "kitchen echo"]);
    const full = await sb.run(["--json", "devices", "show", "kitchen echo"]);
    expect(short.code).toBe(0);
    expect(short.stdout).toBe(full.stdout);
    expect(parseJson<{ device: { id: string } }>(short.stdout).device.id).toBe("G000FAKE1");
    sb.expectReadOnly(short);
  });
});

test("the old command names are gone", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    for (const args of [
      ["rename-device", "G000FAKE1", "x"],
      ["delete-smarthome-device", "x"],
      ["inventory", "show", "x"],
    ]) {
      const run = await sb.run(args);
      expect(run.code).not.toBe(0);
      expect(run.stderr).toMatch(/unknown command|too many arguments/);
      expect(run.requests.filter((r) => r.kind === "write")).toEqual([]);
    }
  });
});

test("devices delete on an Echo device is a dry run by default and previews the DELETE", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["devices", "delete", "Old Echo", "--json"]);
    expect(run.code).toBe(0);
    expect(run.stderr).toContain('EXPERIMENTAL: "devices delete"');
    const out = parseJson<{
      applied: boolean;
      deviceId: string;
      request: { method: string; path: string };
    }>(run.stdout);
    expect(out).toMatchObject({
      applied: false,
      deviceId: "G000FAKE2",
      request: { method: "DELETE", path: "/api/devices/device/G000FAKE2?deviceType=A0000" },
    });
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("devices delete --yes needs the exact --confirm id, even when the device is given by name", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    for (const extra of [[], ["--confirm", "Old Echo"], ["--confirm", "G000FAKE1"]]) {
      const run = await sb.run(["devices", "delete", "Old Echo", "--yes", ...extra, "--json"]);
      expect(run.code).toBe(0);
      expect(parseJson<{ applied: boolean }>(run.stdout).applied).toBe(false);
      sb.expectReadOnly(run);
    }
    expect(existsSync(path.join(sb.configDir, "snapshots"))).toBe(false);
  });
});

test("devices delete --yes --confirm <id> deregisters one Echo device, with a snapshot and an audit entry", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run([
      "devices",
      "delete",
      "Old Echo",
      "--yes",
      "--confirm",
      "G000FAKE2",
      "--json",
    ]);
    expect(run.code).toBe(0);
    expect(parseJson<{ applied: boolean; kind: string }>(run.stdout)).toMatchObject({
      applied: true,
      kind: "echo",
    });
    const writes = run.requests.filter((r) => r.kind === "write");
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      method: "DELETE",
      path: "/api/devices/device/G000FAKE2?deviceType=A0000",
    });
    expect(JSON.parse(writes[0]?.body ?? "{}")).toEqual({ deviceType: "A0000" });
    const snapshots = readdirSync(path.join(sb.configDir, "snapshots"));
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toContain("deregisterDevice-G000FAKE2");
    const audit = readFileSync(path.join(sb.configDir, "audit.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(audit.map((e) => [e["operation"], e["target"], e["outcome"]])).toEqual([
      ["deregisterDevice", "G000FAKE2", "applied"],
    ]);
    sb.expectClean(run);
  });
});

test("devices delete refuses a name shared by several devices and lists the candidates", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["devices", "delete", "echo-8", "--yes", "--confirm", "x"], RECORDED);
    expect(run.code).toBe(64);
    expect(run.stderr).toMatch(/4 devices are named "echo-8"; nothing deleted/);
    for (const serial of ["ECHO-SERIAL-8", "ECHO-SERIAL-9", "ECHO-SERIAL-10", "ECHO-SERIAL-11"]) {
      expect(run.stderr).toContain(serial);
    }
    expect(run.stderr).not.toContain("Error:");
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("devices delete on a recorded Echo device uses the device type code of its record", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["devices", "delete", "ECHO-SERIAL-8", "--json"], RECORDED);
    expect(run.code).toBe(0);
    expect(parseJson<{ request: { path: string } }>(run.stdout).request.path).toBe(
      "/api/devices/device/ECHO-SERIAL-8?deviceType=AS8OPU4NNXJI8",
    );
    sb.expectReadOnly(run);
  });
});
