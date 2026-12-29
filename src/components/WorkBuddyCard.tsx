import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Monitor, X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { CheckinRecovery } from "./CheckinRecovery";
import { ProductSources } from "./ProductSources";
import { ConfirmDialog } from "./ConfirmDialog";
import type { WorkBuddyStatus } from "../../shared/workbuddy";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { openExternalLink } from "@/lib/app-links";
import { useActiveLocale } from "@/lib/use-active-locale";
import { randomUuid } from "@/lib/random-uuid";
import { connectionSummary } from "./DesktopConnectionScope";
import { AppCatalogRow } from "./AppCatalogRow";
import type { ReportDesktopActivity } from "@/lib/local-ai-apps";
import { AppDetailSection } from "./AppDetailSection";
import { CapabilityLine, ConnectionBlock, ConnectionHeader, ConnectionList, ConnectionRow, ConnectionTips, DisconnectDialog, HeroAction, RowAction, type WayAction } from "./DesktopConnections";
import type { WorkBuddyLocalStatus } from "../../shared/workbuddy-local";
import { useConnectorPackage } from "./ConnectorPackage";
import { LocalConnectionDetail, LocalLayout } from "./LocalConnectionDetail";

type DesktopFeature = "checkin" | "history" | "control";

function DesktopManager({ close, choose, labels, configured }: {
  close(): void; choose(feature: DesktopFeature | "all"): void; labels: Record<DesktopFeature, string>; configured: boolean;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  useModalDialog(dialog, close);
  return createPortal(<div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
    onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <div role="dialog" data-look="dialog" aria-modal="true" tabIndex={-1} ref={dialog} aria-labelledby="workbuddy-manager"
      className="ui-modal max-h-[90dvh] w-full max-w-[420px] overflow-y-auto rounded-2xl border border-hairline bg-panel p-5 text-[13px] leading-5 text-ink shadow-2xl">
      <div className="flex items-center justify-between gap-2">
        <h3 id="workbuddy-manager" className="text-[16px] font-semibold">{t("hub.desktopManager")}</h3>
        <button type="button" aria-label={t("common.close")} className="rounded-full p-1.5 hover:bg-control" onClick={close}><X size={16} /></button>
      </div>
      <p className="mt-2 text-ink-secondary">{t("hub.desktopFeatures")}</p>
      <div className="mt-3 divide-y divide-hairline overflow-hidden rounded-xl border border-hairline">
        {(["checkin", "history", "control"] as const).map(kind => <button key={kind} data-manage-feature={kind} type="button"
          className="flex w-full items-center gap-2 px-3 py-3 text-start hover:bg-raised" onClick={() => choose(kind)}>
          <span className="flex-1 font-medium">{t(`desktopDetail.${kind}`)}</span>
          <span className="text-[12px] text-ink-secondary">{labels[kind]}</span><ChevronRight size={14} />
        </button>)}
      </div>
      {configured && <button type="button" className="mt-4 text-danger" onClick={() => choose("all")}>{t("hub.disconnectDesktop")}</button>}
    </div>
  </div>, document.body);
}

export function WorkBuddyCapabilities({ multi }: { multi: boolean }) {
  return <>
    <CapabilityLine line={t("desktopPeer.sessions")} />
    <CapabilityLine line={t("desktopPeer.checkin")} />
    {multi && <CapabilityLine title={t("appDetails.tasks")} line={t("nativeCli.details.capability.acp")} />}
  </>;
}

export function workBuddyTips() {
  return [t("workbuddy.tips.daily"), t("workbuddy.tips.chat"), t("workbuddy.tips.busy"), t("workbuddy.tips.restart")];
}

export function WorkBuddyCard({ icon, onOpen, onConnection, onActivity, refreshKey = 0, primary = false }: {
  icon: ReactNode; onOpen?(): void; onConnection?(connected: boolean): void; onActivity?: ReportDesktopActivity; refreshKey?: number;
} & WayAction) {
  useActiveLocale();
  const [status, setStatus] = useState<WorkBuddyStatus | null>(null);
  const connector = useConnectorPackage();
  const multi = !!useContext(ProductSources);
  const view = useContext(LocalLayout);
  const [manage, setManage] = useState(false);
  const [authorize, setAuthorize] = useState<"now" | "auto">();
  const [local, setLocal] = useState<WorkBuddyLocalStatus | null>(null);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const active = useRef<AbortController | null>(null), ownedLogin = useRef<string | null>(null), pending = useRef(false), version = useRef(0);
  const [target, setTarget] = useState<"all" | "checkin" | "history" | "control" | null>(null);
  const [accountMismatch, setAccountMismatch] = useState(false);
  const afterLogin = useRef<string | null>(null);
  const ownedControl = useRef<string | null>(null);
  const report = useRef(onConnection); report.current = onConnection;
  const detail = !onOpen;
  useEffect(() => {
    const controller = new AbortController(); active.current = controller; pending.current = false; version.current++; setBusy(false); let timer: ReturnType<typeof setTimeout>;
    setTarget(null);
    const poll = async () => {
      const generation = version.current;
      try {
        if (!pending.current) {
          const [next, desktop] = await Promise.all([
            api<WorkBuddyStatus>("/api/workbuddy", { signal: controller.signal, background: true, timeoutMs: 25_000 }),
            api<WorkBuddyLocalStatus>("/api/workbuddy/desktop", { signal: controller.signal, background: true }),
          ]);
          if (!controller.signal.aborted && generation === version.current) {
            setStatus(next); setLocal(desktop); setFailed(false); report.current?.(next.connected || desktop.connected);
            if (ownedLogin.current && next.login?.id !== ownedLogin.current) {
              const enable = afterLogin.current === ownedLogin.current && next.connected && !next.login && !desktop.configured;
              ownedLogin.current = null; afterLogin.current = null;
              if (enable && next.account?.id) await changeLocal(true, next.account.id);
              else if (enable) setAccountMismatch(true);
            }
            if (!desktop.control?.starting) ownedControl.current = null;
          }
        }
      } catch { if (!controller.signal.aborted) { setFailed(true); report.current?.(false); } }
      finally { if (!controller.signal.aborted) timer = setTimeout(poll, detail ? 3000 : 30_000); }
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); if (ownedLogin.current) void api("/api/workbuddy/login", { method: "DELETE", body: JSON.stringify({ id: ownedLogin.current }), timeoutMs: 5000 }).catch(() => {}); ownedLogin.current = null; if (ownedControl.current) void api("/api/workbuddy/desktop/control", { method: "DELETE", body: JSON.stringify({ id: ownedControl.current }), timeoutMs: 5000 }).catch(() => {}); ownedControl.current = null; };
  }, [detail, refreshKey]);
  async function change(action: "connect" | "cancel" | "disconnect" | "check", includeDesktop = false) {
    const controller = active.current; if (!controller || pending.current) return;
    setAccountMismatch(false);
    const id = action === "connect" ? randomUuid() : status?.login?.id;
    if (action === "connect") { ownedLogin.current = id!; afterLogin.current = includeDesktop ? id! : null; }
    pending.current = true; version.current++; setBusy(true); setFailed(false);
    try {
      if (action === "disconnect" && includeDesktop && local?.configured) {
        const desktop = await api<WorkBuddyLocalStatus>("/api/workbuddy/desktop", { method: "DELETE", signal: controller.signal });
        if (controller.signal.aborted) return;
        setLocal(desktop); report.current?.(status?.connected === true);
        if (!status?.configured) return;
      }
      const login = action === "connect" || action === "cancel";
      const next = await api<WorkBuddyStatus>(`/api/workbuddy${login ? "/login" : action === "check" ? "/check" : ""}`, { method: action === "connect" || action === "check" ? "POST" : "DELETE", ...(login ? { body: JSON.stringify({ id }) } : {}), signal: controller.signal, timeoutMs: 25_000 });
      if (controller.signal.aborted) return;
      setStatus(next); report.current?.(next.connected || !includeDesktop && local?.connected === true);
      if (action !== "connect") ownedLogin.current = null;
      if (next.login?.url && action === "connect") await openExternalLink(next.login.url);
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  async function changeLocal(onDemand = false, expectedAccount?: string) {
    const controller = active.current; if (!controller || pending.current) return;
    pending.current = true; version.current++; setBusy(true); setAccountMismatch(false);
    try {
      const next = await api<WorkBuddyLocalStatus>("/api/workbuddy/desktop", { method: !onDemand && local?.configured ? "DELETE" : "POST", body: JSON.stringify(onDemand ? { onDemand, expectedAccount } : {}), signal: controller.signal });
      if (controller.signal.aborted) return;
      setLocal(next); report.current?.(next.connected || status?.connected === true);
    } catch (error) { if (!controller.signal.aborted) { const problem = (error as { body?: { problem?: WorkBuddyLocalStatus["problem"] } })?.body?.problem; if (expectedAccount && problem === "changed") { setAccountMismatch(true); return; } setLocal(previous => ({ supported: previous?.supported ?? true, configured: previous?.configured ?? false, connected: false, problem: problem ?? "history" })); report.current?.(!!expectedAccount || status?.connected === true); } }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  async function changeControl(revoke = false) {
    const controller = active.current; if (!controller || pending.current) return;
    const connecting = !revoke && !local?.control?.connected && !local?.control?.starting;
    const id = connecting ? randomUuid() : revoke ? undefined : local?.control?.requestId;
    if (connecting) ownedControl.current = id!;
    pending.current = true; version.current++; setBusy(true);
    try {
      if (connecting && !local?.connected) await api("/api/workbuddy/desktop", { method: "POST", body: JSON.stringify({}), signal: controller.signal });
      const next = await api<WorkBuddyLocalStatus>("/api/workbuddy/desktop/control", { method: connecting ? "POST" : "DELETE", body: JSON.stringify(id ? { id } : {}), signal: controller.signal });
      if (controller.signal.aborted) return;
      setLocal(next); if (!next.control?.starting) ownedControl.current = null;
      report.current?.(next.connected || status?.connected === true);
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  const detected = local?.installed === true;
  const configured = status?.configured || local?.configured;
  const control = local?.control;
  const problem = local?.onDemand && control?.problem === "offline" ? undefined : control?.problem;
  const summary = connectionSummary(!!status?.connected, !!local?.connected, !!(control?.connected || local?.onDemand));
  const partial = !!summary && !(status?.connected && local?.connected && (control?.connected || local?.onDemand));
  const attention = !!configured && !!(status?.problem || local?.problem || problem);
  useEffect(() => { if (status && local) onActivity?.("workbuddy-desktop", local.connected, status); }, [local, status, onActivity]);
  if (onOpen) return <AppCatalogRow attention={attention} partial={partial} id="workbuddy-desktop" name="WorkBuddy" icon={icon} connected={status?.connected === true || local?.connected === true} statusLabel={summary || undefined} actionLabel={t("connectors.action.connect")} onOpen={onOpen} />;
  const waiting = status?.login?.state === "waiting";
  const primaryAction = () => {
    if (waiting) return change("cancel");
    if (configured || multi) return setManage(true);
    return detected ? change("connect", true) : change("connect");
  };
  const canDisconnect = target === "history" ? local?.configured : target === "control" ? control?.connected || local?.onDemand : target === "checkin" ? status?.configured : configured;
  const labels = {
    checkin: t(waiting ? "desktopPeer.connecting" : status?.problem ? "desktopDetail.attention" : status?.connected ? "apps.connected" : "desktopPeer.state.disconnected"),
    history: t(local?.problem ? "desktopDetail.attention" : local?.connected ? "apps.connected" : "desktopPeer.state.disconnected"),
    control: t(control?.starting ? "desktopPeer.connecting" : problem ? "desktopDetail.attention" : control?.connected ? "apps.connected" : local?.onDemand ? "desktopDetail.authorized" : "desktopPeer.state.disconnected"),
  };
  const grantControl = (mode: "auto" | "now") => connector.connect(() => mode === "now" ? void changeControl()
    : void changeLocal(true, !local?.configured && status?.connected ? status.account?.id : undefined), !!configured);
  const actionLabel = t(waiting ? "common.cancel" : configured ? "apps.mcp.manage" : "connectors.action.connect");
  const actionDisabled = busy || !status?.supported;
  const runAction = () => (waiting || configured ? void primaryAction() : connector.connect(primaryAction));
  const block = !status || !local ? <ConnectionBlock kind="workbuddy" id="workbuddy-desktop" icon={Monitor} title={t("hub.sourceDesktop")} sub="WorkBuddy Desktop" connector
    tone="progress" label={t(failed ? "desktopDetail.attention" : "common.checking")}>
    <p role={failed ? "alert" : "status"} className={failed ? "connection-value-body text-danger" : "connection-value-body"}>{t(failed ? "workbuddy.error" : status ? "nativeOffice.windowsOnly" : "desktopApps.checking")}</p>
  </ConnectionBlock> : <ConnectionBlock kind="workbuddy" id="workbuddy-desktop" icon={Monitor} title={t("hub.sourceDesktop")} sub="WorkBuddy Desktop" connector
    tone={attention ? "attention" : partial ? "progress" : summary ? "ready" : "neutral"}
    label={t(attention ? "desktopDetail.attention" : partial ? "hub.partial" : summary ? "apps.connected" : "apps.detail.disconnected")}
    actions={multi ? <RowAction primary={primary && !configured && !waiting} quiet={!!configured && !waiting} disabled={actionDisabled}
      aria-label={actionLabel} onClick={runAction}>{actionLabel}</RowAction> : undefined}
    notice={accountMismatch && !local?.configured ? <p role="alert">{t("desktopScope.accountMismatch")}</p> : undefined}>
    <ConnectionRow kind="checkin" caption={[status.account?.name, multi && status.checkin?.status === "claimed" && t("workbuddy.checkin.claimed")].filter(Boolean).join(" · ")}
      tone={waiting ? "progress" : status.problem ? "attention" : status.connected ? "ready" : "neutral"}
      label={labels.checkin}
      notice={waiting ? <p role="status">{t("workbuddy.waiting")} {status.login?.url && <button type="button" className="text-accent-text underline" onClick={() => void openExternalLink(status.login!.url!).catch(() => setFailed(true))}>{t("workbuddy.openLogin")}</button>}</p>
        : status.problem && <p role="alert" className="connection-lead" data-tone="attention">{t(`workbuddy.problem.${status.problem}`)}</p>}>
      <p className="connection-lead">{t(status.checkin ? `workbuddy.checkin.${status.checkin.status}` : status.connected ? "desktopPeer.signin.ready" : "desktopPeer.signin.connect")}</p>
      {status.account && <p>{t("desktopDetail.account")} <bdi>{status.account.id}</bdi></p>}
      <p>{t("desktopScope.checkinHint")}</p>
      <div className="connection-acts">
        {!waiting && !status.connected && <RowAction disabled={busy} onClick={() => connector.connect(() => void change("connect"), !!configured)}>{t(status.configured ? "workbuddy.reauthorize" : "desktopScope.enableCheckin")}</RowAction>}
        {status.configured && <>
          <RowAction disabled={busy || waiting} onClick={() => void change("check")}>{t("workbuddy.refresh")}</RowAction>
          <RowAction disabled={busy || waiting} onClick={() => setTarget("checkin")}>{t("connectors.disconnect")}</RowAction>
        </>}
      </div>
    </ConnectionRow>
    <CheckinRecovery key={status.account?.id} id="workbuddy-desktop" connected={status.connected} busy={busy || waiting} />
    <ConnectionRow kind="history" tone={local.problem ? "attention" : local.connected ? "ready" : "neutral"} label={labels.history}
      notice={local.problem && <p role="alert" className="connection-lead" data-tone="attention" data-workbuddy-local-status>{t(`workbuddy.local.problem.${local.problem}`)}</p>}>
      <p className="connection-lead">{t(local.connected ? "workbuddy.local.connected" : "workbuddy.local.usage")}</p>
      {local.connected && local.account && <p>{t("desktopDetail.account")} <bdi>{local.account}</bdi></p>}
      <p>{t("workbuddy.local.read")}</p>
      <div className="connection-acts">
        <RowAction data-workbuddy-local-action disabled={busy || !local.supported || waiting}
          onClick={() => local.configured ? setTarget("history") : connector.connect(() => void changeLocal(), !!configured)}>{t(local.configured ? "connectors.disconnect" : "connectors.action.connect")}</RowAction>
      </div>
    </ConnectionRow>
    <ConnectionRow kind="control" caption={local.onDemand && !control?.starting && !problem ? t("desktopDetail.onDemand") : undefined}
      tone={control?.starting ? "progress" : problem ? "attention" : control?.connected || local.onDemand ? "ready" : "neutral"}
      label={labels.control}
      notice={control?.starting ? <p role="status" data-workbuddy-control-status>{t("workbuddy.control.starting")}</p>
        : problem && <p role="alert" className="connection-lead" data-tone="attention" data-workbuddy-control-status>{t(`workbuddy.control.problem.${problem}`)}</p>}>
      <p className="connection-lead">{t(control?.connected ? "workbuddy.control.connected" : "workbuddy.control.usage")}</p>
      <p>{t("workbuddy.local.control")}</p>
      {!local.configured && <p>{t(local.installed === false ? "desktopScope.missing" : "desktopScope.wbHint")}</p>}
      <div className="connection-acts">
        {!waiting && !local.onDemand && !control?.starting && <RowAction data-enable-chats disabled={busy || !local.supported || local.installed === false}
          onClick={() => setAuthorize("auto")}>{t(local.connected ? "desktopScope.control" : "desktopScope.enable")}</RowAction>}
        <RowAction data-workbuddy-control-action disabled={busy || !local.supported || waiting && !control?.starting}
          onClick={() => control?.connected && !control.starting ? setTarget("control") : !control?.starting ? setAuthorize("now") : grantControl("now")}>
          {t(control?.starting ? "common.cancel" : control?.connected ? "connectors.disconnect" : "desktopScope.now")}
        </RowAction>
        {local.onDemand && !control?.connected && !control?.starting && <RowAction disabled={busy || waiting} onClick={() => setTarget("control")}>{t("connectors.disconnect")}</RowAction>}
      </div>
    </ConnectionRow>
  </ConnectionBlock>;
  const dialogs = <>
    {manage && <DesktopManager close={() => setManage(false)} configured={!!configured} labels={labels} choose={feature => {
      setManage(false);
      if (feature === "all") return setTarget("all");
      requestAnimationFrame(() => {
        const group = document.querySelector<HTMLDetailsElement>('[data-connection-block-kind="workbuddy"]');
        if (!group) return;
        group.open = true;
        const row = group.querySelector<HTMLDetailsElement>(`[data-connection-kind="${feature}"] > details`);
        if (row) { row.open = true; row.querySelector("summary")?.focus(); }
      });
    }} />}
    {authorize && <ConfirmDialog open layer="z-[70]" tone="neutral" title={t("desktopDetail.control")}
      body={t(local?.connected ? "desktopScope.wbHint" : "hub.controlReads")}
      confirmLabel={t(authorize === "now" ? "desktopScope.now" : "desktopScope.control")}
      onCancel={() => setAuthorize(undefined)} onConfirm={() => { setAuthorize(undefined); grantControl(authorize); }} />}
    {target && <DisconnectDialog name={multi ? "WorkBuddy Desktop" : "WorkBuddy"} target={target} disabled={busy || waiting || !canDisconnect}
      onCancel={() => setTarget(null)} onConfirm={() => {
        setTarget(null);
        if (target === "history") void changeLocal();
        else if (target === "control") void changeControl(true);
        else void change("disconnect", target === "all");
      }} />}
  </>;
  if (view) return <>
    <LocalConnectionDetail view={view} icon={icon} connected={!!(status?.connected || local?.connected)}
      attention={attention || failed} partial={partial} pending={busy} actionLabel={actionLabel} actionDisabled={actionDisabled} runAction={runAction}
      sessions={{ connected: !!local?.connected, attention: !!local?.problem }}
      tasks={{ connected: !!(control?.connected || local?.onDemand), attention: !!problem, label: labels.control, description: t("workbuddy.local.control") }}
      checkin={{ connected: !!status?.connected, attention: !!status?.problem }}
      tips={<AppDetailSection kind="tips"><ConnectionTips items={workBuddyTips()} /></AppDetailSection>}>{block}</LocalConnectionDetail>
    {dialogs}
  </>;
  if (multi) return <>{block}{dialogs}</>;
  return <div data-app-tile="workbuddy-desktop" className="flex min-w-0 flex-col gap-5">
    <ConnectionHeader name="WorkBuddy" icon={icon} action={<HeroAction quiet={!!configured && !waiting} disabled={actionDisabled} aria-label={actionLabel}
      connect={!configured && !waiting || undefined} onClick={runAction}>{actionLabel}</HeroAction>} />
    <AppDetailSection kind="capabilities"><WorkBuddyCapabilities multi={false} /></AppDetailSection>
    <AppDetailSection kind="status">{failed && !status && <p role="alert" className="text-danger">{t("workbuddy.error")}</p>}<ConnectionList>{block}</ConnectionList></AppDetailSection>
    <AppDetailSection kind="tips"><ConnectionTips items={workBuddyTips()} /></AppDetailSection>
    {dialogs}
  </div>;
}
