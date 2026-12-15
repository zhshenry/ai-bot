import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const root = process.cwd(), scratch = resolve(root, ".aibot-scratch/verify-evidence"); mkdirSync(scratch, { recursive: true });
const temporary = mkdtempSync(join(scratch, "trae-upgrade-ui-"));
const distribution = join(temporary, "dist");
const output = resolve(root, process.argv[2] ?? "docs/requirements/shared/rel020-desktop-app-connections-and-checkin/evidence/trae-upgrade-20261215/ui");
assert(output.startsWith(root + sep) && !existsSync(output), "Use a new evidence directory inside this workspace."); mkdirSync(output, { recursive: true });
const { launchChrome } = await import(pathToFileURL(join(root, "server/browser/chrome/launch.ts")).href);
const { CdpConnection } = await import(pathToFileURL(join(root, "server/browser/cdp/connection.ts")).href);
let problem = "protocol", writes = 0;
const diagnostics = [];
const serve = (req, res) => {
  if (req.url === "/favicon.ico") { res.statusCode = 204; res.end(); return; }
  if (req.url === "/fixture-warmup") { res.setHeader("content-type", "text/html"); res.end("<!doctype html><body>Owned Chrome warmup</body>"); return; }
  if (!req.url?.startsWith("/api/")) {
    const file = resolve(distribution, "." + new URL(req.url, "http://fixture.local").pathname);
    if (!file.startsWith(distribution + sep) || !existsSync(file)) { res.statusCode = 404; res.end(); return; }
    res.setHeader("content-type", ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" })[extname(file)] ?? "application/octet-stream");
    res.end(readFileSync(file)); return;
  }
  res.setHeader("content-type", "application/json");
  if (req.method !== "GET") { writes++; res.statusCode = 405; res.end("{}"); return; }
  const value = req.url === "/api/desktop-peers/trae-cn-desktop" ? { supported: true, configured: false, connected: false, state: "disconnected", version: "3.4.33", problem } : { servers: [] };
  res.end(JSON.stringify(value));
};
let server, chrome, cdp;
try {
  await build({ configFile: false, root, cacheDir: join(temporary, "vite"), define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version) },
    resolve: { alias: { "@": join(root, "src") } }, plugins: [react(), tailwindcss()],
    build: { outDir: distribution, reportCompressedSize: false, rollupOptions: { input: join(root, "docs/requirements/shared/rel020-desktop-app-connections-and-checkin/prototype/trae-upgrade-20261215/preview.html") } } });
  server = createServer(serve); await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const executablePath = [join(process.env.ProgramFiles, "Google/Chrome/Application/chrome.exe"), join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe")].find(existsSync);
  assert(executablePath, "An installed Chromium browser is required.");
  chrome = await launchChrome({ executablePath, userDataDir: join(temporary, "profile"), mode: "headless", host: "desktop", sandbox: true, registry: null });
  cdp = new CdpConnection(chrome.transport, { defaultTimeoutMs: 15000 });
  const { targetId } = await cdp.root.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.root.send("Target.attachToTarget", { targetId, flatten: true });
  const page = cdp.session(sessionId); await page.send("Page.enable"); await page.send("Log.enable");
  page.on("Log.entryAdded", value => { if (value.entry?.level === "error") diagnostics.push(value.entry); });
  await page.send("Page.navigate", { url: `${origin}/fixture-warmup` });
  const warmupDeadline = Date.now() + 15000;
  for (;;) {
    const value = await page.send("Runtime.evaluate", { expression: "document.body?.textContent", returnByValue: true }, { pageWorld: true });
    if (value.result?.value === "Owned Chrome warmup") break;
    assert(Date.now() < warmupDeadline, "Fresh Chrome did not finish its owned first navigation."); await delay(100);
  }
  await page.send("Page.navigate", { url: "about:blank" });
  const cases = [];
  for (const language of ["en", "zh"]) for (const width of [1280, 430]) for (const issue of ["protocol", "restart"]) {
    problem = issue;
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    const navigation = await page.send("Page.navigate", { url: `${origin}/docs/requirements/shared/rel020-desktop-app-connections-and-checkin/prototype/trae-upgrade-20261215/preview.html?lang=${language}&issue=${issue}` });
    assert(!navigation.errorText, navigation.errorText);
    const deadline = Date.now() + 45000; let measured, matched = false;
    while (!matched) {
      const result = await page.send("Runtime.evaluate", { expression: `JSON.stringify({text:document.querySelector('[data-connection-tone]')?.textContent??'',tone:document.querySelector('[data-connection-tone]')?.getAttribute('data-connection-tone'),width:innerWidth,scrollWidth:document.documentElement.scrollWidth,body:document.body.innerText,url:location.href,errors:window.fixtureErrors??[]})`, returnByValue: true }, { pageWorld: true });
      if (result.result?.value) measured = JSON.parse(result.result.value);
      matched = measured?.tone === "attention" && (language === "en" ? /adapter|Save your work/.test(measured.text) : /连接适配|保存工作/.test(measured.text));
      if (matched) break;
      assert(!measured?.errors?.length, JSON.stringify(measured.errors));
      assert(!diagnostics.length, JSON.stringify(diagnostics));
      assert(Date.now() < deadline, `UI did not reach the ${language}/${width}/${issue} fixture state: ${JSON.stringify(measured)}`); await delay(100);
    }
    assert(measured.scrollWidth <= measured.width, "Status text must not overflow a narrow window.");
    assert(measured.body.includes("3.4.33"));
    const name = `${language}-${width}-${issue}.png`, shot = await page.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(output, name), Buffer.from(shot.data, "base64"));
    cases.push({ language, width, issue, screenshot: name, ...measured });
  }
  assert.equal(writes, 0);
  const report = { status: "passed", fixtureOrigin: origin, browser: chrome.version.product, writes, cases, realProviderRequests: 0, liveAppUsed: false };
  writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2) + "\n"); console.log(JSON.stringify({ status: report.status, cases: cases.length, writes, output }));
} catch (error) {
  writeFileSync(join(output, "failure.json"), JSON.stringify({ error: String(error), diagnostics }, null, 2) + "\n"); throw error;
} finally {
  cdp?.close(); await chrome?.close(3000); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  assert(temporary.startsWith(scratch + sep)); rmSync(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
