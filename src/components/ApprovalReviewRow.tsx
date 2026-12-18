import { useId, useRef, useState } from "react";
import { ChevronRight, ShieldCheck } from "lucide-react";
import type { ApprovalReview } from "@/lib/approval-reviews";
import { t } from "@/lib/i18n";
import { toolLabel } from "@/lib/tool-label";
import { OriginalRecord } from "./ToolApprovalCard";

export function ApprovalReviewRow({ records }: { records: readonly ApprovalReview[] }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const human = records.filter(row => row.approval).length, automatic = records.length - human;
  const label = [
    automatic && t("toolApproval.autoCount", { count: automatic }),
    human && t("toolApproval.humanCount", { count: human }),
  ].filter(Boolean).join(" · ");
  return <div className="w-full min-w-0 max-w-[560px] ps-[13px] text-[14px] leading-5 text-ink-secondary"
    onKeyDown={event => {
      if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    }}>
    <button type="button" ref={trigger} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}
      className="flex min-h-9 max-w-full items-center gap-1.5 rounded-md text-start hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
      <ShieldCheck size={18} strokeWidth={1.65} aria-hidden="true" className="shrink-0" />
      <span>{label}</span>
      <ChevronRight size={15} aria-hidden="true" className={open ? "shrink-0 rotate-90" : "shrink-0"} />
    </button>
    {open && <ol id={id} aria-label={label} className="ms-2 border-s border-ink/10 ps-4 text-[13px] [overflow-wrap:anywhere]">
      {records.map(row => <li key={row.id} data-tool-approval-record={row.approval?.card?.requestId} className="py-1.5">
        <p className="font-medium text-ink">{t(row.approval ? "toolApproval.humanDecision" : "toolApproval.autoDecision")}
          {row.tool && <> · {toolLabel(row.tool)}</>}</p>
        <p className="whitespace-pre-wrap">{row.reason}</p>
        {row.approval && <div className="mt-1"><OriginalRecord message={row.approval} /></div>}
      </li>)}
    </ol>}
  </div>;
}
