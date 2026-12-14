import { useEffect, useRef, useState, type ReactNode } from "react";
import { desktopPeerName, type DesktopPeerId, type DesktopPeerStatus } from "../../shared/desktop-peer";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { randomUuid } from "@/lib/random-uuid";
import { useActiveLocale } from "@/lib/use-active-locale";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { AppBotAccess } from "./AppBotAccess";
import type { McpServerListing } from "./mcp-draft";

export function DesktopPeerCard({ id, icon, onOpen, onConnection, refreshKey = 0 }: { id: DesktopPeerId; icon: ReactNode; onOpen?(): void; onConnection?(connected: boolean): void; refreshKey?: number }) {
  useActiveLocale();
  const [status, setStatus] = useState<DesktopPeerStatus | null>(null), [servers, setServers] = useState<McpServerListing[]>([]);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const report = useRef(onConnection); report.current = onConnection;
  const active = useRef<AbortController | null>(null), connecting = useRef<string | undefined>(undefined), pending = useRef(false), generation = useRef(0);
  const endpoint = `/api/desktop-peers/${id}`, detail = !onOpen;
  useEffect(() => {
    const controller = new AbortController(); active.current = controller; generation.current++; let timer: ReturnType<typeof setTimeout>;
    setStatus(null); setServers([]); setFailed(false); setBusy(false); pending.current = false;
    const poll = async () => {
      const version = generation.current;
      try {
        if (!pending.current) {
          const value = await api<DesktopPeerStatus>(endpoint, { signal: controller.signal, background: true });
          if (!controller.signal.aborted && version === generation.current) { setStatus(value); setFailed(false); report.current?.(value.connected); connecting.current = value.requestId; }
        }
      } catch { if (!controller.signal.aborted && version === generation.current) setFailed(true); }
      finally { if (!controller.signal.aborted) timer = setTimeout(poll, 2000); }
    };
    void poll();
    return () => {
      controller.abort(); clearTimeout(timer);
      const requestId = connecting.current; connecting.current = undefined;
      if (requestId) void api(endpoint, { method: "DELETE", body: JSON.stringify({ id: requestId }), background: true }).catch(() => {});
    };
  }, [endpoint, detail, refreshKey]);
  useEffect(() => {
    if (!detail || !status?.configured) return;
    const controller = new AbortController();
    void api<{ servers: McpServerListing[] }>("/api/mcp/servers", { signal: controller.signal, background: true }).then(value => { if (!controller.signal.aborted) setServers(value.servers); }).catch(() => {});
    return () => controller.abort();
  }, [detail, status?.configured, status?.connected]);
  async function change(forceDisconnect = false) {
    const controller = active.current; if (!controller || pending.current) return;
    pending.current = true; generation.current++; setBusy(true); setFailed(false);
    const requestId = randomUuid(), cancel = !forceDisconnect && status?.state === "connecting", disconnect = forceDisconnect || status?.connected === true;
    if (!cancel && !disconnect) connecting.current = requestId;
    try {
      const value = await api<DesktopPeerStatus>(endpoint, { method: cancel || disconnect ? "DELETE" : "POST", body: JSON.stringify(cancel ? { id: status.requestId } : disconnect ? {} : { id: requestId }), signal: controller.signal });
      if (!controller.signal.aborted) { setStatus(value); connecting.current = value.requestId; report.current?.(value.connected); }
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  const name = desktopPeerName(id), server = servers.find(value => value.name === id);
  if (onOpen) return <AppCatalogRow id={id} name={name} icon={icon} connected={status?.connected === true} statusLabel={status?.state === "connecting" ? t("desktopPeer.connecting") : undefined} onOpen={onOpen} />;
  return <div data-app-tile={id} className="flex min-w-0 flex-col gap-5">
    <div className="flex items-center gap-4">{icon}<h3 className="min-w-0 flex-1 break-words text-[20px] font-semibold leading-7 text-ink">{name}</h3>
      <button type="button" data-app-action className="ui-button ui-button-sm shrink-0 rounded-full" disabled={busy || !status?.supported} onClick={() => void change()}>{t(status?.state === "connecting" ? "desktopPeer.cancel" : status?.connected ? "connectors.disconnect" : "connectors.action.connect")}</button>
    </div>
    <AppDetailSection kind="capabilities"><p>{t("desktopPeer.sessions")}</p><p>{t("desktopPeer.checkin")}</p></AppDetailSection>
    <AppDetailSection kind="status"><div role={failed || status?.problem ? "alert" : "status"} aria-live="polite" className="text-[13px] leading-5 text-ink-secondary">
      {failed ? t("desktopPeer.error") : !status ? t("desktopApps.checking") : !status.supported ? t("nativeOffice.windowsOnly") : t(`desktopPeer.state.${status.state}`)}
      {status?.account && <p className="mt-2 break-all">{t("desktopPeer.account", { account: status.account, version: status.version ?? "" })}</p>}
    </div>
    {status?.configured && !status.connected && status.state !== "connecting" && <button type="button" className="ui-button ui-button-sm self-start rounded-full" disabled={busy} onClick={() => void change(true)}>{t("connectors.disconnect")}</button>}</AppDetailSection>
    <AppDetailSection kind="tips"><ul className="list-disc space-y-2 ps-4"><li>{t("desktopPeer.launch")}</li><li>{t("desktopPeer.project")}</li><li>{t("desktopPeer.permission")}</li><li>{t("desktopPeer.schedule")}</li><li>{t("desktopPeer.version", { version: id === "qoder-cn-desktop" ? "0.6.9" : "3.4.25" })}</li></ul></AppDetailSection>
    {server && <AppBotAccess app={name} access={{ kind: "mcp", server, servers }} disabled={busy || !status?.connected} />}
  </div>;
}
