import type { ButtonHTMLAttributes, ReactNode } from "react";
import { createContext, useContext, useEffect } from "react";
import { Check, CircleAlert, CircleArrowUp, CircleDashed } from "lucide-react";
import { t } from "@/lib/i18n";

export const CatalogIssues = createContext<((id: string, needsAttention: boolean) => void) | null>(null);
export const CatalogUpdates = createContext<ReadonlySet<string>>(new Set());
export const CatalogQuotaAlerts = createContext<ReadonlyMap<string, "warning" | "danger">>(new Map());

export function appCaption(id: string) {
  if (id.startsWith("cli-")) return t(id.endsWith("-desktop") ? "hub.desktop" : "hub.cli");
  switch (id) {
    case "weixin": return t("hub.weixin");
    case "qq": return t("hub.qq");
    case "feishu": return t("hub.feishu");
    case "gmail": return t("hub.gmail");
    case "email": return t("hub.email");
    case "github": return t("hub.github");
    case "mcd": return t("hub.mcd");
    case "luckin": return t("hub.luckin");
    case "amap": return t("hub.amap");
    case "amap-ride": return t("hub.amap-ride");
    case "didi": return t("hub.didi");
    case "codehub": return t("hub.codehub");
    case "tmeet": return t("hub.tmeet");
    case "welink": return t("hub.welink");
    case "weclaw": return t("hub.weclaw");
    case "codeai-desktop": return t("hub.codeai-desktop");
    case "officeace-desktop": return t("hub.officeace-desktop");
    case "workbuddy-desktop": return t("hub.workbuddy-desktop");
    case "qoder-cn-desktop": return t("hub.qoder-cn-desktop");
    case "trae-cn-desktop": return t("hub.trae-cn-desktop");
    default: return "";
  }
}

export function AppCatalogRow({ id, name, icon, connected, onOpen, actionLabel, statusLabel, attention = false, partial, externalState, caption, ...attributes }: {
  id: string; name: string; icon: ReactNode; connected: boolean; onOpen(): void; actionLabel?: string; statusLabel?: string;
  externalState?: "attention" | "connected" | "disabled"; attention?: boolean; partial?: boolean; caption?: string;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const report = useContext(CatalogIssues);
  const update = useContext(CatalogUpdates).has(id);
  const quotaAlert = useContext(CatalogQuotaAlerts).get(id);
  useEffect(() => {
    if (!report || !attention) return;
    report(id, true);
    return () => report(id, false);
  }, [report, id, attention]);
  const hint = caption ?? appCaption(id);
  return <button {...attributes} type="button" data-app-tile={id} data-app-summary onClick={onOpen}
    className="flex min-h-16 w-full min-w-0 items-center gap-3 rounded-2xl px-2 py-3 text-start transition-colors hover:bg-raised/60 focus-visible:outline-2 focus-visible:outline-focus">
    {icon}
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-[14px] font-semibold leading-5 text-ink" title={name}>{name}</span>
        {quotaAlert && (
          <span
            data-quota-alert={quotaAlert}
            title={t(quotaAlert === "danger" ? "localAi.quota.alertDanger" : "localAi.quota.alertWarning")}
            aria-label={t(quotaAlert === "danger" ? "localAi.quota.alertDanger" : "localAi.quota.alertWarning")}
            className={`size-2 shrink-0 rounded-full ${quotaAlert === "danger" ? "bg-danger" : "bg-warning"}`}
          />
        )}
        {update && !externalState && <CircleArrowUp size={14} className="shrink-0 text-accent-text" aria-label={t("hub.updates")} />}
      </span>
      {hint && <span className="truncate text-[12px] leading-[18px] text-ink-secondary" title={hint}>{hint}</span>}
    </span>
    {externalState === "attention" || (attention && report) ? <span className="inline-flex shrink-0 items-center gap-1 text-[13px] text-warning"><CircleAlert size={14} />{t("hub.attention")}</span>
    : partial && report ? <span className="inline-flex shrink-0 items-center gap-1 text-[13px] text-ink-secondary" title={statusLabel}><CircleDashed size={14} />{t("hub.partial")}</span>
    : connected || statusLabel ? <span role={statusLabel ? "status" : undefined} className="inline-flex shrink-0 items-center gap-1.5 text-[13px] leading-5 text-ink-secondary">
      {connected && <Check size={14} className="text-success" aria-hidden="true" />}{connected && report ? t("apps.connected") : statusLabel ?? t("apps.connected")}
    </span> : <span className="inline-flex h-7 min-w-[64px] shrink-0 items-center justify-center rounded-full bg-control/80 px-3 text-[13px] font-medium leading-5 text-ink">{actionLabel ?? t("connectors.action.connect")}</span>}
  </button>;
}
