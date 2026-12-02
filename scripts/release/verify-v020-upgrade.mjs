import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { connectPage, launchDesktop, until } from "./desktop-verification.mjs";

const run = promisify(execFile);
const oldVersion = "0.1.0";
const version = "0.2.0";
const candidate = process.env.AI_BOT_UPGRADE_CANDIDATE;
assert.ok(process.platform === "win32" && process.env.GITHUB_ACTIONS === "true" && process.env.RUNNER_OS === "Windows");
assert.match(candidate ?? "", /^[a-f0-9]{40}$/);
assert.ok(process.argv[2] && process.env.APPDATA);
const installer = resolve(process.argv[2]);
const profile = join(process.env.APPDATA, "AI Bot");
const reportFile = resolve(".aibot-scratch/verify-evidence/ai-bot-upgrade/upgrade.json");
mkdirSync(dirname(reportFile), { recursive: true });
const report = { candidate, verifier: process.env.GITHUB_SHA, oldVersion, version, status: "running", checks: [] };
const accept = (name) => { report.checks.push(name); console.log(name); };
const executable = join(mkdtempSync(join(tmpdir(), "ai-bot-upgrade-")), "app", "AI Bot.exe");
const localPage = url => /^http:\/\/127\.0\.0\.1:\d+\/$/.test(url);
const noteText = "Windows cross-version upgrade persistence fixture";
const hasWorkspace = async () => {
  try {
    const response = await fetch("http://127.0.0.1:8799/api/health", { signal: AbortSignal.timeout(1500) });
    return response.ok && (await response.json()).app === "ai-bot";
  } catch { return false; }
};
const installedProcess = async () => {
  const { stdout } = await run("pwsh", ["-NoProfile", "-NonInteractive", "-Command", [
    "$appPath = $env:AI_BOT_UPGRADE_EXE",
    "Get-CimInstance Win32_Process -Filter \"Name = 'AI Bot.exe'\" |",
    "  Where-Object { $_.ExecutablePath -ieq $appPath -and $_.CommandLine -notmatch '--type=' } |",
    "  Select-Object -First 1 | ForEach-Object {",
    "    @{pid = $_.ProcessId; version = (Get-Item -LiteralPath $appPath).VersionInfo.ProductVersion} | ConvertTo-Json -Compress",
    "  }",
  ].join("\n")], {
    env: { ...process.env, AI_BOT_UPGRADE_EXE: executable }, windowsHide: true, timeout: 15_000,
  });
  return stdout.trim() ? JSON.parse(stdout) : null;
};

let desktop, main;
async function start() {
  desktop = await launchDesktop({ executable, profile, env: {} });
  main = await connectPage(desktop.port, localPage);
  await until(() => main.evaluate("Boolean(document.querySelector('[data-island-toggle]'))"), 60_000, "installed workspace");
}

try {
  assert.ok(!existsSync(profile) && !existsSync(join(process.env.APPDATA, "OnOBot")) && !existsSync(join(homedir(), ".aibot")), "The disposable runner must have a fresh AI Bot profile and workspace");
  assert.ok(!await hasWorkspace(), "A local AI Bot server is already running");
  report.oldInstallerSha256 = createHash("sha256").update(readFileSync(installer)).digest("hex");
  await run(installer, ["/S", "/D=" + dirname(executable)], { windowsHide: true, timeout: 180_000 });
  assert.ok(existsSync(executable));
  await start();
  assert.equal(await main.evaluate("window.ogb.app.version"), oldVersion);
  accept("Official v0.1.0 installed and running");
  await main.evaluate("window.ogb.island.patch({enabled:true,pinned:true})");
  const shelf = await connectPage(desktop.port, url => url.includes("window=island") && !url.includes("island-chat"));
  try {
    await until(() => shelf.evaluate("Boolean(window.ogb?.island && document.querySelector('.island-notes textarea'))"), 60_000, "v0.1.0 shelf ready");
    await shelf.evaluate("window.ogb.island.noteSave(" + JSON.stringify(noteText) + ")");
  }
  finally { shelf.close(); }
  const noteId = await until(() => main.evaluate("window.ogb.island.state().then(state => state.notes.find(note => note.text === " + JSON.stringify(noteText) + ")?.id)"), 15_000, "saved v0.1.0 note");
  const oldPid = desktop.child.pid;

  await main.evaluate("(() => { window.ogb.updater.onState(({enabled,status,version}) => { window.upgradeState = {enabled,status,version}; }); void window.ogb.updater.check(); return true; })()");
  const downloaded = await until(async () => {
    const state = await main.evaluate("window.upgradeState");
    if (state?.enabled === false || state?.status === "error") throw new Error("Installed updater state: " + JSON.stringify(state));
    return state?.status === "downloaded" ? state : undefined;
  }, 300_000, "v0.2.0 verified and downloaded by v0.1.0 updater");
  assert.equal(downloaded.version, version);
  accept("In-app GitHub updater downloaded v0.2.0");
  await main.evaluate("(() => { void window.ogb.updater.install(); return true; })()");
  await until(() => desktop.child.exitCode !== null || desktop.child.signalCode !== null, 150_000, "v0.1.0 exit after Restart and install");
  main.close();
  main = undefined;
  await desktop.close();

  const restarted = await until(async () => {
    const process = await installedProcess();
    return process && process.pid !== oldPid && String(process.version).split(".").slice(0, 3).join(".") === version ? process : undefined;
  }, 180_000, "v0.2.0 process opened automatically from the original installation");
  await until(hasWorkspace, 120_000, "workspace after the automatic restart");
  report.automaticRestart = restarted;
  accept("Updater installed and automatically started v0.2.0");
  await run("taskkill", ["/PID", String(restarted.pid), "/T", "/F"], { windowsHide: true, timeout: 20_000 });
  await until(async () => !await installedProcess(), 20_000, "isolated post-update process exit");
  await start();
  assert.equal(await main.evaluate("window.ogb.app.version"), version);
  const note = await main.evaluate("window.ogb.island.state().then(state => state.notes.find(note => note.text === " + JSON.stringify(noteText) + "))");
  assert.equal(note?.id, noteId);
  accept("v0.2.0 reads the original note and ID from the same profile");
  report.status = "passed";
} catch (error) {
  report.status = "failed";
  report.error = String(error);
  throw error;
} finally {
  main?.close();
  await desktop?.close();
  writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n");
}
