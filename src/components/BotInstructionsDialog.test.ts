import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Bot } from "@/state/store";

vi.mock("react-dom", () => ({
  createPortal: (children: ReactNode) => children,
}));

import { BotInstructionsDialog } from "./BotInstructionsDialog";

const bot = (description: string, soul?: string): Bot => ({
  id: "bot-1",
  threadId: "thread-1",
  name: "Scout",
  title: "Research specialist",
  description,
  soul,
  notifications: true,
  color: "purple",
  unread: false,
  modelSelection: { instanceId: "fixture", model: "fixture-model" },
  messages: [],
});

function renderDialog(soul?: string, description = "PUBLIC-DISPLAY-BIO"): string {
  vi.stubGlobal("document", { body: {} });
  return renderToStaticMarkup(
    createElement(BotInstructionsDialog, { bot: bot(description, soul), onClose: vi.fn() }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("BotInstructionsDialog", () => {
  it("renders the complete multiline role instructions rather than the public bio", () => {
    const instructions = [
      "BEGIN-INSTRUCTIONS",
      "",
      "Research every claim and preserve its source URL.",
      "- Separate facts from inference.",
      "- Call out uncertainty plainly.",
      "",
      "END-INSTRUCTIONS",
    ].join("\n");

    const markup = renderDialog(instructions);

    expect(markup).toContain(instructions);
    expect(markup).not.toContain("PUBLIC-DISPLAY-BIO");
    expect(markup).not.toContain("Research specialist");
    expect(markup).not.toContain("line-clamp");
    expect(markup).toContain("Role instructions");
  });

  it("renders a clear empty state for blank instructions", () => {
    const markup = renderDialog("  \n\t  ");

    expect(markup).toContain("No role instructions yet");
    expect(markup).toContain("Add role instructions in this bot’s settings.");
    expect(markup).not.toContain("PUBLIC-DISPLAY-BIO");
    expect(markup).not.toContain("whitespace-pre-wrap");
  });

  it("does not use the public bio as role instructions when SOUL is absent", () => {
    const markup = renderDialog();
    expect(markup).toContain("No role instructions yet");
    expect(markup).not.toContain("PUBLIC-DISPLAY-BIO");
  });
});
