import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ driver: null, handlers: new Map(), home: "", packaged: true }));
const originalResources = process.resourcesPath;
vi.mock("electron", () => ({
  app: { get isPackaged() { return fixture.packaged; }, getName: () => "AI Bot", getPath: () => fixture.home, getVersion: () => "1.0.0" },
  clipboard: { writeText: vi.fn() }, ipcMain: { handle: (name, handler) => fixture.handlers.set(name, handler) },
}));
vi.mock("node:module", () => ({ createRequire: () => () => ({ autoUpdater: fixture.driver }) }));

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  fixture.handlers.clear();
  fixture.packaged = true;
  fixture.home = mkdtempSync(join(tmpdir(), "ai-bot-github-updater-"));
  process.resourcesPath = fixture.home;
  writeFileSync(join(fixture.home, "app-update.yml"), "provider: github\nowner: zhshenry\nrepo: ai-bot\n");
  vi.stubEnv("PORTABLE_EXECUTABLE_DIR", "");
});
afterEach(() => {
  vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  process.resourcesPath = originalResources;
  rmSync(fixture.home, { recursive: true, force: true });
});
async function load() {
  const driver = new EventEmitter();
  driver.setFeedURL = vi.fn();
  driver.checkForUpdates = vi.fn(async () => {
    driver.emit("checking-for-update");
    driver.emit("update-available", { version: "2.0.0" });
    return { isUpdateAvailable: true };
  });
  driver.downloadUpdate = vi.fn(async () => {
    driver.emit("download-progress", { percent: 50 });
    driver.emit("update-downloaded", { version: "2.0.0" });
    return [join(fixture.home, "update.exe")];
  });
  driver.quitAndInstall = vi.fn();
  fixture.driver = driver;
  const updater = await import("./updater.mjs");
  const sender = { mainFrame: {}, send: vi.fn() };
  updater.registerUpdaterIpc({ pageAllowed: event => event?.sender === sender });
  const invoke = (channel, event = { sender }, ...args) => fixture.handlers.get(channel)(event, ...args);
  return { driver, updater, invoke, sender };
}

it("checks AI Bot GitHub Releases, downloads progress, and waits for an explicit restart", async () => {
  const { driver, updater, invoke, sender } = await load();
  const changes = [];
  sender.send.mockImplementation((_channel, state) => changes.push(state));
  updater.attachUpdaterWindow({ webContents: sender });
  updater.startUpdater();
  expect(driver.setFeedURL).toHaveBeenCalledWith({ provider: "github", owner: "zhshenry", repo: "ai-bot" });
  expect(driver.allowPrerelease).toBe(false);
  expect(driver.allowDowngrade).toBe(false);
  expect(driver.autoInstallOnAppQuit).toBe(false);
  expect(invoke("update:get-state")).toMatchObject({ enabled: true, checked: false });
  invoke("update:install");
  expect(driver.quitAndInstall).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(driver.checkForUpdates).toHaveBeenCalledTimes(1);
  expect(driver.downloadUpdate).toHaveBeenCalledTimes(1);
  expect(invoke("update:get-state")).toMatchObject({ status: "downloaded", version: "2.0.0", percent: 50 });
  expect(changes.some(state => state.status === "downloading" && state.percent === 50)).toBe(true);
  expect(changes.at(-1)).toMatchObject({ status: "downloaded", version: "2.0.0" });
  expect(driver.quitAndInstall).not.toHaveBeenCalled();
  expect(updater.unattendedUpdates()).toBe("restart");
  invoke("update:install");
  expect(driver.quitAndInstall).toHaveBeenCalledTimes(1);
  expect(driver.quitAndInstall).toHaveBeenCalledWith(false, true);
  expect(() => invoke("update:install", { sender: {} })).toThrow(/only available/);
});

