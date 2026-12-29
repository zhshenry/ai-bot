import { describe, expect, it } from "vitest";
import type { Bot, Message } from "@/state/store";
import { quietRow } from "@/components/chat-bubble";
import { groupTranscript } from "./activity-runs";
import { applicationTask, canInspectSession, sessionActions, sessionGroups } from "./application-sessions";
import type { CodingSessionView } from "../../shared/coding-sessions";

function row(name: string, args: object, result: unknown, ok = true): Message {
  return { id: "step", role: "bot", at: 1234, kind: "activity", turnId: "turn",
    tool: { name, input: JSON.stringify(args), output: JSON.stringify(result), ok } };
}
const run = (application: string, result: object, ok = true) =>
  row("run_cli", { task: "review", application, threadId: "abc" }, result, ok);
const accepted = { status: "accepted", completion: "unverified", agentId: "agent", traceId: "trace" };

it.each(["codex", "codex-desktop"])("groups %s as soon as the engine confirms its session, without waiting for success", application => {
  const message = row("run_cli", { application, newConversation: true, projectPath: "C:/work", task: "review" },
    { application, jobId: "job", scope: "this host process", status: "accepted" });
  const groups = () => [...sessionGroups({ messages: [message] } as Bot).values()].flat();
  expect(groups()).toEqual([]);
  message.tool!.applicationReceipt = { status: "accepted", sessionId: "native" };
  expect(groups()).toMatchObject([{ sessionId: "native", status: "accepted" }]);
  message.tool!.applicationReceipt.status = "failed";
  expect(groups()).toMatchObject([{ sessionId: "native", status: "failed" }]);
  const original = message.tool!.output;
  message.tool!.output = JSON.stringify({ ...JSON.parse(original!), sessionId: "conflict" });
  expect(groups()).toEqual([]);
  message.tool!.output = original;
  message.tool!.ok = undefined;
  message.tool!.applicationReceipt.status = "created";
  expect(groups()).toMatchObject([{ sessionId: "native", status: "created" }]);
  message.tool!.ok = true;
  message.tool!.output = JSON.stringify({ createdConversation: { id: "native", scope: "native-engine" }, result: "done" });
  expect(groups()).toMatchObject([{ sessionId: "native", status: "completed", response: "done" }]);
});

it("does not bring an archived target back to the sidebar when a resume was refused", () => {
  const message = run("codex-desktop", {}, false);
  message.tool!.applicationReceipt = { status: "unsent", sessionId: "abc", reason: "archived" };
  expect(applicationTask(message)?.status).toBe("unsent");
  expect(sessionGroups({ messages: [message] } as Bot).size).toBe(0);
});

