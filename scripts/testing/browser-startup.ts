import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createReadStream, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

export function checkNewGpuErrors(executable: string) {
  const log = join(dirname(executable), "debug.log");
  const before = statSync(log, { throwIfNoEntry: false });
  return async () => {
    const after = statSync(log, { throwIfNoEntry: false });
    if (!after) return;
    const start = before && before.ino === after.ino && before.size <= after.size ? before.size : 0;
    if (start === after.size) return;
    let added = "";
    for await (const chunk of createReadStream(log, { start, end: after.size - 1, encoding: "utf8" })) added += chunk;
    const failure = added.match(/EGL_NOT_INITIALIZED|Exiting GPU process due to errors during initialization|Extension not supported: VK_KHR_(?:win32_)?surface/);
    assert(!failure, `New Chromium GPU initialization error: ${failure?.[0]}`);
  };
}

export async function watchBrowserStartup(executable: string) {
  const checkGpu = checkNewGpuErrors(executable);
  const shell = join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const watcher = promisify(execFile)(shell, ["-NoProfile", "-NonInteractive", "-Command",
    "$ErrorActionPreference='Stop'; Add-Type -Path $env:WINDOW_PROBE; [BrowserTerminals]::Watch()"], {
    env: { ...process.env, WINDOW_PROBE: join(import.meta.dirname, "BrowserTerminals.cs") },
    windowsHide: true, timeout: 180_000,
  });
  const ready = once(watcher.child.stdout!, "data");
  await Promise.race([ready, watcher.then(() => assert.fail("Window probe exited before startup"))]);
  return async () => {
    assert.equal(watcher.child.exitCode, null, "Window probe stopped during browser verification");
    watcher.child.stdin!.end("\n");
    const { stdout } = await watcher;
    assert.deepEqual(stdout.trim().split(/\s+/), ["ready", "stopped"], "Browser opened a visible Windows terminal");
    await checkGpu();
  };
}
