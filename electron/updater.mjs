
// because the packaged app ships no node_modules.
import { app, clipboard, ipcMain } from "electron";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import {
  HAND_OFF_PACKAGE_TYPES,
  linuxPackageType,
  packageInstallCommand,
  stagedInstallFile,
} from "./package-install-command.mjs";
import { canInstallElevated, installPackageElevated } from "./elevated-install.mjs";
import { releaseSingleInstanceLock } from "./single-instance.mjs";
import { openBlankTerminal } from "./terminal-launch.mjs";
import { UPDATE_TEXT } from "./update-errors.mjs";
import { createUpdaterCoordinator } from "./updater-coordinator.mjs";
import { prepareWindowsUpdate } from "./update-stage.mjs";
import { launchAfter, updateSeen } from "./update-when-quiet.mjs";
import { updateWords } from "./update-words.mjs";
import { readUpdatePreferences, saveUpdatePreferences } from "./update-preferences.mjs";

const require = createRequire(import.meta.url);

let autoUpdater = null;
let win = null;
let state = { status: "idle" };
let updaterCoordinator = null;
let pageAllowed = () => false;
let launch = null;
let preferences = null;
let preferenceOperation = false;

const QUIET_PLATFORMS = new Set([ "win32"]);

function quietRecord() {
  const file = join(app.getPath("userData"), "update-when-quiet.json");
  return {
    read: () => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } },
    write: (value) => {
      try {
        writeFileSync(`${file}.tmp`, JSON.stringify(value ?? null), { mode: 0o600 });
        renameSync(`${file}.tmp`, file);
      } catch {
      }
    },
  };
}

function launched() {
  launch ??= app.isPackaged && QUIET_PLATFORMS.has(process.platform)
    ? launchAfter(quietRecord(), { version: app.getVersion() })
    : { hidden: false, updated: null };
  return launch;
}


export function reopenedOutOfSight() {
  const { hidden } = launched();

  return hidden;
}

function view() {
  preferences ??= readUpdatePreferences(app.getPath("userData"));
  return {
    ...state,
    ...preferences,
    ...(launch?.updated ? { updated: launch.updated } : {}),
  };
}

function updaterLogger() {
  const directory = app.getPath("logs");
  const file = join(directory, "updater.log");
  const write = (level, values) => {
    try {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const message = values
        .map((value) => (value instanceof Error ? value.stack ?? value.message : String(value)))
        .join(" ");
      appendFileSync(file, `[${new Date().toISOString()}] [${level}] ${message}\n`, { mode: 0o600 });
    } catch {
    }
  };
  return Object.fromEntries(["debug", "info", "warn", "error"].map((level) => [level, (...values) => write(level, values)]));
}

// electron-updater would install a .deb through a polkit root prompt and `dpkg -i` (no dependency resolution) over the running app.
// A .deb is installed by elevated-install.mjs when a password prompt can be shown; every system package otherwise gets the hand-off below.
const HAND_OFF_TYPES = new Set(HAND_OFF_PACKAGE_TYPES);

// The command is never executed for the person, so nothing here becomes a process argument.
export function handOffDownloadedPackage(packageType) {
  return async (files) => {
    const target = stagedInstallFile(files);
    const command = packageInstallCommand(packageType, target);
    clipboard.writeText(command);
    return { command, terminalOpened: await openBlankTerminal() };
  };
}

export function installDownloadedPackage(files, { sha512 } = {}) {
  return installPackageElevated({ file: stagedInstallFile(files), sha512 });
}

// The install replaced the files under this process, so reopen at once; the lock goes first or the new copy exits (see main.mjs).
function relaunchAfterInstall() {
  releaseSingleInstanceLock(app);
  app.relaunch();
  app.quit();
}

function setState(patch) {
  if (patch.status && !["downloaded", "installing"].includes(patch.status)) {
    delete state.tasks;
    delete state.prepared;
  }
  const { messageCode: _stale, messageKey: _key, messageParams: _params, ...kept } = state;
  state = { ...(Object.hasOwn(patch, "message") ? kept : state), ...patch };
  try {
    const contents = win?.webContents;
    if (contents && pageAllowed({ sender: contents, senderFrame: contents.mainFrame })) contents.send("update:state", view());
  } catch {
  }
}

export function sendUpdaterState() {
  setState({});
}

/** How long a server's page's answer stands before it may ask again: one click never opens a second dialog. */
export const SERVER_PAGE_ASK_COOLDOWN_MS = 10_000;
let serverPageAsk = null;

async function askForServerPage(confirmRestart, server) {
  if (!updaterCoordinator) return "unavailable";
  if (state.status !== "downloaded") await updaterCoordinator.check(true);
  if (state.status === "downloaded") {
    if (!(await confirmRestart(state.version ?? "", server))) return "later";
    if (state.tasks?.length || (await updaterCoordinator.install()) === false) return "later";
    return "installing";
  }
  if (state.status === "downloading" || state.status === "preparing" || state.status === "available") return "downloading";
  return state.status === "error" ? "failed" : "current";
}

/** What a server's page learns when it asks for this app's own update; never the updater's state. Asks at once share
 * one answer, and that answer stands for SERVER_PAGE_ASK_COOLDOWN_MS. `server`: the asking page's address, for the dialog. */
export function updateForServerPage(confirmRestart, server = "", now = Date.now) {
  if (serverPageAsk && (!serverPageAsk.done || now() - serverPageAsk.done < SERVER_PAGE_ASK_COOLDOWN_MS)) return serverPageAsk.answer;
  const ask = { done: 0, answer: null };
  ask.answer = askForServerPage(confirmRestart, server).finally(() => { ask.done = now(); });
  serverPageAsk = ask;
  return ask.answer;
}

