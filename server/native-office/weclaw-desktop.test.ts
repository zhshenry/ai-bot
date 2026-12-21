import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test, vi } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";
import { readWeclawAgentLinks, selectWeclawAgentLink } from "./weclaw-desktop.ts";
import { WeclawSessions } from "./weclaw-sessions.ts";
import { createWeclawMappingTable } from "../testing/weclaw-desktop.ts";
import type { ChatRegistry } from "./weclaw-chats.ts";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); vi.unstubAllEnvs(); });
const signal = () => new AbortController().signal;

async function fixture(interactive = true) {
  const links = [{ agentId: "desktop-one", groupId: "default", sessionId: "ses_fixture", directory: "C:/fixture" }];
  const sessions = [{ id: "ses_fixture", title: "Engine title", directory: "C:/fixture" }, { id: "ses_orphan", title: "Bare engine", directory: "C:/fixture" }, { id: "ses_unrelated", title: "Other chat", directory: "C:/fixture" }];
  const state = { account: "fixture-user", runtime: "engine:1", gateway: "bridge:1", verified: true, status: "idle", receipt: "normal", registry: { state: "unverified", reason: "chat-identity-unverified" } as ChatRegistry, registryReads: 0, registerAfter: 0, requests: [] as Array<{ method: string; path: string; body: any }> };
  const server = createServer(async (req, res) => {
    const path = new URL(req.url!, "http://127.0.0.1").pathname;
    let raw = ""; for await (const part of req) raw += part;
    const body = raw ? JSON.parse(raw) : undefined;
    state.requests.push({ method: req.method!, path, body });
    const reply = (value: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(value)); };
    if (path === "/doc") return reply({ paths: { "/session": { get: {}, post: {} }, "/session/status": { get: {} }, "/session/{sessionID}/message": { get: {} }, "/session/{sessionID}/prompt_async": { post: {} } } });
    if (path === "/session") return reply(sessions);
    if (path === "/session/status") return reply(state.status === "absent" ? {} : Object.fromEntries(sessions.map(row => [row.id, { type: state.status }])));
    if (path === "/v1/agents") {
      const directory = body.directory ?? "C:/native-default";
      if (state.receipt !== "no-mapping") links.push({ agentId: "desktop-new", groupId: "default", sessionId: "ses_new", directory });
      if (state.receipt === "lost") return req.socket.destroy();
      if (state.receipt === "changed") state.gateway = "bridge:2";
      res.statusCode = 201;
      return reply(state.receipt === "unknown" ? {} : { agent_id: "desktop-new", project_dir: state.receipt === "wrong-directory" ? "C:/wrong-project" : directory });
    }
    if (/^\/v1\/agents\/[^/]+\/chat$/.test(path)) {
      if (body.requestContext?.trigger !== "interactive" || !["dm", "group"].includes(body.requestContext?.channel)) { res.statusCode = 400; return reply({ error: "requestContext is required" }); }
      if (state.receipt === "lost") return req.socket.destroy();
      if (state.receipt === "changed") state.account = "other";
      if (state.receipt === "mapping-changed") links[0]!.groupId = "replacement-group";
      const selectedAgent = decodeURIComponent(path.split("/")[3]!);
      const slot = body.requestContext.channel === "group" ? body.requestContext.groupId : "default";
      const selected = links.find(row => row.agentId === selectedAgent && row.groupId === slot);
      if (state.receipt === "queued" || state.status === "busy") { res.statusCode = 202; return reply({ ok: true, status: "queued", agent_id: selectedAgent, trace_id: body.trace_id, queue: ["PRIVATE_OTHER_QUEUED_INPUT"] }); }
      return reply(state.receipt === "unknown" ? {} : { ok: true, agent_id: selectedAgent, trace_id: state.receipt === "wrong-trace" ? "wrong" : body.trace_id, ...(state.receipt === "chat-only" ? {} : { session_id: state.receipt === "wrong-session" ? "ses_wrong" : selected?.sessionId }) });
    }
    if (path === "/v1/opencode/db/sessions/ses_fixture/messages") return reply([{ info: { id: "msg_user", sessionID: "ses_fixture", role: "user", time: { created: 1 } }, parts: [{ type: "text", text: "Desktop history" }, { type: "reasoning", text: "PRIVATE_REASONING" }] }]);
    res.statusCode = 404; res.end();
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const client = new WeclawSessions({ executable: "owned-cli", account: "fixture-user", boundEnv: "pro", interactive, runner: { run: async () => JSON.stringify({ account: state.account, env: "pro" }) }, locate: async () => ({ origin, identity: state.runtime }), gateway: async () => state.verified ? { state: "verified", origin, identity: state.gateway, env: "pro" } : { state: "unavailable" }, links: () => links.slice(), chats: () => { state.registryReads++; if (state.receipt === "create-map-changed") { const row = links.find(item => item.agentId === "desktop-new"); if (row) row.sessionId = "ses_replacement"; } if (state.receipt === "registry-account-changed") state.account = "other"; return state.registerAfter && state.registryReads >= state.registerAfter ? { state: "verified", chats: [{ agentId: "desktop-new", title: "Native renamed chat", projectId: null }] } : state.registry; } });
  cleanups.push(() => client.close());
  return { client, state, links, sessions };
}

test("a newly registered idle Desktop session accepts exactly one first prompt without a status entry", async () => {
  const f = await fixture();
  f.state.status = "absent";
  const created = await f.client.call("WECLAW_SESSION_CREATE", { title: "First task" }, signal());
  expect(created).toMatchObject({ sessionId: "ses_new", sessionBinding: "mapping-verified" });
  f.sessions.push({ id: "ses_new", title: "First task", directory: "C:/native-default" });
  expect(await f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_new", text: "Hello" }, signal()))
    .toMatchObject({ status: "accepted", sessionId: "ses_new", completion: "unverified" });
  expect(f.state.requests.filter(r => r.method === "POST").map(r => r.path)).toEqual(["/v1/agents", "/v1/agents/desktop-new/chat"]);
});

test("Desktop creation uses the gateway registration route and preserves Chinese names", async () => {
  const f = await fixture();
  expect(await f.client.call("WECLAW_SESSION_CREATE", { title: "编码验证-中文标题" }, signal())).toMatchObject({ status: "created", agentId: "desktop-new", sessionId: "ses_new", directory: "C:/native-default", desktopVisibility: "unverified" });
  expect(f.state.requests.filter(row => row.method === "POST")).toEqual([{ method: "POST", path: "/v1/agents", body: { name: "编码验证-中文标题" } }]);
});

test("an explicit absolute directory is passed without elevating native trust or replacing model rules", async () => {
  const f = await fixture();
  expect(await f.client.call("WECLAW_SESSION_CREATE", { title: "New", directory: "C:/selected" }, signal())).toMatchObject({ status: "created", directory: "C:/selected", groupId: "default", desktopVisibility: "unverified" });
  expect(f.state.requests.filter(row => row.method === "POST")).toEqual([{ method: "POST", path: "/v1/agents", body: { name: "New", directory: "C:/selected" } }]);
  await expect(f.client.call("WECLAW_SESSION_CREATE", { title: "New", directory: "relative/project" }, signal())).rejects.toMatchObject({ preflight: true });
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

test("default-slot sending supplies required interactive dm context and verifies the server session", async () => {
  const f = await fixture();
  const result = await f.client.call("WECLAW_SESSION_SEND", { agentId: "desktop-one", sessionId: "ses_fixture", text: "只分析，不修改代码" }, signal()) as any;
  expect(result).toMatchObject({ status: "accepted", agentId: "desktop-one", sessionId: "ses_fixture", requestedSessionId: "ses_fixture", targetVerification: "server-session-receipt", completion: "unverified", correlation: "agent-session-trace-receipt" });
  expect(result.messageId).toBeUndefined();
  const sent = f.state.requests.filter(row => row.method === "POST");
  expect(sent).toHaveLength(1); expect(sent[0]).toMatchObject({ path: "/v1/agents/desktop-one/chat", body: { text: "只分析，不修改代码", mode: "task", trace_id: result.traceId, requestContext: { trigger: "interactive", channel: "dm" } } });
  expect(sent[0]!.body).not.toHaveProperty("model");
});

test("conflicting IDs, ambiguous mappings and unknown runtime status are rejected before writing", async () => {
  const f = await fixture();
  await expect(f.client.call("WECLAW_SESSION_SEND", { agentId: "desktop-one", sessionId: "ses_orphan", text: "No" }, signal())).rejects.toMatchObject({ reason: "target-mismatch", preflight: true });
  f.links.push({ agentId: "desktop-two", groupId: "group-two", sessionId: "ses_fixture", directory: "C:/fixture" });
  await expect(f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "No" }, signal())).rejects.toThrow(/exact|ambiguous/);
  f.state.status = "unknown";
  await expect(f.client.call("WECLAW_SESSION_SEND", { agentId: "desktop-one", text: "No" }, signal())).rejects.toThrow();
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(0);
});

test.each(["lost", "unknown", "wrong-trace", "wrong-session", "chat-only", "changed", "mapping-changed"])("uncertain native send (%s) retains the dispatch trace without replay", async receipt => {
  const f = await fixture(); f.state.receipt = receipt;
  const result = await f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "Once" }, signal()) as any;
  expect(result).toMatchObject({ status: "unknown", traceId: expect.any(String), completion: "unverified", error: { outcome: "unknown", retryable: false, stage: "receipt" } });
  expect(result.error.message).not.toContain("No office write was started");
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
  database.exec("PRAGMA journal_mode = WAL"); createWeclawMappingTable(database);
  cleanups.push(async () => database.close());
  return { file, database };
}

test("Desktop AgentSession reads committed WAL without modifying either vendor file", () => {
  const f = mappingDatabase();
  f.database.prepare("INSERT INTO AgentSession (agent_id, session_id, directory, groupId) VALUES (?, ?, ?, ?)").run("desktop-one", "ses_fixture", "C:/fixture", "group-one");
  const before = readFileSync(f.file), wal = readFileSync(`${f.file}-wal`);
  expect(readWeclawAgentLinks("pro")).toEqual([{ agentId: "desktop-one", groupId: "group-one", sessionId: "ses_fixture", directory: "C:/fixture" }]);
  expect(readFileSync(f.file)).toEqual(before); expect(readFileSync(`${f.file}-wal`)).toEqual(wal);
});

test("compound Agent/group mappings remain readable while Agent-only selection is ambiguous", () => {
  const f = mappingDatabase();
  const insert = f.database.prepare("INSERT INTO AgentSession (agent_id, session_id, directory, groupId) VALUES (?, ?, ?, ?)");
  insert.run("desktop-one", "ses_one", "C:/one", "group-one"); insert.run("desktop-one", "ses_two", "C:/two", "group-two");
  const links = readWeclawAgentLinks("pro");
  expect(links).toHaveLength(2);
  expect(() => selectWeclawAgentLink(links, { agentId: "desktop-one" })).toThrow(/ambiguous/);
  expect(selectWeclawAgentLink(links, { agentId: "desktop-one", sessionId: "ses_two" })).toMatchObject({ groupId: "group-two", directory: "C:/two" });
  f.database.exec("DROP TABLE AgentSession; CREATE TABLE AgentSession (id TEXT)");
  expect(() => readWeclawAgentLinks("pro")).toThrow(/schema/);
});

test.each(["pair", "session"])("invalid %s uniqueness is rejected even without SQLite constraints", kind => {
  const f = mappingDatabase();
  f.database.exec("DROP TABLE AgentSession; CREATE TABLE AgentSession (agent_id TEXT, session_id TEXT, directory TEXT, groupId TEXT)");
  const insert = f.database.prepare("INSERT INTO AgentSession VALUES (?, ?, ?, ?)");
  insert.run("desktop-one", "ses_one", "C:/one", "group-one");
  insert.run("desktop-one", kind === "session" ? "ses_one" : "ses_two", "C:/one", kind === "pair" ? "group-one" : "group-two");
  expect(() => readWeclawAgentLinks("pro")).toThrow(/ambiguous/);
});

test("multi-group Agents use their actual selected group while unrelated chats stay available", async () => {
  const f = await fixture();
  f.links.push({ agentId: "desktop-one", groupId: "group-two", sessionId: "ses_orphan", directory: "C:/fixture" });
  f.links.push({ agentId: "desktop-two", groupId: "group-three", sessionId: "ses_unrelated", directory: "C:/fixture" });
  const list = await f.client.call("WECLAW_SESSION_LIST", {}, signal()) as any;
  expect(list).toMatchObject({ sessionScope: "registered-agents", diagnostics: { mapping: "available" } });
  expect(list.sessions).toHaveLength(3);
  expect(list.sessions.filter((row: any) => row.agentId === "desktop-one").every((row: any) => row.sendRestriction === null)).toBe(true);
  expect(list.sessions.find((row: any) => row.agentId === "desktop-two").sendRestriction).toBeNull();
  await expect(f.client.call("WECLAW_SESSION_SEND", { agentId: "desktop-one", text: "No dispatch" }, signal())).rejects.toMatchObject({ reason: "mapping-ambiguous", preflight: true });
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(0);
  expect(await f.client.call("WECLAW_SESSION_SEND", { agentId: "desktop-one", sessionId: "ses_orphan", text: "Selected group only" }, signal())).toMatchObject({ status: "accepted", sessionId: "ses_orphan", groupId: "group-two" });
  const grouped = f.state.requests.find(row => row.method === "POST")!;
  expect(grouped.body.requestContext).toEqual({ trigger: "interactive", channel: "group", groupId: "group-two" });
  expect(grouped.body).not.toHaveProperty("session_id"); expect(grouped.body).not.toHaveProperty("sessionId");
  expect(await f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_unrelated", text: "Once" }, signal())).toMatchObject({ status: "accepted", agentId: "desktop-two", requestedSessionId: "ses_unrelated" });
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(2);
});

test("busy native acceptance is queued without pretending a session or exact message was acknowledged", async () => {
  const f = await fixture(); f.state.status = "busy";
  const result = await f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "Queue once" }, signal()) as any;
  expect(result).toMatchObject({ status: "queued", requestedSessionId: "ses_fixture", targetVerification: "pending", completion: "unverified" });
  expect(result.sessionId).toBeUndefined(); expect(result.messageId).toBeUndefined();
  expect(JSON.stringify(result)).not.toContain("PRIVATE_OTHER_QUEUED_INPUT");
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(1);
});

