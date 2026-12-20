import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { CredentialStore } from "../credential-store.ts";
import { VaultStore, LOGINS_FILE } from "../vault-store.ts";
import { startFakeQq, startFakeWeixin, weixinFixtureMessage } from "../testing/fake-im-channels.ts";
import { PrivateMessageChannel, type PrivateChannelDeps } from "./private-channel.ts";
import { createQqTransport, qqTextMessage } from "./qq.ts";
import { createWeixinTransport, weixinJson, weixinTextMessage } from "./weixin.ts";
import { WeixinLogin } from "./weixin-login.ts";
import { channelCredentials, loopbackOrigin, weixinOrigin, type ChannelCredentials, type ChannelTransportFactory } from "./transport.ts";

const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
function host(channel: "weixin" | "qq", parse: PrivateChannelDeps["parse"], factory: (credentials: ChannelCredentials, receive: (event: unknown) => void, storage: { dir: string; credentials: CredentialStore }) => ReturnType<ChannelTransportFactory>, dataDir?: string) {
  const dir = dataDir ?? mkdtempSync(join(tmpdir(), "aibot-private-im-")); if (!dataDir) cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const credentials = new CredentialStore(new VaultStore({ dataDir: dir })), run = vi.fn<PrivateChannelDeps["run"]>().mockResolvedValue("native fixture answer");
  const answer = vi.fn<PrivateChannelDeps["answer"]>().mockResolvedValue();
  const instance = new PrivateMessageChannel({ channel, dataDir: dir, credentials, parse, supported: true, bots: () => [{ id: "main", name: "Main", defaultBot: {} }], openThread: (_bot, user) => `${channel}-${user}`, threadExists: () => true, language: () => "en", run, answer, readImage: path => path === "generated" ? Buffer.from("fixture") : undefined, transport: (saved, receive) => factory(saved, receive, { dir, credentials }) });
  cleanup.push(() => instance.close()); return { dir, instance, run, answer };
}
async function weixinHost(gateway: Awaited<ReturnType<typeof startFakeWeixin>>, dataDir?: string) {
  return host("weixin", weixinTextMessage, (credentials, receive, storage) => { if (!("botId" in credentials)) throw Error("Wrong credentials"); return createWeixinTransport(credentials, receive, { dataDir: storage.dir, credentials: storage.credentials, fixtureOrigin: gateway.origin }); }, dataDir);
}
async function loginWeixin(instance: PrivateMessageChannel, gateway: Awaited<ReturnType<typeof startFakeWeixin>>, pin?: string) {
  const login = new WeixinLogin((value, owner) => instance.configureCredentials(value, owner), gateway.origin); cleanup.push(() => login.cancel());
  const started = await login.start(); expect(started.image).toMatch(/^data:image\/gif;base64,/); gateway.confirm(pin);
  if (pin) { await vi.waitFor(() => expect(login.status().state).toBe("need-pin"), { timeout: 5000 }); login.pin(started.id!, pin); }
  await vi.waitFor(() => expect(login.status().state).toBe("confirmed"), { timeout: 5000 }); await vi.waitFor(() => expect(instance.status().state).toBe("connected")); return login;
}

