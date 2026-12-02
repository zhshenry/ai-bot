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
  const instance = new PrivateMessageChannel({ channel, dataDir: dir, credentials, parse, supported: true, bots: () => [{ id: "main", name: "Main", defaultBot: {} }], openThread: (_bot, user) => `${channel}-${user}`, threadExists: () => true, language: () => "en", run, answer: vi.fn(async () => {}), transport: (saved, receive) => factory(saved, receive, { dir, credentials }) });
  cleanup.push(() => instance.close()); return { dir, instance, run };
}
async function weixinHost(gateway: Awaited<ReturnType<typeof startFakeWeixin>>, dataDir?: string) {
  return host("weixin", weixinTextMessage, (credentials, receive, storage) => { if (!("botId" in credentials)) throw Error("Wrong credentials"); return createWeixinTransport(credentials, receive, { dataDir: storage.dir, credentials: storage.credentials, fixtureOrigin: gateway.origin }); }, dataDir);
}
async function loginWeixin(instance: PrivateMessageChannel, gateway: Awaited<ReturnType<typeof startFakeWeixin>>, pin?: string) {
  const login = new WeixinLogin(value => instance.configureCredentials(value), gateway.origin); cleanup.push(() => login.cancel());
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
it("logs in by QR and PIN, seals reply context and cursor, deduplicates, and restores without replay", async () => {
  const gateway = await startFakeWeixin(); cleanup.push(() => gateway.close()); const f = await weixinHost(gateway);
  const login = await loginWeixin(f.instance, gateway, "123456"); expect(JSON.stringify(login.status())).not.toContain("fixture-weixin-token"); expect(login.status().image).toBeUndefined();
  gateway.emit(weixinFixtureMessage("101", "hello")); await vi.waitFor(() => expect(gateway.replies.some(reply => reply.text.includes("Pairing code:"))).toBe(true)); expect(f.run).not.toHaveBeenCalled();
  f.instance.pair(gateway.replies[0]!.text.match(/\d{6}/)![0]);
  gateway.emit(weixinFixtureMessage("102", "work")); await vi.waitFor(() => expect(gateway.replies.some(reply => reply.text === "native fixture answer")).toBe(true)); await vi.waitFor(() => expect(f.instance.status().pendingReplies).toBe(0));
  expect(gateway.replies.find(reply => reply.text === "native fixture answer")).toMatchObject({ user: "wx_fixture", context: "fixture-private-context" });
  expect(f.run).toHaveBeenCalledTimes(1); expect(f.run.mock.calls[0]![0].sendId).toBe("weixin:102");
  for (const file of ["im-weixin.json", "im-weixin-sync.json", LOGINS_FILE]) { const raw = readFileSync(join(f.dir, file), "utf8"); for (const secret of ["fixture-weixin-token", "fixture-private-context", "cursor-"]) expect(raw).not.toContain(secret); }
  f.instance.close(); const restored = await weixinHost(gateway, f.dir); await restored.instance.start(); await vi.waitFor(() => expect(restored.instance.status().state).toBe("connected"));
  gateway.emit(weixinFixtureMessage("102", "work")); await vi.waitFor(() => expect(gateway.requests.some(request => typeof request.body.get_updates_buf === "string" && request.body.get_updates_buf.startsWith("cursor-"))).toBe(true)); expect(restored.run).not.toHaveBeenCalled();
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
