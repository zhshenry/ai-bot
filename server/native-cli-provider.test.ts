import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnyProviderDriver, DriverCreateInput, ModelCatalog, ProviderInstance, SendTurnInput } from "./contracts.ts";
import { CLI_DEFAULT_MODEL } from "../shared/native-cli.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { createNativeCliInstance, withNativeCli } from "./native-cli-provider.ts";
import { CURSOR_CLI_VERSION } from "./drivers/acp/cursor.ts";

const { probe } = vi.hoisted(() => ({ probe: vi.fn(async (_env: NodeJS.ProcessEnv) => ({ version: "fixture 1.2.3" })) }));
vi.mock("./cli-version-probe.ts", () => ({ cliVersionProbe: () => probe }));
let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "ai-bot-native-provider-"));probe.mockClear(); });
afterEach(async () => { await removeTempDir(home); });

function fixture(kind: "codex" | "claudeAgent" | "cursorAgent" | "grokAgent" = "codex") {
  const environment: NodeJS.ProcessEnv = { HOME: home, USERPROFILE: home, CODEX_HOME: join(home, ".codex"), CLAUDE_CONFIG_DIR: join(home, ".claude"), SNAPSHOT_PROBE_SECRET: "fixture-secret" };
  const sendTurn = vi.fn(async (_turn: SendTurnInput) => ({ turnId: "fixture-turn" }));
  const generateText = vi.fn(async (_prompt: string, _options?: unknown) => "fixture text");
  const refreshModels = vi.fn(async () => source.models);
  let models: ModelCatalog = { default: "stock-model", options: [{ id: "stock-model", label: "Stock" }] };
  const source = { instanceId: "fixture", driverKind: kind, enabled: true,
    get models() { return models; },
    snapshot: vi.fn(), startAuthentication: vi.fn(), signOut: vi.fn(), generateText, generateMemoryText: generateText, refreshModels, dispose: vi.fn(async () => {}),
    adapter: { provider: kind, capabilities: { sessionModelSwitch: "in-session" }, sendTurn, prestart: { start: vi.fn() } },
  } as unknown as ProviderInstance;
  const input = { instanceId: "fixture", config: { cli: "fixture-cli" }, enabled: true, environment, nativeConfig: true } as DriverCreateInput<{ cli: string }>;
  const driver = { driverKind: kind, metadata: { nativeConfig: true, access: "subscription", ...(kind === "cursorAgent" ? { cliVersion: CURSOR_CLI_VERSION } : {}) },
    decodeConfig: (raw: unknown) => raw, create: vi.fn(async () => source) } as unknown as AnyProviderDriver;
  return { source, input, driver, live: withNativeCli(source, input, driver), sendTurn, generateText, refreshModels, setModels: (next: ModelCatalog) => { models = next; } };
}

