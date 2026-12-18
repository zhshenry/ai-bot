import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CredentialStore } from "../credential-store.ts";
import { VaultStore, LOGINS_FILE } from "../vault-store.ts";
import { feishuFixtureMessage, startFakeFeishu } from "../testing/fake-feishu.ts";
import { PrivateMessageChannel, type PrivateChannelDeps } from "./private-channel.ts";
import { createFeishuTransport, feishuTextMessage } from "./feishu-transport.ts";
import { FeishuLogin } from "./feishu-login.ts";

const clean: Array<() => void | Promise<void>> = [], appId = "cli_0123456789abcdef";
afterEach(async () => { for (const close of clean.splice(0).reverse()) await close(); });
function fixture(over: Partial<PrivateChannelDeps> = {}) {
  const dir = over.dataDir ?? mkdtempSync(join(tmpdir(), "ai-bot-feishu-"));
  if (!over.dataDir) clean.push(() => rmSync(dir, { recursive: true, force: true }));
  const replies: Array<{ id: string; text: string; uuid: string }> = [];
  const run = vi.fn<PrivateChannelDeps["run"]>().mockResolvedValue("fixture answer"), answer = vi.fn<PrivateChannelDeps["answer"]>().mockResolvedValue();
  const transport = { sendPrivate: vi.fn(async (_id: string, _text: string, _uuid: string) => {}), start: vi.fn(async () => {}), close: vi.fn(), state: () => "connected" as const, reply: vi.fn(async (id: string, text: string, uuid: string) => { replies.push({ id, text, uuid }); }) };
  const openThread = vi.fn((botId: string, openId: string) => `${botId}-${openId}`);
  const credentials = new CredentialStore(new VaultStore({ dataDir: dir }));
  const channel = new PrivateMessageChannel({ channel: "feishu", parse: feishuTextMessage, dataDir: dir, credentials, supported: true, bots: () => [{ id: "main", name: "Main", defaultBot: {} }, { id: "second", name: "Second" }], openThread, threadExists: () => true, run, answer, language: () => "en", transport: () => transport, ...over });
  clean.push(() => channel.close());
  return { dir, channel, replies, run, answer, transport, openThread, credentials };
}
it("isolates persisted grants by app, bot, private sender and active inbound turn", async () => {
  const f = fixture();
  await f.channel.configureCredentials({ appId, appSecret: "fixture-secret" }, "ou_fixture");
  const accountId = f.channel.status().accounts[0]!.id;
  const input = { url: "https://test.feishu.cn/base/fixtureBase?table=tblDemo", botId: "main", name: "Roadmap", accountId, appId, writable: true };
  const fake = vi.spyOn(globalThis, "fetch").mockImplementation(async url => Response.json(String(url).endsWith("/internal")
    ? { code: 0, tenant_access_token: "fixture-token" } : { code: 0, data: { has_more: false } }));
  try {
    await expect(f.channel.grantTable({ ...input, botId: "second" })).rejects.toThrow();
    await expect(f.channel.grantTable({ ...input, appId: "other" })).rejects.toThrow();
    expect(fake).not.toHaveBeenCalled();
    await f.channel.grantTable(input);
    const handle = f.channel.status().tables![0]!.id;
    expect(f.channel.tableTool("main")).toBeDefined();
    expect(f.channel.tableTool("second")).toBeUndefined();
    expect(f.channel.tableTool("main", { threadId: "main-ou_fixture", sendId: "feishu:msg" })).toBeUndefined();
    f.run.mockImplementationOnce(async ({ threadId, sendId }) => {
      expect(f.channel.tableTool("main", { threadId, sendId })).toBeDefined();
      expect(f.channel.tableTool("main", { threadId, sendId: "feishu:other" })).toBeUndefined();
      expect(f.channel.tableTool("main", { threadId: "other", sendId })).toBeUndefined();
      return "tested";
    });
    f.channel.receive(feishuFixtureMessage("msg", "check"));
    await vi.waitFor(() => expect(f.replies.some(item => item.text === "tested")).toBe(true));
    f.channel.close();
    const restored = fixture({ dataDir: f.dir, credentials: f.credentials });
    expect(restored.channel.status().tables?.[0]?.id).toBe(handle);
    const old = restored.channel.tableTool("main")!;
    restored.channel.revokeTable(handle);
    expect((await old({ action: "query", table: handle }, new AbortController().signal, async () => true)).ok).toBe(false);
    await restored.channel.grantTable(input);
    await restored.channel.configure("cli_1234567890abcdef", "different-secret");
    expect(restored.channel.status().tables).toEqual([]);
  } finally { fake.mockRestore(); }
});

