import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NATIVE_APPS } from "../../shared/native-cli.ts";
import type { PiBotPlan } from "../../scripts/testing/pi-fixture-plan.ts";
import { launchRestartableServer } from "./restartable-server.ts";
import { localFixtureClient } from "./local-api.ts";

export async function nativeAppFixture(application: "grok" | "cursor" | "deepseek" | "claude" | "codex" | "pi" | "hermes" | "trae-cn" | "workbuddy-code" | "qoder-cn", environment: (dataDir: string) => Record<string, string>, options: { cli?: string } = {}) {
  const fixture = await launchRestartableServer({ scripted: true });
  const profiles = {
    claude: { directory: ".claude", file: "settings.json", text: JSON.stringify({ model: "claude-sonnet-5" }) },
    grok: { directory: ".grok", file: "config.toml", text: 'model = "fixture-model"\n' },
    cursor: { directory: ".cursor", file: "cli-config.json", text: JSON.stringify({ model: "auto" }) },
    deepseek: { directory: ".dsh", file: "config.yaml", text: 'model: ["deepseek-official", "deepseek-v4-flash"]\n' },
    codex: { directory: ".codex", file: "config.toml", text: 'model = "native-model"\nmodel_provider = "fixture"\n' },
    pi: { directory: ".pi/agent", file: "settings.json", text: JSON.stringify({ defaultProvider: "fixture", defaultModel: "native-model" }) },
    "trae-cn": { directory: ".trae", file: "traecli.toml", text: "" },
    "qoder-cn": { directory: ".qoder-cn", file: "settings.json", text: "{}" },
    "workbuddy-code": { directory: ".codebuddy", file: "settings.json", text: "{}" },
    hermes: { directory: ".hermes", file: "config.yaml", text: 'model: native-model\n' },
  };
  try {
    await fixture.stop();
    const profile = profiles[application], directory = join(fixture.dataDir, profile.directory);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, profile.file), profile.text);
    const path = join(fixture.dataDir, "config.json"), config = JSON.parse(readFileSync(path, "utf8"));
    let cli = options.cli;
    if (cli && basename(cli) === "fake-native-conversations.ts") {
      const isolated = join(fixture.dataDir, "native-fixture.ts"); copyFileSync(cli, isolated); chmodSync(isolated, 0o755); cli = isolated;
    }
    config.instances[application] = { driver: NATIVE_APPS.find(app => app.instanceId === application)!.driverKind, cliConnected: true,
      config: { cli: cli ?? fileURLToPath(new URL(application === "claude" ? "./fake-claude-cli.ts" : application === "codex" ? "./fake-codex-conversations.ts" : application === "pi" ? "./fake-pi-cli.ts" : "./fake-acp-cli.ts", import.meta.url)) },
      environment: { ...(application === "cursor" ? { FAKE_ACP_VERSION: "2026.10.22-27dcf5f" } : {}), ...environment(fixture.dataDir) } };
    writeFileSync(path, JSON.stringify(config));
    await fixture.start();
    const plans: Record<string, PiBotPlan> = {};
    return { ...fixture, ...localFixtureClient(fixture.url),
      plan(botId: string, plan: PiBotPlan) { plans[botId] = plan;writeFileSync(fixture.planPath, JSON.stringify(plans)); } };
  } catch (error) { await fixture.close();throw error; }
}
