import { resolveForgetTarget } from "../../domain/deviceTarget.js";
import { findStaleDevices, type StaleFinding } from "../../domain/staleness.js";
import { printOutcome, type CommandContext } from "../render.js";

export async function listInventory({ gateway, render }: CommandContext) {
  const [devices, groups] = await Promise.all([gateway.listDevices(), gateway.listGroups()]);
  const result = {
    echoDevices: devices.filter((d) => d.kind === "echo"),
    smarthomeDevices: devices.filter((d) => d.kind === "smarthome"),
    groups: groups.map((g) => ({ id: g.id, name: g.name, members: g.memberIds.length })),
  };

  render.print(result, (data, line) => {
    const row = (tag: string, d: (typeof devices)[number]) =>
      line(
        `  [${tag}] ${d.id}  ${d.name}  (${String(d.type)})  ${d.reachability}  room=${d.room || "-"}`,
      );
    line(`Echo devices: ${data.echoDevices.length}`);
    data.echoDevices.forEach((d) => row("echo", d));
    line(`Smart home devices: ${data.smarthomeDevices.length}`);
    data.smarthomeDevices.forEach((d) => row("smarthome", d));
    line(`Groups: ${data.groups.length}`);
    for (const g of data.groups) line(`  [group] ${g.id}  ${g.name}  members=${g.members}`);
  });
  return result;
}

export async function renameDevice(ctx: CommandContext, deviceId: string, newName: string) {
  const outcome = await ctx.gateway.renameDevice(deviceId, newName);
  return printOutcome(ctx.render, outcome, { deviceId, newName });
}

// EXPERIMENTAL: GraphQL forgetEndpoint. Scoped to smart home entities only (never Echo hardware):
// those are the devices that accumulate ghost duplicates after re-pairing a hub or skill. The id
// must be the endpoint id that `inventory` prints; it is resolved against a fresh read first, also
// in a dry run, so a wrong kind of id is refused before anything is previewed as deletable.
export async function deleteSmarthomeDevice(ctx: CommandContext, deviceId: string) {
  const target = resolveForgetTarget(await ctx.gateway.listDevices(), deviceId);
  const outcome = await ctx.gateway.forgetEndpoint(target.id);
  return printOutcome(ctx.render, outcome, { deviceId: target.id, name: target.name });
}

// Read-only report. Calls listDevices only and has no delete path; use --json (global flag) for
// machine-readable output. Rows are heuristics with reasons, not a deletion list.
export async function staleReport({ gateway, render }: CommandContext) {
  const report = findStaleDevices(await gateway.listDevices());
  render.print(report, (data, line) => {
    line(`Scanned ${data.scanned} smart home device(s); ${data.findings.length} row(s) flagged.`);
    const row = (f: StaleFinding) =>
      line(
        `  [${f.confidence}] ${f.id}  ${f.name ?? "(unnamed)"}  source=${f.source}  ` +
          `reachability=${f.reachability}  enablement=${f.enablement ?? "unknown"}\n` +
          `      ${f.reasons.join("; ")}`,
      );
    data.findings.forEach(row);
    for (const w of data.warnings) line(`warning: ${w}`);
    line("This is a heuristic report. Nothing was changed and nothing here is a deletion list.");
  });
  return report;
}
