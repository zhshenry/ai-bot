import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkNewGpuErrors } from "./browser-startup.ts";

it("checks only this run's new Chromium GPU failures, including a new or truncated log", async () => {
  const dir = mkdtempSync(join(tmpdir(), "browser-log-"));
  try {
    const executable = join(dir, "chrome-headless-shell.exe");
    const log = join(dir, "debug.log");
    const fresh = checkNewGpuErrors(executable);
    await expect(fresh()).resolves.toBeUndefined();
    writeFileSync(log, "Exiting GPU process due to errors during initialization\n");
    await expect(fresh()).rejects.toThrow("Exiting GPU process");
    const next = checkNewGpuErrors(executable);
    appendFileSync(log, "DevTools listening\n");
    await expect(next()).resolves.toBeUndefined();
    appendFileSync(log, "Extension not supported: VK_KHR_win32_surface\n");
    await expect(next()).rejects.toThrow("VK_KHR_win32_surface");
    const restarted = checkNewGpuErrors(executable);
    writeFileSync(log, "EGL_NOT_INITIALIZED\n");
    await expect(restarted()).rejects.toThrow("EGL_NOT_INITIALIZED");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
