import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt } from "node:crypto";
import { existsSync, lstatSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { workspaceCredentials } from "./credential-store.ts";
import { PROVIDER_CREDENTIALS } from "./provider-credentials.ts";
import { decryptBrowserState, encryptBrowserState } from "./secret-cipher.ts";
import { LOGINS_FILE, MEMBER_SECRETS_FILE, validateCredentialBackup } from "./vault-store.ts";
import { workspaceVaultKey } from "./vault-key.ts";
import { credentialId } from "./credential-scope.ts";

export const MAX_CREDENTIAL_BACKUP_BYTES = 16 * 1024 ** 2;
export const CREDENTIAL_RECOVERY_FILE = ".credential-recovery.enc";
const MAGIC = Buffer.from("ONOBOT-CREDS-1\n");
const FILES = ["config.json", LOGINS_FILE, "mcp-oauth.json", "email.json.enc", "email-key", "webhooks.json", "webhook-key"] as const;
const SECTIONS = [...new Set([...PROVIDER_CREDENTIALS.map(item => item.section), "mcpServers", "instances"])];
const payloadSchema = z.object({ version: z.literal(1), files: z.partialRecord(z.enum(FILES), z.string()) }).strict();
type Payload = z.infer<typeof payloadSchema>;
const journalSchema = z.object({ version: z.literal(1), state: z.enum(["prepared", "committed"]), files: z.partialRecord(z.enum(FILES), z.string().nullable()) }).strict();
const fail = (message: string) => Object.assign(new Error(message), { status: 409 });

function fileAt(dataDir: string, name: string): string {
  const file = join(dataDir, name);
  try { if (!lstatSync(file).isFile()) throw fail("Credential recovery requires ordinary files"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  return file;
}

function localOnly(dataDir: string): void {
  if (existsSync(join(dataDir, MEMBER_SECRETS_FILE)) || existsSync(join(dataDir, "people-connections"))) throw fail("Member credentials require a per-person recovery flow; this command supports personal workspaces only");
}

function checkPassword(password: string): void {
  if (password.length < 12 || password.length > 1024) throw fail("Use a password of 12 to 1024 characters");
}

const passwordKey = (password: string, salt: Buffer): Promise<Buffer> => new Promise((resolve, reject) => {
  scrypt(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 ** 2 }, (error, key) => error ? reject(error) : resolve(key));
});

function validate(value: unknown): Payload {
  const parsed = payloadSchema.safeParse(value);
  if (!parsed.success) throw fail("Invalid credential backup format");
  try {
    let ids = new Set<string>();
    if (parsed.data.files[LOGINS_FILE]) {
      const vault = validateCredentialBackup(JSON.parse(parsed.data.files[LOGINS_FILE]!)) as { credentials?: Record<string, { kind: string; owner: string }> };
      if (Object.values(vault.credentials ?? {}).some(item => item.kind.startsWith("member-") || item.owner.includes("people-connections/"))) throw new Error();
      ids = new Set(Object.keys(vault.credentials ?? {}));
    }
    const checkRefs = (value: unknown): void => {
      if (typeof value === "string" && value.startsWith("credential:") && !ids.has(credentialId(value) ?? "")) throw new Error();
      if (value && typeof value === "object") for (const item of Object.values(value)) checkRefs(item);
    };
    const config = JSON.parse(parsed.data.files["config.json"] ?? "{}");
    if (!config || typeof config !== "object" || Array.isArray(config) || Object.keys(config).some(key => !SECTIONS.includes(key))) throw new Error();
    checkRefs(config);
    if (parsed.data.files["mcp-oauth.json"]) checkRefs(JSON.parse(Buffer.from(parsed.data.files["mcp-oauth.json"], "base64").toString("utf8")));
    if (parsed.data.files["email.json.enc"]) {
      const key = Buffer.from(parsed.data.files["email-key"] ?? "", "base64").toString("utf8").trim();
      checkRefs(JSON.parse(decryptBrowserState(Buffer.from(parsed.data.files["email.json.enc"], "base64"), key)));
    }
    if (parsed.data.files["webhooks.json"]) {
      const webhooks = JSON.parse(Buffer.from(parsed.data.files["webhooks.json"], "base64").toString("utf8"));
      if ([...webhooks.webhooks, ...webhooks.deleted?.map((item: { webhook: unknown }) => item.webhook) ?? []].some(item => item.sealedSecret) && !parsed.data.files["webhook-key"]) throw new Error();
    }
  } catch { throw fail("The backup contains invalid or unsupported credential data"); }
  return parsed.data;
}

export async function exportCredentialBackup(dataDir: string, password: string): Promise<Buffer> {
  checkPassword(password); localOnly(dataDir);
  workspaceCredentials(dataDir).migrateConfig(dataDir);
  const files: Payload["files"] = {};
  for (const name of FILES) {
    const file = fileAt(dataDir, name);
    if (!existsSync(file)) continue;
    if (name === LOGINS_FILE) files[name] = decryptBrowserState(readFileSync(file), workspaceVaultKey(dataDir, false)!);
    else if (name === "config.json") {
      const config = JSON.parse(readFileSync(file, "utf8"));
      const connections = Object.fromEntries(SECTIONS.filter(section => Object.hasOwn(config, section)).map(section => [section, config[section]]));
      files[name] = JSON.stringify(connections);
    } else files[name] = readFileSync(file).toString("base64");
  }
  files[LOGINS_FILE] = JSON.stringify({ ...JSON.parse(files[LOGINS_FILE] ?? '{"version":1,"logins":[]}'), providerCredentialsReady: true });
  const connections = JSON.parse(files["config.json"] ?? "{}");
  for (const { section, field } of PROVIDER_CREDENTIALS) connections[section] = { [field]: "", ...connections[section] };
  files["config.json"] = JSON.stringify(connections);
  return sealCredentialArchive(validate({ version: 1, files }), password);
}

export async function sealCredentialArchive(value: unknown, password: string): Promise<Buffer> {
  checkPassword(password);
  const plain = Buffer.from(JSON.stringify(value));
  if (plain.length > MAX_CREDENTIAL_BACKUP_BYTES) throw fail("Credential backup is too large");
  const salt = randomBytes(16), nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await passwordKey(password, salt), nonce);
  cipher.setAAD(MAGIC);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, salt, nonce, cipher.getAuthTag(), body]);
}

