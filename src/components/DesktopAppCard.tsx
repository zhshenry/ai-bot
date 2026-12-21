import { type DesktopAppId } from "../../shared/desktop-apps";
import { WorkBuddyCard } from "./WorkBuddyCard";
import { CodeAICard } from "./CodeAICard";
import { DesktopPeerCard } from "./DesktopPeerCard";

const ICONS: Record<DesktopAppId, string> = {
  "officeace-desktop": "/app-logos/officeace.png",
  "codeai-desktop": "/app-logos/codeai.svg",
  "workbuddy-desktop": "/app-logos/workbuddy.png",
  "trae-cn-desktop": "/app-logos/trae-cn.png",
  "qoder-cn-desktop": "/app-logos/qoder-cn.png",
};

export function DesktopAppCard({ id, onOpen, cliConnected, onConnection, refreshKey = 0 }: { id: DesktopAppId; onOpen?(): void; cliConnected?: boolean; onConnection?(connected: boolean): void; refreshKey?: number }) {
  const icon = <div className={`${onOpen ? "size-10 rounded-xl" : "size-14 rounded-2xl"} flex shrink-0 items-center justify-center bg-control text-ink-secondary`}><img src={ICONS[id]} alt="" className="size-full object-contain" draggable={false} /></div>;
  if (id === "workbuddy-desktop") return <WorkBuddyCard cliConnected={cliConnected} icon={icon} onOpen={onOpen} onConnection={onConnection} refreshKey={refreshKey} />;
  if (id === "codeai-desktop") return <CodeAICard icon={icon} onOpen={onOpen} onConnection={onConnection} refreshKey={refreshKey} />;
  return <DesktopPeerCard cliConnected={cliConnected} id={id} icon={icon} onOpen={onOpen} onConnection={onConnection} refreshKey={refreshKey} />;
}
