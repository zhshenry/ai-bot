import { setTimeout as delay } from "node:timers/promises";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { Socket } from "node:net";
import { Duplex } from "node:stream";
import WebSocket from "ws";
import { writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { killCliTree, spawnCli } from "./procs.ts";
import { codexHome } from "./drivers/codex-identity.ts";
import { codexLaunch, codexLaunchSlot, keepStopping } from "./drivers/codex-process.ts";
import { codexToolSurfaceArgs } from "./drivers/codex-tool-surface.ts";
import { recentCodexSignals, statusDirectory, statusRegistration } from "./codex-status-signals.ts";
import { codexAdapter } from "./codex-adapter.ts";

export interface CodexConversationQuery {
  application: string;
  action: "models" | "list" | "read" | "bind" | "unbind" | "bindings";
  threadId?: string;
  cursor?: string;
  limit?: number;
  includeSubagents?: boolean;
  overview?: boolean;
}

export interface CodexConversation {
  id: string;
  title: string;
  cwd: string;
  modelProvider: string;
  model?: string;
  status: string;
  activeFlags?: string[];
  createdAt?: number;
  ephemeral: boolean;
  updatedAt?: number;
  subagent?: true;
  parentThreadId?: string;
}

interface Binding { application: string; source: string; thread: CodexConversation }
const running = new Set<string>();
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

export function codexConversationSource(environment: Record<string, string>): string {
  const env = nativeCliEnvironment(environment), home = codexHome(env);
  if (!home) throw new Error("Codex conversation access requires an absolute CODEX_HOME.");
  const canonical = (path: string) => {
    let full = resolve(path);
    try { full = realpathSync(full); } catch { /* A new isolated home need not exist yet. */ }
    return process.platform === "win32" ? full.toLowerCase() : full;
  };
  return digest(JSON.stringify([canonical(home), canonical(env.CODEX_SQLITE_HOME || home)]));
}

function bindingFile(botId: string): string {
  if (!botId) throw new Error("Codex conversation bindings require a Bot identity.");
  return join(DATA_DIR, "codex-conversations", `${digest(botId)}.json`);
}

export function codexBindings(botId: string, application: string, source: string): CodexConversation[] {
  return readBindings(botId).filter(binding => binding.application === application && binding.source === source).map(binding => binding.thread);
}

function readBindings(botId: string): Binding[] {
  try {
    const stored: unknown = JSON.parse(readFileSync(bindingFile(botId), "utf8"));
    if (!Array.isArray(stored) || stored.some(binding => typeof binding?.application !== "string" || typeof binding?.source !== "string" || typeof binding?.thread?.id !== "string")) throw new Error("Invalid bindings");
    return stored;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error("Could not read this Bot's Codex conversation bindings.");
  }
}

export function setCodexBinding(botId: string, application: string, source: string, thread: CodexConversation, bound: boolean): void {
  const file = bindingFile(botId);
  const bindings = readBindings(botId).filter(binding => binding.application !== application || binding.source !== source || binding.thread.id !== thread.id);
  if (bound) bindings.push({ application, source, thread });
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(bindings), { mode: 0o600 });
}

export function lockCodexConversation(source: string, threadId: string, report?: (stage: "busy") => void): () => void {
  const key = `${source}:${threadId}`;
  if (running.has(key)) {
    report?.("busy");
    throw new Error("This Codex conversation is already running through AI Bot. Wait for it to finish.");
  }
  running.add(key);
  return () => { running.delete(key); };
}

export function codexConversation(thread: any): CodexConversation {
  if (typeof thread?.id !== "string" || typeof thread.cwd !== "string" || typeof thread.modelProvider !== "string") throw new Error("Codex returned incomplete conversation metadata. Update Codex before managing this conversation.");
  return { id: thread.id, title: String(thread.name || thread.preview || thread.id).slice(0, 500), cwd: thread.cwd,
    modelProvider: thread.modelProvider, status: typeof thread.status?.type === "string" ? thread.status.type : "unknown", ephemeral: thread.ephemeral === true,
    ...(Array.isArray(thread.status?.activeFlags) ? { activeFlags: thread.status.activeFlags.filter((value: unknown) => typeof value === "string").slice(0, 20) } : {}),
    ...(typeof thread.createdAt === "number" ? { createdAt: thread.createdAt } : {}),
    ...(typeof thread.model === "string" ? { model: thread.model } : {}),
    ...(typeof thread.updatedAt === "number" ? { updatedAt: thread.updatedAt } : {}) };
}

export function assertCodexConversationIdle(thread: CodexConversation, report?: (stage: "busy") => void): void {
  if (thread.ephemeral) throw new Error("Temporary Codex conversations cannot be bound or continued.");
  if (!thread.model) throw new Error("This Codex version does not expose the conversation's original model. Update Codex before binding or continuing it.");
  if (thread.status === "unknown") throw new Error("Codex did not provide the conversation state. Continuation readiness is unverified; check the original runtime or update Codex.");
  if (thread.status !== "idle" && thread.status !== "notLoaded") {
    if (thread.status === "active") report?.("busy");
    throw new Error("This Codex conversation is busy or unavailable. Finish its current turn before continuing it.");
  }
}

