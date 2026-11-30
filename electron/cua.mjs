// Agents use the stdio MCP proxy, which executes nothing; the host-owned daemon does.

import { app, ipcMain } from "electron";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import localOriginModule from "./local-origin.cjs";
import { createLocalComputerGrant } from "./local-computer-grant.mjs";
import { driverFailure } from "./cua-failure.mjs";
import { createHelperRestarts, followLinuxConnection } from "./cua-restart.mjs";

const { localOnly } = localOriginModule;

const require = createRequire(import.meta.url);
const { createCuaConnectionStore } = require("./cua-connection.cjs");
const {
  createLinuxCuaPreferenceStore,
  createLinuxCuaRuntime,
  createUnavailableLinuxRuntime,
} = require("./cua-linux-runtime.cjs");
const {
  cleanupAppImageCuaBundle,
  reapStaleAppImageCuaBundles,
  stageAppImageCuaBundle,
} = require("./cua-linux-bundle.cjs");
const { driverBlocked, linuxLocalControlSupport } = require("./capabilities.cjs");
const { probeCuaHyprlandPlugin } = require("./cua-hyprland.cjs");

const HOST_BUNDLE_ID = "com.aibot.app";
const CUA_ENV = { CUA_DRIVER_RS_TELEMETRY_ENABLED: "0" };
process.env.CUA_DRIVER_RS_TELEMETRY_ENABLED ??= "0";

// Where cua-driver installs itself on Windows; the installer's own directory is the fallback.
const WIN_INSTALLED_DRIVERS = [
  path.join(app.getPath("home"), ".cua-driver", "packages", "current", "cua-driver.exe"),
  path.join(app.getPath("home"), "AppData", "Local", "Programs", "CuaDriver", "cua-driver.exe"),
];
let embeddedHost = null;
let embeddedGeneration = null;
let startupAbort = null;
/** On Windows a start that failed for a reason that passes (a slow first start while the system scans the new helper)
 * is tried again by itself after these waits; a blocked or missing helper is not. */
const RETRY_AFTER_MS = [15_000, 60_000];
let retryTimer = null;
let lifecycleGeneration = 0;
let controlRetry = null;
let linuxRuntime = null;
let linuxRuntimeLoading = null;
// Omarchy without Cua's Hyprland plugin: the person can turn the plugin on, so Enable and Try again look again.
let linuxRuntimeAwaitsPlugin = false;
let linuxBundleStage = null;
let stateListener = () => {};
const connectionStore = createCuaConnectionStore({
  getUserData: () => app.getPath("userData"),
});
const localComputerGrant = createLocalComputerGrant({
  connection: () => connectionStore.get(),
  log: (line) => console.error(`[cua] ${line}`),
});
const helperRestarts = createHelperRestarts({
  restart: async () => {
    if (process.platform === "linux") return (await (await ensureLinuxRuntime()).retry())?.status === "ready";
    const connection = await startCua({ attempt: RETRY_AFTER_MS.length });
    if (connection?.mode === "embedded") return true;
    return driverBlocked(connection?.reason) ? "needs-person" : false;
  },
  // Linux already published its own unavailable record: a legacy-shaped one would not fit its schema.
  report: (reason) => { if (process.platform !== "linux") persistAndNotify({ mode: "unavailable", reason }); },
  log: (line) => console.error(`[cua] ${line}`),
});

function ensureLinuxRuntime({ recheck = false } = {}) {
  if (linuxRuntime && !(recheck && linuxRuntimeAwaitsPlugin)) return Promise.resolve(linuxRuntime);
  linuxRuntimeLoading ??= loadLinuxRuntime().finally(() => {
    linuxRuntimeLoading = null;
  });
  return linuxRuntimeLoading;
}

