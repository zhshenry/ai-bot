import { describe, expect, it } from "vitest";
import { instanceConfigs, persistableInstanceConfigs, type AppConfig } from "./config.ts";

describe("legacy model connections", () => {
  it("keeps a custom connection's ID, key, model order and local catalog when moving it to Pi", () => {
    const cfg: AppConfig = { instances: { "openai-compat-fixture": { driver: "openai-compat", displayName: "Fixture local", config: {
      url: "http://127.0.0.1:54321/v1/", key: "fixture-saved-key", managedModels: ["model-b", "model-a"], model: "model-a", catalog: "lmstudio",
    } } } };
    const before = structuredClone(cfg);
    const migrated = instanceConfigs(cfg)["openai-compat-fixture"];
    expect(migrated).toMatchObject({ driver: "pi-agent", displayName: "Fixture local", config: {
      url: "http://127.0.0.1:54321/v1", key: "fixture-saved-key", models: ["model-a", "model-b"], catalog: "lmstudio", protocol: "openai-completions",
    } });
    const persisted = persistableInstanceConfigs(cfg);
    expect(persisted["openai-compat-fixture"].config).toMatchObject({ models: ["model-a", "model-b"], key: "fixture-saved-key" });
    expect(instanceConfigs({ ...cfg, instances: persisted })["openai-compat-fixture"]).toMatchObject(migrated);
    expect(cfg).toEqual(before);
  });

  it("exposes a workspace's saved connection without persisting its injected key", () => {
    const cfg: AppConfig = { openaiCompat: { url: "https://fixture.example/v1", key: "fixture-workspace-key", model: "model-a" } };
    expect(instanceConfigs(cfg).openaiCompat).toMatchObject({ driver: "pi-agent", environment: { OPENAI_COMPAT_API_KEY: "fixture-workspace-key" }, config: {
      url: "https://fixture.example/v1", models: ["model-a"], apiKeyEnv: "OPENAI_COMPAT_API_KEY",
    } });
    const persisted = persistableInstanceConfigs(cfg);
    expect(JSON.stringify(persisted)).not.toContain("fixture-workspace-key");
    expect(instanceConfigs({ ...cfg, instances: persisted }).openaiCompat.environment?.OPENAI_COMPAT_API_KEY).toBe("fixture-workspace-key");
    expect(instanceConfigs({ ...cfg, openaiCompat: { ...cfg.openaiCompat, url: "https://other.example/v1", key: "other-fixture-key" }, instances: persisted }).openaiCompat.environment?.OPENAI_COMPAT_API_KEY).toBeUndefined();
  });

  it("keeps an unlisted legacy connection available for model discovery without inventing models", () => {
    const cfg: AppConfig = { instances: { "openai-compat-local": { driver: "openai-compat", config: { url: "http://127.0.0.1:1234/v1", catalog: "lmstudio", key: "lm-studio" } } } };
    expect(instanceConfigs(cfg)["openai-compat-local"]).toMatchObject({ driver: "pi-agent", config: { models: [], discoverModels: true, catalog: "lmstudio" } });
  });

  it("leaves existing Pi connections and unrelated CLI/provider configurations alone", () => {
    const cfg: AppConfig = { instances: {
      "pi-agent": { driver: "pi-agent", config: { url: "https://pi.example/v1", models: ["pi-model"] } },
      claude: { driver: "claudeAgent", config: { nativeConfig: true } },
      openai: { driver: "openai-compat", config: { url: "https://api.openai.com/v1", apiKeyEnv: "AI_BOT_OPENAI_API_KEY" } },
    } };
    expect(instanceConfigs(cfg)["pi-agent"].config).toEqual(cfg.instances!["pi-agent"].config);
    expect(instanceConfigs(cfg).claude.driver).toBe("claudeAgent");
    expect(instanceConfigs(cfg).openai.driver).toBe("openai-compat");
    expect(instanceConfigs({}).openaiCompat).toBeUndefined();
  });
});
