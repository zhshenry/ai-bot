import { useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, Github, Globe, ShieldCheck } from "lucide-react";
import type { LocaleKey } from "@/locales";
import type { ApprovalReview } from "@/lib/approval-reviews";
import { t } from "@/lib/i18n";
import { toolLabel } from "@/lib/tool-label";
import { OriginalRecord } from "./ToolApprovalCard";

const githubReads: Record<string, LocaleKey> = {
  get_me: "toolApproval.origin.account", list_my_repositories: "toolApproval.myRepos",
  search_repositories: "toolApproval.repoLookup", search_commits: "toolApproval.commitLookup",
  list_commits: "toolApproval.commits", list_releases: "toolApproval.releases",
};
const action = (row: ApprovalReview) => row.tool?.split("__").at(-1) ?? "";

function automaticLabel(rows: readonly ApprovalReview[], count: number) {
  if (rows.every(row => row.service === "github" && Object.hasOwn(githubReads, action(row)))) return t("toolApproval.githubReads", { count });
  if (rows.every(row => row.service === "browser")) {
    const reads = rows.every(row => /^agent_browser_(?:open|snapshot|read|get_text|get_url|get_title|status|screenshot)$/.test(action(row)));
    return t(reads ? "toolApproval.browserReads" : "toolApproval.browserActions", { count });
  }
  if (rows.every(row => /^mcp__computer__(?:read_file|inspect_files|list_files)$/.test(row.tool ?? ""))) return t("toolApproval.fileReads", { count });
  if (rows.every(row => /^mcp__welink__(?:get|list|read|search|query)_/.test(row.tool ?? ""))) return t("toolApproval.welinkReads", { count });
  return t("toolApproval.autoCount", { count });
}

function ReviewDetails({ records }: { records: readonly ApprovalReview[] }) {
  const groups = new Map<string, ApprovalReview[]>();
  for (const row of records) {
    const key = row.tool ?? "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return <>{[...groups].map(([name, rows]) => {
    const first = rows[0]!;
    const key = action(first);
    const label = first.service === "github" && Object.hasOwn(githubReads, key) ? t(githubReads[key]!)
      : first.service === "browser" && key === "agent_browser_open" ? t("toolApproval.openPage") : toolLabel(name);
    const failures = rows.filter(row => row.failed).length;
    return <details key={name} className="group">
      <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 rounded-md hover:text-ink focus-visible:ring-2 focus-visible:ring-focus">
        <span className="text-ink">{label} × {rows.length}</span>
        {failures > 0 && <span className="text-warning">{t("toolApproval.failedCount", { count: failures })}</span>}
        <ChevronRight size={14} aria-hidden="true" className="ms-auto shrink-0 group-open:rotate-90" />
      </summary>
      {rows.map(row => <p key={row.id} className="pb-2 whitespace-pre-wrap">
        {row.failed && <span className="text-warning">{t("toolApproval.failedCount", { count: 1 })} · </span>}
        {row.reused && <span>{t("toolApproval.reused")} · </span>}{row.reason}
      </p>)}
    </details>;
  })}</>;
}

export function ApprovalReviewRow({ records }: { records: readonly ApprovalReview[] }) {
  const [phase, setPhase] = useState<"closed" | "open" | "closing">("closed");
  const open = phase === "open";
  const panel = useRef<HTMLDivElement>(null);
  const motion = "duration-200 ease-[cubic-bezier(0.32,0,0.2,1)] motion-reduce:transition-none [[data-reduced-motion=true]_&]:transition-none";
  useLayoutEffect(() => {
    if (phase !== "closing") return;
    const transitions = panel.current!.getAnimations();
    if (!transitions.length) { setPhase("closed"); return; }
    let cancelled = false;
    void Promise.allSettled(transitions.map(item => item.finished)).then(() => {
      if (!cancelled) setPhase("closed");
    });
    return () => { cancelled = true; };
  }, [phase]);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const human = records.filter(row => row.approval).length, automatic = records.length - human;
  const failures = records.filter(row => row.failed).length;
  const reused = records.filter(row => row.reused).length;
  const grouped = records.every(row => row.service && !row.approval);
  const label = [
    automatic && automaticLabel(records, automatic),
    human && t("toolApproval.humanCount", { count: human }),
  ].filter(Boolean).join(" · ");
  return <div className="w-full min-w-0 max-w-[560px] ps-[13px] text-[14px] leading-5 text-ink-secondary"
    onKeyDown={event => {
      if (event.key === "Escape" && open) { event.stopPropagation(); setPhase("closing"); trigger.current?.focus(); }
    }}>
    <button type="button" ref={trigger} aria-expanded={open} aria-controls={id} onClick={() => setPhase(open ? "closing" : "open")}
      className="flex min-h-9 max-w-full items-center gap-1.5 rounded-md text-start hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
      <ShieldCheck size={18} strokeWidth={1.65} aria-hidden="true" className="shrink-0" />
      <span>{label}{failures > 0 && <span className="text-warning"> · {t("toolApproval.failedCount", { count: failures })}</span>}</span>
      <ChevronRight size={15} aria-hidden="true" className={`shrink-0 transition-transform ${motion} ${open ? "rotate-90" : ""}`} />
    </button>
    <div id={id} ref={panel} inert={!open}
      className={`grid overflow-clip transition-[grid-template-rows,opacity] ${motion} ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
      {phase !== "closed" && <ol aria-label={label} className="min-h-0 ms-2 border-s border-ink/10 ps-4 text-[13px] [overflow-wrap:anywhere]">
        {reused > 0 && <li className="pb-1">{t("toolApproval.reuseCount", { reviewed: automatic - reused, reused })}</li>}
        {grouped ? [...new Set(records.map(row => row.service))].map(service => {
          const rows = records.filter(row => row.service === service);
          const Icon = service === "github" ? Github : Globe;
          return <li key={service} className="py-1.5">
            <div className="flex items-center gap-2">
              <Icon size={16} aria-hidden="true" />
              <span className="font-medium text-ink">{service === "github" ? "GitHub" : t("place.browser")}</span>
              <span>{t("toolApproval.calls", { count: rows.length })}</span>
            </div>
            <div className="ms-6 max-w-[360px]"><ReviewDetails records={rows} /></div>
          </li>;
        }) : records.map(row => <li key={row.id} data-tool-approval-record={row.approval?.card?.requestId} className="py-1.5">
          <p className="font-medium text-ink">{t(row.approval ? "toolApproval.humanDecision" : "toolApproval.autoDecision")}
            {row.tool && <> · {toolLabel(row.tool)}</>}</p>
          <p className="whitespace-pre-wrap">{row.reason}</p>
          {row.approval && <div className="mt-1"><OriginalRecord message={row.approval} /></div>}
        </li>)}
      </ol>}
    </div>
  </div>;
}
