import { use, useRef } from "react";
import { Bot as BotIcon, LoaderCircle, Monitor, X } from "lucide-react";
import { BotComputerLayoutContext } from "@/lib/bot-computer-layout";
import type { Bot } from "@/state/store";
import { useStoreDispatch } from "@/state/store-select";
import { releaseComputerPanelFocus, useComputerPanelEscape } from "@/lib/computer-panel-focus";
import { useActiveLocale } from "@/lib/use-active-locale";
import { t } from "@/lib/i18n";
import { useComputerPanelResize } from "./computer-panel-resize";
import { roundButtonCls } from "./bot-panel/rows";

export function ComputerPanelLoading({ bot, hidden = false }: { bot: Bot; hidden?: boolean }) {
  useActiveLocale();
  const dispatch = useStoreDispatch();
  const layout = use(BotComputerLayoutContext);
  const { panelWidth, separatorRef } = useComputerPanelResize({ columns: true });
  const panelRef = useRef<HTMLElement>(null);
  const closePanel = () => {
    releaseComputerPanelFocus(panelRef.current, bot.id);
    dispatch({ type: "toggleComputer", open: false });
  };
  useComputerPanelEscape(panelRef, closePanel);
  return (
    <aside
      ref={panelRef}
      data-computer-panel
      data-computer-panel-loading
      role="dialog"
      aria-labelledby="computer-panel-title"
      aria-busy="true"
      hidden={hidden}
      inert={hidden}
      aria-hidden={hidden || undefined}
      className={"animate-panel-in relative flex h-full max-w-full shrink-0 flex-col border-l border-hairline/40 bg-app motion-reduce:animate-none max-md:absolute max-md:inset-0 max-md:w-full!" + (hidden ? " hidden!" : "")}
      style={{ width: panelWidth }}
    >
      <div ref={separatorRef} aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5" />
      <div className="ml-1.5 flex h-[50px] shrink-0 items-start gap-2.5 pl-[7px] pr-[13px] pt-[13px]">
        <div className="flex h-[34px] min-w-0 flex-1 items-center gap-2 ps-1 text-[14px]">
          <Monitor size={16} aria-hidden="true" className="shrink-0 text-ink-secondary" />
          <span id="computer-panel-title" className="truncate font-medium text-ink">{t("botPanel.tab.computer")} · {bot.name}</span>
        </div>
        {layout?.fullScreen && <button type="button" aria-label={t("chat.openProfileAria", { name: bot.name })} onClick={() => dispatch({ type: "toggleSettings", open: true })} className={roundButtonCls}><BotIcon size={16} aria-hidden="true" /></button>}
        <button
          type="button"
          data-computer-panel-close
          autoFocus
          aria-label={t("computer.close")}
          title={t("computer.close")}
          onClick={closePanel}
          className={roundButtonCls}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div aria-hidden="true" className="mx-4 h-9 shrink-0 border-b border-hairline/40" />
      <div role="status" aria-label={t("chat.computer")} className="flex min-h-0 flex-1 items-center justify-center">
        <LoaderCircle size={20} aria-hidden="true" className="animate-spin text-ink-secondary motion-reduce:animate-none" />
      </div>
    </aside>
  );
}
