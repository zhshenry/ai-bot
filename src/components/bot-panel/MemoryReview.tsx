import { useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, FileText, Info, LoaderCircle } from "lucide-react";
import { reviewEdits, type MemoryCleanup, type MemoryReviewGroup, type MemoryReviewResult } from "../../../shared/memory-review";
import { t } from "@/lib/i18n";
import { MEMORY_INDEX } from "@/lib/memory";
import { api, ApiError, type Bot } from "@/state/store";
import { BotInstructionsDialog } from "../BotInstructionsDialog";

const button = "inline-flex h-9 items-center justify-center rounded-full bg-control px-5 text-[14px] font-medium text-ink hover:bg-raised-hover disabled:opacity-50";
const link = "text-[14px] font-medium text-accent-text hover:underline";
const hint = "text-[13px] leading-5 text-ink-secondary";
const topicName = (path: string) => path === MEMORY_INDEX ? t("memoryPage.common") : path.slice("memory/".length, -3);

export function MemoryReview({ bot, finish, onClose, details }: {
  bot: Bot;
  details?: MemoryReviewGroup[];
  finish: (result?: MemoryCleanup & { groups: MemoryReviewGroup[] }) => void;
  onClose: () => void;
}) {
  const route = "/api/bots/" + bot.id + "/memory/review";
  const [result, setResult] = useState<MemoryReviewResult | null>(null);
  const [error, setError] = useState("");
  const [kept, setKept] = useState(new Set<string>());
  const [saving, setSaving] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (details) return;
    const controller = new AbortController();
    api<MemoryReviewResult>(route, { method: "POST", signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setKept(new Set(data.groups.flatMap(g => g.items.filter(item => item.edit).map(item => g.path + ":" + item.line))));
      setResult(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError(t("memoryReview.error"));
    });
    return () => controller.abort();
  }, [route, attempt, details]);

  const back = () => { if (!saving) finish(); };
  const groups = details ?? result?.groups ?? [];
  const all = groups.flatMap(g => g.items);
  const mixed = all.some(item => item.edit);
  const keys = groups.flatMap(group => group.items.map(item => group.path + ":" + item.line));
  const count = keys.length - kept.size;
  const selected = groups.map(group => ({ ...group, items: group.items.filter(item => !kept.has(group.path + ":" + item.line)) }));
  const hidden = groups.filter((group, i) => group.hidesWhenAllSelected && selected[i].items.length === group.items.length);

  async function apply() {
    if (saving || !count) return;
    setSaving(true);
    try {
      const applied = selected.filter(group => group.items.length);
      const picks = applied.map(({ path, hash, items }) => {
        const edits = items.flatMap(item => item.edit ? [item.edit] : []);
        return { path, hash, lines: items.filter(item => !item.edit).map(item => item.line), edits: edits.length ? edits : undefined };
      });
      const cleanup = await api<MemoryCleanup>(route + "/apply", { method: "POST", body: JSON.stringify(picks) });
      finish({ ...cleanup, groups: applied });
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409 ? t("memoryReview.changed") : t("memoryReview.saveError"));
      setSaving(false);
    }
  }

  const notice = <p className={"mt-3 " + hint}>{t("memoryReview.limited")} {result?.skipped ? t("memoryReview.skipped") : ""}</p>;
  const reviewable = !error && groups.length > 0;
  return <BotInstructionsDialog bot={bot} title={t(details ? "memoryReview.details" : "memoryReview.title")} className="h-[min(760px,calc(100dvh-2rem))]"
    onClose={() => { if (!saving) onClose(); }} onEscape={back}
    breadcrumb={<><button type="button" disabled={saving} onClick={back} className="shrink-0 text-[17px] font-semibold hover:underline">{t("botPanel.memoryRow")}</button><ChevronRight size={16} className="text-ink-secondary" /></>}
    footer={<footer className="flex flex-wrap items-center justify-end gap-3 border-t border-hairline/40 px-5 py-4 sm:px-8">
      {reviewable && !details && <p role="status" className="mr-auto flex min-w-0 items-center gap-1.5 text-[13px] text-ink-secondary [overflow-wrap:anywhere]">
        <Info size={15} className="shrink-0" />
        {hidden.length === 1 ? t("memoryReview.hiddenOne", { topic: topicName(hidden[0].path) }) : hidden.length ? t("memoryReview.hidden") : t("memoryReview.keep")}
      </p>}
      <div className="flex gap-2">
        <button type="button" className={button} onClick={back} disabled={saving}>{t(details || error || result && !groups.length ? "memoryReview.back" : "common.cancel")}</button>
        {reviewable && !details && <button type="button" className="inline-flex h-9 items-center gap-2 rounded-full bg-accent px-4 text-[14px] font-medium text-white hover:opacity-90 disabled:opacity-50"
          disabled={!count || saving} onClick={apply}>{saving && <LoaderCircle size={16} className="animate-spin" />}{t(mixed ? "memoryReview.confirm" : "memoryReview.apply", { count })}</button>}
      </div>
    </footer>}>
    {reviewable ? <>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[19px] font-semibold text-ink">{t(details ? "memoryReview.applied" : mixed ? "memoryReview.actions" : "memoryReview.count", { count: keys.length })}</h3>
        {!details && <button type="button" className={link} disabled={saving} onClick={() => setKept(new Set(kept.size ? [] : keys))}>
          {t(kept.size ? "memoryReview.select" : "memoryReview.clear")}
        </button>}
      </div>
      {mixed && <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-ink">
        {(["remove", ...reviewEdits] as const).map(kind => {
          const total = all.filter(item => (item.edit?.kind ?? "remove") === kind).length;
          return total ? <span key={kind}>{t(`memoryReview.${kind}`)} {total}</span> : null;
        })}
      </div>}
      {!details && <p className="mt-1 text-[13px] leading-5 text-ink-secondary">{t(mixed ? "memoryReview.pick" : "memoryReview.intro")}</p>}
      {groups.map(({ path, items }) => <section key={path} className="mt-5">
        <h4 className="mb-2 flex items-center gap-1.5 text-[14px] font-medium text-ink-secondary [overflow-wrap:anywhere]"><FileText size={16} className="shrink-0" />{topicName(path)}</h4>
        <div className="divide-y divide-hairline/40 overflow-hidden rounded-2xl border border-hairline/50 bg-card">
          {items.map(item => {
            const key = path + ":" + item.line;
            const Row = details ? "div" : "label";
            return <Row key={key} className={"flex items-start gap-3 px-4 py-3" + (details ? "" : " cursor-pointer hover:bg-ink/[0.035]")}>
              {!details && <input type="checkbox" disabled={saving} checked={!kept.has(key)} className="mt-0.5 size-[17px] shrink-0 cursor-pointer accent-accent"
                onChange={() => {
                  const next = new Set(kept);
                  if (!next.delete(key)) next.add(key);
                  setKept(next);
                }} />}
              <span className="min-w-0 flex-1 text-[15px] leading-[22px] text-ink [overflow-wrap:anywhere]">
                {(mixed || details) && <span className="mb-1 block text-[13px] font-semibold text-ink-secondary">{t(`memoryReview.${item.edit?.kind ?? "remove"}`)}</span>}
                {[item.text, ...(item.others ?? [])].map((text, i) => <span className="block" key={i}>{text}</span>)}
                {item.edit ? <span className="mt-2 block rounded-xl bg-inset px-3 py-2">
                  <span className="block text-[13px] font-medium text-accent-text">{t("memoryReview.after")}</span>
                  {item.edit.after}
                </span> : <span className="mt-1 block text-[13px] leading-5 text-ink-secondary">{t(`memoryReview.${item.reason}`)}</span>}
              </span>
            </Row>;
          })}
        </div>
      </section>)}
      {!details && notice}
    </> : <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-ink" role={error ? "alert" : "status"}>
      {error ? <>{error}<button type="button" className={link} onClick={() => { setError(""); setResult(null); setKept(new Set()); retry(attempt + 1); }}>{t("chat.retry")}</button></>
        : result ? <><CheckCircle2 size={26} className="text-accent-text" />{t("memoryReview.none")}{notice}</>
        : <><LoaderCircle size={26} className="animate-spin text-accent-text" />{t("memoryReview.checking")}</>}
    </div>}
  </BotInstructionsDialog>;
}
