
export function sharedCuaConnection(connection) {
  if (connection?.mcpCommand) return Array.isArray(connection.mcpArgs) ? connection : null;
  if (connection?.status !== "ready" || typeof connection.mcp?.command !== "string" || !connection.mcp.command || !Array.isArray(connection.mcp.args)) return null;
  return { mcpCommand: connection.mcp.command, mcpArgs: connection.mcp.args, mcpEnv: connection.mcp.env ?? connection.commandEnv };
}
