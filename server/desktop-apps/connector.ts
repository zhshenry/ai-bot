import { isPublicConnectorId } from "../../shared/connector-packages.ts";
import { activeConnector, connectorAllows } from "../connector-packages/runtime.ts";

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

export function localConnectorGuard(instanceId: string, operation: Operation) {
  const id = instanceId === "cursor" ? "grok" : instanceId;
  if (!isPublicConnectorId(id)) return () => false;
  const active = activeConnector(id);
  return () => localConnectorAllows(id, operation) && activeConnector(id) === active;
}
