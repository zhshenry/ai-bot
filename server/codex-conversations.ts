import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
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

export interface CodexConversationQuery {
  application: string;
  action: "models" | "list" | "read" | "bind" | "unbind" | "bindings";
  threadId?: string;
  cursor?: string;
  limit?: number;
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

type Query = { action: "list" | "read" | "inspect"; threadId?: string; cursor?: string; limit?: number };
type Request = (method: string, params: unknown) => Promise<any>;

export async function codexNativeModels(request: Request) {
  const models: Array<{ model: string; efforts: string[]; isDefault: boolean }> = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await request("model/list", { cursor, limit: 100 });
    if (!Array.isArray(page?.data)) throw new Error("Codex did not provide a model catalog.");
    for (const row of page.data) {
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

export async function resolveCodexNativeSelection(request: Request, requested: { model?: string; effort?: string },
  original: { model?: string | null; modelProvider: string | null }, effectiveConfig: unknown) {
  const catalog = await codexNativeModels(request);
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

export async function withCodexConversationRpc<T>(
  cli: string, environment: Record<string, string>, signal: AbortSignal, use: (request: Request) => Promise<T>, shared = false,
): Promise<T> {
  signal.throwIfAborted();
  const env = nativeCliEnvironment(environment), home = codexHome(env);
  if (!cli || !home) throw new Error("The connected Codex executable or native home is unavailable.");
  const release = await codexLaunchSlot(signal);
  if (!release) { signal.throwIfAborted(); throw new Error("Codex query was cancelled."); }
  let child: ReturnType<typeof spawnCli>;
  const args = shared ? ["app-server", "proxy"] : ["app-server", ...codexToolSurfaceArgs()];
  try { child = spawnCli(...codexLaunch(cli, args), { env, cwd: environment.HOME || environment.USERPROFILE || process.cwd(), stdio: ["pipe", "pipe", "pipe"] }); }
  catch (error) { release(); throw error; }
  let nextId = 0, buffer = "", bytes = 0;
  const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  let stopped: Error | undefined;
  let socket: WebSocket | undefined, rejectConnection: ((error: Error) => void) | undefined;
  const fail = (error: Error) => {
    stopped ??= error;
    rejectConnection?.(error);
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  };
  const abort = () => fail(new Error("Codex conversation query was cancelled."));
  const timer = setTimeout(() => fail(new Error("Codex conversation query timed out.")), 30_000);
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
      if (!shared && message.id !== undefined) send({ id: message.id, error: { code: -32601, message: "Conversation queries do not execute tools." } });
      return;
    }
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(Object.assign(new Error("Codex could not complete this conversation request. Check its ID and Codex version."), { code: message.error.code }));
    else request.resolve(message.result);
  };
  const request: Request = (method, params) => {
    if (stopped) return Promise.reject(stopped);
    return new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); send({ id, method, params }); });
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
        if (bytes > 16 * 1024 * 1024) { fail(new Error("Codex history is too large for one page. Request fewer turns or update Codex for paged history.")); return; }
        buffer += chunk;
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
          receive(line);
        }
      });
    }
    await request("initialize", { clientInfo: { name: "aibot_conversations", version: "1" }, capabilities: { experimentalApi: true } });
    send({ method: "initialized", params: {} });
    return await use(request);
  } finally {
    clearTimeout(timer); signal.removeEventListener("abort", abort); fail(new Error("Codex conversation query ended."));
    socket?.terminate();
    try { if (!await killCliTree(child)) void keepStopping(() => killCliTree(child), () => child.exitCode === null && child.signalCode === null); } finally { release(); }
  }
}

/** Codex app-server queries use the connected source's native home, without loading or resuming its threads. */
export async function renameCodexConversation(cli: string, environment: Record<string, string>, prior: CodexConversation, title: string, signal: AbortSignal, assertCurrent: () => void) {
  const threadId = prior.id;
  let submitted = false;
  try {
    return await withCodexConversationRpc(cli, environment, signal, async request => {
      const read = async () => {
        const raw = (await request("thread/read", { threadId, includeTurns: false })).thread;
        const chat = codexConversation(raw);
        assertCurrent();
        if (chat.id !== threadId || chat.ephemeral || chat.cwd !== prior.cwd || chat.modelProvider !== prior.modelProvider) throw new Error("Codex target changed.");
        return { chat, name: raw.name };
      };
      const current = await read();
      if (current.chat.title !== prior.title) throw new Error("Codex title changed during approval. Refresh before renaming.");
      if (current.name !== title) {
        assertCurrent();
        submitted = true;
        await request("thread/name/set", { threadId, name: title });
        if ((await read()).name !== title) throw new Error("Codex title was not verified.");
      }
      return { status: "renamed", threadId, title };
    });
  } catch (error) {
    if (!submitted) throw error;
    return { status: "unverified", threadId, instruction: "Read the title before any further action. Do not replay this rename." };
  }
}

export function readCodexConversations(cli: string, environment: Record<string, string>, query: Query, signal: AbortSignal): Promise<any> {
  return withCodexConversationRpc(cli, environment, signal, async (request) => {
    const limit = Math.max(1, Math.min(50, Math.trunc(query.limit || 20)));
    if (query.action === "list") {
      // Codex 0.167 defaults to CLI/VS Code sources; Desktop app-server history needs an explicit source filter.
      const result = await request("thread/list", { cursor: query.cursor, limit, modelProviders: [], sortKey: "updated_at",
        sourceKinds: ["cli", "vscode", "exec", "appServer", "subAgent", "subAgentReview", "subAgentCompact", "subAgentThreadSpawn", "subAgentOther", "unknown"] });
      return { threads: (result.data ?? []).map(codexConversation), nextCursor: result.nextCursor ?? null, order: "updatedAt-desc" };
    }
    if (!query.threadId?.trim()) throw new Error("Provide the exact Codex threadId returned by the conversation list.");
    const result = await request("thread/read", { threadId: query.threadId, includeTurns: false });
    const thread = codexConversation(result.thread);
    if (thread.id !== query.threadId) throw new Error("Codex returned a different conversation. No conversation was changed.");
    if (query.action === "inspect") return thread;
    let history;
    try { history = await request("thread/turns/list", { threadId: thread.id, cursor: query.cursor, limit, itemsView: "full", sortDirection: "desc" }); }
    catch (error) {
      if ((error as { code?: number }).code !== -32601 || query.cursor) throw error;
      const legacy = await request("thread/read", { threadId: thread.id, includeTurns: true });
      const turns = legacy.thread?.turns ?? [];
      history = { data: turns.slice(-limit).reverse(), nextCursor: null, truncated: turns.length > limit };
    }
    let truncated = history.truncated === true;
    const clip = (text: string) => { if (text.length > 16_000) truncated = true; return text.slice(0, 16_000); };
    const turns = (history.data ?? []).map((turn: any) => ({ id: turn.id, status: turn.status,
      messages: (turn.items ?? []).flatMap((item: any) => item.type === "agentMessage" ? [{ role: "assistant", text: clip(String(item.text ?? "")) }]
        : item.type === "userMessage" ? [{ role: "user", text: clip((item.content ?? []).filter((part: any) => part.type === "text").map((part: any) => part.text).join("\n")) }] : []) }));
    return { thread, turns, nextCursor: history.nextCursor ?? null, truncated };
  }).catch(error => {
    if (error && typeof error === "object" && "code" in error && typeof error.code === "number") {
      throw Object.assign(new Error("Codex could not read this conversation. Check its ID, local history and Codex version."), { code: error.code });
    }
    throw error;
  });
}
