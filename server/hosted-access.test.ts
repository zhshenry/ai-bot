import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { freePortBlock } from "./testing/ports.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { SessionRegistry } from "./sessions.ts";

let child: ChildProcess | undefined;
let home: string;
let port: number;
let legacyToken: string;
let log = "";
const root = resolve(import.meta.dirname, "..");
const call = (path: string, method = "GET") => new Promise<{ status: number; body: any }>((resolve, reject) => {
  const req = request({ hostname: "127.0.0.1", port, path, method, headers: path === "/api/health" ? {} : { host: "workspace.example.test", "x-forwarded-for": "203.0.113.8", "x-forwarded-proto": "https", authorization: `Bearer ${legacyToken}` } }, res => {
    let body = "";
    res.on("data", chunk => body += chunk);
    res.on("end", () => resolve({ status: res.statusCode!, body: JSON.parse(body) }));
  });
  req.on("error", reject);
  req.end();
});

beforeAll(async () => {
  port = await freePortBlock([0, 1], 35_000, 5_000);
  home = mkdtempSync(join(tmpdir(), "ai-bot-retired-hosted-"));
  const data = join(home, "data"), layer = join(home, "legacy-layer");
  mkdirSync(data);
  mkdirSync(join(layer, "server"), { recursive: true });
  writeFileSync(join(data, "config.json"), JSON.stringify({ features: { smartSetupChoices: false } }));
  writeFileSync(join(layer, "server", "index.ts"), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(home, "loaded"))}, 'unexpected'); export function register() { return { customer: 'Legacy', features: ['admin'], expiresAt: null }; }`);
  legacyToken = new SessionRegistry({ file: join(data, "sessions.json") }).issue({ label: "Historical session", scopes: ["admin", "client"] }).token;
  child = spawn(process.execPath, ["--experimental-strip-types", join(root, "server/index.ts")], {
    cwd: root,
    env: {
      ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      HOME: home, USERPROFILE: home, AI_BOT_DATA_DIR: data, 
      AI_BOT_PORT: String(port), AI_BOT_WEBHOOK_PORT: String(port + 1),
      AI_BOT_BROWSER_CONNECTION: join(home, "browser-connection.json"),
      AI_BOT_ENTERPRISE_DIR: layer, AI_BOT_LICENSE_KEY: "retired-fixture-only",
      AI_BOT_ADMIN_URL: "https://admin.example.test", AI_BOT_ADMIN_WORKSPACE: "acme", AI_BOT_ADMIN_MEMBERSHIP: "portal",
      AI_BOT_PUBLIC_URL: "https://workspace.example.test", AI_BOT_SHARED_WORKSPACE_FULL_ACCESS: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", chunk => log += chunk);
  child.stderr?.on("data", chunk => log += chunk);
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(log);
    try { if ((await call("/api/health")).status === 200) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Retirement fixture failed to start: ${log}`);
}, 65_000);

afterAll(async () => {
  await waitForExit(child, { signal: "SIGTERM" });
  if (home) await removeTempDir(home);
});

it("keeps a minimal diagnostic health endpoint without restoring licensed capabilities", async () => {
  const response = await call("/api/health");
  expect(response.status).toBe(200);
  expect(response.body.app).toBe("ai-bot");
  expect(response.body.capabilities.sharedWorkspaceFullAccess).toBeUndefined();
});

it.each([
  ["GET", "/"], ["GET", "/api/health/hosted"],
  ["GET", "/api/auth/hosted/start"], ["GET", "/api/auth/hosted/callback?state=old&code=old"],
  ["POST", "/api/auth/pair"], ["POST", "/api/auth/pairing"],
  ["POST", "/api/auth/email/start"], ["POST", "/api/auth/email/verify"],
  ["GET", "/api/auth/session"], ["GET", "/api/auth/sessions"],
  ["GET", "/api/bots"], ["POST", "/api/bots"], ["GET", "/api/config"], ["GET", "/api/events"],
])("refuses retired hosting for %s %s even with historical admin credentials", async (method, path) => {
  expect(await call(path, method)).toMatchObject({ status: 503, body: { code: "enterprise_hosting_retired" } });
});

it("does not load the historical license module", () => {
  expect(existsSync(join(home, "loaded"))).toBe(false);
  expect(log).not.toContain("enterprise edition for");
});
