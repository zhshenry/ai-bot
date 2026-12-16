import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, FileText, Info, Mail, Paperclip } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { formatBytes } from "@/lib/memory";
import { formatProgressSize } from "@/lib/live-activity";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { api } from "@/state/api";
import { communicationGroups, communicationRecords, type CommunicationContent, type communicationBatches } from "@/lib/communication-card-data";
import { CommunicationCopy } from "./CommunicationCard";
import { useWelinkBody } from "./WeLinkBody";
import { ELEVATED_CARD } from "./elevated";

type Batch = ReturnType<typeof communicationBatches>[number];
const focus = "rounded-md focus-visible:ring-2 focus-visible:ring-focus";
const sender = (item: CommunicationContent) => item.isSelf ? t("communication.me") : item.senderName || item.from || t("communication.senderUnknown");
function when(time?: number) {
  if (time === undefined) return "";
  const date = new Date(time);
  return date.toDateString() === new Date().toDateString() ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })
    : date.toLocaleDateString([], { month: "numeric", day: "numeric", ...(date.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
}

function Letter({ item, chain, reader }: { item: CommunicationContent; chain: boolean; reader: ReturnType<typeof useWelinkBody> }) {
  const [details, setDetails] = useState(false);
  const { body, state, load } = reader;
  const files = body?.details?.attachments ?? item.attachments;
  const text = body?.text ?? item.text;
  const fields = [
    [t("communication.from"), item.from],
    [t("communication.to"), (body?.details?.to ?? item.to)?.join(", ")],
    [t("communication.cc"), (body?.details?.cc ?? item.cc)?.join(", ")],
  ];
  return <div className={cn("min-w-0 [overflow-wrap:anywhere]", chain && "rounded-xl px-3 pb-2.5 pt-1.5", chain && (item.isSelf ? "bg-accent/10" : "bg-ink/[.035]"))}>
    <div className="flex items-center gap-1 text-[13px] text-ink-secondary">
      <span className="min-w-0 flex-1"><b className="me-2 font-semibold text-ink">{sender(item)}</b>{chain && when(item.time)}</span>
      <CommunicationCopy text={text} />
      <button type="button" aria-expanded={details} onClick={() => setDetails(!details)} className={cn(focus, "flex shrink-0 items-center gap-1 py-1")}>
        {t("communication.details")}<ChevronDown size={14} className={details ? "rotate-180" : undefined} />
      </button>
    </div>
    {details && <div className="mb-2 text-[12px] leading-5 text-ink-secondary">
      {fields.map(([label, value]) => value && <p key={label}>{label} · {value}</p>)}
      {item.time !== undefined && <p>{new Date(item.time).toLocaleString()}</p>}
    </div>}
    {(item.incompleteFields || body?.details?.incomplete) && <p className="text-[12px] text-ink-secondary">{t("communication.incompleteFields")}</p>}
    {text && <div dir="auto" tabIndex={0} className="max-h-80 overflow-auto overscroll-contain whitespace-pre-wrap text-[14px] leading-[22px]">{text}</div>}
    {item.hasAttachments && !files?.length && <p className="mt-1 flex items-center gap-1 text-[12px] text-ink-secondary"><Paperclip size={13} />{t("communication.hasFiles")}</p>}
    {item.partial && body?.nextOffset !== null && <div className="mt-1 text-[12px] text-ink-secondary">
      {state === "failed" ? <p role="status">{t("communication.bodyUnavailable")}</p> : !item.bodyKey || !item.sourceId ? t("communication.noBody") :
        <button type="button" disabled={state === "loading"} className={cn(focus, "py-1 text-[13px] text-accent-text")} onClick={load}>
          {t(state === "loading" ? "communication.reading" : body ? "communication.nextBody" : "communication.readBody")}
        </button>}
    </div>}
    {!!files?.length && <div className="mt-2 flex flex-col gap-1.5">
      {files.map((file, i) => <div key={i} className="flex items-center gap-2 rounded-xl bg-ink/5 px-3 py-2 text-[13px]">
        <FileText size={17} className="shrink-0 text-ink-secondary" /><span className="min-w-0 flex-1">{file.name}</span>
        <span className="shrink-0 text-[12px] text-ink-secondary">{formatProgressSize(file.size) ?? formatBytes(file.size)}</span>
      </div>)}
      <p className="text-[12px] text-ink-secondary">{t("communication.downloadUnavailable")}</p>
    </div>}
  </div>;
}

function EarlierLetter({ item, threadId }: { item: CommunicationContent; threadId: string }) {
  const reader = useWelinkBody(item, threadId);
  return <Letter item={item} chain reader={reader} />;
}

function Topic({ items, threadId, open, toggle }: { items: CommunicationContent[]; threadId: string; open: boolean; toggle(): void }) {
  const latest = items.at(-1)!;
  const reader = useWelinkBody(latest, threadId);
  const chain = items.length > 1;
  const count = t("communication.mailExchange", { count: items.length });
  const files = reader.body?.details?.attachments ?? latest.attachments;
  const subject = latest.subject || items.find(item => item.subject)?.subject || t("communication.noSubject");
  return <article data-communication-card="mail-received" className={cn("min-w-0 rounded-2xl", open ? "ring-1 ring-inset ring-ink/10" : "bg-ink/[.035] hover:bg-ink/[.055]")}>
    <button type="button" aria-expanded={open} className={cn(focus, "block w-full px-3 pt-3 text-start [overflow-wrap:anywhere] sm:px-4", open ? "pb-1" : "pb-3")} onClick={() => {
      if (!open && latest.partial && !reader.body && reader.state === "idle") void reader.load();
      toggle();
    }}>
      <span className="flex items-start gap-2">
        <strong dir="auto" className={cn("min-w-0 flex-1 text-[15px] font-semibold leading-[22px]", !open && "line-clamp-2")}>{subject}</strong>
        <span className="text-[12px] leading-[22px] text-ink-secondary">{open && chain ? count : when(latest.time)}</span>
        <ChevronDown size={16} className={cn("mt-0.5 shrink-0 text-ink-secondary", open && "rotate-180")} />
      </span>
      {!open && <>
        <span className="mt-1 flex flex-wrap items-center gap-x-1 text-[13px] text-ink-secondary">
          <span className="max-w-full truncate">{sender(latest)}</span>{chain && <> · {count}</>}
          {(!!files?.length || latest.hasAttachments) && <> · <Paperclip size={13} />{files?.length && !latest.incompleteFields && !reader.body?.details?.incomplete ?
            t(files.length === 1 ? "communication.mailFile" : "communication.mailFiles", { count: files.length }) : t("communication.hasFiles")}</>}
        </span>
        <span dir="auto" className="mt-1 line-clamp-2 text-[14px] leading-[22px]">{latest.text}</span>
      </>}
    </button>
    {open && <div className={cn("flex flex-col gap-2", chain ? "p-3 pt-2" : "px-3 pb-3 sm:px-4")}>
      {items.slice(0, -1).map((item, index) => <EarlierLetter key={item.messageId ?? index} item={item} threadId={threadId} />)}
      <Letter item={latest} chain={chain} reader={reader} />
    </div>}
  </article>;
}

function topicKey(items: CommunicationContent[], index: number) {
  const item = items.at(-1)!;
  return JSON.stringify([item.conversation, item.messageId ?? index, item.sourceId, item.bodyKey]);
}

export function WeLinkMailCard({ batch, threadId, history, reason }: {
  batch: Batch; threadId: string; history: ReactNode; reason(value: string): string;
}) {
  const [expanded, setExpanded] = useState(true);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState(() => batch.records.length === 1 && !batch.records[0]!.partial ? topicKey(batch.records, 0) : "");
  const [extra, setExtra] = useState<Array<{ source: string; query: string; cursor: string; page: Record<string, unknown> }>>([]);
  const [status, setStatus] = useState<"ready" | "loading" | "failed">("ready");
  const active = useRef<AbortController | null>(null);
  const owner = useOwnerOrAdmin();
  useEffect(() => () => active.current?.abort(), []);
  const pending = new Map(batch.pending), gaps = new Map(batch.gaps);
  const records = [...batch.records];
  for (const { source, query, cursor, page } of extra) {
    const target = pending.get(query);
    if (!target || target.cursor !== cursor || target.source !== source) continue;
    records.push(...communicationRecords(page).map(item => ({ ...item, sourceId: source, pageQuery: query })));
    if (typeof page.nextCursor === "string" && page.nextCursor) pending.set(query, { ...target, cursor: page.nextCursor });
    else pending.delete(query);
    gaps.set(query, String((page.coverage as { reason?: string }).reason ?? "unknown"));
  }
  const groups = extra.length ? communicationGroups(records).sort((a, b) => (b.at(-1)?.time ?? 0) - (a.at(-1)?.time ?? 0)) : batch.groups;
  const count = groups.reduce((sum, items) => sum + items.length, 0);
  const folder = batch.folders.size === 1 ? [...batch.folders][0] : "";
  const summary = [
    folder === "inbox" ? t("communication.inbox") : folder === "sentitems" || folder === "sent" ? t("communication.sent") : folder === "drafts" ? t("communication.drafts") : "",
    t(count === 1 ? "communication.mailOne" : "communication.mailCount", { count }),
    groups.length > 1 && t("communication.topicCount", { count: groups.length }),
  ].filter(Boolean).join(" · ");
  const load = async () => {
    if (!owner || active.current) return;
    const [query, target] = [...pending][0] ?? [];
    if (!query || !target?.cursor) return;
    const { source, cursor } = target;
    const abort = new AbortController();
    active.current = abort;
    setStatus("loading");
    try {
      const params = new URLSearchParams({ query, key: cursor });
      const page = await api<Record<string, unknown>>(`/api/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(source)}/welink-history?${params}`, { method: "POST", signal: abort.signal });
      if (abort.signal.aborted) return;
      if (page.kind !== "welink-mail-messages" || page.queryId !== query || !Array.isArray(page.items) || !page.coverage ||
        typeof page.coverage !== "object" || page.nextCursor === cursor || page.nextCursor !== null && typeof page.nextCursor !== "string") throw new Error();
      setExtra(old => [...old, { source, query, cursor, page }]);
      setMore(true);
      setStatus("ready");
    } catch {
      if (!abort.signal.aborted) setStatus("failed");
    } finally { active.current = null; }
  };
  const notes = [...new Set([...gaps.values()].map(code => (code === "more-messages" || code === "reading-budget") && pending.size ?
    t("communication.moreMail") : reason(code)))];
  if (status === "failed") notes.splice(0, notes.length, t("communication.mailPageError"));
  return <section data-welink-mail="" className={cn("min-w-0 rounded-[23px] px-2 text-ink sm:px-3", ELEVATED_CARD)}>
    <header className="flex items-center gap-1 px-1 py-3.5">
      <button type="button" className={cn(focus, "flex min-w-0 flex-1 items-center gap-2.5 text-start")} aria-expanded={expanded} onClick={() => { setExpanded(!expanded); if (expanded) setOpen(""); }}>
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink/5 text-ink-secondary"><Mail size={20} /></span>
        <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold">{t("communication.emails")}</span>
          <span className="block text-[13px] leading-5 text-ink-secondary">{summary}</span></span>
        <ChevronDown size={18} className={cn("shrink-0 text-ink-secondary", expanded && "rotate-180")} />
      </button>
      {history}
    </header>
    {expanded && <div className="flex flex-col gap-2.5 pb-3">
      {groups.slice(0, more ? undefined : 3).map((items, index) => {
        const key = topicKey(items, index);
        return <Topic key={key} threadId={threadId} items={items} open={open === key} toggle={() => setOpen(open === key ? "" : key)} />;
      })}
      {groups.length > 3 && <button type="button" className={cn(focus, "mx-auto flex items-center gap-1 px-2 py-1 text-[14px] hover:bg-ink/5")}
        aria-expanded={more} onClick={() => setMore(!more)}>
        {t(more ? "communication.lessTopics" : groups.length === 4 ? "communication.otherTopic" : "communication.otherTopics", { count: groups.length - 3 })}
        <ChevronDown size={15} className={more ? "rotate-180" : undefined} />
      </button>}
      {!!notes.length && <div role="status" className="flex items-center gap-1.5 px-1 text-[13px] text-ink-secondary">
        <Info size={15} className="shrink-0" /><span className="min-w-0 flex-1">{notes.join(" · ")}</span>
        {owner && pending.size > 0 && status !== "failed" && <button type="button" disabled={status === "loading"} onClick={load}
          className={cn(focus, "max-w-[48%] py-1 text-accent-text hover:underline")}>{t(status === "loading" ? "communication.reading" : "communication.loadMail")}</button>}
      </div>}
    </div>}
  </section>;
}
