import { useEffect, useState } from "react";
import { DESKTOP_APPS, type DesktopAppDiscovery, type DesktopAppId } from "../../shared/desktop-apps";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { AppCatalogRow } from "./AppCatalogRow";
import { WorkBuddyCard } from "./WorkBuddyCard";
import { CodeAICard } from "./CodeAICard";

const ICONS: Record<DesktopAppId, string> = {
  "codeai-desktop": "/app-logos/codeai.svg",
  "workbuddy-desktop": "/app-logos/workbuddy.png",
  "trae-cn-desktop": "/app-logos/trae-cn.png",
  "qoder-cn-desktop": "/app-logos/qoder-cn.png",
};

export function DesktopAppCard({ id, onOpen, onConnection, refreshKey = 0 }: { id: DesktopAppId; onOpen?(): void; onConnection?(connected: boolean): void; refreshKey?: number }) {
  useActiveLocale();
  const app = DESKTOP_APPS.find(app => app.id === id)!;
  const [discovery, setDiscovery] = useState<DesktopAppDiscovery | null>(null);
  const [scan, setScan] = useState(0), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => {
    if (onOpen || id === "workbuddy-desktop" || id === "codeai-desktop") return;
    const controller = new AbortController(); setBusy(true); setFailed(false); setDiscovery(null);
    void api<DesktopAppDiscovery>(`/api/desktop-apps/${id}`, { signal: controller.signal, background: true, timeoutMs: 10_000 })
      .then(value => { if (!controller.signal.aborted) setDiscovery(value); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [id, scan, onOpen]);
  const icon = <div className={`${onOpen ? "size-10 rounded-xl" : "size-14 rounded-2xl"} flex shrink-0 items-center justify-center bg-control text-ink-secondary`}><img src={ICONS[id]} alt="" className="size-full object-contain" draggable={false} /></div>;
  if (id === "workbuddy-desktop") return <WorkBuddyCard icon={icon} onOpen={onOpen} onConnection={onConnection} refreshKey={refreshKey} />;
  if (id === "codeai-desktop") return <CodeAICard icon={icon} onOpen={onOpen} onConnection={onConnection} refreshKey={refreshKey} />;
  if (onOpen) return <AppCatalogRow id={id} name={app.name} icon={icon} connected={false} actionLabel={t("desktopApps.pending")} onOpen={onOpen} />;
  const installations = discovery?.installations ?? [];
  return <div data-app-tile={id} className="flex min-w-0 flex-col gap-5">
    <div className="flex items-center gap-4">{icon}<h3 className="min-w-0 flex-1 break-words text-[20px] font-semibold leading-7 text-ink">{app.name}</h3>
      <button type="button" data-app-action className="ui-button ui-button-sm shrink-0 rounded-full" disabled={busy} onClick={() => setScan(value => value + 1)}>{t("nativeCli.rescan")}</button>
    </div>
    <p className="text-[13px] leading-5 text-ink-secondary">{t("desktopApps.discoveryOnly")}</p>
    <div role={failed ? "alert" : "status"} aria-live="polite" className="text-[13px] leading-5 text-ink-secondary">
      {busy ? t("desktopApps.checking") : failed ? t("desktopApps.error") : discovery?.supported === false ? t("nativeOffice.windowsOnly") : installations.length > 0 ? t("desktopApps.detected", { version: installations[0].version ?? t("desktopApps.unknownVersion") }) : t("desktopApps.missing")}
    </div>
    <div className="overflow-hidden rounded-2xl border border-ink/10 text-[13px] leading-5">
      {["sessions", "checkin"].map(kind => <div key={kind} className="flex flex-wrap items-start justify-between gap-2 border-b border-ink/10 p-4 last:border-b-0"><span className="min-w-0 flex-1 text-ink">{t(kind === "sessions" ? "desktopApps.sessions" : "desktopApps.checkin")}</span><span className="text-ink-secondary">{t("desktopApps.pending")}</span></div>)}
    </div>
    <p className="text-[13px] leading-5 text-ink-secondary">{t("desktopApps.desktopGate")}</p>
    {installations.length > 0 && <details className="text-[13px] leading-5 text-ink-secondary"><summary className="cursor-pointer">{t("desktopApps.sources", { count: installations.length })}</summary><ul className="mt-3 flex flex-col gap-3">{installations.map(installation => <li key={installation.executable} className="break-all">{installation.version && <span className="me-2">v{installation.version}</span>}{installation.executable}</li>)}</ul></details>}
  </div>;
}
