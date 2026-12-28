import { normalizeCronSchedule } from "../../shared/routine-schedule.ts";
import { cleanRoutineTiming } from "../../shared/routine-timing.ts";
import { plainTimeZone } from "../../shared/plain-time-zone.ts";
import { plainWhen } from "../plain-time.ts";
import { routineAppActionInput } from "../routine-app-action-schema.ts";

import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import { WEEKDAYS, fullInputSchema } from "./agents-catalog.ts";
import type { Json } from "./agents-client.ts";
import { argumentNames } from "./agents-schema.ts";

export const TRIGGER_TOOL_NAMES: ReadonlySet<string> = new Set(["trigger_info", "trigger", "delete_trigger"]);

const LIST_ROUTE = "/api/internal/triggers";
const APP_ONLY = ["app", "event", "account"] as const;
const SAME_CONVERSATION_ONLY = "same_conversation applies only to when=webhook.";
const REQUEST_ROUTE = "/api/internal/trigger-requests";
const TAKES = () => ` trigger takes ${argumentNames(fullInputSchema("trigger"))}.`;
const SCHEDULE_ONLY = ["schedule", "timing", "result_mode"] as const;

function jsonRecord(value: unknown): value is Json {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const SHORT_WEEKDAYS = {
  mon: "monday",
  tue: "tuesday",
  tues: "tuesday",
  wed: "wednesday",
  thu: "thursday",
  thur: "thursday",
  thurs: "thursday",
  fri: "friday",
  sat: "saturday",
  sun: "sunday",
} as const satisfies Record<string, (typeof WEEKDAYS)[number]>;

const SUPPORTED_SCHEDULES =
  'Supported schedules: {"type":"once","at":"2026-09-01T09:00:00+05:30"} (future RFC3339 with explicit offset), ' +
  '{"type":"weekly","time":"09:00","weekdays":["monday","friday"]}, {"type":"daily","time":"09:00"} (the user timezone from trigger_info; optional timeZone), ' +
  '{"type":"interval","every_minutes":15,"weekdays":["monday","friday"],"window_start":"09:00","window_end":"17:00"} (every_minutes 5 to 1440; optional starts_at and ends_at), ' +
  'or {"type":"cron","expression":"0 9 1 * *","timeZone":"Asia/Kolkata"} (monthly at 09:00 on day 1; five fields, L for the last day, MON#2 for the second Monday, ' +
  'no seconds, year or @ macros, and an explicit IANA timezone).';

interface NormalizedSchedule {
  schedule?: Json;
  error?: string;
}

/** Models stringify nested objects, say "daily" or shorten weekday names; each has one obvious meaning. */
function normalizeScheduleInput(args: Json): NormalizedSchedule {
  let raw = args.schedule;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { error: `The schedule must be a JSON object, not text. ${SUPPORTED_SCHEDULES}` };
    }
  }
  if (!jsonRecord(raw)) return { error: `The schedule must be a JSON object. ${SUPPORTED_SCHEDULES}` };
  const type = typeof raw.type === "string" ? raw.type.trim().toLowerCase() : "";
  const fields = type === "once"
    ? ["type", "at"]
    : type === "weekly" || type === "daily"
      ? ["type", "time", "weekdays", "timeZone"]
      : type === "interval"
        ? ["type", "every_minutes", "everyMinutes", "starts_at", "anchorAt", "weekdays", "every_day", "window_start", "window_end", "window", "all_day", "ends_at", "endsAt", "never_ends", "timeZone"]
        : type === "cron"
          ? ["type", "expression", "timeZone"]
          : type === "limit_reset"
            ? ["type", "engine", "repeat"]
            : null;
  // Providers may send unused optional fields as null; any other unknown field refuses the call.
  const unsupported = fields && Object.keys(raw).find((key) => raw[key] != null && !fields.includes(key));
  if (unsupported) {
    const hint = type === "once" && unsupported === "timeZone"
      ? 'A once schedule takes no "timeZone": its zone is the offset inside "at", for example 2026-09-01T09:00:00+05:30.'
      : "Weekly and daily times use the user timezone from trigger_info; timeZone may be supplied.";
    return { error: `Unsupported ${type} schedule field "${unsupported}". ${hint} ${SUPPORTED_SCHEDULES}` };
  }
  if (type === "cron") {
    try {
      return { schedule: { ...normalizeCronSchedule({ type, expression: raw.expression, timeZone: raw.timeZone }) } };
    } catch (error) {
      return { error: `${error instanceof Error ? error.message : "Invalid cron schedule"}. ${SUPPORTED_SCHEDULES}` };
    }
  }
  if (type === "limit_reset") return limitResetSchedule(raw.engine, raw.repeat);
  if (type === "once") {
    if (typeof raw.at !== "string" || !raw.at.trim()) {
      return { error: `A once schedule needs "at": a future RFC3339 date-time with an explicit offset, for example 2026-09-01T09:00:00+05:30.` };
    }
    return { schedule: { type: "once", at: raw.at.trim() } };
  }
  if (type === "weekly" || type === "daily") {
    const time = typeof raw.time === "string" ? raw.time.trim() : "";
    if (!time) return { error: `A ${type} schedule needs "time" in 24-hour HH:MM, for example 09:00.` };
    let weekdays: string[];
    if (type === "daily") {
      weekdays = Array.isArray(raw.weekdays) && raw.weekdays.length ? raw.weekdays : [...WEEKDAYS];
    } else {
      if (!Array.isArray(raw.weekdays) || raw.weekdays.length === 0) {
        return { error: `A weekly schedule needs "weekdays", for example ["monday","friday"] — or use {"type":"daily"} to run every day.` };
      }
      weekdays = raw.weekdays;
    }
    const normalized: string[] = [];
    for (const day of weekdays) {
      const lower = String(day).trim().toLowerCase();
      const full = (WEEKDAYS as readonly string[]).includes(lower)
        ? lower
        : Object.hasOwn(SHORT_WEEKDAYS, lower)
          ? SHORT_WEEKDAYS[lower as keyof typeof SHORT_WEEKDAYS]
          : undefined;
      if (!full) return { error: `Unsupported weekday "${String(day)}". Use full names: ${WEEKDAYS.join(", ")}.` };
      if (!normalized.includes(full)) normalized.push(full);
    }
    return { schedule: { type: "weekly", time, weekdays: normalized, ...(raw.timeZone ? { timeZone: raw.timeZone } : {}) } };
  }
  if (type === "interval") {
    for (const flag of ["every_day", "all_day", "never_ends"]) {
      if (raw[flag] != null && typeof raw[flag] !== "boolean") {
        return { error: `"${flag}" must be true or false.` };
      }
    }
    if (raw.window != null && (!jsonRecord(raw.window)
      || Object.keys(raw.window).some((key) => key !== "start" && key !== "end")
      || typeof raw.window.start !== "string" || typeof raw.window.end !== "string")) {
      return { error: '"window" must contain "start" and "end" in HH:MM, for example {"start":"09:00","end":"17:00"}.' };
    }
    const rawMinutes = raw.every_minutes ?? raw.everyMinutes;
    const everyMinutes = Number(rawMinutes);
    if (!Number.isInteger(everyMinutes) || everyMinutes < 5 || everyMinutes > 1_440) {
      return { error: 'An interval schedule needs "every_minutes": a whole number from 5 to 1440.' };
    }
    const rawStart = raw.starts_at ?? raw.anchorAt;
    if (rawStart !== undefined && (typeof rawStart !== "string" || !rawStart.trim())) {
      return { error: '"starts_at" must be an RFC3339 date-time with an explicit timezone offset.' };
    }
    if (raw.every_day === true && Array.isArray(raw.weekdays) && raw.weekdays.length > 0) {
      return { error: 'Choose interval "weekdays" or "every_day", not both.' };
    }
    let intervalWeekdays: string[] | null | undefined;
    if (raw.every_day === true) {
      intervalWeekdays = null;
    } else if (raw.weekdays !== undefined) {
      if (!Array.isArray(raw.weekdays) || raw.weekdays.length === 0) {
        return { error: 'Interval "weekdays" must contain at least one full weekday name.' };
      }
      intervalWeekdays = [];
      for (const day of raw.weekdays) {
        const lower = String(day).trim().toLowerCase();
        const full = (WEEKDAYS as readonly string[]).includes(lower)
          ? lower
          : Object.hasOwn(SHORT_WEEKDAYS, lower)
            ? SHORT_WEEKDAYS[lower as keyof typeof SHORT_WEEKDAYS]
            : undefined;
        if (!full) return { error: `Unsupported weekday "${String(day)}". Use full names: ${WEEKDAYS.join(", ")}.` };
        if (!intervalWeekdays.includes(full)) intervalWeekdays.push(full);
      }
    }
    const rawWindow = jsonRecord(raw.window) ? raw.window : undefined;
    const windowStart = raw.window_start ?? rawWindow?.start;
    const windowEnd = raw.window_end ?? rawWindow?.end;
    if (raw.all_day === true && (windowStart !== undefined || windowEnd !== undefined)) {
      return { error: 'Choose window_start + window_end or "all_day", not both.' };
    }
    let window: Json | null | undefined;
    if (raw.all_day === true) {
      window = null;
    } else if (windowStart !== undefined || windowEnd !== undefined) {
      if (typeof windowStart !== "string" || !windowStart.trim() || typeof windowEnd !== "string" || !windowEnd.trim()) {
        return { error: 'An interval time window needs both "window_start" and "window_end" in 24-hour HH:MM.' };
      }
      window = { start: windowStart.trim(), end: windowEnd.trim() };
    }
    const rawEnd = raw.ends_at ?? raw.endsAt;
    if (raw.never_ends === true && rawEnd !== undefined) {
      return { error: 'Choose "ends_at" or "never_ends", not both.' };
    }
    let endsAt: string | null | undefined;
    if (raw.never_ends === true) endsAt = null;
    else if (rawEnd !== undefined) {
      if (typeof rawEnd !== "string" || !rawEnd.trim()) {
        return { error: '"ends_at" must be an RFC3339 date-time with an explicit timezone offset.' };
      }
      endsAt = rawEnd.trim();
    }
    return {
      schedule: {
        type: "interval",
        everyMinutes,
        ...(typeof rawStart === "string" ? { anchorAt: rawStart.trim() } : {}),
        ...(intervalWeekdays !== undefined ? { weekdays: intervalWeekdays } : {}),
        ...(window !== undefined ? { window } : {}),
        ...(endsAt !== undefined ? { endsAt } : {}),
        ...(raw.timeZone ? { timeZone: raw.timeZone } : {}),
      },
    };
  }
  if (type === "hourly" || type === "minutes") {
    return { error: `Use an interval schedule for every-N-minutes work. ${SUPPORTED_SCHEDULES}` };
  }
  return { error: `Unknown schedule type "${type || "(missing)"}". ${SUPPORTED_SCHEDULES}` };
}

