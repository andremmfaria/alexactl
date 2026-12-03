import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { excludeIdentity } from "../../packaging/stage-filter.mjs";

const verify = path.join(process.cwd(), "packaging", "verify-lib.mjs");
const NAME = ["node_modules", "@andremmfaria", "alexa-client"];

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "stage-lib-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function fakeStage(withIdentity: boolean): string {
  const pkg = path.join(dir, ...NAME);
  fs.mkdirSync(path.join(pkg, "dist"), { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), "{}");
  fs.writeFileSync(
    path.join(pkg, "package.json"),
    JSON.stringify({
      name: "@andremmfaria/alexa-client",
      type: "module",
      exports: { ".": "./dist/index.js", "./spec": "./dist/spec.js" },
    }),
  );
  fs.writeFileSync(path.join(pkg, "dist", "index.js"), "export const a = 1;\n");
  fs.writeFileSync(path.join(pkg, "dist", "spec.js"), "export const b = 2;\n");
  if (withIdentity) {
    fs.mkdirSync(path.join(pkg, "dist", "identity"));
    fs.writeFileSync(path.join(pkg, "dist", "identity", "index.js"), "export {};\n");
  }
  return dir;
}

describe("excludeIdentity", () => {
  test("skips dist/identity and below, keeps everything else", () => {
    const filter = excludeIdentity(path.join("lib", "dist"));
    const at = (...p: string[]): string => path.join("lib", "dist", ...p);
    expect(filter(at())).toBe(true);
    expect(filter(at("index.js"))).toBe(true);
    expect(filter(at("identityish.js"))).toBe(true);
    expect(filter(at("gateway", "identity.js"))).toBe(true);
    expect(filter(at("identity"))).toBe(false);
    expect(filter(at("identity", "index.js"))).toBe(false);
  });
});

describe("verify-lib identity check (D-026)", () => {
  test("passes without dist/identity", () => {
    const res = spawnSync(process.execPath, [verify, fakeStage(false)], { encoding: "utf8" });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("no dist/identity");
  });

  test("fails with dist/identity present", () => {
    const res = spawnSync(process.execPath, [verify, fakeStage(true)], { encoding: "utf8" });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("must not be packaged");
  });
});
