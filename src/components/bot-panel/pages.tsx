import { useConfirmation } from "../useConfirmation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";

import { t } from "@/lib/i18n";
import { fetchMemoryOverview, markMemoryReviewed, MEMORY_INDEX, saveMemoryDoc, type LendingReview } from "@/lib/memory";
import type { Routine } from "@/lib/routines";
import { ApiError, type AppState, type Bot } from "@/state/store";
import { ActivityPanel as ExecutionRecords } from "../lazy-screens";
import { RoutineEditor } from "../RoutinesPage";
import { useBotEditor } from "../bot-settings/BotEditorContext";
import { OrgSkillsCard } from "../bot-settings/OrgSkillsCard";
import { isRetiredWorkflowSource } from "../../../shared/retired-workflow";
import { SkillReviewDialog, skillSwitchOn, useManagedSkills, type ManagedSkill } from "../bot-settings/SkillsSection";
import { useChoosesVisibility, VisibilitySection } from "../bot-settings/VisibilitySection";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { RoutineList } from "../routines/RoutineList";
import { BrowserLogins } from "./browser-logins";
import { useOpenComputer, WherePage } from "./ComputerTab";
import { SettingsPage } from "./SettingsPage";
import { ApprovalSettings, ModelSettings, ReplySettings } from "./OverviewEditors";
import { MoreBotSettings } from "./MoreBotSettings";
import { MemoryText } from "./MemoryText";
import { AccountMemoryDialog } from "../TeamMemoryDialog";
import { LendingReviewNotice } from "../bot-settings/MemorySection";
import { useTeamMemoryEntries } from "../conversation-share/conversation-share";
import type { PanelPageId } from "./page-registry";
import { Card, ItemRow, LinkRow, NoteRow, rowCls, SwitchRow, TrashButton } from "./rows";
import { useMemoryDoc } from "./use-memory-doc";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export interface PageContext {
  bot: Bot;
  derived: Derived;
}

