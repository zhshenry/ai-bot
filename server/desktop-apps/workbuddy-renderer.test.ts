import { runInNewContext } from "node:vm";
import { expect, test, vi } from "vitest";
import { WORKBUDDY_RENDERER } from "./workbuddy-renderer.ts";

function fixture() {
  let account = "fixture-user", resolvePrompt!: (value: unknown) => void, rejectPrompt!: (value: unknown) => void;
  const session = { sessionId: "native-chat", userId: account, cwd: "C:\\fixture-project", status: "completed", isProcessing: false, config: { model: "original", secret: "must-stay-in-page" }, lastBackendActivityAt: 1 };
  const listeners = new Set<(channel: string, value: unknown) => void>();
  const native = vi.fn(async (channel: string, _options: unknown, ...args: any[]) => {
    if (channel === "auth:getAccount") return { uid: account, token: "must-stay-in-page" };
    if (channel === "session:get") return session;
    if (channel === "session:create") { session.cwd = args[0].cwd; return session; }
    if (channel === "session:sendMessage") return new Promise((resolve, reject) => { session.isProcessing = true; resolvePrompt = resolve; rejectPrompt = reject; });
    if (channel === "session:cancel") { session.isProcessing = false; session.status = "cancelled"; rejectPrompt?.(new Error("Cancelled")); return; }
    if (channel === "session:delete") return { status: "deleted" };
    return true;
  });
  const page: Record<string, any> = {
    workbuddyDesktop: { appVersion: "5.13.1" }, __wbInvoke: native,
    __wbEventBridge: (callback: (channel: string, value: unknown) => void) => { listeners.add(callback); return () => listeners.delete(callback); },
  };
  const invoke = runInNewContext(`(${WORKBUDDY_RENDERER})`, page);
  const args = { sessionId: session.sessionId, project: session.cwd, jobId: "our-request" };
  const call = (operation: string, more = {}) => invoke({ operation, account: "fixture-user", key: "owned-key", args: { ...args, ...more } });
  return { page, session, native, listeners, call, account: (value: string) => { account = value; },
    emit: (event: Record<string, unknown>) => { for (const listener of listeners) listener("session:event", { sessionId: session.sessionId, ...event }); },
    complete: (reason = "end_turn") => { session.isProcessing = false; session.status = "completed"; resolvePrompt({ stopReason: reason }); },
  };
}

test("projects account and session metadata without exporting authentication or full configuration", async () => {
  const f = fixture();
  expect(await f.call("probe")).toEqual({ account: "fixture-user", version: "5.13.1" });
  const view = await f.call("inspect");
  expect(view).toMatchObject({ sessionId: "native-chat", project: "C:\\fixture-project", model: "original" });
  expect(JSON.stringify(view)).not.toContain("must-stay-in-page");
});

test("calls the native create, load, rename and delete channels with their original arguments", async () => {
  const f = fixture();
  await f.call("create", { sessionId: undefined }); await f.call("load");
  await f.call("rename", { title: "New title" }); await f.call("delete");
  expect(f.native).toHaveBeenCalledWith("session:create", undefined, { cwd: f.session.cwd });
  expect(f.native).toHaveBeenCalledWith("session:load", undefined, "native-chat", { cwd: f.session.cwd });
  expect(f.native).toHaveBeenCalledWith("session:rename", undefined, "native-chat", "New title");
  expect(f.native).toHaveBeenCalledWith("session:delete", undefined, "native-chat");
});

test("rejects another account, project, session, unknown operation and malformed version", async () => {
  const f = fixture();
  await expect(f.call("inspect", { sessionId: "other" })).rejects.toThrow("identity");
  await expect(f.call("inspect", { project: "C:\\other" })).rejects.toThrow("identity");
  await expect(f.call("arbitrary-channel")).rejects.toThrow("Unsupported");
  f.account("someone-else"); await expect(f.call("inspect")).rejects.toThrow("account");
  f.account("fixture-user"); f.page.workbuddyDesktop.appVersion = "unknown";
  await expect(f.call("probe")).rejects.toThrow("AIBOT_WORKBUDDY_version");
});

test.each(["5.12.2", "5.12.3", "5.13.1", "5.13.2"])("WorkBuddy %s accepts the verified named bridge without a version whitelist", async version => {
  const f = fixture(); f.page.workbuddyDesktop.appVersion = version;
  expect(await f.call("probe")).toEqual({ account: "fixture-user", version });
  expect(f.native).toHaveBeenCalledOnce();
  expect(await f.call("inspect")).toMatchObject({ sessionId: "native-chat", model: "original" });
  expect(f.native.mock.calls.every(([channel]) => ["auth:getAccount", "session:get"].includes(channel))).toBe(true);
});

test.each(["__wbInvoke", "__wbEventBridge"])("WorkBuddy rejects a missing %s before native calls", async field => {
  const f = fixture(); f.page[field] = {};
  await expect(f.call("probe")).rejects.toThrow("AIBOT_WORKBUDDY_protocol");
  expect(f.native).not.toHaveBeenCalled();
});

test("WorkBuddy distinguishes sign-out from a different signed-in account", async () => {
  const f = fixture(); f.account("");
  await expect(f.call("probe")).rejects.toThrow("AIBOT_WORKBUDDY_login");
  f.account("other"); await expect(f.call("probe")).rejects.toThrow("AIBOT_WORKBUDDY_account");
});
test("WorkBuddy rejects an unrecognized account response as a protocol change", async () => {
  const f = fixture(); f.native.mockResolvedValue({ userId: "fixture-user" } as any);
  await expect(f.call("probe")).rejects.toThrow("AIBOT_WORKBUDDY_protocol");
});

