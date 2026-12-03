import { createHeaderProvider, type HeaderRule } from "./headers.js";

// Typed copy of the `headers` block of spec/profiles.yaml, kept in sync by a test. The runtime
// never reads files. P0 sets no User-Agent: alexa-remote2 builds it (D6 rule 2 note).
export const P0_HEADER_RULES: readonly HeaderRule[] = [
  { name: "csrf", valueKind: "cookie-copy", scope: "all" },
  { name: "x-amzn-RequestId", valueKind: "random-uuid", scope: "all" },
  { name: "Accept-Language", valueKind: "session-locale", scope: "all" },
  { name: "Routines-Version", valueKind: "constant", value: "3.0.286155", scope: "routines" },
  { name: "x-amzn-TimezoneId", valueKind: "device-timezone", scope: "routines" },
];

export const p0HeaderProvider = createHeaderProvider({ rules: P0_HEADER_RULES });
