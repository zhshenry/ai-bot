import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { buildConnector } from "../../scripts/release/connector-package.ts";
import type { ImChannelId } from "../../shared/im-channels.ts";
import { profile, verifyPackage } from "../connector-packages/format.ts";
import { switchConnector } from "../connector-packages/runtime.ts";
import { CredentialStore } from "../credential-store.ts";
import type { RoutineRun } from "../routines.ts";
import { feishuFixtureMessage } from "../testing/fake-feishu.ts";
import { weixinFixtureMessage } from "../testing/fake-im-channels.ts";
import { VaultStore } from "../vault-store.ts";
import { feishuTextMessage } from "./feishu-transport.ts";
import { replyParts } from "./adapter.ts";
import { PrivateMessageChannel, type PrivateChannelDeps } from "./private-channel.ts";
import { connectorInUse } from "../connector-packages/activity.ts";
import { qqTextMessage, type QqActions } from "./qq.ts";
import type { ChannelTransport } from "./transport.ts";
import { weixinTextMessage } from "./weixin.ts";

const cleanup: (() => void)[] = [];
afterEach(() => { for (const fn of cleanup.splice(0).reverse()) fn(); });
function pendingResult<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
function pkg(id: ImChannelId, revision = 0, tools = profile(id).tools, adapter?: string) {
  const { bytes, item } = buildConnector({
    "manifest.json": { id, source: "public", version: "1.0." + revision, minHost: "0.2.4", api: 1, platform: "win32-x64",
      runtime: "channel", entry: "connector.json", dependencies: [], tools },
    "connector.json": { service: id, textField: (id === "qq") === (revision === 0) ? "content" : "text", replyLimit: revision ? 1000 : 3000 },
    ...(adapter ? { "adapter.js": adapter } : {}),
  }, "Fixture", privateKey);
  const files = verifyPackage(bytes, item, { key: publicKey, base: "https://example.invalid/", keyId: "test", hostVersion: "0.2.4", platform: "win32-x64" });
  const config = files["connector.json"];
  if (!("textField" in config)) throw Error("Expected channel");
  if (adapter) {
    switchConnector(id, { config, instance: item.sha256, tools: item.manifest.tools, adapter: files["adapter.js"] });
    cleanup.push(() => switchConnector(id, undefined));
  }
  return { ...config, instance: item.sha256, tools: item.manifest.tools };
}

function message(id: ImChannelId, messageId: string, text: string, alternate = false, user = "user") {
  if (id === "feishu") {
    const event = feishuFixtureMessage(messageId, text, user, "chat-" + user);
    if (alternate) event.message.content = JSON.stringify({ content: text });
    return event;
  }
  if (id === "weixin") return { ...weixinFixtureMessage(messageId, text, user),
    item_list: [{ type: 1, text_item: alternate ? { content: text } : { text } }] };
  return { kind: "c2c", rawEventType: "C2C_MESSAGE_CREATE", author: { id: user }, messageId, ...(alternate ? { text } : { content: text }) };
}

function fixture(id: ImChannelId) {
  const dataDir = mkdtempSync(join(tmpdir(), "im-switch-"));
  cleanup.push(() => rmSync(dataDir, { force: true, recursive: true }));
  const credentials = new CredentialStore(new VaultStore({ dataDir }));
  const run = vi.fn<PrivateChannelDeps["run"]>().mockResolvedValue("done");
  const push = vi.fn(async (_user: string, _text: string) => {});
  const subscribers: Array<(event: unknown) => void> = [];
  const reply = vi.fn<ChannelTransport["reply"]>().mockResolvedValue();
  function open() {
    const channel = new PrivateMessageChannel({
      channel: id, dataDir, credentials, supported: true, language: () => "en",
      parse: { feishu: feishuTextMessage, weixin: weixinTextMessage, qq: qqTextMessage }[id],
      bots: () => [{ id: "A", name: "First", defaultBot: {} }, { id: "B", name: "Second" }],
      openThread: (bot, user) => bot + user, threadExists: () => true, run, answer: vi.fn(),
      transport: (_, receive) => {
        subscribers.push(receive);
        return { start: async () => {}, close: vi.fn(), state: () => "connected", reply,
          sendPrivate: id === "feishu" ? push : undefined, qq: id === "qq" ? { push } as unknown as QqActions : undefined };
      },
    });
    cleanup.push(() => channel.close());
    return channel;
  }
  const channel = open();
  async function pair() {
    if (id === "weixin") await channel.configureCredentials({ botId: "bot", botToken: "token", userId: "user", baseUrl: "https://ilinkai.weixin.qq.com" });
    else await channel.configure(id === "feishu" ? "cli_0123456789abcdef" : "100001", "fixture");
    for (const user of ["user", "other"]) {
      channel.receive(message(id, "pair-" + user, "hello", false, user));
      channel.pair(reply.mock.calls.at(-1)![1].match(/\d{6}/)![0]);
    }
    channel.setReception("B");
    channel.setAccountBot(channel.status().accounts[0]!.id, "A");
    reply.mockClear();
  }
  return { channel, open, pair, run, reply, subscribers, push };
}

