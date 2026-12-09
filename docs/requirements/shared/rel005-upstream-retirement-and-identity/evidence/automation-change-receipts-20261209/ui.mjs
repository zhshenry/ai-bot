import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launchVerificationServer, runControlAiBot } from "../../../scripts/control-ai-bot.ts";
import { mountPreview } from "../../../scripts/testing/preview-fixture.ts";
import { ensureUiBrowser, sessionEnv } from "../../../scripts/testing/control-ai-bot-ui.ts";
import { chromium } from "file:///C:/Myself/vibe_coding/onosan_workbench/node_modules/playwright/index.mjs";

const out = resolve(".aibot-scratch/verify-evidence/automation-change-receipt-20261208");
mkdirSync(out, { recursive: true });
const checks = [], consoleMessages = [], pageErrors = [];
const record = (check, result) => { checks.push({ check, result });console.log(JSON.stringify({ check, result })); };
const poll = async (read, accept, name) => {
  const until = Date.now() + 20_000;
  let value;
  while (Date.now() < until) { value = await read();if (accept(value)) return value;await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error(`${name}: ${JSON.stringify(value)}`);
};
let fixture, preview, context;
try {
  fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true });
  writeFileSync(join(out, "fixture.json"), JSON.stringify(fixture.info, null, 2));
  const url = fixture.info.url;
  const api = async (method, path, body) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();assert.ok(response.ok, `${path}: ${JSON.stringify(data)}`);return data;
  };
  const cli = (...args) => runControlAiBot([...args, "--url", url]);
  const bot = (await cli("new-bot", "--name", "WB打卡鸡")).bot;
  const turn = async (text, steps) => {
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps, reply: "测试任务已更新，结果只涉及隔离数据。" } }));
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
    assert.equal((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status, "settled");
  };
  await turn("Create a daily fixture schedule; no real accounts.", [{ tool: "create_trigger", arguments: { when: "schedule", name: "WorkBuddy 自动打卡", instructions: "只读取测试夹具的打卡记录。", schedule: { type: "daily", time: "10:00" } } }]);
  const routine = (await api("GET", "/api/routines")).routines.find(item => item.botId === bot.id);assert.ok(routine);
  await turn("Change that fixture schedule to 10:30 every day.", [{ tool: "list_triggers", arguments: {} }, { tool: "manage_trigger", arguments: { trigger_id: routine.id, action: "update", changes: { schedule: { type: "daily", time: "10:30" } } } }]);
  const current = async () => (await api("GET", "/api/routines")).routines.find(item => item.id === routine.id);
  assert.equal((await current()).schedule.time, "10:30");
  const messages = (await api("GET", `/api/threads/${bot.activeTaskId}/messages?limit=100`)).messages;
  const change = messages.findLast(item => item.card?.routineRequest?.operation.action === "update");
  assert.ok(change?.card?.autoApplied);record("real-update", { routineId: routine.id, requestId: change.card.requestId, schedule: (await current()).schedule });
  preview = await mountPreview({ info: { url } }, { entry: "/scripts/testing/threads-preview.tsx", route: "/__automation-change-receipt.html", title: "Isolated automation change receipt", logLevel: "warn" });
  const tools = await ensureUiBrowser(process.env);
  const env = sessionEnv({ url, previewUrl: preview.previewUrl, session: `aibot-change-${fixture.info.port}`, binary: tools.binary, home: fixture.info.dataDir, botId: bot.id, logPath: fixture.info.logPath, chrome: tools.chrome });
  context = await chromium.launchPersistentContext(join(fixture.info.dataDir, "playwright-profile"), { headless: true, executablePath: tools.chrome ?? undefined, env });
  context.setDefaultTimeout(10_000);
  const page = context.pages()[0] ?? await context.newPage();
  page.on("console", message => { if (["error", "warning"].includes(message.type())) consoleMessages.push({ type: message.type(), text: message.text(), url: message.location().url }); });
  page.on("pageerror", error => pageErrors.push(error.message));
  const selector = '[data-automation-change="update"]', card = page.locator(selector);
  const cardText = () => card.count().then(count => count ? card.innerText() : "");
  const show = async () => {
    await card.evaluate(element => element.scrollIntoView({ block: "center" }));
    const shown = () => card.evaluate(element => { const r = element.getBoundingClientRect();return document.elementFromPoint(r.left + 20, r.top + 20)?.closest('[data-automation-change]') === element; });
    if (!await shown()) await page.evaluate(id => document.querySelector(`[data-sidebar-bot-row="${id}"]`)?.click(), bot.id);
    await card.evaluate(element => element.scrollIntoView({ block: "center" }));
    await poll(shown, Boolean, "Receipt visible");
  };
  const settings = async (language, skin) => page.evaluate(async ({ language, skin }) => {
    const resources = performance.getEntriesByType("resource").map(entry => entry.name);
    (await import(resources.findLast(name => name.includes('/src/lib/language-preference.ts')))).setLanguageChoice(language);
    (await import(resources.findLast(name => name.includes('/src/lib/skins.ts')))).applySkinChoice(skin);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, { language, skin });
  const shot = async name => { await show();await page.screenshot({ path: join(out, name + ".png") }); };
  await page.setViewportSize({ width: 1280, height: 900 });await page.goto(preview.previewUrl, { waitUntil: "commit" });
  await page.locator(`[data-sidebar-bot-row="${bot.id}"]`).waitFor({ timeout: 20_000 });await page.locator(`[data-sidebar-bot-row="${bot.id}"]`).click();
  await poll(cardText, text => text.includes("Routine updated"), "Update receipt");
  record("identity", await page.evaluate(() => ({ url: location.href, title: document.title, meaningful: document.body.innerText.length > 100, overlay: Boolean(document.querySelector('vite-error-overlay')) })));
  await settings("zh", "daylight");await poll(cardText, text => text.includes("已更新例行任务"), "Chinese heading");await show();
  const geometry = await card.evaluate(element => { const r = element.getBoundingClientRect(),s = getComputedStyle(element);return { width: r.width, radius: s.borderRadius, padding: s.padding, text: element.innerText }; });
  assert.equal(geometry.width, 560);assert.equal(geometry.radius, "26px");assert.equal(geometry.padding, "16px");record("desktop-zh", geometry);
  await shot("change-receipt-zh");await card.screenshot({ path: join(out, "change-receipt-closeup-zh.png") });
  await card.getByRole("button", { name: "详情", exact: true }).click();assert.equal(await card.locator("pre").textContent(), change.card.subtitle);
  await shot("change-receipt-details");await card.locator("pre").focus();await page.keyboard.press("Escape");
  assert.equal(await card.locator("pre").count(), 0);assert.equal(await card.getByRole("button", { name: "详情", exact: true }).evaluate(element => document.activeElement === element), true);record("original-details-and-escape", true);
  await page.setViewportSize({ width: 390, height: 844 });await show();
  const narrow = await card.evaluate(element => { const r = element.getBoundingClientRect();return { left: r.left, right: r.right, width: r.width, viewport: innerWidth, overflow: document.documentElement.scrollWidth - innerWidth }; });
  assert.ok(narrow.left >= 0 && narrow.right <= narrow.viewport && narrow.overflow <= 1);record("narrow-zh", narrow);await shot("change-receipt-narrow-zh");
  await settings("en", "midnight");await poll(cardText, text => text.includes("Routine updated"), "English heading");await shot("change-receipt-narrow-en-dark");
  await page.setViewportSize({ width: 1280, height: 900 });await shot("change-receipt-en-dark");await settings("zh", "daylight");
  await page.route('**/api/threads/*/undo', route => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Fixture conflict", code: "changed-since" }) }));
  await card.getByRole("button", { name: "撤销", exact: true }).click();await card.getByRole("alert").waitFor();
  const refusal = await card.getByRole("alert").innerText();assert.ok(refusal.includes("无法在这里撤销"));assert.equal(await page.getByRole("alert").filter({ hasText: refusal }).count(), 1);
  record("inline-undo-error", { text: refusal, source: "Controlled 409 frontend response; not a server conflict-policy test" });await shot("change-receipt-inline-error");
  await page.unroute('**/api/threads/*/undo');await card.getByRole("button", { name: "撤销", exact: true }).click();
  await poll(cardText, text => text.includes("已撤销") && !text.includes("无法在这里撤销"), "Undo settled");
  assert.equal((await current()).schedule.time, "10:00");assert.equal(await card.getByRole("button", { name: "撤销", exact: true }).count(), 0);
  await card.getByRole("button", { name: "详情", exact: true }).click();assert.equal(await card.locator("pre").textContent(), change.card.subtitle);record("real-undo-restored-schedule", { time: (await current()).schedule.time, detailsRetained: true });await shot("change-receipt-undone");
  assert.equal(pageErrors.length, 0);
  assert.equal(consoleMessages.filter(message => message.type === "error" && !(message.url.includes('/undo') && /409/.test(message.text)) && !(message.url.endsWith('/favicon.ico') && /404/.test(message.text))).length, 0);
  record("console", { messages: consoleMessages, pageErrors });
  writeFileSync(join(out, "ui-checks.json"), JSON.stringify({ passed: true, browser: "Installed local Playwright library, isolated Chrome profile, real App and owned server fixture", checks }, null, 2));
} catch (error) {
  writeFileSync(join(out, "ui-failure.json"), JSON.stringify({ error: String(error), fixture: fixture?.info, checks, consoleMessages, pageErrors }, null, 2));throw error;
} finally {
  if (context) await context.close();
  if (preview) await preview.close();
  if (fixture) await fixture.close();
}
