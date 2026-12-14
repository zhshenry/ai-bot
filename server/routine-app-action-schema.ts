import { z } from "zod";
import type { Routine } from "./routines.ts";

export function routineAppActionScope(routine: Pick<Routine, "schedule" | "timing" | "resultMode" | "runOnStartup">): string {
  return JSON.stringify({ schedule: routine.schedule, timing: routine.timing ?? { type: "exact" }, resultMode: routine.resultMode ?? "chat", runOnStartup: routine.runOnStartup === true }, (_key, value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : value);
}

const connectionId = z.enum(["workbuddy-desktop", "qoder-cn-desktop", "trae-cn-desktop"]);
export const routineAppActionInput = z.object({ kind: z.enum(["app-checkin", "bot-checkin"]), connectionId }).strict();
export const routineAppActionTarget = routineAppActionInput.extend({
  accountRef: z.string().regex(/^[a-f0-9]{64}$/), accountName: z.string().min(1).max(128),
  connectionRevision: z.string().uuid(), hostRef: z.string().min(1).max(256),
}).strip();
export const routineAppActionSchema = routineAppActionTarget.extend({ authorization: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict();
export const routineActionResultSchema = z.object({
  actionId: z.string().min(1).max(128), connectionId,
  status: z.enum(["succeeded", "already-completed", "not-executed", "blocked", "unknown", "failed"]),
  period: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), reward: z.number().nonnegative().nullable().optional(),
  claimedThisRun: z.boolean(), reason: z.string().max(500).optional(), modelTokens: z.literal(0).optional(),
  csv: z.enum(["pending", "written"]).optional(),
}).strict();
