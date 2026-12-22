import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import type { DesktopPeerId } from "../../shared/desktop-peer.ts";
import { createPeerConnection } from "./peer-connection.ts";
import { createPeerHost } from "./peer-host.ts";
import { WorkBuddyError } from "./workbuddy-api.ts";
import { VaultStore } from "../vault-store.ts";
import { authorizeFakePeer, startFakePeerCheckin } from "../testing/fake-peer-checkin.ts";
import { routineBotInstructions } from "../routine-run-definition.ts";
import { botCheckinReceipt } from "../routine-app-actions.ts";
import { WORKBUDDY_MCP_TOOLS } from "../../shared/workbuddy.ts";
import { DESKTOP_PEER_READ_TOOLS } from "../../shared/desktop-peer.ts";
import { peerCredential } from "./peer-checkin-auth.ts";

const poll = vi.hoisted(() => ({ wait: undefined as undefined | (() => Promise<void>) }));
vi.mock("node:timers/promises", async importOriginal => {
  const timers = await importOriginal<typeof import("node:timers/promises")>();
  return { ...timers, setTimeout: (...args: Parameters<typeof timers.setTimeout>) =>
    poll.wait && args[0] === 1500 ? poll.wait() : timers.setTimeout(...args) };
});

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of cleanup.splice(0)) await close(); });
async function fixture(id: DesktopPeerId = "trae-cn-desktop", authorize = true) {
  const dataDir = mkdtempSync(join(tmpdir(), "aibot-independent-checkin-")), provider = await startFakePeerCheckin(id);
  const source = () => ({ id, executable: "C:\\owned-fixture\\app.exe", version: id === "trae-cn-desktop" ? "3.4.33" : "0.6.9" });
  const api = provider.api(source), vault = new VaultStore({ dataDir }), connect = vi.fn(async () => { throw new Error("Desktop must stay closed"); });
  let server: any;
  const config: any = { add: (_id: string, value: unknown) => { server = value; return { body: {} }; }, replace: (_id: string, value: unknown) => { server = value; return { body: {} }; }, remove: () => { server = undefined; return { body: {} }; } };
  const create = () => createPeerConnection({ id, supported: true, dataDir, vault, checkinApi: api, discover: source, connect, config, server: () => server });
  let use = create();
  cleanup.push(async () => { use.close(); await provider.close(); if (!dataDir.startsWith(join(tmpdir(), "aibot-independent-checkin-"))) throw new Error("Wrong fixture root"); await rm(dataDir, { recursive: true, force: true }); });
  if (authorize) await authorizeFakePeer(use.signin!, randomUUID());
  let direct = true, denied = false, readOnly = false, grant: any;
  const host = () => createPeerHost({ connections: { [id]: use } as any, origin: "http://127.0.0.1:1", bot: () => denied ? { id: "bot", mcpServers: [] } : { id: "bot", ...(readOnly ? { toolScope: { deny: [`mcp:${id}:APP_CHECKIN_CLAIM`] } } : {}) }, mint: () => "fixture-capability", canClaim: () => direct, botCheckin: () => grant });
  const capability = () => ({ botId: "bot", threadId: "thread", generation: "generation", desktopAppId: id, desktopRevision: use.revision() });
  const call = (name: string, args = {}) => host().handle({ method: "tools/call", params: { name, arguments: args } }, capability(), () => {}, AbortSignal.timeout(4000));
  return { id, dataDir, provider, api, connect, get use() { return use; }, host, capability, call, server: () => server, direct: (value: boolean) => { direct = value; }, deny: () => { denied = true; }, readOnly: () => { readOnly = true; }, grant: (value: any) => { grant = value; }, restart: () => { use.close(); use = create(); } };
}

test.each(["qoder-cn-desktop", "trae-cn-desktop"] as const)("%s keeps a refresh but rotates the check-in grant after disconnect with Desktop still linked", async id => {
  const f = await fixture(id, false);
  await authorizeFakePeer(f.use.signin!, randomUUID());
  f.use.enableOnDemand();
  const original = f.use.actionTarget();
  await authorizeFakePeer(f.use.signin!, randomUUID());
  await vi.waitFor(() => expect(f.use.signin!.current().login).toBeUndefined());
  expect(f.use.actionTarget()).toEqual(original);
  const revision = f.use.revision();
  f.use.disconnectSignin();
  expect(() => f.use.actionTarget()).toThrow();
  await authorizeFakePeer(f.use.signin!, randomUUID());
  expect(f.use.revision()).toBe(revision);
  expect(f.use.actionTarget().connectionRevision).not.toBe(original.connectionRevision);
});

