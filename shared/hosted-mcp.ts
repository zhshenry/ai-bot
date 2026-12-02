import { GMAIL_MCP_URL } from "./gmail-mcp.ts";

export const HOSTED_MCP_ENDPOINTS = {
  gmail: GMAIL_MCP_URL,
  github: "https://api.githubcopilot.com/mcp/",
  mcd: "https://mcp.mcd.cn",
  luckin: "https://gwmcp.lkcoffee.com/order/user/mcp",
  amap: "https://mcp.amap.com/mcp",
  "amap-ride": "https://mcp.amap.com/rest/amap_car/dev/mcp",
  didi: "https://mcp.didichuxing.com/mcp-servers",
} as const;

export function hostedMcpEndpoint(value: string): string | undefined {
  let address: URL;
  try { address = new URL(value); } catch { return undefined; }
  if (address.search || address.hash || address.username || address.password) return undefined;
  return Object.values(HOSTED_MCP_ENDPOINTS).find((endpoint) => {
    const own = new URL(endpoint);
    return address.origin === own.origin && address.pathname.replace(/\/$/, "") === own.pathname.replace(/\/$/, "");
  });
}

export function hostedMcpQueryKey(value: string): boolean {
  const endpoint = hostedMcpEndpoint(value);
  return endpoint !== undefined && [HOSTED_MCP_ENDPOINTS.amap, HOSTED_MCP_ENDPOINTS["amap-ride"], HOSTED_MCP_ENDPOINTS.didi].some((url) => url === endpoint);
}
