import { use } from "react";
import { ChevronRight } from "lucide-react";
import type { BotExchangeRef } from "../../shared/bot-exchange";
import type { BotExchangeGroup } from "@/lib/bot-exchange";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { BotAvatar } from "./Avatar";
import { OpenExchangeContext } from "./HandoffExchange";
import { SidebarPopoverMenu } from "./SidebarPopoverMenu";

export function BotExchangeRow({ group, botId, bots }: { group: BotExchangeGroup; botId: string; bots: readonly Bot[] }) {
  const open = use(OpenExchangeContext);
  const first = group.messages[0];
  const peers = new Map<string, { peer: BotExchangeRef["from"]; ref: BotExchangeRef }>();
  for (const ref of group.messages) {
    const peer = ref.from.botId === botId ? ref.to : ref.from;
    if (!peers.has(peer.botId)) peers.set(peer.botId, { peer, ref });
  }
  const members = [...peers.values()];
  const visit = (peer: BotExchangeRef["from"], ref: BotExchangeRef) => open?.({
    kind: "pair", first: { botId, name: bots.find((bot) => bot.id === botId)?.name ?? botId }, second: peer,
    anchorId: ref.id, returnToId: first.id,
  });
  const face = (peer: BotExchangeRef["from"]) => <span aria-hidden="true" className="shrink-0"><BotAvatar bot={bots.find((bot) => bot.id === peer.botId) ?? peer} state="happy" size={20} animated={false} /></span>;
  const buttonClass = "inline-flex min-h-8 min-w-0 items-center gap-1.5 rounded-lg px-1.5 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent";
  const count = t("chat.exchange.count", { count: group.messages.length });
  if (members.length === 1) {
    const { peer, ref } = members[0];
    return <div className="flex w-full justify-center" data-bot-message={first.id}>
      <button type="button" disabled={!open} onClick={() => visit(peer, ref)} className={`${buttonClass} max-w-full text-[13px] text-ink-secondary`}>
        <span className="shrink-0">{group.messages.length === 1 ? t(first.from.botId === botId ? "chat.exchange.sent" : "chat.exchange.received") : t("chat.exchange.with")}</span>
        {face(peer)}<span className="truncate font-medium text-ink">{peer.name}</span>
        {group.messages.length > 1 && <span className="shrink-0">{count}</span>}
        <ChevronRight size={14} className="shrink-0" aria-hidden="true" />
      </button>
    </div>;
  }
  return <div data-bot-message={first.id} className="@container/chat flex w-full min-w-0 items-center justify-center gap-0.5 text-[13px] text-ink-secondary">
    <span className="shrink-0">{t("chat.exchange.with")}</span>
    <span className="hidden min-w-0 items-center @min-[640px]/chat:flex">
      {members.map(({ peer, ref }) => <button key={peer.botId} type="button" disabled={!open} onClick={() => visit(peer, ref)} className={buttonClass}>
        {face(peer)}<span className="max-w-24 truncate font-medium text-ink">{peer.name}</span>
      </button>)}
    </span>
    <span className="shrink-0 @min-[640px]/chat:hidden">{t("chat.exchange.bots", { count: members.length })}</span>
    <span className="shrink-0">{count}</span>
    <SidebarPopoverMenu ariaLabel={t("chat.exchange.participants")} align="end" triggerClassName={buttonClass}
      items={members.map(({ peer, ref }) => ({ key: peer.botId, label: peer.name, icon: face(peer), onSelect: () => visit(peer, ref) }))}
      renderTrigger={() => <ChevronRight size={14} aria-hidden="true" />} />
  </div>;
}
