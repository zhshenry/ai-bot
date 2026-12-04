import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { myCloudOrigin, savedCloudHomeOrigin } from "./cloud-home.mjs";
import { cloudPageSenderAllowed } from "./cloud-home.mjs";
import { otherOwnClouds } from "./cloud-list.mjs";
import environments from "./environments.cjs";
import localOriginModule from "./local-origin.cjs";

const originalResources = process.resourcesPath;
const LOCAL = "http://127.0.0.1:8799";
const CLOUD = "https://home-7f3k2.fly.dev";
const OTHER = "https://bots.example.test";
const OWN = "https://aibot-c-a.fly.dev";

const fixture = vi.hoisted(() => ({ autoUpdater: null, handlers: new Map(), home: "" }));

vi.mock("electron", () => ({
  app: { isPackaged: true, getPath: () => fixture.home, getVersion: () => "1.0.0", getName: () => "AI Bot", hide: vi.fn() },
  clipboard: { writeText: vi.fn() },
  ipcMain: { handle: (name, handler) => fixture.handlers.set(name, handler) },
}));
vi.mock("node:module", () => ({
  createRequire: () => () => ({ autoUpdater: fixture.autoUpdater }),
}));

function page(origin) {
  const mainFrame = { url: `${origin}/` };
  const webContents = { mainFrame, send: vi.fn() };
  return { webContents, event: { sender: webContents, senderFrame: mainFrame } };
}

