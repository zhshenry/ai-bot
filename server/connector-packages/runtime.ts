import type { PublicConnectorId } from "../../shared/connector-packages.ts";
import type { Declaration } from "./format.ts";

export interface ActiveConnector {
  instance: string;
  tools: readonly string[];
  config: Declaration;
  adapter?: string;
}

// Undefined keeps the original implementation. A managed but unavailable connector must remain paused.
const active = new Map<PublicConnectorId, ActiveConnector | null>();
export function activeConnector(id: PublicConnectorId) {
  return active.get(id);
}

export function switchConnector(id: PublicConnectorId, next: ActiveConnector | null | undefined) {
  if (next === undefined) active.delete(id);
  else active.set(id, next);
}

export function connectorAllows(id: PublicConnectorId, capability: string) {
  const current = activeConnector(id);
  return current === undefined || !!current?.tools.includes(capability);
}
