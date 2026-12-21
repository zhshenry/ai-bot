import { use, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Monitor, X } from "lucide-react";
import { BotComputerLayoutContext } from "@/lib/bot-computer-layout";
import { useStoreDispatch } from "@/state/store-select";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { AppState, Bot, BotSettingsSection } from "@/state/store";
import { ChatShareMenu } from "@/components/ChatMoreMenu";
import { useCaptionChrome } from "../DesktopCapabilities";
import { BotInstructionsDialog } from "../BotInstructionsDialog";
import { MemoryDialog } from "./MemoryDialog";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { AvatarEditorCard } from "./AvatarEditorCard";
import { ApplicationSessions } from "../ApplicationSessions";
import { OverviewRoutines } from "./OverviewRoutines";
import { ComputerTab } from "./ComputerTab";
import { DetailsTab } from "./DetailsTab";
import { LibraryTab } from "./LibraryTab";
import { PANEL_TABS, PAGES, TAB_LABEL, type PanelTab, type PanelTarget, type PanelPageId } from "./page-registry";
import { PageBody, pageSurfaceCls } from "./pages";
import { linkTarget, usePanelLink, type PanelLink } from "./panel-link";
import { PanelHero } from "./PanelHero";
import { roundButtonCls } from "./rows";

function initialTarget(section: BotSettingsSection | null, link: PanelLink | null, execution: boolean): PanelTarget {
  if (execution) return { tab: "settings", page: "execution" };
  return section ? linkTarget(section, link) : { tab: "activity" };
}

