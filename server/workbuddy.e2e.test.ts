import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { startFakeWorkBuddy } from "./testing/fake-workbuddy.ts";

test("a connected WorkBuddy account can be used by two actual Pi Bots without exposing credentials or repeating a claim", async () => {
  const provider = await startFakeWorkBuddy(); provider.state.approved = true;
  const fixture = await launchVerificationServer({ AI_BOT_TEST_WORKBUDDY_ORIGIN: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, raw } = localFixtureClient(fixture.info.url);
  const output = resolve(".aibot-scratch/verify-evidence/workbuddy-checkin-20261208/e2e"); mkdirSync(output, { recursive: true });
  const report: Record<string, unknown> = { passed: false, fixture: fixture.info.url };
  try {
    expect((await request("GET", "/api/workbuddy")).configured).toBe(false);
    await request("POST", "/api/workbuddy/login", { id: randomUUID() });
    await expect.poll(async () => (await request("GET", "/api/workbuddy")).connected).toBe(true);
    expect(provider.state.claims).toBe(0);
    const bots = await Promise.all(["WorkBuddy A", "WorkBuddy B"].map(async name => {
      const { bot } = await request("POST", "/api/bots", { name }, 201);
      await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["workbuddy"] });
      await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true }); return bot;
    }));
    const steps = [
      { server: "workbuddy", tool: "app_checkin_status", arguments: {} },
      { server: "workbuddy", tool: "app_checkin_claim", arguments: { expectedPeriod: "2026-12-08" } },
    ];
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify(Object.fromEntries(bots.map(bot => [bot.id, { steps, reply: "WorkBuddy single check-in verified." }]))));
    await Promise.all(bots.map(bot => runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", "Query my connected WorkBuddy account and claim today's check-in once.", "--wait", "turn", "--timeout", "60s"])));
    const turns = readFileSync(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    report.turns = turns.map(turn => ({ botId: turn.botId, calls: turn.evidence.map((entry: { event: { ok: boolean; output?: string } }) => ({ ok: entry.event.ok, output: entry.event.output })) }));
    expect(turns).toHaveLength(2);
    expect(turns.every(turn => turn.evidence.length === 2 && turn.evidence.every((entry: { event: { ok: boolean } }) => entry.event.ok))).toBe(true);
    expect(provider.state.claims).toBe(1); expect((await request("POST", "/api/workbuddy/check", {})).checkin.status).toBe("claimed");
    const allModelRequests = readFileSync(join(fixture.info.dataDir, "fake-pi-requests.jsonl"), "utf8");
    expect(allModelRequests).not.toMatch(/fixture-access-|fixture-private-refresh/);
    expect(readFileSync(join(fixture.info.dataDir, "config.json"), "utf8")).not.toMatch(/fixture-access-|fixture-private-refresh/);
    const forbidden = await raw("POST", "/api/internal/workbuddy/mcp", { method: "tools/call", params: { name: "APP_CHECKIN_CLAIM", arguments: { expectedPeriod: "2026-12-08" } } });
    expect([401, 403]).toContain(forbidden.status); expect(provider.state.claims).toBe(1);
    await request("DELETE", "/api/workbuddy"); expect((await request("GET", "/api/workbuddy")).configured).toBe(false);
    Object.assign(report, { passed: true, bots: bots.length, toolCalls: 4, claims: provider.state.claims, credentialsHidden: true, unauthenticatedCallStatus: forbidden.status, disconnected: true });
  } finally {
    const requestsFile = join(fixture.info.dataDir, "fake-pi-requests.jsonl");
    if (existsSync(requestsFile)) report.offeredTools = JSON.parse(readFileSync(requestsFile, "utf8").trim().split("\n")[0]).tools?.map((tool: { function: { name: string } }) => tool.function.name);
    const errorsFile = join(fixture.info.dataDir, "fake-pi-errors.jsonl");
    if (existsSync(errorsFile)) report.modelErrors = readFileSync(errorsFile, "utf8").trim().split("\n").map(line => JSON.parse(line));
    if (existsSync(fixture.info.logPath)) writeFileSync(join(output, "server.log"), readFileSync(fixture.info.logPath));
    writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2)); await fixture.close(); await provider.close();
  }
}, 120_000);
