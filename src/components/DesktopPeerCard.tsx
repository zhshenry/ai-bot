import { useEffect, useRef, useState, type ReactNode } from "react";
import { desktopPeerName, type DesktopPeerId, type DesktopPeerStatus } from "../../shared/desktop-peer";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { randomUuid } from "@/lib/random-uuid";
import { useActiveLocale } from "@/lib/use-active-locale";
import { DesktopConnectionScope, connectionSummary, type ConnectionScope } from "./DesktopConnectionScope";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { AppDisconnect, ConnectionList, ConnectionRow, CapabilityLine, ConnectionHeader, ConnectionTips, DisconnectDialog, PeerConnections } from "./DesktopConnections";
import type { WorkBuddyStatus } from "../../shared/workbuddy";
import { openExternalLink } from "@/lib/app-links";
import { ConnectorStatus, useConnectorPackage } from "./ConnectorPackage";

const CAPSULE = "inline-block max-w-full rounded-full px-2.5 py-[3px] text-[12px] font-medium leading-[18px]";
const TONE_CLASS = {
  neutral: "bg-ink/[0.06] text-ink",
  progress: "bg-accent/15 text-accent-text",
  ready: "bg-success/15 text-success",
  attention: "bg-warning/15 text-warning",
  danger: "bg-danger/15 text-danger",
} as const;
type ConnectionTone = keyof typeof TONE_CLASS;

function connectionTone(failed: boolean, status: DesktopPeerStatus | null): ConnectionTone {
  if (failed) return "danger";
  if (!status) return "progress";
  if (!status.supported || status.problem || status.state === "unavailable") return "attention";
  if (status.state === "connecting") return "progress";
  if (status.state === "ready" || status.onDemand) return "ready";
  return "neutral";
}

