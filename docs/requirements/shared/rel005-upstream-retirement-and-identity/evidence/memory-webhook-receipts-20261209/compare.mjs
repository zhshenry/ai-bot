import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "file:///C:/Myself/vibe_coding/onosan_workbench/node_modules/playwright/index.mjs";
import { ensureUiBrowser } from "../../../scripts/testing/control-ai-bot-ui.ts";

const root = resolve(".aibot-scratch/verify-evidence/memory-webhook-receipts-20261209");
const designs = resolve("docs/requirements/shared/rel005-upstream-retirement-and-identity/design/shared-memory-and-webhook-receipts-20261209");
const tools = await ensureUiBrowser(process.env);
const browser = await chromium.launch({ headless: true, executablePath: tools.chrome ?? undefined });
const dataUrl = path => `data:image/png;base64,${readFileSync(path).toString("base64")}`;
const pairs = [
  ["memory-default", "shared-memory-receipt.png", "memory-default-zh-card.png", 40, 268, 686, 342],
  ["memory-expanded", "shared-memory-receipt.png", "memory-details-zh-card.png", 764, 268, 686, 590],
  ["webhook-default", "webhook-change-receipt.png", "webhook-default-zh-card.png", 40, 268, 686, 332],
  ["webhook-expanded", "webhook-change-receipt.png", "webhook-details-zh-card.png", 764, 268, 686, 630],
];
try {
  for (const [name, design, actual, x, y, width, height] of pairs) {
    const scale = 560 / width;
    const image = readFileSync(join(root, actual));
    const actualHeight = image.readUInt32BE(20), sourceHeight = Math.ceil(height * scale);
    const page = await browser.newPage({ viewport: { width: 1184, height: Math.max(actualHeight, sourceHeight) + 100 }, deviceScaleFactor: 1 });
    await page.setContent(`<style>body{margin:24px;background:#fafafa;font:14px system-ui;color:#555}.pair{display:grid;grid-template-columns:560px 560px;gap:24px}.label{margin:0 0 16px}.crop{position:relative;overflow:hidden;width:560px;height:${sourceHeight}px}.crop img{position:absolute;width:${1487 * scale}px;left:${-x * scale}px;top:${-y * scale}px}.actual{display:block;width:560px}</style><div class="pair"><section><p class="label">设计稿 · 按卡片宽度归一化</p><div class="crop"><img src="${dataUrl(join(designs, design))}"></div></section><section><p class="label">真实组件 · 560 CSS px</p><img class="actual" src="${dataUrl(join(root, actual))}"></section></div>`);
    await page.locator(".actual").waitFor();await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())));
    await page.screenshot({ path: join(root, `comparison-${name}.png`) });await page.close();
  }
} finally { await browser.close(); }
