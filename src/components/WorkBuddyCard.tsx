import { useEffect, useRef, useState, type ReactNode } from "react";
import type { WorkBuddyStatus } from "../../shared/workbuddy";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { openExternalLink } from "@/lib/app-links";
import { useActiveLocale } from "@/lib/use-active-locale";
import { randomUuid } from "@/lib/random-uuid";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { AppBotAccess } from "./AppBotAccess";
import type { McpServerListing } from "./mcp-draft";
import type { WorkBuddyLocalStatus } from "../../shared/workbuddy-local";

export function WorkBuddyCard({ icon, onOpen, onConnection, refreshKey = 0 }: { icon: ReactNode; onOpen?(): void; onConnection?(connected: boolean): void; refreshKey?: number }) {
  useActiveLocale();
  const [status, setStatus] = useState<WorkBuddyStatus | null>(null), [servers, setServers] = useState<McpServerListing[]>([]);
  const [local, setLocal] = useState<WorkBuddyLocalStatus | null>(null);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const active = useRef<AbortController | null>(null), ownedLogin = useRef<string | null>(null), pending = useRef(false), version = useRef(0);
  const ownedControl = useRef<string | null>(null);
  const report = useRef(onConnection); report.current = onConnection;
  const detail = !onOpen;
  useEffect(() => {
    const controller = new AbortController(); active.current = controller; pending.current = false; version.current++; setBusy(false); let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const generation = version.current;
      try {
        if (!pending.current) {
          const [next, desktop, listed] = await Promise.all([
            api<WorkBuddyStatus>("/api/workbuddy", { signal: controller.signal, background: true, timeoutMs: 25_000 }),
            api<WorkBuddyLocalStatus>("/api/workbuddy/desktop", { signal: controller.signal, background: true }),
            detail ? api<{ servers: McpServerListing[] }>("/api/mcp/servers", { signal: controller.signal, background: true }) : Promise.resolve(null),
          ]);
          if (!controller.signal.aborted && generation === version.current) { setStatus(next); setLocal(desktop); if (listed) setServers(listed.servers); setFailed(false); report.current?.(next.connected || desktop.connected); if (next.login?.id !== ownedLogin.current) ownedLogin.current = null; if (!desktop.control?.starting) ownedControl.current = null; }
        }
      } catch { if (!controller.signal.aborted) { setFailed(true); report.current?.(false); } }
      finally { if (!controller.signal.aborted) timer = setTimeout(poll, detail ? 3000 : 30_000); }
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); if (ownedLogin.current) void api("/api/workbuddy/login", { method: "DELETE", body: JSON.stringify({ id: ownedLogin.current }), timeoutMs: 5000 }).catch(() => {}); ownedLogin.current = null; if (ownedControl.current) void api("/api/workbuddy/desktop/control", { method: "DELETE", body: JSON.stringify({ id: ownedControl.current }), timeoutMs: 5000 }).catch(() => {}); ownedControl.current = null; };
  }, [detail, refreshKey]);
  async function change(action: "connect" | "cancel" | "disconnect" | "check") {
    const controller = active.current; if (!controller || pending.current) return;
    const id = action === "connect" ? randomUuid() : status?.login?.id;
    if (action === "connect") ownedLogin.current = id!;
    pending.current = true; version.current++; setBusy(true); setFailed(false);
    try {
      const login = action === "connect" || action === "cancel";
      const next = await api<WorkBuddyStatus>(`/api/workbuddy${login ? "/login" : action === "check" ? "/check" : ""}`, { method: action === "connect" || action === "check" ? "POST" : "DELETE", ...(login ? { body: JSON.stringify({ id }) } : {}), signal: controller.signal, timeoutMs: 25_000 });
      if (controller.signal.aborted) return;
      setStatus(next); report.current?.(next.connected || local?.connected === true);
      if (action !== "connect") ownedLogin.current = null;
      if (next.login?.url && action === "connect") await openExternalLink(next.login.url);
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  async function changeLocal() {
    const controller = active.current; if (!controller || pending.current) return;
    pending.current = true; version.current++; setBusy(true);
    try {
      const next = await api<WorkBuddyLocalStatus>("/api/workbuddy/desktop", { method: local?.connected ? "DELETE" : "POST", body: JSON.stringify({}), signal: controller.signal });
      if (controller.signal.aborted) return;
      setLocal(next); report.current?.(next.connected || status?.connected === true);
      const listed = await api<{ servers: McpServerListing[] }>("/api/mcp/servers", { signal: controller.signal }); if (!controller.signal.aborted) setServers(listed.servers);
    } catch (error) { if (!controller.signal.aborted) { const problem = (error as { body?: { problem?: WorkBuddyLocalStatus["problem"] } })?.body?.problem; setLocal(previous => ({ supported: previous?.supported ?? true, configured: previous?.configured ?? false, connected: false, problem: problem ?? "history" })); report.current?.(status?.connected === true); } }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  async function changeControl() {
    const controller = active.current; if (!controller || pending.current) return;
    const connecting = !local?.control?.connected && !local?.control?.starting;
    const id = connecting ? randomUuid() : local?.control?.requestId;
    if (connecting) ownedControl.current = id!;
    pending.current = true; version.current++; setBusy(true);
    try {
      if (connecting && !local?.connected) await api("/api/workbuddy/desktop", { method: "POST", body: JSON.stringify({}), signal: controller.signal });
      const next = await api<WorkBuddyLocalStatus>("/api/workbuddy/desktop/control", { method: connecting ? "POST" : "DELETE", body: JSON.stringify(id ? { id } : {}), signal: controller.signal });
      if (controller.signal.aborted) return;
      setLocal(next); if (!next.control?.starting) ownedControl.current = null;
      report.current?.(next.connected || status?.connected === true);
      const listed = await api<{ servers: McpServerListing[] }>("/api/mcp/servers", { signal: controller.signal }); if (!controller.signal.aborted) setServers(listed.servers);
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  if (onOpen) return <AppCatalogRow id="workbuddy-desktop" name="WorkBuddy" icon={icon} connected={status?.connected === true || local?.connected === true} actionLabel={t("connectors.action.connect")} onOpen={onOpen} />;
  const waiting = status?.login?.state === "waiting", server = servers.find(server => server.name === "workbuddy"), localServer = servers.find(server => server.name === "workbuddy-desktop");
  return <div data-app-tile="workbuddy-desktop" className="flex min-w-0 flex-col gap-5">
    <div className="flex items-center gap-4">{icon}<h3 className="min-w-0 flex-1 break-words text-[20px] font-semibold leading-7 text-ink">WorkBuddy</h3>
      <button type="button" data-app-action className="ui-button ui-button-sm shrink-0 rounded-full" disabled={busy || !status?.supported} onClick={() => void change(waiting ? "cancel" : status?.connected ? "disconnect" : "connect")}>{t(waiting ? "common.cancel" : status?.connected ? "connectors.disconnect" : status?.configured ? "workbuddy.reauthorize" : "connectors.action.connect")}</button>
    </div>
    <AppDetailSection kind="capabilities"><p>{t("workbuddy.description")}</p></AppDetailSection>
    <AppDetailSection kind="status">
    <div role={failed || status?.problem ? "alert" : "status"} aria-live="polite" className="text-[13px] leading-5 text-ink-secondary">
      {failed ? t("workbuddy.error") : !status ? t("desktopApps.checking") : !status.supported ? t("nativeOffice.windowsOnly") : waiting ? t("workbuddy.waiting") : status.problem ? t(`workbuddy.problem.${status.problem}`) : status.connected ? t("workbuddy.connected", { account: status.account?.name ?? status.account?.id ?? "" }) : t("workbuddy.signIn")}
      {status?.account && <div className="mt-1 break-all text-ink">{status.account.id}</div>}
      {waiting && status?.login?.url && <button type="button" className="mt-2 text-accent-text underline" onClick={() => void openExternalLink(status.login!.url!).catch(() => setFailed(true))}>{t("workbuddy.openLogin")}</button>}
    </div>
    <div className="overflow-hidden rounded-2xl border border-ink/10 text-[13px] leading-5">
      <div className="flex flex-wrap justify-between gap-2 border-b border-ink/10 p-4"><span>{t("desktopApps.checkin")}</span><span className="text-ink-secondary">{status?.checkin ? t(`workbuddy.checkin.${status.checkin.status}`) : t("workbuddy.signIn")}</span></div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/10 p-4"><span>{t("workbuddy.local.read")}</span><button type="button" data-workbuddy-local-action className="ui-button ui-button-sm rounded-full" disabled={busy || !local?.supported} onClick={() => void changeLocal()}>{t(local?.connected ? "connectors.disconnect" : "connectors.action.connect")}</button></div>
      <div className="flex flex-wrap items-center justify-between gap-2 p-4"><span>{t("workbuddy.local.control")}</span><button type="button" data-workbuddy-control-action className="ui-button ui-button-sm rounded-full" disabled={busy || !local?.supported} onClick={() => void changeControl()}>{t(local?.control?.starting ? "common.cancel" : local?.control?.connected ? "connectors.disconnect" : "connectors.action.connect")}</button></div>
    </div>
    <div data-workbuddy-local-status className="text-[13px] leading-5 text-ink-secondary" role={local?.problem ? "alert" : "status"}>{local?.problem ? t(`workbuddy.local.problem.${local.problem}`) : t(local?.connected ? "workbuddy.local.connected" : "workbuddy.local.usage")}{local?.connected && local.account && <span className="mt-1 block break-all text-ink">{local.account}</span>}</div>
    <div data-workbuddy-control-status className="text-[13px] leading-5 text-ink-secondary" role={local?.control?.problem ? "alert" : "status"}>{t(local?.control?.starting ? "workbuddy.control.starting" : local?.control?.connected ? "workbuddy.control.connected" : local?.control?.problem ? `workbuddy.control.problem.${local.control.problem}` : "workbuddy.control.usage")}</div>
    {localServer && <AppBotAccess app={t("workbuddy.local.access")} access={{ kind: "mcp", server: localServer, servers }} disabled={busy || !local?.connected} />}
    {status?.configured && <div className="flex flex-wrap gap-3"><button type="button" className="ui-button ui-button-sm rounded-full" disabled={busy || waiting} onClick={() => void change("check")}>{t("workbuddy.refresh")}</button>{!status.connected && <button type="button" className="ui-button ui-button-sm rounded-full" disabled={busy || waiting} onClick={() => void change("disconnect")}>{t("connectors.disconnect")}</button>}</div>}
    {server && <AppBotAccess app="WorkBuddy" access={{ kind: "mcp", server, servers }} disabled={busy || !status?.connected} />}
    </AppDetailSection>
    <AppDetailSection kind="tips"><p data-checkin-authorization>{t("workbuddy.usage")}</p></AppDetailSection>
  </div>;
}
