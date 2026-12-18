// The shapes a routine request takes: the tool input a bot sends, and the normalized operation a card stores.
import { z } from "zod";
import { routineAppActionInput, routineAppActionTarget } from "./routine-app-action-schema.ts";

import { normalizeCronSchedule } from "../shared/routine-schedule.ts";
import type { JsonValue } from "./schema.ts";

export const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const ROUTINE_ID = /^[A-Za-z0-9_-]{1,128}$/;
export const MAX_DATE_MS = 8_640_000_000_000_000;
export const ENGINE_ID = /^[\w.:-]{1,128}$/;

export function intervalWindowMinutes(window: { start: string; end: string }): number {
  const [startHour, startMinute] = window.start.split(":").map(Number);
  const [endHour, endMinute] = window.end.split(":").map(Number);
  return endHour * 60 + endMinute - (startHour * 60 + startMinute);
}

export const jsonObjectSchema = z.record(z.string(), z.custom<JsonValue>());
const timingSchema = z.discriminatedUnion("type", [z.object({ type: z.literal("exact") }).strict(), z.object({ type: z.literal("flexible"), earlyMinutes: z.number().int().min(0).max(1440), lateMinutes: z.number().int().min(0).max(1440) }).strict()]);
export const toolIntervalWindowSchema = z.object({
  start: z.string().max(5),
  end: z.string().max(5),
}).strict();

export const routineToolScheduleSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("cron"), expression: z.string().max(256), timeZone: z.string().max(128) }).strict(),
  z.object({ type: z.literal("limit_reset"), engine: z.string().max(128).optional(), repeat: z.enum(["once", "every_reset"]).optional() }).strict(),
  z.object({ type: z.literal("once"), at: z.string().max(64) }).strict(),
  z.object({
    type: z.literal("weekly"),
    timeZone: z.string().max(128).optional(),
    time: z.string().max(5),
    weekdays: z.array(z.string().max(9)).min(1).max(7),
  }).strict(),
  z.object({
    type: z.literal("interval"),
    timeZone: z.string().max(128).optional(),
    everyMinutes: z.number(),
    anchorAt: z.string().max(64).optional(),
    weekdays: z.array(z.string().max(9)).min(1).max(7).nullable().optional(),
    window: toolIntervalWindowSchema.nullable().optional(),
    endsAt: z.string().max(64).nullable().optional(),
  }).strict(),
]);

export const routineToolDefinitionSchema = z.object({
  initialStateJson: z.string().max(32_768).optional(),
  appAction: routineAppActionInput.optional(),
  name: z.string().max(80),
  instructions: z.string().max(20_000),
  schedule: routineToolScheduleSchema,
  timing: timingSchema.optional(),
  resultMode: z.enum(["chat", "silent"]).optional(),
  runOn: z.enum(["maus", "cloud"]).optional(),
  durationMinutes: z.number().optional(),
  timeoutMinutes: z.number().nullable().optional(),
  continuity: z.boolean().optional(),
  sameConversation: z.boolean().optional(),
  overlap: z.enum(["skip", "queue"]).optional(),
  runOnStartup: z.boolean().optional(),
}).strict();

export const routineToolChangesSchema = routineToolDefinitionSchema
  .omit({ timeoutMinutes: true, initialStateJson: true })
  .partial()
  .extend({ timeoutMinutes: z.number().nullable().optional() })
  .strict()
  .refine(
  (changes) => Object.values(changes).some((value) => value !== undefined),
  "Choose at least one routine field to update",
);

/** Authorized by the harness route (existence + same section) before it gets here, and again at confirm time. */
export const targetBotSchema = z.object({
  botId: z.string().min(1).max(128),
  name: z.string().min(1).max(80),
}).strict();
export const routineProposalSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), routine: routineToolDefinitionSchema, forBot: targetBotSchema.optional() }).strict(),
  z.object({ action: z.literal("update"), routineId: z.string().max(128), changes: routineToolChangesSchema, forBot: targetBotSchema.optional() }).strict(),
  z.object({ action: z.literal("pause"), routineId: z.string().max(128), forBot: targetBotSchema.optional() }).strict(),
  z.object({ action: z.literal("resume"), routineId: z.string().max(128), forBot: targetBotSchema.optional() }).strict(),
  z.object({ action: z.literal("run_now"), routineId: z.string().max(128), forBot: targetBotSchema.optional() }).strict(),
  z.object({ action: z.literal("delete"), routineId: z.string().max(128), forBot: targetBotSchema.optional() }).strict(),
]);

