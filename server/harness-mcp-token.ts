/** Codex starts every MCP server from one shared environment, so each harness family needs its own token variable. */
export function harnessMcpTokenEnv(kind: "browser" | "computer" | "data" | "email" | "workbuddy" | "codeai" | "desktop", app?: string): string {
  return `AI_BOT_MCP_TOKEN_${kind.toUpperCase()}${kind === "desktop" && app ? `_${app.replaceAll("-", "_").toUpperCase()}` : ""}`;
}
