import { isConnectorId, type ConnectorId } from "../../shared/connector-packages.ts";
import { HOSTED_MCP_ENDPOINTS, hostedMcpEndpoint } from "../../shared/hosted-mcp.ts";
import { nativeOfficeApp } from "../../shared/native-office.ts";

const running = new Map<ConnectorId, number>();

export function connectorInUse(id: ConnectorId) {
  return running.has(id);
}

export function trackConnectorWork<T>(source: string, work: Promise<T>): Promise<T> {
  const id = source === "cursor" ? "grok" : source;
  if (!isConnectorId(id)) return work;
  running.set(id, (running.get(id) ?? 0) + 1);
  return work.finally(() => {
    const remaining = running.get(id)! - 1;
    if (remaining) running.set(id, remaining);
    else running.delete(id);
  });
}

export function mcpConnectorSource(name: string, server?: { url?: string; command?: string; args?: unknown }) {
  if (server?.url) {
    const endpoint = hostedMcpEndpoint(server.url.split("?")[0]);
    return Object.entries(HOSTED_MCP_ENDPOINTS).find(([, url]) => url === endpoint)?.[0] ?? name;
  }
  if (name === "workbuddy" || name === "codeai") return name + "-desktop";
  return (server && nativeOfficeApp(server)) ?? name;
}
