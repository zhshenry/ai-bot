import { createHash } from "node:crypto";
import { z } from "zod";
import type { CheckinReview, RoutineAppAction } from "../shared/routine-app-action.ts";
import type { Routine, RoutineManager, RoutineRun } from "./routines.ts";
import { cloneSchedule } from "./routine-schedules.ts";
import type { RoutineAppActions } from "./routine-app-actions.ts";
import { WorkBuddyError } from "./desktop-apps/workbuddy-api.ts";
import { localConnectorGuard } from "./desktop-apps/connector.ts";
import { ownerOrAdmin } from "./request-auth.ts";
import { PASS, type RouteHandler } from "./routes/table.ts";

type Connection = RoutineAppAction["connectionId"];

function inspect(actions: RoutineAppActions, task: Routine, action: RoutineAppAction, linked?: (id: Connection) => boolean) {
  if (linked && !linked(action.connectionId)) return { reason: "reconnect" } as const;
  try {
    const target = actions.prepare(task.botId, action.kind, action.connectionId);
    if (action.hostRef !== target.hostRef) return { reason: "restricted" } as const;
    if (action.accountRef !== target.accountRef) return { reason: "account", target } as const;
    if (action.connectionRevision !== target.connectionRevision || !actions.grantMatches(task, action)) return { reason: "review", target } as const;
  } catch (error) {
    return { reason: error instanceof WorkBuddyError && error.problem === "blocked" ? "restricted" : "reconnect" } as const;
  }
}

export function checkinProblem(actions: RoutineAppActions, run: RoutineRun, task?: Routine, linked?: (id: Connection) => boolean): string | null {
  if (!task?.appAction || !run.appAction || !task.appAction.authorization
    || run.appAction.authorization !== task.appAction.authorization || task.botId !== run.botId) return "checkin-review";
  const issue = inspect(actions, task, run.appAction, linked);
  if (issue) return "checkin-" + issue.reason;
  return run.appAction.kind === "bot-checkin" && !actions.allowsBotRun(run, task) ? "checkin-restricted" : null;
}

export async function probeCheckin(id: Connection, signal: AbortSignal,
  read: (signal: AbortSignal, check: () => void) => Promise<unknown>): Promise<string | null> {
  const valid = localConnectorGuard(id, "checkin");
  const check = () => { if (!valid()) throw new WorkBuddyError("changed"); };
  try {
    check();
    await read(AbortSignal.any([signal, AbortSignal.timeout(10000)]), check);
    check();
    return null;
  } catch (error) {
    return error instanceof WorkBuddyError && ["auth", "account", "device"].includes(error.problem)
      ? "checkin-reconnect" : "checkin-unverified";
  }
}

type Context = {
  manager: RoutineManager;
  actions: RoutineAppActions;
  linked?: (id: Connection) => boolean;
  visible(task: Routine): boolean;
  botName(id: string): string | undefined;
};

function candidate(ctx: Context, task: Routine, id: Connection, runs: RoutineRun[]) {
  const action = task.appAction;
  if (!action?.authorization || action.connectionId !== id || !task.enabled || task.target !== "bot"
    || task.runOn !== "maus" || !ctx.visible(task)) return;
  const issue = inspect(ctx.actions, task, action, ctx.linked);
  if (!issue) return;
  const busy = runs.some(run => run.routineId === task.id && ["queued", "running", "waiting"].includes(run.status));
  const row: CheckinReview = { id: task.id, name: task.name, bot: ctx.botName(task.botId) ?? task.botId,
    schedule: cloneSchedule(task.schedule), account: action.accountName, reason: busy ? "busy" : issue.reason };
  if (!issue.target || busy) return { row };
  row.currentAccount = issue.target.accountName;
  row.review = createHash("sha256").update(JSON.stringify([row, task.updatedAt, task.botId, task.prompt, task.timing,
    task.resultMode, task.runOnStartup, action, issue.target])).digest("hex");
  return { row, target: issue.target };
}

const selection = z.object({ reviews: z.array(z.string().regex(/^[0-9a-f]{64}$/)).min(1) }).strict();

export function checkinRecoveryRoutes(ctx: Context, local: boolean): RouteHandler {
  return async ({ method, path, auth, req, res, json, readBody }) => {
    const match = /^\/api\/routines\/checkin-review\/(workbuddy-desktop|trae-cn-desktop|qoder-cn-desktop)$/.exec(path);
    if (!match || method !== "GET" && method !== "POST") return PASS;
    if (!local || !ownerOrAdmin(auth)) return json(res, 403, { error: "Local owner required." });
    const id = match[1] as Connection;
    if (method === "GET") {
      const runs = ctx.manager.listRuns();
      return json(res, 200, { tasks: ctx.manager.listRoutines().flatMap(task => candidate(ctx, task, id, runs)?.row ?? []) });
    }
    const input = selection.safeParse(await readBody(req, 128_000));
    if (!input.success) return json(res, 400, { error: "Invalid confirmation." });
    const wanted = input.data.reviews;
    try {
      ctx.manager.adopt(({ routines, runs }) => {
        const changes = routines.flatMap(task => {
          const item = candidate(ctx, task, id, runs);
          if (!item?.target || !item.row.review || !wanted.includes(item.row.review)) return [];
          if (item.row.reason === "account" && wanted.length !== 1) throw new Error("Confirm each account change separately.");
          return [{ task, target: item.target }];
        });
        if (changes.length !== wanted.length) throw new Error("Review changed.");
        return changes.map(({ task, target }) => {
          task.appAction = ctx.actions.authorize({ ...task, appAction: target });
          task.updatedAt = Math.max(task.updatedAt + 1, Date.now());
          return task;
        });
      });
    } catch { return json(res, 409, { error: "Could not restore. Refresh and review again." }); }
    return json(res, 200, { restored: wanted.length });
  };
}
