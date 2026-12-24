import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { configureEnterpriseChild, serverChildLaunch } from "./server-child-launch.mjs";

test("enterprise startup uses the test profile on each fork and honors a managed override", async () => {
  const fallback = "C:\\Test User\\AI Bot OpenX Test\\enterprise.json";
  const managed = "D:\\Managed\\enterprise.json";
  const options = {platform: "win32", fallback, file: name => name === managed || name === fallback};
  for (const config of [undefined, "  " + managed + "  ", undefined]) {
    const env = {ai_bot_enterprise_connector_config: "stale"};
    await configureEnterpriseChild(env, {...options, config});
    assert.equal(env.AI_BOT_ENTERPRISE_CONNECTOR_CONFIG, config?.trim() || fallback);
    assert.equal(env.NODE_USE_SYSTEM_CA, "1");
    assert.equal(env.ai_bot_enterprise_connector_config, undefined);
  }
  const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
  const body = main.slice(main.indexOf("const childEnv ="), main.indexOf("utilityProcess.fork(entry"));
  assert.match(body, /await configureEnterpriseChild\(childEnv, \{ config: process\.env\.AI_BOT_ENTERPRISE_CONNECTOR_CONFIG/);
  assert.match(body, /enterpriseStatus && enterpriseStatus !== "configured".*AI_BOT_ENTERPRISE_DISABLED/);
  assert.doesNotMatch(body, /fallback:|enterprise\.json|retry:|dialog\.showMessageBox/);
  if (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).name !== "ai-bot-openx-test") {
    assert.doesNotMatch(main, /AI Bot OpenX Test/);
  }
  assert.doesNotMatch(body, /app\.quit\(|"cancelled"/);
});

test("an absent, missing or nonlocal configuration cannot fall back or enable system trust", async () => {
  for (const config of [undefined, "relative.json", "C:foo", "\\config", "\\\\server\\share\\x", "//host/cfg", "\\\\?\\C:\\cfg", "C:\\missing"]) {
    const env = {AI_BOT_ENTERPRISE_CONNECTOR_CONFIG: config};
    await configureEnterpriseChild(env, {platform: "win32", config, file: name => {
      assert.equal(name, "C:\\missing");
      return false;
    }});
    assert.deepEqual(env, {});
  }
  const env = {};
  await configureEnterpriseChild(env, {platform: "linux", config: "/etc/test.json", file: () => true});
  assert.deepEqual(env, {AI_BOT_ENTERPRISE_CONNECTOR_CONFIG: "/etc/test.json"});
});

test("the desktop checks a real local config before enabling the enterprise source", async t => {
  const root = mkdtempSync(path.join(tmpdir(), "enterprise-source-"));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const config = path.join(root, "enterprise.json");
  const env = {};
  assert.equal(await configureEnterpriseChild(env, {config, wait: async () => {}}), "missing");
  writeFileSync(config, "{}");
  assert.equal(await configureEnterpriseChild(env, {config}), "configured");
  assert.equal(env.AI_BOT_ENTERPRISE_CONNECTOR_CONFIG, config);
  assert.equal(env.NODE_USE_SYSTEM_CA, process.platform === "win32" ? "1" : undefined);
});

test("a temporarily absent profile is checked again before forking, without logging its path", async t => {
  const root = mkdtempSync(path.join(tmpdir(), "enterprise-delay-"));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const fallback = path.join(root, "enterprise.json");
  const env = {}, lines = [], pauses = [];
  const result = await configureEnterpriseChild(env, {fallback, log: line => lines.push(line), wait: async delay => {
    assert.deepEqual(env, {});
    pauses.push(delay);
    if (pauses.length === 2) writeFileSync(fallback, "{}");
  }});
  assert.equal(result, "configured");
  assert.equal(env.AI_BOT_ENTERPRISE_CONNECTOR_CONFIG, fallback);
  assert.deepEqual(pauses, [100, 250]);
  assert.match(lines[0], /source=fallback attempt=1 code=ENOENT/);
  assert.match(lines.at(-1), /configured.*source=fallback attempt=3/);
  assert.ok(!lines.join("").includes(root));
});

test("missing managed configuration stays authoritative through bounded retries and the next launch", async () => {
  const config = "C:\\Controlled\\enterprise.json", fallback = "C:\\Profile\\enterprise.json";
  const env = {}, pauses = [], lines = [];
  let ready = false;
  const options = {platform: "win32", config, fallback, wait: async ms => pauses.push(ms), log: line => lines.push(line),
    file(name) {
      assert.equal(name, config);
      if (!ready) throw Object.assign(new Error(name), {code: "ENOENT"});
      return true;
    }};
  assert.equal(await configureEnterpriseChild(env, options), "missing");
  assert.deepEqual(pauses, [100, 250, 500, 1000]);
  assert.deepEqual(env, {});
  assert.match(lines.at(-1), /missing.*source=managed attempt=5 code=ENOENT/);
  assert.ok(!lines.join("").includes(config));
  ready = true;
  assert.equal(await configureEnterpriseChild(env, options), "configured");
  assert.equal(env.AI_BOT_ENTERPRISE_CONNECTOR_CONFIG, config);
  assert.equal(env.NODE_USE_SYSTEM_CA, "1");
});

test("lstat ENOENT does not mask an enterprise file that opens and passes fstat", async t => {
  const root = mkdtempSync(path.join(tmpdir(), "enterprise-handle-"));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const config = path.join(root, "enterprise.json");
  writeFileSync(config, "{}");
  const original = fs.lstatSync;
  t.mock.method(fs, "lstatSync", (file, ...args) => {
    if (file === config) throw Object.assign(new Error("metadata unavailable"), {code: "ENOENT"});
    return original(file, ...args);
  });
  assert.throws(() => fs.lstatSync(config), {code: "ENOENT"});
  const stat = t.mock.method(fs, "fstatSync");
  const env = {}, pauses = [];
  assert.equal(await configureEnterpriseChild(env, {config, wait: async ms => pauses.push(ms)}), "configured");
  assert.deepEqual(pauses, []);
  assert.equal(env.AI_BOT_ENTERPRISE_CONNECTOR_CONFIG, config);
  assert.equal(stat.mock.callCount(), 1);
  assert.throws(() => fs.fstatSync(stat.mock.calls[0].arguments[0]), {code: "EBADF"});
});

test("enterprise handle inspection fails closed and releases the descriptor on error", async t => {
  const config = fileURLToPath(import.meta.url);
  const original = fs.fstatSync;
  const stat = t.mock.method(fs, "fstatSync", () => { throw Object.assign(new Error(config), {code: "EACCES"}); });
  const env = {}, lines = [];
  assert.equal(await configureEnterpriseChild(env, {config, log: line => lines.push(line)}), "unreadable");
  assert.deepEqual(env, {});
  assert.equal(lines.length, 1);
  assert.match(lines[0], /code=EACCES/);
  assert.ok(!lines[0].includes(config));
  assert.throws(() => original(stat.mock.calls[0].arguments[0]), {code: "EBADF"});
});

test("enterprise configuration rejects directories and file links", async t => {
  const root = mkdtempSync(path.join(tmpdir(), "enterprise-link-"));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const env = {};
  assert.notEqual(await configureEnterpriseChild(env, {config: root}), "configured");
  const config = path.join(root, "enterprise.json");
  writeFileSync(config, "{}");
  if (process.platform === "win32") t.mock.method(fs, "readlinkSync", () => "other.json");
  else {
    fs.renameSync(config, config + ".target");
    fs.symlinkSync(config + ".target", config);
  }
  assert.notEqual(await configureEnterpriseChild(env, {config}), "configured");
  assert.deepEqual(env, {});
});

const bootstrapSource = fileURLToPath(new URL("../scripts/desktop-server-entry.mjs", import.meta.url));
const DAY_MS = 24 * 60 * 60 * 1000;

test("a source desktop forks its source server through the same private utility-process channel", () => {
  const sourceRoot = path.resolve("source-ai-bot");
  assert.deepEqual(serverChildLaunch({ sourceRoot, resourcesPath: "/unused", userData: "/unused", exists: () => { throw new Error("source launch must not use packaged resources"); } }), {
    entry: path.join(sourceRoot, "server", "dev-server.ts"),
    compileCacheDir: null,
  });
});

test("the packaged server forks the bootstrap with a compile cache under userData", () => {
  const resourcesPath = path.join("/Applications", "AI Bot.app", "Contents", "Resources");
  const userData = path.join("/Users", "someone", "Library", "Application Support", "AI Bot");
  assert.deepEqual(serverChildLaunch({ resourcesPath, userData, env: {}, exists: () => true }), {
    entry: path.join(resourcesPath, "server", "desktop-entry.mjs"),
    compileCacheDir: path.join(userData, "server-compile-cache"),
  });
});

test("a server tree without the bootstrap forks index.js with no cache, as before", () => {
  const resourcesPath = path.join("/opt", "AI Bot", "resources");
  assert.deepEqual(serverChildLaunch({ resourcesPath, userData: "/home/someone/.config/AI Bot", env: {}, exists: () => false }), {
    entry: path.join(resourcesPath, "server", "index.js"),
    compileCacheDir: null,
  });
});

test("no cache where the app's path changes every launch: AppImage and App Translocation", () => {
  // Node keys cache entries by full path, so these would never hit and would add an entry every launch.
  const appImage = serverChildLaunch({
    resourcesPath: "/tmp/.mount_OpenMaXk3f9a/resources",
    userData: "/home/someone/.config/AI Bot",
    env: { APPIMAGE: "/home/someone/AI Bot.AppImage" },
    exists: () => true,
  });
  assert.equal(appImage.entry, path.join("/tmp/.mount_OpenMaXk3f9a/resources", "server", "desktop-entry.mjs"));
  assert.equal(appImage.compileCacheDir, null);
  const translocated = serverChildLaunch({
    resourcesPath: "/private/var/folders/xy/T/AppTranslocation/2F1C/d/AI Bot.app/Contents/Resources",
    userData: "/Users/someone/Library/Application Support/AI Bot",
    env: {},
    exists: () => true,
  });
  assert.equal(translocated.compileCacheDir, null);
});

test("main forks what the helper picks and hands only the server the cache directory", () => {
  const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = main.indexOf("async function startServerOn(port,");
  const body = main.slice(start, main.indexOf("utilityProcess.fork(entry", start));
  assert.match(body, /const \{ entry, compileCacheDir \} = serverChildLaunch\(\{\n\s+resourcesPath: process\.resourcesPath,\n\s+userData: app\.getPath\("userData"\),/);
  assert.match(body, /delete childEnv\.AI_BOT_SERVER_COMPILE_CACHE;\n\s+if \(compileCacheDir\) childEnv\.AI_BOT_SERVER_COMPILE_CACHE = compileCacheDir;/);
  assert.doesNotMatch(body, /path\.join\(process\.resourcesPath, "server", "index\.js"\)/);
});

test("every server child of one launch gets that launch's id, never one from the shell", () => {
  const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(main, /\nconst desktopLaunchId = randomUUID\(\);\n/);
  const start = main.indexOf("async function startServerOn(port,");
  const body = main.slice(start, main.indexOf("utilityProcess.fork(entry", start));
  const spread = body.indexOf("...process.env,");
  const launch = body.indexOf("AI_BOT_DESKTOP_LAUNCH_ID: desktopLaunchId,");
  assert.ok(spread > 0 && launch > spread, "the launch id is set after, so over, the inherited environment");
});

// A staged copy of the bootstrap beside a stand-in index.js that reports what the server would see.
function stage(t, indexSource = REPORTING_INDEX) {
  const dir = mkdtempSync(path.join(tmpdir(), "aibot-server-entry-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, "server"));
  copyFileSync(bootstrapSource, path.join(dir, "server", "desktop-entry.mjs"));
  writeFileSync(path.join(dir, "server", "index.js"), indexSource);
  return dir;
}

// Runs the bootstrap's after-start timer at once instead of in 10 s, and stays alive for it to finish.
const REPORTING_INDEX = `
import module from "node:module";
import { execFileSync } from "node:child_process";
const later = globalThis.setTimeout;
globalThis.setTimeout = (callback, _delay, ...args) => later(callback, 0, ...args);
const child = JSON.parse(execFileSync(process.execPath, ["-e",
  "process.stdout.write(JSON.stringify([process.env.AI_BOT_SERVER_COMPILE_CACHE ?? null, process.env.NODE_COMPILE_CACHE ?? null]))"],
  { encoding: "utf8" }));
later(() => console.log(JSON.stringify({
  started: true,
  cacheDir: module.getCompileCacheDir() ?? null,
  env: [process.env.AI_BOT_SERVER_COMPILE_CACHE ?? null, process.env.NODE_COMPILE_CACHE ?? null],
  child,
})), 300);
`;

function runEntry(dir, cacheRoot, extraEnv = {}) {
  const env = { ...process.env };
  delete env.NODE_COMPILE_CACHE;
  delete env.NODE_DISABLE_COMPILE_CACHE;
  if (cacheRoot !== undefined) env.AI_BOT_SERVER_COMPILE_CACHE = cacheRoot;
  else delete env.AI_BOT_SERVER_COMPILE_CACHE;
  Object.assign(env, extraEnv);
  const result = spawnSync(process.execPath, [path.join(dir, "server", "desktop-entry.mjs")], { encoding: "utf8", env, timeout: 20_000 });
  const line = result.stdout.trim().split("\n").filter(Boolean).at(-1);
  return { status: result.status, stderr: result.stderr, report: line ? JSON.parse(line) : null };
}

const cacheFiles = (cacheRoot) =>
  readdirSync(cacheRoot)
    .filter((name) => /^v\d+\.\d+\.\d+-/.test(name))
    .flatMap((version) => readdirSync(path.join(cacheRoot, version)).map((file) => path.join(cacheRoot, version, file)));

test("the bootstrap writes the server's compile cache, and the next start runs from it", (t) => {
  const dir = stage(t);
  const cacheRoot = path.join(dir, "cache");
  const first = runEntry(dir, cacheRoot);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.report.started, true);
  assert.equal(path.dirname(first.report.cacheDir), cacheRoot);
  assert.ok(cacheFiles(cacheRoot).length > 0, "the first start must leave cache entries behind");
  const second = runEntry(dir, cacheRoot);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.report.cacheDir, first.report.cacheDir);
});

test("without a cache directory the bootstrap just runs the server", (t) => {
  const dir = stage(t);
  const result = runEntry(dir, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.report.started, true);
  assert.equal(result.report.cacheDir, null);
});

test("neither the server nor anything it spawns sees a compile-cache variable", (t) => {
  const dir = stage(t);
  const result = runEntry(dir, path.join(dir, "cache"));
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.report.env, [null, null]);
  assert.deepEqual(result.report.child, [null, null]);
});

test("an unusable cache never stops the server: a file in its place, or a bad entry", (t) => {
  const dir = stage(t);
  const blocked = path.join(dir, "blocked");
  writeFileSync(blocked, "not a directory");
  const onFile = runEntry(dir, blocked);
  assert.equal(onFile.status, 0, onFile.stderr);
  assert.equal(onFile.report.started, true);
  assert.equal(readFileSync(blocked, "utf8"), "not a directory");

  const cacheRoot = path.join(dir, "cache");
  assert.equal(runEntry(dir, cacheRoot).status, 0);
  const entries = cacheFiles(cacheRoot);
  assert.ok(entries.length > 0);
  for (const entry of entries) {
    const bytes = readFileSync(entry);
    writeFileSync(entry, bytes.map((byte) => byte ^ 0x5a));
  }
  const garbled = runEntry(dir, cacheRoot);
  assert.equal(garbled.status, 0, garbled.stderr);
  assert.equal(garbled.report.started, true);
  for (const entry of cacheFiles(cacheRoot)) writeFileSync(entry, readFileSync(entry).subarray(0, 7));
  const truncated = runEntry(dir, cacheRoot);
  assert.equal(truncated.status, 0, truncated.stderr);
  assert.equal(truncated.report.started, true);
});

test("a cache under a read-only folder never stops the server", { skip: process.platform === "win32" || process.getuid?.() === 0 }, (t) => {
  const dir = stage(t);
  const readOnly = path.join(dir, "read-only");
  mkdirSync(readOnly);
  chmodSync(readOnly, 0o555);
  let result;
  try {
    result = runEntry(dir, path.join(readOnly, "cache"));
  } finally {
    chmodSync(readOnly, 0o755);
  }
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.report.started, true);
});

test("a server that fails to load still exits non-zero through the bootstrap", (t) => {
  const dir = stage(t, 'throw new Error("server failed to load");\n');
  const result = runEntry(dir, path.join(dir, "cache"));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /server failed to load/);
});

test("pruning removes only other Node versions' cache folders that went unused for a day", (t) => {
  const dir = stage(t);
  const cacheRoot = path.join(dir, "cache");
  mkdirSync(cacheRoot);
  const old = new Date(Date.now() - 3 * DAY_MS);
  const folder = (name, mtime) => {
    mkdirSync(path.join(cacheRoot, name));
    writeFileSync(path.join(cacheRoot, name, "deadbeef"), "entry");
    if (mtime) utimesSync(path.join(cacheRoot, name), mtime, mtime);
  };
  folder("v20.1.0-x64-0123abcd-501", old);
  folder("v22.0.0-arm64-89abcdef-501");
  folder("notes", old);
  writeFileSync(path.join(cacheRoot, "v18.0.0-file"), "not a folder");
  utimesSync(path.join(cacheRoot, "v18.0.0-file"), old, old);
  writeFileSync(path.join(cacheRoot, "README"), "kept");

  const result = runEntry(dir, cacheRoot);
  assert.equal(result.status, 0, result.stderr);
  const left = readdirSync(cacheRoot).sort();
  assert.ok(!left.includes("v20.1.0-x64-0123abcd-501"), "an unused older Node's cache is removed");
  assert.ok(left.includes("v22.0.0-arm64-89abcdef-501"), "a cache another Node used today stays");
  for (const kept of ["notes", "v18.0.0-file", "README", path.basename(result.report.cacheDir)]) {
    assert.ok(left.includes(kept), `${kept} must survive pruning`);
  }
});

test("a warm start marks its own cache folder as used, so another install never prunes it", (t) => {
  const dir = stage(t);
  const cacheRoot = path.join(dir, "cache");
  const first = runEntry(dir, cacheRoot);
  assert.equal(first.status, 0, first.stderr);
  const old = new Date(Date.now() - 3 * DAY_MS);
  utimesSync(first.report.cacheDir, old, old);
  assert.equal(runEntry(dir, cacheRoot).status, 0);
  assert.ok(Date.now() - statSync(first.report.cacheDir).mtimeMs < DAY_MS);
});

test("nothing is pruned when Node keeps its cache somewhere else", (t) => {
  const dir = stage(t);
  const cacheRoot = path.join(dir, "cache");
  mkdirSync(cacheRoot);
  const stale = path.join(cacheRoot, "v20.1.0-x64-0123abcd-501");
  mkdirSync(stale);
  const old = new Date(Date.now() - 3 * DAY_MS);
  utimesSync(stale, old, old);
  // NODE_COMPILE_CACHE from the launching environment wins: Node reports ALREADY_ENABLED.
  const result = runEntry(dir, cacheRoot, { NODE_COMPILE_CACHE: path.join(dir, "elsewhere") });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(existsSync(stale));
});
