import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchVerificationServer } from "../../../../../../scripts/control-ai-bot.ts";
import { fixtureApi, mountPreview, parkUntilSignal } from "../../../../../../scripts/testing/preview-fixture.ts";

const output = join(process.cwd(), ".aibot-scratch/verify-evidence/pasted-text-composer-20261215");
mkdirSync(output, { recursive: true });
let fixture, preview;
try {
  fixture = await launchVerificationServer();
  const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
  const { bot } = await api("POST", "/api/bots", { name: "CODEX监管员", color: "red" });
  preview = await mountPreview(fixture, {
    entry: "/docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/pasted-text-composer-20261215/preview.tsx",
    route: "/__pasted-text-composer.html", title: "文本附件内嵌隔离预览", logLevel: "error", proxyHeaders: { origin: fixture.info.url },
    extraRoutes: [
      { path: "/__pasted-text-fixture.json", method: "GET", handler: (_req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ botId: bot.id })); } },
      { path: "/favicon.ico", method: "GET", handler: (_req, res) => { res.setHeader("content-type", "image/svg+xml"); res.end(readFileSync("public/app-icon.svg")); } },
    ],
  });
  const info = { url: preview.previewUrl, backend: fixture.info.url, botId: bot.id, pid: process.pid, backendPid: fixture.info.pid, dataDir: fixture.info.dataDir };
  writeFileSync(join(output, "preview.json"), JSON.stringify(info, null, 2) + "\n"); console.log(JSON.stringify(info));
  await parkUntilSignal();
} finally { try { await preview?.close(); } finally { await fixture?.close(); } }
