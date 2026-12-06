// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ApprovalModeSelector } from "./ApprovalModeSelector";

it("keeps the portaled menu within a short viewport and preserves selection and Escape focus", () => {
  const host = document.createElement("div");document.body.append(host);
  const root = createRoot(host), selected = vi.fn();
  document.documentElement.dataset.reducedMotion = "true";
  vi.stubGlobal("innerWidth", 1254);vi.stubGlobal("innerHeight", 564);
  const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 1003, y: 398, left: 1003, right: 1216, top: 398, bottom: 438, width: 213, height: 40, toJSON: () => ({}) });
  try {
    flushSync(() => root.render(createElement(ApprovalModeSelector, { approvalMode: "auto", providerName: "Fixture", driverKind: "pi-agent", wide: true, menuDirection: "down", onSelect: selected })));
    const trigger = host.querySelector("button")!;trigger.focus();
    flushSync(() => trigger.click());
    const menu = document.body.querySelector<HTMLElement>('[role="menu"]')!;
    expect(host.contains(menu)).toBe(false);
    expect(menu.style.left).toBe("1003px");expect(menu.style.width).toBe("213px");expect(menu.style.bottom).toBe("172px");
    expect(Number.parseFloat(menu.style.maxHeight)).toBeLessThanOrEqual(384);
    flushSync(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(trigger.getAttribute("aria-expanded")).toBe("false");expect(document.activeElement).toBe(trigger);
    flushSync(() => trigger.click());
    const option = document.body.querySelector<HTMLButtonElement>('[role="menuitemradio"]')!;
    flushSync(() => option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    flushSync(() => option.click());
    expect(selected).toHaveBeenCalledWith("ask");expect(trigger.getAttribute("aria-expanded")).toBe("false");
  } finally { flushSync(() => root.unmount());host.remove();rect.mockRestore();vi.unstubAllGlobals();delete document.documentElement.dataset.reducedMotion; }
});
