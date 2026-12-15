

import { useState } from "react";
import { Bell, ChevronRight, ExternalLink, Eye, FileText, ListChecks, Settings, ShieldCheck, Slack, Sparkles } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { simpleApprovalName } from "@/lib/approval-mode-options";
import { requestNotificationPermission } from "@/lib/notify";
import { newChatBot } from "@/state/new-chat";
import { currentTaskBot, type Bot } from "@/state/store";
import { sameFields, useStoreActions, useStoreSelector } from "@/state/store-select";
import { approvalModeFor } from "../../../shared/approval-mode";
import { ApprovalModeSelector } from "../ApprovalModeSelector";
import { BotInstructionsDialog } from "../BotInstructionsDialog";
import { ModelPicker } from "../ModelPicker";
import { SoulField } from "../SoulField";
import { useBotApproval } from "../bot-approval";
import { PackageProvenance } from "../bot-settings/PackageProvenance";
import { useChoosesVisibility, visibilityLabel } from "../bot-settings/VisibilitySection";
import { useSlackManagementUrl } from "../bot-settings/useSlackManagement";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { AlwaysAllowRows } from "./OverviewEditors";
import { OverviewRoutines } from "./OverviewRoutines";
import { ReplyStyleMenu } from "./ReplyStyleMenu";
import type { PanelPageId } from "./page-registry";
import { Card, MenuRow, NavRow, RowIcon, rowCls, RowText, SwitchRow } from "./rows";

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
  const approval = useBotApproval(bot);
  const approvalBot = currentTaskBot(bot, bot.mainThreadId ?? bot.threadId);
  const approvalEngine = state.instances.find(instance => instance.instanceId === approvalBot.modelSelection.instanceId);
  const alwaysAllow = bot.alwaysAllow ?? [];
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
        <ModelPicker
          key={thread.threadId}
          bot={thread}
          threadId={thread.threadId}
          renderTrigger={({ modelText, open, ...button }) => (
            <MenuRow {...button} data-panel-row="model" icon={Sparkles} label={t("model.simple.model")} value={modelText} aria-expanded={open} />
          )}
        />
        {approval.choice ? (
          <ApprovalModeSelector
            {...approval.choice}
            menuDirection="down"
            renderTrigger={({ currentLabel, open, ...button }) => (
              <MenuRow {...button} data-panel-row="approval" icon={ShieldCheck} label={t("botSettings.simple.permissions")} value={currentLabel} aria-expanded={open} />
            )}
          />
        ) : (
          <div data-panel-row="approval" className={rowCls}>
            <RowIcon icon={ShieldCheck} />
            <RowText title={t("botSettings.simple.permissions")} />
            <span className="min-w-0 max-w-[45%] truncate text-[13px] text-ink-secondary">{simpleApprovalName(approvalModeFor(approvalBot), approvalEngine?.driverKind)}</span>
          </div>
        )}
        <AlwaysAllowRows entries={alwaysAllow} onRemove={(entry) => patch({ alwaysAllow: alwaysAllow.filter((key) => key !== entry) })} />
      </Card>
      {approval.dialogs}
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
        <ReplyStyleMenu value={bot.replyStyle ?? "default"} onChange={(replyStyle) => patch({ replyStyle })} />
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
