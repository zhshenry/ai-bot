import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchVerificationServer } from "../../../../../../scripts/control-ai-bot.ts";
import { fixtureApi, mountPreview, parkUntilSignal } from "../../../../../../scripts/testing/preview-fixture.ts";

const output = join(process.cwd(), ".aibot-scratch/verify-evidence/memory-scope-tabs-20261215");
mkdirSync(output, { recursive: true });
let fixture, preview;
try {
  fixture = await launchVerificationServer();
  const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
  const { bot } = await api("POST", "/api/bots", { name: "WB打卡鸡", title: "WorkBuddy 打卡看守", color: "orange" });
  const privateText = Array.from({ length: 35 }, (_, index) => `- ${index + 1}. 本 Bot 的工作资料 · Private project notes.`).join("\n");
  await api("PUT", `/api/bots/${bot.id}/memory/file`, { path: "MEMORY.md", text: privateText });
  await api("POST", "/api/account-memory", { kind: "decision", name: "Color standard", detail: "Blue", key: "fixture/color" });
  for (let index = 0; index < 16; index++) await api("POST", "/api/account-memory", { kind: "term", name: `Shared note ${index + 1}`, detail: "明确共享的项目术语 · Explicitly shared reference.", key: `fixture/item-${index}` });
  preview = await mountPreview(fixture, {
    entry: "/docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/memory-header-20261215/preview.tsx",
    route: "/__memory-scope-tabs.html", title: "记忆范围页签隔离验证", logLevel: "error", proxyHeaders: { origin: fixture.info.url },
    extraRoutes: [
      { path: "/__memory-header-fixture.json", method: "GET", handler: (_req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ botId: bot.id })); } },
      { path: "/favicon.ico", method: "GET", handler: (_req, res) => { res.setHeader("content-type", "image/svg+xml"); res.end(readFileSync("public/app-icon.svg")); } },
    ],
  });
  const info = { url: preview.previewUrl, backend: fixture.info.url, botId: bot.id, privateText, pid: process.pid, backendPid: fixture.info.pid, dataDir: fixture.info.dataDir, logPath: fixture.info.logPath };
  writeFileSync(join(output, "preview.json"), JSON.stringify(info, null, 2) + "\n");
  console.log(JSON.stringify({ url: info.url, backend: info.backend, botId: info.botId, pid: info.pid, backendPid: info.backendPid }));
  await parkUntilSignal();
} finally {
  try { await preview?.close(); }
  finally { await fixture?.close(); }
}