describe("Grok Build native routing", () => {
  it.each(["2.0.1", "Grok Build 2.1.0"])("uses Grok protocol and configuration for %s while retaining the connection ID", async (version) => {
    mkdirSync(join(home, ".grok"));mkdirSync(join(home, ".cursor"));
    const grokConfig = 'model="unified-default"', cursorConfig = '{"model":"legacy-default"}';
    writeFileSync(join(home, ".grok/config.toml"), grokConfig);writeFileSync(join(home, ".cursor/cli-config.json"), cursorConfig);
    const cursor = fixture("cursorAgent"), grok = fixture("grokAgent");
    probe.mockResolvedValueOnce({ version }).mockResolvedValueOnce({ version });
    const lookup = vi.fn((kind: string) => kind === "grokAgent" ? grok.driver : undefined);
    const instance = await createNativeCliInstance(cursor.input, cursor.driver, lookup);
    expect(instance.driverKind).toBe("cursorAgent");expect(instance.instanceId).toBe("fixture");
    expect(instance.adapter.provider).toBe("grokAgent");expect(cursor.driver.create).not.toHaveBeenCalled();
    expect(await instance.snapshot()).toMatchObject({ state: "available", version });
    expect(instance.nativeConfig?.()).toMatchObject({ directory: join(home, ".grok"), defaultModel: "unified-default" });
    expect(probe.mock.calls[0]![0]).not.toHaveProperty("SNAPSHOT_PROBE_SECRET");
    await instance.adapter.sendTurn({ threadId: "continuing", text: "fixture", model: CLI_DEFAULT_MODEL, resumeCursor: "saved-session", approvalMode: "ask" });
    expect(grok.sendTurn).toHaveBeenCalledWith(expect.objectContaining({ model: "unified-default", resumeCursor: "saved-session", approvalMode: "ask" }));
    grok.refreshModels.mockImplementation(async () => { grok.setModels({ default: "remote", options: [{ id: "remote", label: "Remote", source: "cli" }] });return grok.source.models; });
    await instance.refreshModels!();
    expect(instance.models.options.map((model) => model.id)).toEqual([CLI_DEFAULT_MODEL, "unified-default", "remote"]);
    expect(cursor.refreshModels).not.toHaveBeenCalled();
    expect(readFileSync(join(home, ".grok/config.toml"), "utf8")).toBe(grokConfig);
    expect(readFileSync(join(home, ".cursor/cli-config.json"), "utf8")).toBe(cursorConfig);
    await instance.dispose();expect(grok.source.dispose).toHaveBeenCalledOnce();
  });

  it.each(["2026.12.01-2cce722", "2026.1.2"])("keeps legacy Cursor %s on its own protocol and configuration", async (version) => {
    mkdirSync(join(home, ".cursor"));writeFileSync(join(home, ".cursor/cli-config.json"), '{"model":"legacy-default"}');
    const cursor = fixture("cursorAgent"), lookup = vi.fn();
    probe.mockResolvedValueOnce({ version });
    const instance = await createNativeCliInstance(cursor.input, cursor.driver, lookup);
    expect(instance.adapter.provider).toBe("cursorAgent");expect(lookup).not.toHaveBeenCalled();
    expect(instance.nativeConfig?.()).toMatchObject({ directory: join(home, ".cursor"), defaultModel: "legacy-default" });
  });

  it("does not reinterpret a different program as Grok Build", async () => {
    const cursor = fixture("cursorAgent"), lookup = vi.fn();
    probe.mockResolvedValueOnce({ version: "curl 8.1.0" }).mockResolvedValueOnce({ version: "curl 8.1.0" });
    const instance = await createNativeCliInstance(cursor.input, cursor.driver, lookup);
    expect(lookup).not.toHaveBeenCalled();
    expect(await instance.snapshot()).toMatchObject({ state: "unavailable", notEngineCli: true });
  });
});

