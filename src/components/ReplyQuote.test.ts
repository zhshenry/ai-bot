import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { ComposerReplyStrip, ReplyQuote } from "./ReplyQuote";

setLocale("en");
const target = { id: "m1", role: "bot", kind: "text", at: 1, text: "The user answered your questions.\nSecond line", from: { botId: "w", name: "Willow", color: "green" } } as Message;

describe("composer reply strip", () => {
  const html = renderToStaticMarkup(createElement(ComposerReplyStrip, { message: target, onClear: () => {} }));

  it("is a capsule inside the composer: arrow, one-line excerpt, x", () => {
    expect(html).toContain("rounded-full");
    expect(html).toContain("data-quote-capsule");
    expect(html).toContain("bg-ink/[0.06]");
    expect(html).not.toMatch(/border-s|border-accent/);
    expect(html).toContain("truncate");
    expect(html).toContain("The user answered your questions.");
    expect(html).toContain('aria-label="Cancel reply"');
  });

  it("names who it answers for screen readers, not as a second visible line", () => {
    expect(html).toMatch(/role="group" aria-label="Replying to Willow"/);
    expect(html).toContain('<span class="sr-only">Replying to Willow: </span>');
  });

  it("mirrors the arrow and keeps the excerpt's own direction in RTL", () => {
    expect(html).toContain("rtl:-scale-x-100");
    expect(html).toContain('dir="auto"');
  });
});

describe("reply quote in a sent message", () => {
  it("is a capsule of the excerpt, with the author only for screen readers", () => {
    const html = renderToStaticMarkup(createElement(ReplyQuote, { message: target, onJump: () => {} }));
    expect(html).toContain("rounded-full");
    expect(html).toContain("data-quote-capsule");
    expect(html).toContain("bg-ink/[0.06]");
    expect(html).not.toMatch(/border-s|border-accent/);
    expect(html).toContain("The user answered your questions.");
    expect(html).toContain('<span class="sr-only">Replying to Willow: </span>');
    expect(html).not.toContain(">Willow<");
  });
});
