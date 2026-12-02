export const RETIRED_CONNECTED_APPS = ["whop", "agentcard", "agentmail", "vapi", "telnyx", "agentphone", "bubblav", "higgsfield", "x", "postiz"] as const;

export const RETIRED_APP_MESSAGE = "This app is no longer available in AI Bot.";

export function isRetiredConnectedApp(slug: string): boolean {
  const normalized = slug.trim().toLowerCase();
  return normalized === "twitter" || normalized === "treg" || RETIRED_CONNECTED_APPS.some((app) => app === normalized);
}

const ENDPOINTS = [
  "https://mcp.whop.com/mcp", "https://mcp.agentcard.sh/mcp", "https://mcp.agentmail.to/mcp",
  "https://mcp.vapi.ai/mcp", "https://api.telnyx.com/v2/mcp", "https://mcp.agentphone.ai/mcp",
  "https://www.bubblav.com/mcp", "https://mcp.higgsfield.ai/mcp", "https://api.postiz.com/mcp",
].map((value) => new URL(value));

export function isRetiredAppServer(name: string, server: unknown): boolean {
  if (!server || typeof server !== "object" || !("url" in server) || typeof server.url !== "string") return false;
  if (name === "postiz") return true;
  let url: URL;
  try { url = new URL(server.url); } catch { return false; }
  return ENDPOINTS.some((endpoint) => url.host === endpoint.host && url.pathname.replace(/\/+$/, "") === endpoint.pathname);
}

export function withoutRetiredAppServers<T>(servers: Record<string, T> | undefined): Record<string, T> {
  return Object.fromEntries(Object.entries(servers ?? {}).filter(([name, server]) => !isRetiredAppServer(name, server)));
}

export function isRetiredAppPath(path: string): boolean {
  return /^\/api\/(?:postiz|x|composio)(?:\/|$)/.test(path)
    || /^\/api\/internal\/(?:x|research|connectors)(?:\/|$)/.test(path)
    || /^\/api\/connectors\/(?!tools(?:\/|$))/.test(path);
}
