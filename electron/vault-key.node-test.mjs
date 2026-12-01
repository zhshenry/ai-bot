import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { loadDesktopVaultKey, windowsVaultEncryption } from "./vault-key.mjs";

const dirs = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

function fixture() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-bot-os-vault-")); dirs.push(dataDir);
  const osKey = randomBytes(32);
  const encryption = {
    available: async () => true,
    encrypt: async (text) => {
      const nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", osKey, nonce);
      return Buffer.concat([nonce, cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
    },
    decrypt: async (data) => {
      const decipher = createDecipheriv("aes-256-gcm", osKey, data.subarray(0, 12));
      decipher.setAuthTag(data.subarray(-16));
      return { result: Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString("utf8") };
    },
  };
  return { dataDir, encryption, legacy: path.join(dataDir, "logins-key"), protectedFile: path.join(dataDir, "logins-key.bin") };
}

test("a desktop Vault key is wrapped, verified and reusable without a plaintext key file", async () => {
  const f = fixture(), key = await loadDesktopVaultKey(f);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(fs.existsSync(f.legacy), false);
  assert.equal(fs.readFileSync(f.protectedFile).includes(Buffer.from(key)), false);
  assert.equal(await loadDesktopVaultKey(f), key);
});

test("legacy key migration preserves encrypted Vault bytes and removes plaintext only after verification", async () => {
  const f = fixture(), key = randomBytes(32).toString("hex");
  fs.writeFileSync(f.legacy, key + "\n");
  fs.writeFileSync(path.join(f.dataDir, "logins.json.enc"), "fixture-existing-vault-bytes");
  assert.equal(await loadDesktopVaultKey(f), key);
  assert.equal(fs.existsSync(f.legacy), false);
  assert.equal(fs.readFileSync(path.join(f.dataDir, "logins.json.enc"), "utf8"), "fixture-existing-vault-bytes");
});

test("unavailable system encryption and failed writes preserve the legacy key", async () => {
  const f = fixture(), key = randomBytes(32).toString("hex"); fs.writeFileSync(f.legacy, key);
  await assert.rejects(loadDesktopVaultKey({ ...f, encryption: { ...f.encryption, available: async () => false } }), /unavailable/);
  await assert.rejects(loadDesktopVaultKey({ ...f, encryption: { ...f.encryption, encrypt: async () => { throw new Error("fixture failure"); } } }), /fixture failure/);
  assert.equal(fs.readFileSync(f.legacy, "utf8"), key);
  assert.deepEqual(fs.readdirSync(f.dataDir), ["logins-key"]);
});

test("a missing or conflicting key never resets an existing Vault", async () => {
  const f = fixture(); fs.writeFileSync(path.join(f.dataDir, "logins.json.enc"), "fixture-ciphertext");
  await assert.rejects(loadDesktopVaultKey(f), /key is missing/);
  fs.writeFileSync(f.legacy, randomBytes(32).toString("hex"));
  await loadDesktopVaultKey(f);
  const protectedBytes = fs.readFileSync(f.protectedFile);
  fs.writeFileSync(f.legacy, randomBytes(32).toString("hex"));
  await assert.rejects(loadDesktopVaultKey(f), /conflicting/);
  assert.deepEqual(fs.readFileSync(f.protectedFile), protectedBytes);
  assert.equal(fs.existsSync(f.legacy), true);
});

test("a protected key that cannot be decrypted never falls back to a new key", async () => {
  const f = fixture(); fs.writeFileSync(f.protectedFile, "fixture-corrupt-protected-key");
  await assert.rejects(loadDesktopVaultKey(f), /could not be unlocked/);
  assert.equal(fs.readFileSync(f.protectedFile, "utf8"), "fixture-corrupt-protected-key");
  assert.equal(fs.existsSync(f.legacy), false);
});

test("Windows preserves existing Electron-encrypted keys", async () => {
  const f = fixture(), key = await loadDesktopVaultKey(f);
  const original = fs.readFileSync(f.protectedFile);
  assert.equal(await loadDesktopVaultKey({ ...f, encryption: windowsVaultEncryption(f.encryption) }), key);
  assert.deepEqual(fs.readFileSync(f.protectedFile), original);
});

test("a new Windows Vault key stays private and opens without the Electron profile cipher", { skip: process.platform !== "win32" }, async () => {
  const f = fixture();
  const encryption = () => windowsVaultEncryption({
    available: async () => true,
    encrypt: async () => { throw new Error("Unexpected Electron encryption"); },
    decrypt: async () => { throw new Error("Unexpected Electron decryption"); },
  });
  const key = await loadDesktopVaultKey({ ...f, encryption: encryption() });
  const wrapped = fs.readFileSync(f.protectedFile);
  assert.equal(wrapped.includes(Buffer.from(key)), false);
  assert.equal(await loadDesktopVaultKey({ ...f, encryption: encryption() }), key);
  assert.equal(fs.existsSync(f.legacy), false);
});
