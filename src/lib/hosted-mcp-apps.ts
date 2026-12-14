import { nativeOfficeApp } from "../../shared/native-office";
import { isWorkBuddyServer } from "../../shared/workbuddy";
import { isCodeAIServer } from "../../shared/codeai";
import { isDesktopPeer, isDesktopPeerServer } from "../../shared/desktop-peer";
import type { LucideIcon } from "lucide-react";

import type { LocaleKey } from "@/locales";
import { HOSTED_MCP_ENDPOINTS, hostedMcpEndpoint } from "../../shared/hosted-mcp";
import { isRetiredAppServer } from "../../shared/retired-connected-apps";
import { GMAIL_MCP_SCOPES, GMAIL_MCP_SETUP } from "../../shared/gmail-mcp";

export interface HostedMcpApp {
  /** The card's id (`data-app-tile`) and the name the server is added under (then `-2`, `-3`…): a valid server name. */
  readonly id: string;
  readonly category: "food" | "travel" | "email" | "developer-tools";
  /** The service's own name, never translated. */
  readonly label: string;
  /** Its official hosted MCP endpoint. A server is this app only at exactly this address, over streamable HTTP. */
  readonly url: string;
  /** Where a person gets their key. The backend supplies the service's authentication; without a key this uses OAuth. */
  readonly key?: { readonly url: string; readonly hint?: LocaleKey };
  readonly oauth?: { readonly setup: string; readonly scopes: readonly string[] };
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
    id: "gmail",
    category: "email",
    label: "Gmail",
    url: HOSTED_MCP_ENDPOINTS.gmail,
    oauth: { setup: GMAIL_MCP_SETUP, scopes: GMAIL_MCP_SCOPES },
    icon: { image: "/app-logos/gmail.png" },
    description: "gmailMcp.description",
    notice: "gmailMcp.notice",
    keywords: "gmail google mail email 谷歌 邮件 邮箱 草稿 收信 发信 标签",
  },
  {
    id: "github",
    category: "developer-tools",
    label: "GitHub",
    url: HOSTED_MCP_ENDPOINTS.github,
    key: { url: "https://github.com/settings/personal-access-tokens/new", hint: "githubMcp.setupHint" },
    icon: { image: "/app-logos/github.png" },
    description: "githubMcp.description",
    notice: "githubMcp.notice",
    keywords: "github git code repository repositories issue issues pr pull request actions 开发 代码 仓库 工单 问题 评论 标签 拉取请求 合并请求",
  },
  {
    id: "mcd",
    category: "food",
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
    category: "food",
    label: "瑞幸咖啡 luckin coffee",
    url: HOSTED_MCP_ENDPOINTS.luckin,
    key: { url: "https://open.lkcoffee.com/mcp" },
    icon: { image: "/app-logos/luckin.ico" },
    description: "luckin.description",
    notice: "luckin.notice",
    keywords: "瑞幸 咖啡 luckin coffee latte pickup order 拿铁 自取 取餐码",
  },
  {
    id: "amap",
    category: "travel",
    label: "高德地图 Amap",
    url: HOSTED_MCP_ENDPOINTS.amap,
    key: { url: "https://console.amap.com/dev/key/app" },
    icon: { image: "/app-logos/amap.jpg" },
    description: "amap.description",
    notice: "amap.notice",
    keywords: "高德 地图 amap gaode maps 地点 周边 路线 导航 天气 出行",
  },
  {
    id: "amap-ride",
    category: "travel",
    label: "高德打车",
    url: HOSTED_MCP_ENDPOINTS["amap-ride"],
    key: { url: "https://console.amap.com/dev/key/app" },
    icon: { image: "/app-logos/amap.jpg" },
    description: "amapRide.description",
    notice: "amapRide.notice",
    keywords: "高德 打车 amap gaode taxi ride 出行 估价 叫车 订单",
  },
  {
    id: "didi",
    category: "travel",
    label: "滴滴出行 DiDi",
    url: HOSTED_MCP_ENDPOINTS.didi,
    key: { url: "https://mcp.didichuxing.com/" },
    icon: { image: "/app-logos/didi.jpg" },
    description: "didi.description",
    notice: "didi.notice",
    keywords: "滴滴 didi taxi ride 打车 出行 估价 路线 订单 司机",
  },
];

/** A row of the table, with its own literal id. */
export type HostedApp = Omit<HostedMcpApp, "key"> | (Omit<HostedMcpApp, "key"> & { readonly key: { readonly url: string; readonly hint?: LocaleKey } });
export type HostedMcpAppId = HostedApp["id"];

export type HostedConnections = Readonly<Record<HostedMcpAppId, boolean>>;

interface ServerAddress { type?: string; url?: string; command?: string; args?: string[] }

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
  return !isRetiredAppServer(server.name, server) && !hostedMcpApp(server) && !nativeOfficeApp(server) && !(["workbuddy", "workbuddy-desktop"].includes(server.name) && isWorkBuddyServer(server)) && !(server.name === "codeai" && isCodeAIServer(server)) && !(isDesktopPeer(server.name) && isDesktopPeerServer(server, server.name));
}

/** The one rule for "connected" for such a server: on, and signed in if it takes a sign-in. */
export function mcpServerConnected(server: { enabled: boolean; auth?: "signed-in" | "needs-sign-in" }): boolean {
  return server.enabled && server.auth !== "needs-sign-in";
}
