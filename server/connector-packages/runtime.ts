import type { ConnectorId } from "../../shared/connector-packages.ts";
import type { Declaration } from "./format.ts";

export interface ActiveConnector {
  version?: string;
  checkinEpoch?: string;
  instance: string;
  tools: readonly string[];
  config: Declaration;
  adapter?: string;
  stateFile?: string;
  sha256?: string;
}

// Undefined keeps the original implementation. A managed but unavailable connector must remain paused.
const active = new Map<ConnectorId, ActiveConnector | null>();
export function activeConnector(id: ConnectorId) {
  return active.get(id);
}

const listeners = new Map<ConnectorId, Set<() => void>>();

export function onConnectorChange(id: ConnectorId, fn: () => void) {
  const set = listeners.get(id) ?? new Set<() => void>();
  listeners.set(id, set);
  set.add(fn);
  return () => { set.delete(fn); };
}

export function switchConnector(id: ConnectorId, next: ActiveConnector | null | undefined) {
  if (active.get(id) === next) return;
  if (next === undefined) active.delete(id);
  else active.set(id, next);
  listeners.get(id)?.forEach(fn => fn());
}

export function connectorAllows(id: ConnectorId, capability: string) {
  const current = activeConnector(id);
  return current === undefined || !!current?.tools.includes(capability);
}
