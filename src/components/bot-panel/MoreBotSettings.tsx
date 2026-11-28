import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { AccessSection } from "../bot-settings/AccessSection";
import { CheckWorkSetting } from "../bot-settings/CheckWorkSetting";
import { PermissionsSection } from "../bot-settings/PermissionsSection";
import { VoiceSection } from "../bot-settings/VoiceSection";
import { HistorySection } from "../bot-settings/HistorySection";
import { HistoryRollbackDialog, useBotHistory } from "../bot-settings/useBotOverview";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";

export function MoreBotSettings({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  const [open, setOpen] = useState(false);
  const history = useBotHistory(bot, open);
  return <details data-panel-card="more" className="mt-4 rounded-xl bg-ink/[0.03]" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-3 text-[14px] font-medium text-ink marker:hidden">
      <ChevronRight aria-hidden="true" size={15} className={open ? "rotate-90" : undefined} />{t("botPanel.moreSettings")}
    </summary>
    {open && <div className="flex min-w-0 flex-col gap-4 p-3 pt-0">
      <CheckWorkSetting bot={bot} />
      <PermissionsSection bot={bot} derived={derived} parts={["outbound"]} />
      <AccessSection bot={bot} derived={derived} parts={["tools", "teamFiles", "webhooks"]} />
      <VoiceSection bot={bot} derived={derived} notifications={false} />
      <section data-bot-settings-section="history">
        <h3 className="mb-2 text-[13px] font-medium text-ink">{t("botPanel.page.history")}</h3>
        {history.error && history.rows === null ? <p role="alert" className="text-[13px] text-danger">{t("botSettings.historyFailed")}</p> : <HistorySection bot={bot} rows={history.rows} refreshError={history.error} onRollback={history.requestRollback} rollingBack={history.rollingBack || !history.revision} />}
      </section>
      <HistoryRollbackDialog history={history} />
    </div>}
  </details>;
}
