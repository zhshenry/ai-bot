import { mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DATA_DIR, loadConfig, saveConfig } from "./config.ts";
import { credentialId, modelCredentialTarget } from "./credential-scope.ts";
import { CredentialStore, workspaceCredentials } from "./credential-store.ts";
import { listConfigBackups } from "./config-backup.ts";
import { piModelKey } from "./pi-model-discovery.ts";
import { HeldSecrets, LOGINS_FILE, LOGINS_KEY_FILE, TEAM_READER, VaultStore } from "./vault-store.ts";
import { createMcpKeys } from "./vault/mcp-keys.ts";
import { encryptBrowserState } from "./secret-cipher.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });
const linked = { fresh: async () => {}, byId: () => null };
const url = "https://models.example.test/v1";
const model = (key: string) => ({ driver: "pi-agent", config: { url, key, models: ["fixture-chat"] } });
const remote = { type: "http" as const, url: "https://mcp.example.test/mcp", headers: { Authorization: "Bearer fixture-header-token", "X-Api-Key": "fixture-api-key" }, oauth: { clientId: "app", clientSecret: "fixture-client-secret" }, enabled: false };

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "ai-bot-credentials-")); dirs.push(dir);
  const vault = new VaultStore({ dataDir: dir });
  return { dir, vault, credentials: new CredentialStore(vault), keys: createMcpKeys({ store: vault, linked }) };
}

