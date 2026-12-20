import { afterEach, expect, test } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { WorkBuddyApi, WorkBuddyError, workBuddyRequest } from "./workbuddy-api.ts";
import { WorkBuddyConnection } from "./workbuddy-connection.ts";
import { createWorkBuddyHost } from "./workbuddy-host.ts";
import { VaultStore } from "../vault-store.ts";
import { startFakeWorkBuddy } from "../testing/fake-workbuddy.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import type { StoredMcpServer } from "../mcp-registry.ts";
import { harnessMcpRequest } from "../harness-mcp-request.ts";
import { workBuddyRoutes } from "../routes/workbuddy.ts";
import { resolveCliSpawn } from "../env-path.ts";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
const signal = () => new AbortController().signal;
async function fixture() {
  const provider = await startFakeWorkBuddy(); cleanup.push(provider.close);
  const dir = mkdtempSync(join(tmpdir(), "aibot-workbuddy-")); cleanup.push(() => removeTempDir(dir));
  const servers: Record<string, StoredMcpServer> = {}, vault = new VaultStore({ dataDir: dir });
  const config = { add(name: string, value: StoredMcpServer) { servers[name] = value; return { status: 201, body: {} }; }, replace(name: string, value: StoredMcpServer) { servers[name] = value; return { status: 200, body: {} }; }, remove(name: string) { delete servers[name]; return { status: 200, body: {} }; } };
  const make = () => { const connection = new WorkBuddyConnection({ supported: true, dataDir: dir, vault, server: () => servers.workbuddy, config, api: new WorkBuddyApi(workBuddyRequest(provider.origin), Date.now, undefined, provider.origin) }); cleanup.push(() => connection.close()); return connection; };
  const connection = make();
  const login = async (target = connection) => { provider.state.approved = true; await target.authorize(randomUUID()); await expect.poll(async () => (await target.status()).connected).toBe(true); };
  return { provider, connection, login, dir, make, servers, vault };
}
test("browser authorization commits a verified account, seals secrets, and does not claim", async () => {
  const f = await fixture(); await f.login();
  expect(await f.connection.status()).toMatchObject({ connected: true, account: { id: "wb-fixture" }, checkin: { status: "ready", period: "2026-12-08" } });
  const visible = JSON.stringify([await f.connection.status(), f.servers, JSON.parse(readFileSync(join(f.dir, "workbuddy.json"), "utf8"))]);
  expect(visible).not.toMatch(/fixture-access|fixture-private-refresh|accessToken|refreshToken/);
  expect(readFileSync(join(f.dir, "logins.json.enc"), "utf8")).not.toContain("fixture-private-refresh"); expect(f.provider.state.claims).toBe(0);
});
test("cancelling before or during login prevents a late credential commit", async () => {
  const f = await fixture(), early = randomUUID(); f.connection.cancel(early);
  await expect(f.connection.authorize(early)).rejects.toMatchObject({ problem: "changed" });
  const id = randomUUID(); await f.connection.authorize(id); f.connection.cancel(id); f.provider.state.approved = true;
  await new Promise(resolve => setTimeout(resolve, 50)); expect((await f.connection.status()).configured).toBe(false); expect(f.servers.workbuddy).toBeUndefined();
});
test("a connection changed through MCP settings during login is not overwritten", async () => {
  const f = await fixture(); await f.connection.authorize(randomUUID());
  f.servers.workbuddy = { command: "unrelated", args: [], env: {}, enabled: true }; f.provider.state.approved = true;
  await expect.poll(async () => (await f.connection.status()).login?.state).toBe("failed");
  expect("command" in f.servers.workbuddy && f.servers.workbuddy.command).toBe("unrelated"); expect((await f.connection.status()).configured).toBe(false);
});
test("two Bots share one durable claim and a restart does not resubmit", async () => {
  const f = await fixture(); await f.login();
  const values = await Promise.all([1, 2].map(() => f.connection.checkin("2026-12-08", signal(), () => {})));
  expect(values.filter(value => value.claimedThisRequest)).toHaveLength(1); expect(values.every(value => value.status === "claimed")).toBe(true);
  expect(values.find(value => value.claimedThisRequest)?.reward).toBe(100); expect(f.provider.state.claims).toBe(1);
  f.connection.close(); const restored = f.make(); expect((await restored.checkin("2026-12-08", signal(), () => {})).claimedThisRequest).toBe(false); expect(f.provider.state.claims).toBe(1);
});
test.each(["unknown", "lost", "blocked"] as const)("a %s response is only recovered by reading, never by another POST", async mode => {
  const f = await fixture(); await f.login(); f.provider.state.mode = mode;
  const value = await f.connection.checkin("2026-12-08", signal(), () => {});
  expect(value).toMatchObject({ status: mode === "unknown" ? "claimed" : "pending", reward: null, claimedThisRequest: false });
  f.connection.close(); const restored = f.make(); await restored.checkin("2026-12-08", signal(), () => {}); expect(f.provider.state.claims).toBe(1);
});
test("credential refresh is shared and rechecks the same account without replaying writes", async () => {
  const f = await fixture(); await f.login(); f.provider.state.expired = true;
  await Promise.all([1, 2].map(() => f.connection.checkin(undefined, signal(), () => {}))); expect(f.provider.state.refreshes).toBe(1); expect(f.provider.state.claims).toBe(0);
});
test("account switches and stale periods stop before a claim", async () => {
  const f = await fixture(); await f.login(); f.provider.state.account = "different";
  await expect(f.connection.checkin("2026-12-08", signal(), () => {})).rejects.toMatchObject({ problem: "account" });
  expect((await f.connection.status(true)).auth).toBe("account-changed"); f.provider.state.account = "wb-fixture"; f.provider.state.period = "2026-12-09";
  await expect(f.connection.checkin("2026-12-08", signal(), () => {})).rejects.toMatchObject({ problem: "changed" }); expect(f.provider.state.claims).toBe(0);
});
test("re-authorization revokes old turn capabilities and a revoked Bot cannot read or claim", async () => {
  const f = await fixture(); await f.login(); const revision = f.connection.revision()!, authority = f.connection.actionTarget().connectionRevision, bot = { id: "bot", mcpServers: ["workbuddy"] };
  const host = createWorkBuddyHost({ connection: f.connection, bot: () => bot, origin: "http://127.0.0.1:3000", mint: () => "turn-only", canClaim: () => true });
  const invoke = (name: "APP_CHECKIN_STATUS" | "APP_CHECKIN_CLAIM") => host.handle({ method: "tools/call", params: { name, arguments: name.endsWith("CLAIM") ? { expectedPeriod: "2026-12-08" } : {} } }, { botId: bot.id, threadId: "thread", generation: "generation", workbuddyRevision: revision }, () => {}, signal()) as Promise<{ isError?: boolean }>;
  expect((await invoke("APP_CHECKIN_STATUS")).isError).not.toBe(true); bot.mcpServers = [];
  expect((await invoke("APP_CHECKIN_STATUS")).isError).toBe(true); bot.mcpServers = ["workbuddy"];
  await f.login(); expect(f.connection.actionTarget().connectionRevision).toBe(authority); expect(f.connection.revision()).not.toBe(revision); expect((await invoke("APP_CHECKIN_CLAIM")).isError).toBe(true); expect(f.provider.state.claims).toBe(0);
});
test("revocation during the status read stops the subsequent claim", async () => {
  const f = await fixture(); await f.login(); let checks = 0;
  await expect(f.connection.checkin("2026-12-08", signal(), () => { if (++checks >= 2) throw new WorkBuddyError("changed"); })).rejects.toThrow(); expect(f.provider.state.claims).toBe(0);
});
test("a corrupt ledger fails closed and disconnect preserves prior attempts", async () => {
  const f = await fixture(); await f.login(); f.provider.state.mode = "lost"; await f.connection.checkin("2026-12-08", signal(), () => {});
  await f.connection.disconnect(); await f.login(); expect((await f.connection.checkin("2026-12-08", signal(), () => {})).status).toBe("pending"); expect(f.provider.state.claims).toBe(1);
  writeFileSync(join(f.dir, "app-checkin", "workbuddy.json"), "broken"); await expect(f.connection.checkin("2026-12-08", signal(), () => {})).rejects.toMatchObject({ problem: "storage" }); expect(f.provider.state.claims).toBe(1);
});
test("the public MCP health catalog contains schemas only; missing capabilities cannot call", async () => {
  const rpc = (method: string) => ({ jsonrpc: "2.0", id: 1, method, params: { name: "APP_CHECKIN_CLAIM", arguments: { expectedPeriod: "2026-12-08" } } });
  const conn = { kind: "workbuddy" as const, token: "", url: "http://127.0.0.1:1" };
  expect(JSON.stringify(await harnessMcpRequest(rpc("tools/list"), conn))).toContain("APP_CHECKIN_STATUS");
  expect(await harnessMcpRequest(rpc("tools/call"), conn)).toMatchObject({ result: { isError: true } });
});
test("a routine without a check-in grant cannot discover or execute the claim tool", async () => {
  const f = await fixture(); await f.login();
  const host = createWorkBuddyHost({ connection: f.connection, bot: () => ({ id: "bot" }), mint: () => "turn", origin: "http://127.0.0.1:1", canClaim: () => false });
  const capability = { botId: "bot", threadId: "thread", generation: "routine", workbuddyRevision: f.connection.revision()! };
  expect(await host.handle({ method: "tools/list" }, capability, () => {}, signal())).toMatchObject({ tools: [{ name: "APP_CHECKIN_STATUS" }] });
  expect(await host.handle({ method: "tools/call", params: { name: "APP_CHECKIN_CLAIM", arguments: { expectedPeriod: "2026-12-08" } } }, capability, () => {}, signal())).toMatchObject({ isError: true }); expect(f.provider.state.claims).toBe(0);
});
test("untrusted authorization destinations and enterprise accounts are rejected", async () => {
  const api = new WorkBuddyApi(async path => ({ status: 200, date: new Date().toUTCString(), body: path.includes("auth/state") ? { code: 0, data: { state: "state", authUrl: "https://untrusted.invalid/login" } } : { code: 0, data: { uid: "enterprise-user", type: "enterprise", enterpriseId: "company" } } }));
  await expect(api.begin(signal())).rejects.toMatchObject({ problem: "protocol" });
  await expect(api.account({ accessToken: "fixture", refreshToken: "", domain: "www.workbuddy.cn", expiresAt: 0 }, signal())).rejects.toMatchObject({ problem: "personal" });
});
test("service callers are refused before a body or account is read", async () => {
  const f = await fixture(), route = workBuddyRoutes(f.connection);
  for (const [method, path] of [["GET", "/api/workbuddy"], ["POST", "/api/workbuddy/login"], ["POST", "/api/workbuddy/check"], ["DELETE", "/api/workbuddy/login"], ["DELETE", "/api/workbuddy"]]) {
    let status = 0;
    await route({ method, path, auth: { kind: "loopback", trust: "service", scopes: ["client"] }, res: { setHeader() {} }, json: (_: unknown, code: number) => { status = code; }, readBody: () => { throw new Error("must not read"); } } as never);
    expect(status).toBe(403);
  }
  expect(f.provider.calls).toHaveLength(0);
});
test("Electron gets its runtime flag at spawn rather than through a saved secret", async () => {
  const f = await fixture(); await f.login(); const stored = f.servers.workbuddy;
  expect("env" in stored && stored.env).toEqual({});
  if ("command" in stored) expect(resolveCliSpawn(stored.command, stored.args).env).toEqual({ ELECTRON_RUN_AS_NODE: "1" });
});

test("same-account login keeps the original Bot restriction and routine authorization", async () => {
  const f = await fixture(); await f.login();
  f.servers.workbuddy.bot = "reader";
  const saved = f.connection.actionTarget();
  const before = f.connection.revision();
  await f.login();
  await expect.poll(() => f.connection.revision()).not.toBe(before);
  expect(f.servers.workbuddy.bot).toBe("reader");
  expect(f.connection.serves("other")).toBe(false);
  expect(f.connection.actionTarget()).toEqual(saved);
});