export const storedWeekdaysSchema = z.array(z.number().int().min(0).max(6)).min(1).max(7).refine(
  (weekdays) => new Set(weekdays).size === weekdays.length,
  "Stored routine weekdays must be unique",
);
export const storedIntervalWindowSchema = z.object({
  start: z.string().regex(TIME),
  end: z.string().regex(TIME),
}).strict().refine(
  ({ start, end }) => start < end,
  "Stored interval window must end later on the same day",
);
export const storedCronScheduleSchema = z.object({
  type: z.literal("cron"), expression: z.string().max(256), timeZone: z.string().max(128),
}).strict().superRefine((schedule, context) => {
  try {
    normalizeCronSchedule(schedule);
  } catch (error) {
    context.addIssue({ code: "custom", message: error instanceof Error ? error.message : "Invalid stored cron schedule" });
  }
});
export const storedScheduleSchema = z.discriminatedUnion("type", [
  storedCronScheduleSchema,
  z.object({ type: z.literal("limit_reset"), engine: z.string().regex(ENGINE_ID), repeat: z.enum(["once", "every_reset"]) }).strict(),
  z.object({ type: z.literal("once"), at: z.number().int().nonnegative() }).strict(),
  z.object({
    type: z.literal("daily"),
    timeZone: z.string().max(128).optional(),
    time: z.string().regex(TIME),
    weekdays: storedWeekdaysSchema,
  }).strict(),
  z.object({
    type: z.literal("interval"),
    timeZone: z.string().max(128).optional(),
    everyMinutes: z.number().int().min(5).max(1_440),
    anchorAt: z.number().int().nonnegative().max(MAX_DATE_MS).optional(),
    weekdays: storedWeekdaysSchema.optional(),
    window: storedIntervalWindowSchema.optional(),
    endsAt: z.number().int().nonnegative().max(MAX_DATE_MS).optional(),
  }).strict(),
]).superRefine((schedule, context) => {
  if (schedule.type !== "interval") return;
  if (schedule.window && intervalWindowMinutes(schedule.window) < schedule.everyMinutes) {
    context.addIssue({
      code: "custom",
      message: "Stored interval window must be at least as long as the cadence",
      path: ["window"],
    });
  }
  if (schedule.endsAt !== undefined && schedule.anchorAt !== undefined && schedule.endsAt < schedule.anchorAt) {
    context.addIssue({
      code: "custom",
      message: "Stored interval end must not be before its anchor",
      path: ["endsAt"],
    });
  }
});
export const storedScheduleChangesSchema = z.discriminatedUnion("type", [
  storedCronScheduleSchema,
  z.object({ type: z.literal("limit_reset"), engine: z.string().regex(ENGINE_ID), repeat: z.enum(["once", "every_reset"]) }).strict(),
  z.object({ type: z.literal("once"), at: z.number().int().nonnegative() }).strict(),
  z.object({
    type: z.literal("daily"),
    timeZone: z.string().max(128).optional(),
    time: z.string().regex(TIME),
    weekdays: storedWeekdaysSchema,
  }).strict(),
  z.object({
    type: z.literal("interval"),
    timeZone: z.string().max(128).optional(),
    everyMinutes: z.number().int().min(5).max(1_440),
    anchorAt: z.number().int().nonnegative().max(MAX_DATE_MS).optional(),
    weekdays: storedWeekdaysSchema.nullable().optional(),
    window: storedIntervalWindowSchema.nullable().optional(),
    endsAt: z.number().int().nonnegative().max(MAX_DATE_MS).nullable().optional(),
  }).strict(),
]).superRefine((schedule, context) => {
  if (schedule.type !== "interval") return;
  if (schedule.window && intervalWindowMinutes(schedule.window) < schedule.everyMinutes) {
    context.addIssue({
      code: "custom",
      message: "Stored interval window must be at least as long as the cadence",
      path: ["window"],
    });
  }
  if (
    schedule.endsAt !== undefined &&
    schedule.endsAt !== null &&
    schedule.anchorAt !== undefined &&
    schedule.endsAt < schedule.anchorAt
  ) {
    context.addIssue({
      code: "custom",
      message: "Stored interval end must not be before its anchor",
      path: ["endsAt"],
    });
  }
});
export const storedDefinitionSchema = z.object({
  initialStateJson: z.string().max(32_768).optional(),
  appAction: routineAppActionTarget.optional(),
  name: z.string().trim().min(1).max(80),
  instructions: z.string().trim().min(1).max(20_000),
  schedule: storedScheduleSchema,
  timing: timingSchema.optional(),
  resultMode: z.enum(["chat", "silent"]).optional(),
  runOn: z.enum(["maus", "cloud"]),
  durationMinutes: z.number().int().min(5).max(240),
  timeoutMinutes: z.number().int().min(5).max(1_440).optional(),
  continuity: z.boolean().optional(),
  sameConversation: z.boolean().optional(),
  overlap: z.enum(["skip", "queue"]).optional(),
  runOnStartup: z.boolean().optional(),
}).strict();
export const storedChangesSchema = storedDefinitionSchema
  .omit({ schedule: true, timeoutMinutes: true, initialStateJson: true })
  .partial()
  .extend({
    schedule: storedScheduleChangesSchema.optional(),
    timeoutMinutes: z.number().int().min(5).max(1_440).nullable().optional(),
  })
  .strict()
  .refine(
  (changes) => Object.values(changes).some((value) => value !== undefined),
  "Stored routine update must change at least one field",
);
export const storedManageBase = {
  routineId: z.string().regex(ROUTINE_ID),
  expectedUpdatedAt: z.number().int().nonnegative(),
  forBot: targetBotSchema.optional(),
};
export const storedOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), routine: storedDefinitionSchema, forBot: targetBotSchema.optional() }).strict(),
  z.object({ action: z.literal("update"), ...storedManageBase, changes: storedChangesSchema }).strict(),
  z.object({ action: z.literal("pause"), ...storedManageBase }).strict(),
  z.object({ action: z.literal("resume"), ...storedManageBase }).strict(),
  z.object({ action: z.literal("run_now"), ...storedManageBase }).strict(),
  z.object({ action: z.literal("delete"), ...storedManageBase }).strict(),
]);
export const storedSnapshotSchema = storedDefinitionSchema.extend({
  enabled: z.boolean(),
  target: z.literal("room-goal").optional(),
  groupId: z.string().min(1).max(128).optional(),
  resultsThreadId: z.string().min(1).max(128).optional(),
}).strict();
export const storedUndoSchema = z.object({
  name: z.string().max(200),
  schedule: storedScheduleSchema.optional(),
  appliedUpdatedAt: z.number().int().nonnegative().optional(),
  before: storedSnapshotSchema.optional(),
  ownersBefore: z.boolean().optional(),
}).strict();
export const routineRequestCardDataSchema = z.object({
  version: z.literal(1),
  reviewRequired: z.literal(true).optional(),
  reviewDetails: z.string().optional(),
  storageNotice: z.string().max(512).optional(),
  requestId: z.string().min(1).max(128),
  botId: z.string().min(1).max(128),
  threadId: z.string().min(1).max(128),
  createdAt: z.number().int().nonnegative(),
  operation: storedOperationSchema,
  appliedAt: z.number().int().nonnegative().optional(),
  resultId: z.string().min(1).max(128).optional(),
  undo: storedUndoSchema.optional(),
}).strict();