describe("native CLI provider boundary", () => {
  it("does not probe or read models through a different source when no matching program exists", async () => {
    const f = fixture();f.input.config.cli = "";
    expect(await f.live.snapshot()).toMatchObject({ state: "unavailable" });
    await expect(f.live.refreshModels!()).rejects.toThrow("was not found");
    expect(probe).not.toHaveBeenCalled();
    expect(f.refreshModels).not.toHaveBeenCalled();
  });
  it("checks only version and safe metadata until a person requests work", async () => {
    mkdirSync(join(home, ".codex"));writeFileSync(join(home, ".codex/config.toml"), 'model="company-model"');
    const f = fixture();
    expect(f.refreshModels).not.toHaveBeenCalled();
    expect(f.live.adapter.prestart).toBeUndefined();
    expect(f.live.startAuthentication).toBeUndefined();
    expect(f.live.signOut).toBeUndefined();
    expect(await f.live.snapshot()).toEqual({ state: "available", version: "fixture 1.2.3" });
    expect(probe).toHaveBeenCalledOnce();
    expect(probe.mock.calls[0]![0]).not.toHaveProperty("SNAPSHOT_PROBE_SECRET");
    expect(f.sendTurn).not.toHaveBeenCalled();
    expect(f.live.models.default).toBe(CLI_DEFAULT_MODEL);
    expect(f.live.models.options[0]?.id).toBe(CLI_DEFAULT_MODEL);
    expect(f.live.models.options.map((model) => model.id)).toEqual([CLI_DEFAULT_MODEL, "company-model"]);
    expect(f.live.models.referenceOptions).toBeUndefined();
  });

  it("offers CLI results and configured models without the bundled candidates, and invalidates another provider's list", async () => {
    mkdirSync(join(home, ".codex"));
    const path = join(home, ".codex/config.toml");
    writeFileSync(path, 'model="current"\nmodel_provider="company"');
    const f = fixture();
    f.refreshModels.mockImplementation(async () => {
      f.setModels({ default: "current", options: [
        { id: "stock-model", label: "Bundled candidate" },
        { id: "company::current", label: "CLI current", source: "cli" },
        { id: "company::extra", label: "CLI extra", source: "cli", effortLevels: ["high"] },
      ] });
      return f.source.models;
    });
    await f.live.refreshModels!();
    expect(f.live.modelsUnconfirmed).toBe(false);
    expect(f.live.models.options.map((model) => model.id)).toEqual([CLI_DEFAULT_MODEL, "company::current", "company::extra"]);
    expect(f.live.models.options[2]).toMatchObject({ label: "CLI extra", effortLevels: ["high"] });
    f.refreshModels.mockRejectedValueOnce(new Error("fixture offline"));
    await expect(f.live.refreshModels!()).rejects.toThrow("fixture offline");
    expect(f.live.models.options).toHaveLength(3);
    writeFileSync(path, 'model="current"\nmodel_provider="company"\n[model_providers.company]\nbase_url="http://replacement.invalid"');
    expect(f.live.models.options.map((model) => model.id)).toEqual([CLI_DEFAULT_MODEL, "company::current"]);
    writeFileSync(path, 'model="replacement"\nmodel_provider="new-provider"');
    expect(f.live.models.options.map((model) => model.id)).toEqual([CLI_DEFAULT_MODEL, "new-provider::replacement"]);
    expect(f.live.modelsUnconfirmed).toBe(true);
  });

  it("counts Claude's resolved models once while Follow CLI still passes its native alias", async () => {
    mkdirSync(join(home, ".claude"));
    const path = join(home, ".claude/settings.json");
    const contents = JSON.stringify({ model: "sonnet", env: { ANTHROPIC_BASE_URL: "https://fixture.invalid", ANTHROPIC_DEFAULT_OPUS_MODEL: "GLM-5.3", ANTHROPIC_DEFAULT_SONNET_MODEL: "GLM-5.3-Flash", ANTHROPIC_DEFAULT_HAIKU_MODEL: "GLM-5.3-Flash", ANTHROPIC_AUTH_TOKEN: "fixture-secret" } });
    writeFileSync(path, contents);
    const f = fixture("claudeAgent");
    f.refreshModels.mockImplementation(async () => {
      f.setModels({ default: "claude-fable", options: [{ id: "claude-fable", label: "Bundled" }, { id: "sonnet", label: "sonnet", source: "config" }] });
      return f.source.models;
    });
    for (const refreshed of [false, true]) {
      if (refreshed) await f.live.refreshModels!();
      expect(f.live.models.options.map((model) => model.id)).toEqual([CLI_DEFAULT_MODEL, "GLM-5.3", "GLM-5.3-Flash"]);
      const references = f.live.models.referenceOptions!;
      expect(references).toHaveLength(10);
      expect(references.some((model) => model.id === "claude-sonnet-5")).toBe(true);
      expect(references.every((model) => Object.keys(model).sort().join(",") === "id,label")).toBe(true);
      expect(references.every((model) => !f.live.models.options.some((option) => option.id === model.id))).toBe(true);
    }
    expect(f.live.nativeConfig?.()).toMatchObject({ defaultModel: "sonnet", resolvedDefaultModel: "GLM-5.3-Flash" });
    await f.live.adapter.sendTurn({ threadId: "bot", text: "fixture", model: CLI_DEFAULT_MODEL });
    expect(f.sendTurn.mock.lastCall?.[0].model).toBe("sonnet");
    expect(readFileSync(path, "utf8")).toBe(contents);
  });

  it("removes configured and CLI-discovered models from the read-only reference catalog", async () => {
    mkdirSync(join(home, ".claude"));
    const path = join(home, ".claude/settings.json");
    writeFileSync(path, JSON.stringify({ model: "claude-sonnet-5" }));
    const f = fixture("claudeAgent");
    expect(f.live.models.referenceOptions?.some((model) => model.id === "claude-sonnet-5")).toBe(false);
    expect(f.live.models.referenceOptions).toHaveLength(9);
    f.refreshModels.mockImplementation(async () => {
      f.setModels({ default: "claude-sonnet-5", options: [{ id: "claude-opus-5", label: "Discovered Opus", source: "cli" }] });
      return f.source.models;
    });
    await f.live.refreshModels!();
    expect(f.live.models.options.map((model) => model.id)).toEqual([CLI_DEFAULT_MODEL, "claude-sonnet-5", "claude-opus-5"]);
    expect(f.live.models.referenceOptions).toHaveLength(8);
    expect(f.live.models.referenceOptions?.some((model) => model.id === "claude-opus-5")).toBe(false);
    writeFileSync(path, JSON.stringify({ model: "replacement-model" }));
    expect(f.live.models.options.map((model) => model.id)).toEqual([CLI_DEFAULT_MODEL, "replacement-model"]);
    expect(f.live.models.referenceOptions).toHaveLength(10);
  });

  it("does not attach an in-flight read to a connection edited while it was running", async () => {
    mkdirSync(join(home, ".codex"));
    const path = join(home, ".codex/config.toml");
    writeFileSync(path, 'model="old"');
    const f = fixture();
    f.refreshModels.mockImplementation(async () => {
      writeFileSync(path, 'model="new"');
      f.setModels({ default: "old", options: [{ id: "old", label: "Old", source: "cli" }] });
      return f.source.models;
    });
    await f.live.refreshModels!();
    expect(f.live.models.options.map((model) => model.id)).toEqual([CLI_DEFAULT_MODEL, "new"]);
  });

  it("keeps the original adapter and background calls when outer registry decorators replace instance methods", async () => {
    mkdirSync(join(home, ".codex"));writeFileSync(join(home, ".codex/config.toml"), 'model="company-model"');
    const f = fixture();
    Reflect.set(f.source, "adapter", f.live.adapter);
    Reflect.set(f.source, "generateText", f.live.generateText);
    Reflect.set(f.source, "generateMemoryText", f.live.generateMemoryText);
    await f.live.adapter.sendTurn({ threadId: "bot", text: "fixture", model: CLI_DEFAULT_MODEL });
    await f.live.generateText!("fixture");
    await f.live.generateMemoryText!("fixture");
    expect(f.sendTurn).toHaveBeenCalledOnce();
    expect(f.sendTurn.mock.lastCall?.[0].model).toBe("company-model");
    expect(f.generateText).toHaveBeenCalledTimes(2);
  });

  it("follows native company provider again after a Bot-only model override", async () => {
    mkdirSync(join(home, ".codex"));
    const path = join(home, ".codex/config.toml"), config = 'model="company-default"\nmodel_provider="company"';
    writeFileSync(path, config);
    const f = fixture();
    for (const model of [CLI_DEFAULT_MODEL, "other-model", CLI_DEFAULT_MODEL]) await f.live.adapter.sendTurn({ threadId: "bot-a", text: "fixture", model, variant: "old-variant" });
    expect(f.sendTurn.mock.calls.map(([turn]) => turn.model)).toEqual(["company::company-default", "company::other-model", "company::company-default"]);
    expect(f.sendTurn.mock.calls[0]![0].variant).toBeUndefined();
    await f.live.generateMemoryText!("fixture");
    expect(f.generateText).toHaveBeenCalledWith("fixture", expect.objectContaining({ model: "company::company-default" }));
    writeFileSync(path, config.replace("company-default", "new-native-default"));
    await f.live.adapter.sendTurn({ threadId: "bot-b", text: "fixture", model: CLI_DEFAULT_MODEL });
    expect(f.sendTurn.mock.lastCall?.[0].model).toBe("company::new-native-default");
    expect(readFileSync(path, "utf8")).toBe(config.replace("company-default", "new-native-default"));
  });

  it("retains outer adapter gates while translating the model once", async () => {
    mkdirSync(join(home, ".codex"));writeFileSync(join(home, ".codex/config.toml"), 'model="company-model"');
    const f = fixture(), original = f.live.adapter;
    const outer = vi.fn((turn: SendTurnInput) => original.sendTurn(turn));
    Reflect.set(f.live, "adapter", { ...original, sendTurn: outer });
    await f.live.adapter.sendTurn({ threadId: "bot", text: "fixture", model: CLI_DEFAULT_MODEL });
    expect(outer).toHaveBeenCalledOnce();
    expect(outer.mock.lastCall?.[0].model).toBe(CLI_DEFAULT_MODEL);
    expect(f.sendTurn).toHaveBeenCalledOnce();
    expect(f.sendTurn.mock.lastCall?.[0].model).toBe("company-model");
  });

  it("allows native defaults when no model is configured and never claims authenticated", async () => {
    mkdirSync(join(home, ".claude"));writeFileSync(join(home, ".claude/.credentials.json"), '{"token":"fixture-secret"}');
    const f = fixture("claudeAgent");
    await f.live.adapter.sendTurn({ threadId: "bot-a", text: "fixture", model: CLI_DEFAULT_MODEL });
    expect(f.sendTurn.mock.lastCall?.[0].model).toBeUndefined();
    expect(await f.live.snapshot()).not.toHaveProperty("authenticated");
    expect(JSON.stringify(f.live.nativeConfig?.())).not.toContain("fixture-secret");
    const cached = vi.fn(async () => ({ state: "unavailable" as const, reason: "cached" }));
    f.live.snapshot = cached;
    expect(await f.live.snapshot()).toEqual({ state: "unavailable", reason: "cached" });
  });
});
