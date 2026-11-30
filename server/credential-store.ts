import { isAbsolute, join, relative, resolve } from "node:path";

import { PI_AGENT_DRIVER } from "../shared/pi-agent.ts";
import { writeFileAtomic } from "./atomic.ts";
import { listConfigBackups, readConfigFile } from "./config-backup.ts";
import { credentialId, credentialRef, mcpCredentialTarget, modelCredentialTarget, sameCredentialScope, type CredentialScope } from "./credential-scope.ts";
import { defaultDataDir } from "./data-dir.ts";
import { VaultStore } from "./vault-store.ts";
import type { InstanceConfig } from "./contracts.ts";
import { PROVIDER_CREDENTIALS, providerCredentialScope, instanceCredentialTarget, instanceSecretField } from "./provider-credentials.ts";
import { holdsVaultPointer } from "./vault/mcp-keys.ts";
import { normalizeRuntimeEnvironment } from "../shared/runtime-identity.cjs";

const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const stores = new Map<string, CredentialStore>();

export class CredentialStore {
  readonly vault: VaultStore;
  constructor(vault: VaultStore) { this.vault = vault; }

  save(value: string, scope: CredentialScope, mutable = false, redactions: string[] = []): string {
    const bearer = /^Bearer\s+(\S+)$/iu.exec(value)?.[1];
    return credentialRef(this.vault.saveCredential(scope, value, [...redactions, ...(bearer ? [bearer] : [])], mutable));
  }

  read(value: string, scope: CredentialScope): string {
    const id = credentialId(value);
    if (!id && !value.startsWith("credential:")) return value;
    const saved = id ? this.vault.credential(id) : null;
    if (!saved || !sameCredentialScope(saved, scope)) throw new Error("This connection's saved credential is missing or belongs to another destination. Reconnect it in Settings.");
    return saved.value;
  }

  forget(kind: CredentialScope["kind"], owner: string, field?: string): void {
    this.vault.forgetCredentials(kind, owner, field);
  }