export async function openCredentialBackup(bytes: Buffer, password: string): Promise<Payload> {
  return validate(await openCredentialArchive(bytes, password));
}

export async function openCredentialArchive(bytes: Buffer, password: string): Promise<unknown> {
  checkPassword(password);
  if (bytes.length > MAX_CREDENTIAL_BACKUP_BYTES + 1024 || bytes.length < MAGIC.length + 45 || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) throw fail("Invalid credential backup format");
  const offset = MAGIC.length;
  let value: unknown;
  try {
    const decipher = createDecipheriv("aes-256-gcm", await passwordKey(password, bytes.subarray(offset, offset + 16)), bytes.subarray(offset + 16, offset + 28));
    decipher.setAAD(MAGIC); decipher.setAuthTag(bytes.subarray(offset + 28, offset + 44));
    value = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(offset + 44)), decipher.final()]).toString("utf8"));
  } catch { throw fail("The backup password is incorrect or the backup is damaged"); }
  return value;
}

export function previewCredentialBackup(dataDir: string, payload: Payload) {
  localOnly(dataDir);
  const checked = validate(payload);
  const config = JSON.parse(checked.files["config.json"] ?? "{}");
  return { files: Object.keys(checked.files), providers: SECTIONS.filter(name => name !== "instances" && name !== "mcpServers" && config[name] && Object.values(config[name]).some(value => typeof value === "string" ? value !== "" : value && typeof value === "object" && Object.keys(value).length > 0)),
    modelConnections: Object.keys(config.instances ?? {}), mcpServers: Object.keys(config.mcpServers ?? {}),
    conflicts: FILES.filter(name => existsSync(fileAt(dataDir, name))), revision: credentialRevision(dataDir), restartRequired: true };
}

