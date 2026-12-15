import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mountPreview, parkUntilSignal } from "../../../../../../scripts/testing/preview-fixture.ts";

const output = join(process.cwd(), ".aibot-scratch/verify-evidence/communication-cards-20261216");
mkdirSync(output, { recursive: true });
const requests = [];
let preview;
try {
  preview = await mountPreview({ info: { url: "http://127.0.0.1:1" } }, {
    entry: "/docs/requirements/shared/rel022-connector-capabilities-and-automation-reliability/prototype/communication-cards-20261216/preview.tsx",
    route: "/__communication-cards.html", title: "通信卡片隔离预览", logLevel: "error",
    extraRoutes: [
      { path: /^\/api(?:\/|$)/, handler: (req, res) => {
        requests.push({ method: req.method, path: req.url });
        writeFileSync(join(output, "requests.json"), JSON.stringify(requests, null, 2) + "\n");
        res.setHeader("content-type", "application/json");
        if (req.method === "GET" && req.url === "/api/native-office/welink/mail-availability") {
          const verified = new URL(req.headers.referer ?? "http://fixture.invalid").searchParams.has("verified");
          return res.end(JSON.stringify({ account: "zhang.wei", mailbox: "zhang.wei@example.com", send: verified }));
        }
        if (req.method === "GET" && req.url === "/api/auth/session") return res.end(JSON.stringify({ kind: "loopback" }));
        if (req.method === "GET" && req.url === "/api/threads/fixture-thread/messages/received-mail/tool") return res.end(JSON.stringify({ output: JSON.stringify({ kind: "welink-mail-message", from: "陈晨", subject: "项目评审意见", text: "保存在本次隔离会话中的完整记录。", offset: 0, nextOffset: null }) }));
        res.statusCode = 403; res.end(JSON.stringify({ error: "frontend fixture only" }));
      } },
      { path: "/favicon.ico", handler: (_req, res) => { res.setHeader("content-type", "image/svg+xml"); res.end(readFileSync("public/app-icon.svg")); } },
      { path: "/.well-known/ai-bot/environment", handler: (_req, res) => { res.statusCode = 404; res.end(); } },
    ],
  });
  const info = { url: preview.previewUrl, pid: process.pid, kind: "frontend-fixture", backend: null, realAccountAccess: false };
  writeFileSync(join(output, "preview.json"), JSON.stringify(info, null, 2) + "\n"); console.log(JSON.stringify(info));
  await parkUntilSignal();
} finally { await preview?.close(); }
