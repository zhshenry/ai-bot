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
import type { WorkBuddyStatus } from "../../shared/workbuddy";
import { openExternalLink } from "@/lib/app-links";

const CAPSULE = "inline-block max-w-full rounded-full px-2.5 py-[3px] text-[12px] font-medium leading-[18px]";
const TONE_CLASS = {
  neutral: "bg-ink/[0.06] text-ink",
  progress: "bg-accent/15 text-accent-text",
  ready: "bg-success/15 text-success",
  attention: "bg-warning/15 text-warning",
  danger: "bg-danger/15 text-danger",
} as const;
type ConnectionTone = keyof typeof TONE_CLASS;

function capabilityParts(line: string): { name: string; actions: string } {
  const mark = line.indexOf(" · ");
  return mark < 0 ? { name: line, actions: "" } : { name: line.slice(0, mark), actions: line.slice(mark + 3) };
}

function CapabilityLine({ line }: { line: string }) {
  const { name, actions } = capabilityParts(line);
  return <p className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
    <span data-capability-name="" className={`${CAPSULE} bg-ink/[0.06] text-ink`}>{name}</span>
    {actions && <span className="min-w-0 text-[13px] leading-5 text-ink-secondary">{actions}</span>}
  </p>;
}

function connectionTone(failed: boolean, status: DesktopPeerStatus | null): ConnectionTone {
  if (failed) return "danger";
  if (!status) return "progress";
  if (!status.supported || status.problem || status.state === "unavailable") return "attention";
  if (status.state === "connecting") return "progress";
  if (status.state === "ready") return "ready";
  return "neutral";
}