it("keeps uint64 WeChat IDs lossless and rejects group, media, bot and missing-context messages", () => {
  expect(weixinJson('{"message_id":18446744073709551615}').message_id).toBe("18446744073709551615");
  const message = weixinFixtureMessage("100", "hello"); expect(weixinTextMessage(message)?.text).toBe("hello");
  for (const patch of [{ group_id: "group" }, { message_type: 2 }, { message_state: 1 }, { context_token: "" }, { item_list: [{ type: 2 }] }, { item_list: [{ type: 1, text_item: { text: " " } }] }]) expect(weixinTextMessage({ ...message, ...patch })).toBeNull();
});
it("rejects non-platform redirects and non-loopback fixture URLs", () => {
  for (const value of ["http://ilinkai.weixin.qq.com", "https://weixin.qq.com.evil.test", "https://127.0.0.1", "https://ilinkai.weixin.qq.com:8443", "https://user:pass@ilinkai.weixin.qq.com", "https://ilinkai.weixin.qq.com/path"]) expect(() => weixinOrigin(value)).toThrow();
  expect(weixinOrigin("https://ilinkai.weixin.qq.com/")).toBe("https://ilinkai.weixin.qq.com"); expect(() => loopbackOrigin("https://example.test")).toThrow();
  expect(() => channelCredentials("qq", { appId: "100001", appSecret: "secret", baseUrl: "https://evil.test" })).toThrow();
});
it("pairs the verified WeChat scanner on QR approval and challenges other accounts", async () => {
  const gateway = await startFakeWeixin(); cleanup.push(() => gateway.close());
  const f = await weixinHost(gateway);
  await loginWeixin(f.instance, gateway);
  expect(f.instance.status().accounts.map(account => account.openId)).toEqual(["wx_fixture"]);
  gateway.emit(weixinFixtureMessage("100", "hi", "wx_other"));
  await vi.waitFor(() => expect(gateway.replies[0]?.text).toContain("Pairing code:"));
  expect(f.run).not.toHaveBeenCalled();
  gateway.emit(weixinFixtureMessage("101", "work"));
  await vi.waitFor(() => expect(f.instance.status().lastConversation?.reply).toBe("accepted"));
  expect(f.run).toHaveBeenCalledTimes(1);
});

