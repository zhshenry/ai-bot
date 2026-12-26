import { BlockList, isIP } from "node:net";
import { lookup } from "node:dns";
import { enterpriseApplicationDomains } from "./source.ts";
import { packageOrigins, validateDynamicPackageOrigins, type DynamicPackage } from "./app-catalog.ts";
import type { PublicSource } from "./format.ts";
import { connectorTransport } from "./download.ts";

const privateAddresses = new BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["224.0.0.0", 3], ["::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
] as const) privateAddresses.addSubnet(ip, bits, isIP(ip) === 6 ? "ipv6" : "ipv4");

export function publicAddress(ip: string) {
  const family = isIP(ip);
  return family !== 0 && !privateAddresses.check(ip, family === 6 ? "ipv6" : "ipv4");
}

export function permittedOrigin(origin: string, kind: "enterprise" | "public", limit?: string, offline = false) {
  const u = URL.parse(origin);
  if (!u || !["https:", "http:"].includes(u.protocol) || u.origin !== origin) return false;
  const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  const exact = limit?.split(",").some(s => s.trim() === origin);
  if (limit !== undefined && !exact) return false;
  const matches = (root: string) => host === root || host.endsWith("." + root);
  const internal = enterpriseApplicationDomains.some(matches);
  if (kind === "enterprise") {
    if (isIP(host)) return !!exact;
    return internal || (offline && !!exact && matches("invalid"));
  }
  if (isIP(host)) return publicAddress(host);
  return host.includes(".") && !internal && !["localhost", "local", "internal", "home.arpa"].some(matches);
}

export function permittedPackage(pkg: DynamicPackage, source: PublicSource) {
  try {
    validateDynamicPackageOrigins(pkg);
    const kind = source.kind ?? "public";
    const limit = kind === "public" ? process.env.AI_BOT_PUBLIC_APP_ORIGINS : process.env.AI_BOT_ENTERPRISE_APP_ORIGINS;
    return packageOrigins(pkg).every(o => permittedOrigin(o, kind, limit, source.base.startsWith("file:") || !!URL.parse(source.base)?.hostname.endsWith(".invalid")));
  } catch {
    return false;
  }
}

let dispatcher: import("undici").Dispatcher1Wrapper | undefined;
export function publicAppTransport(url: string): typeof fetch {
  const transport = connectorTransport(url);
  if (transport !== fetch) return transport;
  return async (input, init) => {
    const { Agent, Dispatcher1Wrapper } = await import("undici");
    // Validate the addresses returned to the socket itself so lookup and connect cannot drift.
    dispatcher ??= new Dispatcher1Wrapper(new Agent({ connect: { lookup(host, options, callback) {
      lookup(host, { ...options, all: true }, (err, addresses) => {
        if (err || !addresses.length || addresses.some(a => !publicAddress(a.address)))
          return callback(err ?? Error("Non-public application endpoint"), "", 0);
        if (options.all) callback(null, addresses);
        else callback(null, addresses[0]!.address, addresses[0]!.family);
      });
    } } }));
    const request = { ...init, dispatcher };
    return fetch(input, request);
  };
}