/** No engine means the bot's own, which the harness knows. */
function limitResetSchedule(engine: unknown, repeat: unknown): NormalizedSchedule {
  if (engine != null && (typeof engine !== "string" || !engine.trim())) return { error: 'engine must be an engine id such as "claude" or "codex"; omit it for your own engine.' };
  if (repeat != null && repeat !== "once" && repeat !== "every_reset") return { error: 'repeat must be "once" or "every_reset".' };
  return { schedule: { type: "limit_reset", ...(typeof engine === "string" ? { engine: engine.trim() } : {}), repeat: repeat === "every_reset" ? "every_reset" : "once" } };
}

type RoutineAction = "update" | "pause" | "resume" | "retry" | "run_now" | "delete";

function routineAction(value: unknown): RoutineAction | null {
  return value === "update" || value === "pause" || value === "resume" || value === "retry" || value === "run_now" || value === "delete"
    ? value
    : null;
}

function routineFields(args: Json): { fields: Json; error?: string } {
  const fields: Json = {};
  if (args.app_action !== undefined) {
    const parsed = routineAppActionInput.safeParse(args.app_action);
    if (!parsed.success) return { fields, error: "app_action must name the reviewed WorkBuddy check-in action." };
    fields.appAction = parsed.data;
  }
  const retired = ["timeout_minutes", "timeoutMinutes", "clear_timeout", "continuity", "overlap", "run_on_startup", "runOnStartup", "attachments", "bot_id", "for_bot_id"].find(key => args[key] != null);
  if (retired) return { fields, error: `${retired} is no longer configurable. An automation belongs to its bot.` };
  if (args.timing !== undefined) {
    try { const timing = cleanRoutineTiming(args.timing); if (timing) fields.timing = timing; }
    catch (cause) { return { fields, error: cause instanceof Error ? cause.message : String(cause) }; }
  }
  if (args.result_mode !== undefined) {
    if (args.result_mode !== "chat" && args.result_mode !== "silent") return { fields, error: "result_mode must be chat or silent." };
    fields.resultMode = args.result_mode;
  }
  const destination = (value: unknown) => value === "box" ? "cloud" : value;
  if (args.run_on != null && args.runOn != null && destination(args.run_on) !== destination(args.runOn)) {
    return { fields, error: "Choose one run_on destination; run_on and runOn disagree." };
  }
  const runOn = destination(args.run_on ?? args.runOn);
  if (runOn != null && runOn !== "maus" && runOn !== "cloud") return { fields, error: "Choose the bot computer or its cloud computer." };
  if (typeof args.name === "string") fields.name = args.name.trim();
  if (typeof args.instructions === "string") fields.instructions = args.instructions.trim();
  if (args.schedule !== undefined && args.schedule !== null) {
    const normalized = normalizeScheduleInput(args);
    if (normalized.error) return { fields, error: normalized.error };
    fields.schedule = normalized.schedule;
  }
  if (runOn != null) fields.runOn = runOn;
  return { fields };
}



