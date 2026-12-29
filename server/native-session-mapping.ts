import { z } from "zod";
import { isPublicConnectorId } from "../shared/connector-packages.ts";
import { adapterDeclaration } from "./connector-packages/adapter.ts";
import { activeConnector, type ActiveConnector } from "./connector-packages/runtime.ts";
import { localConnectorAllows } from "./desktop-apps/connector.ts";
export { mappedSessionTitle } from "./native-session-title.ts";

const schema = z.strictObject({
  title: z.array(z.string().regex(/^(?:name|(?:(?:custom|display|session|thread|chat)_?)?title)$/i)).min(1).max(12),
});

export function sessionMapping(code: string) {
  const value = adapterDeclaration(code, "sessionMapping");
  if (value === undefined) return;
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error("Invalid session mapping");
  return Object.freeze(parsed.data.title);
}

const cache = new WeakMap<ActiveConnector, readonly string[] | undefined>();

export function nativeSessionTitleFields(application: string) {
  const id = application === "cursor" ? "grok" : application;
  if (!isPublicConnectorId(id)) return;
  if (!localConnectorAllows(id, "session")) throw new Error("Connection unavailable");
  const active = activeConnector(id);
  if (!active?.adapter) return;
  if (!cache.has(active)) cache.set(active, sessionMapping(active.adapter));
  return cache.get(active);
}
