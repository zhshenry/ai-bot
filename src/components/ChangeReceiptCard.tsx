import { useContext, useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, LoaderCircle, Undo2, Users } from "lucide-react";
import { StoreContext, type Message } from "@/state/store";
import { cn } from "@/lib/cn";
import { intlLocale, t } from "@/lib/i18n";
import { canUndoWebhookReceipt, sharedMemoryReceipt, webhookReceiptFields, webhookReceiptSummary, webhookReceiptValue } from "@/lib/change-receipts";
import { BotAvatar } from "./Avatar";
import { ELEVATED_CARD } from "./elevated";

const ACTION = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full px-2 text-[13px] text-ink-secondary hover:bg-inset hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-10";
const DETAIL_ROWS = "grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-5 gap-y-3 text-[13px] leading-5";
const WEBHOOK_TITLES = {
  create: "receipt.webhook.created", update: "receipt.webhook.updated", pause: "receipt.webhook.paused",
  resume: "receipt.webhook.resumed", delete: "receipt.webhook.deleted", run_now: "receipt.webhook.queued",
} as const;
const MEMORY_KINDS = { person: "teamMemory.kind.person", place: "teamMemory.kind.place", decision: "teamMemory.kind.decision", term: "teamMemory.kind.term" } as const;

export function ChangeReceiptCard({ message, name, threadId, onUndo, undoing, error }: {
  message: Message; name: string; threadId?: string; onUndo?: () => void; undoing: boolean; error?: string;
}) {
  const store = useContext(StoreContext), card = message.card!;
  const memory = card.teamMemoryRequest, webhook = card.webhookRequest;
  const [open, setOpen] = useState(false), [clipped, setClipped] = useState(false);
  const id = useId(), trigger = useRef<HTMLButtonElement>(null), preview = useRef<HTMLParagraphElement>(null);
  const saved = memory ? sharedMemoryReceipt(card) : undefined;
  const body = saved?.body ?? "";
  useEffect(() => {
    const element = preview.current;
    if (!element) return;
    const measure = () => setClipped(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure); observer.observe(element);
    return () => observer.disconnect();
  }, [body]);
  const undone = card.undone === true;
  const title = memory ? t(undone ? "receipt.memory.undone" : "receipt.memory.saved")
    : t(undone ? "receipt.webhook.undone" : WEBHOOK_TITLES[webhook!.operation.action]);
  const sourceName = message.from?.name ?? name;
  const actorId = message.from?.botId ?? webhook?.botId;
  const actor = store?.state.bots.find(bot => actorId ? bot.id === actorId : bot.threadId === threadId || bot.tasks?.some(task => task.threadId === threadId))
    ?? { name: sourceName, color: "blue" as const };
  const fields = webhook ? webhookReceiptFields(webhook) : [];
  const target = saved?.name ?? (memory ? t("receipt.memory.content") : webhook?.undo?.name || card.title);
  const summary = webhookReceiptSummary(fields);
  const canUndo = !undone && onUndo && (!webhook || canUndoWebhookReceipt(webhook));
  const source = sourceName !== t("approval.someone")
    ? threadId && !message.inbox && !message.relay ? t("receipt.memory.here", { name: sourceName }) : sourceName
    : t("receipt.memory.sourceMissing");
  const kind = memory && Object.hasOwn(MEMORY_KINDS, memory.kind) ? t(MEMORY_KINDS[memory.kind as keyof typeof MEMORY_KINDS]) : memory?.kind;
  const recordedAt = !message.inbox && !message.relay && Number.isFinite(message.at) ? message.at : undefined;
  return <section data-change-receipt={memory ? "memory" : "webhook"} data-applied-change={name} data-undone={undone || undefined}
    aria-labelledby={`${id}-title`} className={cn("w-full max-w-[560px] rounded-[26px] p-4 text-ink", ELEVATED_CARD)}>
    <header className="mb-3 flex items-start gap-2.5">
      {undone ? <Undo2 size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-tertiary" /> : <Check size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-success" />}
      <h3 id={`${id}-title`} className={cn("text-[16px] font-semibold leading-6", undone && "text-ink-secondary")}>{title}</h3>
    </header>
    <p className="truncate text-[15px] font-medium leading-6" title={target}>{target}</p>
    {memory ? <>
      <p ref={preview} className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-[14px] leading-6 text-ink-secondary">{body}</p>
      <p className="mt-3 flex items-start gap-1.5 text-[13px] leading-5 text-ink-secondary"><Users size={16} aria-hidden="true" className="mt-0.5 shrink-0" />{t("receipt.memory.scope")}</p>
    </> : <>
      {summary && <p className="mt-1 break-words text-[14px] leading-6 text-ink-secondary">{summary}</p>}
      <p className="mt-2 text-[13px] leading-5 text-ink-secondary">{t("receipt.webhook.trigger")}</p>
      {webhook?.operation.forBot && <p className="mt-1 text-[13px] leading-5 text-ink-secondary">{t("approval.applied.forBot", { target: `@${webhook.operation.forBot.name}` })}</p>}
    </>}
    <footer className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-hairline/60 pt-3">
      <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-tertiary"><BotAvatar bot={actor} state="happy" size={16} animated={false} motion="none" motionKey={0} label="" /><span className="truncate" title={sourceName}>{sourceName}</span></div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
        {canUndo && <button type="button" onClick={onUndo} disabled={undoing} className={cn(ACTION, "border border-hairline/70 px-3 text-ink disabled:opacity-60")}>
          {undoing ? <LoaderCircle size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Undo2 size={14} aria-hidden="true" />}{t(undoing ? "approval.applied.undoing" : "approval.applied.undo")}
        </button>}
        <button ref={trigger} id={`${id}-trigger`} type="button" onClick={() => setOpen(value => !value)} aria-expanded={open} aria-controls={`${id}-details`} className={ACTION}>
          {t(open ? "receipt.hideExpandedDetails" : "approval.applied.details")}<ChevronDown size={13} aria-hidden="true" className={open ? "rotate-180" : undefined} />
        </button>
      </div>
    </footer>
    {error && <p role="alert" className="mt-2 text-[13px] leading-5 text-warning">{error}</p>}
    {open && <div id={`${id}-details`} role="region" aria-labelledby={`${id}-trigger`} tabIndex={0}
      className="mt-3 max-h-80 space-y-4 overflow-auto border-t border-hairline/60 pt-3 outline-none focus-visible:ring-2 focus-visible:ring-focus"
      onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation();setOpen(false);trigger.current?.focus(); } }}>
      {memory ? <>
        {clipped && <div><p className="mb-1 text-[12px] text-ink-tertiary">{t("receipt.memory.content")}</p><p className="whitespace-pre-wrap break-words text-[14px] leading-6">{body}</p></div>}
        <dl className={DETAIL_ROWS}>
          <dt className="text-ink-tertiary">{t("receipt.memory.kind")}</dt><dd className="break-words">{kind}</dd>
          <dt className="text-ink-tertiary">{t("receipt.memory.source")}</dt><dd className="break-words">{source}</dd>
          {recordedAt !== undefined && <><dt className="text-ink-tertiary">{t("receipt.memory.date")}</dt><dd className="break-words">{new Intl.DateTimeFormat(intlLocale(), { dateStyle: "long" }).format(recordedAt)}</dd></>}
        </dl>
      </> : fields.map(field => {
        const before = field.beforeKnown ? webhookReceiptValue(field.key, field.before) : t("receipt.beforeMissing");
        const after = webhookReceiptValue(field.key, field.after);
        return <div key={field.key} className="space-y-2" data-receipt-field={field.key}>
          <p className="text-[13px] font-medium text-ink-secondary">{t(field.label)}</p>
          <dl className={DETAIL_ROWS}>
            <dt className="text-ink-tertiary">{t("receipt.before")}</dt><dd className={cn("whitespace-pre-wrap break-words text-[14px] leading-6", ["eventTypes", "payloadFilter"].includes(field.key) && "font-mono")}>{before}</dd>
            <dt className="text-ink-tertiary">{t("receipt.after")}</dt>
            <dd className={cn("whitespace-pre-wrap break-words text-[14px] leading-6", ["eventTypes", "payloadFilter"].includes(field.key) && "font-mono")}>{field.key === "eventTypes" && field.beforeKnown && Array.isArray(field.after) && field.after.length > 0
              ? field.after.map((value, index) => <span key={`${index}-${value}`} className="block">{Array.isArray(field.before) && field.before.length > 0 && !field.before.includes(value) ? <mark className="rounded-sm bg-success/15 px-0.5 text-ink">{String(value)}</mark> : String(value)}</span>) : after}</dd>
          </dl>
        </div>;
      })}
      <details className="group border-t border-hairline/60 pt-3 text-[13px] text-ink-secondary"><summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-10 [&::-webkit-details-marker]:hidden">
        {t("receipt.originalRecord")}<ChevronDown size={13} aria-hidden="true" className="shrink-0 group-open:rotate-180" />
      </summary>
        <pre className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-inset p-3 font-mono text-[12px] leading-5">{card.subtitle}</pre>
      </details>
    </div>}
  </section>;
}
