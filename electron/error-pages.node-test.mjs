import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { buildErrorPage, showBootFailure } from "./error-pages.mjs";
import nativeText from "./native-text.cjs";

const page = (url) => decodeURIComponent(url.slice("data:text/html;charset=utf-8,".length));
const logDir = path.resolve("/logs");
const logPath = path.join(logDir, "server.log");
const logLink = `<a target="_blank" rel="noopener" href="${pathToFileURL(logPath).href}" style="color:#fcfcfc">${logPath}</a>`;

test("the page for a server that never came up keeps its English, link and all", () => {
  const html = page(buildErrorPage({ allPortsOccupied: false, logDir }));
  assert.match(html, /<h2 style="font-weight:600;margin:12px 0 6px">Couldn't start the bot server<\/h2>/u);
  assert.ok(html.includes("The background server didn&#39;t come up in time — this is usually slow startup, not a port conflict. Quit and reopen AI Bot. "
    + `If it keeps happening, check ${logLink}.</p>`));
  assert.ok(page(buildErrorPage({ allPortsOccupied: true, logDir })).includes("Every AI Bot port answered health checks from another process"));
});

test("the page speaks the app's language, with the log's link where the sentence puts it", () => {
  const text = nativeText.createNativeText({ saved: "zh" });
  const html = page(buildErrorPage({ allPortsOccupied: true, logDir }, text));
  assert.ok(html.includes(">无法启动机器人服务</h2>"));
  assert.equal(html.slice(html.indexOf("<p "), html.indexOf("</p>") + 4),
    '<p style="color:#fcfcfc99;line-height:1.5">所有 AI Bot 端口的健康检查都由另一个进程应答了——很可能是应用的第二个副本，或者 8799–28799 端口上的其他程序。请退出那个程序，然后退出并重新打开 AI Bot。 '
    + `如果反复出现，请查看 ${logLink}。</p>`);
});

test("on an always-on home the page says, in one more line, that it keeps trying; without it the page is as before", () => {
  const plainPage = page(buildErrorPage({ allPortsOccupied: true, logDir }));
  const home = page(buildErrorPage({ allPortsOccupied: true, logDir, keepTrying: true }));
  assert.equal(page(buildErrorPage({ allPortsOccupied: true, logDir, keepTrying: false })), plainPage);
  assert.equal(home, plainPage.replace("</p></div>", "</p><p style=\"color:#fcfcfc99;line-height:1.5\">This computer is an always-on home, so it keeps trying to start the server every 5 minutes.</p></div>"));
  const text = nativeText.createNativeText({ saved: "zh" });
  assert.ok(page(buildErrorPage({ allPortsOccupied: false, logDir, keepTrying: true }, text)).includes(text.t("native.dialog.serverFailed.keepTrying")));
});

test("the launch failure box: a server that stopped answering keeps the app open, one that never started quits it", () => {
  const shown = [];
  const dialog = { showErrorBox: (title, body) => shown.push([title, body]) };
  const t = nativeText.englishText.t;
  assert.equal(showBootFailure(dialog, t, { retried: true, folder: "/data" }), false);
  assert.equal(showBootFailure(dialog, t, { retried: false, folder: "/data" }), true);
  assert.deepEqual(shown, [
    [t("native.boot.unhealthy.title"), t("native.boot.unhealthy.body", { folder: "/data" })],
    [t("native.boot.failed.title"), t("native.boot.failed.body", { folder: "/data" })],
  ]);
  assert.notEqual(shown[0][0], shown[1][0]);
  assert.ok(shown[1][1].includes("/data"));
});
