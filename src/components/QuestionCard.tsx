// A bot's question to the person, whatever asked it: a pick from its choices, its own words, or both. The same card
// answers in the chat, in the inbox's copy of it and in the inbox panel.
import { useContext, useMemo, useRef, useState } from "react";
import { AppWindow, ExternalLink } from "lucide-react";
import { RoutineRecordAction } from "./RoutineRecordAction";
import { useStore, type Message } from "@/state/store";
import { t } from "@/lib/i18n";
import {
  answerWithoutPreamble,
  formatQuestionAnswers,
  MAX_CUSTOM_ANSWER,
  questionAnswersByQuestion,
  pickedOptionLabels,
  type AskQuestion,
} from "../../shared/ask-question";
import {
  AskCard,
  AskChoices,
  AskError,
  AskHeader,
  AskReply,
  AskSettledLine,
  ASK_QUIET_BUTTON,
  ASK_DARK_PRIMARY,
  ASK_SECONDARY_BUTTON,
  returnFocusToComposer,
  settledAnswer,
  type Asker,
} from "./AskCard";
import { ExpandableText } from "./ExpandableText";
import { useInboxOrigin } from "./InboxLine";
import { accessRequestWords, cardAnswerFor } from "./bot-access/access-card";
import { AnswerLetter, AnswerProgress, AnswerTextInput } from "./AnswerCard";

export { isQuestionCard } from "@/lib/question-card";

interface Draft {
  picked: string[];
  custom: string;
}

const EMPTY: Draft = { picked: [], custom: "" };
const TITLE_MAX = 160;

function QuestionNavigation({ active, count, readOnly = false, sending = false, onBack, onNext, onSkip }: {
  active: number; count: number; readOnly?: boolean; sending?: boolean; onBack(): void; onNext(): void; onSkip?(): void;
}) {
  const record = useContext(RoutineRecordAction);
  return <div className="answer-navigation">
    {record}
    {count > 1 && <AnswerProgress active={active} count={count} label={t("question.step", { index: active + 1, count })} />}
    <div className="answer-navigation-actions">
      {(active > 0 || readOnly) && <button type="button" className={ASK_SECONDARY_BUTTON} disabled={sending || active === 0} onClick={onBack}>{t("question.back")}</button>}
      {!readOnly && <button type="button" className={ASK_SECONDARY_BUTTON} disabled={sending} onClick={onSkip}>{t("question.skip")}</button>}
      <button type="button" className={readOnly ? ASK_SECONDARY_BUTTON : ASK_DARK_PRIMARY} disabled={sending || readOnly && active === count - 1} onClick={onNext}>
        {sending ? t("question.sending") : !readOnly && active === count - 1 ? t(record === undefined ? "question.done" : "question.submit") : t("question.next")}
      </button>
    </div>
  </div>;
}

/** The questions a card asks: a provider's structured set, or one question with the card's own choices. */
export function cardQuestions(card: NonNullable<Message["card"]>): AskQuestion[] {
  if (card.questionRequest?.questions.length) return card.questionRequest.questions;
  if (!card.subtitle && !card.title) return [];
  const words = accessRequestWords(card);
  return [{ question: words?.question ?? (card.subtitle || card.title), options: (words?.options ?? card.options).map((label) => ({ label })), ...(card.fixedOptions && card.options.length ? { custom: false as const } : {}) }];
}

function answersOf(draft: Draft): string[] {
  const custom = draft.custom.trim();
  return custom ? [...draft.picked, custom] : draft.picked;
}

function tabLabel(question: AskQuestion, index: number): string {
  return question.header ?? t("question.tab.numbered", { index: index + 1 });
}

export function settledQuestionLine(
  questions: readonly AskQuestion[],
  answer: string | null | undefined,
): { label: string; value: string } {
  if (!answer) return { label: t("question.status.answered"), value: "" };
  const byQuestion = questionAnswersByQuestion(answer, questions);
  const flat = (text: string) => text.replace(/\s+/g, " ").trim();
  if (questions.length === 1) {
    const only = questions[0]!;
    const value = byQuestion[only.question] ?? answerWithoutPreamble(answer);
    return { label: only.header ?? only.question, value: flat(value) };
  }
  const parts = questions.flatMap((question, index) => {
    const value = byQuestion[question.question];
    return value ? [`${tabLabel(question, index)}: ${flat(value)}`] : [];
  });
  return {
    label: t("question.status.answered"),
    value: parts.length ? parts.join(" · ") : flat(answerWithoutPreamble(answer)),
  };
}

