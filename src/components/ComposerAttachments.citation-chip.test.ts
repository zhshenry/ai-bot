import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CitationAttachment } from "@/lib/citations";
import { ComposerAttachments } from "./ComposerAttachments";
import { SentCitations } from "./CitationUI";

const citation: CitationAttachment = {
  kind: "citation", version: 1, id: "c1", quote: "Your request was not processed.", size: 31,
  source: { ownerType: "bot", ownerId: "b1", threadId: "t1", messageId: "m1", start: 0, end: 31, prefix: "", suffix: "" },
};
const noop = () => {};
const classesOf = (html: string, label: string) => {
  const tag = html.match(new RegExp(`<button[^>]*aria-label="${label}[^"]*"[^>]*>`))?.[0] ?? "";
  return tag.match(/class="([^"]*)"/)?.[1].split(/\s+/) ?? [];
};

describe("quote chip", () => {
  it("is a capsule in the composer, with the dismiss inside it", () => {
    const html = renderToStaticMarkup(createElement(ComposerAttachments, {
      items: [citation], onAdd: noop, onRemove: noop, onChangeCitation: noop, onDisplayInChatBox: noop,
      notice: null, onNotice: noop, uploadImage: async () => null,
    }));
    expect(html).toContain("data-quote-capsule");
    expect(html).toContain("rounded-full");
    expect(html).toContain("bg-ink/[0.06]");
    expect(html).not.toContain("border-accent");
    expect(html).not.toContain("bg-accent/10");
    expect(html).toContain('aria-label="Remove citation"');
    expect(classesOf(html, "Open citation")).not.toContain("bg-app");
  });

  it("stays a capsule on a sent message, so the person's words share its bubble", () => {
    const html = renderToStaticMarkup(createElement(SentCitations, { citations: [citation], onNavigate: async () => true }));
    expect(html).toContain("data-quote-capsule");
    expect(html).toContain("rounded-full");
    expect(html).toContain("bg-ink/[0.06]");
    expect(html).not.toContain("bg-accent/10");
    expect(html).not.toContain("border-accent");
  });
});
