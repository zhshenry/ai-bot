import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { switchConnector } from "../connector-packages/runtime.ts";
import { flushDecisionLog } from "../decision-log.ts";

import "../server-line-packs.ts";
import { setConversationLanguage } from "../server-lines.ts";
import { boxUploadsDir } from "../bot-box/plan.ts";
import { EmailError, openGuard, sendingError, SendingError } from "./client.ts";
import { outsideRouteRefused } from "../host/outside-fence.ts";
import { createEmailHost, EMAIL_INTERNAL_MCP_PATH, emailAccess, emailAllowedFor, type EmailBot, type EmailHostDeps } from "./host.ts";
import { createEmailService } from "./service.ts";
import type { EmailToolResult } from "./tools.ts";
import { EMAIL_READ_TOOL_NAMES, EMAIL_TOOL_NAMES } from "../../shared/email.ts";

const PASSWORD = "fake-mailbox-password-1";
const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await flushDecisionLog(dir);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

async function fixture(run: EmailHostDeps["run"] = {}, bot: EmailBot | null = { id: "b1", name: "Ada", color: "blue" }, connected = true) {
  const dataDir = mkdtempSync(join(tmpdir(), "aibot-mail-host-")); dirs.push(dataDir);
  const service = createEmailService({ dataDir, publicOnly: false, guard: openGuard, discover: { fetchText: async () => null, mx: async () => [], srv: async () => [], cname: async () => [], reverse: async () => [] }, test: { mailbox: (async () => ({ messages: 1 })) as never, sending: (async () => {}) as never } });
  if (connected) await service.connect({ address: "me@shop.example", password: PASSWORD });
  const marked: string[] = [];
  const rows: Array<Record<string, unknown>> = [];
  const host = createEmailHost({ service, dataDir, bot: () => bot, inRoom: () => false, appendMessage: (_thread, message) => rows.push(message), markOutside: (threadId) => marked.push(threadId), run });
  const call = (name: string, args: Record<string, unknown> = {}) => host.handle({ method: "tools/call", params: { name, arguments: args } }, { botId: "b1", threadId: "t1" }, () => {}) as Promise<EmailToolResult>;
  return { host, service, marked, rows, call, dataDir };
}

const ALL_READS = {
  listMailboxes: async () => [{ path: "INBOX" }],
  listMessages: async () => ({ total: 1, messages: [] }),
  searchMessages: async () => ({ found: 0, messages: [] }),
  readMessage: async () => ({ uid: 9, from: "x", to: [], subject: "s", date: null, unread: true, cc: [], replyTo: [], text: "hello", truncated: false, attachments: [] }),
};