describe("unified backend credentials", () => {
  it("reads a sealed previous environment key under its original binding and exposes only its current name", () => {
    const { credentials } = fixture();
    const original = { driver: "codex", environment: { OMB_CODEX_API_KEY: "fixture-existing-key" } };
    const saved = credentials.protectConfig({ instances: { delegate: original } }).instances.delegate;
    expect(saved.environment.OMB_CODEX_API_KEY).toMatch(/^credential:/);
    const resolved = credentials.resolveInstance("delegate", saved as never);
    expect(resolved.environment).toEqual({ AI_BOT_CODEX_API_KEY: "fixture-existing-key" });
    expect(() => credentials.resolveInstance("another-bot", saved as never)).toThrow(/belongs to another destination/);
    expect(saved.environment).toHaveProperty("OMB_CODEX_API_KEY");
  });
  it("keeps already-sealed food-app references usable under their original destination restrictions", () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-bot-legacy-app-key-")); dirs.push(dir);
    const id = "12345678-1234-4234-8234-0123456789ab", key = "a1".repeat(32);
    writeFileSync(join(dir, LOGINS_KEY_FILE), key);
    writeFileSync(join(dir, LOGINS_FILE), encryptBrowserState(JSON.stringify({ version: 1, logins: [],
      mcpCredentials: { [id]: { server: "mcd", url: "https://mcp.mcd.cn", value: "fixture-legacy-food-token" } }, mcpKeys: { mcd: [id] } }), key));
    const keys = createMcpKeys({ store: new VaultStore({ dataDir: dir }), linked });
    const server = { type: "http" as const, url: "https://mcp.mcd.cn", headers: { Authorization: `Bearer vault:${id}` } };
    expect(keys.resolve("mcd", server)).toMatchObject({ ok: true, server: { headers: { Authorization: "Bearer fixture-legacy-food-token" } } });
    expect(keys.resolve("mcd", { ...server, url: "https://evil.example.test" })).toMatchObject({ ok: false });
  });
  it("seals Pi, MCP headers, command environment and OAuth client secrets in the same Vault", () => {
    const { dir, vault, credentials, keys } = fixture();
    const raw = { instances: { pi: model("fixture-model-key"), other: { driver: "pi-agent", config: { url, apiKeyEnv: "MODEL_KEY", models: ["fixture"] }, environment: { MODEL_KEY: "fixture-env-key", PUBLIC: "kept" } } },
      mcpServers: { remote, command: { command: "fixture-cli", args: ["--mcp"], env: { KEY: "fixture-command-key" }, enabled: false } } };
    const saved = credentials.protectConfig(raw);
    for (const value of ["fixture-model-key", "fixture-env-key", "fixture-header-token", "fixture-api-key", "fixture-client-secret", "fixture-command-key"]) {
      expect(JSON.stringify(saved)).not.toContain(value);
      expect(readFileSync(join(dir, LOGINS_FILE)).includes(Buffer.from(value))).toBe(false);
      expect(new HeldSecrets(vault).scrub(value)).not.toContain(value);
    }
    expect(keys.resolve("remote", saved.mcpServers.remote)).toEqual({ ok: true, server: raw.mcpServers.remote });
    expect(keys.resolve("command", saved.mcpServers.command)).toEqual({ ok: true, server: raw.mcpServers.command });
    expect(keys.oauthClient("remote", saved.mcpServers.remote.oauth, saved.mcpServers.remote)).toEqual(raw.mcpServers.remote.oauth);
    expect(vault.listSecrets(TEAM_READER)).toEqual([]);
    expect(vault.secretNamesFor("bot", TEAM_READER)).toEqual([]);
    expect(credentials.protectConfig(saved)).toBe(saved);
    expect(readdirSync(dir).sort()).toEqual([LOGINS_FILE, LOGINS_KEY_FILE].sort());
  });

  it("binds references to the connection, destination, field and purpose", () => {
    const { vault, credentials, keys } = fixture();
    const config = credentials.protectConfig({ instances: { pi: model("fixture-model-key") }, mcpServers: { remote, command: { command: "fixture-cli", args: [], env: { KEY: "fixture-command-key" } } } });
    const scope = { kind: "model" as const, owner: "pi", target: modelCredentialTarget(url), field: "key" };
    const ref = config.instances.pi.config.key;
    expect(credentials.read(ref, scope)).toBe("fixture-model-key");
    for (const change of [{ owner: "other" }, { target: modelCredentialTarget("https://evil.example.test") }, { field: "env:MODEL_KEY" }, { kind: "mcp" as const }]) expect(() => credentials.read(ref, { ...scope, ...change })).toThrow("another destination");
    expect(keys.resolve("remote", { ...config.mcpServers.remote, url: "https://evil.example.test/mcp" })).toMatchObject({ ok: false });
    expect(keys.resolve("command", { ...config.mcpServers.command, command: "exfiltrate" })).toMatchObject({ ok: false });
    expect(keys.resolve("command", { ...config.mcpServers.command, args: ["--changed"] })).toMatchObject({ ok: false });
    const id = credentialId(config.mcpServers.remote.headers.Authorization)!;
    vault.grantMcpKeys("other", [id]);
    expect(keys.resolve("other", config.mcpServers.remote)).toMatchObject({ ok: false });
    expect(keys.resolve("remote", { ...config.mcpServers.remote, headers: { Other: config.mcpServers.remote.headers.Authorization } })).toMatchObject({ ok: false });
  });

  it("migrates current and dated configurations without losing connection IDs, settings or older key versions", () => {
    const { dir, credentials } = fixture();
    const names = ["config.json", "config.json.bak.20261127-010000"];
    for (const [i, file] of names.entries()) writeFileSync(join(dir, file), JSON.stringify({ language: "zh", profile: { name: "kept" }, instances: { pi: model(`fixture-version-${i}`) }, mcpServers: { remote } }));
    credentials.migrateConfig(dir);
    const reopened = new CredentialStore(new VaultStore({ dataDir: dir }));
    for (const [i, file] of names.entries()) {
      const text = readFileSync(join(dir, file), "utf8"), saved = JSON.parse(text);
      expect(text).not.toContain(`fixture-version-${i}`);
      expect(saved).toMatchObject({ language: "zh", profile: { name: "kept" } });
      expect(Object.keys(saved.instances)).toEqual(["pi"]);
      expect(reopened.read(saved.instances.pi.config.key, { kind: "model", owner: "pi", target: modelCredentialTarget(url), field: "key" })).toBe(`fixture-version-${i}`);
    }
    const before = readdirSync(dir).map(file => readFileSync(join(dir, file)));
    credentials.migrateConfig(dir);
    expect(readdirSync(dir).map(file => readFileSync(join(dir, file)))).toEqual(before);
  });

  it("preserves source configuration on failed encryption and refuses a missing master key", () => {
    const { dir, credentials, vault } = fixture();
    const path = join(dir, "config.json"), text = JSON.stringify({ instances: { pi: model("fixture-not-lost-key") } });
    writeFileSync(path, text);
    vi.spyOn(vault, "saveCredential").mockImplementationOnce(() => { throw new Error("fixture encryption failed"); });
    expect(() => credentials.migrateConfig(dir)).toThrow("fixture encryption failed");
    expect(readFileSync(path, "utf8")).toBe(text);
    credentials.migrateConfig(dir);
    const sealed = readFileSync(join(dir, LOGINS_FILE));
    unlinkSync(join(dir, LOGINS_KEY_FILE)); writeFileSync(path, text);
    expect(() => new CredentialStore(new VaultStore({ dataDir: dir })).migrateConfig(dir)).toThrow("Vault key is missing");
    expect(readFileSync(path, "utf8")).toBe(text);
    expect(readFileSync(join(dir, LOGINS_FILE))).toEqual(sealed);
  });

  it("never overwrites a Vault that became unreadable after it was cached", () => {
    const { dir, credentials } = fixture();
    credentials.protectConfig({ instances: { pi: model("fixture-cached-key") } });
    writeFileSync(join(dir, LOGINS_FILE), "fixture-corrupt-vault");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => credentials.protectConfig({ instances: { pi: model("fixture-new-key") } })).toThrow("left unchanged");
    expect(readFileSync(join(dir, LOGINS_FILE), "utf8")).toBe("fixture-corrupt-vault");
  });

  it("removes every version for a deleted connection while keeping other credentials", () => {
    const { credentials, keys } = fixture();
    const scope = { kind: "model" as const, owner: "pi", target: modelCredentialTarget(url), field: "key" };
    const old = credentials.save("fixture-old-model", scope), next = credentials.save("fixture-next-model", scope);
    const saved = credentials.protectMcpServers({ remote }).remote as typeof remote;
    credentials.forget("model", "pi");
    expect(() => credentials.read(old, scope)).toThrow(); expect(() => credentials.read(next, scope)).toThrow();
    expect(keys.resolve("remote", saved)).toMatchObject({ ok: true });
    keys.forgetServer("remote"); expect(keys.resolve("remote", saved)).toMatchObject({ ok: false });
  });

  it("uses references at the real saveConfig boundary and resolves Pi keys before use", () => {
    const value = { instances: { "credential-fixture": model("fixture-real-model-key") }, mcpServers: { remote } };
    saveConfig(value);
    const config = loadConfig(), creds = workspaceCredentials(DATA_DIR);
    const entry = config.instances!["credential-fixture"].config as { key: string; url: string };
    expect(entry.key).toMatch(/^credential:/u);
    expect(piModelKey(entry, {}, "credential-fixture")).toBe("fixture-real-model-key");
    expect(() => piModelKey(entry, {}, "other")).toThrow();
    for (const file of [join(DATA_DIR, "config.json"), ...listConfigBackups(DATA_DIR).map(copy => copy.path)]) {
      const text = readFileSync(file, "utf8"); expect(text).not.toContain("fixture-real-model-key"); expect(text).not.toContain("fixture-header-token");
    }
    expect(createMcpKeys({ store: creds.vault, linked }).resolve("remote", config.mcpServers!.remote as typeof remote)).toMatchObject({ ok: true, server: remote });
  });
});
