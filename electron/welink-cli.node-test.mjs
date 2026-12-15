import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { WelinkCli, discoverWindowsCliRoots } from "../shared/welink-cli.mjs";
function directory(t) {
  const path = mkdtempSync(join(tmpdir(), "feedback-cli-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
function executable(root, ...parts) {
  const path = join(root, ...parts, "welink-cli.exe");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "fixture, never executed");
  return path;
}
const environment = (root) => ({ ProgramFiles: join(root, "Program Files"), PATH: "" });
test("custom installation roots locate a bundled CLI without knowing its drive or parent directories", async (t) => {
  const root = directory(t), install = join(root, "\u81EA\u5B9A\u4E49 \u8F6F\u4EF6", "UniAssistant");
  const expected = executable(install, "resources", "bundled", "opencode");
  const cli = new WelinkCli(root, [], environment(root), async () => [join(root, "missing"), install]);
  assert.equal(cli.resolve(), void 0);
  await cli.refresh();
  assert.equal(cli.resolve(), expected);
});
test("existing resource, PATH and default WeClaw installations remain available and folders are not executables", async (t) => {
  const root = directory(t), resources = join(root, "resources"), bin = join(root, "tools");
  const bundled = executable(resources, "welink"), fromPath = executable(bin);
  const fromWeClaw = executable(environment(root).ProgramFiles, "WeClaw Desktop", "resources", "bundled", "opencode");
  const cli = new WelinkCli(root, [resources], { ...environment(root), PATH: `"${bin}"` }, async () => []);
  assert.equal(cli.resolve(), bundled);
  assert.equal(new WelinkCli(root, [], { ...environment(root), PATH: relative(process.cwd(), bin) }, async () => []).resolve(), fromPath);
  rmSync(bundled);
  assert.equal(cli.resolve(), fromPath);
  rmSync(fromPath);
  assert.equal(cli.resolve(), fromWeClaw);
  rmSync(fromWeClaw);
  mkdirSync(fromWeClaw);
  assert.equal(cli.resolve(), void 0);
});
test("a legacy default installation does not suppress discovery of custom installations", async (t) => {
  const root = directory(t), install = join(root, "Softwares", "UniAssistant");
  const legacy = executable(environment(root).ProgramFiles, "WeClaw Desktop", "resources", "bundled", "opencode");
  const custom = executable(install, "resources", "bundled", "opencode");
  const cli = new WelinkCli(root, [], environment(root), async () => [install]);
  assert.equal(cli.resolve(), legacy);
  await cli.refresh();
  assert.equal(cli.resolve(), custom);
});
test("manual selection persists, takes priority and can be reset to automatic discovery", async (t) => {
  const root = directory(t), resources = join(root, "resources");
  const bundled = executable(resources, "welink"), selected = executable(root, "portable tool");
  const cli = new WelinkCli(root, [resources], environment(root), async () => []);
  cli.select(selected);
  assert.equal(cli.resolve(), selected);
  const restarted = new WelinkCli(root, [resources], environment(root), async () => []);
  assert.equal(restarted.selectedPath, selected);
  assert.equal(restarted.resolve(), selected);
  restarted.select();
  assert.equal(restarted.selectedPath, void 0);
  assert.equal(restarted.resolve(), bundled);
  assert.equal(new WelinkCli(root, [resources], environment(root), async () => []).selectedPath, void 0);
});
test("a removed manual CLI falls back to a discovered installation and bad selections do not replace it", async (t) => {
  const root = directory(t), install = join(root, "WeClaw Desktop");
  const selected = executable(root, "portable"), automatic = executable(install, "resources", "bundled", "opencode");
  const cli = new WelinkCli(root, [], environment(root), async () => [install]);
  cli.select(selected);
  assert.throws(() => cli.select(join(root, "SKILL.md")), /welinkCli.invalid/);
  assert.throws(() => cli.select(join(root, "missing", "welink-cli.exe")), /welinkCli.invalid/);
  assert.equal(cli.resolve(), selected);
  rmSync(selected);
  await cli.refresh();
  assert.equal(cli.selectedPath, selected);
  assert.equal(cli.resolve(), automatic);
});
test("system discovery is deduplicated, cached and retried explicitly or after expiry", async (t) => {
  const root = directory(t);
  let calls = 0, now = 0;
  let finish;
  const cli = new WelinkCli(root, [], environment(root), () => {
    calls++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  }, () => now);
  const first = cli.refresh(), duplicate = cli.refresh(true);
  assert.equal(calls, 1);
  finish([]);
  await Promise.all([first, duplicate]);
  await cli.refresh();
  assert.equal(calls, 1);
  const forced = cli.refresh(true);
  assert.equal(calls, 2);
  finish([]);
  await forced;
  now += 600001;
  const expired = cli.refresh();
  assert.equal(calls, 3);
  finish([]);
  await expired;
});
test("unavailable discovery and corrupt preferences do not prevent manual selection", async (t) => {
  const root = directory(t);
  writeFileSync(join(root, "welink-cli.json"), "{invalid");
  const cli = new WelinkCli(root, [], environment(root), async () => {
    throw new Error("PowerShell unavailable");
  });
  await cli.refresh();
  assert.equal(cli.resolve(), void 0);
  const selected = executable(root, "manual");
  cli.select(selected);
  assert.equal(cli.resolve(), selected);
});
test("Windows discovery reads registry and process paths with a fixed noninteractive command and parses UTF-8 JSON", { skip: process.platform !== "win32" }, async () => {
  const roots = ["D:\\Softwares\\UniAssistant", "E:\\\u4E2D\u6587 \u8F6F\u4EF6\\WeClaw Desktop"];
  assert.deepEqual(await discoverWindowsCliRoots(async (exe, args) => {
    assert.equal(exe, "powershell.exe");
    assert.deepEqual(args.slice(0, 3), ["-NoProfile", "-NonInteractive", "-Command"]);
    assert.match(args[3], /Uninstall/);
    assert.match(args[3], /App Paths/);
    assert.match(args[3], /Get-Process/);
    return "\uFEFF" + JSON.stringify(roots);
  }), roots);
  assert.deepEqual(await discoverWindowsCliRoots(async () => "not JSON"), []);
  assert.deepEqual(await discoverWindowsCliRoots(async () => {
    throw new Error("blocked");
  }), []);
});
test("Windows query extracts custom install locations, icon paths, App Paths and running executables", { skip: process.platform !== "win32" }, async () => {
  const fixtures = String.raw`
function Get-ItemProperty {
  [CmdletBinding()] param([string]$Path)
  if ($Path -like '*Uninstall*') {
    [PSCustomObject]@{ DisplayName = 'UniAssistant'; InstallLocation = 'D:\Softwares\UniAssistant' }
    [PSCustomObject]@{ DisplayName = 'WeClaw Desktop'; DisplayIcon = '"E:\Custom Programs\WeClaw Desktop\WeClaw Desktop.exe",0' }
    [PSCustomObject]@{ DisplayName = 'Unrelated'; InstallLocation = 'C:\Unrelated' }
  } else {
    [PSCustomObject]@{ PSChildName = 'welink-cli.exe'; '(default)' = '"F:\Portable CLI\welink-cli.exe"' }
  }
}
function Get-Process {
  [CmdletBinding()] param([string[]]$Name)
  [PSCustomObject]@{ Path = 'G:\Running\UniAssistant\UniAssistant.exe' }
}
`;
  let failure;
  const roots = await discoverWindowsCliRoots((exe, args) => new Promise((resolve, reject) => {
    execFile(exe, [...args.slice(0, 3), fixtures + args[3]], { windowsHide: true, timeout: 1e4 }, (error, stdout, stderr) => {
      if (error || stderr) {
        failure = error ?? new Error(String(stderr));
        reject(failure);
      } else resolve(String(stdout));
    });
  }));
  assert.equal(failure, void 0);
  assert.deepEqual(roots, [String.raw`D:\Softwares\UniAssistant`, String.raw`E:\Custom Programs\WeClaw Desktop`, String.raw`F:\Portable CLI`, String.raw`G:\Running\UniAssistant`]);
});