it("requires a pairing code on each new WeChat authorization without scanner identity", async () => {
  const gateway = await startFakeWeixin(null); cleanup.push(() => gateway.close()); const f = await weixinHost(gateway);
  const login = await loginWeixin(f.instance, gateway, "123456"); expect(JSON.stringify(login.status())).not.toContain("fixture-weixin-token"); expect(login.status().image).toBeUndefined();
  gateway.emit(weixinFixtureMessage("101", "hello")); await vi.waitFor(() => expect(gateway.replies.some(reply => reply.text.includes("Pairing code:"))).toBe(true)); expect(f.run).not.toHaveBeenCalled();
  f.instance.pair(gateway.replies[0]!.text.match(/\d{6}/)![0]);
  expect(f.instance.status().accounts).toHaveLength(1);
  await loginWeixin(f.instance, gateway);
  expect(f.instance.status().accounts).toHaveLength(0);
});
it("logs in by QR and PIN, seals reply context and cursor, deduplicates, and restores without replay", async () => {
  const gateway = await startFakeWeixin(); cleanup.push(() => gateway.close()); const f = await weixinHost(gateway);
  await loginWeixin(f.instance, gateway, "123456");
  gateway.emit(weixinFixtureMessage("102", "work"));
  await vi.waitFor(() => expect(f.run).toHaveBeenCalledTimes(1), { timeout: 5000 });
  await vi.waitFor(() => expect(gateway.replies.some(reply => reply.text === "native fixture answer")).toBe(true), { timeout: 5000 });
  await vi.waitFor(() => expect(f.instance.status().pendingReplies).toBe(0), { timeout: 5000 });
  expect(gateway.replies.find(reply => reply.text === "native fixture answer")).toMatchObject({ user: "wx_fixture", context: "fixture-private-context" });
  expect(f.run).toHaveBeenCalledTimes(1); expect(f.run.mock.calls[0]![0].sendId).toBe("weixin:102");
  for (const file of ["im-weixin.json", "im-weixin-sync.json", LOGINS_FILE]) { const raw = readFileSync(join(f.dir, file), "utf8"); for (const secret of ["fixture-weixin-token", "fixture-private-context", "cursor-"]) expect(raw).not.toContain(secret); }
  f.instance.close(); const restored = await weixinHost(gateway, f.dir); await restored.instance.start(); await vi.waitFor(() => expect(restored.instance.status().state).toBe("connected"));
  expect(restored.instance.botStatus("main")).toMatchObject({ channel: "weixin", pairedPrivateForThisBot: 1, lastConversation: { reply: "accepted" } });
  const start = gateway.requests.length;
  gateway.emit(weixinFixtureMessage("102", "work"));
  await vi.waitFor(() => {
    const cursors = gateway.requests.slice(start).map(request => request.body.get_updates_buf);
    expect(cursors[0]).toMatch(/^cursor-/);
    expect(cursors.some(cursor => typeof cursor === "string" && cursor.startsWith("cursor-") && cursor !== cursors[0])).toBe(true);
  }, { timeout: 5000 });
  expect(restored.run).not.toHaveBeenCalled();
  restored.instance.disconnect(); expect(restored.instance.status()).toMatchObject({ hasSecret: false, accounts: [] });
});
it("cancels pending QR authorization and rejects credentials from an untrusted redirected origin", async () => {
  const gateway = await startFakeWeixin(); cleanup.push(() => gateway.close()); const connect = vi.fn(async () => {}), login = new WeixinLogin(connect, gateway.origin); cleanup.push(() => login.cancel());
  const first = await login.start(); login.cancel(first.id); gateway.confirm(); await new Promise(resolve => setImmediate(resolve)); expect(connect).not.toHaveBeenCalled(); expect(login.status().state).toBe("idle");
  await login.start(); gateway.loginBaseUrl("https://evil.test"); gateway.confirm(); await vi.waitFor(() => expect(login.status().state).toBe("failed"), { timeout: 5000 }); expect(connect).not.toHaveBeenCalled();
});
it("expires QR authorization and stops polling when the platform session expires", async () => {
  const gateway = await startFakeWeixin(); cleanup.push(() => gateway.close()); const f = await weixinHost(gateway), login = new WeixinLogin(value => f.instance.configureCredentials(value), gateway.origin); cleanup.push(() => login.cancel());
  await login.start(); gateway.expireQr(); await vi.waitFor(() => expect(login.status().state).toBe("expired"), { timeout: 5000 }); expect(f.instance.status().enabled).toBe(false);
  await loginWeixin(f.instance, gateway); gateway.expireSession(); await vi.waitFor(() => expect(f.instance.status().state).toBe("failed")); expect(f.run).not.toHaveBeenCalled();
});
it("accepts only SDK-normalized QQ private user text", () => {
  const message = { kind: "c2c", rawEventType: "C2C_MESSAGE_CREATE", author: { id: "user" }, content: "hello", messageId: "id" };
  expect(qqTextMessage(message)?.openId).toBe("user"); for (const patch of [{ kind: "group" }, { rawEventType: "GROUP_AT_MESSAGE_CREATE" }, { author: { id: "user", isBot: true } }, { attachments: [{}] }, { content: " " }]) expect(qqTextMessage({ ...message, ...patch })).toBeNull();
});
it("uses the official QQ SDK for gateway login, private replies, deduplication and reconnect", async () => {
  const gateway = await startFakeQq(); cleanup.push(() => gateway.close());
  const f = host("qq", qqTextMessage, (credentials, receive) => { if (!("appId" in credentials)) throw Error("Wrong credentials"); return createQqTransport(credentials, receive, gateway.origin); });
  await f.instance.configure("100001", "fixture-qq-secret"); await vi.waitFor(() => expect(f.instance.status().state).toBe("connected"), { timeout: 5000 });
  gateway.emit("group", "ignore", "member", true); gateway.emit("qq-pair", "hello"); await vi.waitFor(() => expect(gateway.replies).toHaveLength(1)); expect(f.run).not.toHaveBeenCalled();
  f.instance.pair(gateway.replies[0]!.text.match(/\d{6}/)![0]); gateway.emit("qq-work", "work"); await vi.waitFor(() => expect(gateway.replies.some(reply => reply.text === "native fixture answer")).toBe(true)); await vi.waitFor(() => expect(f.instance.status().pendingReplies).toBe(0));
  const sent = gateway.replies.filter(reply => reply.messageId === "qq-work"); expect(sent.map(reply => reply.sequence)).toEqual([1, 2]); expect(f.run).toHaveBeenCalledTimes(1); expect(f.run.mock.calls[0]![0].threadId).toBe("qq-qq_fixture");
  gateway.emit("qq-work", "work"); gateway.drop(); await vi.waitFor(() => expect(gateway.connections).toBeGreaterThan(1), { timeout: 5000 }); await vi.waitFor(() => expect(f.instance.status().state).toBe("connected")); gateway.emit("qq-work", "work"); expect(f.run).toHaveBeenCalledTimes(1);
  f.run.mockResolvedValue("x".repeat(4000)); gateway.emit("long", "long reply"); await vi.waitFor(() => expect(gateway.replies.some(reply => reply.messageId === "long" && reply.text.includes("Full reply available"))).toBe(true));
  const final = gateway.replies.filter(reply => reply.messageId === "long").at(-1)!; expect(Array.from(final.text).length).toBeLessThanOrEqual(3000); expect(final.sequence).toBe(2);
  f.instance.disconnect(); expect(JSON.stringify(f.instance.status())).not.toContain("fixture-qq-secret"); expect(f.instance.status().hasSecret).toBe(false);
});

