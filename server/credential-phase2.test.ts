import { createDecipheriv } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DATA_DIR, instanceConfigs, loadConfig, saveConfig } from "./config.ts";
import { CREDENTIAL_RECOVERY_FILE, exportCredentialBackup, importCredentialBackup, openCredentialBackup, previewCredentialBackup, recoverCredentialImport } from "./credential-backup.ts";
import { credentialId } from "./credential-scope.ts";
import { workspaceCredentials } from "./credential-store.ts";
import { providerCredentialScope } from "./provider-credentials.ts";
import { decryptBrowserState, encryptBrowserState } from "./secret-cipher.ts";

import { LOGINS_FILE } from "./vault-store.ts";
import { setWorkspaceVaultKey, workspaceVaultKey } from "./vault-key.ts";
import { excludedWorkspaceAuthPath } from "./workspace-backup-policy.ts";
import { WebhookManager } from "./webhooks.ts";
import { EmailStore } from "./email/store.ts";
import { SavedServers } from "./headless/saved-servers.ts";
import { parseCommand } from "./headless/args.ts";
import * as atomic from "./atomic.ts";
import { WorkspaceBackupMaintenance } from "./workspace-backup-maintenance.ts";
import { McpOAuthStore } from "./mcp-oauth-store.ts";

const dirs: string[] = [];
const fixture = () => { const dir = mkdtempSync(join(tmpdir(), "ai-bot-phase2-")); dirs.push(dir); return dir; };
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const account = { address: "owner@example.test", username: "owner", password: "fixture-imap-password", imap: { host: "imap.example.test", port: 993, secure: true }, connectedAt: 1 };
const server = { url: "http://localhost:8799", environmentId: "fixture-env", label: "fixture", sessionId: "fixture-session", scopes: ["admin"], expiresAt: 1 };

const hooks = (dir: string) => new WebhookManager({ file: join(dir, "webhooks.json"), botState: () => "ready", enqueue: () => ({ id: "run" }), post: () => {} });

