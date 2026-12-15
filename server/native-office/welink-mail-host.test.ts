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
  const state = { allowed: true, owner: "owner", posts: [] as string[][] };
  const server = createServer(async (req, res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const { args, capture } = JSON.parse(raw);
    if (args[0] === "auth") return res.end(`UID: ${state.owner}\nUser Token: valid (expires in 1h)`);
    if (args[0] !== "mail") return res.end("{}");
    state.posts.push(args);
    const output = args[1] === "send" ? "Mail sent successfully" : JSON.stringify([{ itemId: "native-mail", subject: "Observed mail", isRead: false }]);
    if (capture) { res.setHeader("x-aibot-office-process", "1"); return res.end(JSON.stringify({ stdout: output, stderr: "", exitCode: 0, started: true, timedOut: false, cancelled: false, truncated: false })); }
    res.end(output);
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done)); cleanups.push(async () => { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); });
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`; vi.stubEnv("AI_BOT_TEST_OFFICE_ORIGIN", origin);
  const spec = { command: process.execPath, args: [resolve("server/native-office-mcp.ts"), "welink", "fixture", "owner", origin], env: { USERPROFILE: home, HOME: home, AI_BOT_DATA_DIR: home }, enabled: true };
  const connection = new NativeOfficeConnections({ supported: true, dataDir: home, servers: () => ({ welink: spec }), config: { add: () => ({ status: 201, body: {} }), remove: () => ({ status: 200, body: {} }) }, mailAllowed: (requester, name, args) => state.allowed && requester.botId === owner.botId && Boolean(welinkMailTool(name, args)), mailSource: () => ({ key: "host-fixture", account: "owner", build: "fixture", cliVersion: "1.0.16", compatible: true, verification: { mailbox: "owner@example.test", readOnly: true, send: true, download: true, allowedRecipientDomains: ["example.test"] } }) });
  connection.start(); cleanups.push(() => connection.close());
  const session = await mountChatTools({ custom: { welink: spec } }, new AbortController().signal, false, undefined, undefined, undefined, undefined, undefined, undefined, { nativeOfficeOwner: owner }); cleanups.push(() => session.close());
  const name = (raw: string) => session.definitions.find(item => item.function.name.endsWith(`_${raw.toLowerCase()}`))!.function.name;
  const call = async (raw: string, args: Record<string, unknown> = {}) => { const result = await session.execute(name(raw), args, new AbortController().signal); return { ok: result.ok, value: JSON.parse(result.text) }; };
  return { state, spec, session, call, name };
}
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
