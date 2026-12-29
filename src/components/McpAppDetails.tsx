import type { ReactNode } from "react";
import { Globe, Terminal } from "lucide-react";
import { t } from "@/lib/i18n";
import type { HostedApp } from "@/lib/hosted-mcp-apps";
import { AppDetailSection } from "./AppDetailSection";
import { ConnectionBlock, ConnectionList, ConnectionTips } from "./DesktopConnections";
import { ServiceConnectionDetail } from "./ServiceConnectionDetail";
import { isRemoteMcpListing, type McpServerListing } from "./mcp-draft";

export function mcpEndpoint(server: McpServerListing) {
  if (!isRemoteMcpListing(server)) return server.command;
  try {
    const { origin, pathname } = new URL(server.url);
    return origin + pathname;
  } catch { return t("connectionDetail.unknown"); }
}

export function McpAppDetails({ page, app, server, connected, label, attention, pending, restriction, children, icon, action, refresh }: {
  icon: ReactNode; action: ReactNode; refresh(): void;
  page: boolean; app?: HostedApp; server?: McpServerListing; connected: boolean; label: string;
  attention: boolean; pending: boolean; restriction?: string; children: ReactNode;
}) {
  if (!page) return <div className="ps-[52px]">{children}</div>;
  const local = server && !isRemoteMcpListing(server);
  const endpoint = server ? mcpEndpoint(server) : app?.url;
  const capability = !app ? "MCP" : t(app.category === "developer-tools" ? "appDetails.review" : `apps.filter.${app.category}`);
  const tips = app ? t(app.notice).split(/(?<=。)|(?<=\.)\s+/u) : [t("apps.detail.mcpTips")];
  return <ServiceConnectionDetail id={app?.id ?? server!.name} name={app?.label ?? server!.name}
    kind={local ? "local" : "mcp"} icon={icon} action={action} connected={connected} label={label}
    attention={attention} pending={pending} refresh={refresh} capability={capability}
    description={t(app?.description ?? "apps.detail.mcpCapabilities")}
    tips={<AppDetailSection kind="tips"><ConnectionTips items={tips} /></AppDetailSection>}>
      <ConnectionList>
        <ConnectionBlock kind="mcp" icon={local ? Terminal : Globe} title={t(local ? "mcpDetail.local" : "mcpDetail.remote")} connector
          label={label} tone={pending ? "progress" : attention ? "attention" : connected ? "ready" : "neutral"} notice={restriction}>
          {app && server && <p className="connection-value-body">{t("mcp.field.name")} · <bdi>{server.name}</bdi></p>}
          <p className="connection-value-body break-all">{endpoint}</p>
        </ConnectionBlock>
      </ConnectionList>
      {children}
  </ServiceConnectionDetail>;
}
