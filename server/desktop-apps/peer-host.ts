import { localConnectorAllows } from "./connector.ts";
import { PeerBridgeError } from "./peer-protocol.ts";
import { z } from "zod";
import { DESKTOP_PEER_READ_TOOLS, isDesktopPeerServer, type DesktopPeerId } from "../../shared/desktop-peer.ts";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import type { WorkBuddyCheckin } from "../../shared/workbuddy.ts";
import type { InternalCapability } from "../internal-capability.ts";
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { PeerConnection } from "./peer-connection.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { WorkBuddyError } from "./workbuddy-api.ts";

type Bot = { id: string; mcpServers?: string[]; toolScope?: unknown };
type Turn = { threadId: string; generation: string };
type Capability = Pick<InternalCapability, "botId" | "threadId" | "generation" | "roomHandoffId" | "externalRuntime" | "desktopRevision" | "desktopAppId">;
const page = z.object({ cursor: z.string().max(4096).optional(), limit: z.number().int().min(1).max(20).default(20) }).strict();
const read = page.extend({ sessionId: z.string().min(1).max(2048), messageId: z.string().min(1).max(2048).optional(), textOffset: z.number().int().min(0).max(1000000).optional() }).refine(value => value.textOffset === undefined || !!value.messageId);
export function createPeerHost(deps: { connections: Record<DesktopPeerId, PeerConnection>; bot(id: string): Bot | null | undefined; origin: string;
  mint(botId: string, turn: Turn, revision: string, id: DesktopPeerId): string; canClaim(turn: Capability): boolean;
  botCheckin?(turn: Capability, id: Exclude<DesktopPeerId, "officeace-desktop">): { period?: string; record(value: WorkBuddyCheckin): void } | undefined }) {
  const connection = (id: DesktopPeerId) => deps.connections[id];
  const allowed = (id: DesktopPeerId, bot: Bot | null | undefined, name: string) => localConnectorAllows(id, name.startsWith("APP_CHECKIN_") ? "checkin" : "session") && !!bot && connection(id).serves(bot.id) && (!bot.mcpServers || bot.mcpServers.includes(id)) && canUseMcpServer(bot.toolScope, id) && allowsTool(bot.toolScope, { kind: "mcp", server: id, name });
  const routes: RouteHandler = async ({ path, method, auth, req, res, readBody, json }) => {
    const match = /^\/api\/desktop-peers\/(qoder-cn-desktop|trae-cn-desktop|officeace-desktop)(\/checkin(?:\/login)?)?$/.exec(path); if (!match) return PASS;
    res.setHeader("Cache-Control", "no-store");
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner or administrator can manage native desktop connections." });
    const id = match[1] as DesktopPeerId, use = connection(id);
    if (method !== "DELETE" && !localConnectorAllows(id, match[2] ? "checkin" : "session")) return json(res, 409, { error: "Desktop connector unavailable" });
    try {
      if (match[2]) {
        if (!use.signin) return json(res, 400, { error: "Independent check-in is unavailable on this host." });
        if (method === "GET") return json(res, 200, await use.signin.status());
        if (match[2] === "/checkin/login" && (method === "POST" || method === "DELETE")) {
          const { id, onDemand } = z.object({ id: z.string().uuid(), onDemand: z.boolean().optional() }).strict().parse(await readBody(req));
          if (method === "DELETE") { use.signin.cancel(id); return json(res, 200, use.signin.current()); }
          return json(res, 200, await use.signin.start(id, onDemand));
        }
        if (match[2] === "/checkin" && method === "DELETE") return json(res, 200, use.disconnectSignin());
        return json(res, 405, { error: "Method not allowed" });
      }
      if (method === "GET") { if (localConnectorAllows(id, "checkin")) await use.signin?.status(); return json(res, 200, use.status()); }
      if (method === "PATCH" && id === "officeace-desktop") {
        const { onDemand } = z.object({ onDemand: z.boolean() }).strict().parse(await readBody(req));
        return json(res, 200, use.setOfficeWake(onDemand));
      }
      if (method === "POST") { const { id, onDemand } = z.object({ id: z.string().uuid(), onDemand: z.boolean().optional() }).strict().parse(await readBody(req)); return json(res, 200, onDemand && use.status().configured ? use.enableOnDemand() : use.start(id, onDemand)); }
      if (method === "DELETE") { const { id } = z.object({ id: z.string().uuid().optional() }).strict().parse(await readBody(req)); return json(res, 200, use.disconnect(id)); }
      return json(res, 405, { error: "Method not allowed" });
    } catch { return json(res, 400, { error: "Connection is unverified. Check the account, device registration and installed protocol." }); }
  };
  return { connections: deps.connections, routes, allowed,
    mount<T extends Record<string, unknown>>(servers: T, bot: Bot, turn: Turn): T {
      const result = { ...servers };
      for (const id of Object.keys(deps.connections) as DesktopPeerId[]) {
        const server = result[id] as { args?: string[]; env?: Record<string, string> } | undefined;
        if (!isDesktopPeerServer(server, id)) continue;
        const revision = connection(id).revision();
        if (!revision || server?.args?.[2] !== revision || !DESKTOP_PEER_READ_TOOLS.some(tool => allowed(id, bot, tool.name))) { delete result[id]; continue; }
        (result as Record<string, unknown>)[id] = { ...server, env: { ...server?.env, ELECTRON_RUN_AS_NODE: "1", AI_BOT_HARNESS_URL: deps.origin, [harnessMcpTokenEnv("desktop", id)]: deps.mint(bot.id, turn, revision, id) } };
      }
      return result;
    },
    async handle(body: unknown, capability: Capability, assertActive: () => void, signal: AbortSignal) {
      try {
        const id = capability.desktopAppId; if (!id || !connection(id)) throw new Error("Missing native app identity.");
        const use = connection(id), direct = () => deps.canClaim(capability), grant = () => id === "officeace-desktop" ? undefined : deps.botCheckin?.(capability, id);
        const check = (name: string, period?: string) => {
          assertActive();
          if (!allowed(id, deps.bot(capability.botId), name) || !capability.desktopRevision || use.revision() !== capability.desktopRevision) throw new Error("Bot or connection permission changed.");
          if (name === "APP_CHECKIN_CLAIM" && !direct() && (!grant() || period !== undefined && grant()?.period !== period)) throw new Error("Ask for automatic check-in in this Bot's own chat first.");
        };
        const rpc = z.object({ method: z.enum(["tools/list", "tools/call"]), params: z.unknown().optional() }).strict().parse(body);
        if (rpc.method === "tools/list") {
          const tools = DESKTOP_PEER_READ_TOOLS.filter(tool => use.available(tool.name) && allowed(id, deps.bot(capability.botId), tool.name) && (tool.name !== "APP_CHECKIN_CLAIM" || direct() || !!grant()));
          if (tools[0]) check(tools[0].name); return { tools };
        }
        const call = z.object({ name: z.enum(["DESKTOP_SESSION_LIST", "DESKTOP_SESSION_READ", "APP_CHECKIN_STATUS", "APP_CHECKIN_CLAIM"]), arguments: z.unknown().optional() }).strict().parse(rpc.params);
        let value: unknown;
        if (call.name.startsWith("APP_CHECKIN_")) {
          if (id === "officeace-desktop") throw new Error("Unsupported operation.");
          const args = call.name === "APP_CHECKIN_CLAIM" ? z.object({ expectedPeriod: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict().parse(call.arguments) : (z.object({}).strict().parse(call.arguments ?? {}), undefined);
          const assert = () => check(call.name, args?.expectedPeriod); assert();
          const result = await use.checkin(args?.expectedPeriod, signal, assert); assert();
          grant()?.record(result);
          value = { ...result, capabilities: { query: "available", claim: !allowed(id, deps.bot(capability.botId), "APP_CHECKIN_CLAIM") ? "bot-denied" : direct() || grant() ? "available" : "ask-for-automatic-checkin-in-chat" } };
        } else {
          const args = call.name === "DESKTOP_SESSION_LIST" ? page.parse(call.arguments ?? {}) : read.parse(call.arguments);
          await use.ensure(signal, () => check(call.name));
          value = await use.access(signal, () => check(call.name)).request(call.name === "DESKTOP_SESSION_LIST" ? "list" : "read", args);
        }
        return { content: [{ type: "text", text: redactSecretsInText(JSON.stringify({ result: value, untrusted: true })) }] };
      } catch (error) { return { isError: true, content: [{ type: "text", text: error instanceof PeerBridgeError && error.problem === "restart" ? "Ask the user to save work and quit the original app normally before retrying. Do not force it closed." : error instanceof PeerBridgeError && (error.problem === "login" || error.problem === "account") ? "Sign in with the original desktop account and confirm conversation access again in Apps. No automatic retry. Independent check-in is separate." : error instanceof WorkBuddyError ? JSON.stringify({ problem: error.problem, instruction: "Check independent check-in authorization, account and device registration in Apps. Desktop chat control is separate. An uncertain claim must be read back, never resubmitted." }) : "Native desktop result is unverified. Check account, permission and original app before repeating a write. A claim or message was not automatically replayed." }] }; }
    },
    close: () => { for (const value of Object.values(deps.connections)) value.close(); },
  };
}
