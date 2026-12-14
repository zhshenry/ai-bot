

import { useState } from "react";
import { Bell, ChevronRight, ExternalLink, Eye, FileText, ListChecks, MessageSquareText, Settings, ShieldCheck, Slack, Sparkles } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { requestNotificationPermission } from "@/lib/notify";
import { currentTaskBot, type Bot } from "@/state/store";
import { simpleApprovalName } from "@/lib/approval-mode-options";
import { modelLabel } from "@/lib/model-label";
import { newChatBot } from "@/state/new-chat";
import { approvalModeFor } from "../../../shared/approval-mode";
import { BotInstructionsDialog } from "../BotInstructionsDialog";
import { SoulField } from "../SoulField";
import { PackageProvenance } from "../bot-settings/PackageProvenance";
import { REPLY_STYLE_LABELS } from "../bot-settings/ReplyStyleField";
import { useChoosesVisibility, visibilityLabel } from "../bot-settings/VisibilitySection";
import { useSlackManagementUrl } from "../bot-settings/useSlackManagement";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { OverviewRoutines } from "./OverviewRoutines";
import type { PanelPageId } from "./page-registry";
import { Card, NavRow, RowIcon, rowCls, RowText, SwitchRow } from "./rows";
import { sameFields, useStoreActions, useStoreSelector } from "@/state/store-select";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export function SettingsPage({ bot, derived, onOpen, editingInstructions = false, onEditInstructions }: {
  bot: Bot;
  derived: Derived;
  onOpen?: (page: PanelPageId) => void;
  editingInstructions?: boolean;
  onEditInstructions?: (open: boolean) => void;
}) {
  const { flushBotPatches } = useStoreActions();
  const [instructionsOpened, setInstructionsOpened] = useState(false);
  const slackUrl = useSlackManagementUrl(bot.id);
  const choosesVisibility = useChoosesVisibility();
  const { patch } = derived;
  const state = useStoreSelector(s => ({ instances: s.instances, newChat: s.newChat }), sameFields);
  const thread = currentTaskBot(newChatBot(bot, state.newChat));
  const engine = state.instances.find(instance => instance.instanceId === thread.modelSelection.instanceId);
  const approvalBot = currentTaskBot(bot, bot.mainThreadId ?? bot.threadId);
  const approvalEngine = state.instances.find(instance => instance.instanceId === approvalBot.modelSelection.instanceId);
  const name = bot.name;

  const toggleNotifications = () => {
    const enabled = !bot.notifications;
    if (enabled) void requestNotificationPermission();
    patch({ notifications: enabled });
  };

  const instructionsOpen = editingInstructions || instructionsOpened;
  const closeInstructions = () => {
    void flushBotPatches(bot.id);
    setInstructionsOpened(false);
    onEditInstructions?.(false);
  };

  return (
    <div data-panel-settings className="flex flex-col gap-1 [&>section:first-of-type>[data-panel-group-label]]:mt-0">
      <PackageProvenance bot={bot} />
      <OverviewRoutines bot={bot} routines={derived.botRoutines} />
      <Card label={t("botPanel.overview.settings")} anchor="configuration">
        <button
          type="button"
          data-panel-edit="soul"
          data-panel-card="instructions"
          aria-label={t("botSettings.simple.instructions")}
          onClick={() => { setInstructionsOpened(true); onEditInstructions?.(true); }}
          className={cn(rowCls, "w-full text-left hover:bg-ink/[0.03]")}
        >
          <RowIcon icon={FileText} />
          <RowText title={t("botSettings.simple.instructions")} />
          <ChevronRight size={15} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
        </button>
        <NavRow data-panel-page="model" icon={Sparkles} title={t("model.simple.model")} value={modelLabel(engine, thread.modelSelection.model)} onClick={() => onOpen?.("model")} />
        <NavRow data-panel-row="approval" data-panel-page="approvals" icon={ShieldCheck} title={t("botSettings.simple.permissions")} value={simpleApprovalName(approvalModeFor(approvalBot), approvalEngine?.driverKind)} onClick={() => onOpen?.("approvals")} />
      </Card>
      {instructionsOpen && (
        <BotInstructionsDialog bot={bot} onClose={closeInstructions}>
          <SoulField
            bot={bot}
            onPatch={patch}
            dialog
            simple={{
              label: t("botSettings.simple.instructions"),
              placeholder: t("botSettings.simple.instructionsPlaceholder", { name }),
            }}
          />
        </BotInstructionsDialog>
      )}

      <Card label={t("botPanel.overview.preferences")} anchor="replies">
        <NavRow data-panel-row="reply-style" data-panel-page="reply" icon={MessageSquareText} title={t("botSettings.replyStyle.title")} value={t(REPLY_STYLE_LABELS[bot.replyStyle ?? "default"][0])} onClick={() => onOpen?.("reply")} />
        <SwitchRow
          data-panel-row="notifications"
          icon={Bell}
          title={t("voice.notifications.title")}
          color={bot.color}
          checked={bot.notifications}
          onChange={toggleNotifications}
        />
      </Card>

      <Card label={t("botPanel.overview.more")} anchor="more">
        <NavRow data-panel-page="execution" icon={ListChecks} title={t("execution.title")} onClick={() => onOpen?.("execution")} />
        <NavRow data-panel-page="more" icon={Settings} title={t("botPanel.moreSettings")} onClick={() => onOpen?.("more")} />
      </Card>
      {(slackUrl || choosesVisibility) && <Card label={t("botSettings.visibility.title")} anchor="uses">
        {slackUrl && (
          <a data-panel-row="slack" href={slackUrl} target="_blank" rel="noopener noreferrer" className={cn(rowCls, "hover:bg-ink/[0.03]")}>
            <RowIcon icon={Slack} />
            <RowText title={t("botPanel.page.slack")} hint={t("botSlack.manage")} />
            <ExternalLink size={14} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
          </a>
        )}
        {choosesVisibility && (
          <NavRow
            data-panel-page="visibility"
            icon={Eye}
            title={t("botSettings.visibility.title")}
            value={visibilityLabel(bot.visibility)}
            onClick={() => onOpen?.("visibility")}
          />
        )}
      </Card>}

    </div>
  );
}