export const pageSurfaceCls = "flex flex-col gap-3";

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function RoutinesPage({ bot, derived }: PageContext) {
  const state = useStoreSelector((s) => ({ config: s.config, routineRuns: s.routineRuns, routinesLoadState: s.routinesLoadState }), sameFields), dispatch = useStoreDispatch();
  // Arriving with no routines means the person asked to add one, so the editor opens straight away.
  const [editing, setEditing] = useState<Routine | "new" | null>(() => derived.botRoutines.length === 0 ? "new" : null);
  return (
    <>
      <RoutineList
        routines={derived.botRoutines}
        runs={state.routineRuns}
        pausedBots={state.config?.pausedBots}
        heldBots={state.config?.heldBots}
        loading={state.routinesLoadState === "loading" && derived.botRoutines.length === 0}
        error={state.routinesLoadState === "error"}
        unreadable={state.config?.routinesUnreadable}
        onOpen={setEditing}
        onLogs={(routine) => dispatch({ type: "showRoutines", section: "logs", botId: bot.id, routineId: routine.id })}
        onToggle={(routine) => dispatch({ type: "updateRoutine", routineId: routine.id, patch: { enabled: !routine.enabled } })}
      />
      <Card>
        <LinkRow data-panel-action="new-routine" icon={Plus} onClick={() => setEditing("new")}>{t("botPanel.routines.add")}</LinkRow>
      </Card>
      <p className="mx-1 text-[13px] leading-normal text-ink-secondary">{t("botPanel.routines.ask", { name: bot.name })}</p>
      {editing && (
        <RoutineEditor
          key={bot.id}
          routine={editing === "new" ? undefined : editing}
          bots={[bot]}
          lockedBotId={bot.id}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

export function MemoryPage({ bot }: PageContext) {
  const memory = useMemoryDoc(bot, true);
  const [sharedOpen, setSharedOpen] = useState(false);
  const memoryOn = bot.memoryEnabled !== false;
  const teamSaved = useTeamMemoryEntries(bot.id, memory.mine && memoryOn && !bot.defaultBot?.person, memory.docs);
  if (!memoryOn) return <Card><NoteRow>{t("botPanel.library.memoryOff", { name: bot.name })}</NoteRow></Card>;
  if (memory.error) return <Card><NoteRow tone="warn">{t("botPanel.library.memoryError")}</NoteRow></Card>;
  const index = memory.docs?.find((doc) => doc.path === MEMORY_INDEX);
  if (!index) return <Card><NoteRow>{t("common.checking")}</NoteRow></Card>;
  const topics = memory.docs!.filter((doc) => doc.path !== MEMORY_INDEX);
  return (
    <div key={bot.id} data-panel-memory="" className="flex flex-col gap-4 px-1 pt-2">
      {!memory.mine && <MemoryReviewNotice bot={bot} />}
      <p className="px-3.5 text-[13px] leading-normal text-ink-secondary">{t("memoryPage.description")}</p>
      <section aria-labelledby="memory-private-heading" className="flex flex-col gap-4">
        <h2 id="memory-private-heading" className="px-3.5 text-[13px] font-medium leading-normal text-ink-secondary">{t("memoryPage.onlyBot")}</h2>
        <MemoryText attr="bot" label={t("memoryPage.common")} doc={index} placeholder={t("memoryPage.empty")}
          save={(text, hash) => saveMemoryDoc(bot.id, MEMORY_INDEX, text, hash, memory.mine)} />
        {topics.map((doc) => (
          <MemoryText key={doc.path} attr={doc.path} label={doc.path.replace(/^memory\//, "").replace(/\.md$/, "")} doc={doc} placeholder={t("memoryPage.empty")}
            save={(text, hash) => saveMemoryDoc(bot.id, doc.path, text, hash, memory.mine)} />
        ))}
      </section>
      {!memory.mine && <Card><LinkRow onClick={() => setSharedOpen(true)}>{t("memoryPage.allBots")}</LinkRow></Card>}
      {sharedOpen && <AccountMemoryDialog onClose={() => setSharedOpen(false)} />}
      {teamSaved.entries.length > 0 && (
        <Card>
          {teamSaved.entries.map((entry) => (
            <div key={entry.id} data-team-memory-entry={entry.id} className={rowCls}>
              <div className="min-w-0 flex-1 text-[13px] leading-[1.45] text-ink">
                {entry.text}
                {entry.yours && <span className="block text-[12px] text-ink-secondary">{t("teamMemorySave.yours")}</span>}
              </div>
              <TrashButton label={t("botPanel.memory.forget")} onClick={() => void teamSaved.remove(entry.id)} />
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

/** On a Cloud lending this computer, a change someone else made to the bot's memory holds lent turns until the owner
 * has looked: the one review this page keeps. */
function MemoryReviewNotice({ bot }: { bot: Pick<Bot, "id" | "busy"> }) {
  const [review, setReview] = useState<{ value: LendingReview; stale: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetchMemoryOverview(bot.id).then((overview) => {
    setReview((current) => (overview.lendingReview ? { value: overview.lendingReview, stale: current?.stale ?? false } : null));
  }, () => {}), [bot.id]);
  useEffect(() => { void load(); }, [load, bot.busy]);
  if (!review) return null;
  const reviewed = async () => {
    setBusy(true);
    try {
      await markMemoryReviewed(bot.id, review.value.token);
      setReview(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setReview({ ...review, stale: true });
        await load();
      }
    } finally {
      setBusy(false);
    }
  };
  return <LendingReviewNotice changed={review.value.changed} stale={review.stale} busy={busy} onReviewed={() => void reviewed()} />;
}

export function SkillsPage({ bot }: PageContext) {
  const confirmation = useConfirmation(bot.id);
  const { request: api } = useBotEditor();
  const skills = useManagedSkills(bot);
  const own = skills.skills.filter((skill) => skill.origin !== "project" && !isRetiredWorkflowSource(skill.source));
  const project = skills.skills.filter((skill) => skill.origin === "project");

  const remove = async (skill: ManagedSkill) => {
    if (skills.working) return;
    if (!(await confirmation.confirm(t(skill.origin === "library" ? "skills.unassignConfirm" : "botPanel.skills.removeConfirm", { name: skill.name })))) return;
    skills.setWorking(skill.name);
    skills.setError("");
    try {
      await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`, { method: "DELETE" });
      await skills.refresh();
    } catch (cause) {
      skills.setError(errorText(cause, t("botPanel.skills.removeFailed")));
    } finally {
      skills.setWorking("");
    }
  };
  return (<>{confirmation.dialog}{(
    <>
      <Card>
        {skills.loading ? (
          <NoteRow>{t("skills.loading")}</NoteRow>
        ) : own.length === 0 ? (
          <NoteRow>{t("botSettings.simple.noSkills")}</NoteRow>
        ) : own.map((skill) => (
          <SwitchRow
            key={skill.name}
            data-panel-row={`skill:${skill.name}`}
            title={skill.name}
            hint={skill.description || skill.source}
            label={t("botSettings.simple.skillToggle", { name: skill.name })}
            color={bot.color}
            checked={skillSwitchOn(skill)}
            disabled={Boolean(skills.working)}
            onChange={() => void skills.toggle(skill)}
            extra={skill.origin === "imported" || skill.origin === "native" ? undefined : <TrashButton data-panel-action={`remove-skill:${skill.name}`} label={t("botPanel.skills.remove", { name: skill.name })} disabled={Boolean(skills.working)} onClick={() => void remove(skill)} />}
          />
        ))}
        {skills.error && !skills.reviewing && <NoteRow tone="warn">{skills.error}</NoteRow>}
      </Card>
      {project.length > 0 && (
        <Card label={t("botPanel.skills.project")} anchor="project-skills">
          {project.map((skill) => (
            <ItemRow key={skill.name} data-panel-row={`project-skill:${skill.name}`} title={skill.name} hint={skill.description || skill.source} />
          ))}
        </Card>
      )}
      <OrgSkillsCard bot={bot} onAdded={() => void skills.refresh()} />
      {skills.reviewing && (
        <SkillReviewDialog
          skill={skills.reviewing.skill}
          text={skills.reviewing.text}
          error={skills.error}
          working={skills.working === skills.reviewing.skill.name}
          onCancel={() => skills.setReviewing(null)}
          onEnable={() => void skills.enableReviewed()}
        />
      )}
    </>
  )}</>);
}

export function BrowserPage({ bot, derived }: PageContext) {
  const openComputer = useOpenComputer(bot);
  return <BrowserLogins bot={bot} browserEnabled={derived.browserEnabled} onOpenBrowser={() => openComputer("browser")} />;
}

function VisibilityPage({ bot }: PageContext) {
  return useChoosesVisibility() ? <VisibilitySection bot={bot} /> : null;
}

export function PageBody({ page, onOpen, editingInstructions, onEditInstructions, executionTarget, ...context }: PageContext & {
  page: PanelPageId;
  onOpen?: (page: PanelPageId) => void;
  editingInstructions?: boolean;
  onEditInstructions?: (open: boolean) => void;
  executionTarget?: NonNullable<AppState["executionTarget"]>;
}): ReactNode {
  switch (page) {
    case "settings":
      return <SettingsPage {...context} onOpen={onOpen} editingInstructions={editingInstructions} onEditInstructions={onEditInstructions} />;
    case "model":
      return <ModelSettings {...context} />;
    case "approvals":
      return <ApprovalSettings {...context} />;
    case "reply":
      return <ReplySettings {...context} />;
    case "more":
      return <MoreBotSettings {...context} />;
    case "where":
      return <WherePage {...context} />;
    case "routines":
      return <RoutinesPage {...context} />;
    case "visibility":
      return <VisibilityPage {...context} />;
    case "memory":
      return <MemoryPage {...context} />;
    case "execution":
      return <ExecutionRecords embedded bot={context.bot} target={executionTarget} />;
    case "skills":
      return <SkillsPage {...context} />;
    case "browser":
      return <BrowserPage {...context} />;
  }
}
