import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Ellipsis, Info, ListChecks, MessageCircle, X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { communicationGroups, communicationRecords, type communicationBatches } from "@/lib/communication-card-data";
import { ELEVATED_CARD, ELEVATED_FLOAT } from "./elevated";
import { WeLinkThreadCard } from "./WeLinkThreadCard";

type Batch = ReturnType<typeof communicationBatches>[number];
const focus = "rounded-lg focus-visible:ring-2 focus-visible:ring-focus";
const control = cn(focus, "grid size-8 shrink-0 place-items-center text-ink-secondary hover:bg-ink/5 hover:text-ink");

function Steps({ close, title, children }: { close(): void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useModalDialog(ref, close);
  return createPortal(<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-3" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
    <div role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1} className="flex max-h-[85dvh] w-full max-w-[540px] flex-col rounded-3xl bg-composer p-5 text-ink shadow-2xl outline-none">
      <header className="mb-3 flex items-center justify-between gap-3 font-semibold">{title}<button type="button" aria-label={t("common.close")} onClick={close} className={control}><X size={18} /></button></header>
      <div className="flex min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain">{children}</div>
    </div>
  </div>, document.body);
}

export function QueryHistory({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!wrapper.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return <div ref={wrapper} className="relative z-10 shrink-0" onKeyDown={event => {
    if (open && event.key === "Escape") { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
  }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button type="button" className={control} ref={trigger} aria-label={t("chat.more")} aria-expanded={open} onClick={() => setOpen(!open)}><Ellipsis size={20} /></button>
    {open && <div className={cn("absolute end-0 top-full w-max rounded-xl p-1", ELEVATED_FLOAT)}>
      <button type="button" aria-haspopup="dialog" className={cn(focus, "flex items-center gap-2 px-3 py-2 text-[14px] hover:bg-ink/5")}
        onClick={() => { trigger.current?.focus(); setOpen(false); setDialog(true); }}><ListChecks size={16} />{t("communication.viewSteps")}</button>
    </div>}
    {dialog && <Steps close={() => setDialog(false)} title={t("communication.steps", { count })}>{children}</Steps>}
  </div>;
}

type Extra = { source: string; query: string; cursor: string; page: Record<string, unknown> };
export function WeLinkQueryCard({ batch, threadId, history, reason }: {
  batch: Batch; threadId: string; history: ReactNode; reason(value: string): string;
}) {
  const [expanded, setExpanded] = useState(true);
  const [more, setMore] = useState(false);
  const [extra, setExtra] = useState<Extra[]>([]);
  const [status, setStatus] = useState<"ready" | "loading" | "failed">("ready");
  const active = useRef<AbortController | null>(null);
  const owner = useOwnerOrAdmin();
  useEffect(() => () => active.current?.abort(), []);
  const { contacts, checked } = batch;
  const pending = new Map(batch.pending), gaps = new Map(batch.gaps);
  const records = [...batch.records];
  for (const { query, cursor, source, page } of extra) {
    const target = pending.get(query);
    if (!target || target.source !== source || target.cursor !== cursor) continue;
    records.push(...communicationRecords(page).map(row => ({ ...row, sourceId: source, pageQuery: query })));
    const coverage = page.coverage as { complete: boolean; reason: string };
    if (coverage.complete) { pending.delete(query); gaps.delete(query); }
    else {
      pending.set(query, { ...target, cursor: typeof page.nextCursor === "string" ? page.nextCursor : undefined });
      gaps.set(query, coverage.reason);
    }
  }
  const groups = extra.length ? communicationGroups(records).sort((a, b) => (b.at(-1)?.time ?? 0) - (a.at(-1)?.time ?? 0)) : batch.groups;
  const added = groups.flat().length - batch.groups.flat().length;
  const count = new Set([...pending.values()].map(row => row.conversation)).size;
  const targets = [...pending].filter(([, target]) => target.cursor);
  const load = async () => {
    if (active.current || !owner) return;
    const abort = new AbortController();
    active.current = abort;
    setStatus("loading");
    try {
      for (const [query, { source, cursor, conversation }] of targets.slice(0, 5)) {
        if (!cursor) continue;
        const params = new URLSearchParams({ query, key: cursor });
        const page = await api<Record<string, unknown>>(`/api/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(source)}/welink-history?${params}`, { method: "POST", signal: abort.signal });
        if (abort.signal.aborted) return;
        if (page.kind !== "welink-messages" || page.queryId !== query || page.conversation !== conversation || !Array.isArray(page.items) ||
            !page.coverage || typeof page.coverage !== "object" || !("complete" in page.coverage) || typeof page.coverage.complete !== "boolean" || page.nextCursor === cursor) throw new Error();
        setExtra(old => [...old, { source, cursor, query, page }]);
      }
      setStatus("ready");
    } catch {
      if (!abort.signal.aborted) setStatus("failed");
    } finally { active.current = null; }
  };
  const notes = [...new Set([...gaps.values()].filter(code => code !== "more-messages" || !targets.length).map(reason))];
  if (count && targets.length) notes.unshift(t("communication.uncovered", { count }));
  if (status === "failed") notes.push(t("communication.pageError"));
  if (extra.length) notes.push(t(added === 0 ? "communication.manualEmpty" : added === 1 ? "communication.manualOne" : "communication.manualPage", { count: added }));
  const summary = [
    checked.size ? t("communication.checked", { count: checked.size }) : contacts.size ? t("communication.contacts", { count: contacts.size }) : "",
    t(checked.size ? "communication.withMessages" : "communication.threads", { count: groups.length }),
    !expanded && gaps.size ? count ? t("communication.uncovered", { count }) : t("communication.partialScope") : "",
  ].filter(Boolean).join(" · ");
  return <section data-welink-queries="" className={cn("min-w-0 rounded-[23px] px-2 text-ink sm:px-3", ELEVATED_CARD)}>
    <header className="flex items-center gap-1 px-1 py-3.5">
      <button type="button" className={cn(focus, "flex min-w-0 flex-1 items-center gap-2.5 text-start")} aria-expanded={expanded}
        aria-label={t(expanded ? "communication.groupCollapse" : "communication.groupExpand")} onClick={() => setExpanded(!expanded)}>
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink/5 text-ink-secondary"><MessageCircle size={21} /></span>
        <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold">{t("communication.im")}</span>
          <span className="block text-[13px] leading-5 text-ink-secondary">{summary}</span></span>
        <ChevronDown size={18} className={cn("shrink-0 text-ink-secondary", expanded && "rotate-180")} />
      </button>
      {history}
    </header>
    {expanded && <div className="pb-2">
      <div className="flex flex-col gap-2.5">
        {groups.slice(0, more ? undefined : 2).map((items, i) =>
          <WeLinkThreadCard key={items[0]!.conversation || i} items={items} threadId={threadId} compact />)}
      </div>
      {groups.length > 2 && <button type="button" className={cn(focus, "mx-auto flex min-h-10 items-center gap-1 px-3 text-[13px] hover:text-accent-text")}
        aria-expanded={more} onClick={() => setMore(!more)}>
        {t(more ? "communication.showLess" : groups.length === 3 ? "communication.remainingOne" : "communication.remaining", { count: groups.length - 2 })}
        <ChevronDown size={15} className={more ? "rotate-180" : undefined} />
      </button>}
      {notes.length > 0 && <div role="status" className="flex min-h-9 items-center gap-1.5 px-1.5 text-[13px] text-ink-secondary">
        <Info size={15} className="shrink-0" /><span className="min-w-0 flex-1">{notes.join(" · ")}</span>
        {owner && targets.length > 0 && status !== "failed" && <button type="button" disabled={status === "loading"} onClick={load}
          className={cn(focus, "max-w-[48%] py-1 text-accent-text hover:underline")}>{t(status === "loading" ? "communication.loadingPage" : "communication.earlierPage")}</button>}
      </div>}
    </div>}
  </section>;
}
