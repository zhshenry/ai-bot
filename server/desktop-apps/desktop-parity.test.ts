import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { createPeerConnection } from "./peer-connection.ts";
import { desktopPermission, desktopPermissionDetail } from "./desktop-permission.ts";
import { createWorkBuddyCoding } from "./workbuddy-coding.ts";
import { createPeerCoding } from "./peer-coding.ts";
import { runInNewContext } from "node:vm";
import { expect, test, vi } from "vitest";
import { parseCliControl } from "../native-cli-control.ts";
import { CodeAIApi } from "./codeai-api.ts";
import { codeAIModels, codeAISelection } from "./codeai-models.ts";
import { WORKBUDDY_RENDERER } from "./workbuddy-renderer.ts";
import { OFFICEACE_RENDERER } from "./officeace-renderer.ts";

test("CodeAI keeps SDK upgrades independent from the machine and login identity", async () => {
  const api = new CodeAIApi(), signal = new AbortController().signal;
  const source = { installation: "fixture", profile: "home", origin: "http://127.0.0.1:1234" };
  const runtime = { hostname: "fixture", agentEngines: ["codeai"], runtime: "electron", agentSdkVersion: "1.6.8" };
  let authMode = "none";
  api.get = async (_, path) => path.endsWith("/runtime") ? runtime : { authMode };
  const before = await api.identity(source, signal);
  runtime.agentSdkVersion = "1.6.9";
  expect(await api.identity(source, signal)).toBe(before);
  runtime.agentEngines = ["pi"];
  expect(await api.identity(source, signal)).toBe(before);
  expect(await api.identity({ ...source, installation: "other" }, signal)).not.toBe(before);
  authMode = "access-key";
  expect(await api.identity(source, signal)).not.toBe(before);
});

test("CodeAI projects explicit models from the active non-default engine without provider secrets", async () => {
  const api = new CodeAIApi();
  api.get = async (_, path) => path.endsWith("/runtime") ? {
    agentEngines: ["pi"], defaultAgentEngine: "pi", agentEngineLocked: null, agentEnginePreference: null, agentEngineOverrides: null,
  } : { providers: { activeProviderId: "local", providers: [
    { id: "other", models: ["wrong-provider"] },
    { id: "local", apiKey: "secret", models: ["local/one", { id: "local/two", apiKey: "secret" }] },
  ] } };
  const catalog = await codeAIModels(api, "fixture", new AbortController().signal);
  expect(catalog.models.map(row => row.model)).toEqual(["local/one", "local/two"]);
  expect(JSON.stringify(catalog)).not.toMatch(/secret|wrong-provider/);
  expect(codeAISelection(catalog, "local/two")).toMatchObject({ modelId: "local/two", modelProvider: "local" });
  expect(() => codeAISelection(catalog, "wrong-provider")).toThrow();
});

test.each(["workbuddy-desktop", "officeace-desktop", "trae-cn-desktop", "qoder-cn-desktop", "codeai-desktop"])(
  "%s accepts active_list without a thread and rejects ambiguous input", application => {
    expect(parseCliControl({ application, action: "active_list" })).toMatchObject({ application, action: "active_list" });
    expect(parseCliControl({ application, action: "active_list", threadId: "wrong" })).toBeNull();
  });

test("OfficeAce accepts compatible upgrades only after authenticated threads probe", async () => {
  const origin = "http://127.0.0.1:4040";
  let valid = true;
  const fetch = vi.fn(async (url: string) => Response.json(url.endsWith("/islogin") ? { islogin: true, userId: "a" } : valid ? { threads: [] } : {}));
  const invoke = runInNewContext("(" + OFFICEACE_RENDERER + ")", { location: { origin }, desktopBridge: { platform: "win32", invoke() {} }, fetch, AbortSignal });
  const probe = (version: string) => invoke({ operation: "probe", officeOrigin: origin, version, args: {} });
  expect(await probe("1.11.2")).toMatchObject({ account: "a", version: "1.11.2" });
  expect(fetch.mock.calls.some(([url]) => url.endsWith("/api/threads"))).toBe(true);
  valid = false;
  await expect(probe("1.11.2")).rejects.toThrow();
  await expect(probe("1.9.12")).rejects.toThrow();
});

test("WorkBuddy runs different sessions concurrently and consumes only matching job updates", async () => {
  const listeners = new Set<(name: string, event: any) => void>();
  const invoke = runInNewContext("(" + WORKBUDDY_RENDERER + ")", {
    workbuddyDesktop: { appVersion: "5.13.1" },
    __wbInvoke: async (method: string, _: unknown, sessionId: string) => {
      if (method === "auth:getAccount") return { uid: "a" };
      if (method === "session:get") return { sessionId, userId: "a", cwd: "p", isProcessing: false };
      if (method === "session:sendMessage") return new Promise(() => {});
    },
    __wbEventBridge: (fn: (name: string, event: any) => void) => { listeners.add(fn); return () => listeners.delete(fn); },
  });
  const run = (operation: string, sessionId: string, jobId = sessionId) => invoke({ operation, args: { sessionId, project: "p", jobId }, account: "a", key: "fixture" });
  await run("start", "one");
  await run("start", "two");
  await expect(run("start", "one", "other")).rejects.toThrow();
  for (const fn of listeners) fn("session:event", { sessionId: "one", update: { sessionUpdate: "tool_call", toolCallId: "t", title: "Read file" } });
  expect((await run("poll", "one")).updates).toMatchObject([{ title: "Read file" }]);
  expect((await run("poll", "one")).updates).toEqual([]);
  expect((await run("poll", "two")).updates).toEqual([]);
  await run("release", "one");
  expect((await run("poll", "two")).phase).toBe("running");
  await run("release", "two");
  expect(listeners.size).toBe(0);
});

