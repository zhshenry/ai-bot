import { beforeEach, expect, test, vi } from "vitest";
import { createWorkBuddyControl, type WorkBuddyBoundSource } from "./workbuddy-control.ts";
import { workbuddyControlQuery } from "./workbuddy-control-query.ts";
import { WorkBuddyBridgeError } from "./workbuddy-bridge.ts";
const mock = vi.hoisted(() => ({ connect: vi.fn() }));
vi.mock("./workbuddy-bridge.ts", async importOriginal => ({ ...await importOriginal<typeof import("./workbuddy-bridge.ts")>(), connectWorkBuddyBridge: mock.connect }));
beforeEach(() => { mock.connect.mockReset(); });
function bridge() {
  let active = true;
  return { closed: false, get alive() { return active; }, reconnect: vi.fn(async () => { active = true; }), request: vi.fn(async () => ({ answer: "private" })), disconnect: vi.fn(() => { active = false; }), dispose: vi.fn(() => { active = false; }) };
}
function fixture() {
  let saved: WorkBuddyBoundSource = { revision: "initial", identity: "owned", account: "fixture-user", source: { profile: "fixture", installation: "fixture", authFile: "fixture" } };
  const manager = createWorkBuddyControl({ current: () => saved });
  return { manager, change: (patch: Partial<typeof saved>) => { saved = { ...saved, ...patch }; } };
}
test("a cold timeout keeps only the owned pipe and rechecks it on the next request", async () => {
  const f = fixture(), client = Object.assign(bridge(), { request: vi.fn() }), signal = new AbortController().signal;
  client.disconnect();
  f.change({ onDemand: true });
  mock.connect.mockRejectedValueOnce(new WorkBuddyBridgeError("timeout", client));
  await expect(f.manager.ensure(signal, () => {})).rejects.toMatchObject({ problem: "timeout" });
  expect(f.manager.state()).toMatchObject({ connected: false, problem: "timeout" });
  expect(() => f.manager.access(signal, () => {})).toThrow();
  await f.manager.ensure(signal, () => {});
  expect(f.manager.state().connected).toBe(true);
  expect(mock.connect).toHaveBeenCalledOnce();
  expect(client.reconnect).toHaveBeenCalledOnce();
  expect(client.request).not.toHaveBeenCalled();
  f.manager.close();
});
test("private startup is shared, creates no duplicate process and can reconnect its owned bridge", async () => {
  const f = fixture(), client = bridge(); mock.connect.mockResolvedValue(client);
  f.manager.start("first"); expect(() => f.manager.start("other")).toThrow("already");
  await vi.waitFor(() => expect(f.manager.state().connected).toBe(true)); expect(mock.connect).toHaveBeenCalledOnce();
  f.manager.disconnect(); expect(f.manager.state().connected).toBe(false);
  f.manager.start("again"); await vi.waitFor(() => expect(f.manager.state().connected).toBe(true));
  expect(mock.connect).toHaveBeenCalledOnce(); expect(client.reconnect).toHaveBeenCalledOnce(); f.manager.close();
});
test("a cancelled older startup cannot replace or disconnect the newer connection", async () => {
  const f = fixture(), old = bridge(), latest = bridge();
  let finishOld!: (value: typeof old) => void;
  mock.connect.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; })).mockResolvedValueOnce(latest);
  f.manager.start("old"); f.manager.disconnect("old"); f.manager.start("new");
  await vi.waitFor(() => expect(f.manager.state().connected).toBe(true));
  finishOld(old); await vi.waitFor(() => expect(old.dispose).toHaveBeenCalledOnce());
  expect(f.manager.state().connected).toBe(true); expect(latest.disconnect).not.toHaveBeenCalled();
  expect(() => f.manager.start("old")).toThrow("cancelled"); f.manager.close();
});

