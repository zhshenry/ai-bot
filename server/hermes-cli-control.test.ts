import { chmodSync, copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";
import { WebSocketServer } from "ws";
import { controlHermesCli, type HermesCliControl } from "./hermes-cli-control.ts";
import { permitsCliControl, parseCliControl } from "./native-cli-control.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";
import { runControlAiBot } from "../scripts/control-ai-bot.ts";

const fixtures: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of fixtures.splice(0)) await close(); });

async function fixture() {
  const home = mkdtempSync(join(tmpdir(), "hermes-control-")), targetFile = join(home, "attach.json");
  const cli = join(home, "hermes-fixture.ts");
  copyFileSync(fileURLToPath(new URL("./testing/fake-hermes-control.ts", import.meta.url)), cli); chmodSync(cli, 0o755);
  const ticket = "private-one-use-ticket", instance = "fixture-instance", profile = resolve(home);
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0, handleProtocols: protocols => protocols.has(`hermes-gateway-ticket.${ticket}`) ? "hermes-gateway-v1" : false });
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No fixture listener.");
  const target = { state: "ready", url: `ws://127.0.0.1:${address.port}/api/ws`, protocol: "hermes-gateway-v1",
    protocols: ["hermes-gateway-v1", `hermes-gateway-ticket.${ticket}`], ticket,
    endpoint: { profile_id: profile, instance_id: instance, authority_epoch: 4, runtime_protocol: 1, api_origin: `http://127.0.0.1:${address.port}` } };
  const saveTarget = () => writeFileSync(targetFile, JSON.stringify(target)); saveTarget();
  const state = { title: "Original chat", running: false, revision: 2, execution_generation: 7, pending: [] as unknown[], open_requests: [] as unknown[],
    deleted: false, drop: "", foreignRuntime: false, corruptSnapshot: false, changeOnConfirm: false, nativePermissionGranted: false };
  const calls: Array<{ method: string; params: any }> = [];
  const snapshot = () => ({ session_id: "native-session", authority_epoch: 4, running: state.running, revision: state.revision,
    execution_generation: state.execution_generation, pending: state.pending, open_requests: state.open_requests, messages: [], messages_omitted: true,
    info: { profile_id: state.corruptSnapshot ? join(home, "other") : profile, cwd: home, model: "original-model", title: state.title } });
  server.on("connection", socket => {
    socket.on("message", data => {
      const req = JSON.parse(data.toString());
      if (req.id === "native-approval") { state.nativePermissionGranted = !req.error; return; }
      calls.push({ method: req.method, params: req.params });
      let result: unknown;
      if (req.method === "runtime.describe") result = { instance_id: state.foreignRuntime ? "other-instance" : instance, authority_epoch: 4, profile_id: profile };
      else if (req.method === "session.active_list") result = { sessions: [{ id: "native-session", title: state.title, model: "original-model", status: state.running ? "working" : "idle" }] };
      else if (req.method === "session.resume") result = snapshot();
      else if (req.method === "session.mutate") {
        if (req.params.expected_revision !== state.revision || (req.params.operation === "delete" && req.params.expected_generation !== state.execution_generation)) {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: req.id, error: { code: -32000, message: "revision_conflict" } })); return;
        }
        state.revision++;
        if (req.params.operation === "rename") state.title = req.params.payload.title;
        if (req.params.operation === "delete") state.deleted = true;
        result = { session_id: "native-session", operation: req.params.operation, revision: state.revision,
          execution_generation: state.execution_generation, ...(state.deleted ? { deleted_ids: ["native-session"] } : {}) };
      } else if (req.method === "session.steer") result = { status: "queued", execution_generation: state.execution_generation, authority_epoch: 4 };
      else if (req.method === "session.interrupt") { state.running = false; result = { ref: { session_id: "native-session", profile_id: profile }, instance_id: instance, authority_epoch: 4, execution_generation: state.execution_generation }; }
      else { socket.send(JSON.stringify({ jsonrpc: "2.0", id: req.id, error: { code: -32601 } })); return; }
      if (req.method === state.drop) { socket.close(); return; }
      socket.send(JSON.stringify({ jsonrpc: "2.0", id: req.id, result }));
      if (req.method === "runtime.describe") socket.send(JSON.stringify({ jsonrpc: "2.0", id: "native-approval", method: "approval.request", params: { dangerous: true } }));
    });
  });
  fixtures.push(async () => { for (const client of server.clients) client.terminate(); await new Promise<void>(resolve => server.close(() => resolve())); await removeTempDir(home); });
  const source = { cli, home, environment: { FIXTURE_HERMES_CONTROL: targetFile }, signal: AbortSignal.timeout(20_000), assertCurrent() {} };
  const run = (query: Omit<HermesCliControl, "application">, approve = async () => true) => controlHermesCli(source, { application: "hermes", ...query }, approve);
  const status = () => run({ action: "status", threadId: "native-session" });
  return { home, targetFile, ticket, target, saveTarget, state, source, calls, server, run, status };
}