type Query = Partial<Omit<CodexConversationQuery, "action">> & { action: "list" | "read" | "inspect" | "status" };
type Request = (method: string, params: unknown) => Promise<any>;
class CodexPageTooLarge extends Error {}

export async function codexNativeModels(request: Request, application?: string) {
  const adapter = codexAdapter(application);
  const models: Array<{ model: string; efforts: string[]; isDefault: boolean }> = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = adapter.page(await request("model/list", { cursor, limit: 100 }));
    for (const raw of page.data) {
      const row = adapter.model(raw);
      const model = row?.model ?? row?.id;
      if (row?.hidden || typeof model !== "string" || !/^[\w][\w./:+-]{0,199}$/.test(model) || model.includes("::")) continue;
      const efforts = new Set<string>();
      if (Array.isArray(row.supportedReasoningEfforts)) for (const option of row.supportedReasoningEfforts) {
        const level = typeof option === "string" ? option : option?.reasoningEffort ?? option?.effort;
        if (typeof level === "string" && /^[\w-]{1,40}$/.test(level)) efforts.add(level);
      }
      models.push({ model, efforts: [...efforts], isDefault: row.isDefault === true });
    }
    cursor = page.nextCursor;
    if (cursor && (typeof cursor !== "string" || cursors.has(cursor) || cursors.size >= 9)) throw new Error("Codex returned an incomplete model catalog.");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return models;
}

export async function resolveCodexNativeSelection(request: Request, requested: { model?: string; effort?: string; application?: string },
  original: { model?: string | null; modelProvider: string | null }, effectiveConfig: unknown) {
  const catalog = await codexNativeModels(request, requested.application);
  const config = effectiveConfig as { model?: string; model_provider?: string } | undefined;
  const model = requested.model ?? original.model ?? config?.model ?? catalog.find(row => row.isDefault)?.model;
  const matches = catalog.filter(row => row.model === model);
  if (!model || matches.length !== 1) throw new Error("The target Codex model is unavailable or ambiguous. Check models for this connection before sending.");
  if (requested.effort !== undefined && !matches[0].efforts.includes(requested.effort)) throw new Error("This Codex model does not advertise the requested reasoning effort. Check models before sending.");
  const modelProvider = original.modelProvider ?? config?.model_provider ?? "openai";
  return {
    model, modelProvider, serviceTier: undefined,
    verify(result: { model?: string; modelProvider?: string }) {
      if (result?.model !== model || result?.modelProvider !== modelProvider) throw new Error("Codex did not confirm the requested model and original provider. No prompt was sent. Check native history before retrying.");
    },
  };
}

function awaitCompaction(threadId: string) {
  let resolve!: () => void, reject!: (error: Error) => void;
  const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
  let turnId: string | undefined;
  let compacted = false;
  return {
    promise, reject,
    notify(method: string, params: any) {
      if (params?.threadId !== threadId) return;
      if (method === "turn/started" && !turnId && typeof params.turn?.id === "string") turnId = params.turn.id;
      if (!turnId) return;
      if (method === "item/completed" && params.turnId === turnId && params.item?.type === "contextCompaction") compacted = true;
      if (method === "turn/completed" && params.turn?.id === turnId) {
        if (params.turn.status === "completed" && compacted) resolve();
        else reject(new Error("Codex compaction did not complete. Check the original session."));
      }
    },
  };
}

