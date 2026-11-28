import { UsageError } from "../../utils/errors.js";
import { NotificationType } from "../../utils/types.js";
import { printOutcome, type CommandContext } from "../render.js";

export async function setVolume(ctx: CommandContext, deviceSerialOrName: string, volume: number) {
  const outcome = await ctx.gateway.setVolume(deviceSerialOrName, volume);
  return printOutcome(ctx.render, outcome, { deviceSerialOrName, volume });
}

export async function setDoNotDisturb(
  ctx: CommandContext,
  deviceSerialOrName: string,
  on: boolean,
) {
  const outcome = await ctx.gateway.setDoNotDisturb(deviceSerialOrName, on);
  return printOutcome(ctx.render, outcome, { deviceSerialOrName, dnd: on });
}

export async function speak(ctx: CommandContext, deviceSerialOrName: string, text: string) {
  const outcome = await ctx.gateway.speak(deviceSerialOrName, text, "speak");
  return printOutcome(ctx.render, outcome, { deviceSerialOrName, text });
}

export async function announce(ctx: CommandContext, deviceSerialOrName: string, text: string) {
  const outcome = await ctx.gateway.speak(deviceSerialOrName, text, "announce");
  return printOutcome(ctx.render, outcome, { deviceSerialOrName, text });
}

export async function listAlarmsAndTimers({ gateway, render }: CommandContext) {
  const result = await gateway.listAlarmsAndTimers();
  render.print(
    result.map((n) => n.raw),
    (_data, line) => {
      for (const n of result) {
        line(
          `[${n.type}] ${n.id}  device=${n.deviceSerialNumber}  status=${n.status}  label=${n.label ?? "-"}`,
        );
      }
    },
  );
  return result;
}

// `value` is an epoch ms, or a duration in ms for Timer type.
export async function createAlarmOrTimer(
  ctx: CommandContext,
  deviceSerialOrName: string,
  type: string,
  label: string,
  value: number,
) {
  if (!Object.values(NotificationType).includes(type as NotificationType)) {
    throw new UsageError(`Unknown type "${type}". Use Alarm, Timer or Reminder.`);
  }
  const outcome = await ctx.gateway.createNotification({
    deviceSerialOrName,
    type: type as NotificationType,
    label,
    value,
  });
  return printOutcome(ctx.render, outcome, { deviceSerialOrName, type, label });
}

export async function deleteAlarmOrTimer(ctx: CommandContext, notificationId: string) {
  const outcome = await ctx.gateway.deleteNotification(notificationId);
  return printOutcome(ctx.render, outcome, { notificationId });
}
