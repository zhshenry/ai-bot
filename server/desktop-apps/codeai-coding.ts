import { mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import type { SendTurnInput } from "../contracts.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";
import { lockNativeConversation } from "../native-conversations.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { CodeAIConnection } from "./codeai-connection.ts";
import { continueCodeAIChat } from "./codeai-chat.ts";

const bindingSchema = z.object({ bot: z.string(), revision: z.string(), id: z.string(), project: z.string() }).strict();
type Chat = { sessionId: string; projectPath: string; title: string; model?: string; updatedAt?: string };
export function createCodeAICoding(deps: { connection: CodeAIConnection; dataDir: string; bot(id: string): { id: string; mcpServers?: string[]; toolScope?: unknown } | null | undefined }): NativeCliApps {
  const file = join(deps.dataDir, "codeai-chats.json");
  const bindings = () => {
    try { return z.array(bindingSchema).parse(JSON.parse(readFileSync(file, "utf8"))); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw new Error("Could not read CodeAI chat bindings."); }
  };
  const allowed = (parent: SendTurnInput, name: "DESKTOP_SESSION_LIST" | "DESKTOP_SESSION_READ", write = false) => {
    const bot = parent.botId ? deps.bot(parent.botId) : undefined;
    if (parent.guestConfined || !bot || !deps.connection.serves(bot.id) || bot.mcpServers && !bot.mcpServers.includes("codeai") || !canUseMcpServer(bot.toolScope, "codeai") || !allowsTool(bot.toolScope, { kind: "mcp", server: "codeai", name }) || write && !allowsTool(bot.toolScope, { kind: "native", name: "run_cli" })) throw new Error("This Bot cannot use the CodeAI Desktop connection.");
  };
  const listed = async (signal: AbortSignal, check: () => void) => {
    const all: Chat[] = []; let offset = 0;
    for (;;) {
      const result = await deps.connection.read({ offset, limit: 50 }, signal, check) as { sessions: Chat[]; nextOffset: number | null };
      all.push(...result.sessions); if (result.nextOffset === null) return all; offset = result.nextOffset;
    }
  };
  const selected = (sessions: Chat[], id?: string) => {
    const found = sessions.filter(session => session.sessionId === id);
    if (found.length !== 1) throw new Error("List CodeAI chats and choose one exact, unambiguous chat ID."); return found[0];
  };
  const thread = (chat: Chat) => ({ id: chat.sessionId, title: chat.title, cwd: chat.projectPath, model: chat.model, status: "unknown",
    statusReason: "This adapter reads saved conversations; it does not expose a verified live foreground status. Binding does not add that capability.",
    ...(chat.updatedAt && Number.isFinite(Date.parse(chat.updatedAt)) ? { updatedAt: Date.parse(chat.updatedAt) / 1000 } : {}), ephemeral: false, modelPolicy: "current-default" });
  return {
    list: () => deps.connection.revision() ? [{ id: "codeai-desktop", name: "CodeAI Desktop" }] : [],
    async conversations(query, parent, signal) {
      if (query.application !== "codeai-desktop") throw new Error("Unknown CodeAI application.");
      const check = () => allowed(parent, query.action === "list" ? "DESKTOP_SESSION_LIST" : "DESKTOP_SESSION_READ");
      const access = await deps.connection.access(signal, check);
      const mine = () => bindings().filter(row => row.bot === parent.botId && row.revision === access.revision);
      const reply = (value: unknown) => ({ ok: true, text: JSON.stringify(value) });
      if (query.action === "bindings") return reply({ threads: mine().map(row => ({ id: row.id, cwd: row.project, modelPolicy: "current-default" })) });
      if (query.action === "unbind") {
        if (!mine().some(row => row.id === query.threadId)) throw new Error("This CodeAI chat is not bound to this Bot.");
        access.assert(); writeFileAtomic(file, JSON.stringify(bindings().filter(row => !(row.bot === parent.botId && row.revision === access.revision && row.id === query.threadId)))); return reply({ unbound: query.threadId });
      }
      const limit = query.limit ?? 20, offset = query.cursor === undefined ? 0 : Number(query.cursor);
      if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 100000) throw new Error("Invalid CodeAI history page.");
      if (query.action === "list") {
        const value = await deps.connection.read({ offset, limit }, signal, check) as { sessions: Chat[]; nextOffset: number | null };
        return reply({ threads: value.sessions.map(thread), nextCursor: value.nextOffset === null ? null : String(value.nextOffset), untrusted: true });
      }
      const chat = selected(await listed(signal, check), query.threadId);
      const history = await deps.connection.read({ sessionId: chat.sessionId, projectPath: chat.projectPath, offset, limit }, signal, check);
      if (query.action === "bind") {
        access.assert(); mkdirSync(deps.dataDir, { recursive: true });
        writeFileAtomic(file, JSON.stringify([...bindings().filter(row => !(row.bot === parent.botId && row.id === chat.sessionId)), { bot: parent.botId!, revision: access.revision, id: chat.sessionId, project: chat.projectPath }]));
        return reply({ bound: thread(chat), instruction: "Finish the original task before handoff. Continue this chat with CodeAI's current default model. Native foreground activity cannot be queried reliably; do not send concurrently." });
      }
      return reply({ thread: thread(chat), history, untrusted: true });
    },
    async run(id, task, parent, signal, answer, settled, activity, conversation) {
      if (conversation?.create) {
        if (id !== "codeai-desktop" || conversation.threadId || !conversation.projectPath || !isAbsolute(conversation.projectPath) || !task.trim() || task.length > 100000) throw new Error("Choose one existing absolute project directory and a first task; do not pass an existing chat ID.");
        const project = realpathSync(conversation.projectPath);
        if (!statSync(project).isDirectory()) throw new Error("The selected CodeAI project is not a directory.");
        const check = () => allowed(parent, "DESKTOP_SESSION_READ", true);
        const access = await deps.connection.access(signal, check);
        const result = await continueCodeAIChat({ origin: access.origin, projectPath: project, task, signal: access.signal, assert: access.assert, beforeSend: access.verify, answer, settled, activity });
        access.assert();
        if (!result.sessionId) return result;
        const chat = (await listed(signal, check)).find(row => row.sessionId === result.sessionId && row.projectPath === project);
        if (chat) {
          access.assert(); mkdirSync(deps.dataDir, { recursive: true });
          writeFileAtomic(file, JSON.stringify([...bindings().filter(row => !(row.bot === parent.botId && row.id === chat.sessionId)), { bot: parent.botId!, revision: access.revision, id: chat.sessionId, project }]));
        }
        return { ok: result.ok && !!chat, text: JSON.stringify({ createdConversation: { id: result.sessionId, projectPath: project, scope: "native-desktop", persisted: !!chat }, result: result.text, instruction: chat ? "This native chat is bound to this Bot. Continue using this exact ID; the app uses its current default model." : "Native admission was received but persistence is unverified. List native chats before retrying; no replacement was created." }) };
      }
      if (id !== "codeai-desktop" || !conversation?.threadId || !task.trim() || task.length > 100000) throw new Error("Bind a user-chosen CodeAI chat with coding_threads, then pass its threadId and task. CodeAI does not create a temporary replacement chat.");
      const check = () => allowed(parent, "DESKTOP_SESSION_READ", true);
      const access = await deps.connection.access(signal, check);
      const bound = bindings().find(row => row.bot === parent.botId && row.revision === access.revision && row.id === conversation.threadId);
      if (!bound) throw new Error("Bind this CodeAI chat to this Bot after connecting.");
      const unlock = lockNativeConversation(`codeai:${access.source}`, bound.id);
      try {
        const chat = selected(await listed(signal, check), bound.id);
        if (chat.projectPath !== bound.project) throw new Error("The original CodeAI project changed. Bind it again.");
        const validate = () => { access.assert(); if (!bindings().some(row => row.bot === parent.botId && row.revision === access.revision && row.id === bound.id && row.project === bound.project)) throw new Error("CodeAI binding revoked."); };
        const result = await continueCodeAIChat({ origin: access.origin, sessionId: bound.id, projectPath: bound.project, task, signal: access.signal, assert: validate, beforeSend: async () => { await access.verify(); validate(); }, answer, settled, activity });
        try { validate(); return result; }
        catch { return { ok: false, text: "CodeAI access or source changed. The old task output was discarded; read the original chat after reconnecting." }; }
      } finally { unlock(); }
    },
  };
}
