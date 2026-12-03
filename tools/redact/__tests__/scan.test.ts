import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "@jest/globals";
import { scanText, scanTree, shorten, validateAllowlist } from "../scan.ts";

// Every sample is assembled from fragments, so this file holds no raw match of its own.
const j = (...parts: string[]): string => parts.join("");
const kinds = (text: string): string[] => scanText(text, "x.md").map((f) => f.kind);

const EP = j("amzn1.", "alexa.", "endpoint.");
const REAL_UUID = j("1a2b3c4d", "-5e6f-", "7a8b-", "9c0d-", "1e2f3a4b5c6d");
const ZERO_UUID = j("00000000-", "0000-0000-", "0000-", "000000000", "012");

describe("positives", () => {
  test("endpoint id with a real shaped uuid", () => {
    expect(kinds(`id ${EP}${REAL_UUID}`)).toEqual(["endpoint-id"]);
  });
  test("echo serial", () => {
    expect(kinds(`serial ${j("G09", "0LF", "1234", "567891")}`)).toEqual(["echo-serial"]);
    expect(kinds(`serial ${j("G0", "XY", "ABCD", "EFGHI", "JK1")}`)).toEqual(["echo-serial"]);
  });
  test("mac address with colons and dashes", () => {
    expect(kinds(j("mac ", "a4:", "5e:", "60:", "c3:", "12:", "9f"))).toEqual(["mac"]);
    expect(kinds(j("mac ", "A4-", "5E-", "60-", "C3-", "12-", "9F"))).toEqual(["mac"]);
  });
  test("email", () => {
    expect(kinds(j("mail jane.doe", "@", "gmail", ".com"))).toEqual(["email"]);
  });
  test("token prefixes", () => {
    expect(kinds(j("Atna", "|abc"))).toEqual(["atna-token"]);
    expect(kinds(j("Atnr", "|abc"))).toEqual(["atnr-token"]);
  });
  test("amzn1 account and ask", () => {
    expect(kinds(j("amzn1.", "account.X"))).toEqual(["amzn1-account"]);
    expect(kinds(j("amzn1.", "ask.skill.x"))).toEqual(["amzn1-ask"]);
  });
  test("customer id shape", () => {
    expect(kinds(`c ${j("A2", "ABC", "DE12", "34567")}`)).toEqual(["customer-id"]);
  });
  test("home paths on three systems", () => {
    expect(kinds(j("/ho", "me/", "alice/.config"))).toEqual(["home-path"]);
    expect(kinds(j("/Us", "ers/", "alice/Library"))).toEqual(["home-path"]);
    expect(kinds(j("C:", "\\Us", "ers\\", "alice\\x"))).toEqual(["home-path"]);
    expect(kinds(j("C:", "\\\\Us", "ers\\\\", "alice"))).toEqual(["home-path"]);
  });
  test("reports one based line numbers", () => {
    const hit = scanText(`ok\nok\n${j("Atna", "|x")}`, "x.md")[0];
    expect(hit?.line).toBe(3);
  });
});

describe("negatives", () => {
  test("placeholder endpoint ids", () => {
    expect(kinds(`${EP}${ZERO_UUID}`)).toEqual([]);
    expect(kinds(`${EP}TEST-1 and TEST-12`)).toEqual([]);
    expect(kinds("endpoint TEST-3")).toEqual([]);
  });
  test("placeholder serials and customer ids", () => {
    expect(kinds(j("G09", "0LF", "0000000000"))).toEqual([]);
    expect(kinds(j("G000", "FAKE1"))).toEqual([]);
    expect(kinds(j("A0000", "FAKE", "CUST"))).toEqual([]);
  });
  test("example domain emails and package versions", () => {
    expect(kinds(j("me", "@", "example.", "com"))).toEqual([]);
    expect(kinds(j("me", "@", "mail.example.", "org"))).toEqual([]);
    expect(kinds(j("alexa-remote2", "@", "8.1.1"))).toEqual([]);
    expect(kinds(j("@andremmfaria", "/alexactl"))).toEqual([]);
  });
  test("fingerprints and all zero macs are not macs", () => {
    const sha1 = Array.from({ length: 20 }, (_, i) => (i + 16).toString(16)).join(":");
    expect(kinds(`fp ${sha1}`)).toEqual([]);
    expect(kinds(j("00:", "00:", "00:", "00:", "00:", "00"))).toEqual([]);
  });
  test("placeholder home paths", () => {
    expect(kinds(j("/ho", "me/", "<user>/x"))).toEqual([]);
    expect(kinds(j("/ho", "me/", "user/x"))).toEqual([]);
    expect(kinds(j("C:", "\\Us", "ers\\", "you\\.npmrc"))).toEqual([]);
  });
  test("plain words", () => {
    expect(kinds("AUTHORIZATION ABCDEFGHIJKLM Alexa")).toEqual([]);
  });
});

