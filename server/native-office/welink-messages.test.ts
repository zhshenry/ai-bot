import { expect, test, vi } from "vitest";
import { oldAdapter, useQueryFixture } from "../testing/welink-query.ts";
import { WelinkReadBudget } from "../drivers/welink-read-budget.ts";
import { WelinkCardPages } from "./welink-card-pages.ts";
import { callWelink, welinkHelp, welinkTools } from "./tools.ts";
import { WelinkMessages, WELINK_MESSAGE_OPTIONS } from "./welink-messages.ts";
import { parseWelinkMessages } from "./welink-message-data.ts";

const base = { service: "im", subcommand: "query-history-message", args: ["--user-account", "peer"] };
const epoch = Date.parse("2026-12-09T00:00:00+08:00");
const signal = () => new AbortController().signal;

test("decodes replies and business cards without forwarding vendor payloads or resource URLs", () => {
  const chatInfo = [
    ["CARD_MSG", JSON.stringify({ cardContext: { preMsg: { messageID: "900719925474099301", nameZH: "甲", content: "原话" }, replyMsg: { content: "答复" } }, PcContent: "<internal>" })],
    ["CARD_MSG", JSON.stringify({ title: "标题", digest: "摘要", extraData: "internal" })],
    ["NOTICE_MSG", "公告"], ["IMAGESPAN_MSG", "说明 [image=internal]"], ["PICTURE_MSG", "internal"], ["NEW_MSG", "internal"],
  ].map(([contentType, content], i) => ({ contentType, content, sender: "peer", msgId: String(i + 1), sendTime: 1796745600 }));
  const { items } = parseWelinkMessages(JSON.stringify({ chatInfo }));
  expect(items[0]).toMatchObject({ text: "答复", replyTo: "900719925474099301", quotedText: "甲：原话" });
  expect(items.slice(1).map(i => i.text)).toEqual(["标题\n摘要", "公告", "[图文] 说明", "[图片]", "[暂不支持的消息类型]"]);
  expect(JSON.stringify(items)).not.toContain("internal");
});

test("model input schema allows omitted default pagination and text offsets", () => {
  expect(WELINK_MESSAGE_OPTIONS.required ?? []).not.toContain("offset");
  expect(WELINK_MESSAGE_OPTIONS.required ?? []).not.toContain("limit");
});

function fixture(count = 45) {
  let now = epoch + 1000_000, accountChanged = false, stall = false;
  const data = Array.from({ length: count }, (_, index) => ({ msgId: String(900719925474099300n + BigInt(index)), sender: "peer", serverSendTime: epoch + index * 1000, content: `Message ${index}` }));
  const read = vi.fn(async (command: { args: string[] }) => {
    const args = command.args, get = (key: string) => args[args.indexOf(key) + 1];
    const anchor = args.includes("--message-id") ? get("--message-id") : "0", newer = args.includes("--query-direction") && get("--query-direction") === "1";
    const candidates = data.filter(item => anchor === "0" || (newer ? BigInt(item.msgId) >= BigInt(anchor!) : BigInt(item.msgId) <= BigInt(anchor!))).sort((a, b) => BigInt(a.msgId) < BigInt(b.msgId) ? newer ? -1 : 1 : newer ? 1 : -1);
    const items = stall ? data.slice(0, 20).reverse() : candidates.slice(0, Number(get("--query-count")));
    return { output: JSON.stringify({ resultCode: 0, respData: { chatInfo: items, hasMore: stall || items.length < candidates.length } }), partial: false };
  });
  const check = vi.fn(async () => { if (accountChanged) throw new Error("account changed"); });
  const reader = new WelinkMessages({ read, check, account: "owner" }, () => now);
  return { data, read, check, reader, call: (messages?: Record<string, unknown>, command = base) => reader.call({ ...command, ...(messages ? { messages } : {}) }, signal()), advance: () => { now += 11 * 60_000; }, changeAccount: () => { accountChanged = true; }, stall: () => { stall = true; } };
}

test("only upgraded readers advertise targets on the existing command", context => {
  context.onTestFinished(useQueryFixture(oldAdapter, "1.0.0"));
  const old = welinkTools();
  expect(JSON.stringify([old, welinkHelp()])).not.toContain("targets");
  useQueryFixture();
  const tools = welinkTools();
  expect(tools.map(tool => tool.name)).toEqual(old.map(tool => tool.name));
  expect(JSON.stringify([tools, welinkHelp()])).not.toContain("check-conversations");
  expect(tools.find(tool => tool.name === "WELINK_READ")?.inputSchema).toMatchObject({
    properties: { messages: { properties: { targets: { maxItems: 20 }, mode: { enum: ["latest", "history", "incremental"] } } } },
  });
});