async function registrationFixture() {
  const f = fixture();
  const login = new FeishuLogin(f.channel);
  const { defaultHttpInstance } = await import("@larksuiteoapi/node-sdk");
  const requests = vi.spyOn(defaultHttpInstance, "post").mockRejectedValue(Error("Unexpected registration request"));
  clean.push(() => { login.cancel(); requests.mockRestore(); });
  const begin = { device_code: "private-device", verification_uri_complete: "https://accounts.feishu.cn/test", interval: 0.05, expires_in: 30 };
  const success = { client_id: appId, client_secret: "qr-secret", user_info: { open_id: "ou_fixture" } };
  return { ...f, login, requests, begin, success };
}

it("registers via SDK, pairs only the scanner, pins their chat and respects revocation", async () => {
  const f = await registrationFixture();
  f.channel.setReception("second");
  f.requests.mockResolvedValueOnce(f.begin).mockResolvedValueOnce({ error: "authorization_pending" }).mockResolvedValueOnce(f.success);
  await f.login.start();
  await vi.waitFor(() => expect(f.login.status().image).toMatch(/^data:image\/gif;base64,/), { interval: 5 });
  expect(JSON.stringify(f.login.status())).not.toContain("private-device");
  await vi.waitFor(() => expect(f.login.status().state).toBe("confirmed"));
  expect(f.login.status().image).toBeUndefined();
  expect(f.channel.status()).toMatchObject({ state: "connected", accounts: [{ openId: "ou_fixture" }] });
  expect(JSON.stringify([f.channel.status(), f.login.status(), readFileSync(join(f.dir, "im-feishu.json"), "utf8")])).not.toContain("qr-secret");
  f.channel.receive(feishuFixtureMessage("stranger", "hello", "ou_other", "oc_other"));
  await vi.waitFor(() => expect(f.replies[0]?.text).toContain("Pairing code:"));
  expect(f.run).not.toHaveBeenCalled();
  f.channel.receive(feishuFixtureMessage("first", "work"));
  await vi.waitFor(() => expect(f.channel.status().lastConversation?.reply).toBe("accepted"));
  expect(f.run.mock.calls[0]![0].botId).toBe("second");
  f.channel.receive(feishuFixtureMessage("wrong-chat", "hello", "ou_fixture", "oc_other"));
  await vi.waitFor(() => expect(f.channel.status().pendingPairings).toBe(2));
  f.channel.revoke(f.channel.status().accounts[0]!.id);
  await vi.waitFor(() => expect(f.channel.status().state).toBe("connected"));
  f.channel.receive(feishuFixtureMessage("after-revoke", "hello"));
  await vi.waitFor(() => expect(f.channel.status().pendingPairings).toBe(1));
  expect(f.run).toHaveBeenCalledTimes(1);
});

it("keeps the six-digit challenge when the scanner ID is missing", async () => {
  const f = await registrationFixture();
  f.requests.mockResolvedValueOnce(f.begin).mockResolvedValueOnce({ ...f.success, user_info: {} });
  await f.login.start();
  await vi.waitFor(() => expect(f.login.status().state).toBe("confirmed"));
  expect(f.channel.status().accounts).toEqual([]);
  await pair(f);
  expect(f.channel.status().accounts).toHaveLength(1);
});

it("ignores late QR approval and refuses to replace a different saved application", async () => {
  const f = await registrationFixture();
  let approve!: (value: typeof f.success) => void;
  f.requests.mockResolvedValueOnce(f.begin).mockReturnValueOnce(new Promise(resolve => { approve = resolve; }));
  const first = await f.login.start();
  await vi.waitFor(() => expect(f.requests).toHaveBeenCalledTimes(2));
  f.login.cancel(first.id);
  approve(f.success);
  await new Promise(resolve => setImmediate(resolve));
  expect(f.channel.status().enabled).toBe(false);
  await f.channel.configure(appId, "old");
  f.requests.mockResolvedValueOnce(f.begin).mockResolvedValueOnce({ ...f.success, client_id: "cli_0000000000000000" });
  await f.login.start();
  f.login.cancel(first.id);
  await vi.waitFor(() => expect(f.login.status().state).toBe("failed"));
  expect(f.channel.status()).toMatchObject({ appId, accounts: [], state: "connected" });
});

