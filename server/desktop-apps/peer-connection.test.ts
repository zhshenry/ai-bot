import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { createPeerConnection } from "./peer-connection.ts";
import { createPeerHost } from "./peer-host.ts";
import { createPeerCoding } from "./peer-coding.ts";
import type { PeerBridge } from "./peer-protocol.ts";
import { PeerBridgeError } from "./peer-protocol.ts";
import { startFakePeerCheckin, authorizeFakePeer } from "../testing/fake-peer-checkin.ts";
import { workbuddyRoutineRequest } from "../routine-workbuddy-request.ts";
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { RoutineAppActions } from "../routine-app-actions.ts";
import { VaultStore } from "../vault-store.ts";
import { rm } from "node:fs/promises";

const owned: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of owned.splice(0)) await close(); });
async function fixture(id: "qoder-cn-desktop" | "trae-cn-desktop" = "trae-cn-desktop") {
  const dataDir = mkdtempSync(join(tmpdir(), "aibot-desktop-peer-")), project = join(dataDir, "project"); mkdirSync(project);
  let server: any, account = "owner", title = "Original", nativeTurn: string | undefined, replied = false;
  let version = id === "qoder-cn-desktop" ? "0.6.9" : "3.4.25";
  const provider = await startFakePeerCheckin(id);
  const identity = () => ({ account, version });
  const request = vi.fn(async (operation: string, args: any) => {
    if (operation === "probe") return identity();
    const row = { id: "native", title, project, model: "original", status: nativeTurn ? "running" : "ready", turnId: nativeTurn, account };
    if (operation === "list") return { threads: [row], nextCursor: "next" };
    if (operation === "inspect") return row;
    if (operation === "read") return { thread: row, messages: [{ id: "message", role: "user", text: "Original" }], nextCursor: "older" };
    if (operation === "start") { nativeTurn = args.jobId; return { accepted: true, turnId: nativeTurn }; }
    if (operation === "poll") { replied = true; return { phase: "completed", text: "Verified fixture result", turnId: nativeTurn }; }
    if (operation === "rename") { title = args.title; return { ...row, title }; }
    if (operation === "cancel") return { requested: args.turnId === nativeTurn, status: "interrupted" };
    if (operation === "delete") return { deleted: true };
    if (operation === "release") return { released: true };
    if (operation === "create") return { sessionId: "native" };
    throw new Error(operation);
  });
  const makeBridge = (): PeerBridge => { let alive = true; return { get alive() { return alive; }, get closed() { return !alive; }, request: request as any, disconnect: () => { alive = false; }, reconnect: async () => { alive = true; }, dispose: () => { alive = false; } }; };
  let bridge = makeBridge();
  const source = () => ({ id, executable: "C:\\fixture\\app.exe", version });
  const use = createPeerConnection({ id, supported: true, dataDir, server: () => server, vault: new VaultStore({ dataDir }), checkinApi: provider.api(source), config: { add: (_name: string, value: unknown) => { server = value; return { status: 201, body: {} }; }, replace: (_name: string, value: unknown) => { server = value; return { status: 200, body: {} }; }, remove: () => { server = undefined; return { status: 200, body: {} }; } } as any, discover: source, connect: async () => { bridge = makeBridge(); return { identity: identity(), bridge }; } });
  owned.push(async () => { use.close(); await provider.close(); if (!dataDir.startsWith(join(tmpdir(), "aibot-desktop-peer-"))) throw new Error("Wrong fixture root"); await rm(dataDir, { recursive: true, force: true }); });
  use.start(randomUUID()); await vi.waitFor(() => expect(use.status().connected).toBe(true));
  await authorizeFakePeer(use.signin!, randomUUID());
  let bot: any = { id: "bot" }, direct = true, grant: any;
  const mint = vi.fn((_bot, _turn, _revision, app) => `token-${app}`);
  const host = createPeerHost({ connections: { [id]: use } as any, origin: "http://127.0.0.1:1", bot: () => bot, mint, canClaim: () => direct, botCheckin: () => grant });
  const capability = { botId: "bot", threadId: "thread", generation: "generation", desktopAppId: id, desktopRevision: use.revision() };
  const call = (name: string, args = {}) => host.handle({ method: "tools/call", params: { name, arguments: args } }, capability, () => {}, AbortSignal.timeout(3000));
  return { use, provider, get bridge() { return bridge; }, host, call, dataDir, project, capability, request, mint, server: () => server, account: (value: string) => { account = value; provider.state.account = value; }, version: (value: string) => { version = value; }, deny: () => { bot = { id: "bot", mcpServers: [] }; }, direct: (value: boolean) => { direct = value; }, grant: (value: any) => { grant = value; }, unknownPost: () => { provider.state.mode = "lost"; }, offlineRead: () => { provider.state.readOffline = true; }, replied: () => replied };
}
test.each(["version", "protocol", "login", "restart"] as const)("failed connections retain the detected version and %s reason without saving access", async problem => {
  const dataDir = mkdtempSync(join(tmpdir(), "aibot-desktop-peer-")), add = vi.fn();
  const use = createPeerConnection({ id: "trae-cn-desktop", supported: true, dataDir, server: () => undefined, config: { add, replace: vi.fn(), remove: vi.fn() } as any,
    discover: () => ({ id: "trae-cn-desktop", executable: "C:\\fixture\\Trae CN.exe", version: "3.4.33" }), connect: async () => { throw new PeerBridgeError(problem); } });
  owned.push(async () => { use.close(); if (!dataDir.startsWith(join(tmpdir(), "aibot-desktop-peer-"))) throw new Error("Wrong fixture root"); await rm(dataDir, { recursive: true, force: true }); });
  use.start(randomUUID()); await vi.waitFor(() => expect(use.status()).toMatchObject({ state: "disconnected", connected: false, configured: false, version: "3.4.33", problem }));
  expect(add).not.toHaveBeenCalled(); expect(use.revision()).toBeUndefined();
});
test.each(["qoder-cn-desktop", "trae-cn-desktop"] as const)("an %s upgrade invalidates the old runtime and reconnects the same account without losing its binding", async id => {
  const f = await fixture(id), revision = f.use.revision(), version = id === "qoder-cn-desktop" ? "0.6.10" : "3.4.33"; f.version(version);
  expect(f.use.status()).toMatchObject({ state: "unavailable", connected: false, configured: true, version, problem: "changed" });
  expect(f.use.revision()).toBe(revision); expect(f.use.available("DESKTOP_SESSION_LIST")).toBe(false);
  f.use.start(randomUUID()); await vi.waitFor(() => expect(f.use.status()).toMatchObject({ state: "ready", connected: true, version }));
  expect(f.use.revision()).toBe(revision); expect(JSON.parse(readFileSync(join(f.dataDir, `${id}.json`), "utf8")).source.version).toBe(version);
});
test("a cancelled connection cannot replace a newer attempt's status with its late error", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "aibot-desktop-peer-")), rejects: Array<(reason: unknown) => void> = [];
  const use = createPeerConnection({ id: "trae-cn-desktop", supported: true, dataDir, server: () => undefined, config: { add: vi.fn(), replace: vi.fn(), remove: vi.fn() } as any,
    discover: () => ({ id: "trae-cn-desktop", executable: "C:\\fixture\\Trae CN.exe", version: "3.4.33" }), connect: () => new Promise((_resolve, reject) => rejects.push(reject)) });
  owned.push(async () => { use.close(); if (!dataDir.startsWith(join(tmpdir(), "aibot-desktop-peer-"))) throw new Error("Wrong fixture root"); await rm(dataDir, { recursive: true, force: true }); });
  const first = randomUUID(), second = randomUUID(); use.start(first); use.disconnect(first); use.start(second);
  rejects[0](new PeerBridgeError("restart")); await Promise.resolve();
  expect(use.status()).toMatchObject({ state: "connecting", requestId: second }); expect(use.status().problem).toBeUndefined();
  rejects[1](new PeerBridgeError("login")); await vi.waitFor(() => expect(use.status()).toMatchObject({ state: "disconnected", problem: "login" }));
});
test.each(["qoder-cn-desktop", "trae-cn-desktop"] as const)("%s surfaces runtime probe failure without deleting account bindings", async id => {
  const f = await fixture(id), revision = f.use.revision();
  f.request.mockRejectedValueOnce(new PeerBridgeError("login"));
  await expect(f.use.access(AbortSignal.timeout(3000), () => {}).request("list", {})).rejects.toMatchObject({ problem: "login" });
  expect(f.use.status()).toMatchObject({ configured: true, connected: false, state: "unavailable", problem: "login", account: "owner" });
  expect(f.use.revision()).toBe(revision);
});
test.each(["qoder-cn-desktop", "trae-cn-desktop"] as const)("%s uses durable claim/readback; duplicates never submit twice", async id => {
  const f = await fixture(id), signal = AbortSignal.timeout(5000), initial = await f.use.checkin(undefined, signal, () => {});
  expect(initial.status).toBe("ready");
  const [a, b] = await Promise.all([f.use.checkin(initial.period, signal, () => {}), f.use.checkin(initial.period, signal, () => {})]);
  expect(a).toMatchObject({ status: "claimed", claimedThisRequest: true }); expect(b).toMatchObject({ status: "claimed", claimedThisRequest: false }); expect(f.provider.state.claims).toBe(1); expect(f.request.mock.calls.some(([op]) => op.startsWith("checkin"))).toBe(false);
});
test("unknown claim result remains pending and is not automatically repeated", async () => {
  const f = await fixture(); f.unknownPost(); const signal = AbortSignal.timeout(5000);
  expect(await f.use.checkin("2026-12-14", signal, () => {})).toMatchObject({ status: "pending", claimedThisRequest: false }); await f.use.checkin("2026-12-14", signal, () => {});
  expect(f.provider.state.claims).toBe(1);
});
test("account drift and revocation prevent native reads and writes", async () => {
  const f = await fixture(); f.account("foreign"); await expect(f.use.checkin(undefined, AbortSignal.timeout(1000), () => {})).rejects.toThrow("account"); expect(f.request.mock.calls.some(([op]) => op === "checkin-status")).toBe(false);
  f.account("owner"); f.deny(); expect(await f.call("DESKTOP_SESSION_LIST")).toMatchObject({ isError: true });
});
test("tools list and call enforce the same scheduled claim grant and period", async () => {
  const f = await fixture(); f.direct(false);
  let listed: any = await f.host.handle({ method: "tools/list" }, f.capability, () => {}, AbortSignal.timeout(3000)); expect(listed.tools.some((tool: any) => tool.name === "APP_CHECKIN_CLAIM")).toBe(false);
  expect(await f.call("APP_CHECKIN_CLAIM", { expectedPeriod: "2026-12-14" })).toMatchObject({ isError: true });
  const granted: { period?: string; record(value: any): string } = { record: vi.fn(value => { granted.period = value.period; return "CSV saved"; }) }; const record = granted.record;
  f.grant(granted); listed = await f.host.handle({ method: "tools/list" }, f.capability, () => {}, AbortSignal.timeout(3000)); expect(listed.tools.some((tool: any) => tool.name === "APP_CHECKIN_CLAIM")).toBe(true);
  await f.call("APP_CHECKIN_STATUS");
  expect(await f.call("APP_CHECKIN_CLAIM", { expectedPeriod: "2026-12-14" })).not.toHaveProperty("isError"); expect(record).toHaveBeenCalledWith(expect.objectContaining({ status: "claimed" }));
  f.grant({ period: "2026-12-13", record }); expect(await f.call("APP_CHECKIN_CLAIM", { expectedPeriod: "2026-12-14" })).toMatchObject({ isError: true });
});
test("each app has its own mounted capability variable even in one engine environment", async () => {
  const f = await fixture(); const mounted: any = f.host.mount({ "trae-cn-desktop": f.server() }, { id: "bot" }, { threadId: "thread", generation: "generation" });
  expect(mounted["trae-cn-desktop"].env[harnessMcpTokenEnv("desktop", "trae-cn-desktop")]).toBe("token-trae-cn-desktop"); expect(harnessMcpTokenEnv("desktop", "trae-cn-desktop")).not.toBe(harnessMcpTokenEnv("desktop", "qoder-cn-desktop"));
  f.deny(); expect(f.host.mount({ "trae-cn-desktop": f.server() }, { id: "bot", mcpServers: [] }, { threadId: "thread", generation: "generation" })).toEqual({});
});
test("native binding continues in the original project and controls require fresh confirmation", async () => {
  const f = await fixture(), coding = createPeerCoding({ host: f.host, dataDir: f.dataDir, bot: id => ({ id }) }), parent: any = { botId: "bot" }, signal = AbortSignal.timeout(5000);
  await coding.conversations!({ application: "trae-cn-desktop", action: "bind", threadId: "native" }, parent, signal);
  expect(await coding.run("trae-cn-desktop", "Only analyze", parent, signal, async () => ({ behavior: "deny" }), undefined, undefined, { threadId: "native" })).toMatchObject({ ok: true }); expect(f.replied()).toBe(true);
  const before = JSON.parse((await coding.control!({ application: "trae-cn-desktop", action: "status", threadId: "native" }, parent, signal, async () => false)).text);
  const query: any = { application: "trae-cn-desktop", action: "rename", threadId: "native", title: "New", sessionKey: before.sessionKey };
  await expect(coding.control!(query, parent, signal, async () => false)).rejects.toThrow("denied"); expect(f.request.mock.calls.some(([op]) => op === "rename")).toBe(false);
  expect(await coding.control!(query, parent, signal, async () => true)).toMatchObject({ ok: true }); await coding.conversations!({ application: "trae-cn-desktop", action: "unbind", threadId: "native" }, parent, signal);
  await expect(coding.run("trae-cn-desktop", "No", parent, signal, async () => ({ behavior: "deny" }), undefined, undefined, { threadId: "native" })).rejects.toThrow("Bind");
});
test("natural language binds only the requested app and leaves other schedules intact", () => {
  const proposal: any = { action: "create", routine: { name: "Qoder 签到", instructions: "调用 Qoder 查询并领取，保留 CSV", schedule: { type: "weekly", time: "10:00", weekdays: ["monday"] } } };
  const old: any = { id: "trae", enabled: true, botId: "bot", target: "bot", runOn: "maus", name: "TRAE 签到", prompt: "TRAE 签到", appAction: { kind: "bot-checkin", connectionId: "trae-cn-desktop" } };
  expect(workbuddyRoutineRequest(proposal, "bot", "每天十点帮我 Qoder 签到，保留CSV", [old])).toMatchObject({ directGrant: true, proposal: { action: "create", routine: { appAction: { connectionId: "qoder-cn-desktop" } } } });
  for (const text of ["每天提醒我 Qoder 签到", "每天帮我 Qoder 签到，看看 TRAE 的对话", "每天帮我 TRAE 签到"]) {
    const candidate = text.includes("看看") ? { ...proposal, routine: { ...proposal.routine, name: "TRAE 签到", instructions: "给 TRAE 签到" } } : proposal;
    expect(workbuddyRoutineRequest(candidate, "bot", text, [old]).directGrant).toBe(false);
  }
  expect(workbuddyRoutineRequest(proposal, "bot", "每天帮我 Qoder 和 TRAE 签到，保留 CSV", [old])).toMatchObject({ directGrant: true, proposal: { action: "create", routine: { appAction: { connectionId: "qoder-cn-desktop" } } } });
});
test("check-in leaves personal CSVs unchanged and does not create app-specific files", async () => {
  const f = await fixture(); writeFileSync(join(f.project, "checkin-log-main.csv"), "date,status,auto_claimed,reward,note\n2026-12-13,claimed,1,100,original\n");
  const before = readFileSync(join(f.project, "checkin-log-main.csv"), "utf8");
  await f.use.checkin("2026-12-14", AbortSignal.timeout(3000), () => {});
  expect(readFileSync(join(f.project, "checkin-log-main.csv"), "utf8")).toBe(before);
  expect((await import("node:fs")).readdirSync(f.project)).toEqual(["checkin-log-main.csv"]);
});
test("a signed scheduled grant cannot be reused by another app with the same account", async () => {
  const f = await fixture(), target = f.use.actionTarget();
  const actions = new RoutineAppActions({ dataDir: f.dataDir, vault: new VaultStore({ dataDir: f.dataDir }), bot: id => ({ id }), connection: id => ({ ...f.use, actionTarget: () => ({ ...target, connectionId: id ?? "trae-cn-desktop" }) }) });
  const action = actions.prepare("bot", "bot-checkin", "trae-cn-desktop");
  const routine: any = { id: "routine", botId: "bot", schedule: { type: "daily", time: "10:00", weekdays: [1] }, appAction: action };
  routine.appAction = actions.authorize(routine);
  const run: any = { id: "run", routineId: "routine", botId: "bot", target: "bot", runOn: "maus", appAction: routine.appAction };
  expect(actions.allowsBotRun(run, routine)).toBe(true);
  expect(actions.allowsBotRun({ ...run, appAction: { ...run.appAction, connectionId: "qoder-cn-desktop" } }, routine)).toBe(false);
});

