import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchVerificationServer } from '../../../../../../scripts/control-ai-bot.ts';
import { startFakeWorkBuddy } from '../../../../../../server/testing/fake-workbuddy.ts';
const require = createRequire('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1205-35-0_26.1205.35.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const { chromium } = require('playwright');
const root = process.cwd(), output = join(root, '.aibot-scratch/verify-evidence/workbuddy-checkin-20261208/ui');
const pictures = 'C:/Users/henry/.codex/visualizations/2026/12/01/01a22f57-4fa3-7153-9780-3225f6801f23/workbuddy-checkin-20261208';
mkdirSync(output, { recursive: true }); mkdirSync(pictures, { recursive: true });
const report = { passed: false, cases: [], errors: [], responses: [], screenshots: [] };
let fixture, browser, page, provider;
const api = async (path, method='GET', body) => {
  const response = await fetch(fixture.info.url + path, { method, headers: { origin: fixture.info.url, 'content-type':'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  assert(response.ok, `${method} ${path} returned ${response.status}`); return response.json();
};
try {
  provider = await startFakeWorkBuddy();
  fixture = await launchVerificationServer({ AI_BOT_TEST_WORKBUDDY_ORIGIN: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true }, ['pi'], undefined, join(root, '.aibot-scratch/build/ui/workbuddy-checkin-20261208'));
  report.fixture = { url: fixture.info.url, pid: fixture.info.pid }; assert.equal((await api('/api/health')).pid, fixture.info.pid);
  await api('/api/bots', 'POST', { name: 'WorkBuddy UI Bot' });
  browser = await chromium.launch({ headless:true, executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const context = await browser.newContext({ viewport:{ width:1280, height:1000 } }); page = await context.newPage();
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('response', response => { if(response.status() >= 400) report.responses.push({ path:new URL(response.url()).pathname, status:response.status() }); });
  context.on('page', popup => { if(popup !== page) void popup.close(); });
  for(const language of ['zh','en']) for(const skin of ['daylight','midnight']) for(const width of [1280,430]) {
    provider.state.approved = false; await api('/api/config','PUT',{ language });
    const copy = JSON.parse(readFileSync(join(root,`src/locales/${language}.json`),'utf8'));
    await page.setViewportSize({ width:1280,height:1000 }); await page.goto(fixture.info.url);
    await page.evaluate(value => localStorage.setItem('aibot-skin',value),skin); await page.reload();
    await page.locator('[data-sidebar-nav=apps]').click(); await page.locator('[data-apps-filter=local-ai]').click();
    await page.setViewportSize({ width,height:width===430?900:1000 });
    const row = page.locator('[data-apps-list] [data-app-tile=workbuddy-desktop]'); await row.waitFor();
    const countBefore = Number.parseInt(await page.locator('[data-apps-filter=connected]').textContent(),10) || 0;
    assert((await row.textContent()).includes(copy['connectors.action.connect'])); await row.click();
    const detail = page.locator('[data-app-detail=desktop-app]'); await detail.waitFor();
    const connect = detail.getByRole('button',{ name:copy['connectors.action.connect'],exact:true }); await connect.waitFor(); await connect.click();
    await detail.getByRole('status').filter({ hasText:copy['workbuddy.waiting'] }).waitFor();
    provider.state.approved = true;
    await detail.getByText(copy['workbuddy.connected'].replace('{account}','Fixture WorkBuddy'),{ exact:false }).waitFor({ timeout:20_000 });
    await detail.locator('[data-app-bot-access=workbuddy]').waitFor();
    assert((await detail.textContent()).includes(copy['workbuddy.checkin.ready'])); assert((await detail.textContent()).includes(copy['desktopApps.pending']));
    assert(await detail.evaluate(node=>node.scrollWidth<=node.clientWidth)); assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const shot = join(pictures,`${language}-${skin}-${width}.png`); await page.screenshot({ path:shot }); report.screenshots.push(shot);
    await page.keyboard.press('Escape'); await row.waitFor(); assert((await row.textContent()).includes(copy['apps.connected']));
    assert((await page.locator('[data-apps-filter=connected]').textContent()).includes(copy['apps.connectedCount'].replace('{count}',String(countBefore+1))));
    await page.locator('[data-apps-filter=connected]').click(); await row.waitFor();
    assert.equal(await page.locator('[data-apps-list] [data-app-tile=trae-cn-desktop]:visible').count(),0);
    await row.click(); await detail.getByRole('button',{ name:copy['connectors.disconnect'],exact:true }).click();
    await detail.getByRole('button',{ name:copy['connectors.action.connect'],exact:true }).waitFor();
    assert.equal((await api('/api/workbuddy')).configured,false); assert.equal(provider.state.claims,0);
    report.cases.push({ language,skin,width,connectedCountBefore:countBefore,connectedCountAfter:countBefore+1,passed:true });
  }
  assert.deepEqual(report.errors,[]); assert.deepEqual(report.responses.filter(row=>!(row.status===410 && row.path==='/api/phones')),[]); report.passed=true;
} catch(error) { report.error=String(error); process.exitCode=1; if(page) await page.screenshot({ path:join(pictures,'failure.png') }).catch(()=>{}); console.error(error); }
finally { await browser?.close(); await fixture?.close(); await provider?.close(); writeFileSync(join(output,'result.json'),JSON.stringify(report,null,2)); console.log(JSON.stringify({ passed:report.passed,cases:report.cases.length,error:report.error })); }