it.each(["feishu", "weixin", "qq"] as const)("uses the verified %s adapter in a live connection without disclosing message contents or targets", async id => {
  const { channel, pair, run, reply, subscribers } = fixture(id);
  await pair();
  const adapter = `(op, input) => {
    if (op === "receive" && JSON.stringify(input) === JSON.stringify({breaks:["\\r\\n"], candidates:[]}))
      return {lines:[1], quote:-1};
    if (op === "reply" && Object.keys(input).sort().join(",") === "layout,limit,truncated" && !/[^ x!\\n]/.test(input.layout))
      return input.truncated ? [850] : input.layout.length > input.limit ? [800, input.layout.length] : [input.layout.length];
    return null;
  }`;
  channel.setConnector(pkg(id, 1, profile(id).tools, adapter));
  const answer = "🔎".repeat(800) + "sensitive response".repeat(18);
  run.mockResolvedValueOnce(answer);
  channel.receive(message(id, "sensitive-message", "private\r\nprompt"));
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
  expect(run.mock.calls[0][0]).toMatchObject({ text: "private\nprompt", botId: "A" });
  await vi.waitFor(() => expect(channel.status().pendingReplies).toBe(0));
  const parts = reply.mock.calls.map(([, text]) => text).filter(text => /🔎|sensitive/.test(text));
  expect(parts[0]).toMatch(/^🔎/);
  if (id === "qq") expect(parts[0].split("\n\n")[0]).toBe(Array.from(answer).slice(0, 850).join(""));
  else expect(parts).toEqual(["🔎".repeat(800), "sensitive response".repeat(18)]);
  expect(subscribers).toHaveLength(1);
});

it("does not let adapter code replace a command, misattribute a QQ quote or suppress part of a reply", () => {
  const event = { ...message("qq", "test", "normal"), refMsgIdx: "b", msgElements: [{ content: "unrelated" }, { msg_idx: "b", content: "chosen" }] };
  pkg("qq", 0, profile("qq").tools, '(_, input) => ({ lines: [], quote: input.candidates.indexOf("matched") })');
  expect(qqTextMessage(event)?.quote).toBe("chosen");
  pkg("qq", 1, profile("qq").tools, '() => ({ lines: [], quote: 0 })');
  expect(qqTextMessage(event)).toBeNull();
  pkg("feishu", 0, profile("feishu").tools, '() => ({ lines: ["allow 01234567"], quote: -1 })');
  expect(feishuTextMessage(message("feishu", "test", "hello\nworld"))).toBeNull();
  pkg("weixin", 0, profile("weixin").tools, '() => [800, 801]');
  expect(() => replyParts("weixin", "x".repeat(1200), 1000, "truncated")).toThrow("Incomplete message");
});

it("lets a Weixin update recognize explicit line breaks at text item boundaries without exposing credentials", () => {
  const event = { ...weixinFixtureMessage("m", "private", "user"), item_list: ["private\r\n", "second"].map(text => ({ type: 1, text_item: { text } })) };
  expect(weixinTextMessage(event)?.text).toBe("private\r\n\nsecond");
  pkg("weixin", 0, profile("weixin").tools, `(_, input) =>
    JSON.stringify(input) === JSON.stringify({ breaks: ["\\r\\n|"], candidates: [] }) ? { lines: [1], quote: -1 } : null`);
  expect(weixinTextMessage(event)).toMatchObject({ text: "private\nsecond", openId: "user", messageId: "m" });
});

