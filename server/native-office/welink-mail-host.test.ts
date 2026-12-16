import { createServer } from "node:http";
import { mkdirSync, mkdtempSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { NativeOfficeConnections } from "./connections.ts";
import { mountChatTools } from "../drivers/chat-mcp-tools.ts";
import { welinkMailTool } from "../../shared/welink-mail.ts";
import { removeTempDir } from "../testing/cleanup.ts";

const cleanups: Array<() => Promise<unknown> | void> = [];
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); vi.unstubAllEnvs(); });
const owner = { botId: "bot-a", threadId: "thread-a", turnId: "turn-a", interactive: true };
async function fixture() {
  const root = resolve(".aibot-scratch/verify-tools"); mkdirSync(root, { recursive: true }); const home = mkdtempSync(join(root, "mail-host-")); cleanups.push(() => removeTempDir(home));
  const state = { allowed: true, owner: "owner", stderr: "", posts: [] as string[][] };
  const server = createServer(async (req, res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const { args, capture } = JSON.parse(raw);
    if (args[0] === "auth") return res.end(`UID: ${state.owner}\nUser Token: valid (expires in 1h)`);
    if (args[0] === "im") return res.end(JSON.stringify({ chatInfo: [{ sender: "peer", msgId: "99000000000000099", serverSendTime: Date.now() - 1000, contentType: "TEXT_MSG", content: "hello".repeat(500) }] }));
    if (args[0] === "contact") return res.end(JSON.stringify([{ personAccount: "peer", chineseName: "测试联系人" }]));
    if (args[0] !== "mail") return res.end("{}");
    state.posts.push(args);
    const output = args[1] === "folders" ? JSON.stringify([{ folderId: "native-id", displayName: "Inbox", parentFolderId: "native-parent", folderClass: "IPF.Note", childFolderCount: 1, changeKey: "native-secret", unreadCount: 2, totalCount: 8 }])
      : args[1] === "send" ? "Mail sent successfully" : args[1] === "get"
      ? JSON.stringify({ itemId: "native-mail", changeKey: "first", body: "mail".repeat(550), bodyType: "Text", toRecipients: ["one@example.test"], cc: ["other@example.test"], attachments: [{ attachmentId: "native-private", name: "notes.txt", size: 1024 }] })
      : args.includes("--offset=1") ? JSON.stringify([{ itemId: "native-older", subject: "Older" }])
      : JSON.stringify([{ itemId: "native-mail", changeKey: "first", conversationId: "native-conversation", subject: "Observed mail", isRead: false }]);
    if (capture) { res.setHeader("x-aibot-office-process", "1"); return res.end(JSON.stringify({ stdout: output, stderr: state.stderr, exitCode: 0, started: true, timedOut: false, cancelled: false, truncated: false })); }
    res.end(output);
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done)); cleanups.push(async () => { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); });
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`; vi.stubEnv("AI_BOT_TEST_OFFICE_ORIGIN", origin);
  const spec = { command: process.execPath, args: [resolve("server/native-office-mcp.ts"), "welink", "fixture", "owner", origin], env: { USERPROFILE: home, HOME: home, AI_BOT_DATA_DIR: home }, enabled: true };
  const connection = new NativeOfficeConnections({ supported: true, dataDir: home, servers: () => ({ welink: spec }), config: { add: () => ({ status: 201, body: {} }), remove: () => ({ status: 200, body: {} }) }, mailAllowed: (requester, name, args) => state.allowed && requester.botId === owner.botId && (name === "WELINK_READ" || Boolean(welinkMailTool(name, args))), mailSource: () => ({ key: "host-fixture", account: "owner", build: "fixture", cliVersion: "1.0.16", compatible: true, verification: { mailbox: "owner@example.test", readOnly: true, send: true, download: true, allowedRecipientDomains: ["example.test"] } }) });
  connection.start(); cleanups.push(() => connection.close());
  const session = await mountChatTools({ custom: { welink: spec } }, new AbortController().signal, false, undefined, undefined, undefined, undefined, undefined, undefined, { nativeOfficeOwner: owner }); cleanups.push(() => session.close());
  const name = (raw: string) => session.definitions.find(item => item.function.name.endsWith(`_${raw.toLowerCase()}`))!.function.name;
  const call = async (raw: string, args: Record<string, unknown> = {}) => { const result = await session.execute(name(raw), args, new AbortController().signal); return { ok: result.ok, value: JSON.parse(result.text) }; };
  return { state, spec, session, call, name, connection };
}
test("WeLink folders expose safe references and both read entries report only actual WeLink observations", async () => {
  const f = await fixture();
  const folders = await f.call("WELINK_MAIL_LIST_FOLDERS");
  expect(folders.value.items[0]).toMatchObject({ name: "Inbox", unread: 2, total: 8 });
  expect(JSON.stringify(folders)).not.toContain("native-");
  f.state.stderr = "[WARN] Rate limited (HTTP 429), retry 1/3 after 1000ms";
  expect(await f.call("WELINK_READ", { service: "mail", subcommand: "list" })).toMatchObject({ ok: true });
  expect(await f.call("WELINK_MAIL_STATUS")).toMatchObject({ value: { serviceHealth: "available", lastRead: { operation: "list", stderr: "rate_limit_retry" } } });
  expect(await f.call("WELINK_READ", { service: "mail", subcommand: "list", args: ["--format", "json"] })).toMatchObject({ ok: false, value: { error: { code: "unsupported_option" } } });
  expect(f.state.posts.map(args => args[1])).toEqual(["folders", "list"]);
});
test("card bodies stay out of previews, load on demand and require the original turn, account and current access", async () => {
  const f = await fixture();
  const { signal } = new AbortController();
  const im = await f.call("WELINK_READ", { service: "im", subcommand: "query-history-message", args: ["--user-account", "peer"] });
  expect(im.value.items[0]).toMatchObject({ senderName: "测试联系人", textLength: 2500, preview: "hello".repeat(24) });
  const key = im.value.items[0].bodyKey;
  expect(key).toMatch(/^wb_[a-f0-9]{32}$/);
  expect(await f.connection.readBody({ ...owner, turnId: "other" }, key, 0, signal)).toBeUndefined();
  expect(await f.connection.readBody(owner, key, 2000, signal)).toMatchObject({ nextOffset: null, text: "hello".repeat(100) });
  f.state.stderr = "[WARN] Rate limited (HTTP 429), retry 1/3 after 1000ms";
  const mail = await f.call("WELINK_MAIL_LIST_MESSAGES");
  expect(mail.value.accountKey).toBe(im.value.accountKey);
  expect(mail.value.items[0].conversationId).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(mail)).not.toContain("native-");
  expect(f.state.posts.map(args => args[1])).toEqual(["list"]);
  const ref = mail.value.items[0].bodyKey;
  const opened = await f.connection.readBody(owner, ref, 0, signal);
  expect(opened).toMatchObject({ text: "mail".repeat(500), nextOffset: 2000, details: {
    to: ["one@example.test"], cc: ["other@example.test"], attachments: [{ name: "notes.txt", size: 1024 }],
  } });
  expect(JSON.stringify(opened)).not.toContain("native-");
  expect(await f.connection.readBody(owner, ref, 0, signal)).toEqual(opened);
  expect(await f.connection.readBody(owner, ref, 2000, signal)).toMatchObject({ text: "mail".repeat(50), nextOffset: null });
  expect(f.state.posts.map(args => args[1])).toEqual(["list", "get"]);
  f.state.allowed = false;
  await expect(f.connection.readBody(owner, ref, 0, signal)).rejects.toThrow();
  f.state.allowed = true;
  f.state.owner = "other";
  await expect(f.connection.readBody(owner, key, 0, signal)).rejects.toThrow();
}, 30_000);

test("mail card pagination stays on the original query and rechecks access", async () => {
  const f = await fixture(), signal = new AbortController().signal;
  const { value } = await f.call("WELINK_MAIL_LIST_MESSAGES", { limit: 1, subject: "test" });
  const read = (query: string) => f.connection.readEarlier(owner, query, value.nextCursor, true, signal);
  expect(await read("wm_" + "0".repeat(32))).toBeUndefined();
  f.state.allowed = false;
  await expect(read(value.queryId)).rejects.toThrow();
  f.state.allowed = true;
  const page = await read(value.queryId);
  expect(page).toMatchObject({ kind: "welink-mail-messages", queryId: value.queryId, items: [{ subject: "Older" }] });
  expect(f.state.posts).toHaveLength(2);
  expect(f.state.posts[1]).toEqual(expect.arrayContaining(["--offset=1", "--subject=test"]));
  expect(JSON.stringify(page)).not.toContain("native-");
  expect(await f.connection.readBody(owner, value.items[0].bodyKey, 0, signal, "wrong")).toBeUndefined();
}, 30_000);

test("the real MCP advertises mail but its owner-bound host executes it and still asks in Full", async () => {
  const f = await fixture();
  expect(await f.call("WELINK_MAIL_LIST_MESSAGES")).toMatchObject({ ok: true, value: { kind: "welink-mail-messages", items: [{ subject: "Observed mail" }] } });
  const input = { to: ["a@example.test"], subject: "Subject", text: "Body" };
  expect(f.session.view(f.name("WELINK_MAIL_SEND_MESSAGE"), input)).toMatchObject({ ask: true, alwaysConfirm: true, input });
  expect(await f.call("WELINK_MAIL_SEND_MESSAGE", input)).toMatchObject({ ok: true, value: { operation: { state: "cli-reported-success" }, delivery: null } });
  expect(f.state.posts.filter(args => args[1] === "send")).toHaveLength(1);
  f.state.allowed = false;
  expect(await f.call("WELINK_MAIL_LIST_MESSAGES")).toMatchObject({ ok: false, value: { error: { code: "permission_denied" } } });
  expect(f.state.posts.filter(args => args[1] === "list")).toHaveLength(1);
});
test("denying a mail domain tool also excludes the legacy generic alias", async () => {
  const f = await fixture();
  const session = await mountChatTools({ custom: { welink: f.spec } }, new AbortController().signal, false, { deny: ["mcp:welink:WELINK_MAIL_LIST_MESSAGES"] }, undefined, undefined, undefined, undefined, undefined, { nativeOfficeOwner: owner }); cleanups.push(() => session.close());
  const name = session.definitions.find(item => item.function.name.endsWith("_welink_read"))!.function.name;
  expect(() => session.validate(name, { service: "mail", subcommand: "list" })).toThrow("excludes");
  expect(f.state.posts).toHaveLength(0);
});
test("a client without trusted runtime ownership cannot borrow saved environment authority", async () => {
  const f = await fixture();
  const session = await mountChatTools({ custom: { welink: { ...f.spec, env: { ...f.spec.env, AI_BOT_OFFICE_CONFIRMED_CHAT: "1", AI_BOT_MAIL_BOT_ID: owner.botId } } } }, new AbortController().signal); cleanups.push(() => session.close());
  const name = session.definitions.find(item => item.function.name.endsWith("_welink_mail_send_message"))!.function.name;
  expect(await session.execute(name, { to: ["a@example.test"], subject: "S", text: "B" }, new AbortController().signal)).toMatchObject({ ok: false, text: expect.stringContaining("host_required") });
  expect(f.state.posts).toHaveLength(0);
});
