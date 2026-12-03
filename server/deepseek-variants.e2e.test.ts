import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";

it("retains the DeepSeek CLI catalog and its own model while Pi owns the conversation", async () => {
  const models = ["deepseek-v4-flash", "deepseek-v4-pro"].map(model => JSON.stringify(["deepseek-official", model]));
  const variants = ["off", "low", "high", "max"];
  const fixture = await nativeAppFixture("deepseek", dataDir => ({
    FAKE_ACP_MODELS: models.join("\n"), FAKE_ACP_DUMP: join(dataDir, "deepseek-selection"),
    FAKE_ACP_VARIANTS: JSON.stringify(Object.fromEntries(models.map(model => [model, { id: "reasoning_effort", currentValue: "high", options: variants.map(value => ({ value, name: value })) }]))),
  }));
  const { request, turn } = fixture;
  try {
    const refreshed = await request("POST", "/api/instances/deepseek/refresh-models", {});
    const engine = refreshed.instances.find((row: any) => row.instanceId === "deepseek");
    expect(engine.models.default).toBe("cli-default");
    expect(engine.models.options.filter((model: any) => model.id !== "cli-default").map((model: any) => ({ id: model.id, variants: model.variants }))).toEqual(
      ["deepseek-official/deepseek-v4-flash", "deepseek-official/deepseek-v4-pro"].map(id => ({ id, variants: variants.map(id => ({ id, label: id })) })));
    const { bot } = await request("POST", "/api/bots", { name: "DeepSeek coordinator" }, 201);
    fixture.plan(bot.id, { steps: [{ tool: "run_cli", arguments: { application: "deepseek", task: "Inspect the synthetic fixture." } }], reply: "DeepSeek returned its result." });
    await turn(bot, "Use the connected DeepSeek app.");
    const native = JSON.parse(readFileSync(join(fixture.dataDir, "deepseek-selection.selection.json"), "utf8"));
    expect(native).toMatchObject({ model: models[0], variant: "high" });
    await fixture.stop();await fixture.start();
    const after = (await request("POST", "/api/instances/deepseek/refresh-models", {})).instances.find((row: any) => row.instanceId === "deepseek");
    expect(after.models).toEqual(engine.models);
    const saved = (await request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id);
    expect(saved.modelSelection).toEqual({ instanceId: "pi-agent", model: "fixture-model" });
    expect(saved.tasks.find((row: any) => row.threadId === bot.threadId).modelSelection).toEqual(saved.modelSelection);
    await request("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "deepseek", model: "deepseek-official/deepseek-v4-pro", variant: "low" } }, 400);
  } finally { await fixture.close(); }
}, 90_000);
