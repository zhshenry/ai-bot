import type { Routine, RoutineRun } from "./routines.ts";

type Task = Pick<Routine, "id" | "enabled" | "botId" | "updatedAt" | "target" | "runOn" | "prompt" | "checks" | "appAction" | "resultMode" | "deliver">;
type Run = Pick<RoutineRun, "routineId" | "id" | "botId" | "createdAt" | "status" | "partial" | "prompt" | "webhookId" | "eventSource" | "resultMode" | "deliver" | "target" | "runOn">;

/** Only a current, unchanged local task can be started again from its latest failure report. */
export function canRetryRoutine(task: Task, runs: readonly Run[], id: string): boolean {
  if (!task.enabled || task.target !== "bot" || task.runOn !== "maus" || task.checks?.length || task.appAction ||
      task.resultMode === "silent" || task.deliver === "brief") return false;
  const run = runs.find(item => item.id === id && item.routineId === task.id);
  if (!run || run.status !== "failed" || run.partial || run.botId !== task.botId || run.webhookId || run.eventSource ||
      run.target !== task.target || run.runOn !== task.runOn || run.prompt !== task.prompt || run.createdAt < task.updatedAt ||
      run.resultMode === "silent" || run.deliver === "brief") return false;
  return !runs.some(item => item.routineId === task.id && item.id !== id && (item.createdAt >= run.createdAt ||
    item.status === "running" || item.status === "waiting" || item.status === "queued"));
}
