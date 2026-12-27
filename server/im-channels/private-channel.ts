import { createHash, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { feishuTableApi, parseTable, tableGrant, tableRequest, type TableGrant } from "./feishu-base.ts";
import { sendRunner } from "./feishu-send.ts";
import { tableRunner } from "./feishu-base-tool.ts";
import { trackConnectorWork } from "../connector-packages/activity.ts";
import type { ChannelStatus, ImChannelId } from "../../shared/im-channels.ts";
import { redactSecretsInText } from "../redact.ts";
import type { RoutineRun } from "../routines.ts";
import { qqPrompt } from "./qq-content.ts";
import { qqProgress } from "./qq-progress.ts";
import { replyParts } from "./adapter.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { CredentialStore } from "../credential-store.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { channelCredentials, channelIdentity, type ChannelConnector, type ChannelCredentials, type ChannelTransport, type ChannelTransportFactory, type PrivateTextMessage } from "./transport.ts";

const exchangeSchema = z.object({
  botId: z.string(), runId: z.string(), receivedAt: z.number(),
  reply: z.enum(["unconfirmed", "accepted", "failed"]), replyAt: z.number().optional(),
});
const accountSchema = z.object({ id: z.string(), openId: z.string(), chatId: z.string(), botId: z.string().nullable(), pairedAt: z.number(), group: z.literal(true).optional(), notifyBotId: z.string().optional(), notified: z.array(z.string()).optional(), threads: z.record(z.string(), z.string()), context: z.string().optional(), exchange: exchangeSchema.optional() });
const replySchema = z.object({ id: z.string(), accountId: z.string(), messageId: z.string(), text: z.string(), tries: z.number().default(0), sequence: z.number().optional(), exchangeId: z.string().optional() });
const runSchema = z.object({ id: z.string(), accountId: z.string(), messageId: z.string() });
const stateSchema = z.object({ version: z.literal(1), tables: z.array(tableGrant).optional(), enabled: z.boolean(), credentials: z.string().optional(), receptionBotId: z.string().nullable(), accounts: z.array(accountSchema), seen: z.array(z.string()), replies: z.array(replySchema), runs: z.array(runSchema), sequences: z.record(z.string(), z.number()).default({}) });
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
  saveImage?(bytes: Buffer, mime: string): { path: string };
  readImage?(path: string): Buffer | undefined;
  run(input: { image?(path: string): void; delta?(value: string): void; botId: string; threadId: string; text: string; sendId: string; signal: AbortSignal; request(value: ImRequest): void; resolved(id: string): void }): Promise<string>;
  answer(threadId: string, requestId: string, behavior: "allow" | "deny" | "answer", text?: string): Promise<void>;
  language(): string | undefined;
  parse(event: unknown, field?: ChannelConnector["textField"]): PrivateTextMessage | null;
  transport: ChannelTransportFactory;
  now?(): number;
}