async function qqFixture() {
  const gateway = await startFakeQq(); cleanup.push(() => gateway.close());
  const f = host("qq", qqTextMessage, (credentials, receive) => {
    if (!("appId" in credentials)) throw Error("Wrong credentials");
    return createQqTransport(credentials, receive, gateway.origin);
  });
  await f.instance.configure("100001", "fixture-qq-secret");
  await vi.waitFor(() => expect(f.instance.status().state).toBe("connected"), { timeout: 5000 });
  return { ...f, gateway };
}

it("requires local group confirmation and keeps group members, private chats and control codes separate", async () => {
  const { instance, gateway, run, answer } = await qqFixture();
  run.mockImplementationOnce(async input => {
    input.request({ id: "reject", threadId: input.threadId, kind: "permission", text: "secret summary" });
    return "refused";
  });
  gateway.emit("ignored", "hello", "member", true);
  gateway.emit("g0", "/pair", "member", true);
  await vi.waitFor(() => expect(gateway.replies).toHaveLength(1));
  const code = gateway.replies[0]!.text.match(/\d{6}/)![0];
  expect(gateway.requests[0]!.path).toBe("/v2/groups/fixture-group/messages");
  expect(() => instance.pair(code)).toThrow();
  expect(() => instance.pair(code, "not-a-bot")).toThrow();
  instance.pair(code, "main");
  expect(instance.botStatus("main")).toMatchObject({ pairedGroupsForThisBot: 1, pairedPrivateForThisBot: 0, lastConversation: null });
  expect(() => instance.pair(code, "main")).toThrow();
  const group = instance.status().accounts[0]!;
  expect(group.group).toBe(true);
  expect(() => instance.notifyAccount(group.id, "main")).toThrow();
  expect(() => instance.setAccountBot(group.id, null)).toThrow();
  gateway.emit("g1", "allow 12345678", "member", true);
  gateway.emit("g2", "/bot Main", "member", true);
  gateway.emit("g3", "first", "member", true);
  gateway.emit("g4", "second", "other", true);
  gateway.emit("g4", "second", "other", true);
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
  expect(run.mock.calls.map(([input]) => input.threadId)).toEqual(["qq-group:fixture-group:member", "qq-group:fixture-group:other"]);
  expect(answer).toHaveBeenCalledWith("qq-group:fixture-group:member", "reject", "deny");
  expect(gateway.replies.some(r => r.text.includes("secret summary"))).toBe(false);
  gateway.emit("private", "hello", "member");
  await vi.waitFor(() => expect(gateway.replies.some(r => r.user === "member" && r.text.includes("Pairing code"))).toBe(true));
  await vi.waitFor(() => expect(instance.status().pendingReplies).toBe(0));
  expect(instance.botStatus("main").lastConversation?.reply).toBe("accepted");
  expect(run).toHaveBeenCalledTimes(2);
  expect(gateway.requests.filter(r => r.body.msg_id === "g3").every(r => r.path === "/v2/groups/fixture-group/messages")).toBe(true);
});