it.each(["expired_token", "access_denied"])("drops the QR after %s", async error => {
  const f = await registrationFixture();
  f.requests.mockResolvedValueOnce(f.begin).mockResolvedValueOnce({ error });
  await f.login.start();
  await vi.waitFor(() => expect(f.login.status().state).toBe(error === "expired_token" ? "expired" : "failed"));
  expect(f.login.status().image).toBeUndefined();
  expect(f.channel.status().enabled).toBe(false);
});

async function pair(f: ReturnType<typeof fixture>, openId = "ou_fixture", chatId = "oc_fixture") {
  f.channel.receive(feishuFixtureMessage(`pair-${openId}`, "hello", openId, chatId));
  await vi.waitFor(() => expect(f.replies.some(reply => reply.id === `pair-${openId}` && reply.text.includes("Pairing code:"))).toBe(true));
  const code = f.replies.findLast(reply => reply.id === `pair-${openId}`)!.text.match(/\d{6}/)![0]; f.channel.pair(code); return code;
}

describe("Feishu private messages", () => {
  it("limits confirmed sends to the selected pair and rechecks after approval", async () => {
    const f = fixture();
    await f.channel.configure(appId, "fixture-secret");
    expect(f.channel.sendTool("main")).toBeUndefined();
    await pair(f);
    await pair(f, "ou_second_1234", "oc_second");
    const signal = new AbortController().signal, approve = vi.fn(async () => true);
    expect(f.channel.sendTool("second")).toBeUndefined();
    const send = f.channel.sendTool("main")!;
    const input = { text: "status", suffix: "_fixture" };
    for (const request of [{ text: "status" }, { ...input, openId: "forged" }, { ...input, suffix: "unknown" }])
      expect((await send(request, signal, approve)).ok).toBe(false);
    expect(approve).not.toHaveBeenCalled();
    expect((await send(input, signal, async () => false)).ok).toBe(false);
    const pending = f.channel.sendTool("main")!;
    expect((await pending(input, signal, async () => { f.channel.setReception("second"); return true; })).ok).toBe(false);
    expect(f.transport.sendPrivate).not.toHaveBeenCalled();
    const attempt = f.channel.sendTool("second")!;
    f.transport.sendPrivate.mockRejectedValueOnce(Error("timeout"));
    for (let i = 0; i < 2; i++) expect((await attempt(input, signal, approve)).ok).toBe(false);
    expect(f.transport.sendPrivate).toHaveBeenCalledTimes(1);
    expect(f.transport.sendPrivate).toHaveBeenCalledWith("ou_fixture", "status", expect.any(String));
  });

  it("requires a separate per-account scheduled grant, suppresses duplicates and clears it on reroute", async () => {
    const f = fixture();
    await f.channel.configure(appId, "fixture-secret");
    await pair(f);
    const id = f.channel.status().accounts[0]!.id;
    const result = { id: "run", routineName: "Digest", botId: "main", triggerSource: "schedule", target: "bot", status: "completed", finishedAt: 42, output: "x".repeat(801) } as import("../routines.ts").RoutineRun;
    await f.channel.notifyRoutine(result);
    expect(() => f.channel.notifyAccount(id, "second")).toThrow();
    f.channel.notifyAccount(id, "main");
    for (const patch of [{ manual: true }, { resultMode: "silent" }, { botId: "second" }, { triggerSource: "webhook" }] as const)
      await f.channel.notifyRoutine({ ...result, ...patch });
    expect(f.transport.sendPrivate).not.toHaveBeenCalled();
    await Promise.all([f.channel.notifyRoutine(result), f.channel.notifyRoutine(result)]);
    expect(f.transport.sendPrivate).toHaveBeenCalledTimes(1);
    expect(f.transport.sendPrivate.mock.calls[0]![1].split("\n").pop()).toHaveLength(800);
    f.channel.setReception("second");
    expect(f.channel.status().accounts[0]?.notifyBotId).toBeUndefined();
    f.channel.setReception("main");
    await f.channel.notifyRoutine({ ...result, id: "new" });
    expect(f.transport.sendPrivate).toHaveBeenCalledTimes(1);
  });
  it("scopes pairing and final reply status to the effective recipient without reading credentials", async () => {
    const f = fixture({ now: () => 900 });
    await f.channel.configure(appId, "fixture-secret");
    await pair(f);
    const id = f.channel.status().accounts[0]!.id;
    f.channel.setReception("second");
    expect(f.channel.botStatus("second")).toMatchObject({ pairedPrivateForThisBot: 1, lastConversation: null });
    f.channel.setAccountBot(id, "main");
    expect(f.channel.botStatus("second")).toMatchObject({ defaultForNewAccounts: true, pairedPrivateForThisBot: 0 });
    const read = vi.spyOn(f.credentials, "read");
    f.transport.reply.mockImplementationOnce(async () => {}).mockRejectedValueOnce(Error("reply rejected"));
    f.channel.receive(feishuFixtureMessage("task", "private text"));
    await vi.waitFor(() => expect(f.channel.botStatus("main").lastConversation?.reply).toBe("failed"));
    f.channel.retryReplies();
    await vi.waitFor(() => expect(f.channel.botStatus("main")).toEqual({
      channel: "feishu", enabled: true, state: "connected", defaultForNewAccounts: false,
      pairedPrivateForThisBot: 1, pairedGroupsForThisBot: 0, scheduledPrivateForThisBot: 0, lastConversation: { receivedAt: 900, reply: "accepted", replyAt: 900 },
    }));
    expect(read).not.toHaveBeenCalled();
    f.channel.setAccountBot(id, "second");
    expect(f.channel.botStatus("main").lastConversation).toBeNull();
    expect(f.channel.botStatus("second").lastConversation).toBeNull();
    f.channel.disconnect();
    expect(f.channel.botStatus("second")).toMatchObject({ state: "disconnected", pairedPrivateForThisBot: 0 });
  });

  it("distinguishes a failed channel from a connected channel with no recorded conversation", async () => {
    const f = fixture({ transport: () => { throw Error("private cause"); } });
    await f.channel.configure(appId, "fixture-secret");
    expect(f.channel.botStatus("main")).toMatchObject({ state: "failed", enabled: true, lastConversation: null });
    expect(f.channel.status().feishuIssue).toBe("startup");
    expect(JSON.stringify(f.channel.status())).not.toContain("private cause");
    f.channel.disconnect();
    expect(f.channel.status().feishuIssue).toBeUndefined();
  });
  it("reports only the SDK failure category and clears it after reconnect with saved credentials", async () => {
    const gateway = await startFakeFeishu(); clean.push(() => gateway.close());
    const f = fixture({ transport: (credentials, receive) => {
      if (!("appId" in credentials)) throw Error("Wrong fixture credentials");
      return createFeishuTransport(credentials, receive, gateway.origin);
    } });
    for (const [code, issue] of [[514, "auth"], [1000040350, "limit"], [403, "rejected"]] as const) {
      gateway.refuseConnection(code);
      if (f.channel.status().enabled) await f.channel.reconnect();
      else await f.channel.configure(appId, "fixture-secret");
      await vi.waitFor(() => expect(f.channel.status()).toMatchObject({ state: "failed", feishuIssue: issue }));
      expect(JSON.stringify(f.channel.status())).not.toMatch(/private fixture error|fixture-secret/);
    }
    gateway.refuseConnection(0);
    await f.channel.reconnect();
    await vi.waitFor(() => expect(f.channel.status().state).toBe("connected"));
    expect(f.channel.status().feishuIssue).toBeUndefined();
  });
  it("rejects group, bot, malformed, empty and oversized messages", () => {
    const valid = feishuFixtureMessage("m1", "hello"); expect(feishuTextMessage(valid)?.text).toBe("hello");
    for (const value of [null, {}, { ...valid, sender: { ...valid.sender, sender_type: "app" } }, ...[{ chat_type: "group" }, { message_type: "image" }, { content: "{" }, { content: '{"text":" "}' }, { content: JSON.stringify({ text: "x".repeat(12001) }) }].map(patch => ({ ...valid, message: { ...valid.message, ...patch } }))]) expect(feishuTextMessage(value)).toBeNull();
  });
  it("seals both credentials, exposes no secret, and forgets it on disconnect", async () => {
    const f = fixture(); await f.channel.configure(appId, "fixture-secret");
    expect(f.channel.status()).toMatchObject({ appId, hasSecret: true, enabled: true });
    for (const raw of [JSON.stringify(f.channel.status()), readFileSync(join(f.dir, "im-feishu.json"), "utf8"), readFileSync(join(f.dir, LOGINS_FILE), "utf8")]) expect(raw).not.toContain("fixture-secret");
    await f.channel.configure(appId); expect(f.channel.status().hasSecret).toBe(true);
    await expect(f.channel.configure("bad", "secret")).rejects.toThrow();
    f.channel.disconnect(); expect(f.channel.status()).toMatchObject({ hasSecret: false, enabled: false, accounts: [] });
  });
  it("requires an expiring one-time pairing code before starting a Bot", async () => {
    let now = 100; const f = fixture({ now: () => now }); await f.channel.configure(appId, "secret");
    f.channel.receive(feishuFixtureMessage("stranger", "do work")); await vi.waitFor(() => expect(f.replies).toHaveLength(1)); expect(f.run).not.toHaveBeenCalled();
    const code = f.replies[0]!.text.match(/\d{6}/)![0]; now += 5 * 60_000; expect(() => f.channel.pair(code)).toThrow();
    const valid = await pair(f); expect(() => f.channel.pair(valid)).toThrow();
    f.channel.receive(feishuFixtureMessage("work", "do work")); await vi.waitFor(() => expect(f.replies.some(reply => reply.text === "fixture answer")).toBe(true)); expect(f.run).toHaveBeenCalledTimes(1);
  });
  it("deduplicates received messages across reconnects and state reloads", async () => {
    const f = fixture(); await f.channel.configure(appId, "secret"); await pair(f);
    const message = feishuFixtureMessage("once", "work"); f.channel.receive(message); f.channel.receive(message); await vi.waitFor(() => expect(f.run).toHaveBeenCalledTimes(1));
    await f.channel.reconnect(); f.channel.receive(message); expect(f.run).toHaveBeenCalledTimes(1);
    f.channel.close(); const restored = fixture({ dataDir: f.dir }); await restored.channel.start(); restored.channel.receive(message); expect(restored.run).not.toHaveBeenCalled();
  });
  it("isolates each account and Bot and switches without invoking a model", async () => {
    const f = fixture(); await f.channel.configure(appId, "secret"); await pair(f); await pair(f, "ou_other", "oc_other");
    f.channel.receive(feishuFixtureMessage("first", "work")); f.channel.receive(feishuFixtureMessage("other", "work", "ou_other", "oc_other")); await vi.waitFor(() => expect(f.run).toHaveBeenCalledTimes(2));
    expect(new Set(f.run.mock.calls.map(([input]) => input.threadId)).size).toBe(2);
    f.channel.receive(feishuFixtureMessage("switch", "/bot Second")); await vi.waitFor(() => expect(f.channel.status().accounts[0]?.botId).toBe("second"));
    f.channel.receive(feishuFixtureMessage("second", "work")); await vi.waitFor(() => expect(f.run).toHaveBeenCalledTimes(3)); expect(f.run.mock.calls[2]![0]).toMatchObject({ botId: "second", threadId: "second-ou_fixture" });
    f.channel.revoke(f.channel.status().accounts[0]!.id); await f.channel.start(); f.channel.receive(feishuFixtureMessage("revoked", "work")); expect(f.run).toHaveBeenCalledTimes(3);
  });
  it("binds answer codes to the paired account, request kind and one use", async () => {
    let finish!: (text: string) => void;
    const f = fixture(); f.run.mockImplementation(input => { input.request({ id: "ask1", threadId: input.threadId, kind: "question", text: "Which one?" }); return new Promise(resolve => { finish = resolve; }); });
    await f.channel.configure(appId, "secret"); await pair(f); await pair(f, "ou_other", "oc_other"); f.channel.receive(feishuFixtureMessage("work", "ask"));
    await vi.waitFor(() => expect(f.replies.some(reply => /answer [A-F0-9]{8}/.test(reply.text))).toBe(true));
    const code = f.replies.find(reply => /answer [A-F0-9]{8}/.test(reply.text))!.text.match(/answer ([A-F0-9]{8})/)![1];
    f.channel.receive(feishuFixtureMessage("wrong-account", `answer ${code} no`, "ou_other", "oc_other")); f.channel.receive(feishuFixtureMessage("wrong-kind", `allow ${code}`)); await new Promise(resolve => setImmediate(resolve)); expect(f.answer).not.toHaveBeenCalled();
    f.channel.receive(feishuFixtureMessage("answer", `answer ${code} first`)); await vi.waitFor(() => expect(f.answer).toHaveBeenCalledWith("main-ou_fixture", "ask1", "answer", "first"));
    f.channel.receive(feishuFixtureMessage("answer-twice", `answer ${code} second`)); expect(f.answer).toHaveBeenCalledTimes(1); finish("done");
  });
  it("retries only delivery with its persisted UUID, without repeating the Bot", async () => {
    const f = fixture(); await f.channel.configure(appId, "secret"); await pair(f); f.transport.reply.mockRejectedValue(new Error("offline"));
    f.channel.receive(feishuFixtureMessage("delivery", "work")); await vi.waitFor(() => expect(f.channel.status().pendingReplies).toBe(2));
    const saved = JSON.parse(readFileSync(join(f.dir, "im-feishu.json"), "utf8")); const final = saved.replies.find((reply: { text: string }) => reply.text === "fixture answer");
    f.transport.reply.mockImplementation(async (id, text, uuid) => { f.replies.push({ id, text, uuid }); }); f.channel.retryReplies();
    await vi.waitFor(() => expect(f.channel.status().pendingReplies).toBe(0)); expect(f.replies.find(reply => reply.text === "fixture answer")?.uuid).toBe(final.id); expect(f.run).toHaveBeenCalledTimes(1);
  });
  it("reports interrupted queued work after restart instead of replaying it", async () => {
    const f = fixture(); await f.channel.configure(appId, "secret"); await pair(f); const path = join(f.dir, "im-feishu.json"), saved = JSON.parse(readFileSync(path, "utf8")); f.channel.close();
    saved.runs = [{ id: "interrupted", accountId: saved.accounts[0].id, messageId: "unfinished" }]; writeFileSync(path, JSON.stringify(saved));
    const restored = fixture({ dataDir: f.dir }); await restored.channel.start(); await vi.waitFor(() => expect(restored.replies.some(reply => reply.text.includes("interrupted"))).toBe(true)); expect(restored.run).not.toHaveBeenCalled();
  });
  it("refuses team workspaces", async () => { const f = fixture({ supported: false }); await expect(f.channel.configure(appId, "secret")).rejects.toThrow(/team/); });
});

it("uses the official SDK for WebSocket events, REST replies and reconnects against loopback", async () => {
  const gateway = await startFakeFeishu(); clean.push(() => gateway.close());
  const receive = vi.fn(); const transport = await createFeishuTransport({ appId, appSecret: "disposable-fixture-secret" }, receive, gateway.origin); clean.push(() => transport.close());
  await transport.start(); await vi.waitFor(() => expect(transport.state()).toBe("connected"));
  const message = feishuFixtureMessage("wire", "hello"); gateway.emit(message); await vi.waitFor(() => expect(receive).toHaveBeenCalledWith(expect.objectContaining(message)));
  await transport.reply("wire", "reply", "fixture-delivery"); expect(gateway.replies).toEqual([{ messageId: "wire", text: "reply", uuid: "fixture-delivery" }]);
  gateway.drop(); await vi.waitFor(() => expect(gateway.credentials.length).toBeGreaterThan(1), { timeout: 5000 }); await vi.waitFor(() => expect(transport.state()).toBe("connected"));
  await expect(createFeishuTransport({ appId, appSecret: "secret" }, receive, "https://example.test")).rejects.toThrow(/loopback/);
});
