import { useContext, useId, useState, type ReactNode } from "react";
import { CheckinRecovery } from "./CheckinRecovery";
import { ProductHeading, ProductSources } from "./ProductSources";
import { CalendarCheck, Check, ChevronDown, History, Monitor, type LucideIcon } from "lucide-react";
import type { DesktopPeerStatus } from "../../shared/desktop-peer";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { ConnectorActions, ConnectorStatus } from "./ConnectorPackage";
import { ConfirmDialog } from "./ConfirmDialog";

function capabilityParts(line: string): { name: string; actions: string } {
  const mark = line.indexOf(" · ");
  return mark < 0 ? { name: line, actions: "" } : { name: line.slice(0, mark), actions: line.slice(mark + 3) };
}

export function CapabilityLine({ line, title }: { line: string; title?: string }) {
  const { name, actions } = title ? { name: title, actions: line } : capabilityParts(line);
  return <p className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
    <span data-capability-name="" className="inline-block max-w-full rounded-full px-2.5 py-[3px] text-[12px] font-medium leading-[18px] bg-ink/[0.06] text-ink">{name}</span>
    {actions && <span className="min-w-0 text-[13px] leading-5 text-ink-secondary">{actions}</span>}
  </p>;
}

export function ConnectionHeader({ name, icon, disconnect, disabled, onClick, label }: {
  name: string; icon: ReactNode; disconnect: boolean; disabled: boolean; onClick(): void; label: string;
}) {
  return <div className="flex flex-wrap items-center gap-2 sm:gap-4 max-sm:[&>:first-child]:size-9 max-sm:[&>button]:px-2! max-sm:[&>button]:text-[12px]!">
    {icon}
    <h3 className="flex-auto whitespace-nowrap text-[16px] font-semibold leading-7 text-ink sm:text-[20px]"><ProductHeading name={name} /></h3>
    <ConnectorActions><button type="button" data-app-action className={disconnect ? "bg-menu! text-ink! border-hairline! hover:bg-control!" : "ui-button ui-button-sm shrink-0 rounded-full"} disabled={disabled} onClick={onClick}>{label}</button></ConnectorActions>
  </div>;
}

export function DisconnectDialog({ name, target, disabled, onCancel, onConfirm }: {
  name: string; target: "all" | "checkin" | "desktop" | "history" | "control"; disabled: boolean; onCancel(): void; onConfirm(): void;
}) {
  return <ConfirmDialog open layer="z-[60]" title={t(`desktopDetail.disconnect.${target}`, { name })}
    body={t(`desktopDetail.disconnect.${target}Body`, { name })} confirmLabel={t(target === "all" ? "desktopScope.disconnect" : "connectors.disconnect")}
    confirmDisabled={disabled} onCancel={onCancel} onConfirm={onConfirm} />;
}

export function AppDisconnect({ name, body, disabled, onCancel, onConfirm }: {
  name: string; body?: string; disabled: boolean; onCancel(): void; onConfirm(): void;
}) {
  return <ConfirmDialog open layer="z-[60]" title={t("appDetails.disconnect", { name })}
    body={body ?? t("appDetails.disconnectBody", { name })} confirmLabel={t("connectors.disconnect")}
    confirmDisabled={disabled} onCancel={onCancel} onConfirm={onConfirm} />;
}

export function ConnectionList({ children, connector }: { children: ReactNode; connector?: boolean }) {
  const product = useContext(ProductSources);
  if (product && connector) return <div className="divide-y divide-hairline sm:ps-8">{children}<ConnectorStatus /></div>;
  return <div className="divide-y divide-hairline overflow-hidden rounded-[14px] border border-hairline bg-menu">{children}{connector && <ConnectorStatus />}</div>;
}

type Tone = "ready" | "neutral" | "progress" | "attention";

