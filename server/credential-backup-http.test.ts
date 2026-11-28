import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, expect, it, vi } from "vitest";
import { createCredentialBackupRoutes } from "./credential-backup-http.ts";
import type { RequestAuth } from "./request-auth.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const owner: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
function fixture(auth: RequestAuth, personal = true, address = "127.0.0.1", authorized = () => true) {
  const dataDir = mkdtempSync(join(tmpdir(), "ai-bot-recovery-http-")); dirs.push(dataDir);
  let status = 0, body = "";
  const readBody = vi.fn(async () => ({ password: "fixture-backup-password" }));
  const exclusive = vi.fn();
  const route = createCredentialBackupRoutes({ dataDir, personal, authorized, exclusive: async work => { exclusive(); return work(); }, readBody });
  const request = { method: "POST", socket: { remoteAddress: address } } as IncomingMessage;
  const response = { writeHead: (code: number) => { status = code; }, end: (value: string) => { body = value; } } as unknown as ServerResponse;
  return { run: () => route(request, response, "/api/credentials/export", auth), readBody, exclusive, result: () => ({ status, body: JSON.parse(body) }) };
}

it("refuses hosted workspaces, service callers, companions, remote callers and clients before reading the password", async () => {
  for (const item of [fixture(owner, false), fixture({ ...owner, trust: "service" }), fixture({ ...owner, companionDevice: "fixture-phone" }),
    fixture(owner, true, "192.0.2.1"), fixture({ kind: "loopback", scopes: ["client"] }), fixture(owner, true, "127.0.0.1", () => false)]) {
    await item.run(); expect(item.result().status).toBe(403); expect(item.readBody).not.toHaveBeenCalled(); expect(item.exclusive).not.toHaveBeenCalled();
  }
});

it("rechecks the owner's authorization inside the quiet-workspace gate", async () => {
  let checks = 0;
  const item = fixture(owner, true, "127.0.0.1", () => ++checks < 3);
  await item.run(); expect(item.result().status).toBe(403); expect(item.result().body).not.toHaveProperty("backup");
});

it("never returns internal parser fragments or passwords when recovery fails", async () => {
  const item = fixture(owner);
  item.readBody.mockRejectedValue(new Error("fixture-sensitive-password"));
  await item.run(); expect(item.result().status).toBe(500); expect(JSON.stringify(item.result())).not.toContain("fixture-sensitive-password");
});
