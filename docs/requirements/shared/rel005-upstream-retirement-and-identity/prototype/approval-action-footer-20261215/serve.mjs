import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchVerificationServer } from "../../../../../../scripts/control-ai-bot.ts";
import { mountPreview, parkUntilSignal } from "../../../../../../scripts/testing/preview-fixture.ts";

const output = join(process.cwd(), ".aibot-scratch/verify-evidence/approval-action-footer-20261215");
mkdirSync(output, { recursive: true });
let fixture, preview;
try {
  fixture = await launchVerificationServer();
  preview = await mountPreview(fixture, {
    entry: "/docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/approval-action-footer-20261215/preview.tsx",
    route: "/__approval-action-footer.html", title: "授权卡操作栏隔离验证", logLevel: "error", proxyHeaders: { origin: fixture.info.url },
    extraRoutes: [{ path: "/favicon.ico", method: "GET", handler: (_req, res) => { res.setHeader("content-type", "image/svg+xml"); res.end(readFileSync("public/app-icon.svg")); } }],
  });
  const info = { url: preview.previewUrl, backend: fixture.info.url, pid: process.pid, backendPid: fixture.info.pid, dataDir: fixture.info.dataDir };
  writeFileSync(join(output, "preview.json"), JSON.stringify(info, null, 2) + "\n"); console.log(JSON.stringify(info));
  await parkUntilSignal();
} finally { try { await preview?.close(); } finally { await fixture?.close(); } }