describe("remaining credentials", () => {
  it("protects provider fields and explicit CLI instance secrets while keeping routing names usable", () => {
    const credentials = workspaceCredentials(fixture());
    const config = { tts: { baseUrl: "https://speech.example.test", customKey: "fixture-voice" }, opencodeGo: { providerKeys: { VENICE_API_KEY: "fixture-venice" } }, imageGen: { customUrl: "https://images.example.test", customApiKey: "fixture-image" },
      instances: { legacy: { driver: "openai-compat", config: { url: "https://legacy.example.test", apiKeyEnv: "LEGACY_API_KEY", key: "fixture-legacy" }, environment: { LEGACY_API_KEY: "fixture-env", API_BASE_URL: "https://legacy.example.test", PUBLIC: "value" } } } };
    const protectedConfig = credentials.protectConfig(config);
    expect(JSON.stringify(protectedConfig)).not.toContain("fixture-");
    expect(protectedConfig.instances.legacy.config.apiKeyEnv).toBe("LEGACY_API_KEY");
    expect(protectedConfig.instances.legacy.environment.PUBLIC).toBe("value");
    expect(credentials.resolveProviders(protectedConfig).imageGen).toEqual(config.imageGen);
    expect(credentials.resolveInstance("legacy", protectedConfig.instances.legacy)).toEqual(config.instances.legacy);
    expect(() => credentials.resolveProviders({ imageGen: { ...protectedConfig.imageGen, customUrl: "https://other.example.test" } })).toThrow();
    expect(() => credentials.resolveInstance("someone-else", protectedConfig.instances.legacy)).toThrow();
  });

  it("resolves the real config only for runtime, keeps desktop copies from replacing workspace references, and revokes cleared keys", () => {
    saveConfig({ xai: { key: "fixture-saved-provider" }, instances: { legacy: { driver: "openai-compat", config: { url: "https://legacy.example.test", key: "fixture-real-legacy" } } } });
    const disk = JSON.parse(readFileSync(join(DATA_DIR, "config.json"), "utf8"));
    setWorkspaceVaultKey(DATA_DIR, workspaceVaultKey(DATA_DIR, false)!);
    vi.stubEnv("AI_BOT_DESKTOP_PARENT", "1"); vi.stubEnv("XAI_API_KEY", "fixture-stale-desktop-copy");
    expect(loadConfig().xai?.key).toBe("fixture-saved-provider");
    expect((instanceConfigs(loadConfig()).legacy.config as { key: string }).key).toBe("fixture-real-legacy");
    expect(readFileSync(join(DATA_DIR, "config.json"), "utf8")).not.toContain("fixture-real-legacy");
    saveConfig({ xai: { key: "" } });
    expect(loadConfig().xai?.key).toBe("");
    expect(() => workspaceCredentials(DATA_DIR).read(disk.xai.key, providerCredentialScope("xai", "key", disk.xai))).toThrow();
    saveConfig({ instances: { legacy: { driver: "openai-compat", config: { url: "https://legacy.example.test", key: "" } } } });
    expect(workspaceCredentials(DATA_DIR).vault.credential(credentialId(disk.instances.legacy.config.key)!)).toBeNull();
  });

  it("migrates desktop fallback values without dropping other config fields", () => {
    const dir = fixture(); writeFileSync(join(dir, "config.json"), JSON.stringify({ tts: { voice: "fixture-voice-id", baseUrl: "https://speech.example.test", customKey: "" } }));
    setWorkspaceVaultKey(dir, workspaceVaultKey(dir, true)!);
    vi.stubEnv("AI_BOT_DESKTOP_PARENT", "1"); vi.stubEnv("AI_BOT_CUSTOM_TTS_KEY", "fixture-desktop-key");
    const credentials = workspaceCredentials(dir); credentials.migrateConfig(dir);
    const disk = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
    expect(disk.tts.voice).toBe("fixture-voice-id"); expect(disk.tts.customKey).toMatch(/^credential:/u);
    expect(credentials.resolveProviders(disk).tts.customKey).toBe("fixture-desktop-key");
    disk.tts.customKey = ""; writeFileSync(join(dir, "config.json"), JSON.stringify(disk));
    credentials.forget("provider", "tts/customKey"); credentials.migrateConfig(dir);
    expect(JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).tts.customKey).toBe("");
  });

  it("migrates CLI-owned plaintext sessions without changing intentionally exported script tokens", () => {
    const saved = new SavedServers({ env: { XDG_CONFIG_HOME: fixture() } });
    saved.save("local", server, "fixture-cli-token");
    const path = join(saved.dir!, "sessions", "local");
    expect(readFileSync(path, "utf8")).toMatch(/^credential:/u); expect(saved.token("local")).toBe("fixture-cli-token");
    writeFileSync(path, "fixture-old-cli-token\n");
    expect(saved.token("local")).toBe("fixture-old-cli-token"); expect(readFileSync(path, "utf8")).not.toContain("fixture-old-cli-token");
    const ref = readFileSync(path, "utf8").trim(); saved.forget("local");
    expect(workspaceCredentials(join(saved.dir!, "credentials")).vault.credential(credentialId(ref)!)).toBeNull();
  });

  it("keeps the email envelope compatible, migrates its passwords, and refuses corrupt stores", () => {
    const dir = fixture(), key = "a1".repeat(32);
    writeFileSync(join(dir, "email-key"), key); writeFileSync(join(dir, "email.json.enc"), encryptBrowserState(JSON.stringify({ version: 1, accounts: [account] }), key));
    const email = new EmailStore(dir); expect(email.get(account.address)).toEqual(account);
    const disk = JSON.parse(decryptBrowserState(readFileSync(join(dir, "email.json.enc")), key));
    const ref = disk.accounts[0].password; expect(ref).toMatch(/^credential:/u);
    expect(workspaceCredentials(dir).vault.secretValues()).toContain(account.password);
    expect(email.remove(account.address)).toBe(true); expect(workspaceCredentials(dir).vault.credential(credentialId(ref)!)).toBeNull();
    writeFileSync(join(dir, "email.json.enc"), "fixture-corrupt-mail");
    expect(() => new EmailStore(dir).put(account)).toThrow("could not be opened");
    expect(readFileSync(join(dir, "email.json.enc"), "utf8")).toBe("fixture-corrupt-mail");
  });

  it("uses shared references inside webhook seals and preserves rotation and Undo", () => {
    const dir = fixture(), manager = hooks(dir);
    const made = manager.create({ name: "Fixture", prompt: "Handle", botId: "fixture-bot", runOn: "maus", enabled: true });
    const disk = JSON.parse(readFileSync(join(dir, "webhooks.json"), "utf8")).webhooks[0];
    const bytes = Buffer.from(disk.sealedSecret, "base64"), key = Buffer.from(readFileSync(join(dir, "webhook-key"), "utf8").trim(), "hex");
    const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12)); cipher.setAuthTag(bytes.subarray(-16));
    expect(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString()).toMatch(/^credential:/u);
    expect(manager.currentSecret(made.webhook.id, false)?.secret).toBe(made.secret);
    const rotated = manager.rotateSecret(made.webhook.id)!; expect(rotated.secret).not.toBe(made.secret);
    manager.remove(made.webhook.id); manager.restore(made.webhook.id);
    expect(hooks(dir).currentSecret(made.webhook.id, false)?.secret).toBe(rotated.secret);
  });
});

