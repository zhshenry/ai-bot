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
const bindingSchema = z.object({ revision: z.string().uuid(), host: z.string(), identity: z.string(), account: z.string(), source: z.object({ profile: z.string(), authFile: z.string(), installation: z.string() }).strict() }).strict();
const listSchema = z.object({ offset: z.number().int().min(0).max(100000).default(0), limit: z.number().int().min(1).max(50).default(20) }).strict();
const readSchema = z.object({ sessionId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/), cursor: z.string().max(2048).optional(), limit: z.number().int().min(1).max(50).default(20) }).strict();
export function createWorkBuddyLocal(deps: {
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
  const control = createWorkBuddyControl({ current: verify, launch: deps.launchControl });
  const status = (): WorkBuddyLocalStatus => {
    const state = { supported: deps.supported, configured: false, connected: false };
    try { const saved = binding(); if (!saved) return state; state.configured = true; verify(); return { ...state, connected: true, account: saved.account, control: control.state() }; }
    catch (error) { return { ...state, problem: error instanceof WorkBuddyHistoryError ? error.problem : "history" }; }
  };
  const connect = () => {
    if (closed || !deps.supported) throw new WorkBuddyHistoryError("offline");
    const current = deps.server() as { bot?: string } | undefined;
    if (current && !isWorkBuddyServer(current)) throw new WorkBuddyHistoryError("conflict");
    const source = (deps.source ?? workBuddyHistorySource)(), identity = workBuddyHistoryIdentity(source);
    const saved = { source, ...identity, host, revision: randomUUID() };
    const previous = existsSync(file) ? readFileSync(file) : undefined;
    mkdirSync(deps.dataDir, { recursive: true }); writeFileAtomic(file, JSON.stringify(saved));
    try {
      const spec = { command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "workbuddy", saved.revision], env: {}, enabled: true, ...(current?.bot ? { bot: current.bot } : {}) };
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
  const allowed = (bot: Bot | null | undefined, name: string) => !!bot && !!deps.server() && mcpServerServes(deps.server() as { bot?: string }, bot.id) && (!bot.mcpServers || bot.mcpServers.includes(WORKBUDDY_LOCAL_SERVER)) && canUseMcpServer(bot.toolScope, WORKBUDDY_LOCAL_SERVER) && allowsTool(bot.toolScope, { kind: "mcp", server: WORKBUDDY_LOCAL_SERVER, name });
  const routes: RouteHandler = async ({ path, method, auth, req, res, readBody, json }) => {
    if (path !== "/api/workbuddy/desktop" && path !== "/api/workbuddy/desktop/control") return PASS;
    res.setHeader("Cache-Control", "no-store");
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner or administrator can manage local WorkBuddy history" });
    try {
      if (path.endsWith("/control")) {
        if (method === "POST") { const { id } = z.object({ id: z.string().uuid() }).strict().parse(await readBody(req)); control.start(id); return json(res, 200, status()); }
        if (method === "DELETE") { const { id } = z.object({ id: z.string().uuid().optional() }).strict().parse(await readBody(req)); control.disconnect(id); return json(res, 200, status()); }
        return json(res, 405, { error: "Method not allowed" });
      }
      if (method === "GET") return json(res, 200, status());
      if (method === "POST") { z.object({}).strict().parse(await readBody(req)); return json(res, 200, connect()); }
      if (method === "DELETE") return json(res, 200, disconnect());
      return json(res, 405, { error: "Method not allowed" });
    } catch (error) { return json(res, 400, { problem: error instanceof WorkBuddyHistoryError ? error.problem : "history" }); }
  };
  return {
    status, connect, disconnect, revision, routes, control, allowed,
    history: () => { const saved = verify(); return workBuddyHistoryList(saved.source, saved.account); },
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
          const args = listSchema.parse(params.arguments ?? {}), rows = workBuddyHistoryList(saved.source, saved.account);
          value = { sessions: rows.slice(args.offset, args.offset + args.limit).map(row => ({ sessionId: row.id, projectPath: row.cwd, title: (row.custom_title || row.title || row.id).slice(0, 300), model: row.model, status: row.status, updatedAt: row.updated_at })), nextOffset: args.offset + args.limit < rows.length ? args.offset + args.limit : null, total: rows.length, untrusted: true };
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
