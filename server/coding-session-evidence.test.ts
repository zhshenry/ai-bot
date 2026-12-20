import { expect, test } from "vitest";
import { codingSessionEvidence } from "./coding-session-evidence.ts";
import { permitsCliSessionAction, permitsCliSessionRead } from "./native-cli-control.ts";

const result = (application: string, action: string, value: unknown) => JSON.parse(codingSessionEvidence({ ok: true, text: JSON.stringify(value) }, application, action).text);

test.each(["codex", "claude", "grok", "cursor", "pi", "deepseek", "hermes", "workbuddy-desktop", "qoder-cn-desktop", "trae-cn-desktop"])("%s can read original status without an execution or control grant", application => {
  const scope = { deny: ["native:run_cli", "native:coding_session_control"] };
  expect(permitsCliSessionAction(scope, application, application === "claude" ? "background_list" : "status")).toBe(true);
  expect(permitsCliSessionAction(scope, application, application === "claude" ? "stop" : "interrupt")).toBe(false);
  expect(permitsCliSessionRead({ deny: ["native:coding_threads"] }, application)).toBe(false);
});

test.each(["codex", "codex-desktop"])("%s limits shared execution evidence to exact loaded IDs", application => {
  expect(permitsCliSessionAction({ deny: ["native:run_cli", "native:coding_session_control"] }, application, "status")).toBe(true);
  expect(permitsCliSessionAction({ deny: ["native:codex_threads"] }, application, "status")).toBe(false);
  const offline = result(application, "status", { source: "saved-history", thread: { id: "known", status: "idle", latestTurn: { status: "failed" }, activityHints: ["approvalRequested"] } });
  expect(offline).toMatchObject({ execution: { state: "unknown" }, observation: { source: "saved-history" }, thread: { execution: { state: "unknown" } } });
  const thread = { id: "known", status: "notLoaded" };
  expect(result(application, "list", { threads: [{ ...thread, latestTurn: { status: "unavailable" } }] }).observation).toMatchObject({ complete: false, missingTurns: 1 });
  const row = { id: thread.id, status: "active", activeFlags: ["waitingOnApproval"] };
  const sharedRuntime = { scope: "matching-loaded-threads-only", sessions: [row] };
  const list = result(application, "list", { threads: [thread, { id: "other" }], sharedRuntime });
  expect(list.threads[0].execution).toEqual({ state: "waitingForApproval", source: "shared-local-server" });
  expect(list.threads[1].execution.state).toBe("unknown");
  expect(list.execution.state).toBe("unknown");
  const read = result(application, "read", { thread, sharedRuntime });
  expect(read.execution).toEqual(list.threads[0].execution);
  expect(read.thread.execution).toEqual(read.execution);
  expect(result("claude", "read", { thread, sharedRuntime }).execution.state).toBe("unknown");
  sharedRuntime.sessions.push(row);
  expect(result(application, "read", { thread, sharedRuntime }).execution.state).toBe("unknown");
});

test("Codex aliases preserve explicit denies and allow a canonical read-only allowlist", () => {
  expect(permitsCliSessionRead({ allow: ["native:coding_threads"] }, "codex")).toBe(true);
  expect(permitsCliSessionRead({ allow: ["native:codex_threads"], deny: ["native:coding_threads"] }, "codex")).toBe(false);
  expect(permitsCliSessionRead({ deny: ["native:codex_threads"] }, "codex-desktop")).toBe(false);
  expect(permitsCliSessionAction({}, "codex", "logs")).toBe(false);
  expect(permitsCliSessionAction({}, "claude", "status")).toBe(false);
});

test.each(["codex", "claude", "grok", "cursor", "pi", "deepseek", "hermes", "codeai-desktop", "workbuddy-desktop", "qoder-cn-desktop", "trae-cn-desktop"])("%s history cannot establish current idle from saved statuses or an updated timestamp", application => {
  const value = result(application, "read", { thread: { id: "known", status: "notLoaded", updatedAt: Date.now() }, turns: [{ id: "old", status: "interrupted" }] });
  expect(value.observation).toMatchObject({ source: "saved-history", complete: true });
  expect(value.thread.execution).toMatchObject({ state: "unknown", reason: expect.stringContaining("saved history") });
  expect(value.turns[0].status).toBe("interrupted");
});

test("current running state is separate from an interrupted historical turn, and waiting flags remain meaningful", () => {
  expect(result("codex", "status", { status: "active", latestTurn: { status: "interrupted" } })).toMatchObject({ execution: { state: "running" }, latestTurn: { status: "interrupted" }, observation: { source: "original-runtime" } });
  expect(result("codex", "status", { status: "active", activeFlags: ["waitingOnApproval"] }).execution.state).toBe("waitingForApproval");
  expect(result("workbuddy-desktop", "status", { processing: true }).execution.state).toBe("running");
  expect(result("workbuddy-desktop", "status", { processing: false, status: "running" }).execution.state).toBe("idle");
  expect(result("workbuddy-desktop", "status", { processing: true, status: "completed" }).execution.state).toBe("running");
  expect(result("workbuddy-desktop", "status", { processing: false, pendingInput: "permission" }).execution.state).toBe("waiting");
  expect(result("deepseek", "status", { status: "notLoaded" }).execution).toMatchObject({ state: "notLoaded", reason: expect.stringContaining("Other independent terminals") });
});

test("pagination, failed entries and disconnected services never prove there are no running tasks", () => {
  expect(result("codex", "active_list", { sessions: [{ status: "idle" }], nextCursor: "next" })).toMatchObject({ observation: { complete: false }, executionSummary: { verdict: "incomplete" } });
  expect(result("pi", "active_list", { sessions: [], unavailable: 1 }).observation.complete).toBe(false);
  const failed = JSON.parse(codingSessionEvidence({ ok: false, text: "The original local service is unavailable." }, "codex", "status").text);
  expect(failed).toMatchObject({ execution: { state: "unknown" }, error: expect.stringContaining("unavailable"), observation: { complete: false } });
  expect(result("codex", "active_list", { sessions: [{ status: "active" }] }).executionSummary).toMatchObject({ running: 1, verdict: "activeInQueriedSource" });
  expect(result("codex", "active_list", { sessions: [], complete: false }).executionSummary.verdict).toBe("incomplete");
});