test.each(["trae-cn-desktop", "qoder-cn-desktop"] as const)("%s check-in alone never opens Desktop, on-demand consent survives closing the app and can be revoked", async id => {
  const f = await fixture(id);
  f.use.disconnect();
  const previous = f.bridge;
  expect(f.use.available("DESKTOP_SESSION_LIST")).toBe(false);
  expect(await f.call("DESKTOP_SESSION_LIST")).toMatchObject({ isError: true });
  f.use.enableOnDemand();
  expect(f.use.status()).toMatchObject({ connected: false, onDemand: true });
  expect(f.use.available("DESKTOP_SESSION_LIST")).toBe(true);
  await f.call("APP_CHECKIN_STATUS");
  expect(f.bridge).toBe(previous);
  const result = await f.call("DESKTOP_SESSION_LIST");
  expect(JSON.stringify(result)).toContain("Original");
  expect(f.bridge).not.toBe(previous);
  f.bridge.dispose();
  expect(JSON.stringify(await f.call("DESKTOP_SESSION_LIST"))).toContain("Original");
  f.bridge.dispose();
  f.account("changed");
  expect(await f.call("DESKTOP_SESSION_LIST")).toMatchObject({ isError: true });
  expect(f.use.status().problem).toBe("account");
  f.use.disconnect();
  expect(f.use.available("DESKTOP_SESSION_LIST")).toBe(false);
});

