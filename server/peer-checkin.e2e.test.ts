import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { startFakePeerCheckin } from "./testing/fake-peer-checkin.ts";

test.each(["qoder-cn-desktop", "trae-cn-desktop"] as const)("actual Pi uses %s's signed routine over independent HTTP without Desktop or CSV", async id => {
  const provider = await startFakePeerCheckin(id); provider.state.now = Date.now();
  const fixture = await launchVerificationServer({ AI_BOT_TEST_DESKTOP_CHECKIN: "1", [id === "qoder-cn-desktop" ? "AI_BOT_TEST_QODER_CHECKIN_ORIGIN" : "AI_BOT_TEST_TRAE_CHECKIN_ORIGIN"]: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url), endpoint = `/api/desktop-peers/${id}`;
  const base = resolve(".aibot-scratch/verify-evidence/independent-checkin-20261215"); mkdirSync(base, { recursive: true });
  const evidence = mkdtempSync(join(base, `${id}-pi-`)), report: Record<string, unknown> = { passed: false };
  try {
    const login = await request("POST", `${endpoint}/checkin/login`, { id: randomUUID() });
    if (id === "trae-cn-desktop") {
      const url = new URL(login.login.url), callback = new URL(url.searchParams.get("auth_callback_url")!);
      if (callback.hostname !== "127.0.0.1") throw new Error("Wrong fixture callback");
      callback.search = new URLSearchParams({ loginTraceID: url.searchParams.get("login_trace_id")!, authCodeInfo: JSON.stringify({ AuthCode: "fixture-auth-code" }) }).toString();
      expect((await fetch(callback)).status).toBe(200);
    }
    await expect.poll(async () => (await request("GET", endpoint)).checkin?.connected).toBe(true);
    expect(await request("GET", endpoint)).toMatchObject({ connected: false, desktopConfigured: false });
    const { bot } = await request("POST", "/api/bots", { name: `${id} routine fixture`, settings: { approvalMode: "ask" } }, 201);
    expect(bot.approvalMode).toBe("ask");
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: [id] });
    const app = id === "qoder-cn-desktop" ? "Qoder CN" : "TRAE CN", plan = join(fixture.info.dataDir, "room-plan.json");
    const before = provider.calls.length;
    writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [{ tool: "connection_info", arguments: {} }], reply: "Capabilities checked." } }));
    await turn(bot, "你能连上我的" + app + "吗？能做什么？");
    const diagnostic = JSON.parse(readFileSync(plan + ".evidence.jsonl", "utf8").trim()).evidence;
    expect(diagnostic).toHaveLength(1);
    expect(diagnostic[0].event.ok).toBe(true);
    expect(diagnostic[0].message.content).toContain(id);
    expect(diagnostic[0].message.content).toContain('"operation":"checkin-status","tool":"APP_CHECKIN_STATUS","state":"available"');
    expect(diagnostic[0].message.content).toContain('"operation":"list-sessions","tool":"DESKTOP_SESSION_LIST","state":"authorization-needed"');
    const requestBody = readFileSync(join(fixture.info.dataDir, "fake-pi-requests.jsonl"), "utf8").trim().split("\n").find(row => row.includes("你能连上我的") && JSON.parse(row).tools?.length)!;
    expect(requestBody.includes("connection_info first")).toBe(true);
    expect(requestBody.includes("For check-in tasks only. Use connection_info")).toBe(true);
    expect(provider.calls).toHaveLength(before);
    const root = "/api/threads/" + bot.threadId, prefix = id.replaceAll("-", "_");
    writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [{ tool: prefix + "_app_checkin_status", arguments: {}, expectError: true }], reply: "Status request handled." } }));
    await request("POST", "/api/bots/" + bot.id + "/messages", { text: "查询签到状态" }, 202);
    const statusCard = async () => (await request("GET", root + "/messages")).messages.find((m: any) => m.card?.tool === "mcp__" + id + "__APP_CHECKIN_STATUS")?.card;
    await expect.poll(statusCard, { timeout: 15000 }).toMatchObject({ checkinStatusApp: id, subtitle: "{}" });
    await request("POST", root + "/respond", { requestId: (await statusCard()).requestId, behavior: "deny" });
    expect(await runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30"])).toMatchObject({ status: "settled" });
    expect(provider.calls).toHaveLength(before);
    const at = Date.now() + 20_000;
    writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [{ tool: "create_trigger", arguments: { when: "schedule", name: `${app} daily check-in`, instructions: `Query ${app} status, claim when ready and report the verified result.`, schedule: { type: "once", at: new Date(at).toISOString() } } }], reply: "Owned check-in fixture." } }));
    await request("POST", "/api/bots/" + bot.id + "/messages", { text: `每天帮我 ${app} 签到，按照本次测试时间执行。` }, 202);
    const pending = async () => (await request("GET", root + "/messages")).messages.find((m: any) => m.card?.routineRequest)?.card;
    await expect.poll(pending, { timeout: 15000 }).toMatchObject({ options: ["Confirm", "Cancel"] });
    expect((await request("GET", "/api/routines")).routines).toHaveLength(0);
    await request("POST", root + "/respond", { requestId: (await pending()).requestId, behavior: "allow" });
    await runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30"]);
    const routines = await request("GET", "/api/routines");
    expect(routines.routines).toHaveLength(1); expect(routines.routines[0].appAction).toMatchObject({ kind: "bot-checkin", connectionId: id, authorization: expect.stringMatching(/^[a-f0-9]{64}$/) });
    const period = new Date(provider.state.now + 8 * 3600000 - (id === "qoder-cn-desktop" ? 10 * 3600000 : 0)).toISOString().slice(0, 10);
    provider.state.expired = true;
    writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [{ tool: `${prefix}_app_checkin_status`, arguments: {} }, { tool: `${prefix}_app_checkin_claim`, arguments: { expectedPeriod: period } }, { tool: `${prefix}_app_checkin_status`, arguments: {} }], reply: "Verified owned fixture check-in." } }));
    const run = async () => (await request("GET", "/api/routines")).runs.find((run: any) => run.routineId === routines.routines[0].id && run.triggerSource === "schedule");
    await expect.poll(run, { timeout: 45_000, interval: 200 }).toMatchObject({ status: "completed", actionResult: { status: "succeeded", period, reward: 37, claimedThisRun: true } });
    const completed = await run(); expect(completed.actionResult).not.toHaveProperty("csv");
    expect(provider.state.claims).toBe(1); expect(provider.state.refreshes).toBe(1);
    const after = await request("GET", endpoint); expect(after).toMatchObject({ connected: false, desktopConfigured: false, checkin: { connected: true } });
    const modelEvidence = readFileSync(`${plan}.evidence.jsonl`, "utf8").trim().split("\n").map(line => JSON.parse(line));
    const actual = modelEvidence.findLast(frame => frame.threadId === completed.threadId);
    expect(actual.approvalMode).toBe("ask"); expect(actual.evidence).toHaveLength(3); expect(actual.evidence.every((item: any) => item.event?.ok === true)).toBe(true);
    const workspace = join(fixture.info.dataDir, "workspaces", bot.id); expect(readdirSync(workspace).some(file => file.endsWith(".csv"))).toBe(false);
    Object.assign(report, { passed: true, id, period, claims: provider.state.claims, refreshes: provider.state.refreshes, desktopConnected: after.connected, nativeLaunch: false, approvalMode: actual.approvalMode, csvCreated: false, actionResult: completed.actionResult });
  } finally {
    const state = await request("GET", "/api/routines").catch(() => undefined); if (state) writeFileSync(join(evidence, "routine-state.json"), JSON.stringify(state, null, 2));
    const modelEvidence = join(fixture.info.dataDir, "room-plan.json.evidence.jsonl"); if (existsSync(modelEvidence)) writeFileSync(join(evidence, "model-evidence.jsonl"), readFileSync(modelEvidence));
    if (existsSync(fixture.info.logPath)) writeFileSync(join(evidence, "server.log"), readFileSync(fixture.info.logPath));
    writeFileSync(join(evidence, "result.json"), JSON.stringify(report, null, 2)); await fixture.close(); await provider.close();
  }
}, 120_000);
