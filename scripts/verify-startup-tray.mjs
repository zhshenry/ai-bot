// Disposable real-Electron check. No workspace, server, credentials or CUA.
// Run with Node: node scripts/verify-startup-tray.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const flag = "--omb-startup-fixture";
if (!process.versions.electron) {
  const output = mkdtempSync(join(tmpdir(), "openmausbot-startup-evidence-"));
  const env = { ...process.env, HOME: output, USERPROFILE: output,
    APPDATA: join(output, "roaming"), LOCALAPPDATA: join(output, "local") };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(createRequire(import.meta.url)("electron"),
    [fileURLToPath(import.meta.url), flag, output], { env, stdio: "inherit" });
  const watchdog = setTimeout(() => child.kill(), 45_000);
  const code = await new Promise(resolve => {
    child.on("error", error => { console.error(error); resolve(1); });
    child.on("exit", value => resolve(value ?? 1));
  });
  clearTimeout(watchdog);
  console.log(`Startup/tray evidence: ${output}`);
  assert.equal(code, 0, "Electron fixture failed");
  assert.equal(JSON.parse(readFileSync(join(output, "receipt.json"), "utf8")).passed, true);
} else {
  assert.ok(process.argv.includes(flag));
  const output = process.argv[process.argv.indexOf(flag) + 1];
  const record = value => appendFileSync(join(output, "progress.log"), `${value}\n`);
  const { app, BrowserWindow, Menu, Tray, nativeImage, session } = await import("electron");
  const { createSystemTray } = await import("../electron/system-tray.mjs");
  app.setPath("userData", join(output, "profile"));
  app.setPath("sessionData", join(output, "profile"));
  app.commandLine.appendSwitch("disable-background-networking");
  app.on("window-all-closed", () => {});
  void app.whenReady().then(async () => {
  record("ready");
  session.defaultSession.webRequest.onBeforeRequest((request, callback) => {
    callback({ cancel: !request.url.startsWith("data:") });
  });
  const iconPath = fileURLToPath(new URL("../electron/resources/app-icon.png", import.meta.url));
  let active, quitting = false, tray, trayMenu;
  const requestQuit = () => { quitting = true; };
  try {
    tray = createSystemTray({ Tray,
      Menu: { buildFromTemplate: template => (trayMenu = Menu.buildFromTemplate(template)) },
      nativeImage, iconPath, getWindow: () => active, onQuit: requestQuit });
    const win = new BrowserWindow({ show: false, width: 500, height: 360, icon: iconPath,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    active = win;
    win.on("show", () => tray.windowShown(win));
    await win.loadURL("data:text/html,<title>AI Bot</title><div id='root'>Workspace ready</div>");
    win.show();
    await delay(150);
    assert.equal(BrowserWindow.getAllWindows().length, 1);
    assert.equal(await win.webContents.executeJavaScript("typeof process"), "undefined");
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, "workspace.png"), (await win.webContents.capturePage()).toPNG());
    tray.hide(win);
    assert.equal(win.isVisible(), false);
    assert.equal(tray.show(), true);
    record(`restore visible=${win.isVisible()} minimized=${win.isMinimized()}`);
    for (let i = 0; i < 50 && !win.isVisible(); i++) await delay(20);
    assert.equal(win.isVisible(), true);
    assert.equal(tray.isHidden(), false);
    // Select the real native MenuItem without manipulating the operator's tray.
    trayMenu.items[2].click();
    assert.equal(quitting, true);
    tray.destroy(); win.destroy();
    record("checks complete");
    writeFileSync(join(output, "receipt.json"), JSON.stringify({
      passed: true, platform: process.platform, screenshot: "workspace.png",
      checks: ["single sandboxed workspace", "tray hides workspace", "tray restores workspace", "quit callback"],
      limitations: "No full application, OS popup clicks, installed package, update download or CUA startup exercised.",
    }, null, 2));
    app.exit(0);
  } catch (error) {
    console.error(error); tray?.destroy(); app.exit(1);
  }
  }).catch(error => { console.error(error); app.exit(1); });
}
