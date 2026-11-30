import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "./atomic.ts";
import { CREDENTIAL_RECOVERY_FILE, openCredentialArchive, sealCredentialArchive } from "./credential-backup.ts";
import { oauthCredentialScope } from "./credential-store.ts";
import { PROVIDER_CREDENTIALS } from "./provider-credentials.ts";
import { decryptBrowserState, encryptBrowserState } from "./secret-cipher.ts";
// Legacy member-app backup identity validation only; no provider connection is restored.
const legacyMemberAppUser = (teamId: string, person: string) => `aibot_member_${createHash("sha256").update("aibot-team-member\0").update(teamId).update("\0").update(person).digest("hex").slice(0, 32)}`;
import { LOGINS_FILE, MEMBER_SECRETS_FILE, validateCredentialBackup, validateMemberCredentialBackup } from "./vault-store.ts";
import { workspaceVaultKey } from "./vault-key.ts";

const scopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("team"), teamId: z.string().min(1).max(200) }).strict(),
  z.object({ kind: z.literal("member"), teamId: z.string().min(1).max(200), person: z.string().regex(/^p_[\w-]{22}$/u) }).strict(),
]);
export type CredentialRecoveryScope = z.infer<typeof scopeSchema>;
type Vault = ReturnType<typeof validateCredentialBackup>;
type Members = ReturnType<typeof validateMemberCredentialBackup>;
const archiveSchema = z.object({ version: z.literal(2), scope: scopeSchema, vault: z.unknown(), members: z.unknown(), files: z.record(z.string(), z.string().nullable()) }).strict();
type Archive = Omit<z.infer<typeof archiveSchema>, "vault" | "members"> & { vault: Vault; members: Members };
const SECTIONS = [...new Set([...PROVIDER_CREDENTIALS.map(item => item.section), "mcpServers", "instances"])];
const TEAM_FILES = ["config.json", "mcp-oauth.json", "webhooks.json", "webhook-key"];
const MEMBER_FILES = ["apps.json", "mcp-keys.json", "project-apps.json", "people.json"];
const fail = (message: string) => Object.assign(new Error(message), { status: 409 });
const sameScope = (a: CredentialRecoveryScope, b: CredentialRecoveryScope) => a.kind === b.kind && a.teamId === b.teamId && (a.kind !== "member" || b.kind === "member" && a.person === b.person);
const metadataFiles = (scope: CredentialRecoveryScope) => scope.kind === "team" ? TEAM_FILES : [...MEMBER_FILES.map(name => `people-connections/${name}`), `people-connections/mcp-oauth/${scope.person}.json`];
const physicalFiles = (scope: CredentialRecoveryScope) => [LOGINS_FILE, ...(scope.kind === "member" ? [MEMBER_SECRETS_FILE] : []), ...metadataFiles(scope)];
const journalName = (scope: CredentialRecoveryScope) => `${CREDENTIAL_RECOVERY_FILE}.${scope.kind === "team" ? "team" : `member.${scope.person}`}`;