export type RoutineToolScheduleInput = z.infer<typeof routineToolScheduleSchema>;
export type RoutineToolDefinitionInput = z.infer<typeof routineToolDefinitionSchema>;
export type RoutineToolChangesInput = z.infer<typeof routineToolChangesSchema>;
export type RoutineProposalInput = z.input<typeof routineProposalSchema>;
export type ParsedRoutineProposal = z.output<typeof routineProposalSchema>;

export class RoutineRequestError extends Error {
  readonly status: number;
  readonly terminal: boolean;

  constructor(message: string, status = 400, options?: { terminal?: boolean }) {
    super(message);
    this.name = "RoutineRequestError";
    this.status = status;
    this.terminal = options?.terminal === true;
  }
}

const RFC3339_WITH_OFFSET =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-](\d{2}):(\d{2}))$/i;

export function rfc3339Instant(value: string, offsetMessage: string): number {
  const parts = RFC3339_WITH_OFFSET.exec(value);
  if (!parts) throw new RoutineRequestError(offsetMessage);
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const hour = Number(parts[4]);
  const minute = Number(parts[5]);
  const second = Number(parts[6]);
  const offsetHour = Number(parts[7] ?? 0);
  const offsetMinute = Number(parts[8] ?? 0);
  const daysInMonth = month >= 1 && month <= 12
    ? new Date(Date.UTC(year, month, 0)).getUTCDate()
    : 0;
  if (
    day < 1 ||
    day > daysInMonth ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offsetHour > 23 ||
    offsetMinute > 59
  ) {
    throw new RoutineRequestError("Choose a valid RFC3339 date and time");
  }
  const at = Date.parse(value);
  if (!Number.isFinite(at)) throw new RoutineRequestError("Choose a valid RFC3339 date and time");
  return at;
}