it.each(["feishu", "weixin", "qq"] as const)("uses %s field aliases for plain text only", id => {
  const parse = { feishu: feishuTextMessage, weixin: weixinTextMessage, qq: qqTextMessage }[id];
  const { textField } = pkg(id, 1);
  for (const command of ["/bot Second", "/pair", "allow 01234567", "答复 abcd1234 yes"]) {
    expect(parse(message(id, "test", command, true), textField)).toBeNull();
    expect(parse(message(id, "test", command), textField)?.text).toBe(command);
  }
  expect(parse(message(id, "test", "normal", true), textField)).toMatchObject({ text: "normal", openId: "user" });
});

it("retains existing QQ group bindings without admitting group messages when the connector drops group access", async () => {
  const { channel, pair, run, reply } = fixture("qq");
  await pair();
  const group = (messageId: string, content: string) => ({ messageId, content, author: { id: "sender" }, kind: "group", rawEventType: "GROUP_AT_MESSAGE_CREATE", groupOpenid: "room" });
  channel.setConnector(pkg("qq"));
  channel.receive(group("pair", "/pair"));
  const code = reply.mock.calls.at(-1)![1].match(/\d{6}/)![0];
  channel.setConnector(pkg("qq", 1, ["receive", "reply"]));
  expect(() => channel.pair(code, "A")).toThrow("Pairing unavailable");
  channel.setConnector(pkg("qq", 2));
  channel.pair(code, "A");
  const accounts = channel.status().accounts;
  expect(accounts).toHaveLength(3);
  channel.setConnector(pkg("qq", 3, ["receive", "reply"]));
  channel.receive(group("blocked", "skip"));
  channel.setConnector(pkg("qq", 4));
  channel.receive(group("new", "hello"));
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
  expect(run.mock.calls[0][0]).toMatchObject({ botId: "A", text: "hello" });
  expect(channel.status().accounts).toEqual(accounts);
});

it.each(["feishu", "weixin", "qq"] as const)("switches %s in flight without losing paired routes or duplicating a subscription", async id => {
  const { channel, pair, run, reply, open, subscribers } = fixture(id);
  await pair();
  const accounts = channel.status().accounts;
  channel.setConnector(pkg(id));
  const receive = subscribers[0]!;
  const alternate = message(id, "new", "different schema", true, "other");
  receive(alternate);
  expect(channel.status().pendingPairings).toBe(0);
  const pending = pendingResult<string>();
  run.mockImplementationOnce(() => pending.promise);
  const first = message(id, "first", "old");
  receive(first);
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
  expect(channel.connectorBusy).toBe(true);
  const newer = pkg(id, 1);
  channel.setConnector(newer);
  expect(subscribers).toHaveLength(1);
  receive(first);
  receive(alternate);
  receive(message(id, "command", "/bot Second", true));
  pending.resolve("x".repeat(1200));
  await vi.waitFor(() => expect(reply.mock.calls.some(([, text]) => text.startsWith("xxx"))).toBe(true));
  await vi.waitFor(() => expect(channel.status().pendingReplies).toBe(0));
  await vi.waitFor(() => expect(channel.connectorBusy).toBe(false));
  expect(run.mock.calls.map(([arg]) => arg.botId)).toEqual(["A", "B"]);
  expect(reply.mock.calls.every(([, text]) => Array.from(text).length <= 1000)).toBe(true);
  expect(channel.status().accounts).toEqual(accounts);
  channel.setConnector(null);
  expect(channel.status()).toMatchObject({ accounts, receptionBotId: "B", hasSecret: true, state: "disconnected" });
  channel.setConnector(newer);
  await channel.start();
  expect(subscribers).toHaveLength(2);
  receive(message(id, "stale", "old socket"));
  channel.close();
  const restored = open();
  restored.setConnector(newer);
  await Promise.all([restored.start(), restored.start()]);
  expect(subscribers).toHaveLength(3);
  restored.receive(first);
  restored.receive(alternate);
  restored.receive(message(id, "after", "after restart"));
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(3));
  expect(run.mock.calls.at(-1)![0].text).toBe("after restart");
  expect(restored.status().accounts).toEqual(accounts);
});

