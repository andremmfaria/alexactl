import { Reachability, type Device } from "../utils/types.js";

// Pure, read-only heuristics that flag duplicate and possibly stale smart home devices. It never
// calls a gateway, shares no code path with any delete, and its output is a report for a human:
// every row carries its reasons and a confidence, never a bare "stale". Nothing here is evidence
// that a device is gone; deletion stays a separate, one-device-at-a-time operation.

export const Signal = {
    // Reported offline. Needs a reachability reading, which is often absent (then no signal).
    Unreachable: "unreachable",
    // Shares a normalised name with another smart home device.
    DuplicateName: "duplicate_name",
    // Shares both normalised name and manufacturer with another device (re-paired hub or skill).
    DuplicateNameAndManufacturer: "duplicate_name_and_manufacturer",
} as const;
export type Signal = (typeof Signal)[keyof typeof Signal];

export const Confidence = {
    // Two independent signals agree. Still a heuristic.
    Likely: "likely",
    // One signal only.
    Possible: "possible",
    // Listed for context (for example disabled by the customer), not a staleness claim.
    Info: "info",
} as const;
export type Confidence = (typeof Confidence)[keyof typeof Confidence];

export type DeviceSource = "skill" | "matter" | "other";

export interface StaleFinding {
    id: string;
    applianceId: string | undefined;
    name: string | undefined;
    source: DeviceSource;
    manufacturerName: string | undefined;
    connectedVia: string | undefined;
    enablement: string | undefined;
    reachability: Reachability;
    signals: Signal[];
    confidence: Confidence;
    reasons: string[];
    // Ids of the other devices sharing the normalised name.
    duplicateOf: string[];
}

export interface StalenessReport {
    scanned: number;
    findings: StaleFinding[];
    // Set when the report was cut to `maxFindings`.
    capped: boolean;
    warnings: string[];
}

export interface StalenessOptions {
    // A bad query returning a half list must not label hundreds of devices.
    maxFindings?: number;
}

export const DEFAULT_MAX_FINDINGS = 50;
const DISABLED_BY_CUSTOMER = "DISABLED_BY_CUSTOMER";

export function normaliseName(name: string | undefined): string {
    return (name ?? "")
        .normalize("NFKD")
        .replace(/\p{M}+/gu, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
}

// applianceId prefixes are an author observation, not enforced anywhere: SKILL_ is a smart home
// skill (Hue, Home Assistant ...), AAA_ is Matter. Used for context only, never as a signal.
export function sourceOf(applianceId: string | undefined): DeviceSource {
    if (applianceId?.startsWith("SKILL_")) return "skill";
    if (applianceId?.startsWith("AAA_")) return "matter";
    return "other";
}

const manufacturerKey = (d: Device) => (d.smarthome?.manufacturerName ?? "").toLowerCase();

export function findStaleDevices(
    devices: Device[],
    options: StalenessOptions = {},
): StalenessReport {
    const maxFindings = options.maxFindings ?? DEFAULT_MAX_FINDINGS;
    // Echo hardware and Amazon-registered (DMS backed) endpoints are never candidates.
    const candidates = devices.filter((d) => d.kind === "smarthome" && !d.smarthome?.dmsBacked);

    const byName = new Map<string, Device[]>();
    for (const d of candidates) {
        const key = normaliseName(d.name);
        if (!key) continue; // unnamed devices cannot be matched by name
        byName.set(key, [...(byName.get(key) ?? []), d]);
    }

    const findings: StaleFinding[] = [];
    for (const d of candidates) {
        const siblings = (byName.get(normaliseName(d.name)) ?? []).filter((o) => o.id !== d.id);
        const signals: Signal[] = [];
        const reasons: string[] = [];
        const disabledByCustomer = d.smarthome?.enablement === DISABLED_BY_CUSTOMER;

        if (d.reachability === Reachability.Offline) {
            signals.push(Signal.Unreachable);
            reasons.push("reported unreachable");
        }
        if (siblings.length > 0) {
            signals.push(Signal.DuplicateName);
            reasons.push(`name shared with ${siblings.length} other smart home device(s)`);
            if (siblings.some((o) => manufacturerKey(o) === manufacturerKey(d))) {
                signals.push(Signal.DuplicateNameAndManufacturer);
                reasons.push("same manufacturer as a device with the same name");
            }
        }
        if (disabledByCustomer) reasons.push("disabled by the customer (a user choice, not staleness)");

        if (signals.length === 0 && !disabledByCustomer) continue;

        // Independent evidence: reachability, and a same-name-and-manufacturer twin. Name alone fires
        // on two lamps legitimately called "Lamp", and a disabled device is a user choice.
        const independent =
            Number(signals.includes(Signal.Unreachable)) +
            Number(signals.includes(Signal.DuplicateNameAndManufacturer));
        const confidence: Confidence =
            disabledByCustomer || signals.length === 0
                ? Confidence.Info
                : independent >= 2
                    ? Confidence.Likely
                    : Confidence.Possible;

        findings.push({
            id: d.id,
            applianceId: d.smarthome?.applianceId,
            name: d.name,
            source: sourceOf(d.smarthome?.applianceId),
            manufacturerName: d.smarthome?.manufacturerName,
            connectedVia: d.smarthome?.connectedVia,
            enablement: d.smarthome?.enablement,
            reachability: d.reachability,
            signals,
            confidence,
            reasons,
            duplicateOf: siblings.map((o) => o.id),
        });
    }

    const rank: Record<Confidence, number> = { likely: 0, possible: 1, info: 2 };
    findings.sort((a, b) => rank[a.confidence] - rank[b.confidence] || a.id.localeCompare(b.id));

    const warnings: string[] = [];
    if (candidates.length === 0) {
        warnings.push("No smart home devices were scanned; an empty or truncated list proves nothing.");
    }
    if (candidates.length >= 10 && findings.length > candidates.length / 2) {
        warnings.push(
            "More than half of the devices were flagged. The device list may be incomplete or " +
                "reachability may be wrong; do not act on this report.",
        );
    }
    const capped = findings.length > maxFindings;
    if (capped) warnings.push(`Report cut to the first ${maxFindings} of ${findings.length} rows.`);

    return {
        scanned: candidates.length,
        findings: findings.slice(0, maxFindings),
        capped,
        warnings,
    };
}
