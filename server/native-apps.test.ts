import { beforeEach, describe, expect, it, vi } from "vitest";
import { nativeApp } from "../shared/native-cli.ts";
import { instanceConfigs, persistableInstanceConfigs, type AppConfig } from "./config.ts";
import { nativeAppPrograms, splitNativeAppSources } from "./native-apps.ts";
import type { InstanceConfigMap } from "./contracts.ts";
import { ProviderRegistry } from "./harness/registry.ts";
import { makeFakeDriver } from "./testing/fake-driver.ts";

const fixture = vi.hoisted(() => ({ programs: [] as string[] }));
vi.hoisted(() => vi.resetModules());
vi.mock("./env-path.ts", async (original) => ({ ...await original<typeof import("./env-path.ts")>(),
  findCliCandidates: (name: string) => /[/\\]/.test(name) ? [name] : fixture.programs,
}));
const cli = "C:/Tools/codex.cmd", desktop = "C:/Program Files/WindowsApps/OpenAI.Codex_1.0_x64/app/resources/codex.exe";
beforeEach(() => { fixture.programs = [cli, desktop]; });

describe("independent native application sources", () => {
  it("keeps a broken fixed program visible for repair instead of silently replacing the saved path", async () => {
    const fake = makeFakeDriver({ kind: "codex" });Object.assign(fake.driver.metadata, { nativeConfig: true });
    fake.driver.defaultConfig = () => ({ cli: "codex" });
    const configs: InstanceConfigMap = { codex: { driver: "codex", config: { cli: "C:/Tools/old-codex.cmd" }, environment: { CODEX_HOME: "C:/__ai_bot_fixture__/codex" } } };
    const registry = new ProviderRegistry([fake.driver], { configuredApps: () => configs }), repair = vi.fn(async () => {});
    registry.onWrongCli(repair);
    try {
      await registry.load(configs);
      Object.assign(registry.get("codex")!, { snapshot: async () => ({ state: "unavailable", version: "other program", notEngineCli: true }) });
      await registry.describe();
      expect(repair).not.toHaveBeenCalled();
      expect(registry.cliTarget("codex")?.cli).toBe("C:/Tools/old-codex.cmd");
    } finally { await registry.disposeAll(); }
  });
  it("keys cached status by the resolved source program, including a missing CLI source", async () => {
    const fake = makeFakeDriver({ kind: "codex" });Object.assign(fake.driver.metadata, { nativeConfig: true });
    const configs: InstanceConfigMap = { codex: { driver: "codex", environment: { CODEX_HOME: "C:/__ai_bot_fixture__/codex" } },
      "codex-desktop": { driver: "codex", environment: { CODEX_HOME: "C:/__ai_bot_fixture__/codex" } } };
    const registry = new ProviderRegistry([fake.driver], { configuredApps: () => configs });
    try {
      await registry.load(configs);
      expect(registry.cliTarget("codex")?.cli).toBe(cli);
      expect(registry.cliTarget("codex-desktop")?.cli).toBe(desktop);
      fixture.programs = [desktop];await registry.load(configs);
      expect(registry.cliTarget("codex")?.cli).toBeNull();
      expect(registry.cliTarget("codex-desktop")?.cli).toBe(desktop);
    } finally { await registry.disposeAll(); }
  });
  it("restricts automatic and explicit programs to the connection's source", () => {
    expect(nativeAppPrograms(nativeApp("codex")!)).toEqual([cli]);
    expect(nativeAppPrograms(nativeApp("codex-desktop")!)).toEqual([desktop]);
    expect(nativeAppPrograms(nativeApp("codex")!, desktop)).toEqual([]);
    expect(nativeAppPrograms(nativeApp("codex-desktop")!, cli)).toEqual([]);
    fixture.programs = [cli];
    expect(nativeAppPrograms(nativeApp("codex-desktop")!)).toEqual([]);
    fixture.programs = [desktop];
    expect(nativeAppPrograms(nativeApp("codex")!)).toEqual([]);
  });

  it("preserves a legacy Desktop path and connection, without mutating the input or connecting the CLI", () => {
    const original: InstanceConfigMap = { codex: { driver: "codex", cliConnected: true, config: { cli: desktop }, environment: { HTTPS_PROXY: "http://127.0.0.1:8123" } } };
    const before = structuredClone(original), split = splitNativeAppSources(original);
    expect(original).toEqual(before);
    expect(split["codex-desktop"]).toMatchObject({ driver: "codex", cliConnected: true, config: { cli: desktop }, environment: original.codex.environment });
    expect(split.codex).toMatchObject({ cliConnected: false });
    expect(split.codex.config).toBeUndefined();
    expect(splitNativeAppSources(split)).toEqual(split);
  });

  it("keeps a Desktop connection explicitly disconnected after the split", () => {
    const original: InstanceConfigMap = { codex: { driver: "codex", cliConnected: true, config: { cli: desktop } },
      "codex-desktop": { driver: "codex", cliConnected: false } };
    expect(splitNativeAppSources(original)["codex-desktop"].cliConnected).toBe(false);
  });

  it("preserves existing custom instances and the legacy connection when a new source ID is already occupied", () => {
    const original: InstanceConfigMap = { codex: { driver: "codex", cliConnected: true, config: { cli: desktop } },
      "codex-desktop": { driver: "openai-compat", config: { url: "https://fixture.invalid/v1" } } };
    expect(splitNativeAppSources(original)).toEqual(original);
  });

  it.each(["future-config", ["future-config"], 17])("preserves an opaque configuration without rewriting it: %j", (config) => {
    const original: InstanceConfigMap = { codex: { driver: "codex", cliConnected: true, config } };
    expect(splitNativeAppSources(original)).toEqual(original);
  });

  it("moves only an explicitly connected legacy automatic Desktop source", () => {
    fixture.programs = [desktop];
    const entry = { driver: "codex", cliConnected: true };
    expect(splitNativeAppSources({ codex: entry })["codex-desktop"]).toMatchObject(entry);
    expect(splitNativeAppSources({ codex: { driver: "codex" } })["codex-desktop"].cliConnected).toBe(false);
  });

  it("does not switch a migrated automatic CLI connection to Desktop when only Desktop is later found", () => {
    const split = splitNativeAppSources({ codex: { driver: "codex", cliConnected: true } });
    expect(split.codex.cliConnected).toBe(true);
    expect(split["codex-desktop"].cliConnected).toBe(false);
    fixture.programs = [desktop];
    expect(splitNativeAppSources(split)).toEqual(split);
    expect(nativeAppPrograms(nativeApp("codex")!)).toEqual([]);
  });

  it("persists the migrated path and environment instead of restoring the old merged source", () => {
    const cfg = { instances: { codex: { driver: "codex", cliConnected: true, config: { cli: desktop }, environment: { CODEX_HOME: "C:/Fixture/.codex" } } } } as AppConfig;
    for (const result of [instanceConfigs(cfg), persistableInstanceConfigs(cfg)]) {
      expect(result["codex-desktop"]).toMatchObject({ cliConnected: true, config: { cli: desktop }, environment: { CODEX_HOME: "C:/Fixture/.codex" } });
      expect(result.codex).toMatchObject({ cliConnected: false });
      expect(result.codex.config ?? {}).not.toHaveProperty("cli");
    }
    expect(cfg.instances!.codex.config).toEqual({ cli: desktop });
  });
});
