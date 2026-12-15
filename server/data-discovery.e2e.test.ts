import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { DATA_ROUTES } from "../shared/data-surface.ts";
import { DATA_TOOLS } from "./data/tools.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it("runs a complete Data workflow through the actual Pi SDK with discoverable parameters and original results", async () => {
  const baseline = process.env.AI_BOT_DATA_DISCOVERY_BASELINE === "1";
  const output = resolve(process.env.AI_BOT_DATA_DISCOVERY_EVIDENCE ?? `.aibot-scratch/verify-evidence/data-discovery-workflow/${baseline ? "baseline" : "current"}`);
  mkdirSync(output, { recursive: true });
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  const rows = (name: string): any[] => readFileSync(join(fixture.info.dataDir, name), "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Data workflow auditor", settings: { approvalMode: "full" } }, 201);
    const folder = join(fixture.info.dataDir, "workspaces", bot.id);
    mkdirSync(folder, { recursive: true });
    const source = join(folder, "sales.csv"), exported = join(folder, "sales-summary.csv");
    writeFileSync(source, "region,amount\nnorth,10\nsouth,20\nnorth,5\n");
    const sql = "SELECT region, sum(amount) AS total FROM sales GROUP BY region ORDER BY region";
    const operations = [
      { name: "data_load", arguments: { source, name: "sales" } },
      { name: "data_describe", arguments: { target: "sales" } },
      { name: "data_sql", arguments: { sql } },
      { name: "data_show", arguments: { kind: "chart", title: "Sales by region", sql, chart: { type: "bar", x: "region", y: "total", agg: "sum" } } },
      { name: "data_export", arguments: { sql, format: "csv", path: exported } },
    ];
    const steps = baseline ? operations.map(op => ({ server: "data", tool: op.name, arguments: op.arguments })) : [
      { server: "mcp", tool: "search_tools", arguments: { query: "Data load describe SQL chart export", limit: 5 } },
      ...operations.map(op => ({ server: "mcp", tool: "call_tool", arguments: { name: `data_${op.name}`, arguments: op.arguments } })),
    ];
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps, reply: "Data workflow verified." } }));
    const started = performance.now();
    await runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", "Analyze sales.csv: inspect its columns, calculate regional totals, create a bar chart and export the totals to CSV.", "--wait", "turn", "--timeout", "60s"]);
    const elapsedMs = performance.now() - started;
    const turn = rows("room-plan.json.evidence.jsonl").find(turn => turn.botId === bot.id);
    expect(turn).toBeDefined();
    expect(turn.evidence).toHaveLength(steps.length);
    expect(turn.evidence.every((entry: any) => entry.event.ok === true)).toBe(true);
    const results = turn.evidence.slice(baseline ? 0 : 1).map((entry: any) => JSON.parse(entry.event.output.split("\n")[0]));
    expect(results[0].tables[0]).toMatchObject({ name: "sales", rowCount: 3 });
    expect(results[1].columns.map((column: any) => column.name)).toEqual(["region", "amount"]);
    expect(results[2].rows.map((row: unknown[]) => row.map(String))).toEqual([["north", "15"], ["south", "20"]]);
    expect(results[4].path).toBe(exported);
    expect(readFileSync(exported, "utf8").trim().split(/\r?\n/)).toEqual(["region,total", "north,15", "south,20"]);
    const data = await request("GET", DATA_ROUTES.sheet(bot.id));
    expect(data.sheet.cards).toHaveLength(1);
    expect(data.sheet.cards[0]).toMatchObject({ kind: "chart", title: "Sales by region", status: "ready" });
    const messages = await request("GET", `/api/threads/${turn.threadId}/messages?limit=100`);
    expect(messages.messages.some((message: any) => message.text === "Data workflow verified.")).toBe(true);
    if (!baseline) {
      const found = JSON.parse(turn.evidence[0].event.output).matches;
      for (const tool of DATA_TOOLS) expect(found.find((hit: any) => hit.name === `data_${tool.name}`)).toMatchObject({ description: tool.description, inputSchema: tool.inputSchema });
    }
    const requests = rows("fake-pi-requests.jsonl").filter(request => request.messages.some((message: any) => message.role === "system" && typeof message.content === "string" && message.content.startsWith(`You are ${bot.name},`)));
    expect(requests).toHaveLength(steps.length + 1);
    const names = requests[0].tools.map((tool: any) => tool.function.name);
    if (baseline) expect(names).toContain("data_data_sql");
    else {
      expect(names).toEqual(expect.arrayContaining(["mcp_search_tools", "mcp_describe_tool", "mcp_call_tool"]));
      expect(names.some((name: string) => name.startsWith("data_"))).toBe(false);
    }
    const inputBytes = requests.map(request => Buffer.byteLength(JSON.stringify(request.messages)) + Buffer.byteLength(JSON.stringify(request.tools ?? [])));
    writeFileSync(join(output, "summary.json"), JSON.stringify({ baseline, method: "Actual Pi SDK serialized messages+tools UTF-8 bytes / 4; not provider tokenization or synthetic usage", modelRequests: requests.length,
      toolCalls: steps.length, discoveryCalls: baseline ? 0 : 1, elapsedMs, inputBytes, totalInputBytes: inputBytes.reduce((sum, bytes) => sum + bytes, 0), approxInputTokens: Math.ceil(inputBytes.reduce((sum, bytes) => sum + bytes, 0) / 4),
      results: { totals: [["north", "15"], ["south", "20"]], chart: "ready", csv: "verified" } }, null, 2) + "\n");
  } finally {
    for (const name of ["fake-pi-requests.jsonl", "pi-prompts.jsonl", "pi-prompts.jsonl.tools.jsonl", "room-plan.json.evidence.jsonl"]) {
      const from = join(fixture.info.dataDir, name);
      if (existsSync(from)) copyFileSync(from, join(output, name));
    }
    if (existsSync(fixture.info.logPath)) copyFileSync(fixture.info.logPath, join(output, "server.log"));
    await fixture.close();
  }
}, 120_000);
