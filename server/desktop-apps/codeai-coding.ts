import { localConnectorAllows } from "./connector.ts";
import { mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import type { SendTurnInput } from "../contracts.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";
import { lockNativeConversation } from "../native-conversations.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { CodeAIConnection } from "./codeai-connection.ts";
import { CodeAIError } from "./codeai-api.ts";
import { codeAISelection } from "./codeai-models.ts";
import { permitsCliSessionAction } from "../native-cli-control.ts";
import { continueCodeAIChat } from "./codeai-chat.ts";

const bindingSchema = z.object({ bot: z.string(), revision: z.string(), id: z.string(), project: z.string() }).strict();
type Chat = { sessionId: string; projectPath: string; title: string; model?: string | null; updatedAt?: string | null };
export type OpenCodeAIChat = (botId: string, id: string, project: string | undefined, signal: AbortSignal) => Promise<boolean>;
export function createCodeAICoding(deps: { connection: CodeAIConnection; dataDir: string; bot(id: string): { id: string; mcpServers?: string[]; toolScope?: unknown } | null | undefined }): Omit<NativeCliApps, "openChat"> & { openChat: OpenCodeAIChat } {
  const active = new Map<symbol, { bot: string; revision: string; id: string; cwd: string; status: "running" }>();
  async function runTracked(parent: SendTurnInput, revision: string, input: Parameters<typeof continueCodeAIChat>[0]) {
    const key = Symbol();
    try {
      return await continueCodeAIChat({ ...input, started: id => active.set(key, { bot: parent.botId!, revision, id, cwd: input.projectPath, status: "running" }) });
    } finally { active.delete(key); }
  }
  const file = join(deps.dataDir, "codeai-chats.json");
  const bindings = () => {
    try { return z.array(bindingSchema).parse(JSON.parse(readFileSync(file, "utf8"))); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw new Error("Could not read CodeAI chat bindings."); }
  };
  const allowed = (parent: Pick<SendTurnInput, "botId" | "guestConfined">, name: "DESKTOP_SESSION_LIST" | "DESKTOP_SESSION_READ", write = false) => {
    const bot = parent.botId ? deps.bot(parent.botId) : undefined;
    if (!localConnectorAllows("codeai-desktop", "session") || parent.guestConfined || !bot || !deps.connection.serves(bot.id) || bot.mcpServers && !bot.mcpServers.includes("codeai") || !canUseMcpServer(bot.toolScope, "codeai") || !allowsTool(bot.toolScope, { kind: "mcp", server: "codeai", name }) || write && !allowsTool(bot.toolScope, { kind: "native", name: "run_cli" })) throw new Error("This Bot cannot use the CodeAI Desktop connection.");
  };
  const listed = async (signal: AbortSignal, check: () => void, botId?: string) => {
    const all: Chat[] = []; let offset = 0;
    for (;;) {
      const result = await deps.connection.read({ offset, limit: 50 }, signal, check, botId);
      if (!("sessions" in result)) throw new CodeAIError("protocol");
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
    async openChat(botId, id, project, signal) {
      const revision = deps.connection.revision();
      const match = () => bindings().filter(row => row.bot === botId && row.revision === revision && row.id === id);
      const rows = match();
      if (!revision || rows.length !== 1 || project !== undefined && project !== rows[0].project) return false;
      const check = () => {
        allowed({ botId }, "DESKTOP_SESSION_READ");
        const current = match();
        if (deps.connection.revision() !== revision || current.length !== 1 || current[0].project !== rows[0].project) throw new Error("CodeAI binding changed.");
      };
      const access = await deps.connection.access(signal, check, true);
      return access.windowAction("open", id, rows[0].project);
    },
    list: () => localConnectorAllows("codeai-desktop", "session") && deps.connection.revision() ? [{ id: "codeai-desktop", name: "CodeAI Desktop" }] : [],
    async control(query, parent, signal, approve) {
      if (query.application === "codeai-desktop" && query.action === "active_list") {
        allowed(parent, "DESKTOP_SESSION_LIST");
        if (!permitsCliSessionAction(deps.bot(parent.botId!)?.toolScope, query.application, query.action)) throw new Error("CodeAI list permission revoked.");
        signal.throwIfAborted();
        const revision = deps.connection.revision();
        const threads = [...active.values()].filter(row => row.bot === parent.botId && row.revision === revision)
          .map(({ id, cwd, status }) => ({ id, cwd, status }));
        return { ok: true, text: JSON.stringify({ threads, scope: "Only tasks started by this Bot. Other Desktop activity is unknown." }) };
      }
      if (query.application !== "codeai-desktop" || query.action !== "rename") throw new Error("Unsupported CodeAI action.");
      const check = () => {
        allowed(parent, "DESKTOP_SESSION_READ", true);
        if (!permitsCliSessionAction(deps.bot(parent.botId!)?.toolScope, query.application, query.action)) throw new Error("CodeAI rename permission revoked.");
      };
      const access = await deps.connection.access(signal, check);
      const unlock = lockNativeConversation(`codeai:${access.source}`, query.threadId);
      try {
        const prior = selected(await listed(signal, check), query.threadId);
        access.assert();
        if (!await approve({ ...query, previousTitle: prior.title, projectPath: prior.projectPath })) return { ok: false, text: "Rename declined." };
        const current = selected(await listed(signal, check), query.threadId);
        if (current.projectPath !== prior.projectPath || current.title !== prior.title) throw new Error("CodeAI chat changed during approval. Refresh before renaming.");
        await access.verify();
        if (!await access.rename(query.threadId, query.title, prior.projectPath).catch(() => false)) {
          return { ok: false, text: JSON.stringify({ status: "unverified", threadId: query.threadId, instruction: "Check the original title. Do not replay the rename." }) };
        }
        return { ok: true, text: JSON.stringify({ status: "renamed", threadId: query.threadId, title: query.title }) };
      } finally { unlock(); }
    },
    async conversations(query, parent, signal) {
      if (query.application !== "codeai-desktop") throw new Error("Unknown CodeAI application.");
      const check = () => allowed(parent, query.action === "list" || query.action === "models" ? "DESKTOP_SESSION_LIST" : "DESKTOP_SESSION_READ");
      const reply = (value: unknown) => ({ ok: true, text: JSON.stringify(value) });
      const limit = query.limit ?? 20, offset = query.cursor === undefined ? 0 : Number(query.cursor);
      if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 100000) throw new Error("Invalid CodeAI history page.");
      if (query.action === "list") {
        const value = await deps.connection.read({ offset, limit }, signal, check, parent.botId);
        if (!("sessions" in value)) throw new CodeAIError("protocol");
        return reply({ threads: value.sessions.map(thread), nextCursor: value.nextOffset === null ? null : String(value.nextOffset), untrusted: true,
          ...(value.offline && { offline: true, asOf: value.asOf, partial: value.partial, instruction: value.instruction }) });
      }
      const revision = deps.connection.revision();
      const mine = () => bindings().filter(row => row.bot === parent.botId && row.revision === revision);
      const access = await deps.connection.access(signal, check).catch(error => {
        if (!(error instanceof CodeAIError && error.problem === "offline") || query.action === "models") throw error;
        signal.throwIfAborted(); check();
        if (revision !== deps.connection.retainedRevision()) throw new CodeAIError("changed");
        return undefined;
      });
      signal.throwIfAborted(); check();
      if (!revision || deps.connection.revision() !== revision) throw new CodeAIError("changed");
      if (query.action === "models") {
        const { models } = await access!.models();
        return reply({ models, scope: "Active provider only. aliasOnly means a native tier, not a verified model ID. Account availability and effort are not guaranteed. Use model values with run_cli." });
      }
      if (query.action === "bindings") return reply({ threads: mine().map(row => ({ id: row.id, cwd: row.project, modelPolicy: "current-default" })) });
      if (query.action === "unbind") {
        if (!mine().some(row => row.id === query.threadId)) throw new Error("This CodeAI chat is not bound to this Bot.");
        writeFileAtomic(file, JSON.stringify(bindings().filter(row => !(row.bot === parent.botId && row.revision === revision && row.id === query.threadId)))); return reply({ unbound: query.threadId });
      }
      if (query.action === "bind") {
        if (!access) {
          const rows = mine().filter(row => row.id === query.threadId);
          if (rows.length !== 1) throw new CodeAIError("offline");
          return reply({ bound: { id: rows[0].id, cwd: rows[0].project }, offline: true, instruction: "Saved association only. Verify the original chat live before sending." });
        }
        const chat = selected(await listed(signal, check), query.threadId);
        await deps.connection.read({ sessionId: chat.sessionId, projectPath: chat.projectPath, offset, limit }, signal, check);
        access.assert(); mkdirSync(deps.dataDir, { recursive: true });
        writeFileAtomic(file, JSON.stringify([...bindings().filter(row => !(row.bot === parent.botId && row.id === chat.sessionId)), { bot: parent.botId!, revision: access.revision, id: chat.sessionId, project: chat.projectPath }]));
        return reply({ bound: thread(chat), instruction: "Finish the original task before handoff. Use the app default unless the user explicitly requested a model or effort. Native foreground activity cannot be queried reliably; do not send concurrently." });
      }
      const chat = selected(await listed(signal, check, parent.botId), query.threadId);
      const history = await deps.connection.read({ sessionId: chat.sessionId, projectPath: chat.projectPath, offset, limit }, signal, check, parent.botId);
      return reply({ thread: thread(chat), history, untrusted: true });
    },
    async run(id, task, parent, signal, answer, settled, activity, conversation) {
      const prepare = async (access: Awaited<ReturnType<CodeAIConnection["access"]>>) => {
        if (conversation?.model === undefined && conversation?.effort === undefined) return undefined;
        return codeAISelection(await access.models(), conversation.model, conversation.effort);
      };
      if (conversation?.create) {
        if (id !== "codeai-desktop" || conversation.threadId || !conversation.projectPath || !isAbsolute(conversation.projectPath) || !task.trim() || task.length > 100000) throw new Error("Choose one existing absolute project directory and a first task; do not pass an existing chat ID.");
        const project = realpathSync(conversation.projectPath);
        if (!statSync(project).isDirectory()) throw new Error("The selected CodeAI project is not a directory.");
        const check = () => allowed(parent, "DESKTOP_SESSION_READ", true);
        const access = await deps.connection.access(signal, check, true);
        const result = await runTracked(parent, access.revision, { origin: access.origin, projectPath: project, task, selection: await prepare(access), signal: access.signal, assert: access.assert, beforeSend: access.verify, answer, settled, activity });
        access.assert();
        if (!result.sessionId) return result;
        const sessionId = result.sessionId;
        const persisted = await access.confirmCreated(sessionId, project);
        access.assert();
        if (persisted) {
          mkdirSync(deps.dataDir, { recursive: true });
          writeFileAtomic(file, JSON.stringify([...bindings().filter(row => !(row.bot === parent.botId && row.id === sessionId)), { bot: parent.botId!, revision: access.revision, id: sessionId, project }]));
        }
        const indexed = persisted && await access.windowAction("sync", sessionId, project).catch(() => false);
        access.assert();
        return { ok: result.ok, text: JSON.stringify({
          createdConversation: { id: sessionId, projectPath: project, scope: "native-desktop", persisted, execution: result.execution },
          desktopHistory: indexed ? "indexed" : "unverified",
          result: result.text,
          instruction: persisted ? "This native chat is bound to this Bot. Continue using this exact ID. Omitting options uses the app default." : "Session listing and binding are unverified. Use execution for the task outcome. Do not resend or create a replacement.",
        }) };
      }
      if (id !== "codeai-desktop" || !conversation?.threadId || !task.trim() || task.length > 100000) throw new Error("Bind a user-chosen CodeAI chat with coding_threads, then pass its threadId and task. CodeAI does not create a temporary replacement chat.");
      const revision = deps.connection.revision();
      const bound = bindings().find(row => row.bot === parent.botId && row.revision === revision && row.id === conversation.threadId);
      if (!bound) throw new Error("Bind this CodeAI chat to this Bot after connecting.");
      const check = () => {
        allowed(parent, "DESKTOP_SESSION_READ", true);
        if (deps.connection.revision() !== revision || !bindings().some(row => row.bot === parent.botId && row.revision === revision && row.id === bound.id && row.project === bound.project)) throw new Error("CodeAI binding revoked.");
      };
      const access = await deps.connection.access(signal, check, true);
      const unlock = lockNativeConversation(`codeai:${access.source}`, bound.id);
      try {
        const chat = selected(await listed(signal, check), bound.id);
        if (chat.projectPath !== bound.project) throw new Error("The original CodeAI project changed. Bind it again.");
        const validate = access.assert;
        const result = await runTracked(parent, access.revision, { origin: access.origin, sessionId: bound.id, projectPath: bound.project, task, selection: await prepare(access), signal: access.signal, assert: validate, beforeSend: async () => { await access.verify(); validate(); }, answer, settled, activity });
        try {
          validate();
          if (result.execution === "failed" || result.execution === "stopped") {
            return { ok: false, text: JSON.stringify({ sessionId: bound.id, execution: result.execution, result: result.text }) };
          }
          return result;
        }
        catch { return { ok: false, text: "CodeAI access or source changed. The old task output was discarded; read the original chat after reconnecting." }; }
      } finally { unlock(); }
    },
  };
}
