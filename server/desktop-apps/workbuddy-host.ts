import { z } from "zod";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import { isWorkBuddyServer, WORKBUDDY_MCP_TOOLS, WORKBUDDY_SERVER, type WorkBuddyTool } from "../../shared/workbuddy.ts";
import type { StdioMcpSpec } from "../contracts.ts";
import type { InternalCapability } from "../internal-capability.ts";
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { WorkBuddyError } from "./workbuddy-api.ts";
import { WorkBuddyConnection } from "./workbuddy-connection.ts";

type Bot = { id: string; mcpServers?: string[]; toolScope?: unknown };
type Turn = { threadId: string; generation: string };
type Capability = Pick<InternalCapability, "botId" | "threadId" | "generation" | "roomHandoffId" | "externalRuntime" | "workbuddyRevision">;
const statusArgs = z.object({}).strict();
const claimArgs = z.object({ expectedPeriod: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict();
const errorResult = (error: unknown) => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ problem: error instanceof WorkBuddyError ? error.problem : "protocol", instruction: error instanceof WorkBuddyError && error.problem === "blocked" ? "This turn is not authorized to claim. Full does not change its source. To schedule automatic check-in, propose trigger app_action={kind:app-checkin,connectionId:workbuddy-desktop}; it needs a direct user request and an account-specific confirmation. Do not search alternate write tools or promise self-healing." : "Check the WorkBuddy connection and current account. An uncertain check-in must not be resubmitted." }) }] });

export function createWorkBuddyHost(deps: { connection: WorkBuddyConnection; bot(id: string): Bot | null | undefined; mint(botId: string, turn: Turn, revision: string): string; canClaim(turn: Capability): boolean; origin: string }) {
  function allowed(bot: Bot | null | undefined, name: WorkBuddyTool): boolean {
    return !!bot && (!bot.mcpServers || bot.mcpServers.includes(WORKBUDDY_SERVER)) && canUseMcpServer(bot.toolScope, WORKBUDDY_SERVER)
      && allowsTool(bot.toolScope, { kind: "mcp", server: WORKBUDDY_SERVER, name });
  }
  return {
    connection: deps.connection,
    mount<T extends Record<string, unknown>>(servers: T, bot: Bot, turn: Turn): T {
      const server = servers[WORKBUDDY_SERVER]; if (!isWorkBuddyServer(server)) return servers;
      const descriptor = server as StdioMcpSpec;
      const revision = deps.connection.revision(); if (!revision || descriptor.args[2] !== revision || !(allowed(bot, "APP_CHECKIN_STATUS") || allowed(bot, "APP_CHECKIN_CLAIM"))) return Object.fromEntries(Object.entries(servers).filter(([name]) => name !== WORKBUDDY_SERVER)) as T;
      return { ...servers, [WORKBUDDY_SERVER]: { ...descriptor, env: { ...descriptor.env, ELECTRON_RUN_AS_NODE: "1", AI_BOT_HARNESS_URL: deps.origin, [harnessMcpTokenEnv("workbuddy")]: deps.mint(bot.id, turn, revision) } } };
    },
    async handle(body: unknown, capability: Capability, assertActive: () => void, signal: AbortSignal): Promise<unknown> {
      try {
        const rpc = z.object({ method: z.enum(["tools/list", "tools/call"]), params: z.unknown().optional() }).strict().parse(body);
        const current = (name: WorkBuddyTool) => { assertActive(); if (!allowed(deps.bot(capability.botId), name) || !capability.workbuddyRevision || capability.workbuddyRevision !== deps.connection.revision()) throw new WorkBuddyError("changed"); if (name === "APP_CHECKIN_CLAIM" && !deps.canClaim(capability)) throw new WorkBuddyError("blocked"); };
        if (rpc.method === "tools/list") { const tools = WORKBUDDY_MCP_TOOLS.filter(tool => allowed(deps.bot(capability.botId), tool.name) && (tool.name !== "APP_CHECKIN_CLAIM" || deps.canClaim(capability))); if (tools[0]) current(tools[0].name); return { tools }; }
        const params = z.object({ name: z.enum(["APP_CHECKIN_STATUS", "APP_CHECKIN_CLAIM"]), arguments: z.unknown().optional() }).strict().parse(rpc.params);
        const name = params.name; current(name);
        const period = name === "APP_CHECKIN_CLAIM" ? claimArgs.parse(params.arguments).expectedPeriod : (statusArgs.parse(params.arguments ?? {}), undefined);
        const value = await deps.connection.checkin(period, signal, () => current(name)); current(name);
        return { content: [{ type: "text", text: JSON.stringify({ ...value, capabilities: { query: "available", claim: !allowed(deps.bot(capability.botId), "APP_CHECKIN_CLAIM") ? "bot-denied" : deps.canClaim(capability) ? "available" : "requires-confirmed-automatic-action", originIsDirectUser: deps.canClaim(capability) }, logging: "Managed check-in ledger. CSV export creates a new file on name conflict; it does not append." }) }] };
      } catch (error) { return errorResult(error); }
    },
  };
}
