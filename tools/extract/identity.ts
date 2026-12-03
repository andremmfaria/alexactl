import { dump } from "js-yaml";
import { format, resolveConfig } from "prettier";

// Extractor for identity facts and hosts (plan P-001 T2.3, D3 item 4, D6, decision D-006).
// Reads the committed research markdown only and never evaluates it. Every expected shape is
// asserted, so a reworded source fails loudly instead of producing a quietly different file.

export const EXPECTED_HOSTS = 16;
export const POSTFIX = "Agent/alexactl";

export interface HostRow {
  host: string;
  marketplaces: string[];
  inferredMarketplaces?: string[];
  allowedSet: boolean;
  label: "CONFIRMED-static";
}

export interface Sources {
  spec: string; // R-010
  sources: string; // R-008
  callsites: string; // R-011
}

const fail = (msg: string): never => {
  throw new Error(`identity: ${msg}`);
};

function once(text: string, re: RegExp, what: string): RegExpExecArray {
  const all = [
    ...text.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")),
  ];
  if (all.length !== 1) fail(`${what}: expected exactly one match, found ${all.length}`);
  return all[0];
}

function mustContain(text: string, needle: string, what: string): void {
  if (!text.includes(needle)) fail(`${what}: expected text not found`);
}

export function extractHosts(spec: string): HostRow[] {
  const lines = spec.split("\n");
  const h = lines.findIndex((l) => l === "## 3. Hosts and regions");
  if (h < 0) fail("hosts: section 3 heading not found");
  const t = lines.findIndex((l, i) => i > h && l === "| Marketplace | Host |");
  if (t < 0 || lines[t + 1] !== "|---|---|") fail("hosts: table header not found");
  const rows: HostRow[] = [];
  for (let i = t + 2; i < lines.length && (lines[i] ?? "").startsWith("|"); i += 1) {
    const cells = (lines[i] ?? "")
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length !== 2) fail(`hosts: row ${i - t - 1} does not have two cells`);
    const [mk = "", hostCell = ""] = cells;
    const hosts = [...hostCell.matchAll(/`([a-z0-9.]+)`/g)].map((m) => m[1]);
    if (hosts.length === 0) fail(`hosts: row ${i - t - 1} has no host`);
    const paren = /\(([^)]*)\)/.exec(mk);
    const codes = mk
      .replace(/\([^)]*\)/g, "")
      .split(",")
      .map((c) => c.trim())
      .filter((c) => c !== "");
    if (codes.some((c) => !/^[A-Z]{2}$/.test(c))) fail(`hosts: row ${i - t - 1} marketplace shape`);
    const buildConfigOnly = /BuildConfig only/.test(hostCell);
    if (hosts.length > 1) {
      // One row listing several hosts pairs them with the marketplaces by position.
      if (hosts.length !== codes.length)
        fail(`hosts: row ${i - t - 1} host and marketplace counts differ`);
      hosts.forEach((host, k) => {
        rows.push({
          host,
          marketplaces: [codes[k]],
          allowedSet: !buildConfigOnly,
          label: "CONFIRMED-static",
        });
      });
      continue;
    }
    const inferred = paren !== null && /INFERRED/.test(paren[1] ?? "");
    const row: HostRow = {
      host: hosts[0],
      marketplaces: inferred ? codes.slice(0, 1) : codes,
      allowedSet: !buildConfigOnly,
      label: "CONFIRMED-static",
    };
    if (inferred) row.inferredMarketplaces = codes.slice(1);
    rows.push(row);
  }
  const distinct = new Set(rows.map((r) => r.host));
  if (distinct.size !== rows.length) fail("hosts: duplicate host in table");
  if (rows.some((r) => !/^alexa\.amazon\.[a-z.]+$/.test(r.host)))
    fail("hosts: non web API host in table");
  if (rows.length !== EXPECTED_HOSTS)
    fail(`hosts: table has ${rows.length}, expected ${EXPECTED_HOSTS}`);
  // The text under the table gives the count twice and once says 15 elsewhere; the table wins.
  mustContain(spec, "Total distinct web API hosts in the table: 16.", "hosts: table total line");
  if (rows.filter((r) => r.allowedSet).length !== 13) fail("hosts: allowed set is not 13");
  return rows;
}

interface Evidence {
  id: string;
  source: string;
  ref: string;
}

