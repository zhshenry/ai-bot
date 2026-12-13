import { z } from "zod";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import { isWorkBuddyServer, WORKBUDDY_MCP_TOOLS, WORKBUDDY_SERVER, type WorkBuddyCheckin, type WorkBuddyTool } from "../../shared/workbuddy.ts";
import type { StdioMcpSpec } from "../contracts.ts";
import type { InternalCapability } from "../internal-capability.ts";
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { WorkBuddyError } from "./workbuddy-api.ts";
import { WorkBuddyConnection } from "./workbuddy-connection.ts";

type Bot = { id: string; mcpServers?: string[]; toolScope?: unknown };
type Turn = { threadId: string; generation: string };
type Capability = Pick<InternalCapability, "botId" | "threadId" | "generation" | "roomHandoffId" | "externalRuntime" | "workbuddyRevision">;
type BotCheckin = { period?: string; record(value: WorkBuddyCheckin): string };
const statusArgs = z.object({}).strict();
const claimArgs = z.object({ expectedPeriod: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict();
const errorResult = (error: unknown) => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ problem: error instanceof WorkBuddyError ? error.problem : "protocol", instruction: error instanceof WorkBuddyError && error.problem === "blocked" ? "This turn needs permission to claim. A direct user request can propose a confirmed WorkBuddy schedule. Use bot-checkin for a Bot-run check-in or app-checkin for a fixed action." : "Check the WorkBuddy connection, account and the status period from this run. An uncertain check-in must not be resubmitted." }) }] });

export function createWorkBuddyHost(deps: { connection: WorkBuddyConnection; bot(id: string): Bot | null | undefined; mint(botId: string, turn: Turn, revision: string): string; canClaim(turn: Capability): boolean; botCheckin?(turn: Capability): BotCheckin | undefined; origin: string }) {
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
        const direct = () => deps.canClaim(capability);
        const botCheckin = () => deps.botCheckin?.(capability);
        const current = (name: WorkBuddyTool, period?: string) => {
          assertActive();
          if (!allowed(deps.bot(capability.botId), name) || !capability.workbuddyRevision || capability.workbuddyRevision !== deps.connection.revision()) throw new WorkBuddyError("changed");
          if (name !== "APP_CHECKIN_CLAIM" || direct()) return;
          const grant = botCheckin();
          if (!grant) throw new WorkBuddyError("blocked");
          if (period !== undefined && period !== grant.period) throw new WorkBuddyError("changed");
        };
        if (rpc.method === "tools/list") { const canClaim = direct() || !!botCheckin(); const tools = WORKBUDDY_MCP_TOOLS.filter(tool => allowed(deps.bot(capability.botId), tool.name) && (tool.name !== "APP_CHECKIN_CLAIM" || canClaim)); if (tools[0]) current(tools[0].name); return { tools }; }
        const params = z.object({ name: z.enum(["APP_CHECKIN_STATUS", "APP_CHECKIN_CLAIM"]), arguments: z.unknown().optional() }).strict().parse(rpc.params);
        const name = params.name;
        const period = name === "APP_CHECKIN_CLAIM" ? claimArgs.parse(params.arguments).expectedPeriod : (statusArgs.parse(params.arguments ?? {}), undefined);
        const assert = () => current(name, period);
        assert();
        let value = await deps.connection.checkin(period, signal, assert);
        if (!direct() && period && value.status === "claimed") {
          const verified = await deps.connection.checkin(undefined, signal, assert).catch(() => undefined);
          if (verified?.period !== period || verified.account !== value.account || verified.status !== "claimed") value = { ...value, status: "pending", reward: null, claimedThisRequest: false };
        }
        assert();
        const grant = botCheckin();
        const logging = grant ? grant.record(value) : "Managed check-in ledger. CSV export creates a new file on name conflict; it does not append.";
        return { content: [{ type: "text", text: JSON.stringify({ ...value, capabilities: { query: "available", claim: !allowed(deps.bot(capability.botId), "APP_CHECKIN_CLAIM") ? "bot-denied" : direct() || grant ? "available" : "requires-confirmed-automatic-action", originIsDirectUser: direct() }, logging }) }] };
      } catch (error) { return errorResult(error); }
    },
  };
}
