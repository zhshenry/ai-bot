import { t } from "@/lib/i18n";

export function PairingPending() {
  return <div data-pairing-pending="" role="status" className="flex flex-col gap-1 py-2">
    <p className="text-[14px] font-medium leading-5 text-ink">{t("devicesPage.pairing.pending")}</p>
    <p className="text-[13px] leading-[18px] text-ink-secondary">{t("devicesPage.pairing.pendingLine")}</p>
  </div>;
}
