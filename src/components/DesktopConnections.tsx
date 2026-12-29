import { useContext, useState, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { LocalLayout } from "./LocalConnectionDetail";
import { ServiceSettings } from "./ServiceConnectionDetail";
import { CheckinRecovery } from "./CheckinRecovery";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import type { DesktopPeerStatus } from "../../shared/desktop-peer";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConnectorActions, ConnectorStatus, useConnectorPackage } from "./ConnectorPackage";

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

export type ConnectionTone = "ready" | "neutral" | "progress" | "attention" | "danger";

/** `primary`: the detail's one filled action, on the first way that can still connect. */
export type WayAction = { primary?: boolean };

export const ROW_BUTTON = "ui-button ui-button-xs shrink-0 whitespace-nowrap";
export const ROW_BUTTON_PRIMARY = ROW_BUTTON + " connection-primary";

// A click inside a <summary> toggles its <details> in every browser, so a control there opts out.
const keepRow = (event: MouseEvent) => event.preventDefault();

export function ConnectionPill({ label, tone }: { label: string; tone: ConnectionTone }) {
  return <span role="status" data-connection-tone={tone} className={cn(
    "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-medium leading-[18px]",
    tone === "ready" && "bg-success/10 text-success", tone === "attention" && "bg-warning/10 text-warning",
    tone === "progress" && "bg-accent/10 text-accent-text", tone === "neutral" && "bg-ink/[0.06] text-ink",
    tone === "danger" && "bg-danger/15 text-danger",
  )}>
    {tone === "ready" && <Check size={13} strokeWidth={2.3} aria-hidden className="shrink-0" />}{label}
  </span>;
}

