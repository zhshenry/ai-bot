import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchVerificationServer } from "../../../../../../scripts/control-ai-bot.ts";
import { mountPreview, REPO_ROOT } from "../../../../../../scripts/testing/preview-fixture.ts";

const output = join(REPO_ROOT, ".aibot-scratch/verify-evidence/rel019-outbound-segmented-20261215");
mkdirSync(output, { recursive: true });
const fixture = await launchVerificationServer();
const response = await fetch(`${fixture.info.url}/api/bots`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: fixture.info.url },
  body: JSON.stringify({ name: "WB打卡鸡", settings: { color: "orange", approvalMode: "full" } }),
});
if (response.status !== 201) {
  await fixture.close();
  throw new Error(`Fixture bot creation failed: ${response.status}`);
}
const { bot } = await response.json() as { bot: { id: string; outbound: unknown } };
let preview;
try {
  preview = await mountPreview(fixture, {
    entry: "/dev/previews/bot-overview.tsx",
    route: "/__rel019-outbound.html",
    title: "REL019 发送权限隔离预览",
  });
} catch (error) {
  await fixture.close();
  throw error;
}
const info = { ...fixture.info, previewUrl: preview.previewUrl, botId: bot.id, outbound: bot.outbound };
writeFileSync(join(output, "preview.json"), JSON.stringify(info, null, 2));
process.stdout.write(`${JSON.stringify(info, null, 2)}\n`);
await new Promise<void>((resolve) => {
  const close = () => { void preview.close().finally(() => fixture.close()).finally(resolve); };
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
});
