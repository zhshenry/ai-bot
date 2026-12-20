import { useRef, useState } from "react";
import { Check, ChevronDown, Search, UsersRound } from "lucide-react";
import { BotAvatar } from "@/components/Avatar";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { GENERAL_DEPARTMENT } from "@/lib/department-filter";
import { t } from "@/lib/i18n";
import type { BotApartFromTurns } from "@/state/apart-from-turns";
import { BOT_DRAG_TYPE } from "./LimitResetMarkers";

export function AutomationBotFilter({ bots, teamNames, value, onChange }: {
  bots: readonly BotApartFromTurns[];
  teamNames?: readonly string[];
  value: string;
  onChange: (id: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = bots.find((bot) => bot.id === value);
  const normalized = query.trim().toLocaleLowerCase();
  const matches = open ? bots.filter((bot) => !normalized || [bot.name, bot.title, bot.description].join(" ").toLocaleLowerCase().includes(normalized)) : [];
  const close = () => { setOpen(false); setQuery(""); };
  usePopoverDismiss(open, root, close);
  const choose = (id: string) => {
    onChange(id);
    close();
    root.current?.querySelector("button")?.focus();
  };
  const row = "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-ink hover:bg-raised";
  const botRow = (bot: BotApartFromTurns) => (
    <button type="button" key={bot.id} className={row} aria-pressed={bot.id === value} onClick={() => choose(bot.id)}
      draggable onDragStart={(event) => { event.dataTransfer.effectAllowed = "copy"; event.dataTransfer.setData(BOT_DRAG_TYPE, bot.id); }} onDragEnd={close}>
      <BotAvatar bot={bot} size={24} animated={false} /><span className="truncate">{bot.name}</span>
      {bot.id === value && <Check size={15} className="ml-auto shrink-0 text-accent" />}
    </button>
  );
  return (
    <div ref={root} className="relative min-w-0">
      <button type="button" data-automation-bot-filter="" aria-expanded={open} onClick={() => open ? close() : setOpen(true)}
        className="flex h-8 max-w-[160px] items-center gap-2 rounded-lg border border-hairline/50 bg-control px-2.5 text-[13px] text-ink hover:bg-raised">
        {selected && <BotAvatar bot={selected} size={18} animated={false} />}
        <span className="truncate">{selected?.name ?? t("automations.allBots")}</span><ChevronDown size={14} className="shrink-0" />
      </button>
      {open && <div className="absolute right-0 top-full z-50 mt-1.5 flex max-h-[55vh] w-[230px] flex-col rounded-xl border border-hairline/40 bg-card p-1.5 shadow-lg max-md:fixed max-md:inset-x-0 max-md:top-32 max-md:mx-auto">
        <label className="mx-1 my-1 flex items-center gap-2 rounded-lg bg-control px-2 text-ink-secondary focus-within:ring-1 focus-within:ring-accent">
          <Search size={14} />
          <input type="search" autoFocus aria-label={t("routines.sidebar.searchBots")} placeholder={t("routines.sidebar.searchBots")}
            className="h-8 min-w-0 flex-1 text-[13px] text-ink outline-none" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div role="group" aria-label={t("routines.sidebar.myBots")} className="min-h-0 overflow-y-auto">
          {!normalized && <button type="button" className={row} aria-pressed={!selected} onClick={() => choose("all")}>
            <UsersRound size={18} />{t("automations.allBots")}{!selected && <Check className="ml-auto text-accent" size={15} />}
          </button>}
          {teamNames ? [...teamNames, GENERAL_DEPARTMENT].map(team => {
            const members = matches.filter(bot => (bot.section || GENERAL_DEPARTMENT) === team);
            if (!members.length) return null;
            const name = team === GENERAL_DEPARTMENT ? t("automations.generalDepartment") : team;
            return (
              <div key={team} role="group" aria-label={name} className="mt-1 border-t border-hairline/50 pt-1 first:mt-0 first:border-0">
                <div title={name} className="truncate px-2 py-1 text-[12px] font-medium text-ink-secondary">{name}</div>
                {members.map(botRow)}
              </div>
            );
          }) : matches.map(botRow)}
          {!matches.length && <p className="p-3 text-center text-[13px] text-ink-secondary">{t(bots.length ? "routines.sidebar.noMatch" : "routines.sidebar.noBots")}</p>}
        </div>
      </div>}
    </div>
  );
}
