import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeftRight, ChevronLeft } from "lucide-react";
import type { BotExchangePage } from "../../shared/bot-exchange";
import { api } from "@/state/api";
import { listenLiveFrames } from "@/lib/live-events";
import { localDay } from "@/lib/transcript-derivations";
import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";
import { useCaptionChrome } from "./DesktopCapabilities";
import { BotAvatar } from "./Avatar";
import { ChatMarkdown } from "./ChatMarkdown";
import { DaySeparator } from "./DaySeparator";
import { MessageAttachmentGallery } from "./AttachmentGallery";
import { ChatBackdrop, GlassBar, GlassScrollFrame } from "./GlassScrollFrame";
import { SIMPLE_BOT_BUBBLE, SIMPLE_BUBBLE_MAX } from "./chat-bubble";
import { cn } from "@/lib/cn";
import type { PairExchange } from "./HandoffExchange";

export function BotPairConversation({ exchange, onBack }: { exchange: PairExchange; onBack(): void }) {
  const { first, second, anchorId } = exchange;
  const [page, setPage] = useState<BotExchangePage | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState(anchorId ? `around=${encodeURIComponent(anchorId)}` : "");
  const [revision, setRevision] = useState(0);
  const bots = useStoreSelector((state) => state.bots);
  const { dragProps, noDragStyle } = useCaptionChrome();
  const list = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const loadedQuery = useRef<string | null>(null);
  const placedQuery = useRef<string | null>(null);
  const label = t("chat.handoffExchange.label", { asker: first.name, helper: second.name });
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(false);
    void api<BotExchangePage>(`/api/bots/${encodeURIComponent(first.botId)}/exchanges/${encodeURIComponent(second.botId)}?${query}`)
      .then((result) => { if (current) { loadedQuery.current = query; setPage(result); } })
      .catch(() => { if (current) setError(true); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [first.botId, second.botId, query, revision]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = listenLiveFrames({ onFrame(frame) {
      if ((frame.kind === "message" || frame.kind === "message.patch") && frame.message.botExchange
        && [first.botId, second.botId].every((id) => frame.message.botExchange!.from.botId === id || frame.message.botExchange!.to.botId === id)) {
        clearTimeout(timer); timer = setTimeout(reload, 150);
      }
    }, onMissedFrames: reload });
    return () => { off(); clearTimeout(timer); };
  }, [first.botId, second.botId, reload]);
  useLayoutEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    if (!page || loading || loadedQuery.current !== query || placedQuery.current === query) return;
    placedQuery.current = query;
    const target = list.current?.querySelector<HTMLElement>(`[data-exchange-message="${CSS.escape(anchorId ?? "")}"]`);
    if (target && query.startsWith("around=")) target.scrollIntoView?.({ block: "center" });
    else if (list.current) list.current.scrollTop = query.startsWith("after=") ? 0 : list.current.scrollHeight;
  }, [page, loading, query, revision, anchorId]);
  const changePage = (direction: "before" | "after") => {
    const line = direction === "before" ? page?.messages[0] : page?.messages.at(-1);
    if (line) setQuery(`${direction}=${encodeURIComponent(line.id)}`);
  };
  const face = (who: PairExchange["first"]) => <span aria-hidden="true" className="shrink-0"><BotAvatar bot={bots.find((bot) => bot.id === who.botId) ?? { name: who.name, color: who.color ?? "blue" }} state="happy" size={22} animated={false} /></span>;
  return <main data-bot-pair={`${first.botId}:${second.botId}`} data-look="chat" className="relative flex h-full min-w-0 flex-1 flex-col bg-app" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onBack(); } }}>
    <ChatBackdrop />
    <GlassScrollFrame className="flex-1 [--glass-tint:var(--color-app)]">
      <GlassBar edge="top" className="z-[25]">
        <div {...dragProps} data-look="chat-header" className="grid min-h-14 grid-cols-[minmax(0,1fr)_minmax(0,auto)_minmax(0,1fr)] items-center gap-2 px-5 max-md:pl-14 max-md:pr-3">
          <button type="button" ref={back} data-exchange-back aria-label={t("chat.exchange.back")} title={t("chat.exchange.back")} style={noDragStyle} onClick={onBack} className="inline-flex min-h-9 shrink-0 items-center justify-self-start gap-1 rounded-full px-2 text-[13px] text-ink-secondary hover:bg-raised">
            <ChevronLeft size={16} aria-hidden="true" /><span className="max-md:hidden">{t("chat.exchange.back")}</span>
          </button>
          <div style={noDragStyle} role="group" aria-label={label} className="flex min-w-0 max-w-full items-center gap-2 rounded-full bg-panel px-3 py-1.5 text-[14px] text-ink shadow-sm ring-1 ring-hairline/40">
            {face(first)}<span className="max-w-32 truncate">{first.name}</span><ArrowLeftRight size={14} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
            {face(second)}<span className="max-w-32 truncate">{second.name}</span>
          </div>
        </div>
      </GlassBar>
      <div ref={list} className="glass-scroller h-full overflow-x-hidden overflow-y-auto overscroll-y-contain px-4">
        <div role="log" aria-label={label} aria-busy={loading} className="glass-scroller-content chat-column flex w-full flex-col gap-4 pb-8">
          {page?.hasEarlier && <button disabled={loading} onClick={() => changePage("before")} className="min-h-8 text-[13px] text-accent-text">{t("chat.exchange.earlier")}</button>}
          {page?.messages.map((message, index) => <Fragment key={message.id}>
            {(!index || localDay(page.messages[index - 1].at) !== localDay(message.at)) && <DaySeparator at={message.at} today={localDay(Date.now())} simple />}
            <div data-exchange-message={message.id} className="flex min-w-0 flex-col items-start gap-1 scroll-my-4">
              <div className="flex items-center gap-2 text-[12px] text-ink-secondary">{face(message.from)}<span className="font-medium">{message.from.name}</span><time dateTime={new Date(message.at).toISOString()}>{new Date(message.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time></div>
              <div data-chat-bubble="simple" className={cn("chat-text w-fit", SIMPLE_BOT_BUBBLE, SIMPLE_BUBBLE_MAX, message.id === anchorId && "ring-1 ring-accent/40")}><ChatMarkdown text={message.text} /></div>
              {message.attachments?.length ? <MessageAttachmentGallery text={message.text} attachments={message.attachments} message={{ threadId: message.threadId, messageId: message.messageId }} /> : null}
            </div>
          </Fragment>)}
          {!page?.messages.length && <p className="py-6 text-center text-[13px] text-ink-secondary">{t(loading ? "chat.handoffExchange.loading" : error ? "chat.handoffExchange.failed" : "chat.handoffExchange.empty")}</p>}
          {error && <button onClick={reload} className="min-h-9 rounded-full px-3 text-[13px] text-accent-text">{t("common.tryAgain")}</button>}
          {page?.hasLater && <button disabled={loading} onClick={() => changePage("after")} className="min-h-8 text-[13px] text-accent-text">{t("chat.exchange.later")}</button>}
        </div>
      </div>
    </GlassScrollFrame>
  </main>;
}
