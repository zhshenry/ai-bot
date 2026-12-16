import type { RoutineRequestOperation, RoutineRequestDefinition, RoutineRequestSchedule } from "../shared/routine-request.ts";
import type { LimitResetEngines } from "./routine-requests.ts";
import { intervalHasRestrictions } from "./routines.ts";
import { serverLine } from "./server-lines.ts";
import { nextCronRuns } from "../shared/routine-schedule.ts";
import { defaultRoutineTiming } from "../shared/routine-timing.ts";
import { redactSecretsInText } from "./redact.ts";
import { consequenceLine } from "./routine-request-consequence.ts";
import { formatInstant, routineCronText } from "./routine-cron-text.ts";
import { plainClock, plainTimeZone, plainWeekdays } from "../shared/plain-time-zone.ts";

const ACTION_COPY = {
  create: { title: "Schedule", detail: "Create routine" },
  update: { title: "Update", detail: "Update routine" },
  pause: { title: "Pause", detail: "Pause routine" },
  resume: { title: "Resume", detail: "Resume routine" },
  run_now: { title: "Run now", detail: "Run routine now" },
  delete: { title: "Delete", detail: "Delete routine" },
} as const satisfies Record<RoutineRequestOperation["action"], { title: string; detail: string }>;

interface RoutineCardCopy {
  title: string;
  summary: string;
  detail: string;
  nextRunAt: number | null;
  tool: "schedule_routine" | "manage_routine";
}

export function scheduleText(schedule: RoutineRequestSchedule, timeZone: string, engines?: LimitResetEngines, language?: string): string {
  if (schedule.type === "cron") return `${routineCronText(schedule, language)} · Cron: ${schedule.expression}`;
  if (schedule.type === "limit_reset") {
    const name = engines?.name(schedule.engine) ?? schedule.engine;
    return schedule.repeat === "every_reset" ? `Each time ${name}'s usage limit resets` : `When ${name}'s usage limit resets`;
  }
  const zone = plainTimeZone(timeZone);
  if (schedule.type === "once") return `${formatInstant(schedule.at, timeZone)} ${zone}`;
  if (schedule.type === "interval") {
    const restricted = intervalHasRestrictions(schedule);
    const cadence = schedule.anchorAt === undefined
      ? restricted
        ? `Every ${schedule.everyMinutes} minutes, cadence starting at confirmation; first run is the next allowed time`
        : `Every ${schedule.everyMinutes} minutes, starting one interval after confirmation`
      : `Every ${schedule.everyMinutes} minutes, anchored at ${formatInstant(schedule.anchorAt, timeZone)} ${zone}`;
    const restrictions = [
      schedule.weekdays?.length
        ? `on ${plainWeekdays(schedule.weekdays)} (${zone})`
        : null,
      schedule.window ? `during ${plainClock(schedule.window.start)}–${plainClock(schedule.window.end)} ${zone}` : null,
      schedule.endsAt !== undefined ? `until ${formatInstant(schedule.endsAt, timeZone)} ${zone}` : null,
    ].filter((part): part is string => part !== null);
    return restrictions.length ? `${cadence} · ${restrictions.join(" · ")}` : cadence;
  }
  return `${plainWeekdays(schedule.weekdays)} at ${plainClock(schedule.time)} ${zone}`;
}

