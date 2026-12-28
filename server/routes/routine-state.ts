import type { Routine, RoutineManager, RoutineRun } from "../routines.ts";
import { supportsRoutineState } from "../routine-state.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { routineFingerprint, type createCloudRoutineAuthors } from "../cloud-lending.ts";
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

export function createRoutineStateRoutes(manager: RoutineManager, visible: (routine: Routine) => boolean, authors: ReturnType<typeof createCloudRoutineAuthors> | null): RouteHandler {
  return async ({ method, path, auth, json, res, req, readBody, url }) => {
    if (path === "/api/routines/upgrade" && method === "GET") {
      if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner can manage this task." });
      return json(res, 200, { tasks: manager.upgrade?.list(manager, visible) ?? [] });
    }
    const match = /^\/api\/routines\/([\w-]+)\/(state|authorization)$/u.exec(path);
    if (!match || (method !== "GET" && method !== "POST" && !(method === "PATCH" && match[2] === "authorization"))) return PASS;
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner can manage this task." });
    const body = method !== "GET" ? await readBody(req, 512_000) : undefined;
    let routine = manager.listRoutines().find(item => item.id === match[1]);
    if (!routine || !visible(routine) || routine.target !== "bot" || routine.checks || routine.appAction) return json(res, 404, { error: "No such task." });
    if (match[2] === "authorization") {
      if (!authors || routine.runOn !== "maus") return json(res, 404, { error: "No such local task." });
      const fingerprint = routineFingerprint(routine);
      if (method !== "GET") {
        if (!body || typeof body !== "object" || !("fingerprint" in body) || body.fingerprint !== fingerprint ||
          !("updatedAt" in body) || body.updatedAt !== routine.updatedAt) return json(res, 409, { error: "Review the current task before confirming." });
        if (manager.listRuns().some(run => run.routineId === match[1] && ["queued", "running", "waiting"].includes(run.status))) {
          return json(res, 409, { error: "The task is active." });
        }
        if ("requestId" in body || "decision" in body) {
          if (method !== "POST" || !("requestId" in body) || typeof body.requestId !== "string" || !("decision" in body)
            || body.decision !== "always" && body.decision !== "once" && body.decision !== "cancel") {
            return json(res, 400, { error: "Invalid task authorization response." });
          }
          const answer = manager.answerAuthorization(routine.id, body.requestId, body.decision);
          if (!answer) {
            return json(res, 409, { error: "Review the current task before confirming." });
          }
          return json(res, 200, { authorized: authors.authored(routine.id, routine), expired: answer.expired });
        }
        if (method === "PATCH") {
          const pending = manager.upgrade?.status(routine, manager);
          if (!pending?.approval || pending.progress) return json(res, 409, { error: "Review this task's upgrade first." });
          if (!("prompt" in body) || typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 20_000) {
            return json(res, 400, { error: "Invalid task instructions." });
          }
          routine = manager.update(routine.id, { prompt: body.prompt })!;
        }
        authors.record(routine.id, routine);
        manager.refreshUpgrade();
      }
      const effective = manager.upgrade?.instructions(routine, manager);
      return json(res, 200, { authorized: authors.authored(routine.id, routine), fingerprint: routineFingerprint(routine), updatedAt: routine.updatedAt,
        ...(effective && effective !== routine.prompt ? { effective } : {}) });
    }
    if (method === "POST") {
      if (manager.listRuns().some(run => run.routineId === routine.id && ["queued", "running", "waiting"].includes(run.status))) {
        return json(res, 409, { error: "The task is active." });
      }
      const version = url.searchParams.get("upgrade");
      if (version !== null && (version !== String(routine.updatedAt) || !manager.upgrade?.status(routine, manager)?.progress)) {
        return json(res, 409, { error: "Review the current task before importing." });
      }
      try { manager.checkpoints.edit(routine, body); manager.refreshUpgrade(); }
      catch { return json(res, 400, { error: "Invalid or stale progress. Refresh before retrying." }); }
    }
    return json(res, 200, { checkpoint: manager.checkpoints.get(routine) ?? null });
  };
}
