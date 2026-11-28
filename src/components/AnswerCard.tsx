import type { ComponentPropsWithRef, ReactNode } from "react";
import "./answer-card.css";

export function AnswerTextInput({ className, rows = 1, ...props }: ComponentPropsWithRef<"textarea">) {
  return <textarea {...props} rows={rows} className={`answer-text-input ${className ?? ""}`} />;
}

export function AnswerLetter({ index, selected = false, invalid = false, children }: { index?: number; selected?: boolean; invalid?: boolean; children?: ReactNode }) {
  return <span aria-hidden="true" className="answer-letter" data-selected={selected || undefined} data-invalid={invalid || undefined}>
    {children ?? ((index ?? 0) < 26 ? String.fromCharCode(65 + (index ?? 0)) : String((index ?? 0) + 1))}
  </span>;
}

export function AnswerProgress({ active, count, label }: { active: number; count: number; label: string }) {
  return <div className="answer-progress" role="img" aria-label={label}>
    {Array.from({ length: count }, (_, index) => <span key={index} data-current={index === active || undefined} />)}
  </div>;
}