test("a denied Bot cannot auto-launch even when the desktop permission is enabled", async () => {
  const f = await fixture();
  f.use.disconnect();
  f.use.enableOnDemand();
  const previous = f.bridge;
  f.deny();
  expect(await f.call("DESKTOP_SESSION_LIST")).toMatchObject({ isError: true });
  expect(f.bridge).toBe(previous);
});

test.each(["trae-cn-desktop", "qoder-cn-desktop"] as const)("%s resumes the same consent once and pauses automatic starts on login loss or account drift", async id => {
  const f = await fixture(id);
  f.use.enableOnDemand();
  const revision = f.use.revision();
  f.request.mockRejectedValueOnce(new PeerBridgeError("login"));
  expect(await f.call("DESKTOP_SESSION_LIST")).toMatchObject({ isError: true });
  const loggedOut = f.bridge;
  expect(f.use.available("DESKTOP_SESSION_LIST")).toBe(false);
  expect(await f.call("DESKTOP_SESSION_LIST")).toMatchObject({ isError: true });
  expect(f.bridge).toBe(loggedOut);
  expect(f.use.available("APP_CHECKIN_STATUS")).toBe(true);
  f.use.enableOnDemand();
  f.account("another");
  expect(await f.call("DESKTOP_SESSION_LIST")).toMatchObject({ isError: true });
  const changed = f.bridge;
  f.account("owner");
  expect(await f.call("DESKTOP_SESSION_LIST")).toMatchObject({ isError: true });
  expect(f.bridge).toBe(changed);
  f.use.enableOnDemand();
  expect(JSON.stringify(await f.call("DESKTOP_SESSION_LIST"))).toContain("Original");
  expect(f.use.revision()).toBe(revision);
});

