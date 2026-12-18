import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ExternalLink, RotateCw } from "lucide-react";
import type { ThreadReadVersion } from "../../../shared/thread-read";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { closeInbox, readInboxLine } from "@/state/inbox";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { markInboxThreadRead, type InboxThread } from "@/state/inbox-thread-read";
import { useStoreDispatch } from "@/state/store-select";
import type { Message } from "@/state/store";
import { InboxHistoryMessage } from "./InboxHistoryMessage";
import { RoutineTimeline, type RunOrigin } from "../RoutineTimeline";

type Page = { messages: Message[]; hasMore?: boolean; readVersion?: ThreadReadVersion };
const BUTTON = "flex size-7 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-40 pointer-coarse:size-9";

export function InboxThreadReading({ target, embedded = false, timeline }: { target: InboxThread; embedded?: boolean; timeline?: RunOrigin }) {
  const [full, setFull] = useState(false);
  const dispatch = useStoreDispatch();
  const phone = useMediaQuery(PHONE_LAYOUT);
  const [page, setPage] = useState<Page | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [olderBusy, setOlderBusy] = useState(false);
  const acknowledged = useRef<ThreadReadVersion | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const generation = useRef(0);
  useEffect(() => {
    generation.current++;
    const controller = new AbortController();
    setPage(null); setError(null); acknowledged.current = null;
    void api<Page>(`/api/threads/${target.threadId}/messages?limit=80${embedded ? "" : "&readVersion=1"}`, { signal: controller.signal }).then((loaded) => {
      if (!controller.signal.aborted) setPage(loaded);
    }).catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : t("inbox.history.unavailable")); });
    return () => { controller.abort(); generation.current++; };
  }, [target.threadId, revision, embedded]);
  useEffect(() => {
    if (embedded && page && !timeline) body.current?.scrollTo?.({ top: body.current.scrollHeight });
  }, [embedded, timeline, page?.messages.at(-1)?.id]);
  useEffect(() => {
    if (embedded || !page?.readVersion || acknowledged.current === page.readVersion) return;
    const requested = generation.current;
    acknowledged.current = page.readVersion;
    body.current?.scrollTo?.({ top: body.current.scrollHeight });
    void markInboxThreadRead(target, dispatch, page.readVersion)
      .catch((failure: unknown) => { if (requested === generation.current) setError(failure instanceof Error ? failure.message : t("inbox.history.unavailable")); });
  }, [page, target, dispatch, embedded]);
  const loadOlder = async () => {
    const before = page?.messages[0]?.id;
    if (!before || olderBusy) return;
    setOlderBusy(true); setError(null);
    const requested = generation.current;
    const height = body.current?.scrollHeight ?? 0, top = body.current?.scrollTop ?? 0;
    try {
      const older = await api<Page>(`/api/threads/${target.threadId}/messages?limit=80&before=${encodeURIComponent(before)}`);
      if (requested !== generation.current) return;
      setPage((current) => current ? { ...current, messages: [...older.messages, ...current.messages], hasMore: older.hasMore } : current);
      requestAnimationFrame(() => { if (body.current) body.current.scrollTop = top + body.current.scrollHeight - height; });
    } catch (failure) { if (requested === generation.current) setError(failure instanceof Error ? failure.message : t("inbox.history.unavailable")); }
    finally { setOlderBusy(false); }
  };
  const back = () => {
    readInboxLine(null);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-inbox-thread="${target.threadId}"]`)?.focus());
  };
  const refresh = <button type="button" onClick={() => setRevision(value => value + 1)} aria-label={t("inbox.history.refresh")} title={t("inbox.history.refresh")} className={BUTTON}><RotateCw size={15} aria-hidden="true" /></button>;
  if (timeline && !full) return <div className="mt-2 border-t border-ink/10">
    {error ? <div role="alert" className="flex items-center gap-2 py-2 text-[13px] text-danger">{t("inbox.history.unavailable")}{refresh}</div>
      : page ? <RoutineTimeline origin={timeline} threadId={target.threadId} messages={page.messages} refresh={refresh} onFull={() => setFull(true)} />
      : <p role="status" className="py-2 text-[13px] text-ink-secondary">{t("chat.loadingFork")}</p>}
  </div>;
  return <article data-inbox-thread-reading={target.threadId} aria-label={target.title} className={embedded ? "mt-2 flex max-h-80 min-w-0 flex-col rounded-xl bg-inset" : "flex min-h-0 flex-1 flex-col"}>
    <header className="flex items-center gap-1 px-2 py-1.5">
      {timeline && <button type="button" onClick={() => setFull(false)} className="flex items-center text-[13px] hover:text-accent-text"><ChevronLeft size={15} aria-hidden />{t("chat.automation.backTimeline")}</button>}
      {embedded ? <span className="truncate px-1.5 text-[12px] text-ink-secondary">{t("routines.logs")} · {t("inbox.history.readOnly")}</span> : <button type="button" onClick={back} aria-label={t("inbox.action.back")} className="flex h-7 items-center gap-0.5 rounded-md pe-2 ps-1 text-[13px] font-medium text-ink hover:bg-raised pointer-coarse:h-9">
        <ChevronLeft size={16} aria-hidden="true" className="rtl:rotate-180" />{t("inbox.panel.title")}
      </button>}
      <span className="flex-1" />
      {refresh}
    </header>
    {!embedded && <div className="space-y-1 border-b border-hairline/40 px-3.5 pb-3">
      <h2 className="break-words text-[14px] font-semibold text-ink">{target.title}</h2>
      <p className="text-[12px] text-ink-secondary">{target.name} · {t("inbox.history.readOnly")}</p>
      <button type="button" data-inbox-history-main onClick={() => { dispatch({ type: "select", id: target.ownerId }); readInboxLine(null); if (phone) closeInbox(); }}
        className="inline-flex items-center gap-1 rounded text-[12px] text-accent hover:underline"><ExternalLink size={12} aria-hidden="true" />{t("inbox.history.main")}</button>
    </div>}
    {error && <p role="alert" className="px-3.5 py-2 text-[12px] text-danger">{error}</p>}
    <div ref={body} data-inbox-history-body className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3.5 py-3 text-[14px] leading-6 text-ink">
      {!page && !error && <p className="text-[13px] text-ink-secondary">{t("chat.loadingFork")}</p>}
      {page?.hasMore && <button type="button" disabled={olderBusy} onClick={() => void loadOlder()} className="w-full rounded-lg px-2 py-1 text-[12px] text-ink-secondary hover:bg-raised disabled:opacity-40">{t(olderBusy ? "chat.loadingEarlier" : "chat.loadEarlier")}</button>}
      {page?.messages.map((message) => <InboxHistoryMessage key={message.id} threadId={target.threadId} message={message} name={target.name} routine={embedded} />)}
      {page && !page.messages.length && <p className="text-[13px] text-ink-secondary">{t("inbox.history.empty")}</p>}
    </div>
  </article>;
}
