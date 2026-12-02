import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { stripWorkspaceCredentialEnv } from "./credential-env.ts";
import { setWorkspaceVaultKey, unlockDesktopVault, workspaceVaultKey } from "./vault-key.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); vi.unstubAllEnvs(); });
const fixture = () => { const dir = mkdtempSync(join(tmpdir(), "ai-bot-vault-key-")); dirs.push(dir); return dir; };
const key = "a1".repeat(32);

it("keeps a headless key private and refuses to recreate a missing or malformed key", () => {
  const dir = fixture();
  expect(workspaceVaultKey(dir, false)).toBeNull();
  const created = workspaceVaultKey(dir, true)!;
  expect(readFileSync(join(dir, "logins-key"), "utf8").trim()).toBe(created);
  writeFileSync(join(dir, "logins-key"), "bad-key");
  expect(() => workspaceVaultKey(dir, true)).toThrow("invalid");
});

it("consumes a deployment key into memory and strips it from bot environments", () => {
  const dir = fixture(); vi.stubEnv("AI_BOT_VAULT_KEY", key);
  expect(workspaceVaultKey(dir, true)).toBe(key);
  expect(process.env.AI_BOT_VAULT_KEY).toBeUndefined();
  const env = { AI_BOT_VAULT_KEY: key, ai_bot_vault_key: key, PATH: "kept" };
  stripWorkspaceCredentialEnv(env); expect(env).toEqual({ PATH: "kept" });
});

it("accepts the legacy deployment key, strips both spellings and rejects conflicting values", () => {
  vi.stubEnv("ONOBOT_VAULT_KEY", key);
  expect(workspaceVaultKey(fixture(), true)).toBe(key);
  expect(process.env.ONOBOT_VAULT_KEY).toBeUndefined();
  const env = { ONOBOT_VAULT_KEY: key, onobot_vault_key: key, AI_BOT_VAULT_KEY: key, ai_bot_vault_key: key, PATH: "kept" };
  stripWorkspaceCredentialEnv(env); expect(env).toEqual({ PATH: "kept" });
  vi.stubEnv("AI_BOT_VAULT_KEY", key); vi.stubEnv("ONOBOT_VAULT_KEY", "b2".repeat(32));
  expect(() => workspaceVaultKey(fixture(), true)).toThrow("Conflicting");
  expect(process.env.AI_BOT_VAULT_KEY).toBeUndefined(); expect(process.env.ONOBOT_VAULT_KEY).toBeUndefined();
});

it("unlocks an OS-protected key only through the private parent response", async () => {
  const dir = fixture(); vi.stubEnv("AI_BOT_DESKTOP_PARENT", "1");
  writeFileSync(join(dir, "logins-key.bin"), "fixture-os-protected-key");
  expect(() => workspaceVaultKey(dir, true)).toThrow("locked");
  const port = Object.assign(new EventEmitter(), { postMessage: vi.fn(() => queueMicrotask(() => port.emit("message", { data: { type: "ai-bot:vault-key", dataDir: dir, key } }))) });
  await unlockDesktopVault(dir, port);
  expect(port.postMessage).toHaveBeenCalledWith({ type: "ai-bot:vault-key-request" });
  expect(workspaceVaultKey(dir, false)).toBe(key);
  expect(port.listenerCount("message")).toBe(0);
  expect(() => setWorkspaceVaultKey(dir, "b2".repeat(32))).toThrow("cannot change");
});

it("rejects a private response for another workspace", async () => {
  const dir = fixture(); vi.stubEnv("AI_BOT_DESKTOP_PARENT", "1");
  const port = Object.assign(new EventEmitter(), { postMessage: () => queueMicrotask(() => port.emit("message", { data: { type: "ai-bot:vault-key", dataDir: fixture(), key } })) });
  await expect(unlockDesktopVault(dir, port)).rejects.toThrow("could not be unlocked");
  expect(() => workspaceVaultKey(dir, true)).toThrow("locked");
  expect(port.listenerCount("message")).toBe(0);
});
