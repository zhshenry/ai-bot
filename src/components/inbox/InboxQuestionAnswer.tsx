import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { formatQuestionAnswers, MAX_CUSTOM_ANSWER, type AskQuestion } from "../../../shared/ask-question";
import type { InboxRow } from "../../../shared/inbox";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { CardResponse } from "@/lib/card-answer";
import { AskCard, AskHeader, AskError, ASK_DARK_PRIMARY, ASK_SECONDARY_BUTTON, type Asker } from "../AskCard";
import { AnswerLetter, AnswerTextInput } from "../AnswerCard";
import { cardAnswerFor } from "../bot-access/access-card";
import { recommendedOf } from "./inbox-answer";
import { closeResponse } from "./inbox-view";

const KEYED_CHOICES = 9;

export function questionResponse(row: InboxRow, question: AskQuestion, picked: readonly string[], note: string): CardResponse | null {
  const words = note.trim();
  if (!picked.length && !words) return null;
  if (row.card?.questionRequest) {
    const message = formatQuestionAnswers([question], [[...picked, ...(words ? [words] : [])]]);
    return message ? { behavior: "answer", message } : null;
  }
  const chosen = picked.map((label) => cardAnswerFor(row.card, label)).join(", ");
  return { behavior: "answer", message: chosen && words ? `${chosen}\n\n${words}` : chosen || words };
}

const editable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export type QuestionDraft = { picked: string[]; note: string };

export function InboxQuestionAnswer({ row, question, asker, drafts, onAnswer }: {
  drafts?: Map<string, QuestionDraft>;
  row: InboxRow;
  question: AskQuestion;
  asker?: Asker;
  /** Sends the answer; `failed` runs when it didn't reach the card. */
  onAnswer(response: CardResponse, failed: () => void): void;
}) {
  const [{ picked, note }, setDraft] = useState<QuestionDraft>(() => drafts?.get(row.id) ?? { picked: [], note: "" });
  const update = (draft: QuestionDraft) => {
    drafts?.set(row.id, draft);
    setDraft(draft);
  };
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const sendingNow = useRef(false);
  const multi = question.multiSelect === true;
  const freeText = question.custom !== false;
  const response = questionResponse(row, question, picked, note);

  const toggle = (label: string) => {
    if (sendingNow.current) return;
    update({ note, picked: picked.includes(label) ? picked.filter(one => one !== label) : multi ? [...picked, label] : [label] });
  };
  const send = (answer: CardResponse | null = response) => {
    if (!answer || sendingNow.current) return;
    sendingNow.current = true;
    setFailed(false);
    setSending(true);
    onAnswer(answer, () => { sendingNow.current = false; setSending(false); setFailed(true); });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || editable(event.target)) return;
      const index = Number(event.key) - 1;
      const option = Number.isInteger(index) && index >= 0 && index < KEYED_CHOICES ? question.options[index] : undefined;
      if (!option) return;
      event.preventDefault();
      toggle(option.label);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <div data-inbox-answer="question" className="w-full">
      <AskCard title={drafts ? question.question : null} header={drafts && asker ? <AskHeader asker={asker} line={asker.name} /> : undefined} ariaLabel={question.question} surface={question.options.length ? "question" : "input"} contentSized choiceColor={asker?.color}
        footer={<>
          <button type="button" data-inbox-action="close" onClick={() => send(closeResponse(row))} disabled={sending}
            aria-label={t("inbox.action.closeQuestion")} className={ASK_SECONDARY_BUTTON}>{t("question.skip")}</button>
          <button type="button" data-inbox-send disabled={!response || sending} aria-busy={sending || undefined}
            onClick={() => send()} className={ASK_DARK_PRIMARY}>
            {sending && <LoaderCircle size={16} aria-hidden="true" className="motion-safe:animate-spin" />}
            {t(sending ? "question.sending" : "question.done")}
          </button>
        </>}>
        {question.options.length > 0 && (
          <div role={multi ? "group" : "radiogroup"} aria-label={question.question} className="answer-choices">
            {question.options.map((option, index) => {
              const { label, recommended } = recommendedOf(option.label);
              const on = picked.includes(option.label);
              return (
                <button key={option.label} type="button" role={multi ? "checkbox" : "radio"} aria-checked={on} data-inbox-option={label} disabled={sending}
                  onClick={() => toggle(option.label)}
                  className="answer-choice disabled:opacity-60">
                  <AnswerLetter index={index} selected={on} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] leading-5 text-ink">{label}</span>
                    {recommended && (
                      <span data-inbox-recommended className="mt-0.5 inline-flex items-center gap-1 rounded-md bg-ink/[0.07] px-1.5 py-px text-[11px] font-medium text-ink-secondary">
                        <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />{t("inbox.recommended")}
                      </span>
                    )}
                    {option.description && <span className="mt-0.5 block text-[12px] leading-[18px] text-ink-secondary">{option.description}</span>}
                  </span>
                  {index < KEYED_CHOICES && <span aria-hidden="true" className="shrink-0 text-[11px] tabular-nums text-ink-tertiary">{index + 1}</span>}
                </button>
              );
            })}
          </div>
        )}
        {freeText && (
          <AnswerTextInput dir="auto" value={note} maxLength={MAX_CUSTOM_ANSWER} disabled={sending}
            aria-label={question.options.length ? t("inbox.note") : question.question}
            placeholder={question.options.length ? t("inbox.note") : t("question.answerPlaceholder")}
            onChange={(event) => update({ picked, note: event.target.value })}
            className={cn("answer-textarea max-h-32", question.options.length > 0 && "mt-2")} />
        )}
        {failed && <AskError>{t("ask.error")}</AskError>}
      </AskCard>
    </div>
  );
}
