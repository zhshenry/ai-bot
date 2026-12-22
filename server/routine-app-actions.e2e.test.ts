import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { startFakeWorkBuddy } from "./testing/fake-workbuddy.ts";

async function pendingGrant(request: ReturnType<typeof localFixtureClient>["request"], bot: { id: string; threadId: string }, text: string) {
  await request("POST", `/api/bots/${bot.id}/messages`, { text }, 202);
  const latest = async () => (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages
    .findLast((message: { card?: { routineRequest?: unknown; answered?: string } }) => message.card?.routineRequest && !message.card.answered)?.card;
  await expect.poll(latest, { timeout: 15_000 }).toMatchObject({ options: ["Confirm", "Cancel"] });
  return latest();
}

test("actual Pi proposes a precise grant, then the scheduled check-in and report run without another model call", async () => {
  const provider = await startFakeWorkBuddy(); provider.state.approved = true; provider.state.period = "2026-12-09";
  const fixture = await launchVerificationServer({ AI_BOT_TEST_WORKBUDDY_ORIGIN: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, raw } = localFixtureClient(fixture.info.url);
  const base = resolve(".aibot-scratch/verify-evidence/rel022-implementation"); mkdirSync(base, { recursive: true });
  const evidence = mkdtempSync(join(base, "app-action-")), report: Record<string, unknown> = { passed: false };
  try {
    await request("POST", "/api/workbuddy/login", { id: randomUUID() });
    await expect.poll(async () => (await request("GET", "/api/workbuddy")).connected).toBe(true);
    const { bot } = await request("POST", "/api/bots", { name: "Check-in action fixture" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["workbuddy"] });
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    const at = Date.now() + 20_000;
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: [
      { tool: "connection_info", arguments: {} },
      { tool: "create_trigger", arguments: { when: "schedule", name: "Fixed WorkBuddy check-in", instructions: "Claim the current WorkBuddy check-in once; keep managed records.", schedule: { type: "once", at: new Date(at).toISOString() }, timing: { type: "exact" }, app_action: { kind: "app-checkin", connectionId: "workbuddy-desktop" } } },
    ], reply: "The requested schedule has been confirmed." } }));
    const card = await pendingGrant(request, bot, "Schedule a fixed automatic WorkBuddy check-in on this computer using the connected account.");
    expect((await request("GET", "/api/routines")).routines).toHaveLength(0); expect(provider.state.claims).toBe(0);
    expect(card.autoApplied).not.toBe(true);
    const evidenceFile = join(fixture.info.dataDir, "room-plan.json.evidence.jsonl");
    const replied = async () => (await request("GET", `/api/threads/${bot.threadId}/messages`)).messages
      .some((m: { text?: string }) => m.text === "The requested schedule has been confirmed.");
    expect(await replied()).toBe(false);
    const response = await raw("POST", `/api/threads/${bot.threadId}/respond`, { threadId: bot.threadId, requestId: card.requestId, behavior: "allow" });
    expect([200, 202]).toContain(response.status);
    await expect.poll(async () => (await request("GET", "/api/routines")).routines.length).toBe(1);
    await expect.poll(replied, { timeout: 10_000 }).toBe(true);
    const turns = readFileSync(evidenceFile, "utf8").trim().split("\n").map(value => JSON.parse(value));
    expect(turns).toHaveLength(1); expect(turns[0].evidence.every((entry: { event: { ok: boolean } }) => entry.event.ok)).toBe(true);
    expect(JSON.stringify(turns[0].evidence)).toContain("The person confirmed this routine");
    const models = join(fixture.info.dataDir, "fake-pi-requests.jsonl"), before = readFileSync(models, "utf8");
    const routine = (await request("GET", "/api/routines")).routines[0]; expect(routine.appAction.authorization).toMatch(/^[a-f0-9]{64}$/);
    let completed: Record<string, unknown> | undefined;
    await expect.poll(async () => {
      const runs = (await request("GET", "/api/routines")).runs;
      completed = runs.find((run: { routineId: string; status: string }) => run.routineId === routine.id && run.status === "completed");
      return !!completed;
    }, { timeout: 40_000, interval: 250 }).toBe(true);
    expect(completed).toMatchObject({ triggerSource: "schedule", cost: 0, actionResult: { status: "succeeded", modelTokens: 0, claimedThisRun: true, reward: 100 } });
    expect(provider.state.claims).toBe(1); expect(readFileSync(models, "utf8")).toBe(before);
    expect(before).not.toMatch(/fixture-access-|fixture-private-refresh/);
    Object.assign(report, { passed: true, sdkCalls: turns[0].evidence.length, explicitGrant: true, claims: provider.state.claims, additionalModelCalls: 0, run: completed });
  } finally {
    const state = await request("GET", "/api/routines").catch(() => undefined);
    if (state) {
      writeFileSync(join(evidence, "routine-state.json"), JSON.stringify(state, null, 2));
      for (const run of state.runs ?? []) if (run.threadId) writeFileSync(join(evidence, `${run.id}-messages.json`), JSON.stringify(await request("GET", `/api/threads/${run.threadId}/messages?limit=100`).catch(() => ({})), null, 2));
    }
    const modelEvidence = join(fixture.info.dataDir, "room-plan.json.evidence.jsonl");
    if (existsSync(modelEvidence)) writeFileSync(join(evidence, "model-evidence.jsonl"), readFileSync(modelEvidence));
    if (existsSync(fixture.info.logPath)) writeFileSync(join(evidence, "server.log"), readFileSync(fixture.info.logPath));
    writeFileSync(join(evidence, "result.json"), JSON.stringify(report, null, 2)); await fixture.close(); await provider.close();
  }
}, 120_000);

