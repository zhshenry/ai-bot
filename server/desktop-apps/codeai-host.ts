import { localConnectorAllows } from "./connector.ts";
import { z } from "zod";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import { CODEAI_MCP_TOOLS, isCodeAIServer, type CodeAITool } from "../../shared/codeai.ts";
import type { StdioMcpSpec } from "../contracts.ts";
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { CodeAIError, CodeAIResponseError } from "./codeai-api.ts";
import type { CodeAIConnection } from "./codeai-connection.ts";

type Bot = { id: string; mcpServers?: string[]; toolScope?: unknown };
type Turn = { threadId: string; generation: string };
const page = { offset: z.number().int().min(0).max(100000).default(0), limit: z.number().int().min(1).max(50).default(20) };
const listArgs = z.object(page).strict();
const readArgs = z.object({ ...page, sessionId: z.string().min(1).max(256), projectPath: z.string().min(1).max(4096) }).strict();
export function createCodeAIHost(deps: { connection: CodeAIConnection; bot(id: string): Bot | null | undefined; mint(botId: string, turn: Turn, revision: string): string; origin: string }) {
  const allowed = (bot: Bot | null | undefined, name: CodeAITool) => localConnectorAllows("codeai-desktop", "session") && !!bot && deps.connection.serves(bot.id) && (!bot.mcpServers || bot.mcpServers.includes("codeai")) && canUseMcpServer(bot.toolScope, "codeai") && allowsTool(bot.toolScope, { kind: "mcp", server: "codeai", name });
  return {
    mount<T extends Record<string, unknown>>(servers: T, bot: Bot, turn: Turn): T {
      const descriptor = servers.codeai as StdioMcpSpec | undefined; if (!isCodeAIServer(descriptor)) return servers;
      const revision = deps.connection.revision();
      if (!revision || descriptor!.args[2] !== revision || !CODEAI_MCP_TOOLS.some(tool => allowed(bot, tool.name))) return Object.fromEntries(Object.entries(servers).filter(([name]) => name !== "codeai")) as T;
      return { ...servers, codeai: { ...descriptor, env: { ...descriptor!.env, ELECTRON_RUN_AS_NODE: "1", AI_BOT_HARNESS_URL: deps.origin, [harnessMcpTokenEnv("codeai")]: deps.mint(bot.id, turn, revision) } } };
    },
    async handle(body: unknown, capability: { botId: string; codeaiRevision?: string }, assertActive: () => void, signal: AbortSignal): Promise<unknown> {
      try {
        const rpc = z.object({ method: z.enum(["tools/list", "tools/call"]), params: z.unknown().optional() }).strict().parse(body);
        const current = (name: CodeAITool) => { assertActive(); if (!allowed(deps.bot(capability.botId), name) || !capability.codeaiRevision || capability.codeaiRevision !== deps.connection.revision()) throw new CodeAIError("changed"); };
        if (rpc.method === "tools/list") { const tools = CODEAI_MCP_TOOLS.filter(tool => allowed(deps.bot(capability.botId), tool.name)); if (tools[0]) current(tools[0].name); return { tools }; }
        const params = z.object({ name: z.enum(["DESKTOP_SESSION_LIST", "DESKTOP_SESSION_READ"]), arguments: z.unknown().optional() }).strict().parse(rpc.params);
        const args = (params.name === "DESKTOP_SESSION_LIST" ? listArgs : readArgs).parse(params.arguments ?? {});
        current(params.name); const value = await deps.connection.read(args, signal, () => current(params.name), capability.botId);
        return { content: [{ type: "text", text: JSON.stringify(value) }] };
      } catch (error) {
        const problem = error instanceof CodeAIError ? error.problem : "protocol";
        const detail = error instanceof CodeAIResponseError ? { reason: "response-format", fields: error.fields, instruction: error.message }
          : problem === "offline" ? { instruction: "CodeAI is unavailable and this page is not available offline. Open CodeAI for live history. Do not infer message contents or running status." }
          : { instruction: "Check the CodeAI Desktop connection and Bot access. These MCP tools only read. For an authorized original-chat continuation use coding_threads then run_cli; never create a replacement or retry an unknown outcome." };
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ problem, ...detail }) }] };
      }
    },
  };
}
