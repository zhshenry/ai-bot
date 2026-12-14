import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test, vi } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";
import { readWeclawAgentLinks } from "./weclaw-desktop.ts";
import { WeclawSessions } from "./weclaw-sessions.ts";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); vi.unstubAllEnvs(); });
const signal = () => new AbortController().signal;

async function fixture() {
  const links = [{ agentId: "desktop-one", sessionId: "ses_fixture", directory: "C:/fixture" }];
  const state = { account: "fixture-user", runtime: "engine:1", gateway: "bridge:1", verified: true, status: "idle", receipt: "normal", requests: [] as Array<{ method: string; path: string; body: any }> };
  const server = createServer(async (req, res) => {
    const path = new URL(req.url!, "http://127.0.0.1").pathname;
    let raw = ""; for await (const part of req) raw += part;
    const body = raw ? JSON.parse(raw) : undefined;
    state.requests.push({ method: req.method!, path, body });
    const reply = (value: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(value)); };
    if (path === "/doc") return reply({ paths: { "/session": { get: {}, post: {} }, "/session/status": { get: {} }, "/session/{sessionID}/message": { get: {} }, "/session/{sessionID}/prompt_async": { post: {} } } });
    if (path === "/session") return reply([{ id: "ses_fixture", title: "Engine title", directory: "C:/fixture" }, { id: "ses_orphan", title: "Bare engine", directory: "C:/fixture" }]);
    if (path === "/session/status") return reply({ ses_fixture: { type: state.status } });
    if (path === "/v1/agents") {
      links.push({ agentId: "desktop-new", sessionId: "ses_new", directory: "C:/native-default" });
      if (state.receipt === "lost") return req.socket.destroy();
      if (state.receipt === "changed") state.gateway = "bridge:2";
      return reply(state.receipt === "unknown" ? {} : { agent_id: "desktop-new" });
    }
    if (path === "/v1/agents/desktop-one/chat") {
      if (state.receipt === "lost") return req.socket.destroy();
      if (state.receipt === "changed") state.account = "other";
      return reply(state.receipt === "unknown" ? {} : { agent_id: "desktop-one", trace_id: state.receipt === "wrong-trace" ? "wrong" : body.trace_id });
    }
    if (path === "/v1/opencode/db/sessions/ses_fixture/messages") return reply([{ info: { id: "msg_user", sessionID: "ses_fixture", role: "user", time: { created: 1 } }, parts: [{ type: "text", text: "Desktop history" }, { type: "reasoning", text: "PRIVATE_REASONING" }] }]);
    res.statusCode = 404; res.end();
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const client = new WeclawSessions({ executable: "owned-cli", account: "fixture-user", boundEnv: "pro", runner: { run: async () => JSON.stringify({ account: state.account, env: "pro" }) }, locate: async () => ({ origin, identity: state.runtime }), gateway: async () => state.verified ? { state: "verified", origin, identity: state.gateway, env: "pro" } : { state: "unavailable" }, links: () => links.slice() });
  cleanups.push(() => client.close());
  return { client, state, links };
}

test("Desktop creation uses the gateway registration route and preserves Chinese names", async () => {
  const f = await fixture();
  expect(await f.client.call("WECLAW_SESSION_CREATE", { title: "编码验证-中文标题" }, signal())).toMatchObject({ status: "created", agentId: "desktop-new", sessionId: "ses_new", directory: "C:/native-default", desktopVisibility: "unverified" });
  expect(f.state.requests.filter(row => row.method === "POST")).toEqual([{ method: "POST", path: "/v1/agents", body: { name: "编码验证-中文标题" } }]);
});

test("an explicit directory is not silently discarded by name-only Desktop creation", async () => {
  const f = await fixture();
  await expect(f.client.call("WECLAW_SESSION_CREATE", { title: "New", directory: "C:/selected" }, signal())).rejects.toMatchObject({ reason: "status-unsupported", preflight: true });
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(0);
});

test("an unavailable gateway cannot fall back to creating or sending a bare engine session", async () => {
  const f = await fixture(); f.state.verified = false;
  for (const [name, input] of [["WECLAW_SESSION_CREATE", { title: "New" }], ["WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "No dispatch" }]] as const) await expect(f.client.call(name, input, signal())).rejects.toMatchObject({ reason: "gateway-unverified", preflight: true });
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(0);
});

test.each(["lost", "unknown", "changed"])("uncertain Desktop creation (%s) is never replayed or reported completed", async receipt => {
  const f = await fixture(); f.state.receipt = receipt;
  expect(await f.client.call("WECLAW_SESSION_CREATE", { title: "New" }, signal())).toMatchObject({ status: "unknown" });
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(1);
});

test("registered-agent listing distinguishes Desktop mappings from orphan execution sessions", async () => {
  const f = await fixture();
  expect(await f.client.call("WECLAW_SESSION_LIST", {}, signal())).toMatchObject({ sessionScope: "registered-agents", desktopVisibility: "unverified", sessions: [{ id: "ses_fixture", sessionId: "ses_fixture", agentId: "desktop-one", titleSource: "engine" }] });
  expect(JSON.stringify(await f.client.call("WECLAW_SESSION_LIST", {}, signal()))).not.toContain("ses_orphan");
});

test("selected-chat sending uses the exact mapped Agent and retains trace-only correlation", async () => {
  const f = await fixture();
  const result = await f.client.call("WECLAW_SESSION_SEND", { agentId: "desktop-one", sessionId: "ses_fixture", text: "只分析，不修改代码" }, signal()) as any;
  expect(result).toMatchObject({ status: "accepted", agentId: "desktop-one", sessionId: "ses_fixture", completion: "unverified", correlation: "trace-receipt" });
  expect(result.messageId).toBeUndefined();
  const sent = f.state.requests.filter(row => row.method === "POST");
  expect(sent).toHaveLength(1); expect(sent[0]).toMatchObject({ path: "/v1/agents/desktop-one/chat", body: { text: "只分析，不修改代码", mode: "task", trace_id: result.traceId } });
  expect(sent[0]!.body).not.toHaveProperty("model");
});

test("conflicting IDs, ambiguous mappings and busy sessions are rejected before writing", async () => {
  const f = await fixture();
  await expect(f.client.call("WECLAW_SESSION_SEND", { agentId: "desktop-one", sessionId: "ses_orphan", text: "No" }, signal())).rejects.toThrow(/match/);
  f.links.push({ agentId: "desktop-two", sessionId: "ses_fixture", directory: "C:/fixture" });
  await expect(f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "No" }, signal())).rejects.toThrow(/exact|ambiguous/);
  f.state.status = "busy";
  await expect(f.client.call("WECLAW_SESSION_SEND", { agentId: "desktop-one", text: "No" }, signal())).rejects.toThrow(/idle|busy/);
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(0);
});

test.each(["lost", "unknown", "wrong-trace", "changed"])("uncertain native send (%s) retains the dispatch trace without replay", async receipt => {
  const f = await fixture(); f.state.receipt = receipt;
  expect(await f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "Once" }, signal())).toMatchObject({ status: "unknown", traceId: expect.any(String), completion: "unverified" });
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(1);
});

