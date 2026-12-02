import { isNativeConnection, NATIVE_APPS, nativeCliInstallationSource, type NativeAppDefinition } from "../shared/native-cli.ts";
import type { InstanceConfigMap } from "./contracts.ts";
import { findCliCandidates } from "./env-path.ts";
import { nativeCliEnvironment } from "./native-cli-environment.ts";

export function nativeAppPrograms(app: NativeAppDefinition, cli?: string, environment: Record<string, string> = {}): string[] {
  return findCliCandidates(cli || app.command, nativeCliEnvironment(environment).PATH)
    .filter((path) => nativeCliInstallationSource(app.driverKind, path) === app.source);
}

export function splitNativeAppSources(configs: InstanceConfigMap): InstanceConfigMap {
  const result = { ...configs };
  for (const desktop of NATIVE_APPS.filter((app) => app.source === "desktop")) {
    const id = desktop.instanceId.replace(/-desktop$/, ""), entry = configs[id];
    if (!entry || entry.driver !== desktop.driverKind || !isNativeConnection(entry.driver, entry.config)) continue;
    if (entry.config !== undefined && entry.config !== null && (typeof entry.config !== "object" || Array.isArray(entry.config))) continue;
    if (configs[desktop.instanceId] && configs[desktop.instanceId].driver !== desktop.driverKind) continue;
    const config = (entry.config ?? {}) as Record<string, unknown>;
    const cli = typeof config.cli === "string" ? config.cli : undefined;
    const split = Object.hasOwn(configs, desktop.instanceId);
    if (!split) result[desktop.instanceId] = { driver: desktop.driverKind, displayName: desktop.name, cliConnected: false };
    const program = cli && cli !== desktop.command ? cli
      : entry.cliConnected && !split ? findCliCandidates(desktop.command, nativeCliEnvironment(entry.environment).PATH)[0] : undefined;
    if (!program || nativeCliInstallationSource(entry.driver, program) !== "desktop") continue;
    if (!split) result[desktop.instanceId] = { ...entry, displayName: desktop.name,
      ...(entry.config ? { config: { ...config } } : {}), ...(entry.environment ? { environment: { ...entry.environment } } : {}),
    };
    const { cli: _cli, ...rest } = config;
    result[id] = { ...entry, cliConnected: false, config: Object.keys(rest).length ? rest : undefined };
  }
  return result;
}
