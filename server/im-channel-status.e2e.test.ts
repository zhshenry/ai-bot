import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { startFakeQq } from "./testing/fake-im-channels.ts";
import { localFixtureClient } from "./testing/local-api.ts";

test("a desktop Bot can check its paired QQ channel even when QQ is absent from MCP", async () => {
  const gateway = await startFakeQq();
  const fixture = await launchVerificationServer({ AI_BOT_TEST_QQ_ORIGIN: gateway.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "QQ reception" }, 201);
    const path = "/api/im-channels/qq";
    await request("PUT", path, { appId: "100001", appSecret: "fixture-qq-secret" });
    await expect.poll(async () => (await request("GET", path)).state).toBe("connected");
    gateway.emit("pair", "hello");
    await expect.poll(() => gateway.replies.length).toBe(1);
    const code = gateway.replies[0]!.text.match(/\d{6}/)![0];
    const { accounts } = await request("POST", path + "/pair", { code });
    await request("PATCH", path + "/accounts/" + accounts[0].id, { botId: bot.id });
    const plan = join(fixture.info.dataDir, "room-plan.json");
    writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [
      { tool: "mcp_server", arguments: { action: "list" } },
      { tool: "connection_info", arguments: {} },
    ], reply: "Checked." } }));
    await turn(bot, "Check QQ pairing and connection.");
    const results = JSON.parse(readFileSync(plan + ".evidence.jsonl", "utf8").trim()).evidence;
    expect(results.map((entry: { event: { ok: boolean } }) => entry.event.ok)).toEqual([true, true]);
    expect(JSON.stringify(results[0].message)).toContain("use connection_info");
    const text = results[1].message.content;
    expect(text).toContain('"channel":"qq","enabled":true,"state":"connected","defaultForNewAccounts":false,"pairedPrivateForThisBot":1,"pairedGroupsForThisBot":0,"scheduledPrivateForThisBot":0,"lastConversation":null');
    for (const channel of ["weixin", "feishu"]) expect(text).toContain(`"channel":"${channel}","enabled":false`);
    for (const sensitive of [accounts[0].id, "qq_fixture", "fixture-qq-secret", '"appId"', '"openId"', `"${code}"`]) expect(text).not.toContain(sensitive);
    expect(gateway.replies).toHaveLength(1);
  } finally { await fixture.close(); await gateway.close(); }
}, 90_000);
