import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { installDesktopIsland } from "./desktop-island.mjs";

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "aibot-island-presentation-"));
  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  Object.defineProperty(process, "platform", { value: "linux" });
  const windows = [], handlers = new Map();
  class Window extends EventEmitter {
    visible = false;
    destroyed = false;
    constructor(options) {
      super(); this.options = options; windows.push(this);
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: { url: "http://127.0.0.1:19999/" }, getURL() { return this.mainFrame.url; },
        setWindowOpenHandler() {}, send() {},
      });
    }
    isDestroyed() { return this.destroyed; }
    isVisible() { return this.visible; }
    isAlwaysOnTop() { return true; }
    setAlwaysOnTop() {}
    setBounds(bounds) { this.bounds = bounds; }
    setShape(shape) { this.shape = shape; }
    showInactive() { this.visible = true; }
    hide() { this.visible = false; }
    loadURL(url) { this.webContents.mainFrame.url = url; this.webContents.emit("did-start-loading"); return Promise.resolve(); }
    destroy() { this.destroyed = true; this.emit("closed"); }
  }
  const main = new Window({});
  const display = { id: 1, size: { width: 1280, height: 800 }, workArea: { x: 0, y: 0, width: 1280, height: 760 } };
  const screen = Object.assign(new EventEmitter(), { getAllDisplays: () => [display], getPrimaryDisplay: () => display, getCursorScreenPoint: () => ({ x: 1000, y: 700 }) });
  const controller = installDesktopIsland({ app: { getPath: () => directory }, BrowserWindow: Window, ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) }, screen,
    powerMonitor: new EventEmitter(), origin: () => "http://127.0.0.1:19999", rendererArguments: () => [], mainWindow: () => main });
  t.after(() => { controller.close(); Object.defineProperty(process, "platform", platform); rmSync(directory, { recursive: true, force: true }); });
  controller.start();
  const call = (channel, win = main, ...args) => handlers.get("island:" + channel)({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, ...args);
  return { windows, call, main };
}

test("the shelf stays hidden until its own renderer acknowledges the current layout", async t => {
  const { windows, call, main } = fixture(t);
  await call("patch", main, { enabled: true, hideFullscreen: false });
  const shelf = windows[1];
  assert.equal(shelf.visible, false);
  shelf.emit("ready-to-show"); assert.equal(shelf.visible, false);
  assert.equal(shelf.options.webPreferences.backgroundThrottling, false);
  const version = (await call("state")).layoutVersion;
  await assert.rejects(call("painted", main, version), /Only the island renderer/);
  await call("painted", shelf, version - 1); assert.equal(shelf.visible, false);
  await call("painted", shelf, version); assert.equal(shelf.visible, true);
});

test("a docking change rejects delayed acknowledgements from both previous positions", async t => {
  const { windows, call, main } = fixture(t);
  await call("patch", main, { enabled: true, pinned: true, hideFullscreen: false });
  const shelf = windows[1], old = (await call("state")).layoutVersion;
  await call("painted", shelf, old); assert.equal(shelf.visible, true);
  await call("patch", main, { dock: "left" }); assert.equal(shelf.visible, false);
  const left = (await call("state")).layoutVersion;
  await call("patch", main, { dock: "right" });
  await call("painted", shelf, left); assert.equal(shelf.visible, false);
  await call("painted", shelf, old); assert.equal(shelf.visible, false);
  await call("painted", shelf, (await call("state")).layoutVersion); assert.equal(shelf.visible, true);
});

test("expansion keeps the current layout visible and disabled shelves cannot reappear from an acknowledgement", async t => {
  const { windows, call, main } = fixture(t);
  await call("patch", main, { enabled: true, hideFullscreen: false });
  const shelf = windows[1], initial = (await call("state")).layoutVersion;
  await call("painted", shelf, initial);
  await call("expand", main, true, true); assert.equal(shelf.visible, true);
  await call("expand", main, false, true); assert.equal(shelf.visible, true);
  assert.equal((await call("state")).layoutVersion, initial);
  await call("patch", main, { enabled: false }); assert.equal(shelf.visible, false);
  await call("painted", shelf, initial); assert.equal(shelf.visible, false);
  await call("patch", main, { enabled: true }); assert.equal(shelf.visible, true);
});
