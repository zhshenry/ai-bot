import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Check } from "lucide-react";
import { t } from "@/lib/i18n";

export function AppCatalogRow({ id, name, icon, connected, onOpen, actionLabel, statusLabel, ...attributes }: {
  id: string; name: string; icon: ReactNode; connected: boolean; onOpen(): void; actionLabel?: string; statusLabel?: string;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...attributes} type="button" data-app-tile={id} data-app-summary onClick={onOpen}
    className="flex min-h-16 w-full min-w-0 items-center gap-3 rounded-2xl px-2 py-3 text-start transition-colors hover:bg-raised/60 focus-visible:outline-2 focus-visible:outline-focus">
    {icon}
    <span className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-5 text-ink" title={name}>{name}</span>
    {connected || statusLabel ? <span role={statusLabel ? "status" : undefined} className="inline-flex shrink-0 items-center gap-1.5 text-[13px] leading-5 text-ink-secondary">
      {connected && <Check size={14} className="text-success" aria-hidden="true" />}{statusLabel ?? t("apps.connected")}
    </span> : <span className="inline-flex h-7 min-w-[64px] shrink-0 items-center justify-center rounded-full bg-control/80 px-3 text-[13px] font-medium leading-5 text-ink">{actionLabel ?? t("connectors.action.connect")}</span>}
  </button>;
}