describe("the installed mailbox connector", () => {
  const bot = { id: "b1", name: "Ada" };
  const send = { to: ["team@example.test"], subject: "Update", text: "Hello" };
  const activate = (instance: string, pageLimit: number, sending = false, adapter?: string) => switchConnector("email", {
    config: { service: "email", pageLimit }, instance, tools: sending ? ["read", "send"] : ["read"], adapter,
  });
  afterEach(() => switchConnector("email", undefined));

  it("lets a mail adapter narrow pagination and deduplicate references without seeing or inventing addresses", async () => {
    const limits: number[] = [];
    const sent: object[] = [];
    const f = await fixture({
      listMessages: async (_account, _guard, args) => { limits.push(args.limit); return ALL_READS.listMessages(); },
      readMessage: async () => ({ ...await ALL_READS.readMessage(), messageId: "<p@fixture>", references: ["<a@fixture>", "<a@fixture>", "<p@fixture>"] }),
      sendMessage: async (_account, _guard, args) => {
        sent.push(args);
        return { messageId: "<sent@fixture>", accepted: args.to, rejected: [], filed: true };
      },
    });
    const code = `(op, input) => {
      if (JSON.stringify(input).includes("@")) throw new Error("sensitive data");
      if (op === "page") return 3;
      if (op === "reply-chain" && input.parent === 1 && input.ancestors.join() === "0,0,1") return [0];
      throw new Error("unexpected input");
    }`;
    activate("valid", 5, true, code);
    await f.call("EMAIL_LIST_MESSAGES");
    expect((await f.call("EMAIL_SEND_MESSAGE", { ...send, reply_to_uid: 9 })).isError).toBeUndefined();
    activate("invalid", 5, true, code.replace("return 3", "return 6").replace("return [0]", 'return ["<forged>"]'));
    expect((await f.call("EMAIL_LIST_MESSAGES")).isError).toBe(true);
    expect((await f.call("EMAIL_SEND_MESSAGE", { ...send, reply_to_uid: 9 })).isError).toBe(true);
    expect(limits).toEqual([3]);
    expect(sent).toEqual([{ ...send, inReplyTo: "<p@fixture>", references: "<a@fixture> <p@fixture>" }]);
  });

  it("changes the effective list and search page size without raising host or caller limits", async () => {
    const limits: number[] = [];
    const f = await fixture({
      listMessages: async (_account, _guard, args) => { limits.push(args.limit); return ALL_READS.listMessages(); },
      searchMessages: async (_account, _guard, args) => { limits.push(args.limit); return ALL_READS.searchMessages(); },
    });
    await f.call("EMAIL_LIST_MESSAGES");
    activate("first", 8);
    await f.call("EMAIL_LIST_MESSAGES", { limit: 40 });
    await f.call("EMAIL_SEARCH_MESSAGES", { text: "demo", limit: 5 });
    activate("second", 100);
    await f.call("EMAIL_SEARCH_MESSAGES", { text: "demo" });
    expect((await f.call("EMAIL_LIST_MESSAGES", { limit: 51 })).isError).toBe(true);
    expect(limits).toEqual([20, 8, 5, 20]);
  });

  it("keeps the same mailbox but neither a read-only package nor a read-only Bot can send", async () => {
    const sendMessage = vi.fn(async () => { throw new Error("Must not send"); });
    const f = await fixture({ sendMessage, ...ALL_READS });
    const before = f.service.store.list();
    activate("restricted", 20);
    expect(f.host.toolListing()?.email.map(tool => tool.name)).toEqual(EMAIL_READ_TOOL_NAMES);
    expect(f.host.capabilities("b1")!.operations.find(row => row.operation === "send-mail")?.state).toBe("connection-disabled");
    expect(f.host.capabilities("b1")!.operations.filter(row => row.state === "verification-needed").map(row => row.tool)).toEqual(EMAIL_READ_TOOL_NAMES);
    expect(f.host.prompt(bot)).toContain("only read");
    expect((await f.call("EMAIL_SEND_MESSAGE", send)).isError).toBe(true);
    switchConnector("email", null);
    expect(f.host.available()).toBe(false);
    expect(f.host.capabilities("b1")!.operations.every(row => row.state === "connection-disabled")).toBe(true);
    expect(f.host.integration(bot, () => "token", "http://127.0.0.1:1")).toBeNull();
    expect(f.host.toolListing()).toBeNull();
    expect((await f.call("EMAIL_LIST_MESSAGES")).isError).toBe(true);
    expect(f.marked).toEqual([]);
    activate("reinstalled", 20, true);
    expect(f.service.store.list()).toEqual(before);
    expect(f.host.capabilities("b1")!.operations.find(row => row.operation === "send-mail")?.state).toBe("verification-needed");
    expect((await f.call("EMAIL_LIST_MESSAGES")).isError).toBeUndefined();
    const denied = await fixture({ sendMessage }, { ...bot, connectorScopes: { apps: { email: "read" } } });
    expect(denied.host.capabilities("b1")!.operations.find(row => row.operation === "send-mail")?.state).toBe("bot-denied");
    expect(denied.host.capabilities("b1")!.operations.filter(row => row.state === "verification-needed").map(row => row.tool)).toEqual(EMAIL_READ_TOOL_NAMES);
    expect((await denied.call("EMAIL_SEND_MESSAGE", send)).isError).toBe(true);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it.each(["disabled", "upgraded", "disconnected", "narrowed"])("rechecks the email binding after a reply lookup when %s", async change => {
    activate("original", 20, true);
    const reader: EmailBot = { ...bot };
    const sendMessage = vi.fn(async () => { throw new Error("Must not send"); });
    const f = await fixture({
      readMessage: async () => {
        if (change === "disabled") switchConnector("email", null);
        if (change === "upgraded") activate("new", 20, true);
        if (change === "disconnected") f.service.store.remove("me@shop.example");
        if (change === "narrowed") reader.connectorTools = {};
        return ALL_READS.readMessage();
      }, sendMessage,
    }, reader);
    expect((await f.call("EMAIL_SEND_MESSAGE", { ...send, reply_to_uid: 9 })).isError).toBe(true);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(f.rows).toEqual([]);
  });

  it("discards stale read results, never repeats an uncertain delivery and preserves the account", async () => {
    activate("first", 20, true);
    const sendMessage = vi.fn(async () => {
      activate("second", 20, true);
      throw new SendingError("no-answer", { host: "smtp.example.test", port: 587, secure: false });
    });
    const f = await fixture({ sendMessage, readMessage: async () => {
      switchConnector("email", null);
      return ALL_READS.readMessage();
    } });
    const uncertain = await f.call("EMAIL_SEND_MESSAGE", send);
    expect(uncertain.isError).toBe(true);
    expect(uncertain.content[0]!.text).toContain("Delivery is unknown");
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(f.rows).toEqual([]);
    expect(f.service.store.list()).toHaveLength(1);
    const result = await f.call("EMAIL_READ_MESSAGE", { uid: 9 });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("hello");
  });
});

describe("a turn's Email tools", () => {
  it("diagnoses actual mailbox and Bot restrictions without exporting account credentials", async () => {
    const f = await fixture();
    expect(f.host.capabilities("b1")).toMatchObject({ family: "email", operations: [
      ...EMAIL_READ_TOOL_NAMES.map(tool => ({ operation: "read-mail", tool, state: "verification-needed" })),
      { operation: "send-mail", tool: "EMAIL_SEND_MESSAGE", state: "verification-needed", reason: expect.stringContaining("SMTP acceptance") },
    ] });
    expect(JSON.stringify(f.host.capabilities("b1"))).not.toContain(PASSWORD);
    const denied = await fixture({}, { id: "b1", name: "Blocked", connectorTools: {} });
    expect(denied.host.capabilities("b1")!.operations.every(row => row.state === "bot-denied")).toBe(true);
    expect((await fixture({}, null, false)).host.capabilities("b1")).toBeUndefined();
  });

  it.each(EMAIL_READ_TOOL_NAMES)("reports only the granted IMAP tool %s, matching the Bot's tool listing", async tool => {
    const { host } = await fixture({}, { id: "b1", name: "Reader", connectorTools: { email: { tools: [tool] } } });
    const listing = await host.handle({ method: "tools/list" }, { botId: "b1", threadId: "t" }, () => {}) as { tools: Array<{ name: string }> };
    expect(listing.tools.map(item => item.name)).toEqual([tool]);
    expect(host.capabilities("b1")!.operations).toMatchObject(EMAIL_TOOL_NAMES.map(name => ({
      tool: name, state: name === tool ? "verification-needed" : "bot-denied",
    })));
  });

  it("saved attachments go with their conversation, and with their bot", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "aibot-mail-host-")); dirs.push(dataDir);
    const service = createEmailService({ dataDir, publicOnly: false, guard: openGuard });
    let change: (event: { type: string; threadId?: string; botId?: string }) => void = () => {};
    createEmailHost({ service, dataDir, bot: () => null, inRoom: () => false, appendMessage: () => {}, markOutside: () => {}, onChange: (listener) => { change = listener; } });
    const file = (bot: string, thread: string) => { const folder = boxUploadsDir(dataDir, bot, thread); mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, "a.pdf"), "x"); return join(folder, "a.pdf"); };
    const [one, two, three] = [file("b1", "t1"), file("b1", "t2"), file("b2", "t3")];
    change({ type: "thread.deleted", threadId: "t1" });
    expect([existsSync(one), existsSync(two), existsSync(three)]).toEqual([false, true, true]);
    change({ type: "bot.deleted", botId: "b2" });
    expect([existsSync(one), existsSync(two), existsSync(three)]).toEqual([false, true, false]);
    change({ type: "thread.deleted", threadId: "../../secrets" });
    expect(existsSync(two)).toBe(true);
  });

  it("every read marks the conversation as outside work, before the mail comes back", async () => {
    for (const name of EMAIL_READ_TOOL_NAMES) {
      let markedFirst = false;
      const { marked, call } = await fixture({ ...ALL_READS, ...(name === "EMAIL_READ_MESSAGE" ? { readMessage: (async () => { markedFirst = marked.length === 1; return ALL_READS.readMessage(); }) as never } : {}) });
      const answer = await call(name, name === "EMAIL_READ_MESSAGE" ? { uid: 9 } : {});
      expect(answer.isError, name).toBeUndefined();
      expect(marked, name).toEqual(["t1"]);
      if (name === "EMAIL_READ_MESSAGE") expect(markedFirst).toBe(true);
    }
  });

  it("a read that fails halfway still leaves the conversation marked", async () => {
    const { marked, call } = await fixture({ listMessages: (async () => { throw new EmailError("network", "gone"); }) as never });
    expect((await call("EMAIL_LIST_MESSAGES")).isError).toBe(true);
    expect(marked).toEqual(["t1"]);
  });

  it("sending marks nothing, reports only how many it went to, and shows one row", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const { marked, rows, call } = await fixture({ sendMessage: (async (_a: unknown, _g: unknown, input: Record<string, unknown>) => { sent.push(input); return { messageId: "<1@x>", accepted: ["a@b.example"], rejected: [], filed: true }; }) as never });
    const answer = await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Hi", text: "Body" });
    expect(answer.isError).toBeUndefined();
    expect(sent).toEqual([{ to: ["a@b.example"], subject: "Hi", text: "Body" }]);
    const html = '<b>signature</b>';
    await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Hi", text: "Body", html, inline_images: [] });
    expect(sent[1]).toEqual({ to: ["a@b.example"], subject: "Hi", text: "Body", html, inline_images: [] });
    expect(marked).toEqual([]);
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain("a@b.example");
    expect(JSON.stringify(rows)).not.toContain("Body");
  });

  it("counts accepted and rejected envelope recipients without exposing addresses or claiming delivery", async () => {
    const receipt = { messageId: "<1@x>", accepted: ["copy@example.test", "private@example.test"], rejected: ["team@example.test"], filed: false };
    const sendMessage = vi.fn(async () => receipt);
    const { rows, call } = await fixture({ sendMessage });
    const answer = await call("EMAIL_SEND_MESSAGE", { to: receipt.rejected, cc: [receipt.accepted[0]], bcc: [receipt.accepted[1]], subject: "Hi", text: "Body" });
    expect(sendMessage).toHaveBeenCalledOnce();
    expect(JSON.parse(answer.content[0]!.text)).toEqual({ account: "me@shop.example", ...receipt });
    expect(rows).toMatchObject([{ tool: { summary: "The outgoing server for me@shop.example accepted 2 recipient(s) and rejected 1. Sent copy not confirmed. Delivery is unconfirmed." } }]);
    expect(JSON.stringify(rows)).not.toContain("@example.test");
  });

  it("a send the outgoing server refuses for good stops sends until the person fixes it; one that may pass doesn't", async () => {
    const server = { host: "smtp.shop.example", port: 587, secure: false };
    let fault: "password" | "no-answer" = "no-answer";
    let calls = 0;
    const { call, service, host } = await fixture({ sendMessage: (async () => { calls++; throw new SendingError(fault, server); }) as never });
    const send = () => call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Hi", text: "Body" });
    const passing = await send();
    expect(passing).toMatchObject({ isError: true });
    expect(passing.content[0]!.text).toContain("smtp.shop.example didn't answer on port 587.");
    expect(service.sendingProblem("me@shop.example")).toBeUndefined();
    fault = "password";
    const lasting = await send();
    expect(lasting.content[0]!.text).toContain("The outgoing server smtp.shop.example:587 refused the password.");
    expect(lasting.content[0]!.text).toContain("Connected apps");
    expect(lasting.content[0]!.text).not.toMatch(/try again/iu);
    expect(service.sendingProblem("me@shop.example")).toContain("refused the password");
    expect(host.capabilities("b1")!.operations.find(row => row.operation === "send-mail")?.reason).toContain("No usable outgoing SMTP");
    expect((await send()).isError).toBe(true);
    expect(calls, "the third send never reached the server").toBe(2);
    expect(host.prompt({ id: "b1", name: "Ada" })).toContain("Sending from me@shop.example doesn't work until the person fixes its outgoing server");
  });

  it.each(["EAI_AGAIN", "ETIMEOUT", "ETIMEDOUT", "ESERVFAIL", "ECONNREFUSED", "EREFUSED"])("a temporary DNS failure (%s) does not disable later sends", async (originalCode) => {
    let calls = 0;
    const { call, service, host, rows } = await fixture({ sendMessage: async (account) => {
      calls++;
      if (calls === 1) throw sendingError(Object.assign(new Error("private resolver detail"), { code: "EDNS", originalCode }), account.smtp!);
      return { messageId: "<1@x>", accepted: ["a@b.example"], rejected: [], filed: false };
    } });
    const send = () => call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Hi", text: "Body" });
    const failed = await send();
    expect(failed.isError).toBe(true);
    expect(failed.content[0]!.text).not.toContain("private resolver detail");
    expect(service.sendingProblem("me@shop.example")).toBeUndefined();
    expect(host.prompt({ id: "b1", name: "Ada" })).not.toContain("doesn't work until the person fixes");
    expect((await send()).isError).toBeUndefined();
    expect(calls).toBe(2);
    expect(rows).toHaveLength(1);
  });

  it("a header can't be smuggled into a send", async () => {
    let sent = 0;
    const { call } = await fixture({ sendMessage: (async () => { sent++; return { messageId: "<1@x>", accepted: [], rejected: [], filed: false }; }) as never });
    expect((await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Hi\r\nBcc: evil@x.example", text: "Body" })).isError).toBe(true);
    expect((await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example\r\nBcc: evil@x.example"], subject: "Hi", text: "Body" })).isError).toBe(true);
    expect(sent, "nothing went").toBe(0);
  });

  it("no answer ever holds the password, even when a call fails", async () => {
    const { call, service } = await fixture({ listMessages: (async () => { throw new EmailError("password", `refused ${PASSWORD}`); }) as never });
    const answer = await call("EMAIL_LIST_MESSAGES");
    expect(JSON.stringify(answer)).not.toContain(PASSWORD);
    expect(answer.content[0]!.text).toContain("request_credential");
    expect(service.status().accounts[0]?.problem, "the Apps card says it needs them").toContain("stopped accepting");
  });

  it("an unconnected turn is told how to ask, and asks for a mailbox by name when there are several", async () => {
    const empty = await fixture({}, undefined, false);
    expect((await empty.call("EMAIL_LIST_MESSAGES")).content[0]!.text).toContain("request_credential");
    expect(empty.marked, "nothing read, nothing marked").toEqual([]);
    const two = await fixture(ALL_READS);
    await two.service.connect({ address: "two@shop.example", password: PASSWORD });
    expect((await two.call("EMAIL_LIST_MESSAGES")).content[0]!.text).toContain("Say which mailbox");
    expect((await two.call("EMAIL_LIST_MESSAGES", { account: "two@shop.example" })).isError).toBeUndefined();
    expect((await two.call("EMAIL_LIST_MESSAGES", { account: "other@shop.example" })).content[0]!.text).toContain("No mailbox other@shop.example");
  });

  it("re-reads the bot on every call: a bot gone or narrowed is refused, before any mail is read", async () => {
    const gone = await fixture(ALL_READS, null);
    expect((await gone.call("EMAIL_LIST_MESSAGES")).content[0]!.text).toBe("This bot no longer exists.");
    expect(gone.marked).toEqual([]);
  });

  it("a read-only bot reads and can't send; a bot with connected apps off gets neither", async () => {
    const reader = { id: "b", name: "Ada", connectorScopes: { apps: { email: "read" as const } } };
    expect(EMAIL_TOOL_NAMES.filter((name) => emailAccess(reader, name).ok)).toEqual(EMAIL_READ_TOOL_NAMES);
    expect(emailAllowedFor({ connectorScopes: { apps: {} } })).toBe(false);
    expect(emailAllowedFor({ connectorScopes: { apps: { gmail: "write" as const } } })).toBe(false);
    expect(emailAllowedFor({ connectorTools: { gmail: { tools: "*" } } })).toBe(false);
    expect(emailAllowedFor({})).toBe(true);
    const list = await (await fixture({}, reader)).host.handle({ method: "tools/list" }, { botId: "b", threadId: "t" }, () => {}) as { tools: Array<{ name: string }> };
    expect(list.tools.map((tool) => tool.name)).toEqual(EMAIL_READ_TOOL_NAMES);
  });

  it("a confined turn still reaches its tools, which the engine asks a person about first", () => {
    expect(outsideRouteRefused("POST", EMAIL_INTERNAL_MCP_PATH)).toBe(false);
  });

  it("each tool says whether it only reads, which is what an engine's normal approval goes by", async () => {
    const { host } = await fixture();
    const { tools } = await host.handle({ method: "tools/list" }, { botId: "b1", threadId: "t1" }, () => {}) as unknown as { tools: Array<{ name: string; annotations: { readOnlyHint: boolean } }> };
    expect(tools.filter((tool) => tool.annotations.readOnlyHint).map((tool) => tool.name)).toEqual(EMAIL_READ_TOOL_NAMES);
    expect(tools.filter((tool) => !tool.annotations.readOnlyHint).map((tool) => tool.name)).toEqual(["EMAIL_SEND_MESSAGE"]);
  });

  it("a turn no longer active is refused before anything runs", async () => {
    const { host, marked } = await fixture(ALL_READS);
    await expect(host.handle({ method: "tools/call", params: { name: "EMAIL_LIST_MESSAGES", arguments: {} } }, { botId: "b1", threadId: "t1" }, () => { throw new Error("ended"); })).rejects.toThrow("ended");
    expect(marked).toEqual([]);
  });

  it("mounts only while a mailbox is connected, and its prompt says how to ask otherwise", async () => {
    const empty = await fixture({}, undefined, false);
    expect(empty.host.integration({ id: "b", name: "A" }, () => "t", "http://127.0.0.1:1")).toBeNull();
    expect(empty.host.prompt({ id: "b", name: "A" })).toContain("credential_id email");
    const { host } = await fixture();
    const mount = host.integration({ id: "b", name: "A" }, () => "cap", "http://127.0.0.1:1")!;
    expect(mount.args.at(-1)).toBe("email");
    expect(mount.env.AI_BOT_MCP_TOKEN_EMAIL).toBe("cap");
    expect(JSON.stringify(mount)).not.toContain(PASSWORD);
    expect(host.prompt({ id: "b", name: "A" })).toContain("me@shop.example");
    expect(host.prompt({ id: "b", name: "A" })).not.toContain(PASSWORD);
    expect(host.prompt({ id: "b", name: "A", connectorScopes: { apps: {} } })).toBe("");
    expect(empty.host.available()).toBe(false);
    expect(host.available()).toBe(true);
  });

  it("a bot with Email turned off is neither given the tools nor told about them", async () => {
    const { host } = await fixture();
    const off = { id: "b", name: "A", toolsOff: ["email"] };
    expect(host.integration(off, () => "cap", "http://127.0.0.1:1")).toBeNull();
    expect(host.prompt(off)).toBe("");
    expect(host.integration({ ...off, toolsOff: ["data", "pages"] }, () => "cap", "http://127.0.0.1:1")).not.toBeNull();
  });
});

const englishReceipt = "The outgoing server for me@shop.example accepted 1 recipient(s) and rejected 0. Sent copy saved. Delivery is unconfirmed.";
it.each([
  ["en", englishReceipt],
  ["zh", "me@shop.example 的发件服务器已接受 1 个收件地址，拒收 0 个。已保存发件副本。最终送达尚未确认。"],
  ["pt-br", englishReceipt],
  ["de", englishReceipt],
])("the send activity uses the conversation's language %s", async (language, summary) => {
  setConversationLanguage(() => language);
  try {
    const { rows, call } = await fixture({ sendMessage: (async () => ({ messageId: "<1@x>", accepted: ["a@b.example"], rejected: [], filed: true })) as never });
    await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Hi", text: "Body" });
    expect(rows[0]).toMatchObject({ tool: { summary } });
    expect(JSON.stringify(rows)).not.toContain("a@b.example");
  } finally { setConversationLanguage(() => undefined); }
});
