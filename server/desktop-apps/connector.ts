import { isPublicConnectorId } from "../../shared/connector-packages.ts";
import { activeConnector, connectorAllows, onConnectorChange } from "../connector-packages/runtime.ts";

type Operation = "checkin" | "session" | "discover";

export function localConnectorAllows(instanceId: string, operation: Operation): boolean {
  const id = instanceId === "cursor" ? "grok" : instanceId;
  if (!isPublicConnectorId(id)) return false;
  const active = activeConnector(id);
  if (active === undefined) return true;
  return !!active && active.config.service === id && "source" in active.config
    && active.config.source === (id.endsWith("-desktop") ? "desktop" : "cli")
    && connectorAllows(id, operation);
}

const connections = new Map<string, symbol>();

const listeners = new Set<(instanceId: string) => void>();

export function onLocalConnectionChange(listener: (instanceId: string) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function invalidateLocalConnection(instanceId: string) {
  for (const listener of listeners) listener(instanceId);
  if (connections.has(instanceId)) connections.set(instanceId, Symbol());
}

export function localConnectorGuard(instanceId: string, operation: Operation) {
  const id = instanceId === "cursor" ? "grok" : instanceId;
  if (!isPublicConnectorId(id)) return () => false;
  if (!connections.has(instanceId)) {
    connections.set(instanceId, Symbol());
    onConnectorChange(id, () => invalidateLocalConnection(instanceId));
  }
  const connection = connections.get(instanceId);
  return () => connections.get(instanceId) === connection && localConnectorAllows(id, operation);
}
