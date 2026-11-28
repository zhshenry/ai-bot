import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, expect, it, vi } from "vitest";
import { createCredentialBackupRoutes } from "./credential-backup-http.ts";
import { openCredentialArchive } from "./credential-backup.ts";
import { workspaceCredentials } from "./credential-store.ts";
import { personKey } from "./person-key.ts";
import { requiredScope, serviceAllowed, type RequestAuth } from "./request-auth.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const auth = (admin = false, token = false): RequestAuth => ({ kind: "session", session: { id: "fixture-session", email: "alice@example.test", token } as never, scopes: admin ? ["admin", "client"] : ["client"], via: "cookie" });
const alice = personKey({ id: "", email: "alice@example.test" }), bob = personKey({ id: "", email: "bob@example.test" });
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "ai-bot-team-http-")); dirs.push(dir);
  const credentials = workspaceCredentials(dir);
  credentials.save("fixture-alice-private", { kind: "member-app", owner: alice, target: "https://apps.example.test", field: "token" });
  credentials.save("fixture-bob-private", { kind: "member-app", owner: bob, target: "https://apps.example.test", field: "token" });
  credentials.save("fixture-team-key", { kind: "provider", owner: "tts/key", target: '["",""]', field: "key" });
  let live = true;
  const prepare = vi.fn(), changed = vi.fn();
  const run = async (who: RequestAuth, action: string, body: unknown = {}, remote = "127.0.0.1") => {
    let status = 0, result = "";
    const req = { method: action === "status" ? "GET" : "POST", socket: { remoteAddress: remote }, headers: {} } as IncomingMessage;
    const res = { writeHead: (code: number) => { status = code; }, end: (value: string) => { result = value; } } as unknown as ServerResponse;
    const routes = createCredentialBackupRoutes({ dataDir: dir, personal: false, authorized: (_req, current) => live && current.scopes.includes("admin"), exclusive: async work => work(), readBody: async () => body,
      team: { id: "fixture-team", person: current => current.kind === "session" ? alice : null, authorized: () => live, prepare, changed }, status: () => ({ busy: false, pendingRestore: false }) });
    await routes(req, res, `/api/credentials/${action}`, who);
    return { status, body: JSON.parse(result) as Record<string, any> };
  };
  return { dir, run, prepare, changed, revoke: () => { live = false; } };
}

it("offers shared and own recovery to admins, and own recovery only to members", async () => {
  const test = fixture();
  expect((await test.run(auth(true), "status")).body.scopes).toEqual(["team", "member"]);
  expect((await test.run(auth(), "status")).body.scopes).toEqual(["member"]);
  expect((await test.run(auth(), "export", { scope: "team", password: "fixture-backup-password" })).status).toBe(403);
  expect((await test.run(auth(true, true), "status")).status).toBe(403);
  expect((await test.run(auth(), "status", {}, "192.0.2.1")).status).toBe(403);
  test.revoke(); expect((await test.run(auth(true), "status")).status).toBe(403);
});

it("binds member export to the authenticated person, ignoring a requested other member", async () => {
  const test = fixture(), password = "fixture-backup-password";
  const result = await test.run(auth(), "export", { scope: "member", person: bob, password });
  expect(result.status).toBe(200);
  const plain = JSON.stringify(await openCredentialArchive(Buffer.from(result.body.backup, "base64"), password));
  expect(plain).toContain("fixture-alice-private"); expect(plain).not.toContain("fixture-bob-private"); expect(plain).not.toContain("fixture-team-key");
});

it("does not export any member's private token in the administrator's shared backup", async () => {
  const test = fixture(), password = "fixture-backup-password";
  const result = await test.run(auth(true), "export", { scope: "team", password });
  const plain = JSON.stringify(await openCredentialArchive(Buffer.from(result.body.backup, "base64"), password));
  expect(plain).toContain("fixture-team-key"); expect(plain).not.toContain("fixture-alice-private"); expect(plain).not.toContain("fixture-bob-private");
  expect(requiredScope("POST", "/api/credentials/import")).toBe("client");
  expect(requiredScope("POST", "/api/credentials/restart")).toBe("admin");
  expect(serviceAllowed("POST", "/api/credentials/export")).toBe(false);
});
