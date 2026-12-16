import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mountPreview, parkUntilSignal } from "../../../../../../scripts/testing/preview-fixture.ts";

const output = ".aibot-scratch/verify-evidence/application-session-card-design-20261216";
mkdirSync(output, { recursive: true });
let preview;
try {
  preview = await mountPreview({ info: { url: "http://127.0.0.1:1" } }, {
    entry: "/docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/application-session-card-20261216/preview.tsx",
    route: "/__application-session-card-design.html",
    title: "AI Bot 应用任务卡与会话列表 · 设计预览",
    logLevel: "error",
    extraRoutes: [
      { path: /^(?:\/api(?:\/|$)|\/\.well-known\/ai-bot\/environment$)/, handler: (_req, res) => { res.statusCode = 403; res.end("Design prototype only"); } },
      { path: "/favicon.ico", handler: (_req, res) => { res.setHeader("content-type", "image/svg+xml"); res.end(readFileSync("public/app-icon.svg")); } },
    ],
  });
  const info = { url: preview.previewUrl, pid: process.pid, backend: null, apiBlocked: true, data: "fictional design sample" };
  writeFileSync(`${output}/preview.json`, JSON.stringify(info, null, 2));
  console.log(JSON.stringify(info));
  await parkUntilSignal();
} finally {
  await preview?.close();
}