export async function withCodexConversationRpc<T>(
  cli: string, environment: Record<string, string>, signal: AbortSignal, use: (request: Request, reportedHome?: string) => Promise<T>, mode: boolean | "plugin" = false,
): Promise<T> {
  signal.throwIfAborted();
  const env = nativeCliEnvironment(environment), home = codexHome(env);
  if (!cli || !home) throw new Error("The connected Codex executable or native home is unavailable.");
  const release = await codexLaunchSlot(signal);
  if (!release) { signal.throwIfAborted(); throw new Error("Codex query was cancelled."); }
  let child: ReturnType<typeof spawnCli>;
  const shared = mode === true;
  const args = shared ? ["app-server", "proxy"] : mode === "plugin" ? ["app-server"] : ["app-server", ...codexToolSurfaceArgs()];
  const cwd = mode === "plugin" ? home : environment.HOME || environment.USERPROFILE || process.cwd();
  try { child = spawnCli(...codexLaunch(cli, args), { env, cwd, stdio: ["pipe", "pipe", "pipe"] }); }
  catch (error) { release(); throw error; }
  let nextId = 0, buffer = "", bytes = 0;
  const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  let compaction: ReturnType<typeof awaitCompaction> | undefined;
  let stopped: Error | undefined;
  let socket: WebSocket | undefined, rejectConnection: ((error: Error) => void) | undefined;
  const fail = (error: Error) => {
    stopped ??= error;
    compaction?.reject(error);
    rejectConnection?.(error);
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  };
  const abort = () => fail(new Error("Codex conversation query was cancelled."));
  let timer = setTimeout(() => fail(new Error("Codex conversation query timed out.")), 30_000);
  signal.addEventListener("abort", abort, { once: true });
  const unavailable = () => new Error(shared
    ? "The shared local Codex App Server is unavailable. The original CLI must be connected to the default local socket."
    : "Codex conversation process closed before answering.");
  child.stderr.resume();
  child.stdin.on("error", () => fail(unavailable()));
  child.on("error", () => fail(unavailable()));
  child.on("close", () => fail(unavailable()));
  const send = (value: object) => {
    const encoded = JSON.stringify(value);
    if (socket) socket.send(encoded);
    else child.stdin.write(`${encoded}\n`);
  };
  const receive = (line: string) => {
    if (!line.trim() || stopped) return;
    let message: any;
    try { message = JSON.parse(line); } catch { fail(new Error("Codex returned an invalid protocol response.")); return; }
    if (!message || typeof message !== "object") { fail(new Error("Codex returned an invalid protocol response.")); return; }
    if (message.method) {
      if (message.id === undefined) compaction?.notify(message.method, message.params);
      if (!shared && message.id !== undefined) send({ id: message.id, error: { code: -32601, message: "Conversation queries do not execute tools." } });
      return;
    }
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(Object.assign(new Error("Codex could not complete this conversation request. Check its ID and Codex version."), { code: message.error.code,
      emptyRollout: typeof message.error.message === "string" && /empty rollout|rollout (?:file )?is empty/i.test(message.error.message) }));
    else request.resolve(message.result);
  };
  const request: Request = (method, params) => {
    if (stopped) return Promise.reject(stopped);
    // Codex 0.171 acknowledges thread/compact/start before the separate compaction turn completes.
    if (method === "thread/compact/start") {
      if (compaction || !params || typeof params !== "object" || !("threadId" in params) || typeof params.threadId !== "string")
        return Promise.reject(new Error("Invalid Codex compaction request."));
      compaction = awaitCompaction(params.threadId);
      clearTimeout(timer);
      timer = setTimeout(() => fail(new Error("Codex compaction timed out.")), 120_000);
    }
    const reply = new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); send({ id, method, params }); });
    return method === "thread/compact/start" ? Promise.all([reply, compaction!.promise]).then(([result]) => result) : reply;
  };
  try {
    signal.throwIfAborted();
    if (shared) {
      // Node 24 accepts a pair of native streams, missing from the Duplex.from type overload.
      const wire = Duplex.from({ readable: child.stdout, writable: child.stdin } as unknown as Parameters<typeof Duplex.from>[0]);
      const transport = Object.assign(wire, { setTimeout: () => wire, setNoDelay: () => wire, setKeepAlive: () => wire }) as unknown as Socket;
      socket = new WebSocket("ws://localhost/", { createConnection: () => transport, handshakeTimeout: 5_500, maxPayload: 16 * 1024 * 1024, perMessageDeflate: false });
      socket.on("error", () => fail(unavailable()));
      socket.on("close", () => fail(unavailable()));
      socket.on("message", (data, binary) => { if (!binary) receive(data.toString()); });
      await new Promise<void>((resolve, reject) => {
        rejectConnection = reject;
        socket!.once("open", () => { rejectConnection = undefined; resolve(); });
      });
    } else {
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > 16 * 1024 * 1024) { fail(new CodexPageTooLarge("Codex history is too large for one page. Request fewer turns or update Codex for paged history.")); return; }
        buffer += chunk;
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
          receive(line);
        }
      });
    }
    const initialized = await request("initialize", { clientInfo: { name: "aibot_conversations", version: "1" }, capabilities: { experimentalApi: true } });
    send({ method: "initialized", params: {} });
    return await use(request, initialized?.codexHome);
  } finally {
    clearTimeout(timer); signal.removeEventListener("abort", abort); fail(new Error("Codex conversation query ended."));
    socket?.terminate();
    try { if (!await killCliTree(child)) void keepStopping(() => killCliTree(child), () => child.exitCode === null && child.signalCode === null); } finally { release(); }
  }
}

export function sharedHome(environment: Record<string, string>) {
  const env = nativeCliEnvironment(environment), home = codexHome(env);
  if (!home || env.CODEX_SQLITE_HOME && relative(home, env.CODEX_SQLITE_HOME)) return;
  try {
    // On Windows an AF_UNIX socket can appear in readdir but fail an ordinary file existence check.
    if (readdirSync(join(home, "app-server-control")).includes("app-server-control.sock")) return home;
  } catch { return; }
}

export async function accountKey(request: Request) {
  const { account } = await request("account/read", { refreshToken: false });
  if (account?.type !== "chatgpt" || typeof account.email !== "string" || !account.email.trim()) return;
  return digest(JSON.stringify([account.email, account.accountId ?? null]));
}

export function codexProfileKey(environment: Record<string, string>, key: string) {
  return digest(JSON.stringify([codexConversationSource(environment), key]));
}

