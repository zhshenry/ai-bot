import { useContext, useId, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, LoaderCircle, Undo2 } from "lucide-react";
import { api, ApiError } from "@/state/api";
import { StoreContext, type Bot, type Message } from "@/state/store";
import { botOperationReceipt, changedText, type BotOperationReceipt, type ReceiptField, type ReceiptTarget } from "@/lib/operation-receipts";
import { activeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { cn } from "@/lib/cn";
import { BotAvatar } from "./Avatar";
import { ELEVATED_CARD } from "./elevated";

const FIELD_LABELS: Record<string, LocaleKey> = {
  name: "approval.applied.field.name", title: "approval.applied.field.title", description: "approval.applied.field.description",
  soul: "approval.applied.field.soul", cwd: "approval.applied.field.cwd", notifications: "approval.applied.field.notifications",
  speakReplies: "approval.applied.field.speakReplies", browserProfile: "receipt.field.browser", section: "receipt.field.team",
  modelSelection: "receipt.field.model", chiefOfStaff: "receipt.field.chief", mcpServers: "receipt.field.apps",
};
const label = (field: ReceiptField) => FIELD_LABELS[field.key] ? t(FIELD_LABELS[field.key]) : field.key;
const value = (input: unknown): string => input === undefined ? t("receipt.beforeMissing") : input === "" ? t("receipt.empty")
  : typeof input === "boolean" ? t(input ? "receipt.enabled" : "receipt.disabled") : typeof input === "string" ? input : JSON.stringify(input);
const TEXT_ACTION = "inline-flex min-h-8 items-center justify-center gap-1 rounded-full px-2 text-[13px] text-ink-secondary hover:bg-inset hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-10";

function Target({ target, bots }: { target: ReceiptTarget; bots: readonly Bot[] }) {
  const bot = bots.find((entry) => entry.id === target.id) ?? { name: target.name, color: "blue" as const };
  const title = "title" in bot ? bot.title : target.title;
  return <div data-receipt-target={target.id} className="flex min-w-0 items-center gap-3">
    <BotAvatar bot={bot} state="happy" size={32} animated={false} motion="none" motionKey={0} label="" />
    <div className="min-w-0"><p className="truncate text-[15px] font-semibold leading-5 text-ink" title={bot.name}>{bot.name}</p>
      {target.action === "created" && title && <p className="mt-0.5 truncate text-[13px] leading-5 text-ink-secondary" title={title}>{title}</p>}
    </div>
  </div>;
}

function Executor({ receipt, bots, name }: { receipt: BotOperationReceipt; bots: readonly Bot[]; name?: string }) {
  const bot = bots.find((entry) => entry.id === receipt.botId) ?? { name: name ?? t("approval.someone"), color: "blue" as const };
  return <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-tertiary" data-receipt-executor>
    <BotAvatar bot={bot} state="happy" size={16} animated={false} motion="none" motionKey={0} label="" />
    <span className="truncate" title={t("receipt.executedBy", { name: bot.name })}>{t("receipt.executedBy", { name: bot.name })}</span>
  </div>;
}

function FieldDetails({ field, created }: { field: ReceiptField; created: boolean }) {
  const before = value(field.before), after = value(field.after);
  const diff = field.before !== undefined ? changedText(before, after) : null;
  const text = (side: "before" | "after") => diff ? <>{diff[side][0]}{diff[side][1] && <mark className={side === "before" ? "rounded-sm bg-danger/10 px-0.5 text-ink" : "rounded-sm bg-success/15 px-0.5 text-ink"}>{diff[side][1]}</mark>}{diff[side][2]}</> : side === "before" ? before : after;
  return <div className="space-y-2" data-receipt-field={field.key}>
    <p className="text-[13px] font-medium text-ink-secondary">{label(field)}</p>
    {!created && <div><p className="mb-1 text-[12px] text-ink-tertiary">{t("receipt.before")}</p><p className="whitespace-pre-wrap break-words text-[14px] leading-6">{text("before")}</p></div>}
    <div><p className="mb-1 text-[12px] text-ink-tertiary">{t(created ? "receipt.value" : "receipt.after")}</p><p className="whitespace-pre-wrap break-words text-[14px] leading-6">{text("after")}</p></div>
  </div>;
}

function ReceiptEntry({ receipt, bots, threadId, name, undone, onUndone, standalone, anchor }: {
  receipt: BotOperationReceipt; bots: readonly Bot[]; threadId?: string; name?: string; undone: boolean; onUndone(): void; standalone: boolean; anchor: boolean;
}) {
  const [open, setOpen] = useState(false), [undoing, setUndoing] = useState(false), [error, setError] = useState<string>();
  const sending = useRef(false), trigger = useRef<HTMLButtonElement>(null), id = useId();
  const fields = receipt.targets.flatMap((target) => target.fields);
  const field = fields.length === 1 ? fields[0] : undefined;
  const difference = field && field.key !== "soul" && typeof field.before === "string" && typeof field.after === "string" ? changedText(field.before, field.after) : undefined;
  const briefChange = difference && difference.before[1].length + difference.after[1].length < 100 && (difference.before[1] || difference.after[1]);
  const undo = async () => {
    if (!threadId || sending.current || undone || !receipt.canUndo) return;
    sending.current = true; setUndoing(true); setError(undefined);
    try {
      await api(`/api/threads/${threadId}/undo`, { method: "POST", body: JSON.stringify({ requestId: receipt.requestId }) });
      onUndone();
    } catch (failure) {
      setError(failure instanceof ApiError && failure.body?.code === "changed-since" ? t("approval.applied.changedSince")
        : t("approval.applied.undoFailed", { error: failure instanceof Error ? failure.message : String(failure) }));
    } finally { sending.current = false; setUndoing(false); }
  };
  const controls = <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
    <button ref={trigger} id={`${id}-trigger`} type="button" className={TEXT_ACTION} aria-expanded={open} aria-controls={`${id}-details`} onClick={() => setOpen((shown) => !shown)}>
      {t(open ? "receipt.hideDetails" : "approval.applied.details")}<ChevronDown size={13} aria-hidden="true" className={open ? "rotate-180" : undefined} />
    </button>
    {undone ? <span className="flex min-h-8 items-center gap-1 px-2 text-[13px] text-ink-tertiary" role="status"><Undo2 size={13} aria-hidden="true" />{t("approval.applied.undone")}</span>
      : receipt.canUndo && threadId && <button type="button" onClick={() => void undo()} disabled={undoing} className={cn(TEXT_ACTION, "gap-1.5 border border-hairline/70 px-3 text-ink disabled:opacity-60")}>
        {undoing ? <LoaderCircle size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Undo2 size={14} aria-hidden="true" />}{t(undoing ? "approval.applied.undoing" : "approval.applied.undo")}
      </button>}
  </div>;
  return <div data-receipt-entry={receipt.requestId} data-mid={anchor ? undefined : receipt.message.id} data-undone={undone || undefined} className={undone ? "text-ink-secondary" : undefined}>
    {standalone ? <>
      <div className="space-y-3">{receipt.targets.map((target) => <Target key={target.id} target={target} bots={bots} />)}</div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-hairline/60 pt-3"><Executor receipt={receipt} bots={bots} name={name} />{controls}</div>
    </> : <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1 basis-40 text-[14px] leading-5">
        <p className="text-[13px] text-ink-secondary">{fields.map(label).join(activeLocale() === "zh" ? "、" : ", ")}</p>
        {field?.key === "soul" ? <p className="mt-1">{t("receipt.roleUpdated")}</p> : field && (field.key === "name" && field.before !== undefined || briefChange)
          ? <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 break-all"><span>{value(field.key === "name" ? field.before : difference!.before[1])}</span><ArrowRight size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" /><span>{value(field.key === "name" ? field.after : difference!.after[1])}</span></p>
          : <p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words">{fields.length === 1 && fields[0].key !== "soul" ? value(fields[0].after) : t("receipt.fieldsUpdated")}</p>}
      </div>{controls}
    </div>}
    {error && <p role="alert" className="mt-2 text-[13px] leading-5 text-warning">{error}</p>}
    {open && <div id={`${id}-details`} role="region" aria-labelledby={`${id}-trigger`} tabIndex={0} className="mt-3 max-h-80 space-y-4 overflow-auto border-t border-hairline/60 pt-3 text-ink outline-none focus-visible:ring-2 focus-visible:ring-focus"
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); trigger.current?.focus(); } }}>
      {receipt.targets.map((target) => <div key={target.id} className="space-y-4">
        {receipt.targets.length > 1 && <p className="text-[14px] font-medium">{target.name}</p>}
        {target.fields.map((field) => <FieldDetails key={field.key} field={field} created={target.action === "created"} />)}
      </div>)}
      <details className="text-[12px] text-ink-tertiary"><summary className="cursor-pointer rounded py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">{t("receipt.technical")}</summary>
        <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-inset p-3 font-mono text-[12px] leading-5">{receipt.card.subtitle}</pre>
      </details>
    </div>}
  </div>;
}

