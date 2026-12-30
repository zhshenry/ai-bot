import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { connectPage, launchDesktop, until, waitForUpgradeCommit } from "./desktop-verification.mjs";
import { releaseVersion } from "./release-version.mjs";
import { launchUpgradeCompanion } from "./upgrade-companion.mjs";

const run = promisify(execFile);
const oldVersion = process.env.AI_BOT_UPGRADE_FROM_TAG?.slice(1);
const version = process.env.AI_BOT_TARGET_TAG?.slice(1);
const candidate = process.env.AI_BOT_UPGRADE_CANDIDATE;
const allowPrerelease = process.env.AI_BOT_RELEASE_PRERELEASE === "true";
assert.ok(process.platform === "win32" && process.env.GITHUB_ACTIONS === "true" && process.env.RUNNER_OS === "Windows");
assert.match(candidate ?? "", /^[a-f0-9]{40}$/);
assert.ok(process.argv[2] && process.env.APPDATA);
const installer = resolve(process.argv[2]);
const profile = join(process.env.APPDATA, "AI Bot");
const reportFile = resolve(".aibot-scratch/verify-evidence/ai-bot-upgrade/upgrade.json");
mkdirSync(dirname(reportFile), { recursive: true });
const report = { candidate, verifier: process.env.GITHUB_SHA, oldVersion, version, allowPrerelease, status: "running", checks: [] };
const accept = (name) => { report.checks.push(name); console.log(name); };
const executable = join(realpathSync.native(mkdtempSync(join(tmpdir(), "ai-bot-upgrade-"))), "app", "AI Bot.exe");
const appBundle = join(dirname(executable), "resources", "app.asar");
const publishedBundleSha256 = process.env.AI_BOT_UPGRADE_BUNDLE_SHA256;
releaseVersion(oldVersion);
releaseVersion(version);
assert.notEqual(oldVersion, version);
assert.match(publishedBundleSha256 ?? "", /^[a-f0-9]{64}$/);
const bundleSha256 = () => createHash("sha256").update(readFileSync(appBundle)).digest("hex");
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
    "    @{pid = $_.ProcessId; version = (Get-Item -LiteralPath $appPath).VersionInfo.FileVersion} | ConvertTo-Json -Compress",
    "  }",
  ].join("\n")], {
    env: { ...process.env, AI_BOT_UPGRADE_EXE: executable }, windowsHide: true, timeout: 15_000,
  });
  return stdout.trim() ? JSON.parse(stdout) : null;
};
const windowsInstallDetails = async () => {
  const { stdout } = await run("pwsh", ["-NoProfile", "-NonInteractive", "-Command", [
    "$appPath = $env:AI_BOT_UPGRADE_EXE",
    "$version = if (Test-Path -LiteralPath $appPath) { (Get-Item -LiteralPath $appPath).VersionInfo.ProductVersion }",
    "$processes = @(Get-CimInstance Win32_Process -Filter \"Name = 'AI Bot.exe' or Name = 'explorer.exe'\" | Select-Object Name,ProcessId,ParentProcessId,SessionId,ExecutablePath)",
    "$entries = @(Get-ItemProperty 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall/*' -ErrorAction SilentlyContinue | Where-Object DisplayName -EQ 'AI Bot' | Select-Object DisplayVersion,InstallLocation)",
    "@{executable = $appPath; version = $version; processes = $processes; entries = $entries} | ConvertTo-Json -Depth 5 -Compress",
  ].join("\n")], {
    env: { ...process.env, AI_BOT_UPGRADE_EXE: executable }, windowsHide: true, timeout: 15_000,
  });
  return JSON.parse(stdout);
};

