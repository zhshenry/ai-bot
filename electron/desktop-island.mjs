import { join } from "node:path";
import { IslandStore } from "./island-store.mjs";
import { watchFullscreen } from "./island-fullscreen.mjs";

export function islandBounds(area, dock, expanded) {
  const [w, h] = dock === "top" ? [580, expanded ? 270 : 40] : expanded ? [320, 560] : [64, 360];
  const width = Math.max(1, Math.min(w, area.width - 24)), height = Math.max(1, Math.min(h, area.height - 12));
  return { x: dock === "left" ? area.x : dock === "right" ? area.x + area.width - width : Math.round(area.x + (area.width - width) / 2),
    y: dock === "top" ? area.y : Math.round(area.y + (area.height - height) / 2), width, height };
}

export function islandAssistantBounds(anchor, area, dock) {
  const width = Math.max(1, Math.min(400, area.width - 24)), height = Math.max(1, Math.min(610, area.height - 24));
  const x = dock === "right" ? anchor.x - width - 12 : anchor.x + (dock === "left" ? anchor.width + 12 : 12);
  const y = dock === "top" ? anchor.y + anchor.height + 12 : anchor.y - 32;
  return { x: Math.max(area.x + 12, Math.min(x, area.x + area.width - width - 12)), y: Math.max(area.y + 12, Math.min(y, area.y + area.height - height - 12)), width, height };
}