export async function codexExecution(request: Request, profile: string | undefined, thread: any) {
  if (!profile || !hasStoredIdentity(thread) || thread.status?.type !== "active") return;
  const result = await request("thread/turns/list", { threadId: thread.id, itemsView: "notLoaded", sortDirection: "desc", limit: 1 });
  const turn = result?.data?.[0];
  if (!turn?.id || typeof turn.id !== "string" || turn.status !== "inProgress") return;
  return { executionKey: digest(JSON.stringify([profile, thread.cwd, thread.id, thread.path, thread.createdAt, turn.id])), activeTurnId: turn.id };
}

function hasStoredIdentity(thread: any) {
  return !!thread && !thread.ephemeral && typeof thread.path === "string" && isAbsolute(thread.path) && Number.isFinite(thread.createdAt);
}

function sameStoredThread(saved: any, live: any) {
  return hasStoredIdentity(saved) && !!live && !live.ephemeral && saved.id === live.id && saved.cwd === live.cwd &&
    saved.modelProvider === live.modelProvider && saved.path === live.path && saved.createdAt === live.createdAt;
}

function sameLoadedThread(saved: any, live: any) {
  return sameStoredThread(saved, live) && ["active", "idle"].includes(live.status?.type);
}

async function verifiedPeer<T>(cli: string, environment: Record<string, string>, signal: AbortSignal, key: string,
  use: (request: Request) => Promise<T>) {
  const home = sharedHome(environment);
  if (!home) return;
  return withCodexConversationRpc(cli, environment, signal, async (request, peer) => {
    if (typeof peer !== "string" || !isAbsolute(peer) || relative(home, peer) || await accountKey(request) !== key) return;
    return use(request);
  }, true);
}

export type CodexDeskQuery = { view: "index" | "native" | "live" | "bound"; cursor?: string; threadId?: string };
export type CodexDeskPage = { threads: CodexConversation[]; partial: boolean; nextCursor?: string; unresolved?: number };

export async function readCodexDesk(cli: string, environment: Record<string, string>, application: string, query: CodexDeskQuery,
  signal: AbortSignal, binding?: CodexConversation): Promise<CodexDeskPage> {
  const adapter = codexAdapter(application);
  const main = (row: any) => !row?.ephemeral && !adapter.lineage(row).subagent && !/^sub_?agent/i.test(String(row?.source));
  const metadata = (row: any) => codexConversation({ ...adapter.thread(row), name: typeof row.name === "string" ? row.name.trim() : "", preview: undefined });
  const home = codexHome(nativeCliEnvironment(environment));
  const checkHome = (reported?: string) => {
    if (!home || !reported || !isAbsolute(reported) || relative(home, reported)) throw new Error("Codex profile changed.");
  };
  const read = async (request: Request, threadId: string) => {
    const row = (await request("thread/read", { threadId, includeTurns: false })).thread;
    if (row?.id !== threadId || row.ephemeral || adapter.isGuardian(row)) throw new Error("Invalid Codex session.");
    return row;
  };
  if (query.view !== "live") return withCodexConversationRpc(cli, environment, signal, async (request, reported) => {
    checkHome(reported);
    if (query.view === "bound") {
      if (!binding?.cwd || binding.id !== query.threadId) throw new Error("Binding unavailable.");
      const row = await read(request, binding.id);
      if (row.cwd !== binding.cwd || row.modelProvider !== binding.modelProvider || binding.createdAt != null && row.createdAt !== binding.createdAt ||
          (binding.subagent || binding.parentThreadId) && main(row)) throw new Error("Binding changed.");
      if (!main(row)) {
        const parent = adapter.lineage(row).parentThreadId;
        if (!parent || binding.parentThreadId && parent !== binding.parentThreadId) throw new Error("Unknown parent.");
        const original = await read(request, parent);
        if (!main(original) || original.cwd !== row.cwd) throw new Error("Parent mismatch.");
      }
      return { threads: [{ ...metadata(row), ...adapter.lineage(row) }], partial: false };
    }
    const page = adapter.page(await request("thread/list", { cursor: query.cursor, limit: 5, modelProviders: [], sortKey: "updated_at",
      sourceKinds: adapter.sourceKinds(false), ...(query.view === "index" && { useStateDbOnly: true }) }));
    if (page.nextCursor && (page.nextCursor === query.cursor || page.nextCursor.length > 4096)) throw new Error("Invalid Codex cursor.");
    const threads = page.data.slice(0, 5).filter(main).map(metadata);
    return { threads, partial: query.view === "index" || !!page.nextCursor || page.data.length > 5, nextCursor: page.nextCursor || undefined };
  });

  const result: CodexDeskPage = { threads: [], partial: true };
  if (!sharedHome(environment)) return result;
  const key = await withCodexConversationRpc(cli, environment, signal, (request, reported) => {
    checkHome(reported);
    return accountKey(request);
  });
  if (!key) return result;
  const loaded = new Map<string, CodexConversation & { path: string }>();
  let partial = false;
  const verified = await verifiedPeer(cli, environment, signal, key, async request => {
    const ids = new Set<string>(), cursors = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = adapter.page(await request("thread/loaded/list", { cursor, limit: 100 }));
      for (const id of page.data.slice(0, 100)) {
        if (typeof id === "string" && /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id)) ids.add(id);
        else partial = true;
      }
      if (page.data.length > 100) partial = true;
      cursor = page.nextCursor;
      if (!cursor) break;
      if (cursors.has(cursor) || cursor.length > 4096 || cursors.size >= 4) { partial = true; break; }
      cursors.add(cursor);
    } while (!signal.aborted);
    const targets = [...ids];
    for (let i = 0; i < targets.length; i += 8) {
      signal.throwIfAborted();
      await Promise.all(targets.slice(i, i + 8).map(async id => {
        try {
          const row = (await request("thread/read", { threadId: id, includeTurns: false })).thread;
          if (row?.id !== id) { partial = true; return; }
          if (!main(row)) {
            if (!row.ephemeral && !adapter.isGuardian(row) && adapter.thread(row).status?.type === "active") partial = true;
            return;
          }
          const live = metadata(row);
          if (!hasStoredIdentity(row) || !live.cwd || !["active", "idle"].includes(live.status)) { partial = true; return; }
          loaded.set(id, { ...live, path: row.path });
        } catch { partial = true; }
      }));
    }
    return await accountKey(request) === key;
  });
  if (!verified || !loaded.size) return result;
  await withCodexConversationRpc(cli, environment, signal, async (request, reported) => {
    checkHome(reported);
    if (await accountKey(request) !== key) throw new Error("Codex account changed.");
    const rows = [...loaded.values()];
    for (let i = 0; i < rows.length; i += 8) {
      signal.throwIfAborted();
      await Promise.all(rows.slice(i, i + 8).map(async live => {
        try {
          const saved = await read(request, live.id);
          if (!main(saved) || !sameStoredThread(saved, live)) { partial = true; return; }
          result.threads.push({ ...metadata(saved), status: live.status, activeFlags: live.activeFlags });
        } catch { partial = true; }
      }));
    }
    if (await accountKey(request) !== key) throw new Error("Codex account changed.");
  });
  result.partial = partial;
  result.unresolved = loaded.size - result.threads.length;
  return result;
}

