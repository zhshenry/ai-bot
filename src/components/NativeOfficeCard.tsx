import { AppDisconnect, CapabilityLine, ConnectionList, ConnectionRow, ConnectionTips } from "./DesktopConnections";
import { useEffect, useRef, useState } from "react";
import { openExternalLink } from "@/lib/app-links";
import { BriefcaseBusiness, Check, History, MessageCircle, Terminal, UserRound } from "lucide-react";
import { NATIVE_OFFICE_APPS, type NativeOfficeApp, type NativeOfficeStatus } from "../../shared/native-office";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { CompanyCliControls } from "./CompanyCliControls";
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
  const statusLabel = id !== "weclaw" && (!status || configured || waiting) && !connected ? t(`nativeOffice.status.${state}`) : undefined;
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
  return <div data-app-tile={id} className={page ? "flex min-w-0 flex-col gap-5" : "flex min-w-0 flex-col rounded-xl px-2 py-2 transition-colors hover:bg-raised/40"}>
    <div className={page ? "flex flex-wrap items-center gap-2 sm:gap-4" : "flex items-center gap-3"}>
      {icon}
      <div className={page ? "min-w-0 flex-auto" : "min-w-0 flex-1"}><div className="flex items-center gap-1.5"><span className={page ? "break-words text-[20px] font-semibold leading-7 text-ink" : "truncate text-[14px] font-semibold text-ink"}>{label}</span>{!page && connected && <Check size={13} className="text-success" aria-label={t("apps.connected")} />}</div>{!page && <p className="truncate text-[13px] text-ink-secondary" title={t(`nativeOffice.${id}Description`)}>{t(`nativeOffice.${id}Description`)}</p>}</div>
      <ConnectorActions><button type="button" data-app-action={page || undefined} data-app-connect={page && !configured || undefined} className={page && configured ? "bg-menu! text-ink! border-hairline! hover:bg-control!" : "ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full"} disabled={busy || installing || !status || !status.supported || waiting || !configured && connector.checking}
        aria-label={t(configured ? "hostedMcp.disconnect" : "hostedMcp.connect", { service: label })}
        onClick={() => configured ? page ? setConfirm(true) : void change("DELETE") : connector.connect(() => void change("POST", "/connect", path.trim() ? { executable: path.trim() } : {}))}>{t(configured ? "connectors.disconnect" : "connectors.action.connect")}</button></ConnectorActions>
    </div>
    {page && <AppDetailSection kind="capabilities"><CapabilityLine title={t(`appDetails.${id}`)} line={t(`nativeOffice.${id}Description`)} /></AppDetailSection>}
    <AppDetailSection kind="status" page={page}>
      {page && <ConnectionList connector>
        <ConnectionRow icon={UserRound} title={t("appDetails.account")}
          tone={connected ? "ready" : waiting || !status && !failed ? "progress" : failed || status?.problem || configured ? "attention" : "neutral"}
          label={failed ? t("desktopDetail.attention") : !status ? t("common.checking") : connected ? t("apps.connected") : statusLabel ?? t("apps.detail.disconnected")}>
          {status?.account && <p className="break-all">{t("nativeOffice.account", { account: status.account })}</p>}
          {!connected && <p>{t(`nativeOffice.${id}Login`)}</p>}
          {connected && !status?.account && <p>{t("apps.connected")}</p>}
        </ConnectionRow>
        {status?.supported && !waiting && (configured && status.executable || pathField || status.cliInstall) && <ConnectionRow
          icon={Terminal} title={t("nativeOffice.component")} expanded={open || installing || componentIssue}
          tone={installing ? "progress" : componentIssue ? "attention" : "neutral"}
          label={installing ? t("common.checking") : componentIssue ? t("desktopDetail.attention") : undefined}>
          {configured && !status.cliInstall && status.executable && <p className="break-all">{id === "welink" ? t("welinkCli.bound", { path: status.executable }) : status.executable}</p>}
          {pathField}{controls}
        </ConnectionRow>}
        {record && <ConnectionRow icon={History} title={t("nativeOffice.connectionRecord")} tone="neutral">{record}</ConnectionRow>}
      </ConnectionList>}
      <div className={page ? "space-y-2 empty:hidden" : "ps-[52px] text-[12px] text-ink-secondary"}>
        {status && !status.supported && <p className="mt-2">{t("nativeOffice.windowsOnly")}</p>}
        {!page && status?.account && <p className="mt-1 break-all">{t("nativeOffice.account", { account: status.account })}</p>}
        {!page && id === "welink" && configured && status?.executable && !status.cliInstall && <p className="mt-1 break-all">{t("welinkCli.bound", { path: status.executable })}</p>}
        {auth && auth.state !== "ready" && <p role={["checking", "renewing"].includes(auth.state) ? "status" : "alert"} className="mt-2">{t(`nativeOffice.auth.${auth.state}`)}</p>}
        {id === "tmeet" && configured && auth?.state === "needs-login" && !waiting && <button type="button" className="ui-button ui-button-sm mt-2" disabled={busy} onClick={() => connector.connect(() => void change("POST", "/connect", {}), true)}>{t("nativeOffice.reauthorize")}</button>}
        {id !== "tmeet" && configured && auth && !waiting && ["needs-login", "account-changed"].includes(auth.state) && <button type="button" className="ui-button ui-button-sm mt-2" disabled={busy || installing || connector.checking} onClick={() => connector.connect(() => void change("POST", "/login"), true)}>{t("nativeOffice.reauthorize")}</button>}
        {configured && auth && !waiting && ["client-closed", "unavailable"].includes(auth.state) && <button type="button" className="ui-button ui-button-sm mt-2" disabled={busy} onClick={() => void change("POST", "/check")}>{t("nativeCli.rescan")}</button>}
        {(failed || status?.problem) && <p role="alert" className="mt-2 text-danger">{t(status?.problem === "missing" ? "nativeOffice.missing" : status?.problem === "needs-login" ? `nativeOffice.${id}Login` : "nativeOffice.error")}</p>}
        {!page && record && <details><summary>{t("nativeOffice.connectionRecord")}</summary>{record}</details>}
        {waiting && <div className="mt-2 flex min-w-0 flex-col gap-2"><p>{id === "tmeet" ? t(status.login?.url ? "nativeOffice.tmeetAuthorize" : "nativeOffice.tmeetPreparing") : t("nativeOffice.scan")}</p>
          {id === "tmeet" && status.login?.url && <button type="button" className="ui-button ui-button-sm self-start" onClick={() => void openExternalLink(status.login!.url!).catch(() => setFailed(true))}>{t("workbuddy.openLogin")}</button>}{id === "tmeet" && status.login?.qr && <img className="size-48 max-w-full object-contain" alt={t("nativeOffice.qr")} src={status.login.qr} />}
          {id !== "tmeet" && status.login?.qr && <pre aria-label={t("nativeOffice.qr")} className="max-w-full overflow-x-auto rounded-lg bg-white p-2 font-mono text-[8px] leading-[8px] text-black">{status.login.qr}</pre>}<button type="button" className="ui-button ui-button-sm self-start" disabled={busy} onClick={() => void change("DELETE", "/login", { id: status.login!.id })}>{t("mcp.auth.cancel")}</button></div>}
        {status?.login?.state === "failed" && <p role="alert" className="mt-2 text-danger">{t("nativeOffice.loginFailed")}</p>}
        {!page && <>
          {pathField && <details open={open || undefined} className="mt-2" onToggle={event => setOpen(event.currentTarget.open)}><summary className="cursor-pointer">{t("nativeOffice.component")}</summary>{pathField}</details>}
          {controls}
        </>}
        {!page && <details className="mt-1"><summary className="cursor-pointer">{t("hostedMcp.access")}</summary><p className="mt-2 leading-relaxed">{access}</p></details>}
      </div>
    </AppDetailSection>
    {page && <AppDetailSection kind="tips"><ConnectionTips items={id === "tmeet" ? [
      t("appDetails.meetingAuth"), t("appDetails.meetingWrite"), t("appDetails.meetingNotes"), t("appDetails.meetingDisconnect"),
    ] : access.split(/(?<=。)|(?<=\.)\s+/u).filter(Boolean)} /></AppDetailSection>}
    {confirm && configured && <AppDisconnect name={label} disabled={busy || installing || waiting}
      body={id === "tmeet" ? t("appDetails.meetingDisconnect") : id === "welink" ? t("appDetails.welinkDisconnect") : undefined}
      onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void change("DELETE"); }} />}
  </div>;
}
