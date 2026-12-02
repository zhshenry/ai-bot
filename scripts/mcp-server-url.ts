import { allowedServerOrigin, EXAMPLE_ADDRESS } from "../electron/server-address.mjs";
/** A server's base URL: https anywhere, http only on loopback or a private network (LAN). */
export function validateBaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid AI Bot URL: '${url}'. Start it with http:// or https://, like ${EXAMPLE_ADDRESS}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("AI Bot URL must use http:// or https://");
  }
  if (parsed.username || parsed.password) {
    throw new Error("AI Bot URL must not contain credentials; use AI_BOT_TOKEN instead");
  }
  if ((parsed.pathname !== "/" && parsed.pathname !== "") || parsed.search || parsed.hash) {
    throw new Error("AI Bot URL must be an origin without a path, query, or fragment");
  }
  if (!allowedServerOrigin(parsed.origin)) {
    throw new Error(`${parsed.origin} is on the open internet and plain http isn't encrypted. Use the server's https:// address, or put HTTPS in front (cloudflared, Caddy).`);
  }
  return parsed.origin;
}
