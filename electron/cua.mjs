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
import { createHelperRestarts, HELPER_RESTARTING } from "./cua-restart.mjs";

const { localOnly } = localOriginModule;

const require = createRequire(import.meta.url);
const { createCuaConnectionStore } = require("./cua-connection.cjs");


const { driverBlocked } = require("./capabilities.cjs");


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
let updatePaused = false;


// Omarchy without Cua's Hyprland plugin: the person can turn the plugin on, so Enable and Try again look again.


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
    
    const connection = await startCua({ attempt: RETRY_AFTER_MS.length });
    if (connection?.mode === "embedded") return true;
    return driverBlocked(connection?.reason) ? "needs-person" : false;
  },
  report: (reason) => { persistAndNotify({ mode: "unavailable", reason }); },
  log: (line) => console.error(`[cua] ${line}`),
});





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
  if (updatePaused) throw new Error("Computer control paused for update");
  
  if (process.platform !== "win32") return persistAndNotify({ mode: "unavailable", reasonCode: "unsupported-platform", reason: "Local control is not available on this platform." });
  clearTimeout(retryTimer);
  retryTimer = null;
  lifecycleGeneration++;
  startupAbort?.abort();
  startupAbort = new AbortController();
  const { signal } = startupAbort;
  const binary = resolveDriverBinary();
  if (!binary) {
    startupAbort = null;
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
  startupAbort = null;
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
    if (host !== embeddedHost) return;
    embeddedHost = null;
    embeddedGeneration = null;
    if (updatePaused) return;
    void host.stop().catch(() => {}).finally(() => host.uniffiDestroy?.());
    helperRestarts.exited(detail);
  };
  void host.waitForExit(generation).then(
    (exit) => gone(`code ${exit?.code ?? "none"}`),
    (error) => gone(driverFailure(error)),
  );
}

export async function pauseCuaForUpdate() {
  if (updatePaused || controlRetry || startupAbort) throw new Error("Computer control is changing");
  updatePaused = true;
  const restart = Boolean(embeddedHost || retryTimer || connectionStore.get()?.reason === HELPER_RESTARTING);
  const stopping = restart ? stopCua({ forUpdate: true }) : null;
  const generation = lifecycleGeneration;
  const resume = () => {
    if (!updatePaused || generation !== lifecycleGeneration) return;
    updatePaused = false;
    if (restart && !embeddedHost) void startCua().catch(error => console.error("[cua] resume failed:", error));
  };
  try {
    await stopping;
    return resume;
  } catch (error) {
    resume();
    throw error;
  }
}

export async function stopCua({ forUpdate = false } = {}) {
  helperRestarts.reset();
  clearTimeout(retryTimer);
  retryTimer = null;
  const generation = ++lifecycleGeneration;
  startupAbort?.abort();
  startupAbort = null;
  
  const host = embeddedHost;
  if (host && forUpdate) {
    try {
      await host.stop({ signal: AbortSignal.timeout(5000) });
    } catch (error) {
      if (!embeddedHost && generation === lifecycleGeneration) host.uniffiDestroy?.();
      throw error;
    }
    if (generation !== lifecycleGeneration) return;
  }
  embeddedHost = null;
  embeddedGeneration = null;
  if (host) {
    try {
      if (!forUpdate) await host.stop();
      host.uniffiDestroy?.();
    } catch {
    }
  }
  if (generation === lifecycleGeneration && connectionStore.get()) {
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
  return process.platform === "win32" && !updatePaused ? restartCua() : null;
}

export function registerCuaIpc() {
  ipcMain.handle("cua:connection", localOnly("cua:connection", () => connectionStore.get()));
  for (const action of ["status", "enable", "disable", "retry"]) {
    const channel = "cua:linux-" + action;
    ipcMain.handle(channel, localOnly(channel, () => ({ enabled: false, status: "unavailable", reasonCode: "unsupported-platform" })));
  }
}
