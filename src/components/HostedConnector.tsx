import { useState, type ReactNode } from "react";
import type { HostedApp, HostedConnections, HostedMcpAppId } from "@/lib/hosted-mcp-apps";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import type { McpServerListing } from "./mcp-draft";
import { ConfirmDialog } from "./ConfirmDialog";

export interface HostedCardsProps {
  /** Whether this app's card shows now (search, filter, category view). A hidden card stays mounted. */
  shown(id: HostedMcpAppId): boolean;
  onConnections(connected: HostedConnections): void;
  /** Every server listed, for the Connected count. */
  onServers?(servers: McpServerListing[]): void;
  onPackages?(sources: { public: boolean; enterprise: boolean; discovery?: boolean }): void;
  onOpen?(app: HostedApp): void;
  onOpenServer?(server: McpServerListing): void;
  page?: boolean;
  renderCatalog?(cards: { app: HostedApp; element: ReactNode }[], ownServers: ReactNode[], error: ReactNode): ReactNode;
  /** Set in the Connected view: which of the person's own switched-on servers show as tiles beside the apps. */
  ownServers?: { shown(server: McpServerListing): boolean; manage(): void };
}

export function HostedConnector({ app, server, saved, disabled }: {
  app: HostedApp; server: McpServerListing; saved(servers: McpServerListing[]): void; disabled: boolean;
}) {
  const [selected, setSelected] = useState<McpServerListing>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (server.bot || server.managedBy || server.connectorId || !server.enabled || !server.connectorRevision) return null;
  async function bind() {
    if (busy || disabled || selected !== server) return;
    setBusy(true);
    setError(false);
    try {
      const result = await api<{ servers: McpServerListing[] }>("/api/mcp/servers/" + encodeURIComponent(server.name) + "/connector",
        { method: "POST", body: JSON.stringify({ connectorId: app.id, connectorRevision: server.connectorRevision }) });
      saved(result.servers);
    } catch { setError(true); }
    finally { setBusy(false); setSelected(undefined); }
  }
  return <div className="space-y-1">
    <button type="button" disabled={busy || disabled} className="text-start text-[13px] text-accent-text hover:underline" onClick={() => setSelected(server)}>
      {t("package.link")}
    </button>
    {error && <p role="alert" className="text-[12px] text-danger">{t("package.linkFailed")}</p>}
    <ConfirmDialog open={selected === server} layer="z-[70]" tone="neutral" title={t("package.linkTitle", { name: app.label })}
      body={t("package.linkBody", { server: server.name })} pending={busy} confirmDisabled={disabled} confirmLabel={t("package.linkConfirm")}
      onCancel={() => { if (!busy) setSelected(undefined); }} onConfirm={() => void bind()} />
  </div>;
}
