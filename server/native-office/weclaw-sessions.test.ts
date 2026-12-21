import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test, vi } from "vitest";
import { anchorFromFile, writeAnchor } from "./weclaw-history.ts";
import { createHistoryDatabase } from "../testing/weclaw-history.ts";
import { startFakeOfficeCli } from "../testing/fake-office-cli.ts";
import { exactTaskStatus, WeclawSessions } from "./weclaw-sessions.ts";
import { weclawAgentSession } from "./weclaw-runtime.ts";
import { isNativeOfficeWrite } from "../../shared/native-office.ts";
import { createWeclawMappingTable } from "../testing/weclaw-desktop.ts";

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => { vi.unstubAllEnvs(); for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });
async function fixture() {
  const state = { account: "fixture-user", runtime: "owned-runtime", status: "idle" as string, abortIdle: true, loseSend: false, advertiseStatus: true, links: [{ agentId: "fixture-agent", groupId: "default", sessionId: "ses_fixture", directory: "C:/fixture" }], posts: [] as Array<{ path: string; body: unknown }>, sent: "", changeAccount: false, history: [
    { info: { id: "msg_old", sessionID: "ses_fixture", role: "assistant", parentID: "msg_unrelated", finish: "stop", time: { created: 1, completed: 2 } }, parts: [{ type: "text", text: "Unrelated completed work" }] },
    { info: { id: "msg_user", sessionID: "ses_fixture", role: "user", time: { created: 3 } }, parts: [{ type: "text", text: "User task" }] },
    { info: { id: "msg_reply", sessionID: "ses_fixture", role: "assistant", parentID: "msg_user", finish: "stop", time: { created: 4, completed: 5 } }, parts: [{ type: "reasoning", text: "private reasoning" }, { type: "text", text: "Actual result" }] },
  ] };
  const protocol = { history: undefined as unknown, directories: [] as (string | null)[], abortState: "idle", nativeReads: 0 };
  const server = createServer(async (req, res) => {
    let bytes = ""; for await (const part of req) bytes += part;
    const path = new URL(req.url!, "http://127.0.0.1").pathname;
    const reply = (value: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(value)); };
    if (req.method === "POST") state.posts.push({ path, body: bytes ? JSON.parse(bytes) : undefined });
    if (path === "/doc") return reply({ paths: {
      "/session": { get: {}, post: {} }, ...(state.advertiseStatus ? { "/session/status": { get: {} } } : {}),
      "/session/{sessionID}/message": { get: {} }, "/session/{sessionID}/prompt_async": { post: {} }, "/session/{sessionID}/abort": { post: {} },
    } });
    if (path === "/session") return reply(req.method === "POST" ? { id: "ses_created", title: "Created", directory: "C:/fixture" } : [{ id: "ses_fixture", title: "Fixture", directory: "C:/fixture" }]);
    if (path === "/session/status") {
      protocol.directories.push(new URL(req.url!, "http://localhost").searchParams.get("directory"));
      if (state.status === "offline") { res.statusCode = 503; return reply({}); }
      return reply(state.status === "missing" ? {} : { ses_fixture: { type: state.status } });
    }
    if (path.endsWith("/messages") && protocol.history !== undefined) return reply(protocol.history);
    if (path === "/v1/agents") { state.links.push({ agentId: "created-agent", groupId: "default", sessionId: "ses_created", directory: "C:/fixture" }); res.statusCode = 201; return reply({ agent_id: "created-agent", project_dir: "C:/fixture" }); }
    if (path === "/v1/agents/fixture-agent/chat") { state.sent = JSON.parse(bytes).trace_id; if (state.loseSend) return req.socket.destroy(); return reply({ ok: true, agent_id: "fixture-agent", trace_id: state.sent, session_id: "ses_fixture" }); }
    if (path.endsWith("/message")) { protocol.nativeReads++; if (state.changeAccount) state.account = "another-account"; return reply(state.history); }
    if (path.endsWith("/abort")) { if (state.abortIdle) state.status = protocol.abortState; return reply(true); }
    if (path.endsWith("/prompt_async")) { state.sent = JSON.parse(bytes).messageID; if (state.loseSend) return req.socket.destroy(); res.statusCode = 204; return res.end(); }
    res.statusCode = 404; res.end();
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const client = new WeclawSessions({ executable: "owned-fixture-cli", account: "fixture-user", interactive: true, runner: { run: async () => JSON.stringify({ account: state.account, env: "pro" }) }, locate: async () => ({ origin, identity: state.runtime }), mapping: () => ({ sessionId: "ses_fixture", directory: "C:/fixture" }), gateway: async () => ({ state: "verified", origin, identity: "owned-bridge", env: "pro" }), links: () => state.links });
  return { state, client, origin, protocol };
}
const signal = () => new AbortController().signal;

test("a new history parser cannot switch sessions or expand a page", async () => {
  const { switchConnector } = await import("../connector-packages/runtime.ts");
  const f = await fixture(), read = () => f.client.call("WECLAW_SESSION_READ", { sessionId: "ses_fixture", limit: 2 }, signal());
  const install = (limit: number) => switchConnector("weclaw", {
    instance: String(limit), tools: ["discover", "session"], config: { service: "weclaw", transport: "native" },
    adapter: `(op, input) => op === "history" ? input.fields[0] : ${limit}`,
  });
  f.protocol.history = { sessionId: "ses_fixture", messages: f.state.history };
  try {
    await expect(read()).rejects.toMatchObject({ reason: "unsupported-schema" });
    install(1);
    await expect(read()).resolves.toMatchObject({ nextOffset: 1, messages: [{ id: "msg_reply", text: "Actual result" }] });
    f.protocol.history = { sessionId: "ses_other", messages: f.state.history };
    await expect(read()).rejects.toMatchObject({ reason: "unsupported-schema" });
    install(3);
    await expect(read()).rejects.toThrow();
    switchConnector("weclaw", null);
    await expect(read()).rejects.toThrow("disabled");
    expect(f.state.posts).toHaveLength(0);
  } finally { switchConnector("weclaw", undefined); }
});

test("native history is paged, local-profile scoped and excludes reasoning/tool payloads", async () => {
  const f = await fixture(), value = await f.client.call("WECLAW_SESSION_READ", { sessionId: "ses_fixture", limit: 1 }, signal());
  expect(value).toMatchObject({ scope: "local-profile", nextOffset: 1, messages: [{ id: "msg_reply", text: "Actual result" }] }); expect(JSON.stringify(value)).not.toContain("private reasoning"); expect(f.state.posts).toHaveLength(0);
});
test("agent mapping or an unrelated completed message never proves a task trace completed", async () => {
  const f = await fixture();
  expect(await f.client.call("WECLAW_TASK_STATUS", { agentId: "default", traceId: "trace-old" }, signal())).toMatchObject({ correlation: "agent-session-only", status: "unknown", completion: "unverified" });
  expect(await f.client.call("WECLAW_TASK_STATUS", { sessionId: "ses_fixture", messageId: "msg_missing" }, signal())).toMatchObject({ status: "unknown", correlation: "none" });
  expect(await f.client.call("WECLAW_TASK_STATUS", { sessionId: "ses_fixture", messageId: "msg_user" }, signal())).toMatchObject({ status: "completed", correlation: "exact-message", replies: [{ text: "Actual result" }] });
});

test.each(["lab", undefined])("an unverified %s environment cannot read the fixed pro agent mapping", async env => {
  const f = await fixture(), mapping = vi.fn(() => ({ sessionId: "ses_fixture", directory: "C:/fixture" }));
  const client = new WeclawSessions({ executable: "owned-fixture-cli", account: "fixture-user", runner: { run: async () => JSON.stringify({ account: "fixture-user", env }) }, locate: async () => ({ origin: f.origin, identity: "owned-runtime" }), mapping });
  await expect(client.call("WECLAW_TASK_STATUS", { agentId: "default" }, signal())).rejects.toMatchObject({ reason: "status-unsupported", preflight: true });
  expect(mapping).not.toHaveBeenCalled();
  expect(await client.call("WECLAW_TASK_STATUS", { sessionId: "ses_fixture", messageId: "msg_user" }, signal())).toMatchObject({ status: "completed", correlation: "exact-message" });
  await client.close();
});

test("older versions without live status can return an exact completed message but cannot send", async () => {
  const f = await fixture(); f.state.advertiseStatus = false;
  expect(await f.client.call("WECLAW_TASK_STATUS", { sessionId: "ses_fixture", messageId: "msg_user" }, signal())).toMatchObject({ status: "completed", sessionStatus: "unknown", correlation: "exact-message" });
  await expect(f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "Do not send" }, signal())).rejects.toMatchObject({ reason: "status-unsupported", preflight: true });
  expect(f.state.posts).toHaveLength(0);
});
test("verified sparse status is idle for a list, single session and send, never proof of completion", async () => {
  const f = await fixture(); f.state.status = "missing";
  expect(await f.client.call("WECLAW_SESSION_LIST", {}, signal())).toMatchObject({ sessions: [{ sessionStatus: "idle" }] });
  expect(await f.client.call("WECLAW_TASK_STATUS", { sessionId: "ses_fixture" }, signal())).toMatchObject({ sessionStatus: "idle", status: "unknown", completion: "unverified" });
  expect(f.protocol.directories).toEqual(["C:/fixture", "C:/fixture"]);
  expect(await f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "Do it" }, signal())).toMatchObject({ status: "accepted", completion: "unverified" });
  expect(f.state.posts).toHaveLength(1);
});
test.each(["offline", "invalid"])("a %s status response cannot be mistaken for a valid empty snapshot", async status => {
  const f = await fixture(); f.state.status = status;
  expect(await f.client.call("WECLAW_SESSION_LIST", {}, signal())).toMatchObject({ sessions: [{ sessionStatus: "unknown" }] });
  expect(await f.client.call("WECLAW_TASK_STATUS", { sessionId: "ses_fixture", messageId: "msg_user" }, signal())).toMatchObject({ sessionStatus: "unknown", status: "completed" });
  await expect(f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "Do it" }, signal())).rejects.toMatchObject({ preflight: true });
  expect(f.state.posts).toHaveLength(0);
});
test("unknown gateway submissions retain their dispatch trace without retry", async () => {
  const f = await fixture();
  f.state.status = "idle"; f.state.loseSend = true;
  const value = await f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "Do it" }, signal());
  expect(value).toMatchObject({ status: "unknown", traceId: f.state.sent }); expect(f.state.posts).toHaveLength(1);
});
test("gateway items support pagination and exact results without leaking non-text parts", async () => {
  const f = await fixture(), sessionId = "ses_fixture";
  f.protocol.history = { sessionId, items: f.state.history };
  f.state.history[2]!.parts.push(...["tool", "file", "step-start", "patch", "snapshot", "retry", "future"].map(type => ({ type, text: "secret" })));
  const page = await f.client.call("WECLAW_SESSION_READ", { sessionId, limit: 1 }, signal());
  expect(page).toMatchObject({ historySource: "desktop-gateway", nextOffset: 1, messages: [{ text: "Actual result" }] });
  const task = await f.client.call("WECLAW_TASK_STATUS", { sessionId, messageId: "msg_user" }, signal());
  expect(task).toMatchObject({ status: "completed", replies: [{ text: "Actual result" }] });
  expect(JSON.stringify([page, task])).not.toMatch(/secret|private reasoning/);
  f.protocol.history = { sessionId, items: [] };
  expect(await f.client.call("WECLAW_SESSION_READ", { sessionId }, signal())).toMatchObject({ messages: [], nextOffset: null });
  expect(f.protocol.nativeReads).toBe(0);
});
test("foreign envelopes, messages and parts cannot fall through to a different history source", async () => {
  const f = await fixture(), sessionId = "ses_fixture";
  const user = f.state.history[1]!;
  for (const value of [{ sessionId: "ses_other", items: [] }, { sessionId, items: [{ ...user, info: { ...user.info, sessionID: "ses_other" } }] },
    [{ ...user, parts: [{ type: "text", sessionID: "ses_other" }] }], [{ ...user, parts: [{ type: "text", messageID: "msg_other" }] }], { items: [] }]) {
    f.protocol.history = value;
    await expect(f.client.call("WECLAW_SESSION_READ", { sessionId }, signal())).rejects.toMatchObject({ reason: "unsupported-schema" });
  }
  expect(f.protocol.nativeReads).toBe(0);
});
test("only an exact aborted assistant reply distinguishes interruption from an error", async () => {
  const f = await fixture(), sessionId = "ses_fixture";
  const answer = f.state.history[2]!;
  for (const [name, status] of [["MessageAbortedError", "interrupted"], ["OtherError", "failed"]]) {
    f.protocol.history = { sessionId, items: [f.state.history[1], { ...answer, info: { ...answer.info, error: { name } } }] };
    expect(await f.client.call("WECLAW_TASK_STATUS", { sessionId, messageId: "msg_user" }, signal())).toMatchObject({ status, correlation: "exact-message" });
    expect(await f.client.call("WECLAW_TASK_STATUS", { sessionId, traceId: "other" }, signal())).toMatchObject({ status: "unknown" });
  }
});
test("a fresh native interruption event and idle recheck corroborate a single session abort", async () => {
  const office = await startFakeOfficeCli();
  cleanups.push(() => office.close());
  office.native.events = true;
  office.native.status = "busy";
  const client = new WeclawSessions({ executable: "owned-fixture-cli", account: "fixture-user", runner: { run: async () => JSON.stringify({ account: "fixture-user" }) },
    locate: async () => ({ origin: office.origin, identity: "fixture" }) });
  cleanups.push(() => client.close());
  const target = { sessionId: "ses_fixture" };
  await client.call("WECLAW_TASK_STATUS", target, signal());
  await vi.waitFor(() => expect(office.native.opened).toBe(1));
  const result = client.call("WECLAW_SESSION_STOP", target, signal());
  await vi.waitFor(() => expect(office.native.calls.filter(row => row.method === "POST")).toHaveLength(1));
  office.emit({ type: "session.error", properties: { sessionID: target.sessionId, error: { name: "MessageAbortedError" } } });
  office.emit({ type: "session.idle", properties: { sessionID: target.sessionId } });
  expect(await result).toMatchObject({ status: "session-idle", stopVerified: true });
  expect(office.native.calls.filter(row => row.method === "POST")).toHaveLength(1);
});
test("sparse idle after abort reports session inactivity without claiming trace cancellation", async () => {
  const f = await fixture(); f.protocol.abortState = "missing"; f.state.status = "busy";
  expect(await f.client.call("WECLAW_SESSION_STOP", { sessionId: "ses_fixture" }, signal()))
    .toMatchObject({ status: "session-idle", sessionStatus: "idle", stopVerified: false });
  expect(f.state.posts).toHaveLength(1);
});
test("session abort requires verified idle rather than merely an accepted request", async () => {
  const f = await fixture(); f.state.status = "busy"; f.state.abortIdle = false;
  expect(await f.client.call("WECLAW_SESSION_STOP", { sessionId: "ses_fixture" }, signal())).toMatchObject({ status: "unknown", sessionStatus: "busy" });
  f.state.abortIdle = true;
  expect(await f.client.call("WECLAW_SESSION_STOP", { sessionId: "ses_fixture" }, signal())).toMatchObject({ status: "session-idle", sessionStatus: "idle" }); expect(f.state.posts).toHaveLength(2);
});
test("account changes discard read results and relative project creation never POSTs", async () => {
  const f = await fixture(); f.state.changeAccount = true;
  await expect(f.client.call("WECLAW_SESSION_READ", { sessionId: "ses_fixture" }, signal())).rejects.toThrow(/account or environment changed/);
  f.state.account = "fixture-user";
  await expect(f.client.call("WECLAW_SESSION_CREATE", { directory: "relative/fixture", title: "New" }, signal())).rejects.toMatchObject({ reason: "target-mismatch", preflight: true }); expect(f.state.posts).toHaveLength(0);
});
test("native creation returns the vendor ID, and every session write remains an office hard-confirm operation", async () => {
  const f = await fixture(); expect(await f.client.call("WECLAW_SESSION_CREATE", { title: "New" }, signal())).toMatchObject({ status: "created", agentId: "created-agent", sessionId: "ses_created", directory: "C:/fixture" });
  for (const name of ["WECLAW_SESSION_CREATE", "WECLAW_SESSION_SEND", "WECLAW_SESSION_STOP"]) expect(isNativeOfficeWrite(`weclaw__${name}`)).toBe(true);
  expect(isNativeOfficeWrite("WECLAW_TASK_STATUS")).toBe(false);
});
test("the native AgentSession mapping is queried read-only without changing the vendor database", () => {
  const directory = mkdtempSync(join(tmpdir(), "aibot-weclaw-map-")); cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
  vi.stubEnv("USERPROFILE", directory); const folder = join(directory, ".local/share/weclaw"); mkdirSync(folder, { recursive: true }); const file = join(folder, "session-pro.db");
  const database = new DatabaseSync(file); createWeclawMappingTable(database); database.prepare('INSERT INTO AgentSession (agent_id, session_id, directory, groupId) VALUES (?, ?, ?, ?)').run("default", "ses_fixture", "C:/fixture", "default"); database.close();
  const before = readFileSync(file); expect(weclawAgentSession("default")).toEqual({ sessionId: "ses_fixture", directory: "C:/fixture" }); expect(readFileSync(file)).toEqual(before);
});

