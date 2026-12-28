import { MessageSquarePlus } from "lucide-react";
import { appendComposerDraftOnce } from "@/lib/drafts";
import { t } from "@/lib/i18n";
import type { Frame } from "./validate";

function visibleConditions(view: Frame): string {
  const conditions: string[] = [];
  for (const node of view.controls.values()) {
    if (node.type === "Button") continue;
    const value = node.type === "Slider"
      ? String(node.p.value) + (node.p.unit ?? "")
      : node.p.options.find(option => option.value === node.p.value)?.label;
    if (!value) continue;
    const condition = node.p.label ? node.p.label + " " + value : value;
    conditions.push(condition.replace(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, " ").trim());
  }
  return [...new Set(conditions)].filter(Boolean).join(" · ");
}

export function ContinueDraft({ threadId, view, onAdded }: { threadId: string; view: Frame; onAdded?: () => void }) {
  const values = visibleConditions(view);
  if (!threadId || !values || values.length > 1000) return null;
  const add = (button: HTMLButtonElement) => {
    const chat = button.closest('main[data-look="chat"]');
    const input = chat?.querySelector<HTMLTextAreaElement>("textarea[data-composer-draft][data-composer-thread]");
    const draftId = input?.dataset.composerDraft;
    if (!input?.isConnected || input.disabled || input.readOnly || !draftId || input.dataset.composerThread !== threadId) return;
    appendComposerDraftOnce(draftId, t("intelligentUi.conditions", { values }));
    onAdded?.();
    requestAnimationFrame(() => {
      if (!input.isConnected || input.disabled || input.readOnly || input.dataset.composerDraft !== draftId) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  };
  return (
    <button type="button" onClick={event => add(event.currentTarget)} title={t("intelligentUi.continueHint")}
      className="mt-2 min-h-8" style={{ color: "var(--blue)", whiteSpace: "normal" }}>
      <MessageSquarePlus size={16} style={{ width: 16, height: 16 }} aria-hidden="true" />
      {t("intelligentUi.continueDraft")}
    </button>
  );
}
