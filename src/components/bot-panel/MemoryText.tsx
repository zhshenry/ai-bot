import { useState } from "react";
import { BookOpen, ChevronDown, ChevronRight, FileText, History, Pencil, Plus } from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { intlLocale, t } from "@/lib/i18n";
import { fetchMemoryDoc, MEMORY_INDEX, saveMemoryDoc, undoMemoryUpgrade, type MemoryDoc } from "@/lib/memory";
import type { Bot } from "@/state/store";
import { MemoryEditor, type MemoryGuard } from "./MemoryEditor";
import { memoryDocument } from "./memory-document";
import type { MemoryNotesState } from "./use-memory-doc";

const heading = "text-[17px] font-semibold leading-[26px] tracking-[-0.01em] text-ink";
const hint = "text-[13px] leading-5 text-ink-secondary";
export const memoryEditButton = "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-control px-3.5 text-[13px] font-medium text-ink hover:bg-raised-hover";
export const memoryInfoButton = "flex size-8 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:bg-control hover:text-ink";

export function MemoryReading({ text }: { text: string }) {
  return <div data-memory-reading="" className="break-words text-[15px] leading-[1.76] text-ink [overflow-wrap:anywhere] max-sm:text-[14px] [&_a]:text-accent-text [&_a]:underline [&_code]:rounded [&_code]:bg-ink/5 [&_code]:px-1 [&_code]:text-[13px] [&_li+li]:mt-1 [&_ol]:list-decimal [&_ol]:ps-5 [&_p]:my-1 [&_pre]:whitespace-pre-wrap [&_table]:my-2 [&_td]:border [&_td]:border-hairline [&_td]:px-2 [&_th]:border [&_th]:border-hairline [&_th]:px-2 [&_ul]:list-disc [&_ul]:ps-5 [&_:is(h1,h2,h3,h4,h5,h6)]:mb-1 [&_:is(h1,h2,h3,h4,h5,h6)]:mt-4 [&_:is(h1,h2,h3,h4,h5,h6)]:text-[14px] [&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold [&_:is(h1,h2,h3,h4,h5,h6)]:text-ink-secondary">
    <Markdown remarkPlugins={[remarkGfm]} components={{ img: ({ alt }) => alt ?? null }}>{text}</Markdown>
  </div>;
}

function Note({ doc, edit }: { doc: MemoryDoc; edit: () => void }) {
  const [info, setInfo] = useState(false);
  const common = doc.path === MEMORY_INDEX;
  const { text, records } = memoryDocument(doc);
  const lines = text.split("\n");
  const reading = lines.map((line, i) => {
    const until = records.get(i)?.until;
    return until ? line + " " + t("memoryPage.until", { date: until }) : line;
  }).join("\n");
  return <div className={common ? "" : "pb-4 pl-6"}>
    <div className="flex min-h-[34px] items-center gap-2">
      {common && <h3 className={heading}>{t("memoryPage.common")}</h3>}
      <div className="ml-auto flex gap-2">
        {records.size > 0 && <button type="button" aria-label={t("memoryPage.info")} title={t("memoryPage.info")} className={memoryInfoButton}
          aria-expanded={info} onClick={() => setInfo(!info)}><History size={17} /></button>}
        <button type="button" data-memory-edit="" className={memoryEditButton} onClick={edit}><Pencil size={14} />{t("memoryPage.edit")}</button>
      </div>
    </div>
    {common && <p className={hint}>{t("memoryPage.commonHint")}</p>}
    {info && <ul className="my-2 space-y-1 rounded-lg bg-inset px-3 py-2 text-[12px] text-ink-secondary [overflow-wrap:anywhere]">
      {[...records].map(([i, record]) => <li key={i}>{record.date}{record.source && " · " + record.source} — {lines[i].slice(2)}</li>)}
    </ul>}
    <div className={common ? "mt-3 ps-4" : ""}>
      {reading.trim() ? <MemoryReading text={reading} /> : <p className={hint}>{t("memoryPage.empty")}</p>}
    </div>
  </div>;
}

