import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { OFFICEACE_RENDERER } from "./officeace-renderer.ts";
import { createPeerHost } from "./peer-host.ts";
import { createPeerConnection } from "./peer-connection.ts";
import { createPeerCoding } from "./peer-coding.ts";
import { parseCliControl } from "../native-cli-control.ts";

const id = "officeace-desktop", version = "1.11.0", owner = "fixture-owner", origin = "https://127.0.0.1:45550";
function fixture() {
  const row = { id: "local", title: "Original", createdBy: owner, projectPath: "default" };
  const cloud = { ...row, id: "cloud-123", cloudChatId: "123", executionLocation: "cloud", cloudRuntime: "officeace", cloudAgentId: "agent", cloudStatus: "end", lastActiveAt: 123 };
  const state = { owner, row, response: "Our result", cloud, showCloud: false, available: true, eventId: "prompt", cloudQueue: false, active: [] as string[], invocation: "turn", phase: "succeeded", pending: false, queued: false, status: "processing", lost: false, userMessageId: "user" };
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    expect(init).toMatchObject({ mode: "same-origin", credentials: "same-origin", redirect: "error" });
    expect(url.startsWith(origin + "/api/")).toBe(true);
    const path = url.slice(origin.length + 5), body = JSON.parse(String(init.body || "{}"));
    if (path === "islogin") return Response.json({ islogin: true, sessionId: "private-session", userId: state.owner });
    if (path === "threads" && init.method === "POST") {
      if (body.cloudRuntime) {
        expect(body).toEqual({ cloudRuntime: "officeace", title: "New cloud" });
        cloud.title = body.title;
        return Response.json(cloud, { status: 201 });
      }
      row.projectPath = body.projectPath;
      return Response.json(row, { status: 201 });
    }
    if (path === "threads") return Response.json({ threads: [row, ...(state.showCloud ? [cloud] : []), { ...row, id: "next" }, { ...row, id: "cloud-other" }, { ...row, createdBy: "someone" }] });
    if (path === "cloud-chat/status") return Response.json({ available: state.available });
    if (path === "threads/cloud-123/queue") return Response.json({
      activeInvocations: cloud.cloudStatus === "running" ? ["agent"] : [], paused: false, queue: state.cloudQueue ? ["queued"] : [],
    });
    if (path === "threads/cloud-123/cancel" && init.method === "POST") {
      cloud.cloudStatus = "end";
      return Response.json({ ok: true, cloud: true, cancelledAgentIds: [] });
    }
    if (path === "threads/cloud-other") return Response.json({}, { status: 404 });
    if (path === "threads/cloud-123") return Response.json(cloud);
    if (path === "messages?threadId=cloud-123") return Response.json({ messages: [
      { type: "user", id: "a", timestamp: 123, content: "first" },
      { type: "tool", id: "b", timestamp: 124, content: "private" },
      { type: "assistant", id: "c", timestamp: 125, content: "last", thinking: "private" },
    ], events: [{ type: "user.message", id: state.eventId }, "private"], hasMore: true });
    if (path === "threads/local/queue") return Response.json({ activeInvocations: state.active, paused: false, queue: state.queued ? ["next"] : [] });
    if (path === "threads/local/task-progress") return Response.json({ threadId: row.id, taskProgress: {
      agent: { threadId: row.id, agentId: "agent", status: "running", lastInvocationId: state.invocation },
    } });
    if (path === "threads/local/cancel/agent") {
      expect(init.method).toBe("POST");
      if (!state.pending) { state.phase = "canceled"; state.active = []; }
      return Response.json({ ok: true, cancelled: true });
    }
    if (path === "schedule/tasks") return Response.json({ tasks: [] });
    if (path === "connector/hub-threads") return Response.json({ threads: [{ id: "local", externalChatId: "private" }] });
    if (path === "threads/local") {
      if (init.method === "PATCH") row.title = body.title;
      return Response.json(row);
    }
    if (path === "messages") {
      if (body.threadId === cloud.id) {
        expect(init.method).toBe("POST");
        expect(body).toEqual({ content: "Continue", idempotencyKey: expect.any(String), threadId: cloud.id });
        if (state.lost) throw new Error("lost receipt");
        return Response.json(state.status === "queued" ? { status: "queued", entryId: "cloud-queue-123" }
          : { status: "accepted", userMessageId: "cloud-user-123" }, { status: 202 });
      }
      expect(body).toEqual({ content: "Analyze", idempotencyKey: expect.any(String), threadId: row.id });
      if (state.lost) throw new Error("lost receipt");
      return Response.json({ status: state.status, userMessageId: "user", invocationId: "turn", clientRequestId: body.idempotencyKey, entryId: "queue" });
    }
    if (path.startsWith("messages?threadId=local&")) return Response.json({ hasMore: true, messages: [
      { id: "one", timestamp: 10, type: "assistant", content: "text".repeat(400), thinking: "private-thinking", extra: { stream: { invocationId: "other" } } },
      { id: "two", timestamp: 11, type: "assistant", content: state.response, extra: { stream: { invocationId: "turn" } } },
    ] });
    if (path === "invocations/turn" || path === "invocations/next") return Response.json({ id: path.split("/")[1], userId: owner, threadId: row.id, userMessageId: state.userMessageId, status: state.phase, targetAgents: ["agent"] });
    throw new Error(path);
  });
  const invoke = runInNewContext("(" + OFFICEACE_RENDERER + ")", { desktopBridge: { platform: "win32", invoke() {} }, location: { origin }, fetch, AbortSignal });
  const request = async (operation: string, args = {}) => invoke({ operation, args, account: owner, version, officeOrigin: origin });
  return { request, state, fetch };
}
test("OfficeAce exposes only local owned chats and paginates without raw payloads", async () => {
  const { request, state } = fixture();
  expect(await request("probe")).toEqual({ account: owner, version });
  expect((await request("list")).threads.map((v: any) => v.id)).toEqual(["local", "next"]);
  expect((await request("list", { limit: 1 })).nextCursor).toBe("local");
  expect((await request("list", { cursor: "local" })).threads[0].id).toBe("next");
  const sessionId = "local", page = await request("read", { sessionId });
  expect(page.nextCursor).toBe("10:one");
  expect(page.messages[0].nextTextOffset).toBe(900);
  expect(JSON.stringify(page)).not.toContain("private");
  expect((await request("read", { sessionId, messageId: "one", textOffset: 900 })).messages[0].text).toHaveLength(700);
  await expect(request("read", { sessionId: "../other" })).rejects.toThrow("protocol");
  await expect(request("read", { sessionId: "cloud-other" })).rejects.toThrow("protocol");
  await expect(request("start", { sessionId, project: "changed" })).rejects.toThrow("changed");
  state.owner = "other";
  await expect(request("list")).rejects.toThrow("account");
});
test("OfficeAce cloud windows are account-scoped, bounded and never silently replay a cursor", async () => {
  const { request, state, fetch } = fixture(), sessionId = state.cloud.id;
  state.showCloud = true;
  expect(await request("list")).toMatchObject({ complete: false, cloudCoverage: "as-returned-by-desktop" });
  expect((await request("list")).threads[1]).toMatchObject({ id: sessionId, cloud: true, project: "cloud" });
  const page = await request("read", { sessionId, limit: 1 });
  expect(page).toMatchObject({ nextCursor: "125:c", messages: [{ text: "last" }], truncated: true });
  expect(JSON.stringify(page)).not.toContain("private");
  const older = await request("read", { sessionId, cursor: page.nextCursor });
  expect(older.messages).toMatchObject([{ text: "first" }]);
  expect(older.nextCursor).toBeUndefined();
  await expect(request("read", { sessionId, cursor: "111:gone" })).rejects.toThrow("changed");
  for (const op of ["cancel", "delete", "trash-impact", "rename", "start", "poll"]) await expect(request(op, { sessionId })).rejects.toThrow("protocol");
  state.cloud.cloudChatId = "other";
  await expect(request("read", { sessionId })).rejects.toThrow("account");
  state.cloud.cloudChatId = "123"; state.cloud.createdBy = "other";
  await expect(request("read", { sessionId })).rejects.toThrow("account");
  expect(fetch.mock.calls.every(([, init]) => init.method === "GET")).toBe(true);
});
test("OfficeAce never cancels ambiguous agents, a queued replacement or a changed invocation", async () => {
  const { request, state, fetch } = fixture();
  const stop = () => request("cancel", { sessionId: "local", turnId: "turn", agentId: "agent" });
  state.phase = "running"; state.active = ["agent", "another"];
  await expect(stop()).rejects.toThrow("changed");
  state.active = ["agent"]; state.queued = true;
  await expect(stop()).rejects.toThrow("changed");
  state.queued = false; state.invocation = "next";
  await expect(stop()).rejects.toThrow("changed");
  expect(fetch.mock.calls.every(([, init]) => init.method === "GET")).toBe(true);
  state.invocation = "turn"; state.pending = true;
  expect(await stop()).toEqual({ requested: true, stopped: false });
});
test("OfficeAce host uses desktop permissions, exact invocations and never repeats an uncertain send", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "officeace-test-")), signal = AbortSignal.timeout(15000);
  const { request, state, fetch } = fixture();
  let server: unknown, denied = false, alive = true;
  const use = createPeerConnection({ id, supported: true, dataDir, server: () => server, discover: () => ({ id, executable: "fixture", version }),
    config: { add: (_: string, spec: unknown) => { server = spec; return { body: {} }; }, remove: () => { server = undefined; return { body: {} }; } } as any,
    connect: async () => ({ identity: await request("probe"), bridge: { request, get alive() { return alive; }, closed: false, disconnect() { alive = false; }, dispose() { alive = false; }, async reconnect() {} } }) });
  const bot = () => ({ id: "bot", mcpServers: denied ? [] : [id] });
  const host = createPeerHost({ connections: { [id]: use } as any, origin, bot, mint: () => "fixture", canClaim: () => true });
  try {
    use.start(randomUUID());
    await vi.waitFor(() => expect(use.status().connected).toBe(true));
    const capability = { botId: "bot", threadId: "chat", generation: "one", desktopAppId: id, desktopRevision: use.revision() } as const;
    const tools = await host.handle({ method: "tools/list" }, capability, () => {}, signal);
    expect(tools.tools?.map(t => t.name)).toEqual(["DESKTOP_SESSION_LIST", "DESKTOP_SESSION_READ"]);
    const coding = createPeerCoding({ host, bot, dataDir }), parent = { botId: "bot" } as any;
    const run = (create = false) => coding.run(id, "Analyze", parent, signal, async () => ({ behavior: "deny" }), undefined, undefined, create ? { create, projectPath: dataDir } : { threadId: "local" });
    await expect(run()).rejects.toThrow("Bind");
    const result = await run(true);
    expect(JSON.parse(result.text)).toMatchObject({ status: "completed", response: "Our result", turnId: "turn" });
    const target = { application: id, threadId: "local" } as const;
    const status = JSON.parse((await coding.control!({ ...target, action: "status" }, parent, signal, async () => false)).text);
    expect(status.lastTurn).toEqual({ turnId: "turn", status: "completed" });
    const rename = { ...target, action: "rename", sessionKey: status.sessionKey, title: "New" } as const;
    await expect(coding.control!(rename, parent, signal, async () => false)).rejects.toThrow("Permission denied");
    expect((await coding.control!(rename, parent, signal, async () => true)).ok).toBe(true);
    expect(state.row.title).toBe("New");
    for (const action of ["delete", "interrupt"]) expect(parseCliControl({ ...target, action })).toBeNull();
    expect(parseCliControl({ ...target, action: "interrupt", sessionKey: status.sessionKey, runtimeKey: status.runtimeKey })).toBeTruthy();
    const check = async () => JSON.parse((await coding.control!({ ...target, action: "status" }, parent, signal, async () => false)).text);
    const approve = vi.fn(async () => true);
    const impact = await coding.control!({ ...target, action: "delete", sessionKey: (await check()).sessionKey }, parent, signal, approve);
    expect(JSON.parse(impact.text)).toMatchObject({ status: "blocked", reason: "impact-unverified", observedSchedules: 0, observedHubs: 1 });
    expect(impact.text).not.toContain("private");
    expect(approve).not.toHaveBeenCalled();
    expect(fetch.mock.calls.some(([,init]) => init.method === "DELETE")).toBe(false);
    const list = await coding.conversations!({ application: id, action: "list" }, parent, signal);
    expect(JSON.parse(list.text).complete).toBe(false);
    await expect(coding.conversations!({ ...target, action: "bind", threadId: state.cloud.id }, parent, signal)).rejects.toThrow("cannot be bound");
    state.active = ["agent"]; state.phase = "running";
    const active = await check();
    expect(active).toMatchObject({ status: "running", turnId: "turn", agentId: "agent" });
    const stop = { ...target, action: "interrupt", sessionKey: active.sessionKey, runtimeKey: active.runtimeKey } as const;
    await expect(coding.control!(stop, parent, signal, async () => false)).rejects.toThrow("Permission denied");
    await expect(coding.control!(stop, parent, signal, async () => { state.invocation = "next"; return true; })).rejects.toThrow("changed");
    state.invocation = "turn";
    expect(JSON.parse((await coding.control!(stop, parent, signal, approve)).text)).toEqual({ status: "stopped", turnId: "turn" });
    expect(approve).toHaveBeenCalledWith(expect.objectContaining({ agentId: "agent", turnId: "turn" }));
    expect(fetch.mock.calls.filter(([url]) => url.includes("/cancel"))).toHaveLength(1);
    state.phase = "succeeded";
    state.userMessageId = "foreign";
    expect(JSON.parse((await run()).text).status).toBe("unverified");
    state.status = "queued";
    expect(JSON.parse((await run()).text).status).toBe("queued");
    state.lost = true;
    expect(JSON.parse((await run()).text).status).toBe("unverified");
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/api/messages"))).toHaveLength(4);
    const create = { application: id, action: "cloud_create", title: "New cloud" } as const;
    expect(parseCliControl(create)).toEqual(create);
    expect(parseCliControl({ ...create, application: "trae-cn-desktop" })).toBeNull();
    expect(parseCliControl({ ...create, message: "auto" })).toBeNull();
    await expect(coding.control!(create, parent, signal, async () => false)).rejects.toThrow("Permission denied");
    state.available = false;
    expect((await coding.control!(create, parent, signal, approve)).ok).toBe(false);
    expect(state.cloud.title).toBe("Original");
    state.available = true;
    expect(JSON.parse((await coding.control!(create, parent, signal, approve)).text)).toMatchObject({ status: "created", sessionId: state.cloud.id });
    const cloudTarget = { application: id, threadId: state.cloud.id } as const;
    const inspect = async () => JSON.parse((await coding.control!({ ...cloudTarget, action: "status" }, parent, signal, approve)).text);
    const idle = await inspect();
    expect(idle).toMatchObject({ status: "idle", cloudAction: "cloud_send" });
    expect(JSON.stringify(idle)).not.toContain(state.eventId);
    const send = { ...cloudTarget, action: "cloud_send", message: "Continue", sessionKey: idle.sessionKey, runtimeKey: idle.runtimeKey } as const;
    expect(parseCliControl(send)).toEqual(send);
    expect(parseCliControl({ ...send, threadId: "local" })).toBeNull();
    await expect(coding.control!(send, parent, signal, async () => false)).rejects.toThrow("Permission denied");
    const post = async () => JSON.parse((await coding.control!(send, parent, signal, approve)).text);
    expect(await post()).toMatchObject({ status: "unverified" });
    state.lost = false;
    expect(await post()).toMatchObject({ status: "queued" });
    state.status = "accepted";
    expect(await post()).toMatchObject({ status: "accepted", messageId: "cloud-user-123" });
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/api/messages"))).toHaveLength(7);
    state.cloud.cloudStatus = "running";
    state.cloudQueue = true;
    expect((await inspect()).cloudAction).toBeUndefined();
    state.cloudQueue = false;
    state.cloud.cloudAgentId = "different";
    expect((await inspect()).cloudAction).toBeUndefined();
    state.cloud.cloudAgentId = "agent";
    const running = await inspect();
    expect(running).toMatchObject({ status: "running", cloudAction: "cloud_stop" });
    const cancel = { ...cloudTarget, action: "cloud_stop", sessionKey: running.sessionKey, runtimeKey: running.runtimeKey } as const;
    expect(parseCliControl({ ...cancel, runtimeKey: undefined })).toBeNull();
    await expect(coding.control!(cancel, parent, signal, async () => { state.eventId = "replacement"; return true; })).rejects.toThrow("changed");
    const fresh = { ...cancel, runtimeKey: (await inspect()).runtimeKey };
    expect(JSON.parse((await coding.control!(fresh, parent, signal, approve)).text)).toMatchObject({ status: "stop-requested", observedInactive: true });
    expect(approve).toHaveBeenCalledWith(expect.objectContaining({ scope: "entire cloud chat", threadId: state.cloud.id, account: owner }));
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/cloud-123/cancel"))).toHaveLength(1);
    denied = true;
    await expect(coding.control!(create, parent, signal, approve)).rejects.toThrow("cannot access");
    await expect(run()).rejects.toThrow("cannot access");
    use.disconnect();
    expect(use.status().connected).toBe(false);
    expect(server).toBeUndefined();
  } finally { use.close(); rmSync(dataDir, { recursive: true, force: true }); }
});

test("OfficeAce keeps waiting and progressing turns live and preserves answers up to 32,000 characters", async () => {
  const { state, request } = fixture();
  const poll = () => request("poll", { sessionId: "local", turnId: "turn", messageId: "user" });
  state.phase = "wait_user";
  expect(await poll()).toMatchObject({ phase: "running", nativeApproval: true });
  state.phase = "running";
  expect(await poll()).toMatchObject({ phase: "running", progress: "running" });
  state.invocation = "other";
  expect(await poll()).not.toHaveProperty("progress");
  state.phase = "succeeded"; state.response = "x".repeat(30000);
  expect((await poll()).text).toBe(state.response);
  state.response = "x".repeat(32001);
  expect(await poll()).toMatchObject({ text: "x".repeat(32000), truncated: true });
});