/** Fields accepted by schedule and webhook automations. */
function triggerFields(args: Json): { fields: Json; error?: string } {
  const { fields, error } = routineFields(args);
  if (error) return { fields, error };
  if (["filter", "event_config"].some((field) => args[field] != null)) return { fields, error: "Connected-app events have been removed. Use a schedule or webhook." };
  const eventTypes = args.webhook_event_types;
  if (eventTypes !== undefined && eventTypes !== null) {
    if (!Array.isArray(eventTypes) || eventTypes.some((value) => typeof value !== "string")) {
      return { fields, error: "webhook_event_types must be a list of event names." };
    }
    fields.eventTypes = eventTypes.map((value) => String(value).trim()).filter(Boolean);
  }
  const payloadFilter = args.webhook_payload_filter;
  if (payloadFilter === null) {
    fields.payloadFilter = null;
  } else if (payloadFilter !== undefined) {
    const entries = jsonRecord(payloadFilter) ? Object.entries(payloadFilter) : null;
    if (!entries || entries.some(([field, value]) => !field.trim() || field.length > 200
      || !(typeof value === "string" || typeof value === "number" || typeof value === "boolean") || String(value).length > 200)) {
      return { fields, error: 'webhook_payload_filter must be an object of field paths and the text each must have, e.g. {"action":"opened","pull_request.base.ref":"main"}.' };
    }
    if (entries.length > 10) return { fields, error: "webhook_payload_filter takes at most 10 fields." };
    fields.payloadFilter = Object.fromEntries(entries.map(([field, value]) => [field.trim(), String(value).trim()]));
  }
  if (args.same_conversation !== undefined && args.same_conversation !== null) {
    if (typeof args.same_conversation !== "boolean") return { fields, error: "same_conversation must be true or false." };
    fields.sameConversation = args.same_conversation;
  }
  return { fields };
}

