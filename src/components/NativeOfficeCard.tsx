import { ServiceConnectionDetail } from "./ServiceConnectionDetail";
import { AppDisconnect, ConnectionBlock, ConnectionList, ConnectionRow, ConnectionTips, ConnectionValue, HeroAction, ROW_BUTTON, RowAction } from "./DesktopConnections";
import { useEffect, useRef, useState } from "react";
import { openExternalLink } from "@/lib/app-links";
import { BriefcaseBusiness, Check, MessageCircle } from "lucide-react";
import { NATIVE_OFFICE_APPS, type NativeOfficeApp, type NativeOfficeStatus } from "../../shared/native-office";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { CompanyCliControls, CompanyCliRows } from "./CompanyCliControls";
import { ConnectorActions, useConnectorPackage } from "./ConnectorPackage";

export { NATIVE_OFFICE_APPS };
export function NativeOfficeCard({ id, refreshKey, onConnection, onOpen, page = false }: { id: NativeOfficeApp; refreshKey: number; onConnection(id: NativeOfficeApp, connected: boolean): void; onOpen?(): void; page?: boolean }) {
  const locale = useActiveLocale();
  const connector = useConnectorPackage();
  const [confirm, setConfirm] = useState(false);
  const endpoint = `/api/native-office/${id}`, label = t(`nativeOffice.${id}`);
  const [status, setStatus] = useState<NativeOfficeStatus | null>(null);
  const [open, setOpen] = useState(false), [path, setPath] = useState(""), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const mounted = useRef(false), pending = useRef(false), version = useRef(0), login = useRef<string | undefined>(undefined);
  const active = useRef<AbortController | null>(null);
  const report = useRef(onConnection); report.current = onConnection;
  useEffect(() => {
    mounted.current = true; const controller = new AbortController(); active.current = controller; let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const generation = version.current;
      try {
        if (!pending.current) {
          const next = await api<NativeOfficeStatus>(endpoint, { signal: controller.signal, timeoutMs: 15_000, background: true });
          if (!controller.signal.aborted && generation === version.current) { setStatus(next); setFailed(false); login.current = next.login?.state === "waiting" ? next.login.id : undefined; report.current(id, next.configured ?? next.connected); }
        }
      } catch { if (!controller.signal.aborted && generation === version.current) setFailed(true); }
      finally { if (!controller.signal.aborted) timer = setTimeout(poll, 3000); }
    };
    void poll();
    return () => { mounted.current = false; controller.abort(); clearTimeout(timer); if (login.current) void api(endpoint + "/login", { method: "DELETE", body: JSON.stringify({ id: login.current }), timeoutMs: 5000 }).catch(() => {}); };
  }, [endpoint, id, refreshKey]);
  async function change(method: string, suffix = "", body?: unknown, choose = false) {
    if (pending.current || !active.current) return;
    pending.current = true; version.current++; setBusy(true); setFailed(false);
    try {
      if (choose) {
        const selected = await window.ogb?.pickWelinkCli?.();
        if (!selected || !mounted.current) return;
        body = { executable: selected };
      }
      const next = await api<NativeOfficeStatus>(endpoint + suffix, { method, ...(body ? { body: JSON.stringify(body) } : {}), signal: active.current.signal, timeoutMs: ["/check", "/connect", "/scan", "/updates"].includes(suffix) ? 60_000 : 20_000 });
      if (!mounted.current) { if (next.login?.state === "waiting") void api(endpoint + "/login", { method: "DELETE", body: JSON.stringify({ id: next.login.id }) }).catch(() => {}); return; }
      setStatus(next); report.current(id, next.configured ?? next.connected); login.current = next.login?.state === "waiting" ? next.login.id : undefined;
      if (["/cli", "/install", "/upgrade", "/scan"].includes(suffix)) setPath("");
      if (next.connected) { setOpen(false); setPath(""); }
      else if (suffix === "/connect") setOpen(true);
    } catch { if (mounted.current) setFailed(true); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  const Icon = id === "welink" ? MessageCircle : BriefcaseBusiness;
  const access = t(`nativeOffice.${id}Access`);
  const waiting = status?.login?.state === "waiting";
  const configured = status?.configured ?? status?.connected, auth = status?.auth;
  const connected = status?.connected === true && !waiting && !failed;
  const installing = !!status?.cliInstall && ["checking", "downloading", "verifying"].includes(status.cliInstall.phase);
  const state = failed ? "unavailable" : !status ? "checking" : waiting ? "authorizing" : auth?.state ?? "unavailable";
  const authMessage = auth && (id === "welink" ? t(`nativeOffice.auth.${auth.state}`)
    : auth.state === "client-closed" || auth.state === "needs-login" ? t(`nativeOffice.${id}Login`) : t(`nativeOffice.status.${auth.state}`));
  const statusLabel = id !== "weclaw" && (!status || configured || waiting) && !connected
    ? state === "client-closed" && id === "tmeet" ? t("nativeOffice.tmeetLogin") : t(`nativeOffice.status.${state}`) : undefined;
  const icon = id === "tmeet"
    ? <img src="/app-logos/tmeet.jpg" alt="" draggable={false} className={page ? "size-14 shrink-0 rounded-2xl object-contain" : "size-10 shrink-0 rounded-xl object-contain"} />
    : <div className={page ? "flex size-14 shrink-0 items-center justify-center rounded-2xl bg-control text-ink-secondary" : "flex size-10 shrink-0 items-center justify-center rounded-xl bg-control text-ink-secondary"}><Icon size={page ? 28 : 21} /></div>;
  if (onOpen) return <AppCatalogRow attention={!!configured && !connected && !waiting && state !== "checking" && state !== "renewing"} id={id} name={label} icon={icon} connected={connected} statusLabel={statusLabel} onOpen={onOpen} />;
  const componentIssue = status?.problem === "missing" || status?.cliInstall?.phase === "error"
    || !!(!configured && status?.cliSelectedPath && status.cliSelectedPath !== status.cliPath);
  const pathField = id !== "tmeet" && status?.supported && !configured && !waiting && <><p className="mt-2 leading-relaxed">{t(`nativeOffice.${id}Login`)}</p><input className="mt-2 h-8 w-full min-w-0 rounded-lg bg-inset px-2 text-[13px] text-ink" aria-label={t("nativeOffice.path")} placeholder={status.executable || `${id}-cli.exe`} value={path} disabled={busy || installing} onChange={event => setPath(event.target.value)} autoComplete="off" /></>;
  const controls = id === "welink" && status?.supported && !waiting && status.cliInstall && <>
    <CompanyCliControls name="WeLink CLI" path={configured ? status.executable : status.cliPath} managed={status.managed}
      state={status.cliInstall} busy={busy} action={(command, expected) => void change("POST", "/" + command, expected ? { expected } : undefined)}>
      {!configured && window.ogb?.pickWelinkCli && <button type="button" className="ui-button ui-button-sm rounded-full" disabled={busy || installing} onClick={() => void change("POST", "/cli", undefined, true)}>{t(status.cliSelectedPath ? "welinkCli.reselect" : "welinkCli.choose")}</button>}
      {!configured && status.cliSelectedPath && <button type="button" className="ui-button ui-button-sm rounded-full" disabled={busy || installing} onClick={() => void change("POST", "/cli", {})}>{t("welinkCli.reset")}</button>}
    </CompanyCliControls>
    {!configured && status.cliSelectedPath && status.cliSelectedPath !== status.cliPath && <p role="alert">{t(status.cliPath ? "welinkCli.fallback" : "welinkCli.invalidSaved")}</p>}
  </>;
  const record = auth && (auth.lastReadyAt || auth.lastRecovery || auth.nextRetryAt) && <dl className="space-y-1">
    {auth.lastReadyAt && <div><dt className="inline">{t("nativeOffice.lastReady")} </dt><dd className="inline">{new Date(auth.lastReadyAt).toLocaleString(locale)}</dd></div>}
    {auth.lastRecovery && <div><dt className="inline">{t("nativeOffice.lastRecovery")} </dt><dd className="inline">{t(`nativeOffice.recovery.${auth.lastRecovery.result}`)} · {new Date(auth.lastRecovery.at).toLocaleString(locale)}</dd></div>}
    {auth.nextRetryAt && <div><dt className="inline">{t("nativeOffice.nextRetry")} </dt><dd className="inline">{new Date(auth.nextRetryAt).toLocaleString(locale)}</dd></div>}
  </dl>;
  const scan = waiting && <div className="connection-value-body flex min-w-0 flex-col gap-2" data-office-login="">
    <p>{id === "tmeet" ? t(status.login?.url ? "nativeOffice.tmeetAuthorize" : "nativeOffice.tmeetPreparing") : t("nativeOffice.scan")}</p>
    {id === "tmeet" && status.login?.url && <button type="button" className={ROW_BUTTON} onClick={() => void openExternalLink(status.login!.url!).catch(() => setFailed(true))}>{t("workbuddy.openLogin")}</button>}
    {id === "tmeet" && status.login?.qr && <img className="size-48 max-w-full self-start object-contain" alt={t("nativeOffice.qr")} src={status.login.qr} />}
    {id !== "tmeet" && status.login?.qr && <pre aria-label={t("nativeOffice.qr")} className="max-w-full self-start overflow-x-auto rounded-lg bg-white p-2 font-mono text-[8px] leading-[8px] text-black">{status.login.qr}</pre>}
    <button type="button" className={ROW_BUTTON} disabled={busy} onClick={() => void change("DELETE", "/login", { id: status.login!.id })}>{t("mcp.auth.cancel")}</button>
  </div>;
  const reauthorize = () => void change("POST", id === "tmeet" ? "/connect" : "/login");
  const blockLabel = failed ? t("desktopDetail.attention") : !status ? t("common.checking") : connected ? t("apps.connected") : statusLabel ?? t("apps.detail.disconnected");
  const block = <ConnectionBlock kind="office" icon={Icon} title={t("nativeOffice.component")} connector
    sub={configured && status?.executable ? status.executable : status?.executable || `${id}-cli.exe`}
    tone={connected ? "ready" : waiting || !status && !failed ? "progress" : failed || status?.problem || configured ? "attention" : "neutral"}
    label={blockLabel}
    notice={status && !status.supported ? <p>{t("nativeOffice.windowsOnly")}</p> : undefined}>
    {status?.account && <ConnectionValue label={t("appDetails.account")} mono>{status.account}</ConnectionValue>}
    {auth && <ConnectionValue label={t("nativeOffice.authorization")} tone={["ready", "checking", "renewing"].includes(auth.state) ? undefined : "attention"}
      actions={id === "tmeet" ? configured && auth.state === "needs-login" && !waiting ? <RowAction disabled={busy} onClick={reauthorize}>{t("nativeOffice.reauthorize")}</RowAction> : undefined
        : configured && !waiting && ["needs-login", "account-changed"].includes(auth.state)
          ? <RowAction disabled={busy || installing} onClick={() => connector.connect(reauthorize, true)}>{t("nativeOffice.reauthorize")}</RowAction>
          : configured && !waiting && ["client-closed", "unavailable"].includes(auth.state)
            ? <RowAction disabled={busy} onClick={() => void change("POST", "/check")}>{t("nativeCli.rescan")}</RowAction> : undefined}>
      <span role={["checking", "renewing"].includes(auth.state) ? "status" : undefined}>{authMessage}</span>
    </ConnectionValue>}
    {id !== "tmeet" && status?.supported && !waiting && (configured && status.executable || pathField || status.cliInstall) && <>
      <ConnectionValue label={t("nativeOffice.cli")} mono tone={componentIssue ? "attention" : undefined} sub={status.executable || status.cliPath ? t(configured ? status.managed ? "companyCli.managed" : "companyCli.external" : "nativeOffice.path") : undefined}
        actions={id === "welink" && !configured && status.cliInstall ? <>
          {window.ogb?.pickWelinkCli && <RowAction disabled={busy || installing} onClick={() => void change("POST", "/cli", undefined, true)}>{t(status.cliSelectedPath ? "welinkCli.reselect" : "welinkCli.choose")}</RowAction>}
          {status.cliSelectedPath && <RowAction disabled={busy || installing} onClick={() => void change("POST", "/cli", {})}>{t("welinkCli.reset")}</RowAction>}
          {pathField && <RowAction aria-expanded={open} onClick={() => setOpen(!open)}>{t("companyCli.manualPath")}</RowAction>}
        </> : undefined}>
        {configured ? status.executable ?? t("nativeCli.unset") : status.cliPath || status.cliSelectedPath || t("nativeCli.unset")}
      </ConnectionValue>
      {pathField && (open || id !== "welink" || !status.cliInstall) && <div className="connection-value-body space-y-2">{pathField}</div>}
      {id === "welink" && status.cliInstall && <>
        <CompanyCliRows path={configured ? status.executable : status.cliPath} managed={status.managed} state={status.cliInstall} busy={busy}
          action={(command, expected) => void change("POST", "/" + command, expected ? { expected } : undefined)} />
        {!configured && status.cliSelectedPath && status.cliSelectedPath !== status.cliPath && <p role="alert" className="connection-row-notice text-danger">{t(status.cliPath ? "welinkCli.fallback" : "welinkCli.invalidSaved")}</p>}
      </>}
    </>}
    {scan}
    {record && <ConnectionRow title={t("nativeOffice.connectionRecord")} tone="neutral">{record}</ConnectionRow>}
    {(failed || status?.problem) && <p role="alert" className="connection-value-body text-danger">{t(status?.problem === "missing" ? "nativeOffice.missing" : status?.problem === "needs-login" ? `nativeOffice.${id}Login` : "nativeOffice.error")}</p>}
    {status?.login?.state === "failed" && <p role="alert" className="connection-value-body text-danger">{t("nativeOffice.loginFailed")}</p>}
  </ConnectionBlock>;
  return <div data-app-tile={id} className={page ? "flex min-w-0 flex-col gap-5" : "flex min-w-0 flex-col rounded-xl px-2 py-2 transition-colors hover:bg-raised/40"}>
    {page ? <ServiceConnectionDetail id={id} name={label} icon={icon} kind="cli" connected={connected} pending={busy || installing}
      attention={failed || !!status?.problem} label={blockLabel} capability={t(`appDetails.${id}`)} description={t(`nativeOffice.${id}Description`)}
      action={<HeroAction quiet={!!configured} disabled={busy || installing || !status || !status.supported || waiting || !configured && connector.checking}
        connect={!configured || undefined}
        aria-label={t(configured ? "hostedMcp.disconnect" : "hostedMcp.connect", { service: label })}
        onClick={() => configured ? setConfirm(true) : connector.connect(() => void change("POST", "/connect", path.trim() ? { executable: path.trim() } : {}))}>
        {t(configured ? "connectors.disconnect" : "connectors.action.connect")}</HeroAction>}
      tips={<AppDetailSection kind="tips"><ConnectionTips items={id === "tmeet" ? [
        t("appDetails.meetingAuth"), t("appDetails.meetingWrite"), t("appDetails.meetingNotes"), t("appDetails.meetingDisconnect"),
      ] : access.split(/(?<=。)|(?<=\.)\s+/u).filter(Boolean)} /></AppDetailSection>}>
      <ConnectionList>{block}</ConnectionList>
    </ServiceConnectionDetail> : <>
      <div className="flex items-center gap-3">
        {icon}
        <div className="min-w-0 flex-1"><div className="flex items-center gap-1.5"><span className="truncate text-[14px] font-semibold text-ink">{label}</span>{connected && <Check size={13} className="text-success" aria-label={t("apps.connected")} />}</div><p className="truncate text-[13px] text-ink-secondary" title={t(`nativeOffice.${id}Description`)}>{t(`nativeOffice.${id}Description`)}</p></div>
        <ConnectorActions><button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy || installing || !status || !status.supported || waiting || !configured && connector.checking}
          aria-label={t(configured ? "hostedMcp.disconnect" : "hostedMcp.connect", { service: label })}
          onClick={() => configured ? void change("DELETE") : connector.connect(() => void change("POST", "/connect", path.trim() ? { executable: path.trim() } : {}))}>{t(configured ? "connectors.disconnect" : "connectors.action.connect")}</button></ConnectorActions>
      </div>
      <div className="space-y-2 ps-[52px] text-[12px] text-ink-secondary">
        {status?.account && <p className="mt-1 break-all">{t("nativeOffice.account", { account: status.account })}</p>}
        {id === "welink" && configured && status?.executable && !status.cliInstall && <p className="mt-1 break-all">{t("welinkCli.bound", { path: status.executable })}</p>}
        {auth && auth.state !== "ready" && <p role={["checking", "renewing"].includes(auth.state) ? "status" : "alert"} className="mt-2">{authMessage}</p>}
        {(failed || status?.problem) && <p role="alert" className="mt-2 text-danger">{t(status?.problem === "missing" ? "nativeOffice.missing" : status?.problem === "needs-login" ? `nativeOffice.${id}Login` : "nativeOffice.error")}</p>}
        {record && <details><summary>{t("nativeOffice.connectionRecord")}</summary>{record}</details>}
        {waiting && <div className="mt-2 flex min-w-0 flex-col gap-2"><p>{id === "tmeet" ? t(status.login?.url ? "nativeOffice.tmeetAuthorize" : "nativeOffice.tmeetPreparing") : t("nativeOffice.scan")}</p>
          {id === "tmeet" && status.login?.url && <button type="button" className="ui-button ui-button-sm self-start" onClick={() => void openExternalLink(status.login!.url!).catch(() => setFailed(true))}>{t("workbuddy.openLogin")}</button>}{id === "tmeet" && status.login?.qr && <img className="size-48 max-w-full object-contain" alt={t("nativeOffice.qr")} src={status.login.qr} />}
          {id !== "tmeet" && status.login?.qr && <pre aria-label={t("nativeOffice.qr")} className="max-w-full overflow-x-auto rounded-lg bg-white p-2 font-mono text-[8px] leading-[8px] text-black">{status.login.qr}</pre>}<button type="button" className="ui-button ui-button-sm self-start" disabled={busy} onClick={() => void change("DELETE", "/login", { id: status.login!.id })}>{t("mcp.auth.cancel")}</button></div>}
        {status?.login?.state === "failed" && <p role="alert" className="mt-2 text-danger">{t("nativeOffice.loginFailed")}</p>}
        {pathField && <details open={open || undefined} className="mt-2" onToggle={event => setOpen(event.currentTarget.open)}><summary className="cursor-pointer">{t("nativeOffice.component")}</summary>{pathField}</details>}
        {controls}
        <details className="mt-1"><summary className="cursor-pointer">{t("hostedMcp.access")}</summary><p className="mt-2 leading-relaxed">{access}</p></details>
      </div>
    </>}
    {confirm && configured && <AppDisconnect name={label} disabled={busy || installing || waiting}
      body={id === "tmeet" ? t("appDetails.meetingDisconnect") : id === "welink" ? t("appDetails.welinkDisconnect") : undefined}
      onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void change("DELETE"); }} />}
  </div>;
}
