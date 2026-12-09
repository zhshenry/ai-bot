import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launchVerificationServer, runControlAiBot } from "../../../scripts/control-ai-bot.ts";
import { mountPreview } from "../../../scripts/testing/preview-fixture.ts";
import { ensureUiBrowser, sessionEnv } from "../../../scripts/testing/control-ai-bot-ui.ts";
import { chromium } from "file:///C:/Myself/vibe_coding/onosan_workbench/node_modules/playwright/index.mjs";

const out = resolve(".aibot-scratch/verify-evidence/memory-webhook-receipts-20261209-final");
mkdirSync(out, { recursive: true });
const checks = [], toolEvidence = [], consoleMessages = [], pageErrors = [];
const record = (check, result) => { checks.push({ check, result });console.log(JSON.stringify({ check, result })); };
const poll = async (read, accept, label) => {
  const until = Date.now() + 20_000;
  let value;
  while (Date.now() < until) { value = await read();if (accept(value)) return value;await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error(`${label}: ${JSON.stringify(value)}`);
};
let fixture, preview, context, page;
try {
  fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true });
  writeFileSync(join(out, "fixture.json"), JSON.stringify(fixture.info, null, 2));
  const url = fixture.info.url;
  const api = async (method, path, body) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();assert.ok(response.ok, `${path}: ${JSON.stringify(data)}`);return data;
  };
  const cli = (...args) => runControlAiBot([...args, "--url", url]);
  const memoryBot = (await cli("new-bot", "--name", "AI Bot")).bot;
  const webhookBot = (await cli("new-bot", "--name", "WB打卡鸡")).bot;
  await api("PATCH", `/api/bots/${memoryBot.id}`, { color: "blue" });await api("PATCH", `/api/bots/${webhookBot.id}`, { color: "blue" });
  const planPath = join(fixture.info.dataDir, "room-plan.json");
  const messages = async bot => (await api("GET", `/api/threads/${bot.activeTaskId}/messages?limit=200`)).messages;
  const turn = async (bot, text, steps, choose) => {
    writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps, reply: "隔离测试操作已完成，只涉及测试数据。" } }));
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
    const status = await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30");
    if (status.status !== "settled") writeFileSync(join(out, "failed-turn.json"), JSON.stringify({ status, messages: await messages(bot) }, null, 2));
    assert.equal(status.status, "settled");
    assert.ok(existsSync(`${planPath}.evidence.jsonl`));
    const observed = JSON.parse(readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").at(-1));
    for (const step of steps) {
      const entry = observed.evidence.find(entry => entry.step?.tool === step.tool);
      assert.equal(entry?.event?.ok, true, `SDK tool failed: ${step.tool}`);
      toolEvidence.push(entry);
    }
    const message = (await messages(bot)).findLast(choose);assert.ok(message?.card?.autoApplied);return message;
  };
  const memoryText = "汇报项目进度时，先给结论，再列最多五条依据。";
  const memory = await turn(memoryBot, "Remember this decision in account shared memory for all Bots: conclusion first, then at most five facts. Use fixture data only.",
    [{ tool: "propose_team_memory", arguments: { kind: "decision", name: "项目汇报方式", detail: memoryText } }], message => Boolean(message.card?.teamMemoryRequest));
  const hook = (await api("POST", "/api/webhooks", { botId: webhookBot.id, name: "订单通知", prompt: "只读取隔离测试订单，不访问外部服务。", runOn: "maus", eventTypes: ["order.created"] })).webhook;
  const manage = async (action, changes) => turn(webhookBot, `For the fixture order trigger, ${action}${changes ? " its event types" : " it"}; no external requests.`,
    [{ tool: "list_triggers", arguments: {} }, { tool: action === "delete" ? "delete_trigger" : "trigger", arguments: { ...(action === "delete" ? {} : { action }), trigger_id: hook.id, ...changes } }], message => message.card?.webhookRequest?.operation.action === action);
  const update = await manage("update", { webhook_event_types: ["order.created", "order.paid"] });
  const currentHook = async () => (await api("GET", "/api/webhooks")).webhooks.find(item => item.id === hook.id);
  assert.deepEqual((await currentHook()).eventTypes, ["order.created", "order.paid"]);
  assert.ok((await api("GET", "/api/account-memory")).entries.some(entry => entry.id === memory.card.teamMemoryRequest.entryId && entry.detail === memoryText));
  record("real-fixture-records", { memoryRequest: memory.card.requestId, webhookRequest: update.card.requestId, hookId: hook.id });

  preview = await mountPreview({ info: { url } }, { entry: "/scripts/testing/threads-preview.tsx", route: "/__memory-webhook-receipts.html", title: "Isolated memory and webhook receipts", logLevel: "warn" });
  const tools = await ensureUiBrowser(process.env);
  const env = sessionEnv({ url, previewUrl: preview.previewUrl, session: `aibot-receipts-${fixture.info.port}`, binary: tools.binary, home: fixture.info.dataDir, botId: memoryBot.id, logPath: fixture.info.logPath, chrome: tools.chrome });
  context = await chromium.launchPersistentContext(join(fixture.info.dataDir, "playwright-profile"), { headless: true, executablePath: tools.chrome ?? undefined, env });
  context.setDefaultTimeout(10_000);
  page = context.pages()[0] ?? await context.newPage();
  page.on("console", message => { if (["error", "warning"].includes(message.type())) consoleMessages.push({ type: message.type(), text: message.text(), url: message.location().url }); });
  page.on("pageerror", error => pageErrors.push(error.message));
  let selectedBot = memoryBot, kind = "memory";
  const receipt = () => page.locator(`[data-change-receipt="${kind}"]`).last();
  const text = async () => await receipt().count() ? receipt().innerText() : "";
  const openBot = async bot => {
    selectedBot = bot;await page.locator(`[data-sidebar-bot-row="${bot.id}"]`).waitFor({ timeout: 20_000 });
    await page.evaluate(id => document.querySelector(`[data-sidebar-bot-row="${id}"]`)?.click(), bot.id);
  };
  const show = async () => {
    await receipt().evaluate(element => element.scrollIntoView({ block: "center" }));
    const shown = () => receipt().evaluate(element => { const r = element.getBoundingClientRect();return document.elementFromPoint(r.left + 20, r.top + 20)?.closest('[data-change-receipt]') === element; });
    if (!await shown()) await openBot(selectedBot);
    await receipt().evaluate(element => element.scrollIntoView({ block: "center" }));await poll(shown, Boolean, "Receipt unobstructed");
  };
  const settings = async (language, skin) => page.evaluate(async ({ language, skin }) => {
    const resources = performance.getEntriesByType("resource").map(entry => entry.name);
    (await import(resources.findLast(name => name.includes('/src/lib/language-preference.ts')))).setLanguageChoice(language);
    (await import(resources.findLast(name => name.includes('/src/lib/skins.ts')))).applySkinChoice(skin);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, { language, skin });
  const shot = async name => { await show();await page.screenshot({ path: join(out, name + ".png") });await receipt().screenshot({ path: join(out, name + "-card.png") }); };
  const click = name => receipt().getByRole("button", { name, exact: true }).click();
  const closeDetails = async () => {
    const region = receipt().getByRole("region");await region.focus();await page.keyboard.press("Escape");
    assert.equal(await region.count(), 0);assert.equal(await receipt().getByRole("button", { name: "详情", exact: true }).evaluate(element => element === document.activeElement), true);
    await receipt().getByRole("heading").click();
  };
  const geometry = () => receipt().evaluate(element => { const r = element.getBoundingClientRect(),s = getComputedStyle(element);return { left: r.left, right: r.right, width: r.width, radius: s.borderRadius, padding: s.padding, viewport: innerWidth, overflow: document.documentElement.scrollWidth - innerWidth }; });
  await page.setViewportSize({ width: 1280, height: 900 });await page.goto(preview.previewUrl, { waitUntil: "commit" });await openBot(memoryBot);
  await poll(text, text => text.includes("Saved to account shared memory"), "Memory receipt");
  record("identity", await page.evaluate(() => ({ url: location.href, title: document.title, meaningful: document.body.innerText.length > 100, overlay: Boolean(document.querySelector('vite-error-overlay')) })));
  await settings("zh", "daylight");await poll(text, text => text.includes("本账号所有 Bot 可使用"), "Memory scope");await show();
  const desktop = await geometry();assert.equal(desktop.width, 560);assert.equal(desktop.radius, "26px");assert.equal(desktop.padding, "16px");record("memory-desktop", desktop);await shot("memory-default-zh");
  await click("详情");const memoryDetails = await receipt().getByRole("region").innerText();assert.ok(!memoryDetails.includes("修改前"));assert.ok(memoryDetails.includes("AI Bot · 本次对话"));
  await receipt().locator("summary").click();assert.equal(await receipt().locator("pre").textContent(), memory.card.subtitle);await receipt().locator("summary").click();await shot("memory-details-zh");await closeDetails();record("memory-history-and-focus", true);
  await page.setViewportSize({ width: 390, height: 844 });await show();const narrow = await geometry();assert.ok(narrow.left >= 0 && narrow.right <= narrow.viewport && narrow.overflow <= 1);record("memory-narrow", narrow);await shot("memory-narrow-zh");
  await settings("en", "midnight");await shot("memory-narrow-en-dark");await page.setViewportSize({ width: 1280, height: 900 });await shot("memory-en-dark");await settings("zh", "daylight");
  await click("撤销");await poll(text, text => text.includes("已撤销本次共享记忆写入"), "Memory undone");
  assert.ok(!(await api("GET", "/api/account-memory")).entries.some(entry => entry.id === memory.card.teamMemoryRequest.entryId));assert.equal(await receipt().getByRole("button", { name: "撤销", exact: true }).count(), 0);record("real-memory-undo", true);await shot("memory-undone");

  kind = "webhook";await openBot(webhookBot);await poll(text, text => text.includes("接收事件：新增 order.paid"), "Webhook summary");await show();record("webhook-desktop", await geometry());await shot("webhook-default-zh");
  await click("详情");const field = receipt().locator('[data-receipt-field="eventTypes"]');assert.ok((await field.innerText()).includes("order.created"));assert.equal(await field.locator("mark").innerText(), "order.paid");
  await receipt().locator("summary").click();assert.equal(await receipt().locator("pre").textContent(), update.card.subtitle);await receipt().locator("summary").click();await shot("webhook-details-zh");await closeDetails();
  await page.setViewportSize({ width: 390, height: 844 });await show();const hookNarrow = await geometry();assert.ok(hookNarrow.left >= 0 && hookNarrow.right <= hookNarrow.viewport && hookNarrow.overflow <= 1);record("webhook-narrow", hookNarrow);await shot("webhook-narrow-zh");
  await settings("en", "midnight");await shot("webhook-narrow-en-dark");await page.setViewportSize({ width: 1280, height: 900 });await shot("webhook-en-dark");await settings("zh", "daylight");
  await click("撤销");await poll(text, text => text.includes("已撤销本次任务变更"), "Webhook update undone");assert.deepEqual((await currentHook()).eventTypes, ["order.created"]);record("real-webhook-update-undo", true);await shot("webhook-update-undone");
  for (const [action, expectedTitle, enabledBefore] of [["pause", "已暂停外部触发任务", true], ["resume", "已恢复外部触发任务", false], ["delete", "已删除外部触发任务", false]]) {
    if (action === "resume") await api("PATCH", `/api/webhooks/${hook.id}`, { enabled: false });
    const message = await manage(action);await poll(text, text => text.includes(expectedTitle), `Webhook ${action}`);
    const changed = await currentHook();assert.equal(action === "delete" ? !changed : changed.enabled === (action === "resume"), true);
    await show();await click("撤销");await poll(text, text => text.includes("已撤销本次任务变更"), `${action} undo`);assert.equal((await currentHook()).enabled, enabledBefore);
    record(`real-webhook-${action}-undo`, { requestId: message.card.requestId, restoredEnabled: enabledBefore });
  }

  const conflict = await manage("update", { webhook_event_types: ["order.created", "order.paid"] });await poll(text, text => text.includes("接收事件：新增 order.paid"), "Conflict receipt");
  await api("PATCH", `/api/webhooks/${hook.id}`, { name: "订单通知（后续修改）" });await show();await click("撤销");await receipt().getByRole("alert").waitFor();
  const conflictText = await receipt().getByRole("alert").innerText();assert.equal(await page.getByRole("alert").filter({ hasText: conflictText }).count(), 1);assert.equal((await currentHook()).name, "订单通知（后续修改）");
  assert.ok(!(await text()).includes("订单通知（后续修改）"));record("real-webhook-conflict-inline", { requestId: conflict.card.requestId, text: conflictText, originalSnapshotRetained: true });await shot("webhook-real-conflict");

  kind = "memory";const longBody = "这是隔离验证的共享记忆，只用于检查长内容的完整读取、换行和滚动。".repeat(16);
  const longMemory = await turn(memoryBot, "Explicitly save this long fixture decision to account shared memory for all Bots; no personal data.",
    [{ tool: "propose_team_memory", arguments: { kind: "decision", name: "项目汇报方式与记录".repeat(10), detail: longBody } }], message => Boolean(message.card?.teamMemoryRequest));
  await openBot(memoryBot);await poll(text, text => text.includes("这是隔离验证"), "Long memory receipt");await page.setViewportSize({ width: 390, height: 844 });await show();await click("详情");
  assert.ok((await receipt().getByRole("region").innerText()).includes(longBody));assert.ok((await geometry()).overflow <= 1);record("long-memory-readable", { characters: longBody.length, originalRequest: longMemory.card.requestId });await shot("memory-long-narrow");
  const entry = (await api("GET", "/api/account-memory")).entries.find(entry => entry.id === longMemory.card.teamMemoryRequest.entryId);assert.ok(entry);
  await api("PATCH", `/api/account-memory/${entry.id}`, { detail: "后续合法修改，不覆盖回执原文。", expectedRevision: entry.revision });await click("撤销");await receipt().getByRole("alert").waitFor();
  assert.ok((await receipt().getByRole("region").innerText()).includes(longBody));assert.equal((await api("GET", "/api/account-memory")).entries.find(candidate => candidate.id === entry.id)?.detail, "后续合法修改，不覆盖回执原文。");
  record("real-memory-conflict-inline", { text: await receipt().getByRole("alert").innerText(), originalSnapshotRetained: true });await shot("memory-real-conflict");
  assert.ok(!JSON.stringify(toolEvidence).includes("whsec_"));writeFileSync(join(out, "sdk-tool-evidence.json"), JSON.stringify(toolEvidence, null, 2));
  assert.equal(pageErrors.length, 0);assert.equal(consoleMessages.filter(message => message.type === "error" && !(message.url.includes('/undo') && /409/.test(message.text)) && !(message.url.endsWith('/favicon.ico') && /404/.test(message.text))).length, 0);
  record("console", { messages: consoleMessages, pageErrors });writeFileSync(join(out, "ui-checks.json"), JSON.stringify({ passed: true, browser: "Browser plugin absent; installed local Playwright with isolated Chrome profile", checks }, null, 2));
} catch (error) {
  writeFileSync(join(out, "ui-failure.json"), JSON.stringify({ error: String(error), checks, consoleMessages, pageErrors }, null, 2));throw error;
} finally {
  if (context) await context.close();
  if (preview) await preview.close();
  if (fixture) await fixture.close();
}
