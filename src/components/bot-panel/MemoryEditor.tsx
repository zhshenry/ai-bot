import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";
import { ConfirmDialog } from "../ConfirmDialog";

type MemoryLeave = (action?: () => void) => void;
export type MemoryGuard = { leave: MemoryLeave | null; setEditing: (editing: boolean) => void };

export function MemoryEditor({ guard, title, name, initial, blocked, shared, topic, hint, onCancel, save, children }: {
  guard?: MemoryGuard;
  title: string;
  name?: string;
  initial: string;
  blocked?: boolean;
  shared?: boolean;
  topic?: boolean;
  hint: string;
  onCancel: () => void;
  save: (text: string, name: string) => Promise<void>;
  children?: ReactNode;
}) {
  const [text, setText] = useState(initial);
  const [label, setLabel] = useState(name ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [discard, setDiscard] = useState<{ action?: () => void } | null>(null);
  const editor = useRef<HTMLFormElement>(null);
  const dirty = text !== initial || label !== (name ?? "");
  const over = shared && (text.length > 600 || label.length > 120);
  const disabled = saving || blocked || !dirty || over || (name !== undefined && (!label.trim() || !text.trim()));

  const leave: MemoryLeave = (action) => {
    if (saving) return;
    if (dirty) return setDiscard({ action });
    onCancel();
    action?.();
  };
  useLayoutEffect(() => {
    if (!guard) return;
    guard.leave = leave;
    return () => { guard.leave = null; };
  });
  useLayoutEffect(() => {
    guard?.setEditing(true);
    return () => guard?.setEditing(false);
  }, [guard]);
  useLayoutEffect(() => {
    const panel = editor.current?.closest<HTMLElement>('[role="tabpanel"], [data-memory-panel]');
    const scroll = panel?.scrollTop ?? 0;
    if (panel) panel.scrollTop = 0;
    editor.current?.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
    return () => { if (panel) panel.scrollTop = scroll; };
  }, []);

  async function submit() {
    if (disabled) return;
    setSaving(true);
    setError("");
    try {
      await save(text, label.trim());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("botPanel.library.memoryError"));
      setSaving(false);
    }
  }

  return <form ref={editor} className="flex h-full min-h-60 flex-col gap-3 p-1" onSubmit={event => {
    event.preventDefault();
    void submit();
  }} onKeyDown={event => {
    if (imeComposing(event.nativeEvent)) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void submit();
    }
  }}>
    <div className="flex items-center justify-between gap-2">
      <h3 className="truncate text-[16px] font-semibold text-ink">{title}</h3>
      <span className={over ? "shrink-0 text-[13px] text-danger" : "shrink-0 text-[13px] text-ink-secondary"}>{shared ? text.length + " / 600" : "Markdown"}</span>
    </div>
    {name !== undefined && <div className="flex items-center gap-2">
      {children}
      <input disabled={saving} aria-label={t(topic ? "memory.newTopicLabel" : "teamMemory.nameLabel")}
        placeholder={t(topic ? "memory.newTopicPlaceholder" : "teamMemory.namePlaceholder")}
        className="min-w-0 flex-1 rounded-xl border border-hairline bg-card px-4 py-2 text-[15px] text-ink focus:border-accent focus:outline-none"
        value={label} onChange={e => setLabel(e.target.value)} />
    </div>}
    <textarea dir="auto" aria-label={shared ? t("teamMemory.detailLabel") : title}
      value={text} disabled={saving} onChange={e => setText(e.target.value)}
      placeholder={t(shared ? "teamMemory.detailPlaceholder" : "memoryPage.empty")}
      className="min-h-20 w-full flex-1 resize-none rounded-xl border border-hairline bg-card px-4 py-3 text-[15px] leading-6 text-ink caret-accent focus:border-accent focus:outline-none" />
    {(over || error) && <p role="alert" className="text-[13px] text-danger">{over ? t("memoryPage.limit") : error}</p>}
    <div className="flex items-center gap-2 text-[14px]">
      <small className="mr-auto min-w-0 text-[12px] text-ink-secondary">{hint}</small>
      <button type="button" disabled={saving} onClick={() => leave()} className="shrink-0 rounded-full bg-control px-4 py-2 hover:bg-raised-hover">{t("common.cancel")}</button>
      <button type="submit" disabled={disabled} className="shrink-0 rounded-full bg-accent px-4 py-2 text-white disabled:opacity-50">{t(saving ? "common.saving" : "common.save")}</button>
    </div>
    <ConfirmDialog open={!!discard} title={t("memoryPage.discard")} body={t("memoryPage.discardHelp")}
      confirmLabel={t("island.discard")} cancelLabel={t("island.keepEditing")} onCancel={() => setDiscard(null)}
      onConfirm={() => { onCancel(); discard?.action?.(); }} />
  </form>;
}