it("uses SDK streams only in private, scopes recall and file delivery, and deduplicates opt-in scheduled results", async () => {
  const { instance, gateway, run } = await qqFixture();
  gateway.emit("private", "hello");
  await vi.waitFor(() => expect(gateway.replies).toHaveLength(1));
  instance.pair(gateway.replies[0]!.text.match(/\d{6}/)![0]);
  const account = instance.status().accounts[0]!;
  let finish!: () => void;
  run.mockImplementationOnce(async input => {
    input.delta?.("hello"); input.delta?.(" QQ");
    await new Promise<void>(resolve => { finish = resolve; });
    return "done";
  });
  gateway.emit("request", "test");
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
  gateway.emit("query", "/status");
  const frames = () => gateway.requests.filter(r => r.path.endsWith("stream_messages")).map(r => r.body);
  await vi.waitFor(() => expect(frames()).toHaveLength(1), { timeout: 3500 });
  expect(instance.botStatus("main").lastConversation?.reply).toBe("unconfirmed");
  expect(gateway.replies.some(r => r.messageId === "query" && r.text.includes("Working"))).toBe(true);
  finish();
  await vi.waitFor(() => expect(frames()).toHaveLength(2));
  await vi.waitFor(() => expect(instance.botStatus("main").lastConversation?.reply).toBe("accepted"));
  expect(frames()[0]).toMatchObject({ input_state: 1, content_raw: "hello QQ", index: 0, msg_seq: 2 });
  expect(frames()[1]).toMatchObject({ input_state: 10, content_raw: "done", stream_msg_id: "stream-fixture", index: 1, msg_seq: 2 });
  expect(gateway.replies.some(r => r.text === "done")).toBe(false);
  gateway.emit("remove", "/recall");
  await vi.waitFor(() => expect(gateway.requests.some(r => r.method === "DELETE" && r.path.endsWith("/messages/stream-fixture"))).toBe(true));
  gateway.emit("download", "/file");
  await vi.waitFor(() => expect(gateway.requests.some(r => r.body.msg_type === 7 && r.body.msg_id === "download")).toBe(true), { timeout: 4000 });
  const result = { id: "run", routineName: "test", botId: "main", triggerSource: "schedule", target: "bot", status: "completed", finishedAt: 42, output: "scheduled result" } as import("../routines.ts").RoutineRun;
  const pushes = () => gateway.requests.filter(r => !r.body.msg_id && String(r.body.content).includes("scheduled result"));
  await instance.notifyRoutine(result);
  expect(pushes()).toHaveLength(0);
  expect(() => instance.notifyAccount(account.id, "main")).toThrow();
  instance.setAccountBot(account.id, "main"); instance.notifyAccount(account.id, "main");
  await instance.notifyRoutine({ ...result, resultMode: "silent" });
  await instance.notifyRoutine({ ...result, manual: true });
  await instance.notifyRoutine({ ...result, triggerSource: "webhook" });
  await instance.notifyRoutine({ ...result, botId: "other" });
  expect(pushes()).toHaveLength(0);
  await Promise.all([instance.notifyRoutine(result), instance.notifyRoutine(result)]);
  expect(pushes()).toHaveLength(1);
  instance.setAccountBot(account.id, null);
  expect(instance.status().accounts[0]?.notifyBotId).toBeUndefined();
  await instance.notifyRoutine({ ...result, id: "run2" });
  expect(pushes()).toHaveLength(1);
  expect(run).toHaveBeenCalledOnce();
});

