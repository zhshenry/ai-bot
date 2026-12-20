import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { launchUpgradeCompanion } from "../scripts/release/upgrade-companion.mjs";
import { updateDirectoryBlock } from "./update-stage.mjs";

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
    assert.throws(() => renameSync(install, join(root, "previous")), { code: "EBUSY" });
  } finally {
    const exit = once(holder, "exit");
    holder.kill();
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