export function islandSenderAllowed(event, windows, origin) {
  if (!windows.some(win => win && !win.isDestroyed() && win.webContents === event.sender)) return false;
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) return false;
  try { return new URL(event.senderFrame.url).origin === origin; } catch { return false; }
}
export function installDesktopIsland({ app, BrowserWindow, ipcMain, screen, powerMonitor, dialog, shell, nativeImage, preload, origin, rendererArguments, mainWindow, icon }) {
  let store, island = null, chat = null, expanded = false, page = "shelf", chatPinned = true, chatRequest = 0, wantsChat = false;
  let quitting = false, dialogs = 0, motion, recovery, stopFullscreen, fullscreen = false, locked = false, suspended = false;
  let layoutKey, layoutVersion = 0, painted = false;
  let fullscreenDetection = process.platform === "win32";
  const data = () => store ??= new IslandStore(join(app.getPath("userData"), "island"));
  const windows = () => [mainWindow(), island, chat];
  const display = () => screen.getAllDisplays().find(item => item.id === data().settings.displayId) ?? screen.getPrimaryDisplay();
  const state = () => ({ ...data().read(), expanded, page, chatPinned, chatRequest, layoutVersion, fullscreenDetection, displays: screen.getAllDisplays().map(({ id, label, size }) => ({ id, label: label || size.width + " × " + size.height })) });
  const local = win => { try { return win && !win.isDestroyed() && new URL(win.webContents.getURL()).origin === origin(); } catch { return false; } };
  const broadcast = () => { const value = state(); for (const win of windows()) if (local(win)) win.webContents.send("island:changed", value); return value; };
  const visibleBounds = (open = expanded) => islandBounds(display().workArea, data().settings.dock, open);
  function bounds(animate = false) {
    clearTimeout(motion);
    if (!island || island.isDestroyed()) return;
    const area = visibleBounds();
    const frame = visibleBounds(true);
    const nextKey = [data().settings.dock, frame.width, frame.height].join(":");
    if (layoutKey !== nextKey) {
      layoutKey = nextKey; layoutVersion++; painted = false;
      island.hide();
    }
    if (process.platform === "darwin") { island.setBounds(area); return; }
    island.setBounds(frame);
    const shape = { x: area.x - frame.x, y: area.y - frame.y, width: area.width, height: area.height };
    if (animate && !expanded) {
      // Chromium paints the shrinking edge before the native hit region releases the desktop underneath.
      island.setShape([{ x: 0, y: 0, width: frame.width, height: frame.height }]);
      motion = setTimeout(() => island?.setShape([shape]), 210);
    } else island.setShape([shape]);
  }
  function setExpanded(value, reduce = false) {
    const next = value || data().settings.pinned || dialogs > 0;
    if (expanded === next) return;
    expanded = next; bounds(!reduce && !data().settings.reducedMotion); broadcast();
  }
  const canShow = () => !quitting && data().settings.enabled && !locked && !suspended && !(data().settings.hideFullscreen && fullscreen);
  function visibility() {
    if (!island || island.isDestroyed()) return;
    if (!canShow() || !painted) { if (island.isVisible()) island.hide(); return; }
    if (!island.isVisible()) island.showInactive();
    if (!island.isAlwaysOnTop()) island.setAlwaysOnTop(true, "floating");
  }
  function makeWindow(surface, options) {
    const win = new BrowserWindow({ show: false, icon, backgroundColor: "#00000000", transparent: true, frame: false, skipTaskbar: true, maximizable: false, fullscreenable: false, ...options, webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: surface !== "island", additionalArguments: rendererArguments() } });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    const guard = (event, url) => { try { if (new URL(url).origin === origin()) return; } catch {} event.preventDefault(); };
    win.webContents.on("will-navigate", guard);
    win.webContents.on("will-redirect", guard);
    win.webContents.on("will-frame-navigate", details => { if (!details.isMainFrame) details.preventDefault(); });
    win.on("close", event => {
      if (quitting) return;
      event.preventDefault();
      if (surface === "island") { data().patch({ enabled: false, pinned: false }); expanded = false; sync(); broadcast(); }
      else { wantsChat = false; win.hide(); }
    });
    win.once("ready-to-show", () => {
      if (quitting) return;
      if (surface === "island") visibility();
      else if (wantsChat && data().settings.enabled && !locked && !suspended) { win.show(); win.focus(); }
    });
    void win.loadURL(origin() + "/?window=" + surface).catch(() => {});
    return win;
  }
  function sync() {
    if (quitting) return;
    if (!data().settings.enabled) {
      wantsChat = false; island?.hide(); chat?.hide(); stopFullscreen?.(); stopFullscreen = undefined; fullscreen = false; return;
    }
    if (!island || island.isDestroyed()) {
      island = makeWindow("island", { resizable: false, alwaysOnTop: true, hasShadow: false, ...visibleBounds(true) });
      island.setAlwaysOnTop(true, "floating");
      island.on("closed", () => { island = null; layoutKey = undefined; painted = false; });
    }
    if (!stopFullscreen && process.platform === "win32") stopFullscreen = watchFullscreen(value => {
      const wasAvailable = fullscreenDetection;
      fullscreenDetection = true;
      if (value !== fullscreen || !wasAvailable) { fullscreen = value; visibility(); if (!wasAvailable) broadcast(); }
    }, () => { if (!quitting) { fullscreenDetection = false; fullscreen = false; visibility(); broadcast(); } });
    bounds(); visibility();
  }
  function openAssistant(initialPage) {
    if (!canShow()) throw new Error("island.disabled");
    page = initialPage; chatRequest++; wantsChat = true;
    setExpanded(false, true);
    const settings = data().settings;
    const area = islandAssistantBounds(visibleBounds(), display().workArea, settings.dock);
    if (!chat || chat.isDestroyed()) {
      chat = makeWindow("island-chat", { ...area, minWidth: Math.min(280, area.width), minHeight: Math.min(320, area.height), alwaysOnTop: chatPinned });
      chat.setAlwaysOnTop(chatPinned, "floating");
      chat.on("closed", () => { chat = null; });
    } else {
      if (!chat.isVisible()) chat.setBounds(area);
      if (!chat.webContents.isLoadingMainFrame()) { chat.show(); chat.focus(); }
    }
    broadcast();
  }

  const handle = (channel, action) => ipcMain.handle("island:" + channel, async (event, ...args) => {
    if (!islandSenderAllowed(event, windows(), origin())) throw new Error("Island is only available in this app's local windows.");
    const result = await action(event, ...args);
    return result;
  });
  async function chooseFiles(properties) {
    dialogs++;
    try {
      const owner = island ?? mainWindow(), options = { properties };
      return await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options));
    } finally { dialogs--; }
  }
  handle("state", () => state());
  handle("painted", (event, version) => {
    if (event.sender !== island?.webContents) throw new Error("Only the island renderer can present its layout.");
    if (version !== layoutVersion) return;
    painted = true; visibility();
  });
  handle("patch", (_event, patch) => {
    const previous = data().settings;
    data().patch(patch?.enabled === false ? { ...patch, pinned: false } : patch);
    const settings = data().settings;
    if (!settings.enabled) expanded = false;
    else if (settings.pinned) expanded = true;
    if (island && settings.dock !== previous.dock && !settings.pinned) {
      const { x, y } = screen.getCursorScreenPoint(), area = visibleBounds();
      if (x < area.x || x >= area.x + area.width || y < area.y || y >= area.y + area.height) expanded = false;
    }
    sync(); return broadcast();
  });
  handle("expand", (_event, value, reduce) => {
    if (typeof value !== "boolean") throw new Error("Invalid island state");
    setExpanded(value, reduce === true);
  });
  handle("page", (_event, value) => {
    if (value === "messages") openAssistant("messages");
    else if (value === "shelf") { page = "shelf"; setExpanded(true); }
    else throw new Error("Invalid island page");
  });
  handle("chat", (_event, action) => {
    if (action === "show") { openAssistant("shelf"); return; }
    if (action === "hide") { wantsChat = false; chat?.hide(); return; }
    if (action !== "pin" || !chat) throw new Error("Invalid island action");
    chatPinned = !chatPinned; chat.setAlwaysOnTop(chatPinned, "floating"); broadcast();
  });
  handle("navigate", (_event, destination, botId, threadId) => {
    if (destination !== "settings" && destination !== "main") throw new Error("Invalid island destination");
    const main = mainWindow();
    if (!local(main)) throw new Error("island.mainUnavailable");
    if (main.isMinimized()) main.restore();
    main.show(); main.focus();
    if (destination === "settings") main.webContents.send("app:open-settings", "islandSettings");
    else {
      if (botId && threadId && [botId, threadId].every(id => typeof id === "string" && id.length <= 256)) {
        main.webContents.send("chat:open", "aibot://thread/" + encodeURIComponent(threadId) + "?bot=" + encodeURIComponent(botId));
      }
      wantsChat = false; chat?.hide();
    }
    setExpanded(false, true);
  });

  handle("files-add", async (_event, paths, directory) => {
    if (paths === undefined) {
      const result = await chooseFiles([directory === true ? "openDirectory" : "openFile", "multiSelections"]);
      if (result.canceled) return;
      paths = result.filePaths;
    }
    data().addFiles(paths); broadcast();
  });
  handle("files-remove", (_event, id) => { data().removeFiles(id); broadcast(); });
  handle("file-open", async (_event, id) => { const error = await shell.openPath(data().file(id).path); if (error) throw new Error("island.openFailed"); });
  handle("file-icon", async (_event, id) => (await app.getFileIcon(data().file(id).path, { size: "normal" })).toDataURL());
  handle("file-drag", async (event, id) => {
    const file = data().file(id), image = await app.getFileIcon(file.path, { size: "normal" }).catch(() => nativeImage.createFromPath(icon));
    if (!image.isEmpty()) event.sender.startDrag({ file: file.path, icon: image });
  });
  handle("file-relocate", async (_event, id) => {
    const file = data().file(id), result = await chooseFiles([file.directory ? "openDirectory" : "openFile"]);
    if (!result.canceled && result.filePaths[0]) { data().relocate(id, result.filePaths[0]); broadcast(); }
  });
  handle("note-draft", (_event, draft) => { data().draft(draft); });
  handle("note-save", (_event, text, id) => { data().saveNote(text, id); broadcast(); });
  handle("note-remove", (_event, id) => { data().removeNote(id); broadcast(); });
  const changed = () => { bounds(); broadcast(); };
  const lock = () => { locked = true; visibility(); chat?.hide(); };
  const unlock = () => { locked = false; setExpanded(data().settings.pinned, true); visibility(); };
  const sleep = () => { suspended = true; visibility(); chat?.hide(); };
  const wake = () => { suspended = false; visibility(); };
  const powerEvents = [["lock-screen", lock], ["unlock-screen", unlock], ["suspend", sleep], ["resume", wake]];
  const screenEvents = ["display-added", "display-removed", "display-metrics-changed"];
  return {
    owns(event) { return islandSenderAllowed(event, [island, chat], origin()); },
    allowed(event) { return islandSenderAllowed(event, windows(), origin()); },
    start() {
      expanded = data().settings.pinned; sync();
      for (const name of screenEvents) screen.on(name, changed);
      for (const [name, fn] of powerEvents) powerMonitor.on(name, fn);
      recovery = setInterval(visibility, 1000); recovery.unref();
    },
    close() {
      quitting = true; clearTimeout(motion); clearInterval(recovery); stopFullscreen?.();
      for (const name of screenEvents) screen.removeListener(name, changed);
      for (const [name, fn] of powerEvents) powerMonitor.removeListener(name, fn);
      island?.destroy(); chat?.destroy();
      if (store?.settings.clearFilesOnExit && !store.error) store.removeFiles();
    },
  };
}
