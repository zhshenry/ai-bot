import { hostedMcpQueryKey } from "../shared/hosted-mcp.ts";
import type { RemoteMcpSpec } from "./contracts.ts";

export function hostedMcpTransport(target: RemoteMcpSpec): RemoteMcpSpec {
  if (target.type !== "http" || !hostedMcpQueryKey(target.url)) return target;
  const entry = Object.entries(target.headers).find(([name]) => name.toLowerCase() === "authorization");
  const key = entry?.[1].match(/^Bearer\s+(.+)$/i)?.[1];
  if (!entry || !key) return target;
  const url = new URL(target.url);
  url.searchParams.set("key", key);
  const headers = Object.fromEntries(Object.entries(target.headers).filter(([name]) => name.toLowerCase() !== "authorization"));
  return { ...target, url: url.href, headers };
}

export function isRideTransaction(name: string): boolean {
  return ["confirm_order", "cancel_order", "taxi_create_order", "taxi_cancel_order"].includes(name.split("__").at(-1) ?? name);
}
