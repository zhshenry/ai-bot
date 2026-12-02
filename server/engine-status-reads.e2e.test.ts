import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vitest";
import { runControlAiBot, verificationServerArgs, verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { startPiFixture } from "../scripts/testing/pi-fixture.ts";
import { freePortBlock } from "./testing/ports.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FAKE_CLI = join(ROOT, "server/testing/fake-claude-cli.ts");

const homes: string[] = [];
const children: ChildProcess[] = [];
const providers: Awaited<ReturnType<typeof startPiFixture>>[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) await waitForExit(child, { signal: "SIGTERM" });
  for (const pi of providers.splice(0)) await pi.close();
  for (const home of homes.splice(0)) await removeTempDir(home);
});

function freshHome(extra: Record<string, unknown> = {}): string {
  const home = mkdtempSync(join(tmpdir(), "aibot-engine-status-"));
  homes.push(home);
  mkdirSync(join(home, "tmp"), { recursive: true });
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ model: "fixture-native" }));
  writeFileSync(join(home, "config.json"), JSON.stringify({
    instances: { claude: { driver: "claudeAgent", cliConnected: true, displayName: "Verification fixture", config: { cli: FAKE_CLI } }, ...extra },
  }));
  return home;
}

async function boot(home: string, knobs: Record<string, string> = {}) {
  const port = await freePortBlock([0, 1]);
  const base = `http://127.0.0.1:${port}`;
  const pi = await startPiFixture({ dataDir: home, harnessOrigin: base, scripted: true, defaultPlan: { reply: "Ready." } });
  providers.push(pi);
  const path = join(home, "config.json"), config = JSON.parse(readFileSync(path, "utf8"));
  config.instances["pi-agent"] = { driver: "pi-agent", config: { url: pi.url, key: "fixture-only", models: ["fixture-model"] } };
  config.defaultModelSelection = { instanceId: "pi-agent", model: "fixture-model" };
  writeFileSync(path, JSON.stringify(config));
  const env = verificationServerEnvironment({ ...process.env, ...knobs }, home, port);
  const child = spawn(process.execPath, verificationServerArgs(env), {
    cwd: ROOT, env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let output = "";
  const capture = (chunk: Buffer) => { output += chunk; };
  child.stdout!.on("data", capture);
  child.stderr!.on("data", capture);
  await expect.poll(async () => {
    if (child.exitCode !== null) throw new Error(`server exited during boot:\n${output}`);
    try { return (await fetch(base + "/api/health")).ok; } catch { return false; }
  }, { timeout: 20_000, interval: 50 }).toBe(true);
  const call = async (method: string, path: string, body?: unknown, status = 200) => {
    const response = await fetch(base + path, {
      method, headers: { origin: base, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    expect(response.status, `${method} ${path}`).toBe(status);
    return response.json() as Promise<any>;
  };
  const stop = () => waitForExit(child, { signal: "SIGTERM" });
  return { call, control: (...args: string[]) => runControlAiBot([...args, "--url", base]) as Promise<any>, stop, output: () => output };
}

const probeCount = (log: string, probe: "version" | "help" | "auth") =>
  existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((line) => line.startsWith(`${probe} `)).length : 0;
/** For a count that is off: each probe in order (a re-read repeats version and auth; a reloaded engine repeats help too),
 * and the server's own log. */
const probeEvidence = (log: string, output: string) => `probes:\n${existsSync(log) ? readFileSync(log, "utf8") : "(none)"}\nserver:\n${output.slice(-6_000)}`;
const claudeStatus = (body: { instances: Array<{ instanceId: string; snapshot: Record<string, unknown> }> }) =>
  body.instances.find((instance) => instance.instanceId === "claude")!.snapshot;

it.each(["slow", "empty-once"])("detects a %s CLI across concurrent status reads and continues a saved chat", async (mode) => {
  const home = freshHome();
  const probes = join(home, "probes.log");
  const server = await boot(home, {
    FAKE_CLAUDE_PROBE_LOG: probes,
    ...(mode === "slow" ? { FAKE_CLAUDE_VERSION_DELAY_MS: "9000" } : { FAKE_CLAUDE_EMPTY_VERSION_ONCE: join(home, "empty-version-returned") }),
  });
  const lists = await Promise.all([server.call("GET", "/api/instances"), server.call("GET", "/api/instances"), server.call("GET", "/api/instances")]);
  for (const list of lists) expect(claudeStatus(list)).toMatchObject({ state: "available", version: expect.stringContaining("Claude Code") });
  expect(probeCount(probes, "version"), probeEvidence(probes, server.output())).toBe(mode === "slow" ? 1 : 2);
  const { bot } = await server.control("new-bot", "--name", "Detection fixture");
  const read = async () => (await server.call("GET", "/api/bots?messages=0")).bots.find((item: { id: string }) => item.id === bot.id);
  const selection = (await read()).modelSelection;
  const replies = (messages: Array<{ role: string; kind: string }>) => messages.filter((message) => message.role === "bot" && message.kind === "text");
  const initial = await server.control("messages", "--bot", bot.id);
  const turns = [];
  for (const text of ["First fixture turn", "Continue with the saved model"]) {
    await server.control("send", "--bot", bot.id, "--text", text);
    const settled = await server.control("wait", "--bot", bot.id, "--timeout", "30");
    turns.push({ text, settled });
    expect(settled).toMatchObject({ status: "settled" });
  }
  const transcript = await server.control("messages", "--bot", bot.id);
  expect(replies(transcript.messages)).toHaveLength(replies(initial.messages).length + 2);
  expect((await read()).modelSelection).toEqual(selection);
}, 90_000);

it("probes the engine's CLI once on a later start while the model lists arrive and the engine list is read", async () => {
  const home = freshHome();
  await (await boot(home)).stop();

  const probes = join(home, "probes.log");
  const release = join(home, "release-auth");
  const server = await boot(home, { FAKE_CLAUDE_PROBE_LOG: probes, FAKE_CLAUDE_HOLD_VERSION: release });

  // Like the page: its first engine list, and one more on each model list's config frame.
  const lists = [server.call("GET", "/api/instances"), server.call("GET", "/api/instances"), server.call("GET", "/api/instances")];
  await expect.poll(() => probeCount(probes, "version"), { timeout: 10_000 }).toBe(1);
  writeFileSync(release, "");
  for (const list of await Promise.all(lists)) expect(claudeStatus(list)).toMatchObject({ state: "available" });
  expect(claudeStatus(await server.call("GET", "/api/instances"))).toMatchObject({ state: "available" });
  expect(probeCount(probes, "version")).toBe(1);
  expect(probeCount(probes, "auth")).toBe(0);
}, 60_000);

it("refreshes the connected CLI after its local settings or executable changes and reuses cached reads", async () => {
  const home = freshHome(), probes = join(home, "probes.log");
  const server = await boot(home, { FAKE_CLAUDE_PROBE_LOG: probes });
  const engines = () => server.call("GET", "/api/instances");
  const status = () => engines().then(claudeStatus);
  expect(await status()).toMatchObject({ state: "available", version: expect.stringContaining("Claude Code") });
  const first = probeCount(probes, "version");
  expect((await status()).state).toBe("available");
  expect(probeCount(probes, "version")).toBe(first);

  writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ model: "changed-model" }));
  const refreshed = await server.call("POST", "/api/instances/claude/refresh-models", {});
  const native = refreshed.instances.find((row: any) => row.instanceId === "claude");
  expect(native.models.options.map((model: { id: string }) => model.id)).toContain("changed-model");
  expect(native.snapshot).not.toHaveProperty("authenticated");
  expect(await server.call("POST", "/api/instances/claude/claude-update", {})).toMatchObject({ ok: true });
  const before = probeCount(probes, "version");
  expect((await status()).state).toBe("available");
  expect(probeCount(probes, "version")).toBe(before + 1);
  await status();
  expect(probeCount(probes, "version")).toBe(before + 1);
}, 60_000);

it("hides and shows a provider without reloading its engine, and a read after a global invalidation still probes each engine once", async () => {
  const home = freshHome({ claude2: { driver: "claudeAgent", cliConnected: true, displayName: "Second fixture", config: { cli: FAKE_CLI } } });
  const probes = join(home, "probes.log");
  const server = await boot(home, { FAKE_CLAUDE_PROBE_LOG: probes });
  const ids = (body: { instances: Array<{ instanceId: string }> }) => body.instances.map((instance) => instance.instanceId);
  const counts = () => ({ version: probeCount(probes, "version"), auth: probeCount(probes, "auth") });
  const patch = (hidden: boolean) => server.call("PATCH", "/api/instances/claude2", { hidden });

  expect(ids(await server.call("GET", "/api/instances"))).toEqual(expect.arrayContaining(["claude", "claude2"]));
  const warm = counts();

  expect(ids(await patch(true))).not.toContain("claude2");
  expect(counts()).toEqual(warm);
  expect(ids(await patch(false))).toContain("claude2");
  expect(counts()).toEqual(warm);

  expect(await server.call("POST", "/api/instances/claude/claude-update", {})).toMatchObject({ ok: true });
  const invalidated = counts();
  expect(ids(await patch(true))).not.toContain("claude2");
  expect(counts().version).toBe(invalidated.version + 2);
  await server.call("GET", "/api/instances");
  expect(counts().version).toBe(invalidated.version + 2);
}, 60_000);

it("removes an added local CLI account from the registry while keeping the built-in app and chat connection", async () => {
  const server = await boot(freshHome({ claude2: { driver: "claudeAgent", cliConnected: true, config: { cli: FAKE_CLI } } }));
  const ids = (body: { instances: Array<{ instanceId: string }> }) => body.instances.map(instance => instance.instanceId);
  expect(ids(await server.call("GET", "/api/instances"))).toContain("claude2");
  expect(ids(await server.call("DELETE", "/api/instances/claude2"))).not.toContain("claude2");
  const current = ids(await server.call("GET", "/api/instances"));
  expect(current).toEqual(expect.arrayContaining(["claude", "pi-agent"]));
  expect(current).not.toContain("claude2");
}, 60_000);