test("direct conversation upgrades a WorkBuddy schedule and preserves personal CSV instructions without automatic file writes", async () => {
  const provider = await startFakeWorkBuddy(); provider.state.approved = true; provider.state.period = "2026-12-13";
  const fixture = await launchVerificationServer({ AI_BOT_TEST_WORKBUDDY_ORIGIN: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, raw } = localFixtureClient(fixture.info.url);
  const base = resolve(".aibot-scratch/verify-evidence/rel022-implementation"); mkdirSync(base, { recursive: true });
  const evidence = mkdtempSync(join(base, "bot-checkin-")), report: Record<string, unknown> = { passed: false };
  try {
    await request("POST", "/api/workbuddy/login", { id: randomUUID() });
    await expect.poll(async () => (await request("GET", "/api/workbuddy")).connected).toBe(true);
    const { bot } = await request("POST", "/api/bots", { name: "WorkBuddy routine Bot" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["workbuddy"] });
    const data = fixture.info.dataDir, plan = join(data, "room-plan.json");
    const setPlan = (steps: unknown[]) => writeFileSync(plan, JSON.stringify({ [bot.id]: { steps, reply: "WorkBuddy fixture report." } }));
    const list = () => request("GET", "/api/routines");
    const say = async (text: string) => {
      await runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", text, "--wait", "turn", "--timeout", "60s"]);
      const messages = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
      const card = messages.findLast((message: { card?: { routineRequest?: unknown } }) => message.card?.routineRequest)?.card;
      return card;
    };
    const confirm = async (requestId: string) => {
      const response = await raw("POST", `/api/threads/${bot.threadId}/respond`, { threadId: bot.threadId, requestId, behavior: "allow" });
      expect([200, 202]).toContain(response.status);
    };
    setPlan([{ tool: "create_trigger", arguments: { when: "schedule", name: "Existing WorkBuddy check-in", instructions: "Check my WorkBuddy status and claim when ready.", schedule: { type: "once", at: new Date(Date.now() + 3_600_000).toISOString() }, app_action: { kind: "app-checkin", connectionId: "workbuddy-desktop" } } }]);
    const original = await pendingGrant(request, bot, "Set up fixed WorkBuddy check-in on this computer.");
    expect(original).toMatchObject({ options: ["Confirm", "Cancel"] });
    await confirm(original.requestId);
    await expect.poll(async () => (await request("GET", `/api/threads/${bot.threadId}/messages`)).messages
      .some((m: { text?: string }) => m.text === "WorkBuddy fixture report."), { timeout: 10_000 }).toBe(true);
    await expect.poll(async () => (await list()).routines.length).toBe(1);
    const fixed = (await list()).routines[0];
    const workspace = join(data, "workspaces", bot.id), csv = join(workspace, "checkin-log-main.csv");
    mkdirSync(workspace, { recursive: true });
    const oldCsv = "date,status,auto_claimed,reward,note\r\n2026-12-08,claimed,1,100,Original row\r\n";
    writeFileSync(csv, oldCsv);
    const at = Date.now() + 30_000;
    const schedule = { tool: "trigger", arguments: { action: "create", when: "schedule", name: "WorkBuddy Bot check-in", instructions: "Use WorkBuddy to query status, claim when ready and keep the CSV.", schedule: { type: "once", at: new Date(at).toISOString() } } };
    setPlan([schedule]);
    const proposed = await pendingGrant(request, bot, "每天 10 点帮我 WorkBuddy 签到，保留 CSV。依照这次测试时间执行。");
    expect((await list()).routines[0].appAction.kind).toBe("app-checkin");
    await confirm(proposed.requestId);
    await expect.poll(async () => (await request("GET", `/api/threads/${bot.threadId}/messages`)).messages
      .filter((m: { text?: string }) => m.text === "WorkBuddy fixture report.").length, { timeout: 10_000 }).toBe(2);
    const update = (await request("GET", `/api/threads/${bot.threadId}/messages`)).messages.find((m: any) => m.card?.requestId === proposed.requestId).card;
    expect(update).toMatchObject({ answered: "allow", routineRequest: { operation: { action: "update", routineId: fixed.id, changes: { appAction: { kind: "bot-checkin" } } } } });
    expect(update.subtitle).not.toMatch(/CSV log|checkin-log/);
    expect((await list()).routines[0].prompt).toContain("keep the CSV");
    expect((await list()).routines[0].appAction.kind).toBe("bot-checkin");
    const repeated = await say("以后每天帮我 WorkBuddy 签到，CSV 继续保留。");
    expect(repeated.requestId).toBe(proposed.requestId);
    expect(provider.state.claims).toBe(0);
    setPlan([
      { server: "workbuddy", tool: "app_checkin_status", arguments: {} },
      { server: "workbuddy", tool: "app_checkin_claim", arguments: { expectedPeriod: provider.state.period } },
      { server: "workbuddy", tool: "app_checkin_status", arguments: {} },
    ]);
    await expect.poll(async () => (await list()).routines[0]?.appAction.kind).toBe("bot-checkin");
    expect((await list()).routines).toMatchObject([{ id: fixed.id, botId: bot.id, schedule: { type: "once", at } }]);
    const run = async () => (await list()).runs.find((entry: { routineId: string; triggerSource: string }) => entry.routineId === fixed.id && entry.triggerSource === "schedule");
    await expect.poll(async () => await run(), { timeout: 48_000, interval: 250 }).toMatchObject({ status: "completed", actionResult: { status: "succeeded", period: provider.state.period, claimedThisRun: true, reward: 100 } });
    expect((await run()).actionResult).not.toHaveProperty("csv");
    expect((await run()).actionResult.modelTokens).toBeUndefined();
    expect(provider.state.claims).toBe(1);

    expect(readFileSync(csv, "utf8")).toBe(oldCsv);
    expect(readdirSync(workspace).filter(file => file.startsWith("checkin-log"))).toEqual(["checkin-log-main.csv"]);
    expect(provider.state.claims).toBe(1);
    const revoked = await request("DELETE", `/api/routines/${fixed.id}/app-authorization`);
    expect(revoked.routine.appAction.authorization).toBeUndefined();
    expect((await run()).actionResult).toMatchObject({ status: "succeeded" });
    Object.assign(report, { passed: true, directConversation: true, omittedActionParameter: true, confirmedGrant: update.answered === "allow", routineIdPreserved: true, claims: provider.state.claims, personalCsvUnchanged: true, actionResult: (await run()).actionResult });
  } finally {
    const state = await request("GET", "/api/routines").catch(() => undefined);
    if (state) {
      writeFileSync(join(evidence, "routine-state.json"), JSON.stringify(state, null, 2));
      for (const run of state.runs ?? []) if (run.threadId) writeFileSync(join(evidence, `${run.id}-messages.json`), JSON.stringify(await request("GET", `/api/threads/${run.threadId}/messages?limit=100`).catch(() => ({})), null, 2));
    }
    const modelEvidence = join(fixture.info.dataDir, "room-plan.json.evidence.jsonl");
    if (existsSync(modelEvidence)) writeFileSync(join(evidence, "model-evidence.jsonl"), readFileSync(modelEvidence));
    if (existsSync(fixture.info.logPath)) writeFileSync(join(evidence, "server.log"), readFileSync(fixture.info.logPath));
    writeFileSync(join(evidence, "result.json"), JSON.stringify(report, null, 2)); await fixture.close(); await provider.close();
  }
}, 170_000);

test("a new check-in requested in conversation requires approval while a reminder stays read-only", async () => {
  const provider = await startFakeWorkBuddy(); provider.state.approved = true;
  const fixture = await launchVerificationServer({ AI_BOT_TEST_WORKBUDDY_ORIGIN: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  try {
    await request("POST", "/api/workbuddy/login", { id: randomUUID() });
    await expect.poll(async () => (await request("GET", "/api/workbuddy")).connected).toBe(true);
    const definitions = [
      { name: "WorkBuddy 签到", instructions: "通过 WorkBuddy 连接器领取签到奖励，保留 CSV。", request: "每天 10 点帮我签到，保留 CSV。", granted: true },
      { name: "WorkBuddy 提醒", instructions: "提醒用户 WorkBuddy 签到。", request: "每天 10 点提醒我去 WorkBuddy 签到。", granted: false },
    ];
    for (const definition of definitions) {
      const { bot } = await request("POST", "/api/bots", { name: definition.name, settings: { approvalMode: "ask" } }, 201);
      await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["workbuddy"] });
      writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
        steps: [{ tool: "trigger", arguments: { action: "create", when: "schedule", name: definition.name, instructions: definition.instructions, schedule: { type: "daily", time: "10:00", timeZone: "Asia/Shanghai" }, timing: { type: "exact" } } }], reply: "已按对话要求安排。",
      } }));
      const pending = await pendingGrant(request, bot, definition.request);
      await request("POST", `/api/threads/${bot.threadId}/respond`, { requestId: pending.requestId, behavior: "allow" });
      await runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30"]);
      const routine = (await request("GET", "/api/routines")).routines.find((value: { botId: string }) => value.botId === bot.id);
      if (definition.granted) expect(routine.appAction).toMatchObject({ kind: "bot-checkin", authorization: expect.stringMatching(/^[a-f0-9]{64}$/) });
      else expect(routine.appAction).toBeUndefined();
      const messages = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
      const card = messages.findLast((message: { card?: { routineRequest?: unknown } }) => message.card?.routineRequest)?.card;
      expect(card).toMatchObject({ answered: "allow", routineRequest: { reviewRequired: true } });
    }
    const path = "/api/routines/checkin-review/workbuddy-desktop";
    const scheduled = async () => (await request("GET", "/api/routines")).routines.find((t: { appAction?: unknown }) => t.appAction);
    const original = await scheduled();
    expect((await request("GET", path)).tasks).toEqual([]);
    await request("DELETE", "/api/workbuddy");
    expect((await request("GET", path)).tasks).toMatchObject([{ id: original.id, reason: "reconnect" }]);
    await request("POST", "/api/workbuddy/login", { id: randomUUID() });
    await expect.poll(async () => (await request("GET", "/api/workbuddy")).connected).toBe(true);
    const { run } = await request("POST", `/api/routines/${original.id}/run`, {}, 201);
    const history = async () => (await request("GET", "/api/routines")).runs.find((r: { id: string }) => r.id === run.id);
    await expect.poll(history).toMatchObject({ status: "failed", actionResult: { status: "blocked", modelTokens: 0, reason: "checkin-review" } });
    const { tasks } = await request("GET", path);
    expect(tasks).toMatchObject([{ id: original.id, reason: "review" }]);
    await request("POST", path, { reviews: [tasks[0].review] });
    expect((await request("GET", path)).tasks).toEqual([]);
    expect(await scheduled()).toMatchObject({ id: original.id, prompt: original.prompt, schedule: original.schedule, nextRunAt: original.nextRunAt });
    expect((await scheduled()).appAction.authorization).not.toBe(original.appAction.authorization);
    expect((await history()).actionResult.status).toBe("blocked");
    expect(provider.state.claims).toBe(0);
  } finally { await fixture.close(); await provider.close(); }
}, 90_000);
