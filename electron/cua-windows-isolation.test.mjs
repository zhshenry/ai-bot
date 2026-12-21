import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ home: "", packaged: false, hosts: [], start: null, handlers: new Map() }));
vi.mock("electron", () => ({
  app: { get isPackaged() { return fixture.packaged; }, getPath: () => fixture.home, getAppPath: () => fixture.home },
  ipcMain: { handle: (name, handler) => fixture.handlers.set(name, handler) },
}));
vi.mock("@trycua/cua-driver/embedded", () => ({
  EmbeddedCuaDriverHost: class {
    constructor(options) { this.binary = options.binaryPath; this.bundleId = options.hostBundleId; this.options = options; fixture.hosts.push(this); }
    static withOptions(options) { return new this(options); }
    waitForExit() { return new Promise(resolve => { this.exit = resolve; }); }
    start(options) { return fixture.start(options); }
    stop = vi.fn(async () => {});
    uniffiDestroy = vi.fn();
  },
}));
vi.mock("@trycua/cua-driver/electron", () => { throw new Error("macOS permissions loaded on Windows"); });
vi.mock("node:child_process", () => ({ execFile: vi.fn(() => { throw new Error("unowned launch"); }) }));
vi.mock("node:net", () => ({ default: { createConnection: vi.fn(() => { throw new Error("foreign pipe probed"); }) } }));

let cua;
const connection = { socketPath: "\\\\.\\pipe\\fixture-owned-cua" };
beforeEach(async () => {
  fixture.home = mkdtempSync(join(tmpdir(), "aibot-cua-win-"));
  fixture.hosts = [];
  fixture.packaged = false;
  fixture.handlers.clear();
  fixture.start = vi.fn(async () => connection);
  vi.stubGlobal("process", new Proxy(process, {
    get(target, key) { return key === "platform" ? "win32" : key === "resourcesPath" ? fixture.home : Reflect.get(target, key); },
  }));
  vi.stubEnv("CUA_DRIVER_PATH", join(fixture.home, "cua-driver.exe"));
  vi.stubEnv("AI_BOT_CUA_EMBEDDED", "");
  vi.resetModules();
  cua = await import("./cua.mjs");
});
afterEach(async () => {
  await cua?.stopCua();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(fixture.home, { recursive: true, force: true });
});