export async function manageCodexHistory(cli: string, environment: Record<string, string>, threadId: string,
  action: "fork" | "compact", signal: AbortSignal, assertCurrent: () => void) {
  const release = lockCodexConversation(codexConversationSource(environment), threadId);
  try {
    return await withCodexConversationRpc(cli, environment, signal, async (request, reportedHome) => {
      const home = codexHome(nativeCliEnvironment(environment));
      if (!home || !reportedHome || relative(home, reportedHome)) throw new Error("Codex profile could not be verified.");
      const prior = codexConversation((await request("thread/read", { threadId, includeTurns: false })).thread);
      if (prior.id !== threadId) throw new Error("Codex conversation changed.");
      assertCodexConversationIdle(prior);
      assertCurrent();
      if (action === "fork") {
        const copy = codexConversation((await request("thread/fork", { threadId, ephemeral: false })).thread);
        if (!copy.id || copy.id === threadId || copy.ephemeral || copy.cwd !== prior.cwd) throw new Error("Unverified Codex fork.");
        assertCurrent();
        return { status: "forked", threadId: copy.id };
      }
      const resumed = codexConversation((await request("thread/resume", { threadId, excludeTurns: true })).thread);
      if (resumed.id !== threadId || resumed.cwd !== prior.cwd || resumed.modelProvider !== prior.modelProvider) throw new Error("Codex target changed.");
      assertCodexConversationIdle(resumed);
      assertCurrent();
      await request("thread/compact/start", { threadId });
      assertCurrent();
      return { status: "compacted", threadId };
    });
  } finally { release(); }
}

