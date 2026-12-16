import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { loginPageCheck } from "../shared/logins.ts";

function privateAddress(address: string): boolean {
  return isIP(address) === 4 ? /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/u.test(address)
    : isIP(address) === 6 && /^f[cd][0-9a-f]{2}:/iu.test(address);
}

/** Only explicitly saved intranet hosts qualify for HTTP. This check grants no access to a sibling host. */
export async function loginPagePolicy(href: string, resolve = async (host: string) =>
  (await lookup(host, { all: true })).map(row => row.address)) {
  const page = loginPageCheck(href);
  if (page.ok || page.reason !== "insecure" || !page.pageHost) return page;
  const url = new URL(href);
  if (url.username || url.password) return page;
  const host = page.pageHost.replace(/^\[|\]$/gu, "");
  const addresses = isIP(host) ? [host] : await resolve(host).catch(() => []);
  if (!addresses.length || !addresses.every(privateAddress)) return page;
  return { ok: true as const, pageHost: page.pageHost, intranetOrigin: url.origin };
}
