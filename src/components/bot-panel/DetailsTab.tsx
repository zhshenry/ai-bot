import { Brain, Calendar, CalendarPlus, ChevronRight, Folder, ListChecks, Sparkles, Zap } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { currentTaskBot, type Bot } from "@/state/store";
import { useChatMoreItems } from "../ChatMoreMenu";
import { EffortRow, ModelPicker } from "../ModelPicker";
import type { SidebarMenuItem } from "../SidebarPopoverMenu";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import type { PanelPageId } from "./page-registry";
import { Card, CardLabel, LabelAction, panelActionCls, NavRow, RowIcon, rowCls, RowText } from "./rows";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useDesktopCapabilities } from "../DesktopCapabilities";
import { shortPath } from "@/lib/short-path";
import { isRetiredWorkflowSource } from "../../../shared/retired-workflow";
import { skillSwitchOn, useManagedSkills } from "../bot-settings/SkillsSection";
import { useMemoryDoc } from "./use-memory-doc";
import { panelMemoryNotes } from "./memory-notes";
import { newChatBot } from "@/state/new-chat";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { approvalModeFor, modelSwitchNeedsAsk } from "../../../shared/approval-mode";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export const CONVERSATION_ITEMS = ["share-team", "share-person"];

/** A ⋯ menu item drawn as a panel row: the same label, icon, value and handler. */
export function ItemRow({ item }: { item: SidebarMenuItem }) {
  return (
    <button
      type="button"
      data-panel-item={item.key}
      disabled={item.disabled}
      title={item.title}
      aria-pressed={item.active || undefined}
      onClick={item.onSelect}
      className={cn(rowCls, "w-full rounded-[8px] text-left enabled:hover:bg-ink/[0.04] disabled:cursor-default disabled:opacity-45")}
    >
      <span className="flex size-4 shrink-0 items-center justify-center text-ink-secondary [&_svg]:size-4" aria-hidden="true">
        {item.icon}
      </span>
      <span className={cn("min-w-0 flex-1 truncate text-[14px] font-medium", item.active ? "text-accent-text" : "text-ink")}>{item.label}</span>
      {item.trailing && <span className="flex shrink-0 items-center">{item.trailing}</span>}
      <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-ink-tertiary rtl:-scale-x-100" />
    </button>
  );
}

