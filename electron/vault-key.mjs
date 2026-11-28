import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const validKey = value => typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
const decryptedText = value => typeof value === "string" ? value : value?.result;
const exists = file => {
  try { fs.statSync(file); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw new Error("The Vault key files could not be inspected; they were left unchanged."); }
};

export async function loadDesktopVaultKey({ dataDir, encryption }) {
  const legacy = path.join(dataDir, "logins-key");
  const protectedFile = path.join(dataDir, "logins-key.bin");
  if (!(await encryption.available())) throw new Error("The system credential store is unavailable. Unlock it before opening this workspace.");
  let key;
  if (exists(protectedFile)) {
    try { key = decryptedText(await encryption.decrypt(fs.readFileSync(protectedFile))); }
    catch { throw new Error("The Vault key could not be unlocked. Its saved credentials were left unchanged."); }
  } else if (exists(legacy)) {
    key = fs.readFileSync(legacy, "utf8").trim();
  } else {
    if (["logins.json.enc", "member-secrets.json.enc"].some(file => exists(path.join(dataDir, file)))) throw new Error("The Vault key is missing. Restore it before opening this workspace.");
    key = randomBytes(32).toString("hex");
  }
  if (!validKey(key)) throw new Error("The saved Vault key is invalid; its files were left unchanged.");
  if (exists(legacy) && fs.readFileSync(legacy, "utf8").trim() !== key) throw new Error("The workspace has conflicting Vault keys; its files were left unchanged.");
  if (!exists(protectedFile)) {
    fs.mkdirSync(dataDir, { recursive: true });
    const temporary = `${protectedFile}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, await encryption.encrypt(key), { mode: 0o600, flag: "wx" });
      if (decryptedText(await encryption.decrypt(fs.readFileSync(temporary))) !== key) throw new Error("The protected Vault key could not be verified.");
      fs.renameSync(temporary, protectedFile);
    } finally { fs.rmSync(temporary, { force: true }); }
  }
  if (exists(legacy)) {
    if (fs.readFileSync(legacy, "utf8").trim() !== key) throw new Error("The Vault key changed during migration; its files were left unchanged.");
    fs.unlinkSync(legacy);
  }
  return key;
}
