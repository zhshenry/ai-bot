import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILT_IN_DRIVERS, PROVIDER_DRIVERS } from "./drivers/builtIn.ts";
import { ProviderRegistry } from "./harness/registry.ts";
import { readClaudeAuthSettings } from "./drivers/claude.ts";
import { piEnvironment } from "./drivers/pi.ts";
import { codexBackgroundProviderArgs } from "./drivers/codex-background-text.ts";
import * as procs from "./procs.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { withNativeCli } from "./native-cli-provider.ts";

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "ai-bot-native-drivers-")); });
afterEach(async () => { vi.restoreAllMocks();await removeTempDir(home); });

describe("native connection driver isolation", () => {
  it("loads an explicitly configured API with its own models without changing the default CLI fleet", async () => {
    const registry = new ProviderRegistry(PROVIDER_DRIVERS);
    try {
      await registry.load({ "fixture-api": { driver: "openai-compat", config: { url: "https://fixture.invalid/v1", key: "fixture-only", managedModels: ["private-one", "private-two"] } } });
      const instance = registry.get("fixture-api")!;
      expect(BUILT_IN_DRIVERS.map((driver) => driver.driverKind)).toEqual([
        "claudeAgent", "codex", "grokAgent", "cursorAgent", "piAgent", "deepseekAgent", "hermesAgent", "traeAgent", "qoderCnAgent", "workbuddyCodeAgent",
      ]);
      expect(instance.models.options.map((model) => model.id)).toEqual(["private-one", "private-two"]);
      expect(instance.nativeConfig).toBeUndefined();
    } finally { await registry.disposeAll(); }
  });

  it("does not start agents or discover models while creating the default fleet", async () => {
    const spawn = vi.spyOn(procs, "spawnCli"), exec = vi.spyOn(procs, "execCli");
    expect(BUILT_IN_DRIVERS).toHaveLength(10);
    for (const driver of BUILT_IN_DRIVERS) {
      expect(driver.metadata.nativeConfig).toBe(true);
      const instance = await driver.create({ instanceId: `fixture-${driver.driverKind}`, displayName: undefined, enabled: true, nativeConfig: true,
        config: { ...driver.defaultConfig(), cli: "fixture-missing-cli" },
        environment: { HOME: home, USERPROFILE: home, CODEX_HOME: join(home, ".codex"), CLAUDE_CONFIG_DIR: join(home, ".claude"), HERMES_HOME: join(home, ".hermes"), PI_CODING_AGENT_DIR: join(home, ".pi/agent") },
      });
      try { expect(instance.startupModelRefresh).toBeUndefined(); }
      finally { await instance.dispose(); }
    }
    expect(spawn).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
  });

  it("carries Claude connection, model and proxy without personal hooks or MCP", () => {
    const directory = join(home, ".claude");mkdirSync(directory);
    const settings = { model: "company-model", env: { ANTHROPIC_AUTH_TOKEN: "fixture-secret", ANTHROPIC_MODEL: "company-default", HTTPS_PROXY: "http://fixture-proxy", UNRELATED: "omit" },
      apiKeyHelper: "fixture-helper", hooks: { Stop: "fixture-hook" }, mcpServers: { personal: { command: "fixture-mcp" } }, permissions: { allow: ["*"] } };
    writeFileSync(join(directory, "settings.json"), JSON.stringify(settings));
    writeFileSync(join(directory, "settings.local.json"), JSON.stringify({ env: { ANTHROPIC_BASE_URL: "http://fixture-endpoint" } }));
    expect(readClaudeAuthSettings({ HOME: home, CLAUDE_CONFIG_DIR: directory }, {}, true)).toEqual({
      model: "company-model", apiKeyHelper: "fixture-helper", env: { ANTHROPIC_AUTH_TOKEN: "fixture-secret", ANTHROPIC_MODEL: "company-default", HTTPS_PROXY: "http://fixture-proxy", ANTHROPIC_BASE_URL: "http://fixture-endpoint" },
    });
    expect(readFileSync(join(directory, "settings.json"), "utf8")).toBe(JSON.stringify(settings));
  });

  it("reads Grok's advertised models without a prompt instead of offering the bundled versions", async () => {
    const directory = join(home, ".grok");mkdirSync(directory);
    writeFileSync(join(directory, "config.toml"), '[models]\ndefault="company-one"');
    const driver = BUILT_IN_DRIVERS.find((candidate) => candidate.driverKind === "grokAgent")!;
    const dump = join(home, "grok-discovery.json");
    const input = { instanceId: "native-grok-catalog", displayName: undefined, enabled: true, nativeConfig: true as const,
      config: { ...driver.defaultConfig(), cli: fileURLToPath(new URL("./testing/fake-acp-cli.ts", import.meta.url)) },
      environment: { HOME: home, USERPROFILE: home, GROK_HOME: directory, FAKE_ACP_MODELS: "company-one,company-two", FAKE_ACP_DUMP: dump },
    };
    const source = await driver.create(input), instance = withNativeCli(source, input, driver);
    try {
      expect(instance.models.options.map((model) => model.id)).toEqual(["cli-default", "company-one"]);
      await instance.refreshModels!();
      expect(instance.models.options.map((model) => model.id)).toEqual(["cli-default", "company-one", "company-two"]);
      expect(instance.models.options.slice(1).every((model) => model.source === "cli")).toBe(true);
      expect(readFileSync(`${dump}.initialize.json`, "utf8")).toContain('"clientType":"extension"');
    } finally { await instance.dispose(); }
  });

  it("preserves pi native API credentials while leaving its legacy environment policy intact", () => {
    const env = { HOME: home, OPENAI_API_KEY: "fixture-native", ANTHROPIC_API_KEY: "fixture-native-claude", HTTPS_PROXY: "http://fixture-proxy" };
    expect(piEnvironment(env, true)).toMatchObject(env);
    expect(piEnvironment(env)).not.toHaveProperty("OPENAI_API_KEY");
  });

  it("keeps a native override of Codex's built-in OpenAI endpoint for background memory calls", () => {
    writeFileSync(join(home, "config.toml"), '[model_providers.openai]\nbase_url="http://fixture-company/v1"\nexperimental_bearer_token="fixture-secret"\n');
    const env: Record<string, string | undefined> = { CODEX_HOME: home };
    const args = codexBackgroundProviderArgs(env, "gpt-company", true);
    expect(args.join(" ")).toContain('model_providers.openai.base_url="http://fixture-company/v1"');
    expect(args.join(" ")).not.toContain("fixture-secret");
    expect(Object.values(env)).toContain("fixture-secret");
    expect(codexBackgroundProviderArgs({ CODEX_HOME: home }, "gpt-company")).toEqual([]);
  });
});
