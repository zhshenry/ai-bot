import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import qrcode from "qrcode-generator";
import { connectPage, launchDesktop, until } from "../../../../../../scripts/release/desktop-verification.mjs";

const root = resolve(import.meta.dirname, "../../../../../.."), require = createRequire(import.meta.url);
const directory = join(root, ".aibot-scratch/verify-evidence/welink-login-compact-20261215", "electron-" + Date.now()), output = join(directory, "ui");
mkdirSync(output, { recursive: true }); mkdirSync(join(directory, "tools/welink"), { recursive: true });
const qr = qrcode(0, "M"); qr.addData("https://example.test/aibot-login-fixture"); qr.make();
const size = qr.getModuleCount(), lines = [], border = "+" + "-".repeat(size + 4) + "+";
for (let y = 0; y < size; y += 2) {
  let row = "|  ";
  for (let x = 0; x < size; x++) { const top = qr.isDark(y, x), bottom = y + 1 < size && qr.isDark(y + 1, x); row += top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " "; }
  lines.push(row + "  |");
}
writeFileSync(join(directory, "qr.txt"), [border, ...lines, border, "If QR code is not displayed correctly, open this URL to scan:", "https://example.test/aibot-login-fixture"].join("\n"));
const program = `using System; using System.IO; using System.Text; using System.Threading; class CliFixture {
static int Main(string[] args) { Console.OutputEncoding=new UTF8Encoding(false); string dir=Environment.GetEnvironmentVariable("AI_BOT_LOGIN_FIXTURE");
File.AppendAllText(Path.Combine(dir,"calls.txt"),System.Diagnostics.Process.GetCurrentProcess().Id+"|"+String.Join(" ",args)+"\\n");
if(args.Length==2 && args[0]=="auth" && args[1]=="status") { Console.WriteLine(File.Exists(Path.Combine(dir,"authenticated"))?"Status: authenticated":"User Token: expired"); return 0; }
if(args.Length==2 && args[0]=="auth" && args[1]=="login") { Console.WriteLine(File.ReadAllText(Path.Combine(dir,"qr.txt"))); bool scanned=false; for(;;) {
if(!scanned && File.Exists(Path.Combine(dir,"scanned"))) { Console.WriteLine("Scan successful"); scanned=true; }
if(File.Exists(Path.Combine(dir,"authenticated"))) { Console.WriteLine("Login successful"); return 0; } Thread.Sleep(30); } } return 2; } }`;
writeFileSync(join(directory, "CliFixture.cs"), program);
execFileSync("C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe", ["/nologo", "/target:exe", "/out:" + join(directory, "tools/welink/welink-cli.exe"), join(directory, "CliFixture.cs")], { windowsHide: true });
await build({ entryPoints: [join(import.meta.dirname, "renderer.tsx")], outdir: output, bundle: true, format: "esm", jsx: "automatic", target: "chrome136", tsconfig: join(root, "tsconfig.json"), loader: { ".md": "text", ".woff": "file", ".woff2": "file", ".ttf": "file", ".webp": "file", ".png": "file", ".svg": "file" }, plugins: [{ name: "unused-avatar-glob", setup(builder) { builder.onLoad({ filter: /steel-body\.ts$/ }, args => ({ contents: readFileSync(args.path, "utf8").replace(/import\.meta\.glob<string>\([^\n]+\)/, "{}"), loader: "ts" })); } }], logLimit: 3, define: { "process.env.NODE_ENV": '"development"', "import.meta.env.DEV": "true", "import.meta.env.PROD": "false" } });
const css = readdirSync(join(root, ".aibot-scratch/build/ui/assets")).filter(file => file.endsWith(".css"));
writeFileSync(join(output, "index.html"), `<html><head><meta charset="utf-8"><title>AI Bot WeLink login fixture</title>${css.map(file => `<link rel="stylesheet" href="/assets/${file}">`).join("")}<link rel="stylesheet" href="/renderer.css"></head><body><div id="root"></div><script type="module" src="/renderer.js"></script></body></html>`);
const labels = JSON.parse(readFileSync(join(root, "src/locales/zh.json"), "utf8")), report = { checks: [], screenshots: [], boundaries: ["Formal FeedbackDialog, real preload/IPC and real Windows test program; QR is synthetic and not a WeLink account", "No production network, browser or terminal opened, no feedback sent"] };
let desktop, page;
try {
  desktop = await launchDesktop({ executable: require("electron"), args: [join(import.meta.dirname, "main.mjs")], profile: join(directory, "profile"), env: { AI_BOT_LOGIN_FIXTURE: directory }, log: join(directory, "electron.log") });
  const ready = await until(() => { try { return JSON.parse(readFileSync(join(directory, "ready.json"), "utf8")); } catch { return undefined; } }, 30_000, "login fixture ready");
  page = await connectPage(desktop.port, url => url.startsWith(ready.origin));
  const fixture = async body => (await fetch(ready.origin + "/fixture", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const click = label => page.evaluate(`(() => { const button=[...document.querySelectorAll('button')].find(node=>node.textContent.trim()===${JSON.stringify(label)}||node.getAttribute('aria-label')===${JSON.stringify(label)}); if(!button||button.disabled)throw new Error('Button unavailable: '+${JSON.stringify(label)});button.click(); })()`);
  const waitPhase = phase => until(async () => (await page.evaluate("window.ogb.feedback.delivery()")).login?.phase === phase, 15_000, "login " + phase);
  const capture = async name => { await page.evaluate("document.activeElement?.blur();document.querySelector('.feedback-panel').scrollTop=document.querySelector('.feedback-panel').scrollHeight"); const file=join(directory,name); await page.capture(file); report.screenshots.push(file); };
  await until(() => page.evaluate("Boolean(document.querySelector('.feedback-login'))"));
  await waitPhase("required");
  assert.equal(await page.evaluate("document.querySelector('.feedback-tool-details').open"), false);
  assert.equal(await page.evaluate("document.querySelector('.feedback-handoff').open"), false);
  assert.equal(await page.evaluate("document.querySelector('.feedback-tool-details').getBoundingClientRect().height <= 26"), true);
  await page.evaluate("document.querySelector('.feedback-tool-details > summary').click()");
  assert.equal(await page.evaluate("document.querySelector('[data-welink-cli] p').getClientRects().length > 0"), true);
  await page.evaluate("document.querySelector('.feedback-tool-details > summary').click()");
  report.checks.push("tool path uses one collapsed row; full path remains accessible on demand");
  await page.evaluate("(() => { const input=document.querySelector('textarea');input.focus(); })()");
  await page.send("Input.insertText", { text: "WeLink 登录与内网反馈转交验证" }); await click(labels["feedback.preview"]);
  const disabled = () => page.evaluate(`([...document.querySelectorAll('button')].find(node=>node.textContent.trim()===${JSON.stringify(labels["feedback.sendSummary"])})).disabled`);
  assert.equal(await disabled(), true); await click(labels["welinkLogin.start"]); await waitPhase("waiting");
  await until(() => page.evaluate("Boolean(document.querySelector('.feedback-login-qr')?.complete && document.querySelector('.feedback-login-qr')?.naturalWidth)"));
  assert.equal(await page.evaluate("document.querySelectorAll('.feedback-login-controls > button').length"), 2);
  assert.equal(await page.evaluate("Boolean(document.querySelector('.feedback-login-options'))"), false);
  assert.equal(await disabled(), true); await capture("01-qr-780.png"); report.checks.push("QR image through real child/preload/IPC; sending disabled");
  const first = (await fixture({})).calls.filter(line => line.includes("auth login")).length;
  await click(labels["welinkLogin.more"]); await click(labels["welinkLogin.restart"]);
  await until(async () => (await fixture({})).calls.filter(line => line.includes("auth login")).length === first + 1, 15_000, "replacement login child");
  await waitPhase("waiting");
  assert.equal((await fixture({})).calls.filter(line => line.includes("auth login")).length, first + 1);
  report.checks.push("regeneration replaces the owned login child");
  await fixture({ scanned: true }); await waitPhase("scanned"); assert.equal(await disabled(), true); report.checks.push("phone-scanned output does not authorize sending");
  await fixture({ ready: true }); await waitPhase("ready"); await until(async () => !await disabled());
  assert.equal(await page.evaluate("Boolean(document.querySelector('.feedback-login-qr'))"), false);
  await capture("02-ready-780.png"); report.checks.push("separate real auth status confirms login and hides QR");
  await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  assert.equal(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"), true); await capture("03-ready-390.png");
  await fixture({ ready: false, scanned: false }); await click(labels["welinkLogin.more"]); await click(labels["welinkLogin.check"]); await waitPhase("required");
  assert.equal(await disabled(), true); report.checks.push("expired status reopens sign-in and closes summary sending");
  await click(labels["welinkLogin.start"]); await waitPhase("waiting"); await capture("04-qr-390.png");
  await click(labels["welinkLogin.more"]); await click(labels["welinkLogin.browser"]); assert.equal((await fixture({})).external.length, 1);
  await click(labels["welinkLogin.more"]); await click(labels["welinkLogin.cancel"]); await waitPhase("cancelled"); assert.equal(await disabled(), true); report.checks.push("browser fallback and cancellation preserve disabled send");
  await click(labels["welinkLogin.more"]); await click(labels["welinkLogin.terminal"]); await waitPhase("external");
  await fixture({ ready: true }); await click(labels["welinkLogin.more"]); await click(labels["welinkLogin.check"]); await waitPhase("ready"); report.checks.push("terminal fallback is explicit and later rechecked");
  const calls = (await fixture({})).calls; assert(calls.every(line => /\|auth (login|status)\s*$/.test(line))); report.calls = calls; report.checks.push("only auth login/status executed; no IM send");
  await fixture({ ready: false }); await click(labels["welinkLogin.more"]); await click(labels["welinkLogin.check"]); await waitPhase("required");
  await click(labels["welinkLogin.start"]); await waitPhase("waiting");
  const activePid = Number((await fixture({})).calls.filter(line => line.includes("auth login")).at(-1).split("|")[0]);
  await click(labels["common.close"]); await waitPhase("cancelled");
  await until(() => { try { process.kill(activePid, 0); return false; } catch { return true; } }, 10_000, "owned login child exit");
  report.checks.push("closing the actual dialog exits its exact Windows login child");
  report.passed = true;
} catch (error) { report.passed = false; report.error = String(error); report.body = await page?.evaluate("document.body.innerText").catch(() => undefined); process.exitCode = 1; }
finally { page?.close(); await desktop?.close(); writeFileSync(join(directory,"report.json"),JSON.stringify(report,null,2)); console.log(JSON.stringify({directory,...report})); }
