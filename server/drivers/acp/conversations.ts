import { forkAcpSession, supportsAcpSessionFork } from "./fork.ts";
import { acpEdit, type AcpHistoryQuery } from "../../native-history-actions.ts";
import { isAbsolute } from "node:path";
import { killCliTree, spawnCli } from "../../procs.ts";
import type { NativeConversation, NativeHistory } from "../../native-conversations.ts";
import { mappedSessionTitle, nativeSessionTitleFields } from "../../native-session-mapping.ts";

interface Connection {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  cwd: string;
  resumeMethod?: "load" | "resume";
  clientMeta?: Record<string, unknown>;
  auth(methods: Array<{ id?: string }>): string | null;
}

function session(value: any, titleFields?: readonly string[]): NativeConversation {
  if (typeof value?.sessionId !== "string" || typeof value.cwd !== "string" || !isAbsolute(value.cwd)) throw new Error("The engine returned incomplete native session metadata.");
  return { id: value.sessionId, title: String(mappedSessionTitle(value, titleFields) || value.title || value.sessionId).slice(0, 500), cwd: value.cwd,
    status: typeof value.status === "string" ? value.status : typeof value.status?.type === "string" ? value.status.type : "notLoaded", ephemeral: value.ephemeral === true,
    ...(typeof value.modelId === "string" ? { model: value.modelId } : {}),
    ...(value.updatedAt ? { updatedAt: Date.parse(value.updatedAt) } : {}) };
}

function selectedModel(result: any): string | undefined {
  const value = result?.models?.currentModelId ?? result?._meta?.modelState?.currentModelId
    ?? result?.configOptions?.find((option: any) => option.category === "model" || option.id === "model")?.currentValue;
  if (typeof value !== "string" || !value) return undefined;
  if (value.startsWith("[")) {
    try { const pair = JSON.parse(value); if (Array.isArray(pair) && pair.length === 2 && pair.every(item => typeof item === "string")) return pair.join("/"); } catch {}
  }
  return value;
}

