import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { connect } from "node:net";
import { afterEach, expect, test, vi } from "vitest";
import { assertDshHostNotAttached, controlLiveCli, parseLiveControl, type LiveControl } from "./native-live-control.ts";
import { installLiveExtension, liveExtensionFiles } from "./native-live-install.ts";
import { permitsCliControl } from "./native-cli-control.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";
import { runControlAiBot } from "../scripts/control-ai-bot.ts";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); vi.unstubAllEnvs(); });

async function fixture(application: "pi" | "deepseek" = "pi") {
  const home = mkdtempSync(join(tmpdir(), "aibot-live-control-")), cli = join(home, "pi-cli.mjs"), project = join(home, "project");
  mkdirSync(project); mkdirSync(join(home, "sessions")); writeFileSync(cli, "export {};\n");
  const file = join(home, "sessions", "original.jsonl"); writeFileSync(file, "{}\n");
  const source = { home, cli, environment: { PI_CODING_AGENT_DIR: home }, signal: AbortSignal.timeout(15_000), assertCurrent() {} };
  const settings = installLiveExtension(application, home, cli), files = liveExtensionFiles(application, home);
  const hooks = new Map<string, (...args: any[]) => any>();
  const state = { threadId: application === "pi" ? file : "native-session", title: "original", active: true, running: false, pending: false, sends: [] as string[], stopped: 0, drop: false };
  let dispose: (() => void) | undefined;
  if (application === "pi") {
    vi.stubEnv("PI_CODING_AGENT_DIR", home);
    const entry = process.argv[1]; process.argv[1] = cli;
    try {
      const { default: extension } = await import(pathToFileURL(files.moduleFile).href);
      extension({ on: (name: string, handler: (...args: any[]) => any) => hooks.set(name, handler),
        getSessionName: () => state.title, setSessionName: (value: string) => { state.title = value; },
        sendUserMessage: (value: string) => { state.sends.push(value); if (state.drop) throw new Error("lost acknowledgement"); },
      });
      const context = { cwd: project, model: { provider: "native", id: "model" },
        sessionManager: { getSessionFile: () => state.threadId }, isIdle: () => !state.running,
        hasPendingMessages: () => state.pending, abort: () => { state.stopped++; state.running = false; } };
      await hooks.get("session_start")!({}, context);
      hooks.set("nextRun", () => { state.running = true; hooks.get("agent_start")!({}, context); });
    } finally { process.argv[1] = entry; }
    dispose = () => { void hooks.get("session_shutdown")!(); };
  } else {
    vi.stubEnv("DSH_HOME", home);
    const previousEntry = process.argv[1]; process.argv[1] = cli;
    const module = await import(pathToFileURL(files.moduleFile).href);
    try { await module.apply({ connection: { createPeer: () => ({ signal: new AbortController().signal }) },
      effect: (fn: () => () => void) => { dispose = fn(); },
      on: (name: string, fn: (...args: any[]) => any) => hooks.set(name, fn),
      typertGateway: { async invoke(input: any) {
        expect(input.namespace).toBe("session"); expect(input.peer.signal).toBeDefined();
        const { request } = input.args;
        if (input.method === "list") { expect(input.args).toEqual({ _request: {} }); return { items: [{ sessionId: state.threadId, cwd: project, agentAvailable: true, projections: { values: { title: state.title } } }] }; }
        expect(request.sessionId).toBe(state.threadId);
        if (input.method === "projections") return { values: { title: state.title, modelSelection: { next: { provider: "native", model: "model" } } } };
        if (input.method === "state") return { cursor: 4, active: state.active, running: state.running, queue: [], pendingInput: [] };
        if (input.method === "rename") { state.title = request.title; return { title: state.title, seq: 5 }; }
        if (input.method === "cancel") { state.stopped++; state.running = false; return { accepted: true }; }
        if (input.method === "prompt") { expect(["queue", "steer"]).toContain(request.mode); state.sends.push(request.content[0].text); return { accepted: true }; }
        throw new Error("Unsupported endpoint");
      } },
    }, { home, entry: cli }); } finally { process.argv[1] = previousEntry; }
    for (let i = 0; i < 100 && !readdirSync(join(home, "aibot-control")).some(path => path.endsWith(".json")); i++) await new Promise(resolve => setTimeout(resolve, 10));
    hooks.set("nextRun", () => { state.running = true; hooks.get("api-session/status")!(state.threadId, true); });
  }
  cleanup.push(async () => { dispose?.(); await new Promise(resolve => setTimeout(resolve, 20)); await removeTempDir(home); });
  const run = (query: Omit<LiveControl, "application">, approve = async (_details: Record<string, unknown>) => true) => controlLiveCli(source, { application, ...query }, approve);
  const status = () => run({ action: "status", threadId: state.threadId });
  return { home, cli, state, hooks, source, run, status, settings };
}

