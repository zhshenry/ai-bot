import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openCredentialArchive } from "./credential-backup.ts";
import { workspaceCredentials } from "./credential-store.ts";
import { McpOAuthStore } from "./mcp-oauth-store.ts";
import { personKey } from "./person-key.ts";
import { exportScopedCredentialBackup, importScopedCredentialBackup, openScopedCredentialBackup, previewScopedCredentialBackup, recoverScopedCredentialImports, rollbackScopedCredentialImport, type CredentialRecoveryScope } from "./scoped-credential-backup.ts";
import { PeopleConnections } from "./team-connections.ts";
import * as atomic from "./atomic.ts";
import { decryptBrowserState, encryptBrowserState } from "./secret-cipher.ts";
import { workspaceVaultKey } from "./vault-key.ts";

const dirs: string[] = [];
afterEach(() => { vi.restoreAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const password = "fixture-scoped-backup-password", team: CredentialRecoveryScope = { kind: "team", teamId: "fixture-team" };
const alice = personKey({ id: "", email: "alice@example.test" }), bob = personKey({ id: "", email: "bob@example.test" });
const member = (person: string): CredentialRecoveryScope => ({ kind: "member", teamId: team.teamId, person });
const url = "https://notes.example.test/mcp";
function fixture(label: string) {
  const dir = mkdtempSync(join(tmpdir(), "ai-bot-scoped-recovery-")); dirs.push(dir);
  const credentials = workspaceCredentials(dir);
  const config = credentials.protectConfig({ profile: { name: label }, tts: { geminiKey: `fixture-${label}-team-key` } });
  writeFileSync(join(dir, "config.json"), JSON.stringify(config));
  const people = new PeopleConnections({ dataDir: dir, clients: () => undefined, isOwnerLive: () => true });
  for (const person of [alice, bob]) {
    people.putKey(person, `${person}@example.test`, "notes", { url, header: "Authorization", value: `Bearer fixture-${label}-${person}-mcp` });
    credentials.vault.saveSecret({ name: "private", value: `fixture-${label}-${person}-secret`, bots: "all", source: "settings", person });
    credentials.vault.setGithubToken(person, { token: `fixture-${label}-${person}-github`, login: "fixture" });
    new McpOAuthStore(join(dir, "people-connections", "mcp-oauth", `${person}.json`), credentials).put("notes", { url, state: "signed-in", tokens: { access: `fixture-${label}-${person}-access`, refresh: `fixture-${label}-${person}-refresh` } });
  }
  return { dir, credentials, people };
}

describe("scoped credential recovery", () => {
  it("exports only shared credentials for an administrator and only the current member's credentials for a member", async () => {
    const source = fixture("source");
    const teamBytes = await exportScopedCredentialBackup(source.dir, team, password);
    const shared = JSON.stringify(await openCredentialArchive(teamBytes, password));
    expect(shared).toContain("fixture-source-team-key");
    for (const person of [alice, bob]) expect(shared).not.toContain(`fixture-source-${person}`);
    const ownBytes = await exportScopedCredentialBackup(source.dir, member(alice), password);
    const own = JSON.stringify(await openCredentialArchive(ownBytes, password));
    expect(own).toContain(`fixture-source-${alice}`);
    expect(own).not.toContain(`fixture-source-${bob}`); expect(own).not.toContain("fixture-source-team-key");
    await expect(openScopedCredentialBackup(source.dir, member(bob), ownBytes, password)).rejects.toThrow("another team or member");
    await expect(openScopedCredentialBackup(source.dir, { ...team, teamId: "other-team" }, teamBytes, password)).rejects.toThrow("another team or member");
  });

  it("restores the team's configuration while preserving member keys, GitHub tokens and private secrets", async () => {
    const source = fixture("source"), dest = fixture("dest");
    const archive = await openScopedCredentialBackup(dest.dir, team, await exportScopedCredentialBackup(source.dir, team, password), password);
    expect(() => importScopedCredentialBackup(dest.dir, team, archive)).toThrow("explicitly replace");
    importScopedCredentialBackup(dest.dir, team, archive, true);
    const config = JSON.parse(readFileSync(join(dest.dir, "config.json"), "utf8"));
    expect(dest.credentials.resolveProviders(config).tts.geminiKey).toBe("fixture-source-team-key");
    expect(config.profile.name).toBe("dest");
    expect(dest.people.key(bob, "notes", url)?.value).toBe(`Bearer fixture-dest-${bob}-mcp`);
    expect(dest.credentials.vault.secretValues()).toContain(`fixture-dest-${alice}-secret`);
    expect(dest.credentials.vault.secretValues()).toContain(`fixture-dest-${bob}-github`);
    expect(rollbackScopedCredentialImport(dest.dir, team)).toBe(true);
    expect(dest.credentials.resolveProviders(JSON.parse(readFileSync(join(dest.dir, "config.json"), "utf8"))).tts.geminiKey).toBe("fixture-dest-team-key");
  });

  it("restores and rolls back one member without overwriting later changes made by another member", async () => {
    const source = fixture("source"), dest = fixture("dest"), scope = member(alice);
    const archive = await openScopedCredentialBackup(dest.dir, scope, await exportScopedCredentialBackup(source.dir, scope, password), password);
    importScopedCredentialBackup(dest.dir, scope, archive, true);
    expect(dest.people.key(alice, "notes", url)?.value).toBe(`Bearer fixture-source-${alice}-mcp`);
    expect(dest.people.key(bob, "notes", url)?.value).toBe(`Bearer fixture-dest-${bob}-mcp`);
    expect(dest.credentials.vault.secretValues()).toContain(`fixture-source-${alice}-secret`);
    expect(new McpOAuthStore(join(dest.dir, "people-connections", "mcp-oauth", `${alice}.json`), dest.credentials).get("notes", url)?.tokens?.refresh).toBe(`fixture-source-${alice}-refresh`);
    dest.people.putKey(bob, "bob@example.test", "notes", { url, header: "Authorization", value: "Bearer fixture-bob-later" });
    expect(rollbackScopedCredentialImport(dest.dir, scope)).toBe(true);
    expect(dest.people.key(alice, "notes", url)?.value).toBe(`Bearer fixture-dest-${alice}-mcp`);
    expect(dest.people.key(bob, "notes", url)?.value).toBe("Bearer fixture-bob-later");
  });

  it("rejects archives with another member's record, path traversal, or a colliding private identifier", async () => {
    const source = fixture("source"), dest = fixture("dest"), scope = member(alice);
    const archive = await openScopedCredentialBackup(dest.dir, scope, await exportScopedCredentialBackup(source.dir, scope, password), password);
    const changed = structuredClone(archive);
    changed.members.secrets[0].person = bob;
    expect(() => importScopedCredentialBackup(dest.dir, scope, changed, true)).toThrow("Invalid scoped");
    expect(() => importScopedCredentialBackup(dest.dir, scope, { ...archive, files: { ...archive.files, "../outside": "e30=" } }, true)).toThrow("Invalid scoped");
    const collision = structuredClone(archive);
    const ref = JSON.parse(readFileSync(join(dest.dir, "people-connections", "mcp-keys.json"), "utf8")).people[bob].servers.notes.value.slice("credential:".length);
    collision.vault.credentials = { [ref]: Object.values(archive.vault.credentials!)[0] };
    collision.files = Object.fromEntries(Object.keys(collision.files).map(name => [name, null]));
    expect(() => importScopedCredentialBackup(dest.dir, scope, collision, true)).toThrow("another scope");
  });

  it("does not turn absent member metadata into an invalid connection file", async () => {
    const source = fixture("source"), dest = mkdtempSync(join(tmpdir(), "ai-bot-empty-member-")); dirs.push(dest);
    const scope = member(alice), archive = await openScopedCredentialBackup(dest, scope, await exportScopedCredentialBackup(source.dir, scope, password), password);
    importScopedCredentialBackup(dest, scope, archive);
    const people = new PeopleConnections({ dataDir: dest, clients: () => undefined, isOwnerLive: () => true });
    expect(people.key(alice, "notes", url)?.value).toBe(`Bearer fixture-source-${alice}-mcp`);
  });

  it("rejects a stale confirmation when the member changes their connection after preview", async () => {
    const source = fixture("source"), dest = fixture("dest"), scope = member(alice);
    const archive = await openScopedCredentialBackup(dest.dir, scope, await exportScopedCredentialBackup(source.dir, scope, password), password);
    const preview = previewScopedCredentialBackup(dest.dir, scope, archive);
    dest.people.putKey(alice, "alice@example.test", "notes", { url, header: "Authorization", value: "Bearer fixture-newer-value" });
    expect(() => importScopedCredentialBackup(dest.dir, scope, archive, true, false, preview.revision)).toThrow("changed since the preview");
    expect(dest.people.key(alice, "notes", url)?.value).toBe("Bearer fixture-newer-value");
  });

  it("restores the previous files if a member import fails after writing its vault", async () => {
    const source = fixture("source"), dest = fixture("dest"), scope = member(alice);
    const archive = await openScopedCredentialBackup(dest.dir, scope, await exportScopedCredentialBackup(source.dir, scope, password), password);
    const write = atomic.writeFileAtomic;
    let failed = false;
    vi.spyOn(atomic, "writeFileAtomic").mockImplementation((path, ...args) => {
      if (!failed && path === join(dest.dir, "people-connections", "mcp-keys.json")) { failed = true; throw new Error("fixture write failure"); }
      return write(path, ...args);
    });
    expect(() => importScopedCredentialBackup(dest.dir, scope, archive, true)).toThrow("fixture write failure");
    expect(dest.people.key(alice, "notes", url)?.value).toBe(`Bearer fixture-dest-${alice}-mcp`);
    expect(dest.credentials.vault.secretValues()).toContain(`fixture-dest-${alice}-secret`);
    expect(dest.credentials.vault.secretValues()).not.toContain(`fixture-source-${alice}-secret`);
  });

  it("recovers an interrupted member transaction before any connections are read at startup", async () => {
    const source = fixture("source"), dest = fixture("dest"), scope = member(alice);
    const archive = await openScopedCredentialBackup(dest.dir, scope, await exportScopedCredentialBackup(source.dir, scope, password), password);
    importScopedCredentialBackup(dest.dir, scope, archive, true);
    const key = workspaceVaultKey(dest.dir, false)!, file = join(dest.dir, `.credential-recovery.enc.member.${alice}`);
    const journal = JSON.parse(decryptBrowserState(readFileSync(file), key));
    journal.state = "prepared";
    writeFileSync(file, encryptBrowserState(JSON.stringify(journal), key));
    recoverScopedCredentialImports(dest.dir);
    expect(dest.people.key(alice, "notes", url)?.value).toBe(`Bearer fixture-dest-${alice}-mcp`);
    expect(dest.people.key(bob, "notes", url)?.value).toBe(`Bearer fixture-dest-${bob}-mcp`);
    expect(rollbackScopedCredentialImport(dest.dir, scope)).toBe(false);
  });
});
