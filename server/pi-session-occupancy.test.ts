import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, expect, it } from "vitest";
import { verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { assertPiSessionIdle, blockingPiProcesses, piProcessEntry } from "./pi-session-occupancy.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const directories: string[] = [];
afterEach(() => { for (const directory of directories.splice(0)) removeTempDir(directory); });

it("matches the concrete Pi program, excludes owned children, and rejects generic interpreters", () => {
  const entry = join(tmpdir(), "pi-entry.mjs");
  expect(blockingPiProcesses([
    { pid: 111, commandLine: `node "${entry}" --mode rpc` },
    { pid: 222, commandLine: `node "${entry}" --mode rpc` },
    { pid: 333, commandLine: "node another-application.mjs" },
  ], entry, new Set([222]))).toEqual([111]);
  expect(() => piProcessEntry(process.execPath, process.env)).toThrow(/cannot be identified/);
});

it("refuses an external Pi process and allows continuation only after that process exits", async () => {
  const directory = mkdtempSync(join(tmpdir(), "aibot-pi-occupancy-")); directories.push(directory);
  const cli = join(directory, "pi-entry.mjs"); writeFileSync(cli, "#!/usr/bin/env node\nprocess.stdin.resume();\n");
  const child = spawn(process.execPath, [cli], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
  await once(child, "spawn");
  try {
    await expect(assertPiSessionIdle(cli, process.env, AbortSignal.timeout(15_000))).rejects.toThrow(/outside AI Bot/);
  } finally {
    const closed = once(child, "close"); child.stdin.end(); await closed;
  }
  await expect(assertPiSessionIdle(cli, process.env, AbortSignal.timeout(15_000))).resolves.toBeUndefined();
}, 40_000);

it("honors cancellation before inspecting any process", async () => {
  const controller = new AbortController(); controller.abort(new Error("cancelled fixture"));
  await expect(assertPiSessionIdle("must-not-start", process.env, controller.signal)).rejects.toThrow("cancelled fixture");
});

it.skipIf(process.platform !== "win32")("checks external Pi ownership from the sealed Windows fixture environment", async () => {
  const directory = mkdtempSync(join(tmpdir(), "aibot-pi-sealed-")); directories.push(directory);
  const cli = join(directory, "pi-entry.mjs"); writeFileSync(cli, "process.stdin.resume();\n");
  const guard = join(directory, "guard.mjs");
  writeFileSync(guard, `import { assertPiSessionIdle } from ${JSON.stringify(new URL("./pi-session-occupancy.ts", import.meta.url).href)};
try { await assertPiSessionIdle(process.argv[2], process.env, AbortSignal.timeout(15000)); process.stdout.write("idle"); }
catch (error) { process.stderr.write(error.message); process.exitCode = 1; }
`);
  const env = verificationServerEnvironment(process.env, directory, 22310);
  const run = () => promisify(execFile)(process.execPath, [guard, cli], { env, windowsHide: true, timeout: 18_000, encoding: "utf8" });
  const child = spawn(process.execPath, [cli], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
  await once(child, "spawn");
  try {
    await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining("outside AI Bot") });
  } finally {
    const closed = once(child, "close"); child.stdin.end(); await closed;
  }
  await expect(run()).resolves.toMatchObject({ stdout: "idle" });
}, 40_000);