test("Hermes permissions and exact control inputs stay inside existing conversation tools", () => {
  expect(permitsCliControl(undefined, "hermes")).toBe(true);
  expect(permitsCliControl({ deny: ["native:coding_session_control"] }, "hermes")).toBe(false);
  expect(parseCliControl({ application: "hermes", action: "active_list" })).not.toBeNull();
  expect(parseCliControl({ application: "hermes", action: "rename", threadId: "native-session", sessionKey: "a".repeat(64), title: "x".repeat(101) })).toBeNull();
  expect(parseCliControl({ application: "hermes", action: "interrupt", threadId: "native-session", sessionKey: "a".repeat(64) })).toBeNull();
});

test("Hermes attaches only to the existing local profile and returns bounded summaries without tickets", async () => {
  const f = await fixture();
  const result = await f.run({ action: "active_list" });
  expect(result).toMatchObject({ sessions: [{ threadId: "native-session", status: "idle" }] });
  expect(JSON.stringify(result)).not.toContain(f.ticket);
  expect(f.server.address()).not.toBeNull();
  expect(JSON.parse(readFileSync(`${f.targetFile}.calls`, "utf8").trim())).toEqual({ args: ["gateway", "attach", "--json", "--timeout", "5"], home: f.home });
  expect(f.state.nativePermissionGranted).toBe(false);
});

test.each(["foreign-profile", "foreign-runtime", "remote-endpoint", "bad-ticket", "bad-snapshot"])("Hermes refuses %s before a mutation", async scenario => {
  const f = await fixture();
  if (scenario === "foreign-profile") f.target.endpoint.profile_id = join(f.home, "other");
  if (scenario === "foreign-runtime") f.state.foreignRuntime = true;
  if (scenario === "remote-endpoint") f.target.url = "ws://example.com/api/ws";
  if (scenario === "bad-ticket") f.target.protocols[1] = "untrusted";
  if (scenario === "bad-snapshot") f.state.corruptSnapshot = true;
  f.saveTarget();
  await expect(f.status()).rejects.toThrow(/Hermes/);
  expect(f.calls.some(row => row.method === "session.mutate")).toBe(false);
});

test("Hermes rename and idle deletion use revision-fenced native mutations", async () => {
  const f = await fixture(), before = await f.status();
  const renamed = await f.run({ action: "rename", threadId: "native-session", sessionKey: before.sessionKey as string, title: "Chosen title" });
  expect(renamed).toMatchObject({ status: "renamed", title: "Chosen title" });
  const after = await f.status();
  const deleted = await f.run({ action: "delete", threadId: "native-session", sessionKey: after.sessionKey as string });
  expect(deleted).toMatchObject({ status: "deleted", deletedIds: ["native-session"] });
  const writes = f.calls.filter(row => row.method === "session.mutate");
  expect(writes.map(row => row.params.expected_revision)).toEqual([2, 3]);
  expect(writes[1]!.params.expected_generation).toBe(7);
  expect(writes[0]!.params.request_id).not.toBe(writes[1]!.params.request_id);
  expect(f.calls.filter(row => row.method === "session.resume").every(row => row.params.omit_messages === true)).toBe(true);
});

test("Hermes confirms every write, refuses busy deletion and invalidates changed confirmations", async () => {
  const f = await fixture(), before = await f.status();
  await expect(f.run({ action: "rename", threadId: "native-session", sessionKey: before.sessionKey as string, title: "No" }, async () => false)).rejects.toThrow(/denied/);
  f.state.running = true;
  await expect(f.run({ action: "delete", threadId: "native-session", sessionKey: before.sessionKey as string })).rejects.toThrow(/running/);
  f.state.running = false;
  await expect(f.run({ action: "rename", threadId: "native-session", sessionKey: before.sessionKey as string, title: "Stale" }, async () => { f.state.revision++; return true; })).rejects.toThrow(/during confirmation/);
  expect(f.calls.some(row => row.method === "session.mutate")).toBe(false);
});

test("Hermes inserts only into the exact running generation and interrupts with the queue held", async () => {
  const f = await fixture(); f.state.running = true;
  const before = await f.status();
  const query = { threadId: "native-session", sessionKey: before.sessionKey as string, runtimeKey: before.runtimeKey as string };
  expect(await f.run({ action: "steer", ...query, message: "Analyze only" })).toMatchObject({ status: "instructionQueued" });
  expect(await f.run({ action: "interrupt", ...query })).toMatchObject({ status: "interrupted" });
  expect(f.calls.find(row => row.method === "session.steer")?.params).toEqual({ session_id: "native-session", execution_generation: 7, text: "Analyze only" });
  expect(f.calls.find(row => row.method === "session.interrupt")?.params.hold_queue).toBe(true);
  await expect(f.run({ action: "steer", ...query, message: "Stale" })).rejects.toThrow(/changed or ended/);
});

