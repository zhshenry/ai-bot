import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { WebSocketServer } from "ws";
import { runControlAiBot } from "../scripts/control-ai-bot.ts";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";

type Fixture = Awaited<ReturnType<typeof nativeAppFixture>>;
type Bot = { id: string; threadId: string };
async function manager(fixture: Fixture) {
  const { bot } = await fixture.request("POST", "/api/bots", { name: "Local CLI manager" }, 201);
  await fixture.request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" });
  return bot as Bot;
}

async function call(fixture: Fixture, bot: Bot, args: Record<string, unknown>, options: {
  decision?: "allow" | "deny"; expectError?: boolean; beforeApproval?: () => void;
} = {}) {
  const tool = args.application === "codex" ? "codex_threads" : "coding_threads";
  const expectError = options.expectError || options.decision === "deny";
  fixture.plan(bot.id, { steps: [{ tool, arguments: args, expectError }], reply: "Fixture finished." });
  const get = async () => (await fixture.request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages as any[];
  await fixture.request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: `Run ${args.action} on my selected fixture session.` }, 202);
  if (options.decision) {
    const pending = async () => (await get()).find(row => row.card?.requestId && !row.card.answered)?.card;
    await expect.poll(pending, { timeout: 20_000 }).toBeTruthy();
    options.beforeApproval?.();
    const { requestId } = await pending();
    await fixture.request("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior: options.decision });
  }
  const settled = await runControlAiBot(["wait", "--url", fixture.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30"]);
  const result = (await get()).filter(row => row.tool?.name === tool).at(-1)?.tool;
  expect(result, JSON.stringify(settled).slice(-4_000)).toMatchObject({ ok: !expectError });
  expect(settled).toMatchObject({ status: "settled" });
  return result;
}

test("Pi queues only the confirmed native Codex message and controls the exact shared turn", async () => {
  const threadId = "fixture-original-codex", turnId = "fixture-running-codex";
  const nativeCalls: Array<{ method?: string; params?: any }> = [];
  const http = createServer();
  await new Promise<void>(resolve => http.listen(0, "127.0.0.1", resolve));
  const socket = new WebSocketServer({ server: http });
  let path = "", liveStatus = "inProgress";
  socket.on("connection", client => client.on("message", raw => {
    const request = JSON.parse(raw.toString());
    nativeCalls.push(request);
    const send = (result: unknown) => client.send(JSON.stringify({ id: request.id, result }));
    switch (request.method) {
      case "initialize": send({ userAgent: "isolated-shared-codex" }); break;
      case "thread/read":
        send({ thread: { id: threadId, cwd: path, modelProvider: "fixture", status: { type: liveStatus === "inProgress" ? "active" : "idle" } } });
        break;
      case "thread/turns/list":
        client.send(JSON.stringify({ id: 999, method: "item/commandExecution/requestApproval", params: { threadId, turnId } }));
        send({ data: [{ id: turnId, status: liveStatus }] });
        break;
      case "turn/steer": send({ turnId }); break;
      case "turn/interrupt": liveStatus = "interrupted"; send({}); break;
    }
  }));
  let fixture: Fixture | undefined;
  try {
    fixture = await nativeAppFixture("codex", dataDir => {
      path = dataDir;
      const store = join(dataDir, "native-history.json");
      writeFileSync(store, JSON.stringify({ threads: [{ id: threadId, cwd: dataDir, name: "Existing fixture", modelProvider: "fixture", model: "native-model", status: { type: "notLoaded" } }], turns: { [threadId]: [] } }));
      const address = http.address();
      if (!address || typeof address === "string") throw new Error("Shared fixture did not bind.");
      return { HOME: dataDir, USERPROFILE: dataDir, CODEX_HOME: join(dataDir, ".codex"), CODEX_SQLITE_HOME: join(dataDir, ".codex"), FAKE_CODEX_CONVERSATIONS: store, FAKE_CODEX_PROXY_PORT: String(address.port) };
    });
    const bot = await manager(fixture), args = { application: "codex", threadId };
    const store = join(fixture.dataDir, "native-history.json");
    const read = () => JSON.parse(readFileSync(store, "utf8"));
    const blocked = await call(fixture, bot, { ...args, action: "queue", message: "Unbound message" }, { expectError: true });
    expect(blocked).toMatchObject({ ok: false, output: expect.stringContaining("Bind the chosen") });
    fixture.plan(bot.id, { steps: [{ tool: "codex_threads", arguments: { ...args, action: "bind" } }], reply: "Bound." });
    await fixture.turn(bot, "Bind the original fixture conversation.");
    const queue = { ...args, action: "queue", message: "Approved message" };
    const denied = await call(fixture, bot, queue, { decision: "deny", beforeApproval: () => expect(read().queue).toBeUndefined() });
    expect(denied.ok).toBe(false);
    expect(read().queue).toBeUndefined();
    const accepted = await call(fixture, bot, queue, { decision: "allow" });
    expect(JSON.parse(accepted.output)).toMatchObject({ status: "queued", threadId });
    expect(read().queue[threadId]).toHaveLength(1);
    writeFileSync(store, JSON.stringify({ ...read(), noQueue: true }));
    const unsupported = await call(fixture, bot, queue, { decision: "allow", expectError: true });
    expect(unsupported.output).toContain("does not support the message queue");
    expect(read().queue[threadId]).toHaveLength(1);
    writeFileSync(store, JSON.stringify({ ...read(), noQueue: false, dropQueueAck: true }));
    const uncertain = await call(fixture, bot, { ...queue, message: "Ack was lost" }, { decision: "allow", expectError: true });
    const lost = JSON.parse(uncertain.output);
    expect(lost).toMatchObject({ threadId, status: "unverified", receiptId: expect.any(String) });
    const queueStatus = await call(fixture, bot, { ...args, action: "queue_status", receiptId: lost.receiptId });
    expect(JSON.parse(queueStatus.output)).toMatchObject({ status: "queued", queued: [{ receiptId: lost.receiptId }] });
    expect(read().queue[threadId]).toHaveLength(2);
    expect(read().turns[threadId]).toEqual([]);

    const status = await call(fixture, bot, { ...args, action: "status" });
    expect(JSON.parse(status.output)).toMatchObject({ status: "active", activeTurnId: turnId });
    const steer = { ...args, action: "steer", message: "One extra instruction" };
    expect((await call(fixture, bot, { ...steer, turnId: "stale-turn" }, { decision: "allow", expectError: true })).ok).toBe(false);
    expect(nativeCalls.some(rpc => rpc.method === "turn/steer")).toBe(false);
    const steered = await call(fixture, bot, { ...steer, turnId }, { decision: "allow" });
    expect(JSON.parse(steered.output)).toMatchObject({ threadId, turnId, status: "instructionAccepted" });
    expect(nativeCalls.filter(rpc => rpc.method === "turn/steer")).toEqual([expect.objectContaining({ params: expect.objectContaining({ threadId, expectedTurnId: turnId }) })]);
    const interrupted = await call(fixture, bot, { ...args, action: "interrupt", turnId }, { decision: "allow" });
    expect(JSON.parse(interrupted.output)).toMatchObject({ threadId, turnId, status: "interrupted" });
    expect(nativeCalls.filter(rpc => rpc.method === "turn/interrupt")).toEqual([expect.objectContaining({ params: { threadId, turnId } })]);
    expect(nativeCalls.some(rpc => ["turn/start", "thread/start", "thread/resume"].includes(rpc.method ?? "") || "error" in rpc)).toBe(false);
  } finally {
    await fixture?.close();
    for (const client of socket.clients) client.terminate();
    await new Promise<void>(resolve => socket.close(() => http.close(() => resolve())));
  }
}, 180_000);

test("Pi reads and stops only the selected Claude background chat after confirmation", async () => {
  const cli = fileURLToPath(new URL("./testing/fake-claude-background.ts", import.meta.url));
  const jobId = "0a1b2c3d";
  const fixture = await nativeAppFixture("claude", dataDir => {
    const home = join(dataDir, "selected-claude");
    mkdirSync(home);
    const background = { kind: "background", id: jobId, sessionId: "native-claude-conversation", cwd: dataDir, startedAt: 1770000000000, name: "Selected fixture", state: "working", status: "busy" };
    writeFileSync(join(home, "jobs.json"), JSON.stringify([background, { ...background, id: "0a1b2c3e", sessionId: undefined }, { ...background, kind: "interactive" }]));
    return { HOME: dataDir, USERPROFILE: dataDir, CLAUDE_CONFIG_DIR: home };
  }, { cli });
  try {
    const bot = await manager(fixture), application = "claude";
    const list = await call(fixture, bot, { application, action: "background_list" });
    const { jobs } = JSON.parse(list.output);
    expect(jobs).toEqual([expect.objectContaining({ jobId, state: "working", activity: "busy" })]);
    const { jobKey } = jobs[0];
    const output = await call(fixture, bot, { application, action: "logs", jobId, jobKey });
    expect(JSON.parse(output.output)).toMatchObject({ output: "Claude fixture output\n" });
    const changed = await call(fixture, bot, { application, action: "stop", jobId, jobKey: "0".repeat(64) }, { expectError: true });
    expect(changed).toMatchObject({ ok: false, output: expect.stringContaining("changed") });
    const cmdLog = () => readFileSync(join(fixture.dataDir, "selected-claude", "calls.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    const stop = { application, action: "stop", jobId, jobKey };
    await call(fixture, bot, stop, { decision: "deny", beforeApproval: () => expect(cmdLog().some(args => args[0] === "stop")).toBe(false) });
    expect(cmdLog().some(args => args[0] === "stop")).toBe(false);
    const stopped = await call(fixture, bot, stop, { decision: "allow" });
    expect(JSON.parse(stopped.output)).toEqual({ jobId, status: "stopped" });
    expect(cmdLog().filter(args => args[0] === "stop")).toEqual([["stop", jobId]]);
  } finally { await fixture.close(); }
}, 120_000);
