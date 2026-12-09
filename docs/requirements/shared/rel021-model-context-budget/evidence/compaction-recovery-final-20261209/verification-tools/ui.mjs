import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launchVerificationServer, runControlAiBot } from "../../../scripts/control-ai-bot.ts";
import { mountPreview } from "../../../scripts/testing/preview-fixture.ts";
import { ensureUiBrowser, sessionEnv } from "../../../scripts/testing/control-ai-bot-ui.ts";
import { chromium } from "file:///C:/Myself/vibe_coding/onosan_workbench/node_modules/playwright/index.mjs";

const out = resolve(".aibot-scratch/verify-evidence/pi-compaction-recovery-20261209/ui-after");mkdirSync(out, { recursive: true });
let release, fixture, preview, context, page, calls = 0;
const hold = new Promise(resolve => { release = resolve; }), errors = [], warnings = [], checks = [];
try {
  fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true,
    generateText: async prompt => {
      if (!prompt.includes("Return only JSON with these six array fields")) return "Fixture helper";
      calls++;if (calls === 3) await hold;
      const entries = prompt.split("\n").filter(line => line.startsWith('{"id":')).map(line => JSON.parse(line));
      const ids = [...new Set(entries.flatMap(entry => { try { return JSON.parse(entry.text).goals.flatMap(fact => fact.sources); } catch { return [entry.id]; } }))];
      return JSON.stringify({ goals: [{ text: "Preserve the original fixture task", sources: ids }], constraints: [], decisions: [], completed: [], pending: [], evidence: [] });
    },
  });
  const cli = (...args) => runControlAiBot([...args, "--url", fixture.info.url]);
  const bot = (await cli("new-bot", "--name", "上下文恢复验证")).bot;
  writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { reply: "Isolated task completed after context recovery." } }));
  await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Warm up only this isolated test conversation.");
  assert.equal((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status, "settled");
  const session = createHash("sha256").update(JSON.stringify(["pi-agent", bot.id, bot.activeTaskId])).digest("hex");
  const file = join(fixture.info.dataDir, "pi-agent-sessions", `${session}.json`), original = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify([...Array.from({ length: 8 }, (_, index) => ({ role: "user", content: `Synthetic old observation ${index}: ` + "Historical fixture data. ".repeat(2_200), timestamp: Date.now() - 1_000_000 + index })), ...original]));
  preview = await mountPreview({ info: { url: fixture.info.url } }, { entry: "/scripts/testing/threads-preview.tsx", route: "/__compaction-recovery.html", title: "Isolated compaction recovery", logLevel: "warn" });
  const tools = await ensureUiBrowser(process.env);
  context = await chromium.launchPersistentContext(join(fixture.info.dataDir, "ui-profile"), { headless: true, executablePath: tools.chrome ?? undefined,
    env: sessionEnv({ url: fixture.info.url, previewUrl: preview.previewUrl, session: `compaction-${fixture.info.port}`, binary: tools.binary, home: fixture.info.dataDir, botId: bot.id, logPath: fixture.info.logPath, chrome: tools.chrome }) });
  page = context.pages()[0] ?? await context.newPage();page.on("pageerror", error => errors.push(error.message));page.on("console", event => { if (event.type() === "error") warnings.push({ text: event.text(), url: event.location().url }); });
  await page.setViewportSize({ width: 1280, height: 900 });await page.goto(preview.previewUrl, { waitUntil: "networkidle" });
  await page.locator(`[data-sidebar-bot-row="${bot.id}"]`).click();
  const settings = async (language, skin) => page.evaluate(async ({ language, skin }) => {
    const entries = performance.getEntriesByType("resource").map(entry => entry.name);
    (await import(entries.findLast(name => name.includes("/src/lib/language-preference.ts")))).setLanguageChoice(language);
    (await import(entries.findLast(name => name.includes("/src/lib/skins.ts")))).applySkinChoice(skin);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, { language, skin });
  await settings("zh", "daylight");
  await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Continue only this isolated task and preserve the existing history.");
  await page.getByText("正在整理上下文…已完成 2/8 段", { exact: true }).last().waitFor({ timeout: 20_000 });
  await page.screenshot({ path: join(out, "progress-wide-zh.png") });
  for (const [language, skin, width, name, phrase] of [["zh", "daylight", 390, "progress-narrow-zh", "正在整理上下文…已完成 2/8 段"], ["en", "midnight", 390, "progress-narrow-en", "Summarizing earlier messages… 2/8 parts"]]) {
    await page.setViewportSize({ width, height: 844 });await settings(language, skin);const status = page.getByText(phrase, { exact: true }).last();await status.waitFor();await status.scrollIntoViewIfNeeded();
    assert.equal(await status.evaluate(element => { const r = element.getBoundingClientRect();return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; }), true);
    assert.equal(await page.locator("[data-first-reply-rescue]").count(), 0);
    const geometry = await page.evaluate(() => ({ width: innerWidth, overflow: document.documentElement.scrollWidth - innerWidth, overlay: Boolean(document.querySelector("vite-error-overlay")) }));
    assert.ok(geometry.overflow <= 1);assert.equal(geometry.overlay, false);checks.push({ name, ...geometry });await page.screenshot({ path: join(out, name + ".png") });
  }
  release();assert.equal((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status, "settled");
  await page.getByText("Isolated task completed after context recovery.", { exact: true }).last().waitFor();
  assert.equal(await page.getByText("Summarizing earlier messages… 2/8 parts", { exact: true }).count(), 0);
  assert.equal(errors.length, 0);assert.equal(warnings.filter(item => !item.url.endsWith("/favicon.ico")).length, 0);
  writeFileSync(join(out, "checks.json"), JSON.stringify({ passed: true, fixture: fixture.info.url, title: await page.title(), browser: "Installed Playwright fallback; no Browser plugin available", checks, calls, errors, warnings }, null, 2));
} finally { release();if (context) await context.close();if (preview) await preview.close();if (fixture) await fixture.close(); }
