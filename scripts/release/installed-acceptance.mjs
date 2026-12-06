import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectPage, freePort, launchDesktop, until } from "./desktop-verification.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url)), args = process.argv.slice(2);
const value = flag => args[args.indexOf(flag) + 1];
if (process.platform !== "win32" || !args.includes("--installer") || !args.includes("--candidate")) throw new Error("Run on Windows: node scripts/release/installed-acceptance.mjs --installer <downloaded exe> --candidate <full SHA>");
if (process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_OS !== "Windows") throw new Error("Real NSIS acceptance runs only on a disposable Windows Actions runner; do not install into the user's Windows account.");
const installer = resolve(value("--installer")), candidate = value("--candidate"), version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
assert.match(candidate, /^[a-f0-9]{40}$/);
assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), candidate);
const directory = realpathSync.native(mkdtempSync(join(tmpdir(), "ai-bot-installed-"))), install = join(directory, "app"), profile = join(directory, "profile"), home = join(directory, "home"), data = join(home, ".aibot");
mkdirSync(home, { recursive: true }); mkdirSync(data, { recursive: true });
const reportPath = join(root, "release/metadata/installed-acceptance.json"); mkdirSync(dirname(reportPath), { recursive: true });
const evidence = join(root, ".aibot-scratch/verify-evidence/ai-bot-acceptance"); mkdirSync(evidence, { recursive: true });
const report = { status: "running", version, candidate, verifier: process.env.GITHUB_SHA, installerSha256: createHash("sha256").update(readFileSync(installer)).digest("hex"), installer, directory, checks: [], untested: ["UAC / SmartScreen", "cross-version automatic update", "Linux"] };
writeFileSync(reportPath, JSON.stringify(report, null, 2));
let desktop, main, shelf;
try {
  assert.ok(process.env.APPDATA && !existsSync(join(process.env.APPDATA, "AI Bot")) && !existsSync(join(process.env.APPDATA, "OnOBot")) && !existsSync(join(homedir(), ".aibot")), "The disposable runner must start with a fresh AI Bot profile and workspace");
  // electron-builder 26.15.3 starts the app through Explorer, with the runner's profile and default port.
  const autoPort = 8799;
  const autoEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(SystemRoot|SystemDrive|WINDIR|PATH|PATHEXT|TEMP|TMP|COMSPEC|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|ProgramData|GITHUB_ACTIONS|RUNNER_OS)$/i.test(key)));
  let visibleOutput = "";
  await new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts/release/install-visible.ps1"), "-Installer", installer, "-Install", install, "-Evidence", evidence, "-Port", String(autoPort)], { windowsHide: true, env: autoEnv });
    child.stdout.on("data", data => { visibleOutput += data; });
    child.stderr.on("data", data => { visibleOutput += data; });
    child.once("error", reject); child.once("exit", code => code === 0 ? resolve() : reject(new Error("Visible installer failed: " + code + "\n" + visibleOutput)));
  });
  writeFileSync(join(evidence, "visible-install.json"), visibleOutput.trim() + "\n");
  report.visibleInstall = JSON.parse(visibleOutput.trim());
  report.checks.push("visible NSIS progress and automatic healthy startup");
  const executable = join(install, "AI Bot.exe"); assert.ok(existsSync(executable)); report.installedBundleSha256 = createHash("sha256").update(readFileSync(join(install, "resources", "app.asar"))).digest("hex"); report.checks.push("real NSIS current-user install");
  report.fileGuard = JSON.parse(execFileSync(process.execPath, [join(root, "scripts/release/file-guard-acceptance.mjs"), join(install, "resources/file-guard/aibot-file-guard.exe")], { encoding: "utf8", windowsHide: true }));
  assert.equal(report.fileGuard.status, "passed"); report.checks.push("installed protected file runner write, conflict refusal and delete");
  const port = await freePort(), env = { HOME: home, USERPROFILE: home, APPDATA: join(home, "AppData/Roaming"), AI_BOT_DATA_DIR: data, AI_BOT_PORT: String(port), AI_BOT_WEBHOOK_PORT: String(port + 1) };
  const start = async () => {
    desktop = await launchDesktop({ executable, profile, env, log: join(evidence, "installed-desktop.log") });
    main = await connectPage(desktop.port, url => /^http:\/\/127\.0\.0\.1:\d+\/$/.test(url));
    await until(() => main.evaluate("Boolean(document.querySelector('[data-island-toggle]'))"), 60_000, "installed workspace");
  };
  await start(); assert.equal(await main.evaluate("window.ogb.app.version"), version);
  await main.evaluate("window.ogb.island.patch({enabled:true,pinned:true})");
  shelf = await connectPage(desktop.port, url => url.includes("window=island") && !url.includes("island-chat"));
  await until(() => shelf.evaluate("Boolean(document.querySelector('.island-notes textarea'))"));
  await shelf.evaluate("window.ogb.island.noteSave('Installed persistence fixture')");
  await until(() => shelf.evaluate("document.querySelector('.island-notes-list')?.textContent.includes('Installed persistence fixture')"));
  await shelf.capture(join(evidence, "installed-shelf.png")); report.checks.push("installed shelf create/read");
  shelf.close(); main.close(); await desktop.close();
  await start();
  const state = await main.evaluate("window.ogb.island.state()"); assert.ok(state.notes.some(note => note.text === "Installed persistence fixture"));
  report.checks.push("same-version restart preserved note");
  report.status = "passed";
} catch (error) { report.status = "failed"; report.error = String(error); throw error; }
finally { shelf?.close(); main?.close(); await desktop?.close(); writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n"); writeFileSync(join(evidence, "installed-acceptance.json"), JSON.stringify(report, null, 2) + "\n"); }
