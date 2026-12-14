import type { RoutineRun } from "./routines.ts";
import { serverLine, type ServerLineKey } from "./server-lines.ts";

export function routineActionText(run: Pick<RoutineRun, "actionResult" | "scheduledFor" | "startedAt">, language?: string): string {
  const result = run.actionResult;
  if (!result) return "";
  const keys: Record<typeof result.status, ServerLineKey> = {
    succeeded: "server.appActions.succeeded", "already-completed": "server.appActions.alreadyCompleted",
    "not-executed": "server.appActions.notExecuted", blocked: "server.appActions.blocked",
    unknown: "server.appActions.unknown", failed: "server.appActions.failed",
  };
  return serverLine(language, "server.appActions.result", {
    app: serverLine(language, result.connectionId === "qoder-cn-desktop" ? "server.appActions.qoder" : result.connectionId === "trae-cn-desktop" ? "server.appActions.trae" : "server.appActions.workbuddy"),
    status: serverLine(language, keys[result.status]), period: result.period ?? "—",
    reward: result.reward == null ? "—" : String(result.reward),
  });
}
