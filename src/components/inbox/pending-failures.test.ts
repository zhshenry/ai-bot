import { expect, it } from "vitest";
import type { Routine, RoutineRun } from "@/lib/routines";
import { pendingFailures } from "./pending-failures";

const task = { id: "audit", botId: "bot", prompt: "Check", enabled: true, target: "bot", runOn: "maus", updatedAt: 1 } as Routine;
const failed: RoutineRun = {
  id: "run", routineId: task.id, routineName: "Audit", prompt: task.prompt, target: "bot", botId: task.botId, runOn: "maus",
  scheduledFor: 2, manual: false, status: "failed", createdAt: 2,
};

it("counts only a current retryable failure once and drops it after handling or recovery", () => {
  const older = { ...failed, id: "earlier", createdAt: 1 };
  expect(pendingFailures([task], [older, failed])).toEqual([failed]);
  expect(pendingFailures([task], [older, { ...failed, seenAt: 4 }])).toEqual([]);
  expect(pendingFailures([task], [{ ...failed, id: "recovered", createdAt: 5, status: "completed" }, failed])).toEqual([]);
  expect(pendingFailures([{ ...task, updatedAt: 3 }], [failed])).toEqual([]);
  expect(pendingFailures([task], [{ ...failed, partial: true }])).toEqual([]);
});
