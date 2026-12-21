import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { WorkBuddyStatus } from "../../shared/workbuddy";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { openExternalLink } from "@/lib/app-links";
import { useActiveLocale } from "@/lib/use-active-locale";
import { randomUuid } from "@/lib/random-uuid";
import { DesktopConnectionScope, connectionSummary, type ConnectionScope } from "./DesktopConnectionScope";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { CapabilityLine, ConnectionHeader, ConnectionList, ConnectionRow, ConnectionTips, DisconnectDialog } from "./DesktopConnections";
import type { WorkBuddyLocalStatus } from "../../shared/workbuddy-local";
import { ConnectorStatus, useConnectorPackage } from "./ConnectorPackage";

export function WorkBuddyCard({ icon, onOpen, cliConnected, onConnection, refreshKey = 0 }: { icon: ReactNode; onOpen?(): void; cliConnected?: boolean; onConnection?(connected: boolean): void; refreshKey?: number }) {
  useActiveLocale();
  const [status, setStatus] = useState<WorkBuddyStatus | null>(null);
  const connector = useConnectorPackage();
  const [local, setLocal] = useState<WorkBuddyLocalStatus | null>(null);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const active = useRef<AbortController | null>(null), ownedLogin = useRef<string | null>(null), pending = useRef(false), version = useRef(0);
  const [scope, setScope] = useState<ConnectionScope>("all");
  const group = useId();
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
  const detected = local?.installed === true, choice = detected ? scope : "checkin";
  const configured = status?.configured || local?.configured;
  const control = local?.control;
  const problem = local?.onDemand && control?.problem === "offline" ? undefined : control?.problem;
  const summary = connectionSummary(!!status?.connected, !!local?.connected, !!(control?.connected || local?.onDemand));
  if (onOpen) return <AppCatalogRow attention={!!configured && !!(status?.problem || local?.problem || problem)} partial={!!summary && !(status?.connected && local?.connected && (control?.connected || local?.onDemand))} id="workbuddy-desktop" name="WorkBuddy" icon={icon} connected={cliConnected || status?.connected === true || local?.connected === true} statusLabel={summary || (cliConnected ? "CLI" : undefined)} actionLabel={t("connectors.action.connect")} onOpen={onOpen} />;
  const waiting = status?.login?.state === "waiting";
  const button = "ui-button ui-button-sm rounded-full";
  const primary = () => {
    if (waiting) return change("cancel");
    if (configured) return setTarget("all");
    return choice === "history" || choice === "desktop" ? changeLocal(choice === "desktop") : change("connect", choice === "all");
  };
  const canDisconnect = target === "history" ? local?.configured : target === "control" ? control?.connected || local?.onDemand : target === "checkin" ? status?.configured : configured;
  return <div data-app-tile="workbuddy-desktop" className="flex min-w-0 flex-col gap-5">
    <ConnectionHeader name="WorkBuddy" icon={icon} disconnect={!!configured && !waiting} disabled={busy || !status?.supported}
      onClick={() => waiting || configured ? void primary() : connector.connect(primary)} label={t(waiting ? "common.cancel" : configured ? "desktopScope.disconnect" : "connectors.action.connect")} />
    <AppDetailSection kind="capabilities">
      <CapabilityLine line={t("desktopPeer.sessions")} />
      <CapabilityLine line={t("desktopPeer.checkin")} />
    </AppDetailSection>
    <AppDetailSection kind="status">
      {failed && <p role="alert" className="text-danger">{t("workbuddy.error")}</p>}
      {!status?.supported || !local ? <>{!failed && <p role="status">{t(status ? "nativeOffice.windowsOnly" : "desktopApps.checking")}</p>}<ConnectorStatus standalone /></> : <>
        {!configured && !waiting && <DesktopConnectionScope value={choice} select={setScope} workbuddy detected={detected} disabled={busy} />}
        {accountMismatch && !local.configured && <p role="alert">{t("desktopScope.accountMismatch")}</p>}
        <ConnectionList connector>
          <ConnectionRow group={group} kind="checkin" caption={status.account?.name}
            tone={waiting ? "progress" : status.problem ? "attention" : status.connected ? "ready" : "neutral"}
            label={t(waiting ? "desktopPeer.connecting" : status.problem ? "desktopDetail.attention" : status.connected ? "apps.connected" : "desktopPeer.state.disconnected")}
            notice={waiting ? <div role="status">{t("workbuddy.waiting")} {status.login?.url && <button type="button" className="text-accent-text underline" onClick={() => void openExternalLink(status.login!.url!).catch(() => setFailed(true))}>{t("workbuddy.openLogin")}</button>}</div>
              : status.problem && <p role="alert">{t(`workbuddy.problem.${status.problem}`)}</p>}>
            <div className="min-w-0 flex-1 basis-48 space-y-1">
              {status.account && <p className="break-all">{t("desktopDetail.account")} <bdi>{status.account.id}</bdi></p>}
              <p>{t(status.checkin ? `workbuddy.checkin.${status.checkin.status}` : status.connected ? "desktopPeer.signin.ready" : "desktopPeer.signin.connect")}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {configured && !waiting && !status.connected && <button type="button" className={button} disabled={busy} onClick={() => connector.connect(() => void change("connect"), true)}>{t(status.configured ? "workbuddy.reauthorize" : "desktopScope.enableCheckin")}</button>}
              {status.configured && <>
                <button type="button" className={button} disabled={busy || waiting} onClick={() => void change("check")}>{t("workbuddy.refresh")}</button>
                <button type="button" className={button} disabled={busy || waiting} onClick={() => setTarget("checkin")}>{t("connectors.disconnect")}</button>
              </>}
            </div>
          </ConnectionRow>
          <ConnectionRow group={group} kind="history" tone={local.problem ? "attention" : local.connected ? "ready" : "neutral"}
            label={t(local.problem ? "desktopDetail.attention" : local.connected ? "apps.connected" : "desktopPeer.state.disconnected")}
            notice={local.problem && <p role="alert" data-workbuddy-local-status>{t(`workbuddy.local.problem.${local.problem}`)}</p>}>
            <div className="min-w-0 flex-1 basis-48 space-y-1">
              <p>{t("workbuddy.local.read")}</p>
              {local.connected && local.account && <p className="break-all">{t("desktopDetail.account")} <bdi>{local.account}</bdi></p>}
              <p>{t(local.connected ? "workbuddy.local.connected" : "workbuddy.local.usage")}</p>
            </div>
            <button type="button" data-workbuddy-local-action className={button} disabled={busy || !local.supported || waiting}
              onClick={() => local.configured ? setTarget("history") : connector.connect(() => void changeLocal(), !!configured)}>{t(local.configured ? "connectors.disconnect" : "connectors.action.connect")}</button>
          </ConnectionRow>
          <ConnectionRow group={group} kind="control" caption={local.onDemand && !control?.starting && !problem ? t("desktopDetail.onDemand") : undefined}
            tone={control?.starting ? "progress" : problem ? "attention" : control?.connected || local.onDemand ? "ready" : "neutral"}
            label={t(control?.starting ? "desktopPeer.connecting" : problem ? "desktopDetail.attention" : control?.connected ? "apps.connected" : local.onDemand ? "desktopDetail.authorized" : "desktopPeer.state.disconnected")}
            notice={control?.starting ? <p role="status" data-workbuddy-control-status>{t("workbuddy.control.starting")}</p>
              : problem && <p role="alert" data-workbuddy-control-status>{t(`workbuddy.control.problem.${problem}`)}</p>}>
            <div className="min-w-0 flex-1 basis-56 space-y-1">
              <p>{t("workbuddy.local.control")}</p>
              {control?.connected ? <p>{t("workbuddy.control.connected")}</p> : !local.onDemand && !problem && !control?.starting && <p>{t("workbuddy.control.usage")}</p>}
              {!local.configured && <p>{t(local.installed === false ? "desktopScope.missing" : "desktopScope.wbHint")}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {configured && !waiting && !local.onDemand && !control?.starting && <button type="button" data-enable-chats className={button} disabled={busy || !local.supported || local.installed === false}
                onClick={() => connector.connect(() => void changeLocal(true, !local.configured && status.connected ? status.account?.id : undefined), !!configured)}>{t(local.connected ? "desktopScope.control" : "desktopScope.enable")}</button>}
              <button type="button" data-workbuddy-control-action className={button} disabled={busy || !local.supported || waiting && !control?.starting}
                onClick={() => control?.connected && !control.starting ? setTarget("control") : connector.connect(() => void changeControl(), !!configured)}>
                {t(control?.starting ? "common.cancel" : control?.connected ? "connectors.disconnect" : "desktopScope.now")}
              </button>
              {local.onDemand && !control?.connected && !control?.starting && <button type="button" className={button} disabled={busy || waiting} onClick={() => setTarget("control")}>{t("connectors.disconnect")}</button>}
            </div>
          </ConnectionRow>
        </ConnectionList>
      </>}
    </AppDetailSection>
    <AppDetailSection kind="tips">
      <ConnectionTips items={[t("workbuddy.tips.daily"), t("workbuddy.tips.chat"), t("workbuddy.tips.busy"), t("workbuddy.tips.restart")]} />
    </AppDetailSection>
    {target && <DisconnectDialog name="WorkBuddy" target={target} disabled={busy || waiting || !canDisconnect}
      onCancel={() => setTarget(null)} onConfirm={() => {
        setTarget(null);
        if (target === "history") void changeLocal();
        else if (target === "control") void changeControl(true);
        else void change("disconnect", target === "all");
      }} />}
  </div>;
}
