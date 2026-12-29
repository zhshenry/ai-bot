import { localConnectorAllows } from "./connector.ts";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { allowsTool } from "../../shared/tool-scope.ts";
import { writeFileAtomic } from "../atomic.ts";
import { permitsCliSessionAction } from "../native-cli-control.ts";
import { lockNativeConversation } from "../native-conversations.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";
import type { SendTurnInput } from "../contracts.ts";
import type { createWorkBuddyLocal } from "./workbuddy-local.ts";
import { continueWorkBuddyChat } from "./workbuddy-chat.ts";
import { WorkBuddyBridgeError } from "./workbuddy-bridge.ts";

const schema = z.array(z.object({ bot: z.string(), revision: z.string(), id: z.string(), project: z.string() }).strict());
export function createWorkBuddyCoding(deps: { local: ReturnType<typeof createWorkBuddyLocal>; dataDir: string; bot(id: string): { id: string; mcpServers?: string[]; toolScope?: unknown } | null | undefined }): NativeCliApps {
  const file = join(deps.dataDir, "workbuddy-chats.json");
  const bindings = () => { try { return schema.parse(JSON.parse(readFileSync(file, "utf8"))); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; } };
  const check = (parent: Pick<SendTurnInput, "botId" | "guestConfined">, write = false) => {
    const bot = parent.botId ? deps.bot(parent.botId) : undefined;
    if (parent.guestConfined || !bot || !deps.local.allowed(bot, "DESKTOP_SESSION_READ") || write && !allowsTool(bot.toolScope, { kind: "native", name: "run_cli" })) throw new Error("This Bot cannot use WorkBuddy Desktop control.");
  };
  const selected = (id: string) => {
    const rows = deps.local.history().filter(row => row.id === id);
    if (rows.length !== 1) throw new Error("List WorkBuddy project chats and choose one exact ID."); return rows[0];
  };
  const thread = (row: ReturnType<typeof selected>) => ({ id: row.id, title: row.displayTitle || row.custom_title || row.title || row.id, cwd: row.cwd, model: row.model, status: "unknown", savedStatus: row.status,
    statusReason: "Saved history does not establish live execution. Query status in the original Desktop service.", ephemeral: false });
  const reply = (value: unknown, ok = true) => ({ ok, text: JSON.stringify(value) });
  const seal = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const boundAccess = (parent: SendTurnInput, signal: AbortSignal, id: string, project: string) => {
    const access = deps.local.control.access(signal, () => check(parent, true));
    const assert = () => { access.assert(); if (!bindings().some(item => item.bot === parent.botId && item.revision === access.revision && item.id === id && item.project === project)) throw new Error("WorkBuddy chat binding revoked."); };
    return { ...access, assert, request: async <T = any>(...args: Parameters<typeof access.request>) => { assert(); const value = await access.request<T>(...args); assert(); return value; } };
  };
  return {
    async openChat(application, botId, threadId, signal) {
      if (application !== "workbuddy-desktop") return false;
      const row = selected(threadId);
      const allowed = () => {
        check({ botId });
        if (selected(threadId).cwd !== row.cwd || !permitsCliSessionAction(deps.bot(botId)?.toolScope, application, "status")) throw new Error("WorkBuddy chat or access changed.");
      };
      await deps.local.control.ensure(signal, allowed);
      const access = deps.local.control.access(signal, allowed);
      const result = await access.request("focus", { sessionId: row.id, project: row.cwd });
      return result.focused === true;
    },
    list: () => localConnectorAllows("workbuddy-desktop", "session") && (deps.local.control.state().connected || deps.local.status().onDemand) ? [{ id: "workbuddy-desktop", name: "WorkBuddy Desktop", canCreateConversation: true }] : [],
    async conversations(query, parent, signal) {
      if (query.application !== "workbuddy-desktop") throw new Error("Unknown WorkBuddy application.");
      const access = deps.local.readAccess(signal, () => {
        check(parent);
        if (query.action === "list" && !deps.local.allowed(deps.bot(parent.botId!), "DESKTOP_SESSION_LIST")) throw new Error("This Bot cannot list WorkBuddy chats.");
      });
      const mine = () => bindings().filter(row => row.bot === parent.botId && row.revision === access.revision);
      if (query.action === "bindings") return reply({ threads: mine().map(row => ({ id: row.id, cwd: row.project })) });
      if (query.action === "unbind") { access.assert(); writeFileAtomic(file, JSON.stringify(bindings().filter(row => !(row.bot === parent.botId && row.revision === access.revision && row.id === query.threadId)))); return reply({ unbound: query.threadId }); }
      const limit = query.limit ?? 20, offset = query.cursor === undefined ? 0 : Number(query.cursor);
      if (!Number.isInteger(limit) || limit < 1 || limit > 50 || query.action === "list" && (!Number.isInteger(offset) || offset < 0 || offset > 100000)) throw new Error("Invalid WorkBuddy page.");
      if (query.action === "list") { const rows = deps.local.history(true); access.assert(); return reply({ threads: rows.slice(offset, offset + limit).map(thread), nextCursor: offset + limit < rows.length ? String(offset + limit) : null, untrusted: true }); }
      const row = selected(query.threadId ?? "");
      if (query.action === "bind") {
        access.assert(); mkdirSync(deps.dataDir, { recursive: true }); writeFileAtomic(file, JSON.stringify([...bindings().filter(item => !(item.bot === parent.botId && item.id === row.id)), { bot: parent.botId!, revision: access.revision, id: row.id, project: row.cwd }]));
        return reply({ bound: thread(row), instruction: "Continue the selected original WorkBuddy chat with run_cli. Finish foreground work before sending." });
      }
      const history = await deps.local.handle({ method: "tools/call", params: { name: "DESKTOP_SESSION_READ", arguments: { sessionId: row.id, limit, ...(query.cursor ? { cursor: query.cursor } : {}) } } }, { botId: parent.botId!, workbuddyLocalRevision: access.revision }, access.assert, signal) as { isError?: boolean; content: Array<{ text: string }> };
      return reply({ thread: thread(row), history: JSON.parse(history.content[0].text), untrusted: true }, !history.isError);
    },
    async run(id, task, parent, signal, answer, settled, activity, conversation) {
      if (id !== "workbuddy-desktop" || !conversation || !task.trim() || task.length > 100000) throw new Error("Choose a WorkBuddy project chat or create a native chat with an absolute project path.");
      try { await deps.local.control.ensure(signal, () => check(parent, true)); }
      catch (error) {
        if (!(error instanceof WorkBuddyBridgeError)) throw error;
        const instruction = error.problem === "timeout" ? "WorkBuddy did not finish connecting in 60 seconds. Wait for the desktop to finish starting before a new request."
          : error.problem === "restart" ? "Save work and quit WorkBuddy normally before a new request."
          : "Check the reported WorkBuddy desktop connection problem in Apps.";
        return reply({ status: "not-sent", stage: "desktop-connect", problem: error.problem,
          instruction: instruction + " No conversation was created or message sent. Do not retry or switch to computer control automatically." }, false);
      }
      const access = deps.local.control.access(signal, () => check(parent, true));
      let row: ReturnType<typeof selected>, created = false;
      if (conversation.create) {
        if (conversation.threadId || !conversation.projectPath || !isAbsolute(conversation.projectPath)) throw new Error("Choose one absolute WorkBuddy project directory.");
        const project = realpathSync(conversation.projectPath); if (!statSync(project).isDirectory()) throw new Error("WorkBuddy project is not a directory.");
        const value = await access.request<{ sessionId: string }>("create", { project });
        try { row = selected(value.sessionId); if (row.cwd !== project) throw new Error("WorkBuddy project changed."); }
        catch { return reply({ createdConversation: { id: value.sessionId, projectPath: project, scope: "native-desktop", persisted: "unverified" }, status: "unverified", instruction: "Inspect the original WorkBuddy chat before any new request. No create or prompt was replayed." }, false); }
        created = true; access.assert(); mkdirSync(deps.dataDir, { recursive: true });
        writeFileAtomic(file, JSON.stringify([...bindings(), { bot: parent.botId!, revision: access.revision, id: row.id, project }]));
      } else {
        const bound = bindings().find(row => row.bot === parent.botId && row.revision === access.revision && row.id === conversation.threadId);
        if (!bound) throw new Error("Bind the user-chosen WorkBuddy chat to this Bot first.");
        row = selected(bound.id); if (row.cwd !== bound.project) throw new Error("WorkBuddy project changed. Bind it again.");
      }
      const unlock = lockNativeConversation(`workbuddy:${access.identity}`, row.id);
      try {
        const result = await continueWorkBuddyChat({ access: boundAccess(parent, signal, row.id, row.cwd), sessionId: row.id, project: row.cwd, task, signal, answer, settled, activity });
        return created ? reply({ createdConversation: { id: row.id, projectPath: row.cwd, scope: "native-desktop", persisted: true }, result: JSON.parse(result.text) }, result.ok) : result;
      } finally { unlock(); }
    },
    async control(query, parent, signal, approve) {
      if (query.application !== "workbuddy-desktop") throw new Error("Unknown WorkBuddy control.");
      if (query.action === "active_list") {
        const allowed = () => {
          check(parent);
          const bot = deps.bot(parent.botId!);
          if (!bot || !deps.local.allowed(bot, "DESKTOP_SESSION_LIST") || !permitsCliSessionAction(bot.toolScope, query.application, query.action)) throw new Error("This Bot cannot list WorkBuddy chats.");
        };
        allowed();
        if (!deps.local.control.state().connected) return reply({ threads: [], partial: true, reason: "standby" });
        const access = deps.local.control.access(signal, allowed), rows = deps.local.history();
        const threads = [];
        let partial = rows.length > 50;
        for (const row of rows.slice(0, 50)) {
          const live = await access.request("inspect", { sessionId: row.id, project: row.cwd }).catch(() => undefined);
          access.assert(); signal.throwIfAborted();
          if (!live || live.sessionId !== row.id || live.project !== row.cwd) { partial = true; continue; }
          if (live.processing || live.pendingInput || live.activeTools || live.activeTeam) threads.push({ id: row.id, cwd: row.cwd,
            title: row.custom_title || row.title, status: live.pendingInput ? "waiting-user" : "running" });
        }
        return reply({ threads, partial, untrusted: true });
      }
      await deps.local.control.ensure(signal, () => check(parent, query.action !== "status"));
      const access = deps.local.control.access(signal, () => check(parent, query.action !== "status")), row = selected(query.threadId);
      const bound = query.action === "status" ? undefined : bindings().find(item => item.bot === parent.botId && item.revision === access.revision && item.id === row.id && item.project === row.cwd);
      const fields = { sessionId: row.id, project: row.cwd };
      const snapshot = async () => {
        const fresh = selected(row.id);
        if (fresh.cwd !== row.cwd || bound && !bindings().some(item => item.bot === parent.botId && item.revision === access.revision && item.id === row.id && item.project === row.cwd)) throw new Error("WorkBuddy binding or project changed.");
        const current = await access.request<any>("inspect", fields);
        const sessionKey = seal([access.revision, access.identity, row.id, row.cwd, fresh.custom_title || fresh.title, fresh.model]);
        return { ...current, canStop: typeof current.turnId === "string" && !!(current.processing === true || current.pendingInput || current.activeTools || current.activeTeam), sessionKey,
          runtimeKey: seal([sessionKey, current.turnId, current.processing, current.pendingInput, current.activeTools, current.activeTeam]) };
      };
      const before = await snapshot();
      if (query.action === "status") return reply(before);
      if (query.action === "interrupt" && !before.canStop) throw new Error("WorkBuddy did not verify an active current turn. Read its original window before stopping.");
      if (query.sessionKey !== before.sessionKey || query.action === "interrupt" && query.runtimeKey !== before.runtimeKey) throw new Error("WorkBuddy chat or task changed. Check its status again.");
      if (!await approve({ application: "WorkBuddy Desktop", action: query.action, threadId: row.id, title: row.custom_title || row.title, project: row.cwd, ...(query.action === "rename" ? { newTitle: query.title } : {}) })) throw new Error("Permission denied or expired.");
      const unlock = query.action === "interrupt" ? () => {} : lockNativeConversation(`workbuddy:${access.identity}`, row.id);
      try {
        const current = await snapshot();
        if (current.sessionKey !== before.sessionKey || current.runtimeKey !== before.runtimeKey || selected(row.id).cwd !== row.cwd) throw new Error("WorkBuddy target changed during confirmation.");
        const operation = query.action === "interrupt" ? "cancel" : query.action;
        const value = await access.request<any>(operation, { ...fields, ...(query.action === "rename" ? { title: query.title } : {}), ...(query.action === "interrupt" ? { turnId: current.turnId } : {}) });
        if (query.action === "rename") { const renamed = selected(row.id).custom_title === query.title; return reply({ id: row.id, status: renamed ? "renamed" : "unverified" }, renamed); }
        if (query.action === "delete") { const deleted = value?.status === "deleted" && !deps.local.history().some(item => item.id === row.id); if (deleted) writeFileAtomic(file, JSON.stringify(bindings().filter(item => item.id !== row.id || item.revision !== access.revision))); return reply({ id: row.id, status: deleted ? "deleted" : "unverified" }, deleted); }
        return reply({ id: row.id, status: !value.requested ? "not-running" : value.current?.processing === false ? "stopped" : "stop-requested" });
      } catch { return reply({ id: row.id, status: "unverified", instruction: "Read the original WorkBuddy chat and current state. No write was replayed." }, false); }
      finally { unlock(); }
    },
  };
}