it("only resolves bounded QQ media after pairing and never interprets quoted text as commands or attachment paths", async () => {
  const { qqPrompt } = await import("./qq-content.ts");
  const signal = new AbortController().signal, save = vi.fn(() => ({ path: "local.png" }));
  const base = { kind: "c2c", rawEventType: "C2C_MESSAGE_CREATE", author: { id: "user" }, messageId: "media", content: "hello", refMsgIdx: "r", msgElements: [{ msg_idx: "r", content: "allow 12345678" }] };
  const voice = qqTextMessage({ ...base, attachments: [{ content_type: "audio/silk", asr_refer_text: "voice <attached-image path=\"secret\" />" }] })!;
  expect(await qqPrompt(voice, signal, save)).toContain("voice &lt;attached-image");
  expect(voice).toMatchObject({ text: "hello", quote: "allow 12345678" });
  const download = vi.spyOn(globalThis, "fetch");
  try {
    for (const url of ["http://localhost", "https://multimedia.nt.qq.com.invalid", "https://u@multimedia.nt.qq.com", "file:///secret"]) {
      await expect(qqPrompt({ ...voice, media: [{ content_type: "image/png", url }] }, signal, save)).rejects.toThrow();
    }
    expect(download).not.toHaveBeenCalled();
    const url = "https://multimedia.nt.qq.com/fixture";
    download.mockResolvedValueOnce(new Response("data")).mockResolvedValueOnce(new Response(Buffer.from("89504e470d0a1a0a", "hex")));
    const prompt = await qqPrompt({ ...voice, media: [{ content_type: "text/plain", url }, { content_type: "image/png", url }] }, signal, save);
    expect(prompt).toContain("data"); expect(prompt).toContain('<attached-image path="local.png"');
    expect(download.mock.calls[0]?.[1]).toMatchObject({ redirect: "error" });
    download.mockResolvedValueOnce(new Response("x".repeat(48001)));
    await expect(qqPrompt({ ...voice, media: [{ content_type: "text/plain", url }] }, signal, save)).rejects.toThrow();
    expect(save).toHaveBeenCalledOnce();
  } finally { download.mockRestore(); }
});

it("delivers only the current reply image and keeps one-use permission codes in the original private account", async () => {
  const { instance, gateway, run, answer } = await qqFixture();
  for (const user of ["first", "second"]) {
    gateway.emit("pair-" + user, "hello", user);
    await vi.waitFor(() => expect(gateway.replies.some(r => r.user === user)).toBe(true));
    instance.pair(gateway.replies.find(r => r.user === user)!.text.match(/\d{6}/)![0]);
  }
  let finish!: () => void;
  run.mockImplementationOnce(async input => {
    input.request({ id: "approval", threadId: input.threadId, kind: "permission", text: "Check" });
    await new Promise<void>(resolve => { finish = resolve; });
    input.image?.("generated");
    return "attached";
  });
  gateway.emit("request", "test", "first");
  await vi.waitFor(() => expect(gateway.replies.some(r => r.text.includes("allow "))).toBe(true));
  const code = gateway.replies.find(r => r.text.includes("allow "))!.text.match(/allow (\w+)/)![1];
  gateway.emit("wrong", "allow " + code, "second");
  await vi.waitFor(() => expect(gateway.replies.some(r => r.messageId === "wrong")).toBe(true));
  expect(answer).not.toHaveBeenCalled();
  gateway.emit("right", "allow " + code, "first");
  gateway.emit("again", "allow " + code, "first");
  await vi.waitFor(() => expect(answer).toHaveBeenCalledWith("qq-first", "approval", "allow", undefined));
  finish();
  await vi.waitFor(() => expect(gateway.replies.some(r => r.text === "attached")).toBe(true));
  expect(gateway.requests.find(r => r.body.msg_type === 7)).toMatchObject({ path: "/v2/users/first/messages", body: { msg_id: "request", msg_seq: 3 } });
  expect(answer).toHaveBeenCalledOnce();
});

it("falls back to the final queued text on stream refusal and cancels pending frames on disconnect", async () => {
  const { qqProgress } = await import("./qq-progress.ts");
  const services = { frame: vi.fn().mockRejectedValue(Error("not enabled")), typing: vi.fn().mockResolvedValue(undefined) } as unknown as import("./qq.ts").QqActions;
  const controller = new AbortController();
  vi.useFakeTimers();
  try {
    const progress = qqProgress(services, "user", "one", () => 2, controller.signal);
    progress.delta("reply");
    await vi.advanceTimersByTimeAsync(800);
    expect(await progress.finish("final")).toBe(false);
    expect(services.frame).toHaveBeenCalledOnce();
    const pending = qqProgress(services, "user", "two", () => 2, controller.signal);
    await vi.advanceTimersByTimeAsync(1250);
    expect(services.typing).toHaveBeenCalledWith("user", "two", 2);
    pending.delta("pending"); controller.abort();
    await vi.advanceTimersByTimeAsync(2000);
    expect(services.frame).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});