async function loadLinuxRuntime() {
  const hyprlandPlugin = await probeCuaHyprlandPlugin({ env: process.env });
  const support = linuxLocalControlSupport(process.platform, process.env, { hyprlandPlugin });
  linuxRuntimeAwaitsPlugin = support.reasonCode === "linux-hyprland-plugin-required";
  if (!support.available) {
    linuxRuntime = createUnavailableLinuxRuntime({
      connectionStore,
      preferenceStore: createLinuxCuaPreferenceStore({
        getUserData: () => app.getPath("userData"),
      }),
      // A blocked Wayland desktop drops an old opt-in; a missing plugin keeps it for when the plugin is on.
      clearPreference: !linuxRuntimeAwaitsPlugin,
      reasonCode: support.reasonCode,
      message: support.message,
      compositor: support.compositor,
      onChange: (connection) => notifyState(connection),
    });
    return linuxRuntime;
  }
  try {
    let bundledDriverPath;
    if (app.isPackaged && !process.env.CUA_DRIVER_PATH) {
      bundledDriverPath = path.join(process.resourcesPath, "cua-linux-x64", "cua-driver");
      // AppImage builders may normalize the resource tree to 0755/0775: copy the pinned binaries to a fresh 0700 dir and re-verify.
      if (process.env.APPIMAGE) {
        reapStaleAppImageCuaBundles();
        linuxBundleStage ??= stageAppImageCuaBundle({ resourcesPath: process.resourcesPath });
        bundledDriverPath = linuxBundleStage.driverPath;
      }
    }
    linuxRuntime = createLinuxCuaRuntime({
      getUserData: () => app.getPath("userData"),
      connectionStore,
      bundledDriverPath,
      onChange: (connection) => {
        notifyState(connection);
        followLinuxConnection(helperRestarts, connection);
      },
    });
  } catch (error) {
    console.error("[cua] Bundled Linux driver failed integrity validation:", error);
    linuxRuntime = createUnavailableLinuxRuntime({
      connectionStore,
      onChange: (connection) => notifyState(connection),
    });
  }
  return linuxRuntime;
}

/** The app's own server child gets the driver connection, and every change to it, over its private port. */
export function grantLocalComputer(proc, isCurrent) {
  localComputerGrant.attach(proc, isCurrent);
}

function notifyState(connection) {
  localComputerGrant.changed();
  stateListener(connection);
}

export function setCuaStateListener(listener) {
  stateListener = typeof listener === "function" ? listener : () => {};
}

function persistAndNotify(next) {
  const connection = connectionStore.persist(next);
  notifyState(connection);
  return connection;
}

export function resolveWindowsDriver() {
  for (const candidate of WIN_INSTALLED_DRIVERS) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function resolveDriverBinary() {
  if (process.env.CUA_DRIVER_PATH) return process.env.CUA_DRIVER_PATH;
  if (app.isPackaged) {
    const bundled = path.join(process.resourcesPath, "cua-driver" + (process.platform === "win32" ? ".exe" : ""));
    if (fs.existsSync(bundled)) return bundled;
  }

  if (process.platform === "win32") {
    const staged = path.join(app.getAppPath(), ".aibot-scratch/build/native", "cua-win32-x64", "cua-driver.exe");
    return fs.existsSync(staged) ? staged : resolveWindowsDriver();
  }
  return null;
}

export function resolveEmbeddedDriverBinary(binary) {
  if (process.platform !== "win32" || process.env.CUA_DRIVER_PATH) return binary;
  const folder = app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), ".aibot-scratch/build/native", "cua-win32-x64");
  if (binary !== path.join(folder, "cua-driver.exe")) return binary;
  const background = path.join(folder, "cua-driver-background.exe");
  if (!fs.existsSync(background)) throw new Error(app.isPackaged
    ? "Packaged background CUA driver is missing; reinstall AI Bot"
    : "Development background CUA driver is missing; run npm run build:cua:win");
  return background;
}

async function loadEmbeddedSdk() {
  if (!app.isPackaged) return import("@trycua/cua-driver/embedded");
  process.env.AI_BOT_CUA_SDK_LIBRARY = path.join(process.resourcesPath, "cua-sdk", "native", "cua_driver_sdk.dll");
  return import(pathToFileURL(path.join(process.resourcesPath, "cua-sdk", "cua-sdk.mjs")).href);
}

