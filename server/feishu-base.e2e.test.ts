import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { feishuFixtureMessage, startFakeFeishu } from "./testing/fake-feishu.ts";
import { localFixtureClient } from "./testing/local-api.ts";

test("a paired Feishu user reviews the actual table change before the Pi Bot writes and verifies it", async () => {
  const record = { record_id: "recDemo", fields: { Status: "Open" } };
  let writes = 0, reads = 0;
  const gateway = await startFakeFeishu((path, body) => {
    if (!path.includes("/apps/fixtureBase/tables/tblDemo/records")) return { code: 404 };
    if (path.includes("/search?")) return { code: 0, data: { has_more: false, items: [record] } };
    if (path.includes("/batch_update?")) {
      writes++;
      Object.assign(record.fields, (body.records as typeof record[])[0]!.fields);
    } else if (path.endsWith("/batch_get")) reads++;
    else return { code: 400 };
    return { code: 0, data: { records: [record] } };
  });
  const fixture = await launchVerificationServer({ AI_BOT_TEST_FEISHU_ORIGIN: gateway.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url);
  const path = "/api/im-channels/feishu", appId = "cli_0123456789abcdef";
  const plan = join(fixture.info.dataDir, "room-plan.json");
  const received = (messageId: string) => gateway.replies.filter(one => one.messageId === messageId).map(one => one.text).join("\n");
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Base editor" }, 201);
    await request("PUT", path, { appId, appSecret: "fixture-secret" });
    await expect.poll(async () => (await request("GET", path)).state).toBe("connected");
    await request("PATCH", path + "/reception", { botId: bot.id });
    gateway.emit(feishuFixtureMessage("pair", "hello"));
    await expect.poll(() => received("pair")).toMatch(/\d{6}/);
    const { accounts } = await request("POST", path + "/pair", { code: received("pair").match(/\d{6}/)![0] });
    const { tables } = await request("POST", path + "/tables", { appId, name: "Roadmap", botId: bot.id,
      accountId: accounts[0].id, url: "https://test.feishu.cn/base/fixtureBase?table=tblDemo", writable: true });
    const table = tables[0].id;
    expect(JSON.stringify(tables)).not.toContain("fixtureBase");
    const program = (actions: object[]) => writeFileSync(plan, JSON.stringify({ [bot.id]: {
      steps: actions.map(input => ({ tool: "feishu_base", arguments: input })), reply: "Finished.",
    } }));
    program([{ action: "list" }, { action: "query", table }]);
    await turn(bot, "Read the Roadmap");
    const evidence = () => readFileSync(plan + ".evidence.jsonl", "utf8");
    expect(evidence()).toContain("Roadmap");
    expect(evidence()).toContain("recDemo");
    program([{ action: "update", table, record_id: record.record_id, fields: { Status: "Done" } }]);
    gateway.emit(feishuFixtureMessage("edit", "Mark recDemo done"));
    await expect.poll(() => received("edit"), { timeout: 20_000 }).toMatch(/allow [A-F0-9]{8}/);
    const prompt = received("edit");
    for (const term of ["Roadmap", "Open", "Done", "recDemo"]) expect(prompt).toContain(term);
    expect(writes).toBe(0);
    const allow = prompt.match(/allow [A-F0-9]{8}/)![0];
    gateway.emit(feishuFixtureMessage("stranger", allow, "ou_other", "oc_other"));
    await expect.poll(() => received("stranger")).toMatch(/\d{6}/);
    expect(writes).toBe(0);
    gateway.emit(feishuFixtureMessage("approve", allow));
    await expect.poll(() => received("edit"), { timeout: 20_000 }).toContain("Finished.");
    expect([writes, reads, record.fields.Status]).toEqual([1, 3, "Done"]);
    expect(evidence()).toContain("verified");
    expect(evidence()).not.toContain("fixture-secret");
    expect((await request("DELETE", path + "/tables", { id: table })).tables).toEqual([]);
  } finally { await fixture.close(); await gateway.close(); }
}, 90_000);