test("a dated batch counts filtered pages against its native page limit", async context => {
  context.onTestFinished(useQueryFixture());
  const readRange = async (count: number) => {
    const f = fixture(count);
    const result = await new WelinkReadBudget().run("account", "WELINK_READ", {
      service: "im", subcommand: base.subcommand,
      messages: { targets: ["user:peer"], mode: "history", start: new Date(epoch).toISOString(), end: new Date(epoch + 5000).toISOString() },
    }, signal(), async args => ({ ok: true, text: JSON.stringify(await f.reader.call(args)) }));
    return { result: JSON.parse(result.text), calls: f.read.mock.calls.length };
  };
  expect(await readRange(45)).toMatchObject({ calls: 8, result: { coverage: { complete: false, reason: "page-limit" } } });
  const short = await readRange(9);
  expect(short.result.coverage.complete).toBe(true);
  expect(short.result.chats[0].items.map((item: { preview: string }) => item.preview)).toEqual([4, 3, 2, 1, 0].map(i => "Message " + i));
}, 15_000);

test("card pagination rechecks access, turn, account and expiry and rejects forward queries", async () => {
  const pages = new WelinkCardPages(), f = fixture();
  const owner = { botId: "bot", threadId: "thread", turnId: "turn", interactive: true };
  const first: Record<string, unknown> = { ...await f.call(), queryStartedAt: Date.now() };
  const read = (who = owner, allowed = () => true) => pages.read(who, String(first.queryId), String(first.nextCursor), true, signal(), allowed);
  pages.remember(owner, f.reader, { ...base, args: [...base.args, "--query-direction=01"] }, first);
  expect(await read()).toBeUndefined();
  pages.remember(owner, f.reader, base, first);
  expect(await read({ ...owner, turnId: "other" })).toBeUndefined();
  expect(await read({ ...owner, botId: "other" })).toBeUndefined();
  expect(await read(owner, () => false)).toBeUndefined();
  expect(f.read).toHaveBeenCalledTimes(1);
  let permitted = true;
  expect(await read(owner, () => { const was = permitted; permitted = false; return was; })).toBeUndefined();
  f.changeAccount();
  await expect(read()).rejects.toThrow("account changed");
  pages.clear();
  pages.remember(owner, f.reader, base, { ...first, queryStartedAt: Date.now() - 610_000 });
  expect(await read()).toBeUndefined();
});

test("identifies only the exact bound sender in history previews", async () => {
  const f = fixture(2);
  f.data[1]!.sender = "owner";
  const result = await f.call();
  expect(result.items).toMatchObject([{ sender: "owner", isSelf: true }, { sender: "peer" }]);
  expect((result.items as unknown[])[1]).not.toHaveProperty("isSelf");
});

test("keeps complete verified message JSON for structured paging instead of cutting it mid-record", async () => {
  const body = "消息正文".repeat(15000);
  const raw = JSON.stringify({ resultCode: 0, respData: { chatInfo: [{ msgId: "900719925474099301", sender: "peer", serverSendTime: 1796774400000, content: body }] } });
  const runner = { run: async (args: string[]) => args[0] === "auth" ? "UID: owner\nUser Token: valid" : raw };
  const result = await callWelink(runner, "owner", "WELINK_READ", { service: "im", subcommand: "query-history-message", args: ["--user-account", "peer"] }, new AbortController().signal);
  expect(result).toMatchObject({ partial: false });
  expect(JSON.parse(result.output!).respData.chatInfo[0].content).toBe(body);
});

test("normalizes native numeric IDs without losing precision and rejects bad envelopes instead of inventing an empty page", () => {
  const raw = `{"resultCode":0,"respData":{"chatInfo":[{"msgId":900719925474099301,"sender":"peer","sendTime":1796745600,"content":"hello"}]}}`;
  expect(parseWelinkMessages(raw).items[0]).toMatchObject({ id: "900719925474099301", time: 1796745600000, text: "hello" });
  expect(() => parseWelinkMessages('{"resultCode":403,"data":[]}')).toThrow("not successful");
  expect(() => parseWelinkMessages('{"data":{"unexpected":[]}}')).toThrow("Unsupported");
  expect(parseWelinkMessages('{"resultCode":0,"respData":{"msgTotalCount":0,"maxMsgId":0}}').items).toEqual([]);
});

test("preserves reply and mention meaning while irrelevant wrapper changes do not create a new content version", () => {
  const row = { msgId: "900719925474099301", sender: "peer", sendTime: 1796745600, content: { text: "Please review" }, replyToMsgId: "900719925474099300", atAccountList: ["owner"], atAll: true };
  const parse = (value: unknown) => parseWelinkMessages(JSON.stringify({ resultCode: 0, respData: { chatInfo: [value] } })).items[0]!;
  const original = parse(row);
  expect(original).toMatchObject({ replyTo: row.replyToMsgId, mentions: ["owner"], atAll: true, text: "Please review" });
  expect(parse({ ...row, content: { text: "Please review", displayCache: "changed" } }).version).toBe(original.version);
  expect(parse({ ...row, atAll: false }).version).not.toBe(original.version);
});