test.each([true, false])("OfficeAce cancellation checks the owned agent and turn before stopping (same agent %s)", async sameAgent => {
  const dataDir = mkdtempSync(join(tmpdir(), "desktop-test-")), controller = new AbortController();
  const activity = vi.fn(), action = vi.fn(async (operation: string, args: any) => {
    if (operation === "create") return { sessionId: "s" };
    if (operation === "start") return { accepted: true, turnId: "t", messageId: "m", agentId: "a" };
    if (operation === "inspect") return { id: "s", project: dataDir, ...(args.includeProgress ? { turnId: "t", agentId: sameAgent ? "a" : "b", status: "running" } : {}) };
    if (operation === "poll") {
      controller.abort();
      return { phase: "running", nativeApproval: true, progress: "Stage" };
    }
    if (operation === "cancel") return { requested: true, stopped: true };
    if (operation === "list") return { threads: [{ id: "cloud-123", cloud: true, cloudState: "wait_user" }, { id: "cloud-456", cloud: true, cloudState: "end" }] };
    return {};
  });
  const id = "officeace-desktop";
  const access = () => ({ revision: "rev", identity: "a", request: action, assert() {} });
  const host = { allowed: () => true, connections: { [id]: { ensure: async () => {}, access } } } as any;
  const coding = createPeerCoding({ host, bot: () => ({ id: "bot" }), dataDir });
  try {
    const result = await coding.run(id, "analyze", { botId: "bot" } as any, controller.signal, async () => ({ behavior: "deny" }), undefined, activity, { create: true, projectPath: dataDir });
    expect(activity).toHaveBeenCalledWith(expect.objectContaining({ type: "item.updated" }));
    expect(activity).toHaveBeenCalledWith(expect.objectContaining({ type: "runtime.notice" }));
    expect(JSON.parse(result.text)).toMatchObject({ status: sameAgent ? "stopped" : "unverified" });
    expect(action.mock.calls.filter(([op]) => op === "cancel")).toHaveLength(sameAgent ? 1 : 0);
    const listed = await coding.control!(parseCliControl({ application: id, action: "active_list" })!, { botId: "bot" } as any, new AbortController().signal, async () => false);
    expect(JSON.parse(listed.text).threads).toMatchObject([{ id: "cloud-123", cloudState: "wait_user" }]);
  } finally { rmSync(dataDir, { recursive: true, force: true }); }
});

test("desktop plan, free question and unknown tools never become automatic permissions", async () => {
  const base = { provider: "codeai", providerInstanceId: "codeai-desktop", threadId: "t", eventId: "e", createdAt: new Date().toISOString(), requestId: "r" };
  const answer = vi.fn(async (_request: any) => ({ behavior: "allow" } as any));
  const plan = { plan: "Build a demo" };
  expect((await desktopPermission(answer, base, "ExitPlanMode", plan)).allow).toBe(false);
  expect(answer.mock.calls[0][0]).toMatchObject({ requestType: "question", questions: [{ question: "Build a demo" }] });
  answer.mockResolvedValueOnce({ behavior: "answer", message: "Approve plan" });
  expect((await desktopPermission(answer, base, "ExitPlanMode", plan)).allow).toBe(true);
  expect((await desktopPermission(answer, base, "AskUserQuestion", { question: "What next?" })).allow).toBe(false);
  const read = { file_path: "a.txt" };
  await desktopPermission(answer, base, "Read", read);
  expect(desktopPermissionDetail(answer.mock.calls.at(-1)![0])).toMatchObject({ input: read, automatic: true });
  await desktopPermission(answer, base, "Send", read);
  expect(desktopPermissionDetail(answer.mock.calls.at(-1)![0])?.automatic).toBe(false);
  expect(desktopPermissionDetail({ ...answer.mock.calls.at(-1)![0] })).toBeUndefined();
});

test("only exact repeated non-command reads can reuse an explicit session approval", async () => {
  const base = { provider: "codeai", providerInstanceId: "codeai-desktop", threadId: "t", eventId: "e", createdAt: new Date().toISOString(), requestId: "r" };
  const answer = vi.fn(async () => ({ behavior: "allow" as const, always: true }));
  const options = { session: new Set<string>(), allowSession: true };
  for (const file_path of ["a", "a", "b"]) await desktopPermission(answer, base, "Read", { file_path }, options);
  expect(answer).toHaveBeenCalledTimes(2);
  for (let n = 0; n < 2; n++) await desktopPermission(answer, base, "Bash", { command: "git status" }, options);
  expect(answer).toHaveBeenCalledTimes(4);
});

