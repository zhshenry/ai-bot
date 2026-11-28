// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BotEditorStore, type Message, type useStore } from "@/state/store";
import { setLocale } from "@/lib/i18n";
import { QuestionCard } from "./QuestionCard";
import { formatQuestionAnswers, type AskQuestion } from "../../shared/ask-question";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const questions: AskQuestion[] = [
  { question: "Choose a flavour", options: [{ label: "Original" }, { label: "Spicy" }], custom: false },
  { question: "Which notices?", options: [{ label: "Approval" }, { label: "Merge" }, { label: "Release" }], multiSelect: true, custom: false },
  { question: "Any note?", options: [{ label: "No note" }, { label: "Later" }] },
];
const message = (patch: Partial<NonNullable<Message["card"]>> = {}): Message => ({
  id: "question-navigation", role: "bot", kind: "options", at: 1,
  card: { title: "Questions", options: [], requestId: "request-navigation", requestType: "question", questionRequest: { version: 1, questions }, ...patch },
} as Message);

let container: HTMLDivElement;
let root: Root;
const dispatch = vi.fn();
const value = { state: { bots: [] }, dispatch } as unknown as ReturnType<typeof useStore>;
function render(row = message()) {
  act(() => root.render(createElement(BotEditorStore, { value, children: createElement(QuestionCard, { threadId: "thread", message: row, asker: { name: "Ledger", color: "teal" } }) })));
}
function button(label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(element => element.textContent?.trim() === label);
  if (!found) throw new Error(`Missing ${label}`);
  return found;
}
function click(label: string) { act(() => button(label).click()); }
function pick(label: string) {
  const found = [...container.querySelectorAll<HTMLButtonElement>("[data-ask-choice]")].find(element => element.textContent?.endsWith(label));
  if (!found) throw new Error(`Missing choice ${label}`);
  act(() => found.click());
}
function type(text: string) {
  const input = container.querySelector<HTMLTextAreaElement>(".answer-other")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  setLocale("en"); dispatch.mockReset(); container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

describe("question navigation", () => {
  it("waits for Next and preserves choices across Back", () => {
    render(); pick("Original");
    expect(dispatch).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Choose a flavour");
    click("Next"); pick("Approval"); pick("Release");
    click("Back");
    expect(container.querySelector('[aria-checked="true"]')?.textContent).toBe("AOriginal");
    click("Next");
    expect([...container.querySelectorAll('[aria-checked="true"]')].map(element => element.textContent)).toEqual(["AApproval", "CRelease"]);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("sends the selected words once, without visual letters or button labels", () => {
    render(); pick("Original"); click("Next"); pick("Approval"); pick("Release"); click("Next"); type("TEST");
    expect(container.querySelector<HTMLTextAreaElement>('.answer-other')?.value).toBe("TEST");
    const done = button("Done"); act(() => { done.click(); done.click(); });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0]![0]).toMatchObject({ type: "decideRequest", requestId: "request-navigation", threadId: "thread", behavior: "answer",
      message: "The user answered your questions.\n\nQ: Choose a flavour\nA: Original\n\nQ: Which notices?\nA: Approval, Release\n\nQ: Any note?\nA: TEST" });
  });

  it("clears a skipped pick and omits unanswered questions from the payload", () => {
    render(); pick("Original"); click("Next"); click("Back"); click("Skip"); click("Skip"); type("Tomorrow"); click("Done");
    expect(dispatch.mock.calls[0]![0].message).toBe("The user answered your questions.\n\nQ: Any note?\nA: Tomorrow");
  });

  it("uses the existing denial path when every question is skipped", () => {
    render(); click("Skip"); click("Skip"); click("Skip");
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0]![0]).toMatchObject({ type: "decideRequest", behavior: "deny", requestId: "request-navigation" });
    expect(dispatch.mock.calls[0]![0]).not.toHaveProperty("message");
  });

  it("does not submit the Enter that confirms Chinese composition", () => {
    render(); click("Skip"); click("Skip"); type("中文");
    const input = container.querySelector<HTMLTextAreaElement>(".answer-other")!;
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true })));
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true })));
    expect(dispatch).not.toHaveBeenCalled();
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(dispatch).not.toHaveBeenCalled();
    click("Done");
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0]![0].message).toContain("A: 中文");
  });

  it("retains the draft after a failed response and can retry", () => {
    render(message({ questionRequest: { version: 1, questions: [questions[0]!] } })); pick("Spicy"); click("Done");
    act(() => dispatch.mock.calls[0]![0].onError());
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.querySelector('[aria-checked="true"]')?.textContent).toBe("BSpicy");
    click("Done");
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch.mock.calls[1]![0].message).toBe(dispatch.mock.calls[0]![0].message);
  });

  it("reviews settled answers with their original A/C markers and no new dispatch", () => {
    const answer = formatQuestionAnswers(questions, [["Original"], ["Approval", "Release"], ["TEST"]]);
    render(message({ answered: "answer", answeredText: answer }));
    expect(container.querySelectorAll("[data-ask-choice]")).toHaveLength(1);
    expect(button("Back").disabled).toBe(true);
    click("Next");
    expect([...container.querySelectorAll(".answer-letter")].map(element => element.textContent)).toEqual(["A", "C"]);
    click("Next");
    expect(container.textContent).toContain("TEST");
    expect(container.querySelector(".answer-letter")?.textContent).toBe("C");
    expect(button("Next").disabled).toBe(true);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("shows a missing answer as unanswered when a partial response is reviewed", () => {
    render(message({ answered: "answer", answeredText: formatQuestionAnswers(questions, [[], [], ["TEST"]]) }));
    expect(container.textContent).toContain("Not answered");
    expect(container.querySelectorAll("[data-ask-choice]")).toHaveLength(0);
  });

  it("confirms replies from the existing unstructured ask tool", () => {
    render(message({ questionRequest: undefined, subtitle: "Choose", options: ["Yes", "No"] })); pick("Yes");
    expect(dispatch).not.toHaveBeenCalled();
    click("Done");
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0]![0]).toMatchObject({ behavior: "answer", message: "Yes" });
  });
});
