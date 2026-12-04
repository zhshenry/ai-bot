import type { WireTask } from "../shared/wire.ts";

export function memoryLearningAllowed(task: Pick<WireTask, "openedBy" | "routineRunId" | "outside" | "botApi" | "imChannel" | "private" | "shared" | "archivedAt"> | undefined): boolean {
  return Boolean(task && !task.openedBy && !task.routineRunId && !task.outside && !task.botApi && !task.imChannel && !task.private && !task.shared && task.archivedAt === undefined);
}
