import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it.each(["chat", "room"])("discovers and executes deferred Pi tools by default in a %s", async destination => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Tool coordinator" }, 201);
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: [{ tool: "find_tool", arguments: { query: "list_triggers" } }, { tool: "use_tool", arguments: { name: "trigger_info", arguments: {} } }], reply: "The Bot list was read." } }));
    if (destination === "chat") await turn(bot, "List the Bots.");
    else {
      const { group } = await request("POST", "/api/groups", { name: "Tool room", memberIds: [bot.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } } }, 201);
      await request("POST", `/api/groups/${group.id}/messages`, { text: "List the Bots." }, 202);
      expect(await runControlAiBot(["wait", "--channel", group.id, "--timeout", "30", "--url", fixture.info.url])).toMatchObject({ status: "settled" });
    }
    const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    expect(trace.integrations.agents.env.AI_BOT_AGENTS_TOOL_BRIDGE).toBe("1");
    expect(trace.tools.some((name: string) => name.endsWith("_list_bots"))).toBe(true);
    expect(trace.tools).toEqual(expect.arrayContaining(["agents_find_tool", "agents_use_tool"]));
    expect(trace.tools).not.toContain("agents_trigger_info");
    expect(trace.tools.some((name: string) => name.startsWith("phone_"))).toBe(false);
    expect(trace.integrations.phone).toBeUndefined();
    const evidence = JSON.parse(readFileSync(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl"), "utf8").trim());
    expect(evidence.evidence.map((entry: any) => entry.event.ok)).toEqual([true, true]);
    expect(evidence.evidence[0].event.output).toContain("trigger_info");
    expect(JSON.stringify(trace.prompt)).toContain("find unlisted AI Bot tools by name/task, read their schemas");
  } finally { await fixture.close(); }
}, 90_000);

it("changes the card guidance only for interactive turns in the same Pi conversation", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Card routing" }, 201);
    const plan = join(fixture.info.dataDir, "room-plan.json");
    const steps = ["show_widget", "show_html"].map(query => ({ tool: "find_tool", arguments: { query } }));
    writeFileSync(plan, JSON.stringify({ [bot.id]: { steps, reply: "Tool details checked." } }));
    await request("PATCH", "/api/config", { features: { intelligentUi: true, llmThreadTitles: false } });
    await turn(bot, "Compare plans with a slider.");
    await turn(bot, "Plain text only. Explain the difference.");
    await request("PATCH", "/api/config", { features: { intelligentUi: false } });
    await turn(bot, "Compare the two plans again.");
    const rows = readFileSync(plan + ".evidence.jsonl", "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(rows.map(row => row.system.includes("Use show_widget for a submitted answer"))).toEqual([true, false, false]);
    for (const row of rows) expect(row.evidence).toHaveLength(2);
    for (const i of [0, 1]) {
      expect(rows[0].evidence[i].event.output).toContain("aibot-ui");
      expect(rows[1].evidence[i].event.output).not.toContain("aibot-ui");
      expect(rows[2].evidence[i].event.output).toBe(rows[1].evidence[i].event.output);
    }
  } finally { await fixture.close(); }
}, 90_000);

it("keeps the tool scope and Chief-only catalog boundary on the actual Pi SDK", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Scoped specialist" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { toolScope: { allow: ["mcp:agents:list_bots"] } });
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
      steps: [{ tool: "list_bots", arguments: {} },
        { tool: "find_tool", arguments: { query: "create_bot" }, unavailable: true, expectError: true },
        { tool: "use_tool", arguments: { name: "create_bot", arguments: { name: "Selection escaped", role: "Forbidden" } }, unavailable: true, expectError: true },
        { tool: "create_bot", arguments: { name: "Selection escaped", role: "Forbidden" }, unavailable: true, expectError: true }], reply: "Only the selected tool was available.",
    } }));
    await turn(bot, "Read the list using the selected tools.");
    const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    expect(trace.tools).toEqual(["agents_list_bots"]);
    const rows = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    for (const name of ["find_tool", "use_tool", "create_bot"]) expect(rows.some((row: any) => row.tool?.name === name && row.tool.ok === false)).toBe(true);
    expect((await request("GET", "/api/bots?messages=0")).bots.some((row: any) => row.name === "Selection escaped")).toBe(false);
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
