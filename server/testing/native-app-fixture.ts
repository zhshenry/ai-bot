import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { NATIVE_APPS } from "../../shared/native-cli.ts";
import { verificationServerEnvironment } from "../../scripts/control-ai-bot.ts";
import type { PiBotPlan } from "../../scripts/testing/pi-fixture-plan.ts";
import { launchRestartableServer } from "./restartable-server.ts";
import { localFixtureClient } from "./local-api.ts";

export async function nativeAppFixture(application: "grok" | "cursor" | "deepseek" | "claude" | "codex" | "pi" | "hermes", environment: (dataDir: string) => Record<string, string>, options: { cli?: string } = {}) {
  const fixture = await launchRestartableServer({ scripted: true });
  const profiles = {
    claude: { directory: ".claude", file: "settings.json", text: JSON.stringify({ model: "claude-sonnet-5" }) },
    grok: { directory: ".grok", file: "config.toml", text: 'model = "fixture-model"\n' },
    cursor: { directory: ".cursor", file: "cli-config.json", text: JSON.stringify({ model: "auto" }) },
    deepseek: { directory: ".dsh", file: "config.yaml", text: 'model: ["deepseek-official", "deepseek-v4-flash"]\n' },
    codex: { directory: ".codex", file: "config.toml", text: 'model = "native-model"\nmodel_provider = "fixture"\n' },
    pi: { directory: ".pi/agent", file: "settings.json", text: JSON.stringify({ defaultProvider: "fixture", defaultModel: "native-model" }) },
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
    if (application === "pi" && process.platform === "win32") {
      const startedAt = Date.now();
      await promisify(execFile)(join(process.env.SystemRoot || "C:/Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"),
        ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "@(Get-CimInstance Win32_Process | Select-Object ProcessId,CommandLine,ExecutablePath) | ConvertTo-Json -Compress | Out-Null"],
        { windowsHide: true, timeout: 30_000, env: verificationServerEnvironment(process.env, fixture.dataDir, fixture.port) });
      console.log(JSON.stringify({ fixture: "pi-process-query-ready", elapsedMs: Date.now() - startedAt }));
    }
    await fixture.start();
    const plans: Record<string, PiBotPlan> = {};
    return { ...fixture, ...localFixtureClient(fixture.url),
      plan(botId: string, plan: PiBotPlan) { plans[botId] = plan;writeFileSync(fixture.planPath, JSON.stringify(plans)); } };
  } catch (error) { await fixture.close();throw error; }
}
