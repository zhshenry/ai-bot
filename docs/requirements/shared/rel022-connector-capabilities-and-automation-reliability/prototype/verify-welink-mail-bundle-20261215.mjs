import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ChatMcpClient, mountChatTools } from "../../../../../server/drivers/chat-mcp-tools.ts";
import { NativeOfficeConnections } from "../../../../../server/native-office/connections.ts";
import { removeTempDir } from "../../../../../server/testing/cleanup.ts";
import { startWelinkMailFixture } from "../../../../../server/testing/welink-mail.ts";

const destination = process.argv[2]; assert(destination && !existsSync(destination), "Provide a new result JSON path");
const root = resolve(".aibot-scratch/verify-tools"); mkdirSync(root, { recursive: true });
const home = mkdtempSync(join(root, "welink-mail-bundle-")), bundle = resolve(".aibot-scratch/build/server/native-office-mcp.js"), entry = join(home, "native-office-mcp.js");
writeFileSync(join(home, "package.json"), '{"type":"module"}');
copyFileSync(bundle, entry);
const bytes = readFileSync(entry); assert(bytes.includes(Buffer.from("WELINK_MAIL_SEND_MESSAGE"))); assert(bytes.includes(Buffer.from("host_required")));
const office = await startWelinkMailFixture(), previous = process.env.AI_BOT_TEST_OFFICE_ORIGIN;
process.env.AI_BOT_TEST_OFFICE_ORIGIN = office.origin;
const spec = { command: process.execPath, args: [entry, "welink", "fixture", office.state.account, office.origin], env: { HOME: home, USERPROFILE: home, AI_BOT_DATA_DIR: home }, enabled: true };
const owner = { botId: "bot", threadId: "thread", turnId: "turn", interactive: true }, clients = [], report = { ok: false, fixtureOnly: true, checks: [] };
let connection, mounted;
try {
  const raw = new ChatMcpClient(spec); clients.push(raw);
  const invoke = (client, name, args) => client.call("tools/call", { name, arguments: args }, new AbortController().signal, 15000);
  const tools = await raw.call("tools/list", {}, new AbortController().signal, 15000);
  for (const name of ["WELINK_MAIL_STATUS", "WELINK_MAIL_LIST_FOLDERS", "WELINK_MAIL_LIST_MESSAGES", "WELINK_MAIL_GET_MESSAGE", "WELINK_MAIL_SAVE_ATTACHMENT", "WELINK_MAIL_SEND_MESSAGE", "WELINK_MAIL_OPERATION_LIST"]) assert(tools.tools.some(tool => tool.name === name));
  const denied = await invoke(raw, "WELINK_MAIL_SEND_MESSAGE", { to: ["a@example.test"], subject: "S", text: "B" });
  assert.equal(denied.isError, true); assert.match(denied.content[0].text, /host_required/); assert.equal(office.state.calls.length, 0); report.checks.push("standalone bundle advertises seven tools and rejects hostless mail");
  writeFileSync(join(home, "welink-mail.fixture.json"), JSON.stringify({ mailbox: "owner@example.test", readOnly: true, send: true, download: true, allowedRecipientDomains: ["example.test"] }));
  connection = new NativeOfficeConnections({ supported: true, dataDir: home, servers: () => ({ welink: spec }), config: { add: () => ({ status: 201, body: {} }), remove: () => ({ status: 200, body: {} }) }, mailAllowed: value => value.botId === owner.botId }); connection.start();
  mounted = await mountChatTools({ custom: { welink: spec } }, new AbortController().signal, false, undefined, undefined, undefined, undefined, undefined, undefined, { nativeOfficeOwner: owner });
  const name = rawName => mounted.definitions.find(tool => tool.function.name.endsWith(`_${rawName.toLowerCase()}`)).function.name;
  const call = async (rawName, args = {}) => { const value = await mounted.execute(name(rawName), args, new AbortController().signal); assert.equal(value.ok, true, value.text); return JSON.parse(value.text); };
  const page = await call("WELINK_MAIL_LIST_MESSAGES"), message = await call("WELINK_MAIL_GET_MESSAGE", { ref: page.items[0].ref });
  assert(page.items.length > 0 && page.items.length <= 20); assert(JSON.stringify(page).length <= 8000); assert.match(message.text, /FIXTURE_ONLY_MAIL_BODY/); assert(message.nextOffset); report.checks.push("owner-bound host handles actual bundled MCP previews, single-result limit and body references");
  const input = { to: ["a@example.test"], subject: "Bundle fixture", text: "Fixture body" };
  assert.equal(mounted.view(name("WELINK_MAIL_SEND_MESSAGE"), input).alwaysConfirm, true);
  const first = await call("WELINK_MAIL_SEND_MESSAGE", input), second = await call("WELINK_MAIL_SEND_MESSAGE", input);
  assert.equal(first.operation.state, "cli-reported-success"); assert.equal(first.delivery, null); assert.equal(first.operation.id, second.operation.id); assert.equal(office.state.calls.filter(args => args[1] === "send").length, 1);
  assert.equal((await call("WELINK_MAIL_OPERATION_LIST")).items.length, 1); report.checks.push("one persisted attempt and explicit confirmation contract; no delivery claim");
  report.ok = true;
} finally {
  await mounted?.close(); for (const client of clients) await client.close(); connection?.close(); await office.close();
  if (previous === undefined) delete process.env.AI_BOT_TEST_OFFICE_ORIGIN; else process.env.AI_BOT_TEST_OFFICE_ORIGIN = previous;
  mkdirSync(dirname(resolve(destination)), { recursive: true }); writeFileSync(destination, JSON.stringify(report, null, 2) + "\n"); await removeTempDir(home);
}
console.log(JSON.stringify(report));