test("Hermes never replays an accepted write whose acknowledgement is lost", async () => {
  const f = await fixture(), before = await f.status(); f.state.drop = "session.mutate";
  const result = await f.run({ action: "rename", threadId: "native-session", sessionKey: before.sessionKey as string, title: "Committed" });
  expect(result).toMatchObject({ status: "unverified", requestId: expect.any(String) });
  expect(f.state.title).toBe("Committed");
  expect(f.calls.filter(row => row.method === "session.mutate")).toHaveLength(1);
  expect(JSON.stringify(result)).not.toContain(f.ticket);
});

test("Hermes source changes after confirmation prevent delivery", async () => {
  const f = await fixture(), before = await f.status(); let changed = false;
  f.source.assertCurrent = () => { if (changed) throw new Error("Source changed"); };
  await expect(f.run({ action: "rename", threadId: "native-session", sessionKey: before.sessionKey as string, title: "Blocked" }, async () => { changed = true; return true; })).rejects.toThrow(/Source changed/);
  expect(f.calls.some(row => row.method === "session.mutate")).toBe(false);
});

test("Pi exposes scoped Hermes controls and Full still confirms each write through the connected native application", async () => {
  const f = await fixture(); writeFileSync(join(f.home, "config.yaml"), "model: original-model\n");
  const app = await nativeAppFixture("hermes", dataDir => ({ HOME: dataDir, USERPROFILE: dataDir, HERMES_HOME: f.home, FIXTURE_HERMES_CONTROL: f.targetFile }), { cli: f.source.cli });
  try {
    const { bot } = await app.request("POST", "/api/bots", { name: "Hermes fixture manager" }, 201);
    await app.request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" });
    const call = async (args: Record<string, unknown>, decision?: "allow" | "deny", error = false) => {
      app.plan(bot.id, { steps: [{ tool: "coding_threads", arguments: { application: "hermes", ...args }, expectError: error || decision === "deny" }], reply: "Verified fixture." });
      const messages = async () => (await app.request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages as any[];
      await app.request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Manage my selected isolated Hermes chat." }, 202);
      if (decision) {
        const card = async () => (await messages()).find(row => row.card?.requestId && !row.card.answered)?.card;
        await expect.poll(card, { timeout: 20_000 }).toBeTruthy();
        expect(f.state.title).toBe("Original chat");
        await app.request("POST", `/api/threads/${bot.threadId}/respond`, { requestId: (await card()).requestId, behavior: decision });
      }
      const settled = await runControlAiBot(["wait", "--url", app.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30"]);
      const tool = (await messages()).filter(row => row.tool?.name === "coding_threads").at(-1)?.tool;
      expect(tool, JSON.stringify(settled).slice(-2000)).toMatchObject({ ok: !(error || decision === "deny") });
      expect(settled).toMatchObject({ status: "settled" });
      const traces = readFileSync(app.planPath + ".evidence.jsonl", "utf8").trim().split("\n").map(line => JSON.parse(line));
      const trace = traces.findLast(row => row.botId === bot.id && row.evidence?.some((entry: any) => entry.step.tool === "coding_threads"));
      const evidence = trace?.evidence.findLast((entry: any) => entry.step.tool === "coding_threads");
      expect(evidence?.message.role).toBe("tool");
      expect(evidence?.event.ok).toBe(!(error || decision === "deny"));
      expect(typeof evidence?.message.content).toBe("string");
      return { ...tool, output: evidence.message.content as string };
    };
    const status = JSON.parse((await call({ action: "status", threadId: "native-session" })).output);
    await call({ action: "rename", threadId: "native-session", sessionKey: status.sessionKey, title: "Denied" }, "deny");
    expect(f.state.title).toBe("Original chat");
    const renamed = await call({ action: "rename", threadId: "native-session", sessionKey: status.sessionKey, title: "Approved title" }, "allow");
    expect(JSON.parse(renamed.output)).toMatchObject({ status: "renamed", title: "Approved title" });
    await app.request("PATCH", `/api/bots/${bot.id}`, { toolScope: { deny: ["native:coding_session_control"] } });
    expect(JSON.parse((await call({ action: "active_list" })).output)).toHaveProperty("observation.source", "original-runtime");
    await call({ action: "rename", threadId: "native-session", sessionKey: status.sessionKey, title: "No control grant" }, undefined, true);
    expect(f.calls.filter(row => row.method === "session.mutate")).toHaveLength(1);
  } finally { await app.close(); }
}, 180_000);