/** `serverPage`: the address of the page this app's window shows when it may ask for this app's update
 * (`update:for-server-page`), a server from the Server menu newer than the app; null for any other sender. Nothing restarts
 * until `confirmRestart`, this app's own dialog naming that address, says so. */
export function registerUpdaterIpc({ pageAllowed: allowed, serverPage = () => null, confirmRestart = async () => false }) {
  pageAllowed = allowed;
  const guarded = (channel, handler) => (event, ...args) => {
    if (!pageAllowed(event)) throw new Error(`${channel} is only available in this app's window`);
    return handler(...args);
  };
  ipcMain.handle("update:get-state", guarded("update:get-state", view));
  ipcMain.handle("update:check", guarded("update:check", () => updaterCoordinator?.check(true)));
  ipcMain.handle("update:install", guarded("update:install", () => state.status === "downloaded" ? updaterCoordinator?.install() : undefined));
  const setPreference = async (name, enabled, apply) => {
    if (typeof enabled !== "boolean") throw new TypeError("Expected a boolean update preference.");
    if (preferenceOperation || state.status === "installing") throw new Error("An update action is already running.");
    preferenceOperation = true;
    try {
      const next = { ...(preferences ?? readUpdatePreferences(app.getPath("userData"))), [name]: enabled };
      saveUpdatePreferences(app.getPath("userData"), next);
      preferences = next;
      setState({});
      await apply(enabled);
      return view();
    } finally {
      preferenceOperation = false;
    }
  };
  ipcMain.handle("update:set-prerelease", guarded("update:set-prerelease", enabled => setPreference("allowPrerelease", enabled, value => updaterCoordinator?.changeChannel(value))));
  ipcMain.handle("update:set-automatic", guarded("update:set-automatic", enabled => setPreference("autoUpdate", enabled, value => updaterCoordinator?.setAutomaticUpdates(value))));
  ipcMain.handle("update:for-server-page", (event) => {
    const server = serverPage(event);
    if (!server) throw new Error("update:for-server-page is only available to the page this app's window shows");
    return updateForServerPage(confirmRestart, server);
  });
  ipcMain.handle("update:seen", guarded("update:seen", () => {
    if (!launch?.updated) return;
    updateSeen(quietRecord());
    launch = { ...launch, updated: null };
    setState({});
  }));
}

/** Updates install on the person's Restart ("restart"), through their package manager ("package"), or not from this app ("none"). */
export function unattendedUpdates() {
  if (!updaterCoordinator) return "none";
  return state.installMode === "handoff" ? "package" : "restart";
}


export function attachUpdaterWindow(mainWindow) {
  win = mainWindow;
}

export function startUpdater(checkWork) {
  const unavailable = !app.isPackaged ? "development"
    : process.platform === "win32" && process.env.PORTABLE_EXECUTABLE_DIR ? "portable"
      : !existsSync(join(process.resourcesPath, "app-update.yml")) ? "unconfigured" : null;
  if (unavailable) {
    updaterCoordinator = null;
    const key = { development: "native.update.development", portable: "native.update.portable", unconfigured: "native.update.unconfigured" }[unavailable];
    setState({ enabled: false, status: "idle", ...updateWords(key) });
    return;
  }
  let CancellationToken;
  try {
    ({ autoUpdater, CancellationToken } = require("./vendor/electron-updater.cjs"));
  } catch {
    updaterCoordinator = null;
    setState({ enabled: false, status: "error", message: UPDATE_TEXT.unavailable, messageCode: "unavailable" });
    return;
  }

  autoUpdater.setFeedURL({ provider: "github", owner: "zhshenry", repo: "ai-bot" });
  preferences ??= readUpdatePreferences(app.getPath("userData"));
  autoUpdater.allowPrerelease = preferences.allowPrerelease;
  autoUpdater.allowDowngrade = false;
  autoUpdater.autoDownload = false;
  autoUpdater.logger = updaterLogger();

  // Broadcast the install flavour before the first check so the banner never offers a restart it cannot deliver.
  const packageType = linuxPackageType({ readMarker: (file) => (existsSync(file) ? readFileSync(file, "utf8") : null) });
  const handOff = HAND_OFF_TYPES.has(packageType);

  autoUpdater.autoInstallOnAppQuit = false;
  const elevated = packageType === "deb" && canInstallElevated();
  setState({ enabled: true, checked: false, status: "idle", installMode: handOff && !elevated ? "handoff" : "restart" });
  updaterCoordinator = createUpdaterCoordinator(autoUpdater, setState, {
    autoUpdate: preferences.autoUpdate,
    ...(process.platform === "win32" && typeof checkWork === "function" ? {
      checkWork,
      prepare: (info, signal, failed) => prepareWindowsUpdate(info, signal, failed, () => app.quit()),
    } : {}),
    handOffInstall: handOff ? handOffDownloadedPackage(packageType) : null,
    elevatedInstall: elevated ? installDownloadedPackage : null,
    relaunch: elevated ? relaunchAfterInstall : null,
    ...(CancellationToken ? { createCancellationToken: () => new CancellationToken() } : {}),
  });
  setTimeout(() => void updaterCoordinator?.check(), 30_000).unref?.();
  setInterval(() => void updaterCoordinator?.check(), 4 * 60 * 60 * 1000).unref?.();
}