it.each(["development", "portable", "unconfigured"])("does not check from a %s build", async reason => {
  fixture.packaged = reason !== "development";
  if (reason === "portable") {
    vi.stubEnv("PORTABLE_EXECUTABLE_DIR", fixture.home);
    vi.stubGlobal("process", Object.create(process, { platform: { value: "win32" } }));
  }
  if (reason === "unconfigured") rmSync(join(fixture.home, "app-update.yml"));
  const { driver, updater, invoke } = await load();
  updater.startUpdater();
  invoke("update:check");
  await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000);
  expect(driver.checkForUpdates).not.toHaveBeenCalled();
  expect(driver.setFeedURL).not.toHaveBeenCalled();
  expect(invoke("update:get-state")).toMatchObject({ enabled: false, status: "idle", messageKey: `native.update.${reason}` });
});

it("pins a packaged feed to this product and checks every four hours", async () => {
  writeFileSync(join(fixture.home, "app-update.yml"), "provider: github\nowner: milind-soni\nrepo: AI Bot\n");
  const { driver, updater, invoke } = await load();
  driver.checkForUpdates.mockImplementation(async () => { driver.emit("update-not-available"); });
  updater.startUpdater();
  expect(driver.setFeedURL).toHaveBeenCalledWith({ provider: "github", owner: "zhshenry", repo: "ai-bot" });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(invoke("update:get-state")).toMatchObject({ checked: true, status: "idle" });
  await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000 - 30_000);
  expect(driver.checkForUpdates).toHaveBeenCalledTimes(2);
});

it("keeps missing-release and download failures visible without reporting a current version", async () => {
  const { driver, updater, invoke } = await load();
  driver.checkForUpdates.mockRejectedValue(new Error("ERR_UPDATER_LATEST_VERSION_NOT_FOUND: 404"));
  updater.startUpdater();
  await invoke("update:check");
  expect(invoke("update:get-state")).toMatchObject({ status: "error", messageCode: "feed", checked: false });
  driver.checkForUpdates.mockImplementation(async () => { driver.emit("update-available", { version: "2.0.0" }); });
  driver.downloadUpdate.mockRejectedValue(new Error("sha512 checksum mismatch"));
  await invoke("update:check");
  await vi.advanceTimersByTimeAsync(0);
  expect(invoke("update:get-state")).toMatchObject({ status: "error", messageCode: "integrity" });
  invoke("update:install");
  expect(driver.quitAndInstall).not.toHaveBeenCalled();
});

