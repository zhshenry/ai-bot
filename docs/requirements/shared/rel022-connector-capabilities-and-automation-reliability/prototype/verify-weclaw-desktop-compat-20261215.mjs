import assert from "node:assert/strict";
import { createServer } from "node:http";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ChatMcpClient } from "../../../../../server/drivers/chat-mcp-tools.ts";
import { removeTempDir } from "../../../../../server/testing/cleanup.ts";
import { createWeclawMappingTable } from "../../../../../server/testing/weclaw-desktop.ts";

const directory = resolve(".aibot-scratch/verify-tools"); mkdirSync(directory, { recursive: true });
const home = mkdtempSync(join(directory, "weclaw-desktop-bundle-"));
const destination = process.argv[2];
assert(destination, "Provide a new result JSON path");
const bundle = readFileSync(resolve(".aibot-scratch/build/server/native-office-mcp.js"));
const entry = join(home, "native-office-mcp.mjs"); copyFileSync(resolve(".aibot-scratch/build/server/native-office-mcp.js"), entry);
assert(bundle.includes(Buffer.from("group-routing-unsupported")), "The actual bundle must include the new mapping and diagnostics contract");
assert(bundle.includes(Buffer.from("weclaw desktop.exe")), "The actual bundle must include Desktop-host process discovery");
const root = join(home, ".local/share/weclaw"); mkdirSync(root, { recursive: true });
const database = new DatabaseSync(join(root, "session-pro.db")); createWeclawMappingTable(database);
const insert = database.prepare("INSERT INTO AgentSession (agent_id, groupId, session_id, directory) VALUES (?, ?, ?, ?)");
insert.run("fixture-agent", "group-one", "ses_one", "C:/fixture");
insert.run("fixture-agent", "group-two", "ses_two", "C:/fixture"); database.close();
let verified = true, writes = 0, receiptMode = "normal", lastContext;
const sessions = ["ses_one", "ses_two"].map(id => ({ id, title: id, directory: "C:/fixture" }));
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1"), path = url.pathname;
  const reply = value => { response.setHeader("content-type", "application/json"); response.end(JSON.stringify(value)); };
  if (path === "/weclaw") return reply({ account: "owner", env: "pro" });
  if (request.method === "POST") writes++;
  if (path.startsWith("/v1/agents/") && path.endsWith("/chat")) {
    let raw = ""; for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw); lastContext = body.requestContext;
    assert.equal(lastContext?.trigger, "interactive");
    const agent = decodeURIComponent(path.split("/")[3]);
    const session = lastContext.channel === "dm" ? "ses_created" : lastContext.groupId === "group-one" ? "ses_one" : "ses_two";
    if (receiptMode === "queued") { response.statusCode = 202; return reply({ ok: true, status: "queued", agent_id: agent, trace_id: body.trace_id, queue: [] }); }
    return reply({ ok: true, agent_id: agent, trace_id: body.trace_id, session_id: receiptMode === "wrong" ? "ses_wrong" : session });
  }
  if (path === "/v1/agents") {
    let raw = ""; for await (const chunk of request) raw += chunk; const body = JSON.parse(raw);
    assert.deepEqual(body, { name: "Bundle created", directory: "C:/selected" });
    const writer = new DatabaseSync(join(root, "session-pro.db"));
    writer.prepare("INSERT INTO AgentSession (agent_id, groupId, session_id, directory) VALUES (?, ?, ?, ?)").run("created-agent", "default", "ses_created", body.directory); writer.close();
    sessions.push({ id: "ses_created", title: "Bundle created", directory: body.directory });
    response.statusCode = 201; return reply({ agent_id: "created-agent", project_dir: body.directory });
  }
  if (path === "/v1/health") return reply({ service: verified ? "agent-bridge" : "untrusted", userId: "owner", env: "pro" });
  if (path === "/doc") return reply({ paths: { "/session": { get: {} }, "/session/status": { get: {} }, "/session/{sessionID}/message": { get: {} } } });
  if (path === "/session") return reply(sessions);
  if (path === "/session/status") return reply(Object.fromEntries(sessions.map(row => [row.id, { type: "idle" }])));
  if (path.startsWith("/v1/opencode/db/sessions/")) return reply([]);
  response.writeHead(404); response.end();
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const clients = [];
const createClient = (confirmed, interactive = true) => {
  const client = new ChatMcpClient({ command: process.execPath, args: [entry, "weclaw", "fixture", "owner", origin], env: { HOME: home, USERPROFILE: home, AI_BOT_DATA_DIR: join(home, ".aibot"), AI_BOT_TEST_OFFICE_ORIGIN: origin, WECLAW_BOUND_ENV: "pro", AI_BOT_OFFICE_CONFIRMED_CHAT: confirmed ? "1" : "", AI_BOT_WECLAW_INTERACTIVE: interactive ? "1" : "0" } });
  clients.push(client); return client;
};
const call = async (client, name, args) => {
  const result = await client.call("tools/call", { name, arguments: args }, new AbortController().signal, 15000);
  return { isError: result.isError === true, value: JSON.parse(result.content[0].text) };
};
const checks = [], report = { ok: false, fixtureOnly: true, checks };
try {
  const client = createClient(true);
  const list = await call(client, "WECLAW_SESSION_LIST", {});
  assert(!list.isError); assert.equal(list.value.sessions.length, 2);
  assert(list.value.sessions.every(row => row.groupId && row.sendRestriction === null));
  checks.push("standalone bundled MCP reads compound Agent/group mappings");
  const send = await call(client, "WECLAW_SESSION_SEND", { sessionId: "ses_one", text: "Never dispatched" });
  assert(!send.isError); assert.equal(send.value.status, "accepted"); assert.equal(send.value.sessionId, "ses_one");
  assert.deepEqual(lastContext, { trigger: "interactive", channel: "group", groupId: "group-one" });
  checks.push("non-default sending uses the selected native group and server session receipt");
  receiptMode = "queued";
  const queued = await call(client, "WECLAW_SESSION_SEND", { sessionId: "ses_two", text: "Queue once" });
  assert.equal(queued.value.status, "queued"); assert.equal(queued.value.sessionId, undefined);
  checks.push("HTTP 202 queue receipt stays separate from execution-session acceptance");
  receiptMode = "wrong";
  const mismatch = await call(client, "WECLAW_SESSION_SEND", { sessionId: "ses_one", text: "One uncertain attempt" });
  assert.equal(mismatch.value.status, "unknown"); assert.equal(mismatch.value.error.reason, "target-mismatch"); assert.equal(writes, 3);
  checks.push("wrong-session receipts are unknown and never replayed");
  receiptMode = "normal";
  const unconfirmed = await call(createClient(false), "WECLAW_SESSION_SEND", { sessionId: "ses_one", text: "Never dispatched" });
  assert(unconfirmed.isError); assert.equal(unconfirmed.value.error.code, "permission_denied");
  assert.equal(unconfirmed.value.error.outcome, "not_started"); assert.equal(unconfirmed.value.error.stage, "validation");
  checks.push("packaged write retains per-call confirmation");
  const background = await call(createClient(true, false), "WECLAW_SESSION_SEND", { sessionId: "ses_one", text: "No fabricated trigger" });
  assert(background.isError); assert.equal(background.value.error.reason, "trigger-unsupported"); assert.equal(writes, 3);
  checks.push("unknown background trigger is not presented as interactive");
  const created = await call(client, "WECLAW_SESSION_CREATE", { title: "Bundle created", directory: "C:/selected" });
  assert.equal(created.value.status, "created"); assert.equal(created.value.desktopVisibility, "unverified"); assert.equal(created.value.sessionId, "ses_created");
  checks.push("HTTP 201 creates a default mapping while Desktop UUID registration stays unverified");
  const direct = await call(client, "WECLAW_SESSION_SEND", { sessionId: "ses_created", text: "Default slot once" });
  assert.equal(direct.value.status, "accepted"); assert.deepEqual(lastContext, { trigger: "interactive", channel: "dm" });
  checks.push("default-slot sending uses dm without replacing native model or trust");
  verified = false;
  const gateway = await call(client, "WECLAW_SESSION_SEND", { sessionId: "ses_one", text: "Never dispatched" });
  assert(gateway.isError); assert.equal(gateway.value.error.reason, "gateway-unverified");
  assert.equal(gateway.value.error.stage, "gateway_check"); assert.equal(gateway.value.error.outcome, "not_started");
  assert.match(gateway.value.error.message, /No office write was started/);
  checks.push("gateway diagnostics survive the bundled MCP wire without generic-only failure");
  assert.equal(writes, 5); checks.push("all denied requests leave the dispatch count unchanged");
  report.ok = true;
} finally {
  await Promise.all(clients.map(client => client.close()));
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  mkdirSync(resolve(destination, ".."), { recursive: true });
  writeFileSync(destination, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  await removeTempDir(home);
}