function mainRule() {
  const source = readFileSync(new URL("./main.mjs", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = source.indexOf("function myCloud() {"), end = source.indexOf("const savedWorkspace = id =>", start);
  expect(start).toBeGreaterThanOrEqual(0); expect(end).toBeGreaterThan(start);
  expect(source).toContain("registerUpdaterIpc({ pageAllowed: updaterPageAllowed, serverPage: event => activePageOrigin(event), confirmRestart: ");
  const window = { isDestroyed: () => false, webContents: null }, listeners = new Map();
  const context = vm.createContext({
    ipcMain: { on: (channel, listener) => listeners.set(channel, listener) },
    senderIsLocal: localOriginModule.isLocalSender, workspaceSenderAllowed: environments.workspaceSenderAllowed,
    cloudPageSenderAllowed, myCloudOrigin, savedCloudHomeOrigin, otherOwnClouds, activeEnvironment: environments.activeEnvironment,
    rendererOrigin: () => LOCAL, desktopRemoteAccess: false, mainWindow: window,
    environmentsState: { environments: [], activeId: environments.LOCAL_ID }, cloudAccount: null, rememberedHome: null, cloudSignInRestored: true,
  });
  vm.runInContext(source.slice(start, end), context);
  const show = (shown, activeId = environments.LOCAL_ID) => {
    window.webContents = shown.webContents;
    context.environmentsState = { environments: [{ id: "vps", name: "Fixture server", origin: shown.webContents.mainFrame.url.slice(0, -1) }], activeId };
  };
  const offered = event => { const asked = { ...event }; listeners.get("update:offered")(asked); return asked.returnValue; };
  return { context, window, show, offered, pageAllowed: vm.runInContext("updaterPageAllowed", context),
    serverPage: event => vm.runInContext("activePageOrigin", context)(event) ?? null };
}

async function load(pageAllowed, serverPage = undefined, confirmRestart = undefined) {
  vi.resetModules();
  fixture.handlers.clear();
  writeFileSync(join(process.resourcesPath, "app-update.yml"), "provider: github\nowner: zhshenry\nrepo: ai-bot\n");
  const autoUpdater = new EventEmitter();
  autoUpdater.setFeedURL = vi.fn();
  autoUpdater.checkForUpdates = vi.fn(async () => {
    autoUpdater.emit("checking-for-update");
    autoUpdater.emit("update-available", { version: "2.0.0" });
    return { isUpdateAvailable: true };
  });
  autoUpdater.downloadUpdate = vi.fn(async () => {
    autoUpdater.emit("download-progress", { percent: 50 });
    autoUpdater.emit("update-downloaded", { version: "2.0.0" });
    return ["/unused-staged-update.zip"];
  });
  autoUpdater.quitAndInstall = vi.fn();
  fixture.autoUpdater = autoUpdater;
  const updater = await import("./updater.mjs");
  updater.registerUpdaterIpc({ pageAllowed, ...(serverPage ? { serverPage, confirmRestart } : {}) });
  return { updater, autoUpdater, handlers: fixture.handlers };
}

const settle = async () => {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
};

beforeEach(() => {
  fixture.home = mkdtempSync(join(tmpdir(), "aibot-updater-home-"));
  process.resourcesPath = fixture.home;
  vi.stubEnv("PORTABLE_EXECUTABLE_DIR", "");
  localOriginModule.setLocalOrigin(LOCAL);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  rmSync(fixture.home, { recursive: true, force: true });
  process.resourcesPath = originalResources;
  vi.unstubAllEnvs();
});

function bridgeFor(origin, { clicked = false, rule = null } = {}) {
  let bridge;
  const invoked = [];
  const asked = [];
  const loading = page(origin);
  if (rule) rule.window.webContents = loading.webContents;
  vm.runInNewContext(readFileSync(new URL("./preload.cjs", import.meta.url), "utf8"), {
    process: { platform: "win32", argv: [`--aibot-local-origin=${LOCAL}`] },
    location: { origin }, navigator: { userActivation: { isActive: clicked } },
    TextEncoder, localStorage: { getItem: () => null },
    require: () => ({
      webUtils: {},
      contextBridge: { exposeInMainWorld: (_name, value) => { bridge = value; } },
      ipcRenderer: {
        on() {}, removeListener() {}, send() {},
        sendSync: (channel) => { asked.push(channel); return rule ? rule.offered(loading.event) : undefined; },
        invoke: (...args) => { invoked.push(args); return Promise.resolve({ status: "idle" }); },
      },
    }),
  });
  return { bridge, invoked, asked };
}

it("the local page gets the update bridge while remote pages cannot install even after a click", async () => {
  const local = bridgeFor(LOCAL);
  expect(Object.keys(local.bridge.updater).sort()).toEqual(["check", "install", "onState", "seen", "setAutomaticUpdates", "setPrerelease"]);
  expect(local.asked).toEqual([]);
  await local.bridge.updater.install();
  await local.bridge.updater.setAutomaticUpdates(false);
  expect(local.invoked).toEqual([["update:install"], ["update:set-automatic", false]]);
  const rule = mainRule();
  for (const origin of [CLOUD, OTHER, OWN]) {
    rule.show(page(origin), "vps");
    for (const clicked of [false, true]) expect(bridgeFor(origin, { rule, clicked }).bridge.updater).toBeUndefined();
  }
});

it("the main window exposes updates only to its current local top-level page", () => {
  const rule = mainRule(), local = page(LOCAL);
  rule.show(local);
  expect(rule.offered(local.event)).toBe(true);
  expect(rule.pageAllowed(local.event)).toBe(true);
  for (const origin of [CLOUD, OTHER, OWN]) {
    const remote = page(origin); rule.show(remote, "vps");
    expect(rule.offered(remote.event)).toBe(false);
    expect(rule.pageAllowed(remote.event)).toBe(false);
  }
});

it("a forged frame, another window or a destroyed window cannot acquire the update bridge", () => {
  const rule = mainRule(), local = page(LOCAL); rule.show(local);
  expect(rule.pageAllowed({ sender: local.webContents, senderFrame: { url: LOCAL + "/" } })).toBe(false);
  expect(rule.pageAllowed(page(LOCAL).event)).toBe(false);
  expect(rule.pageAllowed({ sender: local.webContents, senderFrame: { url: OTHER + "/" } })).toBe(false);
  rule.window.isDestroyed = () => true;
  expect(rule.pageAllowed(local.event)).toBe(false);
});

it("never installs downloaded updates on app quit on Windows or Linux package types", async () => {
  const platform = Object.getOwnPropertyDescriptor(process, "platform"), image = process.env.APPIMAGE;
  try {
    for (const [os, marker, appImage] of [["win32", null, null], ["linux", null, "/fixture/AI-Bot.AppImage"], ["linux", "deb", null], ["linux", "rpm", null]]) {
      Object.defineProperty(process, "platform", { ...platform, value: os });
      rmSync(join(fixture.home, "package-type"), { force: true });
      if (marker) writeFileSync(join(fixture.home, "package-type"), marker);
      if (appImage) process.env.APPIMAGE = appImage; else delete process.env.APPIMAGE;
      const { updater, autoUpdater } = await load(() => false); updater.startUpdater();
      expect(autoUpdater.autoInstallOnAppQuit, os + " " + marker).not.toBe(true);
      expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
    }
  } finally {
    Object.defineProperty(process, "platform", platform);
    if (image === undefined) delete process.env.APPIMAGE; else process.env.APPIMAGE = image;
  }
});

it("a quiet or locked computer still waits for an explicit restart", async () => {
  const quiet = { locked: () => true, idleMs: () => 1000000, typedAt: () => 0, shown: () => false, busy: () => null, work: async () => null, watch: () => {} };
  const { updater, autoUpdater, handlers } = await load(() => true);
  updater.startUpdater(quiet);
  await vi.advanceTimersByTimeAsync(120000); await settle();
  expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  expect((await handlers.get("update:get-state")({})).installsByItself).not.toBe(true);
});

it("returning to the local page receives current update state without restoring a cloud account", async () => {
  const rule = mainRule(), remote = page(CLOUD); rule.show(remote, "vps");
  const { updater, handlers } = await load(rule.pageAllowed);
  updater.attachUpdaterWindow(rule.window); updater.startUpdater();
  await vi.advanceTimersByTimeAsync(30000); await settle();
  expect(remote.webContents.send).not.toHaveBeenCalled();
  const local = page(LOCAL); rule.show(local);
  expect(rule.offered(local.event)).toBe(true);
  expect(handlers.get("update:get-state")(local.event)).toMatchObject({ status: "downloaded", version: "2.0.0" });
});

it("downloads an update by itself: the first check after launch starts it, and nothing restarts", async () => {
  const rule = mainRule();
  const local = page(LOCAL);
  rule.show(local);
  const { updater, autoUpdater } = await load(rule.pageAllowed);
  updater.attachUpdaterWindow(rule.window);
  updater.startUpdater();

  await vi.advanceTimersByTimeAsync(30_000);
  await settle();

  expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
  expect(autoUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
  expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  const statuses = local.webContents.send.mock.calls.map(([, state]) => state.status);
  expect(statuses).not.toContain("available");
  expect(statuses.at(-1)).toBe("downloaded");
});

it("every full updater channel rejects remote, forged-frame and foreign-window callers", async () => {
  const rule = mainRule(), { handlers } = await load(rule.pageAllowed);
  expect([...handlers.keys()].sort()).toEqual(["update:check", "update:for-server-page", "update:get-state", "update:install", "update:seen", "update:set-automatic", "update:set-prerelease"]);
  const channels = [...handlers.keys()].filter(channel => channel !== "update:for-server-page");
  const local = page(LOCAL); rule.show(local);
  for (const event of [page(LOCAL).event, { sender: local.webContents, senderFrame: { url: LOCAL + "/" } }, { sender: local.webContents, senderFrame: { url: OTHER + "/" } }])
    for (const channel of channels) await expect(Promise.resolve().then(() => handlers.get(channel)(event)), channel).rejects.toThrow(/only available/);
  for (const origin of [CLOUD, OTHER, OWN]) {
    const remote = page(origin); rule.show(remote, "vps");
    for (const channel of channels) await expect(Promise.resolve().then(() => handlers.get(channel)(remote.event)), channel).rejects.toThrow(/only available/);
  }
  rule.show(local);
  for (const channel of channels) await handlers.get(channel)(local.event, false);
});

it("sends update news only to a page allowed to read it", async () => {
  const rule = mainRule();
  const { updater, autoUpdater, handlers } = await load(rule.pageAllowed);
  updater.attachUpdaterWindow(rule.window);
  updater.startUpdater();

  let finish;
  autoUpdater.downloadUpdate = vi.fn(() => new Promise((resolve) => { finish = resolve; }).then(() => {
    autoUpdater.emit("update-downloaded", { version: "2.0.0" });
    return ["/unused-staged-update.zip"];
  }));

  const other = page(OTHER);
  rule.show(other, "vps");
  await vi.advanceTimersByTimeAsync(30_000);
  await settle();
  expect(autoUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
  expect(other.webContents.send).not.toHaveBeenCalled();
  expect(() => handlers.get("update:get-state")(other.event)).toThrow(/only available/);

  const cloud = page(LOCAL);
  rule.show(cloud);
  expect(handlers.get("update:get-state")(cloud.event)).toMatchObject({ status: "downloading", version: "2.0.0" });
  finish();
  await settle();
  expect(cloud.webContents.send).toHaveBeenLastCalledWith("update:state", expect.objectContaining({ status: "downloaded", version: "2.0.0" }));
  expect(other.webContents.send).not.toHaveBeenCalled();
});

it("sends updater progress to a reopened window without restarting the updater", async () => {
  const rule = mainRule();
  const first = page(LOCAL);
  rule.show(first);
  const { updater, autoUpdater, handlers } = await load(rule.pageAllowed);
  updater.attachUpdaterWindow({ webContents: first.webContents });
  updater.startUpdater();
  const listenerCount = autoUpdater.eventNames().reduce((count, name) => count + autoUpdater.listenerCount(name), 0);
  const timerCount = vi.getTimerCount();

  first.webContents.send.mockImplementation(() => { throw new Error("window destroyed"); });
  first.webContents.send.mockClear();
  const reopened = page(LOCAL);
  rule.show(reopened);
  updater.attachUpdaterWindow(rule.window);

  await handlers.get("update:check")(reopened.event);
  await settle();

  expect(first.webContents.send).not.toHaveBeenCalled();
  expect(reopened.webContents.send.mock.calls.map(([, state]) => state.status))
    .toEqual(["checking", "downloading", "downloading", "downloaded"]);
  expect(autoUpdater.eventNames().reduce((count, name) => count + autoUpdater.listenerCount(name), 0)).toBe(listenerCount);
  expect(vi.getTimerCount()).toBe(timerCount);
});

it("a server's page the window shows may ask for the app's own update: it learns only what was done, and nothing restarts unless the person says so", async () => {
  const rule = mainRule();
  const other = page(OTHER);
  rule.show(other, "vps");
  expect(rule.serverPage(other.event)).toBe(OTHER);
  expect(rule.serverPage({ sender: other.webContents, senderFrame: { url: `${CLOUD}/` } })).toBeNull();
  expect(rule.serverPage({ sender: page(OTHER).webContents, senderFrame: { url: `${OTHER}/` } })).toBeNull();
  const answers = [];
  const confirmRestart = vi.fn(async (version) => { answers.push(version); return answers.length > 1; });
  const { updater, autoUpdater, handlers } = await load(rule.pageAllowed, rule.serverPage, confirmRestart);
  const ask = handlers.get("update:for-server-page");
  await expect(Promise.resolve().then(() => ask({ sender: page(OTHER).webContents, senderFrame: { url: `${OTHER}/` } }))).rejects.toThrow(/only available/);
  expect(await ask(other.event)).toBe("unavailable");
  updater.attachUpdaterWindow(rule.window);
  updater.startUpdater();
  // Checked and downloaded at the page's request; the person said Not now. Five asks at once open one dialog, which
  // names the asking server.
  vi.advanceTimersByTime(updater.SERVER_PAGE_ASK_COOLDOWN_MS);
  expect(await Promise.all([1, 2, 3, 4, 5].map(() => ask(other.event)))).toEqual(["later", "later", "later", "later", "later"]);
  expect(confirmRestart).toHaveBeenCalledTimes(1);
  expect(confirmRestart).toHaveBeenCalledWith("2.0.0", OTHER);
  expect(await ask(other.event)).toBe("later");
  expect(confirmRestart).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(updater.SERVER_PAGE_ASK_COOLDOWN_MS);
  expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  await settle();
  // Not the updater's state: the page never hears it, only what its own request did.
  expect(other.webContents.send).not.toHaveBeenCalled();
  expect(await ask(other.event)).toBe("installing");
  expect(confirmRestart).toHaveBeenLastCalledWith("2.0.0", OTHER);
  expect(autoUpdater.quitAndInstall).toHaveBeenCalledTimes(1);
});
