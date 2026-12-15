import type { Bot } from "@/state/store";
import { AccessSection } from "../bot-settings/AccessSection";
import { CheckWorkSetting } from "../bot-settings/CheckWorkSetting";
import { PermissionsSection } from "../bot-settings/PermissionsSection";
import { VoiceSection } from "../bot-settings/VoiceSection";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { HeavyBotRow } from "./HeavyBotRow";

export function MoreBotSettings({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  return <div data-panel-more="" className="flex min-w-0 flex-col gap-4">
      <HeavyBotRow bot={bot} />
      <CheckWorkSetting bot={bot} />
      <PermissionsSection bot={bot} derived={derived} parts={["outbound"]} />
      <AccessSection bot={bot} derived={derived} parts={["tools", "teamFiles", "webhooks"]} />
      <VoiceSection bot={bot} derived={derived} notifications={false} />
  </div>;
}
