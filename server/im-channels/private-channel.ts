import { createHash, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { ChannelStatus, ImChannelId } from "../../shared/im-channels.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { CredentialStore } from "../credential-store.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { channelCredentials, channelIdentity, type ChannelCredentials, type ChannelTransport, type ChannelTransportFactory, type PrivateTextMessage } from "./transport.ts";

const accountSchema = z.object({ id: z.string(), openId: z.string(), chatId: z.string(), botId: z.string().nullable(), pairedAt: z.number(), threads: z.record(z.string(), z.string()), context: z.string().optional() });
const replySchema = z.object({ id: z.string(), accountId: z.string(), messageId: z.string(), text: z.string(), tries: z.number().default(0), sequence: z.number().optional() });
const runSchema = z.object({ id: z.string(), accountId: z.string(), messageId: z.string() });
const stateSchema = z.object({ version: z.literal(1), enabled: z.boolean(), credentials: z.string().optional(), receptionBotId: z.string().nullable(), accounts: z.array(accountSchema), seen: z.array(z.string()), replies: z.array(replySchema), runs: z.array(runSchema), sequences: z.record(z.string(), z.number()).default({}) });
type State = z.infer<typeof stateSchema>;
type Account = State["accounts"][number];
const PAIR_MS = 5 * 60_000, SEEN_LIMIT = 5000;

export interface ImRequest { id: string; threadId: string; kind: "permission" | "question"; text: string }
export interface PrivateChannelDeps {
  channel: ImChannelId;
  dataDir: string;
  credentials: Pick<CredentialStore, "save" | "read" | "forget">;
  supported: boolean;
  bots(): Array<{ id: string; name: string; defaultBot?: unknown }>;
  openThread(botId: string, openId: string): string;
  threadExists(botId: string, threadId: string): boolean;
  run(input: { botId: string; threadId: string; text: string; sendId: string; signal: AbortSignal; request(value: ImRequest): void; resolved(id: string): void }): Promise<string>;
  answer(threadId: string, requestId: string, behavior: "allow" | "deny" | "answer", text?: string): Promise<void>;
  language(): string | undefined;
  parse(event: unknown): PrivateTextMessage | null;
  transport: ChannelTransportFactory;
  now?(): number;
}

export class PrivateMessageChannel {
  private readonly file: string;
  private state: State;
  private transport: ChannelTransport | null = null;
  private abort = new AbortController();
  private error = false;
  private stopped = false;
  private readonly now: () => number;
  private readonly pending = new Map<string, { hash: Buffer; expiresAt: number; sentAt: number; chatId: string; contextToken?: string }>();
  private readonly controls = new Map<string, ImRequest & { accountId: string; expiresAt: number }>();
  private readonly queues = new Map<string, { tail: Promise<void>; count: number }>();
  private flushing: Promise<void> | null = null;
  private readonly retryTimer: ReturnType<typeof setInterval>;

  constructor(privateDeps: PrivateChannelDeps) {
    this.deps = privateDeps;
    this.now = privateDeps.now ?? Date.now;
    this.file = join(privateDeps.dataDir, `im-${privateDeps.channel}.json`);
    this.state = existsSync(this.file) ? stateSchema.parse(JSON.parse(readFileSync(this.file, "utf8"))) : { version: 1, enabled: false, receptionBotId: null, accounts: [], seen: [], replies: [], runs: [], sequences: {} };
    for (const run of this.state.runs) if (this.state.accounts.some(account => account.id === run.accountId) && !this.state.replies.some(reply => reply.id === run.id)) this.state.replies.push({ ...run, text: this.line("server.imChannels.interrupted"), tries: 0, sequence: this.nextSequence(run.messageId) });
    if (this.state.runs.length) { this.state.runs = []; this.save(); }
    this.retryTimer = setInterval(() => { void this.flush(); }, 15_000); this.retryTimer.unref();
  }
  private readonly deps: PrivateChannelDeps;
  private scope(field = "credentials", owner: string = this.deps.channel) { return { kind: "im-channel" as const, owner, target: this.deps.channel === "feishu" ? "https://open.feishu.cn" : this.deps.channel === "qq" ? "https://api.sgroup.qq.com" : "https://ilinkai.weixin.qq.com", field }; }
  private line(key: ServerLineKey, params?: Record<string, string | number>): string { return serverLine(this.deps.language(), key, params); }
  private save(): void { writeFileAtomic(this.file, JSON.stringify(this.state), { mode: 0o600 }); }
  private savedCredentials(): ChannelCredentials | null {
    if (!this.state.credentials) return null;
    return channelCredentials(this.deps.channel, JSON.parse(this.deps.credentials.read(this.state.credentials, this.scope())));
  }
  status(): ChannelStatus {
    let credentials: ChannelCredentials | null = null;
    try { credentials = this.savedCredentials(); } catch { this.error = true; }
    for (const [id, pair] of this.pending) if (pair.expiresAt <= this.now()) this.pending.delete(id);
    return { supported: this.deps.supported, enabled: this.state.enabled, appId: credentials ? ("appId" in credentials ? credentials.appId : credentials.botId) : "", hasSecret: Boolean(credentials), state: this.transport?.state() ?? (this.error && this.state.enabled ? "failed" : "disconnected"), error: this.error,
      receptionBotId: this.state.receptionBotId, accounts: this.state.accounts.map(({ id, openId, botId, pairedAt }) => ({ id, openId, botId, pairedAt })), pendingPairings: this.pending.size, pendingReplies: this.state.replies.length, bots: this.deps.bots().map(({ id, name }) => ({ id, name })) };
  }
  async configure(appId: string, appSecret?: string): Promise<void> {
    if (this.deps.channel === "weixin") throw new Error("Use QR login for Weixin");
    const previous = this.savedCredentials();
    const secret = appSecret || (previous && "appId" in previous && previous.appId === appId ? previous.appSecret : "");
    await this.configureCredentials({ appId, appSecret: secret });
  }
  async configureCredentials(value: unknown): Promise<void> {
    if (!this.deps.supported) throw new Error("Messaging channels are unavailable in a team workspace");
    const credentials = channelCredentials(this.deps.channel, value), previous = this.savedCredentials();
    this.stop();
    if (!previous || channelIdentity(previous) !== channelIdentity(credentials)) {
      for (const account of this.state.accounts) this.deps.credentials.forget("im-channel", this.deps.channel + ":" + account.id);
      this.state.accounts = []; this.state.replies = []; this.state.seen = []; this.state.sequences = {};
    }
    const secret = "appSecret" in credentials ? credentials.appSecret : credentials.botToken;
    this.state.credentials = this.deps.credentials.save(JSON.stringify(credentials), this.scope(), true, [secret]);
    this.state.enabled = true; this.error = false; this.save(); await this.start();
  }
  async start(): Promise<void> {
    if (this.stopped || !this.state.enabled || !this.deps.supported || this.transport) return;
    try {
      const credentials = this.savedCredentials(); if (!credentials) return;
      this.abort = new AbortController();
      const signal = this.abort.signal;
      const transport = await this.deps.transport(credentials, event => { if (!signal.aborted) this.receive(event); });
      if (signal.aborted) { transport.close(); return; }
      this.transport = transport;
      await transport.start();
      if (!signal.aborted) void this.flush();
    } catch { this.error = true; }
  }
  stop(): void {
    this.abort.abort(); this.transport?.close(); this.transport = null; this.controls.clear(); this.pending.clear();
    for (const run of this.state.runs) if (this.state.accounts.some(account => account.id === run.accountId) && !this.state.replies.some(reply => reply.id === run.id)) this.state.replies.push({ ...run, text: this.line("server.imChannels.interrupted"), tries: 0, sequence: this.nextSequence(run.messageId) });
    if (this.state.runs.length) { this.state.runs = []; this.save(); }
  }
  async reconnect(): Promise<void> { this.stop(); this.error = false; await this.start(); }
  disconnect(): void {
    this.stop(); for (const account of this.state.accounts) this.deps.credentials.forget("im-channel", this.deps.channel + ":" + account.id); this.state = { ...this.state, enabled: false, credentials: undefined, accounts: [], replies: [], runs: [] }; this.save(); this.deps.credentials.forget("im-channel", this.deps.channel); this.error = false;
  }
  close(): void { this.stopped = true; this.stop(); clearInterval(this.retryTimer); }
  setReception(botId: string | null): void {
    if (botId && !this.deps.bots().some(bot => bot.id === botId)) throw new Error("No such bot");
    this.state.receptionBotId = botId; this.save();
  }
  pair(code: string): void {
    if (!/^\d{6}$/.test(code)) throw new Error("Invalid or expired pairing code");
    const hash = createHash("sha256").update(code).digest();
    const found = [...this.pending].find(([, pair]) => pair.expiresAt > this.now() && timingSafeEqual(hash, pair.hash));
    if (!found || this.state.accounts.length >= 20) throw new Error("Invalid or expired pairing code");
    const [openId, pair] = found; this.pending.delete(openId);
    if (!this.state.accounts.some(account => account.openId === openId)) this.state.accounts.push({ id: randomUUID(), openId, chatId: pair.chatId, botId: null, pairedAt: this.now(), threads: {} });
    const account = this.state.accounts.find(one => one.openId === openId)!; this.saveContext(account, pair.contextToken); this.save();
  }
  private saveContext(account: Account, token?: string): void {
    if (!token) return;
    account.context = this.deps.credentials.save(token, this.scope("reply-context", this.deps.channel + ":" + account.id), true, [token]); this.save();
  }
  setAccountBot(id: string, botId: string | null): void {
    const account = this.state.accounts.find(one => one.id === id);
    if (!account || (botId && !this.deps.bots().some(bot => bot.id === botId))) throw new Error("No such account or bot");
    account.botId = botId; this.save();
  }
  revoke(id: string): void {
    this.stop(); this.deps.credentials.forget("im-channel", this.deps.channel + ":" + id); this.state.accounts = this.state.accounts.filter(account => account.id !== id); this.state.replies = this.state.replies.filter(reply => reply.accountId !== id); this.save(); void this.start();
  }
  retryReplies(): void { for (const reply of this.state.replies) reply.tries = 0; this.save(); void this.flush(); }
  receive(event: unknown): void {
    const message = this.deps.parse(event);
    if (!message || !this.transport || this.abort.signal.aborted || this.state.seen.includes(message.messageId)) return;
    const discarded = this.state.seen.length >= SEEN_LIMIT ? this.state.seen[0] : undefined;
    if (discarded) delete this.state.sequences[discarded];
    this.state.seen = [...this.state.seen.slice(-(SEEN_LIMIT - 1)), message.messageId];
    const account = this.state.accounts.find(one => one.openId === message.openId && one.chatId === message.chatId);
    if (!account) { this.save(); void this.challenge(message); return; }
    this.saveContext(account, message.contextToken);
    const control = /^(allow|deny|answer|允许|拒绝|答复)\s+([a-f0-9]{8})(?:\s+([\s\S]+))?$/i.exec(message.text.trim());
    if (control) { this.save(); void this.answerControl(account, message, control); return; }
    const queue = this.queues.get(account.id) ?? { tail: Promise.resolve(), count: 0 };
    if (queue.count >= 10 || this.state.replies.length >= 100) { this.error = true; this.save(); return; }
    const run = { id: randomUUID(), accountId: account.id, messageId: message.messageId }; this.state.runs.push(run); this.save();
    const signal = this.abort.signal; queue.count++;
    queue.tail = queue.tail.then(async () => { if (!signal.aborted) await this.process(account, message, signal, run.id); }).catch(() => { this.error = true; }).finally(() => { this.state.runs = this.state.runs.filter(one => one.id !== run.id); this.save(); queue.count--; if (!queue.count && this.queues.get(account.id) === queue) this.queues.delete(account.id); });
    this.queues.set(account.id, queue);
  }
  private async challenge(message: PrivateTextMessage): Promise<void> {
    for (const [id, pair] of this.pending) if (pair.expiresAt <= this.now()) this.pending.delete(id);
    const old = this.pending.get(message.openId);
    if (old && old.expiresAt > this.now() && this.now() - old.sentAt < 30_000) return;
    if (this.pending.size >= 100 && !old) return;
    let code: string, hash: Buffer;
    do { code = String(randomInt(100000, 1000000)); hash = createHash("sha256").update(code).digest(); } while ([...this.pending.values()].some(one => timingSafeEqual(hash, one.hash)));
    this.pending.set(message.openId, { hash, chatId: message.chatId, contextToken: message.contextToken, expiresAt: this.now() + PAIR_MS, sentAt: this.now() });
    try { await this.transport?.reply(message.messageId, this.line("server.imChannels.pair", { code }), randomUUID(), { openId: message.openId, contextToken: message.contextToken, sequence: 1 }); } catch { this.error = true; }
  }
  private nextSequence(messageId: string): number {
    const previous = this.state.sequences[messageId], sequence = (typeof previous === "number" ? previous : 0) + 1;
    this.state.sequences = { ...this.state.sequences, [messageId]: sequence }; return sequence;
  }
  private queueReply(accountId: string, messageId: string, text: string, id: string = randomUUID()): void {
    let chunks = Array.from(text || this.line("server.imChannels.noReply"));
    const limit = this.deps.channel === "qq" ? 3000 : 36_000;
    if (chunks.length > limit) { const notice = Array.from("\n\n" + this.line("server.imChannels.truncated")); chunks = [...chunks.slice(0, limit - notice.length), ...notice]; }
    for (let offset = 0; offset < chunks.length; offset += 3000) { const sequence = this.nextSequence(messageId); this.state.replies.push({ id: offset ? randomUUID() : id, accountId, messageId, text: chunks.slice(offset, offset + 3000).join(""), tries: 0, sequence }); }
    this.save(); void this.flush();
  }
  private flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (!this.transport || this.transport.state() !== "connected" || this.abort.signal.aborted) return Promise.resolve();
    const transport = this.transport, signal = this.abort.signal;
    let failed = false;
    this.flushing = (async () => {
      while (!signal.aborted) {
        const reply = this.state.replies.find(one => one.tries < 5 && this.state.accounts.some(account => account.id === one.accountId));
        if (!reply) return;
        reply.tries++; this.save();
        try { const account = this.state.accounts.find(one => one.id === reply.accountId)!; const contextToken = account.context ? this.deps.credentials.read(account.context, this.scope("reply-context", this.deps.channel + ":" + account.id)) : undefined; await transport.reply(reply.messageId, reply.text, reply.id, { openId: account.openId, contextToken, sequence: reply.sequence ?? 1 }); this.state.replies = this.state.replies.filter(one => one.id !== reply.id); this.save(); }
        catch { this.error = true; failed = true; break; }
      }
    })().finally(() => { this.flushing = null; if (!failed && this.state.replies.some(reply => reply.tries === 0)) queueMicrotask(() => { void this.flush(); }); });
    return this.flushing;
  }
  private async process(account: Account, message: PrivateTextMessage, signal: AbortSignal, runId: string): Promise<void> {
    if (!this.state.accounts.includes(account)) return;
    const bots = this.deps.bots(), switchBot = /^\/bot\s+(.+)$/i.exec(message.text.trim());
    if (switchBot) {
      const candidates = bots.filter(bot => bot.name.toLowerCase() === switchBot[1]!.trim().toLowerCase());
      if (candidates.length !== 1) this.queueReply(account.id, message.messageId, this.line("server.imChannels.botMissing"));
      else { account.botId = candidates[0]!.id; this.save(); this.queueReply(account.id, message.messageId, this.line("server.imChannels.switched", { name: candidates[0]!.name })); }
      return;
    }
    const selected = account.botId ?? this.state.receptionBotId;
    const bot = bots.find(one => one.id === selected) ?? bots.find(one => one.id === this.state.receptionBotId) ?? bots.find(one => Boolean(one.defaultBot));
    if (!bot) { this.queueReply(account.id, message.messageId, this.line("server.imChannels.botMissing")); return; }
    let threadId = account.threads[bot.id];
    if (!threadId || !this.deps.threadExists(bot.id, threadId)) { threadId = this.deps.openThread(bot.id, account.openId); account.threads[bot.id] = threadId; this.save(); }
    this.queueReply(account.id, message.messageId, this.line("server.imChannels.received"));
    try {
      const answer = await this.deps.run({ botId: bot.id, threadId, text: message.text, sendId: `${this.deps.channel}:${message.messageId}`, signal,
        request: request => {
          if ([...this.controls.values()].some(one => one.id === request.id && one.accountId === account.id)) return;
          const code = randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();
          this.controls.set(code, { ...request, accountId: account.id, expiresAt: this.now() + 15 * 60_000 });
          this.queueReply(account.id, message.messageId, this.line(request.kind === "permission" ? "server.imChannels.approval" : "server.imChannels.question", { code, text: request.text.slice(0, 2000) }));
        },
        resolved: id => { for (const [code, request] of this.controls) if (request.id === id) this.controls.delete(code); },
      });
      if (!signal.aborted && this.state.accounts.includes(account)) this.queueReply(account.id, message.messageId, answer, runId);
    } catch { if (!signal.aborted && this.state.accounts.includes(account)) this.queueReply(account.id, message.messageId, this.line("server.imChannels.failed"), runId); }
    finally { for (const [code, request] of this.controls) if (request.accountId === account.id) this.controls.delete(code); }
  }
  private async answerControl(account: Account, message: PrivateTextMessage, match: RegExpExecArray): Promise<void> {
    const code = match[2]!.toUpperCase(), request = this.controls.get(code);
    if (!request || request.accountId !== account.id || request.expiresAt <= this.now()) { this.queueReply(account.id, message.messageId, this.line("server.imChannels.expired")); return; }
    const word = match[1]!.toLowerCase(), behavior = word === "allow" || word === "允许" ? "allow" : word === "deny" || word === "拒绝" ? "deny" : "answer";
    if ((request.kind === "question" && behavior !== "answer" && behavior !== "deny") || (request.kind === "permission" && behavior === "answer") || (behavior === "answer" && !match[3]?.trim())) { this.queueReply(account.id, message.messageId, this.line("server.imChannels.expired")); return; }
    this.controls.delete(code);
    try { await this.deps.answer(request.threadId, request.id, behavior, match[3]?.trim()); } catch { this.queueReply(account.id, message.messageId, this.line("server.imChannels.expired")); }
  }
}
