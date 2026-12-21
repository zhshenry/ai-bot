// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../lib/i18n";
import { StreamingReplyContext } from "@/state/live-reply";

const { ChatMarkdown } = await import("./ChatMarkdown");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The fade is CSS: a block fades in when it is first put on the page while the reply streams. So each block must be put
// on the page once, and stay the same element as it grows and finishes, or a shown block would blink.
describe("a streaming reply's blocks fade in once", () => {
  let host: HTMLDivElement;
  let root: Root;
  let shown: Set<Element>;
  const draw = (text: string, streaming = true) =>
    act(() => root.render(createElement(StreamingReplyContext, { value: streaming }, createElement(ChatMarkdown, { text }))));
  const markdown = () => host.querySelector(".chat-md")!;
  /** What this draw put on the page that was not there before: top-level blocks, list items, table rows, code blocks. */
  const added = (text: string) => {
    draw(text);
    const now = [...markdown().querySelectorAll(":scope > *, li, tr, .chat-code-block")];
    const fresh = now.filter((element) => !shown.has(element)).map((element) => `${element.tagName.toLowerCase()}:${(element.textContent ?? "").trim().slice(0, 12)}`);
    shown = new Set(now);
    return fresh;
  };

  beforeEach(() => {
    setLocale("en");
    shown = new Set();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    host.remove();
  });

  it("marks the reply as streaming only while it streams", () => {
    draw("Here is the plan");
    expect(markdown().hasAttribute("data-streaming")).toBe(true);
    draw("Here is the plan.", false);
    expect(markdown().hasAttribute("data-streaming"), "a finished reply never plays the fade").toBe(false);
  });

  it("keeps a paragraph the same element as words arrive and as it finishes", () => {
    expect(added("First ")).toEqual(["p:First"]);
    expect(added("First grows ")).toEqual([]);
    expect(added("First grows\n\nSecond ")).toEqual(["p:Second"]);
    expect(added("First grows\n\nSecond part\n\nThird")).toEqual(["p:Third"]);
  });

  it("fades only appended text ranges and releases them on save without wrapping the text", async () => {
    const highlights = new Map<string, Set<StaticRange>>();
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal("Highlight", Set);
    vi.stubGlobal("StaticRange", class { constructor(range: StaticRangeInit) { Object.assign(this, range); } });
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    draw("核对中");
    const first = markdown().querySelector("p")!.firstChild;
    draw("核对中，已查到三个结果。");
    const ranges = () => [...highlights.values()].flatMap(layer => [...layer]);
    await vi.waitFor(() => expect(ranges()).toHaveLength(3), { interval: 5 });
    expect(ranges().sort((a, b) => a.startOffset - b.startOffset).map(range => [range.startOffset, range.endOffset])).toEqual([[3, 6], [6, 9], [9, 12]]);
    expect(ranges().every(range => range.startContainer === first && range.endContainer === first)).toBe(true);
    expect(markdown().querySelector("p")!.childNodes).toHaveLength(1);
    draw("核对中，已查到三个结果。", false);
    expect(ranges()).toHaveLength(0);
  });

  it("keeps answer and presence transitions in place and limits tool entry to normal motion", () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../styles.css"), "utf8");
    const enter = css.match(/@keyframes turn-answer-in \{[\s\S]*?\n\}/)?.[0];
    expect(enter).toContain("opacity: 0");
    expect(enter).not.toMatch(/transform|scale|translate/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.turn-tool-enter \{/);
  });

  it("keeps a list and a table when they finish", () => {
    expect(added("Lead:\n\n- one\n")).toEqual(["p:Lead:", "ul:one", "li:one"]);
    expect(added("Lead:\n\n- one\n- two\n")).toEqual(["li:two"]);
    expect(added("Lead:\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n")).toEqual(["div:ab12", "tr:ab", "tr:12"]);
    expect(added("Lead:\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n")).toEqual(["tr:34"]);
    expect(added("Lead:\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n\nAfter")).toEqual(["p:After"]);
  });

  it("keeps a code block when its fence closes", () => {
    expect(added("Code:\n\n```js\nconst a = 1;\n")).toEqual(["p:Code:", "div:const a = 1;"]);
    expect(added("Code:\n\n```js\nconst a = 1;\nconst b = 2;\n")).toEqual([]);
    expect(added("Code:\n\n```js\nconst a = 1;\nconst b = 2;\n```\n"), "the closing fence keeps the block").toEqual([]);
    expect(added("Code:\n\n```js\nconst a = 1;\nconst b = 2;\n```\n\nAfter ")).toEqual(["p:After"]);
  });

  it("fades with opacity only, once, while streaming, and not with reduced motion", () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../styles.css"), "utf8").replace(/\r\n/g, "\n");
    const media = css.match(/@media \(prefers-reduced-motion: no-preference\) \{\n {2}\.chat-md\[data-streaming\] > \*,[\s\S]*?\n\}\n/)?.[0];
    expect(media, "the fade sits inside prefers-reduced-motion: no-preference").toBeDefined();
    expect(media).toContain("transition: opacity 320ms ease-out;");
    expect(media?.match(/::highlight\(reply-ink-\d+\) \{ color: color-mix\(in srgb, var\(--color-ink\)/g)).toHaveLength(8);
    expect(media).toMatch(/@starting-style \{\s*\.chat-md\[data-streaming\] > \*,\s*\.chat-md\[data-streaming\] \[data-stream-fade\] \{\s*opacity: 0;\s*\}\s*\}/);
    expect(media, "no keyframes: nothing runs after a block is in").not.toMatch(/animation|@keyframes|infinite/);
    expect(css.match(/\.chat-md\[data-streaming\] (?:> \*|\[data-stream-fade\])/g)).toHaveLength(4);
  });

  it("keeps streaming lines and code height stable and waits for rows before reporting an empty table", () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../styles.css"), "utf8").replace(/\s+/g, " ");
    expect(css).toContain(".chat-md[data-streaming] :is(p, li, blockquote) { text-wrap-style: auto; }");
    expect(css).toContain(".chat-md[data-streaming] [data-table-empty] { display: none; }");
    expect(css).toContain(".chat-md[data-streaming] .chat-code-block pre { min-height: 36px; }");
  });
});
