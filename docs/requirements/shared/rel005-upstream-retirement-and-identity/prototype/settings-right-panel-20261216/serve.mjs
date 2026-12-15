import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mountPreview, parkUntilSignal } from "../../../../../../scripts/testing/preview-fixture.ts";
const output = join(process.cwd(), ".aibot-scratch/verify-evidence/settings-right-panel-20261216");
mkdirSync(output, { recursive: true });
const requests = [];
let preview;
try {
  preview = await mountPreview({ info: { url: "http://127.0.0.1:1" } }, {
    entry: "/docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/settings-right-panel-20261216/preview.tsx",
    route: "/__settings-right-panel.html", title: "设置与详情独立验证", logLevel: "error",
    extraRoutes: [
      { path: /^\/api(?:\/|$)/, handler: (req, res) => {
        requests.push({ method: req.method, path: req.url }); writeFileSync(join(output, "requests.json"), JSON.stringify(requests, null, 2) + "\n");
        res.setHeader("content-type", "application/json");
        if (req.method === "PUT" && req.url === "/api/window-prefs") { req.resume(); return res.end(JSON.stringify({})); }
        if (req.method !== "GET") { res.statusCode = 403; return res.end(JSON.stringify({ error: "read-only fixture" })); }
        if (req.url === "/api/auth/session") return res.end(JSON.stringify({ kind: "loopback" }));
        if (req.url?.includes("/memory/file")) return res.end(JSON.stringify({ path: "MEMORY.md", text: "", hash: "fixture", bytes: 0 }));
        if (req.url?.includes("/library")) return res.end(JSON.stringify({ pages: [], apps: [], files: [] }));
        if (req.url?.includes("/overview")) return res.end(JSON.stringify({ routines: [], triggers: [], skills: [], machines: [] }));
        if (req.url === "/api/storage") return res.end(JSON.stringify({ totalBytes: 0, categories: [] }));
        res.end(JSON.stringify({ items: [], skills: [], routines: [], servers: [], bots: [], tasks: [], peers: [], volumes: [], locations: [] }));
      } },
      { path: "/favicon.ico", handler: (_req, res) => { res.setHeader("content-type", "image/svg+xml"); res.end(readFileSync("public/app-icon.svg")); } },
      { path: "/.well-known/ai-bot/environment", handler: (_req, res) => { res.statusCode = 404; res.end(); } },
    ],
  });
  const info = { url: preview.previewUrl, pid: process.pid, realAccountAccess: false, backend: null }; writeFileSync(join(output, "preview.json"), JSON.stringify(info, null, 2) + "\n"); console.log(JSON.stringify(info));
  await parkUntilSignal();
} finally { await preview?.close(); }
