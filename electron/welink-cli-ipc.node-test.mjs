import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { installFeedback } from "./feedback-ipc.mjs";
import { WelinkCli } from "../shared/welink-cli.mjs";

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "aibot-cli-ipc-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const executable = name => { const path = join(directory, name, "welink-cli.exe"); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, "fixture, never run"); return path; };
  const automatic = executable("automatic"), selected = executable("manual"), handlers = new Map();
  const cli = new WelinkCli(join(directory, "feedback"), [], { PATH: "", ProgramFiles: join(directory, "absent"), "ProgramFiles(x86)": join(directory, "absent") }, async () => [dirname(automatic)]);
  let choice = { canceled: true, filePaths: [] }, installs = 0;
  const event = { local: true }, parent = { window: "fixture" };
  installFeedback({ app: { getPath: () => directory, getAppPath: () => directory, getVersion: () => "fixture" }, cli,
    installer: { snapshot: () => ({ phase: "idle" }), install: () => { installs++; return Promise.resolve({ phase: "done" }); } },
    ipcMain: { handle: (name, action) => handlers.set(name, action) }, clipboard: { writeText() { throw new Error("No clipboard during selection"); } },
    dialog: { async showOpenDialog(owner, options) { assert.equal(owner, parent); assert.deepEqual(options.properties, ["openFile"]); return choice; } },
    network: { read: async () => ({ company: true, online: false, checkedAt: Date.now() }) }, allowed: source => source.local === true, owner: () => parent,
  });
  const invoke = (name, ...args) => handlers.get("feedback:" + name)(event, ...args);
  return { directory, selected, automatic, cli, invoke, handlers, installs: () => installs, choose(value) { choice = value; } };
}

test("trusted native selection saves, cancels, rejects wrong files and resets without invoking the CLI", async t => {
  const f = fixture(t);
  assert.equal((await f.invoke("delivery")).cliPath, f.automatic);
  f.choose({ canceled: false, filePaths: [f.selected] });
  assert.equal(await f.invoke("pick-cli"), f.selected);
  assert.equal(f.cli.selectedPath, undefined);
  assert.equal((await f.invoke("choose-cli")).cliPath, f.selected);
  f.choose({ canceled: true, filePaths: [] });
  assert.equal((await f.invoke("choose-cli")).cliSelectedPath, f.selected);
  f.choose({ canceled: false, filePaths: [join(f.directory, "SKILL.md")] });
  await assert.rejects(f.invoke("choose-cli"), /welinkCli.invalid/);
  assert.equal(f.cli.selectedPath, f.selected);
  rmSync(f.selected);
  const fallback = await f.invoke("delivery");
  assert.equal(fallback.cliPath, f.automatic); assert.equal(fallback.cliSelectedPath, f.selected);
  assert.equal((await f.invoke("reset-cli")).cliSelectedPath, undefined);
  assert.equal(JSON.parse(readFileSync(join(f.directory, "feedback", "welink-cli.json"), "utf8")), null);
  assert.equal(f.installs(), 0);
});

test("every picker and installer IPC refuses untrusted windows before opening or writing", async t => {
  const f = fixture(t);
  for (const name of ["delivery", "pick-cli", "choose-cli", "reset-cli", "install-cli"]) {
    await assert.rejects(f.handlers.get("feedback:" + name)({ local: false }), /local window/);
  }
  assert.equal(f.installs(), 0);
});

test("installation starts only on the explicit IPC and reports progress without checking login", async t => {
  const f = fixture(t);
  await f.invoke("delivery");
  assert.equal(f.installs(), 0);
  rmSync(f.automatic);
  assert.equal((await f.invoke("install-cli")).cliAvailable, false);
  assert.equal(f.installs(), 1);
});

test("desktop packages carry the shared discovery, installer and upstream license", () => {
  const manifest = readFileSync(new URL("../electron-builder.yml", import.meta.url), "utf8");
  for (const file of ["shared/welink-cli.mjs", "shared/welink-cli-install.mjs", "third_party/ai-hub-huawei/LICENSE"]) {
    assert.ok(manifest.includes(file)); assert.ok(readFileSync(new URL("../" + file, import.meta.url)).length > 0);
  }
});

test("the CodeHub picker returns a path without changing the WeLink selection", async t => {
  const f = fixture(t), path = join(f.directory, "codehub-cli.exe");
  f.choose({ canceled: false, filePaths: [path] });
  assert.equal(await f.invoke("pick-codehub-cli"), path);
  f.choose({ canceled: false, filePaths: [f.selected] });
  await assert.rejects(f.invoke("pick-codehub-cli"), /component/);
  assert.equal(f.cli.selectedPath, undefined);
});