let desktop, main, companion;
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
  report.oldBundleSha256 = bundleSha256();
  assert.notEqual(report.oldBundleSha256, publishedBundleSha256);
  accept("The old app bundle differs from the accepted new bundle");
  accept("Official old release installed and running");
  if (allowPrerelease) {
    assert.equal(await main.evaluate("typeof window.ogb?.updater?.setPrerelease === 'function'"), true, "The previous installed release must support prerelease opt-in");
    await main.evaluate("window.ogb.updater.setPrerelease(true)");
    accept("The original installed updater opted in through its native preference API");
  }
  await main.evaluate("window.ogb.island.patch({enabled:true,pinned:true})");
  const shelf = await connectPage(desktop.port, url => url.includes("window=island") && !url.includes("island-chat"));
  try {
    await until(() => shelf.evaluate("Boolean(window.ogb?.island && document.querySelector('.island-notes textarea'))"), 60_000, "old release shelf ready");
    await shelf.evaluate("window.ogb.island.noteSave(" + JSON.stringify(noteText) + ")");
  }
  finally { shelf.close(); }
  const noteId = await until(() => main.evaluate("window.ogb.island.state().then(state => state.notes.find(note => note.text === " + JSON.stringify(noteText) + ")?.id)"), 15_000, "saved old release note");
  const oldPid = desktop.child.pid;

  await main.evaluate("(() => { window.ogb.updater.onState(({enabled,status,version,messageCode,messageKey,prepared,tasks}) => { window.upgradeState = {enabled,status,version,messageCode,messageKey,prepared,busy:tasks?.length}; }); void window.ogb.updater.check(); return true; })()");
  const downloaded = await until(async () => {
    const state = await main.evaluate("window.upgradeState");
    if (state?.enabled === false || state?.status === "error") throw new Error("Installed updater state: " + JSON.stringify(state));
    return state?.status === "downloaded" && !state.busy ? state : undefined;
  }, 300_000, "new release verified and downloaded by the installed updater");
  assert.equal(downloaded.version, version);
  if (downloaded.prepared !== undefined) {
    assert.equal(downloaded.prepared, true);
    assert.equal(downloaded.busy, 0);
    accept("The installed client prepared the update and reported an idle workspace");
  }
  accept("In-app GitHub updater downloaded the new release");
  companion = await launchUpgradeCompanion(dirname(executable));
  companion.verify();
  await main.evaluate("(() => { void window.ogb.updater.install(); return true; })()");
  await until(() => desktop.child.exitCode !== null || desktop.child.signalCode !== null, 150_000, "old release exit after Restart and install");
  main.close();
  main = undefined;
  await desktop.close();

  let tested = "";
  await until(() => {
    try {
      const stats = statSync(appBundle);
      const marker = stats.size + ":" + stats.mtimeMs;
      if (marker === tested) return false;
      const digest = bundleSha256();
      tested = marker;
      return digest === publishedBundleSha256;
    } catch { return false; }
  }, 150_000, "the published app bundle installed at the original path");
  report.installedBundleSha256 = publishedBundleSha256;
  accept("The in-app updater installed the published app bundle");

  let restarted;
  try {
    restarted = await until(async () => {
      const process = await installedProcess();
      return process && process.pid !== oldPid ? process : undefined;
    }, 50_000, "automatic restart from the original installation");
  } catch (error) {
    if (!String(error).includes("Timed out waiting for automatic restart")) throw error;
    report.automaticRestart = null;
    report.windows = await windowsInstallDetails();
  }
  if (restarted) {
    assert.equal(restarted.version, version);
    await until(hasWorkspace, 90_000, "workspace after the automatic restart");
    await waitForUpgradeCommit(executable, restarted, installedProcess);
    assert.equal(bundleSha256(), publishedBundleSha256);
    accept("The installer confirmed startup and retained the published app bundle");
    companion.verify();
    accept("An external app launched from the installation directory stayed running across the upgrade");
    await companion.close();
    companion = undefined;
    report.automaticRestart = restarted;
    accept("The updater automatically started the new release");
    try {
      await run("taskkill", ["/PID", String(restarted.pid), "/T", "/F"], { windowsHide: true, timeout: 20_000 });
    } catch (error) {
      report.cleanupWarning = String(error);
    }
    await until(async () => !await installedProcess() && !await hasWorkspace(), 20_000, "isolated post-update process and workspace exit");
    accept("The isolated post-update process and workspace exited");
  }
  await start();
  assert.equal(await main.evaluate("window.ogb.app.version"), version);
  const note = await main.evaluate("window.ogb.island.state().then(state => state.notes.find(note => note.text === " + JSON.stringify(noteText) + "))");
  assert.equal(note?.id, noteId);
  accept("The new release reads the original note and ID from the same profile");
  if (!restarted) throw new Error("The upgrade and data were verified after manually reopening the app. Automatic restart was not observed.");
  report.status = "passed";
} catch (error) {
  report.status = "failed";
  report.error = String(error);
  if (!report.windows) {
    try { report.windows = await windowsInstallDetails(); } catch {}
  }
  const logs = join(profile, "logs", "updater.log");
  if (existsSync(logs)) {
    report.updaterLog = readFileSync(logs, "utf8").trim().split("\n").slice(-20)
      .map(line => line.replace(/https?:\/\/[^\s"]+\?[^\s"]+/gu, "[asset URL]"));
  }
  throw error;
} finally {
  if (companion) await companion.close().catch(error => { report.companionCleanupError = String(error); });
  main?.close();
  await desktop?.close();
  writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n");
}