export async function readAcpConversations(connection: Connection, query: AcpHistoryQuery, signal: AbortSignal): Promise<NativeHistory> {
  signal.throwIfAborted();
  const titleFields = nativeSessionTitleFields(query.application);
  const child = spawnCli(connection.command, connection.args, { env: connection.env, cwd: connection.cwd, stdio: ["pipe", "pipe", "pipe"] });
  let serial = 0, buffer = "", bytes = 0, failure: Error | undefined, loaded: string | undefined;
  const pending = new Map<number, { resolve(value: any): void; reject(error: Error): void }>();
  const commands=new Set<string>();
  const messages: Array<{ role: string; text: string }> = [];
  const fail = (error: Error) => { failure ??= error; for (const request of pending.values()) request.reject(error); pending.clear(); };
  const abort = () => fail(new Error("Native conversation query was cancelled."));
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => fail(new Error("Native conversation query timed out.")), 30_000);
  const send = (message: unknown) => child.stdin.write(`${JSON.stringify(message)}\n`);
  child.stderr.resume();
  child.on("error", () => fail(new Error("Could not start the connected native engine.")));
  child.on("close", () => fail(new Error("The native engine closed before answering the history query.")));
  child.stdin.on("error", () => fail(new Error("The native history query could not be sent.")));
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    bytes += Buffer.byteLength(chunk);
    if (bytes > 16 * 1024 * 1024) { fail(new Error("Native history exceeds the query size limit.")); return; }
    buffer += chunk;
    let end: number;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
      if (!line.trim()) continue;
      let message: any;
      try { message = JSON.parse(line); } catch { fail(new Error("The native engine returned invalid JSON.")); return; }
      if (message.method && message.id !== undefined) {
        send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "History queries do not execute tools or grant permissions." } });
      } else if (message.method === "session/update" && message.params?.sessionId === query.threadId) {
        const update = message.params.update;
        if(update?.sessionUpdate==="available_commands_update" && Array.isArray(update.availableCommands)) {
          commands.clear();
          for(const c of update.availableCommands) if(typeof c?.name==="string") commands.add(c.name.replace(/^\//,""));
        }
        const role = update?.sessionUpdate === "user_message_chunk" ? "user" : update?.sessionUpdate === "agent_message_chunk" ? "assistant" : null;
        if (role && update.content?.type === "text") {
          const previous = messages.at(-1);
          if (previous?.role === role) previous.text += update.content.text;
          else messages.push({ role, text: update.content.text });
        }
      } else if (!message.method && pending.has(message.id)) {
        const waiter = pending.get(message.id)!; pending.delete(message.id);
        if (message.error) waiter.reject(Object.assign(new Error("The engine cannot read or restore this native session with its current configuration."), { code: message.error.code }));
        else waiter.resolve(message.result);
      }
    }
  });
  const request = (method: string, params: unknown): Promise<any> => {
    if (failure) return Promise.reject(failure);
    return new Promise((resolve, reject) => { const id = ++serial; pending.set(id, { resolve, reject }); send({ jsonrpc: "2.0", id, method, params }); });
  };
  try {
    signal.throwIfAborted();
    const initialized = await request("initialize", { protocolVersion: 1, clientInfo: { name: "ai-bot-conversations", version: "1" }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, ...(connection.clientMeta ? { _meta: connection.clientMeta } : {}) } });
    const methods = initialized.authMethods ?? [], authMethodId = connection.auth(methods);
    if (authMethodId) await request("authenticate", { methodId: authMethodId });
    const list = async (cursor?: string) => request("session/list", cursor ? { cursor } : {});
    const capabilities = { read: initialized.agentCapabilities?.loadSession === true,
      resume: initialized.agentCapabilities?.loadSession === true || Boolean(initialized.agentCapabilities?.sessionCapabilities?.resume) };
    if (query.action === "list") {
      let position: { cursor?: string; offset: number } = { offset: 0 };
      if (query.cursor) {
        try {
          position = JSON.parse(Buffer.from(query.cursor, "base64url").toString());
          if (!Number.isSafeInteger(position.offset) || position.offset < 0 || position.cursor !== undefined && typeof position.cursor !== "string") throw new Error();
        } catch { throw new Error("Invalid native session-list cursor."); }
      }
      const result = await list(position.cursor), limit = Math.max(1, Math.min(50, Math.trunc(query.limit || 20)));
      const entries = result.sessions ?? [], end = position.offset + limit;
      const next = end < entries.length ? { cursor: position.cursor, offset: end } : result.nextCursor ? { cursor: result.nextCursor, offset: 0 } : null;
      return { capabilities, threads: entries.slice(position.offset, end).map((row: unknown) => session(row, titleFields)), nextCursor: next ? Buffer.from(JSON.stringify(next)).toString("base64url") : null };
    }
    if (!query.threadId) throw new Error("Choose the exact session ID from the native session list.");
    let found: any, cursor: string | undefined;
    const seen = new Set<string>();
    for (let page = 0; page < 100; page++) {
      const result = await list(cursor);
      found = (result.sessions ?? []).find((entry: any) => entry.sessionId === query.threadId);
      if (found || !result.nextCursor) break;
      if (seen.has(result.nextCursor)) throw new Error("The engine repeated its session-list cursor.");
      cursor = result.nextCursor; seen.add(cursor!);
    }
    if (!found) throw new Error("This session was not found in the connected engine's native history.");
    const thread = session(found, titleFields), method = connection.resumeMethod === "resume" ? "session/resume" : "session/load";
    if (thread.ephemeral || thread.status !== "idle" && thread.status !== "notLoaded") throw new Error("This native conversation is busy or temporary. Finish its current task before restoring it.");
    const edit=query[acpEdit];
    if(edit?.action==="fork"){
      if(!supportsAcpSessionFork(initialized)) throw new Error("This engine does not advertise session/fork.");
      edit.assertCurrent(thread);
      const copy=await forkAcpSession(request,{sessionId:thread.id,cwd:thread.cwd});
      loaded=copy.sessionId;
      return {thread:{...thread,id:copy.sessionId}};
    }
    if (!edit && query.action === "inspect" && thread.model) return { thread };
    if (query.action === "read" && !capabilities.read) throw new Error("This engine can resume the session but does not replay its transcript. History reading is unavailable in this version.");
    if (!edit && query.action === "inspect" && method === "session/resume") throw new Error("This engine does not expose the session's original model in its list. It cannot be bound safely without changing the model route.");
    const capability = initialized.agentCapabilities;
    if (method === "session/load" && capability?.loadSession !== true || method === "session/resume" && !capability?.sessionCapabilities?.resume) {
      throw new Error("This engine version does not advertise native session restoration. Update it before binding a conversation.");
    }
    const result = await request(method, { sessionId: thread.id, cwd: thread.cwd, mcpServers: [] });
    loaded = thread.id; thread.model = selectedModel(result) ?? thread.model;
    if (result?.sessionId && result.sessionId !== thread.id) throw new Error("The engine restored a different session. No message was sent.");
    if(edit?.action==="compact"){
      const command=query.application==="hermes"?"compress":"compact";
      if(!commands.has(command)) throw new Error("This session does not advertise /"+command+".");
      edit.assertCurrent(thread);
      messages.length=0;
      const receipt=await request("session/prompt",{sessionId:thread.id,prompt:[{type:"text",text:"/"+command}]});
      const status=[receipt?.status,...messages.filter(m=>m.role==="assistant").map(m=>m.text)].join(" ");
      if(receipt?.stopReason!=="end_turn" || /COMPRESSION_FAILED|comp(?:act|ress)ion failed/i.test(status)) throw new Error("The engine did not confirm compaction.");
      if(/COMPRESSION_SKIPPED|nothing to compact|too (?:small|short)/i.test(status)) return {thread:{...thread,status:"skipped"}};
      if(!/compact(?:ed|ion complete)|compress(?:ed|ion complete)|COMPRESSION_SUCCESS/i.test(status)) throw new Error("Unverified compaction acknowledgement.");
      return {thread:{...thread,status:"compacted"}};
    }
    if (query.action === "inspect") return { thread };
    if (method === "session/resume" && !messages.length) throw new Error("This engine can resume the session but does not replay its transcript. History reading is unavailable in this version.");
    const limit = Math.max(1, Math.min(50, Math.trunc(query.limit || 20)));
    if (query.cursor !== undefined && !/^\d{1,8}$/.test(query.cursor)) throw new Error("Invalid native transcript cursor.");
    const offset = Number(query.cursor || 0), page = messages.reverse().slice(offset, offset + limit);
    return { thread, turns: page.map((message, index) => ({ id: String(offset + index), messages: [{ role: message.role, text: message.text.slice(0, 16_000) }] })),
      nextCursor: offset + limit < messages.length ? String(offset + limit) : null, truncated: page.some(message => message.text.length > 16_000) };
  } finally {
    clearTimeout(timer); signal.removeEventListener("abort", abort);
    fail(new Error("Native conversation query closed."));
    if (loaded) send({ jsonrpc: "2.0", method: "session/close", params: { sessionId: loaded } });
    child.stdin.end();
    await killCliTree(child);
  }
}
