import type { ReactNode } from "react";
import { Globe, Terminal } from "lucide-react";
import { t } from "@/lib/i18n";
import type { HostedApp } from "@/lib/hosted-mcp-apps";
import { AppDetailSection } from "./AppDetailSection";
import { CapabilityLine, ConnectionBlock, ConnectionList, ConnectionTips } from "./DesktopConnections";
import { isRemoteMcpListing, type McpServerListing } from "./mcp-draft";

export function McpAppDetails({ page, app, server, connected, label, attention, pending, restriction, children }: {
  page: boolean; app?: HostedApp; server?: McpServerListing; connected: boolean; label: string;
  attention: boolean; pending: boolean; restriction?: string; children: ReactNode;
}) {
  if (!page) return <div className="ps-[52px]">{children}</div>;
  const local = server && !isRemoteMcpListing(server);
  const endpoint = server ? local ? [server.command, ...server.args].join(" ") : server.url : app?.url;
  const capability = !app ? "MCP" : t(app.category === "developer-tools" ? "appDetails.review" : `apps.filter.${app.category}`);
  const tips = app ? t(app.notice).split(/(?<=。)|(?<=\.)\s+/u) : [t("apps.detail.mcpTips")];
  return <>
    <AppDetailSection kind="capabilities">
      <CapabilityLine title={capability} line={t(app?.description ?? "apps.detail.mcpCapabilities")} />
    </AppDetailSection>
    <AppDetailSection kind="status">
      <ConnectionList>
        <ConnectionBlock kind="mcp" icon={local ? Terminal : Globe} title={t(local ? "mcpDetail.local" : "mcpDetail.remote")} connector
          label={label} tone={pending ? "progress" : attention ? "attention" : connected ? "ready" : "neutral"} notice={restriction}>
          {app && server && <p className="connection-value-body">{t("mcp.field.name")} · <bdi>{server.name}</bdi></p>}
          <p className="connection-value-body break-all">{endpoint}</p>
        </ConnectionBlock>
      </ConnectionList>
      {children}
    </AppDetailSection>
    <AppDetailSection kind="tips"><ConnectionTips items={tips} /></AppDetailSection>
  </>;
}
