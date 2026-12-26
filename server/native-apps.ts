import { isNativeConnection, NATIVE_APPS, nativeCliInstallationSource, type NativeAppDefinition } from "../shared/native-cli.ts";
import type { InstanceConfigMap } from "./contracts.ts";
import { findCliCandidates } from "./env-path.ts";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { isPublicConnectorId } from "../shared/connector-packages.ts";
import { hasAdapter, runAdapter } from "./connector-packages/adapter.ts";
import { localConnectorAllows } from "./desktop-apps/connector.ts";

export function nativeAppVersion(driver: string, cli: string, banner: string): string {
  const source = nativeCliInstallationSource(driver, cli);
  const app = NATIVE_APPS.find(item => item.driverKind === driver && item.source === source);
  const id = app?.instanceId === "cursor" ? "grok" : app?.instanceId;
  if (!id || !isPublicConnectorId(id) || !hasAdapter(id) || !localConnectorAllows(id, "discover")) return banner;
  const tokens = banner.slice(0, 512).match(/\b(?:claude|code|codex|cli|grok|build|cursor|agent|dsh|deepseek|hermes|pi|traecli|trae|qoderclicn|qodercn|qoder|cn|cbc|codebuddy|workbuddy|version|v?\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?)\b/gi) ?? [];
  const version = runAdapter(id, "cliVersion", { tokens: tokens.map(token => /^qoderclicn$/i.test(token) ? "qodercn" : token) });
  if (version === null) return banner;
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(version)
    || !tokens.some(value => value.replace(/^v/i, "") === version)) throw new Error("Invalid CLI version mapping");
  return version;
}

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
