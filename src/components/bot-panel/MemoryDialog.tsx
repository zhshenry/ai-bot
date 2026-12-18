import { useId, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";
import { BotInstructionsDialog } from "../BotInstructionsDialog";
import { AccountMemoryPanel } from "../TeamMemoryDialog";
import { HelpTip } from "../bot-settings/HelpTip";
import type { MemoryGuard } from "./MemoryEditor";
import { MemoryPage, type PageContext } from "./pages";

export function MemoryDialog({ bot, derived, onClose }: PageContext & { onClose: () => void }) {
  const sharedAvailable = useStoreSelector((state) => !state.config?.team);
  const [scope, setScope] = useState<"bot" | "all">("bot");
  const [sharedVisited, setSharedVisited] = useState(false);
  const id = useId();
  const active = sharedAvailable ? scope : "bot";
  const scopes = ["bot", "all"] as const;
  const [editing, setEditing] = useState(false);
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

  return <BotInstructionsDialog bot={bot} title={t("botPanel.memoryRow")} onClose={() => leave(onClose)} onEscape={() => guard.leave ? guard.leave() : onClose()} hideFooter={editing}
    className="h-[min(760px,calc(100dvh-2rem))]"
    headerContent={sharedAvailable && <div className="flex items-center gap-2">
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
    </div>}>
    <div data-panel-page-view="memory" className="h-full">
      <div data-memory-panel="" role={sharedAvailable ? "tabpanel" : undefined} id={`${id}-panel-bot`} aria-labelledby={sharedAvailable ? `${id}-tab-bot` : undefined}
        hidden={active !== "bot"} className="h-full overflow-y-auto [scrollbar-gutter:stable]">
        <MemoryPage guard={guard} bot={bot} derived={derived} />
      </div>
      {sharedAvailable && <div role="tabpanel" id={`${id}-panel-all`} aria-labelledby={`${id}-tab-all`}
        hidden={active !== "all"} className="h-full overflow-y-auto [scrollbar-gutter:stable]">
        {sharedVisited && <AccountMemoryPanel guard={guard} />}
      </div>}
    </div>
  </BotInstructionsDialog>;
}
