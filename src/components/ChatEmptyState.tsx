

import { type Bot } from "@/state/store";

import { composerDraftKey, isIslandChat } from "@/lib/composer-surface";
import { replaceComposerText } from "@/lib/drafts";
import { t } from "@/lib/i18n";
import { BotAvatar } from "./Avatar";

function IslandWelcome({ bot }: { bot: Bot }) {
  const pick = (prompt: string) => {
    replaceComposerText(composerDraftKey(`bot:${bot.id}:${bot.threadId}`), prompt);
    document.querySelector<HTMLTextAreaElement>("[data-composer-row] textarea")?.focus();
  };
  return <div className="island-chat-welcome"><BotAvatar bot={bot} state="idle" size={54} motion="none" motionKey={0} />
    <h2>{t("island.startChat", { name: bot.name })}</h2><p>{t("island.startHint")}</p>
    <div className="island-prompts">{[t("island.promptToday"), t("island.promptTeam")].map(prompt => <button type="button" key={prompt} onClick={() => pick(prompt)}>{prompt}</button>)}</div>
  </div>;
}

/** A chat with no messages yet: the bot, its name (renamable in Advanced) and what it is for. */
export function EmptyChat({ bot }: { bot: Bot }) {
  if (isIslandChat()) return <IslandWelcome bot={bot} />;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 py-24 text-center">
      <BotAvatar bot={bot} state="idle" size={64} motion="none" motionKey={0} />
      {<div className="text-[17px] font-semibold text-ink">{bot.name}</div>}
      <div className="max-w-[360px] text-[14px] text-ink-secondary">
        {bot.description || t("chat.emptyPrompt")}
      </div>
    </div>
  );
}
