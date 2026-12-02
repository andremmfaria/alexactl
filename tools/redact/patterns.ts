// Structural identifier patterns. Shapes only: nothing here is a secret or a real value.

export type Kind =
  | "endpoint-id"
  | "echo-serial"
  | "mac"
  | "email"
  | "atna-token"
  | "atnr-token"
  | "amzn1-account"
  | "amzn1-ask"
  | "customer-id"
  | "home-path";

export interface Pattern {
  kind: Kind;
  regex: RegExp;
  // Returns true when the match is a known placeholder and must not be reported.
  isPlaceholder?: (match: string) => boolean;
}

const ZERO_UUID_PLACEHOLDER = /^0{8}-0{4}-0{4}-0{4}-0{9}\d{3}$/;
const EXAMPLE_DOMAIN = /@(?:[a-z0-9-]+\.)*example\.(?:com|org|net)$/i;
const PLACEHOLDER_HOME_NAMES = new Set([
  "user",
  "username",
  "name",
  "me",
  "you",
  "example",
  "first",
  "u",
]);

export const PATTERNS: readonly Pattern[] = [
  {
    // Placeholders: amzn1.alexa.endpoint.TEST-<n> and the all zero uuid with a numeric tail.
    kind: "endpoint-id",
    regex: /amzn1\.alexa\.endpoint\.[0-9A-Za-z][0-9A-Za-z-]{15,}/g,
    isPlaceholder: (m) => ZERO_UUID_PLACEHOLDER.test(m.slice("amzn1.alexa.endpoint.".length)),
  },
  {
    // Echo serials are 16 characters starting G0 (G090, G091, G0X...).
    kind: "echo-serial",
    regex: /\bG0[0-9A-Z]{14}\b/g,
    isPlaceholder: (m) => /0{8,}$/.test(m),
  },
  {
    kind: "mac",
    // Longer colon separated hex runs (SHA-1 and SHA-256 fingerprints) are not MAC addresses.
    regex: /(?<![0-9A-Fa-f:-])(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}(?![:-]?[0-9A-Fa-f])/g,
    isPlaceholder: (m) => /^[0:-]+$/.test(m) || /^[fF:-]+$/.test(m),
  },
  {
    kind: "email",
    regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
    isPlaceholder: (m) => EXAMPLE_DOMAIN.test(m),
  },
  { kind: "atna-token", regex: /Atna\|/g },
  { kind: "atnr-token", regex: /Atnr\|/g },
  { kind: "amzn1-account", regex: /amzn1\.account/g },
  { kind: "amzn1-ask", regex: /amzn1\.ask/g },
  {
    // Amazon customer ids and similar account ids: A, then 12 or 13 upper case letters and digits,
    // with at least two digits so plain words do not match.
    kind: "customer-id",
    regex: /\bA(?=[0-9A-Z]*\d[0-9A-Z]*\d)[0-9A-Z]{12,13}\b/g,
    isPlaceholder: (m) => m.includes("FAKE"),
  },
  {
    kind: "home-path",
    regex: /(?:\/home\/|\/Users\/|[A-Za-z]:\\{1,2}Users\\{1,2})[A-Za-z0-9._-]+/g,
    isPlaceholder: (m) => {
      const name = m.split(/[\\/]+/).pop() ?? "";
      return PLACEHOLDER_HOME_NAMES.has(name.toLowerCase());
    },
  },
];