const message = (id: string, role: "user" | "assistant", created: number, extra: Record<string, unknown> = {}) => ({ info: { id, sessionID: "ses_fixture", role, time: { created }, ...extra }, parts: [{ type: "text", text: id }] });

test("exact message state stays independent from session busy and from other replies", () => {
  const completed = message("msg_reply", "assistant", 4, { parentID: "msg_user", finish: "stop", time: { created: 4, completed: 5 } });
  const user = message("msg_user", "user", 3);
  const missing = exactTaskStatus([user, completed], "msg_missing", new Set());
  expect(missing).toMatchObject({ status: "unknown", correlation: "none" });
  expect(exactTaskStatus([user, completed], undefined, new Set(["msg_user"]))).toMatchObject({ status: "unknown", correlation: "none" });
  const tool = message("msg_tool", "assistant", 6, { parentID: "msg_user" });
  const failed = message("msg_bad", "assistant", 2, { parentID: "msg_user", error: { name: "tool" }, time: { created: 2 } });
  expect(exactTaskStatus([completed, tool, user], "msg_user", new Set()).status).toBe("unknown");
  expect(exactTaskStatus([user, message("msg_earlier", "assistant", 3, { parentID: "msg_user" }), completed], "msg_user", new Set()).status).toBe("completed");
  expect(exactTaskStatus([failed, user], "msg_user", new Set(["msg_user"])).status).toBe("failed");
  expect(exactTaskStatus([completed, failed, user], "msg_user", new Set()).status).toBe("unknown");
  expect(exactTaskStatus([user, tool], "msg_user", new Set(["msg_tool"])).status).toBe("running");
  expect(exactTaskStatus([user], "msg_user", new Set()).status).toBe("unknown");
});

