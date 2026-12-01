// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../lib/i18n";
import { ChatMarkdown } from "./ChatMarkdown";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("individual Markdown block actions", () => {
  let host: HTMLDivElement;
  let root: Root;
  let writeText: ReturnType<typeof vi.spyOn>;
  const plain = "  first line\n\n  second line\n";
  const code = 'const value = "a long value";\n  console.log(value);';
  const text = `Outside the blocks.\n\n\`\`\`text\n${plain}\n\`\`\`\n\nBetween the blocks.\n\n\`\`\`typescript\n${code}\n\`\`\``;

  beforeEach(async () => {
    setLocale("en");
    writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(createElement(ChatMarkdown, { text })));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  const buttons = (host: HTMLElement, label: string) =>
    Array.from(host.querySelectorAll<HTMLButtonElement>(`button[aria-label="${label}"]`));
  const blocks = (host: HTMLElement) => Array.from(host.querySelectorAll<HTMLElement>(".chat-code-block"));

  it("copies only the chosen block, retaining indentation and deliberate blank lines", async () => {
    const [first, second] = buttons(host, "Copy code");
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    await act(async () => first!.click());
    expect(writeText).toHaveBeenLastCalledWith(plain);
    expect(first!.getAttribute("aria-label")).toBe("Copied to clipboard");
    expect(second!.getAttribute("aria-label")).toBe("Copy code");
    await act(async () => second!.click());
    expect(writeText).toHaveBeenLastCalledWith(code);
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it("wraps and unwraps one block without changing its neighbor or copied content", async () => {
    const [first, second] = blocks(host);
    const toggleWrap = async () => {
      await act(async () => buttons(first, "More")[0]!.click());
      const wrap = document.querySelector<HTMLButtonElement>('[role="menu"] [data-menu-key="wrap"]')!;
      expect(wrap.textContent).toBe("Wrap lines");
      await act(async () => wrap.click());
    };
    await toggleWrap();
    expect(first.querySelector(".whitespace-pre-wrap")).not.toBeNull();
    expect(second.querySelector(".whitespace-pre-wrap")).toBeNull();
    await act(async () => buttons(first, "Copy code")[0]!.click());
    expect(writeText).toHaveBeenLastCalledWith(plain);
    await toggleWrap();
    expect(first.querySelector(".whitespace-pre-wrap")).toBeNull();
    expect(second.querySelector(".whitespace-pre-wrap")).toBeNull();
  });

  it("updates the existing live status on only that block and allows a successful retry", async () => {
    writeText.mockRejectedValueOnce(new Error("clipboard denied"));
    const [first, second] = buttons(host, "Copy code");
    const [firstBlock, secondBlock] = blocks(host);
    const status = firstBlock.querySelector('[role="status"]');
    expect(status?.textContent).toBe("");
    await act(async () => first!.click());
    expect(first!.getAttribute("aria-label")).toBe("Could not copy");
    expect(firstBlock.querySelector('[role="status"]')).toBe(status);
    expect(status?.textContent).toBe("Could not copy");
    expect(second!.getAttribute("aria-label")).toBe("Copy code");
    expect(secondBlock.querySelector('[role="status"]')?.textContent).toBe("");
    await act(async () => first!.click());
    expect(first!.getAttribute("aria-label")).toBe("Copied to clipboard");
    expect(firstBlock.querySelector('[role="status"]')).toBe(status);
    expect(status?.textContent).toBe("Copied to clipboard");
    expect(writeText).toHaveBeenLastCalledWith(plain);
  });
});