function grantedBearer(address: unknown): Pick<ToolCallResult, "privateWebhookBearer"> {
  if (!jsonRecord(address) || typeof address.bearer !== "string" || !/^whsec_[A-Za-z0-9_-]{20,128}$/u.test(address.bearer)) return {};
  return { privateWebhookBearer: address.bearer };
}

/** A webhook's address as the bot reads it: what to paste, or why this turn does not get it. */
function addressText(r: Json): string {
  if (typeof r.addressRefused === "string") return `\n\nIts address: ${r.addressRefused}`;
  if (!jsonRecord(r.address)) return "";
  if (typeof r.address.unavailable === "string") return `\n\nIts address: ${r.address.unavailable}`;
  return `\n\nIts private address: ${JSON.stringify(r.address, null, 2)}`;
}

/** What the bot should say about a schedule it just set: what it assumed, with the time zone and the next run in words. */
function closingWords(r: Json, action: string): string {
  const zone = typeof r.timeZone === "string" ? r.timeZone : "";
  const plain = zone ? plainTimeZone(zone) : "";
  const next = typeof r.nextRunAt === "number" && zone ? `${plainWhen(r.nextRunAt, zone)} ${plain}` : "";
  if (next && action === "create") {
    return `In a sentence or two of plain words, tell the person what you set up and what you assumed: when it runs, saying the time zone as "${plain}", never as a zone id; where configured results will appear, or that this task runs silently; what each run covers; and that the first run is ${next}.`;
  }
  if (next && (action === "update" || action === "resume")) return `Tell the person in one plain sentence what changed, saying the time zone as "${plain}", and that the next run is ${next}.`;
  return "Tell the person in one sentence what will happen.";
}