test("a busy session does not make a missing message running, while an exact completed message can stay completed", async () => {
  const f = await fixture(); f.state.status = "busy";
  expect(await f.client.call("WECLAW_TASK_STATUS", { sessionId: "ses_fixture", messageId: "msg_missing" }, signal())).toMatchObject({ status: "unknown", sessionStatus: "busy", correlation: "none" });
  expect(await f.client.call("WECLAW_TASK_STATUS", { sessionId: "ses_fixture", messageId: "msg_user" }, signal())).toMatchObject({ status: "completed", sessionStatus: "busy" });
});

test("only activity for the exact message is running, and a live failure never reads saved history", async () => {
  const f = await fixture(); f.state.history = [f.state.history[1]];
  const running = new WeclawSessions({ executable: "owned-fixture-cli", account: "fixture-user", runner: { run: async () => JSON.stringify({ account: "fixture-user" }) }, locate: async () => ({ origin: f.origin, identity: "owned-runtime" }), activity: (_session, id) => id === "msg_user" });
  expect(await running.call("WECLAW_TASK_STATUS", { sessionId: "ses_fixture", messageId: "msg_user" }, signal())).toMatchObject({ status: "unknown", sessionStatus: "idle" });
  f.state.status = "busy";
  expect(await running.call("WECLAW_TASK_STATUS", { sessionId: "ses_fixture", messageId: "msg_user" }, signal())).toMatchObject({ status: "running", sessionStatus: "busy" });
  const calls = { history: 0 };
  const live = new WeclawSessions({ executable: "owned-fixture-cli", account: "fixture-user", runner: { run: async () => JSON.stringify({ account: "fixture-user" }) }, locate: async () => { throw Object.assign(new Error("offline"), { availability: true }); }, gatewayHistory: async () => { calls.history += 1; return { sessions: [] }; } });
  await expect(live.call("WECLAW_SESSION_LIST", { source: "live" }, signal())).rejects.toThrow(/could not be identified/);
  expect(calls.history).toBe(0);
});

