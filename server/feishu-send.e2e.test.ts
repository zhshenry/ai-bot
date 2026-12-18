import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { feishuFixtureMessage, startFakeFeishu } from "./testing/fake-feishu.ts";
import { localFixtureClient } from "./testing/local-api.ts";

test("paired Feishu delivery from Pi requires approval even at Full; scheduled output needs separate consent", async () => {
  const gateway = await startFakeFeishu();
  const fixture = await launchVerificationServer({ AI_BOT_TEST_FEISHU_ORIGIN: gateway.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  const path = "/api/im-channels/feishu";
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Feishu fixture" }, 201);
    await request("PATCH", "/api/bots/" + bot.id + "/tasks/" + bot.threadId, { approvalMode: "full", acknowledgeLocalAuto: true });
    await request("PUT", path, { appId: "cli_0123456789abcdef", appSecret: "fixture-secret" });
    await expect.poll(async () => (await request("GET", path)).state).toBe("connected");
    await request("PATCH", path + "/reception", { botId: bot.id });
    gateway.emit(feishuFixtureMessage("pair", "你好"));
    await expect.poll(() => gateway.replies[0]?.text).toMatch(/\d{6}/);
    const { accounts } = await request("POST", path + "/pair", { code: gateway.replies[0]!.text.match(/\d{6}/)![0] });
    expect(accounts[0].notifyBotId).toBeUndefined();
    const action = { tool: "feishu_send", arguments: { text: "会议调整到下午三点" } };
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { byPrompt: [
      { promptIncludes: "DIRECT_SEND", plan: { steps: [action], reply: "Delivered" } },
      { promptIncludes: "SCHEDULED_DIGEST", plan: { steps: [], reply: "Daily fixture summary" } },
      { promptIncludes: "FORBIDDEN_SEND", plan: { steps: [{ ...action, unavailable: true, expectError: true }], reply: "Blocked" } },
    ] } }));
    await request("POST", "/api/bots/" + bot.id + "/messages", { threadId: bot.threadId, text: "DIRECT_SEND 把会议时间发到我的飞书" }, 202);
    const pending = async () => (await request("GET", "/api/threads/" + bot.threadId + "/messages?limit=100")).messages.find((row: any) => row.card?.requestId && !row.card.answered)?.card;
    await expect.poll(async () => JSON.stringify(await pending()), { timeout: 25000 }).toContain(action.arguments.text);
    expect(gateway.sent).toHaveLength(0);
    await request("POST", "/api/threads/" + bot.threadId + "/respond", { requestId: (await pending()).requestId, behavior: "allow" });
    await runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "60s"]);
    expect(gateway.sent).toEqual([{ openId: "ou_fixture", text: action.arguments.text, uuid: expect.any(String) }]);
    await request("PATCH", path + "/notifications", { accountId: accounts[0].id, botId: bot.id });
    await request("POST", "/api/routines", { name: "Digest", prompt: "SCHEDULED_DIGEST", botId: bot.id, schedule: { type: "once", at: Date.now() + 1500 } }, 201);
    await expect.poll(() => gateway.sent[1]?.text, { timeout: 35000 }).toContain("Daily fixture summary");
    expect(gateway.sent[1]?.openId).toBe("ou_fixture");
    const { routine } = await request("POST", "/api/routines", { name: "Restricted", prompt: "FORBIDDEN_SEND", botId: bot.id, schedule: { type: "cron", expression: "0 12 * * *", timeZone: "Asia/Shanghai" } }, 201);
    await request("POST", "/api/routines/" + routine.id + "/run", {}, 201);
    await expect.poll(() => readFileSync(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl"), "utf8")
      .trim().split("\n").map(line => JSON.parse(line)).filter(t => t.botId === bot.id && t.evidence.length)[1]?.evidence[0]?.event.ok, { timeout: 25000 }).toBe(false);
    expect(gateway.sent).toHaveLength(2);
  } finally { await fixture.close(); await gateway.close(); }
}, 110000);
