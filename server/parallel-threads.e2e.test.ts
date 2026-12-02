import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { verificationServerArgs, verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { BROWSER_HANDED_OVER, browserBusyText } from "./host/browser-seats.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";
import { startPiModelSequence } from "./testing/pi-model-sequence.ts";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";

class Fixture {
  readonly home = mkdtempSync(join(tmpdir(), "aibot-parallel-"));
  readonly tasks = piTaskFixture(this.home, (method, path, body) => this.api(method, path, body));
  readonly threads: string[] = [];
  base = "";
  extraEnv: Record<string, string> = {};
  private child?: ChildProcess;
  private provider?: Awaited<ReturnType<typeof startPiModelSequence>>;

  async api(method: string, path: string, body?: unknown) {
    const response = await fetch(this.base + path, { method, headers: { origin: this.base, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => null) as any };
  }
  async start() {
    mkdirSync(join(this.home, "tmp"));
    const port = await freePortBlock([0, 1]);
    this.base = `http://127.0.0.1:${port}`;
    this.provider = await startPiModelSequence(this.home, this.base, { "fixture-model": "Parallel task finished." });
    const env = { ...verificationServerEnvironment({}, this.home, port), ...this.extraEnv };
    this.child = spawn(process.execPath, verificationServerArgs(env), { env, stdio: ["ignore", "ignore", "pipe"] });
    let output = "";
    this.child.stderr!.on("data", chunk => { output += chunk; });
    await expect.poll(async () => {
      if (this.child!.exitCode !== null || this.child!.signalCode !== null) throw new Error(output);
      try { return (await fetch(this.base + "/api/health", { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; }
    }, { timeout: 40_000 }).toBe(true);
  }
  finish(threadId: string) { writeFileSync(join(this.home, threadId + ".gate"), "finish"); }
  release() { for (const id of this.threads) this.finish(id); }
  servers(threadId: string) {
    const mounted = this.tasks.traces().findLast(turn => turn.threadId === threadId)?.integrations;
    if (!mounted) throw new Error("No Pi turn for thread " + threadId);
    return { browser: mounted.browser, computer: mounted.localComputer };
  }
  async stop() {
    this.release();
    try { await this.tasks.close(); } finally {
      await waitForExit(this.child, { signal: "SIGTERM" });
      await this.provider?.close();
      await removeTempDir(this.home);
    }
  }
}

async function botWithThreads(f: Fixture, count: number) {
  const created = await f.api("POST", "/api/bots", { name: "Scout" });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const bot = created.body.bot as { id: string; threadId: string };
  const threads = [bot.threadId];
  while (threads.length < count) threads.push((await f.tasks.completedTask(bot.id, "Background " + threads.length)).threadId);
  f.threads.push(...threads);
  f.tasks.setPlan(bot.id, { gateFile: join(f.home, "{{threadId}}.gate"), reply: "Parallel task finished." });
  return { botId: bot.id, threads };
}
const botRow = async (f: Fixture, botId: string) => (await f.api("GET", "/api/bots?messages=0")).body.bots.find((row: any) => row.id === botId);
const busyThreads = async (f: Fixture, botId: string) => (await botRow(f, botId)).tasks.filter((task: any) => task.busy).map((task: any) => task.threadId as string);
const send = async (f: Fixture, botId: string, threadId: string, text: string) => {
  const sent = await f.api("POST", `/api/bots/${botId}/messages`, { threadId, text });
  expect(sent.status, JSON.stringify(sent.body)).toBe(202);
  expect(sent.body.queued, JSON.stringify(sent.body)).toBeUndefined();
};
const rows = async (f: Fixture, threadId: string) => ((await f.api("GET", `/api/threads/${threadId}/messages?limit=30`)).body.messages as any[])
  .map((message) => message.tool?.name).filter((name): name is string => typeof name === "string");
const internal = async (f: Fixture, path: string, token: string, body: unknown) => {
  const response = await fetch(`${f.base}${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() as any };
};

describe("local Pi conversations", () => {
  let f: Fixture;
  afterEach(async () => { await f?.stop(); });

  it("runs the main chat and two background conversations concurrently until the last one finishes", async () => {
    f = new Fixture();
    await f.start();
    const { botId, threads } = await botWithThreads(f, 3);
    await Promise.all(threads.map((id, i) => send(f, botId, id, "Job " + i)));
    await expect.poll(() => f.tasks.traces().filter(turn => turn.botId === botId).length, { timeout: 20_000 }).toBe(3);
    expect((await busyThreads(f, botId)).sort()).toEqual([...threads].sort());
    f.finish(threads[0]!);
    await expect.poll(async () => (await busyThreads(f, botId)).sort(), { timeout: 20_000 }).toEqual(threads.slice(1).sort());
    expect((await botRow(f, botId)).busy).toBe(true);
    f.release();
    await expect.poll(async () => (await botRow(f, botId)).busy, { timeout: 20_000 }).toBe(false);
    for (const id of threads) expect((await f.tasks.messages(id)).some(row => row.text === "Parallel task finished.")).toBe(true);
  }, 90_000);

  it("queues a second background task at the configured limit while keeping the main chat available", async () => {
    f = new Fixture();
    await f.start();
    const { botId, threads } = await botWithThreads(f, 3);
    const [main, first, second] = threads as [string, string, string];
    expect((await f.api("PATCH", "/api/config", { threads: { maxConcurrentPerBot: 1 } })).status).toBe(200);
    await send(f, botId, first, "Hold the background slot.");
    await expect.poll(() => f.tasks.traces().some(turn => turn.threadId === first), { timeout: 20_000 }).toBe(true);
    const queued = await f.api("POST", `/api/bots/${botId}/messages`, { threadId: second, text: "Wait for the slot." });
    expect(queued.body).toMatchObject({ queued: true, reason: "capacity" });
    await send(f, botId, main, "Answer the person while the background slot is occupied.");
    await expect.poll(async () => (await busyThreads(f, botId)).sort()).toEqual([main, first].sort());
    f.finish(main);
    f.finish(first);
    await expect.poll(() => f.tasks.traces().filter(turn => turn.threadId === second).length, { timeout: 20_000 }).toBe(1);
    f.finish(second);
    await expect.poll(async () => (await botRow(f, botId)).busy, { timeout: 20_000 }).toBe(false);
    expect((await f.tasks.messages(second)).filter(message => message.text === "Parallel task finished.")).toHaveLength(1);
  }, 90_000);
});

/** An agent-browser stand-in answering MCP: no Chrome, no page. */
function inertBrowser(dir: string) {
  const browser = join(dir, "agent-browser");
  writeFileSync(browser, [
    "#!/usr/bin/env node",
    'import { createInterface } from "node:readline";',
    'if (process.argv[2] === "mcp") {',
    '  createInterface({ input: process.stdin }).on("line", (line) => {',
    '    const message = JSON.parse(line); if (message.id === undefined) return;',
    '    const result = message.method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "inert-browser", version: "1" } }',
    '      : message.method === "tools/list" ? { tools: [{ name: "agent_browser_snapshot", inputSchema: { type: "object" } }] }',
    '      : { content: [{ type: "text", text: "inert browser action" }] };',
    '    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\\n");',
    '  });',
    '} else { if (process.argv[2] === "session") console.log(JSON.stringify({ success: true, data: { sessions: [] } })); process.exit(0); }',
  ].join("\n"), { mode: 0o755 });
  return browser;
}
const browse = (f: Fixture, threadId: string) => internal(f, "/api/internal/browser/mcp", f.servers(threadId).browser.env.AI_BOT_MCP_TOKEN_BROWSER, {
  method: "tools/call", params: { name: "agent_browser_snapshot", arguments: {} },
});

// The stand-in is a script with a shebang, which Windows cannot run as a program.
describe.skipIf(process.platform === "win32")("two local conversations sharing a browser", () => {
  let f: Fixture;
  afterEach(async () => { await f?.stop(); });
  const running = async (env: Record<string, string>) => {
    f = new Fixture();
    f.extraEnv = { AI_BOT_AGENT_BROWSER_PATH: inertBrowser(f.home), AI_BOT_COMPUTER_CALL_WAIT_MS: "500", ...env };
    await f.start();
    const { botId, threads } = await botWithThreads(f, 2);
    await send(f, botId, threads[0]!, "First job");
    await send(f, botId, threads[1]!, "Second job");
    await expect.poll(() => f.tasks.traces().filter(turn => turn.botId === botId).length, { timeout: 20_000, interval: 50 }).toBe(2);
    return { botId, threads };
  };

  it("wait in plain sight while both keep working, and the second gets it when the first finishes", async () => {
    const { botId, threads } = await running({});
    expect((await browse(f, threads[0]!)).body.result.isError).toBeFalsy();
    const waiting = await browse(f, threads[1]!);
    expect(waiting.status, "the second thread's call is answered, not refused").toBe(200);
    expect(waiting.body.result).toEqual({ isError: true, content: [{ type: "text", text: browserBusyText(500) }] });
    expect((await rows(f, threads[1]!)).find((name) => name.startsWith("Waiting for the browser")), "the person sees why").toContain("Scout is using it");
    expect((await busyThreads(f, botId)).sort(), "both threads run at once").toEqual([...threads].sort());
    f.finish(threads[0]!);
    await expect.poll(async () => (await browse(f, threads[1]!)).body.result.isError, { timeout: 20_000, interval: 100 }).toBeFalsy();
    await expect.poll(() => rows(f, threads[1]!), { timeout: 10_000, interval: 50 }).toContain("The browser is free. Continuing.");
    f.release();
    await expect.poll(async () => (await botRow(f, botId)).busy, { timeout: 20_000, interval: 100 }).toBe(false);
  }, 90_000);

  it("hand the browser over once its holder has stopped using it, and the holder does not act on a page it did not open", async () => {
    const { botId, threads } = await running({ AI_BOT_BROWSER_IDLE_HANDOVER_MS: "200", AI_BOT_COMPUTER_CALL_WAIT_MS: "5000" });
    expect((await browse(f, threads[0]!)).body.result.isError).toBeFalsy();
    expect((await browse(f, threads[1]!)).body.result.isError, "taken from a holder that went quiet, with both turns still running").toBeFalsy();
    expect((await busyThreads(f, botId)).sort()).toEqual([...threads].sort());
    expect((await browse(f, threads[0]!)).body.result.content[0].text).toBe(BROWSER_HANDED_OVER);
    expect((await browse(f, threads[0]!)).body.result.isError).toBeFalsy();
    f.release();
    await expect.poll(async () => (await botRow(f, botId)).busy, { timeout: 20_000, interval: 100 }).toBe(false);
  }, 90_000);
});

// One relay stands in for the Admin's Boat proxy; a picture stands in for the desktop.
const FRAME = Buffer.from("/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64");
describe("two local conversations using the group desktop", () => {
  let f: Fixture;
  const servers: Server[] = [];
  afterEach(async () => {
    await f?.stop();
    for (const server of servers.splice(0)) { server.closeAllConnections(); server.close(); }
  });

  it("both run from the start, and only the one that reaches for the screen second waits, saying so", async () => {
    const boxes: Array<{ id: string; state: string; name?: string }> = [];
    const relay = createServer((req, res) => {
      const path = new URL(req.url ?? "/", "http://relay.test").pathname.replace(/^\/relay\/api\/box\/v1/, "");
      let raw = "";
      req.on("data", (chunk) => { raw += chunk; });
      req.on("end", () => {
        const answer = (status: number, payload: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(payload)); };
        if (path === "/boxes" && req.method === "GET") return answer(200, { ok: true, boxes, pageInfo: { nextCursor: null } });
        if (path === "/boxes" && req.method === "POST") { const box = { id: "bx_23456789", state: "ready" }; boxes.push(box); return answer(201, { ok: true, box }); }
        const [, id = "", verb = ""] = /^\/boxes\/([^/]+)(?:\/(.+))?$/.exec(path) ?? [];
        const box = boxes.find((candidate) => candidate.id === id);
        if (!box) return answer(404, { ok: false, code: "not_found", message: "Not found" });
        if (!verb && req.method === "PATCH") { box.name = JSON.parse(raw).name; return answer(200, { ok: true, box }); }
        if (!verb && req.method === "GET") return answer(200, { ok: true, box });
        if (verb === "desktop") return answer(200, { desktopUrl: `https://desktop.invalid/${box.id}` });
        if (verb === "commands") return answer(200, { exitCode: 0, stdout: "captured", stderr: "" });
        if (verb === "artifacts") { res.writeHead(200, { "content-type": "image/jpeg", "content-length": String(FRAME.length) }); return res.end(FRAME); }
        return answer(404, { ok: false, code: "not_found", message: "Not found" });
      });
    });
    servers.push(relay);
    await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
    const relayBase = `http://127.0.0.1:${(relay.address() as AddressInfo).port}`;
    f = new Fixture();
    f.extraEnv = { AI_BOT_BOAT_API: `${relayBase}/own-key-must-not-be-used`, AI_BOT_CLOUD_BOAT_URL: `${relayBase}/relay/api/box/v1`, AI_BOT_CLOUD_BOAT_TOKEN: "box_aibot_fixture", AI_BOT_COMPUTER_CALL_WAIT_MS: "500" };
    await f.start();
    const requestId = randomUUID();
    const made = await f.api("POST", "/api/team-computers", { requestId, name: "Ops desktop", acknowledgeCost: true });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const { botId, threads } = await botWithThreads(f, 2);
    expect((await f.api("PATCH", `/api/bots/${botId}`, { section: "Ops" })).status).toBe(200);
    const assigned = await f.api("PATCH", `/api/team-computers/${requestId}`, { section: "Ops", acknowledgeSharedAccess: true });
    expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);

    await send(f, botId, threads[0]!, "First job");
    await send(f, botId, threads[1]!, "Second job");
    await expect.poll(() => f.tasks.traces().filter(turn => turn.botId === botId).length, { timeout: 20_000, interval: 50 }).toBe(2);
    expect((await busyThreads(f, botId)).sort(), "neither has touched the computer, so neither waited for it").toEqual([...threads].sort());
    expect((await rows(f, threads[1]!)).filter((name) => name.startsWith("Waiting for its turn"))).toEqual([]);

    const screenshot = (threadId: string) => {
      const env = f.servers(threadId).computer.env;
      return internal(f, "/api/internal/computer/mcp", env.AI_BOT_MCP_TOKEN_COMPUTER, { method: "tools/call", params: { name: "screenshot", arguments: {} } });
    };
    let first = await screenshot(threads[0]!);
    for (let attempt = 0; attempt < 40 && first.body.result?.isError; attempt++) first = await screenshot(threads[0]!);
    expect(first.body.result.isError, JSON.stringify(first.body)).toBeFalsy();
    const second = await screenshot(threads[1]!);
    expect(second.body.result).toEqual({ isError: true, content: [{ type: "text", text: expect.stringMatching(/^Another thread is using this computer\. This call was not performed\. No screen or app state was checked\. This turn is 1st in line/) }] });
    expect((await rows(f, threads[1]!)).find((name) => name.startsWith("Waiting for its turn on this computer")), "the person sees why").toContain("Scout is running");
    expect((await busyThreads(f, botId)).sort()).toEqual([...threads].sort());

    f.finish(threads[0]!);
    await expect.poll(async () => (await screenshot(threads[1]!)).body.result.isError, { timeout: 30_000, interval: 200 }).toBeFalsy();
    f.release();
    await expect.poll(async () => (await botRow(f, botId)).busy, { timeout: 20_000, interval: 100 }).toBe(false);
  }, 120_000);
});
