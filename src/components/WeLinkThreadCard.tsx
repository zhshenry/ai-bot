import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, History, Mail, MessageCircle, Users, X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import type { CommunicationContent } from "@/lib/communication-card-data";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { WeLinkBody } from "./WeLinkBody";
import { CommunicationCard, CommunicationCopy } from "./CommunicationCard";
import { ELEVATED_CARD } from "./elevated";

const VISIBLE = 4;
const control = "rounded-lg text-ink-secondary hover:bg-ink/5 hover:text-ink focus-visible:ring-2 focus-visible:ring-focus";
const sender = (item: CommunicationContent) => item.isSelf ? t("communication.me") : item.senderName || item.from || t("communication.senderUnknown");
const clock = (time: number) => new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
const day = (time: number) => new Date(time).toLocaleDateString();

function Lines({ items, threadId, showDates }: { items: CommunicationContent[]; threadId: string; showDates: boolean }) {
  return <div className="flex min-w-0 flex-col gap-3">
    {items.map((item, index) => {
      if (item.kind === "mail") return <CommunicationCard key={item.messageId ?? index} data={item} threadId={threadId} />;
      const previous = items[index - 1]?.time;
      return <div key={index} data-history-message="" data-mine={item.isSelf}
        className={cn("min-w-0 max-w-[90%]", item.isSelf ? "self-end" : "self-start")}>
        <div className={cn("mx-1 mb-1 flex flex-wrap items-baseline gap-x-2 text-[12px] leading-[18px] text-ink-secondary", item.isSelf && "justify-end")}>
          <bdi className="[overflow-wrap:anywhere]">{sender(item)}</bdi>
          {item.time !== undefined && <time>{showDates && (previous === undefined || day(previous) !== day(item.time)) && day(item.time) + " "}{clock(item.time)}</time>}
        </div>
        {item.quotedText && <blockquote className="mb-1 border-s-2 border-ink/20 ps-2 text-[13px] text-ink-secondary [overflow-wrap:anywhere]">{item.quotedText}</blockquote>}
        <WeLinkBody key={JSON.stringify([threadId, item.sourceId, item.bodyKey])} data={item} threadId={threadId}>
          {item.partial && <span className="text-[12px] text-ink-secondary">{t("communication.excerpt")}</span>}
          <div dir="auto" className={cn("whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-[15px] leading-[23px] [overflow-wrap:anywhere]",
            item.isSelf ? "rounded-br bg-accent/10" : "rounded-bl bg-ink/[0.05]")}>{item.text}</div>
        </WeLinkBody>
      </div>;
    })}
  </div>;
}

function HistoryDialog({ title, items, copy, onClose, threadId }: { title: string; threadId: string; items: CommunicationContent[]; copy: string; onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  useModalDialog(dialog, onClose);
  return createPortal(<div data-thread-overlay className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-3"
    onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} role="dialog" tabIndex={-1} aria-modal="true" aria-label={title}
      className="flex h-[min(750px,90dvh)] w-full max-w-[620px] flex-col overflow-hidden rounded-3xl bg-composer text-ink shadow-2xl outline-none">
      <header className="flex shrink-0 items-center gap-2 border-b border-ink/10 p-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-semibold [overflow-wrap:anywhere]">{title}</h2>
          <p className="text-[13px] text-ink-secondary">WeLink · {t(items[0]?.kind === "mail" ? "communication.mailSummary" : "communication.loaded", { count: items.length })}</p>
        </div>
        <CommunicationCopy text={copy} />
        <button type="button" className={cn(control, "p-2")} aria-label={t("common.close")} onClick={onClose}><X size={18} /></button>
      </header>
      <div tabIndex={0} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 [scrollbar-gutter:stable]"><Lines items={items} threadId={threadId} showDates /></div>
    </div>
  </div>, document.body);
}

export function WeLinkThreadCard({ items, threadId, compact }: { items: CommunicationContent[]; threadId: string; compact: boolean }) {
  const [expanded, setExpanded] = useState(!compact);
  const [history, setHistory] = useState(false);
  const bodyId = useId();
  const latest = items[items.length - 1]!;
  const conversation = latest.conversation ?? "";
  const mail = latest.kind === "mail", group = conversation.startsWith("group:");
  const Icon = mail ? Mail : group ? Users : MessageCircle;
  const title = mail ? latest.subject || t("communication.mailThread") : latest.conversationName ||
    (group ? t("communication.group", { group: conversation.slice(6) }) : conversation.replace(/^user:/, "") || sender(latest));
  const earlier = items.length - VISIBLE;
  const copy = [title, ...items.map(item => [item.time !== undefined && new Date(item.time).toLocaleString(), sender(item),
    item.subject, item.partial && t("communication.excerpt"), item.text].filter(Boolean).join("  "))].join("\n");
  const sameDay = latest.time !== undefined && items.every(item => item.time !== undefined && day(item.time) === day(latest.time!));
  return <section data-communication-card="thread" aria-label={title} className={cn("w-full min-w-0 rounded-[23px] p-4 text-ink sm:p-5", ELEVATED_CARD)}>
    <header className="relative flex items-center gap-2">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-ink/5 text-ink-secondary sm:size-10"><Icon size={21} /></span>
      <div className="min-w-0 flex-1">
        <h3 className="text-[16px] font-semibold [overflow-wrap:anywhere]">{title}</h3>
        <p className="text-[13px] leading-5 text-ink-secondary">WeLink · {sameDay && (day(latest.time!) === day(Date.now()) ? t("communication.today") : day(latest.time!)) + " · "}{items.length === 1 ? t(mail ? "communication.receivedMail" : "communication.receivedMessage") : t(mail ? "communication.mailSummary" : "communication.loaded", { count: items.length })}</p>
      </div>
      <CommunicationCopy text={copy} />
      <button type="button" className={cn(control, "flex size-8 shrink-0 items-center justify-center after:absolute after:inset-0")}
        aria-controls={bodyId} aria-expanded={expanded} aria-label={t(expanded ? "communication.collapseHistory" : "communication.expandHistory")}
        onClick={() => setExpanded(!expanded)}><ChevronDown size={19} className={expanded ? "rotate-180" : undefined} /></button>
    </header>
    <div id={bodyId} className="mt-3 border-t border-ink/10 pt-3">
      {expanded ? <>
        {earlier > 0 && <button type="button" aria-haspopup="dialog" onClick={() => setHistory(true)}
          className={cn(control, "mx-auto mb-2 flex min-h-8 items-center gap-1.5 px-2 text-[13px]")}>
          <History size={15} />{t(mail ? earlier === 1 ? "communication.earlierMailOne" : "communication.earlierMail" : earlier === 1 ? "communication.earlierOne" : "communication.earlier", { count: earlier })}<ChevronRight size={14} />
        </button>}
        <Lines items={items.slice(-VISIBLE)} threadId={threadId} showDates={!sameDay} />
      </> : <div className="flex items-center gap-3 text-[14px]">
        <span className="min-w-0 flex-1 truncate"><bdi className="font-medium">{sender(latest)}</bdi> · {latest.text}</span>
        {latest.partial && <span className="text-[12px] text-ink-secondary">{t("communication.excerpt")}</span>}
        {latest.time !== undefined && <time className="text-[12px] text-ink-secondary">{clock(latest.time)}</time>}
      </div>}
    </div>
    {history && <HistoryDialog threadId={threadId} title={title + " · " + t(mail ? "communication.mailThread" : "communication.history")} items={items} copy={copy} onClose={() => setHistory(false)} />}
  </section>;
}