describe("Windows owned CUA host", () => {
  it("stops its own host for an update, suppresses retries and resumes only once", async () => {
    await cua.startCua();
    fixture.hosts[0].stop.mockImplementationOnce(async () => fixture.hosts[0].exit({ code: 0 }));
    const resume = await cua.pauseCuaForUpdate();
    expect(fixture.hosts[0].stop).toHaveBeenCalledOnce();
    expect(fixture.hosts[0].uniffiDestroy).toHaveBeenCalledOnce();
    expect((await cua.requestComputerUse())?.enabled).toBeFalsy();
    expect(fixture.hosts).toHaveLength(1);
    resume();
    resume();
    await expect.poll(() => fixture.start.mock.calls.length).toBe(2);
  });

  it("does not interrupt a host still starting or bring back a blocked driver", async () => {
    const pending = Promise.withResolvers();
    fixture.start.mockReturnValueOnce(pending.promise);
    const started = cua.startCua();
    await expect(cua.pauseCuaForUpdate()).rejects.toThrow("changing");
    pending.reject(Object.assign(new Error("blocked"), { tag: "Spawn", inner: { reason: "Access is denied. (os error 5)" } }));
    await started;
    (await cua.pauseCuaForUpdate())();
    expect(fixture.start).toHaveBeenCalledOnce();
  });

  it("never starts a missing host on rollback or resurrects a host after desktop shutdown", async () => {
    (await cua.pauseCuaForUpdate())();
    expect(fixture.hosts).toHaveLength(0);
    await cua.startCua();
    const resume = await cua.pauseCuaForUpdate();
    await cua.stopCua();
    resume();
    expect(fixture.hosts).toHaveLength(1);
  });

  it("blocks the switch when stopping fails without starting a second host", async () => {
    await cua.startCua();
    fixture.hosts[0].stop.mockRejectedValueOnce(new Error("busy"));
    await expect(cua.pauseCuaForUpdate()).rejects.toThrow("busy");
    expect(fixture.hosts).toHaveLength(1);
    await cua.pauseCuaForUpdate();
    expect(fixture.hosts[0].stop).toHaveBeenCalledTimes(2);
  });

  it("reports a failed host instead of launching or attaching to an unowned daemon", async () => {
    fixture.start.mockRejectedValue(new Error("fixture start failed"));
    await expect(cua.startCua()).resolves.toMatchObject({
      mode: "unavailable", reason: "embedded host failed: fixture start failed",
    });
    expect(fixture.hosts[0].stop).toHaveBeenCalledOnce();
    expect(fixture.hosts[0].uniffiDestroy).toHaveBeenCalledOnce();
  });

  it("tries a start that failed for a passing reason again by itself, twice, and never a blocked helper", async () => {
    vi.useFakeTimers();
    try {
      const exited = Object.assign(new Error("EmbeddedDriverError.ExitedBeforeReady"), { tag: "ExitedBeforeReady", inner: { code: 1 } });
      fixture.start.mockRejectedValueOnce(exited).mockRejectedValueOnce(exited);
      await expect(cua.startCua()).resolves.toMatchObject({ mode: "unavailable", reason: "embedded host failed: ExitedBeforeReady: code 1" });
      await vi.advanceTimersByTimeAsync(15_000);
      expect(fixture.start).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fixture.start).toHaveBeenCalledTimes(3);
      expect(JSON.parse(readFileSync(join(fixture.home, "cua-connection.json"), "utf8"))).toMatchObject({ mode: "embedded" });

      fixture.start.mockReset();
      fixture.start.mockRejectedValue(Object.assign(new Error("EmbeddedDriverError.Spawn"), { tag: "Spawn", inner: { reason: "Access is denied. (os error 5)" } }));
      await expect(cua.startCua()).resolves.toMatchObject({ mode: "unavailable", reason: expect.stringContaining("Access is denied") });
      await vi.advanceTimersByTimeAsync(120_000);
      expect(fixture.start, "a blocked helper waits for the person").toHaveBeenCalledTimes(1);

      fixture.start.mockReset();
      fixture.start.mockRejectedValue(exited);
      await cua.startCua();
      await cua.stopCua();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(fixture.start, "Stop cancels a retry").toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels a stalled start when the desktop stops", async () => {
    fixture.start.mockImplementation(({ signal }) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
    const started = cua.startCua();
    const rejected = expect(started).rejects.toMatchObject({ name: "AbortError" });
    await expect.poll(() => fixture.hosts.length).toBe(1);
    await cua.stopCua();
    await rejected;
    expect(fixture.hosts[0].stop).toHaveBeenCalledOnce();
    expect(fixture.hosts[0].uniffiDestroy).toHaveBeenCalledOnce();
  });

  it("discards late startup without replacing or stopping the new host", async () => {
    let finish;
    fixture.start.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const first = cua.startCua();
    const rejected = expect(first).rejects.toMatchObject({ name: "AbortError" });
    await expect.poll(() => fixture.hosts.length).toBe(1);
    await cua.stopCua();
    await cua.startCua();
    finish({ socketPath: "stale-pipe" });
    await rejected;
    expect(fixture.hosts[0].stop).toHaveBeenCalledOnce();
    expect(fixture.hosts[1].stop).not.toHaveBeenCalled();
    expect(JSON.parse(readFileSync(join(fixture.home, "cua-connection.json"), "utf8")).socketPath).toBe(connection.socketPath);
  });

  it("resolves the staged development executable without installing a foreign driver", () => {
    vi.stubEnv("CUA_DRIVER_PATH", "");
    const stage = join(fixture.home, ".aibot-scratch/build/native", "cua-win32-x64");
    mkdirSync(stage, { recursive: true });
    writeFileSync(join(stage, "cua-driver.exe"), "inert fixture");
    expect(cua.resolveDriverBinary()).toBe(join(stage, "cua-driver.exe"));
  });

  it("uses the background daemon in packages but leaves the CLI proxy unchanged", () => {
    fixture.packaged = true;
    vi.stubEnv("CUA_DRIVER_PATH", "");
    const cli = join(fixture.home, "cua-driver.exe");
    const background = join(fixture.home, "cua-driver-background.exe");
    writeFileSync(cli, "inert CLI fixture");
    writeFileSync(background, "inert GUI fixture");
    expect(cua.resolveDriverBinary()).toBe(cli);
    expect(cua.resolveEmbeddedDriverBinary(cli)).toBe(background);
  });

  it("uses the staged development background daemon while retaining the CLI proxy", () => {
    vi.stubEnv("CUA_DRIVER_PATH", "");
    const stage = join(fixture.home, ".aibot-scratch/build/native", "cua-win32-x64");
    mkdirSync(stage, { recursive: true });
    const cli = join(stage, "cua-driver.exe"), background = join(stage, "cua-driver-background.exe");
    writeFileSync(cli, "inert CLI fixture");
    writeFileSync(background, "inert GUI fixture");
    expect(cua.resolveDriverBinary()).toBe(cli);
    expect(cua.resolveEmbeddedDriverBinary(cli)).toBe(background);
  });

  it("reports how to prepare an incomplete development bundle", () => {
    vi.stubEnv("CUA_DRIVER_PATH", "");
    const cli = join(fixture.home, ".aibot-scratch/build/native", "cua-win32-x64", "cua-driver.exe");
    expect(() => cua.resolveEmbeddedDriverBinary(cli)).toThrow("run npm run build:cua:win");
  });

  it("fails visibly when a package is incomplete rather than flashing a console", () => {
    fixture.packaged = true;
    vi.stubEnv("CUA_DRIVER_PATH", "");
    expect(() => cua.resolveEmbeddedDriverBinary(join(fixture.home, "cua-driver.exe"))).toThrow("background CUA driver is missing");
  });

  it("preserves custom and external executables", () => {
    const binary = process.env.CUA_DRIVER_PATH;
    expect(cua.resolveEmbeddedDriverBinary(binary)).toBe(binary);
    fixture.packaged = true;
    expect(cua.resolveEmbeddedDriverBinary(binary)).toBe(binary);
    vi.stubEnv("CUA_DRIVER_PATH", "");
    const external = join(fixture.home, "external", "cua-driver.exe");
    expect(cua.resolveEmbeddedDriverBinary(external)).toBe(external);
  });
});