function appliedText(r: Json, done: string, action: string): ToolCallResult {
  const summary = typeof r.summary === "string" && r.summary.trim() ? `\n\n${r.summary.trim()}` : "";
  const detail = typeof r.detail === "string" && r.detail.trim() ? `\n\n${r.detail.trim()}` : "";
  const id = typeof r.resultId === "string" ? r.resultId : jsonRecord(r.result) && typeof r.result.resultId === "string" ? r.result.resultId : "";
  const attention = r.settlementPending && typeof r.message === "string" ? `\n\nNeeds attention: ${r.message}`
    : jsonRecord(r.result) && typeof r.result.message === "string" ? `\n\nNeeds attention: ${r.result.message}` : "";
  return {
    ...grantedBearer(r.address),
    text: `${done}${id ? ` (trigger id ${id})` : ""}. It applied at once; the person sees it right here in the chat, with Pause, Edit and Undo.${summary}${detail}${attention}${addressText(r)}\n\nDo not ask for confirmation. ${closingWords(r, action)}`,
  };
}

async function request(body: Json, context: ToolCallContext, done: string): Promise<ToolCallResult> {
  const { ok, status, body: r } = await context.client.apiResponse(REQUEST_ROUTE, {
    method: "POST",
    body: JSON.stringify({ fromBotId: context.botId, fromThreadId: context.threadId, ...body }),
  });
  if (r.state === "unchanged") return { text: "Already matches the requested settings. Nothing changed. Do not submit again." };
  if (r.state === "unknown") return { text: "Outcome unknown. Check the saved routines. Do not retry or claim success.", isError: true };
  if (!ok) {
    const error = typeof r.error === "string" ? r.error : `HTTP ${status}`;
    return { text: `The trigger change did not apply: ${error}\n\nDo not claim it was applied. Fix what the error says, or tell the person plainly what is missing.`, isError: true };
  }
  if (r.state === "denied") return { text: "The person cancelled the proposed changes. Nothing was saved. Do not resubmit." };
  if (Array.isArray(r.outcomes)) return { text: "Routine results after review. Report each outcome; do not retry, infer success, or claim a scheduled run has happened.\n" + JSON.stringify(r.outcomes) };
  if (r.state === "confirmed") return { text: "The person confirmed this routine. Saved trigger " + String(r.resultId) + ". Report the saved arrangement only, not an actual run. " + String(r.summary ?? "") + "\n" + closingWords(r, String(body.action ?? "")) };
  if (r.state === "confirmation-required") return { text: `Waiting for confirmation. Nothing has changed. Do not resubmit.\n${String(r.detail ?? r.summary ?? "")}` };
  if (body.action === "retry") return { text: "Retry queued. Do not run the steps separately or claim completion." };
  return appliedText(r, done, String(body.action ?? ""));
}

/** Everything a trigger call may carry beyond the fields it sets. */
const CALL_KEYS = new Set(["action", "trigger_id", "for_bot_id"]);
const CREATE_ONLY = ["when", "app", "event", "account", "engine", "repeat"] as const;

export async function callTriggerTool(name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  if (name === "trigger" && args.action === "batch") {
    if (!Array.isArray(args.items) || args.items.length < 2 || args.items.length > 8 || Object.keys(args).some(key => key !== "action" && key !== "items"))
      return { text: "Use action=batch with 2 to 8 schedule items only.", isError: true };
    const items: Json[] = [];
    for (const item of args.items) {
      if (!jsonRecord(item) || item.for_bot_id != null || item.items != null ||
        !(item.action === "create" && item.when === "schedule" || item.action === "update"))
        return { text: "Only your own schedule creates and updates can be grouped.", isError: true };
      const checked = await changeTrigger("trigger", item, context, async body => { items.push(body); return { text: "" }; });
      if (checked.isError) return checked;
    }
    return request({ action: "batch", items }, context, "Saved related schedules");
  }
  if (args.items != null) return { text: "items requires action=batch.", isError: true };
  return changeTrigger(name, args, context, request);
}