test("does not send into a busy foreground chat", async () => {
  const f = fixture(); f.session.isProcessing = true;
  await expect(f.call("start", { message: "Only analyze" })).rejects.toThrow("busy");
  expect(f.native.mock.calls.some(call => call[0] === "session:sendMessage")).toBe(false);
});

test("tracks one exact prompt promise, excludes other sessions and prevents replay", async () => {
  const f = fixture();
  await f.call("start", { message: "Only analyze" });
  await expect(f.call("start", { message: "Again" })).rejects.toThrow();
  f.emit({ sessionId: "other", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "foreign" } } });
  f.emit({ _meta: { "codebuddy.ai": { clientRequestId: "other-prompt" } }, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "another prompt" } } });
  f.emit({ update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Our answer" } } });
  expect(await f.call("poll")).toMatchObject({ phase: "running", text: "Our answer" });
  f.complete(); await vi.waitFor(async () => expect(await f.call("poll")).toMatchObject({ phase: "completed", reason: "end_turn" }));
  f.emit({ update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "A later task" } } });
  f.emit({ type: "permissionRequest", requestId: "later-task", request: {} });
  expect(await f.call("poll")).toMatchObject({ text: "Our answer", pending: [] });
  expect(f.native.mock.calls.filter(call => call[0] === "session:sendMessage")).toHaveLength(1);
  expect(f.native).toHaveBeenCalledWith("session:sendMessage", undefined, "native-chat", [{ type: "text", text: "Only analyze" }], {
    "codebuddy.ai": { requestId: "our-request", clientRequestId: "our-request", emitSyntheticUserPromptLive: true },
  });
  await f.call("release"); expect(f.listeners.size).toBe(0);
});

test.each(["hasActiveTeamMembers", "hasActiveToolCalls"])("refuses to send, rename or delete while native %s is active", async field => {
  const f = fixture(); Object.assign(f.session, { [field]: true });
  for (const operation of ["start", "rename", "delete"]) await expect(f.call(operation, { message: "Wait", title: "Wait" })).rejects.toThrow("busy");
  expect(f.native.mock.calls.every(call => ["auth:getAccount", "session:get"].includes(call[0]))).toBe(true);
});

test("idle native chats are not cancelled and completed prompt promises still require a stop reason", async () => {
  const f = fixture(); expect((await f.call("cancel", { jobId: undefined })).requested).toBe(false);
  expect(await f.call("release")).toEqual({ released: true });
  expect(f.native.mock.calls.some(call => call[0] === "session:cancel")).toBe(false);
  await f.call("start", { message: "A task" }); f.complete("unknown");
  await vi.waitFor(async () => expect(await f.call("poll")).toMatchObject({ phase: "completed", reason: "unknown" }));
});

test("approval selects only an offered allow_once option and rejects expired requests", async () => {
  const f = fixture(); await f.call("start", { message: "A task" });
  f.emit({ type: "permissionRequest", requestId: "permission", request: { options: [{ kind: "allow_always", optionId: "forever" }, { kind: "allow_once", optionId: "once" }], toolCall: { toolCallId: "tool", rawInput: { command: "test" } } } });
  expect((await f.call("poll")).pending).toHaveLength(1);
  await f.call("answer", { requestId: "permission", allow: true });
  expect(f.native).toHaveBeenCalledWith("session:resolvePermission", undefined, "native-chat", "permission", "once");
  await expect(f.call("answer", { requestId: "permission", allow: true })).rejects.toThrow("expired");
  f.emit({ type: "permissionRequest", requestId: "always-only", request: { options: [{ kind: "allow_always", optionId: "forever" }] } });
  await expect(f.call("answer", { requestId: "always-only", allow: true })).rejects.toThrow("one action");
  await f.call("answer", { requestId: "always-only", allow: false });
  expect(f.native).toHaveBeenCalledWith("session:rejectPermission", undefined, "native-chat", "always-only", "Declined in AI Bot");
});

test("cancel verifies the selected task and does not cancel a completed or changed one", async () => {
  const f = fixture(); await f.call("start", { message: "A task" });
  await expect(f.call("cancel", { jobId: "other" })).rejects.toThrow("matches");
  await expect(f.call("cancel", { turnId: "other-turn" })).rejects.toThrow("changed");
  expect((await f.call("cancel")).requested).toBe(true);
  await vi.waitFor(async () => expect((await f.call("poll")).phase).toBe("failed"));
  expect((await f.call("cancel")).requested).toBe(false);
  expect(f.native.mock.calls.filter(call => call[0] === "session:cancel")).toHaveLength(1);
});

test("native progress keeps its turn identity while a new user message invalidates the old stop target", async () => {
  const f = fixture(); f.session.isProcessing = true;
  const eventHistory = [{ update: { sessionUpdate: "user_message_chunk" }, _meta: { "codebuddy.ai": { messageId: "native-turn" } } }];
  Object.assign(f.session, { eventHistory });
  const before = await f.call("inspect"); f.session.lastBackendActivityAt++;
  expect(await f.call("inspect")).toMatchObject({ turnId: before.turnId, activityAt: 2 });
  eventHistory.push({ update: { sessionUpdate: "user_message_chunk" }, _meta: { "codebuddy.ai": { messageId: "new-native-turn" } } });
  await expect(f.call("cancel", { jobId: undefined, turnId: before.turnId })).rejects.toThrow("changed");
  expect(f.native.mock.calls.some(call => call[0] === "session:cancel")).toBe(false);
  expect((await f.call("cancel", { jobId: undefined, turnId: "message:new-native-turn" })).requested).toBe(true);
});
