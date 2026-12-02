

import { useState } from "react";
import { Bell, ChevronRight, ExternalLink, Eye, FileText, MessageSquareText, ShieldCheck, Slack, Tag } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { requestNotificationPermission } from "@/lib/notify";
import { firstSentence } from "@/lib/soul";
import type { Bot } from "@/state/store";
import { BOT_PROFILE_LIMITS } from "../../../shared/bot-profile";
import { REPLY_STYLES, type ReplyStyle } from "../../../shared/reply-style";
import { ApprovalModeSelector } from "../ApprovalModeSelector";
import { useBotApproval } from "../bot-approval";
import { SoulField } from "../SoulField";
import { PackageProvenance } from "../bot-settings/PackageProvenance";
import { REPLY_STYLE_LABELS } from "../bot-settings/ReplyStyleField";
import { useChoosesVisibility, visibilityLabel } from "../bot-settings/VisibilitySection";
import { useSlackManagementUrl } from "../bot-settings/useSlackManagement";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { MoreBotSettings } from "./MoreBotSettings";
import { HeavyBotRow } from "./HeavyBotRow";
import { SoulChanges } from "./SoulChanges";
import type { PanelPageId } from "./page-registry";
import { buttonCls, Card, ColRow, NavRow, RowIcon, rowCls, RowText, Segmented, SwitchRow, TrashButton, type SegmentOption } from "./rows";
import { useStoreActions } from "@/state/store-select";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export function SettingsPage({ bot, derived, onOpen, editingInstructions = false, onEditInstructions }: {
  bot: Bot;
  derived: Derived;
  onOpen?: (page: PanelPageId) => void;
  editingInstructions?: boolean;
  onEditInstructions?: (open: boolean) => void;
}) {
  const { flushBotPatches } = useStoreActions();
  const slackUrl = useSlackManagementUrl(bot.id);
  const choosesVisibility = useChoosesVisibility();
  const [jobDraft, setJobDraft] = useState<string | null>(null);
  const { patch } = derived;
  const approval = useBotApproval(bot);
  const name = bot.name;
  const commitJob = () => {
    if (jobDraft !== null && jobDraft.trim() !== bot.title.trim()) patch({ title: jobDraft.trim() });
    setJobDraft(null);
  };

  const replyOptions: SegmentOption<ReplyStyle>[] = REPLY_STYLES.map((style) => ({
    value: style,
    label: t(REPLY_STYLE_LABELS[style][0]),
    tooltip: t(REPLY_STYLE_LABELS[style][1]),
  }));
  const toggleNotifications = () => {
    const enabled = !bot.notifications;
    if (enabled) void requestNotificationPermission();
    patch({ notifications: enabled });
  };
  const alwaysAllow = bot.alwaysAllow ?? [];

  const soulOpen = editingInstructions || Boolean(bot.soulDrift);

  return (
    <div data-panel-settings>
      <p className="px-3 pb-3 text-[12px] text-ink-secondary">{t("botPanel.settingsScope")}</p>
      <PackageProvenance bot={bot} />
      <Card anchor="instructions">
        {soulOpen ? (
          <ColRow data-panel-row="soul">
            <SoulField
              bot={bot}
              onPatch={patch}
              simple={{
                label: t("botSettings.simple.instructions"),
                placeholder: t("botSettings.simple.instructionsPlaceholder", { name }),
              }}
            />
            <SoulChanges bot={bot} />
            {editingInstructions && (
              <div className="flex justify-end">
                <button type="button" data-panel-done="soul" onClick={() => { void flushBotPatches(bot.id); onEditInstructions?.(false); }} className={buttonCls}>
                  {t("botSettings.simple.done")}
                </button>
              </div>
            )}
          </ColRow>
        ) : (
          <button
            type="button"
            data-panel-edit="soul"
            aria-label={`${t("botSettings.simple.edit")}: ${t("botSettings.simple.instructions")}`}
            onClick={() => onEditInstructions?.(true)}
            className={cn(rowCls, "w-full text-left hover:bg-ink/[0.03]")}
          >
            <RowIcon icon={FileText} />
            <RowText
              title={t("botSettings.simple.instructions")}
              hint={<span className="line-clamp-1">{firstSentence(bot.soul ?? "") || t("botPanel.instructionsHint", { name })}</span>}
            />
            <ChevronRight size={15} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
          </button>
        )}
      </Card>

      <HeavyBotRow bot={bot} />

      <Card anchor="approval" overflowVisible>
        <ColRow data-panel-row="approval">
          <div className="flex items-center gap-2.5">
            <RowIcon icon={ShieldCheck} />
            <RowText title={t("botSettings.simple.beforeActs", { name })} hint={bot.busy ? t("approvalMode.whileWorking") : undefined} />
          </div>
          <div className="pl-[38px]">
            {approval.choice && <ApprovalModeSelector {...approval.choice} wide menuDirection="down" />}
          </div>
          {alwaysAllow.length > 0 && (
            <div data-panel-row="always-allow" className="flex min-w-0 flex-col gap-1 pl-[38px]">
              <span className="text-[13px] text-ink-secondary">{t("botAccess.always.title")}</span>
              {alwaysAllow.map((entry) => (
                <div key={entry} className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink">{entry}</span>
                  <TrashButton
                    data-panel-action={`always-allow:${entry}`}
                    label={t("botAccess.always.remove", { entry })}
                    onClick={() => patch({ alwaysAllow: alwaysAllow.filter((key) => key !== entry) })}
                  />
                </div>
              ))}
            </div>
          )}
        </ColRow>
      </Card>

      <Card anchor="replies">
        <ColRow data-panel-row="reply-style">
          <div className="flex items-center gap-2.5">
            <RowIcon icon={MessageSquareText} />
            <RowText title={t("botSettings.replyStyle.title")} />
          </div>
          <div className="pl-[38px]">
            <Segmented
              attr="data-reply-style"
              label={t("botSettings.replyStyle.title")}
              value={bot.replyStyle ?? "default"}
              onChange={(style) => patch({ replyStyle: style })}
              options={replyOptions}
            />
          </div>
        </ColRow>
        <SwitchRow
          data-panel-row="notifications"
          icon={Bell}
          title={t("voice.notifications.title")}
          color={bot.color}
          checked={bot.notifications}
          onChange={toggleNotifications}
        />
      </Card>

      <Card anchor="uses">
        <label data-panel-row="job" className={cn(rowCls, "cursor-text")}>
          <RowIcon icon={Tag} />
          <span className="shrink-0 text-[14px] font-medium text-ink">{t("botSettings.simple.job")}</span>
          <input
            data-panel-job
            value={jobDraft ?? bot.title}
            placeholder={t("botSettings.simple.jobPlaceholder")}
            aria-label={t("botSettings.simple.job")}
            maxLength={BOT_PROFILE_LIMITS.title}
            onChange={(event) => setJobDraft(event.target.value)}
            onBlur={commitJob}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              } else if (event.key === "Escape" && jobDraft !== null) {
                event.preventDefault();
                event.stopPropagation();
                setJobDraft(null);
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-right text-[13px] text-ink-secondary outline-none placeholder:text-ink-tertiary focus:text-ink"
          />
        </label>
        <ColRow data-panel-row="description">
          <label htmlFor={`bot-display-description-${bot.id}`} className="text-[14px] font-medium text-ink">{t("botSettings.identity.blurb")}</label>
          <textarea
            id={`bot-display-description-${bot.id}`}
            aria-label={t("botSettings.identity.blurb")}
            maxLength={BOT_PROFILE_LIMITS.description}
            value={bot.description ?? ""}
            placeholder={t("botSettings.identity.blurbPlaceholder")}
            onChange={(event) => patch({ description: event.target.value })}
            className="min-h-[64px] w-full resize-y rounded-[8px] border border-hairline bg-transparent px-2.5 py-2 text-[13px] text-ink outline-none placeholder:text-ink-tertiary focus:border-accent"
          />
          <p className="text-[12px] leading-relaxed text-ink-secondary">{t("botSettings.identity.blurbHelp")}</p>
        </ColRow>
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
      </Card>

      <MoreBotSettings bot={bot} derived={derived} />

      {approval.dialogs}
    </div>
  );
}
