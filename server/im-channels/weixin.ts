import { randomInt } from "node:crypto";
import { receiveText } from "./adapter.ts";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import appPackage from "../../package.json" with { type: "json" };
import { writeFileAtomic } from "../atomic.ts";
import type { CredentialStore } from "../credential-store.ts";
import { loopbackOrigin, mappedCommand, weixinOrigin, type ChannelConnector, type ChannelTransport, type PrivateTextMessage, type WeixinCredentials } from "./transport.ts";

const ORIGIN = "https://ilinkai.weixin.qq.com";
// Tencent/openclaw-weixin ffc7ae1686e84da944579af37f4fbef522183688 declares protocol generation 3.0.0-beta-1.
const PROTOCOL_VERSION = "3.0.0-beta-1";
const APP_HEADERS = { "iLink-App-Id": "bot", "iLink-App-ClientVersion": String(3 << 16) };
const BASE_INFO = { channel_version: `${PROTOCOL_VERSION}/ai-bot-${appPackage.version}`, bot_agent: `AI-Bot/${appPackage.version}` };
export class WeixinRequestError extends Error {
  readonly auth: boolean;
  constructor(auth: boolean) { super("Weixin request failed"); this.auth = auth; }
}
export function weixinJson(text: string): Record<string, unknown> {
  return JSON.parse(text, (key: string, value: unknown, context?: { source?: string }) => {
    if (key !== "message_id" || typeof value !== "number") return value;
    if (context?.source && /^\d+$/.test(context.source)) return context.source;
    if (!Number.isSafeInteger(value)) throw new Error("Unsafe Weixin message ID");
    return String(value);
  });
}

export class WeixinClient {
  private readonly fixture?: string;
  constructor(fixtureOrigin?: string) { this.fixture = loopbackOrigin(fixtureOrigin); }
  async request(path: string, options: { body?: unknown; token?: string; origin?: string; signal: AbortSignal; timeoutMs?: number }): Promise<Record<string, unknown>> {
    const origin = weixinOrigin(options.origin ?? ORIGIN), post = options.body !== undefined;
    const headers: Record<string, string> = { ...APP_HEADERS };
    if (post) Object.assign(headers, { "Content-Type": "application/json", AuthorizationType: "ilink_bot_token", "X-WECHAT-UIN": Buffer.from(String(randomInt(0, 0x100000000))).toString("base64") });
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    const response = await fetch((this.fixture ?? origin) + path, { method: post ? "POST" : "GET", headers, ...(post ? { body: JSON.stringify(options.body) } : {}), redirect: "error", signal: AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs ?? 15_000)]) });
    if (!response.ok) throw new WeixinRequestError(response.status === 401 || response.status === 403);
    const text = await response.text(); if (text.length > 2_000_000) throw new Error("Weixin response too large");
    const result = weixinJson(text);
    if ((typeof result.ret === "number" && result.ret !== 0) || (typeof result.errcode === "number" && result.errcode !== 0)) throw new WeixinRequestError(result.ret === -14 || result.errcode === -14);
    return result;
  }
}

export function weixinTextMessage(value: unknown, field: ChannelConnector["textField"] = "text"): PrivateTextMessage | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const message = value as Record<string, unknown>;
  if (message.message_type !== 1 || message.message_state === 1 || message.group_id || !Array.isArray(message.item_list)) return null;
  const { message_id: messageId, from_user_id: openId, context_token: contextToken } = message;
  if (![messageId, openId, contextToken].every(one => typeof one === "string" && one.length > 0) || (messageId as string).length > 200 || (openId as string).length > 200 || (contextToken as string).length > 8192) return null;
  if (message.item_list.some(item => !item || item.type !== 1)) return null;
  const alternate = field === "content" && message.item_list.some(item => item.text_item?.text === undefined && typeof item.text_item?.content === "string");
  const items = message.item_list.map(item => item.text_item?.text === undefined ? item.text_item?.[field] : item.text_item.text).filter(item => typeof item === "string");
  const parsed = receiveText("weixin", items);
  if (!parsed?.text.trim() || (alternate && mappedCommand(parsed.text))) return null;
  return { messageId: messageId as string, openId: openId as string, chatId: openId as string, contextToken: contextToken as string, text: parsed.text };
}

export function createWeixinTransport(credentials: WeixinCredentials, receive: (event: unknown) => void, deps: { dataDir: string; credentials: Pick<CredentialStore, "save" | "read">; fixtureOrigin?: string }): ChannelTransport {
  const client = new WeixinClient(deps.fixtureOrigin), abort = new AbortController(), file = join(deps.dataDir, "im-weixin-sync.json");
  const scope = { kind: "im-channel" as const, owner: "weixin", target: ORIGIN, field: "updates-cursor" };
  let state: ReturnType<ChannelTransport["state"]> = "disconnected", cursor = "", running = false, cursorRef: string | undefined;
  try {
    if (existsSync(file)) {
      cursorRef = JSON.parse(readFileSync(file, "utf8")).credential;
      if (cursorRef && credentials.userId) { const saved = JSON.parse(deps.credentials.read(cursorRef, scope)); if (saved.botId === credentials.botId && saved.userId === credentials.userId && typeof saved.cursor === "string") cursor = saved.cursor; }
    }
  } catch { cursor = ""; }
  const poll = async () => {
    let failures = 0;
    while (!abort.signal.aborted) {
      const started = Date.now();
      try {
        const result = await client.request("/ilink/bot/getupdates", { origin: credentials.baseUrl, token: credentials.botToken, body: { get_updates_buf: cursor, base_info: BASE_INFO }, signal: abort.signal, timeoutMs: 40_000 });
        if (abort.signal.aborted) return;
        if (!Array.isArray(result.msgs) || result.msgs.length > 500) throw new Error("Invalid Weixin updates");
        state = "connected"; failures = 0;
        for (const message of result.msgs) receive(message);
        if (abort.signal.aborted) return;
        if (typeof result.get_updates_buf === "string" && result.get_updates_buf && result.get_updates_buf !== cursor) {
          const next = result.get_updates_buf;
          cursorRef = deps.credentials.save(JSON.stringify({ botId: credentials.botId, userId: credentials.userId, cursor: next }), scope, true, [next]);
          writeFileAtomic(file, JSON.stringify({ credential: cursorRef }), { mode: 0o600 });
          cursor = next;
        }
        if (Date.now() - started < 250) await delay(250, undefined, { signal: abort.signal });
      } catch (error) {
        if (abort.signal.aborted) return;
        if (error instanceof WeixinRequestError && error.auth) { state = "failed"; return; }
        state = "reconnecting"; await delay(Math.min(30_000, 1000 * 2 ** Math.min(failures++, 5)), undefined, { signal: abort.signal }).catch(() => {});
      }
    }
  };
  return {
    async start() { if (running) return; running = true; state = "connecting"; void poll().catch(() => { if (!abort.signal.aborted) state = "failed"; }); },
    close() { abort.abort(); state = "disconnected"; },
    state: () => state,
    async reply(_messageId, text, uuid, target) {
      if (!target?.contextToken) throw new Error("Weixin reply context unavailable");
      await client.request("/ilink/bot/sendmessage", { origin: credentials.baseUrl, token: credentials.botToken, signal: abort.signal, body: { msg: { from_user_id: "", to_user_id: target.openId, client_id: uuid, message_type: 2, message_state: 2, context_token: target.contextToken, item_list: [{ type: 1, text_item: { text } }] }, base_info: BASE_INFO } });
    },
  };
}
