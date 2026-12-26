import { t } from "@/lib/i18n";

export function connectionSummary(checkin: boolean, history: boolean, control: boolean) {
  if (!checkin && !history) return;
  return [t("apps.connected"), t(checkin ? history ? control ? "desktopScope.all" : "desktopScope.partial" : "desktopScope.checkin" : control ? "desktopScope.desktop" : "desktopScope.history")].join(" · ");
}
