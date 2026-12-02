import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { DATA_DIR, OPENCODE_PROVIDER_ENV, PROVIDER_CREDENTIAL_ENV, WORKSPACE_CREDENTIAL_ENV, stripWorkspaceCredentialEnv } from "./config.ts";
import { newClaudeEndpoint } from "./claude-endpoints.ts";
import { discoverOpenCodeModels, ensureOpenCodeInjectModel, resetOpenCodeModelCache } from "./drivers/acp/opencode-go.ts";
import { readClaudeAuthSettings, readClaudeModelCatalog } from "./drivers/claude.ts";
import { OPENROUTER_FAILURES, freeLabel } from "./drivers/openrouter-free.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const scratchDirs: string[] = [];
const scratch = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratchDirs.push(dir);
  return dir;
};

afterEach(async () => {
  resetOpenCodeModelCache();
  for (const dir of scratchDirs.splice(0)) await removeTempDir(dir);
});

describe("Claude Code section", () => {
  // Shell exports as copied into the env block, plus FireConnect's header and model settings. Every value is fake.
  const settingsHome = (env: Record<string, string>, extra: Record<string, unknown> = {}) => {
    const home = scratch("aibot-docs-claude-");
    mkdirSync(join(home, ".claude"), { recursive: true });
    writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ ...extra, env }));
    return home;
  };
  const providerEnv = {
    ANTHROPIC_BASE_URL: "https://openrouter.ai/api",
    ANTHROPIC_AUTH_TOKEN: "sk-or-fake",
    ANTHROPIC_CUSTOM_HEADERS: "X-Fireworks-Api-Key: fw_fake",
    ANTHROPIC_MODEL: "deepseek/deepseek-chat",
    ANTHROPIC_DEFAULT_SONNET_MODEL: "deepseek/deepseek-reasoner",
    CLAUDE_CODE_SUBAGENT_MODEL: "deepseek/deepseek-subagent",
  };

  it("reads the Claude application's explicit endpoint credentials and headers", () => {
    const home = settingsHome(providerEnv);

    expect(readClaudeAuthSettings({ HOME: home }).env).toEqual({
      ANTHROPIC_BASE_URL: providerEnv.ANTHROPIC_BASE_URL,
      ANTHROPIC_AUTH_TOKEN: providerEnv.ANTHROPIC_AUTH_TOKEN,
      ANTHROPIC_CUSTOM_HEADERS: providerEnv.ANTHROPIC_CUSTOM_HEADERS,
    });

  });

  it("lists explicit native model choices without forwarding model configuration as credentials", () => {
    const home = settingsHome(providerEnv, {
      modelPicker: { options: [{ model: "glm-latest[1m]", label: "GLM" }] },
    });
    const catalog = readClaudeModelCatalog({ HOME: home });
    const custom = catalog.options.filter((option) => option.custom).map((option) => option.id);

    expect(custom).toEqual([providerEnv.ANTHROPIC_MODEL, providerEnv.ANTHROPIC_DEFAULT_SONNET_MODEL]);
    expect(JSON.stringify(catalog)).not.toContain(providerEnv.CLAUDE_CODE_SUBAGENT_MODEL);
    expect(JSON.stringify(catalog)).not.toContain("glm-latest");
    const carried = Object.keys(readClaudeAuthSettings({ HOME: home }).env ?? {});
    expect(carried.filter((key) => /MODEL/u.test(key))).toEqual([]);

  });

  it("keeps inherited Claude credentials out of an explicit Anthropic connection", () => {
    const home = settingsHome(providerEnv);
    expect(readClaudeAuthSettings({ HOME: home }, { ANTHROPIC_API_KEY: "connections-fake-key" })).toEqual({});

  });

  it("isolates a custom Claude endpoint from this computer's native Claude settings", () => {
    const home = settingsHome(providerEnv);
    const created = newClaudeEndpoint({ instances: {} } as never, {
      displayName: "DeepSeek", baseUrl: "https://api.deepseek.com/anthropic", token: "sk-fake", model: "deepseek-chat",
    });
    const entry = created.instances[created.instanceId] as {
      config: { configDir: string; endpointModels: string[] };
      environment: Record<string, string>;
    };
    expect(entry.config.configDir).toBe(join(DATA_DIR, "providers", created.instanceId));
    expect(readClaudeAuthSettings({ HOME: home }, entry.environment)).toEqual({});
    expect(entry.environment.ANTHROPIC_MODEL).toBe("deepseek-chat");
    expect(entry.config.endpointModels).toEqual(["deepseek-chat"]);

  });
});

