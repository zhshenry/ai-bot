import { localConnectorAllows, localConnectorGuard } from "./connector.ts";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { WORKBUDDY_LOCAL_SERVER, WORKBUDDY_LOCAL_TOOLS, type WorkBuddyLocalStatus } from "../../shared/workbuddy-local.ts";
import { isWorkBuddyServer } from "../../shared/workbuddy.ts";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import { writeFileAtomic } from "../atomic.ts";
import { mcpServerServes } from "../mcp-registry.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import type { McpConfig } from "../host/mcp-config.ts";
import type { StdioMcpSpec } from "../contracts.ts";
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { WorkBuddyHistoryError, workBuddyHistoryIdentity, workBuddyHistoryList, workBuddyHistoryRead, workBuddyHistorySource, type WorkBuddyHistorySource } from "./workbuddy-history.ts";
import { createWorkBuddyControl } from "./workbuddy-control.ts";
import type { WorkBuddyLaunch } from "./workbuddy-bridge.ts";

type Bot = { id: string; mcpServers?: string[]; toolScope?: unknown };
type Turn = { threadId: string; generation: string };
const bindingSchema = z.object({ onDemand: z.boolean().optional(), revision: z.string().uuid(), host: z.string(), identity: z.string(), account: z.string(), source: z.object({ profile: z.string(), authFile: z.string(), installation: z.string() }).strict() }).strict();
const listSchema = z.object({ offset: z.number().int().min(0).max(100000).default(0), limit: z.number().int().min(1).max(50).default(20) }).strict();
const readSchema = z.object({ sessionId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/), cursor: z.string().max(2048).optional(), limit: z.number().int().min(1).max(50).default(20) }).strict();
export function createWorkBuddyLocal(deps: {
  checkinAccount?(): string | undefined;
  supported: boolean; dataDir: string; server(): unknown; config: Pick<McpConfig, "add" | "replace" | "remove">;
  bot(id: string): Bot | null | undefined; mint(botId: string, turn: Turn, revision: string): string; origin: string;
  source?: () => WorkBuddyHistorySource;
  launchControl?: WorkBuddyLaunch;
}) {
  const file = join(deps.dataDir, "workbuddy-desktop.json"), host = createHash("sha256").update(`${process.platform}:${hostname()}`).digest("hex");
  let closed = false;
  const binding = () => existsSync(file) ? bindingSchema.parse(JSON.parse(readFileSync(file, "utf8"))) : undefined;
  const verify = () => {
    const saved = binding(), server = deps.server() as { bot?: string; enabled?: boolean; args?: string[]; runsOn?: unknown } | undefined;
    if (closed || !deps.supported || !saved || saved.host !== host || !isWorkBuddyServer(server) || server?.enabled !== true || server.runsOn !== undefined || server.args?.length !== 3 || server.args?.[2] !== saved.revision) throw new WorkBuddyHistoryError("changed");
    const source = (deps.source ?? workBuddyHistorySource)();
    if (source.profile !== saved.source.profile || source.authFile !== saved.source.authFile || workBuddyHistoryIdentity({ ...source, installation: saved.source.installation }).identity !== saved.identity) throw new WorkBuddyHistoryError("changed");
    return { ...saved, source };
  };
  const revision = () => { try { return binding()?.revision; } catch { return; } };
  const pause = (revision: string) => {
    const saved = binding();
    if (saved?.onDemand && saved.revision === revision) writeFileAtomic(file, JSON.stringify({ ...saved, onDemand: undefined }));
  };
  const control = createWorkBuddyControl({ pause, launch: deps.launchControl, current() {
    try { return verify(); }
    catch (error) {
      const saved = binding();
      if (saved?.onDemand && error instanceof WorkBuddyHistoryError && (error.problem === "account" || error.problem === "changed")) {
        pause(saved.revision);
        control.disconnect();
      }
      throw error;
    }
  } });
  const status = (): WorkBuddyLocalStatus => {
    let installed = false;
    if (deps.supported) try { installed = !!(deps.source ?? workBuddyHistorySource)().installation; } catch {}
    const state = { supported: deps.supported, installed, configured: false, connected: false };
    try { const saved = binding(); if (!saved) return state; state.configured = true; verify(); return { ...state, connected: true, account: saved.account, ...(saved.onDemand ? { onDemand: true } : {}), control: control.state() }; }
    catch (error) { return { ...state, problem: error instanceof WorkBuddyHistoryError ? error.problem : "history" }; }
  };
  const connect = (onDemand = false, consent?: { botId: string; identity: string }, expectedAccount?: string) => {
    if (closed || !deps.supported) throw new WorkBuddyHistoryError("offline");
    const current = deps.server() as { bot?: string } | undefined;
    if (current && !isWorkBuddyServer(current)) throw new WorkBuddyHistoryError("conflict");
    const source = (deps.source ?? workBuddyHistorySource)(), identity = workBuddyHistoryIdentity(source);
    if (expectedAccount !== undefined && (!onDemand || current || binding() || identity.account !== expectedAccount || deps.checkinAccount?.() !== expectedAccount)) throw new WorkBuddyHistoryError("changed");
    if (consent && (current || consent.identity !== identity.identity)) throw new WorkBuddyHistoryError("changed");
    const botId = consent?.botId;
    if (onDemand && binding()) {
      verify();
      writeFileAtomic(file, JSON.stringify({ ...binding(), onDemand: true }));
      return status();
    }
    const saved = { ...(onDemand ? { onDemand } : {}), source, ...identity, host, revision: randomUUID() };
    const previous = existsSync(file) ? readFileSync(file) : undefined;
    mkdirSync(deps.dataDir, { recursive: true }); writeFileAtomic(file, JSON.stringify(saved));
    try {
      const spec = { command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "workbuddy", saved.revision], env: {}, enabled: true, ...(current?.bot || botId ? { bot: current?.bot ?? botId } : {}) };
      const result = current ? deps.config.replace(WORKBUDDY_LOCAL_SERVER, spec) : deps.config.add(WORKBUDDY_LOCAL_SERVER, spec);
      if (!("body" in result)) throw new WorkBuddyHistoryError("conflict");
    } catch (error) { if (previous) writeFileAtomic(file, previous); else unlinkSync(file); throw error; }
    return status();
  };
  const disconnect = () => {
    control.disconnect();
    const current = deps.server();
    if (current && (!isWorkBuddyServer(current) || !("body" in deps.config.remove(WORKBUDDY_LOCAL_SERVER)))) throw new WorkBuddyHistoryError("conflict");
    if (existsSync(file)) unlinkSync(file); return status();
  };
  const permitted = (bot: Bot | null | undefined, name: string) => localConnectorAllows("workbuddy-desktop", "session") && !!bot && (!bot.mcpServers || bot.mcpServers.includes(WORKBUDDY_LOCAL_SERVER)) && canUseMcpServer(bot.toolScope, WORKBUDDY_LOCAL_SERVER) && allowsTool(bot.toolScope, { kind: "mcp", server: WORKBUDDY_LOCAL_SERVER, name });
  const allowed = (bot: Bot | null | undefined, name: string) => !!bot && !!deps.server() && mcpServerServes(deps.server() as { bot?: string }, bot.id) && permitted(bot, name);
  const list = (saved: ReturnType<typeof verify>, offset: number, limit: number) => {
    const rows = workBuddyHistoryList(saved.source, saved.account, true);
    return { sessions: rows.slice(offset, offset + limit).map(row => ({ sessionId: row.id, projectPath: row.cwd, title: (row.displayTitle || row.custom_title || row.title || row.id).slice(0, 300), model: row.model, status: row.status, updatedAt: row.updated_at })), nextOffset: offset + limit < rows.length ? offset + limit : null, total: rows.length, untrusted: true };
  };
  const historyRequest = (botId: string, language = "zh") => {
    const current = localConnectorGuard("workbuddy-desktop", "session");
    const eligible = () => {
      const bot = deps.bot(botId);
      return current() && deps.supported && !closed && !deps.server() && !existsSync(file) && permitted(bot, "DESKTOP_SESSION_LIST")
        && allowsTool(bot?.toolScope, { kind: "native", name: "request_workbuddy_history" });
    };
    if (!eligible()) return;
    return async (signal: AbortSignal, approve: (preview: string) => Promise<boolean>) => {
      try {
        signal.throwIfAborted();
        if (!eligible()) throw new WorkBuddyHistoryError("changed");
        const identity = () => workBuddyHistoryIdentity((deps.source ?? workBuddyHistorySource)());
        const before = identity();
        const preview = language.startsWith("zh")
          ? "允许此 Bot 持续只读访问本机 WorkBuddy 账号 " + before.account + " 的会话列表和已保存内容，并立即列出最近 10 条会话？不会打开应用、发送消息或更改签到。可在应用中断开。"
          : "Allow this Bot to read saved WorkBuddy chats for local account " + before.account + " until disconnected in Apps and list the 10 latest chats now? No app launch, messages or check-in changes.";
        if (!await approve(preview)) return { ok: false, text: "Access declined. Do not retry." };
        signal.throwIfAborted();
        if (!eligible() || identity().identity !== before.identity) throw new WorkBuddyHistoryError("changed");
        connect(false, { botId, identity: before.identity });
        const saved = verify();
        if (!allowed(deps.bot(botId), "DESKTOP_SESSION_LIST") || saved.identity !== before.identity) throw new WorkBuddyHistoryError("changed");
        return { ok: true, text: JSON.stringify(list(saved, 0, 10)) };
      } catch (error) {
        return { ok: false, text: JSON.stringify({ problem: error instanceof WorkBuddyHistoryError ? error.problem : "history", instruction: "Check the local WorkBuddy installation, signed-in account and history permission in Apps. Do not retry automatically." }) };
      }
    };
  };
  const routes: RouteHandler = async ({ path, method, auth, req, res, readBody, json }) => {
    if (path !== "/api/workbuddy/desktop" && path !== "/api/workbuddy/desktop/control") return PASS;
    res.setHeader("Cache-Control", "no-store");
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner or administrator can manage local WorkBuddy history" });
    if (method !== "DELETE" && !localConnectorAllows("workbuddy-desktop", "session")) return json(res, 409, { error: "Desktop connector unavailable" });
    try {
      if (path.endsWith("/control")) {
        if (method === "POST") { const { id } = z.object({ id: z.string().uuid() }).strict().parse(await readBody(req)); control.start(id); return json(res, 200, status()); }
        if (method === "DELETE") { const { id } = z.object({ id: z.string().uuid().optional() }).strict().parse(await readBody(req)); if (!id && binding()?.onDemand) writeFileAtomic(file, JSON.stringify({ ...binding(), onDemand: undefined })); control.disconnect(id); return json(res, 200, status()); }
        return json(res, 405, { error: "Method not allowed" });
      }
      if (method === "GET") return json(res, 200, status());
      if (method === "POST") { const { onDemand, expectedAccount } = z.object({ expectedAccount: z.string().min(1).max(128).optional(), onDemand: z.boolean().optional() }).strict().parse(await readBody(req)); return json(res, 200, connect(onDemand, undefined, expectedAccount)); }
      if (method === "DELETE") return json(res, 200, disconnect());
      return json(res, 405, { error: "Method not allowed" });
    } catch (error) { return json(res, 400, { problem: error instanceof WorkBuddyHistoryError ? error.problem : "history" }); }
  };
  return {
    status, connect, disconnect, historyRequest, revision, routes, control, allowed,
    readAccess(signal: AbortSignal, check: () => void) {
      signal.throwIfAborted(); check();
      const saved = verify();
      return { ...saved, assert() {
        signal.throwIfAborted(); check();
        if (verify().revision !== saved.revision) throw new WorkBuddyHistoryError("changed");
      } };
    },
    history: (display = false) => { const saved = verify(); return workBuddyHistoryList(saved.source, saved.account, display); },
    close: () => { closed = true; control.close(); },
    mount<T extends Record<string, unknown>>(servers: T, bot: Bot, turn: Turn): T {
      const descriptor = servers[WORKBUDDY_LOCAL_SERVER] as StdioMcpSpec | undefined;
      if (!descriptor) return servers;
      const saved = revision();
      if (!isWorkBuddyServer(descriptor) || !saved || descriptor.args[2] !== saved || !WORKBUDDY_LOCAL_TOOLS.some(tool => allowed(bot, tool.name))) return Object.fromEntries(Object.entries(servers).filter(([name]) => name !== WORKBUDDY_LOCAL_SERVER)) as T;
      return { ...servers, [WORKBUDDY_LOCAL_SERVER]: { ...descriptor, env: { ...descriptor.env, ELECTRON_RUN_AS_NODE: "1", AI_BOT_HARNESS_URL: deps.origin, [harnessMcpTokenEnv("workbuddy")]: deps.mint(bot.id, turn, saved) } } };
    },
    async handle(body: unknown, capability: { botId: string; workbuddyLocalRevision?: string }, assertActive: () => void, signal: AbortSignal): Promise<unknown> {
      try {
        const rpc = z.object({ method: z.enum(["tools/list", "tools/call"]), params: z.unknown().optional() }).strict().parse(body);
        const check = (name: string) => { signal.throwIfAborted(); assertActive(); if (!allowed(deps.bot(capability.botId), name) || !capability.workbuddyLocalRevision || capability.workbuddyLocalRevision !== revision()) throw new WorkBuddyHistoryError("changed"); return verify(); };
        if (rpc.method === "tools/list") { const tools = WORKBUDDY_LOCAL_TOOLS.filter(tool => allowed(deps.bot(capability.botId), tool.name)); if (tools[0]) check(tools[0].name); return { tools }; }
        const params = z.object({ name: z.enum(["DESKTOP_SESSION_LIST", "DESKTOP_SESSION_READ"]), arguments: z.unknown().optional() }).strict().parse(rpc.params);
        const saved = check(params.name); let value: unknown;
        if (params.name === "DESKTOP_SESSION_LIST") {
          const args = listSchema.parse(params.arguments ?? {});
          value = list(saved, args.offset, args.limit);
        } else {
          const args = readSchema.parse(params.arguments), found = workBuddyHistoryList(saved.source, saved.account).filter(row => row.id === args.sessionId);
          if (found.length !== 1) throw new WorkBuddyHistoryError("history");
          value = workBuddyHistoryRead(saved.source, saved.account, found[0], args.cursor, args.limit);
        }
        check(params.name); return { content: [{ type: "text", text: JSON.stringify(value) }] };
      } catch (error) { return { isError: true, content: [{ type: "text", text: JSON.stringify({ problem: error instanceof WorkBuddyHistoryError ? error.problem : "history", instruction: "Check local WorkBuddy history access and the currently connected Desktop account. These tools only read saved text; do not send or control chats through this connection." }) }] }; }
    },
  };
}
