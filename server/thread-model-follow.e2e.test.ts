import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { runControlAiBot } from "../scripts/control-ai-bot.ts";

const notice = (row: any) => row.tool?.name?.includes("isn't available, so it now uses");
it.each(["missing", "disabled"] as const)("falls back once from a %s Pi connection and follows the Bot model", async (state) => {
  const fixture = await launchRestartableServer({ scripted: true, models: ["fixture-model", "spare-model"] });
  const { request, turn } = localFixtureClient(fixture.url);
  try {
    await fixture.stop();
    const configPath = join(fixture.dataDir, "config.json"), config = JSON.parse(readFileSync(configPath, "utf8"));
    config.instances.spare = { ...config.instances["pi-agent"], displayName: "Spare model connection", config: { ...config.instances["pi-agent"].config, key: "fixture-spare-key" } };
    writeFileSync(configPath, JSON.stringify(config));
    await fixture.start();
    await request("GET", "/api/instances?fresh=1");
    const { bot } = await request("POST", "/api/bots", { name: "Ada" }, 201);
    writeFileSync(fixture.planPath, JSON.stringify({ [bot.id]: { reply: "The selected model answered." } }));
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { modelSelection: { instanceId: "spare", model: "spare-model" } });
    const independent = await request("GET", "/api/instances?fresh=1");
    expect(independent.instances.find((row: any) => row.instanceId === "spare").snapshot).toMatchObject({ state: "available", authenticated: true });
    await turn(bot, "Check the independent connection.");
    expect(JSON.parse(readFileSync(join(fixture.dataDir, "pi-turn.json"), "utf8")).instanceId).toBe("spare");
    await fixture.stop();
    if (state === "missing") delete config.instances.spare;else config.instances.spare.enabled = false;
    writeFileSync(configPath, JSON.stringify(config));
    await fixture.start();
    await turn(bot, "Use the Bot model when that connection is unavailable.");
    await turn(bot, "Keep following that model.");
    const rows = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    expect(rows.filter(notice)).toHaveLength(state === "disabled" ? 1 : 0);
    if (state === "disabled") expect(rows.find(notice).tool.name).toContain("Ada");
    const saved = (await request("GET", "/api/bots?messages=0")).bots.find((entry: any) => entry.id === bot.id);
    expect(saved.modelSelection).toEqual({ instanceId: "pi-agent", model: "fixture-model" });
    expect(saved.tasks.find((entry: any) => entry.threadId === bot.threadId)).toMatchObject({ modelSelection: saved.modelSelection, followsBotModel: true });
    const traces = readFileSync(join(fixture.dataDir, "pi-prompts.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line)).filter(row => row.botId === bot.id);
    expect(traces.map(row => row.instanceId)).toEqual(["spare", "pi-agent", "pi-agent"]);
  } finally { await fixture.close(); }
}, 120_000);

it("keeps an authentication failure on the chosen Pi connection rather than silently using another model", async () => {
  const fixture = await launchRestartableServer({ scripted: true, models: ["fixture-model", "other-model"] });
  const { request } = localFixtureClient(fixture.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Needs its own credential" }, 201);
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { modelSelection: { instanceId: "pi-agent", model: "other-model" } });
    writeFileSync(fixture.planPath, JSON.stringify({ [bot.id]: { error: "Invalid API key", errorStatus: 401 } }));
    await request("POST", `/api/bots/${bot.id}/messages`, { text: "Check the credential.", threadId: bot.threadId }, 202);
    expect(await runControlAiBot(["wait", "--bot", bot.id, "--timeout", "30", "--url", fixture.url])).toMatchObject({ status: "failed" });
    const rows = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    expect(rows.filter(notice)).toHaveLength(0);
    expect(rows.some((row: any) => row.tool?.ok === false && row.tool.setup)).toBe(true);
    const saved = (await request("GET", "/api/bots?messages=0")).bots.find((entry: any) => entry.id === bot.id);
    expect(saved.tasks.find((entry: any) => entry.threadId === bot.threadId)).toMatchObject({ modelSelection: { instanceId: "pi-agent", model: "other-model" }, followsBotModel: false });
  } finally { await fixture.close(); }
}, 90_000);
