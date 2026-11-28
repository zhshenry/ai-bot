import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";
import test from "node:test";
import nativeText from "./native-text.cjs";
import { createLendingIndicator } from "./lending-indicator.mjs";
import { createSystemTray } from "./system-tray.mjs";

const iconPath = fileURLToPath(new URL("./resources/app-icon.png", import.meta.url));
class Window extends EventEmitter {
  constructor() {
    super(); this.destroyed = false; this.visible = false;
  }
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; this.emit("closed"); }
  show() { this.visible = true; this.emit("show"); }
  hide() { this.visible = false; }
  focus() { this.focused = true; }
  isMinimized() { return this.minimized ?? false; }
  minimize() { this.minimized = true; }
  restore() { this.minimized = false; }
  setSkipTaskbar(value) { this.skipTaskbar = value; }
}
function fixture() {
  const calls = [];
  let trayInstance;
  class Tray extends EventEmitter {
    constructor() { super(); trayInstance = this; }
    setToolTip(value) { this.tooltip = value; }
    setContextMenu(value) { this.menu = value; }
    isDestroyed() { return this.destroyed ?? false; }
    destroy() { this.destroyed = true; calls.push("destroy-tray"); }
  }
  const win = new Window();
  const tray = createSystemTray({ Tray, Menu: { buildFromTemplate: value => value },
    nativeImage: { createFromPath: () => ({ resize: () => ({}) }) }, iconPath,
    getWindow: () => win, onQuit: () => calls.push("quit") });
  win.on("show", () => tray.windowShown(win));
  return { win, tray, trayInstance, calls };
}

test("the tray menu speaks the app's language and updates when it changes", () => {
  const text = nativeText.createNativeText({ saved: "en" });
  let trayInstance;
  class Tray extends EventEmitter {
    constructor() { super(); trayInstance = this; }
    setToolTip(value) { this.tooltip = value; }
    setContextMenu(value) { this.menu = value; }
    isDestroyed() { return false; }
  }
  const tray = createSystemTray({ Tray, Menu: { buildFromTemplate: value => value }, nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
    iconPath, getWindow: () => null, onQuit: () => {}, t: text.t });
  assert.deepEqual(trayInstance.menu.map(item => item.label), ["Open AI Bot", undefined, "Quit AI Bot"]);
  text.set("zh");
  tray.relabel();
  assert.deepEqual(trayInstance.menu.map(item => item.label), ["打开 AI Bot", undefined, "退出 AI Bot"]);
  assert.equal(trayInstance.tooltip, "AI Bot");
});

test("tray restores minimized windows, supports explicit quit, and disposes once", () => {
  const { win, tray, trayInstance, calls } = fixture();
  win.minimize(); tray.hide(win); trayInstance.emit("click");
  assert.equal(win.minimized, false); assert.equal(win.focused, true);
  assert.equal(win.skipTaskbar, false);
  trayInstance.menu[2].click();
  tray.destroy(); tray.destroy();
  assert.deepEqual(calls, ["quit", "destroy-tray"]);
  win.destroy(); assert.equal(tray.show(), false);
});

test("on Linux the lending indicator borrows the one tray icon and hands Open and Quit back", () => {
  const made = [], opened = [];
  class Tray extends EventEmitter {
    constructor() { super(); made.push(this); }
    setToolTip(value) { this.tooltip = value; }
    setTitle(value) { this.title = value; }
    setContextMenu(value) { this.menu = value; }
    isDestroyed() { return this.destroyed ?? false; }
    destroy() { this.destroyed = true; }
  }
  const fakes = { Menu: { buildFromTemplate: value => value }, nativeImage: { createFromPath: () => ({ resize: () => ({}) }) }, iconPath };
  const win = new Window();
  const tray = createSystemTray({ ...fakes, Tray, getWindow: () => win, onQuit: () => {} });
  const labels = () => made[0].menu.filter(item => item.label).map(item => item.label);
  const openQuit = labels();
  const lending = createLendingIndicator({ ...fakes, Tray: tray.Borrowed,
    onPause: () => {}, onResume: () => {}, onActivity: () => {}, device: "PC" });
  win.on("show", () => opened.push("show"));

  lending.update({ clouds: ["My Cloud"], using: [], paused: false });
  assert.equal(made.length, 1, "no second tray icon");
  assert.match(made[0].tooltip, /^AI Bot: My Cloud/);
  assert.ok(labels().includes("Pause"));
  tray.relabel();
  assert.ok(labels().includes("Pause"), "a language change does not put Open and Quit over the lending menu");
  made[0].emit("click");
  assert.deepEqual(opened, ["show"], "a click still opens the window");

  lending.update({ clouds: [], using: [], paused: false });
  assert.equal(made[0].isDestroyed(), false);
  assert.equal(made[0].tooltip, "AI Bot");
  assert.deepEqual(labels(), openQuit);

  lending.update({ clouds: ["My Cloud"], using: [], paused: false });
  assert.equal(made.length, 1);
  assert.ok(labels().includes("Pause"), "lending again borrows the icon again");
  lending.destroy(); tray.destroy();
  assert.equal(made[0].isDestroyed(), true);
});