test("a desktop-only grant resumes after AI Bot restarts without bringing up the app during discovery", async () => {
  const f = await fixture();
  f.use.enableOnDemand();
  f.use.disconnectSignin();
  const revision = f.use.revision();
  f.use.close();
  const connect = vi.fn(async () => ({ identity: { account: "owner", version: "3.4.25" }, bridge: f.bridge }));
  const restored = createPeerConnection({ id: "trae-cn-desktop", supported: true, dataDir: f.dataDir, server: f.server,
    config: { add: vi.fn(), replace: vi.fn(), remove: vi.fn() }, discover: () => ({ id: "trae-cn-desktop", executable: "C:\\fixture\\app.exe", version: "3.4.25" }), connect });
  expect(restored.available("DESKTOP_SESSION_LIST")).toBe(true);
  expect(restored.available("APP_CHECKIN_STATUS")).toBe(false);
  expect(connect).not.toHaveBeenCalled();
  await f.bridge.reconnect(AbortSignal.timeout(3000));
  await Promise.all([1, 2].map(() => restored.ensure(AbortSignal.timeout(3000), () => {})));
  expect(connect).toHaveBeenCalledOnce();
  expect(restored.revision()).toBe(revision);
  restored.close();
});

test("an account change during a native operation pauses access without replay", async () => {
  const f = await fixture();
  f.use.enableOnDemand();
  f.request.mockResolvedValueOnce({ account: "owner", version: "3.4.25" }).mockRejectedValueOnce(new PeerBridgeError("account"));
  expect(await f.call("DESKTOP_SESSION_LIST")).toMatchObject({ isError: true });
  expect(f.use.available("DESKTOP_SESSION_LIST")).toBe(false);
  expect(f.request).toHaveBeenCalledTimes(2);
});
