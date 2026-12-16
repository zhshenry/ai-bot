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
        if (req.method === "POST" && req.url === "/api/threads/fixture-thread/messages/team/welink-history?query=wm_0123456789abcdef_q1&key=wm_0123456789abcdef_r1%2F3") {
          return res.end(JSON.stringify({ kind: "welink-messages", queryId: "wm_0123456789abcdef_q1", conversation: "group:team", coverage: { complete: true },
            items: [{ id: "0", sender: "陈晨", time: new Date(2026, 11, 16, 9, 10).getTime(), preview: "自评表已发到群里。" }] }));
        }
        if (req.method === "GET" && req.url === "/api/threads/fixture-thread/messages/mail-list/welink-body?key=review-key&offset=0") {
          const text = "我看过新版原型了，首页的操作顺序清楚多了。还有三处需要在下午评审前调整，具体位置我标在附件里了。\n\n请优先确认首页入口、消息列表和详情页，下午两点前给我反馈。";
          return res.end(JSON.stringify({ text, offset: 0, nextOffset: null, textLength: text.length, capturedAt: 1, details: {
            to: ["陈林 · me@example.test"], cc: ["林晓 · lin@example.test"], attachments: [{ name: "原型评审意见.pdf", size: 2450000 }, { name: "问题清单.xlsx", size: 14050 }],
          } }));
        }
        if (req.method === "POST" && req.url === "/api/threads/fixture-thread/messages/mail-list/welink-history?query=mail-query&key=older") {
          return res.end(JSON.stringify({ kind: "welink-mail-messages", queryId: "mail-query", nextCursor: null, coverage: { complete: false, reason: "list-end-observed" },
            items: [{ id: "train", subject: "出行提醒", from: "张三", preview: "请确认出发时间。" }] }));
        }
        if (req.method === "GET" && req.url === "/api/auth/session") return res.end(JSON.stringify({ kind: "loopback" }));
        if (req.method === "GET" && req.url === "/api/threads/fixture-thread/messages/received-mail/tool") return res.end(JSON.stringify({ output: JSON.stringify({ kind: "welink-mail-message", from: "陈晨", subject: "项目评审意见", text: "保存在本次隔离会话中的完整记录。", offset: 0, nextOffset: null }) }));
        if (req.method === "GET" && ["/api/threads/fixture-thread/messages/team/welink-body?key=team-key&offset=0",
          "/api/threads/fixture-thread/messages/mail-list/welink-body?key=mail-key&offset=0"].includes(req.url)) {
          const text = req.url.includes("team-key") ? "本周绩效安排已更新。请在今天下班前提交自评，并填写本周交付成果。" : "会议邀请已更新。明天下午 3 点在 302 会议室见。";
          return res.end(JSON.stringify({ text, offset: 0, nextOffset: null, textLength: text.length, capturedAt: 1 }));
        }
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
