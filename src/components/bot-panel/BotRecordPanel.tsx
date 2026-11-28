import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { Bot } from "@/state/store";
import { BotAvatar } from "../Avatar";
import { useCaptionChrome } from "../DesktopCapabilities";

export function BotRecordPanel({ bot, name, kind, title, label, icon: Icon, actions, children }: {
  bot?: Bot;
  name?: string;
  kind: "activity" | "inspector" | "execution";
  title: string;
  label: string;
  icon: LucideIcon;
  actions: ReactNode;
  children: ReactNode;
}) {
  const { dragProps } = useCaptionChrome();
  return (
    <aside id={kind === "execution" ? "execution-panel" : undefined} aria-label={label} data-bot-record-panel={kind}
      className="animate-panel-in relative flex h-full min-w-0 w-[400px] max-w-full shrink-0 flex-col border-l border-hairline/40 bg-app motion-reduce:animate-none max-md:absolute max-md:inset-0 max-md:z-40 max-md:w-full">
      <div {...dragProps} className={kind === "execution" ? "flex h-[58px] shrink-0 items-center justify-end gap-2.5 px-4" : "flex h-[50px] shrink-0 items-start justify-end gap-2.5 px-[13px] pt-[13px]"}>
        {kind === "execution" && <>
          {bot ? <BotAvatar bot={bot} size={26} state="idle" /> : <span aria-hidden className="flex size-[26px] shrink-0 items-center justify-center rounded-full bg-raised text-[13px] text-ink-secondary">{name?.slice(0, 1)}</span>}
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-medium text-ink">{bot?.name ?? name}</h2>
        </>}
        {actions}
      </div>
      <div className={kind === "execution" ? "shrink-0 px-4 pb-3 pt-2" : "shrink-0 px-4 pb-5 pt-3.5 text-center"}>
        {kind !== "execution" && bot && <>
          <div aria-hidden="true" className="flex justify-center"><BotAvatar bot={bot} size={64} state="idle" /></div>
          <h2 className="mt-3 break-words text-[20px] font-medium leading-7 text-ink">{bot.name}</h2>
        </>}
        <h3 className={kind === "execution" ? "flex items-center gap-2 text-[18px] font-medium leading-6 text-ink" : "mt-1.5 flex items-center justify-center gap-1.5 text-[13px] font-medium text-ink-secondary"}>
          <Icon size={14} aria-hidden="true" />{title}
        </h3>
      </div>
      {children}
    </aside>
  );
}
