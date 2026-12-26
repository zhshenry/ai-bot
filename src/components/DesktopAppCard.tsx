import { type DesktopAppId } from "../../shared/desktop-apps";
import type { ReportDesktopActivity } from "@/lib/local-ai-apps";
import { WorkBuddyCard, WorkBuddyCapabilities, workBuddyTips } from "./WorkBuddyCard";
import { CodeAICard, codeAiTips } from "./CodeAICard";
import { DesktopPeerCapabilities, DesktopPeerCard, desktopPeerTips } from "./DesktopPeerCard";
import { CapabilityLine, type WayAction } from "./DesktopConnections";
import { t } from "@/lib/i18n";

const ICONS: Record<DesktopAppId, string> = {
  "officeace-desktop": "/app-logos/officeace.png",
  "codeai-desktop": "/app-logos/codeai.svg",
  "workbuddy-desktop": "/app-logos/workbuddy.png",
  "trae-cn-desktop": "/app-logos/trae-cn.png",
  "qoder-cn-desktop": "/app-logos/qoder-cn.png",
};

export function DesktopAppIcon({ id, small }: { id: DesktopAppId; small?: boolean }) {
  return <div className={`${small ? "size-10 rounded-xl" : "size-14 rounded-2xl max-sm:size-9"} flex shrink-0 items-center justify-center bg-control text-ink-secondary`}><img src={ICONS[id]} alt="" className="size-full object-contain" draggable={false} /></div>;
}

export function DesktopAppCard({ id, onOpen, cliConnected, onConnection, onActivity, refreshKey = 0, primary = false }: {
  id: DesktopAppId; onOpen?(): void; cliConnected?: boolean; onConnection?(connected: boolean): void; onActivity?: ReportDesktopActivity; refreshKey?: number;
} & WayAction) {
  const icon = <DesktopAppIcon id={id} small={!!onOpen} />;
  if (id === "workbuddy-desktop") return <WorkBuddyCard icon={icon} onOpen={onOpen} onConnection={onConnection} onActivity={onActivity} refreshKey={refreshKey} primary={primary} />;
  if (id === "codeai-desktop") return <CodeAICard icon={icon} onOpen={onOpen} onConnection={onConnection} refreshKey={refreshKey} primary={primary} />;
  return <DesktopPeerCard cliConnected={cliConnected} id={id} icon={icon} onOpen={onOpen} onConnection={onConnection} onActivity={onActivity} refreshKey={refreshKey} primary={primary} />;
}

export function DesktopAppCapabilities({ id, multi = false }: { id: DesktopAppId; multi?: boolean }) {
  if (id === "workbuddy-desktop") return <WorkBuddyCapabilities multi={multi} />;
  if (id === "codeai-desktop") return <CapabilityLine title={t("appDetails.sessions")} line={t("codeai.description")} />;
  return <DesktopPeerCapabilities id={id} />;
}

export function desktopAppTips(id: DesktopAppId): string[] {
  return id === "workbuddy-desktop" ? workBuddyTips() : id === "codeai-desktop" ? codeAiTips() : desktopPeerTips(id);
}
