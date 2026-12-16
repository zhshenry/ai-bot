import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { type MemoryDoc, type TextSaveResult } from "@/lib/memory";

/** The notes a person reads. A leading file header stays in the source and is not part of this text. */
export function memoryReadingText(text: string): string {
  const normalized = text.replace(/^\uFEFF/, "");
  const header = normalized.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n)?/);
  return (header ? normalized.slice(header[0].length) : normalized).replace(/^\s+/, "");
}

export const AUTOSAVE_MS = 700;
const SAVED_SHOWN_MS = 1_200;

type Status = "idle" | "saving" | "saved" | "error";

/** One notes file as plain text, saved as the person types. A save carries the hash it was read at; when the file
 * changed underneath (the bot wrote meanwhile), what is on disk wins and replaces the text here. */
export function MemoryText({ label, doc, placeholder, save, attr }: {
  label: string;
  doc: MemoryDoc;
  placeholder: string;
  save: (text: string, expectedHash: string) => Promise<TextSaveResult<MemoryDoc>>;
  attr: string;
}) {
  const [text, setText] = useState(doc.text);
  const [status, setStatus] = useState<Status>("idle");
  const latest = useRef(doc.text);
  const onDisk = useRef({ text: doc.text, hash: doc.hash });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef<Promise<void> | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;
  const field = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<"read" | "source">("read");
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [text, mode]);
  useEffect(() => {
    if (status !== "saved") return;
    const fade = setTimeout(() => setStatus((current) => (current === "saved" ? "idle" : current)), SAVED_SHOWN_MS);
    return () => clearTimeout(fade);
  }, [status]);

  useEffect(() => {
    if (latest.current !== onDisk.current.text || running.current) return;
    latest.current = doc.text;
    onDisk.current = { text: doc.text, hash: doc.hash };
    setText(doc.text);
  }, [doc.text, doc.hash]);

  const persist = async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (running.current) await running.current;
    const draft = latest.current;
    if (draft === onDisk.current.text) return;
    setStatus("saving");
    const run = (async () => {
      try {
        const result = await saveRef.current(draft, onDisk.current.hash);
        const kept = result.ok ? result.doc.text : result.current;
        onDisk.current = { text: kept, hash: result.ok ? result.doc.hash : result.currentHash };
        if (!result.ok || latest.current === draft) {
          latest.current = kept;
          setText(kept);
        }
        setStatus(result.ok ? "saved" : "idle");
      } catch {
        setStatus("error");
      }
    })();
    running.current = run;
    await run;
    running.current = null;
  };
  const persistRef = useRef(persist);
  persistRef.current = persist;
  useEffect(() => () => void persistRef.current(), []);

  const hint = status === "saving" ? t("common.saving") : status === "saved" ? t("common.saved") : status === "error" ? t("botPanel.library.memoryError") : "";
  const reading = memoryReadingText(text);
  const edit = () => {
    setMode("source");
    requestAnimationFrame(() => field.current?.focus());
  };
  return (
    <section data-memory-scope={attr} className="group/memory flex flex-col gap-1.5">
      <div className="flex min-h-5 items-center gap-2 px-3.5">
        <h3 id={`memory-${attr}`} className="text-[13px] font-bold leading-5 text-ink">{label}</h3>
        <span role="status" aria-live="polite" className={cn("text-[12px] leading-4 transition-opacity duration-[120ms] motion-reduce:transition-none", status === "error" ? "text-warning" : "text-ink-tertiary", hint ? "opacity-100" : "opacity-0")}>{hint}</span>
        <div role="group" aria-label={t("memoryPage.view", { name: label })} className="ml-auto flex shrink-0 rounded-full bg-ink/[0.05] p-[2px]">
          {(["read", "source"] as const).map((value) => (
            <button
              key={value}
              type="button"
              data-memory-mode={value}
              aria-pressed={mode === value}
              onClick={() => {
                if (value === "read") void persistRef.current();
                setMode(value);
                if (value === "source") requestAnimationFrame(() => field.current?.focus());
              }}
              className={cn("h-6 rounded-full px-2.5 text-[12px] leading-4", mode === value ? "bg-menu font-medium text-ink shadow-[inset_0_0_0_0.5px_var(--color-edge,var(--color-hairline))]" : "text-ink-secondary hover:text-ink")}
            >{t(value === "read" ? "memoryPage.rendered" : "memoryPage.source")}</button>
          ))}
        </div>
      </div>
      {mode === "read" && (
        reading
          ? <div
              data-memory-reading=""
              className="cursor-text px-3.5 text-ink [&_a]:text-accent-text [&_li+li]:mt-2 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:ps-5 [&_p]:my-1 [&_p]:text-[15px] [&_p]:leading-6 [&_ul]:my-1 [&_ul]:list-disc [&_ul]:ps-5 [&_ul]:text-[15px] [&_ul]:leading-6"
              onClick={(event) => { if ((event.target as HTMLElement).closest("a")) return; edit(); }}
            >
              <Markdown remarkPlugins={[remarkGfm]} components={{ a: ReadingLink }}>{reading}</Markdown>
            </div>
          : <button type="button" data-memory-reading="" onClick={edit} className="px-3.5 py-1.5 text-left text-[15px] leading-6 text-ink-tertiary">{placeholder}</button>
      )}
      <textarea
        ref={field}
        hidden={mode !== "source"}
        dir="auto"
        rows={1}
        spellCheck
        aria-labelledby={`memory-${attr}`}
        className="chat-text block w-full resize-none overflow-hidden rounded-[8px] bg-transparent px-3.5 py-1.5 text-[15px] font-normal text-ink caret-accent outline-none [overflow-wrap:anywhere] whitespace-pre-wrap placeholder:text-ink-tertiary hover:bg-ink/[0.02] focus:bg-ink/[0.03] transition-colors duration-[120ms] motion-reduce:transition-none"
        value={text}
        placeholder={placeholder}
        onChange={(event) => {
          latest.current = event.target.value;
          setText(event.target.value);
          setStatus("idle");
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => void persistRef.current(), AUTOSAVE_MS);
        }}
        onBlur={(event) => {
          const next = event.relatedTarget;
          const stay = next instanceof Node && event.currentTarget.closest("section")?.contains(next);
          void persistRef.current().then(() => { if (!stay) setMode("read"); });
        }}
      />
    </section>
  );
}

function ReadingLink({ href, children }: { href?: string; children?: ReactNode }) {
  return <a href={href} className="text-accent-text underline">{children}</a>;
}