async function changeTrigger(name: string, args: Json, context: ToolCallContext, submit: typeof request): Promise<ToolCallResult> {
  if (args.initial_state_json != null && (args.action !== "create" || args.when !== "schedule" || typeof args.initial_state_json !== "string")) {
    return { text: "initial_state_json requires a new scheduled task and a JSON string.", isError: true };
  }
  const forBotId = typeof args.for_bot_id === "string" && args.for_bot_id.trim() ? args.for_bot_id.trim() : undefined;
  if (name === "trigger_info") {
    if (args.action !== undefined && args.action !== null && args.action !== "list") return { text: "trigger_info action is list.", isError: true };
    return listTriggers(args, forBotId, context);
  }
  if (name === "trigger" && args.action === "create") {
    if (args.trigger_id !== undefined && args.trigger_id !== null) return { text: "trigger_id is for a trigger that exists; leave it out to create one.", isError: true };
    return createTrigger(args, forBotId, context, submit);
  }
  const triggerId = typeof args.trigger_id === "string" ? args.trigger_id.trim() : "";
  // Deleting is its own tool, so an engine's remembered allow for trigger never covers it.
  if (name === "trigger" && args.action === "delete") return { text: "trigger does not delete: call delete_trigger with the trigger_id.", isError: true };
  const action = name === "delete_trigger" ? "delete" : routineAction(args.action);
  if (action === "run_now") return { text: "Immediate automation runs are no longer available.", isError: true };
  if (!action) return { text: `trigger needs action: create, or update, pause or resume with a trigger_id from trigger_info.${name === "trigger" ? TAKES() : ""}`, isError: true };
  if (!triggerId) return { text: `${name === "delete_trigger" ? "delete_trigger" : `trigger action=${action}`} needs the trigger_id from trigger_info.`, isError: true };
  const createOnly = CREATE_ONLY.find((key) => args[key] !== undefined && args[key] !== null);
  if (createOnly) return { text: `${createOnly} applies only to action=create.`, isError: true };
  const { fields, error } = triggerFields(Object.fromEntries(Object.entries(args).filter(([key]) => !CALL_KEYS.has(key))));
  if (error) return { text: error, isError: true };
  const body: Json = { action, triggerId, ...(forBotId ? { forBotId } : {}) };
  if (action === "update") {
    if (!Object.keys(fields).length) return { text: `The update action needs at least one supported field to change.${TAKES()}`, isError: true };
    body.changes = fields;
  } else if (Object.keys(fields).length) {
    return { text: name === "delete_trigger" ? "delete_trigger takes only trigger_id and for_bot_id." : `The ${action} action changes no fields; send them with action=update.`, isError: true };
  }
  const done = `Applied ${action} to trigger ${triggerId}`;
  return submit(body, context, done);
}

async function listTriggers(args: Json, forBotId: string | undefined, context: ToolCallContext): Promise<ToolCallResult> {
  const query = new URLSearchParams({ fromBotId: context.botId, fromThreadId: context.threadId });
  if (typeof args.trigger_id === "string" && args.trigger_id.trim()) query.set("triggerId", args.trigger_id.trim());
  if (args.include_address === true) {
    if (!query.has("triggerId")) return { text: "include_address needs trigger_id: the webhook automation whose address you want, from trigger_info.", isError: true };
    query.set("includeAddress", "1");
  }
  if (forBotId) query.set("forBotId", forBotId);
  const r = await context.client.api(`${LIST_ROUTE}?${query.toString()}`);
  const now = typeof r.now === "string" ? r.now : new Date().toISOString();
  const timeZone = typeof r.timeZone === "string" && r.timeZone ? r.timeZone : "local computer timezone";
  const clock = `current time: ${now}; timezone: ${timeZone}`;
  if (typeof r.error === "string") {
    // A trigger id that is not this bot's is an answer the bot can pass on; a failed call ends the turn.
    if (r.missing === true) return { text: `${r.error} (${clock})` };
    return { text: `${r.error} (${clock})`, isError: true };
  }
  if (r.trigger) return { ...grantedBearer(r.address ?? (jsonRecord(r.trigger) ? r.trigger.address : undefined)), text: `Trigger (${clock}):\n${JSON.stringify(r.trigger, null, 2)}${r.address ? `\nPrivate address: ${JSON.stringify(r.address)}` : ""}${r.addressRefused ? `\n${String(r.addressRefused)}` : ""}` };
  const triggers = Array.isArray(r.triggers) ? r.triggers : [];
  const progress = forBotId ? "" : " For recurring checks, pass a known non-secret baseline in initial_state_json (JSON object up to 32 KiB) only when creating a local schedule. Instruct runs to use routine_state_read then routine_state_update after a complete check. With no baseline, initialize on first success. Explain storage and requested outputs. Never create tracking files or edit the role.";
  if (!triggers.length) return { text: `This bot has no triggers. Current time: ${now}. Timezone: ${timeZone}.${progress}` };
  return { text: `This bot's triggers (${clock}):${progress}\n${JSON.stringify(triggers, null, 2)}` };
}

