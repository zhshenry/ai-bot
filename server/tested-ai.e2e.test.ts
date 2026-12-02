import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vitest";
import { startPiFixture } from "../scripts/testing/pi-fixture.ts";
import { verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const homes: string[] = [];
const children: ChildProcess[] = [];
const endpoints: Array<Awaited<ReturnType<typeof startPiFixture>>> = [];

afterEach(async () => {
  for (const child of children.splice(0)) await waitForExit(child, { signal: "SIGTERM" });
  for (const endpoint of endpoints.splice(0)) await endpoint.close();
  for (const home of homes.splice(0)) await removeTempDir(home);
});

async function freshHome(saved = false) {
  const home = mkdtempSync(join(tmpdir(), "aibot-tested-ai-"));
  homes.push(home);
  mkdirSync(join(home, "tmp"), { recursive: true });
  const checks: Record<string, string[]> = {};
  const instances: Record<string, unknown> = {};
  for (const [id, label, reply] of [["pi-agent", "A first connection", ""], ["spare", "Z spare connection", "OK"]] as const) {
    checks[id] = [];
    const endpoint = await startPiFixture({ dataDir: home, harnessOrigin: "", scripted: true, models: ["fixture-model"],
      generateText: prompt => { checks[id].push(prompt); return reply; } });
    endpoints.push(endpoint);
    instances[id] = { driver: "pi-agent", displayName: label, config: { url: endpoint.url, key: "fixture-only", protocol: "openai-completions", models: ["fixture-model"] } };
  }
  writeFileSync(join(home, "config.json"), JSON.stringify({ language: "en", instances,
    ...(saved ? { defaultModelSelection: { instanceId: "pi-agent", model: "fixture-model" } } : {}) }));
  return { home, checks };
}

async function boot(home: string) {
  const port = await freePortBlock([0, 1]);
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "server/index.ts")], {
    cwd: ROOT,
    // Background test messages are off in test fixtures unless asked for.
    env: { ...verificationServerEnvironment(process.env, home, port), AI_BOT_AI_CHECKS: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let output = "";
  child.stdout!.on("data", (chunk) => { output += chunk; });
  child.stderr!.on("data", (chunk) => { output += chunk; });
  await expect.poll(async () => {
    if (child.exitCode !== null) throw new Error(`server exited during boot:\n${output}`);
    try { return (await fetch(base + "/api/health")).ok; } catch { return false; }
  }, { timeout: 20_000, interval: 50 }).toBe(true);
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(base + path, {
      method, headers: { origin: base, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    expect(response.ok, `${method} ${path}`).toBe(true);
    return response.json() as Promise<any>;
  };
  const tests = async () => Object.fromEntries(((await api("GET", "/api/instances")).instances as Array<{ instanceId: string; aiTest?: string }>)
    .filter((instance) => instance.instanceId === "pi-agent" || instance.instanceId === "spare")
    .map((instance) => [instance.instanceId, instance.aiTest ?? null]));
  const starter = async () => ((await api("GET", "/api/bots?messages=0")).bots as Array<{ chiefOfStaff?: boolean; modelSelection: { instanceId: string } }>)
    .find((bot) => bot.chiefOfStaff)!;
  const stop = () => waitForExit(child, { signal: "SIGTERM" });
  return { api, tests, starter, stop };
}

it("moves nothing on one miss, then the default and the untouched first bot to the AI that answered, and remembers it", async () => {
  const { home, checks } = await freshHome();
  const server = await boot(home);
  await expect.poll(server.tests, { timeout: 30_000, interval: 250 }).toEqual({ "pi-agent": "failed", spare: null });
  expect(checks["pi-agent"]).toEqual([expect.stringContaining("This is a connection check. Reply with the single word OK.")]);
  const failed = (await server.api("GET", "/api/instances")).instances.find((instance: { instanceId: string }) => instance.instanceId === "pi-agent");
  expect(failed.aiTestError).toEqual(expect.any(String));
  expect((await server.starter()).modelSelection.instanceId).toBe("pi-agent");
  expect(await server.api("POST", "/api/instances/pi-agent/check", {})).toMatchObject({ ok: false });
  await expect.poll(server.tests, { timeout: 30_000, interval: 250 }).toEqual({ "pi-agent": "failed", spare: "passed" });
  await expect.poll(async () => (await server.starter()).modelSelection.instanceId, { timeout: 10_000 }).toBe("spare");
  const made = await server.api("POST", "/api/bots", { name: "Made after the test" });
  expect(made.bot.modelSelection.instanceId).toBe("spare");
  // A restart sends no new test message: the results are kept for a day.
  await server.stop();
  const again = await boot(home);
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(await again.tests()).toEqual({ "pi-agent": "failed", spare: "passed" });
  expect([checks["pi-agent"].length, checks.spare.length]).toEqual([2, 1]);
  expect((await again.starter()).modelSelection.instanceId).toBe("spare");
}, 90_000);

it("never tests or moves a saved default", async () => {
  const { home, checks } = await freshHome(true);
  const server = await boot(home);
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(await server.tests()).toEqual({ "pi-agent": null, spare: null });
  expect(checks["pi-agent"]).toEqual([]);
  expect((await server.starter()).modelSelection.instanceId).toBe("pi-agent");
}, 60_000);
