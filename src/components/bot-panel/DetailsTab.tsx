import { Brain, ChevronRight, Folder, Zap } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { useChatMoreItems } from "../ChatMoreMenu";
import type { SidebarMenuItem } from "../SidebarPopoverMenu";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import type { PanelPageId } from "./page-registry";
import { Card, NavRow, rowCls } from "./rows";
import { useDesktopCapabilities } from "../DesktopCapabilities";
import { shortPath } from "@/lib/short-path";
import { isRetiredWorkflowSource } from "../../../shared/retired-workflow";
import { skillSwitchOn, useManagedSkills } from "../bot-settings/SkillsSection";
import { useMemoryDoc } from "./use-memory-doc";
import { panelMemoryNotes } from "./memory-notes";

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

export function DetailsTab({ bot, onOpen, onOpenFiles }: {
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
  const remembers = memory.docs ? panelMemoryNotes(memory.docs).length > 0 : null;
  const memoryValue = bot.memoryEnabled === false ? t("botPanel.memory.off") : remembers === false || (remembers === null && memory.error) ? t("botPanel.memory.nothingYet") : undefined;
  const conversationItems = CONVERSATION_ITEMS.flatMap((key) => items.filter((item) => item.key === key));

  return (
    <div data-panel-resources="">
      {conversationItems.length > 0 && (
        <Card anchor="conversation" label={t("botPanel.section.conversation")}>
          {conversationItems.map((item) => (
            <ItemRow key={item.key} item={item} />
          ))}
        </Card>
      )}

      <Card label={t("botPanel.resources")} anchor="resources">
        <NavRow data-panel-page="memory" icon={Brain} title={t("botPanel.memoryRow")} value={memoryValue} onClick={() => onOpen("memory")} />
        <NavRow data-panel-page="skills" icon={Zap} title={t("botSettings.simple.skills")} value={skills.loading ? undefined : skillsOn > 0 ? skillsOn : t("botPanel.none")} onClick={() => onOpen("skills")} />
        <NavRow data-panel-page="folder" icon={Folder} title={t("computer.files.folder")} value={cwd ? shortPath(cwd, capabilities.host?.homeDir) : t("botPanel.folder.private")} onClick={onOpenFiles} />
      </Card>
    </div>
  );
}
