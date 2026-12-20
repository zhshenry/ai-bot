import type { ChatToolResult } from "./drivers/chat-mcp-tools.ts";
import { isCliSessionRead } from "./native-cli-control.ts";

function execution(value: Record<string, any>) {
  const flags = Array.isArray(value.activeFlags) ? value.activeFlags : [];
  const raw = value.status ?? value.activity ?? value.state ?? value.phase;
  const state = typeof raw === "object" ? raw?.type : raw;
  if (flags.includes("waitingOnApproval") || value.nativeApproval) return { state: "waitingForApproval" };
  if (flags.includes("waitingOnUserInput") || state === "waiting-user") return { state: "waitingForUser" };
  if (value.processing === true) return { state: "running" };
  if (value.pendingInput || value.activeTools || value.activeTeam) return { state: "waiting", reason: "The original app still has pending input, tools or team activity." };
  if (value.processing === false) return { state: "idle" };
  if (["active", "working", "running", "busy", "inProgress", "starting"].includes(state)) return { state: "running" };
  if (state === "waiting" || state === "blocked") return { state: "waiting", reason: value.waitingFor ?? "The original service reports a wait; the reason has not been verified." };
  if (["idle", "done", "completed", "interrupted", "stopped", "failed", "not-running"].includes(state)) return { state: "idle" };
  if (state === "notLoaded") return { state: "notLoaded", reason: "This service has not loaded the conversation. Other independent terminals are outside this observation." };
  return { state: "unknown", reason: state === "systemError" ? "The original runtime reports a system error." : "The original service did not provide a recognized execution state." };
}

export function codingSessionEvidence(result: ChatToolResult, application: string, action: string): ChatToolResult {
  let history = action === "list" || action === "read" || action === "inspect";
  const live = isCliSessionRead(action) && action !== "queue_status";
  if (!history && !live) return result;
  let value: Record<string, any>;
  try {
    value = JSON.parse(result.text);
    if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  } catch {
    if (result.ok) return result;
    value = { error: result.text };
  }
  const saved = { state: "unknown", reason: "This is saved history, not a verified observation of the original running process." };
  const codex = application === "codex" || application === "codex-desktop";
  if (codex && action === "status" && value.source === "saved-history") history = true;
  const shared = result.ok && history && codex &&
    value.sharedRuntime?.scope === "matching-loaded-threads-only" && Array.isArray(value.sharedRuntime.sessions);
  const observed = (id: unknown) => {
    if (!shared || typeof id !== "string" || !id) return;
    const matches = value.sharedRuntime.sessions.filter((row: any) => row?.id === id);
    if (matches.length === 1) return { ...execution(matches[0]), source: "shared-local-server" };
  };
  const current = result.ok ? execution(value.job ?? value) : { state: "unknown", reason: "The runtime query failed. Report the error; do not infer that no task is running." };
  const rows = history ? value.threads : value.sessions ?? value.jobs;
  if (Array.isArray(rows)) {
    const key = history ? "threads" : Array.isArray(value.sessions) ? "sessions" : "jobs";
    value[key] = rows.map(row => row && typeof row === "object" ? { ...row, execution: history ? observed(row.id) ?? { state: "unknown" } : execution(row) } : row);
  }
  const threadExecution = observed(value.thread?.id) ?? saved;
  if (history && value.thread && typeof value.thread === "object") value.thread = { ...value.thread, execution: threadExecution };
  const nextCursor = value.nextCursor ?? value.history?.nextCursor ?? value.history?.nextOffset;
  const missingTurns = history && codex ? (Array.isArray(rows) ? rows : [value.thread]).filter(row => row?.latestTurn?.status === "unavailable").length : 0;
  const observation = { application, source: history ? "saved-history" : "original-runtime", observedAt: new Date().toISOString(),
    ...(missingTurns ? { missingTurns } : {}),
    scope: "connected-application-and-source", complete: result.ok && !missingTurns && !nextCursor && !value.truncated && !value.history?.truncated && !value.unavailable && value.complete !== false };
  const states = !history ? value.sessions ?? value.jobs : undefined;
  const activity = Array.isArray(states) ? { running: states.filter(row => row?.execution?.state === "running").length,
    waiting: states.filter(row => ["waiting", "waitingForApproval", "waitingForUser"].includes(row?.execution?.state)).length,
    idle: states.filter(row => row?.execution?.state === "idle").length,
    unknown: states.filter(row => !["running", "waiting", "waitingForApproval", "waitingForUser", "idle"].includes(row?.execution?.state)).length } : undefined;
  delete value.observation; delete value.execution; delete value.executionSummary; delete value.guidance;
  return { ...result, text: JSON.stringify({ observation, ...(history || !Array.isArray(rows) ? { execution: history ? threadExecution : current } : {}),
    ...(activity ? { executionSummary: { ...activity, verdict: !observation.complete || activity.unknown ? "incomplete" : activity.running || activity.waiting ? "activeInQueriedSource" : "idleInQueriedSource" } } : {}),
    guidance: (history && codex ? "Report latestTurn separately: unknown means no confirmed ending, unavailable means metadata could not be read. activityHints are recent events, possibly delayed or out of order. Only execution confirms current activity. " : "") + (shared
      ? "Saved history is separate from sharedRuntime. Only sharedRuntime.sessions gives live status for those exact IDs on the matched local service. Other sessions, independent Desktop windows and sidebar refresh are unverified. Reuse known IDs."
      : history
      ? "Raw saved statuses and timestamps are historical data. They do not prove whether the original process is running. Use an available live status action, or explain why live status is unavailable. Reuse known IDs; never ask the person to copy an ID already identified."
      : "Describe the verified current execution separately from latestTurn or saved outcomes. A loaded session can be idle. Report pagination, unavailable entries and source limits; this is not proof about every terminal. Unknown requires its reason."), ...value }) };
}