test.each(["qoder-cn-desktop", "trae-cn-desktop"] as const)("%s authorizes and claims over HTTP without launching Desktop or creating CSVs", async id => {
  const f = await fixture(id), signal = AbortSignal.timeout(5000), initial = await f.use.checkin(undefined, signal, () => {});
  expect(f.use.status()).toMatchObject({ connected: false, checkin: { connected: true, account: { id: "owner" } } });
  expect(f.use.available("DESKTOP_SESSION_LIST")).toBe(false);
  await expect(Promise.resolve().then(() => f.use.access(signal, () => {}))).rejects.toThrow("binding changed");
  const listed: any = await f.host().handle({ method: "tools/list" }, f.capability(), () => {}, signal);
  expect(listed.tools.map((tool: any) => tool.name)).toEqual(["APP_CHECKIN_STATUS", "APP_CHECKIN_CLAIM"]);
  expect(await f.use.checkin(initial.period, signal, () => {})).toMatchObject({ status: "claimed", claimedThisRequest: true, reward: 37 });
  expect(f.connect).not.toHaveBeenCalled(); expect(f.provider.state.claims).toBe(1);
  expect(readdirSync(f.dataDir).filter(file => file.endsWith(".csv"))).toEqual([]);
  expect(JSON.stringify({ status: f.use.status(), server: f.server(), binding: readFileSync(join(f.dataDir, `${id}.json`), "utf8") })).not.toMatch(/fixture-access|fixture-refresh|PRIVATE KEY|fixture-machine-token/);
  f.restart(); await f.use.signin!.status();
  expect(await f.use.checkin(initial.period, signal, () => {})).toMatchObject({ status: "claimed", claimedThisRequest: false });
  expect(f.provider.state.claims).toBe(1); expect(f.connect).not.toHaveBeenCalled();
});

test.each(["qoder-cn-desktop", "trae-cn-desktop"] as const)("%s refreshes expired credentials once, persists rotation and rechecks the account", async id => {
  const f = await fixture(id); f.provider.state.expired = true;
  await Promise.all([1, 2, 3].map(() => f.use.checkin(undefined, AbortSignal.timeout(5000), () => {})));
  expect(f.provider.state.refreshes).toBe(1);
  f.restart(); f.provider.state.expired = true;
  expect(await f.use.checkin("2026-12-14", AbortSignal.timeout(5000), () => {})).toMatchObject({ status: "claimed" });
  expect(f.provider.state.refreshes).toBe(2); expect(f.provider.state.claims).toBe(1);
  f.provider.state.account = "foreign";
  await expect(f.use.checkin(undefined, AbortSignal.timeout(3000), () => {})).rejects.toMatchObject({ problem: "account" });
  expect(f.provider.state.claims).toBe(1);
});

test.each(["lost", "accepted-lost", "unauthorized", "busy"] as const)("a %s claim is never replayed, including after process restart", async mode => {
  const f = await fixture(mode === "busy" ? "trae-cn-desktop" : "qoder-cn-desktop"); f.provider.state.mode = mode;
  const first = await f.use.checkin("2026-12-14", AbortSignal.timeout(5000), () => {});
  expect(first.status).toBe(mode === "accepted-lost" ? "claimed" : "pending");
  f.restart(); await f.use.checkin("2026-12-14", AbortSignal.timeout(5000), () => {});
  expect(f.provider.state.claims).toBe(1); expect(f.provider.state.refreshes).toBe(0);
});

test("only this Bot's authorized run receives claim, while file output remains its own task", async () => {
  const f = await fixture(); f.direct(false);
  let listed: any = await f.host().handle({ method: "tools/list" }, f.capability(), () => {}, AbortSignal.timeout(3000));
  expect(listed.tools.map((tool: any) => tool.name)).toEqual(["APP_CHECKIN_STATUS"]);
  expect(await f.call("APP_CHECKIN_CLAIM", { expectedPeriod: "2026-12-14" })).toMatchObject({ isError: true });
  const record = vi.fn(), grant: { period?: string; record(value: { period: string }): void } = { record(value) { grant.period = value.period; record(value); } }; f.grant(grant);
  listed = await f.host().handle({ method: "tools/list" }, f.capability(), () => {}, AbortSignal.timeout(3000));
  expect(listed.tools.map((tool: any) => tool.name)).toContain("APP_CHECKIN_CLAIM");
  await f.call("APP_CHECKIN_STATUS");
  const csv = join(f.dataDir, "personal.csv"); writeFileSync(csv, "my,own,format\n");
  const response: any = await f.call("APP_CHECKIN_CLAIM", { expectedPeriod: "2026-12-14" });
  expect(response.isError).toBeUndefined(); expect(record).toHaveBeenCalledWith(expect.objectContaining({ status: "claimed" }));
  expect(JSON.stringify(response)).not.toMatch(/csv|logging|checkin-log/i); expect(readFileSync(csv, "utf8")).toBe("my,own,format\n");
  f.deny(); expect(await f.call("APP_CHECKIN_STATUS")).toMatchObject({ isError: true });
});

