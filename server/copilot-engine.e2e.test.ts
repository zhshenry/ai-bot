import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it("switches the bot and its chat across Pi connections and rejects retired engines in the picker", async () => {
  const models = ["fixture-model", "fixture-deep"];
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true, models }, ["copilot", "customAcp"]);
  const { url, dataDir } = fixture.info;
  const { request, turn } = localFixtureClient(url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Model picker" }, 201);
    const task = `/api/bots/${bot.id}/tasks/${bot.threadId}`;
    const config = JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8")).instances["pi-agent"].config;
    const second = (await request("POST", "/api/instances/pi-agent", {
      displayName: "Second local model endpoint", url: config.url, key: "fixture-only", protocol: "openai-completions", models,
    }, 201)).instanceId;
    for (const retired of ["githubCopilot", "myAgent"]) {
      await request("POST", `/api/instances/${retired}/refresh-models`, {}, 404);
      await request("PATCH", task, { modelSelection: { instanceId: retired, model: "fake-model" }, requireAvailableModel: true }, 400);
    }
    const native = { instanceId: "pi-agent", model: models[0] };
    const other = { instanceId: second, model: models[1] };
    const send = async (label: string, want: typeof native) => {
      await turn(bot, label);
      const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
      expect(trace).toMatchObject({ ...want, botId: bot.id, threadId: bot.threadId });
      const raw = readFileSync(join(dataDir, "fake-pi-requests.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
      expect(raw.findLast((row: any) => row.stream && row.messages.some((msg: any) => msg.role === "user" && JSON.stringify(msg.content).includes(label)))?.model).toBe(want.model);
    };
    await send("Picker initial turn", native);
    await request("PATCH", `/api/bots/${bot.id}`, { modelSelection: other });
    await send("Picker second connection", other);
    await request("PATCH", `/api/bots/${bot.id}/model`, { ...other, model: "missing-model" }, 400);
    await request("PATCH", task, { modelSelection: native, updateBotDefault: false, requireAvailableModel: true });
    await send("Picker explicit chat override", native);
    const saved = (await request("GET", "/api/bots")).bots.find((row: any) => row.id === bot.id);
    expect(saved.modelSelection).toEqual(other);
    expect(saved.tasks.find((row: any) => row.threadId === bot.threadId)).toMatchObject({ modelSelection: native, followsBotModel: false });
  } finally { await fixture.close(); }
}, 120_000);

it("creates and updates a routine with the owning Pi bot's scoped tool and persists one schedule", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url);
  const { dataDir } = fixture.info;
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Routine owner" }, 201);
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    const schedule = { type: "cron", expression: "0 9 1 * *", timeZone: "UTC" };
    const trigger = async (text: string, args: object) => {
      writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: [{ tool: "trigger", arguments: args }] } }));
      await turn(bot, text);
      const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
      expect(trace).toMatchObject({ botId: bot.id, threadId: bot.threadId });
    };
    await trigger("Create a monthly report.", { action: "create", when: "schedule", name: "Monthly report",
      instructions: "Summarize synthetic fixture activity.", schedule });
    const owned = (await request("GET", "/api/routines")).routines.filter((row: any) => row.botId === bot.id);
    expect(owned).toHaveLength(1);
    expect(owned[0]).toMatchObject({ name: "Monthly report", enabled: true, schedule });
    await trigger("Rename the report.", { action: "update", trigger_id: owned[0].id, name: "Renamed report" });
    const persisted = JSON.parse(readFileSync(join(dataDir, "routines.json"), "utf8"));
    expect(persisted.routines.filter((row: any) => row.botId === bot.id)).toMatchObject([{ id: owned[0].id, name: "Renamed report", schedule }]);
  } finally { await fixture.close(); }
}, 90_000);