export class PrivateMessageChannel {
  private readonly file: string;
  private state: State;
  private transport: ChannelTransport | null = null;
  private connector: ChannelConnector | null | undefined;
  private starting?: AbortSignal;
  private abort = new AbortController();
  private error = false;
  private stopped = false;
  private readonly now: () => number;
  private readonly answers = new Map<string, string>();
  private readonly pending = new Map<string, { group?: boolean; hash: Buffer; expiresAt: number; sentAt: number; chatId: string; contextToken?: string }>();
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
  get connectorPaused() { return this.connector === null; }
  get connectorBusy() { return this.queues.size > 0 || !!this.flushing; }
  private allows(tool: "table" | "send" | "schedule" | "group") {
    return this.connector === undefined || this.connector?.tools.includes(tool) === true;
  }
  setConnector(next: ChannelConnector | null | undefined): void {
    const wasPaused = this.connectorPaused;
    if (next && (!next.instance || !Number.isInteger(next.replyLimit) || next.replyLimit < 1000 || next.replyLimit > 3000
      || !["content", "text"].includes(next.textField) || !next.tools.includes("receive") || !next.tools.includes("reply"))) next = null;
    this.connector = next && { ...next, tools: [...next.tools] };
    if (this.connectorPaused && !wasPaused) this.stop();
    if (wasPaused && !this.connectorPaused) void this.start();
  }
  private scope(field = "credentials", owner: string = this.deps.channel) { return { kind: "im-channel" as const, owner, target: this.deps.channel === "feishu" ? "https://open.feishu.cn" : this.deps.channel === "qq" ? "https://api.sgroup.qq.com" : "https://ilinkai.weixin.qq.com", field }; }
  private line(key: ServerLineKey, params?: Record<string, string | number>): string { return serverLine(this.deps.language(), key, params); }
  private save(): void { writeFileAtomic(this.file, JSON.stringify(this.state), { mode: 0o600 }); }
  private savedCredentials(): ChannelCredentials | null {
    if (!this.state.credentials) return null;
    return channelCredentials(this.deps.channel, JSON.parse(this.deps.credentials.read(this.state.credentials, this.scope())));
  }
  private connectionState() {
    return this.transport?.state() ?? (this.error && this.state.enabled ? "failed" : "disconnected");
  }
  private recipient(account: Pick<Account, "group" | "botId">, bots: ReturnType<PrivateChannelDeps["bots"]>) {
    return bots.find(one => one.id === (account.botId ?? this.state.receptionBotId))
      ?? (account.group ? undefined : bots.find(one => one.id === this.state.receptionBotId) ?? bots.find(one => Boolean(one.defaultBot)));
  }
  botStatus(botId: string) {
    const bots = this.deps.bots();
    const routed = this.state.accounts.filter(account => this.recipient(account, bots)?.id === botId);
    const groups = routed.filter(account => account.group).length;
    const latest = routed.flatMap(({ exchange }) => exchange?.botId === botId ? [exchange] : [])
      .sort((a, b) => b.receivedAt - a.receivedAt)[0];
    return {
      channel: this.deps.channel, enabled: this.state.enabled, state: this.connectionState(),
      defaultForNewAccounts: this.recipient({ botId: null }, bots)?.id === botId,
      pairedPrivateForThisBot: routed.length - groups, pairedGroupsForThisBot: groups,
      ...(["feishu", "qq"].includes(this.deps.channel) && {
        scheduledPrivateForThisBot: this.allows("schedule") ? routed.filter(item => !item.group && item.notifyBotId === botId
          && (this.deps.channel !== "qq" || item.botId === botId)).length : 0,
      }),
      lastConversation: latest ? { receivedAt: latest.receivedAt, reply: latest.reply, replyAt: latest.replyAt } : null,
    };
  }
  status(): ChannelStatus {
    let credentials: ChannelCredentials | null = null;
    try { credentials = this.savedCredentials(); } catch { this.error = true; }
    for (const [id, pair] of this.pending) if (pair.expiresAt <= this.now()) this.pending.delete(id);
    const feishuIssue = this.deps.channel !== "feishu" || !this.state.enabled ? undefined
      : !credentials ? "vault" : !this.transport && this.error ? "startup" : this.transport?.feishuIssue?.();
    const latest = this.state.accounts.flatMap(account => account.exchange ?? []).sort((a, b) => b.receivedAt - a.receivedAt)[0];
    return { supported: this.deps.supported, enabled: this.state.enabled, appId: credentials ? ("appId" in credentials ? credentials.appId : credentials.botId) : "", hasSecret: Boolean(credentials), state: this.connectionState(), error: this.error, feishuIssue,
      ...(this.deps.channel === "feishu" ? { tables: this.state.tables?.map(({ id, name, tableId, botId, writable, accountId }) => ({ id, name, tableId, botId, writable, accountId })) ?? [] } : {}),
      lastConversation: latest && { receivedAt: latest.receivedAt, reply: latest.reply, replyAt: latest.replyAt },
      receptionBotId: this.state.receptionBotId, accounts: this.state.accounts.map(({ id, openId, botId, pairedAt, group, notifyBotId }) => ({ id, openId, botId, pairedAt, group, notifyBotId, ...(this.deps.channel === "feishu" && { routedBotId: this.recipient({ botId }, this.deps.bots())?.id }) })), pendingPairings: this.pending.size, pendingReplies: this.state.replies.length, bots: this.deps.bots().map(({ id, name }) => ({ id, name })) };
  }
  private tableCredentials() {
    const credentials = this.savedCredentials();
    if (!this.allows("table") || this.deps.channel !== "feishu" || !this.state.enabled || !credentials || !("appId" in credentials)) throw Error("Feishu unavailable");
    return credentials;
  }
  async grantTable(input: unknown) {
    const request = tableRequest.parse(input), grant = parseTable(request);
    const credentials = this.tableCredentials(), signal = this.abort.signal, instance = this.connector?.instance;
    const valid = () => {
      const bots = this.deps.bots(), account = this.state.accounts.find(item => item.id === grant.accountId);
      return !signal.aborted && this.allows("table") && instance === this.connector?.instance && credentials.appId === request.appId && bots.some(bot => bot.id === grant.botId)
        && (!grant.accountId || Boolean(account && !account.group && this.recipient(account, bots)?.id === grant.botId))
        && (this.state.tables?.length ?? 0) < 20 && !this.state.tables?.some(item => item.botId === grant.botId &&
          (item.name === grant.name || (item.base === grant.base && item.tableId === grant.tableId)));
    };
    const api = feishuTableApi(credentials, grant, signal, valid);
    await api.connect();
    await api.query({ limit: 1 });
    if (!valid()) throw Error("Invalid grant");
    const previous = this.state.tables;
    this.state.tables = [...previous ?? [], grant];
    try { this.save(); } catch (error) { this.state.tables = previous; throw error; }
  }
  revokeTable(id: string) {
    this.state.tables = this.state.tables?.filter(grant => grant.id !== id);
    this.save();
  }
  sendTool(botId: string) {
    const transport = this.transport, instance = this.connector?.instance;
    if (this.deps.channel !== "feishu" || !this.deps.supported || !transport?.sendPrivate) return;
    const recipients = () => {
      if (!this.allows("send") || this.connector?.instance !== instance || !this.state.enabled || this.transport !== transport || transport.state() !== "connected") return [];
      const bots = this.deps.bots();
      return this.state.accounts.filter(account => !account.group && this.recipient(account, bots)?.id === botId);
    };
    if (!recipients().length) return;
    const send = sendRunner(recipients,
      (suffix, text) => this.line("server.imChannels.feishuSend", { suffix, text }), transport.sendPrivate.bind(transport));
    return (...args: Parameters<typeof send>) => trackConnectorWork("feishu", send(...args));
  }
  tableTool(botId: string, incoming?: { threadId: string; sendId?: string }) {
    if (this.deps.channel !== "feishu" || !this.state.tables?.length || !this.state.enabled || !this.deps.supported) return;
    const signal = this.abort.signal, instance = this.connector?.instance;
    const authorized = (grant: TableGrant) => {
      if (signal.aborted || !this.allows("table") || this.connector?.instance !== instance || grant.botId !== botId || !this.state.tables?.includes(grant)) return false;
      const bots = this.deps.bots();
      if (!incoming) return bots.some(bot => bot.id === botId);
      const account = this.state.accounts.find(item => item.id === grant.accountId);
      return Boolean(account && !account.group && account.threads[botId] === incoming.threadId && this.recipient(account, bots)?.id === botId
        && this.state.runs.some(run => run.accountId === account.id && "feishu:" + run.messageId === incoming.sendId && account.exchange?.runId === run.id));
    };
    const grants = this.state.tables.filter(authorized);
    if (!grants.length) return;
    const table = tableRunner(grants, authorized, () => this.tableCredentials(), this.deps.language());
    return (...args: Parameters<typeof table>) => trackConnectorWork("feishu", table(...args));
  }
  async configure(appId: string, appSecret?: string): Promise<void> {
    if (this.deps.channel === "weixin") throw new Error("Use QR login for Weixin");
    const previous = this.savedCredentials();
    const secret = appSecret || (previous && "appId" in previous && previous.appId === appId ? previous.appSecret : "");
    await this.configureCredentials({ appId, appSecret: secret });
  }
  async configureCredentials(value: unknown, scanOwner?: string): Promise<void> {
    if (this.connectorPaused) throw Error("Connector unavailable");
    if (!this.deps.supported) throw new Error("Messaging channels are unavailable in a team workspace");
    const credentials = channelCredentials(this.deps.channel, value), previous = this.savedCredentials();
    this.stop();
    if (!previous || !channelIdentity(credentials) || channelIdentity(previous) !== channelIdentity(credentials)) {
      for (const account of this.state.accounts) this.deps.credentials.forget("im-channel", this.deps.channel + ":" + account.id);
      this.state.tables = undefined; this.state.accounts = []; this.state.replies = []; this.state.seen = []; this.state.sequences = {};
    }
    const secret = "appSecret" in credentials ? credentials.appSecret : credentials.botToken;
    this.state.credentials = this.deps.credentials.save(JSON.stringify(credentials), this.scope(), true, [secret]);
    if (scanOwner && this.deps.channel !== "qq" && this.state.accounts.length < 20 && !this.state.accounts.some(a => a.openId === scanOwner)) {
      this.state.accounts.push({ id: randomUUID(), openId: scanOwner, chatId: "", botId: null, pairedAt: this.now(), threads: {} });
    }
    this.state.enabled = true; this.error = false; this.save(); await this.start();
  }
  async start(): Promise<void> {
    if (this.connectorPaused || this.stopped || !this.state.enabled || !this.deps.supported || this.transport || (this.starting && !this.starting.aborted)) return;
    this.abort = new AbortController();
    const signal = this.abort.signal;
    this.starting = signal;
    try {
      const credentials = this.savedCredentials(); if (!credentials) return;
      const transport = await this.deps.transport(credentials, event => { if (!signal.aborted) this.receive(event); });
      if (signal.aborted) { transport.close(); return; }
      this.transport = transport;
      await transport.start();
      if (!signal.aborted) void this.flush();
    } catch {
      if (signal.aborted) return;
      this.error = true;
      this.transport?.close();
      this.transport = null;
    } finally { if (this.starting === signal) this.starting = undefined; }
  }
  stop(): void {
    this.abort.abort(); this.answers.clear(); this.transport?.close(); this.transport = null; this.controls.clear(); this.pending.clear();
    for (const run of this.state.runs) if (this.state.accounts.some(account => account.id === run.accountId) && !this.state.replies.some(reply => reply.id === run.id)) this.state.replies.push({ ...run, text: this.line("server.imChannels.interrupted"), tries: 0, sequence: this.nextSequence(run.messageId) });
    if (this.connectorPaused) for (const reply of this.state.replies) reply.tries = 5;
    if (this.state.runs.length || (this.connectorPaused && this.state.replies.length)) { this.state.runs = []; this.save(); }
  }
  async reconnect(): Promise<void> { this.stop(); this.error = false; await this.start(); }
  disconnect(): void {
    this.stop(); for (const account of this.state.accounts) this.deps.credentials.forget("im-channel", this.deps.channel + ":" + account.id); this.state = { ...this.state, enabled: false, credentials: undefined, tables: undefined, accounts: [], replies: [], runs: [] }; this.save(); this.deps.credentials.forget("im-channel", this.deps.channel); this.error = false;
  }
  close(): void { this.stopped = true; this.stop(); clearInterval(this.retryTimer); }
  setReception(botId: string | null): void {
    if (botId && !this.deps.bots().some(bot => bot.id === botId)) throw new Error("No such bot");
    if (this.deps.channel === "feishu" && this.state.receptionBotId !== botId)
      for (const account of this.state.accounts) if (!account.botId) account.notifyBotId = undefined;
    this.state.receptionBotId = botId; this.save();
  }
  pair(code: string, groupBotId?: string): void {
    if (this.connectorPaused || (groupBotId && !this.allows("group"))) throw Error("Pairing unavailable");
    if (!/^\d{6}$/.test(code)) throw new Error("Invalid or expired pairing code");
    const hash = createHash("sha256").update(code).digest();
    const found = [...this.pending].find(([, pair]) => pair.expiresAt > this.now() && timingSafeEqual(hash, pair.hash));
    if (!found || this.state.accounts.length >= 20) throw new Error("Invalid or expired pairing code");
    const [openId, pair] = found;
    if (Boolean(pair.group) !== Boolean(groupBotId) || (groupBotId && !this.deps.bots().some(bot => bot.id === groupBotId))) throw Error("Check QQ group and Bot");
    this.pending.delete(openId);
    if (!this.state.accounts.some(account => account.openId === openId)) this.state.accounts.push({ id: randomUUID(), openId, chatId: pair.chatId, group: pair.group || undefined, botId: groupBotId ?? null, pairedAt: this.now(), threads: {} });
    const account = this.state.accounts.find(one => one.openId === openId)!; this.saveContext(account, pair.contextToken); this.save();
  }
  private saveContext(account: Account, token?: string): void {
    if (!token) return;
    account.context = this.deps.credentials.save(token, this.scope("reply-context", this.deps.channel + ":" + account.id), true, [token]); this.save();
  }
  setAccountBot(id: string, botId: string | null): void {
    const account = this.state.accounts.find(one => one.id === id);
    if (!account || (account.group && !botId) || (botId && !this.deps.bots().some(bot => bot.id === botId))) throw new Error("No such account or bot");
    if (account.botId !== botId) { this.answers.delete(id); account.notifyBotId = undefined; }
    account.botId = botId; this.save();
  }
  notifyAccount(id: string, botId: string | null): void {
    if (botId && !this.allows("schedule")) throw Error("Notifications unavailable");
    const account = this.state.accounts.find(one => one.id === id);
    if (!account || account.group || !["qq", "feishu"].includes(this.deps.channel)) throw Error("Select a paired private Bot");
    const bots = this.deps.bots();
    const target = this.deps.channel === "qq" ? account.botId : this.recipient(account, bots)?.id;
    if (botId !== null && (target !== botId || !bots.some(bot => bot.id === botId))) throw Error("Select a paired private Bot");
    account.notifyBotId = botId ?? undefined;
    this.save();
  }
  async notifyRoutine(run: RoutineRun): Promise<void> {
    const transport = this.transport;
    if (!transport || !this.state.enabled || !this.deps.supported || !this.allows("schedule")) return;
    const qq = this.deps.channel === "qq" ? transport.qq : undefined;
    const push = qq ? (id: string, text: string) => qq.push(id, text)
      : this.deps.channel === "feishu" ? transport.sendPrivate?.bind(transport) : undefined;
    if (!push || run.manual || run.triggerSource !== "schedule" || run.target !== "bot" || run.resultMode === "silent" || !run.finishedAt) return;
    if (run.status !== "completed" && run.status !== "failed" && run.status !== "missed" && run.status !== "cancelled") return;
    const bot = this.deps.bots().find(bot => bot.id === run.botId);
    if (!bot) return;
    for (const account of this.state.accounts) {
      if (this.transport !== transport || !this.allows("schedule") || account.group || account.notifyBotId !== run.botId || account.notified?.includes(run.id)) continue;
      if (qq ? account.botId !== run.botId : this.recipient(account, this.deps.bots())?.id !== run.botId) continue;
      account.notified = [...(account.notified ?? []).slice(-199), run.id];
      const result = this.line(({
        completed: "server.imChannels.routine.completed", failed: "server.imChannels.routine.failed",
        missed: "server.imChannels.routine.missed", cancelled: "server.imChannels.routine.cancelled",
      } as const)[run.status], { name: run.routineName, bot: bot.name });
      try {
        this.save();
        const text = redactSecretsInText(result + (run.status === "completed" && run.output ? "\n" + Array.from(run.output).slice(0, 800).join("") : ""));
        await trackConnectorWork(this.deps.channel,
          push(account.openId, text, createHash("sha256").update(account.id + ":" + run.id).digest("hex").slice(0, 32)));
      } catch { this.error = true; }
    }
  }
  revoke(id: string): void {
    for (const table of this.state.tables ?? []) if (table.accountId === id) table.accountId = undefined;
    this.stop(); this.deps.credentials.forget("im-channel", this.deps.channel + ":" + id); this.state.accounts = this.state.accounts.filter(account => account.id !== id); this.state.replies = this.state.replies.filter(reply => reply.accountId !== id); this.save(); void this.start();
  }
  retryReplies(): void { for (const reply of this.state.replies) reply.tries = 0; this.save(); void this.flush(); }
  receive(event: unknown): void {
    if (this.connectorPaused || !this.transport || this.abort.signal.aborted) return;
    const message = this.deps.parse(event, this.connector?.textField);
    if (!message || (message.group && !this.allows("group"))) return;
    const key = message.group ? "group:" + message.chatId : message.openId;
    const seen = message.group ? key + ":" + message.messageId : message.messageId;
    if (this.state.seen.includes(seen)) return;
    const discarded = this.state.seen.length >= SEEN_LIMIT ? this.state.seen[0] : undefined;
    if (discarded) delete this.state.sequences[discarded];
    this.state.seen = [...this.state.seen.slice(-(SEEN_LIMIT - 1)), seen];
    // A verified QR identity has no chat ID until that same user sends a private message.
    const account = this.state.accounts.find(one => one.openId === key && Boolean(one.group) === Boolean(message.group) &&
      (one.chatId === message.chatId || (!one.chatId && !message.group && this.deps.channel !== "qq")));
    if (!account) {
      this.save();
      if (!message.group || /^\/pair$/i.test(message.text.trim())) void this.challenge(message, key);
      return;
    }
    if (!account.chatId) account.chatId = message.chatId;
    this.saveContext(account, message.contextToken);
    const control = /^(allow|deny|answer|允许|拒绝|答复)\s+([a-f0-9]{8})(?:\s+([\s\S]+))?$/i.exec(message.text.trim());
    if (control && !message.media && !message.quote) {
      this.save();
      if (!account.group) void this.answerControl(account, message, control);
      return;
    }
    if (this.state.replies.length >= 100) { this.error = true; this.save(); return; }
    if (account.group && /^\/(bot|pair|recall|file|status)\b/i.test(message.text.trim())) { this.save(); return; }
    if (!account.group && this.transport.qq && !message.media && !message.quote && /^\/(status|recall|file)$/i.test(message.text.trim())) {
      this.save(); void this.command(account, message); return;
    }
    const queue = this.queues.get(account.id) ?? { tail: Promise.resolve(), count: 0 };
    if (queue.count >= 10) { this.error = true; this.save(); return; }
    const run = { id: randomUUID(), accountId: account.id, messageId: message.messageId }; this.state.runs.push(run); this.save();
    const signal = this.abort.signal; queue.count++;
    queue.tail = queue.tail.then(async () => { if (!signal.aborted) await this.process(account, message, signal, run.id); }).catch(() => { this.error = true; }).finally(() => { this.state.runs = this.state.runs.filter(one => one.id !== run.id); this.save(); queue.count--; if (!queue.count && this.queues.get(account.id) === queue) this.queues.delete(account.id); });
    this.queues.set(account.id, queue);
  }
  private async command(account: Account, message: PrivateTextMessage) {
    const qq = this.transport?.qq, command = message.text.trim().toLowerCase();
    if (!qq) return;
    if (command === "/status") {
      const waiting = [...this.controls.values()].some(item => item.accountId === account.id && item.expiresAt > this.now());
      const count = this.queues.get(account.id)?.count ?? 0;
      this.queueReply(account.id, message.messageId, this.line(waiting ? "server.imChannels.waiting" : count ? "server.imChannels.running" : "server.imChannels.idle", { count }));
      return;
    }
    try {
      if (command === "/recall") await qq.recall(account.openId);
      else {
        const text = this.answers.get(account.id);
        if (!text) throw Error("No answer");
        await qq.file(account.openId, message.messageId, text);
      }
    } catch {
      if (this.transport?.qq === qq) this.queueReply(account.id, message.messageId, this.line(command === "/recall" ? "server.imChannels.recallFailed" : "server.imChannels.fileFailed"));
    }
  }
  private async challenge(message: PrivateTextMessage, key: string): Promise<void> {
    for (const [id, pair] of this.pending) if (pair.expiresAt <= this.now()) this.pending.delete(id);
    const old = this.pending.get(key);
    if (old && old.expiresAt > this.now() && this.now() - old.sentAt < 30_000) return;
    if (this.pending.size >= 100 && !old) return;
    let code: string, hash: Buffer;
    do { code = String(randomInt(100000, 1000000)); hash = createHash("sha256").update(code).digest(); } while ([...this.pending.values()].some(one => timingSafeEqual(hash, one.hash)));
    this.pending.set(key, { group: message.group, hash, chatId: message.chatId, contextToken: message.contextToken, expiresAt: this.now() + PAIR_MS, sentAt: this.now() });
    try { await this.transport?.reply(message.messageId, this.line(message.group ? "server.imChannels.groupPair" : "server.imChannels.pair", { code }), randomUUID(), { openId: message.group ? message.chatId : message.openId, group: message.group, contextToken: message.contextToken, sequence: 1 }); } catch { this.error = true; }
  }
  private nextSequence(messageId: string, accountId?: string): number {
    const group = accountId && this.state.accounts.find(account => account.id === accountId && account.group);
    if (group) messageId = group.openId + ":" + messageId;
    const previous = this.state.sequences[messageId], sequence = (typeof previous === "number" ? previous : 0) + 1;
    this.state.sequences = { ...this.state.sequences, [messageId]: sequence }; return sequence;
  }
  private queueReply(accountId: string, messageId: string, text: string, id: string = randomUUID(), finalAnswer = false): void {
    const exchangeId = finalAnswer ? id : undefined;
    let parts: string[];
    try {
      parts = replyParts(this.deps.channel, text || this.line("server.imChannels.noReply"), this.connector?.replyLimit ?? 3000, "\n\n" + this.line("server.imChannels.truncated"));
    } catch {
      this.error = true;
      const account = this.state.accounts.find(one => one.id === accountId);
      if (account && exchangeId) this.recordReply(account, exchangeId, "failed");
      this.save();
      return;
    }
    for (const [index, part] of parts.entries()) {
      const sequence = this.nextSequence(messageId, accountId);
      this.state.replies.push({ id: index ? randomUUID() : id, accountId, messageId, text: part, tries: 0, sequence, exchangeId });
    }
    this.save(); void this.flush();
  }
  private recordReply(account: Account, runId: string, reply: "accepted" | "failed") {
    if (account.exchange?.runId !== runId || !this.state.accounts.includes(account)) return;
    account.exchange.reply = reply;
    account.exchange.replyAt = this.now();
  }
  private due(reply: State["replies"][number]) {
    return reply.tries < (this.connector ? 1 : 5) && this.state.accounts.some(account => account.id === reply.accountId && (!account.group || this.allows("group")));
  }
  private flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (!this.transport || this.transport.state() !== "connected" || this.abort.signal.aborted) return Promise.resolve();
    const transport = this.transport, signal = this.abort.signal;
    let failed = false;
    this.flushing = (async () => {
      while (!signal.aborted) {
        const reply = this.state.replies.find(one => this.due(one));
        if (!reply) return;
        reply.tries++; this.save();
        const account = this.state.accounts.find(one => one.id === reply.accountId)!;
        try {
          const contextToken = account.context ? this.deps.credentials.read(account.context, this.scope("reply-context", this.deps.channel + ":" + account.id)) : undefined;
          await transport.reply(reply.messageId, reply.text, reply.id, { openId: account.group ? account.chatId : account.openId, group: account.group, contextToken, sequence: reply.sequence ?? 1 });
        } catch {
          if (reply.exchangeId) { this.recordReply(account, reply.exchangeId, "failed"); this.save(); }
          this.error = true; failed = true; break;
        }
        this.state.replies = this.state.replies.filter(one => one.id !== reply.id);
        if (reply.exchangeId && !this.state.replies.some(one => one.exchangeId === reply.exchangeId)) this.recordReply(account, reply.exchangeId, "accepted");
        this.save();
      }
    })().finally(() => { this.flushing = null; if (!failed && this.state.replies.some(reply => !reply.tries && this.due(reply))) queueMicrotask(() => { void this.flush(); }); });
    return this.flushing;
  }
  private async process(account: Account, message: PrivateTextMessage, signal: AbortSignal, runId: string): Promise<void> {
    if (!this.state.accounts.includes(account) || (account.group && !this.allows("group"))) return;
    const bots = this.deps.bots(), switchBot = !account.group && !message.media && !message.quote && /^\/bot\s+(.+)$/i.exec(message.text.trim());
    if (switchBot) {
      const candidates = bots.filter(bot => bot.name.toLowerCase() === switchBot[1]!.trim().toLowerCase());
      if (candidates.length !== 1) this.queueReply(account.id, message.messageId, this.line("server.imChannels.botMissing"));
      else { this.setAccountBot(account.id, candidates[0]!.id); this.queueReply(account.id, message.messageId, this.line("server.imChannels.switched", { name: candidates[0]!.name })); }
      return;
    }
    if (this.deps.channel === "qq" && !account.group) this.answers.delete(account.id);
    const bot = this.recipient(account, bots);
    if (!bot) { this.queueReply(account.id, message.messageId, this.line("server.imChannels.botMissing")); return; }
    account.exchange = { botId: bot.id, runId, receivedAt: this.now(), reply: "unconfirmed" };
    this.save();
    const threadKey = account.group ? JSON.stringify([bot.id, message.openId]) : bot.id;
    let threadId = account.threads[threadKey];
    if (!threadId || !this.deps.threadExists(bot.id, threadId)) {
      if (account.group && !threadId && Object.keys(account.threads).length >= 100) { this.error = true; this.save(); return; }
      threadId = this.deps.openThread(bot.id, account.group ? account.openId + ":" + message.openId : account.openId);
      account.threads[threadKey] = threadId; this.save();
    }
    let text = message.text;
    if (this.deps.channel === "qq") {
      try {
        text = await qqPrompt(message, signal, (bytes, mime) => {
          if (!this.deps.saveImage) throw Error("Missing image store");
          return this.deps.saveImage(bytes, mime);
        });
      } catch {
        if (!signal.aborted) {
          this.recordReply(account, runId, "failed");
          this.queueReply(account.id, message.messageId, this.line("server.imChannels.mediaFailed"), runId);
        }
        return;
      }
      if (signal.aborted || (account.group && (account.botId !== bot.id || !this.allows("group")))) return;
    }
    this.queueReply(account.id, message.messageId, this.line("server.imChannels.received"));
    const qq = this.transport?.qq;
    const replyLimit = this.connector?.replyLimit ?? 3000;
    const progress = !account.group && qq ? qqProgress(qq, account.openId, message.messageId, () => {
      const sequence = this.nextSequence(message.messageId); this.save(); return sequence;
    }, signal, replyLimit) : undefined;
    try {
      const sendId = account.group ? `qq:${account.id}:${message.messageId}` : `${this.deps.channel}:${message.messageId}`;
      let imagePath: string | undefined;
      const answer = await this.deps.run({ botId: bot.id, threadId, text, sendId, signal, delta: progress?.delta,
        image: progress ? path => { imagePath = path; } : undefined,
        request: request => {
          if (signal.aborted || request.threadId !== threadId) return;
          if (account.group) {
            void this.deps.answer(threadId, request.id, "deny").catch(() => { this.error = true; });
            this.queueReply(account.id, message.messageId, this.line("server.imChannels.groupBlocked")); return;
          }
          if ([...this.controls.values()].some(one => one.id === request.id && one.accountId === account.id)) return;
          const code = randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();
          this.controls.set(code, { ...request, accountId: account.id, expiresAt: this.now() + 15 * 60_000 });
          this.queueReply(account.id, message.messageId, this.line(request.kind === "permission" ? "server.imChannels.approval" : "server.imChannels.question", { code, text: request.text.slice(0, 2000) }));
        },
        resolved: id => { for (const [code, request] of this.controls) if (request.id === id) this.controls.delete(code); },
      });
      if (signal.aborted || !this.state.accounts.includes(account) || (account.group && !this.allows("group"))) return;
      if (imagePath && progress && qq) {
        try {
          const bytes = this.deps.readImage?.(imagePath);
          if (!bytes || bytes.length > 8 * 1024 * 1024) throw Error("Invalid reply image");
          await qq.image(account.openId, message.messageId, this.nextSequence(message.messageId), bytes, signal);
          if (!answer && !signal.aborted) { this.recordReply(account, runId, "accepted"); this.save(); }
          if (!answer || signal.aborted) return;
        } catch {
          if (signal.aborted) return;
          if (!answer) this.recordReply(account, runId, "failed");
          this.queueReply(account.id, message.messageId, this.line("server.imChannels.imageFailed"));
          if (!answer) return;
        }
      }
      if (progress && answer) {
        if (Buffer.byteLength(answer) <= 512_000) this.answers.set(account.id, answer); else this.answers.delete(account.id);
        const [final] = replyParts("qq", answer, replyLimit, "\n\n" + this.line("server.imChannels.truncated"));
        if (await progress.finish(final)) { this.recordReply(account, runId, "accepted"); this.save(); return; }
        if (signal.aborted) return;
      }
      this.queueReply(account.id, message.messageId, answer, runId, true);
    } catch {
      if (!signal.aborted && this.state.accounts.includes(account)) {
        this.recordReply(account, runId, "failed");
        this.queueReply(account.id, message.messageId, this.line("server.imChannels.failed"), runId);
      }
    }
    finally { progress?.stop(); for (const [code, request] of this.controls) if (request.accountId === account.id) this.controls.delete(code); }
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
