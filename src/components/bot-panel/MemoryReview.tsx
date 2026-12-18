import { useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, FileText, Info, LoaderCircle } from "lucide-react";
import type { MemoryCleanup, MemoryReviewResult } from "../../../shared/memory-review";
import { t } from "@/lib/i18n";
import { MEMORY_INDEX } from "@/lib/memory";
import { api, ApiError, type Bot } from "@/state/store";
import { BotInstructionsDialog } from "../BotInstructionsDialog";

const button = "inline-flex h-9 items-center justify-center rounded-full bg-control px-5 text-[14px] font-medium text-ink hover:bg-raised-hover disabled:opacity-50";
const link = "text-[14px] font-medium text-accent-text hover:underline";
const hint = "text-[13px] leading-5 text-ink-secondary";
const topicName = (path: string) => path === MEMORY_INDEX ? t("memoryPage.common") : path.slice("memory/".length, -3);

export function MemoryReview({ bot, finish, onClose }: {
  bot: Bot;
  finish: (result?: MemoryCleanup) => void;
  onClose: () => void;
}) {
  const route = "/api/bots/" + bot.id + "/memory/review";
  const [result, setResult] = useState<MemoryReviewResult | null>(null);
  const [error, setError] = useState("");
  const [kept, setKept] = useState(new Set<string>());
  const [saving, setSaving] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api<MemoryReviewResult>(route, { method: "POST", signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError(t("memoryReview.error"));
    });
    return () => controller.abort();
  }, [route, attempt]);

  const back = () => { if (!saving) finish(); };
  const groups = result?.groups ?? [];
  const keys = groups.flatMap(group => group.items.map(item => group.path + ":" + item.line));
  const count = keys.length - kept.size;
  const picks = groups.map(({ path, hash, items }) => ({
    path, hash, lines: items.map(item => item.line).filter(line => !kept.has(path + ":" + line)),
  }));
  const hidden = groups.filter((group, i) => group.hidesWhenAllSelected && picks[i].lines.length === group.items.length);

  async function apply() {
    if (saving || !count) return;
    setSaving(true);
    try {
      finish(await api<MemoryCleanup>(route + "/apply", { method: "POST", body: JSON.stringify(picks.filter(pick => pick.lines.length)) }));
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409 ? t("memoryReview.changed") : t("memoryReview.saveError"));
      setSaving(false);
    }
  }

  const notice = <p className={"mt-3 " + hint}>{t("memoryReview.limited")} {result?.skipped ? t("memoryReview.skipped") : ""}</p>;
  const reviewable = !error && groups.length > 0;
  return <BotInstructionsDialog bot={bot} title={t("memoryReview.title")} className="h-[min(760px,calc(100dvh-2rem))]"
    onClose={() => { if (!saving) onClose(); }} onEscape={back}
    breadcrumb={<><button type="button" disabled={saving} onClick={back} className="shrink-0 text-[17px] font-semibold hover:underline">{t("botPanel.memoryRow")}</button><ChevronRight size={16} className="text-ink-secondary" /></>}
    footer={<footer className="flex flex-wrap items-center justify-end gap-3 border-t border-hairline/40 px-5 py-4 sm:px-8">
      {reviewable && <p role="status" className="mr-auto flex min-w-0 items-center gap-1.5 text-[13px] text-ink-secondary [overflow-wrap:anywhere]">
        <Info size={15} className="shrink-0" />
        {hidden.length === 1 ? t("memoryReview.hiddenOne", { topic: topicName(hidden[0].path) }) : hidden.length ? t("memoryReview.hidden") : t("memoryReview.keep")}
      </p>}
      <div className="flex gap-2">
        <button type="button" className={button} onClick={back} disabled={saving}>{t(error || result && !groups.length ? "memoryReview.back" : "common.cancel")}</button>
        {reviewable && <button type="button" className="inline-flex h-9 items-center gap-2 rounded-full bg-accent px-4 text-[14px] font-medium text-white hover:opacity-90 disabled:opacity-50"
          disabled={!count || saving} onClick={apply}>{saving && <LoaderCircle size={16} className="animate-spin" />}{t("memoryReview.apply", { count })}</button>}
      </div>
    </footer>}>
    {reviewable ? <>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[19px] font-semibold text-ink">{t("memoryReview.count", { count: keys.length })}</h3>
        <button type="button" className={link} disabled={saving} onClick={() => setKept(new Set(kept.size ? [] : keys))}>
          {t(kept.size ? "memoryReview.select" : "memoryReview.clear")}
        </button>
      </div>
      <p className="mt-1 text-[13px] leading-5 text-ink-secondary">{t("memoryReview.intro")}</p>
      {groups.map(({ path, items }) => <section key={path} className="mt-5">
        <h4 className="mb-2 flex items-center gap-1.5 text-[14px] font-medium text-ink-secondary [overflow-wrap:anywhere]"><FileText size={16} className="shrink-0" />{topicName(path)}</h4>
        <div className="divide-y divide-hairline/40 overflow-hidden rounded-2xl border border-hairline/50 bg-card">
          {items.map(item => {
            const key = path + ":" + item.line;
            return <label key={key} className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-ink/[0.035]">
              <input type="checkbox" disabled={saving} checked={!kept.has(key)} className="mt-0.5 size-[17px] shrink-0 cursor-pointer accent-accent"
                onChange={() => {
                  const next = new Set(kept);
                  if (!next.delete(key)) next.add(key);
                  setKept(next);
                }} />
              <span className="min-w-0 text-[15px] leading-[22px] text-ink [overflow-wrap:anywhere]">
                {item.text}
                <span className="mt-1 block text-[13px] leading-5 text-ink-secondary">{t(`memoryReview.${item.reason}`)}</span>
              </span>
            </label>;
          })}
        </div>
      </section>)}
      {notice}
    </> : <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-ink" role={error ? "alert" : "status"}>
      {error ? <>{error}<button type="button" className={link} onClick={() => { setError(""); setResult(null); setKept(new Set()); retry(attempt + 1); }}>{t("chat.retry")}</button></>
        : result ? <><CheckCircle2 size={26} className="text-accent-text" />{t("memoryReview.none")}{notice}</>
        : <><LoaderCircle size={26} className="animate-spin text-accent-text" />{t("memoryReview.checking")}</>}
    </div>}
  </BotInstructionsDialog>;
}
