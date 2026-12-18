// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { describe, expect, it, vi } from "vitest";
import { RichTable, TableDialog } from "./RichTable";
import { ChatMarkdown } from "./ChatMarkdown";
import { ReplyBlocks } from "./ReplyBlocks";
import { CHAR_PX, COLUMN_MAX_CHARS, COLUMN_MIN_CHARS, columnMinimums, fitsColumns } from "@/lib/table-fit";
import { formattedReplyWidth } from "@/lib/formatted-reply";

// Simple mode draws its own plain table; this pins the Advanced table's fitting.

const header = ["App", "Stars", "License", "Target user", "Strength", "Weakness", "Verdict"];
const row = ["OpenHands (ex-OpenDevin)", "~85k", "MIT", "Developers who want an autonomous coder",
  "Runs real software tasks end to end", "Needs a strong model and a sandbox", "Best open coding agent today"];
const markdown = [`| ${header.join(" | ")} |`, `|${header.map(() => "---").join("|")}|`, ...Array.from({ length: 10 }, () => `| ${row.join(" | ")} |`)].join("\n");

function parse(html: string): Document {
  return new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, "text/html");
}

describe("a table in a reply", () => {
  it("fits every column to the message: auto layout, wrapped cells, no fixed widths and no inner scroll box", () => {
    const doc = parse(renderToStaticMarkup(createElement(ChatMarkdown, { text: markdown })));
    const table = doc.querySelector("table")!;
    expect(table.className).toContain("table-auto");
    expect(table.className).toContain("w-full");
    expect(table.getAttribute("style")).toBeNull();
    expect(doc.querySelector("colgroup")).toBeNull();
    const viewport = doc.querySelector<HTMLElement>("[role=region]")!;
    expect(viewport.dataset.fit).toBe("true");
    expect(viewport.getAttribute("style") ?? "").not.toContain("max-height");
    expect(doc.querySelectorAll("th")).toHaveLength(7);
    const floors = [...doc.querySelectorAll<HTMLElement>("th > div")].map((cell) => Number.parseFloat(cell.style.minWidth));
    expect(floors).toEqual(columnMinimums(header, [row]));
    expect(floors.reduce((sum, width) => sum + width, 0) + 7 * 24).toBeLessThan(704);
    for (const cell of doc.querySelectorAll("td > div")) expect(cell.className).toContain("[overflow-wrap:anywhere]");
    const surface = doc.querySelector("[data-table-card]")!;
    expect(surface.className).toContain("w-full");
    expect(surface.className).toContain("rounded-[24px]");
    expect(surface.parentElement!.className).toBe("chat-table");
  });

  it("lets the copy controls size their row and keeps clearance above the sticky header", () => {
    const doc = parse(renderToStaticMarkup(createElement(ChatMarkdown, { text: markdown })));
    const toolbar = doc.querySelector("[data-table-card]")!.firstElementChild!;
    expect(toolbar.querySelector('[aria-haspopup="menu"]')).not.toBeNull();
    expect(toolbar.className).not.toMatch(/(?:^|\s|:)h-\d/);
    expect(toolbar.classList.contains("pb-1")).toBe(true);
  });

  it("keeps fixed columns and a scroll box for a very long table, whose rows are drawn as they scroll", () => {
    const doc = parse(renderToStaticMarkup(createElement(RichTable, {
      columns: header.map((text) => ({ text })), rows: Array.from({ length: 500 }, () => row.map((text) => ({ text }))),
    })));
    expect(doc.querySelector("table")!.className).toContain("table-fixed");
    expect(doc.querySelectorAll("col")).toHaveLength(7);
    expect(doc.querySelector<HTMLElement>("[role=region]")!.style.maxHeight).toBe("400px");
    expect(fitsColumns({ wrap: true, virtual: false })).toBe(true);
    expect(fitsColumns({ wrap: false, virtual: false })).toBe(false);
    expect(fitsColumns({ wrap: true, virtual: true })).toBe(false);
  });

  it("keeps roomy columns and scrolls sideways, with no inner scroll box, when even the narrowest columns cannot fit", () => {
    const minimums = columnMinimums(header, [row]);
    const needed = minimums.reduce((sum, width) => sum + width + 24, 0);
    expect(fitsColumns({ wrap: true, virtual: false, minimums, available: needed })).toBe(true);
    expect(fitsColumns({ wrap: true, virtual: false, minimums, available: needed - 1 })).toBe(false);
    let report: () => void = () => undefined;
    vi.stubGlobal("ResizeObserver", class { constructor(callback: () => void) { report = callback; } observe() {} disconnect() {} });
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("role") === "region" ? 300 : 0;
    });
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      flushSync(() => root.render(createElement(RichTable, { columns: header.map((text) => ({ text })), rows: Array.from({ length: 10 }, () => row.map((text) => ({ text }))) })));
      expect(host.querySelector("table")!.className).toContain("table-auto");
      flushSync(() => report());
      const viewport = host.querySelector<HTMLElement>("[role=region]")!;
      expect(host.querySelector("table")!.className).toContain("table-fixed");
      expect(host.querySelectorAll("col")).toHaveLength(7);
      expect(viewport.dataset.fit).toBeUndefined();
      expect(viewport.style.maxHeight).toBe("");
    } finally {
      root.unmount();
      width.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("floors a column at its longest word, within bounds", () => {
    expect(columnMinimums(["ID", "Notes"], [["7", "a"], ["12", "Extraordinarily-long-identifier here"]])).toEqual([
      COLUMN_MIN_CHARS * CHAR_PX, COLUMN_MAX_CHARS * CHAR_PX,
    ]);
    expect(columnMinimums(["Verdict"], [["Best open coding agent"]])).toEqual([Math.round(7 * CHAR_PX)]);
  });

  it("gives a reply with a table the message's full width and runs its prose to the same edge as the table", () => {
    expect(formattedReplyWidth(markdown)).toContain("max-w-[var(--chat-card-pct)]");
    expect(formattedReplyWidth(markdown)).toContain("chat-wide");
    expect(formattedReplyWidth("- one\n- two")).toBe("w-full max-w-[min(var(--chat-prose-max),var(--chat-card-pct))]");
    const css = readFileSync(join(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toMatch(/\.chat-wide \.chat-md \{\s*width: fit-content;\s*min-width: min\(100%, var\(--chat-prose-max\)\);\s*max-width: 100%;/);
    expect(css).toMatch(/\.chat-wide \.chat-md > :not\(\.chat-table\) \{\s*max-width: var\(--chat-prose-max\);\s*min-width: 100%;/);
  });

  it("fixes the table preview frame while documents keep their reading frame", () => {
    const columns = ["date", "status", "auto_claimed", "reward", "note"].map((text) => ({ text }));
    const rows = [
      ["2026-12-08", "claimed", "1", "100", "用户明确要求由鸡代打"],
      ["2026-12-09", "claimed", "1", "100", "例行缺挂载 由主会话补打"],
    ].map((row) => row.map((text) => ({ text })));
    const fitted = parse(renderToStaticMarkup(createElement(RichTable, { columns, rows, name: "checkin-log-main.csv", expanded: true, fit: true })));
    const grid = fitted.querySelector(".rich-table")!;
    expect(grid.className).toContain("w-full");
    expect(grid.className).not.toContain("chat-prose-max");
    expect(fitted.querySelector("table")!.className).toContain("w-full");
    const beside = parse(renderToStaticMarkup(createElement(RichTable, { columns, rows, name: "checkin-log-main.csv", expanded: true })));
    expect(beside.querySelector(".rich-table")!.className).toContain("min-w-[min(100%,var(--chat-prose-max))]");

    vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) { this.setAttribute("open", ""); });
    vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function (this: HTMLDialogElement) { this.removeAttribute("open"); });
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      flushSync(() => root.render(createElement(TableDialog, { title: "checkin-log-main.csv", onClose() {}, returnFocus: null, fit: true, children: "rows" })));
      const preview = document.body.querySelector("dialog")!;
      expect(preview.className).toContain("w-[min(92vw,1100px)]");
      expect(preview.className).toContain("h-[min(86dvh,720px)]");
      expect(preview.className).toContain("max-w-none");
      expect(preview.className).not.toContain("1400px");
      flushSync(() => root.render(createElement(TableDialog, { title: "notes.md", onClose() {}, returnFocus: null, children: "doc" })));
      expect(document.body.querySelector("dialog")!.className).toContain("w-[min(96vw,1400px)]");
      expect(document.body.querySelector("dialog")!.className).toContain("h-fit");
    } finally {
      root.unmount();
      vi.restoreAllMocks();
    }
  });

  it("zooms a preview in quarter steps and leaves a reply table without those controls", () => {
    const columns = [{ text: "note" }];
    const rows = [[{ text: "用户明确要求由鸡代打" }]];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    try {
      flushSync(() => root.render(createElement(RichTable, { columns, rows, name: "checkin-log-main.csv", expanded: true, fit: true })));
      expect(button("Zoom out")).toBeTruthy();
      expect(button("Zoom in")!.disabled).toBe(false);
      expect(host.querySelector("table")!.getAttribute("style")).toBeNull();
      expect(host.querySelector("[data-table-scale]")!.getAttribute("style")).toBeNull();
      flushSync(() => button("Zoom in")!.click());
      expect(host.querySelector("table")!.getAttribute("style")).toBeNull();
      expect(host.querySelector<HTMLElement>("[data-table-scale]")!.style.zoom).toBe("1.25");
      expect(button("Reset zoom to 100%")!.textContent).toBe("125%");
      flushSync(() => button("Reset zoom to 100%")!.click());
      expect(host.querySelector("[data-table-scale]")!.getAttribute("style")).toBeNull();
      flushSync(() => button("Zoom out")!.click());
      flushSync(() => button("Zoom out")!.click());
      expect(host.querySelector<HTMLElement>("[data-table-scale]")!.style.zoom).toBe("0.5");
      expect(button("Zoom out")!.disabled).toBe(true);
      for (let step = 0; step < 8; step += 1) flushSync(() => button("Zoom in")!.click());
      expect(host.querySelector<HTMLElement>("[data-table-scale]")!.style.zoom).toBe("2");
      expect(button("Zoom in")!.disabled).toBe(true);
      flushSync(() => root.render(createElement(RichTable, { columns, rows })));
      expect(button("Zoom in")).toBeNull();
    } finally {
      root.unmount();
      host.remove();
    }
  });

  it("keeps prose bubbles and table cards separate under one citation", () => {
    const doc = parse(renderToStaticMarkup(createElement(ReplyBlocks, {
      blocks: [{ kind: "prose", text: "Before" }, { kind: "table", text: markdown }, { kind: "prose", text: "After" }],
      citation: { messageId: "m1", ownerType: "bot", ownerId: "b1", threadId: "t1" },
      render: (text: string) => text,
    })));
    expect(doc.querySelector("[data-reply-bubble]")!.className).toContain("w-fit");
    const prose = [...doc.querySelectorAll("[data-reply-prose]")];
    expect(prose).toHaveLength(2);
    expect(doc.querySelectorAll("[data-citation-source=m1]")).toHaveLength(1);
    expect(doc.querySelectorAll("[data-reply-bubble]")).toHaveLength(2);
    expect(doc.querySelector("[data-reply-table]")!.previousElementSibling).toBe(prose[0]);
    expect(doc.querySelector("[data-reply-table]")!.nextElementSibling).toBe(prose[1]);
    expect(doc.querySelector("[data-reply-bubble] [data-reply-table]")).toBeNull();
  });
});
