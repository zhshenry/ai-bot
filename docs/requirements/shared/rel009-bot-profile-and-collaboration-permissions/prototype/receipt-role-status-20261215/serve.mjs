import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mountPreview, parkUntilSignal } from "../../../../../../scripts/testing/preview-fixture.ts";

const output = join(process.cwd(), ".aibot-scratch/verify-evidence/receipt-role-status-20261215");
mkdirSync(output, { recursive: true });
let preview;
try {
  preview = await mountPreview({ info: { url: "http://127.0.0.1:1" } }, {
    entry: "/docs/requirements/shared/rel009-bot-profile-and-collaboration-permissions/prototype/receipt-executor-20261215/preview.tsx",
    route: "/__receipt-role-status.html", title: "角色更新提示隔离验证", logLevel: "error",
    extraRoutes: [
      { path: /^\/api(?:\/|$)/, handler: (_req, res) => { res.statusCode = 404; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ error: "frontend fixture only" })); } },
      { path: "/favicon.ico", handler: (_req, res) => { res.setHeader("content-type", "image/svg+xml"); res.end(readFileSync("public/app-icon.svg")); } },
    ],
  });
  const info = { url: preview.previewUrl, pid: process.pid, kind: "frontend-fixture", backend: null, apiBlocked: true, userDataAccess: false };
  writeFileSync(join(output, "preview.json"), JSON.stringify(info, null, 2) + "\n"); console.log(JSON.stringify(info));
  await parkUntilSignal();
} finally { await preview?.close(); }