export function ConnectionRow({ group, kind, title, icon, expanded, stacked, caption, label, tone, notice, children }: {
  group?: string; title?: string; icon?: LucideIcon; expanded?: boolean; stacked?: boolean; kind?: "checkin" | "history" | "control" | "desktop"; caption?: string; label?: string; tone: Tone; notice?: ReactNode; children: ReactNode;
}) {
  const checkin = kind === "checkin";
  const Icon = icon ?? (checkin ? CalendarCheck : kind === "history" ? History : Monitor);
  return <div data-peer-checkin-status={checkin || undefined}>
    <details open={expanded || undefined} data-connection-kind={kind} name={group} className="group/connection">
      <summary className={cn("flex min-h-[53px] cursor-pointer list-none items-center gap-2 px-3 py-2 hover:bg-ink/[0.035] focus-visible:outline-offset-[-3px] max-[360px]:gap-1 max-[360px]:px-2 sm:gap-3 sm:px-4",
        stacked && "max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)_auto] max-sm:gap-y-1 max-sm:[&>svg]:row-span-2 max-sm:[&>svg]:row-start-1 max-sm:[&>svg:last-child]:col-start-3 max-sm:[&>[role=status]]:col-start-2 max-sm:[&>[role=status]]:max-w-full max-sm:[&>[role=status]]:justify-self-start")}>
        <Icon size={18} aria-hidden className="shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col gap-x-3 sm:flex-row sm:flex-wrap sm:items-baseline">
          <span className="min-w-0 [overflow-wrap:anywhere] text-[14px] font-medium text-ink">{kind ? t(kind === "desktop" ? "desktopPeer.signin.desktop" : `desktopDetail.${kind}`) : title}</span>
          {caption && <span className={checkin ? "min-w-0 truncate" : "min-w-0"} title={caption}>{caption}</span>}
        </span>
        {label && <span role="status" data-connection-tone={checkin ? undefined : tone} className={cn(
          "inline-flex max-w-[48%] items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-medium leading-[18px] max-[360px]:px-1.5",
          tone === "ready" && "bg-success/10 text-success", tone === "attention" && "bg-warning/10 text-warning",
          tone === "progress" && "bg-accent/10 text-accent-text", tone === "neutral" && "bg-ink/[0.06]",
        )}>
          {tone === "ready" && <Check size={13} strokeWidth={2.3} aria-hidden className="shrink-0 max-[360px]:hidden" />}{label}
        </span>}
        <ChevronDown size={15} aria-hidden className="shrink-0 transition-transform motion-reduce:transition-none group-open/connection:rotate-180" />
      </summary>
      <div className={kind ? "flex flex-wrap items-start justify-between gap-3 px-3 pb-4 sm:ps-[46px] sm:pe-4" : "min-w-0 space-y-2 break-words px-3 pb-3 sm:px-4"}>{children}</div>
    </details>
    {notice && <div className="px-3 pb-3 sm:ps-[46px] sm:pe-4">{notice}</div>}
  </div>;
}