export async function renameCodexConversation(cli: string, environment: Record<string, string>, prior: CodexConversation, title: string, signal: AbortSignal, assertCurrent: () => void) {
  const threadId = prior.id;
  let submitted = false;
  const read = async (request: Request) => {
    const raw = (await request("thread/read", { threadId, includeTurns: false })).thread;
    const chat = codexConversation(raw);
    assertCurrent();
    if (chat.id !== threadId || chat.ephemeral || chat.cwd !== prior.cwd || chat.modelProvider !== prior.modelProvider) throw new Error("Codex target changed.");
    return raw;
  };
  const apply = async (request: Request, current: any) => {
    if (codexConversation(current).title !== prior.title) throw new Error("Codex title changed during approval. Refresh before renaming.");
    if (current.name === title) return;
    assertCurrent();
    submitted = true;
    for (const wait of [0, 50, 200]) {
      if (wait) {
        await delay(wait, undefined, { signal });
        const latest = await read(request);
        if (latest.name === title) return;
        if (codexConversation(latest).title !== prior.title) throw new Error("Codex title changed before retry.");
      }
      assertCurrent();
      try {
        await request("thread/name/set", { threadId, name: title });
        break;
      } catch (error) {
        if (wait === 200 || !(error instanceof Error && "emptyRollout" in error && error.emptyRollout)) throw error;
      }
    }
    if ((await read(request)).name !== title) throw new Error("Codex title was not verified.");
  };
  try {
    const candidate = await withCodexConversationRpc(cli, environment, signal, async request => {
      const saved = await read(request);
      const key = sharedHome(environment) && saved.name !== title && hasStoredIdentity(saved) ? await accountKey(request).catch(() => undefined) : undefined;
      if (key && codexConversation(saved).title === prior.title) return { key, saved };
      await apply(request, saved);
    });
    let shared = false;
    if (candidate) {
      let matched = false;
      try {
        const probe = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
        shared = !!await verifiedPeer(cli, environment, probe, candidate.key, async request => {
          assertCurrent();
          const live = (await request("thread/read", { threadId, includeTurns: false })).thread;
          if (!sameLoadedThread(candidate.saved, live)) return false;
          matched = true;
          if (await accountKey(request) !== candidate.key) throw new Error("Codex account changed before rename.");
          await apply(request, live);
          return true;
        });
      } catch (error) {
        if (matched || submitted || signal.aborted) throw error;
      }
      assertCurrent();
      await withCodexConversationRpc(cli, environment, signal, async request => {
        if (await accountKey(request) !== candidate.key) throw new Error("Codex account changed during rename.");
        const current = await read(request);
        if (!sameStoredThread(candidate.saved, current)) throw new Error("Codex target changed during rename.");
        if (shared) {
          if (current.name !== title) throw new Error("Codex saved name was not verified.");
        } else await apply(request, current);
      });
    }
    return { status: "renamed", threadId, title, source: shared ? "shared-server" : "local-history", desktopSync: "unverified",
      instruction: "The native name is saved. Desktop may still display the old title. Do not repeat the rename or claim the sidebar refreshed." };
  } catch (error) {
    if (!submitted) throw error;
    return { status: "unverified", threadId, desktopSync: "unverified", instruction: "Read the title before any further action. Do not replay this rename." };
  }
}

function savedTurn(turn: { id: string; status: string; completedAt?: number | null }) {
  const completedAt = typeof turn.completedAt === "number" && Number.isFinite(turn.completedAt) && turn.completedAt > 0 ? turn.completedAt : undefined;
  // Codex 0.179 may serialize an in-flight turn as interrupted when read by another app-server.
  const terminal = turn.status === "interrupted" ? !!completedAt : ["completed", "failed"].includes(turn.status) && (turn.completedAt === undefined || !!completedAt);
  return { id: turn.id, status: terminal ? turn.status : "unknown", completedAt };
}

async function withLatestTurns(request: Request, threads: CodexConversation[], signal: AbortSignal, adapter: ReturnType<typeof codexAdapter>) {
  const rows = threads.map(thread => ({ ...thread, latestTurn: { status: "unavailable" } as ReturnType<typeof savedTurn> | { status: "unavailable" } | null }));
  let index = 0, done = false;
  const worker = async () => {
    while (!done && index < rows.length && !signal.aborted) {
      const row = rows[index++];
      try {
        const page = adapter.page(await request("thread/turns/list", { threadId: row.id, limit: 1, itemsView: "notLoaded", sortDirection: "desc" }));
        if (done) return;
        if (!page.data.length) row.latestTurn = null;
        else if (typeof page.data[0]?.id === "string") row.latestTurn = savedTurn(page.data[0]);
      } catch (error) {
        if ((error as { code?: number }).code === -32601) done = true;
      }
    }
  };
  const workers = Promise.all(Array.from({ length: Math.min(rows.length, 4) }, worker));
  await new Promise<void>(resolve => {
    const timer = setTimeout(resolve, 2500);
    void workers.then(() => { clearTimeout(timer); resolve(); });
  });
  done = true;
  signal.throwIfAborted();
  return rows;
}

export async function readCodexConversations(cli: string, environment: Record<string, string>, query: Query, signal: AbortSignal, observe = false): Promise<any> {
  const limit = Math.max(1, Math.min(50, Math.trunc(query.limit || 20)));
  const page = (count: number, view: "full" | "summary" | "notLoaded") =>
    readCodexPage(cli, environment, query, signal, observe, count, view);
  return await page(limit, "full") ?? (limit > 1 ? await page(1, "full") : undefined)
    ?? await page(1, "summary") ?? await page(1, "notLoaded");
}

