import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { createUpdaterCoordinator } from "../../electron/updater-coordinator.mjs";

const require = createRequire(import.meta.url);
const updaterRequire = createRequire(require.resolve("electron-updater/package.json"));
const { ElectronHttpExecutor } = updaterRequire("./out/electronHttpExecutor.js");
const { NsisUpdater } = require("../../electron/vendor/electron-updater.cjs");
const sha512 = bytes => createHash("sha512").update(bytes).digest("base64");

for (const corrupt of [false, true]) test(`GitHub release download ${corrupt ? "rejects changed bytes" : "verifies bytes before the install handoff"}`, { timeout: 20_000 }, async t => {
  const nativeUpdater = new EventEmitter(), originalLoad = Module._load;
  Module._load = function (name, ...args) { return name === "electron" ? { autoUpdater: nativeUpdater } : originalLoad.call(this, name, ...args); };
  t.after(() => { Module._load = originalLoad; });
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-update-sdk-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  mkdirSync(join(directory, "data"));
  const config = join(directory, "app-update.yml");
  writeFileSync(config, "provider: github\nowner: zhshenry\nrepo: ai-bot\nupdaterCacheDirName: ai-bot-fixture\n");
  const bytes = Buffer.alloc(128 * 1024, 73), received = [];
  const installer = "AI-Bot-0.2.0-setup.exe";
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    received.push(path);
    if (path === "/zhshenry/ai-bot/releases.atom") {
      res.end('<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>v0.2.0</title><link href="https://github.com/zhshenry/ai-bot/releases/tag/v0.2.0"/><content>AI Bot fixture release</content></entry></feed>');
    } else if (path === "/zhshenry/ai-bot/releases/latest") {
      res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ tag_name: "v0.2.0" }));
    } else if (path === "/zhshenry/ai-bot/releases/download/v0.2.0/latest.yml") {
      res.end(`version: 0.2.0\nfiles:\n  - url: ${installer}\n    sha512: ${sha512(bytes)}\n    size: ${bytes.length}\npath: ${installer}\nsha512: ${sha512(bytes)}\nreleaseDate: 2026-11-28T00:00:00.000Z\n`);
    } else if (path === `/zhshenry/ai-bot/releases/download/v0.2.0/${installer}`) {
      res.setHeader("content-length", bytes.length); res.end(corrupt ? Buffer.alloc(bytes.length, 74) : bytes);
    } else { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  class LoopbackExecutor extends ElectronHttpExecutor {
    createRequest(options, callback) {
      assert.equal(options.hostname, "github.com");
      assert.ok(options.path.startsWith("/zhshenry/ai-bot/releases"));
      return request({ ...options, protocol: "http:", hostname: "127.0.0.1", port: server.address().port }, callback);
    }
    addRedirectHandlers() {}
  }
  let quits = 0, quitHandlers = 0;
  const driver = new NsisUpdater(null, {
    version: "0.1.0", name: "AI Bot", isPackaged: true, appUpdateConfigPath: config,
    userDataPath: join(directory, "data"), baseCachePath: join(directory, "cache"), whenReady: async () => {},
    onQuit: () => { quitHandlers++; }, quit: () => { quits++; },
  });
  driver.httpExecutor = new LoopbackExecutor();
  driver.setFeedURL({ provider: "github", owner: "zhshenry", repo: "ai-bot" });
  driver.autoDownload = false; driver.autoInstallOnAppQuit = false; driver.allowPrerelease = false;
  const diagnostics = [];
  driver.logger = { info() {}, warn() {}, error: value => diagnostics.push(String(value)), debug() {} };
  const installations = [];
  driver.doInstall = options => { installations.push({ ...options, sha512: sha512(readFileSync(driver.installerPath)) }); return true; };
  let state = { status: "idle" };
  const coordinator = createUpdaterCoordinator(driver, patch => { state = { ...state, ...patch }; });
  await coordinator.check(true);
  const deadline = Date.now() + 10_000;
  while (!["downloaded", "error"].includes(state.status) && Date.now() < deadline) await delay(10);
  assert.equal(state.status, corrupt ? "error" : "downloaded", JSON.stringify({ state, diagnostics }));
  assert.equal(quitHandlers, 0);
  assert.equal(quits, 0);
  assert.equal(installations.length, 0);
  assert.ok(received.includes("/zhshenry/ai-bot/releases.atom"));
  assert.ok(received.includes("/zhshenry/ai-bot/releases/latest"));
  assert.ok(received.includes(`/zhshenry/ai-bot/releases/download/v0.2.0/${installer}`));
  if (corrupt) {
    assert.equal(state.messageCode, "integrity");
  } else {
    assert.equal(sha512(readFileSync(driver.installerPath)), sha512(bytes));
    coordinator.install();
    await delay(10);
    assert.equal(installations.length, 1);
    assert.equal(installations[0].sha512, sha512(bytes));
    assert.equal(quits, 1);
  }
});
