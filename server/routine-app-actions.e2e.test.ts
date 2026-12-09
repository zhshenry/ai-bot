import { existsSync, mkdirSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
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
    if (existsSync(fixture.info.logPath)) writeFileSync(join(evidence, "server.log"), readFileSync(fixture.info.logPath));
    writeFileSync(join(evidence, "result.json"), JSON.stringify(report, null, 2)); await fixture.close(); await provider.close();
  }
}, 120_000);