test("an unverified background trigger cannot be labelled interactive by tool arguments", async () => {
  const f = await fixture(false);
  await expect(f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "No" }, signal())).rejects.toMatchObject({ reason: "trigger-unsupported", preflight: true });
  await expect(f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "No", requestContext: { trigger: "interactive" } }, signal())).rejects.toThrow();
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(0);
});

test.each(["pending", "registered", "unverified"])("creation independently reports %s renderer registration without another POST", async state => {
  const f = await fixture();
  if (state !== "unverified") f.state.registry = { state: "verified", chats: [] };
  if (state === "registered") f.state.registerAfter = 2;
  const result = await f.client.call("WECLAW_SESSION_CREATE", { title: "New" }, signal());
  expect(result).toMatchObject({ status: "created", desktopVisibility: state });
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(1);
});

test("verified registry titles replace engine titles without exposing the UUID", async () => {
  const f = await fixture(); f.state.registry = { state: "verified", chats: [{ agentId: "desktop-one", title: "Renamed Desktop chat", projectId: "project-one" }] };
  expect(await f.client.call("WECLAW_SESSION_LIST", {}, signal())).toMatchObject({ sessions: [{ title: "Renamed Desktop chat", titleSource: "desktop", desktopVisibility: "registered" }] });
  expect(await f.client.call("WECLAW_SESSION_READ", { sessionId: "ses_fixture" }, signal())).toMatchObject({ session: { title: "Renamed Desktop chat", titleSource: "desktop" } });
});