export function DesktopPeerCard({ id, icon, onOpen, onConnection, refreshKey = 0 }: { id: DesktopPeerId; icon: ReactNode; onOpen?(): void; onConnection?(connected: boolean): void; refreshKey?: number }) {
  useActiveLocale();
  const [status, setStatus] = useState<DesktopPeerStatus | null>(null), [servers, setServers] = useState<McpServerListing[]>([]);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const report = useRef(onConnection); report.current = onConnection;
  const active = useRef<AbortController | null>(null), connecting = useRef<string | undefined>(undefined), pending = useRef(false), generation = useRef(0);
  const ownedLogin = useRef<string | undefined>(undefined);
  const endpoint = `/api/desktop-peers/${id}`, detail = !onOpen;
  useEffect(() => {
    const controller = new AbortController(); active.current = controller; generation.current++; let timer: ReturnType<typeof setTimeout>;
    setStatus(null); setServers([]); setFailed(false); setBusy(false); pending.current = false;
    const poll = async () => {
      const version = generation.current;
      try {
        if (!pending.current) {
          const value = await api<DesktopPeerStatus>(endpoint, { signal: controller.signal, background: true, timeoutMs: 25_000 });
          if (!controller.signal.aborted && version === generation.current) { setStatus(value); setFailed(false); report.current?.(value.connected || value.checkin?.connected === true); connecting.current = value.requestId; if (value.checkin?.login?.id !== ownedLogin.current) ownedLogin.current = undefined; }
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
      if (!controller.signal.aborted) { setStatus(value); connecting.current = value.requestId; report.current?.(value.connected || value.checkin?.connected === true); }
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  async function changeSignin(forceDisconnect = false) {
    const controller = active.current; if (!controller || pending.current) return;
    const signin = status?.checkin, waiting = !forceDisconnect && signin?.login?.state === "waiting", disconnect = forceDisconnect || signin?.connected === true, id = waiting ? signin!.login!.id : randomUuid();
    pending.current = true; generation.current++; setBusy(true); setFailed(false);
    if (!waiting && !disconnect) ownedLogin.current = id;
    try {
      const value = await api<WorkBuddyStatus>(`${endpoint}/checkin${disconnect ? "" : "/login"}`, { method: waiting || disconnect ? "DELETE" : "POST", body: JSON.stringify({ id }), signal: controller.signal, timeoutMs: 25_000 });
      if (controller.signal.aborted) return;
      setStatus(previous => previous ? { ...previous, configured: previous.configured || value.configured, checkin: value } : previous);
      report.current?.(value.connected || status?.connected === true);
      if (value.login?.url && !waiting && !disconnect) await openExternalLink(value.login.url);
      if (value.login?.id !== ownedLogin.current) ownedLogin.current = undefined;
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  const name = desktopPeerName(id), server = servers.find(value => value.name === id);
  const tone = connectionTone(failed, status);
  const signin = status?.checkin, signinWaiting = signin?.login?.state === "waiting";
  if (onOpen) return <AppCatalogRow id={id} name={name} icon={icon} connected={status?.connected === true || signin?.connected === true} statusLabel={status?.state === "connecting" || signinWaiting ? t("desktopPeer.connecting") : undefined} onOpen={onOpen} />;
  return <div data-app-tile={id} className="flex min-w-0 flex-col gap-5">
    <div className="flex items-center gap-4">{icon}<h3 className="min-w-0 flex-1 break-words text-[20px] font-semibold leading-7 text-ink">{name}</h3>
      <button type="button" data-app-action className="ui-button ui-button-sm shrink-0 rounded-full" disabled={busy || !status?.supported} onClick={() => void changeSignin()}>{t(signinWaiting ? "desktopPeer.cancel" : signin?.connected ? "connectors.disconnect" : "connectors.action.connect")}</button>
    </div>
    <AppDetailSection kind="capabilities"><CapabilityLine line={t("desktopPeer.sessions")} /><CapabilityLine line={t("desktopPeer.checkin")} /></AppDetailSection>
    <AppDetailSection kind="status">
    <div data-peer-checkin-status role={signin?.problem ? "alert" : "status"} className="text-[13px] leading-5 text-ink-secondary">
      <p className="font-medium text-ink">{t("desktopPeer.signin.label")}</p>
      <p className="mt-1">{t(signinWaiting ? "workbuddy.waiting" : signin?.problem ? `desktopPeer.signin.problem.${signin.problem}` : signin?.connected ? "desktopPeer.signin.ready" : "desktopPeer.signin.connect")}</p>
      {signin?.account && <p className="mt-1 break-all">{signin.account.name}</p>}
      {signinWaiting && signin?.login?.url && <button type="button" className="mt-2 text-accent-text underline" onClick={() => void openExternalLink(signin.login!.url!).catch(() => setFailed(true))}>{t("workbuddy.openLogin")}</button>}
      {signin?.configured && !signin.connected && !signinWaiting && <button type="button" className="ui-button ui-button-sm mt-2 rounded-full" disabled={busy} onClick={() => void changeSignin(true)}>{t("connectors.disconnect")}</button>}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-4"><span className="text-[13px] font-medium">{t("desktopPeer.signin.desktop")}</span><button type="button" data-peer-desktop-action className="ui-button ui-button-sm rounded-full" disabled={busy || !status?.supported} onClick={() => void change()}>{t(status?.state === "connecting" ? "desktopPeer.cancel" : status?.connected ? "connectors.disconnect" : "connectors.action.connect")}</button></div>
    <div role={failed || status?.problem ? "alert" : "status"} aria-live="polite">
      <span data-connection-tone={tone} className={`${CAPSULE} ${TONE_CLASS[tone]}`}>{failed ? t("desktopPeer.error") : !status ? t("desktopApps.checking") : !status.supported ? t("nativeOffice.windowsOnly") : status.problem ? t(`desktopPeer.problem.${status.problem}`, { version: status.version ?? "" }) : t(`desktopPeer.state.${status.state}`)}</span>
      {status?.account && <p className="mt-2 break-all text-[13px] leading-5 text-ink-secondary">{t("desktopPeer.account", { account: status.account, version: status.version ?? "" })}</p>}
    </div>
    {(status?.desktopConfigured ?? (status?.configured && !signin?.configured)) && !status?.connected && status?.state !== "connecting" && <button type="button" className="ui-button ui-button-sm self-start rounded-full" disabled={busy} onClick={() => void change(true)}>{t("connectors.disconnect")}</button>}</AppDetailSection>
    <AppDetailSection kind="tips"><ul className="list-disc space-y-2 ps-4"><li>{t("desktopPeer.signin.usage")}</li><li>{t("desktopPeer.launch")}</li><li>{t("desktopPeer.project")}</li><li>{t("desktopPeer.permission")}</li><li>{t("desktopPeer.schedule")}</li><li>{t("desktopPeer.version", { version: id === "qoder-cn-desktop" ? "0.6.9" : "3.4.25 / 3.4.33" })}</li></ul></AppDetailSection>
    {server && <AppBotAccess app={name} access={{ kind: "mcp", server, servers }} disabled={busy || !status?.connected && !signin?.connected} />}
  </div>;
}