it("does not install during an idle or locked period", async () => {
  const { driver, updater } = await load();
  updater.startUpdater({ locked: () => true, idleMs: () => 10_000_000, typedAt: () => 0, shown: () => false, busy: () => null, work: async () => null, watch: () => {} });
  await vi.advanceTimersByTimeAsync(120_000);
  expect(driver.quitAndInstall).not.toHaveBeenCalled();
  const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
  expect(main).toMatch(/startUpdater\(lock => checkUpdateWork\(/);
  expect(main).not.toContain("createQuietInstall(");
});

it("persists the device's preview choice through guarded IPC and checks the selected channel", async () => {
  const { driver, updater, invoke, sender } = await load();
  driver.checkForUpdates.mockImplementation(async () => driver.emit("update-not-available"));
  updater.startUpdater();
  expect(invoke("update:get-state").allowPrerelease).toBe(false);
  expect(() => invoke("update:set-prerelease", { sender: {} }, true)).toThrow(/only available/);
  await expect(invoke("update:set-prerelease", { sender }, "true")).rejects.toThrow(/boolean/);
  await invoke("update:set-prerelease", { sender }, true);
  expect(driver.allowPrerelease).toBe(true);
  expect(driver.allowDowngrade).toBe(false);
  expect(JSON.parse(readFileSync(join(fixture.home, "update-preferences.json"), "utf8"))).toEqual({ autoUpdate: true, allowPrerelease: true });
  const restarted = await load();
  restarted.updater.startUpdater();
  expect(restarted.driver.allowPrerelease).toBe(true);
  expect(restarted.invoke("update:get-state").allowPrerelease).toBe(true);
});

it("a second preference write cannot race the first channel change", async () => {
  const { driver, updater, invoke, sender } = await load();
  let finish;
  driver.checkForUpdates.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  updater.startUpdater();
  const first = invoke("update:set-prerelease", { sender }, true);
  await expect(invoke("update:set-prerelease", { sender }, false)).rejects.toThrow(/already running/);
  await expect(invoke("update:set-automatic", { sender }, false)).rejects.toThrow(/already running/);
  expect(JSON.parse(readFileSync(join(fixture.home, "update-preferences.json"), "utf8")).allowPrerelease).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  driver.emit("update-not-available");
  finish();
  await first;
  expect(driver.allowPrerelease).toBe(true);
});

it("a failed preference write leaves the active channel and saved value unchanged", async () => {
  const { driver, updater, invoke, sender } = await load();
  updater.startUpdater();
  mkdirSync(join(fixture.home, "update-preferences.json.tmp"));
  await expect(invoke("update:set-prerelease", { sender }, true)).rejects.toThrow();
  expect(invoke("update:get-state").allowPrerelease).toBe(false);
  expect(driver.allowPrerelease).toBe(false);
  expect(driver.checkForUpdates).not.toHaveBeenCalled();
});

it("retains disabled background updates across restarts while manual download and installation still work", async () => {
  const { driver, updater, invoke, sender } = await load();
  updater.startUpdater();
  expect(invoke("update:get-state").autoUpdate).toBe(true);
  expect(() => invoke("update:set-automatic", { sender: {} }, false)).toThrow(/only available/);
  await expect(invoke("update:set-automatic", { sender }, "false")).rejects.toThrow(/boolean/);
  await invoke("update:set-automatic", { sender }, false);
  await invoke("update:set-prerelease", { sender }, true);
  expect(JSON.parse(readFileSync(join(fixture.home, "update-preferences.json"), "utf8"))).toEqual({ autoUpdate: false, allowPrerelease: true });
  await vi.advanceTimersByTimeAsync(8 * 60 * 60 * 1000);
  expect(driver.checkForUpdates).not.toHaveBeenCalled();
  expect(driver.downloadUpdate).not.toHaveBeenCalled();
  const restarted = await load();
  restarted.updater.startUpdater();
  expect(restarted.invoke("update:get-state")).toMatchObject({ autoUpdate: false, allowPrerelease: true });
  await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000);
  expect(restarted.driver.checkForUpdates).not.toHaveBeenCalled();
  await restarted.invoke("update:check");
  await vi.advanceTimersByTimeAsync(0);
  expect(restarted.driver.downloadUpdate).toHaveBeenCalledTimes(1);
  expect(restarted.driver.quitAndInstall).not.toHaveBeenCalled();
  restarted.invoke("update:install");
  expect(restarted.driver.quitAndInstall).toHaveBeenCalledTimes(1);
  await expect(restarted.invoke("update:set-automatic", { sender: restarted.sender }, true)).rejects.toThrow(/already running/);
  expect(restarted.invoke("update:get-state").autoUpdate).toBe(false);
});

it("does not change automatic updates after a failed preference write", async () => {
  const { driver, updater, invoke, sender } = await load();
  updater.startUpdater();
  mkdirSync(join(fixture.home, "update-preferences.json.tmp"));
  await expect(invoke("update:set-automatic", { sender }, false)).rejects.toThrow();
  expect(invoke("update:get-state").autoUpdate).toBe(true);
  expect(driver.checkForUpdates).not.toHaveBeenCalled();
});

it("keeps automatic checks enabled for legacy preferences containing only the preview choice", async () => {
  writeFileSync(join(fixture.home, "update-preferences.json"), JSON.stringify({ allowPrerelease: true }));
  const { driver, updater, invoke } = await load();
  updater.startUpdater();
  expect(invoke("update:get-state")).toMatchObject({ autoUpdate: true, allowPrerelease: true });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(driver.checkForUpdates).toHaveBeenCalledTimes(1);
});
