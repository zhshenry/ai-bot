import { UserMinus } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { type Bot } from "@/state/store";
import { useStoreDispatch } from "@/state/store-select";

/** Demotes the default bot to a regular bot: the mark is cleared server-side, so it can then be archived or deleted. */
export function DemoteDefaultBotItem({ bot, onDone, className = "flex w-full items-center gap-3 px-3.5 py-2 text-left text-[14px]" }: { bot: Bot; onDone: () => void; className?: string }) {
  const dispatch = useStoreDispatch();
  return (
    <button
      type="button"
      role="menuitem"
      data-default-bot-demote=""
      onClick={() => {
        dispatch({ type: "updateBot", botId: bot.id, patch: { defaultBot: null } });
        onDone();
      }}
      title={t("defaultBot.demoteHint")}
      className={cn(className, "text-ink hover:bg-menu-hover")}
    >
      <UserMinus size={16} className="text-ink-secondary" />
      {t("defaultBot.demote")}
    </button>
  );
}
