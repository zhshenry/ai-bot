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

function workFixture(tasks = []) {
  const events = [];
  const child = new EventEmitter();
  child.postMessage = ({ action, id }) => {
    events.push(action);
    if (action !== "release") child.emit("message", {
      type: "ai-bot:update-work-result", id, tasks, locked: action === "lock" && !tasks.length,
    });
  };
  const directory = {
    pause: async () => { events.push("pause"); return () => events.push("resume"); },
    check: async () => { events.push("check"); return null; },
    notify: block => events.push(block.key),
  };
  return { events, directory, run: (lock, busy = () => false) => checkUpdateWork(() => child, busy, lock, directory) };
}

it("leaves computer control running during inspection and while the desktop or a task is busy", async () => {
  const { events, run } = workFixture([{ id: "bot", kind: "computer" }]);
  expect(await run(false)).toMatchObject({ tasks: [{ kind: "computer" }] });
  expect(await run(true, () => true)).toEqual({ tasks: [{ id: "desktop", kind: "desktop" }] });
  expect(await run(true)).toMatchObject({ tasks: [{ kind: "computer" }] });
  expect(events).toEqual(["inspect", "lock"]);
});

it("pauses only after locking admission and restores control before warning about a real blocker", async () => {
  const { events, run, directory } = workFixture();
  directory.check = async () => { events.push("check"); return { key: "native.update.closeApps" }; };
  expect(await run(true)).toEqual({ tasks: [], installBlocked: true });
  expect(events).toEqual(["lock", "pause", "check", "release", "resume", "native.update.closeApps"]);
});

it("releases admission if the driver cannot stop and rechecks desktop work after the directory probe", async () => {
  const { events, run, directory } = workFixture();
  let busy = false;
  directory.check = async () => { busy = true; return null; };
  expect(await run(true, () => busy)).toMatchObject({ tasks: [{ kind: "desktop" }] });
  expect(events).toEqual(["lock", "pause", "release", "resume"]);
  directory.pause = async () => { throw new Error("stop failed"); };
  await expect(run(true)).rejects.toThrow("stop failed");
  expect(events.slice(-2)).toEqual(["lock", "release"]);
});

it("restores the driver on a lost installer acknowledgement but keeps it paused for a successful quit", async () => {
  for (const fail of [false, true]) {
    const { events, run } = workFixture();
    const h = harness({ prepare: async () => async () => {
      events.push("commit");
      if (fail) throw new Error("lost");
    }, checkWork: run });
    await receive(h);
    expect(await h.coordinator.install()).toBe(!fail);
    expect(events).toEqual(["inspect", "lock", "pause", "check", "commit", ...(fail ? ["release", "resume"] : [])]);
  }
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
