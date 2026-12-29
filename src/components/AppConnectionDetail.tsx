import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, CircleAlert, CircleCheck, CircleMinus, CodeXml, Globe, Info, Monitor, Puzzle, RefreshCw, Server, SquareTerminal, type LucideIcon } from "lucide-react";
import { t } from "@/lib/i18n";
import type { PackageGate } from "./ConnectorPackage";
import "./ConnectionDetail.css";

export const connectionTemplates = {
  desktop: { icon: Monitor, name: "hub.sourceDesktop", fields: ["path","version","account","directory","launch"] },
  cli: { icon: SquareTerminal, name: "hub.sourceCli", fields: ["path","version","account","directory"] },
  web: { icon: Globe, name: "connectionDetail.website", fields: ["url","account","login"] },
  mcp: { icon: Puzzle, name: "connectionDetail.mcp", fields: ["endpoint","auth","health","tools"] },
  api: { icon: CodeXml, name: "connectionDetail.api", fields: ["endpoint","scope","test"] },
  local: { icon: Server, name: "connectionDetail.service", fields: ["endpoint","version","health"] },
} as const;
type Kind = keyof typeof connectionTemplates;
type Field = typeof connectionTemplates[Kind]["fields"][number];
type State = "ready" | "unknown" | "off" | "attention" | "neutral";
export type ConnectionWay = {
  id: string; kind: Kind; connected: boolean; attention: boolean; gate: PackageGate;
  unavailable?: boolean;
  actionLabel?: string;
  partial?: boolean;
  capabilities: { icon: LucideIcon; name: string; description: string; state: State }[];
};
export type Setting = { label: string; value: string; action?: ReactNode; path?: boolean };
const states = {
  neutral: [Info, "connectionDetail.unknown"],
  ready: [CircleCheck, "connectionDetail.ready"], unknown: [CircleAlert, "connectionDetail.unknown"],
  off: [CircleMinus, "apps.detail.disconnected"], attention: [CircleAlert, "desktopDetail.attention"],
} as const;

function Indicator({ state, compact, text }: { state: State; compact?: boolean; text?: string }) {
  const [Icon, key] = states[state];
  const label = text ?? t(compact && state === "ready" ? "apps.connected" : key);
  return <span className="cd-state" data-state={state} title={label}>
    <Icon size={16} aria-hidden="true" /><span className={compact ? "sr-only" : ""}>{label}</span>
  </span>;
}

export function SettingRow({ label, value, action, path }: Setting) {
  const split = path ? Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\")) : -1;
  return <div className="cd-setting">
    <span className="truncate text-ink-secondary" title={label}>{label}</span>
    <span className={path ? "flex min-w-0 font-mono text-[13px]" : "truncate"} title={value} tabIndex={0} dir="auto">
      {split > 0 ? <><span className="truncate">{value.slice(0, split)}</span><span className="max-w-full shrink-0 truncate">{value.slice(split)}</span></> : value}
    </span>
    {action}
  </div>;
}

export function ConnectionSettings({ kind, fields, children }: {
  kind: Kind; fields: Partial<Record<Field, Setting>>; children?: ReactNode;
}) {
  return <section className="cd-settings">
    <h4 className="mb-2 font-semibold">{t("connectionDetail.settings")}</h4>
    <div className="cd-card">
      {connectionTemplates[kind].fields.map(key => fields[key] && <SettingRow key={key} {...fields[key]} />)}
      {children}
    </div>
  </section>;
}

export function ConnectionCapability({ name, description, icon: Icon, state, label, checking, actions, onOpenDialog, children }: ConnectionWay["capabilities"][number] & {
  label?: string; checking?: boolean; actions?: ReactNode; children?: ReactNode; onOpenDialog?(): void;
}) {
  const row = <>
    <span className="cd-icon"><Icon size={19} /></span>
    <span className="min-w-0 flex-1"><strong>{name}</strong><span className="mt-1 block text-[13px] leading-5 text-ink-secondary">{description}</span></span>
    <span aria-live="polite" className="flex items-center gap-1 text-[13px] text-ink-secondary">
      {checking ? <><RefreshCw size={15} className="animate-spin" />{t("common.checking")}</>
        : onOpenDialog && state === "neutral" ? <span className="cd-state" data-state={state}>{label}</span>
        : <Indicator state={state} text={label} />}
    </span>
  </>;
  if (onOpenDialog) return <button type="button" aria-haspopup="dialog" onClick={onOpenDialog}
    className="cd-capability w-full cursor-pointer text-start focus-visible:outline-offset-[-2px]">
    {row}<ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-secondary rtl:rotate-180" />
  </button>;
  if (children === undefined) return <div className="cd-capability">{row}{actions}</div>;
  return <details className="group/capability border-t border-hairline first:border-t-0">
    <summary className="cd-capability cursor-pointer list-none focus-visible:outline-offset-[-2px]">
      {row}<ChevronDown size={16} className="shrink-0 text-ink-secondary group-open/capability:rotate-180" />
    </summary>
    <div className="space-y-2 pb-4 empty:hidden">{children}</div>
  </details>;
}

