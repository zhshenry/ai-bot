// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { useConfirmation } from "./useConfirmation";

let host: HTMLDivElement, root: Root;
const result = vi.fn();
function Harness({ owner }: { owner: string }) {
  const confirmation = useConfirmation(owner);
  return createElement("div", null, createElement("button", { onClick: async () => result(await confirmation.confirm("Remove the selected item?")) }, "Remove"), confirmation.dialog);
}
const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"], [role="dialog"]')!;
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent === text)!;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en"); result.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(createElement(Harness, { owner: "one" })));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("waits for explicit confirmation, with Cancel focused first", async () => {
  await act(async () => button("Remove").click());
  expect(dialog()).toBeTruthy();
  expect(result).not.toHaveBeenCalled();
  expect(document.activeElement?.textContent).toBe("Cancel");
  await act(async () => button("Confirm").click());
  expect(result).toHaveBeenCalledExactlyOnceWith(true);
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
});
it("cancels a pending action when its Bot or owner changes", async () => {
  await act(async () => button("Remove").click());
  await act(async () => root.render(createElement(Harness, { owner: "two" })));
  expect(result).toHaveBeenCalledExactlyOnceWith(false);
});
it("owns Escape so an outer settings window does not close too", async () => {
  const outside = vi.fn((event: KeyboardEvent) => { if (!event.defaultPrevented) result("outer"); });
  window.addEventListener("keydown", outside);
  try {
    await act(async () => button("Remove").click());
    await act(async () => button("Cancel").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(result).toHaveBeenCalledExactlyOnceWith(false);
  } finally { window.removeEventListener("keydown", outside); }
});
