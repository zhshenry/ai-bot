import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const root = process.cwd(), scratch = resolve(root, '.aibot-scratch/verify-evidence'); mkdirSync(scratch, { recursive: true });
const temporary = mkdtempSync(join(scratch, 'wb-qoder-upgrade-ui-')), distribution = join(temporary, 'dist');
const output = resolve(root, process.argv[2] ?? 'docs/requirements/shared/rel020-desktop-app-connections-and-checkin/evidence/wb-qoder-upgrade-20261215/ui');
assert(output.startsWith(root + sep) && !existsSync(output), 'Use a new evidence directory inside this workspace.'); mkdirSync(output, { recursive: true });
const { launchChrome } = await import(pathToFileURL(join(root, 'server/browser/chrome/launch.ts')).href);
const { CdpConnection } = await import(pathToFileURL(join(root, 'server/browser/cdp/connection.ts')).href);
let problem = 'protocol', writes = 0, server, chrome, cdp;
const diagnostics = [];
const serve = (req, res) => {
  if (req.url === '/favicon.ico') { res.statusCode = 204; res.end(); return; }
  if (req.url === '/fixture-warmup') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><body>Owned Chrome warmup</body>'); return; }
  if (!req.url?.startsWith('/api/')) {
    const file = resolve(distribution, '.' + new URL(req.url, 'http://fixture.local').pathname);
    if (!file.startsWith(distribution + sep) || !existsSync(file)) { res.statusCode = 404; res.end(); return; }
    res.setHeader('content-type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' })[extname(file)] ?? 'application/octet-stream');
    res.end(readFileSync(file)); return;
  }
  res.setHeader('content-type', 'application/json');
  if (req.method !== 'GET') { writes++; res.statusCode = 405; res.end('{}'); return; }
  const value = req.url === '/api/desktop-peers/qoder-cn-desktop' ? { supported: true, configured: true, connected: false, state: 'unavailable', version: '0.6.9', account: 'fixture-qoder', problem }
    : req.url === '/api/workbuddy' ? { supported: true, configured: true, connected: true, auth: 'ready', account: { id: 'fixture-workbuddy' } }
    : req.url === '/api/workbuddy/desktop' ? { supported: true, configured: true, connected: true, account: 'fixture-workbuddy', control: { connected: false, problem } } : { servers: [] };
  res.end(JSON.stringify(value));
};
try {
  await build({ configFile: false, root, cacheDir: join(temporary, 'vite'), define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version) },
    resolve: { alias: { '@': join(root, 'src') } }, plugins: [react(), tailwindcss()],
    build: { outDir: distribution, reportCompressedSize: false, rollupOptions: { input: join(root, 'docs/requirements/shared/rel020-desktop-app-connections-and-checkin/prototype/wb-qoder-upgrade-20261215/preview.html') } } });
  server = createServer(serve); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const executablePath = [join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'), join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe')].find(existsSync);
  assert(executablePath, 'An installed Chromium browser is required.');
  chrome = await launchChrome({ executablePath, userDataDir: join(temporary, 'profile'), mode: 'headless', host: 'desktop', sandbox: true, registry: null });
  cdp = new CdpConnection(chrome.transport, { defaultTimeoutMs: 15000 });
  const { targetId } = await cdp.root.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.root.send('Target.attachToTarget', { targetId, flatten: true });
  const page = cdp.session(sessionId); await page.send('Page.enable'); await page.send('Log.enable');
  page.on('Log.entryAdded', value => { if (value.entry?.level === 'error') diagnostics.push(value.entry); });
  await page.send('Page.navigate', { url: `${origin}/fixture-warmup` });
  const warmupDeadline = Date.now() + 15000;
  for (;;) {
    const value = await page.send('Runtime.evaluate', { expression: 'document.body?.textContent', returnByValue: true }, { pageWorld: true });
    if (value.result?.value === 'Owned Chrome warmup') break;
    assert(Date.now() < warmupDeadline, 'Fresh Chrome did not finish its owned first navigation.'); await delay(100);
  }
  await page.send('Page.navigate', { url: 'about:blank' });
  const cases = [];
  for (const app of ['workbuddy-desktop', 'qoder-cn-desktop']) for (const language of ['en', 'zh']) for (const width of [1280, 430]) for (const issue of ['protocol', 'restart']) {
    problem = issue;
    await page.send('Emulation.setDeviceMetricsOverride', { width, height: 1100, deviceScaleFactor: 1, mobile: false });
    const navigation = await page.send('Page.navigate', { url: `${origin}/docs/requirements/shared/rel020-desktop-app-connections-and-checkin/prototype/wb-qoder-upgrade-20261215/preview.html?app=${app}&lang=${language}&issue=${issue}` });
    assert(!navigation.errorText, navigation.errorText);
    const selector = app === 'workbuddy-desktop' ? '[data-workbuddy-control-status]' : '[data-connection-tone]';
    const deadline = Date.now() + 45000; let measured;
    for (;;) {
      const value = await page.send('Runtime.evaluate', { expression: `JSON.stringify({text:document.querySelector(${JSON.stringify(selector)})?.textContent??'',width:innerWidth,scrollWidth:document.documentElement.scrollWidth,body:document.body.innerText,errors:window.fixtureErrors??[]})`, returnByValue: true }, { pageWorld: true });
      if (value.result?.value) measured = JSON.parse(value.result.value);
      if (measured && (language === 'en' ? /adapter|Save your work/.test(measured.text) : /连接适配|保存工作/.test(measured.text))) break;
      assert(!measured?.errors?.length, JSON.stringify(measured.errors)); assert(!diagnostics.length, JSON.stringify(diagnostics));
      assert(Date.now() < deadline, `UI did not reach ${app}/${language}/${width}/${issue}: ${JSON.stringify(measured)}`); await delay(100);
    }
    assert(measured.scrollWidth <= measured.width, 'Connection status must fit a narrow window.');
    if (app === 'workbuddy-desktop') assert(measured.body.includes('fixture-workbuddy'), 'History and check-in accounts remain visible.');
    const screenshot = `${app}-${language}-${width}-${issue}.png`, shot = await page.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(output, screenshot), Buffer.from(shot.data, 'base64'));
    cases.push({ app, language, width, issue, screenshot, ...measured });
  }
  assert.equal(writes, 0);
  writeFileSync(join(output, 'result.json'), JSON.stringify({ status: 'passed', cases, writes, providerRequests: 0, liveAppUsed: false, browser: chrome.version.product }, null, 2) + '\n');
  console.log(JSON.stringify({ status: 'passed', cases: cases.length, writes, output }));
} catch (error) { writeFileSync(join(output, 'failure.json'), JSON.stringify({ error: String(error), diagnostics }, null, 2) + '\n'); throw error; }
finally { cdp?.close(); await chrome?.close(3000); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } assert(temporary.startsWith(scratch + sep)); rmSync(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