test("shorten shows at most six characters", () => {
  expect(shorten("abcdefghij")).toBe("abcdef...");
  expect(shorten("abc")).toBe("abc");
});

describe("allowlist", () => {
  test("rejects entries without a real reason or with wildcards", () => {
    expect(() => validateAllowlist([{ path: "docs/a.md", kind: "mac", reason: "" }])).toThrow();
    expect(() =>
      validateAllowlist([{ path: "docs/*.md", kind: "mac", reason: "documented rule text" }]),
    ).toThrow();
    expect(() => validateAllowlist({})).toThrow();
  });

  test("rejects an open ended entry and a bad count", () => {
    const base = { path: "docs/a.md", kind: "mac", reason: "documented rule text" };
    expect(() => validateAllowlist([base])).toThrow(/value or a count/);
    expect(() => validateAllowlist([{ ...base, count: 0 }])).toThrow(/count/);
    expect(() => validateAllowlist([{ ...base, count: 1.5 }])).toThrow(/count/);
    expect(validateAllowlist([{ ...base, count: 2 }])).toHaveLength(1);
    expect(validateAllowlist([{ ...base, value: "x" }])).toHaveLength(1);
  });
});

describe("scanTree", () => {
  let root = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "redact-"));
    mkdirSync(join(root, "docs"), { recursive: true });
    mkdirSync(join(root, "lib/alexa-client/src"), { recursive: true });
    mkdirSync(join(root, "elsewhere"), { recursive: true });
    writeFileSync(join(root, "docs/a.md"), `rule text ${j("Atna", "|")}\nclean line\n`);
    writeFileSync(join(root, "docs/b.md"), `id ${EP}${REAL_UUID}\n`);
    writeFileSync(join(root, "lib/alexa-client/src/c.ts"), `// ${j("g", "@", "gmail.", "com")}\n`);
    writeFileSync(join(root, "elsewhere/d.md"), `${j("Atna", "|")} out of scope\n`);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test("scans only the scope and reports path, line and kind", () => {
    const r = scanTree(root, []);
    expect(r.hits.map((h) => `${h.path}:${h.line}:${h.kind}`).sort()).toEqual([
      "docs/a.md:1:atna-token",
      "docs/b.md:1:endpoint-id",
      "lib/alexa-client/src/c.ts:1:email",
    ]);
  });

  test("a file and kind entry suppresses only that file and kind", () => {
    const allow = validateAllowlist([
      { path: "docs/a.md", kind: "atna-token", count: 1, reason: "documents the redaction rule" },
    ]);
    const r = scanTree(root, allow);
    expect(r.suppressed).toBe(1);
    expect(r.hits).toHaveLength(2);
    expect(r.unusedAllow).toHaveLength(0);
  });

  test("a value entry only matches that exact value, and stale entries are listed", () => {
    const allow = validateAllowlist([
      { path: "docs/b.md", kind: "endpoint-id", value: "other", reason: "wrong value on purpose" },
    ]);
    const r = scanTree(root, allow);
    expect(r.hits.some((h) => h.path === "docs/b.md")).toBe(true);
    expect(r.unusedAllow).toHaveLength(1);
  });

  test("a count entry caps the hits, so an extra hit beyond the cap fails", () => {
    const extra = join(root, "docs/capped.md");
    writeFileSync(extra, `${j("Atna", "|")} one\n${j("Atna", "|")} two\n`);
    try {
      const entry = (count: number) =>
        validateAllowlist([
          { path: "docs/capped.md", kind: "atna-token", count, reason: "documents the rule" },
        ]);
      const at = scanTree(root, entry(2)).hits.filter((h) => h.path === "docs/capped.md");
      expect(at).toHaveLength(0);
      const over = scanTree(root, entry(1));
      expect(over.hits.filter((h) => h.path === "docs/capped.md")).toHaveLength(1);
      expect(over.suppressed).toBe(1);
      expect(over.unusedAllow).toHaveLength(0);
    } finally {
      rmSync(extra);
    }
  });

  test("a value entry with a count caps only that value", () => {
    const extra = join(root, "docs/pinned.md");
    writeFileSync(extra, `${j("Atna", "|")}\n${j("Atna", "|")}\n`);
    try {
      const allow = validateAllowlist([
        {
          path: "docs/pinned.md",
          kind: "atna-token",
          value: j("Atna", "|"),
          count: 1,
          reason: "documents the rule",
        },
      ]);
      const r = scanTree(root, allow);
      expect(r.hits.filter((h) => h.path === "docs/pinned.md")).toHaveLength(1);
    } finally {
      rmSync(extra);
    }
  });
});
