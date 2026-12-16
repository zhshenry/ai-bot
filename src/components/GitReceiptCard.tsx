import { ArrowRight, Check, ChevronDown, FileCode2, Files, GitBranch, GitCommitHorizontal, GitPullRequest, TriangleAlert } from "lucide-react";
import type { GitReceipt } from "../../shared/git-receipt";
import { t } from "@/lib/i18n";
import { ELEVATED_CARD } from "./elevated";

function Changes({ added, removed, bar = false }: { added: number; removed: number; bar?: boolean }) {
  const green = Math.round(8 * added / (added + removed));
  return <span className="inline-flex shrink-0 items-center gap-2 font-mono font-semibold" dir="ltr">
    <span className="sr-only">{t("gitReceipt.lines", { added, removed })}</span>
    <span aria-hidden className="text-success">+{added}</span><span aria-hidden className="text-danger">−{removed}</span>
    {bar && added + removed > 0 && <span aria-hidden className="ml-1 hidden gap-0.5 @[380px]:flex">
      {Array.from({ length: 8 }, (_, i) => <span key={i} className={`h-2.5 w-[5px] rounded-[1px] ${i < green ? "bg-success" : "bg-danger"}`} />)}
    </span>}
  </span>;
}

function More({ count }: { count: number }) {
  return count > 0 ? <p className="text-[13px] text-ink-secondary">{t("gitReceipt.more", { count })}</p> : null;
}

export function GitReceiptCard({ receipt: r }: { receipt: GitReceipt }) {
  const title = r.kind === "conflict" ? t("gitReceipt.conflict") : r.kind === "push" ? t("gitReceipt.push") : t("gitReceipt.pull");
  const paths = r.kind === "conflict" ? r.paths : [];
  return <section aria-label={title} data-git-receipt={r.kind} className={`@container w-full max-w-[560px] min-w-0 rounded-[26px] px-4 pt-4 text-ink ${ELEVATED_CARD}`}>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2.5">
        {r.platform === "GitHub" ? <img src="/app-logos/github.png" className="size-9 shrink-0 rounded-xl object-contain" alt="" /> :
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-control text-ink-secondary"><GitPullRequest size={21} aria-hidden /></span>}
        <div className="min-w-0">
          <h3 className="text-[16px] leading-5 font-semibold [overflow-wrap:anywhere]" dir="ltr">{r.repo.replaceAll("/", " / ")}</h3>
          <div className="text-[13px] leading-5 text-ink-secondary">{r.platform}</div>
        </div>
      </div>
      <span className={`flex shrink-0 items-center gap-1 text-[14px] font-semibold ${r.kind === "conflict" ? "text-warning" : "text-success"}`}>
        {r.kind === "conflict" ? <TriangleAlert size={16} aria-hidden /> : <Check size={18} aria-hidden />}{title}
      </span>
    </header>
    <div dir="ltr" className="mt-4 mb-3 flex flex-wrap items-center gap-2 text-[14px] text-ink-secondary">
      <span className="sr-only">{t("gitReceipt.direction", { from: r.from, to: r.to })}</span>
      <GitBranch size={16} aria-hidden /><code aria-hidden className="rounded-md bg-control px-2 py-0.5 break-all text-ink">{r.from}</code>
      <ArrowRight size={16} aria-hidden /><code aria-hidden className="rounded-md bg-control px-2 py-0.5 break-all text-ink">{r.to}</code>
    </div>
    {r.kind === "conflict" ? <div className="max-h-72 space-y-1.5 overflow-y-auto pb-4 text-[14px]">
      <p>{r.fileCount === 1 ? t("gitReceipt.oneConflict") : t("gitReceipt.conflicts", { count: r.fileCount })}</p>
      {paths.map((path, index) => <div key={index} className="flex items-center gap-2"><FileCode2 size={15} aria-hidden className="shrink-0 text-warning" /><code className="break-all" dir="ltr">{path}</code></div>)}
      <More count={r.fileCount - paths.length} />
    </div> : <>
      <div className="mb-3.5 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[14px] text-ink-secondary">
        <span className="flex items-center gap-1.5"><GitCommitHorizontal size={17} aria-hidden />{r.commitCount === 1 ? t("gitReceipt.commit") : t("gitReceipt.commits", { count: r.commitCount })}</span>
        <span className="flex items-center gap-1.5"><Files size={15} aria-hidden />{r.fileCount === 1 ? t("gitReceipt.file") : t("gitReceipt.files", { count: r.fileCount })}</span>
        <Changes added={r.added} removed={r.removed} bar />
      </div>
      <details className="group border-t border-hairline/70 text-[13px]">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-ink-secondary hover:text-ink">
          <span className="flex items-center gap-1.5">{t("gitReceipt.details")}<ChevronDown size={14} aria-hidden className="group-open:rotate-180" /></span>
          <code className="text-[12px]" dir="ltr">{r.before} → {r.after}</code>
        </summary>
        <div className="max-h-80 space-y-2 overflow-y-auto pb-4">
          {r.commits.map(({ id, title }, index) => <div key={index} className="flex items-baseline gap-2 text-[14px]">
            <GitCommitHorizontal aria-hidden size={16} className="shrink-0 self-center text-ink-secondary" /><code className="text-[13px] text-ink-secondary">{id}</code>
            <bdi className="[overflow-wrap:anywhere]">{title}</bdi>
          </div>)}
          <More count={r.commitCount - r.commits.length} />
          <div className="space-y-2 border-t border-hairline/70 pt-3">
            {r.files.map(({ path, added, removed }, index) => <div key={index} className="flex items-center gap-2">
              <FileCode2 size={15} aria-hidden className="shrink-0 text-ink-secondary" /><code className="flex-1 break-all" dir="ltr">{path}</code>
              {added === null || removed === null ? <span className="text-ink-secondary">{t("gitReceipt.binary")}</span> : <Changes added={added} removed={removed} />}
            </div>)}
            <More count={r.fileCount - r.files.length} />
          </div>
        </div>
      </details>
    </>}
  </section>;
}