function pathAt(dataDir: string, name: string): string {
  let path = dataDir;
  for (const part of name.split("/")) {
    if (!part || part === "." || part === ".." || part.includes("\\")) throw fail("Invalid credential recovery path");
    path = join(path, part);
    try { if (lstatSync(path).isSymbolicLink()) throw fail("Credential recovery cannot follow symbolic links"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  return path;
}
function bytesAt(dataDir: string, name: string): Buffer | null {
  try { return readFileSync(pathAt(dataDir, name)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}
const jsonAt = (dataDir: string, name: string): Record<string, any> | null => {
  const bytes = bytesAt(dataDir, name);
  if (!bytes) return null;
  const value: unknown = JSON.parse(bytes.toString("utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw fail("Invalid saved credential metadata");
  return value as Record<string, any>;
};
function vaultAt(dataDir: string): Vault {
  const bytes = bytesAt(dataDir, LOGINS_FILE);
  return validateCredentialBackup(bytes ? JSON.parse(decryptBrowserState(bytes, workspaceVaultKey(dataDir, false)!)) : { version: 1, logins: [] });
}
function membersAt(dataDir: string): Members {
  const bytes = bytesAt(dataDir, MEMBER_SECRETS_FILE);
  return validateMemberCredentialBackup(bytes ? JSON.parse(decryptBrowserState(bytes, workspaceVaultKey(dataDir, false)!)) : { version: 1, secrets: [] });
}
function privateCredential(record: NonNullable<Vault["credentials"]>[string]): boolean {
  return record.kind.startsWith("member-") || record.kind === "mcp-oauth" && /people-connections[/\\]mcp-oauth[/\\]/u.test(record.owner);
}
function belongs(record: NonNullable<Vault["credentials"]>[string], scope: CredentialRecoveryScope, dataDir: string): boolean {
  if (scope.kind === "team") return !privateCredential(record);
  return record.kind === "member-app" && record.owner === scope.person || record.kind === "member-mcp" && record.owner.startsWith(`${scope.person}/`)
    || record.kind === "mcp-oauth" && record.owner === oauthCredentialScope(join(dataDir, "people-connections", "mcp-oauth", `${scope.person}.json`), dataDir).owner;
}

function validate(value: unknown, expected: CredentialRecoveryScope, dataDir: string): Archive {
  try {
    const parsed = archiveSchema.parse(value);
    if (!sameScope(parsed.scope, expected)) throw fail("This backup belongs to another team or member");
    const vault = validateCredentialBackup(parsed.vault), members = validateMemberCredentialBackup(parsed.members);
    const names = metadataFiles(expected);
    if (Object.keys(parsed.files).length !== names.length || Object.keys(parsed.files).some(name => !names.includes(name))) throw new Error();
    if (Object.values(vault.credentials ?? {}).some(record => !belongs(record, expected, dataDir))) throw new Error();
    if (expected.kind === "team") {
      if (members.secrets.length || Object.keys(vault.github ?? {}).length) throw new Error();
      const config = JSON.parse(Buffer.from(parsed.files["config.json"] ?? "e30=", "base64").toString("utf8"));
      if (Object.keys(config).some(name => !SECTIONS.includes(name))) throw new Error();
    } else {
      if (vault.logins.length || vault.secrets?.length || Object.keys(vault.github ?? {}).some(person => person !== expected.person)) throw new Error();
      if (Object.keys(vault).some(name => !["version", "logins", "credentials", "github"].includes(name))) throw new Error();
      if (members.secrets.some(record => record.person !== expected.person)) throw new Error();
      for (const name of MEMBER_FILES) {
        const file = parsed.files[`people-connections/${name}`];
        if (file === null) continue;
        const metadata = JSON.parse(Buffer.from(file, "base64").toString("utf8"));
        const people = name === "people.json" ? metadata : metadata.people;
        if (!people || Object.keys(people).some(person => person !== expected.person)) throw new Error();
        if (name === "project-apps.json") {
          if (metadata.removals?.length) throw new Error();
          const own = people[expected.person];
          if (own && own.userId !== legacyMemberAppUser(expected.teamId, expected.person)) throw new Error();
          // A saved session id is opaque: obtain a new session for the verified member identity after recovery.
          if (own) delete own.sessionId;
          parsed.files[`people-connections/${name}`] = Buffer.from(JSON.stringify(metadata)).toString("base64");
        }
      }
    }
    const ids = new Set(Object.keys(vault.credentials ?? {}));
    const refs = (item: unknown): void => {
      if (typeof item === "string" && item.startsWith("credential:") && !ids.has(item.slice("credential:".length))) throw new Error();
      if (item && typeof item === "object") for (const part of Object.values(item)) refs(part);
    };
    for (const [name, file] of Object.entries(parsed.files)) if (file !== null && name.endsWith(".json")) refs(JSON.parse(Buffer.from(file, "base64").toString("utf8")));
    return { ...parsed, vault, members };
  } catch (error) {
    if ((error as { status?: number }).status) throw error;
    throw fail("Invalid scoped credential backup");
  }
}

function snapshot(dataDir: string, scope: CredentialRecoveryScope): Archive {
  scopeSchema.parse(scope);
  const current = vaultAt(dataDir), members = membersAt(dataDir);
  const credentials = Object.fromEntries(Object.entries(current.credentials ?? {}).filter(([, record]) => belongs(record, scope, dataDir)));
  const vault: Vault = scope.kind === "team" ? { ...current, github: undefined, credentials }
    : { version: 1, logins: [], credentials, ...(current.github?.[scope.person] ? { github: { [scope.person]: current.github[scope.person] } } : {}) };
  const files: Archive["files"] = {};
  for (const name of metadataFiles(scope)) {
    const bytes = bytesAt(dataDir, name);
    if (!bytes) { files[name] = null; continue; }
    if (scope.kind === "team" && name === "config.json") {
      const config = jsonAt(dataDir, name)!;
      files[name] = Buffer.from(JSON.stringify(Object.fromEntries(SECTIONS.filter(section => Object.hasOwn(config, section)).map(section => [section, config[section]])))).toString("base64");
    } else if (scope.kind === "member" && MEMBER_FILES.some(file => name === `people-connections/${file}`)) {
      const metadata = jsonAt(dataDir, name)!;
      const people = name.endsWith("/people.json") ? metadata : metadata.people ?? {};
      const own = Object.hasOwn(people, scope.person) ? { [scope.person]: people[scope.person] } : {};
      if (!Object.keys(own).length) { files[name] = null; continue; }
      files[name] = Buffer.from(JSON.stringify(name.endsWith("/people.json") ? own : { ...metadata, people: own, ...(metadata.removals ? { removals: [] } : {}) })).toString("base64");
    } else files[name] = bytes.toString("base64");
  }
  return validate({ version: 2, scope, vault, members: { version: 1, secrets: scope.kind === "member" ? members.secrets.filter(record => record.person === scope.person) : [] }, files }, scope, dataDir);
}

export async function exportScopedCredentialBackup(dataDir: string, scope: CredentialRecoveryScope, password: string): Promise<Buffer> {
  return sealCredentialArchive(snapshot(dataDir, scope), password);
}
export async function openScopedCredentialBackup(dataDir: string, scope: CredentialRecoveryScope, bytes: Buffer, password: string): Promise<Archive> {
  return validate(await openCredentialArchive(bytes, password), scope, dataDir);
}
export function previewScopedCredentialBackup(dataDir: string, scope: CredentialRecoveryScope, archive: Archive) {
  const checked = validate(archive, scope, dataDir), current = snapshot(dataDir, scope);
  const config = scope.kind === "team" ? JSON.parse(Buffer.from(checked.files["config.json"] ?? "e30=", "base64").toString("utf8")) : {};
  const ownKeys = scope.kind === "member" && checked.files["people-connections/mcp-keys.json"] ? JSON.parse(Buffer.from(checked.files["people-connections/mcp-keys.json"]!, "base64").toString("utf8")).people?.[scope.person]?.servers ?? {} : {};
  return { scope: scope.kind, files: Object.keys(checked.files), credentials: Object.keys(checked.vault.credentials ?? {}).length + (checked.vault.secrets?.length ?? 0) + checked.members.secrets.length,
    modelConnections: Object.keys(config.instances ?? {}), mcpServers: Object.keys(scope.kind === "team" ? config.mcpServers ?? {} : ownKeys),
    providers: SECTIONS.filter(name => name !== "instances" && name !== "mcpServers" && config[name]), revision: createHash("sha256").update(JSON.stringify(current)).digest("hex"),
    conflicts: Object.keys(current.vault.credentials ?? {}).length || current.vault.logins.length || current.vault.secrets?.length || current.members.secrets.length || Object.values(current.files).some(value => value !== null) ? [scope.kind] : [], restartRequired: scope.kind === "team" };
}

function writeFiles(dataDir: string, files: Record<string, string | null>): void {
  for (const [name, value] of Object.entries(files)) {
    const file = pathAt(dataDir, name);
    if (value === null) rmSync(file, { force: true });
    else { mkdirSync(dirname(file), { recursive: true, mode: 0o700 }); writeFileAtomic(file, Buffer.from(value, "base64"), { mode: 0o600 }); }
  }
}
function replacement(dataDir: string, scope: CredentialRecoveryScope, archive: Archive): Record<string, string | null> {
  const current = vaultAt(dataDir), incoming = archive.vault;
  const kept = Object.fromEntries(Object.entries(current.credentials ?? {}).filter(([, record]) => !belongs(record, scope, dataDir)));
  const privateSecrets = membersAt(dataDir).secrets.filter(record => scope.kind === "team" || record.person !== scope.person);
  const otherIds = new Set([...privateSecrets.map(record => record.id), ...current.logins.map(record => record.id), ...current.secrets?.map(record => record.id) ?? [], ...Object.keys(kept)]);
  if (Object.keys(incoming.credentials ?? {}).some(id => otherIds.has(id))) throw fail("A credential identifier belongs to another scope");
  if (scope.kind === "team") {
    const privateIds = new Set(privateSecrets.map(record => record.id));
    if ([...incoming.logins, ...incoming.secrets ?? []].some(record => privateIds.has(record.id))) throw fail("A secret identifier belongs to another scope");
    const publicIds = new Set([...Object.keys(incoming.credentials ?? {}), ...Object.keys(incoming.mcpCredentials ?? {}), ...incoming.secrets?.map(record => record.id) ?? []]);
    if (Object.values(incoming.mcpKeys ?? {}).some(ids => ids.some(id => !publicIds.has(id)))) throw fail("A key grant refers to data outside the restored scope");
  }
  const vault: Vault = scope.kind === "team" ? { ...incoming, credentials: { ...incoming.credentials, ...kept }, github: current.github }
    : { ...current, credentials: { ...kept, ...incoming.credentials }, github: { ...Object.fromEntries(Object.entries(current.github ?? {}).filter(([person]) => person !== scope.person)), ...incoming.github } };
  const key = workspaceVaultKey(dataDir, true)!;
  const files: Record<string, string | null> = { [LOGINS_FILE]: encryptBrowserState(JSON.stringify(vault), key).toString("base64") };
  if (scope.kind === "member") {
    const currentMembers = membersAt(dataDir), other = currentMembers.secrets.filter(record => record.person !== scope.person);
    const otherIds = new Set([...other.map(record => record.id), ...current.secrets?.map(record => record.id) ?? []]);
    if (archive.members.secrets.some(record => otherIds.has(record.id))) throw fail("A secret identifier belongs to another scope");
    files[MEMBER_SECRETS_FILE] = encryptBrowserState(JSON.stringify({ version: 1, secrets: [...other, ...archive.members.secrets] }), key).toString("base64");
  }
  for (const [name, value] of Object.entries(archive.files)) {
    if (scope.kind === "team" && name === "config.json") {
      const currentConfig = jsonAt(dataDir, name) ?? {};
      const imported = value === null ? {} : JSON.parse(Buffer.from(value, "base64").toString("utf8"));
      files[name] = Buffer.from(JSON.stringify({ ...Object.fromEntries(Object.entries(currentConfig).filter(([section]) => !SECTIONS.includes(section))), ...imported })).toString("base64");
    } else if (scope.kind === "member" && MEMBER_FILES.some(file => name === `people-connections/${file}`)) {
      const currentMetadata = jsonAt(dataDir, name) ?? {};
      const imported = value === null ? {} : JSON.parse(Buffer.from(value, "base64").toString("utf8"));
      const plainPeople = name.endsWith("/people.json");
      if (value === null && !bytesAt(dataDir, name)) { files[name] = null; continue; }
      const people = Object.fromEntries(Object.entries(plainPeople ? currentMetadata : currentMetadata.people ?? {}).filter(([person]) => person !== scope.person));
      const own = plainPeople ? imported : imported.people ?? {};
      if (Object.keys(own).length && !plainPeople && ["brokerUrl", "keyMark"].some(field => currentMetadata[field] && imported[field] !== currentMetadata[field])) throw fail("The connection provider changed; reconnect before importing these member credentials");
      const merged = plainPeople ? { ...people, ...own } : { ...imported, ...currentMetadata, people: { ...people, ...own } };
      files[name] = Buffer.from(JSON.stringify(merged)).toString("base64");
    } else files[name] = value;
  }
  return files;
}

const journalSchema = z.object({ version: z.literal(2), scope: scopeSchema, state: z.enum(["prepared", "committed"]), files: z.record(z.string(), z.string().nullable()), before: z.unknown() }).strict();
export function importScopedCredentialBackup(dataDir: string, scope: CredentialRecoveryScope, archive: Archive, replace = false, rollback = false, expectedRevision?: string): void {
  const checked = validate(archive, scope, dataDir);
  const preview = previewScopedCredentialBackup(dataDir, scope, checked);
  if (expectedRevision !== undefined && preview.revision !== expectedRevision) throw fail("Credentials changed since the preview; preview the backup again before replacing them");
  if (!replace && preview.conflicts.length) throw fail("Credentials already exist; preview the backup and explicitly replace this scope");
  const key = workspaceVaultKey(dataDir, true)!, before = snapshot(dataDir, scope), next = replacement(dataDir, scope, checked);
  const files = Object.fromEntries(physicalFiles(scope).map(name => [name, bytesAt(dataDir, name)?.toString("base64") ?? null]));
  const journal = { version: 2, scope, state: "prepared", files, before };
  const file = pathAt(dataDir, journalName(scope));
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  writeFileAtomic(file, encryptBrowserState(JSON.stringify(journal), key), { mode: 0o600 });
  try {
    writeFiles(dataDir, next);
    if (rollback) rmSync(file, { force: true });
    else writeFileAtomic(file, encryptBrowserState(JSON.stringify({ ...journal, state: "committed" }), key), { mode: 0o600 });
  } catch (error) {
    try { writeFiles(dataDir, files); rmSync(file, { force: true }); }
    catch { throw Object.assign(fail("Credential recovery must finish before the workspace can continue"), { status: 503, recoveryRequired: true }); }
    throw error;
  }
}
export function rollbackScopedCredentialImport(dataDir: string, scope: CredentialRecoveryScope): boolean {
  const bytes = bytesAt(dataDir, journalName(scope));
  if (!bytes) return false;
  const journal = journalSchema.parse(JSON.parse(decryptBrowserState(bytes, workspaceVaultKey(dataDir, false)!)));
  if (!sameScope(journal.scope, scope) || journal.state !== "committed") throw fail("This recovery belongs to another scope or is incomplete");
  importScopedCredentialBackup(dataDir, scope, validate(journal.before, scope, dataDir), true, true);
  return true;
}
export function recoverScopedCredentialImports(dataDir: string): void {
  if (!existsSync(dataDir)) return;
  for (const name of readdirSync(dataDir).filter(name => /^\.credential-recovery\.enc\.(?:team|member\.p_[\w-]{22})$/u.test(name))) {
    const journal = journalSchema.parse(JSON.parse(decryptBrowserState(bytesAt(dataDir, name)!, workspaceVaultKey(dataDir, false)!)));
    if (name !== journalName(journal.scope) || Object.keys(journal.files).some(file => !physicalFiles(journal.scope).includes(file))) throw fail("Invalid credential recovery journal");
    if (journal.state === "committed") continue;
    writeFiles(dataDir, journal.files); rmSync(pathAt(dataDir, name), { force: true });
  }
}