function credentialRevision(dataDir: string): string {
  const hash = createHash("sha256");
  for (const name of FILES) { const file = fileAt(dataDir, name); hash.update(name); hash.update(existsSync(file) ? readFileSync(file) : "missing"); }
  return hash.digest("hex");
}

function writeFiles(dataDir: string, files: Partial<Record<typeof FILES[number], string | null>>): void {
  for (const [name, value] of Object.entries(files)) {
    const file = fileAt(dataDir, name);
    if (value === null) rmSync(file, { force: true });
    else writeFileAtomic(file, Buffer.from(value, "base64"), { mode: 0o600 });
  }
}

export function importCredentialBackup(dataDir: string, payload: Payload, replace = false, expectedRevision?: string): void {
  const preview = previewCredentialBackup(dataDir, payload);
  if (expectedRevision !== undefined && expectedRevision !== preview.revision) throw fail("Credentials changed since the preview; preview the backup again before replacing them");
  if (preview.conflicts.length && !replace) throw fail("Credentials already exist here; preview the backup and pass --replace to restore it");
  const key = workspaceVaultKey(dataDir, true)!;
  const previous = Object.fromEntries(FILES.map(name => {
    const file = fileAt(dataDir, name);
    return [name, existsSync(file) ? readFileSync(file).toString("base64") : null];
  }));
  const journal = { version: 1 as const, state: "prepared" as "prepared" | "committed", files: previous };
  const journalFile = fileAt(dataDir, CREDENTIAL_RECOVERY_FILE);
  writeFileAtomic(journalFile, encryptBrowserState(JSON.stringify(journal), key), { mode: 0o600 });
  try {
    const current = JSON.parse(existsSync(join(dataDir, "config.json")) ? readFileSync(join(dataDir, "config.json"), "utf8") : "{}");
    const config = { ...Object.fromEntries(Object.entries(current).filter(([name]) => !SECTIONS.includes(name))), ...JSON.parse(payload.files["config.json"] ?? "{}") };
    const next = Object.fromEntries(FILES.map(name => [name, payload.files[name] ?? null]));
    next["config.json"] = Buffer.from(JSON.stringify(config, null, 2)).toString("base64");
    if (payload.files[LOGINS_FILE]) next[LOGINS_FILE] = encryptBrowserState(payload.files[LOGINS_FILE]!, key).toString("base64");
    writeFiles(dataDir, next);
    journal.state = "committed";
    writeFileAtomic(journalFile, encryptBrowserState(JSON.stringify(journal), key), { mode: 0o600 });
  } catch (error) {
    try { writeFiles(dataDir, previous); rmSync(journalFile, { force: true }); }
    catch { throw Object.assign(new Error("Credential recovery must finish before the workspace can continue. Restart AI Bot after restoring file access."), { status: 503, recoveryRequired: true }); }
    throw error;
  }
}

export function recoverCredentialImport(dataDir: string, rollback = false): boolean {
  const file = fileAt(dataDir, CREDENTIAL_RECOVERY_FILE);
  if (!existsSync(file)) return false;
  const key = workspaceVaultKey(dataDir, false);
  if (!key) throw fail("Unlock the credential store before restoring it");
  let journal: z.infer<typeof journalSchema>;
  try { journal = journalSchema.parse(JSON.parse(decryptBrowserState(readFileSync(file), key))); }
  catch { throw fail("The credential recovery journal could not be opened; restore it before starting"); }
  if (journal.state === "committed" && !rollback) return false;
  journal.state = "prepared";
  writeFileAtomic(file, encryptBrowserState(JSON.stringify(journal), key), { mode: 0o600 });
  try { writeFiles(dataDir, journal.files); rmSync(file, { force: true }); }
  catch { throw Object.assign(new Error("Credential recovery must finish before the workspace can continue. Restart AI Bot after restoring file access."), { status: 503, recoveryRequired: true }); }
  return true;
}