describe("Employee Assistant task receipts", () => {
  const sessionId = "ses_a";
  const sent = { ...accepted, requestedSessionId: sessionId, sessionId, targetVerification: "server-session-receipt" };
  const send = (result: object = sent) => row("WECLAW_SESSION_SEND", { sessionId, text: "review" }, result);
  const observed = { agentId: "agent", traceId: "trace", sessionId, status: "completed" };
  const outcome = { source: "live", correlation: "exact-trace", completion: "verified", status: "completed", session: { id: sessionId }, observed };
  const later = (result: object = outcome, args: object = { sessionId, traceId: "trace" }): Message => ({
    ...row("call_tool", { name: "weclaw_weclaw_task_status", arguments: args }, { content: [{ type: "text", text: JSON.stringify(result) }] }),
    id: "check", turnId: "later",
  });
  const task = (start: Message, ...messages: Message[]) => applicationTask(start, false, { messages: [start, ...messages] } as Bot)!;

  it("uses only subsequent exact evidence and keeps trace-only requests separate from execution sessions", () => {
    expect(task(send(), later())).toMatchObject({ status: "completed", sessionId });
    const trace = row("mcp__weclaw__WECLAW_AGENT_TASK", { task: "summary" }, accepted);
    expect(task(trace, later())).toMatchObject({ status: "completed", key: JSON.stringify(["request", trace.id]) });
    expect(task(trace, later()).sessionId).toBeUndefined();
    const bot = { messages: [later(), trace] } as Bot;
    expect(applicationTask(trace, false, bot)?.status).toBe("accepted");
    expect(task(send(), later({ ...outcome, status: "failed", completion: "unverified", observed: { ...observed, status: "failed" } })).status).toBe("failed");
    expect(task(send({ ...accepted, status: "unknown", requestedSessionId: sessionId, targetVerification: "unverified" }), later()).status).toBe("completed");
  });

  it("does not use a different identity, unrelated messages, stale results or a session stop as proof", () => {
    const other = later();
    other.tool!.whose = { app: "weclaw", person: "other" };
    for (const result of [
      other, { ...later(), from: { botId: "other" } } as Message,
      later({ ...outcome, source: "saved" }), later({ ...outcome, completion: "unverified" }),
      later({ ...outcome, correlation: "exact-message" }), later({ ...outcome, partial: true }),
      later(outcome, { sessionId, traceId: "other" }), later(outcome, { sessionId, agentId: "other", traceId: "trace" }),
      later({ ...outcome, observed: { ...observed, correlationLost: true } }),
      later({ ...outcome, observed: { ...observed, agentId: "other" } }),
      later({ ...outcome, observed: { ...observed, traceId: "other" } }),
      later({ ...outcome, observed: { ...observed, sessionId: "ses_b" }, session: { id: "ses_b" } }, { sessionId: "ses_b", traceId: "trace" }),
      later({ ...outcome, observed: { ...observed, status: "running" } }),
      later({ sessionStatus: "idle", recentTasks: [observed] }),
      row("WECLAW_SESSION_STOP", { sessionId }, { status: "session-idle", stopVerified: true, sessionId }),
    ]) expect(task(send(), result).status).toBe("accepted");
  });

  it("only exact queued cancellation changes the original request", () => {
    const queued = send({ ...accepted, status: "queued", targetVerification: "pending", requestedSessionId: sessionId });
    const stop = (queuedTraceId: string) => row("WECLAW_SESSION_STOP", { sessionId, queuedTraceId }, { status: "cancelled", traceId: "trace", agentId: "agent" });
    expect(task(queued, stop("different")).status).toBe("queued");
    expect(task(queued, stop("trace"))).toMatchObject({ status: "stopped", key: JSON.stringify(["request", queued.id]) });
    expect(task(send(), stop("trace")).status).toBe("accepted");
  });

  it("uses host-projected evidence for clipped messages and never trusts a clipped prefix", () => {
    const start = send(), check = later();
    start.tool = { ...start.tool!, clipped: true, output: "{", applicationReceipt: { status: "accepted", sessionId, agentId: "agent", traceId: "trace" } };
    check.tool!.clipped = true;
    expect(task(start, check).status).toBe("accepted");
    check.tool!.applicationReceipt = { status: "completed", sessionId, agentId: "agent", traceId: "trace" };
    expect(task(start, check).status).toBe("completed");
    check.tool!.partial = true;
    expect(task(start, check).status).toBe("accepted");
  });

  it("never attaches a conflicting receipt to the created session", () => {
    const created = { ...row("WECLAW_SESSION_CREATE", { title: "Project" }, { status: "created", agentId: "agent", registration: "gateway-acknowledged", sessionBinding: "mapping-verified", sessionId }), id: "create" };
    for (const result of [{ ...sent, requestedSessionId: "ses_b" }, { ...accepted, status: "queued", requestedSessionId: "ses_b" }]) {
      expect(applicationTask(send(result))?.status).toBe("unknown");
      expect(groupTranscript([created, send(result)])).toHaveLength(2);
    }
    const different = [created, send({ ...sent, agentId: "other" })];
    expect(groupTranscript(different)).toHaveLength(2);
    expect(sessionGroups({ messages: different } as Bot).size).toBe(2);
  });
});