test("cancelled sign-in and stale requests cannot create a connection", async () => {
  const f = await fixture("qoder-cn-desktop", false); f.provider.state.approved = false;
  const id = randomUUID(); await f.use.signin!.start(id); f.use.signin!.cancel(id); f.provider.state.approved = true;
  await expect(f.use.signin!.start(id)).rejects.toMatchObject({ problem: "changed" });
  expect(f.use.status().configured).toBe(false); expect(f.use.revision()).toBeUndefined();
  await authorizeFakePeer(f.use.signin!, randomUUID()); expect(f.use.revision()).toBeTruthy();
});

test("TRAE's callback requires the exact trace and website origin", async () => {
  const f = await fixture("trae-cn-desktop", false), id = randomUUID(), login = await f.use.signin!.start(id), url = new URL(login.login!.url!);
  const callback = new URL(url.searchParams.get("auth_callback_url")!);
  expect(callback.hostname).toBe("127.0.0.1");
  expect(Number(callback.port)).toBeGreaterThanOrEqual(49152);
  callback.search = new URLSearchParams({ loginTraceID: "wrong", authCodeInfo: JSON.stringify({ AuthCode: "fixture-auth-code" }) }).toString();
  expect((await fetch(callback)).status).toBe(400);
  expect((await fetch(callback, { headers: { origin: "https://untrusted.example" } })).status).toBe(403);
  expect(f.provider.calls.some(call => call.path.endsWith("ExchangeToken"))).toBe(false);
  await authorizeFakePeer(f.use.signin!, id); expect(f.use.status().checkin?.connected).toBe(true);
});

test("device changes, revoked permission and stale periods never submit a claim", async () => {
  const f = await fixture(); f.provider.state.device += "1";
  await expect(f.use.checkin("2026-12-14", AbortSignal.timeout(3000), () => {})).rejects.toMatchObject({ problem: "changed" });
  f.provider.state.device = "12345678901234";
  await expect(f.use.checkin("2026-12-13", AbortSignal.timeout(3000), () => {})).rejects.toMatchObject({ problem: "changed" });
  let allowed = true; const original = f.api.status.bind(f.api);
  vi.spyOn(f.api, "status").mockImplementation(async (...args) => { const value = await original(...args); allowed = false; return value; });
  await expect(f.use.checkin("2026-12-14", AbortSignal.timeout(3000), () => { if (!allowed) throw new Error("Revoked"); })).rejects.toThrow("Revoked");
  expect(f.provider.state.claims).toBe(0);
});

test("local TRAE identification failure reaches the check-in UI without opening a login page or Desktop", async () => {
  const f = await fixture("trae-cn-desktop", false), id = randomUUID(), json = vi.fn();
  vi.spyOn(f.api, "begin").mockImplementation(() => { throw new WorkBuddyError("device"); });
  await f.host().routes({ method: "POST", path: "/api/desktop-peers/trae-cn-desktop/checkin/login", auth: { kind: "loopback", trust: "owner" }, res: { setHeader() {} }, req: {}, readBody: async () => ({ id }), json } as any);
  expect(json).toHaveBeenCalledWith(expect.anything(), 200, expect.objectContaining({ connected: false, problem: "device", login: { id, state: "failed", url: undefined } }));
  expect(f.provider.calls).toHaveLength(0);
  expect(f.connect).not.toHaveBeenCalled();
});

test("blocked device registration cannot start browser authorization or Desktop", async () => {
  const f = await fixture("trae-cn-desktop", false); vi.spyOn(f.api, "begin").mockImplementation(() => { throw new WorkBuddyError("blocked"); });
  await expect(f.use.signin!.start(randomUUID())).rejects.toMatchObject({ problem: "blocked" });
  expect(f.use.signin!.current()).toMatchObject({ connected: false, problem: "blocked" }); expect(f.connect).not.toHaveBeenCalled();
});

test.each(["workbuddy-desktop", "qoder-cn-desktop", "trae-cn-desktop"] as const)("%s check-in instructions and receipts do not impose CSV output", connectionId => {
  const run: any = { id: "run", appAction: { kind: "bot-checkin", connectionId } };
  const plain = routineBotInstructions(run, "Check in every day."); expect(plain).not.toMatch(/csv|file|log-main|WorkBuddy/);
  const personal = "Check in; append the result to my chosen personal.csv.";
  expect(routineBotInstructions(run, personal)).toContain(personal);
  expect(botCheckinReceipt(run, { account: "owner", period: "2026-12-14", status: "claimed", reward: 37, claimedThisRequest: true })).not.toHaveProperty("csv");
  expect(JSON.stringify([...WORKBUDDY_MCP_TOOLS, ...DESKTOP_PEER_READ_TOOLS])).not.toMatch(/csv|checkin-log/);
});