export function DesktopPeerCard({ id, icon, onOpen, cliConnected, onConnection, refreshKey = 0 }: { id: DesktopPeerId; icon: ReactNode; onOpen?(): void; cliConnected?: boolean; onConnection?(connected: boolean): void; refreshKey?: number }) {
  useActiveLocale();
  const [status, setStatus] = useState<DesktopPeerStatus | null>(null);
  const connector = useConnectorPackage();
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const report = useRef(onConnection); report.current = onConnection;
  const active = useRef<AbortController | null>(null), connecting = useRef<string | undefined>(undefined), pending = useRef(false), generation = useRef(0);
  const [scope, setScope] = useState<ConnectionScope>("all");
  const [disconnectTarget, setDisconnectTarget] = useState<"all" | "checkin" | "desktop" | null>(null);
  const ownedLogin = useRef<string | undefined>(undefined);
  const endpoint = `/api/desktop-peers/${id}`, detail = !onOpen;
  useEffect(() => {
    const controller = new AbortController(); active.current = controller; generation.current++; let timer: ReturnType<typeof setTimeout>;
    setScope("all"); setDisconnectTarget(null); setStatus(null); setFailed(false); setBusy(false); pending.current = false;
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
  async function change(forceDisconnect = false, onDemand = false, all = false) {
    const controller = active.current; if (!controller || pending.current) return;
    pending.current = true; generation.current++; setBusy(true); setFailed(false);
    const requestId = randomUuid(), cancel = !forceDisconnect && status?.state === "connecting", disconnect = forceDisconnect || !onDemand && status?.connected === true;
    if (!cancel && !disconnect) connecting.current = requestId;
    try {
      if (all && status?.checkin?.configured) await api(endpoint + "/checkin", { method: "DELETE", signal: controller.signal });
      const value = await api<DesktopPeerStatus>(endpoint, { method: cancel || disconnect ? "DELETE" : "POST", body: JSON.stringify(cancel ? { id: status.requestId } : disconnect ? {} : { id: requestId, ...(onDemand ? { onDemand } : {}) }), signal: controller.signal });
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
  const tone = connectionTone(failed, status);
  const signin = status?.checkin, signinWaiting = signin?.login?.state === "waiting";
  const detected = status?.installed ?? !!status?.version, choice = detected ? scope : "checkin";
  const desktop = !!(status?.onDemand || status?.connected), configured = status?.configured || signin?.configured;
  const connectingNow = status?.state === "connecting";
  const disconnectAll = !officeAce && !!configured && !signinWaiting && !connectingNow;
  const removeAll = () => status?.desktopConfigured || desktop || status?.configured && !signin?.configured ? change(true, false, true) : changeSignin(true);
  const primary = () => {
    if (officeAce && status?.connected && !connectingNow) return setDisconnectTarget("desktop");
    if (officeAce || connectingNow) return change();
    if (signinWaiting) return changeSignin();
    if (disconnectAll) return setDisconnectTarget("all");
    return choice === "desktop" ? change(false, true) : changeSignin(false, choice === "all");
  };
  if (onOpen) return <AppCatalogRow attention={!!configured && !connectingNow && !signinWaiting && !!(status?.problem || signin?.problem)} partial={!officeAce && !connectingNow && !signinWaiting && desktop !== !!signin?.connected} id={id} name={name} icon={icon} connected={cliConnected || desktop || signin?.connected === true} statusLabel={cliConnected && !desktop && !signin?.connected ? "CLI" : status?.state === "connecting" || signinWaiting ? t("desktopPeer.connecting") : officeAce ? undefined : connectionSummary(!!signin?.connected, desktop, desktop)} onOpen={onOpen} />;
  const loginLink = signinWaiting && signin?.login?.url && <button type="button" className="mt-2 text-accent-text underline" onClick={() => void openExternalLink(signin.login!.url!).catch(() => setFailed(true))}>{t("workbuddy.openLogin")}</button>;
  return <div data-app-tile={id} className="flex min-w-0 flex-col gap-5">
    <ConnectionHeader name={name} icon={icon} disconnect={officeAce ? !!status?.connected && !connectingNow : disconnectAll}
      disabled={busy || !status?.supported} onClick={() => connectingNow || signinWaiting || disconnectAll || officeAce && status?.connected ? void primary() : connector.connect(primary, !!configured)}
      label={t(connectingNow || signinWaiting ? "desktopPeer.cancel" : officeAce && status?.connected ? "connectors.disconnect" : disconnectAll ? "desktopScope.disconnect" : "connectors.action.connect")} />
    <AppDetailSection kind="capabilities"><CapabilityLine line={t(officeAce ? "officeAce.sessions" : "desktopPeer.sessions")} />{!officeAce && <CapabilityLine line={t("desktopPeer.checkin")} />}</AppDetailSection>
    <AppDetailSection kind="status">
    {!officeAce && status?.supported && !failed && !configured && !signinWaiting && !connectingNow && <DesktopConnectionScope value={choice} select={setScope} detected={detected} disabled={busy || !status?.supported} />}
    {!officeAce && status?.supported ? <>
      {failed && <p role="alert" className="text-danger">{t("desktopPeer.error")}</p>}
      <PeerConnections id={qoder ? "qoder-cn-desktop" : "trae-cn-desktop"} protocol={qoder ? "0.6.9" : "3.4.25 / 3.4.33"} status={status} busy={busy} loginLink={loginLink} onCheckin={() => signinWaiting ? void changeSignin() : connector.connect(() => void changeSignin(), !!configured)}
        onDesktop={onDemand => connectingNow ? void change() : connector.connect(() => void change(false, onDemand), !!configured)} onDisconnect={setDisconnectTarget} />
    </> : <>
      {officeAce && status?.supported && !failed && !status.problem ? <ConnectionList connector>
        <ConnectionRow title={t("desktopPeer.signin.desktop")} caption={status.account}
          tone={status.connected ? "ready" : connectingNow ? "progress" : "neutral"} label={t(`desktopPeer.state.${status.state}`)}>
          {status.account && <p>{t("desktopPeer.account", { account: status.account, version: status.version ?? "" })}</p>}
          <p>{t("desktopPeer.version", { version: "1.11.0" })}</p>
        </ConnectionRow>
      </ConnectionList> : <div role={failed || status?.problem ? "alert" : "status"} aria-live="polite">
      <span data-connection-tone={tone} className={`${CAPSULE} ${TONE_CLASS[tone]}`}>{failed ? t("desktopPeer.error") : !status ? t("desktopApps.checking") : !status.supported ? t("nativeOffice.windowsOnly") : status.problem ? t(`desktopPeer.problem.${status.problem}`, { version: status.version ?? "" }) : t(`desktopPeer.state.${status.state}`)}</span>
      {status?.account && <p className="mt-2 break-all text-[13px] leading-5 text-ink-secondary">{t("desktopPeer.account", { account: status.account, version: status.version ?? "" })}</p>}
      <ConnectorStatus standalone />
    </div>}
    {officeAce && (status?.desktopConfigured ?? (status?.configured && !signin?.configured)) && !status?.connected && status?.state !== "connecting" && <button type="button" className="ui-button ui-button-sm self-start rounded-full" disabled={busy} onClick={() => setDisconnectTarget("desktop")}>{t("connectors.disconnect")}</button>}
    </>}
    </AppDetailSection>
    <AppDetailSection kind="tips"><ConnectionTips key={id} items={officeAce ? [t("officeAce.launch"), t("officeAce.tips")] : qoder
      ? [t("qoder.tips.daily"), t("qoder.tips.chat"), t("desktopDetail.tips.eligibility"), t("qoder.tips.launch"), t("desktopPeer.permission")]
      : [t("trae.tips.daily"), t("trae.tips.chat"), t("desktopDetail.tips.eligibility"), t("desktopPeer.signin.usage"), t("desktopPeer.launch"), t("desktopPeer.permission")]} /></AppDetailSection>
    {officeAce && disconnectTarget && <AppDisconnect name={name} disabled={busy || !status?.supported || connectingNow || !(configured || desktop)}
      onCancel={() => setDisconnectTarget(null)} onConfirm={() => { setDisconnectTarget(null); void change(true); }} />}
    {!officeAce && disconnectTarget && <DisconnectDialog name={name} target={disconnectTarget} disabled={busy || !status?.supported || signinWaiting || connectingNow || !configured}
      onCancel={() => setDisconnectTarget(null)} onConfirm={() => {
        setDisconnectTarget(null);
        if (disconnectTarget === "all") void removeAll();
        else if (disconnectTarget === "checkin") void changeSignin(true);
        else void change(true);
      }} />}
  </div>;
}