test("a closed Desktop process is started afresh on explicit reconnect", async () => {
  const f = fixture(), old = bridge(), latest = bridge(); mock.connect.mockResolvedValueOnce(old).mockResolvedValueOnce(latest);
  f.manager.start("first"); await vi.waitFor(() => expect(f.manager.state().connected).toBe(true));
  old.closed = true; old.disconnect(); expect(f.manager.state()).toMatchObject({ connected: false, problem: "offline" });
  f.manager.start("restart"); await vi.waitFor(() => expect(f.manager.state().connected).toBe(true));
  expect(mock.connect).toHaveBeenCalledTimes(2); expect(old.reconnect).not.toHaveBeenCalled(); expect(old.dispose).toHaveBeenCalledOnce(); f.manager.close();
});
test("a same-account upgrade invalidates the old bridge and explicitly starts the new installation", async () => {
  const f = fixture(), old = bridge(), latest = bridge(); mock.connect.mockResolvedValueOnce(old).mockResolvedValueOnce(latest);
  f.manager.start("first"); await vi.waitFor(() => expect(f.manager.state().connected).toBe(true));
  const before = f.manager.access(new AbortController().signal, () => {});
  f.change({ source: { ...before.source, installation: "upgraded-installation" } });
  expect(f.manager.state()).toMatchObject({ connected: false, problem: "changed" });
  expect(() => before.assert()).toThrow("again");
  f.manager.start("upgrade"); await vi.waitFor(() => expect(f.manager.state().connected).toBe(true));
  expect(mock.connect).toHaveBeenLastCalledWith(expect.objectContaining({ installation: "upgraded-installation" }), "fixture-user", expect.any(AbortSignal), undefined);
  expect(old.reconnect).not.toHaveBeenCalled(); expect(old.dispose).toHaveBeenCalledOnce();
  expect(f.manager.access(new AbortController().signal, () => {})).toMatchObject({ revision: "initial", identity: "owned", account: "fixture-user" });
  f.manager.close();
});
test("explicit same-account reauthorization reuses the owned bridge while replacing its old revision", async () => {
  const f = fixture(), client = bridge(); mock.connect.mockResolvedValue(client);
  f.manager.start("first"); await vi.waitFor(() => expect(f.manager.state().connected).toBe(true));
  f.change({ revision: "reauthorized" }); expect(f.manager.state()).toMatchObject({ connected: false, problem: "changed" });
  f.manager.start("again"); await vi.waitFor(() => expect(f.manager.state().connected).toBe(true));
  expect(mock.connect).toHaveBeenCalledOnce(); expect(client.reconnect).toHaveBeenCalledOnce();
  expect(f.manager.access(new AbortController().signal, () => {})).toMatchObject({ revision: "reauthorized", account: "fixture-user" }); f.manager.close();
});
test.each(["version", "protocol", "login", "account", "restart"] as const)("WorkBuddy retains the %s failure reason", async problem => {
  const f = fixture(); mock.connect.mockRejectedValue(new WorkBuddyBridgeError(problem));
  f.manager.start("first"); await vi.waitFor(() => expect(f.manager.state()).toMatchObject({ connected: false, problem })); f.manager.close();
});
test("a native runtime identity failure disconnects control and retains its exact reason", async () => {
  const f = fixture(), client = bridge(); mock.connect.mockResolvedValue(client);
  f.manager.start("first"); await vi.waitFor(() => expect(f.manager.state().connected).toBe(true));
  client.request.mockRejectedValue(new WorkBuddyBridgeError("account"));
  await expect(f.manager.access(new AbortController().signal, () => {}).request("inspect", {})).rejects.toMatchObject({ problem: "account" });
  expect(f.manager.state()).toMatchObject({ connected: false, problem: "account" }); f.manager.close();
});
test("source changes during startup and close prevent late authorization", async () => {
  const f = fixture(), client = bridge(); let finish!: (value: typeof client) => void;
  mock.connect.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  f.manager.start("first"); f.change({ identity: "other-account" }); finish(client);
  await vi.waitFor(() => expect(client.dispose).toHaveBeenCalledOnce()); expect(f.manager.state().connected).toBe(false);
  f.manager.close(); expect(() => f.manager.start("later")).toThrow("cancelled");
});
test("authorization and connection changes during an in-flight read discard its result", async () => {
  const f = fixture(), client = bridge(); mock.connect.mockResolvedValue(client);
  f.manager.start("first"); await vi.waitFor(() => expect(f.manager.state().connected).toBe(true));
  let permitted = true; const check = () => { if (!permitted) throw new Error("Permission revoked"); };
  const access = f.manager.access(new AbortController().signal, check);
  let finish!: (value: { answer: string }) => void;
  client.request.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const pending = access.request("inspect", {}); permitted = false; finish({ answer: "private" });
  await expect(pending).rejects.toThrow("revoked"); permitted = true;
  f.change({ revision: "new" }); expect(() => access.assert()).toThrow("again"); f.manager.close();
});
test("WorkBuddy controls require an exact selected ID and fresh confirmation keys", () => {
  const base = { application: "workbuddy-desktop", action: "status", threadId: "native-chat" };
  expect(workbuddyControlQuery(base)).toEqual(base);
  for (const patch of [{ threadId: undefined }, { threadId: "../file" }, { action: "steer" }, { action: "delete" }, { action: "rename", sessionKey: "a".repeat(64) }, { action: "interrupt", sessionKey: "a".repeat(64) }]) expect(workbuddyControlQuery({ ...base, ...patch })).toBeNull();
  expect(workbuddyControlQuery({ ...base, action: "rename", sessionKey: "a".repeat(64), title: "New title" })).not.toBeNull();
});

test("on-demand launch needs consent, checks permission before starting and shares one startup", async () => {
  const f = fixture(), client = bridge(); mock.connect.mockResolvedValue(client);
  const signal = new AbortController().signal;
  await expect(f.manager.ensure(signal, () => {})).rejects.toThrow();
  f.change({ onDemand: true });
  await expect(f.manager.ensure(signal, () => { throw Error("Denied"); })).rejects.toThrow("Denied");
  expect(mock.connect).not.toHaveBeenCalled();
  await Promise.all([f.manager.ensure(signal, () => {}), f.manager.ensure(signal, () => {})]);
  expect(mock.connect).toHaveBeenCalledOnce();
  expect(f.manager.state().connected).toBe(true);
  f.manager.close();
});

test.each(["login", "account"] as const)("WorkBuddy %s failure pauses launches until the owner confirms", async problem => {
  const pause = vi.fn();
  const current = () => ({ onDemand: pause.mock.calls.length === 0, revision: "original", identity: "owned", account: "owner", source: { profile: "fixture", installation: "fixture", authFile: "fixture" } });
  const manager = createWorkBuddyControl({ current, pause });
  mock.connect.mockRejectedValueOnce(new WorkBuddyBridgeError(problem));
  await expect(manager.ensure(new AbortController().signal, () => {})).rejects.toThrow();
  expect(pause).toHaveBeenCalledWith("original");
  await expect(manager.ensure(new AbortController().signal, () => {})).rejects.toThrow();
  expect(mock.connect).toHaveBeenCalledOnce();
  manager.close();
});
