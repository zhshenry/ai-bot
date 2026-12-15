import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { startFakeWorkBuddy } from "./testing/fake-workbuddy.ts";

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
    ], reply: "The account-specific authorization card is ready; automatic execution is not enabled until confirmed." } }));
    await runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", "Schedule a fixed automatic WorkBuddy check-in on this computer using the connected account.", "--wait", "turn", "--timeout", "60s"]);
    const turns = readFileSync(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl"), "utf8").trim().split("\n").map(value => JSON.parse(value));
    expect(turns).toHaveLength(1); expect(turns[0].evidence.every((entry: { event: { ok: boolean } }) => entry.event.ok)).toBe(true);
    expect(JSON.stringify(turns[0].evidence)).toContain("NOT enabled or created yet");
    expect((await request("GET", "/api/routines")).routines).toHaveLength(0); expect(provider.state.claims).toBe(0);
    const messages = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    const card = messages.findLast((message: { card?: { routineRequest?: unknown } }) => message.card?.routineRequest)?.card;
    expect(card).toMatchObject({ options: ["Confirm", "Cancel"] }); expect(card.autoApplied).not.toBe(true);
    const models = join(fixture.info.dataDir, "fake-pi-requests.jsonl"), before = readFileSync(models, "utf8");
    const response = await raw("POST", `/api/threads/${bot.threadId}/respond`, { threadId: bot.threadId, requestId: card.requestId, behavior: "allow" });
    expect([200, 202]).toContain(response.status);
    await expect.poll(async () => (await request("GET", "/api/routines")).routines.length).toBe(1);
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
    const original = await say("Set up fixed WorkBuddy check-in on this computer.");
    expect(original).toMatchObject({ options: ["Confirm", "Cancel"] });
    await confirm(original.requestId);
    await expect.poll(async () => (await list()).routines.length).toBe(1);
    const fixed = (await list()).routines[0];
    const workspace = join(data, "workspaces", bot.id), csv = join(workspace, "checkin-log-main.csv");
    mkdirSync(workspace, { recursive: true });
    const oldCsv = "date,status,auto_claimed,reward,note\r\n2026-12-08,claimed,1,100,Original row\r\n";
    writeFileSync(csv, oldCsv);
    const at = Date.now() + 30_000;
    const schedule = { tool: "trigger", arguments: { action: "create", when: "schedule", name: "WorkBuddy Bot check-in", instructions: "Use WorkBuddy to query status, claim when ready and keep the CSV.", schedule: { type: "once", at: new Date(at).toISOString() } } };
    setPlan([schedule]);
    const update = await say("每天 10 点帮我 WorkBuddy 签到，保留 CSV。依照这次测试时间执行。");
    expect(update).toMatchObject({ autoApplied: true, answered: "allow", options: [], routineRequest: { operation: { action: "update", routineId: fixed.id, changes: { appAction: { kind: "bot-checkin" } } } } });
    expect(update.subtitle).not.toMatch(/CSV log|checkin-log/);
    expect((await list()).routines[0].prompt).toContain("keep the CSV");
    expect((await list()).routines[0].appAction.kind).toBe("bot-checkin");
    const repeated = await say("以后每天帮我 WorkBuddy 签到，CSV 继续保留。");
    expect(repeated).toMatchObject({ autoApplied: true, options: [], routineRequest: { resultId: fixed.id } });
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
    Object.assign(report, { passed: true, directConversation: true, omittedActionParameter: true, noGrantCard: update.autoApplied && update.options.length === 0, routineIdPreserved: true, claims: provider.state.claims, personalCsvUnchanged: true, actionResult: (await run()).actionResult });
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

test("a new check-in requested in conversation needs no approval card while a reminder stays read-only", async () => {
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
      const { bot } = await request("POST", "/api/bots", { name: definition.name }, 201);
      await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["workbuddy"] });
      writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
        steps: [{ tool: "trigger", arguments: { action: "create", when: "schedule", name: definition.name, instructions: definition.instructions, schedule: { type: "daily", time: "10:00", timeZone: "Asia/Shanghai" }, timing: { type: "exact" } } }], reply: "已按对话要求安排。",
      } }));
      await runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", definition.request, "--wait", "turn", "--timeout", "60s"]);
      const routine = (await request("GET", "/api/routines")).routines.find((value: { botId: string }) => value.botId === bot.id);
      if (definition.granted) expect(routine.appAction).toMatchObject({ kind: "bot-checkin", authorization: expect.stringMatching(/^[a-f0-9]{64}$/) });
      else expect(routine.appAction).toBeUndefined();
      const messages = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
      const card = messages.findLast((message: { card?: { routineRequest?: unknown } }) => message.card?.routineRequest)?.card;
      expect(card).toMatchObject({ autoApplied: true, answered: "allow", options: [] });
    }
    expect(provider.state.claims).toBe(0);
  } finally { await fixture.close(); await provider.close(); }
}, 90_000);