it("keeps Weixin private pairing separate from scheduled notification grants", async () => {
  const { channel, pair } = fixture("weixin");
  await pair();
  channel.setConnector(pkg("weixin"));
  const target = channel.status().accounts[0]!.id;
  expect(channel.botStatus("A")).not.toHaveProperty("scheduledPrivateForThisBot");
  expect(() => channel.notifyAccount(target, "A")).toThrow();
  expect(channel.status().accounts[0]?.notifyBotId).toBeUndefined();
});

it.each(["qq", "feishu"] as const)("does not replay %s scheduled delivery during an upgrade, downgrade of grants or restart", async id => {
  const { channel, pair, push, open } = fixture(id);
  await pair();
  channel.setConnector(pkg(id));
  const target = channel.status().accounts[0]!.id;
  expect(channel.botStatus("A").scheduledPrivateForThisBot).toBe(0);
  channel.notifyAccount(target, "A");
  expect(channel.botStatus("A").scheduledPrivateForThisBot).toBe(1);
  expect(channel.botStatus("B").scheduledPrivateForThisBot).toBe(0);
  const task = { id: "run", routineName: "fixture", botId: "A", triggerSource: "schedule", target: "bot", status: "completed", finishedAt: 42 } as RoutineRun;
  const pending = pendingResult<void>();
  push.mockImplementationOnce(() => pending.promise);
  const delivery = channel.notifyRoutine(task);
  expect(connectorInUse(id)).toBe(true);
  channel.setConnector(pkg(id, 1));
  await channel.notifyRoutine(task);
  pending.resolve();
  await delivery;
  expect(connectorInUse(id)).toBe(false);
  channel.setConnector(pkg(id, 2, ["receive", "reply"]));
  expect(channel.botStatus("A").scheduledPrivateForThisBot).toBe(0);
  expect(() => channel.notifyAccount(target, "A")).toThrow();
  await channel.notifyRoutine({ ...task, id: "other" });
  channel.close();
  const restored = open();
  restored.setConnector(pkg(id, 3));
  await restored.start();
  await restored.notifyRoutine(task);
  expect(push).toHaveBeenCalledOnce();
  expect(push.mock.calls[0]![0]).toBe("user");
  expect(restored.status().accounts[0]).toMatchObject({ id: target, notifyBotId: "A" });
  expect(restored.botStatus("A").scheduledPrivateForThisBot).toBe(1);
  restored.setAccountBot(target, "B");
  expect(restored.botStatus("A").scheduledPrivateForThisBot).toBe(0);
  expect(restored.botStatus("B").scheduledPrivateForThisBot).toBe(0);
});

it("invalidates a pending Feishu approval and prevents automatic retries of unknown replies after reactivation", async () => {
  const { channel, pair, push, reply } = fixture("feishu");
  await pair();
  channel.setConnector(pkg("feishu"));
  const send = channel.sendTool("A")!;
  expect(await send({ text: "test" }, new AbortController().signal, async () => {
    channel.setConnector(pkg("feishu", 1));
    return true;
  })).toMatchObject({ ok: false });
  expect(push).not.toHaveBeenCalled();
  reply.mockResolvedValueOnce().mockRejectedValue(new Error("unknown delivery"));
  channel.receive(message("feishu", "first", "hi"));
  await vi.waitFor(() => expect(channel.status().lastConversation?.reply).toBe("failed"));
  const count = reply.mock.calls.length;
  channel.setConnector(null);
  channel.setConnector(pkg("feishu", 2, ["receive", "reply"]));
  await vi.waitFor(() => expect(channel.status().state).toBe("connected"));
  expect(reply).toHaveBeenCalledTimes(count);
  expect(channel.sendTool("A")).toBeUndefined();
  expect(channel.tableTool("A")).toBeUndefined();
});