test("returns twenty previews, a fixed snapshot and an honest continuation across inclusive native page boundaries", async () => {
  const f = fixture(), first = await f.call();
  expect(first.items).toHaveLength(20); expect(first.coverage).toMatchObject({ complete: false });
  expect(first.items).not.toEqual(expect.arrayContaining([expect.objectContaining({ text: expect.any(String) })]));
  const ids: string[] = [], pages: Record<string, unknown>[] = []; let page = first;
  for (let turns = 0; turns < 10; turns++) {
    pages.push(page); ids.push(...(page.items as Array<{ id: string }>).map(item => item.id));
    if (!page.nextCursor) break;
    page = await f.call({ cursor: page.nextCursor });
  }
  expect(new Set(ids).size).toBe(45); expect(ids).toHaveLength(45); expect(page.coverage).toMatchObject({ complete: true });
  const before = f.read.mock.calls.length;
  expect(await f.call({ cursor: first.nextCursor })).toEqual(pages[1]); expect(f.read).toHaveBeenCalledTimes(before);
  expect(f.read.mock.calls.slice(1).every(([command]) => command.args.includes("--message-id"))).toBe(true);
});

test("a long message can be read in full by its exact 64-bit reference without rereading the platform", async () => {
  const f = fixture(1); f.data[0]!.content = "完整正文🙂".repeat(6000);
  const first = await f.call(), ref = (first.items as Array<{ ref: string }>)[0]!.ref;
  const parts: string[] = []; let offset = 0;
  for (;;) {
    const page = await f.call({ read: ref, offset }); parts.push(String(page.text));
    expect(String(page.text).length).toBeLessThanOrEqual(2000);
    if (page.nextOffset === null) break;
    offset = Number(page.nextOffset);
  }
  expect(parts.join("")).toBe(f.data[0]!.content); expect(f.read).toHaveBeenCalledTimes(1);
});

test("an explicit refresh reveals edits and new messages while old cursors keep their captured content", async () => {
  const f = fixture(25), old = await f.call();
  const before = (old.items as Array<{ id: string; version: string }>)[0]!;
  f.data.at(-1)!.content = "edited beyond an unchanged title";
  f.data.push({ msgId: "900719925474099399", sender: "peer", serverSendTime: epoch + 500_000, content: "arrived later" });
  expect(await f.call()).toEqual(old);
  const fresh = await f.call({ refresh: true });
  expect((fresh.items as Array<{ id: string }>)[0]!.id).toBe("900719925474099399");
  expect((fresh.items as Array<{ id: string; version: string }>).find(item => item.id === before.id)!.version).not.toBe(before.version);
  const older = await f.call({ cursor: old.nextCursor });
  expect((older.items as Array<{ id: string }>).some(item => item.id === "900719925474099399")).toBe(false);
});

test("advances past empty pages outside the requested day and stops at the range", async () => {
  const f = fixture(55);
  const result = await f.call({ start: new Date(epoch).toISOString(), end: new Date(epoch + 5000).toISOString() });
  expect(f.read).toHaveBeenCalledTimes(3);
  expect(result.items).toHaveLength(5);
  expect(result.coverage).toMatchObject({ complete: true, observed: 5 });
});

test("uses the requested date range and reports when the native older boundary is reached", async () => {
  const f = fixture(50), range = { start: new Date(epoch + 20_000).toISOString(), end: new Date(epoch + 50_000).toISOString() };
  const ids: string[] = []; let page = await f.call(range);
  for (let turns = 0; turns < 10; turns++) {
    ids.push(...(page.items as Array<{ id: string }>).map(item => item.id));
    if (!page.nextCursor) break;
    page = await f.call({ ...range, cursor: page.nextCursor });
  }
  expect(ids).toHaveLength(30); expect(new Set(ids).size).toBe(30); expect(page.coverage).toMatchObject({ complete: true, reason: "range-boundary" });
});

test("preserves the initial explicit anchor and also advances newer-direction cursors", async () => {
  const f = fixture(45), command = { ...base, args: [...base.args, "--message-id", "900719925474099305", "--query-direction", "1"] };
  let page = await f.call(undefined, command); const ids: string[] = [];
  expect((page.items as Array<{ id: string }>)[0]!.id).toBe("900719925474099305");
  for (let count = 0; count < 6; count++) { ids.push(...(page.items as Array<{ id: string }>).map(item => item.id)); if (!page.nextCursor) break; page = await f.call({ cursor: page.nextCursor }, command); }
  expect(new Set(ids).size).toBe(40); expect(ids).toHaveLength(40); expect(page.coverage).toMatchObject({ complete: true });
});

