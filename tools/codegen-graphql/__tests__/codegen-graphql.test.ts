import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, test } from "@jest/globals";
import { HEADER, SCALARS } from "../generate.ts";

// Jest's module sandbox cannot load the ESM only presets of graphql-codegen, so the generator runs
// as the built CLI in a child process (the same way `npm run spec:codegen-graphql` runs it).
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const OUT = "lib/alexa-client/src/generated/graphql";
const FILES = ["gql.ts", "graphql.ts", "index.ts"];

function cli(root: string, ...args: string[]): { status: number | null; out: string } {
  const res = spawnSync(
    process.execPath,
    [join(ROOT, "build/tools/codegen-graphql/cli.js"), "--root", root, ...args],
    { encoding: "utf8" },
  );
  return { status: res.status, out: res.stdout + res.stderr };
}

function sandbox(): string {
  const dir = mkdtempSync(join(tmpdir(), "codegen-graphql-"));
  cpSync(join(ROOT, "lib/alexa-client/spec/graphql"), join(dir, "lib/alexa-client/spec/graphql"), {
    recursive: true,
  });
  writeFileSync(join(dir, ".prettierrc.json"), "{}");
  mkdirSync(join(dir, OUT), { recursive: true });
  return dir;
}

beforeAll(() => {
  const res = spawnSync(
    process.execPath,
    [join(ROOT, "node_modules/typescript/bin/tsc"), "-p", join(ROOT, "tools/tsconfig.build.json")],
    { encoding: "utf8" },
  );
  expect(res.stdout + res.stderr).toBe("");
}, 120000);

describe("codegen-graphql", () => {
  test("maps every custom scalar to unknown", () => {
    expect(Object.values(SCALARS).every((v) => v === "unknown")).toBe(true);
    expect(Object.keys(SCALARS)).toHaveLength(11);
  });

  test("the committed output is current, has the header and no graphql import", () => {
    const res = cli(ROOT, "--check");
    expect(res.out).toContain("up to date");
    expect(res.status).toBe(0);
    for (const f of FILES) {
      const text = readFileSync(join(ROOT, OUT, f), "utf8");
      expect(text.startsWith(HEADER)).toBe(true);
      expect(text).not.toMatch(/from ["']graphql["']/);
    }
  }, 120000);

  test("a write is deterministic and --check fails after a hand edit", () => {
    const dir = sandbox();
    try {
      expect(cli(dir).status).toBe(0);
      const first = FILES.map((f) => readFileSync(join(dir, OUT, f), "utf8"));
      expect(cli(dir).status).toBe(0);
      expect(FILES.map((f) => readFileSync(join(dir, OUT, f), "utf8"))).toEqual(first);
      expect(cli(dir, "--check").status).toBe(0);
      writeFileSync(join(dir, OUT, "index.ts"), "// edited\n");
      const res = cli(dir, "--check");
      expect(res.status).toBe(1);
      expect(res.out).toContain("stale:");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120000);
});
