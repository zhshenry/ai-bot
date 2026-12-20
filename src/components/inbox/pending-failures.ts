import { useMemo } from "react";
import { canRetryRoutine } from "../../../shared/routine-retry";
import type { Routine, RoutineRun } from "@/lib/routines";
import { useStoreSelector } from "@/state/store-select";

export function pendingFailures(routines: readonly Routine[], runs: readonly RoutineRun[]) {
  const latest = new Map<string, RoutineRun>();
  for (const run of runs) {
    const previous = latest.get(run.routineId);
    if (!previous || previous.createdAt < run.createdAt) latest.set(run.routineId, run);
  }
  return routines.flatMap(task => {
    const run = latest.get(task.id);
    return run?.status === "failed" && !run.seenAt && canRetryRoutine(task, runs, run.id) ? [run] : [];
  }).sort((a, b) => b.createdAt - a.createdAt);
}

export function usePendingFailures() {
  const routines = useStoreSelector(state => state.routines);
  const runs = useStoreSelector(state => state.routineRuns);
  const cloud = useStoreSelector(state => state.config?.cloudHome);
  return useMemo(() => cloud ? [] : pendingFailures(routines, runs), [cloud, routines, runs]);
}