export function AppConnectionDetail({ name, icon, methods, selected, select, change, refresh, checked, pending, children, capabilities }: {
  name: string; icon: ReactNode; methods: ConnectionWay[]; selected: ConnectionWay;
  capabilities?: ReactNode;
  select(id: string): void; change(way: ConnectionWay): void; refresh?(): void; checked?: string; pending: boolean; children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const launch = useRef<HTMLDivElement>(null);
  const count = methods.filter(m => m.connected).length;
  const refreshable = methods.filter(m => m.gate.refresh && m.gate.status?.configured && (m.gate.status.installed || m.connected || m.gate.status.offline));
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!launch.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("focusin", outside); };
  }, [open]);
  const dismiss = () => { setOpen(false); trigger.current?.focus(); };
  return <div className="cd-detail">
    <div className="cd-heading">
      {icon}
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[24px] font-semibold">{name}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-secondary">
          <span className="cd-badge" data-active={count > 0}>{t(count ? methods.some(m => m.partial) ? "hub.partial" : "apps.connected" : "apps.detail.disconnected")}</span>
          {t("connectionDetail.count", { active: count, total: methods.length })}
        </div>
      </div>
      <div ref={launch} className="cd-launch" onKeyDown={e => {
        if (e.key === "Escape" && open) { e.stopPropagation(); e.preventDefault(); dismiss(); }
      }}>
        <button type="button" ref={trigger} data-connector-manager="" className="cd-action cd-primary" aria-expanded={open}
          aria-controls={id} onClick={() => setOpen(!open)}>{t("connectionDetail.manage")}<ChevronDown size={16} /></button>
        {open && <div id={id} className="cd-menu" role="group" aria-label={t("connectionDetail.manage")}>
          <div className="flex items-center justify-between pb-2"><b>{t("connectionDetail.manage")}</b>
            {!!refreshable.length && <button type="button" aria-label={t("package.refresh")} title={t("package.refresh")}
              disabled={refreshable.some(m => m.gate.busy)} className="p-2" onClick={() => refreshable.forEach(m => m.gate.refresh?.())}><RefreshCw size={16} /></button>}
          </div>
          {methods.map(m => {
            const { icon: Icon, name: key } = connectionTemplates[m.kind];
            const current = m.gate.status?.installed?.version;
            const actionLabel = m.actionLabel ?? t(m.connected ? "connectors.disconnect" : "connectionDetail.add");
            return <div className="cd-method" key={m.id} data-connection-id={m.id}>
              <div className="flex min-w-0 items-center gap-2"><Icon size={17} className="shrink-0" />
                <div className="min-w-0"><strong>{t(key)}</strong>
                  <div data-connector-note="" className="text-[12px] text-ink-secondary">{m.gate.stateNote}
                    {current && m.gate.status?.available?.version === current && !m.gate.status.offline && m.gate.installed && <> · {t("connectionDetail.latest")}</>}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">{m.gate.update}
                <button type="button" className={m.connected ? "cd-action" : "cd-action cd-primary"} data-cli-connect=""
                  disabled={pending || m.gate.checking || m.gate.busy || m.unavailable}
                  aria-label={t(key) + " · " + actionLabel}
                  onClick={() => { dismiss(); select(m.id); change(m); }}>{actionLabel}</button>
              </div>
              {!m.gate.updateUnavailable && m.gate.row && <div className="w-full">{m.gate.row}</div>}
            </div>;
          })}
          {methods.some(m => m.gate.updateUnavailable) && <p role="status" className="border-t border-hairline pt-3 text-[12px] text-ink-secondary">{t("connectionDetail.updateUnavailable")}</p>}
          {methods.some(m => m.gate.version) && <p className="border-t border-hairline pt-3 text-[12px] text-ink-secondary">{t("connectionDetail.tip")}</p>}
        </div>}
      </div>
    </div>
    <div className="cd-tabs" role="tablist" aria-label={name}>
      {methods.map((m, index) => {
        const { icon: Icon, name: key } = connectionTemplates[m.kind];
        return <button key={m.id} type="button" role="tab" id={id+m.id} aria-selected={selected.id === m.id}
          aria-controls={id+"-body"} tabIndex={selected.id === m.id ? 0 : -1}
          onClick={() => select(m.id)} onKeyDown={e => {
            const delta = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
            if (!delta && e.key !== "Home" && e.key !== "End") return;
            e.preventDefault();
            const next = methods[e.key === "Home" ? 0 : e.key === "End" ? methods.length-1 : (index+delta+methods.length)%methods.length];
            select(next.id); document.getElementById(id+next.id)?.focus();
          }}>
          <Icon size={16} />{t(key)}<Indicator compact state={m.attention ? "attention" : m.connected ? "ready" : "off"} />
        </button>;
      })}
    </div>
    <section key={selected.id} role="tabpanel" id={id+"-body"} aria-labelledby={id+selected.id} tabIndex={0}
      className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain -me-5 pe-3 sm:-me-7 sm:pe-5 pt-[22px] pb-7 [scrollbar-gutter:stable] focus-visible:outline-offset-[-2px]">
      <section data-app-detail-section="capabilities">
        <header className="mb-2 flex flex-wrap items-center justify-between gap-1">
          <h4 className="font-semibold">{t("connectionDetail.features")}</h4>
          {refresh && <button type="button" aria-label={t("connectionDetail.checkAccess")} title={t("connectionDetail.checkAccess")} disabled={pending}
            className="flex items-center gap-2 p-1 text-[13px] text-ink-secondary hover:text-ink" onClick={refresh}>
            {checked ? t("connectionDetail.checked",{time:checked}) : t("nativeCli.rescan")}<RefreshCw size={15} className={pending ? "animate-spin" : ""} />
          </button>}
        </header>
        <div className="cd-card gap-y-0!">
          {capabilities ?? selected.capabilities.map(capability => <ConnectionCapability key={capability.name} {...capability} />)}
        </div>
      </section>
      {children}
    </section>
  </div>;
}
