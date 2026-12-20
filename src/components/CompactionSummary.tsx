import { useId, useState } from "react";
import { AlertCircle, Check, ChevronDown, Copy, FileText, Info } from "lucide-react";
import { t } from "@/lib/i18n";
import { compactionView } from "@/lib/compaction-view";
import { useCopyFeedback } from "@/lib/copy-text";
import { ChatMarkdown } from "./ChatMarkdown";

function Facts({ items }: { items: string[] }) {
  const [all, setAll] = useState(false);
  return <>
    {(all ? items : items.slice(0, 2)).map((text, i) => (
      <p key={i} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
        {text.split(/(\x60[^\x60\n]+\x60)/).map((part, n) => n % 2 === 0 ? part :
          <code key={n} className="rounded bg-inset px-1 text-[0.94em]">{part.slice(1, -1)}</code>)}
      </p>
    ))}
    {items.length > 2 && <button type="button" aria-expanded={all} className="text-[13px] text-accent hover:underline"
      onClick={() => setAll(!all)}>{t(all ? "chat.showLess" : "chat.compaction.more")}</button>}
  </>;
}

export function CompactionSummary({ summary }: { summary: string }) {
  const [open, setOpen] = useState(false);
  const sourceId = useId();
  const view = compactionView(summary);
  const { state, copy } = useCopyFeedback(view.copy);
  const label = t(state === "failed" ? "common.copyFailed" : state === "copied" ? "chat.export.copied" : "chat.compaction.copy");
  const Icon = state === "failed" ? AlertCircle : state === "copied" ? Check : Copy;
  const caret = <ChevronDown size={14} aria-hidden="true" className="shrink-0 group-open:rotate-180" />;
  return <div className="@container px-4 [overflow-wrap:anywhere] sm:px-6">
    <div className="space-y-2 py-4">
      <div className="flex items-start gap-2.5">
        <FileText size={19} aria-hidden="true" className="mt-1 shrink-0 text-ink-secondary" />
        <h3 className="min-w-0 flex-1 pt-0.5 text-[16px] font-semibold leading-6">{view.title}</h3>
        <button type="button" onClick={copy} title={label} aria-label={label}
          className="-mr-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-inset hover:text-ink focus-visible:ring-2 focus-visible:ring-focus">
          <Icon size={16} aria-hidden="true" />
          <span className="sr-only" role="status">{state !== "idle" && label}</span>
        </button>
      </div>
      <Facts items={view.intro} />
      {view.legacy && <ChatMarkdown text={view.legacy} />}
    </div>
    {!!view.rows.length && <dl className="space-y-3 border-t border-ink/10 py-4">
      {view.rows.map(({ label, items }) => <div key={label} className="grid gap-0.5 @min-[380px]:grid-cols-[7rem_minmax(0,1fr)] @min-[380px]:gap-3">
        <dt className="text-[13px] font-semibold text-ink-secondary">{label}</dt>
        <dd className="min-w-0 space-y-1"><Facts items={items} /></dd>
      </div>)}
    </dl>}
    {!!view.evidence.length && <details className="group border-t border-ink/10 py-3">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-ink-secondary hover:text-ink">
        {t("chat.compaction.evidence")}{caret}
      </summary>
      <div className="mt-2 space-y-1"><Facts items={view.evidence} /></div>
    </details>}
    <footer className="border-t border-ink/10 py-3.5 text-[12px] leading-5 text-ink-secondary">
      <div className="flex flex-col gap-2 @min-[380px]:flex-row @min-[380px]:justify-between">
        <p className="flex items-start gap-1.5"><Info size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
          {t(view.fallback ? "chat.compactionExcerptHint" : "chat.compactionHint")}</p>
        {!!view.sources.length && <button type="button" className="flex w-fit shrink-0 items-center gap-1 self-start text-[13px] text-accent hover:underline"
          aria-expanded={open} aria-controls={sourceId} onClick={() => setOpen(!open)}>
          {t("chat.compaction.sources")}<ChevronDown size={14} aria-hidden="true" className={open ? "rotate-180" : ""} />
        </button>}
      </div>
      {open && <div id={sourceId} className="mt-3 space-y-2 rounded-xl bg-inset p-3 text-[13px] text-ink">
        <Facts items={view.sources} />
      </div>}
    </footer>
  </div>;
}
