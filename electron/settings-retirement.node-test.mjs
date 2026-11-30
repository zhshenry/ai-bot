import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import test from "node:test";

const source = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
function section(start, end) {
  const from = source.indexOf(start), to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
}

test("retired remote-device entry points cannot pair, disconnect or reconnect", () => {
  const serverStatus = readFileSync(new URL("./server-status.mjs", import.meta.url), "utf8");
  const registrations = (source + "\n" + serverStatus).split(/\r?\n/).filter(line => /ipcMain\.handle\("(?:desktop-remote:(?:pair|disconnect)|environments:(?:add-from-link|retry))"/.test(line));
  const handlers = new Map();
  vm.runInNewContext(registrations.join("\n"), { ipcMain: { handle: (channel, callback) => handlers.set(channel, callback) } });
  assert.equal(handlers.size, 4);
  for (const callback of handlers.values()) assert.throws(() => callback(), /retired/);
});

test("organization initialization retains the client, library and local state delivery", () => {
  const sent = [], stores = [], calls = [];
  let options;
  const client = { fetchLibraryBytes: (...args) => calls.push(args) };
  const context = vm.createContext({
    app: { isPackaged: true, getPath: () => "/fixture", getVersion: () => "fixture" },
    process: { platform: "win32" }, os: { hostname: () => "Fixture" }, path,
    safeStorage: {}, managedDesktop: null, orgLibrary: null, desktopRemoteAccess: null,
    createManagedDesktopStore: input => { stores.push(input.file); return {}; },
    createOrgLibrary: input => input,
    createManagedDesktopClient: input => { options = input; return client; },
    desktopDataDir: () => "/fixture/workspace", serverProc: {}, managedDesktopRelay: {},
    mainWindow: { isDestroyed: () => false, webContents: { mainFrame: { url: "http://127.0.0.1:49999/" }, send: (...args) => sent.push(args) } },
    rendererOrigin: () => "http://127.0.0.1:49999", activeRemote: () => false, environmentsState: {}, shell: {}, slog: () => {},
  });
  vm.runInContext(section("function ensureManagedDesktop()", "function syncDesktopMutationToken("), context);
  assert.equal(context.ensureManagedDesktop(), client);
  assert.equal(context.ensureManagedDesktop(), client);
  assert.equal(stores.length, 2);
  assert.equal(context.orgLibrary, options.library);
  const state = { status: "connected" };
  options.onState(state);
  assert.deepEqual(sent, [["organization:state-changed", state]]);
  context.orgLibrary.fetchBytes("/fixture-library", 10, {});
  assert.equal(calls.length, 1);
});

test("desktop exit still stops the server and owned helpers before quitting", async () => {
  const called = [], listeners = {};
  const closeable = name => ({ close: () => called.push(name) });
  const context = vm.createContext({
    app: { on: (name, callback) => { listeners[name] = callback; }, quit: () => called.push("quit") },
    browserPanes: { closeAll: () => called.push("browser") }, desktopShutdownStarted: false,
    orgLibrary: closeable("library"), managedDesktop: closeable("organization"), cloudAccount: null,
    oneHome: closeable("home"), ownHome: null, twoPlaces: null, homeWindow: closeable("window"),
    placesTogether: closeable("places"), botLink: null, computerSharing: null, lendingTray: null, desktopIsland: closeable("island"),
    cuaCleanedUp: false, serverSupervisor: { shutdown: async () => { called.push("server"); return true; } },
    syncCompanionKeepAwake: () => called.push("awake"), routineWake: { stop: () => called.push("routines") },
    desktopCompanionRelay: null, nativeActions: { windowsSpeech: false },
    stopCua: async () => called.push("cua"), stopDesktopCompanion: async () => called.push("companion"),
    CUA_STOP_TIMEOUT_MS: 10, setTimeout: () => ({ unref() {} }), slog: () => {},
  });
  vm.runInContext(section('app.on("before-quit",', "function releaseDesktopDataDirLease()"), context);
  listeners["before-quit"]({ preventDefault: () => called.push("prevent") });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(context.desktopShutdownStarted, true);
  assert.equal(context.cuaCleanedUp, true);
  for (const name of ["library", "organization", "server", "routines", "cua"]) assert.ok(called.includes(name), name);
  assert.equal(called.includes("companion"), false);
  assert.equal(called.at(-1), "quit");
});