export function PeerConnections({ id, protocol, status, busy, onCheckin, onDesktop, onDisconnect, loginLink }: {
  id: "trae-cn-desktop" | "qoder-cn-desktop"; protocol: string; status: DesktopPeerStatus; busy: boolean; onCheckin(): void; onDesktop(onDemand: boolean): void;
  onDisconnect(target: "desktop" | "checkin"): void; loginLink: ReactNode;
}) {
  const group = useId();
  const signin = status.checkin;
  const waiting = signin?.login?.state === "waiting";
  const connecting = status.state === "connecting";
  const desktop = status.connected || status.onDemand;
  const detected = status.installed ?? !!status.version;
  const canAdd = (status.configured || signin?.configured) && !waiting && !connecting;
  const problem = status.problem ? t(`desktopPeer.problem.${status.problem}`, { version: status.version ?? "" })
    : status.state === "unavailable" && !status.onDemand ? t("desktopPeer.state.unavailable") : null;
  const button = "ui-button ui-button-sm rounded-full";
  return <ConnectionList connector>
    <ConnectionRow group={group} kind="checkin" caption={signin?.account?.name}
      tone={waiting ? "progress" : signin?.problem ? "attention" : signin?.connected ? "ready" : "neutral"}
      label={t(waiting ? "desktopPeer.connecting" : signin?.problem ? "desktopDetail.attention" : signin?.connected ? "apps.connected" : "desktopPeer.state.disconnected")}
      notice={waiting ? <div role="status">{t("workbuddy.waiting")} {loginLink}</div> : signin?.problem && <p role="alert">{t(`desktopPeer.signin.problem.${signin.problem}`)}</p>}>
      <p className="min-w-0 flex-1 basis-48">{t(signin?.connected ? "desktopPeer.signin.ready" : "desktopPeer.signin.connect")}</p>
      {canAdd && !signin?.connected && <button type="button" className={button} disabled={busy} onClick={onCheckin}>{t(signin?.configured ? "workbuddy.reauthorize" : "desktopScope.enableCheckin")}</button>}
      {signin?.configured && <button type="button" className={button} disabled={busy || waiting || connecting} onClick={() => onDisconnect("checkin")}>{t("connectors.disconnect")}</button>}
    </ConnectionRow>
    {signin && <CheckinRecovery key={id + signin.account?.id} id={id} connected={signin.connected} busy={busy || waiting} />}
    <ConnectionRow group={group} kind="desktop" caption={status.onDemand && !problem && !connecting ? t("desktopDetail.onDemand") : undefined}
      tone={problem ? "attention" : connecting ? "progress" : desktop ? "ready" : "neutral"}
      label={t(problem ? "desktopDetail.attention" : connecting ? "desktopPeer.connecting" : status.connected ? "desktopPeer.state.ready" : status.onDemand ? "desktopDetail.authorized" : "desktopPeer.state.disconnected")}
      notice={problem ? <p role="alert">{problem}</p> : connecting && <p role="status">{t("desktopPeer.state.connecting")}</p>}>
      <div className="min-w-0 flex-1 basis-72 space-y-1 break-words">
        {status.account && <p><span className="me-2 text-ink">{t("desktopDetail.account")}</span><bdi className="break-all">{status.account}</bdi></p>}
        {status.version && <p><span className="me-2 text-ink">{t("desktopDetail.version")}</span>v{status.version}</p>}
        <p>{t("desktopPeer.version", { version: protocol })}</p>
        {canAdd && !status.onDemand && <p>{t(detected ? "desktopScope.enableHint" : "desktopScope.missing")}</p>}
      </div>
      <div className="flex max-w-full flex-wrap gap-2">
        {canAdd && !status.onDemand && <button type="button" data-enable-chats className={button} disabled={busy || !detected} onClick={() => onDesktop(true)}>{t(status.connected ? "desktopScope.control" : "desktopScope.enable")}</button>}
        <button type="button" data-peer-desktop-action className={button} disabled={busy || waiting} onClick={() => desktop && !connecting ? onDisconnect("desktop") : onDesktop(false)}>
          {t(connecting ? "desktopPeer.cancel" : desktop ? "connectors.disconnect" : "desktopScope.now")}
        </button>
      </div>
    </ConnectionRow>
  </ConnectionList>;
}

export function ConnectionTips({ items }: { items: string[] }) {
  const [more, setMore] = useState(false);
  return <>
    <ul className="list-disc space-y-1 ps-4">
      {(more ? items : items.slice(0, 2)).map(item => <li key={item}>{item}</li>)}
    </ul>
    {items.length > 2 && <button type="button" className="ms-4 inline-flex items-center gap-1 hover:text-ink" aria-expanded={more} onClick={() => setMore(!more)}>
      {t(more ? "desktopDetail.tips.less" : "desktopDetail.tips.more")}<ChevronDown size={15} aria-hidden className={cn("transition-transform motion-reduce:transition-none", more && "rotate-180")} />
    </button>}
  </>;
}