test("OfficeAce never opts a legacy user into automatic launch and remembers the switch across reconnects", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "office-wake-")), id = "officeace-desktop";
  let server: unknown;
  const save = (_: string, spec: unknown) => { server = spec; return { body: {} }; };
  const connect = vi.fn(async () => ({ identity: { account: "owner", version: "1.11.0" },
    bridge: { alive: true, dispose() {} } })) as any;
  const open = () => createPeerConnection({ id, dataDir, supported: true, server: () => server, connect,
    discover: () => ({ id, executable: "fixture", version: "1.11.0" }), config: { add: save, replace: save } as any });
  const file = join(dataDir, id + ".json");
  let use = open();
  try {
    use.start(randomUUID());
    await vi.waitFor(() => expect(use.status().connected).toBe(true));
    use.close();
    const saved = JSON.parse(readFileSync(file, "utf8"));
    delete saved.onDemand;
    writeFileSync(file, JSON.stringify(saved));
    use = open();
    expect(use.status().onDemand).toBeFalsy();
    await expect(use.ensure(new AbortController().signal, () => {})).rejects.toThrow();
    expect(connect).toHaveBeenCalledTimes(1);
    use.start(randomUUID());
    await vi.waitFor(() => expect(use.status().connected).toBe(true));
    expect(use.status().onDemand).toBeFalsy();
    expect(use.setOfficeWake(true).onDemand).toBe(true);
    expect(use.setOfficeWake(false).connected).toBe(true);
    use.close();
    use = open();
    use.start(randomUUID());
    await vi.waitFor(() => expect(use.status().connected).toBe(true));
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ onDemand: false, revision: saved.revision });
  } finally { use.close(); rmSync(dataDir, { recursive: true, force: true }); }
});

test("OfficeAce wakes on a same-installation upgrade, preserves revision and stops retrying after an account switch", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "desktop-test-")), id = "officeace-desktop";
  let account = "one", version = "1.11.0", server: unknown, closeWindow = () => {};
  const connect = vi.fn(async () => {
    let alive = true;
    closeWindow = () => { alive = false; };
    return { identity: { account, version, cloudAvailable: true }, bridge: {
      get alive() { return alive; }, closed: false, request: vi.fn(), disconnect() {}, dispose() {}, async reconnect() {},
    } };
  });
  const use = createPeerConnection({ id, dataDir, supported: true, discover: () => ({ id, executable: "exe", version }), server: () => server, connect,
    config: { add: (_: string, spec: unknown) => { server = spec; return { body: {} }; } } as any });
  try {
    use.start(randomUUID());
    await vi.waitFor(() => expect(use.status()).toMatchObject({ connected: true, onDemand: true, cloudAvailable: true }));
    const before = use.revision();
    closeWindow(); version = "1.11.2";
    await use.ensure(new AbortController().signal, () => {});
    expect(use.revision()).toBe(before);
    expect(use.status()).toMatchObject({ connected: true, version });
    closeWindow(); account = "other";
    await expect(use.ensure(new AbortController().signal, () => {})).rejects.toThrow();
    await expect(use.ensure(new AbortController().signal, () => {})).rejects.toThrow();
    expect(connect).toHaveBeenCalledTimes(3);
    expect(use.status().onDemand).toBeFalsy();
  } finally { use.close(); rmSync(dataDir, { recursive: true, force: true }); }
});

test("opening a desktop chat verifies its account, access and target before focusing the original window", async () => {
  const request = vi.fn(async (op: string) => op === "focus" ? { focused: true } : { account: "owner", id: "thread", project: "p" });
  let allowed = true;
  const access = (_: unknown, check: () => void) => { check(); return { request, assert: check, account: "owner" }; };
  const connection = { ensure: async (_: unknown, check: () => void) => check(), access };
  const host = { allowed: () => allowed, connections: { "officeace-desktop": connection } } as any;
  const bot = () => ({ id: "bot" });
  const peer = createPeerCoding({ dataDir: "unused", host, bot });
  const local = { allowed: () => allowed, history: () => [{ id: "thread", cwd: "p" }], control: connection } as any;
  const wb = createWorkBuddyCoding({ dataDir: "unused", local, bot });
  const signal = new AbortController().signal;
  expect(await peer.openChat!("officeace-desktop", "bot", "thread", signal)).toBe(true);
  expect(await wb.openChat!("workbuddy-desktop", "bot", "thread", signal)).toBe(true);
  await expect(peer.openChat!("officeace-desktop", "bot", "other", signal)).rejects.toThrow();
  allowed = false;
  await expect(wb.openChat!("workbuddy-desktop", "bot", "thread", signal)).rejects.toThrow();
  expect(request.mock.calls.filter(([op]) => op === "focus")).toHaveLength(2);
});
