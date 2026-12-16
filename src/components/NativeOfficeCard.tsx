import { useEffect, useRef, useState } from "react";
import { BriefcaseBusiness, Check, MessageCircle } from "lucide-react";
import { NATIVE_OFFICE_APPS, type NativeOfficeApp, type NativeOfficeStatus } from "../../shared/native-office";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { AppBotAccess } from "./AppBotAccess";
import type { McpServerListing } from "./mcp-draft";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { CompanyCliControls } from "./CompanyCliControls";

export { NATIVE_OFFICE_APPS };
export function NativeOfficeCard({ id, refreshKey, onConnection, onOpen, page = false }: { id: NativeOfficeApp; refreshKey: number; onConnection(id: NativeOfficeApp, connected: boolean): void; onOpen?(): void; page?: boolean }) {
  const locale = useActiveLocale();
  const endpoint = `/api/native-office/${id}`, label = t(`nativeOffice.${id}`);
  const [status, setStatus] = useState<NativeOfficeStatus | null>(null), [servers, setServers] = useState<McpServerListing[]>([]);
  const [open, setOpen] = useState(false), [path, setPath] = useState(""), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const [accessFailed, setAccessFailed] = useState(false);
  const mounted = useRef(false), pending = useRef(false), version = useRef(0), login = useRef<string | undefined>(undefined);
  const active = useRef<AbortController | null>(null);
  const report = useRef(onConnection); report.current = onConnection;
  useEffect(() => {
    mounted.current = true; const controller = new AbortController(); active.current = controller; let timer: ReturnType<typeof setTimeout>, accessTimer: ReturnType<typeof setTimeout>;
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
    const pollAccess = async () => {
      const generation = version.current;
      try {
        if (!pending.current) {
          const listed = await api<{ servers: McpServerListing[] }>("/api/mcp/servers", { signal: controller.signal, timeoutMs: 15_000, background: true });
          if (!controller.signal.aborted && generation === version.current) { setServers(listed.servers); setAccessFailed(false); }
        }
      } catch { if (!controller.signal.aborted && generation === version.current) setAccessFailed(true); }
      finally { if (!controller.signal.aborted) accessTimer = setTimeout(pollAccess, 3000); }
    };
    void poll(); void pollAccess();
    return () => { mounted.current = false; controller.abort(); clearTimeout(timer); clearTimeout(accessTimer); if (login.current) void api(endpoint + "/login", { method: "DELETE", body: JSON.stringify({ id: login.current }), timeoutMs: 5000 }).catch(() => {}); };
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
  const server = servers.find(server => server.name === id), waiting = status?.login?.state === "waiting";
  const configured = status?.configured ?? status?.connected, auth = status?.auth;
  const connected = status?.connected === true && !waiting && !failed;
  const installing = !!status?.cliInstall && ["checking", "downloading", "verifying"].includes(status.cliInstall.phase);
  const state = failed ? "unavailable" : !status ? "checking" : waiting ? "authorizing" : auth?.state ?? "unavailable";
  const statusLabel = id === "welink" && (!status || configured || waiting) && !connected ? t(`nativeOffice.status.${state}`) : undefined;
  const icon = <div className={page ? "flex size-14 shrink-0 items-center justify-center rounded-2xl bg-control text-ink-secondary" : "flex size-10 shrink-0 items-center justify-center rounded-xl bg-control text-ink-secondary"}><Icon size={page ? 28 : 21} /></div>;
  if (onOpen) return <AppCatalogRow id={id} name={label} icon={icon} connected={connected} statusLabel={statusLabel} onOpen={onOpen} />;
  return <div data-app-tile={id} className={page ? "flex min-w-0 flex-col gap-5" : "flex min-w-0 flex-col rounded-xl px-2 py-2 transition-colors hover:bg-raised/40"}>
    <div className={page ? "flex items-center gap-4" : "flex items-center gap-3"}>
      {icon}
      <div className="min-w-0 flex-1"><div className="flex items-center gap-1.5"><span className={page ? "break-words text-[20px] font-semibold leading-7 text-ink" : "truncate text-[14px] font-semibold text-ink"}>{label}</span>{connected && <Check size={13} className="text-success" aria-label={t("apps.connected")} />}</div>{!page && <p className="truncate text-[13px] text-ink-secondary" title={t(`nativeOffice.${id}Description`)}>{t(`nativeOffice.${id}Description`)}</p>}</div>
      <button type="button" data-app-action={page || undefined} data-app-connect={page && !configured || undefined} className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy || installing || !status || !status.supported || waiting}
        aria-label={t(configured ? "hostedMcp.disconnect" : "hostedMcp.connect", { service: label })}
        onClick={() => void change(configured ? "DELETE" : "POST", configured ? "" : "/connect", configured ? undefined : path.trim() ? { executable: path.trim() } : {})}>{t(configured ? "connectors.disconnect" : "connectors.action.connect")}</button>
    </div>
    {page && <AppDetailSection kind="capabilities"><p>{t(`nativeOffice.${id}Description`)}</p></AppDetailSection>}
    <AppDetailSection kind="status" page={page}>
    {page && <p role="status">{!status ? t("common.checking") : connected ? t("apps.connected") : statusLabel ?? t("apps.detail.disconnected")}</p>}
    <div className={page ? "rounded-2xl border border-ink/10 p-4 text-[13px] leading-5 text-ink-secondary" : "ps-[52px] text-[12px] text-ink-secondary"}>
      {status && !status.supported && <p className="mt-2">{t("nativeOffice.windowsOnly")}</p>}
      {status?.account && <p className="mt-1 break-all">{t("nativeOffice.account", { account: status.account })}</p>}
      {id === "welink" && configured && status?.executable && !status.cliInstall && <p className="mt-1 break-all">{t("welinkCli.bound", { path: status.executable })}</p>}
      {auth && auth.state !== "ready" && <p role={["checking", "renewing"].includes(auth.state) ? "status" : "alert"} className="mt-2">{t(`nativeOffice.auth.${auth.state}`)}</p>}
      {configured && auth && !waiting && ["needs-login", "account-changed"].includes(auth.state) && <button type="button" className="ui-button ui-button-sm mt-2" disabled={busy || installing} onClick={() => void change("POST", "/login")}>{t("nativeOffice.reauthorize")}</button>}
      {configured && auth && !waiting && ["client-closed", "unavailable"].includes(auth.state) && <button type="button" className="ui-button ui-button-sm mt-2" disabled={busy} onClick={() => void change("POST", "/check")}>{t("nativeCli.rescan")}</button>}
      {(failed || status?.problem) && <p role="alert" className="mt-2 text-danger">{t(status?.problem === "missing" ? "nativeOffice.missing" : status?.problem === "needs-login" ? `nativeOffice.${id}Login` : "nativeOffice.error")}</p>}
      {accessFailed && configured && <p role="alert" className="mt-2 text-danger">{t("nativeOffice.accessError")}</p>}
      {auth && (auth.lastReadyAt || auth.lastRecovery || auth.nextRetryAt) && <details className="mt-2"><summary className="cursor-pointer">{t("nativeOffice.connectionRecord")}</summary><dl className="mt-2 space-y-1">
        {auth.lastReadyAt && <div><dt className="inline">{t("nativeOffice.lastReady")} </dt><dd className="inline">{new Date(auth.lastReadyAt).toLocaleString(locale)}</dd></div>}
        {auth.lastRecovery && <div><dt className="inline">{t("nativeOffice.lastRecovery")} </dt><dd className="inline">{t(`nativeOffice.recovery.${auth.lastRecovery.result}`)} · {new Date(auth.lastRecovery.at).toLocaleString(locale)}</dd></div>}
        {auth.nextRetryAt && <div><dt className="inline">{t("nativeOffice.nextRetry")} </dt><dd className="inline">{new Date(auth.nextRetryAt).toLocaleString(locale)}</dd></div>}
      </dl></details>}
      {waiting && <div className="mt-2 flex min-w-0 flex-col gap-2"><p>{t("nativeOffice.scan")}</p>{status.login?.qr && <pre aria-label={t("nativeOffice.qr")} className="max-w-full overflow-x-auto rounded-lg bg-white p-2 font-mono text-[8px] leading-[8px] text-black">{status.login.qr}</pre>}<button type="button" className="ui-button ui-button-sm self-start" disabled={busy} onClick={() => void change("DELETE", "/login", { id: status.login!.id })}>{t("mcp.auth.cancel")}</button></div>}
      {status?.login?.state === "failed" && <p role="alert" className="mt-2 text-danger">{t("nativeOffice.loginFailed")}</p>}
      {status?.supported && !configured && !waiting && <details open={open || undefined} className="mt-2" onToggle={event => setOpen(event.currentTarget.open)}><summary className="cursor-pointer">{t("nativeOffice.component")}</summary><p className="mt-2 leading-relaxed">{t(`nativeOffice.${id}Login`)}</p><input className="mt-2 h-8 w-full min-w-0 rounded-lg bg-inset px-2 text-[13px] text-ink" aria-label={t("nativeOffice.path")} placeholder={status.executable || `${id}-cli.exe`} value={path} disabled={busy || installing} onChange={event => setPath(event.target.value)} autoComplete="off" /></details>}
      {id === "welink" && status?.supported && !waiting && status.cliInstall && <>
        <CompanyCliControls name="WeLink CLI" path={configured ? status.executable : status.cliPath} managed={status.managed}
          state={status.cliInstall} busy={busy} action={(command, expected) => void change("POST", "/" + command, expected ? { expected } : undefined)}>
          {!configured && window.ogb?.pickWelinkCli && <button type="button" className="ui-button ui-button-sm rounded-full" disabled={busy || installing} onClick={() => void change("POST", "/cli", undefined, true)}>{t(status.cliSelectedPath ? "welinkCli.reselect" : "welinkCli.choose")}</button>}
          {!configured && status.cliSelectedPath && <button type="button" className="ui-button ui-button-sm rounded-full" disabled={busy || installing} onClick={() => void change("POST", "/cli", {})}>{t("welinkCli.reset")}</button>}
        </CompanyCliControls>
        {!configured && status.cliSelectedPath && status.cliSelectedPath !== status.cliPath && <p role="alert">{t(status.cliPath ? "welinkCli.fallback" : "welinkCli.invalidSaved")}</p>}
      </>}
      {!page && <details className="mt-1"><summary className="cursor-pointer">{t("hostedMcp.access")}</summary><p className="mt-2 leading-relaxed">{t(id === "welink" ? "nativeOffice.welinkAccess" : "nativeOffice.weclawAccess")}</p></details>}
      {configured && server && <AppBotAccess app={label} access={{ kind: "mcp", server, servers }} disabled={busy} />}
    </div>
    </AppDetailSection>
    {page && <AppDetailSection kind="tips"><p>{t(id === "welink" ? "nativeOffice.welinkAccess" : "nativeOffice.weclawAccess")}</p></AppDetailSection>}
  </div>;
}
