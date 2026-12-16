// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { serializeCitation, type CitationAttachment } from "@/lib/citations";
import { t } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { UnreadContextOverlay } from "./UnreadContextOverlay";
import { UnreadContextCard } from "./UnreadContextCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const citation = (id: string, quote: string, comment?: string): CitationAttachment => ({
  kind: "citation",
  version: 1,
  id,
  quote,
  ...(comment ? { comment } : {}),
  source: { ownerType: "bot", ownerId: "bot-1", threadId: "t1", messageId: "m1", start: 0, end: quote.length, prefix: "", suffix: "" },
  size: quote.length,
});

const quoted = (...citations: CitationAttachment[]) => citations.map(serializeCitation).join("\n");
const message = (text: string): Message => ({ id: "u1", role: "user", kind: "text", text, at: Date.parse("2026-11-16T12:00:00Z") });

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function draw(element: ReactElement) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(element));
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
  container?.remove();
  container = null;
});

const card = () => document.querySelector<HTMLElement>('[data-testid="unread-context-card"]');
const blocks = () => [...document.querySelectorAll<HTMLElement>("[data-unread-context-citation]")];

function renderCard(text: string) {
  draw(createElement(UnreadContextCard, { message: message(text), onJump: () => {}, onClose: () => {} }));
}

describe("UnreadContextCard", () => {
  it("keeps the preview on one line with separate accessible jump and dismiss actions", () => {
    let jumped = 0, closed = 0;
    draw(createElement(UnreadContextCard, {
      message: message("核对 GitHub\n仓库权限"), onJump: () => { jumped++; }, onClose: () => { closed++; },
    }));
    const buttons = card()!.querySelectorAll("button");
    expect(buttons).toHaveLength(2);
    const [jump, close] = [...buttons];
    expect(jump!.textContent).toContain(t("chat.unreadContext.title"));
    expect(jump!.querySelector("[data-unread-context-body]")?.className).toContain("truncate");
    expect(jump!.querySelector("time")).not.toBeNull();
    expect(jump!.getAttribute("aria-label")).toContain(t("chat.citation.goToSource"));
    expect(close!.getAttribute("aria-label")).toBe(t("common.close"));
    act(() => close!.click());
    expect({ jumped, closed }).toEqual({ jumped: 0, closed: 1 });
    act(() => jump!.click());
    expect({ jumped, closed }).toEqual({ jumped: 1, closed: 1 });
  });

  it("keeps quotes and comments in the compact preview with no raw citation markers", () => {
    renderCard(quoted(citation("c1", "原文", "改成周五"), citation("c2", "备注")));
    expect(blocks()).toHaveLength(2);
    expect(blocks()[0]?.textContent).toContain("改成周五");
    expect(blocks()[0]?.textContent).toContain("原文");
    expect(card()?.textContent).not.toContain("ownerId");
  });

  it.each(["好的", "请继续。", " OK! ", "同意"])("omits a standalone acknowledgement %s", text => {
    renderCard(text);
    expect(card()).toBeNull();
  });

  it("dismisses a windowed-out reminder without jumping or restoring it on render", () => {
    const source = message("请核对仓库权限");
    const reply: Message = { ...source, id: "b2", role: "bot", text: "已核对" };
    const jumps: string[] = [];
    const render = (visitKey: string) => createElement(UnreadContextOverlay, {
      visitKey, messages: [source, reply], windowedMessages: [reply], unreadMessageId: reply.id,
      scrollRef: { current: null }, onJump: id => jumps.push(id),
    });
    draw(render("one"));
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    act(() => root!.render(render("one")));
    expect(card()).toBeNull();
    expect(jumps).toEqual([]);
    act(() => root!.render(render("two")));
    act(() => card()!.querySelector("button")!.click());
    expect(jumps).toEqual(["u1"]);
    expect(card()).toBeNull();
  });

  it("dismisses only when the original scrolls clear of the header, even after loading older rows", () => {
    const source = message("请核对仓库权限");
    const reply: Message = { ...source, id: "b2", role: "bot", text: "已核对" };
    const scroller = document.createElement("div");
    scroller.style.scrollPaddingTop = "100px";
    scroller.getBoundingClientRect = () => new DOMRect(0, 0, 500, 500);
    const props = {
      visitKey: "one", messages: [source, reply], unreadMessageId: reply.id,
      scrollRef: { current: scroller }, onJump: () => { throw new Error("unexpected jump"); },
    };
    draw(createElement(UnreadContextOverlay, { ...props, windowedMessages: [reply] }));
    container!.append(scroller);
    scroller.innerHTML = '<div data-mid="u1"><div data-message-row></div></div>';
    let top = 50;
    scroller.querySelector("[data-message-row]")!.getBoundingClientRect = () => new DOMRect(0, top, 100, 30);
    act(() => root!.render(createElement(UnreadContextOverlay, { ...props, windowedMessages: props.messages })));
    const scroll = () => act(() => { scroller.dispatchEvent(new Event("scroll")); });
    scroll();
    expect(card()).not.toBeNull();
    top = 140;
    scroll();
    expect(card()).toBeNull();
    top = 0;
    scroll();
    expect(card()).toBeNull();
  });

  it("shows the first three of four citations and counts the rest", () => {
    renderCard(`正文\n\n${quoted(citation("c1", "第一段"), citation("c2", "第二段"), citation("c3", "第三段"), citation("c4", "第四段"))}`);
    expect(blocks()).toHaveLength(3);
    expect(card()?.textContent).toContain("第三段");
    expect(card()?.textContent).not.toContain("第四段");
    expect(card()?.textContent).toContain(t("chat.unreadContext.moreCitations", { count: 1 }));
  });
});
