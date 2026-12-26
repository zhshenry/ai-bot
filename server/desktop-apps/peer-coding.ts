import { localConnectorAllows } from "./connector.ts";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { desktopPeerName, isDesktopPeer } from "../../shared/desktop-peer.ts";
import { allowsTool } from "../../shared/tool-scope.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { writeFileAtomic } from "../atomic.ts";
import { permitsCliSessionAction } from "../native-cli-control.ts";
import { peerControlQuery } from "./peer-control-query.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";
import { lockNativeConversation } from "../native-conversations.ts";
import type { SendTurnInput } from "../contracts.ts";
import type { createPeerHost } from "./peer-host.ts";
import type { PeerSession } from "./peer-protocol.ts";

const schema = z.array(z.object({ app: z.string(), bot: z.string(), revision: z.string(), id: z.string(), project: z.string() }).strict());
export function createPeerCoding(deps: { host: ReturnType<typeof createPeerHost>; dataDir: string; bot(id: string): { id: string; mcpServers?: string[]; toolScope?: unknown } | null | undefined }): NativeCliApps {
  const active = new Map<string, { app: string; revision: string; bot: string; id: string; cwd: string; status: string }>();
  const file = join(deps.dataDir, "desktop-peer-chats.json");
  const bindings = () => { try { return schema.parse(JSON.parse(readFileSync(file, "utf8"))); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; } };
  const save = (rows: z.infer<typeof schema>) => { mkdirSync(deps.dataDir, { recursive: true }); writeFileAtomic(file, JSON.stringify(rows)); };
  const open = async (id: string, parent: Pick<SendTurnInput, "botId" | "guestConfined">, signal: AbortSignal, write = false, action?: string, listing = false) => {
    if (!isDesktopPeer(id)) throw new Error("Unknown desktop app.");
    const check = () => {
      const bot = parent.botId ? deps.bot(parent.botId) : undefined;
      if (parent.guestConfined || !bot || action && !permitsCliSessionAction(bot.toolScope, id, action) || !deps.host.allowed(id, bot, "DESKTOP_SESSION_READ") || listing && !deps.host.allowed(id, bot, "DESKTOP_SESSION_LIST") || !allowsTool(bot.toolScope, { kind: "native", name: "coding_threads" }) || write && !allowsTool(bot.toolScope, { kind: "native", name: "run_cli" })) throw new Error("This Bot cannot access the native app.");
    };
    await deps.host.connections[id].ensure(signal, check);
    return deps.host.connections[id].access(signal, check);
  };
  const reply = (value: unknown, ok = true) => ({ ok, text: redactSecretsInText(JSON.stringify(value)) });
  const thread = (row: PeerSession) => ({ id: row.id, title: row.title, cwd: row.project, model: row.model, status: row.status, updatedAt: row.updatedAt, ephemeral: false, ...(row.cloud ? { cloud: true, cloudState: row.cloudState } : {}) });
  const seal = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  return {
    async openChat(application, botId, threadId, signal) {
      if (!isDesktopPeer(application)) return false;
      const access = await open(application, { botId }, signal, false, "status");
      const row = await access.request<PeerSession>("inspect", { sessionId: threadId });
      if (row.id !== threadId || row.account !== access.account) throw new Error("Desktop chat changed.");
      const result = await access.request("focus", { sessionId: threadId, project: row.project });
      return result.focused === true;
    },
    list: () => Object.values(deps.host.connections).filter(value => { if (!localConnectorAllows(value.id, "session")) return false; const state = value.status(); return state.connected || state.onDemand; }).map(value => ({ id: value.id, name: desktopPeerName(value.id), canCreateConversation: true })),
    async conversations(query, parent, signal) {
      const access = await open(query.application, parent, signal, false, undefined, query.action === "list"), mine = () => bindings().filter(row => row.app === query.application && row.bot === parent.botId && row.revision === access.revision);
      if (query.action === "bindings") return reply({ threads: mine().map(row => ({ id: row.id, cwd: row.project })) });
      if (query.action === "unbind") { access.assert(); save(bindings().filter(row => !(row.app === query.application && row.bot === parent.botId && row.revision === access.revision && row.id === query.threadId))); return reply({ unbound: query.threadId }); }
      if (query.action === "list") { const value = await access.request<any>("list", { limit: Math.min(query.limit ?? 20, 20), cursor: query.cursor }); return reply({ threads: value.threads.map(thread), nextCursor: value.nextCursor, cloudCoverage: value.cloudCoverage, complete: value.complete, untrusted: true }); }
      const row = await access.request<PeerSession>("inspect", { sessionId: query.threadId });
      if (query.action === "bind") {
        if (row.cloud) throw new Error("Use confirmed cloud actions. Cloud chats cannot be bound to run_cli.");
        access.assert(); save([...bindings().filter(item => !(item.app === query.application && item.bot === parent.botId && item.id === row.id)), { app: query.application, bot: parent.botId!, revision: access.revision, id: row.id, project: row.project }]);
        return reply({ bound: thread(row), instruction: "Use run_cli to continue this original Desktop chat. Native permissions remain in the original app." });
      }
      return reply({ thread: thread(row), history: await access.request("read", { sessionId: row.id, limit: Math.min(query.limit ?? 20, 20), cursor: query.cursor }), untrusted: true });
    },
    async run(id, task, parent, signal, _answer, _settled, activity, conversation) {
      if (!conversation || !task.trim() || task.length > 100000) throw new Error("Select and bind a native chat, or create one in a native project.");
      const access = await open(id, parent, signal, true), jobId = randomUUID();
      let selected: { sessionId: string; project: string; workspace?: unknown; newSession?: boolean }, created = false;
      if (conversation.create) {
        if (conversation.threadId || !conversation.projectPath || !isAbsolute(conversation.projectPath)) throw new Error("Choose one absolute native project path.");
        const project = realpathSync(conversation.projectPath); if (!statSync(project).isDirectory()) throw new Error("Project is not a directory.");
        selected = { ...await access.request<any>("create", { project }), project }; created = true;
      } else {
        const bound = bindings().find(row => row.app === id && row.bot === parent.botId && row.revision === access.revision && row.id === conversation.threadId);
        if (!bound) throw new Error("Bind the user-chosen chat to this Bot first.");
        selected = { sessionId: bound.id, project: bound.project };
      }
      const unlock = lockNativeConversation(`${id}:${access.identity}`, selected.sessionId);
      let dispatched = false, started = false, waiting = false, last = "";
      let officeTarget: { turnId: string; agentId: string } | undefined;
      const event = () => ({ eventId: randomUUID(), provider: id, providerInstanceId: id, threadId: jobId, createdAt: new Date().toISOString() });
      const item = () => ({ ...event(), itemType: "tool" as const, itemId: jobId });
      let completed = false;
      try {
        access.assert(); signal.throwIfAborted(); dispatched = true;
        const receipt = await access.request<any>("start", { ...selected, jobId, message: task });
        if (id === "officeace-desktop" && ["queued", "accepted"].includes(receipt.status)) {
          if (created) save([...bindings(), { app: id, bot: parent.botId!, revision: access.revision, id: selected.sessionId, project: selected.project }]);
          return reply({ sessionId: selected.sessionId, ...receipt, instruction: "Not completed. Check the original conversation later. Do not resend." });
        }
        if (!receipt.accepted || !receipt.turnId) throw new Error("No exact native message receipt.");
        if (id === "officeace-desktop" && typeof receipt.agentId === "string" && receipt.agentId) officeTarget = { turnId: receipt.turnId, agentId: receipt.agentId };
        const row = await access.request<PeerSession>("inspect", selected);
        if (row.id !== selected.sessionId || row.project !== selected.project) throw new Error("Desktop session changed.");
        const live = { app: id, revision: access.revision, bot: parent.botId!, id: row.id, cwd: row.project, status: "running" };
        active.set(jobId, live);
        access.assert();
        if (created) save([...bindings(), { app: id, bot: parent.botId!, revision: access.revision, id: row.id, project: row.project }]);
        const deadline = Date.now() + 30 * 60000;
        for (;;) {
          if (Date.now() >= deadline) throw new Error("Native task deadline reached.");
          if (!bindings().some(item => item.app === id && item.bot === parent.botId && item.revision === access.revision && item.id === selected.sessionId && item.project === selected.project)) throw new Error("Native chat was unbound.");
          const value = await access.request<any>("poll", { ...selected, jobId, ...(id === "officeace-desktop" ? { turnId: receipt.turnId, messageId: receipt.messageId } : {}) });
          if (value.turnId !== undefined && value.turnId !== receipt.turnId) throw new Error("Desktop task changed.");
          if (value.nativeApproval && !waiting) activity?.({ ...event(), type: "runtime.notice",
            message: "请在 " + id + " 原窗口确认权限或回答问题，完成后将继续跟踪此会话。" });
          waiting = value.nativeApproval === true;
          live.status = waiting ? "waiting-user" : "running";
          const detail = redactSecretsInText(String(value.progress || value.text || "")).slice(-2000);
          if (detail && detail !== last) {
            if (!started) activity?.({ ...item(), type: "item.started", title: id });
            started = true; last = detail;
            activity?.({ ...item(), type: "item.updated" });
            activity?.({ ...item(), type: "item.output", text: detail, whole: true });
          }
          completed = value.phase === "completed";
          if (!waiting && value.phase !== "running") return reply({ sessionId: selected.sessionId, turnId: receipt.turnId, status: value.phase, response: value.text, ...(id === "officeace-desktop" && value.truncated ? { truncated: true, instruction: "Read the original chat for any missing output." } : {}),
            ...(created ? { createdConversation: { id: selected.sessionId, projectPath: selected.project, persisted: true, scope: "native-desktop" } } : {}),
          }, completed);
          await delay(id === "officeace-desktop" ? 2500 : 500, undefined, { signal });
        }
      } catch {
        if (signal.aborted && dispatched && officeTarget) try {
          const cancelSignal = AbortSignal.timeout(8000);
          const live = await access.request<PeerSession>("inspect", { ...selected, includeProgress: true }, cancelSignal);
          if (live.id === selected.sessionId && live.project === selected.project && live.status === "running"
              && live.turnId === officeTarget.turnId && live.agentId === officeTarget.agentId) {
            const result = await access.request("cancel", { ...selected, ...officeTarget }, cancelSignal);
            if (result.requested === true && result.stopped === true) return reply({ sessionId: selected.sessionId, turnId: live.turnId, status: "stopped" }, false);
          }
        } catch {}
        if (signal.aborted && dispatched && id !== "officeace-desktop") await access.request("cancel", { ...selected, jobId }, AbortSignal.timeout(8000)).catch(() => {});
        return reply({ sessionId: selected.sessionId, status: dispatched ? "unverified" : "not-sent", instruction: "Read the original chat before any new request. No message or create was replayed." }, false);
      } finally {
        active.delete(jobId); unlock();
        if (started) activity?.({ ...item(), type: "item.completed", ok: completed });
        await access.request("release", { jobId }, AbortSignal.timeout(2000)).catch(() => {});
      }
    },
    async control(query, parent, signal, approve) {
      const use = peerControlQuery(query);
      if (!use) throw new Error("Unknown native control.");
      if (use.action === "active_list") {
        const access = await open(use.application, parent, signal, false, use.action, true);
        const rows = new Map<string, { id: string; status: string }>();
        for (const live of active.values()) if (live.bot === parent.botId && live.app === use.application && live.revision === access.revision) {
          rows.set(live.id, { id: live.id, status: live.status });
        }
        let cursor: string | undefined;
        for (let page = 0; page < 5; page++) {
          const result: { threads: PeerSession[]; nextCursor?: string } = await access.request("list", { limit: 20, cursor });
          for (const row of result.threads) {
            const status = row.cloudState ?? row.status;
            if (["running", "executing", "waiting", "wait_user", "waiting-user", "pending", "queued", "starting"].includes(status)) rows.set(row.id, { ...thread(row), status });
          }
          if (!result.nextCursor || result.nextCursor === cursor) { cursor = result.nextCursor; break; }
          cursor = result.nextCursor;
        }
        return reply({ threads: [...rows.values()], partial: !!cursor || use.application === "officeace-desktop", untrusted: true });
      }
      const access = await open(use.application, parent, signal, use.action !== "status", use.action);
      if (use.action === "cloud_create") {
        if (!await approve({ application: "OfficeAce", action: use.action, account: access.account, title: use.title, scope: "cloud" })) throw new Error("Permission denied.");
        access.assert(); signal.throwIfAborted();
        try { return reply(await access.request("cloud_create", { title: use.title })); }
        catch { return reply({ status: "unverified", instruction: "Check cloud chats. Never repeat creation automatically." }, false); }
      }
      const cloudWrite = use.action === "cloud_send" || use.action === "cloud_stop";
      const bound = use.action === "status" ? undefined : bindings().find(row => row.app === use.application && row.bot === parent.botId && row.revision === access.revision && row.id === use.threadId);
      const initial = await access.request<PeerSession>("inspect", { sessionId: use.threadId, ...(bound ? { project: bound.project } : {}) });
      if (initial.id !== use.threadId || bound && initial.project !== bound.project) throw new Error("The selected native chat or project changed.");
      if (use.action !== "status" && Boolean(initial.cloud) !== cloudWrite) throw new Error("The action does not match the chat location.");
      const target = { id: initial.id, project: initial.project };
      const snapshot = async () => {
        access.assert(); if (bound && !bindings().some(row => JSON.stringify(row) === JSON.stringify(bound))) throw new Error("Chat binding changed.");
        const row = await access.request<PeerSession>("inspect", { sessionId: target.id, project: target.project, ...(use.application === "officeace-desktop" && (cloudWrite || ["status", "interrupt"].includes(use.action)) ? { includeProgress: true } : {}) });
        if (row.id !== target.id || row.project !== target.project) throw new Error("The selected native chat or project changed.");
        const sessionKey = seal([access.revision, access.account, row.id, row.project, row.title, row.model]);
        return { ...row, sessionKey, runtimeKey: seal([sessionKey, row.turnId, row.status, ...(row.agentId ? [row.agentId] : []), ...(row.cloud ? [row.cloudTarget] : [])]) };
      };
      const before = await snapshot();
      if (use.action === "status") {
        const { cloudTarget: _cloudTarget, ...status } = before;
        return reply(status);
      }
      if (cloudWrite) {
        const { action, message } = use;
        if (!before.cloud || !before.cloudTarget || before.cloudAction !== action || use.sessionKey !== before.sessionKey
          || use.runtimeKey !== before.runtimeKey) throw new Error("Cloud target unavailable or changed. Check status again.");
        if (!await approve({ application: "OfficeAce", action, account: access.account, threadId: target.id, title: before.title,
          agentId: before.agentId, scope: action === "cloud_stop" ? "entire cloud chat" : "cloud", message })) throw new Error("Permission denied.");
        const unlock = lockNativeConversation(`${use.application}:${access.identity}`, target.id);
        try {
          const fresh = await snapshot();
          if (fresh.runtimeKey !== before.runtimeKey || fresh.cloudAction !== action) throw new Error("Cloud task changed during confirmation.");
          access.assert(); signal.throwIfAborted();
          try {
            const result = await access.request<any>(action, { sessionId: target.id, project: target.project, message, jobId: randomUUID(), cloudTarget: before.cloudTarget });
            return reply({ ...result, sessionId: target.id, instruction: "This is only a request receipt. Check cloud status and history. Do not resend." });
          } catch { return reply({ sessionId: target.id, status: "unverified", instruction: "Check cloud history. Never replay." }, false); }
        } finally { unlock(); }
      }
      if (use.sessionKey !== before.sessionKey || use.action === "interrupt" && (!before.turnId || use.runtimeKey !== before.runtimeKey)) throw new Error("Native target changed. Check status again.");
      if (use.application === "officeace-desktop" && use.action === "delete") {
        const impact = await access.request("trash-impact", { sessionId: target.id, project: target.project });
        return reply(impact, false);
      }
      if (!await approve({ application: desktopPeerName(use.application), action: use.action, threadId: target.id, title: before.title, project: target.project, ...(before.agentId ? { agentId: before.agentId, turnId: before.turnId } : {}), ...(use.action === "rename" ? { newTitle: use.title } : {}) })) throw new Error("Permission denied.");
      const fresh = await snapshot(); if (fresh.sessionKey !== before.sessionKey || fresh.runtimeKey !== before.runtimeKey) throw new Error("Native task changed during confirmation.");
      const unlock = use.action === "interrupt" ? () => {} : lockNativeConversation(`${use.application}:${access.identity}`, target.id);
      try {
        const value = await access.request<any>(use.action === "interrupt" ? "cancel" : use.action as "rename" | "delete", { sessionId: target.id, project: target.project, title: use.action === "rename" ? use.title : undefined, turnId: fresh.turnId, ...(fresh.agentId ? { agentId: fresh.agentId } : {}) });
        if (use.action === "rename") return reply({ status: value.title === use.title ? "renamed" : "unverified" }, value.title === use.title);
        if (use.action === "delete") { const deleted = value.deleted === true; if (deleted) save(bindings().filter(row => !(row.app === use.application && row.id === target.id && row.revision === access.revision))); return reply({ status: deleted ? "deleted" : "unverified" }, deleted); }
        if (use.application === "officeace-desktop" && value.stopped === true) return reply({ status: "stopped", turnId: fresh.turnId });
        return reply({ status: value.requested ? "stop-requested" : "unverified" }, value.requested === true);
      } catch { return reply({ status: "unverified", instruction: "Inspect the original chat. No write was replayed." }, false); }
      finally { unlock(); }
    },
  };
}
