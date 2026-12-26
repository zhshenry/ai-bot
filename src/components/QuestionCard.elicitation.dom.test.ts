// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BotEditorStore, type Message, type useStore } from "@/state/store";
import { setLocale } from "@/lib/i18n";
import { QuestionCard } from "./QuestionCard";
import { formatQuestionAnswers, type QuestionRequestCardData } from "../../shared/ask-question";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const dispatch = vi.fn();
const storeValue = { state: { bots: [] }, dispatch } as unknown as ReturnType<typeof useStore>;

function renderCard(questionRequest: QuestionRequestCardData, patch: Partial<NonNullable<Message["card"]>> = {}) {
  const row: Message = {
    id: "elicitation-card",
    role: "bot",
    kind: "options",
    at: 1,
    card: {
      title: "Question",
      options: [],
      requestId: "req-elicit",
      requestType: "question",
      questionRequest,
      ...patch,
    },
  } as Message;
  act(() => {
    root.render(
      createElement(BotEditorStore, {
        value: storeValue,
        children: createElement(QuestionCard, {
          threadId: "thread",
          message: row,
          asker: { name: "Assistant", color: "teal" },
        }),
      }),
    );
  });
}

function button(label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((el) => el.textContent?.trim() === label);
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}

beforeEach(() => {
  setLocale("zh-CN");
  dispatch.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("QuestionCard unified elicitation rendering (sourceApp kicker, safe https actionUrl, ExitPlanMode)", () => {
  it("renders sourceApp via AskKickerRow and a safe https:// link for URL elicitations while stripping unsafe protocols", () => {
    renderCard({
      version: 1,
      sourceApp: "Codex CLI",
      actionUrl: "https://auth.example.com/device?code=1234",
      questions: [{
        question: "请在浏览器中完成授权验证，完成后点击确认。",
        header: "External verification",
        options: [{ label: "Completed" }, { label: "Decline" }],
        custom: false,
      }],
    });

    const kicker = container.querySelector("[data-ask-kicker]");
    expect(kicker?.textContent).toContain("Codex CLI");
    expect(kicker?.textContent).toContain("External verification");

    const link = container.querySelector<HTMLAnchorElement>("[data-question-action-url]");
    expect(link?.getAttribute("href")).toBe("https://auth.example.com/device?code=1234");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");

    // Unsafe URL protocol must never render as a link.
    renderCard({
      version: 1,
      sourceApp: "Codex CLI",
      actionUrl: "javascript:alert(1)",
      questions: [{
        question: "Confirm",
        options: [{ label: "Completed" }],
        custom: false,
      }],
    });
    expect(container.querySelector("[data-question-action-url]")).toBeNull();
  });

  it("renders ExitPlanMode plan card with sourceApp kicker and submits custom revision feedback", () => {
    setLocale("en");
    const longPlan = "1. Add native warm pool manager.\n2. Wire ACP session/fork capability cache.\n3. Add unified elicitation translator across all six interaction kinds and verify isolated tests thoroughly.";
    renderCard({
      version: 1,
      sourceApp: "WorkBuddy Code",
      questions: [{
        question: longPlan,
        header: "Execution Plan",
        options: [{ label: "Approve plan" }, { label: "Request changes" }],
      }],
    });

    expect(container.querySelector("[data-ask-kicker]")?.textContent).toContain("WorkBuddy Code");
    expect(container.textContent).toContain("Execution Plan");
    expect(container.textContent).toContain("Add native warm pool manager.");

    const otherInput = container.querySelector<HTMLTextAreaElement>(".answer-other")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(otherInput, "Skip step 2 for now");
      otherInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => button("Done").click());

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0]![0]).toMatchObject({
      type: "decideRequest",
      requestId: "req-elicit",
      behavior: "answer",
    });
    expect(dispatch.mock.calls[0]![0].message).toContain("Skip step 2 for now");
  });

  it("preserves sourceApp kicker in settled QuestionCard view", () => {
    const questions = [{ question: "Confirm?", header: "Confirm", options: [{ label: "Approve" }, { label: "Decline" }], custom: false as const }];
    renderCard(
      { version: 1, sourceApp: "TRAE CN CLI", questions },
      { answered: "answer", answeredText: formatQuestionAnswers(questions, [["Approve"]]) },
    );
    expect(container.querySelector("[data-ask-kicker]")?.textContent).toContain("TRAE CN CLI");
    expect(container.querySelector("[data-ask-card='settled']")).not.toBeNull();
  });
});