test.each(["wrong-directory", "create-map-changed", "registry-account-changed"])("creation with %s retains unknown outcome and its Agent without retry", async receipt => {
  const f = await fixture(); f.state.receipt = receipt;
  expect(await f.client.call("WECLAW_SESSION_CREATE", { title: "New", directory: "C:/selected" }, signal())).toMatchObject({ status: "unknown", agentId: "desktop-new", error: { outcome: "unknown", retryable: false } });
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(1);
});

test("a missing creation mapping stays unverified rather than inventing a session or recreating", async () => {
  const f = await fixture(); f.state.receipt = "no-mapping";
  const result = await f.client.call("WECLAW_SESSION_CREATE", { title: "New" }, signal()) as any;
  expect(result).toMatchObject({ status: "created", sessionBinding: "unverified", desktopVisibility: "unverified" });
  expect(result.sessionId).toBeUndefined(); expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(1);
});

test.each(["", "   "])("an empty native group slot %s never silently falls back to dm", async group => {
  const f = await fixture(); f.links[0]!.groupId = group;
  await expect(f.client.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "No default fallback" }, signal())).rejects.toMatchObject({ reason: "group-routing-unsupported", preflight: true });
  expect(f.state.requests.filter(row => row.method === "POST")).toHaveLength(0);
});

test.each(["lab", undefined])("the fixed pro mapping is not read for environment %s", env => {
  const f = mappingDatabase(), before = readFileSync(f.file);
  expect(() => readWeclawAgentLinks(env)).toThrow(/environment/);
  expect(readFileSync(f.file)).toEqual(before);
});