test("Qoder's millisecond token duration does not become a thousand times longer", () => {
  expect(peerCredential("qoder-cn-desktop", { token: "fixture-access", refresh_token: "fixture-refresh", expires_in: 3600000 }, { machineId: "fixture-machine-1234567890" }, 1000).expiresAt).toBe(3601000);
});

test("disconnecting the Desktop channel preserves independent check-in, while check-in logout removes its own access", async () => {
  const f = await fixture(), revision = f.use.revision();
  f.use.disconnect(); expect(f.use.status().checkin?.connected).toBe(true); expect(f.use.revision()).toBe(revision);
  expect(await f.use.checkin("2026-12-14", AbortSignal.timeout(3000), () => {})).toMatchObject({ status: "claimed" });
  f.use.disconnectSignin(); expect(f.use.revision()).toBeUndefined(); expect(f.server()).toBeUndefined();
  expect(f.use.status().checkin?.configured).toBe(false);
});

test("shared-service callers cannot authorize, inspect or disconnect the owner's check-in", async () => {
  const f = await fixture("qoder-cn-desktop", false), readBody = vi.fn(async () => ({ id: randomUUID() }));
  for (const [method, path] of [["GET", ""], ["POST", "/checkin/login"], ["DELETE", "/checkin"]]) {
    const json = vi.fn();
    await f.host().routes({ method, path: `/api/desktop-peers/qoder-cn-desktop${path}`, auth: { kind: "loopback", trust: "service", scopes: [] }, res: { setHeader() {} }, req: {}, readBody, json } as any);
    expect(json).toHaveBeenCalledWith(expect.anything(), 403, expect.anything());
  }
  expect(readBody).not.toHaveBeenCalled(); expect(f.provider.calls).toHaveLength(0); expect(f.connect).not.toHaveBeenCalled();
});

test("status explicitly reports a Bot's read-only scope instead of promising an unavailable claim tool", async () => {
  const f = await fixture(); f.readOnly();
  const response: any = await f.call("APP_CHECKIN_STATUS"); expect(JSON.parse(response.content[0].text).result.capabilities.claim).toBe("bot-denied");
  const listed: any = await f.host().handle({ method: "tools/list" }, f.capability(), () => {}, AbortSignal.timeout(3000));
  expect(listed.tools.map((tool: any) => tool.name)).toEqual(["APP_CHECKIN_STATUS"]);
  expect(await f.call("APP_CHECKIN_CLAIM", { expectedPeriod: "2026-12-14" })).toMatchObject({ isError: true }); expect(f.provider.state.claims).toBe(0);
});

test("an empty successful Qoder poll remains waiting instead of failing the browser login", async () => {
  const f = await fixture("qoder-cn-desktop", false); f.provider.state.approved = false; f.provider.state.pending200 = true;
  let resume!: () => void;
  const next = new Promise<void>(resolve => { resume = resolve; });
  const waiting = vi.fn(() => next);
  poll.wait = waiting;
  try {
    await f.use.signin!.start(randomUUID());
    await vi.waitFor(() => expect(waiting).toHaveBeenCalledOnce());
    expect(f.provider.calls.filter(call => call.path.endsWith("/deviceToken/poll"))).toHaveLength(1);
    expect(f.use.signin!.current().login?.state).toBe("waiting");
    f.provider.state.approved = true;
  } finally {
    poll.wait = undefined;
    resume();
  }
  await vi.waitFor(() => expect(f.use.signin!.current().connected).toBe(true), { timeout: 4000 });
  expect(f.provider.calls.filter(call => call.path.endsWith("/deviceToken/poll"))).toHaveLength(2);
});

test("TRAE accepts an escaped authCodeInfo while retaining its exact trace check", async () => {
  const f = await fixture("trae-cn-desktop", false), login = await f.use.signin!.start(randomUUID()), url = new URL(login.login!.url!);
  const callback = new URL(url.searchParams.get("auth_callback_url")!);
  callback.search = new URLSearchParams({ loginTraceID: url.searchParams.get("login_trace_id")!, authCodeInfo: encodeURIComponent(JSON.stringify({ AuthCode: "fixture-auth-code" })) }).toString();
  expect((await fetch(callback)).status).toBe(200);
  await vi.waitFor(() => expect(f.use.signin!.current().connected).toBe(true)); expect(f.connect).not.toHaveBeenCalled();
});