export function OperationReceiptCard({ messages, bots: provided, threadId, name }: { messages: readonly Message[]; bots?: readonly Bot[]; threadId?: string; name?: string }) {
  const context = useContext(StoreContext), [undoneIds, setUndoneIds] = useState<ReadonlySet<string>>(() => new Set());
  const bots = provided ?? context?.state.bots ?? [];
  const receipts = messages.flatMap((message) => { const receipt = botOperationReceipt(message); return receipt ? [receipt] : []; });
  if (!receipts.length) return null;
  const undone = (receipt: BotOperationReceipt) => receipt.card.undone === true || undoneIds.has(receipt.requestId);
  const active = receipts.filter((receipt) => !undone(receipt));
  const common = receipts.every((receipt) => receipt.profile && receipt.targets[0]?.id === receipts[0].targets[0]?.id);
  const created = active.flatMap((receipt) => receipt.targets.filter((target) => target.action === "created"));
  const fields = new Set(active.flatMap((receipt) => receipt.targets.flatMap((target) => target.fields.map((field) => `${target.id}:${field.key}`))));
  const title = !active.length ? t("receipt.allUndone") : common ? t(fields.size === 1 ? "receipt.updatedField" : "receipt.updatedFields", { count: fields.size })
    : created.length === active.flatMap((receipt) => receipt.targets).length ? t(created.length === 1 ? "receipt.createdBot" : "receipt.createdBots", { count: created.length })
      : t("receipt.updatedBots", { count: active.flatMap((receipt) => receipt.targets).length });
  return <section aria-label={title} data-operation-receipt data-applied-change={name ?? receipts[0].botId} className={cn("w-full max-w-[560px] rounded-[26px] p-4 text-ink", ELEVATED_CARD)}>
    <header className="mb-4 flex flex-wrap items-center gap-2.5">
      {active.length ? <Check size={18} aria-hidden="true" className="shrink-0 text-success" /> : <Undo2 size={17} aria-hidden="true" className="shrink-0 text-ink-tertiary" />}
      <h3 className={cn("text-[16px] font-semibold leading-6", !active.length && "text-ink-secondary")}>{title}</h3>
      {active.length > 0 && active.length < receipts.length && <span className="text-[12px] text-ink-tertiary">{t(receipts.length - active.length === 1 ? "receipt.partlyUndoneOne" : "receipt.partlyUndone", { count: receipts.length - active.length })}</span>}
    </header>
    {common && <div className="mb-4"><Target target={receipts.at(-1)!.targets[0]} bots={bots} /></div>}
    <div className={common ? "divide-y divide-hairline/60 border-t border-hairline/60 [&>div]:py-3" : "space-y-4"}>
      {receipts.map((receipt, index) => <ReceiptEntry key={receipt.requestId} receipt={receipt} bots={bots} threadId={threadId} name={name} undone={undone(receipt)} standalone={!common} anchor={index === 0}
        onUndone={() => setUndoneIds((previous) => new Set([...previous, receipt.requestId]))} />)}
    </div>
    {common && receipts.some((receipt) => receipt.botId !== receipt.targets[0].id) && <div className="border-t border-hairline/60 pt-3"><Executor receipt={receipts[0]} bots={bots} name={name} /></div>}
  </section>;
}
