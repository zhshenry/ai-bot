import { createHash, randomUUID } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { spawnCli } from "./procs.ts";
import { readGrokFollowUp } from "./drivers/acp/grok-follow-up.ts";
import { GROK_CANCEL_META, GROK_INITIALIZE_META } from "./drivers/acp/grok-signals.ts";
import type { CliControlApproval } from "./native-cli-control.ts";

export const grokControlActions = ["active_list", "status", "rename", "delete", "steer", "interrupt"] as const;
export interface GrokCliControl {
  application: "grok" | "cursor";
  action: typeof grokControlActions[number];
  threadId?: string;
  sessionKey?: string;
  runtimeKey?: string;
  title?: string;
  message?: string;
}
interface Source {
  cli: string; environment: Record<string, string>; home: string; signal: AbortSignal; assertCurrent(): void;
}
interface Rpc {
  instance: string;
  request(method: string, params: unknown): Promise<any>;
  notify(method: string, params: unknown): void;
  events: Array<{ method: string; params?: any }>;
}
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 500;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const pathKey = (value: string) => {
  let path = resolve(value);
  try { path = realpathSync(path); } catch {}
  return process.platform === "win32" ? path.toLowerCase() : path;
};

async function withGrokRpc<T>(source: Source, work: (rpc: Rpc) => Promise<T>): Promise<T> {
  source.signal.throwIfAborted();
  source.assertCurrent();
  const env = { ...nativeCliEnvironment(source.environment), GROK_HOME: source.home };
  const child = spawnCli(source.cli, ["agent", "--leader", "stdio", "--leader-socket", join(source.home, "leader.sock")],
    { env, cwd: source.home, stdio: ["pipe", "pipe", "pipe"] });
  let next = 0, buffer = "", bytes = 0, failure: Error | undefined;
  const events: Rpc["events"] = [];
  const pending = new Map<number, { resolve(value: any): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  const fail = (error: Error) => {
    failure ??= error;
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(error); }
    pending.clear();
  };
  const send = (value: unknown) => {
    source.signal.throwIfAborted();
    if (failure) throw failure;
    child.stdin.write(`${JSON.stringify(value)}\n`);
  };
  const abort = () => fail(new Error("Grok session control was cancelled."));
  source.signal.addEventListener("abort", abort, { once: true });
  child.on("error", () => fail(new Error("The connected Grok CLI could not start.")));
  child.on("close", () => fail(new Error("The Grok control connection closed. Check the original session before repeating a write.")));
  child.stdin.on("error", () => fail(new Error("The Grok control request could not be delivered.")));
  child.stderr.resume();
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    if (failure) return;
    bytes += Buffer.byteLength(chunk);
    if (bytes > 16 * 1024 * 1024) { fail(new Error("Grok control output exceeds the query budget.")); return; }
    buffer += chunk;
    let end: number;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
      if (!line.trim()) continue;
      let value: any;
      try { value = JSON.parse(line); } catch { fail(new Error("Grok returned an invalid control protocol response.")); return; }
      if (!value || typeof value !== "object" || Array.isArray(value)) { fail(new Error("Grok returned an invalid control response envelope.")); return; }
      if (value.method && value.id !== undefined) {
        try { send({ jsonrpc: "2.0", id: value.id, error: { code: -32601, message: "Session control does not execute tools or grant native permissions." } }); }
        catch (error) { fail(error instanceof Error ? error : new Error("Grok control closed.")); return; }
      } else if (value.method) {
        if (["_x.ai/leader_reconnected", "_x.ai/leader/version_mismatch"].includes(value.method)) { fail(new Error("The Grok shared backend changed. Read the original session again.")); return; }
        if (["_x.ai/session/interjection", "_x.ai/session/prompt_complete"].includes(value.method)) {
          events.push({ method: value.method, params: value.params });
          if (events.length > 100) events.shift();
        }
      } else if (pending.has(value.id)) {
        const item = pending.get(value.id)!; pending.delete(value.id); clearTimeout(item.timer);
        if (value.error) item.reject(Object.assign(new Error(value.error.code === -32601
          ? "This Grok CLI version does not support the requested session operation." : "Grok rejected the session operation."), { code: value.error.code }));
        else item.resolve(value.result);
      }
    }
  });
  const request: Rpc["request"] = (method, params) => new Promise((resolve, reject) => {
    const id = ++next;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("Grok did not confirm the request in time.")); }, 8_000);
    pending.set(id, { resolve, reject, timer });
    try { send({ jsonrpc: "2.0", id, method, params }); } catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
  try {
    const initialized = await request("initialize", { protocolVersion: 1, _meta: GROK_INITIALIZE_META,
      clientInfo: { name: "ai-bot-session-control", version: "1" }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });
    if (initialized?._meta?.grokShell !== true || !text(initialized._meta.agentInstanceId)) throw new Error("This source does not expose Grok's shared-session protocol. Legacy Cursor CLI control is unavailable.");
    const methods = initialized.authMethods ?? [];
    const auth = [initialized._meta.defaultAuthMethodId, "cached_token", "grok.com", "xai.api_key"].find(id => typeof id === "string" && methods.some((method: any) => method.id === id));
    if (auth) await request("authenticate", { methodId: auth });
    source.assertCurrent();
    return await work({ instance: initialized._meta.agentInstanceId, request, notify: (method, params) => send({ jsonrpc: "2.0", method, params }), events });
  } finally {
    source.signal.removeEventListener("abort", abort);
    fail(new Error("Grok control connection finished."));
    child.stdin.end();
    // Grok 1.0.30 can share a leader with the original terminal. Stop only this client, never its process tree.
    child.kill();
  }
}

