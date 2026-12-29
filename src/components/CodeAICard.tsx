import { Monitor } from "lucide-react";
import { AppDisconnect, CapabilityLine, ConnectionBlock, ConnectionHeader, ConnectionList, ConnectionRow, ConnectionTips, ConnectionValue, HeroAction, RowAction, type WayAction } from "./DesktopConnections";
import { useConnectorPackage } from "./ConnectorPackage";
import { LocalConnectionDetail, LocalLayout } from "./LocalConnectionDetail";
import { ProductSources } from "./ProductSources";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { CodeAIStatus } from "../../shared/codeai";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";

const linked = (status: CodeAIStatus | null) => status?.connected === true || status?.standby === true && status.configured;

export function CodeAICard({ icon, onOpen, onConnection, refreshKey = 0, primary = false }: { icon: ReactNode; onOpen?(): void; onConnection?(connected: boolean): void; refreshKey?: number;
} & WayAction) {
  useActiveLocale();
  const [status, setStatus] = useState<CodeAIStatus | null>(null);
  const connector = useConnectorPackage();
  const multi = !!useContext(ProductSources);
  const view = useContext(LocalLayout);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const desktop = window.ogb?.platform === "win32" && !window.ogb.remoteClient?.active;
  const detailOpen = !onOpen;
  const active = useRef<AbortController | null>(null), pending = useRef(false), version = useRef(0);
  const report = useRef(onConnection); report.current = onConnection;
  useEffect(() => {
    const controller = new AbortController(); active.current = controller; pending.current = false; version.current++; setBusy(false); let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const generation = version.current;
      let interval = 30_000;
      try {
        if (!pending.current) {
          const next = await api<CodeAIStatus>("/api/codeai", { signal: controller.signal, background: true, timeoutMs: 20_000 });
          if (detailOpen && next.standby) interval = 5000;
          if (!controller.signal.aborted && generation === version.current) { setStatus(next); setFailed(false); report.current?.(linked(next)); }
        }
      } catch { if (!controller.signal.aborted && generation === version.current) { setFailed(true); report.current?.(false); } }
      finally { if (!controller.signal.aborted) timer = setTimeout(poll, interval); }
    };
    void poll(); return () => { controller.abort(); clearTimeout(timer); };
  }, [refreshKey, detailOpen]);
  const disconnect = linked(status) && !failed;
  async function change() {
    const controller = active.current; if (!controller || pending.current) return;
    pending.current = true; version.current++; setBusy(true);
    try {
      const launch = desktop && !disconnect;
      const next = await api<CodeAIStatus>(launch ? "/api/codeai/connect" : "/api/codeai", { method: disconnect ? "DELETE" : "POST", signal: controller.signal, timeoutMs: launch ? 52_000 : 20_000 });
      if (!controller.signal.aborted) { setStatus(next); setFailed(false); report.current?.(linked(next)); }
    } catch (error) {
      if (!controller.signal.aborted) {
        const problem = (error as { body?: { problem?: unknown } })?.body?.problem;
        if (typeof problem === "string" && ["offline", "auth", "changed", "protocol", "conflict"].includes(problem)) {
          setFailed(false);
          setStatus(previous => ({ supported: previous?.supported ?? true, configured: previous?.configured ?? false, connected: false, problem: problem as CodeAIStatus["problem"] })); report.current?.(false);
        } else setFailed(true);
      }
    }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  if (onOpen) return <AppCatalogRow attention={status?.configured && !linked(status)} id="codeai-desktop" name="CodeAI" icon={icon} connected={linked(status)} actionLabel={t("connectors.action.connect")} onOpen={onOpen} />;
  const label = busy ? (disconnect ? "codeai.disconnecting" : "codeai.connecting")
    : disconnect ? "connectors.disconnect" : failed || status?.configured || status?.problem ? "connectors.action.reconnect" : "connectors.action.connect";
  const detail = busy ? label : failed ? "codeai.error" : !status ? "desktopApps.checking"
    : !status.supported ? "nativeOffice.windowsOnly" : status.standby ? desktop ? "codeai.standby" : "codeai.standbyRemote"
    : status.problem ? `codeai.problem.${status.problem}` as const
    : status.connected ? "codeai.connected" : desktop ? "codeai.autoConnect" : "codeai.openApp";
  const capabilities = status?.windowCapabilities;
  const linkedWindow = status?.windowLinked && capabilities;
  const full = linkedWindow && capabilities.open && capabilities.sync;
  const partial = linkedWindow && (capabilities.open || capabilities.sync);
  const actionLabel = t(label);
  const actionDisabled = busy || (status ? !status.supported : !failed);
  const runAction = () => disconnect ? setConfirm(true) : connector.connect(change, status?.configured);
  const block = <ConnectionBlock kind="codeai" id="codeai-desktop" icon={Monitor} title={t("hub.sourceDesktop")} sub="CodeAI Desktop" connector
    tone={busy || !status && !failed ? "progress" : disconnect ? status?.standby ? "neutral" : "ready" : failed || status?.problem ? "attention" : "neutral"}
    label={t(busy ? label : failed ? "desktopDetail.attention" : !status ? "common.checking" : status.standby ? "appDetails.standby" : disconnect ? "apps.connected" : "apps.detail.disconnected")}
    actions={multi ? <RowAction primary={primary && !disconnect} quiet={disconnect} disabled={actionDisabled} aria-label={actionLabel}
      data-app-connect={!disconnect || undefined} onClick={runAction}>{actionLabel}</RowAction> : undefined}>
    <ConnectionValue label={t("appDetails.service")} data-codeai-service="">
      <span role={!busy && (failed || status?.problem && !status.standby) ? "alert" : "status"} aria-live="polite">{t(detail)}</span>
    </ConnectionValue>
    {desktop && !busy && !failed && status?.connected && <ConnectionRow title={t("appDetails.window")}
      tone={full ? "ready" : "neutral"} label={t(full ? "appDetails.available" : partial ? "appDetails.partial" : status.windowLinked && !capabilities ? "appDetails.unknown" : "appDetails.unavailable")}>
      <p data-codeai-window className="connection-lead">
        {!status.windowLinked ? t("codeai.serviceOnly") : !capabilities ? t("codeai.windowChecking") : capabilities.open
          ? t(capabilities.sync ? "codeai.windowLinked" : "codeai.windowOpenOnly")
          : t(capabilities.sync ? "codeai.windowSyncOnly" : "codeai.windowUnsupported")}
      </p>
    </ConnectionRow>}
  </ConnectionBlock>;
  if (view || multi) return <>{view ? <LocalConnectionDetail view={view} icon={icon} connected={disconnect}
    attention={failed || !!status?.problem && !status.standby} pending={busy} actionLabel={actionLabel} actionDisabled={actionDisabled} runAction={runAction}
    sessions={{ connected: disconnect }} tasks={{ connected: disconnect, label: status?.standby && !failed ? t("appDetails.standby") : undefined,
      attention: failed || !!status?.problem && !status.standby, description: t("codeai.description") }}
    tips={<AppDetailSection kind="tips"><ConnectionTips items={codeAiTips()} /></AppDetailSection>}>{block}</LocalConnectionDetail> : block}
    {confirm && disconnect && <AppDisconnect name="CodeAI" body={t("appDetails.codeaiDisconnect")} disabled={busy}
    onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void change(); }} />}</>;
  return <div data-app-tile="codeai-desktop" className="flex min-w-0 flex-col gap-5">
    <ConnectionHeader icon={icon} name="CodeAI" action={<HeroAction quiet={disconnect} disabled={actionDisabled} aria-label={actionLabel}
      data-app-connect={!disconnect || undefined} onClick={runAction}>{actionLabel}</HeroAction>} />
    <AppDetailSection kind="capabilities"><CapabilityLine title={t("appDetails.sessions")} line={t("codeai.description")} /></AppDetailSection>
    <AppDetailSection kind="status"><ConnectionList>{block}</ConnectionList></AppDetailSection>
    <AppDetailSection kind="tips"><ConnectionTips items={codeAiTips()} /></AppDetailSection>
    {confirm && disconnect && <AppDisconnect name="CodeAI" body={t("appDetails.codeaiDisconnect")} disabled={busy}
      onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void change(); }} />}
  </div>;
}

export function codeAiTips() {
  return [t("codeai.usage"), t("codeai.limit"), t("codeai.offlineHistory"), t("codeai.creation")];
}
