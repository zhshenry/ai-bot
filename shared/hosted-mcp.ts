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

export type HostedMcpId = keyof typeof HOSTED_MCP_ENDPOINTS;

export function managedHostedMcpId(server: { type?: unknown; url?: unknown; connectorId?: unknown; connectorTools?: unknown; brokeredConnectorId?: unknown }): HostedMcpId | undefined {
  if (typeof server.url !== "string") return;
  const ids = Object.keys(HOSTED_MCP_ENDPOINTS) as HostedMcpId[];
  if (server.connectorId !== undefined) {
    if (server.type !== undefined && server.type !== "http" || server.connectorTools !== undefined || server.brokeredConnectorId !== undefined) return;
    const url = server.url.trim();
    return ids.find(id => id === server.connectorId && HOSTED_MCP_ENDPOINTS[id] === url);
  }
  if (server.type !== "http" || !Array.isArray(server.connectorTools)) return;
  if (server.brokeredConnectorId !== undefined) {
    if (!/^http:\/\/127\.0\.0\.1:\d+\/b\/[\w-]+\/mcp-[\w-]+$/.test(server.url)) return;
    return ids.find(id => id === server.brokeredConnectorId);
  }
  return ids.find(id => HOSTED_MCP_ENDPOINTS[id] === server.url);
}

const verifiedReads: Record<HostedMcpId, readonly string[]> = {
  amap: ["maps_geo", "maps_regeocode", "maps_ip_location", "maps_weather", "maps_text_search", "maps_around_search", "maps_search_detail",
    "maps_distance", "maps_direction_walking", "maps_direction_driving", "maps_direction_bicycling", "maps_direction_transit_integrated"],
  "amap-ride": ["get_taxi_service", "query_orders"],
  didi: ["taxi_estimate", "taxi_query_order", "taxi_get_driver_location"],
  gmail: ["get_profile", "get_message", "list_messages", "search_messages", "list_labels", "get_thread", "list_threads"],
  github: ["get_me", "search_repositories", "list_my_repositories", "list_issues", "list_pull_requests", "issue_read", "pull_request_read"],
  mcd: [],
  luckin: [],
};

export function hostedToolAllowed(id: HostedMcpId, tools: readonly string[], name: string): boolean {
  if (id === "github") {
    if (name === "list_my_repositories") return tools.includes("get_me") && tools.includes("search_repositories");
    if (name === "get_me" || name === "search_repositories") return tools.includes(name);
  }
  return tools.includes("read") && (verifiedReads[id].includes(name) || id !== "amap" && tools.includes("write"));
}

export function hostedReadTools(id: HostedMcpId, tools: readonly string[]): string[] {
  return verifiedReads[id].filter(name => hostedToolAllowed(id, tools, name));
}

export function hostedTransaction(id: HostedMcpId | undefined, name: string): boolean {
  return !!id && ["amap-ride", "didi", "mcd", "luckin"].includes(id) && !verifiedReads[id].includes(name);
}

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