export function MemoryText({ bot, memory, index, guard }: {
  bot: Bot; memory: MemoryNotesState; index: MemoryDoc; guard?: MemoryGuard;
}) {
  const [opened, open] = useState("");
  const [draft, edit] = useState<MemoryDoc | "new" | null>(null);
  const topics = memory.docs!.filter(doc => doc.path !== MEMORY_INDEX && (memory.mine || memoryDocument(doc).text.trim()));
  const empty = !topics.length && !memoryDocument(index).text.trim();
  const [conflict, setConflict] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [failed, setFailed] = useState(false);
  const upgrade = memory.upgrade;
  async function undo() {
    if (!upgrade || restoring) return;
    setRestoring(true);
    setFailed(false);
    try {
      await undoMemoryUpgrade(bot.id, upgrade.id);
      await memory.reload();
    } catch {
      setFailed(true);
    } finally {
      setRestoring(false);
    }
  }
  function finish() {
    edit(null);
    setConflict(false);
  }
  if (draft) {
    const source = draft === "new" ? null : memoryDocument(draft);
    const scope = draft === "new" ? "new" : draft.path === MEMORY_INDEX ? "bot" : draft.path;
    const title = draft === "new" ? t("memoryPage.addTopic") : draft.path === MEMORY_INDEX ? t("memoryPage.common") : topicTitle(draft);
    return <div data-memory-scope={scope} className="min-h-0 flex-1">
      <MemoryEditor guard={guard} title={title} topic name={source ? undefined : ""} initial={source?.text ?? ""}
        hint={t("memoryPage.onlyHint", { name: bot.name })} onCancel={finish} save={async (text, name) => {
          let target = draft;
          if (target === "new") {
            const stem = name.replace(/\.md$/i, "");
            if (!/^[\p{L}\p{N}_][\p{L}\p{N}_ .-]{0,199}$/u.test(stem) || /^archive$/i.test(stem)) throw new Error(t("memory.topicNameError"));
            const path = "memory/" + stem + ".md";
            if (topics.some(doc => doc.path.toLowerCase() === path.toLowerCase())) throw new Error(t("memoryPage.duplicate"));
            target = await fetchMemoryDoc(bot.id, path, memory.mine);
            if (target.exists && (memory.mine || memoryDocument(target).text.trim())) throw new Error(t("memoryPage.duplicate"));
          }
          const result = await saveMemoryDoc(bot.id, target.path, (source ?? memoryDocument(target)).restore(text), target.hash, memory.mine);
          if (!result.ok) {
            setConflict(true);
            void memory.reload();
            throw new Error(t("memoryPage.conflict"));
          }
          memory.setDoc(result.doc);
          if (draft === "new") open(result.doc.path);
          finish();
        }} blocked={conflict} />
    </div>;
  }
  return <section aria-label={t("memoryPage.onlyBot")} className="flex-1" inert={restoring}>
    {upgrade && upgrade.expires > Date.now() && <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-inset px-3 py-2 text-[13px] leading-5 text-ink-secondary">
      <span>{failed ? t("memoryReview.saveError") : t("memoryReview.upgrade", {
        count: upgrade.removed, date: new Date(upgrade.expires).toLocaleString(intlLocale(), { dateStyle: "short", timeStyle: "short" }),
      })}</span>
      <button type="button" data-memory-restore="" className="ml-auto font-medium text-accent-text" disabled={restoring} onClick={undo}>{t("common.undo")}</button>
    </div>}
    <div data-memory-scope="bot">
      {empty ? <div className="flex min-h-60 flex-col items-center justify-center gap-3 py-12 text-center">
        <BookOpen size={32} className="text-accent-text" />
        <h3 className={heading}>{t("memoryPage.blank")}</h3>
        <p className={hint}>{t("memoryPage.blankHint", { name: bot.name })}</p>
        <button type="button" data-memory-edit="" className={memoryEditButton} onClick={() => edit(index)}><Pencil size={14} />{t("memoryPage.write")}</button>
      </div> : <Note doc={index} edit={() => edit(index)} />}
    </div>
    <div className="mt-5 border-t border-hairline/40 pt-4">
      <div className="flex items-center justify-between">
        <h3 className={heading}>{t("memoryPage.topics")}</h3>
        <button type="button" className={memoryInfoButton} title={t("memoryPage.addTopic")} aria-label={t("memoryPage.addTopic")} onClick={() => edit("new")}><Plus size={19} /></button>
      </div>
      <p className={hint}>{t("memoryPage.topicHint")}</p>
      <div className="mt-1.5 divide-y divide-hairline/40">
        {topics.map(doc => <div key={doc.path} data-memory-scope={doc.path}>
          <button type="button" aria-expanded={opened === doc.path} onClick={() => open(opened === doc.path ? "" : doc.path)}
            className="flex min-h-12 w-full items-center gap-2.5 rounded-lg text-left text-[15px] font-medium text-ink hover:bg-ink/5">
            <FileText size={17} className="shrink-0 text-ink-secondary" /><span className="min-w-0 flex-1 truncate">{topicTitle(doc)}</span>
            {opened === doc.path ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </button>
          {opened === doc.path && <Note doc={doc} edit={() => edit(doc)} />}
        </div>)}
      </div>
    </div>
  </section>;
}

function topicTitle(doc: MemoryDoc) {
  return doc.path.slice("memory/".length, -3);
}