export function cardCopy(
  operation: RoutineRequestOperation,
  definition: RoutineRequestDefinition | null,
  nextRunAt: number | null,
  remainsPaused: boolean,
  timeZone: string,
  now: number,
  engines?: LimitResetEngines,
  language?: string,
): RoutineCardCopy {
  const actionCopy = ACTION_COPY[operation.action];
  const actionLabel = actionCopy.title;
  const name = redactSecretsInText(definition?.name ?? "routine");
  const forBot = operation.forBot;
  const forSuffix = forBot ? ` for @${redactSecretsInText(forBot.name)}` : "";
  const title = `${actionLabel} “${name}”${forSuffix}?`;
  if (!definition) {
    return {
      title,
      summary: title,
      detail: `Action: ${actionCopy.detail}\nName: ${name}`,
      nextRunAt: null,
      tool: "manage_routine",
    };
  }
  const scheduleTimeZone = definition.schedule.type === "cron" ? definition.schedule.timeZone : timeZone;
  const when = operation.action === "run_now" ? "Now" : scheduleText(definition.schedule, timeZone, engines, language);
  const destination = definition.runOn === "cloud" ? "Bot’s current model on its cloud desktop" : "Bot’s current model, where it usually works";
  const deferredInterval = definition.schedule.type === "interval" && definition.schedule.anchorAt === undefined;
  const deferredRestrictedInterval = deferredInterval &&
    definition.schedule.type === "interval" &&
    intervalHasRestrictions(definition.schedule);
  const nextDescription = remainsPaused
    ? "None — this routine remains paused"
    : deferredInterval
      ? deferredRestrictedInterval
        ? `Next allowed time after confirmation (${plainTimeZone(timeZone)})`
        : "One interval after confirmation"
      : nextRunAt !== null
        ? formatInstant(nextRunAt, scheduleTimeZone)
        : operation.action === "pause"
          ? "None — this routine will be paused"
          : operation.action === "delete"
            ? "None — this routine will be deleted"
            : definition.schedule.type === "limit_reset" ? "When that limit resets (the time is not known yet)" : "None";
  const status = remainsPaused ? " · Remains paused" : "";
  // Credential-shaped values never travel back through the bot's MCP response or into the transcript.
  const visibleInstructions = redactSecretsInText(definition.instructions);
  const timing = definition.timing ?? (operation.action === "create" ? defaultRoutineTiming(definition.schedule.type === "once" || definition.schedule.type === "limit_reset") : { type: "exact" as const });
  const timingText = timing.type === "exact" ? serverLine(language, "server.routines.card.exact") : serverLine(language, "server.routines.card.flexible", { early: timing.earlyMinutes, late: timing.lateMinutes });
  const resultsText = serverLine(language, definition.resultMode === "silent" ? "server.routines.card.resultsSilent" : "server.routines.card.resultsChat");
  if (definition.appAction) {
    const app = serverLine(language, definition.appAction.connectionId === "qoder-cn-desktop" ? "server.appActions.qoder" : definition.appAction.connectionId === "trae-cn-desktop" ? "server.appActions.trae" : "server.appActions.workbuddy");
    const grant = serverLine(language, definition.appAction.kind === "bot-checkin" ? "server.appActions.botGrant" : "server.appActions.grant", { app, account: definition.appAction.accountName ?? app });
    return { title, summary: `${name} · ${when} · ${grant}`, detail: [grant, `Schedule: ${when}`, `Next run: ${nextDescription}`, timingText, resultsText].join("\n"), nextRunAt, tool: operation.action === "create" ? "schedule_routine" : "manage_routine" };
  }
  return {
    title,
    summary: `${actionLabel} “${name}”${forSuffix} · ${when} · ${destination} · ${timingText} · ${resultsText}${status}`,
    detail: [
      `Action: ${actionCopy.detail}`,
      `Name: ${name}`,
      ...(forBot ? [`For: @${redactSecretsInText(forBot.name)} — each run uses that bot's AI and permissions`] : []),
      `Schedule: ${when}`,
      `Next run: ${nextDescription}`,
      ...(definition.schedule.type === "cron" && nextRunAt !== null && operation.action !== "run_now"
        ? [`Next 3 runs (${plainTimeZone(scheduleTimeZone)}): ${nextCronRuns(definition.schedule, now, 3).map((at) => formatInstant(at, scheduleTimeZone)).join(" · ")}`]
        : []),
      `Runs on: ${destination}`,
      timingText,
      resultsText,
      ...(definition.timeoutMinutes === undefined ? [] : [`Run limit: ${definition.timeoutMinutes} minutes`]),
      ...(definition.sameConversation || definition.continuity ? [`Continuity: ${definition.sameConversation ? serverLine(language, "server.routines.card.conversationKept") : "Carries the previous run's report into the next run"}`] : []),
      ...(definition.overlap === "queue" ? ["While busy: Queue one scheduled run; skip further occurrences until it starts"] : []),
      ...(operation.action === "update" && operation.changes.overlap === "skip" ? ["While busy: Skip overlapping scheduled occurrences"] : []),
      ...(definition.runOnStartup || (operation.action === "update" && operation.changes.runOnStartup !== undefined)
        ? [`On startup: ${definition.runOnStartup ? serverLine(language, "server.routines.card.runOnStartup") : "Runs only on its schedule"}`]
        : []),
      ...(operation.action === "create" || operation.action === "update"
        ? [consequenceLine(definition.schedule, Boolean(definition.continuity), Boolean(definition.sameConversation), language)]
        : []),
      "",
      "Instructions:",
      visibleInstructions,
    ].join("\n"),
    nextRunAt,
    tool: operation.action === "create" ? "schedule_routine" : "manage_routine",
  };
}
