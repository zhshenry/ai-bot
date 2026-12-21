import { expect, it } from "vitest";
import { nativeApp } from "../../shared/native-cli";
import { nativeTaskDefaults } from "../../shared/native-products";
import type { InstanceInfo } from "@/state/store";
import { nativeProducts } from "./native-products";

function instance(instanceId: string, cliConnected = false, version = "1.0.0"): InstanceInfo {
  return { instanceId, driverKind: nativeApp(instanceId)!.driverKind, cliConnected,
    snapshot: { version }, nativeConfig: { state: "detected" } } as InstanceInfo;
}

it("keeps each product stable with no engine installed", () => {
  expect(nativeProducts([]).map(product => [product.name, product.sources.map(s => s.definition.instanceId)])).toEqual([
    ["Claude Code", ["claude", "claude-desktop"]], ["Codex", ["codex", "codex-desktop"]],
    ["Grok Build", ["grok", "cursor-desktop"]], ["pi CLI", ["pi"]],
    ["DeepSeek Harness", ["deepseek", "deepseek-desktop"]], ["Hermes CLI", ["hermes"]],
    ["TRAE CN", ["trae-cn"]], ["Qoder CN", ["qoder-cn"]], ["WorkBuddy", ["workbuddy-code"]],
  ]);
});

it.each([["claude", "claude-desktop"], ["codex", "codex-desktop"], ["grok", "cursor-desktop"], ["deepseek", "deepseek-desktop"]])(
  "prefers retained %s connections over fresh detection, keeping both sources independent", (cli, desktop) => {
    const choose = (...entries: InstanceInfo[]) => nativeProducts(entries).find(product => product.id === cli)!.preferred;
    const existing = instance(desktop, true, "");
    expect(choose(instance(cli), existing).instance).toBe(existing);
    expect(choose(instance(desktop), instance(cli, false, "")).definition.instanceId).toBe(desktop);
    expect(choose(instance(desktop), instance(cli)).definition.instanceId).toBe(cli);
    expect(choose(instance(desktop, true), instance(cli, true)).definition.instanceId).toBe(cli);
    expect(choose(instance(desktop), { ...instance(cli), driverKind: "piAgent" }).definition.instanceId).toBe(desktop);
    const impostor = instance(cli);
    impostor.snapshot.notEngineCli = true;
    expect(choose(instance(desktop), impostor).definition.instanceId).toBe(desktop);
  },
);

it("recommends the configured product engine without introducing an alias or a disconnected source", () => {
  expect(nativeTaskDefaults(["cursor", "deepseek-desktop", "cursor-desktop", "hermes"])).toEqual(["Grok Build=cursor", "DeepSeek Harness=deepseek-desktop"]);
  expect(nativeTaskDefaults(["cursor-desktop", "grok", "deepseek", "cursor"])).toEqual(["Grok Build=grok", "DeepSeek Harness=deepseek"]);
  expect(nativeTaskDefaults([])).toEqual([]);
});

it("retains a connected legacy Cursor executable under Grok CLI only", () => {
  const legacy = instance("cursor", true);
  const product = nativeProducts([instance("grok"), legacy, instance("cursor-desktop")]).find(p => p.id === "grok")!;
  expect(product.preferred.instance).toBe(legacy);
  expect(product.preferred.definition.instanceId).toBe("grok");
  expect(product.sources[1].instance?.instanceId).toBe("cursor-desktop");
});