export async function controlGrokCli(source: Source, query: GrokCliControl, approve: CliControlApproval) {
  return withGrokRpc(source, async rpc => {
    const rows = async (live: boolean) => {
      const result = await rpc.request(live ? "_x.ai/sessions/list" : "_x.ai/session/list", {});
      if (!Array.isArray(result?.result?.sessions)) throw new Error("Grok did not return a verifiable session list.");
      return result.result.sessions.filter((row: any) => text(row.sessionId) && text(row.cwd) && isAbsolute(row.cwd)
        && (!live || row.origin?.kind === "local")) as Array<any>;
    };
    const item = (row: any) => ({ threadId: row.sessionId as string, title: String(row.title ?? row.summary ?? row.sessionId).slice(0, 200),
      project: row.cwd as string, model: text(row.modelId) ? row.modelId : undefined,
      activity: ["working", "waiting", "idle"].includes(row.activity) ? row.activity as string : "unknown", resident: row.resident === true });
    const target = async () => {
      const [saved, live] = await Promise.all([rows(false), rows(true)]);
      const row = saved.find(row => row.sessionId === query.threadId) ?? live.find(row => row.sessionId === query.threadId);
      if (!row) throw new Error("The selected Grok session was not found. List the original source again.");
      const state = (await rpc.request("_x.ai/session/state", { sessionId: query.threadId, cwd: row.cwd }))?.summary;
      if (state?.info?.id !== query.threadId || !text(state.info.cwd) || pathKey(state.info.cwd) !== pathKey(row.cwd)
        || !text(state.grok_home) || pathKey(state.grok_home) !== pathKey(source.home) || !text(state.created_at)) throw new Error("The Grok session, project or profile could not be verified.");
      const current = live.find(row => row.sessionId === query.threadId), value = item({ ...row, ...current });
      const sessionKey = hash([pathKey(source.home), source.cli, value.threadId, pathKey(value.project), state.created_at]);
      const lastRequestId = text(state.request_id) ? state.request_id as string : null;
      return { ...value, activity: current ? value.activity : "notLoaded", sessionKey, lastRequestId,
        runtimeKey: hash([sessionKey, rpc.instance, state.attempt_id, state.next_trace_turn, lastRequestId]) };
    };
    if (query.action === "active_list") {
      const sessions = (await rows(true)).filter(row => row.resident === true).map(item);
      source.assertCurrent();
      return { sessions: sessions.slice(0, 20), truncated: sessions.length > 20, hint: "Use status on the chosen ID before a write. Only sessions in this shared leader are live here." };
    }
    const selected = await target(); source.assertCurrent();
    if (query.action === "status") return selected;
    if (query.sessionKey !== selected.sessionKey) throw new Error("The Grok session source changed. Read its status again before acting.");
    if ((query.action === "steer" || query.action === "interrupt") && (!selected.resident || !["working", "waiting"].includes(selected.activity)
      || query.runtimeKey !== selected.runtimeKey)) throw new Error("The original Grok task changed or ended. Read status again.");
    if (query.action === "delete" && selected.activity !== "idle" && selected.activity !== "notLoaded") throw new Error("Finish or stop the original Grok task before deleting its session.");
    if (query.action === "steer") {
      let enabled = false;
      try { enabled = readGrokFollowUp(readFileSync(join(source.home, "config.toml"), "utf8")).value === "steer"; } catch {}
      if (!enabled) throw new Error("Grok requires ui.follow_up_behavior = \"steer\" for mid-turn instructions. Set it in the native CLI and restart its shared leader; nothing was sent.");
    }
    if (!await approve({ application: "Grok Build CLI", action: query.action, threadId: selected.threadId, title: selected.title,
      project: selected.project, ...(query.title ? { newTitle: query.title } : {}), ...(query.message ? { message: query.message } : {}) })) throw new Error("Permission denied or expired. Leave the original Grok session as it is.");
    source.assertCurrent();
    const current = await target();
    if (current.sessionKey !== selected.sessionKey || current.runtimeKey !== selected.runtimeKey || current.activity !== selected.activity) throw new Error("The Grok target changed during confirmation. Check its status again.");
    source.assertCurrent();
    const unverified = (receiptId?: string) => ({ threadId: selected.threadId, status: "unverified", ...(receiptId ? { receiptId } : {}),
      hint: "Check the original session and history before repeating a write. No automatic retry was made." });
    if (query.action === "rename" || query.action === "delete") {
      try {
        const result = await rpc.request(`_x.ai/session/${query.action}`, { sessionId: selected.threadId, ...(query.action === "rename" ? { title: query.title!.trim() } : {}) });
        if (result?.success !== true) return unverified();
        const saved = (await rows(false)).find(row => row.sessionId === selected.threadId);
        source.assertCurrent();
        return query.action === "rename" ? saved?.title === query.title!.trim() ? { threadId: selected.threadId, status: "renamed", title: saved.title } : unverified()
          : !saved ? { threadId: selected.threadId, status: "deleted" } : unverified();
      } catch (error) {
        if ([-32601, -32602].includes((error as { code?: number }).code!)) throw error;
        return unverified();
      }
    }
    if (query.action === "steer") {
      const receiptId = randomUUID();
      try {
        const result = await rpc.request("session/prompt", { sessionId: selected.threadId, prompt: [{ type: "text", text: query.message }], _meta: { promptId: receiptId, requestId: receiptId } });
        source.assertCurrent();
        const delivered = rpc.events.some(event => event.method === "_x.ai/session/interjection" && event.params?.sessionId === selected.threadId && event.params.interjectionId === receiptId);
        return delivered || result?._meta?.promptId === receiptId && result._meta.completionKind === "removedFromQueue"
          ? { threadId: selected.threadId, status: "instructionAccepted", receiptId } : unverified(receiptId);
      } catch (error) {
        if ([-32601, -32602].includes((error as { code?: number }).code!)) throw error;
        return unverified(receiptId);
      }
    }
    try {
      const beforeCancel = new Set(rpc.events);
      rpc.notify("session/cancel", { sessionId: selected.threadId, _meta: GROK_CANCEL_META });
      for (let attempt = 0; attempt < 8; attempt++) {
        if (attempt) await delay(100, undefined, { signal: source.signal });
        source.assertCurrent();
        // Grok 1.0.30 stores an interjection as summary.request_id while session/cancel completes the original prompt.
        const cancelled = rpc.events.filter(event => !beforeCancel.has(event) && event.method === "_x.ai/session/prompt_complete"
          && event.params?.sessionId === selected.threadId && event.params.stopReason === "cancelled" && text(event.params.promptId))
          .map(event => event.params.promptId as string);
        const state = await target();
        if (cancelled.length && state.activity === "idle") return { threadId: selected.threadId, cancelledPromptIds: [...new Set(cancelled)], status: "interrupted" };
      }
    } catch {}
    return unverified();
  });
}
