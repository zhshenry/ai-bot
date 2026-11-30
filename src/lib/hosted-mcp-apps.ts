import type { LucideIcon } from "lucide-react";

import type { LocaleKey } from "@/locales";
import { HOSTED_MCP_ENDPOINTS, hostedMcpEndpoint } from "../../shared/hosted-mcp";
import { isRetiredAppServer } from "../../shared/retired-connected-apps";

export interface HostedMcpApp {
  /** The card's id (`data-app-tile`) and the name the server is added under (then `-2`, `-3`…): a valid server name. */
  readonly id: string;
  /** The service's own name, never translated. */
  readonly label: string;
  /** Its official hosted MCP endpoint. A server is this app only at exactly this address, over streamable HTTP. */
  readonly url: string;
  /** A service with no browser sign-in takes a key the person pastes, sent as `Authorization: Bearer`; `url` is where
   * they make one. Without it the card signs in with browser OAuth. */
  readonly key?: { readonly url: string };
  /** Its licensed logo, or a neutral lucide glyph when the service publishes none we may ship. */
  readonly icon: { readonly image: string } | { readonly glyph: LucideIcon };
  readonly description: LocaleKey;
  /** What signing in grants, and who owns the service's own approvals. Shown on the card and on the server's row. */
  readonly notice: LocaleKey;
  /** Search words besides the label and the description. */
  readonly keywords: string;
}

/** The hosted MCP apps with a one-click card in Plugins. Adding one is adding a row: its card, Connect, Disconnect and
 * Bot access, its row in the MCP list, search, the Connected filter and the count all derive from this table. */
export const HOSTED_MCP_APPS: readonly HostedApp[] = [
  {
    id: "mcd",
    label: "麦当劳 McDonald's",
    url: HOSTED_MCP_ENDPOINTS.mcd,
    key: { url: "https://open.mcd.cn/mcp" },
    icon: { image: "/app-logos/mcdonalds.png" },
    description: "mcd.description",
    notice: "mcd.notice",
    keywords: "麦当劳 麦乐送 麦麦省 mcd mcdonalds mcdonald's food delivery pickup coupons points 外卖 自取 优惠券 积分",
  },
  {
    id: "luckin",
    label: "瑞幸咖啡 luckin coffee",
    url: HOSTED_MCP_ENDPOINTS.luckin,
    key: { url: "https://open.lkcoffee.com/mcp" },
    icon: { image: "/app-logos/luckin.ico" },
    description: "luckin.description",
    notice: "luckin.notice",
    keywords: "瑞幸 咖啡 luckin coffee latte pickup order 拿铁 自取 取餐码",
  },
];

/** A row of the table, with its own literal id. */
export type HostedApp = Omit<HostedMcpApp, "key"> | (Omit<HostedMcpApp, "key"> & { readonly key: { readonly url: string } });
export type HostedMcpAppId = HostedApp["id"];

export type HostedConnections = Readonly<Record<HostedMcpAppId, boolean>>;

interface ServerAddress { type?: string; url?: string }

/** The hosted app this server is, by exact address: type "http", https, the app's origin, its path with or without a
 * trailing slash, no query, hash or userinfo. A look-alike host or a URL carrying a key is never branded. */
export function hostedMcpApp(server: ServerAddress): HostedApp | undefined {
  if (server.type !== "http" || !server.url) return undefined;
  const endpoint = hostedMcpEndpoint(server.url);
  return HOSTED_MCP_APPS.find((app) => app.url === endpoint);
}

/** `whop`, then `whop-2`, `whop-3`…: never an existing server's name. */
export function hostedServerName(app: HostedMcpApp, servers: ReadonlyArray<{ name: string }>): string {
  const names = new Set(servers.map((server) => server.name));
  let name: string = app.id;
  for (let suffix = 2; names.has(name); suffix++) name = `${app.id}-${suffix}`;
  return name;
}

export const HOSTED_KEY_HEADER = "Authorization";

/** The one rule for "connected", shared by the cards, the Connected filter and the count: the server is on and signed
 * in, or for a key app, on and holding its key. */
export function hostedConnections(
  servers: ReadonlyArray<ServerAddress & { enabled: boolean; auth?: "signed-in" | "needs-sign-in"; headerKeys?: readonly string[] }>,
): HostedConnections {
  const holdsKey = (server: (typeof servers)[number]) => server.headerKeys?.some((name) => name.toLowerCase() === HOSTED_KEY_HEADER.toLowerCase()) === true;
  return Object.fromEntries(HOSTED_MCP_APPS.map((app) => [
    app.id,
    servers.some((server) => hostedMcpApp(server) === app && server.enabled && ("key" in app ? holdsKey(server) : server.auth === "signed-in")),
  ])) as HostedConnections;
}

/** A server of the person's own: a hosted app's, and Postiz's, show as their own cards instead. */
export function ownMcpServer(server: ServerAddress & { name: string }): boolean {
  return !isRetiredAppServer(server.name, server) && !hostedMcpApp(server);
}

/** The one rule for "connected" for such a server: on, and signed in if it takes a sign-in. */
export function mcpServerConnected(server: { enabled: boolean; auth?: "signed-in" | "needs-sign-in" }): boolean {
  return server.enabled && server.auth !== "needs-sign-in";
}
