import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchVerificationServer } from "../../../../../../scripts/control-ai-bot.ts";
import { mountPreview, parkUntilSignal } from "../../../../../../scripts/testing/preview-fixture.ts";

const output = join(process.cwd(), ".aibot-scratch/verify-evidence/receipt-executor-20261215");
mkdirSync(output, { recursive: true });
let fixture, preview;
try {
  fixture = await launchVerificationServer();
  preview = await mountPreview(fixture, {
    entry: "/docs/requirements/shared/rel009-bot-profile-and-collaboration-permissions/prototype/receipt-executor-20261215/preview.tsx",
    route: "/__receipt-executor.html", title: "回执执行者去重隔离验证", logLevel: "error", proxyHeaders: { origin: fixture.info.url },
    extraRoutes: [{ path: "/favicon.ico", method: "GET", handler: (_req, res) => { res.setHeader("content-type", "image/svg+xml"); res.end(readFileSync("public/app-icon.svg")); } }],
  });
  const info = { url: preview.previewUrl, backend: fixture.info.url, pid: process.pid, backendPid: fixture.info.pid, dataDir: fixture.info.dataDir };
  writeFileSync(join(output, "preview.json"), JSON.stringify(info, null, 2) + "\n"); console.log(JSON.stringify(info));
  await parkUntilSignal();
} finally { try { await preview?.close(); } finally { await fixture?.close(); } }
