import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { LocalAiAuthorizedBot, LocalAiNativeSession } from "../../shared/local-ai-apps.ts";
import type { SendTurnInput } from "../contracts.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";
import { grokTasks, stopGrokTask } from "../drivers/acp/grok-task-control.ts";
import { nativeHistoryActions } from "../native-history-actions.ts";
import { parseCliControl, permitsCliSessionAction, permitsCliSessionRead, permitsManagedJob } from "../native-cli-control.ts";
import { fromPairedDevice, isLoopbackHost, isProxied, ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

const id = z.string().trim().min(1).max(512);
const threadId = z.string().min(1).max(2048).refine(value => value.trim().length > 0 && !/\p{Cc}/u.test(value));
const selection = z.object({ application: id, botId: id.optional() }).strict();
const profileChange = selection.extend({
  application: z.enum(["hermes", "qoder-cn"]), botId: id, action: z.literal("profile"),
  legacy: z.boolean(), token: z.string().regex(/^[a-f0-9]{64}$/), confirmed: z.literal(true),
});
const command = selection.extend({
  botId: id, action: z.enum(["bind", "unbind", "rename", "fork", "compact", "open", "stop"]),
  stopToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  threadId, title: z.string().trim().min(1).max(200).optional(), confirmed: z.literal(true),
});
const thread = z.object({
  id: threadId, title: z.string().nullish(), cwd: z.string().nullish(), model: z.string().nullish(),
  status: z.string().nullish(), state: z.string().nullish(), cloudState: z.string().nullish(), cloud: z.boolean().optional(), ephemeral: z.boolean().optional(),
  updatedAt: z.union([z.number(), z.string()]).nullish(),
});
const listing = z.object({ threads: z.array(thread), nextCursor: z.string().max(4096).nullish() });
const statusView = z.object({
  id: id.optional(), sessionId: id.optional(), project: z.string().optional(), cloud: z.boolean().optional(),
  sessionKey: z.string().regex(/^[a-f0-9]{64}$/), runtimeKey: z.string().regex(/^[a-f0-9]{64}$/),
  turnId: z.string().min(1).optional(), status: z.string().optional(), agentId: z.string().min(1).optional(), canStop: z.boolean().optional(),
});
function sessionState(status: string | null | undefined): LocalAiNativeSession["state"] {
  if (!status) return "unknown";
  if (["waiting", "wait_user", "waiting-user", "waiting_user"].includes(status)) return "waiting-user";
  if (["active", "running", "pending", "queued", "starting", "executing", "processing"].includes(status)) return "running";
  if (["idle", "notLoaded", "ready", "inactive", "completed", "stopped", "end", "finished", "failed", "cancelled", "canceled"].includes(status)) return "idle";
  return "unknown";
}

function toIso(value: string | number | undefined) {
  if (value === undefined) return;
  const date = new Date(typeof value === "number" && value < 1e11 ? value * 1000 : value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

export function createLocalAiSessionRoutes(deps: {
  apps: NativeCliApps;
  bots(): LocalAiAuthorizedBot[];
  scope(botId: string): SendTurnInput["toolScope"];
}): RouteHandler {
  return async ({ path, req, res, method, auth, json, url, readBody }) => {
    if (path !== "/api/local-ai/sessions") return PASS;
    res.setHeader("Cache-Control", "no-store");
    if (!ownerOrAdmin(auth) || fromPairedDevice(req, auth) || isProxied(req) || !isLoopbackHost(req.headers.host))
      return json(res, 403, { error: "Local owner access required." });
    if (method !== "GET" && method !== "POST") return json(res, 405, { error: "Method not allowed." });
    const parsed = method === "GET" ? selection.safeParse(Object.fromEntries(url.searchParams)) : z.union([command, profileChange]).safeParse(await readBody(req, 4096));
    if (!parsed.success) return json(res, 400, { error: "Invalid session request." });
    const input = parsed.data;
    const { application } = input;
    const bots = deps.bots().filter(bot => permitsCliSessionRead(deps.scope(bot.id), application))
      .map(bot => ({ ...bot, canBind: permitsManagedJob(deps.scope(bot.id), application) }));
    const bot = input.botId ? bots.find(item => item.id === input.botId) : bots[0];
    const apps = deps.apps;
    if (!bot || !apps.conversations || !apps.list().some(app => app.id === application)) return json(res, 409, { error: "Session access unavailable." });
    const parent: SendTurnInput = { botId: bot.id, threadId: randomUUID(), text: "", toolScope: deps.scope(bot.id), approvalMode: bot.approvalMode };
    const signal = AbortSignal.timeout(30_000);
    const canBind = permitsManagedJob(parent.toolScope, application);
    const keyed = ["workbuddy-desktop", "officeace-desktop", "trae-cn-desktop", "qoder-cn-desktop"].includes(application);
    const historyActions = canBind && apps.historyAction ? nativeHistoryActions(application) : [];
    const canOpenNative = canBind && !!apps.openChat && (keyed || application === "codeai-desktop");
    const canStop = canBind && keyed && !!apps.control && permitsCliSessionAction(parent.toolScope, application, "interrupt");
    const refused = () => json(res, 409, { error: "Session unavailable. Refresh before trying again." });
    try {
      const change = profileChange.safeParse(input);
      if (change.success) {
        if (!canBind || !apps.historyProfile) return refused();
        const { legacy, token } = change.data;
        apps.historyProfile(application, bot.id, { legacy, token });
        return json(res, 200, { ok: true });
      }
      const current = apps.captureSource?.(application);
      const assertCurrent = () => {
        signal.throwIfAborted();
        if (current && !current()) throw new Error("Session source changed.");
      };
      const read = async (action: "list" | "bindings", includeSubagents = false) => {
        const rows: z.infer<typeof thread>[] = [];
        const cursors = new Set<string>();
        let cursor: string | undefined;
        for (let page = 0; page < 5; page++) {
          assertCurrent();
          const result = await apps.conversations!({ application, action, limit: 50, ...(includeSubagents ? { includeSubagents } : {}), ...(cursor ? { cursor } : {}) }, parent, signal);
          if (!result.ok) throw new Error("History unavailable.");
          const batch = listing.parse(JSON.parse(result.text));
          rows.push(...batch.threads);
          if (action === "bindings" || !batch.nextCursor || cursors.has(batch.nextCursor) || rows.length >= 50) break;
          cursor = batch.nextCursor; cursors.add(cursor);
        }
        assertCurrent();
        return action === "list" ? rows.slice(0, 50) : rows;
      };
      const snapshot = async (threadId: string) => {
        const query = parseCliControl({ application, action: "status", threadId });
        if (!query || !apps.control || !permitsCliSessionAction(parent.toolScope, application, "status")) return;
        const result = await apps.control(query, parent, signal, async () => false);
        if (!result.ok) return;
        const row = statusView.parse(JSON.parse(result.text));
        if ((row.sessionId ?? row.id) !== threadId || row.cloud) return;
        const running = application === "workbuddy-desktop" ? row.canStop === true : ["running", "waiting-user"].includes(sessionState(row.status));
        const stopToken = canStop && row.turnId && running && (application !== "officeace-desktop" || !!row.agentId)
          ? createHash("sha256").update(JSON.stringify([bot.id, application, threadId, row.sessionKey, row.runtimeKey, row.turnId, row.agentId])).digest("hex")
          : undefined;
        return { ...row, stopToken };
      };
      const operation = command.safeParse(input);
      if (operation.success) {
        if (!canBind) return json(res, 409, { error: "Session control unavailable." });
        const { action, threadId, title, stopToken } = operation.data;
        if ((action === "rename") !== !!title || (action === "stop") !== !!stopToken) return refused();
        if (application === "officeace-desktop" && threadId.startsWith("cloud-") && action !== "open") return refused();
        assertCurrent();
        if (application === "grok" && threadId.startsWith("grok-task:")) {
          if (action !== "stop" || !stopToken || !await stopGrokTask(bot.id, threadId, stopToken, () => {
            assertCurrent();
            if (!deps.bots().some(item => item.id === bot.id) || !permitsManagedJob(deps.scope(bot.id), application)) throw new Error("Task permission changed.");
          })) return refused();
          return json(res, 200, { ok: true, status: "stopped" });
        }
        if (action === "open") {
          if (!canOpenNative || application === "codeai-desktop" && !(await read("bindings")).some(row => row.id === threadId)) return refused();
          assertCurrent();
          if (!await apps.openChat?.(application, bot.id, threadId, signal)) return refused();
          return json(res, 200, { ok: true, focused: true });
        }
        if (action === "fork" || action === "compact" || action === "rename" && historyActions.includes("rename")) {
          if (!apps.historyAction || !historyActions.includes(action)) return refused();
          const result = await apps.historyAction(application, threadId, action, parent, signal, title);
          if (action === "compact" ? !["started", "compacted", "skipped"].includes(result.status)
            : result.status !== (action === "fork" ? "forked" : "renamed")) return refused();
          return json(res, 200, { ok: true, status: result.status, threadId: result.threadId });
        }
        if (action === "rename" || action === "stop") {
          const name = action === "stop" ? "interrupt" : action;
          if (!apps.control || !permitsCliSessionAction(parent.toolScope, application, name) || action === "stop" && !canStop) return refused();
          const prior = keyed ? await snapshot(threadId) : undefined;
          if (keyed && !prior || action === "stop" && (!prior?.stopToken || prior.stopToken !== stopToken)) return refused();
          const op = parseCliControl({ application, action: name, threadId, ...(title ? { title } : {}),
            ...(prior ? { sessionKey: prior.sessionKey, ...(action === "stop" ? { runtimeKey: prior.runtimeKey } : {}) } : {}) });
          if (!op) return refused();
          assertCurrent();
          const result = await apps.control(op, parent, signal, async () => { assertCurrent(); return true; });
          if (!result.ok) return refused();
          if (action === "stop") {
            const { status } = z.object({ status: z.enum(["stopped", "stop-requested"]) }).parse(JSON.parse(result.text));
            return json(res, 200, { ok: true, status });
          }
          return json(res, 200, { ok: true });
        }
        const result = await apps.conversations({ application, action, threadId }, parent, signal);
        return result.ok ? json(res, 200, { ok: true }) : refused();
      }
      const profile = canBind && apps.historyProfile?.(application, bot.id) || undefined;
      const context = { bots, selectedBotId: bot.id, capabilities: { canBind, canOpenNative }, ...(profile && { profile }) };
      let history, bindings;
      try {
        history = await read("list");
        bindings = await read("bindings");
      } catch (error) {
        if (!profile) throw error;
        assertCurrent();
        return json(res, 200, { ...context, threads: [], unavailable: true });
      }
      const bound = new Map(bindings.map(item => [item.id, item.cwd]));
      if (application === "codex-desktop" && bindings.some(row => !history.some(item => item.id === row.id))) {
        const visible = new Set(history.map(item => item.id));
        const combined = await read("list", true).catch(() => []);
        assertCurrent();
        for (const item of combined) {
          if (item.ephemeral || visible.has(item.id) || !bound.has(item.id) || bound.get(item.id) !== item.cwd) continue;
          if (history.length === 50) {
            const index = history.findLastIndex(row => !bound.has(row.id));
            if (index < 0) break;
            history.splice(index, 1);
          }
          history.push(item);
          visible.add(item.id);
        }
      }
      const active = new Map<string, string>();
      if ((keyed || application === "codeai-desktop") && apps.control && permitsCliSessionAction(parent.toolScope, application, "active_list")) {
        const op = parseCliControl({ application, action: "active_list" });
        if (op) try {
          const result = await apps.control(op, parent, signal, async () => false);
          if (result.ok) for (const row of listing.parse(JSON.parse(result.text)).threads) if (row.status) active.set(row.id, row.status);
        } catch {}
      }
      const threads: LocalAiNativeSession[] = canBind && application === "grok" ? grokTasks(bot.id) : [];
      for (const item of history) {
        if (item.ephemeral) continue;
        const state = sessionState(active.get(item.id) ?? item.cloudState ?? item.state ?? item.status);
        const busy = state === "running" || state === "waiting-user";
        const selected = bound.has(item.id) && bound.get(item.id) === item.cwd;
        const editable = state === "idle" && !item.cloud;
        const prior = canStop && busy && !item.cloud ? await snapshot(item.id).catch(() => undefined) : undefined;
        const stopToken = prior && (!prior.project || prior.project === item.cwd) ? prior.stopToken : undefined;
        threads.push({
          id: item.id, title: item.title || item.id, cwd: item.cwd ?? undefined, model: item.model ?? undefined, updatedAt: toIso(item.updatedAt ?? undefined),
          state, origin: item.cloud ? "cloud" : "local", canBind: canBind && !item.cloud && (selected || keyed || application === "codeai-desktop" || editable),
          ...(selected ? { boundBotId: bot.id, boundBotName: bot.name } : {}),
          canOpenNative: canOpenNative && (application !== "codeai-desktop" || selected),
          canFork: editable && historyActions.includes("fork"), canCompact: editable && historyActions.includes("compact"),
          canStop: !!stopToken, ...(stopToken ? { stopToken } : {}),
          canRename: !busy && !item.cloud && canBind && (editable && historyActions.includes("rename") || !!apps.control
            && (editable || keyed || application === "codeai-desktop")
            && permitsCliSessionAction(parent.toolScope, application, "rename")
            && !!parseCliControl(keyed ? { application, action: "status", threadId: item.id }
              : { application, action: "rename", threadId: item.id, title: "title" })),
        });
      }
      assertCurrent();
      return json(res, 200, { threads, ...context });
    } catch { return refused(); }
  };
}
