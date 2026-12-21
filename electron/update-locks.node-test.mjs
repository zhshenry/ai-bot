import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { launchUpgradeCompanion } from "../scripts/release/upgrade-companion.mjs";
import { leaveInstallDirectory, updateDirectoryBlock } from "./update-stage.mjs";
import { checkUpdateWork } from "./update-work.mjs";

test("an external app cannot pin the Windows install directory across an upgrade", { skip: process.platform !== "win32" }, async t => {
  const root = mkdtempSync(join(tmpdir(), "ai-bot-locks-"));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 4 }));
  const install = join(root, "AI Bot"), resources = join(install, "resources");
  const tools = join(resources, "file-guard");
  mkdirSync(tools, { recursive: true });
  const compiler = join(process.env.SystemRoot, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  execFileSync(compiler, ["/nologo", "/target:exe", "/platform:x64", "/r:System.Web.Extensions.dll",
    "/out:" + join(tools, "aibot-file-guard.exe"), join("native", "file-guard", "Program.cs")], { windowsHide: true, stdio: "inherit" });
  const holder = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { cwd: install, windowsHide: true });
  await once(holder, "spawn");
  try {
    const block = await updateDirectoryBlock(resources, new Set());
    assert.equal(block.key, "native.update.closeApps");
    assert.match(block.apps, /node/i);
    const owned = spawn(process.execPath, ["-e", "process.stdin.resume()"], { cwd: install, windowsHide: true });
    await once(owned, "spawn");
    const child = new EventEmitter();
    child.postMessage = ({ id, action }) => {
      if (action === "lock") child.emit("message", { type: "ai-bot:update-work-result", id, locked: true, tasks: [] });
    };
    let warning;
    const result = await checkUpdateWork(() => child, () => false, true, {
      pause: async () => {
        const exit = once(owned, "exit");
        owned.stdin.end();
        await exit;
      },
      check: () => updateDirectoryBlock(resources, new Set()),
      notify: value => { warning = value; },
    });
    assert.equal(result.installBlocked, true);
    assert.deepEqual(warning, block);
    assert.equal(holder.exitCode, null);
    assert.throws(() => renameSync(install, join(root, "previous")), { code: "EBUSY" });
  } finally {
    const exit = once(holder, "exit");
    holder.kill();
    await exit;
  }
  const previous = process.cwd();
  let helper;
  try {
    process.chdir(install);
    leaveInstallDirectory(resources);
    helper = spawn(process.execPath, ["-e", "process.stdin.resume()"], { windowsHide: true });
  } finally {
    process.chdir(previous);
  }
  await once(helper, "spawn");
  try {
    assert.equal(await updateDirectoryBlock(resources, new Set()), null);
    assert.equal(helper.exitCode, null);
  } finally {
    const exit = once(helper, "exit");
    helper.stdin.end();
    await exit;
  }
  const companion = await launchUpgradeCompanion(install);
  try {
    companion.verify();
    assert.equal(await updateDirectoryBlock(resources, new Set()), null);
    renameSync(install, join(root, "previous"));
    companion.verify();
  } finally { await companion.close(); }
});