export function DetailsTab({ bot, derived, onOpen, onOpenFiles }: {
  bot: Bot;
  derived: Derived;
  onOpen: (page: PanelPageId) => void;
  onOpenFiles: () => void;
}) {
  const { items } = useChatMoreItems(bot);
  const { capabilities } = useDesktopCapabilities();
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  const cwd = task?.cwd === undefined ? bot.cwd : task.cwd;
  const skills = useManagedSkills(bot);
  const memory = useMemoryDoc(bot);
  const skillsOn = skills.skills.filter(skill => skillSwitchOn(skill) && !isRetiredWorkflowSource(skill.source)).length;
  const remembers = memory.docs ? panelMemoryNotes(memory.docs).length > 0 || Boolean(memory.thread?.text.trim()) : null;
  const memoryValue = bot.memoryEnabled === false ? t("botPanel.memory.off") : remembers === false || (remembers === null && memory.error) ? t("botPanel.memory.nothingYet") : undefined;
  const dispatch = useStoreDispatch();
  // While a blank chat is open the chat shows it, not the conversation it covers: the Model and Reasoning rows show and
  // set the blank chat's choices, which the first send applies to the conversation it makes.
  const newChat = useStoreSelector((state) => state.newChat);
  const thread = currentTaskBot(newChatBot(bot, newChat));
  // Like the Model row, a Reasoning pick is also the bot's default, so new conversations start at it. A guest's pick
  // stays in their own conversation, and so does one that would move the bot onto an engine its approval level must
  // first drop to Ask for: the Model row asks about that, this row has nowhere to.
  const ownerOrAdmin = useOwnerOrAdmin();
  const instances = useStoreSelector((state) => state.instances);
  const driverOf = (instanceId: string) => instances.find((instance) => instance.instanceId === instanceId)?.driverKind;
  const reasoningSetsDefault = ownerOrAdmin === true
    && !modelSwitchNeedsAsk(approvalModeFor(bot), driverOf(bot.modelSelection.instanceId), driverOf(thread.modelSelection.instanceId));
  const routinesOn = derived.botRoutines.filter((routine) => routine.enabled).length;
  const conversationItems = CONVERSATION_ITEMS.flatMap((key) => items.filter((item) => item.key === key));

  return (
    <div data-panel-tabpanel="details">
      {/* One row style down the whole tab: flat rows under quiet labels, no cards. */}
      <section data-panel-card="model" className="pt-2">
        <div data-panel-row="model" className={cn(rowCls, "rounded-[8px]")}>
          <ModelPicker
            key={thread.threadId}
            bot={thread}
            contained
            threadId={thread.threadId}
            label={<span className="flex shrink-0 items-center gap-2.5"><RowIcon icon={Sparkles} /><RowText title={t("model.simple.model")} /></span>}
          />
        </div>
        {/* The picker hides its own reasoning row when contained, so this tab draws it as its own row. */}
        <EffortRow
          bot={thread}
          threadId={thread.threadId}
          updateBotDefault={reasoningSetsDefault}
          compact
          className={cn(rowCls, "min-w-0 flex-1 rounded-[8px]")}
          label={<span className="flex shrink-0 items-center gap-2.5"><RowIcon icon={Sparkles} /><RowText title={t("model.simple.reasoning")} /></span>}
        />
      </section>

      {conversationItems.length > 0 && (
        <section data-panel-card="conversation">
          <CardLabel>{t("botPanel.section.conversation")}</CardLabel>
          {conversationItems.map((item) => (
            <ItemRow key={item.key} item={item} />
          ))}
        </section>
      )}

      <Card label={t("botPanel.thisBot")} anchor="execution">
        <NavRow data-panel-page="execution" icon={ListChecks} title={t("execution.title")} hint={t("botPanel.thisBot")} onClick={() => onOpen("execution")} />
      </Card>
      <Card label={t("botPanel.resources")} anchor="resources">
        <NavRow data-panel-page="memory" icon={Brain} title={t("botPanel.memoryRow")} value={memoryValue} onClick={() => onOpen("memory")} />
        <NavRow data-panel-page="skills" icon={Zap} title={t("botSettings.simple.skills")} value={skills.loading ? undefined : skillsOn > 0 ? skillsOn : t("botPanel.none")} onClick={() => onOpen("skills")} />
        <NavRow data-panel-page="folder" icon={Folder} title={t("computer.files.folder")} value={cwd ? shortPath(cwd, capabilities.host?.homeDir) : t("botPanel.folder.private")} onClick={onOpenFiles} />
      </Card>
      {derived.botRoutines.length === 0 ? (
        <section data-panel-empty="routines">
          <CardLabel action={<LabelAction data-panel-automations="" onClick={() => dispatch({ type: "showRoutines", view: "list" })}>{t("sidebar.nav.automations")}</LabelAction>}>
            {t("botSettings.simple.routines")}
          </CardLabel>
          <button
            type="button"
            data-panel-page="routines"
            title={t("botPanel.routines.emptyHint")}
            onClick={() => onOpen("routines")}
            className={cn(panelActionCls, "w-full")}
          >
            <CalendarPlus size={15} aria-hidden="true" className="shrink-0 text-ink-secondary" />
            <span className="truncate">{t("botPanel.routines.add")}</span>
          </button>
        </section>
      ) : (
        <Card label={t("botSettings.simple.routines")} anchor="routines">
          <NavRow
            data-panel-page="routines"
            icon={Calendar}
            title={t("botSettings.simple.routines")}
            value={routinesOn > 0 ? t("botPanel.routinesOn", { count: routinesOn }) : t("botPanel.none")}
            onClick={() => onOpen("routines")}
          />
        </Card>
      )}
    </div>
  );
}
