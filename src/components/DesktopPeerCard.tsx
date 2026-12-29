import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Monitor } from "lucide-react";
import { desktopPeerName, type DesktopPeerId, type DesktopPeerStatus } from "../../shared/desktop-peer";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { randomUuid } from "@/lib/random-uuid";
import { useActiveLocale } from "@/lib/use-active-locale";
import { connectionSummary } from "./DesktopConnectionScope";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { AppDisconnect, CapabilityLine, ConnectionBlock, ConnectionHeader, ConnectionList, ConnectionTips, ConnectionValue, DisconnectDialog, HeroAction, PeerConnections, RowAction, type WayAction } from "./DesktopConnections";
import type { WorkBuddyStatus } from "../../shared/workbuddy";
import type { ReportDesktopActivity } from "@/lib/local-ai-apps";
import { openExternalLink } from "@/lib/app-links";
import { useConnectorPackage } from "./ConnectorPackage";
import { LocalConnectionDetail, LocalLayout } from "./LocalConnectionDetail";
import { ProductSources } from "./ProductSources";

export function DesktopPeerCard({ id, icon, onOpen, cliConnected, onConnection, onActivity, refreshKey = 0, primary = false }: {
  id: DesktopPeerId; icon: ReactNode; onOpen?(): void; cliConnected?: boolean; onConnection?(connected: boolean): void; onActivity?: ReportDesktopActivity; refreshKey?: number;
} & WayAction) {
  useActiveLocale();
  const [status, setStatus] = useState<DesktopPeerStatus | null>(null);
  const connector = useConnectorPackage();
  const multi = !!useContext(ProductSources);
  const view = useContext(LocalLayout);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const report = useRef(onConnection); report.current = onConnection;
  const active = useRef<AbortController | null>(null), connecting = useRef<string | undefined>(undefined), pending = useRef(false), generation = useRef(0);
  const [disconnectTarget, setDisconnectTarget] = useState<"all" | "checkin" | "desktop" | null>(null);
  const ownedLogin = useRef<string | undefined>(undefined);
  const endpoint = `/api/desktop-peers/${id}`, detail = !onOpen;
  useEffect(() => {
    const controller = new AbortController(); active.current = controller; generation.current++; let timer: ReturnType<typeof setTimeout>;
    setDisconnectTarget(null); setStatus(null); setFailed(false); setBusy(false); pending.current = false;
    const poll = async () => {
      const version = generation.current;
      try {
        if (!pending.current) {
          const value = await api<DesktopPeerStatus>(endpoint, { signal: controller.signal, background: true, timeoutMs: 25_000 });
          if (!controller.signal.aborted && version === generation.current) { setStatus(value); setFailed(false); report.current?.(value.connected || !!value.onDemand || value.checkin?.connected === true); if (value.requestId !== connecting.current) connecting.current = undefined; if (value.checkin?.login?.id !== ownedLogin.current) ownedLogin.current = undefined; }
        }
      } catch { if (!controller.signal.aborted && version === generation.current) setFailed(true); }
      finally { if (!controller.signal.aborted) timer = setTimeout(poll, 2000); }
    };
    void poll();
    return () => {
      controller.abort(); clearTimeout(timer);
      const requestId = connecting.current; connecting.current = undefined;
      if (requestId) void api(endpoint, { method: "DELETE", body: JSON.stringify({ id: requestId }), background: true }).catch(() => {});
      if (ownedLogin.current) void api(`${endpoint}/checkin/login`, { method: "DELETE", body: JSON.stringify({ id: ownedLogin.current }), background: true }).catch(() => {});
      ownedLogin.current = undefined;
    };
  }, [endpoint, detail, refreshKey]);
  async function change({ forceDisconnect = false, onDemand = false, all = false, wake }: {
    forceDisconnect?: boolean; onDemand?: boolean; all?: boolean; wake?: boolean;
  } = {}) {
    const controller = active.current; if (!controller || pending.current) return;
    pending.current = true; generation.current++; setBusy(true); setFailed(false);
    const requestId = randomUuid(), cancel = !forceDisconnect && status?.state === "connecting", disconnect = forceDisconnect || !onDemand && status?.connected === true;
    if (wake === undefined && !cancel && !disconnect) connecting.current = requestId;
    try {
      if (all && status?.checkin?.configured) await api(endpoint + "/checkin", { method: "DELETE", signal: controller.signal });
      const value = await api<DesktopPeerStatus>(endpoint, wake !== undefined
        ? { method: "PATCH", body: JSON.stringify({ onDemand: wake }), signal: controller.signal }
        : { method: cancel || disconnect ? "DELETE" : "POST", body: JSON.stringify(cancel ? { id: status.requestId } : disconnect ? {} : { id: requestId, ...(onDemand ? { onDemand } : {}) }), signal: controller.signal });
      if (!controller.signal.aborted) { setStatus(value); if (value.requestId !== connecting.current) connecting.current = undefined; report.current?.(value.connected || !!value.onDemand || value.checkin?.connected === true); }
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  async function changeSignin(forceDisconnect = false, onDemand = false) {
    const controller = active.current; if (!controller || pending.current) return;
    const signin = status?.checkin, waiting = !forceDisconnect && signin?.login?.state === "waiting", disconnect = forceDisconnect || signin?.connected === true, id = waiting ? signin!.login!.id : randomUuid();
    pending.current = true; generation.current++; setBusy(true); setFailed(false);
    if (!waiting && !disconnect) ownedLogin.current = id;
    try {
      const value = await api<WorkBuddyStatus>(`${endpoint}/checkin${disconnect ? "" : "/login"}`, { method: waiting || disconnect ? "DELETE" : "POST", body: JSON.stringify({ id, ...(onDemand ? { onDemand } : {}) }), signal: controller.signal, timeoutMs: 25_000 });
      if (controller.signal.aborted) return;
      setStatus(previous => previous ? { ...previous, configured: !!previous.desktopConfigured || !!previous.onDemand || !disconnect && value.configured, checkin: disconnect ? undefined : value } : previous);
      report.current?.(value.connected || !!status?.onDemand || status?.connected === true);
      if (value.login?.url && !waiting && !disconnect) await openExternalLink(value.login.url);
      if (value.login?.id !== ownedLogin.current) ownedLogin.current = undefined;
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  const officeAce = id === "officeace-desktop";
  const qoder = id === "qoder-cn-desktop";
  const name = officeAce ? t("officeAce.name") : desktopPeerName(id);
  const signin = status?.checkin, signinWaiting = signin?.login?.state === "waiting";
  const detected = status?.installed ?? !!status?.version;
  const desktop = !!(status?.onDemand || status?.connected), configured = status?.configured || signin?.configured;
  useEffect(() => { if (status) onActivity?.(id, desktop, signin); }, [id, status, desktop, signin, onActivity]);
  const connectingNow = status?.state === "connecting";
  const disconnectAll = !officeAce && !!configured && !signinWaiting && !connectingNow;
  const removeAll = () => status?.desktopConfigured || desktop || status?.configured && !signin?.configured ? change({ forceDisconnect: true, all: true }) : changeSignin(true);
  const problem = !!(status?.problem || signin?.problem);
  const peerConnected = desktop || !!signin?.connected;
  const peerPartial = desktop !== !!signin?.connected;
  const peerPill = failed ? ["danger", "desktopPeer.error"] as const : !status ? ["progress", "common.checking"] as const
    : !status.supported || problem ? ["attention", "desktopDetail.attention"] as const : connectingNow || signinWaiting ? ["progress", "desktopPeer.connecting"] as const
    : peerPartial ? ["progress", "hub.partial"] as const : peerConnected ? ["ready", "apps.connected"] as const : ["neutral", "apps.detail.disconnected"] as const;
  const main = () => {
    if (officeAce && status?.connected && !connectingNow) return setDisconnectTarget("desktop");
    if (officeAce || connectingNow) return change();
    if (signinWaiting) return changeSignin();
    if (disconnectAll) return setDisconnectTarget("all");
    return changeSignin(false, !!detected);
  };
  if (onOpen) return <AppCatalogRow attention={!!configured && !connectingNow && !signinWaiting && !!(status?.problem || signin?.problem)} partial={!officeAce && !connectingNow && !signinWaiting && desktop !== !!signin?.connected} id={id} name={name} icon={icon} connected={cliConnected || desktop || signin?.connected === true} statusLabel={cliConnected && !desktop && !signin?.connected ? "CLI" : status?.state === "connecting" || signinWaiting ? t("desktopPeer.connecting") : officeAce ? undefined : connectionSummary(!!signin?.connected, desktop, desktop)} onOpen={onOpen} />;
  const loginLink = signinWaiting && signin?.login?.url && <button type="button" className="text-accent-text underline" onClick={() => void openExternalLink(signin.login!.url!).catch(() => setFailed(true))}>{t("workbuddy.openLogin")}</button>;
  const actionLabel = t(connectingNow || signinWaiting ? "desktopPeer.cancel" : officeAce && status?.connected ? "connectors.disconnect" : disconnectAll ? "desktopScope.disconnect" : "connectors.action.connect");
  const actionDisabled = busy || !status?.supported;
  const runAction = () => connectingNow || signinWaiting || disconnectAll || officeAce && status?.connected ? void main() : connector.connect(main, !!configured);
  const wayName = officeAce ? "OfficeAce Desktop" : `${name} Desktop`;
  const officeBlock = <ConnectionBlock kind="officeace" id={id} icon={Monitor} title={t("hub.sourceDesktop")} sub={wayName} connector
    tone={failed || status?.problem ? "attention" : status?.connected ? "ready" : connectingNow ? "progress" : "neutral"}
    label={t(failed ? "desktopPeer.error" : !status ? "common.checking" : !status.supported ? "nativeOffice.windowsOnly" : status?.problem ? "desktopDetail.attention" : connectingNow ? "desktopPeer.connecting" : status?.connected ? "apps.connected" : "apps.detail.disconnected")}
    actions={multi ? <RowAction primary={primary && !configured && !connectingNow} quiet={!!configured && !connectingNow} disabled={actionDisabled} aria-label={actionLabel} onClick={runAction}>{actionLabel}</RowAction> : undefined}>
    {status?.supported ? <>
      <ConnectionValue label={t("appDetails.account")} mono={!!status.account} sub={status.version ? `v${status.version}` : undefined}>{status.account ?? t("nativeCli.unset")}</ConnectionValue>
      {(status.configured || status.connected) && <label className="flex min-h-10 items-center gap-2 pe-3 ps-[var(--connection-inset)] text-[13px]">
        <input type="checkbox" data-office-wake className="shrink-0 accent-accent" checked={!!status.onDemand} disabled={busy || connectingNow || !!status.problem && !status.onDemand && status.problem !== "offline"}
          onChange={event => void change({ wake: event.target.checked })} />
        {t("officeAce.wake")}
      </label>}
    </> : <p role="status" className="connection-value-body">{t(status ? "nativeOffice.windowsOnly" : "desktopApps.checking")}</p>}
  </ConnectionBlock>;
  const peerBlock = <ConnectionBlock kind="desktop-peer" id={id} icon={Monitor} title={t("hub.sourceDesktop")} sub={wayName} connector
    tone={peerPill[0]} label={t(peerPill[1])}
    actions={multi ? <RowAction primary={primary && !configured && !connectingNow && !signinWaiting} quiet={!!configured && !connectingNow && !signinWaiting} disabled={actionDisabled}
      aria-label={actionLabel} onClick={runAction}>{actionLabel}</RowAction> : undefined}
    notice={failed ? <p role="alert" className="text-danger">{t("desktopPeer.error")}</p> : undefined}>
    {status?.supported ? <PeerConnections id={qoder ? "qoder-cn-desktop" : "trae-cn-desktop"} protocol={qoder ? "0.6.9" : "3.4.25 / 3.4.33"} status={status} busy={busy} loginLink={loginLink} onCheckin={() => signinWaiting ? void changeSignin() : connector.connect(() => void changeSignin(), !!configured)}
      onDesktop={onDemand => connectingNow ? void change() : connector.connect(() => void change({ onDemand }), !!configured)} onDisconnect={setDisconnectTarget} />
      : <p role="status" className="connection-value-body">{t(status ? "nativeOffice.windowsOnly" : "desktopApps.checking")}</p>}
  </ConnectionBlock>;
  const block = officeAce ? officeBlock : peerBlock;
  const dialogs = <>
    {officeAce && disconnectTarget && <AppDisconnect name={name} disabled={busy || !status?.supported || connectingNow || !(configured || desktop)}
      onCancel={() => setDisconnectTarget(null)} onConfirm={() => { setDisconnectTarget(null); void change({ forceDisconnect: true }); }} />}
    {!officeAce && disconnectTarget && <DisconnectDialog name={name} target={disconnectTarget} disabled={busy || !status?.supported || signinWaiting || connectingNow || !configured}
      onCancel={() => setDisconnectTarget(null)} onConfirm={() => {
        setDisconnectTarget(null);
        if (disconnectTarget === "all") void removeAll();
        else if (disconnectTarget === "checkin") void changeSignin(true);
        else void change({ forceDisconnect: true });
      }} />}
  </>;
  if (view) return <>
    <LocalConnectionDetail view={view} icon={icon} connected={peerConnected} attention={failed || problem} partial={!officeAce && peerPartial}
      pending={busy} actionLabel={actionLabel} actionDisabled={actionDisabled} runAction={runAction}
      sessions={{ connected: desktop, attention: !!status?.problem }}
      tasks={{ connected: desktop, attention: failed || !!status?.problem,
        label: status?.onDemand && !status.connected && !problem && !failed ? t("desktopDetail.authorized") : undefined,
        description: t(officeAce ? "officeAce.sessions" : "desktopPeer.sessions") }}
      checkin={officeAce ? undefined : { connected: !!signin?.connected, attention: !!signin?.problem }}
      tips={<AppDetailSection kind="tips"><ConnectionTips items={desktopPeerTips(id)} /></AppDetailSection>}>{block}</LocalConnectionDetail>
    {dialogs}
  </>;
  if (multi) return <>{block}{dialogs}</>;
  return <div data-app-tile={id} className="flex min-w-0 flex-col gap-5">
    <ConnectionHeader name={name} icon={icon} action={<HeroAction quiet={!!configured && !connectingNow && !signinWaiting} disabled={actionDisabled} aria-label={actionLabel}
      connect={!configured && !connectingNow && !signinWaiting || undefined} onClick={runAction}>{actionLabel}</HeroAction>} />
    <AppDetailSection kind="capabilities"><DesktopPeerCapabilities id={id} /></AppDetailSection>
    <AppDetailSection kind="status"><ConnectionList>{block}</ConnectionList></AppDetailSection>
    <AppDetailSection kind="tips"><ConnectionTips items={desktopPeerTips(id)} /></AppDetailSection>
    {dialogs}
  </div>;
}

export function DesktopPeerCapabilities({ id }: { id: DesktopPeerId }) {
  const officeAce = id === "officeace-desktop";
  return <>
    <CapabilityLine line={t(officeAce ? "officeAce.sessions" : "desktopPeer.sessions")} />
    {!officeAce && <CapabilityLine line={t("desktopPeer.checkin")} />}
  </>;
}

export function desktopPeerTips(id: DesktopPeerId) {
  const officeAce = id === "officeace-desktop", qoder = id === "qoder-cn-desktop";
  return officeAce ? [t("officeAce.launch"), t("officeAce.tips")] : qoder
    ? [t("qoder.tips.daily"), t("qoder.tips.chat"), t("desktopDetail.tips.eligibility"), t("qoder.tips.launch"), t("desktopPeer.permission")]
    : [t("trae.tips.daily"), t("trae.tips.chat"), t("desktopDetail.tips.eligibility"), t("desktopPeer.signin.usage"), t("desktopPeer.launch"), t("desktopPeer.permission")];
}