describe("application dispatch records", () => {
  it("keeps explicit pending targets inspectable without claiming activity or creating a new session", () => {
    const pending = run("codex", {});
    pending.tool!.ok = undefined;
    const task = applicationTask(pending)!;
    expect(task).toMatchObject({ status: "unknown", sessionId: "abc" });
    expect(canInspectSession(task)).toBe(true);
    const temporary = row("run_cli", { application: "codex", task: "temp", newConversation: true }, {});
    temporary.tool!.ok = undefined;
    expect(canInspectSession(applicationTask(temporary)!)).toBe(false);
    expect(canInspectSession(applicationTask(run("trae-cn-desktop", { sessionId: "abc", status: "completed" }))!)).toBe(false);
  });

  it("requires fresh, individually approved controls without inferring a turn from a session ID", () => {
    const view: CodingSessionView = { state: "running", observedAt: 1000, tracking: false, token: "one", actions: ["stop", "steer"] };
    expect(sessionActions(view, 1000)).toEqual(["stop", "steer"]);
    expect(sessionActions(view, 61000)).toEqual([]);
    expect(sessionActions({ ...view, token: undefined }, 1000)).toEqual([]);
    expect(sessionActions({ ...view, outcome: "unverified" }, 1000)).toEqual([]);
    for (const state of ["unknown", "idle", "stopped", "completed", "failed"] as const)
      expect(sessionActions({ ...view, state }, 1000)).toEqual([]);
    expect(sessionActions({ ...view, state: "waiting" }, 1000)).toEqual(["stop"]);
  });

  it("groups only the first exact same-turn WeClaw dispatch with creation, preserving both details and the real outcome", () => {
    const created = { ...row("WECLAW_SESSION_CREATE", { title: "Project" }, { status: "created", agentId: "agent", registration: "gateway-acknowledged", sessionBinding: "mapping-verified", sessionId: "ses_a" }), id: "created" };
    const send = (result: object, ok = true, sessionId = "ses_a") => row("call_tool", { name: "weclaw_weclaw_session_send", arguments: { text: "Hello", sessionId } },
      { isError: !ok, content: [{ type: "text", text: JSON.stringify(result) }] }, ok);
    const failed = send({ error: { outcome: "not_started", reason: "status-unsupported" } }, false);
    for (const [message, status] of [[failed, "unsent"], [send({ ...accepted, status: "queued" }), "queued"],
      [send({ ...accepted, sessionId: "ses_a", requestedSessionId: "ses_a", targetVerification: "server-session-receipt" }), "accepted"],
      [send({ error: { outcome: "unknown" } }, false), "unknown"]] as const) {
      const messages = [created, message];
      expect(groupTranscript(messages)).toMatchObject([{ kind: "message", message, queries: messages }]);
      const groups = sessionGroups({ messages } as Bot);
      expect(groups.size).toBe(1);
      expect([...groups.values()][0]).toMatchObject([{ status: "created" }, { status }]);
      if (status !== "accepted") expect(applicationTask(message)?.sessionId).toBeUndefined();
    }
    for (const other of [{ ...failed, turnId: "later" }, { ...failed, turnId: undefined }, send({}, false, "ses_b"),
      { ...failed, tool: { ...failed.tool!, whose: { person: "other", app: "weclaw" } } }]) {
      expect(groupTranscript([created, other])).toHaveLength(2);
    }
    expect(groupTranscript([created, failed, { ...failed, id: "next" }])).toHaveLength(2);
    expect(applicationTask(send({ status: "unknown", error: { outcome: "not_started" } }))?.status).toBe("unknown");
  });
  it("only identifies pre-dispatch WorkBuddy failures and leaves lost write receipts unknown", () => {
    const failed = (result: string, app = "workbuddy-desktop") => applicationTask(run(app, { ok: false, result }, false));
    expect(failed("WorkBuddy desktop unavailable: protocol")).toMatchObject({ status: "unsent", workbuddyProblem: "protocol" });
    expect(failed("Save work and quit WorkBuddy normally, then retry.")).toMatchObject({ status: "unsent", workbuddyProblem: "restart" });
    expect(failed("Runtime.evaluate got no answer within 8000 ms")?.status).toBe("unknown");
    expect(failed("WorkBuddy desktop unavailable: protocol", "qoder-cn-desktop")?.status).toBe("unknown");
  });
  it.each(["trae-cn-desktop", "qoder-cn-desktop"])("matches the native %s creation and its task separately", application => {
    const create = (sessionId: string) => row("run_cli", { application, task: "review", newConversation: true }, {
      createdConversation: { id: "abc", persisted: true, scope: "native-desktop" }, sessionId, turnId: "t", status: "completed", response: "done",
    });
    expect(applicationTask(create("abc"))).toMatchObject({ status: "completed", sessionId: "abc" });
    expect(applicationTask(create("other"))?.status).toBe("unknown");
  });

  it("keeps CodeAI completion separate from discovery without accepting a conflicting receipt", () => {
    const create = (execution: string, persisted: boolean, ok: boolean) => row("run_cli", { application: "codeai-desktop", task: "hello", newConversation: true }, {
      createdConversation: { id: "abc", persisted, scope: "native-desktop", execution }, result: "answer",
    }, ok);
    const delayed = applicationTask(create("completed", false, true));
    expect(delayed).toMatchObject({ status: "completed", response: "answer" });
    expect(delayed?.key).toBeUndefined();
    expect(applicationTask(create("failed", true, false))).toMatchObject({ status: "failed", sessionId: "abc" });
    expect(applicationTask(create("unknown", true, false))).toMatchObject({ status: "unknown", sessionId: "abc" });
    expect(applicationTask(create("completed", true, false))?.status).toBe("unknown");
    expect(applicationTask(run("codeai-desktop", { sessionId: "abc", execution: "failed" }, false))?.status).toBe("failed");
    expect(applicationTask(run("codeai-desktop", { sessionId: "other", execution: "failed" }, false))?.status).toBe("unknown");
    expect(applicationTask(run("codeai-desktop", { sessionId: "abc", execution: "failed" }))?.status).toBe("completed");
  });

  it("keeps the card out of folded tools and visible in quiet chat", () => {
    const task = run("codex", { status: "failed", sessionId: "fake" });
    expect(quietRow(task, false)).toBe(false);
    const terminal: Message = { id: "last", role: "bot", kind: "text", turnTerminal: true, at: 2345, turnId: "turn" };
    expect(groupTranscript([task, terminal])[0]).toEqual({ kind: "message", message: task });
    expect(applicationTask(task)).toMatchObject({ status: "completed", sessionId: "abc", response: task.tool!.output });
    expect(applicationTask({ ...task, comm: {} as Message["comm"] })).toBeUndefined();
    expect(applicationTask(run("unknown", {}))).toBeUndefined();
    expect(applicationTask(row("codex_threads", { task: "read", application: "codex" }, {}))).toBeUndefined();
  });

  it("groups only confirmed sessions in one app, keeping temporary calls separate", () => {
    const first = row("run_cli", { task: "create", application: "codex", newConversation: true, projectPath: "C:/test" },
      { createdConversation: { id: "abc", scope: "native-engine" }, result: "done" });
    const next = run("codex", {});
    const other = run("workbuddy-desktop", { sessionId: "abc", status: "completed", response: "ok" });
    const temp = row("run_cli", { task: "temporary", application: "codex" }, { createdConversation: { id: "abc", scope: "native-engine" } });
    const groups = sessionGroups({ messages: [first, next, other, temp] } as Bot);
    expect([...groups.values()].map(group => group.map(item => item.task))).toEqual([["create", "review"], ["review"]]);
    expect(applicationTask(temp)?.key).toBeUndefined();
    expect(applicationTask({ ...next, tool: { ...next.tool!, ok: undefined } }, true)?.status).toBe("pending");
    expect(applicationTask({ ...next, tool: { ...next.tool!, ok: undefined } })?.status).toBe("unknown");
  });

  it("honors desktop persistence, exact target and approval even when the step did not succeed", () => {
    const request = { application: "workbuddy-desktop", task: "review", newConversation: true };
    const result = { sessionId: "abc", status: "completed", response: "done" };
    const create = (persisted: unknown) => row("run_cli", request, { createdConversation: { scope: "native-desktop", id: "abc", persisted }, result });
    expect(applicationTask(create(true))).toMatchObject({ sessionId: "abc", status: "completed" });
    expect(applicationTask(create("unverified"))?.key).toBeUndefined();
    expect(applicationTask(run("trae-cn-desktop", { ...result, status: "waiting-user" }, false))?.status).toBe("waiting");
    expect(applicationTask(run("trae-cn-desktop", { ...result, sessionId: "wrong" }))?.key).toBeUndefined();
    expect(applicationTask(run("workbuddy-desktop", { ...result, status: "idle" }))?.status).toBe("unknown");
    expect(applicationTask(run("workbuddy-desktop", result, false))?.status).toBe("unknown");
  });

  it("does not promote employee assistant traces, queued writes or idle sessions to successful tasks", () => {
    const trace = row("mcp__weclaw__WECLAW_AGENT_TASK", { task: "summary" }, accepted);
    expect(applicationTask(trace)?.status).toBe("accepted");
    expect(applicationTask(trace)?.sessionId).toBeUndefined();
    expect(sessionGroups({ messages: [trace, { ...trace, id: "other" }] } as Bot).size).toBe(2);
    const send = (fields: object) => row("call_tool", { name: "weclaw_weclaw_session_send", arguments: { text: "send", sessionId: "abc" } },
      { content: [{ type: "text", text: JSON.stringify({ ...accepted, requestedSessionId: "abc", ...fields }) }] });
    expect(applicationTask(send({ status: "queued" }))?.status).toBe("queued");
    expect(applicationTask(send({ sessionId: "abc", targetVerification: "server-session-receipt" }))).toMatchObject({ sessionId: "abc", status: "accepted" });
    expect(applicationTask(send({ sessionId: "def", targetVerification: "server-session-receipt" }))?.key).toBeUndefined();
    expect(applicationTask(send({ status: "session-idle" }))?.status).toBe("unknown");
    expect(applicationTask(row("WECLAW_SESSION_CREATE", { title: "new" }, { status: "created", agentId: "a", registration: "gateway-acknowledged", sessionBinding: "unverified" }))?.key).toBeUndefined();
  });
});