  protectMcpServers(servers: Record<string, unknown>): Record<string, unknown> {
    let next = servers;
    for (const [name, raw] of Object.entries(servers)) {
      const entry = object(raw);
      if (!entry) continue;
      let target: string;
      try {
        if (typeof entry.url !== "string" && typeof entry.command !== "string") continue;
        target = mcpCredentialTarget(entry);
      } catch { continue; }
      const protect = (value: unknown, field: string) => typeof value === "string" && value && !holdsVaultPointer(value)
        ? this.save(value, { kind: "mcp", owner: name, target, field }) : value;
      const fields: Record<string, unknown> = {};
      for (const section of ["headers", "env"] as const) {
        const values = object(entry[section]);
        if (values) fields[section] = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, protect(value, `${section}:${section === "headers" ? key.toLowerCase() : key}`)]));
      }
      const oauth = object(entry.oauth);
      if (oauth?.clientSecret) fields.oauth = { ...oauth, clientSecret: protect(oauth.clientSecret, "oauth:clientSecret") };
      const protectedEntry = { ...entry, ...fields };
      if (JSON.stringify(protectedEntry) !== JSON.stringify(entry)) next = { ...next, [name]: protectedEntry };
    }
    return next;
  }

  protectConfig<T extends Record<string, unknown>>(config: T): T {
    const fields: Record<string, unknown> = {};
    for (const { section, field } of PROVIDER_CREDENTIALS) {
      const entry = object(fields[section] ?? config[section]);
      const value = entry?.[field];
      if (entry && typeof value === "string" && value && !value.startsWith("credential:")) fields[section] = { ...entry, [field]: this.save(value, providerCredentialScope(section, field, entry)) };
    }
    const opencode = object(fields.opencodeGo ?? config.opencodeGo), providerKeys = object(opencode?.providerKeys);
    if (opencode && providerKeys) {
      const keys = Object.fromEntries(Object.entries(providerKeys).map(([name, value]) => [name, typeof value === "string" && value && !value.startsWith("credential:")
        ? this.save(value, providerCredentialScope("opencodeGo", `providerKeys/${name}`, opencode)) : value]));
      if (JSON.stringify(keys) !== JSON.stringify(providerKeys)) fields.opencodeGo = { ...opencode, providerKeys: keys };
    }
    const servers = object(config.mcpServers);
    if (servers) {
      const protectedServers = this.protectMcpServers(servers);
      if (protectedServers !== servers) fields.mcpServers = protectedServers;
    }
    const instances = object(config.instances);
    let protectedInstances = instances;
    for (const [id, raw] of Object.entries(instances ?? {})) {
      const entry = object(raw), model = object(entry?.config);
      const pi = entry?.driver === PI_AGENT_DRIVER || (entry?.driver === "openai-compat" && (id === "openaiCompat" || id.startsWith("openai-compat-")));
      if (entry && !pi) {
        const target = instanceCredentialTarget(entry);
        const protect = (value: unknown, field: string) => typeof value === "string" && value && !value.startsWith("credential:")
          ? this.save(value, { kind: "instance", owner: id, target, field }) : value;
        const next = { ...entry,
          ...(model ? { config: Object.fromEntries(Object.entries(model).map(([key, value]) => [key, /^(?:key|apiKey|token|secret|clientSecret|password)$/iu.test(key) ? protect(value, `config:${key}`) : value])) } : {}),
          ...(object(entry.environment) ? { environment: Object.fromEntries(Object.entries(object(entry.environment)!).map(([key, value]) => [key, instanceSecretField(key) ? protect(value, `env:${key}`) : value])) } : {}),
        };
        if (JSON.stringify(next) !== JSON.stringify(entry)) protectedInstances = { ...protectedInstances, [id]: next };
      }
      if (!entry || !pi || !model || typeof model.url !== "string" || !model.url) continue;
      let target: string;
      try { target = modelCredentialTarget(model.url); } catch { continue; }
      const protect = (value: unknown, field: string) => typeof value === "string" && value && !credentialId(value)
        ? this.save(value, { kind: "model", owner: id, target, field }) : value;
      const key = protect(model.key, "key");
      let environment = object(entry.environment);
      const envName = typeof model.apiKeyEnv === "string" ? model.apiKeyEnv : "OPENAI_COMPAT_API_KEY";
      if (environment?.[envName]) environment = { ...environment, [envName]: protect(environment[envName], `env:${envName}`) };
      const next = { ...entry, config: { ...model, ...(key === undefined ? {} : { key }) }, ...(environment ? { environment } : {}) };
      if (JSON.stringify(next) !== JSON.stringify(entry)) protectedInstances = { ...protectedInstances, [id]: next };
    }
    if (protectedInstances !== instances) fields.instances = protectedInstances;
    return Object.keys(fields).length ? { ...config, ...fields } : config;
  }

  resolveProviders<T extends object>(config: T): T {
    const fields: Record<string, unknown> = {};
    for (const { section, field } of PROVIDER_CREDENTIALS) {
      const entry = object(fields[section] ?? (config as Record<string, unknown>)[section]);
      const value = entry?.[field];
      if (entry && typeof value === "string" && value.startsWith("credential:")) fields[section] = { ...entry, [field]: this.read(value, providerCredentialScope(section, field, entry)) };
    }
    const opencode = object(fields.opencodeGo ?? (config as Record<string, unknown>).opencodeGo), providerKeys = object(opencode?.providerKeys);
    if (opencode && providerKeys) fields.opencodeGo = { ...opencode, providerKeys: Object.fromEntries(Object.entries(providerKeys).map(([name, value]) => [name,
      typeof value === "string" ? this.read(value, providerCredentialScope("opencodeGo", `providerKeys/${name}`, opencode)) : value])) };
    return { ...config, ...fields };
  }

  resolveInstance(id: string, entry: InstanceConfig): InstanceConfig {
    const target = instanceCredentialTarget(entry as unknown as Record<string, unknown>);
    const resolve = (value: unknown, field: string) => typeof value === "string" && value.startsWith("credential:") ? this.read(value, { kind: "instance", owner: id, target, field }) : value;
    return { ...entry, ...Object.fromEntries((["config", "environment"] as const).flatMap(section => {
      const values = object(entry[section]);
      if (!values) return [];
      const resolved = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, resolve(value, `${section === "environment" ? "env" : "config"}:${name}`)]));
      return [[section, section === "environment" ? normalizeRuntimeEnvironment(resolved) : resolved]];
    })) };
  }

  migrateConfig(dataDir: string): void {
    const legacyProviders = process.env.AI_BOT_DESKTOP_PARENT === "1" && !this.vault.providerCredentialsReady();
    for (const file of [join(dataDir, "config.json"), ...listConfigBackups(dataDir).map((copy) => copy.path)]) {
      let read = readConfigFile(file);
      if (file === join(dataDir, "config.json") && process.env.AI_BOT_DESKTOP_PARENT === "1" && (read.state === "ok" || read.state === "missing")) {
        const config = read.state === "ok" ? read.value : {};
        let next: Record<string, unknown> = config;
        for (const { section, field, env } of PROVIDER_CREDENTIALS) {
          const value = process.env[env], entry = object(next[section]);
          if (value && (!entry || !Object.hasOwn(entry, field) || legacyProviders && !entry[field])) next = { ...next, [section]: { ...entry, [field]: value } };
        }
        if (next !== config) {
          writeFileAtomic(file, JSON.stringify(this.protectConfig(next), null, 2), { mode: 0o600 });
          read = readConfigFile(file);
        }
      }
      if (read.state === "missing") continue;
      if (read.state !== "ok") { console.warn(`Credential migration: ${file} was left unchanged because it could not be read.`); continue; }
      const protectedConfig = this.protectConfig(read.value);
      if (protectedConfig !== read.value) writeFileAtomic(file, JSON.stringify(protectedConfig, null, 2), { mode: 0o600 });
    }
  }
}

export function workspaceCredentials(dataDir = defaultDataDir()): CredentialStore {
  const key = process.platform === "win32" ? resolve(dataDir).toLowerCase() : resolve(dataDir);
  let store = stores.get(key);
  if (!store) { store = new CredentialStore(new VaultStore({ dataDir })); stores.set(key, store); }
  return store;
}

export function oauthCredentialScope(file: string, dataDir = defaultDataDir()): CredentialScope {
  const path = relative(resolve(dataDir), resolve(file));
  const local = path && !isAbsolute(path) && path !== ".." && !path.startsWith("../") && !path.startsWith("..\\");
  const owner = local ? `workspace:${path.replace(/\\/gu, "/")}` : resolve(file);
  return { kind: "mcp-oauth", owner: process.platform === "win32" ? owner.toLowerCase() : owner, target: "", field: "state" };
}
