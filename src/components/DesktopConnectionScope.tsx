import { Select } from "./Select";
import { t } from "@/lib/i18n";

export type ConnectionScope = "all" | "checkin" | "desktop" | "history";

export function DesktopConnectionScope({ value, select, workbuddy, detected, disabled }: {
  value: ConnectionScope; select(value: ConnectionScope): void; workbuddy?: boolean; detected: boolean; disabled: boolean;
}) {
  return <div className="space-y-2 text-[13px] leading-5">
    <label className="flex flex-wrap items-center justify-between gap-2 font-medium text-ink">
      {t("desktopScope.label")}
      <Select className="max-w-full" size="sm" value={value} disabled={disabled} onChange={event => select(event.target.value as ConnectionScope)}>
        <option value="all" disabled={!detected}>{t("desktopScope.all")}</option>
        <option value="checkin">{t("desktopScope.checkin")}</option>
        <option value="desktop" disabled={!detected}>{t("desktopScope.desktop")}</option>
        {workbuddy && <option value="history" disabled={!detected}>{t("desktopScope.history")}</option>}
      </Select>
    </label>
    <p className="text-ink-secondary">{t(!detected ? "desktopScope.missing" : value === "checkin" ? "desktopScope.checkinHint" : value === "history" ? "desktopScope.historyHint" : workbuddy ? "desktopScope.wbHint" : value === "desktop" ? "desktopScope.peerOnly" : "desktopScope.peerHint")}</p>
  </div>;
}

export function connectionSummary(checkin: boolean, history: boolean, control: boolean) {
  if (!checkin && !history) return;
  return [t("apps.connected"), t(checkin ? history ? control ? "desktopScope.all" : "desktopScope.partial" : "desktopScope.checkin" : control ? "desktopScope.desktop" : "desktopScope.history")].join(" · ");
}