describe("OpenCode 2.x section", () => {
  it("lists provider models from ACP even when OpenCode 2 rejects models --verbose", async () => {
    const dir = scratch("aibot-docs-opencode2-");
    const catalog = await discoverOpenCodeModels({
      ...process.env, HOME: dir, USERPROFILE: dir,
      XDG_CONFIG_HOME: join(dir, "config"), XDG_DATA_HOME: join(dir, "data"),
      FAKE_ACP_MODELS_LIST: "v2",
      FAKE_ACP_MODELS: "openrouter/deepseek/deepseek-chat,opencode/longcat-2.5-preview-free",
      FAKE_ACP_VARIANTS: JSON.stringify({ "openrouter/deepseek/deepseek-chat": { options: [{ value: "high", name: "High" }] } }),
    }, join(ROOT, "server", "testing", "fake-acp-cli.ts"));
    expect(catalog.options.map((option) => option.id)).toEqual([
      "openrouter/deepseek/deepseek-chat", "opencode/longcat-2.5-preview-free",
    ]);
    expect(catalog.options.map((option) => option.variants)).toEqual([[{ id: "high", label: "High" }], undefined]);

  });
});

describe("OpenCode config file", () => {
  const example = () => JSON.stringify({ provider: { myrouter: { npm: "@ai-sdk/openai-compatible",
    options: { baseURL: "https://router.example.test/v1", apiKey: "fixture-only" }, models: { "fixture-model": { name: "Fixture model" } } } } }, null, 2);
  const configHome = (content: string) => {
    const home = scratch("aibot-docs-opencode-json-");
    const dir = join(home, ".config", "opencode");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "opencode.json"), content);
    return { home, path: join(dir, "opencode.json") };
  };
  const addLocalModel = (home: string) => ensureOpenCodeInjectModel("omlx::GLM-5.2-fp8", { HOME: home });

  it.each(["\n", "\r\n"])("keeps native provider configuration with %j line endings", (lineEnding) => {
    const source = example().replaceAll("\n", lineEnding);
    const pasted = JSON.parse(source) as { provider: Record<string, unknown> };
    const { home, path } = configHome(source);

    expect(addLocalModel(home)).toBe("omlx/GLM-5.2-fp8");
    const after = JSON.parse(readFileSync(path, "utf8")) as { provider: Record<string, unknown> };
    expect(after.provider.myrouter).toEqual(pasted.provider.myrouter);
    expect(after.provider.omlx).toBeTruthy();
  });

  it("keeps existing providers when the native configuration contains comments", () => {
    const commented = example().replace('"myrouter": {', '// my router\n    "myrouter": {');
    const { home, path } = configHome(commented);
    addLocalModel(home);
    const after = JSON.parse(readFileSync(path, "utf8"));
    expect(after.provider.myrouter).toEqual(JSON.parse(example()).provider.myrouter);
    expect(after.provider.omlx).toBeTruthy();
  });

  it.each(["{ broken", "[]", "null", "42", '"text"'])("does not replace an unreadable native configuration: %s", (content) => {
    const { home, path } = configHome(content);
    expect(() => addLocalModel(home)).toThrow(/OpenCode configuration/);
    expect(readFileSync(path, "utf8")).toBe(content);
  });

  it.each(["plain", "jsonc"])("preserves comma and bracket literals in %s configuration values", (mode) => {
    const input = JSON.parse(example());
    input.provider.myrouter.options.apiKey = 'fixture,}"quoted,]"';
    input.provider.myrouter.models["fixture-model"].name = "Fixture ,} and ,]";
    const source = JSON.stringify(input, null, 2);
    const content = mode === "jsonc" ? source.replace("{", "{\n// fixture\n").replace(/\n\}$/u, ",\n}") : source;
    const { home, path } = configHome(content);
    addLocalModel(home);
    expect(JSON.parse(readFileSync(path, "utf8")).provider.myrouter).toEqual(input.provider.myrouter);
  });
});

describe("Keys exported on a server", () => {
  const exported = ["OPENROUTER_API_KEY", "FIREWORKS_API_KEY", "TOGETHER_API_KEY"];

  it("retains explicit server provider exports in the native application environment", () => {
    // Every engine filters its inherited environment through these two lists (or stripWorkspaceCredentialEnv).
    const filtered = new Set<string>([...PROVIDER_CREDENTIAL_ENV, ...WORKSPACE_CREDENTIAL_ENV]);
    expect(exported.filter((name) => filtered.has(name))).toEqual([]);
    const env: Record<string, string | undefined> = Object.fromEntries(exported.map((name) => [name, "fake"]));
    stripWorkspaceCredentialEnv(env);
    expect(Object.keys(env).sort()).toEqual([...exported].sort());

  });

  it("keeps Cline credentials in its separate native provider scope", () => {
    expect(PROVIDER_CREDENTIAL_ENV).toContain("CLINE_API_KEY");
    expect(OPENCODE_PROVIDER_ENV).toContain("CLINE_API_KEY");

  });

});

describe("Free OpenRouter models section", () => {
  it("quotes the turn errors and the picker mark the chat engine shows", () => {

    expect(OPENROUTER_FAILURES.credits).toMatch(/^This model needs OpenRouter credit\b/u);

    expect(OPENROUTER_FAILURES.privacy).toMatch(/^OpenRouter's privacy settings block this free model\b/u);

    expect(freeLabel("Gemma 4 31B", { id: "google/gemma-4-31b-it:free" })).toBe("Gemma 4 31B (free)");

  });
});