function embeddedSocketPath() {
  if (process.platform === "win32") return `\\\\.\\pipe\\cua-aibot-${process.pid}`;
  const preferred = path.join(os.tmpdir(), `cua-aibot-${process.pid}.sock`);
  return preferred.length < 100 ? preferred : `/tmp/cua-aibot-${process.pid}.sock`;
}

async function startEmbedded(binary, signal) {
  // The packaged app ships no general node_modules, so a bare package import only works in dev.
  const sdk = await loadEmbeddedSdk();
  signal.throwIfAborted();
  // The native SDK owns the child lifecycle but exposes no windowsHide option.
  const host = sdk.EmbeddedCuaDriverHost.withOptions({
    binaryPath: resolveEmbeddedDriverBinary(binary),
    hostBundleId: HOST_BUNDLE_ID,
    // The SDK's default socket has the start's random id in it; a fixed one stays valid for a bridge that outlives a restart.
    socketPath: embeddedSocketPath(),
    approveCapabilityManifest: false,
    approveSessionPolicy: false,
    dangerouslyBypassApprovals: false,
    environment: [],
    inheritStderr: true,
    noOverlay: false,
    captureStderr: false,
  });
  try {
    const conn = await host.start({ signal });
    signal.throwIfAborted();
    embeddedHost = host;
    embeddedGeneration = conn.generation;
    return {
      mode: "embedded",
      socketPath: conn.socketPath,
      mcpCommand: binary,
      mcpArgs: ["mcp", "--embedded", "--socket", conn.socketPath],
      mcpEnv: { ...CUA_ENV, CUA_DRIVER_EMBEDDED: "1", CUA_DRIVER_HOST_BUNDLE_ID: HOST_BUNDLE_ID },
    };
  } catch (err) {
    try {
      await host.stop();
    } catch {
    }
    host.uniffiDestroy?.();
    throw err;
  }
}

export async function startCua({ attempt = 0 } = {}) {
  if (process.platform === "linux") return (await ensureLinuxRuntime()).initialize();
  if (process.platform !== "win32") return persistAndNotify({ mode: "unavailable", reasonCode: "unsupported-platform", reason: "Local control is not available on this platform." });
  clearTimeout(retryTimer);
  retryTimer = null;
  lifecycleGeneration++;
  startupAbort?.abort();
  startupAbort = new AbortController();
  const { signal } = startupAbort;
  const binary = resolveDriverBinary();
  if (!binary) {
    return persistAndNotify({
      mode: "unavailable",
      reason: "cua-driver binary not found",
    });
  }

  let nextConnection;
  try {
    nextConnection = await startEmbedded(binary, signal);
  } catch (err) {
    signal.throwIfAborted();
    nextConnection = { mode: "unavailable", reason: `embedded host failed: ${driverFailure(err)}` };
  }

  signal.throwIfAborted();
  if (nextConnection.mode === "embedded") watchEmbeddedHost(embeddedHost, embeddedGeneration);
  if (nextConnection.mode === "embedded") helperRestarts.started();
  if (process.platform === "win32" && nextConnection.mode === "unavailable" && !driverBlocked(nextConnection.reason) && attempt < RETRY_AFTER_MS.length) {
    retryTimer = setTimeout(() => { retryTimer = null; void startCua({ attempt: attempt + 1 }).catch(() => {}); }, RETRY_AFTER_MS[attempt]);
    retryTimer.unref?.();
  }
  return persistAndNotify(nextConnection);
}

function watchEmbeddedHost(host, generation) {
  const gone = (detail) => {
    // An exit we asked for is not a crash: stopCua forgets the host first.
    if (host !== embeddedHost) return;
    embeddedHost = null;
    embeddedGeneration = null;
    void host.stop().catch(() => {}).finally(() => host.uniffiDestroy?.());
    helperRestarts.exited(detail);
  };
  void host.waitForExit(generation).then(
    (exit) => gone(`code ${exit?.code ?? "none"}`),
    (error) => gone(driverFailure(error)),
  );
}

