import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createCleanWorkspace, profileDir } from "../../electron/clean-workspace.mjs";
import { createLocalProfiles, createProfileRegistry } from "../../electron/local-profiles.mjs";
import { verificationServerArgs, verificationServerEnvironment } from "../control-ai-bot.ts";
import { freePortBlock } from "../../server/testing/ports.ts";
import { removeTempDir, waitForExit } from "../../server/testing/cleanup.ts";
import { localFixtureClient } from "../../server/testing/local-api.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
let scratch: string, dataDir: string, running: string, url: string, child: ChildProcess | undefined, busy = false;
let profiles: ReturnType<typeof createLocalProfiles>, registry: ReturnType<typeof createProfileRegistry>;
let request: ReturnType<typeof localFixtureClient>["request"];
const stop = async () => { if (child) await waitForExit(child, { signal: "SIGTERM" });child = undefined; };
const start = async (target: string) => {
  const absolute = resolve(target);
  if (!absolute.startsWith(resolve(scratch) + sep)) throw new Error("The profile must stay in the isolated fixture");
  await stop();mkdirSync(absolute, { recursive: true });
  const port = Number(new URL(url).port), env = verificationServerEnvironment(process.env, absolute, port);
  const log = openSync(join(scratch, "server.log"), "a");
  child = spawn(process.execPath, verificationServerArgs(env), { cwd: ROOT, env, stdio: ["ignore", log, log] });closeSync(log);
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error("The isolated profile server exited");
    try { if ((await (await fetch(url + "/api/health")).json()).app === "ai-bot") break; } catch {}
    if (Date.now() > deadline) throw new Error("The isolated profile server did not start");
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  running = absolute;return { ok: true };
};
const names = async () => (await request("GET", "/api/bots?messages=0")).bots.map((bot: any) => bot.name);
beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "aibot-local-profiles-"));
  dataDir = join(scratch, "data");url = "http://127.0.0.1:" + await freePortBlock([0, 1]);
  request = localFixtureClient(url).request;
  await start(dataDir);
  const clean = createCleanWorkspace({ dataDir: () => dataDir, running: () => running, swap: start });
  registry = createProfileRegistry({ dataDir: () => dataDir });
  profiles = createLocalProfiles({ registry, clean, dataDir: () => dataDir, home: () => "local",
    window: { openProfile: (id: string) => clean.open(id), profile: () => clean.profile(), showCloud: () => {} },
    showLocal: () => {}, onLocal: () => true, busy: async () => busy ? { name: "Fixture job" } : null,
    trash: async (path: string) => { if (!resolve(path).startsWith(resolve(scratch) + sep)) throw new Error("Unsafe profile path");await removeTempDir(path); },
    reserved: () => "This computer", sleep: () => new Promise(resolve => setTimeout(resolve, 25)) });
}, 60_000);
afterAll(async () => { await stop();if (scratch) await removeTempDir(scratch); }, 30_000);

it("opens local workspaces on distinct data directories and preserves each workspace's Bots", async () => {
  await request("POST", "/api/bots", { name: "Root Atlas" }, 201);
  expect(profiles.create({ name: "Work", color: "blue" })).toEqual({ outcome: "made", id: "work" });
  expect(profiles.create({ name: "Personal", color: "green" })).toEqual({ outcome: "made", id: "personal" });
  expect(profiles.create({ name: "work" })).toEqual({ outcome: "taken" });
  expect(profiles.create({ name: "This computer" })).toEqual({ outcome: "taken" });
  expect(await profiles.open("work")).toBe(true);
  expect(running).toBe(profileDir(dataDir, "work"));
  expect(await names()).not.toContain("Root Atlas");
  await request("POST", "/api/bots", { name: "Work Nova" }, 201);
  expect(await profiles.open("personal")).toBe(true);
  expect(await names()).not.toContain("Work Nova");
  await request("POST", "/api/bots", { name: "Personal Moss" }, 201);
  expect(await profiles.open("work")).toBe(true);
  expect(await names()).toContain("Work Nova");
  expect(await names()).not.toContain("Personal Moss");
}, 150_000);

it("persists local name and color while server restarts preserve the selected workspace's data", async () => {
  expect(profiles.rename("work", "Client work")).toEqual({ outcome: "saved" });
  expect(profiles.recolor("work", "violet")).toEqual({ outcome: "saved" });
  const saved = createProfileRegistry({ dataDir: () => dataDir });
  expect(saved.get("work")).toMatchObject({ name: "Client work", color: "violet" });
  await start(running);
  expect(await names()).toContain("Work Nova");
  expect(profiles.places({ activeLocal: true }).find((row: any) => row.id === "work")).toMatchObject({ active: true, name: "Client work" });
}, 60_000);

it("cancels a pending workspace switch without starting another server or changing the selected data", async () => {
  busy = true;const original = running, pid = child?.pid;
  const switching = profiles.open("personal");
  await expect.poll(() => profiles.settling()).toMatchObject({ id: "personal", name: "Fixture job" });
  profiles.cancel();busy = false;
  expect(await switching).toBeNull();
  expect(running).toBe(original);expect(child?.pid).toBe(pid);
  expect(await names()).toContain("Work Nova");
}, 30_000);

it("removes an open local workspace only after returning to this computer, retaining the original Bots", async () => {
  expect(await profiles.remove("work")).toEqual({ outcome: "removed" });
  expect(running).toBe(dataDir);
  expect(await names()).toContain("Root Atlas");
  expect(existsSync(profileDir(dataDir, "work"))).toBe(false);
  expect(registry.get("work")).toBeNull();
  expect(await profiles.open("personal")).toBe(true);
  expect(await names()).toContain("Personal Moss");
  expect(await profiles.remove("personal")).toEqual({ outcome: "removed" });
  expect(running).toBe(dataDir);expect(await names()).toContain("Root Atlas");
}, 120_000);
