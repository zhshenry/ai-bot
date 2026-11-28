import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { McpOAuthStore } from "./mcp-oauth-store.ts";
import { CredentialStore, oauthCredentialScope } from "./credential-store.ts";
import { HeldSecrets, TEAM_READER, VaultStore } from "./vault-store.ts";

const URL_A = "https://mcp.example.com/mcp";
let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mcp-oauth-store-"));
  file = join(dir, "mcp-oauth.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("McpOAuthStore", () => {
  it("writes an owner-only file and reads a record back", () => {
    const store = new McpOAuthStore(file);
    store.put("docs", { url: URL_A, state: "signed-in", clientId: "c1", tokens: { access: "at", refresh: "rt", expiresAt: 5 } });
    // Windows has no POSIX permission bits; stat reports 0o666 there.
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(new McpOAuthStore(file).get("docs", URL_A)).toEqual({ url: URL_A, state: "signed-in", clientId: "c1", tokens: { access: "at", refresh: "rt", expiresAt: 5 } });
  });

  it("does not hand a record to a different URL", () => {
    const store = new McpOAuthStore(file);
    store.put("docs", { url: URL_A, state: "signed-in", tokens: { access: "at" } });
    expect(store.get("docs", "https://evil.example.com/mcp")).toBeUndefined();
  });

  it("deletes a record", () => {
    const store = new McpOAuthStore(file);
    store.put("docs", { url: URL_A, state: "needs-sign-in" });
    store.delete("docs");
    expect(store.get("docs", URL_A)).toBeUndefined();
  });

  it("refuses a corrupt file instead of replacing its saved credentials", () => {
    writeFileSync(file, "{not json", { mode: 0o600 });
    expect(() => new McpOAuthStore(file)).toThrow("invalid JSON");
    expect(readFileSync(file, "utf8")).toBe("{not json");
    const incomplete = JSON.stringify({ credentialStoreVersion: 1 });
    writeFileSync(file, incomplete);
    expect(() => new McpOAuthStore(file)).toThrow("unsupported credential format");
    expect(readFileSync(file, "utf8")).toBe(incomplete);
  });

  it("migrates legacy OAuth tokens, issued client secrets and spent refresh markers together", () => {
    const credentials = new CredentialStore(new VaultStore({ dataDir: dir }));
    const record = { url: URL_A, state: "signed-in", clientSecret: "fixture-issued-secret", tokens: { access: "fixture-access-token", refresh: "fixture-refresh-token" } };
    writeFileSync(file, JSON.stringify({ servers: { docs: record }, spentRefresh: { docs: "fixture-spent-token" } }));
    const store = new McpOAuthStore(file, credentials);
    expect(store.get("docs", URL_A)).toEqual(record);
    expect(store.spentRefreshFor("docs")).toBe("fixture-spent-token");
    const marker = readFileSync(file, "utf8");
    expect(JSON.parse(marker)).toMatchObject({ credentialStoreVersion: 1, credentialRef: expect.stringMatching(/^credential:/u) });
    for (const value of ["fixture-issued-secret", "fixture-access-token", "fixture-refresh-token", "fixture-spent-token"]) {
      expect(marker).not.toContain(value);
      expect(readFileSync(join(dir, "logins.json.enc")).includes(Buffer.from(value))).toBe(false);
      expect(new HeldSecrets(credentials.vault).scrub(value)).not.toContain(value);
    }
    expect(credentials.vault.listSecrets(TEAM_READER)).toEqual([]);
    expect(new McpOAuthStore(file, new CredentialStore(new VaultStore({ dataDir: dir }))).get("docs", URL_A)).toEqual(record);
  });

  it("refreshes in place, reads other writers, and deletes revoked credentials", () => {
    const credentials = new CredentialStore(new VaultStore({ dataDir: dir }));
    const first = new McpOAuthStore(file, credentials), second = new McpOAuthStore(file, new CredentialStore(new VaultStore({ dataDir: dir })));
    first.put("docs", { url: URL_A, state: "signed-in", tokens: { access: "fixture-old-access", refresh: "fixture-old-refresh" } });
    const before = readFileSync(file, "utf8");
    second.markSpentRefresh("docs", "fixture-old-refresh");
    first.put("docs", { url: URL_A, state: "signed-in", tokens: { access: "fixture-new-access", refresh: "fixture-new-refresh" } });
    expect(second.get("docs", URL_A)?.tokens?.access).toBe("fixture-new-access");
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(first.spentRefreshFor("docs")).toBe("fixture-old-refresh");
    first.clearSpentRefresh("docs", "fixture-old-refresh"); first.delete("docs");
    expect(second.get("docs", URL_A)).toBeUndefined();
    expect(credentials.vault.secretValues().join(" ")).not.toMatch(/fixture-(old|new)-(access|refresh)/u);
  });

  it("refuses a copied or missing reference without replacing the pointer file", () => {
    const credentials = new CredentialStore(new VaultStore({ dataDir: dir }));
    new McpOAuthStore(file, credentials).put("docs", { url: URL_A, state: "signed-in", tokens: { access: "fixture-private-access" } });
    const marker = readFileSync(file, "utf8"), other = join(dir, "other-oauth.json");
    writeFileSync(other, marker);
    expect(() => new McpOAuthStore(other, credentials)).toThrow("another destination");
    credentials.forget("mcp-oauth", oauthCredentialScope(file, dir).owner);
    expect(() => new McpOAuthStore(file, credentials)).toThrow("missing");
    expect(readFileSync(file, "utf8")).toBe(marker);
  });

  it("keeps the credential binding when the complete unlocked workspace changes directory", () => {
    const credentials = new CredentialStore(new VaultStore({ dataDir: dir }));
    new McpOAuthStore(file, credentials).put("docs", { url: URL_A, state: "signed-in", tokens: { access: "fixture-moved-access" } });
    const moved = join(dir, "moved"); mkdirSync(moved);
    for (const name of ["mcp-oauth.json", "logins.json.enc", "logins-key"]) copyFileSync(join(dir, name), join(moved, name));
    const reopened = new McpOAuthStore(join(moved, "mcp-oauth.json"), new CredentialStore(new VaultStore({ dataDir: moved })));
    expect(reopened.get("docs", URL_A)?.tokens?.access).toBe("fixture-moved-access");
  });
});