test("native control remains behind connector and tool permissions with validated arguments", () => {
  for (const application of ["pi", "deepseek"] as const) {
    expect(permitsCliControl(undefined, application)).toBe(true);
    for (const name of ["run_cli", "coding_threads", "coding_session_control"]) expect(permitsCliControl({ deny: [`native:${name}`] }, application)).toBe(false);
    expect(parseLiveControl({ application, action: "delete", threadId: "x" })).toBeNull();
    expect(parseLiveControl({ application, action: "queue", threadId: "x", message: "x" })).toBeNull();
    const keys = { sessionKey: "a".repeat(64), runtimeKey: "b".repeat(64) };
    expect(parseLiveControl({ application, action: "queue", threadId: "x", ...keys, message: "x".repeat(4001) })).toBeNull();
    expect(parseLiveControl({ application, action: "rename", threadId: "x", ...keys, title: "x".repeat(201) })).toBeNull();
    expect(parseLiveControl({ application, action: "active_list" })).not.toBeNull();
  }
});

for (const application of ["pi", "deepseek"] as const) {
  test(`${application} controls only the original session and returns no channel secrets`, async () => {
    const f = await fixture(application), list = await f.run({ action: "active_list" }), status = await f.status();
    expect(list).toMatchObject({ sessions: [{ threadId: f.state.threadId, title: "original" }] });
    expect(JSON.stringify(list)).not.toMatch(/token|endpoint|pipe|moduleHash/);
    expect(status).toMatchObject({ status: "idle", project: join(f.home, "project") });
    const approval = vi.fn(async () => true);
    expect(await f.run({ action: "rename", threadId: f.state.threadId, sessionKey: status.sessionKey as string, runtimeKey: status.runtimeKey as string, title: "new name" }, approval)).toMatchObject({ status: "renamed" });
    expect(approval).toHaveBeenCalledOnce(); expect((await f.status()).title).toBe("new name");
    const renamed = await f.status();
    expect(await f.run({ action: "queue", threadId: f.state.threadId, sessionKey: renamed.sessionKey as string, runtimeKey: renamed.runtimeKey as string, message: "read only" })).toMatchObject({ status: application === "pi" ? "messageSubmitted" : "instructionQueued" });
    expect(f.state.sends).toEqual(["read only"]);
    f.hooks.get("nextRun")!(); const running = await f.status();
    expect(await f.run({ action: "interrupt", threadId: f.state.threadId, sessionKey: running.sessionKey as string, runtimeKey: running.runtimeKey as string })).toMatchObject({ status: "interruptRequested" });
    expect(f.state.stopped).toBe(1); expect((await f.status()).status).toBe("idle");
  });

  test(`${application} rejects denial, changed execution and wrong session without writing`, async () => {
    const f = await fixture(application), current = await f.status();
    const query = { action: "queue" as const, threadId: f.state.threadId, sessionKey: current.sessionKey as string, runtimeKey: current.runtimeKey as string, message: "do not send" };
    await expect(f.run(query, async () => false)).rejects.toThrow(/Permission denied/);
    await expect(f.run({ ...query, threadId: "not-the-original" })).rejects.toThrow(/missing|multiple/);
    const result = await f.run(query, async () => { f.hooks.get("nextRun")!(); return true; });
    expect(result.status).toBe("unverified"); expect(f.state.sends).toEqual([]);
    await expect(f.run(query)).rejects.toThrow(/changed/);
  });
}

