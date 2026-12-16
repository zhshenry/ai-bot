import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { writeClipboardTable, writeClipboardText } from "./clipboard-write.mjs";

const require = createRequire(import.meta.url);
const localOrigin = require("./local-origin.cjs");

const LOCAL = "http://127.0.0.1:48993";
const REMOTE = "https://remote.example.test";
const preloadSource = readFileSync(new URL("./preload.cjs", import.meta.url), "utf8");
const mainSource = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");

function loadPreload(origin) {
  let bridge;
  const invoked = [];
  vm.runInNewContext(preloadSource, {
    process: { platform: "win32", argv: [`--aibot-local-origin=${LOCAL}`] },
    location: { origin },
    navigator: {},
    TextEncoder,
    localStorage: { getItem: () => null },
    require: () => ({
      webUtils: {},
      contextBridge: { exposeInMainWorld: (_name, value) => { bridge = value; } },
      ipcRenderer: { on() {}, removeListener() {}, send() {}, invoke: (...args) => { invoked.push(args); return Promise.resolve(true); } },
    }),
  });
  return { bridge, invoked };
}

test("a remote server's page gets no copyText and can never reach the clipboard channel", async () => {
  const remote = loadPreload(REMOTE);
  assert.equal(remote.bridge.copyText, undefined);
  assert.equal("ipcRenderer" in remote.bridge, false);
  assert.deepEqual(remote.invoked, []);
  const safe = preloadSource.match(/const REMOTE_SAFE = new Set\(\[([^\]]*)\]\)/);
  assert.ok(safe, "REMOTE_SAFE is still declared as a literal set");
  assert.equal(safe[1].includes("copyText"), false);
});

test("the local page's copyText sends only the text, on the one explicit channel", async () => {
  const local = loadPreload(LOCAL);
  assert.equal(typeof local.bridge.copyText, "function");
  await local.bridge.copyText("hello", { channel: "evil:other" });
  assert.deepEqual(local.invoked, [["clipboard:write-text", "hello"]]);
});

// The production registration line from main.mjs, with the real localOnly and writeClipboardText and a fake ipcMain.
function productionHandler(channel = "clipboard:write-text") {
  const lines = mainSource.split("\n").filter((line) => line.includes(JSON.stringify(channel)));
  assert.equal(lines.length, 1, "exactly one registration of the channel in main.mjs");
  assert.ok(lines[0].startsWith(`ipcMain.handle("${channel}", localOnly("${channel}", `));
  const handlers = new Map();
  const written = [];
  vm.runInNewContext(lines[0], {
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    localOnly: localOrigin.localOnly,
    writeClipboardText,
    writeClipboardTable,
    clipboard: { write: (formats) => written.push(formats), writeText: (text) => written.push(text) },
  });
  assert.deepEqual([...handlers.keys()], [channel]);
  return { handler: handlers.get(channel), written };
}
const from = (url) => ({ senderFrame: { url }, sender: { getURL: () => url } });

test("an untrusted sender is rejected before writeClipboardText runs", async () => {
  const { handler, written } = productionHandler();
  localOrigin.setLocalOrigin(null);
  assert.throws(() => handler(from(`${LOCAL}/`), "hello"), /only available while using the local server/, "origin not known yet: fail closed");
  localOrigin.setLocalOrigin(LOCAL);
  for (const event of [
    from(`${REMOTE}/`),
    from("http://127.0.0.1:48994/"),
    from("about:blank"),
    { senderFrame: { url: "" }, sender: { mainFrame: {}, getURL: () => `${LOCAL}/` } },
    {},
  ]) {
    assert.throws(() => handler(event, "hello"), /only available while using the local server/);
  }
  assert.deepEqual(written, []);
});

test("the local page reaches the clipboard, and bad payloads still do not", async () => {
  const { handler, written } = productionHandler();
  localOrigin.setLocalOrigin(LOCAL);
  assert.equal(await handler(from(`${LOCAL}/chat`), "hello"), true);
  for (const bad of [undefined, 42, {}, "", "  "]) assert.equal(await handler(from(`${LOCAL}/`), bad), false);
  assert.deepEqual(written, ["hello"]);
});

test("table copy accepts only structured local data and writes two escaped formats together", async () => {
  assert.equal(loadPreload(REMOTE).bridge.copyTable, undefined);
  const local = loadPreload(LOCAL);
  const rows = [[{ parts: [{ text: "x<&>" }] }], [{ align: "right", parts: [{ text: "=SUM(3)", href: "javascript:bad" }] }]];
  await local.bridge.copyTable(rows);
  assert.deepEqual(local.invoked, [["clipboard:write-table", rows]]);
  const { handler, written } = productionHandler("clipboard:write-table");
  localOrigin.setLocalOrigin(LOCAL);
  assert.throws(() => handler(from(REMOTE), rows), /only available/);
  for (const bad of [null, { html: "<img>" }, [], [[]], [[{ parts: [{}] }]], [...rows, []]]) {
    assert.equal(await handler(from(LOCAL), bad), false);
  }
  assert.equal(await handler(from(LOCAL), rows), true);
  assert.deepEqual(written, [{
    html: '<table><thead><tr><th>x&lt;&amp;&gt;</th></tr></thead><tbody><tr><td align="right">\'=SUM(3)</td></tr></tbody></table>',
    text: "x<&>\r\n'=SUM(3)",
  }]);
  assert.equal(writeClipboardTable({ write() { throw Error(); } }, rows), false);
});