export function ConnectionHeader({ name, icon, sub, action }: { name: string; icon: ReactNode; sub?: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-4">
    {icon}
    <div className="min-w-0 flex-auto">
      <h3 className="whitespace-nowrap text-[16px] font-semibold leading-7 text-ink sm:text-[20px]">{name}</h3>
      {sub && <p className="text-[12px] leading-5 text-ink-secondary">{sub}</p>}
    </div>
    {action}
  </div>;
}

export function HeroAction({ quiet, connect, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { quiet?: boolean; connect?: boolean }) {
  return <button type="button" data-app-action data-app-hero-action data-hero-quiet={quiet || undefined}
    data-app-connect={connect || undefined} {...props} />;
}

export function RowAction({ primary, quiet, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & WayAction & { quiet?: boolean }) {
  return <button type="button" data-app-action className={cn(primary ? ROW_BUTTON_PRIMARY : ROW_BUTTON, quiet && "border-hairline bg-menu hover:bg-control")} {...props} />;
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

export function ConnectionList({ children }: { children: ReactNode }) {
  return <div data-connection-card="">{children}</div>;
}

export function ConnectionBlock({ kind, id, title, icon, sub, label, tone, actions, connector, notice, expanded = true, children }: {
  kind?: string; id?: string; title: string; icon: LucideIcon; sub?: string;
  label?: string; tone?: ConnectionTone; actions?: ReactNode;
  /** `connector`: the detail's connector update, menu and state line live on this block. */
  connector?: boolean; notice?: ReactNode; expanded?: boolean; children?: ReactNode;
}) {
  const gate = useConnectorPackage();
  const layout = useContext(LocalLayout);
  const service = useContext(ServiceSettings);
  if ((layout || service) && connector) return <div data-connection-block="" data-connection-block-kind={kind} data-connection-id={id}>
    {service && <div className="connection-block-head">
      <div className="min-w-0 flex-1"><strong>{title}</strong>
        {sub && <div className="truncate text-[12px] text-ink-secondary" title={sub}>{sub}</div>}
      </div>
      {label && <ConnectionPill label={label} tone={tone ?? "neutral"} />}{actions}
    </div>}
    {notice && <div className="connection-row-notice">{notice}</div>}
    <div className="connection-block-body">{children}</div>
  </div>;
  const Icon = icon;
  const line = [sub, connector ? gate.stateNote : undefined].filter(Boolean).join(" · ");
  return <details open={expanded || undefined} data-connection-block data-connection-block-kind={kind} data-connection-id={id} className="group/connection">
    <summary className="connection-block-head focus-visible:outline-offset-[-3px]">
      <span className="connection-block-toggle">
        <Icon size={18} aria-hidden className="shrink-0 text-ink-secondary" />
        <span className="connection-block-text">
          <span className="connection-block-line">
            <span className="connection-block-title">{title}</span>
            {label && <ConnectionPill label={label} tone={tone ?? "neutral"} />}
          </span>
          {line && <span className="connection-block-sub" title={line}>{sub}{connector && gate.stateNote && <>{sub && " · "}<span data-connector-note>{gate.stateNote}</span></>}</span>}
        </span>
      </span>
      {(actions || connector) && <span data-package-actions={connector || undefined} className="connection-block-actions" onClick={keepRow}>
        {connector ? <ConnectorActions plain>{actions}</ConnectorActions> : actions}
      </span>}
      <span className="connection-chevron"><ChevronDown size={15} aria-hidden /></span>
    </summary>
    <div className="connection-block-body">
      {connector && <ConnectorStatus />}
      {notice && <div className="px-3 pt-1 text-[13px] leading-5 text-ink-secondary">{notice}</div>}
      {children}
    </div>
  </details>;
}

export function ConnectionRow({ kind, title, caption, label, tone, notice, expanded = false, children }: {
  kind?: "checkin" | "history" | "control" | "desktop"; title?: string; caption?: string; label?: string; tone: ConnectionTone;
  notice?: ReactNode; expanded?: boolean; children?: ReactNode;
}) {
  return <div data-peer-checkin-status={kind === "checkin" || undefined} data-connection-kind={kind} data-connection-row>
    <details open={expanded || undefined} className="group/connection">
      <summary className="connection-row-head focus-visible:outline-offset-[-3px]">
        <span className="connection-row-text">
          <span className="connection-row-title">{kind ? t(kind === "desktop" ? "desktopPeer.signin.desktop" : `desktopDetail.${kind}`) : title}</span>
          {caption && <span className="connection-row-caption" title={caption}>{caption}</span>}
        </span>
        {label && <ConnectionPill label={label} tone={tone} />}
        <span className="connection-chevron"><ChevronDown size={15} aria-hidden /></span>
      </summary>
      <div className="connection-row-body">{children}</div>
    </details>
    {notice && <div className="connection-row-notice">{notice}</div>}
  </div>;
}

export function ConnectionValue({ label, sub, mono, tone, actions, control, className, data, children }: {
  label: string; sub?: ReactNode; mono?: boolean; tone?: "attention"; actions?: ReactNode; control?: boolean;
  className?: string; data?: Record<string, string>; children?: ReactNode;
}) {
  return <div className="connection-value" {...data}>
    <span className="connection-value-label">{label}</span>
    {control
      ? <span className={cn("connection-value-control", className)}>{children}{sub && <span className="connection-sub"> · {sub}</span>}</span>
      : <span className={cn("connection-value-text", className)} data-mono={mono || undefined} data-tone={tone}>
        {children}{sub && <span className="connection-sub"> · {sub}</span>}
      </span>}
    {actions && <span className="connection-value-actions">{actions}</span>}
  </div>;
}

export function PeerConnections({ id, protocol, status, busy, onCheckin, onDesktop, onDisconnect, loginLink }: {
  id: "trae-cn-desktop" | "qoder-cn-desktop"; protocol: string; status: DesktopPeerStatus; busy: boolean; onCheckin(): void;
  onDesktop(onDemand: boolean): void; onDisconnect(target: "desktop" | "checkin"): void; loginLink: ReactNode;
}) {
  const signin = status.checkin;
  const waiting = signin?.login?.state === "waiting";
  const connecting = status.state === "connecting";
  const desktop = status.connected || status.onDemand;
  const detected = status.installed ?? !!status.version;
  const problem = status.problem ? t(`desktopPeer.problem.${status.problem}`, { version: status.version ?? "" })
    : status.state === "unavailable" && !status.onDemand ? t("desktopPeer.state.unavailable") : null;
  return <>
    <ConnectionRow kind="checkin" caption={signin?.account?.name}
      tone={waiting ? "progress" : signin?.problem ? "attention" : signin?.connected ? "ready" : "neutral"}
      label={t(waiting ? "desktopPeer.connecting" : signin?.problem ? "desktopDetail.attention" : signin?.connected ? "apps.connected" : "desktopPeer.state.disconnected")}
      notice={waiting ? <p role="status">{t("workbuddy.waiting")} {loginLink}</p> : signin?.problem && <p role="alert" className="connection-lead" data-tone="attention">{t(`desktopPeer.signin.problem.${signin.problem}`)}</p>}>
      <p className="connection-lead">{t(signin?.connected ? "desktopPeer.signin.ready" : "desktopPeer.signin.connect")}</p>
      <p>{t("desktopScope.peerHint")}</p>
      <div className="connection-acts">
        {!signin?.connected && !waiting && !connecting && <button type="button" className={ROW_BUTTON} disabled={busy} onClick={onCheckin}>{t(signin?.configured ? "workbuddy.reauthorize" : "desktopScope.enableCheckin")}</button>}
        {signin?.configured && <button type="button" className={ROW_BUTTON} disabled={busy || waiting || connecting} onClick={() => onDisconnect("checkin")}>{t("connectors.disconnect")}</button>}
      </div>
    </ConnectionRow>
    {signin && <CheckinRecovery key={id + signin.account?.id} id={id} connected={signin.connected} busy={busy || waiting} />}
    <ConnectionRow kind="desktop" caption={status.onDemand && !problem && !connecting ? t("desktopDetail.onDemand") : status.account}
      tone={problem ? "attention" : connecting ? "progress" : desktop ? "ready" : "neutral"}
      label={t(problem ? "desktopDetail.attention" : connecting ? "desktopPeer.connecting" : status.connected ? "desktopPeer.state.ready" : status.onDemand ? "desktopDetail.authorized" : "desktopPeer.state.disconnected")}
      notice={problem ? <p role="alert" className="connection-lead" data-tone="attention">{problem}</p> : connecting && <p role="status">{t("desktopPeer.state.connecting")}</p>}>
      <p className="connection-lead">{t(desktop ? "desktopScope.enableHint" : "desktopScope.peerOnly")}</p>
      {status.account && <p>{t("desktopPeer.account", { account: status.account, version: status.version ?? "" })}</p>}
      <p>{t("desktopPeer.version", { version: protocol })}</p>
      <div className="connection-acts">
        {!status.onDemand && !waiting && !connecting && <button type="button" data-enable-chats className={ROW_BUTTON} disabled={busy || !detected} onClick={() => onDesktop(true)}>{t(status.connected ? "desktopScope.control" : "desktopScope.enable")}</button>}
        <button type="button" data-peer-desktop-action className={ROW_BUTTON} disabled={busy || waiting} onClick={() => desktop && !connecting ? onDisconnect("desktop") : onDesktop(false)}>
          {t(connecting ? "desktopPeer.cancel" : desktop ? "connectors.disconnect" : "desktopScope.now")}
        </button>
      </div>
    </ConnectionRow>
  </>;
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
