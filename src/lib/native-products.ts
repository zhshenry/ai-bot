import { DESKTOP_APPS } from "../../shared/desktop-apps";
import { NATIVE_APPS } from "../../shared/native-cli";
import type { InstanceInfo } from "@/state/store";
import { NATIVE_PRODUCT_PAIRS } from "../../shared/native-products";
import { grokCliSources, preferredGrokCli } from "./grok-cli-app";

const products = NATIVE_APPS.filter(app => app.source === "cli" && app.instanceId !== "cursor").map(cli => {
  const pair = NATIVE_PRODUCT_PAIRS.find(item => item.cli === cli.instanceId);
  const desktop = NATIVE_APPS.find(app => app.instanceId === pair?.desktop);
  return { external: DESKTOP_APPS.find(app => app.id === pair?.desktop), id: cli.instanceId, name: pair?.name ?? (cli.instanceId === "workbuddy-code" ? "WorkBuddy Code" : cli.name), definitions: desktop ? [cli, desktop] : [cli] };
});

export function nativeProducts(instances: readonly InstanceInfo[]) {
  return products.map(({ id, name, definitions, external }) => {
    const sources = definitions.map(definition => {
      const legacy = definition.instanceId === "grok" ? grokCliSources(instances) : undefined;
      const instance = legacy ? preferredGrokCli(legacy)
        : instances.find(entry => entry.instanceId === definition.instanceId && entry.driverKind === definition.driverKind);
      return { definition, instance, legacy, detected: !!instance?.snapshot.version && !instance.snapshot.notEngineCli };
    });
    const preferred = sources.find(source => source.instance?.cliConnected)
      ?? sources.find(source => source.detected && source.instance?.nativeConfig?.state === "detected")
      ?? sources.find(source => source.detected) ?? sources[0];
    return { id, name, sources, preferred, external };
  });
}
