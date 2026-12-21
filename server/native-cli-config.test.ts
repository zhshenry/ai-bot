import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { nativeCliConfig } from "./native-cli-config.ts";
import { NATIVE_CLIS, isNativeConnection, type NativeCliKind } from "../shared/native-cli.ts";
import { removeTempDir } from "./testing/cleanup.ts";

let home: string;
const file = (name: string, text: string) => { const path = join(home, name);mkdirSync(dirname(path), { recursive: true });writeFileSync(path, text);return path; };
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "ai-bot-native-config-")); });
afterEach(async () => { await removeTempDir(home); });

describe("native CLI configuration metadata", () => {
  it.each([
    ["claudeAgent", ".claude/settings.json", JSON.stringify({ model: "company-sonnet", env: { ANTHROPIC_API_KEY: "fixture-secret", HTTPS_PROXY: "http://fixture-proxy" }, hooks: { Stop: "fixture-command" } }), "company-sonnet"],
    ["codex", ".codex/config.toml", 'profile="work"\n[profiles.work]\nmodel="company-model"\nmodel_provider="gateway"\n[model_providers.gateway]\nbase_url="http://fixture-gateway"\nexperimental_bearer_token="fixture-secret"', "gateway::company-model"],
    ["grokAgent", ".grok/config.toml", '[models]\ndefault="grok-company"\n[auth]\napi_key="fixture-secret"', "grok-company"],
    ["cursorAgent", ".cursor/cli-config.json", JSON.stringify({ model: { modelId: "company-cursor" }, apiKey: "fixture-secret" }), "company-cursor"],
    ["piAgent", ".pi/agent/settings.json", JSON.stringify({ defaultProvider: "company", defaultModel: "pi-model", extensions: ["fixture-command"] }), "company/pi-model"],
    ["deepseekAgent", ".dsh/profiles/acp/config.yaml", "model: deepseek-company\napi_key: fixture-secret\n", "deepseek-company"],
    ["hermesAgent", ".hermes/config.yaml", "model:\n  provider: company\n  default: hermes-model\napi_key: fixture-secret\n", "company:hermes-model"],
  ] as const)("reads %s without exposing secrets or editing its files", (kind, name, contents, defaultModel) => {
    const path = file(name, contents);
    const info = nativeCliConfig(kind, { HOME: home, USERPROFILE: home });
    expect(info).toMatchObject({ state: "detected", defaultModel, directoryExists: true });
    expect(JSON.stringify(info)).not.toMatch(/fixture-secret|fixture-command|fixture-proxy|fixture-gateway/);
    expect(readFileSync(path, "utf8")).toBe(contents);
  });

  it("distinguishes absent, unreadable and external configuration", () => {
    expect(nativeCliConfig("codex", { HOME: home }).state).toBe("missing");
    file(".codex/config.toml", "invalid = [");
    expect(nativeCliConfig("codex", { HOME: home }).state).toBe("unknown");
    const external = join(home, "external");
    file("external/config.toml", 'model="external-model"');
    expect(nativeCliConfig("codex", { HOME: home, CODEX_HOME: external })).toMatchObject({ directory: external, defaultModel: "external-model" });
  });

  it("resolves Claude aliases across local overrides and keeps another endpoint's cached models out", () => {
    file(".claude/settings.json", JSON.stringify({ model: "sonnet", env: { ANTHROPIC_BASE_URL: "https://fixture.invalid", ANTHROPIC_DEFAULT_OPUS_MODEL: "company-opus", ANTHROPIC_DEFAULT_SONNET_MODEL: "old-sonnet" } }));
    file(".claude/settings.local.json", JSON.stringify({ env: { ANTHROPIC_DEFAULT_SONNET_MODEL: "company-sonnet", ANTHROPIC_DEFAULT_HAIKU_MODEL: "company-sonnet" } }));
    file(".claude.json", JSON.stringify({ additionalModelOptionsCache: [{ value: "claude-cached-other-endpoint" }] }));
    const info = nativeCliConfig("claudeAgent", { HOME: home });
    expect(info).toMatchObject({ defaultModel: "sonnet", resolvedDefaultModel: "company-sonnet" });
    expect(info.models?.map((model) => model.id)).toEqual(["company-opus", "company-sonnet"]);
    expect(JSON.stringify(info)).not.toContain("fixture.invalid");
  });

  it("reads the CLI's account model cache without importing the built-in catalog", () => {
    file(".claude.json", JSON.stringify({ additionalModelOptionsCache: { account: [{ value: "claude-account-model", label: "Account model" }] } }));
    expect(nativeCliConfig("claudeAgent", { HOME: home }).models).toEqual([{ id: "claude-account-model", label: "Account model" }]);
  });

  it("reads Grok slugs, pi provider models and DSH's provider/model pair safely", () => {
    file(".grok/config.toml", '[models]\ndefault="local-one"\n[model.local-one]\nname="Local One"\napi_key="fixture-secret"');
    expect(nativeCliConfig("grokAgent", { HOME: home }).models).toEqual([{ id: "local-one", label: "Local One" }]);
    file(".pi/agent/models.json", JSON.stringify({ providers: { company: { apiKey: "fixture-secret", models: [{ id: "one", name: "One" }, { id: "two" }] } } }));
    expect(nativeCliConfig("piAgent", { HOME: home }).models).toEqual([{ id: "company/one", label: "One" }, { id: "company/two", label: "company/two" }]);
    file(".dsh/profiles/acp/config.yaml", 'model: [company, flash]\n');
    expect(nativeCliConfig("deepseekAgent", { HOME: home }).defaultModel).toBe("company/flash");
  });

  it("detects environment and dotenv connections without serializing them", () => {
    for (const [kind, key] of [["claudeAgent", "ANTHROPIC_API_KEY"], ["codex", "OPENAI_API_KEY"], ["grokAgent", "XAI_API_KEY"], ["cursorAgent", "CURSOR_API_KEY"], ["piAgent", "OPENAI_API_KEY"], ["deepseekAgent", "DEEPSEEK_API_KEY"], ["hermesAgent", "NOUS_API_KEY"]] as const) {
      const info = nativeCliConfig(kind, { HOME: home, [key]: "fixture-secret" });
      expect(info.state, kind).toBe("detected");
      expect(JSON.stringify(info)).not.toContain("fixture-secret");
    }
    file(".hermes/.env", "OPENROUTER_API_KEY=fixture-secret\n");
    expect(nativeCliConfig("hermesAgent", { HOME: home }).state).toBe("detected");
  });

  it("does not invent a provider model for Hermes automatic routing", () => {
    file(".hermes/config.yaml", "model:\n  provider: auto\n  default: company/model\n");
    expect(nativeCliConfig("hermesAgent", { HOME: home }).defaultModel).toBeUndefined();
  });

  it("applies native defaults only to the ten plain CLI connections", () => {
    expect(NATIVE_CLIS.map((cli) => cli.name)).toEqual(["Claude", "Codex", "Grok Build", "Grok Build (formerly Cursor)", "pi", "DSH", "Hermes", "TRAE", "Qoder CN", "WorkBuddy Code"]);
    for (const cli of NATIVE_CLIS) {
      expect(isNativeConnection(cli.driverKind, { cli: "custom-path" })).toBe(true);
      for (const config of [{ managed: {} }, { endpoint: {} }, { requireApiKey: true }, { authMode: "chatgpt" }, { configDir: "isolated" }]) {
        expect(isNativeConnection(cli.driverKind, config)).toBe(false);
      }
    }
    expect(isNativeConnection("kimiAgent" as NativeCliKind, {})).toBe(false);
  });
});