export function QuestionCard({
  threadId,
  asker,
  message,
  typedPast = false,
}: {
  threadId: string;
  asker?: Asker;
  message: Message;
  /** The person has written in the chat since: the choices recede, and still answer. */
  typedPast?: boolean;
}) {
  const { dispatch } = useStore();
  const origin = useInboxOrigin(message);
  const card = message.card;
  const questions = useMemo(() => (card ? cardQuestions(card) : []), [card]);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [active, setActive] = useState(0);
  const [sent, setSent] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const sendingNow = useRef(false);

  if (!card?.requestId || !questions.length) return null;
  if (decidedByBot(card)) return <DecidedQuestion threadId={threadId} asker={asker} card={card} questions={questions} />;
  if (card.answered || card.expired || card.stopped) return <SettledQuestion card={card} questions={questions} color={asker?.color} />;

  const currentIndex = Math.min(active, questions.length - 1);
  const current = questions[currentIndex]!;
  const draft = drafts[currentIndex] ?? EMPTY;
  const sending = sent !== null && !failed;
  const multi = Boolean(current.multiSelect);
  const freeText = current.custom !== false;
  const title = current.question.length <= TITLE_MAX ? current.question : current.header ?? t("question.card.title");
  const update = (index: number, next: Partial<Draft>) =>
    setDrafts((previous) => ({ ...previous, [index]: { ...(previous[index] ?? EMPTY), ...next } }));

  function send(final: Record<number, Draft>) {
    if (sendingNow.current || !card?.requestId) return;
    const answers = questions.map((_, index) => answersOf(final[index] ?? EMPTY));
    const message = card.questionRequest ? formatQuestionAnswers(questions, answers) : answers[0]?.[0] ? cardAnswerFor(card, answers[0][0]) : "";
    sendingNow.current = true;
    setFailed(false);
    setSent(message);
    returnFocusToComposer();
    dispatch({ type: "decideRequest", threadId, requestId: card.requestId, behavior: message ? "answer" : "deny", ...(message ? { message } : {}), onError: () => { sendingNow.current = false; setFailed(true); } });
  }

  const choose = (label: string) => {
    if (sending) return;
    if (multi) {
      update(currentIndex, { picked: draft.picked.includes(label) ? draft.picked.filter((entry) => entry !== label) : [...draft.picked, label] });
      return;
    }
    const next = { ...drafts, [currentIndex]: { picked: [label], custom: "" } };
    setDrafts(next);
  };

  const advance = (next = drafts) => currentIndex < questions.length - 1 ? setActive(currentIndex + 1) : send(next);
  const skip = () => {
    const next = { ...drafts, [currentIndex]: EMPTY };
    setDrafts(next);
    advance(next);
  };

  const header = asker && origin
    ? <AskHeader asker={asker} line={t("ask.header.asks", { name: asker.name })} origin={origin} />
    : undefined;
  const sourceApp = card.questionRequest?.sourceApp?.trim() || undefined;
  const kicker = sourceApp ? { icon: <AppWindow />, label: sourceApp, meta: current.header } : undefined;
  const rawActionUrl = card.questionRequest?.actionUrl?.trim();
  const safeActionUrl = rawActionUrl && /^https:\/\//i.test(rawActionUrl) ? rawActionUrl : undefined;
  return (
    <AskCard
      surface={current.options.length ? "question" : "input"}
      choiceColor={asker?.color}
      ariaLabel={t("question.aria.card")}
      header={header}
      kicker={kicker}
      title={title}
      subtitle={multi ? t("question.multiHint") : undefined}
      footer={<QuestionNavigation active={currentIndex} count={questions.length} sending={sending}
        onBack={() => setActive(Math.max(0, currentIndex - 1))} onNext={() => advance()} onSkip={skip} />}
    >
      {card.questionRequest?.origin === "output" && <p className="-mt-1 mb-2 text-[12px] text-ink-secondary">{t("question.origin.badge")}</p>}
      {current.question !== title && <ExpandableText text={current.question} className="mb-3 text-[15px] leading-[22px] text-ink" />}
      {safeActionUrl && (
        <a
          href={safeActionUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-question-action-url=""
          className="mb-3 flex min-w-0 items-center gap-2 rounded-xl border border-ink/10 bg-ink/[0.03] px-3 py-2 text-[13px] leading-5 text-accent-text hover:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <ExternalLink size={14} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-all font-mono text-[12px]">{safeActionUrl}</span>
        </a>
      )}
      {current.options.length > 0 && (
        <div data-quiet={typedPast || undefined}>
          <AskChoices
            letters
            choices={current.options}
            label={current.question}
            multi={multi}
            picked={draft.picked}
            disabled={sending}
            quiet={typedPast}
            onPick={choose}
          />
        </div>
      )}
      {freeText && (
        current.options.length > 0 ? <label className="answer-choice">
          <AnswerLetter index={current.options.length} selected={Boolean(draft.custom.trim())} />
          <AnswerTextInput className="answer-other" aria-label={t("question.somethingElse")} placeholder={t("question.other")} value={draft.custom}
            disabled={sending} maxLength={MAX_CUSTOM_ANSWER}
            onChange={(event) => update(currentIndex, { picked: multi ? draft.picked : [], custom: event.target.value })} />
        </label> : <AnswerTextInput dir="auto" className="answer-textarea" aria-label={current.question} placeholder={t("question.answerPlaceholder")} value={draft.custom}
          disabled={sending} maxLength={MAX_CUSTOM_ANSWER} onChange={(event) => update(currentIndex, { custom: event.target.value })} />
      )}
      {failed && <AskError>{t("ask.error")}</AskError>}
    </AskCard>
  );
}

/** A bot answered the question instead of the person: it blocks nothing, and the person may still give their own answer. */
export const decidedByBot = (card: NonNullable<Message["card"]>): boolean =>
  card.answeredBy?.kind === "bot" && card.answered === "answer" && !card.dismissed && !card.expired && !card.stopped;

function DecidedQuestion({ threadId, asker, card, questions }: { threadId: string; asker?: Asker; card: NonNullable<Message["card"]>; questions: readonly AskQuestion[] }) {
  const { dispatch } = useStore();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");
  const name = card.answeredBy?.kind === "bot" ? card.answeredBy.name : "";
  const picked = card.answeredText;
  const question = questions[0]!.question;
  const send = (text: string) => {
    if (!card.requestId) return;
    setState("sending");
    returnFocusToComposer();
    dispatch({ type: "decideRequest", threadId, requestId: card.requestId, behavior: "answer", message: text, onError: () => setState("failed") });
  };
  return (
    <div className="w-full max-w-[560px]">
      <AskSettledLine
        ariaLabel={t("question.aria.card")}
        action={!open ? (
          <button type="button" onClick={() => setOpen(true)} className={ASK_QUIET_BUTTON}>{t(picked === undefined ? "question.decided.answer" : "question.decided.change")}</button>
        ) : undefined}
      >
        {picked === undefined ? t("question.decided.deciding", { name })
          : picked ? <><span>{t("question.decided.picked", { name })}</span> <span className="text-ink-secondary">{picked}</span></>
            : t("question.decided.own", { name })}
      </AskSettledLine>
      {open && (
        <div className="mt-2">
          <p dir="auto" className="mb-2 text-[13px] leading-[18px] text-ink-secondary">{question}</p>
          <AskReply label={question} placeholder={t("question.answerPlaceholder")} color={asker?.color} value={draft} onChange={setDraft}
            onSend={send} sending={state === "sending"} maxLength={MAX_CUSTOM_ANSWER} />
          {state === "failed" && <AskError>{t("ask.error")}</AskError>}
        </div>
      )}
    </div>
  );
}

function SettledQuestion({ card, questions, color }: { card: NonNullable<Message["card"]>; questions: readonly AskQuestion[]; color?: Asker["color"] }) {
  const [active, setActive] = useState(0);
  if (card.stopped) return <AskSettledLine tone="stopped" ariaLabel={t("question.aria.card")}>{t("ask.settled.stopped")}</AskSettledLine>;
  if (card.expired) return <AskSettledLine tone="expired" ariaLabel={t("question.aria.card")}>{t("ask.settled.expired")}</AskSettledLine>;
  const answer = card.answeredText ?? (card.answered === "answer" ? null : undefined);
  if (answer === undefined || card.answered === "unavailable" || card.dismissed && !card.answeredText) {
    return <AskSettledLine tone="closed" ariaLabel={t("question.aria.card")}>{t("question.status.closed")}</AskSettledLine>;
  }
  const line = settledQuestionLine(questions, answer);
  if (!card.questionRequest) return <AskSettledLine ariaLabel={t("question.aria.card")}>
    {line.value ? settledAnswer(line.value, questions[0]!.options.map(option => option.label)) : line.label}
  </AskSettledLine>;
  const index = Math.min(active, questions.length - 1);
  const question = questions[index]!;
  const value = answer ? questionAnswersByQuestion(answer, questions)[question.question] ?? "" : "";
  const picked = pickedOptionLabels(value, question);
  const sourceApp = card.questionRequest?.sourceApp?.trim() || undefined;
  const kicker = sourceApp ? { icon: <AppWindow />, label: sourceApp, meta: question.header } : undefined;
  return <AskCard ariaLabel={t("question.aria.card")} surface="answer" contentSized={question.options.length === 0} choiceColor={color} kicker={kicker} title={question.question}
    subtitle={question.multiSelect ? t("question.multiHint") : undefined}
    footer={questions.length > 1 ? <QuestionNavigation active={index} count={questions.length} readOnly
      onBack={() => setActive(Math.max(0, index - 1))} onNext={() => setActive(Math.min(questions.length - 1, index + 1))} /> : undefined}>
    <AskChoices letters readOnly choices={question.options} label={question.question} multi={question.multiSelect}
      picked={picked.labels} onPick={() => {}} />
    {picked.other && (question.options.length ? <div className="answer-choice" data-readonly>
      <AnswerLetter index={question.options.length} selected /><span dir="auto" className="whitespace-pre-wrap break-words">{picked.other}</span>
    </div> : <p dir="auto" className="whitespace-pre-wrap break-words text-[14px] leading-5">{picked.other}</p>)}
    {!value && <p className="text-[14px] leading-5 text-ink-tertiary">{answer ? t("question.unanswered") : t("question.status.answered")}</p>}
  </AskCard>;
}