test("a native cursor that stops advancing is partial rather than a fabricated history end", async () => {
  const f = fixture(20); f.stall(); const first = await f.call();
  const next = await f.call({ cursor: first.nextCursor });
  expect(next.items).toEqual([]); expect(next.coverage).toMatchObject({ complete: false, reason: "cursor-stalled" }); expect(next.nextCursor).toBeNull();
});

test("cached reads still verify the account, query identity and expiry", async () => {
  const f = fixture(), first = await f.call(), ref = (first.items as Array<{ ref: string }>)[0]!.ref;
  await expect(f.call({ read: ref }, { ...base, args: ["--user-account", "another"] })).rejects.toThrow("another conversation");
  f.changeAccount(); await expect(f.call({ read: ref })).rejects.toThrow("account changed");
  const other = fixture(), saved = await other.call(); other.advance();
  await expect(other.call({ cursor: saved.nextCursor })).rejects.toThrow("expired");
  await expect(fixture().call({ read: ref })).rejects.toThrow("expired");
});

test("preview byte shaping never advances past a record that was not returned", async () => {
  const f = fixture(45); for (const item of f.data) item.content = "长正文".repeat(1000);
  let page = await f.call({ limit: 50 }); const ids: string[] = [];
  for (let count = 0; count < 10; count++) { expect(JSON.stringify(page).length).toBeLessThan(8000); ids.push(...(page.items as Array<{ id: string }>).map(item => item.id)); if (!page.nextCursor) break; page = await f.call({ limit: 50, cursor: page.nextCursor }); }
  expect(ids).toHaveLength(45); expect(new Set(ids).size).toBe(45);
});

test("rejects ambiguous targets, unsupported options and cross-mode arguments before platform access", async () => {
  const f = fixture();
  for (const args of [["--user-account", "peer", "--group-id", "12"], ["--env", "prod"], ["--user-account", "peer", "--query-count", "500"]]) await expect(f.call(undefined, { ...base, args })).rejects.toThrow();
  expect(f.read).not.toHaveBeenCalled();
});

test("concurrent native continuations share one fetch and preserve the observed count", async () => {
  const f = fixture(45), first = await f.call();
  const pages = await Promise.all([f.call({ cursor: first.nextCursor }), f.call({ cursor: first.nextCursor })]);
  expect(pages[0]).toEqual(pages[1]); expect(f.read).toHaveBeenCalledTimes(2);
  expect(pages[0]!.coverage).toMatchObject({ observed: 39 });
});

test("new connections cannot mistake a recycled internal handle for an old cursor", async () => {
  const one = fixture(), two = fixture(); const first = await one.call(); await two.call();
  await expect(two.call({ cursor: first.nextCursor })).rejects.toThrow("expired");
});

test("corrects only unambiguous count flags and rejects ambiguous queries before any read", async context => {
  context.onTestFinished(useQueryFixture());
  const calls: string[][] = [];
  const client = new WelinkMessages({ check: async () => {}, read: async command => {
    calls.push(command.args);
    return { partial: false, output: JSON.stringify(command.subcommand === "query-history-message" ? { chatInfo: [], hasMore: false } : { data: { conversation_info: [] } }) };
  } });
  const recent = { service: "im", subcommand: "query-recent-conversation" };
  await client.call({ ...recent, args: ["--query-count=20"] });
  await client.call({ ...base, args: [...base.args, "--count", "5"] });
  for (const args of [["--count", "2", "--query-count=3"], ["--count=1e1"], ["--count"], ["--count=0"], ["--count=2", "--count=2"], base.args]) {
    await expect(client.call({ ...recent, args })).rejects.toMatchObject({ code: "invalid_arguments", message: expect.stringContaining("--count") });
  }
  expect(calls).toEqual([["--count", "20"], [...base.args, "--query-count", "5"]]);
});

test("recent conversations remain a bounded list and do not claim all history was read", async () => {
  const read = vi.fn(async () => ({ output: JSON.stringify({ data: { conversation_info: [{ target_account: "peer", native_name: "Peer", recent_conversation_type: "CHAT_TYPE_P2P_MSG" }, { group_id: "900719925474099301", group_name: "Team", recent_conversation_type: "CHAT_TYPE_GROUP_MSG" }] } }), partial: false }));
  const client = new WelinkMessages({ read, check: async () => {} });
  expect(await client.call({ service: "im", subcommand: "query-recent-conversation" }, signal())).toMatchObject({ kind: "welink-conversations", items: [{ id: "peer", group: false }, { id: "900719925474099301", group: true }], coverage: { complete: false } });
});