export async function stopCua() {
  helperRestarts.reset();
  clearTimeout(retryTimer);
  retryTimer = null;
  lifecycleGeneration++;
  startupAbort?.abort();
  startupAbort = null;
  if (linuxRuntime) {
    await linuxRuntime.shutdown();
    if (linuxBundleStage) {
      cleanupAppImageCuaBundle(linuxBundleStage);
      linuxBundleStage = null;
    }
    return;
  }
  const host = embeddedHost;
  embeddedHost = null;
  embeddedGeneration = null;
  if (host) {
    try {
      await host.stop();
      host.uniffiDestroy?.();
    } catch {
    }
  }
  if (!startupAbort && connectionStore.get()) {
    persistAndNotify({ mode: "unavailable", reason: "desktop-host-stopped" });
  }
}


function restartCua() {
  const platformLabel = "Windows";
  controlRetry ??= (async () => {
    try {
      const stopping = stopCua();
      const generation = lifecycleGeneration;
      await stopping;
      if (generation !== lifecycleGeneration) throw new Error("Computer use restart cancelled");
      const connection = await startCua();
      const ready = connection?.mode === "embedded";
      return {
        enabled: ready,
        status: ready ? "ready" : "error",
        reasonCode: ready ? undefined : connection?.reasonCode ?? "permissions-required",
        message: connection?.reason,
      };
    } catch (error) {
      console.error(`[cua] ${platformLabel} retry failed:`, error);
      return {
        enabled: false,
        status: "error",
        reasonCode: "permissions-required",
        message: error instanceof Error ? error.message : String(error),
      };
    }
  })().finally(() => { controlRetry = null; });
  return controlRetry;
}


export async function requestComputerUse() {
  if (process.platform === "win32") return restartCua();
  if (process.platform !== "linux") return null;
  helperRestarts.reset();
  try {
    await (await ensureLinuxRuntime({ recheck: true })).enable();
  } catch (error) {
    console.error("[cua] Linux enable failed:", error);
  }
  return (await ensureLinuxRuntime()).getStatus();
}

export function registerCuaIpc() {
  ipcMain.handle("cua:connection", localOnly("cua:connection", () => connectionStore.get()));
  ipcMain.handle("cua:linux-status", localOnly("cua:linux-status", async () =>
    process.platform === "linux"
      ? (await ensureLinuxRuntime()).getStatus()
      : { enabled: false, status: "unavailable", reasonCode: "unsupported-platform" },
  ));
  ipcMain.handle("cua:linux-enable", localOnly("cua:linux-enable", async () => {
    if (process.platform !== "linux") {
      return { enabled: false, status: "unavailable", reasonCode: "unsupported-platform" };
    }
    helperRestarts.reset();
    try {
      await (await ensureLinuxRuntime({ recheck: true })).enable();
    } catch (error) {
      console.error("[cua] Linux enable failed:", error);
    }
    return (await ensureLinuxRuntime()).getStatus();
  }));
  ipcMain.handle("cua:linux-disable", localOnly("cua:linux-disable", async () => {
    if (process.platform !== "linux") {
      return { enabled: false, status: "unavailable", reasonCode: "unsupported-platform" };
    }
    helperRestarts.reset();
    try {
      await (await ensureLinuxRuntime()).disable();
    } catch (error) {
      console.error("[cua] Linux disable failed:", error);
    }
    return (await ensureLinuxRuntime()).getStatus();
  }));
  ipcMain.handle("cua:linux-retry", localOnly("cua:linux-retry", async () => {
    if (process.platform === "win32") return restartCua();
    if (process.platform !== "linux") {
      return { enabled: false, status: "unavailable", reasonCode: "unsupported-platform" };
    }
    helperRestarts.reset();
    try {
      await (await ensureLinuxRuntime({ recheck: true })).retry();
    } catch (error) {
      console.error("[cua] Linux retry failed:", error);
    }
    return (await ensureLinuxRuntime()).getStatus();
  }));
}
