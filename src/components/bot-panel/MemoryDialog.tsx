import { useId, useMemo, useState } from "react";
import { BrushCleaning, CheckCircle2, Undo2 } from "lucide-react";
import type { MemoryCleanup, MemoryReviewGroup } from "../../../shared/memory-review";
import { api, ApiError } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";
import { BotInstructionsDialog } from "../BotInstructionsDialog";
import { AccountMemoryPanel } from "../TeamMemoryDialog";
import { HelpTip } from "../bot-settings/HelpTip";
import type { MemoryGuard } from "./MemoryEditor";
import { MemoryReview } from "./MemoryReview";
import { MemoryPage, type PageContext } from "./pages";

export function MemoryDialog(props: PageContext & { onClose: () => void }) {
  return <BotMemoryDialog key={props.bot.id} {...props} />;
}

function BotMemoryDialog({ bot, derived, onClose }: PageContext & { onClose: () => void }) {
  const sharedAvailable = useStoreSelector((state) => !state.config?.team);
  const [scope, setScope] = useState<"bot" | "all">("bot");
  const [sharedVisited, setSharedVisited] = useState(false);
  const id = useId();
  const active = sharedAvailable ? scope : "bot";
  const scopes = ["bot", "all"] as const;
  const [editing, setEditing] = useState(false);
  const [reviewing, setReviewing] = useState<boolean | "details">(false);
  const [cleanup, setCleanup] = useState<(MemoryCleanup & { groups: MemoryReviewGroup[] }) | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState("");
  const canReview = sharedAvailable && bot.memoryEnabled !== false && active === "bot" && !editing;
  const guard = useMemo<MemoryGuard>(() => ({ leave: null, setEditing }), []);
  const leave = (action: () => void) => guard.leave ? guard.leave(action) : action();
  const select = (next: "bot" | "all", focus?: HTMLButtonElement) => {
    if (next === active) return;
    leave(() => {
      if (next === "all") setSharedVisited(true);
      setScope(next);
      focus?.focus();
    });
  };

  async function undo() {
    if (!cleanup || undoing) return;
    setUndoing(true);
    try {
      await api("/api/bots/" + bot.id + "/memory/review/undo", { method: "POST", body: JSON.stringify(cleanup.changes) });
      setCleanup(null);
      setError("");
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409 ? t("memoryReview.changed") : t("memoryReview.saveError"));
    } finally {
      setUndoing(false);
    }
  }

  if (reviewing && canReview) return <MemoryReview bot={bot} details={reviewing === "details" ? cleanup?.groups : undefined} onClose={onClose} finish={result => {
    if (result) setCleanup(result);
    setError("");
    setReviewing(false);
  }} />;

  return <BotInstructionsDialog bot={bot} title={t("botPanel.memoryRow")} onClose={() => leave(onClose)} onEscape={() => guard.leave ? guard.leave() : onClose()} hideFooter={editing}
    description={canReview && cleanup && <span role="status" className="flex flex-wrap items-center gap-2">
      <CheckCircle2 size={16} className="text-accent-text" />
      {error || (cleanup.edited ? t("memoryReview.edited", { count: cleanup.edited, removed: cleanup.removed })
        : t(cleanup.hidden ? "memoryReview.doneHidden" : "memoryReview.done", { count: cleanup.removed }))}
      {!error && cleanup.remaining != null && <span>{t("memoryReview.remaining", { count: cleanup.remaining })}</span>}
      <button type="button" className="text-accent-text hover:underline" disabled={undoing} onClick={() => setReviewing("details")}>{t("memoryReview.details")}</button>
      <button type="button" className="inline-flex items-center gap-1 text-accent-text hover:underline" disabled={undoing} onClick={undo}><Undo2 size={15} />{t("common.undo")}</button>
    </span>}
    className="h-[min(760px,calc(100dvh-2rem))]"
    headerContent={sharedAvailable && <div className="flex flex-wrap items-center gap-2">
      <div role="tablist" aria-label={t("botPanel.memoryRow")}
        className="flex w-fit max-w-full gap-0.5 rounded-full bg-ink/[0.05] p-[3px]"
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : active === "bot" ? 1 : 0;
          select(scopes[next], event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]);
        }}>
        {scopes.map((value) => <button key={value} type="button" role="tab" id={`${id}-tab-${value}`}
          aria-controls={`${id}-panel-${value}`} aria-selected={active === value} tabIndex={active === value ? 0 : -1}
          onClick={() => select(value)}
          className={cn("h-[26px] min-w-0 shrink truncate rounded-full px-3 text-[13px] leading-[18px] transition-colors", active === value ? "bg-ink/[0.1] font-medium text-ink" : "text-ink-secondary hover:bg-ink/[0.05] hover:text-ink")}>
          {t(value === "bot" ? "memoryPage.thisBot" : "memoryPage.allBots")}
        </button>)}
      </div>
      <HelpTip key={active} text={t(active === "bot" ? "memoryPage.description" : "teamMemory.description")} />
      {canReview && <button type="button" disabled={undoing} onClick={() => setReviewing(true)}
        className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full bg-control px-3.5 text-[13px] font-medium text-ink hover:bg-raised-hover">
        <BrushCleaning size={15} className="text-accent-text" />{t("memoryReview.title")}
      </button>}
    </div>}>
    <div data-panel-page-view="memory" className="h-full" inert={undoing}>
      <div data-memory-panel="" role={sharedAvailable ? "tabpanel" : undefined} id={`${id}-panel-bot`} aria-labelledby={sharedAvailable ? `${id}-tab-bot` : undefined}
        hidden={active !== "bot"} className="h-full overflow-y-auto [scrollbar-gutter:stable]">
        <MemoryPage key={cleanup?.changes[0]} guard={guard} bot={bot} derived={derived} />
      </div>
      {sharedAvailable && <div role="tabpanel" id={`${id}-panel-all`} aria-labelledby={`${id}-tab-all`}
        hidden={active !== "all"} className="h-full overflow-y-auto [scrollbar-gutter:stable]">
        {sharedVisited && <AccountMemoryPanel guard={guard} />}
      </div>}
    </div>
  </BotInstructionsDialog>;
}
