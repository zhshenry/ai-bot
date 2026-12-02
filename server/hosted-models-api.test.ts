import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { freePortBlock } from "./testing/ports.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { SessionRegistry } from "./sessions.ts";
import { remoteWorkspaceRefusal } from "../shared/retired-workspaces.ts";

const root = resolve(import.meta.dirname, "..");
const modelToken = `aibot_workspace_${"s".repeat(43)}`;
const modelGrants = {
  AI_BOT_HOSTED_MODELS: JSON.stringify({ anthropic: ["fixture-model"], openai: ["fixture-model"], openrouter: ["fixture/model"] }),
  AI_BOT_HOSTED_MODEL_TOKEN: modelToken, AI_BOT_HOSTED_CLAUDE_CLI: "fixture-cli-must-not-run", AI_BOT_HOSTED_CODEX_CLI: "fixture-cli-must-not-run",
};
let home: string, port: number, token: string, child: ChildProcess | undefined, log = "";
let legacyEnv: NodeJS.ProcessEnv;

function call(method: string, path: string, body?: object) {
  return new Promise<{ status: number; body: any; headers: Record<string, unknown> }>((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port, path, method, agent: false, headers: path === "/api/health" ? {} : {
      host: "workspace.example.test", "x-forwarded-for": "203.0.113.8", "x-forwarded-proto": "https",
      authorization: `Bearer ${token}`, "content-type": "application/json",
    } }, response => {
      let text = "";
      response.on("data", chunk => text += chunk);
      response.on("end", () => resolve({ status: response.statusCode!, body: JSON.parse(text), headers: response.headers }));
    });
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "aibot-retired-hosted-models-"));
  const data = join(home, "data"), layer = join(home, "legacy-layer");
  mkdirSync(data); mkdirSync(join(layer, "server"), { recursive: true });
  writeFileSync(join(data, "config.json"), JSON.stringify({ features: { smartSetupChoices: false } }));
  writeFileSync(join(layer, "server/index.ts"), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(home, "loaded"))}, 'unexpected'); export function register() { return { features: ['admin'] }; }`);
  token = new SessionRegistry({ file: join(data, "sessions.json") }).issue({ label: "Historical model admin", scopes: ["admin", "client"] }).token;
  port = await freePortBlock([0, 1]);
  legacyEnv = {
    PATH: dirname(process.execPath), ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    HOME: home, USERPROFILE: home, APPDATA: join(home, "appdata"), LOCALAPPDATA: join(home, "localappdata"),
    TEMP: home, TMP: home, AI_BOT_DATA_DIR: data, AI_BOT_PORT: String(port), AI_BOT_WEBHOOK_PORT: String(port + 1),
    AI_BOT_ENTERPRISE_DIR: layer, AI_BOT_LICENSE_KEY: "retired-model-fixture-only",
    AI_BOT_ADMIN_URL: "https://admin.example.test",
    AI_BOT_PUBLIC_URL: "https://workspace.example.test", AI_BOT_LOOPBACK_TRUST: "owner",
  };
  child = spawn(process.execPath, [join(root, "server/index.ts")], {
    cwd: root, env: legacyEnv, stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout!.on("data", chunk => log += chunk);
  child.stderr!.on("data", chunk => log += chunk);
  await vi.waitFor(async () => {
    if (child!.exitCode !== null) throw new Error(log);
    expect((await call("GET", "/api/health")).status).toBe(200);
  }, { timeout: 30_000 });
}, 35_000);

afterAll(async () => {
  await waitForExit(child, { signal: "SIGTERM" });
  if (home) await removeTempDir(home);
});

it.each([
  [{ AI_BOT_ADMIN_WORKSPACE: "fixture", AI_BOT_ADMIN_MEMBERSHIP: "portal" }, remoteWorkspaceRefusal.error],
  [{}, "Hosted model access requires complete portal-managed configuration."],
] as const)("rejects hosted model grants before loading a license adapter (%j)", async (identity, reason) => {
  const data = mkdtempSync(join(home, "grant-"));
  const grantPort = await freePortBlock([0, 1]);
  const result = spawnSync(process.execPath, [join(root, "server/index.ts")], {
    cwd: root, env: { ...legacyEnv, ...modelGrants, ...identity, AI_BOT_DATA_DIR: data,
      AI_BOT_PORT: String(grantPort), AI_BOT_WEBHOOK_PORT: String(grantPort + 1) },
    encoding: "utf8", timeout: 15_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(reason);
  expect(result.stderr).not.toContain(modelToken);
  expect(existsSync(join(home, "loaded"))).toBe(false);
});

it.each([
  ["GET", "/api/instances"], ["GET", "/api/config"], ["GET", "/api/health/hosted"],
  ["POST", "/api/bots"], ["PATCH", "/api/bots/old/model"], ["PATCH", "/api/bots/old"],
  ["PATCH", "/api/bots/old/tasks/old-thread"], ["PUT", "/api/config"],
  ["POST", "/api/instances/claude/claude-login"], ["POST", "/api/instances/codex/codex-login"],
] as const)("a legacy admin session cannot reopen %s %s on a partially configured host", async (method, path) => {
  const response = await call(method, path, method === "GET" ? undefined : {
    name: "Must not activate hosted models", modelSelection: { instanceId: "claude", model: "fixture-model" },
  });
  expect(response).toMatchObject({ status: 503, body: { code: "enterprise_hosting_retired" } });
  expect(JSON.stringify(response)).not.toContain(modelToken);
  expect(JSON.stringify(response)).not.toContain("/api/gateway/");
});

it("does not load a historical license adapter on a partially configured host", () => {
  expect(existsSync(join(home, "loaded"))).toBe(false);
  expect(log).not.toContain("enterprise edition for");
});

it("keeps liveness available without advertising an enabled hosted model API", async () => {
  const response = await call("GET", "/api/health");
  expect(response.status).toBe(200);
  expect(response.body.app).toBe("ai-bot");
  expect(response.body.capabilities.sharedWorkspaceFullAccess).toBeUndefined();
  expect(response.headers).not.toHaveProperty("x-ai-bot-hosted-model-policy");
  expect(JSON.stringify(response)).not.toContain(modelToken);
});
