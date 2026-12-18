import { DESCRIBE_TOOL } from "../mcp-directory.ts";
import type { ChatMcpClient, ChatToolDefinition } from "./chat-mcp-tools.ts";

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export async function remoteToolDefinition(client: Pick<ChatMcpClient, "call">, name: string, signal: AbortSignal): Promise<ChatToolDefinition["function"] | undefined> {
  try {
    const result = await client.call("tools/call", { name: DESCRIBE_TOOL, arguments: { name } }, signal, 5_000, true);
    if (!record(result) || result.isError || !Array.isArray(result.content) || result.content.length !== 1) return;
    const part = result.content[0];
    if (part?.type !== "text" || typeof part.text !== "string") return;
    const tool: unknown = JSON.parse(part.text);
    if (!record(tool) || tool.name !== name || "compacted" in tool || typeof tool.description !== "string"
      || !tool.description.trim() || !record(tool.inputSchema) || tool.inputSchema.type !== "object") return;
    return { name, description: tool.description, parameters: tool.inputSchema };
  } catch {
    signal.throwIfAborted();
    return undefined;
  }
}