export function extractIdentity(src: Sources): { profiles: unknown; hosts: HostRow[] } {
  const ios = once(src.sources, /officialUserAgent = '([^']+)'/, "P1 user agent")[1];
  const web = once(src.sources, /apiCallUserAgent = '([^']+)'/, "P2 user agent")[1];
  if (
    !/^AppleWebKit PitanguiBridge\/\d+(\.\d+){3}-\[HARDWARE=[^\]]+\]\[SOFTWARE=[^\]]+\]\[DEVICE=iPhone\]$/.test(
      ios,
    )
  ) {
    fail("P1 user agent shape changed");
  }
  if (!/^AmazonWebView\/Amazon Alexa\/\d+(\.\d+){3}\/iOS\/[\d.]+\/iPhone$/.test(web)) {
    fail("P2 user agent shape changed");
  }
  // P3 bracket keys come from the spec 4.2 bullet; the values are not documented.
  const bridge = once(
    src.spec,
    /^- App bridge user agent for native HTTP: `([^`]+)`/m,
    "P3 format",
  )[1];
  const bracketKeys = [...bridge.matchAll(/\[([A-Z]+)=/g)].map((m) => m[1]);
  if (bracketKeys.join() !== "PLATFORM,MANUFACTURER,RELEASE,BRAND,SDK,MODEL")
    fail("P3 bracket keys changed");

  const routines = once(
    src.callsites,
    /^- Routines headers \(CONFIRMED, [^)]*\): .*sets `Routines-Version` to the constant `(\d+\.\d+\.\d+)`, and `x-amzn-TimezoneId` to the device/m,
    "routines headers",
  );
  const routinesVersion = routines[1];
  if (routinesVersion !== "3.0.286155")
    fail(`Routines-Version is ${routinesVersion}, expected 3.0.286155`);
  mustContain(
    src.spec,
    "the app constant is `3.0.286155` (CONFIRMED-static)",
    "spec cross check of Routines-Version",
  );
  mustContain(
    src.spec,
    "REST calls to the web API host carry a `Cookie` header and a header named `csrf`",
    "csrf header",
  );
  mustContain(src.spec, "`x-amzn-RequestId` is set by native clients", "request id header");
  mustContain(src.spec, "`Accept-Language` (when set)", "accept-language header");
  mustContain(src.spec, "The bundle also contains `/api/v1/csrf`", "csrf cookie rule");

  const ev = (id: string, source: string, ref: string): Evidence => ({ id, source, ref });
  const profiles = [
    {
      id: "P0-current",
      format: "transport-default",
      userAgentBase: ios,
      postfix: POSTFIX,
      enabled: true,
      inLadder: false,
      writesAllowed: true,
      evidence: [
        ev("ev-p0-safety", "repo-file", "docs/project/reference/ops/safety.md"),
        ev("ev-p0-remotelib", "repo-file", "src/gateway/adapters/remoteLib.ts"),
      ],
      note: "alexa-remote2 builds this string; the library does not override User-Agent for P0.",
    },
    {
      id: "P1-ios-bridge",
      format: "ios-bridge",
      userAgentBase: ios,
      postfix: POSTFIX,
      enabled: true,
      inLadder: true,
      writesAllowed: false,
      evidence: [
        ev("ev-p1-spec", "spec-section", "R-010#4.2"),
        ev("ev-p1-sources", "research-doc", "R-008#2"),
      ],
      note: "String copied from the alexa-remote2 constant quoted in R-008.",
    },
    {
      id: "P2-ios-webview",
      format: "ios-webview",
      userAgentBase: web,
      postfix: POSTFIX,
      enabled: true,
      inLadder: true,
      writesAllowed: false,
      evidence: [ev("ev-p2-sources", "research-doc", "R-008#2")],
      note: "String copied from the alexa-cookie2 constant quoted in R-008.",
    },
    {
      id: "P3-android-bridge",
      format: "android-bridge",
      userAgentBase: null,
      bracketKeys,
      postfix: POSTFIX,
      enabled: false,
      inLadder: false,
      writesAllowed: false,
      evidence: [ev("ev-p3-spec", "spec-section", "R-010#4.2")],
      note: "Disabled by D6 rule 1: the spec documents the bracket keys but no real example values.",
    },
  ];
  const headers = [
    {
      name: "csrf",
      valueKind: "cookie-copy",
      scope: "all",
      label: "CONFIRMED-static",
      evidence: [ev("ev-h-csrf", "spec-section", "R-010#4.3")],
    },
    {
      name: "x-amzn-RequestId",
      valueKind: "random-uuid",
      scope: "all",
      label: "CONFIRMED-static",
      evidence: [ev("ev-h-requestid", "spec-section", "R-010#4.3")],
      note: "The header name is confirmed; the value format was not read, so a random UUID is the only unverified part.",
    },
    {
      name: "Accept-Language",
      valueKind: "session-locale",
      scope: "all",
      label: "CONFIRMED-static",
      evidence: [ev("ev-h-lang", "spec-section", "R-010#4.1")],
    },
    {
      name: "Routines-Version",
      valueKind: "constant",
      value: routinesVersion,
      scope: "routines",
      label: "CONFIRMED-static",
      evidence: [
        ev("ev-h-routines-callsite", "callsite", "R-011#4.2"),
        ev("ev-h-routines-spec", "spec-section", "R-010#4.3"),
      ],
      note: "Client constant. Server enforcement is UNKNOWN.",
    },
    {
      name: "x-amzn-TimezoneId",
      valueKind: "device-timezone",
      scope: "routines",
      label: "CONFIRMED-static",
      evidence: [ev("ev-h-timezone", "callsite", "R-011#4.2")],
      note: "Value is the device time zone id.",
    },
  ];
  return {
    profiles: { schemaVersion: 1, postfix: POSTFIX, profiles, headers },
    hosts: extractHosts(src.spec),
  };
}

const HEADER = [
  "# Identity profiles (plan P-001 D6, decision D-006). Generated by npm run spec:extract-identity",
  "# from the committed research markdown. Do not edit by hand.",
  "",
].join("\n");

export function renderProfiles(doc: unknown): string {
  return HEADER + dump(doc, { lineWidth: -1 });
}

// spec.json keeps its own fields untouched (version 0.0.0 and the null hash fields stay for
// the generator). Only the host table and the profiles reference are written.
export function renderSpecJson(existing: string, hosts: HostRow[], ids: string[]): string {
  const obj = JSON.parse(existing) as Record<string, unknown>;
  if (typeof obj["specVersion"] !== "string" || !("contentHash" in obj))
    fail("spec.json shape changed");
  obj["hosts"] = hosts;
  obj["profiles"] = { file: "profiles.yaml", ids };
  return `${JSON.stringify(obj, null, 2)}\n`;
}

// The committed files must pass format:check, so the output goes through the repo prettier
// config. Same input and same config give the same bytes.
export async function pretty(text: string, file: string, parser: "yaml" | "json"): Promise<string> {
  const config = (await resolveConfig(file)) ?? {};
  return format(text, { ...config, parser });
}
