import type { InstanceInfo } from "@/state/store";

export function grokCliSources(instances: readonly InstanceInfo[]): InstanceInfo[] {
  return ["grok", "cursor"].flatMap(id => instances.filter(instance => instance.instanceId === id
    && instance.driverKind === (id === "grok" ? "grokAgent" : "cursorAgent")));
}

export function preferredGrokCli(sources: readonly InstanceInfo[], selected?: string): InstanceInfo | undefined {
  return sources.find(instance => instance.instanceId === selected)
    ?? sources.find(instance => instance.cliConnected === true)
    ?? sources.find(instance => instance.snapshot.version && !instance.snapshot.notEngineCli)
    ?? sources[0];
}