export function BotPanel({ bot, derived, linkedSection, execution = false, executionTarget, onClose }: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  linkedSection: BotSettingsSection | null;
  execution?: boolean;
  executionTarget?: NonNullable<AppState["executionTarget"]>;
  onClose: () => void;
}) {
  const { dragProps } = useCaptionChrome();
  const layout = use(BotComputerLayoutContext);
  const dispatch = useStoreDispatch();
  const link = usePanelLink();
  const [tab, setTab] = useState<PanelTab>(() => initialTarget(linkedSection, link, execution).tab);
  const [stack, setStack] = useState<PanelPageId[]>(() => {
    const page = initialTarget(linkedSection, link, execution).page;
    return page ? [page] : [];
  });
  const [anchor, setAnchor] = useState<string | null>(() => initialTarget(linkedSection, link, execution).anchor ?? null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingInstructions, setEditingInstructions] = useState(() => Boolean(initialTarget(linkedSection, link, execution).editInstructions));
  const bodyRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const page = stack.at(-1) ?? null;

  const scrollTop = () => bodyRef.current?.scrollTo({ top: 0 });
  const go = (target: PanelTarget) => {
    setTab(target.tab);
    setStack(target.page ? [target.page] : []);
    setAnchor(target.anchor ?? null);
    setEditorOpen(false);
    setEditingInstructions(Boolean(target.editInstructions));
    scrollTop();
  };
  const openTab = (next: PanelTab) => go({ tab: next });
  const openPage = (next: PanelPageId) => {
    setStack((current) => [...current, next]);
    setEditorOpen(false);
  };
  const openFiles = () => openPage("folder");
  const closeEditor = () => {
    setEditorOpen(false);
    // The card held focus: hand it back to the avatar that opened it, before the card goes, not to the page body.
    editorRef.current?.querySelector<HTMLElement>("[data-panel-avatar]")?.focus();
  };
  const back = () => {
    setStack((current) => current.slice(0, -1));
  };

  // A new link re-runs this even when it names the section already linked, so a repeated link lands there again.
  useEffect(() => {
    if (execution || linkedSection) go(initialTarget(linkedSection, link, execution));
  }, [linkedSection, link, execution, executionTarget]);

  useEffect(() => {
    if (!anchor) return;
    const target = bodyRef.current?.querySelector<HTMLElement>('[data-panel-card="' + anchor + '"]');
    const disclosure = target?.closest("details");
    if (disclosure) disclosure.open = true;
    target?.scrollIntoView({ block: "start" });
    setAnchor(null);
  }, [anchor, page, tab]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const target = event.target as Partial<Element> | null;
    const inDialog = typeof target?.closest === "function" ? target.closest('[role="dialog"], [role="alertdialog"]') : null;
    // A dialog of its own (one this panel opened, perhaps portaled) owns its Escape; the settings dialog this panel
    // sits in, and the avatar editor, do not.
    const ownDialog = inDialog && !inDialog.contains(event.currentTarget) && inDialog !== editorRef.current && !editorRef.current?.contains(inDialog);
    if (ownDialog) return;
    if (editorOpen) closeEditor();
    else if (stack.length > 0) back();
    else if (tab === "settings" && editingInstructions) setEditingInstructions(false);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };


  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <div {...dragProps} className="flex h-[50px] shrink-0 items-start justify-end gap-2.5 px-[13px] pt-[13px]">
        {layout?.fullScreen && <button type="button" aria-label={t("botPanel.tab.computer")} title={t("botPanel.tab.computer")} onClick={() => dispatch({ type: "toggleComputer", open: true })} className={roundButtonCls}><Monitor size={16} aria-hidden="true" /></button>}
        <ChatShareMenu bot={bot} className={roundButtonCls} />
        <button type="button" onClick={onClose} aria-label={t("botSettings.simple.close")} className={roundButtonCls}>
          <X size={16} className="pointer-events-none" />
        </button>
      </div>

      <div ref={bodyRef} data-panel-scroll="" className="@container relative min-h-0 flex-1 overflow-y-auto px-4 pb-7 [scrollbar-gutter:stable]">
        {(
          <div className="sticky top-0 z-[1] -mx-4 mb-1.5 bg-(--side-panel-surface) px-4 pt-3.5 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-1.5 after:bg-linear-to-b after:from-(--side-panel-surface) after:to-transparent">
            <div className="relative" ref={editorRef}>
              <PanelHero
                bot={bot}
                activeState={derived.activeState}
                patch={derived.patch}
                editorOpen={editorOpen}
                onToggleEditor={() => setEditorOpen((open) => !open)}
              />
              {editorOpen && (
                <>
                  <div className="fixed inset-0 z-20" aria-hidden="true" data-panel-scrim onClick={closeEditor} />
                  <AvatarEditorCard bot={bot} onPatch={derived.patch} onClose={closeEditor} />
                </>
              )}
            </div>
            <div
              role="tablist"
              aria-label={t("botSettings.simple.tabs")}
              onKeyDown={event => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const at = PANEL_TABS.indexOf(tab);
                const next = event.key === "Home" ? 0 : event.key === "End" ? PANEL_TABS.length - 1 : (at + (event.key === "ArrowRight" ? 1 : -1) + PANEL_TABS.length) % PANEL_TABS.length;
                openTab(PANEL_TABS[next]!);
                event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
              }}
              className="mt-[15px] flex justify-center pb-1 pt-1"
            >
              <div className="flex min-w-0 gap-0.5 rounded-full bg-ink/[0.05] p-[3px]">
              {PANEL_TABS.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  tabIndex={tab === id ? 0 : -1}
                  id={"bot-panel-tab-" + id}
                  aria-controls="bot-panel-content"
                  data-panel-tab={id}
                  onClick={() => openTab(id)}
                  className={cn(
                    "h-[26px] min-w-0 shrink truncate rounded-full px-2 text-[13px] @max-[280px]:px-1.5 @max-[260px]:text-[12px] leading-[18px] transition-colors",
                    tab === id ? "bg-ink/[0.1] font-medium text-ink" : "text-ink-secondary hover:text-ink",
                  )}
                >
                  {t(TAB_LABEL[id])}
                </button>
              ))}
              </div>
            </div>
          </div>
        )}
        {(
          <div id="bot-panel-content" role="tabpanel" aria-labelledby={"bot-panel-tab-" + tab}>
            {tab === "activity" && (
              <div data-panel-tabpanel="activity" className="flex flex-col gap-1 [&>section:first-of-type>[data-panel-group-label]]:mt-0">
                <OverviewRoutines bot={bot} routines={derived.botRoutines} />
                <ApplicationSessions bot={bot} showEmpty={linkedSection === "overview" && link?.anchor === "application-sessions"} onLocate={messageId => {
                  dispatch({ type: "focusMessage", threadId: bot.threadId, messageId });
                  if (layout?.fullScreen) onClose();
                }} />
              </div>
            )}
            {tab === "settings" && (
              <div data-panel-tabpanel="settings" className={pageSurfaceCls}>
                <PageBody
                  page="settings"
                  bot={bot}
                  derived={derived}
                  onOpen={openPage}
                  editingInstructions={editingInstructions}
                  onEditInstructions={setEditingInstructions}
                />
                <DetailsTab bot={bot} derived={derived} onOpen={openPage} onOpenFiles={openFiles} />
              </div>
            )}
            {tab === "library" && <LibraryTab bot={bot} onOpen={openPage} />}
            {tab === "computer" && <ComputerTab bot={bot} />}
          </div>
        )}
        {page === "memory" ? <MemoryDialog key={bot.id} bot={bot} derived={derived} onClose={back} /> : page && <BotInstructionsDialog key={page} bot={bot} title={t(PAGES[page].title, { name: bot.name })} onClose={back}
          className={page === "folder" ? "h-[544px] [&>.overflow-y-auto]:[scrollbar-gutter:stable]" : undefined}>
            <div data-panel-page-view={page} className={pageSurfaceCls}>
              {PAGES[page].intro && <p className="text-[13px] text-ink-secondary">{t(PAGES[page].intro, { name: bot.name })}</p>}
              <PageBody
                page={page}
                bot={bot}
                derived={derived}
                executionTarget={execution ? executionTarget : undefined}
                onReturnToChat={() => {
                  setStack([]);
                  if (layout?.fullScreen) {
                    dispatch({ type: "toggleComputer", open: false });
                    onClose();
                  }
                }}
                onOpen={openPage}
                editingInstructions={editingInstructions}
                onEditInstructions={setEditingInstructions}
              />
            </div>
        </BotInstructionsDialog>}
      </div>
    </div>
  );
}