async function createTrigger(args: Json, forBotId: string | undefined, context: ToolCallContext, submit: typeof request): Promise<ToolCallResult> {
  const when = args.when;
  if (args.app_action !== undefined && when !== "schedule") return { text: "app_action is available only for a schedule on this computer.", isError: true };
  if (when !== "schedule" && when !== "webhook" && when !== "app_event" && when !== "limit_reset") return { text: `trigger action=create needs when: "schedule", "webhook" or "limit_reset".${TAKES()}`, isError: true };
  if (when !== "limit_reset") {
    const limitOnly = ["engine", "repeat"].find((key) => args[key] !== undefined && args[key] !== null);
    if (limitOnly) return { text: `${limitOnly} applies only to when=limit_reset.`, isError: true };
  }
  const { fields, error } = triggerFields(args);
  if (error) return { text: error, isError: true };
  if (!fields.name || !fields.instructions) return { text: `trigger action=create needs name and instructions.${TAKES()}`, isError: true };
  if (when !== "app_event") {
    const appOnly = [...APP_ONLY, "filter", "event_config"].find((key) => args[key] !== undefined && args[key] !== null);
    if (appOnly) return { text: `${appOnly} applies only to when=app_event.`, isError: true };
  }
  if (fields.sameConversation !== undefined && when === "limit_reset") return { text: SAME_CONVERSATION_ONLY, isError: true };
  if (when === "app_event") return { text: "Connected-app events have been removed. Use a schedule or webhook.", isError: true };
  if (when === "limit_reset") {
    const misplaced = ["schedule", "webhook_event_types", "webhook_payload_filter", "run_on_startup", "runOnStartup"].find((key) => args[key] !== undefined && args[key] !== null);
    if (misplaced) return { text: `A limit-reset trigger runs when the engine's limit resets, so it takes no ${misplaced}.`, isError: true };
    const timing = limitResetSchedule(args.engine, args.repeat);
    if (timing.error) return { text: timing.error, isError: true };
    const { eventTypes: _unused, payloadFilter: _unusedFilter, ...routine } = fields;
    return submit({ action: "create", kind: "schedule", routine: { ...routine, schedule: timing.schedule }, ...(forBotId ? { forBotId } : {}) }, context,
      `Created the trigger “${String(fields.name)}” for when the limit resets`);
  }
  const label = `the ${when === "webhook" ? "webhook" : "schedule"} trigger “${String(fields.name)}”`;
  if (when === "schedule") {
    if (fields.sameConversation !== undefined) return { text: "Scheduled runs start independently; describe any history lookup in the instructions.", isError: true };
    if (!fields.schedule) return { text: `A schedule trigger needs schedule. ${SUPPORTED_SCHEDULES}`, isError: true };
    if (fields.eventTypes) return { text: "webhook_event_types applies only to when=webhook.", isError: true };
    if (fields.payloadFilter) return { text: "webhook_payload_filter applies only to when=webhook.", isError: true };
    const { eventTypes: _unused, payloadFilter: _unusedFilter, ...routine } = fields;
    const initial = args.initial_state_json == null ? {} : { initialStateJson: args.initial_state_json };
    return submit({ action: "create", kind: "schedule", routine: { ...routine, ...initial }, ...(forBotId ? { forBotId } : {}) }, context, `Created ${label}`);
  }
  const misplaced = SCHEDULE_ONLY.find((key) => args[key] !== undefined && args[key] !== null);
  if (misplaced) return { text: `A webhook trigger fires when its link is called, so it takes no ${misplaced}.`, isError: true };
  const webhook = { name: fields.name, instructions: fields.instructions, ...(fields.runOn ? { runOn: fields.runOn } : {}), ...(fields.eventTypes ? { eventTypes: fields.eventTypes } : {}),
    ...(fields.payloadFilter ? { payloadFilter: fields.payloadFilter } : {}),
    ...(fields.sameConversation !== undefined ? { sameConversation: fields.sameConversation } : {}) };
  return submit({ action: "create", kind: "webhook", webhook, ...(forBotId ? { forBotId } : {}) }, context, `Created ${label}`);
}
