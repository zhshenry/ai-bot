import type { Routine, RoutineManager, RoutineRun } from "../routines.ts";
import { supportsRoutineState } from "../routine-state.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createRoutineStateTools(manager: RoutineManager, body: () => Promise<unknown>, active: () => RoutineRun | null): RouteHandler {
  return async ({ method, path, json, res }) => {
    if (method !== "POST" || path !== "/api/internal/routine-state") return PASS;
    const input = await body() as { tool?: unknown; args?: unknown } | null;
    const run = active();
    if (!run || !supportsRoutineState(run, manager.listRoutines().find(item => item.id === run.routineId))) {
      return json(res, 403, { error: "Only the active scheduled task can use its state." });
    }
    try {
      return json(res, 200, manager.checkpoints.call(run, String(input?.tool), input?.args));
    } catch {
      return json(res, 400, { error: "Read this task's state first. Use JSON objects within the size limits. Invalid changes cannot be committed." });
    }
  };
}

export function createRoutineStateRoutes(manager: RoutineManager, visible: (routine: Routine) => boolean): RouteHandler {
  return async ({ method, path, auth, json, res, req, readBody }) => {
    const match = /^\/api\/routines\/([\w-]+)\/state$/u.exec(path);
    if (!match || (method !== "GET" && method !== "POST")) return PASS;
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner can manage task progress." });
    const body = method === "POST" ? await readBody(req, 512_000) : undefined;
    const routine = manager.listRoutines().find(item => item.id === match[1]);
    if (!routine || !visible(routine) || routine.target !== "bot" || routine.checks || routine.appAction) return json(res, 404, { error: "No such task." });
    if (method === "POST") {
      if (manager.listRuns().some(run => run.routineId === routine.id && ["queued", "running", "waiting"].includes(run.status))) {
        return json(res, 409, { error: "The task is active." });
      }
      try { manager.checkpoints.edit(routine, body); }
      catch { return json(res, 400, { error: "Invalid or stale progress. Refresh before retrying." }); }
    }
    return json(res, 200, { checkpoint: manager.checkpoints.get(routine) ?? null });
  };
}
