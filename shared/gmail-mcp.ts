export const GMAIL_MCP_URL = "https://gmailmcp.googleapis.com/mcp/v1";
export const GMAIL_MCP_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.settings.basic",
] as const;
export const GMAIL_MCP_SETUP = "https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server";
export const GMAIL_MCP_CONFIRMATION = "mcp__gmail__google_confirmation";

export function isGmailMcp(value: string): boolean {
  try {
    const url = new URL(value);
    return url.origin === "https://gmailmcp.googleapis.com" && /^\/mcp\/v1\/?$/.test(url.pathname)
      && !url.search && !url.hash && !url.username && !url.password;
  } catch { return false; }
}

/** Google Workspace stateless MCP, documented at https://developers.google.com/workspace/guides/mcp-elicitation. */
export const GMAIL_MCP_PROTOCOL = "2026-07-28";

export function gmailApprovalPrompt(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const form = value as Record<string, unknown>;
  if (form.mode !== "form" || typeof form.message !== "string" || form.message.length > 16_000) return null;
  const schema = form.requestedSchema as { type?: unknown; required?: unknown; properties?: Record<string, { type?: unknown; title?: unknown; enum?: unknown }> } | undefined;
  const choice = schema?.properties?.approval_choice;
  if (schema?.type !== "object" || !Array.isArray(schema.required) || schema.required.some(key => key !== "approval_choice")
    || !schema.required.includes("approval_choice") || choice?.type !== "string" || !Array.isArray(choice.enum)
    || !choice.enum.includes("ALLOW_ONCE") || !choice.enum.includes("DENY_ONCE")) return null;
  const title = typeof choice.title === "string" ? choice.title.slice(0, 1_000) : "Gmail";
  return `${title}\n\n${form.message}`;
}
