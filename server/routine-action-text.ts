import type { RoutineRun } from "./routines.ts";
import { serverLine, type ServerLineKey } from "./server-lines.ts";

export function routineActionText(run: Pick<RoutineRun, "actionResult" | "scheduledFor" | "startedAt">, language?: string): string {
  const result = run.actionResult;
  if (!result) return "";
  const app = serverLine(language, result.connectionId === "qoder-cn-desktop" ? "server.appActions.qoder" : result.connectionId === "trae-cn-desktop" ? "server.appActions.trae" : "server.appActions.workbuddy");
  if (result.status === "blocked" && result.reason?.startsWith("checkin-")) {
    const key = result.reason === "checkin-reconnect" ? "server.appActions.reconnect"
      : result.reason === "checkin-restricted" ? "server.appActions.restricted"
      : result.reason === "checkin-unverified" ? "server.appActions.unverified" : "server.appActions.review";
    return serverLine(language, key, { app });
  }
  const keys: Record<typeof result.status, ServerLineKey> = {
    succeeded: "server.appActions.succeeded", "already-completed": "server.appActions.alreadyCompleted",
    "not-executed": "server.appActions.notExecuted", blocked: "server.appActions.blocked",
    unknown: "server.appActions.unknown", failed: "server.appActions.failed",
  };
  return serverLine(language, "server.appActions.result", {
    app,
    status: serverLine(language, keys[result.status]), period: result.period ?? "—",
    reward: result.reward == null ? "—" : String(result.reward),
  });
}
