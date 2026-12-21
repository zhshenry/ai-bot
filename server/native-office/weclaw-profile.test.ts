import { mkdirSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test, vi } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";
import { createWeclawChatTable, createWeclawMappingTable } from "../testing/weclaw-desktop.ts";
import { WeclawSessions } from "./weclaw-sessions.ts";
import { weclawIdentity } from "./meeting-content.ts";
import { WeclawLedger } from "./weclaw-tracking.ts";
import { watchGateway } from "./weclaw-monitor.ts";

const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); vi.unstubAllEnvs(); });
const owner = { account: "owner", env: "pro", uuid: "uuid~One" };
const link = { agentId: "a", groupId: "group", sessionId: "ses_a", directory: "C:/project" };
const me = "│ User ID : owner │\r\n│ UUID : uuid~One │\n│ Env : pro │";

function fixture() {
  const base = resolve(".aibot-scratch/verify-tools");
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, "employee-"));
  cleanup.push(() => removeTempDir(root));
  const roaming = join(root, "Roaming"), folder = join(roaming, "weclaw-desktop/sqlite/pro"), local = join(root, ".local/share/weclaw");
  vi.stubEnv("USERPROFILE", root); vi.stubEnv("APPDATA", roaming);
  mkdirSync(folder, { recursive: true }); mkdirSync(join(local, "opencode"), { recursive: true });
  const home = new DatabaseSync(join(folder, "home.sqlite"));
  const db = new DatabaseSync(join(local, "opencode/opencode.db"));
  const mapping = new DatabaseSync(join(local, "session-pro.db"));
  cleanup.push(() => { home.close(); db.close(); mapping.close(); });
  createWeclawChatTable(home); createWeclawMappingTable(mapping);
  home.exec(`PRAGMA journal_mode=WAL;
    INSERT INTO Chat(Id,Uuid,Title,TypeId) VALUES ('a','uuid~One','renamed','a'),('b','two','secret','b'),('c','uuid~One','old','c');
    CREATE TABLE ChatDetail(Id TEXT,ChatId TEXT,Uuid TEXT,Type INT,CreateTime TEXT,Content TEXT,SkillName TEXT, IsUpload INT, SearchText TEXT, UpdateTime TEXT, PRIMARY KEY(Id,Type));
  `);
  for (const [id, chat, uuid, body] of [["m", "c", owner.uuid, "visible"], ["n", "c", "two", "secret"], ["o", "orphan", owner.uuid, "orphan"]]) {
    home.prepare("INSERT INTO ChatDetail(Id,ChatId,Uuid,Type,CreateTime,Content) VALUES(?,?,?,2,'2026',?)").run(id!, chat!, uuid!, JSON.stringify({ chatID: chat, content: [{ parts: [{ type: "text", text: body }, { type: "reasoning", text: "secret" }, { type: "tool", state: { output: "secret" } }] }] }));
  }
  mapping.exec("INSERT INTO AgentSession(agent_id,groupId,session_id,directory) VALUES ('a','group','ses_a','C:/project'),('b','default','ses_b','C:/other')");
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE session(id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, directory TEXT,title TEXT,time_created INTEGER,time_updated INTEGER,model TEXT,time_archived INTEGER);
    CREATE TABLE message(id TEXT PRIMARY KEY,session_id TEXT,time_created INTEGER,time_updated INTEGER,data TEXT);
    CREATE TABLE part(id TEXT PRIMARY KEY,message_id TEXT,session_id TEXT,time_created INTEGER,time_updated INTEGER,data TEXT);
    INSERT INTO session(id,directory) VALUES ('ses_a','C:/project'),('ses_b','C:/other');
    INSERT INTO message VALUES('msg_a','ses_a',1,1,'{"role":"assistant","parentID":"msg_u","time":{"created":1},"providerID":"lab","modelID":"large"}');
    INSERT INTO part VALUES('a','msg_a','ses_a',1,1,'{"type":"text","text":"saved"}'),('b','msg_a','ses_a',1,1,'{"type":"reasoning","text":"secret"}'),('c','msg_a','ses_b',1,1,'{"type":"text","text":"secret"}');
  `);
  return { root, home, db, mapping };
}

async function online() {
  const f = fixture(), sent: unknown[] = [], writes: string[] = [];
  const directories: (string | null)[] = [];
  const sessions = [{ id: "ses_a", directory: link.directory }, { id: "ses_b", directory: "C:/other", title: "secret" }];
  const server = createServer(async (req, res) => {
    const path = req.url!.split("?")[0]!;
    const reply = (v: unknown) => res.end(JSON.stringify(v));
    if (req.method !== "GET") writes.push(req.method + " " + path);
    if (path === "/doc") return reply({ paths: { "/session": { get: {} }, "/session/status": { get: {} } } });
    if (path === "/session") return reply(sessions);
    if (path === "/session/status") {
      const dir = new URL(req.url!, "http://localhost").searchParams.get("directory");
      directories.push(dir);
      if (dir === "C:/offline") { res.statusCode = 503; return reply({}); }
      return reply(dir === link.directory ? { ses_a: { type: "busy" }, ses_c: { type: "retry" } } : {});
    }
    if (path.endsWith("/messages")) return reply([{ info: { role: "assistant", id: "msg_a", sessionID: "ses_a", time: { created: 1 }, providerID: "lab", modelID: "large" }, parts: [] }]);
    if (path.endsWith("/global/models")) return reply({ models: [{ providerID: "lab", modelID: "small", key: "secret" }] });
    if (path.endsWith("/queue")) return reply({ ok: true, agent_id: "a", queue: [{ trace_id: "wait", text: "secret" }] });
    if (path.endsWith("/queue/wait")) return reply({ removed: true });
    if (path.endsWith("/chat")) {
      let data = ""; for await (const chunk of req) data += chunk;
      const task = JSON.parse(data); sent.push(task); res.statusCode = 202;
      return reply({ ok: true, agent_id: "a", trace_id: task.trace_id, status: "queued" });
    }
    res.statusCode = 404; return reply({});
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  cleanup.push(() => { server.closeAllConnections(); server.close(); });
  const origin = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  const state = { who: me };
  const client = new WeclawSessions({
    account: "owner", executable: "fake", boundEnv: "pro", runner: { run: async () => state.who }, dataDir: f.root, interactive: true,
    locate: async () => ({ origin, identity: "test" }), gateway: async () => ({ origin, identity: "test", env: "pro", state: "verified" })
  });
  cleanup.push(() => client.close());
  const call = async (name: string, args: object) => client.call("WECLAW_" + name, args, new AbortController().signal);
  return { ...f, call, state, sent, writes, sessions, directories };
}

test("only the current page's owned projects are queried once each and an unreachable snapshot stays unknown", async () => {
  const f = await online();
  for (const [id, dir] of [["ses_c", link.directory], ["ses_d", "C:/项目 & 工作"], ["ses_e", "C:/offline"]] as const) {
    f.sessions.push({ id, directory: dir });
    f.mapping.prepare("INSERT INTO AgentSession(agent_id,groupId,session_id,directory) VALUES ('a',?,?,?)").run(id, id, dir);
  }
  const list = await f.call("SESSION_LIST", {}) as { sessions: { sessionId?: string; sessionStatus: string }[] };
  expect(Object.fromEntries(list.sessions.map(row => [row.sessionId ?? "home", row.sessionStatus]))).toEqual({
    ses_a: "busy", ses_c: "retry", ses_d: "idle", ses_e: "unknown", home: "history-only",
  });
  expect(f.directories.sort()).toEqual(["C:/offline", link.directory, "C:/项目 & 工作"]);
  f.directories.length = 0;
  await f.call("SESSION_LIST", { limit: 1 });
  expect(f.directories).toHaveLength(1);
  f.directories.length = 0;
  expect(await f.call("SESSION_SEND", { sessionId: "ses_e", text: "One" })).toMatchObject({ status: "queued", completion: "unverified" });
  expect(f.directories).toEqual([]);
  expect(f.sent).toHaveLength(1);
});

test("Home history requires the current composite identity, omits orphans and private parts", async () => {
  const f = await online();
  expect(weclawIdentity(me)).toEqual(owner);
  const list = await f.call("SESSION_LIST", {});
  expect(list).toMatchObject({ sessions: [{ title: "renamed", sessionId: "ses_a" }, { title: "old", readOnly: true }] });
  expect(JSON.stringify(list)).not.toMatch(/secret|uuid~|ses_b/);
  const page = await f.call("SESSION_READ", { agentId: "c" });
  expect(page).toMatchObject({ messages: [{ text: "visible" }] });
  expect(JSON.stringify(page)).not.toContain("secret");
  await expect(f.call("SESSION_READ", { agentId: "orphan" })).rejects.toThrow();
  for (const command of ["SESSION_READ", "SESSION_SEND", "SESSION_STOP", "TASK_STATUS"])
    await expect(f.call(command, { sessionId: "ses_b", ...(command === "SESSION_SEND" ? { text: "no" } : {}) })).rejects.toThrow();
  expect(f.writes).toEqual([]);
});

test("committed v0 WAL history and actual model are scoped to previously verified mappings", async () => {
  const f = await online();
  await f.call("SESSION_LIST", {});
  const page = await f.call("SESSION_READ", { source: "saved", sessionId: "ses_a" });
  expect(page).toMatchObject({ sessionStatus: "unknown", messages: [{ actualModel: "lab:large", text: "saved" }] });
  expect(JSON.stringify(page)).not.toMatch(/secret|uuid~/);
  await expect(f.call("SESSION_READ", { source: "saved", sessionId: "ses_b" })).rejects.toThrow();
  f.mapping.exec("DELETE FROM AgentSession WHERE agent_id='a'");
  await expect(f.call("SESSION_READ", { source: "saved", sessionId: "ses_a" })).rejects.toThrow();
});

test("remember, override once and clear affect only explicit confirmed Desktop turns", async () => {
  const f = await online();
  const send = (args: object) => f.call("SESSION_SEND", { sessionId: "ses_a", ...args });
  await send({ modelScope: "remember", model: "lab:small" });
  expect(f.writes).toEqual([]);
  expect(await send({ text: "hello", model: "lab:large" })).toMatchObject({ status: "queued", requestedModel: "lab:large" });
  await send({ text: "again" });
  await send({ modelScope: "default" });
  await send({ text: "last" });
  expect(f.sent).toMatchObject([{ model: { providerID: "lab", modelID: "large" } }, { model: { modelID: "small" }, requestContext: { channel: "group", groupId: "group" } }, { text: "last" }]);
  expect(f.sent[2]).not.toHaveProperty("model");
  expect(await f.call("SESSION_READ", { sessionId: "ses_a" })).toMatchObject({ messages: [{ actualModel: "lab:large" }] });
});

test("queue cancellation cannot abort an active session and returns no prompt or provider secrets", async () => {
  const f = await online();
  const result = await f.call("TASK_STATUS", { sessionId: "ses_a", queue: true, models: true, traceId: "wait" });
  expect(result).toMatchObject({ status: "queued", catalog: { models: ["lab:small"] }, agentQueue: ["wait"] });
  expect(JSON.stringify(result)).not.toContain("secret");
  await expect(f.call("SESSION_STOP", { sessionId: "ses_a", queuedTraceId: "other" })).rejects.toThrow();
  expect(await f.call("SESSION_STOP", { sessionId: "ses_a", queuedTraceId: "wait" })).toMatchObject({ status: "cancelled" });
  expect(f.writes).toEqual(["DELETE /v1/agents/a/chat/queue/wait"]);
});

test("trace and session must agree, stale streams and account switches cannot confirm work", () => {
  const { root } = fixture();
  const ledger = new WeclawLedger(root, owner);
  const other = new WeclawLedger(root, { ...owner, uuid: "two" });
  cleanup.push(() => { ledger.close(); other.close(); });
  const event = (type: string, properties: object = {}, source = "one") => ledger.observe({ agent_id: "a", trace_id: "track", payload: { type, properties } }, [link], source);
  ledger.heartbeat("one"); ledger.submit(link, "track", "lab:small");
  event("bridge.chat.started");
  event("message.updated", { info: { id: "msg_a", role: "assistant", sessionID: "ses_a", parentID: "msg_u", providerID: "lab", modelID: "small" } });
  event("permission.asked");
  expect(ledger.task("a", "track")).toMatchObject({ status: "waiting-user", messageId: "msg_u", actualModel: "lab:small" });
  expect(other.task("a", "track")).toBeUndefined();
  ledger.disconnect("one");
  ledger.heartbeat("two");
  event("bridge.assistant_round_done", {}, "two");
  expect(ledger.task("a", "track")?.status).toBe("unknown");
});

test("a live gateway stream correlates external work and excludes unrelated Agents", async () => {
  const { root } = fixture(), abort = new AbortController(), ledger = new WeclawLedger(root, owner);
  const server = createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    for (const agent_id of ["b", "a"]) {
      const emit = (type: string, properties: object = {}) => res.write("data: " + JSON.stringify({ agent_id, trace_id: "manual", payload: { type, properties } }) + "\n\n");
      emit("bridge.chat.started");
      emit("message.updated", { info: { role: "assistant", id: "msg_reply", parentID: "msg_user", sessionID: "ses_a" } });
      emit("bridge.assistant_round_done");
    }
    res.end();
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  cleanup.push(() => { abort.abort(); ledger.close(); server.closeAllConnections(); server.close(); });
  const origin = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  await watchGateway(root, abort.signal, async () => ({ identity: owner, instance: "fake", origin, links: [link] }));
  expect(ledger.stream()).toBeUndefined();
  expect(ledger.task("b", "manual")).toBeUndefined();
  expect(ledger.task("a", "manual")).toMatchObject({ status: "completed", sessionId: "ses_a", messageId: "msg_user" });
});

test("switched identities and duplicate Agent IDs may not read previously cached execution history", async () => {
  const f = await online();
  await f.call("SESSION_LIST", {});
  f.state.who = me.replace(owner.uuid, "other");
  await expect(f.call("SESSION_READ", { source: "saved", sessionId: "ses_a" })).rejects.toMatchObject({ reason: "account-mismatch" });
  f.state.who = me;
  f.home.exec("INSERT INTO Chat(Id,Uuid,Title,TypeId) VALUES ('a','two','secret','a')");
  await expect(f.call("SESSION_READ", { sessionId: "ses_a" })).rejects.toThrow();
  await expect(f.call("SESSION_READ", { source: "saved", sessionId: "ses_a" })).rejects.toThrow();
});

test("a matching historical trace is evidence only, not proof that a task finished", async () => {
  const f = await online();
  f.home.prepare("INSERT INTO ChatDetail(Id,ChatId,Uuid,Type,CreateTime,Content) VALUES('reply','a',?,2,'2026',?)").run(owner.uuid, JSON.stringify({ sessionID: "ses_a", trace_id: "old", completedTime: 42 }));
  const result = await f.call("TASK_STATUS", { sessionId: "ses_a", traceId: "old" });
  expect(result).toMatchObject({ status: "unknown", completion: "unverified", evidence: { source: "desktop-history" } });
  expect(await f.call("TASK_STATUS", { sessionId: "ses_a", traceId: "other" })).not.toHaveProperty("evidence.source");
});

test("multiple pending phases belong to one trace and a failure cannot become success", () => {
  const f = fixture(), ledger = new WeclawLedger(f.root, owner);
  cleanup.push(() => ledger.close());
  ledger.heartbeat("one");
  const emit = (type: string, props: object = {}) => ledger.observe({ agent_id: "a", trace_id: "t", payload: { type, properties: { sessionID: "ses_a", ...props } } }, [link], "one");
  emit("bridge.chat.started", { observationModelProviderID: "lab", observationModelID: "large" });
  emit("hwqueue.wait");
  expect(ledger.task("a", "t")).toMatchObject({ status: "waiting-model", observedModel: "lab:large" });
  emit("message.part.updated", { part: { type: "tool", state: { status: "running", input: "private" } } });
  expect(ledger.task("a", "t")?.status).toEqual("tool");
  emit("session.idle");
  expect(ledger.task("a", "t")?.status).toEqual("tool");
  emit("bridge.chat.paused");
  expect(ledger.task("a", "t")?.status).toEqual("paused");
  emit("bridge.chat.error");
  emit("bridge.assistant_round_done");
  expect(ledger.task("a", "t")?.status).toEqual("failed");
  expect(JSON.stringify(ledger.recent(link))).not.toContain("private");
  ledger.submit(link, "conflict");
  for (const [type, sessionID] of [["bridge.chat.started", "ses_a"], ["bridge.chat.started", "ses_other"], ["bridge.assistant_round_done", "ses_a"]]) {
    ledger.observe({ agent_id: "a", trace_id: "conflict", payload: { type, properties: { sessionID } } }, [link], "one");
  }
  expect(ledger.task("a", "conflict")).toMatchObject({ status: "unknown", correlationLost: true });
});
