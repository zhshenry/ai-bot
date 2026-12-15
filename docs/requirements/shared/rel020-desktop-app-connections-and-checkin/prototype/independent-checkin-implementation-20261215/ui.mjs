import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const root = process.cwd(), scratch = resolve(root, ".aibot-scratch/verify-evidence"); mkdirSync(scratch, { recursive: true });
const temporary = mkdtempSync(join(scratch, "independent-checkin-ui-")), distribution = join(temporary, "dist");
const folder = "docs/requirements/shared/rel020-desktop-app-connections-and-checkin/prototype/independent-checkin-implementation-20261215";
const output = resolve(root, process.argv[2] ?? "docs/requirements/shared/rel020-desktop-app-connections-and-checkin/evidence/independent-checkin-implementation-20261215/ui");
assert(output.startsWith(root + sep) && !existsSync(output), "Use a new evidence directory."); mkdirSync(output, { recursive: true });
const { launchChrome } = await import(pathToFileURL(join(root, "server/browser/chrome/launch.ts")).href);
const { CdpConnection } = await import(pathToFileURL(join(root, "server/browser/cdp/connection.ts")).href);
let issue = "ready", waiting = false, server, chrome, cdp;
const writes = [], diagnostics = [];
const signin = () => ({ supported: true, configured: issue !== "disconnected", connected: issue === "ready", auth: issue === "ready" ? "ready" : "needs-login", ...(issue !== "disconnected" ? { account: { id: "fixture-account", name: "Fixture check-in account" } } : {}), ...(issue === "blocked" ? { problem: "blocked" } : {}), ...(waiting ? { login: { id: "18cbcc13-d0ee-44ea-a81f-1f3a15ff1766", state: "waiting", url: "https://www.trae.cn/authorization?fixture=owned" } } : {}) });
const serve = async (req, res) => {
  if (req.url === "/favicon.ico") { res.writeHead(204).end(); return; }
  if (req.url === "/warmup") { res.end("<!doctype html><body>Owned fixture</body>"); return; }
  if (!req.url?.startsWith("/api/")) {
    const file = resolve(distribution, "." + new URL(req.url, "http://fixture.local").pathname);
    if (!file.startsWith(distribution + sep) || !existsSync(file)) { res.writeHead(404).end(); return; }
    res.setHeader("content-type", ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json" })[extname(file)] ?? "application/octet-stream"); res.end(readFileSync(file)); return;
  }
  res.setHeader("content-type", "application/json");
  if (req.method !== "GET") {
    for await (const _ of req) {}
    writes.push({ method: req.method, path: req.url });
    if (req.method === "POST" && req.url.endsWith("/checkin/login")) { waiting = true; res.end(JSON.stringify(signin())); return; }
    res.writeHead(405).end("{}"); return;
  }
  const value = req.url === "/api/workbuddy" ? signin() : req.url === "/api/workbuddy/desktop" ? { supported: true, configured: false, connected: false }
    : req.url.startsWith("/api/desktop-peers/") ? { supported: true, configured: issue !== "disconnected", connected: false, state: "disconnected", version: "3.4.33", checkin: signin() } : { servers: [] };
  res.end(JSON.stringify(value));
};
try {
  await build({ configFile: false, root, cacheDir: join(temporary, "vite"), define: { __APP_VERSION__: JSON.stringify("fixture") }, resolve: { alias: { "@": join(root, "src") } }, plugins: [react(), tailwindcss()], build: { outDir: distribution, reportCompressedSize: false, rollupOptions: { input: join(root, folder, "preview.html") } } });
  server = createServer(serve); await new Promise(resolve => server.listen(0, "127.0.0.1", resolve)); const origin = `http://127.0.0.1:${server.address().port}`;
  const executablePath = [join(process.env.ProgramFiles, "Google/Chrome/Application/chrome.exe"), join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe")].find(existsSync);
  assert(executablePath, "Installed Chromium is required.");
  chrome = await launchChrome({ executablePath, userDataDir: join(temporary, "profile"), mode: "headless", host: "desktop", sandbox: true, registry: null });
  cdp = new CdpConnection(chrome.transport, { defaultTimeoutMs: 15000 });
  const { targetId } = await cdp.root.send("Target.createTarget", { url: "about:blank" }), { sessionId } = await cdp.root.send("Target.attachToTarget", { targetId, flatten: true });
  const page = cdp.session(sessionId); await page.send("Page.enable"); await page.send("Log.enable");
  page.on("Log.entryAdded", value => { if (value.entry?.level === "error") diagnostics.push(value.entry); });
  const evaluate = async expression => (await page.send("Runtime.evaluate", { expression, returnByValue: true }, { pageWorld: true })).result?.value;
  const until = async (condition, message) => { const end = Date.now() + 30000; for (;;) { const value = await condition(); if (value) return value; assert(Date.now() < end, message); await delay(100); } };
  await page.send("Page.navigate", { url: `${origin}/warmup` }); await until(() => evaluate('document.body?.textContent==="Owned fixture"'), "Chrome warmup failed");
  const cases = [];
  for (const app of ["workbuddy-desktop", "qoder-cn-desktop", "trae-cn-desktop"]) for (const lang of ["en", "zh"]) for (const width of [1280, 430]) for (const state of ["ready", "blocked"]) {
    issue = state; waiting = false;
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 1100, deviceScaleFactor: 1, mobile: false });
    await page.send("Page.navigate", { url: `${origin}/${folder}/preview.html?app=${app}&lang=${lang}&state=${state}` });
    await until(async () => { const body = await evaluate('document.body?.innerText??""'); return state === "ready" ? body?.includes("fixture-account") || body?.includes("Fixture check-in account") : lang === "en" ? body?.includes("verification") || body?.includes("unverified") : body?.includes("验证") || body?.includes("核验"); }, "UI did not reach fixture state");
    const measured = JSON.parse(await evaluate('JSON.stringify({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,body:document.body.innerText,errors:window.fixtureErrors??[]})'));
    assert(measured.scrollWidth <= width, "Horizontal overflow"); assert(!measured.errors.length && !diagnostics.length, JSON.stringify({ measured, diagnostics })); assert(!measured.body.includes("CSV"), "App UI must not promise CSV output");
    const screenshot = `${app}-${lang}-${width}-${state}.png`, shot = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true }); writeFileSync(join(output, screenshot), Buffer.from(shot.data, "base64"));
    cases.push({ app, lang, width, state, screenshot, ...measured });
  }
  issue = "disconnected"; waiting = false;
  await page.send("Page.navigate", { url: `${origin}/${folder}/preview.html?app=trae-cn-desktop&lang=zh&state=connect` });
  await until(() => evaluate('!!document.querySelector("[data-app-action]")&&!document.querySelector("[data-app-action]").disabled'), "Connect action not ready");
  await evaluate('document.querySelector("[data-app-action]").click()');
  await until(() => evaluate('window.fixtureOpens.length===1'), "Browser authorization was not requested");
  assert.deepEqual(writes, [{ method: "POST", path: "/api/desktop-peers/trae-cn-desktop/checkin/login" }]);
  writeFileSync(join(output, "result.json"), JSON.stringify({ status: "passed", cases, writes, externalNavigationIntercepted: true, liveAppUsed: false, providerRequests: 0, browser: chrome.version.product }, null, 2) + "\n");
  console.log(JSON.stringify({ status: "passed", cases: cases.length, writes, output }));
} catch (error) { writeFileSync(join(output, "failure.json"), JSON.stringify({ error: String(error), diagnostics }, null, 2) + "\n"); throw error; }
finally { cdp?.close(); await chrome?.close(3000); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } assert(temporary.startsWith(scratch + sep)); rmSync(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