test("verified gateway history is bounded and strips reasoning", async () => {
  const f = await fixture();
  expect(await f.client.call("WECLAW_SESSION_READ", { sessionId: "ses_fixture", limit: 1 }, signal())).toMatchObject({ historySource: "desktop-gateway", messages: [{ text: "Desktop history" }] });
  expect(JSON.stringify(await f.client.call("WECLAW_SESSION_READ", { sessionId: "ses_fixture" }, signal()))).not.toContain("PRIVATE_REASONING");
});

function mappingDatabase() {
  const home = mkdtempSync(join(tmpdir(), "aibot-desktop-mapping-"));
  cleanups.push(() => removeTempDir(home)); vi.stubEnv("USERPROFILE", home);
  const folder = join(home, ".local/share/weclaw"); mkdirSync(folder, { recursive: true });
  const file = join(folder, "session-pro.db"), database = new DatabaseSync(file);
  database.exec("PRAGMA journal_mode = WAL; CREATE TABLE AgentSession (agent_id TEXT, session_id TEXT, directory TEXT)");
  cleanups.push(async () => database.close());
  return { file, database };
}

test("Desktop AgentSession reads committed WAL without modifying either vendor file", () => {
  const f = mappingDatabase();
  f.database.prepare("INSERT INTO AgentSession VALUES (?, ?, ?)").run("desktop-one", "ses_fixture", "C:/fixture");
  const before = readFileSync(f.file), wal = readFileSync(`${f.file}-wal`);
  expect(readWeclawAgentLinks("pro")).toEqual([{ agentId: "desktop-one", sessionId: "ses_fixture", directory: "C:/fixture" }]);
  expect(readFileSync(f.file)).toEqual(before); expect(readFileSync(`${f.file}-wal`)).toEqual(wal);
});

test("unknown mapping schemas and duplicate Agent IDs cannot authorize a Desktop send", () => {
  const f = mappingDatabase();
  const insert = f.database.prepare("INSERT INTO AgentSession VALUES (?, ?, ?)");
  insert.run("desktop-one", "ses_one", "C:/one"); insert.run("desktop-one", "ses_two", "C:/two");
  expect(() => readWeclawAgentLinks("pro")).toThrow(/ambiguous/);
  f.database.exec("DROP TABLE AgentSession; CREATE TABLE AgentSession (id TEXT)");
  expect(() => readWeclawAgentLinks("pro")).toThrow(/schema/);
});

test.each(["lab", undefined])("the fixed pro mapping is not read for environment %s", env => {
  const f = mappingDatabase(), before = readFileSync(f.file);
  expect(() => readWeclawAgentLinks(env)).toThrow(/environment/);
  expect(readFileSync(f.file)).toEqual(before);
});
