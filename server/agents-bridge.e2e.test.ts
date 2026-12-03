import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it.each(["chat", "room"])("keeps Pi tools named directly in a %s even when the legacy bridge setting is enabled", async destination => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url);
  try {
    await request("PATCH", "/api/config", { features: { agentsToolBridge: true } });
    const { bot } = await request("POST", "/api/bots", { name: "Tool coordinator" }, 201);
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: [{ tool: "list_bots", arguments: {} }], reply: "The Bot list was read." } }));
    if (destination === "chat") await turn(bot, "List the Bots.");
    else {
      const { group } = await request("POST", "/api/groups", { name: "Tool room", memberIds: [bot.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } } }, 201);
      await request("POST", `/api/groups/${group.id}/messages`, { text: "List the Bots." }, 202);
      expect(await runControlAiBot(["wait", "--channel", group.id, "--timeout", "30", "--url", fixture.info.url])).toMatchObject({ status: "settled" });
    }
    const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    expect(trace.integrations.agents.env.AI_BOT_AGENTS_TOOL_BRIDGE).toBe("0");
    expect(trace.tools.some((name: string) => name.endsWith("_list_bots"))).toBe(true);
    expect(trace.tools.some((name: string) => /(?:^|_)(find_tool|use_tool|start_thread|burst)$/.test(name))).toBe(false);
    expect(trace.systemStable).not.toContain("When you need a tool, call find_tool");
  } finally { await fixture.close(); }
}, 90_000);

it("keeps the tool scope and Chief-only catalog boundary on the actual Pi SDK", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Scoped specialist" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { toolScope: { allow: ["mcp:agents:list_bots"] } });
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
      steps: [{ tool: "list_bots", arguments: {} }, { tool: "propose_team_setup", arguments: {}, unavailable: true, expectError: true }], reply: "Only the selected tool was available.",
    } }));
    await turn(bot, "Read the list using the selected tools.");
    const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    expect(trace.tools).toEqual(["agents_list_bots"]);
    const rows = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    expect(rows.some((row: any) => row.tool?.name === "propose_team_setup" && row.tool.ok === false)).toBe(true);
    expect((await request("GET", "/api/bots?messages=0")).bots.some((row: any) => row.id === bot.id && !row.chiefOfStaff)).toBe(true);
  } finally { await fixture.close(); }
}, 90_000);

it("records the actual tools in activity and the work digest without bridge wrapper names", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Evidence coordinator" }, 201);
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
      steps: [{ tool: "list_bots", arguments: {} }, { tool: "session_search", arguments: { query: "MOSS_MISSING_FIXTURE" } }], reply: "The search is complete.",
    } }));
    await turn(bot, "Read the Bots and search the fixture history.");
    const rows = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    const calls = rows.filter((row: any) => row.tool?.itemId).map((row: any) => row.tool.name);
    expect(calls).toEqual(["agents_list_bots", "agents_session_search"]);
    const digest = rows.findLast((row: any) => row.kind === "digest")?.digest;
    expect(digest.toolCalls).toBe(2);
    expect(digest.tools.map((tool: any) => tool.name)).toEqual(calls);
    expect(JSON.stringify(digest)).not.toContain("use_tool");
  } finally { await fixture.close(); }
}, 90_000);