test("saved history is readable while the service is closed and does not claim a live status", async () => {
  const directory = mkdtempSync(join(tmpdir(), "aibot-weclaw-saved-")); cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
  const profile = join(directory, ".local", "share", "weclaw"), dataDir = join(directory, "data");
  mkdirSync(profile, { recursive: true }); vi.stubEnv("USERPROFILE", directory); vi.stubEnv("AI_BOT_DATA_DIR", dataDir);
  const database = join(profile, "opencode.db"); createHistoryDatabase(database);
  const writer = new DatabaseSync(database);
  writer.prepare("INSERT INTO session (id, title, directory, time_created, time_updated) VALUES (?, ?, ?, ?, ?)").run("ses_fixture", "Saved", "C:/fixture", 3, 5);
  writer.prepare("INSERT INTO message (id, session_id, role, parent_id, finish, error, time_created, time_completed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run("msg_user", "ses_fixture", "user", null, null, null, 3, null);
  writer.prepare("INSERT INTO message (id, session_id, role, parent_id, finish, error, time_created, time_completed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run("msg_reply", "ses_fixture", "assistant", "msg_user", "stop", null, 4, 5);
  writer.prepare("INSERT INTO part (id, message_id, type, text) VALUES (?, ?, ?, ?)").run("part_text", "msg_reply", "text", "Actual result");
  writer.prepare("INSERT INTO part (id, message_id, type, text) VALUES (?, ?, ?, ?)").run("part_reason", "msg_reply", "reasoning", "private reasoning");
  writer.close();
  writeAnchor(dataDir, anchorFromFile({ account: "fixture-user", installPath: "owned-fixture-cli", databasePath: database, verifiedAt: "2026-12-09T09:55:00.000Z" }));
  let probed = 0;
  const client = new WeclawSessions({ executable: "owned-fixture-cli", account: "fixture-user", dataDir, runner: { run: async () => { probed += 1; throw new Error("offline"); } }, locate: async () => { probed += 1; throw new Error("offline"); } });
  const saved = await client.call("WECLAW_SESSION_READ", { source: "saved", sessionId: "ses_fixture" }, signal());
  expect(probed).toBe(0);
  expect(saved).toMatchObject({ source: "saved-db", freshness: "saved-history", accountVerification: "cached", sessionStatus: "unknown", messages: [{ id: "msg_user" }, { id: "msg_reply", finish: "stop", text: "Actual result" }] });
  expect(JSON.stringify(saved)).not.toContain("private reasoning");
  await expect(client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "offline" }, signal())).rejects.toThrow(/could not be reached|offline/);
  await expect(new WeclawSessions({ executable: "owned-fixture-cli", account: "fixture-user", dataDir: join(directory, "empty"), runner: { run: async () => "{\"account\":\"fixture-user\"}" }, locate: async () => { throw new Error("offline"); } }).call("WECLAW_SESSION_LIST", { source: "saved" }, signal())).rejects.toMatchObject({ reason: "offline-source-unverified" });
  const offline = new WeclawSessions({ executable: "owned-fixture-cli", account: "fixture-user", dataDir, runner: { run: async () => { throw new Error("offline"); } }, locate: async () => { throw new Error("offline"); } });
  expect(await offline.call("WECLAW_SESSION_LIST", { source: "auto" }, signal())).toMatchObject({ source: "saved-db", sessions: [{ id: "ses_fixture" }] });
});

test("a confirmed gateway account mismatch stops the request without reading history", async () => {
  const history = vi.fn(async () => ({ sessions: [{ id: "ses_other" }] }));
  const client = new WeclawSessions({ executable: "owned-fixture-cli", account: "fixture-user", runner: { run: async () => JSON.stringify({ account: "fixture-user" }) }, locate: async () => ({ origin: "http://127.0.0.1:9", identity: "owned-runtime" }), gateway: async () => ({ state: "rejected", reason: "account-mismatch" }), gatewayHistory: history });
  await expect(client.call("WECLAW_SESSION_LIST", {}, signal())).rejects.toMatchObject({ reason: "account-mismatch" });
  expect(history).not.toHaveBeenCalled();
});
