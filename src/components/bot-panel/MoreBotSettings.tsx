import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { AccessSection } from "../bot-settings/AccessSection";
import { CheckWorkSetting } from "../bot-settings/CheckWorkSetting";
import { PermissionsSection } from "../bot-settings/PermissionsSection";
import { VoiceSection } from "../bot-settings/VoiceSection";
import { HistorySection } from "../bot-settings/HistorySection";
import { HistoryRollbackDialog, useBotHistory } from "../bot-settings/useBotOverview";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { HeavyBotRow } from "./HeavyBotRow";

export function MoreBotSettings({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  const history = useBotHistory(bot, true);
  return <div data-panel-more="" className="flex min-w-0 flex-col gap-4">
      <HeavyBotRow bot={bot} />
      <CheckWorkSetting bot={bot} />
      <PermissionsSection bot={bot} derived={derived} parts={["outbound"]} />
      <AccessSection bot={bot} derived={derived} parts={["tools", "teamFiles", "webhooks"]} />
      <VoiceSection bot={bot} derived={derived} notifications={false} />
      <section data-bot-settings-section="history">
        <h3 className="mb-2 text-[13px] font-medium text-ink">{t("botPanel.page.history")}</h3>
        {history.error && history.rows === null ? <p role="alert" className="text-[13px] text-danger">{t("botSettings.historyFailed")}</p> : <HistorySection bot={bot} rows={history.rows} refreshError={history.error} onRollback={history.requestRollback} rollingBack={history.rollingBack || !history.revision} />}
      </section>
      <HistoryRollbackDialog history={history} />
  </div>;
}
