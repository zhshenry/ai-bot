import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot, verificationServerArgs, verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { localFixtureClient } from "./testing/local-api.ts";

async function limitedPi(check: (f: any) => Promise<void>) {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { dataDir, url, logPath } = fixture.info;
  let child: ChildProcess | undefined;
  try {
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const env = { ...verificationServerEnvironment({}, dataDir, Number(new URL(url).port)), AI_BOT_TEST_LIMIT_CLOCK: "1" };
    const args = verificationServerArgs(env);
    args.splice(1, 0, "--import", new URL("./testing/limit-clock-hooks.mjs", import.meta.url).href);
    const log = openSync(logPath, "a", 0o600);
    child = spawn(process.execPath, args, { cwd: process.cwd(), env, stdio: ["ignore", log, log] });closeSync(log);
    await expect.poll(async () => { try { return (await fetch(url + "/api/health")).ok; } catch { return false; } }, { timeout: 20_000 }).toBe(true);
    const client = localFixtureClient(url);
    const chief = (await client.request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.chiefOfStaff);
    if (chief) await client.request("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: false });
    const { bot } = await client.request("POST", "/api/bots", { name: "Quota fixture" }, 201);
    const reset = new Date(Date.now() + 12_000).toUTCString();
    const plan = (limited: boolean, when = reset) => writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: limited
      ? { error: "usage limit reached", errorStatus: 429, retryAfter: when } : { reply: "The report completed." } }));
    const fail = async () => {
      await client.request("POST", `/api/bots/${bot.id}/messages`, { text: "Write the quarterly report." }, 202);
      expect(await runControlAiBot(["wait", "--bot", bot.id, "--url", url, "--timeout", "30"])).toMatchObject({ status: "failed" });
      const { messages } = await client.request("GET", `/api/threads/${bot.threadId}/messages`);
      const failure = messages.find((row: any) => row.tool?.limitResetsAt);
      expect(failure?.tool).toMatchObject({ ok: false, limitResetsAt: Date.parse(reset) });
      expect((await client.request("GET", "/api/limit-resets")).engines).toContainEqual(expect.objectContaining({ engine: "pi-agent", blocked: true, resetsAt: Date.parse(reset) }));
      return failure;
    };
    plan(true);await check({ ...client, bot, reset: Date.parse(reset), plan, fail, url, dataDir });
  } finally { await waitForExit(child, { signal: "SIGTERM" });await fixture.close(); }
}

it("continues the exact Pi conversation once after its provider's reset", async () => {
  await limitedPi(async (f: any) => {
    await f.fail();
    const { routine } = await f.request("POST", "/api/limit-resets/continue", { botId: f.bot.id, threadId: f.bot.threadId }, 201);
    expect(routine).toMatchObject({ sourceThreadId: f.bot.threadId, enabled: true, nextRunAt: f.reset + 1000, schedule: { type: "limit_reset", engine: "pi-agent", repeat: "once" } });
    f.plan(false);
    await expect.poll(async () => (await f.request("GET", "/api/routines")).runs.find((row: any) => row.routineId === routine.id)?.status, { timeout: 40_000 }).toBe("completed");
    const state = await f.request("GET", "/api/routines"), run = state.runs.find((row: any) => row.routineId === routine.id);
    expect(run.threadId).toBe(f.bot.threadId);
    expect(run.startedAt).toBeGreaterThanOrEqual(f.reset + 1000);
    expect(state.routines.find((row: any) => row.id === routine.id)).toMatchObject({ enabled: false, nextRunAt: null });
    const prompts = readFileSync(join(f.dataDir, "pi-prompts.jsonl"), "utf8");
    expect(prompts).toContain("cut off because");
  });
}, 90_000);

it("clears the Pi refusal hold when an explicit retry succeeds before reset", async () => {
  await limitedPi(async (f: any) => {
    await f.fail();f.plan(false);
    await f.turn(f.bot, "Continue now.");
    expect((await f.request("GET", "/api/limit-resets")).engines).not.toContainEqual(expect.objectContaining({ engine: "pi-agent", blocked: true }));
  });
}, 90_000);

it("does not send a limited Pi conversation to another connected model without a chosen backup", async () => {
  await limitedPi(async (f: any) => {
    const config = JSON.parse(readFileSync(join(f.dataDir, "config.json"), "utf8"));
    await f.request("POST", "/api/instances/pi-agent", { displayName: "Other AI", ...config.instances["pi-agent"].config, key: "other-fixture-key" }, 201);
    await f.fail();
    const traces = readFileSync(join(f.dataDir, "pi-prompts.jsonl"), "utf8").trim().split("\n").map((line: string) => JSON.parse(line));
    expect(traces.filter((row: any) => row.botId === f.bot.id).every((row: any) => row.instanceId === "pi-agent")).toBe(true);
    const notices = (await f.request("GET", "/api/notifications")).notifications.filter((row: any) => row.kind === "notice");
    expect(notices).toHaveLength(1);
    expect(notices[0].body).toContain("waits until");
    f.plan(false);await f.turn(f.bot, "Now polish it.");
    expect((await f.request("GET", "/api/notifications")).notifications.filter((row: any) => row.kind === "notice")).toHaveLength(1);
  });
}, 90_000);