describe("encrypted credential recovery", () => {
  const password = "fixture-backup-password";
  async function archive() {
    const source = fixture();
    writeFileSync(join(source, "config.json"), JSON.stringify({ tts: { key: "fixture-transfer-key" } }));
    new EmailStore(source).put(account);
    new McpOAuthStore(join(source, "mcp-oauth.json"), workspaceCredentials(source)).put("notes", { url: "https://mcp.example.test", state: "signed-in", tokens: { access: "fixture-access", refresh: "fixture-refresh" } });
    const webhook = hooks(source).create({ name: "Fixture", prompt: "Handle", botId: "fixture-bot", runOn: "maus", enabled: true });
    const bytes = await exportCredentialBackup(source, password);
    return { source, bytes, payload: await openCredentialBackup(bytes, password), webhook };
  }

  it("encrypts the whole bundle, checks password and tampering, and imports under a different master key", async () => {
    const { source, bytes, payload, webhook } = await archive(), dest = fixture();
    expect(bytes.includes(Buffer.from(account.password))).toBe(false);
    expect(JSON.stringify(payload)).not.toContain("logins-key");
    await expect(openCredentialBackup(bytes, "fixture-wrong-password")).rejects.toThrow("password");
    const damaged = Buffer.from(bytes); damaged[damaged.length - 1] ^= 1;
    await expect(openCredentialBackup(damaged, password)).rejects.toThrow("damaged");
    expect(previewCredentialBackup(dest, payload).conflicts).toEqual([]);
    expect(existsSync(join(dest, LOGINS_FILE))).toBe(false);
    importCredentialBackup(dest, payload);
    expect(workspaceVaultKey(dest, false)).not.toBe(workspaceVaultKey(source, false));
    const disk = JSON.parse(readFileSync(join(dest, "config.json"), "utf8"));
    expect(workspaceCredentials(dest).resolveProviders(disk).tts.key).toBe("fixture-transfer-key");
    expect(new EmailStore(dest).get(account.address)?.password).toBe(account.password);
    expect(new McpOAuthStore(join(dest, "mcp-oauth.json"), workspaceCredentials(dest)).get("notes", "https://mcp.example.test")?.tokens?.refresh).toBe("fixture-refresh");
    expect(hooks(dest).currentSecret(webhook.webhook.id, false)?.secret).toBe(webhook.secret);
    expect(recoverCredentialImport(dest)).toBe(false);
  });

  it("refuses conflicts without a replacement flag, keeps unrelated settings, and rolls back", async () => {
    const { payload } = await archive(), dest = fixture();
    writeFileSync(join(dest, "config.json"), JSON.stringify({ language: "zh", tts: { key: "fixture-original-key" } }));
    workspaceCredentials(dest).migrateConfig(dest);
    const original = readFileSync(join(dest, "config.json"), "utf8");
    expect(() => importCredentialBackup(dest, payload)).toThrow("--replace");
    expect(readFileSync(join(dest, "config.json"), "utf8")).toBe(original);
    importCredentialBackup(dest, payload, true);
    expect(JSON.parse(readFileSync(join(dest, "config.json"), "utf8")).language).toBe("zh");
    expect(recoverCredentialImport(dest, true)).toBe(true);
    expect(readFileSync(join(dest, "config.json"), "utf8")).toBe(original);
    expect(workspaceCredentials(dest).resolveProviders(JSON.parse(original)).tts.key).toBe("fixture-original-key");
    expect(existsSync(join(dest, "email.json.enc"))).toBe(false);
  });

  it("recovers an interrupted import before any references are consumed", () => {
    const dir = fixture(), key = workspaceVaultKey(dir, true)!;
    const original = Buffer.from('{"tts":{"voice":"original"}}').toString("base64");
    writeFileSync(join(dir, "config.json"), "fixture-partial-write");
    writeFileSync(join(dir, CREDENTIAL_RECOVERY_FILE), encryptBrowserState(JSON.stringify({ version: 1, state: "prepared", files: { "config.json": original } }), key));
    expect(recoverCredentialImport(dir)).toBe(true);
    expect(readFileSync(join(dir, "config.json"), "utf8")).toContain("original");
    expect(excludedWorkspaceAuthPath(CREDENTIAL_RECOVERY_FILE)).toBe(true);
  });

  it("excludes member-owned connections and rejects arbitrary file names", async () => {
    const dir = fixture(); mkdirSync(join(dir, "people-connections"));
    await expect(exportCredentialBackup(dir, password)).rejects.toThrow("per-person");
    expect(() => previewCredentialBackup(fixture(), { version: 1, files: { "../outside": "fixture" } } as never)).toThrow("format");
    expect(parseCommand(["credentials", "import", "--in", "fixture.ombcreds", "--password-file", "fixture.txt", "--replace"]).verb).toBe("credentials import");
  });

  it("restores the previous files after an I/O failure and keeps the workspace locked if rollback also fails", async () => {
    const { payload } = await archive(), dest = fixture();
    writeFileSync(join(dest, "config.json"), '{"language":"zh"}');
    const original = readFileSync(join(dest, "config.json"), "utf8"), write = atomic.writeFileAtomic;
    let failed = false;
    vi.spyOn(atomic, "writeFileAtomic").mockImplementation((file, data, options) => {
      if (file === join(dest, "email-key") && !failed) { failed = true; throw new Error("fixture-write-failure"); }
      return write(file, data, options);
    });
    expect(() => importCredentialBackup(dest, payload, true)).toThrow("fixture-write-failure");
    expect(readFileSync(join(dest, "config.json"), "utf8")).toBe(original);
    expect(existsSync(join(dest, LOGINS_FILE))).toBe(false);
    vi.restoreAllMocks();
    vi.spyOn(atomic, "writeFileAtomic").mockImplementation((file, data, options) => {
      if (file === join(dest, "config.json")) throw new Error("fixture-locked-file");
      return write(file, data, options);
    });
    const gate = new WorkspaceBackupMaintenance(), resume = vi.fn();
    await expect(gate.run(async () => importCredentialBackup(dest, payload, true), { idle: () => true, pause: () => {}, resume, flush: async () => {} }, true)).rejects.toMatchObject({ recoveryRequired: true });
    expect(gate.pendingRestore).toBe(true); expect(resume).not.toHaveBeenCalled(); expect(() => gate.request()).toThrow();
    vi.restoreAllMocks(); expect(recoverCredentialImport(dest)).toBe(true);
    expect(readFileSync(join(dest, "config.json"), "utf8")).toBe(original);
  });
});
