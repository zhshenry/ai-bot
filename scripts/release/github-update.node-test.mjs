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
const { NsisUpdater, CancellationToken } = require("../../electron/vendor/electron-updater.cjs");
const sha512 = bytes => createHash("sha512").update(bytes).digest("base64");

for (const scenario of [
  { name: "verifies bytes before the install handoff" },
  { name: "preserves the preparation capability and verified installer path", stage: true },
  { name: "rejects changed bytes", corrupt: true },
  { name: "stable clients skip the newer numeric prerelease", feed: ["0.3.0", "0.2.0"] },
  { name: "opted-in clients receive the numeric prerelease", allowPrerelease: true, feed: ["0.3.0", "0.2.0"], expectedVersion: "0.3.0" },
  { name: "opted-in clients also receive the later formal release", allowPrerelease: true, stable: "0.4.0", feed: ["0.4.0", "0.3.0"], expectedVersion: "0.4.0" },
  { name: "opting out on a preview never downgrades to an older stable release", currentVersion: "0.3.0", feed: ["0.3.0", "0.2.0"], expectedVersion: null },
  { name: "a stable opted-in client receives RC GitHub metadata", allowPrerelease: true, feed: ["0.3.0-rc.1", "0.2.0"], expectedVersion: "0.3.0-rc.1" },
  { name: "an RC client receives the next RC", allowPrerelease: true, currentVersion: "0.3.0-rc.1", feed: ["0.3.0-rc.2", "0.3.0-rc.1", "0.2.0"], expectedVersion: "0.3.0-rc.2" },
  { name: "an RC client accepts the corresponding formal release", allowPrerelease: true, currentVersion: "0.3.0-rc.2", stable: "0.3.0", feed: ["0.3.0", "0.3.0-rc.2"], expectedVersion: "0.3.0" },
  { name: "an opted-out RC client waits instead of downgrading", currentVersion: "0.3.0-rc.1", feed: ["0.3.0-rc.1", "0.2.0"], expectedVersion: null },
  { name: "an opted-out RC client receives the formal release", currentVersion: "0.3.0-rc.2", stable: "0.3.0", feed: ["0.3.0", "0.3.0-rc.2"], expectedVersion: "0.3.0" },
]) test(`GitHub release download ${scenario.name}`, { timeout: 20_000 }, async t => {
  const { corrupt = false, allowPrerelease = false, currentVersion = "0.1.0", stable = "0.2.0", feed = [stable], expectedVersion = stable } = scenario;
  const nativeUpdater = new EventEmitter(), originalLoad = Module._load;
  Module._load = function (name, ...args) { return name === "electron" ? { autoUpdater: nativeUpdater } : originalLoad.call(this, name, ...args); };
  t.after(() => { Module._load = originalLoad; });
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-update-sdk-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  mkdirSync(join(directory, "data"));
  const config = join(directory, "app-update.yml");
  writeFileSync(config, "provider: github\nowner: zhshenry\nrepo: ai-bot\nupdaterCacheDirName: ai-bot-fixture\n");
  const bytes = Buffer.alloc(128 * 1024, 73), received = [];
  const installer = `AI-Bot-${expectedVersion}-setup.exe`;
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    received.push(path);
    if (path === "/zhshenry/ai-bot/releases.atom") {
      res.end('<feed xmlns="http://www.w3.org/2005/Atom">' + feed.map(version => `<entry><title>v${version}</title><link href="https://github.com/zhshenry/ai-bot/releases/tag/v${version}"/><content>AI Bot fixture release</content></entry>`).join("") + '</feed>');
    } else if (path === "/zhshenry/ai-bot/releases/latest") {
      res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ tag_name: `v${stable}` }));
    } else if (/\/releases\/download\/v[^/]+\/(latest|rc)\.yml$/.test(path)) {
      const version = /\/download\/v([^/]+)\//.exec(path)[1], name = `AI-Bot-${version}-setup.exe`;
      if (!path.endsWith("/latest.yml")) { res.writeHead(404).end(); return; }
      res.end(`version: ${version}\nfiles:\n  - url: ${name}\n    sha512: ${sha512(bytes)}\n    size: ${bytes.length}\npath: ${name}\nsha512: ${sha512(bytes)}\nreleaseDate: 2026-11-28T00:00:00.000Z\n${scenario.stage ? "aiBotStage: 1\n" : ""}`);
    } else if (path === `/zhshenry/ai-bot/releases/download/v${expectedVersion}/${installer}`) {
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
    version: currentVersion, name: "AI Bot", isPackaged: true, appUpdateConfigPath: config,
    userDataPath: join(directory, "data"), baseCachePath: join(directory, "cache"), whenReady: async () => {},
    onQuit: () => { quitHandlers++; }, quit: () => { quits++; },
  });
  driver.httpExecutor = new LoopbackExecutor();
  driver.setFeedURL({ provider: "github", owner: "zhshenry", repo: "ai-bot" });
  driver.autoDownload = false; driver.autoInstallOnAppQuit = false; driver.allowPrerelease = allowPrerelease; driver.allowDowngrade = false;
  const diagnostics = [];
  driver.logger = { info() {}, warn() {}, error: value => diagnostics.push(String(value)), debug() {} };
  const installations = [];
  driver.spawnLog = async (file, args) => { installations.push({ file, args, sha512: sha512(readFileSync(driver.installerPath)) }); };
  let state = { status: "idle" };
  const coordinator = createUpdaterCoordinator(driver, patch => { state = { ...state, ...patch }; }, {
    createCancellationToken: () => new CancellationToken(),
    ...(scenario.stage ? {
      checkWork: async () => ({ tasks: [], release() {} }),
      prepare: async info => {
        assert.equal(info.downloadedFile, driver.installerPath);
        assert.equal(info.sha512, sha512(bytes));
        return async () => { quits++; };
      },
    } : {}),
  });
  await coordinator.check(true);
  if (expectedVersion === null) {
    assert.equal(state.status, "idle");
    assert.equal(installations.length, 0);
    assert.equal(received.some(path => path.endsWith(".exe")), false);
    return;
  }
  const deadline = Date.now() + 10_000;
  while (!["downloaded", "error"].includes(state.status) && Date.now() < deadline) await delay(10);
  assert.equal(state.status, corrupt ? "error" : "downloaded", JSON.stringify({ state, diagnostics }));
  assert.equal(quitHandlers, 0);
  assert.equal(quits, 0);
  assert.equal(installations.length, 0);
  assert.ok(received.includes("/zhshenry/ai-bot/releases.atom"));
  assert.equal(received.includes("/zhshenry/ai-bot/releases/latest"), !allowPrerelease);
  assert.ok(received.includes(`/zhshenry/ai-bot/releases/download/v${expectedVersion}/${installer}`));
  assert.equal(state.version, expectedVersion);
  if (scenario.stage) {
    assert.equal(state.prepared, true);
    await coordinator.install();
    assert.equal(quits, 1);
    assert.equal(installations.length, 0);
  } else if (corrupt) {
    assert.equal(state.messageCode, "integrity");
  } else {
    assert.equal(sha512(readFileSync(driver.installerPath)), sha512(bytes));
    coordinator.install();
    await delay(10);
    assert.equal(installations.length, 1);
    assert.equal(installations[0].sha512, sha512(bytes));
    assert.equal(installations[0].file, driver.installerPath);
    assert.equal(installations[0].args.includes("/S"), false);
    assert.equal(installations[0].args.includes("--force-run"), true);
    assert.equal(quits, 1);
  }
});