test("Pi unknown writes keep a receipt and never send a second prompt", async () => {
  const f = await fixture(), status = await f.status(); f.state.drop = true;
  const result = await f.run({ action: "queue", threadId: f.state.threadId, sessionKey: status.sessionKey as string, runtimeKey: status.runtimeKey as string, message: "one prompt" });
  expect(result.status).toBe("unverified"); expect(f.state.sends).toHaveLength(1);
  expect(await f.status()).toMatchObject({ recentRequests: [{ requestId: result.requestId, status: "unverified" }] });
});

test("wrong channel authentication cannot inspect or change the original session", async () => {
  const f = await fixture(), path = readdirSync(join(f.home, "aibot-control")).find(file => file.endsWith(".json"))!;
  const manifest = JSON.parse(readFileSync(join(f.home, "aibot-control", path), "utf8"));
  const reply = await new Promise<string>((resolve, reject) => {
    const socket = connect(manifest.endpoint); let data = "";
    socket.on("error", reject); socket.on("connect", () => socket.write(JSON.stringify({ ...manifest, token: "0".repeat(64), action: "active_list" }) + "\n"));
    socket.on("data", chunk => { data += chunk.toString(); if (data.includes("\n")) { socket.destroy(); resolve(data); } });
  });
  expect(JSON.parse(reply).ok).toBe(false); expect(f.state.sends).toEqual([]);
});

test("extension installation requires confirmation and preserves conflicting user files", async () => {
  const f = await fixture(); const details = vi.fn(async () => false);
  await expect(f.run({ action: "enable_control" }, details)).rejects.toThrow(/Permission denied/);
  const files = liveExtensionFiles("pi", f.home); writeFileSync(files.moduleFile, "user-owned code");
  expect(() => installLiveExtension("pi", f.home, f.cli)).toThrow(/different native extension/);
  await expect(f.status()).rejects.toThrow(/changed/);
});

test("native source replacement and a new execution invalidate old control snapshots", async () => {
  const f = await fixture(), old = await f.status();
  f.hooks.get("nextRun")!(); const first = await f.status();
  f.state.running = false; f.hooks.get("nextRun")!();
  await expect(f.run({ action: "interrupt", threadId: f.state.threadId, sessionKey: first.sessionKey as string, runtimeKey: first.runtimeKey as string })).rejects.toThrow(/changed/);
  expect(f.state.stopped).toBe(0);
  let changed = false; f.source.assertCurrent = () => { if (changed) throw new Error("Connection changed"); };
  const current = await f.status();
  await expect(f.run({ action: "queue", threadId: f.state.threadId, sessionKey: current.sessionKey as string, runtimeKey: current.runtimeKey as string, message: "never send" }, async () => { changed = true; return true; })).rejects.toThrow(/Connection changed/);
  expect(f.state.sends).toEqual([]); expect(old.runtimeKey).not.toBe(current.runtimeKey);
});

test("redirected channel manifests cannot open other endpoints or native profiles", async () => {
  const f = await fixture(), file = join(f.home, "aibot-control", readdirSync(join(f.home, "aibot-control")).find(path => path.endsWith(".json"))!);
  const original = readFileSync(file, "utf8"), saved = JSON.parse(original);
  try {
    for (const override of [{ endpoint: "\\\\remote-host\\pipe\\other" }, { home: join(f.home, "other-profile") }, { entry: join(f.home, "other-cli.mjs") }]) {
      writeFileSync(file, JSON.stringify({ ...saved, ...override }));
      await expect(f.status()).rejects.toThrow(/No verified/);
    }
  } finally { writeFileSync(file, original); }
});

test("two live native instances of the same session cannot be silently selected for writes", async () => {
  const f = await fixture(), current = await f.status(), files = liveExtensionFiles("pi", f.home);
  const runtime = await import(pathToFileURL(join(dirname(files.moduleFile), "runtime.mjs")).href);
  const bridge = await runtime.startLiveBridge("pi", f.home, f.cli, files.moduleFile, {
    list: async () => [current], status: async () => current, write: async () => { throw new Error("must not write"); },
  });
  cleanup.push(() => bridge.close());
  const approve = vi.fn(async () => true);
  await expect(f.run({ action: "queue", threadId: f.state.threadId, sessionKey: current.sessionKey as string, runtimeKey: current.runtimeKey as string, message: "never send" }, approve)).rejects.toThrow(/multiple native/);
  expect(approve).not.toHaveBeenCalled(); expect(f.state.sends).toEqual([]);
});

