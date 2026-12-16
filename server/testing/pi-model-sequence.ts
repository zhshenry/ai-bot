import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureBotDefaults } from "../../scripts/testing/fixture-profile.ts";
import { startPiFixture } from "../../scripts/testing/pi-fixture.ts";
import type { PiPlan } from "../../scripts/testing/pi-fixture-plan.ts";

type Reply = string | PiPlan;

export async function startPiModelSequence(dataDir: string, harnessOrigin: string, scripts: Record<string, Reply | Reply[]>) {
  const models = Object.keys(scripts);
  const nextTurn = new Map<string, number>();
  const provider = await startPiFixture({
    dataDir, harnessOrigin, scripted: true, models, generateText: () => "Fixture summary",
    defaultPlan(model) {
      const script = scripts[model];
      const index = nextTurn.get(model) ?? 0;
      nextTurn.set(model, index + 1);
      const reply = Array.isArray(script) ? script[index] : script;
      if (reply === undefined) throw new Error(`Missing Pi fixture response for ${model} turn ${index + 1}`);
      return typeof reply === "string" ? { reply } : reply;
    },
  });
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    newBotDefaults: fixtureBotDefaults("full"),
    language: "en", features: { smartSetupChoices: false }, defaultModelSelection: { instanceId: "pi-agent", model: models[0] },
    instances: { "pi-agent": { driver: "pi-agent", config: { url: provider.url, key: "fixture-only", protocol: "openai-completions", models } } },
  }));
  return provider;
}
