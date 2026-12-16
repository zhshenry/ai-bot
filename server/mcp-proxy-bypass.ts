import { BlockList, isIP } from "node:net";

function isLoopback(host: string): boolean {
  return host === "localhost" || host.endsWith(".localhost") || host === "::1" || /^127\.\d+\.\d+\.\d+$/.test(host);
}

/** NO_PROXY by curl's rules: names match themselves and subdomains, IP literals match same-family CIDR entries, `*` matches all, and a port must match. */
export function bypassesProxy(target: URL, noProxy: string): boolean {
  const host = target.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isLoopback(host)) return true;
  const port = target.port || (target.protocol === "https:" ? "443" : "80");
  for (const raw of noProxy.split(/[\s,]+/)) {
    const entry = raw.trim().toLowerCase();
    if (!entry) continue;
    if (entry === "*") return true;
    const cidr = /^([^/%]+)\/(\d+)$/.exec(entry);
    if (cidr) {
      const family = isIP(cidr[1]);
      const prefix = Number(cidr[2]);
      if (family && isIP(host) === family && prefix <= (family === 4 ? 32 : 128)) {
        const type = family === 4 ? "ipv4" : "ipv6";
        const subnet = new BlockList();
        subnet.addSubnet(cidr[1], prefix, type);
        if (subnet.check(host, type)) return true;
      }
      continue;
    }
    const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(entry);
    const hostPort = !bracketed && entry.split(":").length === 2 ? entry.split(":") : undefined;
    const name = (bracketed?.[1] ?? hostPort?.[0] ?? entry).replace(/^\*?\./, "");
    const entryPort = bracketed?.[2] ?? hostPort?.[1];
    if (entryPort && entryPort !== port) continue;
    if (name && (host === name || host.endsWith(`.${name}`))) return true;
  }
  return false;
}
