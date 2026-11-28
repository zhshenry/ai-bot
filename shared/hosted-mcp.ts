export const HOSTED_MCP_ENDPOINTS = {
  mcd: "https://mcp.mcd.cn",
  luckin: "https://gwmcp.lkcoffee.com/order/user/mcp",
} as const;

export function hostedMcpEndpoint(value: string): string | undefined {
  let address: URL;
  try { address = new URL(value); } catch { return undefined; }
  if (address.search || address.hash || address.username || address.password) return undefined;
  return Object.values(HOSTED_MCP_ENDPOINTS).find((endpoint) => {
    const own = new URL(endpoint);
    return address.origin === own.origin && (address.pathname === own.pathname || address.pathname === `${own.pathname}/`);
  });
}
