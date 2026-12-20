import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
import { checkUpdateWork } from "./update-work.mjs";
import { prepareWindowsUpdate } from "./update-stage.mjs";
import { harness, settle } from "./updater-test-fixture.mjs";

async function receive(h, stage = 1) {
  h.updater.downloadUpdate = async () => {
    h.updater.emit("update-downloaded", { version: "2.0.0", aiBotStage: stage });
    return ["setup.exe"];
  };
  h.updater.emit("update-available", { version: "2.0.0" });
  await settle();
}

it("refuses a changed cached installer before launching it", async () => {
  await expect(prepareWindowsUpdate({ downloadedFile: new URL("./update-stage.mjs", import.meta.url), sha512: "invalid" }, new AbortController().signal)).rejects.toThrow("checksum");
});

it("checks the directory only on restart and before taking a task lock", async () => {
  const allow = vi.fn(async () => false), busy = () => true;
  expect(await checkUpdateWork(() => null, busy, false, allow)).toMatchObject({ tasks: [{ kind: "desktop" }] });
  expect(allow).not.toHaveBeenCalled();
  expect(await checkUpdateWork(() => null, busy, true, allow)).toEqual({ tasks: [], installBlocked: true });
  expect(allow).toHaveBeenCalledOnce();
});

it("keeps the prepared installer available when another application blocks the directory", async () => {
  const commit = vi.fn(), release = vi.fn();
  let occupied = true;
  const h = harness({ prepare: async () => commit, checkWork: async lock =>
    lock && occupied ? { tasks: [], installBlocked: true } : { tasks: [], release } });
  await receive(h);
  expect(await h.coordinator.install()).toBe(false);
  expect(commit).not.toHaveBeenCalled();
  expect(h.getState()).toMatchObject({ status: "downloaded", prepared: true });
  occupied = false;
  await h.coordinator.install();
  expect(commit).toHaveBeenCalledOnce();
  expect(() => h.coordinator.setAutomaticUpdates(false)).toThrow(/already running/);
});

it("prepares once and commits only after the exclusive check", async () => {
  const commit = vi.fn(), legacy = vi.fn();
  const checkWork = vi.fn(async () => ({ tasks: [], release: vi.fn() }));
  const h = harness({ prepare: async () => commit, checkWork });
  h.updater.quitAndInstall = legacy;
  await receive(h);
  expect(h.states.map(s => s.status)).toContain("preparing");
  expect(h.getState()).toMatchObject({ status: "downloaded", prepared: true, tasks: [] });
  expect(commit).not.toHaveBeenCalled();
  await Promise.all([h.coordinator.install(), h.coordinator.install()]);
  expect(checkWork.mock.calls).toEqual([[false], [true]]);
  expect(commit).toHaveBeenCalledOnce();
  expect(legacy).not.toHaveBeenCalled();
});

it("rejects late work, retains the staged update and never restarts on idle", async () => {
  const commit = vi.fn();
  const h = harness({ prepare: async () => commit, checkWork: async lock => ({ tasks: lock ? [{ id: "a", kind: "turn" }] : [] }) });
  await receive(h);
  expect(await h.coordinator.install()).toBe(false);
  await settle();
  expect(h.states.some(state => state.tasks?.[0]?.id === "a")).toBe(true);
  expect(h.getState().status).toBe("downloaded");
  expect(commit).not.toHaveBeenCalled();
  await h.coordinator.setAutomaticUpdates(false);
});

it("fails closed when the server cannot report work, even for legacy packages", async () => {
  const prepare = vi.fn();
  const h = harness({ prepare, checkWork: async () => { throw new Error("gone"); } });
  await receive(h, 0);
  expect(h.getState().tasks[0].kind).toBe("unknown");
  expect(h.coordinator.install()).toBe(false);
  expect(prepare).not.toHaveBeenCalled();
  await h.coordinator.setAutomaticUpdates(false);
});

it("retains the visible NSIS fallback for packages without a stage protocol", async () => {
  const h = harness({ prepare: vi.fn(), checkWork: async () => ({ tasks: [], release: vi.fn() }) });
  h.updater.quitAndInstall = vi.fn();
  await receive(h, 0);
  await h.coordinator.install();
  expect(h.updater.quitAndInstall).toHaveBeenCalledWith(false, true);
});

it("aborts preparation and ignores its stale result on an opt out", async () => {
  const h = harness({ prepare: (_, signal) => new Promise(resolve => signal.addEventListener("abort", () => resolve(vi.fn()))), checkWork: vi.fn() });
  await receive(h);
  expect(h.getState().status).toBe("preparing");
  await h.coordinator.setAutomaticUpdates(false);
  expect(h.getState().status).toBe("idle");
  expect(h.coordinator.installable()).toBeNull();
});

it("releases admission on lost acknowledgement", async () => {
  const release = vi.fn();
  const h = harness({ prepare: async () => async () => { throw new Error("lost"); }, checkWork: async () => ({ tasks: [], release }) });
  await receive(h);
  await h.coordinator.install();
  expect(release).toHaveBeenCalledOnce();
  expect(h.getState().status).toBe("error");
});

it("only accepts the response of the same child and request", async () => {
  const proc = new EventEmitter();
  proc.postMessage = vi.fn();
  const work = checkUpdateWork(() => proc, () => false, true);
  const { id } = proc.postMessage.mock.calls[0][0];
  proc.emit("message", { type: "ai-bot:update-work-result", id: "older", tasks: [] });
  proc.emit("message", { type: "ai-bot:update-work-result", id, tasks: [], locked: true });
  (await work).release();
  expect(proc.postMessage.mock.calls[1][0]).toMatchObject({ id, action: "release" });
  expect(proc.listenerCount("message")).toBe(0);
});
