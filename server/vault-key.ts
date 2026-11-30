import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { writeFileAtomic } from "./atomic.ts";

export const VAULT_KEY_FILE = "logins-key";
export const PROTECTED_VAULT_KEY_FILE = "logins-key.bin";
const keys = new Map<string, string>();
const identity = (dir: string) => process.platform === "win32" ? resolve(dir).toLowerCase() : resolve(dir);

export function setWorkspaceVaultKey(dataDir: string, key: string): void {
  if (!/^[0-9a-f]{64}$/u.test(key)) throw new Error("The Vault key is invalid.");
  const current = keys.get(identity(dataDir));
  if (current && current !== key) throw new Error("The Vault key cannot change while the workspace is running.");
  keys.set(identity(dataDir), key);
}

function deploymentVaultKey(): string | undefined {
  const current = process.env.AI_BOT_VAULT_KEY, legacy = process.env.ONOBOT_VAULT_KEY;
  delete process.env.AI_BOT_VAULT_KEY;
  delete process.env.ONOBOT_VAULT_KEY;
  if (current !== undefined && legacy !== undefined && current !== legacy) throw new Error("Conflicting deployment Vault keys.");
  return current ?? legacy;
}

export function workspaceVaultKey(dataDir: string, create: boolean): string | null {
  const deployed = deploymentVaultKey();
  const held = keys.get(identity(dataDir));
  if (held) {
    if (deployed !== undefined && deployed !== held) throw new Error("The deployment Vault key does not match this workspace.");
    return held;
  }
  const path = join(dataDir, VAULT_KEY_FILE);
  if (deployed !== undefined) {
    if (existsSync(path) && readFileSync(path, "utf8").trim() !== deployed) throw new Error("The deployment Vault key does not match this workspace.");
    setWorkspaceVaultKey(dataDir, deployed);
    return deployed;
  }
  if (existsSync(join(dataDir, PROTECTED_VAULT_KEY_FILE)) || process.env.AI_BOT_DESKTOP_PARENT === "1") {
    throw new Error("The Vault is locked. Open this workspace from the desktop app to unlock it.");
  }
  if (existsSync(path)) {
    const key = readFileSync(path, "utf8").trim();
    if (!/^[0-9a-f]{64}$/u.test(key)) throw new Error("The Vault key is invalid.");
    return key;
  }
  if (existsSync(join(dataDir, "logins.json.enc")) || existsSync(join(dataDir, "member-secrets.json.enc"))) {
    throw new Error("The Vault key is missing. Restore its key before changing saved credentials.");
  }
  if (!create) return null;
  const key = randomBytes(32).toString("hex");
  mkdirSync(dataDir, { recursive: true });
  writeFileAtomic(path, `${key}\n`, { mode: 0o600 });
  return key;
}

interface VaultParentPort {
  on(event: "message", listener: (event: { data?: unknown }) => void): void;
  removeListener(event: "message", listener: (event: { data?: unknown }) => void): void;
  postMessage(message: object): void;
}

export async function unlockDesktopVault(dataDir: string, port: VaultParentPort | undefined): Promise<void> {
  if (process.env.AI_BOT_DESKTOP_PARENT !== "1") return;
  if (!port) throw new Error("The desktop Vault requires its private parent connection.");
  await new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      port.removeListener("message", receive);
      if (error) reject(error); else resolve();
    };
    const receive = (event: { data?: unknown }) => {
      const value = event.data as { type?: unknown; key?: unknown; dataDir?: unknown } | undefined;
      if (value?.type !== "ai-bot:vault-key") return;
      try {
        if (typeof value.dataDir !== "string" || identity(value.dataDir) !== identity(dataDir) || typeof value.key !== "string") throw new Error("The desktop Vault response is invalid.");
        setWorkspaceVaultKey(dataDir, value.key);
        finish();
      } catch { finish(new Error("The desktop Vault could not be unlocked.")); }
    };
    const timer = setTimeout(() => finish(new Error("The desktop Vault unlock timed out.")), 15_000);
    port.on("message", receive);
    port.postMessage({ type: "ai-bot:vault-key-request" });
  });
}