test("an attached DSH session cannot be continued in a competing ACP process", async () => {
  const f = await fixture("deepseek");
  await expect(assertDshHostNotAttached(f.source, f.state.threadId)).rejects.toThrow(/original DSH Host/);
  f.hooks.get("nextRun")!();
  await expect(assertDshHostNotAttached(f.source, f.state.threadId)).rejects.toThrow(/original DSH Host/);
  f.state.running = false; f.state.active = false;
  await expect(assertDshHostNotAttached(f.source, f.state.threadId)).resolves.toBeUndefined();
  expect(f.state.sends).toEqual([]);
});

test("Pi Bot tool uses the connected original bridge and Full still confirms writes", async () => {
  const f = await fixture(); writeFileSync(join(f.home, "settings.json"), JSON.stringify({ defaultProvider: "native", defaultModel: "model" }));
  const app = await nativeAppFixture("pi", dataDir => ({ HOME: dataDir, USERPROFILE: dataDir, PI_CODING_AGENT_DIR: f.home }), { cli: f.cli });
  try {
    const { bot } = await app.request("POST", "/api/bots", { name: "Pi original-session manager" }, 201);
    await app.request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" });
    const call = async (query: Record<string, unknown>, decision?: "allow" | "deny", error = false) => {
      app.plan(bot.id, { steps: [{ tool: "coding_threads", arguments: { application: "pi", ...query }, expectError: error || decision === "deny" }], reply: "Fixture verified." });
      const messages = async () => (await app.request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages as any[];
      await app.request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Manage my isolated original Pi session." }, 202);
      if (decision) {
        const card = async () => (await messages()).find(row => row.card?.requestId && !row.card.answered)?.card;
        await expect.poll(card, { timeout: 20_000 }).toBeTruthy();
        expect(f.state.title).toBe("original");
        await app.request("POST", `/api/threads/${bot.threadId}/respond`, { requestId: (await card()).requestId, behavior: decision });
      }
      const settled = await runControlAiBot(["wait", "--url", app.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30"]);
      expect(settled).toMatchObject({ status: "settled" });
      const tool = (await messages()).filter(row => row.tool?.name === "coding_threads").at(-1)?.tool;
      expect(tool, JSON.stringify(settled).slice(-1200)).toMatchObject({ ok: !(error || decision === "deny") });
      const traces = readFileSync(app.planPath + ".evidence.jsonl", "utf8").trim().split("\n").map(line => JSON.parse(line));
      const trace = traces.findLast(row => row.botId === bot.id && row.evidence?.some((entry: any) => entry.step.tool === "coding_threads"));
      const evidence = trace?.evidence.findLast((entry: any) => entry.step.tool === "coding_threads");
      expect(evidence?.message.role).toBe("tool");
      expect(evidence?.event.ok).toBe(!(error || decision === "deny"));
      expect(typeof evidence?.message.content).toBe("string");
      return { ...tool, output: evidence.message.content as string };
    };
    const current = JSON.parse((await call({ action: "status", threadId: f.state.threadId })).output);
    const target = { threadId: f.state.threadId, sessionKey: current.sessionKey, runtimeKey: current.runtimeKey };
    await call({ action: "rename", ...target, title: "Denied title" }, "deny"); expect(f.state.title).toBe("original");
    expect(JSON.parse((await call({ action: "rename", ...target, title: "Approved title" }, "allow")).output)).toMatchObject({ status: "renamed" });
    await app.request("PATCH", `/api/bots/${bot.id}`, { toolScope: { deny: ["native:coding_session_control"] } });
    expect(JSON.parse((await call({ action: "active_list" })).output)).toHaveProperty("observation.source", "original-runtime");
    await call({ action: "rename", ...target, title: "No grant" }, undefined, true);
  } finally { await app.close(); }
}, 180_000);