async function readCodexPage(cli: string, environment: Record<string, string>, query: Query, signal: AbortSignal,
  observe: boolean, limit: number, itemsView: "full" | "summary" | "notLoaded") {
  const adapter = codexAdapter(query.application);
  const overview = observe && query.overview && query.application === "codex-desktop" && query.action === "list";
  const report = overview || query.action === "status";
  const describe = (raw: any) => ({ ...codexConversation(adapter.thread(raw)), ...adapter.lineage(raw) });
  const saved: any[] = [];
  let key: string | undefined;
  const source = codexConversationSource(environment);
  let directory: string | undefined;
  if (query.action !== "inspect") {
    try {
      const path = statusDirectory(source);
      if (statusRegistration(path)) directory = path;
    } catch { /* The optional status cache may be unavailable. */ }
  }
  const result = await withCodexConversationRpc(cli, environment, signal, async (request, reportedHome) => {
    const home = codexHome(nativeCliEnvironment(environment));
    if (!home || !reportedHome || relative(home, reportedHome)) {
      if (observe) throw new Error("The selected Codex profile could not be verified.");
      directory = undefined;
    }
    if (query.action === "list") {
      // Codex 0.167 defaults to CLI/VS Code sources; Desktop app-server history needs an explicit source filter.
      const includeChildren = query.application !== "codex-desktop" || observe && !overview || query.includeSubagents === true;
      const sourceKinds = adapter.sourceKinds(includeChildren);
      const rows: any[] = [];
      const seen = new Set<string>();
      let cursor = query.cursor;
      do {
        if (cursor) {
          if (seen.has(cursor) || cursor.length > 4096) throw new Error("Invalid Codex history cursor.");
          seen.add(cursor);
        }
        const size = limit - rows.length;
        const page = adapter.page(await request("thread/list", { cursor, limit: size, modelProviders: [], sortKey: "updated_at", sourceKinds }));
        const visible = page.data.slice(0, size).filter((row: any) => !adapter.isGuardian(row) && (includeChildren || !adapter.lineage(row).subagent));
        rows.push(...visible);
        cursor = page.nextCursor;
        if (!cursor || visible.length === size || page.data.length === visible.length) break;
      } while (seen.size < 4);
      if (observe || rows.length && (directory || sharedHome(environment))) {
        key = await accountKey(request).catch(() => undefined);
        saved.push(...rows);
      }
      const threads = await withLatestTurns(request, rows.map(describe), signal, adapter);
      return { threads, nextCursor: cursor ?? null, order: "updatedAt-desc" };
    }
    if (!query.threadId?.trim()) throw new Error("Provide the exact Codex threadId returned by the conversation list.");
    const result = await request("thread/read", { threadId: query.threadId, includeTurns: false });
    const thread = query.action === "inspect" ? codexConversation(result.thread) : describe(result.thread);
    if (thread.id !== query.threadId) throw new Error("Codex returned a different conversation. No conversation was changed.");
    if (query.action === "inspect") return thread;
    if (observe || directory || sharedHome(environment)) {
      key = await accountKey(request).catch(() => undefined);
      saved.push(result.thread);
    }
    if (query.action === "status") {
      const [row] = await withLatestTurns(request, [thread], signal, adapter);
      return { source: "saved-history", thread: { id: row.id, status: row.status, latestTurn: row.latestTurn, ...(observe ? { cwd: row.cwd } : {}) }, canControlCurrentTurn: false };
    }
    let history;
    try { history = adapter.page(await request("thread/turns/list", { threadId: thread.id, cursor: query.cursor, limit, itemsView, sortDirection: "desc",
      ...(itemsView === "summary" ? { deferImages: true } : {}) })); }
    catch (error) {
      if (error instanceof CodexPageTooLarge && itemsView !== "notLoaded") return;
      if ((error as { code?: number }).code !== -32601 || query.cursor) throw error;
      const legacy = await request("thread/read", { threadId: thread.id, includeTurns: true });
      const turns = legacy.thread?.turns ?? [];
      history = { data: turns.slice(-limit).reverse(), nextCursor: null, truncated: turns.length > limit };
    }
    let truncated = history.truncated === true || itemsView !== "full";
    const clip = (text: string) => { if (text.length > 16_000) truncated = true; return text.slice(0, 16_000); };
    const turns = (history.data ?? []).map((turn: any) => ({ ...savedTurn(turn),
      messages: itemsView === "notLoaded" ? [] : (turn.items ?? []).flatMap((item: any) => item.type === "agentMessage" ? [{ role: "assistant", text: clip(String(item.text ?? "")) }]
        : item.type === "userMessage" ? [{ role: "user", text: clip((item.content ?? []).filter((part: any) => part.type === "text").map((part: any) => part.text).join("\n")) }] : []) }));
    return { thread: query.cursor ? thread : { ...thread, latestTurn: history.data?.[0] ? savedTurn(history.data[0]) : null }, turns, nextCursor: history.nextCursor ?? null, truncated,
      ...(itemsView === "notLoaded" ? { unavailable: "turn-content-too-large" } : {}) };
  }).catch(error => {
    if (error && typeof error === "object" && "code" in error && typeof error.code === "number") {
      const reason = adapter.error(error.code);
      throw Object.assign(new Error("Codex could not read this conversation. Check its ID, local history and Codex version." + (reason ? " (" + reason + ")" : "")), { code: error.code });
    }
    throw error;
  });
  if (!result) return result;
  if (!key) return report ? { ...result, runtimeGaps: ["runtime:profile-unverified"] } : result;
  const profileKey = codexProfileKey(environment, key);
  if (observe) Object.assign(result, { profileKey });
  if (directory && source === codexConversationSource(environment)) {
    const events = recentCodexSignals(directory, key);
    const rows = "threads" in result && result.threads ? result.threads : "thread" in result && result.thread ? [result.thread] : [];
    if (events) for (const row of rows) {
      const turn = "latestTurn" in row ? row.latestTurn : null;
      if (turn?.status !== "unknown" || !("id" in turn) || !turn.id || !saved.some(s => s.id === row.id && hasStoredIdentity(s))) continue;
      const hints = events(row.id, turn.id);
      if (hints) Object.assign(row, { activityHints: hints });
    }
  }
  const gaps = new Set<string>();
  const expectedHome = sharedHome(environment);
  if (!expectedHome) return report ? { ...result, runtimeGaps: ["runtime:no-shared-service"] } : result;
  const known = new Map(saved.map(row => [row.id, row]));
  const candidates = new Map<string, { live: any; execution?: Awaited<ReturnType<typeof codexExecution>> }>();
  const budget = AbortSignal.any([signal, AbortSignal.timeout(overview ? 4500 : 3500)]);
  const unavailable = () => gaps.add(budget.aborted ? "runtime:budget" : "runtime:unavailable");
  try {
    const verified = await verifiedPeer(cli, environment, budget, key, async request => {
      const ids = new Set<string>(), cursors = new Set<string>();
      let cursor: string | undefined;
      do {
        const raw = await request("thread/loaded/list", { cursor, limit: 100 });
        let page;
        try { page = adapter.page(raw); }
        catch { gaps.add("runtime:invalid-page"); break; }
        for (const id of page.data.slice(0, 100)) {
          if (typeof id === "string" && /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id)) ids.add(id);
          else gaps.add("runtime:invalid-page");
        }
        if (page.data.length > 100) gaps.add("runtime:budget");
        cursor = page.nextCursor;
        if (!cursor || !overview && saved.every(row => ids.has(row.id))) break;
        if (cursors.has(cursor) || cursor.length > 4096) { gaps.add("runtime:invalid-page"); break; }
        cursors.add(cursor);
        if (cursors.size >= 5) { gaps.add("runtime:budget"); break; }
      } while (!budget.aborted);
      const targets = [...ids].filter(id => overview || known.has(id));
      for (let i = 0; i < targets.length && !budget.aborted; i += 8) {
        const batch = targets.slice(i, i + 8);
        await Promise.all(batch.map(async id => {
          try {
            const live = adapter.thread((await request("thread/read", { threadId: id, includeTurns: false })).thread);
            if (live?.id !== id) { gaps.add("runtime:identity-mismatch"); return; }
            if (adapter.isGuardian(live) || live.status?.type === "idle" && !known.has(id)) return;
            if (known.has(id) && !sameLoadedThread(known.get(id), live)) { gaps.add("runtime:identity-mismatch"); return; }
            const execution = observe ? await codexExecution(request, profileKey, live).catch(() => undefined) : undefined;
            candidates.set(id, { live, execution });
          } catch { unavailable(); }
        }));
      }
      return true;
    });
    if (!verified) gaps.add("runtime:profile-unverified");
    const missing = [...candidates.keys()].filter(id => !known.has(id));
    if (missing.length && "threads" in result && result.threads) {
      const threads = result.threads;
      await withCodexConversationRpc(cli, environment, budget, async (request, home) => {
        if (!home || !isAbsolute(home) || relative(expectedHome, home) || await accountKey(request) !== key) {
          gaps.add("runtime:profile-unverified");
          return;
        }
        for (let i = 0; i < missing.length && !budget.aborted; i += 8) {
          const rows = await Promise.all(missing.slice(i, i + 8).map(async id => {
            try {
              const row = (await request("thread/read", { threadId: id, includeTurns: false })).thread;
              if (!sameLoadedThread(row, candidates.get(id)?.live)) { gaps.add("runtime:identity-mismatch"); return; }
              if (adapter.isGuardian(row)) return;
              const metadata = describe(row);
              known.set(id, row);
              return metadata;
            } catch { unavailable(); }
          }));
          threads.push(...await withLatestTurns(request, rows.filter(row => row !== undefined), budget, adapter));
        }
      });
    }
  } catch { unavailable(); }
  signal.throwIfAborted();
  if (budget.aborted) gaps.add("runtime:budget");
  const sessions = [];
  for (const id of known.keys()) {
    const candidate = candidates.get(id);
    if (!candidate) continue;
    const { status, activeFlags } = codexConversation(candidate.live);
    sessions.push({ id, status, activeFlags, ...candidate.execution });
  }
  if (overview && "threads" in result && result.threads) {
    const active = new Set(sessions.filter(row => row.status === "active").map(row => row.id));
    result.threads.sort((a, b) => Number(active.has(b.id)) - Number(active.has(a.id)));
  }
  return { ...result, ...(report && gaps.size ? { runtimeGaps: [...gaps] } : {}),
    ...(sessions.length ? { sharedRuntime: { scope: "matching-loaded-threads-only", sessions, desktopSync: "unverified" } } : {}) };
}
