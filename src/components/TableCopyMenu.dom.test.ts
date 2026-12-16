// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { splitReplyBlocks } from "@/lib/formatted-reply";
import { copyTable } from "@/lib/copy-text";
import { StreamingReplyContext } from "@/state/live-reply";
import { ChatMarkdown } from "./ChatMarkdown";
import { ReplyBlocks } from "./ReplyBlocks";

const header = "Before\n\n| Name | Count |\n| :--- | ---: |";
const message = header + "\n| [A](https://example.com) x\\|y<br>z | 10 |\n| B | 2 |\n\nAfter";
function mount() {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const render = (text: string) => flushSync(() => root.render(createElement(ReplyBlocks, {
    blocks: splitReplyBlocks(text),
    citation: { messageId: "m", ownerType: "bot", ownerId: "b", threadId: "t" },
    tray: createElement("aside"),
    render: (block: string) => createElement(StreamingReplyContext, { value: true }, createElement(ChatMarkdown, { text: block })),
  })));
  const click = (selector: string) => flushSync(() => document.querySelector<HTMLButtonElement>(selector)!.click());
  return { host, root, render, click };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("keeps the preceding bubble, table and single message tray while more rows stream in", () => {
  const { host, root, render } = mount();
  try {
    render(header);
    const first = host.querySelector("[data-reply-prose]");
    const table = host.querySelector("table");
    expect(table).toBeTruthy();
    render(message);
    expect(host.querySelector("table")).toBe(table);
    expect(host.querySelector("[data-reply-prose]")).toBe(first);
    expect(host.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(host.querySelectorAll("aside")).toHaveLength(1);
    expect(host.querySelectorAll("[data-citation-source]")).toHaveLength(1);
  } finally { root.unmount(); }
});

it("copies the sorted table as HTML and TSV in one write or separately as Markdown", async () => {
  const { root, render, click } = mount();
  const writeText = vi.fn().mockResolvedValue(undefined);
  const write = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("ClipboardItem", class { constructor(public data: Record<string, Blob>) {} });
  vi.spyOn(navigator, "clipboard", "get").mockReturnValue({ write, writeText } as unknown as Clipboard);
  try {
    render(message);
    click('[aria-label="Sort by Count"]');
    click('[aria-label="Copy table"]');
    const data = write.mock.calls[0]![0][0].data;
    expect(await data["text/plain"].text()).toBe('Name\tCount\r\nB\t2\r\n"A x|y\nz"\t10');
    expect(await data["text/html"].text()).toContain('<td align="left"><a href="https://example.com">A</a> x|y<br>z</td><td align="right">10</td>');
    await vi.waitFor(() => expect(document.querySelector('[role="status"]')?.textContent).toBe("Table copied"));
    click('[aria-haspopup="menu"]');
    const items = document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    expect([...items].map(item => item.textContent)).toEqual(["Copy as table", "Copy as Markdown", "Download CSV", "Expand table"]);
    flushSync(() => items[1]!.click());
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith("| Name | Count |\n| :--- | ---: |\n| B | 2 |\n| [A](<https://example.com>) x\\|y<br>z | 10 |");
    expect(write).toHaveBeenCalledTimes(1);
  } finally { root.unmount(); }
});

it("distinguishes native rich copy, plain text fallback and failure", async () => {
  const rows = [[{ parts: [{ text: "A" }] }, { parts: [{ text: "B" }] }]];
  const native = vi.fn().mockResolvedValueOnce(true).mockRejectedValue(Error());
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(Error());
  vi.spyOn(navigator, "clipboard", "get").mockReturnValue({ writeText } as unknown as Clipboard);
  vi.stubGlobal("ogb", { copyTable: native });
  expect(await copyTable(rows)).toBe("table");
  expect(native).toHaveBeenCalledWith(rows);
  expect(await copyTable(rows)).toBe("plain");
  expect(writeText).toHaveBeenCalledWith("A\tB");
  expect(await copyTable(rows)).toBe("failed");
});
